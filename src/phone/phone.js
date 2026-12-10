'use strict';
// The phone app: keeps the session list fresh from the Mac (a Server-Sent Events stream from phoneServer.js),
// draws the list like a messaging app, and switches between the list and one session's chat (chat.js) through
// the address's #fragment. Classic scripts sharing one scope, like the desktop window; uses translate
// (i18n.js) and ICON_PATHS / iconMarkup / setIcon (icons.js, shared with the window).

// The desktop icon set plus the few the phone needs.
Object.assign(ICON_PATHS, {
  back: '<path d="m15 6-6 6 6 6"/>',
  send: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15z"/><path d="M10 21h4"/>',
  bellOff: '<path d="M6 16V11a6 6 0 0 1 9.5-4.9M18 11v5l1.5 2H8"/><path d="M10 21h4M3 3l18 18"/>',
});

const app = {
  sessions: [],
  limits: null, // the 5-hour and 7-day usage windows Claude Code reports
  warnCtx: 50, // context % from which bars turn orange, as in the window (Settings)
  prefs: {}, // the Mac's settings, as the Settings page shows them (settings.js)
  build: null, // the Mac app's build this page came with
  filter: 'all',
  search: '',
  openId: null, // the session whose chat is on screen
  connected: false,
  paired: true,
  projectsFolder: null, // the host's projects folder; set, the list offers its Projects page (projects.js)
  host: 'mac', // 'server' when the app talks to a server without a window
  canClone: false, // the server clones GitHub repositories from the Projects page; the Mac does not
  mac: null, // { connected, since } when the server also shows the Mac's sessions (src/server/macLink.js)
  place: 'all', // the place bar's choice: 'all', 'mac' or 'server'
  serverUrl: null, // on the Mac's own app: the address of a server following the Mac
};

// Where the Mac's own app keeps the following server's address, for offline.html to point to it with the Mac gone.
const SERVER_URL_KEY = 'orkestra-server-url';

// The place bar's parts, shown only when the list holds both the Mac's and the server's sessions.
const PLACES = [
  { id: 'all', label: () => translate('Tümü') },
  { id: 'mac', label: () => 'Mac' },
  { id: 'server', label: () => translate('Sunucu') },
];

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

// "Mac bağlı", or "Sunucu bağlı" on a server without a window (src/server), with the Mac's state when the
// server follows it too.
function connectionText() {
  if (!app.connected) return translate('Bağlantı yok');
  if (app.host !== 'server') return translate('Mac bağlı');
  if (!app.mac) return translate('Sunucu bağlı');
  return app.mac.connected ? translate('Sunucu ve Mac bağlı') : translate('Sunucu bağlı · Mac kapalı');
}

function setConnected(connected) {
  app.connected = connected;
  const status = $('#connection');
  if (!status) return;
  status.classList.toggle('off', !connected);
  status.lastChild.textContent = connectionText();
}

function onState(snapshot) {
  if (reloadForNewBuild(snapshot.build)) return;
  app.paired = true;
  I18n.setLanguage(snapshot.lang);
  app.prefs = snapshot.prefs || {};
  applyPhoneTheme(app.prefs.theme || 'orkestra');
  app.sessions = snapshot.sessions || [];
  app.limits = snapshot.limits || null;
  app.projectsFolder = snapshot.projectsFolder || null;
  app.host = snapshot.host || 'mac';
  app.canClone = !!snapshot.canClone;
  app.mac = snapshot.mac || null;
  app.serverUrl = snapshot.server || null;
  if (app.serverUrl) localStorage.setItem(SERVER_URL_KEY, app.serverUrl);
  if (!app.mac) app.place = 'all';
  if (snapshot.prefs && typeof snapshot.prefs.warnCtx === 'number') app.warnCtx = snapshot.prefs.warnCtx;
  renderList();
  if (app.openId) chatOnState();
  renderSettingsIfOpen(); // settings.js
}

// The Mac's theme on this page, and its background as the colour of the phone's own bar above the page.
function applyPhoneTheme(id) {
  document.documentElement.dataset.theme = id;
  const background = getComputedStyle(document.documentElement).getPropertyValue('--bg').trim();
  document.querySelector('meta[name="theme-color"]').setAttribute('content', background);
}

// The Mac app was updated while this page stayed open (an app on the Home Screen keeps its page for days): its
// files changed with it, so the page loads them again.
function reloadForNewBuild(build) {
  if (!build) return false;
  if (!app.build) app.build = build;
  if (build === app.build) return false;
  location.reload();
  return true;
}

// ---------------------------------------------------------------- screens

// #/s/<id> shows that session's chat, #/projects and #/clone the Projects pages (projects.js), #/settings the
// Settings page (settings.js), anything else the list. The phone's back gesture goes back in history.
function route() {
  const match = location.hash.match(/^#\/s\/(.+)$/);
  const id = match ? decodeURIComponent(match[1]) : null;
  const projectsPage = !id && /^#\/(projects|clone)$/.test(location.hash);
  const settingsPage = location.hash === '#/settings';
  $('#list-screen').hidden = !!id || projectsPage || settingsPage;
  $('#chat-screen').hidden = !id;
  $('#projects-screen').hidden = !projectsPage;
  $('#settings-screen').hidden = !settingsPage;
  if (id) openChat(id);
  else closeChat();
  if (projectsPage) openProjectsPage(location.hash);
  if (settingsPage) renderSettingsPage(); // settings.js
}

function showUnpaired() {
  app.paired = false;
  const screen = $('#list-screen');
  screen.textContent = '';
  const box = el('div', 'unpaired');
  box.append(el('div', 'unpaired-title', translate('Bu telefon eşleşmemiş')), el('div', 'unpaired-help', translate("Mac'te Podium → Ayarlar → Telefon'daki QR kodunu bu telefonun kamerasıyla okut.")));
  screen.appendChild(box);
}

// ---------------------------------------------------------------- the list

// Runs on every new state, every second or two while a session works. The scrolling box of rows stays and only
// its rows are made again: a new box would jump back to the top and stop a scroll under the finger.
function renderList() {
  if (!app.paired) return;
  const keepFocus = document.activeElement && document.activeElement.id === 'search';
  const { top, rows } = listParts();
  top.textContent = '';
  top.append(listHeader());
  if (app.serverUrl && app.host !== 'server') top.appendChild(serverCard());
  if (app.mac) top.appendChild(placeBar());
  top.append(limitsCard(), searchBox(), filterChips());
  if (app.mac && !app.mac.connected) top.appendChild(macBanner());
  fillRows(rows);
  if (keepFocus) $('#search').focus();
}

// The list screen's two parts, the top (title, limits, search, filters) and the rows, made once.
function listParts() {
  const top = $('#list-top');
  const rows = $('#rows');
  if (top && rows) return { top, rows };
  const screen = $('#list-screen');
  screen.textContent = '';
  const newTop = el('div', 'list-top');
  newTop.id = 'list-top';
  const newRows = el('div', 'rows');
  newRows.id = 'rows';
  screen.append(newTop, newRows);
  return { top: newTop, rows: newRows };
}

function listHeader() {
  const header = el('header', 'list-head');
  const status = el('span', `connection${app.connected ? '' : ' off'}`);
  status.id = 'connection';
  status.append(el('span', 'connection-dot'), el('span', '', connectionText()));
  const right = el('div', 'head-right');
  right.append(status, bellButton()); // notify.js
  if (app.projectsFolder) right.append(projectsButton()); // projects.js
  right.append(settingsButton()); // settings.js
  header.append(el('h1', '', translate('Oturumlar')), right);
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
    fillRows($('#rows'));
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
      $('#rows').scrollTop = 0; // another list: from its start
    };
    chips.appendChild(chip);
  }
  return chips;
}

// On the Mac's own app while a server follows the Mac: the server's app shows both, so this one points there.
function serverCard() {
  const card = el('div', 'server-card');
  const open = el('a', 'server-card-open', translate('Sunucu uygulamasını aç'));
  open.href = app.serverUrl;
  open.target = '_blank';
  open.rel = 'noopener';
  card.append(
    el('div', 'server-card-title', translate('Sunucu uygulamasını kullan')),
    el('div', 'server-card-help', translate('Mac ve sunucu oturumları, bildirimler ve yeni oturumda Mac/Sunucu seçimi orada bir arada. Bu ikonu sonra silebilirsin.')),
    open,
  );
  return card;
}

// "Tümü | Mac 10 | Sunucu 1" under the title: which place's sessions the list shows.
function placeBar() {
  const bar = el('div', 'place-bar');
  for (const place of PLACES) bar.appendChild(placeButton(place));
  return bar;
}

// One part of the place bar, with how many sessions are there; the Mac's says so while it cannot be reached.
function placeButton(place) {
  const macGone = place.id === 'mac' && !app.mac.connected;
  const button = el('button', `place${place.id === app.place ? ' sel' : ''}${macGone ? ' off' : ''}`);
  const count = macGone ? translate('kapalı') : String(sessionsAt(place.id).length);
  button.append(el('span', 'place-name', place.label()), el('span', 'place-count', count));
  button.onclick = () => {
    app.place = place.id;
    renderList();
    $('#rows').scrollTop = 0; // another list: from its start
  };
  return button;
}

function sessionsAt(placeId) {
  if (placeId === 'all') return app.sessions;
  return app.sessions.filter((s) => s.place === placeId);
}

// Over the list while the server cannot reach the Mac: the Mac's sessions below are as last seen.
function macBanner() {
  const banner = el('div', 'mac-banner');
  banner.append(
    el('div', 'mac-banner-title', translate("Mac'e ulaşılamıyor · {time}", { time: hhmm(app.mac.since) })),
    el('div', 'mac-banner-help', translate('Mac oturumları, Mac açılınca kaldığı yerden görünür. Sunucudakiler çalışmaya devam ediyor.')),
  );
  return banner;
}

function visibleSessions() {
  const filter = FILTERS.find((item) => item.id === app.filter);
  const query = app.search.trim().toLowerCase();
  const shown = app.sessions.filter((s) => {
    if (filter.states && !filter.states.includes(s.state)) return false;
    if (app.place !== 'all' && s.place !== app.place) return false;
    return !query || s.name.toLowerCase().includes(query);
  });
  return shown.sort(byLastUse);
}

// The session last given a prompt first, as the Mac remembers it (usedAt), so the order stays the same after
// closing the app or restarting the Mac's. A session starting to work does not jump up by itself.
function byLastUse(first, second) {
  return lastUse(second) - lastUse(first) || first.name.localeCompare(second.name);
}

function lastUse(s) {
  return s.usedAt || s.lastAt || 0;
}

function fillRows(rows) {
  const sessions = visibleSessions();
  if (!sessions.length) return rows.replaceChildren(el('div', 'empty', translate('Burada oturum yok.')));
  rows.replaceChildren(...sessions.map(sessionRow));
}

// As the window's rows: the name, then the branch (or what the session waits for), then the context bar with
// the model and what the session has cost.
function sessionRow(s) {
  const row = el('a', `row state-${s.state}${s.offline ? ' offline' : ''}`);
  row.href = `#/s/${encodeURIComponent(s.id)}`;
  const body = el('div', 'row-body');
  const top = el('div', 'row-top');
  top.appendChild(el('span', 'row-name', s.name));
  if (app.mac && s.place) top.appendChild(el('span', `row-place ${s.place}`, s.place === 'mac' ? 'Mac' : translate('Sunucu')));
  top.appendChild(rowTime(s));
  body.append(top, secondLine(s));
  const context = contextLine(s);
  if (context) body.appendChild(context);
  row.append(avatar(s), body);
  return row;
}

function secondLine(s) {
  const line = el('div', 'row-bottom');
  if (s.state === 'ask') {
    line.append(el('span', 'row-ask', askLine(s)), el('span', 'badge', '1'));
    return line;
  }
  const branch = s.git && s.git.branch;
  const place = branch ? setIcon(el('span', 'row-branch'), 'branch', branch) : setIcon(el('span', 'row-branch'), 'folder', folderName(s));
  line.appendChild(place);
  if (s.queue && s.queue.length) line.appendChild(setIcon(el('span', 'row-queue'), 'queue', String(s.queue.length)));
  return line;
}

function folderName(s) {
  return String(s.cwd || '').split('/').filter(Boolean).pop() || '';
}

// The context bar, its percentage, the model's family and the session's cost so far; null before Claude Code
// has reported them. Orange from the warning threshold set on the Mac.
function contextLine(s) {
  const status = s.status || {};
  if (typeof status.ctx !== 'number') return null;
  const line = setIcon(el('div', `context-line${status.ctx >= app.warnCtx ? ' hot' : ''}`), 'context');
  line.append(meter(status.ctx), el('span', 'context-pct', `${status.ctx}%`));
  const family = String(status.model || '').replace(/^Claude\s+/i, '').split(' ')[0];
  if (family) line.appendChild(el('span', 'context-model', family));
  if (typeof status.cost === 'number' && status.cost > 0) line.appendChild(el('span', 'context-cost', money(status.cost)));
  return line;
}

function meter(percent) {
  const track = el('span', 'meter');
  const fill = el('span', 'meter-fill');
  fill.style.width = `${Math.min(100, Math.max(0, percent))}%`;
  track.appendChild(fill);
  return track;
}

// "$12", "$0.42": cents only while they matter.
function money(dollars) {
  return `$${dollars.toFixed(dollars >= 10 ? 0 : 2)}`;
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

function askLine(s) {
  if (s.askKind === 'question') return translate('Soru soruyor');
  if (s.pending && s.pending.tool) return translate('İzin istiyor: {tool}', { tool: s.pending.tool });
  return translate('Senden yanıt bekliyor');
}

// ---------------------------------------------------------------- limits

// The usage windows and the open sessions' cost, as in the window's bottom bar.
function limitsCard() {
  const card = el('div', 'limits');
  card.append(fiveHourLine(), sevenDayLine());
  const cost = app.sessions.reduce((sum, s) => sum + ((s.status && s.status.cost) || 0), 0);
  const total = el('div', 'limit-cost');
  total.append(el('span', 'limit-money', `$${cost.toFixed(2)}`), el('span', 'limit-note', translate(' açık oturumlar')));
  card.appendChild(total);
  return card;
}

function fiveHourLine() {
  const usageWindow = app.limits && app.limits.five_hour;
  if (!usageWindow || typeof usageWindow.used_percentage !== 'number') return el('div', 'limit-note', translate('5 saatlik limit: ilk mesajdan sonra görünür'));
  const resetsAt = usageWindow.resets_at ? usageWindow.resets_at * 1000 : null;
  if (resetsAt && resetsAt <= Date.now()) return limitLine(translate('5 saat'), 0, translate('  ↻ sıfırlandı'));
  return limitLine(translate('5 saat'), Math.floor(usageWindow.used_percentage), resetsAt ? resetText(resetsAt) : '');
}

function sevenDayLine() {
  const usageWindow = app.limits && app.limits.seven_day;
  if (!usageWindow || typeof usageWindow.used_percentage !== 'number') return el('span');
  const resetsAt = usageWindow.resets_at ? usageWindow.resets_at * 1000 : null;
  if (resetsAt && resetsAt <= Date.now()) return limitLine(translate('7 gün'), 0, '');
  const note = resetsAt ? `↻ ${Schedule.resetDayText(resetsAt)} · ${Schedule.daysHoursLeft(resetsAt)}` : '';
  return limitLine(translate('7 gün'), Math.floor(usageWindow.used_percentage), note);
}

// "↻ 19:40 · 2sa 10dk": when the window resets and how long until then.
function resetText(resetsAt) {
  const minutesLeft = Math.max(0, Math.round((resetsAt - Date.now()) / 60000));
  const left = translate('{hours}sa {minutes}dk', { hours: Math.floor(minutesLeft / 60), minutes: minutesLeft % 60 });
  return `↻ ${hhmm(resetsAt)} · ${left}`;
}

function limitLine(label, percent, note) {
  const line = el('div', `limit-line${percent >= 80 ? ' hot' : ''}`);
  line.append(el('span', 'limit-label', label), meter(percent), el('span', 'limit-pct', `${percent}%`), el('span', 'limit-note', note.trim()));
  return line;
}

function hhmm(ms) {
  return new Date(ms).toLocaleTimeString(I18n.locale(), { hour: '2-digit', minute: '2-digit' });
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
  restoreOpenChat(); // chat.js
  route();
  connect();
  setInterval(tickClocks, 1000);
});
