# 🎭 Sohbet & Uçan Emoji Reaksiyon Modülü (`sohbet-emoji`)

> **Proje:** `12-FilmSync` (Film Partisi Chrome MV3 Eklentisi)
> **Tekil Kök Fihrist (SSOT):** Bu dosya modülün tek kök dokümantasyon girişidir.

## 📑 Aktif Planlar ve Şartnameler

| Tarih | Belge | Durum | Özet |
| :--- | :--- | :--- | :--- |
| 20.11.2026 | [GOREV_SOHBET_EMOJI_MOTORU.md](file:///Users/bekir/Uygulamalarim/12-FilmSync/docs/sohbet-emoji/planlar/GOREV_SOHBET_EMOJI_MOTORU.md) | ✅ Tamamlandı | `opacity: 0 !important;` kök neden onarımı, 0ms Optimistic 3D uçan emojiler, gönderen etiketi + Combo, 24+ emojilik cam palet, mesaj içi emoji ekleyici, Jumbo emoji ve ses dengeleme. |
| 20.11.2026 | [GOREV_SOHBET_EMOJI_TEMIZLIK_V2_1.md](file:///Users/bekir/Uygulamalarim/12-FilmSync/docs/sohbet-emoji/planlar/GOREV_SOHBET_EMOJI_TEMIZLIK_V2_1.md) | ✅ Tamamlandı | Tam ekran dengeli emoji dağılımı (`8%`–`92%`), açık kalan tepki paleti, tekil `insertTextAtCursor`, click listener leak onarımı, hızlı tepki barı koruması ve repo hijyeni (B1..B6). |

## 🏗️ Etkilenen Çekirdek Dosyalar
- [content.js](file:///Users/bekir/Uygulamalarim/12-FilmSync/extension/content.js) — Sohbet UI, 3D uçan emoji motoru, Web Audio `SoundEffects`, Firebase reaksiyon dinleyicisi.
- [database.rules.json](file:///Users/bekir/Uygulamalarim/12-FilmSync/database.rules.json) — `rooms/$roomId/reactions` validasyon şeması.
- [verify_filmsync.js](file:///Users/bekir/Uygulamalarim/12-FilmSync/scripts/verify_filmsync.js) — 73 mevcut test + yeni Test 74 regresyon kapısı.
