'use strict';
// The server's projects folder (src/server/projects.js): which links may be cloned, git's progress output as the
// phone shows it, and that a project is named, never given as a path.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseGithubLink, outputLines, projectFolder, createCloner, listProjects } = require('../src/server/projects');

test('github links in their usual forms become an https clone url', () => {
  const expected = { url: 'https://github.com/someone/weekboard.git', name: 'weekboard' };
  for (const link of ['github.com/someone/weekboard', 'https://github.com/someone/weekboard', 'https://www.github.com/someone/weekboard.git', ' github.com/someone/weekboard/ ']) {
    assert.deepEqual(parseGithubLink(link), expected, link);
  }
});

test('anything but a github repository link is refused', () => {
  for (const link of ['', 'gitlab.com/someone/repo', 'github.com/someone', 'github.com/someone/repo/tree/main', 'file:///etc', 'github.com/someone/..', 'github.com/someone/.hidden', 'git@github.com:someone/repo.git', 'github.com/someone/re po']) {
    assert.equal(parseGithubLink(link), null, link);
  }
});

test("git's progress line keeps only its last form", () => {
  const output = "Cloning into 'repo'...\nReceiving objects:  10% (1/10)\rReceiving objects:  60% (6/10)\rReceiving objects: 100% (10/10), done.\n";
  assert.deepEqual(outputLines(output), ["Cloning into 'repo'...", 'Receiving objects: 100% (10/10), done.']);
});

test('a project is found by its name only', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-projects-'));
  fs.mkdirSync(path.join(root, 'weekboard'));
  assert.equal(projectFolder(root, 'weekboard'), path.join(root, 'weekboard'));
  for (const name of ['', '..', '../etc', 'weekboard/../..', '.git', 'missing']) assert.equal(projectFolder(root, name), null, name);
  fs.rmSync(root, { recursive: true, force: true });
});

test('a clone into a name that is taken is refused before git runs', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-projects-'));
  fs.mkdirSync(path.join(root, 'weekboard'));
  const cloner = createCloner(root);
  assert.equal(cloner.start('github.com/someone/weekboard').ok, false);
  assert.equal(cloner.start('github.com/someone/WEEKBOARD').ok, false); // the same project, as Linux would not see
  assert.equal(cloner.start('example.com/x').ok, false);
  assert.deepEqual(cloner.status('1'), { state: 'unknown' });
  fs.rmSync(root, { recursive: true, force: true });
});

test('the list counts the open sessions in each project', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'orkestra-projects-'));
  fs.mkdirSync(path.join(root, 'a'));
  fs.mkdirSync(path.join(root, 'b'));
  fs.mkdirSync(path.join(root, '.hidden'));
  const sessions = [{ cwd: path.join(root, 'a') }, { cwd: path.join(root, 'a', 'sub') }, { cwd: path.join(root, 'ab') }];
  const list = await listProjects(root, sessions);
  assert.deepEqual(list.map((project) => [project.name, project.sessions]).sort(), [['a', 2], ['b', 0]]);
  fs.rmSync(root, { recursive: true, force: true });
});
