'use strict';

// Finds and caches a site's real icon (apple-touch-icon, <link rel=icon>, PWA
// manifest). The pure helpers are exported for unit tests; fetching uses a
// caller-supplied fetch so this file needs no Electron import.

const path = require('path');
const fs = require('fs');

function attr(tag, name) {
  const m = new RegExp(`\\b${name}\\s*=\\s*("([^"]*)"|'([^']*)'|([^\\s>]+))`, 'i').exec(tag);
  return m ? (m[2] ?? m[3] ?? m[4] ?? '') : '';
}

function maxSize(sizes) {
  if (!sizes) return 0;
  if (/any/i.test(sizes)) return 512;
  let best = 0;
  for (const m of String(sizes).matchAll(/(\d+)\s*x\s*(\d+)/gi)) best = Math.max(best, parseInt(m[1], 10));
  return best;
}

function resolve(href, base) {
  try { return new URL(href, base).href; } catch (_) { return ''; }
}

// Collect candidate icons from an HTML page. Returns { icons: [{url, score}], manifest }.
function parseHtml(html, baseUrl) {
  const icons = [];
  let manifest = '';
  for (const m of String(html || '').matchAll(/<link\b[^>]*>/gi)) {
    const tag = m[0];
    const rel = attr(tag, 'rel').toLowerCase();
    const href = attr(tag, 'href');
    if (!href) continue;
    if (rel.includes('manifest')) { manifest = resolve(href, baseUrl); continue; }
    if (!/(^|\s)(apple-touch-icon(-precomposed)?|icon|shortcut icon)(\s|$)/.test(rel) && !rel.includes('icon')) continue;
    if (rel.includes('mask-icon')) continue;
    const url = resolve(href, baseUrl);
    if (!url || url.startsWith('data:') && url.length > 200000) continue;
    const size = maxSize(attr(tag, 'sizes'));
    const isApple = rel.includes('apple-touch');
    const isSvg = /\.svg(\?|$)/i.test(url) || /svg/i.test(attr(tag, 'type'));
    icons.push({ url, score: scoreIcon({ size, isApple, isSvg }) });
  }
  return { icons, manifest };
}

function scoreIcon({ size, isApple, isSvg }) {
  let s = size || 32;
  if (isSvg) s = 256;
  if (isApple) s += 40;
  if (s > 512) s = 512 - (s - 512) / 10; // very large files are no better
  return s;
}

function parseManifest(json, manifestUrl) {
  const out = [];
  let data;
  try { data = typeof json === 'string' ? JSON.parse(json) : json; } catch (_) { return out; }
  for (const i of (data && Array.isArray(data.icons) ? data.icons : [])) {
    if (!i || !i.src) continue;
    const url = resolve(i.src, manifestUrl);
    if (!url) continue;
    const isSvg = /svg/i.test(i.type || '') || /\.svg(\?|$)/i.test(url);
    out.push({ url, score: scoreIcon({ size: maxSize(i.sizes), isApple: false, isSvg }) + 10 });
  }
  return out;
}

function rank(list) {
  const seen = new Set();
  return list.filter((i) => (seen.has(i.url) ? false : seen.add(i.url))).sort((a, b) => b.score - a.score);
}

// The icon format from the bytes themselves: servers often send a wrong or generic content-type.
function sniff(buf) {
  const hex = buf.slice(0, 4).toString('hex');
  if (hex === '89504e47') return 'png';
  if (hex === '00000100') return 'ico';
  if (hex.startsWith('ffd8ff')) return 'jpg';
  if (hex === '47494638') return 'gif';
  if (hex === '52494646' && buf.slice(8, 12).toString('latin1') === 'WEBP') return 'webp';
  if (/^\uFEFF?\s*(<\?xml[^>]*>\s*)?(<!--[\s\S]*?-->\s*)*(<!doctype svg[^>]*>\s*)?<svg[\s>]/i.test(buf.slice(0, 2000).toString('utf8'))) return 'svg';
  return null;
}

// data: icons are decoded here; the network stack does not need to see them.
function decodeDataUrl(url) {
  const m = /^data:([^;,]*)((?:;[^;,]*)*),([\s\S]*)$/i.exec(url);
  if (!m) return null;
  try { return /;base64/i.test(m[2]) ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3]), 'utf8'); } catch (_) { return null; }
}

const ICON_EXTS = ['png', 'svg', 'jpg', 'webp', 'gif', 'ico'];
const DAY = 24 * 3600 * 1000;

function hostKey(url) {
  try { const u = new URL(url); return (u.host || '').toLowerCase().replace(/[^a-z0-9.-]/g, '_'); } catch (_) { return ''; }
}

class IconCache {
  constructor(dir, fetchFn) {
    this.dir = dir;
    this.fetch = fetchFn;
    this.pending = new Map();
    this.failed = new Map();       // host -> timestamp of last failed attempt
    fs.mkdirSync(dir, { recursive: true });
  }

  cachedFile(key) {
    for (const ext of ICON_EXTS) {
      const p = path.join(this.dir, `${key}.${ext}`);
      if (fs.existsSync(p)) return p;
    }
    return null;
  }

  toDataUrl(file) {
    const ext = path.extname(file).slice(1);
    const mime = ext === 'svg' ? 'image/svg+xml' : ext === 'ico' ? 'image/x-icon' : ext === 'jpg' ? 'image/jpeg' : 'image/' + ext;
    return `data:${mime};base64,${fs.readFileSync(file).toString('base64')}`;
  }

  store(key, { buf, ext }) {
    const file = path.join(this.dir, `${key}.${ext}`);
    fs.writeFileSync(file, buf);
    for (const e of ICON_EXTS) if (e !== ext) fs.rmSync(path.join(this.dir, `${key}.${e}`), { force: true });   // the old icon had another format
    return this.toDataUrl(file);
  }

  async download(url, fetchFn = this.fetch) {
    let buf = decodeDataUrl(url);
    if (!buf) {
      const r = await fetchFn(url, { accept: 'image/*,*/*;q=0.5' });
      if (!r || !r.ok) return null;
      buf = Buffer.from(await r.arrayBuffer());
    }
    if (buf.length < 40 || buf.length > 1.5 * 1024 * 1024) return null;
    const ext = sniff(buf);
    return ext ? { buf, ext } : null; // null: HTML error page etc.
  }

  // Returns a data: URL, or null when no icon could be found. Older than a day: looked up again, the old one stays if that fails.
  async get(siteUrl) {
    const key = hostKey(siteUrl);
    if (!key) return null;
    const hit = this.cachedFile(key);
    if (hit && Date.now() - fs.statSync(hit).mtimeMs < DAY) return this.toDataUrl(hit);
    if (this.pending.has(key)) return this.pending.get(key);
    const old = () => (hit ? this.toDataUrl(hit) : null);
    if (Date.now() - (this.failed.get(key) || 0) < 30 * 60 * 1000) return old();
    // an unexpected throw (disk full, bad data URL) counts as a failed attempt; the pending entry always goes away
    const p = this.find(siteUrl)
      .then((r) => this.store(key, r.icon))
      .catch(() => { this.failed.set(key, Date.now()); return old(); })
      .finally(() => { if (this.pending.get(key) === p) this.pending.delete(key); });
    this.pending.set(key, p);
    return p;
  }

  liveKey(id, siteUrl) {
    const key = hostKey(siteUrl);
    return key && /^[\w-]+$/.test(String(id)) ? `live-${id}@${key}` : '';
  }

  // The icon a page showed the last time it was open (kept per service: two services can share a host).
  live(id, siteUrl) {
    const key = this.liveKey(id, siteUrl);
    const hit = key && this.cachedFile(key);
    return hit ? this.toDataUrl(hit) : null;
  }

  // A page announced its icon(s): always taken over, so a changed favicon replaces the old one.
  async setLive(id, siteUrl, urls, fetchFn) {
    const key = this.liveKey(id, siteUrl);
    if (!key) return null;
    for (const u of urls) {
      try {
        const got = await this.download(u, fetchFn);
        if (got) return this.store(key, got);
      } catch (_) { /* try next */ }
    }
    return null;
  }

  // Looks an icon up, without any cache. The url may be an image or a page. Throws an Error with .code (and .status) when there is none.
  async find(url, fetchFn = this.fetch) {
    const fail = (code, status) => Object.assign(new Error(code), { code, status });
    const candidates = [];
    let firstError = null;
    try {
      const page = await fetchFn(url, { accept: 'text/html,image/*;q=0.9,*/*;q=0.5' });
      const buf = Buffer.from(await page.arrayBuffer());
      if (!page.ok) firstError = fail('http', page.status);
      else if (sniff(buf) && buf.length <= 1.5 * 1024 * 1024) return { icon: { buf, ext: sniff(buf) } };
      else if (sniff(buf)) firstError = fail('big');
      const { icons, manifest } = parseHtml(buf.toString('utf8').slice(0, 300000), page.url || url);
      if (page.ok) candidates.push(...icons);
      if (page.ok && manifest) {
        try {
          const mr = await fetchFn(manifest, { accept: 'application/manifest+json,application/json' });
          if (mr && mr.ok) candidates.push(...parseManifest(await mr.text(), manifest));
        } catch (_) { /* manifest is optional */ }
      }
    } catch (e) { firstError = fail(/abort|timeout/i.test(e.name + e.message) ? 'timeout' : 'net'); }
    let list = rank(candidates).slice(0, 6);
    try {
      const { origin } = new URL(url);
      list = list.concat([{ url: origin + '/apple-touch-icon.png' }, { url: origin + '/favicon.ico' }]);   // always tried, whatever the page says
    } catch (_) { throw fail('url'); }
    if (firstError && ['net', 'timeout', 'big'].includes(firstError.code)) { if (firstError.code !== 'net') throw firstError; list = list.slice(-1); }
    for (const c of list) {
      try {
        const got = await this.download(c.url, fetchFn);
        if (got) return { icon: got };
      } catch (_) { /* try next */ }
    }
    throw firstError || fail('none');
  }
}

module.exports = { parseHtml, parseManifest, rank, scoreIcon, hostKey, sniff, decodeDataUrl, IconCache };
