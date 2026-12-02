'use strict';
// Customers that may be offered from the start. Added once per database; after that the user owns the list.
const db = require('./db');

const KLANTEN_V1 = [];

/** Inserts the names that do not exist yet (case-insensitive). Returns how many were added; runs only once. */
function seedKlanten() {
  if (db.getSettings().klantenSeed === 1) return 0;
  let added = 0;
  db.tx(() => {
    for (const naam of KLANTEN_V1) {
      if (db.one('SELECT 1 AS x FROM klant WHERE lower(naam) = lower(?)', naam)) continue;
      const n = db.one('SELECT COUNT(*) AS c FROM klant').c;
      db.run('INSERT INTO klant (naam, soort, kleur, gemaakt_ms) VALUES (?, ?, ?, ?)', naam, 'klant', db.PALETTE[n % db.PALETTE.length], Date.now());
      added++;
    }
    db.setSetting('klantenSeed', 1);
  });
  return added;
}

module.exports = { seedKlanten, KLANTEN_V1 };
