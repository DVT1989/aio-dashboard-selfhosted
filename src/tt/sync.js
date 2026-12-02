'use strict';

// Sync of FocusTrack between PCs through a plain folder (e.g. in OneDrive). No server, no shared database file.
//
// Every PC only ever WRITES its own folder:
//   <syncDir>/<pc-name>-<id>/device.json        who this is
//   <syncDir>/<pc-name>-<id>/state.json         klanten, learned rules, manual assignments, confirmations, deletions
//   <syncDir>/<pc-name>-<id>/days/<date>.json   the raw registration (spans + afk) that this PC recorded that day
// and READS the folders of the other PCs, merging them into its own local database (which stays the working copy,
// so OneDrive never touches a live SQLite file). Merging is idempotent and needs no coordination:
//   klanten      by uid (name as fallback for Intern/Privé and customers created twice); last writer wins on updated_ms
//   rules        union; weight and active flag from the newer one (updated_ms), minus deleted rules (tombstones)
//   overrides    union, minus the deletions (tombstones) that were recorded
//   spans / afk  a PC's own days are replaced as a whole; they are stored with the PC's id and never re-exported

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');

const FORMAT = 'aio-focustrack';
const VERSION = 1;
const DAY_SQL = "date(start_ms / 1000, 'unixepoch', 'localtime')";
/** Local day -> [start, end) in epoch ms, so day queries use the start_ms index instead of scanning every span. */
function dayBounds(date) {
  const [y, m, d] = date.split('-').map(Number);
  return [new Date(y, m - 1, d).getTime(), new Date(y, m - 1, d + 1).getTime()];
}
const RECENT_MS = 3 * 86400000;      // after the first full round only the last days can still change
const TOMB_MS = 90 * 86400000;       // a deletion older than this has reached every PC that still syncs: forget it

// ---------- identity of this PC ----------
function device() {
  let id = db.getSettings().deviceId;
  if (!id) { id = crypto.randomBytes(6).toString('hex'); db.setSetting('deviceId', id); }
  return { id, name: String(os.hostname() || 'pc').replace(/[^A-Za-z0-9_-]+/g, '-').slice(0, 24) || 'pc' };
}
const folderOf = (d) => `${d.name}-${d.id}`;

// ---------- state (klanten, rules, overrides, ...) ----------
const overrideKey = (o) => `${o.start_ms}|${o.end_ms}|${o.klant || ''}|${o.gemaakt_ms}`;

function exportState() {
  const d = device();
  db.run('DELETE FROM tomb WHERE ms < ?', Date.now() - TOMB_MS);
  const klanten = db.all('SELECT uid, naam, soort, kleur, actief, updated_ms, gemaakt_ms FROM klant');
  const uidOf = new Map(db.all('SELECT id, uid FROM klant').map((k) => [k.id, k.uid]));
  return {
    format: FORMAT, version: VERSION, device: d,
    klanten,
    rules: db.all('SELECT feature, klant_id, gewicht, actief, bron, updated_ms, gemaakt_ms FROM rule').map((r) => ({ feature: r.feature, klant: uidOf.get(r.klant_id), gewicht: r.gewicht, actief: r.actief, bron: r.bron, updated_ms: r.updated_ms, gemaakt_ms: r.gemaakt_ms })).filter((r) => r.klant),
    overrides: db.all('SELECT start_ms, end_ms, klant_id, bron, gemaakt_ms FROM override').map((o) => ({ start_ms: o.start_ms, end_ms: o.end_ms, klant: uidOf.get(o.klant_id) || '', bron: o.bron, gemaakt_ms: o.gemaakt_ms })),
    ignore: db.all('SELECT term FROM ignore_term').map((r) => r.term),
    confirms: db.all('SELECT date, ms FROM day_confirm'),
    tombs: db.all('SELECT kind, key, ms FROM tomb'),
    dagen: db.all('SELECT d.date, d.notitie, k.uid AS klant, d.start_ms, d.end_ms, d.updated_ms FROM dag d LEFT JOIN klant k ON k.id = d.klant_id'),
    omschrijvingen: db.all('SELECT start_ms, end_ms, tekst, updated_ms FROM omschrijving'),
  };
}

/** Merges another PC's state into the local database. Returns how much changed (0 = nothing, so nothing to re-publish). */
function importState(remote) {
  if (!remote || remote.format !== FORMAT || !Array.isArray(remote.klanten)) throw new Error('Geen FocusTrack-synchronisatiebestand');
  const changed = { klanten: 0, rules: 0, overrides: 0, other: 0 };
  db.tx(() => {
    // klanten
    const map = new Map();                                            // remote uid -> local id
    for (const r of remote.klanten) {
      let local = db.one('SELECT * FROM klant WHERE uid = ?', r.uid);
      if (!local && (r.soort === 'intern' || r.soort === 'prive')) local = db.one('SELECT * FROM klant WHERE soort = ?', r.soort);
      if (!local) local = db.one('SELECT * FROM klant WHERE naam = ? COLLATE NOCASE', r.naam);
      if (!local) {
        const id = Number(db.run('INSERT INTO klant (naam, soort, kleur, actief, gemaakt_ms, uid, updated_ms) VALUES (?, ?, ?, ?, ?, ?, ?)', r.naam, r.soort, r.kleur, r.actief, r.gemaakt_ms || Date.now(), r.uid, r.updated_ms || 0).lastInsertRowid);
        map.set(r.uid, id); changed.klanten++;
        continue;
      }
      map.set(r.uid, local.id);
      if (local.uid !== r.uid && r.uid < local.uid && !db.one('SELECT 1 AS x FROM klant WHERE uid = ?', r.uid)) {
        db.run('UPDATE klant SET uid = ? WHERE id = ?', r.uid, local.id); changed.klanten++;   // both PCs converge on the smaller uid
      }
      if ((r.updated_ms || 0) > (local.updated_ms || 0)) {
        try { db.run('UPDATE klant SET naam = ?, soort = ?, kleur = ?, actief = ? WHERE id = ?', r.naam, r.soort, r.kleur, r.actief, local.id); } catch (_) { /* the new name is taken: keep ours */ }
        db.run('UPDATE klant SET updated_ms = ? WHERE id = ?', r.updated_ms, local.id); changed.klanten++;
      }
    }
    // deletions first, so a deleted assignment is not brought back below
    const oud = Date.now() - TOMB_MS;
    for (const t of remote.tombs || []) {
      const ex = db.one('SELECT ms FROM tomb WHERE kind = ? AND key = ?', t.kind, t.key);
      if (!ex && t.ms >= oud) db.run('INSERT INTO tomb (kind, key, ms) VALUES (?, ?, ?)', t.kind, t.key, t.ms);
      else if (ex && t.ms > ex.ms) db.run('UPDATE tomb SET ms = ? WHERE kind = ? AND key = ?', t.ms, t.kind, t.key);
      if (t.kind === 'rule') {
        // last writer wins: a rule learned again after the deletion stays
        const i = t.key.lastIndexOf('|');
        const k = db.one('SELECT id FROM klant WHERE uid = ?', t.key.slice(i + 1));
        const row = k ? db.one('SELECT id, updated_ms FROM rule WHERE feature = ? AND klant_id = ?', t.key.slice(0, i), k.id) : null;
        if (row && (row.updated_ms || 0) <= t.ms) {
          db.run('DELETE FROM rule WHERE id = ?', row.id); changed.rules++;
          // the delete trigger stamped "now": keep the real moment, or a rule learned again since then would lose
          db.run("UPDATE tomb SET ms = ? WHERE kind = 'rule' AND key = ?", Math.max(t.ms, ex ? ex.ms : 0), t.key);
        }
      }
      if (t.kind === 'override') {
        const [start, end, uid, made] = t.key.split('|');
        const k = uid ? db.one('SELECT id FROM klant WHERE uid = ?', uid) : null;
        const row = db.one('SELECT id FROM override WHERE start_ms = ? AND end_ms = ? AND gemaakt_ms = ? AND klant_id IS ?', Number(start), Number(end), Number(made), k ? k.id : null);
        if (row) { db.run('DELETE FROM override WHERE id = ?', row.id); changed.overrides++; }
      }
    }
    // rules
    for (const r of remote.rules || []) {
      const kid = map.get(r.klant) || (db.one('SELECT id FROM klant WHERE uid = ?', r.klant) || {}).id;
      if (!kid) continue;
      const ex = db.one('SELECT * FROM rule WHERE feature = ? AND klant_id = ?', r.feature, kid);
      const tomb = db.one("SELECT ms FROM tomb WHERE kind = 'rule' AND key = ?", `${r.feature}|${r.klant}`);
      if (!ex && tomb && tomb.ms >= (r.updated_ms || 0)) continue;     // deleted here after that PC last changed it
      if (!ex) {
        db.run('INSERT INTO rule (feature, klant_id, gewicht, actief, bron, gemaakt_ms, updated_ms) VALUES (?, ?, ?, ?, ?, ?, ?)', r.feature, kid, r.gewicht, r.actief, r.bron || 'geleerd', r.gemaakt_ms || Date.now(), r.updated_ms || 0);
        changed.rules++;
        continue;
      }
      // last writer wins, so a lowered weight stays lowered; files from older versions have no clock: keep the larger one
      const nieuwer = (r.updated_ms || 0) > (ex.updated_ms || 0);
      const gewicht = r.updated_ms == null ? Math.max(ex.gewicht, r.gewicht) : nieuwer ? r.gewicht : ex.gewicht;
      const actief = nieuwer ? r.actief : ex.actief;
      if (gewicht !== ex.gewicht || actief !== ex.actief) {
        db.run('UPDATE rule SET gewicht = ?, actief = ? WHERE id = ?', gewicht, actief, ex.id);
        db.run('UPDATE rule SET updated_ms = ? WHERE id = ?', Math.max(ex.updated_ms || 0, r.updated_ms || 0), ex.id);
        changed.rules++;
      }
    }
    // overrides (manual assignments)
    const tombs = new Set(db.all("SELECT key FROM tomb WHERE kind = 'override'").map((t) => t.key));
    const have = new Set(db.all('SELECT o.start_ms, o.end_ms, o.gemaakt_ms, k.uid AS klant FROM override o LEFT JOIN klant k ON k.id = o.klant_id').map(overrideKey));
    for (const o of remote.overrides || []) {
      const key = overrideKey(o);
      if (tombs.has(key) || have.has(key)) continue;
      const k = o.klant ? (map.get(o.klant) ? { id: map.get(o.klant) } : db.one('SELECT id FROM klant WHERE uid = ?', o.klant)) : null;
      if (o.klant && !k) continue;
      db.run('INSERT INTO override (start_ms, end_ms, klant_id, bron, gemaakt_ms) VALUES (?, ?, ?, ?, ?)', o.start_ms, o.end_ms, k ? k.id : null, o.bron || 'handmatig', o.gemaakt_ms);
      changed.overrides++;
    }
    for (const t of (remote.tombs || []).filter((x) => x.kind === 'confirm')) {
      const ex = db.one('SELECT ms FROM day_confirm WHERE date = ?', t.key);
      if (ex && ex.ms <= t.ms) { db.run('DELETE FROM day_confirm WHERE date = ?', t.key); changed.other++; }
    }
    const confirmTombs = new Map(db.all("SELECT key, ms FROM tomb WHERE kind = 'confirm'").map((x) => [x.key, x.ms]));
    for (const c of remote.confirms || []) {
      if ((confirmTombs.get(c.date) || 0) >= c.ms) continue;
      const ex = db.one('SELECT ms FROM day_confirm WHERE date = ?', c.date);
      if (!ex || c.ms > ex.ms) { db.run('INSERT OR REPLACE INTO day_confirm (date, ms) VALUES (?, ?)', c.date, c.ms); changed.other++; }
    }
    for (const r of remote.dagen || []) {
      const ex = db.one('SELECT updated_ms FROM dag WHERE date = ?', r.date);
      if (ex && ex.updated_ms >= (r.updated_ms || 0)) continue;
      const k = r.klant ? (map.get(r.klant) ? { id: map.get(r.klant) } : db.one('SELECT id FROM klant WHERE uid = ?', r.klant)) : null;
      db.run('INSERT INTO dag (date, notitie, klant_id, start_ms, end_ms, updated_ms) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(date) DO UPDATE SET notitie = excluded.notitie, klant_id = excluded.klant_id, start_ms = excluded.start_ms, end_ms = excluded.end_ms, updated_ms = excluded.updated_ms',
        r.date, r.notitie || '', k ? k.id : null, k ? r.start_ms : null, k ? r.end_ms : null, r.updated_ms || 0);
      changed.other++;
    }
    for (const o of remote.omschrijvingen || []) {
      const ex = db.one('SELECT updated_ms FROM omschrijving WHERE start_ms = ? AND end_ms = ?', o.start_ms, o.end_ms);
      if (ex && ex.updated_ms >= (o.updated_ms || 0)) continue;
      db.run('INSERT INTO omschrijving (start_ms, end_ms, tekst, updated_ms) VALUES (?, ?, ?, ?) ON CONFLICT(start_ms, end_ms) DO UPDATE SET tekst = excluded.tekst, updated_ms = excluded.updated_ms',
        Number(o.start_ms), Number(o.end_ms), String(o.tekst || '').slice(0, 500), Number(o.updated_ms) || 0);
      changed.other++;
    }
    for (const term of remote.ignore || []) {
      if (!db.one('SELECT 1 AS x FROM ignore_term WHERE term = ?', term)) { db.run('INSERT INTO ignore_term (term) VALUES (?)', term); changed.other++; }
    }
  });
  return changed;
}

// ---------- raw registration, per day ----------
const SPAN_COLS = 'start_ms, end_ms, source, exe, title, host, service, hint';

function localDays(since = 0) {
  const rows = db.all(`SELECT ${DAY_SQL} AS d, COUNT(*) AS n, MAX(end_ms) AS m FROM span WHERE device = '' AND start_ms >= ? GROUP BY d`, since);
  const afk = new Map(db.all(`SELECT ${DAY_SQL} AS d, COUNT(*) AS n, MAX(end_ms) AS m FROM afk WHERE device = '' AND start_ms >= ? GROUP BY d`, since).map((r) => [r.d, r]));
  const days = new Map(rows.map((r) => [r.d, `${r.n}:${r.m}`]));
  for (const [d, r] of afk) days.set(d, (days.get(d) || '0:0') + `|${r.n}:${r.m}`);
  return days;                                                         // date -> signature (changes whenever the day changes)
}

function exportDay(date) {
  return {
    format: FORMAT, version: VERSION, device: device(), date,
    spans: db.all(`SELECT ${SPAN_COLS} FROM span WHERE device = '' AND start_ms >= ? AND start_ms < ? ORDER BY start_ms`, ...dayBounds(date)),
    afk: db.all(`SELECT start_ms, end_ms, reden FROM afk WHERE device = '' AND start_ms >= ? AND start_ms < ? ORDER BY start_ms`, ...dayBounds(date)),
  };
}

function importDay(remote) {
  if (!remote || remote.format !== FORMAT || !remote.device || !remote.device.id || !/^\d{4}-\d{2}-\d{2}$/.test(remote.date || '')) throw new Error('Geen FocusTrack-dagbestand');
  const dev = remote.device.id;
  if (dev === device().id) return 0;
  db.tx(() => {
    db.run('DELETE FROM span WHERE device = ? AND start_ms >= ? AND start_ms < ?', dev, ...dayBounds(remote.date));
    db.run('DELETE FROM afk WHERE device = ? AND start_ms >= ? AND start_ms < ?', dev, ...dayBounds(remote.date));
    const sp = db.stmt(`INSERT INTO span (${SPAN_COLS}, device) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`);
    for (const s of remote.spans || []) sp.run(s.start_ms, s.end_ms, s.source ?? 'sync', s.exe ?? null, s.title ?? null, s.host ?? null, s.service ?? null, s.hint ?? null, dev);
    const af = db.stmt('INSERT INTO afk (start_ms, end_ms, reden, device) VALUES (?, ?, ?, ?)');
    for (const a of remote.afk || []) af.run(a.start_ms, a.end_ms, a.reden ?? null, dev);
  });
  return (remote.spans || []).length;
}

// ---------- files ----------
function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(obj));
  fs.renameSync(tmp, file);
}
const readJson = (file) => JSON.parse(fs.readFileSync(file, 'utf8'));
const sigOf = (file) => { const s = fs.statSync(file); return `${Math.round(s.mtimeMs)}:${s.size}`; };
const hashOf = (obj) => crypto.createHash('sha1').update(JSON.stringify(obj)).digest('hex');

/** Writes what changed since the last time (own state + own days). Returns the number of files written. */
function publish(dir, { full = false } = {}) {
  const d = device(), base = path.join(dir, folderOf(d));
  let written = 0;
  const pub = (file, make, sig) => {
    const prev = db.one('SELECT sig FROM sync_pub WHERE path = ?', file);
    if (prev && prev.sig === sig && fs.existsSync(file)) return;
    writeJson(file, typeof make === 'function' ? make() : make);
    db.run('INSERT INTO sync_pub (path, sig) VALUES (?, ?) ON CONFLICT(path) DO UPDATE SET sig = excluded.sig', file, sig);
    written++;
  };
  const st = exportState();
  pub(path.join(base, 'state.json'), st, hashOf({ ...st, device: 0 }));
  // a full pass the first time (and after a restore); after that only the recent days, which are the only ones that change
  const firstTime = !db.one("SELECT 1 AS x FROM sync_pub WHERE path LIKE '%days%' LIMIT 1");
  for (const [date, sig] of localDays(full || firstTime ? 0 : Date.now() - RECENT_MS)) pub(path.join(base, 'days', `${date}.json`), () => exportDay(date), sig);
  pub(path.join(base, 'device.json'), { ...d, app: 'AIO Dashboard', updated: new Date().toISOString() }, hashOf(d));
  return written;
}

/** Reads the other PCs' folders. Returns { changed, devices: [{ id, name, last }] } */
function ingest(dir) {
  const me = device();
  const out = { changed: 0, devices: [], errors: [] };
  if (!fs.existsSync(dir)) return out;
  for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!ent.isDirectory()) continue;
    const base = path.join(dir, ent.name);
    let info;
    try { info = readJson(path.join(base, 'device.json')); } catch (_) { continue; }
    if (!info || !info.id || info.id === me.id) continue;
    out.devices.push({ id: info.id, name: info.name, last: info.updated || null });
    const seen = (file) => (db.one('SELECT sig FROM sync_seen WHERE path = ?', file) || {}).sig;
    const mark = (file, sig) => db.run('INSERT INTO sync_seen (path, sig) VALUES (?, ?) ON CONFLICT(path) DO UPDATE SET sig = excluded.sig', file, sig);
    const files = [path.join(base, 'state.json')];
    const daysDir = path.join(base, 'days');
    if (fs.existsSync(daysDir)) for (const f of fs.readdirSync(daysDir)) if (/^\d{4}-\d{2}-\d{2}\.json$/.test(f)) files.push(path.join(daysDir, f));
    for (const file of files) {
      try {
        if (!fs.existsSync(file)) continue;
        const sig = sigOf(file);
        if (seen(file) === sig) continue;
        const obj = readJson(file);
        if (path.basename(file) === 'state.json') { const c = importState(obj); out.changed += c.klanten + c.rules + c.overrides + c.other; }
        else out.changed += importDay(obj) ? 1 : 0;
        mark(file, sig);
      } catch (e) { out.errors.push(`${path.basename(file)}: ${e.message}`); }   // half-synced file: try again next round
    }
  }
  return out;
}

// ---------- AIO Cloud (server) instead of a folder ----------
// Same blobs as the folder files, sent with cloud.putBlob and fetched with cloud.pullFocusTrack (see src/cloud.js).
const PUB_UPSERT = 'INSERT INTO sync_pub (path, sig) VALUES (?, ?) ON CONFLICT(path) DO UPDATE SET sig = excluded.sig';

/** Sends what changed since the last time. Returns the number of blobs sent. */
async function publishCloud(cloud, { full = false } = {}) {
  let sent = 0;
  const pub = async (key, kind, date, make, sig) => {
    const prev = db.one('SELECT sig FROM sync_pub WHERE path = ?', key);
    if (prev && prev.sig === sig) return;
    await cloud.putBlob(kind, date, sig, typeof make === 'function' ? make() : make);
    db.run(PUB_UPSERT, key, sig);
    sent++;
  };
  const st = exportState();
  await pub('cloud:state', 'state', '', st, hashOf({ ...st, device: 0 }));
  const firstTime = !db.one("SELECT 1 AS x FROM sync_pub WHERE path LIKE 'cloud:day:%' LIMIT 1");
  for (const [date, sig] of localDays(full || firstTime ? 0 : Date.now() - RECENT_MS)) await pub('cloud:day:' + date, 'day', date, () => exportDay(date), sig);
  return sent;
}

/** One item from the server: the server's device id is leading, so colours and the per-workplace rows line up. */
function ingestCloudItem(it) {
  const data = { ...(it.data || {}), device: { ...((it.data && it.data.device) || {}), id: it.device } };
  if (it.kind === 'state') { const c = importState(data); return c.klanten + c.rules + c.overrides + c.other; }
  return importDay(data) ? 1 : 0;
}

/** After logging in to another account (or out): send everything again next time. */
function resetCloud() { db.run("DELETE FROM sync_pub WHERE path LIKE 'cloud:%'"); }

// ---------- manual backup / restore (everything in one file) ----------
function backup() {
  return {
    format: 'aio-focustrack-backup', version: VERSION, created: new Date().toISOString(), device: device(),
    state: exportState(),
    spans: db.all(`SELECT ${SPAN_COLS} FROM span ORDER BY start_ms`),
    afk: db.all('SELECT start_ms, end_ms, reden FROM afk ORDER BY start_ms'),
  };
}

/** Adds a backup to this database: state is merged, spans/afk that are not there yet are added as this PC's own. */
function restore(b) {
  if (!b || b.format !== 'aio-focustrack-backup') throw new Error('Geen FocusTrack-back-up');
  const c = importState(b.state);
  let spans = 0, afk = 0;
  db.tx(() => {
    const key = (s) => `${s.start_ms}|${s.end_ms}|${s.exe || ''}|${s.title || ''}`;
    const have = new Set(db.all('SELECT start_ms, end_ms, exe, title FROM span').map(key));
    const sp = db.stmt(`INSERT INTO span (${SPAN_COLS}, device) VALUES (?, ?, ?, ?, ?, ?, ?, ?, '')`);
    for (const s of b.spans || []) if (!have.has(key(s))) { sp.run(s.start_ms, s.end_ms, s.source, s.exe, s.title, s.host, s.service, s.hint); spans++; }
    const haveA = new Set(db.all('SELECT start_ms, end_ms FROM afk').map((a) => `${a.start_ms}|${a.end_ms}`));
    const af = db.stmt("INSERT INTO afk (start_ms, end_ms, reden, device) VALUES (?, ?, ?, '')");
    for (const a of b.afk || []) if (!haveA.has(`${a.start_ms}|${a.end_ms}`)) { af.run(a.start_ms, a.end_ms, a.reden); afk++; }
  });
  db.run("DELETE FROM sync_pub WHERE path LIKE '%days%' OR path LIKE 'cloud:day:%'");   // restored old days: publish everything again
  return { spans, afk, ...c };
}

module.exports = { device, exportState, importState, exportDay, importDay, publish, ingest, publishCloud, ingestCloudItem, resetCloud, backup, restore, localDays, FORMAT };
