'use strict';

// Turns a context (exe, title, host, service) into learnable features. Prefixes keep types apart:
// host: tenant: svc: app: tok: bi:   — "teams" in a title and in an app name never collide.

const STOP = new Set(`
de het een van voor met naar op in en of bij als aan dat die dit deze niet ook maar nog uit om te tot wel geen dan zijn was wordt door over onder meer
mijn jouw uw ons onze hun zij wij jij hij het er hier daar nieuw nieuwe alle alles
the and for with from you your this that are was new all not can has have will our out
chrome google edge microsoft firefox brave opera vivaldi windows explorer file files home inbox login logout sign signin settings dashboard overview
page tab untitled search mail outlook teams zoom slack whatsapp rmm ticket tickets admin portal center centre console manage management user users
device devices welcome loading http https www com org net nl untitled document documents map folder download downloads
instellingen snelle wekelijks overleg aanpassing ferdium claude program manager remote desktop verbinding zoeken thema app terminal powershell command prompt installatieprogramma
`.split(/\s+/).filter(Boolean));

// First label that is not a tenant (sits in front of the tenant name or is a generic host role).
const GENERIC_LABELS = new Set(['www', 'app', 'apps', 'portal', 'admin', 'login', 'mail', 'rmm', 'my', 'dashboard', 'console', 'cloud', 'secure', 'api',
  'auth', 'sso', 'id', 'accounts', 'account', 'outlook', 'teams', 'docs', 'drive', 'calendar', 'web', 'client', 'online', 'webmail', 'remote', 'vpn',
  'support', 'help', 'status', 'm', 'mobile', 'eu', 'eu01', 'eu02', 'us', 'cdn', 'static']);
// Services where the first sub-domain label IS the tenant (contoso.sharepoint.com).
const TENANT_PLATFORMS = new Set(['sharepoint.com', 'atlassian.net', 'zendesk.com', 'freshdesk.com', 'halopsa.com', 'service-now.com', 'okta.com',
  'my.salesforce.com', 'force.com', 'azurewebsites.net', 'myshopify.com', 'gripp.com', 'topdesk.net', 'teamleader.eu', 'moneybird.nl', 'exact.com']);
// Shared by every customer: a host on these says nothing about the customer.
const SHARED_DOMAINS = new Set(['google.com', 'microsoft.com', 'microsoftonline.com', 'office.com', 'office365.com', 'live.com', 'outlook.com', 'github.com',
  'youtube.com', 'linkedin.com', 'facebook.com', 'chatgpt.com', 'openai.com', 'claude.ai', 'anthropic.com', 'wikipedia.org', 'stackoverflow.com',
  'whatsapp.com', 'slack.com', 'zoom.us', 'bing.com', 'amazon.com', 'apple.com', 'tweakers.net', 'nu.nl']);
const SECOND_LEVEL = new Set(['co.uk', 'com.au', 'co.nz', 'com.br', 'co.za', 'org.uk']);

function normalize(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

// Ticket numbers like MHM2609 or INC-10442: the letter prefix often belongs to one customer.
const ID_RX = /^([a-z]{2,6})[-_]?\d{3,}$/;

function tokens(title) {
  const out = [];
  for (const raw of normalize(title).split(/[^a-z0-9]+/)) {
    if (raw.length < 3 || /^\d+$/.test(raw) || STOP.has(raw) || /^[0-9a-f]{8,}$/.test(raw)) continue;
    if (/\d/.test(raw) && /[a-z]/.test(raw)) continue;          // identifiers are handled as id: features, not words
    out.push(raw);
  }
  return out;
}

// Two words that really stand next to each other: same segment of the title ("a | b - c"), no word dropped in between.
function bigrams(title) {
  const out = [];
  for (const seg of normalize(title).split(/\s[-–—]\s|[|·•:()\[\]]+/)) {
    const words = seg.split(/[^a-z0-9]+/).filter(Boolean);
    const ok = (w) => w.length >= 3 && !/^\d+$/.test(w) && !STOP.has(w) && !/^[0-9a-f]{8,}$/.test(w) && !(/\d/.test(w) && /[a-z]/.test(w));
    for (let i = 0; i + 1 < words.length; i++) if (ok(words[i]) && ok(words[i + 1]) && words[i] !== words[i + 1]) out.push(words[i] + '_' + words[i + 1]);
  }
  return out;
}

// Words written with a capital in the middle of a title ("Printer storing Initech"): likely proper names.
function properNouns(title) {
  const out = new Set();
  const words = String(title || '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  words.forEach((w, i) => { if (i > 0 && /^\p{Lu}\p{Ll}{2,}/u.test(w)) out.add(normalize(w)); });
  return out;
}

function idPrefixes(title) {
  const out = new Set();
  for (const part of normalize(title).split(/[^a-z0-9_-]+/)) {
    const m = ID_RX.exec(part);
    if (m && !STOP.has(m[1])) out.add(m[1]);
  }
  return [...out];
}

function registrable(host) {
  const l = host.split('.');
  if (l.length <= 2) return { reg: host, sub: [] };
  const two = l.slice(-2).join('.');
  const n = SECOND_LEVEL.has(two) ? 3 : 2;
  return { reg: l.slice(-n).join('.'), sub: l.slice(0, -n) };
}

// Tenant guess from a host: "contoso-admin.sharepoint.com" -> contoso, "portal.acme.nl" -> acme.
function tenantOf(host) {
  if (!host) return '';
  const { reg, sub } = registrable(host);
  const label = (s) => String(s).replace(/-admin$|-my$|-portal$/, '');
  if (TENANT_PLATFORMS.has(reg) || TENANT_PLATFORMS.has(host.split('.').slice(-3).join('.'))) {
    const t = sub.find((s) => !GENERIC_LABELS.has(s));
    return t ? label(t) : '';
  }
  if (SHARED_DOMAINS.has(reg)) return '';
  const own = reg.split('.')[0];
  if (sub.length) {
    const t = sub.find((s) => !GENERIC_LABELS.has(s) && !/^\d+$/.test(s));
    if (t && t.length >= 3) return label(t);
  }
  return own.length >= 3 ? own : '';
}

const cleanHost = (h) => String(h || '').toLowerCase().replace(/^www\./, '');

// Features of one context, deduplicated. ctx = { exe, title, host, service }.
function contextFeatures(ctx) {
  const f = new Set();
  const host = cleanHost(ctx.host);
  if (host) { f.add('host:' + host); const t = tenantOf(host); if (t) f.add('tenant:' + t); }
  if (ctx.service) f.add('svc:' + normalize(ctx.service).trim());
  if (ctx.exe && ctx.exe !== 'unknown') f.add('app:' + normalize(ctx.exe).replace(/\.exe$/, ''));
  for (const p of idPrefixes(ctx.title)) f.add('id:' + p);
  for (const t of tokens(ctx.title)) f.add('tok:' + t);
  for (const b of bigrams(ctx.title)) f.add('bi:' + b);
  return [...f];
}

const typeOf = (feature) => feature.slice(0, feature.indexOf(':'));
const valueOf = (feature) => feature.slice(feature.indexOf(':') + 1);

// One-line human explanation of a feature ("titel bevat "contoso"").
function describe(feature) {
  const v = valueOf(feature);
  switch (typeOf(feature)) {
    case 'tenant': return `omgeving "${v}"`;
    case 'host': return `website ${v}`;
    case 'svc': return `dienst "${v}"`;
    case 'app': return `programma ${v}`;
    case 'id': return `ticketnummers die beginnen met ${v.toUpperCase()}`;
    case 'bi': return `titel bevat "${v.replace('_', ' ')}"`;
    case 'zin': return `titel bevat "${v}"`;
    default: return `titel bevat "${v}"`;
  }
}

// A phrase as words separated by single spaces ("TAB-POS1 Verbonden" -> "tab pos1 verbonden"), for zin: rules.
const phraseKey = (s) => normalize(s).replace(/[^a-z0-9]+/g, ' ').trim();

const ctxKey = (c) => [c.exe || '', c.title || '', cleanHost(c.host), c.service || '', c.hint || ''].join('\u0001');

module.exports = { contextFeatures, phraseKey, tokens, bigrams, idPrefixes, properNouns, tenantOf, cleanHost, typeOf, valueOf, describe, ctxKey, normalize, STOP, SHARED_DOMAINS, registrable };
