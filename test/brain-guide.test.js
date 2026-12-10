'use strict';
// The new-vault guide's helpers (src/main/brainGuide.js): the vault's projects folder, counting projects in it,
// finding Obsidian, the first save's look back, and the guide's saved steps.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { setupVault } = require('../src/main/vaultSetup');
const guide = require('../src/main/brainGuide');

function newVault() {
  const place = fs.mkdtempSync(path.join(os.tmpdir(), 'podium-guide-'));
  return setupVault({ place, language: 'en' }).vault;
}

test("a new vault scans ~/Projects, and the folder can be changed (inside home it is written with ~)", () => {
  const vault = newVault();
  assert.deepEqual(guide.scanFolders(vault), ['~/Projects']);
  assert.equal(guide.setScanFolder(vault, path.join(os.homedir(), 'Code', 'work')), true);
  assert.deepEqual(guide.scanFolders(vault), ['~/Code/work']);
  assert.equal(guide.setScanFolder(vault, '/srv/repos'), true);
  assert.deepEqual(guide.scanFolders(vault), ['/srv/repos']);
  assert.match(fs.readFileSync(path.join(vault, '90-AI', 'scripts', 'scan_projects.py'), 'utf8'), /^AUTO_SCAN_FOLDERS = \["\/srv\/repos"\]$/m);
});

test('a folder without the scan script reads as no folders and cannot be changed', () => {
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'podium-guide-'));
  assert.deepEqual(guide.scanFolders(empty), []);
  assert.equal(guide.setScanFolder(empty, '/srv/repos'), false);
});

test('only subfolders with a .git count as projects', () => {
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'podium-projects-'));
  fs.mkdirSync(path.join(folder, 'app', '.git'), { recursive: true });
  fs.mkdirSync(path.join(folder, 'site', '.git'), { recursive: true });
  fs.mkdirSync(path.join(folder, 'notes'));
  fs.writeFileSync(path.join(folder, 'loose.txt'), '');
  assert.equal(guide.projectCount(folder), 2);
  assert.equal(guide.projectCount(path.join(folder, 'missing')), 0);
});

test('Obsidian is looked for only where it installs itself', () => {
  assert.equal(guide.obsidianApp('linux', {}), null);
  assert.equal(guide.obsidianApp('win32', {}), null, 'no LOCALAPPDATA, nowhere to look');
  const appData = fs.mkdtempSync(path.join(os.tmpdir(), 'podium-appdata-'));
  const exe = path.join(appData, 'Programs', 'Obsidian', 'Obsidian.exe');
  fs.mkdirSync(path.dirname(exe), { recursive: true });
  fs.writeFileSync(exe, '');
  assert.equal(guide.obsidianApp('win32', { LOCALAPPDATA: appData }), exe);
});

test('the first save looks back a week; an existing save record is kept as it is', () => {
  const now = Date.UTC(2026, 11, 10);
  assert.deepEqual(guide.firstSaveRecord(null, now), { floor: now - 7 * 24 * 60 * 60 * 1000, done: {} });
  const saved = { floor: 5, done: { a: 9 } };
  assert.equal(guide.firstSaveRecord(saved, now), saved);
});

test("the guide's steps are kept per vault; a new vault starts over, unknown marks are ignored", () => {
  let state = guide.guideFor(null, '/v1');
  assert.deepEqual(state, { vault: '/v1', steps: {} });
  state = guide.markStep(state, 'notes', 'done');
  state = guide.markStep(state, 'round', 'skipped');
  state = guide.markStep(state, 'vault', 'done'); // read from disk, not marked
  state = guide.markStep(state, 'today', 'maybe');
  assert.deepEqual(state.steps, { notes: 'done', round: 'skipped' });
  assert.deepEqual(guide.guideFor(state, '/v1').steps, { notes: 'done', round: 'skipped' });
  assert.deepEqual(guide.guideFor(state, '/v2'), { vault: '/v2', steps: {} });
});

test('home paths are written with ~ and read back', () => {
  const inside = path.join(os.homedir(), 'Projects');
  assert.equal(guide.withTilde(inside), '~/Projects');
  assert.equal(guide.withTilde(os.homedir()), '~');
  assert.equal(guide.withTilde(os.homedir() + '-other'), os.homedir() + '-other', 'a sibling folder is not inside home');
  assert.equal(guide.expandTilde('~/Projects'), inside);
});
