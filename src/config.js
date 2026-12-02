'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { app } = require('electron');
const EventEmitter = require('events');
const repair = require('./config-repair');

// A small pointer file stored in Electron's userData folder. It only remembers
// WHERE the real configuration file lives, so the location itself is adjustable.
const POINTER_FILE = 'config-location.json';
const DEFAULT_DIRNAME = 'AIO Dashboard';
const CONFIG_FILENAME = 'services.json';

// OneDrive and virus scanners briefly lock the target while they read it: renameSync then fails with EPERM/EBUSY.
// Retry a few times with a short (blocking, this is a sync API) pause; as a last resort write the file in place.
function replaceFile(tmp, target, raw) {
  for (let i = 0; i < 5; i++) {
    try { fs.renameSync(tmp, target); return; } catch (e) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e.code)) throw e;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 50 * (i + 1));
    }
  }
  fs.writeFileSync(target, raw, 'utf8');
  try { fs.unlinkSync(tmp); } catch (_) { /* left for the next save */ }
}

function emptyConfig() {
  return { version: 1, settings: { activeServiceId: null }, services: [] };
}

class ConfigManager extends EventEmitter {
  constructor() {
    super();
    this.userDataDir = app.getPath('userData');
    this.pointerPath = path.join(this.userDataDir, POINTER_FILE);
    // No pointer yet = this PC has never chosen where its configuration lives: AIO asks before anything is used.
    this.firstRun = !fs.existsSync(this.pointerPath) || process.env.AIO_FIRST_RUN === '1';   // env: for testing the first-start screen
    this.configPath = this.resolveConfigPath();
    this.lastHash = null;
    this.corrupt = false;
    this.watcher = null;
    this._debounce = null;
    this.unreachable = null;
    try { this.ensureConfigFile(); } catch (e) {
      // The saved folder is gone (unplugged drive, offline share): start on the default file so the app still opens,
      // but keep the pointer as it is so the real location is used again once it is back.
      this.unreachable = { path: this.configPath, error: String(e && e.message ? e.message : e) };
      this.configPath = this.defaultConfigPath();
      fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
      if (!fs.existsSync(this.configPath)) this.writeInternal(emptyConfig());
    }
    this.startWatching();
  }

  defaultConfigPath() {
    // Uses the OS "Documents" folder. On this machine that may be redirected
    // into OneDrive, which is fine and even handy for syncing.
    return path.join(app.getPath('documents'), DEFAULT_DIRNAME, CONFIG_FILENAME);
  }

  resolveConfigPath() {
    try {
      if (fs.existsSync(this.pointerPath)) {
        const p = JSON.parse(fs.readFileSync(this.pointerPath, 'utf8'));
        if (p && typeof p.configPath === 'string' && p.configPath.trim()) {
          return p.configPath;
        }
      }
    } catch (_) { /* fall through to default */ }
    return this.defaultConfigPath();
  }

  savePointer() {
    fs.mkdirSync(this.userDataDir, { recursive: true });
    fs.writeFileSync(
      this.pointerPath,
      JSON.stringify({ configPath: this.configPath }, null, 2),
      'utf8'
    );
  }

  ensureConfigFile() {
    fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
    if (!fs.existsSync(this.configPath)) {
      this.writeInternal(emptyConfig());
    }
    this.savePointer();
  }

  hash(str) {
    return crypto.createHash('sha1').update(str).digest('hex');
  }

  normalize(data) {
    if (!data || typeof data !== 'object') data = {};
    if (!Array.isArray(data.services)) data.services = [];
    if (!data.settings || typeof data.settings !== 'object') data.settings = {};
    if (typeof data.version !== 'number') data.version = 1;
    return data;
  }

  read() {
    try {
      const raw = fs.readFileSync(this.configPath, 'utf8').replace(/^﻿/, '');
      this.lastHash = this.hash(raw);
      const data = this.normalize(JSON.parse(raw));
      this.corrupt = false;
      return data;
    } catch (e) {
      // Unreadable file: hand the UI an empty config but REFUSE to overwrite the
      // real file on autosave (see write()), so a typo never wipes the user's data.
      this.corrupt = true;
      const cfg = emptyConfig();
      cfg._error = String(e && e.message ? e.message : e);
      return cfg;
    }
  }

  // Writes without recording that "we" made the change is intentional: we DO
  // record the hash so the file watcher can tell our own saves apart from
  // external edits and avoid a feedback loop.
  writeInternal(data) {
    const clean = Object.assign({}, this.normalize(data));
    delete clean._error;
    const raw = JSON.stringify(clean, null, 2);
    this.lastHash = this.hash(raw);
    fs.mkdirSync(path.dirname(this.configPath), { recursive: true });
    // Keep one rolling backup, then write atomically (temp file + rename) so a
    // crash or sync conflict mid-write cannot leave a half-written file.
    try {
      if (fs.existsSync(this.configPath)) fs.copyFileSync(this.configPath, this.configPath + '.bak');
    } catch (_) { /* backup is best-effort */ }
    const tmp = this.configPath + '.tmp';
    fs.writeFileSync(tmp, raw, 'utf8');
    replaceFile(tmp, this.configPath, raw);
  }

  // force=true is used by explicit user actions (import / restore) and archives
  // the unreadable file first; plain autosaves are blocked while the file is corrupt.
  write(data, force) {
    if (this.corrupt) {
      if (!force) return Object.assign(this.normalize(data), { _blocked: true });
      try {
        const stamp = new Date().toISOString().replace(/[:.]/g, '-');
        fs.copyFileSync(this.configPath, this.configPath.replace(/\.json$/i, '') + '.corrupt-' + stamp + '.json');
      } catch (_) { /* nothing to archive */ }
      this.corrupt = false;
    }
    this.writeInternal(data);
    return this.normalize(data);
  }

  startWatching() {
    this.stopWatching();
    const dir = path.dirname(this.configPath);
    const base = path.basename(this.configPath);
    try {
      // Watch the directory (not the file) so that editors which save by
      // replacing the file atomically are still detected.
      this.watcher = fs.watch(dir, { persistent: true }, (_evt, filename) => {
        if (!filename || path.basename(filename) === base) {
          this.onMaybeChange();
        }
      });
    } catch (_) { /* watching is best-effort */ }
  }

  stopWatching() {
    if (this.watcher) {
      try { this.watcher.close(); } catch (_) {}
      this.watcher = null;
    }
  }

  onMaybeChange() {
    clearTimeout(this._debounce);
    this._debounce = setTimeout(() => {
      try {
        if (!fs.existsSync(this.configPath)) return;
        // without the BOM, exactly like read(): otherwise a BOM file looks like an external change on every event
        const raw = fs.readFileSync(this.configPath, 'utf8').replace(/^﻿/, '');
        const h = this.hash(raw);
        if (h === this.lastHash) return; // our own save, or no real change
        this.lastHash = h;
        let data;
        try {
          data = this.normalize(JSON.parse(raw));
        } catch (e) {
          this.corrupt = true;
          this.emit('parse-error', String(e && e.message ? e.message : e));
          return;
        }
        this.corrupt = false;
        this.emit('change', data);
      } catch (_) { /* transient read error during save; ignore */ }
    }, 250);
  }

  // Accepts either a folder (default filename is appended) or an explicit
  // .json path. The current configuration is migrated to the new location.
  setConfigPath(target, opts = {}) {
    if (!target || typeof target !== 'string') return this.read();
    let dest = target;
    if (!dest.toLowerCase().endsWith('.json')) {
      dest = path.join(dest, CONFIG_FILENAME);
    }
    const current = this.read();
    this.stopWatching();
    this.configPath = dest;
    this.unreachable = null;
    fs.mkdirSync(path.dirname(dest), { recursive: true });
    if (!fs.existsSync(dest)) {
      this.writeInternal(opts.fresh ? emptyConfig() : current); // a new folder: start empty, or take the current services along
    }
    this.savePointer();
    this.startWatching();
    return this.read();
  }

  getConfigPath() {
    return this.configPath;
  }

  /** What is in a folder (or .json): is there an AIO configuration, and how many services. Reads only. */
  inspect(target) {
    let file = String(target || '');
    if (!file.toLowerCase().endsWith('.json')) file = path.join(file, CONFIG_FILENAME);
    const out = { path: file, exists: fs.existsSync(file), services: 0, workspaces: 0, valid: false };
    if (!out.exists) return out;
    try {
      const d = JSON.parse(fs.readFileSync(file, 'utf8'));
      out.valid = !!(d && Array.isArray(d.services));
      out.services = out.valid ? d.services.length : 0;
      out.workspaces = d && Array.isArray(d.workspaces) ? d.workspaces.length : 0;
    } catch (_) { /* unreadable: not valid */ }
    return out;
  }

  /** Is the current file healthy? If not: what is wrong and what a repair would give (nothing is written here). */
  health() {
    // started on the default file because the chosen folder could not be reached: nothing to repair, but the user must know
    if (this.unreachable) return { ok: false, damaged: false, unreachable: this.unreachable.path, issues: ['unreachable'], proposal: null };
    let raw = '';
    try { raw = fs.readFileSync(this.configPath, 'utf8').replace(/^\uFEFF/, ''); } catch (_) { return { ok: true, missing: true }; }
    let parsed = null;
    try { parsed = JSON.parse(raw); } catch (_) { /* damaged */ }
    if (parsed) {
      const issues = repair.checkHealth(parsed);
      if (!issues.length) return { ok: true };
      const r = repair.repairStructure(parsed);
      return { ok: false, damaged: false, issues, proposal: { how: 'structure', services: r.data.services.length, workspaces: r.data.workspaces.length } };
    }
    const options = [];
    const salvaged = repair.salvage(raw);
    if (salvaged) { const r = repair.repairStructure(salvaged.data); options.push({ how: salvaged.how, services: r.data.services.length, workspaces: r.data.workspaces.length }); }
    try {
      const st = fs.statSync(this.configPath + '.bak');
      const b = JSON.parse(fs.readFileSync(this.configPath + '.bak', 'utf8').replace(/^\uFEFF/, ''));
      const r = repair.repairStructure(b);
      options.push({ how: 'backup', services: r.data.services.length, workspaces: r.data.workspaces.length, when: st.mtimeMs });
    } catch (_) { /* no usable backup */ }
    options.sort((a, b) => b.services - a.services || (a.how === 'backup' ? -1 : 1));
    return { ok: false, damaged: true, issues: ['unreadable'], proposal: options[0] || null };
  }

  /** Carries out the proposal from health(): the original is kept next to it as services.corrupt-<time>.json. */
  repairNow() {
    const h = this.health();
    if (h.ok || !h.proposal) return this.read();
    let data;
    if (h.proposal.how === 'backup') data = JSON.parse(fs.readFileSync(this.configPath + '.bak', 'utf8').replace(/^\uFEFF/, ''));
    else if (h.proposal.how === 'structure') data = JSON.parse(fs.readFileSync(this.configPath, 'utf8').replace(/^\uFEFF/, ''));
    else data = repair.salvage(fs.readFileSync(this.configPath, 'utf8')).data;
    const fixed = repair.repairStructure(data).data;
    try {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      fs.copyFileSync(this.configPath, this.configPath.replace(/\.json$/i, '') + '.corrupt-' + stamp + '.json');
    } catch (_) { /* nothing to keep */ }
    this.corrupt = false;
    this.writeInternal(fixed);
    return this.read();
  }

  /** Start over in the current folder; the existing file is kept as services.oud-<time>.json. */
  startFresh() {
    try {
      if (fs.existsSync(this.configPath)) {
        const stamp = new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-');
        fs.renameSync(this.configPath, this.configPath.replace(/\.json$/i, '') + '.oud-' + stamp + '.json');
      }
    } catch (_) { /* could not move it: it is overwritten below only if it is gone */ }
    this.corrupt = false;
    if (!fs.existsSync(this.configPath)) this.writeInternal(emptyConfig());
    this.savePointer();
    return this.read();
  }

  isDefaultLocation() {
    return path.normalize(this.configPath) === path.normalize(this.defaultConfigPath());
  }
}

module.exports = ConfigManager;
