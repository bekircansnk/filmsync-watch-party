# 🎯 Cerrahi Görev Şartnamesi: Sohbet & Emoji v2.1 (Tam Ekran Dağılım, Palet UX & Adli Temizlik)

> **Modül:** `sohbet-emoji` (`12-FilmSync` — Film Partisi Chrome MV3 Eklentisi)
> **İcra Modu:** **DOĞRUDAN CERRAHİ İCRA (SWARM YOK — `swarm` aracı kullanılmaz)**
> **Hedef:** Mevcut `74/74` test ve stabiliteyi %100 koruyarak `B1..B6` bulgularını tek geçişte kapatmak ve güncel ZIP üretmek.
> **Tarih:** 20.11.2026

---

## 1. Kapatılacak 6 Bulgu (`B1..B6`) — Eksiksiz Cerrahi Liste

| Kod | Öncelik | Konum | Mevcut Sorun | Yapılacak Kesin Düzeltme |
| :--- | :--- | :--- | :--- | :--- |
| **B5** | 🔴 Kritik UX | `extension/content.js:3500` | `const randomLeft = Math.random() * 22 + 70;` tüm emojileri yalnızca ekranın sağ `%70-%92` bandında (sohbet panelinin arkasında) üst üste yığıyor ve kesiyor. | Tüm ekran genişliğine (`8%` – `92%`) dengeli ve düzenli dağıtım yapılır. Üst üste binmeyi önlemek için son kullanılan `left` pozisyonundan en az `%10` uzaklıkta rastgele yatay konum seçen hafif `pickSpreadReactionLeft()` yardımcı fonksiyonu eklenir (sıralama bağımsız, her yerde temiz ve düzenli dağılım). |
| **B6** | 🔴 Kritik UX | `extension/content.js:3377-3383` | `+` butonundan açılan tepki paletinde bir emojiye tıklanınca `closeEmojiPalette()` anında paleti kapatıyor; kullanıcı peş peşe birden fazla tepki basamıyor. | `paletteEl` click dinleyicisindeki `else` dalından `closeEmojiPalette()` kaldırılır. Palet açık kalır, kullanıcı istediği kadar seri tepki (Combo dahil) basabilir ve `clearTimeout(autoHideTimer)` ile panelin erken gizlenmesi engellenir. Palet yalnızca **dışarı/boşluğa tıklanınca**, **`Escape` tuşuna basınca** veya paletin **`✕` kapat butonuna** basınca kapanır. |
| **B1** | 🟠 Orta | `extension/content.js:3525, 3675` | `function insertTextAtCursor(input, text)` iki kez tanımlanmış. JS hoisting nedeniyle 3675'teki eski tanım 3525'i ezer; paletten mesaja emoji eklenince `input.focus()` çalışmaz. | Satır 3525'teki kopya silinir; satır 3675'teki tekil `insertTextAtCursor` içine hem `lastTypingTime = Date.now()` hem `input.focus()` birleştirilir. Dosyada tam 1 adet `function insertTextAtCursor` kalır. |
| **B2** | 🟠 Orta | `extension/content.js:3388-3397` | `createChatUI()` içindeki `document.addEventListener('click', ...)` anonim eklendiği için tam ekran geçişlerinde (`removeChatUI()` + `createChatUI()`) üst üste birikir (listener leak). | Adlandırılmış `handleOutsideEmojiPaletteClick(e)` fonksiyonu + `isOutsidePaletteClickAttached` bayrağı tanımlanır; `removeChatUI()` içinde `document.removeEventListener('click', handleOutsideEmojiPaletteClick)` çağrılıp bayrak `false` yapılır. |
| **B3** | 🟡 Düşük | `extension/content.js:3292-3297` | Hızlı 6'lı bar (`.filmsync-react-btn`) click handler'ında `e.stopPropagation()` ve `startAutoHideTimer(AUTO_HIDE_DELAY)` yok. | `e.stopPropagation()` ve `startAutoHideTimer(AUTO_HIDE_DELAY)` eklenir. |
| **B4** | 🟡 Düşük | `docs/sohbet-emoji/README.md`, `scripts/archive/__pycache__/` | Modül `README.md` durumu hâlâ `🟡 Onay Bekliyor`; untracked `__pycache__/` duruyor. | `docs/sohbet-emoji/README.md` güncellenir (`✅ Tamamlandı`), `scripts/archive/__pycache__/` `/Users/bekir/silinecekler_cop_kutusu/12-FilmSync/` altına taşınır (`rm` yasak) ve `.gitignore` içine `__pycache__/` eklenir. |

---

## 2. Dokunulmayacak Alanlar (Stabilite Zırhı)
- Video senkronizasyonu (`syncVideoState`, drift motoru), `extension/inject.js`, `extension/background.js`, `extension/popup.js`, `database.rules.json` (zaten güncel) **DOKUNULMAZ**.
- Mevcut `Test 1..74` sözleşmeleri (özellikle Test 43 `filmsyncSoundToggleBtn` yasağı ve `playReactionChord()`, Test 69 `perspective: 900px !important;`, `transform-style: preserve-3d !important;`, `rotateX/Y/translate3d`) %100 korunur.

---

## 3. Zorunlu Kabul Kapıları (Doğrulama Komutları)
1. `node --check extension/content.js` -> Exit 0.
2. `rg -c "function insertTextAtCursor" extension/content.js` -> Tam `1`.
3. `scripts/verify_filmsync.js` içindeki **Test 74** güncellenir:
   - Tekil `insertTextAtCursor` (`=== 1`),
   - `handleOutsideEmojiPaletteClick` + `removeEventListener` temizliği,
   - Tam ekran yatay dağılım (`pickSpreadReactionLeft` / `%8-%92` aralığı, eski `* 22 + 70` dar sağ şerit yok),
   - Tepki paletinde emoji tıklayınca otomatik `closeEmojiPalette()` çağrılmaması.
4. `node scripts/verify_filmsync.js` -> **74/74 PASS**.
5. `node scripts/build_extension_zip.js` -> Güncel [film-partisi-extension.zip](file:///Users/bekir/Uygulamalarim/12-FilmSync/docs/film-partisi-extension.zip) hatasız üretilir.
6. Temiz `git status` ve anlamlı commit (`fix(emoji): full-screen reaction spread, persistent palette, and v2.1 cleanup`).
