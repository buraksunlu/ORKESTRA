'use strict';
// The sheet that slides up from the bottom when the model chip in a chat is tapped: the session's model and
// effort (applied with the window's setModel, which restarts the session and keeps the conversation), /clear
// and /compact, and the queued prompts with a way to drop one or pause the queue. Loaded after chat.js; uses
// app, el, $, call, sessionById and showToast from phone.js.

const MODEL_CHOICES = [
  { alias: null, label: () => translate('Varsayılan') },
  { alias: 'fable', label: () => 'Fable' },
  { alias: 'opus', label: () => 'Opus' },
  { alias: 'sonnet', label: () => 'Sonnet' },
  { alias: 'haiku', label: () => 'Haiku' },
];
const EFFORT_CHOICES = [null, 'low', 'medium', 'high', 'xhigh', 'max'];

const sheet = { open: false, pick: { model: null, effort: null } };

function openSheet() {
  const s = sessionById(app.openId);
  if (!s) return;
  sheet.open = true;
  sheet.pick = { model: s.model || null, effort: s.effort || null };
  renderSheet();
}

function closeSheet() {
  sheet.open = false;
  const backdrop = $('#sheet-backdrop');
  if (backdrop) backdrop.remove();
}

// Drawn again on every pick and on every new session list (the queue may have moved on).
function renderSheet() {
  const s = sessionById(app.openId);
  if (!sheet.open || !s) return closeSheet();
  let backdrop = $('#sheet-backdrop');
  if (!backdrop) {
    backdrop = el('div', 'sheet-backdrop');
    backdrop.id = 'sheet-backdrop';
    backdrop.onclick = (event) => {
      if (event.target === backdrop) closeSheet();
    };
    document.body.appendChild(backdrop);
  }
  backdrop.textContent = '';
  const panel = el('div', 'sheet');
  panel.append(el('span', 'sheet-handle'), modelSection(s), commandSection(s));
  if (s.queue && s.queue.length) panel.appendChild(queueSection(s));
  backdrop.appendChild(panel);
}

// ---------------------------------------------------------------- model and effort

function modelSection(s) {
  const section = el('div', 'sheet-section');
  const label = el('div', 'sheet-label', translate('Model'));
  label.appendChild(el('span', 'sheet-now', translate('şu an {now}', { now: modelText(s) }))); // chat.js
  section.append(
    label,
    choiceRow(MODEL_CHOICES.map((choice) => ({ value: choice.alias, label: choice.label() })), sheet.pick.model, (value) => (sheet.pick.model = value)),
    el('div', 'sheet-label', translate('Effort')),
    choiceRow(EFFORT_CHOICES.map((effort) => ({ value: effort, label: effort || translate('varsayılan') })), sheet.pick.effort, (value) => (sheet.pick.effort = value)),
    el('div', 'sheet-note', translate('Yalnız bu sohbet için. Oturum yeniden başlar, konuşma kaldığı yerden sürer.')),
    applyButton(s),
  );
  return section;
}

function choiceRow(choices, picked, onPick) {
  const row = el('div', 'choice-row');
  for (const choice of choices) {
    const button = el('button', `choice${choice.value === picked ? ' sel' : ''}`, choice.label);
    button.onclick = () => {
      onPick(choice.value);
      renderSheet();
    };
    row.appendChild(button);
  }
  return row;
}

// Claude Code cannot change model in the middle of a turn, so the button waits until the session rests.
function applyButton(s) {
  const busy = s.state === 'running' || s.state === 'ask';
  const unchanged = sheet.pick.model === (s.model || null) && sheet.pick.effort === (s.effort || null);
  const button = el('button', 'sheet-apply', busy ? translate('Claude çalışırken değiştirilemez, bitmesini bekle.') : translate('Uygula'));
  button.disabled = busy || unchanged;
  button.onclick = async () => {
    button.disabled = true;
    const result = await call('setModel', s.id, { model: sheet.pick.model, effort: sheet.pick.effort });
    if (!result.ok) return showToast(result.reason);
    closeSheet();
    showToast(translate('Oturum yeni modelle yeniden başlıyor'));
  };
  return button;
}

// ---------------------------------------------------------------- commands

function commandSection(s) {
  const section = el('div', 'sheet-section');
  const row = el('div', 'command-row');
  row.append(commandButton(s, 'eraser', '/clear', translate('Boş context ile yeni konuşma')), commandButton(s, 'context', '/compact', translate('Konuşmayı özetle')));
  section.append(el('div', 'sheet-label', translate('Komutlar')), row);
  return section;
}

// Sent like the window's buttons: to the front of the queue, right away when Claude is free.
function commandButton(s, iconName, command, help) {
  const button = setIcon(el('button', 'command'), iconName);
  button.append(el('span', 'command-name', command), el('span', 'command-help', help));
  button.onclick = async () => {
    const result = await call('sendOrQueue', s.id, command, true);
    if (!result.ok) return showToast(result.reason);
    closeSheet();
    showToast(result.queued ? translate('Kuyruğa eklendi ({position}. sıra)', { position: result.position }) : translate('{command} gönderildi', { command }));
  };
  return button;
}

// ---------------------------------------------------------------- queue

function queueSection(s) {
  const section = el('div', 'sheet-section');
  const head = el('div', 'queue-head');
  const pause = el('button', 'queue-pause', s.queuePaused ? translate('Devam ettir') : translate('Duraklat'));
  pause.onclick = () => call('pauseQueue', s.id, !s.queuePaused);
  head.append(el('div', 'sheet-label', translate('Kuyruk')), pause);
  section.appendChild(head);
  s.queue.forEach((item, index) => section.appendChild(queueItem(s, item, index)));
  return section;
}

function queueItem(s, item, index) {
  const row = el('div', 'queue-item');
  const remove = setIcon(el('button', 'queue-remove'), 'close');
  remove.setAttribute('aria-label', translate('Kuyruktan çıkar'));
  remove.onclick = () => call('dequeue', s.id, item.id);
  row.append(el('span', 'queue-number', `${index + 1}.`), el('span', 'queue-text', item.text), remove);
  return row;
}
