// Kleine DOM-helpers. Tekst gaat altijd via textContent/tekstnodes (nooit innerHTML).
const PROPS = ['value', 'checked', 'disabled', 'open', 'hidden'];

/** h('div', {class:'x', on:{click}}, ...kinderen) */
export function h(tag, props, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'on') for (const [ev, fn] of Object.entries(v)) el.addEventListener(ev, fn);
    else if (k === 'style') {
      for (const [p, val] of Object.entries(v)) {
        if (p.startsWith('--')) el.style.setProperty(p, val);
        else el.style[p] = val;
      }
    } else if (PROPS.includes(k)) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  el.append(...kids.flat(Infinity).filter((x) => x != null && x !== false));
  return el;
}

/** Vervangt de inhoud van el (null/false worden overgeslagen). */
export function vervang(el, ...kids) {
  el.replaceChildren(...kids.flat(Infinity).filter((x) => x != null && x !== false));
}

/** Toast met optionele actieknop. Fouten blijven langer staan. */
export function toast(tekst, { actie, fout } = {}) {
  const box = document.getElementById('toasts');
  const t = h('div', { class: 'toast' + (fout ? ' fout' : ''), role: fout ? 'alert' : 'status' }, h('span', {}, tekst));
  if (actie) {
    t.append(h('button', { class: 'knop klein', type: 'button', on: { click: () => { t.remove(); actie.fn(); } } }, actie.label));
  }
  box.append(t);
  setTimeout(() => t.remove(), fout || actie ? 9000 : 4500);
}

/** Maakt van een async handler een veilige event-handler (fouten worden getoond, niet gegooid). */
export function guard(fn) {
  return async (e) => {
    try { await fn(e); } catch (err) {
      if (!err?.gemeld) toast(err?.message || 'Er ging iets mis.', { fout: true });
    }
  };
}

/** Kleurstip voor een klant. */
export const stip = (kleur, extra = '') => h('span', { class: 'stip' + extra, style: { '--k': kleur || '#8A93A3' }, 'aria-hidden': 'true' });

/** Schakelaar (checkbox) met label. */
export function schakelaar(label, aan, onChange) {
  return h('label', { class: 'schakel' },
    h('input', { type: 'checkbox', role: 'switch', checked: aan, on: { change: guard((e) => onChange(e.target.checked)) } }),
    h('span', { class: 'schuif', 'aria-hidden': 'true' }),
    h('span', {}, label));
}
