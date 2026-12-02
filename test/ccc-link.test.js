'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createCccLink } = require('../src/ccc-link');

function fakeServer(jobs) {
  const results = [];
  const srv = http.createServer((req, res) => {
    let b = ''; req.on('data', (c) => { b += c; });
    req.on('end', () => {
      const j = b ? JSON.parse(b) : {}; req.url = req.url.replace(/^\/api/, '');
      const send = (o, st = 200) => { res.writeHead(st, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
      if (req.url === '/devices/agent/enroll') return j.code === 'GOED' && j.os === 'browser' && j.osName === 'AIO Dashboard' ? send({ deviceId: 'd1', token: 'tok', name: j.hostname }) : send({ error: 'Code onjuist' }, 400);
      if (req.headers.authorization !== 'Bearer tok') return send({}, 401);
      if (req.url === '/devices/agent/poll') return send({ jobs: jobs.splice(0) });
      if (req.url === '/devices/agent/result') { results.push(j); return send({ ok: true }); }
      send({ ok: true });
    });
  });
  return new Promise((r) => srv.listen(0, '127.0.0.1', () => r({ srv, results, url: `http://127.0.0.1:${srv.address().port}` })));
}

test('pair, tabs job, stop pauses, unpair', async () => {
  const jobs = [{ id: 'j1', type: 'browser', cmd: 'tabs', args: {} }];
  const { srv, results, url } = await fakeServer(jobs);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ccc-'));
  const bridge = {
    services: async () => [{ id: 'a', name: 'Mail', url: 'https://mail.example.com', wc: 1, active: true }, { id: 'focustrack', name: 'FocusTrack', url: 'focustrack://app', wc: null, active: false }],
    tools: {}, as: (fn) => fn(),
  };
  const states = [];
  const link = createCccLink({ dir, bridge, safeStorage: null, version: '4.38.0', onState: (s) => states.push(s), onHosts: () => {} });
  const bad = await link.pair(url, 'FOUT', 'x').catch((e) => e.message);
  assert.match(bad, /Code onjuist/);
  const st = await link.pair(url, 'GOED', 'AIO Dashboard');
  assert.equal(st.gekoppeld, true);
  for (let i = 0; i < 40 && !results.length; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(results[0].ok, true);
  assert.deepEqual(results[0].data.tabs.map((t) => [t.id, t.title, t.status]), [[1, 'Mail', 'complete'], [2, 'FocusTrack', 'niet geladen']]);
  // token is not stored in plain text with safeStorage; fallback is encoded, never the raw token on disk as such
  assert.ok(!fs.readFileSync(path.join(dir, 'ccc-link.json'), 'utf8').includes('"tok"'));
  assert.equal(link.stop().gepauzeerd, true);
  jobs.push({ id: 'j2', type: 'browser', cmd: 'tabs', args: {} });
  for (let i = 0; i < 40 && results.length < 2; i++) await new Promise((r) => setTimeout(r, 100));
  assert.equal(results[1].ok, false);
  assert.match(results[1].error, /gepauzeerd/);
  const after = await link.unpair();
  assert.equal(after.gekoppeld, false);
  srv.close(); srv.closeAllConnections && srv.closeAllConnections();
});
