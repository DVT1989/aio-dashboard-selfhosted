'use strict';

// Link to a claude-chat (CCC) installation, same protocol as the Chrome extension:
// pair with a code once, then long-poll for jobs. The tabs are the AIO services (webviews) and FocusTrack.
// Everything runs through claude-bridge, so cursor, glow and scaling behave like for Claude Code in AIO.

const fs = require('fs');
const path = require('path');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
class UserError extends Error {}
const fail = (m) => { throw new UserError(m); };

const KEYMAP = {
  enter: 'Enter', return: 'Enter', esc: 'Escape', escape: 'Escape', tab: 'Tab', backspace: 'Backspace', delete: 'Delete', del: 'Delete',
  space: 'Space', up: 'Up', down: 'Down', left: 'Left', right: 'Right', home: 'Home', end: 'End', pageup: 'PageUp', pagedown: 'PageDown',
};
const MODS = { alt: 'alt', ctrl: 'control', control: 'control', meta: 'meta', cmd: 'meta', win: 'meta', shift: 'shift' };

// like the extension: ref = index, set as data-aio-ref so the bridge's click/type find the element again
const READ_JS = (maxText, maxEl) => `(() => {
  const vis = (el) => { const r = el.getBoundingClientRect(); const cs = getComputedStyle(el); return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none'; };
  const sel = 'a[href],button,input:not([type=hidden]),select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=checkbox],[role=switch],[contenteditable=""],[contenteditable="true"],[onclick]';
  document.querySelectorAll('[data-aio-ref]').forEach((e) => e.removeAttribute('data-aio-ref'));
  const els = [...document.querySelectorAll(sel)].filter(vis).slice(0, ${maxEl});
  const items = els.map((el, i) => {
    el.setAttribute('data-aio-ref', String(i));
    const r = el.getBoundingClientRect();
    const type = el.getAttribute('type') || undefined;
    const o = { ref: i, tag: el.tagName.toLowerCase(), type, role: el.getAttribute('role') || undefined,
      text: (el.innerText || el.value || el.getAttribute('aria-label') || el.title || el.placeholder || '').trim().replace(/\\s+/g, ' ').slice(0, 80),
      x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2), inView: r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth };
    if (el.tagName === 'A') o.href = el.href;
    if (el.name) o.name = el.name;
    if (['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName) && type !== 'password' && el.value) o.value = String(el.value).slice(0, 80);
    if (type === 'password') o.secret = true;
    if (el.checked) o.checked = true;
    if (el.disabled) o.disabled = true;
    return o;
  });
  return { title: document.title, url: location.href, text: (document.body ? document.body.innerText : '').slice(0, ${maxText}),
    scroll: { y: Math.round(scrollY), height: document.documentElement.scrollHeight, viewport: innerHeight }, elements: items };
})()`;

function createCccLink({ dir, bridge, safeStorage, version, onState, onHosts }) {
  const file = path.join(dir, 'ccc-link.json');
  let cfg = null;            // { server, apiBase, tokenEnc, deviceId, name, paused }
  let looping = false, online = false, lastError = null, aborter = null;
  let actief = null;         // { wat, since } while a job runs
  let stopGen = 0;

  const load = () => { if (cfg) return cfg; try { cfg = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { cfg = {}; } return cfg; };
  const save = () => { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, JSON.stringify(cfg), { mode: 0o600 }); };
  const enc = (t) => (safeStorage && safeStorage.isEncryptionAvailable() ? 'e:' + safeStorage.encryptString(t).toString('base64') : 'p:' + Buffer.from(t).toString('base64'));
  const dec = (v) => { if (!v) return null; try { return v.startsWith('e:') ? safeStorage.decryptString(Buffer.from(v.slice(2), 'base64')) : Buffer.from(v.slice(2), 'base64').toString(); } catch (_) { return null; } };
  const token = () => dec(load().tokenEnc);
  const hostOf = (u) => { try { return new URL(u).hostname; } catch (_) { return null; } };
  const status = () => {
    const c = load();
    return { gekoppeld: !!c.tokenEnc, server: c.server || null, naam: c.name || null, online: !!c.tokenEnc && online && !c.paused, gepauzeerd: !!c.paused, fout: lastError, bezig: actief ? actief.wat : null };
  };
  const push = () => { try { onState && onState(status()); } catch (_) {} try { onHosts && onHosts(load().server ? [hostOf(load().server)].filter(Boolean) : []); } catch (_) {} };

  async function api(p, body, tok, signal) {
    const c = load();
    return fetch(`${c.apiBase}/devices/agent${p}`, {
      method: 'POST', signal, headers: { 'Content-Type': 'application/json', ...(tok ? { Authorization: `Bearer ${tok}` } : {}) }, body: JSON.stringify(body ?? {}),
    });
  }

  // ---- tabs = services ----
  async function list() {
    const sv = await bridge.services();
    return sv.map((s, i) => ({ ...s, tab: i + 1 }));
  }
  async function resolve(a) {
    const all = await list();
    if (a.tab === undefined || a.tab === null) {
      const act = all.find((s) => s.active);
      if (!act) fail('Geen actieve dienst; geef een tab op (zie tabs)');
      return act;
    }
    const s = all.find((x) => x.tab === Number(a.tab));
    if (!s) fail(`Tab ${a.tab} bestaat niet (zie tabs)`);
    if (s.disabled) fail(`${s.name} staat uit in AIO`);
    return s;
  }
  const info = (s) => ({ id: s.tab, windowId: 1, active: !!s.active, title: s.name, url: s.url, status: s.wc ? 'complete' : 'niet geladen', controllable: !s.disabled, service: s.id });
  const key = (a) => (a.service || a.id);
  const tabInfo = async (s) => { const n = (await list()).find((x) => x.id === s.id); return n ? info(n) : info(s); };

  const cmds = {
    async tabs() { return { tabs: (await list()).map(info) }; },
    async open(a) {
      // AIO has no free tabs: a known service is opened, an address is not
      const all = await list();
      const u = String(a.url || '');
      const s = all.find((x) => x.url && u && (x.url === u || (hostOf(x.url) && hostOf(x.url) === hostOf(u))));
      if (!s) fail('AIO heeft geen losse tabs: alleen de diensten (zie tabs). Gebruik navigate op een bestaande tab.');
      await bridge.tools.open_service({ service: key(s) });
      return { tab: await tabInfo(s) };
    },
    async navigate(a) {
      if (!/^https?:\/\//i.test(String(a.url || ''))) fail('Alleen http(s)-adressen zijn toegestaan');
      const s = await resolve(a);
      await bridge.tools.navigate({ service: key(s), url: a.url });
      return { tab: await tabInfo(s) };
    },
    async history(a) {
      const s = await resolve(a);
      await bridge.tools.navigate({ service: key(s), action: a.dir === 'back' ? 'back' : a.dir === 'forward' ? 'forward' : 'reload' });
      return { tab: await tabInfo(s) };
    },
    async close() { fail('AIO-tabs zijn de diensten zelf en kunnen niet worden gesloten'); },
    async focus(a) { const s = await resolve(a); await bridge.tools.open_service({ service: key(s) }); return { tab: await tabInfo(s) }; },
    async read(a) {
      const s = await resolve(a);
      const wc = await bridge.wcFor(key(s), true);
      const max = Math.min(Math.max(Number(a.max) || 15000, 500), 60000);
      const out = await wc.executeJavaScript(READ_JS(max, Math.min(Number(a.maxElements) || 200, 500)), true);
      return { tab: s.tab, ...out };
    },
    async screenshot(a) {
      const s = await resolve(a);
      const r = await bridge.tools.screenshot({ service: key(s) });
      return { tab: s.tab, width: r.width, height: r.height, dataB64: r.__image };
    },
    async act(a) {
      const s = await resolve(a);
      const svc = key(s);
      const actions = Array.isArray(a.actions) ? a.actions : [];
      const T = bridge.tools;
      let done = 0;
      const gen = stopGen;
      for (const x of actions) {
        if (gen !== stopGen) fail('Gestopt door de gebruiker');
        if (x.click) await T.click({ service: svc, x: x.click[0], y: x.click[1], button: x.button, clicks: x.double ? 2 : 1 });
        else if (x.click_ref !== undefined || x.click_selector) await T.click({ service: svc, ref: x.click_ref, selector: x.click_selector, button: x.button, clicks: x.double ? 2 : 1 });
        else if (x.move) { const wc = await bridge.wcFor(svc); wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x.move[0]), y: Math.round(x.move[1]) }); }
        else if (x.drag) {
          const wc = await bridge.wcFor(svc); const [x1, y1, x2, y2] = x.drag.map(Math.round);
          wc.sendInputEvent({ type: 'mouseMove', x: x1, y: y1 }); wc.sendInputEvent({ type: 'mouseDown', x: x1, y: y1, button: 'left', clickCount: 1 });
          for (let i = 1; i <= 8; i++) { wc.sendInputEvent({ type: 'mouseMove', x: Math.round(x1 + ((x2 - x1) * i) / 8), y: Math.round(y1 + ((y2 - y1) * i) / 8), modifiers: ['leftButtonDown'] }); await sleep(25); }
          wc.sendInputEvent({ type: 'mouseUp', x: x2, y: y2, button: 'left', clickCount: 1 });
        }
        else if (x.scroll) await T.scroll({ service: svc, dy: Math.max(-30, Math.min(30, x.scroll[2])) * 100 });
        else if (x.fill) {
          if (x.fill.clear !== false) {
            const wc = await bridge.wcFor(svc);
            const sel = x.fill.ref !== undefined ? `[data-aio-ref="${Number(x.fill.ref)}"]` : x.fill.selector;
            const ok = await wc.executeJavaScript(`(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; e.focus(); if (e.select) e.select(); else { const r = document.createRange(); r.selectNodeContents(e); const g = getSelection(); g.removeAllRanges(); g.addRange(r); } return true; })()`, true);
            if (!ok) fail('Invoerveld niet gevonden (lees de pagina opnieuw met read)');
          }
          await T.type({ service: svc, ref: x.fill.ref, selector: x.fill.selector, text: String(x.fill.text ?? '') });
        }
        else if (x.type !== undefined) await T.type({ service: svc, text: String(x.type) });
        else if (x.key) await pressKey(svc, x.key);
        else if (x.wait) await sleep(Math.min(Number(x.wait), 10000));
        done++;
        await sleep(80);
      }
      await sleep(300);
      return { done, tab: await tabInfo(s) };
    },
  };

  async function pressKey(svc, spec) {
    const parts = String(spec).split('+').map((p) => p.trim()).filter(Boolean);
    const last = parts.pop() || '';
    const modifiers = parts.map((p) => MODS[p.toLowerCase()]).filter(Boolean);
    const kc = KEYMAP[last.toLowerCase()] || (last.length === 1 ? last : last);
    const wc = await bridge.wcFor(svc);
    await bridge.focusIn(wc);
    for (const type of ['keyDown', 'char', 'keyUp']) if (type !== 'char' || (last.length === 1 && !modifiers.length)) wc.sendInputEvent({ type, keyCode: kc, modifiers });
  }

  async function runJob(job) {
    if (job.type !== 'browser') fail('AIO Dashboard is een browser: gebruik tabs, read, screen, act of browser');
    if (load().paused) fail('Besturing is gepauzeerd door de gebruiker (AIO › Instellingen › Claude Code)');
    const fn = cmds[job.cmd];
    if (!fn) fail(`Onbekend commando "${job.cmd}"`);
    return bridge.as(() => fn(job.args || {}));
  }

  async function handle(job, tok) {
    const t0 = Date.now();
    const gen = stopGen;
    actief = { wat: job.cmd, since: t0 }; push();
    let res;
    try {
      // stop button: the job result is an error as soon as it is pressed, whatever the page is doing
      let t;
      const stopped = new Promise((_, rej) => { t = setInterval(() => { if (gen !== stopGen) rej(new UserError('Gestopt door de gebruiker in AIO')); }, 150); });
      let out;
      try { out = await Promise.race([runJob(job), stopped]); } finally { clearInterval(t); }
      const { dataB64, ...data } = out || {};
      res = { id: job.id, ok: true, data, ...(dataB64 ? { dataB64 } : {}), durationMs: Date.now() - t0 };
    } catch (e) {
      res = { id: job.id, ok: false, error: e instanceof UserError ? e.message : `Fout in AIO: ${(e && e.message) || e}`, durationMs: Date.now() - t0 };
    }
    actief = null; push();
    for (let i = 0; i < 3; i++) { try { const r = await api('/result', res, tok); if (r.ok) return; } catch (_) { /* again */ } await sleep(500); }
  }

  let chain = Promise.resolve();
  async function loop() {
    if (looping) return;
    looping = true;
    let fails = 0;
    try {
      for (;;) {
        const tok = token();
        if (!tok || !load().apiBase) break;
        try {
          if (!online) { const r = await api('/inventory', { inventory: { os: 'AIO Dashboard', model: 'AIO Dashboard (Electron)', agentVersion: version } }, tok); if (r.status === 401) { await unlinkLocal(); break; } }
          const ac = (aborter = new AbortController());
          const res = await api('/poll', { version }, tok, ac.signal);
          if (res.status === 401) { await unlinkLocal(); break; }
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          const j = await res.json();
          if (!online || fails || lastError) { online = true; lastError = null; push(); }
          fails = 0;
          for (const job of j.jobs || []) chain = chain.then(() => handle(job, tok));
        } catch (e) {
          if (!token()) break;
          fails++;
          if (online || !lastError) { online = false; lastError = `Geen verbinding: ${(e && e.message) || e}`.slice(0, 160); push(); }
          await sleep(Math.min(30000, 1500 * fails));
        }
      }
    } finally { looping = false; aborter = null; }
  }

  async function unlinkLocal() {
    const c = load(); cfg = { paused: false };
    try { fs.unlinkSync(file); } catch (_) {}
    cfg = {}; online = false; lastError = null; void c; push();
  }

  async function pair(server, code, name) {
    server = String(server || '').trim().replace(/\/+$/, '');
    if (!/^https?:\/\//.test(server)) fail('Vul het adres van Claude Chat in, bijvoorbeeld https://claude.voorbeeld.nl');
    if (!String(code || '').trim()) fail('Vul de koppelcode in');
    const body = { code: String(code).trim(), hostname: String(name || 'AIO Dashboard').slice(0, 80), os: 'browser', osName: 'AIO Dashboard', arch: process.arch, version };
    let last = null;
    for (const base of [`${server}/api`, server]) {
      let res;
      try { res = await fetch(`${base}/devices/agent/enroll`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }); }
      catch (e) { fail(`Geen verbinding met ${server}: ${e.message}`); }
      const ct = res.headers.get('content-type') || '';
      if (!ct.includes('json')) { last = `HTTP ${res.status}`; continue; }
      const j = await res.json().catch(() => ({}));
      if (!res.ok) fail(j.error || `Koppelen mislukt (HTTP ${res.status})`);
      cfg = { server, apiBase: base, tokenEnc: enc(j.token), deviceId: j.deviceId, name: j.name, paused: false };
      save(); online = false; lastError = null; push(); void loop();
      return status();
    }
    fail(`Server antwoordt niet als Claude Chat (${last})`);
  }

  async function unpair() {
    const tok = token();
    if (tok) { try { await api('/unenroll', {}, tok); } catch (_) {} }
    stopGen++;
    await unlinkLocal();
    try { aborter && aborter.abort(); } catch (_) {}
    return status();
  }

  return {
    status,
    start() { load(); push(); if (token()) void loop(); },
    pair, unpair,
    stop() { return this.pause(true); },     // the stop button: cancels the running job and pauses control until the user allows it again
    pause(on) { load().paused = !!on; if (on) stopGen++; save(); push(); return status(); },
  };
}

module.exports = { createCccLink, READ_JS };
