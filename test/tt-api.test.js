'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');
const db = require('../src/tt/db');
const api = require('../src/tt/api');
const { Capture } = require('../src/tt/capture');

const MIN = 60000;
const DATE = '2026-10-29';
const T0 = new Date(2026, 9, 29, 9, 0, 0).getTime();
function fresh() { db.open(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tt-api-')), 't.db')); api.state.model = null; api.state.lastSuggest = []; }
const addSpan = (a, b, ctx) => db.run('INSERT INTO span (start_ms, end_ms, source, exe, title, host, service, hint) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
  T0 + a * MIN, T0 + b * MIN, 'win', ctx.exe || 'chrome.exe', ctx.title || '', ctx.host || '', ctx.service || '', ctx.hint || '');

test('a day with unknown work: assign once, learn, the rest of the day follows, undo works', () => {
  fresh();
  addSpan(0, 30, { title: 'Devices - Acme BV', host: 'portal.acme.nl', service: 'RMM' });
  addSpan(30, 40, { exe: 'excel.exe', title: 'Begroting' });
  addSpan(40, 70, { title: 'Alerts - Acme BV', host: 'portal.acme.nl', service: 'RMM' });

  let dag = api.call('dag', { date: DATE });
  assert.ok(dag.blokken.every((b) => b.status === 'onbekend'));
  assert.equal(dag.onbekendAantal, dag.blokken.length);
  assert.ok(dag.totaalSeconds > 60 * 60);

  const first = dag.blokken[0];
  const res = api.call('toewijzen', { start: first.start, end: first.end, nieuweKlant: 'Acme BV' });
  assert.match(res.leerzin, /Geleerd: .* → Acme BV/);
  assert.ok(res.regels.length > 0);

  dag = api.call('dag', { date: DATE });
  const acme = dag.perKlant.find((r) => r.naam === 'Acme BV');
  assert.ok(acme.seconds >= 60 * 60, 'later Acme work was recognised by what was learned');
  assert.ok(dag.blokken.some((b) => b.status === 'handmatig'));
  assert.ok(dag.blokken.some((b) => b.klantNaam === 'Acme BV' && (b.status === 'auto' || b.status === 'voorstel')));

  const { items } = api.call('suggesties', {});
  assert.ok(Array.isArray(items));

  api.call('ongedaanToewijzing', { start: first.start, end: first.end });
  assert.ok(!api.call('dag', { date: DATE }).blokken.some((b) => b.status === 'handmatig'));
});

test('undoing a learned rule changes the recognition; confirming a day locks blocks', () => {
  fresh();
  addSpan(0, 30, { title: 'Ticket Globex printer', host: 'rmm.example.com' });
  addSpan(60, 90, { title: 'Ticket Globex scanner', host: 'rmm.example.com' });
  const d1 = api.call('dag', { date: DATE });
  const r = api.call('toewijzen', { start: d1.blokken[0].start, end: d1.blokken[0].end, nieuweKlant: 'Globex' });
  const d2 = api.call('dag', { date: DATE });
  assert.equal(d2.blokken[1].klantNaam, 'Globex');
  for (const rule of r.regels) api.call('regelAan', { id: rule.id, actief: false });
  api.call('ongedaanToewijzing', { start: d1.blokken[0].start, end: d1.blokken[0].end });
  assert.equal(api.call('dag', { date: DATE }).blokken.every((b) => b.status !== 'handmatig' && b.status !== 'auto'), true, 'only the name in the title is left: a provisional guess');

  api.call('toewijzen', { start: d1.blokken[0].start, end: d1.blokken[0].end, nieuweKlant: 'Globex' });
  const done = api.call('bevestigDag', { date: DATE });
  assert.ok(done.bevestigd >= 1);
  const d3 = api.call('dag', { date: DATE });
  assert.equal(d3.bevestigd, true);
  assert.ok(d3.blokken.every((b) => b.status === 'handmatig' || b.status === 'bevestigd' || b.status === 'onbekend'));
});

test('week sums per klant per day; klanten lists patterns; Intern/Privé exist', () => {
  fresh();
  addSpan(0, 30, { title: 'Alpha', host: 'a.example.com' });
  const d = api.call('dag', { date: DATE });
  api.call('toewijzen', { start: d.blokken[0].start, end: d.blokken[0].end, soort: 'intern' });
  const w = api.call('week', { date: DATE });
  assert.equal(w.dagen.length, 7);
  const thursday = w.dagen.indexOf(DATE);
  assert.ok(w.totalenPerDag[thursday] > 0 && w.totaal === w.totalenPerDag.reduce((a, b) => a + b, 0));
  const k = api.call('klanten', {}).klanten;
  assert.ok(k.some((x) => x.soort === 'intern') && k.some((x) => x.soort === 'prive'));
  assert.throws(() => api.call('klantWijzig', { id: k.find((x) => x.soort === 'intern').id, naam: 'X' }), /kun je niet/);
  const nieuw = api.call('klantMaken', { naam: 'Nieuwe Klant BV', soort: 'klant' });
  const r = api.call('week', { date: DATE }).rijen.find((x) => x.klantId === nieuw.id);
  assert.ok(r && r.totaal === 0, 'a new klant without hours is still listed in the week');
});

test('clear errors in Dutch', () => {
  fresh();
  assert.throws(() => api.call('dag', { date: 'gisteren' }), /JJJJ-MM-DD/);
  assert.throws(() => api.call('toewijzen', { start: 5, end: 5, klantId: 1 }), /Ongeldig|niet gevonden/);
  assert.throws(() => api.call('bestaatniet', {}), /Onbekende opdracht/);
});

// ---------- capture ----------
function makeCapture(seq) {
  let t = T0, i = 0;
  const cap = new Capture({
    now: () => (t += 1000),
    getIdleSeconds: () => seq[Math.min(i, seq.length - 1)].idle || 0,
    getWindow: () => seq[Math.min(i++, seq.length - 1)].win,
    aioFeed: () => (cap.feed ? { ...cap.feed, ts: t } : null),
    tab: () => null,
  });
  return cap;
}

test('capture: equal contexts merge into one span, a change starts a new one, idle becomes afk from the last input', () => {
  fresh();
  const cap = makeCapture([{ win: { app: 'code.exe', title: 'a' } }, { win: { app: 'code.exe', title: 'a' } }, { win: { app: 'chrome.exe', title: 'b' } },
    { win: { app: 'chrome.exe', title: 'b' }, idle: 400 }, { win: { app: 'chrome.exe', title: 'b' }, idle: 401 }]);
  for (let i = 0; i < 5; i++) cap.tick();
  const spans = db.all('SELECT * FROM span ORDER BY start_ms');
  assert.deepEqual(spans.map((s) => s.exe), ['code.exe', 'chrome.exe']);
  const afk = db.all('SELECT * FROM afk');
  assert.equal(afk.length, 1);
  assert.ok(afk[0].end_ms - afk[0].start_ms >= 400000, 'away counted from the last input, not from when the threshold was crossed');
});

test('capture: AIO window uses the service feed; hidden words are masked; paused records nothing', () => {
  fresh();
  db.setSetting('verberg', ['wachtwoord']);
  const cap = makeCapture([{ win: { app: 'AIO Dashboard.exe', title: 'AIO Dashboard' } }, { win: { app: 'chrome.exe', title: 'Wachtwoord reset' } }]);
  cap.feed = { service: 'RMM', title: 'Devices — Acme', host: 'rmm.example.com', customer: 'Acme' };
  cap.tick(); cap.tick();
  const spans = db.all('SELECT * FROM span ORDER BY start_ms');
  assert.equal(spans[0].service, 'RMM'); assert.equal(spans[0].hint, 'Acme'); assert.equal(spans[0].host, 'rmm.example.com');
  assert.equal(spans[1].title, '«verborgen»');
  db.setSetting('actief', false); cap.settingsAt = 0;
  const before = db.one('SELECT COUNT(*) AS c FROM span').c;
  cap.tick();
  assert.equal(db.one('SELECT COUNT(*) AS c FROM span').c, before);
});

test('a confirmed day can be undone: blocks are free again and the lesson is taken back', () => {
  const dbm = require('../src/tt/db');
  const apim = require('../src/tt/api');
  const os = require('os'), fs = require('fs'), path = require('path');
  dbm.open(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'undo-')), 't.db'));
  apim.state.model = null;
  const k = apim.call('klantMaken', { naam: 'Acme' });
  const T = new Date(2026, 9, 28, 9, 0, 0).getTime();
  dbm.run("INSERT INTO span (start_ms, end_ms, source, exe, title, host) VALUES (?, ?, 'win', 'chrome.exe', 'Devices - Acme', 'portal.acme.nl')", T, T + 40 * 60000);
  apim.model().addRule('tenant:acme', k.id, 12, 'handmatig');
  const before = dbm.all('SELECT feature, gewicht FROM rule ORDER BY feature');
  const r = apim.call('bevestigDag', { date: '2026-10-28' });
  assert.ok(r.bevestigd >= 1);
  assert.equal(apim.call('dag', { date: '2026-10-28' }).bevestigd, true);
  const u = apim.call('bevestigingOngedaan', { date: '2026-10-28' });
  assert.ok(u.vrijgegeven >= 1);
  const d = apim.call('dag', { date: '2026-10-28' });
  assert.equal(d.bevestigd, false);
  assert.ok(d.blokken.every((b) => b.status !== 'bevestigd'));
  assert.deepEqual(dbm.all('SELECT feature, gewicht FROM rule ORDER BY feature'), before, 'rules are back to what they were');
  dbm.close();
});

test('writing a range: gap and recorded time go to the klant; favourites follow recent use; return after idle is reported', () => {
  fresh();
  addSpan(0, 20, { title: 'Alpha', host: 'a.example.com' });
  const k = api.call('klantMaken', { naam: 'Range BV', soort: 'klant' });
  api.call('bereikSchrijven', { start: T0 + 10 * MIN, end: T0 + 50 * MIN, klantId: k.id });
  const d = api.call('dag', { date: DATE });
  const op = d.blokken.filter((b) => b.klantId === k.id).reduce((n, b) => n + b.seconds, 0);
  assert.equal(op, 40 * 60, 'recorded part and the gap after it both count');
  assert.throws(() => api.call('bereikSchrijven', { start: 5, end: 5, klantId: k.id }), /Ongeldig/);
  if (Date.now() - T0 < 14 * 86400000) assert.equal(api.call('favorieten', {}).klanten[0].id, k.id);
  let terug = null;
  let t = T0, i = 0;
  const seq = [{ idle: 0 }, { idle: 400 }, { idle: 401 }, { idle: 0 }];
  const cap = new Capture({ now: () => (t += 1000), getIdleSeconds: () => seq[Math.min(i, 3)].idle, getWindow: () => (i++, { app: 'code.exe', title: 'x' }), aioFeed: () => null, tab: () => null, onReturn: (r) => { terug = r; } });
  for (let n = 0; n < 4; n++) cap.tick();
  assert.ok(terug && terug.end - terug.start >= 400000, 'the return reports the whole time away');
});

test('pauses: edit, remove (counts as work again), open pause; work hours stop registering outside them', () => {
  fresh();
  addSpan(0, 120, { title: 'Alpha', host: 'a.example.com' });
  db.run("INSERT INTO afk (start_ms, end_ms, reden) VALUES (?, ?, 'inactief')", T0 + 30 * MIN, T0 + 60 * MIN);
  let d = api.call('dag', { date: DATE });
  assert.equal(d.pauzes.length, 1);
  const werk = () => api.call('dag', { date: DATE }).blokken.reduce((n, b) => n + b.seconds, 0);
  assert.equal(werk(), 90 * 60);
  api.call('pauzeAanpassen', { oudStart: T0 + 30 * MIN, oudEnd: T0 + 60 * MIN, start: T0 + 40 * MIN, end: T0 + 50 * MIN });
  d = api.call('dag', { date: DATE });
  assert.deepEqual(d.pauzes.map((p) => [p.start, p.end]), [[T0 + 40 * MIN, T0 + 50 * MIN]]);
  assert.equal(werk(), 110 * 60, 'shortened pause gives the time back');
  api.call('pauzeWeg', { start: T0 + 40 * MIN, end: T0 + 50 * MIN });
  assert.equal(api.call('dag', { date: DATE }).pauzes.length, 0);
  assert.equal(werk(), 120 * 60);
  const k = api.call('klantMaken', { naam: 'Pauze BV', soort: 'klant' });
  api.call('toewijzen', { start: T0, end: T0 + 120 * MIN, klantId: k.id });
  assert.equal(werk(), 120 * 60, 'assigning a klant does not bring the removed pause back');
  api.call('pauzeStart', { vanaf: T0 + 100 * MIN });
  assert.ok(api.call('dag', { date: DATE }).pauzes.some((p) => p.open));
  api.call('pauzeStop', {});
  assert.ok(!api.call('dag', { date: DATE }).pauzes.some((p) => p.open));
  const wt = require('../src/tt/werktijd');
  const s = { werktijden: { aan: true, dagen: { 4: ['08:00', '18:00'] } } };
  assert.ok(wt.binnen(s, new Date(2026, 9, 29, 9, 0).getTime()));
  assert.ok(!wt.binnen(s, new Date(2026, 9, 29, 19, 0).getTime()));
  assert.ok(!wt.binnen(s, new Date(2026, 9, 31, 10, 0).getTime()));
  assert.ok(wt.binnen({ ...s, overwerkTot: new Date(2026, 9, 29, 23, 59).getTime() }, new Date(2026, 9, 29, 19, 0).getTime()));
  assert.ok(wt.binnen({}, new Date(2026, 9, 31, 3, 0).getTime()), 'off by default');
  const nieuw = { werktijden: { aan: true, werkdagen: [1, 2, 3, 4, 5], standaard: ['08:00', '17:00'], uitzonderingen: [{ dag: 5, van: '08:00', tot: '13:00' }, { dag: 3, vrij: true }] } };
  assert.ok(wt.binnen(nieuw, new Date(2026, 9, 29, 16, 30).getTime()), 'thursday normal hours');
  assert.ok(!wt.binnen(nieuw, new Date(2026, 9, 30, 14, 0).getTime()), 'friday exception ends at 13:00');
  assert.ok(!wt.binnen(nieuw, new Date(2026, 9, 28, 10, 0).getTime()), 'wednesday off');
  assert.deepEqual(wt.schoon({ aan: true, dagen: { 1: ['08:00', '18:00'], 2: ['08:00', '18:00'], 5: ['08:00', '14:00'] } }).uitzonderingen, [{ dag: 5, van: '08:00', tot: '14:00', vrij: false }], 'old format is read back as days plus exceptions');
});

test('presence: a call in Teams (microphone in use) or Teams in front counts as present', () => {
  const { createPresence, micInUse } = require('../src/tt/presence');
  const out = 'HKEY_CURRENT_USER\\x\\microphone\\MSTeams_8wekyb3d8bbwe\r\n    LastUsedTimeStop    REG_QWORD    0x0\r\n\r\nHKEY_CURRENT_USER\\x\\microphone\\NonPackaged\\C:#Program Files#Zoom#zoom.exe\r\n    LastUsedTimeStop    REG_QWORD    0x1dd62c81614af60\r\n';
  assert.deepEqual(micInUse(out), ['msteams_8wekyb3d8bbwe']);
  let fg = { app: 'code.exe' };
  const p = createPresence({ activeApp: () => fg, platform: 'win32', run: (cmd, args, opt, cb) => cb(null, out) });
  p.aanwezig(['ms-teams']);
  assert.equal(p.aanwezig(['ms-teams']), true, 'microphone used by Teams');
  const q = createPresence({ activeApp: () => fg, platform: 'win32', run: (cmd, args, opt, cb) => cb(null, '') });
  q.aanwezig(['ms-teams']);
  assert.equal(q.aanwezig(['ms-teams']), false);
  fg = { app: 'ms-teams.exe' };
  assert.equal(q.aanwezig(['ms-teams'], 600), true, 'Teams in front');
  assert.equal(q.aanwezig(['ms-teams'], 3 * 3600), false, 'but not for hours on end');
});

test('export for Gripp: one line per day per klant, rounded to quarters with the 2-minute rule, only confirmed days', () => {
  fresh();
  addSpan(0, 17, { title: 'Alpha', host: 'a.example.com' });
  addSpan(30, 48, { title: 'Beta', host: 'b.example.com' });
  const k = api.call('klantMaken', { naam: 'Kwartier BV', soort: 'klant' });
  const d = api.call('dag', { date: DATE });
  for (const b of d.blokken) api.call('toewijzen', { start: b.start, end: b.end, klantId: k.id });
  assert.equal(api.call('exportGripp', { date: DATE, alleenBevestigd: true }).rijen.length, 0);
  api.call('bevestigDag', { date: DATE });
  const r = api.call('exportGripp', { date: DATE, alleenBevestigd: true }).rijen;
  assert.equal(r.length, 1);
  assert.equal(r[0].klant, 'Kwartier BV');
  const wt = require('../src/tt/werktijd');
  assert.deepEqual([15, 17, 18, 92, 93, 1].map((m) => wt.kwartierMinuten(m * 60)), [15, 15, 30, 90, 105, 0]);
  assert.equal(r[0].kwartieren * 15, wt.kwartierMinuten(35 * 60));
});

test('confirming a quarter block that does not match an exact block uses the given klant', () => {
  fresh();
  addSpan(0, 40, { title: 'Alpha', host: 'a.example.com' });
  const k = api.call('klantMaken', { naam: 'Kwartier Bevestig BV', soort: 'klant' });
  assert.throws(() => api.call('bevestigBlok', { start: T0 + 15 * MIN, end: T0 + 30 * MIN }), /geen klant/);
  api.call('bevestigBlok', { start: T0 + 15 * MIN, end: T0 + 30 * MIN, klantId: k.id });
  const b = api.call('dag', { date: DATE }).blokken.find((x) => x.start === T0 + 15 * MIN);
  assert.ok(b && b.klantId === k.id && b.status === 'bevestigd');
});


