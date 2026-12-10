'use strict';
/* global Terminal, FitAddon, WebglAddon, Unicode11Addon, WebLinksAddon, ork */

const MAX_PANES = 6;
const $ = (s) => document.querySelector(s);
const el = (tag, cls, text) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
};

// ------------------------------------------------------------------ state

const S = {
  sessions: [], // snapshot from main, in list order
  byId: new Map(),
  limits: null,
  visible: [], // ids on screen, max 4
  focused: null,
  selected: new Set(), // for broadcast
  tree: null, // pane layout: split tree (layout.js)
  focusedKey: null, // the active pane: a session id or 'diff:<session id>'
  fontSize: Number(localStorage.getItem('fontSize')) || 13,
};

const terms = new Map(); // id -> { term, fit, host, webgl, cols, rows }
const panes = new Map(); // id -> pane element

// ------------------------------------------------------------------ terminals

function getTerm(id) {
  let t = terms.get(id);
  if (t) return t;
  const host = el('div', 'term-host');
  $('#park').appendChild(host);
  const term = new Terminal({
    // font, line height, cursor and colours come from the theme (themes.js); box drawing still joins at any
    // line height, as xterm draws it to the full cell
    ...terminalOptions(themeById(appliedThemeId)),
    fontSize: fontFor(id),
    allowProposedApi: true,
    scrollback: 8000,
    macOptionIsMeta: false, // Turkish keyboard: Option types @ # $ { [ ...
    macOptionClickForcesSelection: true,
  });
  const fit = new FitAddon.FitAddon();
  term.loadAddon(fit);
  const uni = new Unicode11Addon.Unicode11Addon();
  term.loadAddon(uni);
  term.unicode.activeVersion = '11';
  term.loadAddon(new WebLinksAddon.WebLinksAddon((_e, uri) => window.open(uri)));
  term.open(host);
  t = { term, fit, host, webgl: null, cols: 0, rows: 0 };
  try {
    const gl = new WebglAddon.WebglAddon();
    gl.onContextLoss(() => {
      gl.dispose();
      t.webgl = null;
    });
    term.loadAddon(gl);
    t.webgl = gl;
  } catch {}

  term.onData((d) => ork.write(id, d));
  // Keyboard only (not mouse reports): typing into a waiting session counts as looking at it.
  term.onKey(({ domEvent }) => {
    const s = S.byId.get(id);
    // Esc on a prompt cancels it and Claude stops without a Stop hook: the session is idle, not working.
    if (s && s.state === 'ask' && domEvent && domEvent.key === 'Escape') ork.ui(id, 'deny');
    // Esc while Claude works usually stops the turn, again with no Stop hook: main checks the record.
    else if (s && s.state === 'running' && domEvent && domEvent.key === 'Escape') ork.ui(id, 'escape');
    else if (s && (s.state === 'done' || s.state === 'ask')) ork.ui(id, 'input');
  });
  term.attachCustomKeyEventHandler((e) => {
    if (e.type === 'keydown' && e.key === 'Enter' && e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
      ork.write(id, '\x1b\r'); // newline in Claude Code's prompt
      return false;
    }
    if (Keys.appShortcut(e, ork.platform)) return false; // ⌘ shortcuts (Ctrl+Shift on Windows) belong to the app menu
    if (e.type === 'keydown' && Keys.windowsPaste(e, ork.platform)) {
      e.preventDefault(); // no browser paste as well, which would put the text in twice
      commands.paste(); // text as text, a screenshot as its saved path (shared/keys.js)
      return false;
    }
    return true;
  });
  term.textarea && term.textarea.addEventListener('focus', () => setFocused(id, { fromTerm: true }));
  terms.set(id, t);
  return t;
}

function fitTerm(id) {
  const t = terms.get(id);
  if (!t || !t.host.isConnected || t.host.parentElement === $('#park')) return;
  const r = t.host.getBoundingClientRect();
  if (r.width < 20 || r.height < 20) return;
  try {
    t.fit.fit();
  } catch {
    return;
  }
  const { cols, rows } = t.term;
  if (cols !== t.cols || rows !== t.rows) {
    t.cols = cols;
    t.rows = rows;
    ork.resize(id, cols, rows);
  }
}

function disposeTerm(id) {
  const t = terms.get(id);
  if (!t) return;
  try {
    t.term.dispose();
  } catch {}
  t.host.remove();
  terms.delete(id);
}

const ro = new ResizeObserver((entries) => {
  for (const en of entries) {
    const id = en.target.dataset.id;
    if (id) requestAnimationFrame(() => fitTerm(id));
  }
});

// ------------------------------------------------------------------ helpers

function ago(ms) {
  const s = Math.max(0, Math.round((Date.now() - ms) / 1000));
  if (s < 60) return translate('az önce');
  const m = Math.floor(s / 60);
  if (m < 60) return translate('{minutes} dk', { minutes: m });
  const h = Math.floor(m / 60);
  if (h < 24) return translate('{hours} sa {minutes} dk', { hours: h, minutes: m % 60 });
  return translate('{days} gün', { days: Math.floor(h / 24) });
}

function color(p) {
  return p >= 80 ? 'r' : p >= 50 ? 'y' : 'g';
}

function dirLabel(s) {
  const root = s.liveCwd || s.cwd;
  const cur = (s.status && s.status.dir) || root;
  if (cur === root) return cur.split('/').pop() || cur;
  if (cur.startsWith(root + '/')) return cur.slice(root.length + 1);
  return cur.replace(/^\/Users\/[^/]+/, '~');
}

// Background work Claude left running when its turn ended, e.g. "1 komut, 1 ajan".
function bgText(s) {
  if (!s.bg || !s.bg.length) return '';
  const n = {};
  for (const t of s.bg) {
    const k = t.type === 'shell' ? translate('komut') : t.type === 'agent' ? translate('ajan') : translate('iş');
    n[k] = (n[k] || 0) + 1;
  }
  return Object.entries(n).map(([k, c]) => `${c} ${k}`).join(', ');
}

function bgTitle(s) {
  if (!s.bg || !s.bg.length) return '';
  return translate('Claude arka planda çalışan işin bitmesini bekliyor; bitince kendiliğinden devam eder:\n') +
    s.bg.map((t) => `• ${t.description || t.type}`).join('\n');
}

function stateText(s) {
  switch (s.state) {
    case 'running':
      if (s.bg && s.bg.length) return translate('◌ arka planda {work} sürüyor · {since}', { work: bgText(s), since: ago(s.since) });
      return translate('● {since}\'dır çalışıyor', { since: ago(s.since) });
    case 'done': {
      const a = ago(s.since);
      return a === translate('az önce') ? translate('✔ az önce bitti') : translate('✔ {since} önce bitti', { since: a });
    }
    case 'ask':
      if (s.askKind === 'question') return translate('? soru soruyor');
      if (s.pending) return translate('? izin istiyor · {tool}', { tool: s.pending.tool });
      return `? ${askText(s.askMsg)}`;
    case 'exited': return translate('kapandı');
    default: return translate('boşta');
  }
}

// Claude Code's notification text, shortened and in Turkish where the pattern is known.
function askText(msg) {
  if (!msg) return 'girdi bekliyor';
  const m = msg.match(/permission to use (.+)$/i);
  if (m) return translate('izin: {tool}', { tool: m[1] });
  if (/needs your permission/i.test(msg)) return translate('izin bekliyor');
  if (/question|input/i.test(msg)) return 'soru soruyor';
  return msg;
}

function chipText(s) {
  if (s.state === 'running' && s.bg && s.bg.length) return `arka planda: ${bgText(s)}`;
  return { done: translate('bitti'), ask: translate('izin bekliyor'), running: translate('çalışıyor'), exited: translate('kapandı') }[s.state] || '';
}

function toast(msg, ms = 3500) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => (t.hidden = true), ms);
}

// ------------------------------------------------------------------ list (sidebar)

let dragId = null;

// Sessions grouped by their project's category, categories first in their order, then the sessions with none
// in one group without a title (key null). Temporary sessions are left out: they live only in their pane.
// Sessions in a workspace are listed under it (extras.js), so the main list leaves them out unless asked, as
// the workspace picker does.
function sessionGroups({ hideWorkspaceMembers = true } = {}) {
  const cats = S.categories || [];
  const inWorkspace = hideWorkspaceMembers && typeof workspaceSessionIds === 'function' ? workspaceSessionIds() : new Set();
  const listed = S.sessions.filter((s) => !s.temporary && !inWorkspace.has(s.id));
  const groups = [];
  for (const k of cats) {
    const items = listed.filter((s) => s.category === k.id);
    if (items.length) groups.push({ key: k.id, title: k.name, items });
  }
  const rest = listed.filter((s) => !s.category || !cats.some((k) => k.id === s.category));
  if (rest.length) groups.push({ key: null, title: null, items: rest });
  return groups;
}

// A line of words under the name, only where the rail, the clock and the branch line's spinner do not say
// enough: waiting on background work, a question or permission prompt, a closed session. Null otherwise.
function statusLine(s) {
  if (s.state === 'idle' || s.state === 'done') return null;
  const backgroundWork = s.bg && s.bg.length;
  if (s.state === 'running' && !backgroundWork) return null;
  return el('div', 'l3', stateText(s));
}

// "2:14" for two minutes fourteen seconds, "1:02:14" past an hour.
function runClock(since) {
  const totalSeconds = Math.max(0, Math.floor((Date.now() - since) / 1000));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  if (hours) return `${hours}:${String(minutes).padStart(2, '0')}:${seconds}`;
  return `${minutes}:${seconds}`;
}

// "şimdi", "5 dk", "3 sa", "2 g": how long a session has been in its state, short enough for the row's corner.
function shortAgo(ms) {
  const minutes = Math.floor(Math.max(0, Date.now() - ms) / 60000);
  if (minutes < 1) return translate('şimdi');
  if (minutes < 60) return translate('{minutes} dk', { minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return translate('{hours} sa', { hours });
  return translate('{days} g', { days: Math.floor(hours / 24) });
}

// The corner of a row's first line: a clock that goes on every second while Claude works (tickRunningClocks),
// else how long the session has been in its state.
function rowTime(s) {
  if (s.state !== 'running') return el('span', 'ago', shortAgo(s.since));
  const clock = el('span', 'run-clock', runClock(s.since));
  clock.dataset.since = String(s.since);
  return clock;
}

// The row's left edge: a thin rail in the state's color, and the ⌘1-9 number beside the name, so the row
// says its state and its shortcut without a badge of its own.
function rowEdge(row, num) {
  row.appendChild(el('span', 'dot'));
  if (num <= 9) row.appendChild(el('span', 'num', String(num)));
}

// The row's last line: a thin bar of how full the context is, its percentage, the model's family and what the
// conversation has cost. Together with the cache mark they tell whether to go on in this chat or start clean.
// Null until Claude Code reports the context.
function contextLine(s) {
  const status = s.status || {};
  if (typeof status.ctx !== 'number') return null;
  const line = el('div', 'row-context');
  line.appendChild(contextMeter(s.id, status.ctx));
  const model = String(status.model || '').replace(/^Claude\s+/i, ''); // "Opus 5.5"
  if (model) {
    const family = el('span', 'ctx-model', model.split(' ')[0]); // "Opus": the full name is in the tooltip
    const effort = status.effort || s.effort;
    family.title = effort ? `${model} · effort: ${effort}` : model;
    line.appendChild(family);
  }
  if (typeof status.cost === 'number' && status.cost > 0) {
    const digits = status.cost >= 10 ? 0 : 2; // "$12", "$0.42": cents only while they matter
    line.appendChild(el('span', 'ctx-cost', `$${status.cost.toFixed(digits)}`));
  }
  return line;
}

// A thin bar and the percentage. From the warning threshold the compact button uses (ctxWarn, flow.js) it is
// orange and a click compacts, in place of the row's separate "context" line (rowFlow leaves that line out
// while the context line is shown).
function contextMeter(id, ctx) {
  const warn = ctxWarn();
  const hot = warn && ctx >= warn;
  const meter = el('span', `stat-ctx${hot ? ' hot' : ''}`);
  const track = el('span', 'ctx-track');
  const fill = el('span', 'ctx-fill');
  fill.style.width = `${Math.min(100, ctx)}%`;
  track.appendChild(fill);
  meter.insertAdjacentHTML('beforeend', iconMarkup('context')); // marks the bar as the context, not a progress bar
  meter.append(track, el('span', 'ctx-pct', `${ctx}%`));
  meter.title = translate('Context: %{ctx} dolu', { ctx });
  if (!hot) return meter;
  meter.title += '\n' + translate('Sıkıştırmak için tıkla (/compact)');
  meter.onclick = (e) => {
    e.stopPropagation();
    compactSession(id);
  };
  return meter;
}

// A flame while the prompt cache is warm, a snowflake once it is not (advice.js reads the cache), the minutes
// left in the tooltip; null when Claude Code has not reported a cache.
function cacheMark(status) {
  if (!status.cache || !status.cache.seen) return null;
  const advice = Advice.advise(typeof status.ctx === 'number' ? status.ctx : 0, status.cache);
  if (advice.cold) {
    const cold = setIcon(el('span', 'mark cache cold'), 'snow'); // icons.js
    cold.title = translate('Cache soğuk: bir sonraki mesaj bütün context\'i tam fiyattan yeniden yazar.');
    return cold;
  }
  if (advice.cacheLeftMin == null) return null;
  const warm = setIcon(el('span', 'mark cache'), 'flame');
  warm.title = translate('Cache sıcak: {minutes} dk içinde yazarsan ucuza gider.', { minutes: advice.cacheLeftMin });
  return warm;
}

// The row's second line: the branch the session works on (the folder outside git), with a spinner in place of
// its icon while Claude works, and the marks on the right. The last message is in its tooltip.
function branchLine(s) {
  const line = el('div', 'row-branch');
  const branch = s.git && s.git.branch;
  const isMain = branch === 'main' || branch === 'master';
  const name = el('span', `branch-name${isMain ? ' main' : ''}`);
  if (s.state === 'running') name.appendChild(el('span', 'spinner'));
  else name.insertAdjacentHTML('beforeend', iconMarkup(branch ? 'branch' : 'folder')); // static markup from icons.js
  name.appendChild(el('span', 'branch-text', branch || dirLabel(s)));
  line.append(name, rowMarks(s));
  line.title = s.lastMsg ? `${branch || dirLabel(s)}\n\n${s.lastMsg}` : branch || dirLabel(s);
  return line;
}

// Small icon marks at the end of the branch line: the changed files (a click opens the diff), Remote Control,
// the prompt cache of an idle or finished session, and worktree marks.
function rowMarks(s) {
  const marks = el('span', 'row-marks');
  const changedCount = s.git && s.git.changed;
  if (changedCount) {
    const changed = setIcon(el('span', 'mark changed'), 'pencil', changedCount);
    changed.title = translate('Değişiklikleri göster (⌘⇧D)');
    changed.onclick = (e) => {
      e.stopPropagation();
      openDiff(s.id);
    };
    marks.appendChild(changed);
  }
  const remote = remoteMark(s);
  if (remote) marks.appendChild(remote);
  const resting = s.state === 'idle' || s.state === 'done';
  const cache = resting ? cacheMark(s.status || {}) : null;
  if (cache) marks.appendChild(cache);
  const worktree = typeof worktreeRowMark === 'function' ? worktreeRowMark(s).trim() : ''; // ⎇ ↑n ⚠ (worktrees.js)
  if (worktree) marks.appendChild(el('span', 'mark', worktree));
  return marks;
}

// Remote Control in the row: a green antenna while it is on, dashed yellow while a switch waits for the turn to
// end (as the pane's antenna shows it). Null when it is off and nothing waits.
function remoteMark(s) {
  const waiting = remoteAfterTurn.has(s.id);
  if (!s.remote && !waiting) return null;
  const mark = setIcon(el('span', 'mark remote'), 'remote'); // the antenna alone: the tooltip says the rest
  if (waiting) {
    mark.classList.add('waiting');
    mark.title = remoteWaitingChange(remoteAfterTurn.get(s.id));
  } else {
    mark.title = translate('Remote Control açık');
  }
  mark.setAttribute('aria-label', mark.title);
  return mark;
}

// Only the clocks' text changes each second; the list itself is not redrawn.
function tickRunningClocks() {
  document.querySelectorAll('.run-clock').forEach((clock) => (clock.textContent = runClock(Number(clock.dataset.since))));
}

function sessionRow(s, num) {
  const row = el('div', `row st-${s.state}`);
  if (S.visible.includes(s.id)) row.classList.add('onscreen');
  if (S.focused === s.id) row.classList.add('focused');
  if (S.selected.has(s.id)) row.classList.add('selected');
  row.draggable = true;
  row.dataset.id = s.id;
  rowEdge(row, num);
  const top = el('div', 'top');
  const nameLine = el('div', 'name', s.name);
  nameLine.title = s.name;
  if (s.unpluggedDisk) nameLine.appendChild(diskMark(s.unpluggedDisk));
  top.append(nameLine, rowTime(s));
  row.appendChild(top);
  const line = statusLine(s);
  if (line && s.bg && s.bg.length) line.title = bgTitle(s);
  if (line) row.appendChild(line);
  if (typeof rowExtras === 'function') rowExtras(row, s); // a waiting prompt and its buttons (extras.js)
  // A waiting prompt takes the place of the branch and context lines: it is what to look at then.
  if (s.state !== 'ask') {
    row.appendChild(branchLine(s));
    const context = contextLine(s);
    if (context) row.appendChild(context);
  }
  if (typeof rowFlow === 'function') rowFlow(row, s); // queue and limit lines (flow.js)
  if (s.state === 'exited') {
    const b = el('button', 'restart', translate('↻ yeniden başlat'));
    b.onclick = (e) => {
      e.stopPropagation();
      restartSession(s.id);
      show(s.id);
    };
    row.appendChild(b);
  }
  const x = el('button', 'x', '×');
  x.title = translate('Oturumu kapat');
  x.onclick = (e) => {
    e.stopPropagation();
    closeSession(s.id);
  };
  row.appendChild(x);

  row.oncontextmenu = (e) => {
    e.preventDefault();
    renameSessionMenu(s.id, row);
  };
  row.onclick = (e) => {
    if (Keys.commandClick(e, ork.platform)) {
      if (S.selected.has(s.id)) S.selected.delete(s.id);
      else S.selected.add(s.id);
      renderList();
      return;
    }
    show(s.id);
  };
  row.ondragstart = (e) => {
    dragId = s.id;
    e.dataTransfer.setData('text/plain', s.id);
    e.dataTransfer.effectAllowed = 'move';
  };
  row.ondragend = () => {
    dragId = null;
    document.querySelectorAll('.drop-before,.drop-target').forEach((n) => n.classList.remove('drop-before', 'drop-target'));
    renderList();
  };
  row.ondragover = (e) => {
    if (!dragId || dragId === s.id) return;
    e.preventDefault();
    row.classList.add('drop-before');
  };
  row.ondragleave = () => row.classList.remove('drop-before');
  row.ondrop = (e) => {
    e.preventDefault();
    row.classList.remove('drop-before');
    if (!dragId || dragId === s.id) return;
    // reorder in the global list: put the dragged session right before this one
    const from = S.sessions.findIndex((x) => x.id === dragId);
    let to = S.sessions.findIndex((x) => x.id === s.id);
    if (from < to) to -= 1;
    ork.call('move', dragId, to);
  };
  return row;
}

function renderList() {
  // A re-draw in the middle of a drag would take away the dragged row or category header and the drop marks;
  // the drag's end draws the list instead (dragend below and in categories.js).
  if (dragId || draggedCategoryId) return;
  const list = $('#list');
  const scroll = list.scrollTop;
  list.textContent = '';
  const groups = sessionGroups();
  S.displayOrder = [];
  if (typeof appendSpaces === 'function') appendSpaces(list);
  for (const g of groups) {
    if (g.key) {
      list.appendChild(categoryCard(g, S.displayOrder)); // categories.js
      continue;
    }
    for (const s of g.items) {
      S.displayOrder.push(s.id);
      list.appendChild(sessionRow(s, S.displayOrder.length));
    }
  }
  list.scrollTop = scroll;
}

// ------------------------------------------------------------------ panes (stage)

function paneFor(id) {
  let p = panes.get(id);
  if (p) return p;
  p = el('div', 'pane');
  p.dataset.id = id;
  const head = el('div', 'pane-head');
  const body = el('div', 'pane-body');
  body.dataset.id = id;
  p.append(head, body);
  wirePane(p, id);
  panes.set(id, p);
  return p;
}

// ---- dropping files (screenshots, images, any file) onto a terminal ------------------------------------

function isFileDrag(e) {
  const t = e.dataTransfer && e.dataTransfer.types;
  return !!t && [...t].some((x) => x === 'Files' || x === 'text/uri-list');
}

// Types the dropped files' paths into the session, like Terminal.app. Files without a lasting path on disk
// (a screenshot thumbnail can hand over a temporary file or none) are copied into the app's folder first.
async function dropFiles(id, dt) {
  const paths = [];
  const files = [...(dt.files || [])];
  for (const f of files) {
    let p = ork.pathForFile(f);
    const temporary = !p || /^\/(private\/)?var\/folders\//.test(p) || !(await ork.call('fileExists', p));
    if (temporary) {
      try {
        p = await ork.call('saveDrop', f.name || (DropPaths.isImageName(f.name) ? 'görsel.png' : 'dosya'), new Uint8Array(await f.arrayBuffer()));
      } catch {
        p = null;
      }
    }
    if (p) paths.push(p);
  }
  if (!files.length) paths.push(...DropPaths.pathsFromUriList(dt.getData('text/uri-list')));
  const text = DropPaths.dropText(paths);
  if (!text) return toast(translate('Bırakılan dosyanın yolu alınamadı.'));
  const t = getTerm(id);
  setFocused(id);
  t.term.paste(text);
  const imgs = paths.filter((p) => DropPaths.isImageName(p)).length;
  toast(imgs ? translate('🖼 {imgs} görsel eklendi', { imgs }) : translate('📄 {pathsCount} dosya yolu eklendi', { pathsCount: paths.length }), 2500);
}

// Dropping a file anywhere else must not make the window open it.
// Back from System Settings: Settings → Permissions shows what was just turned on (settings.js).
window.addEventListener('focus', () => refreshPermissionsOnFocus());

window.addEventListener('dragover', (e) => {
  if (isFileDrag(e)) e.preventDefault();
});
window.addEventListener('drop', (e) => {
  if (isFileDrag(e)) e.preventDefault();
});

function renderHead(id) {
  const s = S.byId.get(id);
  const p = panes.get(id);
  if (!s || !p) return;
  p.className = `pane st-${s.state}${S.focusedKey === id ? ' focused' : ''}`;
  const head = p.querySelector('.pane-head');
  head.textContent = '';
  const pn = el('span', 'pname', s.name);
  pn.title = translate('Çift tık: yeniden adlandır');
  pn.ondblclick = (e) => {
    e.stopPropagation();
    renameSessionMenu(id, pn);
  };
  head.appendChild(pn);
  if (s.temporary) {
    const mark = setIcon(el('span', 'temp-mark'), 'incognito', translate('Geçici')); // icons.js
    mark.title = translate('Listede yok, kaydedilmez; bölmeyi kapatınca oturum biter.');
    head.appendChild(mark);
  }
  if (s.git) {
    const b = setIcon(el('span', 'branch-label'), 'branch', s.git.branch);
    b.title = s.git.branch; // the label may be cut short with "…"
    head.appendChild(b);
    if (s.git.changed) {
      const d = setIcon(el('button', 'dchip'), 'pencil', s.git.changed);
      d.title = translate('Değişiklikleri göster (⌘⇧D)');
      d.onclick = (e) => {
        e.stopPropagation();
        openDiff(id);
      };
      head.appendChild(d);
    }
  }
  const dl = dirLabel(s);
  if (dl !== s.name.split(' ⎇ ')[0] || s.worktree) {
    const dir = setIcon(el('span', 'dir'), 'folder', dl);
    dir.title = dl; // the label may be cut short with "…"
    head.appendChild(dir);
  }
  const st = s.status || {};
  if (st.model || s.model) {
    const mb = el('button', `mchip${s.model || s.effort ? ' custom' : ''}`, `${st.model || modelLabel(s.model)}${st.effort || s.effort ? ' · ' + (st.effort || s.effort) : ''}`);
    mb.insertAdjacentHTML('beforeend', iconMarkup('chevronDown')); // static markup from icons.js, no data in it
    mb.title = translate('Bu sohbetin modeli ve effort seviyesi');
    mb.onclick = (e) => {
      e.stopPropagation();
      openModelMenu(id, mb);
    };
    head.appendChild(mb);
  }
  const chip = chipText(s);
  if (chip) {
    const c = el('span', 'chip', chip);
    if (s.bg && s.bg.length) c.title = bgTitle(s);
    head.appendChild(c);
  }
  head.appendChild(el('span', 'spacer'));
  // after the spacer, so a long branch or folder name on the left can never push ⎇ out of sight
  if (typeof worktreeHead === 'function') worktreeHead(head, s); // ⎇ and ⚠ (worktrees.js)
  if (typeof headExtras === 'function') headExtras(head, s); // compact button, queue (flow.js)
  if (typeof paneQueue === 'function') paneQueue(p, s); // pending jobs under the header (flow.js)
  if (s.alive) {
    // An antenna only; the state is in its look: grey = off, coloured with a green dot = on, blinking = switching.
    const waiting = remoteAfterTurn.has(id);
    const rc = setIcon(el('button', `rc${s.remote ? ' on' : ''}${s.rcBusy ? ' busy' : ''}${waiting ? ' waiting' : ''}`), 'remote');
    rc.setAttribute('aria-label', s.remote ? translate('Remote Control açık') : translate('Remote Control kapalı'));
    rc.title = s.remote
      ? translate('Remote Control açık: claude.ai/code/{remote}\nKapatmak için tıkla. ⌥-tık: tarayıcıda aç.', { remote: s.remote })
      : s.rcBusy
        ? translate('Remote Control değiştiriliyor…')
        : translate('Remote Control kapalı. Açmak için tıkla (bu projede hatırlanır).');
    if (waiting) rc.title = remoteWaitingTitle(remoteAfterTurn.get(id));
    rc.onclick = (e) => {
      e.stopPropagation();
      if (e.altKey && s.remote) return window.open(`https://claude.ai/code/${s.remote}`);
      toggleRemote(id);
    };
    head.appendChild(rc);
  }
  const hide = setIcon(el('button', 'hbtn'), 'minus');
  hide.title = translate('Ekrandan kaldır (⌘W)');
  hide.onclick = (e) => {
    e.stopPropagation();
    hidePane(id);
  };
  head.appendChild(hide);
  // info on the left may shrink and clip; the buttons on the right always stay visible
  const left = el('div', 'hleft');
  const right = el('div', 'hright');
  let side = left;
  for (const n of [...head.childNodes]) {
    if (n.classList && n.classList.contains('spacer')) {
      side = right;
      n.remove();
      continue;
    }
    side.appendChild(n);
  }
  const stateChip = left.querySelector('.chip');
  if (stateChip) right.prepend(stateChip); // the state label must never be clipped
  head.append(left, right);

  const body = p.querySelector('.pane-body');
  let ex = body.querySelector('.pane-exited');
  if (s.state === 'exited') {
    if (!ex) {
      ex = el('div', 'pane-exited');
      ex.appendChild(el('span', 'muted', translate('Claude oturumu kapandı.')));
      const b = el('button', 'btn primary', translate('↻ Yeniden başlat'));
      b.onclick = () => restartSession(id);
      ex.appendChild(b);
      body.appendChild(ex);
    }
  } else if (ex) ex.remove();
  syncPaneQuestion(body, s); // flow.js
}

// Text typed in Claude Code's prompt box but not sent yet. Read from the screen: the line that starts with ❯
// right under the prompt's top border. The grey placeholder ("Try ...") counts as empty.
function promptDraft(id) {
  const t = terms.get(id);
  if (!t) return '';
  const b = t.term.buffer.active;
  const rows = [];
  const cell = b.getNullCell();
  for (let y = b.viewportY; y < b.viewportY + t.term.rows; y++) {
    const l = b.getLine(y);
    if (!l) {
      rows.push({ text: '', typed: '' });
      continue;
    }
    // Dim cells are Claude Code's grey hints (a suggested next prompt), not typed text.
    let typed = '';
    for (let x = 0; x < l.length; x++) {
      l.getCell(x, cell);
      if (cell.getWidth() && !cell.isDim()) typed += cell.getChars() || ' ';
    }
    rows.push({ text: l.translateToString(true), typed });
  }
  return PromptBox.draft(rows);
}

// 📡 pressed while Claude works: its /remote-control command cannot be typed then, so the switch waits like a
// queued job and the queue loop (flow.js remoteDue) runs it when the turn is over. Session id -> wanted state.
const remoteAfterTurn = new Map();

async function toggleRemote(id) {
  const s = S.byId.get(id);
  if (!s || s.rcBusy) return;
  if (remoteAfterTurn.has(id)) return cancelRemoteAfterTurn(s);
  const on = !s.remote;
  if (s.state === 'running' || s.state === 'ask') return waitRemoteAfterTurn(s, on);
  if (promptDraft(id)) {
    toast(translate('Yazı kutusunda gönderilmemiş bir metin var. Önce gönder ya da sil, sonra tekrar dene.'), 5000);
    return;
  }
  await switchRemote(s, on);
}

function waitRemoteAfterTurn(s, on) {
  remoteAfterTurn.set(s.id, on);
  renderHead(s.id);
  renderList();
  if (on) toast(translate('📡 {name}: görev bitince Remote Control açılacak.', { name: s.name }), 4000);
  else toast(translate('📡 {name}: görev bitince Remote Control kapanacak.', { name: s.name }), 4000);
}

function cancelRemoteAfterTurn(s) {
  remoteAfterTurn.delete(s.id);
  renderHead(s.id);
  renderList();
  toast(translate('📡 {name}: bekleyen Remote Control değişikliğinden vazgeçildi.', { name: s.name }), 3000);
}

function remoteWaitingChange(on) {
  return on ? translate('Görev bitince Remote Control açılacak.') : translate('Görev bitince Remote Control kapanacak.');
}

function remoteWaitingTitle(on) {
  return `${remoteWaitingChange(on)}\n${translate('Vazgeçmek için tıkla.')}`;
}

// Asked by the queue loop each round. Runs a waiting switch once the turn is over and the input box is empty;
// returns true when it started one, so the queue sends its next job only after it.
function remoteDue(s) {
  if (!remoteAfterTurn.has(s.id)) return false;
  if (!s.alive) {
    remoteAfterTurn.delete(s.id);
    return false;
  }
  if (s.state !== 'done' && s.state !== 'idle') return false;
  if (s.rcBusy || promptDraft(s.id)) return false;
  const on = remoteAfterTurn.get(s.id);
  remoteAfterTurn.delete(s.id);
  switchRemote(s, on);
  return true;
}

async function switchRemote(s, on) {
  const r = await ork.call('toggleRemote', s.id, on);
  if (!r.ok) toast(r.reason || translate('Remote Control değiştirilemedi.'), 5000);
  else toast(on ? translate('● {name}: Remote Control açık. Bu projede yeni oturumlar da açık başlayacak.', { name: s.name }) : translate('○ {name}: Remote Control kapalı.', { name: s.name }));
}

// ---- 📡 next to the sidebar button: Remote Control on or off in every open session at once

// Any open session without it: switch it on everywhere. All have it: switch it off everywhere.
async function toggleRemoteEverywhere() {
  const open = S.sessions.filter((s) => s.alive);
  if (!open.length) return toast(translate('Açık oturum yok.'));
  const on = open.some((s) => !s.remote);
  const counts = { switched: 0, waiting: 0, skipped: 0, failed: 0 };
  const switches = [];
  for (const s of open) {
    remoteAfterTurn.delete(s.id); // a waiting change of its own gives way to this one
    renderHead(s.id);
    if (!!s.remote === on || s.rcBusy) continue;
    if (s.state === 'running' || s.state === 'ask') {
      remoteAfterTurn.set(s.id, on); // switched once its turn is over, as the pane's own 📡 does
      renderHead(s.id);
      counts.waiting++;
    } else if (promptDraft(s.id)) {
      counts.skipped++;
    } else {
      switches.push(ork.call('toggleRemote', s.id, on));
    }
  }
  for (const result of await Promise.all(switches)) {
    if (result.ok) counts.switched++;
    else counts.failed++;
  }
  toast(remoteEverywhereSummary(on, counts), 5000);
}

function remoteEverywhereSummary(on, counts) {
  const parts = [on ? translate('📡 Remote Control açıldı: {count} oturum', { count: counts.switched }) : translate('📡 Remote Control kapandı: {count} oturum', { count: counts.switched })];
  if (counts.waiting) parts.push(translate('{count} oturum görev bitince', { count: counts.waiting }));
  if (counts.skipped) parts.push(translate('{count} oturumda yazı kutusu dolu, atlandı', { count: counts.skipped }));
  if (counts.failed) parts.push(translate('{count} oturumda değiştirilemedi', { count: counts.failed }));
  return parts.join(' · ');
}

// Its look and tooltip follow the open sessions: on in none, some or all of them.
function updateRemoteEverywhereButton() {
  const button = $('#btn-remote-all');
  const open = S.sessions.filter((s) => s.alive);
  const onCount = open.filter((s) => s.remote).length;
  const allOn = open.length > 0 && onCount === open.length;
  button.classList.toggle('on', allOn);
  button.classList.toggle('some', onCount > 0 && !allOn);
  if (allOn) button.title = translate('Remote Control tüm açık oturumlarda açık. Hepsinde kapatmak için tıkla.');
  else button.title = translate('Remote Control {on}/{total} oturumda açık. Hepsinde açmak için tıkla.', { on: onCount, total: open.length });
}

$('#btn-remote-all').onclick = () => toggleRemoteEverywhere();

// ---- model / effort menu (per conversation) --------------------------------

// Built on each call so the texts follow the current language.
function modelChoices() {
  return [
    { alias: null, label: translate('Varsayılan'), sub: translate('Claude ayarlarındaki model') },
    { alias: 'fable', label: 'Fable', sub: translate('En zor işler için') },
    { alias: 'opus', label: 'Opus', sub: translate('Karmaşık ve günlük işler') },
    { alias: 'sonnet', label: 'Sonnet', sub: translate('Daha basit işler, verimli') },
    { alias: 'haiku', label: 'Haiku', sub: translate('En hızlı cevaplar') },
  ];
}
const EFFORTS = [null, 'low', 'medium', 'high', 'xhigh', 'max'];

function modelLabel(alias) {
  const m = modelChoices().find((x) => x.alias === alias);
  return m ? m.label : alias || '';
}

// Alias of the model a session is really running, read from its status line.
function runningAlias(s) {
  const name = ((s.status && s.status.model) || '').toLowerCase();
  return ['fable', 'opus', 'sonnet', 'haiku'].find((a) => name.includes(a)) || null;
}

let modelMenu = null;
function closeModelMenu() {
  if (modelMenu) modelMenu.remove();
  modelMenu = null;
}
document.addEventListener('mousedown', (e) => {
  if (modelMenu && !modelMenu.contains(e.target)) closeModelMenu();
});

// The menu's top line: its title, and on the right what the session runs now (from its status line).
function modelMenuHead(s) {
  const head = el('div', 'mm-head');
  head.appendChild(el('span', 'mm-label', translate('Bu sohbet için model')));
  const status = s.status || {};
  if (status.model) {
    const now = status.effort ? `${status.model} · ${status.effort}` : status.model;
    head.appendChild(el('span', 'mm-now', translate('şu an {now}', { now })));
  }
  return head;
}

// One model as a button: its name, a check when picked, a grey ring when it is the one running, its short note.
// "Default" (no alias) is the wide row above the cards; the four models are the cards.
function modelChoiceButton(choice, pickedAlias, runningModel, onPick) {
  const button = el('button', choice.alias ? 'mm-card' : 'mm-default');
  const picked = pickedAlias === choice.alias;
  if (picked) button.classList.add('sel');
  const top = el('span', 'mm-card-top');
  top.appendChild(el('span', 'mm-name', choice.label));
  if (picked) {
    top.appendChild(setIcon(el('span', 'mm-check'), 'check'));
  } else if (choice.alias && choice.alias === runningModel) {
    const ring = el('span', 'mm-running');
    ring.title = translate('şu an');
    top.appendChild(ring);
  }
  button.append(top, el('span', 'mm-sub', choice.sub));
  button.onclick = () => onPick(choice.alias);
  return button;
}

// Effort as a scale from "default" to "max": the line and the ticks are violet up to the picked level.
function effortScale(pickedEffort, runningEffort, onPick) {
  const scale = el('div', 'mm-scale');
  const pickedIndex = EFFORTS.indexOf(pickedEffort);
  const track = el('div', 'mm-track');
  const fill = el('div', 'mm-fill');
  fill.style.width = `${(pickedIndex / (EFFORTS.length - 1)) * 100}%`;
  track.appendChild(fill);
  scale.appendChild(track);
  EFFORTS.forEach((effort, index) => {
    const step = el('button', 'mm-step');
    if (index <= pickedIndex) step.classList.add('reached');
    if (index === pickedIndex) step.classList.add('sel');
    if (effort && effort === runningEffort) {
      step.classList.add('now');
      step.title = translate('şu an');
    }
    step.append(el('span', 'mm-tick'), el('span', 'mm-step-name', effort || translate('varsayılan')));
    step.onclick = () => onPick(effort);
    scale.appendChild(step);
  });
  return scale;
}

function effortHead(pickedEffort) {
  const head = el('div', 'mm-head mm-effort-head');
  head.append(el('span', 'mm-label', 'Effort'), el('span', 'mm-effort-value', pickedEffort || translate('varsayılan')));
  return head;
}

// The bottom line: what applying does, then Cancel and Apply (Apply only once something changed).
function modelMenuFoot(id, s, pick) {
  const foot = el('div', 'mm-foot');
  foot.appendChild(el('span', 'mm-note', translate('Yalnız bu sohbet için. Oturum yeniden başlar, konuşma kaldığı yerden sürer.')));
  const cancel = el('button', 'btn ghost', translate('Vazgeç'));
  cancel.onclick = closeModelMenu;
  const apply = el('button', 'btn primary', translate('Uygula'));
  apply.disabled = pick.model === s.model && pick.effort === s.effort;
  apply.onclick = () => applyModel(id, pick);
  foot.append(cancel, apply);
  return foot;
}

function openModelMenu(id, anchor) {
  closeModelMenu();
  const s = S.byId.get(id);
  if (!s) return;
  const pick = { model: s.model, effort: s.effort };
  const box = el('div', 'popover model-menu');
  const pickModel = (alias) => {
    pick.model = alias;
    render();
  };
  const pickEffort = (effort) => {
    pick.effort = effort;
    render();
  };
  // A session that never chose one has no model or effort stored (undefined); that is the "default" choice.
  function render() {
    box.textContent = '';
    const pickedModel = pick.model || null;
    const pickedEffort = pick.effort || null;
    const runningModel = runningAlias(s);
    const [defaultChoice, ...models] = modelChoices();
    const grid = el('div', 'mm-grid');
    for (const choice of models) grid.appendChild(modelChoiceButton(choice, pickedModel, runningModel, pickModel));
    box.append(
      modelMenuHead(s),
      modelChoiceButton(defaultChoice, pickedModel, runningModel, pickModel),
      grid,
      effortHead(pickedEffort),
      effortScale(pickedEffort, s.status && s.status.effort, pickEffort),
      modelMenuFoot(id, s, pick),
    );
  }
  render();
  document.body.appendChild(box);
  const r = anchor.getBoundingClientRect();
  const w = 360;
  box.style.left = `${Math.max(8, Math.min(window.innerWidth - w - 8, r.left))}px`;
  box.style.top = `${r.bottom + 6}px`;
  modelMenu = box;
}

async function applyModel(id, pick) {
  const s = S.byId.get(id);
  if (!s) return;
  if (s.alive && promptDraft(id)) {
    toast(translate('Yazı kutusunda gönderilmemiş bir metin var. Önce gönder ya da sil, sonra tekrar dene.'), 5000);
    return;
  }
  closeModelMenu();
  const r = await ork.call('setModel', id, pick);
  if (!r.ok) return toast(r.reason || translate('Model değiştirilemedi.'), 5000);
  const parts = [pick.model ? modelLabel(pick.model) : translate('varsayılan model'), pick.effort ? `effort ${pick.effort}` : translate('varsayılan effort')];
  toast(translate('🤖 {name}: {changes}. Oturum yeniden başlıyor…', { name: s.name, changes: parts.join(' · ') }));
}

// ------------------------------------------------------------------ layout: split tree (see layout.js)
// S.tree is the truth: any number of nested row/column splits, up to MAX_PANES panes. A pane is a session
// terminal or a diff view ('diff:<session id>'). S.visible (sessions on screen, reading order) follows it.

const isDiff = (key) => typeof key === 'string' && key.startsWith('diff:');
const diffSession = (key) => key.slice(5);

function setTree(t) {
  S.tree = t;
  S.visible = Layout.leaves(t).filter((k) => !isDiff(k));
  if (S.focusedKey && !Layout.has(t, S.focusedKey)) S.focusedKey = null;
}

// What workspaces save as their layout.
function layoutFor() {
  return S.tree ? { tree: JSON.parse(JSON.stringify(S.tree)) } : null;
}

function renderGrid() {
  const grid = $('#grid');
  const keys = Layout.leaves(S.tree);
  // Terminals no longer on screen go back to the park, so they keep running and keep their size.
  for (const [id, t] of terms) {
    if (!keys.includes(id) && t.host.parentElement !== $('#park')) $('#park').appendChild(t.host);
  }
  for (const [key, p] of panes) {
    if (!keys.includes(key)) {
      const b = p.querySelector('.pane-body');
      if (b) ro.unobserve(b);
      p.remove();
      panes.delete(key);
    }
  }
  grid.textContent = '';
  $('#empty').hidden = keys.length > 0;
  if (!S.tree) return;
  grid.appendChild(buildNode(S.tree, []));
  for (const key of keys) {
    if (isDiff(key)) {
      renderDiffPane(key);
      continue;
    }
    const body = panes.get(key).querySelector('.pane-body');
    const t = getTerm(key);
    if (t.host.parentElement !== body) body.prepend(t.host);
    ro.observe(body);
    renderHead(key);
  }
  requestAnimationFrame(() => S.visible.forEach(fitTerm));
}

function buildNode(n, path) {
  if (n.k === 'leaf') {
    const p = isDiff(n.id) ? diffPaneFor(n.id) : paneFor(n.id);
    p.style.flex = '';
    return p;
  }
  const box = el('div', `split split-${n.dir}`); // not plain 'row': the sidebar rows own that class
  n.kids.forEach((c, i) => {
    if (i > 0) {
      const g = el('div', `gutter ${n.dir === 'row' ? 'v' : 'h'}`);
      g.onmousedown = (e) => startDrag(e, box, path, i - 1, n.dir);
      g.ondblclick = () => evenOut(path);
      g.title = translate('Sürükle: boyutlandır · çift tık: eşitle');
      box.appendChild(g);
    }
    const child = buildNode(c, [...path, i]);
    child.style.flex = `${n.sizes[i]} 1 0px`;
    box.appendChild(child);
  });
  return box;
}

const GUTTER = 8;

function startDrag(e, box, path, k, dir) {
  e.preventDefault();
  const node = Layout.at(S.tree, path);
  if (!node || node.k !== 'split') return;
  const sizes = node.sizes.slice();
  const kids = [...box.children].filter((c) => !c.classList.contains('gutter'));
  const r = box.getBoundingClientRect();
  const total = (dir === 'row' ? r.width : r.height) - GUTTER * (kids.length - 1);
  const start = dir === 'row' ? e.clientX : e.clientY;
  const first = sizes[k];
  const pair = sizes[k] + sizes[k + 1];
  const min = Math.min(pair / 2, 90 / Math.max(total, 1)); // ~90px per pane at least
  const cover = $('#drag-cover');
  cover.hidden = false;
  cover.classList.toggle('rows', dir === 'col');
  const move = (ev) => {
    const d = ((dir === 'row' ? ev.clientX : ev.clientY) - start) / total;
    const f = Math.max(min, Math.min(pair - min, first + d));
    sizes[k] = f;
    sizes[k + 1] = pair - f;
    kids[k].style.flex = `${sizes[k]} 1 0px`;
    kids[k + 1].style.flex = `${sizes[k + 1]} 1 0px`;
  };
  const up = () => {
    cover.hidden = true;
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
    setTree(Layout.resize(S.tree, path, sizes, 0));
    S.visible.forEach(fitTerm);
    pushView();
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
}

function evenOut(path) {
  const node = Layout.at(S.tree, path);
  if (!node || node.k !== 'split') return;
  setTree(Layout.resize(S.tree, path, node.kids.map(() => 1), 0));
  renderGrid();
  pushView();
}

// ---- moving panes: drag a pane by its title bar (or a session from the list) onto another pane ----------

let paneDrag = null; // key of the pane being dragged by its title bar

// Where on the target a drop lands: an edge splits the target there, the middle swaps (or replaces).
function dropZone(e, p) {
  const r = p.getBoundingClientRect();
  const x = (e.clientX - r.left) / r.width;
  const y = (e.clientY - r.top) / r.height;
  const m = Math.min(x, 1 - x, y, 1 - y);
  if (m > 0.22) return 'center';
  if (m === x) return 'left';
  if (m === 1 - x) return 'right';
  if (m === y) return 'top';
  return 'bottom';
}

function showDropHint(p, zone, src) {
  let h = p.querySelector(':scope > .drop-hint');
  if (!h) {
    h = el('div', 'drop-hint');
    p.appendChild(h);
  }
  h.className = `drop-hint z-${zone}`;
  const onScreen = Layout.has(S.tree, src);
  h.textContent = zone === 'center' ? (onScreen ? translate('⇄ yer değiştir') : translate('↧ buraya aç')) : translate('＋ buraya yerleştir');
}

function clearDropHints() {
  document.querySelectorAll('.drop-hint').forEach((n) => n.remove());
  document.querySelectorAll('.pane.dragging').forEach((n) => n.classList.remove('dragging'));
}

// Wires focus, title-bar dragging and dropping for any pane (terminal or diff).
function wirePane(p, key) {
  p.addEventListener('mousedown', () => focusKey(key), true);
  const head = p.querySelector('.pane-head');
  head.draggable = true;
  head.title = translate('Başlıktan sürükle: başka bir bölmenin kenarına bırak ya da ortasına bırakıp yer değiştir');
  head.ondragstart = (e) => {
    if (e.target.closest && e.target.closest('button')) return e.preventDefault();
    paneDrag = key;
    e.dataTransfer.setData('application/x-orkestra-pane', key);
    e.dataTransfer.effectAllowed = 'move';
    p.classList.add('dragging');
  };
  head.ondragend = () => {
    paneDrag = null;
    clearDropHints();
  };
  p.ondragover = (e) => {
    const src = paneDrag || dragId;
    const files = !src && !isDiff(key) && isFileDrag(e);
    if (!src && !files) return;
    if (src === key) return;
    e.preventDefault();
    if (files) {
      e.dataTransfer.dropEffect = 'copy';
      p.classList.add('drop-file');
      return;
    }
    e.dataTransfer.dropEffect = 'move';
    showDropHint(p, dropZone(e, p), src);
  };
  p.ondragleave = (e) => {
    if (e.relatedTarget && p.contains(e.relatedTarget)) return;
    p.classList.remove('drop-target', 'drop-file');
    const h = p.querySelector(':scope > .drop-hint');
    if (h) h.remove();
  };
  p.ondrop = (e) => {
    e.preventDefault();
    p.classList.remove('drop-target', 'drop-file');
    const src = paneDrag || dragId;
    clearDropHints();
    if (src && src !== key) return dropOnPane(src, key, dropZone(e, p));
    if (!src && !isDiff(key) && isFileDrag(e)) dropFiles(key, e.dataTransfer);
  };
}

function dropOnPane(src, target, zone) {
  if (Layout.has(S.tree, src)) setTree(Layout.move(S.tree, src, target, zone));
  else if (zone === 'center') setTree(Layout.replace(S.tree, target, src));
  else {
    if (Layout.leaves(S.tree).length >= MAX_PANES) return toast(translate('En fazla {MAX_PANES} bölme. Ortasına bırakırsan yerine açılır.', { MAX_PANES }));
    setTree(Layout.insert(S.tree, target, src, zone));
  }
  renderGrid();
  focusKey(src);
  renderList();
  pushView();
}

// ------------------------------------------------------------------ focus & placement

function pushView() {
  ork.view({ visible: S.visible, focused: S.focused, layout: layoutFor() });
}

function markFocus() {
  for (const [key, p] of panes) p.classList.toggle('focused', S.focusedKey === key);
}

// Focus any pane: a session terminal, or a diff view.
function focusKey(key) {
  if (!key) return;
  if (!isDiff(key)) return setFocused(key);
  if (S.focusedKey === key) return;
  S.focusedKey = key;
  markFocus();
}

function setFocused(id, { fromTerm = false } = {}) {
  if (!S.byId.has(id)) return;
  const changed = S.focused !== id || S.focusedKey !== id;
  S.focused = id;
  S.focusedKey = id;
  const s = S.byId.get(id);
  if (s.state === 'done') ork.ui(id, 'ack');
  if (!fromTerm) {
    const t = terms.get(id);
    if (t) setTimeout(() => t.term.focus(), 0);
  }
  if (changed) {
    for (const vid of S.visible) renderHead(vid);
    markFocus();
    renderList();
    pushView();
  }
}

// Which side a new pane opens on next to `key`: beside a wide pane, under a tall one.
function sideFor(key) {
  const p = panes.get(key);
  if (!p) return 'right';
  const r = p.getBoundingClientRect();
  return r.width >= r.height * 1.1 ? 'right' : 'bottom';
}

// Puts a session on screen: while there is room, as a new pane splitting the biggest pane (the focused one
// among equals), so the screen stays balanced; with every pane taken, in the focused pane's place.
function show(id) {
  if (!S.byId.has(id)) return;
  if (!Layout.has(S.tree, id)) {
    const keys = Layout.leaves(S.tree);
    const focusedOrLast = keys.includes(S.focusedKey) ? S.focusedKey : keys[keys.length - 1];
    if (keys.length >= MAX_PANES) {
      setTree(Layout.replace(S.tree, focusedOrLast, id));
    } else {
      const target = Layout.biggest(S.tree, focusedOrLast);
      setTree(Layout.insert(S.tree, target, id, sideFor(target)));
    }
    renderGrid();
  }
  setFocused(id);
  renderList();
  pushView();
}

// Shows a session in place of the focused pane (used by ⌘J and notifications).
function showInFocused(id) {
  if (!S.byId.has(id)) return;
  if (!Layout.has(S.tree, id)) {
    const keys = Layout.leaves(S.tree);
    if (keys.includes(S.focusedKey)) setTree(Layout.replace(S.tree, S.focusedKey, id));
    else return show(id);
    renderGrid();
  }
  setFocused(id);
  renderList();
  pushView();
}

// Takes a pane off the screen (the session keeps running).
function hidePane(key) {
  if (!Layout.has(S.tree, key)) return;
  // A temporary session has no row in the list to come back to, so taking it off the screen ends it.
  if (isTemporary(key)) return closeSession(key);
  removePane(key);
}

function isTemporary(key) {
  const s = S.byId.get(key);
  return !!(s && s.temporary);
}

function removePane(key) {
  if (!Layout.has(S.tree, key)) return;
  const keys = Layout.leaves(S.tree);
  const i = keys.indexOf(key);
  setTree(Layout.remove(S.tree, key));
  const left = Layout.leaves(S.tree);
  if (S.focused === key) S.focused = S.visible[Math.min(i, S.visible.length - 1)] || S.visible[0] || null;
  renderGrid();
  const next = left[Math.min(i, left.length - 1)];
  if (next) focusKey(next);
  renderList();
  pushView();
}

// 💾 next to a session or project whose folder is on an external disk that is not plugged in.
function diskMark(diskName) {
  const mark = el('span', 'disk-off', ' 💾');
  mark.title = translate('{diskName} takılı değil', { diskName });
  return mark;
}

async function restartSession(id) {
  const result = await ork.call('restart', id);
  if (result && !result.ok) toast(result.reason, 4000);
}

async function closeSession(id) {
  const ok = await ork.call('closeSession', id);
  if (ok) {
    S.selected.delete(id);
    if (Layout.has(S.tree, 'diff:' + id)) setTree(Layout.remove(S.tree, 'diff:' + id));
    removePane(id);
  }
}

// ------------------------------------------------------------------ updating the app

// The installed app against its source folder (appUpdate.js) or the latest release (releaseUpdate.js), as the
// bar and Settings say it.
function updateLabel(update) {
  if (update.state === 'available' && update.kind === 'release') return translate('⬆ Yeni sürüm: v{version}', { version: update.version });
  if (update.state === 'available') return translate('⬆ Yeni sürüm var ({count} commit)', { count: update.newCommits });
  if (update.state === 'building') return translate('⬆ Güncelleniyor…');
  if (update.state === 'ready') return translate('⬆ Güncelleme hazır: oturumlar boşalınca yeniden başlar');
  if (update.state === 'failed') return translate('⬆ Güncelleme başarısız');
  return translate('Güncel');
}

// A click on the bar notice or the Settings button: whatever the update's state calls for.
function updateAction() {
  const update = S.appUpdate;
  if (!update) return;
  if (update.state === 'available') return confirmAndInstallUpdate(update);
  if (update.state === 'ready') return confirmRestartForUpdate();
  if (update.state === 'failed') return retryFailedUpdate();
}

function confirmAndInstallUpdate(update) {
  if (update.kind === 'release') return confirmReleaseUpdate(update);
  let question = translate('Podium kaynak klasörden yeniden kurulsun mu? Kurulum arka planda sürer. Bitince, hiçbir oturum çalışmıyorken uygulama yeniden başlar; konuşmalar kaldığı yerden devam eder.');
  if (update.uncommitted) question += '\n\n' + translate('Dikkat: kaynakta commit\'lenmemiş {count} dosya var; onlar da kuruluma girer.', { count: update.uncommitted });
  if (window.confirm(question)) ork.call('installAppUpdate');
}

function confirmReleaseUpdate(update) {
  if (update.windows) {
    const question = translate('Podium v{version} kurulsun mu? Arka planda iner. Bitince, hiçbir oturum çalışmıyorken uygulama kapanır, yeni sürüm kurulup yeniden açılır; konuşmalar kaldığı yerden devam eder.', { version: update.version });
    if (window.confirm(question)) ork.call('installAppUpdate');
    return;
  }
  if (!update.brew) {
    if (window.confirm(translate('Bu kopya Homebrew ile kurulmamış. v{version} sürüm sayfası açılsın mı?', { version: update.version }))) ork.call('installAppUpdate');
    return;
  }
  const question = translate('Podium v{version} kurulsun mu? Homebrew ile arka planda iner. Bitince, hiçbir oturum çalışmıyorken uygulama yeniden başlar; konuşmalar kaldığı yerden devam eder.', { version: update.version });
  if (window.confirm(question)) ork.call('installAppUpdate');
}

function confirmRestartForUpdate() {
  if (window.confirm(translate('Podium yeni sürümle şimdi yeniden başlatılsın mı?'))) ork.call('restartForUpdate');
}

function retryFailedUpdate() {
  ork.call('openUpdateLog');
  if (window.confirm(translate('Kurulum başarısız oldu; çıktısı açıldı. Yeniden denensin mi?'))) ork.call('installAppUpdate');
}

// The update notice comes first in the bar: the bar cuts off what does not fit on the right.
function renderUpdateNotice(bar) {
  const update = S.appUpdate;
  if (!update || update.state === 'current') return;
  const notice = el('div', `seg update ${update.state}`, updateLabel(update));
  if (update.state !== 'building') notice.onclick = updateAction;
  bar.appendChild(notice);
}

// ------------------------------------------------------------------ shared bar

function renderBar() {
  const bar = $('#bar');
  bar.textContent = '';
  renderUpdateNotice(bar);
  const seg = (html) => {
    const d = el('div', 'seg');
    d.append(...html);
    bar.appendChild(d);
  };
  const span = (cls, t) => el('span', cls, t);
  const meter = (p) => {
    const m = el('span', 'meter');
    const i = el('i');
    i.style.width = `${Math.min(100, p)}%`;
    i.style.background = `var(--${{ g: 'green', y: 'yellow', r: 'red' }[color(p)]})`;
    m.appendChild(i);
    return m;
  };
  const L = S.limits || {};
  const five = L.five_hour;
  if (five && five.resets_at && five.resets_at * 1000 <= Date.now()) {
    // The window has reset and no session has made a request since: the old number no longer applies.
    seg([span('dim', translate('5 saat')), meter(0), span('g', '0%'), span('dim', translate('  ↻ sıfırlandı'))]);
  } else if (five && typeof five.used_percentage === 'number') {
    const p = Math.floor(five.used_percentage);
    const parts = [span('dim', translate('5 saat')), meter(p), span(color(p), `${p}%`)];
    if (five.resets_at) {
      const ms = five.resets_at * 1000;
      const left = Math.max(0, Math.round((ms - Date.now()) / 60000));
      const hh = new Date(ms).toLocaleTimeString(I18n.locale(), { hour: '2-digit', minute: '2-digit' });
      const leftText = translate('{hours}sa {minutes}dk', { hours: Math.floor(left / 60), minutes: left % 60 });
      parts.push(span('dim', `  ↻ ${hh} (${leftText})`));
    }
    seg(parts);
  } else seg([span('dim', translate('5 saatlik limit: ilk mesajdan sonra görünür'))]);
  const seven = L.seven_day;
  if (seven && typeof seven.used_percentage === 'number') {
    const resetsAt = seven.resets_at ? seven.resets_at * 1000 : null;
    const reset = resetsAt && resetsAt <= Date.now();
    const p = reset ? 0 : Math.floor(seven.used_percentage);
    const parts = [span('dim', translate('7 gün')), meter(p), span(color(p), `${p}%`)];
    if (resetsAt && !reset) parts.push(span('dim', `  ↻ ${Schedule.resetDayText(resetsAt)} (${Schedule.daysHoursLeft(resetsAt)})`));
    seg(parts);
  }
  const cost = S.sessions.reduce((a, s) => a + ((s.status && s.status.cost) || 0), 0);
  seg([span('', `$${cost.toFixed(2)}`), span('dim', translate(' açık oturumlar'))]);
  const c = { running: 0, done: 0, ask: 0 };
  for (const s of S.sessions) if (c[s.state] != null) c[s.state]++;
  const parts = [span('', translate('{sessionsCount} oturum', { sessionsCount: S.sessions.length }))];
  if (c.running) parts.push(span('y', translate(' · {running} çalışıyor', { running: c.running })));
  if (c.done) parts.push(span('g', translate(' · {done} bitti', { done: c.done })));
  if (c.ask) parts.push(span('o', translate(' · {ask} izin', { ask: c.ask })));
  const rc = S.sessions.filter((s) => s.remote).length;
  if (rc) parts.push(span('g', translate(' · {rc} uzaktan', { rc })));
  seg(parts);
  seg([span('dim', new Date().toLocaleTimeString(I18n.locale(), { hour: '2-digit', minute: '2-digit' }))]);
}

// ------------------------------------------------------------------ state from main

function applySnapshot(snap) {
  S.sessions = snap.sessions;
  S.byId = new Map(snap.sessions.map((s) => [s.id, s]));
  S.limits = snap.limits;
  S.categories = snap.categories || [];
  S.spaces = snap.spaces || [];
  S.prefs = snap.prefs || {};
  if (I18n.setUserKeys(Shortcuts.customFor(S.prefs.shortcuts, ork.platform))) translateStaticTexts(); // keys changed in Settings → Shortcuts
  applyTheme(S.prefs.theme); // themes.js
  S.awake = !!snap.awake;
  const updateChanged = JSON.stringify(S.appUpdate || null) !== JSON.stringify(snap.appUpdate || null);
  S.appUpdate = snap.appUpdate || null;
  if (updateChanged && modalSettings.open) modalSettings.render();
  // Before the re-render below, which then draws in the new language.
  if (applyLanguage(snap.lang) && modalSettings.open) modalSettings.render();
  // forget sessions that are gone
  for (const id of [...terms.keys()]) if (!S.byId.has(id)) disposeTerm(id);
  const before = Layout.leaves(S.tree).length;
  setTree(Layout.prune(S.tree, (k) => S.byId.has(isDiff(k) ? diffSession(k) : k)));
  for (const id of [...S.selected]) if (!S.byId.has(id)) S.selected.delete(id);
  if (S.focused && !S.byId.has(S.focused)) S.focused = S.visible[0] || null;
  for (const s of S.sessions) getTerm(s.id);
  if (Layout.leaves(S.tree).length !== before) renderGrid();
  else {
    S.visible.forEach(renderHead);
    Layout.leaves(S.tree).filter(isDiff).forEach(renderDiffHead);
  }
  renderList();
  renderBar();
  if (modalNew.open) modalNew.refreshOpen();
}

// ------------------------------------------------------------------ new session modal

const shortPath = (p) => p.replace(/^\/Users\/[^/]+/, '~');

const modalNew = {
  open: false,
  data: { sections: [], categories: [] },
  q: '',
  flat: [], // items in display order, for arrow keys
  active: 0,
  detailDir: null,
  editing: false,
  addingCat: false,
  renamingCat: null,
  dragPath: null,
  dragCatId: null, // the category whose header is being dragged to a new place

  async show() {
    this.open = true;
    $('#modal-new').hidden = false;
    $('#np-search').value = '';
    this.q = '';
    this.editing = false;
    this.addingCat = false;
    this.renamingCat = null;
    this.data = await ork.call('folders');
    this.active = 0;
    this.renderFolders();
    this.selectFirstProject();
    this.detail();
    $('#np-search').focus();
  },
  hide() {
    this.open = false;
    $('#modal-new').hidden = true;
    const t = S.focused && terms.get(S.focused);
    if (t) t.term.focus();
  },
  // New data from main after a change; keeps the same project selected when it is still listed.
  setData(data, selectPath) {
    if (!data || data.error) {
      if (data && data.error) toast(data.error, 5000);
      return false;
    }
    this.data = data;
    const keep = selectPath || this.detailDir;
    this.renderFolders();
    const i = this.flat.findIndex((x) => x.path === keep);
    this.active = i >= 0 ? i : Math.min(this.active, Math.max(0, this.flat.length - 1));
    this.renderFolders();
    this.detail();
    return true;
  },
  filter(q) {
    this.q = q.trim().toLocaleLowerCase('tr');
    this.active = 0;
    this.editing = false;
    this.renderFolders();
    this.detail();
  },
  matches(x) {
    if (!this.q) return true;
    return x.name.toLocaleLowerCase('tr').includes(this.q) || x.path.toLocaleLowerCase('tr').includes(this.q);
  },
  // The pinned Claude Code entry sits on top, but ⌘N then Enter should still open the last project.
  selectFirstProject() {
    const homeSection = this.data.sections.find((sec) => sec.key === 'home');
    if (!homeSection || this.flat.length < 2) return;
    this.active = 1;
    this.renderFolders();
  },
  select(i) {
    this.active = i;
    this.editing = false;
    this.renderFolders();
    this.detail();
  },

  renderFolders() {
    const box = $('#np-folders');
    const scroll = box.scrollTop;
    box.textContent = '';
    this.flat = [];
    if (this.addingCat) box.appendChild(this.inlineInput(translate('Yeni kategori adı'), '', async (name) => {
      this.addingCat = false;
      const r = await ork.call('addCategory', name);
      this.setData(r);
    }, () => {
      this.addingCat = false;
      this.renderFolders();
    }));
    for (const sec of this.data.sections) {
      const items = sec.items.filter((x) => this.matches(x));
      const isCat = !!sec.catId;
      const droppable = sec.catId !== undefined; // a category, or "Projeler" (no category)
      if (!items.length && (this.q || sec.key === 'recent' || sec.key === 'home')) continue;
      if (!items.length && sec.key === 'none' && this.data.categories.length) {
        // uncategorized list is empty: keep a small drop target
      }
      // header
      if (isCat && this.renamingCat === sec.catId) {
        box.appendChild(this.inlineInput(translate('Kategori adı'), sec.title, async (name) => {
          this.renamingCat = null;
          this.setData(await ork.call('renameCategory', sec.catId, name));
        }, () => {
          this.renamingCat = null;
          this.renderFolders();
        }));
      } else {
        const h = el('div', `np-sec${isCat ? ' cat' : ''}`);
        h.appendChild(el('span', '', sec.title));
        h.appendChild(el('span', 'np-count', String(sec.items.length)));
        if (isCat) {
          const acts = el('span', 'np-cat-acts');
          const ren = el('button', 'np-ib', '✎');
          ren.title = translate('Yeniden adlandır');
          ren.onclick = () => {
            this.renamingCat = sec.catId;
            this.renderFolders();
          };
          const del = el('button', 'np-ib', '×');
          del.title = translate('Kategoriyi sil (projeler “Projeler” altına döner)');
          del.onclick = async () => this.setData(await ork.call('deleteCategory', sec.catId));
          acts.append(ren, del);
          h.appendChild(acts);
        }
        if (droppable) this.dropTarget(h, sec.catId);
        if (isCat) this.categoryDrag(h, sec.catId);
        box.appendChild(h);
      }
      if (!items.length && isCat && !this.q) {
        const hint = el('div', 'np-empty', translate('Boş. Bir projeyi buraya sürükle ya da sağdan kategori seç.'));
        this.dropTarget(hint, sec.catId);
        box.appendChild(hint);
      }
      for (const x of items) {
        const i = this.flat.length;
        this.flat.push(x);
        // A folder on an unplugged disk is greyed, not struck through: it comes back with the disk.
        let folderState = '';
        if (x.disk) folderState = ' unplugged';
        else if (x.missing) folderState = ' missing';
        const it = el('div', `np-item${i === this.active ? ' active' : ''}${folderState}`);
        it.appendChild(el('span', 'n', x.name));
        const where = el('span', 'p', x.missing && !x.disk ? translate('bulunamadı') : shortPath(x.path));
        if (x.disk) where.appendChild(diskMark(x.disk));
        it.appendChild(where);
        it.title = x.path;
        it.onclick = () => this.select(i);
        it.ondblclick = () => !x.missing && this.start(x.path);
        if (sec.key !== 'home') {
          it.draggable = true;
          it.ondragstart = (e) => {
            this.dragPath = x.path;
            e.dataTransfer.setData('text/plain', x.path);
            e.dataTransfer.effectAllowed = 'move';
          };
          it.ondragend = () => {
            this.dragPath = null;
            box.querySelectorAll('.drop-on').forEach((n) => n.classList.remove('drop-on'));
          };
        }
        box.appendChild(it);
      }
    }
    if (!this.flat.length) box.appendChild(el('div', 'muted np-empty', translate('Eşleşen klasör yok.')));
    box.scrollTop = scroll;
    const act = box.querySelector('.np-item.active');
    if (act) act.scrollIntoView({ block: 'nearest' });
  },

  dropTarget(node, catId) {
    node.ondragover = (e) => {
      if (this.dragCatId) return this.categoryDragOver(e, node, catId);
      if (!this.dragPath) return;
      e.preventDefault();
      node.classList.add('drop-on');
    };
    node.ondragleave = () => node.classList.remove('drop-on', 'drop-before', 'drop-after');
    node.ondrop = async (e) => {
      e.preventDefault();
      node.classList.remove('drop-on', 'drop-before', 'drop-after');
      if (this.dragCatId) return this.dropCategory(e, node, catId);
      const p = this.dragPath;
      this.dragPath = null;
      if (p) this.setData(await ork.call('setCategory', p, catId || null), p);
    };
  },

  // A category's header drags onto another category's header: it lands before that one over its top half, after
  // it over the bottom half. The sidebar's cards follow the same order.
  categoryDrag(head, catId) {
    head.draggable = true;
    head.title = translate('Sürükle: sırasını değiştir');
    head.ondragstart = (e) => {
      this.dragCatId = catId;
      e.dataTransfer.setData('text/plain', catId);
      e.dataTransfer.effectAllowed = 'move';
    };
    head.ondragend = () => {
      this.dragCatId = null;
      $('#np-folders').querySelectorAll('.drop-before, .drop-after').forEach((n) => n.classList.remove('drop-before', 'drop-after'));
    };
  },

  isOtherCategoryHeader(node, catId) {
    return !!catId && catId !== this.dragCatId && node.classList.contains('np-sec');
  },

  categoryDragOver(e, node, catId) {
    if (!this.isOtherCategoryHeader(node, catId)) return;
    e.preventDefault();
    const side = dropSideOf(e, node); // categories.js
    node.classList.toggle('drop-before', side === 'before');
    node.classList.toggle('drop-after', side === 'after');
  },

  async dropCategory(e, node, catId) {
    const movedId = this.dragCatId;
    if (!this.isOtherCategoryHeader(node, catId)) return;
    this.dragCatId = null;
    this.setData(await ork.call('placeCategory', movedId, catId, dropSideOf(e, node)));
  },

  inlineInput(placeholder, value, onOk, onCancel) {
    const row = el('div', 'np-inline');
    const inp = el('input', 'input');
    inp.placeholder = placeholder;
    inp.value = value;
    inp.spellcheck = false;
    const ok = el('button', 'btn primary', translate('Kaydet'));
    const done = () => {
      const v = inp.value.trim();
      if (v) onOk(v);
      else onCancel();
    };
    ok.onclick = done;
    inp.onkeydown = (e) => {
      e.stopPropagation();
      if (e.key === 'Enter') {
        e.preventDefault();
        done();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        onCancel();
      }
    };
    row.append(inp, ok);
    setTimeout(() => {
      inp.focus();
      inp.select();
    }, 0);
    return row;
  },

  current() {
    return this.flat[this.active] || null;
  },

  async detail() {
    const x = this.current();
    const box = $('#np-detail');
    box.textContent = '';
    if (!x) return;
    this.detailDir = x.path;
    const isHome = this.data.sections.some((s) => s.key === 'home' && s.items[0] && s.items[0].path === x.path);

    // name / path, or the edit form
    if (this.editing) {
      box.appendChild(this.editForm(x));
    } else {
      const top = el('div', 'np-top');
      const nameBox = el('div', 'np-titles');
      nameBox.append(el('div', 'np-name', x.name), el('div', 'np-path', x.path));
      top.appendChild(nameBox);
      if (!isHome) {
        const ed = el('button', 'btn ghost small', translate('✎ Düzenle'));
        ed.title = translate('Adı ve klasör yolunu değiştir');
        ed.onclick = () => {
          this.editing = true;
          this.detail();
        };
        top.appendChild(ed);
      }
      box.appendChild(top);
    }

    // category + remove
    if (!isHome) {
      const crow = el('div', 'np-row np-catrow');
      crow.appendChild(el('span', 'muted', translate('Kategori')));
      const sel = el('select', 'input');
      const none = el('option', '', translate('Kategorisiz'));
      none.value = '';
      sel.appendChild(none);
      for (const k of this.data.categories) {
        const o = el('option', '', k.name);
        o.value = k.id;
        sel.appendChild(o);
      }
      const nw = el('option', '', translate('＋ Yeni kategori…'));
      nw.value = '__new__';
      sel.appendChild(nw);
      sel.value = x.category || '';
      sel.onchange = async () => {
        if (sel.value === '__new__') {
          const holder = el('div');
          holder.appendChild(this.inlineInput(translate('Yeni kategori adı'), '', async (name) => {
            const r = await ork.call('addCategory', name);
            if (r && r.id) this.setData(await ork.call('setCategory', x.path, r.id), x.path);
          }, () => this.detail()));
          crow.replaceWith(holder);
          return;
        }
        this.setData(await ork.call('setCategory', x.path, sel.value || null), x.path);
      };
      const rm = el('button', 'btn ghost small', translate('Listeden kaldır'));
      rm.title = translate('Sadece bu listeden kalkar, klasör silinmez.');
      rm.onclick = async () => this.setData(await ork.call('hideFolder', x.path));
      crow.append(sel, rm);
      box.appendChild(crow);
    }

    if (x.missing && x.disk) {
      box.appendChild(el('div', 'np-warn', translate('💾 {disk} takılı değil.', { disk: x.disk })));
      return;
    }
    if (x.missing) {
      box.appendChild(el('div', 'np-warn', translate('Bu klasör bulunamadı. Taşındıysa “Düzenle” ile yeni yolunu gir.')));
      return;
    }

    const row = el('div', 'np-row');
    const go = el('button', 'btn primary', translate('Yeni oturum  ↵'));
    go.onclick = () => this.start(x.path);
    row.appendChild(go);
    const rcLabel = el('label', 'np-rc');
    const rcBox = el('input');
    rcBox.type = 'checkbox';
    rcBox.id = 'np-rc';
    rcLabel.append(rcBox, el('span', '', translate(' 📡 Remote Control ile başlat')));
    row.appendChild(rcLabel);
    box.appendChild(row);
    const mrow = el('div', 'np-row np-model');
    const msel = el('select', 'input');
    msel.id = 'np-model';
    for (const m of modelChoices()) {
      const o = el('option', '', m.alias ? `🤖 ${m.label}` : translate('🤖 Varsayılan model'));
      o.value = m.alias || '';
      msel.appendChild(o);
    }
    const esel = el('select', 'input');
    esel.id = 'np-effort';
    for (const e of EFFORTS) {
      const o = el('option', '', e ? `effort: ${e}` : translate('Varsayılan effort'));
      o.value = e || '';
      esel.appendChild(o);
    }
    mrow.append(msel, esel);
    box.appendChild(mrow);
    ork.call('remotePref', x.path).then((v) => (rcBox.checked = v));
    const info = await ork.call('folderInfo', x.path);
    if (this.detailDir !== x.path || this.editing) return;
    if (info.git) {
      const wr = el('div', 'np-row');
      const inp = el('input', 'input');
      inp.placeholder = translate('worktree adı');
      inp.value = `is-${Math.random().toString(36).slice(2, 6)}`;
      inp.spellcheck = false;
      const b = el('button', 'btn', translate('⎇ Yeni worktree’de aç'));
      const goWt = () => {
        const name = inp.value.trim().replace(/[^a-zA-Z0-9._-]/g, '-');
        if (name) this.start(x.path, { worktree: name });
      };
      b.onclick = goWt;
      inp.onkeydown = (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          e.stopPropagation();
          goWt();
        }
      };
      wr.append(inp, b);
      box.appendChild(wr);
    }
    box.appendChild(el('div', 'np-sec', translate('Eski konuşmalar ({conversationsCount})', { conversationsCount: info.conversations.length })));
    const list = el('div', 'np-convs');
    if (!info.conversations.length) list.appendChild(el('div', 'conv muted', translate('Bu klasörde kayıtlı konuşma yok.')));
    for (const c of info.conversations) {
      const d = el('div', 'conv');
      d.dataset.id = c.id;
      d.appendChild(el('span', 'd', ago(c.mtime)));
      d.appendChild(el('div', 't', c.title || c.first || c.id));
      if (c.title && c.first) d.appendChild(el('div', 'f', c.first));
      d.onclick = () => this.start(x.path, { resumeId: c.id });
      list.appendChild(d);
    }
    box.appendChild(list);
    this.refreshOpen();
  },

  editForm(x) {
    const f = el('div', 'np-edit');
    f.appendChild(el('div', 'np-name', translate('Projeyi düzenle')));
    const nameIn = el('input', 'input');
    nameIn.value = x.name;
    nameIn.placeholder = translate('Görünen ad');
    nameIn.spellcheck = false;
    const pathIn = el('input', 'input mono');
    pathIn.value = x.path;
    pathIn.placeholder = '/Users/…/Projects/proje';
    pathIn.spellcheck = false;
    const browse = el('button', 'btn', translate('Gözat…'));
    browse.onclick = async () => {
      const dir = await ork.call('pickFolder');
      if (dir) pathIn.value = dir;
    };
    const l1 = el('label', 'np-field');
    l1.append(el('span', 'muted', 'Ad'), nameIn);
    const prow = el('div', 'np-row');
    prow.append(pathIn, browse);
    const l2 = el('label', 'np-field');
    l2.append(el('span', 'muted', translate('Klasör yolu')), prow);
    const note = el('div', 'np-note muted', translate('Yol değişirse son kullanılanlar ve Remote Control tercihi yeni yola taşınır. Kapalı oturumlar yeni yolda açılır; çalışan oturumlar yeniden başlatılınca taşınır.'));
    const actions = el('div', 'modal-actions');
    const cancel = el('button', 'btn ghost', translate('Vazgeç'));
    cancel.onclick = () => {
      this.editing = false;
      this.detail();
    };
    const save = el('button', 'btn primary', translate('Kaydet'));
    const doSave = async () => {
      const r = await ork.call('editFolder', x.path, { name: nameIn.value, path: pathIn.value });
      if (r && r.error) return toast(r.error, 5000);
      this.editing = false;
      this.setData(r, r.path);
      toast(translate('Proje güncellendi.'));
    };
    save.onclick = doSave;
    for (const inp of [nameIn, pathIn]) {
      inp.onkeydown = (e) => {
        e.stopPropagation();
        if (e.key === 'Enter') {
          e.preventDefault();
          doSave();
        } else if (e.key === 'Escape') {
          e.preventDefault();
          cancel.onclick();
        }
      };
    }
    actions.append(cancel, save);
    f.append(l1, l2, note, actions);
    setTimeout(() => nameIn.focus(), 0);
    return f;
  },

  refreshOpen() {
    const open = new Set(S.sessions.map((s) => s.id));
    document.querySelectorAll('.conv[data-id]').forEach((d) => d.classList.toggle('open', open.has(d.dataset.id)));
  },
  async start(dir, opts = {}) {
    const rcBox = document.getElementById('np-rc');
    if (rcBox && this.detailDir === dir) opts.remote = rcBox.checked;
    const msel = document.getElementById('np-model');
    const esel = document.getElementById('np-effort');
    if (msel && this.detailDir === dir) {
      opts.model = msel.value || null;
      opts.effort = esel.value || null;
    }
    const id = await ork.call('newSession', { cwd: dir, ...opts });
    this.hide();
    if (!id) return toast(translate('Klasör bulunamadı.'));
    pendingShow = id;
    if (S.byId.has(id)) {
      pendingShow = null;
      showNew(id);
    }
  },
};

let pendingShow = null;
// 🕶 at the top / ⌘⇧N: a throwaway Claude on the Desktop right away, without the project picker.
async function temporarySession() {
  const id = await ork.call('temporarySession');
  if (!id) return toast(translate('Masaüstü klasörü bulunamadı.'));
  pendingShow = id;
  if (S.byId.has(id)) {
    pendingShow = null;
    showNew(id);
  }
}
function showNew(id) {
  // A new session always splits the screen next to the focused pane; only with every pane taken
  // does it go in the focused pane's place (that session keeps running in the list).
  const full = !Layout.has(S.tree, id) && Layout.leaves(S.tree).length >= MAX_PANES;
  show(id);
  if (full) toast(translate('Ekran dolu ({MAX_PANES} bölme): yeni oturum odaktaki bölmenin yerine açıldı.', { MAX_PANES }), 4000);
}

$('#np-search').addEventListener('input', (e) => modalNew.filter(e.target.value));
$('#np-search').addEventListener('keydown', (e) => {
  if (e.key === 'ArrowDown') {
    e.preventDefault();
    modalNew.select(Math.min(modalNew.flat.length - 1, modalNew.active + 1));
  } else if (e.key === 'ArrowUp') {
    e.preventDefault();
    modalNew.select(Math.max(0, modalNew.active - 1));
  } else if (e.key === 'Enter') {
    e.preventDefault();
    const x = modalNew.current();
    if (x && !x.missing) modalNew.start(x.path);
  }
});
$('#np-pick').onclick = async () => {
  const dir = await ork.call('pickFolder');
  if (dir) modalNew.setData(await ork.call('addFolder', dir, null), dir);
};
$('#np-newcat').onclick = () => {
  modalNew.addingCat = true;
  modalNew.renderFolders();
  $('#np-folders').scrollTop = 0;
};
$('#modal-new').addEventListener('mousedown', (e) => {
  if (e.target.id === 'modal-new') modalNew.hide();
});

// ------------------------------------------------------------------ broadcast modal

const modalBc = {
  open: false,
  targets: [],
  show() {
    this.targets = S.selected.size ? S.sessions.filter((s) => S.selected.has(s.id)).map((s) => s.id) : [...S.visible];
    if (!this.targets.length) return toast(translate('Önce listeden ⌘-tık ile oturum seç ya da ekrana oturum aç.'));
    this.open = true;
    $('#modal-bc').hidden = false;
    this.renderTargets();
    $('#bc-text').focus();
  },
  renderTargets() {
    const box = $('#bc-targets');
    box.textContent = '';
    for (const id of this.targets) {
      const s = S.byId.get(id);
      if (!s) continue;
      const skip = s.state === 'ask' || s.state === 'exited';
      const c = el('span', `chip2${skip ? ' skip' : ''}`, s.name);
      if (skip) c.title = s.state === 'ask' ? translate('izin bekliyor, atlanacak') : translate('kapalı, atlanacak');
      box.appendChild(c);
    }
  },
  hide() {
    this.open = false;
    $('#modal-bc').hidden = true;
    const t = S.focused && terms.get(S.focused);
    if (t) t.term.focus();
  },
  async send() {
    const text = $('#bc-text').value.trim();
    if (!text) return;
    const r = await ork.call('broadcast', this.targets, text);
    $('#bc-text').value = '';
    this.hide();
    S.selected.clear();
    renderList();
    let msg = translate('{sentCount} oturuma gönderildi', { sentCount: r.sent.length });
    if (r.skipped.length) {
      const skipped = r.skipped.map((x) => `${x.name} (${x.reason})`).join(', ');
      msg += translate(' · atlandı: {skipped}', { skipped });
    }
    toast(msg, 5000);
  },
};
$('#bc-send').onclick = () => modalBc.send();
$('#bc-cancel').onclick = () => modalBc.hide();
$('#bc-text').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault();
    modalBc.send();
  }
});
$('#modal-bc').addEventListener('mousedown', (e) => {
  if (e.target.id === 'modal-bc') modalBc.hide();
});

document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  // inline inputs (category name, project edit form, a queued job being edited) cancel themselves first
  if (e.target && e.target.closest && e.target.closest('.np-inline, .np-edit, .q-edit')) return;
  if (modelMenu) {
    e.preventDefault();
    closeModelMenu();
    return;
  }
  if (modalNew.open) {
    e.preventDefault();
    modalNew.hide();
  } else if (modalBc.open) {
    e.preventDefault();
    modalBc.hide();
  }
}, true);

// ------------------------------------------------------------------ menu commands

// ⌘V in a text field. A screenshot pasted into a queue box (the new job, or a job being edited) goes in as its
// saved path, as in a terminal, so Claude attaches it when the job is sent. Other fields take text only.
async function pasteIntoField(clip) {
  const text = clip && clip.text;
  if (text) return document.execCommand('insertText', false, text);
  const queueBox = ['q-input', 'q-edit'].find((name) => document.activeElement.classList.contains(name));
  if (!clip || !clip.image || !queueBox) return;
  const imagePath = await ork.call('saveClipboardImage').catch(() => null);
  if (!imagePath) return toast(translate('Panodaki görsel okunamadı.'));
  insertImagePath(`.${queueBox}`, imagePath);
}

// Types a saved image's path into a queue text box. The box is looked up again by `selector`: a state update
// while the image was being saved may have rebuilt the queue window and its boxes.
function insertImagePath(selector, imagePath) {
  const box = document.querySelector(selector);
  if (!box) return;
  box.focus();
  document.execCommand('insertText', false, DropPaths.dropText([imagePath]));
  toast(translate('🖼 Görsel eklendi'), 2500);
}

function inTextField() {
  const a = document.activeElement;
  return a && (a.tagName === 'INPUT' || a.tagName === 'TEXTAREA') && !a.classList.contains('xterm-helper-textarea');
}

// ---- zoom: every pane (terminal or diff) has its own text size; ⌘+ / ⌘- / ⌘0 act on the focused one.
const paneFont = JSON.parse(localStorage.getItem('paneFont') || '{}');

function fontFor(key) {
  return paneFont[key] || S.fontSize;
}

function zoomPane(key, delta) {
  if (!key) return;
  const size = delta === 0 ? S.fontSize : Math.max(8, Math.min(28, fontFor(key) + delta));
  if (size === S.fontSize) delete paneFont[key];
  else paneFont[key] = size;
  localStorage.setItem('paneFont', JSON.stringify(paneFont));
  if (isDiff(key)) return renderDiffPane(key);
  const t = terms.get(key);
  if (t) {
    t.term.options.fontSize = size;
    fitTerm(key);
  }
  toast(translate('Yazı boyutu: {size}', { size }), 1200);
}

const commands = {
  newSession: () => modalNew.show(),
  temporarySession: () => temporarySession(),
  settings: () => modalSettings.show(),
  broadcast: () => modalBc.show(),
  modelMenu() {
    const p = S.focused && panes.get(S.focused);
    const b = p && p.querySelector('.mchip');
    if (b) openModelMenu(S.focused, b);
    else toast(translate('Önce bir oturuma odaklan; model bilgisi ilk açılışta birkaç saniye sonra gelir.'));
  },
  async nextWaiting() {
    const id = await ork.call('nextWaiting', S.focused);
    if (!id) return toast(translate('Bekleyen oturum yok.'));
    showInFocused(id);
  },
  hidePane: () => (S.focusedKey || S.focused) && hidePane(S.focusedKey || S.focused),
  closeSession: () => S.focused && closeSession(S.focused),
  focusIndex: (i) => {
    // numbers follow the order on screen (grouped by category)
    const id = (S.displayOrder && S.displayOrder[i]) || (S.sessions[i] && S.sessions[i].id);
    if (id) show(id);
  },
  copy() {
    if (inTextField()) return document.execCommand('copy');
    const t = S.focused && terms.get(S.focused);
    if (t && t.term.hasSelection()) ork.clipboardWrite(t.term.getSelection());
  },
  async paste() {
    const clip = await ork.clipboardRead();
    const text = clip && clip.text;
    if (inTextField()) return pasteIntoField(clip);
    const t = S.focused && terms.get(S.focused);
    if (!t) return toast(translate('Yapıştırmak için önce bir oturuma tıkla.'));
    if (text) return t.term.paste(text);
    if (!clip || !clip.image) return;
    // An image on the clipboard (e.g. ⌃⇧⌘4): save it as a PNG and paste its path, like a dropped file.
    const p = await ork.call('saveClipboardImage').catch(() => null);
    if (!p) return toast(translate('Panodaki görsel okunamadı.'));
    t.term.paste(DropPaths.dropText([p]));
    toast(translate('🖼 Görsel eklendi'), 2500);
  },
  selectAll() {
    if (inTextField()) return document.activeElement.select();
    const t = S.focused && terms.get(S.focused);
    if (t) t.term.selectAll();
  },
  fontBigger: () => zoomPane(S.focusedKey || S.focused, +1),
  fontSmaller: () => zoomPane(S.focusedKey || S.focused, -1),
  fontReset: () => zoomPane(S.focusedKey || S.focused, 0),
  toggleSidebar() {
    $('#app').classList.toggle('no-sidebar');
    localStorage.setItem('sidebar', $('#app').classList.contains('no-sidebar') ? 'off' : 'on');
    sidebarButtonTitle();
    requestAnimationFrame(() => S.visible.forEach(fitTerm));
  },
};

ork.on('command', (name, arg) => {
  const fn = commands[name];
  if (fn) fn(arg);
});

// ------------------------------------------------------------------ wiring

ork.on('pty-data', (id, data) => getTerm(id).term.write(data));
ork.on('pty-reset', (id) => {
  const t = terms.get(id);
  if (t) t.term.reset();
});
let restored = false;
ork.on('state', (snap) => {
  applySnapshot(snap);
  updateRemoteEverywhereButton();
  if (pendingShow && S.byId.has(pendingShow)) {
    const id = pendingShow;
    pendingShow = null;
    showNew(id);
  }
  if (!restored) restoreView();
});
ork.on('focus-session', (id) => showInFocused(id));
ork.on('init', (info) => {
  if (!info.claudeFound) toast(translate('claude komutu bulunamadı. Terminalde `which claude` çalışıyor mu?'), 10000);
  savedUi = info.ui || savedUi;
  restoreView();
});

let savedUi = null;
function restoreView() {
  if (restored || !savedUi || !S.sessions.length) return;
  restored = true;
  if (S.tree) return; // something was opened before the saved view arrived
  const known = (k) => S.byId.has(isDiff(k) ? diffSession(k) : k);
  let tree = savedUi.layout && savedUi.layout.tree ? Layout.prune(Layout.valid(savedUi.layout.tree), known) : null;
  // older saves: a plain list of up to four sessions
  if (!tree) tree = Layout.build((savedUi.visible || []).filter((id) => S.byId.has(id)).slice(0, MAX_PANES));
  if (!tree && S.sessions.length) tree = Layout.leaf(S.sessions[0].id);
  setTree(tree);
  S.focused = S.byId.has(savedUi.focused) ? savedUi.focused : S.visible[0] || null;
  renderGrid();
  if (S.focused) setFocused(S.focused);
  renderList();
  pushView();
}

function sidebarButtonTitle() {
  const t = $('#app').classList.contains('no-sidebar') ? translate('Kenar çubuğunu göster (⌘B)') : translate('Kenar çubuğunu gizle (⌘B)');
  document.querySelectorAll('.side-toggle').forEach((b) => (b.title = t));
}
document.querySelectorAll('.side-toggle').forEach((b) => (b.onclick = () => commands.toggleSidebar()));
$('#btn-quick').onclick = () => modalNew.show();
$('#btn-temp').onclick = () => temporarySession();
$('#btn-new-2').onclick = () => modalNew.show();
window.addEventListener('resize', () => requestAnimationFrame(() => S.visible.forEach(fitTerm)));
setInterval(() => {
  renderBar();
  renderList();
}, 15000);
setInterval(tickRunningClocks, 1000);

// Starts after every script (layout.js, extras.js) has loaded: the first snapshot may need their functions.
async function boot() {
  captureStaticTexts(document.body); // before anything below changes the page
  if (localStorage.getItem('sidebar') === 'off') $('#app').classList.add('no-sidebar');
  const init = await ork.call('initial');
  applyLanguage(init.lang);
  if (IS_WINDOWS) {
    document.body.classList.add('win32'); // room for Windows' window buttons (styles.css)
    useWindowsNames(document.body);
  }
  sidebarButtonTitle();
  savedUi = init.ui || {};
  if (!init.savedCount) restored = true;
  applySnapshot(await ork.call('snapshot'));
  renderGrid();
  restoreView();
  if (!S.sessions.length) renderBar();
}
window.addEventListener('DOMContentLoaded', boot);
