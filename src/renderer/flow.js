'use strict';
// Loaded after app.js and extras.js. Things that keep work moving without the user at the keyboard:
//   - per-session queue: messages sent one by one, each when the previous turn is finished
//   - continue after a usage limit (main puts a "continue" at the head of the queue, due after the reset)
//   - compact button in every terminal pane, with a context warning threshold
//   - search across every conversation (⌘⇧F)

const hhmm = (ms) => new Date(ms).toLocaleTimeString(I18n.locale(), { hour: '2-digit', minute: '2-digit' });

// ------------------------------------------------------------------ queue loop
// Runs in the page because only the page can see whether the prompt box has unsent text in it.

const queueInFlight = new Map(); // session id -> time a send was asked

function queueDue(s, now = Date.now()) {
  const q = s.queue && s.queue[0];
  return !!q && !s.queuePaused && (!q.notBefore || q.notBefore <= now);
}

setInterval(async () => {
  const now = Date.now();
  for (const s of S.sessions) {
    if (remoteDue(s)) continue; // a Remote Control switch asked for during the turn goes first (app.js)
    if (!s.alive || !s.queue || !s.queue.length) continue;
    if (s.state !== 'done' && s.state !== 'idle') continue;
    if (s.rcBusy) continue; // its /remote-control command is being typed
    if (!queueDue(s, now)) continue;
    if (queueInFlight.get(s.id) > now - 2500) continue;
    if (promptDraft(s.id)) continue; // never append to what the user is typing
    if (queueBeingEdited(s.id)) continue; // a job whose text is being changed must not go out half-edited
    queueInFlight.set(s.id, now);
    const r = await ork.call('sendQueued', s.id, false);
    if (r && r.ok && r.item && r.item.kind === 'resume') toast(translate('▶ {name}: limit sıfırlandı, devam ediyor', { name: s.name }), 4000);
  }
}, 1500);

// ------------------------------------------------------------------ queue popover

// Unsent text in each session's queue box. Kept apart from the popover, which is thrown away
// whenever it closes (a click on another pane) or re-renders; survives restarts too.
const queueDrafts = new Map(Object.entries(JSON.parse(localStorage.getItem('queueDrafts') || '{}')));
function setQueueDraft(id, text) {
  if (text) queueDrafts.set(id, text);
  else queueDrafts.delete(id);
  localStorage.setItem('queueDrafts', JSON.stringify(Object.fromEntries(queueDrafts)));
}

// Read from the page rather than kept in a variable, so a queue window closed in any way never leaves it stuck.
function queueBeingEdited(id) {
  const pop = document.querySelector('.queue-pop');
  return !!pop && pop.dataset.queueFor === id && !!pop.querySelector('.q-edit');
}

// ⌘V in a queue text box reaches the box itself, not the app menu: the browser pastes text on its own but has
// nowhere to put an image. A screenshot is saved like a dropped file and its path typed in instead, so Claude
// attaches it when the job is sent.
async function pasteImageIntoQueue(event, selector) {
  const image = clipboardImage(event.clipboardData);
  if (!image) return;
  event.preventDefault();
  const bytes = new Uint8Array(await image.arrayBuffer());
  const imagePath = await ork.call('saveDrop', 'pano.png', bytes).catch(() => null);
  if (!imagePath) return toast(translate('Panodaki görsel okunamadı.'));
  insertImagePath(selector, imagePath);
}

// The pasted image, or null when the paste carries text (text wins, as in a terminal) or no image.
function clipboardImage(clipboardData) {
  if (!clipboardData || clipboardData.getData('text/plain')) return null;
  for (const item of clipboardData.items) {
    if (item.kind === 'file' && item.type.startsWith('image/')) return item.getAsFile();
  }
  return null;
}

// The queue text box that has the focus, with its caret, so a re-render can put both back.
function focusedQueueBox(box) {
  const active = document.activeElement;
  if (!active || !box.contains(active)) return null;
  const className = ['q-input', 'q-edit', 'q-new-time', 'q-item-time'].find((name) => active.classList.contains(name));
  if (!className) return null;
  return { className, start: active.selectionStart, end: active.selectionEnd, scrollTop: active.scrollTop };
}

function restoreQueueFocus(box, saved) {
  if (!saved) return;
  const again = box.querySelector(`.${saved.className}`);
  if (!again) return;
  again.focus();
  if (saved.start !== null) again.setSelectionRange(saved.start, saved.end); // a time box has no caret
  if (saved.scrollTop) again.scrollTop = saved.scrollTop;
}

// The height the user dragged a queue text box to, per kind of box ('q-input', 'q-edit'). Kept because the
// queue window is rebuilt on every state update, which would otherwise shrink the box back while typing.
const queueBoxHeights = JSON.parse(localStorage.getItem('queueBoxHeights') || '{}');

function keepQueueBoxHeight(textarea, kind) {
  // As the smallest height, so the box still grows when the text outgrows it.
  if (queueBoxHeights[kind]) textarea.style.minHeight = `${queueBoxHeights[kind]}px`;
  // Dragging the corner ends with a mouseup on the box; a plain click leaves the height as it was.
  textarea.addEventListener('mouseup', () => {
    const height = textarea.offsetHeight;
    if (!textarea.style.height || height === queueBoxHeights[kind]) return;
    queueBoxHeights[kind] = height;
    localStorage.setItem('queueBoxHeights', JSON.stringify(queueBoxHeights));
  });
}

// ---- when a job goes out: as soon as its turn comes, at a clock time, or after the usage limit resets

// "15:00": the clock time an hour from now, rounded down to the hour, as a time box wants it (24-hour).
function nextFullHour() {
  const hour = (new Date().getHours() + 1) % 24;
  return `${String(hour).padStart(2, '0')}:00`;
}

// A job's current timing as a picker choice. `mode` is 'now', 'clock' or 'reset'; `day` ('2026-12-10') goes with
// a clock time, and empty means the next time the clock shows it.
function choiceFor(item) {
  if (item && item.notBefore && item.notBefore > Date.now()) {
    const time = new Date(item.notBefore);
    return { mode: 'clock', clock: `${String(time.getHours()).padStart(2, '0')}:${String(time.getMinutes()).padStart(2, '0')}`, day: Schedule.dayOf(item.notBefore) };
  }
  return { mode: 'now', clock: nextFullHour(), day: '' };
}

// The send time a choice stands for: { time } (null time: no waiting), or { error } when it cannot be worked out.
function choiceTime(choice) {
  if (choice.mode === 'clock') {
    const time = Schedule.atDayClock(choice.day, choice.clock);
    if (time) return { time };
    return { error: choice.day ? translate('Gelecekte bir gün ve saat seç.') : translate('Geçerli bir saat seç.') };
  }
  if (choice.mode === 'reset') {
    const time = Schedule.afterReset(S.limits);
    if (!time) return { error: translate('Limitin bir sonraki sıfırlanma saati henüz bilinmiyor.') };
    return { time };
  }
  return { time: null };
}

// Three choices side by side, each with a line under its name that says what it does, and for "Saatte" a day and
// a time box under them. Changes `choice` in place; `onChange` redraws what depends on it.
// `timeClass` tells this picker's time box apart from the other one's when the window is redrawn.
// `onTimeSet`, when given, runs once a new clock time has been picked (job settings save it right away).
function whenPicker(choice, onChange, timeClass, onTimeSet) {
  const row = el('div', 'q-when');
  const resetAt = Schedule.afterReset(S.limits);
  const resetHint = resetAt ? translate('sıfırlanınca, {time}', { time: hhmm(resetAt) }) : translate('sıfırlanma saati henüz bilinmiyor');
  const options = [
    ['now', translate('Sırayla'), translate('önceki iş bitince')],
    ['clock', translate('Saatte'), translate('gün ve saat seç')],
    ['reset', translate('Limit sonrası'), resetHint],
  ];
  row.appendChild(segmentedControl(options, choice.mode, (mode) => (choice.mode = mode), onChange));
  if (choice.mode === 'clock') row.appendChild(dayAndClock(choice, timeClass, onTimeSet));
  return row;
}

function dayAndClock(choice, timeClass, onTimeSet) {
  const line = el('div', 'q-when-at');
  line.append(dayInput(choice, timeClass, onTimeSet), clockInput(choice, timeClass, onTimeSet));
  return line;
}

// One row of joined buttons, one of them lit. Options are [value, text] or [value, text, hint]: with hints the
// buttons become cards, the hint in small type under the text. `pick` stores the chosen value, then `onChange` runs.
function segmentedControl(options, current, pick, onChange) {
  const withHints = options.some((option) => option.length > 2);
  const control = el('div', withHints ? 'q-cards' : 'seg-ctl q-seg');
  for (const [value, text, hint] of options) {
    const button = el('button', current === value ? 'sel' : '');
    button.appendChild(el('span', 'q-card-name', text));
    if (hint) button.appendChild(el('span', 'q-card-hint', hint));
    button.onclick = (e) => {
      e.stopPropagation();
      pick(value);
      onChange();
    };
    control.appendChild(button);
  }
  return control;
}

// The day for a clock time, from today on. Left empty, the job goes the next time the clock shows its time.
function dayInput(choice, timeClass, onTimeSet) {
  const input = el('input', `input q-when-day ${timeClass}-day`);
  input.type = 'date';
  input.min = Schedule.dayOf(Date.now());
  input.value = choice.day || '';
  input.title = translate('Gün: boş bırakılırsa saatin bir sonraki gelişi');
  input.oninput = () => {
    choice.day = input.value;
  };
  if (onTimeSet) input.onchange = onTimeSet;
  return input;
}

function clockInput(choice, timeClass, onTimeSet) {
  const input = el('input', `input q-when-time ${timeClass}`);
  input.type = 'time';
  input.value = choice.clock;
  input.oninput = () => {
    choice.clock = input.value;
  };
  if (onTimeSet) input.onchange = onTimeSet;
  return input;
}

// ---- a waiting job's settings (⚙): timing, model and effort, /clear or /compact before it, pause after it

// A job's settings as the ⚙ panel edits them. An empty model or effort means "leave the session's as it is".
function settingsFor(item) {
  return {
    when: choiceFor(item),
    model: item.model || null,
    effort: item.effort || null,
    before: item.before || null,
    pauseAfter: !!item.pauseAfter,
  };
}

// The panel under a job. Every change is saved at once: `onChange` redraws and saves, `onTimeSet` only saves
// (redrawing would take the focus out of the time box being typed in).
// `withWhen: false` leaves the timing out, for the new job box whose timing is already on its own row.
function jobSettingsPanel(settings, onChange, onTimeSet, { withWhen = true } = {}) {
  const panel = el('div', 'q-settings');
  if (withWhen) panel.appendChild(jobSettingRow(translate('Ne zaman'), whenPicker(settings.when, onChange, 'q-item-time', onTimeSet)));

  const models = [[null, translate('Model aynı kalsın')], ...modelChoices().filter((m) => m.alias).map((m) => [m.alias, m.label])];
  const efforts = [[null, translate('Effort aynı kalsın')], ...EFFORTS.filter(Boolean).map((effort) => [effort, `effort: ${effort}`])];
  const modelAndEffort = el('div', 'q-selects');
  modelAndEffort.append(
    selectBox(models, settings.model, (value) => (settings.model = value), onChange),
    selectBox(efforts, settings.effort, (value) => (settings.effort = value), onChange),
  );
  panel.appendChild(jobSettingRow(translate('Model'), modelAndEffort));

  const befores = [[null, '—'], ['clear', '/clear'], ['compact', '/compact']];
  panel.appendChild(jobSettingRow(translate('Önce'), segmentedControl(befores, settings.before, (value) => (settings.before = value), onChange)));
  panel.appendChild(jobSettingRow('', pauseAfterBox(settings, onChange)));
  return panel;
}

// The settings button under the new job box: shows or hides its settings; lit while they differ from the plain
// defaults. It names what is in there, so it is clear without opening it.
function newJobGear(newJob, changed, onChange) {
  const gear = el('button', `q-text-btn q-gear${newJob.open || changed ? ' on' : ''}`, translate('⚙ Model, /clear, duraklat…'));
  gear.title = translate('Bu işin ayarları: model, effort, önce /clear ya da /compact, sonra duraklat');
  gear.onclick = (e) => {
    e.stopPropagation();
    newJob.open = !newJob.open;
    onChange();
  };
  return gear;
}

// A short label on the left and its control on the right, so every setting lines up.
function jobSettingRow(label, control) {
  const row = el('div', 'q-set-row');
  row.append(el('span', 'q-set-label', label), control);
  return row;
}

// A drop-down list. Options are [value, text] pairs; a null value is stored as '' in the list itself.
function selectBox(options, current, pick, onChange) {
  const select = el('select', 'input q-select');
  for (const [value, text] of options) {
    const option = el('option', '', text);
    option.value = value || '';
    select.appendChild(option);
  }
  select.value = current || '';
  select.onchange = () => {
    pick(select.value || null);
    onChange();
  };
  return select;
}

function pauseAfterBox(settings, onChange) {
  const label = el('label', 'q-set-check');
  const box = el('input');
  box.type = 'checkbox';
  box.checked = settings.pauseAfter;
  box.onchange = () => {
    settings.pauseAfter = box.checked;
    onChange();
  };
  label.append(box, document.createTextNode(translate('Bu iş gidince kuyruğu duraklat')));
  return label;
}

// Short marks for what a job will do besides sending its text, shown under it.
function jobBadges(item) {
  const badges = [];
  if (item.model || item.effort) badges.push(`🤖 ${[item.model && modelLabel(item.model), item.effort].filter(Boolean).join(' · ')}`);
  if (item.before) badges.push(translate('önce {command}', { command: `/${item.before}` }));
  if (item.pauseAfter) badges.push(translate('⏸ sonra duraklat'));
  return badges;
}

// ---- drag and drop inside the queue window

let queueDragFrom = null; // index of the job being dragged
const QUEUE_DRAG_TYPE = 'application/x-orkestra-queue'; // its own type, so panes and text boxes ignore it

// Makes a job row draggable; dropping on the top half of a row puts the job before it, the bottom half after.
// `onMove(fromIndex, toIndex)` runs on the row dropped on: the dragged job's old place, and its new place in
// the list once it has been taken out.
function queueDragHandlers(row, index, onMove) {
  row.draggable = true;
  row.ondragstart = (e) => {
    queueDragFrom = index;
    e.dataTransfer.setData(QUEUE_DRAG_TYPE, String(index));
    e.dataTransfer.effectAllowed = 'move';
    row.classList.add('dragging');
  };
  row.ondragend = () => {
    queueDragFrom = null;
    row.classList.remove('dragging');
  };
  row.ondragover = (e) => {
    if (queueDragFrom === null) return;
    e.preventDefault();
    const before = dropsBefore(row, e);
    row.classList.toggle('drop-before', before);
    row.classList.toggle('drop-after', !before);
  };
  row.ondragleave = () => row.classList.remove('drop-before', 'drop-after');
  row.ondrop = (e) => {
    row.classList.remove('drop-before', 'drop-after');
    if (queueDragFrom === null) return;
    e.preventDefault();
    let toIndex = dropsBefore(row, e) ? index : index + 1;
    if (queueDragFrom < toIndex) toIndex -= 1; // the job's own old place closes up first
    if (toIndex !== queueDragFrom) onMove(queueDragFrom, toIndex);
  };
}

function dropsBefore(row, e) {
  const rect = row.getBoundingClientRect();
  return e.clientY < rect.top + rect.height / 2;
}

// Top line of the queue window: its name, how many jobs wait, pause / resume in words, and the how-it-works tip.
function queueHeader(id, s) {
  const header = el('div', 'q-head');
  header.appendChild(el('span', 'q-head-title', translate('Kuyruk · {name}', { name: s.name })));
  if (s.queue.length) header.appendChild(el('span', 'q-count', translate('{count} bekliyor', { count: s.queue.length })));
  const pause = el('button', `q-text-btn${s.queuePaused ? ' on' : ''}`, s.queuePaused ? translate('▶ Kuyruğu sürdür') : translate('⏸ Kuyruğu duraklat'));
  pause.onclick = (e) => {
    e.stopPropagation();
    ork.call('pauseQueue', id, !s.queuePaused);
  };
  const help = el('span', 'q-help', '?');
  help.title = translate('Enter ya da "Ekle" ile eklenir. Claude bir işi bitirince (yeşil) sıradaki kendiliğinden gider; izin beklerken ya da terminalin yazı kutusunda metin varken beklenir.');
  header.append(pause, help);
  return header;
}

// The small line under a job: when it goes and what it does besides sending its text. Null when there is nothing to say.
function jobMeta(item, index, paused) {
  const parts = [];
  if (item.kind === 'resume') parts.push(el('span', 'o', translate('⏰ {time} sonrası · limit sonrası devam', { time: hhmm(item.notBefore) })));
  else if (item.notBefore && item.notBefore > Date.now()) parts.push(el('span', 'o', `⏰ ${Schedule.whenText(item.notBefore)}`));
  else if (index === 0) parts.push(el('span', 'muted', paused ? translate('duraklatıldı') : translate('sıradaki')));
  for (const badge of jobBadges(item)) parts.push(el('span', 'q-badge', badge));
  if (!parts.length) return null;
  const meta = el('div', 'q-meta');
  meta.append(...parts);
  return meta;
}

// ---- the last prompts sent: each one jumps to where it is in the terminal

// Claude Code shows a sent prompt on a line that starts with one of these marks.
const PROMPT_MARK = /^\s*[>❯]/;
// How much of a prompt's first line is looked for: short enough to fit on one terminal row.
const PROMPT_SNIPPET_LENGTH = 30;

function promptHistory(id, prompts) {
  const section = el('div', 'q-history');
  section.appendChild(el('div', 'q-history-title', translate('Son promptlar')));
  for (const prompt of prompts) {
    const row = el('button', 'q-history-item');
    row.append(el('span', 'q-history-time', hhmm(prompt.at)), el('span', 'q-history-text', firstLineOf(prompt.text)));
    row.title = prompt.text;
    row.onclick = (e) => {
      e.stopPropagation();
      jumpToPrompt(id, prompt.text);
    };
    section.appendChild(row);
  }
  const seeAll = el('button', 'q-history-all', translate('Tümünü gör'));
  seeAll.onclick = (e) => {
    e.stopPropagation();
    modalPrompts.show(id);
  };
  section.appendChild(seeAll);
  return section;
}

// Claude Code's full-screen mode ("tui": "fullscreen") draws on the terminal's alternate screen: the terminal
// holds only what is on screen, and the conversation scrolls inside Claude, page by page with PgUp.
const PAGE_UP = '\x1b[5~';
const PAGE_DOWN = '\x1b[6~';
const MOST_PAGES = 60; // how far back a prompt is looked for before giving up
const PAGE_REDRAW_MS = 180; // time for Claude to draw the page before it is searched

// Scrolls the session's terminal to the prompt and lights its line for a moment. In full-screen mode a prompt
// that is not on screen is looked for by paging Claude's own view up.
function jumpToPrompt(id, text) {
  const t = terms.get(id);
  if (!t) return toast(translate('Bu oturumun terminali açık değil.'));
  const buffer = t.term.buffer.active;
  const line = findPromptLine(buffer, text);
  if (line !== null) {
    closeModelMenu();
    return lightPromptLine(t, line);
  }
  if (buffer.type !== 'alternate') return toast(translate('Bu prompt terminal geçmişinde artık yok.'));
  closeModelMenu();
  pageUpToPrompt(id, t, text);
}

function lightPromptLine(t, line) {
  const linesAbove = Math.floor(t.term.rows / 3); // the prompt lands a third of the way down, with its context above
  t.term.scrollToLine(Math.max(0, line - linesAbove));
  t.term.selectLines(line, line);
  setTimeout(() => t.term.clearSelection(), 1500);
}

// Pages Claude's view up until the prompt is on screen. Not found: pages back down to where the view was.
async function pageUpToPrompt(id, t, text) {
  toast(translate('Prompt aranıyor…'), 2000);
  for (let page = 1; page <= MOST_PAGES; page++) {
    ork.write(id, PAGE_UP);
    await new Promise((resolve) => setTimeout(resolve, PAGE_REDRAW_MS));
    const line = findPromptLine(t.term.buffer.active, text);
    if (line !== null) return lightPromptLine(t, line);
  }
  ork.write(id, PAGE_DOWN.repeat(MOST_PAGES));
  toast(translate('Bu prompt Claude\'un ekran geçmişinde bulunamadı.'));
}

// The buffer line of the newest place the prompt shows, searched from the bottom up. A line with Claude Code's
// prompt mark wins over one that only quotes the text (a reply repeating it). Null when it has scrolled away.
function findPromptLine(buffer, text) {
  const snippet = withSingleSpaces(firstLineOf(text)).slice(0, PROMPT_SNIPPET_LENGTH).trim();
  let quotedAt = null;
  for (let index = buffer.length - 1; index >= 0; index--) {
    const line = buffer.getLine(index);
    if (!line) continue;
    const content = withSingleSpaces(line.translateToString(true));
    if (!content.includes(snippet)) continue;
    if (PROMPT_MARK.test(content)) return index;
    if (quotedAt === null) quotedAt = index;
  }
  return quotedAt;
}

function firstLineOf(text) {
  return text.trim().split('\n')[0];
}

function withSingleSpaces(text) {
  return text.replace(/\s+/g, ' ');
}

// ⑂ on a queued job (sessions.js forkQueued): a copy of the conversation opens next to this one and runs it now.
async function forkJob(id, itemId) {
  const result = await ork.call('forkQueued', id, itemId);
  if (!result.ok) return toast(result.reason, 5000);
  closeModelMenu();
  pendingShow = result.id; // shown once the session list has it, like a new session
  toast(translate('⑂ Fork açıldı; iş, Claude hazır olunca hemen gönderilir.'), 4000);
}

const QUEUE_WIDTH = 460; // px, as .queue-pop in styles.css

// The ≡ button and ⌘⇧L: open the session's queue, or close it when it is already open.
function toggleQueue(id, anchor) {
  if (modelMenu && modelMenu.dataset.queueFor === id) return closeModelMenu();
  openQueue(id, anchor);
}

function openQueue(id, anchor) {
  closeModelMenu();
  const s = S.byId.get(id);
  if (!s) return;
  const box = el('div', 'popover queue-pop');
  box.dataset.queueFor = id;
  // The job being edited and its unsaved text. Kept outside render() because every state update re-renders.
  let editing = null;
  // Timing for the next job typed in the box, and the job whose settings are open with ⚙.
  // Settings for the next job typed in the box; `open` while its ⚙ panel is shown.
  const newJob = { settings: settingsFor({}), open: false };
  let configuring = null; // { itemId, settings }
  const focusNewJobBox = () => {
    const input = box.querySelector('.q-input');
    if (input) input.focus();
  };
  const startEdit = (q) => {
    configuring = null;
    editing = { itemId: q.id, text: q.text };
    render();
    restoreQueueFocus(box, { className: 'q-edit', start: q.text.length, end: q.text.length });
  };
  const cancelEdit = () => {
    editing = null;
    render();
    focusNewJobBox();
  };
  // Cleared before the await: the state update the edit triggers re-renders the window. Saving empty text
  // changes nothing; the × button is how a job is removed.
  const saveEdit = async () => {
    if (!editing) return;
    const { itemId, text } = editing;
    editing = null;
    if (text.trim()) {
      const saved = await ork.call('editQueued', id, itemId, text);
      if (!saved) toast(translate('Bu iş artık kuyrukta değil; değişiklik kaydedilmedi.'));
    }
    render();
    focusNewJobBox();
  };
  const startConfigure = (q) => {
    editing = null;
    configuring = { itemId: q.id, settings: settingsFor(q) };
    render();
  };
  const closeConfigure = () => {
    configuring = null;
    render();
  };
  // Every change in the ⚙ panel is saved at once, so setting a job up takes no extra confirm click.
  const saveConfigure = async () => {
    if (!configuring) return;
    const { itemId, settings } = configuring;
    const when = choiceTime(settings.when);
    if (when.error) return toast(when.error);
    const { model, effort, before, pauseAfter } = settings;
    const saved = await ork.call('configureQueued', id, itemId, { notBefore: when.time, model, effort, before, pauseAfter });
    if (!saved) toast(translate('Bu iş artık kuyrukta değil; değişiklik kaydedilmedi.'));
  };
  // A timing that cannot be worked out (the limit's reset time not known yet) is refused at once and the
  // choice goes back to `fallback`, so the window never shows a timing the job does not have.
  const refuseUnknownTime = (choice, fallback) => {
    const when = choiceTime(choice);
    if (!when.error) return;
    toast(when.error);
    Object.assign(choice, fallback);
  };
  const settingsChanged = () => {
    if (!configuring) return;
    const item = (S.byId.get(id) || s).queue.find((q) => q.id === configuring.itemId);
    if (item) refuseUnknownTime(configuring.settings.when, choiceFor(item));
    render();
    saveConfigure();
  };
  const newJobWhenChanged = () => {
    refuseUnknownTime(newJob.settings.when, { mode: 'now' });
    render();
  };
  const editBox = () => {
    const input = el('textarea', 'input q-edit');
    input.value = editing.text;
    keepQueueBoxHeight(input, 'q-edit');
    input.oninput = () => {
      editing.text = input.value;
    };
    input.onkeydown = (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        saveEdit();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        cancelEdit();
      }
    };
    input.addEventListener('paste', (e) => pasteImageIntoQueue(e, '.q-edit'));
    return input;
  };
  const render = () => {
    const cur = S.byId.get(id) || s;
    box.textContent = '';
    // The job was sent or removed while being edited ("send now", another window): nothing left to edit.
    if (editing && !cur.queue.some((q) => q.id === editing.itemId)) editing = null;
    if (configuring && !cur.queue.some((q) => q.id === configuring.itemId)) configuring = null;
    box.appendChild(queueHeader(id, cur));
    if (!cur.queue.length) box.appendChild(el('div', 'pop-note', translate('Boş. Buraya yazdıkların sırayla, her biri bir önceki iş bitince gönderilir.')));
    cur.queue.forEach((q, i) => {
      const it = el('div', 'q-item');
      const isEditing = !!editing && editing.itemId === q.id;
      const isConfiguring = !!configuring && configuring.itemId === q.id;
      // The "continue after the limit" job is the app's own; it is not edited.
      const editable = q.kind !== 'resume';
      const txt = isEditing ? editBox() : el('div', 'q-text', q.text);
      if (!isEditing) txt.title = q.text;
      if (!isEditing && editable) txt.ondblclick = () => startEdit(q);
      const meta = jobMeta(q, i, cur.queuePaused);
      const acts = el('div', 'q-acts');
      const b = (t, title, fn) => {
        const x = el('button', 'q-act', t);
        x.title = title;
        x.onclick = async (e) => {
          e.stopPropagation();
          await fn();
        };
        acts.appendChild(x);
      };
      if (isEditing) {
        b(translate('Kaydet'), translate('Kaydet (Enter)'), saveEdit);
        b(translate('Vazgeç'), translate('Vazgeç (Esc)'), cancelEdit);
      } else if (isConfiguring) {
        b(translate('Kapat'), translate('Kapat (değişiklikler kaydedildi)'), closeConfigure);
      } else {
        if (editable) b(translate('Düzenle'), translate('Düzenle (çift tık)'), () => startEdit(q));
        if (editable) b(translate('Ayarlar'), translate('İşin ayarları: zaman, model, önce /clear ya da /compact, sonra duraklat'), () => startConfigure(q));
        if (editable) b('⑂ Fork', translate('Fork: bu işi şimdi, konuşmanın bir kopyasında yap (bu oturum kendi işine devam eder)'), () => forkJob(id, q.id));
        b(translate('Çıkar'), translate('Kuyruktan çıkar'), () => ork.call('dequeue', id, q.id));
      }
      // Open rows keep their buttons shown; the others show them only under the mouse.
      if (isEditing || isConfiguring) it.classList.add('open');
      // The job's marks on the left of its last line and its buttons on the right, so the text keeps the width.
      const foot = el('div', 'q-item-foot');
      foot.append(meta || el('span'), acts);
      it.append(el('span', 'q-num', String(i + 1)), txt, foot);
      if (isConfiguring) it.appendChild(jobSettingsPanel(configuring.settings, settingsChanged, saveConfigure));
      // A row being edited or configured stays put, so its text boxes can be used normally.
      if (!isEditing && !isConfiguring) queueDragHandlers(it, i, (fromIndex, toIndex) => ork.call('moveQueuedTo', id, cur.queue[fromIndex].id, toIndex));
      box.appendChild(it);
    });
    box.appendChild(el('div', 'q-label', translate('Yeni iş')));
    const ta = el('textarea', 'input q-input');
    ta.value = queueDrafts.get(id) || '';
    keepQueueBoxHeight(ta, 'q-input');
    ta.placeholder = translate('Sonraki iş… (Enter: ekle · ⇧Enter: yeni satır)');
    // Clear the box before the await: the state update the enqueue triggers re-renders the popover
    // and copies whatever text is still in the box into the new one.
    const add = async () => {
      const t = ta.value.trim();
      if (!t) return;
      const when = choiceTime(newJob.settings.when);
      if (when.error) return toast(when.error);
      ta.value = '';
      setQueueDraft(id, '');
      const { model, effort, before, pauseAfter } = newJob.settings;
      // The next job starts plain again: as soon as its turn comes, with the session's own model.
      newJob.settings = settingsFor({});
      newJob.open = false;
      sync();
      await ork.call('enqueue', id, t, false, when.time, { model, effort, before, pauseAfter });
    };
    ta.oninput = () => {
      setQueueDraft(id, ta.value);
      sync();
    };
    ta.addEventListener('paste', (e) => pasteImageIntoQueue(e, '.q-input'));
    ta.onkeydown = async (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        e.preventDefault();
        await add();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        closeModelMenu();
      }
    };
    box.appendChild(ta);
    const newBadges = jobBadges(newJob.settings);
    if (newBadges.length && !newJob.open) {
      const line = el('div', 'q-meta q-new-badges');
      for (const badge of newBadges) line.appendChild(el('span', 'q-badge', badge));
      box.appendChild(line);
    }
    box.appendChild(el('div', 'q-label', translate('Ne zaman gönderilsin')));
    box.appendChild(whenPicker(newJob.settings.when, newJobWhenChanged, 'q-new-time'));
    const footer = el('div', 'q-footer');
    footer.appendChild(newJobGear(newJob, newBadges.length > 0, render));
    footer.appendChild(el('span', 'q-spacer'));
    // Text in the box: the button adds it (same as Enter). Empty box: it sends the next queued job.
    const now = el('button', 'btn primary small');
    const sync = () => {
      const typed = !!ta.value.trim();
      now.textContent = typed ? translate('Kuyruğa ekle ↵') : translate('Sıradakini şimdi gönder');
      now.title = typed ? translate('Kuyruğa ekle (Enter)') : translate('Sıradaki işi şimdi gönder');
      now.disabled = !typed && !cur.queue.length;
    };
    now.onclick = async () => {
      if (ta.value.trim()) return add();
      if (promptDraft(id)) return toast(translate('Yazı kutusunda gönderilmemiş metin var; önce onu gönder ya da sil.'));
      const r = await ork.call('sendQueued', id, true);
      if (!r.ok) toast(r.reason);
    };
    sync();
    footer.appendChild(now);
    box.appendChild(footer);
    if (newJob.open) box.appendChild(jobSettingsPanel(newJob.settings, render, null, { withWhen: false }));
    if (cur.recentPrompts && cur.recentPrompts.length) box.appendChild(promptHistory(id, cur.recentPrompts));
    return { ta, sync };
  };
  const { ta } = render();
  box._rerender = () => {
    const focused = focusedQueueBox(box);
    const windowScroll = box.scrollTop;
    render(); // the texts come back from queueDrafts and `editing`
    box.scrollTop = windowScroll;
    restoreQueueFocus(box, focused);
  };
  document.body.appendChild(box);
  const r = anchor.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(window.innerWidth - QUEUE_WIDTH - 8, r.right - QUEUE_WIDTH))}px`;
  box.style.top = `${r.bottom + 6}px`;
  modelMenu = box;
  setTimeout(() => ta.focus(), 0);
}

// keep an open queue popover in step with the queue
ork.on('state', () => {
  if (modelMenu && modelMenu._rerender) modelMenu._rerender();
});

// ------------------------------------------------------------------ compact

// Two arrows pressing a bar from above and below: "compact".
const COMPACT_ICON =
  '<svg viewBox="0 0 12 12" width="11" height="11" aria-hidden="true" style="vertical-align:-1px"><path d="M6 0.5v3.2M3.8 1.9 6 3.9l2.2-2M6 11.5V8.3M3.8 10.1 6 8.1l2.2 2M1 6h10" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';

function ctxWarn() {
  const w = S.prefs && S.prefs.warnCtx;
  return typeof w === 'number' ? w : 50;
}

async function compactSession(id) {
  const s = S.byId.get(id);
  if (!s || !s.alive) return toast(translate('Oturum kapalı.'));
  if (s.state === 'ask') return toast(translate('Önce izin sorusunu cevapla.'));
  if (s.compacting) return toast(translate('Zaten sıkıştırılıyor.'));
  if ((s.state === 'done' || s.state === 'idle') && promptDraft(id)) return toast(translate('Yazı kutusunda gönderilmemiş metin var; önce onu gönder ya da sil.'), 5000);
  const r = await ork.call('sendOrQueue', id, '/compact', true);
  if (!r.ok) return toast(r.reason || translate('Sıkıştırılamadı.'));
  toast(r.sent ? translate('🗜 {name}: sıkıştırılıyor…', { name: s.name }) : translate('🗜 {name}: Claude şu işi bitirince sıkıştırılacak (kuyrukta ilk).', { name: s.name }), 4000);
}

// Why a session cannot take /clear now, or '' when it can. A working session can: /clear waits in its queue.
function clearProblem(s) {
  if (!s || !s.alive) return translate('Oturum kapalı.');
  if (s.state === 'ask') return translate('Önce izin sorusunu cevapla.');
  if ((s.state === 'done' || s.state === 'idle') && promptDraft(s.id)) return translate('Yazı kutusunda gönderilmemiş metin var; önce onu gönder ya da sil.');
  return '';
}

// 🧹 on a pane: a fresh conversation (/clear) for this session, after its current job if Claude is working.
async function clearSession(id) {
  const s = S.byId.get(id);
  const problem = clearProblem(s);
  if (problem) return toast(problem, 5000);
  const r = await ork.call('sendOrQueue', id, '/clear', true);
  if (!r.ok) return toast(r.reason || translate('Temizlenemedi.'));
  toast(r.sent ? translate('🧹 {name}: sohbet temizlendi.', { name: s.name }) : translate('🧹 {name}: Claude şu işi bitirince temizlenecek (kuyrukta ilk).', { name: s.name }), 4000);
}

// 🧹 in the sidebar: /clear for every session on screen, once confirmed. Sessions that cannot take it now
// (a permission question, an unsent draft) are left as they are and named.
async function clearAllOnScreen() {
  const sessions = S.visible.map((id) => S.byId.get(id)).filter((s) => s && s.alive);
  if (!sessions.length) return toast(translate('Ekranda açık oturum yok.'));
  const question = translate('Ekrandaki {count} oturumun sohbeti temizlensin mi (/clear)? Çalışanlar işini bitirince temizlenir.', { count: sessions.length });
  if (!window.confirm(question)) return;
  let sent = 0;
  let queued = 0;
  const skipped = [];
  for (const s of sessions) {
    const r = clearProblem(s) ? { ok: false } : await ork.call('sendOrQueue', s.id, '/clear', true);
    if (!r.ok) skipped.push(s.name);
    else if (r.sent) sent += 1;
    else queued += 1;
  }
  let text = translate('🧹 {sent} oturum temizlendi, {queued} oturum işini bitirince temizlenecek.', { sent, queued });
  if (skipped.length) text += ' ' + translate('Atlananlar: {names}.', { names: skipped.join(', ') });
  toast(text, 6000);
}

$('#btn-clear-all').onclick = clearAllOnScreen;

// ---- restart: Claude closes and opens again on the same conversation (--resume)

// Why a session cannot be restarted now, or '' when it can. Unlike /clear nothing waits in the queue: a restart
// in the middle of a turn would cut it off, and text in the prompt box would be lost.
function relaunchProblem(s) {
  if (!s) return translate('Oturum bulunamadı.');
  if (s.state === 'running' || s.state === 'ask') return translate('Claude çalışırken yeniden başlatılamaz, bitmesini bekle.');
  if (s.alive && promptDraft(s.id)) return translate('Yazı kutusunda gönderilmemiş metin var; önce onu gönder ya da sil.');
  return '';
}

async function relaunchSession(id) {
  const s = S.byId.get(id);
  const problem = relaunchProblem(s);
  if (problem) return toast(problem, 5000);
  const r = await ork.call('relaunch', id);
  if (!r.ok) return toast(r.reason, 5000);
  toast(translate('↻ {name}: yeniden başlatılıyor…', { name: s.name }), 3000);
}

// ↻ in the sidebar: restart every session on screen, once confirmed. Working ones are skipped and named.
async function relaunchAllOnScreen() {
  const sessions = S.visible.map((id) => S.byId.get(id)).filter((s) => s && s.alive);
  if (!sessions.length) return toast(translate('Ekranda açık oturum yok.'));
  const question = translate('Ekrandaki {count} oturum yeniden başlatılsın mı? Her biri aynı konuşmayla açılır; çalışanlar atlanır.', { count: sessions.length });
  if (!window.confirm(question)) return;
  let restarted = 0;
  const skipped = [];
  for (const s of sessions) {
    const r = relaunchProblem(s) ? { ok: false } : await ork.call('relaunch', s.id);
    if (r.ok) restarted += 1;
    else skipped.push(s.name);
  }
  let text = translate('↻ {restarted} oturum yeniden başlatıldı.', { restarted });
  if (skipped.length) text += ' ' + translate('Atlananlar: {names}.', { names: skipped.join(', ') });
  toast(text, 6000);
}

$('#btn-restart-all').onclick = relaunchAllOnScreen;

// A session whose prompt cache ran out while Claude waited: its next message re-reads the whole conversation at
// full price. Shown as ❄ on the pane, so a long pause is noticed before the next prompt.
function cacheWentCold(s) {
  if (!s.alive || (s.state !== 'done' && s.state !== 'idle')) return false;
  const st = s.status || {};
  const advice = Advice.advise(st.ctx, st.cache);
  return !!advice && advice.cold;
}

function coldButton(s) {
  const b = el('button', 'coldbtn', '❄');
  b.title = translate('Cache soğudu: sonraki mesaj bütün konuşmayı yeniden okur. Tıkla: yeniden başlat, temizle ya da sıkıştır.');
  b.onmousedown = (e) => e.stopPropagation();
  b.onclick = (e) => {
    e.stopPropagation();
    coldMenu(b, s.id);
  };
  return b;
}

// What to do with a cold session. A restart keeps the conversation; /clear and /compact make it smaller,
// which is what helps when long context gives worse answers.
function coldMenu(anchor, id) {
  closeModelMenu();
  const box = el('div', 'popover');
  box.appendChild(el('div', 'pop-title', translate('Cache soğudu')));
  const choices = [
    ['↻ ' + translate('Yeniden başlat'), translate('aynı konuşma, Claude baştan açılır'), () => relaunchSession(id)],
    ['🧹 ' + translate('Temizle (/clear)'), translate('yeni konuşma: en ucuz, en temiz'), () => clearSession(id)],
    ['🗜 ' + translate('Sıkıştır (/compact)'), translate('konuşmanın özetiyle devam'), () => compactSession(id)],
  ];
  for (const [name, sub, action] of choices) {
    const item = el('div', 'pop-item');
    item.append(el('div', 'pi-name', name), el('div', 'pi-sub', sub));
    item.onclick = () => {
      closeModelMenu();
      action();
    };
    box.appendChild(item);
  }
  box.appendChild(el('div', 'pop-note', translate('Uzun bir aradan sonra cevaplar kötüleşiyorsa çoğu zaman konuşma uzamıştır: temizlemek ya da sıkıştırmak yeniden başlatmaktan çok işe yarar.')));
  document.body.appendChild(box);
  const r = anchor.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(window.innerWidth - 300 - 8, r.left))}px`;
  box.style.top = `${r.bottom + 6}px`;
  modelMenu = box;
}

// The cache runs out while nothing else happens, so no state update redraws the pane: check twice a minute.
setInterval(() => {
  for (const id of S.visible) {
    const s = S.byId.get(id);
    const pane = panes.get(id);
    if (!s || !pane) continue;
    const showsCold = !!pane.querySelector('.pane-head .coldbtn');
    if (showsCold !== cacheWentCold(s)) renderHead(id);
  }
}, 30000);

function compactMenu(anchor, sessionId) {
  closeModelMenu();
  const box = el('div', 'popover');
  box.appendChild(el('div', 'pop-title', translate('Context uyarı eşiği')));
  for (const v of [30, 50, 75, 0]) {
    const it = el('div', `pop-item${ctxWarn() === v ? ' sel' : ''}`);
    it.append(el('div', 'pi-name', v ? translate('%{v} ve üstü', { v }) : translate('Uyarma')), el('div', 'pi-sub', v === 30 ? translate('erken: uzun oturumlarda sık uyarır') : v === 50 ? translate('varsayılan') : v === 75 ? translate('geç') : translate('düğme hep sakin durur')));
    it.onclick = () => {
      ork.call('setPref', 'warnCtx', v);
      closeModelMenu();
    };
    box.appendChild(it);
  }
  box.appendChild(el('div', 'pop-note', translate('Bağlam doldukça model eski ayrıntıları daha zor takip eder. Eşiği geçince düğme turuncu yanar; tıklayınca /compact atılır (Claude çalışıyorsa iş bitince).')));
  if (sessionId) {
    const restart = el('div', 'pop-item');
    restart.append(el('div', 'pi-name', '↻ ' + translate('Yeniden başlat')), el('div', 'pi-sub', translate('Claude kapanıp aynı konuşmayla açılır')));
    restart.onclick = () => {
      closeModelMenu();
      relaunchSession(sessionId);
    };
    box.appendChild(restart);
  }
  document.body.appendChild(box);
  const r = anchor.getBoundingClientRect();
  box.style.left = `${Math.max(8, Math.min(window.innerWidth - 300 - 8, r.left))}px`;
  box.style.top = `${r.bottom + 6}px`;
  modelMenu = box;
}

// Buttons on the right of a terminal pane's title bar: compact (with context %) and the queue.
function headExtras(head, s) {
  if (!s.alive) return;
  const st = s.status || {};
  const warn = ctxWarn();
  const ctx = st.ctx;
  // When to /clear or start a new chat (advice.js): a dot in the level's color, plus a word once action is due.
  const adv = !s.compacting && Advice.advise(ctx, st.cache);
  if (adv) {
    const b = el('span', `advice ${adv.level}`, adv.label);
    const cache = adv.cacheLeftMin != null ? translate('sıcak, {cacheLeftMin} dk kaldı', { cacheLeftMin: adv.cacheLeftMin }) : adv.cold ? translate('soğuk') : translate('bilinmiyor');
    b.title = `${adv.tip}\nContext: %${ctx} · Cache: ${cache}`;
    head.appendChild(b);
  }
  if (cacheWentCold(s)) head.appendChild(coldButton(s));
  let cls = 'cbtn';
  if (s.compacting) cls += ' busy';
  else if (ctx != null && warn && ctx >= warn) cls += ctx >= Math.max(80, warn + 25) ? ' hot' : ' warm';
  const c = el('button', cls);
  c.innerHTML = COMPACT_ICON; // static markup, no data in it
  c.appendChild(document.createTextNode(s.compacting ? ' …' : ctx != null ? ` ${ctx}%` : ''));
  c.title = translate('Sıkıştır (/compact) · ⌘⇧K\nContext: {context} · uyarı eşiği: {threshold}\nSağ tık: eşiği değiştir ya da yeniden başlat', { context: ctx != null ? ctx + '%' : translate('bilinmiyor'), threshold: warn ? '%' + warn : translate('kapalı') });
  c.onclick = (e) => {
    e.stopPropagation();
    compactSession(s.id);
  };
  c.oncontextmenu = (e) => {
    e.preventDefault();
    e.stopPropagation();
    compactMenu(c, s.id);
  };
  head.appendChild(c);
  const clear = setIcon(el('button', 'clbtn'), 'eraser');
  clear.title = translate('Sohbeti temizle (/clear): Claude yeni bir sohbetle başlar. Çalışıyorsa iş bitince.');
  clear.onclick = (e) => {
    e.stopPropagation();
    clearSession(s.id);
  };
  head.appendChild(clear);
  head.appendChild(micButton(s.id)); // dictation.js
  const n = s.queue ? s.queue.length : 0;
  const q = setIcon(el('button', `qbtn${n ? ' has' : ''}${s.queuePaused && n ? ' paused' : ''}`), 'queue', n || '');
  q.title = n ? translate('Kuyrukta {n} iş{pausedNote} · ⌘⇧L', { n, pausedNote: s.queuePaused ? translate(' (duraklatıldı)') : '' }) : translate('Kuyruk: Claude bitirince sırayla gönderilecek işler · ⌘⇧L');
  // The page closes popovers on any mousedown outside them; kept off this button so a second click can close it.
  q.onmousedown = (e) => e.stopPropagation();
  q.onclick = (e) => {
    e.stopPropagation();
    toggleQueue(s.id, q);
  };
  head.appendChild(q);
}

// Jobs still waiting in the queue, as a strip between a pane's header and its terminal.
// Rebuilt only when the queue changes, since every rebuild resizes the terminal below it.
const QUEUE_STRIP_MAX = 3;
function paneQueue(p, s) {
  const q = s.queue || [];
  let strip = p.querySelector('.pane-queue');
  if (!q.length) {
    if (strip) strip.remove();
    return;
  }
  const key = JSON.stringify([s.queuePaused, q.map((x) => [x.id, x.text, x.notBefore || 0])]);
  if (strip && strip.dataset.key === key) return;
  if (!strip) {
    strip = el('div', 'pane-queue');
    p.querySelector('.pane-head').after(strip);
  }
  strip.dataset.key = key;
  strip.textContent = '';
  q.slice(0, QUEUE_STRIP_MAX).forEach((x, i) => {
    const row = el('div', 'pq-item');
    let mark = i === 0 ? (s.queuePaused ? '⏸' : '≡') : '';
    if (x.kind === 'resume') mark = '⏰';
    else if (x.notBefore && x.notBefore > Date.now()) mark = '⏰';
    row.appendChild(el('span', 'pq-mark', mark));
    row.appendChild(el('span', 'pq-n', `${i + 1}.`));
    const when = x.notBefore && x.notBefore > Date.now() ? translate(' ({time} sonrası)', { time: Schedule.whenText(x.notBefore) }) : '';
    const t = el('span', 'pq-text', x.text + when);
    t.title = translate('{text}\nTıkla: kuyruğu aç', { text: x.text });
    t.onclick = (e) => {
      e.stopPropagation();
      const qb = p.querySelector('.pane-head .qbtn');
      openQueue(s.id, qb || t);
    };
    const del = el('button', 'pq-del', '×');
    del.title = translate('Kuyruktan çıkar');
    del.onclick = (e) => {
      e.stopPropagation();
      ork.call('dequeue', s.id, x.id);
    };
    row.append(t, del);
    strip.appendChild(row);
  });
  if (q.length > QUEUE_STRIP_MAX) {
    const more = el('div', 'pq-more', translate('+{count} iş daha', { count: q.length - QUEUE_STRIP_MAX }));
    more.onclick = (e) => {
      e.stopPropagation();
      openQueue(s.id, p.querySelector('.pane-head .qbtn') || more);
    };
    strip.appendChild(more);
  }
}

// Lines under a session row: limit pause, queue.
function rowFlow(row, s) {
  const q = s.queue || [];
  const resume = q.find((x) => x.kind === 'resume');
  if (resume) {
    row.appendChild(el('div', 'qline o', translate('⏸ limit doldu · {time} sonrası devam edecek', { time: hhmm(resume.notBefore) })));
  } else if (s.limitHit) {
    row.appendChild(el('div', 'qline o', translate('⏸ limit doldu · sıfırlanma {time}', { time: hhmm(s.limitHit.resetsAt) })));
  }
  const rest = q.filter((x) => x.kind !== 'resume').length;
  if (rest) {
    const t = s.queuePaused ? translate('⏸ kuyrukta {rest} iş (duraklatıldı)', { rest }) : translate('≡ kuyrukta {rest} iş', { rest });
    const l = el('div', 'qline', t);
    l.title = q.map((x, i) => `${i + 1}. ${x.text}`).join('\n');
    row.appendChild(l);
  }
  const st = s.status || {};
  const warn = ctxWarn();
  const meterShown = s.state !== 'ask' && st.ctx != null; // the row's context line (app.js) says it then
  if (s.alive && !meterShown && warn && st.ctx != null && st.ctx >= warn) {
    const l = el('div', 'qline o', translate('⇲ context %{ctx} · sıkıştırmak için tıkla', { ctx: st.ctx }));
    l.onclick = (e) => {
      e.stopPropagation();
      compactSession(s.id);
    };
    l.style.cursor = 'pointer';
    row.appendChild(l);
  }
}

// ------------------------------------------------------------------ Claude's question, answered in the pane

// Claude's multiple-choice question as a card over the bottom of the pane (questionCard.js), while Podium holds it
// (src/main/questions.js); the terminal shows only that a hook runs. The card stays as it is while the same
// question waits, so a click already made is not lost when the pane's head is drawn again.
function syncPaneQuestion(body, s) {
  const shown = body.querySelector('.askq-pane');
  const key = s.question ? JSON.stringify(s.question) : null;
  if (shown && shown.dataset.key === key) return;
  if (shown) shown.remove();
  if (!key) return;
  const pane = el('div', 'askq-pane');
  pane.dataset.key = key;
  const inTerminal = el('button', 'askq-terminal', translate('Terminalde cevapla'));
  inTerminal.title = translate('Kartı kapatır; Claude Code soruyu terminalde kendi penceresiyle sorar.');
  inTerminal.onclick = () => ork.call('questionToTerminal', s.id);
  pane.appendChild(questionCard(s.question, (picked) => answerPaneQuestion(s.id, picked, pane), [inTerminal]));
  body.appendChild(pane);
}

async function answerPaneQuestion(id, picked, pane) {
  const result = await ork.call('answerClaudeQuestion', id, picked);
  if (result && result.ok) return;
  toast((result && result.reason) || translate('Cevap gönderilemedi.'));
  pane.querySelector('.askq-send').disabled = false;
}

// ------------------------------------------------------------------ search every conversation (⌘⇧F)

const modalSearch = {
  open: false,
  seq: 0,
  timer: null,
  show() {
    this.open = true;
    $('#modal-search').hidden = false;
    const q = $('#sr-q');
    q.focus();
    q.select();
    if (q.value.trim().length >= 2) this.run();
    else $('#sr-status').textContent = translate('Yazdığın mesajlarda ve Claude’un cevaplarında arar (açık ve kapalı bütün konuşmalar).');
  },
  hide() {
    this.open = false;
    $('#modal-search').hidden = true;
    const t = S.focused && terms.get(S.focused);
    if (t) t.term.focus();
  },
  later() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.run(), 350);
  },
  async run() {
    const q = $('#sr-q').value.trim();
    const box = $('#sr-results');
    if (q.length < 2) {
      box.textContent = '';
      $('#sr-status').textContent = translate('En az 2 harf.');
      return;
    }
    const my = ++this.seq;
    $('#sr-status').textContent = translate('Aranıyor…');
    const res = await ork.call('search', q);
    if (my !== this.seq) return;
    $('#sr-status').textContent = res.length ? translate('{resCount} konuşma', { resCount: res.length }) : translate('Bulunamadı.');
    box.textContent = '';
    for (const r of res) box.appendChild(this.item(r));
  },
  item(r) {
    const it = el('div', 'sr-item');
    const open = S.sessions.find((s) => s.claudeId === r.id || s.id === r.id);
    const head = el('div', 'sr-head');
    head.appendChild(el('span', 'sr-proj', r.cwd ? shortPath(r.cwd) : '?'));
    head.appendChild(el('span', 'sr-title', r.title || r.first || r.id.slice(0, 8)));
    head.appendChild(el('span', 'sr-date muted', new Date(r.mtime).toLocaleString(I18n.locale(), { day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })));
    if (open) head.appendChild(el('span', 'sr-open g', translate('● açık')));
    it.appendChild(head);
    for (const h of r.hits) {
      const line = el('div', 'sr-hit');
      line.appendChild(el('span', `sr-role ${h.role}`, h.role === 'user' ? 'sen' : 'Claude'));
      const t = el('span', 'sr-text');
      t.append(document.createTextNode(h.text.slice(0, h.at)), el('mark', '', h.text.slice(h.at, h.at + h.len)), document.createTextNode(h.text.slice(h.at + h.len)));
      line.appendChild(t);
      it.appendChild(line);
    }
    it.onclick = async () => {
      this.hide();
      if (open) return show(open.id);
      if (!r.cwd) return toast(translate('Bu konuşmanın klasörü bilinmiyor.'));
      const id = await ork.call('newSession', { cwd: r.cwd, resumeId: r.id });
      if (!id) return toast(translate('Konuşma açılamadı (klasör taşınmış olabilir).'), 5000);
      if (S.byId.has(id)) show(id);
      else pendingShow = id;
      toast(translate('Konuşma kaldığı yerden açılıyor…'));
    };
    return it;
  },
};
$('#sr-q').addEventListener('input', () => modalSearch.later());
$('#sr-q').addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    const first = $('#sr-results .sr-item');
    if (first) first.click();
  }
});
$('#modal-search').addEventListener('mousedown', (e) => {
  if (e.target.id === 'modal-search') modalSearch.hide();
});
document.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Escape' && modalSearch.open) {
      e.preventDefault();
      modalSearch.hide();
    }
  },
  true,
);

// ------------------------------------------------------------------ every prompt of a conversation ("See all")

const modalPrompts = {
  open: false,
  id: null,
  prompts: [],
  async show(id) {
    closeModelMenu();
    this.open = true;
    this.id = id;
    this.prompts = [];
    const session = S.byId.get(id);
    $('#pr-title').textContent = translate('Bütün promptlar: {name}', { name: session ? session.name : '' });
    $('#pr-q').value = '';
    $('#pr-list').textContent = '';
    $('#pr-status').textContent = translate('Okunuyor…');
    $('#modal-prompts').hidden = false;
    $('#pr-q').focus();
    this.prompts = await ork.call('sessionPrompts', id);
    if (this.open && this.id === id) this.render();
  },
  hide() {
    this.open = false;
    $('#modal-prompts').hidden = true;
    const t = S.focused && terms.get(S.focused);
    if (t) t.term.focus();
  },
  render() {
    const words = $('#pr-q').value.trim().toLocaleLowerCase(I18n.locale());
    const shown = this.prompts.filter((prompt) => !words || prompt.text.toLocaleLowerCase(I18n.locale()).includes(words));
    $('#pr-status').textContent = this.statusText(shown.length);
    const list = $('#pr-list');
    list.textContent = '';
    for (const prompt of shown) list.appendChild(this.item(prompt));
  },
  statusText(shownCount) {
    if (!this.prompts.length) return translate('Bu konuşmada henüz prompt yok.');
    if (shownCount === this.prompts.length) return translate('Bu konuşmada {count} prompt. Tıkla: terminalde o yere gider; terminalde artık yoksa kopyalanır.', { count: this.prompts.length });
    return translate('{shown} / {count} prompt', { shown: shownCount, count: this.prompts.length });
  },
  item(prompt) {
    const row = el('button', 'pr-item');
    row.append(el('span', 'pr-time', promptDate(prompt.at)), el('span', 'pr-text', prompt.text));
    row.onclick = () => this.choose(prompt.text);
    return row;
  },
  // To the prompt in the terminal when it is still there; otherwise its text goes to the clipboard.
  choose(text) {
    const t = terms.get(this.id);
    if (t && findPromptLine(t.term.buffer.active, text) !== null) {
      this.hide();
      return jumpToPrompt(this.id, text);
    }
    navigator.clipboard.writeText(text);
    toast(translate('Terminalde artık yok; prompt kopyalandı.'));
  },
};

// "14:05" for today, "8 Ara 14:05" for earlier days.
function promptDate(at) {
  if (!at) return '';
  const date = new Date(at);
  if (date.toDateString() === new Date().toDateString()) return hhmm(at);
  return date.toLocaleString(I18n.locale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
}

$('#pr-q').addEventListener('input', () => modalPrompts.render());
$('#modal-prompts').addEventListener('mousedown', (e) => {
  if (e.target.id === 'modal-prompts') modalPrompts.hide();
});
document.addEventListener(
  'keydown',
  (e) => {
    if (e.key === 'Escape' && modalPrompts.open) {
      e.preventDefault();
      modalPrompts.hide();
    }
  },
  true,
);

// ------------------------------------------------------------------ commands

Object.assign(commands, {
  queue() {
    const p = S.focused && panes.get(S.focused);
    const b = p && p.querySelector('.qbtn');
    if (b) toggleQueue(S.focused, b);
    else toast(translate('Önce bir oturuma odaklan.'));
  },
  compact: () => (S.focused ? compactSession(S.focused) : toast(translate('Önce bir oturuma odaklan.'))),
  search: () => modalSearch.show(),
  // from a notification's ✓ / ✕ buttons
  answerPermission: (a) => a && answerPermission(a.id, a.allow),
});
