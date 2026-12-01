# 🧠 AKTİF BAĞLAM VE PROJE DURUMU (ACTIVE CONTEXT)
* **Son Güncelleme:** 01.12.2026 22:57
* **Proje:** Film Partisi (`12-FilmSync`) — Manifest V3 Senkronize Video & Sohbet Uzantısı (`v1.7`)
* **Web Portalı:** `https://bekircansnk.github.io/filmsync-watch-party/` | **Repo:** `git@github.com:bekircansnk/filmsync-watch-party.git`
* **Aktif Dal & Etiket:** Tekil `main` (+ `gh-pages` Pages yayını) | Etiket: `v1.7`
* **Doğrulama:** `node --check extension/*.js && npm run build` -> `83/83 PASS` (`docs/film-partisi-extension.zip`, `docs/version.json`)
* **Özel Kurallar:** İki haneli sürüm (`X.Y`), sıkı `activeTabId` izolasyonu + `#filmsync-switch-prompt`, Enter/REST sohbet zırhı, tıklanabilir sohbet geçiş daveti ve `Filme Git` URL eşitlemesi [`AGENTS.md`](../AGENTS.md) içindedir.
* **Merkezi Hafıza (SSOT):** `/Users/bekir/.gemini_brain/projects/12-FilmSync/` ve FTS5 `memory_vault.db`.
  - `[01.12.2026 22:57]` **Film Partisi (12-FilmSync) Iki Haneli Surum, Tekil Dal ve Build Standardi:** Sürüm daima iki hanelidir (1.6, 1.7, 1.8). Tüm sürümlerde manifest.json, package.json, extension/version.json, docs/version.json, popup.html, popup.js, docs/index.html, README.md, ACTIVE_CONTEXT.md ve verify_filmsync.js 
  - `[01.12.2026 22:57]` **Film Partisi (12-FilmSync) Sekme Izolasyonu, Enter/REST Sohbet ve Video Gecis Zirhi:** Yalnızca activeTabId+activePartyUrl parti sekmesidir; yeni sekmede video açılınca #filmsync-switch-prompt onayı istenir. #filmsyncMsgInput Enter+NumpadEnter+REST POST yedeğiyle gönderir. Peer video değiştirince !hostOnly
