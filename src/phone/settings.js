'use strict';
// The phone's Settings page (#/settings): the theme, language, voice language, context warning and the Mac's
// switches, changed on the Mac (or the server) through setPhonePref (src/main/phonePrefs.js), so the window and
// the phone change together; and two settings of this phone only, notifications and the chat's text size. Uses
// app, el, $, call and showToast from phone.js, THEMES from the window's themes.js, and notifications, turnOn and
// turnOff from notify.js.

Object.assign(ICON_PATHS, {
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
});

// The chat's text size is this phone's own: kept in the page's storage, never sent to the Mac.
const CHAT_SIZE_KEY = 'orkestra-chat-size';
const CHAT_SIZES = [
  { value: 'small', label: () => translate('Küçük') },
  { value: 'normal', label: () => translate('Normal') },
  { value: 'large', label: () => translate('Büyük') },
];

// "Türkçe" and "English" are each written in their own language, so they are never translated.
const LANGUAGE_CHOICES = [
  { value: 'system', label: () => translate('Sistem dili') },
  { value: 'tr', label: () => 'Türkçe' },
  { value: 'en', label: () => 'English' },
];
const VOICE_CHOICES = [
  { value: 'auto', label: () => translate('Otomatik') },
  { value: 'tr', label: () => 'Türkçe' },
  { value: 'en', label: () => 'English' },
];
const WARN_CHOICES = [
  { value: 30, label: () => '%30' },
  { value: 50, label: () => '%50' },
  { value: 75, label: () => '%75' },
  { value: 0, label: () => translate('Uyarma') },
];

// The list header's gear: opens this page.
function settingsButton() {
  const button = setIcon(el('button', 'bell'), 'gear');
  button.setAttribute('aria-label', translate('Ayarlar'));
  button.onclick = () => (location.hash = '#/settings');
  return button;
}

function chatSize() {
  return localStorage.getItem(CHAT_SIZE_KEY) || 'normal';
}

function applyChatSize() {
  document.documentElement.dataset.chatSize = chatSize();
}

// Made again on every change and every new state from the Mac while it is open; the scroll stays where it was.
function renderSettingsPage() {
  const screen = $('#settings-screen');
  const oldBody = $('#settings-body');
  const scrollTop = oldBody ? oldBody.scrollTop : 0;
  screen.textContent = '';
  const top = el('div', 'page-top');
  top.appendChild(pageBack(translate('Oturumlar'), '')); // projects.js
  const body = el('div', 'settings-body');
  body.id = 'settings-body';
  body.append(el('h1', 'page-title', translate('Ayarlar')), themeSection(), generalSection(), hostSection(), phoneSection());
  screen.append(top, body);
  body.scrollTop = scrollTop;
}

function renderSettingsIfOpen() {
  if (!$('#settings-screen').hidden) renderSettingsPage();
}

// ---------------------------------------------------------------- the sections

function themeSection() {
  const grid = el('div', 'theme-grid');
  for (const theme of THEMES) grid.appendChild(themeTile(theme));
  return section(translate('Tema'), translate('Mac’le aynı tema; buradan değiştirmek Mac’i de değiştirir.'), [grid]);
}

// A small picture of the theme, drawn with its own tokens: the [data-theme] block applies to the tile itself.
function themeTile(theme) {
  const tile = el('button', `theme-tile${app.prefs.theme === theme.id ? ' sel' : ''}`);
  const swatch = el('span', 'theme-swatch');
  swatch.dataset.theme = theme.id;
  swatch.append(el('span', 'swatch-panel'), el('span', 'swatch-accent'));
  tile.append(swatch, el('span', 'theme-name', theme.name));
  tile.onclick = () => changeSetting('theme', theme.id);
  return tile;
}

function generalSection() {
  return section(translate('Genel'), null, [
    settingRow(translate('Dil'), choiceGroup('language', LANGUAGE_CHOICES)),
    settingRow(translate('Sesli mesaj dili'), choiceGroup('voiceLanguage', VOICE_CHOICES)),
    settingRow(translate('Sıkıştırma uyarısı'), choiceGroup('warnCtx', WARN_CHOICES), translate('Context bu orana gelince 🗜 düğmesi turuncu yanar.')),
  ]);
}

// The switches of the place the sessions run: the Mac's, or a server's. Keeping a Mac awake means nothing on a
// server, so that switch shows only while a Mac is there to keep awake.
function hostSection() {
  const rows = [settingRow(translate('Limit dolunca devam et'), switchFor('autoResume'), translate('Kullanım limiti sıfırlanınca bekleyen oturum kendiliğinden devam eder.'))];
  const macThere = app.host !== 'server' || (app.mac && app.mac.connected);
  if (macThere) rows.push(settingRow(translate('Uykuyu engelle'), switchFor('keepAwake'), translate('Claude çalışırken Mac uykuya geçmez.')));
  return section(app.host === 'server' ? translate('Sunucu') : 'Mac', null, rows);
}

function phoneSection() {
  const bell = switchButton(notifications.subscribed, async () => {
    if (notifications.subscribed) await turnOff();
    else await turnOn();
    renderSettingsIfOpen();
  });
  const sizes = el('div', 'seg');
  for (const size of CHAT_SIZES) {
    const button = el('button', `seg-btn${chatSize() === size.value ? ' sel' : ''}`, size.label());
    button.onclick = () => {
      localStorage.setItem(CHAT_SIZE_KEY, size.value);
      applyChatSize();
      renderSettingsPage();
    };
    sizes.appendChild(button);
  }
  return section(translate('Bu telefon'), null, [
    settingRow(translate('Bildirimler'), bell, translate('Bir oturum bitince ya da seni bekleyince haber verir.')),
    settingRow(translate('Sohbet yazı boyutu'), sizes),
  ]);
}

// ---------------------------------------------------------------- the parts

function section(title, note, children) {
  const box = el('section', 'settings-section');
  box.appendChild(el('div', 'sheet-label', title));
  if (note) box.appendChild(el('div', 'settings-note', note));
  const card = el('div', 'settings-card');
  card.append(...children);
  box.appendChild(card);
  return box;
}

function settingRow(label, control, help) {
  const row = el('div', 'pref-row');
  const text = el('div', 'pref-text');
  text.appendChild(el('div', 'pref-label', label));
  if (help) text.appendChild(el('div', 'pref-help', help));
  row.append(text, control);
  return row;
}

function choiceGroup(key, choices) {
  const group = el('div', 'seg');
  for (const choice of choices) {
    const button = el('button', `seg-btn${app.prefs[key] === choice.value ? ' sel' : ''}`, choice.label());
    button.onclick = () => changeSetting(key, choice.value);
    group.appendChild(button);
  }
  return group;
}

function switchFor(key) {
  return switchButton(!!app.prefs[key], () => changeSetting(key, !app.prefs[key]));
}

function switchButton(on, onTap) {
  const button = el('button', `switch${on ? ' on' : ''}`);
  button.setAttribute('role', 'switch');
  button.setAttribute('aria-checked', String(on));
  button.appendChild(el('span', 'switch-knob'));
  button.onclick = onTap;
  return button;
}

// Shown at once, then saved on the Mac; the Mac's next state confirms it, or puts back what it kept.
async function changeSetting(key, value) {
  app.prefs = { ...app.prefs, [key]: value };
  if (key === 'theme') applyPhoneTheme(value); // phone.js
  renderSettingsPage();
  try {
    const result = await call('setPhonePref', key, value);
    if (result && result.error) showToast(translate('Ayar kaydedilemedi: {error}', { error: result.error }));
  } catch (error) {
    showToast(translate('Ayar kaydedilemedi: {error}', { error: error.message }));
  }
}

applyChatSize();
