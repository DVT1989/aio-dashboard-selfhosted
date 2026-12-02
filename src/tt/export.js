'use strict';

// Daily summaries as JSON files for the Claude Code skill (no server involved). Same shape the skill's
// script already reads: totals, customers (with services and pages), a timeline, suggestions.

const fs = require('fs');
const path = require('path');
const api = require('./api');
const { call, calls } = api;

const mins = (sec) => Math.round(sec / 60);
const hm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
const KIND = { klant: 'customer', intern: 'internal', prive: 'personal', onbekend: 'unknown' };

function summary(date) {
  const dag = call('dag', { date });
  const per = new Map();
  for (const r of dag.perKlant) per.set(r.klantId, { name: r.naam, kind: KIND[r.soort] || 'customer', minutes: mins(r.seconds), productive_minutes: mins(r.seconds), svc: new Map(), pages: new Map() });
  for (const b of dag.blokken) {
    const p = per.get(b.klantId);
    if (!p) continue;
    for (const w of b.wat) p.svc.set(w.label, (p.svc.get(w.label) || 0) + w.seconds);
    for (const t of b.titels) p.pages.set(t, (p.pages.get(t) || 0) + b.seconds);
  }
  const top = (m, n) => [...m].sort((a, b) => b[1] - a[1]).slice(0, n);
  const customers = [...per.values()].map((p) => ({
    name: p.name, kind: p.kind, minutes: p.minutes, productive_minutes: p.productive_minutes,
    services: top(p.svc, 5).map(([name, s]) => ({ name, minutes: mins(s) })).filter((s) => s.minutes > 0), pages: top(p.pages, 5).map(([t]) => t),
  }));
  const sum = (f) => dag.perKlant.filter(f).reduce((n, r) => n + r.seconds, 0);
  return {
    date, bevestigd: dag.bevestigd,
    totals: { productive_minutes: mins(dag.totaalSeconds), customer_minutes: mins(sum((r) => r.soort === 'klant')), unassigned_minutes: mins(sum((r) => r.klantId === null)) },
    customers,
    timeline: dag.blokken.filter((b) => b.seconds >= 120).map((b) => ({ start: hm(b.start), end: hm(b.end), minutes: mins(b.seconds), customer: b.klantNaam || 'Onbekend', what: b.wat.slice(0, 3).map((w) => w.label).join(', '), status: b.status })),
    aio: { connected: true, services: [] },
    suggested_new_customers: calls.suggesties().items.slice(0, 3).map((s) => s.term),
  };
}

// today every minute, the 14 days before once when missing
function exportAll(dir, { backfill = false } = {}) {
  fs.mkdirSync(dir, { recursive: true });
  const days = backfill ? 15 : 1;
  for (let i = 0; i < days; i++) {
    const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - i);
    const date = api.dateStr(d);
    const file = path.join(dir, `summary-${date}.json`);
    if (i > 0 && fs.existsSync(file)) continue;
    fs.writeFileSync(file + '.tmp', JSON.stringify({ generated: new Date().toISOString(), ...summary(date) }, null, 1));
    fs.renameSync(file + '.tmp', file);
  }
}

module.exports = { exportAll, summary };
