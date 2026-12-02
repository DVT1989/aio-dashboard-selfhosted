'use strict';

const { app, BrowserWindow, ipcMain, dialog, shell, protocol, net, nativeTheme, Tray, Menu, MenuItem, nativeImage, session, powerMonitor, webContents, clipboard, safeStorage, Notification } = require('electron');
const path = require('path');
const fs = require('fs');
const ConfigManager = require('./config');
const links = require('./links');
const { IconCache } = require('./icons');
const { Engine } = require('./tt/engine');
const { Cloud } = require('./cloud');
const update = require('./update');
const ttApi = require('./tt/api');
const { createGripp } = require('./gripp');
const { createBridge } = require('./claude-bridge');
const { createCccLink } = require('./ccc-link');
const { createChat, cliCommand } = require('./claude-chat');

let mainWindow = null;
let configManager = null;
let catalog = null;
let tray = null;
let ftEngine = null;
let cloud = null;          // AIO Cloud account (src/cloud.js)
let cloudTimer = null;
let ftOn = false;          // time tracking runs inside this process, so the app must stay alive in the tray
let trayHinted = false;
const trayOptions = { showTray: true, closeToTray: false, minimizeToTray: false };
let spellcheckCfg = { enabled: true, languages: ['nl', 'en-US'] };
let dnd = false;

function applySpellcheck(sess) {
  try {
    sess.setSpellCheckerEnabled(spellcheckCfg.enabled);
    if (spellcheckCfg.enabled && spellcheckCfg.languages.length) {
      try { sess.setSpellCheckerLanguages(spellcheckCfg.languages); }
      catch (_) { try { sess.setSpellCheckerLanguages(['en-US']); } catch (__) {} }
    }
  } catch (_) {}
}

function setupContextMenu(contents) {
  contents.on('context-menu', (_e, params) => {
    const menu = new Menu();
    if (params.misspelledWord) {
      for (const s of (params.dictionarySuggestions || []).slice(0, 5)) {
        menu.append(new MenuItem({ label: s, click: () => contents.replaceMisspelling(s) }));
      }
      menu.append(new MenuItem({ label: 'Toevoegen aan woordenboek', click: () => contents.session.addWordToSpellCheckerDictionary(params.misspelledWord) }));
      menu.append(new MenuItem({ type: 'separator' }));
    }
    if (params.linkURL) {
      menu.append(new MenuItem({ label: 'Link kopiëren', click: () => clipboard.writeText(params.linkURL) }));
      menu.append(new MenuItem({ label: 'Link openen buiten de app', click: () => handleLink(params.linkURL, contents) }));
      menu.append(new MenuItem({ type: 'separator' }));
    }
    const ef = params.editFlags || {};
    menu.append(new MenuItem({ role: 'cut', enabled: params.isEditable && ef.canCut }));
    menu.append(new MenuItem({ role: 'copy', enabled: ef.canCopy }));
    menu.append(new MenuItem({ role: 'paste', enabled: params.isEditable && ef.canPaste }));
    if (ef.canSelectAll) menu.append(new MenuItem({ role: 'selectAll' }));
    menu.append(new MenuItem({ type: 'separator' }));
    menu.append(new MenuItem({ label: 'Herladen', click: () => contents.reload() }));
    try { menu.popup(); } catch (_) {}
  });
}

if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
// Same id as the installer puts on the Start menu and desktop shortcuts (package.json build.appId): Windows then shows
// the running app as "AIO Dashboard" with our icon, not as the exe's own "Electron".
if (process.platform === 'win32') app.setAppUserModelId('app.aio-dashboard.desktop');
const OS_UA = process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10_15_7' : 'Windows NT 10.0; Win64; x64';
const CHROME_UA = `Mozilla/5.0 (${OS_UA}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${process.versions.chrome.split('.')[0]}.0.0.0 Safari/537.36`;
const FIREFOX_UA = `Mozilla/5.0 (${process.platform === 'darwin' ? 'Macintosh; Intel Mac OS X 10.15' : 'Windows NT 10.0; Win64; x64'}; rv:140.0) Gecko/20100101 Firefox/140.0`;
const GOOGLE_LOGIN = /^https:\/\/accounts\.google\.com\//i;
app.userAgentFallback = CHROME_UA;
const VIEWER_EXT = /\.(pdf|png|jpe?g|gif|webp|bmp|svg)$/i;
const viewerDir = () => path.join(app.getPath('temp'), 'aio-viewer');
const viewerExtern = new Set();   // temp copies handed to another app (viewer:external): that app may still have them open
const viewerOpruimen = () => { try { for (const n of fs.readdirSync(viewerDir())) { const f = path.join(viewerDir(), n); if (viewerExtern.has(f)) continue; try { fs.unlinkSync(f); } catch (_) {} } } catch (_) {} };
app.whenReady().then(viewerOpruimen);
app.on('will-quit', viewerOpruimen);   // files opened in another app stay until the next start
app.on('session-created', (ses) => {
  ses.on('will-download', (_e, item) => {
    const name = item.getFilename() || 'bestand';
    // both must match: a viewer extension on an HTML/script download (or the other way round) goes the normal download way
    // the name must be a pdf/image; the type may be that too, or the generic download types many sites send for PDFs
    // (a .hta or .exe dressed up as application/pdf still never reaches the viewer)
    const mime = String(item.getMimeType() || '').toLowerCase();
    if (!VIEWER_EXT.test(name) || !(/^(application\/(x-)?pdf|applications?\/vnd\.pdf|application\/acrobat|text\/pdf|image\/)/.test(mime) || /^(application\/(octet-stream|download|force-download|x-download|binary)|binary\/octet-stream)?$/.test(mime))) return;
    try { fs.mkdirSync(viewerDir(), { recursive: true }); } catch (_) {}
    const file = path.join(viewerDir(), Date.now() + '-' + name.replace(/[\\/:*?"<>|]/g, '_'));
    item.setSavePath(file);
    item.once('done', (_ev, state) => { if (state === 'completed') sendToRenderer('viewer:ask', { path: file, name }); });
  });
  // A PDF a service shows as a page or frame (sent inline, or without a name) would open inside the service with no question:
  // make it a download, so it gets the same open-or-save question (file:// in our own viewer never passes here)
  ses.webRequest.onHeadersReceived({ urls: ['http://*/*', 'https://*/*'] }, (d, cb) => {
    if (d.resourceType !== 'mainFrame' && d.resourceType !== 'subFrame') return cb({});
    const kop = (n) => Object.keys(d.responseHeaders || {}).find((k) => k.toLowerCase() === n);
    const ct = kop('content-type'), type = ct ? String(d.responseHeaders[ct][0] || '').toLowerCase() : '';
    if (!/^(application\/(x-)?pdf|application\/acrobat|text\/pdf)(;|$)/.test(type)) return cb({});
    const cd = kop('content-disposition'), oud = cd ? String(d.responseHeaders[cd][0] || '') : '';
    let naam = (oud.match(/filename\*?=[^;]+/i) || [])[0];
    if (!naam) {
      let base = 'document';
      try { base = decodeURIComponent(new URL(d.url).pathname.split('/').pop() || '') || base; } catch (_) {}
      base = base.replace(/[\\/:*?"<>|]/g, '_');
      naam = `filename="${/\.pdf$/i.test(base) ? base : base + '.pdf'}"`;
    }
    const h = { ...d.responseHeaders };
    if (cd) delete h[cd];
    h['Content-Disposition'] = [`attachment; ${naam}`];
    cb({ responseHeaders: h });
  });
  ses.setUserAgent(CHROME_UA);
  ses.webRequest.onBeforeSendHeaders({ urls: ['https://accounts.google.com/*'] }, (d, cb) => {
    const h = { ...d.requestHeaders, 'User-Agent': FIREFOX_UA };
    for (const k of Object.keys(h)) if (/^sec-ch-ua/i.test(k)) delete h[k];
    cb({ requestHeaders: h });
  });
});
app.on('web-contents-created', (_e, wc) => {
  wc.on('did-start-navigation', (e) => { if (e.isMainFrame) { const ua = GOOGLE_LOGIN.test(e.url) ? FIREFOX_UA : CHROME_UA; if (wc.getUserAgent() !== ua) wc.setUserAgent(ua); } });
});
app.on('second-instance', (_e, argv) => {
  showWindow();
  const url = (argv || []).find((a) => /^https?:\/\//i.test(a));
  if (url) handleLink(url, null);
});

const isDev = !app.isPackaged;
const ICONS_DIR = path.join(__dirname, 'assets', 'service-icons');
const APP_ICON = path.join(__dirname, 'assets', 'appicon.png');

function loadCatalog() {
  if (catalog) return catalog;
  try {
    catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'catalog.json'), 'utf8'));
  } catch (_) {
    catalog = [];
  }
  return catalog;
}

const isWebUrl = links.isWebUrl;

// ---- external applications (Chrome-like protocol handling) ----
function protocolRules() {
  try { return (configManager && configManager.read().settings.protocolRules) || {}; } catch (_) { return {}; }
}
function rememberProtocol(scheme, decision) {
  if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('protocol:remember', scheme, decision);
}
// Name of the Windows app registered for a scheme ('' when none is installed).
async function appForProtocol(scheme) {
  try {
    const info = await app.getApplicationInfoForProtocol(scheme + '://');
    return (info && info.name) || '';
  } catch (_) { return ''; }
}

async function openExternalApp(rawUrl) {
  const c = links.classify(rawUrl);
  const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
  const say = (message, detail) => dialog.showMessageBox(parent, { type: 'info', buttons: ['OK'], noLink: true, title: 'AIO Dashboard', message, detail });

  if (c.kind === 'blocked') {
    await say(`Dit type link (${c.scheme}:) wordt om veiligheidsredenen geblokkeerd.`, c.url.slice(0, 300));
    return false;
  }
  if (c.kind === 'internal') {
    await say(`${c.scheme}:// is een interne browserpagina en kan niet vanuit een andere app worden geopend.`, 'Open de pagina rechtstreeks in de browser zelf.');
    return false;
  }
  if (c.kind !== 'external') return false;

  const appName = await appForProtocol(c.scheme);
  if (!appName) {
    await say(`Geen toepassing gevonden voor ${c.scheme}:`, 'Installeer de bijbehorende toepassing en probeer het opnieuw.\n\n' + c.url.slice(0, 300));
    return false;
  }
  const rule = protocolRules()[c.scheme];
  if (rule === 'deny') return false;
  if (rule !== 'allow') {
    const { response, checkboxChecked } = await dialog.showMessageBox(parent, {
      type: 'question',
      buttons: ['Openen', 'Annuleren'],
      defaultId: 0,
      cancelId: 1,
      noLink: true,
      title: 'Externe toepassing openen?',
      message: `Deze pagina wil ${appName} openen.`,
      detail: c.url.length > 300 ? c.url.slice(0, 300) + '…' : c.url,
      checkboxLabel: `Altijd toestaan voor ${c.scheme}:`,
    });
    if (response !== 0) return false;
    if (checkboxChecked) rememberProtocol(c.scheme, 'allow');
  }
  try { await shell.openExternal(c.url); return true; } catch (_) { return false; }
}

// Single entry point for every link the user (or a page) wants to open.
// from = the webContents it came from (null for app-level opens).
async function handleLink(url, from) {
  const c = links.classify(url);
  if (c.kind === 'web') {
    // Prefer a desktop app (Teams, Zoom, Spotify, Slack) when one is installed.
    const dl = links.deepLinkFor(url);
    if (dl && await appForProtocol(dl.scheme)) { if (await openExternalApp(dl.url)) return; }
    shell.openExternal(url).catch(() => {});
    return;
  }
  openExternalApp(url);
}

// host of the linked claude-chat server (set by ccc-link once paired), so a self-hosted address is covered too
let cccHostList = [];
function cccHosts() { return cccHostList; }

const popupInjections = new Map();
async function applyPopupInjection(wc) {
  const inj = popupInjections.get(wc.id);
  if (!inj || wc.isDestroyed()) return;
  try {
    if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
    await wc.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: inj.dark ? 'dark' : 'light' }] });
  } catch (_) {}
  for (const c of inj.css) { try { await wc.insertCSS(c); } catch (_) {} }
  for (const j of inj.js) { try { await wc.executeJavaScript(j); } catch (_) {} }
}
ipcMain.handle('popup:inject', (_e, childId, inj) => {
  const wc = webContents.fromId(Number(childId));
  if (!wc || wc.isDestroyed()) return false;
  const first = !popupInjections.has(wc.id);
  popupInjections.set(wc.id, { css: (inj && inj.css) || [], js: (inj && inj.js) || [], dark: !!(inj && inj.dark) });
  if (first) {
    wc.on('did-finish-load', () => applyPopupInjection(wc));
    wc.on('destroyed', () => popupInjections.delete(wc.id));
  }
  applyPopupInjection(wc);
  return true;
});

function attachWebContentsHandlers(contents) {
  contents.setWindowOpenHandler(({ url, features, disposition }) => {
    const c = links.classify(url);
    if (c.kind === 'web') {
      const dl = links.deepLinkFor(url);
      const route = links.routeWindowOpen({ url, serviceUrl: contents.getURL(), features, disposition, extraCccHosts: cccHosts() });
      if (dl || route === 'browser') { handleLink(url, contents); return { action: 'deny' }; }
      // OAuth / same-site pop-ups stay in-app so they share the service's cookies.
      return { action: 'allow', overrideBrowserWindowOptions: { autoHideMenuBar: true, width: 1000, height: 800 } };
    }
    openExternalApp(url);
    return { action: 'deny' };
  });

  contents.on('did-create-window', (win) => {
    const child = win.webContents;
    const erf = popupInjections.get(contents.id);
    if (erf) { popupInjections.set(child.id, erf); child.on('did-finish-load', () => applyPopupInjection(child)); child.on('destroyed', () => popupInjections.delete(child.id)); applyPopupInjection(child); return; }
    sendToRenderer('popup:created', { parentId: contents.id, childId: child.id });
  });

  contents.on('will-navigate', (event, url) => {
    const c = links.classify(url);
    if (c.kind !== 'web') { event.preventDefault(); openExternalApp(url); return; }
    if (links.cccLeaves(contents.getURL(), url, cccHosts())) { event.preventDefault(); handleLink(url, contents); return; }
    const dl = links.deepLinkFor(url);
    if (dl) { event.preventDefault(); handleLink(url, contents); }
  });
}

// ---- permissions: ask once per site, remember until quit ----
const PROMPTED = new Set(['media', 'geolocation', 'midi', 'midiSysex', 'hid', 'serial', 'usb', 'display-capture', 'clipboard-read']);
const PERM_LABEL = {
  media: 'de camera en/of microfoon', geolocation: 'je locatie', 'display-capture': 'je scherm',
  'clipboard-read': 'het klembord', midi: 'MIDI-apparaten', midiSysex: 'MIDI-apparaten',
  hid: 'HID-apparaten', serial: 'seriële poorten', usb: 'USB-apparaten', fileSystem: 'bestanden op deze pc',
};
// granted without asking: harmless or needed by common services (Teams presence, remote-desktop pages, SSO in iframes);
// anything else a page asks for gets the same question as the camera instead of a silent yes
const ALLOWED = new Set(['fullscreen', 'clipboard-sanitized-write', 'pointerLock', 'keyboardLock', 'storage-access', 'top-level-storage-access', 'speaker-selection', 'window-management', 'idle-detection', 'mediaKeySystem', 'background-sync', 'persistent-storage', 'unknown']);
const permissionMemory = new Map();
function permissionHandler(sess) {
  sess.setPermissionRequestHandler(async (wc, permission, cb, details) => {
    if (permission === 'notifications') return cb(!dnd);
    if (permission === 'openExternal') return cb(false);
    if (ALLOWED.has(permission)) return cb(true);
    let origin = '';
    try { origin = new URL((details && details.requestingUrl) || wc.getURL()).origin; } catch (_) {}
    const key = origin + '|' + permission;
    if (permissionMemory.has(key)) return cb(permissionMemory.get(key));
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const { response, checkboxChecked } = await dialog.showMessageBox(parent, {
      type: 'question', buttons: ['Toestaan', 'Blokkeren'], defaultId: 1, cancelId: 1, noLink: true,
      title: 'Toestemming gevraagd', message: `${origin || 'Een pagina'} wil toegang tot ${PERM_LABEL[permission] || permission}.`,
      checkboxLabel: 'Onthouden tot afsluiten', checkboxChecked: true,
    });
    const allow = response === 0;
    if (checkboxChecked) permissionMemory.set(key, allow);
    cb(allow);
  });
  sess.setPermissionCheckHandler((_wc, p) => (p === 'notifications' ? !dnd : p !== 'openExternal'));
}

const WEBVIEW_PRELOADS = [path.join(__dirname, 'webview-preload.js'), path.join(__dirname, 'tt', 'preload.js')].map((f) => path.resolve(f).toLowerCase());
function webviewPreload(p) {
  if (!p) return null;
  let f = String(p);
  try { if (/^file:/i.test(f)) f = require('url').fileURLToPath(f); } catch (_) { return null; }
  f = path.resolve(f);
  return WEBVIEW_PRELOADS.includes(f.toLowerCase()) ? f : null;
}

app.on('web-contents-created', (_event, contents) => {
  contents.on('will-attach-webview', (_e, prefs, params) => {
    // Only our own two preloads (services, FocusTrack panel) may run inside a webview, and never with Node.
    const pre = webviewPreload(prefs.preload || prefs.preloadURL);
    delete prefs.preloadURL;
    if (pre) prefs.preload = pre; else delete prefs.preload;
    prefs.nodeIntegration = false;
    prefs.nodeIntegrationInSubFrames = false;
    prefs.contextIsolation = true;
    if (/^file:/i.test(params.src || '') && /\.pdf$/i.test(params.src || '')) prefs.plugins = true;
  });
  if (mainWindow && contents === mainWindow.webContents) return;
  const type = contents.getType();
  if (type === 'webview') {
    attachWebContentsHandlers(contents);
    try { permissionHandler(contents.session); } catch (_) {}
    applySpellcheck(contents.session);
    setupContextMenu(contents);
  } else if (type === 'window') {
    attachWebContentsHandlers(contents);
  }
});

// Custom scheme to serve bundled service icons: svcicon://whatsapp
protocol.registerSchemesAsPrivileged([
  { scheme: 'svcicon', privileges: { standard: true, secure: true, supportFetchAPI: true } },
  // FocusTrack UI + API, served in-process to the FocusTrack panel only (no network port).
  { scheme: 'focustrack', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);

function registerIconProtocol() {
  protocol.handle('svcicon', async (request) => {
    try {
      const host = new URL(request.url).hostname;
      const safe = host.replace(/[^a-z0-9._-]/gi, '');
      const file = path.join(ICONS_DIR, safe + '.svg');
      if (safe && fs.existsSync(file)) {
        const buf = await fs.promises.readFile(file);
        return new Response(buf, { headers: { 'content-type': 'image/svg+xml' } });
      }
    } catch (_) {}
    return new Response('', { status: 404 });
  });
}

function showWindow() {
  if (!mainWindow) { createWindow(); return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

// Closing the window hides it to the tray when asked to, and always while FocusTrack is recording.
const keepInTray = () => !!tray && (ftOn || trayOptions.closeToTray);

// FocusTrack syncs through a folder that sits next to services.json, so one location (e.g. in OneDrive) carries everything.
// Without an account, FocusTrack syncs through a folder next to services.json (e.g. in OneDrive); with an account the
// engine uses the server instead (src/cloud.js) and leaves the folder alone.
function syncDirFor() { return path.join(path.dirname(configManager.getConfigPath()), 'focustrack-sync'); }

function updateTray() {
  if (trayOptions.showTray || ftOn) {
    if (!tray) {
      try {
        tray = new Tray(process.platform === 'darwin' ? nativeImage.createFromPath(APP_ICON).resize({ width: 18, height: 18 }) : nativeImage.createFromPath(APP_ICON));
        tray.setToolTip('AIO Dashboard');
        tray.setContextMenu(Menu.buildFromTemplate([
          { label: 'AIO Dashboard openen', click: showWindow },
          { type: 'separator' },
          { label: 'Afsluiten (stopt ook FocusTrack)', click: () => { app.isQuiting = true; app.quit(); } },
        ]));
        tray.on('click', showWindow);
        tray.on('double-click', showWindow);
      } catch (_) {}
    }
  } else if (tray) {
    tray.destroy();
    tray = null;
  }
}

// Window size and position are remembered; the first start (and every start after closing maximized) opens maximized.
const winFile = () => path.join(app.getPath('userData'), 'window.json');
function winLees() {
  try {
    const w = JSON.parse(fs.readFileSync(winFile(), 'utf8'));
    const { screen } = require('electron');
    const zichtbaar = w.bounds && screen.getAllDisplays().some((d) => { const a = d.workArea; return w.bounds.x < a.x + a.width - 80 && w.bounds.x + w.bounds.width > a.x + 80 && w.bounds.y < a.y + a.height - 80 && w.bounds.y + w.bounds.height > a.y; });
    return { bounds: zichtbaar ? w.bounds : null, max: w.max !== false };
  } catch (_) { return { bounds: null, max: true }; }
}
function winBewaar() {
  if (!mainWindow || mainWindow.isDestroyed() || mainWindow.isMinimized() || mainWindow.isFullScreen()) return;
  try { fs.writeFileSync(winFile(), JSON.stringify({ max: mainWindow.isMaximized(), bounds: mainWindow.isMaximized() ? (winLees().bounds || mainWindow.getNormalBounds()) : mainWindow.getBounds() })); } catch (_) {}
}

function createWindow() {
  const ws = winLees();
  mainWindow = new BrowserWindow({
    ...(ws.bounds || { width: 1320, height: 860, center: true }),
    show: false,
    minWidth: 860,
    minHeight: 560,
    backgroundColor: '#0B0D12',
    title: 'AIO Dashboard',
    icon: APP_ICON,
    autoHideMenuBar: true,
    // Windows: our own caption buttons. macOS: keep the traffic lights, inset into our title strip.
    ...(process.platform === 'darwin' ? { titleBarStyle: 'hiddenInset', trafficLightPosition: { x: 16, y: 15 } } : { frame: false }),
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      webviewTag: true,
      plugins: true,
      spellcheck: true,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // right-click on selected text or in a text field of the app itself (the Claude chat): copy / cut / paste
  mainWindow.webContents.on('context-menu', (_e, p) => {
    if (!p.selectionText && !p.isEditable) return;
    const ef = p.editFlags || {};
    const items = [];
    if (p.isEditable) items.push({ role: 'cut', label: 'Knippen', enabled: !!ef.canCut });
    items.push({ role: 'copy', label: 'Kopiëren', enabled: !!ef.canCopy });
    if (p.isEditable) items.push({ role: 'paste', label: 'Plakken', enabled: !!ef.canPaste });
    items.push({ type: 'separator' }, { role: 'selectAll', label: 'Alles selecteren' });
    Menu.buildFromTemplate(items).popup({ window: mainWindow });
  });
  mainWindow.webContents.on('console-message', (e, level, message, line, source) => {
    // Electron 35+ passes one event object (level as a name); older versions pass the values as arguments
    if (e && e.message !== undefined && typeof e.level === 'string') { level = { warning: 2, error: 3 }[e.level] || 0; message = e.message; line = e.lineNumber; source = e.sourceId; }
    if (level >= 2) console.error('[RENDERER]', message, '@', source + ':' + line);
  });
  mainWindow.webContents.on('preload-error', (_e, p, err) => console.error('[PRELOAD-ERR]', p, err));
  if (isDev) mainWindow.webContents.openDevTools({ mode: 'detach' });

  if (ws.max) mainWindow.maximize();
  mainWindow.once('ready-to-show', () => { if (!mainWindow.isDestroyed() && !mainWindow.isVisible() && !process.argv.includes('--minimized')) mainWindow.show(); setTimeout(winBewaar, 1000); });
  setTimeout(() => { if (mainWindow && !mainWindow.isDestroyed() && !mainWindow.isVisible() && !process.argv.includes('--minimized')) mainWindow.show(); }, 4000);
  let winT = 0;
  const winLater = () => { clearTimeout(winT); winT = setTimeout(winBewaar, 600); };
  for (const ev of ['resize', 'move', 'maximize', 'unmaximize']) mainWindow.on(ev, winLater);
  mainWindow.on('close', winBewaar);
  const sendMax = () => { if (!mainWindow.isDestroyed()) mainWindow.webContents.send('win:max', mainWindow.isMaximized()); };
  mainWindow.on('maximize', sendMax);
  mainWindow.on('unmaximize', sendMax);

  mainWindow.on('close', (e) => {
    if (!app.isQuiting && keepInTray()) {
      e.preventDefault();
      mainWindow.hide();
      if (ftOn && !trayHinted && tray) {
        trayHinted = true;
        try { tray.displayBalloon({ title: 'AIO Dashboard draait door', content: 'FocusTrack blijft registreren. Rechtermuisknop op dit pictogram → Afsluiten om volledig te stoppen.', iconType: 'info' }); } catch (_) { /* balloon is optional */ }
      }
    }
  });
  mainWindow.on('minimize', (e) => {
    if (trayOptions.minimizeToTray && trayOptions.showTray) {
      e.preventDefault();
      mainWindow.hide();
    }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
}

// ---- AIO Cloud: configuration from other workplaces, and the account screens in the renderer ----
const sendToRenderer = (channel, ...args) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send(channel, ...args); };
async function cloudPoll() {
  if (!cloud || !cloud.active()) return;
  try {
    const next = await cloud.pullConfig(configManager.read());
    // a save on this pc during the pull wins: it is sent next round instead of being overwritten now
    if (next && !cloud.hasUnsent()) { configManager.write(next, true); pushConfigToRenderer(configManager.read()); }
    cloud.lastError = null;
  } catch (e) { cloud.lastError = e.message; }
  sendToRenderer('cloud:status', cloud.status());
}
function startCloud() {
  clearInterval(cloudTimer);
  cloudTimer = null;
  if (ftEngine) ftEngine.setCloud(cloud);
  if (!cloud.active()) return;
  cloudTimer = setInterval(cloudPoll, 30000);
  setTimeout(cloudPoll, 2500);
}

let updateBusy = false;
let updateAnswer = null;
async function checkUpdate() {
  if (updateBusy) return { busy: true };
  if (!cloud.active()) return { offline: true };
  if (!mainWindow || mainWindow.isDestroyed()) return { busy: true };
  updateBusy = true;
  const state = (st) => sendToRenderer('update:state', st);
  const bar = (p) => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setProgressBar(p); };
  try {
    let f = null;
    try { f = update.pick(await cloud.request('GET', '/api/releases'), app.getVersion()); } catch (e) { return { error: e.message }; }
    if (!f) return { latest: true };
    // the question lives in the renderer: a reload or a closed window means no answer is coming, so treat it as "no"
    const yes = await new Promise((res) => {
      const wc = mainWindow.webContents;
      const done = (v) => { wc.off('did-finish-load', no); wc.off('destroyed', no); if (updateAnswer === answer) updateAnswer = null; res(v); };
      const no = () => done(false);
      const answer = (v) => done(v);
      updateAnswer = answer;
      wc.once('did-finish-load', no); wc.once('destroyed', no);
      state({ phase: 'ask', version: f.version, current: app.getVersion() });
    });
    if (!yes) return { declined: true };
    let last = 0;
    const progress = (p) => { bar(p); const now = Date.now(); if (now - last > 120 || p >= 1) { last = now; state({ phase: 'download', version: f.version, p, total: f.size || 0 }); } };
    state({ phase: 'download', version: f.version, p: 0, total: f.size || 0 });
    try {
      const file = await update.download(cloud, f, path.join(app.getPath(process.platform === 'win32' ? 'temp' : 'downloads'), process.platform === 'win32' ? 'aio-update' : ''), progress);
      bar(-1);
      if (process.platform === 'win32') {
        state({ phase: 'install', version: f.version });
        await new Promise((r) => setTimeout(r, 1800));
        await update.install(file);   // throws when the installer did not start: the app then stays open with the error
        app.isQuiting = true; app.quit();
      } else { state({ phase: 'saved', version: f.version }); shell.showItemInFolder(file); }
      return { started: true };
    } catch (e) {
      bar(-1);
      state({ phase: 'error', version: f.version, message: e.message });
      return { failed: true };
    }
  } finally { updateBusy = false; updateAnswer = null; }
}

const dayKey = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
const fmtMin = (sec) => { const m = Math.round(sec / 60); return m >= 60 ? `${Math.floor(m / 60)}u ${m % 60}m` : `${m}m`; };
function showFocusTrack() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show(); mainWindow.focus();
  sendToRenderer('ft:open');
}
function notify(title, body, onClick) {
  if (!Notification.isSupported()) return;
  const n = new Notification({ title, body, silent: false });
  if (onClick) n.on('click', onClick);
  n.show();
}
async function onFtReturn({ start, end }) {
  if (!ftOn || !ftEngine || !ftEngine.running) return;
  const st = await ttApi.call('instellingen', {});
  const min = Number(st.vraagAfwezig) || 0;
  if (!min || end - start < min * 60000 || end - start > 10 * 3600000) return;
  if (dayKey(new Date(start)) !== dayKey(new Date(end))) return;
  sendToRenderer('ft:away', { start, end });
  if (mainWindow && !mainWindow.isDestroyed() && (!mainWindow.isVisible() || mainWindow.isMinimized())) {
    notify('Welkom terug', `Je was ${fmtMin((end - start) / 1000)} weg. Wat deed je in die tijd?`, () => { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); mainWindow.focus(); });
  }
}
let remindedOn = '', weekOn = '';
async function ftReminders() {
  if (!ftOn || !ftEngine || !ftEngine.running) return;
  const now = new Date(), key = dayKey(now), wd = now.getDay();
  if (wd === 0 || wd === 6 || (remindedOn === key && weekOn === key)) return;
  const st = await ttApi.call('instellingen', {});
  const [hh, mm] = String(st.herinnerTijd || '17:30').split(':').map(Number);
  if (now.getHours() * 60 + now.getMinutes() < hh * 60 + mm) return;
  if (st.herinnering && remindedOn !== key) {
    remindedOn = key;
    const d = await ttApi.call('dag', { date: key });
    const open = d.blokken.filter((b) => b.status === 'auto' || b.status === 'voorstel' || b.status === 'onbekend').length;
    if (open && !d.bevestigd) notify('Dag afronden in FocusTrack', `${open} ${open === 1 ? 'blok wacht' : 'blokken wachten'} nog op je. Klik om je dag na te lopen.`, showFocusTrack);
  }
  if (wd === 5 && st.weekoverzicht && weekOn !== key) {
    weekOn = key;
    const w = await ttApi.call('week', { date: key });
    let open = 0;
    for (const d of w.dagen.slice(0, 5)) { const x = await ttApi.call('dag', { date: d }); if (x.blokken.length && !x.bevestigd) open++; }
    notify('Je week in FocusTrack', `${fmtMin(w.totaal)} geregistreerd.` + (open ? ` ${open} ${open === 1 ? 'dag is' : 'dagen zijn'} nog niet bevestigd.` : ' Alles is bevestigd.'), showFocusTrack);
  } else if (wd !== 5) weekOn = key;
}

function pushConfigToRenderer(data) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('config:changed', data);
  }
}

app.whenReady().then(() => {
  nativeTheme.themeSource = 'dark'; // dark native title bar to match the app
  registerIconProtocol();
  loadCatalog();

  configManager = new ConfigManager();
  cloud = new Cloud({ userDataDir: app.getPath('userData'), version: app.getVersion(), safeStorage });
  cloud.on('signedOut', () => { startCloud(); sendToRenderer('cloud:status', cloud.status()); });
  configManager.on('change', (data) => { pushConfigToRenderer(data); cloud.queuePush(data); });
  configManager.on('parse-error', (msg) => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('config:error', msg);
  });

  ipcMain.handle('win:ctl', (e, action) => {
    const w = BrowserWindow.fromWebContents(e.sender);
    if (!w) return false;
    if (action === 'min') w.minimize();
    else if (action === 'max') { if (w.isMaximized()) w.unmaximize(); else w.maximize(); }
    else if (action === 'close') w.close();
    return w.isMaximized();
  });
  ipcMain.handle('win:state', (e) => { const w = BrowserWindow.fromWebContents(e.sender); return !!(w && w.isMaximized()); });
  ipcMain.handle('config:get', () => configManager.read());
  ipcMain.handle('config:save', (_e, data, force) => {
    const r = configManager.write(data, !!force);
    if (!(r && r._blocked)) cloud.queuePush(r);
    return r;
  });
  ipcMain.handle('cloud:status', () => cloud.status());
  ipcMain.handle('cloud:connect', async (_e, a) => {
    try {
      const ftId = ftEngine && ftEngine.running ? require('./tt/sync').device().id : undefined;   // same id as FocusTrack: its registrations carry it
      const st = await cloud.connect({ server: a && a.server, key: a && a.key, deviceId: ftId });
      const remote = await cloud.peekConfig();
      const local = configManager.read();
      return { ok: true, status: st, remote: { rev: remote.rev, services: remote.data && Array.isArray(remote.data.services) ? remote.data.services.length : 0, updated: remote.updated || null },
        local: { services: local.services.length } };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  // right after logging in: take the server's configuration ('server') or put this one on the server ('local')
  ipcMain.handle('cloud:adopt', async (_e, which) => {
    try {
      if (which === 'server') {
        const next = await cloud.pullConfig(configManager.read(), { force: true });
        if (next) { configManager.write(next, true); pushConfigToRenderer(configManager.read()); }
      } else await cloud.pushConfig(configManager.read(), { force: true });
      if (ftEngine && ftEngine.running) ftEngine.cloudReset();
      startCloud();
      return { ok: true, status: cloud.status() };
    } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('cloud:logout', async () => { const st = await cloud.logout(); if (ftEngine && ftEngine.running) ftEngine.cloudReset(); startCloud(); return st; });
  ipcMain.handle('cloud:syncNow', async () => { await cloudPoll(); if (ftEngine && ftEngine.running) await ftEngine.syncRound(); return cloud.status(); });
  ipcMain.handle('cloud:setDevice', async (_e, id, patch) => { try { await cloud.setDevice(String(id), patch || {}); if (ftEngine) ftEngine.updateWerkplekken(); return { ok: true, status: cloud.status() }; } catch (e) { return { ok: false, error: e.message }; } });
  ipcMain.handle('cloud:openWeb', () => { shell.openExternal(cloud.server()); return true; });
  ipcMain.handle('config:health', () => configManager.health());
  ipcMain.handle('config:repair', () => configManager.repairNow());
  ipcMain.handle('config:startFresh', () => configManager.startFresh());
  ipcMain.handle('config:firstRun', () => (configManager.firstRun ? { first: true, defaultInfo: configManager.inspect(configManager.getConfigPath()) } : { first: false }));
  ipcMain.handle('config:firstRunDone', () => { configManager.firstRun = false; return true; });
  ipcMain.handle('config:inspect', (_e, target) => configManager.inspect(target));
  ipcMain.handle('config:getPath', () => ({
    path: configManager.getConfigPath(),
    isDefault: configManager.isDefaultLocation(),
  }));
  ipcMain.handle('config:setPath', async (_e, target, opts) => {
    const r = await configManager.setConfigPath(target, opts || {});
    try { if (ftEngine) ftEngine.setSyncDir(syncDirFor()); } catch (_) { /* sync follows the config folder */ }
    return r;
  });
  ipcMain.handle('config:reveal', () => { shell.showItemInFolder(configManager.getConfigPath()); return true; });
  ipcMain.handle('viewer:pick', async () => {
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const r = await dialog.showOpenDialog(parent, { properties: ['openFile'], filters: [{ name: 'Afbeeldingen en pdf', extensions: ['pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'svg'] }] });
    return r.canceled || !r.filePaths[0] ? null : { path: r.filePaths[0], name: path.basename(r.filePaths[0]) };
  });
  ipcMain.handle('viewer:save', async (_e, file, name) => {
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const r = await dialog.showSaveDialog(parent, { defaultPath: path.join(app.getPath('downloads'), String(name || path.basename(file))) });
    if (r.canceled || !r.filePath) return false;
    fs.copyFileSync(String(file), r.filePath);
    return true;
  });
  // only images and pdfs: openPath would otherwise run whatever a page managed to put in the path (an .exe, a .bat)
  ipcMain.handle('viewer:external', (_e, file) => {
    const f = path.resolve(String(file || ''));
    if (!VIEWER_EXT.test(f)) return 'Dit bestandstype wordt niet geopend';
    if (f.startsWith(viewerDir() + path.sep)) viewerExtern.add(f);
    return shell.openPath(f);
  });
  // only temporary download copies are removed, never a file the user picked from disk nor one another app has open
  ipcMain.handle('viewer:forget', (_e, file) => { const f = path.resolve(String(file || '')); if (!f.startsWith(viewerDir() + path.sep) || viewerExtern.has(f)) return false; try { fs.unlinkSync(f); return true; } catch (_) { return false; } });
  ipcMain.handle('config:pickFolder', async () => {
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const result = await dialog.showOpenDialog(parent, {
      title: 'Kies een map voor het configuratiebestand',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (result.canceled || !result.filePaths.length) return null;
    return result.filePaths[0];
  });
  ipcMain.handle('app:setSpellcheck', (_e, cfg) => {
    spellcheckCfg = { enabled: !!(cfg && cfg.enabled), languages: ((cfg && cfg.languages) || []).filter(Boolean) };
    try { for (const wc of webContents.getAllWebContents()) if (wc.getType() === 'webview') applySpellcheck(wc.session); } catch (_) {}
    return true;
  });
  ipcMain.handle('app:setDnd', (_e, v) => { dnd = !!v; return true; });
  ipcMain.handle('proxy:set', (_e, partition, rules) => {
    try {
      session.fromPartition(partition).setProxy(rules ? { proxyRules: rules, mode: 'fixed_servers' } : { mode: 'direct' });
    } catch (_) {}
    return true;
  });
  ipcMain.handle('darkreader:get', () => {
    try { return fs.readFileSync(path.join(__dirname, 'assets', 'darkreader.js'), 'utf8'); } catch (_) { return ''; }
  });
  ipcMain.handle('presets:get', () => {
    // Per-service built-in CSS/JS (e.g. ported Ferdium recipes). Files live in src/presets next to index.json.
    try {
      const dir = path.join(__dirname, 'presets');
      const read = (f) => (f ? fs.readFileSync(path.join(dir, path.basename(f)), 'utf8') : '');
      return JSON.parse(fs.readFileSync(path.join(dir, 'index.json'), 'utf8')).map((p) => ({
        id: p.id, name: p.name, match: p.match || [], darkEngine: p.darkEngine || 'darkreader', retired: p.retired || null,
        css: read(p.css), darkCss: read(p.darkCss), js: read(p.js),
      }));
    } catch (_) { return []; }
  });
  // Icon fetches: the timeout covers the body too (a server that sends headers and then stalls), and no body may be
  // larger than ICON_MAX (checked on content-length and while streaming, so a huge file is never held in memory).
  const ICON_MAX = 4 * 1024 * 1024;
  const fetchCapped = async (url, accept, ses) => {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 7000);
    let r;
    try {
      r = await (ses || net).fetch(url, {
        signal: ctl.signal, redirect: 'follow', ...(ses ? { credentials: 'include' } : {}),
        headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36', accept: accept || '*/*' },
      });
    } catch (e) { clearTimeout(timer); throw e; }
    const body = async () => {
      try {
        if (Number(r.headers.get('content-length')) > ICON_MAX) throw new Error('Te groot');
        if (!r.body) return Buffer.alloc(0);
        const rd = r.body.getReader(), parts = [];
        let n = 0;
        for (;;) {
          const { done, value } = await rd.read();
          if (done) break;
          n += value.length;
          if (n > ICON_MAX) { rd.cancel().catch(() => {}); throw new Error('Te groot'); }
          parts.push(Buffer.from(value));
        }
        return Buffer.concat(parts);
      } finally { clearTimeout(timer); }
    };
    return { ok: r.ok, status: r.status, url: r.url, type: r.headers.get('content-type') || '', text: async () => (await body()).toString('utf8'), arrayBuffer: () => body() };
  };
  const iconCache = new IconCache(path.join(app.getPath('userData'), 'icons'), (url, opts) => fetchCapped(url, opts && opts.accept));
  // Per service light/dark for sites with their own dark theme: tell the page what the system prefers (prefers-color-scheme),
  // per webview instead of for the whole app.
  ipcMain.handle('wv:colorScheme', async (_e, wcId, dark) => {
    try {
      const wc = webContents.fromId(Number(wcId));
      if (!wc || wc.isDestroyed()) return false;
      if (!wc.debugger.isAttached()) wc.debugger.attach('1.3');
      await wc.debugger.sendCommand('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-color-scheme', value: dark ? 'dark' : 'light' }] });
      return true;
    } catch (_) { return false; }
  });
  // With the service's own session, so its login and proxy apply (icons behind a login, internal sites).
  const svcFetch = (id) => {
    if (!/^[\w-]+$/.test(String(id || ''))) return undefined;
    const ses = session.fromPartition('persist:svc-' + id);
    return (url, opts) => fetchCapped(url, opts && opts.accept, ses);
  };
  const webUrl = (url) => { url = String(url || '').trim(); return /^https?:\/\//i.test(url) ? url : 'https://' + url.replace(/^\/+/, ''); };
  // Asked for by hand: an image URL gives the image itself, a website URL that site's icon. Never from the cache; says why it failed.
  ipcMain.handle('icon:fetchImage', async (_e, url, id) => {
    try {
      const { icon } = await iconCache.find(webUrl(url), svcFetch(id));
      const mime = { svg: 'image/svg+xml', ico: 'image/x-icon', jpg: 'image/jpeg' }[icon.ext] || 'image/' + icon.ext;
      return { data: `data:${mime};base64,${icon.buf.toString('base64')}` };
    } catch (e) { return { error: (e && e.code) || 'net', status: e && e.status }; }
  });
  ipcMain.handle('icon:get', async (_e, url) => { try { return await iconCache.get(String(url || '')); } catch (_) { return null; } });
  ipcMain.handle('icon:live', async (_e, id, url, favicons) => {
    try {
      const list = (Array.isArray(favicons) ? favicons : []).map(String).filter((u) => /^(https?:|data:)/i.test(u));
      return list.length ? await iconCache.setLive(id, String(url || ''), list, svcFetch(id)) : iconCache.live(id, String(url || ''));
    } catch (_) { return null; }
  });
  // ---- FocusTrack 4: time tracking inside AIO (no separate service, no port) ----
  ftEngine = new Engine();
  startCloud();
  setTimeout(checkUpdate, 6000);
  ipcMain.handle('update:check', () => checkUpdate());
  ipcMain.handle('update:answer', (_e, yes) => { if (updateAnswer) { const r = updateAnswer; updateAnswer = null; r(!!yes); } });
  ftEngine.onReturn = (r) => { onFtReturn(r).catch(() => {}); };
  setInterval(() => { ftReminders().catch(() => {}); }, 60000);
  const gripp = createGripp({ dir: app.getPath('userData'), safe: safeStorage });
  const accessFile = path.join(app.getPath('userData'), 'claude-access.json');
  // read once and kept in memory (every bridge call asks for it); claude:set below refreshes it after writing
  let accessCache = null;
  const leesAccess = () => { try { const a = JSON.parse(fs.readFileSync(accessFile, 'utf8')); return { aan: !!a.aan, diensten: Array.isArray(a.diensten) ? a.diensten : [], focustrack: a.focustrack !== false }; } catch (_) { return { aan: false, diensten: [], focustrack: true }; } };
  const access = () => { if (!accessCache) accessCache = leesAccess(); return { ...accessCache, diensten: accessCache.diensten.slice() }; };
  const rendererJs = (code) => (mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.executeJavaScript(code) : Promise.reject(new Error('AIO Dashboard heeft geen venster')));
  const ftBridge = {
    allowed: () => access().focustrack,
    call: (name, args) => ftEngine.call(name, args),
    werk: (a) => (ftEngine && ftEngine.claudeWerk ? ftEngine.claudeWerk.zet(a) : null),
    refresh: () => { rendererJs("ft.wv && ft.wv.executeJavaScript(\"document.dispatchEvent(new Event('tt:ververs'))\").catch(() => {}); true").catch(() => {}); },
    open: async (view, date) => {
      if (mainWindow && !mainWindow.isDestroyed()) { if (mainWindow.isMinimized()) mainWindow.restore(); mainWindow.show(); }
      await rendererJs(`ftGa(${JSON.stringify(view)}, ${JSON.stringify(date)}); true`);
    },
  };
  const bridge = createBridge({ dir: app.getPath('userData'), webContents, allowed: () => access().diensten, ft: ftBridge, sessie: (uid) => sleutelVan(uid),
    focusTerug: () => { if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.focus(); }, onActivity: (a) => sendToRenderer('claude:activity', a),
    renderer: (code) => (mainWindow && !mainWindow.isDestroyed() ? mainWindow.webContents.executeJavaScript(code) : Promise.reject(new Error('AIO Dashboard heeft geen venster'))) });
  const mcpCommand = () => `claude mcp add aio-dashboard --scope user -e ELECTRON_RUN_AS_NODE=1 -- "${process.execPath}" "${path.join(__dirname, 'mcp', 'aio-mcp.js')}"`;
  const mcpScript = path.join(__dirname, 'mcp', 'aio-mcp.js');
  const claudeCli = () => {
    const home = app.getPath('home');
    const kandidaten = process.platform === 'win32'
      ? [path.join(home, '.local', 'bin', 'claude.exe'), path.join(process.env.APPDATA || '', 'npm', 'claude.cmd'), path.join(process.env.LOCALAPPDATA || '', 'Programs', 'claude', 'claude.exe')]
      : [path.join(home, '.local', 'bin', 'claude'), '/opt/homebrew/bin/claude', '/usr/local/bin/claude'];
    return kandidaten.find((f) => { try { return fs.statSync(f).isFile(); } catch (_) { return false; } }) || null;
  };
  // claude.cmd (npm) is run as its script under our own Node, without cmd.exe in between (see cliCommand)
  const runCli = (cli, args) => new Promise((resolve) => {
    let c; try { c = cliCommand(cli); } catch (e) { resolve({ ok: false, out: e.message }); return; }
    require('child_process').execFile(c.cmd, [...c.pre, ...args], { windowsHide: true, timeout: 30000, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, ...c.env } }, (err, out, errOut) => resolve({ ok: !err, out: String(out || '') + String(errOut || '') }));
  });
  let claudeLink = { gekoppeld: false, cli: null, fout: null };
  // The /klant skill for Claude Code on this pc (every ~/.claude* folder): sets the FocusTrack klant of a conversation.
  // Only written when missing or still ours (the marker), so a skill the user changed himself is left alone.
  const KLANT_SKILL = `---
name: klant
description: Zet voor welke klant dit Claude Code-gesprek in FocusTrack (AIO Dashboard) telt. Gebruik bij "/klant <naam>" of als de gebruiker zegt dat het werk voor een andere klant is.
---
<!-- aio-dashboard: deze skill wordt door AIO Dashboard bijgehouden -->

Roep de tool \`ft_werk\` van de MCP-server \`aio-dashboard\` aan met:
- \`klant\`: de genoemde klant, of "intern" (eigen werk, AIO Dashboard, tooling) of "prive".
- \`onderwerp\`: waar dit gesprek over gaat, kort en in het Nederlands (max 8 woorden).

Geen naam gegeven: lees de klanten met \`ft_read\` (what: klanten) en vraag in één regel welke.
Meld daarna alleen één regel, bijvoorbeeld "⏱ Contoso".
`;
  function installeerKlantSkill() {
    const home = require('os').homedir();   // same folder Claude Code uses (follows USERPROFILE / HOME)
    let dirs = []; try { dirs = fs.readdirSync(home).filter((d) => /^\.claude[\w.-]*$/i.test(d)); } catch (_) { return; }
    for (const d of dirs) {
      const base = path.join(home, d);
      try { if (!fs.statSync(path.join(base, 'projects')).isDirectory()) continue; } catch (_) { continue; }
      const f = path.join(base, 'skills', 'klant', 'SKILL.md');
      try {
        let oud = null; try { oud = fs.readFileSync(f, 'utf8'); } catch (_) {}
        if (oud === KLANT_SKILL || (oud != null && !oud.includes('aio-dashboard: deze skill'))) continue;
        fs.mkdirSync(path.dirname(f), { recursive: true }); fs.writeFileSync(f, KLANT_SKILL);
      } catch (_) { /* not writable: skip */ }
    }
  }
  async function linkClaude() {
    // a development / test run must never re-point the user-wide Claude Code registration at node_modules\electron
    // (Claude Code would then start bare Electron, which opens its default window)
    if (!app.isPackaged) { claudeLink = { gekoppeld: false, cli: null, fout: 'Niet gekoppeld: ontwikkelversie' }; return claudeLink; }
    const cli = claudeCli();
    if (!cli) { claudeLink = { gekoppeld: false, cli: null, fout: 'Claude Code niet gevonden op deze pc' }; return claudeLink; }
    const get = await runCli(cli, ['mcp', 'get', 'aio-dashboard']);
    if (get.ok && get.out.includes(mcpScript) && get.out.includes(process.execPath)) { installeerKlantSkill(); claudeLink = { gekoppeld: true, cli, fout: null }; return claudeLink; }
    if (get.ok) await runCli(cli, ['mcp', 'remove', 'aio-dashboard', '-s', 'user']);
    const add = await runCli(cli, ['mcp', 'add', 'aio-dashboard', '--scope', 'user', '-e', 'ELECTRON_RUN_AS_NODE=1', '--', process.execPath, mcpScript]);
    if (add.ok) installeerKlantSkill();
    claudeLink = add.ok ? { gekoppeld: true, cli, fout: null } : { gekoppeld: false, cli, fout: add.out.trim().split('\n').map((x) => x.trim()).filter(Boolean).pop() || 'Koppelen mislukt' };
    return claudeLink;
  }
  const claudeStatus = () => ({ ...access(), ...bridge.info(), command: mcpCommand(), ...claudeLink });
  if (process.env.AIO_TEST_HOOKS === '1') global.__aioTest = { bridge, ft: () => ftEngine, ftApi: () => require('./tt/api'), installeerKlantSkill };
  if (access().aan) linkClaude().catch(() => {});
  if (access().aan) bridge.start().catch(() => {});
  // ---- Link to claude-chat (CCC): Claude there can use the services (tabs) of AIO, like the Chrome extension.
  const cccLink = createCccLink({ dir: app.getPath('userData'), bridge, safeStorage, version: app.getVersion(),
    onState: (st) => sendToRenderer('ccc:state', st), onHosts: (h) => { cccHostList = h; } });
  ipcMain.handle('ccc:status', () => cccLink.status());
  ipcMain.handle('ccc:pair', async (_e, server, code, name) => { try { return { ok: true, ...cccLink.status(), ...(await cccLink.pair(server, code, name)) }; } catch (e) { return { ok: false, fout: e.message || String(e), ...cccLink.status() }; } });
  ipcMain.handle('ccc:unpair', () => cccLink.unpair());
  ipcMain.handle('ccc:stop', () => cccLink.stop());
  ipcMain.handle('ccc:pause', (_e, on) => cccLink.pause(on));
  cccLink.start();
  app.on('before-quit', () => bridge.stop());
  ipcMain.handle('claude:status', () => claudeStatus());
  // ---- Claude chats: one free session that follows you across services, plus at most one pinned session per service.
  // Each chat has its own Claude Code process; its MCP calls carry the chat's uid so the bridge knows who acts.
  const chatDir = path.join(app.getPath('userData'), 'claude-chat');
  const pinFile = path.join(chatDir, 'pins.json');
  const chats = new Map();   // 'vrij' or a service id -> chat
  const sleutelVan = (uid) => { for (const [k, c] of chats) if (c.uid === uid) return k; return null; };
  const bewaarPins = () => {
    const o = {}; for (const [k, c] of chats) if (k !== 'vrij') o[k] = c.gesprekId || '';
    try { fs.mkdirSync(chatDir, { recursive: true }); fs.writeFileSync(pinFile + '.tmp', JSON.stringify(o)); fs.renameSync(pinFile + '.tmp', pinFile); } catch (_) {}
  };
  function nieuweChat() {
    const uid = require('crypto').randomBytes(8).toString('hex');
    return createChat({ cli: claudeCli, dir: chatDir, execPath: process.execPath, mcpScript, bridgeFile: path.join(app.getPath('userData'), 'claude-bridge.json'), uid,
      send: (e) => {
        if (e && (e.type === 'busy' || e.type === 'idle')) bridge.setBusy(uid, e.type === 'busy');
        const sessie = sleutelVan(uid);
        if (!sessie) return;
        if (sessie !== 'vrij' && e && (e.type === 'busy' || e.type === 'idle')) bewaarPins();   // a pinned chat got its conversation id
        sendToRenderer('claude:chat', { ...e, sessie });
      },
      geheugen: () => { try { return configManager.read().settings.claudeGeheugen || []; } catch (_) { return []; } } });
  }
  const sleutel = (k) => (typeof k === 'string' && k ? k : 'vrij');
  const chatVan = (k) => chats.get(sleutel(k)) || null;
  chats.set('vrij', nieuweChat());
  if (global.__aioTest) global.__aioTest.chats = chats;
  try {
    for (const [k, id] of Object.entries(JSON.parse(fs.readFileSync(pinFile, 'utf8')) || {})) {
      if (k === 'vrij' || !/^[\w.-]{1,120}$/.test(k)) continue;
      const c = nieuweChat(); if (id) c.hervat(String(id)); chats.set(k, c);
    }
  } catch (_) {}
  ipcMain.handle('claude:ask', async (_e, text, k) => {
    if (!access().aan) return { ok: false, error: 'Zet eerst Claude-toegang aan in Instellingen › Gedrag › Claude Code' };
    const c = chatVan(k);
    if (!c) return { ok: false, error: 'Deze sessie is losgemaakt' };
    try { await bridge.start(); c.ask(String(text || '')); return { ok: true }; } catch (e) { return { ok: false, error: e.message }; }
  });
  ipcMain.handle('claude:stop', (_e, k) => { const c = chatVan(k); if (c) c.stop(); return true; });
  const usageDir = path.join(app.getPath('home'), '.cache', 'claude-statusbar');
  const leesUsage = () => {
    // one stat per file, not one per comparison (and a file that vanished meanwhile is just skipped)
    let f; try { f = fs.readdirSync(usageDir).filter((x) => /^rate_latest\..*\.json$/.test(x)).map((x) => { const p = path.join(usageDir, x); try { return { p, t: fs.statSync(p).mtimeMs }; } catch (_) { return null; } }).filter(Boolean).sort((a, b) => b.t - a.t).map((x) => x.p)[0]; } catch (_) { return null; }
    if (!f) return null;
    let j; try { j = JSON.parse(fs.readFileSync(f, 'utf8')); } catch (_) { return null; }
    const nu = Date.now() / 1000;
    const pick = (o) => { const e = Object.entries(o || {}).map(([k, v]) => ({ reset: Number(k), used: Number(v.used), at: Number(v.observed_at) })).filter((x) => x.reset > nu).sort((a, b) => b.at - a.at)[0]; return e ? { pct: Math.round(e.used), reset: e.reset * 1000, at: e.at * 1000 } : { pct: 0, reset: null, at: 0 }; };
    const s = pick(j.five_hour), w = pick(j.seven_day);
    const at = Math.max(s.at, w.at);
    // the status bar only updates while Claude Code runs in a terminal: older than 10 minutes is not trusted
    return { sessie: s, week: w, at: at || 0, bron: 'statusbar', stale: !at || Date.now() - at > 10 * 60000 };
  };
  let usageSig = '';
  const usageTick = () => { const u = leesUsage(); if (!u || u.stale) return; const sig = JSON.stringify([u.sessie, u.week]); if (sig !== usageSig) { usageSig = sig; sendToRenderer('claude:chat', { type: 'usage', ...u }); } };
  setInterval(usageTick, 10000);
  try { fs.watch(usageDir, () => setTimeout(usageTick, 300)); } catch (_) {}
  ipcMain.handle('claude:usage', async () => { const u = leesUsage(); if (u && !u.stale) return u; const p = await chatVan('vrij').peek().catch(() => null); return p ? { ...p, bron: 'probe' } : null; });
  ipcMain.handle('claude:reset', (_e, k) => { const c = chatVan(k); if (c) { c.reset(); if (sleutel(k) !== 'vrij') bewaarPins(); } return true; });
  // the list marks conversations that are open in another session (they can't be opened twice)
  ipcMain.handle('claude:gesprekken', (_e, k) => {
    const c = chatVan(k) || chatVan('vrij'), elders = new Map();
    for (const [kk, cc] of chats) if (cc !== c && cc.gesprekId) elders.set(cc.gesprekId, kk);
    return c.gesprekken().map((g) => ({ ...g, elders: elders.get(g.id) || null }));
  });
  ipcMain.handle('claude:hervat', (_e, id, k) => {
    id = String(id || '');
    for (const [kk, cc] of chats) if (kk !== sleutel(k) && cc.gesprekId === id) return { elders: kk };
    const c = chatVan(k); const g = c ? c.hervat(id) : null;
    if (g && sleutel(k) !== 'vrij') bewaarPins();
    return g;
  });
  ipcMain.handle('claude:wis', (_e, id) => { id = String(id || ''); for (const c of chats.values()) if (c.gesprekId === id) c.reset(); const ok = chatVan('vrij').wis(id); bewaarPins(); return ok; });
  ipcMain.handle('claude:wisAlles', () => { for (const c of chats.values()) c.reset(); const n = chatVan('vrij').wisAlles(); bewaarPins(); return n; });
  // pin: the free session stays in this service from now on; the other services get a new free session
  ipcMain.handle('claude:pin', (_e, sid) => {
    sid = String(sid || '');
    if (!sid || sid === 'vrij' || chats.has(sid) || !/^[\w.-]{1,120}$/.test(sid)) return { ok: false };
    chats.set(sid, chatVan('vrij'));
    chats.set('vrij', nieuweChat());
    bewaarPins();
    return { ok: true };
  });
  // unpin: that session stops and stays in the history
  ipcMain.handle('claude:unpin', (_e, sid) => {
    sid = String(sid || '');
    const c = sid !== 'vrij' ? chats.get(sid) : null;
    if (!c) return { ok: false };
    c.stop(); chats.delete(sid); bridge.setBusy(c.uid, false); bewaarPins();
    return { ok: true };
  });
  ipcMain.handle('claude:sessies', () => [...chats].map(([k, c]) => ({ key: k, busy: c.busy, gesprek: c.gesprekId ? c.gesprek(c.gesprekId) : null })));
  app.on('before-quit', () => { for (const c of chats.values()) c.stop(); });
  ipcMain.handle('claude:set', async (_e, a) => {
    const cur = access();
    const next = { aan: a && a.aan !== undefined ? !!a.aan : cur.aan, diensten: a && Array.isArray(a.diensten) ? a.diensten.map(String) : cur.diensten, focustrack: a && a.focustrack !== undefined ? !!a.focustrack : cur.focustrack };
    fs.writeFileSync(accessFile, JSON.stringify(next));
    accessCache = null;
    if (next.aan) { await bridge.start(); if (!cur.aan || !claudeLink.gekoppeld) await linkClaude().catch(() => {}); } else bridge.stop();
    return claudeStatus();
  });
  ipcMain.handle('gripp:status', () => gripp.status());
  ipcMain.handle('gripp:set', (_e, a) => gripp.set(a || {}));
  ipcMain.handle('gripp:test', async (_e, token) => { try { if (token) gripp.set({ token }); return { ok: true, ...(await gripp.test()) }; } catch (e) { return { ok: false, error: e.message }; } });
  ipcMain.handle('ft:klanten', async () => { try { return (await ttApi.call('klanten', {})).klanten.filter((k) => k.actief); } catch (_) { return []; } });
  ipcMain.handle('ft:writeRange', async (_e, a) => { try { return { ok: true, ...(await ttApi.call('bereikSchrijven', a || {})) }; } catch (e) { return { ok: false, error: e.message }; } });
  ipcMain.handle('ft:config', (_e, c) => {
    ftOn = !!(c && c.enabled);
    updateTray();
    try { ftEngine.setSyncDir(syncDirFor()); } catch (_) { /* no config folder yet */ }
    try { if (ftOn) ftEngine.start(); else ftEngine.stop(); } catch (e) { return { ...ftEngine.status(), error: String(e && e.message ? e.message : e) }; }
    return ftEngine.status();
  });
  ipcMain.handle('ft:backup', () => { try { return ftEngine.backup(); } catch (_) { return null; } });
  ipcMain.handle('ft:restore', (_e, obj) => { try { return { ok: true, ...ftEngine.restore(obj) }; } catch (e) { return { ok: false, error: String(e && e.message ? e.message : e) }; } });
  ipcMain.handle('ft:status', () => ftEngine.status());
  ipcMain.handle('track:report', (_e, data) => ftEngine.report(data));
  // the only door into the engine; only the FocusTrack panel's own session may use it
  ipcMain.handle('tt:call', async (e, name, args) => {
    if (!ftEngine.allowed(e.sender)) return { ok: false, error: 'Niet toegestaan' };
    try { return { ok: true, value: await ftEngine.call(name, args) }; } catch (err) { return { ok: false, error: String(err && err.message ? err.message : err) }; }
  });
  ipcMain.handle('catalog:get', () => loadCatalog());
  ipcMain.handle('app:version', () => app.getVersion());
  ipcMain.handle('shell:openExternal', (_e, url) => { handleLink(String(url || ''), null); return true; });
  ipcMain.handle('theme:set', (_e, theme) => {
    nativeTheme.themeSource = theme === 'light' ? 'light' : 'dark';
    return true;
  });
  ipcMain.handle('app:setLoginItem', (_e, opts) => {
    try {
      app.setLoginItemSettings({
        openAtLogin: !!(opts && opts.openAtLogin),
        args: (opts && opts.openMinimized) ? ['--minimized'] : [],
      });
    } catch (_) {}
    return true;
  });
  ipcMain.handle('app:setTrayOptions', (_e, opts) => {
    Object.assign(trayOptions, opts || {});
    updateTray();
    return true;
  });
  ipcMain.handle('backup:import', async () => {
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const res = await dialog.showOpenDialog(parent, {
      title: 'Importeren',
      filters: [
        { name: 'Ferdium-export of AIO back-up', extensions: ['ferdium-data', 'json'] },
        { name: 'Alle bestanden', extensions: ['*'] },
      ],
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths.length) return null;
    try {
      return { data: JSON.parse(fs.readFileSync(res.filePaths[0], 'utf8')) };
    } catch (e) {
      return { error: String(e && e.message ? e.message : e) };
    }
  });
  ipcMain.handle('backup:export', async (_e, json) => {
    const parent = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const res = await dialog.showSaveDialog(parent, {
      title: 'Exporteren',
      defaultPath: 'aio-dashboard-backup.json',
      filters: [{ name: 'JSON', extensions: ['json'] }],
    });
    if (res.canceled || !res.filePath) return false;
    try { fs.writeFileSync(res.filePath, json, 'utf8'); return true; }
    catch (_) { return false; }
  });
  ipcMain.handle('app:setUnread', (_e, total, hasDot) => {
    const label = total > 0 ? ` — ${total} ongelezen` : (hasDot ? ' — nieuwe berichten' : '');
    if (tray) tray.setToolTip('AIO Dashboard' + label);
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.setTitle('AIO Dashboard' + label);
    try { app.setBadgeCount(total > 0 ? total : 0); } catch (_) {}
    return true;
  });

  try {
    powerMonitor.on('resume', () => {
      if (mainWindow && !mainWindow.isDestroyed()) mainWindow.webContents.send('power:resume');
    });
  } catch (_) {}

  if (process.platform === 'darwin') {
    // the app menu gives Cmd+C/V/X/A/Z, Cmd+Q and the window commands inside every service
    Menu.setApplicationMenu(Menu.buildFromTemplate([{ role: 'appMenu' }, { role: 'editMenu' }, { role: 'viewMenu' }, { role: 'windowMenu' }]));
  }
  createWindow();
  // the chosen config folder could not be reached (see ConfigManager): the app runs on the default file, tell the user
  if (configManager.unreachable && mainWindow) {
    const u = configManager.unreachable;
    mainWindow.webContents.once('did-finish-load', () => sendToRenderer('config:error', `De configuratiemap is niet bereikbaar (${u.path}): ${u.error}. AIO gebruikt tijdelijk ${configManager.getConfigPath()}.`));
  }
  if (process.argv.includes('--minimized') && mainWindow) {
    if (keepInTray() || (tray && trayOptions.minimizeToTray)) mainWindow.hide();
    else mainWindow.minimize();
  }
  app.on('activate', () => {
    // macOS: clicking the Dock icon brings back a window that was closed to the background
    if (mainWindow && !mainWindow.isDestroyed()) { mainWindow.show(); mainWindow.focus(); }
    else if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => { app.isQuiting = true; try { if (ftEngine) ftEngine.stop(); } catch (_) { /* closing */ } });

app.on('window-all-closed', () => {
  // When a tray icon is active we keep running in the background.
  if (process.platform !== 'darwin' && !keepInTray()) app.quit();
});
