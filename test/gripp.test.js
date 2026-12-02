'use strict';

const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { createGripp } = require('../src/gripp');

test('gripp: token is kept, the test call sends it and reports klanten; a refused token is a clear error', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'gripp-'));
  const g = createGripp({ dir, safe: null });
  assert.deepEqual(g.status(), { aan: false, heeftToken: false, laatsteTest: null });
  g.set({ aan: true, token: '  abc123  ' });
  assert.equal(g.status().heeftToken, true);
  const orig = global.fetch;
  let seen = null;
  global.fetch = async (url, opt) => { seen = { url, auth: opt.headers.authorization, body: JSON.parse(opt.body) }; return { ok: true, status: 200, json: async () => [{ id: 1, result: { rows: [{}], count: 42 }, error: null }] }; };
  try {
    const r = await g.test();
    assert.equal(r.klanten, 42);
    assert.equal(seen.auth, 'Bearer abc123');
    assert.equal(seen.body[0].method, 'company.get');
    assert.equal(g.status().laatsteTest.klanten, 42);
    global.fetch = async () => ({ ok: false, status: 401, json: async () => ({}) });
    await assert.rejects(g.test(), /ongeldig/);
  } finally { global.fetch = orig; }
  g.set({ token: '' });
  assert.equal(g.status().heeftToken, false);
  await assert.rejects(g.test(), /Vul eerst/);
  fs.rmSync(dir, { recursive: true, force: true });
});
