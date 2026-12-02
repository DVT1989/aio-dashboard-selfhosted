'use strict';
// Undo for every action (C), the factuurweergave matching the Gripp export (D), and hand-written time that moves to
// another klant instead of vanishing (E).
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('node:url');
const db = require('../src/tt/db');
const api = require('../src/tt/api');
const werktijd = require('../src/tt/werktijd');

const MIN = 60000;
const DATE = '2026-10-29';
const T0 = new Date(2026, 9, 29, 9, 0, 0).getTime();
const lib = () => import(pathToFileURL(path.join(__dirname, '..', 'src', 'tt', 'ui', 'lib.js')).href);
function fresh() { db.open(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tt-undo-')), 't.db')); api.state.model = null; }
const addSpan = (a, b, ctx) => db.run('INSERT INTO span (start_ms, end_ms, source, exe, title, host, service, hint) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  T0 + a * MIN, T0 + b * MIN, 'win', ctx.exe || 'chrome.exe', ctx.title || '', ctx.host || '', ctx.service || '', ctx.hint || '');
// the token travels as JSON (website, toast in the UI)
const undo = (r) => { assert.ok(r && r.ongedaan, 'the call returns an undo token'); api.call('ongedaan', { token: JSON.parse(JSON.stringify(r.ongedaan)) }); };

/** Everything an action can change, without ids and clocks (an undo writes rows back as new rows). */
function staat() {
  const dag = api.call('dag', { date: DATE });
  return {
    blokken: dag.blokken.map((b) => [b.start, b.end, b.klantId, b.status, b.seconds]),
    pauzes: dag.pauzes.map((p) => [p.start, p.end, p.open]),
    bevestigd: dag.bevestigd, dag: dag.dag,
    overrides: db.all('SELECT start_ms, end_ms, klant_id, bron FROM override ORDER BY start_ms, end_ms, bron, klant_id'),
    rules: db.all('SELECT feature, klant_id, gewicht, actief FROM rule ORDER BY feature, klant_id'),
    klanten: db.all('SELECT id, naam, kleur, actief FROM klant ORDER BY id'),
    pauzeOpen: Number(db.getSettings().pauzeOpen || 0),
    learned: db.getSettings()['confirmLearned:' + DATE] || null,
  };
}
/** Runs an action, checks it changed something, undoes it and checks everything is exactly as before. */
function heenEnTerug(naam, doe) {
  const voor = staat();
  const r = doe();
  assert.notDeepEqual(staat(), voor, `${naam} changes something`);
  undo(r);
  assert.deepEqual(staat(), voor, `${naam} is undone exactly`);
}

function dagMetWerk() {
  fresh();
  addSpan(0, 30, { title: 'Devices - Acme BV', host: 'portal.acme.nl', service: 'RMM' });
  addSpan(30, 50, { exe: 'excel.exe', title: 'Begroting' });
  addSpan(70, 110, { title: 'Tickets - Globex', host: 'portal.globex.nl', service: 'RMM' });
  db.run("INSERT INTO afk (start_ms, end_ms, reden) VALUES (?, ?, 'inactief')", T0 + 120 * MIN, T0 + 150 * MIN);
  addSpan(150, 180, { title: 'Tickets - Globex', host: 'portal.globex.nl', service: 'RMM' });
  return { a: api.call('klantMaken', { naam: 'Acme BV' }), g: api.call('klantMaken', { naam: 'Globex' }) };
}

test('C: every block action can be undone exactly (assign, drag edge, write time, merge, confirm block, remove assignment)', () => {
  const { a, g } = dagMetWerk();
  const blok = () => api.call('dag', { date: DATE }).blokken;
  heenEnTerug('toewijzen', () => api.call('toewijzen', { start: blok()[0].start, end: blok()[0].end, klantId: a.id }));
  heenEnTerug('toewijzen (new rule learned)', () => api.call('toewijzen', { start: blok()[1].start, end: blok()[1].end, soort: 'intern' }));
  heenEnTerug('bereikSchrijven (drag an edge)', () => api.call('bereikSchrijven', { start: T0 + 50 * MIN, end: T0 + 70 * MIN, klantId: g.id }));
  heenEnTerug('tijdSchrijven', () => api.call('tijdSchrijven', { date: DATE, van: '15:00', tot: '15:45', klantId: a.id }));
  heenEnTerug('samenvoegen', () => api.call('samenvoegen', { blokken: blok().slice(0, 3).map((b) => ({ start: b.start, end: b.end })), klantId: g.id }));
  api.call('toewijzen', { start: blok()[0].start, end: blok()[0].end, klantId: a.id });
  const herkend = blok().find((b) => b.status === 'auto' || b.status === 'voorstel');
  assert.ok(herkend, 'something is recognised after learning');
  heenEnTerug('bevestigBlok', () => api.call('bevestigBlok', { start: herkend.start, end: herkend.end, klantId: herkend.klantId }));
  const hand = blok().find((b) => b.status === 'handmatig');
  heenEnTerug('ongedaanToewijzing (Toewijzing weghalen)', () => api.call('ongedaanToewijzing', { start: hand.start, end: hand.end }));
  // an undo of an assignment over earlier work brings that earlier assignment back, also after another undo
  const r1 = api.call('toewijzen', { start: T0, end: T0 + 50 * MIN, klantId: g.id });
  const r2 = api.call('toewijzen', { start: T0 + 10 * MIN, end: T0 + 20 * MIN, soort: 'prive' });
  undo(r2); undo(r1);
  assert.equal(blok()[0].klantId, a.id, 'the first assignment to Acme is back');
});

test('C: confirming the day is undone exactly, also a second confirmation on an already confirmed day', () => {
  const { a } = dagMetWerk();
  const d = api.call('dag', { date: DATE });
  api.call('toewijzen', { start: d.blokken[0].start, end: d.blokken[0].end, klantId: a.id });
  heenEnTerug('bevestigDag', () => api.call('bevestigDag', { date: DATE }));
  api.call('bevestigDag', { date: DATE });
  // new work comes in after the day was confirmed, and it gets confirmed again
  addSpan(200, 230, { title: 'Devices - Acme BV', host: 'portal.acme.nl', service: 'RMM' });
  heenEnTerug('bevestigDag again', () => api.call('bevestigDag', { date: DATE }));
  assert.equal(api.call('dag', { date: DATE }).bevestigd, true, 'still confirmed: the first confirmation stays');
  // the manual "Ongedaan maken" still frees everything both confirmations wrote
  api.call('bevestigDag', { date: DATE });
  api.call('bevestigingOngedaan', { date: DATE });
  const na = api.call('dag', { date: DATE });
  assert.equal(na.bevestigd, false);
  assert.ok(na.blokken.every((b) => b.status !== 'bevestigd'));
});

test('C: pause actions (edit, remove, start, stop) are undone exactly', () => {
  dagMetWerk();
  heenEnTerug('pauzeAanpassen', () => api.call('pauzeAanpassen', { oudStart: T0 + 120 * MIN, oudEnd: T0 + 150 * MIN, start: T0 + 125 * MIN, end: T0 + 140 * MIN }));
  heenEnTerug('pauzeWeg', () => api.call('pauzeWeg', { start: T0 + 120 * MIN, end: T0 + 150 * MIN }));
  // a pause row of our own that is edited twice in a row: undo one step at a time
  const p1 = api.call('pauzeAanpassen', { oudStart: T0 + 120 * MIN, oudEnd: T0 + 150 * MIN, start: T0 + 115 * MIN, end: T0 + 150 * MIN });
  const tussen = staat();
  heenEnTerug('pauzeAanpassen on an edited pause', () => api.call('pauzeAanpassen', { oudStart: T0 + 115 * MIN, oudEnd: T0 + 150 * MIN, start: T0 + 118 * MIN, end: T0 + 145 * MIN }));
  assert.deepEqual(staat(), tussen);
  undo(p1);
  assert.deepEqual(api.call('dag', { date: DATE }).pauzes.map((p) => [p.start, p.end]), [[T0 + 120 * MIN, T0 + 150 * MIN]]);
  heenEnTerug('pauzeStart', () => api.call('pauzeStart', { vanaf: T0 + 60 * MIN }));
  api.call('pauzeStart', { vanaf: T0 + 60 * MIN });
  heenEnTerug('pauzeStop', () => api.call('pauzeStop', {}));
  assert.equal(Number(db.getSettings().pauzeOpen), T0 + 60 * MIN, 'the pause runs again after undoing the stop');
});

test('C: day note, whole day at a klant, klant rename/archive and forgetting a rule are undone exactly', () => {
  const { a, g } = dagMetWerk();
  heenEnTerug('dagOpslaan note (no row yet)', () => api.call('dagOpslaan', { date: DATE, notitie: 'Storing bij Acme' }));
  api.call('dagOpslaan', { date: DATE, notitie: 'Eerste versie' });
  heenEnTerug('dagOpslaan note (changed)', () => api.call('dagOpslaan', { date: DATE, notitie: 'Tweede versie' }));
  heenEnTerug('dagOpslaan whole day at a klant', () => api.call('dagOpslaan', { date: DATE, klantId: g.id, van: '08:30', tot: '17:00' }));
  api.call('dagOpslaan', { date: DATE, klantId: g.id, van: '08:30', tot: '17:00' });
  heenEnTerug('dagOpslaan weg', () => api.call('dagOpslaan', { date: DATE, weg: true }));
  heenEnTerug('klantWijzig rename', () => api.call('klantWijzig', { id: a.id, naam: 'Acme Holding' }));
  heenEnTerug('klantWijzig archive', () => api.call('klantWijzig', { id: a.id, actief: false }));
  const d = api.call('dag', { date: DATE });
  const r = api.call('toewijzen', { start: d.blokken[0].start, end: d.blokken[0].end, klantId: a.id });
  heenEnTerug('regelAan off', () => api.call('regelAan', { id: r.regels[0].id, actief: false }));
  assert.throws(() => api.call('ongedaan', { token: 'u_onbekend' }), /niet \(meer\)/);   // without a token the last change is undone (see tt-ongedaan-id)
});

test('D: the factuurweergave has exactly the quarters and totals of the Gripp export, per klant per day', async () => {
  const { kwartierBlokken, kwartierMinuten, naarGripp } = await lib();
  for (let s = 0; s < 6 * 3600; s += 7) assert.equal(kwartierMinuten(s), werktijd.kwartierMinuten(s), `same rounding at ${s}s`);
  fresh();
  const k = ['Acme', 'Globex', 'Initech', 'Umbrella'].map((naam) => api.call('klantMaken', { naam }));
  // odd lengths around the 2-minute rule, interleaved, plus Intern, Privé and unknown time
  const plan = [[0, 17, k[0]], [17, 35, k[1]], [35, 38, k[0]], [38, 70, 'intern'], [70, 77, k[2]], [77, 95, 'prive'], [95, 128, k[1]], [128, 131, k[3]], [140, 192, k[0]]];
  addSpan(200, 230, { title: 'Iets onbekends' });
  for (const [a, b, wie] of plan) {
    const t = (m) => new Date(T0 + m * MIN).toTimeString().slice(0, 5);
    api.call('tijdSchrijven', { date: DATE, van: t(a), tot: t(b), ...(typeof wie === 'string' ? { soort: wie } : { klantId: wie.id }) });
  }
  api.call('bevestigDag', { date: DATE });
  const dag = api.call('dag', { date: DATE });
  const rijen = api.call('exportGripp', { date: DATE, alleenBevestigd: true }).rijen.filter((r) => r.datum === DATE);
  const exportPer = new Map(rijen.map((r) => [r.klant, r.kwartieren]));
  const [van, tot] = api.dayRange(DATE);
  const blokken = kwartierBlokken(dag.blokken, { van, tot });
  const tijdlijnPer = new Map();
  for (const b of blokken) tijdlijnPer.set(b.klantNaam, (tijdlijnPer.get(b.klantNaam) || 0) + (b.end - b.start) / (15 * MIN));
  const totaalPer = new Map(dag.perKlant.filter(naarGripp).map((r) => [r.naam, kwartierMinuten(r.seconds) / 15]).filter(([, n]) => n > 0));
  assert.deepEqual(new Map([...tijdlijnPer].sort()), new Map([...exportPer].sort()), 'timeline quarters == export');
  assert.deepEqual(new Map([...totaalPer].sort()), new Map([...exportPer].sort()), 'summary totals == export');
  assert.ok(!tijdlijnPer.has('Privé') && exportPer.has('Intern'), 'Privé never, Intern does go to Gripp');
  assert.ok(blokken.every((b, i) => b.start % (15 * MIN) === 0 && b.end > b.start && (!i || b.start >= blokken[i - 1].end)), 'whole quarters, no overlap');
  assert.ok(blokken.every((b) => b.start >= van && b.end <= tot), 'inside the day');
  const acme = blokken.filter((b) => b.klantNaam === 'Acme');
  assert.ok(acme.some((b) => b.start <= T0 + 140 * MIN && b.end >= T0 + 180 * MIN), 'quarters lie where the klant worked');
});

test('E: hand-written time assigned to another klant moves there instead of vanishing (also when confirmed)', () => {
  fresh();
  const a = api.call('klantMaken', { naam: 'Acme' }), b = api.call('klantMaken', { naam: 'Beta' });
  api.call('tijdSchrijven', { date: DATE, van: '10:00', tot: '10:40', klantId: a.id });
  const per = () => new Map(api.call('dag', { date: DATE }).perKlant.map((r) => [r.klantId, r.seconds]));
  const blok = api.call('dag', { date: DATE }).blokken[0];
  assert.equal(blok.seconds, 40 * 60);
  const r = api.call('toewijzen', { start: blok.start, end: blok.end, klantId: b.id });
  assert.equal(per().get(b.id), 40 * 60, 'the 40 minutes are now Beta\'s');
  assert.ok(!per().has(a.id), 'and no longer Acme\'s');
  undo(r);
  assert.equal(per().get(a.id), 40 * 60, 'undo gives them back to Acme');
  // part of it, and a confirmation of a written block, keep the time too
  api.call('toewijzen', { start: blok.start + 10 * MIN, end: blok.start + 25 * MIN, klantId: b.id });
  assert.deepEqual([per().get(a.id), per().get(b.id)], [25 * 60, 15 * 60]);
  api.call('bevestigBlok', { start: blok.start, end: blok.start + 10 * MIN, klantId: a.id });
  assert.equal(api.call('dag', { date: DATE }).totaalSeconds, 40 * 60, 'nothing of the written time is lost');
  // recorded time next to written time: assigning across both keeps both
  addSpan(100, 120, { title: 'Iets' });
  api.call('toewijzen', { start: T0 + 60 * MIN, end: T0 + 120 * MIN, klantId: b.id });
  assert.equal(per().get(b.id), 60 * 60, '40 written + 20 recorded minutes, all Beta');
});

test('week shows which days are confirmed', () => {
  fresh();
  const a = api.call('klantMaken', { naam: 'Acme' });
  api.call('tijdSchrijven', { date: DATE, van: '10:00', tot: '11:00', klantId: a.id });
  const i = api.call('week', { date: DATE }).dagen.indexOf(DATE);
  assert.equal(api.call('week', { date: DATE }).bevestigd[i], false);
  undo(api.call('bevestigDag', { date: DATE }));
  assert.equal(api.call('week', { date: DATE }).bevestigd[i], false, 'undone confirmation is not shown as confirmed');
  api.call('bevestigDag', { date: DATE });
  assert.deepEqual(api.call('week', { date: DATE }).bevestigd.filter(Boolean).length, 1);
});
