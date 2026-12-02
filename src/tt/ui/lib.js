// Pure helpers zonder DOM: bruikbaar in de browser en in Node-tests.
const MIN = 60000;
const UUR = 3600000;
const pad = (n) => String(n).padStart(2, '0');

/** Seconden -> '2u 15m' / '45m' / '2u'. */
export function fmtDur(sec) {
  const m = Math.round(Math.max(0, sec || 0) / 60);
  const u = Math.floor(m / 60);
  const r = m % 60;
  if (!u) return `${r}m`;
  return r ? `${u}u ${r}m` : `${u}u`;
}

/** Epoch-ms -> '09:10' (lokale tijd). */
export function fmtClock(ms) {
  const d = new Date(ms);
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** Date -> 'YYYY-MM-DD' (lokaal). */
export function dateStr(d) {
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

/** 'YYYY-MM-DD' -> Date op lokale middernacht. */
export function parseDate(s) {
  const [j, m, d] = s.split('-').map(Number);
  return new Date(j, m - 1, d);
}

export function addDays(s, n) {
  const d = parseDate(s);
  d.setDate(d.getDate() + n);
  return dateStr(d);
}

export const dagStart = (s) => parseDate(s).getTime();

/** ISO-weeknummer van een datum. */
export function weekNummer(s) {
  const d = parseDate(s);
  const dag = (d.getDay() + 6) % 7; // ma = 0
  d.setDate(d.getDate() - dag + 3); // donderdag van die week
  const eerste = new Date(d.getFullYear(), 0, 4);
  const eDag = (eerste.getDay() + 6) % 7;
  eerste.setDate(eerste.getDate() - eDag + 3);
  return 1 + Math.round((d - eerste) / (7 * 24 * UUR));
}

function naarUur(ms, omhoog) {
  const d = new Date(ms);
  const heeftRest = d.getMinutes() || d.getSeconds() || d.getMilliseconds();
  d.setMinutes(0, 0, 0);
  return d.getTime() + (omhoog && heeftRest ? UUR : 0);
}

/**
 * Zichtbaar venster van de tijdlijn: eerste blok -30 min t/m laatste blok +30 min,
 * afgerond op hele uren, minimaal minUren breed, binnen de dag.
 * Zonder blokken: 08:00-17:00.
 */
export function tijdvenster(blokken, dag0, minUren = 8) {
  // by the clock, not +24h: a daylight-saving day has 23 or 25 hours
  const op = (uur) => { const d = new Date(dag0); d.setHours(uur, 0, 0, 0); return d.getTime(); };
  if (!blokken.length) return { start: op(8), end: op(17) };
  const dagEind = op(24);
  let start = naarUur(Math.min(...blokken.map((b) => b.start)) - 30 * MIN, false);
  let end = naarUur(Math.max(...blokken.map((b) => b.end)) + 30 * MIN, true);
  start = Math.max(start, dag0);
  end = Math.min(end, dagEind);
  const tekort = minUren * UUR - (end - start);
  if (tekort > 0) {
    end = Math.min(end + tekort, dagEind);
    start = Math.max(dag0, Math.min(start, end - minUren * UUR));
  }
  return { start, end };
}

/** Positie in px van een blok binnen het venster. */
export function blokPositie(blok, venster, pxPerMin, minHoogte = 0) {
  return {
    top: ((blok.start - venster.start) / MIN) * pxPerMin,
    height: Math.max(minHoogte, ((blok.end - blok.start) / MIN) * pxPerMin),
  };
}

/** Pauses that overlap the window, clipped to it (also one that began before it). bron = the pause as it is stored. */
export function pauzesIn(pauzes, venster) {
  return pauzes.filter((p) => p.end > venster.start && p.start < venster.end).map((p) => ({ ...p, start: Math.max(p.start, venster.start), end: Math.min(p.end, venster.end), bron: p }));
}

/** Opmaak: 'streep' (onbekend), 'stip' (voorstel) of 'vol'. */
export function blokPatroon(status) {
  if (status === 'onbekend') return 'leeg';
  if (status === 'auto' || status === 'voorstel') return 'gok';
  return 'vol';
}

/** Kleur van een blok; bij een voorstel zonder klant de kleur van de beste gok. */
export function blokKleur(b) {
  if (b.status === 'onbekend') return null;
  return b.kleur || (b.status === 'voorstel' && b.top3?.[0]?.kleur) || null;
}

export function blokNaam(b) {
  if (b.status === 'onbekend') return 'Onbekend';
  return b.klantNaam || (b.status === 'voorstel' && b.top3?.[0]?.naam) || 'Onbekend';
}

// ---- factuurweergave (Kwartier) ----
const KW = 15 * MIN;
/** Seconds -> billed minutes: whole quarters, rounded up only when more than 2 minutes past one.
 *  Must stay identical to werktijd.kwartierMinuten (the Gripp export); a test checks that. */
export function kwartierMinuten(sec) {
  const m = Math.round(sec / 60);
  const q = Math.floor(m / 15) * 15;
  return m - q <= 2 ? q : q + 15;
}
/** What goes to Gripp: every klant (Intern too), never Privé or unknown time. */
export const naarGripp = (b) => b.klantId != null && b.soort !== 'prive';

/**
 * The day as it is billed: every klant gets exactly kwartierMinuten(its seconds that day) / 15 quarters, the count the
 * Gripp export writes, laid where that klant really worked as far as possible. Quarters go to the klant with the most
 * time in them; a klant that is out of quarters leaves its slot to the next; quarters gained by rounding up land on
 * the nearest free quarter next to the klant's own work. dag = { van, tot } keeps them inside the day.
 */
export function kwartierBlokken(blokken, dag = {}) {
  const lijst = blokken.filter(naarGripp);
  if (!lijst.length) return [];
  const per = new Map();
  for (const b of lijst) { const r = per.get(b.klantId) || { sec: 0, blokken: [] }; r.sec += b.seconds; r.blokken.push(b); per.set(b.klantId, r); }
  for (const r of per.values()) r.over = kwartierMinuten(r.sec) / 15;
  const ov = (b, t) => Math.max(0, Math.min(b.end, t + KW) - Math.max(b.start, t));
  const van = Math.floor(Math.min(...lijst.map((b) => b.start)) / KW) * KW, tot = Math.ceil(Math.max(...lijst.map((b) => b.end)) / KW) * KW;
  const paren = [];
  for (let t = van; t < tot; t += KW) for (const [k, r] of per) { const o = r.blokken.reduce((n, b) => n + ov(b, t), 0); if (o > 0) paren.push({ t, k, o }); }
  paren.sort((a, b) => b.o - a.o || a.t - b.t || a.k - b.k);
  const slot = new Map();
  for (const p of paren) { const r = per.get(p.k); if (r.over > 0 && !slot.has(p.t)) { slot.set(p.t, p.k); r.over--; } }
  // leftovers: nearest free quarter to the klant's own blocks, earliest on a tie
  const lo = dag.van != null ? Math.ceil(dag.van / KW) * KW : van - 8 * 3600000, hi = dag.tot != null ? dag.tot : tot + 8 * 3600000;
  const afstand = (r, t) => Math.min(...r.blokken.map((b) => Math.max(0, b.start - (t + KW), t - b.end)));
  for (const [k, r] of [...per].sort((a, b) => a[1].blokken[0].start - b[1].blokken[0].start)) {
    while (r.over > 0) {
      let beste = null, bd = Infinity;
      for (let t = lo; t + KW <= hi; t += KW) { if (slot.has(t)) continue; const d = afstand(r, t); if (d < bd) { bd = d; beste = t; } }
      if (beste == null) break;   // the day is full: cannot happen with real days (at most 24 hours of work)
      slot.set(beste, k); r.over--;
    }
  }
  const uit = [];
  for (const t of [...slot.keys()].sort((a, b) => a - b)) {
    const k = slot.get(t), r = per.get(k), vorig = uit[uit.length - 1];
    if (vorig && vorig.end === t && vorig.klantId === k) { vorig.end += KW; vorig.seconds += KW / 1000; continue; }
    const basis = r.blokken.reduce((a, b) => (ov(b, t) > ov(a, t) ? b : a), r.blokken[0]);
    uit.push({ ...basis, start: t, end: t + KW, seconds: KW / 1000, kw: true, deel: undefined });
  }
  // what was in it: the klant's work weighted by how much of it falls inside; a quarter gained by rounding shows the klant's day
  for (const b of uit) {
    const r = per.get(b.klantId), wat = new Map();
    const bijdrage = (f) => { for (const x of r.blokken) { const w = f(x); if (w > 0) for (const y of x.wat || []) wat.set(y.label, (wat.get(y.label) || 0) + y.seconds * w); } };
    bijdrage((x) => (Math.min(x.end, b.end) - Math.max(x.start, b.start)) / Math.max(1, x.end - x.start));
    if (!wat.size) bijdrage(() => 1);
    b.wat = [...wat].map(([label, seconds]) => ({ label, seconds: Math.round(seconds) })).sort((p, q) => q.seconds - p.seconds);
  }
  return uit;
}

/** Splits een tekstvak (komma of regel) in unieke, niet-lege woorden. */
export function splitWoorden(tekst) {
  return [...new Set(String(tekst).split(/[,\n]/).map((w) => w.trim()).filter(Boolean))];
}

const fmtLang = new Intl.DateTimeFormat('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' });
const fmtKort = new Intl.DateTimeFormat('nl-NL', { day: 'numeric', month: 'short' });
const fmtDag = new Intl.DateTimeFormat('nl-NL', { weekday: 'short' });
export const datumLang = (s) => fmtLang.format(parseDate(s));
export const datumKort = (s) => fmtKort.format(parseDate(s));
export const dagKort = (s) => fmtDag.format(parseDate(s));
