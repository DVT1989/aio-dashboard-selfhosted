'use strict';

// Health check and repair for services.json. Pure functions (no Electron), so they are unit-tested.
//   checkHealth(data)      -> list of problems in a file that did parse (missing ids, broken entries, dangling workspace links)
//   repairStructure(data)  -> a cleaned copy plus what was fixed
//   salvage(text)          -> best effort for a file that does NOT parse: lenient JSON, then rescue every complete service

const crypto = require('crypto');

const uid = () => crypto.randomUUID();
const isObj = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const hostOf = (u) => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch (_) { return ''; } };

function checkHealth(data) {
  const issues = [];
  if (!isObj(data)) return ['not_object'];
  if (!Array.isArray(data.services)) issues.push('no_services');
  if (data.settings !== undefined && !isObj(data.settings)) issues.push('bad_settings');
  const seen = new Set();
  let broken = 0, noId = 0, dup = 0;
  for (const s of Array.isArray(data.services) ? data.services : []) {
    if (!isObj(s) || typeof s.url !== 'string' || !s.url.trim()) { broken++; continue; }
    if (!s.id) { noId++; continue; }
    if (seen.has(s.id)) dup++;
    seen.add(s.id);
  }
  if (broken) issues.push(`broken_services:${broken}`);
  if (noId) issues.push(`missing_ids:${noId}`);
  if (dup) issues.push(`duplicate_ids:${dup}`);
  let dangling = 0;
  for (const w of Array.isArray(data.workspaces) ? data.workspaces : []) {
    if (!isObj(w)) { dangling++; continue; }
    for (const id of Array.isArray(w.serviceIds) ? w.serviceIds : []) if (!seen.has(id)) dangling++;
  }
  if (dangling) issues.push(`dangling_links:${dangling}`);
  return issues;
}

function repairStructure(data) {
  const out = isObj(data) ? { ...data } : {};
  const fixed = [];
  if (typeof out.version !== 'number') out.version = 1;
  if (!isObj(out.settings)) { out.settings = {}; if (data && data.settings !== undefined) fixed.push('settings'); }
  const services = [];
  const ids = new Set();
  for (const s of Array.isArray(out.services) ? out.services : []) {
    if (!isObj(s) || typeof s.url !== 'string' || !s.url.trim()) { fixed.push('dropped_service'); continue; }
    const svc = { ...s };
    if (!svc.id || ids.has(svc.id)) { svc.id = uid(); fixed.push('new_id'); }
    if (!svc.name || typeof svc.name !== 'string') { svc.name = hostOf(svc.url) || svc.url; fixed.push('name'); }
    ids.add(svc.id);
    services.push(svc);
  }
  if (!Array.isArray(out.services)) fixed.push('services');
  out.services = services;
  out.workspaces = (Array.isArray(out.workspaces) ? out.workspaces : []).filter(isObj).map((w) => {
    const keep = (Array.isArray(w.serviceIds) ? w.serviceIds : []).filter((id) => ids.has(id));
    if (keep.length !== (w.serviceIds || []).length) fixed.push('link');
    return { ...w, id: w.id || uid(), name: String(w.name || 'Werkruimte'), serviceIds: keep };
  });
  if (out.settings.activeServiceId && !ids.has(out.settings.activeServiceId)) out.settings.activeServiceId = services[0] ? services[0].id : null;
  if (out.settings.activeWorkspaceId && !out.workspaces.some((w) => w.id === out.settings.activeWorkspaceId)) out.settings.activeWorkspaceId = null;
  return { data: out, fixed };
}

/** Reads balanced {...} objects from text starting at index i (strings respected). Returns [objectText, endIndex] or null. */
function balancedObject(text, i) {
  if (text[i] !== '{') return null;
  let depth = 0, inStr = false, esc = false;
  for (let j = i; j < text.length; j++) {
    const c = text[j];
    if (inStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') inStr = false; continue; }
    if (c === '"') inStr = true;
    else if (c === '{') depth++;
    else if (c === '}') { depth--; if (depth === 0) return [text.slice(i, j + 1), j + 1]; }
  }
  return null;
}

/** A file that does not parse: try lenient JSON first, then rescue everything that is still complete. */
function salvage(text) {
  const raw = String(text || '').replace(/^﻿/, '');
  // 1. small slips: trailing commas, a stray character at the end
  const lenient = raw.replace(/,(\s*[}\]])/g, '$1').trim();
  for (const t of [lenient, lenient.replace(/[^}\]]+$/, '')]) {
    try { const d = JSON.parse(t); if (isObj(d)) return { data: d, how: 'lenient' }; } catch (_) { /* next */ }
  }
  // 2. truncated or damaged: take every service object that is still whole, and the settings block if it is
  const out = { version: 1, settings: {}, services: [], workspaces: [] };
  const sIdx = raw.search(/"settings"\s*:\s*\{/);
  if (sIdx >= 0) { const b = balancedObject(raw, raw.indexOf('{', sIdx)); if (b) { try { out.settings = JSON.parse(b[0]); } catch (_) { /* keep empty */ } } }
  const svcIdx = raw.search(/"services"\s*:\s*\[/);
  if (svcIdx >= 0) {
    let i = raw.indexOf('[', svcIdx) + 1;
    for (;;) {
      while (i < raw.length && /[\s,]/.test(raw[i])) i++;
      if (raw[i] !== '{') break;
      const b = balancedObject(raw, i);
      if (!b) break;
      try { const s = JSON.parse(b[0].replace(/,(\s*[}\]])/g, '$1')); if (isObj(s)) out.services.push(s); } catch (_) { /* skip this one */ }
      i = b[1];
    }
  }
  const wIdx = raw.search(/"workspaces"\s*:\s*\[/);
  if (wIdx >= 0) {
    let i = raw.indexOf('[', wIdx) + 1;
    for (;;) {
      while (i < raw.length && /[\s,]/.test(raw[i])) i++;
      if (raw[i] !== '{') break;
      const b = balancedObject(raw, i);
      if (!b) break;
      try { out.workspaces.push(JSON.parse(b[0])); } catch (_) { /* skip */ }
      i = b[1];
    }
  }
  if (!out.services.length && !Object.keys(out.settings).length) return null;
  return { data: out, how: 'rescued' };
}

module.exports = { checkHealth, repairStructure, salvage };
