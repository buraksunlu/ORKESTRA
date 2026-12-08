'use strict';
// The Projects pages, the phone's way to a new session (src/main/projects.js): the list header's + opens
// #/projects, the projects in the Mac's ~/Projects or a server's ~/projects, each with its branch, open sessions
// and last commit, and opens a new session in one. On a server, #/clone also clones a GitHub repository into the
// folder, showing git's output as it comes, then opens a session in it. On a server that follows a Mac, a
// "Mac | Sunucu" bar picks where the new session runs. Loaded last; uses app, el, $, call, showToast, shortAgo and
// PLACES from phone.js and setIcon from icons.js.

Object.assign(ICON_PATHS, {
  download: '<path d="M12 3v12M7 10l5 5 5-5M5 21h14"/>',
  link: '<path d="M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7"/><path d="M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7"/>',
});

const CLONE_POLL_MS = 800;

const projectsState = {
  list: null, // [{ name, branch, lastCommitAt, sessions }], null until read
  search: '',
  place: null, // 'mac' or 'server' once picked on the bar
  clone: null, // { id, name, link, state: 'running' | 'done' | 'failed', lines, reason } while a clone is followed
  pollTimer: null,
};

// The list header's + : a new session, through the Projects page.
function projectsButton() {
  const button = setIcon(el('button', 'bell'), 'plus');
  button.setAttribute('aria-label', translate('Yeni oturum'));
  button.onclick = () => (location.hash = '#/projects');
  return button;
}

function openProjectsPage(hash) {
  if (hash === '#/clone') {
    renderClonePage();
    followClone();
    return;
  }
  projectsState.list = null; // the last visit's list may be the other place's: none shows until this one's comes
  renderProjectsPage();
  loadProjects();
}

// A "‹ Oturumlar"-style link at the top of a page.
function pageBack(label, hash) {
  const back = setIcon(el('button', 'page-back'), 'back', label);
  back.onclick = () => (location.hash = hash);
  return back;
}

// ---------------------------------------------------------------- #/projects

// Where the page reads projects and opens sessions: 'mac' or 'server' on a server that follows a Mac, else 'here'.
// The Mac first, the everyday place, unless the list shows only the server's sessions or the Mac is gone.
function projectsPlace() {
  if (!app.mac) return 'here';
  if (!app.mac.connected) return 'server';
  if (projectsState.place) return projectsState.place;
  return app.place === 'server' ? 'server' : 'mac';
}

function renderProjectsPage() {
  const screen = $('#projects-screen');
  screen.textContent = '';
  const onMac = projectsPlace() === 'mac';
  const top = el('div', 'page-top');
  top.appendChild(pageBack(translate('Oturumlar'), ''));
  if (app.canClone && !onMac) {
    const clone = setIcon(el('button', 'page-action'), 'download', translate('Klonla'));
    clone.onclick = () => (location.hash = '#/clone');
    top.appendChild(clone);
  }
  const rows = el('div', 'rows');
  rows.id = 'project-rows';
  screen.append(top, el('h1', 'page-title', translate('Projeler')));
  if (app.mac) screen.appendChild(projectPlaceBar());
  screen.append(projectSearch(), rows);
  fillProjectRows();
}

// "Mac | Sunucu" over the projects: where the new session will run. The Mac's part cannot be picked while it is gone.
function projectPlaceBar() {
  const bar = el('div', 'place-bar');
  for (const place of PLACES) {
    if (place.id !== 'all') bar.appendChild(projectPlaceButton(place));
  }
  return bar;
}

function projectPlaceButton(place) {
  const macGone = place.id === 'mac' && !app.mac.connected;
  const button = el('button', `place${place.id === projectsPlace() ? ' sel' : ''}${macGone ? ' off' : ''}`);
  button.appendChild(el('span', 'place-name', place.label()));
  if (macGone) {
    button.appendChild(el('span', 'place-count', translate('kapalı')));
    button.disabled = true;
  }
  button.onclick = () => {
    projectsState.place = place.id;
    projectsState.list = null;
    renderProjectsPage();
    loadProjects();
  };
  return button;
}

function projectSearch() {
  const box = setIcon(el('label', 'search'), 'search');
  const input = el('input');
  input.type = 'search';
  input.placeholder = translate('Proje ara');
  input.value = projectsState.search;
  input.oninput = () => {
    projectsState.search = input.value;
    fillProjectRows();
  };
  box.appendChild(input);
  return box;
}

async function loadProjects() {
  const place = projectsPlace();
  let list = [];
  try {
    list = await call(place === 'mac' ? 'macProjects' : 'projects');
  } catch {
    showToast(translate('Projeler okunamadı'));
  }
  if (place !== projectsPlace()) return; // the other place was picked meanwhile; its own list is on the way
  projectsState.list = list;
  if (location.hash === '#/projects') fillProjectRows();
}

function fillProjectRows() {
  const rows = $('#project-rows');
  if (!rows) return;
  rows.textContent = '';
  if (!projectsState.list) return;
  const wanted = projectsState.search.trim().toLowerCase();
  const shown = projectsState.list.filter((project) => project.name.toLowerCase().includes(wanted));
  const onMac = projectsPlace() === 'mac';
  const canClone = app.canClone && !onMac;
  if (!projectsState.list.length) rows.appendChild(el('div', 'empty', canClone ? translate('Henüz proje yok. Klonla ile GitHub’dan bir repo ekle.') : translate('Bu klasörde proje yok.')));
  for (const project of shown) rows.appendChild(projectRow(project));
  const folder = onMac ? app.mac.projectsFolder : app.projectsFolder;
  rows.appendChild(el('div', 'project-foot', translate('{folder} klasöründekiler', { folder })));
}

function projectRow(project) {
  const row = el('div', 'project-row');
  const body = el('div', 'row-body');
  body.append(el('div', 'row-name', project.name), el('div', 'project-meta', projectMeta(project)));
  const open = el('button', 'project-open', translate('Aç'));
  open.onclick = () => openSessionIn(project.name, open);
  row.append(el('span', 'project-badge', project.name.slice(0, 2)), body, open);
  return row;
}

// "main · 1 oturum · 3 dk"
function projectMeta(project) {
  const parts = [];
  if (project.branch) parts.push(project.branch);
  parts.push(project.sessions ? translate('{sessionsCount} oturum', { sessionsCount: project.sessions }) : translate('oturum yok'));
  if (project.lastCommitAt) parts.push(shortAgo(project.lastCommitAt));
  return parts.join(' · ');
}

// A new session in the project, then its chat.
async function openSessionIn(name, button) {
  button.disabled = true;
  try {
    const result = await call(projectsPlace() === 'mac' ? 'macOpenProject' : 'openProject', name);
    if (!result.ok) showToast(result.reason);
    else location.hash = `#/s/${encodeURIComponent(result.id)}`;
  } catch {
    showToast(translate('Oturum açılamadı'));
  }
  button.disabled = false;
}

// ---------------------------------------------------------------- #/clone

function renderClonePage() {
  const screen = $('#projects-screen');
  screen.textContent = '';
  const top = el('div', 'page-top');
  top.appendChild(pageBack(translate('Projeler'), '#/projects'));
  const form = el('div', 'clone-form');
  const label = el('label', 'field-label', translate('GitHub linki'));
  const input = el('input', 'field');
  input.id = 'clone-link';
  input.type = 'url';
  input.placeholder = 'github.com/owner/repo';
  input.autocapitalize = 'off';
  input.spellcheck = false;
  input.value = projectsState.clone ? projectsState.clone.link : '';
  label.appendChild(input);
  const output = el('pre', 'clone-output');
  output.id = 'clone-output';
  const action = el('button', 'primary-button');
  action.id = 'clone-action';
  const hint = el('div', 'clone-hint');
  hint.id = 'clone-hint';
  form.append(label, pasteButton(input), output, action, hint);
  screen.append(top, el('h1', 'page-title', translate('Repo klonla')), form);
  drawClone();
}

function pasteButton(input) {
  const paste = setIcon(el('button', 'pill-button'), 'link', translate('Panodan yapıştır'));
  paste.onclick = async () => {
    try {
      input.value = (await navigator.clipboard.readText()).trim();
    } catch {
      showToast(translate('Pano okunamadı'));
    }
  };
  return paste;
}

// The parts of the clone page that follow the clone: the link field, git's output, the button and the line under it.
function drawClone() {
  const clone = projectsState.clone;
  const action = $('#clone-action');
  const output = $('#clone-output');
  const hint = $('#clone-hint');
  if (!action) return;
  const running = !!clone && clone.state === 'running';
  $('#clone-link').disabled = running || (!!clone && clone.state === 'done');
  output.hidden = !clone;
  output.textContent = clone ? clone.lines.join('\n') : '';
  hint.className = `clone-hint${clone && clone.state === 'failed' ? ' failed' : ''}`;
  hint.textContent = cloneHint(clone);
  action.disabled = running;
  if (running) action.textContent = translate('Klonlanıyor…');
  else if (clone && clone.state === 'done') action.textContent = translate('Oturumu aç');
  else action.textContent = translate('Klonla');
  action.onclick = clone && clone.state === 'done' ? openClonedProject : startClone;
}

function cloneHint(clone) {
  if (!clone) return '';
  if (clone.state === 'failed') return translate('Klonlanamadı: {reason}', { reason: clone.reason });
  return `→ ${app.projectsFolder}/${clone.name}`;
}

async function startClone() {
  const link = $('#clone-link').value.trim();
  if (!link) return;
  let result;
  try {
    result = await call('startClone', link);
  } catch {
    showToast(translate('Sunucuya ulaşılamadı'));
    return;
  }
  if (!result.ok) {
    showToast(result.reason);
    return;
  }
  projectsState.clone = { id: result.id, name: result.name, link, state: 'running', lines: [], reason: null };
  drawClone();
  followClone();
}

// Asks the server how the clone goes until it ends, while the clone page is on screen. Leaving the page stops
// asking; the clone itself goes on, and coming back picks it up again.
async function followClone() {
  clearTimeout(projectsState.pollTimer);
  const clone = projectsState.clone;
  if (!clone || clone.state !== 'running' || location.hash !== '#/clone') return;
  try {
    const status = await call('cloneStatus', clone.id);
    if (status.state === 'unknown') Object.assign(clone, { state: 'failed', reason: translate('sunucu klonu unuttu; yeniden dene') });
    else Object.assign(clone, { state: status.state, lines: status.lines, reason: status.reason });
  } catch {} // a dropped connection: the next ask tries again
  drawClone();
  if (clone.state === 'running') projectsState.pollTimer = setTimeout(followClone, CLONE_POLL_MS);
}

async function openClonedProject() {
  const name = projectsState.clone.name;
  projectsState.clone = null;
  projectsState.list = null;
  await openSessionIn(name, $('#clone-action'));
}
