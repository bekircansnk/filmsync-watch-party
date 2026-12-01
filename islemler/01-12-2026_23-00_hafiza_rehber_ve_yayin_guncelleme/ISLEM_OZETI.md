# 📝 İşlem Özeti — Hafıza, Proje Rehberleri ve GitHub Yayın Güncellemesi (`v1.7`)

- **Tarih:** 01.12.2026 23:00
- **Proje:** `12-FilmSync` (Film Partisi)
- **Kapsam:** `/360-hafiza-uzmani` proje özel hafıza konsolidasyonu, rehber güncellemeleri ve GitHub yayın düzeni

## Yapılan Değişiklikler
1. **[`AGENTS.md`](../../AGENTS.md):** Eski monorepo şablonu kaldırılarak `12-FilmSync` projesine özel `[PINNED]` kurallar (iki haneli sürüm `X.Y`, tekil `main` dalı, sıkı parti sekmesi izolasyonu, sohbet Enter/REST & tıklanabilir geçiş daveti, `Filme Git` URL eşitleme, platform adaptörleri, `px`-only ve `Film Partisi` UI standartları) tanımlandı.
2. **[`README.md`](../../README.md) & [`docs/`](../../docs/README.md):** Repo üstüne doğrudan tıklanabilir Canlı Web Portalı / ZIP / macOS / Windows kurucu bağlantıları eklendi; `Tests-83/83 Passing` ve `v1.7` güncellendi; `docs/ARCHITECTURE.md`, `docs/SETUP_GUIDE.md` ve `docs/README.md` eşitlendi.
3. **[`.brain/ACTIVE_CONTEXT.md`](../../.brain/ACTIVE_CONTEXT.md) & FTS5 Kasası:** `ACTIVE_CONTEXT.md` (`<= 15` satır) güncellendi; proje kararları (`ADR-01..05`) ve kök neden dersleri `autonomous_memory_ingest.py --project "12-FilmSync"` ile `/Users/bekir/.gemini_brain/projects/12-FilmSync/` + FTS5 `memory_vault.db` içine mühürlendi.
4. **Doğrulama & Yayın:** `node --check extension/*.js && npm run build` (`83/83 PASS`) çalıştırıldı, `v1.7` Git etiketi ve `main` dalı `origin`'e push edildi.
