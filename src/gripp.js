'use strict';

const fs = require('fs');
const path = require('path');

const API = 'https://api.gripp.com/public/api3.php';

function createGripp({ dir, safe }) {
  const file = path.join(dir, 'gripp.json');
  const read = () => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (_) { return {}; } };
  const write = (o) => fs.writeFileSync(file, JSON.stringify(o));
  const token = () => {
    const s = read();
    if (!s.token) return '';
    try { return s.enc && safe && safe.isEncryptionAvailable() ? safe.decryptString(Buffer.from(s.token, 'base64')) : s.token; } catch (_) { return ''; }
  };

  async function rpc(method, params, tok) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), 15000);
    let r;
    try {
      r = await fetch(API, { method: 'POST', signal: ctl.signal, headers: { 'content-type': 'application/json', authorization: 'Bearer ' + tok }, body: JSON.stringify([{ id: 1, method, params }]) });
    } catch (e) { throw new Error(e && e.name === 'AbortError' ? 'Gripp reageert niet' : 'Geen verbinding met Gripp'); } finally { clearTimeout(timer); }
    if (r.status === 401 || r.status === 403) throw new Error('Token ongeldig');
    let data = null;
    try { data = await r.json(); } catch (_) {}
    if (!r.ok || !data) throw new Error(`Gripp gaf een fout (${r.status})`);
    const res = Array.isArray(data) ? data[0] : data;
    if (res && res.error) { const m = String(res.error.message || res.error); throw new Error(/api-?key/i.test(m) ? 'Token ongeldig' : 'Gripp: ' + m); }
    return res ? res.result : null;
  }

  return {
    status() { const s = read(); return { aan: !!s.aan, heeftToken: !!s.token, laatsteTest: s.laatsteTest || null }; },
    set({ aan, token: t }) {
      const s = read();
      if (aan !== undefined) s.aan = !!aan;
      if (t !== undefined) {
        const v = String(t || '').trim();
        if (!v) { delete s.token; delete s.enc; delete s.laatsteTest; }
        else if (safe && safe.isEncryptionAvailable()) { s.token = safe.encryptString(v).toString('base64'); s.enc = true; delete s.laatsteTest; }
        else { s.token = v; s.enc = false; delete s.laatsteTest; }
      }
      write(s);
      return this.status();
    },
    async test(t) {
      const tok = String(t || '').trim() || token();
      if (!tok) throw new Error('Vul eerst een API-token in');
      const r = await rpc('company.get', [[], { paging: { firstresult: 0, maxresults: 1 } }], tok);
      const klanten = r && (r.count != null ? r.count : Array.isArray(r.rows) ? r.rows.length : null);
      const s = read(); s.laatsteTest = { ok: true, tijd: Date.now(), klanten }; write(s);
      return { ok: true, klanten };
    },
    rpc: (method, params) => rpc(method, params, token()),
  };
}

module.exports = { createGripp };
