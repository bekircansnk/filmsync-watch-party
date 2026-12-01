> **Evrensel Sistem Anayasası (SSOT):** Genel çalışma ilkeleri, alt ajan protokolü, çıktı formatı ve slash komut standartları `~/.gemini/GEMINI.md` üzerinden işletilir.
> **Kapsam:** Bu dosya yalnızca **12-FilmSync (Film Partisi)** projesine özel mühendislik kurallarını, sürüm disiplinini, tarayıcı/oynatıcı zırhlarını ve yayın standartlarını barındırır.

---

# 🍿 12-FilmSync (Film Partisi) — Projeye Özel Kurallar (SSOT)
> **Kök Dizin:** `/Users/bekir/Uygulamalarim/12-FilmSync` | **Uzak Repo:** `git@github.com:bekircansnk/filmsync-watch-party.git` | **Web Portalı:** `https://bekircansnk.github.io/filmsync-watch-party/`

---

## 🚨 MUTLAK KORUNAN PROJE KURALLARI (`[PINNED]`)

### KURAL 1: İKİ HANELİ SÜRÜM STANDARDI (`X.Y`) VE TEK-ADIM BUILD (`[PINNED]`)
- **Format:** Uzantı ve repo sürümü daima **iki hanelidir** (`/^\d+\.\d+$/`, örn. `1.6`, `1.7`, `1.8`). Üç haneli (`1.5.2`) veya ekli (`1.7-beta`) sürüm **yasaktır** (`Test 80` bloklar).
- **Tam Eşitleme Zorunluluğu:** Sürüm artışında şu dosyaların tamamı aynı sürüme güncellenir:
  `extension/manifest.json`, `package.json`, `extension/version.json`, `docs/version.json`, `extension/popup.html`, `extension/popup.js`, `docs/index.html`, `README.md`, `.brain/ACTIVE_CONTEXT.md`, `scripts/verify_filmsync.js` (`Test 80` ve VM `getManifest` mock'u).
- **Build & Test Kapısı:** Yayın öncesi daima şu komut çalıştırılır ve `0` hata olmadan push yapılamaz:
  ```bash
  node --check extension/content.js extension/background.js extension/popup.js extension/inject.js && npm run build
  ```
  (`npm run build` sırasıyla `scripts/build_extension_zip.js` ile `docs/film-partisi-extension.zip` + SHA-256 `docs/version.json` üretir ve `scripts/verify_filmsync.js` tüm testlerini koşturur.)

### KURAL 2: TEKİL DAL (`main`) & YAYIN HİJYENİ (`[PINNED]`)
- Uzak repoda aktif geliştirme tekil **`main`** dalında, GitHub Pages statik yayını **`gh-pages`** dalında (`.github/workflows/deploy-pages.yml`) yaşar.
- Geçici, bot veya eski özellik dalları uzak repoda bırakılmaz; temiz tutulur.
- Stabil her sürüm `vX.Y` açıklamalı Git etiketi (`git tag -a vX.Y`) ile mühürlenir ve GitHub repo **Hakkında (About)** Web sitesi bağlantısı (`https://bekircansnk.github.io/filmsync-watch-party/`) ile `README.md` üstündeki portal/indirme butonları güncel tutulur.

### KURAL 3: SIKI PARTİ SEKMESİ İZOLASYONU & ONAYLI VİDEO GEÇİŞİ (`[PINNED]`)
- Odada yalnızca **`activeTabId`** ve **`activePartyUrl`** aktif parti sekmesidir (`extension/background.js`, `extension/content.js`).
- Kullanıcı yeni sekmede gezindiğinde veya 100 farklı video açsa bile arka planda parti sekmesi devralınmaz, klavye tuşları çalınmaz ve otomatik video değişimi yapılmaz (`Test 81`, `Test 82`).
- Farklı videoya geçilmek istendiğinde **`#filmsync-switch-prompt`** ile açık kullanıcı onayı (*"Bu Videoya Geç"* / *"Mevcut Videoda Kal"*) alınmadan oda `lastState.url` güncellenmez.

### KURAL 4: SOHBET ENTER/REST ZIRHI, TIKLANABİLİR GEÇİŞ DAVETİ & `FİLME GİT` YÖNLENDİRMESİ (`[PINNED]`)
- **Enter / NumpadEnter:** `#filmsyncMsgInput` üzerinde hem `Enter` hem `NumpadEnter` (`keyCode === 13`) yakalanır; kopuk DOM referansı (`!isElementConnected`), WebAudio `try/catch` ve Firebase `db` gecikmesinde REST `POST` yedeği ile mesaj asla düşmez (`Test 83`).
- **Tıklanabilir Sohbet Geçiş Daveti:** Başka kullanıcı yeni videoya geçtiğinde (`actionType: 'video_switch'` / `url_change`), `!hostOnly` modunda oda sahibi dahil diğer kullanıcının sohbet paneli otomatik açılır, *"Arkadaşın yeni videoya geçti, sen de geçmek istiyor musun?"* + **`🎬 Bu Videoya Geç →`** tıklanabilir kartı basılır (`navigateToPartyVideo` -> `redirect-tab`).
- **Popup `"Filme Git 🎬"` (`btnGoToMovie`):** Aktif parti sekmesi (`activeTabId`) açık olsa dahi `existingTab.url` ile odanın `lastState.url` adresi `areUrlsSameMovie` ile karşılaştırılır; farklıysa sekme URL'si odadaki yeni videoya taşınır ve `activePartyUrl` eşitlenir (`Test 83`).

### KURAL 5: PLATFORM ADAPTÖRLERİ & SPACEBAR TEK-TETİK KALKANI (`[PINNED]`)
- **YouTube:** `#movie_player` tek kanal kontrolü + reklam (`ad-showing`) koruması.
- **Netflix:** Cadmium `videoPlayer` (`getBusy() === undefined/0/""` hazır sayılır), SPA bölüm değişiminde `resetNetflixStateIfPathChanged`, React Fiber Depth-35 yedeği.
- **Amazon Prime Video:** React Fiber `seekBar.seekToPosition` + `handlePlayPause` ve bölgesel ASIN (`B0...`) kanonik eşleştirme.
- **Spacebar & Klavye Kalkanı:** Oda aktif + sohbet kapalıyken `extension/inject.js` MAIN-world `Space` olayını tek kanalda durdurur (çift play/pause tetiklemesi yasaktır, `Test 79`).

### KURAL 6: MV3 UI, DİL & GÜVENLİK STANDARTLARI (`[PINNED]`)
- `extension/content.js` içinde **`rem` birimi kesinlikle yasaktır** — tüm boyutlarda yalnızca `px` kullanılır (`Test 32`).
- Kullanıcıya görünen arayüz metinlerinde **`"FilmSync 🍿"`** yerine **`"Film Partisi"`** markalaması kullanılır (`Test 37`).
- `showMovieRedirectNotification` içinde 5 saniye geri sayım sonrasında **otomatik yönlendirme yapılmaz** (`Test 31`).
- Dom eklemelerinde XSS koruması (`textContent`) ve `database.rules.json` şema sınırları korunur (`Test 40`, `Test 44`, `Test 47`).
- Gereksiz dosya silmede `rm` yerine `/Users/bekir/silinecekler_cop_kutusu/12-FilmSync/` kullanılır.
