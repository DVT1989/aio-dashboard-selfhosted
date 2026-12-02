'use strict';
// The desktop side of AIO Cloud (src/cloud.js + the FocusTrack cloud sync) against the real server (server/src/app.js).
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const os = require('os');
const fs = require('fs');
const path = require('path');
const { createApp } = require('../server/src/app');
const { Cloud } = require('../src/cloud');
const db = require('../src/tt/db');
const sync = require('../src/tt/sync');
const api = require('../src/tt/api');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'aiocloud-'));
const MIN = 60000;
const T0 = new Date(2026, 9, 29, 9, 0, 0).getTime();
const DATE = '2026-10-29';

test('two workplaces share configuration and FocusTrack through the server, each with its own colour', async () => {
  const data = tmp();
  const srv = http.createServer(createApp({ dataDir: data, webDir: path.join(__dirname, '..', 'server', 'web') }));
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const server = `http://127.0.0.1:${srv.address().port}`;
  try {
    const code = fs.readFileSync(path.join(data, 'setup-code.txt'), 'utf8').trim();
    const r = await fetch(server + '/api/setup', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ code, email: 'jan@example.com', password: 'heel-geheim-123' }) });
    assert.equal(r.status, 200);

    // an API key, made on the website
    const web = await fetch(server + '/api/auth/login', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ login: 'jan@example.com', password: 'heel-geheim-123' }) });
    const cookie = web.headers.get('set-cookie').split(';')[0];
    const { key } = await (await fetch(server + '/api/keys', { method: 'POST', headers: { 'content-type': 'application/json', cookie, origin: server }, body: JSON.stringify({ name: 'test' }) })).json();

    const a = new Cloud({ userDataDir: tmp(), version: '9.9.9' });
    const b = new Cloud({ userDataDir: tmp(), version: '9.9.9' });
    await assert.rejects(a.connect({ server, key: 'aio_fout', deviceId: 'pc-a' }), /onbekend|ingetrokken/i);
    await a.connect({ server, key, deviceId: 'pc-a' });
    await b.connect({ server, key, deviceId: 'pc-b' });
    assert.ok(a.active() && b.active());
    assert.equal(a.status().devices.length, 1);
    await a.refreshDevices();
    const colours = a.status().devices.map((d) => d.color);
    assert.equal(new Set(colours).size, 2, 'every workplace its own colour');

    // configuration: A pushes, B pulls; B keeps which service it has open
    const cfgA = { version: 1, settings: { activeServiceId: 's1', accent: '#ff0000' }, services: [{ id: 's1', name: 'WhatsApp' }, { id: 's2', name: 'RMM' }] };
    assert.equal(await a.pushConfig(cfgA), true);
    assert.equal(await a.pushConfig({ ...cfgA, settings: { ...cfgA.settings, activeServiceId: 's2' } }), false, 'opening another service is not a change worth sending');
    const next = await b.pullConfig({ settings: { activeServiceId: 'mine' }, services: [] });
    assert.equal(next.services.length, 2);
    assert.equal(next.settings.accent, '#ff0000');
    assert.equal(next.settings.activeServiceId, 'mine');
    assert.equal(await b.pullConfig(next), null, 'nothing new');
    assert.equal(await a.pullConfig(cfgA), null, 'A does not get its own save back');

    // the server leads: A's local file is deleted (AIO starts with an empty one) -> the services come back,
    // and the empty file is never sent over the account's services
    const empty = { version: 1, settings: { activeServiceId: null }, services: [] };
    await assert.rejects(a.pushConfig(empty), /Lege configuratie/);
    const back = await a.pullConfig(empty);
    assert.equal(back.services.length, 2, 'deleted local file restored from the server');
    a.queuePush({ ...cfgA, settings: { ...cfgA.settings, accent: '#00ff00' } });
    assert.equal(a.s.dirty, true, 'an unsent change is remembered');
    clearTimeout(a.pushTimer);
    assert.equal(await a.pullConfig({ ...cfgA, settings: { ...cfgA.settings, accent: '#00ff00' } }), null, 'it is sent first instead of being overwritten');
    assert.equal((await b.pullConfig(next)).settings.accent, '#00ff00');

    // FocusTrack: A records, B receives it under A's workplace
    db.open(path.join(tmp(), 'a.db')); api.state.model = null;
    const kid = Number(db.run("INSERT INTO klant (naam, soort, kleur, gemaakt_ms) VALUES ('Acme', 'klant', '#123456', ?)", Date.now()).lastInsertRowid);
    db.run("INSERT INTO rule (feature, klant_id, gewicht, actief, bron, gemaakt_ms) VALUES ('tenant:acme', ?, 8, 1, 'geleerd', ?)", kid, Date.now());
    db.run("INSERT INTO span (start_ms, end_ms, source, exe, title, device) VALUES (?, ?, 'win', 'chrome.exe', 'Acme tenant', '')", T0, T0 + 60 * MIN);
    assert.ok(await sync.publishCloud(a) >= 2, 'state and the day are sent');
    assert.equal(await sync.publishCloud(a), 0, 'nothing changed: nothing sent');
    db.close();

    db.open(path.join(tmp(), 'b.db')); api.state.model = null;
    db.run("INSERT INTO span (start_ms, end_ms, source, exe, title, device) VALUES (?, ?, 'win', 'outlook.exe', 'Mail', '')", T0 + 90 * MIN, T0 + 120 * MIN);
    let changed = 0;
    await b.pullFocusTrack((it) => { changed += sync.ingestCloudItem(it); });
    assert.ok(changed >= 2);
    assert.equal(db.one("SELECT COUNT(*) AS c FROM span WHERE device = 'pc-a'").c, 1);
    assert.ok(db.one("SELECT 1 AS x FROM klant WHERE naam = 'Acme'"));
    assert.equal(await b.pullFocusTrack(() => { throw new Error('should not be called'); }), 0);

    // the day shows which workplace did what, in that workplace's colour
    await b.refreshDevices();
    api.state.werkplekken = { mine: b.deviceId(), list: b.status().devices };
    api.state.version++;
    const dag = api.calls.dag({ date: DATE });
    assert.equal(dag.werkplekken.length, 2);
    const acme = dag.blokken.find((x) => x.werkplekken.some((w) => w.id === 'pc-a'));
    assert.equal(acme.werkplekken[0].id, 'pc-a');
    assert.equal(acme.werkplekken[0].kleur, b.status().devices.find((d) => d.id === 'pc-a').color);
    const mail = dag.blokken.find((x) => x !== acme);
    assert.equal(mail.werkplekken[0].deze, true, "B's own spans are this workplace");

    // colours can be changed from the app
    api.state.werkplekken.setColor = (id, color) => b.setDevice(id, { color });
    await api.calls.werkplekKleur({ id: 'pc-a', kleur: '#00aa00' });
    assert.equal(b.status().devices.find((d) => d.id === 'pc-a').color, '#00aa00');
    db.close();
    api.state.werkplekken = null;

    // signing out forgets the token
    await a.logout();
    assert.equal(a.active(), false);
    assert.equal(JSON.parse(fs.readFileSync(a.file, 'utf8')).token, undefined);
  } finally { srv.close(); }
});
