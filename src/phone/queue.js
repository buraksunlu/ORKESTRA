'use strict';
// The queue panel of one session, with what the window's queue offers: each job's text, when it may go out
// (in turn, at a clock time, or once the usage limit resets), the model and effort to switch to, /clear or
// /compact before it and a pause after it; moving jobs up and down, editing, removing, sending the first one
// now, pausing the queue, and adding a job with all of these. ⑂ runs a queued job, or a prompt sent before
// (the last few, under the queue), now in a copy of the conversation. The Mac's window sends the jobs (flow.js);
// this only changes the list. Loaded after chat.js and sheet.js; uses app, el, $, call, sessionById, showToast
// and hhmm from phone.js, chat from chat.js, sheetPanel / removeSheet / choiceRow / MODEL_CHOICES /
// EFFORT_CHOICES from sheet.js, and Schedule from the window's schedule.js.

const queueSheet = {
  open: false,
  newText: '',
  newSettings: null,
  newSettingsOpen: false,
  editingId: null, // the job whose text is being changed
  editText: '',
  configuringId: null, // the job whose settings are open
  configSettings: null,
  drawnKey: '', // what the panel showed, so a new session list redraws it only when the queue changed
};

function openQueue() {
  queueSheet.open = true;
  queueSheet.newSettings = queueSheet.newSettings || plainSettings();
  renderQueue();
}

function closeQueue() {
  queueSheet.open = false;
  queueSheet.editingId = null;
  queueSheet.configuringId = null;
  removeSheet('queue-sheet');
}

// A new session list came. Drawing again while a text box in the panel has the focus would close the phone's
// keyboard, so then it waits for the next list.
function queueOnState() {
  if (!queueSheet.open) return;
  const s = sessionById(app.openId);
  if (!s) return closeQueue();
  const typing = document.activeElement && document.activeElement.closest && document.activeElement.closest('#queue-sheet');
  if (queueKey(s) !== queueSheet.drawnKey && !typing) renderQueue();
}

function queueKey(s) {
  return JSON.stringify([s.queuePaused, s.state, s.queue, recentSent()]);
}

function renderQueue() {
  const s = sessionById(app.openId);
  if (!queueSheet.open || !s) return closeQueue();
  queueSheet.drawnKey = queueKey(s);
  const panel = sheetPanel('queue-sheet', closeQueue);
  panel.appendChild(queueHead(s));
  if (!s.queue.length) panel.appendChild(el('div', 'sheet-note', translate('Kuyruk boş.')));
  s.queue.forEach((item, index) => panel.appendChild(jobCard(s, item, index)));
  panel.appendChild(newJobBox(s));
  const sent = recentSent();
  if (sent.length) panel.appendChild(sentPart(s, sent));
}

function queueHead(s) {
  const head = el('div', 'queue-head');
  const title = el('div', 'sheet-label', translate('Kuyruk'));
  if (s.queue.length) title.appendChild(el('span', 'sheet-now', String(s.queue.length)));
  const pause = el('button', 'queue-pause', s.queuePaused ? translate('Devam ettir') : translate('Duraklat'));
  pause.onclick = () => call('pauseQueue', s.id, !s.queuePaused);
  head.append(title, pause);
  return head;
}

// ---------------------------------------------------------------- one job

function jobCard(s, item, index) {
  const card = el('div', `job${index === 0 && s.queuePaused ? ' paused' : ''}`);
  if (queueSheet.editingId === item.id) {
    card.appendChild(editBox(s, item));
    return card;
  }
  const top = el('div', 'job-top');
  top.append(el('span', 'queue-number', `${index + 1}.`), el('span', 'queue-text', item.text));
  card.appendChild(top);
  const badges = jobBadges(item);
  if (badges.length) card.appendChild(el('div', 'job-badges', badges.join(' · ')));
  card.appendChild(jobActions(s, item, index));
  if (queueSheet.configuringId === item.id) card.appendChild(configureBox(s, item));
  return card;
}

// What a job will do besides sending its text, in the window's words.
function jobBadges(item) {
  const badges = [];
  if (item.kind === 'resume') badges.push(translate('⏰ {time} sonrası · limit sonrası devam', { time: hhmm(item.notBefore) }));
  else if (item.notBefore && item.notBefore > Date.now()) badges.push(`⏰ ${Schedule.whenText(item.notBefore)}`);
  if (item.model || item.effort) badges.push([item.model, item.effort].filter(Boolean).join(' · '));
  if (item.before) badges.push(translate('önce {command}', { command: `/${item.before}` }));
  if (item.pauseAfter) badges.push(translate('⏸ sonra duraklat'));
  return badges;
}

function jobActions(s, item, index) {
  const actions = el('div', 'job-actions');
  const last = index === s.queue.length - 1;
  actions.append(
    actionButton('chevronUp', translate('Yukarı'), index === 0, () => call('moveQueuedTo', s.id, item.id, index - 1)),
    actionButton('chevronDown', translate('Aşağı'), last, () => call('moveQueuedTo', s.id, item.id, index + 1)),
  );
  // The app's own "continue after the limit" job keeps its text and timing.
  if (item.kind !== 'resume') {
    actions.append(actionButton('pencil', translate('Düzenle'), false, () => startEditing(item)), actionButton('settings', translate('Ayarlar'), false, () => toggleConfigure(item)));
    actions.appendChild(actionButton('fork', translate('Fork: kopyada şimdi çalıştır'), false, () => forkAndOpen(s, 'forkQueued', item.id)));
  }
  actions.appendChild(actionButton('close', translate('Kuyruktan çıkar'), false, () => call('dequeue', s.id, item.id)));
  if (index === 0) actions.appendChild(sendNowButton(s));
  return actions;
}

function actionButton(iconName, label, disabled, onClick) {
  const button = setIcon(el('button', 'job-action'), iconName);
  button.type = 'button';
  button.disabled = disabled;
  button.setAttribute('aria-label', label);
  button.onclick = onClick;
  return button;
}

// Sends the first job now, past its time and a paused queue, when Claude is free.
function sendNowButton(s) {
  const button = el('button', 'job-send-now', translate('Şimdi gönder'));
  button.type = 'button';
  button.disabled = s.state !== 'done' && s.state !== 'idle';
  button.onclick = async () => {
    const result = await call('sendQueued', s.id, true);
    if (!result.ok) showToast(result.reason);
  };
  return button;
}

// ---------------------------------------------------------------- ⑂ fork

// The prompts sent last in this chat, newest first, as the chat read them (chat.js). Slash commands are left
// out: /clear or /compact in a copy does nothing worth a new session.
function recentSent() {
  const SHOWN = 3;
  const sent = [];
  for (let index = chat.items.length - 1; index >= 0 && sent.length < SHOWN; index--) {
    const item = chat.items[index];
    if (item.kind === 'user' && !item.text.startsWith('/')) sent.push(item.text);
  }
  return sent;
}

function sentPart(s, sent) {
  const part = el('div', 'sent-part');
  part.appendChild(el('div', 'sheet-label', translate('Son gönderilenler')));
  for (const text of sent) {
    const row = el('div', 'sent-row');
    const run = el('button', 'sent-fork', translate('⑂ Fork'));
    run.type = 'button';
    run.setAttribute('aria-label', translate('Fork: kopyada şimdi çalıştır'));
    run.onclick = () => forkAndOpen(s, 'forkPrompt', text, run);
    row.append(el('span', 'sent-text', text), run);
    part.appendChild(row);
  }
  part.appendChild(el('div', 'sheet-note', translate('Fork, sohbetin bir kopyasını açar ve promptu orada hemen çalıştırır; bu oturum kendi işine devam eder. İkisi aynı klasörde çalışır.')));
  return part;
}

// callName: forkQueued (what is a queued job's id) or forkPrompt (what is the prompt's text). The new
// session's chat opens once the Mac has started it.
async function forkAndOpen(s, callName, what, button) {
  if (button) button.disabled = true;
  try {
    const result = await call(callName, s.id, what);
    if (!result.ok) return showToast(result.reason);
    closeQueue();
    location.hash = `#/s/${encodeURIComponent(result.id)}`;
    showToast(translate('Fork açıldı; prompt orada çalışıyor.'));
  } catch {
    showToast(translate('Fork açılamadı.'));
  } finally {
    if (button) button.disabled = false;
  }
}

// ---------------------------------------------------------------- editing a job's text

function startEditing(item) {
  queueSheet.editingId = item.id;
  queueSheet.editText = item.text;
  queueSheet.configuringId = null;
  renderQueue();
  const box = $('#queue-sheet .job-edit');
  if (box) box.focus(); // still inside the tap, so the phone opens its keyboard
}

function editBox(s, item) {
  const wrap = el('div', 'job-edit-wrap');
  const box = el('textarea', 'job-edit');
  box.value = queueSheet.editText;
  box.rows = 3;
  box.oninput = () => (queueSheet.editText = box.value);
  const cancel = el('button', 'queue-pause', translate('Vazgeç'));
  cancel.onclick = () => {
    queueSheet.editingId = null;
    renderQueue();
  };
  const save = el('button', 'job-save', translate('Kaydet'));
  save.onclick = async () => {
    const saved = await call('editQueued', s.id, item.id, queueSheet.editText);
    if (!saved) return showToast(translate('Kaydedilemedi: iş gitmiş olabilir.'));
    queueSheet.editingId = null;
    renderQueue();
  };
  const buttons = el('div', 'job-buttons');
  buttons.append(cancel, save);
  wrap.append(box, buttons);
  return wrap;
}

// ---------------------------------------------------------------- a job's settings

function toggleConfigure(item) {
  const opening = queueSheet.configuringId !== item.id;
  queueSheet.configuringId = opening ? item.id : null;
  queueSheet.configSettings = opening ? settingsOf(item) : null;
  queueSheet.editingId = null;
  renderQueue();
}

function configureBox(s, item) {
  const wrap = el('div', 'job-settings');
  wrap.appendChild(settingsPanel(queueSheet.configSettings));
  const save = el('button', 'job-save', translate('Kaydet'));
  save.onclick = async () => {
    const payload = settingsPayload(queueSheet.configSettings);
    if (payload.error) return showToast(payload.error);
    const saved = await call('configureQueued', s.id, item.id, payload);
    if (!saved) return showToast(translate('Kaydedilemedi: iş gitmiş olabilir.'));
    queueSheet.configuringId = null;
    renderQueue();
  };
  wrap.appendChild(save);
  return wrap;
}

// ---------------------------------------------------------------- a new job

function newJobBox(s) {
  const wrap = el('div', 'new-job');
  const box = el('textarea', 'job-edit');
  box.rows = 2;
  box.placeholder = translate('Kuyruğa yeni iş…');
  box.value = queueSheet.newText;
  box.oninput = () => (queueSheet.newText = box.value);
  const gear = setIcon(el('button', `job-action${queueSheet.newSettingsOpen ? ' on' : ''}`), 'settings');
  gear.type = 'button';
  gear.setAttribute('aria-label', translate('Ayarlar'));
  gear.onclick = () => {
    queueSheet.newSettingsOpen = !queueSheet.newSettingsOpen;
    renderQueue();
  };
  const add = el('button', 'job-save', translate('Kuyruğa ekle'));
  add.onclick = () => addJob(s);
  const buttons = el('div', 'job-buttons');
  buttons.append(gear, el('span', 'job-summary', jobBadges(newJobPreview()).join(' · ')), add);
  wrap.append(box, buttons);
  if (queueSheet.newSettingsOpen) wrap.appendChild(settingsPanel(queueSheet.newSettings));
  return wrap;
}

// The new job as it would be saved, for its badges next to the add button.
function newJobPreview() {
  const settings = queueSheet.newSettings;
  const when = whenTime(settings.when);
  return { notBefore: when.time || null, model: settings.model, effort: settings.effort, before: settings.before, pauseAfter: settings.pauseAfter };
}

async function addJob(s) {
  const text = queueSheet.newText.trim();
  if (!text) return showToast(translate('Önce bir şey yaz.'));
  const payload = settingsPayload(queueSheet.newSettings);
  if (payload.error) return showToast(payload.error);
  const { notBefore, ...settings } = payload;
  const added = await call('enqueue', s.id, text, false, notBefore, settings);
  if (!added) return showToast(translate('Eklenemedi.'));
  queueSheet.newText = '';
  queueSheet.newSettings = plainSettings();
  queueSheet.newSettingsOpen = false;
  renderQueue();
}

// ---------------------------------------------------------------- settings, for a new job and a waiting one

function plainSettings() {
  return { when: { mode: 'now', clock: nextFullHour(), day: '' }, model: null, effort: null, before: null, pauseAfter: false };
}

function settingsOf(item) {
  const timed = item.notBefore && item.notBefore > Date.now();
  const clock = timed ? new Date(item.notBefore).toTimeString().slice(0, 5) : nextFullHour();
  const day = timed ? Schedule.dayOf(item.notBefore) : '';
  return { when: { mode: timed ? 'clock' : 'now', clock, day }, model: item.model || null, effort: item.effort || null, before: item.before || null, pauseAfter: !!item.pauseAfter };
}

function nextFullHour() {
  return `${String((new Date().getHours() + 1) % 24).padStart(2, '0')}:00`;
}

// The settings as the Mac stores them, or { error } when the time cannot be worked out.
function settingsPayload(settings) {
  const when = whenTime(settings.when);
  if (when.error) return when;
  return { notBefore: when.time, model: settings.model, effort: settings.effort, before: settings.before, pauseAfter: settings.pauseAfter };
}

function whenTime(choice) {
  if (choice.mode === 'clock') {
    const time = Schedule.atDayClock(choice.day, choice.clock);
    if (time) return { time };
    return { error: choice.day ? translate('Gelecekte bir gün ve saat seç.') : translate('Geçerli bir saat seç.') };
  }
  if (choice.mode === 'reset') {
    const time = Schedule.afterReset(app.limits);
    return time ? { time } : { error: translate('Limitin bir sonraki sıfırlanma saati henüz bilinmiyor.') };
  }
  return { time: null };
}

// Every pick changes `settings` in place and draws the panel again.
function settingsPanel(settings) {
  const panel = el('div', 'settings-panel');
  const pick = (key) => (value) => {
    settings[key] = value;
    renderQueue();
  };
  panel.append(settingRow(translate('Ne zaman'), whenControl(settings.when)));
  panel.append(settingRow(translate('Model'), choiceRow([{ value: null, label: translate('Aynı') }, ...MODEL_CHOICES.filter((choice) => choice.alias).map((choice) => ({ value: choice.alias, label: choice.label() }))], settings.model, pick('model'))));
  panel.append(settingRow(translate('Effort'), choiceRow([{ value: null, label: translate('Aynı') }, ...EFFORT_CHOICES.filter(Boolean).map((effort) => ({ value: effort, label: effort }))], settings.effort, pick('effort'))));
  panel.append(settingRow(translate('Önce'), choiceRow([{ value: null, label: '—' }, { value: 'clear', label: '/clear' }, { value: 'compact', label: '/compact' }], settings.before, pick('before'))));
  panel.append(choiceRow([{ value: true, label: translate('Bu iş gidince kuyruğu duraklat') }], settings.pauseAfter, () => pick('pauseAfter')(!settings.pauseAfter)));
  return panel;
}

function settingRow(label, control) {
  const row = el('div', 'setting-row');
  row.append(el('div', 'sheet-label', label), control);
  return row;
}

// In turn, on a day at a clock time (the phone's own date and time wheels), or a minute after the 5-hour limit
// resets. A day left empty means the next time the clock shows the time.
function whenControl(choice) {
  const wrap = el('div', 'when-control');
  const resetAt = Schedule.afterReset(app.limits);
  const options = [
    { value: 'now', label: translate('Sırayla') },
    { value: 'clock', label: translate('⏰ Saat') },
    { value: 'reset', label: resetAt ? translate('⏸ Limit ({time})', { time: hhmm(resetAt) }) : translate('⏸ Limit') },
  ];
  wrap.appendChild(
    choiceRow(options, choice.mode, (mode) => {
      choice.mode = mode;
      renderQueue();
    }),
  );
  if (choice.mode === 'clock') wrap.append(dayWheel(choice), timeWheel(choice));
  return wrap;
}

function dayWheel(choice) {
  const input = el('input', 'when-time when-day');
  input.type = 'date';
  input.min = Schedule.dayOf(Date.now());
  input.value = choice.day || '';
  input.setAttribute('aria-label', translate('Gün: boş bırakılırsa saatin bir sonraki gelişi'));
  input.onchange = () => {
    choice.day = input.value;
    renderQueue();
  };
  return input;
}

function timeWheel(choice) {
  const input = el('input', 'when-time');
  input.type = 'time';
  input.value = choice.clock;
  input.onchange = () => {
    choice.clock = input.value;
    renderQueue(); // the badges show the new time
  };
  return input;
}
