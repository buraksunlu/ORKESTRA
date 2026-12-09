---
type: note
tags: [guide, system]
status: active
---
# AI System Guide — Nasıl kullanırım?

Bu vault (`{{VAULT}}`) iki sistemin birleşimi: **PARA + otonom ajanlar** (eylem) ve **Karpathy LLM Wiki** (bilgi). Kurallar: [[CLAUDE]]. Podium kurdu.

> **Elle doldurman gereken hiçbir yer yok.** Vault'u yalnız AI yazar ve kaynağı senin Claude konuşmaların. Podium konuşmalarını okuyup not çıkarır, günlük tur bu notları işler. Sen sadece okursun.

```
Claude konuşmaların ─► Podium ───► 00-Inbox ──► Günlük tur ──┬─► 10-50 PARA (projeler, günlükler)
Proje taraması (git) ─────────────────────────►            ├─► 60-Raw ──ingest──► 70-Wiki (bilgi)
                                                             └─► 70-Wiki/me/claude-icin
                                                                     │
        her yeni Claude oturumu bunu yükler (bağlıysa) ◄─────────────┘
```

## 1. Günlük kullanım

**Senin yapacağın bir şey yok.** Claude Code'la Podium'da her zamanki gibi çalış.

| Kim | Ne zaman | Ne yazar |
|---|---|---|
| Podium | 🧠 düğmesi, uzun bir iş bitince, compact öncesi ve kapanışta | Konuşmalarından `00-Inbox/` oturum notları: ne yapıldı, kararlar, öğrenilenler, sıradaki adım, **Kullanıcıdan sinyaller** (düzeltmelerin ve tercihlerin) |
| Günlük tur | Her sabah 06:00'dan sonra, Podium açıkken, bir önceki gün için (kaçan gün ertesi açılışta telafi edilir) | Proje taraması, Inbox → wiki, proje Oturum Notları, günlük not, hafıza, loglar, [[claude-icin]]; Pazar ayrıca haftalık değerlendirme |

**Claude sana nasıl uyum sağlar:** "hayır öyle değil", "daha kısa anlat" gibi bir şey söylediğinde Podium bunu notun `## Kullanıcıdan sinyaller` bölümüne yazar. Günlük tur bunu [[claude-icin]] sayfasına işler. Kurulumda bağlamayı seçtiysen her yeni Claude oturumu bu sayfayı okur.

**Podium'daki 📅 "Bugün" kartı:** en üstte bütün açık sorular, proje proje (sınır yok: kasa yalnız gerçekten açık olanı sorar), altında son günün özeti ve yarın için öneriler proje proje, en altta sistem notları ve günlük turun durumu. Bir soruya tek satırla cevap verirsin; cevap `00-Inbox/`'a not olarak yazılır, günlük tur işler.

**Yeni oturuma proje özeti:** Podium yeni bir oturum açınca projenin Oturum Notu'ndan kısa bir özet verir (proje ne, yarım kalan işler, sıradaki adım, ilgili dersler).

İstersen elle de çalıştırabileceğin komutlar (vault klasöründe `claude`):

| Komut | Ne yapar |
|---|---|
| `/ask <soru>` | Wiki'den kaynaklı cevap; değerliyse `70-Wiki/outputs/`'a kaydeder |
| `/ingest <proje>` · `/ingest https://...` | Kaynağı wiki'ye işler |
| `/research <konu>` | Web araştırması → `60-Raw/articles` + `70-Wiki/outputs` |
| `/create-content <konu>` | Taslak üretir (asla yayınlamaz) |
| `/scheduled-run` · `/autopilot` | Günlük turu elle çalıştırır |

Subagent'lar `.claude/agents/` altında: `researcher`, `content-creator`, `organizer`, `project-manager`, `reflector`.

## 2. Hafıza nasıl çalışır?

| Katman | Yer | İçerik |
|---|---|---|
| Working | [[Current Context]] | Şu anki odak, açık işler |
| Episodic | `90-AI/memory/episodic/`, `90-AI/logs/` | Ne oldu, ne zaman |
| Semantic: sen | [[profile]] · [[skills]] · [[lessons]] · [[claude-icin]] | Kim olduğun, kanıtlı becerilerin, derslerin, Claude'un seninle nasıl çalışacağı |
| Semantic: bilgi | `70-Wiki/` → [[index]] | Projeler, teknolojiler, kavramlar, çıktılar |
| Semantic: sistem | [[Lessons Learned]] | Ajanların kendi dersleri |

## 3. Güvenlik özeti
`40-Archive/` ve `60-Raw/` dokunulmaz · silme yok · dış servis yalnız sen sohbette istersen · şifre, anahtar ve token asla yazılmaz · proje kodu vault'a kopyalanmaz.

## 4. Geri alma
Vault bir git deposu (yalnız bu Mac'te, internete gitmez). Her günlük turdan ve vault'ta açılan her Claude oturumundan sonra otomatik kayıt (commit) atılır; şifre, anahtar ya da token içeren bir değişiklik kaydedilmez.

| Ne istiyorsun | Komut |
|---|---|
| Geçmişi görmek | `git log --oneline` |
| Bir notu önceki haline döndürmek | `git checkout <kayıt> -- "<not yolu>"` |
| Son kaydın yaptığını geri almak | `git revert --no-edit HEAD` |
