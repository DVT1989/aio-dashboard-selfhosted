// Start: thema, engine/mock, router en statusregel.
import { initApi, call } from './api.js';
import { h, toast, vervang } from './dom.js';
import { dateStr } from './lib.js';
import * as vandaag from './vandaag.js';
import * as week from './week.js';
import * as klanten from './klanten.js';
import * as instellingen from './instellingen.js';

const VIEWS = { vandaag, week, klanten, instellingen };
const main = document.getElementById('main');
// content that scrolls up under the header gets blurrier and fades out behind it
(function vervaag() {
  const kop = document.querySelector('.balk');
  if (!kop) return;
  const z = h('div', { class: 'vervaag', 'aria-hidden': 'true' }, h('i', { class: 'v1' }), h('i', { class: 'v2' }), h('i', { class: 'v3' }), h('i', { class: 'v4' }));
  document.body.append(z);
  // only the timeline fades: the zone is clipped to the timeline card and only where that card has scrolled under the header
  let raf = 0;
  const zet = () => {
    raf = 0;
    const onder = Math.round(kop.getBoundingClientRect().bottom);
    document.documentElement.style.setProperty('--kop-onder', onder + 'px');
    const k = document.querySelector('.tijdlijn-kaart');
    const r = k && k.getBoundingClientRect();
    const hoog = onder + 48;
    if (!r || r.top >= hoog || r.bottom <= 0) { z.style.visibility = 'hidden'; return; }
    z.style.visibility = '';
    z.style.clipPath = `inset(${Math.max(0, Math.round(r.top))}px ${Math.max(0, Math.round(innerWidth - r.right))}px 0px ${Math.max(0, Math.round(r.left))}px)`;
  };
  const later = () => { if (!raf) raf = requestAnimationFrame(zet); };
  zet(); new ResizeObserver(later).observe(kop); new ResizeObserver(later).observe(main);
  addEventListener('resize', later); addEventListener('scroll', later, { passive: true });
  new MutationObserver(later).observe(main, { childList: true });
})();
let opruimen = null;
let teller = 0; // beschermt tegen verlopen renders

function zetThema() {
  const t = new URLSearchParams(location.search).get('theme');
  document.documentElement.dataset.theme = t === 'light' ? 'light' : 'dark';
}

/** '#/vandaag/2026-10-30' -> { naam, date } */
function route() {
  const [naam, datum] = location.hash.replace(/^#\/?/, '').split('/');
  const view = VIEWS[naam] ? naam : 'vandaag';
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(datum || '');
  return { naam: view, date: ok ? datum : dateStr(new Date()) };
}

async function toon() {
  const mijn = ++teller;
  if (opruimen) { opruimen(); opruimen = null; }
  const { naam, date } = route();
  for (const a of document.querySelectorAll('[data-tab]')) {
    if (a.dataset.tab === naam) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
  const pagina = h('div', { class: 'pagina' });
  const laadt = setTimeout(() => main.classList.add('laadt'), 400);
  try {
    const ruim = await Promise.race([VIEWS[naam].render(pagina, { date }), new Promise((_, nee) => setTimeout(() => nee(new Error('Het laden duurt te lang. Probeer het opnieuw.')), 20000))]);
    if (mijn === teller) {
      vervang(main, pagina); opruimen = ruim || null;
      // soft page change: days slide sideways in the direction you go, other views rise in
      const dir = window.__ftRichting || 0; window.__ftRichting = 0;
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches) pagina.animate([{ opacity: 0, transform: dir ? `translateX(${dir * 18}px)` : 'translateY(6px)' }, { opacity: 1, transform: 'none' }], { duration: 240, easing: 'cubic-bezier(.23,1,.32,1)' });
    } else if (ruim) ruim();
  } catch (e) {
    if (mijn !== teller) return;
    if (!e?.gemeld) toast(e?.message || 'Er ging iets mis.', { fout: true });
    vervang(main, h('div', { class: 'kaart leeg' },
      h('h2', {}, 'Dit scherm kon niet laden'),
      h('p', {}, e?.message || 'Probeer het opnieuw.'),
      h('button', { class: 'knop primair', type: 'button', on: { click: toon } }, 'Opnieuw proberen')));
  } finally {
    clearTimeout(laadt);
    if (mijn === teller) main.classList.remove('laadt');
  }
}

async function ververs(nu) {
  if ((!nu && document.visibilityState !== 'visible') || main.classList.contains('laadt')) return;
  const actief = document.activeElement;
  if (actief && main.contains(actief) && /^(INPUT|TEXTAREA|SELECT)$/.test(actief.tagName)) return;
  const v = VIEWS[route().naam];
  if (v.ververs) await v.ververs().catch(() => {});
  ververStatus();
}

/** Statusregel: 'Registreert · nu: Contoso BV (Outlook)' of 'Gepauzeerd'. */
async function ververStatus() {
  const el = document.getElementById('status');
  try {
    const s = await call('status', {});
    const tekst = s.web ? `Online · bijgewerkt ${new Date().toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}` : s.pauzeOpen ? 'Pauze' : s.buitenWerktijd ? 'Buiten werktijd' : !s.registreert ? 'Gepauzeerd'
      : s.huidig ? `Registreert · nu: ${s.huidig.klantNaam || 'onbekend'} (${s.huidig.wat})` : 'Registreert';
    vervang(el, h('span', { class: 'puls' + (s.registreert || s.web ? ' aan' : ''), 'aria-hidden': 'true' }), tekst);
  } catch {
    el.textContent = 'Status onbekend';
  }
}

zetThema();
await initApi();
window.addEventListener('hashchange', toon);
document.addEventListener('tt:status', ververStatus);
setInterval(ververs, 20000);
document.addEventListener('tt:ververs', () => ververs(true));
window.addEventListener('focus', () => ververs());
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') ververs(); });
ververStatus();
toon();
