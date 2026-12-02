'use strict';

// AIO Cloud: accounts, the AIO configuration and FocusTrack data for the desktop app, and a small website.
// Plain Node (http + node:sqlite), no dependencies. The website logs in with email or username + password (+ a
// 6-digit code when two-step verification is on) and keeps an HttpOnly cookie. The desktop app connects with an
// API key made on the website; it gets a token per workplace ("Authorization: Bearer <token>"). Deleting the key
// disconnects every workplace that used it. Only administrators create accounts. Everything a user sees or
// changes is limited to their own account.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const db = require('./db');
const totp = require('./totp');
const { createFocusTrack } = require('./focustrack');

const MAX_BODY = 25 * 1024 * 1024;
const WEB_SESSION_DAYS = 30;
const DEVICE_SESSION_DAYS = 365;
const PALETTE = ['#2B84AE', '#E8743B', '#2BAE8A', '#9B5DE5', '#E0B43A', '#D9365E', '#3A86FF', '#7CB518', '#F15BB5', '#00BBF9'];

// ---------- passwords and tokens ----------
const scrypt = (pw, salt) => crypto.scryptSync(String(pw), salt, 64, { N: 16384, r: 8, p: 1 });
function hashPassword(pw) { const salt = crypto.randomBytes(16); return `scrypt$${salt.toString('hex')}$${scrypt(pw, salt).toString('hex')}`; }
function checkPassword(pw, stored) {
  const [kind, salt, hash] = String(stored || '').split('$');
  if (kind !== 'scrypt' || !salt || !hash) return false;
  const a = scrypt(pw, Buffer.from(salt, 'hex')), b = Buffer.from(hash, 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
const sha = (s) => crypto.createHash('sha256').update(s).digest('hex');
function newSession(userId, kind, deviceId = null, keyId = null) {
  const token = crypto.randomBytes(32).toString('base64url');
  const now = Date.now();
  db.run('INSERT INTO sessions (token_hash, user_id, device_id, kind, created, last_used, expires, key_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    sha(token), userId, deviceId, kind, now, now, now + (kind === 'web' ? WEB_SESSION_DAYS : DEVICE_SESSION_DAYS) * 86400000, keyId);
  return token;
}
const webCookie = (token) => `aio_session=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${WEB_SESSION_DAYS * 86400}`;

// ---------- validation ----------
const bad = (status, message, extra) => Object.assign(new Error(message), { status, extra });
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const USERNAME_RE = /^[A-Za-z0-9._-]{2,32}$/;
function cleanEmail(v) { const e = String(v || '').trim().toLowerCase(); if (!EMAIL_RE.test(e)) throw bad(400, 'Geef een geldig e-mailadres'); return e; }
function cleanUsername(v) {
  const u = String(v || '').trim();
  if (!u) return null;
  if (!USERNAME_RE.test(u)) throw bad(400, 'Een gebruikersnaam heeft 2 tot 32 letters, cijfers, punten, streepjes of liggende streepjes');
  return u;
}
function checkNewPassword(pw) { if (String(pw || '').length < 10) throw bad(400, 'Het wachtwoord moet minstens 10 tekens hebben'); return String(pw); }
function assertFree(email, username, exceptId = 0) {
  if (email && db.one('SELECT 1 AS x FROM users WHERE email = ? AND id != ?', email, exceptId)) throw bad(409, 'Dit e-mailadres is al in gebruik');
  if (username && db.one('SELECT 1 AS x FROM users WHERE username = ? COLLATE NOCASE AND id != ?', username, exceptId)) throw bad(409, 'Deze gebruikersnaam is al in gebruik');
}
const userJson = (u) => ({ id: u.id, email: u.email, username: u.username || null, name: u.name, is_admin: !!u.is_admin, totp_on: !!u.totp_on, totp_required: !!u.totp_required, disabled: !!u.disabled });

// ---------- API keys: "aio_<8 hex>_<secret>"; only the hash is stored, the key is shown once ----------
function newApiKey() {
  const prefix = crypto.randomBytes(4).toString('hex');
  return { key: `aio_${prefix}_${crypto.randomBytes(24).toString('base64url')}`, prefix };
}

// ---------- login throttling: 8 failures per address+account in 15 minutes ----------
const failures = new Map();
const WINDOW = 15 * 60000;
// per address+account 8 failures; per account (whatever the address) 20 failures
const limitOf = (key) => (key.startsWith('acct|') ? 20 : 8);
function throttled(key) { const f = failures.get(key); return !!f && f.n >= limitOf(key) && Date.now() - f.first < WINDOW; }
function fail(key) {
  const f = failures.get(key);
  if (!f || Date.now() - f.first > WINDOW) failures.set(key, { n: 1, first: Date.now() }); else f.n++;
  if (failures.size > 5000) { const t = Date.now(); for (const [k, v] of failures) if (t - v.first > WINDOW) failures.delete(k); }
}

// ---------- http helpers ----------
const json = (res, status, body, headers = {}) => { res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers }); res.end(JSON.stringify(body)); };
const err = (res, status, message) => json(res, status, { error: message });
const REPLY = Symbol('reply');
// A route returns plain data (200 JSON) or reply(status, body, headers) for anything else.
const reply = (status, body, headers) => ({ [REPLY]: true, status, body, headers });
function readBody(req) {
  const max = /^\/api\/(config|ft\/blob)\b/.test(String(req.url || '')) ? MAX_BODY : 64 * 1024;
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', (c) => { size += c.length; if (size > max) { reject(Object.assign(new Error('Te groot'), { status: 413 })); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(chunks.length ? JSON.parse(Buffer.concat(chunks).toString('utf8')) : {}); } catch (_) { reject(Object.assign(new Error('Ongeldige JSON'), { status: 400 })); } });
    req.on('error', reject);
  });
}
const decodeSafe = (v) => { try { return decodeURIComponent(v); } catch (_) { return v; } };
const cookies = (req) => Object.fromEntries(String(req.headers.cookie || '').split(';').map((c) => c.trim().split('=')).filter((p) => p[0]).map(([k, ...v]) => [k, decodeSafe(v.join('='))]));
const PRIVATE = /^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)|^::1$|^fc|^fd/i;
const clientIp = (req) => {
  const remote = String(req.socket.remoteAddress || '');
  const hops = String(req.headers['x-forwarded-for'] || '').split(',').map((x) => x.trim()).filter(Boolean);
  return hops.length && PRIVATE.test(remote) ? hops[hops.length - 1] : remote;
};

// FocusTrack calls an integration key may make. Read: only looking. Write: also assigning and writing time.
// Everything else (settings, pause, Gripp setup, wiping, importing, sync) stays with the app and the website.
const FT_READ = new Set(['dag', 'week', 'ongedaanLijst', 'regels', 'favorieten', 'klantenLijst', 'klanten', 'suggesties', 'instellingen', 'werkplekken', 'status']);
const FT_WRITE = new Set([...FT_READ, 'toewijzen', 'ongedaan', 'tijdWeghalen', 'wegTerug', 'toewijzingOngedaan', 'dagOpslaan', 'tijdSchrijven', 'exportGripp',
  'pauzeAanpassen', 'pauzeWeg', 'bereikSchrijven', 'samenvoegen', 'bevestigDag', 'bevestigBlok', 'bevestigingOngedaan', 'ongedaanToewijzing',
  'klantMaken', 'klantWijzig', 'regelAan', 'regelMaken', 'omschrijvingZetten', 'suggestieMaakKlant', 'suggestieNegeer']);

// The args per call, for keys: "a|b" = one of these is needed, "x?" = optional. Times are epoch ms, dates YYYY-MM-DD,
// van/tot "HH:MM". A key call with a missing or unknown arg gets a 400 that says which, instead of a vague error.
const FT_ARGS = {
  status: '', dag: 'date', week: 'date', ongedaanLijst: '', regels: 'klantId? soort? date? zoek? limit?', favorieten: '', klantenLijst: '', klanten: '',
  suggesties: '', instellingen: '', werkplekken: '',
  toewijzen: 'start end klantId|soort|nieuweKlant leer? omschrijving?', ongedaan: 'id? token? alleen?', toewijzingOngedaan: 'id? token? alleen?',
  tijdWeghalen: 'start end', wegTerug: 'start end', dagOpslaan: 'date notitie? klantId? soort? nieuweKlant? van? tot? weg?',
  tijdSchrijven: 'date van tot klantId|soort|nieuweKlant', exportGripp: 'date alleenBevestigd?', pauzeAanpassen: 'oudStart oudEnd start end', pauzeWeg: 'start end',
  bereikSchrijven: 'start end klantId|soort|nieuweKlant', samenvoegen: 'blokken klantId|soort|nieuweKlant leer?', bevestigDag: 'date leer?',
  bevestigBlok: 'start end klantId? soort? leer?', bevestigingOngedaan: 'date', ongedaanToewijzing: 'start end',
  klantMaken: 'naam soort?', klantWijzig: 'id naam? kleur? actief?', regelAan: 'id actief', regelMaken: 'zin klantId|soort|nieuweKlant gewicht?',
  omschrijvingZetten: 'start? end? date? van? tot? tekst|omschrijving', suggestieMaakKlant: 'term naam?', suggestieNegeer: 'term',
};
const ftSig = (name) => { const s = FT_ARGS[name]; return s ? s.split(' ').join(', ') : '(geen)'; };
function checkFtArgs(name, args) {
  const spec = FT_ARGS[name];
  if (spec == null) return;
  const parts = spec ? spec.split(' ') : [];
  const known = new Set(parts.flatMap((x) => x.replace(/\?$/, '').split('|')));
  const has = (k) => args[k] !== undefined && args[k] !== null && args[k] !== '';
  const missing = parts.filter((x) => !x.endsWith('?') && !x.split('|').some((k) => has(k) || (k === 'tekst' && args.tekst === '') || (k === 'omschrijving' && args.omschrijving === '')));
  const unknown = Object.keys(args).filter((k) => !known.has(k));
  if (!missing.length && !unknown.length) return;
  const msg = [missing.length ? 'ontbreekt: ' + missing.join(', ') : '', unknown.length ? 'onbekend: ' + unknown.join(', ') : ''].filter(Boolean).join('; ');
  throw bad(400, `${name}: ${msg}. Verwacht: ${ftSig(name)}`, { verwacht: FT_ARGS[name] });
}

const KEY_KEEP = 7 * 86400000;
/** Who created, revoked or restored a key: ip, browser or app, and the session kind (web, device + workplace, integration). */
function keyEvent(req, a, k, action) {
  const via = a.session ? a.session.kind + (a.deviceId ? ':' + a.deviceId : '') : '';
  db.run('INSERT INTO key_events (user_id, key_id, prefix, action, at, ip, ua, via) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
    a.user.id, k.id, k.prefix, action, Date.now(), clientIp(req), String(req.headers['user-agent'] || '').slice(0, 200), via);
  db.run('DELETE FROM key_events WHERE user_id = ? AND at < ?', a.user.id, Date.now() - 90 * 86400000);
}

/** An integration key (Claude Chat) is used directly as Bearer token; it never becomes a workplace session. */
function keyAuth(token) {
  if (!token.startsWith('aio_')) return null;
  const k = db.one("SELECT * FROM api_keys WHERE key_hash = ? AND scope IN ('read', 'write') AND revoked IS NULL", sha(token));
  const row = k && db.one('SELECT * FROM users WHERE id = ?', k.user_id);
  if (!row || row.disabled) return null;
  if (!k.last_used || Date.now() - k.last_used > 60000) db.run('UPDATE api_keys SET last_used = ? WHERE id = ?', Date.now(), k.id);
  return { user: userJson(row), session: { kind: 'integration', scope: k.scope, key_id: k.id }, deviceId: null, tokenHash: null };
}

/** A clear reason when a Bearer aio_ key is refused: wrong kind or revoked. Only for keys of this server, no extra info otherwise. */
function wrongKey(req) {
  const h = String(req.headers.authorization || '');
  if (!h.startsWith('Bearer aio_')) return null;
  const k = db.one('SELECT scope, revoked FROM api_keys WHERE key_hash = ?', sha(h.slice(7)));
  if (!k) return null;
  if (k.revoked) return 'Deze API-sleutel is ingetrokken. Herstel hem op de website onder API-sleutels, of maak een nieuwe.';
  if (!k.scope) return 'Dit is een werkplek-sleutel (AIO Dashboard). Maak voor een koppeling een sleutel van de soort Koppeling.';
  return null;
}

function auth(req) {
  const h = String(req.headers.authorization || '');
  const token = h.startsWith('Bearer ') ? h.slice(7) : cookies(req).aio_session;
  if (!token) return null;
  if (h.startsWith('Bearer aio_')) return keyAuth(token);
  const s = db.one('SELECT * FROM sessions WHERE token_hash = ?', sha(token));
  if (!s || s.expires < Date.now()) return null;
  const row = db.one('SELECT * FROM users WHERE id = ?', s.user_id);
  if (!row || row.disabled) return null;
  const user = userJson(row);
  if (Date.now() - s.last_used > 60000) {
    db.run('UPDATE sessions SET last_used = ? WHERE token_hash = ?', Date.now(), s.token_hash);
    if (s.device_id) db.run('UPDATE devices SET last_seen = ? WHERE user_id = ? AND id = ?', Date.now(), user.id, s.device_id);
  }
  if (s.key_id && Date.now() - s.last_used > 60000) db.run('UPDATE api_keys SET last_used = ? WHERE id = ?', Date.now(), s.key_id);
  return { user, session: s, deviceId: s.device_id, tokenHash: s.token_hash };
}

function registerDevice(userId, d) {
  const id = String(d.id || '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 64);
  if (!id || id === 'web') throw Object.assign(new Error('Apparaat-id ontbreekt of is ongeldig'), { status: 400 });
  const now = Date.now();
  const ex = db.one('SELECT * FROM devices WHERE user_id = ? AND id = ?', userId, id);
  if (ex) {
    db.run('UPDATE devices SET last_seen = ?, platform = ?, app_version = ? WHERE user_id = ? AND id = ?', now, String(d.platform || ex.platform || ''), String(d.version || ''), userId, id);
  } else {
    const n = db.one('SELECT COUNT(*) AS c FROM devices WHERE user_id = ?', userId).c;
    db.run('INSERT INTO devices (user_id, id, name, platform, color, created, last_seen, app_version) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
      userId, id, String(d.name || 'Werkplek').slice(0, 60), String(d.platform || ''), PALETTE[n % PALETTE.length], now, now, String(d.version || ''));
  }
  return id;
}
const devicesOf = (userId) => db.all('SELECT id, name, platform, color, created, last_seen, app_version FROM devices WHERE user_id = ? ORDER BY created', userId);

// ---------- FocusTrack: hours per day per device, for the website (spans minus that device's idle time) ----------
function minus(start, end, afk) {
  let parts = [[start, end]];
  for (const a of afk) {
    if (a.end_ms <= start || a.start_ms >= end) continue;
    const next = [];
    for (const [s, e] of parts) {
      if (a.end_ms <= s || a.start_ms >= e) { next.push([s, e]); continue; }
      if (a.start_ms > s) next.push([s, a.start_ms]);
      if (a.end_ms < e) next.push([a.end_ms, e]);
    }
    parts = next;
  }
  return parts.reduce((n, [s, e]) => n + (e - s), 0);
}
function hoursPerDay(userId, days = 14) {
  const since = new Date(Date.now() - days * 86400000).toISOString().slice(0, 10);
  const rows = db.all("SELECT device_id, key, data FROM ft_blobs WHERE user_id = ? AND kind = 'day' AND key >= ? ORDER BY key", userId, since);
  return rows.map((r) => {
    let d; try { d = JSON.parse(r.data); } catch (_) { return null; }
    const ms = (d.spans || []).reduce((n, s) => n + minus(s.start_ms, s.end_ms, d.afk || []), 0);
    return { date: r.key, device: r.device_id, hours: Math.round(ms / 36000) / 100 };
  }).filter(Boolean);
}

/** One day for the website: per workplace the active periods (gaps under 5 minutes joined), hours, and what was used most. */
function dayDetail(userId, date) {
  const rows = db.all("SELECT device_id, data FROM ft_blobs WHERE user_id = ? AND kind = 'day' AND key = ?", userId, date);
  return rows.map((r) => {
    let d; try { d = JSON.parse(r.data); } catch (_) { return null; }
    const afk = d.afk || [];
    const pieces = [];
    const wat = new Map(), titels = new Map();
    for (const sp of d.spans || []) {
      let parts = [[sp.start_ms, sp.end_ms]];
      for (const a of afk) parts = parts.flatMap(([s, e]) => (a.end_ms <= s || a.start_ms >= e) ? [[s, e]] : [[s, Math.max(s, a.start_ms)], [Math.min(e, a.end_ms), e]].filter(([x, y]) => y > x));
      for (const [s, e] of parts) {
        pieces.push([s, e]);
        const label = sp.service || String(sp.exe || '').replace(/\.exe$/i, '') || 'onbekend';
        wat.set(label, (wat.get(label) || 0) + (e - s));
        if (sp.title) titels.set(sp.title.slice(0, 90), (titels.get(sp.title.slice(0, 90)) || 0) + (e - s));
      }
    }
    pieces.sort((a, b) => a[0] - b[0]);
    const blokken = [];
    for (const [s, e] of pieces) {
      const last = blokken[blokken.length - 1];
      if (last && s - last[1] <= 5 * 60000) last[1] = Math.max(last[1], e); else blokken.push([s, e]);
    }
    const ms = pieces.reduce((n, [s, e]) => n + (e - s), 0);
    const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
    return { device: r.device_id, hours: Math.round(ms / 36000) / 100, blokken: blokken.map(([start, end]) => ({ start, end })),
      wat: top(wat, 8).map(([label, t]) => ({ label, hours: Math.round(t / 36000) / 100 })), titels: top(titels, 8).map(([t]) => t) };
  }).filter(Boolean);
}

// ---------- downloads: whatever installer files are in the downloads folder ----------
// sha256 per release file, so the app can verify the installer before running it (cached on size + date)
const hashCache = new Map();
function sha256Of(file, st) {
  const k = file + '|' + st.size + '|' + st.mtimeMs;
  if (!hashCache.has(k)) { try { hashCache.set(k, crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex')); } catch (_) { return null; } }
  return hashCache.get(k);
}
function releases(dir) {
  let files = [];
  try { files = fs.readdirSync(dir); } catch (_) { return { latest: null, files: [] }; }
  const ver = (f) => { const m = f.match(/(\d+)\.(\d+)\.(\d+)/); return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : [0, 0, 0]; };
  const cmp = (a, b) => { for (let i = 0; i < 3; i++) if (a[i] !== b[i]) return a[i] - b[i]; return 0; };
  const list = files.filter((f) => /\.(exe|zip|dmg|pkg|intunewin)$/i.test(f)).map((f) => {
    const st = fs.statSync(path.join(dir, f));
    const kind = /\.exe$/i.test(f) ? 'windows' : /arm64/i.test(f) ? 'mac-arm64' : /x64/i.test(f) && /mac/i.test(f) ? 'mac-x64' : /intunewin$/i.test(f) ? 'intune' : 'other';
    return { file: f, kind, version: ver(f).join('.'), size: st.size, date: st.mtimeMs, sha256: kind === 'intune' ? null : sha256Of(path.join(dir, f), st) };
  }).sort((a, b) => cmp(ver(b.file), ver(a.file)) || b.date - a.date);
  return { latest: list.length ? list[0].version : null, files: list };
}

// ---------- the app ----------
function createApp({ dataDir, webDir }) {
  db.open(path.join(dataDir, 'aio.db'));
  const ft = createFocusTrack({ dataDir, db, devicesOf });
  const downloads = path.join(dataDir, 'downloads');
  fs.mkdirSync(downloads, { recursive: true });

  // Until the first account exists, setup needs a one-time code that only someone with access to the
  // server can read (data/setup-code.txt and the container log), so a stranger cannot claim the admin role.
  const codeFile = path.join(dataDir, 'setup-code.txt');
  let setupCode = null;
  if (!db.one('SELECT 1 AS x FROM users LIMIT 1')) {
    setupCode = process.env.AIO_SETUP_CODE || (fs.existsSync(codeFile) ? fs.readFileSync(codeFile, 'utf8').trim() : crypto.randomBytes(5).toString('hex'));
    fs.writeFileSync(codeFile, setupCode + '\n', { mode: 0o600 });
    console.log(`No accounts yet. Setup code: ${setupCode}`);
  }

  const routes = {
    'GET /api/health': () => ({ ok: true, time: Date.now() }),
    'GET /api/setup': () => ({ needsFirstUser: !db.one('SELECT 1 AS x FROM users LIMIT 1') }),

    // the very first account becomes the administrator; after that only an administrator adds accounts
    'POST /api/setup': async (req, res) => {
      const b = await readBody(req);
      if (db.one('SELECT 1 AS x FROM users LIMIT 1')) throw Object.assign(new Error('Er bestaat al een beheerder'), { status: 403 });
      if (!setupCode || String(b.code || '').trim().toLowerCase() !== String(setupCode).toLowerCase()) throw Object.assign(new Error('De setupcode klopt niet'), { status: 403 });
      const email = cleanEmail(b.email), username = cleanUsername(b.username), pw = checkNewPassword(b.password);
      const id = Number(db.run('INSERT INTO users (email, username, name, pw_hash, is_admin, created) VALUES (?, ?, ?, ?, 1, ?)', email, username, String(b.name || '').trim() || username || email, hashPassword(pw), Date.now()).lastInsertRowid);
      setupCode = null;
      try { fs.unlinkSync(codeFile); } catch (_) {}
      return reply(200, { ok: true }, { 'set-cookie': webCookie(newSession(id, 'web')) });
    },

    'POST /api/auth/login': async (req) => {
      const b = await readBody(req);
      const login = String(b.login || b.email || '').trim();
      const key = clientIp(req) + '|' + login.toLowerCase(), acct = 'acct|' + login.toLowerCase();
      if (throttled(key) || throttled(acct)) throw bad(429, 'Te veel pogingen. Probeer het over een kwartier opnieuw.');
      const u = login.includes('@') ? db.one('SELECT * FROM users WHERE email = ?', login.toLowerCase()) : db.one('SELECT * FROM users WHERE username = ? COLLATE NOCASE', login);
      if (!u || u.disabled || !checkPassword(b.password, u.pw_hash)) { fail(key); fail(acct); throw bad(401, 'Gebruikersnaam, e-mailadres of wachtwoord klopt niet'); }
      if (u.totp_on) {
        if (!String(b.code || '').trim()) throw bad(401, 'Vul de code uit je authenticator-app in', { need2fa: true });
        const step = totp.verify(u.totp_secret, b.code);
        if (step < 0 || step <= u.totp_last) { fail(key); fail(acct); throw bad(401, 'De code klopt niet', { need2fa: true }); }
        db.run('UPDATE users SET totp_last = ? WHERE id = ?', step, u.id);
      }
      failures.delete(key); failures.delete(acct);
      return reply(200, { ok: true, user: userJson(u) }, { 'set-cookie': webCookie(newSession(u.id, 'web')) });
    },
    // the desktop app: API key (made on the website) -> a long-lived token for this workplace
    'POST /api/auth/key': async (req) => {
      const b = await readBody(req);
      const ipKey = clientIp(req) + '|apikey';
      if (throttled(ipKey)) throw bad(429, 'Te veel pogingen. Probeer het over een kwartier opnieuw.');
      const k = db.one('SELECT * FROM api_keys WHERE key_hash = ? AND scope IS NULL AND revoked IS NULL', sha(String(b.key || '').trim()));
      const u = k && db.one('SELECT * FROM users WHERE id = ?', k.user_id);
      if (!k || !u || u.disabled) { fail(ipKey); throw bad(401, 'Deze API-sleutel is onbekend of ingetrokken'); }
      if (!b.device) throw bad(400, 'Apparaatgegevens ontbreken');
      failures.delete(ipKey);
      const deviceId = registerDevice(u.id, b.device);
      db.run('UPDATE api_keys SET last_used = ? WHERE id = ?', Date.now(), k.id);
      return { token: newSession(u.id, 'device', deviceId, k.id), user: { email: u.email, username: u.username, name: u.name }, device: db.one('SELECT id, name, color FROM devices WHERE user_id = ? AND id = ?', u.id, deviceId) };
    },
    'POST /api/auth/logout': (req, res, a) => { db.run('DELETE FROM sessions WHERE token_hash = ?', a.tokenHash); return reply(200, { ok: true }, { 'set-cookie': 'aio_session=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0' }); },

    // ---- API keys for the desktop app ----
    'GET /api/keys': (req, res, a) => {
      db.run('DELETE FROM api_keys WHERE user_id = ? AND revoked IS NOT NULL AND revoked < ?', a.user.id, Date.now() - KEY_KEEP);
      return db.all('SELECT k.id, k.name, k.prefix, k.scope, k.created, k.last_used, k.revoked, (SELECT COUNT(*) FROM sessions s WHERE s.key_id = k.id) AS werkplekken FROM api_keys k WHERE k.user_id = ? ORDER BY k.id', a.user.id);
    },
    'POST /api/keys': async (req, res, a) => {
      const b = await readBody(req);
      const { key, prefix } = newApiKey();
      if (b.scope !== undefined && b.scope !== null && !['', 'werkplek', 'read', 'write'].includes(b.scope)) throw bad(400, 'Kies de soort sleutel: werkplek, koppeling lezen of koppeling lezen en schrijven');
      const scope = ['read', 'write'].includes(b.scope) ? b.scope : null;
      const name = String(b.name || '').trim().slice(0, 60) || (scope ? 'Claude Chat' : 'AIO Dashboard');
      const id = Number(db.run('INSERT INTO api_keys (user_id, name, key_hash, prefix, created, scope) VALUES (?, ?, ?, ?, ?, ?)', a.user.id, name, sha(key), prefix, Date.now(), scope).lastInsertRowid);
      keyEvent(req, a, { id, prefix }, 'create:' + (scope || 'werkplek'));
      return { id, name, prefix, key, scope };
    },
    // Revoking needs the prefix too: ids are reused after a delete, so a stale page or client that only knows an old id
    // must never hit a newer key. The key is kept 7 days (revoked) so a mistake can be undone.
    'DELETE /api/keys/:id': (req, res, a, p) => {
      const prefix = String(new URL(req.url, 'http://x').searchParams.get('prefix') || '');
      const k = db.one('SELECT id, prefix, revoked FROM api_keys WHERE id = ? AND user_id = ?', Number(p.id), a.user.id);
      if (!k || k.prefix !== prefix) { keyEvent(req, a, { id: Number(p.id), prefix }, 'revoke-refused'); throw bad(404, 'Sleutel niet gevonden (de lijst was verouderd). Ververs de pagina.'); }
      if (k.revoked) return { ok: true };
      db.run('DELETE FROM sessions WHERE key_id = ?', k.id);   // every workplace connected with it is disconnected
      db.run('UPDATE api_keys SET revoked = ? WHERE id = ?', Date.now(), k.id);
      keyEvent(req, a, k, 'revoke');
      return { ok: true };
    },
    'POST /api/keys/:id/restore': async (req, res, a, p) => {
      const b = await readBody(req);
      const k = db.one('SELECT id, prefix, revoked FROM api_keys WHERE id = ? AND user_id = ?', Number(p.id), a.user.id);
      if (!k || k.prefix !== String(b.prefix || '') || !k.revoked) throw bad(404, 'Sleutel niet gevonden of niet ingetrokken');
      db.run('UPDATE api_keys SET revoked = NULL WHERE id = ?', k.id);
      keyEvent(req, a, k, 'restore');
      return { ok: true };
    },
    'GET /api/keys/events': (req, res, a) => db.all('SELECT key_id, prefix, action, at, ip, ua, via FROM key_events WHERE user_id = ? ORDER BY id DESC LIMIT 100', a.user.id),

    // ---- two-step verification (authenticator app) ----
    'POST /api/2fa/setup': (req, res, a) => {
      const u = db.one('SELECT * FROM users WHERE id = ?', a.user.id);
      if (u.totp_on) throw bad(400, 'Tweestapsverificatie staat al aan');
      const secret = totp.newSecret();
      db.run('UPDATE users SET totp_secret = ? WHERE id = ?', secret, u.id);
      return { secret, uri: totp.uri(secret, u.username || u.email) };
    },
    'POST /api/2fa/enable': async (req, res, a) => {
      const b = await readBody(req);
      const u = db.one('SELECT * FROM users WHERE id = ?', a.user.id);
      const step = totp.verify(u.totp_secret, b.code);
      if (step < 0) throw bad(400, 'De code klopt niet. Controleer de tijd op je telefoon en probeer de volgende code.');
      db.run('UPDATE users SET totp_on = 1, totp_last = ? WHERE id = ?', step, u.id);
      return { ok: true };
    },
    'POST /api/2fa/disable': async (req, res, a) => {
      const b = await readBody(req);
      const u = db.one('SELECT * FROM users WHERE id = ?', a.user.id);
      if (u.totp_required) throw bad(403, 'Voor dit account is tweestapsverificatie verplicht');
      if (!checkPassword(b.password, u.pw_hash)) throw bad(400, 'Wachtwoord klopt niet');
      db.run('UPDATE users SET totp_on = 0, totp_secret = NULL, totp_last = 0 WHERE id = ?', u.id);
      return { ok: true };
    },
    'POST /api/auth/password': async (req, res, a) => {
      const b = await readBody(req);
      const u = db.one('SELECT * FROM users WHERE id = ?', a.user.id);
      if (!checkPassword(b.current, u.pw_hash)) throw bad(400, 'Huidig wachtwoord klopt niet');
      db.run('UPDATE users SET pw_hash = ? WHERE id = ?', hashPassword(checkNewPassword(b.next)), a.user.id);
      db.run("DELETE FROM sessions WHERE user_id = ? AND kind = 'web' AND token_hash != ?", a.user.id, a.tokenHash);   // other browsers log in again
      return { ok: true };
    },

    'GET /api/me': (req, res, a) => ({ user: a.user, device: a.deviceId, devices: devicesOf(a.user.id) }),

    // ---- workplaces ----
    'GET /api/devices': (req, res, a) => devicesOf(a.user.id),
    'PATCH /api/devices/:id': async (req, res, a, p) => {
      const b = await readBody(req);
      const d = db.one('SELECT * FROM devices WHERE user_id = ? AND id = ?', a.user.id, p.id);
      if (!d) throw Object.assign(new Error('Werkplek niet gevonden'), { status: 404 });
      const color = /^#[0-9a-f]{6}$/i.test(b.color || '') ? b.color : d.color;
      const name = String(b.name || '').trim().slice(0, 60) || d.name;
      db.run('UPDATE devices SET color = ?, name = ? WHERE user_id = ? AND id = ?', color, name, a.user.id, p.id);
      return devicesOf(a.user.id);
    },
    'DELETE /api/devices/:id': (req, res, a, p) => {
      db.run('DELETE FROM sessions WHERE user_id = ? AND device_id = ?', a.user.id, p.id);   // signs that workplace out
      db.run('DELETE FROM devices WHERE user_id = ? AND id = ?', a.user.id, p.id);
      return devicesOf(a.user.id);
    },

    // ---- AIO configuration (services, workspaces, settings): last writer wins, with a revision number ----
    'GET /api/config': (req, res, a, p, q) => {
      const c = db.one('SELECT rev, data, updated, device_id FROM config WHERE user_id = ?', a.user.id);
      if (!c) return { rev: 0, data: null };
      if (q.get('since') && Number(q.get('since')) === c.rev) return reply(304, null);
      return { rev: c.rev, updated: c.updated, device: c.device_id, data: JSON.parse(c.data) };
    },
    'PUT /api/config': async (req, res, a) => {
      const b = await readBody(req);
      if (!b || typeof b.data !== 'object' || !Array.isArray(b.data.services)) throw Object.assign(new Error('Geen geldige configuratie'), { status: 400 });
      return db.tx(() => {
        const c = db.one('SELECT rev FROM config WHERE user_id = ?', a.user.id);
        const rev = (c ? c.rev : 0) + 1;
        db.run('INSERT INTO config (user_id, rev, data, updated, device_id) VALUES (?, ?, ?, ?, ?) ON CONFLICT(user_id) DO UPDATE SET rev = excluded.rev, data = excluded.data, updated = excluded.updated, device_id = excluded.device_id',
          a.user.id, rev, JSON.stringify(b.data), Date.now(), a.deviceId);
        return { rev };
      });
    },

    // ---- FocusTrack: the desktop app's sync blobs ----
    'PUT /api/ft/blob': async (req, res, a) => {
      if (!a.deviceId) throw Object.assign(new Error('Alleen vanuit de app'), { status: 403 });
      const b = await readBody(req);
      const kind = b.kind === 'day' ? 'day' : b.kind === 'state' ? 'state' : null;
      const key = kind === 'day' ? String(b.key || '') : '';
      if (!kind || (kind === 'day' && !/^\d{4}-\d{2}-\d{2}$/.test(key)) || !b.data || typeof b.data !== 'object' || Array.isArray(b.data)) throw Object.assign(new Error('Ongeldige gegevens'), { status: 400 });
      const hash = String(b.hash || '');
      return db.tx(() => {
        const ex = db.one('SELECT hash FROM ft_blobs WHERE user_id = ? AND device_id = ? AND kind = ? AND key = ?', a.user.id, a.deviceId, kind, key);
        if (ex && ex.hash === hash) return { unchanged: true };
        const c = db.one('SELECT ft_seq FROM counters WHERE user_id = ?', a.user.id);
        const seq = (c ? c.ft_seq : 0) + 1;
        db.run('INSERT INTO counters (user_id, ft_seq) VALUES (?, ?) ON CONFLICT(user_id) DO UPDATE SET ft_seq = excluded.ft_seq', a.user.id, seq);
        db.run('INSERT INTO ft_blobs (user_id, device_id, kind, key, hash, data, seq, updated) VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(user_id, device_id, kind, key) DO UPDATE SET hash = excluded.hash, data = excluded.data, seq = excluded.seq, updated = excluded.updated',
          a.user.id, a.deviceId, kind, key, hash, JSON.stringify(b.data), seq, Date.now());
        return { seq };
      });
    },
    // other workplaces' blobs changed after `since` (at most 200 per call; ask again with the returned `next`)
    'GET /api/ft/changes': (req, res, a, p, q) => {
      const since = Number(q.get('since') || 0);
      const rows = db.all('SELECT device_id, kind, key, hash, data, seq FROM ft_blobs WHERE user_id = ? AND seq > ? AND device_id != ? ORDER BY seq LIMIT 200', a.user.id, since, a.deviceId || '');
      const top = db.one('SELECT ft_seq FROM counters WHERE user_id = ?', a.user.id);
      return { items: rows.map((r) => ({ device: r.device_id, kind: r.kind, key: r.key, hash: r.hash, seq: r.seq, data: JSON.parse(r.data) })), next: rows.length ? rows[rows.length - 1].seq : Math.max(since, top ? top.ft_seq : 0), more: rows.length === 200 };
    },
    'DELETE /api/ft/device': (req, res, a) => { db.run('DELETE FROM ft_blobs WHERE user_id = ? AND device_id = ?', a.user.id, a.deviceId || ''); return { ok: true }; },

    // ---- overview for the website ----
    'GET /api/overview': (req, res, a) => {
      const c = db.one('SELECT rev, data, updated, device_id FROM config WHERE user_id = ?', a.user.id);
      let cfg = null;
      if (c) { try { const d = JSON.parse(c.data); cfg = { rev: c.rev, updated: c.updated, device: c.device_id, services: (d.services || []).map((s) => ({ name: s.name, url: s.url, icon: s.icon || null, color: s.color || null, disabled: !!s.disabled })), workspaces: (d.workspaces || []).map((w) => ({ name: w.name, count: (w.serviceIds || []).length, accent: w.accent || null, accent2: w.accent2 || null })) }; } catch (_) { /* unreadable */ } }
      const ftState = db.all("SELECT device_id, updated FROM ft_blobs WHERE user_id = ? AND kind = 'state'", a.user.id);
      return { user: a.user, devices: devicesOf(a.user.id), config: cfg, focustrack: { devices: ftState, days: hoursPerDay(a.user.id) }, releases: releases(downloads) };
    },
    'GET /api/releases': () => releases(downloads),
    'POST /api/tt/:name': async (req, res, a, p) => {
      const key = a.session.kind === 'integration';
      if (key) {
        // the calls this key may make, with their args
        if (p.name === 'functies') return { value: [...(a.session.scope === 'write' ? FT_WRITE : FT_READ)].map((n) => ({ naam: n, args: FT_ARGS[n] || '', schrijft: !FT_READ.has(n) })) };
        if (!(a.session.scope === 'write' ? FT_WRITE : FT_READ).has(p.name)) throw bad(403, a.session.scope === 'read' && FT_WRITE.has(p.name) ? 'Deze sleutel mag alleen lezen' : `Niet toegestaan met een koppelingssleutel: ${p.name} (zie /api/tt/functies)`);
      } else if (a.session.kind !== 'web') throw bad(403, 'Alleen via de website');
      const b = await readBody(req);
      const args = b && b.args && typeof b.args === 'object' && !Array.isArray(b.args) ? b.args : {};
      if (key) checkFtArgs(p.name, args);
      try {
        return { value: await ft.call(a.user, p.name, args) };
      } catch (e) {
        if (e.status || !key) throw e;
        console.error(e);
        throw bad(500, `${p.name} mislukte: ${e.message}. Verwacht: ${ftSig(p.name)}`, { verwacht: FT_ARGS[p.name] || '' });
      }
    },
    'GET /api/ft/day': (req, res, a, p, q) => {
      const date = String(q.get('date') || '');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw bad(400, 'Ongeldige datum');
      return { date, devices: devicesOf(a.user.id), werkplekken: dayDetail(a.user.id, date) };
    },

    // ---- administrator: accounts ----
    'GET /api/admin/users': (req, res, a) => {
      admin(a);
      return db.all('SELECT u.*, (SELECT COUNT(*) FROM devices d WHERE d.user_id = u.id) AS devices, (SELECT MAX(last_used) FROM sessions s WHERE s.user_id = u.id) AS last_seen FROM users u ORDER BY u.id')
        .map((u) => ({ ...userJson(u), created: u.created, devices: u.devices, last_seen: u.last_seen || null }));
    },
    'POST /api/admin/users': async (req, res, a) => {
      admin(a);
      const b = await readBody(req);
      const email = cleanEmail(b.email), username = cleanUsername(b.username), pw = checkNewPassword(b.password);
      assertFree(email, username);
      db.run('INSERT INTO users (email, username, name, pw_hash, is_admin, totp_required, created) VALUES (?, ?, ?, ?, ?, ?, ?)',
        email, username, String(b.name || '').trim() || username || email, hashPassword(pw), b.admin ? 1 : 0, b.require2fa ? 1 : 0, Date.now());
      return { ok: true };
    },
    'PATCH /api/admin/users/:id': async (req, res, a, p) => {
      admin(a);
      const b = await readBody(req);
      const u = db.one('SELECT * FROM users WHERE id = ?', Number(p.id));
      if (!u) throw bad(404, 'Account niet gevonden');
      const self = u.id === a.user.id;
      const email = b.email !== undefined ? cleanEmail(b.email) : u.email;
      const username = b.username !== undefined ? cleanUsername(b.username) : u.username;
      assertFree(email, username, u.id);
      if (self && (b.admin === false || b.disabled === true)) throw bad(400, 'Je kunt jezelf geen beheerder af maken of blokkeren');
      db.run('UPDATE users SET email = ?, username = ?, name = ?, is_admin = ?, totp_required = ?, disabled = ? WHERE id = ?',
        email, username, b.name !== undefined ? (String(b.name).trim() || username || email) : u.name,
        b.admin !== undefined ? (b.admin ? 1 : 0) : u.is_admin, b.require2fa !== undefined ? (b.require2fa ? 1 : 0) : u.totp_required,
        b.disabled !== undefined ? (b.disabled ? 1 : 0) : u.disabled, u.id);
      if (b.password) { db.run('UPDATE users SET pw_hash = ? WHERE id = ?', hashPassword(checkNewPassword(b.password)), u.id); if (!self) db.run('DELETE FROM sessions WHERE user_id = ?', u.id); }
      if (b.reset2fa) { db.run('UPDATE users SET totp_on = 0, totp_secret = NULL, totp_last = 0 WHERE id = ?', u.id); if (!self) db.run('DELETE FROM sessions WHERE user_id = ?', u.id); }
      if (b.disabled) db.run('DELETE FROM sessions WHERE user_id = ?', u.id);
      return userJson(db.one('SELECT * FROM users WHERE id = ?', u.id));
    },
    'DELETE /api/admin/users/:id': (req, res, a, p) => {
      admin(a);
      if (Number(p.id) === a.user.id) throw bad(400, 'Je kunt jezelf niet verwijderen');
      for (const t of ['sessions', 'devices', 'config', 'ft_blobs', 'counters', 'api_keys']) db.run(`DELETE FROM ${t} WHERE user_id = ?`, Number(p.id));
      db.run('DELETE FROM users WHERE id = ?', Number(p.id));
      ft.forget(Number(p.id));
      return { ok: true };
    },
  };
  const OPEN = new Set(['GET /api/health', 'GET /api/setup', 'POST /api/setup', 'POST /api/auth/login', 'POST /api/auth/key']);
  // an account that must use two-step verification but has not set it up yet can do only this on the website
  const SETUP_2FA = new Set(['GET /api/me', 'POST /api/2fa/setup', 'POST /api/2fa/enable', 'POST /api/auth/logout']);
  function admin(a) { if (!a.user.is_admin) throw Object.assign(new Error('Alleen voor beheerders'), { status: 403 }); }

  const INTEGRATION_OK = new Set(['GET /api/me', 'POST /api/tt/:name', 'GET /api/ft/day', 'GET /api/devices']);
  const DEVICE_OK = new Set(['GET /api/me', 'GET /api/config', 'PUT /api/config', 'PUT /api/ft/blob', 'GET /api/ft/changes', 'DELETE /api/ft/device', 'GET /api/releases', 'POST /api/auth/logout', 'GET /api/devices', 'PATCH /api/devices/:id']);
  function match(method, pathname) {
    for (const k of Object.keys(routes)) {
      const [m, pat] = k.split(' ');
      if (m !== method) continue;
      const ks = [], re = new RegExp('^' + pat.replace(/:([a-z]+)/g, (_, n) => { ks.push(n); return '([^/]+)'; }) + '$');
      const hit = re.exec(pathname);
      if (hit) return { key: k, fn: routes[k], params: Object.fromEntries(ks.map((n, i) => [n, decodeURIComponent(hit[i + 1])])) };
    }
    return null;
  }

  const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.otf': 'font/otf', '.json': 'application/json', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.zip': 'application/zip' };
  const SECURITY = { 'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY' };

  return async function handler(req, res) {
    let url;
    try { url = new URL(req.url, 'http://x'); } catch (_) { res.writeHead(400); return res.end(); }
    try {
      if (url.pathname.startsWith('/api/')) {
        const m = match(req.method, url.pathname);
        if (!m) return err(res, 404, 'Onbekend');
        let a = null;
        if (!OPEN.has(m.key)) { a = auth(req); if (!a) return err(res, 401, wrongKey(req) || 'Niet ingelogd'); }
        // a workplace token (desktop app) may only sync and update, never manage keys, passwords, 2FA or users
        if (a && a.session.kind === 'integration') { if (!INTEGRATION_OK.has(m.key)) return err(res, 403, 'Niet toegestaan met een koppelingssleutel'); }
        else if (a && a.session.kind !== 'web' && !DEVICE_OK.has(m.key)) return err(res, 403, 'Niet toegestaan vanuit de app');
        if (a && a.session.kind === 'web' && a.user.totp_required && !a.user.totp_on && !SETUP_2FA.has(m.key)) return json(res, 403, { error: 'Stel eerst tweestapsverificatie in', setup2fa: true });
        // state-changing calls from the website must come from this site (cookie + same-origin check)
        if (req.method !== 'GET' && !String(req.headers.authorization || '').startsWith('Bearer ')) {
          const origin = req.headers.origin;
          let host = null; try { host = origin ? new URL(origin).host : null; } catch (_) { host = '?'; }
          if (origin && host !== req.headers.host && host !== req.headers['x-forwarded-host']) return err(res, 403, 'Andere herkomst');
        }
        const out = await m.fn(req, res, a, m.params, url.searchParams);
        if (out && out[REPLY]) { const { status, body, headers } = out; if (status === 304) { res.writeHead(304, { 'cache-control': 'no-store' }); return res.end(); } return json(res, status, body, { ...SECURITY, ...(headers || {}) }); }
        return json(res, 200, out, SECURITY);
      }
      // downloads need a login
      if (url.pathname.startsWith('/downloads/')) {
        if (!auth(req)) { res.writeHead(302, { location: '/' }); return res.end(); }
        const f = path.basename(decodeSafe(url.pathname));
        const file = path.join(downloads, f);
        let st = null; try { st = /^[\w. -]+$/.test(f) && !f.startsWith('.') ? fs.statSync(file) : null; } catch (_) {}
        if (!st || !st.isFile()) return err(res, 404, 'Niet gevonden');
        res.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': st.size, 'content-disposition': `attachment; filename="${f.replace(/"/g, '')}"`, ...SECURITY });
        return fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
      }
      if (url.pathname === '/focustrack' || url.pathname.startsWith('/focustrack/')) {
        const a = auth(req);
        if (!a || a.session.kind !== 'web' || (a.user.totp_required && !a.user.totp_on)) { res.writeHead(302, { location: '/' }); return res.end(); }
        if (url.pathname === '/focustrack') { res.writeHead(302, { location: '/focustrack/' }); return res.end(); }
        const f = ft.file(decodeSafe(url.pathname.slice('/focustrack'.length)));
        if (!f) return err(res, 404, 'Niet gevonden');
        // FocusTrack is shown inside the website's own shell, so only this site may frame it
        res.writeHead(200, { 'content-type': MIME[f.ext] || 'application/octet-stream', 'cache-control': 'no-cache', ...SECURITY, 'x-frame-options': 'SAMEORIGIN', ...(f.name ? { 'content-disposition': `attachment; filename="${f.name}"` } : {}),
          'content-security-policy': "default-src 'self'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; frame-ancestors 'self'" });
        return res.end(f.body);
      }
      // the website (single page)
      let rel = decodeSafe(url.pathname);
      if (rel === '/' || !path.extname(rel)) rel = '/index.html';
      const file = path.normalize(path.join(webDir, rel));
      let st = null; try { st = file.startsWith(webDir + path.sep) ? fs.statSync(file) : null; } catch (_) {}
      if (!st || !st.isFile()) return err(res, 404, 'Niet gevonden');
      res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': rel === '/index.html' ? 'no-cache' : 'public, max-age=3600', ...SECURITY,
        'content-security-policy': "default-src 'self'; img-src 'self' data: https:; style-src 'self' 'unsafe-inline'; frame-ancestors 'none'" });
      fs.createReadStream(file).on('error', () => res.destroy()).pipe(res);
    } catch (e) {
      if (!res.headersSent) { if (e.status) json(res, e.status, { error: e.message, ...(e.extra || {}) }); else err(res, 500, 'Er ging iets mis'); }
      if (!e.status) console.error(e);
    }
  };
}

module.exports = { createApp, hashPassword, checkPassword };
