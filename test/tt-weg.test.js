'use strict';
// Removing time by hand (also correctly recorded time), putting it back, undo, and writing time over removed time.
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
function fresh() { db.open(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tt-weg-')), 't.db')); api.state.model = null; }
const addSpan = (a, b, title) => db.run('INSERT INTO span (start_ms, end_ms, source, exe, title, host, service, hint) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  T0 + a * MIN, T0 + b * MIN, 'win', 'chrome.exe', title, '', '', '');
const dag = () => api.call('dag', { date: DATE });
const minuten = (d) => Math.round(d.blokken.reduce((n, b) => n + b.seconds, 0) / 60);

test('removing part of a correctly assigned block cuts it out; putting back restores it', () => {
  fresh();
  addSpan(0, 120, 'Ticket 123 - klantportaal');
  const acme = api.call('klantMaken', { naam: 'Acme', soort: 'klant' });
  api.call('toewijzen', { start: T0, end: T0 + 120 * MIN, klantId: acme.id, leer: false });
  const voor = dag();
  assert.equal(minuten(voor), 120);
  const r = api.call('tijdWeghalen', { start: T0 + 30 * MIN, end: T0 + 60 * MIN });
  const na = dag();
  assert.equal(minuten(na), 90);
  assert.deepEqual(na.weg, [{ start: T0 + 30 * MIN, end: T0 + 60 * MIN }]);
  assert.ok(na.blokken.every((b) => b.end <= T0 + 30 * MIN || b.start >= T0 + 60 * MIN), 'nothing inside the removed stretch');
  assert.ok(na.blokken.every((b) => b.klantId === acme.id), 'the rest keeps its klant');
  api.call('ongedaan', { token: r.ongedaanId });
  assert.equal(minuten(dag()), 120);
  assert.deepEqual(dag().weg, []);
  api.call('tijdWeghalen', { start: T0 + 30 * MIN, end: T0 + 60 * MIN });
  api.call('wegTerug', { start: T0 + 40 * MIN, end: T0 + 50 * MIN });
  const deels = dag();
  assert.equal(minuten(deels), 100);
  assert.deepEqual(deels.weg, [{ start: T0 + 30 * MIN, end: T0 + 40 * MIN }, { start: T0 + 50 * MIN, end: T0 + 60 * MIN }]);
});

test('a whole-day klant is cut too, and an assignment does not wipe removed time', () => {
  fresh();
  const intern = api.call('klantMaken', { naam: 'Intern', soort: 'intern' });
  api.call('dagOpslaan', { date: DATE, klantId: intern.id, van: '09:00', tot: '17:00' });
  const heel = minuten(dag());
  api.call('tijdWeghalen', { start: T0 + 180 * MIN, end: T0 + 240 * MIN });
  assert.equal(minuten(dag()), heel - 60);
  api.call('toewijzen', { start: T0, end: T0 + 8 * 60 * MIN, klantId: intern.id, leer: false });
  assert.equal(dag().weg.length, 1, 'still removed');
});

test('time written by hand counts, also over removed time; undo brings the removal back', () => {
  fresh();
  addSpan(0, 60, 'Mail');
  const acme = api.call('klantMaken', { naam: 'Acme', soort: 'klant' });
  api.call('tijdWeghalen', { start: T0, end: T0 + 60 * MIN });
  assert.equal(minuten(dag()), 0);
  const r = api.call('tijdSchrijven', { date: DATE, van: '09:00', tot: '10:00', klantId: acme.id });
  assert.equal(minuten(dag()), 60);
  assert.deepEqual(dag().weg, []);
  api.call('ongedaan', { token: r.ongedaanId });
  assert.equal(dag().weg.length, 1);
  // writing where nothing was recorded at all (away from this workplace)
  api.call('tijdSchrijven', { date: DATE, van: '14:00', tot: '15:30', klantId: acme.id });
  assert.equal(minuten(dag()), 90);
});
