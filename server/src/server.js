'use strict';
const http = require('http');
const path = require('path');
const { createApp } = require('./app');

const PORT = Number(process.env.PORT || 8080);
const DATA = process.env.DATA_DIR || path.join(__dirname, '..', 'data');
const WEB = path.join(__dirname, '..', 'web');

process.on('unhandledRejection', (e) => console.error('unhandled', e && e.message ? e.message : e));
process.on('uncaughtException', (e) => console.error('uncaught', e && e.message ? e.message : e));
const server = http.createServer(createApp({ dataDir: DATA, webDir: WEB }));
server.requestTimeout = 120000;
server.listen(PORT, () => console.log(`AIO Cloud on :${PORT}, data in ${DATA}`));
for (const s of ['SIGTERM', 'SIGINT']) process.on(s, () => server.close(() => process.exit(0)));
