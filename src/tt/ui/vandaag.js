// Scherm Vandaag: totaal, uren per klant, tijdlijn en zijpaneel per blok.
import { call } from './api.js';
import { h, toast, guard, stip, vervang } from './dom.js';
import { fmtDur, fmtClock, dateStr, addDays, dagStart, tijdvenster, blokPositie, pauzesIn, blokPatroon, blokKleur, blokNaam, datumLang, kwartierMinuten, kwartierBlokken, naarGripp } from './lib.js';

const PX = 2.2; // pixels per minuut
const UUR = 3600000;
const ZOOMS = [1, 1.5, 2, 3, 4, 6, 8];
const leesZoom = () => { try { const z = Number(localStorage.getItem('ft.zoom')); return ZOOMS.includes(z) ? z : 1; } catch (_) { return 1; } };
let zoom = leesZoom();
const px = () => PX * zoom;
const STATUS = { auto: 'automatisch', voorstel: 'voorstel', onbekend: 'nog niet toegewezen', handmatig: 'door jou gekozen', bevestigd: 'bevestigd', dagklant: 'hele dag bij klant' };
// multi: blocks picked with Ctrl/Cmd+click (start times); modus: which form under the header is open ('dag' | 'schrijf' | null)
// ---- motion ----
const STIL = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const INOUT = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);   // smooth in-out for scrolling
let scrollAnim = 0, richting = 0, ringVan = null;
function zachtScroll(doel) {
  const max = document.documentElement.scrollHeight - innerHeight;
  doel = Math.max(0, Math.min(max, Math.round(doel)));
  const van = window.scrollY, d = doel - van;
  cancelAnimationFrame(scrollAnim);
  if (Math.abs(d) < 2) return;
  if (STIL()) { window.scrollTo(0, doel); return; }
  const duur = Math.min(700, Math.max(320, 260 + Math.abs(d) * 0.35)), t0 = performance.now();
  const stop = () => { cancelAnimationFrame(scrollAnim); removeEventListener('wheel', stop); removeEventListener('touchstart', stop); };
  addEventListener('wheel', stop, { passive: true, once: true }); addEventListener('touchstart', stop, { passive: true, once: true });
  const stapje = (nu) => { const p = Math.min(1, (nu - t0) / duur); window.scrollTo(0, van + d * INOUT(p)); if (p < 1) scrollAnim = requestAnimationFrame(stapje); else stop(); };
  scrollAnim = requestAnimationFrame(stapje);
}
/** Scroll so the chosen block's top lines up with the time heading in the panel on the right (as far as the page allows). */
function naarBlok() {
  const el = S.root.querySelector('.blok.gekozen');
  if (!el) return;
  const p = S.root.querySelector('.paneel');
  const kop = document.querySelector('.balk');
  // line up with the time heading in the panel (offsetTop: layout position, not the slide-in transform)
  const tijdEl = p && p.querySelector('.p-tijd');
  let binnen = 0;
  if (tijdEl) {
    binnen = tijdEl.getBoundingClientRect().top - p.getBoundingClientRect().top;
    // minus the slide-in offset of the panel content that is still animating
    for (let e = tijdEl; e && e !== p; e = e.parentElement) { const t = getComputedStyle(e).transform; if (t && t !== 'none') binnen -= new DOMMatrixReadOnly(t).m42; }
  }
  const boven = p && innerWidth >= 1000 ? (parseFloat(getComputedStyle(p).top) || 84) + binnen : (kop ? kop.getBoundingClientRect().bottom + 12 : 16);
  zachtScroll(window.scrollY + el.getBoundingClientRect().top - boven);
}
// afsluiten: the "Dag afsluiten" sheet is open (afKies = the unknown block whose picker is open, afNegeer = left out,
// afKlaar = resolved in this sheet); meerOpen: the "Meer" disclosure in the block panel stays open across redraws
const S = { root: null, date: '', data: null, klanten: [], sel: null, nieuw: false, multi: new Set(), modus: null, plek: null, fav: [], splits: new Map(), splitOpen: false,
  afsluiten: false, afKies: null, afNegeer: new Set(), afKlaar: [], meerOpen: false };

export async function render(root, { date }) {
  Object.assign(S, { root, date, sel: null, nieuw: false, multi: new Set(), modus: null, afsluiten: false, gat: null, wegSel: null, wegNieuw: false, samen: null });
  const toets = (e) => {
    if (e.target.closest && e.target.closest('input, textarea, select, [contenteditable]')) return;
    if (e.ctrlKey || e.metaKey || e.altKey || !S.data) return;
    if (S.afsluiten) {
      // in the sheet the arrows walk the open unknown blocks; Esc closes it
      if (e.key === 'Escape') { S.afsluiten = false; teken(); return; }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); const l = afOpen(), i = l.findIndex((b) => b.start === S.afKies); const n = l[Math.max(0, Math.min(l.length - 1, i + (e.key === 'ArrowDown' ? 1 : -1)))]; if (n) { S.afKies = n.start; teken(); } }
      if (e.key === '/') { e.preventDefault(); S.root.querySelector('.afsluit .kk-zoek')?.focus(); }
      return;
    }
    if (e.key === '/') { const z = S.root.querySelector('.paneel .kk-zoek'); if (z) { e.preventDefault(); z.focus(); } return; }
    if (e.key === 'Escape') { if (S.multi.size) { S.multi.clear(); teken(); } else if (S.samen) { S.samen = null; teken(); } else if (S.sel != null || S.pauze || S.gat || S.wegSel || S.wegNieuw) { S.pauze = null; S.gat = null; S.wegSel = null; S.wegNieuw = false; sluit(); } return; }
    if (e.key === 'ArrowDown' || e.key === 'j') { e.preventDefault(); spring(1); return; }
    if (e.key === 'ArrowUp' || e.key === 'k') { e.preventDefault(); spring(-1); return; }
    const b = S.sel != null ? blokOp(S.sel) : null;
    if (!b || b.kw) return;   // the quarter view is read-only: its blocks are rounded, writing them would overwrite other klanten
    const k = e.key.toLowerCase();
    if (/^[1-9]$/.test(k) && S.fav[Number(k) - 1]) { e.preventDefault(); guard(() => wijsToe(b, { klantId: S.fav[Number(k) - 1].id }))(); }
    else if (k === 'i') guard(() => wijsToe(b, { soort: 'intern' }))();
    else if (k === 'p') guard(() => wijsToe(b, { soort: 'prive' }))();
    else if (k === 'b' && (b.status === 'auto' || b.status === 'voorstel') && b.klantId != null) guard(() => bevestigBlok(b))();
    else if (k === 's' && b.end - b.start >= 2 * 60000 && !b.deel) { S.splitOpen = true; teken(); S.root.querySelector('.split-tijd')?.focus(); }
  };
  // only listen once the view has loaded: a failed or timed-out load returns no cleanup, so the listener would stay
  await laad({ fav: true });
  document.addEventListener('keydown', toets);
  return () => document.removeEventListener('keydown', toets);
}

export async function ververs() {
  if (S.multi.size || S.modus || S.splitOpen || S.splits.size || S.afsluiten || sleepKlaar || document.querySelector('.blok.sleept')) return;
  const sel = S.sel, pz = S.pauze;
  if (!(await laad())) return;
  if (sel != null && !blokOp(sel)) { S.sel = null; teken(); }
  if (pz && !(S.data.pauzes || []).some((p) => p.start === pz.start)) { S.pauze = null; teken(); }
}

// Every load gets a number: an older refresh that answers late must not overwrite a newer result.
let generatie = 0;
/** fav: rank the shortcuts 1-9 again (only when the view opens, so the keys don't move under your fingers). */
async function laad({ fav = false } = {}) {
  const mijn = ++generatie;
  const [dag, k, f] = await Promise.all([call('dag', { date: S.date }), call('klantenLijst', {}).catch(() => null), fav ? call('favorieten', {}).catch(() => ({ klanten: [] })) : null]);
  if (mijn !== generatie) return false;
  S.data = dag;
  if (k) S.klanten = k.klanten;
  if (f) S.fav = f.klanten;
  S.splits = new Map();
  teken();
  return true;
}

// Only worth showing when more than one workplace recorded something that day.
const meerdereWerkplekken = () => (S.data.werkplekken || []).length > 1;
/** The block's workplaces as a vertical bar on its right edge: one colour per workplace, in proportion to the time. */
function plekStreep(b) {
  const w = b.werkplekken || [];
  const tot = w.reduce((n, x) => n + x.seconds, 0) || 1;
  let at = 0;
  const stops = w.map((x) => { const s = at; at += (x.seconds / tot) * 100; return `${x.kleur} ${s.toFixed(1)}% ${at.toFixed(1)}%`; });
  return stops.length ? `linear-gradient(to bottom, ${stops.join(', ')})` : '';
}
function legenda() {
  const lijst = S.data.werkplekken || [];
  if (S.plek && !lijst.some((w) => w.id === S.plek)) S.plek = null;
  const kies = (id) => { S.plek = S.plek === id ? null : id; teken(); };
  return h('div', { class: 'plek-legenda', role: 'group', 'aria-label': 'Toon werk per werkplek' },
    h('button', { class: 'plek-knop' + (S.plek ? '' : ' aan'), type: 'button', 'aria-pressed': String(!S.plek), on: { click: () => kies(null) } }, 'Alle werkplekken'),
    lijst.map((w) => h('button', { class: 'plek-knop' + (S.plek === w.id ? ' aan' : ''), type: 'button', 'aria-pressed': String(S.plek === w.id), title: S.plek === w.id ? 'Toon weer alle werkplekken' : `Toon alleen ${w.naam}`, on: { click: () => kies(w.id) } },
      h('i', { style: { background: w.kleur }, 'aria-hidden': 'true' }), w.naam + (w.deze ? ' (deze pc)' : ''), h('span', { class: 'gedempt' }, fmtDur(w.seconds)))));
}
const plekChips = (b) => h('span', { class: 'plek-chips' }, (b.werkplekken || []).map((w) => h('span', { class: 'plek-chip', title: `${w.naam} · ${fmtDur(w.seconds)}` }, h('i', { style: { background: w.kleur }, 'aria-hidden': 'true' }), h('span', { class: 'pc-naam' }, w.naam))));

function teken() {
  const y = window.scrollY;
  const d = S.data;
  vervang(S.root, kop(), dagBalk(), selectieBalk(), d.blokken.length || (d.weg || []).length || (d.pauzes || []).length ? [banner(), meerdereWerkplekken() ? legenda() : null, werk()] : leeg());
  window.scrollTo(0, y);
}

const gaNaar = (datum) => { window.__ftRichting = datum > S.date ? 1 : datum < S.date ? -1 : 0; location.hash = `#/vandaag/${datum}`; };
// Kwartier = factuurweergave: read-only, per klant exactly the quarters the Gripp export writes (lib.kwartierBlokken)
// The quarter-rounded factuurweergave is gone: the day is always the editable, exact view (the Gripp export still rounds)
let kwartier = false;
try { localStorage.removeItem('ft.kwartier'); } catch (_) {}
const APPNAAM = { olk: 'Outlook', outlook: 'Outlook', chrome: 'Chrome', msedge: 'Edge', firefox: 'Firefox', windowsterminal: 'Terminal', 'ms-teams': 'Teams', teams: 'Teams', remotedesktopmanager: 'Remote Desktop Manager', mstsc: 'Extern bureaublad', explorer: 'Verkenner', winword: 'Word', excel: 'Excel', powerpnt: 'PowerPoint', onenote: 'OneNote', code: 'VS Code', claude: 'Claude', teamviewer: 'TeamViewer', photoshop: 'Photoshop', notepad: 'Kladblok', 'notepad++': 'Notepad++', putty: 'PuTTY', winscp: 'WinSCP' };
const appNaam = (l) => APPNAAM[String(l).toLowerCase().replace(/\.exe$/, '')] || l;
const top3 = (wat) => { const m = new Map(); for (const w of wat || []) { const n = appNaam(w.label); m.set(n, (m.get(n) || 0) + w.seconds); } return [...m].filter(([, sec]) => sec >= 30).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([n]) => n); };
function weergaveKeus() {
  return h('div', { class: 'tl-seg', role: 'group', 'aria-label': 'Weergave' },
    h('button', { type: 'button', class: kwartier ? '' : 'aan', 'aria-pressed': String(!kwartier), title: 'Je werk zoals het gemeten is; hier wijs je toe', on: { click: () => zetKwartier(false) } }, 'Exact'),
    h('button', { type: 'button', class: kwartier ? 'aan' : '', 'aria-pressed': String(kwartier), title: 'Factuurweergave: per klant afgerond op kwartieren, precies zoals de export naar Gripp. Alleen bekijken.', on: { click: () => zetKwartier(true) } }, 'Factuur'));
}
function zetKwartier(aan) { kwartier = aan; try { localStorage.setItem('ft.kwartier', aan ? '1' : '0'); } catch (_) {} S.sel = null; S.multi.clear(); S.afsluiten = false; teken(); }

const halves = (b, at) => [{ ...b, end: at, seconds: Math.round((at - b.start) / 1000), deel: 1 }, { ...b, start: at, seconds: Math.round((b.end - at) / 1000), deel: 2 }];
const weergave = () => (kwartier ? kwartierBlokken(S.data.blokken, { van: dagStart(S.date), tot: dagStart(addDays(S.date, 1)) })
  : S.data.blokken.flatMap((b) => (S.splits.has(b.start) ? halves(b, S.splits.get(b.start)) : [b])));
const blokOp = (start) => weergave().find((b) => b.start === start);
function spring(dir) {
  const lijst = weergave();
  if (!lijst.length) return;
  const i = lijst.findIndex((b) => b.start === S.sel);
  const n = i < 0 ? (dir > 0 ? 0 : lijst.length - 1) : Math.max(0, Math.min(lijst.length - 1, i + dir));
  if (n === i) return;
  richting = dir;
  guard(() => kies(lijst[n]))();
}
async function bevestigBlok(b) {
  const r = await call('bevestigBlok', { start: b.start, end: b.end, klantId: b.klantId });
  S.sel = null;
  await laad();
  meld(r && r.leerzin ? r.leerzin : 'Bevestigd', r && r.ongedaan);
}

/** Toast with "Ongedaan" that puts back exactly what the call(s) changed: engine tokens (newest undone first),
 *  or a function for a change that only lives in the screen (a split that is not saved yet). */
function meld(tekst, ...stappen) {
  const lijst = stappen.filter(Boolean);
  if (!lijst.length) { toast(tekst); return; }
  toast(tekst, { actie: { label: 'Ongedaan', fn: guard(async () => {
    for (const t of lijst.slice().reverse()) { if (typeof t === 'function') await t(); else await call('ongedaan', { token: t }); }
    if (lijst.every((t) => typeof t === 'function')) return;
    // the view may have changed meanwhile (other day, other tab): refresh whatever is on screen
    if (S.root && S.root.isConnected) { S.sel = null; S.pauze = null; await laad(); } else document.dispatchEvent(new Event('tt:ververs'));
    toast('Ongedaan gemaakt');
  }) } });
}

// ---- kop, totaal en balken ----
function pauzeKnop() {
  const loopt = (S.data.pauzes || []).some((p) => p.open);
  return h('button', { class: 'knop' + (loopt ? ' pauze-aan' : ''), type: 'button', title: loopt ? 'Pauze afsluiten' : 'Start een pauze die doorloopt tot je hem zelf beëindigt', on: { click: guard(async () => { const r = await call(loopt ? 'pauzeStop' : 'pauzeStart', {}); await laad(); meld(loopt ? r.leerzin || 'Pauze afgesloten' : 'Pauze gestart', r.ongedaan); }) } }, loopt ? 'Pauze beëindigen' : 'Pauze');
}

function kop() {
  const nu = dateStr(new Date());
  const d = S.data;
  // something left to fix in place: recognised blocks, or a day that was never closed
  const open = d.blokken.length > 0 && (!d.bevestigd || d.blokken.some((b) => b.status === 'auto' || b.status === 'voorstel'));
  return h('div', { class: 'kop' },
    h('div', { class: 'datum-nav' },
      h('button', { class: 'knop icoon', type: 'button', 'aria-label': 'Vorige dag', on: { click: () => gaNaar(addDays(S.date, -1)) } }, '◀'),
      h('h1', {}, datumLang(S.date)),
      h('button', { class: 'knop icoon', type: 'button', 'aria-label': 'Volgende dag', on: { click: () => gaNaar(addDays(S.date, 1)) } }, '▶'),
      S.date !== nu ? h('button', { class: 'knop', type: 'button', on: { click: () => gaNaar(nu) } }, 'Vandaag') : null),
    h('div', { class: 'kop-rechts' },
    S.date === nu && !/^https?:/.test(location.protocol) ? pauzeKnop() : null,
    open ? h('button', { class: 'knop primair' + (S.afsluiten ? ' actief' : ''), type: 'button', 'aria-expanded': String(S.afsluiten), title: 'Loop de onbekende blokken na en zet daarna alle herkende en voorgestelde blokken van deze dag vast. FocusTrack leert ervan; later leren verandert deze dag dan niet meer.', on: { click: guard(bevestig) } }, 'Dag bevestigen')
      : d.bevestigd ? h('div', { class: 'bevestigd-rij' }, h('span', { class: 'bevestigd' }, 'Dag bevestigd ✓'), h('button', { class: 'knop tekst', type: 'button', title: 'De blokken van deze dag weer vrijgeven; FocusTrack vergeet wat het hiervan leerde.', on: { click: guard(ontbevestig) } }, 'Weer bewerken')) : null));
}

async function ontbevestig() {
  const r = await call('bevestigingOngedaan', { date: S.date });
  toast(`Bevestiging ongedaan: ${r.vrijgegeven} ${r.vrijgegeven === 1 ? 'blok' : 'blokken'} weer vrij`);
  await laad();
}

// ---- dag afsluiten: first the loose ends (unknown blocks, a pause that still runs), then confirm ----
const afOpen = () => S.data.blokken.filter((b) => b.status === 'onbekend' && !S.afNegeer.has(b.start));
async function bevestig() {
  if (S.afsluiten) { S.afsluiten = false; teken(); return; }
  const open = S.data.blokken.filter((b) => b.status === 'onbekend');
  const loopt = (S.data.pauzes || []).some((p) => p.open);
  if (!open.length && !loopt) return bevestigNu();
  if (kwartier) zetKwartier(false);   // assigning happens in the exact view
  Object.assign(S, { afsluiten: true, afKies: open.length ? open[0].start : null, afNegeer: new Set(), afKlaar: [], sel: null, pauze: null, multi: new Set(), splitOpen: false });
  teken();
}
async function bevestigNu() {
  const r = await call('bevestigDag', { date: S.date });
  S.afsluiten = false;
  await laad();
  meld(`Dag bevestigd · ${r.bevestigd} ${r.bevestigd === 1 ? 'blok' : 'blokken'} vastgezet`, r.ongedaan);
}
async function afToewijzen(b, keus) {
  const r = await call('toewijzen', { start: b.start, end: b.end, ...keus });
  if (keus.nieuweKlant) S.klanten = (await call('klantenLijst', {})).klanten;
  const k = keus.klantId != null ? S.klanten.find((x) => x.id === keus.klantId) : keus.soort ? S.klanten.find((x) => x.soort === keus.soort) : S.klanten.find((x) => x.naam === keus.nieuweKlant);
  S.afKlaar.push({ start: b.start, end: b.end, naam: keus.soort === 'intern' ? 'Intern' : keus.soort === 'prive' ? 'Privé' : k ? k.naam : keus.nieuweKlant, kleur: k ? k.kleur : null });
  await laad();
  // what was learned may have recognised other blocks too: go on with the next one still open
  const volgende = afOpen().find((x) => x.start > b.start) || afOpen()[0];
  S.afKies = volgende ? volgende.start : null;
  teken();
  meld(r.leerzin, r.ongedaan);
}
function afsluitPaneel() {
  const open = afOpen();
  const genegeerd = S.data.blokken.filter((b) => b.status === 'onbekend' && S.afNegeer.has(b.start));
  const pauze = (S.data.pauzes || []).find((p) => p.open);
  const vast = S.data.blokken.filter((b) => b.status === 'auto' || b.status === 'voorstel').length;
  const vandaag = S.date === dateStr(new Date());
  const negeer = (b) => { S.afNegeer.add(b.start); if (S.afKies === b.start) { const n = afOpen()[0]; S.afKies = n ? n.start : null; } teken(); };
  const rij = (b) => {
    const kiest = S.afKies === b.start;
    const wat = top3(b.wat);
    return h('li', { class: 'af-blok' + (kiest ? ' open' : '') },
      h('div', { class: 'af-kop' },
        h('button', { class: 'af-info', type: 'button', 'aria-expanded': String(kiest), on: { click: () => { S.afKies = kiest ? null : b.start; teken(); } } },
          h('span', { class: 'stip streep-stip', 'aria-hidden': 'true' }),
          h('span', { class: 'af-tijd' }, `${fmtClock(b.start)}–${fmtClock(b.end)}`),
          h('span', { class: 'gedempt' }, fmtDur(b.seconds)),
          wat.length ? h('span', { class: 'af-wat' }, wat.join(' · ')) : null),
        h('button', { class: 'knop klein', type: 'button', title: 'Telt nergens voor en wordt niet vastgezet', on: { click: () => negeer(b) } }, 'Negeer')),
      kiest ? klantKiezer(b, (keus) => afToewijzen(b, keus)) : null);
  };
  return h('aside', { class: 'kaart paneel afsluit', role: 'dialog', 'aria-label': 'Dag afsluiten' },
    h('div', { class: 'p-kop' },
      h('div', {}, h('div', { class: 'p-tijd' }, 'Dag afsluiten'),
        h('div', { class: 'gedempt' }, open.length ? `${open.length} ${open.length === 1 ? 'blok wacht' : 'blokken wachten'} op een klant` : pauze ? 'Er loopt nog een pauze' : 'Alles heeft een klant')),
      h('button', { class: 'knop terug-dag', type: 'button', title: 'Sluiten (Esc)', on: { click: () => { S.afsluiten = false; teken(); } } }, 'Sluiten')),
    pauze ? h('div', { class: 'af-loopt' },
      h('span', { class: 'af-puls', 'aria-hidden': 'true' }),
      h('span', {}, `Pauze loopt sinds ${fmtClock(pauze.start)}`),
      h('button', { class: 'knop klein', type: 'button', on: { click: guard(async () => { const r = await call('pauzeStop', {}); await laad(); meld(r.leerzin || 'Pauze afgesloten', r.ongedaan); }) } }, 'Pauze beëindigen')) : null,
    open.length ? h('ul', { class: 'af-lijst' }, open.map(rij)) : null,
    S.afKlaar.length ? h('ul', { class: 'af-klaar' }, S.afKlaar.map((x) => h('li', {}, h('span', { class: 'af-vink', 'aria-hidden': 'true' }, '✓'),
      h('span', { class: 'af-tijd' }, `${fmtClock(x.start)}–${fmtClock(x.end)}`), x.kleur ? stip(x.kleur) : null, h('span', { class: 'naam-tekst' }, x.naam)))) : null,
    genegeerd.length ? h('p', { class: 'af-noot gedempt' }, `${genegeerd.length} genegeerd (${fmtDur(genegeerd.reduce((n, b) => n + b.seconds, 0))}): telt nergens voor. `,
      h('button', { class: 'knop tekst', type: 'button', on: { click: () => { S.afNegeer = new Set(); const n = afOpen()[0]; S.afKies = n ? n.start : null; teken(); } } }, 'Toch tonen')) : null,
    h('div', { class: 'af-voet' },
      h('button', { class: 'knop primair', type: 'button', on: { click: guard(bevestigNu) } }, open.length ? `Toch bevestigen (${open.length} onbekend)` : 'Dag bevestigen'),
      h('p', { class: 'gedempt klein' }, `${vast} herkende ${vast === 1 ? 'blok wordt' : 'blokken worden'} vastgezet en FocusTrack leert ervan.` + (vandaag ? ' Wat na nu nog binnenkomt, bevestig je later.' : ''))));
}

function samenvatting() {
  const watPer = new Map();
  for (const b of S.data.blokken) { const k = b.klantId ?? null; const m = watPer.get(k) || new Map(); for (const w of b.wat || []) m.set(w.label, (m.get(w.label) || 0) + w.seconds); watPer.set(k, m); }
  // factuurweergave: only what goes to Gripp, per klant rounded with the export's rule (lib.kwartierMinuten)
  const rijen = S.data.perKlant.filter((r) => !kwartier || naarGripp(r))
    .map((r) => ({ ...r, seconds: kwartier ? kwartierMinuten(r.seconds) * 60 : r.seconds, wat: top3([...(watPer.get(r.klantId ?? null) || new Map())].map(([label, seconds]) => ({ label, seconds }))) })).filter((r) => r.seconds > 0);
  const som = (l) => l.reduce((n, r) => n + r.seconds, 0);
  const max = Math.max(1, ...rijen.map((r) => r.seconds));
  const factureerbaar = rijen.filter((r) => r.soort === 'klant');
  const niet = rijen.filter((r) => r.soort === 'intern' || r.soort === 'prive');
  const open = rijen.filter((r) => r.klantId == null);
  const pauze = kwartier ? 0 : (S.data.pauzes || []).reduce((n, p) => n + Math.max(0, (Math.min(p.end, S.data.now || p.end) - p.start) / 1000), 0);
  const fSec = som(factureerbaar), nSec = som(niet) + pauze, oSec = som(open);
  const stuk = (label, sec, cls) => h('div', { class: 'tot-stuk ' + cls }, h('span', { class: 'tot-w' }, fmtDur(sec)), h('span', { class: 'tot-l' }, label));
  const pauzeRij = pauze > 0 ? { klantId: -1, naam: 'Pauze', soort: 'pauze', kleur: '#6B7280', seconds: pauze, wat: [] } : null;
  return h('section', { class: 'samenvatting', 'aria-label': 'Uren per klant' },
    h('div', { class: 'totaal' },
      h('span', { class: 'groot-getal' }, fmtDur(fSec)),
      h('span', { class: 'totaal-label' }, kwartier ? 'factureerbaar, zoals in Gripp' : 'factureerbaar'),
      h('div', { class: 'tot-stukken' },
        kwartier ? (nSec > 0 ? stuk('intern (naar Gripp)', nSec, 'niet') : null) : stuk('niet factureerbaar', nSec, 'niet'),
        oSec > 0 ? stuk('nog toewijzen', oSec, 'open') : null),
      kwartier ? h('p', { class: 'factuur-noot' }, 'Factuurweergave · alleen bekijken. Per klant afgerond op kwartieren, precies zoals de export naar Gripp. Privé, pauzes en onbekende tijd gaan niet mee.') : null),
    h('div', { class: 'balken' },
      h('ul', { class: 'rijen' }, factureerbaar.map((r) => balk(r, max))),
      open.length ? h('div', { class: 'niet' }, h('h3', {}, 'Nog toewijzen'), h('ul', { class: 'rijen' }, open.map((r) => balk(r, max)))) : null,
      niet.length || pauzeRij ? h('div', { class: 'niet' }, h('h3', {}, 'Niet factureerbaar'), h('ul', { class: 'rijen' }, [...niet, ...(pauzeRij ? [pauzeRij] : [])].map((r) => balk(r, max, true)))) : null));
}

function balk(r, max, gedempt) {
  const onbekend = r.klantId == null;
  if (r.soort === 'pauze') return h('li', { class: 'rij gedempt' }, h('span', { class: 'rij-naam' }, h('span', { class: 'stip streep-stip', 'aria-hidden': 'true' }), h('span', { class: 'naam-blok' }, h('span', { class: 'naam-tekst' }, 'Pauze'))), h('span', { class: 'spoor' }, h('span', { class: 'vul', style: { width: `${Math.max(2, (r.seconds / max) * 100)}%`, '--k': r.kleur } })), h('span', { class: 'tijd' }, fmtDur(r.seconds)));
  const klas = 'rij' + (onbekend ? ' onbekend' : '') + (gedempt ? ' gedempt' : '');
  return h('li', { class: klas },
    h('span', { class: 'rij-naam' }, onbekend ? h('span', { class: 'stip streep-stip', 'aria-hidden': 'true' }) : stip(r.kleur), h('span', { class: 'naam-blok' }, h('span', { class: 'naam-tekst' }, r.naam), r.wat && r.wat.length ? h('span', { class: 'rij-wat', title: r.wat.join(' · ') }, r.wat.join(' · ')) : null)),
    h('span', { class: 'spoor' }, h('span', { class: 'vul', style: { width: `${Math.max(2, (r.seconds / max) * 100)}%`, '--k': r.kleur } })),
    h('span', { class: 'tijd' }, fmtDur(r.seconds)));
}

function banner() {
  const n = S.data.onbekendAantal;
  if (!n) return null;
  const eerste = S.data.blokken.find((b) => b.status === 'onbekend');
  // unknown time is not in the factuurweergave: assigning happens in Exact
  return h('button', { class: 'banner', type: 'button', on: { click: guard(() => { if (kwartier) zetKwartier(false); return kies(eerste); }) } },
    h('span', { class: 'banner-n' }, String(n)),
    h('span', {}, n === 1 ? 'blok wacht op jou' : 'blokken wachten op jou'),
    h('span', { class: 'pijl', 'aria-hidden': 'true' }, '→'));
}

function leeg() {
  return h('section', { class: 'kaart leeg' },
    h('h2', {}, 'Nog niets geregistreerd voor deze dag'),
    h('p', {}, 'De registratie draait op de achtergrond. Je werk verschijnt hier vanzelf als blokken, meestal na enkele minuten.'),
    h('p', { class: 'gedempt' }, 'Je hoeft niets in te stellen of te starten.'));
}

// ---- tijdlijn ----
function zoomNaar(z, ankerY) {
  z = Math.max(ZOOMS[0], Math.min(ZOOMS[ZOOMS.length - 1], z));
  if (z === zoom) return;
  const tl = S.root.querySelector('.tl');
  const y = ankerY != null ? ankerY : window.innerHeight / 2;
  const top = tl ? tl.getBoundingClientRect().top : 0;
  const min = (y - top) / px();
  // smooth zoom: remember where everything was on screen, then glide it to the new place
  const oud = new Map();
  if (tl && !STIL()) for (const e of tl.querySelectorAll('[data-k]')) { const r = e.getBoundingClientRect(); oud.set(e.dataset.k, { top: r.top, height: r.height }); }
  zoom = z;
  try { localStorage.setItem('ft.zoom', String(z)); } catch (_) {}
  teken();
  const tl2 = S.root.querySelector('.tl');
  if (tl2) window.scrollBy(0, tl2.getBoundingClientRect().top + min * px() - y);
  if (!tl2 || !oud.size) return;
  const basis = tl2.getBoundingClientRect().top;
  for (const e of tl2.querySelectorAll('[data-k]')) {
    const o = oud.get(e.dataset.k); if (!o) continue;
    const nuTop = parseFloat(e.style.top) || 0, nuH = e.classList.contains('uur') ? null : parseFloat(e.style.height) || 0;
    const k0 = { top: `${o.top - basis}px` }, k1 = { top: `${nuTop}px` };
    if (nuH != null) { k0.height = `${o.height}px`; k1.height = `${nuH}px`; }
    e.animate([k0, k1], { duration: 260, easing: 'cubic-bezier(.23,1,.32,1)' });
  }
  const ring = tl2.querySelector('.sel-ring');
  if (ring) ring.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: 'ease' });
}
const stap = (dir) => { const i = ZOOMS.indexOf(zoom); return ZOOMS[Math.max(0, Math.min(ZOOMS.length - 1, i + dir))]; };
const ICOON = (d) => { const ns = 'http://www.w3.org/2000/svg'; const svg = document.createElementNS(ns, 'svg'); svg.setAttribute('viewBox', '0 0 16 16'); svg.setAttribute('aria-hidden', 'true'); const p = document.createElementNS(ns, 'path'); p.setAttribute('d', d); svg.append(p); return svg; };
function zoomBalk() {
  const min = zoom === ZOOMS[0], max = zoom === ZOOMS[ZOOMS.length - 1];
  return h('div', { class: 'tl-balk' },
    kwartier ? h('button', { class: 'tl-factuur', type: 'button', title: 'Terug naar Exact om te wijzigen', on: { click: () => zetKwartier(false) } }, h('span', { class: 'tl-factuur-l' }, 'Factuurweergave'), h('span', { class: 'gedempt' }, 'alleen bekijken')) : null,
    h('div', { class: 'tl-zoom', role: 'group', 'aria-label': 'Zoom tijdlijn', title: 'Zoomen: Ctrl + scroll op de tijdlijn' },
    h('button', { class: 'zk', type: 'button', 'aria-label': 'Uitzoomen', disabled: min, on: { click: () => zoomNaar(stap(-1)) } }, ICOON('M3.5 8h9')),
    h('button', { class: 'zk-val' + (zoom !== 1 ? ' aan' : ''), type: 'button', title: zoom !== 1 ? 'Terug naar 100%' : 'Zoomen: Ctrl + scroll op de tijdlijn', disabled: zoom === 1, on: { click: () => zoomNaar(1) } }, Math.round(zoom * 100) + '%'),
    h('button', { class: 'zk', type: 'button', 'aria-label': 'Inzoomen', disabled: max, on: { click: () => zoomNaar(stap(1)) } }, ICOON('M3.5 8h9M8 3.5v9')),
    h('span', { class: 'zk-schaal', 'aria-hidden': 'true' }, ZOOMS.map((z) => h('i', { class: z <= zoom ? 'aan' : '' })))));
}

function werk() {
  const kolom = h('div', { class: 'kaart tijdlijn-kaart' + (kwartier ? ' factuur' : '') }, zoomBalk(), tijdlijn());
  const p = S.sel != null ? blokOp(S.sel) : null;
  const pz = !p && S.pauze ? S.data.pauzes.find((x) => x.start === S.pauze.start) : null;
  if (S.samen) return h('div', { class: 'werk met-paneel' }, kolom, samenPaneel());
  // the day comes first: timeline on the left, on the right the whole day (billable / not billable);
  // a block or pause swaps that for its details, a click next to the blocks brings the day back
  if (S.afsluiten && !p && !pz) return h('div', { class: 'werk met-paneel' }, kolom, afsluitPaneel());
  if (!p && !pz && S.wegNieuw) return h('div', { class: 'werk met-paneel' }, kolom, wegNieuwPaneel());
  if (!p && !pz && S.gat) return h('div', { class: 'werk met-paneel' }, kolom, gatPaneel(S.gat));
  if (!p && !pz && S.wegSel) return h('div', { class: 'werk met-paneel' }, kolom, wegPaneel(S.wegSel));
  return h('div', { class: 'werk met-paneel' + (p || pz ? '' : ' dag-modus') }, kolom, p ? paneel(p) : pz ? pauzePaneel(pz) : dagPaneel());
}
// An empty stretch (away from this workplace): write it on a klant
function gatPaneel(g) {
  const van = h('input', { type: 'time', class: 'veld smal', value: fmtClock(g.start), 'aria-label': 'Van' });
  const tot = h('input', { type: 'time', class: 'veld smal', value: fmtClock(g.end), 'aria-label': 'Tot' });
  const klant = klantSelect();
  const sluitGat = () => { S.gat = null; teken(); };
  return h('aside', { class: 'kaart paneel', role: 'dialog', 'aria-label': 'Tijd toevoegen' },
    h('div', { class: 'p-nav' }, ikKnop('terug', 'Terug naar de hele dag (Esc)', sluitGat, ' terug-dag')),
    h('div', { class: 'p-kop' }, h('div', {}, h('div', { class: 'p-tijd' }, `${fmtClock(g.start)}–${fmtClock(g.end)}`), h('div', { class: 'gedempt' }, g.vrij ? 'Ook over geregistreerde tijd heen' : `Niets geregistreerd · ${fmtDur((g.end - g.start) / 1000)}`))),
    h('p', { class: 'gedempt' }, 'Was je weg van deze werkplek, bijvoorbeeld bij een klant, aan de telefoon of op een andere plek? Schrijf deze tijd dan zelf.'),
    h('div', { class: 'groep' }, h('h3', {}, 'Tijd toevoegen'),
      h('div', { class: 'split-rij' }, van, h('span', { class: 'gedempt' }, 'tot'), tot),
      h('div', { class: 'split-rij' }, klant, h('button', { class: 'knop primair', type: 'button', on: { click: guard(async () => {
        const r = await call('tijdSchrijven', { date: S.date, van: van.value, tot: tot.value, ...klantKeus(klant) });
        S.gat = null; await laad(); meld(r.leerzin, r.ongedaan);
      }) } }, 'Toevoegen'))));
}
// A removed stretch: put it back
function wegPaneel(w) {
  return h('aside', { class: 'kaart paneel', role: 'dialog', 'aria-label': 'Weggehaalde tijd' },
    h('div', { class: 'p-nav' }, ikKnop('terug', 'Terug naar de hele dag (Esc)', () => { S.wegSel = null; teken(); }, ' terug-dag')),
    h('div', { class: 'p-kop' }, h('div', {}, h('div', { class: 'p-tijd' }, `${fmtClock(w.start)}–${fmtClock(w.end)}`), h('div', { class: 'gedempt' }, `Weggehaald · ${fmtDur((w.end - w.start) / 1000)} telt niet mee`))),
    h('div', { class: 'groep vast' }, h('button', { class: 'knop primair', type: 'button', on: { click: guard(async () => {
      const r = await call('wegTerug', { start: w.start, end: w.end }); S.wegSel = null; await laad(); meld(r.leerzin, r.ongedaan);
    }) } }, 'Weer meetellen')));
}
// "Deel weghalen" in the block panel: a stretch of this block stops counting
function deelWeghalen(b) {
  const van = h('input', { type: 'time', class: 'veld smal', value: fmtClock(b.start), 'aria-label': 'Van' });
  const tot = h('input', { type: 'time', class: 'veld smal', value: fmtClock(b.end), 'aria-label': 'Tot' });
  return h('div', { class: 'groep' }, h('h3', {}, 'Deel weghalen'),
    h('p', { class: 'gedempt klein' }, 'Telt daarna niet mee, bijvoorbeeld als de pc aan stond terwijl je weg was.'),
    h('div', { class: 'split-rij' }, van, h('span', { class: 'gedempt' }, 'tot'), tot,
      h('button', { class: 'knop gevaar', type: 'button', on: { click: guard(async () => {
        const r = await call('tijdWeghalen', { start: klokNaar(b.start, van.value), end: klokNaar(b.start, tot.value) });
        S.sel = null; await laad(); meld(r.leerzin, r.ongedaan);
      }) } }, 'Weghalen')));
}
function dagPaneel() {
  return h('aside', { class: 'kaart paneel dag-paneel', 'aria-label': 'De hele dag' },
    h('div', { class: 'p-kop' }, h('div', {}, h('div', { class: 'p-tijd' }, 'Hele dag'), h('div', { class: 'gedempt' }, datumLang(S.date)))),
    samenvatting(),
    h('div', { class: 'groep dag-zelf' },
      h('button', { class: 'knop', type: 'button', on: { click: () => { const s = klokNaar(dagMidden(), '09:00'); S.gat = { start: s, end: s + 3600000, vrij: true }; teken(); } } }, '+ Tijd toevoegen'),
      h('button', { class: 'knop', type: 'button', on: { click: () => { S.wegNieuw = true; teken(); } } }, 'Stuk weghalen')),
    h('p', { class: 'dag-tip gedempt' }, 'Klik op een blok voor de details, of op een lege plek om daar tijd toe te voegen.'));
}
const dagMidden = () => new Date(`${S.date}T12:00:00`).getTime();
// remove any stretch of the day, whatever was recorded there
function wegNieuwPaneel() {
  const van = h('input', { type: 'time', class: 'veld smal', value: '12:00', 'aria-label': 'Van' });
  const tot = h('input', { type: 'time', class: 'veld smal', value: '13:00', 'aria-label': 'Tot' });
  return h('aside', { class: 'kaart paneel', role: 'dialog', 'aria-label': 'Stuk weghalen' },
    h('div', { class: 'p-nav' }, ikKnop('terug', 'Terug naar de hele dag (Esc)', () => { S.wegNieuw = false; teken(); }, ' terug-dag')),
    h('div', { class: 'p-kop' }, h('div', {}, h('div', { class: 'p-tijd' }, 'Stuk weghalen'), h('div', { class: 'gedempt' }, datumLang(S.date)))),
    h('p', { class: 'gedempt' }, 'Dit stuk telt daarna nergens meer mee, ook als het goed geregistreerd was. Terugzetten kan altijd.'),
    h('div', { class: 'groep' }, h('div', { class: 'split-rij' }, van, h('span', { class: 'gedempt' }, 'tot'), tot,
      h('button', { class: 'knop gevaar', type: 'button', on: { click: guard(async () => {
        const r = await call('tijdWeghalen', { start: klokNaar(dagMidden(), van.value), end: klokNaar(dagMidden(), tot.value) });
        S.wegNieuw = false; await laad(); meld(r.leerzin, r.ongedaan);
      }) } }, 'Weghalen'))));
}
// top of the block panel: back to the whole day, and previous / next block of the day
function blokNav(b) {
  const lijst = weergave(), i = lijst.findIndex((x) => x.start === b.start), n = lijst.length;
  const pijl = (dir, label, teken) => h('button', { class: 'knop icoon klein', type: 'button', 'aria-label': label, title: label + (dir < 0 ? ' (↑)' : ' (↓)'), disabled: dir < 0 ? i <= 0 : i >= n - 1, on: { click: () => spring(dir) } }, teken);
  return h('div', { class: 'p-nav' },
    h('div', { class: 'p-nav-pijlen' }, pijl(-1, 'Vorig blok', '‹'), h('span', { class: 'p-nav-n' }, `${i + 1} van ${n}`), pijl(1, 'Volgend blok', '›')),
    h('div', { class: 'p-kop-rechts' }, kopActies(b.start, b.end, b.klantId, false), terugNaarDag()));
}
const terugNaarDag = () => ikKnop('terug', 'Terug naar de hele dag (Esc)', () => { S.pauze = null; sluit(); }, ' terug-dag');

function tijdlijn() {
  const d = S.data;
  const v = tijdvenster([...d.blokken, ...(d.weg || [])], dagStart(S.date));   // removed time stays in view, so it can be put back
  const P = px();
  const hoogte = ((v.end - v.start) / 60000) * P;
  const el = h('div', { class: 'tl', role: 'list', 'aria-label': 'Tijdlijn', style: { height: `${hoogte}px` } });
  el.addEventListener('click', (e) => {
    if (e.target.closest('.blok, .pauze, .weg-band, button, input')) return;
    if (S.sel != null || S.pauze || S.gat || S.wegSel || S.wegNieuw) { S.pauze = null; S.gat = null; S.wegSel = null; S.wegNieuw = false; sluit(); return; }
    // nothing open: an empty spot is time you were away from this workplace -> offer to add it
    if (kwartier) return;
    const r = el.getBoundingClientRect(), t = v.start + ((e.clientY - r.top) / P) * 60000;
    const bezet = [...d.blokken.map((b) => [b.start, b.end]), ...(d.pauzes || []).map((p) => [p.start, p.end])];
    if (bezet.some(([s, z]) => t >= s && t < z)) return;
    const van = Math.max(v.start, ...bezet.filter(([, z]) => z <= t).map(([, z]) => z));
    const tot = Math.min(v.end, ...bezet.filter(([s]) => s > t).map(([s]) => s));
    if (tot - van < 60000) return;
    S.sel = null; S.multi.clear(); S.gat = { start: van, end: tot }; teken();
  });
  el.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoomNaar(stap(e.deltaY < 0 ? 1 : -1), e.clientY); }, { passive: false });
  const fijn = zoom >= 4 ? 5 : zoom >= 2 ? 15 : 0;
  for (let t = v.start; t <= v.end; t += UUR) {
    el.append(h('div', { class: 'uur', 'data-k': 'u' + t, style: { top: `${((t - v.start) / 60000) * P}px` } }, h('span', {}, fmtClock(t))));
    if (fijn) for (let m = fijn; m < 60 && t + m * 60000 < v.end; m += fijn) {
      const kw = m % 15 === 0;
      el.append(h('div', { class: 'kw' + (kw ? ' kwartier' : ''), style: { top: `${((t + m * 60000 - v.start) / 60000) * P}px` } }, kw ? h('span', {}, fmtClock(t + m * 60000)) : null));
    }
  }
  for (const w of d.weg || []) {
    if (w.end <= v.start || w.start >= v.end) continue;
    const pos = blokPositie({ start: Math.max(w.start, v.start), end: Math.min(w.end, v.end) }, v, P, 8);
    el.append(h('button', { class: 'weg-band' + (S.wegSel && S.wegSel.start === w.start ? ' gekozen' : ''), type: 'button', title: 'Weggehaald: telt niet mee. Klik om terug te zetten.', style: { top: `${pos.top}px`, height: `${pos.height}px` },
      on: { click: () => { S.sel = null; S.pauze = null; S.gat = null; S.wegSel = { start: w.start, end: w.end }; teken(); } } },
      h('span', {}, `Weggehaald · ${fmtClock(w.start)}–${fmtClock(w.end)}`)));
  }
  for (const p of pauzesIn(d.pauzes, v)) {
    const pos = blokPositie(p, v, P, 14), echt = p.bron || p;   // shown clipped to the window, but chosen and named as stored
    el.append(h('button', { class: 'pauze' + (p.open ? ' open' : '') + (S.pauze && S.pauze.start === echt.start ? ' gekozen' : '') + samenKlasse(echt), type: 'button', style: { top: `${pos.top}px`, height: `${pos.height}px` }, title: 'Klik om de pauze aan te passen', on: { click: () => (S.samen ? samenKlik(echt) : kiesPauze(echt)) } },
      h('span', {}, `${p.open ? 'Pauze loopt' : 'Pauze'} · ${fmtDur((echt.end - echt.start) / 1000)}`)));
  }
  const lijst = weergave();
  lijst.forEach((b, i) => el.append(blokEl(b, v, lijst[i - 1], lijst[i + 1])));
  // the selection is one ring that glides from block to block
  const kern = gekozenStart();
  const gek = kern != null ? lijst.find((b) => b.start === kern) : null;
  if (gek) {
    const pos = blokPositie(gek, v, P, 6), naar = { top: pos.top - 2, height: pos.height + 4 };
    const ring = h('div', { class: 'sel-ring', 'aria-hidden': 'true', style: { top: `${naar.top}px`, height: `${naar.height}px` } });
    el.append(ring);
    if (ringVan && ringVan.zoom === zoom && (ringVan.top !== naar.top || ringVan.height !== naar.height) && !STIL()) {
      ring.animate([{ top: `${ringVan.top}px`, height: `${ringVan.height}px` }, { top: `${naar.top}px`, height: `${naar.height}px` }], { duration: 320, easing: 'cubic-bezier(.77,0,.175,1)' });
    } else if (!ringVan && !STIL()) ring.animate([{ opacity: 0, transform: 'scale(.98)' }, { opacity: 1, transform: 'none' }], { duration: 180, easing: 'cubic-bezier(.23,1,.32,1)' });
    ringVan = { ...naar, zoom };
  } else ringVan = null;
  if (S.date === dateStr(new Date(d.now)) && d.now >= v.start && d.now <= v.end) {
    el.append(h('div', { class: 'nu', style: { top: `${((d.now - v.start) / 60000) * P}px` } }, h('span', {}, 'nu')));
  }
  return el;
}

/** The block that carries the selection ring: the one in the panel, or in the closing sheet the row being assigned. */
const gekozenStart = () => (S.sel != null ? S.sel : S.afsluiten ? S.afKies : null);
function blokEl(b, v, vorige, volgende) {
  const pos = blokPositie(b, v, px(), 6);
  const dun = pos.height < 22;   // te laag voor tekst: alleen een gekleurde streep (titel via aria-label/tooltip)
  const patroon = blokPatroon(b.status);
  const naam = blokNaam(b);
  const tijd = `${fmtClock(b.start)}–${fmtClock(b.end)}`;
  return h('button', {
    class: `blok p-${patroon}` + (dun ? ' dun' : '') + (gekozenStart() === b.start ? ' gekozen' : '') + (S.multi.has(b.start) ? ' multi' : '') + (meerdereWerkplekken() ? ' met-plek' : '') + (S.plek && !(b.werkplekken || []).some((w) => w.id === S.plek) ? ' buiten' : '') + samenKlasse(b), type: 'button', role: 'listitem', 'aria-pressed': S.multi.size ? String(S.multi.has(b.start)) : null,
    title: `${tijd} · ${naam} · ${fmtDur(b.seconds)}` + (top3(b.wat).length ? ' · ' + top3(b.wat).join(', ') : '') + (meerdereWerkplekken() ? ' · ' + (b.werkplekken || []).map((w) => w.naam).join(', ') : '') + ' · Ctrl+klik om meerdere te kiezen',
    'aria-label': `${tijd}, ${naam}, ${fmtDur(b.seconds)}, ${STATUS[b.status] || b.status}`,
    'data-k': 'b' + b.start + (b.deel ? '.' + b.deel : ''),
    style: { top: `${pos.top + 1}px`, height: `${pos.height - 2}px`, '--k': blokKleur(b) || '', '--plek': meerdereWerkplekken() ? plekStreep(b) : '' },
    on: { click: guard((e) => { if (sleepKlaar) { sleepKlaar = false; return; } if (S.samen) return samenKlik(b); return !b.kw && (e.ctrlKey || e.metaKey || S.multi.size) ? wissel(b) : kies(b); }) },
  },
  b.deel === 2 ? h('span', { class: 'b-splits', 'aria-hidden': 'true' }) : null,
  !dun && b.klantId != null && !b.deel && !b.kw ? randGreep(b, 'boven', vorige, v) : null,
  !dun && b.klantId != null && !b.deel && !b.kw ? randGreep(b, 'onder', volgende, v) : null,
  dun ? null : h('span', { class: 'b-rij' },
    h('span', { class: 'b-naam' }, naam),
    patroon === 'gok' ? h('span', { class: 'chip' }, 'voorlopig') : null,
    b.status === 'bevestigd' ? h('span', { class: 'vink', 'aria-hidden': 'true' }, '✓') : null,
    meerdereWerkplekken() && pos.height >= 22 ? plekChips(b) : null),
  pos.height >= 38 ? h('span', { class: 'b-tijd' }, `${tijd} · ${fmtDur(b.seconds)}`, top3(b.wat).length ? h('span', { class: 'b-wat' }, ' · ' + top3(b.wat).join(' · ')) : null) : null);
}

// ---- rand verslepen: tijd overhevelen naar of van het blok ernaast ----
let sleepKlaar = false;
function randGreep(b, kant, buur, v) {
  const greep = h('span', { class: `b-greep ${kant}`, title: kant === 'onder' ? 'Sleep om de eindtijd te verschuiven' : 'Sleep om de begintijd te verschuiven', 'aria-hidden': 'true' });
  greep.addEventListener('pointerdown', (e) => {
    e.stopPropagation(); e.preventDefault();
    const blok = greep.closest('.blok');
    const y0 = e.clientY, top0 = parseFloat(blok.style.top), h0 = parseFloat(blok.style.height);
    const label = h('span', { class: 'b-sleeplabel' });
    blok.append(label);
    blok.classList.add('sleept');
    greep.setPointerCapture(e.pointerId);
    let tijd = kant === 'onder' ? b.end : b.start, klaar = false;
    const rond = (ms) => Math.round(ms / 60000) * 60000;
    const beweeg = (ev) => {
      const dMin = (ev.clientY - y0) / px();
      if (kant === 'onder') {
        tijd = Math.max(b.start + 60000, Math.min(v.end, rond(b.end + dMin * 60000)));
        blok.style.height = `${Math.max(6, h0 + ((tijd - b.end) / 60000) * px())}px`;
      } else {
        tijd = Math.min(b.end - 60000, Math.max(v.start, rond(b.start + dMin * 60000)));
        blok.style.top = `${top0 + ((tijd - b.start) / 60000) * px()}px`;
        blok.style.height = `${Math.max(6, h0 - ((tijd - b.start) / 60000) * px())}px`;
      }
      label.textContent = fmtClock(tijd);
    };
    const ophouden = () => {
      if (klaar) return false;
      klaar = true;
      greep.removeEventListener('pointermove', beweeg);
      greep.removeEventListener('pointerup', los);
      greep.removeEventListener('pointercancel', afbreken);
      greep.removeEventListener('lostpointercapture', afbreken);
      return true;
    };
    // the system took the pointer (touch scroll, window lost focus): put the block back, don't leave it half-dragged
    const afbreken = () => { if (ophouden()) teken(); };
    const los = guard(async () => {
      if (!ophouden()) return;
      sleepKlaar = true;
      setTimeout(() => { sleepKlaar = false; }, 300);
      const oud = kant === 'onder' ? b.end : b.start;
      if (Math.abs(tijd - oud) < 60000) { teken(); return; }
      const groeit = kant === 'onder' ? tijd > oud : tijd < oud;
      const [van, tot] = tijd > oud ? [oud, tijd] : [tijd, oud];
      const naar = groeit ? b : buur && Math.abs((kant === 'onder' ? buur.start : buur.end) - oud) < 90000 && buur.klantId != null ? buur : null;
      if (!naar) { teken(); toast('Inkorten kan alleen richting een aansluitend blok met een klant. Splits het blok anders eerst.', { fout: true }); return; }
      const r = await call('bereikSchrijven', { start: van, end: tot, klantId: naar.klantId });
      await laad();
      meld(r.leerzin, r.ongedaan);
    });
    greep.addEventListener('pointermove', beweeg);
    greep.addEventListener('pointerup', los);
    greep.addEventListener('pointercancel', afbreken);
    greep.addEventListener('lostpointercapture', afbreken);
  });
  return greep;
}

// ---- per dag: notitie, hele dag bij een klant, tijd schrijven ----
const tijdVan = (ms) => fmtClock(ms);
/** <select> with every active klant, Intern and Privé; value "k:<id>" | "s:intern" | "s:prive". */
function klantSelect(voorkeur) {
  const actief = S.klanten.filter((k) => k.actief);
  const opt = (value, label) => h('option', { value }, label);
  const sel = h('select', { class: 'veld', 'aria-label': 'Klant' },
    opt('', 'Kies een klant…'),
    actief.filter((k) => k.soort === 'klant').map((k) => opt('k:' + k.id, k.naam)),
    opt('s:intern', 'Intern'), opt('s:prive', 'Privé'));
  if (voorkeur != null) sel.value = 'k:' + voorkeur;
  return sel;
}
function klantKeus(sel) {
  const v = sel.value;
  if (!v) throw Object.assign(new Error('Kies eerst een klant.'), {});
  return v.startsWith('s:') ? { soort: v.slice(2) } : { klantId: Number(v.slice(2)) };
}
const tijdVeld = (waarde, label) => h('input', { type: 'time', class: 'veld tijd-veld', value: waarde, 'aria-label': label, step: '300' });

function dagBalk() {
  const info = S.data.dag || { notitie: '', klant: null };
  const notitie = h('textarea', { class: 'veld notitie', rows: '1', placeholder: 'Notitie bij deze dag…', 'aria-label': 'Notitie bij deze dag', value: info.notitie, maxlength: '4000' });
  const groei = () => { notitie.style.height = 'auto'; notitie.style.height = Math.min(160, notitie.scrollHeight + 2) + 'px'; };
  notitie.addEventListener('input', groei);
  notitie.addEventListener('change', guard(async () => { const r = await call('dagOpslaan', { date: S.date, notitie: notitie.value }); S.data.dag = r; meld('Notitie opgeslagen', r.ongedaan); }));
  setTimeout(groei, 0);

  const eerste = S.data.blokken[0], laatste = S.data.blokken[S.data.blokken.length - 1];
  let rij;
  if (S.modus === 'dag') {
    const k = klantSelect(info.klant ? info.klant.id : null);
    const van = tijdVeld(info.klant ? tijdVan(info.klant.start) : eerste ? tijdVan(eerste.start) : '08:30', 'Van');
    const tot = tijdVeld(info.klant ? tijdVan(info.klant.end) : laatste ? tijdVan(laatste.end) : '17:00', 'Tot');
    rij = h('div', { class: 'dag-form' }, h('span', { class: 'dag-label' }, 'Hele dag bij'), k, h('span', {}, 'van'), van, h('span', {}, 'tot'), tot,
      h('button', { class: 'knop primair', type: 'button', on: { click: guard(async () => { const r = await call('dagOpslaan', { date: S.date, ...klantKeus(k), van: van.value, tot: tot.value }); S.modus = null; await laad(); meld('Deze dag telt voor de klant; wat je zelf anders toewijst blijft staan', r.ongedaan); }) } }, 'Opslaan'),
      h('button', { class: 'knop', type: 'button', on: { click: () => { S.modus = null; teken(); } } }, 'Annuleren'));
  } else if (S.modus === 'schrijf') {
    const k = klantSelect(null);
    const van = tijdVeld('', 'Van'), tot = tijdVeld('', 'Tot');
    rij = h('div', { class: 'dag-form' }, h('span', { class: 'dag-label' }, 'Tijd schrijven'), van, h('span', {}, 'tot'), tot, h('span', {}, 'voor'), k,
      h('button', { class: 'knop primair', type: 'button', on: { click: guard(async () => {
        if (!van.value || !tot.value) throw new Error('Vul een begin- en eindtijd in.');
        const r = await call('tijdSchrijven', { date: S.date, van: van.value, tot: tot.value, ...klantKeus(k) }); S.modus = null; await laad(); meld(r.leerzin, r.ongedaan);
      }) } }, 'Schrijven'),
      h('button', { class: 'knop', type: 'button', on: { click: () => { S.modus = null; teken(); } } }, 'Annuleren'));
    setTimeout(() => van.focus(), 0);
  } else {
    rij = h('div', { class: 'dag-acties' },
      info.klant
        ? h('span', { class: 'dag-klant' }, stip(info.klant.kleur), h('span', {}, `Hele dag bij ${info.klant.naam}`), h('span', { class: 'gedempt' }, `${tijdVan(info.klant.start)}–${tijdVan(info.klant.end)}`),
          h('button', { class: 'knop tekst', type: 'button', on: { click: guard(() => open('dag')) } }, 'Wijzigen'),
          h('button', { class: 'knop tekst', type: 'button', on: { click: guard(async () => { const r = await call('dagOpslaan', { date: S.date, weg: true }); await laad(); meld('Geen klantdag meer', r.ongedaan); }) } }, 'Weghalen'))
        : h('button', { class: 'knop', type: 'button', title: 'Zat je de hele dag bij één klant? Dan telt alles van begin tot eind voor die klant. Wat je zelf aan een ander toewijst, blijft bij die ander.', on: { click: guard(() => open('dag')) } }, 'Hele dag bij een klant…'),
      h('button', { class: 'knop', type: 'button', title: 'Uren schrijven die FocusTrack niet zag, bijvoorbeeld aan de telefoon of op locatie.', on: { click: guard(() => open('schrijf')) } }, 'Tijd schrijven…'));
  }
  return h('section', { class: 'kaart dag-balk' + (S.modus ? ' met-form' : ''), 'aria-label': 'Deze dag' }, notitie, rij);
}

async function open(modus) {
  S.klanten = (await call('klantenLijst', {})).klanten;
  S.modus = modus;
  teken();
}

// ---- meerdere blokken kiezen (Ctrl/Cmd+klik) en samenvoegen ----
async function wissel(b) {
  if (!S.multi.size) S.klanten = (await call('klantenLijst', {})).klanten;
  if (S.multi.has(b.start)) S.multi.delete(b.start); else S.multi.add(b.start);
  if (S.multi.size && S.sel != null && !S.multi.has(S.sel)) { const oud = blokOp(S.sel); if (oud) S.multi.add(oud.start); }
  S.sel = null;
  teken();
}

function selectieBalk() {
  if (!S.multi.size) return null;
  const gekozen = S.data.blokken.filter((b) => S.multi.has(b.start));
  const tijd = gekozen.reduce((n, b) => n + b.seconds, 0);
  const langste = gekozen.slice().sort((a, b) => b.seconds - a.seconds).find((b) => b.klantId != null && b.status !== 'onbekend');
  const k = klantSelect(langste ? langste.klantId : null);
  const genoeg = gekozen.length >= 2;
  return h('div', { class: 'selectie-balk', role: 'toolbar', 'aria-label': 'Gekozen blokken' },
    h('span', { class: 'sel-aantal' }, `${gekozen.length} ${gekozen.length === 1 ? 'blok' : 'blokken'} · ${fmtDur(tijd)}`),
    genoeg ? [h('span', { class: 'gedempt' }, 'onder'), k,
      h('button', { class: 'knop primair', type: 'button', on: { click: guard(async () => {
        const r = await call('samenvoegen', { blokken: gekozen.map((b) => ({ start: b.start, end: b.end })), ...klantKeus(k) });
        S.multi.clear(); await laad(); meld(r.leerzin, r.ongedaan);
      }) } }, 'Samenvoegen')]
      : h('span', { class: 'gedempt' }, 'Ctrl+klik nog een blok om samen te voegen'),
    h('button', { class: 'knop', type: 'button', on: { click: () => { S.multi.clear(); teken(); } } }, 'Annuleren'));
}

// ---- zijpaneel ----
async function kies(b) {
  // while closing the day, an unknown block picks that row in the sheet; any other block leaves the sheet
  if (S.afsluiten && b.status === 'onbekend' && !b.kw) { S.afNegeer.delete(b.start); S.afKies = b.start; teken(); naarBlok(); return; }
  S.afsluiten = false;
  S.pauze = null;
  // no call here: the panel opens at once with the klanten every load already brought
  if (S.sel !== b.start) S.splitOpen = false;
  if (!richting) richting = S.sel == null ? 0 : b.start > S.sel ? 1 : b.start < S.sel ? -1 : 0;
  S.sel = b.start;
  S.nieuw = false;
  teken();
  richting = 0;
  naarBlok();
}

// Top of a block or pause panel: remove its time (counts nowhere, can be put back), or start merging it with its neighbours
function kopActies(start, end, klantId, isPauze) {
  return h('div', { class: 'p-acties' },
    ikKnop('samen', 'Samenvoegen met de blokken ernaast', () => { S.samen = { start, end, klantId }; teken(); }),
    ikKnop('prullenbak', 'Verwijderen: telt daarna nergens meer mee, terugzetten kan altijd', guard(async () => {
      const pw = isPauze ? await call('pauzeWeg', { start, end }) : null;   // the pause goes too, both undone together
      const r = await call('tijdWeghalen', { start, end });
      S.sel = null; S.pauze = null; await laad(); meld(r.leerzin, r.ongedaan, pw && pw.ongedaan);
    }), ' gevaar'));
}
// Merging: from the chosen stretch only the nearest block or pause before and after can be added, then their neighbours
const samenItems = () => [...weergave().map((b) => ({ start: b.start, end: b.end })),
  ...(S.data.pauzes || []).map((p) => ({ start: p.start, end: p.open ? Math.max(p.start, S.data.now || Date.now()) : p.end }))];
function samenBuren() {
  const z = S.samen;
  let vorige = null, volgende = null;
  if (!z) return { vorige, volgende };
  for (const x of samenItems()) {
    if (x.start < z.start && x.end <= z.start + 1000 && (!vorige || x.end > vorige.end)) vorige = x;
    if (x.end > z.end && x.start >= z.end - 1000 && (!volgende || x.start < volgende.start)) volgende = x;
  }
  return { vorige, volgende };
}
function samenKlasse(x) {
  if (!S.samen) return '';
  if (x.start >= S.samen.start && x.end <= S.samen.end) return ' in-samen';
  const { vorige, volgende } = samenBuren();
  return (vorige && vorige.start === x.start) || (volgende && volgende.start === x.start) ? ' samen-buur' : ' samen-uit';
}
function samenKlik(x) {
  const { vorige, volgende } = samenBuren();
  if (vorige && x.start === vorige.start) S.samen.start = vorige.start;
  else if (volgende && x.start === volgende.start) S.samen.end = volgende.end;
  else return;   // only a neighbour can be added
  teken();
}
function samenPaneel() {
  const z = S.samen, { vorige, volgende } = samenBuren();
  const klant = klantSelect();
  const k = S.klanten.find((x) => x.id === z.klantId);
  if (k) klant.value = k.soort === 'klant' ? 'k:' + k.id : 's:' + k.soort;
  const neem = (x, pijl) => h('button', { class: 'knop', type: 'button', on: { click: () => samenKlik(x) } }, `${pijl} ${fmtClock(x.start)}–${fmtClock(x.end)} erbij`);
  return h('aside', { class: 'kaart paneel', role: 'dialog', 'aria-label': 'Samenvoegen' },
    h('div', { class: 'p-kop' },
      h('div', {}, h('div', { class: 'p-tijd' }, `${fmtClock(z.start)}–${fmtClock(z.end)}`), h('div', { class: 'gedempt' }, `Samenvoegen · ${fmtDur((z.end - z.start) / 1000)}`)),
      h('button', { class: 'knop terug-dag', type: 'button', title: 'Stoppen (Esc)', on: { click: () => { S.samen = null; teken(); } } }, 'Annuleren')),
    h('p', { class: 'gedempt' }, vorige || volgende ? 'Klik op een oplichtend blok ernaast om het erbij te nemen. Daarna lichten de volgende buren op.' : 'Er ligt niets meer naast.'),
    vorige || volgende ? h('div', { class: 'split-rij' }, vorige ? neem(vorige, '↑') : null, volgende ? neem(volgende, '↓') : null) : null,
    h('div', { class: 'groep' }, h('h3', {}, 'Klant'),
      h('div', { class: 'split-rij' }, klant, h('button', { class: 'knop primair', type: 'button', on: { click: guard(async () => {
        const kk = klantKeus(klant);
        const pw = [];
        for (const p of (S.data.pauzes || []).filter((p) => p.start < z.end && (p.open ? Date.now() : p.end) > z.start)) {
          pw.push(await call('pauzeWeg', { start: Math.max(p.start, z.start), end: Math.min(p.open ? Date.now() : p.end, z.end) }));
        }
        const r = await call('bereikSchrijven', { start: z.start, end: z.end, ...kk });
        S.samen = null; S.sel = null; S.pauze = null; await laad();
        meld(`${fmtClock(z.start)}–${fmtClock(z.end)} samengevoegd`, r.ongedaan, ...pw.map((x) => x && x.ongedaan));
      }) } }, 'Samenvoegen'))));
}
// Line icons for the panel header buttons (lucide shapes, drawn with currentColor)
const KOP_ICOON = {
  terug: ['M19 12H5', 'm12 19-7-7 7-7'],
  samen: ['m8 6 4-4 4 4', 'M12 2v10.3a4 4 0 0 1-1.172 2.872L4 22', 'm20 22-5-5'],
  prullenbak: ['M3 6h18', 'M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6', 'M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2', 'M10 11v6', 'M14 11v6'],
};
function icoon(naam) {
  const NS = 'http://www.w3.org/2000/svg', svg = document.createElementNS(NS, 'svg');
  for (const [k, v] of Object.entries({ viewBox: '0 0 24 24', width: '18', height: '18', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true' })) svg.setAttribute(k, v);
  for (const d of KOP_ICOON[naam]) { const pad = document.createElementNS(NS, 'path'); pad.setAttribute('d', d); svg.append(pad); }
  return svg;
}
const ikKnop = (naam, label, klik, extra = '') => h('button', { class: 'knop icoon kop-ik' + extra, type: 'button', title: label, 'aria-label': label, on: { click: klik } }, icoon(naam));
function sluit() {
  S.sel = null;
  teken();
}

function kiesPauze(p) { S.sel = null; S.afsluiten = false; S.multi.clear(); S.pauze = { start: p.start }; teken(); }
const klokNaar = (basis, hhmm) => { const [hh, mm] = String(hhmm).split(':').map(Number); const d = new Date(basis); d.setHours(hh, mm, 0, 0); return d.getTime(); };
function pauzePaneel(p) {
  const van = h('input', { type: 'time', class: 'veld smal', value: fmtClock(p.start), 'aria-label': 'Begin' });
  const tot = h('input', { type: 'time', class: 'veld smal', value: fmtClock(p.end), disabled: p.open, 'aria-label': 'Einde' });
  const klaar = async (r, ...meer) => { S.pauze = null; await laad(); if (r) meld(r.leerzin || 'Opgeslagen', r.ongedaan, ...meer.map((x) => x && x.ongedaan)); };
  const bewaar = guard(async () => klaar(await call('pauzeAanpassen', { oudStart: p.start, oudEnd: p.end, start: klokNaar(p.start, van.value), end: p.open ? Date.now() : klokNaar(p.start, tot.value) })));
  const klant = klantSelect();
  return h('aside', { class: 'kaart paneel', role: 'dialog', 'aria-label': 'Pauze' },
    h('div', { class: 'p-kop' },
      h('div', {}, h('div', { class: 'p-tijd' }, `${fmtClock(p.start)}–${p.open ? 'nu' : fmtClock(p.end)}`), h('div', { class: 'gedempt' }, `${p.open ? 'Pauze loopt' : 'Pauze'} · ${fmtDur((p.end - p.start) / 1000)}`)),
      h('div', { class: 'p-kop-rechts' }, kopActies(p.start, p.open ? Date.now() : p.end, null, true), terugNaarDag())),
    h('div', { class: 'groep' }, h('h3', {}, 'Tijden'),
      h('div', { class: 'split-rij' }, van, h('span', { class: 'gedempt' }, 'tot'), tot, h('button', { class: 'knop primair', type: 'button', on: { click: bewaar } }, 'Opslaan'))),
    h('div', { class: 'groep' }, h('h3', {}, 'Was eigenlijk werk'),
      h('div', { class: 'split-rij' }, klant, h('button', { class: 'knop', type: 'button', on: { click: guard(async () => {
        const k = klantKeus(klant);
        const r = await call('bereikSchrijven', { start: p.start, end: p.open ? Date.now() : p.end, ...k });
        const stop = p.open ? await call('pauzeStop', {}) : null;   // both undone together
        await klaar(r, stop);
      }) } }, 'Schrijven'))),
    h('div', { class: 'groep vast' },
      p.open ? h('button', { class: 'knop primair', type: 'button', on: { click: guard(async () => klaar(await call('pauzeStop', {}))) } }, 'Pauze beëindigen')
        : h('button', { class: 'knop', type: 'button', title: 'Loopt door tot je hem zelf beëindigt', on: { click: guard(async () => { const r = await call('pauzeStart', { vanaf: p.start }); klaar({ ...r, leerzin: 'Pauze loopt weer' }); }) } }, 'Open houden'),
      h('button', { class: 'knop', type: 'button', on: { click: guard(async () => klaar(await call('pauzeWeg', { start: p.start, end: p.open ? Date.now() : p.end }))) } }, 'Geen pauze (telt als werk)')));
}

function paneel(b) {
  const tijd = `${fmtClock(b.start)}–${fmtClock(b.end)}`;
  const plek = meerdereWerkplekken() && (b.werkplekken || []).length ? h('div', { class: 'groep' }, h('h3', {}, 'Werkplek'),
    h('ul', { class: 'wat-lijst' }, b.werkplekken.map((w) => h('li', {}, h('span', { class: 'plek' }, h('i', { style: { background: w.kleur }, 'aria-hidden': 'true' }), w.naam), h('span', { class: 'tijd' }, fmtDur(w.seconds)))))) : null;
  return h('aside', { class: 'kaart paneel' + (richting > 0 ? ' van-onder' : richting < 0 ? ' van-boven' : ''), role: 'dialog', 'aria-label': `Blok ${tijd} toewijzen` },
    blokNav(b),
    h('div', { class: 'p-kop' },
      h('div', {}, h('div', { class: 'p-tijd' }, tijd), h('div', { class: 'gedempt' }, fmtDur(b.seconds)))),
    h('div', { class: 'huidig' },
      blokKleur(b) ? stip(blokKleur(b)) : h('span', { class: 'stip streep-stip', 'aria-hidden': 'true' }),
      h('strong', {}, blokNaam(b)),
      h('span', { class: 'status-chip ' + b.status }, STATUS[b.status] || b.status)),
    b.reden && !b.kw ? h('p', { class: 'reden' }, `Waarom: ${b.reden}`) : null,
    b.kw ? h('p', { class: 'kw-noot gedempt' }, 'Factuurweergave: dit blok is afgerond op kwartieren, zoals het naar Gripp gaat. Schakel naar Exact om te wijzigen.') : null,
    (b.wat || []).length || (b.titels || []).length ? h('div', { class: 'groep wat-top' },
      h('h3', {}, 'Wat zat erin'),
      h('ul', { class: 'wat-lijst' }, b.wat.map((w) => h('li', {}, h('span', {}, appNaam(w.label)), h('span', { class: 'tijd' }, fmtDur(w.seconds))))),
      !b.kw && (b.titels || []).length ? h('ul', { class: 'titels' }, b.titels.map((t) => h('li', { title: t }, t))) : null) : null,
    b.kw ? plek : wijzigen(b, plek),
    b.kw ? null : h('p', { class: 'sneltoetsen' }, h('kbd', {}, '/'), ' zoeken · ', h('kbd', {}, '↑'), h('kbd', {}, '↓'), ' blok · ', h('kbd', {}, '1'), '–', h('kbd', {}, '9'), ' snel kiezen · ', h('kbd', {}, 'B'), ' bevestigen · ', h('kbd', {}, 'I'), ' intern · ', h('kbd', {}, 'P'), ' privé · ', h('kbd', {}, 'S'), ' splitsen · ', h('kbd', {}, 'Esc'), ' sluiten'));
}

/** Everything in the panel that changes the block (left out in the read-only factuurweergave). */
function wijzigen(b, plek) {
  const meer = h('details', { class: 'meer', open: S.meerOpen || S.splitOpen || S.nieuw },
    h('summary', {}, h('span', {}, 'Meer'), h('span', { class: 'meer-hint gedempt' }, ['Splitsen', 'deel weghalen', 'nieuwe klant', plek ? 'werkplek' : null, b.status === 'handmatig' ? 'weghalen' : null].filter(Boolean).join(' · '))),
    h('div', { class: 'meer-inhoud' },
      splitsen(b),
      deelWeghalen(b),
      nieuweKlant(b),
      b.status === 'handmatig' ? h('button', { class: 'knop tekst', type: 'button', title: 'Haal je eigen toewijzing weg; het blok volgt dan weer wat FocusTrack herkent', on: { click: guard(() => ongedaan(b)) } }, 'Toewijzing weghalen') : null,
      plek));
  meer.addEventListener('toggle', () => {
    // opened just now (not redrawn open): it sits at the bottom of a scrolling panel, so bring its content into view
    const nieuw = meer.open && !S.meerOpen;
    S.meerOpen = meer.open;
    const p = meer.closest('.paneel');
    if (nieuw && p) p.scrollTo({ top: p.scrollHeight, behavior: STIL() ? 'auto' : 'smooth' });
  });
  return [
    (b.status === 'auto' || b.status === 'voorstel') && b.klantId != null ? h('button', { class: 'knop primair', type: 'button', on: { click: guard(() => bevestigBlok(b)) } }, `Bevestigen: ${blokNaam(b)}`) : null,
    h('div', { class: 'groep kk-groep' }, h('h3', {}, b.status === 'onbekend' || b.status === 'voorstel' ? 'Welke klant?' : 'Andere klant'), klantKiezer(b, (keus) => wijsToe(b, keus))),
    meer];
}

let kkTeller = 0;
/**
 * The one klant picker (combobox): a search field, under it this block's suggestions, then the shortcuts 1-9 (same
 * numbers as the keys), Intern and Privé, then every other klant; typing filters all of it and offers a new klant.
 * ↑/↓ move the highlight, Enter picks it, Esc clears the search (twice: leaves the field so the shortcuts work again).
 */
function klantKiezer(b, kies) {
  const id = 'kk' + (++kkTeller);
  const invoer = h('input', { type: 'text', class: 'veld kk-zoek', placeholder: 'Zoek of kies een klant…', role: 'combobox', 'aria-expanded': 'true', 'aria-controls': id, 'aria-autocomplete': 'list', autocomplete: 'off', spellcheck: 'false', 'aria-label': 'Klant zoeken' });
  const lijst = h('ul', { class: 'kk-lijst', id, role: 'listbox', 'aria-label': 'Klanten' });
  const favNr = new Map(S.fav.map((k, i) => [k.id, i + 1]));
  const hoofd = (soort) => S.klanten.find((k) => k.soort === soort && k.naam === (soort === 'intern' ? 'Intern' : 'Privé')) || S.klanten.find((k) => k.soort === soort);
  const voorstel = (b.top3 || []).filter((t) => b.status === 'voorstel' || b.status === 'onbekend' || t.klantId !== b.klantId).slice(0, 3);
  let opties = [], actief = 0;
  const optie = (k, extra) => ({ sleutel: 'k' + k.id, naam: k.naam, kleur: k.kleur, keus: { klantId: k.id }, nr: favNr.get(k.id), huidig: b.klantId === k.id && b.status !== 'onbekend', ...extra });
  const bouw = () => {
    const tekst = invoer.value.trim(), q = tekst.toLowerCase();
    const gezien = new Set(), groepen = [];
    const voeg = (titel, items) => {
      const v = items.filter((o) => o && !gezien.has(o.sleutel) && (!q || o.naam.toLowerCase().includes(q)));
      v.forEach((o) => gezien.add(o.sleutel));
      if (v.length) groepen.push([titel, v]);
    };
    voeg('Voorstel voor dit blok', voorstel.map((t) => optie({ id: t.klantId, naam: t.naam, kleur: t.kleur }, { voorstel: true })));
    voeg('Snel kiezen', S.fav.map((k) => optie(k)));
    voeg('Niet factureerbaar', ['intern', 'prive'].map((s) => { const k = hoofd(s); return k && optie(k, { keus: { soort: s }, toets: s === 'intern' ? 'I' : 'P' }); }));
    voeg(q ? 'Klanten' : 'Alle klanten', S.klanten.filter((k) => k.actief && k.soort === 'klant').map((k) => optie(k)));
    if (tekst && !S.klanten.some((k) => k.naam.toLowerCase() === q)) groepen.push(['', [{ sleutel: 'nieuw', naam: `Nieuwe klant “${tekst}”`, keus: { nieuweKlant: tekst }, nieuw: true }]]);
    opties = groepen.flatMap(([, v]) => v);
    actief = Math.max(0, Math.min(actief, opties.length - 1));
    let i = 0;
    vervang(lijst, opties.length ? groepen.map(([titel, v]) => [
      titel ? h('li', { class: 'kk-kop', role: 'presentation' }, titel) : null,
      v.map((o) => {
        const n = i++;
        return h('li', { id: `${id}-${n}`, role: 'option', class: 'kk-optie' + (o.nieuw ? ' nieuw' : ''), 'aria-selected': String(n === actief),
          on: { mousemove: () => zet(n, false), mousedown: (e) => e.preventDefault(), click: guard(() => kies(o.keus)) } },
          o.nieuw ? h('span', { class: 'kk-plus', 'aria-hidden': 'true' }, '+') : stip(o.kleur),
          h('span', { class: 'kk-naam' }, o.naam),
          o.voorstel ? h('span', { class: 'kk-tag' }, 'voorstel') : null,
          o.huidig ? h('span', { class: 'kk-huidig', title: 'Huidige klant' }, '✓') : null,
          o.nr || o.toets ? h('kbd', { title: `Toets ${o.nr || o.toets}` }, String(o.nr || o.toets)) : null);
      })]) : h('li', { class: 'kk-leeg gedempt', role: 'presentation' }, 'Geen klant gevonden'));
    zet(actief, false);
  };
  // hover only moves the highlight (no redraw), so the list never jumps under the mouse
  const zet = (n, scroll) => {
    const oud = lijst.querySelector('[aria-selected="true"]');
    if (oud) oud.setAttribute('aria-selected', 'false');
    actief = n;
    const el = lijst.querySelector(`#${id}-${n}`);
    if (el) { el.setAttribute('aria-selected', 'true'); invoer.setAttribute('aria-activedescendant', el.id); if (scroll) el.scrollIntoView({ block: 'nearest' }); }
    else invoer.removeAttribute('aria-activedescendant');
  };
  invoer.addEventListener('input', () => { actief = 0; bouw(); lijst.scrollTop = 0; });
  invoer.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (opties.length) zet(Math.max(0, Math.min(opties.length - 1, actief + (e.key === 'ArrowDown' ? 1 : -1))), true); }
    else if (e.key === 'Enter') { e.preventDefault(); if (opties[actief]) guard(() => kies(opties[actief].keus))(); }
    else if (e.key === 'Escape') { e.preventDefault(); if (invoer.value) { invoer.value = ''; actief = 0; bouw(); } else invoer.blur(); }
  });
  bouw();
  return h('div', { class: 'kk' }, invoer, lijst);
}

function splitsen(b) {
  if (b.deel || b.kw || b.end - b.start < 2 * 60000) return null;
  if (!S.splitOpen) return h('button', { class: 'knop tekst', type: 'button', on: { click: () => { S.splitOpen = true; teken(); S.root.querySelector('.split-tijd')?.focus(); } } }, 'Blok splitsen…');
  const mid = Math.round((b.start + b.end) / 2 / 60000) * 60000;
  const veld = h('input', { type: 'time', class: 'veld smal split-tijd', value: fmtClock(mid), 'aria-label': 'Splitsen om' });
  const doe = () => {
    const [hh, mm] = veld.value.split(':').map(Number);
    const d = new Date(b.start); d.setHours(hh, mm, 0, 0);
    const at = d.getTime();
    if (!(at > b.start && at < b.end)) { toast(`Kies een tijd tussen ${fmtClock(b.start)} en ${fmtClock(b.end)}.`, { fout: true }); return; }
    S.splits.set(b.start, at);
    S.splitOpen = false;
    S.sel = b.start;
    teken();
    // only on screen until a part is assigned: undo just puts the block back together
    meld('Gesplitst. Wijs elk deel apart toe; pas dan wordt het opgeslagen.', () => { if (S.splits.get(b.start) === at) { S.splits.delete(b.start); teken(); } });
  };
  veld.addEventListener('keydown', (e) => { if (e.key === 'Enter') doe(); if (e.key === 'Escape') { S.splitOpen = false; teken(); } });
  return h('div', { class: 'groep split-groep' }, h('h3', {}, 'Splitsen om'),
    h('div', { class: 'split-rij' }, veld, h('button', { class: 'knop primair', type: 'button', on: { click: doe } }, 'Splitsen'), h('button', { class: 'knop', type: 'button', on: { click: () => { S.splitOpen = false; teken(); } } }, 'Annuleren')));
}

function nieuweKlant(b) {
  if (!S.nieuw) {
    return h('button', { class: 'knop tekst', type: 'button', on: { click: () => { S.nieuw = true; teken(); S.root.querySelector('.nieuw-veld')?.focus(); } } }, 'Nieuwe klant…');
  }
  const veld = h('input', { type: 'text', class: 'veld nieuw-veld', placeholder: 'Naam van de klant', 'aria-label': 'Naam nieuwe klant', maxlength: '80' });
  const maak = guard(() => (veld.value.trim() ? wijsToe(b, { nieuweKlant: veld.value.trim() }) : toast('Vul een naam in.', { fout: true })));
  veld.addEventListener('keydown', (e) => { if (e.key === 'Enter') maak(); if (e.key === 'Escape') { S.nieuw = false; teken(); } });
  return h('div', { class: 'groep nieuw' }, veld, h('div', { class: 'split-rij' }, h('button', { class: 'knop primair', type: 'button', on: { click: maak } }, 'Maak en wijs toe'),
    h('button', { class: 'knop', type: 'button', on: { click: () => { S.nieuw = false; teken(); } } }, 'Annuleren')));
}

/** Wijs toe, toon de leerzin met 'Ongedaan' en spring door naar het volgende onbekende blok. */
async function wijsToe(b, extra) {
  if (b.kw) return;
  const r = await call('toewijzen', { start: b.start, end: b.end, ...extra });
  const mijn = ++generatie;   // a refresh that started before this must not paint the old day over it
  if (extra.nieuweKlant) { S.klanten = (await call('klantenLijst', {})).klanten; S.nieuw = false; }
  const vanOnbekend = b.status === 'onbekend';
  const dag = await call('dag', { date: S.date });
  if (mijn !== generatie) return;
  S.data = dag;
  S.splits = new Map();
  const volgende = vanOnbekend ? S.data.blokken.find((x) => x.status === 'onbekend' && x.start > b.start) || S.data.blokken.find((x) => x.status === 'onbekend') : null;
  S.sel = volgende ? volgende.start : null;
  teken();
  if (volgende) naarBlok();
  meld(r.leerzin, r.ongedaan);
}

/** "Toewijzing weghalen": the block follows what FocusTrack recognises again (undoable like everything else). */
async function ongedaan(b) {
  const r = await call('ongedaanToewijzing', { start: b.start, end: b.end });
  S.sel = null;
  await laad();
  meld('Toewijzing weggehaald', r && r.ongedaan);
}
