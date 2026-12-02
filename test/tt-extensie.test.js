'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const webhook = require('../src/tt/webhook');
const { BROWSER } = require('../src/tt/capture');

const EXT = path.join(__dirname, '..', 'src', 'tt', 'ui', 'extensie');

/** The extension's service worker with a fake chrome; returns what it sends when the window is (not) in front. */
async function run(win, ua = 'Chrome/140') {
  const sent = []; let first = null;
  const on = (keep) => ({ addListener: (f) => { if (keep) first = f; } });
  const chrome = { runtime: { getManifest: () => ({ version: '1.0.0' }), onStartup: on(), onInstalled: on(true) }, tabs: { onActivated: on(), onUpdated: on() },
    windows: { WINDOW_ID_NONE: -1, onFocusChanged: on(), getLastFocused: async () => win }, alarms: { create() {}, onAlarm: on() }, action: { setTitle() {} } };
  vm.runInNewContext(fs.readFileSync(path.join(EXT, 'background.js'), 'utf8'), { chrome, navigator: { userAgent: ua }, URL, fetch: async (u, o) => { sent.push(JSON.parse(o.body)); return { ok: true }; } });
  await first();
  return sent;
}

test('extension: only the origin of the active tab, only while the window is in front', async () => {
  const tabs = [{ active: false, url: 'https://a.example/' }, { active: true, url: 'https://b.example/pad?geheim=1', title: 'x' }];
  assert.deepEqual(await run({ focused: true, tabs }), [{ url: 'https://b.example', browser: 'chromium', versie: '1.0.0' }]);
  assert.deepEqual(await run({ focused: false, tabs }), []);
  assert.deepEqual(await run({ focused: true, tabs: [{ active: true, url: 'chrome://settings/' }] }, 'Chrome/140 Edg/140'), [{ url: '', browser: 'edge', versie: '1.0.0' }]);
});

test('extension: the files are complete and every manifest reference exists', () => {
  const m = JSON.parse(fs.readFileSync(path.join(EXT, 'manifest.json'), 'utf8'));
  assert.deepEqual(m.host_permissions, [`http://127.0.0.1:${webhook.PORT}/*`]);
  for (const f of [m.background.service_worker, ...Object.values(m.icons)]) assert.ok(fs.existsSync(path.join(EXT, f)), f);
});

test('listener: takes a report from an extension, refuses a website', async () => {
  const got = [];
  const s = webhook.start((t) => got.push(t), 7699);
  await new Promise((r) => s.once('listening', r));
  const post = (origin) => fetch('http://127.0.0.1:7699/api/web/heartbeat', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://b.example', browser: 'edge', versie: '1.0.0' }) });
  assert.equal((await post('chrome-extension://abcdefghijklmnop')).status, 200);
  assert.equal((await post('https://kwaad.example')).status, 403);
  s.close();
  assert.equal(got.length, 1);
  assert.equal(got[0].browser, 'edge');
});

test('browsers on Windows and Mac are recognised', () => {
  for (const b of ['chrome.exe', 'msedge.exe', 'Google Chrome', 'Microsoft Edge']) assert.ok(BROWSER.test(b), b);
  for (const b of ['AIO Dashboard', 'code.exe']) assert.ok(!BROWSER.test(b), b);
});
