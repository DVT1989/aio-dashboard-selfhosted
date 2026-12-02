'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { parseHtml, parseManifest, rank, hostKey, IconCache } = require('../src/icons');

test('picks apple-touch-icon over small favicon', () => {
  const html = `<link rel="icon" href="/f.ico" sizes="16x16"><link rel="apple-touch-icon" sizes="180x180" href="/a.png">`;
  const { icons } = parseHtml(html, 'https://example.com/app');
  const best = rank(icons)[0];
  assert.equal(best.url, 'https://example.com/a.png');
});

test('handles attribute order, quotes and relative paths', () => {
  const html = `<link href='img/x.svg' type="image/svg+xml" rel='icon'>`;
  const { icons } = parseHtml(html, 'https://example.com/dir/page');
  assert.equal(icons[0].url, 'https://example.com/dir/img/x.svg');
});

test('finds manifest and parses its icons', () => {
  const { manifest } = parseHtml('<link rel="manifest" href="/site.webmanifest">', 'https://a.nl/');
  assert.equal(manifest, 'https://a.nl/site.webmanifest');
  const icons = parseManifest({ icons: [{ src: '/i192.png', sizes: '192x192' }, { src: '/i512.png', sizes: '512x512' }] }, manifest);
  assert.equal(rank(icons)[0].url, 'https://a.nl/i512.png');
});

test('ignores mask-icon and unrelated links', () => {
  const { icons } = parseHtml('<link rel="stylesheet" href="/a.css"><link rel="mask-icon" href="/m.svg">', 'https://a.nl/');
  assert.equal(icons.length, 0);
});

test('hostKey is filesystem safe', () => {
  assert.equal(hostKey('https://unifi.example.com:8443/x'), 'unifi.example.com_8443'.replace('_', ':').replace(':', '_'));
});

test('IconCache downloads, rejects html, and caches', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'icons-'));
  const png = Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(200, 1)]);
  const calls = [];
  const fakeFetch = async (url) => {
    calls.push(url);
    const mk = (body, type, ok = true) => ({ ok, url, type, text: async () => body.toString(), arrayBuffer: async () => body });
    if (url === 'https://site.test/') return mk(Buffer.from('<link rel="icon" href="/bad.png"><link rel="apple-touch-icon" sizes="180x180" href="/good.png">'), 'text/html');
    if (url === 'https://site.test/good.png') return mk(png, 'image/png');
    return mk(Buffer.from('<html>login</html>'.padEnd(200, ' ')), 'text/html');
  };
  const cache = new IconCache(dir, fakeFetch);
  const a = await cache.get('https://site.test/');
  assert.match(a, /^data:image\/png;base64,/);
  const n = calls.length;
  const b = await cache.get('https://site.test/');
  assert.equal(a, b);
  assert.equal(calls.length, n, 'second call served from cache');
});

test('IconCache returns null when nothing is an image', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'icons-'));
  const cache = new IconCache(dir, async (url) => ({ ok: true, url, type: 'text/html', text: async () => '<html></html>', arrayBuffer: async () => Buffer.from('<html></html>'.padEnd(200, ' ')) }));
  assert.equal(await cache.get('https://none.test/'), null);
});

const PNG = (n) => Buffer.concat([Buffer.from('89504e470d0a1a0a', 'hex'), Buffer.alloc(200, n)]);
const ICO = Buffer.concat([Buffer.from('00000100', 'hex'), Buffer.alloc(200, 3)]);
const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'icons-'));
const b64 = (buf) => buf.toString('base64');
// pages: url -> Buffer/string, a number (status) or an Error
const site = (pages) => async (url) => {
  const p = pages[url];
  if (p instanceof Error) throw p;
  const body = Buffer.from(p === undefined || typeof p === 'number' ? 'not found' : p);
  const status = typeof p === 'number' ? p : p === undefined ? 404 : 200;
  return { ok: status === 200, status, url, type: 'application/octet-stream', text: async () => body.toString(), arrayBuffer: async () => body };
};

test('favicon.ico is tried even when the page lists many broken icons', async () => {
  const html = Array.from({ length: 9 }, (_, i) => `<link rel="icon" href="/x${i}.png" sizes="32x32">`).join('');
  const r = await new IconCache(tmp(), site({ 'https://a.test/': html, 'https://a.test/favicon.ico': ICO })).find('https://a.test/');
  assert.equal(r.icon.ext, 'ico');
});

test('favicon.ico is tried when the page itself fails or refuses', async () => {
  const net = new IconCache(tmp(), site({ 'https://a.test/': new Error('reset'), 'https://a.test/favicon.ico': ICO }));
  assert.equal((await net.find('https://a.test/')).icon.ext, 'ico');
  const denied = new IconCache(tmp(), site({ 'https://a.test/': 403, 'https://a.test/favicon.ico': ICO }));
  assert.equal((await denied.find('https://a.test/')).icon.ext, 'ico');
});

test('a link to an image with a generic content-type gives that image', async () => {
  const r = await new IconCache(tmp(), site({ 'https://a.test/logo': PNG(1) })).find('https://a.test/logo');
  assert.equal(b64(r.icon.buf), b64(PNG(1)));
});

test('a failed lookup says why', async () => {
  const code = async (pages, url) => { try { await new IconCache(tmp(), site(pages)).find(url); return 'ok'; } catch (e) { return e.status ? e.code + e.status : e.code; } };
  assert.equal(await code({ 'https://a.test/': 403 }, 'https://a.test/'), 'http403');
  assert.equal(await code({ 'https://a.test/': '<p>x</p>' }, 'https://a.test/'), 'none');
  assert.equal(await code({ 'https://a.test/': new Error('refused') }, 'https://a.test/'), 'net');
  assert.equal(await code({ 'https://a.test/': Object.assign(new Error('x'), { name: 'AbortError' }) }, 'https://a.test/'), 'timeout');
  assert.equal(await code({}, 'https://'), 'url');
});

test('an icon by hand comes from the site, not from the cache or an earlier failure', async () => {
  const pages = { 'https://a.test/': 500 };
  const cache = new IconCache(tmp(), site(pages));
  assert.equal(await cache.get('https://a.test/'), null);
  pages['https://a.test/'] = PNG(1);
  assert.equal(await cache.get('https://a.test/'), null, 'get waits after a failure');
  assert.equal(b64((await cache.find('https://a.test/')).icon.buf), b64(PNG(1)));
});

test('an icon older than a day is looked up again; the old one stays when that fails', async () => {
  const dir = tmp(), pages = { 'https://a.test/': PNG(1) };
  const old = () => { const f = path.join(dir, 'a.test.png'); fs.utimesSync(f, 1, 1); };
  const cache = new IconCache(dir, site(pages));
  const first = await cache.get('https://a.test/');
  old(); pages['https://a.test/'] = 500;
  assert.equal(await cache.get('https://a.test/'), first);
  const again = new IconCache(dir, site(pages)); pages['https://a.test/'] = PNG(2);
  assert.notEqual(await again.get('https://a.test/'), first);
});

test('live favicon: follows changes, per service, survives a restart', async () => {
  const dir = tmp(), pages = { 'https://a.test/1.png': PNG(1), 'https://a.test/2.ico': ICO };
  const cache = new IconCache(dir, site(pages));
  await cache.setLive('s1', 'https://a.test/', ['https://a.test/gone.png', 'https://a.test/1.png']);
  assert.ok(cache.live('s1', 'https://a.test/').endsWith(b64(PNG(1))));
  assert.equal(cache.live('s2', 'https://a.test/'), null, 'another service on the same host');
  assert.equal(cache.live('s1', 'https://b.test/'), null, 'another address');
  await cache.setLive('s1', 'https://a.test/', ['https://a.test/2.ico']);
  assert.ok(new IconCache(dir, site({})).live('s1', 'https://a.test/').endsWith(b64(ICO)));
  assert.equal(await cache.setLive('s1', 'https://a.test/', ['https://a.test/gone.png']), null);
  assert.ok(cache.live('s1', 'https://a.test/').endsWith(b64(ICO)), 'a failed download keeps the old icon');
  await cache.setLive('s1', 'https://a.test/', ['data:image/png;base64,' + b64(PNG(4))]);
  assert.ok(cache.live('s1', 'https://a.test/').endsWith(b64(PNG(4))));
  assert.equal(await cache.setLive('../x', 'https://a.test/', ['https://a.test/1.png']), null, 'no path in an id');
});
