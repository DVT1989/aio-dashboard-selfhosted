// Reports the site of the active tab to AIO Dashboard on this PC (127.0.0.1), only while this browser is in front.
// Only the origin (https://example.com) is sent: no path, no query, no title. Nothing goes to the internet.
const SERVER = 'http://127.0.0.1:7601/api/web/heartbeat';
const ua = navigator.userAgent;
const browser = /Edg\//.test(ua) ? 'edge' : /OPR\//.test(ua) ? 'opera' : 'chromium';
const versie = chrome.runtime.getManifest().version;

async function report() {
  let ok = false;
  try {
    const win = await chrome.windows.getLastFocused({ populate: true });
    if (!win.focused) return;
    const tab = (win.tabs || []).find((t) => t.active);
    // an internal page is reported as no site, so the previous site does not stay behind
    const url = tab && /^https?:/i.test(tab.url || '') ? new URL(tab.url).origin : '';
    const r = await fetch(SERVER, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url, browser, versie }) });
    ok = r.ok;
  } catch (_) { /* AIO is closed or the link is off; the next report tries again */ }
  chrome.action.setTitle({ title: ok ? 'Gekoppeld met AIO Dashboard' : 'AIO Dashboard is niet bereikbaar. Zet bij FocusTrack › Instellingen de browser-extensie aan.' });
}

chrome.tabs.onActivated.addListener(report);
chrome.tabs.onUpdated.addListener((_id, info) => { if (info.url || info.status === 'complete') report(); });
chrome.windows.onFocusChanged.addListener((id) => { if (id !== chrome.windows.WINDOW_ID_NONE) report(); });
chrome.runtime.onStartup.addListener(report);
chrome.runtime.onInstalled.addListener(report);
chrome.alarms.create('focustrack', { periodInMinutes: 0.5 });
chrome.alarms.onAlarm.addListener(report);
