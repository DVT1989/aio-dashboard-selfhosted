'use strict';

// SQLite storage for FocusTrack 4 (node:sqlite). Raw registration (span, afk) is append-only; blocks are
// never stored — they are derived from spans + the learning layer (rule, evidence) + manual overrides.

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS span (
  id INTEGER PRIMARY KEY, start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL, source TEXT NOT NULL,
  exe TEXT, title TEXT, host TEXT, service TEXT, hint TEXT
);
CREATE INDEX IF NOT EXISTS span_t ON span (start_ms);
CREATE TABLE IF NOT EXISTS afk (id INTEGER PRIMARY KEY, start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL, reden TEXT);
CREATE INDEX IF NOT EXISTS afk_t ON afk (start_ms);
CREATE TABLE IF NOT EXISTS klant (
  id INTEGER PRIMARY KEY, naam TEXT NOT NULL UNIQUE COLLATE NOCASE, soort TEXT NOT NULL DEFAULT 'klant',
  kleur TEXT, actief INTEGER NOT NULL DEFAULT 1, gemaakt_ms INTEGER
);
-- Everything the app has learned, one row per pattern: visible in the UI and undoable (actief = 0).
CREATE TABLE IF NOT EXISTS rule (
  id INTEGER PRIMARY KEY, feature TEXT NOT NULL, klant_id INTEGER NOT NULL, gewicht REAL NOT NULL DEFAULT 1,
  actief INTEGER NOT NULL DEFAULT 1, bron TEXT NOT NULL, gemaakt_ms INTEGER, UNIQUE (feature, klant_id)
);
CREATE TABLE IF NOT EXISTS ignore_term (term TEXT PRIMARY KEY);
CREATE TABLE IF NOT EXISTS override (
  id INTEGER PRIMARY KEY, start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL, klant_id INTEGER,
  bron TEXT NOT NULL DEFAULT 'handmatig', gemaakt_ms INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS override_t ON override (start_ms);
CREATE TABLE IF NOT EXISTS day_confirm (date TEXT PRIMARY KEY, ms INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS setting (key TEXT PRIMARY KEY, value TEXT NOT NULL);
`;

// Added for sync between PCs. uid = stable identity of a klant across PCs; updated_ms = last-writer-wins clock;
// device = which PC recorded a span/afk ('' = this PC); tomb = deletions that have to travel to the other PCs.
const MIGRATE = `
CREATE TABLE IF NOT EXISTS tomb (kind TEXT NOT NULL, key TEXT NOT NULL, ms INTEGER NOT NULL, PRIMARY KEY (kind, key));
CREATE TABLE IF NOT EXISTS sync_seen (path TEXT PRIMARY KEY, sig TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sync_pub (path TEXT PRIMARY KEY, sig TEXT NOT NULL);
-- per day: a free note, and the klant you were at all day (start_ms..end_ms counts for that klant)
CREATE TABLE IF NOT EXISTS dag (date TEXT PRIMARY KEY, notitie TEXT NOT NULL DEFAULT '', klant_id INTEGER, start_ms INTEGER, end_ms INTEGER, updated_ms INTEGER NOT NULL);
-- a description of a stretch of time (for the Gripp export); tekst '' = removed, kept so the removal syncs (last writer wins)
CREATE TABLE IF NOT EXISTS omschrijving (start_ms INTEGER NOT NULL, end_ms INTEGER NOT NULL, tekst TEXT NOT NULL DEFAULT '', updated_ms INTEGER NOT NULL, PRIMARY KEY (start_ms, end_ms));
CREATE INDEX IF NOT EXISTS span_dev ON span (device, start_ms);
CREATE UNIQUE INDEX IF NOT EXISTS klant_uid ON klant (uid);
CREATE TRIGGER IF NOT EXISTS klant_ai AFTER INSERT ON klant WHEN NEW.uid IS NULL BEGIN
  UPDATE klant SET uid = lower(hex(randomblob(12))), updated_ms = CAST(strftime('%s','now') AS INTEGER) * 1000 WHERE id = NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS klant_au AFTER UPDATE OF naam, soort, kleur, actief ON klant BEGIN
  UPDATE klant SET updated_ms = CAST(strftime('%s','now') AS INTEGER) * 1000 WHERE id = NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS rule_ai AFTER INSERT ON rule WHEN NEW.updated_ms IS NULL BEGIN
  UPDATE rule SET updated_ms = CAST(strftime('%s','now') AS INTEGER) * 1000 WHERE id = NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS rule_au AFTER UPDATE OF gewicht, actief ON rule BEGIN
  UPDATE rule SET updated_ms = CAST(strftime('%s','now') AS INTEGER) * 1000 WHERE id = NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS override_ad AFTER DELETE ON override BEGIN
  INSERT OR REPLACE INTO tomb (kind, key, ms) VALUES ('override',
    OLD.start_ms || '|' || OLD.end_ms || '|' || COALESCE((SELECT uid FROM klant WHERE id = OLD.klant_id), '') || '|' || OLD.gemaakt_ms,
    CAST(strftime('%s','now') AS INTEGER) * 1000);
END;
-- a forgotten rule travels too, otherwise the other PCs hand it back on the next sync
CREATE TRIGGER IF NOT EXISTS rule_ad AFTER DELETE ON rule BEGIN
  INSERT OR REPLACE INTO tomb (kind, key, ms) VALUES ('rule',
    OLD.feature || '|' || COALESCE((SELECT uid FROM klant WHERE id = OLD.klant_id), ''),
    CAST(strftime('%s','now') AS INTEGER) * 1000);
END;
`;

function ensureColumn(table, column, ddl) {
  if (!conn.prepare(`PRAGMA table_info(${table})`).all().some((c) => c.name === column)) conn.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${ddl}`);
}
function migrate() {
  ensureColumn('span', 'device', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('afk', 'device', "TEXT NOT NULL DEFAULT ''");
  ensureColumn('klant', 'uid', 'TEXT');
  ensureColumn('klant', 'updated_ms', 'INTEGER');
  ensureColumn('rule', 'updated_ms', 'INTEGER');
  conn.exec(MIGRATE);
  // existing rows get an identity and a clock (the trigger above does this for new rows)
  for (const k of conn.prepare('SELECT id, gemaakt_ms FROM klant WHERE uid IS NULL').all()) {
    conn.prepare('UPDATE klant SET uid = lower(hex(randomblob(12))) WHERE id = ?').run(k.id);
  }
  conn.exec('UPDATE klant SET updated_ms = COALESCE(gemaakt_ms, 0) WHERE updated_ms IS NULL');
  conn.exec('UPDATE rule SET updated_ms = COALESCE(gemaakt_ms, 0) WHERE updated_ms IS NULL');
}

const DEFAULT_SETTINGS = { actief: true, afwezigNaMin: 5, verberg: [], extensie: false };
const PALETTE = ['#2B84AE', '#E07A5F', '#81B29A', '#F2CC8F', '#9B72AA', '#4CC9F0', '#F28482', '#84A59D', '#F6BD60', '#7B8CDE', '#52B788', '#D4A5A5'];

let conn = null;
let file = null;
const cache = new Map();

function open(dbFile) {
  close();
  fs.mkdirSync(path.dirname(dbFile), { recursive: true });
  conn = new DatabaseSync(dbFile);
  file = dbFile;
  conn.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL;');
  conn.exec(SCHEMA);
  migrate();
  seed();
  return conn;
}
function close() {
  cache.clear();
  if (conn) { try { conn.close(); } catch (_) { /* closed */ } }
  conn = null;
}
const get = () => { if (!conn) throw new Error('Database is niet geopend'); return conn; };
const dbFile = () => file;

// Prepared statement cache (the capture loop runs the same statements every second).
function stmt(sql) {
  let s = cache.get(sql);
  if (!s) { s = get().prepare(sql); cache.set(sql, s); }
  return s;
}
const all = (sql, ...a) => stmt(sql).all(...a).map((r) => ({ ...r }));
const one = (sql, ...a) => { const r = stmt(sql).get(...a); return r ? { ...r } : null; };
const run = (sql, ...a) => stmt(sql).run(...a);

function tx(fn) {
  const d = get();
  d.exec('BEGIN');
  try { const r = fn(); d.exec('COMMIT'); return r; } catch (e) { try { d.exec('ROLLBACK'); } catch (_) { /* nothing open */ } throw e; }
}

// Intern and Privé are fixed "customers" that never count as billable hours.
function seed() {
  if (!one("SELECT 1 AS x FROM klant WHERE soort = 'intern'")) run("INSERT INTO klant (naam, soort, kleur, gemaakt_ms) VALUES ('Intern', 'intern', '#6B7A90', ?)", Date.now());
  if (!one("SELECT 1 AS x FROM klant WHERE soort = 'prive'")) run("INSERT INTO klant (naam, soort, kleur, gemaakt_ms) VALUES ('Privé', 'prive', '#A8A29E', ?)", Date.now());
}

function getSettings() {
  const out = { ...DEFAULT_SETTINGS };
  for (const r of all('SELECT key, value FROM setting')) { try { out[r.key] = JSON.parse(r.value); } catch (_) { /* keep default */ } }
  return out;
}
const setSetting = (k, v) => run('INSERT INTO setting (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', k, JSON.stringify(v));

// Wiping this PC must not delete anything on the other PCs: the delete triggers would write tombs that sync, so they
// are dropped for the wipe and recreated after. sync_seen is cleared so the other PCs' data comes back in full.
function wipe() {
  tx(() => {
    get().exec('DROP TRIGGER IF EXISTS override_ad; DROP TRIGGER IF EXISTS rule_ad;');
    for (const t of ['span', 'afk', 'rule', 'ignore_term', 'override', 'day_confirm', 'dag', 'omschrijving', 'sync_seen']) run(`DELETE FROM ${t}`);
    run("DELETE FROM klant WHERE soort = 'klant'");
    run("DELETE FROM setting WHERE key LIKE 'confirmLearned:%'");
    get().exec(MIGRATE);
  });
  cache.clear();
  get().exec('VACUUM');
}

module.exports = { open, close, get, dbFile, stmt, all, one, run, tx, getSettings, setSetting, wipe, PALETTE, DEFAULT_SETTINGS };
