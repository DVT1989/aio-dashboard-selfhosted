'use strict';
// AIO Cloud website: first-time setup, login (with two-step verification), the overview (workplaces, FocusTrack,
// configuration) and, behind the account button top right: download, API keys, two-step verification, password and
// (for administrators) users. Pages are addressed with #/... so the browser's back button works.

const $ = (sel) => document.querySelector(sel);
const main = $('#main');
function h(tag, attrs = {}, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'on') for (const [ev, fn] of Object.entries(v)) e.addEventListener(ev, fn);
    else if (k === 'class') e.className = v;
    else if (k === 'value') e.value = v;
    else if (v !== false && v != null) e.setAttribute(k, v === true ? '' : v);
  }
  for (const k of kids.flat()) if (k != null && k !== false) e.append(k instanceof Node ? k : document.createTextNode(String(k)));
  return e;
}
class ApiError extends Error { constructor(msg, data) { super(msg); this.data = data || {}; } }
async function api(path, opts = {}) {
  const r = await fetch(path, { method: opts.method || 'GET', headers: opts.body ? { 'content-type': 'application/json' } : {}, body: opts.body ? JSON.stringify(opts.body) : undefined, credentials: 'same-origin' });
  const data = r.status === 204 ? null : await r.json().catch(() => null);
  if (r.status === 401 && !opts.allow401) { me = null; showLogin(); throw new ApiError('Niet ingelogd'); }
  if (r.status === 403 && data && data.setup2fa) { go('#/2fa'); throw new ApiError(data.error, data); }
  if (!r.ok) throw new ApiError((data && data.error) || 'Er ging iets mis', data);
  return data;
}
let toastTimer = 0;
function toast(t) { const e = $('#toast'); e.textContent = t; e.classList.remove('hidden'); clearTimeout(toastTimer); toastTimer = setTimeout(() => e.classList.add('hidden'), 3200); }
const fmtDate = (ms) => new Date(ms).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const fmtClock = (ms) => new Date(ms).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
const fmtSize = (b) => (b / 1048576).toFixed(0) + ' MB';
const fmtHours = (x) => { const m = Math.round(x * 60); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}u ${String(m % 60).padStart(2, '0')}m`; };
const ago = (ms) => { if (!ms) return 'nog nooit'; const m = Math.round((Date.now() - ms) / 60000); return m < 2 ? 'zojuist' : m < 60 ? `${m} min geleden` : m < 1440 ? `${Math.round(m / 60)} uur geleden` : fmtDate(ms); };
const osName = (p) => (p === 'darwin' ? 'Mac' : p === 'win32' ? 'Windows' : p || '');
const go = (hash) => { if (location.hash === hash) route(); else location.hash = hash; };
const kaart = (titel, ...kids) => h('section', { class: 'kaart' }, titel ? h('h2', {}, titel) : null, ...kids);
/** Replaces the page; takes nodes, arrays of nodes and null. */
const show = (...kids) => main.replaceChildren(...kids.flat(Infinity).filter(Boolean));
const terug = () => h('a', { class: 'terug', href: '#/' }, '← Overzicht');

let me = null;          // { user } once logged in
let rel = null;         // releases
let navId = 0;          // bumped per navigation, so a slow page can't replace a newer one
const licht = matchMedia('(prefers-color-scheme: light)');
const thema = () => (licht.matches ? 'light' : 'dark');

/** A form: fields [{ label, name, type, ac, required, value, hint }], onSubmit(values) */
function form(fields, button, onSubmit, { cls = '', extra = null } = {}) {
  const fout = h('div', { class: 'fout', role: 'alert' });
  const knop = h('button', { class: 'knop primair', type: 'submit' }, button);
  const f = h('form', { class: 'formulier ' + cls, on: { submit: async (e) => {
    e.preventDefault(); fout.textContent = ''; knop.disabled = true;
    try { await onSubmit(Object.fromEntries(new FormData(e.target)), e.target); } catch (x) { fout.textContent = x.message; } finally { knop.disabled = false; }
  } } },
  fields.map((x) => x.type === 'checkbox'
    ? h('label', { class: 'vink' }, h('input', { type: 'checkbox', name: x.name, value: '1', checked: !!x.value }), x.label)
    : x.type === 'select'
    ? h('label', { class: 'rij' }, x.label, h('select', { class: 'veld', name: x.name, required: !!x.required, on: x.onchange ? { change: x.onchange } : {} }, ...x.options.map(([v, t]) => h('option', { value: v, selected: v === x.value }, t))), x.hint ? h('span', { class: 'gedempt klein' }, x.hint) : null)
    : h('label', { class: 'rij' }, x.label, h('input', { class: 'veld', name: x.name, type: x.type || 'text', autocomplete: x.ac || 'off', required: x.required !== false, value: x.value || '', inputmode: x.inputmode || null, placeholder: x.placeholder || null }), x.hint ? h('span', { class: 'gedempt klein' }, x.hint) : null)),
  fout, h('div', { class: 'acties' }, extra, knop));
  return f;
}

// ---------- first start, login ----------
function uitgelogd(on) { document.body.classList.toggle('uitgelogd', on); if (on) { navId++; main.removeAttribute('aria-busy'); ftSluit(); } }
const inlogMerk = (titel) => h('div', { class: 'inlog-merk' }, h('img', { src: 'logo.svg', alt: '' }), h('h1', {}, titel));
function showSetup() {
  $('#who').textContent = ''; uitgelogd(true);
  show(h('div', { class: 'inlog' }, kaart(null, inlogMerk('Beheerder aanmaken'),
    h('p', { class: 'gedempt klein' }, 'Dit is de eerste keer: het account dat je nu maakt wordt de beheerder.'),
    form([{ label: 'Setupcode (staat in data/setup-code.txt op de server)', name: 'code' }, { label: 'Naam', name: 'name', ac: 'name' },
      { label: 'Gebruikersnaam', name: 'username', ac: 'username' }, { label: 'E-mailadres', name: 'email', type: 'email', ac: 'email' },
      { label: 'Wachtwoord (minstens 10 tekens)', name: 'password', type: 'password', ac: 'new-password' }],
    'Account aanmaken', async (v) => { await api('/api/setup', { method: 'POST', body: v }); start(); }))));
}

function showLogin(need2fa, saved) {
  $('#who').textContent = ''; uitgelogd(true);
  const fields = need2fa
    ? [{ label: 'Code uit je authenticator-app', name: 'code', ac: 'one-time-code', inputmode: 'numeric', placeholder: '123456' }]
    : [{ label: 'E-mailadres of gebruikersnaam', name: 'login', ac: 'username' }, { label: 'Wachtwoord', name: 'password', type: 'password', ac: 'current-password' }];
  const f = form(fields, need2fa ? 'Bevestigen' : 'Inloggen', async (v) => {
    const body = need2fa ? { ...saved, code: v.code } : v;
    try { await api('/api/auth/login', { method: 'POST', body, allow401: true }); }
    catch (x) { if (x.data.need2fa && !need2fa) return showLogin(true, body); throw x; }
    start();
  }, { extra: need2fa ? h('button', { class: 'knop', type: 'button', on: { click: () => showLogin() } }, 'Terug') : null });
  show(h('div', { class: 'inlog' }, kaart(null, inlogMerk(need2fa ? 'Tweestapsverificatie' : 'Inloggen bij AIO Dashboard'),
    need2fa ? h('p', { class: 'gedempt klein' }, 'Open je authenticator-app en vul de code van 6 cijfers in voor AIO Dashboard.') : null, f)));
  setTimeout(() => f.querySelector('input')?.focus(), 30);
}

// ---------- the account button and its menu ----------
function initials(u) { const n = (u.name || u.username || u.email || '?').trim(); const p = n.split(/\s+/); return ((p[0] || '')[0] + (p.length > 1 ? p[p.length - 1][0] : (p[0] || '')[1] || '')).toUpperCase(); }
function latestWindows() { return rel && (rel.files.find((f) => f.kind === 'windows' && f.version === rel.latest) || rel.files.find((f) => f.kind === 'windows')); }

function accountMenu() {
  const u = me.user;
  const menu = h('div', { class: 'menu hidden', role: 'menu' });
  const item = (label, hash, sub) => h('a', { class: 'menu-item', href: hash, role: 'menuitem', on: { click: () => zetMenu(false) } }, h('span', {}, label), sub ? h('span', { class: 'gedempt klein' }, sub) : null);
  menu.append(...[
    h('div', { class: 'menu-kop' }, h('strong', {}, u.name || u.username || u.email), h('span', { class: 'gedempt klein' }, [u.username && '@' + u.username, u.email].filter(Boolean).join(' · '))),
    h('div', { class: 'menu-lijn' }),
    item('Tweestapsverificatie', '#/2fa', u.totp_on ? 'Aan' : 'Uit'),
    item('Wachtwoord wijzigen', '#/wachtwoord'),
    u.is_admin ? item('Gebruikers', '#/gebruikers', 'Accounts aanmaken en beheren') : null,
    h('div', { class: 'menu-lijn' }),
    h('button', { class: 'menu-item', type: 'button', on: { click: async () => { await api('/api/auth/logout', { method: 'POST' }); me = null; showLogin(); } } }, 'Afmelden')].filter(Boolean));
  const knop = h('button', { class: 'bol', type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false', 'aria-label': 'Account', title: u.name || u.email, on: { click: () => zetMenu(menu.classList.contains('hidden')) } }, initials(u));
  return h('div', { class: 'account' }, knop, menu);
}
/** Opens or closes the account menu; the document listeners below are added once, not on every render. */
function zetMenu(open) {
  const m = $('#who .menu'), b = $('#who .bol');
  if (!m || open === !m.classList.contains('hidden')) return;
  m.classList.toggle('hidden', !open); b.setAttribute('aria-expanded', String(open));
  if (open) m.querySelector('.menu-item')?.focus();
}
document.addEventListener('click', (e) => { if (!e.target.closest('#who .account')) zetMenu(false); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && !$('#who .menu.hidden') && $('#who .menu')) { zetMenu(false); $('#who .bol').focus(); } });
window.addEventListener('hashchange', () => zetMenu(false));

// ---------- pages ----------
const PAGES = {
  '': overzicht, downloads, sleutels, '2fa': tweestap, wachtwoord, gebruikers, dag: dagPagina,
};
const TAB_VAN = { '': '', dag: '', focustrack: 'focustrack', downloads: 'downloads', sleutels: 'sleutels' };
function zetTab(page) {
  const t = TAB_VAN[page];
  for (const a of document.querySelectorAll('#tabs a')) { if (a.dataset.tab === t) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current'); }
}
// FocusTrack: the real FocusTrack app (same as in AIO Dashboard) in a frame that stays loaded between tabs
function ftOpen(sub) {
  const host = $('#ftHost');
  let f = host.querySelector('iframe');
  const doel = '/focustrack/?embed=1&theme=' + thema() + (sub ? '#/' + sub : '');
  if (!f) { f = h('iframe', { src: doel, title: 'FocusTrack' }); host.append(f); }
  else if (sub) { try { f.contentWindow.location.hash = '#/' + sub; } catch (_) { f.src = doel; } }
  host.hidden = false; document.body.classList.add('ft-open');
  window.scrollTo(0, 0);
}
function ftSluit() { const host = $('#ftHost'); if (host) host.hidden = true; document.body.classList.remove('ft-open'); }
// light/dark follows the system; the FocusTrack frame takes it from its address, so reload it on the same page
licht.addEventListener('change', () => {
  const f = $('#ftHost iframe'); if (!f) return;
  let hash = ''; try { hash = f.contentWindow.location.hash; } catch (_) { /* reload without */ }
  f.src = '/focustrack/?embed=1&theme=' + thema() + hash;
});
/** Shows the page for the current address. The old page stays until the new one has its data (dimmed only when
 *  slow); navigating moves focus to the new heading, a refresh (nieuw = false) keeps focus and scroll where they are. */
async function route(nieuw = true) {
  if (!me) return;
  const id = ++navId;
  const [page, arg] = location.hash.replace(/^#\/?/, '').split('/');
  zetTab(page || '');
  if (page === 'focustrack') { main.removeAttribute('aria-busy'); if (arg && /^\d{4}-\d{2}-\d{2}$/.test(arg)) return go('#/dag/' + arg); return ftOpen(arg); }
  ftSluit();
  const fn = PAGES[page] || overzicht;
  main.setAttribute('aria-busy', 'true');
  try {
    const nodes = await fn(arg);
    if (id !== navId) return;
    main.classList.toggle('stil', !nieuw);
    if (nodes) show(nodes);
    if (nieuw) { window.scrollTo(0, 0); const kop = main.querySelector('h1, h2'); if (kop) { kop.tabIndex = -1; kop.focus({ preventScroll: true }); } }
  } catch (x) { if (id === navId && (!(x instanceof ApiError) || !/Niet ingelogd/.test(x.message)) && (!x.data || !x.data.setup2fa)) toast(x.message); }
  finally { if (id === navId) main.removeAttribute('aria-busy'); }
}
const ververs = () => route(false);

const ICON = {
  win: '<svg viewBox="0 0 24 24"><path d="M3.5 5.5 10.5 4.5v7h-7zM12.5 4.2 20.5 3v8.5h-8zM3.5 12.5h7v7l-7-1zM12.5 12.5h8V21l-8-1.2z"/></svg>',
  mac: '<svg viewBox="0 0 24 24"><rect x="3.5" y="4.5" width="17" height="11" rx="2"/><path d="M8 19.5h8M12 15.5v4"/></svg>',
  pak: '<svg viewBox="0 0 24 24"><path d="M12 3.5 20 8v8l-8 4.5L4 16V8z"/><path d="M4 8l8 4.5L20 8M12 12.5v8"/></svg>',
};
ICON.pen = '<svg viewBox="0 0 24 24"><path d="M14.5 5.5l4 4M4.5 19.5l1-4.5L16 4.5a1.4 1.4 0 0 1 2 0l1.5 1.5a1.4 1.4 0 0 1 0 2L9 18.5z"/></svg>';
const icoon = (k, cls = 'ic') => { const s = h('span', { class: cls, 'aria-hidden': 'true' }); s.innerHTML = ICON[k]; return s; };
const svg = (k) => icoon(k, 'dl-ic');

const verNr = (v) => { const m = String(v || '').match(/(\d+)\.(\d+)\.(\d+)/); return m ? m.slice(1).map(Number) : null; };
/** true when version a is older than b (an unknown version counts as older) */
const ouder = (a, b) => { const x = verNr(a), y = verNr(b); if (!y) return false; if (!x) return true; for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i]; return false; };
const isActief = (d) => d.last_seen && Date.now() - d.last_seen < 10 * 60000;
const kort = (x) => { const m = Math.round(x * 60); return m < 60 ? `${m}m` : `${Math.floor(m / 60)}u${m % 60 ? ' ' + (m % 60) + 'm' : ''}`; };
const dagNaam = (d, opts) => new Date(d + 'T12:00').toLocaleDateString('nl-NL', opts);

async function overzicht() {
  const o = await api('/api/overview');
  rel = o.releases;
  const colorOf = Object.fromEntries(o.devices.map((d) => [d.id, d.color]));
  const nameOf = Object.fromEntries(o.devices.map((d) => [d.id, d.name]));
  const vandaag = new Date().toLocaleDateString('sv-SE');

  const days = [];
  for (let i = 13; i >= 0; i--) { const d = new Date(Date.now() - i * 86400000); days.push(d.toLocaleDateString('sv-SE')); }
  const byDay = {};
  for (const x of o.focustrack.days) if (x.hours > 0) (byDay[x.date] = byDay[x.date] || []).push(x);
  const som = (d) => (byDay[d] || []).reduce((n, x) => n + x.hours, 0);
  const week = days.slice(-7).reduce((n, d) => n + som(d), 0);
  const gewerkt = days.slice(-7).filter((d) => som(d) > 0).length;
  const actief = o.devices.filter(isActief).length;

  const kop = h('div', { class: 'kop' },
    h('div', {}, h('h1', {}, `Hallo ${(o.user.name || o.user.username || '').split(' ')[0]}`),
      h('p', { class: 'gedempt' }, new Date().toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' }))),
    h('a', { class: 'knop primair', href: '#/focustrack' }, 'FocusTrack openen'));

  const tegel = (getal, label, sub, href) => h(href ? 'a' : 'div', { class: 'kaart tegel', href: href || null },
    h('span', { class: 'groot-getal' }, getal), h('span', { class: 'tegel-label' }, label), sub ? h('span', { class: 'tegel-sub' }, sub) : null);
  const tegels = h('div', { class: 'tegels' },
    tegel(kort(som(vandaag)), 'Vandaag', 'Op al je werkplekken samen', '#/dag/' + vandaag),
    tegel(kort(week), 'Laatste 7 dagen', gewerkt ? `Gemiddeld ${kort(week / gewerkt)} per gewerkte dag` : 'Nog niets geregistreerd'),
    tegel(String(o.devices.length), o.devices.length === 1 ? 'Werkplek' : 'Werkplekken', actief ? `${actief} nu actief` : 'Met je account verbonden'));

  // download: the full card only when there is something to do (nothing connected yet, or a workplace behind)
  const win = latestWindows();
  const oud = rel && rel.latest ? o.devices.filter((d) => ouder(d.app_version, rel.latest)) : [];
  const download = !win ? null : o.devices.length && !oud.length
    ? h('p', { class: 'versie-regel' }, h('span', { class: 'stip aan', 'aria-hidden': 'true' }), h('span', {}, `Al je werkplekken draaien de nieuwste versie, ${win.version} · `, h('a', { href: '#/downloads' }, 'Downloads')))
    : h('section', { class: 'kaart download-kaart' },
      h('div', { class: 'tekst' }, h('h2', {}, `AIO Dashboard ${win.version}`), h('p', { class: 'gedempt klein' }, oud.length
        ? `Nieuwe versie beschikbaar: ${oud.map((d) => d.name).join(', ')} ${oud.length === 1 ? 'draait' : 'draaien'} nog een oudere versie. Bijwerken gaat vanzelf bij de volgende start, of installeer hem opnieuw.`
        : 'De nieuwste versie voor Windows en Mac. Al geïnstalleerd? Dan werkt de app zichzelf bij.')),
      h('div', { class: 'knoppen' },
        h('a', { class: 'knop primair groot', href: '/downloads/' + encodeURIComponent(win.file) }, 'Downloaden voor Windows'),
        h('a', { class: 'knop groot', href: '#/downloads' }, 'Mac en meer')));

  // hours per day: tap a day for its total and split per workplace; one scale for phone and desktop, 8-hour line
  const schaal = Math.max(10, Math.ceil(Math.max(0, ...days.map(som))) + 1);
  const detail = h('div', { class: 'dagdetail', 'aria-live': 'polite' });
  const kies = (d) => {
    for (const b of grafiek.querySelectorAll('.dagkolom')) b.setAttribute('aria-pressed', String(b.dataset.d === d));
    const parts = (byDay[d] || []).slice().sort((a, b) => b.hours - a.hours);
    detail.replaceChildren(
      h('div', { class: 'dd-kop' }, h('strong', {}, dagNaam(d, { weekday: 'long', day: 'numeric', month: 'long' })),
        h('span', { class: parts.length ? 'dd-tot' : 'gedempt' }, parts.length ? fmtHours(som(d)) : 'niets geregistreerd'),
        h('a', { class: 'dd-link', href: '#/dag/' + d }, 'Dag bekijken')),
      parts.length ? h('ul', { class: 'dd-lijst' }, parts.map((x) => h('li', {}, h('b', { style: `background:${colorOf[x.device] || '#8A93A3'}` }),
        h('span', {}, nameOf[x.device] || x.device), h('span', { class: 'gedempt' }, fmtHours(x.hours))))) : null);
  };
  const grafiek = h('div', { class: 'grafiek', style: `--lijn:${8 / schaal}` },
    h('div', { class: 'lijn8', 'aria-hidden': 'true' }, h('span', {}, '8u')),
    days.map((d) => {
      const tot = som(d);
      return h('button', { type: 'button', class: 'dagkolom' + (d === vandaag ? ' vandaag' : ''), 'data-d': d, 'aria-pressed': 'false',
        'aria-label': `${dagNaam(d, { weekday: 'long', day: 'numeric', month: 'long' })}: ${tot ? fmtHours(tot) : 'niets geregistreerd'}`, on: { click: () => kies(d) } },
      h('span', { class: 'kolom' }, (byDay[d] || []).map((x) => h('i', { style: `height:${(x.hours / schaal) * 100}%;background:${colorOf[x.device] || '#8A93A3'}` })),
        tot ? h('span', { class: 'uren', style: `bottom:${(tot / schaal) * 100}%` }, tot.toLocaleString('nl-NL', { maximumFractionDigits: 1 })) : null),
      h('span', { class: 'dag' }, h('span', {}, dagNaam(d, { weekday: 'short' }).slice(0, 2)), h('span', {}, String(Number(d.slice(8))))));
    }));
  kies(vandaag);
  const ft = kaart('Uren per dag', o.focustrack.days.length ? [grafiek, detail] : h('p', { class: 'gedempt' }, 'Nog geen registraties van je werkplekken.'));

  const werkplekken = kaart('Werkplekken',
    o.devices.length ? h('div', { class: 'lijst' }, o.devices.map((d) => {
      const patch = (body) => api('/api/devices/' + encodeURIComponent(d.id), { method: 'PATCH', body });
      const col = h('input', { type: 'color', value: d.color, 'aria-label': `Kleur van ${d.name}` });
      col.addEventListener('change', async () => { try { await patch({ color: col.value }); toast('Kleur opgeslagen'); ververs(); } catch (x) { toast(x.message); } });
      const nm = h('input', { class: 'naamveld', value: d.name, maxlength: 60, spellcheck: 'false', 'aria-label': `Naam van werkplek ${d.name}` });
      nm.addEventListener('keydown', (e) => { if (e.key === 'Enter') nm.blur(); else if (e.key === 'Escape') { nm.value = d.name; nm.blur(); } });
      nm.addEventListener('change', async () => {
        const v = nm.value.trim(); if (!v || v === d.name) { nm.value = d.name; return; }
        try { await patch({ name: v }); d.name = v; toast('Naam opgeslagen'); } catch (x) { nm.value = d.name; toast(x.message); }
      });
      const del = h('button', { class: 'knop klein gevaar', type: 'button', on: { click: async () => { if (!confirm(`${d.name} loskoppelen? Die werkplek moet daarna opnieuw verbinden.`)) return; await api('/api/devices/' + encodeURIComponent(d.id), { method: 'DELETE' }); ververs(); } } }, 'Loskoppelen');
      const aan = isActief(d);
      return h('div', { class: 'werkplek' },
        h('label', { class: 'kleurknop', title: 'Kleur in FocusTrack wijzigen' }, col),
        h('div', { class: 'naam' }, h('label', { class: 'naam-rij', title: 'Naam wijzigen' }, nm, icoon('pen')),
          h('div', { class: 'sub' }, h('span', { class: 'status' + (aan ? ' aan' : '') }, h('span', { class: 'stip', 'aria-hidden': 'true' }), aan ? 'Actief' : 'Offline'),
            ` · ${[osName(d.platform), d.app_version, aan ? null : ago(d.last_seen)].filter(Boolean).join(' · ')}`,
            oud.includes(d) ? h('span', { class: 'chip let' }, 'update') : null)),
        del);
    })) : [h('p', { class: 'gedempt' }, 'Nog geen werkplek verbonden.'), h('a', { class: 'knop primair', href: '#/sleutels' }, 'API-sleutel maken')]);

  const c = o.config;
  const config = kaart('Configuratie',
    c ? [
      h('p', { class: 'gedempt klein' }, `Laatst opgeslagen ${ago(c.updated)}${c.device && nameOf[c.device] ? ' vanaf ' + nameOf[c.device] : ''} · ${c.services.length} diensten · ${c.workspaces.length} werkruimten`),
      h('div', { class: 'lijst diensten-lijst' }, c.services.slice(0, 60).map((s) => h('div', { class: 'dienst' },
        s.icon ? h('img', { src: s.icon, alt: '' }) : h('span', { class: 'letter', style: s.color ? `background:${s.color}` : '' }, (s.name || '?').slice(0, 1).toUpperCase()),
        h('div', { class: 'naam' }, h('div', {}, s.name), h('div', { class: 'sub' }, s.url)), s.disabled ? h('span', { class: 'chip' }, 'uit') : null))),
      c.workspaces.length ? h('p', { class: 'gedempt klein' }, 'Werkruimten: ' + c.workspaces.map((w) => `${w.name} (${w.count})`).join(', ')) : null,
    ] : h('p', { class: 'gedempt' }, 'Nog niets opgeslagen: verbind AIO Dashboard, dan komt je configuratie hier.'));

  return [kop, tegels, download, ft, h('div', { class: 'raster' }, werkplekken, config)];
}

async function dagPagina(date) {
  const d = await api('/api/ft/day?date=' + encodeURIComponent(date || new Date().toLocaleDateString('sv-SE')));
  const dev = Object.fromEntries(d.devices.map((x) => [x.id, x]));
  d.werkplekken = d.werkplekken.filter((w) => w.blokken.length);
  const shift = (n) => { const t = new Date(d.date + 'T12:00'); t.setDate(t.getDate() + n); return '#/dag/' + t.toLocaleDateString('sv-SE'); };
  const all = d.werkplekken.flatMap((w) => w.blokken);
  const start = all.length ? Math.min(...all.map((b) => b.start)) : 0, end = all.length ? Math.max(...all.map((b) => b.end)) : 1;
  const from = new Date(start); from.setMinutes(0, 0, 0);
  const to = new Date(end); to.setHours(to.getHours() + 1, 0, 0, 0);
  const span = to - from || 1;
  const balk = all.length ? h('div', { class: 'tijdbalk' },
    d.werkplekken.map((w) => h('div', { class: 'tijdrij' }, h('span', { class: 'tijdnaam' }, (dev[w.device] || {}).name || w.device),
      h('div', { class: 'tijdspoor' }, w.blokken.map((b) => h('i', { title: `${fmtClock(b.start)}–${fmtClock(b.end)}`, style: `left:${((b.start - from) / span) * 100}%;width:${Math.max(0.3, ((b.end - b.start) / span) * 100)}%;background:${(dev[w.device] || {}).color || '#888'}` }))))),
    h('div', { class: 'tijdas' + (span > 10 * 3600000 ? ' veel' : '') }, Array.from({ length: Math.round(span / 3600000) + 1 }, (_, i) => h('span', { class: (i % 2 ? '' : 's2 ') + (i % 3 ? '' : 's3'), style: `left:${(i * 3600000 / span) * 100}%` }, fmtClock(from.getTime() + i * 3600000))))) : null;
  return [terug(),
    h('div', { class: 'datum-nav' }, h('a', { class: 'knop klein', href: shift(-1), 'aria-label': 'Vorige dag' }, '◀'), h('h1', {}, new Date(d.date + 'T12:00').toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })), h('a', { class: 'knop klein', href: shift(1), 'aria-label': 'Volgende dag' }, '▶')),
    d.werkplekken.length ? [
      kaart(`Totaal ${fmtHours(d.werkplekken.reduce((n, w) => n + w.hours, 0))}`, balk),
      h('div', { class: 'raster' }, d.werkplekken.map((w) => { const x = dev[w.device] || {}; return kaart(null,
        h('h2', {}, h('span', { class: 'plek' }, h('b', { style: `background:${x.color || '#888'}` }), x.name || w.device), h('span', { class: 'chip' }, fmtHours(w.hours))),
        h('p', { class: 'gedempt klein' }, w.blokken.map((b) => `${fmtClock(b.start)}–${fmtClock(b.end)}`).join(' · ')),
        h('h3', {}, 'Meest gebruikt'), h('div', { class: 'lijst' }, w.wat.map((t) => h('div', { class: 'wat' }, h('span', {}, t.label), h('span', { class: 'gedempt' }, fmtHours(t.hours))))),
        w.titels.length ? [h('h3', {}, 'Vensters'), h('ul', { class: 'titels' }, w.titels.map((t) => h('li', {}, t)))] : null); })),
      h('p', { class: 'gedempt klein' }, 'Hier zie je wat elke werkplek heeft geregistreerd. Toewijzen aan klanten doe je in ', h('a', { href: '#/focustrack' }, 'FocusTrack'), '.'),
    ] : kaart(null, h('p', { class: 'gedempt' }, 'Op deze dag is niets geregistreerd.'))];
}

async function downloads() {
  rel = await api('/api/releases');
  const pick = (kind) => rel.files.find((f) => f.kind === kind && f.version === rel.latest) || rel.files.find((f) => f.kind === kind);
  const dls = [['windows', 'Windows', 'Installatieprogramma', 'win'], ['mac-arm64', 'Mac (Apple Silicon)', 'M1 / M2 / M3 / M4', 'mac'], ['mac-x64', 'Mac (Intel)', 'Intel-processor', 'mac'], ['intune', 'Intune-pakket', '.intunewin voor beheer', 'pak']]
    .map(([k, t, s, ic]) => { const f = pick(k); return f ? h('a', { class: 'dl', href: '/downloads/' + encodeURIComponent(f.file) }, svg(ic), h('div', {}, h('strong', {}, t), h('span', { class: 'gedempt klein' }, `${s} · ${f.version} · ${fmtSize(f.size)}`))) : null; }).filter(Boolean);
  return h('section', { class: 'kaart' }, h('h2', {}, 'Downloads', rel.latest ? h('span', { class: 'versie' }, rel.latest) : null),
    dls.length ? h('div', { class: 'downloads' }, dls) : h('p', { class: 'gedempt' }, 'Er staat nog geen installatiebestand klaar.'),
    h('p', { class: 'gedempt klein' }, 'Na de installatie: kies bij de eerste start "Verbinden met je account" en vul het serveradres en een API-sleutel in.'));
}

async function sleutels() {
  const keys = await api('/api/keys');
  const nieuw = h('div');
  const f = form([
    { label: 'Soort', name: 'scope', type: 'select', value: '', required: true, options: [['', 'Kies eerst de soort …'], ['werkplek', 'AIO Dashboard (werkplek op een pc)'], ['read', 'Koppeling, alleen lezen (bijv. Claude Chat)'], ['write', 'Koppeling, lezen en schrijven (bijv. Claude Chat)']],
      hint: 'Een koppeling mag alleen FocusTrack lezen, of ook uren toewijzen en schrijven. Nooit wachtwoorden, sleutels, 2FA of instellingen.' },
    { label: 'Naam (bijvoorbeeld de pc of dienst waarop je hem gebruikt)', name: 'name', required: false, placeholder: 'Kantoor-pc of Claude Chat' }], 'Sleutel maken', async (v, el) => {
    if (!v.scope) throw new Error('Kies eerst de soort sleutel.');
    const k = await api('/api/keys', { method: 'POST', body: v });
    el.reset();
    const soort = k.scope === 'write' ? 'Koppeling, lezen en schrijven' : k.scope === 'read' ? 'Koppeling, alleen lezen' : 'AIO Dashboard (werkplek)';
    const veld = h('input', { class: 'veld mono', readonly: true, value: k.key });
    nieuw.replaceChildren(h('div', { class: 'sleutel-nieuw' },
      h('strong', {}, `Je nieuwe API-sleutel "${k.name}"`), h('div', {}, h('span', { class: 'chip aan' }, soort)), h('p', { class: 'gedempt klein' }, 'Kopieer hem nu: hij wordt maar één keer getoond. ' + (k.scope ? 'Vul hem in bij de koppeling (in Claude Chat: Connectoren › FocusTrack), samen met het serveradres ' + location.origin + '.' : 'Plak hem in AIO Dashboard › Instellingen › Account, samen met het serveradres ' + location.origin + '.')),
      h('div', { class: 'regel' }, veld, h('button', { class: 'knop primair', type: 'button', on: { click: async () => { await navigator.clipboard.writeText(k.key); toast('Gekopieerd'); } } }, 'Kopiëren'))));
    veld.select();
    await lijst();
  });
  const lijstEl = h('div', { class: 'lijst' });
  async function lijst() {
    const ks = await api('/api/keys');
    const soortVan = (k) => (k.scope === 'write' ? 'koppeling, lezen en schrijven' : k.scope === 'read' ? 'koppeling, alleen lezen' : 'AIO Dashboard');
    const rij = (k) => h('div', { class: k.revoked ? 'ingetrokken' : '' },
      h('div', { class: 'naam' }, h('div', {}, k.name, k.revoked ? h('span', { class: 'chip gevaar', style: 'margin-left:8px' }, 'ingetrokken') : null),
        h('div', { class: 'sub mono' }, `aio_${k.prefix}_… · ${soortVan(k)} · gemaakt ${fmtDate(k.created)} · ${k.revoked ? `ingetrokken ${fmtDate(k.revoked)}, herstellen kan 7 dagen` : `laatst gebruikt ${ago(k.last_used)}${k.scope ? '' : ` · ${k.werkplekken} ${k.werkplekken === 1 ? 'werkplek' : 'werkplekken'}`}`}`)),
      k.revoked
        ? h('button', { class: 'knop klein', type: 'button', on: { click: async (e) => { e.currentTarget.disabled = true; try { await api(`/api/keys/${k.id}/restore`, { method: 'POST', body: { prefix: k.prefix } }); toast('Sleutel hersteld'); } catch (x) { toast(x.message); } lijst(); } } }, 'Herstellen')
        : h('button', { class: 'knop klein gevaar', type: 'button', on: { click: async (e) => {
          if (!confirm(`Sleutel "${k.name}" (aio_${k.prefix}_…) intrekken? Werkplekken die hem gebruiken worden losgekoppeld. Herstellen kan nog 7 dagen.`)) return;
          e.currentTarget.disabled = true;
          try { await api(`/api/keys/${k.id}?prefix=${encodeURIComponent(k.prefix)}`, { method: 'DELETE' }); toast('Sleutel ingetrokken'); } catch (x) { toast(x.message); }
          lijst();
        } } }, 'Intrekken'));
    const actief = ks.filter((k) => !k.revoked), weg = ks.filter((k) => k.revoked);
    lijstEl.replaceChildren(...(actief.length ? actief.map(rij) : [h('p', { class: 'gedempt' }, 'Nog geen sleutels.')]),
      ...(weg.length ? [h('h3', {}, 'Ingetrokken (7 dagen te herstellen)'), ...weg.map(rij)] : []));
  }
  void keys;
  await lijst();
  return kaart('API-sleutels',
    h('p', { class: 'gedempt klein' }, 'Met een API-sleutel verbind je AIO Dashboard met dit account: je diensten, instellingen en FocusTrack blijven dan op al je werkplekken gelijk. Trek je een sleutel in, dan worden de werkplekken die hem gebruiken direct losgekoppeld; herstellen kan nog 7 dagen.'),
    h('ol', { class: 'stappen-uitleg' }, h('li', {}, 'Maak hieronder een sleutel en kopieer hem.'), h('li', {}, 'Open AIO Dashboard › Instellingen › Account.'), h('li', {}, `Vul ${location.host} en de sleutel in.`)),
    f, nieuw, h('h3', {}, 'Je sleutels'), lijstEl);
}

async function tweestap() {
  const m = await api('/api/me');
  me.user = m.user;
  const u = m.user;
  const verplicht = u.totp_required && !u.totp_on;
  if (u.totp_on) {
    return [terug(), kaart('Tweestapsverificatie',
      h('p', {}, h('span', { class: 'chip aan' }, 'Aan'), ' Bij het inloggen vraagt de site na je wachtwoord een code uit je authenticator-app.'),
      u.totp_required ? h('p', { class: 'gedempt klein' }, 'Een beheerder heeft tweestapsverificatie voor dit account verplicht gesteld.')
        : form([{ label: 'Wachtwoord, om uit te zetten', name: 'password', type: 'password', ac: 'current-password' }], 'Uitzetten', async (v) => { await api('/api/2fa/disable', { method: 'POST', body: v }); toast('Tweestapsverificatie staat uit'); ververs(); }))];
  }
  const s = await api('/api/2fa/setup', { method: 'POST' });
  const canvas = h('canvas', { class: 'qr', width: 220, height: 220, 'aria-label': 'QR-code voor je authenticator-app' });
  try {
    const qr = qrcode(0, 'M'); qr.addData(s.uri); qr.make();
    const n = qr.getModuleCount(), cell = Math.floor(220 / (n + 8)), off = Math.floor((220 - cell * n) / 2), ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, 220, 220); ctx.fillStyle = '#000';
    for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (qr.isDark(r, c)) ctx.fillRect(off + c * cell, off + r * cell, cell, cell);
  } catch (_) { /* the key below works too */ }
  return [verplicht ? null : terug(), kaart('Tweestapsverificatie instellen',
    verplicht ? h('p', { class: 'waarschuwing' }, 'Voor dit account is tweestapsverificatie verplicht. Stel het in om verder te gaan.') : null,
    h('ol', { class: 'stappen' },
      h('li', {}, 'Open een authenticator-app op je telefoon (Microsoft Authenticator, Google Authenticator, 1Password …).'),
      h('li', {}, 'Scan deze QR-code, of voer de sleutel met de hand in.'),
      h('li', {}, 'Vul de code van 6 cijfers in die de app toont.')),
    h('div', { class: 'qr-rij' }, canvas, h('div', {}, h('div', { class: 'gedempt klein' }, 'Sleutel'), h('code', { class: 'mono sleutel' }, s.secret.replace(/(.{4})/g, '$1 ').trim()))),
    form([{ label: 'Code', name: 'code', ac: 'one-time-code', inputmode: 'numeric', placeholder: '123456' }], 'Inschakelen', async (v) => {
      await api('/api/2fa/enable', { method: 'POST', body: v }); toast('Tweestapsverificatie staat aan'); me.user.totp_on = true; renderWho(); go('#/');
    }))];
}

async function wachtwoord() {
  return [terug(), kaart('Wachtwoord wijzigen',
    form([{ label: 'Huidig wachtwoord', name: 'current', type: 'password', ac: 'current-password' }, { label: 'Nieuw wachtwoord (minstens 10 tekens)', name: 'next', type: 'password', ac: 'new-password' }],
      'Wijzigen', async (v, el) => { await api('/api/auth/password', { method: 'POST', body: v }); el.reset(); toast('Wachtwoord gewijzigd; andere browsers moeten opnieuw inloggen'); }))];
}

async function gebruikers() {
  if (!me.user.is_admin) return go('#/');
  const users = await api('/api/admin/users');
  const nieuw = form([{ label: 'Naam', name: 'name', required: false, ac: 'off' }, { label: 'Gebruikersnaam', name: 'username', required: false }, { label: 'E-mailadres', name: 'email', type: 'email' },
    { label: 'Wachtwoord (minstens 10 tekens)', name: 'password', type: 'password', ac: 'new-password' },
    { label: ' Beheerder', name: 'admin', type: 'checkbox' }, { label: ' Tweestapsverificatie verplicht', name: 'require2fa', type: 'checkbox' }],
  'Account aanmaken', async (v, el) => { await api('/api/admin/users', { method: 'POST', body: { ...v, admin: !!v.admin, require2fa: !!v.require2fa } }); el.reset(); toast('Account aangemaakt'); ververs(); }, { cls: 'raster-form' });

  const rij = (u) => {
    const zelf = u.id === me.user.id;
    const open = h('details', { class: 'gebruiker' });
    const tags = [u.is_admin && 'beheerder', u.totp_on ? '2FA aan' : u.totp_required ? '2FA verplicht, nog niet ingesteld' : null, u.disabled && 'geblokkeerd'].filter(Boolean);
    open.append(h('summary', {}, h('div', { class: 'naam' }, h('div', {}, u.name || u.username || u.email, zelf ? h('span', { class: 'gedempt' }, ' (jij)') : null),
      h('div', { class: 'sub' }, [u.username && '@' + u.username, u.email, `${u.devices} werkplek(ken)`, 'actief ' + ago(u.last_seen)].filter(Boolean).join(' · '))),
    tags.map((t) => h('span', { class: 'chip' + (t === 'geblokkeerd' ? ' gevaar' : '') }, t))),
    form([{ label: 'Naam', name: 'name', value: u.name || '', required: false }, { label: 'Gebruikersnaam', name: 'username', value: u.username || '', required: false }, { label: 'E-mailadres', name: 'email', type: 'email', value: u.email },
      { label: 'Nieuw wachtwoord (leeg laten om te houden)', name: 'password', type: 'password', ac: 'new-password', required: false },
      { label: ' Beheerder', name: 'admin', type: 'checkbox', value: u.is_admin }, { label: ' Tweestapsverificatie verplicht', name: 'require2fa', type: 'checkbox', value: u.totp_required },
      { label: ' Geblokkeerd (kan niet inloggen, werkplekken worden losgekoppeld)', name: 'disabled', type: 'checkbox', value: u.disabled }],
    'Opslaan', async (v) => {
      const body = { name: v.name, username: v.username, email: v.email, admin: !!v.admin, require2fa: !!v.require2fa, disabled: !!v.disabled };
      if (v.password) body.password = v.password;
      await api('/api/admin/users/' + u.id, { method: 'PATCH', body }); toast('Opgeslagen'); ververs();
    }, { cls: 'raster-form', extra: [
      u.totp_on ? h('button', { class: 'knop', type: 'button', on: { click: async () => { if (!confirm(`Tweestapsverificatie van ${u.email} resetten? Ze stellen het daarna opnieuw in.`)) return; await api('/api/admin/users/' + u.id, { method: 'PATCH', body: { reset2fa: true } }); toast('2FA gereset'); ververs(); } } }, '2FA resetten') : null,
      zelf ? null : h('button', { class: 'knop gevaar', type: 'button', on: { click: async () => { if (!confirm(`Account ${u.email} en al zijn gegevens verwijderen? Dit kan niet ongedaan worden gemaakt.`)) return; await api('/api/admin/users/' + u.id, { method: 'DELETE' }); toast('Account verwijderd'); ververs(); } } }, 'Verwijderen'),
    ] }));
    return open;
  };
  return [terug(),
    kaart('Gebruikers', h('p', { class: 'gedempt klein' }, 'Alleen beheerders maken accounts aan; zelf registreren kan niet. Klik op een gebruiker om te wijzigen.'), h('div', { class: 'gebruikers' }, users.map(rij))),
    kaart('Nieuw account', nieuw)];
}

// ---------- start ----------
function renderWho() { uitgelogd(false); $('#who').replaceChildren(accountMenu()); }
const balkMeten = () => document.documentElement.style.setProperty('--kop-h', document.querySelector('.balk').offsetHeight + 'px');
try { new ResizeObserver(balkMeten).observe(document.querySelector('.balk')); } catch (_) { addEventListener('resize', balkMeten); }
async function start() {
  try {
    const m = await api('/api/me');
    me = { user: m.user };
    try { rel = await api('/api/releases'); } catch (_) { rel = null; }
    renderWho();
    if (me.user.totp_required && !me.user.totp_on) return go('#/2fa');
    route();
  } catch (_) { /* login shown */ }
}
window.addEventListener('hashchange', route);
(async () => {
  try {
    const s = await api('/api/setup', { allow401: true });
    if (s.needsFirstUser) return showSetup();
    await start();
  } catch (_) { /* showLogin already shown on 401 */ }
})();
