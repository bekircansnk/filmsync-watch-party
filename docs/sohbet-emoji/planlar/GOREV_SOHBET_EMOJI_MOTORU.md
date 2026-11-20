# 🐘 EGM Görev Şartnamesi: Sohbet & Uçan Emoji Reaksiyon Motoru v2

> **Modül:** `sohbet-emoji` (`12-FilmSync` — Film Partisi Chrome MV3 Eklentisi)
> **Durum:** MOD 1 — Onay Bekleyen Mimari Şartname (Kod Değişikliği Henüz Yapılmadı)
> **Tarih:** 20.11.2026
> **Hedef Sürüm:** `v1.4.1` (Mevcut `73/73` test ve stabilite %100 korunur)

---

## 1. Amaç, Kök Neden Teşhisi (`B1..B5`) ve Riskler (`R1..R4`)

### 1.1. Adli Kök Neden Bulguları
| Kod | Şiddet | Konum | Kök Neden & Kanıt |
| :--- | :--- | :--- | :--- |
| **B1** | 🔴 Kritik | `extension/content.js:2758` | `.flying-emoji` sınıfında `opacity: 0 !important;` tanımlı. W3C CSS Cascade Level 4 gereği `!important` kuralı `@keyframes flyUp` içindeki `opacity: 1` animasyon değerlerini ezer. Element DOM'a eklenir ama 3.2s boyunca tamamen görünmez kalır; kullanıcı yalnızca sesi duyar. |
| **B2** | 🔴 Kritik | `extension/content.js:1412-1421` | `Date.now() - data.timestamp < 5000` kontrolü istemci/sunucu saat farkına (clock skew) karşı savunmasız. İstemci saati >5s ilerideyse tüm reaksiyonlar sessizce yutulur. Ayrıca gönderici kendi tıklamasında Firebase round-trip'ini bekler ve payload'da `senderName` yoktur. |
| **B3** | 🟠 Yüksek | `extension/content.js:181-201, 3111` | `playReactionChord()` her tıkta 3 osilatör açar; ardışık tıklamalarda throttle/polyphony sınırı olmadığı için ses genliği üst üste binerek yükselir (kullanıcının "sadece sesim artıyor" geri bildirimi). |
| **B4** | 🟡 Orta | `extension/content.js:3109-3117` | `sendEmojiReaction()` içinde `sendChatMessage()`'daki gibi `db` lazy-recovery (`firebase.database()`) kontrolü yok; bağlantı geç kurulursa sessizce `return` eder. |
| **B5** | 🟡 Orta | `extension/content.js:2922-2937` | Sabit 6 emojilik dar bar, mesaj içine emoji ekleme aracı yok, gönderici adı/combo göstergesi yok, salt-emoji mesajlar küçük metin baloncuğunda kayboluyor. |

### 1.2. Riskler ve Koruma Sınırları (`R1..R4`)
- **R1 (Test Sözleşmesi Kırılması):** `scripts/verify_filmsync.js` içindeki 73 test (özellikle Test 43 `filmsyncSoundToggleBtn` yasağı ve `playReactionChord()`, Test 47 `database.rules.json` silme kuralı, Test 69 `perspective: 900px !important;`, `transform-style: preserve-3d !important;`, `rotateX/Y/translate3d`) bozulmamalıdır.
- **R2 (Klavye Kalkanı & Auto-Hide Çakışması):** Yeni açılır emoji paletine tıklamak video oynatıcıyı tetiklememeli veya sohbet panelini 3.5s içinde erken kapatmamalıdır.
- **R3 (DOM / CPU Sızıntısı):** Hızlı emoji bombardımanında eşzamanlı DOM düğümü ve Web Audio node sayısı sıkı sınırlanmalıdır (max 16 uçan öğe, GPU-only `transform`/`opacity`).
- **R4 (Kapsam Dışı):** Video senkronizasyon motoru (`syncVideoState`), drift algoritması, `inject.js` main-world klavye kalkanı, `background.js` ve `popup.js` bu görevde **DOKUNULMAZ**.

---

## 2. Beceri / MCP / Araç Yönlendirme Matrisi

| Aşama | Beceri / Araç | Kanonik Yol | Görevdeki Rolü |
| :--- | :--- | :--- | :--- |
| Orkestrasyon | `egm` | `/Users/bekir/.gemini/config/plugins/egm/skills/egm/SKILL.md` | Şartname, doğrulama ve Swarm yönetimi |
| Cerrahi Kodlama | `360-cerrahi-kodlama` | `/Users/bekir/.gemini/config/plugins/360-cerrahi-kodlama/skills/360-cerrahi-kodlama/SKILL.md` | Minimum diff (`edit_file`), YAGNI ve GATES doğrulaması |
| Paralel İcra | `native_swarm` | `/Users/bekir/.gemini/antigravity/builtin/skills/native_swarm/SKILL.md` | `@writer` + `@verifier` paralel icra masası |
| Modern Web | `modern-web-guidance` | `/Users/bekir/.gemini/config/plugins/modern-web-guidance-plugin/skills/modern-web-guidance/SKILL.md` | CSS Cascade, GPU animasyon, a11y doğrulaması |
| Yerel Test | `verify_filmsync.js` | `node scripts/verify_filmsync.js` | 73+ senaryo ve yeni Test 74 regresyon doğrulaması |
| Paketleme | `build_extension_zip.js` | `node scripts/build_extension_zip.js` | Güncel Chrome eklenti ZIP üretimi |

---

## 3. H1 / H2 / H3 + REA + PoC Kıyaslaması

| Hipotez | Yaklaşım | Avantaj | Risk / Maliyet | Karar |
| :--- | :--- | :--- | :--- | :--- |
| **H1 (Minimal Yama)** | Yalnızca `opacity: 0 !important;` -> `opacity: 0;` yapmak | En küçük diff (1 satır) | B2 (clock skew), B3 (ses patlaması), B5 (gelişmiş sohbet/emoji) çözülmez | ❌ Yetersiz |
| **H2 (Cerrahi v2 Motor — SEÇİLEN)** | `extension/content.js` içinde CSS Cascade düzeltmesi + Optimistic 0ms Render + `.info/serverTimeOffset` + Combo/İsim rozetli 3D uçan emoji + 24+ emojilik açılır cam palet + input emoji ekleyici + Jumbo emoji mesaj + Web Audio throttle | Sıfır dış bağımlılık, 73/73 test %100 korunur, M4 CPU dostu, tek dosyada cerrahi | ~220 satır ekleme/düzenleme, dikkatli CSS izolasyonu gerekir | ✅ **SEÇİLDİ** |
| **H3 (Canvas/Lottie Kütüphanesi)** | Harici Lottie/Canvas partikül motoru eklemek | Zengin efektler | MV3 CSP kısıtları, bundle şişmesi, tam ekran DOM senkronizasyon riski | ❌ Reddedildi (YAGNI) |

---

## 4. Ayrık Dosya Sahipliği & Cerrahi Uygulama Planı

| İşçi Rolü | Workspace | Sahip Olduğu Dosyalar | Yapılacak Cerrahi Değişiklikler |
| :--- | :--- | :--- | :--- |
| `@writer-core` | `share` | `extension/content.js`, `database.rules.json` | 1. **B1 Düzeltmesi:** `.flying-emoji` içinden `opacity: 0 !important;` kaldırılıp `opacity: 0;` yapılır; `@keyframes flyUp` GPU 3D süzülme + yumuşak giriş/çıkış ile güçlendirilir (Test 69'daki `perspective: 900px !important;`, `transform-style: preserve-3d !important;`, `rotateX/Y/translate3d` korunur).<br>2. **B2 & B4 Düzeltmesi:** `.info/serverTimeOffset` dinleyicisi ile sunucu saat farkı hesaplanır; `sendEmojiReaction()` içinde `db` lazy-recovery + **0ms Optimistic yerel `spawnFlyingEmoji()`** + `clientId` tekilleştirme (Firebase echo'da çift uçma engeli) eklenir.<br>3. **B3 Ses Zırhı:** `SoundEffects.playReactionChord()` korunur; 140ms throttle + yumuşak gain (`0.06`) ile ardışık tıklamalarda ses yükselmesi/clipping sıfırlanır.<br>4. **Profesyonel Uçan Emoji v2:** Gönderen adı cam etiketi (`senderName`), 1.5s içi ardışık aynı emoji için **Combo sayacı (`×2`, `×3`...)**, dinamik ölçek/parıltı ve `max 16` DOM limiti.<br>5. **Genişletilmiş Emoji Paleti & Sohbet:** Hızlı 6'lı bar korunur + sağında `+` butonuyla açılan cam efektli 24+ emojilik tepki paleti; mesaj giriş alanında imleç konumuna (`insertTextAtCursor`) emoji ekleyen kompakt buton; salt 1–3 emojilik sohbet mesajları için **Jumbo Emoji** görünümü; dışarı tıklayınca veya `Escape` ile paletin kapanması ve `autoHideTimer` uyumu.<br>6. **Firebase Kuralları:** `database.rules.json` içindeki `reactions/$reactionId` altına geriye uyumlu opsiyonel `senderName`, `combo`, `clientId` validasyonları eklenir. |
| `@verifier-qa` | `inherit` | `scripts/verify_filmsync.js` (yalnız doğrulama + Test 74 ekleme koordinasyonu) | 1. `node scripts/verify_filmsync.js` ile mevcut 73/73 testin %100 geçtiğini doğrular.<br>2. **Test 74 (Yeni):** `.flying-emoji` içinde `opacity: 0 !important;` YASAĞI, Optimistic render + `clientId` deduplication, `serverTimeOffset` saat farkı koruması, ses throttle, Combo/senderName, Jumbo emoji ve palet klavye izolasyonu testlerini doğrular.<br>3. `node --check extension/content.js` V8 sözdizimi kontrolü + `node scripts/build_extension_zip.js` paketleme testi. |

---

## 5. 5 Unlazy Gate + Orvant KAT Kabul Kapıları

| Kapı | Doğrulama Komutu / Kuralı | Beklenen Çıktı |
| :--- | :--- | :--- |
| **G1 (Sözdizimi)** | `node --check extension/content.js` | Exit 0, sıfır syntax hatası |
| **G2 (CSS Cascade)** | `.flying-emoji` kuralında `opacity:\s*0\s*!important` eşleşmesi **0** olmalı | 0 eşleşme (PASS) |
| **G3 (Regresyon)** | `node scripts/verify_filmsync.js` | `74/74` PASS (mevcut 73 + yeni Test 74) |
| **G4 (Kural Şeması)** | `node -e "JSON.parse(require('fs').readFileSync('database.rules.json'))"` | Geçerli JSON + mevcut `reactions` silme kuralı korunur |
| **G5 (Dağıtım Paketi)** | `node scripts/build_extension_zip.js` | Temiz ZIP çıktısı, sıfır hata |

---

## 6. Operatör Özeti (Ne Yapacağız / Ne Elde Edeceğiz?)

- **Neden Bozulmuştu?**
  1. `.flying-emoji` CSS kuralındaki `opacity: 0 !important;` satırı, animasyonun emojileri görünür yapmasını tamamen engelliyordu (ekranda uçuyor ama şeffaf kalıyordu).
  2. Hızlı tıklandığında Web Audio ses akoru sınırsız üst üste bindiği için sadece sesin yükseldiği duyuluyordu.
  3. Sunucu/istemci saat farkı 5 saniyeyi aştığında Firebase'den gelen emojiler sessizce eleniyordu.
- **Ne Kazanacağız?**
  - Mevcut stabil video senkronizasyonu, tam ekran ve klavye kalkanına **tek satır dokunmadan** emojiler 0ms gecikmeyle anında alttan yukarı 3D süzülecek.
  - Her uçan emojinin altında gönderen kişi etiketi ve seri tıklamalarda **Combo (`×2`, `×3`)** efekti görünecek.
  - Sabit 6 hızlı emojinin yanında `+` butonuyla açılan 24+ emojilik şık cam palet ve sohbet kutusuna doğrudan emoji ekleme + büyük (Jumbo) emoji mesaj desteği gelecek.
  - Ses efektleri yumuşak ve dengeli olacak, üst üste basınca ses patlaması yaşanmayacak.

---

## 7. Çift Seçenekli Başlatma Kapısı

### Seçenek A — Aynı Oturumda Native Swarm ile Başlat
Kullanıcı **"Onaylıyorum, başla"** dediğinde bu oturum MOD 2'ye geçer ve `[swarm](slashCommand;swarm)` ile `@writer-core` + `@verifier-qa` çalıştırır.

### Seçenek B — Yeni Sohbette 1-Click Master Prompt
Aşağıdaki blok tek tıkla kopyalanıp yeni bir sohbette başlatılabilir.
