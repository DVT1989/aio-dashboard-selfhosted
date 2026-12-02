// Toegang tot de engine: window.tt.call, of de nepdata uit mock.js.
import { toast } from './dom.js';

/** Laad mock.js als de engine ontbreekt of ?mock=1 in de URL staat. */
export async function initApi() {
  const mock = new URLSearchParams(location.search).get('mock') === '1';
  if (window.tt && !mock) return;
  const m = await import('./mock.js');
  window.tt = { call: m.call };
}

/** tt.call met foutmelding als toast; de fout wordt daarna doorgegeven. */
export async function call(naam, args = {}) {
  try {
    return await window.tt.call(naam, args);
  } catch (e) {
    toast(e?.message || 'Er ging iets mis.', { fout: true });
    if (e && typeof e === 'object') e.gemeld = true;
    throw e;
  }
}
