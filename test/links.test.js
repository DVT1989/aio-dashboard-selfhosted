'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { classify, deepLinkFor, routeWindowOpen } = require('../src/links');

test('web urls are web', () => {
  assert.equal(classify('https://example.com').kind, 'web');
  assert.equal(classify('HTTP://example.com').kind, 'web');
});

test('registered custom schemes are external', () => {
  assert.equal(classify('ninjarmm://connect?x=1').kind, 'external');
  assert.equal(classify('msteams:/l/chat/0/0').scheme, 'msteams');
  assert.equal(classify('mailto:a@b.nl').kind, 'external');
});

test('dangerous schemes are blocked', () => {
  for (const u of ['file:///C:/Windows/System32/calc.exe', 'javascript:alert(1)', 'ms-msdt:/id PCWDiagnostic', 'search-ms:query=x', 'vbscript:x']) {
    assert.equal(classify(u).kind, 'blocked', u);
  }
});

test('edge:// maps to microsoft-edge, chrome:// is internal', () => {
  const r = classify('edge://settings');
  assert.equal(r.kind, 'external');
  assert.equal(r.scheme, 'microsoft-edge');
  assert.equal(classify('edge:https://example.com').url, 'microsoft-edge:https://example.com');
  assert.equal(classify('chrome://settings').kind, 'internal');
  assert.equal(classify('brave://settings').kind, 'internal');
});

test('garbage is invalid', () => {
  assert.equal(classify('').kind, 'invalid');
  assert.equal(classify('not a url').kind, 'invalid');
});

test('deep links', () => {
  assert.equal(deepLinkFor('https://teams.microsoft.com/l/meetup-join/abc').scheme, 'msteams');
  assert.equal(deepLinkFor('https://us02web.zoom.us/j/123456789?pwd=abc').url, 'zoommtg://us02web.zoom.us/join?action=join&confno=123456789&pwd=abc');
  assert.equal(deepLinkFor('https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC').url, 'spotify:track:4uLU6hMCjMI75M1A2tKUQC');
  assert.equal(deepLinkFor('https://example.com/j/123'), null);
  assert.equal(deepLinkFor('http://teams.microsoft.com/l/chat/1'), null);
});

test('window.open routing', () => {
  const svc = 'https://mail.google.com/mail';
  assert.equal(routeWindowOpen({ url: 'https://accounts.google.com/o/oauth2/auth', serviceUrl: svc }), 'in-app');
  assert.equal(routeWindowOpen({ url: 'https://docs.google.com/doc', serviceUrl: svc }), 'in-app');
  assert.equal(routeWindowOpen({ url: 'https://news.example.org/x', serviceUrl: svc, disposition: 'foreground-tab' }), 'browser');
  assert.equal(routeWindowOpen({ url: 'https://idp.example.org/page', serviceUrl: svc, features: 'width=500,height=600', disposition: 'new-window' }), 'in-app');
  assert.equal(routeWindowOpen({ url: 'ninjarmm://x', serviceUrl: svc }), 'browser');
});

test('claude-chat webview: external and login links always go to the browser', () => {
  const ccc = 'https://claude.example.com/chat';
  assert.equal(routeWindowOpen({ url: 'https://microsoft.com/devicelogin', serviceUrl: ccc, extraCccHosts: ['claude.example.com'] }), 'browser');
  assert.equal(routeWindowOpen({ url: 'https://login.microsoftonline.com/common/oauth2/authorize', serviceUrl: ccc, extraCccHosts: ['claude.example.com'] }), 'browser');
  assert.equal(routeWindowOpen({ url: 'https://claude.example.com/x', serviceUrl: ccc, extraCccHosts: ['claude.example.com'] }), 'in-app');
  // other services keep their in-app OAuth pop-ups
  assert.equal(routeWindowOpen({ url: 'https://login.microsoftonline.com/x', serviceUrl: 'https://app.example.com' }), 'in-app');
  assert.equal(routeWindowOpen({ url: 'https://microsoft.com/devicelogin', serviceUrl: 'https://my.chat.lan/', extraCccHosts: ['my.chat.lan'] }), 'browser');
});

test('claude-chat webview: navigating away is intercepted', () => {
  const { cccLeaves, isCccUrl } = require('../src/links');
  const H = ['claude.example.com'];
  assert.ok(isCccUrl('https://claude.example.com/', H));
  assert.ok(cccLeaves('https://claude.example.com/', 'https://microsoft.com/devicelogin', H));
  assert.ok(!cccLeaves('https://claude.example.com/', 'https://claude.example.com/settings', H));
  assert.ok(!cccLeaves('https://other.nl/', 'https://microsoft.com/devicelogin'));
});
