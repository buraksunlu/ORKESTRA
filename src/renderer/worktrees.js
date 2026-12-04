'use strict';
// Parallel agents in git worktrees, on screen: the ⎇ button and ⚠ warning in a pane header, a mark in the
// sidebar row, and the ⎇ window listing a repository's worktrees with "Ana dala al", "Sil" and "＋ Paralel ajan".
// Loaded after flow.js; uses el, toast, closeModelMenu, modelMenu, pendingShow and showNew from app.js.

// Appended to the second line of a sidebar row: ⎇ with commits ahead, ⚠ when files are shared.
function worktreeRowMark(s) {
  if (!s.wt) return '';
  let mark = `  ⎇ ↑${s.wt.ahead}`;
  if (s.wt.shared.length) mark += '  ⚠';
  return mark;
}

function sharedFilesText(shared) {
  return shared.map((item) => `${item.file} — ${item.with.join(', ')}`).join('\n');
}

// Pane header: ⎇ button for any session in a git project, ⚠ shared files, the "ana dala al" state.
function worktreeHead(head, s) {
  if (!s.git) return;
  head.appendChild(worktreeButton(s));
  if (s.wt && s.wt.shared.length) {
    const warning = setIcon(el('span', 'wt-warn'), 'alert', translate('{sharedCount} ortak dosya', { sharedCount: s.wt.shared.length }));
    warning.title = translate('Başka bir worktree ya da ana dal da bu dosyaları değiştiriyor:\n{files}', { files: sharedFilesText(s.wt.shared) });
    head.appendChild(warning);
  }
  const landing = landingChip(s.landing);
  if (landing) head.appendChild(landing);
}

function worktreeButton(s) {
  let label = '';
  if (s.wt) label = `↑${s.wt.ahead}`;
  else if (s.worktreeCount) label = String(s.worktreeCount);
  const button = setIcon(el('button', `wt-btn${s.wt || s.worktreeCount ? ' on' : ''}`), 'fork', label);
  button.title = translate('Worktree\'ler: paralel ajan aç, ana dala al, sil');
  button.onclick = (event) => {
    event.stopPropagation();
    openRepoPopover(s.id, button);
  };
  return button;
}

function landingChip(landing) {
  if (!landing) return null;
  if (landing.phase === 'agent') return el('span', 'wt-landing', translate('⏳ ana dala alınıyor'));
  const chip = el('span', 'wt-landing blocked', translate('⛔ takıldı'));
  chip.title = landing.reason || '';
  return chip;
}

// ---- the ⎇ window ------------------------------------------------------------------------------

async function openRepoPopover(id, anchor) {
  closeModelMenu();
  const box = el('div', 'popover wt-pop');
  const popup = { box, id, confirming: null }; // confirming: { path, summary, error } while asking before a forced delete
  box._rerender = async () => renderRepoPopover(popup, await ork.call('repoView', id));
  await box._rerender();
  document.body.appendChild(box);
  const rect = anchor.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(window.innerWidth - 420 - 8, rect.right - 420))}px`;
  box.style.top = `${rect.bottom + 6}px`;
  modelMenu = box; // shares the outside-click and Esc handling of the other popovers
}

function renderRepoPopover(popup, view) {
  const box = popup.box;
  box.textContent = '';
  if (!view) {
    box.appendChild(el('div', 'pop-note', translate('Git bilgisi henüz okunmadı; birkaç saniye sonra tekrar aç.')));
    return;
  }
  box.appendChild(repoTitle(popup, view));
  if (!view.items.length) {
    box.appendChild(el('div', 'pop-note', translate('Henüz worktree yok. ＋ Paralel ajan, bu projede kendi klasöründe ve kendi dalında çalışan yeni bir oturum açar.')));
  }
  for (const item of view.items) box.appendChild(worktreeItem(popup, view, item));
}

function repoTitle(popup, view) {
  const title = el('div', 'wt-title');
  const mainBranch = view.mainBranch || translate('— (ana klasör bir dalda değil)');
  // Not .pop-title: that one is upper-cased, which would change branch names (main -> MAİN).
  title.appendChild(el('span', 'wt-heading', translate('{project} · ana dal: {mainBranch}', { project: view.project, mainBranch })));
  const add = el('button', 'btn small', translate('＋ Paralel ajan'));
  add.onclick = () => startParallelAgent(popup.id);
  title.appendChild(add);
  return title;
}

async function startParallelAgent(id) {
  closeModelMenu();
  const newId = await ork.call('parallelAgent', id);
  if (!newId) return toast(translate('Paralel ajan açılamadı.'));
  pendingShow = newId;
  if (S.byId.has(newId)) {
    pendingShow = null;
    showNew(newId);
  }
}

function worktreeItem(popup, view, item) {
  const row = el('div', 'wt-item');
  row.appendChild(el('div', 'wt-name', `⎇ ${item.sessionName || item.branch || item.path}`));
  row.appendChild(el('div', 'wt-meta muted', worktreeMeta(item)));
  if (item.shared.length) {
    const shared = el('div', 'wt-shared', `⚠ ${item.shared.map((entry) => `${entry.file} (${entry.with.join(', ')} ile ortak)`).join(', ')}`);
    shared.title = sharedFilesText(item.shared);
    row.appendChild(shared);
  }
  if (item.landing && item.landing.phase === 'blocked') row.appendChild(el('div', 'wt-blocked', `⛔ ${item.landing.reason}`));
  if (popup.confirming && popup.confirming.path === item.path) row.appendChild(confirmDelete(popup, item));
  else row.appendChild(worktreeActions(popup, view, item));
  return row;
}

function worktreeMeta(item) {
  const parts = [translate('✏️ {changed} dosya', { changed: item.changed }), `↑${item.ahead} ↓${item.behind}`];
  const state = { running: translate('çalışıyor'), done: translate('bitti'), ask: translate('izin bekliyor'), idle: translate('boşta'), exited: translate('kapalı') }[item.state];
  parts.push(item.sessionId ? state || '' : translate('oturum yok'));
  if (item.landing && item.landing.phase === 'agent') parts.push(translate('⏳ ana dala alınıyor'));
  return parts.filter(Boolean).join(' · ');
}

function worktreeActions(popup, view, item) {
  const actions = el('div', 'wt-actions');
  const blocked = item.landing && item.landing.phase === 'blocked';
  const land = el('button', 'btn small primary', blocked ? translate('Tekrar dene') : translate('Ana dala al'));
  const nothingToLand = item.ahead === 0 && item.changed === 0;
  land.disabled = !view.mainBranch || nothingToLand || (item.landing && item.landing.phase === 'agent');
  if (nothingToLand) land.title = translate('Ana dala alınacak bir değişiklik yok.');
  land.onclick = () => landWorktree(item);
  const remove = el('button', 'btn small ghost', translate('Sil'));
  remove.onclick = () => removeWorktree(popup, item);
  actions.append(land, remove);
  return actions;
}

async function landWorktree(item) {
  const result = item.sessionId ? await ork.call('landWorktree', item.sessionId) : await ork.call('landWorktreePath', item.path);
  if (!result.ok) return toast(result.reason || translate('Ana dala alınamadı.'), 5000);
  toast(translate('⏳ Ajan ana dalı kendi dalına alıyor; bitince ORKESTRA ana dala ekleyecek.'), 5000);
}

// Safe removal first; when git refuses (unlanded or uncommitted work), ask before forcing it.
async function removeWorktree(popup, item) {
  const result = await ork.call('discardWorktree', item.path, false);
  if (result.ok) return toast(translate('🗑 {branch} silindi.', { branch: item.branch || item.path }));
  const summary = await ork.call('unmergedSummary', item.path);
  popup.confirming = { path: item.path, summary, error: result.error };
  popup.box._rerender();
}

function confirmDelete(popup, item) {
  const { summary, error } = popup.confirming;
  const box = el('div', 'wt-confirm');
  const losses = [];
  if (summary.commits) losses.push(translate('{commits} commit', { commits: summary.commits }));
  if (summary.dirtyFiles.length) losses.push(translate('{dirtyFilesCount} commit\'lenmemiş dosya', { dirtyFilesCount: summary.dirtyFiles.length }));
  const text = losses.length ? `${losses.join(' ve ')} kaybolacak.` : (error || translate('Git güvenli silmeyi reddetti.'));
  box.appendChild(el('div', 'wt-blocked', translate('{text} Yine de silinsin mi?', { text })));
  const yes = el('button', 'btn small danger', translate('Evet, sil'));
  yes.onclick = async () => {
    popup.confirming = null;
    const result = await ork.call('discardWorktree', item.path, true);
    toast(result.ok ? translate('🗑 {branch} silindi.', { branch: item.branch || item.path }) : result.error || translate('Silinemedi.'), 5000);
    popup.box._rerender();
  };
  const no = el('button', 'btn small ghost', translate('Vazgeç'));
  no.onclick = () => {
    popup.confirming = null;
    popup.box._rerender();
  };
  const actions = el('div', 'wt-actions');
  actions.append(yes, no);
  box.appendChild(actions);
  return box;
}

ork.on('notice', (text) => toast(text, 6000));
