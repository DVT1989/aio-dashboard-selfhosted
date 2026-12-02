'use strict';
// FocusTrack on the website: the same UI as in AIO Dashboard, talking to /api/tt. Inside the site (embed=1) it is
// shown in the site's own shell, so its brand is hidden and a lost login sends the whole page back to the login.
(() => {
  const embed = window.top !== window || /[?&]embed=1/.test(location.search);
  if (!/[?&]theme=/.test(location.search)) history.replaceState(null, '', location.pathname + (location.search ? location.search + '&' : '?') + 'theme=' + (matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark') + location.hash);
  const home = () => { try { (embed ? window.top : window).location.href = '/'; } catch (_) { location.href = '/'; } };
  window.tt = {
    call: async (name, args) => {
      const r = await fetch('/api/tt/' + encodeURIComponent(name), { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ args: args || {} }) });
      const d = await r.json().catch(() => null);
      if (r.status === 401) { home(); throw new Error('Niet ingelogd'); }
      if (!r.ok) throw new Error((d && d.error) || 'Er ging iets mis');
      return d.value;
    },
  };
  if (embed) {
    document.documentElement.classList.add('ingebed');
    const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = '/ft-web.css';
    document.head.append(l);
    return;
  }
  document.addEventListener('DOMContentLoaded', () => {
    const balk = document.querySelector('.balk');
    if (!balk) return;
    const a = document.createElement('a');
    a.href = '/#/focustrack';
    a.textContent = '← AIO Dashboard';
    a.style.cssText = 'color:var(--gedempt);text-decoration:none;font-size:.9rem';
    balk.prepend(a);
  });
})();
