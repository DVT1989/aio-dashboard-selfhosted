'use strict';

const fs = require('fs');
const path = require('path');
const os = require('os');
const http = require('http');

const BRIDGE = process.env.AIO_BRIDGE_FILE || path.join(process.env.APPDATA || path.join(os.homedir(), 'Library', 'Application Support'), 'AIO Dashboard', 'claude-bridge.json');
const svc = { service: { type: 'string', description: 'Id or exact name of the service (see list_services)' } };
const TOOLS = [
  { name: 'list_services', description: 'List the services (tabs) in AIO Dashboard, with which ones Claude may access.', inputSchema: { type: 'object', properties: {} } },
  { name: 'open_service', description: 'Show a service in AIO Dashboard (loads it if needed).', inputSchema: { type: 'object', properties: svc, required: ['service'] } },
  { name: 'get_page', description: 'Read the current page of a service: visible text (default), HTML of a selector, or all links.', inputSchema: { type: 'object', properties: { ...svc, mode: { type: 'string', enum: ['text', 'html', 'links'] }, selector: { type: 'string' }, max_chars: { type: 'number' } }, required: ['service'] } },
  { name: 'screenshot', description: 'Screenshot of a service (it is brought to the front).', inputSchema: { type: 'object', properties: svc, required: ['service'] } },
  { name: 'find', description: 'List the visible interactive elements (buttons, links, fields, menus, options, checkboxes) with a ref number, optionally filtered by text. Use the ref with click, type or select_option.', inputSchema: { type: 'object', properties: { ...svc, query: { type: 'string' } }, required: ['service'] } },
  { name: 'select_option', description: 'Choose an option in a dropdown (select) by its text or value.', inputSchema: { type: 'object', properties: { ...svc, ref: { type: 'string' }, selector: { type: 'string' }, option: { type: 'string' } }, required: ['service', 'option'] } },
  { name: 'click', description: 'Click an element (ref from find, or a CSS selector) or a point (x, y in page pixels).', inputSchema: { type: 'object', properties: { ...svc, ref: { type: 'string' }, selector: { type: 'string' }, x: { type: 'number' }, y: { type: 'number' }, button: { type: 'string', enum: ['left', 'right', 'middle'] }, clicks: { type: 'number' } }, required: ['service'] } },
  { name: 'type', description: 'Type text, optionally into an element (ref or selector) first; submit presses Enter.', inputSchema: { type: 'object', properties: { ...svc, text: { type: 'string' }, ref: { type: 'string' }, selector: { type: 'string' }, submit: { type: 'boolean' } }, required: ['service', 'text'] } },
  { name: 'press_key', description: 'Press a key (Enter, Tab, Escape, Backspace, ArrowDown, ...).', inputSchema: { type: 'object', properties: { ...svc, key: { type: 'string' } }, required: ['service', 'key'] } },
  { name: 'scroll', description: 'Scroll the page vertically by dy pixels (negative is up).', inputSchema: { type: 'object', properties: { ...svc, dy: { type: 'number' } }, required: ['service'] } },
  { name: 'navigate', description: 'Go to a url, or back / forward / reload.', inputSchema: { type: 'object', properties: { ...svc, url: { type: 'string' }, action: { type: 'string', enum: ['back', 'forward', 'reload'] } }, required: ['service'] } },
  { name: 'evaluate', description: 'Run JavaScript in the page and return the result as JSON. Last resort: prefer find + click/type (visible mouse and keyboard); use evaluate only to read data or when clicking did not work.', inputSchema: { type: 'object', properties: { ...svc, script: { type: 'string' } }, required: ['service', 'script'] } },
  { name: 'wait_for', description: 'Wait until a selector exists on the page.', inputSchema: { type: 'object', properties: { ...svc, selector: { type: 'string' }, timeout_ms: { type: 'number' } }, required: ['service', 'selector'] } },
  { name: 'memory_list', description: 'List your saved memory notes (they also come with every new conversation). The memory syncs with the AIO configuration of the user to all their pcs.', inputSchema: { type: 'object', properties: {} } },
  { name: 'memory_add', description: 'Save a short note to remember for later: something the user asked you to remember, a preference, a way of working, where something is in a service, which klant belongs to which work. One fact per note.', inputSchema: { type: 'object', properties: { text: { type: 'string' } }, required: ['text'] } },
  { name: 'memory_remove', description: 'Remove a memory note that is wrong or outdated (id from memory_list).', inputSchema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } },
  { name: 'ft_read', description: 'Read FocusTrack, the automatic time registration in AIO Dashboard. what: dag (blocks of a day with van/tot, klant, status bevestigd|zeker|gok|onbekend, suggesties, apps/titles; hours per klant), week (hours per klant per day), klanten, suggesties (new klant suggestions), status (what is being tracked now), instellingen, werkplekken, favorieten, regels (learned/manual rules with id, weight, source, on/off; filter with klant, date = learned/changed that day, zoek = text; default max 60, use limit), ongedaan (recent changes with their ongedaanId). date: YYYY-MM-DD, default today.', inputSchema: { type: 'object', properties: { what: { type: 'string', enum: ['dag', 'week', 'klanten', 'suggesties', 'status', 'instellingen', 'werkplekken', 'favorieten', 'regels', 'ongedaan'] }, date: { type: 'string' }, klant: { type: 'string', description: 'with what: regels, only the rules of this klant' }, zoek: { type: 'string', description: 'with what: regels, text filter (e.g. youtube)' }, limit: { type: 'number', description: 'with what: regels, max rows (default 60)' } } } },
  { name: 'ft_write', description: 'Change FocusTrack. Times are "HH:MM" on date (YYYY-MM-DD, default today). klant is a klant name (or "intern" / "prive"); nieuweKlant creates one. Actions: toewijzen {van, tot, klant} assign a block (FocusTrack learns from it); samenvoegen {blokken: [{van, tot}, ...], klant} merge blocks into one klant; bereikSchrijven {van, tot, klant} write a time range; tijdSchrijven {van, tot, klant} add time where nothing was recorded (phone, on site); bevestigDag {} confirm the day; bevestigBlok {van, tot, klant}; bevestigingOngedaan {}; ongedaanToewijzing {van, tot}; ongedaan {token?, alleen?} undoes a change exactly: every change returns a short ongedaanId (e.g. u_mabc12) - pass it as token; without token the last change is undone; alleen: "regels" undoes only what was learned and keeps the blocks; ongedaanLijst {} lists recent changes with their ids; tijdWeghalen {van, tot} removes a stretch so it counts nowhere (shown hatched); wegTerug {van, tot} puts removed time back; add leer: false to toewijzen / samenvoegen / bevestigBlok / bevestigDag to assign without learning (sick day, holiday, whole day at a klant); dagOpslaan {notitie?, klant?, van?, tot?, weg?} day note / whole day at a klant; klantMaken {naam, soort: klant|intern|prive}; klantWijzig {id, naam?, kleur?, actief?}; regelAan {id, actief}; suggestieMaakKlant {term, naam}; suggestieNegeer {term}; pauzeAanpassen {oudVan, oudTot, van, tot}; pauzeWeg {van, tot}; pauzeStart {}; pauzeStop {}. Read the day with ft_read first and tell the user what you changed.', inputSchema: { type: 'object', properties: { action: { type: 'string' }, date: { type: 'string' }, van: { type: 'string' }, tot: { type: 'string' }, klant: { type: 'string' }, nieuweKlant: { type: 'string' }, blokken: { type: 'array', items: { type: 'object', properties: { van: { type: 'string' }, tot: { type: 'string' } } } }, notitie: { type: 'string' }, naam: { type: 'string' }, soort: { type: 'string' }, id: { type: 'number' }, kleur: { type: 'string' }, actief: { type: 'boolean' }, term: { type: 'string' }, oudVan: { type: 'string' }, oudTot: { type: 'string' }, weg: { type: 'boolean' }, token: { type: 'string', description: 'ongedaanId of the change to undo (action ongedaan)' }, alleen: { type: 'string', enum: ['regels'] }, leer: { type: 'boolean', description: 'false: do not learn from this assignment' } }, required: ['action'] } },
  { name: 'ft_werk', description: 'Tell FocusTrack which klant (and short topic) this Claude Code conversation is working for. The time this Claude Code window is in front is then registered on that klant. klant: a klant name, "intern" or "prive". onderwerp: short topic in Dutch.', inputSchema: { type: 'object', properties: { klant: { type: 'string' }, onderwerp: { type: 'string' } }, required: ['klant'] } },
  { name: 'ft_open', description: 'Show the FocusTrack window in AIO Dashboard at a view (vandaag, week, klanten, instellingen) and date. After that FocusTrack can also be used with find / click / screenshot as service "focustrack".', inputSchema: { type: 'object', properties: { view: { type: 'string', enum: ['vandaag', 'week', 'klanten', 'instellingen'] }, date: { type: 'string' } } } },
];
const INSTRUCTIONS = 'AIO Dashboard tools. Work like a person with a mouse: find the element (find), then click / type / select_option with its ref, and check with a screenshot. Use evaluate only to read data or when a click did not work. FocusTrack (time registration) is available through ft_read / ft_write / ft_open and as service "focustrack".'
  + ' Time registration of this conversation: as soon as you know which klant (customer) the work in this conversation is for, call ft_werk with klant and a short onderwerp (topic, Dutch, max 8 words), and call it again when the work moves to another klant or topic. Derive the klant from the conversation (tenant, ticket, server or device names, the project folder; AIO Dashboard / FocusTrack / own tooling = intern; personal matters = prive). If you cannot tell, use ft_read what=klanten or ask in one short line. After the call, mention it in one short line, e.g. "⏱ Contoso". The user can correct it any time with "/klant <naam>" or by just saying the klant; then call ft_werk with that klant.';

function callBridge(name, args) {
  let b;
  try { b = JSON.parse(fs.readFileSync(BRIDGE, 'utf8')); } catch (_) { return Promise.reject(new Error('AIO Dashboard is not running or Claude Code access is off (AIO › Instellingen › Gedrag › Claude Code).')); }
  const data = JSON.stringify(args || {});
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port: b.port, path: '/tool/' + encodeURIComponent(name), method: 'POST', headers: { authorization: 'Bearer ' + b.token, 'x-aio-sessie': process.env.AIO_SESSIE || '', 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) }, timeout: 90000 }, (res) => {
      let body = '';
      res.on('data', (c) => (body += c));
      res.on('end', () => { let j = {}; try { j = JSON.parse(body); } catch (_) {} if (res.statusCode === 200) resolve(j.result); else reject(new Error(j.error || 'AIO Dashboard error ' + res.statusCode)); });
    });
    req.on('error', () => reject(new Error('Cannot reach AIO Dashboard. Is it running with Claude Code access on?')));
    req.on('timeout', () => req.destroy(new Error('AIO Dashboard did not answer in time')));
    req.end(data);
  });
}

const write = (msg) => process.stdout.write(JSON.stringify(msg) + '\n');
async function onMessage(m) {
  if (m.id === undefined) return;
  try {
    if (m.method === 'initialize') return write({ jsonrpc: '2.0', id: m.id, result: { protocolVersion: (m.params && m.params.protocolVersion) || '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'aio-dashboard', version: '1.1.0' }, instructions: INSTRUCTIONS } });
    if (m.method === 'ping') return write({ jsonrpc: '2.0', id: m.id, result: {} });
    if (m.method === 'tools/list') return write({ jsonrpc: '2.0', id: m.id, result: { tools: TOOLS } });
    if (m.method === 'tools/call') {
      const { name, arguments: args } = m.params || {};
      try {
        const r = await callBridge(name, name === 'ft_werk' ? { ...(args || {}), cwd: process.env.CLAUDE_PROJECT_DIR || process.cwd() } : args);
        const content = r && r.__image ? [{ type: 'image', data: r.__image, mimeType: 'image/jpeg' }, { type: 'text', text: `${r.width}x${r.height}. Pixel positions in this image can be passed to click as x, y. Prefer find + ref for buttons and fields.` }] : [{ type: 'text', text: typeof r === 'string' ? r : JSON.stringify(r, null, 1) }];
        return write({ jsonrpc: '2.0', id: m.id, result: { content } });
      } catch (e) { return write({ jsonrpc: '2.0', id: m.id, result: { content: [{ type: 'text', text: e.message }], isError: true } }); }
    }
    write({ jsonrpc: '2.0', id: m.id, error: { code: -32601, message: 'Method not found' } });
  } catch (e) { write({ jsonrpc: '2.0', id: m.id, error: { code: -32603, message: e.message } }); }
}

let buf = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => {
  buf += c;
  let i;
  while ((i = buf.indexOf('\n')) >= 0) { const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1); if (line) { try { onMessage(JSON.parse(line)); } catch (_) {} } }
});
process.stdin.on('end', () => process.exit(0));
