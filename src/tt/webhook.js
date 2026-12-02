'use strict';

// Optional local listener for the browser extension (Chrome/Edge). The extension can only speak HTTP, so this
// is the ONE place a port is used: off by default, 127.0.0.1 only, and it accepts nothing but the tab heartbeat.

const http = require('http');

const PORT = 7601;
const ALLOWED_ORIGIN = /^(chrome|moz|edge)-extension:\/\/[a-z0-9-]+$/i;

function start(onTab, port = Number(process.env.AIO_FT_EXT_PORT) || PORT) {
  const hosts = new Set([`127.0.0.1:${port}`, `localhost:${port}`]);
  const server = http.createServer((req, res) => {
    const origin = req.headers.origin;
    const send = (status, obj) => {
      const h = { 'content-type': 'application/json' };
      if (origin && ALLOWED_ORIGIN.test(origin)) {
        h['access-control-allow-origin'] = origin; h['access-control-allow-headers'] = 'content-type'; h['access-control-allow-methods'] = 'POST, OPTIONS';
      }
      res.writeHead(status, h); res.end(JSON.stringify(obj));
    };
    if (!hosts.has(String(req.headers.host || ''))) return send(403, { detail: 'Host niet toegestaan' });          // DNS rebinding
    if (origin && !ALLOWED_ORIGIN.test(origin)) return send(403, { detail: 'Origin niet toegestaan' });            // other websites
    if (req.method === 'OPTIONS') return send(204, {});
    if (req.method !== 'POST' || req.url !== '/api/web/heartbeat') return send(404, { detail: 'Niet gevonden' });
    let raw = '';
    req.on('data', (c) => { raw += c; if (raw.length > 20000) req.destroy(); });
    req.on('end', () => {
      try { const b = JSON.parse(raw || '{}'); onTab({ url: String(b.url || ''), browser: String(b.browser || '').slice(0, 20), versie: String(b.versie || '').slice(0, 20), ts: Date.now() }); send(200, { ok: true }); } catch (_) { send(400, { detail: 'Ongeldige JSON' }); }
    });
  });
  server.on('error', (e) => { server.bindError = e.code || 'ERR'; });
  server.listen(port, '127.0.0.1');
  return server;
}

module.exports = { start, PORT };
