'use strict';
// The settings window (⚙ / ⌘,): the app's preferences in a few sections, a menu of them on the left and the
// open one on the right. A new setting is one more entry in SETTINGS. Loaded after finder.js; uses $, el, S,
// ork, terms, paneFont, fitTerm, isDiff, renderDiffPane, Layout and closeModelMenu from app.js, and THEMES,
// applyTheme and appliedThemeId from themes.js.

// The sections in menu order: id, title (a function, so it is translated when drawn) and line icon (icons.js).
const SETTING_SECTIONS = [
  { id: 'appearance', title: () => translate('Tema ve görünüm'), icon: 'palette' },
  { id: 'general', title: () => translate('Genel'), icon: 'settings' },
  { id: 'shortcuts', title: () => translate('Kısayollar'), icon: 'keyboard' }, // help.js
  { id: 'learn', title: () => translate('Öğren'), icon: 'help' }, // the guided tour (tour.js)
  { id: 'brain', title: () => translate('İkinci beyin'), icon: 'saveDay' },
  { id: 'phone', title: () => translate('Telefon'), icon: 'remote' },
  { id: 'permissions', title: () => translate('İzinler'), icon: 'lock', macOnly: true }, // macOS's privacy settings
  { id: 'update', title: () => translate('Güncelleme'), icon: 'refresh' },
];

// Each setting: its section, label and help (functions, so they are translated when drawn), kind, and how to
// read and write its value. kind 'choice' has `choices` (drawn as joined buttons); 'toggle' is on/off; 'number'
// has `min` and `max`; 'path' is a folder or file picked with a dialog (`pick` says which); 'setup' is the
// new-vault button; 'update' rebuilds the installed app from its source folder; 'theme' is the theme cards.
const SETTINGS = [
  {
    section: 'appearance',
    label: () => translate('Tema'),
    help: () => translate('Renkler, yazı, köşeler, liste sıklığı ve terminal birlikte değişir. Durum renkleri her temada aynı anlamdadır.'),
    kind: 'theme',
  },
  {
    section: 'shortcuts',
    label: () => translate('Podium kısayolları'),
    help: () => (IS_WINDOWS
      ? translate('Değiştirmek için tuşuna tıkla, sonra yeni tuşlara bas: Ctrl+Shift ya da Ctrl+Alt+Shift ile. Esc vazgeçer.')
      : translate('Değiştirmek için tuşuna tıkla, sonra yeni tuşlara bas: ⌘ ile birlikte. Esc vazgeçer.')),
    kind: 'shortcuts',
  },
  {
    section: 'shortcuts',
    label: () => translate('Terminal ve Claude Code'),
    help: () => translate('Claude Code’un kendi tuşları ve komutları. Podium bunları değiştirmez.'),
    kind: 'shortcutReference',
  },
  {
    section: 'learn',
    label: () => translate('Karşılama'),
    help: () => translate('Podium’u altı perdede, gerçek pencerenin üstünde öğreten tur. İlk açılışta da gelir.'),
    kind: 'tourWelcome',
  },
  {
    section: 'learn',
    label: () => translate('Perdeler'),
    help: () => translate('Birini seç, kaldığın yerden ya da baştan oynat. İkinci beyin ve telefon perdeleri kurulumu da gösterir.'),
    kind: 'tour',
  },
  {
    section: 'phone',
    label: () => translate('Telefondan kontrol'),
    help: () => translate('Oturumları telefondan izle, prompt yaz, modeli değiştir, izinleri cevapla. Mac açık ve uyanık olmalı. Podium yalnız bu Mac içinde dinler; telefon ona Tailscale ile, kendi özel ağın üzerinden ulaşır.'),
    kind: 'toggle',
    read: () => !!S.prefs.phone,
    write: async (value) => {
      await ork.call('setPref', 'phone', value);
      modalSettings.render(); // the pairing row depends on it
    },
  },
  {
    section: 'phone',
    label: () => translate('Telefonu eşle'),
    help: () => translate("1. Tailscale'i Mac'e ve telefona aynı hesapla kur. 2. Komutu kopyala, Terminal'de bir kez çalıştır. 3. Bağlantıyı kopyala, iPhone'da Safari'ye yapıştır (aynı Apple hesabında pano telefona geçer). 4. Paylaş → Ana Ekrana Ekle."),
    kind: 'phoneLink',
  },
  {
    section: 'phone',
    label: () => translate('Sesli mesaj dili'),
    help: () => translate('Telefondan gelen sesli mesajlar bu dilde yazıya dökülür. Otomatik, kısa ya da gürültülü kayıtlarda dili yanlış tahmin edebilir.'),
    kind: 'choice',
    // "Türkçe" and "English" are each written in their own language, so they are never translated.
    choices: () => [
      { value: 'auto', label: translate('Otomatik') },
      { value: 'tr', label: 'Türkçe' },
      { value: 'en', label: 'English' },
    ],
    read: () => S.prefs.voiceLanguage || 'auto',
    write: (value) => ork.call('setPref', 'voiceLanguage', value),
  },
  {
    section: 'phone',
    label: () => translate('Ses için gerekenler'),
    help: () => translate('Sesli mesajı yazıya döken whisper ve modeli. Ses bu bilgisayardan çıkmaz.'),
    kind: 'voiceSetup',
  },
  {
    section: 'phone',
    label: () => translate('Eşlemeyi sıfırla'),
    help: () => translate('Yeni bir eşleme kodu üretir. Eşlenmiş telefonlar bağlanamaz, yeniden eşlenmeleri gerekir.'),
    kind: 'phoneReset',
  },
  {
    section: 'permissions',
    label: () => translate('Tam Disk Erişimi'),
    help: () => translate('Claude oturumları Podium’un içinde çalıştığı için macOS, bir oturum Masaüstü, Belgeler ya da Fotoğraflar’a her dokunduğunda Podium adına sorar. Tam Disk Erişimi açıkken bu sorular hiç gelmez. macOS bunu yalnız Sistem Ayarları’ndan açtırır: listede Podium’u aç, sorarsa Podium’u yeniden başlat.'),
    kind: 'permission',
    permission: 'fullDisk',
  },
  {
    section: 'permissions',
    label: () => translate('Sınırlı erişim'),
    help: () => translate('Tam Disk Erişimi vermek istemezsen: yalnız Masaüstü, Belgeler ve İndirilenler, her biri ayrı. İzin iste, macOS’un sorusunu açar. Bu üçünün dışındaki yerler için macOS yine sorar.'),
    kind: 'folderAccess',
  },
  {
    section: 'permissions',
    label: () => translate('Mikrofon'),
    help: () => translate('Masaüstündeki sesli mesaj için. Kapalıysa kayıt sessiz kalır.'),
    kind: 'permission',
    permission: 'microphone',
  },
  {
    section: 'update',
    label: () => translate('Podium güncellemesi'),
    help: () => (IS_WINDOWS
      ? translate('Yeni sürüm çıkınca alt barda haber verir. Güncelle, yenisini indirir ve hiçbir oturum çalışmıyorken kurup yeniden başlatır.')
      : translate('Yeni sürüm çıkınca (Homebrew ile kurulduysa) ya da kaynak klasörde yeni commit olunca alt barda haber verir. Güncelle, yenisini kurar ve hiçbir oturum çalışmıyorken yeniden başlatır.')),
    kind: 'update',
  },
  {
    section: 'general',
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
    section: 'general',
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
    section: 'general',
    label: () => translate('Otomatik sıkıştırma'),
    help: () => translate('Context bu kadar token dolunca Claude sohbeti sıkıştırır; %100 bu sayıdır. Varsayılan Opus\'ta 400K. Yeni açılan oturumlarda geçerli.'),
    kind: 'choice',
    choices: () => [
      { value: 'auto', label: translate('Varsayılan') },
      { value: 200000, label: '200K' },
      { value: 400000, label: '400K' },
      { value: 600000, label: '600K' },
      { value: 800000, label: '800K' },
      { value: 1000000, label: '1M' },
    ],
    read: () => S.prefs.compactWindow || 'auto',
    write: (value) => ork.call('setPref', 'compactWindow', value),
  },
  {
    section: 'general',
    label: () => translate('Limit dolunca devam et'),
    help: () => translate('Kullanım limiti sıfırlanınca bekleyen oturum kendiliğinden devam eder.'),
    kind: 'toggle',
    read: () => !!S.prefs.autoResume,
    write: (value) => ork.call('setPref', 'autoResume', value),
  },
  {
    section: 'general',
    label: () => translate('Uykuyu engelle'),
    help: () => translate('Claude çalışırken Mac uykuya geçmez.'),
    kind: 'toggle',
    read: () => !!S.prefs.keepAwake,
    write: (value) => ork.call('setPref', 'keepAwake', value),
  },
  {
    section: 'appearance',
    label: () => translate('Terminal yazı boyutu'),
    help: () => translate('Bütün bölmeler için. ⌘+ / ⌘− ile ayrı boyut verilen bölmeler kendi boyutunda kalır.'),
    kind: 'number',
    min: 8,
    max: 28,
    read: () => S.fontSize,
    write: (value) => setDefaultFontSize(value),
  },
  {
    section: 'brain',
    label: () => translate('Yeni ikinci beyin kur'),
    help: () => translate('Boş bir ikinci beyin (kasa) kurar: klasörler, not kuralları, günlük tur, ajanlar ve betikler. Not başlıkları Podium\'un dilinde olur. Kurulunca aşağıdaki üç klasör ayarı kendiliğinden dolar.'),
    kind: 'setup',
  },
  {
    section: 'brain',
    label: () => translate('Başlarken'),
    help: () => translate('Kurulumdan sonraki adımlar: Obsidian\'da açmak, ilk notlar, ilk günlük tur ve Bugün kartı. Her adımın düğmesi var; istersen hepsini Podium yapar.'),
    kind: 'guide',
  },
  {
    section: 'brain',
    label: () => translate('İkinci beyin klasörü'),
    help: () => translate('🧠 Günü kaydet notları bu kasaya yazar. Bu klasörde açılan oturumlar notlara girmez.'),
    kind: 'path',
    pick: 'pickFolder',
    read: () => S.prefs.brainVault,
    write: (value) => ork.call('setPref', 'brainVault', value),
  },
  {
    section: 'brain',
    label: () => translate('Notların yazılacağı klasör'),
    help: () => translate('Kasanın gelen kutusu, ör. 00-Inbox. Her not yeni bir dosya olur; var olan notlara dokunulmaz.'),
    kind: 'path',
    pick: 'pickFolder',
    read: () => S.prefs.brainInbox,
    write: (value) => ork.call('setPref', 'brainInbox', value),
  },
  {
    section: 'brain',
    label: () => translate('Not kuralları dosyası'),
    help: () => translate('İsteğe bağlı: notların biçimini ve gizlilik kurallarını anlatan dosya. Seçilmezse kısa bir oturum notu biçimi kullanılır.'),
    kind: 'path',
    pick: 'pickFile',
    read: () => S.prefs.brainRules,
    write: (value) => ork.call('setPref', 'brainRules', value),
  },
  {
    section: 'brain',
    label: () => translate('Kapanırken günü kaydet'),
    help: () => translate('⌘Q ile çıkarken henüz yazılmamış işler notlara yazılır. En fazla 25 sn bekler; yetişmeyen iş bir sonraki kayda kalır.'),
    kind: 'toggle',
    read: () => !!S.prefs.brainOnQuit,
    write: (value) => ork.call('setPref', 'brainOnQuit', value),
  },
  {
    section: 'brain',
    label: () => translate('Yeni oturuma proje özetini ver'),
    help: () => translate('Oturum açılınca ve /clear sonrası, kasadaki proje notunun özeti Claude\'a verilir: proje ne, yarım kalan işler, sıradaki adım. Böylece kaldığı yeri sormadan bilir.'),
    kind: 'toggle',
    read: () => S.prefs.brainContext !== false,
    write: (value) => ork.call('setPref', 'brainContext', value),
  },
  {
    section: 'general',
    label: () => translate('Aynı projedeki oturumlar birbirini görsün'),
    help: () => translate('Bir oturum işini bitirince, aynı projede açık diğer oturumlar bunu bir sonraki mesajlarıyla öğrenir (en fazla 5 satır). Kayıt Podium\'un kendi klasöründe tutulur, 2 günde silinir.'),
    kind: 'toggle',
    read: () => S.prefs.sharedLog !== false,
    write: (value) => ork.call('setPref', 'sharedLog', value),
  },
  {
    section: 'brain',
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
  section: SETTING_SECTIONS[0].id,
  // `section`: open at that section (the ? button opens Shortcuts).
  show(section) {
    closeModelMenu();
    if (section) this.section = section;
    this.open = true;
    $('#modal-settings').hidden = false;
    this.render();
  },
  hide() {
    stopShortcutRecording(); // help.js
    this.open = false;
    $('#modal-settings').hidden = true;
    const entry = S.focused && terms.get(S.focused);
    if (entry) entry.term.focus();
  },
  render() {
    renderSettingsMenu();
    const section = SETTING_SECTIONS.find((item) => item.id === this.section);
    $('#st-title').textContent = section.title();
    const list = $('#st-list');
    list.textContent = '';
    for (const setting of SETTINGS.filter((item) => item.section === this.section)) list.appendChild(settingRow(setting));
  },
};

// The left-hand menu: one button per section, the open one lit.
function renderSettingsMenu() {
  const menu = $('#st-nav-items');
  menu.textContent = '';
  for (const section of SETTING_SECTIONS.filter((item) => !(item.macOnly && IS_WINDOWS))) {
    const button = setIcon(el('button', `st-nav-item${section.id === modalSettings.section ? ' sel' : ''}`), section.icon, section.title());
    button.onclick = () => {
      stopShortcutRecording(); // help.js
      modalSettings.section = section.id;
      modalSettings.render();
      $('#st-list').scrollTop = 0;
    };
    menu.appendChild(button);
  }
}

// A setting's label and help on the left and its control on the right; the theme cards take the full width
// under the text.
function settingRow(setting) {
  const wide = ['theme', 'tour', 'shortcuts', 'shortcutReference'].includes(setting.kind);
  const row = el('div', `st-row${wide ? ' wide' : ''}`);
  row.dataset.kind = setting.kind; // the tour points at a setting by its kind (tourChapters.js)
  const text = el('div', 'st-text');
  text.append(el('div', 'st-label', setting.label()), el('div', 'st-help muted', setting.help()));
  row.append(text, settingControl(setting));
  return row;
}

function settingControl(setting) {
  if (setting.kind === 'theme') return themeControl();
  if (setting.kind === 'toggle') return toggleControl(setting);
  if (setting.kind === 'number') return numberControl(setting);
  if (setting.kind === 'path') return pathControl(setting);
  if (setting.kind === 'setup') return setupControl();
  if (setting.kind === 'guide') return guideControl();
  if (setting.kind === 'update') return updateControl();
  if (setting.kind === 'phoneLink') return phoneLinkControl();
  if (setting.kind === 'phoneReset') return phoneResetControl();
  if (setting.kind === 'voiceSetup') return voiceSetupControl();
  if (setting.kind === 'permission') return permissionControl(setting.permission);
  if (setting.kind === 'folderAccess') return folderAccessControl();
  if (setting.kind === 'tourWelcome') return tourWelcomeControl();
  if (setting.kind === 'tour') return tourActsControl();
  if (setting.kind === 'shortcuts') return shortcutsControl(); // help.js
  if (setting.kind === 'shortcutReference') return shortcutReferenceControl(); // help.js
  return choiceControl(setting);
}

// One card per theme. Each card carries its theme's data-theme attribute, so it is drawn in that theme's own
// colours, type and corners whatever the window wears.
function themeControl() {
  const grid = el('div', 'st-themes');
  for (const theme of THEMES) grid.appendChild(themeCard(theme));
  return grid;
}

function themeCard(theme) {
  const card = el('button', `st-theme${theme.id === appliedThemeId ? ' sel' : ''}`);
  card.dataset.theme = theme.id;
  const caption = el('span', 'st-theme-caption');
  const name = el('span', 'st-theme-name', theme.name);
  if (theme.id === appliedThemeId) name.appendChild(setIcon(el('span', 'st-theme-check'), 'check'));
  caption.append(name, el('span', 'st-theme-about', theme.about()));
  card.append(themePreview(), caption);
  card.onclick = async () => {
    applyTheme(theme.id); // at once; the saved preference follows
    await ork.call('setPref', 'theme', theme.id);
    modalSettings.render();
  };
  return card;
}

// A small drawing of the window in the card's theme: a sidebar with three rows (working, done, waiting) and a
// terminal with a prompt and the cursor.
function themePreview() {
  const preview = el('span', 'tp');
  const side = el('span', 'tp-side');
  for (const state of ['running', 'done', 'ask']) {
    const row = el('span', `tp-row ${state}`);
    row.append(el('span', 'tp-line'), el('span', 'tp-line short'));
    side.appendChild(row);
  }
  const terminal = el('span', 'tp-term');
  terminal.append(el('span', 'tp-line'), el('span', 'tp-line short'), el('span', 'tp-cursor'));
  preview.append(side, terminal);
  return preview;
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

// How far the new-vault guide is, and a button that opens it (brainGuide.js). Filled in once the main
// process answers; without a vault it says to set one up first.
function guideControl() {
  const wrap = el('div', 'st-setup');
  ork.call('brainGuideState').then((state) => {
    if (!state) {
      wrap.appendChild(el('span', 'muted', translate('Önce bir kasa kur ya da seç.')));
      return;
    }
    const behind = guideStepsBehind(state); // brainGuide.js
    const finished = behind === state.steps.length;
    wrap.appendChild(el('span', 'muted', `${behind} / ${state.steps.length}`));
    const open = el('button', 'btn ghost', finished ? translate('Göster') : translate('Devam et…'));
    open.onclick = openBrainGuide;
    wrap.appendChild(open);
  });
  return wrap;
}

// The installed commit and, when there is something to do, a button for it (updateAction in app.js).
function updateControl() {
  const wrap = el('div', 'st-setup');
  const update = S.appUpdate;
  if (!update) {
    wrap.appendChild(el('span', 'muted', translate('Yalnız Homebrew ya da npm run install-app ile kurulan app güncellenebilir.')));
    return wrap;
  }
  const installed = update.kind === 'release' ? `v${update.installed}` : update.installed;
  wrap.appendChild(el('span', 'muted', translate('Kurulu: {commit}', { commit: installed })));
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

// The phone's address and the two copy buttons. Filled in when phoneInfo answers (it asks Tailscale).
function phoneLinkControl() {
  const wrap = el('div', 'st-setup');
  if (!S.prefs.phone) {
    wrap.appendChild(el('span', 'muted', translate('Önce telefondan kontrolü aç.')));
    return wrap;
  }
  ork.call('phoneInfo').then((info) => fillPhoneLink(wrap, info));
  return wrap;
}

function fillPhoneLink(wrap, info) {
  const address = info.address ? info.address.replace(/^https:\/\//, '') : translate('Tailscale bulunamadı');
  wrap.appendChild(el('span', `st-path${info.address ? '' : ' muted'}`, address));
  const copyCommand = el('button', 'btn ghost', translate('Komutu kopyala'));
  copyCommand.onclick = () => {
    ork.clipboardWrite(info.serveCommand);
    toast(translate('Kopyalandı: {text}', { text: info.serveCommand }));
  };
  const copyLink = el('button', 'btn primary', translate('Bağlantıyı kopyala'));
  copyLink.onclick = async () => {
    await ork.call('copyPhoneLink');
    toast(translate("Eşleme bağlantısı kopyalandı; iPhone'da Safari'ye yapıştır."), 5000);
  };
  wrap.append(copyCommand, copyLink);
}

function phoneResetControl() {
  const button = el('button', 'btn ghost', translate('Sıfırla'));
  button.onclick = async () => {
    if (!window.confirm(translate('Eşlenmiş telefonlar bağlanamaz hale gelecek. Devam edilsin mi?'))) return;
    await ork.call('resetPhoneToken');
    toast(translate('Yeni eşleme kodu hazır.'));
  };
  return button;
}

// "Ready", or a button that downloads what voice messages miss after naming each file, where it comes from and its
// size (main.js installVoice). Progress shows in the toasts main sends.
function voiceSetupControl() {
  const wrap = el('div', 'st-setup');
  ork.call('voicePlan').then((items) => fillVoiceSetup(wrap, items));
  return wrap;
}

function fillVoiceSetup(wrap, items) {
  if (!items.length) {
    wrap.appendChild(el('span', 'st-permission on', translate('Hazır')));
    return;
  }
  const total = items.reduce((sum, item) => sum + (item.bytes || 0), 0);
  const button = el('button', 'btn primary', translate('İndir (~{size})', { size: megabytes(total) }));
  button.onclick = async () => {
    const list = items.map((item) => `• ${item.name} (${megabytes(item.bytes)})\n  ${item.url}`).join('\n');
    if (!window.confirm(translate('Şunlar indirilecek:\n\n{list}\n\nDevam edilsin mi?', { list }))) return;
    button.disabled = true;
    const result = await ork.call('installVoice');
    toast(result.ok ? translate('Sesli mesaj hazır.') : translate('İndirme yarıda kaldı: {error}', { error: result.error }));
    modalSettings.render();
  };
  wrap.appendChild(button);
}

function megabytes(bytes) {
  return `${Math.max(1, Math.round((bytes || 0) / 1e6))} MB`;
}

// A permission's state and the button that leads to it. Asked again whenever the section is drawn, and when the
// window comes back to the front (refreshPermissionsOnFocus: the user may have just turned it on).
function permissionControl(which) {
  const wrap = el('div', 'st-setup');
  ork.call('permissionInfo').then((info) => fillPermission(wrap, which, info));
  return wrap;
}

function fillPermission(wrap, which, info) {
  const state = which === 'fullDisk' ? fullDiskState(info.fullDisk) : microphoneState(info.microphone);
  wrap.appendChild(el('span', state.on ? 'st-permission on' : 'st-permission', state.text));
  if (state.on) return;
  const button = el('button', 'btn primary', state.button);
  button.onclick = async () => {
    if (which === 'microphone' && info.microphone === 'not-determined') await ork.call('askMicrophone');
    else await ork.call('openPermissionPane', which);
    modalSettings.render();
  };
  wrap.appendChild(button);
}

function fullDiskState(fullDisk) {
  if (fullDisk === true) return { on: true, text: translate('✓ Açık') };
  if (fullDisk === false) return { on: false, text: translate('Kapalı'), button: translate('Sistem Ayarları’nda aç') };
  return { on: false, text: translate('Okunamadı'), button: translate('Sistem Ayarları’nda aç') };
}

function microphoneState(microphone) {
  if (microphone === 'granted') return { on: true, text: translate('✓ Açık') };
  if (microphone === 'not-determined') return { on: false, text: translate('Henüz sorulmadı'), button: translate('İzin iste') };
  return { on: false, text: translate('Kapalı'), button: translate('Sistem Ayarları’nda aç') };
}

// Settings → Learn (tour.js): the welcome stage, and every act with its state and a button to play it.
function tourWelcomeControl() {
  const button = el('button', 'btn primary', translate('Karşılamayı aç'));
  button.onclick = () => tourWelcome();
  return button;
}

function tourActsControl() {
  const list = el('div', 'st-tour-acts');
  TOUR_CHAPTERS.forEach((chapter, index) => {
    const done = tourDoneIds().includes(chapter.id);
    const line = el('div', 'st-tour-act');
    line.append(el('span', 'st-tour-num', String(index + 1)), el('span', 'st-tour-title', chapter.title()), el('span', 'st-tour-text muted', chapter.summary()));
    line.appendChild(el('span', done ? 'st-permission on' : 'st-tour-len muted', done ? translate('✓ bitti') : translate('{m} dk', { m: chapter.minutes })));
    const play = el('button', 'btn', done ? translate('Tekrar') : translate('Başlat'));
    play.onclick = () => startTourChapter(chapter.id);
    line.appendChild(play);
    list.appendChild(line);
  });
  return list;
}

// Limited access: one line per folder, its state and, when it is not on, the button that asks for it.
const FOLDER_NAMES = { desktop: () => translate('Masaüstü'), documents: () => translate('Belgeler'), downloads: () => translate('İndirilenler') };

function folderAccessControl() {
  const wrap = el('div', 'st-folders');
  ork.call('permissionInfo').then((info) => {
    for (const which of Object.keys(FOLDER_NAMES)) wrap.appendChild(folderLine(which, info.folders[which]));
  });
  return wrap;
}

function folderLine(which, state) {
  const line = el('div', 'st-folder');
  line.appendChild(el('span', 'st-folder-name', FOLDER_NAMES[which]()));
  const shown = folderState(state);
  line.appendChild(el('span', state === 'granted' ? 'st-permission on' : 'st-permission', shown.text));
  if (state === 'granted') {
    line.appendChild(el('span')); // the button's column stays, so the names and states line up
    return line;
  }
  const button = el('button', 'btn', shown.button);
  button.onclick = async () => {
    // Not asked yet: reading the folder brings up macOS's question. Refused once: only System Settings can change it.
    if (state === 'not-asked') await ork.call('askFolder', which);
    else await ork.call('openPermissionPane', 'folders');
    modalSettings.render();
  };
  line.appendChild(button);
  return line;
}

function folderState(state) {
  if (state === 'granted') return { text: translate('✓ Açık') };
  if (state === 'not-asked') return { text: translate('Henüz sorulmadı'), button: translate('İzin iste') };
  if (state === 'denied') return { text: translate('Kapalı'), button: translate('Sistem Ayarları’nda aç') };
  return { text: translate('Okunamadı'), button: translate('Sistem Ayarları’nda aç') };
}

// Re-reads the permissions when the window comes back to the front (from System Settings). Called by app.js.
function refreshPermissionsOnFocus() {
  if (modalSettings.open && modalSettings.section === 'permissions') modalSettings.render();
}

async function setupVault(linkToClaude) {
  if (S.prefs.brainVault && !window.confirm(translate('Ayarlar yeni kasaya geçecek; şu anki kasa olduğu gibi kalır. Devam edilsin mi?'))) return;
  const result = await ork.call('setupVault', linkToClaude);
  if (!result) return;
  if (result.error === 'not-empty') return toast(translate('Orada aynı adlı dolu bir klasör var; başka bir yer seç.'), 5000);
  if (result.error) return toast(translate('Kurulamadı: {error}', { error: result.error }), 6000);
  modalSettings.render();
  openBrainGuide(); // brainGuide.js: what to do next, step by step
}

// Joined buttons, one per choice, the current one lit. Every choice list here has two to four entries.
function choiceControl(setting) {
  const control = el('div', 'seg-ctl st-seg');
  const current = String(setting.read());
  for (const choice of setting.choices()) {
    const button = el('button', String(choice.value) === current ? 'sel' : '', choice.label);
    button.onclick = async () => {
      await setting.write(choice.value);
      modalSettings.render();
    };
    control.appendChild(button);
  }
  return control;
}

// An on/off switch: a checkbox drawn as a sliding knob (styles.css .st-switch).
function toggleControl(setting) {
  const box = el('input', 'st-switch');
  box.type = 'checkbox';
  box.checked = setting.read();
  box.onchange = () => setting.write(box.checked);
  return box;
}

// − value +, kept between `min` and `max`.
function numberControl(setting) {
  const stepper = el('div', 'st-stepper');
  const value = setting.read();
  const less = el('button', 'st-step', '−');
  const more = el('button', 'st-step', '+');
  less.disabled = value <= setting.min;
  more.disabled = value >= setting.max;
  less.onclick = () => changeNumber(setting, value - 1);
  more.onclick = () => changeNumber(setting, value + 1);
  stepper.append(less, el('span', 'st-step-value', String(value)), more);
  return stepper;
}

function changeNumber(setting, value) {
  setting.write(Math.max(setting.min, Math.min(setting.max, value)));
  modalSettings.render();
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
