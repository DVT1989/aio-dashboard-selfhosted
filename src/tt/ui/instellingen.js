// Scherm Instellingen: één kolom met groepen, elke instelling een rij (wat het is links, de bediening rechts).
import { call } from './api.js';
import { h, toast, guard, vervang } from './dom.js';
import { splitWoorden } from './lib.js';

const bewaar = (w) => call('instellingWijzig', w);
const status = () => document.dispatchEvent(new Event('tt:status'));

export async function render(root) {
  const i = await call('instellingen', {});
  const sy = await call('syncStatus', {}).catch(() => ({ aan: false }));
  const wp = await call('werkplekken', {}).catch(() => ({ aan: false, lijst: [] }));
  vervang(root,
    h('div', { class: 'kop' }, h('h1', {}, 'Instellingen')),
    h('div', { class: 'instellingen' },
      i.web ? null : groep('Registratie',
        rij('Registratie', i.actief ? 'Houdt bij aan welk venster en welke dienst je werkt.' : 'Staat op pauze. Eerdere uren blijven staan.',
          schuif(i.actief, async (aan) => { await bewaar({ actief: aan }); status(); toast(aan ? 'Registratie hervat' : 'Registratie gepauzeerd'); return render(root); })),
        rij('Afwezig na', 'Zonder toetsenbord of muis telt de tijd daarna niet mee (2 tot 30 minuten).', afwezig(i)),
        rij('Telt als aanwezig', 'In een gesprek of vergadering in deze apps blijf je aanwezig, ook zonder muis of toetsenbord.', aanwezig(i), true),
        rij('Woorden verbergen', 'Deze woorden worden uit venstertitels weggelaten. Eén per regel of gescheiden door komma’s.', verberg(i), true)),
      i.web ? null : werktijden(root, i),
      i.web ? null : groep('Herinneringen',
        rij('Vraag na afwezigheid', 'Kom je terug na zoveel minuten weg, dan vraagt AIO wat je deed: pauze, klant, intern of privé (0 = nooit).',
          getal(i.vraagAfwezig, 0, 240, async (n) => { await bewaar({ vraagAfwezig: n }); toast('Opgeslagen'); })),
        rij('Dag afronden', 'Op werkdagen een melding op dit tijdstip als er nog blokken openstaan.',
          h('div', { class: 'rij-combi' }, tijdVeld(i.herinnerTijd, async (v) => { await bewaar({ herinnerTijd: v }); toast('Opgeslagen'); }),
            schuif(i.herinnering, async (aan) => { await bewaar({ herinnering: aan }); toast('Opgeslagen'); }))),
        rij('Weekoverzicht', 'Op vrijdag een melding met je uren en welke dagen nog bevestigd moeten worden.',
          schuif(i.weekoverzicht, async (aan) => { await bewaar({ weekoverzicht: aan }); toast('Opgeslagen'); }))),
      synchronisatie(root, sy),
      wp.aan ? werkplekken(root, wp) : null,
      i.web ? groep('Koppelingen', extensieWeb()) : groep('Koppelingen',
        ...extensie(root, i),
        rij('Oude FocusTrack', 'Neem uren en klanten over uit de vorige versie.', importeer())),
      i.web ? h('p', { class: 'gedempt klein' }, 'Registratie, de koppeling met de extensie en gegevens wissen stel je in AIO Dashboard op je pc in.') : wissen(),
      h('p', { class: 'gedempt klein voet' }, `Versie ${i.versie} · Gegevens staan in ${i.dataMap}`)));
}

const groep = (titel, ...rijen) => h('section', { class: 'kaart groep-instel' }, h('h2', {}, titel), h('div', { class: 'rijen-instel' }, ...rijen));

/** One setting: name and explanation on the left, the control on the right (or below it, for a wide control). */
function rij(naam, uitleg, bediening, breed = false) {
  return h('div', { class: 'rij-instel' + (breed ? ' breed' : '') },
    h('div', { class: 'rij-tekst' }, h('div', { class: 'rij-naam' }, naam), uitleg ? h('div', { class: 'rij-uitleg' }, uitleg) : null),
    h('div', { class: 'rij-bediening' }, bediening));
}

const DAGEN = [[1, 'Ma'], [2, 'Di'], [3, 'Wo'], [4, 'Do'], [5, 'Vr'], [6, 'Za'], [0, 'Zo']];
function werktijden(root, i) {
  const w = i.werktijden;
  const rijen = [rij('Werktijden', w.aan ? 'Buiten deze tijden registreert FocusTrack niets.' : 'Registreer alleen binnen vaste tijden.',
    schuif(w.aan, guard(async (aan) => { await bewaar({ werktijden: { ...w, aan } }); status(); toast(aan ? 'Werktijden aan' : 'Werktijden uit'); return render(root); })))];
  if (w.aan) {
    const concept = { werkdagen: new Set(w.werkdagen), van: w.standaard[0], tot: w.standaard[1], uitz: w.uitzonderingen.map((u) => ({ ...u })) };
    const vak = h('div', { class: 'wt-form' });
    const naamVan = (d) => (DAGEN.find((x) => x[0] === d) || [, ''])[1];
    const tijd = (waarde, zet, label) => { const v = h('input', { type: 'time', class: 'veld smal', value: waarde, 'aria-label': label }); v.addEventListener('input', () => zet(v.value)); return v; };
    const teken = () => {
      vak.replaceChildren(
        h('div', { class: 'wt-regel' }, h('span', { class: 'wt-kop' }, 'Werkdagen'),
          h('div', { class: 'wt-chips' }, DAGEN.map(([d, naam]) => h('button', { type: 'button', class: 'wt-chip' + (concept.werkdagen.has(d) ? ' aan' : ''), 'aria-pressed': String(concept.werkdagen.has(d)), on: { click: () => { if (concept.werkdagen.has(d)) concept.werkdagen.delete(d); else concept.werkdagen.add(d); teken(); } } }, naam)))),
        h('div', { class: 'wt-regel' }, h('span', { class: 'wt-kop' }, 'Werktijd'),
          h('div', { class: 'wt-tijden' }, tijd(concept.van, (x) => { concept.van = x; }, 'Van'), h('span', { class: 'gedempt' }, 'tot'), tijd(concept.tot, (x) => { concept.tot = x; }, 'Tot'))),
        h('div', { class: 'wt-regel top' }, h('span', { class: 'wt-kop' }, 'Uitzonderingen'),
          h('div', { class: 'wt-uitz' },
            concept.uitz.map((u, n) => {
              const dag = h('select', { class: 'veld smal', 'aria-label': 'Dag' }, DAGEN.map(([d, naam]) => h('option', { value: String(d), selected: u.dag === d }, naam)));
              dag.addEventListener('change', () => { u.dag = Number(dag.value); });
              const vrij = h('input', { type: 'checkbox', checked: !!u.vrij });
              vrij.addEventListener('change', () => { u.vrij = vrij.checked; teken(); });
              return h('div', { class: 'wt-uitz-rij' }, dag,
                u.vrij ? h('span', { class: 'gedempt wt-vrij' }, 'hele dag vrij') : h('div', { class: 'wt-tijden' }, tijd(u.van, (x) => { u.van = x; }, 'Van'), h('span', { class: 'gedempt' }, 'tot'), tijd(u.tot, (x) => { u.tot = x; }, 'Tot')),
                h('label', { class: 'wt-vrij-k' }, vrij, 'Vrij'),
                h('button', { type: 'button', class: 'knop icoon klein', 'aria-label': 'Uitzondering verwijderen', on: { click: () => { concept.uitz.splice(n, 1); teken(); } } }, '✕'));
            }),
            h('button', { type: 'button', class: 'knop tekst', on: { click: () => { const vrijeDag = [5, 1, 2, 3, 4, 6, 0].find((d) => !concept.uitz.some((u) => u.dag === d)); concept.uitz.push({ dag: vrijeDag ?? 5, van: concept.van, tot: '14:00', vrij: false }); teken(); } } }, '+ Uitzondering toevoegen'))),
        h('div', { class: 'wt-acties' },
          h('span', { class: 'gedempt klein' }, samenvatting()),
          h('button', { type: 'button', class: 'knop primair', on: { click: guard(async () => {
            const nw = { aan: true, werkdagen: [...concept.werkdagen].sort(), standaard: [concept.van, concept.tot], uitzonderingen: concept.uitz.map((u) => ({ dag: u.dag, van: u.van, tot: u.tot, vrij: !!u.vrij })) };
            await bewaar({ werktijden: nw }); status(); toast('Werktijden opgeslagen'); return render(root);
          }) } }, 'Opslaan')));
    };
    const samenvatting = () => {
      const dagen = DAGEN.filter(([d]) => concept.werkdagen.has(d)).map(([, n]) => n);
      return dagen.length ? `${dagen.join(', ')} · ${concept.van}–${concept.tot}${concept.uitz.length ? ` · ${concept.uitz.length} uitzondering${concept.uitz.length === 1 ? '' : 'en'}` : ''}` : 'Geen werkdagen gekozen';
    };
    void naamVan;
    teken();
    rijen.push(vak);
  }
  return groep('Werktijden', ...rijen);
}
const STAPPEN = [
  ['Open de extensiepagina', 'Typ chrome://extensions in de adresbalk (Edge: edge://extensions).'],
  ['Zet de ontwikkelaarsmodus aan', 'De schakelaar staat in Chrome rechtsboven, in Edge links.'],
  ['Kies “Uitgepakte extensie laden”', ''],
];
const stappen = (laatste, ...vooraf) => h('ol', { class: 'ext-stappen' }, [...vooraf, ...STAPPEN, laatste].map(([t, u]) => h('li', {}, h('span', { class: 'rij-naam' }, t), u ? h('span', { class: 'rij-uitleg' }, u) : null)));
const BROWSERNAAM = { edge: 'Edge', opera: 'Opera', chromium: 'Chrome' };
/** What the extension link is doing, in one line. */
export function extensieTekst(s, nu = Date.now()) {
  if (!s || !s.aan) return { tekst: 'Uit', toon: '' };
  if (s.fout) return { tekst: s.fout === 'EADDRINUSE' ? 'Poort 7601 is bezet door een ander programma' : `De koppeling kan niet starten (${s.fout})`, toon: 'fout' };
  if (!s.laatst) return { tekst: 'Wacht op de extensie', toon: 'wacht' };
  const min = Math.floor((nu - s.laatst) / 60000);
  return { tekst: `Gekoppeld met ${BROWSERNAAM[s.browser] || 'browser'} · ${min < 1 ? 'zojuist' : min < 60 ? `${min} min geleden` : `${Math.floor(min / 60)} uur geleden`}`, toon: 'ok' };
}
function extensie(root, i) {
  const regel = h('span', { class: 'ext-status', role: 'status' });
  const zet = (s) => { const t = extensieTekst(s); regel.className = 'ext-status ' + t.toon; if (regel.textContent !== t.tekst) regel.textContent = t.tekst; };
  zet(i.extensieStatus);
  const klok = setInterval(async () => { if (!regel.isConnected) return clearInterval(klok); try { zet(await window.tt.call('extensieStatus', {})); } catch (_) { /* next round */ } }, 3000);
  const uitleg = h('div', { class: 'ext-uitleg', hidden: true }, stappen(['Kies de map die zojuist is geopend', 'AIO houdt de bestanden daar zelf bij. Na een update van AIO herlaad je de extensie op de extensiepagina.']));
  const knop = h('button', { class: 'knop', type: 'button' }, 'Extensie installeren');
  knop.addEventListener('click', guard(async () => {
    const r = await call('extensieMap', {});
    if (!i.extensie) { await bewaar({ extensie: true }); i.extensie = true; sch.querySelector('input').checked = true; sch.title = 'Aan'; }
    uitleg.replaceChildren(uitleg.firstChild, h('code', { class: 'pad' }, r.map));
    uitleg.hidden = false;
    zet(await call('extensieStatus', {}));
  }));
  const sch = schuif(i.extensie, async (aan) => { await bewaar({ extensie: aan }); i.extensie = aan; zet(await call('extensieStatus', {})); toast('Opgeslagen'); });
  return [
    rij('Browser-extensie', 'Herkent klanten aan de website in Chrome en Edge. Alleen het adres van de site (bijv. https://voorbeeld.nl) gaat naar AIO op deze pc.', h('div', { class: 'rij-combi' }, knop, sch)),
    h('div', { class: 'rij-instel breed ext' }, regel, uitleg)];
}
function extensieWeb() {
  return h('div', { class: 'rij-instel' },
    h('div', { class: 'rij-tekst' }, h('div', { class: 'rij-naam' }, 'Browser-extensie'), h('div', { class: 'rij-uitleg' }, 'Herkent klanten aan de website in Chrome en Edge. Werkt samen met AIO Dashboard op dezelfde pc; zet daar bij FocusTrack › Instellingen de browser-extensie aan.')),
    h('div', { class: 'rij-bediening' }, h('a', { class: 'knop', href: '/focustrack/extensie.zip', download: 'focustrack-extensie.zip' }, 'Downloaden')),
    h('div', { class: 'ext-uitleg' }, stappen(['Kies de uitgepakte map', 'Laat de map daarna staan: de browser laadt de extensie daaruit.'], ['Pak het zip-bestand uit', 'Zet de map op een vaste plek, bijvoorbeeld in Documenten.'])));
}
function aanwezig(i) {
  const veld = h('input', { type: 'text', class: 'veld', value: i.aanwezigApps.join(', '), placeholder: 'ms-teams, zoom', 'aria-label': 'Apps die als aanwezig tellen' });
  veld.addEventListener('change', guard(async () => { await bewaar({ aanwezigApps: splitWoorden(veld.value) }); toast('Opgeslagen'); }));
  return veld;
}

function getal(waarde, min, max, onChange) {
  const veld = h('input', { type: 'number', class: 'veld smal', min: String(min), max: String(max), value: String(waarde) });
  veld.addEventListener('change', guard(async () => { const n = Math.min(max, Math.max(min, Math.round(Number(veld.value)) || 0)); veld.value = String(n); await onChange(n); }));
  return h('label', { class: 'regel-veld' }, veld, h('span', { class: 'gedempt' }, 'min'));
}
function tijdVeld(waarde, onChange) {
  const veld = h('input', { type: 'time', class: 'veld smal', value: waarde, 'aria-label': 'Tijdstip' });
  veld.addEventListener('change', guard(async () => { if (veld.value) await onChange(veld.value); }));
  return veld;
}

function schuif(aan, onChange) {
  return h('label', { class: 'schakel', title: aan ? 'Aan' : 'Uit' },
    h('input', { type: 'checkbox', role: 'switch', checked: aan, on: { change: guard((e) => onChange(e.target.checked)) } }),
    h('span', { class: 'schuif', 'aria-hidden': 'true' }));
}

function afwezig(i) {
  const veld = h('input', { type: 'number', class: 'veld smal', min: '2', max: '30', value: String(i.afwezigNaMin), 'aria-label': 'Afwezig na (minuten)' });
  veld.addEventListener('change', guard(async () => {
    const n = Math.min(30, Math.max(2, Math.round(Number(veld.value)) || 10));
    veld.value = String(n);
    await bewaar({ afwezigNaMin: n });
    toast('Opgeslagen');
  }));
  return h('label', { class: 'regel-veld' }, veld, h('span', { class: 'gedempt' }, 'min'));
}

function verberg(i) {
  const veld = h('textarea', { class: 'veld', rows: '2', 'aria-label': 'Woorden verbergen in titels', placeholder: 'bijv. wachtwoord, bankieren', value: i.verberg.join('\n') });
  veld.addEventListener('change', guard(async () => { await bewaar({ verberg: splitWoorden(veld.value) }); toast('Opgeslagen'); }));
  return veld;
}

function importeer() {
  const knop = h('button', { class: 'knop', type: 'button' }, 'Importeren');
  knop.addEventListener('click', guard(async () => {
    knop.disabled = true;
    try {
      const r = await call('importeerOud', {});
      if (r.canceled) return;
      if (!r.ok) return toast(r.error || 'Importeren is niet gelukt.', { fout: true });
      toast(`Overgenomen: ${r.spans ?? 0} registraties en ${r.klanten ?? 0} klanten`);
    } finally { knop.disabled = false; }
  }));
  return knop;
}

const wanneer = (ms) => (ms ? new Date(ms).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) : 'nog niet');

function werkplekken(root, wp) {
  return groep('Werkplekken', ...wp.lijst.map((w) => {
    const kleur = h('input', { type: 'color', class: 'plek-kleur', value: w.kleur, 'aria-label': `Kleur van ${w.naam}` });
    kleur.addEventListener('change', guard(async () => { await call('werkplekKleur', { id: w.id, kleur: kleur.value }); toast('Kleur opgeslagen'); }));
    const os = w.platform === 'darwin' ? 'macOS' : w.platform === 'win32' ? 'Windows' : w.platform;
    return rij(w.naam + (w.deze ? ' (deze pc)' : ''), [os, w.laatst ? 'laatst gezien ' + new Date(w.laatst).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) : ''].filter(Boolean).join(' · ') + '. Deze kleur zie je op de tijdlijn bij werk van deze werkplek.', kleur);
  }));
}

function synchronisatie(root, sy) {
  if (sy.aan && sy.cloud) {
    const knop = h('button', { class: 'knop', type: 'button' }, 'Nu synchroniseren');
    knop.addEventListener('click', guard(async () => {
      knop.disabled = true;
      try { await call('syncNu', {}); toast('Gesynchroniseerd'); await render(root); } finally { knop.disabled = false; }
    }));
    return groep('Synchronisatie',
      rij(`Via je AIO-account (${sy.account})`, `Laatst gesynchroniseerd om ${wanneer(sy.last)}.${sy.errors && sy.errors.length ? ' Let op: ' + sy.errors.slice(0, 2).join('; ') : ''} Klanten, geleerde regels, toewijzingen en alle registraties van je werkplekken komen overal terecht.`, knop),
      rij('Andere werkplekken', (sy.devices || []).length ? sy.devices.map((d) => d.name).join(', ') : 'Nog geen andere werkplekken op dit account.', null));
  }
  if (!sy.aan) return groep('Synchronisatie', rij('Staat uit', 'Verbind met je account, of kies een map (bijvoorbeeld in OneDrive) in AIO Instellingen › Opslag.', null));
  const knop = h('button', { class: 'knop', type: 'button' }, 'Nu synchroniseren');
  knop.addEventListener('click', guard(async () => {
    knop.disabled = true;
    try { await call('syncNu', {}); toast('Gesynchroniseerd'); await render(root); } finally { knop.disabled = false; }
  }));
  const anderen = (sy.devices || []).map((d) => `${d.name}${d.last ? ' (' + new Date(d.last).toLocaleString('nl-NL', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }) + ')' : ''}`);
  return groep('Synchronisatie',
    rij(`Lokaal, via een map · ${sy.ditApparaat || 'deze pc'}`, `Laatst gesynchroniseerd om ${wanneer(sy.last)}.${sy.errors && sy.errors.length ? ' Wacht nog op: ' + sy.errors.slice(0, 2).join('; ') : ''} Met een account gaat dit via de server (AIO Instellingen › Opslag).`, knop),
    rij('Andere apparaten', anderen.length ? anderen.join(', ') : 'Nog geen andere apparaten in deze map.', null),
    rij('Map', 'Elk apparaat schrijft alleen zijn eigen bestanden en leest die van de anderen.', h('code', { class: 'pad' }, sy.map), true));
}

function wissen() {
  const veld = h('input', { type: 'text', class: 'veld smal', placeholder: 'WISSEN', 'aria-label': 'Typ WISSEN om te bevestigen', autocomplete: 'off' });
  const knop = h('button', { class: 'knop gevaar', type: 'button', disabled: true }, 'Alles wissen');
  veld.addEventListener('input', () => { knop.disabled = veld.value.trim() !== 'WISSEN'; });
  knop.addEventListener('click', guard(async () => {
    await call('wisData', {});
    veld.value = '';
    knop.disabled = true;
    status();
    toast('Alle data is gewist');
  }));
  return h('section', { class: 'kaart groep-instel gevaar-kaart' }, h('h2', {}, 'Gegevens wissen'),
    h('div', { class: 'rijen-instel' },
      rij('Alle data wissen', 'Verwijdert alle uren, klanten en geleerde regels. Dit kan niet ongedaan worden gemaakt. Typ WISSEN om door te gaan.', h('div', { class: 'regel-veld' }, veld, knop))));
}
