'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createApp } = require('../src/app');
const totp = require('../src/totp');

async function start() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aio-cloud-'));
  const srv = http.createServer(createApp({ dataDir: dir, webDir: path.join(__dirname, '..', 'web') }));
  await new Promise((r) => srv.listen(0, r));
  const base = `http://127.0.0.1:${srv.address().port}`;
  const call = async (method, p, { body, token, cookie } = {}) => {
    const headers = {};
    if (body) headers['content-type'] = 'application/json';
    if (token) headers.authorization = 'Bearer ' + token;
    if (cookie) { headers.cookie = cookie; headers.origin = base; }
    const r = await fetch(base + p, { method, headers, body: body ? JSON.stringify(body) : undefined, redirect: 'manual' });
    const text = await r.text();
    let data = null; try { data = JSON.parse(text); } catch (_) { data = text; }
    return { status: r.status, data, cookie: (r.headers.get('set-cookie') || '').split(';')[0] };
  };
  const code = () => fs.readFileSync(path.join(dir, 'setup-code.txt'), 'utf8').trim();
  return { srv, call, dir, code };
}

test('totp: codes match the RFC 6238 test vector and are accepted one step either way', () => {
  const secret = totp.base32(Buffer.from('12345678901234567890'));
  assert.equal(totp.code(secret, 59000), '287082');                 // RFC 6238 SHA1 vector (8 digits 94287082)
  const now = 1793500000000;
  assert.ok(totp.verify(secret, totp.code(secret, now - 30000), now) > 0);
  assert.equal(totp.verify(secret, totp.code(secret, now - 120000), now), -1);
  assert.equal(totp.verify(secret, 'abc', now), -1);
});

test('accounts, username login, API keys for workplaces, sync, colours, admin management', async () => {
  const { srv, call, code } = await start();
  try {
    assert.equal((await call('GET', '/api/setup')).data.needsFirstUser, true);
    assert.equal((await call('GET', '/api/me')).status, 401, 'nothing without login');
    assert.equal((await call('POST', '/api/setup', { body: { code: 'fout', email: 'a@b.nl', password: 'heel-geheim-123' } })).status, 403, 'setup code required');
    assert.equal((await call('POST', '/api/setup', { body: { code: code(), email: 'Jan@Example.com', password: 'kort' } })).status, 400, 'short password refused');
    const ok = await call('POST', '/api/setup', { body: { code: code(), name: 'Jan', username: 'Jan', email: 'Jan@Example.com', password: 'heel-geheim-123' } });
    assert.equal(ok.status, 200);
    assert.equal((await call('POST', '/api/setup', { body: { email: 'x@y.nl', password: 'heel-geheim-123' } })).status, 403, 'only once');

    // web login with email or username
    assert.equal((await call('POST', '/api/auth/login', { body: { login: 'jan', password: 'fout-wachtwoord' } })).status, 401);
    const web = await call('POST', '/api/auth/login', { body: { login: 'JAN', password: 'heel-geheim-123' } });
    assert.equal(web.status, 200);
    assert.equal((await call('POST', '/api/auth/login', { body: { login: 'jan@example.com', password: 'heel-geheim-123' } })).status, 200);
    const cookie = web.cookie;

    // API keys: made on the website, used by the app; the key is shown once
    const k = (await call('POST', '/api/keys', { cookie, body: { name: 'Kantoor' } })).data;
    assert.match(k.key, /^aio_[0-9a-f]{8}_/);
    assert.equal((await call('GET', '/api/keys', { cookie })).data[0].key, undefined, 'never listed again');
    assert.equal((await call('POST', '/api/auth/key', { body: { key: 'aio_fout', device: { id: 'x' } } })).status, 401);
    const a = (await call('POST', '/api/auth/key', { body: { key: k.key, device: { id: 'pc-a', name: 'Kantoor', platform: 'win32' } } })).data;
    const b = (await call('POST', '/api/auth/key', { body: { key: k.key, device: { id: 'mac-b', name: 'MacBook', platform: 'darwin' } } })).data;
    assert.ok(a.token && b.token);
    assert.notEqual(a.device.color, b.device.color, 'each workplace gets its own colour');
    assert.equal((await call('GET', '/api/keys', { cookie })).data[0].werkplekken, 2);

    // configuration and FocusTrack between the two
    const put = await call('PUT', '/api/config', { token: a.token, body: { data: { version: 1, settings: {}, services: [{ id: 's1', name: 'WhatsApp', icon: 'data:image/png;base64,AAAA' }] } } });
    assert.equal(put.data.rev, 1);
    assert.equal((await call('GET', '/api/config', { token: b.token })).data.data.services[0].icon, 'data:image/png;base64,AAAA', 'service icons travel with the configuration');
    assert.equal((await call('GET', '/api/config?since=1', { token: b.token })).status, 304);
    const today = new Date().toLocaleDateString('sv-SE');
    const T = (() => { const d = new Date(); d.setHours(9, 0, 0, 0); return d.getTime(); })();   // 09:00 today: stable whatever time the tests run
    await call('PUT', '/api/ft/blob', { token: a.token, body: { kind: 'state', hash: 'h1', data: { format: 'aio-focustrack', klanten: [] } } });
    await call('PUT', '/api/ft/blob', { token: a.token, body: { kind: 'day', key: today, hash: 'd1', data: { format: 'aio-focustrack', version: 1, device: { id: 'pc-a' }, date: today, spans: [{ start_ms: T, end_ms: T + 3600000, exe: 'chrome.exe', title: 'RMM' }], afk: [{ start_ms: T + 600000, end_ms: T + 1200000 }] } } });
    const ch = await call('GET', '/api/ft/changes?since=0', { token: b.token });
    assert.equal(ch.data.items.length, 2);
    assert.equal((await call('GET', '/api/ft/changes?since=0', { token: a.token })).data.items.length, 0);
    const day = (await call('GET', '/api/ft/day?date=' + today, { cookie })).data;
    assert.equal(day.werkplekken[0].hours, 0.83);
    assert.equal(day.werkplekken[0].blokken.length, 2, 'the idle time splits the hour');
    assert.equal(day.werkplekken[0].wat[0].label, 'chrome');

    const tt = async (name, args) => (await call('POST', '/api/tt/' + name, { cookie, body: { args } }));
    const wd = (await tt('dag', { date: today })).data.value;
    assert.equal(wd.blokken.length, 2, 'the website computes the same day from the workplaces');
    assert.equal((await tt('instellingWijzig', { actief: false })).status, 400, 'pc settings stay on the pc');
    assert.equal((await call('POST', '/api/tt/dag', { token: a.token, body: { args: { date: today } } })).status, 403);
    const before = (await call('GET', '/api/ft/changes?since=' + ch.data.next, { token: b.token })).data.items.length;
    await tt('toewijzen', { start: wd.blokken[0].start, end: wd.blokken[0].end, nieuweKlant: 'Acme' });
    const back = (await call('GET', '/api/ft/changes?since=' + ch.data.next, { token: b.token })).data.items;
    const webState = back.find((i) => i.device === 'web' && i.kind === 'state');
    assert.ok(before <= back.length && webState);
    assert.ok(webState.data.overrides.length >= 1, 'an assignment made on the website reaches the workplaces');
    assert.equal((await tt('dag', { date: today })).data.value.blokken[0].klantNaam, 'Acme');
    const page = await call('GET', '/focustrack/', { cookie });
    assert.equal(page.status, 200);
    assert.match(page.data, /web-focustrack\.js/);
    assert.notEqual((await call('GET', '/focustrack/')).status, 200, 'FocusTrack on the website needs a login');

    // colours; a removed workplace is signed out
    await call('PATCH', '/api/devices/mac-b', { cookie, body: { color: '#123456' } });
    assert.equal((await call('GET', '/api/devices', { cookie })).data.find((d) => d.id === 'mac-b').color, '#123456');
    await call('DELETE', '/api/devices/mac-b', { cookie });
    assert.equal((await call('GET', '/api/me', { token: b.token })).status, 401);

    // deleting the key disconnects the workplaces that used it
    await call('DELETE', '/api/keys/' + k.id + '?prefix=' + k.prefix, { cookie });
    assert.equal((await call('GET', '/api/me', { token: a.token })).status, 401);

    // administrators create and manage accounts; nobody registers themselves
    assert.equal((await call('POST', '/api/admin/users', { cookie, body: { email: 'collega@example.com', username: 'Jan', password: 'ook-heel-geheim' } })).status, 409, 'username taken');
    await call('POST', '/api/admin/users', { cookie, body: { email: 'collega@example.com', username: 'collega', password: 'ook-heel-geheim', name: 'Collega', require2fa: true } });
    const users = (await call('GET', '/api/admin/users', { cookie })).data;
    const col = users.find((u) => u.username === 'collega');
    assert.equal(col.totp_required, true);
    const cw = (await call('POST', '/api/auth/login', { body: { login: 'collega', password: 'ook-heel-geheim' } })).cookie;
    assert.equal((await call('GET', '/api/admin/users', { cookie: cw })).status, 403);
    const forced = await call('GET', '/api/overview', { cookie: cw });
    assert.equal(forced.status, 403);
    assert.equal(forced.data.setup2fa, true, 'must set up two-step verification first');

    // the user sets it up; from then on login needs the code
    const s = (await call('POST', '/api/2fa/setup', { cookie: cw })).data;
    assert.match(s.uri, /^otpauth:\/\/totp\//);
    assert.equal((await call('POST', '/api/2fa/enable', { cookie: cw, body: { code: '000000' } })).status, 400);
    assert.equal((await call('POST', '/api/2fa/enable', { cookie: cw, body: { code: totp.code(s.secret) } })).status, 200);
    assert.equal((await call('GET', '/api/overview', { cookie: cw })).status, 200);
    const step1 = await call('POST', '/api/auth/login', { body: { login: 'collega', password: 'ook-heel-geheim' } });
    assert.equal(step1.status, 401);
    assert.equal(step1.data.need2fa, true);
    assert.equal((await call('POST', '/api/auth/login', { body: { login: 'collega', password: 'ook-heel-geheim', code: totp.code(s.secret) } })).status, 401, 'a code works once');
    const later = totp.code(s.secret, Date.now() + 30000);
    assert.equal((await call('POST', '/api/auth/login', { body: { login: 'collega', password: 'ook-heel-geheim', code: later } })).status, 200);
    assert.equal((await call('POST', '/api/2fa/disable', { cookie: cw, body: { password: 'ook-heel-geheim' } })).status, 403, 'required by the administrator');

    // administrator changes email/username, resets 2FA, blocks
    const p = await call('PATCH', '/api/admin/users/' + col.id, { cookie, body: { email: 'nieuw@example.com', username: 'nieuw', reset2fa: true } });
    assert.equal(p.data.email, 'nieuw@example.com');
    assert.equal(p.data.totp_on, false);
    await call('PATCH', '/api/admin/users/' + col.id, { cookie, body: { disabled: true } });
    assert.equal((await call('POST', '/api/auth/login', { body: { login: 'nieuw', password: 'ook-heel-geheim' } })).status, 401, 'blocked');
    const me = (await call('GET', '/api/me', { cookie })).data.user;
    assert.equal((await call('PATCH', '/api/admin/users/' + me.id, { cookie, body: { admin: false } })).status, 400, 'cannot demote yourself');

    assert.notEqual((await call('GET', '/downloads/x.exe')).status, 200, 'downloads need a login');
    assert.equal((await call('POST', '/api/auth/logout', { cookie, body: {} })).status, 200);
    assert.equal((await call('GET', '/api/overview', { cookie })).status, 401);
  } finally { srv.close(); }
});

test('too many wrong passwords lock that address for a while', async () => {
  const { srv, call, code } = await start();
  try {
    await call('POST', '/api/setup', { body: { code: code(), email: 'a@b.nl', password: 'heel-geheim-123' } });
    for (let i = 0; i < 8; i++) await call('POST', '/api/auth/login', { body: { login: 'a@b.nl', password: 'fout' } });
    assert.equal((await call('POST', '/api/auth/login', { body: { login: 'a@b.nl', password: 'heel-geheim-123' } })).status, 429);
  } finally { srv.close(); }
});

test('integration keys (Claude Chat): read or write FocusTrack, nothing else', async () => {
  const { srv, call, code } = await start();
  try {
    await call('POST', '/api/setup', { body: { code: code(), name: 'Jan', username: 'jan', email: 'jan@example.com', password: 'heel-geheim-123' } });
    const cookie = (await call('POST', '/api/auth/login', { body: { login: 'jan', password: 'heel-geheim-123' } })).cookie;
    const read = (await call('POST', '/api/keys', { cookie, body: { name: 'Claude Chat', scope: 'read' } })).data;
    const write = (await call('POST', '/api/keys', { cookie, body: { scope: 'write' } })).data;
    const app = (await call('POST', '/api/keys', { cookie, body: { name: 'Pc' } })).data;
    assert.equal(read.scope, 'read');
    assert.equal(write.name, 'Claude Chat');
    assert.equal((await call('GET', '/api/keys', { cookie })).data.find((k) => k.id === read.id).scope, 'read');

    // used directly as Bearer token
    assert.equal((await call('GET', '/api/me', { token: read.key })).status, 200);
    assert.equal((await call('POST', '/api/tt/status', { token: read.key, body: {} })).status, 200);
    assert.equal((await call('POST', '/api/tt/week', { token: read.key, body: { args: { date: '2026-11-20' } } })).status, 200);
    assert.equal((await call('GET', '/api/ft/day?date=2026-11-20', { token: read.key })).status, 200);
    // read key may not write; write key may
    const w1 = await call('POST', '/api/tt/klantMaken', { token: read.key, body: { args: { naam: 'Test BV', soort: 'klant' } } });
    assert.equal(w1.status, 403);
    assert.match(w1.data.error, /alleen lezen/);
    assert.equal((await call('POST', '/api/tt/klantMaken', { token: write.key, body: { args: { naam: 'Test BV', soort: 'klant' } } })).status, 200);
    // never settings, wiping, sync or account management
    for (const name of ['instellingWijzig', 'wisData', 'syncNu', 'grippInstellen', 'pauzeStart']) {
      assert.equal((await call('POST', '/api/tt/' + name, { token: write.key, body: {} })).status, 403, name);
    }
    assert.equal((await call('GET', '/api/keys', { token: write.key })).status, 403);
    assert.equal((await call('POST', '/api/keys', { token: write.key, body: {} })).status, 403);
    assert.equal((await call('GET', '/api/config', { token: write.key })).status, 403);
    assert.equal((await call('POST', '/api/auth/logout', { token: write.key })).status, 403);
    // an integration key cannot become a workplace, an app key is no integration key
    assert.equal((await call('POST', '/api/auth/key', { body: { key: read.key, device: { id: 'x1', name: 'X' } } })).status, 401);
    assert.equal((await call('POST', '/api/tt/status', { token: app.key, body: {} })).status, 401);
    assert.match((await call('POST', '/api/tt/status', { token: app.key, body: {} })).data.error, /werkplek-sleutel/);
    // revoking the key ends access at once; it can be restored for 7 days
    assert.equal((await call('DELETE', '/api/keys/' + read.id, { cookie })).status, 404, 'no prefix, no revoke');
    assert.equal((await call('GET', '/api/me', { token: read.key })).status, 200);
    assert.equal((await call('DELETE', '/api/keys/' + read.id + '?prefix=' + read.prefix, { cookie })).status, 200);
    const r401 = await call('GET', '/api/me', { token: read.key });
    assert.equal(r401.status, 401);
    assert.match(r401.data.error, /ingetrokken/);
    assert.ok((await call('GET', '/api/keys', { cookie })).data.find((k) => k.id === read.id).revoked);
    assert.equal((await call('POST', '/api/keys/' + read.id + '/restore', { cookie, body: { prefix: read.prefix } })).status, 200);
    assert.equal((await call('GET', '/api/me', { token: read.key })).status, 200);
    // a stale page that only knows an old id never revokes a newer key with that id
    assert.equal((await call('DELETE', '/api/keys/' + write.id + '?prefix=deadbeef', { cookie })).status, 404);
    assert.equal((await call('GET', '/api/me', { token: write.key })).status, 200);
    assert.equal((await call('POST', '/api/keys', { cookie, body: { scope: 'admin' } })).status, 400);
    assert.equal((await call('POST', '/api/keys', { cookie, body: { scope: 'werkplek' } })).data.scope, null);
    const ev = (await call('GET', '/api/keys/events', { cookie })).data;
    assert.ok(ev.some((e) => e.action === 'revoke' && e.prefix === read.prefix && /^web/.test(e.via)));
    assert.ok(ev.some((e) => e.action === 'revoke-refused'));
    assert.ok(ev.some((e) => e.action === 'restore'));
  } finally { srv.close(); }
});

test('integration keys: regelMaken, omschrijvingZetten, omschrijving in toewijzen and the Gripp export, clear errors', async () => {
  const { srv, call, code } = await start();
  try {
    await call('POST', '/api/setup', { body: { code: code(), name: 'Jan', username: 'jan', email: 'jan@example.com', password: 'heel-geheim-123' } });
    const cookie = (await call('POST', '/api/auth/login', { body: { login: 'jan', password: 'heel-geheim-123' } })).cookie;
    const read = (await call('POST', '/api/keys', { cookie, body: { scope: 'read' } })).data.key;
    const key = (await call('POST', '/api/keys', { cookie, body: { scope: 'write' } })).data.key;
    const tt = async (name, args, token = key) => call('POST', '/api/tt/' + name, { token, body: { args } });

    // what a key may call, with args
    const f = (await tt('functies', {})).data.value;
    assert.ok(f.find((x) => x.naam === 'regelMaken' && /zin/.test(x.args) && x.schrijft));
    assert.ok(!(await tt('functies', {}, read)).data.value.some((x) => x.naam === 'regelMaken'));
    assert.equal((await tt('regelMaken', { zin: 'abc', klantId: 1 }, read)).status, 403);

    const klant = (await tt('klantMaken', { naam: 'Northwind', soort: 'klant' })).data.value;

    // missing / unknown args say which, instead of "Er ging iets mis"
    let r = await tt('regelMaken', { klantId: klant.id });
    assert.equal(r.status, 400);
    assert.match(r.data.error, /ontbreekt: zin/);
    r = await tt('toewijzen', { start: 1, end: 2, klant: klant.id });
    assert.equal(r.status, 400);
    assert.match(r.data.error, /ontbreekt: klantId\|soort\|nieuweKlant; onbekend: klant/);
    r = await tt('toewijzen', { start: 1, end: 2, klantId: 9999 });
    assert.equal(r.status, 400);
    assert.equal(r.data.error, 'Klant niet gevonden');
    assert.match((await tt('regelMaken', { zin: 'x', klantId: klant.id })).data.error, /minstens 3/);

    // a phrase rule by hand, undoable
    r = await tt('regelMaken', { zin: 'NORTHWIND-PC016', klantId: klant.id });
    assert.equal(r.status, 200);
    assert.equal(r.data.value.regel.feature, 'zin:northwind-pc016');
    assert.equal(r.data.value.regel.bron, 'handmatig');
    assert.ok(r.data.value.ongedaanId);
    let regels = (await tt('regels', { klantId: klant.id })).data.value.regels;
    assert.deepEqual(regels.map((x) => x.zin), ['titel bevat "northwind-pc016"']);
    assert.equal((await tt('ongedaan', { id: r.data.value.ongedaanId })).status, 200);
    assert.equal((await tt('regels', { klantId: klant.id })).data.value.regels.length, 0, 'undo removes the new rule');
    assert.equal((await tt('regelMaken', { zin: 'host:portal.northwind.nl', klantId: klant.id, gewicht: 6 })).data.value.regel.feature, 'host:portal.northwind.nl');

    // a description for written time goes into the Gripp export instead of the automatic labels
    assert.equal((await tt('tijdSchrijven', { date: '2026-11-19', van: '13:00', tot: '13:15', klantId: klant.id })).status, 200);
    const auto = (await tt('exportGripp', { date: '2026-11-19' })).data.value.rijen;
    assert.equal(auto.length, 1);
    r = await tt('omschrijvingZetten', { date: '2026-11-19', van: '13:00', tot: '13:15', tekst: 'Controle camerabeelden NORTHWIND-PC016' });
    assert.equal(r.status, 200);
    assert.equal((await tt('exportGripp', { date: '2026-11-19' })).data.value.rijen[0].omschrijving, 'Controle camerabeelden NORTHWIND-PC016');
    const blok = (await tt('dag', { date: '2026-11-19' })).data.value.blokken[0];
    assert.equal(blok.omschrijving, 'Controle camerabeelden NORTHWIND-PC016');
    await tt('ongedaan', { id: r.data.value.ongedaanId });
    assert.equal((await tt('exportGripp', { date: '2026-11-19' })).data.value.rijen[0].omschrijving, auto[0].omschrijving, 'undo brings the old text back');
    assert.match((await tt('omschrijvingZetten', { date: '2026-11-19', van: '13:00', tot: '13:15' })).data.error, /ontbreekt: tekst\|omschrijving/);

    // toewijzen with omschrijving: one undo takes back both
    r = await tt('toewijzen', { start: blok.start, end: blok.end, klantId: klant.id, leer: false, omschrijving: 'Camerabeelden' });
    assert.equal(r.status, 200);
    assert.equal((await tt('dag', { date: '2026-11-19' })).data.value.blokken[0].omschrijving, 'Camerabeelden');
    await tt('ongedaan', { id: r.data.value.ongedaanId });
    assert.equal((await tt('dag', { date: '2026-11-19' })).data.value.blokken[0].omschrijving, '');
  } finally { srv.close(); }
});

test('focustrack: a zin rule recognises a device name in a title', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ft-zin-'));
  const db = require('../../src/tt/db');
  const { Model } = require('../../src/tt/learn');
  db.open(path.join(dir, 't.db'));
  try {
    for (let i = 0; i < 30; i++) db.run("INSERT INTO klant (naam, soort, gemaakt_ms) VALUES (?, 'klant', 0)", 'Klant ' + i);     // about as many as in real use
    const id = Number(db.run("INSERT INTO klant (naam, soort, gemaakt_ms) VALUES ('Contoso', 'klant', 0)").lastInsertRowid);
    const m = new Model();
    const ctx = { exe: 'ncplayer.exe', title: 'tab-pos1 Verbonden fps:5*' };
    assert.notEqual(m.classify(ctx).klantId, id);
    m.addRule('zin:tab-pos1', id, 8, 'handmatig');
    const c = m.classify(ctx);
    assert.equal(c.klantId, id);
    assert.equal(c.status, 'auto');
    assert.equal(c.reden, 'titel bevat "tab-pos1"');
    assert.notEqual(m.classify({ exe: 'chrome.exe', title: 'tab-pos10 iets anders' }).klantId, id, 'whole words only');
  } finally { db.close(); }
});

test('the browser extension is a valid zip, and needs a login', async () => {
  const { zip } = require('../src/zip');
  const { srv, call } = await start();
  try { assert.equal((await call('GET', '/focustrack/extensie.zip')).status, 302); } finally { srv.close(); }
  const dir = path.join(require('fs').existsSync(path.join(__dirname, '..', 'ft', 'ui')) ? path.join(__dirname, '..', 'ft', 'ui') : path.join(__dirname, '..', '..', 'src', 'tt', 'ui'), 'extensie');
  const buf = zip(dir, 'x');
  assert.equal(buf.readUInt32LE(0), 0x04034b50);
  assert.equal(buf.readUInt16LE(buf.length - 12), fs.readdirSync(dir).length);
});
