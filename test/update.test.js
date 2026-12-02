'use strict';

const test = require('node:test');
const assert = require('node:assert');
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { newer, pick, download } = require('../src/update');

const rel = { files: [
  { file: 'AIO Dashboard Setup 4.20.0.exe', kind: 'windows', version: '4.20.0', size: 6 },
  { file: 'AIO Dashboard Setup 4.20.0.intunewin', kind: 'intune', version: '4.20.0' },
  { file: 'AIO-Dashboard-4.20.0-mac-arm64.zip', kind: 'mac-arm64', version: '4.20.0' },
  { file: 'AIO Dashboard Setup 4.19.0.exe', kind: 'windows', version: '4.19.0' },
] };

test('version compare and pick per platform', () => {
  assert.ok(newer('4.20.0', '4.19.9'));
  assert.ok(newer('4.19.10', '4.19.9'));
  assert.ok(!newer('4.19.0', '4.19.0'));
  assert.ok(!newer('4.18.5', '4.19.0'));
  assert.strictEqual(pick(rel, '4.19.0', 'win32', 'x64').file, 'AIO Dashboard Setup 4.20.0.exe');
  assert.strictEqual(pick(rel, '4.19.0', 'darwin', 'arm64').file, 'AIO-Dashboard-4.20.0-mac-arm64.zip');
  assert.strictEqual(pick(rel, '4.19.0', 'darwin', 'x64'), null);
  assert.strictEqual(pick(rel, '4.20.0', 'win32', 'x64'), null);
  assert.strictEqual(pick(null, '4.19.0', 'win32', 'x64'), null);
});

test('download uses the session token and refuses the login redirect', async () => {
  const srv = http.createServer((req, res) => {
    if (req.headers.authorization !== 'Bearer goed') { res.writeHead(302, { location: '/' }); return res.end(); }
    res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': 6 });
    res.end('MZ1234');
  });
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  const server = () => `http://127.0.0.1:${srv.address().port}`;
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'aio-upd-'));
  try {
    const seen = [];
    const out = await download({ server, token: () => 'goed' }, rel.files[0], dir, (p) => seen.push(p));
    assert.strictEqual(fs.readFileSync(out, 'utf8'), 'MZ1234');
    assert.strictEqual(seen[seen.length - 1], 1);
    await assert.rejects(download({ server, token: () => 'fout' }, rel.files[0], dir), /Download mislukt \(302\)/);
  } finally { srv.close(); fs.rmSync(dir, { recursive: true, force: true }); }
});
