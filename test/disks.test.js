'use strict';
// Tests for telling an unplugged external disk apart from a folder that is simply gone.
const test = require('node:test');
const assert = require('node:assert');
const { unpluggedDisk } = require('../src/main/disks');

// The Mac's rules, whichever system runs the tests; no real links unless the test passes its own.
const onMac = (folder, exists, readLink = () => null) => unpluggedDisk(folder, exists, readLink, 'darwin');

test('names the disk only when the folder is under /Volumes and that disk is not mounted', () => {
  const mounted = new Set(['/Volumes/Plugged']);
  const exists = (p) => mounted.has(p);
  assert.equal(onMac('/Volumes/External/Projects/Game', exists), 'External');
  assert.equal(onMac('/Volumes/Plugged/Projects/Game', exists), null, 'disk is there: the folder is just missing');
  assert.equal(onMac('/Users/x/Projects/Game', exists), null, 'not on an external disk');
  assert.equal(onMac('/Volumes/', exists), null);
  assert.equal(onMac(null, exists), null);
});

test('a folder that reaches the disk through a symlink counts as on that disk, even while the link points nowhere', () => {
  const exists = (p) => p === '/Volumes/Plugged';
  const links = {
    '/Users/x/Projects/Game': '/Volumes/SSD/Projects/Game', // the project folder itself is a link
    '/Users/x/Work': '/Volumes/SSD/Work', // a parent folder is a link
    '/Users/x/Rel': '../../Volumes/SSD/Rel', // a relative link
    '/Users/x/Here': '/Volumes/Plugged/Here',
  };
  const readLink = (p) => links[p] || null;
  assert.equal(onMac('/Users/x/Projects/Game', exists, readLink), 'SSD');
  assert.equal(onMac('/Users/x/Work/api', exists, readLink), 'SSD');
  assert.equal(onMac('/Users/x/Rel', exists, readLink), 'SSD');
  assert.equal(onMac('/Users/x/Here', exists, readLink), null, 'that disk is plugged in');
  assert.equal(onMac('/Users/x/Other', exists, readLink), null, 'no link on the way');
});

test('a symlink loop ends the check instead of hanging it', () => {
  const links = { '/a': '/b', '/b': '/a' };
  assert.equal(onMac('/a/x', () => false, (p) => links[p] || null), null);
});

test('a real dangling symlink to a disk that is not mounted names that disk', { skip: process.platform === 'win32' && 'macOS paths' }, () => {
  const fs = require('fs');
  const os = require('os');
  const path = require('path');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'ork-disks-'));
  const link = path.join(folder, 'Game');
  fs.symlinkSync('/Volumes/OrkestraTestDiskNotThere/Projects/Game', link);
  assert.equal(unpluggedDisk(link), 'OrkestraTestDiskNotThere');
  fs.rmSync(folder, { recursive: true });
});

test('on Windows a folder on a drive letter that is not there names that drive', () => {
  const drives = new Set(['C:\\']);
  const exists = (p) => drives.has(p);
  const noLinks = () => null;
  assert.equal(unpluggedDisk('E:\\Projects\\Game', exists, noLinks, 'win32'), 'E:');
  assert.equal(unpluggedDisk('C:\\Users\\a\\Game', exists, noLinks, 'win32'), null, 'the drive is there: the folder is just missing');
  drives.add('E:\\');
  assert.equal(unpluggedDisk('E:\\Projects\\Game', exists, noLinks, 'win32'), null);
  assert.equal(unpluggedDisk('relative\\x', exists, noLinks, 'win32'), null);
});

test('on Windows a folder linked to a drive that is not there names that drive', () => {
  const exists = (p) => p === 'C:\\';
  const links = { 'C:\\Users\\a\\Game': 'E:\\Projects\\Game' };
  assert.equal(unpluggedDisk('C:\\Users\\a\\Game\\src', exists, (p) => links[p] || null, 'win32'), 'E:');
});
