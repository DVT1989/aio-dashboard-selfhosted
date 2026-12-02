'use strict';

const { execFile } = require('child_process');

const KEY = 'HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\CapabilityAccessManager\\ConsentStore\\microphone';

function micInUse(output) {
  const users = [];
  let cur = null;
  for (const line of String(output).split(/\r?\n/)) {
    if (/^HKEY_/i.test(line)) cur = line.trim();
    else if (cur && /LastUsedTimeStop\s+REG_QWORD\s+0x0\s*$/i.test(line)) users.push(cur.split('\\').pop().replace(/#/g, '\\').toLowerCase());
  }
  return users;
}

function createPresence({ activeApp, platform = process.platform, run = execFile }) {
  let mic = [], at = 0, busy = false;
  const refresh = () => {
    if (busy || platform !== 'win32') return;
    busy = true;
    run('reg', ['query', KEY, '/s', '/v', 'LastUsedTimeStop'], { windowsHide: true, timeout: 8000 }, (err, out) => {
      busy = false; at = Date.now();
      mic = err && !out ? [] : micInUse(out);
    });
  };
  return {
    aanwezig(apps, idle = 0) {
      if (Date.now() - at > 15000) refresh();
      const lijst = (apps || []).map((a) => String(a).toLowerCase()).filter(Boolean);
      if (!lijst.length) return false;
      const fg = String((activeApp() || {}).app || '').toLowerCase().replace(/\.exe$/, '');
      if (idle < 45 * 60 && fg && lijst.some((a) => fg === a || fg.includes(a))) return true;
      return mic.some((m) => lijst.some((a) => m.includes(a) || (a.includes('teams') && m.startsWith('msteams'))));
    },
    micUsers: () => mic.slice(),
  };
}

module.exports = { createPresence, micInUse };
