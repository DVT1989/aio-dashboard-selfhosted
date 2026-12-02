'use strict';
// Undo by short id (what Claude passes back), undo of the last change, undoing only the learning, and leer: false.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');
const db = require('../src/tt/db');
const api = require('../src/tt/api');

const MIN = 60000;
const DATE = '2026-10-29';
const T0 = new Date(2026, 9, 29, 9, 0, 0).getTime();
function fresh() { db.open(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tt-undoid-')), 't.db')); api.state.model = null; }
const addSpan = (a, b, title) => db.run('INSERT INTO span (start_ms, end_ms, source, exe, title, host, service, hint) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  T0 + a * MIN, T0 + b * MIN, 'win', 'chrome.exe', title, '', '', '');
const blokken = () => api.call('dag', { date: DATE }).blokken.map((b) => [b.start, b.end, b.klantId]);
const rules = () => db.all('SELECT feature, klant_id, gewicht, actief FROM rule ORDER BY feature, klant_id');

test('every change gets a short id; undo by id restores exactly', () => {
  fresh();
  addSpan(0, 60, 'Ticket 123 - klantportaal');
  const acme = api.call('klantMaken', { naam: 'Acme', soort: 'klant' });
  const voorB = blokken(), voorR = rules();
  const r = api.call('toewijzen', { start: T0, end: T0 + 60 * MIN, klantId: acme.id });
  assert.match(r.ongedaanId, /^u_[a-z0-9]+$/);
  assert.notDeepEqual(blokken(), voorB);
  assert.ok(rules().length > voorR.length, 'something was learned');
  const lijst = api.call('ongedaanLijst', {});
  assert.equal(lijst[0].id, r.ongedaanId);
  api.call('ongedaan', { token: r.ongedaanId });
  assert.deepEqual(blokken(), voorB);
  assert.deepEqual(rules(), voorR);
  assert.equal(api.call('ongedaanLijst', {}).length, 0, 'an undone change leaves the list');
  assert.throws(() => api.call('ongedaan', { token: r.ongedaanId }), /niet \(meer\)/);
});

test('without a token the last change is undone', () => {
  fresh();
  addSpan(0, 30, 'Rapport kwartaal'); addSpan(40, 70, 'Offerte nieuw');
  const acme = api.call('klantMaken', { naam: 'Acme', soort: 'klant' });
  const glob = api.call('klantMaken', { naam: 'Globex', soort: 'klant' });
  api.call('toewijzen', { start: T0, end: T0 + 30 * MIN, klantId: acme.id });
  const na1 = blokken();
  api.call('toewijzen', { start: T0 + 40 * MIN, end: T0 + 70 * MIN, klantId: glob.id });
  api.call('ongedaan', {});
  assert.deepEqual(blokken(), na1);
});

test('alleen: regels undoes the learning and keeps the blocks; the blocks can still be undone afterwards', () => {
  fresh();
  addSpan(0, 60, 'Ticket 123 - klantportaal');
  const acme = api.call('klantMaken', { naam: 'Acme', soort: 'klant' });
  const voorB = blokken(), voorR = rules();
  const r = api.call('toewijzen', { start: T0, end: T0 + 60 * MIN, klantId: acme.id });
  const naB = blokken();
  api.call('ongedaan', { token: r.ongedaanId, alleen: 'regels' });
  assert.deepEqual(rules(), voorR, 'learning undone');
  assert.deepEqual(blokken(), naB, 'blocks kept');
  api.call('ongedaan', { token: r.ongedaanId });
  assert.deepEqual(blokken(), voorB);
});

test('leer: false assigns without learning; regels lists rules per klant', () => {
  fresh();
  addSpan(0, 60, 'Ticket 123 - klantportaal');
  const acme = api.call('klantMaken', { naam: 'Acme', soort: 'klant' });
  const voorR = rules();
  api.call('toewijzen', { start: T0, end: T0 + 60 * MIN, klantId: acme.id, leer: false });
  assert.deepEqual(rules(), voorR);
  assert.equal(blokken()[0][2], acme.id);
  api.call('toewijzen', { start: T0, end: T0 + 60 * MIN, klantId: acme.id });
  const rg = api.call('regels', { klantId: acme.id }).regels;
  assert.ok(rg.length > 0 && rg.every((x) => x.klant === 'Acme' && typeof x.zin === 'string' && 'gewicht' in x));
});

test('undo from the screen (whole snapshot) also leaves the id list', () => {
  fresh();
  addSpan(0, 60, 'Rapport kwartaal');
  const acme = api.call('klantMaken', { naam: 'Acme', soort: 'klant' });
  const r = api.call('toewijzen', { start: T0, end: T0 + 60 * MIN, klantId: acme.id });
  api.call('ongedaan', { token: JSON.parse(JSON.stringify(r.ongedaan)) });
  assert.ok(!api.call('ongedaanLijst', {}).some((x) => x.id === r.ongedaanId));
});

test('regels: filter on text and date, compact and limited', () => {
  fresh();
  addSpan(0, 60, 'Ticket 123 - klantportaal');
  const acme = api.call('klantMaken', { naam: 'Acme', soort: 'klant' });
  api.call('toewijzen', { start: T0, end: T0 + 60 * MIN, klantId: acme.id });
  const alles = api.call('regels', {});
  assert.ok(alles.totaal > 0 && alles.getoond <= 60);
  const zoek = api.call('regels', { zoek: 'klantportaal' });
  assert.ok(zoek.totaal > 0 && zoek.totaal <= alles.totaal);
  assert.equal(api.call('regels', { zoek: 'bestaatnietxyz' }).totaal, 0);
  const vandaag = new Date().toLocaleDateString('sv-SE');
  assert.equal(api.call('regels', { date: vandaag }).totaal, alles.totaal, 'all learned today');
  assert.equal(api.call('regels', { date: '2020-01-01' }).totaal, 0);
  assert.equal(api.call('regels', { limit: 1 }).regels.length, 1);
});

test('bevestigBlok: Intern by soort, and a whole day at a klant confirms without exact times', () => {
  fresh();
  api.call('dagOpslaan', { date: DATE, soort: 'intern', van: '09:00', tot: '17:30' });
  const r = api.call('bevestigBlok', { start: T0 + 1 * MIN, end: T0 + 8.5 * 60 * MIN, soort: 'intern' });
  assert.match(r.leerzin, /Bevestigd/);
  const r2 = api.call('bevestigBlok', { start: T0 + 2 * MIN, end: T0 + 60 * MIN });
  assert.match(r2.leerzin, /Bevestigd/);
});
