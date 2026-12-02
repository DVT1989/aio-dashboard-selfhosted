'use strict';
// Claude Code conversations on this pc: activity from the transcripts, klant from ft_werk, window recognition.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { createClaudeWerk, isClaudeVenster, onderwerpUitTitel } = require('../src/tt/claude-werk');

function huis() {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'cw-'));
  const schrijf = (cfg, proj, id, regels, sub) => {
    const d = path.join(home, cfg, 'projects', proj, ...(sub ? [id, 'subagents'] : []));
    fs.mkdirSync(d, { recursive: true });
    const f = path.join(d, (sub ? 'agent-1' : id) + '.jsonl');
    fs.appendFileSync(f, regels.map((r) => JSON.stringify(r)).join('\n') + '\n');
    return f;
  };
  return { home, schrijf };
}
const ID1 = '11111111-aaaa-bbbb-cccc-000000000001', ID2 = '22222222-aaaa-bbbb-cccc-000000000002';

test('busy conversation: last written, with folder and first question; klant via zet', () => {
  const { home, schrijf } = huis();
  const dir = path.join(home, 'data');
  schrijf('.claude', 'C--werk-a', ID1, [{ type: 'user', cwd: 'C:\\werk\\a', message: { role: 'user', content: 'Zet de iframe in SharePoint van Contoso' } }]);
  const cw = createClaudeWerk({ dir, home });
  cw.scan();
  let h = cw.huidig();
  assert.equal(h.id, ID1); assert.equal(h.cwd, 'C:\\werk\\a'); assert.equal(h.klant, '');
  assert.match(h.eerste, /iframe in SharePoint/);
  // a second account folder (.claude-prive) writes later: that one is busy now
  schrijf('.claude-prive', 'C--werk-b', ID2, [{ type: 'user', cwd: 'C:\\werk\\b', message: { role: 'user', content: [{ type: 'text', text: 'AIO bug' }] } }]);
  const t = Date.now() / 1000 + 5; fs.utimesSync(path.join(home, '.claude-prive', 'projects', 'C--werk-b', ID2 + '.jsonl'), t, t);
  cw.scan();
  assert.equal(cw.huidig().id, ID2);
  // ft_werk from the folder of the first conversation goes to that one, even though the other wrote last
  const r = cw.zet({ klant: 'Contoso', onderwerp: 'iframe SharePoint', cwd: 'c:/werk/a/' });
  assert.equal(r.id, ID1);
  const r2 = cw.zet({ klant: 'Intern', onderwerp: 'AIO bug', cwd: '' });
  assert.equal(r2.id, ID2);
  h = cw.huidig(); assert.equal(h.klant, 'Intern'); assert.equal(h.onderwerp, 'AIO bug');
  // kept on disk for the next start
  const cw2 = createClaudeWerk({ dir, home }); cw2.scan();
  assert.equal(cw2.huidig().klant, 'Intern');
});

test('subagent lines count for their conversation; AIO\'s own chat folder and old transcripts do not', () => {
  const { home, schrijf } = huis();
  let nu = Date.now();
  const f = schrijf('.claude', 'p', ID1, [{ type: 'user', cwd: 'C:\\p', message: { content: 'x' } }]);
  const oud = nu / 1000 - 3600; fs.utimesSync(f, oud, oud);
  const cw = createClaudeWerk({ dir: path.join(home, 'd'), home, overslaan: ['C:\\Users\\x\\AppData\\Roaming\\AIO Dashboard\\claude-chat'], now: () => nu });
  cw.scan();
  assert.equal(cw.huidig(), null, 'an hour old: not busy');
  schrijf('.claude', 'p', ID1, [{ type: 'assistant', cwd: 'C:\\p' }], true);   // a subagent of that conversation works
  cw.scan();
  assert.equal(cw.huidig().id, ID1);
  schrijf('.claude', 'q', ID2, [{ type: 'user', cwd: 'C:\\Users\\x\\AppData\\Roaming\\AIO Dashboard\\claude-chat', message: { content: 'y' } }]);
  const t = Date.now() / 1000 + 9; fs.utimesSync(path.join(home, '.claude', 'projects', 'q', ID2 + '.jsonl'), t, t);
  nu = Date.now() + 10000; cw.scan();
  assert.equal(cw.huidig().id, ID1, 'the AIO chat itself is skipped (AIO counts it already)');
  nu = Date.now() + 11 * 60000;
  assert.equal(cw.huidig(), null, '10 minutes without a line: no longer busy');
});

test('Claude Code windows', () => {
  assert.ok(isClaudeVenster({ app: 'WindowsTerminal.exe', title: '✳ Iframe in SharePoint-pagina Contoso' }));
  assert.ok(isClaudeVenster({ app: 'WindowsTerminal.exe', title: '◐ Claude Code' }));
  assert.ok(isClaudeVenster({ app: 'cmd.exe', title: 'C:\\WINDOWS\\system32\\cmd.exe - claude  --dangerously-skip-permissions' }));
  assert.ok(isClaudeVenster({ app: 'chrome.exe', title: 'Claude Code - Google Chrome' }));
  assert.ok(isClaudeVenster({ app: 'claude.exe', title: 'Claude' }));
  assert.ok(!isClaudeVenster({ app: 'WindowsTerminal.exe', title: 'Windows PowerShell' }));
  assert.ok(!isClaudeVenster({ app: 'chrome.exe', title: 'Claude - Google Chrome' }), 'claude.ai chat is not Claude Code');
  assert.ok(!isClaudeVenster({ app: 'outlook.exe', title: 'Claude Code nieuwsbrief' }));
  assert.equal(onderwerpUitTitel('✳ Iframe in SharePoint-pagina Contoso'), 'Iframe in SharePoint-pagina Contoso');
  assert.equal(onderwerpUitTitel('Claude Code - Google Chrome'), 'Claude Code');
});

test('capture: Claude Code in front gives its topic and the klant as hint', () => {
  const { Capture } = require('../src/tt/capture');
  const c = new Capture({ now: () => 1, getWindow: () => null, getIdleSeconds: () => 0, claude: (w) => (isClaudeVenster(w) ? { klant: 'Contoso', title: 'Claude Code · iframe' } : null) });
  c.hide = [];
  const a = c.context({ app: 'WindowsTerminal.exe', title: '✳ iframe' }, 1);
  assert.deepEqual([a.source, a.service, a.hint, a.title], ['claude', 'Claude Code', 'Contoso', 'Claude Code · iframe']);
  const b = c.context({ app: 'WindowsTerminal.exe', title: 'Windows PowerShell' }, 1);
  assert.equal(b.source, 'win'); assert.equal(b.hint, '');
});
