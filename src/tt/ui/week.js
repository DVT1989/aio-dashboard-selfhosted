// Scherm Week: tabel klant x dag.
import { call } from './api.js';
import { h, stip, vervang, guard, toast } from './dom.js';
import { fmtDur, dateStr, addDays, weekNummer, datumKort, dagKort } from './lib.js';

const gaNaar = (d) => { location.hash = `#/vandaag/${d}`; };
const naarWeek = (d) => { location.hash = `#/week/${d}`; };

// voorbeeld: the Gripp export rows on screen before the download (null = closed)
const W = { root: null, date: '', w: null, voorbeeld: null };

export async function render(root, { date }) {
  // a fresh view starts without the preview (ververs leaves an open preview alone, so it never gets here with one)
  Object.assign(W, { root, date, voorbeeld: null });
  W.w = await call('week', { date });
  teken();
}
function teken() {
  const w = W.w, nu = dateStr(new Date());
  const y = window.scrollY;
  vervang(W.root, kop(w, nu), W.voorbeeld ? voorbeeld(w) : null, tabel(w, nu));
  window.scrollTo(0, y);
}

export async function ververs() { if (W.root && !W.voorbeeld) await render(W.root, { date: W.date }); }

function kop(w, nu) {
  const label = `Week ${weekNummer(w.start)} · ${datumKort(w.start)} – ${datumKort(addDays(w.start, 6))}`;
  return h('div', { class: 'kop' },
    h('div', { class: 'datum-nav' },
      h('button', { class: 'knop icoon', type: 'button', 'aria-label': 'Vorige week', on: { click: () => naarWeek(addDays(w.start, -7)) } }, '◀'),
      h('h1', {}, label),
      h('button', { class: 'knop icoon', type: 'button', 'aria-label': 'Volgende week', on: { click: () => naarWeek(addDays(w.start, 7)) } }, '▶'),
      w.dagen.includes(nu) ? null : h('button', { class: 'knop', type: 'button', on: { click: () => naarWeek(nu) } }, 'Deze week')),
    h('div', { class: 'kop-rechts' },
      h('button', { class: 'knop' + (W.voorbeeld ? ' actief' : ''), type: 'button', 'aria-expanded': String(!!W.voorbeeld), title: 'Bekijk de uren per dag en klant, afgerond op kwartieren, en download ze als CSV voor Gripp', on: { click: guard(() => toonVoorbeeld(w.start)) } }, 'Export voor Gripp'),
      h('div', { class: 'totaal klein-totaal' }, h('span', { class: 'groot-getal' }, fmtDur(w.totaal)), h('span', { class: 'totaal-label' }, 'deze week'))));
}

async function toonVoorbeeld(start) {
  if (W.voorbeeld) { W.voorbeeld = null; teken(); return; }
  const { rijen } = await call('exportGripp', { date: start, alleenBevestigd: true });
  W.voorbeeld = rijen;
  teken();
}

/** Exactly the rows the CSV gets (the engine rounds per klant per day with the same rule as the factuurweergave). */
function voorbeeld(w) {
  const rijen = W.voorbeeld;
  const open = w.dagen.filter((d, i) => !(w.bevestigd || [])[i] && w.totalenPerDag[i] > 0);
  const perDag = w.dagen.map((d) => [d, rijen.filter((r) => r.datum === d)]).filter(([, l]) => l.length);
  const uren = (u) => fmtDur(u * 3600);
  const totaal = rijen.reduce((n, r) => n + r.uren, 0);
  const sluit = () => { W.voorbeeld = null; teken(); };
  return h('section', { class: 'kaart export-kaart', 'aria-label': 'Voorbeeld export voor Gripp' },
    h('div', { class: 'export-kop' },
      h('div', {}, h('h2', {}, 'Export voor Gripp'),
        h('p', { class: 'gedempt' }, 'Per dag en klant afgerond op kwartieren (meer dan 2 minuten over een kwartier telt als een heel kwartier), precies zoals de factuurweergave. Alleen bevestigde dagen; privé en onbekende tijd gaan niet mee.')),
      h('div', { class: 'export-acties' },
        rijen.length ? h('button', { class: 'knop primair', type: 'button', on: { click: () => download(w.start, rijen) } }, 'Download CSV') : null,
        h('button', { class: 'knop', type: 'button', on: { click: sluit } }, 'Sluiten'))),
    open.length ? h('p', { class: 'export-let' }, `Niet bevestigd, dus niet in de export: ${open.map((d) => `${dagKort(d)} ${datumKort(d)}`).join(', ')}. `,
      h('button', { class: 'knop tekst', type: 'button', on: { click: () => gaNaar(open[0]) } }, 'Dag afsluiten →')) : null,
    rijen.length ? h('div', { class: 'scroll' }, h('table', { class: 'export' },
      h('thead', {}, h('tr', {}, ['Datum', 'Klant', 'Van', 'Tot', 'Kwartieren', 'Uren', 'Omschrijving'].map((t, i) => h('th', { scope: 'col', class: i >= 2 && i <= 5 ? 'num' : '' }, t)))),
      perDag.map(([d, l]) => h('tbody', {}, l.map((r, i) => h('tr', {},
        h('td', { class: 'datum' }, i ? '' : `${dagKort(d)} ${datumKort(d)}`),
        h('td', { class: 'klant' }, r.klant), h('td', { class: 'num' }, r.start), h('td', { class: 'num' }, r.eind),
        h('td', { class: 'num' }, String(r.kwartieren)), h('td', { class: 'num' }, uren(r.uren)),
        h('td', { class: 'oms gedempt', title: r.omschrijving }, r.omschrijving))),
        h('tr', { class: 'subtotaal' }, h('td', {}), h('td', { class: 'gedempt' }, 'Dag'), h('td', {}), h('td', {}), h('td', { class: 'num' }, String(l.reduce((n, r) => n + r.kwartieren, 0))), h('td', { class: 'num' }, uren(l.reduce((n, r) => n + r.uren, 0))), h('td', {})))),
      h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, 'Totaal'), h('td', {}), h('td', {}), h('td', {}), h('td', { class: 'num' }, String(rijen.reduce((n, r) => n + r.kwartieren, 0))), h('td', { class: 'num' }, uren(totaal)), h('td', {})))))
      : h('p', { class: 'gedempt export-leeg' }, 'Nog geen bevestigde dagen in deze week. Sluit een dag af met “Dag bevestigen”.'));
}

function download(start, rijen) {
  const cel = (v) => { const t = String(v); return /[;"\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };
  const kop = ['Datum', 'Klant', 'Starttijd', 'Eindtijd', 'Kwartieren', 'Uren', 'Omschrijving'];
  const tekst = [kop, ...rijen.map((r) => [r.datum, r.klant, r.start, r.eind, r.kwartieren, String(r.uren).replace('.', ','), r.omschrijving])].map((x) => x.map(cel).join(';')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob(['﻿' + tekst], { type: 'text/csv;charset=utf-8' }));
  a.download = `focustrack-gripp-${start}.csv`;
  document.body.append(a); a.click(); a.remove();
  toast(`${rijen.length} regels geëxporteerd`);
}

/** Onbekend bovenaan (alleen als > 0), daarna klanten, dan Intern/Privé. */
function sorteer(rijen) {
  const rang = (r) => (r.klantId == null ? 0 : r.soort === 'klant' ? 1 : 2);
  return rijen.filter((r) => r.klantId != null || r.totaal > 0).sort((a, b) => rang(a) - rang(b) || b.totaal - a.totaal || a.naam.localeCompare(b.naam));
}

function tabel(w, nu) {
  const rijen = sorteer(w.rijen);
  const maxCel = Math.max(1, ...rijen.flatMap((r) => r.perDag));
  // per day: confirmed (check) or still open (ring), only for days with time
  const dagKop = (d, i) => {
    const ok = !!(w.bevestigd || [])[i], tijd = w.totalenPerDag[i] > 0;
    return h('th', { scope: 'col', class: d === nu ? 'vandaag' : '' },
      h('button', { class: 'dag-knop', type: 'button', 'aria-label': `Open ${datumKort(d)}${tijd ? (ok ? ', bevestigd' : ', nog niet bevestigd') : ''}`, title: tijd ? (ok ? 'Dag bevestigd' : 'Nog niet bevestigd: telt niet mee in de export') : '', on: { click: () => gaNaar(d) } },
        h('span', { class: 'dn' }, dagKort(d), tijd ? h('span', { class: 'dag-status' + (ok ? ' ok' : ''), 'aria-hidden': 'true' }, ok ? '✓' : '') : null),
        h('span', { class: 'dd' }, datumKort(d))));
  };
  return h('section', { class: 'kaart week-kaart' }, h('div', { class: 'scroll' },
    h('table', { class: 'week' },
      h('thead', {}, h('tr', {}, h('th', { scope: 'col' }, 'Klant'), w.dagen.map(dagKop), h('th', { scope: 'col', class: 'tot' }, 'Totaal'))),
      h('tbody', {}, rijen.map((r) => rij(r, w, nu, maxCel))),
      h('tfoot', {}, h('tr', {}, h('th', { scope: 'row' }, 'Totaal'),
        w.totalenPerDag.map((s, i) => h('td', { class: w.dagen[i] === nu ? 'vandaag' : '' }, s ? fmtDur(s) : '–')),
        h('td', { class: 'tot' }, fmtDur(w.totaal)))))));
}

function rij(r, w, nu, maxCel) {
  const onbekend = r.klantId == null;
  const gedempt = r.soort === 'intern' || r.soort === 'prive';
  return h('tr', { class: (onbekend ? 'onbekend ' : '') + (gedempt ? 'gedempt ' : '') + (!r.totaal ? 'nul' : '') },
    h('th', { scope: 'row' }, h('span', { class: 'rij-naam' }, onbekend ? h('span', { class: 'stip streep-stip', 'aria-hidden': 'true' }) : stip(r.kleur), h('span', { class: 'naam-tekst' }, r.naam))),
    r.perDag.map((s, i) => h('td', { class: w.dagen[i] === nu ? 'vandaag' : '' }, s
      ? h('button', { class: 'cel', type: 'button', 'aria-label': `${r.naam}, ${datumKort(w.dagen[i])}: ${fmtDur(s)}`, style: { '--k': r.kleur, '--p': Math.round((s / maxCel) * 38) }, on: { click: () => gaNaar(w.dagen[i]) } }, fmtDur(s))
      : h('span', { class: 'leeg-cel' }, '–'))),
    h('td', { class: 'tot' }, r.totaal ? fmtDur(r.totaal) : '–'));
}
