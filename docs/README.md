# 📚 Film Partisi (FilmSync) — Dokümantasyon İndeksi

Bu dizin, Film Partisi uzantısının mimari, kurulum, hata ayıklama, web portalı ve dağıtım dokümanlarını barındırır. Projeye özel kurallar kök dizindeki [`AGENTS.md`](../AGENTS.md) içindedir.

## 🏛️ Temel Mimari ve Geliştirici Kılavuzları
- [`../AGENTS.md`](../AGENTS.md) — İki haneli sürüm (`X.Y`), tekil `main` dalı, parti sekmesi izolasyonu ve sohbet/UI kuralları (`[PINNED]`).
- [`ARCHITECTURE.md`](./ARCHITECTURE.md) — 5-katmanlı MV3 sistem mimarisi, platform adaptörleri (YouTube, Netflix, Prime Video, Iframe), saat senkronizasyonu ve güvenlik zırhları.
- [`SETUP_GUIDE.md`](./SETUP_GUIDE.md) — Sıfırdan kurulum, Firebase yapılandırması, `npm run build` ZIP+SHA256 üretimi ve `83/83` test paketi.
- [`DEBUG_PROTOCOL.md`](./DEBUG_PROTOCOL.md) — Yarış durumu (race condition), oynatıcı adaptör teşhisi ve sohbet/klavye hata çözüm protokolleri.
- [`index.html`](./index.html) — Canlı GitHub Pages web portalı (`https://bekircansnk.github.io/filmsync-watch-party/`).
- [`version.json`](./version.json) & [`film-partisi-extension.zip`](./film-partisi-extension.zip) — Uzaktan güncelleme manifesti ve dağıtım paketi.

## 🧠 Kurumsal Hafıza & Aktif Bağlam
- [`../.brain/ACTIVE_CONTEXT.md`](../.brain/ACTIVE_CONTEXT.md) — Anlık sürüm, dal, doğrulama ve proje bağlamı özeti (merkezi kasa: `/Users/bekir/.gemini_brain/projects/12-FilmSync/`).
