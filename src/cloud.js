'use strict';

// AIO Cloud account: each workplace connects with the server address and an API key made on the website. The server (server/ in this repo) keeps the AIO configuration and
// the FocusTrack registrations of every workplace of the account; this module is the client side in the main process.
//
// cloud.json (in userData) remembers the server, the account, this workplace's id and the session token. The token is
// encrypted with the OS key store (safeStorage) when that is available.
//
// Configuration: the local services.json stays the working copy. A save is pushed to the server (only when something
// shared changed); every POLL_MS the server is asked for a newer revision from another workplace, which then replaces
// the local file. Last writer wins. Settings that belong to one screen (which service/workspace is open, do not disturb)
// are never shared.

const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const EventEmitter = require('events');

const DEFAULT_SERVER = 'http://127.0.0.1:15990';
const LOCAL_KEYS = ['activeServiceId', 'activeWorkspaceId', 'dnd'];
const TIMEOUT_MS = 20000;

const sharedPart = (cfg) => {
  const c = JSON.parse(JSON.stringify(cfg || {}));
  delete c._error; delete c._blocked;
  if (c.settings) for (const k of LOCAL_KEYS) delete c.settings[k];
  return c;
};
// The session token and the whole configuration travel to this address: https only, except a server on this pc (tests, development).
function checkServer(url) {
  let u; try { u = new URL(url); } catch (_) { throw new Error('Ongeldig serveradres'); }
  if (u.protocol === 'https:') return;
  if (u.protocol === 'http:' && ['localhost', '127.0.0.1', '[::1]'].includes(u.hostname)) return;
  throw new Error('Het serveradres moet met https:// beginnen');
}
const hashOf = (obj) => crypto.createHash('sha1').update(JSON.stringify(obj)).digest('hex');

class Cloud extends EventEmitter {
  constructor({ userDataDir, version, safeStorage }) {
    super();
    this.file = path.join(userDataDir, 'cloud.json');
    this.version = version || '';
    this.safe = safeStorage && safeStorage.isEncryptionAvailable && safeStorage.isEncryptionAvailable() ? safeStorage : null;
    this.s = {};
    try { this.s = JSON.parse(fs.readFileSync(this.file, 'utf8')) || {}; } catch (_) { this.s = {}; }
    this.lastError = null;
    this.lastSync = null;
    this.pushTimer = null;
    this.changes = 0;            // bumped by every local save, so a push or pull that was under way knows it is out of date
  }

  // ---------- local state ----------
  save() {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = this.file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(this.s, null, 2));
    fs.renameSync(tmp, this.file);
  }
  token() {
    if (!this.s.token) return null;
    try { return this.s.tokenEnc ? this.safe.decryptString(Buffer.from(this.s.token, 'base64')) : this.s.token; } catch (_) { return null; }
  }
  setToken(t) {
    if (!t) { delete this.s.token; delete this.s.tokenEnc; return; }
    if (this.safe) { this.s.token = this.safe.encryptString(t).toString('base64'); this.s.tokenEnc = true; } else { this.s.token = t; this.s.tokenEnc = false; }
  }
  active() { return !!this.token(); }
  /** A local save is waiting to be sent: a pulled configuration must not overwrite it. */
  hasUnsent() { return !!this.s.dirty; }
  server() { return (this.s.server || DEFAULT_SERVER).replace(/\/+$/, ''); }
  deviceId() { return this.s.deviceId || null; }
  status() {
    return {
      active: this.active(), server: this.server(), email: this.s.email || '', username: this.s.username || '', name: this.s.name || '',
      deviceId: this.s.deviceId || null, deviceName: this.s.deviceName || '', devices: this.s.devices || [],
      lastSync: this.lastSync, error: this.lastError,
    };
  }

  // ---------- HTTP ----------
  async request(method, p, body, { auth = true } = {}) {
    const headers = { accept: 'application/json' };
    if (body !== undefined) headers['content-type'] = 'application/json';
    checkServer(this.server());
    if (auth) { const t = this.token(); if (!t) throw new Error('Niet ingelogd'); headers.authorization = 'Bearer ' + t; }
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), TIMEOUT_MS);
    let r;
    try {
      r = await fetch(this.server() + p, { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined, signal: ctl.signal });
    } catch (e) {
      throw new Error(e && e.name === 'AbortError' ? 'De server reageert niet' : 'Geen verbinding met ' + this.server());
    } finally { clearTimeout(timer); }
    if (r.status === 304) return null;
    let data = null;
    try { data = await r.json(); } catch (_) { /* empty body */ }
    if (r.status === 401 && auth) { this.setToken(null); this.save(); this.emit('signedOut'); }
    if (!r.ok) throw Object.assign(new Error((data && data.error) || `Serverfout ${r.status}`), { status: r.status });
    return data;
  }

  // ---------- account ----------
  /** server + API key (made on the website). deviceId: this workplace's FocusTrack id, so registrations and colours line up. */
  async connect({ server, key, deviceId }) {
    let url = String(server || DEFAULT_SERVER).trim().replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(url)) url = 'https://' + url;
    checkServer(url);
    this.s.server = url;
    const id = deviceId || this.s.deviceId || crypto.randomBytes(6).toString('hex');
    const name = String(os.hostname() || 'pc').slice(0, 40);
    const r = await this.request('POST', '/api/auth/key', { key: String(key || '').trim(), device: { id, name, platform: process.platform, version: this.version } }, { auth: false });
    if (!r || !r.token) throw new Error('Verbinden mislukt');
    Object.assign(this.s, { email: r.user.email, username: r.user.username || '', name: r.user.name, deviceId: id, deviceName: (r.device && r.device.name) || name, rev: 0, ftSince: 0, configHash: null });
    this.setToken(r.token);
    this.lastError = null;
    this.save();
    await this.refreshDevices().catch(() => {});
    return this.status();
  }

  async logout() {
    try { if (this.active()) await this.request('POST', '/api/auth/logout', {}); } catch (_) { /* signed out locally anyway */ }
    this.setToken(null);
    this.s.rev = 0; this.s.ftSince = 0; this.s.configHash = null;
    this.save();
    this.emit('signedOut');
    return this.status();
  }

  async refreshDevices() {
    const r = await this.request('GET', '/api/me');
    this.s.devices = (r && r.devices) || [];
    this.save();
    this.emit('devices', this.s.devices);
    return this.s.devices;
  }

  async setDevice(id, patch) {
    await this.request('PATCH', '/api/devices/' + encodeURIComponent(id), patch);
    return this.refreshDevices();
  }

  // ---------- configuration ----------
  /** What the server holds, without taking it over (used right after logging in). */
  async peekConfig() { return this.request('GET', '/api/config'); }

  /** Sends the configuration when its shared part changed since the last push or pull. */
  async pushConfig(cfg, { force = false } = {}) {
    if (!this.active() || !cfg || cfg._error) return false;
    const shared = sharedPart(cfg);
    const h = hashOf(shared);
    if (!force && h === this.s.configHash) { if (this.s.dirty) { this.s.dirty = false; this.save(); } return false; }
    // an empty configuration never replaces a filled one by accident (a deleted or damaged local file)
    if (!force && !(shared.services || []).length && (this.s.serverServices || 0) > 0) { this.s.dirty = false; this.save(); throw new Error('Lege configuratie niet verstuurd: de server houdt de diensten'); }
    const n = this.changes;
    const r = await this.request('PUT', '/api/config', { data: shared });
    // a save made while this was on its way stays marked as unsent (its own push follows)
    Object.assign(this.s, { rev: r.rev, configHash: h, serverServices: (shared.services || []).length, dirty: this.changes === n ? false : !!this.s.dirty });
    this.save();
    this.lastSync = Date.now();
    return true;
  }
  /** A save on this PC: remembered as not-yet-sent (survives a restart without connection), then sent shortly after. */
  queuePush(cfg) {
    if (!this.active() || !cfg || cfg._error) return;
    if (hashOf(sharedPart(cfg)) === this.s.configHash) return;   // only this screen's own settings changed
    this.changes++;
    if (!this.s.dirty) { this.s.dirty = true; this.save(); }
    clearTimeout(this.pushTimer);
    this.pushTimer = setTimeout(() => this.pushConfig(cfg).then(() => { this.lastError = null; }).catch((e) => { this.lastError = e.message; }), 1500);
  }

  /**
   * The server's configuration when this PC should take it over, merged with this screen's own settings; else null.
   * The server leads: whenever the local file differs from what the server last gave (deleted, damaged, edited
   * by hand) and this PC has no unsent change, the server's version comes back. An unsent change is sent first.
   */
  async pullConfig(local, { force = false } = {}) {
    if (!this.active()) return null;
    if (this.s.dirty && !force && local && !local._error) { await this.pushConfig(local); return null; }
    const n = this.changes;
    const localDiffers = !local || local._error || hashOf(sharedPart(local)) !== this.s.configHash;
    const full = force || localDiffers;
    const r = await this.request('GET', '/api/config' + (full ? '' : '?since=' + (this.s.rev || 0)));
    this.lastSync = Date.now();
    if (!r || !r.data) return null;
    if (!full && r.rev === this.s.rev) return null;
    const mine = r.device && r.device === this.s.deviceId;
    const next = sharedPart(r.data);
    Object.assign(this.s, { rev: r.rev, configHash: hashOf(next), serverServices: (next.services || []).length, dirty: this.changes === n ? false : !!this.s.dirty });
    this.save();
    if (mine && !full) return null;       // our own save, and the local file still holds it
    next.settings = next.settings || {};
    const own = (local && local.settings) || {};
    for (const k of LOCAL_KEYS) if (own[k] !== undefined) next.settings[k] = own[k];
    return next;
  }

  // ---------- FocusTrack ----------
  async putBlob(kind, key, hash, data) { return this.request('PUT', '/api/ft/blob', { kind, key, hash, data }); }

  /** All registrations other workplaces published since the last call. handle(item) runs per item, in order. */
  async pullFocusTrack(handle) {
    let since = this.s.ftSince || 0, n = 0;
    for (let page = 0; page < 200; page++) {
      const r = await this.request('GET', '/api/ft/changes?since=' + since);
      for (const it of r.items || []) { handle(it); n++; }
      since = r.next || since;
      this.s.ftSince = since; this.save();
      if (!r.more) break;
    }
    return n;
  }
  resetFocusTrack() { this.s.ftSince = 0; this.save(); }
}

module.exports = { Cloud, DEFAULT_SERVER, sharedPart, checkServer };
