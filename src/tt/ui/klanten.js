// Scherm Klanten: lijst, geleerde regels, nieuwe klanten gevonden.
import { call } from './api.js';
import { h, toast, guard, stip, vervang } from './dom.js';
import { fmtDur } from './lib.js';

const open = new Set(); // uitgeklapte klant-ids
const S = { root: null, nieuw: false, k: null, s: null };
const SOORT = { intern: 'Intern', prive: 'Privé' };

export async function render(root) {
  S.root = root;
  S.nieuw = false;
  await laad();
}

export async function ververs() {
  if (!S.nieuw && !open.size) await laad();
}

async function laad() {
  const [k, s] = await Promise.all([call('klanten', {}), call('suggesties', {})]);
  S.k = k; S.s = s;
  teken();
}

function teken() {
  const k = S.k, s = S.s;
  if (!k || !s) return;
  const y = window.scrollY;
  const actief = k.klanten.filter((x) => x.actief);
  const archief = k.klanten.filter((x) => !x.actief);
  vervang(S.root, 
    kop(),
    s.items.length ? suggesties(s.items) : null,
    h('section', { class: 'kaart lijst-kaart', 'aria-label': 'Klanten' },
      actief.length ? h('ul', { class: 'klanten' }, actief.map(klant)) : h('p', { class: 'gedempt pad' }, 'Nog geen klanten. Ze verschijnen vanzelf, of maak er zelf een.')),
    archief.length ? h('section', { class: 'kaart lijst-kaart', 'aria-label': 'Gearchiveerd' }, h('h2', { class: 'sectie-kop' }, 'Gearchiveerd'),
      h('ul', { class: 'klanten' }, archief.map((x) => h('li', { class: 'klant gedempt' }, h('div', { class: 'k-kop vast' },
        stip(x.kleur), h('span', { class: 'k-naam' }, x.naam),
        h('button', { class: 'knop klein', type: 'button', on: { click: guard(() => wijzig({ id: x.id, actief: true })) } }, 'Terugzetten')))))) : null);
  window.scrollTo(0, y);
}

/** Toast with "Ongedaan" for a change the engine can put back exactly (token from the call). */
function meld(tekst, token) {
  toast(tekst, token ? { actie: { label: 'Ongedaan', fn: guard(async () => { await call('ongedaan', { token }); await laad(); toast('Ongedaan gemaakt'); }) } } : {});
}
const wijzig = async (w) => {
  const r = await call('klantWijzig', w);
  await laad();
  meld(w.naam != null ? `Hernoemd naar ${r.naam}` : w.actief === false ? `${r.naam} gearchiveerd` : w.actief ? `${r.naam} teruggezet` : 'Opgeslagen', r.ongedaan);
};

function kop() {
  const veld = h('input', { type: 'text', class: 'veld', placeholder: 'Naam van de klant', 'aria-label': 'Naam nieuwe klant', maxlength: '80' });
  const maak = guard(async () => {
    if (!veld.value.trim()) return toast('Vul een naam in.', { fout: true });
    await call('klantMaken', { naam: veld.value.trim() });
    S.nieuw = false;
    await laad();
  });
  veld.addEventListener('keydown', (e) => { if (e.key === 'Enter') maak(); });
  return h('div', { class: 'kop' }, h('h1', {}, 'Klanten'),
    S.nieuw ? h('div', { class: 'inline-form' }, veld, h('button', { class: 'knop primair', type: 'button', on: { click: maak } }, 'Toevoegen'),
      h('button', { class: 'knop', type: 'button', on: { click: () => { S.nieuw = false; laad(); } } }, 'Annuleer'))
      : h('button', { class: 'knop primair', type: 'button', on: { click: () => { S.nieuw = true; laad().then(() => S.root.querySelector('.veld')?.focus()); } } }, 'Nieuwe klant'));
}

// ---- nieuwe klanten gevonden ----
function suggesties(items) {
  return h('section', { class: 'kaart suggesties', 'aria-label': 'Nieuwe klanten gevonden' },
    h('h2', { class: 'sectie-kop' }, 'Nieuwe klanten gevonden'),
    h('p', { class: 'gedempt' }, 'Deze namen kwamen steeds terug in je werk.'),
    h('ul', { class: 'sug-lijst' }, items.map(suggestie)));
}

function suggestie(s) {
  const naam = h('input', { type: 'text', class: 'veld', value: s.term.charAt(0).toUpperCase() + s.term.slice(1), 'aria-label': `Klantnaam voor ${s.term}`, maxlength: '80' });
  const maak = guard(async () => { await call('suggestieMaakKlant', { term: s.term, naam: naam.value.trim() || s.term }); await laad(); });
  return h('li', { class: 'sug' },
    h('div', { class: 'sug-info' },
      h('strong', {}, s.term), h('span', { class: 'gedempt' }, ` · ${s.dagen} ${s.dagen === 1 ? 'dag' : 'dagen'} · ${s.minuten} min`),
      h('ul', { class: 'titels' }, s.voorbeelden.slice(0, 3).map((v) => h('li', {}, v)))),
    h('div', { class: 'sug-acties' }, naam,
      h('button', { class: 'knop primair', type: 'button', on: { click: maak } }, 'Maak klant'),
      h('button', { class: 'knop', type: 'button', on: { click: guard(async () => { await call('suggestieNegeer', { term: s.term }); await laad(); }) } }, 'Negeer')));
}

// ---- klantenlijst ----
function klant(k) {
  const uit = open.has(k.id);
  const toggle = () => { if (open.has(k.id)) open.delete(k.id); else open.add(k.id); teken(); };
  return h('li', { class: 'klant' + (uit ? ' open' : '') },
    h('button', { class: 'k-kop', type: 'button', 'aria-expanded': String(uit), 'aria-controls': `klant-${k.id}`, on: { click: toggle } },
      stip(k.kleur), h('span', { class: 'k-naam' }, k.naam),
      SOORT[k.soort] ? h('span', { class: 'badge' }, SOORT[k.soort]) : null,
      h('span', { class: 'tijd' }, `${fmtDur(k.secondsMaand)} deze maand`),
      h('span', { class: 'chevron', 'aria-hidden': 'true' }, '▾')),
    uit ? details(k) : null);
}

function details(k) {
  return h('div', { class: 'k-details', id: `klant-${k.id}` },
    h('h3', {}, 'Wat ik herken'),
    k.regels.length ? h('ul', { class: 'regels' }, k.regels.map(regel))
      : h('p', { class: 'gedempt' }, 'Nog niets geleerd. Wijs een blok toe en dit vult zich vanzelf.'),
    k.soort === 'klant' ? beheer(k) : null);
}

function regel(r) {
  const zet = (actief) => guard(async () => { const x = await call('regelAan', { id: r.id, actief }); await laad(); if (!actief) meld(`Vergeten: ${r.zin}`, x && x.ongedaan); });
  return h('li', { class: 'regel' + (r.actief ? '' : ' uit') },
    h('span', { class: 'zin' }, r.zin),
    r.bron === 'handmatig' ? h('span', { class: 'badge' }, 'door jou') : null,
    r.actief ? h('button', { class: 'knop icoon klein', type: 'button', 'aria-label': `Vergeet: ${r.zin}`, on: { click: zet(false) } }, '✕')
      : h('button', { class: 'knop klein', type: 'button', on: { click: zet(true) } }, 'Herstel'));
}

function beheer(k) {
  const naam = h('input', { type: 'text', class: 'veld', value: k.naam, 'aria-label': `Naam van ${k.naam}`, maxlength: '80' });
  const opslaan = guard(async () => {
    if (!naam.value.trim()) return toast('Vul een naam in.', { fout: true });
    if (naam.value.trim() !== k.naam) await wijzig({ id: k.id, naam: naam.value.trim() });
  });
  naam.addEventListener('keydown', (e) => { if (e.key === 'Enter') opslaan(); });
  return h('div', { class: 'beheer' }, naam,
    h('button', { class: 'knop', type: 'button', on: { click: opslaan } }, 'Hernoemen'),
    h('button', { class: 'knop gevaar', type: 'button', on: { click: guard(() => wijzig({ id: k.id, actief: false })) } }, 'Archiveren'));
}
