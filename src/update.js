'use strict';

const fs = require('fs');
const path = require('path');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const { spawn } = require('child_process');
const crypto = require('crypto');

const parts = (v) => String(v || '').split('.').map((n) => parseInt(n, 10) || 0);
function newer(a, b) {
  const x = parts(a), y = parts(b);
  for (let i = 0; i < 3; i++) if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0);
  return false;
}
const kindFor = (platform, arch) => (platform === 'win32' ? 'windows' : platform === 'darwin' ? (arch === 'arm64' ? 'mac-arm64' : 'mac-x64') : null);

function pick(rel, current, platform = process.platform, arch = process.arch) {
  const kind = kindFor(platform, arch);
  const f = kind && rel && Array.isArray(rel.files) ? rel.files.find((x) => x.kind === kind) : null;
  return f && newer(f.version, current) ? f : null;
}

// idleMs: abort when no data arrived for that long (a stalled connection would otherwise hang the update forever)
async function download(cloud, f, dir, onProgress, idleMs = 60000) {
  const ctl = new AbortController();
  let idle = setTimeout(() => ctl.abort(), idleMs);
  const poke = () => { clearTimeout(idle); idle = setTimeout(() => ctl.abort(), idleMs); };
  const out = path.join(dir, path.basename(f.file));
  const tmp = out + '.part';
  let got = 0, total = 0;
  const hash = crypto.createHash('sha256');
  try {
    const r = await fetch(cloud.server() + '/downloads/' + encodeURIComponent(f.file), { headers: { authorization: 'Bearer ' + cloud.token() }, redirect: 'manual', signal: ctl.signal });
    if (!r.ok || !r.body) throw new Error(`Download mislukt (${r.status})`);
    fs.mkdirSync(dir, { recursive: true });
    total = Number(r.headers.get('content-length')) || f.size || 0;
    await pipeline(Readable.fromWeb(r.body), async function* (src) {
      for await (const c of src) { poke(); got += c.length; hash.update(c); if (total && onProgress) onProgress(got / total); yield c; }
    }, fs.createWriteStream(tmp));
  } catch (e) {
    fs.rmSync(tmp, { force: true });
    throw ctl.signal.aborted ? new Error('Download staat stil: geen verbinding met de server') : e;
  } finally { clearTimeout(idle); }
  if (total && got !== total) { fs.rmSync(tmp, { force: true }); throw new Error('Download onvolledig'); }
  // the server publishes a sha256 per file: never run an installer that doesn't match it
  if (f.sha256 && hash.digest('hex') !== String(f.sha256).toLowerCase()) { fs.rmSync(tmp, { force: true }); throw new Error('Download klopt niet (controlegetal wijkt af); de update is niet geïnstalleerd'); }
  fs.renameSync(tmp, out);
  return out;
}

// Resolves once the installer process really started; rejects when it could not (blocked by antivirus, file gone), so
// the caller only quits the app when the update is actually under way.
function install(file) {
  return new Promise((resolve, reject) => {
    let p;
    try { p = spawn(file, ['--updated', '/S', '--force-run'], { detached: true, stdio: 'ignore' }); } catch (e) { reject(e); return; }
    p.once('spawn', () => { p.unref(); resolve(); });
    p.once('error', (e) => reject(new Error('Installatie kon niet starten: ' + (e && e.message ? e.message : e))));
  });
}

module.exports = { newer, pick, download, install };
