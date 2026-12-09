'use strict';
// The guided tour's acts (tour.js plays them). Each step has: target, a CSS selector of what it is about (looked
// for in the focused pane first), or null when there is nothing to point at; title and text, functions so they are
// translated when shown; and optionally open, a Settings section to open first, and tryIt, a hint and a check that
// tells when the user has done it (the tour then moves on by itself).

const TOUR_CHAPTERS = [
  {
    id: 'basics',
    title: () => translate('Temeller'),
    summary: () => translate('Oturum aç, renklerin anlamı, bölmeler, alt çubuk.'),
    minutes: 2,
    steps: [
      { target: '#btn-quick', title: () => translate('Yeni oturum'), text: () => translate('Bir klasör seç, Claude orada çalışmaya başlar. Kısayol: ⌘N.') },
      { target: '#list', title: () => translate('Oturum listesi'), text: () => translate('Renk durumu söyler: sarı çalışıyor, turuncu seni bekliyor, yeşil bitti, mavi limitte. ⌘J seni bekleyene götürür.') },
      { target: '#grid', title: () => translate('Bölmeler'), text: () => translate('Oturumları yan yana aç, başlığından sürükleyip yerleştir. ⌘1…9 ile aralarında geç.') },
      { target: '#bar', title: () => translate('Alt çubuk'), text: () => translate('5 saatlik ve haftalık limit, harcama ve oturum sayısı hep burada.') },
      { target: '#btn-help', title: () => translate('Kısayollar'), text: () => translate('Bütün kısayollar ve komutlar burada. Bu turu da Ayarlar → Öğren’den yeniden açabilirsin.') },
    ],
  },
  {
    id: 'queue',
    title: () => translate('Oturumlar ve kuyruk'),
    summary: () => translate('Kuyruk, fork, model ve effort, context, sesli mesaj.'),
    minutes: 3,
    steps: [
      {
        target: '.pane-head .qbtn',
        title: () => translate('Kuyruk'),
        text: () => translate('Claude çalışırken sıradaki işleri buraya yaz; biri bitince diğeri kendiliğinden gider. ⑂ bir işi beklemeden, konuşmanın kopyasında yaptırır.'),
        tryIt: { hint: () => translate('Şimdi dene: ≡ düğmesine tıkla'), done: () => !!(modelMenu && modelMenu.dataset.queueFor) },
      },
      { target: '.pane-head .mchip', title: () => translate('Model ve effort'), text: () => translate('Bu oturumun modelini ve ne kadar düşüneceğini (effort) seç. Yalnız bu oturumu etkiler.') },
      { target: '.pane-head .cbtn', title: () => translate('Context'), text: () => translate('Konuşmanın ne kadar dolduğu. Dolmaya yakın tıkla: /compact ile sıkıştırır (⌘⇧K).') },
      { target: '.pane-head .mbtn', title: () => translate('Sesli mesaj'), text: () => translate('Konuş; söylediğin yazıya dökülüp prompt kutusuna gelir, Enter’a sen basarsın. ⌘⇧R.') },
      { target: null, title: () => translate('Toplu mesaj ve değişiklikler'), text: () => translate('⌘⇧B aynı mesajı birden çok oturuma yollar. ⌘⇧D, oturumun değiştirdiği dosyaları diff olarak gösterir.') },
    ],
  },
  {
    id: 'agents',
    title: () => translate('Paralel ajanlar'),
    summary: () => translate('Aynı projede ayrı dallarda çalışan Claude’lar.'),
    minutes: 2,
    steps: [
      { target: '#btn-quick', title: () => translate('Worktree’de aç'), text: () => translate('Yeni oturumda bir proje seç ve ⎇ Yeni worktree’de aç: Claude ayrı bir dalda, ana klasöre dokunmadan çalışır.') },
      { target: '#list', title: () => translate('Ajanları izle'), text: () => translate('⎇ işaretli satırlar worktree’deki ajanlardır; ↑ sayısı ana daldan kaç commit önde olduklarını gösterir.') },
      { target: null, title: () => translate('Ana dala al'), text: () => translate('İş bitince bölme başlığındaki ⎇ menüsünden “ana dala al” de: ajan önce ana dalı kendine birleştirir, sonra Podium dalı ana dala alır.') },
    ],
  },
  {
    id: 'spaces',
    title: () => translate('Çalışma alanları ve arama'),
    summary: () => translate('Oturumları kaydet, hızlı geçiş, bütün konuşmalarda ara.'),
    minutes: 2,
    steps: [
      { target: '.sp-add', title: () => translate('Çalışma alanı'), text: () => translate('Ekrandaki oturumları bir arada kaydet, sonra tek tıkla hepsini geri aç. ⌘⇧S.') },
      {
        target: '#side-q',
        title: () => translate('Hızlı geçiş'),
        text: () => translate('Oturum, proje ya da çalışma alanının adını yaz, Enter’la git. ⌘K.'),
        tryIt: { hint: () => translate('Şimdi dene: arama kutusuna tıkla'), done: () => document.activeElement && document.activeElement.id === 'side-q' },
      },
      { target: null, title: () => translate('Bütün konuşmalarda ara'), text: () => translate('⌘⇧F: yazdıklarında ve Claude’un cevaplarında ara; kapanmış bir konuşmayı bulup kaldığı yerden aç.') },
      { target: '#btn-temp', title: () => translate('Geçici oturum'), text: () => translate('Masaüstünde açılır, listeye girmez, bölmeyi kapatınca biter. Hızlı bir soru için. ⌘⇧N.') },
    ],
  },
  {
    id: 'brain',
    title: () => translate('İkinci beyin'),
    summary: () => translate('Oturumlarından kendiliğinden not tutan kasa: kurulum.'),
    minutes: 2,
    setup: true,
    steps: [
      { target: '#btn-brain', title: () => translate('İkinci beyin nedir'), text: () => translate('Oturumlarından not tutan bir Obsidian kasası. Bu düğme günün işlerini nota yazar; Claude yeni oturumda kaldığı yeri bilir.') },
      { target: '.st-row[data-kind="setup"]', open: 'brain', title: () => translate('Kurulum'), text: () => translate('Kur’a bas ve bir klasör seç: klasörler, not kuralları, günlük tur ve betikler hazır gelir. Aşağıdaki ayarlar kendiliğinden dolar.') },
      { target: '#st-list', open: 'brain', title: () => translate('Kendiliğinden kayıt'), text: () => translate('Kurulunca oturumlar uzun bir konuşmadan sonra ve kapanırken notlara yazılır; yeni oturum, projenin özetiyle başlar.') },
    ],
  },
  {
    id: 'phone',
    title: () => translate('Telefonu bağla'),
    summary: () => translate('Oturumlar cebinde: Tailscale, eşleme, sesli mesaj.'),
    minutes: 3,
    setup: true,
    steps: [
      { target: '#st-list .st-row[data-kind="toggle"]', open: 'phone', title: () => translate('Telefon erişimi'), text: () => translate('Önce bunu aç. Telefon bu bilgisayara Tailscale ile, kendi özel ağın üzerinden ulaşır; iki cihaza da Tailscale’i aynı hesapla kur.') },
      { target: '.st-row[data-kind="phoneLink"]', open: 'phone', title: () => translate('Eşle'), text: () => translate('Komutu bir kez Terminal’de çalıştır, bağlantıyı telefonda aç ve Ana Ekrana Ekle. Artık oturumlarını telefondan izler, cevaplar, kuyruğa iş eklersin.') },
      { target: '.st-row[data-kind="voiceSetup"]', open: 'phone', title: () => translate('Sesli mesaj'), text: () => translate('Telefondan sesle yazmak için whisper ve modeli buradan indir. Ses bu bilgisayardan çıkmaz.') },
    ],
  },
];
