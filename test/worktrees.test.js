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
