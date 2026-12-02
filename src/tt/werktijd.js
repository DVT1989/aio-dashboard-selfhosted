'use strict';

const AANWEZIG_STANDAARD = ['ms-teams', 'teams', 'zoom', 'webex'];
const STANDAARD = { aan: false, werkdagen: [1, 2, 3, 4, 5], standaard: ['08:00', '18:00'], uitzonderingen: [] };
const TIJD = /^([01]\d|2[0-3]):[0-5]\d$/;
const minuten = (t) => { const [h, m] = String(t).split(':').map(Number); return h * 60 + m; };

function schoon(w) {
  const tijd = (a, b) => TIJD.test(a) && TIJD.test(b) && minuten(b) > minuten(a);
  if (w && Array.isArray(w.werkdagen)) {
    const standaard = Array.isArray(w.standaard) && tijd(w.standaard[0], w.standaard[1]) ? [w.standaard[0], w.standaard[1]] : ['08:00', '18:00'];
    const werkdagen = [...new Set(w.werkdagen.map(Number).filter((d) => d >= 0 && d <= 6))].sort();
    const uitzonderingen = (w.uitzonderingen || []).map((u) => ({ dag: Number(u.dag), van: u.van, tot: u.tot, vrij: !!u.vrij }))
      .filter((u) => u.dag >= 0 && u.dag <= 6 && (u.vrij || tijd(u.van, u.tot)));
    const dagen = {};
    for (const d of werkdagen) dagen[d] = standaard;
    for (const u of uitzonderingen) { if (u.vrij) delete dagen[u.dag]; else dagen[u.dag] = [u.van, u.tot]; }
    return { aan: !!w.aan, werkdagen, standaard, uitzonderingen, dagen };
  }
  const dagen = {};
  for (let d = 0; d < 7; d++) {
    const v = w && w.dagen && w.dagen[d];
    if (Array.isArray(v) && tijd(v[0], v[1])) dagen[d] = [v[0], v[1]];
  }
  const ks = Object.keys(dagen).map(Number);
  const telling = new Map();
  for (const d of ks) { const k = dagen[d].join('-'); telling.set(k, (telling.get(k) || 0) + 1); }
  const meest = [...telling.entries()].sort((a, b) => b[1] - a[1])[0];
  const standaard = meest ? meest[0].split('-') : ['08:00', '18:00'];
  const werkdagen = ks.sort();
  const uitzonderingen = ks.filter((d) => dagen[d].join('-') !== standaard.join('-')).map((d) => ({ dag: d, van: dagen[d][0], tot: dagen[d][1], vrij: false }));
  return { aan: !!(w && w.aan), werkdagen, standaard, uitzonderingen, dagen };
}
const van = (s) => (s && s.werktijden ? schoon(s.werktijden) : schoon(STANDAARD));

function binnen(s, now) {
  const w = van(s);
  if (!w.aan) return true;
  if (Number(s.overwerkTot || 0) > now) return true;
  const d = new Date(now);
  const v = w.dagen[d.getDay()];
  if (!v) return false;
  const m = d.getHours() * 60 + d.getMinutes();
  return m >= minuten(v[0]) && m < minuten(v[1]);
}
const eindVanDag = (now) => { const d = new Date(now); d.setHours(23, 59, 59, 999); return d.getTime(); };

function kwartierMinuten(seconden) {
  const m = Math.round(seconden / 60);
  const q = Math.floor(m / 15) * 15;
  return m - q <= 2 ? q : q + 15;
}

module.exports = { AANWEZIG_STANDAARD, schoon, van, binnen, eindVanDag, kwartierMinuten };
