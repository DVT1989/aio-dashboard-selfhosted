'use strict';

// One SQLite file (node:sqlite) holds everything: accounts, sessions, workplaces (devices), the AIO configuration
// per account and the FocusTrack data per device. FocusTrack data is stored as the same JSON blobs the desktop
// app already uses for folder sync (one "state" per device, one blob per device per day), so the server never
// needs to understand time tracking to store it; it only adds a sequence number so clients can ask "what changed".

const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const SCHEMA = `
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE COLLATE NOCASE, name TEXT, pw_hash TEXT NOT NULL,
  is_admin INTEGER NOT NULL DEFAULT 0, created INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS sessions (
  token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL, device_id TEXT, kind TEXT NOT NULL,
  created INTEGER NOT NULL, last_used INTEGER NOT NULL, expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS devices (
  user_id INTEGER NOT NULL, id TEXT NOT NULL, name TEXT NOT NULL, platform TEXT, color TEXT NOT NULL,
  created INTEGER NOT NULL, last_seen INTEGER NOT NULL, app_version TEXT, PRIMARY KEY (user_id, id)
);
CREATE TABLE IF NOT EXISTS config (
  user_id INTEGER PRIMARY KEY, rev INTEGER NOT NULL, data TEXT NOT NULL, updated INTEGER NOT NULL, device_id TEXT
);
CREATE TABLE IF NOT EXISTS ft_blobs (
  user_id INTEGER NOT NULL, device_id TEXT NOT NULL, kind TEXT NOT NULL, key TEXT NOT NULL, hash TEXT NOT NULL,
  data TEXT NOT NULL, seq INTEGER NOT NULL, updated INTEGER NOT NULL, PRIMARY KEY (user_id, device_id, kind, key)
);
CREATE INDEX IF NOT EXISTS ft_seq ON ft_blobs (user_id, seq);
CREATE TABLE IF NOT EXISTS counters (user_id INTEGER PRIMARY KEY, ft_seq INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS api_keys (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, name TEXT NOT NULL, key_hash TEXT NOT NULL UNIQUE, prefix TEXT NOT NULL,
  created INTEGER NOT NULL, last_used INTEGER
);
CREATE TABLE IF NOT EXISTS key_events (
  id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, key_id INTEGER, prefix TEXT, action TEXT NOT NULL, at INTEGER NOT NULL,
  ip TEXT, ua TEXT, via TEXT
);
`;

// Columns added after the first release: added when missing, so an existing database keeps working.
const COLUMNS = [
  ['users', 'username', 'TEXT'],
  ['users', 'totp_secret', 'TEXT'],                         // set while setting up, confirmed when totp_on = 1
  ['users', 'totp_on', 'INTEGER NOT NULL DEFAULT 0'],
  ['users', 'totp_last', 'INTEGER NOT NULL DEFAULT 0'],     // last time step used: a code works once
  ['users', 'totp_required', 'INTEGER NOT NULL DEFAULT 0'], // set by an administrator
  ['users', 'disabled', 'INTEGER NOT NULL DEFAULT 0'],
  ['sessions', 'key_id', 'INTEGER'],                        // the API key a workplace connected with
  ['api_keys', 'scope', 'TEXT'],                            // NULL: AIO Dashboard workplace; 'read'/'write': integration (Claude Chat)
  ['api_keys', 'revoked', 'INTEGER'],                       // set when revoked: kept 7 days so it can be restored, then purged
];

let conn = null;
function open(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  conn = new DatabaseSync(file);
  conn.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=NORMAL; PRAGMA foreign_keys=ON;');
  conn.exec(SCHEMA);
  for (const [t, c, def] of COLUMNS) {
    if (!conn.prepare(`PRAGMA table_info(${t})`).all().some((r) => r.name === c)) conn.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${def}`);
  }
  conn.exec('CREATE UNIQUE INDEX IF NOT EXISTS users_username ON users (username COLLATE NOCASE) WHERE username IS NOT NULL');
  return conn;
}
const get = () => { if (!conn) throw new Error('database not open'); return conn; };
const all = (sql, ...a) => get().prepare(sql).all(...a).map((r) => ({ ...r }));
const one = (sql, ...a) => { const r = get().prepare(sql).get(...a); return r ? { ...r } : null; };
const run = (sql, ...a) => get().prepare(sql).run(...a);
function tx(fn) {
  get().exec('BEGIN IMMEDIATE');
  try { const r = fn(); get().exec('COMMIT'); return r; } catch (e) { try { get().exec('ROLLBACK'); } catch (_) { /* none */ } throw e; }
}
function close() { if (conn) { try { conn.close(); } catch (_) { /* closed */ } conn = null; } }

module.exports = { open, close, all, one, run, tx };
