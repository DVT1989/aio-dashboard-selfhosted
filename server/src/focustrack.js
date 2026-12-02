'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const TT = fs.existsSync(path.join(__dirname, '..', 'ft', 'api.js')) ? path.join(__dirname, '..', 'ft') : path.join(__dirname, '..', '..', 'src', 'tt');
const UI = path.join(TT, 'ui');
const ttdb = require(path.join(TT, 'db'));
const api = require(path.join(TT, 'api'));
const sync = require(path.join(TT, 'sync'));
const { zip } = require('./zip');

const WEB = 'web';
const PC_ONLY = new Set(['instellingWijzig', 'importeerOud', 'wisData', 'pauzeStart', 'pauzeStop', 'grippStatus', 'grippInstellen', 'grippTest', 'extensieStatus', 'extensieMap']);
const hashOf = (o) => crypto.createHash('sha1').update(JSON.stringify(o)).digest('hex');
const bad = (status, message) => Object.assign(new Error(message), { status });

function createFocusTrack({ dataDir, db, devicesOf }) {
  const dir = path.join(dataDir, 'focustrack');
  fs.mkdirSync(dir, { recursive: true });
  let current = null;
  let chain = Promise.resolve();
  const serial = (fn) => { const p = chain.then(fn, fn); chain = p.catch(() => {}); return p; };

  function use(userId) {
    if (current === userId) return;
    ttdb.close();
    ttdb.open(path.join(dir, `${Number(userId)}.db`));
    current = userId;
    if (ttdb.getSettings().deviceId !== WEB) ttdb.setSetting('deviceId', WEB);
    api.state.model = null;
    api.state.version++;
  }

  function ingest(userId) {
    const seen = Number(ttdb.getSettings().webSeq || 0);
    const rows = db.all('SELECT device_id, kind, key, data, seq FROM ft_blobs WHERE user_id = ? AND seq > ? ORDER BY seq', userId, seen);
    if (!rows.length) return;
    let changed = 0;
    for (const r of rows) {
      if (r.device_id === WEB && seen > 0) continue;
      try { changed += sync.ingestCloudItem({ device: r.device_id, kind: r.kind, key: r.key, data: JSON.parse(r.data) }); } catch (_) {}
    }
    ttdb.setSetting('webSeq', rows[rows.length - 1].seq);
    if (changed) { api.state.model = null; api.state.version++; }
  }

  function publish(userId) {
    const st = sync.exportState();
    const hash = hashOf({ ...st, device: 0 });
    const prev = db.one("SELECT hash FROM ft_blobs WHERE user_id = ? AND device_id = ? AND kind = 'state' AND key = ''", userId, WEB);
    if (prev && prev.hash === hash) return;
    db.tx(() => {
      const c = db.one('SELECT ft_seq FROM counters WHERE user_id = ?', userId);
      const seq = (c ? c.ft_seq : 0) + 1;
      db.run('INSERT INTO counters (user_id, ft_seq) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET ft_seq = excluded.ft_seq', userId, seq);
      db.run("INSERT INTO ft_blobs (user_id, device_id, kind, key, hash, data, seq, updated) VALUES (?, ?, 'state', '', ?, ?, ?, ?) ON CONFLICT(user_id, device_id, kind, key) DO UPDATE SET hash = excluded.hash, data = excluded.data, seq = excluded.seq, updated = excluded.updated",
        userId, WEB, hash, JSON.stringify(st), seq, Date.now());
    });
  }

  function context(user) {
    const list = () => devicesOf(user.id);
    api.state.werkplekken = { mine: WEB, list: list(), setColor: async (id, color) => { db.run('UPDATE devices SET color = ? WHERE user_id = ? AND id = ?', color, user.id, id); api.state.werkplekken.list = list(); } };
    api.state.syncer = {
      status: () => ({ aan: true, cloud: true, web: true, account: user.email, ditApparaat: 'website', last: Date.now(), errors: [], devices: list().map((d) => ({ id: d.id, name: d.name, last: d.last_seen ? new Date(d.last_seen).toISOString() : null })) }),
      now: async () => api.state.syncer.status(),
      wipe: () => {},
    };
    api.state.importer = null;
    api.state.extensionSetter = null;
    api.state.extensie = null;
    api.state.capture = null;
  }

  function call(user, name, args) {
    return serial(async () => {
      if (PC_ONLY.has(name)) throw bad(400, 'Dit kan alleen in AIO Dashboard op je pc');
      if (!Object.prototype.hasOwnProperty.call(api.calls, name)) throw bad(404, 'Onbekende opdracht');
      use(user.id);
      ingest(user.id);
      context(user);
      if (name === 'status') return { registreert: false, web: true, huidig: null, spans: ttdb.one('SELECT COUNT(*) AS c FROM span').c };
      let out;
      try { out = await api.call(name, args || {}); } catch (e) {
        // FocusTrack throws plain Errors with a Dutch message for wrong input: that is a 400 with that message, not a crash
        if (!e.status && e.constructor === Error && !e.code) throw bad(400, e.message);
        throw e;
      }
      if (name === 'instellingen') out = { ...out, web: true, dataMap: 'AIO Cloud' };
      publish(user.id);
      return out;
    });
  }

  function forget(userId) {
    return serial(async () => {
      if (current === userId) { ttdb.close(); current = null; }
      for (const f of [`${Number(userId)}.db`, `${Number(userId)}.db-wal`, `${Number(userId)}.db-shm`]) try { fs.unlinkSync(path.join(dir, f)); } catch (_) {}
    });
  }

  function file(rel) {
    if (rel === '' || rel === '/') rel = '/index.html';
    if (rel === '/extensie.zip') return { body: zip(path.join(UI, 'extensie'), 'focustrack-extensie'), ext: '.zip', name: 'focustrack-extensie.zip' };
    const f = path.normalize(path.join(UI, rel));
    if (!f.startsWith(UI + path.sep) || !fs.existsSync(f) || fs.statSync(f).isDirectory() || /mock\.js$/.test(f)) return null;
    if (path.basename(f) === 'index.html') {
      const html = fs.readFileSync(f, 'utf8').replace('<script type="module" src="app.js"></script>', '<script src="/web-focustrack.js"></script>\n  <script type="module" src="app.js"></script>');
      return { body: Buffer.from(html), ext: '.html' };
    }
    return { body: fs.readFileSync(f), ext: path.extname(f) };
  }

  return { call, file, forget };
}

module.exports = { createFocusTrack, WEB };
