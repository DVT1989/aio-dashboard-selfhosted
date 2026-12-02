'use strict';
// A zip of one flat folder, without a dependency (the browser extension download).
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

function zip(dir, prefix) {
  const parts = []; const central = []; let offset = 0;
  const files = fs.readdirSync(dir).sort();
  for (const f of files) {
    const name = Buffer.from(`${prefix}/${f}`); const raw = fs.readFileSync(path.join(dir, f)); const data = zlib.deflateRawSync(raw);
    const meta = Buffer.alloc(26);   // the part both headers share: version .. extra length
    meta.writeUInt16LE(20, 0); meta.writeUInt16LE(0x800, 2); meta.writeUInt16LE(8, 4); meta.writeUInt16LE(0, 6); meta.writeUInt16LE(0x21, 8);
    meta.writeUInt32LE(zlib.crc32(raw), 10); meta.writeUInt32LE(data.length, 14); meta.writeUInt32LE(raw.length, 18); meta.writeUInt16LE(name.length, 22);
    parts.push(Buffer.from('PK\x03\x04', 'latin1'), meta, name, data);
    const tail = Buffer.alloc(14); tail.writeUInt32LE(offset, 10);
    central.push(Buffer.from('PK\x01\x02\x14\x00', 'latin1'), meta, tail, name);
    offset += 30 + name.length + data.length;
  }
  const dirBuf = Buffer.concat(central); const end = Buffer.alloc(22);
  end.write('PK\x05\x06', 0, 'latin1'); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dirBuf.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dirBuf, end]);
}

module.exports = { zip };
