'use strict';
// Window chrome: custom caption buttons and the liquid selection blob in the sidebar.

(function windowControls() {
  const wc = document.getElementById('wc');
  if (!wc) return;
  wc.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-win]');
    if (b) window.api.winCtl(b.dataset.win).then((max) => document.body.classList.toggle('maximized', !!max));
  });
  const apply = (max) => document.body.classList.toggle('maximized', !!max);
  window.api.winState().then(apply).catch(() => {});
  window.api.onWinMax(apply);
})();

(function sidebarBlob() {
  // Liquid selection drawn on one canvas (no DOM resizing, no SVG filter, nothing to re-layout).
  // Two bodies follow the active button on springs: the lead body is quick, the trail body lags.
  // Between them a neck is drawn that pinches as the gap grows -- the same picture a goo filter gives,
  // but it stays one continuous liquid over any distance and costs one small path fill per frame.
  const sb = document.getElementById('sidebar');
  if (!sb) return;
  const cv = document.createElement('canvas');
  cv.className = 'sb-blob off';
  sb.insertBefore(cv, sb.firstChild);
  const ctx = cv.getContext('2d');
  const oc = document.createElement('canvas').getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;

  const PAD = 3, RADIUS = 13;
  const LEAD_W = 22, TRAIL_W = 12;                  // spring natural frequencies (rad/s), critically damped
  const mk = () => ({ p: [0, 0, 0, 0], v: [0, 0, 0, 0] });   // l, t, r, b
  const lead = mk(), trail = mk();
  let accent2 = '#5E6AD2', tgt = null, have = false, running = false, last = 0, W = 0, H = 0, dpr = 1, surf = '#21252F', accent = '#5E6AD2', glow = 'rgba(94,106,210,.35)';

  const readColors = () => {
    const cs = getComputedStyle(document.documentElement);
    accent = cs.getPropertyValue('--accent').trim() || '#5E6AD2';
    accent2 = cs.getPropertyValue('--accent-2').trim() || accent;
    surf = getComputedStyle(sb).getPropertyValue('--surface-2').trim() || '#21252F';
    glow = cs.getPropertyValue('--accent-glow').trim() || glow;
  };
  const size = () => {
    const r = sb.getBoundingClientRect();
    dpr = window.devicePixelRatio || 1;
    W = r.width; H = r.height;
    cv.width = oc.canvas.width = Math.round(W * dpr); cv.height = oc.canvas.height = Math.round(H * dpr);
    readColors();
  };

  const rect = (c, x0, y0, x1, y1, r) => { c.moveTo(x0 + r, y0); c.arcTo(x1, y0, x1, y1, r); c.arcTo(x1, y1, x0, y1, r); c.arcTo(x0, y1, x0, y0, r); c.arcTo(x0, y0, x1, y0, r); c.closePath(); };

  const draw = () => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!have) return;
    const A = trail.p, B = lead.p;
    const vertical = H >= W;
    // primary axis = the one the buttons are laid out along
    const i0 = vertical ? 1 : 0, i1 = vertical ? 3 : 2, j0 = vertical ? 0 : 1, j1 = vertical ? 2 : 3;
    const ca = (A[i0] + A[i1]) / 2, cb = (B[i0] + B[i1]) / 2;
    const gap = Math.abs(cb - ca) - ((A[i1] - A[i0]) + (B[i1] - B[i0])) / 2;
    const r = Math.min(RADIUS, (A[3] - A[1]) / 2, (A[2] - A[0]) / 2);
    const pth = new Path2D();
    rect(pth, A[0], A[1], A[2], A[3], r);
    rect(pth, B[0], B[1], B[2], B[3], r);
    if (Math.abs(cb - ca) > 0.4) {
      const lo = ca <= cb ? A : B, hi = ca <= cb ? B : A;
      const p1 = (lo[i0] + lo[i1]) / 2, p2 = (hi[i0] + hi[i1]) / 2;   // from centre to centre: always inside the bodies, so no seams or notches
      const s0 = Math.max(lo[j0], hi[j0]), s1 = Math.min(lo[j1], hi[j1]);   // flush with the sides of the bodies
      const half = (s1 - s0) / 2, mid = (s0 + s1) / 2;
      const hm = Math.max(1.5, half * Math.exp(-Math.max(gap, 0) / 60));      // pinch with distance
      const c = (8 * hm - 2 * half) / 6;                                      // cubic control offset so the waist is exactly hm
      const L = p2 - p1, c1 = p1 + L * 0.34, c2 = p2 - L * 0.34;
      // mirrored on the vertical layout so the neck winds the same way as the rectangles (nonzero fill = union)
      const P = (pp, ss) => (vertical ? [2 * mid - ss, pp] : [pp, ss]);
      const mv = (pt) => pth.moveTo(pt[0], pt[1]);
      const ln = (pt) => pth.lineTo(pt[0], pt[1]);
      const bz = (a1, a2, e) => pth.bezierCurveTo(a1[0], a1[1], a2[0], a2[1], e[0], e[1]);
      mv(P(p1, mid - half));
      bz(P(c1, mid - c), P(c2, mid - c), P(p2, mid - half));
      ln(P(p2, mid + half));
      bz(P(c2, mid + c), P(c1, mid + c), P(p1, mid + half));
      pth.closePath();
    }
    // glass: translucent tinted body, bright rim, soft sheen on the top edge, faint shade on the bottom edge
    const top = Math.min(A[1], B[1]), bottom = Math.max(A[3], B[3]), left = Math.min(A[0], B[0]), right = Math.max(A[2], B[2]);
    const tint = (pct) => `color-mix(in srgb, ${accent} ${pct}%, transparent)`;
    const body = ctx.createLinearGradient(0, top, 0, bottom);
    // liquid glass: mostly see-through, a light accent tint
    body.addColorStop(0, tint(42)); body.addColorStop(1, `color-mix(in srgb, ${accent2} 26%, transparent)`);
    // rim first, on a scratch canvas: stroke the union, then cut the union out, so only the outer edge remains
    // (stroking the combined path directly would also draw the inner outlines where the shapes overlap)
    oc.setTransform(dpr, 0, 0, dpr, 0, 0);
    oc.clearRect(0, 0, W, H);
    oc.globalCompositeOperation = 'source-over';
    const rim = oc.createLinearGradient(0, top, 0, bottom);
    rim.addColorStop(0, 'rgba(255,255,255,.62)'); rim.addColorStop(.5, 'rgba(255,255,255,.18)'); rim.addColorStop(1, 'rgba(255,255,255,.34)');
    oc.lineWidth = 2; oc.strokeStyle = rim;
    oc.stroke(pth);
    oc.globalCompositeOperation = 'destination-out';
    oc.fill(pth, 'nonzero');
    ctx.save();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(oc.canvas, 0, 0);
    ctx.restore();
    ctx.fillStyle = body;
    ctx.fill(pth, 'nonzero');
    ctx.save();
    ctx.clip(pth, 'nonzero');
    ctx.fillStyle = 'rgba(255,255,255,.06)'; ctx.fillRect(left, top, right - left, bottom - top);      // frost
    const hgt = bottom - top;
    const sheen = ctx.createLinearGradient(0, top, 0, top + hgt * 0.5);                                  // specular light on the top half
    sheen.addColorStop(0, 'rgba(255,255,255,.30)'); sheen.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = sheen; ctx.fillRect(left, top, right - left, hgt * 0.5);
    const lens = ctx.createLinearGradient(0, bottom - hgt * 0.3, 0, bottom);                             // light bending back at the bottom edge
    lens.addColorStop(0, 'rgba(255,255,255,0)'); lens.addColorStop(1, 'rgba(255,255,255,.14)');
    ctx.fillStyle = lens; ctx.fillRect(left, bottom - hgt * 0.3, right - left, hgt * 0.3);
    ctx.restore();
  };

  const step = (dt) => {
    let moving = false;
    for (const [body, w] of [[lead, LEAD_W], [trail, TRAIL_W]]) {
      for (let k = 0; k < 4; k++) {
        const t = tgt[k], d = body.p[k] - t, v = body.v[k], e = Math.exp(-w * dt), j = v + w * d;
        // closed-form critically damped spring: stable at any frame time, so a slow frame never overshoots
        body.p[k] = t + (d + j * dt) * e;
        body.v[k] = (v - j * w * dt) * e;
        if (Math.abs(body.p[k] - t) > 0.1 || Math.abs(body.v[k]) > 0.3) moving = true; else { body.p[k] = t; body.v[k] = 0; }
      }
    }
    return moving;
  };
  const tick = (now) => {
    const dt = Math.min(0.034, (now - last) / 1000 || 0.016);
    last = now;
    const moving = step(dt);
    draw();
    if (moving) requestAnimationFrame(tick); else running = false;
  };
  const run = () => { if (!running) { running = true; last = performance.now(); requestAnimationFrame(tick); } };

  let tgtEl = null;
  const activeEl = () => sb.querySelector('.ft-btn.active:not(.hidden)') || sb.querySelector('.svc.active');
  const target = () => {
    const a = activeEl();
    if (!a || a.offsetParent === null) return null;
    const s = sb.getBoundingClientRect(), r = a.getBoundingClientRect();
    return [r.left - s.left - PAD, r.top - s.top - PAD, r.right - s.left + PAD, r.bottom - s.top + PAD];
  };
  const place = (animate) => {
    const t = target();
    if (!t) { cv.classList.add('off'); have = false; return; }
    readColors();                                   // the accent colour can change in the settings
    tgt = t; tgtEl = activeEl();
    cv.classList.remove('off');
    if (!have || reduced) {
      for (let k = 0; k < 4; k++) { lead.p[k] = trail.p[k] = t[k]; lead.v[k] = trail.v[k] = 0; }
      have = true; draw(); return;
    }
    run();
  };

  // Content moved (list scrolled, window resized) while the pill may be mid-flight: carry both bodies and the
  // target along by the same offset so the animation keeps its shape instead of snapping.
  const follow = () => {
    const t = target();
    if (!t || !have || !tgt) { place(false); return; }
    if (activeEl() !== tgtEl) { soon(true, false); return; }
    const d = t.map((v, k) => v - tgt[k]);
    for (let k = 0; k < 4; k++) { lead.p[k] += d[k]; trail.p[k] += d[k]; }
    tgt = t;
    if (!running) draw();
  };

  let seen = null, raf = 0, wantAnimate = false;
  const soon = (animate, resize) => {
    wantAnimate = wantAnimate || animate;
    if (resize) size();
    if (raf) return;
    raf = requestAnimationFrame(() => { raf = 0; const a = wantAnimate; wantAnimate = false; place(a); });
  };
  const key = () => { const a = sb.querySelector('.ft-btn.active:not(.hidden)') || sb.querySelector('.svc.active'); return a ? (a.dataset.id || a.title || '') + (a.classList.contains('ft-btn') ? '#ft' : '') : ''; };
  new MutationObserver((recs) => {
    if (recs.every((r) => r.target === cv)) return;
    const k = key(); const changed = k !== seen; seen = k;
    if (changed) soon(true, false); else follow();
  }).observe(sb, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  new ResizeObserver(() => { size(); follow(); }).observe(sb);
  sb.addEventListener('scroll', follow, true);
  size(); soon(false, false);
  window.addEventListener('aio-accent', () => { readColors(); if (have) draw(); });

})();

(function context() {
  const sb = document.getElementById('sidebar'), ctx = document.getElementById('tbCtx');
  if (!sb || !ctx) return;
  let last = null, raf = 0;
  const update = () => {
    raf = 0;
    const ft = sb.querySelector('.ft-btn.active:not(.hidden)');
    const a = sb.querySelector('.svc.active');
    const name = ft ? 'FocusTrack' : a ? ((a.querySelector('.svc-label') || {}).textContent || a.title || '') : '';
    if (name === last) return;
    last = name;
    ctx.replaceChildren();
    if (name) {
      const dot = document.createElement('i'); dot.className = 'dot';
      const nm = document.createElement('span'); nm.className = 'nm'; nm.textContent = name;
      ctx.append(dot, nm);
    }
    document.title = name ? 'AIO Dashboard • ' + name : 'AIO Dashboard';
  };
  const soon = () => { if (!raf) raf = requestAnimationFrame(update); };
  new MutationObserver(soon).observe(sb, { subtree: true, childList: true, attributes: true, attributeFilter: ['class'] });
  soon();
})();

(function splash() {
  const s = document.getElementById('splash');
  if (!s) return;
  const word = s.querySelector('.sp-word');
  [...'AIO Dashboard'].forEach((c, i) => {
    const e = document.createElement('span');
    e.textContent = c === ' ' ? ' ' : c;
    e.style.animationDelay = (300 + i * 40) + 'ms';
    word.appendChild(e);
  });
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let closed = false;
  const done = () => {
    if (closed) return;
    closed = true;
    document.body.classList.add('ready');
    s.classList.add('out');
    setTimeout(() => s.remove(), 450);
  };
  setTimeout(done, reduced ? 500 : 1900);
  s.addEventListener('click', done);
})();

(function workspaceSwitch() {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const rgb = (hex) => { hex = String(hex || '').replace('#', ''); if (hex.length === 3) hex = hex.split('').map((c) => c + c).join(''); const n = parseInt(hex || '5E6AD2', 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const mix = (hex, t) => { const c = rgb(hex); return `rgb(${c.map((v) => Math.round(t > 0 ? v + (255 - v) * t : v * (1 + t))).join(',')})`; };
  const bg = (hex, hex2) => { const [r, g, b] = rgb(hex); const [r2, g2, b2] = rgb(hex2 || hex); return `radial-gradient(720px 500px at 50% 42%, rgba(${r},${g},${b},.30), transparent 70%), radial-gradient(1200px 800px at 0% 0%, rgba(${r},${g},${b},.18), transparent 60%), radial-gradient(1100px 760px at 100% 100%, rgba(${r2},${g2},${b2},.22), transparent 62%), var(--bg-deep)`; };
  const logo = (hex, hex2) => `<svg class="sp-mark" viewBox="0 0 32 32"><defs><linearGradient id="wsg" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${mix(hex, hex2 ? .2 : .38)}"/><stop offset="1" stop-color="${mix(hex2 || hex, hex2 ? -.12 : -.3)}"/></linearGradient></defs>
    <rect x="1.5" y="1.5" width="29" height="29" rx="8" fill="url(#wsg)"/><rect x="7.5" y="10.5" width="17" height="11" rx="3.5" fill="#fff"/><path d="M12 21 L12 24.5 L16 21 Z" fill="#fff"/>
    <circle class="d1" cx="12" cy="16" r="1.5" fill="${hex}"/><circle class="d2" cx="16" cy="16" r="1.5" fill="${hex}"/><circle class="d3" cx="20" cy="16" r="1.5" fill="${hex}"/></svg>`;
  const DEPTH = 'radial-gradient(150% 130% at 50% 45%, transparent 55%, rgba(0,0,0,.32)), radial-gradient(110% 90% at 12% 0%, rgba(255,255,255,.2), transparent 58%), radial-gradient(120% 120% at 100% 100%, rgba(0,0,0,.34), transparent 62%)';
  const paint = (hex, hex2, b) => {
    if (!b || b.mode === 'subtle') return bg(hex, hex2);
    if (b.mode === 'solid') return `${DEPTH}, ${hex}`;
    if (b.mode === 'gradient') return `${DEPTH}, linear-gradient(110deg, ${hex}, ${b.g2 || hex2 || hex})`;
    return `radial-gradient(150% 130% at 50% 45%, rgba(0,0,0,.08) 30%, rgba(0,0,0,.5)), url("${b.image}") center / cover no-repeat, var(--bg-deep)`;
  };
  let busy = null;

  window.aioWorkspaceSwitch = ({ name, from, from2, to, to2, fromBg, toBg, apply }) => {
    if (reduced) { apply(); return; }
    if (busy) { busy.remove(); busy = null; }
    const o = document.createElement('div');
    o.className = 'ws-switch';
    o.innerHTML = `<div class="bg from"></div><div class="bg to"></div><div class="sp-center">${logo(to, to2)}<div class="sp-small">AIO Dashboard</div><div class="sp-word"></div><div class="sp-bar"><i style="background:linear-gradient(90deg, ${to}, ${to2 || to})"></i></div></div>`;
    o.querySelector('.bg.from').style.background = paint(from, from2, fromBg);
    o.querySelector('.bg.to').style.background = paint(to, to2, toBg);
    const vivid = toBg && toBg.mode !== 'subtle';
    if (vivid) o.classList.add('vivid');
    const word = o.querySelector('.sp-word');
    [...String(name)].forEach((c, i) => { const e = document.createElement('span'); e.textContent = c === ' ' ? '\u00a0' : c; e.style.animationDelay = (220 + i * 45) + 'ms'; if (!vivid) { e.style.backgroundImage = `linear-gradient(90deg, ${mix(to, to2 ? .2 : .38)}, ${to2 || to})`; e.style.webkitBackgroundClip = 'text'; e.style.backgroundClip = 'text'; e.style.color = 'transparent'; } word.appendChild(e); });
    document.body.appendChild(o);
    busy = o;
    requestAnimationFrame(() => requestAnimationFrame(() => o.classList.add('in')));
    setTimeout(() => o.classList.add('blend'), 260);          // old colour fades into the new one
    setTimeout(apply, 700);                                    // the workspace changes behind the screen
    setTimeout(() => { o.classList.add('out'); }, 1500);
    setTimeout(() => { o.remove(); if (busy === o) busy = null; }, 1950);
    o.addEventListener('click', () => { o.classList.add('out'); });
  };
})();

(function workspaceTitle() {
  // "AIO Dashboard Werk": the workspace name animates out letter by letter and the new one in; the box resizes smoothly.
  const box = document.getElementById('tbWs');
  if (!box) return;
  let current = null, timer = 0;
  const letters = (name) => {
    const chars = [...name];
    return chars.map((c, i) => {
      const e = document.createElement('span');
      e.textContent = c;
      const p = chars.length > 1 ? Math.round((i / (chars.length - 1)) * 100) : 0;   // colour runs from light accent to the second colour
      e.style.color = `color-mix(in srgb, var(--accent-light) ${100 - p}%, var(--accent-2))`;
      e.style.animationDelay = (i * 32) + 'ms';
      e.className = 'in';
      return e;
    });
  };
  const widthOf = (nodes) => {
    const probe = document.createElement('span');
    probe.className = 'tb-ws'; probe.style.cssText = 'position:absolute;visibility:hidden;width:auto;transition:none';
    nodes.forEach((n) => probe.appendChild(n.cloneNode(true)));
    box.parentNode.appendChild(probe);
    const w = probe.getBoundingClientRect().width;
    probe.remove();
    return w;
  };
  window.aioWsTitle = (name) => {
    name = name || '';
    if (name === current) return;
    const first = current === null;
    current = name;
    clearTimeout(timer);
    const next = letters(name);
    if (first) {                                   // start-up: no animation, the splash covers it
      box.replaceChildren(...next.map((n) => { n.className = ''; return n; }));
      box.style.width = name ? 'auto' : '0px';
      box.classList.toggle('empty', !name);
      return;
    }
    box.style.width = box.getBoundingClientRect().width + 'px';
    const old = [...box.children];
    old.reverse().forEach((n, i) => { n.className = 'out'; n.style.animationDelay = (i * 14) + 'ms'; });
    const outTime = old.length ? 160 + Math.min(old.length, 12) * 14 : 0;
    timer = setTimeout(() => {
      const w = name ? widthOf(next) : 0;
      box.replaceChildren(...next);
      box.classList.toggle('empty', !name);
      requestAnimationFrame(() => { box.style.width = w + 'px'; });
    }, outTime);
  };
})();
