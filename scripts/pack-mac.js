'use strict';
// Builds the macOS download on any OS (no Mac needed): the official Electron app for macOS with AIO Dashboard inside,
// zipped with the Unix permissions and symlinks intact, plus an install script that copies it to Programma's,
// removes the download quarantine and signs it ad hoc (codesign is part of every Mac). Not signed by Apple.
//   node scripts/pack-mac.js            -> dist/mac/AIO-Dashboard-<version>-mac-arm64.zip and ...-x64.zip
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const yauzl = require('yauzl');
const yazl = require('yazl');

const ROOT = path.join(__dirname, '..');
const pkg = require(path.join(ROOT, 'package.json'));
const ELECTRON = require(path.join(ROOT, 'node_modules', 'electron', 'package.json')).version;
const APP = 'AIO Dashboard';
const CACHE = path.join(process.env.LOCALAPPDATA || require('os').tmpdir(), 'aio-mac-cache');
const OUT = path.join(ROOT, 'dist', 'mac');

async function download(arch) {
  fs.mkdirSync(CACHE, { recursive: true });
  const file = path.join(CACHE, `electron-v${ELECTRON}-darwin-${arch}.zip`);
  if (fs.existsSync(file) && fs.statSync(file).size > 50e6) return file;
  const url = `https://github.com/electron/electron/releases/download/v${ELECTRON}/electron-v${ELECTRON}-darwin-${arch}.zip`;
  console.log('download', url);
  const r = await fetch(url, { redirect: 'follow' });
  if (!r.ok) throw new Error(`download ${r.status}`);
  fs.writeFileSync(file + '.part', Buffer.from(await r.arrayBuffer()));
  fs.renameSync(file + '.part', file);
  return file;
}

// Only the names shown to the user change; the executable stays "Electron" so Electron finds its helper apps.
function infoPlist(xml) {
  const set = (key, value) => {
    const re = new RegExp(`(<key>${key}</key>\\s*<string>)[^<]*(</string>)`);
    if (re.test(xml)) xml = xml.replace(re, `$1${value}$2`);
    else xml = xml.replace(/<\/dict>\s*<\/plist>\s*$/, `\t<key>${key}</key>\n\t<string>${value}</string>\n</dict>\n</plist>\n`);
  };
  // Electron's demo app (default_app.asar) is left out, so its integrity entry goes too
  xml = xml.replace(/\s*<key>ElectronAsarIntegrity<\/key>\s*<dict>[\s\S]*?<\/dict>\s*<\/dict>/, '');
  set('CFBundleName', APP);
  set('CFBundleDisplayName', APP);
  set('CFBundleIdentifier', 'app.aio-dashboard.desktop');
  set('CFBundleShortVersionString', pkg.version);
  set('CFBundleVersion', pkg.version);
  set('NSAppleEventsUsageDescription', 'FocusTrack leest de naam van het venster waarin je werkt, om je tijd per klant te registreren.');
  set('NSHumanReadableCopyright', 'AIO Dashboard contributors');
  return xml;
}

const INSTALL = [
  '#!/bin/bash',
  "# Installs AIO Dashboard in Applications. Double-click; the first time: right-click > Open.",
  'cd "$(dirname "$0")"',
  `APP="${APP}.app"`,
  'echo "AIO Dashboard wordt geinstalleerd in Programma\'s..."',
  `osascript -e 'quit app "${APP}"' >/dev/null 2>&1`,
  'rm -rf "/Applications/$APP"',
  'ditto "$APP" "/Applications/$APP" || { echo "Kopieren mislukt."; exit 1; }',
  'xattr -dr com.apple.quarantine "/Applications/$APP" 2>/dev/null',
  'codesign --force --deep --sign - "/Applications/$APP" >/dev/null 2>&1',
  'echo "Klaar. AIO Dashboard wordt geopend."',
  'open "/Applications/$APP"',
  '',
].join('\n');

const README = `AIO Dashboard ${pkg.version} voor macOS

Installeren
1. Pak dit zip-bestand uit (dubbelklik).
2. Rechtermuisknop op "Installeren.command" > Open > Open.
   De eerste keer vraagt macOS of je dit wilt openen: het is niet door Apple ondertekend.
3. AIO Dashboard staat daarna in Programma's en opent vanzelf.

Liever slepen?
Sleep "AIO Dashboard.app" naar Programma's. De eerste keer: rechtermuisknop > Open.
Zegt macOS dat de app "beschadigd" is, voer dan in Terminal uit:
  xattr -cr "/Applications/AIO Dashboard.app"

FocusTrack
macOS vraagt de eerste keer toestemming om "System Events" te bedienen en voor
Toegankelijkheid. Sta die toe in Systeeminstellingen > Privacy en beveiliging,
anders registreert FocusTrack alleen de naam van de app en niet de venstertitel.

Welke download: Apple Silicon (M1, M2, M3, M4) = arm64, Intel = x64.
`;

function listFiles(dir, base = dir) {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) out.push(...listFiles(p, base)); else out.push(path.relative(base, p).split(path.sep).join('/'));
  }
  return out;
}

function pack(arch, srcZip) {
  return new Promise((resolve, reject) => {
    fs.mkdirSync(OUT, { recursive: true });
    const dest = path.join(OUT, `AIO-Dashboard-${pkg.version}-mac-${arch}.zip`);
    const zip = new yazl.ZipFile();
    const top = `${APP}/`;
    const appRoot = `${top}${APP}.app/`;
    let links = 0, files = 0;
    zip.outputStream.pipe(fs.createWriteStream(dest)).on('close', () => resolve({ dest, links, files }));
    yauzl.open(srcZip, { lazyEntries: true, autoClose: true }, (err, z) => {
      if (err) return reject(err);
      z.readEntry();
      z.on('entry', (e) => {
        const name = e.fileName;
        if (!name.startsWith('Electron.app/')) { z.readEntry(); return; }                    // licence files etc. outside the app
        const rel = name.slice('Electron.app/'.length);
        if (rel === 'Contents/Resources/default_app.asar') { z.readEntry(); return; }          // our app replaces Electron's demo
        const out = appRoot + rel;
        const mode = (e.externalFileAttributes >>> 16) & 0xffff;
        const opts = { mtime: e.getLastModDate(), mode: mode || (name.endsWith('/') ? 0o40755 : 0o100644) };
        if (name.endsWith('/')) { zip.addEmptyDirectory(out, opts); z.readEntry(); return; }
        // raw bytes + inflate ourselves: yauzl's inflate stream never ends for some entries under Node 26
        z.openReadStream(e, e.compressionMethod === 8 ? { decompress: false } : {}, (er, rs) => {
          if (er) return reject(er);
          const chunks = [];
          rs.on('data', (c) => chunks.push(c));
          rs.on('end', () => {
            let data = Buffer.concat(chunks);
            if (e.compressionMethod === 8) data = zlib.inflateRawSync(data);
            if (data.length !== e.uncompressedSize) return reject(new Error('Onjuiste grootte: ' + name));
            if (rel === 'Contents/Info.plist') data = Buffer.from(infoPlist(data.toString('utf8')), 'utf8');
            if (rel === 'Contents/Resources/electron.icns') data = fs.readFileSync(path.join(ROOT, 'build', 'icon.icns'));
            if ((mode & 0o170000) === 0o120000) links++;
            zip.addBuffer(data, out, opts); files++;
            z.readEntry();
          });
        });
      });
      z.on('end', () => {
        // the app itself: package.json + src (no node_modules: the only native module, koffi, is used on Windows only)
        const appDir = `${appRoot}Contents/Resources/app/`;
        zip.addBuffer(Buffer.from(JSON.stringify({ name: pkg.name, productName: APP, version: pkg.version, main: pkg.main, description: pkg.description, author: pkg.author }, null, 2)), appDir + 'package.json', { mode: 0o100644 });
        for (const f of listFiles(path.join(ROOT, 'src'))) zip.addFile(path.join(ROOT, 'src', f), appDir + 'src/' + f, { mode: 0o100644 });
        zip.addBuffer(Buffer.from(INSTALL), top + 'Installeren.command', { mode: 0o100755 });
        zip.addBuffer(Buffer.from(README), top + 'LEES MIJ.txt', { mode: 0o100644 });
        zip.end();
      });
    });
  });
}

(async () => {
  for (const arch of ['arm64', 'x64']) {
    const src = await download(arch);
    const r = await pack(arch, src);
    console.log(`${path.basename(r.dest)}: ${(fs.statSync(r.dest).size / 1048576).toFixed(0)} MB, ${r.files} bestanden, ${r.links} symlinks`);
  }
})().catch((e) => { console.error(e); process.exit(1); });
