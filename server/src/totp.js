'use strict';

// Time-based one-time codes (RFC 6238, the 6-digit codes of Google/Microsoft Authenticator), without dependencies.

const crypto = require('crypto');

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
function base32(buf) {
  let bits = 0, value = 0, out = '';
  for (const b of buf) {
    value = (value << 8) | b; bits += 8;
    while (bits >= 5) { out += B32[(value >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(value << (5 - bits)) & 31];
  return out;
}
function unbase32(s) {
  const clean = String(s).toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0, value = 0; const out = [];
  for (const c of clean) {
    value = (value << 5) | B32.indexOf(c); bits += 5;
    if (bits >= 8) { out.push((value >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

const newSecret = () => base32(crypto.randomBytes(20));

function hotp(secret, counter) {
  const msg = Buffer.alloc(8);
  msg.writeBigUInt64BE(BigInt(counter));
  const mac = crypto.createHmac('sha1', unbase32(secret)).update(msg).digest();
  const o = mac[mac.length - 1] & 15;
  const n = ((mac[o] & 127) << 24) | (mac[o + 1] << 16) | (mac[o + 2] << 8) | mac[o + 3];
  return String(n % 1e6).padStart(6, '0');
}

const STEP = 30000;
const code = (secret, now = Date.now()) => hotp(secret, Math.floor(now / STEP));

/** The time step the code belongs to (one step of clock drift either way), or -1. Callers refuse a step used before. */
function verify(secret, input, now = Date.now()) {
  const c = String(input || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(c) || !secret) return -1;
  const t = Math.floor(now / STEP);
  for (const d of [0, -1, 1]) {
    const a = Buffer.from(hotp(secret, t + d)), b = Buffer.from(c);
    if (crypto.timingSafeEqual(a, b)) return t + d;
  }
  return -1;
}

const uri = (secret, account, issuer = 'AIO Dashboard') =>
  `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(account)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

module.exports = { newSecret, code, verify, uri, base32, unbase32 };
