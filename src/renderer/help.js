'use strict';
// The shortcuts window (? at the bottom left): Podium's own shortcuts, the keys for typing in a terminal pane, and
// Claude Code's keys, message prefixes and common commands. Loaded after settings.js; uses $, el, S, terms and
// closeModelMenu from app.js.

// Claude Code's ⌥ shortcuts (⌥P, ⌥T, ⌥B ...) are left out on purpose: the terminal has macOptionIsMeta off so the
// Turkish keyboard can type @ # { [ with ⌥, which means those shortcuts never reach Claude in Podium.

const KEY_LEGEND = '⌘ Command · ⌃ Control · ⌥ Option · ⇧ Shift';

// Same order and wording as the Shortcuts table in README.md, plus the mouse actions.
function orkestraShortcuts() {
  return [
    { keys: '⌘N', text: translate('Yeni oturum, worktree ya da eski bir konuşmaya devam') },
    { keys: '⌘⇧N', text: translate('Masaüstünde geçici oturum (listeye eklenmez, kaydedilmez)') },
    { keys: '⌘,', text: translate('Ayarlar') },
    { keys: '⌘J', text: translate('Seni bekleyen sıradaki oturum (önce izinler, sonra bitenler)') },
    { keys: '⌘1 – ⌘9', text: translate('Listedeki oturuma geç') },
    { keys: '⌘⇧M', text: translate('Odaktaki sohbetin modeli ve effort\'u') },
    { keys: '⌘⇧B', text: translate('Toplu mesaj') },
    { keys: '⌘⇧D', text: translate('Odaktaki oturumun değişiklikleri (diff)') },
    { keys: '⌘⇧L', text: translate('Odaktaki oturumun kuyruğu') },
    { keys: '⌘⇧K', text: translate('Odaktaki oturumu sıkıştır (/compact)') },
    { keys: '⌘⇧R', text: translate('Odaktaki oturuma sesli mesaj: konuş, tekrar bas, yazı prompt kutusuna gelir') },
    { keys: '⌘K', text: translate('Hızlı geçiş: çalışma alanı, oturum, proje') },
    { keys: '⌘⇧F', text: translate('Bütün konuşmalarda ara') },
    { keys: '⌘⇧S', text: translate('Oturumları çalışma alanı olarak kaydet') },
    { keys: '⌘⌥1 – ⌘⌥9', text: translate('Çalışma alanını aç') },
    { keys: '⌘W', text: translate('Bölmeyi ekrandan kaldır') },
    { keys: '⌘⇧W', text: translate('Oturumu kapat') },
    { keys: '⌘B', text: translate('Kenar çubuğunu aç/kapat') },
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

// Built each time the window opens, so the texts come in the current language.
function helpSections() {
  return [
    { title: 'Podium', rows: orkestraShortcuts() },
    { title: translate('Terminalde yazarken'), rows: terminalShortcuts() },
    { title: translate('Claude Code: kısayollar'), rows: claudeShortcuts() },
    { title: translate('Claude Code: mesajın başına'), rows: claudePrefixes() },
    { title: translate('Claude Code: sık kullanılan komutlar'), rows: claudeCommands() },
  ];
}

const modalHelp = {
  open: false,
  show() {
    closeModelMenu();
    this.open = true;
    $('#modal-help').hidden = false;
    this.render();
  },
  hide() {
    this.open = false;
    $('#modal-help').hidden = true;
    const entry = S.focused && terms.get(S.focused);
    if (entry) entry.term.focus();
  },
  render() {
    const list = $('#hp-list');
    list.textContent = '';
    list.appendChild(el('div', 'hp-legend muted', keyNames(KEY_LEGEND)));
    for (const section of helpSections()) list.appendChild(helpSection(section));
    list.scrollTop = 0;
  },
};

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

$('#btn-help').onclick = () => modalHelp.show();
$('#hp-close').onclick = () => modalHelp.hide();
$('#modal-help').addEventListener('mousedown', (event) => {
  if (event.target.id === 'modal-help') modalHelp.hide();
});
document.addEventListener('keydown', (event) => {
  if (event.key !== 'Escape' || !modalHelp.open) return;
  event.preventDefault();
  modalHelp.hide();
});
