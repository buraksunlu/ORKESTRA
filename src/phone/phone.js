'use strict';
// The phone app: keeps the session list fresh from the Mac (a Server-Sent Events stream from phoneServer.js),
// draws the list like a messaging app, and switches between the list and one session's chat (chat.js) through
// the address's #fragment. Classic scripts sharing one scope, like the desktop window; uses translate
// (i18n.js) and ICON_PATHS / iconMarkup / setIcon (icons.js, shared with the window).

// The desktop icon set plus the few the phone needs.
Object.assign(ICON_PATHS, {
  back: '<path d="m15 6-6 6 6 6"/>',
  send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  mic: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
});

const app = {
  sessions: [],
  filter: 'all',
  search: '',
  openId: null, // the session whose chat is on screen
  connected: false,
  paired: true,
};

// The list's filter chips: id, label and which states each one keeps.
const FILTERS = [
  { id: 'all', label: () => translate('Hepsi'), states: null },
  { id: 'ask', label: () => translate('Bekleyen'), states: ['ask'] },
  { id: 'running', label: () => translate('Çalışan'), states: ['running'] },
  { id: 'done', label: () => translate('Biten'), states: ['done'] },
];

// ---------------------------------------------------------------- small helpers

function el(tag, className, text) {
  const element = document.createElement(tag);
  if (className) element.className = className;
  if (text !== undefined && text !== null) element.textContent = text;
  return element;
}

function $(selector) {
  return document.querySelector(selector);
}

function sessionById(id) {
  return app.sessions.find((s) => s.id === id) || null;
}

let toastTimer = null;
function showToast(text) {
  const toast = $('#toast');
  toast.textContent = text;
  toast.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (toast.hidden = true), 2600);
}

// "now", "5 min", "3 h", "2 d", as in the window's rows.
function shortAgo(ms) {
  const minutes = Math.floor(Math.max(0, Date.now() - ms) / 60000);
  if (minutes < 1) return translate('şimdi');
  if (minutes < 60) return translate('{minutes} dk', { minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return translate('{hours} sa', { hours });
  return translate('{days} g', { days: Math.floor(hours / 24) });
}

// m:ss (or h:mm:ss) since `ms`, the clock of a working session.
function clock(ms) {
  const seconds = Math.floor(Math.max(0, Date.now() - ms) / 1000);
  const hours = Math.floor(seconds / 3600);
  const minutes = Math.floor((seconds % 3600) / 60);
  const rest = String(seconds % 60).padStart(2, '0');
  if (hours > 0) return `${hours}:${String(minutes).padStart(2, '0')}:${rest}`;
  return `${minutes}:${rest}`;
}

// ---------------------------------------------------------------- talking to the Mac

// Runs one of the window's calls on the Mac (main.js `calls`, the ones the phone is allowed).
async function call(name, ...args) {
  const response = await fetch(`/call/${encodeURIComponent(name)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(args),
  });
  if (response.status === 401) {
    showUnpaired();
    throw new Error('not paired');
  }
  const body = await response.json();
  if (body.error) throw new Error(body.error);
  return body.result;
}

// The stream reconnects by itself after a network drop. It gives up only when the Mac refuses it, which means
// this phone is not paired, or the Mac app is closed; then we ask once which it was and try again later.
function connect() {
  const events = new EventSource('/events');
  events.addEventListener('state', (event) => onState(JSON.parse(event.data)));
  events.onopen = () => setConnected(true);
  events.onerror = () => {
    setConnected(false);
    if (events.readyState !== EventSource.CLOSED) return;
    checkPairing();
    setTimeout(connect, 4000);
  };
}

async function checkPairing() {
  try {
    const response = await fetch('/call/snapshot', { method: 'POST', body: '[]' });
    if (response.status === 401) showUnpaired();
  } catch {} // the Mac is out of reach; the next try will tell
}

function setConnected(connected) {
  app.connected = connected;
  const status = $('#connection');
  if (!status) return;
  status.classList.toggle('off', !connected);
  status.lastChild.textContent = connected ? translate('Mac bağlı') : translate('Bağlantı yok');
}

function onState(snapshot) {
  app.paired = true;
  I18n.setLanguage(snapshot.lang);
  document.documentElement.dataset.theme = (snapshot.prefs && snapshot.prefs.theme) || 'orkestra';
  app.sessions = snapshot.sessions || [];
  renderList();
  if (app.openId) chatOnState();
}

// ---------------------------------------------------------------- screens

// #/s/<id> shows that session's chat, anything else the list. The phone's back gesture goes back in history.
function route() {
  const match = location.hash.match(/^#\/s\/(.+)$/);
  const id = match ? decodeURIComponent(match[1]) : null;
  $('#list-screen').hidden = !!id;
  $('#chat-screen').hidden = !id;
  if (id) openChat(id);
  else closeChat();
}

function showUnpaired() {
  app.paired = false;
  const screen = $('#list-screen');
  screen.textContent = '';
  const box = el('div', 'unpaired');
  box.append(el('div', 'unpaired-title', translate('Bu telefon eşleşmemiş')), el('div', 'unpaired-help', translate("Mac'te Orkestra → Ayarlar → Telefon'daki QR kodunu bu telefonun kamerasıyla okut.")));
  screen.appendChild(box);
}

// ---------------------------------------------------------------- the list

function renderList() {
  if (!app.paired) return;
  const screen = $('#list-screen');
  const keepFocus = document.activeElement && document.activeElement.id === 'search';
  screen.textContent = '';
  screen.append(listHeader(), searchBox(), filterChips(), sessionRows());
  if (keepFocus) $('#search').focus();
}

function listHeader() {
  const header = el('header', 'list-head');
  const status = el('span', `connection${app.connected ? '' : ' off'}`);
  status.id = 'connection';
  status.append(el('span', 'connection-dot'), el('span', '', app.connected ? translate('Mac bağlı') : translate('Bağlantı yok')));
  header.append(el('h1', '', translate('Oturumlar')), status);
  return header;
}

function searchBox() {
  const box = setIcon(el('label', 'search'), 'search');
  const input = el('input');
  input.id = 'search';
  input.type = 'search';
  input.placeholder = translate('Ara');
  input.value = app.search;
  input.oninput = () => {
    app.search = input.value;
    $('#rows').replaceWith(sessionRows());
  };
  box.appendChild(input);
  return box;
}

function filterChips() {
  const chips = el('div', 'chips');
  for (const filter of FILTERS) {
    const chip = el('button', `chip${filter.id === app.filter ? ' sel' : ''}`, filter.label());
    chip.onclick = () => {
      app.filter = filter.id;
      renderList();
    };
    chips.appendChild(chip);
  }
  return chips;
}

function visibleSessions() {
  const filter = FILTERS.find((item) => item.id === app.filter);
  const query = app.search.trim().toLowerCase();
  return app.sessions.filter((s) => {
    if (filter.states && !filter.states.includes(s.state)) return false;
    return !query || s.name.toLowerCase().includes(query);
  });
}

function sessionRows() {
  const rows = el('div', 'rows');
  rows.id = 'rows';
  const sessions = visibleSessions();
  if (!sessions.length) rows.appendChild(el('div', 'empty', translate('Burada oturum yok.')));
  for (const s of sessions) rows.appendChild(sessionRow(s));
  return rows;
}

function sessionRow(s) {
  const row = el('a', `row state-${s.state}`);
  row.href = `#/s/${encodeURIComponent(s.id)}`;
  const body = el('div', 'row-body');
  const top = el('div', 'row-top');
  top.append(el('span', 'row-name', s.name), rowTime(s));
  const bottom = el('div', 'row-bottom');
  bottom.appendChild(el('span', 'row-preview', previewText(s)));
  if (s.state === 'ask') bottom.appendChild(el('span', 'badge', '1'));
  body.append(top, bottom);
  row.append(avatar(s), body);
  return row;
}

// Two letters of the name in a ring of the state's colour.
function avatar(s) {
  const letters = s.name.replace(/[^\p{L}\p{N}]/gu, '').slice(0, 2);
  return el('span', 'avatar', letters.charAt(0).toUpperCase() + letters.charAt(1).toLowerCase());
}

function rowTime(s) {
  if (s.state === 'running') return el('span', 'row-time running', clock(s.since));
  return el('span', 'row-time', shortAgo(s.lastAt || s.since));
}

// The line under the name: what the session waits for, or the last thing Claude said.
function previewText(s) {
  if (s.state === 'ask') return askLine(s);
  if (s.state === 'exited') return translate('kapandı');
  if (s.state === 'running' && !s.lastMsg) return translate('çalışıyor');
  return s.lastMsg || '';
}

function askLine(s) {
  if (s.askKind === 'question') return translate('Soru soruyor');
  if (s.pending && s.pending.tool) return translate('İzin istiyor: {tool}', { tool: s.pending.tool });
  return translate('Senden yanıt bekliyor');
}

// Working sessions' clocks tick every second without waiting for a change from the Mac.
function tickClocks() {
  for (const s of app.sessions) {
    if (s.state !== 'running') continue;
    const time = document.querySelector(`.row[href="#/s/${CSS.escape(encodeURIComponent(s.id))}"] .row-time`);
    if (time) time.textContent = clock(s.since);
  }
  const open = sessionById(app.openId);
  const stateText = document.querySelector('#chat-head .chat-state');
  if (open && open.state === 'running' && stateText) stateText.textContent = stateLine(open); // chat.js
}

window.addEventListener('hashchange', route);
// After every script has run, so chat.js's openChat is there when the address already names a session.
window.addEventListener('DOMContentLoaded', () => {
  renderList();
  route();
  connect();
  setInterval(tickClocks, 1000);
});
