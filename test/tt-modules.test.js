'use strict';
// Guards against a module that is required but missing (the Electron-only files cannot be loaded in plain Node).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..', 'src');

function relativeRequires(file) {
  const src = fs.readFileSync(file, 'utf8');
  return [...src.matchAll(/require\('(\.{1,2}\/[^']+)'\)/g)].map((m) => m[1]);
}

test('every relative require in src/ resolves to a file', () => {
  const missing = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (e.name !== 'assets') walk(p); continue; }
      if (!/\.js$/.test(e.name) || p.includes(path.join('tt', 'ui'))) continue;
      for (const rel of relativeRequires(p)) {
        const target = path.resolve(path.dirname(p), rel);
        if (![target, target + '.js', path.join(target, 'index.js')].some((c) => fs.existsSync(c) && fs.statSync(c).isFile())) missing.push(`${path.relative(root, p)} -> ${rel}`);
      }
    }
  };
  walk(root);
  assert.deepEqual(missing, []);
});

test('the engine modules load in plain Node (everything except the Electron wrappers)', () => {
  for (const m of ['db', 'features', 'learn', 'blocks', 'capture', 'api', 'export', 'import', 'webhook']) {
    assert.doesNotThrow(() => require(`../src/tt/${m}`), m);
  }
});
