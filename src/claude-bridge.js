'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { AsyncLocalStorage } = require('async_hooks');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function createBridge({ dir, webContents, renderer, allowed, onActivity, ft, focusTerug, sessie }) {
  // Which chat session makes the current call (from the MCP header); Claude Code in a terminal has none ('extern').
  const ctxStore = new AsyncLocalStorage();
  const ctx = () => ctxStore.getStore() || { uid: 'extern', key: null };
  const file = path.join(dir, 'claude-bridge.json');
  let server = null, token = null, starting = null, startGen = 0;

  const fail = (status, message) => Object.assign(new Error(message), { status });
  const ftAllowed = () => !!(ft && ft.allowed());

  async function services() {
    const list = JSON.parse(await renderer(`JSON.stringify(state.config.services.map((s) => { const wv = webviews.get(s.id); let wc = null; try { wc = wv ? wv.getWebContentsId() : null; } catch (_) {} return { id: s.id, name: s.name, url: s.url, wc, active: !ft.open && settings().activeServiceId === s.id, disabled: !!s.disabled }; }).concat(ftOn() ? [(() => { let wc = null; try { wc = ft.wv ? ft.wv.getWebContentsId() : null; } catch (_) {} return { id: 'focustrack', name: 'FocusTrack', url: 'focustrack://app', wc, active: !!ft.open, disabled: false }; })()] : []))`));
    const ok = new Set(allowed());
    return list.map((s) => ({ ...s, allowed: s.id === 'focustrack' ? ftAllowed() : ok.has(s.id) }));
  }
  // The session you look at (the free one, or the one pinned to the service on screen) works in front, as before.
  // Any other session works in the background: it never switches the screen; in the service on screen it first asks.
  async function voorgrond(c) {
    if (c.uid === 'extern') return true;
    if (!c.key) return false;
    try { return (await renderer('cpZichtbaar()')) === c.key; } catch (_) { return true; }
  }
  const NEE = (naam) => fail(403, `De gebruiker wil nu niet dat je in ${naam} werkt (die is daar zelf bezig). Doe het later of vraag het in de chat.`);
  async function target(id, { open = false } = {}) {
    const c = ctx();
    const all = await services();
    const s = all.find((x) => x.id === id || x.name.toLowerCase() === String(id || '').toLowerCase());
    if (!s) throw fail(404, 'Dienst niet gevonden');
    if (!s.allowed && !c.alle) throw fail(403, `Geen toestemming voor ${s.name}. Zet de dienst aan in AIO › Instellingen › Gedrag › Claude Code.`);
    if (await voorgrond(c)) {
      if (open || !s.wc) { await renderer(s.id === 'focustrack' ? 'closeAllModals(); openFocusTrack(); true' : `activate(${JSON.stringify(s.id)}); true`); for (let i = 0; i < 40; i++) { const x = (await services()).find((y) => y.id === s.id); if (x && x.wc) { s.wc = x.wc; break; } await sleep(250); } await sleep(open ? 400 : 0); }
      const wc = s.wc ? webContents.fromId(s.wc) : null;
      if (!wc || wc.isDestroyed()) throw fail(409, 'De dienst is nog niet geladen');
      return { s, wc, bg: false };
    }
    // ---- background session ----
    const st = staat(c.uid);
    if (st.nee.has(s.id)) throw NEE(s.name);
    if (s.id === 'focustrack' && !s.active) throw fail(409, 'FocusTrack staat niet open. Gebruik ft_read / ft_write: die werken op de achtergrond.');
    if (!s.wc) {
      // load it without showing it
      await renderer(`(() => { const v = findService(${JSON.stringify(s.id)}); if (v && !v.disabled) getOrCreateWebview(v); return true; })()`);
      for (let i = 0; i < 40 && !s.wc; i++) { const x = (await services()).find((y) => y.id === s.id); if (x && x.wc) s.wc = x.wc; else await sleep(250); }
    }
    const wc = s.wc ? webContents.fromId(s.wc) : null;
    if (!wc || wc.isDestroyed()) throw fail(409, 'De dienst is nog niet geladen');
    if (s.id !== 'focustrack') renderer(`(() => { state.lastActive[${JSON.stringify(s.id)}] = nowMs(); return true; })()`).catch(() => {});   // keep it awake
    let l = st.leen.get(s.id);
    if (!l && s.id !== c.key) {
      // borrowed: remember where the page was, to put it back when this turn is done
      let y = 0; try { y = Number(await js(wc, 'scrollY')) || 0; } catch (_) {}
      l = { wc, naam: s.name, url: wc.getURL(), y, ok: false };
      st.leen.set(s.id, l);
    }
    if (s.active && l && !l.ok) {
      // the user is looking at this service: ask first
      let ja = false; try { ja = !!(await renderer(`cpToestemming(${JSON.stringify(s.name)})`)); } catch (_) {}
      if (!ja) { st.nee.add(s.id); st.leen.delete(s.id); throw NEE(s.name); }
      l.ok = true;
    }
    return { s, wc, bg: !s.active };
  }
  const js = (wc, code) => wc.executeJavaScript(code, true);
  // keyboard focus for the service, without pulling AIO in front of another app the user is working in
  const focusIn = async (wc) => { let voor = false; try { voor = !!(await renderer('document.hasFocus()')); } catch (_) {} if (voor) wc.focus(); };
  // css px per screenshot px, per webContents (screenshots are scaled to the page's css width)
  const scales = new Map();
  // Finds a point on the element that really receives the click (not covered by a header, overlay or toast).
  const POINT_JS = (sel) => `(async () => {
    const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return null;
    const vis = (q) => q.bottom > 0 && q.right > 0 && q.top < innerHeight && q.left < innerWidth;
    let q = e.getBoundingClientRect();
    if (!vis(q) || q.top < 0 || q.bottom > innerHeight) { e.scrollIntoView({ block: 'center', inline: 'nearest', behavior: 'instant' }); await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); q = e.getBoundingClientRect(); }
    const hits = (h) => h && (h === e || e.contains(h) || (h.contains(e) && h.matches('a,button,label,summary,[role],[onclick],[tabindex]')));
    const tries = [[.5, .5], [.3, .5], [.7, .5], [.5, .3], [.5, .7], [.2, .2], [.8, .2], [.2, .8], [.8, .8]];
    for (const [fx, fy] of tries) {
      const x = q.left + q.width * fx, y = q.top + q.height * fy;
      if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) continue;
      if (hits(document.elementFromPoint(x, y))) return { x, y };
    }
    const h = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
    return { x: q.left + q.width / 2, y: q.top + q.height / 2, covered: h ? (h.tagName.toLowerCase() + (h.id ? '#' + h.id : '') + ' "' + (h.innerText || h.getAttribute('aria-label') || '').trim().slice(0, 40) + '"') : 'niets' };
  })()`;
  async function point(wc, a) {
    if (a.ref) a = { ...a, selector: refSel(a.ref) };
    if (a.selector) {
      const r = await js(wc, POINT_JS(a.selector));
      if (!r) throw fail(404, 'Element niet gevonden: ' + a.selector);
      return r;
    }
    if (a.x == null || a.y == null) throw fail(400, 'Geef selector of x en y');
    const k = scales.get(wc.id) || 1;
    return { x: Number(a.x) * k, y: Number(a.y) * k };
  }
  const activity = (s, wat) => { try { if (onActivity) onActivity({ id: s.id, naam: s.name, wat }); } catch (_) {} };
  // Claude's cursor, injected into the service page. One session = one chat turn:
  // fade in at the centre -> glide (soft curve) to targets and click -> work without the mouse: glide to the centre
  // and turn into a spinning ring -> done: back to the centre and fade out. Transform/opacity only (WAAPI).
  const CURSOR_LIB = `(() => {
    if (window.__aioCursor) return window.__aioCursor;
    const C = '#D97757', reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const OUT = 'cubic-bezier(.23,1,.32,1)', INOUT = 'cubic-bezier(.77,0,.175,1)';
    const c = document.createElement('div');
    c.style.cssText = 'position:fixed;left:0;top:0;z-index:2147483647;pointer-events:none;opacity:0;will-change:transform,opacity';
    c.innerHTML = '<b style="position:absolute;left:-3px;top:-2px;width:24px;height:24px;transform-origin:4px 3px"><svg width="24" height="24" viewBox="0 0 24 24" style="overflow:visible;filter:drop-shadow(0 2px 4px rgba(0,0,0,.35))"><path d="M3.5 2.2 19.6 11.1c.8.4.7 1.6-.2 1.8l-6.4 1.6-3 5.9c-.4.8-1.6.7-1.8-.2L2.2 3.6c-.2-.9.6-1.7 1.3-1.4Z" fill="' + C + '" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/></svg></b>'
      + '<i style="position:absolute;left:-14px;top:-14px;width:28px;height:28px;opacity:0;transform:scale(.5);filter:drop-shadow(0 1px 2px rgba(0,0,0,.45)) drop-shadow(0 0 6px rgba(0,0,0,.18))"><svg width="28" height="28" viewBox="0 0 28 28" style="display:block"><circle cx="14" cy="14" r="11" fill="none" stroke="rgba(255,255,255,.9)" stroke-opacity=".28" stroke-width="3.5"/><circle cx="14" cy="14" r="11" fill="none" stroke="' + C + '" stroke-width="3.5" stroke-linecap="round" stroke-dasharray="22 47.1"/></svg></i>'
      + '<span style="position:absolute;left:18px;top:20px;padding:2px 8px;border-radius:999px;background:' + C + ';color:#fff;font:600 11px/16px system-ui,Segoe UI,sans-serif;white-space:nowrap;box-shadow:0 2px 8px rgba(0,0,0,.25)">Claude</span>';
    document.documentElement.appendChild(c);
    const pijl = c.querySelector('b'), ring = c.querySelector('i'), label = c.querySelector('span');
    const mid = () => [Math.round(innerWidth / 2), Math.round(innerHeight / 2)];
    let [x, y] = mid(), anim = null, hide = 0, sessie = false, zicht = false, vorm = 'pijl', draai = null;
    c.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
    const cur = () => { const m = new DOMMatrixReadOnly(getComputedStyle(c).transform); return [m.m41, m.m42]; };
    const fade = (on, ms) => { if (zicht === on) return 0; zicht = on; c.animate([{ opacity: on ? 0 : 1, transform: c.style.transform + ' scale(' + (on ? .85 : 1) + ')' }, { opacity: on ? 1 : 0, transform: c.style.transform + ' scale(' + (on ? 1 : .85) + ')' }], { duration: reduce ? 1 : ms, easing: OUT }); c.style.opacity = on ? '1' : '0'; return ms; };
    // outside a chat turn (e.g. Claude Code in a terminal) the cursor hides itself after a while
    const houdVast = () => { clearTimeout(hide); if (!sessie) hide = setTimeout(() => fade(false, 260), 3200); };
    const zetVorm = (v) => {
      if (vorm === v) return 0;
      vorm = v;
      const r = v === 'ring', ms = reduce ? 1 : 220;
      pijl.animate([{ opacity: r ? 1 : 0, transform: 'scale(' + (r ? 1 : .6) + ')' }, { opacity: r ? 0 : 1, transform: 'scale(' + (r ? .6 : 1) + ')' }], { duration: ms, easing: OUT, fill: 'forwards' });
      ring.animate([{ opacity: r ? 0 : 1, transform: 'scale(' + (r ? .5 : 1) + ')' }, { opacity: r ? 1 : 0, transform: 'scale(' + (r ? 1 : .5) + ')' }], { duration: ms, easing: OUT, fill: 'forwards' });
      label.animate([{ transform: 'translate(' + (r ? 0 : 2) + 'px,' + (r ? 0 : -30) + 'px)' }, { transform: 'translate(' + (r ? 2 : 0) + 'px,' + (r ? -30 : 0) + 'px)' }], { duration: ms, easing: OUT, fill: 'forwards' });
      if (r) { if (draai) draai.cancel(); draai = ring.firstChild.animate([{ transform: 'rotate(0turn)' }, { transform: 'rotate(1turn)' }], { duration: reduce ? 2400 : 800, iterations: Infinity }); }
      else if (draai) { const d = draai; setTimeout(() => d.cancel(), ms); draai = null; }
      return ms;
    };
    const api = {
      el: c,
      get sessie() { return sessie; },
      // a chat turn starts working in this page: appear at the centre first
      start() {
        sessie = true; clearTimeout(hide);
        if (zicht) return 0;
        if (anim) { anim.cancel(); anim = null; }
        [x, y] = mid(); c.style.transform = 'translate3d(' + x + 'px,' + y + 'px,0)';
        zetVorm('pijl');
        return fade(true, 300);
      },
      move(tx, ty) {
        const vorm0 = zetVorm('pijl');
        if (!zicht) fade(true, 220);
        houdVast();
        let [fx, fy] = anim ? cur() : [x, y];
        if (anim) anim.cancel();
        const d = Math.hypot(tx - fx, ty - fy);
        const dur = reduce || d < 2 ? 0 : Math.round(Math.min(650, Math.max(260, 170 + d * 0.42)));
        x = tx; y = ty; c.style.transform = 'translate3d(' + tx + 'px,' + ty + 'px,0)';
        if (!dur) { anim = null; return vorm0; }
        // quadratic curve with a gentle sideways bend, sampled into keyframes; one easing over the whole path
        const bend = Math.min(60, d * 0.12), nx = -(ty - fy) / d, ny = (tx - fx) / d;
        const cx = (fx + tx) / 2 + nx * bend, cy = (fy + ty) / 2 + ny * bend, k = [];
        for (let i = 0; i <= 14; i++) { const t = i / 14, u = 1 - t; k.push({ transform: 'translate3d(' + (u * u * fx + 2 * u * t * cx + t * t * tx) + 'px,' + (u * u * fy + 2 * u * t * cy + t * t * ty) + 'px,0)' }); }
        anim = c.animate(k, { duration: dur, easing: INOUT });
        anim.onfinish = () => { anim = null; };
        return Math.max(dur, vorm0);
      },
      click() {
        houdVast();
        if (reduce) return;
        pijl.animate([{ transform: 'scale(1)' }, { transform: 'scale(.82)' }, { transform: 'scale(1)' }], { duration: 220, easing: OUT });
        const r = document.createElement('div');
        r.style.cssText = 'position:fixed;left:' + (x - 18) + 'px;top:' + (y - 18) + 'px;width:36px;height:36px;border-radius:50%;border:2px solid ' + C + ';background:' + C + '22;pointer-events:none;z-index:2147483646';
        document.documentElement.appendChild(r);
        r.animate([{ transform: 'scale(.35)', opacity: .9 }, { transform: 'scale(1.5)', opacity: 0 }], { duration: 480, easing: OUT }).onfinish = () => r.remove();
      },
      // working without the mouse: to the centre, arrow becomes a spinning ring
      bulk() {
        if (!zicht) api.start();
        const [mx, my] = mid();
        const t = api.move(mx, my);
        setTimeout(() => { if (x === mx && y === my) zetVorm('ring'); }, t);
        return t + 220;
      },
      // the chat turn is done: back to the centre and fade out
      end() {
        sessie = false; clearTimeout(hide);
        if (!zicht) return 0;
        const [mx, my] = mid();
        const t = api.move(mx, my);
        setTimeout(() => { if (sessie) return; zetVorm('pijl'); fade(false, 320); }, t + 120);
        return t + 440;
      },
    };
    return (window.__aioCursor = api);
  })()`;
  // Per chat session: working or not, the page that holds its cursor, and the services it borrowed this turn.
  const sessies = new Map();
  const staat = (uid) => { let x = sessies.get(uid); if (!x) { x = { werkend: false, laatsteWc: null, bulkT: 0, leen: new Map(), nee: new Set() }; sessies.set(uid, x); } return x; };
  const alive = (wc) => wc && !wc.isDestroyed();
  async function cursor(wc, p) {
    const st = staat(ctx().uid);
    clearTimeout(st.bulkT);
    if (st.laatsteWc && st.laatsteWc !== wc && alive(st.laatsteWc)) js(st.laatsteWc, 'window.__aioCursor ? window.__aioCursor.end() : 0').catch(() => {});
    st.laatsteWc = wc;
    try {
      if (st.werkend) { const t = Number(await js(wc, `${CURSOR_LIB}.sessie ? 0 : ${CURSOR_LIB}.start()`)) || 0; if (t) await sleep(t + 60); }
      return Number(await js(wc, `${CURSOR_LIB}.move(${Math.round(p.x)}, ${Math.round(p.y)})`)) || 0;
    } catch (_) { return 0; }
  }
  // non-mouse work (reading, FocusTrack, scripts, waiting): after a short pause without mouse actions, centre + ring
  const BULK = new Set(['get_page', 'evaluate', 'wait_for', 'ft_read', 'ft_write', 'memory_list', 'memory_add', 'memory_remove', 'navigate']);
  async function bulkWc(c, st) {
    if (alive(st.laatsteWc)) return st.laatsteWc;
    if (!(await voorgrond(c))) return null;
    try { const s = (await services()).find((x) => x.active && x.wc && x.allowed); return s ? webContents.fromId(s.wc) : null; } catch (_) { return null; }
  }
  function bijTool(name) {
    const c = ctx(), st = staat(c.uid);
    if (!st.werkend || !BULK.has(name)) return;
    clearTimeout(st.bulkT);
    st.bulkT = setTimeout(async () => {
      if (!st.werkend) return;
      const wc = await bulkWc(c, st);
      if (!alive(wc)) return;
      st.laatsteWc = wc;
      js(wc, `${CURSOR_LIB}.bulk()`).catch(() => {});
    }, 450);
  }
  // Turn done: every borrowed page back where it was, and a thank-you where the user said yes.
  async function terugzetten(st) {
    const leen = [...st.leen.values()]; st.leen.clear(); st.nee.clear();
    for (const l of leen) {
      if (!alive(l.wc)) continue;
      try {
        if (l.wc.getURL() !== l.url && /^https?:/i.test(l.url)) await l.wc.loadURL(l.url).catch(() => {});
        if (l.y) await js(l.wc, `window.scrollTo(0, ${l.y}); true`).catch(() => {});
      } catch (_) {}
      if (l.ok) renderer(`cpDank(${JSON.stringify(l.naam)}); true`).catch(() => {});
    }
  }
  function setBusy(uid, on) {
    const st = staat(uid || 'extern');
    st.werkend = !!on;
    clearTimeout(st.bulkT);
    if (st.werkend) { st.nee.clear(); return; }
    const wc = st.laatsteWc; st.laatsteWc = null;
    const klaar = alive(wc) ? js(wc, 'window.__aioCursor ? window.__aioCursor.end() : 0').then((t) => sleep((Number(t) || 0) + 50)).catch(() => {}) : Promise.resolve();
    klaar.then(() => terugzetten(st)).catch(() => {});
  }
  const cursorClick = (wc) => js(wc, `${CURSOR_LIB}.click(); true`).catch(() => {});
  const describeAt = (wc, p) => js(wc, `(() => { const h = document.elementFromPoint(${p.x}, ${p.y}); if (!h) return null; const b = h.closest('a,button,input,select,textarea,label,[role]') || h; return b.tagName.toLowerCase() + (b.getAttribute('role') ? '[' + b.getAttribute('role') + ']' : '') + ' "' + (b.getAttribute('aria-label') || b.innerText || b.value || b.title || '').replace(/\\s+/g, ' ').trim().slice(0, 60) + '"'; })()`).catch(() => null);
  const refSel = (ref) => `[data-aio-ref="${String(ref).replace(/"/g, '')}"]`;
  const key = (wc, k) => { for (const type of ['keyDown', 'char', 'keyUp']) if (type !== 'char' || k.length === 1) wc.sendInputEvent({ type, keyCode: k }); };

  const tools = {
    async find(a) {
      const { s, wc } = await target(a.service);
      activity(s, 'zoekt op de pagina');
      const q = JSON.stringify(String(a.query || '').toLowerCase());
      const list = await js(wc, `(() => {
        const q = ${q};
        const sel = 'a[href],button,input,select,textarea,summary,[role=button],[role=link],[role=tab],[role=menuitem],[role=option],[role=checkbox],[role=radio],[role=switch],[role=combobox],[contenteditable=true],[onclick],[tabindex]:not([tabindex="-1"])';
        const out = []; let n = 0;
        for (const e of document.querySelectorAll(sel)) {
          const r = e.getBoundingClientRect();
          if (r.width < 2 || r.height < 2 || r.bottom < 0 || r.right < 0 || r.top > innerHeight * 3) continue;
          const st = getComputedStyle(e); if (st.visibility === 'hidden' || st.display === 'none') continue;
          const label = (e.getAttribute('aria-label') || e.innerText || e.value || e.placeholder || e.title || e.name || '').replace(/\s+/g, ' ').trim().slice(0, 100);
          if (q && !label.toLowerCase().includes(q)) continue;
          const ref = String(++n); e.setAttribute('data-aio-ref', ref);
          const o = { ref, tag: e.tagName.toLowerCase(), role: e.getAttribute('role') || e.type || '', label, x: Math.round(r.left + r.width / 2), y: Math.round(r.top + r.height / 2) };
          if (e.tagName === 'SELECT') o.options = [...e.options].slice(0, 50).map((x) => x.text.trim());
          if (e.type === 'checkbox' || e.type === 'radio') o.checked = e.checked;
          out.push(o); if (out.length >= 150) break;
        }
        return out;
      })()`);
      return { url: wc.getURL(), elements: list, hint: 'Use click / type / select_option with ref.' };
    },
    async select_option(a) {
      const { s, wc } = await target(a.service);
      activity(s, 'kiest een optie');
      const sel = a.ref ? refSel(a.ref) : a.selector;
      const r = await js(wc, `(() => { const e = document.querySelector(${JSON.stringify(sel || '')}); if (!e || e.tagName !== 'SELECT') return 'Geen keuzelijst gevonden'; const want = ${JSON.stringify(String(a.option || '').toLowerCase())}; const o = [...e.options].find((x) => x.text.trim().toLowerCase() === want || x.value.toLowerCase() === want) || [...e.options].find((x) => x.text.toLowerCase().includes(want)); if (!o) return 'Optie niet gevonden'; e.value = o.value; e.dispatchEvent(new Event('input', { bubbles: true })); e.dispatchEvent(new Event('change', { bubbles: true })); return 'Gekozen: ' + o.text.trim(); })()`);
      return { result: r };
    },
    async list_services() { return (await services()).map(({ id, name, url, active, allowed, disabled }) => ({ id, name, url, active, allowed, disabled })); },
    async open_service(a) { const { s, wc, bg } = await target(a.service, { open: true }); return { opened: s.name, url: wc.getURL(), title: wc.getTitle(), ...(bg ? { achtergrond: 'Geladen op de achtergrond; het scherm van de gebruiker wisselt niet.' } : {}) }; },
    async get_page(a) {
      const { s, wc } = await target(a.service);
      activity(s, 'leest');
      const mode = a.mode || 'text';
      const sel = JSON.stringify(a.selector || 'body');
      const max = Math.min(Number(a.max_chars) || 40000, 200000);
      const body = await js(wc, mode === 'html' ? `(document.querySelector(${sel}) || document.body).outerHTML` : mode === 'links'
        ? `JSON.stringify([...document.querySelectorAll('a[href]')].slice(0, 500).map((a) => ({ text: (a.innerText || '').trim().slice(0, 120), href: a.href })))`
        : `(document.querySelector(${sel}) || document.body).innerText`);
      return { url: wc.getURL(), title: wc.getTitle(), content: String(body || '').slice(0, max), truncated: String(body || '').length > max };
    },
    async screenshot(a) {
      const { s, wc } = await target(a.service, { open: true });
      activity(s, 'kijkt');
      // keep Claude's own cursor out of the picture
      await js(wc, `(() => { const c = window.__aioCursor && window.__aioCursor.el; if (c) c.style.visibility = 'hidden'; return true; })()`).catch(() => {});
      await sleep(40);
      const img = await wc.capturePage();
      js(wc, `(() => { const c = window.__aioCursor && window.__aioCursor.el; if (c) c.style.visibility = ''; return true; })()`).catch(() => {});
      // Scale to the page's css width so a pixel in the image is a pixel for click(x, y).
      const cssW = Number(await js(wc, 'innerWidth').catch(() => 0)) || img.getSize().width;
      const w = Math.min(cssW, 1600);
      const scaled = img.resize({ width: w, quality: 'best' });
      scales.set(wc.id, cssW / w);
      return { __image: scaled.toJPEG(82).toString('base64'), width: scaled.getSize().width, height: scaled.getSize().height };
    },
    async click(a) {
      const t = await target(a.service), { s, wc } = t;
      if (!a._stil) activity(s, 'klikt');
      const p = await point(wc, a);
      const dur = Number(await cursor(wc, p)) || 0;
      await sleep(dur + 60);
      const n = Number(a.clicks) || 1;
      // AIO not in front (the user works in another app): click inside the page, so the window is not pulled forward
      let voor = true; try { voor = !!(await renderer('document.hasFocus()')); } catch (_) {}
      if (!voor || t.bg) {
        cursorClick(wc);
        const r = await js(wc, `(() => { const x = ${p.x}, y = ${p.y}; let e = ${a.ref || a.selector ? `document.querySelector(${JSON.stringify(a.ref ? refSel(a.ref) : a.selector)})` : 'null'}; if (!e || ${p.covered ? 'false' : 'true'} && !(e === document.elementFromPoint(x, y) || e.contains(document.elementFromPoint(x, y)))) e = document.elementFromPoint(x, y) || e; if (!e) return null; const o = { bubbles: true, cancelable: true, view: window, clientX: x, clientY: y, button: 0 }; for (const t of ['pointerdown', 'mousedown']) e.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, o)); if (e.focus) e.focus(); for (const t of ['pointerup', 'mouseup']) e.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, o)); e.click(); return e.tagName.toLowerCase() + ' "' + (e.getAttribute('aria-label') || e.innerText || e.value || '').replace(/\s+/g, ' ').trim().slice(0, 60) + '"'; })()`);
        return { clicked: { x: Math.round(p.x), y: Math.round(p.y) }, hit: r };
      }
      if (p.covered && (a.ref || a.selector)) {
        // something lies on top of the element: click it directly instead of what is in front
        const sel = a.ref ? refSel(a.ref) : a.selector;
        cursorClick(wc);
        await js(wc, `(() => { const e = document.querySelector(${JSON.stringify(sel)}); if (!e) return false; for (const t of ['pointerdown', 'mousedown', 'pointerup', 'mouseup']) e.dispatchEvent(new (t.startsWith('pointer') ? PointerEvent : MouseEvent)(t, { bubbles: true, cancelable: true, view: window, button: 0 })); e.click(); return true; })()`);
        return { clicked: { x: Math.round(p.x), y: Math.round(p.y) }, note: 'Element lag onder ' + p.covered + '; direct aangeklikt.' };
      }
      const z = wc.getZoomFactor() || 1;
      const x = Math.round(p.x * z), y = Math.round(p.y * z), button = a.button || 'left';
      wc.sendInputEvent({ type: 'mouseMove', x, y });
      await sleep(40);
      cursorClick(wc);
      wc.sendInputEvent({ type: 'mouseDown', x, y, button, clickCount: n });
      await sleep(30);
      wc.sendInputEvent({ type: 'mouseUp', x, y, button, clickCount: n });
      return { clicked: { x: Math.round(p.x), y: Math.round(p.y) }, hit: await describeAt(wc, p) };
    },
    async type(a) {
      const { s, wc, bg } = await target(a.service);
      activity(s, 'typt');
      if (a.ref) a = { ...a, selector: refSel(a.ref) };
      if (a.selector) {
        // like a person: move the mouse to the field and click into it, then type
        await tools.click({ service: a.service, selector: a.selector, _stil: true });
        await js(wc, `(() => { const e = document.querySelector(${JSON.stringify(a.selector)}); if (e && document.activeElement !== e && !e.contains(document.activeElement)) e.focus(); return true; })()`);
      }
      if (bg) {
        // background: type inside the page, without taking the keyboard from what the user is doing
        await js(wc, `(() => { const t = ${JSON.stringify(String(a.text || ''))}; if (document.execCommand('insertText', false, t)) return true; const e = document.activeElement; if (e && 'value' in e) { e.value += t; e.dispatchEvent(new Event('input', { bubbles: true })); } return true; })()`);
      } else {
        await focusIn(wc);
        await wc.insertText(String(a.text || ''));
      }
      if (a.submit) key(wc, 'Enter');
      return { typed: String(a.text || '').length };
    },
    async press_key(a) { const { wc, bg } = await target(a.service); if (!bg) await focusIn(wc); key(wc, String(a.key || 'Enter')); return { pressed: a.key }; },
    async scroll(a) { const { wc } = await target(a.service); await js(wc, `window.scrollBy(0, ${Number(a.dy) || 600}); true`); return { scrolled: Number(a.dy) || 600 }; },
    async navigate(a) {
      const { wc } = await target(a.service);
      if (a.action === 'back') wc.goBack(); else if (a.action === 'forward') wc.goForward(); else if (a.action === 'reload') wc.reload();
      else { if (!/^https?:\/\//i.test(String(a.url || ''))) throw fail(400, 'Geef een http(s)-adres'); await wc.loadURL(String(a.url)); }
      await sleep(800);
      return { url: wc.getURL(), title: wc.getTitle() };
    },
    async evaluate(a) { const { wc } = await target(a.service); const v = await js(wc, String(a.script || '')); let out; try { out = JSON.stringify(v); } catch (_) { out = String(v); } return { result: out === undefined ? null : String(out).slice(0, 100000) }; },
    async wait_for(a) {
      const { wc } = await target(a.service);
      const until = Date.now() + Math.min(Number(a.timeout_ms) || 10000, 60000);
      while (Date.now() < until) { if (await js(wc, `!!document.querySelector(${JSON.stringify(a.selector)})`)) return { found: true }; await sleep(300); }
      return { found: false };
    },

    // ---- memory: lives in the AIO configuration, so it syncs to every pc ----
    async memory_list() { return JSON.parse(await renderer('JSON.stringify(settings().claudeGeheugen || [])')); },
    async memory_add(a) {
      const tekst = String(a.text || a.tekst || '').trim().slice(0, 500);
      if (!tekst) throw fail(400, 'Geef text');
      return JSON.parse(await renderer(`JSON.stringify(geheugenMuteer('add', ${JSON.stringify(tekst)}))`));
    },
    async memory_remove(a) { return JSON.parse(await renderer(`JSON.stringify(geheugenMuteer('remove', ${JSON.stringify(String(a.id || ''))}))`)); },

    // ---- FocusTrack: direct access to the time registration (same data as the FocusTrack window) ----
    async ft_read(a) {
      ftCheck();
      const wat = String(a.what || 'dag');
      const date = a.date || vandaag();
      if (wat === 'dag') return ftDag(await ft.call('dag', { date }));
      if (wat === 'week') {
        const w = await ft.call('week', { date });
        return { dagen: w.dagen, bevestigd: w.bevestigd, totaalUren: uren(w.totaal), totaalPerDag: w.totalenPerDag.map(uren), klanten: w.rijen.filter((r) => r.totaal > 0).map((r) => ({ klant: r.naam, klantId: r.klantId, soort: r.soort, totaalUren: uren(r.totaal), perDag: r.perDag.map(uren) })) };
      }
      if (wat === 'klanten') return (await ft.call('klanten', {})).klanten.map((k) => ({ id: k.id, naam: k.naam, soort: k.soort, actief: k.actief, kleur: k.kleur, regels: (k.regels || []).length }));
      if (['suggesties', 'status', 'instellingen', 'werkplekken', 'favorieten'].includes(wat)) return ft.call(wat, {});
      if (wat === 'regels') {
        const k = a.klant != null ? await ftKlant(a.klant) : {};
        return ft.call('regels', { klantId: k.klantId, soort: k.soort, date: a.date, zoek: a.zoek || a.term, limit: a.limit });
      }
      if (wat === 'ongedaan') return ft.call('ongedaanLijst', {});
      throw fail(400, 'Onbekend: ' + wat);
    },
    async ft_write(a) {
      ftCheck();
      const act = String(a.action || '');
      if (!FT_WRITE.has(act)) throw fail(400, 'Onbekende actie: ' + act + '. Kies uit: ' + [...FT_WRITE].join(', '));
      const date = a.date || vandaag();
      const args = { ...a }; delete args.action; delete args.service;
      if (act === 'ongedaan' && !args.token && typeof args.term === 'string' && /^u_[a-z0-9]+$/i.test(args.term)) { args.token = args.term; delete args.term; }
      // klant by name -> klantId; times as HH:MM on the date -> ms where the call wants ms
      if (args.klant != null && args.klantId == null) Object.assign(args, await ftKlant(args.klant));
      delete args.klant;
      const ms = (v) => (typeof v === 'number' ? v : opTijd(date, v));
      if (['toewijzen', 'bereikSchrijven', 'bevestigBlok', 'ongedaanToewijzing', 'pauzeWeg', 'tijdWeghalen', 'wegTerug'].includes(act)) { args.start = ms(args.van ?? args.start); args.end = ms(args.tot ?? args.end); delete args.van; delete args.tot; }
      if (act === 'pauzeAanpassen') { args.oudStart = ms(args.oudVan ?? args.oudStart); args.oudEnd = ms(args.oudTot ?? args.oudEnd); args.start = ms(args.van ?? args.start); args.end = ms(args.tot ?? args.end); }
      if (act === 'samenvoegen') args.blokken = (args.blokken || []).map((b) => ({ start: ms(b.van ?? b.start), end: ms(b.tot ?? b.end) }));
      if (['tijdSchrijven', 'dagOpslaan', 'bevestigDag', 'bevestigingOngedaan'].includes(act)) args.date = date;
      activity({ id: 'focustrack', name: 'FocusTrack' }, 'past aan');
      const r = await ft.call(act, args);
      ft.refresh();
      let out = r && typeof r === 'object' && r.blokken ? ftDag(r) : r;
      if (out && typeof out === 'object' && out.ongedaan) { const { ongedaan: _snap, ...rest } = out; out = rest; }
      return { ok: true, result: out };
    },
    // Claude Code on this pc reports which klant the conversation is for; FocusTrack puts the time it is in front there
    async ft_werk(a) {
      ftCheck();
      if (ctx().uid !== 'extern') return { ok: true, note: 'Dit gesprek loopt in AIO zelf; die tijd telt al via AIO.' };
      let naam = '';
      if (a.klant != null && String(a.klant).trim()) {
        const k = await ftKlant(a.klant);
        const ks = (await ft.call('klanten', {})).klanten;
        const kk = k.klantId != null ? ks.find((x) => x.id === k.klantId) : (ks.find((x) => x.soort === k.soort && /^(intern|priv[eé])$/i.test(x.naam)) || ks.find((x) => x.soort === k.soort));
        if (!kk) throw fail(404, `Geen klant voor "${a.klant}" in FocusTrack`);
        naam = kk.naam;
      }
      const r = ft.werk ? ft.werk({ klant: naam, onderwerp: a.onderwerp || '', cwd: a.cwd || '' }) : null;
      if (!r) return { ok: false, reden: 'Geen lopend Claude Code-gesprek op deze pc gevonden (FocusTrack ziet alleen gesprekken op deze pc).' };
      return { ok: true, klant: naam || null, onderwerp: r.onderwerp, meld: naam ? `⏱ ${naam}` : '⏱ (geen klant)' };
    },
    async ft_open(a) {
      ftCheck();
      if (!(await voorgrond(ctx()))) return { opened: false, achtergrond: 'Deze sessie werkt op de achtergrond; FocusTrack wordt niet over het scherm van de gebruiker geopend. Gebruik ft_read / ft_write.' };
      const view = ['vandaag', 'week', 'klanten', 'instellingen'].includes(a.view) ? a.view : 'vandaag';
      const date = /^\d{4}-\d{2}-\d{2}$/.test(String(a.date || '')) ? a.date : vandaag();
      await ft.open(view, date);
      return { opened: `FocusTrack › ${view} ${date}` };
    },
  };
  const FT_WRITE = new Set(['toewijzen', 'ongedaan', 'ongedaanLijst', 'tijdWeghalen', 'wegTerug', 'toewijzingOngedaan', 'bereikSchrijven', 'samenvoegen', 'tijdSchrijven', 'dagOpslaan', 'bevestigDag', 'bevestigBlok', 'bevestigingOngedaan', 'ongedaanToewijzing', 'klantMaken', 'klantWijzig', 'regelAan', 'suggestieMaakKlant', 'suggestieNegeer', 'pauzeAanpassen', 'pauzeWeg', 'pauzeStart', 'pauzeStop']);
  function ftCheck() { if (!ft) throw fail(404, 'FocusTrack is niet beschikbaar'); if (!ftAllowed()) throw fail(403, 'Geen toestemming voor FocusTrack. Zet FocusTrack aan in AIO › Instellingen › Gedrag › Claude Code.'); }
  const pad = (n) => String(n).padStart(2, '0');
  const vandaag = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const hm = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  const uren = (sec) => Math.round((sec / 3600) * 100) / 100;
  function opTijd(date, v) {
    const m = /^(\d{1,2})[:.](\d{2})$/.exec(String(v || '').trim());
    if (!m) throw fail(400, `Tijd "${v}" moet UU:MM zijn`);
    const [y, mo, d] = String(date).split('-').map(Number);
    return new Date(y, mo - 1, d, Number(m[1]), Number(m[2])).getTime();
  }
  async function ftKlant(naam) {
    const s = String(naam).trim().toLowerCase();
    if (s === 'intern' || s === 'prive' || s === 'privé') return { soort: s === 'intern' ? 'intern' : 'prive' };
    const ks = (await ft.call('klanten', {})).klanten;
    const exact = ks.filter((k) => k.naam.toLowerCase() === s);
    const deels = exact.length ? exact : ks.filter((k) => k.naam.toLowerCase().includes(s));
    if (deels.length === 1) return { klantId: deels[0].id };
    if (!deels.length) throw fail(404, `Klant "${naam}" niet gevonden. Maak hem met action klantMaken of gebruik nieuweKlant.`);
    throw fail(409, `Meerdere klanten passen bij "${naam}": ${deels.slice(0, 8).map((k) => k.naam).join(', ')}`);
  }
  function ftDag(d) {
    return {
      date: d.date, bevestigd: d.bevestigd, totaalUren: uren(d.totaalSeconds), nogToewijzen: d.onbekendAantal, dag: d.dag, weggehaald: (d.weg || []).map((w) => ({ van: hm(w.start), tot: hm(w.end) })),
      perKlant: d.perKlant.map((k) => ({ klant: k.naam, klantId: k.klantId, soort: k.soort, uren: uren(k.seconds) })),
      blokken: d.blokken.map((b) => ({ van: hm(b.start), tot: hm(b.end), minuten: Math.round(b.seconds / 60), klant: b.klantNaam, klantId: b.klantId, status: b.status, reden: b.reden,
        suggesties: (b.top3 || []).map((t) => t.naam), wat: (b.wat || []).slice(0, 5), titels: (b.titels || []).slice(0, 4) })),
      pauzes: (d.pauzes || []).map((p) => ({ van: hm(p.start_ms ?? p.start), tot: hm(p.end_ms ?? p.end) })),
    };
  }

  // Actions that send input to a service steal the keyboard focus; give it back to the chat box when the user was typing there.
  const INPUT = new Set(['click', 'type', 'press_key', 'select_option', 'scroll']);
  async function metFocus(name, args) {
    bijTool(name);
    if (!INPUT.has(name)) return tools[name](args);
    let st = { chat: false, venster: false };
    try { st = JSON.parse(await renderer("JSON.stringify({ chat: !!document.activeElement && document.activeElement.id === 'cpInput', venster: document.hasFocus() })")); } catch (_) {}
    try { return await tools[name](args); } finally {
      // only take the OS focus back when AIO had it; never pull the window in front of another app
      if (st.chat) { try { if (st.venster && focusTerug) focusTerug(); await renderer("(() => { const i = document.getElementById('cpInput'); if (i) { const p = i.selectionStart; i.focus(); try { i.setSelectionRange(p, p); } catch (_) {} } return true; })()"); } catch (_) {} }
    }
  }

  async function handle(req, res) {
    const send = (status, obj) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(obj)); };
    if (req.headers.origin) return send(403, { error: 'Niet toegestaan' });
    if (req.headers.authorization !== 'Bearer ' + token) return send(401, { error: 'Ongeldig token' });
    if (req.method !== 'POST' || !req.url.startsWith('/tool/')) return send(404, { error: 'Onbekend' });
    const name = decodeURIComponent(req.url.slice(6));
    if (!Object.prototype.hasOwnProperty.call(tools, name)) return send(404, { error: 'Onbekende tool: ' + name });
    let body = '';
    for await (const c of req) { body += c; if (body.length > 1e6) return send(413, { error: 'Te groot' }); }
    let args = {};
    try { args = body ? JSON.parse(body) : {}; } catch (_) { return send(400, { error: 'Ongeldige JSON' }); }
    const uid = String(req.headers['x-aio-sessie'] || '').replace(/[^a-f0-9]/gi, '').slice(0, 40);
    const c = uid ? { uid, key: sessie ? sessie(uid) : null } : { uid: 'extern', key: null };
    try { send(200, { result: await ctxStore.run(c, () => metFocus(name, args)) }); } catch (e) { send(e.status || 500, { error: e.message || String(e) }); }
  }

  return {
    get running() { return !!server; },
    // One start at a time: callers that arrive while it is listening share the same promise, and `server` is only set
    // once listening worked, so a failed listen can simply be tried again.
    start() {
      if (server) return Promise.resolve(this.info());
      if (starting) return starting;
      const gen = ++startGen;
      const s = http.createServer((req, res) => { handle(req, res).catch(() => { try { res.writeHead(500); res.end(); } catch (_) {} }); });
      starting = new Promise((r, j) => { s.once('error', j); s.listen(0, '127.0.0.1', r); })
        .then(() => {
          if (gen !== startGen) throw new Error('Gestopt');   // stop() was called while starting
          const t = crypto.randomBytes(24).toString('hex');
          fs.writeFileSync(file, JSON.stringify({ port: s.address().port, token: t, pid: process.pid }), { mode: 0o600 });
          token = t; server = s; starting = null;
          return this.info();
        })
        .catch((e) => { if (gen === startGen) starting = null; try { s.close(); } catch (_) {} throw e; });
      return starting;
    },
    stop() { startGen++; starting = null; if (server) { server.close(); server = null; } token = null; try { fs.unlinkSync(file); } catch (_) {} },
    info() { return { running: !!server, port: server ? server.address().port : null }; },
    tools,
    setBusy,
    // For the claude-chat link: runs calls as an 'extern'-style session (works in front, like Claude Code in a terminal)
    // that may use every service, because the link itself is the permission.
    as: (fn) => ctxStore.run({ uid: 'extern', key: null, alle: true }, fn),
    services,
    wcFor: (id, open) => target(id, { open: !!open }).then((t) => t.wc),
    focusIn,
  };
}

module.exports = { createBridge };
