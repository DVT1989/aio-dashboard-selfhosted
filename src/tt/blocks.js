'use strict';

// Builds the day's blocks from raw spans. Pure: spans + afk + overrides + a classifier in, blocks out.
//   1. take away the afk overlay            4. absorb short distractions between two blocks of the same klant
//   2. classify every context (cached)      5. glue tiny blocks to a neighbour, merge again
//   3. merge neighbours of the same klant   6. lay manual overrides on top (they always win)

const GAP = 120000;            // merge neighbours up to 2 min apart
const ABSORB = 90000;          // a distraction shorter than this inside the same klant's work disappears
const MIN_BLOCK = 120000;      // shorter blocks are glued to a neighbour (unless clearly another klant)
const STRONG_MIN = 60000;      // a clearly recognised other klant keeps its block from this length
const PAUSE = 20 * 60000;      // afk this long is a break

const UNKNOWN = 'u';

function subtract(start, end, afk) {
  let parts = [[start, end]];
  for (const a of afk) {
    if (a.end_ms <= start || a.start_ms >= end) continue;
    const next = [];
    for (const [s, e] of parts) {
      if (a.end_ms <= s || a.start_ms >= e) { next.push([s, e]); continue; }
      if (a.start_ms > s) next.push([s, a.start_ms]);
      if (a.end_ms < e) next.push([a.end_ms, e]);
    }
    parts = next;
  }
  return parts;
}

const ctxOf = (sp) => ({ exe: sp.exe, title: sp.title, host: sp.host, service: sp.service, hint: sp.hint });
const dur = (r) => r.end - r.start;
const gap = (a, b) => b.start - a.end;

function build({ spans, afk, overrides, classify, from, to }) {
  const cache = new Map();
  const classified = (sp) => {
    const k = [sp.exe, sp.title, sp.host, sp.service, sp.hint].join('\u0001');
    if (!cache.has(k)) cache.set(k, classify(ctxOf(sp)));
    return cache.get(k);
  };

  // 1+2: pieces
  const pieces = [];
  for (const sp of spans) {
    const s0 = Math.max(sp.start_ms, from), e0 = Math.min(sp.end_ms, to);
    if (e0 <= s0) continue;
    for (const [s, e] of subtract(s0, e0, afk)) {
      if (e - s < 1000) continue;
      const cls = classified(sp);
      // unknown work is grouped per AIO service (programs without a service merge), so the inbox stays small but not one giant block
      const unknownKey = UNKNOWN + ':' + (sp.service || '');
      pieces.push({ start: s, end: e, ctx: ctxOf(sp), cls, key: cls.klantId == null ? unknownKey : cls.klantId, device: sp.device || '' });
    }
  }
  pieces.sort((a, b) => a.start - b.start);

  // 3: runs of the same key
  let runs = [];
  for (const p of pieces) {
    const last = runs[runs.length - 1];
    if (last && last.key === p.key && p.start - last.end <= GAP) { last.end = Math.max(last.end, p.end); last.pieces.push(p); }
    else runs.push({ key: p.key, start: p.start, end: p.end, pieces: [p] });
  }
  const join = (a, ...rest) => { for (const r of rest) { a.end = r.end; a.pieces.push(...r.pieces); } return a; };

  // 4: absorb a short run squeezed between two runs of the same klant
  for (let changed = true; changed;) {
    changed = false;
    for (let i = 1; i < runs.length - 1; i++) {
      const [a, r, b] = [runs[i - 1], runs[i], runs[i + 1]];
      if (dur(r) < ABSORB && a.key === b.key && r.key !== a.key && gap(a, r) <= GAP && gap(r, b) <= GAP) {
        runs.splice(i - 1, 3, join(a, r, b));
        changed = true;
        break;
      }
    }
  }

  // 5: glue tiny runs to a neighbour, then merge equal neighbours again
  const isUnknown = (k) => typeof k === 'string';
  const strong = (r) => !isUnknown(r.key) && r.pieces.every((p) => p.cls.status === 'auto') && dur(r) >= STRONG_MIN;
  const out = [];
  for (let i = 0; i < runs.length; i++) {
    const r = runs[i];
    if (dur(r) >= MIN_BLOCK || strong(r)) { out.push(r); continue; }
    const prev = out[out.length - 1];
    if (prev && gap(prev, r) <= GAP) join(prev, r);
    else if (runs[i + 1] && gap(r, runs[i + 1]) <= GAP) { runs[i + 1].start = r.start; runs[i + 1].pieces.unshift(...r.pieces); }
    // else: an isolated moment under the minimum is dropped
  }
  runs = [];
  for (const r of out) {
    const last = runs[runs.length - 1];
    if (last && last.key === r.key && gap(last, r) <= GAP) join(last, r); else runs.push(r);
  }

  // blocks with their status / reason / candidates
  let blocks = runs.map((r) => describe(r));

  // 6: manual overrides win
  const ovs = overrides.filter((o) => o.klant_id != null && o.end_ms > from && o.start_ms < to).sort((a, b) => a.start_ms - b.start_ms);
  if (ovs.length) blocks = blocks.flatMap((b) => applyOverrides(b, ovs));

  const pauzes = afk.filter((a) => (a.reden === 'handmatig' || a.end_ms - a.start_ms >= PAUSE) && a.end_ms > from && a.start_ms < to)
    .map((a) => ({ start: Math.max(a.start_ms, from), end: Math.min(a.end_ms, to), handmatig: a.reden === 'handmatig', open: !!a.open }));
  return { blokken: blocks, pauzes };
}

function aggregate(pieces, start, end) {
  const clip = pieces.map((p) => ({ ...p, s: Math.max(p.start, start), e: Math.min(p.end, end) })).filter((p) => p.e > p.s);
  const wat = new Map(); const titels = new Map(); const plek = new Map();
  for (const p of clip) {
    plek.set(p.device || '', (plek.get(p.device || '') || 0) + (p.e - p.s) / 1000);
    const label = p.ctx.service || String(p.ctx.exe || '').replace(/\.exe$/i, '') || 'onbekend';
    wat.set(label, (wat.get(label) || 0) + (p.e - p.s) / 1000);
    if (p.ctx.title) titels.set(p.ctx.title.slice(0, 90), (titels.get(p.ctx.title.slice(0, 90)) || 0) + (p.e - p.s));
  }
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
  return { clip, wat: top(wat, 5).map(([label, seconds]) => ({ label, seconds: Math.round(seconds) })), titels: top(titels, 5).map(([t]) => t),
    werkplekken: top(plek, 9).map(([device, seconds]) => ({ device, seconds: Math.round(seconds) })) };
}

const isUnknownKey = (k) => typeof k === 'string';

function describe(r) {
  const own = r.pieces.filter((p) => p.key === r.key);
  const basis = own.length ? own : r.pieces;
  const agg = aggregate(r.pieces, r.start, r.end);
  const secsOf = (p) => (p.end - p.start) / 1000;
  const total = basis.reduce((n, p) => n + secsOf(p), 0) || 1;
  const biggest = basis.reduce((a, p) => (secsOf(p) > secsOf(a) ? p : a), basis[0]);
  let status = 'onbekend';
  if (!isUnknownKey(r.key)) status = basis.every((p) => p.cls.status === 'auto') ? 'auto' : 'voorstel';
  // candidates: score per klant, weighted by seconds
  const cand = new Map();
  for (const p of basis) for (const t of p.cls.top3) cand.set(t.klantId, (cand.get(t.klantId) || 0) + t.score * secsOf(p) / total);
  const top3 = [...cand].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([klantId, score]) => ({ klantId, score: Math.round(score * 10) / 10 }));
  return {
    start: r.start, end: r.end, klantId: isUnknownKey(r.key) ? null : r.key, status,
    score: Math.round(basis.reduce((n, p) => n + p.cls.score * secsOf(p), 0) / total * 10) / 10,
    reden: biggest.cls.reden, top3, wat: agg.wat, titels: agg.titels, werkplekken: agg.werkplekken, _pieces: r.pieces,
  };
}

function applyOverrides(b, ovs) {
  const segs = [];
  let cur = b.start;
  for (const o of ovs) {
    if (o.end_ms <= cur || o.start_ms >= b.end) continue;
    const s = Math.max(o.start_ms, cur), e = Math.min(o.end_ms, b.end);
    if (s > cur) segs.push({ ...b, start: cur, end: s });
    segs.push({ ...b, start: s, end: e, klantId: o.klant_id, status: o.bron === 'bevestigd' ? 'bevestigd' : 'handmatig', score: 100,
      reden: o.bron === 'bevestigd' ? 'bevestigd' : 'handmatig toegewezen', top3: [] });
    cur = e;
  }
  if (cur < b.end) segs.push({ ...b, start: cur, end: b.end });
  return segs.map((x) => {
    if (x.start === b.start && x.end === b.end) return x;
    const agg = aggregate(b._pieces, x.start, x.end);
    return { ...x, wat: agg.wat, titels: agg.titels, werkplekken: agg.werkplekken };
  }).filter((x) => x.end - x.start >= 1000);
}

// ---------- after build: time written by hand, a whole day at a klant, and joining neighbours ----------
const lengte = (b) => (b._dur != null ? b._dur : b.end - b.start);

/** The parts of [s, e] that no block in list covers. */
function uncovered(s, e, list) {
  let parts = [[s, e]];
  for (const b of list) parts = parts.flatMap(([a, z]) => (b.end <= a || b.start >= z ? [[a, z]] : [[a, Math.max(a, b.start)], [Math.min(z, b.end), z]].filter(([x, y]) => y > x)));
  return parts;
}
const filler = (start, end, klantId, status, reden, label) => ({
  start, end, klantId, status, score: 100, reden, top3: [], wat: [{ label, seconds: Math.round((end - start) / 1000) }], titels: [], werkplekken: [], _pieces: [],
});
const cutPauses = (pauzes, s, e) => pauzes.flatMap((p) => [[p.start, Math.min(p.end, s)], [Math.max(p.start, e), p.end]].filter(([a, z]) => z > a).map(([start, end]) => ({ start, end })));

/** Time written by hand (override bron 'extra', e.g. a merge or "Tijd schrijven"): counts also where nothing was recorded. */
function addWritten(res, overrides, from, to) {
  for (const o of overrides) {
    if (o.bron !== 'extra' || o.klant_id == null) continue;
    const s = Math.max(o.start_ms, from), e = Math.min(o.end_ms, to);
    if (e <= s) continue;
    for (const [a, z] of uncovered(s, e, res.blokken)) if (z - a >= 1000) res.blokken.push(filler(a, z, o.klant_id, 'handmatig', 'zelf geschreven', 'Zelf geschreven'));
    res.pauzes = cutPauses(res.pauzes, s, e);
  }
  res.blokken.sort((a, b) => a.start - b.start);
  return res;
}

/** A day at a klant: from start to end everything counts for that klant (also the time away from the pc),
 *  except what was assigned by hand to someone else. */
function applyDayKlant(res, d, overrides, from, to) {
  const S = Math.max(d.start_ms, from), E = Math.min(d.end_ms, to);
  if (E <= S) return res;
  const reden = 'hele dag bij deze klant';
  const out = [];
  for (const b of res.blokken) {
    if (b.end <= S || b.start >= E || b.status === 'handmatig' || b.status === 'bevestigd') { out.push(b); continue; }
    if (b.start < S) out.push({ ...b, end: S });
    out.push({ ...b, start: Math.max(b.start, S), end: Math.min(b.end, E), klantId: d.klant_id, status: 'dagklant', score: 100, reden, top3: [] });
    if (b.end > E) out.push({ ...b, start: E });
  }
  const ovs = overrides.filter((o) => o.klant_id != null && o.bron !== 'extra' && o.end_ms > S && o.start_ms < E).sort((a, b) => a.start_ms - b.start_ms);
  for (const [a, z] of uncovered(S, E, out)) {
    if (z - a < 1000) continue;
    const f = filler(a, z, d.klant_id, 'dagklant', reden, 'Bij de klant');
    out.push(...(ovs.length ? applyOverrides(f, ovs) : [f]));
  }
  res.blokken = out.sort((a, b) => a.start - b.start);
  res.pauzes = cutPauses(res.pauzes, S, E);
  return res;
}

/** Neighbours with the same klant that were set by hand or by the day become one block (the time counted stays exact). */
const JOINS = new Set(['handmatig', 'bevestigd', 'dagklant']);
function joinNeighbours(list) {
  const out = [];
  for (const b of list) {
    const p = out[out.length - 1];
    if (p && p.klantId != null && p.klantId === b.klantId && p.status === b.status && JOINS.has(b.status) && b.start - p.end <= GAP && b.start >= p.start) {
      const sum = (xs, key) => { const m = new Map(); for (const x of xs) m.set(x[key], (m.get(x[key]) || 0) + x.seconds); return [...m].sort((q, r) => r[1] - q[1]).map(([k, seconds]) => ({ [key]: k, seconds })); };
      out[out.length - 1] = {
        ...p, end: Math.max(p.end, b.end), _dur: lengte(p) + lengte(b),
        wat: sum([...(p.wat || []), ...(b.wat || [])], 'label').slice(0, 5),
        titels: [...new Set([...(p.titels || []), ...(b.titels || [])])].slice(0, 5),
        werkplekken: sum([...(p.werkplekken || []), ...(b.werkplekken || [])], 'device'),
        _pieces: [...(p._pieces || []), ...(b._pieces || [])],
      };
    } else out.push(b);
  }
  return out;
}

module.exports = { build, GAP, ABSORB, MIN_BLOCK, PAUSE, UNKNOWN, subtract, uncovered, addWritten, applyDayKlant, joinNeighbours, applyOverrides };
