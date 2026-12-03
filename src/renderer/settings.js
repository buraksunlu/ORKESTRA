'use strict';
// The settings window (⚙ / ⌘,): every app preference in one list. A new setting is one more entry in SETTINGS.
// Loaded after finder.js; uses $, el, S, ork, terms, paneFont, fitTerm, isDiff, renderDiffPane, Layout and
// closeModelMenu from app.js.

// Each setting: label and help (functions, so they are translated when drawn), kind, and how to read and
// write its value. kind 'choice' has `choices`; 'toggle' is on/off; 'number' has `min` and `max`.
const SETTINGS = [
  {
    label: () => translate('Dil'),
    help: () => translate('Sistem dili: macOS Türkçeyse Türkçe, değilse İngilizce.'),
    kind: 'choice',
    // "Türkçe" and "English" are each written in their own language, so they are never translated.
    choices: () => [
      { value: 'system', label: translate('Sistem dili') },
      { value: 'tr', label: 'Türkçe' },
      { value: 'en', label: 'English' },
    ],
    read: () => S.prefs.language || 'system',
    write: (value) => ork.call('setPref', 'language', value),
  },
  {
    label: () => translate('Sıkıştırma uyarısı'),
    help: () => translate('Context bu orana gelince 🗜 düğmesi turuncu yanar.'),
    kind: 'choice',
    choices: () => [
      { value: 30, label: '%30' },
      { value: 50, label: translate('%50 (varsayılan)') },
      { value: 75, label: '%75' },
      { value: 0, label: translate('Uyarma') },
    ],
    read: () => S.prefs.warnCtx,
    write: (value) => ork.call('setPref', 'warnCtx', Number(value)),
  },
  {
    label: () => translate('Limit dolunca devam et'),
    help: () => translate('Kullanım limiti sıfırlanınca bekleyen oturum kendiliğinden devam eder.'),
    kind: 'toggle',
    read: () => !!S.prefs.autoResume,
    write: (value) => ork.call('setPref', 'autoResume', value),
  },
  {
    label: () => translate('Uykuyu engelle'),
    help: () => translate('Claude çalışırken Mac uykuya geçmez.'),
    kind: 'toggle',
    read: () => !!S.prefs.keepAwake,
    write: (value) => ork.call('setPref', 'keepAwake', value),
  },
  {
    label: () => translate('Terminal yazı boyutu'),
    help: () => translate('Bütün bölmeler için. ⌘+ / ⌘− ile ayrı boyut verilen bölmeler kendi boyutunda kalır.'),
    kind: 'number',
    min: 8,
    max: 28,
    read: () => S.fontSize,
    write: (value) => setDefaultFontSize(value),
  },
];

const modalSettings = {
  open: false,
  show() {
    closeModelMenu();
    this.open = true;
    $('#modal-settings').hidden = false;
    this.render();
  },
  hide() {
    this.open = false;
    $('#modal-settings').hidden = true;
    const entry = S.focused && terms.get(S.focused);
    if (entry) entry.term.focus();
  },
  render() {
    const list = $('#st-list');
    list.textContent = '';
    for (const setting of SETTINGS) list.appendChild(settingRow(setting));
  },
};

function settingRow(setting) {
  const row = el('div', 'st-row');
  const text = el('div', 'st-text');
  text.append(el('div', 'st-label', setting.label()), el('div', 'st-help muted', setting.help()));
  row.append(text, settingControl(setting));
  return row;
}

function settingControl(setting) {
  if (setting.kind === 'toggle') return toggleControl(setting);
  if (setting.kind === 'number') return numberControl(setting);
  return choiceControl(setting);
}

function choiceControl(setting) {
  const select = el('select', 'input st-control');
  for (const choice of setting.choices()) {
    const option = el('option', '', choice.label);
    option.value = String(choice.value);
    select.appendChild(option);
  }
  select.value = String(setting.read());
  select.onchange = () => setting.write(select.value);
  return select;
}

function toggleControl(setting) {
  const box = el('input', 'st-toggle');
  box.type = 'checkbox';
  box.checked = setting.read();
  box.onchange = () => setting.write(box.checked);
  return box;
}

function numberControl(setting) {
  const input = el('input', 'input st-control st-number');
  input.type = 'number';
  input.min = setting.min;
  input.max = setting.max;
  input.value = setting.read();
  input.onchange = () => {
    const value = Math.max(setting.min, Math.min(setting.max, Math.round(Number(input.value) || setting.read())));
    input.value = value;
    setting.write(value);
  };
  return input;
}

// The panes that follow the default font size: those without their own ⌘+/⌘− size.
function fontTargets(ownSizes, keys) {
  return keys.filter((key) => !(key in ownSizes));
}

function setDefaultFontSize(size) {
  S.fontSize = size;
  localStorage.setItem('fontSize', String(size));
  for (const key of fontTargets(paneFont, [...terms.keys()])) {
    terms.get(key).term.options.fontSize = size;
    if (S.visible.includes(key)) fitTerm(key);
  }
  const diffPanes = Layout.leaves(S.tree).filter(isDiff);
  for (const key of fontTargets(paneFont, diffPanes)) renderDiffPane(key);
}

if (typeof module !== 'undefined') {
  module.exports = { fontTargets };
} else {
  $('#btn-settings').onclick = () => modalSettings.show();
  $('#st-close').onclick = () => modalSettings.hide();
  $('#modal-settings').addEventListener('mousedown', (event) => {
    if (event.target.id === 'modal-settings') modalSettings.hide();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape' || !modalSettings.open) return;
    event.preventDefault();
    modalSettings.hide();
  });
}
