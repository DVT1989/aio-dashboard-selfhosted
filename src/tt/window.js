'use strict';

// Foreground window (exe + title) through user32/kernel32 via koffi. Port of watchers/window_win.py.
// Loaded lazily so unit tests on other platforms/Node versions never touch native code.

const path = require('path');

const UNKNOWN = 'unknown';
let api = null;

function load() {
  if (api) return api;
  const koffi = require('koffi');
  const user32 = koffi.load('user32.dll');
  const kernel32 = koffi.load('kernel32.dll');
  api = {
    GetForegroundWindow: user32.func('void* __stdcall GetForegroundWindow()'),
    GetWindowTextW: user32.func('int __stdcall GetWindowTextW(void* hWnd, _Out_ uint16_t* buf, int max)'),
    GetWindowThreadProcessId: user32.func('uint32_t __stdcall GetWindowThreadProcessId(void* hWnd, _Out_ uint32_t* pid)'),
    EnumWindows: null,
    OpenProcess: kernel32.func('void* __stdcall OpenProcess(uint32_t access, int inherit, uint32_t pid)'),
    QueryFullProcessImageNameW: kernel32.func('int __stdcall QueryFullProcessImageNameW(void* h, uint32_t flags, _Out_ uint16_t* buf, _Inout_ uint32_t* size)'),
    CloseHandle: kernel32.func('int __stdcall CloseHandle(void* h)'),
  };
  return api;
}

const PROCESS_QUERY_LIMITED_INFORMATION = 0x1000;

function exeOfPid(pid) {
  const k = load();
  const h = k.OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, 0, pid);
  if (!h) return UNKNOWN;
  try {
    const buf = new Uint16Array(1024);
    const size = [1024];
    if (!k.QueryFullProcessImageNameW(h, 0, buf, size)) return UNKNOWN;
    return path.win32.basename(Buffer.from(buf.buffer, 0, size[0] * 2).toString('utf16le')) || UNKNOWN;
  } finally { k.CloseHandle(h); }
}

// { app, title } of the window the user is working in; { 'unknown', '' } during window hand-over.
function getActiveWindow() {
  try {
    const k = load();
    const hwnd = k.GetForegroundWindow();
    if (!hwnd) return { app: UNKNOWN, title: '' };
    const tbuf = new Uint16Array(512);
    const n = k.GetWindowTextW(hwnd, tbuf, 512);
    const title = Buffer.from(tbuf.buffer, 0, Math.max(0, n) * 2).toString('utf16le');
    const pid = [0];
    k.GetWindowThreadProcessId(hwnd, pid);
    return { app: pid[0] ? exeOfPid(pid[0]) : UNKNOWN, title };
  } catch (_) { return { app: UNKNOWN, title: '' }; }
}

// ---- macOS: one long-running JXA script reports the front app (NSWorkspace, needs no permission) and the title
// of its front window (System Events; macOS asks once for Accessibility/Automation). getActiveWindow() returns the
// last report, so the 1-second capture loop never waits for a child process.
let macLast = { app: UNKNOWN, title: '' };
let macChild = null;
const MAC_SCRIPT = `
ObjC.import('AppKit');
var se = Application('System Events');
while (true) {
  var out = { app: '', title: '' };
  try { out.app = ObjC.unwrap($.NSWorkspace.sharedWorkspace.frontmostApplication.localizedName) || ''; } catch (e) {}
  try { var p = se.processes.whose({ frontmost: true })[0]; var w = p.windows(); if (w.length) out.title = w[0].name() || ''; } catch (e) {}
  console.log(JSON.stringify(out));
  delay(1);
}`;
function startMac() {
  if (macChild) return;
  const { spawn } = require('child_process');
  macChild = spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', MAC_SCRIPT], { stdio: ['ignore', 'ignore', 'pipe'] });
  let buf = '';
  macChild.stderr.on('data', (d) => {                       // JXA's console.log writes to stderr
    buf += d.toString('utf8');
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      try { const o = JSON.parse(line); macLast = { app: o.app || UNKNOWN, title: o.title || '' }; } catch (_) { /* a warning line */ }
    }
  });
  macChild.on('exit', () => { macChild = null; setTimeout(startMac, 5000); });   // restart if it dies
}
function stop() { if (macChild) { macChild.removeAllListeners('exit'); macChild.kill(); macChild = null; } }

module.exports = {
  getActiveWindow: process.platform === 'darwin' ? () => { startMac(); return macLast; } : getActiveWindow,
  stop,
};
