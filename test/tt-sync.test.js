'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');
const db = require('../src/tt/db');
const sync = require('../src/tt/sync');
const api = require('../src/tt/api');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'ttsync-'));
const MIN = 60000;
const T0 = new Date(2026, 9, 29, 9, 0, 0).getTime();
const open = (f) => { db.open(f); api.state.model = null; };
const klant = (naam) => Number(db.run("INSERT INTO klant (naam, soort, kleur, gemaakt_ms) VALUES (?, 'klant', '#123456', ?)", naam, Date.now()).lastInsertRowid);
const span = (a, b, title, device = '') => db.run("INSERT INTO span (start_ms, end_ms, source, exe, title, device) VALUES (?, ?, 'win', 'chrome.exe', ?, ?)", T0 + a * MIN, T0 + b * MIN, title, device);

test('sync: two PCs converge on klanten, rules, assignments, deletions and spans', () => {
  const dir = tmp(), fa = path.join(tmp(), 'a.db'), fb = path.join(tmp(), 'b.db');
  // PC A
  open(fa);
  const acme = klant('Acme');
  db.run("INSERT INTO rule (feature, klant_id, gewicht, actief, bron, gemaakt_ms) VALUES ('tenant:acme', ?, 8, 1, 'geleerd', ?)", acme, Date.now());
  db.run("INSERT INTO override (start_ms, end_ms, klant_id, bron, gemaakt_ms) VALUES (?, ?, ?, 'handmatig', ?)", T0, T0 + 30 * MIN, acme, 1000);
  span(0, 30, 'Acme devices');
  assert.ok(sync.publish(dir) >= 3, 'state, device and the day file are written');
  const uidA = db.one("SELECT uid FROM klant WHERE naam = 'Acme'").uid;
  db.close();

  // PC B gets everything
  open(fb);
  const first = sync.ingest(dir);
  assert.equal(first.devices.length, 1);
  assert.equal(db.one("SELECT uid FROM klant WHERE naam = 'Acme'").uid, uidA, 'same identity');
  assert.equal(db.all('SELECT * FROM rule').length, 1);
  assert.equal(db.all('SELECT * FROM override').length, 1);
  assert.equal(db.all("SELECT * FROM span WHERE device != ''").length, 1);
  assert.equal(db.all("SELECT * FROM klant WHERE soort = 'intern'").length, 1, 'Intern is not duplicated');
  assert.equal(sync.ingest(dir).changed, 0, 'second read changes nothing');

  // B renames the klant (newer clock) and removes the assignment
  db.run("UPDATE klant SET naam = 'Acme BV' WHERE uid = ?", uidA);
  db.run('UPDATE klant SET updated_ms = updated_ms + 100000 WHERE uid = ?', uidA);
  db.run('DELETE FROM override');
  span(60, 90, 'Eigen werk B');
  sync.publish(dir);
  db.close();

  // back on A: rename arrives, assignment stays deleted, B's day shows up
  open(fa);
  sync.ingest(dir);
  assert.equal(db.one('SELECT naam FROM klant WHERE uid = ?', uidA).naam, 'Acme BV');
  assert.equal(db.all('SELECT * FROM override').length, 0, 'deletion travelled');
  assert.equal(db.all("SELECT * FROM span WHERE device != ''").length, 1);
  sync.publish(dir);
  assert.equal(sync.ingest(dir).changed, 0);
  db.close();

  // and once more on B: A must not resurrect what B deleted
  open(fb);
  sync.ingest(dir);
  assert.equal(db.all('SELECT * FROM override').length, 0, 'no resurrection');
  db.close();
});

test('sync: overlapping work on two PCs counts once; idle time belongs to its own PC', () => {
  const fa = path.join(tmp(), 'a.db');
  open(fa);
  span(0, 60, 'PC A werk');                                       // 09:00-10:00 on this PC
  span(30, 90, 'PC B werk', 'remote-b');                          // 09:30-10:30 on another PC
  db.run("INSERT INTO afk (start_ms, end_ms, reden, device) VALUES (?, ?, 'inactief', 'remote-b')", T0 + 30 * MIN, T0 + 45 * MIN);   // B idle 09:30-09:45 only
  const d = api.call('dag', { date: '2026-10-29' });
  assert.equal(d.totaalSeconds, 90 * 60, 'A covers 09:00-10:00, B adds 10:00-10:30; the overlap and B\'s idle quarter do not double count');
  db.close();
});

test('backup and restore: a fresh install takes over everything, a second restore adds nothing', () => {
  const fa = path.join(tmp(), 'a.db'), fb = path.join(tmp(), 'b.db');
  open(fa);
  const k = klant('Globex');
  db.run("INSERT INTO override (start_ms, end_ms, klant_id, bron, gemaakt_ms) VALUES (?, ?, ?, 'handmatig', 5)", T0, T0 + 10 * MIN, k);
  span(0, 10, 'Globex mail'); span(20, 30, 'Globex ticket');
  const b = JSON.parse(JSON.stringify(sync.backup()));
  db.close();
  open(fb);
  const r = sync.restore(b);
  assert.equal(r.spans, 2);
  assert.ok(db.one("SELECT 1 AS x FROM klant WHERE naam = 'Globex'"));
  assert.equal(db.all('SELECT * FROM override').length, 1);
  assert.equal(sync.restore(b).spans, 0, 'nothing is added twice');
  assert.throws(() => sync.restore({ format: 'x' }), /back-up/);
  db.close();
});
