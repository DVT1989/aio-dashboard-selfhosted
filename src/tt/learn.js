'use strict';

// The learning layer. Every pattern the app knows is a row in `rule` (feature -> klant, with a weight):
// visible in the UI and undoable. Scoring = sum over features of base weight x specificity x the share
// of that feature's weight that belongs to the klant. No ML package: small data, full control.

const db = require('./db');
const F = require('./features');

const BASE = { tenant: 6, id: 5, zin: 5, host: 4, bi: 3, tok: 2, svc: 1, app: 0.5 };
const T_AUTO = 10;        // score needed to assign automatically
const T_PROPOSE = 4;      // score needed to propose
const MARGIN = 0.35;      // (top - second) / top needed for automatic
const W_CORRECT = 4;      // a manual correction
const W_CONFIRM = 1;      // a confirmed block
const LEARN_TOP = 6;
const NAME_FILLER = new Set(['bv', 'b.v.', 'nv', 'n.v.', 'vof', 'v.o.f.', 'holding', 'groep', 'group', 'nederland', 'netherlands', 'club', 'services', 'service', 'solutions', 'stichting', 'vereniging', 'gemeente', 'de', 'het', 'van', 'en', 'the', 'and', 'it', 'ict', 'b.v']);      // features learned per correction
const MIN_CORPUS_MS = 4 * 3600000;   // below this much tracked time (or fewer days) every feature counts fully
const MIN_CORPUS_DAYS = 3;

class Model {
  constructor() { this.reload(); }

  reload() {
    this._corpus = null;
    this.klanten = new Map();
    this.byName = new Map();
    for (const k of db.all('SELECT * FROM klant')) {
      const o = { ...k, actief: !!k.actief };
      this.klanten.set(o.id, o);
      this.byName.set(o.naam.toLowerCase(), o);
    }
    this.byFeature = new Map();                 // feature -> Map(klantId -> {w, id})
    for (const r of db.all('SELECT * FROM rule WHERE actief = 1')) {
      const k = this.klanten.get(r.klant_id);
      if (!k || !k.actief) continue;
      if (!this.byFeature.has(r.feature)) this.byFeature.set(r.feature, new Map());
      this.byFeature.get(r.feature).set(r.klant_id, { w: r.gewicht, id: r.id });
    }
    // zin: rules (a phrase given by hand, e.g. a device name "tab-pos1") match anywhere in title, host or service
    this.zinnen = [...this.byFeature.keys()].filter((f) => F.typeOf(f) === 'zin').map((f) => ({ f, needle: ' ' + F.phraseKey(F.valueOf(f)) + ' ' })).filter((z) => z.needle.trim());
    this.nKlanten = Math.max(1, [...this.klanten.values()].filter((k) => k.actief).length);
    this.names = [...this.klanten.values()].filter((k) => k.actief && k.soort === 'klant').map((k) => {
      const full = F.normalize(k.naam).replace(/[^a-z0-9]+/g, ' ').trim();
      const words = full.split(' ');
      while (words.length > 1 && NAME_FILLER.has(words[words.length - 1])) words.pop();
      const core = words.join(' ');
      const parts = full.split(' ').filter((w) => w.length >= 3 && !NAME_FILLER.has(w) && !/^\d+$/.test(w));
      return { id: k.id, naam: k.naam, full, core: core !== full && core.length >= 3 ? core : null, parts };
    }).filter((n) => n.full.length >= 3);
  }

  byWindowName(ctx) {
    const hay = ' ' + F.normalize([ctx.title, ctx.host, ctx.service].filter(Boolean).join(' ')).replace(/[^a-z0-9]+/g, ' ') + ' ';
    let best = null;
    for (const n of this.names) {
      let score = 0, hit = '';
      if (hay.includes(' ' + n.full + ' ')) { score = 8; hit = n.naam; }
      else if (n.core && hay.includes(' ' + n.core + ' ')) { score = 7; hit = n.core; }
      else for (const w of n.parts) if (hay.includes(' ' + w + ' ') && 5 > score) { score = 5; hit = w; }
      if (score && (!best || score > best.score || (score === best.score && n.full.length > best.len))) best = { klantId: n.id, score, hit, len: n.full.length };
    }
    return best;
  }

  // How much does this feature tell us? Rare across klanten counts more, and so does rare across ALL your work:
  // a word in half of everything you do (your own company, a tool) says nothing about one customer.
  spec(feature) {
    const n = (this.byFeature.get(feature) || new Map()).size;
    const klantSpec = Math.log((this.nKlanten + 1) / (n + 1)) + 1;
    const share = (this.corpusShare().get(feature) || 0);
    const corp = share <= 0.2 ? 1 : Math.max(0.1, 1 - (share - 0.2) / 0.55);   // a big customer can fill a third of your time; tools and your own company fill more
    return klantSpec * corp;
  }

  // Share of tracked time each feature is present in (last 60 days). Only used once there is enough data,
  // so the first days are not distorted. Cached for 5 minutes.
  corpusShare() {
    if (this._corpus && Date.now() - this._corpusAt < 300000) return this._corpus;
    const out = new Map();
    const rows = db.all(`SELECT exe, title, host, service, hint, date(start_ms / 1000, 'unixepoch', 'localtime') AS d, SUM(end_ms - start_ms) AS ms
                         FROM span WHERE start_ms >= ? GROUP BY exe, title, host, service, hint, d`, Date.now() - 60 * 86400000);
    const days = new Set(rows.map((r) => r.d));
    const total = rows.reduce((n, r) => n + r.ms, 0);
    if (total >= MIN_CORPUS_MS && days.size >= MIN_CORPUS_DAYS) {
      for (const r of rows) for (const f of F.contextFeatures(r)) out.set(f, (out.get(f) || 0) + r.ms / total);
    }
    this._corpus = out; this._corpusAt = Date.now();
    return out;
  }

  klantByName(name) { return this.byName.get(String(name || '').trim().toLowerCase()) || null; }

  // The features of a context plus the hand-made phrases it contains.
  featuresOf(ctx) {
    const out = F.contextFeatures(ctx);
    if (!this.zinnen.length) return out;
    const hay = ' ' + F.phraseKey([ctx.title, ctx.host, ctx.service].filter(Boolean).join(' ')) + ' ';
    for (const z of this.zinnen) if (hay.includes(z.needle)) out.push(z.f);
    return out;
  }

  // ctx = { exe, title, host, service, hint }  ->  { klantId, status, score, top3, reden }
  classify(ctx) {
    if (ctx.hint) {
      const k = this.klantByName(ctx.hint);
      if (k && k.actief) return { klantId: k.id, status: 'auto', score: 100, top3: [{ klantId: k.id, score: 100 }], reden: ctx.service === 'Claude Code' ? 'Claude Code: klant uit het gesprek' : 'vaste klant op de dienst' };
    }
    const scores = new Map();     // klantId -> { score, best, bestScore }
    for (const f of this.featuresOf(ctx)) {
      const m = this.byFeature.get(f);
      if (!m) continue;
      let total = 0;
      for (const v of m.values()) total += v.w;
      const base = (BASE[F.typeOf(f)] || 1) * this.spec(f);
      for (const [kid, v] of m) {
        const part = base * (v.w / (total + 1));
        const s = scores.get(kid) || { score: 0, best: null, bestScore: 0 };
        s.score += part;
        if (part > s.bestScore) { s.best = f; s.bestScore = part; }
        scores.set(kid, s);
      }
    }
    const ranked = [...scores].map(([klantId, s]) => ({ klantId, score: s.score, best: s.best })).sort((a, b) => b.score - a.score);
    const top = ranked[0];
    const top3 = ranked.slice(0, 3).map((r) => ({ klantId: r.klantId, score: Math.round(r.score * 10) / 10 }));
    if (!top || top.score < T_PROPOSE) {
      const g = this.byWindowName(ctx);
      if (g) return { klantId: g.klantId, status: 'voorstel', score: g.score, top3: [{ klantId: g.klantId, score: g.score }, ...top3.filter((t) => t.klantId !== g.klantId)].slice(0, 3), reden: `"${g.hit}" in de venstertitel` };
      return { klantId: null, status: 'onbekend', score: top ? top.score : 0, top3, reden: 'geen herkenning' };
    }
    const margin = (top.score - (ranked[1] ? ranked[1].score : 0)) / top.score;
    const status = top.score >= T_AUTO && margin >= MARGIN ? 'auto' : 'voorstel';
    return { klantId: top.klantId, status, score: Math.round(top.score * 10) / 10, top3, reden: F.describe(top.best) };
  }

  // Learn from a block: contexts = [{ ctx, seconds }]. Strongest features are written as rules (weight +w);
  // the klant the block used to belong to loses a little. Returns the rules that were touched.
  // journal (optional array) receives the exact change per rule, so an undo can take back just this lesson.
  learn(contexts, klantId, weight = W_CORRECT, fromKlantId = null, journal = null) {
    const feats = new Map();   // feature -> seconds seen
    for (const { ctx, seconds } of contexts) for (const f of F.contextFeatures(ctx)) feats.set(f, (feats.get(f) || 0) + seconds);
    const ranked = [...feats].map(([f, secs]) => ({ f, rank: (BASE[F.typeOf(f)] || 1) * this.spec(f) * Math.log(2 + secs) }))
      .filter((x) => F.typeOf(x.f) !== 'app' || feats.size < 3)
      .sort((a, b) => b.rank - a.rank).slice(0, LEARN_TOP);
    const touched = [];
    const RULE = 'SELECT gewicht, actief, bron, gemaakt_ms FROM rule WHERE feature = ? AND klant_id = ?';
    const keys = journal ? ranked.flatMap(({ f }) => [[f, klantId], ...(fromKlantId && fromKlantId !== klantId ? [[f, fromKlantId]] : [])]) : [];
    db.tx(() => {
      const voor = keys.map(([f, k]) => db.one(RULE, f, k));
      for (const { f } of ranked) {
        db.run(`INSERT INTO rule (feature, klant_id, gewicht, actief, bron, gemaakt_ms) VALUES (?, ?, ?, 1, 'geleerd', ?)
                ON CONFLICT(feature, klant_id) DO UPDATE SET gewicht = gewicht + excluded.gewicht, actief = 1`, f, klantId, weight, Date.now());
        touched.push(f);
        if (fromKlantId && fromKlantId !== klantId) {
          db.run('UPDATE rule SET gewicht = MAX(0, gewicht - 1) WHERE feature = ? AND klant_id = ?', f, fromKlantId);
        }
      }
      db.run('DELETE FROM rule WHERE gewicht <= 0');
      keys.forEach(([f, k], i) => {
        const na = db.one(RULE, f, k);
        const delta = (na ? na.gewicht : 0) - (voor[i] ? voor[i].gewicht : 0);
        if (delta || (voor[i] && !voor[i].actief)) journal.push({ feature: f, klant_id: k, delta, voor: voor[i] });
      });
    });
    this.reload();
    return touched;
  }

  // A pattern given by hand ("this term is always klant X").
  addRule(feature, klantId, gewicht = 8, bron = 'handmatig') {
    db.run(`INSERT INTO rule (feature, klant_id, gewicht, actief, bron, gemaakt_ms) VALUES (?, ?, ?, 1, ?, ?)
            ON CONFLICT(feature, klant_id) DO UPDATE SET gewicht = MAX(gewicht, excluded.gewicht), actief = 1`, feature, klantId, gewicht, bron, Date.now());
    this.reload();
  }

  rulesOf(klantId, limit = 10) {
    return db.all('SELECT id, feature, gewicht, actief, bron FROM rule WHERE klant_id = ? ORDER BY actief DESC, gewicht DESC LIMIT ?', klantId, limit)
      .map((r) => ({ id: r.id, zin: F.describe(r.feature), bron: r.bron === 'handmatig' ? 'handmatig' : 'geleerd', actief: !!r.actief }));
  }
}

// Candidate new customers: terms that keep coming back in work nobody could place yet.
const MIN_DAYS = 2;
const MIN_MIN = 20;
const GENERIC_DAY_SHARE = 0.7;     // a term present on this share of all working days is a tool or your own company
const MIN_DAYS_FOR_GENERIC = 5;
// Windows' own windows say nothing about a customer
const SYSTEM_EXE = /^(explorer|lockapp|searchhost|searchapp|shellexperiencehost|startmenuexperiencehost|textinputhost|applicationframehost|dwm|taskmgr|systemsettings|logonui|sihost|runtimebroker|msiexec|setup|aio dashboard setup.*)\.exe$/i;
function suggest(model, { now = Date.now(), days = 60, limit = 12 } = {}) {
  const since = now - days * 86400000;
  const rows = db.all(`SELECT exe, title, host, service, hint, date(start_ms / 1000, 'unixepoch', 'localtime') AS d, SUM(end_ms - start_ms) AS ms
                       FROM span WHERE start_ms >= ? GROUP BY exe, title, host, service, hint, d`, since);
  const ignored = new Set(db.all('SELECT term FROM ignore_term').map((r) => r.term));
  const cand = new Map();       // feature -> { days:Set, secs, titles:Set }
  const workDays = new Set(rows.filter((r) => !SYSTEM_EXE.test(r.exe || '')).map((r) => r.d));
  for (const r of rows) {
    if (SYSTEM_EXE.test(r.exe || '')) continue;
    if (model.classify(r).status !== 'onbekend') continue;
    for (const f of F.contextFeatures(r)) {
      const t = F.typeOf(f);
      if (t !== 'tenant' && t !== 'tok' && t !== 'bi' && t !== 'id') continue;
      if (model.byFeature.has(f) || ignored.has(F.valueOf(f).replace('_', ' '))) continue;
      const c = cand.get(f) || { days: new Set(), secs: 0, titles: new Set(), proper: 0 };
      c.days.add(r.d); c.secs += r.ms / 1000;
      const pn = F.properNouns(r.title);
      if (t === 'tok' ? pn.has(F.valueOf(f)) : t === 'bi' && F.valueOf(f).split('_').some((w) => pn.has(w))) c.proper += r.ms / 1000;
      if (r.title && c.titles.size < 3) c.titles.add(r.title.slice(0, 80));
      cand.set(f, c);
    }
  }
  const list = [];
  for (const [f, c] of cand) {
    const mins = c.secs / 60;
    if (c.days.size < MIN_DAYS || mins < MIN_MIN) continue;
    if (workDays.size >= MIN_DAYS_FOR_GENERIC && c.days.size / workDays.size >= GENERIC_DAY_SHARE) continue;
    const proper = c.proper / c.secs >= 0.5;
    list.push({ f, proper, term: F.typeOf(f) === 'id' ? F.valueOf(f).toUpperCase() + '-tickets' : F.valueOf(f).replace('_', ' '), type: F.typeOf(f), dagen: c.days.size, minuten: Math.round(mins),
      score: Math.log(1 + c.days.size) * Math.log(1 + mins) * (F.typeOf(f) === 'tenant' || F.typeOf(f) === 'id' ? 1.3 : 1) * (proper ? 1.4 : 1), voorbeelden: [...c.titles] });
  }
  // Words that come from the same titles show up with identical days and minutes: keep the most specific one.
  const groups = new Map();
  for (const x of list) {
    const key = x.dagen + ':' + Math.round(x.minuten / 10);
    const g = groups.get(key);
    const rank = (c) => (c.type === 'id' || c.type === 'tenant' ? 1000 : 0) + (c.proper ? 500 : 0) + c.term.length;     // an id prefix or tenant beats loose words
    if (!g || rank(x) > rank(g) || (rank(x) === rank(g) && x.score > g.score)) groups.set(key, x);
  }
  const out = [...groups.values()].sort((a, b) => b.score - a.score).slice(0, limit);
  return out.map(({ f, term, dagen, minuten, voorbeelden }) => ({ term, dagen, minuten, voorbeelden, _feature: f }));
}

module.exports = { Model, suggest, T_AUTO, T_PROPOSE, W_CORRECT, W_CONFIRM };
