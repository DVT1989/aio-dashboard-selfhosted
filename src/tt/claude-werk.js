'use strict';

// Claude Code on this pc (terminal, desktop app, or claude.ai/code driving this pc): which conversation is busy right
// now, and for which klant. Activity comes from Claude Code's own transcripts (~/.claude*/projects/<project>/<id>.jsonl,
// appended on every message and tool step); the klant is reported by Claude itself through the ft_werk tool.
// Nothing is sent anywhere: this only gives FocusTrack a better title and klant for the time the window is in front.

const fs = require('fs');
const path = require('path');
const os = require('os');

const ACTIEF_MS = 10 * 60000;          // a conversation counts as busy up to 10 minutes after its last line
const SCAN_MS = 2 * 60000;             // fallback scan when file watching misses something
const KOP = 8192, STAART = 65536;

function createClaudeWerk({ dir, overslaan = [], home = os.homedir(), now = () => Date.now() }) {
  const file = path.join(dir, 'claude-werk.json');
  let bewaard = {};
  try { bewaard = JSON.parse(fs.readFileSync(file, 'utf8')) || {}; } catch (_) { bewaard = {}; }
  const sessies = new Map();           // id -> { id, file, cwd, last, eerste }
  const watchers = [];
  let scanT = 0;
  const norm = (p) => String(p || '').replace(/[\\/]+$/, '').toLowerCase().replace(/\\/g, '/');
  const skip = overslaan.map(norm).filter(Boolean);
  const overslaanCwd = (cwd) => { const c = norm(cwd); return !!c && skip.some((s) => c === s || c.startsWith(s + '/')); };

  function roots() {
    const out = [];
    try {
      for (const d of fs.readdirSync(home)) {
        if (!/^\.claude[\w.-]*$/i.test(d)) continue;
        const p = path.join(home, d, 'projects');
        try { if (fs.statSync(p).isDirectory()) out.push(p); } catch (_) { /* no projects here */ }
      }
    } catch (_) { /* no home */ }
    return out;
  }
  // first lines: the first question (fallback title); last lines: the working folder
  function lees(s, size) {
    let fd = null;
    try {
      fd = fs.openSync(s.file, 'r');
      const regels = [];
      const kop = Buffer.alloc(Math.min(KOP, size)); fs.readSync(fd, kop, 0, kop.length, 0); regels.push(...kop.toString('utf8').split('\n'));
      if (size > KOP) { const n = Math.min(STAART, size); const st = Buffer.alloc(n); fs.readSync(fd, st, 0, n, size - n); regels.push(...st.toString('utf8').split('\n').slice(1)); }
      for (const l of regels) {
        if (!l.trim()) continue;
        let j; try { j = JSON.parse(l); } catch (_) { continue; }
        if (j.cwd && typeof j.cwd === 'string') s.cwd = j.cwd;
        if (!s.eerste && j.type === 'user' && j.message && !j.isMeta) {
          const c = j.message.content;
          const t = typeof c === 'string' ? c : Array.isArray(c) ? (c.find((x) => x && x.type === 'text') || {}).text : '';
          if (t && !/^\s*</.test(t)) s.eerste = t.replace(/\s+/g, ' ').trim().slice(0, 80);
        }
      }
    } catch (_) { /* unreadable: skip */ } finally { if (fd != null) try { fs.closeSync(fd); } catch (_) {} }
  }
  // a transcript changed: <project>/<id>.jsonl, or a subagent below <project>/<id>/... (then <id> is the conversation)
  function geraakt(root, rel) {
    const delen = String(rel || '').split(/[\\/]+/).filter(Boolean);
    if (delen.length < 2 || !/\.jsonl$/i.test(delen[delen.length - 1])) return;
    const id = delen.length === 2 ? delen[1].replace(/\.jsonl$/i, '') : delen[1];
    if (!/^[\w-]{8,80}$/.test(id)) return;
    const fp = path.join(root, delen[0], id + '.jsonl');
    let st; try { st = fs.statSync(path.join(root, ...delen)); } catch (_) { return; }
    let s = sessies.get(id);
    if (!s) { s = { id, file: fp, cwd: null, last: 0, eerste: '' }; sessies.set(id, s); }
    if (st.mtimeMs > s.last) s.last = st.mtimeMs;
    if (!s.cwd || !s.eerste) { try { lees(s, fs.statSync(fp).size); } catch (_) { /* main file not there yet */ } }
  }
  function scan() {
    const grens = now() - ACTIEF_MS;
    for (const r of roots()) {
      let dirs = []; try { dirs = fs.readdirSync(r); } catch (_) { continue; }
      for (const d of dirs) {
        const pd = path.join(r, d);
        let files = []; try { files = fs.readdirSync(pd); } catch (_) { continue; }
        for (const f of files) {
          if (!f.endsWith('.jsonl')) {
            // <id>/subagents/*.jsonl: a subagent working for that conversation
            if (!/^[\w-]{8,80}$/.test(f)) continue;
            let subs = []; try { subs = fs.readdirSync(path.join(pd, f, 'subagents')); } catch (_) { continue; }
            for (const x of subs) { if (!x.endsWith('.jsonl')) continue; try { if (fs.statSync(path.join(pd, f, 'subagents', x)).mtimeMs >= grens) geraakt(r, `${d}/${f}/subagents/${x}`); } catch (_) {} }
            continue;
          }
          try { if (fs.statSync(path.join(pd, f)).mtimeMs >= grens) geraakt(r, d + '/' + f); } catch (_) { /* gone */ }
        }
      }
    }
    for (const [id, s] of sessies) if (s.last < grens - 50 * 60000) sessies.delete(id);
  }
  function start() {
    stop();
    scan();
    for (const r of roots()) {
      try { const w = fs.watch(r, { recursive: true }, (_e, rel) => geraakt(r, rel)); w.on('error', () => {}); watchers.push(w); } catch (_) { /* no recursive watch here: the scan covers it */ }
    }
    scanT = setInterval(scan, SCAN_MS);
    if (scanT.unref) scanT.unref();
  }
  function stop() { clearInterval(scanT); scanT = 0; while (watchers.length) { try { watchers.pop().close(); } catch (_) {} } }

  const actief = () => {
    const grens = now() - ACTIEF_MS;
    return [...sessies.values()].filter((s) => s.last >= grens && !overslaanCwd(s.cwd)).sort((a, b) => b.last - a.last);
  };
  // the conversation that is busy now, with the klant Claude reported for it
  function huidig() {
    const s = actief()[0];
    if (!s) return null;
    const b = bewaard[s.id] || {};
    return { id: s.id, cwd: s.cwd, klant: b.klant || '', onderwerp: b.onderwerp || '', eerste: s.eerste, last: s.last };
  }
  // Claude reports the klant: it belongs to the conversation that wrote last (preferably in the same folder)
  function zet({ klant, onderwerp, cwd }) {
    scan();
    const lijst = actief().filter((s) => now() - s.last < 3 * 60000);
    const c = norm(cwd);
    const s = (c && lijst.find((x) => norm(x.cwd) === c)) || lijst[0];
    if (!s) return null;
    bewaard[s.id] = { klant: String(klant || '').slice(0, 120), onderwerp: String(onderwerp || '').replace(/\s+/g, ' ').trim().slice(0, 120), at: now() };
    const oud = now() - 60 * 24 * 3600000;
    for (const [k, v] of Object.entries(bewaard)) if (!v || v.at < oud) delete bewaard[k];
    try { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file + '.tmp', JSON.stringify(bewaard)); fs.renameSync(file + '.tmp', file); } catch (_) { /* kept in memory */ }
    return { id: s.id, cwd: s.cwd, ...bewaard[s.id] };
  }
  return { start, stop, scan, huidig, zet, _sessies: sessies };
}

// Is this window Claude Code? A terminal whose title Claude Code set (spinner or ✳ before the topic, or "claude"),
// the Claude desktop app, or a browser tab "Claude Code".
const TERMINAL = /^(windowsterminal|openconsole|cmd|powershell|pwsh|conhost|wezterm-gui|alacritty|mintty|code|cursor|windsurf)\.exe$/i;
const BROWSER = /^(chrome|msedge|firefox|brave|opera|vivaldi|arc)\.exe$/i;
const MERK = /^[\s✳✻✽✶✢·⠂⠐◐◑◒◓⏺●]+/;
function isClaudeVenster(win) {
  const exe = String((win && win.app) || ''), t = String((win && win.title) || '');
  if (/^claude\.exe$/i.test(exe)) return true;
  if (BROWSER.test(exe)) return /\bClaude Code\b/.test(t);
  if (TERMINAL.test(exe)) return MERK.test(t) || /\bclaude\b/i.test(t);
  return false;
}
// the topic Claude Code put in the terminal title, without the spinner
const onderwerpUitTitel = (t) => String(t || '').replace(MERK, '').replace(/\s+-\s+Google Chrome$|\s+-\s+Microsoft Edge$/i, '').trim();

module.exports = { createClaudeWerk, isClaudeVenster, onderwerpUitTitel, ACTIEF_MS };
