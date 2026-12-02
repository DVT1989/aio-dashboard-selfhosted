'use strict';

// One-time import from an older FocusTrack database (FocusTrack / FocusTrack AI / AIO 3.0): what you worked in
// becomes spans, being away becomes the afk layer, customers (with their keywords) become klanten with rules.
// Safe to repeat: spans that already exist are skipped.

const fs = require('fs');
const path = require('path');
const db = require('./db');
const F = require('./features');

function candidates(env = process.env) {
  const out = [];
  const add = (p) => { if (p && fs.existsSync(p)) out.push(p); };
  for (const n of ['FocusTrack AI', 'FocusTrack']) add(env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, n, 'focustrack.db'));
  add(env.APPDATA && path.join(env.APPDATA, 'AIO Dashboard', 'focustrack', 'focustrack.db'));
  return out;
}

function importFrom(file) {
  if (!fs.existsSync(file)) throw new Error('Bestand niet gevonden: ' + file);
  const d = db.get();
  d.prepare('ATTACH DATABASE ? AS old').run(file);
  const out = { spans: 0, klanten: 0 };
  try {
    const has = (t) => !!d.prepare("SELECT 1 AS x FROM old.sqlite_master WHERE type = 'table' AND name = ?").get(t);
    if (!has('events')) throw new Error('Dit is geen FocusTrack-database');
    d.exec('BEGIN');

    if (has('customers')) {
      out.klanten = Number(d.prepare(`INSERT OR IGNORE INTO klant (naam, soort, kleur, actief, gemaakt_ms)
        SELECT name, 'klant', color, 1 - archived, CAST(created * 1000 AS INTEGER) FROM old.customers`).run().changes);
      // keywords the old tool used become patterns: a domain is a website, a word is a title word
      const ins = d.prepare(`INSERT OR IGNORE INTO rule (feature, klant_id, gewicht, actief, bron, gemaakt_ms)
        VALUES (?, (SELECT id FROM klant WHERE naam = ?), 8, 1, 'handmatig', ?)`);
      for (const c of d.prepare('SELECT name, keywords FROM old.customers').all()) {
        let kws = [];
        try { kws = JSON.parse(c.keywords || '[]'); } catch (_) { kws = []; }
        for (const kw of kws) {
          const k = F.normalize(kw).trim();
          if (k.length < 3) continue;
          if (k.includes('.')) { ins.run('host:' + k, c.name, Date.now()); const t = F.tenantOf(k); if (t) ins.run('tenant:' + t, c.name, Date.now()); }
          else ins.run('tok:' + k.replace(/\s+/g, '_'), c.name, Date.now());
        }
      }
    }

    out.spans = Number(d.prepare(`INSERT INTO span (start_ms, end_ms, source, exe, title)
      SELECT CAST(e.timestamp * 1000 AS INTEGER), CAST((e.timestamp + e.duration) * 1000 AS INTEGER), 'win',
             json_extract(e.data, '$.app'), json_extract(e.data, '$.title')
      FROM old.events e WHERE e.bucket_id = 'window' AND e.duration > 0
        AND NOT EXISTS (SELECT 1 FROM main.span m WHERE m.start_ms = CAST(e.timestamp * 1000 AS INTEGER) AND m.source = 'win')`).run().changes);

    // away: the old tool's "afk" activity, plus lock screens
    d.exec(`INSERT INTO afk (start_ms, end_ms, reden)
      SELECT CAST(e.timestamp * 1000 AS INTEGER), CAST((e.timestamp + e.duration) * 1000 AS INTEGER), 'import'
      FROM old.events e WHERE e.bucket_id = 'activity' AND json_extract(e.data, '$.status') = 'afk' AND e.duration > 0
        AND NOT EXISTS (SELECT 1 FROM main.afk m WHERE m.start_ms = CAST(e.timestamp * 1000 AS INTEGER))`);
    d.exec(`INSERT INTO afk (start_ms, end_ms, reden)
      SELECT start_ms, end_ms, 'import' FROM main.span s WHERE s.source = 'win' AND lower(s.exe) = 'lockapp.exe'
        AND NOT EXISTS (SELECT 1 FROM main.afk m WHERE m.start_ms = s.start_ms)`);
    d.exec('COMMIT');
  } catch (e) {
    try { d.exec('ROLLBACK'); } catch (_) { /* nothing open */ }
    throw e;
  } finally {
    try { d.exec('DETACH DATABASE old'); } catch (_) { /* already detached */ }
  }
  return out;
}

module.exports = { importFrom, candidates };
