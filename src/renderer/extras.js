'use strict';
// Loaded after app.js and uses its globals (S, terms, el, $, show, toast, renderGrid, ...).
//   - last message of a finished session, under its row
//   - answering a permission prompt from the sidebar
//   - diff pane (uncommitted changes of a session's folder), placed and sized like a terminal pane
//   - workspaces: named sets of up to four sessions brought on screen with one click

// ------------------------------------------------------------------ permission prompts

// True when Claude Code's allow/deny dialog is on the terminal screen right now:
// "1. Yes" ... "N. No" ... "Esc to cancel". Read from the live screen, not the scrollback.
function permissionDialogOnScreen(id) {
  const t = terms.get(id);
  if (!t) return false;
  const b = t.term.buffer.active;
  let yes = false;
  let no = false;
  let esc = false;
  for (let y = b.baseY; y < b.baseY + t.term.rows; y++) {
    const l = b.getLine(y);
    if (!l) continue;
    const x = l.translateToString(true);
    if (/^\s*(❯\s*)?1\.\s+Yes\b/.test(x)) yes = true;
    else if (/^\s*(❯\s*)?\d\.\s+No\b/.test(x)) no = true;
    if (/Esc to cancel/i.test(x)) esc = true;
  }
  return yes && no && esc;
}

async function answerPermission(id, allow) {
  const s = S.byId.get(id);
  if (!s || s.state !== 'ask' || s.askKind !== 'permission') return;
  if (!permissionDialogOnScreen(id)) {
    toast(translate('İzin penceresi ekranda bulunamadı; güvenlik için bölmeden cevapla.'), 5000);
    show(id);
    return;
  }
  const r = await ork.call('answer', id, allow);
  if (!r.ok) return toast(r.reason || translate('Cevap gönderilemedi.'), 5000);
  toast(allow ? translate('✓ {name}: izin verildi', { name: s.name }) : translate('✕ {name}: reddedildi, Claude ne yapacağını soruyor', { name: s.name }));
}

function pendingText(s) {
  const p = s.pending;
  if (!p) return '';
  return p.text ? `${p.tool}: ${p.text}` : p.tool;
}

// Extra lines under a session row: what is asking for permission (with answers), or the last message.
function rowExtras(row, s) {
  if (s.state === 'ask' && s.pending) {
    const line = el('div', 'pend', pendingText(s));
    line.title = pendingText(s);
    row.appendChild(line);
    if (s.askKind === 'permission') {
      const acts = el('div', 'pacts');
      if (permissionDialogOnScreen(s.id)) {
        const ok = el('button', 'pbtn ok', translate('✓ Onayla'));
        ok.title = translate('Bu seferlik izin ver (Claude Code penceresindeki "1. Yes")');
        ok.onclick = (e) => {
          e.stopPropagation();
          answerPermission(s.id, true);
        };
        const no = el('button', 'pbtn no', translate('✕ Reddet'));
        no.title = translate('Reddet (Esc): Claude durur ve ne yapacağını sorar');
        no.onclick = (e) => {
          e.stopPropagation();
          answerPermission(s.id, false);
        };
        acts.append(ok, no);
      } else {
        acts.appendChild(el('span', 'muted', translate('cevaplamak için bölmeyi aç')));
      }
      row.appendChild(acts);
    }
    return;
  }
  if ((s.state === 'done' || s.state === 'idle') && s.lastMsg) {
    const m = el('div', 'last', s.lastMsg);
    m.title = s.lastMsg;
    row.appendChild(m);
  }
}

// Re-draw rows when a dialog appears on a parked terminal before the notification arrives.
setInterval(() => {
  if (S.sessions.some((s) => s.state === 'ask' && s.askKind === 'permission')) renderList();
}, 2000);

// ------------------------------------------------------------------ diff pane
// A pane like a terminal: it can be moved, resized, zoomed (⌘+ / ⌘- or A− A+) and closed. It shows the
// uncommitted changes of one session's folder and reloads itself when that session finishes or its files change.

const diffs = new Map(); // key -> { loading, data, sig }

function diffPaneFor(key) {
  let p = panes.get(key);
  if (p) return p;
  p = el('div', 'pane diff-pane');
  p.dataset.id = key;
  const head = el('div', 'pane-head');
  const body = el('div', 'pane-body diff-body');
  p.append(head, body);
  wirePane(p, key);
  panes.set(key, p);
  return p;
}

// Opens (or focuses) the diff pane of a session, beside the session's own pane when it is on screen.
function openDiff(id) {
  const s = id && S.byId.get(id);
  if (!s) return toast(translate('Önce bir oturuma odaklan.'));
  const key = 'diff:' + id;
  if (!Layout.has(S.tree, key)) {
    const keys = Layout.leaves(S.tree);
    if (keys.length >= MAX_PANES) {
      const target = keys.includes(S.focusedKey) ? S.focusedKey : keys[keys.length - 1];
      setTree(Layout.replace(S.tree, target, key));
    } else {
      const target = keys.includes(id) ? id : keys.includes(S.focusedKey) ? S.focusedKey : keys[keys.length - 1];
      setTree(Layout.insert(S.tree, target, key, sideFor(target)));
    }
    renderGrid();
    pushView();
  }
  focusKey(key);
  loadDiff(key);
}

function closeDiff(id) {
  hidePane('diff:' + id);
}

async function loadDiff(key) {
  const st = diffs.get(key) || {};
  st.loading = true;
  diffs.set(key, st);
  renderDiffPane(key);
  const data = await ork.call('diff', diffSession(key));
  st.loading = false;
  st.data = data;
  st.sel = null;
  renderDiffPane(key);
}

// Changes when the session finishes a turn or its changed-file count moves: time to reload.
function diffSig(id) {
  const s = S.byId.get(id);
  return s ? `${s.state}|${s.git ? s.git.changed : ''}` : '';
}

function renderDiffHead(key) {
  const p = panes.get(key);
  if (!p) return;
  const id = diffSession(key);
  const s = S.byId.get(id);
  const st = diffs.get(key) || {};
  const d = st.data;
  p.classList.toggle('focused', S.focusedKey === key);
  const head = p.querySelector('.pane-head');
  head.textContent = '';
  const left = el('div', 'hleft');
  left.appendChild(el('span', 'pname', `Δ ${s ? s.name : ''}`));
  if (d && d.branch) left.appendChild(setIcon(el('span', 'g'), 'branch', d.branch));
  if (d && d.files) {
    const add = d.files.reduce((a, f) => a + f.added, 0);
    const del = d.files.reduce((a, f) => a + f.removed, 0);
    left.appendChild(el('span', '', translate('{filesCount} dosya', { filesCount: d.files.length })));
    if (add) left.appendChild(el('span', 'g', `+${add}`));
    if (del) left.appendChild(el('span', 'r', `−${del}`));
  }
  if (st.loading) left.appendChild(el('span', 'muted', translate('okunuyor…')));
  const right = el('div', 'hright');
  const btn = (txt, title, fn) => {
    const b = el('button', 'hbtn', txt);
    b.title = title;
    b.onclick = (e) => {
      e.stopPropagation();
      fn();
    };
    right.appendChild(b);
    return b;
  };
  btn('A−', translate('Küçült (⌘-)'), () => zoomPane(key, -1));
  btn('A+', translate('Büyüt (⌘+)'), () => zoomPane(key, +1));
  btn('⟳', translate('Yenile'), () => loadDiff(key));
  setIcon(btn('', translate('Kapat (⌘W)'), () => hidePane(key)), 'minus');
  head.append(left, right);
}

const MAX_LINES_PER_FILE = 4000;

function renderDiffPane(key) {
  const p = panes.get(key);
  if (!p) return;
  renderDiffHead(key);
  const body = p.querySelector('.pane-body');
  const keepScroll = body.querySelector('.dv-body');
  const scroll = keepScroll ? keepScroll.scrollTop : 0;
  body.textContent = '';
  body.style.fontSize = `${fontFor(key)}px`;
  const st = diffs.get(key) || {};
  const d = st.data;
  if (!d) {
    body.appendChild(el('div', 'dv-empty muted', st.loading ? translate('Okunuyor…') : ''));
    if (!st.loading) loadDiff(key);
    return;
  }
  if (d.error) return body.appendChild(el('div', 'dv-empty muted', d.error));
  if (!d.files.length) return body.appendChild(el('div', 'dv-empty muted', translate('Commit edilmemiş değişiklik yok.')));
  const view = el('div', 'dv');
  const files = el('div', 'dv-files');
  const main = el('div', 'dv-body');
  const sub = el('div', 'dv-sub muted', translate('{folder} · HEAD\'e göre', { folder: d.dir.replace(/^\/Users\/[^/]+/, '~') }));
  if (d.truncated) sub.appendChild(el('span', 'o', translate(' · çok büyük, bir kısmı gösteriliyor')));
  main.appendChild(sub);
  d.files.forEach((f, i) => {
    const item = el('div', 'dv-file');
    item.title = f.path;
    item.appendChild(el('span', 'dv-path', f.path));
    const n = el('span', 'dv-n');
    if (f.added) n.appendChild(el('span', 'g', `+${f.added}`));
    if (f.removed) n.appendChild(el('span', 'r', ` −${f.removed}`));
    if (f.note) n.appendChild(el('span', 'muted', 'yeni'));
    item.appendChild(n);
    item.onclick = () => {
      const sec = main.querySelector(`[data-i="${i}"]`);
      if (sec) main.scrollTop = sec.offsetTop - main.offsetTop;
    };
    files.appendChild(item);

    const sec = el('div', 'dv-sec');
    sec.dataset.i = String(i);
    const sh = el('div', 'dv-sec-head');
    sh.appendChild(el('span', '', f.path));
    if (f.added || f.removed) sh.appendChild(el('span', 'muted', `  +${f.added} −${f.removed}`));
    sec.appendChild(sh);
    if (f.note) sec.appendChild(el('div', 'dl muted', f.note));
    const lines = f.lines.slice(1); // the "diff --git" line repeats the header
    const shown = lines.slice(0, MAX_LINES_PER_FILE);
    // Line numbers from the hunk headers: new-file numbers for added and unchanged lines, old ones for removed.
    let oldNo = 0;
    let newNo = 0;
    let inHunk = false;
    shown.forEach((line, li) => {
      let cls = 'dl';
      let no = '';
      const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)/.exec(line);
      if (hunk) {
        oldNo = Number(hunk[1]);
        newNo = Number(hunk[2]);
        inHunk = true;
        cls += ' hunk';
      } else if (!inHunk || line.startsWith('\\') || line.startsWith('+++') || line.startsWith('---')) cls += ' meta';
      else if (line.startsWith('+')) {
        cls += ' add';
        no = newNo++;
      } else if (line.startsWith('-')) {
        cls += ' del';
        no = oldNo++;
      } else {
        no = newNo++;
        oldNo++;
      }
      const row = el('div', cls);
      const ln = el('span', 'ln', no === '' ? '' : String(no));
      row.append(ln, el('span', 'lt', line || ' '));
      if (no !== '') {
        row.dataset.li = String(li);
        row.dataset.ln = String(no);
        ln.title = translate('Bu satıra yorum yaz, Claude’a gönder (⇧-tık: aralık seç)');
        ln.onclick = (e) => {
          e.stopPropagation();
          selectDiffLine(key, i, li, e.shiftKey);
        };
      }
      sec.appendChild(row);
    });
    if (lines.length > shown.length) sec.appendChild(el('div', 'dl muted', translate('… {count} satır daha', { count: lines.length - shown.length })));
    main.appendChild(sec);
  });
  view.append(files, main);
  body.appendChild(view);
  main.scrollTop = scroll;
  if (st.sel) paintSelection(key);
}

// ---- comments on diff lines: select lines by their numbers, write, send to the session's Claude ----------

function selectDiffLine(key, f, li, extend) {
  const st = diffs.get(key);
  if (!st) return;
  if (extend && st.sel && st.sel.f === f) {
    st.sel.a = Math.min(st.sel.a, li);
    st.sel.b = Math.max(st.sel.b, li);
  } else st.sel = { f, a: li, b: li, text: st.sel ? st.sel.text : '' };
  paintSelection(key);
}

function paintSelection(key) {
  const p = panes.get(key);
  const st = diffs.get(key);
  if (!p || !st) return;
  p.querySelectorAll('.dl.sel').forEach((r) => r.classList.remove('sel'));
  const old = p.querySelector('.dc-box');
  if (old) {
    if (st.sel) st.sel.text = old.querySelector('textarea').value;
    old.remove();
  }
  if (!st.sel) return;
  const sec = p.querySelector(`.dv-sec[data-i="${st.sel.f}"]`);
  if (!sec) return;
  const rows = [...sec.querySelectorAll('.dl[data-li]')].filter((r) => {
    const li = Number(r.dataset.li);
    return li >= st.sel.a && li <= st.sel.b;
  });
  rows.forEach((r) => r.classList.add('sel'));
  const last = rows[rows.length - 1];
  if (!last) return;
  const box = el('div', 'dc-box');
  const from = rows[0].dataset.ln;
  const to = last.dataset.ln;
  const file = st.data.files[st.sel.f];
  const lines = from === to ? from : `${from}–${to}`;
  box.appendChild(el('div', 'dc-title muted', translate('{path} · satır {lines}', { path: file.path, lines })));
  const ta = el('textarea', 'input dc-text');
  ta.rows = 3;
  ta.placeholder = translate('Claude’a ne yapmasını istediğini yaz…  (⌘Enter gönder · Esc vazgeç)');
  ta.value = st.sel.text || '';
  const acts = el('div', 'dc-acts');
  const cancel = el('button', 'btn ghost', translate('Vazgeç'));
  const sendB = el('button', 'btn primary', translate('Claude’a gönder'));
  cancel.onclick = () => {
    st.sel = null;
    paintSelection(key);
  };
  sendB.onclick = () => sendDiffComment(key, ta.value);
  ta.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter' && e.metaKey) {
      e.preventDefault();
      sendDiffComment(key, ta.value);
    } else if (e.key === 'Escape') {
      e.preventDefault();
      cancel.onclick();
    }
  };
  acts.append(cancel, sendB);
  box.append(ta, acts);
  last.after(box);
  setTimeout(() => ta.focus(), 0);
}

async function sendDiffComment(key, comment) {
  const st = diffs.get(key);
  const text = (comment || '').trim();
  if (!st || !st.sel || !text) return toast(translate('Önce yorumu yaz.'));
  const sid = diffSession(key);
  const s = S.byId.get(sid);
  if (!s || !s.alive) return toast(translate('Oturum kapalı.'));
  const file = st.data.files[st.sel.f];
  const rows = file.lines.slice(1).slice(st.sel.a, st.sel.b + 1);
  const p = panes.get(key);
  const sel = p ? [...p.querySelectorAll('.dl.sel')] : [];
  const from = sel.length ? sel[0].dataset.ln : '';
  const to = sel.length ? sel[sel.length - 1].dataset.ln : '';
  const where = from === to ? translate('satır {from}', { from }) : translate('satır {from}-{to}', { from, to });
  const msg = translate('Diff yorumu: {path} {where} (commit edilmemiş değişiklik)\n\n```diff\n{diff}\n```\n\n{text}', { path: file.path, where, diff: rows.join('\n'), text });
  let r;
  if ((s.state === 'done' || s.state === 'idle') && promptDraft(sid)) {
    await ork.call('enqueue', sid, msg, false);
    r = { queued: true, draft: true };
  } else r = await ork.call('sendOrQueue', sid, msg, false);
  if (r && r.ok === false) return toast(r.reason || translate('Gönderilemedi.'));
  st.sel = null;
  paintSelection(key);
  toast(r.sent ? translate('💬 {name}: yorum gönderildi', { name: s.name }) : r.draft ? translate('💬 {name}: yazı kutusu dolu, yorum kuyruğa eklendi', { name: s.name }) : translate('💬 {name}: Claude meşgul, yorum kuyruğa eklendi ({position}.)', { name: s.name, position: r.position }), 4000);
}

// ⌘-scroll / pinch inside a diff pane zooms it, like a browser page.
document.addEventListener(
  'wheel',
  (e) => {
    if (!e.ctrlKey && !e.metaKey) return;
    const p = e.target.closest && e.target.closest('.diff-pane');
    if (!p) return;
    e.preventDefault();
    zoomPane(p.dataset.id, e.deltaY < 0 ? +1 : -1);
  },
  { passive: false },
);

// ------------------------------------------------------------------ workspaces

// The live session of a saved member: by id, then by conversation id.
function liveOf(m) {
  return S.sessions.find((s) => s.id === m.id) || S.sessions.find((s) => s.claudeId && s.claudeId === m.claudeId) || null;
}

function spaceIsOnScreen(sp) {
  const ids = sp.members.map((m) => liveOf(m)).map((s) => s && s.id);
  return ids.length === S.visible.length && ids.every((id) => id && S.visible.includes(id));
}

// Each workspace with its members: the live session, or null when it is closed. A session shows under the first
// workspace that has it (saves from before the move-on-save rule could put one in two), so it never appears twice.
function workspaceMembers() {
  const claimed = new Set();
  const bySpace = new Map();
  for (const sp of S.spaces || []) {
    const members = [];
    for (const saved of sp.members) {
      const live = liveOf(saved);
      if (live && claimed.has(live.id)) continue;
      if (live) claimed.add(live.id);
      members.push({ saved, live });
    }
    bySpace.set(sp.id, members);
  }
  return { bySpace, claimed };
}

// Ids of the sessions shown under a workspace; the main list leaves them out.
function workspaceSessionIds() {
  return workspaceMembers().claimed;
}

function workspaceOf(sessionId) {
  const { bySpace } = workspaceMembers();
  const owner = (S.spaces || []).find((sp) => bySpace.get(sp.id).some((x) => x.live && x.live.id === sessionId));
  return owner || null;
}

// Workspaces are closed (members hidden) until opened, and stay as left across restarts.
const expandedSpaces = new Set(JSON.parse(localStorage.getItem('expandedSpaces') || '[]'));

function setSpaceExpanded(id, expanded) {
  if (expanded) expandedSpaces.add(id);
  else expandedSpaces.delete(id);
  localStorage.setItem('expandedSpaces', JSON.stringify([...expandedSpaces]));
}

// The workspaces section at the top of the sidebar list, like folders: a row per workspace, its sessions under it
// when expanded. Members get their ⌘1-9 numbers first, even while hidden, as in a collapsed category.
function appendSpaces(list) {
  const box = el('div', 'spaces');
  box.appendChild(spacesHead());
  list.appendChild(box);
  if (!(S.spaces || []).length) {
    const hint = el('div', 'sp-hint muted', translate('İstediğin oturumları seçip kaydet, sonra tek tıkla geri getir.'));
    hint.onclick = () => modalSpace.show();
    box.appendChild(hint);
    return;
  }
  const { bySpace } = workspaceMembers();
  S.spaces.forEach((sp, index) => {
    const members = bySpace.get(sp.id);
    const expanded = expandedSpaces.has(sp.id);
    box.appendChild(spaceRow(sp, index, members, expanded));
    for (const { saved, live } of members) {
      if (live) S.displayOrder.push(live.id);
      if (!expanded) continue;
      if (live) box.appendChild(memberRow(live));
      else box.appendChild(closedMemberRow(sp, saved));
    }
    if (expanded && !members.length) box.appendChild(el('div', 'sp-empty muted', translate('Boş · sağ tık: güncelle ya da sil')));
  });
}

function spacesHead() {
  const head = el('div', 'sp-head');
  head.appendChild(el('span', '', translate('Çalışma alanları')));
  const add = setIcon(el('button', 'sp-add'), 'plus'); // icons.js
  add.title = translate('Çalışma alanı kaydet: oturumları seç (⌘⇧S)');
  add.onclick = () => modalSpace.show();
  head.appendChild(add);
  return head;
}

// A workspace row: click brings it on screen and shows its sessions; the caret only shows or hides them.
function spaceRow(sp, index, members, expanded) {
  const row = el('div', `sp-row${expanded ? '' : ' collapsed'}${spaceIsOnScreen(sp) ? ' on' : ''}`);
  const caret = el('span', 'caret', expanded ? '▾' : '▸');
  caret.title = expanded ? translate('Daralt') : translate('Genişlet');
  caret.onclick = (e) => {
    e.stopPropagation();
    setSpaceExpanded(sp.id, !expanded);
    renderList();
  };
  row.append(caret, el('span', 'sp-name', sp.name), spaceDots(members, row, expanded));
  row.title = spaceTitle(sp, index);
  row.onclick = () => {
    setSpaceExpanded(sp.id, true);
    openSpace(sp.id);
    renderList();
  };
  row.oncontextmenu = (e) => {
    e.preventDefault();
    spaceMenu(sp, row);
  };
  return row;
}

// A dot per member in its state color. A closed workspace glows when something inside is done or waiting.
function spaceDots(members, row, expanded) {
  const dots = el('span', 'sp-dots');
  const states = members.map((x) => (x.live ? x.live.state : 'closed'));
  for (const state of states) dots.appendChild(el('i', `st-${state}`));
  if (expanded) return dots;
  if (states.includes('ask')) row.classList.add('st-ask');
  else if (states.includes('done')) row.classList.add('st-done');
  return dots;
}

function spaceTitle(sp, index) {
  const members = sp.members.map((m) => {
    const closedNote = liveOf(m) ? '' : translate(' (kapalı, açınca devam eder)');
    return `• ${m.name}${closedNote}`;
  });
  const shortcut = index < 9 ? ` (⌘⌥${index + 1})` : '';
  return `${members.join('\n')}\n\n${translate('Tıkla: ekrana getir{shortcut} · Sağ tık: güncelle, yeniden adlandır, sil', { shortcut })}`;
}

function memberRow(session) {
  const row = sessionRow(session, S.displayOrder.length);
  row.classList.add('in-space');
  return row;
}

// A member whose session is closed: shown so the workspace does not look smaller; opening the workspace resumes it.
function closedMemberRow(sp, saved) {
  const row = el('div', 'sp-closed');
  row.append(el('span', 'sp-closed-name', saved.name), el('span', 'muted', translate('kapalı · alanı açınca devam eder')));
  row.onclick = () => openSpace(sp.id);
  return row;
}

function spaceMenu(sp, anchor) {
  closeModelMenu();
  const box = el('div', 'popover');
  const item = (label, sub, fn) => {
    const it = el('div', 'pop-item');
    it.append(el('div', 'pi-name', label), el('div', 'pi-sub', sub));
    it.onclick = () => {
      closeModelMenu();
      fn();
    };
    box.appendChild(it);
  };
  box.appendChild(el('div', 'pop-title', sp.name));
  item(translate('Ekrandakiyle güncelle'), translate('{visibleCount} oturum ve şu anki bölme düzeni kaydedilir', { visibleCount: S.visible.length }), async () => {
    if (!S.visible.length) return toast(translate('Ekranda oturum yok.'));
    const r = await ork.call('saveSpace', sp.name, S.visible, layoutFor());
    if (r && r.error) toast(r.error);
    else toast(translate('“{name}” güncellendi.', { name: sp.name }));
  });
  item(translate('Yeniden adlandır'), translate('Oturumlar aynı kalır'), () => modalSpace.show({ rename: sp }));
  item(translate('Sil'), translate('Sadece kayıt silinir, oturumlar açık kalır'), async () => {
    if (!window.confirm(translate('“{name}” çalışma alanı silinsin mi? Oturumlar kapanmaz.', { name: sp.name }))) return;
    await ork.call('deleteSpace', sp.id);
  });
  document.body.appendChild(box);
  const r = anchor.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(window.innerWidth - 300 - 8, r.left))}px`;
  box.style.top = `${r.bottom + 6}px`;
  modelMenu = box; // shares the outside-click and Esc handling of the model menu
}

let pendingView = null;

// Shows a workspace: its saved split tree with member ids mapped to the live sessions (`map`: saved id -> live
// id). Older saves without a tree get the default arrangement.
function applyView(ids, layout, map = {}) {
  const go = () => {
    const live = (sid) => map[sid] || (ids.includes(sid) ? sid : null);
    let tree = layout && layout.tree ? Layout.valid(layout.tree) : null;
    if (tree) tree = Layout.map(tree, (k) => (isDiff(k) ? (live(diffSession(k)) ? 'diff:' + live(diffSession(k)) : null) : live(k)));
    if (!tree) tree = Layout.build(ids.slice(0, MAX_PANES));
    for (const id of ids) if (!Layout.has(tree, id) && Layout.leaves(tree).length < MAX_PANES) tree = Layout.insert(tree, Layout.leaves(tree).slice(-1)[0], id, 'right');
    setTree(tree);
    renderGrid();
    setFocused(S.visible[0]);
    renderList();
    pushView();
  };
  if (ids.every((id) => S.byId.has(id))) go();
  else pendingView = { ids, go };
}

ork.on('state', () => {
  if (pendingView && pendingView.ids.every((id) => S.byId.has(id))) {
    const p = pendingView;
    pendingView = null;
    p.go();
  }
  // diff panes reload when their session finishes a turn or its changed files move
  for (const key of Layout.leaves(S.tree).filter(isDiff)) {
    const st = diffs.get(key);
    const sig = diffSig(diffSession(key));
    if (st && st.data && !st.loading && !st.sel && st.sig !== undefined && st.sig !== sig) loadDiff(key);
    if (st) st.sig = sig;
  }
});

async function openSpace(id) {
  const r = await ork.call('openSpace', id);
  if (!r || r.error) return toast((r && r.error) || translate('Çalışma alanı açılamadı.'));
  if (!r.ids.length) return toast(translate('Bu çalışma alanındaki oturumların klasörleri bulunamadı.'), 5000);
  applyView(r.ids, r.layout, r.map);
  if (r.missing && r.missing.length) toast(translate('Klasörü bulunamadığı için açılamadı: {names}', { names: r.missing.join(', ') }), 6000);
}

// Save a workspace from any sessions in the sidebar, not only the ones on screen; or rename one.
const modalSpace = {
  open: false,
  rename: null,
  chosen: [], // ids of the sessions to save, in the order they were ticked
  show(opts = {}) {
    this.rename = opts.rename || null;
    if (!this.rename && !S.sessions.length) return toast(translate('Kaydedilecek oturum yok; önce ⌘N ile bir oturum aç.'));
    this.open = true;
    $('#modal-space').hidden = false;
    $('#sp-title').textContent = this.rename ? translate('Çalışma alanını yeniden adlandır') : translate('Çalışma alanı kaydet');
    $('#sp-pick').hidden = !!this.rename;
    if (!this.rename) {
      this.chosen = S.visible.filter((id) => !isTemporary(id)).slice(0, MAX_PANES);
      this.renderPicker();
    }
    const input = $('#sp-name');
    input.value = this.rename ? this.rename.name : '';
    this.hint();
    input.focus();
    input.select();
  },
  // Every session, grouped like the sidebar, each with a tick box.
  renderPicker() {
    const list = $('#sp-list');
    const scroll = list.scrollTop;
    list.textContent = '';
    for (const group of sessionGroups({ hideWorkspaceMembers: false })) {
      if (group.title) list.appendChild(el('div', 'spk-group', group.title));
      for (const s of group.items) list.appendChild(this.pickRow(s));
    }
    list.scrollTop = scroll;
    $('#sp-count').textContent = translate('{chosenCount}/{MAX_PANES} seçildi', { chosenCount: this.chosen.length, MAX_PANES });
    $('#sp-save').disabled = !this.chosen.length;
  },
  pickRow(s) {
    const picked = this.chosen.includes(s.id);
    const full = !picked && this.chosen.length >= MAX_PANES;
    const row = el('label', `spk-row${full ? ' full' : ''}`);
    const box = el('input');
    box.type = 'checkbox';
    box.checked = picked;
    box.disabled = full;
    box.onchange = () => this.toggle(s.id);
    row.append(box, el('span', 'spk-name', s.name), el('span', 'spk-info', pickInfo(s)));
    if (full) row.title = translate('Bir çalışma alanında en fazla {MAX_PANES} oturum olur.', { MAX_PANES });
    return row;
  },
  toggle(id) {
    if (this.chosen.includes(id)) {
      this.chosen = this.chosen.filter((x) => x !== id);
    } else if (this.chosen.length < MAX_PANES) {
      this.chosen.push(id);
    }
    this.renderPicker();
  },
  pick(ids) {
    this.chosen = ids.slice(0, MAX_PANES);
    this.renderPicker();
  },
  hint() {
    const v = $('#sp-name').value.trim().toLocaleLowerCase('tr');
    const same = !this.rename && (S.spaces || []).find((x) => x.name.toLocaleLowerCase('tr') === v);
    $('#sp-note').textContent = same ? translate('“{name}” zaten var: üzerine yazılacak.', { name: same.name }) : this.rename ? '' : translate('Bölme düzeni de kaydedilir. Başka bir alandaki (🗂) oturumu seçersen buraya taşınır.');
  },
  hide() {
    this.open = false;
    $('#modal-space').hidden = true;
    const t = S.focused && terms.get(S.focused);
    if (t) t.term.focus();
  },
  async save() {
    const name = $('#sp-name').value.trim();
    if (!name) return;
    let r;
    if (this.rename) r = await ork.call('renameSpace', this.rename.id, name);
    else r = await this.saveChosen(name);
    if (r && r.error) return toast(r.error);
    this.hide();
    toast(this.rename ? translate('Yeniden adlandırıldı.') : translate('“{name}” kaydedildi. Sol üstten ya da Çalışma alanları menüsünden aç.', { name }), 4500);
  },
  // Chosen sessions already on screen keep their arrangement (and their diff panes); the rest join them.
  saveChosen(name) {
    const ids = this.chosen.filter((id) => S.byId.has(id));
    if (!ids.length) return { error: translate('En az bir oturum seç.') };
    const keepDiff = (key) => isDiff(key) && ids.includes(diffSession(key));
    const tree = Layout.select(S.tree, ids, keepDiff);
    const members = Layout.leaves(tree).filter((key) => !isDiff(key));
    return ork.call('saveSpace', name, members, { tree });
  },
};

// One line under a session's name in the picker: its folder, whether it is on screen, its state.
function pickInfo(s) {
  const parts = [`📁 ${dirLabel(s)}`];
  if (S.visible.includes(s.id)) parts.push(translate('ekranda'));
  const space = workspaceOf(s.id);
  if (space) parts.push(`🗂 ${space.name}`);
  const state = chipText(s);
  if (state) parts.push(state);
  return parts.join(' · ');
}

$('#sp-screen').onclick = () => modalSpace.pick(S.visible);
$('#sp-none').onclick = () => modalSpace.pick([]);
$('#sp-save').onclick = () => modalSpace.save();
$('#sp-cancel').onclick = () => modalSpace.hide();
$('#sp-name').addEventListener('input', () => modalSpace.hint());
$('#sp-name').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    modalSpace.save();
  }
});
$('#modal-space').addEventListener('mousedown', (e) => {
  if (e.target.id === 'modal-space') modalSpace.hide();
});

// ------------------------------------------------------------------ wiring

document.addEventListener(
  'keydown',
  (e) => {
    if (e.key !== 'Escape' || modelMenu) return;
    if (modalSpace.open) {
      e.preventDefault();
      modalSpace.hide();
      return;
    }
  },
  true,
);

Object.assign(commands, {
  diff: () => (S.focused && Layout.has(S.tree, 'diff:' + S.focused) ? closeDiff(S.focused) : openDiff(S.focused)),
  saveSpace: () => modalSpace.show(),
  openSpace: (id) => openSpace(id),
});

// In the session's right-click menu: back to the main list, still running.
function removeFromSpaceItem(id, space) {
  const item = el('div', 'pop-item');
  item.append(el('div', 'pi-name', translate('Çalışma alanından çıkar')), el('div', 'pi-sub', translate('“{space}” içinden; oturum açık kalır, listeye döner', { space: space.name })));
  item.onclick = () => {
    closeModelMenu();
    ork.call('removeFromSpace', id);
  };
  return item;
}

// Rename a session: a small box under the row or pane title. Enter saves, Esc cancels, empty = folder name.
function renameSessionMenu(id, anchor) {
  const s = S.byId.get(id);
  if (!s) return;
  closeModelMenu();
  const box = el('div', 'popover');
  box.appendChild(el('div', 'pop-title', translate('Oturumu yeniden adlandır')));
  const input = el('input', 'input');
  input.value = s.name;
  input.spellcheck = false;
  input.placeholder = translate('Boş bırakırsan klasör adı kullanılır');
  box.appendChild(input);
  box.appendChild(el('div', 'pop-note', translate('Enter kaydet · Esc vazgeç')));
  const space = workspaceOf(id);
  if (space) box.appendChild(removeFromSpaceItem(id, space));
  for (const item of sessionCategoryItems(s)) box.appendChild(item); // categories.js
  const save = async () => {
    const name = input.value;
    closeModelMenu();
    if (name.trim() === s.name) return;
    const r = await ork.call('renameSession', id, name);
    if (r) toast(translate('✎ Adı “{r}” oldu.', { r }), 2500);
  };
  input.onkeydown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      save();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeModelMenu();
    }
  };
  document.body.appendChild(box);
  const r = anchor.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(window.innerWidth - 300 - 8, r.left))}px`;
  box.style.top = `${Math.min(window.innerHeight - 140, r.bottom + 6)}px`;
  modelMenu = box;
  input.focus();
  input.select();
}
