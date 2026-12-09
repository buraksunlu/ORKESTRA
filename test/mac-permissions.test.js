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

// Limited access: Desktop, Documents and Downloads one by one, for those who do not want Full Disk Access.
const { folderInfo, askFolder, FOLDERS } = require('../src/main/macPermissions');

test('the limited access folders are the Desktop, Documents and Downloads', () => {
  assert.deepEqual(Object.keys(FOLDERS), ['desktop', 'documents', 'downloads']);
});

test('a folder never asked about is not touched, as touching it would bring up macOS\'s question', () => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-home-'));
  const touched = [];
  const read = (folder) => touched.push(folder);
  assert.deepEqual(folderInfo({ home, asked: [], fullDisk: false, read }), { desktop: 'not-asked', documents: 'not-asked', downloads: 'not-asked' });
  assert.equal(touched.length, 0);
});

test('an asked folder is read: open when it can be listed, off when macOS refuses', () => {
  const home = '/Users/someone';
  const read = (folder) => {
    if (folder.endsWith('Desktop')) return;
    const error = new Error('no');
    error.code = 'EPERM';
    throw error;
  };
  assert.deepEqual(folderInfo({ home, asked: ['desktop', 'documents'], fullDisk: false, read }), { desktop: 'granted', documents: 'denied', downloads: 'not-asked' });
});

test('with Full Disk Access every folder is open without reading any', () => {
  const read = () => assert.fail('read');
  assert.deepEqual(folderInfo({ home: '/Users/someone', asked: [], fullDisk: true, read }), { desktop: 'granted', documents: 'granted', downloads: 'granted' });
});

test('asking for a folder reads it, which brings up macOS\'s question, and answers with its state', async () => {
  const read = async (folder) => assert.equal(folder, path.join('/Users/someone', 'Documents'));
  assert.equal(await askFolder('documents', { home: '/Users/someone', read }), 'granted');
  const refuse = async () => {
    const error = new Error('no');
    error.code = 'EPERM';
    throw error;
  };
  assert.equal(await askFolder('downloads', { home: '/Users/someone', read: refuse }), 'denied');
  assert.equal(await askFolder('Library', { home: '/Users/someone', read }), null);
});

test('the Files and Folders pane opens too', () => {
  const opened = [];
  assert.equal(openPane({ openExternal: (url) => opened.push(url) }, 'folders'), true);
  assert.match(opened[0], /Privacy_FilesAndFolders$/);
});
