# Paralel ajanlar için worktree akışı — tasarım

Tarih: 3 Aralık 2026 · Durum: onaylandı, uygulandı

## Amaç ve neden

Aynı projede birden fazla Claude oturumu (ajan) aynı anda, birbirinden bağımsız işler üzerinde çalışsın.
İşler bağımsız ama aynı dosyalara dokunabilir. `claude --worktree <ad>` her ajana kendi klasörünü ve dalını verir,
böylece çalışırken birbirlerinin dosyasını ezmezler. Ama worktree çakışmayı **ortadan kaldırmaz, sona erteler**:
çakışma, dallar ana dala birleştirilirken çıkar.

ORKESTRA bugün worktree'de oturum açabiliyor (⌘N → proje → "⎇ Yeni worktree'de aç"), ama işin sonunu
desteklemiyor: çakışmayı erken görmek, işi ana dala güvenle almak, worktree'yi temizlemek. Bu tasarım o boşluğu doldurur.

## Hedefler

1. **Erken uyarı:** İki worktree (ya da bir worktree ile ana dal) aynı dosyayı değiştiriyorsa bunu iş bitmeden görmek.
2. **Güvenli birleştirme:** "Ana dala al" tek tıkla; çakışmayı o kodu yazan ajan kendi worktree'sinde çözer,
   ana dala son adımı ORKESTRA yalnızca çakışmasız (fast-forward) olduğunda atar.
3. **Temizlik:** Birleştirilen worktree'nin klasörünü ve dalını tek tıkla silmek.
4. **Hızlı başlatma:** Açık bir projeden tek tıkla yeni bir paralel ajan açmak.

## Hedef olmayanlar (bu sürümde yok)

- GitHub pull request akışı, push.
- Rebase; geçmişi yeniden yazan her şey.
- Aynı işin alternatif denemelerini karşılaştırıp seçme.
- Ortak kaynakların ayrılması (aynı yerel veritabanı, aynı port). Kılavuzda uyarı olarak anlatılır.

## Asla olmaması gerekenler

- Ana dalın yarım birleştirme (çakışma) hâlinde kalması.
- Ana dala girmemiş işin sessizce silinmesi.
- ORKESTRA'nın kendiliğinden push yapması.

## Yaklaşımlar

| | Yaklaşım | Artı | Eksi |
|---|---|---|---|
| A | Her şeyi ORKESTRA yapar (`git merge` dahil) | Öngörülebilir | Çakışmayı bağlamı bilmeyen kişi çözer; ana dal yarım kalabilir |
| B | Her şeyi ajanlar yapar (ORKESTRA yalnızca prompt gönderir) | En az kod | git'i tamamen modele bırakır; hataları ORKESTRA fark etmez |
| **C** | **Karışık: kesin işler ORKESTRA'da, düşünme gerektiren işler ajanda** | Çakışma ana dala taşmaz; çözümü bağlamı bilen ajan yapar | A'dan biraz daha fazla parça |

**Seçilen: C** (kullanıcı seçti, 3 Aralık 2026).

## Tasarım

### 1. Kavramlar

- **Depo:** Aynı git deposuna ait bütün klasörler (`git rev-parse --git-common-dir` aynı olanlar).
- **Ana klasör:** Deponun asıl klasörü (worktree olmayan, `--git-dir` ile `--git-common-dir` aynı olan).
- **Ana dal:** Ana klasörde o an açık olan dal (çoğunlukla `main`). Başka bir ad varsayılmaz, ekranda adıyla gösterilir.
- **Worktree'ler:** `git worktree list --porcelain` ne diyorsa o; ORKESTRA dışında açılmış olanlar da dahil.
  Bir oturumun worktree klasörü, zaten tutulan `liveCwd`'dir.

### 2. Worktree bilgisi (her worktree için)

- Dal adı, ana dala göre önde/geride commit sayısı (`git rev-list --left-right --count <ana dal>...<dal>`).
- **Değişen dosyalar:** ana dalla ortak atadan (merge-base) beri dalda değişenler + henüz commit'lenmemiş değişiklikler.
- **Ana dalda değişenler:** aynı ortak atadan beri ana dalda değişen dosyalar.
- **Ortak dosyalar (çakışma riski):** bu worktree'nin değişen dosyalarının, aynı depodaki diğer worktree'lerin
  değişen dosyalarıyla ve ana dalda değişenlerle kesişimi. Her ortak dosya için "kiminle ortak" bilgisi tutulur.

Bu bilgi, mevcut git yenilemesinin tetiklendiği anlarda (araç kullanımı, tur sonu) ve worktree'si olan depolar
için ayrıca 30 saniyede bir yenilenir. Kesişim hesabı saf bir fonksiyondur ve birim testi vardır.

### 3. Görünüm

- **Bölme başlığı:** Worktree oturumlarında `⎇ is-a3f9 ↑3` (dal, önde olduğu commit). Ortak dosya varsa turuncu
  `⚠ 1 ortak dosya`. Üzerine gelince dosyaları ve kiminle ortak olduğunu gösterir.
- **Sol liste:** Ortak dosyası olan oturumun satırında `⚠` işareti.
- **⎇ penceresi:** Başlıktaki ⎇'ye tıklayınca açılır, o deponun bütün worktree'lerini listeler:

```
Proje · ana dal: main                                   [＋ Paralel ajan]
 ⎇ is-a3f9  ✏️ 4 dosya  ↑3  🟢 bitti                    [Ana dala al] [Sil]
 ⎇ is-b7k2  ✏️ 2 dosya  ↑1  ⚠ UserValidator.cs (is-a3f9 ile ortak)
 ● main     (ana klasör)  ↑0
```

### 4. "Ana dala al" akışı

Tıklanınca:

1. **Ajana görev (kuyruğun başına, ajan meşgulse işi bitince gider):** Sabit bir Türkçe prompt gönderilir:
   > Bu worktree'deki işini ana dala hazırla: (1) Commit'lenmemiş değişiklik varsa anlamlı bir mesajla commit et.
   > (2) `git merge <ana dal>` ile ana dalı bu dala al. (3) Çakışma çıkarsa iki tarafın amacını da koruyarak çöz
   > ve commit et. (4) Projenin testlerini çalıştır, kırılan varsa düzelt ve commit et. (5) Ana dala kendin
   > birleştirme, push yapma. Bitince tek satırla sonucu yaz.

   Oturum "ana dala alınıyor" durumuna geçer (başlıkta ve listede görünür).
2. **Ajanın turu bitince ORKESTRA kontrol eder:**
   - worktree'de commit'lenmemiş değişiklik yok,
   - yarım kalmış birleştirme yok (`MERGE_HEAD` yok),
   - ana dal, dalın atası (`git merge-base --is-ancestor <ana dal> <dal>`),
   - ana klasör hâlâ ana dalda.
3. **Hepsi tamamsa:** ana klasörde `git merge --ff-only <dal>` çalışır. Bu komut çakışma çıkaramaz; ana klasörde
   etkilenen dosyalarda commit'lenmemiş değişiklik varsa git reddeder ve ORKESTRA git'in mesajını gösterir.
   Başarılıysa: `✓ is-a3f9 ana dala alındı (3 commit)` ve temizlik önerisi.
4. **Bir koşul tutmazsa:** Hiçbir şey yapılmaz, oturum "takıldı" durumuna geçer ve sebep yazılır
   (ör. "Ajan çakışmayı çözmeden bitirdi", "Bu arada ana dal ilerledi"). "Tekrar dene" aynı akışı baştan başlatır.

### 5. Temizlik ("Sil")

- Dal ana dala girmişse: oturum açıksa kapatılır, `git worktree remove <klasör>`, `git branch -d <dal>`.
  İkisi de güvenli komutlardır (kirli klasörü ya da birleşmemiş dalı silmeyi reddeder); reddederse sebep gösterilir.
- Dal ana dala girmemişse: önce onay penceresi, kaybolacak commit sayısını ve commit'lenmemiş dosyaları listeler.
  Onaylanırsa `git worktree remove --force` ve `git branch -D`.

### 6. Paralel ajan

⎇ penceresindeki ve bölme başlığının sağ tık menüsündeki "＋ Paralel ajan", aynı proje için otomatik adlı yeni bir
worktree oturumu açar (mevcut ⌘N worktree yolunu kullanır) ve ekranı böler.

### 7. Kod yerleşimi (öneri)

- `src/main/worktrees.js` (yeni): depo/worktree bilgisini toplayan git komutları ve "ana dala al" kontrol/birleştirme
  adımları. Kesişim ve "birleştirilebilir mi" kararı saf fonksiyonlar, `test/worktrees.test.js` ile test edilir;
  git komutları geçici bir depoda test edilir.
- `src/main/sessions.js`: oturuma `landing` durumu (`null | 'agent' | 'blocked'` + sebep); tur sonu olayında kontrol.
- `src/renderer/`: başlıktaki ⎇ ve ⚠, ⎇ penceresi, sol listedeki ⚠.

### 8. Kenar durumları (tasarımcının kararları)

- **Worktree'nin oturumu kapalıysa:** "Ana dala al" önce oturumu kaldığı yerden açar, sonra görevi gönderir.
- **Worktree ORKESTRA dışında açılmışsa (oturumu yoksa):** "Ana dala al" o klasörde yeni bir oturum açıp görevi ona verir.
- **Ana klasör bir dalda değilse (detached HEAD):** Ana dal yok sayılır; "Ana dala al" pasif olur, sebebi yazar.
- **Aynı depoda iki "Ana dala al" aynı anda:** Ajan adımları paralel yürür; ana dala ekleme adımı depo başına
  sırayla yapılır. İkincisi "ana dal ilerledi" ile takılırsa "Tekrar dene" yeter.
- **Tur sonu kontrolünün zamanı:** Kontrol, "ana dala al" görevinin gerçekten gönderildiği andan sonraki ilk tur
  sonunda yapılır; kuyrukta önünde iş varsa onların tur sonları sayılmaz.

## Kararı inşa edene bırakılanlar

- Yenileme sıklığının ince ayarı (30 sn öneridir).
- Prompt metninin son hâli (anlamı yukarıdaki gibi kalmak şartıyla).
- `.env` gibi git'e girmeyen dosyaların yeni worktree'ye taşınması: Claude Code'un yerleşik `.worktreeinclude`
  dosyası bunu yapıyor (https://code.claude.com/docs/en/worktrees); kılavuzda anlatıldı.

## Kullanım kılavuzu

### Ne zaman kullanılır

Aynı projede aynı anda birden fazla işi yürütmek istediğinde: örneğin bir ajan doğrulama kodunu yazarken diğeri
raporlama ekranını yapsın. Her ajan kendi klasöründe ve dalında çalışır, birbirinin dosyasını ezmez.

### Adım adım

1. **Ajanları başlat.** ⌘N → projeyi seç → "⎇ Yeni worktree'de aç" (ad kendiliğinden gelir). Ya da açık bir
   oturumun başlığında sağ tık → "＋ Paralel ajan". Her birine farklı bir iş ver.
2. **Çalışırken ⚠'ye dikkat et.** Başlıkta `⚠ ortak dosya` görürsen iki ajan aynı dosyaya dokunuyor demektir.
   Üzerine gel, hangi dosya ve kiminle olduğunu gör. Seçeneklerin:
   - Sorun değilse devam et; birleştirirken ajan çözer.
   - Biri bitene kadar diğerini o dosyadan uzak tut (ona kuyruktan "UserValidator.cs'e dokunma" de).
3. **Biten işi ana dala al.** Ajan 🟢 bitti dediğinde ⎇ → "Ana dala al". Ajan ana dalı kendi dalına alır,
   çakışma varsa çözer, testleri çalıştırır; ardından ORKESTRA işi ana dala ekler. `✓ ana dala alındı` mesajını gör.
4. **Temizle.** Aynı penceredeki "Sil" ile worktree klasörünü ve dalı kaldır.
5. **Sıradakini al.** Diğer ajan da bitince aynı adımlar. Ana dal arada ilerlediği için o ajan önce yeni ana dalı
   kendi dalına alır; çakışma varsa yine kendisi çözer.

### Dikkat edilecekler

- **Git'e girmeyen dosyalar** (`.env`, `node_modules`, derleme çıktıları) yeni worktree'ye kendiliğinden gelmez.
  Projenin köküne bir `.worktreeinclude` dosyası koy (`.gitignore` sözdizimi); oradaki ve git'in yok saydığı dosyaları
  Claude Code her yeni worktree'ye kopyalar. Örnek:
  ```
  .env
  .env.local
  config/secrets.json
  ```
  `node_modules` gibi büyük klasörleri buraya yazma; ajan ilk iş olarak bağımlılıkları kursun.
- **Worktree, uzaktaki ana daldan başlar** (`origin/main`), yerelden değil. Yereldeki push'lanmamış commit'ler başta
  worktree'de yoktur; "Ana dala al" sırasında ajan yerel ana dalı kendi dalına aldığı için sonuçta yine birleşir.
- **Ortak kaynaklar ayrılmaz.** İki ajan aynı yerel veritabanına migration atarsa ya da aynı portta sunucu açarsa,
  kodları ayrı olsa da orada çakışırlar. Bu tür işleri aynı anda verme ya da birine farklı port/veritabanı söyle.
- **Ana klasörde sen de çalışıyorsan** ve aynı dosyada commit'lenmemiş değişikliğin varsa, ORKESTRA birleştirmeyi
  yapmaz ve sebebini söyler. Önce kendi değişikliğini commit'le.
- **Push yapılmaz.** Ana dala alınan iş yereldedir; GitHub'a göndermek her zamanki gibi senin kararın.
