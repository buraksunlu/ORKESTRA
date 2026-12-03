# Ayarlar ekranı ve dil seçeneği — tasarım

Tarih: 3 Aralık 2026 · Durum: onaylandı, uygulandı

## Amaç ve neden

ORKESTRA'nın ayarları dağınık: sıkıştırma uyarısı eşiği 🗜 düğmesine sağ tıkla, "uykuyu engelle" ve
"limit dolunca devam et" menü çubuğu simgesinden, varsayılan yazı boyutu hiçbir yerden değişmiyor.
Bunları tek bir ayarlar ekranında toplamak, ileride birlikte karar verilen yeni ayarları da oraya eklemek.

İlk yeni ayar dil: arayüz bugün yalnızca Türkçe. Hem kullanıcının kendisi hem de herkese açık repoyu
kullanacak başkaları için Türkçe ve İngilizce olsun.

## Hedefler

1. **Tek ayarlar ekranı:** ⚙ düğmesi (kenar çubuğu başlığı, `ORKESTRA … ⚙ 🕶 ＋`), ⌘, ve menüde "Ayarlar…".
2. **İlk ayarlar:** dil (Sistem dili / Türkçe / English), sıkıştırma uyarısı eşiği, limit dolunca devam et,
   Claude çalışırken uykuyu engelle, terminal yazı boyutu (bütün bölmeler için varsayılan).
3. **Kolay genişleme:** yeni bir ayar, ayar listesine bir satır eklemekle gelir.
4. **İki dilli arayüz:** pencere, menü çubuğu, menü çubuğu simgesi, sistem bildirimleri, diyaloglar ve ajana
   giden hazır komutlar (ana dala al) seçilen dilde.
5. **Varsayılan dil:** ilk açılışta "Sistem dili": macOS dili Türkçeyse Türkçe, değilse İngilizce.

## Hedef olmayanlar

- Üçüncü bir dil (yapı izin verir, ama bu sürümde yok).
- Claude Code'un kendi arayüzünün dili (terminalin içi Claude Code'a ait).
- Proje başına ayarlar; bunlar uygulama geneli ayarlar.

## Asla olmaması gerekenler

- Dil değiştirince açık terminallerin, oturumların ya da kuyruğun etkilenmesi.
- Çevirisi unutulmuş bir yazı yüzünden boş ya da bozuk bir arayüz (eksik çeviri Türkçe görünür).
- Kodun okunamaz hale gelmesi: kodda ekranda ne yazdığı görünmeye devam eder.

## Yaklaşımlar

- **A) Anahtarla çeviri** (`t('session.new')`, `tr.js` + `en.js`): standart, ama kodda ekrandaki yazı görünmez
  ve 300'ü aşkın yazıya anahtar adı uydurmak gerekir.
- **B) Türkçe yazının kendisi anahtar** (`translate('Yeni oturum')`, `en.js` Türkçe → İngilizce eşlemesi): kod okunur
  kalır, eksik eşleme Türkçe görünür. Türkçe yazı değişince İngilizcesi de güncellenmeli; bunu bir test yakalar.
- **Seçilen: B.** Kullanıcı kodu kendisi okuyabilmek istiyor; B bunu bozmadan repo kullanıcılarına tam İngilizce verir.

## Tasarım

### Çeviri çekirdeği

- `src/shared/i18n.js`: `translate(turkish, values)`, `setLanguage(lang)`, `language()`, `locale()`.
  Hem ana süreçte (`require`) hem arayüzde (klasik `<script>`) çalışır, `layout.js` gibi.
- `src/shared/en.js`: `{ 'Yeni oturum': 'New session', … }`.
- Değişken içeren yazılar yer tutucuyla: `translate('{count} dosya', { count })`. Anahtar her zaman düz bir
  metin sabitidir; `${…}` içeren şablon anahtar olmaz.
- Saat ve tarih biçimi `locale()` ile (`tr-TR` / `en-GB`, ikisi de 24 saat).
- Kenar çubuğu, modal pencereler gibi `index.html` içindeki sabit yazılar açılışta bir kez çevrilir: yazı
  düğümleri ve `title`, `placeholder`, `aria-label` öznitelikleri. Orijinal Türkçe saklanır, dil geri
  değişince oradan yeniden çevrilir.

### Dil seçimi

- Tercih `language`: `'system' | 'tr' | 'en'`, varsayılan `'system'`; `workspace.json` içindeki `prefs`'te.
- Ana süreç çözer: `'system'` ise `app.getPreferredSystemLanguages()[0]` `tr` ile başlıyorsa `tr`, değilse `en`.
- Çözülen dil arayüze her durum anlık görüntüsünde (`state`) gider. Dil değişince:
  - ana süreç menüyü ve menü çubuğu simgesini yeniden kurar;
  - arayüz pencereyi yeniden yüklemeden sabit yazıları yeniden çevirir, listeyi, bölme başlıklarını ve alt
    çubuğu yeniden çizer, açık açılır pencereleri kapatır. Terminallere dokunulmaz.

### Ayarlar ekranı

- Diğer modallar gibi bir modal (`#modal-settings`), kodu `src/renderer/settings.js`.
- Ayarlar bir listeden çizilir; her satır: etiket, açıklama, tür (seçim / sayı / onay kutusu), değeri okuma
  ve yazma. Yeni ayar = bu listeye bir satır.
- Değer değişince hemen uygulanır (ayrıca "Kaydet" yok).
- Yazı boyutu `localStorage.fontSize`'ta kalır (bugün de orada okunuyor); değişince bölme başına ayrı boyut
  verilmemiş bütün terminallere uygulanır.
- Eski yerler (🗜 sağ tık, menü çubuğu simgesi) çalışmaya devam eder.

### Testler

- Çekirdek: Türkçe/İngilizce, yer tutucu, eksik çevirinin Türkçe kalması, sistem dilinin çözülmesi.
- Kapsam: kaynaklardaki her `translate('…')` anahtarının `en.js`'te karşılığı var; `en.js`'te kullanılmayan anahtar yok;
  anahtar şablon (`${`) içermiyor.
- Unutulan yazı: arayüz ve ana süreç dosyalarında Türkçe harf (ğüşıöçİ) geçen ama `translate(` geçmeyen satırlar
  bilinen istisnalar dışında hata verir (örn. `toLocaleLowerCase('tr')`).

## Builder'a kalanlar

- Çevrilecek yazıların dosya dosya taranması ve İngilizce karşılıkların yazılması.
- Yeniden çizimde atlanan, açılışta bir kez kurulan yazıların bulunması.
- Ayarlar ekranının görünümü mevcut modal stillerini izler.
