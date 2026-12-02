'use strict';

// Pure link-routing logic (no Electron imports) so it can be unit tested.

// Schemes that must never be handed to the OS: they run local files, scripts
// or system tools. Chrome blocks the same class of schemes.
const BLOCKED_SCHEMES = new Set([
  'file', 'javascript', 'data', 'vbscript', 'blob', 'filesystem', 'about',
  'ms-msdt', 'ms-officecmd', 'search-ms', 'search', 'ms-search', 'ms-appinstaller',
  'ms-cxh', 'ms-cxh-full', 'ms-settings-airplanemode', 'ms-excel', 'ms-word', 'ms-powerpoint',
  'shell', 'ms-shell', 'wsh', 'mshta', 'ldap', 'ftp', 'ssh', 'telnet',
  'chrome', 'chrome-extension', 'devtools', 'view-source',
]);

// Browser-internal schemes users type by habit; Windows has no handler for them.
// Map to the real, registered scheme where one exists.
const SCHEME_ALIASES = { edge: 'microsoft-edge' };
const INTERNAL_ONLY = new Set(['chrome', 'brave', 'opera', 'vivaldi', 'firefox']);

function schemeOf(url) {
  const m = /^([a-z][a-z0-9+.-]*):/i.exec(String(url || '').trim());
  return m ? m[1].toLowerCase() : '';
}

function isWebUrl(url) {
  return /^https?:\/\//i.test(String(url || '').trim());
}

// Returns { kind, scheme, url } where kind is 'web' | 'external' | 'blocked' | 'internal' | 'invalid'.
function classify(rawUrl) {
  const url = String(rawUrl || '').trim();
  let scheme = schemeOf(url);
  if (!scheme) return { kind: 'invalid', scheme: '', url };
  if (scheme === 'http' || scheme === 'https') return { kind: 'web', scheme, url };

  if (SCHEME_ALIASES[scheme]) {
    const target = SCHEME_ALIASES[scheme];
    const rest = url.slice(scheme.length + 1).replace(/^\/\//, '');
    // edge://settings is a browser page, not a URL to open: pass real URLs only.
    const mapped = /^https?:\/\//i.test(rest) ? `${target}:${rest}` : `${target}:${url}`;
    return { kind: 'external', scheme: target, url: mapped, aliasOf: scheme };
  }
  if (INTERNAL_ONLY.has(scheme)) return { kind: 'internal', scheme, url };
  if (BLOCKED_SCHEMES.has(scheme)) return { kind: 'blocked', scheme, url };
  return { kind: 'external', scheme, url };
}

// https links that have a desktop app. Only used when that app is installed.
const DEEP_LINKS = [
  {
    scheme: 'msteams',
    test: (u) => /(^|\.)teams\.(microsoft|live)\.com$/i.test(u.hostname) && /^\/l\/(meetup-join|chat|channel|call|team)/i.test(u.pathname),
    build: (u) => 'msteams:' + u.pathname + u.search + u.hash,
  },
  {
    scheme: 'zoommtg',
    test: (u) => /(^|\.)zoom\.us$/i.test(u.hostname) && /^\/j\/\d+/.test(u.pathname),
    build: (u) => {
      const id = /^\/j\/(\d+)/.exec(u.pathname)[1];
      const pwd = u.searchParams.get('pwd');
      return `zoommtg://${u.hostname}/join?action=join&confno=${id}` + (pwd ? `&pwd=${encodeURIComponent(pwd)}` : '');
    },
  },
  {
    scheme: 'spotify',
    test: (u) => /^open\.spotify\.com$/i.test(u.hostname) && /^\/(track|album|artist|playlist|episode|show)\/[A-Za-z0-9]+/.test(u.pathname),
    build: (u) => 'spotify:' + u.pathname.replace(/^\/(?:intl-[a-z-]+\/)?/, '').replace(/\//g, ':'),
  },
  {
    scheme: 'slack',
    test: (u) => /^app\.slack\.com$/i.test(u.hostname) && /^\/client\/[A-Z0-9]+/.test(u.pathname),
    build: (u) => {
      const [, team, channel] = /^\/client\/([A-Z0-9]+)(?:\/([A-Z0-9]+))?/.exec(u.pathname);
      return `slack://channel?team=${team}` + (channel ? `&id=${channel}` : '');
    },
  },
];

// Returns { scheme, url } for a desktop-app equivalent of an https link, or null.
function deepLinkFor(rawUrl) {
  let u;
  try { u = new URL(rawUrl); } catch (_) { return null; }
  if (u.protocol !== 'https:') return null;
  for (const d of DEEP_LINKS) {
    try { if (d.test(u)) return { scheme: d.scheme, url: d.build(u) }; } catch (_) { /* skip */ }
  }
  return null;
}

// Pop-ups that must stay inside the app so OAuth / SSO can finish with the
// service's own cookies. Everything else that opens a new window goes to the browser.
const AUTH_HOSTS = [
  /(^|\.)accounts\.google\.com$/i, /(^|\.)login\.microsoftonline\.com$/i, /(^|\.)login\.live\.com$/i,
  /(^|\.)appleid\.apple\.com$/i, /(^|\.)github\.com$/i, /(^|\.)facebook\.com$/i,
  /(^|\.)okta\.com$/i, /(^|\.)auth0\.com$/i, /(^|\.)slack\.com$/i, /(^|\.)zoom\.us$/i,
];
const AUTH_PATH = /\/(oauth2?|authorize|login|signin|sso|saml|adfs|auth)(\/|$|\?)/i;

function sameSite(a, b) {
  const root = (h) => h.split('.').slice(-2).join('.');
  try { return root(new URL(a).hostname) === root(new URL(b).hostname); } catch (_) { return false; }
}

// The claude-chat (CCC) site shown in a service webview. Its login and device-code links
// must open in the system browser, never inside the app.
const CCC_HOSTS = [];
function hostOf(u) { try { return new URL(u).hostname.toLowerCase(); } catch (_) { return ''; } }
function isCccUrl(url, extra) {
  const h = hostOf(url);
  if (!h) return false;
  return CCC_HOSTS.concat(extra || []).some((x) => String(x).toLowerCase() === h);
}
function sameHost(a, b) { const x = hostOf(a); return !!x && x === hostOf(b); }

// will-navigate inside a CCC webview: leaving the CCC host (other than to itself) goes to the system browser.
function cccLeaves(fromUrl, toUrl, extra) {
  return isCccUrl(fromUrl, extra) && isWebUrl(toUrl) && !sameHost(fromUrl, toUrl);
}

// decide how a new-window request from a service should be handled.
// { url, serviceUrl, features, disposition } -> 'in-app' | 'browser'
function routeWindowOpen({ url, serviceUrl, features, disposition, extraCccHosts }) {
  if (!isWebUrl(url)) return 'browser';
  let host = '';
  try { host = new URL(url).hostname; } catch (_) { return 'browser'; }
  // The claude-chat page: every external link (Microsoft login, device code, docs) goes to the system browser.
  if (isCccUrl(serviceUrl, extraCccHosts) && !sameHost(url, serviceUrl)) return 'browser';
  if (AUTH_HOSTS.some((r) => r.test(host)) || AUTH_PATH.test(url)) return 'in-app';
  if (serviceUrl && sameSite(url, serviceUrl)) return 'in-app';
  if (features && /width=|height=/i.test(features) && disposition !== 'foreground-tab') return 'in-app';
  return 'browser';
}

module.exports = { isCccUrl, cccLeaves, classify, schemeOf, isWebUrl, deepLinkFor, routeWindowOpen, BLOCKED_SCHEMES };
