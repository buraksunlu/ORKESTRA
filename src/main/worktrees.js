'use strict';
// Parallel agents in git worktrees: which files they share, whether a branch can be landed on the main
// branch, and the git commands that read worktree state, land a branch (fast-forward only) and remove one.

// `git worktree list --porcelain`: blocks separated by blank lines; the first block is the main folder.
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
      path: pathLine ? pathLine.slice('worktree '.length) : '',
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

// Whether a worktree's branch can be fast-forwarded onto the main branch now. The first failing fact wins,
// so the reason names what to fix first.
function landingCheck({ dirty, merging, mainIsAncestor, mainFolderBranch, mainBranch }) {
  if (merging) return { ok: false, reason: 'Ajan çakışmayı çözmeden bitirdi.' };
  if (dirty) return { ok: false, reason: "Worktree'de commit'lenmemiş değişiklik var." };
  if (mainFolderBranch !== mainBranch) return { ok: false, reason: `Ana klasör artık ${mainBranch} dalında değil.` };
  if (!mainIsAncestor) return { ok: false, reason: 'Bu arada ana dal ilerledi; tekrar dene.' };
  return { ok: true };
}

// What the agent in the worktree is asked to do before ORKESTRA lands its branch.
function LAND_PROMPT(mainBranch) {
  return [
    "Bu worktree'deki işini ana dala hazırla:",
    "(1) Commit'lenmemiş değişiklik varsa anlamlı bir mesajla commit et.",
    `(2) \`git merge ${mainBranch}\` ile ana dalı bu dala al.`,
    '(3) Çakışma çıkarsa iki tarafın amacını da koruyarak çöz ve commit et.',
    '(4) Projenin testlerini çalıştır, kırılan varsa düzelt ve commit et.',
    '(5) Ana dala kendin birleştirme, push yapma.',
    'Bitince tek satırla sonucu yaz.',
  ].join(' ');
}

module.exports = { parseWorktreeList, sharedFiles, landingCheck, LAND_PROMPT };
