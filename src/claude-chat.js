'use strict';

const { spawn, execFile } = require('child_process');
const fs = require('fs');
const path = require('path');
const os = require('os');

// npm installs Claude Code as claude.cmd. A .cmd only runs through cmd.exe, which mangles our arguments (JSON, empty
// strings, multi-line prompts, paths with spaces). So read the shim and run the script it points to with our own
// executable as Node (ELECTRON_RUN_AS_NODE), no shell. claude.exe (the native installer) is spawned as it is.
function cliCommand(exe) {
  if (!/\.cmd$/i.test(exe)) return { cmd: exe, pre: [], env: {} };
  let txt = '';
  try { txt = fs.readFileSync(exe, 'utf8'); } catch (_) { /* handled below */ }
  const hits = [...txt.matchAll(/"%(?:~dp0|dp0%)\\?([^"%]+\.(?:js|cjs|mjs|exe))"/gi)].map((m) => m[1]).filter((f) => !/(^|\\)node\.exe$/i.test(f));
  if (!hits.length) throw new Error('Claude Code (claude.cmd) kon niet worden gelezen');
  const target = path.join(path.dirname(exe), hits[hits.length - 1]);
  if (/\.exe$/i.test(target)) return { cmd: target, pre: [], env: {} };
  return { cmd: process.execPath, pre: [target], env: { ELECTRON_RUN_AS_NODE: '1' } };
}

// Claude Code starts its own children (the MCP server, tools): on Windows kill() only ends the top process, so end the tree.
function killTree(p) {
  if (!p || p.exitCode !== null || p.signalCode !== null) return;
  if (process.platform === 'win32' && p.pid) execFile('taskkill', ['/T', '/F', '/PID', String(p.pid)], { windowsHide: true }, (e) => { if (e) { try { p.kill(); } catch (_) {} } });
  else { try { p.kill(); } catch (_) {} }
}

const SESSIE = /^[0-9a-f-]{8,}$/i;
const veiligId = (id) => String(id || '').replace(/[^a-z0-9]/gi, '');

const PROMPT = [
  'Je bent Claude, ingebouwd in AIO Dashboard: een app met webdiensten (WhatsApp, Teams, Outlook en meer) als tabs.',
  'Met de tools van de MCP-server "aio" bekijk en bedien je die diensten, net als Claude in Chrome: list_services, open_service, get_page, find, click, type, select_option, press_key, scroll, navigate, screenshot, evaluate en wait_for.',
  'Werkwijze: begin met list_services; gebruik find om knoppen, velden en opties te vinden en klik daarna met de ref; controleer met get_page of screenshot.',
  'Werk zoals een mens met de muis: de gebruiker kijkt mee en ziet je cursor. Klik en typ dus via find + click/type/select_option, ook als JavaScript sneller zou zijn. Gebruik evaluate alleen om gegevens te lezen of als klikken echt niet werkt, en zeg dat dan.',
  'FocusTrack is de tijdregistratie in AIO Dashboard. Gebruik ft_read voor uren, dagen, weken en klanten; ft_write om blokken toe te wijzen, samen te voegen, tijd te schrijven of een dag te bevestigen; ft_open om het FocusTrack-venster te tonen. Als dienst "focustrack" kun je er ook in klikken. Lees eerst, stel bij twijfel een voorstel voor, en noem na een wijziging precies wat je hebt aangepast.',
  'Je kunt alleen diensten gebruiken die de gebruiker heeft toegestaan. Bij een weigering: zeg welke dienst aangezet moet worden in Instellingen › Gedrag › Claude Code.',
  'Vraag eerst bevestiging voordat je iets verstuurt, verwijdert, betaalt of definitief opslaat namens de gebruiker.',
  'De gebruiker kan tussendoor in het chatvenster typen; werk via de tools (die geven de focus terug) en neem nooit het toetsenbord of de muis van de gebruiker over buiten de dienst waarin je werkt.',
  'Geheugen: vraagt de gebruiker iets te onthouden, of leer je iets bruikbaars voor later (een voorkeur, een vaste werkwijze, waar iets staat in een dienst, welke klant bij welk werk hoort), sla het dan op met memory_add: kort, één feit per notitie, in het Nederlands. Verouderd of fout? Verwijder het met memory_remove. Het geheugen staat hieronder en synchroniseert met al je pc’s.',
  'Antwoord in het Nederlands, kort en duidelijk.',
].join('\n');

// The memory travels with the user's AIO configuration (and so syncs to every pc).
function promptMet(lijst) {
  const notities = (lijst || []).filter((n) => n && n.tekst).map((n) => `- [${n.id}] ${n.tekst}`);
  return notities.length ? PROMPT + '\n\nJe geheugen (dingen die je eerder hebt geleerd of moest onthouden; houd je eraan):\n' + notities.join('\n') : PROMPT;
}

function usageOf(i) {
  const w = i.unifiedWindows || {};
  const pick = (x) => (x ? { pct: Math.round((Number(x.utilization) || 0) * 100), reset: Number(x.resetsAt) * 1000 || null, status: x.status || '' } : null);
  return { sessie: pick(w.five_hour), week: pick(w.seven_day), at: Date.now() };
}

function createChat({ cli, dir, execPath, mcpScript, bridgeFile, send, geheugen, uid }) {
  let proc = null, busy = false, sid = null;
  const prompt = () => { try { return promptMet(geheugen ? geheugen() : []); } catch (_) { return PROMPT; } };
  const emit = (e) => { try { vastleggen(e); } catch (_) {} try { send(e); } catch (_) {} };

  // ---- history: every conversation is kept as a small json file (text, steps, errors; no screenshots) ----
  const gdir = path.join(dir, 'gesprekken');
  let gesprek = null, bubbel = null, bewaarT = 0;
  const kort = (v) => (typeof v === 'string' ? v.slice(0, 120) : v);
  function bewaar(nu) {
    clearTimeout(bewaarT);
    const g = gesprek;
    if (!g) return;
    // tmp + rename: a crash or a full disk mid-write never leaves a half conversation that no longer parses
    const doe = () => {
      const f = path.join(gdir, veiligId(g.id) + '.json');
      try { fs.mkdirSync(gdir, { recursive: true }); g.laatst = Date.now(); fs.writeFileSync(f + '.tmp', JSON.stringify(g)); fs.renameSync(f + '.tmp', f); } catch (_) {}
    };
    if (nu) doe(); else bewaarT = setTimeout(doe, 800);
  }
  function vastleggen(e) {
    if (!gesprek) return;
    const it = gesprek.items;
    if (e.type === 'turn') bubbel = null;
    else if (e.type === 'delta') { if (!bubbel) { bubbel = { t: 'claude', text: '' }; it.push(bubbel); } bubbel.text += e.text; bewaar(); }
    else if (e.type === 'tool') { bubbel = null; const inp = {}; for (const [k, v] of Object.entries(e.input || {})) if (['service', 'what', 'action', 'van', 'tot', 'klant', 'date', 'query', 'option', 'text', 'view'].includes(k)) inp[k] = kort(v); it.push({ t: 'stap', name: e.name, input: inp }); bewaar(); }
    else if (e.type === 'toolerror' && e.text) it.push({ t: 'fout', text: kort(e.text) });
    else if (e.type === 'error' || (e.type === 'done' && e.error)) it.push({ t: 'fout', text: String(e.text || e.error).slice(0, 400) });
    else if (e.type === 'stopped') it.push({ t: 'stap', name: 'gestopt', input: {} });
    else if (e.type === 'idle') { bubbel = null; bewaar(true); }
  }
  // the id inside the file is not trusted: it is always the (sanitized) file name
  const leesG = (id) => { const v = veiligId(id); if (!v) return null; try { const g = JSON.parse(fs.readFileSync(path.join(gdir, v + '.json'), 'utf8')); if (!g || !Array.isArray(g.items)) return null; g.id = v; return g; } catch (_) { return null; } };
  // Claude Code keeps its own copy of each session; remove that too when a conversation is deleted
  function wisSessie(s) {
    if (!s || !SESSIE.test(String(s))) return;
    const root = path.join(os.homedir(), '.claude', 'projects');
    try { for (const d of fs.readdirSync(root)) if (/claude-chat$/i.test(d)) { try { fs.unlinkSync(path.join(root, d, s + '.jsonl')); } catch (_) {} } } catch (_) {}
  }

  function start() {
    const exe = cli();
    if (!exe) throw new Error('Claude Code is niet gevonden op deze pc');
    fs.mkdirSync(dir, { recursive: true });
    const mcp = JSON.stringify({ mcpServers: { aio: { command: execPath, args: [mcpScript], env: { ELECTRON_RUN_AS_NODE: '1', AIO_BRIDGE_FILE: bridgeFile, AIO_SESSIE: uid || '' } } } });
    const args = ['-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--include-partial-messages',
      ...(sid ? ['--resume', sid] : []), '--tools', '', '--strict-mcp-config', '--mcp-config', mcp, '--allowedTools', 'mcp__aio', '--setting-sources', '', '--append-system-prompt', prompt()];
    const c = cliCommand(exe);
    // process and buffer belong to this start only: after stop() + ask() a late exit or output of the old process
    // must not touch the new one
    const p = spawn(c.cmd, [...c.pre, ...args], { cwd: dir, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, ...c.env } });
    proc = p;
    let buf = '', err = '';
    p.stdout.setEncoding('utf8');
    p.stdout.on('data', (chunk) => {
      if (proc !== p) return;
      buf += chunk;
      let i;
      while ((i = buf.indexOf('\n')) >= 0) {
        const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
        if (!line) continue;
        let j; try { j = JSON.parse(line); } catch (_) { continue; }
        handle(j);
      }
    });
    p.stderr.on('data', (chunk) => { err += chunk; if (err.length > 4000) err = err.slice(-4000); });
    const ended = (text) => {
      if (proc !== p) return;
      proc = null;
      if (busy) { busy = false; emit({ type: 'error', text }); emit({ type: 'idle' }); }
    };
    // a failed spawn (removed exe) or a closed stdin (EPIPE) is reported in the chat, never an uncaught error in main
    p.on('error', (e) => ended('Claude Code kon niet starten: ' + (e && e.message ? e.message : e)));
    p.stdin.on('error', () => {});
    p.on('exit', (code) => ended(err.trim().split('\n').pop() || `Claude Code stopte (${code})`));
    return p;
  }

  function handle(j) {
    if (j.type === 'rate_limit_event' && j.rate_limit_info) { emit({ type: 'usage', ...usageOf(j.rate_limit_info) }); return; }
    if (j.type === 'system' && j.subtype === 'init' && j.session_id) { sid = j.session_id; if (gesprek && gesprek.sid !== sid) { gesprek.sid = sid; bewaar(); } return; }
    if (j.type === 'stream_event' && j.event && j.event.type === 'content_block_delta' && j.event.delta && j.event.delta.type === 'text_delta') { emit({ type: 'delta', text: j.event.delta.text }); return; }
    if (j.type === 'stream_event' && j.event && j.event.type === 'message_start') { emit({ type: 'turn' }); return; }
    if (j.type === 'assistant' && j.message) {
      for (const c of j.message.content || []) if (c.type === 'tool_use') emit({ type: 'tool', name: String(c.name || '').replace(/^mcp__aio__/, ''), input: c.input || {} });
      return;
    }
    if (j.type === 'user' && j.message) {
      for (const c of j.message.content || []) {
        if (c.type !== 'tool_result') continue;
        const parts = Array.isArray(c.content) ? c.content : [];
        const img = parts.find((p) => p.type === 'image');
        if (img && img.source && img.source.data) emit({ type: 'image', data: img.source.data, mime: img.source.media_type || 'image/jpeg' });
        if (c.is_error) emit({ type: 'toolerror', text: parts.filter((p) => p.type === 'text').map((p) => p.text).join(' ').slice(0, 300) });
      }
      return;
    }
    if (j.type === 'result') { busy = false; emit({ type: 'done', error: j.is_error ? String(j.result || 'Fout') : null }); emit({ type: 'idle' }); }
  }

  return {
    ask(text) {
      if (!gesprek) gesprek = { id: Date.now().toString(36), titel: String(text).replace(/\s+/g, ' ').trim().slice(0, 90), start: Date.now(), laatst: Date.now(), sid: sid || null, items: [] };
      bubbel = null;
      gesprek.items.push({ t: 'ik', text: String(text) });
      bewaar(true);
      if (!proc) start();
      busy = true;
      emit({ type: 'busy' });
      proc.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: String(text) }] } }) + '\n');
    },
    stop() { const p = proc; proc = null; killTree(p); if (busy) { busy = false; emit({ type: 'stopped' }); emit({ type: 'idle' }); } },
    reset() { this.stop(); sid = null; gesprek = null; bubbel = null; emit({ type: 'reset' }); },
    gesprekken() {
      let files = [];
      try { files = fs.readdirSync(gdir).filter((f) => f.endsWith('.json')); } catch (_) {}
      return files.map((f) => leesG(f.slice(0, -5))).filter(Boolean)
        .map((g) => ({ id: g.id, titel: g.titel, start: g.start, laatst: g.laatst, vragen: g.items.filter((i) => i.t === 'ik').length, actief: !!(gesprek && gesprek.id === g.id) }))
        .sort((a, b) => b.laatst - a.laatst);
    },
    gesprek(id) { return leesG(id); },
    hervat(id) {
      const g = leesG(id);
      if (!g) return null;
      this.stop();
      gesprek = g; bubbel = null; sid = g.sid && SESSIE.test(String(g.sid)) ? g.sid : null;
      return g;
    },
    wis(id) {
      const g = leesG(id);
      if (!g) return false;
      if (gesprek && gesprek.id === g.id) this.reset();
      try { fs.unlinkSync(path.join(gdir, veiligId(id) + '.json')); } catch (_) {}
      wisSessie(g.sid);
      return true;
    },
    wisAlles() {
      this.reset();
      let files = [];
      try { files = fs.readdirSync(gdir).filter((f) => f.endsWith('.json')); } catch (_) {}
      for (const f of files) { const g = leesG(f.slice(0, -5)); try { fs.unlinkSync(path.join(gdir, f)); } catch (_) {} if (g) wisSessie(g.sid); }
      return files.length;
    },
    get busy() { return busy; },
    get uid() { return uid; },
    get gesprekId() { return gesprek ? gesprek.id : null; },
    get titel() { return gesprek ? gesprek.titel : null; },
    peek() {
      const exe = cli();
      if (!exe) return Promise.resolve(null);
      fs.mkdirSync(dir, { recursive: true });
      let c; try { c = cliCommand(exe); } catch (_) { return Promise.resolve(null); }
      return new Promise((resolve) => {
        const p = spawn(c.cmd, [...c.pre, '-p', '--input-format', 'stream-json', '--output-format', 'stream-json', '--verbose', '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--model', 'haiku', '--no-session-persistence'],
          { cwd: dir, windowsHide: true, env: { ...process.env, ELECTRON_RUN_AS_NODE: undefined, ...c.env } });
        let b = '', done = false, timer = 0;
        const fin = (v) => { if (done) return; done = true; clearTimeout(timer); killTree(p); resolve(v); };
        p.stdout.setEncoding('utf8');
        p.stdout.on('data', (chunk) => { b += chunk; const m = b.split('\n').map((l) => { try { return JSON.parse(l); } catch (_) { return null; } }).find((j) => j && j.type === 'rate_limit_event'); if (m) fin(usageOf(m.rate_limit_info)); });
        p.on('error', () => fin(null));
        p.stdin.on('error', () => {});
        p.on('exit', () => fin(null));
        timer = setTimeout(() => fin(null), 60000);
        p.stdin.write(JSON.stringify({ type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'ok' }] } }) + '\n');
      });
    },
  };
}

module.exports = { createChat, cliCommand, killTree };
