'use strict';
// A day at a klant, a note per day, time written by hand, and merging blocks.
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');
const db = require('../src/tt/db');
const api = require('../src/tt/api');
const sync = require('../src/tt/sync');

const MIN = 60000, H = 60 * MIN;
const DATE = '2026-10-29';
const T0 = new Date(2026, 9, 29, 9, 0, 0).getTime();     // 09:00
function fresh() { db.open(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tt-dag-')), 't.db')); api.state.model = null; }
const span = (a, b, exe, title) => db.run("INSERT INTO span (start_ms, end_ms, source, exe, title) VALUES (?, ?, 'win', ?, ?)", T0 + a * MIN, T0 + b * MIN, exe, title);
const afk = (a, b) => db.run('INSERT INTO afk (start_ms, end_ms) VALUES (?, ?)', T0 + a * MIN, T0 + b * MIN);
const klant = (naam) => api.call('klantMaken', { naam });
const per = (d) => Object.fromEntries(d.perKlant.map((r) => [r.naam, Math.round(r.seconds / 60)]));

test('a whole day at a klant counts from start to end, except what was written for someone else', () => {
  fresh();
  const acme = klant('Acme'), globex = klant('Globex');
  span(0, 60, 'outlook.exe', 'Postvak IN');            // 09:00-10:00
  span(240, 300, 'chrome.exe', 'Iets anders');          // 13:00-14:00
  let d = api.call('dag', { date: DATE });
  assert.equal(Math.round(d.totaalSeconds / 60), 120);

  api.call('dagOpslaan', { date: DATE, notitie: 'Hele dag op locatie, serverkast vervangen', klantId: acme.id, van: '08:30', tot: '17:00' });
  d = api.call('dag', { date: DATE });
  assert.equal(d.dag.notitie, 'Hele dag op locatie, serverkast vervangen');
  assert.equal(d.dag.klant.naam, 'Acme');
  assert.equal(Math.round(d.totaalSeconds / 60), 510, '08:30-17:00, also the time away from the pc');
  assert.deepEqual(per(d), { Acme: 510 });
  assert.ok(d.blokken.every((b) => b.status === 'dagklant'));
  assert.equal(d.pauzes.length, 0);

  // an hour in between for another klant (a block that was only "at the klant", nothing recorded)
  const gap = d.blokken.find((b) => b.start <= T0 + 120 * MIN && b.end >= T0 + 150 * MIN);
  api.call('toewijzen', { start: T0 + 120 * MIN, end: T0 + 180 * MIN, klantId: globex.id });
  d = api.call('dag', { date: DATE });
  assert.ok(gap);
  assert.deepEqual(per(d), { Acme: 450, Globex: 60 });

  // and in the evening an hour written by hand for Globex, outside the day
  api.call('tijdSchrijven', { date: DATE, van: '19:00', tot: '20:00', klantId: globex.id });
  d = api.call('dag', { date: DATE });
  assert.deepEqual(per(d), { Acme: 450, Globex: 120 });

  // no longer a day at the klant: back to what was recorded (+ what was written)
  api.call('dagOpslaan', { date: DATE, weg: true });
  d = api.call('dag', { date: DATE });
  assert.equal(d.dag.klant, null);
  assert.equal(d.dag.notitie, 'Hele dag op locatie, serverkast vervangen', 'the note stays');
  assert.equal(per(d).Globex, 60, 'the written evening hour stays; the hour inside the day at Acme had nothing recorded');
  assert.throws(() => api.call('dagOpslaan', { date: DATE, klantId: acme.id, van: '17:00', tot: '09:00' }), /eindtijd/);
});

test('merging: blocks right after each other become one block, the call in between included', () => {
  fresh();
  const acme = klant('Acme');
  span(0, 30, 'chrome.exe', 'Ticket 123 - Acme');       // 09:00-09:30
  afk(30, 45);                                           // on the phone, away from the keyboard
  span(30, 75, 'Teams.exe', 'Gesprek');                  // 09:30-10:15 (idle part removed)
  span(75, 100, 'chrome.exe', 'Ticket 123 - Acme');     // 10:15-10:40
  span(200, 230, 'excel.exe', 'Begroting');              // 12:20-12:50, something else
  let d = api.call('dag', { date: DATE });
  const morning = d.blokken.filter((b) => b.end <= T0 + 100 * MIN);
  assert.ok(morning.length >= 1);
  const pick = d.blokken.filter((b) => b.start < T0 + 100 * MIN);
  const two = pick.length >= 2 ? pick : [{ start: T0, end: T0 + 30 * MIN }, { start: T0 + 45 * MIN, end: T0 + 100 * MIN }];
  const r = api.call('samenvoegen', { blokken: two.map((b) => ({ start: b.start, end: b.end })), klantId: acme.id });
  assert.equal(r.aaneen, true);
  d = api.call('dag', { date: DATE });
  const acmeBlocks = d.blokken.filter((b) => b.klantNaam === 'Acme');
  assert.equal(acmeBlocks.length, 1, 'one block');
  assert.equal(acmeBlocks[0].start, T0);
  assert.equal(Math.round(acmeBlocks[0].seconds / 60), 100, 'the 15 minutes on the phone count too');

  // with other work in between they are only assigned, not joined into one span
  fresh();
  const a2 = klant('Acme');
  span(0, 30, 'chrome.exe', 'A');
  span(40, 70, 'excel.exe', 'B');
  span(80, 110, 'chrome.exe', 'C');
  d = api.call('dag', { date: DATE });
  api.call('toewijzen', { start: d.blokken[1].start, end: d.blokken[1].end, nieuweKlant: 'Globex' });
  d = api.call('dag', { date: DATE });
  const ends = d.blokken.filter((b) => b.klantNaam !== 'Globex');
  const r2 = api.call('samenvoegen', { blokken: ends.map((b) => ({ start: b.start, end: b.end })), klantId: a2.id });
  assert.equal(r2.aaneen, false);
  d = api.call('dag', { date: DATE });
  assert.equal(per(d).Globex, 30, 'the work in between keeps its klant');
  assert.throws(() => api.call('samenvoegen', { blokken: [ends[0]], klantId: a2.id }), /twee/);

  // a long break between two blocks is not counted
  fresh();
  const a3 = klant('Acme');
  span(0, 60, 'chrome.exe', 'Ochtend');                 // 09:00-10:00
  span(180, 240, 'chrome.exe', 'Middag');               // 12:00-13:00
  d = api.call('dag', { date: DATE });
  const r3 = api.call('samenvoegen', { blokken: d.blokken.map((b) => ({ start: b.start, end: b.end })), klantId: a3.id });
  assert.equal(r3.aaneen, false);
  assert.equal(per(api.call('dag', { date: DATE })).Acme, 120, 'two hours, not the lunch in between');
});

test('the day (note and klant) travels to the other workplaces', () => {
  fresh();
  const acme = klant('Acme');
  api.call('dagOpslaan', { date: DATE, notitie: 'Bij Acme', klantId: acme.id, van: '09:00', tot: '17:00' });
  const st = sync.exportState();
  assert.equal(st.dagen.length, 1);
  fresh();
  sync.importState(st);
  const d = api.call('dag', { date: DATE });
  assert.equal(d.dag.notitie, 'Bij Acme');
  assert.equal(d.dag.klant.naam, 'Acme');
  assert.equal(Math.round(d.totaalSeconds / 3600), 8);
  void H;
});

test('a klant name in the window title is a provisional guess until confirmed', () => {
  fresh();
  klant('Fabrikam Motordelen'); klant('Tailspin 7 Club'); klant('Adventure Works');
  span(0, 30, 'chrome.exe', 'Offerte fabrikam motordelen - Outlook');
  span(30, 60, 'chrome.exe', 'Ledenlijst Tailspin 7 club 2026');
  span(60, 90, 'excel.exe', 'Planning Motordelen Q4');
  span(90, 120, 'notepad.exe', 'Nederland nieuws');
  let d = api.call('dag', { date: DATE });
  const by = (t) => d.blokken.find((b) => b.start === T0 + t * MIN);
  assert.equal(by(0).klantNaam, 'Fabrikam Motordelen');
  assert.equal(by(0).status, 'voorstel');
  assert.equal(by(30).klantNaam, 'Tailspin 7 Club');
  assert.ok(d.blokken.some((b) => b.status === 'onbekend'), 'a generic word alone (Nederland) is no match');
  const b = by(0);
  api.call('bevestigBlok', { start: b.start, end: b.end });
  d = api.call('dag', { date: DATE });
  assert.equal(d.blokken.find((x) => x.start === b.start).status, 'bevestigd');
});
