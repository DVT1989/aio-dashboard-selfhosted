'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const os = require('os');
const fs = require('fs');
const path = require('path');
const db = require('../src/tt/db');
const F = require('../src/tt/features');
const { Model, suggest } = require('../src/tt/learn');
const { build } = require('../src/tt/blocks');

const fresh = () => { db.open(path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'tt-')), 't.db')); return new Model(); };
const mkKlant = (m, naam) => { db.run('INSERT INTO klant (naam, soort, kleur, gemaakt_ms) VALUES (?, ?, ?, ?)', naam, 'klant', '#123456', Date.now()); m.reload(); return m.klantByName(naam).id; };
const MIN = 60000;
const T0 = new Date(2026, 9, 29, 9, 0, 0).getTime();
const span = (startMin, endMin, ctx) => ({ start_ms: T0 + startMin * MIN, end_ms: T0 + endMin * MIN, ...ctx });

test('features: tenant from hosts, tokens without noise', () => {
  assert.equal(F.tenantOf('contoso-admin.sharepoint.com'), 'contoso');
  assert.equal(F.tenantOf('portal.acme.nl'), 'acme');
  assert.equal(F.tenantOf('mail.google.com'), '');
  assert.equal(F.tenantOf('contoso.atlassian.net'), 'contoso');
  assert.deepEqual(F.tokens('Ticket #2153 | Contoso printer - Google Chrome'), ['contoso', 'printer']);
  const f = F.contextFeatures({ exe: 'chrome.exe', title: 'Devices - Acme BV', host: 'www.rmm.acme.nl', service: 'RMM' });
  assert.ok(f.includes('host:rmm.acme.nl') && f.includes('tenant:acme') && f.includes('svc:rmm') && f.includes('tok:acme') && f.includes('app:chrome'));
});

test('bigrams only join words that really are neighbours', () => {
  assert.deepEqual(F.bigrams('ACME-PC_ABC | Acme IT RMM - Ninja One Tickets'), ['ninja_one']);   // short words and noise words break a pair
  assert.ok(!F.bigrams('Ferdium - TopDesk - Ticket').some((b) => b.includes('ferdium_')), 'segments do not run into each other');
});

test('unknown at first, learns from ONE correction and recognises new titles of the same tenant', () => {
  const m = fresh();
  const acme = mkKlant(m, 'Acme BV');
  const ctx = { exe: 'chrome.exe', title: 'Devices - Acme BV', host: 'portal.acme.nl', service: 'RMM' };
  assert.equal(m.classify(ctx).status, 'voorstel', 'the name in the title is a guess');
  assert.equal(m.classify({ ...ctx, title: 'Devices', host: 'portal.example.nl' }).status, 'onbekend');
  m.learn([{ ctx, seconds: 600 }], acme);
  const c = m.classify({ exe: 'chrome.exe', title: 'Alerts overzicht', host: 'portal.acme.nl' });
  assert.equal(c.klantId, acme);
  assert.ok(['auto', 'voorstel'].includes(c.status));
  assert.match(c.reden, /acme|portal/);
  assert.equal(m.classify({ exe: 'code.exe', title: 'index.js' }).status, 'onbekend');
});

test('a wrong auto-assignment is corrected and the rule can be switched off', () => {
  const m = fresh();
  const a = mkKlant(m, 'Acme'); const g = mkKlant(m, 'Globex');
  const ctx = { exe: 'chrome.exe', title: 'Ticket Globex printer', host: 'rmm.example.com' };
  m.learn([{ ctx, seconds: 300 }], a);
  assert.equal(m.classify(ctx).klantId, a);
  m.learn([{ ctx, seconds: 300 }], g, 8, a);                       // user says: Globex
  assert.equal(m.classify(ctx).klantId, g);
  const rules = m.rulesOf(g);
  assert.ok(rules.length > 0 && rules.every((r) => r.zin));
  for (const r of rules) db.run('UPDATE rule SET actief = 0 WHERE id = ?', r.id);
  m.reload();
  assert.notEqual(m.classify(ctx).klantId, g);
});

test('fixed klant on a service (hint) wins', () => {
  const m = fresh();
  const a = mkKlant(m, 'Acme');
  const c = m.classify({ service: 'Klantportaal', hint: 'acme' });
  assert.equal(c.klantId, a); assert.equal(c.status, 'auto');
});

test('blocks: merge, absorb a short distraction, afk as pause, unknown stays visible', () => {
  const m = fresh();
  const a = mkKlant(m, 'Acme'); const g = mkKlant(m, 'Globex');
  const A = { exe: 'chrome.exe', title: 'Devices - Acme', host: 'portal.acme.nl' };
  const G = { exe: 'chrome.exe', title: 'Mail Globex', host: 'mail.globex.nl' };
  m.learn([{ ctx: A, seconds: 600 }], a, 12); m.learn([{ ctx: G, seconds: 600 }], g, 12);
  const spans = [span(0, 20, A), span(20, 21, G), span(21, 40, A),          // 1 min Globex inside Acme work
    span(40, 75, { exe: 'chrome.exe', title: 'Iets Anders' }),                // 35 min, afk for most of it
    span(80, 95, { exe: 'excel.exe', title: 'Sheet' })];                      // unknown
  const afk = [{ start_ms: T0 + 42 * MIN, end_ms: T0 + 75 * MIN }];
  const { blokken, pauzes } = build({ spans, afk, overrides: [], classify: (c) => m.classify(c), from: T0, to: T0 + 24 * 60 * MIN });
  assert.equal(blokken[0].klantId, a);
  assert.equal(blokken[0].end - blokken[0].start, 40 * MIN, 'distraction absorbed, one Acme block');
  assert.equal(pauzes.length, 1);
  const unknown = blokken.filter((b) => b.status === 'onbekend');
  assert.ok(unknown.length >= 1 && unknown[unknown.length - 1].klantId === null, 'unknown work stays visible');
});

test('manual overrides always win and split a block', () => {
  const m = fresh();
  const a = mkKlant(m, 'Acme'); const g = mkKlant(m, 'Globex');
  const A = { exe: 'chrome.exe', title: 'Devices - Acme', host: 'portal.acme.nl' };
  m.learn([{ ctx: A, seconds: 600 }], a, 12);
  const overrides = [{ start_ms: T0 + 10 * MIN, end_ms: T0 + 20 * MIN, klant_id: g, bron: 'handmatig' }];
  const { blokken } = build({ spans: [span(0, 30, A)], afk: [], overrides, classify: (c) => m.classify(c), from: T0, to: T0 + 3600000 });
  assert.deepEqual(blokken.map((b) => [b.klantId, b.status, (b.end - b.start) / MIN]), [[a, 'auto', 10], [g, 'handmatig', 10], [a, 'auto', 10]]);
});

test('words that are everywhere in your work do not count as evidence for one customer', () => {
  const m = fresh();
  const acme = mkKlant(m, 'Acme');
  // 4 days x 3 h: every title contains "woodgrove" (own company); "acme" only in part of the work
  for (let d = 0; d < 4; d++) {
    const day = new Date(2026, 9, 20 + d, 9, 0, 0).getTime();
    db.run('INSERT INTO span (start_ms, end_ms, source, exe, title) VALUES (?, ?, ?, ?, ?)', day, day + 60 * MIN, 'win', 'chrome.exe', 'Woodgrove RMM Acme overzicht');
    db.run('INSERT INTO span (start_ms, end_ms, source, exe, title) VALUES (?, ?, ?, ?, ?)', day + 60 * MIN, day + 180 * MIN, 'win', 'chrome.exe', 'Woodgrove beheer planning');
  }
  m.reload();
  m.learn([{ ctx: { exe: 'chrome.exe', title: 'Woodgrove RMM Acme overzicht' }, seconds: 3600 }], acme);
  assert.notEqual(m.classify({ exe: 'chrome.exe', title: 'Woodgrove beheer planning' }).klantId, acme, 'a word from your own company must not decide');
  assert.equal(m.classify({ exe: 'chrome.exe', title: 'Woodgrove RMM Acme overzicht' }).klantId, acme);
});

test('suggestions: a term that keeps returning in unplaced work', () => {
  const m = fresh();
  for (let d = 0; d < 3; d++) {
    const day = new Date(2026, 9, 25 + d, 10, 0, 0).getTime();
    db.run('INSERT INTO span (start_ms, end_ms, source, exe, title) VALUES (?, ?, ?, ?, ?)', day, day + 30 * MIN, 'win', 'chrome.exe', 'Printer storing Initech');
  }
  db.run('INSERT INTO span (start_ms, end_ms, source, exe, title) VALUES (?, ?, ?, ?, ?)', T0, T0 + 30 * MIN, 'win', 'chrome.exe', 'Eenmalig Zonnebloem');
  const s = suggest(m, { now: new Date(2026, 9, 30).getTime() });
  assert.ok(s.some((x) => /initech/.test(x.term)), JSON.stringify(s.map((x) => x.term)));
  assert.ok(!s.some((x) => /zonnebloem/.test(x.term)), 'one-off term is not suggested');
});

test('a new database starts without customers of its own', () => {
  const { seedKlanten, KLANTEN_V1 } = require('../src/tt/seed');
  fresh();
  assert.equal(KLANTEN_V1.length, 0);
  assert.equal(seedKlanten(), 0);
});
