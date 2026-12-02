'use strict';

// FocusTrack 4 inside AIO Dashboard: database, registration, the screens (served in-process through the
// focustrack:// protocol to the FocusTrack panel only) and the calls those screens make. No service, no port
// (except the optional browser-extension listener).

const fs = require('fs');
const path = require('path');
const { app, dialog, powerMonitor, session, shell } = require('electron');

const db = require('./db');
const api = require('./api');
const { seedKlanten } = require('./seed');
const { createClaudeWerk, isClaudeVenster, onderwerpUitTitel } = require('./claude-werk');
const { Capture } = require('./capture');
const windowWatcher = require('./window');
const exporter = require('./export');
const importer = require('./import');
const webhook = require('./webhook');
const sync = require('./sync');
const { createGripp } = require('../gripp');
const { createPresence } = require('./presence');

const PARTITION = 'persist:focustrack';
const UI_DIR = path.join(__dirname, 'ui');
const EXT_DIR = path.join(UI_DIR, 'extensie');
// the name a tab report carries for the program in front; Brave, Arc and Vivaldi present themselves as Chrome
const browserOf = (exe) => (/edge/i.test(exe) ? 'edge' : /^opera/i.test(exe) ? 'opera' : 'chromium');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.otf': 'font/otf', '.png': 'image/png', '.svg': 'image/svg+xml', '.json': 'application/json', '.ico': 'image/x-icon' };

class Engine {
  constructor() {
    this.running = false;
    this.capture = null;
    this.feed = null;
    this.tab = null;
    this.server = null;
    this.exportTimer = null;
    this.protocolSession = null;
    this.syncDir = null;
    this.syncTimer = null;
    this.syncInfo = { last: null, devices: [], errors: [], published: 0 };
    this.cloud = null;
    this.tabs = new Map();       // browser -> its last reported tab
    this.lastTab = null;
    this.syncing = false;
  }

  dataDir() { return path.join(app.getPath('userData'), 'focustrack'); }
  exportDir() { return path.join(this.dataDir(), 'export'); }

  start() {
    if (this.running) return;
    db.open(path.join(this.dataDir(), 'tijd.db'));
    seedKlanten();
    api.state.model = null;
    api.state.version_label = app.getVersion();
    api.state.importer = (a) => this.importOld(a);
    api.state.extensionSetter = (on) => this.setExtension(on);
    api.state.extensie = { status: () => this.extensionStatus(), map: () => this.extensionFolder() };
    this.prepareExtension(false);
    try { const { safeStorage } = require('electron'); api.state.gripp = createGripp({ dir: app.getPath('userData'), safe: safeStorage }); } catch (_) { api.state.gripp = null; }
    try { this.claudeWerk = createClaudeWerk({ dir: this.dataDir(), overslaan: [path.join(app.getPath('userData'), 'claude-chat')] }); this.claudeWerk.start(); } catch (_) { this.claudeWerk = null; }
    this.capture = new Capture({
      now: () => Date.now(),
      getWindow: windowWatcher.getActiveWindow,
      getIdleSeconds: () => { try { return powerMonitor.getSystemIdleTime(); } catch (_) { return 0; } },
      aioFeed: () => this.feed,
      onReturn: (r) => { try { if (this.onReturn) this.onReturn(r); } catch (_) {} },
      aanwezig: (apps, idle) => { this.presence = this.presence || createPresence({ activeApp: () => { try { return windowWatcher.getActiveWindow(); } catch (_) { return null; } } }); return this.presence.aanwezig(apps, idle); },
      tab: (exe) => this.tabs.get(browserOf(exe)) || null,
      claude: (win) => {
        if (!this.claudeWerk || !isClaudeVenster(win)) return null;
        const h = this.claudeWerk.huidig();
        if (!h) return null;
        const onderwerp = h.onderwerp || onderwerpUitTitel(win.title) || h.eerste || '';
        return { klant: h.klant, title: 'Claude Code' + (onderwerp && !/^claude( code)?$/i.test(onderwerp) ? ' · ' + onderwerp : '') };
      },
      // in development the app runs as electron.exe
      isOwnApp: (w) => /^aio dashboard(\.exe)?$/i.test(w.app || '') || (!app.isPackaged && /^electron\.exe$/i.test(w.app || '') && /AIO Dashboard|Developer Tools/i.test(w.title || '')),
    });
    api.state.capture = this.capture;
    powerMonitor.on('lock-screen', this.onLock = () => this.capture && this.capture.setLocked(true));
    powerMonitor.on('unlock-screen', this.onUnlock = () => this.capture && this.capture.setLocked(false));
    this.capture.start();
    this.registerProtocol();
    this.exportTimer = setInterval(() => this.writeExport(false), 60000);
    setTimeout(() => this.writeExport(true), 5000);
    this.running = true;
    this.setExtension(!!db.getSettings().extensie);
    api.state.syncer = { status: () => this.syncStatus(), now: async () => { await this.syncRound(); return this.syncStatus(); }, wipe: () => this.syncWipe() };
    this.updateWerkplekken();
    this.startSync();
  }

  // ---- sync between PCs: through the AIO Cloud account when logged in, otherwise through a folder next to
  // services.json (e.g. in OneDrive); see sync.js ----
  setSyncDir(dir) {
    if (dir === this.syncDir) return;
    this.syncDir = dir;
    if (this.running) this.startSync();
  }
  /** cloud: the Cloud from src/cloud.js (or null). Called again after logging in or out. */
  setCloud(cloud) {
    this.cloud = cloud;
    if (!this.running) return;
    this.updateWerkplekken();
    this.startSync();
  }
  cloudOn() { return !!(this.cloud && this.cloud.active()); }
  /** Logged in to (another) account or out: everything is sent again, and the account's registrations are fetched from the start. */
  cloudReset() { try { sync.resetCloud(); } catch (_) { /* database closed */ } }
  updateWerkplekken() {
    const on = this.cloudOn();
    const list = on ? this.cloud.status().devices : [];
    const sig = on ? JSON.stringify([this.cloud.deviceId(), list.map((d) => [d.id, d.name, d.color])]) : '';
    api.state.werkplekken = on ? { mine: this.cloud.deviceId(), list, setColor: async (id, color) => { await this.cloud.setDevice(id, { color }); this.updateWerkplekken(); } } : null;
    if (sig !== this.werkplekSig) { this.werkplekSig = sig; api.state.version++; }   // names/colours are added when a day is drawn
  }
  startSync() {
    this.stopSync();
    if (!this.syncDir && !this.cloudOn()) return;
    this.syncTimer = setInterval(() => this.syncRound(), 60000);
    setTimeout(() => { if (this.running) this.syncRound(); }, 4000);
  }
  stopSync() { if (this.syncTimer) clearInterval(this.syncTimer); this.syncTimer = null; }
  async syncRound() {
    if (!this.running || this.syncing) return;
    this.syncing = true;
    try {
      if (this.cloudOn()) await this.cloudRound(); else this.folderRound();
    } catch (e) { this.syncInfo = { ...this.syncInfo, errors: [String(e && e.message ? e.message : e)] }; }
    finally { this.syncing = false; }
  }
  folderRound() {
    if (!this.running || !this.syncDir) return;
    const i = sync.ingest(this.syncDir);
    if (i.changed) { api.state.model = null; api.state.version++; }
    const published = sync.publish(this.syncDir);
    this.syncInfo = { last: Date.now(), devices: i.devices, errors: i.errors, published, changed: i.changed };
  }
  async cloudRound() {
    const errors = [];
    let changed = 0;
    try { await this.cloud.refreshDevices(); this.updateWerkplekken(); } catch (_) { /* the list from last time is fine */ }
    await this.cloud.pullFocusTrack((it) => {
      if (!this.running) throw new Error('FocusTrack is gestopt');
      try { changed += sync.ingestCloudItem(it); } catch (e) { errors.push(`${it.kind} ${it.key || ''}: ${e.message}`); }
    });
    if (changed) { api.state.model = null; api.state.version++; }
    const published = this.running ? await sync.publishCloud(this.cloud) : 0;
    const mine = this.cloud.deviceId();
    const devices = this.cloud.status().devices.filter((d) => d.id !== mine).map((d) => ({ id: d.id, name: d.name, last: d.last_seen ? new Date(d.last_seen).toISOString() : null }));
    this.syncInfo = { last: Date.now(), devices, errors, published, changed };
  }
  syncStatus() {
    const me = this.running ? sync.device() : null;
    if (this.cloudOn()) { const c = this.cloud.status(); return { aan: true, cloud: true, account: c.email, server: c.server, ditApparaat: c.deviceName, ...this.syncInfo }; }
    return { aan: !!this.syncDir, map: this.syncDir, ditApparaat: me && me.name, ...this.syncInfo };
  }
  syncWipe() {
    try {
      if (this.cloudOn()) { this.cloud.request('DELETE', '/api/ft/device').catch(() => {}); sync.resetCloud(); return; }
      if (this.syncDir) { const me = sync.device(); fs.rmSync(path.join(this.syncDir, `${me.name}-${me.id}`), { recursive: true, force: true }); db.run('DELETE FROM sync_pub'); }
    } catch (_) { /* best effort */ }
  }

  backup() { if (!this.running) return null; return sync.backup(); }
  restore(obj) {
    if (!this.running) throw new Error('FocusTrack staat uit');
    const r = sync.restore(obj);
    api.state.model = null; api.state.version++;
    this.syncRound().catch(() => {});
    return r;
  }

  stop() {
    if (!this.running) return;
    try { if (!this.cloudOn()) this.folderRound(); } catch (_) { /* last publish is best effort; the cloud gets it at the next start */ }
    this.running = false;
    this.stopSync();
    try { if (windowWatcher.stop) windowWatcher.stop(); } catch (_) { /* nothing running */ }
    clearInterval(this.exportTimer);
    this.setExtension(false);
    if (this.capture) this.capture.stop();
    if (this.claudeWerk) { this.claudeWerk.stop(); this.claudeWerk = null; }
    try { powerMonitor.removeListener('lock-screen', this.onLock); powerMonitor.removeListener('unlock-screen', this.onUnlock); } catch (_) { /* ignore */ }
    api.state.capture = null;
    db.close();
  }

  setExtension(on) {
    if (on && !this.server) this.server = webhook.start((t) => { this.tabs.set(t.browser || 'chromium', t); this.lastTab = t; });
    else if (!on && this.server) { try { this.server.close(); } catch (_) { /* ignore */ } this.server = null; this.tabs.clear(); this.lastTab = null; }
  }

  extensionStatus() {
    const s = this.server;
    return { aan: !!s, fout: (s && s.bindError) || null, laatst: this.lastTab ? this.lastTab.ts : null, browser: this.lastTab ? this.lastTab.browser : '', versie: this.lastTab ? this.lastTab.versie : '' };
  }

  // Chrome keeps loading an unpacked extension from the folder it was chosen from, so it gets a folder that stays
  // put when AIO is updated. Refreshed at every start, once it is there.
  prepareExtension(create) {
    const dir = path.join(this.dataDir(), 'extensie');
    try {
      if (!create && !fs.existsSync(dir)) return null;
      fs.mkdirSync(dir, { recursive: true });
      for (const f of fs.readdirSync(EXT_DIR)) {
        const data = fs.readFileSync(path.join(EXT_DIR, f)); const to = path.join(dir, f);
        if (!fs.existsSync(to) || !fs.readFileSync(to).equals(data)) fs.writeFileSync(to, data);
      }
      return dir;
    } catch (e) { if (create) throw new Error('De map voor de extensie kon niet worden klaargezet: ' + e.message); return null; }
  }
  async extensionFolder() {
    const dir = this.prepareExtension(true);
    const err = await shell.openPath(dir);
    if (err) throw new Error('De map kon niet worden geopend: ' + err);
    return { map: dir };
  }

  // What AIO reports: the service/page/host in front, and the klant fixed on that service (if any).
  report(data) {
    if (!this.running || !data || !data.service) return false;
    this.feed = { service: String(data.service).slice(0, 120), title: String(data.title || '').slice(0, 200), host: String(data.host || ''), customer: String(data.customer || '').trim(), ts: Date.now() };
    if (this.feed.customer && !api.model().klantByName(this.feed.customer)) {
      try { api.calls.klantMaken({ naam: this.feed.customer }); } catch (_) { /* a bad name is just ignored */ }
    }
    return true;
  }

  // Only the FocusTrack panel (its own session) may call the engine.
  allowed(sender) {
    try { return !!this.protocolSession && sender.session === this.protocolSession; } catch (_) { return false; }
  }

  call(name, args) {
    if (!this.running) throw new Error('FocusTrack staat uit (Instellingen › Gedrag › FocusTrack)');
    return api.call(name, args);
  }

  async importOld({ kies } = {}) {
    try {
      let file = kies ? null : importer.candidates()[0];
      if (!file) {
        const res = await dialog.showOpenDialog({ title: 'Oude FocusTrack-database kiezen', filters: [{ name: 'FocusTrack', extensions: ['db'] }], properties: ['openFile'] });
        if (res.canceled || !res.filePaths.length) return { ok: false, canceled: true };
        file = res.filePaths[0];
      }
      const r = importer.importFrom(file);
      api.state.model = null; api.state.version++;
      this.writeExport(true);
      return { ok: true, ...r };
    } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; }
  }

  writeExport(backfill) { try { exporter.exportAll(this.exportDir(), { backfill }); } catch (_) { /* best effort */ } }

  registerProtocol() {
    if (this.protocolSession) return;
    this.protocolSession = session.fromPartition(PARTITION);
    this.protocolSession.protocol.handle('focustrack', async (req) => {
      const url = new URL(req.url);
      if (url.hostname !== 'app') return new Response('', { status: 404 });
      let rel = decodeURIComponent(url.pathname);
      if (rel === '/' || rel === '') rel = '/index.html';
      const file = path.normalize(path.join(UI_DIR, rel));
      if (!file.startsWith(UI_DIR + path.sep) || !fs.existsSync(file) || fs.statSync(file).isDirectory()) return new Response('', { status: 404 });
      return new Response(fs.readFileSync(file), { headers: { 'content-type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' } });
    });
  }

  status() {
    return { running: this.running, extension: !!(this.server && this.server.listening), extensionError: this.server && this.server.bindError || null, dir: this.dataDir() };
  }
}

module.exports = { Engine, PARTITION };
