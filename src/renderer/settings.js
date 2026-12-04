'use strict';
// The settings window (⚙ / ⌘,): every app preference in one list. A new setting is one more entry in SETTINGS.
// Loaded after finder.js; uses $, el, S, ork, terms, paneFont, fitTerm, isDiff, renderDiffPane, Layout and
// closeModelMenu from app.js.

// Each setting: label and help (functions, so they are translated when drawn), kind, and how to read and
// write its value. kind 'choice' has `choices`; 'toggle' is on/off; 'number' has `min` and `max`;
// 'path' is a folder or file picked with a dialog (`pick` says which); 'setup' is the new-vault button;
// 'update' rebuilds the installed app from its source folder.
const SETTINGS = [
  {
    label: () => translate('Orkestra güncellemesi'),
    help: () => translate('Kaynak klasörde yeni commit olunca alt barda haber verir. Güncelle, app\'i oradan yeniden kurar ve hiçbir oturum çalışmıyorken yeniden başlatır.'),
    kind: 'update',
  },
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
  {
    label: () => translate('Yeni ikinci beyin kur'),
    help: () => translate('Boş bir ikinci beyin (kasa) kurar: klasörler, not kuralları, akşam turu, ajanlar ve betikler. Not başlıkları Orkestra\'nın dilinde olur. Kurulunca aşağıdaki üç klasör ayarı kendiliğinden dolar.'),
    kind: 'setup',
  },
  {
    label: () => translate('İkinci beyin klasörü'),
    help: () => translate('🧠 Günü kaydet notları bu kasaya yazar. Bu klasörde açılan oturumlar notlara girmez.'),
    kind: 'path',
    pick: 'pickFolder',
    read: () => S.prefs.brainVault,
    write: (value) => ork.call('setPref', 'brainVault', value),
  },
  {
    label: () => translate('Notların yazılacağı klasör'),
    help: () => translate('Kasanın gelen kutusu, ör. 00-Inbox. Her not yeni bir dosya olur; var olan notlara dokunulmaz.'),
    kind: 'path',
    pick: 'pickFolder',
    read: () => S.prefs.brainInbox,
    write: (value) => ork.call('setPref', 'brainInbox', value),
  },
  {
    label: () => translate('Not kuralları dosyası'),
    help: () => translate('İsteğe bağlı: notların biçimini ve gizlilik kurallarını anlatan dosya. Seçilmezse kısa bir oturum notu biçimi kullanılır.'),
    kind: 'path',
    pick: 'pickFile',
    read: () => S.prefs.brainRules,
    write: (value) => ork.call('setPref', 'brainRules', value),
  },
  {
    label: () => translate('Kapanırken günü kaydet'),
    help: () => translate('⌘Q ile çıkarken henüz yazılmamış işler notlara yazılır. En fazla 25 sn bekler; yetişmeyen iş bir sonraki kayda kalır.'),
    kind: 'toggle',
    read: () => !!S.prefs.brainOnQuit,
    write: (value) => ork.call('setPref', 'brainOnQuit', value),
  },
  {
    label: () => translate('Yeni oturuma proje özetini ver'),
    help: () => translate('Oturum açılınca ve /clear sonrası, kasadaki proje notunun özeti Claude\'a verilir: proje ne, yarım kalan işler, sıradaki adım. Böylece kaldığı yeri sormadan bilir.'),
    kind: 'toggle',
    read: () => S.prefs.brainContext !== false,
    write: (value) => ork.call('setPref', 'brainContext', value),
  },
  {
    label: () => translate('Aynı projedeki oturumlar birbirini görsün'),
    help: () => translate('Bir oturum işini bitirince, aynı projede açık diğer oturumlar bunu bir sonraki mesajlarıyla öğrenir (en fazla 5 satır). Kayıt Orkestra\'nın kendi klasöründe tutulur, 2 günde silinir.'),
    kind: 'toggle',
    read: () => S.prefs.sharedLog !== false,
    write: (value) => ork.call('setPref', 'sharedLog', value),
  },
  {
    label: () => translate('Not modeli'),
    help: () => translate('Notları yazan model. Haiku ucuz ve hızlı; Sonnet işi daha doğru okur, birkaç kat pahalıdır.'),
    kind: 'choice',
    choices: () => [
      { value: 'haiku', label: translate('Haiku (varsayılan)') },
      { value: 'sonnet', label: 'Sonnet' },
    ],
    read: () => S.prefs.brainModel || 'haiku',
    write: (value) => ork.call('setPref', 'brainModel', value),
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
  if (setting.kind === 'path') return pathControl(setting);
  if (setting.kind === 'setup') return setupControl();
  if (setting.kind === 'update') return updateControl();
  return choiceControl(setting);
}

// The chosen path (home shortened to ~), "Seç…" to pick another and × to clear it.
function pathControl(setting) {
  const wrap = el('div', 'st-path');
  const value = setting.read();
  const shown = el('span', `st-path-value${value ? '' : ' muted'}`, value ? value.replace(/^\/Users\/[^/]+/, '~') : translate('Seçilmedi'));
  shown.title = value || '';
  const choose = el('button', 'btn ghost', translate('Seç…'));
  choose.onclick = async () => {
    const picked = await ork.call(setting.pick);
    if (!picked) return;
    await setting.write(picked);
    modalSettings.render();
  };
  wrap.append(shown, choose);
  if (value) {
    const clear = el('button', 'btn ghost', '×');
    clear.title = translate('Kaldır');
    clear.onclick = async () => {
      await setting.write('');
      modalSettings.render();
    };
    wrap.appendChild(clear);
  }
  return wrap;
}

// "Kur…" and, before it, whether the vault's "for Claude" page is loaded into every Claude Code session.
function setupControl() {
  const wrap = el('div', 'st-setup');
  const linkLabel = el('label', 'st-setup-link muted');
  const linkBox = el('input', 'st-toggle');
  linkBox.type = 'checkbox';
  linkBox.checked = true;
  linkLabel.title = translate('~/.claude/CLAUDE.md dosyasının sonuna kasadaki "Claude için" sayfasını yükleyen tek bir satır eklenir.');
  linkLabel.append(linkBox, document.createTextNode(translate('Claude oturumlarına profili yükle')));
  const start = el('button', 'btn ghost', translate('Kur…'));
  start.onclick = () => setupVault(linkBox.checked);
  wrap.append(linkLabel, start);
  return wrap;
}

// The installed commit and, when there is something to do, a button for it (updateAction in app.js).
function updateControl() {
  const wrap = el('div', 'st-setup');
  const update = S.appUpdate;
  if (!update) {
    wrap.appendChild(el('span', 'muted', translate('Yalnız npm run install-app ile kurulan app güncellenebilir.')));
    return wrap;
  }
  wrap.appendChild(el('span', 'muted', translate('Kurulu: {commit}', { commit: update.installed })));
  if (update.state === 'current') {
    wrap.appendChild(el('span', 'muted', updateLabel(update)));
    return wrap;
  }
  const button = el('button', 'btn ghost', updateLabel(update));
  button.disabled = update.state === 'building';
  button.onclick = updateAction;
  wrap.appendChild(button);
  return wrap;
}

async function setupVault(linkToClaude) {
  if (S.prefs.brainVault && !window.confirm(translate('Ayarlar yeni kasaya geçecek; şu anki kasa olduğu gibi kalır. Devam edilsin mi?'))) return;
  const result = await ork.call('setupVault', linkToClaude);
  if (!result) return;
  if (result.error === 'not-empty') return toast(translate('Orada aynı adlı dolu bir klasör var; başka bir yer seç.'), 5000);
  if (result.error) return toast(translate('Kurulamadı: {error}', { error: result.error }), 6000);
  toast(translate('İkinci beyin kuruldu: {path}', { path: result.vault.replace(/^\/Users\/[^/]+/, '~') }), 6000);
  modalSettings.render();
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
