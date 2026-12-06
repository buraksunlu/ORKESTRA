'use strict';
// Settings → Permissions (src/main/macPermissions.js): telling Full Disk Access from the permission list's file,
// and opening only the known System Settings panes.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { hasFullDiskAccess, openPane, permissionInfo } = require('../src/main/macPermissions');

test('a readable permission list means Full Disk Access; a missing one cannot tell', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-home-'));
  assert.equal(hasFullDiskAccess(home), null);
  const folder = path.join(home, 'Library', 'Application Support', 'com.apple.TCC');
  fs.mkdirSync(folder, { recursive: true });
  fs.writeFileSync(path.join(folder, 'TCC.db'), '');
  assert.equal(hasFullDiskAccess(home), true);
});

test('only the known panes open', () => {
  const opened = [];
  const shell = { openExternal: (url) => opened.push(url) };
  assert.equal(openPane(shell, 'fullDisk'), true);
  assert.equal(openPane(shell, 'https://example.com'), false);
  assert.equal(opened.length, 1);
  assert.match(opened[0], /Privacy_AllFiles$/);
});

test('a microphone state that cannot be read is unknown', () => {
  const info = permissionInfo({ getMediaAccessStatus: () => { throw new Error('no'); } });
  assert.equal(info.microphone, 'unknown');
});
