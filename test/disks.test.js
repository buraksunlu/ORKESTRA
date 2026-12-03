'use strict';
// Tests for telling an unplugged external disk apart from a folder that is simply gone.
const test = require('node:test');
const assert = require('node:assert');
const { unpluggedDisk } = require('../src/main/disks');

test('names the disk only when the folder is under /Volumes and that disk is not mounted', () => {
  const mounted = new Set(['/Volumes/Plugged']);
  const exists = (p) => mounted.has(p);
  assert.equal(unpluggedDisk('/Volumes/External/Projects/Game', exists), 'External');
  assert.equal(unpluggedDisk('/Volumes/Plugged/Projects/Game', exists), null, 'disk is there: the folder is just missing');
  assert.equal(unpluggedDisk('/Users/x/Projects/Game', exists), null, 'not on an external disk');
  assert.equal(unpluggedDisk('/Volumes/', exists), null);
  assert.equal(unpluggedDisk(null, exists), null);
});
