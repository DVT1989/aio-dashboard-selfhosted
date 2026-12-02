'use strict';

// The calls the screens make. All times are epoch ms, durations seconds.
// Errors are thrown as Error(message) in Dutch; the preload turns them into rejected promises.

const db = require('./db');
const F = require('./features');
const blocks = require('./blocks');
const werktijd = require('./werktijd');
const { Model, suggest, W_CORRECT, W_CONFIRM } = require('./learn');

const state = { model: null, version: 0, capture: null, extensionSetter: null, extensie: null, importer: null, syncer: null, werkplekken: null };
// the last suggestions per database: on the server one process serves every user, each with their own database
const suggestPer = new Map();

// Workplaces (AIO Cloud devices): who recorded what. state.werkplekken = { mine, list: [{ id, name, color }], setColor(id, color) }.
// Local spans have device '' and belong to this workplace.
const GRIJS = '#8A94A6';
function werkplek(id) {
  const w = state.werkplekken;
  if (!w) return { id, naam: id ? 'Andere werkplek' : 'Deze werkplek', kleur: GRIJS, deze: !id };
  const key = id || w.mine;
  const d = (w.list || []).find((x) => x.id === key);
  return { id: key, naam: d ? d.name : (id ? 'Andere werkplek' : 'Deze werkplek'), kleur: d ? d.color : GRIJS, deze: key === w.mine };
}
const model = () => (state.model || (state.model = new Model()));
const bump = () => { state.version++; };

// ---------- helpers ----------
const pad = (n) => String(n).padStart(2, '0');
const dateStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
function parseDate(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(s || ''));
  if (!m) throw new Error('Datum moet JJJJ-MM-DD zijn');
  return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
}
function dayRange(s) {
  const d = parseDate(s);
  const next = new Date(d); next.setDate(next.getDate() + 1);
  return [d.getTime(), next.getTime()];
}
const hoofdVan = (soort) => [...model().klanten.values()].filter((k) => k.soort === soort).sort((a, b) => a.id - b.id)[0];
const isHoofd = (k) => (k.soort === 'intern' || k.soort === 'prive') && hoofdVan(k.soort) && hoofdVan(k.soort).id === k.id;
const soortVan = (k) => k.soort;
const klantJson = (k) => ({ id: k.id, naam: k.naam, soort: soortVan(k), kleur: k.kleur || '#6B7A90', actief: !!k.actief });

/** Several PCs can feed the same database (sync). One person works at one PC at a time, so: take away each PC's own
 *  idle time from its own spans first, then lay all spans on one timeline where overlap is counted once. */
function oneTimeline(spans, afk) {
  if (!spans.some((s) => s.device)) return { spans, afk };
  const afkBy = new Map();
  for (const a of afk) { if (!afkBy.has(a.device)) afkBy.set(a.device, []); afkBy.get(a.device).push(a); }
  const pieces = [];
  for (const sp of spans) for (const [s, e] of blocks.subtract(sp.start_ms, sp.end_ms, afkBy.get(sp.device) || [])) if (e > s) pieces.push({ ...sp, start_ms: s, end_ms: e });
  pieces.sort((a, b) => a.start_ms - b.start_ms);
  let t = -Infinity;
  const active = [];
  for (const p of pieces) {
    if (p.end_ms <= t) continue;
    if (p.start_ms < t) p.start_ms = t;
    t = p.end_ms;
    active.push(p);
  }
  // idle time that no PC was active during (used for the break bars)
  const idle = [];
  for (const a of afk) for (const [s, e] of blocks.subtract(a.start_ms, a.end_ms, active)) if (e > s) idle.push({ start_ms: s, end_ms: e, reden: a.reden, device: '' });
  idle.sort((a, b) => a.start_ms - b.start_ms);
  return { spans: active, afk: idle };
}

/** Manual assignments that overlap (they can after a sync): the newer one wins where they overlap, like setOverride does. */
function effectiveOverrides(list) {
  const sorted = list.slice().sort((a, b) => a.gemaakt_ms - b.gemaakt_ms || a.id - b.id);
  let out = [];
  for (const o of sorted) {
    const next = [];
    for (const x of out) {
      if (x.end_ms <= o.start_ms || x.start_ms >= o.end_ms) { next.push(x); continue; }
      if (x.start_ms < o.start_ms) next.push({ ...x, end_ms: o.start_ms });
      if (x.end_ms > o.end_ms) next.push({ ...x, start_ms: o.end_ms });
    }
    next.push(o);
    out = next;
  }
  return out.sort((a, b) => a.start_ms - b.start_ms);
}

const PAUZE_BRON = new Set(['pauze', 'werk']);
function pauzeLaag(from, to) {
  const lijst = effectiveOverrides(db.all("SELECT * FROM override WHERE bron IN ('pauze', 'werk') AND end_ms > ? AND start_ms < ? ORDER BY start_ms", from, to));
  const open = Number(db.getSettings().pauzeOpen || 0);
  if (open && open < to) lijst.push({ start_ms: open, end_ms: Math.max(open + 60000, Date.now()), bron: 'pauze', open: true });
  return lijst;
}
function load(from, to) {
  const spans = db.all('SELECT * FROM span WHERE start_ms >= ? AND start_ms < ? AND end_ms > ? ORDER BY start_ms', from - 3 * 86400000, to, from);
  const laag = pauzeLaag(from, to);
  const werk = laag.filter((o) => o.bron === 'werk');
  const afk = db.all('SELECT * FROM afk WHERE end_ms > ? AND start_ms < ? ORDER BY start_ms', from, to)
    .flatMap((a) => blocks.subtract(a.start_ms, a.end_ms, werk).filter(([s, e]) => e > s).map(([s, e]) => ({ ...a, start_ms: s, end_ms: e })));
  const overrides = db.all('SELECT * FROM override WHERE end_ms > ? AND start_ms < ? ORDER BY start_ms', from, to).filter((o) => !PAUZE_BRON.has(o.bron) && o.bron !== 'weg');
  const t = oneTimeline(spans, afk);
  const hand = laag.filter((o) => o.bron === 'pauze').map((o) => ({ start_ms: o.start_ms, end_ms: o.end_ms, reden: 'handmatig', open: !!o.open }));
  if (hand.length) t.afk = [...t.afk, ...hand].sort((a, b) => a.start_ms - b.start_ms);
  return { ...t, overrides: effectiveOverrides(overrides) };
}

function compute(from, to) {
  const m = model();
  const data = load(from, to);
  const res = blocks.build({ ...data, classify: (c) => m.classify(c), from, to });
  blocks.addWritten(res, data.overrides, from, to);
  for (const d of db.all('SELECT * FROM dag WHERE klant_id IS NOT NULL AND end_ms > ? AND start_ms < ?', from, to)) blocks.applyDayKlant(res, d, data.overrides, from, to);
  res.blokken = blocks.joinNeighbours(res.blokken);
  // removed by hand: cut those ranges out of every block, whatever made the block (recorded, written, whole day)
  const weg = wegIn(from, to);
  if (weg.length) res.blokken = snijWeg(res.blokken, weg);
  res.weg = weg.map((w) => ({ start: Math.max(w.start_ms, from), end: Math.min(w.end_ms, to) }));
  return res;
}
// take start-end out of the removed stretches (journaled), so that part counts again
function wegUit(j, start, end) {
  for (const o of db.all("SELECT * FROM override WHERE bron = 'weg' AND end_ms > ? AND start_ms < ?", start, end)) {
    db.run('DELETE FROM override WHERE id = ?', o.id);
    j.weg.push({ id: o.id, start_ms: o.start_ms, end_ms: o.end_ms, klant_id: null, bron: 'weg', gemaakt_ms: o.gemaakt_ms });
    const g = o.gemaakt_ms;
    for (const [s, e] of [[o.start_ms, Math.min(o.end_ms, start)], [Math.max(o.start_ms, end), o.end_ms]]) if (e > s) {
      const id = Number(db.run("INSERT INTO override (start_ms, end_ms, klant_id, bron, gemaakt_ms) VALUES (?, ?, NULL, 'weg', ?)", s, e, g).lastInsertRowid);
      j.nieuw.push({ id, start_ms: s, end_ms: e, gemaakt_ms: g });
    }
  }
}
const wegIn = (from, to) => db.all("SELECT * FROM override WHERE bron = 'weg' AND end_ms > ? AND start_ms < ? ORDER BY start_ms", from, to);
function snijWeg(lijst, weg) {
  const uit = [];
  for (const b of lijst) {
    const len = b.end - b.start, dur = b._dur != null ? b._dur : len;
    for (const [s, e] of blocks.subtract(b.start, b.end, weg)) {
      if (e - s < 1000) continue;
      uit.push(s === b.start && e === b.end ? b : { ...b, start: s, end: e, _dur: len > 0 ? Math.round(dur * (e - s) / len) : e - s });
    }
  }
  return uit;
}

/** The klant a call names: klantId, soort intern/prive, or a new klant by name. */
function klantVan({ klantId, soort, nieuweKlant }) {
  const m = model();
  if (nieuweKlant && String(nieuweKlant).trim()) return calls.klantMaken({ naam: nieuweKlant, soort: 'klant' });
  if (soort === 'intern' || soort === 'prive') return klantJson(hoofdVan(soort));
  const k = m.klanten.get(Number(klantId));
  if (!k) throw new Error('Klant niet gevonden');
  return klantJson(k);
}
/** "HH:MM" on a date -> epoch ms */
function opTijd(date, hhmm) {
  const [y, mo, d] = String(date).split('-').map(Number);
  const [hh, mm] = String(hhmm || '').split(':').map(Number);
  if (!y || !(hh >= 0 && hh <= 24) || !(mm >= 0 && mm < 60)) throw new Error('Ongeldige tijd');
  return new Date(y, mo - 1, d, hh, mm).getTime();
}
function dagInfo(date) {
  const r = db.one('SELECT * FROM dag WHERE date = ?', date);
  if (!r) return { notitie: '', klant: null };
  const k = r.klant_id != null ? model().klanten.get(r.klant_id) : null;
  return { notitie: r.notitie || '', klant: k ? { id: k.id, naam: k.naam, kleur: k.kleur || '#6B7A90', start: r.start_ms, end: r.end_ms } : null };
}

function decorate(b) {
  const m = model();
  const k = b.klantId != null ? m.klanten.get(b.klantId) : null;
  return {
    id: 'b' + b.start, start: b.start, end: b.end, seconds: Math.round((b._dur != null ? b._dur : b.end - b.start) / 1000),
    klantId: b.klantId, klantNaam: k ? k.naam : null, soort: k ? k.soort : null, kleur: k ? k.kleur : null,
    status: b.status, score: b.score, reden: b.reden,
    top3: b.top3.map((t) => m.klanten.get(t.klantId) && ({ klantId: t.klantId, naam: m.klanten.get(t.klantId).naam, kleur: m.klanten.get(t.klantId).kleur, score: t.score })).filter(Boolean),
    wat: b.wat, titels: b.titels,
    werkplekken: (b.werkplekken || []).map((w) => ({ ...werkplek(w.device), seconds: w.seconds })),
  };
}

function perKlant(list) {
  const m = model();
  const map = new Map();
  for (const b of list) {
    const k = b.klantId != null ? m.klanten.get(b.klantId) : null;
    const key = k ? k.id : null;
    const r = map.get(key) || { klantId: key, naam: k ? k.naam : 'Onbekend', soort: k ? soortVan(k) : 'onbekend', kleur: k ? k.kleur : '#94A3B8', seconds: 0 };
    r.seconds += b.seconds; map.set(key, r);
  }
  return [...map.values()].sort((a, b) => b.seconds - a.seconds);
}

/** The workplaces seen in a day, for the legend: only worth showing when more than one recorded something. */
function werkplekkenVan(list) {
  const m = new Map();
  for (const b of list) for (const w of b.werkplekken) { const r = m.get(w.id) || { ...w, seconds: 0 }; r.seconds += w.seconds; m.set(w.id, r); }
  return [...m.values()].sort((a, b) => b.seconds - a.seconds);
}

// ---------- descriptions (omschrijving) of a stretch of time, used in the Gripp export ----------
const OMS_MAX = 500;
/** Each description goes to the block it overlaps most; block.omschrijving = the texts joined with '; '. */
function metOmschrijving(list, from, to) {
  const oms = db.all("SELECT start_ms, end_ms, tekst FROM omschrijving WHERE tekst != '' AND end_ms > ? AND start_ms < ? ORDER BY start_ms", from, to);
  const per = new Map();
  for (const o of oms) {
    let best = null, bestOv = 0;
    for (const b of list) { const ov = Math.min(b.end, o.end_ms) - Math.max(b.start, o.start_ms); if (ov > bestOv) { bestOv = ov; best = b; } }
    if (!best) continue;
    const l = per.get(best) || [];
    if (!l.includes(o.tekst)) l.push(o.tekst);
    per.set(best, l);
  }
  for (const b of list) b.omschrijving = (per.get(b) || []).join('; ');
  return list;
}
/** Set (or with tekst '' remove) the description of start-end. A new text replaces the descriptions that lie inside
 *  the stretch; '' removes every description that overlaps it. Rows are never deleted (tekst '' syncs as removal). */
function zetOmschrijving(start, end, tekst) {
  start = Math.round(Number(start)); end = Math.round(Number(end));
  if (!(end > start)) throw new Error('De eindtijd moet na de begintijd liggen');
  tekst = String(tekst == null ? '' : tekst).replace(/\s+/g, ' ').trim().slice(0, OMS_MAX);
  const j = { omschrijvingen: [] };
  const nu = Date.now();
  const put = (s, e, t) => db.run('INSERT INTO omschrijving (start_ms, end_ms, tekst, updated_ms) VALUES (?, ?, ?, ?) ON CONFLICT(start_ms, end_ms) DO UPDATE SET tekst = excluded.tekst, updated_ms = excluded.updated_ms', s, e, t, nu);
  db.tx(() => {
    const weg = tekst
      ? db.all("SELECT start_ms, end_ms, tekst FROM omschrijving WHERE tekst != '' AND start_ms >= ? AND end_ms <= ?", start, end)
      : db.all("SELECT start_ms, end_ms, tekst FROM omschrijving WHERE tekst != '' AND end_ms > ? AND start_ms < ?", start, end);
    for (const o of weg) { if (o.start_ms === start && o.end_ms === end) continue; j.omschrijvingen.push({ start_ms: o.start_ms, end_ms: o.end_ms, voor: o.tekst }); put(o.start_ms, o.end_ms, ''); }
    const ex = db.one('SELECT tekst FROM omschrijving WHERE start_ms = ? AND end_ms = ?', start, end);
    if (ex || tekst) { j.omschrijvingen.push({ start_ms: start, end_ms: end, voor: ex ? ex.tekst : '' }); put(start, end, tekst); }
  });
  return j;
}

// ---------- hand-made rules ----------
const REGEL_TYPE = /^(tenant|id|zin|host|bi|tok|svc|app):\s*(.+)$/;
/** "tab-pos1" -> zin:tab-pos1 (phrase anywhere in title, host or service); "host:portal.x.nl" etc. are taken as they are. */
function regelFeature(zin) {
  const z = String(zin == null ? '' : zin).replace(/\s+/g, ' ').trim().toLowerCase();
  if (!z) throw new Error('Geef een zin (trefwoord) op, bijv. "tab-pos1"');
  if (z.length > 80) throw new Error('De zin is te lang (max. 80 tekens)');
  const m = REGEL_TYPE.exec(z);
  const type = m ? m[1] : 'zin', v = m ? m[2].trim() : z;
  if (F.phraseKey(v).length < 3) throw new Error('De zin moet minstens 3 letters of cijfers hebben');
  return type + ':' + v;
}

const MAX_JOIN_GAP = 60 * 60000;   // merging fills gaps up to an hour
const fmtUur = (ms) => new Date(ms).toTimeString().slice(0, 5);

// ---------- calls ----------
const calls = {
  dag({ date }) {
    const [from, to] = dayRange(date);
    const computed = compute(from, to);
    const { blokken, pauzes } = computed;
    const list = metOmschrijving(blokken.map(decorate), from, to);
    return {
      date, now: Date.now(), totaalSeconds: list.reduce((n, b) => n + b.seconds, 0), bevestigd: !!db.one('SELECT 1 AS x FROM day_confirm WHERE date = ?', date),
      perKlant: perKlant(list), onbekendAantal: list.filter((b) => b.status === 'onbekend').length, blokken: list, pauzes, weg: computed.weg || [],
      werkplekken: werkplekkenVan(list), dag: dagInfo(date),
    };
  },

  week({ date }) {
    const d = parseDate(date);
    const mon = new Date(d); mon.setDate(d.getDate() - ((d.getDay() + 6) % 7));
    const dagen = [], rows = new Map(), totalenPerDag = [];
    for (let i = 0; i < 7; i++) {
      const day = new Date(mon); day.setDate(mon.getDate() + i);
      dagen.push(dateStr(day));
      const [from, to] = dayRange(dateStr(day));
      const list = compute(from, to).blokken.map(decorate);
      totalenPerDag.push(list.reduce((n, b) => n + b.seconds, 0));
      for (const r of perKlant(list)) {
        const row = rows.get(r.klantId) || { klantId: r.klantId, naam: r.naam, soort: r.soort, kleur: r.kleur, perDag: [0, 0, 0, 0, 0, 0, 0], totaal: 0 };
        row.perDag[i] = r.seconds; row.totaal += r.seconds; rows.set(r.klantId, row);
      }
    }
    for (const k of model().klanten.values()) if (k.actief && k.soort === 'klant' && !rows.has(k.id)) rows.set(k.id, { klantId: k.id, naam: k.naam, soort: k.soort, kleur: k.kleur || '#6B7A90', perDag: [0, 0, 0, 0, 0, 0, 0], totaal: 0 });
    const rijen = [...rows.values()].sort((a, b) => (a.klantId === null ? -1 : b.klantId === null ? 1 : b.totaal - a.totaal || a.naam.localeCompare(b.naam)));
    const bevestigd = dagen.map((d) => !!db.one('SELECT 1 AS x FROM day_confirm WHERE date = ?', d));
    return { start: dagen[0], dagen, rijen, totalenPerDag, totaal: totalenPerDag.reduce((n, x) => n + x, 0), bevestigd };
  },

  toewijzen({ start, end, klantId, nieuweKlant, soort, leer = true, omschrijving }) {
    const m = model();
    let klant;
    if (nieuweKlant && String(nieuweKlant).trim()) klant = calls.klantMaken({ naam: nieuweKlant, soort: 'klant' });
    else if (soort === 'intern' || soort === 'prive') klant = klantJson(hoofdVan(soort));
    else klant = klantJson(m.klanten.get(Number(klantId)) || (() => { throw new Error('Klant niet gevonden'); })());
    start = Math.round(start); end = Math.round(end);
    if (!(end > start)) throw new Error('Ongeldig tijdvak');

    // what was in this block, and who did we think it was?
    const { spans, afk } = load(start, end);
    const contexts = [];
    for (const sp of spans) {
      const s = Math.max(sp.start_ms, start), e = Math.min(sp.end_ms, end);
      for (const [a, b] of blocks.subtract(s, e, afk)) if (b > a) contexts.push({ ctx: { exe: sp.exe, title: sp.title, host: sp.host, service: sp.service, hint: sp.hint }, seconds: (b - a) / 1000 });
    }
    const before = compute(start, end).blokken.find((b) => b.klantId != null && b.start < end && b.end > start);
    const ongedaan = { ...setOverride(start, end, klant.id, 'handmatig'), regels: [] };
    const touched = contexts.length && leer !== false ? m.learn(contexts, klant.id, W_CORRECT, before ? before.klantId : null, ongedaan.regels) : [];
    if (omschrijving !== undefined) voegSamen(ongedaan, zetOmschrijving(start, end, omschrijving));
    bump();
    const regels = touched.map((f) => db.one('SELECT id, feature, actief, bron FROM rule WHERE feature = ? AND klant_id = ?', f, klant.id)).filter(Boolean)
      .map((r) => ({ id: r.id, zin: F.describe(r.feature), bron: 'geleerd', actief: !!r.actief }));
    const zinnen = regels.slice(0, 2).map((r) => r.zin);
    return { leerzin: zinnen.length ? `Geleerd: ${zinnen.join(' en ')} → ${klant.naam}` : `Toegewezen aan ${klant.naam}`, regels, ongedaan };
  },

  /** The description of a stretch (start/end epoch ms, or date + van/tot "HH:MM") for the Gripp export; tekst '' removes it. */
  omschrijvingZetten({ start, end, date, van, tot, tekst, omschrijving } = {}) {
    if (start == null && date != null) { start = opTijd(date, van); end = opTijd(date, tot); }
    if (start == null || end == null) throw new Error('Geef start en end (epoch ms) of date met van en tot (HH:MM)');
    const t = tekst !== undefined ? tekst : omschrijving;
    if (t === undefined) throw new Error('Geef tekst op (lege tekst haalt de omschrijving weg)');
    const ongedaan = zetOmschrijving(start, end, t);
    bump();
    const s = Math.round(Number(start)), e = Math.round(Number(end));
    const schoon = String(t).replace(/\s+/g, ' ').trim().slice(0, OMS_MAX);
    return { leerzin: schoon ? `Omschrijving ${fmtUur(s)}–${fmtUur(e)}: ${schoon}` : `Omschrijving ${fmtUur(s)}–${fmtUur(e)} weggehaald`, start: s, end: e, tekst: schoon, ongedaan };
  },

  /** A rule by hand: "this phrase is always klant X" (e.g. a device name). zin "tab-pos1" matches title, host or service. */
  regelMaken({ zin, klantId, soort, nieuweKlant, gewicht } = {}) {
    const feature = regelFeature(zin);
    const g = gewicht == null ? 8 : Number(gewicht);
    if (!(g > 0 && g <= 50)) throw new Error('gewicht moet groter dan 0 en hooguit 50 zijn (standaard 8)');
    const k = klantVan({ klantId, soort, nieuweKlant });
    const RULE = 'SELECT id, gewicht, actief, bron, gemaakt_ms FROM rule WHERE feature = ? AND klant_id = ?';
    const voor = db.one(RULE, feature, k.id);
    model().addRule(feature, k.id, g, 'handmatig');
    const na = db.one(RULE, feature, k.id);
    bump();
    const delta = na.gewicht - (voor ? voor.gewicht : 0);
    const regels = delta || (voor && !voor.actief) ? [{ feature, klant_id: k.id, delta, voor: voor && { gewicht: voor.gewicht, actief: voor.actief, bron: voor.bron, gemaakt_ms: voor.gemaakt_ms } }] : [];
    return { leerzin: `Regel: ${F.describe(feature)} → ${k.naam}`, regel: { id: na.id, klantId: k.id, klant: k.naam, zin: F.describe(feature), feature, gewicht: na.gewicht, bron: na.bron, actief: true }, ongedaan: { regels } };
  },

  /** Undo one action exactly: token = the `ongedaan` any mutating call returned. */
  ongedaan({ token, id, alleen } = {}) {
    let t = token != null ? token : id, entry = null;
    const log = undoLog();
    if (typeof t === 'string' && t) { entry = log.find((x) => x.id === t); if (!entry) throw new Error('Deze wijziging staat niet (meer) in de ongedaan-lijst'); t = entry.token; }
    else if (!t) { entry = log[log.length - 1] || null; if (!entry) throw new Error('Er is niets om ongedaan te maken'); t = entry.token; }
    if (!t || typeof t !== 'object') throw new Error('Er is niets om ongedaan te maken');
    // undone from the screen with the snapshot itself: drop it from the list too, so 'undo the last change' never repeats it
    if (!entry) { const js = JSON.stringify(t); entry = log.find((x) => JSON.stringify(x.token) === js) || null; }
    // alleen: 'regels' undoes only what was learned; the blocks stay as they are
    const deel = alleen === 'regels' ? { regels: t.regels || [] } : t;
    db.tx(() => terugdraaien(deel));
    if (entry) {
      // learning undone only: keep the rest of the entry so the blocks can still be undone later
      const rest = alleen === 'regels' ? { ...entry, token: { ...entry.token, regels: [] } } : null;
      db.setSetting('ongedaanLog', undoLog().map((x) => (x.id === entry.id ? rest : x)).filter(Boolean));
    }
    model().reload(); bump();
    return { leerzin: alleen === 'regels' ? 'Geleerde regels teruggedraaid' : 'Ongedaan gemaakt', ongedaanVan: entry ? { id: entry.id, actie: entry.actie, leerzin: entry.leerzin } : null };
  },
  /** Remove a stretch of time: it counts nowhere (recorded, written or whole-day), shown hatched so it can be put back. */
  tijdWeghalen({ start, end }) {
    start = Math.round(Number(start)); end = Math.round(Number(end));
    if (!(end > start)) throw new Error('De eindtijd moet na de begintijd liggen');
    const j = journaal();
    db.tx(() => {
      // one row for the whole removed stretch: swallow removed rows it touches
      for (const o of db.all("SELECT * FROM override WHERE bron = 'weg' AND end_ms >= ? AND start_ms <= ?", start, end)) {
        db.run('DELETE FROM override WHERE id = ?', o.id);
        j.weg.push({ id: o.id, start_ms: o.start_ms, end_ms: o.end_ms, klant_id: null, bron: 'weg', gemaakt_ms: o.gemaakt_ms });
        start = Math.min(start, o.start_ms); end = Math.max(end, o.end_ms);
      }
      const g = Date.now();
      const id = Number(db.run("INSERT INTO override (start_ms, end_ms, klant_id, bron, gemaakt_ms) VALUES (?, ?, NULL, 'weg', ?)", start, end, g).lastInsertRowid);
      j.nieuw.push({ id, start_ms: start, end_ms: end, gemaakt_ms: g });
    });
    bump();
    return { leerzin: `${fmtUur(start)}–${fmtUur(end)} weggehaald`, ongedaan: j };
  },
  /** Put removed time back (the part of start-end that was removed). */
  wegTerug({ start, end }) {
    start = Math.round(Number(start)); end = Math.round(Number(end));
    const j = journaal();
    db.tx(() => wegUit(j, start, end));
    bump();
    return { leerzin: 'Weer meegeteld', ongedaan: j };
  },
  /** The undo list: newest first, without the snapshots. */
  ongedaanLijst() { return undoLog().slice().reverse().map(({ id, at, actie, leerzin }) => ({ id, at, actie, leerzin })); },
  /** Learned and manual rules, optionally for one klant: id, what it recognises, weight, source, on/off. */
  regels({ klantId, soort, date, zoek, limit = 60 } = {}) {
    const m = model();
    if (klantId == null && (soort === 'intern' || soort === 'prive')) klantId = hoofdVan(soort).id;
    const waar = [], args = [];
    if (klantId != null) { waar.push('klant_id = ?'); args.push(Number(klantId)); }
    if (date && /^\d{4}-\d{2}-\d{2}$/.test(String(date))) {
      // learned or changed on that day
      const [from, to] = dayRange(String(date));
      waar.push('((gemaakt_ms >= ? AND gemaakt_ms < ?) OR (updated_ms >= ? AND updated_ms < ?))'); args.push(from, to, from, to);
    }
    let rows = db.all(`SELECT id, feature, klant_id, gewicht, actief, bron FROM rule ${waar.length ? 'WHERE ' + waar.join(' AND ') : ''} ORDER BY actief DESC, gewicht DESC`, ...args);
    const q = String(zoek || '').trim().toLowerCase();
    if (q) rows = rows.filter((r) => r.feature.toLowerCase().includes(q) || F.describe(r.feature).toLowerCase().includes(q));
    const max = Math.max(1, Math.min(500, Number(limit) || 60));
    return {
      totaal: rows.length, getoond: Math.min(rows.length, max),
      regels: rows.slice(0, max).map((r) => ({ id: r.id, klant: (m.klanten.get(r.klant_id) || {}).naam || null, zin: F.describe(r.feature), gewicht: Math.round(r.gewicht * 10) / 10, bron: r.bron, actief: !!r.actief })),
    };
  },
  /** The older name, still used by the Claude bridge. */
  toewijzingOngedaan(a) { return calls.ongedaan(a); },

  /** The day's note and/or the klant you were at all day (van/tot "HH:MM"); weg: no longer a day at a klant. */
  dagOpslaan({ date, notitie, klantId, soort, nieuweKlant, van, tot, weg }) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date))) throw new Error('Ongeldige datum');
    const voor = db.one('SELECT notitie, klant_id, start_ms, end_ms FROM dag WHERE date = ?', date);
    const ex = voor || { notitie: '', klant_id: null, start_ms: null, end_ms: null };
    const row = { ...ex };
    if (notitie !== undefined) row.notitie = String(notitie).slice(0, 4000);
    if (weg) Object.assign(row, { klant_id: null, start_ms: null, end_ms: null });
    else if (klantId != null || soort || nieuweKlant) {
      const k = klantVan({ klantId, soort, nieuweKlant });
      const s = opTijd(date, van || '08:30'), e = opTijd(date, tot || '17:00');
      if (!(e > s)) throw new Error('De eindtijd moet na de begintijd liggen');
      Object.assign(row, { klant_id: k.id, start_ms: s, end_ms: e });
    }
    db.run('INSERT INTO dag (date, notitie, klant_id, start_ms, end_ms, updated_ms) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(date) DO UPDATE SET notitie = excluded.notitie, klant_id = excluded.klant_id, start_ms = excluded.start_ms, end_ms = excluded.end_ms, updated_ms = excluded.updated_ms',
      date, row.notitie || '', row.klant_id, row.start_ms, row.end_ms, Date.now());
    bump();
    return { ...dagInfo(date), ongedaan: { dag: { date, voor } } };
  },

  /** Write time for a klant by hand (also where nothing was recorded, e.g. on the phone or at a customer). */
  tijdSchrijven({ date, van, tot, klantId, soort, nieuweKlant }) {
    const k = klantVan({ klantId, soort, nieuweKlant });
    const s = opTijd(date, van), e = opTijd(date, tot);
    if (!(e > s)) throw new Error('De eindtijd moet na de begintijd liggen');
    const ongedaan = setOverride(s, e, k.id, 'extra');
    db.tx(() => wegUit(ongedaan, s, e));
    bump();
    return { leerzin: `${fmtUur(s)}–${fmtUur(e)} geschreven op ${k.naam}`, ongedaan };
  },

  exportGripp({ date, alleenBevestigd }) {
    const w = calls.week({ date });
    const m = model();
    const rijen = [];
    for (const dag of w.dagen) {
      if (alleenBevestigd && !db.one('SELECT 1 AS x FROM day_confirm WHERE date = ?', dag)) continue;
      const [from, to] = dayRange(dag);
      const per = new Map();
      for (const b of metOmschrijving(compute(from, to).blokken.map(decorate), from, to)) {
        if (b.klantId == null) continue;
        const k = m.klanten.get(b.klantId);
        if (!k || k.soort === 'prive') continue;
        const r = per.get(k.id) || { klant: k.naam, start: b.start, sec: 0, wat: new Map(), oms: [] };
        r.start = Math.min(r.start, b.start); r.sec += b.seconds;
        for (const o of b.omschrijving ? b.omschrijving.split('; ') : []) if (!r.oms.includes(o)) r.oms.push(o);
        // a described block is covered by its description; the rest still tells what it was by what was open
        if (!b.omschrijving) for (const x of b.wat || []) r.wat.set(x.label, (r.wat.get(x.label) || 0) + x.seconds);
        per.set(k.id, r);
      }
      const lijst = [...per.values()].sort((a, b) => a.start - b.start).map((r) => ({ r, min: werktijd.kwartierMinuten(r.sec) })).filter((x) => x.min);
      if (!lijst.length) continue;
      // Rounded up to quarters the real start times overlap, so the rows follow each other from the day's first start;
      // a long day starts earlier rather than run past 23:59 (an end of "00:00" would be read as the same morning).
      const Q = 900000, laatst = to - 60000;
      const totaal = lijst.reduce((n, x) => n + x.min, 0) * 60000;
      let t = Math.max(from, Math.min(Math.floor(lijst[0].r.start / Q) * Q, Math.floor((laatst - totaal) / Q) * Q));
      for (const { r, min } of lijst) {
        const e = Math.min(t + min * 60000, laatst);
        // your own descriptions first, then the three things the other blocks spent most time in
        const auto = [...r.wat.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([l]) => l).join(', ');
        const oms = [...r.oms, auto].filter(Boolean).join('; ');
        rijen.push({ datum: dag, klant: r.klant, start: fmtUur(t), eind: fmtUur(e), kwartieren: min / 15, uren: min / 60, omschrijving: oms });
        t = e;
      }
    }
    return { rijen };
  },

  pauzeAanpassen({ oudStart, oudEnd, start, end }) {
    start = Math.round(Number(start)); end = Math.round(Number(end));
    if (!(end > start)) throw new Error('De eindtijd moet na de begintijd liggen');
    const open = Number(db.getSettings().pauzeOpen || 0);
    const ongedaan = journaal();
    if (open && Number(oudStart) === open) { db.setSetting('pauzeOpen', 0); ongedaan.pauzeOpen = { voor: open }; }
    voegSamen(ongedaan, setPauzeLaag(Math.round(Number(oudStart)), Math.round(Number(oudEnd)), 'werk'));
    voegSamen(ongedaan, setPauzeLaag(start, end, 'pauze'));
    bump();
    return { leerzin: `Pauze ${fmtUur(start)}–${fmtUur(end)}`, ongedaan };
  },
  pauzeWeg({ start, end }) {
    const open = Number(db.getSettings().pauzeOpen || 0);
    const ongedaan = journaal();
    if (open && Number(start) === open) { db.setSetting('pauzeOpen', 0); ongedaan.pauzeOpen = { voor: open }; }
    voegSamen(ongedaan, setPauzeLaag(Math.round(Number(start)), Math.round(Number(end)), 'werk'));
    bump();
    return { leerzin: `${fmtUur(start)}–${fmtUur(end)} telt weer als werk`, ongedaan };
  },
  pauzeStart({ vanaf } = {}) {
    const voor = Number(db.getSettings().pauzeOpen || 0);
    const s = Math.round(Number(vanaf) || Date.now());
    db.setSetting('pauzeOpen', s);
    bump();
    return { open: s, ongedaan: { pauzeOpen: { voor } } };
  },
  pauzeStop() {
    const s = Number(db.getSettings().pauzeOpen || 0);
    if (!s) return { open: 0 };
    db.setSetting('pauzeOpen', 0);
    const e = Math.max(s + 60000, Date.now());
    const ongedaan = { ...setPauzeLaag(s, e, 'pauze'), pauzeOpen: { voor: s } };
    bump();
    return { open: 0, leerzin: `Pauze ${fmtUur(s)}–${fmtUur(e)} afgesloten`, ongedaan };
  },

  bereikSchrijven({ start, end, klantId, soort, nieuweKlant }) {
    const k = klantVan({ klantId, soort, nieuweKlant });
    start = Math.round(Number(start)); end = Math.round(Number(end));
    if (!(end > start)) throw new Error('Ongeldig tijdvak');
    const ongedaan = setOverride(start, end, k.id, 'extra');
    db.tx(() => wegUit(ongedaan, start, end));
    bump();
    return { leerzin: `${fmtUur(start)}–${fmtUur(end)} geschreven op ${k.naam}`, ongedaan };
  },

  /** The klanten most worked for in the last 14 days. Polled often, so the 13 past days are summed once per day
   *  (a correction there may shift the order a little until tomorrow: fine for shortcuts) and only today follows changes. */
  favorieten() {
    const m = model();
    const nu = new Date(), vandaag = dateStr(nu), key = `${db.dbFile()}|${vandaag}`;
    if (favCache.key !== key) {
      const verleden = new Map();
      for (let i = 13; i >= 1; i--) {
        const [from, to] = dayRange(dateStr(new Date(nu.getFullYear(), nu.getMonth(), nu.getDate() - i)));
        for (const r of perKlant(compute(from, to).blokken.map(decorate))) if (r.klantId != null) verleden.set(r.klantId, (verleden.get(r.klantId) || 0) + r.seconds);
      }
      Object.assign(favCache, { key, verleden, v: -1 });
    }
    if (favCache.v !== state.version) {
      const [from] = dayRange(vandaag);
      favCache.vandaag = perKlant(compute(from, Date.now()).blokken.map(decorate));
      favCache.v = state.version;
    }
    const som = new Map(favCache.verleden);
    for (const r of favCache.vandaag) if (r.klantId != null) som.set(r.klantId, (som.get(r.klantId) || 0) + r.seconds);
    const telling = [...som].sort((a, b) => b[1] - a[1]);
    return { klanten: telling.map(([id]) => m.klanten.get(id)).filter((k) => k && k.actief && k.soort === 'klant').slice(0, 9).map(klantJson) };
  },

  /** Several blocks under one klant. Blocks right after each other (nothing else in between) become one block,
   *  the time between them included (e.g. a phone call FocusTrack saw as something else). */
  samenvoegen({ blokken: lijst, klantId, soort, nieuweKlant, leer = true }) {
    const sel = (lijst || []).map((b) => ({ start: Math.round(b.start), end: Math.round(b.end) })).filter((b) => b.end > b.start).sort((a, b) => a.start - b.start);
    if (sel.length < 2) throw new Error('Kies minstens twee blokken');
    const k = klantVan({ klantId, soort, nieuweKlant });
    const ongedaan = journaal();
    for (const b of sel) voegSamen(ongedaan, calls.toewijzen({ start: b.start, end: b.end, klantId: k.id, leer }).ongedaan);   // learns from each part (unless leer: false)
    // join neighbours into one span when nothing else lies between them and the gap is at most MAX_JOIN_GAP
    // (a call away from the keyboard counts; a lunch break or an afternoon elsewhere does not)
    const [d0, d1] = dayRange(dateStr(new Date(sel[0].start)));
    const isSel = (b) => sel.some((x) => x.start === b.start);
    const others = compute(d0, d1).blokken.filter((b) => !isSel(b) && b.klantId !== k.id);
    const groups = [[sel[0].start, sel[0].end]];
    for (const b of sel.slice(1)) {
      const g = groups[groups.length - 1];
      const between = others.some((o) => o.start < b.start && o.end > g[1]);
      if (!between && b.start - g[1] <= MAX_JOIN_GAP) g[1] = Math.max(g[1], b.end); else groups.push([b.start, b.end]);
    }
    for (const [s, e] of groups) if (sel.filter((b) => b.start >= s && b.end <= e).length > 1) voegSamen(ongedaan, setOverride(s, e, k.id, 'extra'));
    bump();
    const aaneen = groups.length === 1;
    return { aaneen, ongedaan, leerzin: aaneen ? `${sel.length} blokken samengevoegd tot één blok voor ${k.naam}`
      : `${sel.length} blokken toegewezen aan ${k.naam}${groups.length < sel.length ? `, samengevoegd tot ${groups.length} blokken` : ''} (er zat ander werk of een lange pauze tussen)` };
  },

  bevestigDag({ date, leer = true }) {
    const [from, to] = dayRange(date);
    const m = model();
    let n = 0;
    const ongedaan = journaal();
    for (const b of compute(from, to).blokken) {
      if (b.klantId == null || (b.status !== 'auto' && b.status !== 'voorstel')) continue;
      const ctxs = b._pieces.filter((p) => p.key === b.klantId).map((p) => ({ ctx: p.ctx, seconds: (p.end - p.start) / 1000 }));
      voegSamen(ongedaan, setOverride(b.start, b.end, b.klantId, 'bevestigd'));
      if (ctxs.length && leer !== false) m.learn(ctxs, b.klantId, W_CONFIRM, null, ongedaan.regels);
      n++;
    }
    const voorConfirm = db.one('SELECT ms FROM day_confirm WHERE date = ?', date);
    const voorSaved = db.getSettings()['confirmLearned:' + date];
    db.run('INSERT OR REPLACE INTO day_confirm (date, ms) VALUES (?, ?)', date, Date.now());
    // exactly what this confirmation wrote, so undoing it leaves single-block confirmations and other days alone;
    // confirming again (new work came in) adds to what the first confirmation wrote
    const vorig = voorSaved && voorSaved.v === 2 && voorSaved.ongedaan ? voorSaved : null;
    db.setSetting('confirmLearned:' + date, vorig ? { v: 2, n: Number(vorig.n || 0) + n, ongedaan: voegSamen(JSON.parse(JSON.stringify(vorig.ongedaan)), ongedaan) } : { v: 2, n, ongedaan });
    db.run("DELETE FROM tomb WHERE kind = 'confirm' AND key = ?", date);
    // only recent confirmations can sensibly be undone: keep the settings table from growing forever
    const grens = dateStr(new Date(Date.now() - 60 * 86400000));
    for (const r of db.all("SELECT key FROM setting WHERE key LIKE 'confirmLearned:%'")) if (r.key.slice(15) < grens) db.run('DELETE FROM setting WHERE key = ?', r.key);
    bump();
    return { bevestigd: n, ongedaan: { ...ongedaan, bevestig: { date, voor: voorConfirm ? voorConfirm.ms : null, saved: voorSaved === undefined ? null : voorSaved } } };
  },

  bevestigBlok({ start, end, klantId, soort, leer = true }) {
    start = Math.round(Number(start)); end = Math.round(Number(end));
    const [from, to] = dayRange(dateStr(new Date(start)));
    const lijst = compute(from, to).blokken;
    // the block itself, or else the klant that covers most of this time (e.g. a whole day at a klant, times typed by hand)
    const b = lijst.find((x) => x.start === start && x.end === end)
      || lijst.filter((x) => x.klantId != null && x.end > start && x.start < end)
        .sort((p, q) => (Math.min(q.end, end) - Math.max(q.start, start)) - (Math.min(p.end, end) - Math.max(p.start, start)))[0];
    const kid = klantId != null ? Number(klantId) : soort === 'intern' || soort === 'prive' ? klantVan({ soort }).id : b ? b.klantId : null;
    if (kid == null || !(end > start)) throw new Error('Dit blok heeft nog geen klant');
    const ctxs = lijst.filter((x) => x.end > start && x.start < end).flatMap((x) => (x._pieces || []).filter((p) => p.key === kid && p.end > start && p.start < end))
      .map((p) => ({ ctx: p.ctx, seconds: (Math.min(p.end, end) - Math.max(p.start, start)) / 1000 }));
    const ongedaan = setOverride(start, end, kid, 'bevestigd');
    if (ctxs.length && leer !== false) model().learn(ctxs, kid, W_CONFIRM, null, ongedaan.regels);
    bump();
    const k = model().klanten.get(kid);
    return { leerzin: `Bevestigd: ${k ? k.naam : 'klant'}`, ongedaan };
  },

  /** Undo "Dag bevestigen": the blocks are free again (they follow what FocusTrack recognises) and the small lesson is taken back. */
  bevestigingOngedaan({ date }) {
    const [from, to] = dayRange(date);
    const saved = db.getSettings()['confirmLearned:' + date];
    const exact = saved && !Array.isArray(saved) && saved.ongedaan;
    // older versions (and a confirmation made on another PC) did not record what they wrote: then the confirmed blocks inside this day
    const rows = exact ? [] : db.all("SELECT id FROM override WHERE bron = 'bevestigd' AND start_ms >= ? AND end_ms <= ?", from, to);
    db.tx(() => {
      if (exact) terugdraaien(saved.ongedaan);
      for (const r of rows) db.run('DELETE FROM override WHERE id = ?', r.id);
      for (const { k, f } of Array.isArray(saved) ? saved : []) {
        for (const feature of f || []) db.run('UPDATE rule SET gewicht = MAX(0, gewicht - ?) WHERE feature = ? AND klant_id = ?', W_CONFIRM, feature, k);
      }
      db.run('DELETE FROM rule WHERE gewicht <= 0');
      db.run('DELETE FROM day_confirm WHERE date = ?', date);
      db.run("INSERT OR REPLACE INTO tomb (kind, key, ms) VALUES ('confirm', ?, ?)", date, Date.now());
      db.run('DELETE FROM setting WHERE key = ?', 'confirmLearned:' + date);
    });
    state.model = null; bump();
    return { vrijgegeven: exact ? Number(saved.n) || 0 : rows.length };
  },

  /** Older, rougher undo (by time range) for a block without an undo token. Pauses and "was work" stay untouched. */
  ongedaanToewijzing({ start, end }) {
    const mid = Math.round((start + end) / 2);
    const ongedaan = journaal();
    db.tx(() => {
      for (const o of db.all("SELECT * FROM override WHERE bron NOT IN ('pauze', 'werk') AND ((start_ms <= ? AND end_ms >= ?) OR (start_ms >= ? AND end_ms <= ?))", mid, mid, start, end)) {   // also the parts of a joined block
        db.run('DELETE FROM override WHERE id = ?', o.id);
        ongedaan.weg.push({ id: o.id, start_ms: o.start_ms, end_ms: o.end_ms, klant_id: o.klant_id, bron: o.bron, gemaakt_ms: o.gemaakt_ms });
      }
    });
    bump();
    return { ongedaan };
  },

  /** Klanten without totals: for pickers, which must open at once. */
  klantenLijst() {
    return { klanten: [...model().klanten.values()].sort((a, b) => (a.soort === 'klant' ? 0 : 1) - (b.soort === 'klant' ? 0 : 1) || a.naam.localeCompare(b.naam)).map(klantJson) };
  },

  klanten() {
    const m = model();
    const month = monthSeconds();
    return {
      klanten: [...m.klanten.values()].sort((a, b) => (a.soort === 'klant' ? 0 : 1) - (b.soort === 'klant' ? 0 : 1) || a.naam.localeCompare(b.naam))
        .map((k) => ({ ...klantJson(k), secondsMaand: Math.round(month.get(k.id) || 0), regels: m.rulesOf(k.id, 40) })),
    };
  },

  klantMaken({ naam, soort }) {
    naam = String(naam || '').trim();
    if (!naam) throw new Error('Geef de klant een naam');
    const existing = model().klantByName(naam);
    if (existing) return klantJson(existing);
    const n = db.one('SELECT COUNT(*) AS c FROM klant').c;
    const id = Number(db.run('INSERT INTO klant (naam, soort, kleur, gemaakt_ms) VALUES (?, ?, ?, ?)', naam, soort === 'intern' || soort === 'prive' ? soort : 'klant', db.PALETTE[n % db.PALETTE.length], Date.now()).lastInsertRowid);
    model().reload(); bump();
    return klantJson(model().klanten.get(id));
  },

  klantWijzig({ id, naam, kleur, actief }) {
    const k = model().klanten.get(Number(id));
    if (!k) throw new Error('Klant niet gevonden');
    if (naam != null && !String(naam).trim()) throw new Error('Geef de klant een naam');
    if (isHoofd(k) && (naam != null || actief === false)) throw new Error('Intern en Privé kun je niet hernoemen of archiveren');

    const ongedaan = { klant: { id: k.id, naam: k.naam, kleur: k.kleur, actief: !!k.actief } };
    try {
      db.run('UPDATE klant SET naam = ?, kleur = ?, actief = ? WHERE id = ?', naam != null ? String(naam).trim() : k.naam, kleur || k.kleur, actief != null ? Number(!!actief) : Number(k.actief), k.id);
    } catch (_) { throw new Error('Er bestaat al een klant met die naam'); }
    model().reload(); bump();
    return { ...klantJson(model().klanten.get(k.id)), ongedaan };
  },

  regelAan({ id, actief }) {
    const voor = db.one('SELECT id, actief FROM rule WHERE id = ?', id);
    db.run('UPDATE rule SET actief = ? WHERE id = ?', Number(!!actief), id);
    model().reload(); bump();
    return voor ? { ongedaan: { regel: { id: voor.id, actief: !!voor.actief } } } : {};
  },

  suggesties() {
    const lijst = suggest(model());
    suggestPer.set(db.dbFile(), lijst);
    return { items: lijst.map(({ _feature, ...x }) => x) };
  },

  suggestieMaakKlant({ term, naam }) {
    const known = (suggestPer.get(db.dbFile()) || []).find((s) => s.term === term);
    const klant = calls.klantMaken({ naam: String(naam || '').trim() || String(term).replace(/\b\w/g, (c) => c.toUpperCase()), soort: 'klant' });
    const feats = new Set([known && known._feature].filter(Boolean));
    if (!known) feats.add('tok:' + F.normalize(term).replace(/\s+/g, '_'));
    if (known && known._feature.startsWith('tenant:')) feats.add('tok:' + known._feature.slice(7));
    for (const f of feats) model().addRule(f, klant.id, 8, 'geleerd');
    bump();
    return klant;
  },

  suggestieNegeer({ term }) { db.run('INSERT OR IGNORE INTO ignore_term (term) VALUES (?)', String(term).toLowerCase()); return {}; },

  instellingen() {
    const s = db.getSettings();
    return { actief: s.actief !== false, afwezigNaMin: s.afwezigNaMin, verberg: s.verberg || [], extensie: !!s.extensie, extensieStatus: state.extensie ? state.extensie.status() : null, dataMap: require('path').dirname(db.dbFile()), versie: state.version_label || '',
      werktijden: werktijd.van(s), aanwezigApps: s.aanwezigApps || werktijd.AANWEZIG_STANDAARD,
      vraagAfwezig: s.vraagAfwezig ?? 15, herinnering: s.herinnering !== false, herinnerTijd: s.herinnerTijd || '17:30', weekoverzicht: s.weekoverzicht !== false };
  },

  extensieStatus() { return state.extensie ? state.extensie.status() : null; },
  extensieMap() { if (!state.extensie) throw new Error('Dit kan alleen in AIO Dashboard op je pc'); return state.extensie.map(); },

  instellingWijzig(a) {
    if (a.actief !== undefined) db.setSetting('actief', !!a.actief);
    if (a.afwezigNaMin !== undefined) db.setSetting('afwezigNaMin', Math.max(2, Math.min(30, Math.round(Number(a.afwezigNaMin)) || 5)));
    if (a.verberg !== undefined) db.setSetting('verberg', (a.verberg || []).map((w) => String(w).trim()).filter(Boolean));
    if (a.extensie !== undefined) { db.setSetting('extensie', !!a.extensie); if (state.extensionSetter) state.extensionSetter(!!a.extensie); }
    if (a.werktijden !== undefined) db.setSetting('werktijden', werktijd.schoon(a.werktijden));
    if (a.overwerk !== undefined) db.setSetting('overwerkTot', a.overwerk ? werktijd.eindVanDag(Date.now()) : 0);
    if (a.aanwezigApps !== undefined) db.setSetting('aanwezigApps', (a.aanwezigApps || []).map((w) => String(w).trim().toLowerCase().replace(/\.exe$/, '')).filter(Boolean));
    if (a.vraagAfwezig !== undefined) db.setSetting('vraagAfwezig', Math.max(0, Math.min(240, Math.round(Number(a.vraagAfwezig)) || 0)));
    if (a.herinnering !== undefined) db.setSetting('herinnering', !!a.herinnering);
    if (a.herinnerTijd !== undefined) { if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(String(a.herinnerTijd))) throw new Error('Ongeldige tijd'); db.setSetting('herinnerTijd', String(a.herinnerTijd)); }
    if (a.weekoverzicht !== undefined) db.setSetting('weekoverzicht', !!a.weekoverzicht);
    if (state.capture) state.capture.settingsAt = 0;
    return {};
  },

  grippStatus() { return state.gripp ? { beschikbaar: true, ...state.gripp.status() } : { beschikbaar: false }; },
  grippInstellen(a) { if (!state.gripp) throw new Error('Gripp kun je alleen in AIO Dashboard op je pc instellen'); return { beschikbaar: true, ...state.gripp.set(a || {}) }; },
  async grippTest(a) { if (!state.gripp) throw new Error('Gripp kun je alleen in AIO Dashboard op je pc instellen'); return state.gripp.test(a && a.token); },

  importeerOud(a) { if (!state.importer) throw new Error('Importeren is nu niet beschikbaar'); return state.importer(a || {}); },

  wisData() { db.wipe(); state.model = null; favCache.key = ''; monthCache.clear(); bump(); if (state.syncer && state.syncer.wipe) state.syncer.wipe(); return {}; },

  werkplekken() {
    const w = state.werkplekken;
    return { aan: !!w, lijst: w ? (w.list || []).map((d) => ({ ...werkplek(d.id), platform: d.platform || '', laatst: d.last_seen || null })) : [] };
  },
  async werkplekKleur({ id, kleur }) {
    if (!state.werkplekken || !state.werkplekken.setColor) throw new Error('Log eerst in met een AIO-account');
    if (!/^#[0-9a-f]{6}$/i.test(String(kleur))) throw new Error('Ongeldige kleur');
    await state.werkplekken.setColor(String(id), String(kleur));
    return calls.werkplekken();
  },

  syncStatus() { return state.syncer ? state.syncer.status() : { aan: false }; },
  syncNu() { if (!state.syncer) throw new Error('Synchroniseren is nu niet beschikbaar'); return state.syncer.now(); },

  status() {
    const s = state.capture;
    const cur = s && s.current;
    let huidig = null;
    if (cur) {
      const c = model().classify(cur);
      const k = c.klantId != null ? model().klanten.get(c.klantId) : null;
      huidig = { klantNaam: k ? k.naam : null, wat: cur.service || String(cur.exe || '').replace(/\.exe$/i, '') };
    }
    const st = db.getSettings();
    const buiten = !werktijd.binnen(st, Date.now());
    return { registreert: !!(s && s.timer) && st.actief !== false && !buiten, buitenWerktijd: buiten && st.actief !== false, pauzeOpen: Number(st.pauzeOpen || 0), huidig, spans: db.one('SELECT COUNT(*) AS c FROM span').c };
  },
};

// ---------- undo journals ----------
// Every mutating call returns `ongedaan`: exactly what it changed, so `ongedaan` can put it back. The token travels to the
// UI and back (as JSON on the website). weg/nieuw = removed/inserted assignment rows, pweg/pnieuw = the same for the
// pause layer, regels = rule weight changes; dag / bevestig / pauzeOpen / klant / regel = the state before, per kind.
const journaal = () => ({ weg: [], nieuw: [], regels: [], pweg: [], pnieuw: [] });
/** j happened after t: fold it in. A row t inserted and j removed again cancels out (otherwise the undo would bring it back). */
function voegSamen(t, j) {
  if (!j) return t;
  for (const [w, n] of [['weg', 'nieuw'], ['pweg', 'pnieuw']]) {
    t[w] = t[w] || []; t[n] = t[n] || [];
    for (const r of j[w] || []) { const i = r.id != null ? t[n].findIndex((x) => x.id === r.id) : -1; if (i >= 0) t[n].splice(i, 1); else t[w].push(r); }
    t[n].push(...(j[n] || []));
  }
  t.regels = [...(t.regels || []), ...(j.regels || [])];
  if (j.omschrijvingen) t.omschrijvingen = [...(t.omschrijvingen || []), ...j.omschrijvingen];
  for (const k of ['dag', 'bevestig', 'pauzeOpen', 'klant', 'regel']) if (j[k] !== undefined && t[k] === undefined) t[k] = j[k];   // the oldest "before" wins
  return t;
}

// Replace everything an override range covers: older overrides inside it vanish, partially covered ones are trimmed.
function setPauzeLaag(start, end, bron) {
  const j = journaal();
  const ins = (s, e, b, g) => {
    const id = Number(db.run('INSERT INTO override (start_ms, end_ms, klant_id, bron, gemaakt_ms) VALUES (?, ?, NULL, ?, ?)', s, e, b, g).lastInsertRowid);
    j.pnieuw.push({ id, start_ms: s, end_ms: e, gemaakt_ms: g });
  };
  db.tx(() => {
    for (const o of db.all("SELECT * FROM override WHERE bron IN ('pauze', 'werk') AND end_ms > ? AND start_ms < ?", start, end)) {
      db.run('DELETE FROM override WHERE id = ?', o.id);
      j.pweg.push({ id: o.id, start_ms: o.start_ms, end_ms: o.end_ms, bron: o.bron, gemaakt_ms: o.gemaakt_ms });
      if (o.start_ms < start) ins(o.start_ms, start, o.bron, o.gemaakt_ms);
      if (o.end_ms > end) ins(end, o.end_ms, o.bron, o.gemaakt_ms);
    }
    ins(start, end, bron, Date.now());
  });
  return j;
}

/** Returns what it changed ({ weg: removed rows, nieuw: inserted rows }) so terugdraaien can undo exactly that.
 *  Time written by hand (bron 'extra') stays written when it is assigned or confirmed: a 'handmatig' row alone only
 *  re-labels recorded time, so where nothing was recorded the time would vanish. */
function setOverride(start, end, klantId, bron) {
  const j = journaal();
  const ins = (s, e, k, b, g) => {
    const id = Number(db.run('INSERT INTO override (start_ms, end_ms, klant_id, bron, gemaakt_ms) VALUES (?, ?, ?, ?, ?)', s, e, k, b, g).lastInsertRowid);
    j.nieuw.push({ id, start_ms: s, end_ms: e, gemaakt_ms: g });
  };
  db.tx(() => {
    const extra = [];
    for (const o of db.all("SELECT * FROM override WHERE bron NOT IN ('pauze', 'werk', 'weg') AND end_ms > ? AND start_ms < ?", start, end)) {
      db.run('DELETE FROM override WHERE id = ?', o.id);
      j.weg.push({ id: o.id, start_ms: o.start_ms, end_ms: o.end_ms, klant_id: o.klant_id, bron: o.bron, gemaakt_ms: o.gemaakt_ms });
      if (o.start_ms < start) ins(o.start_ms, start, o.klant_id, o.bron, o.gemaakt_ms);
      if (o.end_ms > end) ins(end, o.end_ms, o.klant_id, o.bron, o.gemaakt_ms);
      if (o.bron === 'extra' && bron !== 'extra' && o.klant_id != null) extra.push([Math.max(o.start_ms, start), Math.min(o.end_ms, end)]);
    }
    const nu = Date.now();
    ins(start, end, klantId, bron, nu);
    // inserted after the main row (same clock, higher id): the newer row wins where they overlap, see effectiveOverrides
    for (const [s, e] of extra) if (e > s) ins(s, e, klantId, 'extra', nu);
  });
  return j;
}

/** Undoes one journal (call inside db.tx). Rows are matched on id and content, so a row that changed since is left alone.
 *  A rule only gets its weight change taken back: it is never switched off (unless it was off before the lesson). */
function terugdraaien(t) {
  // gemaakt_ms >= : a row an earlier undo wrote back is one ms newer, but still the row this token made
  for (const [lijst, pauze] of [[t.nieuw, false], [t.pnieuw, true]]) {
    for (const o of lijst || []) {
      db.run(`DELETE FROM override WHERE id = ? AND start_ms = ? AND end_ms = ? AND gemaakt_ms >= ? AND bron ${pauze ? '' : 'NOT '}IN ('pauze', 'werk')`, Number(o.id), Number(o.start_ms), Number(o.end_ms), Number(o.gemaakt_ms));
    }
  }
  for (const [lijst, pauze] of [[t.weg, false], [t.pweg, true]]) {
    for (const o of lijst || []) {
      if (PAUZE_BRON.has(o.bron) !== pauze) continue;
      // the old id when it is free, so an older token that made this row still finds it (undo several steps back);
      // one ms newer than the original: the tomb of the original may already have reached the other PCs
      const id = o.id != null && !db.one('SELECT 1 AS x FROM override WHERE id = ?', Number(o.id)) ? Number(o.id) : null;
      db.run('INSERT INTO override (id, start_ms, end_ms, klant_id, bron, gemaakt_ms) VALUES (?, ?, ?, ?, ?, ?)', id, Number(o.start_ms), Number(o.end_ms), pauze || o.klant_id == null ? null : Number(o.klant_id), String(o.bron || 'handmatig'), Number(o.gemaakt_ms) + 1);
    }
  }
  if (t.pauzeOpen) db.setSetting('pauzeOpen', Number(t.pauzeOpen.voor) || 0);
  if (t.dag && /^\d{4}-\d{2}-\d{2}$/.test(String(t.dag.date))) {
    // never deleted, only written back: a deleted row would come back from the other PCs on the next sync
    const v = t.dag.voor || {};
    db.run('INSERT INTO dag (date, notitie, klant_id, start_ms, end_ms, updated_ms) VALUES (?, ?, ?, ?, ?, ?) ON CONFLICT(date) DO UPDATE SET notitie = excluded.notitie, klant_id = excluded.klant_id, start_ms = excluded.start_ms, end_ms = excluded.end_ms, updated_ms = excluded.updated_ms',
      t.dag.date, String(v.notitie || ''), v.klant_id == null ? null : Number(v.klant_id), v.start_ms == null ? null : Number(v.start_ms), v.end_ms == null ? null : Number(v.end_ms), Date.now());
  }
  if (t.bevestig && /^\d{4}-\d{2}-\d{2}$/.test(String(t.bevestig.date))) {
    const { date, voor, saved } = t.bevestig;
    if (voor == null) {
      db.run('DELETE FROM day_confirm WHERE date = ?', date);
      db.run("INSERT OR REPLACE INTO tomb (kind, key, ms) VALUES ('confirm', ?, ?)", date, Date.now());
    } else db.run('INSERT OR REPLACE INTO day_confirm (date, ms) VALUES (?, ?)', date, Number(voor));
    if (saved != null) db.setSetting('confirmLearned:' + date, saved); else db.run('DELETE FROM setting WHERE key = ?', 'confirmLearned:' + date);
  }
  if (t.klant && db.one('SELECT 1 AS x FROM klant WHERE id = ?', Number(t.klant.id))) {
    try { db.run('UPDATE klant SET naam = ?, kleur = ?, actief = ? WHERE id = ?', String(t.klant.naam), String(t.klant.kleur || ''), Number(!!t.klant.actief), Number(t.klant.id)); } catch (_) { throw new Error('Er bestaat al een klant met die naam'); }
  }
  if (t.regel) db.run('UPDATE rule SET actief = ? WHERE id = ?', Number(!!t.regel.actief), Number(t.regel.id));
  // descriptions: newest first, written back (never deleted, so the undo syncs too)
  for (const o of (t.omschrijvingen || []).slice().reverse()) {
    db.run('INSERT INTO omschrijving (start_ms, end_ms, tekst, updated_ms) VALUES (?, ?, ?, ?) ON CONFLICT(start_ms, end_ms) DO UPDATE SET tekst = excluded.tekst, updated_ms = excluded.updated_ms',
      Number(o.start_ms), Number(o.end_ms), String(o.voor || ''), Date.now());
  }
  // newest lesson first: several changes to one rule then unwind in the order they were made
  for (const r of (t.regels || []).slice().reverse()) {
    const ex = db.one('SELECT id, gewicht, actief FROM rule WHERE feature = ? AND klant_id = ?', String(r.feature), Number(r.klant_id));
    const g = (ex ? ex.gewicht : 0) - Number(r.delta || 0);
    if (ex) {
      if (g <= 0) db.run('DELETE FROM rule WHERE id = ?', ex.id);
      else if (g !== ex.gewicht) db.run('UPDATE rule SET gewicht = ? WHERE id = ?', g, ex.id);
      if (g > 0 && r.voor && !r.voor.actief && ex.actief) db.run('UPDATE rule SET actief = 0 WHERE id = ?', ex.id);
    } else if (g > 0) {
      const k = db.one('SELECT uid FROM klant WHERE id = ?', Number(r.klant_id));
      if (!k) continue;
      const v = r.voor || {};
      db.run('INSERT INTO rule (feature, klant_id, gewicht, actief, bron, gemaakt_ms) VALUES (?, ?, ?, ?, ?, ?)', String(r.feature), Number(r.klant_id), g, v.actief === 0 || v.actief === false ? 0 : 1, v.bron || 'geleerd', v.gemaakt_ms || Date.now());
      db.run("DELETE FROM tomb WHERE kind = 'rule' AND key = ?", `${r.feature}|${k.uid}`);
    }
  }
}

// Seconds per klant this month. Past days are cached until something is learned or corrected.
const monthCache = new Map();
const favCache = { key: '', verleden: new Map(), vandaag: [], v: -1 };
function monthSeconds() {
  const now = new Date();
  const out = new Map();
  for (let d = 1; d <= now.getDate(); d++) {
    const key = `${now.getFullYear()}-${now.getMonth()}-${d}`;
    const isToday = d === now.getDate();
    let rows = monthCache.get(key);
    if (isToday || !rows || rows.v !== state.version) {
      const [from, to] = dayRange(dateStr(new Date(now.getFullYear(), now.getMonth(), d)));
      rows = { v: state.version, list: perKlant(compute(from, to).blokken.map(decorate)) };
      if (!isToday) monthCache.set(key, rows);
    }
    for (const r of rows.list) if (r.klantId != null) out.set(r.klantId, (out.get(r.klantId) || 0) + r.seconds);
  }
  return out;
}

const UNDO_MAX = 50;
const undoLog = () => { const l = db.getSettings().ongedaanLog; return Array.isArray(l) ? l : []; };
/** Keep the undo snapshot of a change under a short id, so a caller (Claude, the UI) only has to pass that id back. */
function bewaarOngedaan(name, r) {
  const id = 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
  const log = undoLog().concat([{ id, at: Date.now(), actie: name, leerzin: r.leerzin || '', token: r.ongedaan }]).slice(-UNDO_MAX);
  db.setSetting('ongedaanLog', log);
  return id;
}

function call(name, args) {
  const fn = calls[name];
  if (!fn) throw new Error('Onbekende opdracht: ' + name);
  const r = fn(args || {});
  if (r && typeof r === 'object' && typeof r.then !== 'function' && r.ongedaan && typeof r.ongedaan === 'object' && name !== 'ongedaan' && name !== 'toewijzingOngedaan') r.ongedaanId = bewaarOngedaan(name, r);
  return r;
}

module.exports = { call, calls, state, model, compute, decorate, perKlant, dayRange, dateStr };
