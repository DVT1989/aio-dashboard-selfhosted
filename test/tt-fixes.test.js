'use strict';
// Regression tests for the FocusTrack review fixes: wipe, exact undo, day-confirm undo, rule sync, Gripp rows, DST.
process.env.TZ = 'Europe/Amsterdam';   // the DST test needs the Dutch clock change; set before any Date is made
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { pathToFileURL } = require('node:url');
const db = require('../src/tt/db');
const api = require('../src/tt/api');
const sync = require('../src/tt/sync');
const F = require('../src/tt/features');

const MIN = 60000;
const DATE = '2026-10-29';
const T0 = new Date(2026, 9, 29, 9, 0, 0).getTime();
function fresh() { db.open(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tt-fix-')), 't.db')); api.state.model = null; }
const addSpan = (a, b, ctx) => db.run('INSERT INTO span (start_ms, end_ms, source, exe, title, host, service, hint) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  T0 + a * MIN, T0 + b * MIN, 'win', ctx.exe || 'chrome.exe', ctx.title || '', ctx.host || '', ctx.service || '', ctx.hint || '');
const override = (a, b, klantId, bron, made) => Number(db.run('INSERT INTO override (start_ms, end_ms, klant_id, bron, gemaakt_ms) VALUES (?, ?, ?, ?, ?)', T0 + a * MIN, T0 + b * MIN, klantId, bron, made).lastInsertRowid);
const rules = () => db.all('SELECT feature, klant_id, gewicht, actief FROM rule ORDER BY feature, klant_id');
const ov = () => db.all("SELECT start_ms, end_ms, klant_id, bron FROM override WHERE bron NOT IN ('pauze', 'werk') ORDER BY start_ms, klant_id");

test('wipe writes no tombs (nothing is deleted on the other PCs) and forgets what was seen from them', () => {
  fresh();
  const k = api.call('klantMaken', { naam: 'Acme' });
  override(0, 30, k.id, 'handmatig', 1000);
  db.run("INSERT INTO rule (feature, klant_id, gewicht, actief, bron, gemaakt_ms) VALUES ('tok:acme', ?, 4, 1, 'geleerd', 1)", k.id);
  db.run("INSERT INTO sync_seen (path, sig) VALUES ('x/state.json', '1:2')");
  api.call('wisData', {});
  assert.equal(db.one('SELECT COUNT(*) AS c FROM tomb').c, 0, 'no tombs');
  assert.equal(db.one('SELECT COUNT(*) AS c FROM sync_seen').c, 0, 'everything from the other PCs is read again');
  assert.equal(db.one('SELECT COUNT(*) AS c FROM override').c, 0);
  // the triggers are back for normal deletions
  const intern = db.one("SELECT id FROM klant WHERE soort = 'intern'").id;
  const id = override(0, 10, intern, 'handmatig', 2000);
  db.run('DELETE FROM override WHERE id = ?', id);
  assert.equal(db.one("SELECT COUNT(*) AS c FROM tomb WHERE kind = 'override'").c, 1);
});

test('assign then undo restores the earlier assignment and the exact rule weights; pause rows untouched', () => {
  fresh();
  const ctx = { title: 'Tickets - Globex', host: 'portal.globex.nl', service: 'RMM' };
  addSpan(0, 60, ctx);
  const a = api.call('klantMaken', { naam: 'Acme' }), b = api.call('klantMaken', { naam: 'Beta' });
  // Acme had the hour by hand and some (weak and strong) rules on what the block shows; one Beta rule was switched off
  const feats = F.contextFeatures(ctx);
  feats.forEach((f, i) => db.run("INSERT INTO rule (feature, klant_id, gewicht, actief, bron, gemaakt_ms) VALUES (?, ?, ?, 1, 'geleerd', 1)", f, a.id, i % 2 ? 1 : 5));
  db.run("INSERT INTO rule (feature, klant_id, gewicht, actief, bron, gemaakt_ms) VALUES (?, ?, 2, 0, 'geleerd', 1)", feats[0], b.id);
  override(0, 60, a.id, 'handmatig', 1000);
  const p1 = override(20, 25, null, 'pauze', 1500), p2 = override(40, 45, null, 'werk', 1600);
  api.state.model = null;
  const voorRules = rules(), voorOv = ov();
  const pauzes = () => db.all("SELECT * FROM override WHERE bron IN ('pauze', 'werk') ORDER BY id");
  const voorP = pauzes();

  const r = api.call('toewijzen', { start: T0 + 10 * MIN, end: T0 + 30 * MIN, klantId: b.id });
  assert.ok(r.ongedaan && r.ongedaan.nieuw.length === 3 && r.ongedaan.weg.length === 1, 'Acme was cut in two around the new assignment');
  assert.notDeepEqual(rules(), voorRules, 'something was learned');
  api.call('toewijzingOngedaan', { token: JSON.parse(JSON.stringify(r.ongedaan)) });   // the token travels as JSON (website)

  assert.deepEqual(ov(), voorOv, 'Acme has the whole hour again');
  assert.deepEqual(rules(), voorRules, 'weights are exactly back; the rule that was off is off again, nothing else is switched off');
  assert.deepEqual(pauzes(), voorP, 'pause and "was work" rows are untouched');
  assert.ok(db.one('SELECT 1 AS x FROM override WHERE id = ?', p1) && db.one('SELECT 1 AS x FROM override WHERE id = ?', p2));

  // the old range undo leaves pauses alone too
  api.call('ongedaanToewijzing', { start: T0, end: T0 + 60 * MIN });
  assert.deepEqual(pauzes(), voorP);
});

test('undoing "Dag bevestigen" only removes what it wrote: single-block confirms and the next day stay', () => {
  fresh();
  const k = api.call('klantMaken', { naam: 'Acme' });
  addSpan(0, 30, { title: 'Acme portal', hint: 'Acme' });
  addSpan(90, 120, { title: 'Acme portal', hint: 'Acme' });
  const d = api.call('dag', { date: DATE });
  assert.equal(d.blokken.length, 2);
  api.call('bevestigBlok', { start: d.blokken[0].start, end: d.blokken[0].end, klantId: k.id });
  const morgen = override(24 * 60 - 9 * 60 + 60, 24 * 60 - 9 * 60 + 120, k.id, 'bevestigd', 1000);   // next day, 01:00-02:00
  const voorRules = rules();
  const res = api.call('bevestigDag', { date: DATE });
  assert.equal(res.bevestigd, 1, 'only the second block was still open');
  const u = api.call('bevestigingOngedaan', { date: DATE });
  assert.equal(u.vrijgegeven, 1);
  const na = api.call('dag', { date: DATE });
  assert.equal(na.blokken[0].status, 'bevestigd', 'the block confirmed on its own stays confirmed');
  assert.notEqual(na.blokken[1].status, 'bevestigd');
  assert.ok(db.one('SELECT 1 AS x FROM override WHERE id = ?', morgen), 'the next day is untouched');
  assert.deepEqual(rules(), voorRules, 'the lesson of the day is taken back exactly');
  assert.equal(na.bevestigd, false);
});

test('sync: rule weight is last-writer-wins, deleted rules stay deleted, old files keep the larger weight', () => {
  fresh();
  const k = api.call('klantMaken', { naam: 'Acme' });
  const uid = db.one('SELECT uid FROM klant WHERE id = ?', k.id).uid;
  const set = (f, g, ms) => { db.run("INSERT INTO rule (feature, klant_id, gewicht, actief, bron, gemaakt_ms) VALUES (?, ?, ?, 1, 'geleerd', 1)", f, k.id, g); db.run('UPDATE rule SET updated_ms = ? WHERE feature = ?', ms, f); };
  set('tok:a', 8, 1000); set('tok:b', 8, 3000); set('tok:c', 3, 1000); set('tok:d', 5, 1000);
  const remote = (rules, tombs = []) => ({ format: sync.FORMAT, klanten: [{ uid, naam: 'Acme', soort: 'klant', kleur: '#123456', actief: 1, updated_ms: 0 }], rules, tombs });
  const g = (f) => (db.one('SELECT gewicht FROM rule WHERE feature = ?', f) || {}).gewicht;
  sync.importState(remote([
    { feature: 'tok:a', klant: uid, gewicht: 2, actief: 1, bron: 'geleerd', updated_ms: 2000 },     // lowered later elsewhere
    { feature: 'tok:b', klant: uid, gewicht: 20, actief: 1, bron: 'geleerd', updated_ms: 2000 },    // older than ours
    { feature: 'tok:c', klant: uid, gewicht: 9, actief: 1, bron: 'geleerd' },                       // older version: no clock
  ], [{ kind: 'rule', key: `tok:d|${uid}`, ms: 2000 }]));
  assert.equal(g('tok:a'), 2, 'a lowered weight stays lowered');
  assert.equal(g('tok:b'), 8, 'our newer weight wins');
  assert.equal(g('tok:c'), 9, 'without a clock the larger weight is kept');
  assert.equal(g('tok:d'), undefined, 'deleted on the other PC');
  sync.importState(remote([{ feature: 'tok:d', klant: uid, gewicht: 5, actief: 1, bron: 'geleerd', updated_ms: 1000 }]));
  assert.equal(g('tok:d'), undefined, 'an older copy does not bring it back');
  sync.importState(remote([{ feature: 'tok:d', klant: uid, gewicht: 4, actief: 1, bron: 'geleerd', updated_ms: 5000 }]));
  assert.equal(g('tok:d'), 4, 'learned again after the deletion: it stays');
  // a local deletion travels as a tomb; old tombs are pruned on export
  db.run("DELETE FROM rule WHERE feature = 'tok:a'");
  db.run("INSERT INTO tomb (kind, key, ms) VALUES ('override', 'old', ?)", Date.now() - 100 * 86400000);
  const st = sync.exportState();
  assert.ok(st.tombs.some((t) => t.kind === 'rule' && t.key === `tok:a|${uid}`));
  assert.ok(!st.tombs.some((t) => t.key === 'old'), 'tombs older than 90 days are pruned');
});

test('Gripp export: rows follow each other per day and never run past 23:59', () => {
  fresh();
  const a = api.call('klantMaken', { naam: 'Acme' }), b = api.call('klantMaken', { naam: 'Beta' });
  api.call('tijdSchrijven', { date: DATE, van: '09:05', tot: '09:25', klantId: a.id });    // 20 min -> 30 (rounded up)
  api.call('tijdSchrijven', { date: DATE, van: '09:25', tot: '09:40', klantId: b.id });
  api.call('tijdSchrijven', { date: '2026-10-30', van: '22:00', tot: '23:50', klantId: a.id });
  api.call('tijdSchrijven', { date: '2026-10-30', van: '23:50', tot: '23:59', klantId: b.id });
  const { rijen } = api.call('exportGripp', { date: DATE });
  for (const dag of [DATE, '2026-10-30']) {
    const r = rijen.filter((x) => x.datum === dag);
    assert.equal(r.length, 2, dag);
    assert.equal(r[1].start, r[0].eind, `${dag}: second row starts where the first ends`);
    for (const x of r) { assert.ok(x.eind > x.start, `${dag} ${x.start}-${x.eind}`); assert.ok(x.eind <= '23:59'); }
  }
  assert.equal(rijen.find((x) => x.datum === DATE).start, '09:00', 'starts at the first start (on the quarter)');
});

test('DST: on the 25-hour day (2026-10-25) the timeline window reaches midnight, and an earlier pause is kept', async (t) => {
  const dag0 = new Date(2026, 9, 25).getTime(), next = new Date(2026, 9, 26).getTime();
  if (next - dag0 !== 25 * 3600000) { t.skip('time zone could not be set to Europe/Amsterdam'); return; }
  const { tijdvenster, pauzesIn } = await import(pathToFileURL(path.join(__dirname, '..', 'src', 'tt', 'ui', 'lib.js')).href);
  const blok = { start: new Date(2026, 9, 25, 22, 30).getTime(), end: new Date(2026, 9, 25, 23, 50).getTime(), status: 'auto' };
  const v = tijdvenster([blok], dag0);
  assert.equal(v.end, next, 'window ends at midnight, not at 23:00');
  assert.ok(v.start <= new Date(2026, 9, 25, 23, 0).getTime());
  const p = pauzesIn([{ start: v.start - 3600000, end: v.start + 600000 }], v);
  assert.equal(p.length, 1);
  assert.equal(p[0].start, v.start);
});
