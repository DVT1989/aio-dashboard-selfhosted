// Nepdata met dezelfde functies als de engine (?mock=1). Alles in geheugen; toewijzen() werkt echt.
import { dateStr, addDays, dagStart, parseDate } from './lib.js';

const MIN = 60000;
let volgId = 100;
const klanten = [
  { id: 1, naam: 'Contoso BV', soort: 'klant', kleur: '#5B8DEF', actief: true },
  { id: 2, naam: 'Fabrikam Logistics', soort: 'klant', kleur: '#E5A23B', actief: true },
  { id: 3, naam: 'Tailwind Traders', soort: 'klant', kleur: '#4FBF9F', actief: true },
  { id: 4, naam: 'Bakkerij De Gouden Ster', soort: 'klant', kleur: '#D96C8C', actief: true },
  { id: 5, naam: 'Intern', soort: 'intern', kleur: '#7A8599', actief: true },
  { id: 6, naam: 'Privé', soort: 'prive', kleur: '#9A8BB5', actief: true },
];
const PALET = ['#8E7CF0', '#E57A5B', '#59B6D9', '#B5C94A'];
const regels = [
  { id: 1, klantId: 1, term: 'contoso', bron: 'geleerd', actief: true },
  { id: 2, klantId: 1, term: 'contoso.sharepoint.com', bron: 'handmatig', actief: true },
  { id: 3, klantId: 2, term: 'fabrikam', bron: 'geleerd', actief: true },
  { id: 4, klantId: 3, term: 'tailwind', bron: 'geleerd', actief: true },
  { id: 5, klantId: 5, term: 'woodgrove portal', bron: 'geleerd', actief: true },
];
const overrides = new Map(); // start-ms -> klantId
const bevestigd = new Set(); // datums
let suggestieLijst = [
  { term: 'northwind', dagen: 4, minuten: 215, voorbeelden: ['Northwind - Exchange admin', 'Northwind VPN gateway', 'Ticket 4411 Northwind'] },
  { term: 'adatum', dagen: 2, minuten: 70, voorbeelden: ['Adatum Corp - Intune', 'RDP adatum-dc01'] },
];
const inst = { actief: true, afwezigNaMin: 10, verberg: ['wachtwoord', 'bankieren'], extensie: false, dataMap: 'C:\\Users\\Jan\\AppData\\Roaming\\AIO Dashboard\\focustrack', versie: '4.0.0-mock' };

// Sjabloon van een dag: [start, einde (min vanaf 00:00), term, klantId, standaardstatus, wat, titels]
const SJABLOON = [
  [530, 605, 'contoso', 1, 'auto', [['Outlook', 1500], ['Microsoft 365 admin', 2400]], ['Contoso - Microsoft 365 admin center', 'Inbox - jan@example.com']],
  [605, 640, 'fabrikam', 2, 'auto', [['Teams', 1200], ['Chrome', 900]], ['Fabrikam Logistics | Teams', 'Fabrikam firewall - FortiGate']],
  [640, 675, 'rdp-srv07', null, 'onbekend', [['Extern bureaublad', 1500], ['PowerShell', 600]], ['srv07 - Remote Desktop', 'Windows PowerShell']],
  [675, 740, 'tailwind', 3, 'auto', [['Intune', 2600], ['Chrome', 1300]], ['Tailwind Traders - Intune', 'Devices - Microsoft Intune']],
  [775, 815, 'vpn', 1, 'voorstel', [['VPN-client', 1400], ['Chrome', 1000]], ['VPN gateway - status', 'Ticket 3082 VPN storing']],
  [815, 850, 'woodgrove portal', 5, 'auto', [['Woodgrove portal', 2100]], ['Woodgrove portal - Offertes']],
  [850, 875, 'printerserver', null, 'onbekend', [['Printbeheer', 900], ['Verkenner', 600]], ['Printserver - Wachtrij', 'D:\\Drivers\\HP']],
  [875, 945, 'fabrikam', 2, 'auto', [['Exchange admin', 2800], ['Outlook', 1400]], ['Fabrikam - Exchange admin center']],
  [945, 980, 'wachtwoord-reset', null, 'onbekend', [['Active Directory', 1300], ['Chrome', 800]], ['Active Directory Users and Computers']],
  [980, 1020, 'contoso', 1, 'auto', [['Outlook', 1200], ['Teams', 1200]], ['Contoso - Teams gesprek', 'Contoso backup rapport']],
];
const PAUZES = [[740, 775]];

const dagnr = (s) => (parseDate(s).getDay() + 6) % 7; // ma = 0
const klantVan = (id) => klanten.find((k) => k.id === id);
const regelZin = (r) => `titel bevat "${r.term}"`;
const rinfo = (r) => ({ id: r.id, zin: regelZin(r), bron: r.bron, actief: r.actief });

// Voorspelling voor een blok: override > regel > sjabloon
function maakBlok(date, rij, i) {
  const [s, e, term, kl, std, wat, titels] = rij;
  const start = dagStart(date) + s * MIN;
  const end = dagStart(date) + e * MIN;
  const top3 = [2, 1, 3].map((id, n) => ({ klantId: id, naam: klantVan(id).naam, kleur: klantVan(id).kleur, score: 8 - n * 2 }));
  if (std === 'voorstel') top3.sort((a, b) => (a.klantId === kl ? -1 : b.klantId === kl ? 1 : 0));
  const b = { id: `${date}-${s}`, start, end, seconds: (e - s) * 60 - 60, klantId: null, klantNaam: null, soort: null, kleur: null, status: 'onbekend', score: 0, reden: '', top3, wat: wat.map(([label, seconds]) => ({ label, seconds })), titels, term };
  const zet = (id, status, reden, score) => {
    const k = klantVan(id);
    Object.assign(b, { klantId: id, klantNaam: k.naam, soort: k.soort, kleur: k.kleur, status, reden, score });
  };
  const regel = regels.find((r) => r.actief && r.term === term);
  if (overrides.has(start)) zet(overrides.get(start), 'handmatig', 'door jou gekozen', 99);
  else if (regel) zet(regel.klantId, bevestigd.has(date) ? 'bevestigd' : 'auto', regelZin(regel), 14);
  else if (std === 'voorstel') zet(kl, bevestigd.has(date) ? 'bevestigd' : 'voorstel', `lijkt op eerdere dagen (${titels[0]})`, 6);
  else if (std === 'auto') zet(kl, 'auto', regelZin({ term }), 12);
  return b;
}

function dagBlokken(date) {
  if (dagnr(date) > 4) return [];
  const n = dagnr(date);
  return SJABLOON.map((r, i) => (date !== dateStr(new Date()) && (n + i) % 5 === 4 ? null : maakBlok(date, r, i))).filter(Boolean);
}

function perKlant(blokken) {
  const m = new Map();
  for (const b of blokken) {
    const k = m.get(b.klantId) || { klantId: b.klantId, naam: b.klantNaam || 'Onbekend', soort: b.soort || 'klant', kleur: b.kleur || '#8A93A3', seconds: 0 };
    k.seconds += b.seconds;
    m.set(b.klantId, k);
  }
  return [...m.values()].sort((a, b) => b.seconds - a.seconds);
}

const fnc = {
  dag({ date }) {
    const blokken = dagBlokken(date);
    return {
      date, now: Date.now(), totaalSeconds: blokken.reduce((t, b) => t + b.seconds, 0), bevestigd: bevestigd.has(date) && blokken.length > 0,
      perKlant: perKlant(blokken), onbekendAantal: blokken.filter((b) => b.status === 'onbekend').length, blokken,
      pauzes: blokken.length ? PAUZES.map(([s, e]) => ({ start: dagStart(date) + s * MIN, end: dagStart(date) + e * MIN })) : [],
    };
  },
  week({ date }) {
    const start = addDays(date, -dagnr(date));
    const dagen = Array.from({ length: 7 }, (_, i) => addDays(start, i));
    const rijen = new Map();
    dagen.forEach((d, i) => {
      for (const k of perKlant(dagBlokken(d))) {
        const r = rijen.get(k.klantId) || { ...k, seconds: undefined, perDag: Array(7).fill(0), totaal: 0 };
        r.perDag[i] += k.seconds;
        r.totaal += k.seconds;
        rijen.set(k.klantId, r);
      }
    });
    const lijst = [...rijen.values()].sort((a, b) => b.totaal - a.totaal);
    const totalenPerDag = dagen.map((_, i) => lijst.reduce((t, r) => t + r.perDag[i], 0));
    return { start, dagen, rijen: lijst, totalenPerDag, totaal: totalenPerDag.reduce((a, b) => a + b, 0) };
  },
  toewijzen({ start, end, klantId, nieuweKlant, soort }) {
    if (nieuweKlant) klantId = fnc.klantMaken({ naam: nieuweKlant }).id;
    else if (soort) klantId = klanten.find((k) => k.soort === soort).id;
    const k = klantVan(klantId);
    if (!k) throw new Error('Kies eerst een klant.');
    const blok = dagBlokken(dateStr(new Date(start))).find((b) => b.start === start);
    overrides.set(start, klantId);
    if (!blok) return { leerzin: `Toegewezen aan ${k.naam}`, regels: [] };
    let r = regels.find((x) => x.term === blok.term);
    if (r) Object.assign(r, { klantId, actief: true });
    else regels.push((r = { id: volgId++, klantId, term: blok.term, bron: 'geleerd', actief: true }));
    return { leerzin: `Voortaan: ${regelZin(r)} → ${k.naam}`, regels: [rinfo(r)] };
  },
  bevestigDag({ date }) {
    bevestigd.add(date);
    return { bevestigd: dagBlokken(date).filter((b) => b.status === 'bevestigd').length };
  },
  ongedaanToewijzing({ start }) { overrides.delete(start); return {}; },
  ongedaan() { return {}; },   // the mock returns no undo tokens, so this is never really needed
  klantenLijst() { return { klanten: klanten.map((k) => ({ ...k })) }; },
  klanten() {
    const nu = new Date();
    const maand = Array.from({ length: nu.getDate() }, (_, i) => dateStr(new Date(nu.getFullYear(), nu.getMonth(), i + 1)));
    const sec = new Map();
    for (const d of maand) for (const k of perKlant(dagBlokken(d))) sec.set(k.klantId, (sec.get(k.klantId) || 0) + k.seconds);
    return { klanten: klanten.map((k) => ({ ...k, secondsMaand: sec.get(k.id) || 0, regels: regels.filter((r) => r.klantId === k.id).map(rinfo) })) };
  },
  klantMaken({ naam, soort }) {
    const schoon = String(naam || '').trim();
    if (!schoon) throw new Error('Vul een naam in.');
    const k = { id: volgId++, naam: schoon, soort: soort || 'klant', kleur: PALET[klanten.length % PALET.length], actief: true };
    klanten.push(k);
    return { ...k };
  },
  klantWijzig({ id, ...rest }) {
    const k = klantVan(id);
    if (!k) throw new Error('Klant niet gevonden.');
    Object.assign(k, rest);
    return { ...k };
  },
  regelAan({ id, actief }) { const r = regels.find((x) => x.id === id); if (r) r.actief = actief; return {}; },
  suggesties() { return { items: suggestieLijst.map((s) => ({ ...s })) }; },
  suggestieMaakKlant({ term, naam }) {
    const k = fnc.klantMaken({ naam: naam || term });
    regels.push({ id: volgId++, klantId: k.id, term, bron: 'handmatig', actief: true });
    suggestieLijst = suggestieLijst.filter((s) => s.term !== term);
    return k;
  },
  suggestieNegeer({ term }) { suggestieLijst = suggestieLijst.filter((s) => s.term !== term); return {}; },
  instellingen() { return { ...inst, verberg: [...inst.verberg] }; },
  instellingWijzig(w) { Object.assign(inst, w); return {}; },
  extensieStatus() { return { aan: inst.extensie, fout: null, laatst: null, browser: '', versie: '' }; },
  extensieMap() { return { map: inst.dataMap + '\\extensie' }; },
  importeerOud() { return { ok: true, spans: 1240, klanten: 3 }; },
  syncStatus() { return { aan: true, map: 'C:\Users\jij\OneDrive\AIO Dashboard\focustrack-sync', ditApparaat: 'PC-KANTOOR', last: Date.now() - 120000, devices: [{ name: 'LAPTOP-THUIS', last: new Date().toISOString() }], errors: [] }; },
  syncNu() { return {}; },
  werkplekken() { return { aan: true, lijst: [{ id: 'a', naam: 'PC-KANTOOR', kleur: '#2B84AE', deze: true, platform: 'win32', laatst: Date.now() }, { id: 'b', naam: 'MacBook', kleur: '#81BB80', deze: false, platform: 'darwin', laatst: Date.now() - 3600000 }] }; },
  werkplekKleur() { return this.werkplekken(); },
  bevestigingOngedaan({ date }) { bevestigd.delete(date); return { vrijgegeven: 0 }; },
  wisData() { overrides.clear(); bevestigd.clear(); return {}; },
  status() { return { registreert: inst.actief, huidig: inst.actief ? { klantNaam: 'Contoso BV', wat: 'Outlook' } : null, spans: 5230 }; },
};

/** Zelfde vorm als window.tt.call: Promise, fouten als Error. */
export async function call(naam, args = {}) {
  if (!fnc[naam]) throw new Error(`Onbekende functie: ${naam}`);
  return structuredClone(fnc[naam](args));
}
