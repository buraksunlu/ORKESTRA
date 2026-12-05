'use strict';
// Panels that slide up from the bottom over a dimmed chat (sheetPanel), and the one the model chip opens: the
// session's model and effort (applied with the window's setModel, which restarts the session and keeps the
// conversation), and /clear and /compact. The queue has its own panel (queue.js). Loaded after chat.js; uses
// app, el, $, call, sessionById and showToast from phone.js and modelText from chat.js.

const MODEL_CHOICES = [
  { alias: null, label: () => translate('Varsayılan') },
  { alias: 'fable', label: () => 'Fable' },
  { alias: 'opus', label: () => 'Opus' },
  { alias: 'sonnet', label: () => 'Sonnet' },
  { alias: 'haiku', label: () => 'Haiku' },
];
const EFFORT_CHOICES = [null, 'low', 'medium', 'high', 'xhigh', 'max'];

// ---------------------------------------------------------------- the frame every panel uses

// An empty panel inside the backdrop with this id, made on first use and emptied when drawn again; a tap on the
// dimmed part runs onClose.
function sheetPanel(id, onClose) {
  let backdrop = document.getElementById(id);
  if (!backdrop) {
    backdrop = el('div', 'sheet-backdrop');
    backdrop.id = id;
    backdrop.onclick = (event) => {
      if (event.target === backdrop) onClose();
    };
    document.body.appendChild(backdrop);
  }
  backdrop.textContent = '';
  const panel = el('div', 'sheet');
  panel.appendChild(el('span', 'sheet-handle'));
  backdrop.appendChild(panel);
  return panel;
}

function removeSheet(id) {
  const backdrop = document.getElementById(id);
  if (backdrop) backdrop.remove();
}

// One button per choice, the picked one lit. onPick gets the value and draws again what depends on it.
function choiceRow(choices, picked, onPick) {
  const row = el('div', 'choice-row');
  for (const choice of choices) {
    const button = el('button', `choice${choice.value === picked ? ' sel' : ''}`, choice.label);
    button.type = 'button';
    button.onclick = () => onPick(choice.value);
    row.appendChild(button);
  }
  return row;
}

// ---------------------------------------------------------------- the model panel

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
  removeSheet('model-sheet');
}

// Drawn again on every pick and on every new session list (the session may have started or stopped working).
function renderSheet() {
  const s = sessionById(app.openId);
  if (!sheet.open || !s) return closeSheet();
  const panel = sheetPanel('model-sheet', closeSheet);
  panel.append(modelSection(s), commandSection(s));
}

function modelSection(s) {
  const section = el('div', 'sheet-section');
  const label = el('div', 'sheet-label', translate('Model'));
  label.appendChild(el('span', 'sheet-now', translate('şu an {now}', { now: modelText(s) }))); // chat.js
  const pickModel = (value) => {
    sheet.pick.model = value;
    renderSheet();
  };
  const pickEffort = (value) => {
    sheet.pick.effort = value;
    renderSheet();
  };
  section.append(
    label,
    choiceRow(MODEL_CHOICES.map((choice) => ({ value: choice.alias, label: choice.label() })), sheet.pick.model, pickModel),
    el('div', 'sheet-label', translate('Effort')),
    choiceRow(EFFORT_CHOICES.map((effort) => ({ value: effort, label: effort || translate('varsayılan') })), sheet.pick.effort, pickEffort),
    el('div', 'sheet-note', translate('Yalnız bu sohbet için. Oturum yeniden başlar, konuşma kaldığı yerden sürer.')),
    applyButton(s),
  );
  return section;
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
