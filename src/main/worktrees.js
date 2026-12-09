'use strict';
// Parallel agents in git worktrees: which files they share, whether a branch can be landed on the main
// branch, and the git commands that read worktree state, land a branch (fast-forward only) and remove one.
const path = require('path');

// `git worktree list --porcelain`: blocks separated by blank lines; the first block is the main folder.
// Git writes C:/Users/... on Windows; the paths are made the system's own (C:\\Users\\...) so they compare
// equal to a session's folder. On the Mac path.normalize leaves git's paths as they are.
function parseWorktreeList(porcelain) {
  const blocks = String(porcelain || '')
    .split(/\n\s*\n/)
    .map((block) => block.trim())
    .filter(Boolean);
  return blocks.map((block, index) => {
    const lines = block.split('\n');
    const pathLine = lines.find((line) => line.startsWith('worktree '));
    const branchLine = lines.find((line) => line.startsWith('branch '));
    return {
      path: pathLine ? path.normalize(pathLine.slice('worktree '.length)) : '',
      branch: branchLine ? branchLine.slice('branch '.length).replace(/^refs\/heads\//, '') : null,
      isMain: index === 0,
    };
  });
}

// For each worktree: the files it changed that another worktree, or the main branch, changed too.
// entries: [{ key, label, files, mainChanged }]. Returns { [key]: [{ file, with: [labels] }] }, sorted.
function sharedFiles(entries, mainLabel) {
  const result = {};
  for (const entry of entries) {
    const shared = [];
    for (const file of [...entry.files].sort()) {
      const others = entries.filter((other) => other !== entry && other.files.includes(file)).map((other) => other.label);
      if (entry.mainChanged.includes(file)) others.push(mainLabel);
      if (others.length) shared.push({ file, with: others.sort() });
    }
    result[entry.key] = shared;
  }
  return result;
}

// sharedFiles for every worktree of a repository (a repoInfo result), each labelled by its branch name
// (or folder name when it has no branch). Returns { [worktree path]: [{ file, with }] }.
function sharedByWorktree(info) {
  const entries = info.worktrees.map((wt) => ({
    key: wt.path,
    label: wt.branch || wt.path.split('/').pop(),
    files: wt.files,
    mainChanged: wt.mainChanged,
  }));
  return sharedFiles(entries, info.mainBranch || translate('ana dal'));
}

// Whether a worktree's branch can be fast-forwarded onto the main branch now. The first failing fact wins,
// so the reason names what to fix first.
function landingCheck({ dirty, merging, mainIsAncestor, mainFolderBranch, mainBranch }) {
  if (merging) return { ok: false, reason: translate('Ajan çakışmayı çözmeden bitirdi.') };
  if (dirty) return { ok: false, reason: translate('Worktree\'de commit\'lenmemiş değişiklik var.') };
  if (mainFolderBranch !== mainBranch) return { ok: false, reason: translate('Ana klasör artık {mainBranch} dalında değil.', { mainBranch }) };
  if (!mainIsAncestor) return { ok: false, reason: translate('Ana dal bu dala alınmamış: ajan birleştirmeyi yapmadı ya da ana dal bu arada ilerledi. Tekrar dene.') };
  return { ok: true };
}

// What the agent in the worktree is asked to do before Podium lands its branch.
function LAND_PROMPT(mainBranch) {
  return [
    translate('Bu worktree\'deki işini ana dala hazırla:'),
    translate('(1) Commit\'lenmemiş değişiklik varsa anlamlı bir mesajla commit et.'),
    translate('(2) `git merge {mainBranch}` ile ana dalı bu dala al.', { mainBranch }),
    translate('(3) Çakışma çıkarsa iki tarafın amacını da koruyarak çöz ve commit et.'),
    translate('(4) Projenin testlerini çalıştır, kırılan varsa düzelt ve commit et.'),
    translate('(5) Ana dala kendin birleştirme, push yapma.'),
    translate('Bitince tek satırla sonucu yaz.'),
  ].join(' ');
}

// ---- git commands -------------------------------------------------------------------------------

const { execFile } = require('child_process');
const { translate } = require('../shared/i18n');

// Runs git in `cwd`. Resolves (never rejects) with ok, stdout and stderr: stderr carries git's own
// explanation when it refuses something, which is what the user is shown.
function gitResult(cwd, args) {
  return new Promise((resolve) => {
    const options = { timeout: 15000, maxBuffer: 4 * 1024 * 1024 };
    execFile('git', ['-C', cwd, '--no-optional-locks', ...args], options, (error, stdout, stderr) => {
      resolve({ ok: !error, stdout: String(stdout || ''), stderr: String(stderr || '').trim() });
    });
  });
}

async function gitOutput(cwd, args) {
  const result = await gitResult(cwd, args);
  return result.ok ? result.stdout.trim() : null;
}

const nonEmptyLines = (text) =>
  String(text || '')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

// Files with uncommitted changes (edited, staged or new). A rename "old -> new" counts as the new name.
async function uncommittedFiles(dir) {
  const status = await gitResult(dir, ['status', '--porcelain', '-uall']);
  return status.stdout
    .split('\n')
    .filter((line) => line.trim())
    .map((line) => line.slice(3).split(' -> ').pop().replace(/^"(.*)"$/, '$1'));
}

// One worktree compared with the main branch: commits ahead/behind, files it changed (committed since the
// common ancestor, plus uncommitted), and files the main branch changed since that ancestor.
async function worktreeState(entry, mainBranch) {
  const dirtyFiles = await uncommittedFiles(entry.path);
  const state = { path: entry.path, branch: entry.branch, ahead: 0, behind: 0, files: [...dirtyFiles].sort(), mainChanged: [] };
  if (!entry.branch || !mainBranch) return state;
  const counts = await gitOutput(entry.path, ['rev-list', '--left-right', '--count', `${mainBranch}...${entry.branch}`]);
  if (counts) [state.behind, state.ahead] = counts.split(/\s+/).map(Number);
  const mergeBase = await gitOutput(entry.path, ['merge-base', mainBranch, entry.branch]);
  if (!mergeBase) return state;
  const committed = nonEmptyLines(await gitOutput(entry.path, ['diff', '--name-only', `${mergeBase}..${entry.branch}`]));
  state.files = [...new Set([...committed, ...dirtyFiles])].sort();
  state.mainChanged = nonEmptyLines(await gitOutput(entry.path, ['diff', '--name-only', `${mergeBase}..${mainBranch}`])).sort();
  return state;
}

// The repository `dir` belongs to: its main folder, the branch open there, and every other worktree.
// null when `dir` is not in a git repository.
async function repoInfo(dir) {
  const gitCommonDir = await gitOutput(dir, ['rev-parse', '--path-format=absolute', '--git-common-dir']);
  if (!gitCommonDir) return null;
  const commonDir = path.normalize(gitCommonDir);
  const list = parseWorktreeList(await gitOutput(dir, ['worktree', 'list', '--porcelain']));
  const mainEntry = list.find((entry) => entry.isMain);
  if (!mainEntry) return null;
  const worktrees = [];
  for (const entry of list.filter((item) => !item.isMain)) worktrees.push(await worktreeState(entry, mainEntry.branch));
  return { commonDir, mainFolder: mainEntry.path, mainBranch: mainEntry.branch, worktrees };
}

// The facts landingCheck decides on, read after the agent's turn.
async function landingFacts(worktreePath, mainFolder, mainBranch, branch) {
  const merging = (await gitResult(worktreePath, ['rev-parse', '-q', '--verify', 'MERGE_HEAD'])).ok;
  const dirty = (await uncommittedFiles(worktreePath)).length > 0;
  const mainIsAncestor = (await gitResult(worktreePath, ['merge-base', '--is-ancestor', mainBranch, branch])).ok;
  const mainFolderBranch = (await gitOutput(mainFolder, ['branch', '--show-current'])) || null;
  return { dirty, merging, mainIsAncestor, mainFolderBranch, mainBranch };
}

// Moves the main folder's branch forward to `branch`. --ff-only cannot create a conflict: git refuses
// instead, and also refuses when it would overwrite uncommitted changes in the main folder.
async function fastForward(mainFolder, branch) {
  const count = await gitOutput(mainFolder, ['rev-list', '--count', `HEAD..${branch}`]);
  const merged = await gitResult(mainFolder, ['merge', '--ff-only', branch]);
  if (!merged.ok) return { ok: false, commits: 0, error: merged.stderr || translate('git merge --ff-only başarısız oldu.') };
  return { ok: true, commits: Number(count) || 0 };
}

// What deleting an unlanded worktree would lose: its commits not on the main branch, its uncommitted files.
async function unmergedSummary(mainFolder, mainBranch, worktreePath, branch) {
  const count = branch ? await gitOutput(mainFolder, ['rev-list', '--count', `${mainBranch}..${branch}`]) : '0';
  return { commits: Number(count) || 0, dirtyFiles: (await uncommittedFiles(worktreePath)).sort() };
}

// Removes a worktree folder and its branch. Without `force` nothing is removed unless the branch is already
// in the main folder's branch and the folder has nothing uncommitted (git's own checks do the latter).
async function removeWorktree(mainFolder, worktreePath, branch, { force }) {
  if (!force && branch) {
    const landed = (await gitResult(mainFolder, ['merge-base', '--is-ancestor', branch, 'HEAD'])).ok;
    if (!landed) return { ok: false, error: translate('{branch} dalı henüz ana dala alınmadı.', { branch }) };
  }
  // Claude may lock the worktree it works in; a lock alone must not stop the removal. Fails harmlessly
  // when there is no lock. In safe mode `worktree remove` still refuses a folder with uncommitted work.
  await gitResult(mainFolder, ['worktree', 'unlock', worktreePath]);
  const removeArgs = force ? ['worktree', 'remove', '--force', worktreePath] : ['worktree', 'remove', worktreePath];
  const removed = await gitResult(mainFolder, removeArgs);
  if (!removed.ok) return { ok: false, error: removed.stderr };
  if (!branch) return { ok: true };
  const deleted = await gitResult(mainFolder, ['branch', force ? '-D' : '-d', branch]);
  if (!deleted.ok) return { ok: false, error: deleted.stderr };
  return { ok: true };
}

module.exports = {
  parseWorktreeList,
  sharedFiles,
  sharedByWorktree,
  landingCheck,
  LAND_PROMPT,
  repoInfo,
  landingFacts,
  fastForward,
  unmergedSummary,
  removeWorktree,
};
