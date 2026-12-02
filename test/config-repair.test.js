'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const { checkHealth, repairStructure, salvage } = require('../src/config-repair');

const cfg = () => ({
  version: 1,
  settings: { activeServiceId: 'a', activeWorkspaceId: 'w1' },
  services: [
    { id: 'a', name: 'WhatsApp', url: 'https://web.whatsapp.com', css: 'body{color:red}' },
    { id: 'b', name: 'Gripp', url: 'https://contoso.gripp.com/' },
    { id: 'c', name: 'TopDesk', url: 'https://contoso.topdesk.net/' },
  ],
  workspaces: [{ id: 'w1', name: 'Werk', serviceIds: ['a', 'b'], accent: '#E8743B' }],
});

test('a healthy file has no issues', () => assert.deepEqual(checkHealth(cfg()), []));

test('incomplete file: problems are named and repaired without losing good data', () => {
  const d = cfg();
  delete d.services[1].id;                                  // no id
  d.services.push({ name: 'Leeg' });                        // no url
  d.services.push({ ...d.services[0] });                    // duplicate id
  d.workspaces[0].serviceIds.push('ghost');                 // link to nothing
  const issues = checkHealth(d);
  for (const k of ['broken_services:1', 'missing_ids:1', 'duplicate_ids:1', 'dangling_links:2']) assert.ok(issues.includes(k), k);
  const { data } = repairStructure(d);
  assert.deepEqual(checkHealth(data), []);
  assert.equal(data.services.length, 4, 'the entry without a url is dropped, the others stay');
  assert.equal(data.services[0].css, 'body{color:red}');
  assert.deepEqual(data.workspaces[0].serviceIds, ['a'], 'the link to the service that lost its id and the ghost are gone');
  assert.equal(data.workspaces[0].accent, '#E8743B');
});

test('damaged file: small slips are read leniently, a cut-off file keeps every service that is still whole', () => {
  const text = JSON.stringify(cfg(), null, 2);
  assert.equal(salvage(text.replace('"https://contoso.gripp.com/"', '"https://contoso.gripp.com/",').replace(/\n}$/, ',\n}')).how, 'lenient');
  const cut = text.slice(0, text.indexOf('"TopDesk"') + 3);           // the file stops in the middle of the third service
  assert.throws(() => JSON.parse(cut));
  const r = salvage(cut);
  assert.equal(r.how, 'rescued');
  assert.deepEqual(r.data.services.map((s) => s.name), ['WhatsApp', 'Gripp']);
  assert.equal(r.data.settings.activeServiceId, 'a');
  assert.equal(salvage('nonsense'), null);
});
