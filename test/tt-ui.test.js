// Tests voor de pure helpers van de FocusTrack 4 schermen (geen DOM).
const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const lib = () => import(pathToFileURL(path.join(__dirname, '..', 'src', 'tt', 'ui', 'lib.js')).href);
const UUR = 3600000, MIN = 60000;
const dag0 = new Date(2026, 9, 30).getTime();
const om = (u, m = 0) => dag0 + u * UUR + m * MIN;
const blok = (u1, m1, u2, m2, status = 'auto') => ({ start: om(u1, m1), end: om(u2, m2), status });

test('fmtDur: uren en minuten', async () => {
  const { fmtDur } = await lib();
  assert.equal(fmtDur(8100), '2u 15m');
  assert.equal(fmtDur(2700), '45m');
  assert.equal(fmtDur(7200), '2u');
  assert.equal(fmtDur(0), '0m');
  assert.equal(fmtDur(undefined), '0m');
  assert.equal(fmtDur(89), '1m'); // afronden op minuut
});

test('fmtClock: lokale tijd met voorloopnul', async () => {
  const { fmtClock } = await lib();
  assert.equal(fmtClock(om(9, 10)), '09:10');
  assert.equal(fmtClock(om(17, 5)), '17:05');
});

test('datumhulp: addDays en weekNummer', async () => {
  const { addDays, weekNummer, dateStr } = await lib();
  assert.equal(addDays('2026-10-30', 1), '2026-10-31');
  assert.equal(addDays('2026-10-31', 1), '2026-11-01');
  assert.equal(addDays('2026-03-01', -1), '2026-02-28');
  assert.equal(dateStr(new Date(2026, 0, 5)), '2026-01-05');
  assert.equal(weekNummer('2026-10-30'), 44);
  assert.equal(weekNummer('2026-01-01'), 1);
  assert.equal(weekNummer('2027-01-01'), 53);
});

test('pauzesIn: niets boven de tijdlijn, een pauze die eerder begon blijft (afgekapt), einde afgekapt', async () => {
  const { pauzesIn } = await lib();
  const v = { start: om(8), end: om(17) };
  const lijst = [{ start: om(0), end: om(9, 12) }, { start: om(12), end: om(12, 30) }, { start: om(16, 30), end: om(20) }, { start: om(1), end: om(7) }];
  const uit = pauzesIn(lijst, v);
  assert.deepEqual(uit.map(({ start, end }) => ({ start, end })), [{ start: om(8), end: om(9, 12) }, { start: om(12), end: om(12, 30) }, { start: om(16, 30), end: om(17) }]);
  assert.equal(uit[0].bron, lijst[0], 'the stored pause stays reachable (for clicking it)');
});

test('blokPositie: top en hoogte uit start/einde', async () => {
  const { blokPositie } = await lib();
  const v = { start: om(8), end: om(17) };
  assert.deepEqual(blokPositie(blok(9, 10, 10, 10), v, 1.5), { top: 105, height: 90 });
  assert.equal(blokPositie(blok(9, 0, 9, 2), v, 1.5, 16).height, 16); // minimale hoogte
  assert.equal(blokPositie(blok(9, 0, 9, 2), v, 1.5).height, 3);
});

test('blokPatroon: leeg, gok (voorlopig, gestreept) of vol', async () => {
  const { blokPatroon } = await lib();
  assert.equal(blokPatroon('onbekend'), 'leeg');
  for (const s of ['auto', 'voorstel']) assert.equal(blokPatroon(s), 'gok');
  for (const s of ['handmatig', 'bevestigd', 'dagklant']) assert.equal(blokPatroon(s), 'vol');
});

test('blokKleur en blokNaam: voorstel gebruikt beste gok', async () => {
  const { blokKleur, blokNaam } = await lib();
  const top3 = [{ naam: 'Contoso', kleur: '#123456' }];
  assert.equal(blokKleur({ status: 'onbekend', kleur: '#fff', top3 }), null);
  assert.equal(blokKleur({ status: 'voorstel', kleur: null, top3 }), '#123456');
  assert.equal(blokKleur({ status: 'auto', kleur: '#abc' }), '#abc');
  assert.equal(blokNaam({ status: 'voorstel', klantNaam: null, top3 }), 'Contoso');
  assert.equal(blokNaam({ status: 'onbekend' }), 'Onbekend');
  assert.equal(blokNaam({ status: 'auto', klantNaam: 'Fabrikam' }), 'Fabrikam');
});

test('tijdvenster: -30 min / +30 min, hele uren', async () => {
  const { tijdvenster } = await lib();
  // 08:50-17:00 -> 08:20 wordt 08:00, 17:30 wordt 18:00 (10 uur)
  const v = tijdvenster([blok(8, 50, 12, 0), blok(14, 0, 17, 0)], dag0);
  assert.deepEqual(v, { start: om(8), end: om(18) });
});

test('tijdvenster: minimaal 8 uur', async () => {
  const { tijdvenster } = await lib();
  const v = tijdvenster([blok(10, 0, 11, 0)], dag0); // 09:30-11:30 -> 09:00-12:00 -> 8u
  assert.equal(v.end - v.start, 8 * UUR);
  assert.equal(v.start, om(9));
});

test('tijdvenster: blijft binnen de dag en kent een standaard bij geen blokken', async () => {
  const { tijdvenster } = await lib();
  const laat = tijdvenster([blok(22, 0, 23, 50)], dag0);
  assert.equal(laat.end, om(24));
  assert.equal(laat.end - laat.start, 8 * UUR);
  assert.deepEqual(tijdvenster([], dag0), { start: om(8), end: om(17) });
});

test('splitWoorden: komma of regel, uniek en getrimd', async () => {
  const { splitWoorden } = await lib();
  assert.deepEqual(splitWoorden('wachtwoord, bank\n bank ,\n\n'), ['wachtwoord', 'bank']);
  assert.deepEqual(splitWoorden(''), []);
});
