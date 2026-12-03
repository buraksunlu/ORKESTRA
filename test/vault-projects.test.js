'use strict';
// vaultProjects.js: matching a session's folder to the vault note whose front matter names its repository.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { scanProjectNotes, noteForDir, repoPath, frontMatterRepo } = require('../src/main/vaultProjects');
const { readConversation, sortOutWork, workByDay } = require('../src/main/dayDigest');

function folder(prefix) {
  return fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), prefix)));
}

function note(vault, relative, repo) {
  const file = path.join(vault, relative);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `---\ntype: project-session\nrepo: ${repo}\n---\n# Note\n`);
}

test('a repo: value becomes a folder: ~ expanded, a note in brackets and quotes dropped', () => {
  assert.equal(repoPath('~/Projects/Work/App (old: ~/Desktop/App)', '/Users/x'), '/Users/x/Projects/Work/App');
  assert.equal(repoPath('"/Volumes/Disk/Game/"', '/Users/x'), '/Volumes/Disk/Game');
  assert.equal(repoPath('', '/Users/x'), '');
});

test('only the front matter is read for repo:', () => {
  assert.equal(frontMatterRepo('---\ntitle: a\nrepo: /a/b\n---\n'), '/a/b');
  assert.equal(frontMatterRepo('---\ntitle: a\n---\nrepo: /a/b\n'), '');
  assert.equal(frontMatterRepo('# no front matter\nrepo: /a/b'), '');
});

test('a session folder takes the name of the vault folder whose note names its repository, symlinks resolved', () => {
  const projects = folder('ork-projects-');
  const vault = folder('ork-vault-');
  fs.mkdirSync(path.join(projects, 'Work', 'assistant_app'), { recursive: true });
  fs.symlinkSync(path.join(projects, 'Work'), path.join(projects, 'WorkLink'));
  note(vault, 'Projects/Bank-Assistant/Bank-Assistant – Session.md', path.join(projects, 'WorkLink', 'assistant_app'));
  note(vault, '.trash/Old/Old.md', path.join(projects, 'Work'));
  note(vault, 'Wiki/no-repo.md', '');
  const notes = scanProjectNotes(vault);
  assert.deepEqual(notes.map((item) => item.name), ['Bank-Assistant'], 'hidden folders and notes without repo: are left out');
  assert.equal(noteForDir(path.join(projects, 'Work', 'assistant_app', 'src'), notes).name, 'Bank-Assistant');
  assert.equal(noteForDir(path.join(projects, 'Work', 'other'), notes), null);
});

test('saved work is named after its project\'s vault note and keeps the folder name otherwise', async () => {
  const projects = folder('ork-projects-');
  const records = folder('ork-records-');
  const lines = (cwd) => [
    { type: 'user', timestamp: '2026-12-03T09:00:00Z', cwd, message: { role: 'user', content: 'fix it' } },
    { type: 'assistant', timestamp: '2026-12-03T09:01:00Z', message: { content: [{ type: 'text', text: 'Fixed.' }] } },
  ];
  const files = ['assistant_app', 'tool'].map((name) => {
    fs.mkdirSync(path.join(projects, name));
    const full = path.join(records, `${name}.jsonl`);
    fs.writeFileSync(full, lines(path.join(projects, name)).map((line) => JSON.stringify(line)).join('\n'));
    return full;
  });
  const projectNotes = [{ name: 'Bank-Assistant', file: 'x.md', repo: path.join(projects, 'assistant_app') }];
  const conversations = [];
  for (const file of files) conversations.push(await readConversation(file, Date.parse('2026-12-03T08:00:00Z')));
  // The test folders sit under the temporary folder, which a save normally skips; skip nothing here.
  const { work } = sortOutWork(conversations, []);
  const [day] = workByDay(work, projectNotes);
  assert.deepEqual(day.projects.map((project) => project.name).sort(), ['Bank-Assistant', 'tool']);
});
