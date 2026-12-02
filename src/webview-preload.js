'use strict';

// Runs inside every service's <webview>. Detects an unread count from the page
// title (the pattern the large majority of web apps use) and reports it to the
// host renderer. Generic on purpose: no per-service recipe scripts needed.
const { ipcRenderer, webFrame } = require('electron');

function parseUnread(title) {
  title = title || '';
  let m = title.match(/\((\d+)\+?\)/);              // "(3)" / "(12+)"
  if (m) return { count: parseInt(m[1], 10) };
  m = title.match(/\[(\d+)\]/);                      // "[3]"
  if (m) return { count: parseInt(m[1], 10) };
  m = title.match(/^\s*(\d+)\s+/);                   // leading "3 ..."
  if (m && parseInt(m[1], 10) < 1000) return { count: parseInt(m[1], 10) };
  if (/[•●∙]|\(\s*[•●]\s*\)/.test(title)) return { count: -1 }; // unknown-but-present
  return { count: 0 };
}

let last;
function report() {
  const info = parseUnread(document.title);
  if (info.count !== last) {
    last = info.count;
    try { ipcRenderer.sendToHost('aio-unread', info); } catch (_) {}
  }
}

window.addEventListener('DOMContentLoaded', report);
window.addEventListener('load', report);
// Title element may not exist yet at preload time; poll as a robust fallback.
setInterval(report, 3000);
report();

// Forward app shortcuts pressed while a service has focus (keydown inside a
// webview never reaches the host window).
window.addEventListener('keydown', (e) => {
  if (!e.ctrlKey || e.altKey) return;
  const k = e.key.toLowerCase();
  if (k === 'k' || k === 'tab' || (k >= '1' && k <= '9')) {
    e.preventDefault();
    try { ipcRenderer.sendToHost('aio-key', { key: e.key, shift: e.shiftKey }); } catch (_) {}
  }
}, true);

// Count notifications per service (an iPhone-style badge, also for sites that do not put a count in their title).
// The page's own Notification lives in the main world, so a small wrapper is placed there; it tells this preload
// through postMessage, and the preload tells AIO.
if (!/^accounts\.(google|youtube)\.com$/i.test(location.hostname)) try {
  webFrame.executeJavaScript(`(function(){
    if (window.__aioNotify) return; window.__aioNotify = true;
    var ping = function(){ try { window.postMessage({ __aio: 'notify' }, '*'); } catch (e) {} };
    var N = window.Notification;
    if (N) {
      var W = function(title, opts){ ping(); return new N(title, opts); };
      W.prototype = N.prototype;
      Object.defineProperty(W, 'permission', { get: function(){ return N.permission; } });
      W.requestPermission = N.requestPermission.bind(N);
      window.Notification = W;
    }
    if (window.ServiceWorkerRegistration && ServiceWorkerRegistration.prototype.showNotification) {
      var show = ServiceWorkerRegistration.prototype.showNotification;
      ServiceWorkerRegistration.prototype.showNotification = function(){ ping(); return show.apply(this, arguments); };
    }
  })();`);
} catch (_) { /* no main world access */ }
window.addEventListener('message', (e) => {
  if (e.source === window && e.data && e.data.__aio === 'notify') { try { ipcRenderer.sendToHost('aio-notify'); } catch (_) {} }
});
