'use strict';
// Settings → Shortcuts (also the ? at the bottom left): Podium's own shortcuts for the Mac or for Windows (a switch
// picks which), each one changed by clicking its key and pressing new keys, then the keys for typing in a terminal
// pane and Claude Code's keys, message prefixes and common commands. Loaded after settings.js; uses $, el, S, ork,
// toast and translateStaticTexts from app.js and translate.js, Keys (shared/keys.js), Shortcuts
// (shared/shortcuts.js) and modalSettings (settings.js).

// Claude Code's ⌥ shortcuts (⌥P, ⌥T, ⌥B ...) are left out on purpose: the terminal has macOptionIsMeta off so the
// Turkish keyboard can type @ # { [ with ⌥, which means those shortcuts never reach Claude in Podium.

const KEY_LEGEND = '⌘ Command · ⌃ Control · ⌥ Option · ⇧ Shift';

// What each changeable command does (the ids of Shortcuts.COMMANDS), as the list names it.
function commandNames() {
  return {
    newSession: translate('Yeni oturum, worktree ya da eski bir konuşmaya devam'),
    temporarySession: translate('Masaüstünde geçici oturum (listeye eklenmez, kaydedilmez)'),
    settings: translate('Ayarlar'),
    nextWaiting: translate('Seni bekleyen sıradaki oturum (önce izinler, sonra bitenler)'),
    modelMenu: translate('Odaktaki sohbetin modeli ve effort\'u'),
    broadcast: translate('Toplu mesaj'),
    diff: translate('Odaktaki oturumun değişiklikleri (diff)'),
    queue: translate('Odaktaki oturumun kuyruğu'),
    compact: translate('Odaktaki oturumu sıkıştır (/compact)'),
    dictate: translate('Odaktaki oturuma sesli mesaj: konuş, tekrar bas, yazı prompt kutusuna gelir'),
    finder: translate('Hızlı geçiş: çalışma alanı, oturum, proje'),
    search: translate('Bütün konuşmalarda ara'),
    saveSpace: translate('Oturumları çalışma alanı olarak kaydet'),
    hidePane: translate('Bölmeyi ekrandan kaldır'),
    closeSession: translate('Oturumu kapat'),
    toggleSidebar: translate('Kenar çubuğunu aç/kapat'),
  };
}

// The keys that stay fixed (Shortcuts.fixedKeys), named when a new key would take one of them.
function fixedKeyNames() {
  return {
    focusIndex: translate('Listedeki oturuma geç'),
    openSpace: translate('Çalışma alanını aç'),
    copy: translate('Kopyala'),
    paste: translate('Yapıştır'),
    selectAll: translate('Tümünü seç'),
    fontSize: translate('Yazı boyutunu sıfırla'),
    devTools: translate('Geliştirici araçları'),
    quit: translate('Çık'),
    hide: translate('Gizle'),
    minimize: translate('Küçült'),
    reload: translate('Arayüzü yenile'),
    fullScreen: translate('Tam ekran'),
  };
}

// Podium's keys that can't be changed: ranges, text size and the mouse.
function fixedShortcuts() {
  return [
    { keys: '⌘1 – ⌘9', text: translate('Listedeki oturuma geç') },
    { keys: '⌘⌥1 – ⌘⌥9', text: translate('Çalışma alanını aç') },
    { keys: '⌘+ / ⌘− / ⌘0', text: translate('Odaktaki bölmenin yazı boyutu (terminal ya da diff)') },
    { keys: translate('⌘-tık'), text: translate('Toplu mesaj için oturum seç') },
    { keys: translate('Sağ tık'), text: translate('Oturumu yeniden adlandır ya da çalışma alanından çıkar') },
    { keys: translate('Başlıkta çift tık'), text: translate('Bölmedeki oturumun adını değiştir') },
    { keys: translate('Dosya sürükle'), text: translate('Dosyanın yolunu yazı kutusuna ekler; resimleri Claude ekler') },
    { keys: translate('⌥-tık 📡'), text: translate('Oturumu claude.ai\'de aç') },
  ];
}

// Typing in a pane: Podium's own keys first, then the editing keys of Claude's input box.
function terminalShortcuts() {
  return [
    { keys: '⇧Enter', text: translate('Yeni satır (göndermeden)') },
    { keys: '⌘C / ⌘V', text: translate('Kopyala / yapıştır; ⌘V resmi de yapıştırır') },
    { keys: translate('⌥-sürükle'), text: translate('Claude fareyi kullanırken de yazı seç') },
    { keys: '⌃A / ⌃E', text: translate('Satırın başına / sonuna git') },
    { keys: '⌃U', text: translate('İmleçten satır başına kadar sil') },
    { keys: '⌃K', text: translate('İmleçten satır sonuna kadar sil') },
    { keys: '⌃W', text: translate('Önceki kelimeyi sil') },
    { keys: '⌃Y', text: translate('Son sildiğini geri yapıştır') },
    { keys: '⌃_', text: translate('Son yazı değişikliğini geri al') },
    { keys: '↑ / ↓', text: translate('Önceki mesajlar (geçmiş)') },
    { keys: '⌃R', text: translate('Geçmişte ara') },
    { keys: '⌃L', text: translate('Ekranı yeniden çiz') },
    { keys: '⌃C', text: translate('Çalışanı durdur; boştayken kutuyu temizler, ikinci basış Claude\'dan çıkar') },
    { keys: '⌃D', text: translate('Claude\'dan çık (iki kez bas)') },
  ];
}

function claudeShortcuts() {
  return [
    { keys: 'Esc', text: translate('Claude\'u durdur (yapılan iş kalır) ya da izni reddet') },
    { keys: 'Esc Esc', text: translate('Boş kutuda geri sarma menüsü (rewind); yazı varken kutuyu temizler') },
    { keys: '⇧Tab', text: translate('İzin modunu değiştir: normal → düzenlemeleri kabul et → plan modu') },
    { keys: 'Tab', text: translate('Öneriyi kabul et; izin sorusunda yorum ekle') },
    { keys: '⌃O', text: translate('Konuşma dökümünü aç/kapat (transcript)') },
    { keys: '⌃T', text: translate('Görev listesini aç/kapat') },
    { keys: '⌃B', text: translate('Çalışan komutu ya da ajanı arka plana al') },
    { keys: '⌃G', text: translate('Mesajı metin editöründe yaz') },
    { keys: '⌃S', text: translate('Yazdığını kenara koy; kutu boşken geri getir') },
    { keys: '⌃V', text: translate('Panodaki resmi yapıştır') },
    { keys: '?', text: translate('Boş kutuda Claude\'un kendi kısayol listesi') },
  ];
}

// Characters that change what a message does when it starts with them.
function claudePrefixes() {
  return [
    { keys: '/', text: translate('Komut ya da skill çalıştır') },
    { keys: '!', text: translate('Shell komutunu doğrudan çalıştır; çıktısı konuşmaya eklenir') },
    { keys: '@', text: translate('Dosya ekle (yazdıkça tamamlanır)') },
  ];
}

function claudeCommands() {
  return [
    { keys: '/help', text: translate('Yardım ve bütün komutlar') },
    { keys: '/clear', text: translate('Boş context ile yeni konuşma') },
    { keys: '/compact', text: translate('Konuşmayı özetleyip context\'i boşalt (yanına talimat yazılabilir)') },
    { keys: '/context', text: translate('Context doluluğunu göster') },
    { keys: '/usage', text: translate('Maliyet, limitler ve kullanım') },
    { keys: '/model', text: translate('Modeli değiştir') },
    { keys: '/effort', text: translate('Effort seviyesini ayarla') },
    { keys: '/plan', text: translate('Plan moduna geç') },
    { keys: '/resume', text: translate('Eski bir konuşmaya devam et') },
    { keys: '/rewind', text: translate('Konuşmayı ve/veya kodu geri sar') },
    { keys: '/btw', text: translate('Geçmişe girmeyen yan soru sor') },
    { keys: '/init', text: translate('Proje için CLAUDE.md oluştur') },
    { keys: '/memory', text: translate('CLAUDE.md\'yi ve hafızayı düzenle') },
    { keys: '/permissions', text: translate('İzin kurallarını yönet') },
    { keys: '/config', text: translate('Claude Code ayarları') },
    { keys: '/mcp', text: translate('MCP sunucularını yönet') },
    { keys: '/diff', text: translate('Çalışma klasöründeki değişiklikleri incele') },
    { keys: '/code-review', text: translate('Değişikliklerde hata ara') },
    { keys: '/export', text: translate('Konuşmayı metin olarak dışa aktar') },
  ];
}

// Built each time the page is drawn, so the texts come in the current language.
function referenceSections() {
  return [
    { title: translate('Terminalde yazarken'), rows: terminalShortcuts() },
    { title: translate('Claude Code: kısayollar'), rows: claudeShortcuts() },
    { title: translate('Claude Code: mesajın başına'), rows: claudePrefixes() },
    { title: translate('Claude Code: sık kullanılan komutlar'), rows: claudeCommands() },
  ];
}

// ---- Podium's shortcuts, changed in place

// The command whose new key is awaited, what was wrong with the last key pressed, and the system whose keys are
// shown ('darwin' or 'win32'; this computer's at first, the Mac / Windows switch changes it).
const shortcutRecorder = { id: null, note: '', list: null, platform: ork.platform };

// The keys the user set for the system shown.
function userShortcuts() {
  return Shortcuts.customFor(S.prefs && S.prefs.shortcuts, shortcutRecorder.platform);
}

// A key label as the system shown names it: Windows' keys can be looked at on a Mac and the other way round.
function shownKeyNames(text) {
  return shortcutRecorder.platform === 'win32' ? Keys.windowsKeys(text) : text;
}

// The Shortcuts setting's control: one row per changeable command, then the fixed ones.
function shortcutsControl() {
  const box = el('div', 'sc-box');
  shortcutRecorder.list = box;
  drawShortcuts(box);
  return box;
}

function drawShortcuts(box) {
  box.textContent = '';
  box.appendChild(platformSwitch());
  const hint = otherSystemHint();
  if (hint) box.appendChild(el('div', 'sc-hint muted', hint));
  const names = commandNames();
  for (const command of Shortcuts.COMMANDS) box.appendChild(shortcutRow(command, names[command.id]));
  for (const row of fixedShortcuts()) box.appendChild(fixedShortcutRow(row));
  if (!Object.keys(userShortcuts()).length) return;
  const resetAll = el('button', 'btn sc-reset-all', translate('Hepsini varsayılana döndür'));
  resetAll.onclick = () => saveShortcuts({});
  box.appendChild(resetAll);
}

// Mac | Windows: which system's keys the list shows and changes. The names are not translated: they are names.
function platformSwitch() {
  const control = el('div', 'seg-ctl sc-platform');
  for (const [platform, name] of [['darwin', 'Mac'], ['win32', 'Windows']]) {
    const button = el('button', platform === shortcutRecorder.platform ? 'sel' : '', name);
    button.onclick = () => showPlatform(platform);
    control.appendChild(button);
  }
  return control;
}

function showPlatform(platform) {
  stopShortcutRecording();
  shortcutRecorder.platform = platform;
  redrawShortcuts();
}

// How to press the other system's keys on this keyboard, or '' while this computer's own keys are shown.
// Recording a Mac key on Windows takes Ctrl for ⌘ (keysAsShownSystem), since Windows keeps the Windows key.
function otherSystemHint() {
  if (shortcutRecorder.platform === ork.platform) return '';
  if (shortcutRecorder.platform === 'win32') return translate('Windows tuşları Ctrl+Shift ya da Ctrl+Alt+Shift ile çalışır; burada ⌃ (Control) ile bas.');
  return translate('Command tuşunun yerine burada Ctrl ile bas; Shift ve Alt aynı kalır.');
}

// A pressed key as the system shown reads it: on Windows, Ctrl stands for the Mac's ⌘.
function keysAsShownSystem(pressed) {
  const recordsMacOnWindows = shortcutRecorder.platform === 'darwin' && ork.platform === 'win32';
  if (!recordsMacOnWindows) return pressed;
  return { ...pressed, metaKey: pressed.ctrlKey, ctrlKey: false };
}

function shortcutRow(command, name) {
  const recording = shortcutRecorder.id === command.id;
  const row = el('div', `sc-row${recording ? ' recording' : ''}`);
  const accelerator = Shortcuts.acceleratorFor(command.id, userShortcuts());
  const keyButton = el('button', 'sc-key', recording ? translate('Tuşlara bas…') : shownKeyNames(Shortcuts.display(accelerator)));
  keyButton.title = recording ? translate('Esc vazgeçer') : translate('Değiştirmek için tıkla');
  keyButton.onclick = () => (recording ? stopShortcutRecording() : startShortcutRecording(command.id));
  row.append(el('div', 'sc-name', name), keyButton);
  if (command.id in userShortcuts()) row.appendChild(resetButton(command));
  if (recording && shortcutRecorder.note) row.appendChild(el('div', 'sc-note', shortcutRecorder.note));
  return row;
}

// ↺: the command goes back to its default key.
function resetButton(command) {
  const button = el('button', 'sc-reset', '↺');
  button.title = translate('Varsayılana dön ({key})', { key: shownKeyNames(Shortcuts.display(command.accelerator)) });
  button.onclick = () => {
    const next = { ...userShortcuts() };
    delete next[command.id];
    saveShortcuts(next);
  };
  return button;
}

function fixedShortcutRow(row) {
  const line = el('div', 'sc-row fixed');
  line.append(el('div', 'sc-name', row.text), el('kbd', 'sc-fixed-key', shownKeyNames(row.keys)));
  return line;
}

// While a command listens, the main process sends every key here instead of to the menu (main.js).
function startShortcutRecording(id) {
  shortcutRecorder.id = id;
  shortcutRecorder.note = '';
  ork.call('recordShortcut', true);
  redrawShortcuts();
}

function stopShortcutRecording() {
  if (!shortcutRecorder.id) return;
  shortcutRecorder.id = null;
  shortcutRecorder.note = '';
  ork.call('recordShortcut', false);
  redrawShortcuts();
}

function redrawShortcuts() {
  if (shortcutRecorder.list && shortcutRecorder.list.isConnected) drawShortcuts(shortcutRecorder.list);
}

const MODIFIER_CODE = /^(Meta|OS|Control|Alt|Shift)/;

function onShortcutKey(pressed) {
  const id = shortcutRecorder.id;
  if (!id || MODIFIER_CODE.test(pressed.code)) return; // ⌘ or ⇧ alone: the key itself is still coming
  const plain = !pressed.metaKey && !pressed.ctrlKey && !pressed.altKey && !pressed.shiftKey;
  if (pressed.code === 'Escape' && plain) return stopShortcutRecording();
  const platform = shortcutRecorder.platform;
  const result = Shortcuts.fromKeyEvent(keysAsShownSystem(pressed), platform);
  if (result.error) return showShortcutNote(shortcutKeyProblem(result.error));
  const clash = Shortcuts.conflictOf(result.accelerator, id, userShortcuts(), platform);
  if (clash) return showShortcutNote(clashNote(clash, result.accelerator));
  const next = { ...userShortcuts() };
  const command = Shortcuts.COMMANDS.find((item) => item.id === id);
  if (result.accelerator === command.accelerator) delete next[id];
  else next[id] = result.accelerator;
  shortcutRecorder.id = null;
  ork.call('recordShortcut', false);
  saveShortcuts(next);
}

function shortcutKeyProblem(error) {
  if (error === 'key') return translate('Harf, rakam ya da virgül kullan.');
  if (shortcutRecorder.platform === 'win32') return translate('Ctrl+Shift ya da Ctrl+Alt+Shift ile bas: öteki tuşlar terminalde Claude\'a gider.');
  return translate('⌘ ile birlikte bas: ⌘ olmadan basılan tuşlar terminalde Claude\'a gider.');
}

function clashNote(clash, accelerator) {
  const names = clash.fixed ? fixedKeyNames() : commandNames();
  return translate('{key} zaten kullanılıyor: {name}', { key: shownKeyNames(Shortcuts.display(accelerator)), name: names[clash.id] || clash.id });
}

function showShortcutNote(note) {
  shortcutRecorder.note = note;
  redrawShortcuts();
}

// Saves the shown system's keys next to the other system's; the menu is built again with this computer's set and
// every text that names a key names the new one.
async function saveShortcuts(next) {
  const saved = S.prefs && S.prefs.shortcuts;
  const all = {};
  for (const platform of Shortcuts.PLATFORMS) all[platform] = Shortcuts.customFor(saved, platform);
  all[shortcutRecorder.platform] = next;
  S.prefs = { ...S.prefs, shortcuts: all };
  if (I18n.setUserKeys(all[ork.platform])) translateStaticTexts();
  redrawShortcuts();
  await ork.call('setPref', 'shortcuts', all);
}

// ---- the reference lists under it

function shortcutReferenceControl() {
  const box = el('div', 'hp-list');
  box.appendChild(el('div', 'hp-legend muted', keyNames(KEY_LEGEND)));
  for (const section of referenceSections()) box.appendChild(helpSection(section));
  return box;
}

function helpSection(section) {
  const box = el('div', 'hp-section');
  box.appendChild(el('div', 'hp-title', section.title));
  for (const row of section.rows) box.appendChild(helpRow(row));
  return box;
}

function helpRow(row) {
  const line = el('div', 'hp-row');
  const keys = el('div', 'hp-keys');
  keys.appendChild(el('kbd', '', keyNames(row.keys)));
  line.append(keys, el('div', 'hp-text', row.text));
  return line;
}

ork.on('shortcut-key', onShortcutKey);
$('#btn-help').onclick = () => modalSettings.show('shortcuts');
