'use strict';
// One session on the phone, drawn as a chat: the user's messages on the right, Claude's on the left, one quiet
// line per tool, and at the end what the session is doing now. The box at the bottom sends a prompt the way
// the window does (sendOrQueue: right away when Claude is free, else into the queue). Loaded after phone.js;
// uses app, el, $, call, sessionById, clock, askLine, money and showToast from it, openSheet / renderSheet /
// closeSheet from sheet.js and openQueue / queueOnState / closeQueue from queue.js.

const CHAT_REFRESH_MS = 3000; // how often the chat is read again while Claude works
const FIRST_ITEMS = 80; // what a chat opens with; "Older messages" asks for OLDER_STEP more each time
const OLDER_STEP = 120;
const chat = {
  items: [],
  limit: FIRST_ITEMS,
  drawnKey: '', // the items drawn last, so a read that brings nothing new leaves the screen (and its scroll) alone
  seenAt: null, // the session's lastAt and state when the chat was last read, to skip needless reads
  timer: null,
  loading: false,
};
// Unsent text per session and the chat that was open, kept in the phone's own storage so that closing and
// opening the app (which starts it again from scratch) brings back the same chat with the same text.
const DRAFTS_KEY = 'orkestra.drafts';
const OPEN_CHAT_KEY = 'orkestra.openChat';
const drafts = {
  get: (id) => storedDrafts()[id] || '',
  set: (id, text) => {
    const all = storedDrafts();
    if (text) all[id] = text;
    else delete all[id];
    localStorage.setItem(DRAFTS_KEY, JSON.stringify(all));
  },
  delete: (id) => drafts.set(id, ''),
};

function storedDrafts() {
  try {
    return JSON.parse(localStorage.getItem(DRAFTS_KEY)) || {};
  } catch {
    return {};
  }
}

// Called before the first route (phone.js): an app opened at its start address goes back to the chat that
// was open when it was closed. Going back to the list forgets it (closeChat).
function restoreOpenChat() {
  const id = localStorage.getItem(OPEN_CHAT_KEY);
  if (id && !location.hash) history.replaceState(null, '', `#/s/${encodeURIComponent(id)}`);
}

// ---------------------------------------------------------------- opening and closing

function openChat(id) {
  localStorage.setItem(OPEN_CHAT_KEY, id);
  if (app.openId !== id) {
    app.openId = id;
    chat.items = [];
    chat.limit = FIRST_ITEMS;
    chat.drawnKey = '';
    chat.seenAt = null;
    renderChat();
  }
  loadChat();
  clearInterval(chat.timer);
  chat.timer = setInterval(refreshWhileWorking, CHAT_REFRESH_MS);
}

function closeChat() {
  if (app.openId) drafts.set(app.openId, composerText());
  localStorage.removeItem(OPEN_CHAT_KEY);
  app.openId = null;
  closeSheet();
  closeQueue();
  stopVoice(true); // recorder.js
  clearInterval(chat.timer);
  chat.timer = null;
}

// A new session list came: draw the header and the live part again, and read the chat when it moved on.
function chatOnState() {
  const s = sessionById(app.openId);
  if (!s && app.sessions.length) location.hash = ''; // the remembered chat was closed on the Mac meanwhile
  if (!s) return;
  renderChatHead(s);
  renderLiveEnd(s);
  renderSheet();
  queueOnState();
  const input = $('#composer-input');
  if (input) input.placeholder = translate('Prompt yaz…'); // the language arrives with the first list
  if (chat.seenAt !== seenKey(s)) loadChat();
}

function seenKey(s) {
  return `${s.lastAt}|${s.state}`;
}

function refreshWhileWorking() {
  const s = sessionById(app.openId);
  if (s && s.state === 'running') loadChat();
}

async function loadChat() {
  const s = sessionById(app.openId);
  if (!s || chat.loading) return;
  chat.loading = true;
  chat.seenAt = seenKey(s);
  try {
    const items = await call('chat', s.id, chat.limit);
    const key = JSON.stringify(items);
    if (key !== chat.drawnKey) {
      chat.items = items;
      chat.drawnKey = key;
      renderMessages();
    }
  } catch {} // the next change or tick tries again
  chat.loading = false;
}

async function loadOlder(button) {
  button.disabled = true;
  button.textContent = translate('Yükleniyor…');
  chat.limit += OLDER_STEP;
  await loadChat();
  if (!button.isConnected) return; // drawn again with the older messages
  // Nothing new came, so the list was not drawn again: there is nothing older to show.
  if (chat.items.length < chat.limit) button.remove();
  button.disabled = false;
  button.textContent = translate('Daha eski mesajlar');
}

// ---------------------------------------------------------------- drawing

function renderChat() {
  const screen = $('#chat-screen');
  screen.textContent = '';
  const head = el('header', 'chat-head');
  head.id = 'chat-head';
  const context = el('button', 'chat-model');
  context.id = 'chat-model';
  context.onclick = openSheet;
  const messages = el('div', 'messages');
  messages.id = 'messages';
  screen.append(head, context, messages, composer());
  const s = sessionById(app.openId);
  if (s) renderChatHead(s);
  renderMessages();
}

function renderChatHead(s) {
  const head = $('#chat-head');
  head.textContent = '';
  const back = setIcon(el('button', 'icon-button'), 'back');
  back.setAttribute('aria-label', translate('Geri'));
  back.onclick = () => (location.hash = '');
  const title = el('div', 'chat-title');
  title.append(el('div', 'chat-name', s.name), el('div', `chat-state state-${s.state}`, stateLine(s)));
  const queue = setIcon(el('button', `queue-button${s.queue.length ? ' has' : ''}`), 'queue', s.queue.length ? String(s.queue.length) : '');
  queue.setAttribute('aria-label', translate('Kuyruk'));
  queue.onclick = openQueue;
  head.append(back, title, queue);
  const ring = contextRing(s);
  if (ring) head.appendChild(ring);
  renderModelStrip(s);
}

// How full the context is, as a ring with the number in it: green, yellow from the warning level the window's
// Settings set, red from 80% (or from the warning level, if that is higher). A tap opens the panel with /compact.
function contextRing(s) {
  const percent = s.status && s.status.ctx;
  if (typeof percent !== 'number') return null;
  const ring = el('button', `context-ring ${contextLevel(percent)}`);
  ring.setAttribute('aria-label', translate('Context: %{percent}', { percent }));
  ring.onclick = openSheet;
  const filled = Math.min(100, Math.max(0, percent));
  // r = 15.9155 makes the circle exactly 100 long, so the dash is the percentage itself.
  ring.innerHTML = `<svg viewBox="0 0 36 36" aria-hidden="true"><circle class="ring-track" cx="18" cy="18" r="15.9155"/><circle class="ring-fill" cx="18" cy="18" r="15.9155" stroke-dasharray="${filled} 100"/></svg>`;
  ring.appendChild(el('span', 'ring-percent', String(percent)));
  return ring;
}

function contextLevel(percent) {
  if (percent >= Math.max(80, app.warnCtx)) return 'red';
  if (percent >= app.warnCtx) return 'yellow';
  return 'green';
}

// Under the header: the model with its version, the effort and the session's cost; a tap opens the model panel.
function renderModelStrip(s) {
  const strip = $('#chat-model');
  if (!strip) return;
  strip.textContent = '';
  const status = s.status || {};
  const model = String(status.model || s.model || translate('Model')).replace(/^Claude\s+/i, '');
  const effort = s.effort || status.effort || translate('varsayılan');
  strip.append(el('span', 'strip-model', model), el('span', 'strip-effort', `effort ${effort}`));
  if (typeof status.cost === 'number' && status.cost > 0) strip.appendChild(el('span', 'strip-cost', money(status.cost))); // phone.js
  strip.appendChild(setIcon(el('span', 'strip-open'), 'chevronDown'));
}

function stateLine(s) {
  if (s.state === 'running') return translate('çalışıyor · {clock}', { clock: clock(s.since) });
  if (s.state === 'ask') return askLine(s);
  if (s.state === 'done') return translate('bitti');
  if (s.state === 'exited') return translate('kapandı');
  return translate('boşta');
}

// The model Claude Code reports in its status line, else the one the session was opened with.
function modelText(s) {
  const reported = (s.status && s.status.model) || s.model || '';
  const family = ['fable', 'opus', 'sonnet', 'haiku'].find((name) => reported.toLowerCase().includes(name));
  const name = family ? family.charAt(0).toUpperCase() + family.slice(1) : translate('Model');
  return s.effort ? `${name} · ${s.effort}` : name;
}

// Drawn again only when the messages changed. Someone at the bottom stays at the bottom; someone reading further
// up keeps the same message in the same place, though new ones came below or older ones above.
function renderMessages() {
  const box = $('#messages');
  if (!box) return;
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 80;
  const anchor = nearBottom ? null : visibleAnchor(box);
  box.textContent = '';
  if (chat.items.length >= chat.limit) box.appendChild(olderButton());
  if (!chat.items.length) box.appendChild(el('div', 'empty', translate('Henüz mesaj yok.')));
  for (const item of chat.items) box.appendChild(messageElement(item));
  box.appendChild(el('div', 'live-end'));
  const s = sessionById(app.openId);
  if (s) renderLiveEnd(s);
  if (anchor && box.dataset.scrolled) restoreAnchor(box, anchor);
  else box.scrollTop = box.scrollHeight;
  box.dataset.scrolled = '1';
}

// The first message showing at the top of the box, and how far below the box's top it sits.
function visibleAnchor(box) {
  const top = box.getBoundingClientRect().top;
  for (const child of box.children) {
    if (!child.dataset.key) continue;
    const rect = child.getBoundingClientRect();
    if (rect.bottom > top) return { key: child.dataset.key, offset: rect.top - top };
  }
  return null;
}

function restoreAnchor(box, anchor) {
  const same = [...box.children].find((child) => child.dataset.key === anchor.key);
  if (!same) return;
  box.scrollTop += same.getBoundingClientRect().top - box.getBoundingClientRect().top - anchor.offset;
}

function olderButton() {
  const button = el('button', 'older', translate('Daha eski mesajlar'));
  button.onclick = () => loadOlder(button);
  return button;
}

// Which message an element shows, the same across reads: its time, kind and the start of its text.
function itemKey(item) {
  return `${item.at}|${item.kind}|${item.text.slice(0, 40)}`;
}

function messageElement(item) {
  const element = messageView(item);
  element.dataset.key = itemKey(item);
  return element;
}

function messageView(item) {
  if (item.kind === 'tool') return el('div', 'tool-line', item.text);
  if (item.kind !== 'claude') return el('div', `bubble ${item.kind}`, item.text);
  const bubble = el('div', 'bubble claude rich');
  bubble.appendChild(markdownElement(item.text)); // markdown.js
  return bubble;
}

// The end of the chat: a "working" bubble, the question Claude waits on, and how many prompts are queued.
function renderLiveEnd(s) {
  const end = document.querySelector('#messages .live-end');
  if (!end) return;
  const card = s.state === 'ask' ? askCard(s) : null; // before the end is emptied: a question card is kept as it is
  end.textContent = '';
  if (s.state === 'running') end.appendChild(el('div', 'working', translate('çalışıyor')));
  if (card) end.appendChild(card);
  if (s.queue && s.queue.length) {
    const queued = el('button', 'queued', translate('Kuyrukta {count} mesaj', { count: s.queue.length }));
    queued.onclick = openQueue;
    end.appendChild(queued);
  }
}

// Claude's multiple-choice question gets its options to pick from (questionCard.js); the same question keeps its
// card, so what was already ticked stays while the chat is drawn again.
let shownQuestion = { key: null, card: null };

function askCard(s) {
  if (s.question) return questionAskCard(s);
  const card = el('div', 'ask-card');
  card.appendChild(el('div', 'ask-title', askLine(s)));
  if (s.pending && s.pending.text) card.appendChild(el('div', 'ask-detail', s.pending.text));
  if (s.askKind === 'permission') card.appendChild(answerButtons(s));
  return card;
}

function questionAskCard(s) {
  const key = `${s.id}|${JSON.stringify(s.question)}`;
  if (shownQuestion.key === key) return shownQuestion.card;
  const card = el('div', 'ask-card');
  card.appendChild(el('div', 'ask-title', translate('Claude bir soru soruyor')));
  card.appendChild(questionCard(s.question, (picked) => answerQuestion(s.id, picked, card)));
  shownQuestion = { key, card };
  return card;
}

async function answerQuestion(id, picked, card) {
  try {
    const result = await call('answerClaudeQuestion', id, picked);
    if (result && result.ok) return;
    showToast((result && result.reason) || translate('Cevap gönderilemedi.'));
  } catch (error) {
    showToast(translate('Cevap gönderilemedi.'));
  }
  card.querySelector('.askq-send').disabled = false;
}

// Allow / Deny go through the Mac's window, which presses the key only when it sees Claude Code's permission
// dialog on the terminal screen (main.js answerPermission). The card goes when the session moves on; if it is
// still there a few seconds later, the window did not find the dialog.
function answerButtons(s) {
  const row = el('div', 'ask-buttons');
  const allow = el('button', 'ask-allow', translate('Onayla'));
  const deny = el('button', 'ask-deny', translate('Reddet'));
  const answer = async (allowed) => {
    allow.disabled = true;
    deny.disabled = true;
    await call('answerPermission', s.id, allowed);
    setTimeout(() => checkAnswered(s.id), 4000);
  };
  allow.onclick = () => answer(true);
  deny.onclick = () => answer(false);
  row.append(allow, deny);
  return row;
}

function checkAnswered(id) {
  const s = sessionById(id);
  if (!s || s.state !== 'ask') return;
  showToast(translate("İzin penceresi Mac'in ekranında bulunamadı; Mac'ten cevapla."));
  if (app.openId === id) renderLiveEnd(s); // buttons back on
}

// ---------------------------------------------------------------- the box at the bottom

// The box, with the mic while it is empty and the send button once it holds text, as in messaging apps.
// recorder.js's strip takes the box's place while a voice message is recorded.
function composer() {
  const bar = el('form', 'composer');
  const input = el('textarea', 'composer-input');
  input.id = 'composer-input';
  input.rows = 1;
  input.placeholder = translate('Prompt yaz…');
  input.value = drafts.get(app.openId) || '';
  input.oninput = () => {
    drafts.set(app.openId, input.value); // at once: the app may be closed without leaving the chat
    growInput(input);
    updateComposerButtons();
  };
  const mic = setIcon(el('button', 'mic-button'), 'mic');
  mic.id = 'mic-button';
  mic.type = 'button';
  mic.setAttribute('aria-label', translate('Sesli mesaj'));
  mic.onclick = startVoice; // recorder.js
  const queueAdd = setIcon(el('button', 'queue-add-button'), 'queue');
  queueAdd.id = 'queue-add-button';
  queueAdd.type = 'button';
  queueAdd.setAttribute('aria-label', translate('Kuyruğa ekle'));
  queueAdd.onclick = queuePrompt;
  const send = setIcon(el('button', 'send-button'), 'send');
  send.id = 'send-button';
  send.type = 'submit';
  send.setAttribute('aria-label', translate('Gönder'));
  bar.onsubmit = (event) => {
    event.preventDefault();
    sendPrompt();
  };
  bar.append(input, mic, queueAdd, send, recordingStrip());
  setTimeout(updateComposerButtons); // once the bar is on the page
  return bar;
}

function updateComposerButtons() {
  const hasText = composerText().trim() !== '';
  const mic = $('#mic-button');
  const send = $('#send-button');
  const queueAdd = $('#queue-add-button');
  if (mic) mic.hidden = hasText;
  if (send) send.hidden = !hasText;
  if (queueAdd) queueAdd.hidden = !hasText;
}

// The box's text to the end of the queue instead of now; the window sends it when its turn comes.
async function queuePrompt() {
  const input = $('#composer-input');
  const text = input.value.trim();
  if (!text || !app.openId) return;
  const added = await call('enqueue', app.openId, text, false, null, null);
  if (!added) return showToast(translate('Eklenemedi.'));
  input.value = '';
  growInput(input);
  updateComposerButtons();
  drafts.delete(app.openId);
  const s = sessionById(app.openId);
  showToast(translate('Kuyruğa eklendi ({position}. sıra)', { position: s ? s.queue.length + 1 : 1 }));
}

function composerText() {
  const input = $('#composer-input');
  return input ? input.value : '';
}

// Grows with the text up to about six lines, then scrolls inside.
function growInput(input) {
  input.style.height = 'auto';
  input.style.height = `${Math.min(input.scrollHeight, 150)}px`;
}

async function sendPrompt() {
  const input = $('#composer-input');
  const text = input.value.trim();
  if (!text || !app.openId) return;
  input.value = '';
  growInput(input);
  updateComposerButtons();
  drafts.delete(app.openId);
  try {
    const result = await call('sendOrQueue', app.openId, text, false);
    if (!result.ok) throw new Error(result.reason);
    if (result.queued) showToast(translate('Kuyruğa eklendi ({position}. sıra)', { position: result.position }));
    loadChat();
  } catch (error) {
    input.value = text; // nothing is lost when sending fails
    updateComposerButtons();
    showToast(error.message);
  }
}
