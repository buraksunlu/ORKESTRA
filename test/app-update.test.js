'use strict';
// Updating the installed app (appUpdate.js): what the build wrote about itself, and how far its source folder
// has moved on since (a temporary git repository here).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');
const { readBuildInfo, checkForUpdate } = require('../src/main/appUpdate');

function tempDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'ork-update-'));
}

function git(dir, ...args) {
  return execFileSync('git', ['-C', dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', ...args], { encoding: 'utf8' }).trim();
}

function commitFile(dir, name, text) {
  fs.writeFileSync(path.join(dir, name), text);
  git(dir, 'add', name);
  git(dir, 'commit', '-q', '-m', `Change ${name}`);
  return git(dir, 'rev-parse', 'HEAD');
}

function sourceRepo() {
  const dir = tempDir();
  git(dir, 'init', '-q');
  const built = commitFile(dir, 'a.txt', 'one');
  return { dir, built };
}

test('the build info written by the build is read back', () => {
  const file = path.join(tempDir(), 'build-info.json');
  fs.writeFileSync(file, JSON.stringify({ sourceDir: '/Users/x/Projects/Alpha', commit: 'abc1234def', builtAt: '2026-12-04T10:00:00Z' }));
  assert.deepEqual(readBuildInfo(file), { sourceDir: '/Users/x/Projects/Alpha', commit: 'abc1234def', builtAt: '2026-12-04T10:00:00Z' });
});

test('no build info (an app run from the source folder, or a broken file) means no updates', () => {
  assert.equal(readBuildInfo('/no/such/build-info.json'), null);
  const file = path.join(tempDir(), 'build-info.json');
  fs.writeFileSync(file, '{"sourceDir": ');
  assert.equal(readBuildInfo(file), null);
  fs.writeFileSync(file, JSON.stringify({ commit: 'abc' }));
  assert.equal(readBuildInfo(file), null);
});

test('an app built from the latest commit is up to date', async () => {
  const { dir, built } = sourceRepo();
  const result = await checkForUpdate({ sourceDir: dir, commit: built });
  assert.equal(result.newCommits, 0);
  assert.equal(result.installed, built.slice(0, 7));
});

test('commits made after the build are counted, and uncommitted changes noted', async () => {
  const { dir, built } = sourceRepo();
  commitFile(dir, 'b.txt', 'two');
  commitFile(dir, 'c.txt', 'three');
  fs.writeFileSync(path.join(dir, 'a.txt'), 'changed, not committed');
  fs.writeFileSync(path.join(dir, 'stray.txt'), 'untracked files do not count');
  const result = await checkForUpdate({ sourceDir: dir, commit: built });
  assert.equal(result.newCommits, 2);
  assert.equal(result.uncommitted, 1);
});

test('a source folder that is gone gives no answer instead of an error', async () => {
  assert.equal(await checkForUpdate({ sourceDir: '/no/such/folder', commit: 'abc' }), null);
});
