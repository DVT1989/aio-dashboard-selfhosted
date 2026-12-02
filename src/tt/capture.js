'use strict';

// Registration: once a second, note the foreground context. Consecutive equal contexts become one
// span (append-only). Being away is a separate layer (afk) that is subtracted later, never a gap in spans.

const db = require('./db');
const werktijd = require('./werktijd');
const F = require('./features');

const AIO_EXE = /^aio dashboard\.exe$/i;
const BROWSER = /^((chrome|msedge|firefox|brave|opera|vivaldi|arc)\.exe|google chrome|microsoft edge|brave browser|opera|vivaldi|arc)$/i;
const FEED_FRESH_MS = 15000;     // AIO reports every ~5 s
const TAB_FRESH_MS = 45000;      // browser extension reports every 30 s while its window is in front
const SLEEP_GAP_MS = 30000;      // a gap this long between ticks means the PC slept or hung

class Capture {
  // src: { now():ms, getWindow():{app,title}, getIdleSeconds():number, aioFeed():{service,title,host,customer,ts}|null, tab():{url,title,ts}|null, isOwnApp?(win):boolean }
  constructor(src) {
    this.src = src;
    this.timer = null;
    this.locked = false;
    this.open = null;          // { id, key }
    this.afkId = null;
    this.lastTick = 0;
    this.settings = null;
    this.settingsAt = 0;
    this.current = null;       // last context, for the status line
  }

  refreshSettings(now) {
    if (this.settings && now - this.settingsAt < 5000) return;
    this.settings = db.getSettings();
    this.settingsAt = now;
    this.hide = (this.settings.verberg || []).map((w) => String(w).trim().toLowerCase()).filter(Boolean);
  }

  mask(title) {
    const t = String(title || '');
    const low = t.toLowerCase();
    return this.hide.some((w) => low.includes(w)) ? '«verborgen»' : t;
  }

  context(win, now) {
    // Claude Code in front, with a busy conversation: its topic as title and the klant Claude reported
    const cw = this.src.claude ? this.src.claude(win) : null;
    if (cw) return { source: 'claude', exe: win.app, title: this.mask(cw.title), host: '', service: 'Claude Code', hint: cw.klant || '' };
    const own = this.src.isOwnApp ? this.src.isOwnApp(win) : AIO_EXE.test(win.app || '');
    const feed = own && this.src.aioFeed ? this.src.aioFeed() : null;
    if (own && feed && now - feed.ts <= FEED_FRESH_MS) {
      return { source: 'webview', exe: win.app, title: this.mask(feed.title), host: F.cleanHost(feed.host), service: feed.service || '', hint: feed.customer || '' };
    }
    const ctx = { source: 'win', exe: win.app, title: this.mask(own ? 'AIO Dashboard' : win.title), host: '', service: '', hint: '' };
    const tab = BROWSER.test(win.app || '') && this.src.tab ? this.src.tab(win.app) : null;
    if (tab && now - tab.ts <= TAB_FRESH_MS) { try { ctx.host = F.cleanHost(new URL(tab.url).hostname); } catch (_) { /* not a url */ } }
    return ctx;
  }

  closeSpan() { this.open = null; }

  setLocked(v) { this.locked = !!v; }

  tick() {
    const now = this.src.now();
    this.refreshSettings(now);
    if (this.settings.actief === false || !werktijd.binnen(this.settings, now)) { this.closeSpan(); this.afkId = null; this.lastTick = 0; return false; }

    if (this.lastTick && now - this.lastTick > SLEEP_GAP_MS) {      // slept: the gap is away time
      db.run("INSERT INTO afk (start_ms, end_ms, reden) VALUES (?, ?, 'slaapstand')", this.lastTick, now);
      this.closeSpan(); this.afkId = null;
      if (this.src.onReturn) this.src.onReturn({ start: this.lastTick, end: now });
    }
    this.lastTick = now;

    // away layer: idle past the threshold counts from the last input, a locked screen from now
    const idle = this.src.getIdleSeconds();
    const away = this.locked || (idle >= (this.settings.afwezigNaMin || 5) * 60 && !(this.src.aanwezig && this.src.aanwezig(this.settings.aanwezigApps || werktijd.AANWEZIG_STANDAARD, idle)));
    if (away) {
      if (!this.afkId) {
        const start = this.locked ? now : Math.max(0, now - idle * 1000);
        this.afkId = Number(db.run("INSERT INTO afk (start_ms, end_ms, reden) VALUES (?, ?, ?)", start, now, this.locked ? 'vergrendeld' : 'inactief').lastInsertRowid);
      } else db.run('UPDATE afk SET end_ms = ? WHERE id = ?', now, this.afkId);
    } else {
      if (this.afkId && this.src.onReturn && !Number(this.settings.pauzeOpen || 0)) { const r = db.one('SELECT start_ms FROM afk WHERE id = ?', this.afkId); if (r) this.src.onReturn({ start: r.start_ms, end: now }); }
      this.afkId = null;
    }

    const win = this.src.getWindow();
    const ctx = this.context(win, now);
    this.current = ctx;
    const key = F.ctxKey(ctx);
    if (this.open && this.open.key === key) db.run('UPDATE span SET end_ms = ? WHERE id = ?', now, this.open.id);
    else {
      const id = Number(db.run('INSERT INTO span (start_ms, end_ms, source, exe, title, host, service, hint) VALUES (?, ?, ?, ?, ?, ?, ?, ?)',
        now, now + 1000, ctx.source, ctx.exe, ctx.title, ctx.host, ctx.service, ctx.hint).lastInsertRowid);
      this.open = { id, key };
    }
    return true;
  }

  start() {
    if (this.timer) return;
    this.timer = setInterval(() => { try { this.tick(); } catch (e) { this.lastError = String(e && e.message || e); } }, 1000);
  }
  stop() { if (this.timer) clearInterval(this.timer); this.timer = null; this.closeSpan(); }
}

module.exports = { Capture, AIO_EXE, BROWSER };
