'use strict';
// Tests for the worktree flow: the pure decisions first, then the git commands against a throwaway repository.
const test = require('node:test');
const assert = require('node:assert');
const W = require('../src/main/worktrees');

test('worktree list: main first, branches and detached heads', () => {
  const out =
    'worktree /r\nHEAD aaa\nbranch refs/heads/main\n\n' +
    'worktree /r/.claude/worktrees/a\nHEAD bbb\nbranch refs/heads/wt-a\n\n' +
    'worktree /r/x\nHEAD ccc\ndetached\n';
  assert.deepEqual(W.parseWorktreeList(out), [
    { path: '/r', branch: 'main', isMain: true },
    { path: '/r/.claude/worktrees/a', branch: 'wt-a', isMain: false },
    { path: '/r/x', branch: null, isMain: false },
  ]);
});

test('shared files: between worktrees and with the main branch', () => {
  const shared = W.sharedFiles(
    [
      { key: 'a', label: 'is-a', files: ['x.cs', 'y.cs'], mainChanged: ['y.cs'] },
      { key: 'b', label: 'is-b', files: ['x.cs', 'z.cs'], mainChanged: [] },
    ],
    'main',
  );
  assert.deepEqual(shared.a, [
    { file: 'x.cs', with: ['is-b'] },
    { file: 'y.cs', with: ['main'] },
  ]);
  assert.deepEqual(shared.b, [{ file: 'x.cs', with: ['is-a'] }]);
});

test('landing check: every blocking fact has its own reason', () => {
  const good = { dirty: false, merging: false, mainIsAncestor: true, mainFolderBranch: 'main', mainBranch: 'main' };
  assert.deepEqual(W.landingCheck(good), { ok: true });
  assert.match(W.landingCheck({ ...good, merging: true }).reason, /çakışma/);
  assert.match(W.landingCheck({ ...good, dirty: true }).reason, /commit/);
  assert.match(W.landingCheck({ ...good, mainIsAncestor: false }).reason, /ana dal/);
  assert.match(W.landingCheck({ ...good, mainFolderBranch: 'feature' }).reason, /main/);
});

test('land prompt names the main branch and forbids merging into it', () => {
  const prompt = W.LAND_PROMPT('trunk');
  assert.match(prompt, /git merge trunk/);
  assert.match(prompt, /push yapma/);
});

// ---- git commands, against a throwaway repository ------------------------------------------------

const fs = require('fs');
const os = require('os');
const path = require('path');
const { execFileSync } = require('child_process');

// Commits made by the tests (and by `git merge` in a worktree) need an identity.
Object.assign(process.env, { GIT_AUTHOR_NAME: 'Test', GIT_AUTHOR_EMAIL: 'test@example.com', GIT_COMMITTER_NAME: 'Test', GIT_COMMITTER_EMAIL: 'test@example.com' });

function git(dir, ...args) {
  return execFileSync('git', ['-C', dir, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
}

function commitFile(dir, file, text) {
  fs.writeFileSync(path.join(dir, file), text);
  git(dir, 'add', file);
  git(dir, 'commit', '-q', '-m', `change ${file}`);
}

// A repository on `main` with a.txt and b.txt, and one worktree on branch wt-a.
function makeRepo() {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ork-wt-')));
  const main = path.join(root, 'main');
  const worktree = path.join(root, 'wa');
  fs.mkdirSync(main);
  git(main, 'init', '-q', '-b', 'main');
  commitFile(main, 'a.txt', 'a\n');
  commitFile(main, 'b.txt', 'b\n');
  git(main, 'worktree', 'add', '-q', '-b', 'wt-a', worktree);
  return { main, worktree };
}

test('repo info: ahead count, changed files and main-side changes', async () => {
  const { main, worktree } = makeRepo();
  commitFile(worktree, 'a.txt', 'a from the agent\n');
  fs.writeFileSync(path.join(worktree, 'new.txt'), 'not committed yet\n');
  commitFile(main, 'b.txt', 'b on main\n');
  const info = await W.repoInfo(worktree);
  assert.equal(info.mainFolder, main);
  assert.equal(info.mainBranch, 'main');
  assert.equal(info.worktrees.length, 1);
  const wt = info.worktrees[0];
  assert.equal(wt.path, worktree);
  assert.equal(wt.branch, 'wt-a');
  assert.equal(wt.ahead, 1);
  assert.equal(wt.behind, 1);
  assert.deepEqual(wt.files, ['a.txt', 'new.txt']);
  assert.deepEqual(wt.mainChanged, ['b.txt']);
  assert.equal((await W.repoInfo(main)).commonDir, info.commonDir);
});

test('fast-forward lands a branch that already contains main, and refuses one that does not', async () => {
  const { main, worktree } = makeRepo();
  commitFile(worktree, 'a.txt', 'a from the agent\n');
  commitFile(main, 'b.txt', 'b on main\n');
  const refused = await W.fastForward(main, 'wt-a');
  assert.equal(refused.ok, false);
  assert.ok(refused.error);
  git(worktree, 'merge', '-q', '--no-edit', 'main'); // what the agent does
  const facts = await W.landingFacts(worktree, main, 'main', 'wt-a');
  assert.deepEqual(W.landingCheck(facts), { ok: true });
  const landed = await W.fastForward(main, 'wt-a');
  assert.equal(landed.ok, true);
  assert.equal(landed.commits, 2); // the agent's commit and its merge commit
  assert.equal(git(main, 'rev-parse', 'HEAD'), git(worktree, 'rev-parse', 'HEAD'));
});

test('fast-forward never touches a dirty main folder file it would overwrite', async () => {
  const { main, worktree } = makeRepo();
  commitFile(worktree, 'a.txt', 'a from the agent\n');
  fs.writeFileSync(path.join(main, 'a.txt'), 'my unsaved edit\n');
  const result = await W.fastForward(main, 'wt-a');
  assert.equal(result.ok, false);
  assert.ok(result.error);
  assert.equal(fs.readFileSync(path.join(main, 'a.txt'), 'utf8'), 'my unsaved edit\n');
});

test('an unresolved merge in the worktree is reported as merging', async () => {
  const { main, worktree } = makeRepo();
  commitFile(worktree, 'a.txt', 'agent version\n');
  commitFile(main, 'a.txt', 'main version\n');
  try {
    git(worktree, 'merge', '-q', '--no-edit', 'main');
  } catch {} // conflict: git exits 1 and leaves MERGE_HEAD
  const facts = await W.landingFacts(worktree, main, 'main', 'wt-a');
  assert.equal(facts.merging, true);
  assert.match(W.landingCheck(facts).reason, /çakışma/);
});

test('safe removal refuses unmerged work; forced removal deletes it', async () => {
  const { main, worktree } = makeRepo();
  commitFile(worktree, 'a.txt', 'unmerged work\n');
  fs.writeFileSync(path.join(worktree, 'draft.txt'), 'not committed\n');
  const safe = await W.removeWorktree(main, worktree, 'wt-a', { force: false });
  assert.equal(safe.ok, false);
  assert.ok(fs.existsSync(worktree));
  assert.deepEqual(await W.unmergedSummary(main, 'main', worktree, 'wt-a'), { commits: 1, dirtyFiles: ['draft.txt'] });
  const forced = await W.removeWorktree(main, worktree, 'wt-a', { force: true });
  assert.equal(forced.ok, true);
  assert.equal(fs.existsSync(worktree), false);
  assert.equal(git(main, 'branch', '--list', 'wt-a'), '');
});

test('safe removal works once the branch is landed', async () => {
  const { main, worktree } = makeRepo();
  commitFile(worktree, 'a.txt', 'landed work\n');
  assert.equal((await W.fastForward(main, 'wt-a')).ok, true);
  const result = await W.removeWorktree(main, worktree, 'wt-a', { force: false });
  assert.equal(result.ok, true);
  assert.equal(fs.existsSync(worktree), false);
});
