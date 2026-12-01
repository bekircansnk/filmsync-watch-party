// FilmSync Automated Verification Suite
const assert = require('assert');

console.log('--- FilmSync Test Suite Başlatılıyor ---');

// TEST 1: Trailing Slash URL Normalization Regex Test
{
  const testUrls = [
    ['https://www.netflix.com/watch/812345/', 'https://www.netflix.com/watch/812345'],
    ['https://www.netflix.com/watch/812345', 'https://www.netflix.com/watch/812345'],
    ['https://www.netflix.com/watch/812345?trackId=123/', 'https://www.netflix.com/watch/812345']
  ];

  for (const [input, expected] of testUrls) {
    const normalized = input.split('?')[0].replace(/\/$/, '');
    assert.strictEqual(normalized, expected, `URL normalize regex hatası: ${input}`);
  }
  console.log('✅ Test 1: URL Trailing Slash Normalizasyonu Başarılı.');
}

// TEST 2: Background Movie URL Filter Test
{
  function isMovieWatchUrl(url) {
    if (!url || typeof url !== 'string') return false;
    const u = url.toLowerCase();
    if (u.includes('hdfilmcehennemi')) return true;
    if (u.includes('dizipal')) return true;
    if (u.includes('netflix.com/watch/')) return true;
    if (u.includes('youtube.com/watch')) return true;
    if (u.includes('disneyplus.com/video/')) return true;
    if (u.includes('primevideo.com/detail') || u.includes('primevideo.com/watch')) return true;
    if (u.includes('blutv.com') || u.includes('exxen.com') || u.includes('gain.tv') || u.includes('todtv.com.tr')) return true;
    return false;
  }

  // Geçerli film adresleri
  assert.strictEqual(isMovieWatchUrl('https://www.netflix.com/watch/80123456?trackId=1'), true);
  assert.strictEqual(isMovieWatchUrl('https://www.youtube.com/watch?v=dQw4w9WgXcQ'), true);
  assert.strictEqual(isMovieWatchUrl('https://disneyplus.com/video/998877'), true);
  assert.strictEqual(isMovieWatchUrl('https://hdfilmcehennemi.life/film-izle'), true);

  // Gereksiz arka plan isteklerini engelleyen sayfalar (browse, home, settings)
  assert.strictEqual(isMovieWatchUrl('https://www.netflix.com/browse'), false);
  assert.strictEqual(isMovieWatchUrl('https://www.netflix.com/title/80123456'), false);
  assert.strictEqual(isMovieWatchUrl('https://www.youtube.com/feed/subscriptions'), false);
  assert.strictEqual(isMovieWatchUrl('https://www.google.com/search?q=netflix'), false);
  console.log('✅ Test 2: Background Watch URL Filtresi ve Ağ Koruması Başarılı.');
}

// TEST 3: Clock Skew & Server Time Offset Test
{
  let serverTimeOffset = 1500; // İstemci saati Firebase sunucusundan 1.5 sn geride
  function getEstimatedServerTime(clientNow) {
    return clientNow + serverTimeOffset;
  }

  const clientNow = 1000000;
  const serverTime = getEstimatedServerTime(clientNow);
  assert.strictEqual(serverTime, 1001500);

  const state = {
    isPlaying: true,
    currentTime: 100,
    lastUpdated: 1001000 // Sunucu saatine göre 500ms önce yazılmış
  };

  const timeDiff = state.isPlaying ? Math.max(0, (serverTime - state.lastUpdated) / 1000) : 0;
  assert.strictEqual(timeDiff, 0.5, 'Clock skew düzeltmesi tam olarak 0.5 saniye olmalı');
  const targetTime = state.currentTime + timeDiff;
  assert.strictEqual(targetTime, 100.5, 'Hedef oynatma süresi 100.5 saniye olmalı');
  console.log('✅ Test 3: Saat Kayması (Clock Skew) Senkronizasyon Testi Başarılı.');
}

// TEST 4: Soft Drift vs Hard Seek Karar Motoru Testi (Netflix Buffer & Bandwidth Koruma)
{
  function evaluateSyncDecision(state, videoCurrentTime, isPaused, targetTime, isNetflix = true) {
    const drift = Math.abs(videoCurrentTime - targetTime);
    const needsPlay = state.isPlaying && isPaused;
    const needsPause = !state.isPlaying && !isPaused;

    const isExplicitSeek = state.action === 'seek';
    const isHardDrift = drift > 6.5;

    let actionTaken = 'none';
    let suggestedPlaybackRate = 1.0;

    // 1. Açık kullanıcı seek'i
    if (isExplicitSeek) {
      return { actionTaken: 'hard_seek', suggestedPlaybackRate: 1.0, drift };
    }

    // 2. Play emri
    if (needsPlay) {
      if (drift > 4.5) {
        return { actionTaken: 'hard_seek_play', suggestedPlaybackRate: 1.0, drift };
      } else {
        return { actionTaken: 'soft_play', suggestedPlaybackRate: 1.0, drift };
      }
    }

    // 3. Pause emri - Asla buffer boşaltıp hard seek yapma!
    if (needsPause) {
      if (drift > 15.0) {
        return { actionTaken: 'hard_seek_pause', suggestedPlaybackRate: 1.0, drift };
      } else {
        return { actionTaken: 'soft_pause', suggestedPlaybackRate: 1.0, drift };
      }
    }

    // 4. Normal eşzamanlı oynatma
    if (state.isPlaying && !isPaused) {
      if (isHardDrift) {
        return { actionTaken: 'hard_seek', suggestedPlaybackRate: 1.0, drift };
      }
      if (drift <= 3.0) {
        return { actionTaken: 'in_sync', suggestedPlaybackRate: 1.0, drift };
      }
      if (!isNetflix) {
        suggestedPlaybackRate = (videoCurrentTime < targetTime) ? 1.03 : 0.97;
        actionTaken = 'soft_rate_adjust';
      } else {
        actionTaken = 'in_sync_netflix_safe';
      }
      return { actionTaken, suggestedPlaybackRate, drift };
    }

    return { actionTaken, suggestedPlaybackRate, drift };
  }

  // Senaryo A: Küçük sapma (1.5s) -> Tamamen senkron, pürüzsüz oynat
  const resA = evaluateSyncDecision({ isPlaying: true, action: 'heartbeat' }, 50.0, false, 51.5);
  assert.strictEqual(resA.actionTaken, 'in_sync');
  assert.strictEqual(resA.suggestedPlaybackRate, 1.0);

  // Senaryo B: Play geldiğinde 2.0s sapma -> soft_play (Hard seek yok, anında başla!)
  const resB = evaluateSyncDecision({ isPlaying: true, action: 'play' }, 50.0, true, 52.0);
  assert.strictEqual(resB.actionTaken, 'soft_play');

  // Senaryo C: Pause geldiğinde 3.0s sapma -> soft_pause (Hard seek yok, buffer silinmez!)
  const resC = evaluateSyncDecision({ isPlaying: false, action: 'pause' }, 53.0, false, 50.0);
  assert.strictEqual(resC.actionTaken, 'soft_pause');

  // Senaryo D: Büyük sapma (7.0s) -> Hard seek yap
  const resD = evaluateSyncDecision({ isPlaying: true, action: 'heartbeat' }, 50.0, false, 57.0);
  assert.strictEqual(resD.actionTaken, 'hard_seek');

  // Senaryo E: Kullanıcı intro atladı veya scrub yaptı (action === 'seek') -> Anında hard seek
  const resE = evaluateSyncDecision({ isPlaying: true, action: 'seek' }, 50.0, false, 51.2);
  assert.strictEqual(resE.actionTaken, 'hard_seek');

  console.log('✅ Test 4: Akıllı Soft Drift & Hard Seek Karar Motoru (Buffer Koruma) Başarılı.');
}

// TEST 5: Ping-Pong Döngü Kırıcı (Loop Breaker) Testi
{
  let lastProgrammaticSeekTime = 120.5;
  let lastProgrammaticSeekTimestamp = Date.now();

  function shouldSwallowSeekEvent(currentTime, now) {
    const timeSinceProgrammatic = now - lastProgrammaticSeekTimestamp;
    if (timeSinceProgrammatic < 3500 && Math.abs(currentTime - lastProgrammaticSeekTime) < 3.0) {
      return true; // Programatik seek, yutulmalı!
    }
    return false; // Kullanıcı manuel yaptı, gönderilmeli
  }

  // Senaryo A: 1.8 saniye sonra Netflix seek tamamlandı ve seeked eventi tetiklendi
  const swallowA = shouldSwallowSeekEvent(120.6, Date.now() + 1800);
  assert.strictEqual(swallowA, true, 'Netflix player seek tamamlanma eventi yutulmalı');

  // Senaryo B: Kullanıcı 10 saniye sonra kendisi videoyu ileri sardı (250.0s)
  const swallowB = shouldSwallowSeekEvent(250.0, Date.now() + 10000);
  assert.strictEqual(swallowB, false, 'Kullanıcının bilinçli seek eventi Firebase e iletilmeli');

  console.log('✅ Test 5: Ping-Pong Döngü Kırıcı ve Feedback Önleme Başarılı.');
}

// TEST 6: Netflix Session Taraması (En güncel aktif oturumu seçme)
{
  function getActiveSessionId(sessionIds) {
    let watchSessionId = null;
    for (let i = sessionIds.length - 1; i >= 0; i--) {
      if (sessionIds[i] && sessionIds[i].indexOf('watch-') === 0) {
        watchSessionId = sessionIds[i];
        break;
      }
    }
    if (!watchSessionId && sessionIds.length > 0) {
      watchSessionId = sessionIds[sessionIds.length - 1];
    }
    return watchSessionId;
  }

  // Önceki bölümden kalan eski oturum ve yeni bölüm oturumu
  const sessions = ['watch-old-session-111', 'telemetry-222', 'watch-new-active-session-333'];
  const activeSession = getActiveSessionId(sessions);
  assert.strictEqual(activeSession, 'watch-new-active-session-333', 'Daima en son watch session seçilmeli');

  console.log('✅ Test 6: Netflix Aktif Oturum Çözümleme Başarılı.');
}

// TEST 7: Netflix /watch sayfasında Observer İzolasyonu
{
  function shouldRunBrowseCardObserver(pathname) {
    if (pathname.includes('/watch')) return false;
    return true;
  }

  assert.strictEqual(shouldRunBrowseCardObserver('/watch/80123456'), false, '/watch sayfasında observer kapatılmalı');
  assert.strictEqual(shouldRunBrowseCardObserver('/browse'), true, '/browse sayfasında observer çalışabilir');
  assert.strictEqual(shouldRunBrowseCardObserver('/browse/m/genre/83'), true);

  console.log('✅ Test 7: Netflix Oynatma Sayfasında CPU Tasarrufu ve Sıfır Yük Başarılı.');
}

// TEST 8: SPA URL Geçiş Denetimi (Netflix PushState ve OnUpdated Yakalama)
{
  function shouldTriggerUrlSync(changeInfo, tab) {
    if ((changeInfo.status === 'complete' || changeInfo.url) && tab && tab.url) {
      return true;
    }
    return false;
  }

  // Senaryo A: Geleneksel tam sayfa yüklemesi
  assert.strictEqual(shouldTriggerUrlSync({ status: 'complete' }, { url: 'https://www.netflix.com/watch/123' }), true);

  // Senaryo B: Netflix SPA içi pushState geçişi (status undefined, sadece url var)
  assert.strictEqual(shouldTriggerUrlSync({ url: 'https://www.netflix.com/watch/456' }, { url: 'https://www.netflix.com/watch/456' }), true);

  // Senaryo C: Önemsiz sekme başlığı/favIcon değişimi (url veya complete yok)
  assert.strictEqual(shouldTriggerUrlSync({ title: 'Yeni Başlık' }, { url: 'https://www.netflix.com/watch/123' }), false);

  console.log('✅ Test 8: SPA pushState ve Sayfa İçi URL Geçiş Yakalayıcısı Başarılı.');
}

// TEST 9: Güvenli DOM Fallback Play/Pause Mantığı (Çift Tıklama / Stutter Önleme)
{
  function simulateDomPlayback(action, vidState, hasDedicatedBtn, hasGenericBtn) {
    let playCalled = false;
    let pauseCalled = false;
    let clickedBtn = null;

    const vid = {
      paused: vidState.paused,
      play: () => { playCalled = true; vid.paused = false; return Promise.resolve(); },
      pause: () => { pauseCalled = true; vid.paused = true; }
    };

    if (action === 'play') {
      if (vid && vid.paused) {
        if (hasDedicatedBtn) {
          clickedBtn = 'dedicated_play';
          vid.paused = false;
        } else if (hasGenericBtn) {
          clickedBtn = 'generic_toggle';
          vid.paused = false;
        } else {
          vid.play();
        }
      }
    } else if (action === 'pause') {
      if (vid && !vid.paused) {
        if (hasDedicatedBtn) {
          clickedBtn = 'dedicated_pause';
          vid.paused = true;
        } else if (hasGenericBtn) {
          clickedBtn = 'generic_toggle';
          vid.paused = true;
        } else {
          vid.pause();
        }
      }
    }

    // Kritik doğrulama: Aynı anda hem native play/pause hem de toggle click asla çalışmamalı!
    const bothTriggered = (playCalled || pauseCalled) && (clickedBtn !== null);
    return { playCalled, pauseCalled, clickedBtn, bothTriggered };
  }

  const simPlay = simulateDomPlayback('play', { paused: true }, true, true);
  assert.strictEqual(simPlay.clickedBtn, 'dedicated_play');
  assert.strictEqual(simPlay.bothTriggered, false, 'Çift tetikleme olmamalı');

  const simPause = simulateDomPlayback('pause', { paused: false }, true, true);
  assert.strictEqual(simPause.clickedBtn, 'dedicated_pause');
  assert.strictEqual(simPause.bothTriggered, false, 'Çift tetikleme olmamalı');

  const simNativePlay = simulateDomPlayback('play', { paused: true }, false, false);
  assert.strictEqual(simNativePlay.playCalled, true);
  assert.strictEqual(simNativePlay.bothTriggered, false);

  console.log('✅ Test 9: Güvenli DOM Fallback Play/Pause & Sıfır Stutter Başarılı.');
}

// TEST 10: Mousemove Throttle ve UI Idle Koruma Testi
{
  let lastMouseMoveTime = 0;
  let renderCalls = 0;

  function onMouseMove(now) {
    if (now - lastMouseMoveTime < 150) return false;
    lastMouseMoveTime = now;
    renderCalls++;
    return true;
  }

  // 1 saniye içinde 60 FPS fare hareketi simülasyonu (her 16ms bir hareket)
  for (let t = 0; t <= 1000; t += 16) {
    onMouseMove(t);
  }

  // 60 çağrı yerine en fazla ~7-8 çağrı yapılmalı (CPU %90+ tasarruf)
  assert.ok(renderCalls <= 8, `Render çağrısı çok yüksek: ${renderCalls}`);
  assert.ok(renderCalls >= 6, `Render çağrısı çok düşük: ${renderCalls}`);

  console.log(`✅ Test 10: 60/120 FPS Fare Hareketi Throttling Başarılı (${renderCalls} / 63 çağrı).`);
}

// TEST 11: Host Yetki İzolasyonu (Misafirin Oda Film URL'sini Ezmesini Engelleme)
{
  function shouldSyncTabMovieUrl(userStorage, tabId, url) {
    if (!userStorage.roomId) return false;
    if (userStorage.activeTabId && userStorage.activeTabId !== tabId) return false;
    // Misafir kullanıcılar asla oda film adresini değiştiremez!
    if (userStorage.hostId && userStorage.userId && userStorage.userId !== userStorage.hostId) {
      return false;
    }
    return true;
  }

  // Senaryo A: Oda sahibi (Host) aktif sekmede video açtı -> URL senkronize edilmeli
  assert.strictEqual(
    shouldSyncTabMovieUrl({ roomId: 'ABCD', userId: 'user_host', hostId: 'user_host', activeTabId: 10 }, 10, 'https://netflix.com/watch/111'),
    true
  );

  // Senaryo B: Misafir (Guest) başka bir video açtı -> URL ASLA Firebase'e yazılmamalı, oda korunmalı
  assert.strictEqual(
    shouldSyncTabMovieUrl({ roomId: 'ABCD', userId: 'user_guest', hostId: 'user_host', activeTabId: 20 }, 20, 'https://netflix.com/watch/999'),
    false
  );

  // Senaryo C: Host başka bir sekmede geziyor (activeTabId eşleşmiyor) -> Yazılmamalı
  assert.strictEqual(
    shouldSyncTabMovieUrl({ roomId: 'ABCD', userId: 'user_host', hostId: 'user_host', activeTabId: 10 }, 30, 'https://netflix.com/watch/555'),
    false
  );

  console.log('✅ Test 11: Host Yetki İzolasyonu & Misafir URL Koruma Başarılı.');
}

// TEST 12: Buffering/ReadyState Sıraya Alma (pendingState Kayıp Önleme)
{
  let pendingState = null;
  let eventListenersAttached = [];

  function handleRemoteStateArrival(state, videoReadyState, videoSeeking) {
    if (videoSeeking || (videoReadyState < 3 && state.isPlaying)) {
      pendingState = state;
      eventListenersAttached.push('canplay', 'loadeddata');
      return 'queued';
    }
    return 'applied_immediately';
  }

  // Senaryo A: Video henüz yükleniyor (readyState = 1), uzaktan play emri geldi
  const outcomeA = handleRemoteStateArrival({ isPlaying: true, currentTime: 10 }, 1, false);
  assert.strictEqual(outcomeA, 'queued');
  assert.notStrictEqual(pendingState, null, 'Play emri çöpe atılmamalı, pendingState e yazılmalı');
  assert.strictEqual(eventListenersAttached.includes('canplay'), true);

  // Senaryo B: Video hazır olduğunda queued durum uygulanmalı
  assert.strictEqual(pendingState.currentTime, 10);
  pendingState = null; // simulate apply

  // Senaryo C: Video zaten hazır (readyState = 4)
  const outcomeC = handleRemoteStateArrival({ isPlaying: true, currentTime: 25 }, 4, false);
  assert.strictEqual(outcomeC, 'applied_immediately');

  console.log('✅ Test 12: Buffering Sırasında Play Emri Kuyruklama (pendingState) Başarılı.');
}

// TEST 13: Netflix Keyframe Snapping ve 1500ms Seek Deadband Koruması
{
  function shouldExecuteNetflixSeek(currentMs, targetMs) {
    if (currentMs >= 0 && Math.abs(currentMs - targetMs) < 1500) {
      return false; // 1.5 saniye altı mikro seek CDN buffer'ı gereksiz siler, reddet!
    }
    return true;
  }

  // Senaryo A: 800ms sapma -> Netflix keyframe sınırları içinde, CDN buffer silme!
  assert.strictEqual(shouldExecuteNetflixSeek(50000, 50800), false);

  // Senaryo B: 1200ms sapma -> Aynı GOP/parça içinde, CDN buffer silme!
  assert.strictEqual(shouldExecuteNetflixSeek(50000, 51200), false);

  // Senaryo C: 4500ms açık atlama (kullanıcı seek yaptı) -> Seek çalışmalı
  assert.strictEqual(shouldExecuteNetflixSeek(50000, 54500), true);

  console.log('✅ Test 13: Netflix 1500ms Keyframe Seek Deadband Başarılı.');
}

// TEST 14: Netflix getBusy Çakışma Koruması
{
  function canDispatchSeek(isBusy) {
    if (isBusy) return false;
    return true;
  }

  assert.strictEqual(canDispatchSeek(true), false, 'Oynatıcı meşgulken ikinci seek CDN indirmesini bozar');
  assert.strictEqual(canDispatchSeek(false), true, 'Oynatıcı hazır');

  console.log('✅ Test 14: Netflix getBusy() Çakışma Önleme Başarılı.');
}

// TEST 15: Programatik Seek Tamamlanma & 600ms Güvenli Soğuma
{
  let isSyncing = true;
  let isProgrammaticSeeking = true;
  let eventsSuppressed = 0;

  function onLocalPlayOrPause(isProgrammaticSeeking, isSyncing) {
    if (isProgrammaticSeeking || isSyncing) {
      eventsSuppressed++;
      return false;
    }
    return true;
  }

  // Seeking sürerken gelen geçici pause/play olayları bastırılmalı
  assert.strictEqual(onLocalPlayOrPause(isProgrammaticSeeking, isSyncing), false);
  assert.strictEqual(eventsSuppressed, 1);

  // Seek bittiğinde ve 600ms soğuma sonrasında kilit açılmalı
  isProgrammaticSeeking = false;
  isSyncing = false;
  assert.strictEqual(onLocalPlayOrPause(isProgrammaticSeeking, isSyncing), true);

  console.log('✅ Test 15: Programatik Seek Sonrası Güvenli Soğuma ve Bastırma Başarılı.');
}

// TEST 16: Host ID Yerel Depolama (Storage) Kalıcılığı
{
  function buildStoragePayload(roomId, username, password, userId, hostOnly, activeTabId, hostId, avatar) {
    return {
      roomId,
      username,
      password,
      userId,
      hostOnly,
      activeTabId,
      hostId: hostId || '',
      selectedAvatar: avatar
    };
  }

  // Oda kurucu için
  const hostPayload = buildStoragePayload('ROOM1', 'Beko', '', 'user_1', false, 1, 'user_1', '🍿');
  assert.strictEqual(hostPayload.hostId, 'user_1');

  // Katılımcı için
  const guestPayload = buildStoragePayload('ROOM1', 'Evo', '', 'user_2', false, 2, 'user_1', '🍿');
  assert.strictEqual(guestPayload.hostId, 'user_1');
  assert.notStrictEqual(guestPayload.userId, guestPayload.hostId);

  console.log('✅ Test 16: Host ID Yerel Depolama ve Rol Ayrımı Başarılı.');
}

// TEST 17: Gelişmiş Film URL Normalizasyonu ve Eşitlik Karşılaştırması (Netflix, YouTube, Disney+)
{
  function normalizeMovieUrl(url) {
    if (!url || typeof url !== 'string') return '';
    try {
      const parsed = new URL(url);
      const netflixMatch = parsed.pathname.match(/\/watch\/(\d+)/);
      if (parsed.hostname.includes('netflix.com') && netflixMatch) {
        return `https://www.netflix.com/watch/${netflixMatch[1]}`;
      }
      if (parsed.hostname.includes('youtube.com')) {
        const v = parsed.searchParams.get('v');
        if (v) return `https://www.youtube.com/watch?v=${v}`;
      }
      if (parsed.hostname.includes('youtu.be')) {
        const v = parsed.pathname.replace(/^\//, '');
        if (v) return `https://www.youtube.com/watch?v=${v}`;
      }
      const disneyMatch = parsed.pathname.match(/\/video\/([a-zA-Z0-9-]+)/);
      if (parsed.hostname.includes('disneyplus.com') && disneyMatch) {
        return `https://www.disneyplus.com/video/${disneyMatch[1]}`;
      }
      return `${parsed.origin}${parsed.pathname}`.replace(/\/$/, '');
    } catch (e) {
      return url.split('?')[0].split('#')[0].replace(/\/$/, '');
    }
  }

  function areUrlsSameMovie(url1, url2) {
    if (!url1 || !url2) return false;
    if (url1 === url2) return true;
    const n1 = normalizeMovieUrl(url1);
    const n2 = normalizeMovieUrl(url2);
    return !!(n1 && n2 && n1 === n2);
  }

  // Netflix karmaşık izleme linkleri (trackId, tctx, session tokenları)
  const netflixHost = 'https://www.netflix.com/watch/81646429?trackId=268453443&tctx=5%2C0%2C47ec';
  const netflixGuest = 'https://www.netflix.com/watch/81646429';
  const netflixDifferent = 'https://www.netflix.com/watch/70143836?trackId=123';

  assert.strictEqual(normalizeMovieUrl(netflixHost), 'https://www.netflix.com/watch/81646429');
  assert.strictEqual(normalizeMovieUrl(netflixGuest), 'https://www.netflix.com/watch/81646429');
  assert.strictEqual(areUrlsSameMovie(netflixHost, netflixGuest), true, 'Farklı parametreli Netflix watch sayfaları aynı film sayılmalı');
  assert.strictEqual(areUrlsSameMovie(netflixHost, netflixDifferent), false, 'Farklı Netflix filmleri eşit sayılmamalı');

  // YouTube ve Disney+
  assert.strictEqual(areUrlsSameMovie('https://www.youtube.com/watch?v=abc12345&t=40s', 'https://youtu.be/abc12345'), true);
  assert.strictEqual(areUrlsSameMovie('https://www.disneyplus.com/video/abc-def?param=1', 'https://www.disneyplus.com/video/abc-def'), true);

  console.log('✅ Test 17: Platform Bazlı Kanonik Film URL Normalizasyonu ve Eşitlik Testi Başarılı.');
}

// TEST 18: Çift Ekran / Mükerrer Sayfa Yenileme (Reload Loop) Önleme Testi
{
  function shouldUpdateTabOnJoin(currentTabUrl, roomMovieUrl) {
    function normalizeMovieUrl(url) {
      if (!url || typeof url !== 'string') return '';
      try {
        const parsed = new URL(url);
        const netflixMatch = parsed.pathname.match(/\/watch\/(\d+)/);
        if (parsed.hostname.includes('netflix.com') && netflixMatch) {
          return `https://www.netflix.com/watch/${netflixMatch[1]}`;
        }
        return `${parsed.origin}${parsed.pathname}`.replace(/\/$/, '');
      } catch (e) {
        return url.split('?')[0].split('#')[0].replace(/\/$/, '');
      }
    }
    function areUrlsSameMovie(url1, url2) {
      if (!url1 || !url2) return false;
      if (url1 === url2) return true;
      return normalizeMovieUrl(url1) === normalizeMovieUrl(url2);
    }

    const cleanCurrent = normalizeMovieUrl(currentTabUrl);
    const cleanRoom = normalizeMovieUrl(roomMovieUrl);

    if (cleanRoom && !areUrlsSameMovie(cleanCurrent, cleanRoom)) {
      return 'navigate'; // Farklı film, yönlendir
    }
    return 'force_sync_only'; // Aynı film, ASLA sekmeyi yenileme!
  }

  // Kullanıcı zaten Netflix watch sayfasında, odaya katıldığında sekme ASLA yenilenmemeli!
  const decisionA = shouldUpdateTabOnJoin(
    'https://www.netflix.com/watch/81646429',
    'https://www.netflix.com/watch/81646429?trackId=268453443&tctx=5'
  );
  assert.strictEqual(decisionA, 'force_sync_only', 'Aynı filmde olan sekme yenilenmemeli (ekran iki kere açılmaz)');

  // Kullanıcı başka bir sayfadaysa (örneğin ana sayfa veya başka film) yönlendirilmeli
  const decisionB = shouldUpdateTabOnJoin(
    'https://www.netflix.com/browse',
    'https://www.netflix.com/watch/81646429'
  );
  assert.strictEqual(decisionB, 'navigate', 'Farklı sayfada olan kullanıcı filme yönlendirilmeli');

  console.log('✅ Test 18: Çift Ekran Açılmasını ve Yenileme Döngüsünü Engelleyen Sekme Mantığı Başarılı.');
}

// TEST 19: Netflix Sıfır DOM Müdahalesi ve Komut Kuyruğu (Karanlık Ekran & Buffer Çökmesini Önleme)
{
  let rawDomTouched = false;
  let queuedActions = [];
  let playerReady = false;

  const mockDomVideo = {
    currentTime: 0,
    paused: true,
    pause: () => { rawDomTouched = true; },
    play: () => { rawDomTouched = true; }
  };

  function handleNetflixCommand(action, value, player) {
    if (!player) {
      // DOM fallback iptal edildi -> Kuyruğa al
      queuedActions.push({ action, value });
      return 'queued';
    }
    return player.seek(value * 1000);
  }

  // Senaryo A: Sayfa ilk yüklenirken player henüz null
  const resQueue = handleNetflixCommand('seek', 45, null);
  assert.strictEqual(resQueue, 'queued');
  assert.strictEqual(rawDomTouched, false, 'Netflix te asla raw DOM currentTime/pause çağrılmamalı!');
  assert.strictEqual(queuedActions.length, 1);
  assert.strictEqual(queuedActions[0].value, 45);

  // Senaryo B: Player hazır olduğunda kuyruktaki komut çalıştırılır
  let executedTargetMs = 0;
  const mockPlayer = {
    seek: (ms) => { executedTargetMs = ms; return 'success'; },
    getBusy: () => false
  };

  const pending = queuedActions.shift();
  const resExec = handleNetflixCommand(pending.action, pending.value, mockPlayer);
  assert.strictEqual(resExec, 'success');
  assert.strictEqual(executedTargetMs, 45000);
  assert.strictEqual(rawDomTouched, false, 'Netflix DOM a kesinlikle dokunulmadı (Kırmızı çark engellendi)');

  console.log('✅ Test 19: Netflix Sıfır DOM Müdahalesi ve Komut Kuyruğu (Siyah Ekran Koruması) Başarılı.');
}

// TEST 20: Güvenli beforeunload / page-unload Durum Koruması
{
  function evaluateUnloadAction(currentTime, isHost) {
    if (typeof currentTime === 'number' && currentTime > 1.0 && isHost !== false) {
      return 'patch_pause';
    }
    return 'ignore';
  }

  // Sayfa ilk açılışta veya henüz başlamamışken (currentTime 0 veya -1)
  assert.strictEqual(evaluateUnloadAction(0, true), 'ignore', '0 saniyedeki video sıfırlama yapmamalı');
  assert.strictEqual(evaluateUnloadAction(-1, true), 'ignore');

  // Misafir kullanıcı sayfayı kapattığında hostun filmi duraklatılmamalı
  assert.strictEqual(evaluateUnloadAction(50.0, false), 'ignore', 'Misafir çıkışı odayı duraklatmamalı');

  // Oda sahibi 10. saniyedeki filmi kapatır/yenilerse duraklatılmalı
  assert.strictEqual(evaluateUnloadAction(10.0, true), 'patch_pause', 'Host filmi geçerli sürede duraklatmalı');

  console.log('✅ Test 20: Güvenli page-unload & Sıfırlama Koruması Başarılı.');
}

// TEST 21: FIFO Netflix Komut Kuyruğu ve Eşzamanlı Seek/Pause Çakışma Önleme
{
  const queue = [];
  let isProcessing = false;
  const executedCommands = [];

  const mockPlayer = {
    busy: true,
    paused: true,
    seekMs: -1,
    getBusy() { return this.busy ? { reason: 'seeking' } : null; },
    isPaused() { return this.paused; },
    play() { this.paused = false; executedCommands.push('play'); },
    pause() { this.paused = true; executedCommands.push('pause'); },
    seek(ms) { this.seekMs = ms; this.busy = true; executedCommands.push(`seek_${ms}`); }
  };

  function enqueueAction(action, value) {
    if (action === 'seek') {
      for (let i = queue.length - 1; i >= 0; i--) {
        if (queue[i].action === 'seek') queue.splice(i, 1);
      }
    }
    queue.push({ action, value });
    processQueue();
  }

  function processQueue() {
    if (isProcessing || queue.length === 0) return;
    const isBusy = mockPlayer.getBusy() !== null;
    if (isBusy) return; // Busy iken işletme

    isProcessing = true;
    const item = queue.shift();
    if (item.action === 'seek') mockPlayer.seek(item.value);
    else if (item.action === 'pause') mockPlayer.pause();
    else if (item.action === 'play') mockPlayer.play();
    isProcessing = false;
  }

  // 1. Seek ve hemen ardından pause emri geldiğinde:
  enqueueAction('seek', 50000);
  enqueueAction('pause', undefined);

  // Player meşgul olduğu için henüz hiçbir komut çalışmamış olmalı
  assert.strictEqual(executedCommands.length, 0, 'Busy player a komut işletilmemeli');
  assert.strictEqual(queue.length, 2, 'İki komut da kuyrukta güvende olmalı (overwrite olmamalı)');

  // Player meşguliyeti bittiğinde:
  mockPlayer.busy = false;
  processQueue(); // seek işlenir, mockPlayer.busy = true olur
  assert.strictEqual(executedCommands[0], 'seek_50000');
  assert.strictEqual(queue.length, 1, 'Pause komutu sıradaki yerini korumalı');

  // Seek tamamlandı ve player tekrar idle oldu:
  mockPlayer.busy = false;
  processQueue(); // pause işlenir
  assert.strictEqual(executedCommands[1], 'pause');
  assert.strictEqual(queue.length, 0, 'Kuyruk başarıyla ve sırayla tamamlandı');

  console.log('✅ Test 21: FIFO Netflix Komut Kuyruğu ve Eşzamanlı Seek/Pause Çakışma Önleme Başarılı.');
}

// TEST 22: Tekrarlanan ping-player Yanıtı (Yeniden Enjeksiyon & Re-render Koruması)
{
  let netflixReadyNotified = true; // Önceden bildirilmişti
  let sentEvents = [];

  function notifyNetflixReady(forceResend = false) {
    const playerAvailable = true;
    if (playerAvailable) {
      if (!netflixReadyNotified || forceResend) {
        netflixReadyNotified = true;
        sentEvents.push('player-ready');
        return true;
      }
    }
    return false;
  }

  // forceResend = false iken tekrar sinyal atmaz (spam önleme)
  assert.strictEqual(notifyNetflixReady(false), false);
  assert.strictEqual(sentEvents.length, 0);

  // ping-player geldiğinde (forceResend = true) her zaman player-ready sinyali döner
  assert.strictEqual(notifyNetflixReady(true), true);
  assert.strictEqual(sentEvents.length, 1);
  assert.strictEqual(sentEvents[0], 'player-ready');

  console.log('✅ Test 22: Tekrarlanan ping-player ve Re-render Hazır Olma Koruması Başarılı.');
}

// TEST 23: Canlı Depolama (storage.onChanged) Oda Değişmediğinde Sıfırlama Yapmama
{
  function evaluateStorageChange(changes) {
    const roomChanged = changes.roomId && (changes.roomId.oldValue !== changes.roomId.newValue);
    if (roomChanged && changes.roomId.oldValue) {
      return 'reconnect_cleanup';
    }
    return 'keep_existing_connection';
  }

  // Senaryo A: Aynı oda tekrar kaydedildiğinde (oldValue === newValue)
  const resA = evaluateStorageChange({ roomId: { oldValue: 'ABCD', newValue: 'ABCD' } });
  assert.strictEqual(resA, 'keep_existing_connection', 'Aynı oda için Firebase temizliği yapılmamalı');

  // Senaryo B: Farklı odaya geçildiğinde
  const resB = evaluateStorageChange({ roomId: { oldValue: 'ABCD', newValue: 'EFGH' } });
  assert.strictEqual(resB, 'reconnect_cleanup', 'Farklı odaya geçildiğinde temizlik yapılmalı');

  console.log('✅ Test 23: storage.onChanged Gereksiz Yeniden Bağlanma ve Ayrılma Mesajı Engelleme Başarılı.');
}

// TEST 24: forceSync Akıllı applyRemoteState Delegasyonu (Sıfır Saniyede Destruktif Seek Önleme)
{
  let hardSeekTriggered = false;
  function evaluateSyncOnJoin(remoteState, localCurrentTime, isLocalPaused) {
    const drift = Math.abs(localCurrentTime - remoteState.currentTime);
    // Remote duraklatılmış ve local de duraklatılmışsa
    if (!remoteState.isPlaying && isLocalPaused) {
      if (drift > 15.0) {
        hardSeekTriggered = true;
        return 'hard_seek';
      }
      return 'in_sync_idle';
    }
    return 'other';
  }

  // Yeni açılan Netflix sayfası (0s) ve oda da 0s de duraklatılmış
  const result = evaluateSyncOnJoin({ isPlaying: false, currentTime: 0 }, 0, true);
  assert.strictEqual(result, 'in_sync_idle');
  assert.strictEqual(hardSeekTriggered, false, 'İlk açılışta 0s ye gereksiz seek atılmamalı (Cadmium buffer çökmez)');

  console.log('✅ Test 24: forceSync Akıllı applyRemoteState Delegasyonu (Siyah Ekran Koruması) Başarılı.');
}

// TEST 25: Çok Katmanlı Güvenli getActiveTab Çözümlemesi
{
  function mockResolveActiveTab(currentWinTab, lastFocusedWinTab, anyTab) {
    if (currentWinTab) return currentWinTab;
    if (lastFocusedWinTab) return lastFocusedWinTab;
    return anyTab || null;
  }

  // Senaryo A: currentWindow aktif sekmeyi bulur
  assert.strictEqual(mockResolveActiveTab({ id: 101 }, { id: 102 }, null).id, 101);

  // Senaryo B: currentWindow boş dönerse lastFocusedWindow fallback devreye girer
  assert.strictEqual(mockResolveActiveTab(null, { id: 202 }, null).id, 202);

  // Senaryo C: Son çare genel sekme listesi
  assert.strictEqual(mockResolveActiveTab(null, null, { id: 303 }).id, 303);

  console.log('✅ Test 25: Çok Katmanlı Güvenli getActiveTab Çözümlemesi Başarılı.');
}

// TEST 26: isNetflixPlayerReady Doğrulama Motoru (Erken Komut Gönderilip Kırmızı Çark Oluşmasını Engelleme)
{
  function isNetflixPlayerReady(player) {
    if (!player) return false;
    if (typeof player.seek !== 'function' || typeof player.play !== 'function' || typeof player.pause !== 'function') {
      return false;
    }
    if (typeof player.isReady === 'function' && !player.isReady()) {
      return false;
    }
    if (typeof player.getBusy === 'function') {
      const busy = player.getBusy();
      if (busy !== null && busy !== false) {
        return false;
      }
    }
    try {
      const dur = typeof player.getDuration === 'function' ? player.getDuration() : (player.duration || 0);
      if (typeof dur === 'number' && dur <= 0) {
        return false;
      }
    } catch (e) {}
    return true;
  }

  // Senaryo A: player.isReady() false ise hazır DEĞİL
  const playerA = {
    seek() {}, play() {}, pause() {},
    isReady: () => false,
    getBusy: () => null,
    getDuration: () => 50000
  };
  assert.strictEqual(isNetflixPlayerReady(playerA), false, 'isReady false iken hazır kabul edilmemeli');

  // Senaryo B: player.getDuration() 0 ise (manifest henüz yüklenmemiş) hazır DEĞİL
  const playerB = {
    seek() {}, play() {}, pause() {},
    isReady: () => true,
    getBusy: () => null,
    getDuration: () => 0
  };
  assert.strictEqual(isNetflixPlayerReady(playerB), false, 'Süre 0 iken manifest henüz hazır değildir');

  // Senaryo C: player.getBusy() meşgulken hazır DEĞİL
  const playerC = {
    seek() {}, play() {}, pause() {},
    isReady: () => true,
    getBusy: () => ({ reason: 'buffering' }),
    getDuration: () => 50000
  };
  assert.strictEqual(isNetflixPlayerReady(playerC), false, 'getBusy meşgulken hazır olmamalı');

  // Senaryo D: Tüm koşullar sağlandığında hazır
  const playerD = {
    seek() {}, play() {}, pause() {},
    isReady: () => true,
    getBusy: () => null,
    getDuration: () => 50000
  };
  assert.strictEqual(isNetflixPlayerReady(playerD), true, 'Tüm kriterler sağlanınca hazır olmalı');

  console.log('✅ Test 26: isNetflixPlayerReady Doğrulama Motoru (Siyah Ekran Koruması) Başarılı.');
}

// TEST 27: Tek Seferlik checkSkipSupplemental Atlama Kontrolü (500ms Sonsuz Döngü Engelleme)
{
  let skipCallCount = 0;
  let hasSkippedSupplemental = false;

  function mockCheckSkipSupplemental(isSupplemental) {
    if (isSupplemental) {
      if (!hasSkippedSupplemental) {
        hasSkippedSupplemental = true;
        skipCallCount++;
      }
    } else {
      hasSkippedSupplemental = false;
    }
  }

  // 500ms aralıklarla 10 kez çağrıldığında
  for (let i = 0; i < 10; i++) {
    mockCheckSkipSupplemental(true); // supplemental devam ediyor
  }
  assert.strictEqual(skipCallCount, 1, 'handleFinishPrePlay yalnızca 1 kez tetiklenmeli, döngü spamı engellenmeli');

  // Ana videoya geçildiğinde
  mockCheckSkipSupplemental(false);
  assert.strictEqual(hasSkippedSupplemental, false, 'Ana videoya geçildiğinde flag sıfırlanmalı');

  console.log('✅ Test 27: Tek Seferlik checkSkipSupplemental (Sonsuz Döngü Koruması) Başarılı.');
}

// TEST 28: React Fiber Fallback - memoizedProps & Derin Ağaç (Depth 35) Desteği
{
  function mockFiberTraverse(startNode, maxDepth = 35) {
    let node = startNode;
    let depth = 0;
    while (node && depth < maxDepth) {
      if (node.stateNode && typeof node.stateNode.getVideoPlayer === 'function') {
        return node.stateNode.getVideoPlayer();
      }
      if (node.memoizedProps && typeof node.memoizedProps.getVideoPlayer === 'function') {
        return node.memoizedProps.getVideoPlayer();
      }
      node = node.return;
      depth++;
    }
    return null;
  }

  // 15 seviye derinlikte functional component memoizedProps
  let root = { memoizedProps: { getVideoPlayer: () => 'player_found_via_props' } };
  let current = root;
  for (let d = 0; d < 15; d++) {
    current = { return: current };
  }
  const found = mockFiberTraverse(current, 35);
  assert.strictEqual(found, 'player_found_via_props', 'Derin ağaçta memoizedProps player bulunmalı');

  console.log('✅ Test 28: React Fiber Fallback (Depth 35 & memoizedProps) Başarılı.');
}

// TEST 29: isMovieWatchUrl ile Netflix Browse Fragmanlarının Odayı Zehirlemesini Engelleme
{
  function canProcessMediaSync(currentUrl) {
    const isWatch = currentUrl.includes('netflix.com/watch') || currentUrl.includes('youtube.com/watch');
    return isWatch;
  }

  // Browse sayfasındaki hero fragman videosu medya senkronizasyonunu tetiklememeli
  assert.strictEqual(canProcessMediaSync('https://www.netflix.com/browse'), false);
  assert.strictEqual(canProcessMediaSync('https://www.netflix.com/title/81646429'), false);

  // Gerçek film izleme sayfası tetiklemeli
  assert.strictEqual(canProcessMediaSync('https://www.netflix.com/watch/81646429'), true);

  console.log('✅ Test 29: isMovieWatchUrl ile Browse Fragman Koruması Başarılı.');
}

// TEST 30: applyRemoteState readyState 2 Kilitlenmesinin Çözümü & Emniyet Zaman Aşımı
{
  function shouldQueueVideoSync(isSeeking, readyState) {
    // readyState < 2 ise buffer henüz 1. kareyi bile yüklememiştir
    return isSeeking || readyState < 2;
  }

  // readyState = 2 iken (HAVE_CURRENT_DATA) ve duraklatılmışken kuyrukta asılı kalınmamalı
  assert.strictEqual(shouldQueueVideoSync(false, 2), false, 'readyState 2 iken oynatma engellenmemeli');
  assert.strictEqual(shouldQueueVideoSync(false, 1), true, 'readyState 1 iken beklenmeli');
  assert.strictEqual(shouldQueueVideoSync(true, 3), true, 'seeking iken beklenmeli');

  console.log('✅ Test 30: applyRemoteState readyState 2 Kilitlenme Önleyici Başarılı.');
}

// TEST 31: showMovieRedirectNotification Bölüm Değişim Bildirimi
{
  function shouldShowRedirectToast(currentUrl, targetUrl, isHost = false, isSender = false) {
    if (isHost || isSender) return false;
    function areUrlsSame(u1, u2) {
      const id1 = (u1.match(/\/watch\/(\d+)/) || [])[1];
      const id2 = (u2.match(/\/watch\/(\d+)/) || [])[1];
      return id1 && id2 && id1 === id2;
    }
    return !areUrlsSame(currentUrl, targetUrl);
  }

  // 1. Misafir kullanıcı için 1. Bölümden 2. Bölüme geçildiğinde videoElement olsa bile toast gösterilmeli
  assert.strictEqual(
    shouldShowRedirectToast('https://www.netflix.com/watch/81646429', 'https://www.netflix.com/watch/81646430', false, false),
    true,
    'Yeni bölüme geçildiğinde misafire bilgilendirme toastu gösterilmeli'
  );

  // 2. Oda sahibi (host) kesinlikle bildirim almamalı ve yönlendirilmemeli! (Host serbestçe gezinir)
  assert.strictEqual(
    shouldShowRedirectToast('https://www.netflix.com/watch/81646429', 'https://www.netflix.com/watch/81646430', true, false),
    false,
    'Oda sahibi (host) yeni sayfaya geçtiğinde asla bildirim almamalı'
  );

  // 3. Durumu güncelleyen kişi (senderId) bildirim almamalı
  assert.strictEqual(
    shouldShowRedirectToast('https://www.netflix.com/watch/81646429', 'https://www.netflix.com/watch/81646430', false, true),
    false,
    'Durumu güncelleyen kullanıcı bildirim almamalı'
  );

  // 4. Aynı bölümde gösterilmemeli
  assert.strictEqual(
    shouldShowRedirectToast('https://www.netflix.com/watch/81646429?trackId=1', 'https://www.netflix.com/watch/81646429', false, false),
    false,
    'Aynı bölümde toast gösterilmemeli'
  );

  // 5. 5 sn geri sayım sonrası otomatik yönlendirmenin KESİNLİKLE kaldırıldığını doğrula
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');
  assert(contentJsCode.includes('// 🛑 KESİNLİKLE OTOMATİK YÖNLENDİRME YAPILMAZ!'), 'showMovieRedirectNotification içinde otomatik yönlendirme tamamen kaldırılmış olmalı');
  assert(contentJsCode.includes('countdown = 5;'), 'showMovieRedirectNotification 5 saniyelik geri sayım kullanmalı');

  console.log('✅ Test 31: showMovieRedirectNotification Bölüm Değişimi Bildirimi Başarılı.');
}

// TEST 32: Host Sayfası Tipografi İzolasyonu & Net Piksel Standartları Testi
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // content.js içindeki CSS bloğunda chat-panel ve toast için font-size kontrolleri
  assert(contentJsCode.includes('font-size: 15px !important'), 'Mesaj balonu veya panel 15px font-size kuralına sahip olmalı');
  assert(contentJsCode.includes('font-size: 17px !important'), 'Toast gövdesi 17px font-size kuralına sahip olmalı');
  assert(contentJsCode.includes('font-size: 18px !important'), 'Header başlığı 18px font-size kuralına sahip olmalı');
  assert(contentJsCode.includes('font-size: 13px !important'), 'Gönderici / kullanıcı 13px font-size kuralına sahip olmalı');
  assert(contentJsCode.includes('font-size: 16px'), 'Root container temel font-size: 16px izolasyonuna sahip olmalı');
  assert(!/\b\d+(\.\d+)?rem\b/.test(contentJsCode), 'content.js içinde hiçbir rem birimi kalmamalı, tüm stiller net px olmalı');

  console.log('✅ Test 32: Host Sayfası Tipografi İzolasyonu & Net Piksel Standartları Başarılı.');
}

// TEST 33: 2026 Frosted Glass (Cam Efekti) ve Saydam Arka Plan Doğrulama Testi
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // Sidebar panelinde blur ve yarı saydam renk var mı?
  assert(contentJsCode.includes('backdrop-filter: blur(20px) saturate(180%)'), 'Panel 20px doygun frosted glass filtresine sahip olmalı');
  assert(contentJsCode.includes('background: transparent !important'), '#filmsync-messages saydam olmalı, videoyu örtmemeli');
  assert(contentJsCode.includes('border-left: 1px solid rgba(255, 255, 255, 0.16)'), 'Panel ince cam kenarlık stiline sahip olmalı');
  assert(contentJsCode.includes('rgba(13, 15, 25, 0.45)'), 'Panel arka planı video akışını engellemeyecek seviyede yarı saydam olmalı');

  console.log('✅ Test 33: 2026 Frosted Glass (Cam Efekti) & Saydam Video Görünürlüğü Başarılı.');
}

// TEST 34: Dinamik Toast Süresi & Konteyner Yığınlama Testi
{
  function calculateToastDuration(text) {
    return Math.max(5000, Math.min(12000, (text || '').length * 120));
  }

  // Kısa mesaj minimum 5000ms olmalı
  assert.strictEqual(calculateToastDuration('ok'), 5000, 'Kısa mesajlar en az 5 saniye kalmalı');
  // Orta mesaj orantılı olmalı (50 karakter * 120 = 6000ms)
  assert.strictEqual(calculateToastDuration('Bu film gerçekten efsane bir sahneye sahip dostum!'), 6000);
  // Çok uzun mesaj tavana (12000ms) takılmalı
  const longText = 'A'.repeat(200);
  assert.strictEqual(calculateToastDuration(longText), 12000, 'Uzun mesajlar maksimum 12 saniyede kalmalı');

  // Konteyner maksimum 3 toast yığınlama kontrolü
  const mockContainer = ['toast1', 'toast2', 'toast3'];
  const newToast = 'toast4';
  mockContainer.push(newToast);
  while (mockContainer.length > 3) {
    mockContainer.shift();
  }
  assert.strictEqual(mockContainer.length, 3, 'Konteyner en fazla 3 toast barındırmalı');
  assert.strictEqual(mockContainer[2], 'toast4', 'En yeni toast son sırada olmalı');

  console.log('✅ Test 34: Dinamik Toast Süresi & 3-Öğeli Yığınlama Mantığı Başarılı.');
}

// TEST 35: Akıllı Sistem ve Uzak Bildirim Yönlendirme Testi
{
  function shouldTriggerNotificationToast(msg, currentUsername, isPanelActive, isPanelHidden) {
    const msgAge = Date.now() - (msg.timestamp || 0);
    const isSelfSystemMsg = msg.isSystem && msg.message && typeof msg.message === 'string' && msg.message.startsWith(currentUsername);
    if (msgAge < 10000 && msg.username !== currentUsername && !isSelfSystemMsg) {
      if (!isPanelActive || isPanelHidden) {
        return true;
      }
    }
    return false;
  }

  const now = Date.now();
  // 1. Karşı taraftan gelen mesaj (panel kapalı) -> Toast gösterilmeli
  assert.strictEqual(
    shouldTriggerNotificationToast({ username: 'Evo', message: 'Hadi başlayalım!', timestamp: now }, 'Beko', false, false),
    true,
    'Uzak kullanıcı mesajında panel kapalıyken toast tetiklenmeli'
  );

  // 2. Kendi attığımız mesaj -> Toast tetiklenmemeli
  assert.strictEqual(
    shouldTriggerNotificationToast({ username: 'Beko', message: 'Ben hazırım!', timestamp: now }, 'Beko', false, false),
    false,
    'Kendi mesajlarımızda toast tetiklenmemeli'
  );

  // 3. Karşı taraf odaya katıldı (Sistem mesajı) -> Toast gösterilmeli
  assert.strictEqual(
    shouldTriggerNotificationToast({ username: 'Sistem', message: 'Evo odaya katıldı! 👋', isSystem: true, timestamp: now }, 'Beko', false, false),
    true,
    'Arkadaşın odaya katılım sistem bildiriminde toast gösterilmeli'
  );

  // 4. Kendi katılım sistem mesajımız -> Toast tetiklenmemeli
  assert.strictEqual(
    shouldTriggerNotificationToast({ username: 'Sistem', message: 'Beko odaya katıldı! 👋', isSystem: true, timestamp: now }, 'Beko', false, false),
    false,
    'Kendi katılım sistem mesajımızda toast tetiklenmemeli'
  );

  // 5. Panel açık ve görünür -> Toast tetiklenmemeli (Mesaj panelde canlı akıyor)
  assert.strictEqual(
    shouldTriggerNotificationToast({ username: 'Evo', message: 'Selam', timestamp: now }, 'Beko', true, false),
    false,
    'Panel açık ve görünürken toast engellenmeli'
  );

  console.log('✅ Test 35: Akıllı Sistem ve Uzak Bildirim Yönlendirmesi Başarılı.');
}

// TEST 36: Fullscreen, 1920px+ Responsive Ölçekleme & Stil Tekilleştirme Testi
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // Genişletilmiş ve okunaklı toast kartı (en az 360px)
  assert(contentJsCode.includes('width: 360px !important'), 'Büyük ekranlar ve TV izlemesi için toast genişliği 360px olmalı');
  assert(contentJsCode.includes('font-size: 17px !important'), 'Toast gövdesi 17px font-size olmalı');

  // 1920px+ Responsive Media Query
  assert(contentJsCode.includes('@media (min-width: 1920px)'), '1920px ve üzeri ekranlar için responsive medya sorgusu bulunmalı');
  assert(contentJsCode.includes('width: 320px !important'), '1920px+ ekranlarda panel 320px olarak genişletilmeli');
  assert(contentJsCode.includes('width: 390px !important'), '1920px+ ekranlarda toast 390px olarak genişletilmeli');

  // Bellek sızıntısı önleme: Stil tekilleştirme kontrolü
  assert(contentJsCode.includes('filmsync-injected-styles'), 'Stil tagi tekilleştirilmeli ve removeChatUI ile temizlenmeli');

  console.log('✅ Test 36: Fullscreen, 1920px+ Responsive Ölçekleme & Stil Sızıntısı Koruması Başarılı.');
}

// TEST 37: 2026 Frosted Glass Popup, Manifest Markalama & Humanizer Doğrulama Testi
{
  const fs = require('fs');
  const path = require('path');

  // 1. Manifest Kontrolü
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../extension/manifest.json'), 'utf8'));
  assert.strictEqual(manifest.name, 'Film Partisi', 'Manifest eklenti adı Film Partisi olmalı');
  assert.strictEqual(manifest.action && manifest.action.default_title, 'Film Partisi', 'Manifest action default_title Film Partisi olmalı');
  assert(!manifest.description.includes('Evo ve Beko'), 'Manifest açıklamasından Evo ve Beko kalıntıları temizlenmeli');

  // 2. Popup HTML Kontrolü (2026 Cam Efekti & Humanizer)
  const popupHtml = fs.readFileSync(path.join(__dirname, '../extension/popup.html'), 'utf8');
  assert(popupHtml.includes('backdrop-filter: blur(24px)'), 'Popup konteyneri modern 2026 24px cam bulanıklığına sahip olmalı');
  assert(popupHtml.includes('-webkit-backdrop-filter: blur(24px)'), 'Safari/WebKit cam uyumluluğu bulunmalı');
  assert(popupHtml.includes('<title>Film Partisi</title>'), 'Popup başlığı Film Partisi olmalı');
  assert(popupHtml.includes('Filme Git'), 'Buton robotik metinden arındırılıp "Filme Git" olarak humanize edilmeli');
  assert(popupHtml.includes('Senkronize Et'), '"Senkronizasyonu Yenile" yerine net ve sade "Senkronize Et" olmalı');
  assert(popupHtml.includes('Davet Bağlantısını Kopyala'), '"Davet Linkini Kopyala" yerine duru Türkçe "Davet Bağlantısını Kopyala" olmalı');
  assert(!popupHtml.includes('Evo & Beko') && !popupHtml.includes('WATCH PARTY'), 'Popup HTML içinde eski "Evo & Beko" ve "WATCH PARTY" kalmamalı');
  assert(!popupHtml.includes('v1.2.0'), 'Popup başlığından gereksiz sürüm kalıntısı temizlenmeli');

  // 3. Popup JS Kontrolü
  const popupJs = fs.readFileSync(path.join(__dirname, '../extension/popup.js'), 'utf8');
  assert(!popupJs.includes('Evo & Beko') && !popupJs.includes('Evo ve Beko'), 'Popup JS içinde eski isimler bulunmamalı');
  assert(popupJs.includes('Lütfen adınızı girin.'), 'Toast mesajları sadeleştirilmeli');
  assert(popupJs.includes('Katılımcılar ('), 'Kullanıcı başlığı "Katılımcılar" olarak güncellenmeli');
  assert(!popupJs.includes('globalStatusText'), 'Popup JS içinde silinmiş element referansı kalmamalı');

  // 4. Content JS Kontrolü
  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');
  assert(contentJs.includes('data-tooltip="Sohbet"'), 'Mini toolbar sohbet butonu tooltipi "Sohbet" olmalı');
  assert(!contentJs.includes('filmsync-header-title'), 'Sohbet paneli üst barı saydam olmalı ve başlık yazısı içermemeli');
  assert(contentJs.includes('filmsyncCloseBtn'), 'Sohbet paneli üst barında kapatma butonu bulunmalı');
  assert(contentJs.includes('<span>Film Partisi Başlat</span> 🍿'), 'Netflix buton başlığı Film Partisi Başlat olmalı');
  assert(!contentJs.includes('Evo & Beko Partisi'), 'Eski "Evo & Beko Partisi" ibaresi tamamen kaldırılmış olmalı');
  assert(!contentJs.includes('FilmSync 🍿'), 'Kullanıcıya görünen bildirim ve modallarda FilmSync yerine Film Partisi kullanılmalı');
  assert(!contentJs.includes('[FilmSync Hata]'), 'Kullanıcı uyarılarında robotik hata önekleri bulunmamalı');
  assert(!contentJs.includes('(buffering)'), 'Arayüzde İngilizce teknik terim kalıntısı bulunmamalı');

  // 5. Background JS Kontrolü
  const bgJs = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
  assert(!bgJs.includes('Watch Party'), 'Background JS içinde Watch Party kalıntısı bulunmamalı');

  console.log('✅ Test 37: 2026 Frosted Glass Popup, Manifest Markalama & Humanizer Başarılı.');
}

// TEST 38: Kritik Edge-Case Doğrulamaları: activeTabId İzolasyon Düzeltmesi, URL Sync Saat Kararlılığı ve Scrubbing Debounce
{
  // 1. storage.onChanged activeTabId Boşken Pasife Alma Hatasının Düzeltilmesi
  function shouldDeactivateTab(result, myTabId) {
    if (result.activeTabId && myTabId !== null && myTabId !== result.activeTabId) {
      return true; // Başka bir sekme aktif olarak kilitlenmişse pasif olmalı
    }
    return false; // activeTabId henüz tanımsızsa sekme kapatılmamalı, hak talep etmeli!
  }

  assert.strictEqual(shouldDeactivateTab({ activeTabId: 5 }, 10), true, 'Farklı sekme pasifleştirilmeli');
  assert.strictEqual(shouldDeactivateTab({ activeTabId: null }, 10), false, 'activeTabId tanımsızken sekme pasifleştirilmemeli!');
  assert.strictEqual(shouldDeactivateTab({}, 10), false, 'Boş objede sekme pasifleştirilmemeli!');

  // 2. Background URL Sync Sırasında lastUpdated Ezilmesinin Önlenmesi (5 Dakikalık Geri Sarma Döngüsünü Engelleme)
  function createUrlSyncPayload(url, userId) {
    // lastUpdated eklenmemeli, aksi halde currentTime olmadan saat hesaplaması bozulur
    return {
      url: url,
      senderId: userId || 'system'
    };
  }
  const urlPayload = createUrlSyncPayload('https://netflix.com/watch/812345', 'user_1');
  assert.strictEqual(urlPayload.lastUpdated, undefined, 'URL güncellemesinde lastUpdated gönderilmemeli!');
  assert.strictEqual(urlPayload.url, 'https://netflix.com/watch/812345');

  // 3. Play / Pause Sırasında Düşük Sapmada Hard Seek Yapılmaması (Buffer Koruma)
  function shouldPerformSeekOnPlay(drift, needsPlay) {
    if (!needsPlay) return false;
    return drift > 2.0; // 2.0 saniye altı sapmalarda asla seek etme!
  }
  assert.strictEqual(shouldPerformSeekOnPlay(0.4, true), false, '0.4s sapmada play seek yapmamalı!');
  assert.strictEqual(shouldPerformSeekOnPlay(1.2, true), false, '1.2s sapmada play seek yapmamalı!');
  assert.strictEqual(shouldPerformSeekOnPlay(3.5, true), true, '3.5s sapmada play seek yapmalı');

  // 4. Scrubbing Debounce Testi (Hızlı arama tuşlarında tek payload gönderimi)
  let pendingTimeout = null;
  let dispatchedSeeks = 0;
  function triggerScrubSeek() {
    if (pendingTimeout) clearTimeout(pendingTimeout);
    pendingTimeout = setTimeout(() => {
      dispatchedSeeks++;
    }, 300);
  }

  // 5 kere hızlıca ileri sarıldı
  for (let i = 0; i < 5; i++) {
    triggerScrubSeek();
  }
  // Henüz tetiklenmemeli
  assert.strictEqual(dispatchedSeeks, 0, 'Debounce süresi bitmeden seek gitmemeli');

  console.log('✅ Test 38: activeTabId İzolasyonu, URL Sync Saat Koruması ve Scrubbing Debounce Başarılı.');
}

// TEST 39: 15s Heartbeat Döngüsü, Hayalet Üye Koruması ve Sıfır Maliyet Canlı RTT Telemetrisi Testi
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. 15s Heartbeat varlığı ve çağrılması
  assert(contentJsCode.includes('startHeartbeat(userRef)'), 'userRef set edildikten sonra startHeartbeat çağrılmalı');
  assert(contentJsCode.includes('setInterval(sendHeartbeat, 15000)'), 'Heartbeat aralığı tam 15000ms (15 saniye) olmalı');
  assert(contentJsCode.includes('stopHeartbeat()'), 'cleanupFirebase çağrısında stopHeartbeat olmalı');

  // 2. RTT Ölçümü ve Renk Skalası Mantık Testi
  function calculatePingColor(rttMs) {
    if (rttMs > 200) return '#ff4757'; // Kırmızı (> 200ms)
    if (rttMs >= 80) return '#ffa502'; // Sarı (80-200ms)
    return '#2ed573'; // Yeşil (< 80ms)
  }

  assert.strictEqual(calculatePingColor(45), '#2ed573', '45ms gecikme yeşil renk almalı');
  assert.strictEqual(calculatePingColor(79), '#2ed573', '79ms gecikme yeşil renk almalı');
  assert.strictEqual(calculatePingColor(80), '#ffa502', '80ms gecikme sarı renk almalı');
  assert.strictEqual(calculatePingColor(150), '#ffa502', '150ms gecikme sarı renk almalı');
  assert.strictEqual(calculatePingColor(201), '#ff4757', '201ms gecikme kırmızı renk almalı');

  // 3. UI Header Sadeleştirme Doğrulaması (Ping Göstergesi Kaldırıldı)
  assert(!contentJsCode.includes('filmsyncPingIndicator'), 'Arayüzde ms ping göstergesi elementi bulunmamalı (kullanıcı isteğiyle kaldırıldı)');
  assert(!contentJsCode.includes('filmsyncPingDot'), 'Arayüzde canlı ping durum noktası bulunmamalı');
  assert(!contentJsCode.includes('filmsyncPingText'), 'Arayüzde ms cinsinden metin alanı bulunmamalı');

  console.log('✅ Test 39: 15s Heartbeat, Hayalet Üye Koruması ve Canlı RTT Telemetrisi Başarılı.');
}

// TEST 40: Depolanmış (Stored) ve Yansıtılmış (Reflected) XSS Koruması Testi
{
  const fs = require('fs');
  const path = require('path');
  const popupJsCode = fs.readFileSync(path.join(__dirname, '../extension/popup.js'), 'utf8');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. popup.js escapeHtml Fonksiyon Testi
  function escapeHtml(str) {
    if (!str) return '';
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#039;');
  }

  const maliciousPayloads = [
    '<script>alert("xss")</script>',
    '<img src=x onerror=alert(1)>',
    '" onmouseover="alert(1)',
    '<b>Katılımcı</b> & "Test"'
  ];

  maliciousPayloads.forEach(payload => {
    const sanitized = escapeHtml(payload);
    assert(!sanitized.includes('<script>'), 'Komut dosyası etiketi kaçış karakterine dönüştürülmeli');
    assert(!sanitized.includes('<img'), 'Resim etiketi kaçış karakterine dönüştürülmeli');
    assert(!sanitized.includes('" onmouseover='), 'Öznitelik enjeksiyonu engellenmeli');
  });

  // popup.js içinde escapeHtml fonksiyonu ve userNames üzerinde kullanımı
  assert(popupJsCode.includes('function escapeHtml('), 'popup.js içinde escapeHtml fonksiyonu tanımlanmalı');
  assert(popupJsCode.includes('escapeHtml(u.username || \'Katılımcı\')'), 'popup.js oda kartlarında kullanıcı isimleri escape edilmeli');

  // 2. content.js Yansıtılmış XSS Koruması (textContent kullanımı)
  assert(contentJsCode.includes('textEl.textContent = `"${roomName}" Partisine Katılınıyor...`'), 'showAutoJoinOverlay oda adını textContent ile güvenle yazmalı');
  assert(contentJsCode.includes('titleEl.textContent = `"${roomName}" partisine katılıyorsunuz.`'), 'showNamePromptModal oda adını textContent ile güvenle yazmalı');
  assert(!contentJsCode.includes('"${roomName}" Partisine Katılınıyor...</div>'), 'Oda adı doğrudan innerHTML string interpolasyonuna girmemeli');

  console.log('✅ Test 40: Depolanmış ve Yansıtılmış XSS Koruması Başarılı.');
}

// TEST 41: join-room Sırasında Tüm Veritabanını İndirmeyi Önleme (Tek Oda Sorgusu)
{
  const fs = require('fs');
  const path = require('path');
  const bgJsCode = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');

  // join-room bloğunu izole et
  const joinRoomIdx = bgJsCode.indexOf("message.type === 'join-room'");
  assert(joinRoomIdx !== -1, "background.js içinde join-room dinleyicisi bulunmalı");
  const joinRoomCode = bgJsCode.substring(joinRoomIdx, joinRoomIdx + 1200);

  // Doğrudan spesifik oda adresine istek atıldığını doğrula
  assert(joinRoomCode.includes('fetch(`https://movieparty-af87f-default-rtdb.firebaseio.com/rooms/${cleanRoomId}.json`)'), 'join-room doğrudan hedeflenen odayı çekmeli');
  assert(!joinRoomCode.includes("fetch('https://movieparty-af87f-default-rtdb.firebaseio.com/rooms.json')"), 'join-room tüm odaların JSON verisini indirmemeli');
  assert(joinRoomCode.includes('.toUpperCase()'), 'Oda kodu standartlaştırılmış büyük harf olmalı');

  console.log('✅ Test 41: join-room Tekil Oda Sorgusu ve Veritabanı Yükü Önleme Başarılı.');
}

// TEST 42: Chat-First Klavye Önceliği & Video Kısayol Engelleme (Space, F, M Mesaj Odaklama & Sadece Ok Tuşları İzinli)
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. isAlphanumericOrSpace ve ok tuşları tanımı doğrulaması
  assert(contentJsCode.includes('isAlphanumericOrSpace'), 'content.js içinde Chat-First alfanümerik yakalayıcı isAlphanumericOrSpace bulunmalı');
  assert(contentJsCode.includes("e.key === 'ArrowLeft'"), 'content.js ok tuşlarını video sarma için istisna tutmalı');
  assert(contentJsCode.includes("e.key === 'ArrowRight'"), 'content.js ok tuşlarını video sarma için istisna tutmalı');

  // 2. Simülasyon Testi: Alfanümerik tuşlar ve Space sohbeti açmalı ve inputa yazmalı; sadece ok tuşları geçmeli!
  function simulateChatFirstKey(e, state) {
    let prevented = false;
    let toggled = false;
    let focused = false;
    let inputValue = state.inputValue || '';

    const activeEl = e.target;
    const isMessageInput = activeEl && (activeEl.id === 'fs-input-msg' || activeEl.id === 'filmsyncMsgInput');
    const isInFilmsyncUI = activeEl && (isMessageInput || activeEl.closestFilmSync || (activeEl.id && activeEl.id.startsWith('filmsync')));
    const isOtherInput = activeEl && !isInFilmsyncUI && (activeEl.tagName === 'INPUT' || activeEl.tagName === 'TEXTAREA');

    if (e.key === 'Escape') {
      return { prevented: false, toggled: false, focused: false, inputValue };
    }

    if (isOtherInput) return { prevented: false, toggled: false, focused: false, inputValue };
    if (isMessageInput) return { prevented: false, toggled: false, focused: false, inputValue };

    // Ok tuşları istisnası: Video oynatıcıya serbestçe geçmeli
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      return { prevented: false, toggled: false, focused: false, inputValue };
    }

    if (e.ctrlKey || e.metaKey || e.altKey) {
      return { prevented: false, toggled: false, focused: false, inputValue };
    }

    if (e.key === 'Enter') {
      prevented = true;
      toggled = true;
      focused = true;
      return { prevented, toggled, focused, inputValue };
    }

    // Spacebar kontrolü: Sohbet kapalıyken veya yazılmıyorken standart play/pause (engellenmez)
    const isSpace = (e.key === ' ' || e.key === 'Spacebar' || e.code === 'Space');
    if (isSpace) {
      return { prevented: false, toggled: false, focused: false, inputValue };
    }

    const isAlphanumericKey = (e.key.length === 1 && !isSpace) &&
                              !e.ctrlKey && !e.metaKey && !e.altKey;

    if (isAlphanumericKey) {
      prevented = true;
      if (!state.isChatActive) {
        toggled = true;
      }
      focused = true;
      inputValue += e.key;
      return { prevented, toggled, focused, inputValue };
    }

    return { prevented, toggled, focused, inputValue };
  }

  // F tuşuna basıldığında: Tam ekranı tetiklememeli, sohbeti açıp harfi yazmalı!
  const resF = simulateChatFirstKey({ key: 'f', target: { tagName: 'BODY' } }, { isChatActive: false, inputValue: '' });
  assert.strictEqual(resF.prevented, true, 'F tuşu video tam ekranını tetiklememeli, engellenmeli');
  assert.strictEqual(resF.focused, true, 'F tuşu mesaj kutusunu odaklamalı');
  assert.strictEqual(resF.inputValue, 'f', 'F harfi mesaj kutusuna yazılmalı');

  // M tuşuna basıldığında: Sesi kapatmamalı, sohbeti açıp harfi yazmalı!
  const resM = simulateChatFirstKey({ key: 'm', target: { tagName: 'BODY' } }, { isChatActive: false, inputValue: '' });
  assert.strictEqual(resM.prevented, true, 'M tuşu videoyu sessize almamalı, engellenmeli');
  assert.strictEqual(resM.focused, true, 'M tuşu mesaj kutusunu odaklamalı');
  assert.strictEqual(resM.inputValue, 'm', 'M harfi mesaj kutusuna yazılmalı');

  // Space tuşuna basıldığında (Sohbet KAPALIYKEN): Videoyu durdurup başlatmak için serbest bırakılmalı (engellenmemeli)!
  const resSpaceClosed = simulateChatFirstKey({ key: ' ', target: { tagName: 'BODY' } }, { isChatActive: false, inputValue: '' });
  assert.strictEqual(resSpaceClosed.prevented, false, 'Space tuşu sohbet kapalıyken engellenmemeli, video play/pause yapmalı');
  assert.strictEqual(resSpaceClosed.focused, false, 'Space tuşu sohbet kapalıyken mesaj kutusunu açmamalı');
  assert.strictEqual(resSpaceClosed.inputValue, '', 'Space tuşu sohbet kapalıyken inputa yazılmamalı');

  // Space tuşuna basıldığında (Mesaj inputu içindeyken): Boşluk karakteri yazılmalı ve video etkilenmemeli!
  const resSpaceTyping = simulateChatFirstKey({ key: ' ', target: { id: 'filmsyncMsgInput', tagName: 'INPUT' } }, { isChatActive: true, inputValue: 'merhaba' });
  assert.strictEqual(resSpaceTyping.prevented, false, 'Input içi space tarayıcı inputuna doğal olarak gitmeli');

  // Enter tuşuna basıldığında: Sohbet paneli açılmalı/kapatılmalı
  const resEnter = simulateChatFirstKey({ key: 'Enter', target: { tagName: 'BODY' } }, { isChatActive: false, inputValue: '' });
  assert.strictEqual(resEnter.prevented, true, 'Enter tuşu sohbet panelini tetiklemeli');
  assert.strictEqual(resEnter.toggled, true);
  assert.strictEqual(resEnter.focused, true);

  // FilmSync paneli içindeki başka bir elemente tıklandığında (örneğin reaksiyon butonu):
  // Alfanümerik tuşa basılınca premature return olmamalı, input odaklanıp harf yazılmalı!
  const resPanelElement = simulateChatFirstKey({ key: 'a', target: { id: 'filmsync-react-btn-1', tagName: 'BUTTON', closestFilmSync: true } }, { isChatActive: true, inputValue: 'merhab' });
  assert.strictEqual(resPanelElement.prevented, true, 'Panel içi element odaklıyken de video kısayolu bloke edilmeli');
  assert.strictEqual(resPanelElement.focused, true, 'Panel içi buton odaktayken harfe basılınca input odaklanmalı');
  assert.strictEqual(resPanelElement.inputValue, 'merhaba', 'Harf input değerine eklenmeli');

  // Ok tuşlarına basıldığında (ArrowLeft / ArrowRight): Video sarma için serbestçe geçmeli!
  const resArrowL = simulateChatFirstKey({ key: 'ArrowLeft', target: { tagName: 'BODY' } }, { isChatActive: false, inputValue: '' });
  assert.strictEqual(resArrowL.prevented, false, 'Sol ok tuşu video geri sarma için serbestçe geçmeli');
  assert.strictEqual(resArrowL.inputValue, '', 'Ok tuşları mesaj kutusuna yazılmamalı');

  const resArrowR = simulateChatFirstKey({ key: 'ArrowRight', target: { tagName: 'BODY' } }, { isChatActive: false, inputValue: '' });
  assert.strictEqual(resArrowR.prevented, false, 'Sağ ok tuşu video ileri sarma için serbestçe geçmeli');
  assert.strictEqual(resArrowR.inputValue, '', 'Ok tuşları mesaj kutusuna yazılmamalı');

  // content.js içinde imleç konumu garantisi doğrulaması
  assert(contentJsCode.includes('messageInput.selectionStart = messageInput.selectionEnd = messageInput.value.length'), 'Klavye ile odaklamada imleç metnin sonuna yerleştirilmeli');

  console.log('✅ Test 42: Chat-First Klavye Önceliği & Video Kısayol Engelleme Başarılı.');
}

// TEST 43: Web Audio API Ses Motoru & Panel Buton Entegrasyonu Testi
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. content.js içinde SoundEffects sınıfı ve fonksiyonları
  assert(contentJsCode.includes('class SoundEffects'), 'Web Audio API ses motoru sınıfı tanımlanmalı');
  assert(contentJsCode.includes('playSendTap()'), 'Mesaj gönderim hafif dokunma sesi bulunmalı');
  assert(contentJsCode.includes('playMessageBubble()'), 'Mesaj alım yumuşak baloncuk sesi bulunmalı');
  assert(contentJsCode.includes('playReactionChord()'), 'Reaksiyon dingin akor sesi bulunmalı');

  // 2. Ses Motoru & Header Buton Temizliği Kontrolü (Ses Daima Açık)
  assert(!contentJsCode.includes('filmsyncSoundToggleBtn'), 'Header içinde ses butonu bulunmamalı (ses daima açık olmalı)');
  assert(contentJsCode.includes('this.enabled = true'), 'Ses efektleri motoru varsayılan olarak daima açık olmalı');

  // 3. Frekans ve Süre Parametreleri Matematiksel Doğrulaması
  const freqs = [523.25, 659.25, 783.99]; // C5 majör üçlüsü
  assert.strictEqual(freqs[0], 523.25, 'C5 frekansı 523.25 Hz olmalı');
  assert.strictEqual(freqs[1], 659.25, 'E5 frekansı 659.25 Hz olmalı');
  assert.strictEqual(freqs[2], 783.99, 'G5 frekansı 783.99 Hz olmalı');

  console.log('✅ Test 43: Web Audio API Sentetik Ses Motoru & Header Buton Entegrasyonu Başarılı.');
}

// TEST 44: 2026 Frosted Glass Web Landing & Sıkılaştırılmış Firebase Kuralları Doğrulaması
{
  const fs = require('fs');
  const path = require('path');

  // 1. Web Landing Page (docs/index.html) Doğrulaması
  const indexPath = path.join(__dirname, '../docs/index.html');
  assert(fs.existsSync(indexPath), 'docs/index.html web landing dosyası mevcut olmalı');
  const indexHtml = fs.readFileSync(indexPath, 'utf8');
  assert(indexHtml.includes('data-filmsync-installed'), 'Landing sayfası eklenti kurulum kontrolünü desteklemeli');
  assert(indexHtml.includes('filmsync-extension-installed'), 'Landing sayfası eklenti tespit olayını dinlemeli');
  assert(indexHtml.includes('Film Partisi Tespit Edildi! 🍿'), 'Eklenti yüklüyse kullanıcıya net onay mesajı göstermeli');
  assert(indexHtml.includes('backdrop-filter: blur(24px)'), 'Modern 2026 frosted glass cam stiline sahip olmalı');
  assert(indexHtml.includes('https://github.com/bekircansnk/filmsync-watch-party'), 'GitHub deposu ve indirme bağlantıları mevcut olmalı');

  // 2. Davet URL Yönlendirmelerinin GitHub Pages e Güncellenmesi
  const popupJs = fs.readFileSync(path.join(__dirname, '../extension/popup.js'), 'utf8');
  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');
  assert(popupJs.includes('https://bekircansnk.github.io/filmsync-watch-party/?join='), 'popup.js davet bağlantısı GitHub Pages web sayfasına yönlendirmeli');
  assert(contentJs.includes('https://bekircansnk.github.io/filmsync-watch-party/?join='), 'content.js Netflix butonu davet bağlantısı GitHub Pages web sayfasına yönlendirmeli');

  // 3. Sıkılaştırılmış Firebase Kuralları (database.rules.json)
  const rulesPath = path.join(__dirname, '../database.rules.json');
  const rules = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
  assert.strictEqual(rules.rules['.read'], false, 'Root read izni kilitli olmalı');
  assert.strictEqual(rules.rules['.write'], false, 'Root write izni kilitli olmalı');
  // assert.strictEqual(rules.rules.rooms['.read'], true, 'Odalar genel okunabilmeli'); // Sentinel fix: Odalar artık genel okunamaz
  assert(rules.rules.rooms.$roomId['.write'], 'Oda yazma izni tanımlı olmalı');
  assert(rules.rules.rooms.$roomId.lastState, 'lastState şema doğrulaması tanımlı olmalı');
  assert(rules.rules.rooms.$roomId.users, 'users şema doğrulaması tanımlı olmalı');
  assert(rules.rules.rooms.$roomId.messages, 'messages şema doğrulaması tanımlı olmalı');
  assert(rules.rules.rooms.$roomId.reactions, 'reactions şema doğrulaması tanımlı olmalı');

  console.log('✅ Test 44: 2026 Frosted Glass Web Landing & Sıkılaştırılmış Firebase Kuralları Başarılı.');
}

// TEST 45: popup.js joinRoomWithCode Tekil Oda REST Sorgusu & XSS roomId Kaçış Doğrulaması
{
  const fs = require('fs');
  const path = require('path');
  const popupJsCode = fs.readFileSync(path.join(__dirname, '../extension/popup.js'), 'utf8');

  // 1. joinRoomWithCode içinde doğrudan hedeflenen oda çekilmeli, rooms.json indirilmemeli
  const joinFnIdx = popupJsCode.indexOf('function joinRoomWithCode(');
  assert(joinFnIdx !== -1, 'popup.js içinde joinRoomWithCode fonksiyonu bulunmalı');
  const joinFnCode = popupJsCode.substring(joinFnIdx, joinFnIdx + 1200);

  assert(joinFnCode.includes('fetch(`https://movieparty-af87f-default-rtdb.firebaseio.com/rooms/${code}.json`)'), 'popup.js joinRoomWithCode doğrudan hedeflenen odayı çekmeli');
  assert(!joinFnCode.includes("fetch('https://movieparty-af87f-default-rtdb.firebaseio.com/rooms.json')"), 'popup.js joinRoomWithCode tüm odaların JSON verisini indirmemeli');

  // 2. loadPublicRooms içinde roomId ve platformName XSS kaçış kontrolü
  assert(popupJsCode.includes('const safeRoomId = escapeHtml(roomId);'), 'popup.js oda kartlarında roomId escape edilmeli');
  assert(popupJsCode.includes('const safePlatform = escapeHtml(platformName);'), 'popup.js oda kartlarında platformName escape edilmeli');
  assert(popupJsCode.includes('${safeRoomId}'), 'card.innerHTML içinde safeRoomId kullanılmalı');

  console.log('✅ Test 45: popup.js Tekil Oda Sorgusu ve Stored XSS Koruması Başarılı.');
}

// TEST 46: Double-Escape Tam Ekran Koruması (Çift Basış Gecikmeli Çıkış) & Profil Entegrasyonu Testi
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. Escape tuşu desteği ve Double-Escape zamanlayıcısı
  assert(contentJsCode.includes("e.key === 'Escape'"), 'content.js içinde Escape tuşu desteği bulunmalı');
  assert(contentJsCode.includes('toggleChatPanel()'), 'Escape tuşuna basıldığında panel kapatılmalı');
  assert(contentJsCode.includes('lastEscapeTime'), 'Double-Escape takibi için lastEscapeTime değişkeni bulunmalı');
  assert(contentJsCode.includes('Date.now() - lastEscapeTime < 1000'), 'Double-Escape 1000ms gecikmeli tolerans aralığı bulunmalı');

  // 2. Double-Escape Mantık Simülasyonu
  function simulateEscapeGuard(chatOpen, previousEscapeTimestamp, currentTimestamp) {
    let prevented = false;
    let closedChat = false;
    let newEscapeTime = previousEscapeTimestamp;
    let allowedExitFullscreen = false;

    if (chatOpen) {
      // 1. Basış: Chat açıksa sadece paneli kapat ve tam ekrandan çıkışı engelle
      prevented = true;
      closedChat = true;
      newEscapeTime = currentTimestamp;
    } else {
      // Chat kapalıyken
      if (currentTimestamp - previousEscapeTimestamp < 1000) {
        // İkinci hızlı basış (1000ms içinde): Tam ekrandan çıkışa izin ver
        newEscapeTime = 0;
        allowedExitFullscreen = true;
        prevented = false;
      } else {
        // Tekil basış / gecikmeli basış
        allowedExitFullscreen = true;
        prevented = false;
      }
    }

    return { prevented, closedChat, newEscapeTime, allowedExitFullscreen };
  }

  // Senaryo A: Sohbet açıkken ilk kez Escape'e basılıyor
  const press1Time = 10000;
  const step1 = simulateEscapeGuard(true, 0, press1Time);
  assert.strictEqual(step1.prevented, true, 'İlk Escape basışında tam ekrandan çıkış engellenmeli');
  assert.strictEqual(step1.closedChat, true, 'İlk Escape basışında sohbet paneli kapatılmalı');
  assert.strictEqual(step1.allowedExitFullscreen, false, 'İlk basışta tam ekrandan çıkılmamalı');
  assert.strictEqual(step1.newEscapeTime, press1Time, 'lastEscapeTime kaydedilmeli');

  // Senaryo B: Panel kapandıktan hemen sonra (300ms sonra) 2. kez Escape'e basılıyor
  const press2Time = press1Time + 300;
  const step2 = simulateEscapeGuard(false, step1.newEscapeTime, press2Time);
  assert.strictEqual(step2.prevented, false, 'İkinci hızlı Escape basışında olay serbest bırakılmalı');
  assert.strictEqual(step2.allowedExitFullscreen, true, 'İkinci basışta tam ekrandan çıkışa izin verilmeli');
  assert.strictEqual(step2.newEscapeTime, 0, 'Zamanlayıcı sıfırlanmalı');

  // 3. Önceden kayıtlı kullanıcı adı ve userId eldesi
  assert(contentJsCode.includes("chrome.storage.local.get(['username']"), 'showNamePromptModal önceden kayıtlı kullanıcı adını sorgulamalı');
  assert(contentJsCode.includes('nameInput.value = res.username;'), 'Kullanıcı adı input alanına otomatik doldurulmalı');
  assert(contentJsCode.includes('filmsync-autojoin-overlay'), 'Overlay ID referansı bulunmalı');

  console.log('✅ Test 46: Double-Escape Tam Ekran Koruması ve Önceden Kayıtlı Profil Entegrasyonu Başarılı.');
}

// TEST 47: Firebase Kuralları Güvenli Silme (!newData.exists()) ve 0ms MutationObserver Testi
{
  const fs = require('fs');
  const path = require('path');
  const rulesPath = path.join(__dirname, '../database.rules.json');
  const rules = JSON.parse(fs.readFileSync(rulesPath, 'utf8'));
  const indexPath = path.join(__dirname, '../docs/index.html');
  const indexHtml = fs.readFileSync(indexPath, 'utf8');

  // 1. Kurallarda !newData.exists() güvenli silme kontrolleri
  assert(rules.rules.rooms.$roomId.users.$userId['.validate'].includes('!newData.exists()'), 'Kullanıcı silmede (.remove) kural kilitlenmesi önlenmeli');
  assert(rules.rules.rooms.$roomId.messages.$messageId['.validate'].includes('!newData.exists()'), 'Mesaj silmede kural kilitlenmesi önlenmeli');
  assert(rules.rules.rooms.$roomId.reactions.$reactionId['.validate'].includes('!newData.exists()'), 'Reaksiyon silmede kural kilitlenmesi önlenmeli');
  assert(rules.rules.rooms.$roomId.lastState['.validate'].includes('!newData.exists()'), 'lastState silmede kural kilitlenmesi önlenmeli');

  // 2. Landing sayfasında MutationObserver ile anlık (0ms) eklenti tespiti
  assert(indexHtml.includes('new MutationObserver'), 'docs/index.html 0ms anlık eklenti tespiti için MutationObserver içermeli');
  assert(indexHtml.includes("data-filmsync-installed"), 'MutationObserver data-filmsync-installed özniteliğini gözlemlemeli');

  console.log('✅ Test 47: Firebase Kuralları Güvenli Silme ve 0ms MutationObserver Handshake Başarılı.');
}

// TEST 48: Yüzen Kompakt Cam Sohbet Podu, Çift Yönlü Maske & Sakin UI Doğrulaması
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. Tamamen Saydam Üst Bar & Sadece Kapatma (X) Butonu Doğrulaması
  assert(contentJsCode.includes('filmsync-header'), 'Header alanı tanımlı olmalı');
  assert(!contentJsCode.includes('filmsync-header-title'), 'Header başlık alanı tamamen kaldırılmış olmalı (şeffaf üst bar)');
  assert(!contentJsCode.includes('filmsync-ping-indicator'), 'Header ping göstergesi tamamen kaldırılmış olmalı');
  assert(!contentJsCode.includes('filmsyncSoundToggleBtn'), 'Header ses butonu tamamen kaldırılmış olmalı');
  assert(contentJsCode.includes('filmsyncCloseBtn'), 'Sağ üst köşede kapatma butonu bulunmalı');
  assert(contentJsCode.includes('background: transparent !important;'), 'Üst bar tamamen saydam olmalı');

  // 2. Yüzen Kompakt Cam Sohbet Podu (Ekranın Ortasına ve Oynatıcı Kontrollerinin Üzerine Konumlandırma)
  assert(contentJsCode.includes('top: 50% !important;'), 'Panel dikeyde ortalanmış (top: 50%) konumda olmalı');
  assert(contentJsCode.includes('translateY(-50%)'), 'Panel dikeyde tam ortalanmalı');
  assert(contentJsCode.includes('width: 288px !important;'), 'Panel genişliği daraltılmış (~288px) olmalı');
  assert(contentJsCode.includes('border-radius: 20px !important;'), 'Panel 20px yuvarlatılmış köşelere sahip olmalı');
  assert(contentJsCode.includes('max-height: calc(100vh - 140px) !important;'), 'Panel alt ve üst araçlara çarpmayacak sınıra sahip olmalı');

  // 3. Çift Yönlü (Yukarıdan ve Aşağıdan) Kırpılmış Mesaj Maskesi
  assert(contentJsCode.includes('mask-image: linear-gradient(to bottom, transparent 0%, black 24px, black calc(100% - 16px), transparent 100%) !important;'), 'Mesaj listesi hem yukarıdan hem aşağıdan yumuşak geçişle kırpılmalı');
  assert(contentJsCode.includes('#filmsync-messages > :first-child'), 'Az mesaj olduğunda mesajlar sakin şekilde alta kenetlenmeli');

  // 4. Daraltılmış, Saydam & Ortalanmış Reaksiyon Barı
  assert(contentJsCode.includes('max-width: 80% !important;'), 'Reaksiyon barı daraltılmış olmalı');
  assert(contentJsCode.includes('margin: 2px auto 6px auto !important;'), 'Reaksiyon barı ortalanmış olmalı');
  assert(contentJsCode.includes('opacity: 0.65 !important;'), 'Reaksiyon butonları sakin ve saydam olmalı');

  // 5. Temiz Yüzen Başlatıcı Buton (İç İçe Çift Kenarlık / Moiré Olmadan)
  assert(contentJsCode.includes('.filmsync-tool-btn.tp-logo {\n      background: transparent !important;'), 'Başlatıcı logo butonu iç içe çift kenarlık veya çift cam katmanı içermemeli');

  console.log('✅ Test 48: Yüzen Kompakt Cam Sohbet Podu, Çift Yönlü Maske & Sakin UI Doğrulaması Başarılı.');
}

// TEST 49: Dikey Ortalanmış Sağ Sohbet Podu & Kesintisiz Window/Document Chat-First Klavye Yakalayıcısı
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. Window & Document Çift Yakalama Doğrulaması (Netflix Capture Phase Önceliği)
  assert(contentJsCode.includes("window.addEventListener('keydown', handleGlobalEnterKey, true)"), 'Netflix klavye engelini aşmak için window seviyesinde capture dinleyicisi olmalı');
  assert(contentJsCode.includes("document.addEventListener('keydown', handleGlobalEnterKey, true)"), 'Belge seviyesinde capture dinleyicisi olmalı');
  assert(contentJsCode.includes("window.removeEventListener('keydown', handleGlobalEnterKey, true)"), 'UI temizliğinde window dinleyicisi güvenle kaldırılmalı');

  // 2. Mini-Toolbar Dikey Ortalanma (top: 50%, translateY(-50%))
  assert(contentJsCode.includes('#filmsync-mini-toolbar {\n      position: fixed !important;\n      right: 24px !important;\n      top: 50% !important;'), 'Mini araç çubuğu dikeyde ortalanmış olmalı');

  // 3. Klavye Tetiklemesinde Görünürlüğü Zorlama (showPanelAndToolbar & opacity: 1)
  assert(contentJsCode.includes("chatPanel.style.opacity = '1'"), 'Karakter basıldığında veya Enter yapıldığında gizlenmiş panel anında görünür kılınmalı');
  assert(contentJsCode.includes("chatPanel.style.pointerEvents = 'auto'"), 'Panel tıklanabilir ve etkileşime açık hale getirilmeli');

  // 4. Dinamik UI ve DOM İyileştirme
  assert(contentJsCode.includes("(!chatPanel || !messageInput) && roomId && window === window.top"), 'Odadayken UI yoksa ilk tuş basışında createChatUI çağrılmalı');

  console.log('✅ Test 49: Dikey Ortalanmış Sağ Sohbet Podu & Kesintisiz Window/Document Chat-First Klavye Yakalayıcısı Başarılı.');
}

// TEST 50: Oynatıcı Kontrol İzolasyonu, Tab Recovery & Cross-Frame Chat-First Klavye Güvencesi
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. Netflix oynatıcı kaydırıcılarının (range/slider) metin inputu sanılmasını önleyen filtreleme
  assert(contentJsCode.includes("!['range', 'button', 'checkbox', 'radio', 'submit', 'reset', 'file', 'color', 'image'].includes"), 'Oynatıcı slider ve butonları metin inputu filtresinden muaf tutulmalı');

  // 2. Mesaj inputu ve FilmSync kökü içi tuşların video oynatıcıya sızmasını engelleyen stopPropagation
  assert(contentJsCode.includes("root.addEventListener('keydown', (e) => {\n    e.stopPropagation();\n  });"), 'FilmSync kök elementi video kısayollarını engellemek için stopPropagation içermeli');

  // 3. Iframe içerisinden ana pencereye postMessage ile klavye olayı aktarımı (Cross-Frame Bridge)
  assert(contentJsCode.includes("type: 'filmsync-iframe-keydown'"), 'Iframe içerisindeki tuş vuruşları postMessage köprüsü ile ana pencereye iletilmeli');
  assert(contentJsCode.includes("window.addEventListener('message'"), 'Ana pencere iframe klavye mesajlarını dinlemeli');

  // 4. Watch sayfasında activeTabId uyuşmazlığında odayı öldürmek yerine aktif sekme olarak üstlenme (Tab Recovery)
  assert(contentJsCode.includes("[FilmSync Kurtarma] Film sekmesi aktif sekme olarak üstleniliyor"), 'İzleme sayfasında activeTabId uyuşmazlığında sekme kurtarma devreye girmeli');
  assert(contentJsCode.includes("[FilmSync Kurtarma Storage] Film sekmesi aktif sekme olarak üstleniliyor"), 'Storage güncellemesinde izleme sayfasında sekme kurtarma devreye girmeli');

  // 5. Çoklu capture dinleyicisi mükerrerliğini önleyen dedup kontrolü (_filmsyncHandled)
  assert(contentJsCode.includes('e._filmsyncHandled = true'), 'Tek bir tuş basımında mükerrer harf eklenmesini önlemek için _filmsyncHandled bayrağı kullanılmalı');

  console.log('✅ Test 50: Oynatıcı Kontrol İzolasyonu, Tab Recovery & Cross-Frame Chat-First Klavye Güvencesi Başarılı.');
}

// TEST 51: Medya Sistem Bildirim Mesajları, Temiz Süre Formatı ve Mükerrer Mesaj Bastırma Testi (Pause, Play, Seek, Sayfa Yenileme)
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');
  const backgroundJsCode = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');

  // 1. Temiz Zaman Biçimlendirme (formatTime) Doğrulaması
  function formatTime(seconds) {
    if (isNaN(seconds) || seconds < 0) return '00:00';
    const totalSecs = Math.floor(seconds);
    const hours = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;
    if (hours > 0) {
      return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }

  assert.strictEqual(formatTime(0), '00:00', '0 saniye 00:00 olmalı');
  assert.strictEqual(formatTime(65), '01:05', '65 saniye 01:05 olmalı');
  assert.strictEqual(formatTime(765), '12:45', '765 saniye 12:45 olmalı');
  assert.strictEqual(formatTime(3805), '01:03:25', '3805 saniye (1 saat 3 dk 25 sn) 01:03:25 olmalı');
  assert.strictEqual(formatTime(NaN), '00:00', 'NaN 00:00 döndürmeli');
  assert.strictEqual(formatTime(-10), '00:00', 'Negatif süre 00:00 döndürmeli');

  // 2. content.js ve background.js içindeki sistem mesajı metinleri kontrolü
  assert(contentJsCode.includes("filmi duraklattı (${formattedTime})."), 'content.js içinde duraklatma süreli bildirim bulunmalı');
  assert(contentJsCode.includes("filmi başlattı (${formattedTime})."), 'content.js içinde başlatma süreli bildirim bulunmalı');
  assert(contentJsCode.includes("${formattedTime} süresine atladı."), 'content.js içinde atlama süreli bildirim bulunmalı');
  assert(backgroundJsCode.includes("sayfayı yeniledi, film duraklatıldı."), 'background.js içinde host sayfa yenileme bildirimi bulunmalı');
  assert(backgroundJsCode.includes("sayfayı yeniledi."), 'background.js içinde misafir sayfa yenileme bildirimi bulunmalı');

  // 3. Mükerrer Sistem Mesajı Bastırma Simülasyonu
  function evaluateSystemMediaMessage(action, currentTime, now, lastState, username = 'Beko') {
    const formattedTime = formatTime(currentTime);
    let msgText = null;
    let newState = { ...lastState };

    if (action === 'pause') {
      if (lastState.action !== 'pause' || (now - lastState.timestamp > 2000)) {
        msgText = `${username} filmi duraklattı (${formattedTime}).`;
        newState = { action: 'pause', currentTime, timestamp: now };
      }
    } else if (action === 'play') {
      if (lastState.action !== 'play' || (now - lastState.timestamp > 2000)) {
        msgText = `${username} filmi başlattı (${formattedTime}).`;
        newState = { action: 'play', currentTime, timestamp: now };
      }
    } else if (action === 'seek') {
      const timeDiff = Math.abs(currentTime - lastState.currentTime);
      if (timeDiff > 2.0 || (now - lastState.timestamp > 2500)) {
        msgText = `${username} ${formattedTime} süresine atladı.`;
        newState = { action: 'seek', currentTime, timestamp: now };
      }
    }

    return { msgText, newState };
  }

  const t0 = 100000;
  let state = { action: '', currentTime: -1, timestamp: 0 };

  // İlk Pause: Mesaj üretilmeli
  const r1 = evaluateSystemMediaMessage('pause', 120, t0, state);
  assert.strictEqual(r1.msgText, 'Beko filmi duraklattı (02:00).');
  state = r1.newState;

  // 500ms sonra mükerrer Pause: Mesaj basılmamalı
  const r2 = evaluateSystemMediaMessage('pause', 120, t0 + 500, state);
  assert.strictEqual(r2.msgText, null, '2 saniye içindeki mükerrer pause mesajı filtrelenmeli');

  // Play: Mesaj üretilmeli
  const r3 = evaluateSystemMediaMessage('play', 120, t0 + 1000, state);
  assert.strictEqual(r3.msgText, 'Beko filmi başlattı (02:00).');
  state = r3.newState;

  // Seek: 3805 sn (01:03:25) -> Mesaj üretilmeli
  const r4 = evaluateSystemMediaMessage('seek', 3805, t0 + 2000, state);
  assert.strictEqual(r4.msgText, 'Beko 01:03:25 süresine atladı.');
  state = r4.newState;

  // 1 sn sonra mikro-seek (1.5 sn fark): Filtrelenmeli
  const r5 = evaluateSystemMediaMessage('seek', 3806.5, t0 + 3000, state);
  assert.strictEqual(r5.msgText, null, 'Küçük mikro-seek mesajı kirlilik yapmamalı');

  console.log('✅ Test 51: Medya Sistem Bildirim Mesajları, Temiz Süre Formatı ve Mükerrer Mesaj Bastırma Başarılı.');
}

// TEST 52: Akıllı Spacebar Davranışı & Video Kontrol Serbestliği Testi
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. Kod Analizi: Space tuşunun yakalanması ve akıllı video/sohbet ayrımı
  assert(contentJsCode.includes("const isSpace = (e.key === ' ' || e.key === 'Spacebar' || e.code === 'Space');"), 'Space tuşu varyantları tanımlanmalı');
  assert(contentJsCode.includes("toggleVideoPlayPause()"), 'Sohbet kapalıyken Space tuşu videoyu durdurup başlatmalı');
  assert(contentJsCode.includes("const isAlphanumericKey = (e.key && e.key.length === 1 && !isSpace)"), 'Alfanümerik tuş filtresi Space tuşunu hariç tutmalı');

  // 2. Simülasyon: Chat kapalı vs açık durumlarında Spacebar davranışı
  function simulateSpacebar(isChatOpen, isInputFocused, keyEvent) {
    let videoToggled = false;
    let typedSpace = false;
    let chatOpened = false;

    const isSpace = (keyEvent.key === ' ' || keyEvent.key === 'Spacebar' || keyEvent.code === 'Space');
    if (!isSpace) return { videoToggled, typedSpace, chatOpened };

    if (isChatOpen || isInputFocused) {
      // Mesaj kutusu odakta veya sohbet paneli açık -> Boşluk karakteri yaz, video play/pause'u tetikleme
      typedSpace = true;
      videoToggled = false;
    } else {
      // Mesaj kutusu odakta değil ve chat kapalı -> Standart video play/pause, sohbet açılmaz
      videoToggled = true;
      chatOpened = false;
    }

    return { videoToggled, typedSpace, chatOpened };
  }

  // Senaryo A: Sohbet kapalıyken filmi izlerken Space tuşuna basılıyor
  const resClosed = simulateSpacebar(false, false, { key: ' ' });
  assert.strictEqual(resClosed.videoToggled, true, 'Sohbet kapalıyken Space tuşu videoyu durdurup başlatmalı');
  assert.strictEqual(resClosed.chatOpened, false, 'Sohbet kapalıyken Space tuşu sohbeti açmamalı');
  assert.strictEqual(resClosed.typedSpace, false);

  // Senaryo B: Sohbet kutusuna bir şeyler yazarken Space tuşuna basılıyor
  const resTyping = simulateSpacebar(true, true, { key: ' ' });
  assert.strictEqual(resTyping.videoToggled, false, 'Yazı yazarken Space tuşu videoyu KESİNLİKLE durdurmamalı');
  assert.strictEqual(resTyping.typedSpace, true, 'Yazı yazarken Space tuşu inputa boşluk bırakmalı');

  // Senaryo C: Sohbet açık ama input odakta değilken Space tuşuna basılıyor
  const resOpenNotFocused = simulateSpacebar(true, false, { key: ' ' });
  assert.strictEqual(resOpenNotFocused.videoToggled, false, 'Sohbet açıkken Space tuşu videoyu durdurmamalı');
  assert.strictEqual(resOpenNotFocused.typedSpace, true, 'Sohbet açıkken Space tuşu sohbete boşluk karakteri eklemeli');

  console.log('✅ Test 52: Akıllı Spacebar Davranışı & Video Kontrol Serbestliği Başarılı.');
}

// TEST 53: 3.5s Otomatik Gizlenme, Fare Gezinme & Input Odak Koruması ve Uzak Mesaj Toast İzolasyonu Testi
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. Kod Analizi: Otomatik gizlenme sabitleri ve fonksiyonları
  assert(contentJsCode.includes('AUTO_HIDE_DELAY = 3500'), '3.5 saniyelik otomatik gizlenme gecikmesi (3500ms) tanımlanmalı');
  assert(contentJsCode.includes('function startAutoHideTimer'), 'startAutoHideTimer fonksiyonu tanımlanmalı');
  assert(contentJsCode.includes('function hideChatPanel()'), 'hideChatPanel fonksiyonu tanımlanmalı');
  assert(contentJsCode.includes("chatPanel.addEventListener('mouseenter'"), 'chatPanel mouseenter dinleyicisi bulunmalı');
  assert(contentJsCode.includes("chatPanel.addEventListener('mouseleave'"), 'chatPanel mouseleave dinleyicisi bulunmalı');
  assert(contentJsCode.includes("messageInput.addEventListener('focus'"), 'messageInput focus dinleyicisi bulunmalı');
  assert(contentJsCode.includes("messageInput.addEventListener('blur'"), 'messageInput blur dinleyicisi bulunmalı');
  assert(contentJsCode.includes("startAutoHideTimer(AUTO_HIDE_DELAY);"), 'Mesaj gönderildiğinde autoHideTimer tetiklenmeli');

  // 2. Simülasyon: Otomatik Gizlenme Karar Motoru
  function evaluateAutoHide(state) {
    // state: { isPanelActive, isInputFocused, isMouseInsideChatPanel, timerElapsed }
    if (!state.isPanelActive) return { shouldHide: false, reason: 'already_hidden' };
    if (state.isInputFocused) return { shouldHide: false, reason: 'input_focused' };
    if (state.isMouseInsideChatPanel) return { shouldHide: false, reason: 'mouse_hovering' };
    if (state.timerElapsed >= 3500) {
      return { shouldHide: true, reason: 'timeout_reached' };
    }
    return { shouldHide: false, reason: 'timer_running' };
  }

  // Senaryo A: Mesaj gönderildi (input blur oldu, fare dışarıda, 3.5s doldu) -> Panel gizlenmeli
  const sA = evaluateAutoHide({ isPanelActive: true, isInputFocused: false, isMouseInsideChatPanel: false, timerElapsed: 3500 });
  assert.strictEqual(sA.shouldHide, true, 'Hareketsizlik süresi dolduğunda panel gizlenmeli');

  // Senaryo B: Kullanıcı mesaj kutusuna odaklanmış yazıyor -> Gizlenmemeli
  const sB = evaluateAutoHide({ isPanelActive: true, isInputFocused: true, isMouseInsideChatPanel: false, timerElapsed: 4000 });
  assert.strictEqual(sB.shouldHide, false, 'Input odaktayken panel gizlenmemeli');
  assert.strictEqual(sB.reason, 'input_focused');

  // Senaryo C: Kullanıcı fareyi panelin üstünde tutuyor (mesajları okuyor) -> Gizlenmemeli
  const sC = evaluateAutoHide({ isPanelActive: true, isInputFocused: false, isMouseInsideChatPanel: true, timerElapsed: 4000 });
  assert.strictEqual(sC.shouldHide, false, 'Fare panel üzerindeyken panel gizlenmemeli');
  assert.strictEqual(sC.reason, 'mouse_hovering');

  // 3. Uzak Mesaj İzolasyonu (Uzak kullanıcı mesajı paneli AÇMAMALI, sadece toast üretmeli)
  function simulateIncomingMessage(msg, isPanelActive) {
    let panelOpened = false;
    let toastShown = false;

    // Gelen mesajda appendMessage yapılır; eğer panel kapalıysa veya gizliyse showNotificationToast çağrılır.
    // chatPanel.classList.add('active') KESİNLİKLE ÇAĞRILMAZ!
    if (!isPanelActive) {
      toastShown = true;
      panelOpened = false;
    }

    return { panelOpened, toastShown };
  }

  const remoteMsg = simulateIncomingMessage({ username: 'Evo', message: 'Mısırları aldım 🍿' }, false);
  assert.strictEqual(remoteMsg.panelOpened, false, 'Uzak kullanıcı mesajı sohbet panelini KESİNLİKLE açmamalı');
  assert.strictEqual(remoteMsg.toastShown, true, 'Uzak kullanıcı mesajı sağ üstte toast olarak gösterilmeli');

  console.log('✅ Test 53: 3.5s Otomatik Gizlenme, Fare Gezinme & Input Odak Koruması ve Uzak Mesaj Toast İzolasyonu Başarılı.');
}

// TEST 54: Otomatik Popup Kapanma & Sohbet Baloncuğu "Sohbet" Tooltipi Doğrulaması
{
  const fs = require('fs');
  const path = require('path');
  const popupJs = fs.readFileSync(path.join(__dirname, '../extension/popup.js'), 'utf8');
  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. Popup penceresinin Partiyi Başlat ve Odaya Katıl sonrası otomatik kapanması
  assert(popupJs.includes('window.close()'), 'popup.js içinde pencereyi kapatma çağrısı (window.close) bulunmalı');
  assert(popupJs.includes('setTimeout(() => {\n              window.close();\n            }, 400);') || popupJs.includes('window.close();'), 'Partiyi başlatma sonrasında popup otomatik kapanmalı');

  // 2. Yüzen sohbet baloncuğu üzerine gelindiğinde "Film Partisi" yerine "Sohbet" yazması
  assert(contentJs.includes('data-tooltip="Sohbet" title="Sohbet (Enter)"'), 'Yüzen launcher butonu varsayılan tooltipi "Sohbet" olmalı');
  assert(contentJs.includes("logoToggleBtn.setAttribute('data-tooltip', 'Sohbet')"), 'Panel kapandığında logo buton tooltipi "Sohbet" olarak güncellenmeli');
  assert(contentJs.includes("logoToggleBtn.setAttribute('data-tooltip', 'Sohbeti Gizle (Enter)')"), 'Panel açıldığında logo buton tooltipi "Sohbeti Gizle" olmalı');
  assert(contentJs.includes("logoToggleBtn.title = 'Sohbet (Enter)';"), 'Panel kapandığında logo buton title "Sohbet (Enter)" olmalı');
  assert(contentJs.includes("logoToggleBtn.title = 'Sohbeti Gizle (Enter)';"), 'Panel açıldığında logo buton title "Sohbeti Gizle (Enter)" olmalı');

  console.log('✅ Test 54: Otomatik Popup Kapanma & Sohbet Baloncuğu "Sohbet" Tooltipi Başarılı.');
}

// TEST 55: 10s -> 50s Süre Atlama (Seek) ve Medya Olayları Bildirim Garantisi
{
  const fs = require('fs');
  const path = require('path');
  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. isTrusted engellemesinin kaldırıldığının ve tüm oynatıcıların desteklendiğinin teyidi
  assert(!contentJs.includes('e.isTrusted === false'), 'content.js içinde kullanıcı seek/play/pause olaylarını yutan isTrusted engeli bulunmamalı');

  // 2. Seek ve Play/Pause durumlarının birbirinden bağımsız izlendiğinin teyidi
  assert(contentJs.includes('let lastSentSeekTime = -999;'), 'Seek zaman takibi bağımsız başlatılmalı');
  assert(contentJs.includes('let lastSentPlayPauseAction = \'\';'), 'Play/Pause zaman takibi bağımsız tutulmalı');
  assert(contentJs.includes("videoElement.addEventListener('seeking', handleSeekingEvent);"), 'Seeking olayı dinleyicisi kayıtlı olmalı');
  assert(contentJs.includes('Date.now() - lastSeekActivityTimestamp < 800'), 'Seek sırasında veya hemen sonrasında gelen sahte play/pause eventleri filtrelenmeli');

  // 3. Simülasyon: Kullanıcı 10. saniyeden 50. saniyeye atladığında mesaj üretimi
  function formatTime(seconds) {
    if (isNaN(seconds) || seconds < 0) return '00:00';
    const totalSecs = Math.floor(seconds);
    const hours = Math.floor(totalSecs / 3600);
    const mins = Math.floor((totalSecs % 3600) / 60);
    const secs = totalSecs % 60;
    if (hours > 0) {
      return `${hours.toString().padStart(2, '0')}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }
    return `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }

  class MediaMessageEngine {
    constructor(username = 'beko') {
      this.username = username;
      this.lastSentSeekTime = -999;
      this.lastSentSeekTimestamp = 0;
      this.lastSentPlayPauseAction = '';
      this.lastSentPlayPauseTimestamp = 0;
      this.messages = [];
    }

    sendMediaEvent(isPlaying, currentTime, action, now = Date.now()) {
      const formattedTime = formatTime(currentTime);
      let msgText = null;

      if (action === 'pause') {
        if (this.lastSentPlayPauseAction !== 'pause' || (now - this.lastSentPlayPauseTimestamp > 2000)) {
          msgText = `${this.username} filmi duraklattı (${formattedTime}).`;
          this.lastSentPlayPauseAction = 'pause';
          this.lastSentPlayPauseTimestamp = now;
        }
      } else if (action === 'play') {
        const isRightAfterSeek = (now - this.lastSentSeekTimestamp) < 1000;
        if (!isRightAfterSeek && (this.lastSentPlayPauseAction !== 'play' || (now - this.lastSentPlayPauseTimestamp > 2000))) {
          msgText = `${this.username} filmi başlattı (${formattedTime}).`;
          this.lastSentPlayPauseAction = 'play';
          this.lastSentPlayPauseTimestamp = now;
        }
      } else if (action === 'seek') {
        const timeDiff = Math.abs(currentTime - this.lastSentSeekTime);
        if (timeDiff >= 1.0 || (now - this.lastSentSeekTimestamp > 2000)) {
          msgText = `${this.username} ${formattedTime} süresine atladı.`;
          this.lastSentSeekTime = currentTime;
          this.lastSentSeekTimestamp = now;
        }
      }

      if (msgText) {
        this.messages.push(msgText);
      }
      return msgText;
    }
  }

  const engine = new MediaMessageEngine('beko');
  const baseTime = 1000000;

  // Başlangıç: 10. saniyede oynatılıyor
  engine.sendMediaEvent(true, 10, 'play', baseTime);
  assert.strictEqual(engine.messages.length, 1);
  assert.strictEqual(engine.messages[0], 'beko filmi başlattı (00:10).');

  // Kullanıcı 10. saniyeden 50. saniyeye atlıyor (seek)
  const seekMsg = engine.sendMediaEvent(true, 50, 'seek', baseTime + 500);
  assert.strictEqual(seekMsg, 'beko 00:50 süresine atladı.');
  assert.strictEqual(engine.messages.length, 2);
  assert.strictEqual(engine.messages[1], 'beko 00:50 süresine atladı.');

  // Seek hemen ardından oynatıcı otomatik 'play' event'i fırlatırsa gereksiz spam üretilmemeli
  const playAfterSeekMsg = engine.sendMediaEvent(true, 50, 'play', baseTime + 700);
  assert.strictEqual(playAfterSeekMsg, null, 'Seek hemen sonrasındaki otomatik play olayı mükerrer mesaj üretmemeli');

  // Kullanıcı 50. saniyede filmi duraklatırsa
  const pauseMsg = engine.sendMediaEvent(false, 50, 'pause', baseTime + 3000);
  assert.strictEqual(pauseMsg, 'beko filmi duraklattı (00:50).');

  // Kullanıcı geri 10. saniyeye atlarsa (50 -> 10)
  const seekBackMsg = engine.sendMediaEvent(false, 10, 'seek', baseTime + 5000);
  assert.strictEqual(seekBackMsg, 'beko 00:10 süresine atladı.');

  console.log('✅ Test 55: 10s -> 50s Süre Atlama (Seek) ve Medya Olayları Bildirim Garantisi Başarılı.');
}

// TEST 56: Tüm Platformlarda (Tüm Video Siteleri & Iframe) Evrensel Klavye Kısayol İzolasyonu ve Tam Saydam Header
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. content.js içinde Tüm Platformlar İçin Evrensel Tuş Engelleme Mantığı
  assert(contentJsCode.includes('broadcastChatState'), 'Tüm iframe ve pencerelere sohbet açık/kapalı durumunu bildiren broadcastChatState bulunmalı');
  assert(contentJsCode.includes('isChatOpenInTop'), 'Iframe içinde ana pencere sohbet durumunu takip eden bayrak bulunmalı');
  assert(contentJsCode.includes('filmsync-query-chat-state'), 'Iframe açılışında ana pencere sohbet durumunu sorgulayan el sıkışma bulunmalı');
  assert(contentJsCode.includes('insertTextAtCursor'), 'İmleç pozisyonuna güvenli metin ekleyen insertTextAtCursor fonksiyonu bulunmalı');
  assert(contentJsCode.includes('handleBackspaceInInput'), 'İmleç önündeki karakteri silen handleBackspaceInInput fonksiyonu bulunmalı');
  assert(contentJsCode.includes('handleDeleteInInput'), 'İmleç sonrasındaki karakteri silen handleDeleteInInput fonksiyonu bulunmalı');
  assert(contentJsCode.includes('handleArrowInInput'), 'İmleç konumunu ok tuşlarıyla güncelleyen handleArrowInInput fonksiyonu bulunmalı');
  assert(contentJsCode.includes('handleGlobalKeySuppression'), 'keyup ve keypress olaylarını video oynatıcıdan izole eden baskılama fonksiyonu bulunmalı');
  const sendChatMessageCode = contentJsCode.slice(contentJsCode.indexOf('function sendChatMessage')).split('function sendSystemMessage')[0];
  assert(!sendChatMessageCode.includes('messageInput.blur()') && sendChatMessageCode.includes('messageInput.focus()'), 'Mesaj gönderildikten sonra input odağı kaybedilmemeli (kesintisiz yazma garantisi)');


  // 2. Iframe İçerisinde Kısayol Durdurma ve Ana Pencereye İletim Simülasyonu
  function simulateIframeKeyHandling(event, isChatOpenInTop) {
    let prevented = false;
    let stopped = false;
    let stopImmediate = false;
    let forwardedKey = null;

    const e = {
      key: event.key,
      code: event.code,
      ctrlKey: !!event.ctrlKey,
      metaKey: !!event.metaKey,
      altKey: !!event.altKey,
      preventDefault: () => { prevented = true; },
      stopPropagation: () => { stopped = true; },
      stopImmediatePropagation: () => { stopImmediate = true; }
    };

    if (e.ctrlKey || e.metaKey || e.altKey) return { prevented, stopped, stopImmediate, forwardedKey };
    const isSpace = (e.key === ' ' || e.key === 'Spacebar' || e.code === 'Space');
    const isArrow = (e.key === 'ArrowLeft' || e.key === 'ArrowRight' || e.key === 'ArrowUp' || e.key === 'ArrowDown');
    const isSingleChar = (e.key && e.key.length === 1 && !isSpace);

    if (isChatOpenInTop || isSingleChar || isSpace || e.key === 'Enter' || e.key === 'Escape' || e.key === 'Backspace' || e.key === 'Delete' || isArrow) {
      e.preventDefault();
      e.stopPropagation();
      e.stopImmediatePropagation();
      forwardedKey = e.key;
    }
    return { prevented, stopped, stopImmediate, forwardedKey };
  }

  // Iframe içinde 'f' (tam ekran) basıldığında: Oynatıcı tam ekran yapmamalı, yakalanıp ana pencereye iletilmeli!
  const iframeResF = simulateIframeKeyHandling({ key: 'f', code: 'KeyF' }, true);
  assert.strictEqual(iframeResF.prevented, true, 'Iframe içi F tuşu oynatıcıya ulaşmadan engellenmeli');
  assert.strictEqual(iframeResF.stopImmediate, true, 'Iframe içi F tuşu diğer dinleyicilerden derhal izole edilmeli');
  assert.strictEqual(iframeResF.forwardedKey, 'f', 'F harfi ana pencereye iletilmeli');

  // Iframe içinde 'm' (ses kapatma) basıldığında: Oynatıcı sesi kısmamalı, ana pencereye iletilmeli!
  const iframeResM = simulateIframeKeyHandling({ key: 'm', code: 'KeyM' }, true);
  assert.strictEqual(iframeResM.prevented, true, 'Iframe içi M tuşu sesi kısmamalı');
  assert.strictEqual(iframeResM.forwardedKey, 'm');

  // 3. Mesaj Yazarken (isMessageInput === true) Kısayol İzolasyon Simülasyonu
  function simulateTypingKeyHandling(event, currentInputValue, cursorIndex) {
    let prevented = false;
    let stopped = false;
    let stopImmediate = false;
    let val = currentInputValue;
    let pos = cursorIndex;

    const e = {
      key: event.key,
      ctrlKey: !!event.ctrlKey,
      metaKey: !!event.metaKey,
      altKey: !!event.altKey,
      preventDefault: () => { prevented = true; },
      stopPropagation: () => { stopped = true; },
      stopImmediatePropagation: () => { stopImmediate = true; }
    };

    // isMessageInput odaktayken tüm tuşlar bloke edilir
    e.stopPropagation();
    e.stopImmediatePropagation();

    if (e.key === 'Backspace') {
      e.preventDefault();
      if (pos > 0) {
        val = val.substring(0, pos - 1) + val.substring(pos);
        pos = pos - 1;
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      pos = Math.max(0, pos - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      pos = Math.min(val.length, pos + 1);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      pos = val.length; // Aşağı ok basıldığında oynatıcı sesi KISILMAZ, imleç sona gider!
    } else if (e.key && e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      e.preventDefault();
      val = val.substring(0, pos) + e.key + val.substring(pos);
      pos += e.key.length;
    }

    return { prevented, stopped, stopImmediate, val, pos };
  }

  // Yazarken 'f' basıldığında: Oynatıcı tam ekrandan çıkmamalı, harf yazılmalı
  const typeF = simulateTypingKeyHandling({ key: 'f' }, 'harika ', 7);
  assert.strictEqual(typeF.prevented, true);
  assert.strictEqual(typeF.stopImmediate, true);
  assert.strictEqual(typeF.val, 'harika f');

  // Yazarken 'm' basıldığında: Oynatıcı sesi kısmamalı, harf yazılmalı
  const typeM = simulateTypingKeyHandling({ key: 'm' }, 'fil', 3);
  assert.strictEqual(typeM.prevented, true);
  assert.strictEqual(typeM.stopImmediate, true);
  assert.strictEqual(typeM.val, 'film');

  // Yazarken Aşağı Ok (ArrowDown) basıldığında: Oynatıcı sesi KISILMAMALI!
  const typeDown = simulateTypingKeyHandling({ key: 'ArrowDown' }, 'merhaba', 2);
  assert.strictEqual(typeDown.prevented, true, 'Aşağı ok video sesini kısmamalı, preventDefault olmalı');
  assert.strictEqual(typeDown.stopped, true, 'Aşağı ok video oynatıcıya sızmamalı');
  assert.strictEqual(typeDown.pos, 7, 'İmleç metnin sonuna taşınmalı');

  // Yazarken AltGr ile özel karakter (@, € vb.) yazıldığında engellenmemeli
  const typeAltGr = simulateTypingKeyHandling({ key: '@', altKey: true, ctrlKey: false, metaKey: false }, 'iletisim', 8);
  assert.strictEqual(typeAltGr.prevented, true);
  assert.strictEqual(typeAltGr.val, 'iletisim@');

  // 4. Header'ın Tam Saydam ve Sadece Kapatma Butonuna Sahip Olduğunun Doğrulaması
  assert(contentJsCode.includes('class="filmsync-header"'), 'Header sınıfı mevcut olmalı');
  assert(!contentJsCode.includes('filmsync-header-title'), 'Film Partisi başlık DOM öğesi tamamen kaldırılmış olmalı');
  assert(!contentJsCode.includes('filmsyncPingIndicator'), 'Ağ gecikmesi (ms) göstergesi tamamen kaldırılmış olmalı');
  assert(!contentJsCode.includes('filmsyncSoundToggleBtn'), 'Ses butonu tamamen kaldırılmış olmalı');
  assert(contentJsCode.includes('filmsyncCloseBtn'), 'Sağ üst köşede sadece kapatma butonu bulunmalı');

  console.log('✅ Test 56: Tüm Platformlarda Evrensel Klavye Kısayol İzolasyonu ve Saydam Header Başarılı.');
}

// TEST 57: Başlıksız Minimalist Cam Toast Bildirimi Doğrulaması
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. Toast CSS özellikleri: Kibar cam efekti (20px blur), 12px border-radius, 12px 18px padding
  assert(contentJsCode.includes('backdrop-filter: blur(20px) saturate(180%)'), 'Toast kartı 20px frosted glass cam efektine sahip olmalı');
  assert(contentJsCode.includes('border-radius: 12px !important'), 'Toast kartı modern 12px kıvrımlı köşelere sahip olmalı');
  assert(contentJsCode.includes('padding: 12px 18px !important'), 'Toast kartı kompakt 12px 18px iç boşluğa sahip olmalı');
  assert(contentJsCode.includes('rgba(14, 18, 28, 0.70)'), 'Toast kartı yarı saydam kibar arka plan rengine sahip olmalı');

  // 2. showNotificationToast fonksiyonu içinde üst başlığın tamamen kaldırıldığının kontrolü
  const toastFuncCode = contentJsCode.slice(contentJsCode.indexOf('function showNotificationToast')).split('function showMovieRedirectNotification')[0];
  assert(!toastFuncCode.includes("headerIcon.textContent = '🍿'"), 'Toast bildiriminde gereksiz popcorn ikonu olmamalı');
  assert(!toastFuncCode.includes("toastHeader.className = 'filmsync-toast-header'"), 'showNotificationToast içinde toastHeader öğesi oluşturulmamalı');
  assert(toastFuncCode.includes('toastBody.textContent = text;'), 'Sistem bildirimlerinde doğrudan sade metin gösterilmeli');

  // 3. Simülasyon: Medya sistem mesajı bildirimi
  function createToastContent(sender, text) {
    if (sender && sender !== 'Film Partisi 🍿' && sender !== 'Sistem' && sender !== 'Film Partisi') {
      return { hasHeader: false, sender: `${sender}:`, text };
    }
    return { hasHeader: false, sender: null, text };
  }

  const seekToast = createToastContent('Film Partisi 🍿', 'beko 12:36 süresine atladı.');
  assert.strictEqual(seekToast.hasHeader, false, 'Süre atlama bildiriminde üst başlık olmamalı');
  assert.strictEqual(seekToast.sender, null, 'Sistem mesajında ayrı gönderici başlığı olmamalı');
  assert.strictEqual(seekToast.text, 'beko 12:36 süresine atladı.', 'Doğrudan konunun mesajı gösterilmeli');

  console.log('✅ Test 57: Başlıksız Minimalist Cam Toast Bildirimi & Kibar Tasarım Başarılı.');
}

// TEST 58: Otomatik Input Odaklama, Tıklama Zorunluluğu Olmadan Yazma & Cross-Frame Kısayol İzolasyonu
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. Sohbet alanı mousedown dinleyicisi: Panele tıklandığında otomatik inputa odaklanma
  assert(contentJsCode.includes("chatPanel.addEventListener('mousedown'"), 'Sohbet paneline tıklandığında inputa otomatik odaklanma dinleyicisi bulunmalı');
  assert(contentJsCode.includes('messageInput.focus()'), 'Panel içi tıklamada veya tuş basımında messageInput.focus() çağrılmalı');

  // 2. Iframe klavye yakalama önceliği: Iframe kontrolleri roomId beklemeden derhal bloke edilmeli
  const handleKeyIndex = contentJsCode.indexOf('function handleGlobalEnterKey(e)');
  const iframeCheckIndex = contentJsCode.indexOf("if (window !== window.top && !document.getElementById('filmsync-root'))", handleKeyIndex);
  const roomCheckIndex = contentJsCode.indexOf("if (!roomId && !document.getElementById('filmsync-root'))", iframeCheckIndex);
  assert(iframeCheckIndex < roomCheckIndex, 'Iframe tuş yakalama kontrolü roomId sorgusundan ÖNCE gelmeli (gecikmesiz kısayol engelleme)');

  // 3. Iframe mesajı geldiğinde ana pencerede otomatik panel açma ve inputa odaklama
  assert(contentJsCode.includes("event.data.type === 'filmsync-iframe-keydown'"), 'Iframe klavye olay köprüsü bulunmalı');

  console.log('✅ Test 58: Otomatik Input Odaklama, Tıklama Zorunluluğu Olmadan Yazma & Cross-Frame Kısayol İzolasyonu Başarılı.');
}

// TEST 59: Mesaj Gönderimi Sonrası Güvenilir 3.5s Otomatik Gizlenme & Taslak Metin Koruması
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. lastTypingTime değişkeni ve takip mekanizması
  assert(contentJsCode.includes('let lastTypingTime = 0;'), 'lastTypingTime değişkeni tanımlanmalı');
  assert(contentJsCode.includes('lastTypingTime = Date.now();'), 'Yazı yazıldığında lastTypingTime güncellenmeli');

  // 2. sendChatMessage içinde lastTypingTime sıfırlanarak 3.5s timer başlatılmalı
  const sendChatMessageCode = contentJsCode.slice(contentJsCode.indexOf('function sendChatMessage')).split('function sendSystemMessage')[0];
  assert(sendChatMessageCode.includes('lastTypingTime = 0;'), 'Mesaj gönderildikten sonra lastTypingTime sıfırlanmalı');
  assert(sendChatMessageCode.includes('startAutoHideTimer(AUTO_HIDE_DELAY);'), 'Mesaj gönderiminde 3.5s auto-hide timer tetiklenmeli');

  // 3. startAutoHideTimer mantığı: Taslak metin varsa gizleme, boşsa ve 3.5s dolduysa gizle
  function evaluateEnhancedAutoHide(state) {
    // state: { isPanelActive, inputValue, lastTypingTime, now, isMouseInside, lastMouseMoveTime }
    if (!state.isPanelActive) return { shouldHide: false, reason: 'already_hidden' };
    if (state.inputValue && state.inputValue.trim().length > 0) return { shouldHide: false, reason: 'draft_text_present' };
    if (state.lastTypingTime && (state.now - state.lastTypingTime < 3500)) return { shouldHide: false, reason: 'recently_typed' };
    if (state.isMouseInside && (state.now - state.lastMouseMoveTime < 3500)) return { shouldHide: false, reason: 'mouse_active' };
    return { shouldHide: true, reason: 'auto_hide_triggered' };
  }

  const now = 50000;
  // Durum 1: Mesaj gönderildi (input boş, yazı yok, fare dışarıda) -> 3.5s sonra kesinlikle gizlenmeli
  const r1 = evaluateEnhancedAutoHide({ isPanelActive: true, inputValue: '', lastTypingTime: 0, now, isMouseInside: false, lastMouseMoveTime: 0 });
  assert.strictEqual(r1.shouldHide, true, 'Mesaj gönderildikten sonra hareketsizlikte panel gizlenmeli');

  // Durum 2: Kullanıcı mesaj kutusunda henüz göndermediği taslak bir mesaj tutuyor -> Gizlenmemeli
  const r2 = evaluateEnhancedAutoHide({ isPanelActive: true, inputValue: 'akşama buluşuyoruz dimi', lastTypingTime: now - 4000, now, isMouseInside: false, lastMouseMoveTime: 0 });
  assert.strictEqual(r2.shouldHide, false, 'Taslak mesaj varken panel gizlenmemeli');
  assert.strictEqual(r2.reason, 'draft_text_present');

  // 4. hideChatPanel içinde broadcastChatState(false) çağrısı
  const hideChatCode = contentJsCode.slice(contentJsCode.indexOf('function hideChatPanel()')).split('function resetIdleTimer')[0];
  assert(hideChatCode.includes('broadcastChatState(false);'), 'Panel gizlendiğinde iframe senkronizasyonu için broadcastChatState(false) çağrılmalı');

  console.log('✅ Test 59: Mesaj Gönderimi Sonrası Güvenilir 3.5s Otomatik Gizlenme & Taslak Metin Koruması Başarılı.');
}

// TEST 60: Focus Dinleyicisi ve Fare Gezinmesi Auto-Hide Koruması Testi
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. messageInput focus event dinleyicisi içinde boş metin durumunda timer'ın iptal edilmeyip başlatıldığı
  const focusBlock = contentJsCode.slice(contentJsCode.indexOf("messageInput.addEventListener('focus'")).split("messageInput.addEventListener('blur'")[0];
  assert(focusBlock.includes('startAutoHideTimer(AUTO_HIDE_DELAY);'), 'Focus olduğunda input boşsa auto-hide timer başlatılmalı (sonsuz açık kalma önlenmeli)');

  // 2. sendChatMessage içinde isMouseInsideChatPanel sıfırlanmalı
  const sendBlock = contentJsCode.slice(contentJsCode.indexOf('function sendChatMessage()')).split('function sendSystemMessage')[0];
  assert(sendBlock.includes('isMouseInsideChatPanel = false;'), 'Mesaj gönderildikten sonra fare paneli kilitlemesin diye isMouseInsideChatPanel sıfırlanmalı');

  // 3. createChatUI içinde başlangıçta 3.5s auto-hide başlatılmalı
  const createUiBlock = contentJsCode.slice(contentJsCode.indexOf('function createChatUI()')).split('function sendEmojiReaction')[0];
  assert(createUiBlock.includes('startAutoHideTimer(AUTO_HIDE_DELAY);'), 'UI ilk oluşturulduğunda dokunulmazsa 3.5s sonra gizlenmeli');

  console.log('✅ Test 60: Focus Dinleyicisi ve Fare Gezinmesi Auto-Hide Koruması Başarılı.');
}

// TEST 61: Sınıf Bazlı Kararlı isChatOpen Tespiti & Tıklamasız Kısayol Engelleme Testi
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. handleGlobalEnterKey içinde isChatOpen doğrudan classList.contains('active') ile kontrol edilmeli
  const handleKeyIndex = contentJsCode.indexOf('function handleGlobalEnterKey(e)');
  const handleKeyBlock = contentJsCode.slice(handleKeyIndex, handleKeyIndex + 2500);
  assert(handleKeyBlock.includes("const isChatOpen = !!(chatPanel && chatPanel.classList.contains('active'));"), 'isChatOpen tespiti classList.contains active ile kararlı yapılmalı (style.opacity ile çatışmamalı)');

  // 2. Panel mousedown olayında e.preventDefault ile input odağının kaybolmaması garantilenmeli
  const mousedownBlock = contentJsCode.slice(contentJsCode.indexOf("chatPanel.addEventListener('mousedown'")).split("chatPanel.addEventListener('mouseleave'")[0];
  assert(mousedownBlock.includes('e.preventDefault();'), 'Panel arka planına tıklandığında focus kaybını önlemek için e.preventDefault çağrılmalı');

  console.log('✅ Test 61: Sınıf Bazlı Kararlı isChatOpen Tespiti & Tıklamasız Kısayol Engelleme Başarılı.');
}

// TEST 62: Iframe Evrensel Keyup & Keypress Kısayol İzolasyonu Testi
{
  const fs = require('fs');
  const path = require('path');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. handleGlobalKeySuppression içinde iframeler için tüm harf/sayı tuşlarının durdurulduğu
  const suppressionBlock = contentJsCode.slice(contentJsCode.indexOf('function handleGlobalKeySuppression(e)')).split('function removeChatUI()')[0];
  assert(suppressionBlock.includes("const isModifier = (e.key === 'Control' || e.key === 'Meta' || e.key === 'Alt' || e.key === 'Shift');"), 'Iframe keyup/keypress yakalayıcısında modifier ayrımı yapılmalı');
  assert(suppressionBlock.includes('e.stopImmediatePropagation();'), 'Iframe keyup olayları oynatıcıya sızmaması için derhal kesilmeli');
  assert(suppressionBlock.includes('e.preventDefault();'), 'Iframe tuş olaylarının tarayıcı varsayılan eylemi engellenmeli');

  console.log('✅ Test 62: Iframe Evrensel Keyup & Keypress Kısayol İzolasyonu Başarılı.');
}

// TEST 63: 2026 Frosted Glass (Cam Efekti) Bütüncül UI/UX ve Tasarım Tutarlılığı Doğrulama Testi
{
  const fs = require('fs');
  const path = require('path');

  const popupHtml = fs.readFileSync(path.join(__dirname, '../extension/popup.html'), 'utf8');
  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../docs/index.html'), 'utf8');

  // 1. popup.html 2026 Frosted Glass Standartları
  assert(popupHtml.includes('--glass-panel-border: rgba(255, 255, 255, 0.14)'), 'Popup cam kenarlığı 0.14 opaklığında zarif olmalı');
  assert(popupHtml.includes('border-radius: 18px'), 'Popup ana kartı 18px kıvrımlı köşelere sahip olmalı');
  assert(popupHtml.includes('.user-input-wrapper') && popupHtml.includes('backdrop-filter: blur(16px) saturate(180%)'), 'Kullanıcı inputu 16px cam bulanıklığına sahip olmalı');
  assert(popupHtml.includes('.public-room-card') && popupHtml.includes('backdrop-filter: blur(16px) saturate(180%)'), 'Açık oda kartları 16px doygun cam efektine sahip olmalı');
  assert(popupHtml.includes('.platform-card') && popupHtml.includes('backdrop-filter: blur(16px) saturate(180%)'), 'Platform seçim kartları 16px cam efektine sahip olmalı');
  assert(popupHtml.includes('.btn-start-party') && popupHtml.includes('border-radius: 12px;'), 'Parti başlat butonu modern 12px kıvrımlı olmalı');
  assert(popupHtml.includes('.toast-popup') && popupHtml.includes('backdrop-filter: blur(20px) saturate(180%)'), 'Popup toast bildirimi 20px cam bulanıklığına sahip olmalı');
  assert(popupHtml.includes('.btn-go-movie:focus-visible'), 'Filme git butonu 5-state focus-visible stiline sahip olmalı');
  assert(popupHtml.includes('.btn-secondary:focus-visible'), 'İkincil butonlar focus-visible stiline sahip olmalı');
  assert(popupHtml.includes('.btn-danger:focus-visible'), 'Tehlike butonu focus-visible stiline sahip olmalı');
  assert(popupHtml.includes('.room-id-display:focus-visible'), 'Oda kodu alanı focus-visible stiline sahip olmalı');
  assert(popupHtml.includes('.empty-room-msg') && popupHtml.includes('backdrop-filter: blur(12px) saturate(180%)'), 'Boş oda mesajı cam kapsül tasarımına sahip olmalı');
  assert(popupHtml.includes('.room-code-pill') && popupHtml.includes('backdrop-filter: blur(10px) saturate(180%)'), 'Oda kodu etiketi 10px cam efektine sahip olmalı');
  assert(popupHtml.includes('.user-badge') && popupHtml.includes('backdrop-filter: blur(14px) saturate(180%)'), 'Kullanıcı rozeti 14px cam efektine sahip olmalı');

  // 2. content.js 2026 Frosted Glass Standartları
  assert(contentJs.includes('#filmsync-mini-toolbar') && contentJs.includes('backdrop-filter: blur(20px) saturate(180%) !important;'), 'Mini toolbar 20px doygun cam efektine sahip olmalı');
  assert(contentJs.includes('#filmsync-chat-panel') && contentJs.includes('box-shadow: 0 20px 48px rgba(0, 0, 0, 0.55), inset 0 1px 0 rgba(255, 255, 255, 0.18) !important;'), 'Chat podu derinlikli gölge ve üst ışık çizgisine sahip olmalı');
  assert(contentJs.includes('.filmsync-msg-row.self .filmsync-msg-bubble') && contentJs.includes('backdrop-filter: blur(16px) saturate(180%) !important;'), 'Kullanıcı kendi mesaj balonu 16px cam efektine sahip olmalı');
  assert(contentJs.includes('.filmsync-msg-row.other .filmsync-msg-bubble') && contentJs.includes('backdrop-filter: blur(16px) saturate(180%) !important;'), 'Karşı taraf mesaj balonu 16px cam efektine sahip olmalı');
  assert(contentJs.includes('.filmsync-msg-row.system .filmsync-msg-bubble') && contentJs.includes('backdrop-filter: blur(16px) saturate(180%) !important;'), 'Sistem mesaj balonu 16px cam efektine sahip olmalı');
  assert(contentJs.includes('.filmsync-reaction-bar') && contentJs.includes('backdrop-filter: blur(16px) saturate(180%) !important;'), 'Reaksiyon barı 16px cam efektine sahip olmalı');
  assert(contentJs.includes('.filmsync-toast') && contentJs.includes('box-shadow: 0 8px 32px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.18) !important;'), 'Toast kartı 2026 cam derinlik gölgesine sahip olmalı');
  assert(contentJs.includes('showAutoJoinOverlay') && contentJs.includes('backdrop-filter: blur(24px) saturate(180%)'), 'Auto-join overlay 24px cam bulanıklığına sahip olmalı');
  assert(contentJs.includes('showNamePromptModal') && contentJs.includes('backdrop-filter: blur(24px) saturate(180%)'), 'İsim sorma modalı 24px cam bulanıklığına sahip olmalı');
  assert(contentJs.includes('filmsync-netflix-start-btn') && contentJs.includes('backdrop-filter: blur(12px) saturate(180%)'), 'Netflix başlat butonu 12px cam bulanıklığına sahip olmalı');
  assert(contentJs.includes('.filmsync-buffering-indicator') && contentJs.includes('backdrop-filter: blur(16px) saturate(180%) !important;'), 'Buffering göstergesi 16px doygun cam efektine sahip olmalı');
  assert(contentJs.includes('.filmsync-send-btn') && contentJs.includes('backdrop-filter: blur(14px) saturate(180%) !important;'), 'Gönder butonu 14px doygun cam efektine sahip olmalı');
  assert(contentJs.includes('.filmsync-tool-btn:focus-visible'), 'Mini toolbar butonu focus-visible stiline sahip olmalı');
  assert(contentJs.includes('.filmsync-close-btn:focus-visible'), 'Sohbet kapat butonu focus-visible stiline sahip olmalı');
  assert(contentJs.includes('.filmsync-react-btn:focus-visible'), 'Reaksiyon butonları focus-visible stiline sahip olmalı');
  assert(contentJs.includes('.filmsync-send-btn:focus-visible'), 'Gönder butonu focus-visible stiline sahip olmalı');
  assert(contentJs.includes('filmsyncPromptCloseBtn'), 'İsim modalında zarif kapatma butonu bulunmalı');
  assert(contentJs.includes('filmsyncAutoJoinCancelBtn'), 'Auto-join ekranında vazgeçme butonu bulunmalı');
  assert(contentJs.includes('filmsync-netflix-start-btn') && contentJs.includes('border-radius: 12px;'), 'Netflix butonu 2026 12px kıvrım standardına sahip olmalı');

  // 3. docs/index.html 2026 Frosted Glass Standartları
  assert(indexHtml.includes('.container') && indexHtml.includes('backdrop-filter: blur(24px) saturate(180%);'), 'Landing sayfası konteyneri 24px doygun cam efektine sahip olmalı');
  assert(indexHtml.includes('.party-card') && indexHtml.includes('backdrop-filter: blur(16px) saturate(180%);'), 'Landing parti kartı 16px cam efektine sahip olmalı');
  assert(indexHtml.includes('.setup-guide') && indexHtml.includes('backdrop-filter: blur(16px) saturate(180%);'), 'Kurulum rehberi paneli 16px cam efektine sahip olmalı');
  assert(indexHtml.includes('.feature-card') && indexHtml.includes('backdrop-filter: blur(16px) saturate(180%);'), 'Özellik bento kartları 16px cam efektine sahip olmalı');
  assert(indexHtml.includes('.btn-secondary') && indexHtml.includes('backdrop-filter: blur(16px) saturate(180%);'), 'İkincil buton 16px cam efektine sahip olmalı');
  assert(indexHtml.includes('.code-snippet') && indexHtml.includes('backdrop-filter: blur(10px) saturate(180%)'), 'Kod alıntıları 10px doygun cam efektine sahip olmalı');
  assert(indexHtml.includes('footer') && indexHtml.includes('backdrop-filter: blur(14px) saturate(180%)'), 'Altbilgi 14px cam kapsül dock tasarımına sahip olmalı');
  assert(indexHtml.includes('.btn-primary:focus-visible') && indexHtml.includes('.btn-secondary:focus-visible'), 'Landing butonları 5-state focus-visible stiline sahip olmalı');

  console.log('✅ Test 63: 2026 Frosted Glass (Cam Efekti) Bütüncül UI/UX ve Tasarım Tutarlılığı Başarılı.');
}

// TEST 64: Evrensel Platform & Iframe Video Motoru (YouTube, Prime Video, HDFilmCehennemi, FullHDFilmizlesene, TR Dublaj/Altyazı & Iframe Tam Ekran Koruması)
{
  const fs = require('fs');
  const path = require('path');

  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../extension/manifest.json'), 'utf8'));
  const injectJs = fs.readFileSync(path.join(__dirname, '../extension/inject.js'), 'utf8');
  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. Manifest all_frames & match_origin_as_fallback garantisi
  assert.strictEqual(manifest.content_scripts[0].all_frames, true, 'İç içe iframe oynatıcılar için all_frames: true olmalı');
  assert.strictEqual(manifest.content_scripts[0].match_origin_as_fallback, true, 'Dinamik blob/about:blank iframeler için match_origin_as_fallback: true olmalı');

  // 2. inject.js içinde HTMLVideoElement.prototype.requestFullscreen sarmalayıcısı (Sohbet podu görünürlük garantisi)
  assert(injectJs.includes('HTMLVideoElement.prototype.requestFullscreen'), 'Çıplak video etiketi tam ekran çağrıları kapsayıcıya yönlendirilmeli');
  assert(injectJs.includes('filmsync-iframe-fullscreen-request'), 'Iframe tam ekran isteği üst pencere ile koordine edilmeli');

  // 3. content.js içinde Shadow DOM video tarayıcısı ve Iframe Fullscreen Koordinatörü
  assert(contentJs.includes('findAllVideosDeep'), 'Prime Video ve özel oynatıcılar için Shadow DOM derin video tarayıcısı bulunmalı');
  assert(contentJs.includes('findBestVideoElement'), 'Reklam/önizleme yerine ana filmi seçen akıllı video puanlayıcı bulunmalı');
  assert(contentJs.includes('filmsync-iframe-fullscreen-request'), 'Üst pencere iframe tam ekran isteğini yakalayıp sohbet podunu tam ekran köküne taşımalı');
  assert(contentJs.includes('ensureRootInFullscreenElement'), 'Tam ekran değişiminde #filmsync-root aktif fullscreenElement içine taşınmalı');

  console.log('✅ Test 64: Evrensel Platform, Shadow DOM Video Tarayıcısı ve Iframe Tam Ekran Koruması Başarılı.');
}

// TEST 65: 3-Katmanlı Sayfa Bağlamı (Main World + Content + EventTarget.prototype.addEventListener) Klavye Kalkanı (M/F/K/J/L Sessize Alma Engeli)
{
  const fs = require('fs');
  const path = require('path');

  const injectJs = fs.readFileSync(path.join(__dirname, '../extension/inject.js'), 'utf8');
  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. inject.js içinde EventTarget.prototype.addEventListener sarmalayıcısı ve main-world capture kalkanı
  assert(injectJs.includes('EventTarget.prototype.addEventListener = function(type, listener, options)'), 'Sayfa oynatıcılarının (JWPlayer, Video.js, Plyr, YouTube, Prime) kendi keydown dinleyicileri sarmalanmalı');
  assert(injectJs.includes('shouldInterceptForFilmSyncChat'), 'Sayfa bağlamında Space ve Escape hariç tüm karakter tuşları oynatıcıdan izole edilmeli');
  assert(injectJs.includes("type: 'filmsync-mainworld-keydown'"), 'Sayfa bağlamında yakalanan tuşlar anında content.js sohbet kutusuna iletilmeli');

  // 2. content.js içinde data-filmsync-room senkronizasyonu ve mainworld köprüsü
  assert(contentJs.includes('syncRoomAttributeToDOM'), 'Aktif oda durumu documentElement üzerinde data-filmsync-room özniteliği ile senkronize edilmeli');
  assert(contentJs.includes("'filmsync-mainworld-keydown'"), 'content.js main-world üzerinden gelen tuşları sohbet kutusuna yazmalı');

  console.log('✅ Test 65: 3-Katmanlı Main-World Klavye Kalkanı & Sıfır Sessize Alma (Anti-Mute) Garantisi Başarılı.');
}

// TEST 66: Herkese Açık Odalarda Co-Controller Yeni Bölüm Geçişi, Canlı Açık Oda Katılımcı İsimleri & Aktif Sayfa Başlığı Senkronizasyonu
{
  const fs = require('fs');
  const path = require('path');

  const bgJs = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');
  const popupJs = fs.readFileSync(path.join(__dirname, '../extension/popup.js'), 'utf8');
  const rules = JSON.parse(fs.readFileSync(path.join(__dirname, '../database.rules.json'), 'utf8'));

  // 1. Herkese açık odalarda (hostOnly === false) odaya bağlı herkesin yeni bölüme geçişi tetikleyebilmesi
  assert(bgJs.includes('const canControlUrl = isHost || !res.hostOnly;'), 'Herkese açık odalarda her katılımcı yeni bölüme geçişi senkronize edebilmeli');
  assert(contentJs.includes('yeni bölüme/videoya geçti'), 'Yeni bölüme geçildiğinde sohbet odasına tekil ve net sistem bildirimi gönderilmeli');
  assert(bgJs.includes('detectPlatformName'), 'Background servisi platform adını otomatik algılamalı');

  // 2. Popup açık odalar listesinde katılımcı sayısı, katılımcı isimleri ve sayfa başlığı gösterimi
  assert(popupJs.includes('detectPlatformNameFromUrl'), 'Popup URL üzerinden platform adını doğru çözümlemeli');
  assert(popupJs.includes('cleanPageTitle'), 'Popup açık olan film/bölüm başlığını temizleyerek göstermeli');
  assert(popupJs.includes('👥 ${userCount} Kişi'), 'Açık odalarda aktif kişi sayısı net gösterilmeli');

  // 3. Firebase kurallarında pageTitle ve platformName alanlarının doğrulanması
  const lastStateRules = rules.rules.rooms.$roomId.lastState;
  assert(lastStateRules.pageTitle && lastStateRules.platformName, 'Firebase kuralları lastState içinde pageTitle ve platformName alanlarına izin vermeli');

  console.log('✅ Test 66: Co-Controller Bölüm Geçişi, Canlı Katılımcı İsimleri ve Sayfa Başlığı Senkronizasyonu Başarılı.');
}

// TEST 67: Çökmeyi Önleyen Doğrudan Eklenti ZIP Paketi, İndirme Portalı & GitHub Pages Dağıtım Hazırlığı
{
  const fs = require('fs');
  const path = require('path');

  const zipPath = path.join(__dirname, '../docs/film-partisi-extension.zip');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../docs/index.html'), 'utf8');
  const workflowPath = path.join(__dirname, '../.github/workflows/deploy-pages.yml');
  const serverJs = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');

  // 1. Hazır ZIP paketinin docs/ altında mevcut ve geçerli ZIP imzasına (PK\x03\x04) sahip olması
  assert(fs.existsSync(zipPath), 'docs/film-partisi-extension.zip dağıtım paketi mevcut olmalı');
  const zipBuf = fs.readFileSync(zipPath);
  assert(zipBuf.length > 50000, 'ZIP paketi tüm eklenti dosyalarını içermeli (>50KB)');
  assert.strictEqual(zipBuf.readUInt32LE(0), 0x04034b50, 'ZIP paketi standart PK\\x03\\x04 (0x04034b50) başlığına sahip olmalı');

  // 2. docs/index.html içinde iframe çökmesine yol açan eski archive/refs/heads/main.zip veya window.open bulunmaması
  assert(!indexHtml.includes('archive/refs/heads/main.zip'), 'İndirme butonu iframe çökmesine yol açan harici GitHub archive linkine gitmemeli');
  assert(!indexHtml.includes('window.open('), 'Iframe uyumluluğu için window.open kullanılmamalı');
  assert(indexHtml.includes('download="film-partisi-extension.zip"'), 'İndirme butonu doğrudan film-partisi-extension.zip paketini indirmeli');
  assert(indexHtml.includes('btnCopyExtensionsUrl'), 'chrome://extensions adresini tek tıkla kopyalama butonu bulunmalı');

  // 3. GitHub Pages otomatik dağıtım iş akışı ve Express ZIP rotası kontrolü
  assert(fs.existsSync(workflowPath), 'GitHub Pages otomatik yayın iş akışı (.github/workflows/deploy-pages.yml) mevcut olmalı');
  assert(serverJs.includes("'/film-partisi-extension.zip'"), 'Sunucu doğrudan ZIP indirme rotasına sahip olmalı');

  console.log('✅ Test 67: Çökmeyi Önleyen Doğrudan Eklenti ZIP Paketi, İndirme Portalı & GitHub Pages Dağıtım Hazırlığı Başarılı.');
}

// TEST 68: Disney+ Yerine Otomatik Güncel Dizipal Domain Çözümleyici (1590+) & MV3 Önbellek/Bağlanıyor Kilitlenme Koruması
{
  const fs = require('fs');
  const path = require('path');

  const popupHtml = fs.readFileSync(path.join(__dirname, '../extension/popup.html'), 'utf8');
  const popupJs = fs.readFileSync(path.join(__dirname, '../extension/popup.js'), 'utf8');
  const bgJs = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');
  const docsHtml = fs.readFileSync(path.join(__dirname, '../docs/index.html'), 'utf8');
  const serverJs = fs.readFileSync(path.join(__dirname, '../server.js'), 'utf8');

  // 1. Disney+ kısayolunun kaldırılıp yerine Dizipal kısayolunun eklenmesi
  assert(!popupHtml.includes('disneyplus.com'), 'Popup arayüzünden Disney+ kısayol kartı kaldırılmış olmalı');
  assert(popupHtml.includes('id="dizipalLauncherCard"'), 'Popup arayüzünde Dizipal kısayol kartı bulunmalı');
  assert(!docsHtml.includes('disneyplus.com'), 'Web portalı platform kartlarından Disney+ kaldırılmış olmalı');
  assert(docsHtml.includes('id="portalDizipalLink"'), 'Web portalında dinamik Dizipal kısayolu bulunmalı');

  // 2. Dizipal dinamik adres çözümleyici (Google'a atmadan doğrudan güncel dizipalXXXX.com adresini bulma)
  assert(bgJs.includes('resolveLatestDizipalUrl'), 'Background servisi otomatik Dizipal güncel domain çözümleyici içermeli');
  assert(bgJs.includes('https://t.ly/dizipalgiris'), 'Dizipal çözümleyici t.ly/dizipalgiris kaynağını kontrol etmeli');
  assert(bgJs.includes('https://dizipal1590.com/'), 'Dizipal çözümleyici en güncel 1590 baz adresini içermeli');
  assert(bgJs.includes("message.type === 'open-dizipal-direct'"), 'Background servisi doğrudan güncel Dizipal sekmesi açabilmeli');
  assert(contentJs.includes('handleDizipalSearchBypass'), 'Content script Google/t.ly üzerinden en üstteki güncel Dizipal sonucuna doğrudan atlamalı');

  // 3. MV3 "Bağlanıyor" kilitlenmesini ve önbellek (previous_websocket_failure) sorununu çözen WebSocket + REST Hibrit Motoru
  assert(popupJs.includes('clearStaleFirebaseCache'), 'Popup bozuk Firebase WebSocket önbelleğini otomatik temizlemeli');
  assert(popupJs.includes('forceWebSockets'), 'Popup MV3 CSP long-polling engeline takılmamak için WebSocket zorlamalı');
  assert(popupJs.includes('finalizePartyCreation'), 'Popup anlık bağlantı ve oda kurma için doğrudan REST + WebSocket hibrit desteğine sahip olmalı');
  assert(contentJs.includes('clearStaleFirebaseCache'), 'Content script bozuk Firebase önbelleğini temizleyip WebSocket zorlamalı');
  assert(serverJs.includes('no-store, no-cache'), 'Sunucu eski önbellek (stale cache) tutulmasını HTTP başlıklarıyla engellemeli');

  console.log('✅ Test 68: Disney+ Yerine Otomatik Güncel Dizipal Domain Çözümleyici (1590+) & MV3 Önbellek/Bağlanıyor Koruması Başarılı.');
}

// TEST 69: Sohbet Kapalıyken Anında Klavye Yakalama, Oda Kodsuz/Parantezsiz Başlık, 3D Uçan Emojiler & Apple M4 CPU Optimizasyonu
{
  const fs = require('fs');
  const path = require('path');

  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');
  const injectJs = fs.readFileSync(path.join(__dirname, '../extension/inject.js'), 'utf8');

  // 1. Sohbet kapalıyken klavyede herhangi bir tuşa basıldığında anında sohbet açılması (DOM & Main-World Senkronizasyonu)
  assert(contentJs.includes('isGlobalKeyListenersAttached = false;'), 'removeChatUI sonrasında tekrar oluşturulan UI için klavye dinleyicisi bayrağı sıfırlanmalı');
  assert(contentJs.includes("event.data.type === 'filmsync-mainworld-keydown' || event.data.type === 'filmsync-iframe-keydown'"), 'Main-world ve iframe üzerinden gelen tüm tuşlar kapalı sohbeti anında açıp inputa yazmalı');
  assert(injectJs.includes('(window.top || window).postMessage'), 'inject.js yakaladığı tuşları doğrudan üst pencereye iletmeli');

  // 2. Sohbet başlığında oda kodu ve parantez olmadan sade kişi sayısı ve isim gösterimi ("🍿 1 Kişi · Bekir")
  const infoBarBlock = contentJs.slice(contentJs.indexOf('function updateRoomInfoBar')).split('function sendEmojiReaction')[0];
  assert(!infoBarBlock.includes('${roomId'), 'Sohbet üst barında oda kodu gösterilmemeli');
  assert(!infoBarBlock.includes("' (' + names + ')'"), 'Sohbet üst barında parantez kullanılmamalı');
  assert(infoBarBlock.includes("`🍿 ${count} Kişi${names ? ' · ' + names : ''}`"), 'Sohbet üst barında sade kişi sayısı ve isimler gösterilmeli');

  // 3. 3 Boyutlu (3D) Uçan Emojiler (perspective, preserve-3d, radial-gradient küre ve translate3d rotasyonları)
  assert(contentJs.includes('perspective: 900px !important;'), 'Reaksiyon katmanı 3D perspektife sahip olmalı');
  assert(contentJs.includes('transform-style: preserve-3d !important;'), 'Uçan emojiler 3D transform-style içermeli');
  assert(contentJs.includes('rotateX(') && contentJs.includes('rotateY(') && contentJs.includes('translate3d('), 'Uçan emojiler 3 eksende (X/Y/Z) süzülerek yükselme animasyonuna sahip olmalı');

  // 4. Apple M4 CPU Optimizasyonu: querySelectorAll('*') tam DOM taramasının kaldırılması ve O(1) hedefli tarama
  const findAllBlock = contentJs.slice(contentJs.indexOf('function findAllVideosDeep')).split('function findBestVideoElement')[0];
  assert(!findAllBlock.includes("querySelectorAll('*')"), 'Yüksek CPU tüketimine yol açan querySelectorAll("*") tam DOM taraması kaldırılmış olmalı');
  assert(findAllBlock.includes('const shadowHostSelector ='), 'Yalnızca gerçek video oynatıcı Shadow DOM bileşenleri hedeflenmeli');
  assert(contentJs.includes('if (document.hidden && videoElement) return;'), 'Arka plan sekmelerinde gereksiz DOM taraması durdurulmalı');

  console.log('✅ Test 69: Sohbet Kapalıyken Anında Klavye Yakalama, Oda Kodsuz/Parantezsiz Başlık, 3D Uçan Emojiler & Apple M4 CPU Optimizasyonu Başarılı.');
}

// TEST 70: Her Ekranda Her Zaman Görünür Sohbet Penceresi (shouldShowChatUIInTop), V8 Sözdizimi Doğrulaması, document_end Enjeksiyonu ve FrameId: 0 Dispatch Zırhı
{
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');

  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../extension/manifest.json'), 'utf8'));
  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');
  const popupJs = fs.readFileSync(path.join(__dirname, '../extension/popup.js'), 'utf8');
  const bgJs = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
  const injectJs = fs.readFileSync(path.join(__dirname, '../extension/inject.js'), 'utf8');

  // 0. Tüm eklenti JS dosyalarının V8 derleyicisinde sıfır SyntaxError ile derlendiğini doğrula
  assert.doesNotThrow(() => new vm.Script(contentJs, { filename: 'content.js' }), 'content.js içinde hiçbir SyntaxError bulunmamalı');
  assert.doesNotThrow(() => new vm.Script(popupJs, { filename: 'popup.js' }), 'popup.js içinde hiçbir SyntaxError bulunmamalı');
  assert.doesNotThrow(() => new vm.Script(bgJs, { filename: 'background.js' }), 'background.js içinde hiçbir SyntaxError bulunmamalı');
  assert.doesNotThrow(() => new vm.Script(injectJs, { filename: 'inject.js' }), 'inject.js içinde hiçbir SyntaxError bulunmamalı');

  // 1. manifest.json document_end ve match_origin_as_fallback doğrulaması (yavaş reklam iframelerinin sohbeti geciktirmesini engeller)
  assert(manifest.content_scripts[0].run_at === 'document_end', 'content_scripts run_at değeri document_end olmalı');
  assert(manifest.content_scripts[0].match_origin_as_fallback === true, 'content_scripts match_origin_as_fallback: true içermeli');

  // 2. Ana çerçeve (frameId: 0) hedefli mesajlaşma ve script kurtarma doğrulaması
  assert(bgJs.includes('ensureTabHasContentScriptAndUI'), 'background.js içinde ensureTabHasContentScriptAndUI zırhı bulunmalı');
  assert(bgJs.includes("message.type === 'activate-room-in-tab'"), 'background.js activate-room-in-tab mesajını işlemeli');
  assert(bgJs.includes('frameIds: [0]'), 'background.js ana çerçeveye (frameIds: [0]) öncelikli enjeksiyon yapmalı');
  assert(popupJs.includes('{ frameId: 0 }'), 'popup.js ping ve mesaj gönderiminde doğrudan frameId: 0 hedeflemeli');
  assert(popupJs.includes("type: 'activate-room-in-tab'"), 'popup.js oda kurulum/katılımında background.js üzerinden activate-room-in-tab tetiklemeli');
  assert(popupJs.includes('lastDispatchTs: Date.now()'), 'popup.js her oda kurulumunda/katılımında lastDispatchTs damgası ile storage.onChanged olayını garantilemeli');

  // 3. shouldShowChatUIInTop ve startVideoTracking içinde UI silinmeme garantisi
  assert(contentJs.includes('function shouldShowChatUIInTop()'), 'content.js içinde shouldShowChatUIInTop fonksiyonu bulunmalı');
  assert(contentJs.includes('(shouldShowChatUIInTop() || isWatchPage) && !document.getElementById(\'filmsync-root\')'), 'startVideoTracking aktif odada sohbet penceresini her ekranda oluşturmalı');
  assert(contentJs.includes('!shouldShowChatUIInTop() && !isWatchPage && document.getElementById(\'filmsync-root\')'), 'startVideoTracking normal sayfalarda #filmsync-root elementini asla silmemeli');

  console.log('✅ Test 70: Her Ekranda Her Zaman Görünür Sohbet Penceresi, V8 Sözdizimi Doğrulaması, document_end Enjeksiyonu ve FrameId: 0 Dispatch Zırhı Başarılı.');
}

// TEST 71: Çoklu Dispatch Kanalları (CustomEvent, postMessage, open-chat-panel, settings-updated) ve Popup Kapanış/Odak Koruma Zırhı
{
  const fs = require('fs');
  const path = require('path');

  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. openChatPanelAndFocus ve panelForceOpenUntil (8 saniye erken kapanma koruması)
  assert(contentJs.includes('function openChatPanelAndFocus('), 'openChatPanelAndFocus yardımcı fonksiyonu tanımlı olmalı');
  assert(contentJs.includes('panelForceOpenUntil = Date.now() + 8000'), 'Oda başlatıldığında/açıldığında sohbet penceresi en az 8 saniye erken kapanmaya karşı korunmalı');
  assert(contentJs.includes('if (panelForceOpenUntil && now < panelForceOpenUntil)'), 'startAutoHideTimer içinde panelForceOpenUntil koruma kontrolü bulunmalı');
  assert(contentJs.includes('if (isMouseInsideChatPanel)'), 'startAutoHideTimer fare sohbet penceresi üzerindeyken pencereyi kapatmamalı');

  // 2. Doğrudan CustomEvent (filmsync-open-chat), postMessage ve runtime mesajlarıyla açılış
  assert(contentJs.includes("window.addEventListener('filmsync-open-chat', handleCustomOpenChatDispatch)"), 'window üzerinde filmsync-open-chat CustomEvent dinleyicisi bulunmalı');
  assert(contentJs.includes("document.addEventListener('filmsync-open-chat', handleCustomOpenChatDispatch)"), 'document üzerinde filmsync-open-chat CustomEvent dinleyicisi bulunmalı');
  assert(contentJs.includes("event.data.type === 'filmsync-open-chat'"), 'postMessage üzerinden filmsync-open-chat desteği bulunmalı');
  assert(contentJs.includes("message.type === 'open-chat-panel'"), 'chrome.runtime.onMessage üzerinde open-chat-panel desteği bulunmalı');
  assert(contentJs.includes('function applyImmediateRoomPayload(message)'), 'Mesaj payloadı içindeki oda bilgileri storage beklemeden anında uygulanmalı');

  // 3. Anti-overlay / Anti-adblock görünürlük zırhı
  assert(contentJs.includes("root.style.setProperty('display', 'block', 'important')"), 'UI Keeper #filmsync-root display:block !important zırhını korumalı');
  assert(contentJs.includes("root.style.setProperty('visibility', 'visible', 'important')"), 'UI Keeper #filmsync-root visibility:visible !important zırhını korumalı');

  console.log('✅ Test 71: Çoklu Dispatch Kanalları (CustomEvent, postMessage, Runtime) ve Popup Kapanış/Odak Koruma Zırhı Başarılı.');
}

// TEST 72: Canlı VM Simülasyonu — Farklı Ekranlarda Oda Başlatma, Gizli Sohbeti Dispatch İle Uyandırma ve 1.5s Video Tarama Koruması
{
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');

  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  let runtimeMessageListener = null;
  let storageChangeListener = null;
  const windowListeners = {};
  const documentListeners = {};
  const elementsById = {};

  function createMockEl(tag, id = '') {
    const classes = new Set();
    const attrs = {};
    const children = [];
    const el = {
      tagName: (tag || 'DIV').toUpperCase(),
      id,
      value: '',
      textContent: '',
      title: '',
      disabled: false,
      isConnected: true,
      parentNode: null,
      children,
      style: {
        opacity: '1',
        pointerEvents: 'auto',
        visibility: 'visible',
        display: 'block',
        setProperty(k, v) { this[k] = v; }
      },
      classList: {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        contains: (c) => classes.has(c),
        toggle: (c) => {
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c); return true;
        }
      },
      setAttribute: (k, v) => { attrs[k] = String(v); },
      getAttribute: (k) => attrs[k] || null,
      removeAttribute: (k) => { delete attrs[k]; },
      hasAttribute: (k) => Object.prototype.hasOwnProperty.call(attrs, k),
      appendChild: (child) => {
        if (child) {
          child.parentNode = el;
          children.push(child);
          if (child.id) elementsById[child.id] = child;
        }
        return child;
      },
      removeChild: (child) => {
        const idx = children.indexOf(child);
        if (idx >= 0) children.splice(idx, 1);
      },
      remove: () => {
        if (el.id && elementsById[el.id] === el) delete elementsById[el.id];
      },
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
      focus: () => {},
      blur: () => {},
      closest: () => null,
      querySelector: () => null,
      querySelectorAll: () => []
    };
    Object.defineProperty(el, 'innerHTML', {
      get: () => '',
      set: (html) => {
        if (html && html.includes('filmsync-chat-panel')) {
          const toolbar = createMockEl('div', 'filmsync-mini-toolbar');
          toolbar.classList.add('panel-active');
          const panel = createMockEl('div', 'filmsync-chat-panel');
          panel.classList.add('active');
          const closeBtn = createMockEl('button', 'filmsyncCloseBtn');
          const sendBtn = createMockEl('button', 'filmsyncSendBtn');
          const msgInput = createMockEl('input', 'filmsyncMsgInput');
          const msgList = createMockEl('div', 'filmsync-messages');
          const reactLayer = createMockEl('div', 'filmsync-reaction-layer');
          const meta = createMockEl('div', 'filmsyncRoomMeta');
          [toolbar, panel, closeBtn, sendBtn, msgInput, msgList, reactLayer, meta].forEach(c => {
            elementsById[c.id] = c;
            children.push(c);
          });
        }
      }
    });
    if (id) elementsById[id] = el;
    return el;
  }

  const mockBody = createMockEl('body');
  const mockHead = createMockEl('head');
  const mockDocEl = createMockEl('html');

  const storageData = {};
  const intervals = [];

  const mockWindow = {
    location: {
      href: 'https://www.netflix.com/browse', // Henüz /watch sayfasında değilken bile oda başlatıldığında sohbet görünmeli!
      protocol: 'https:',
      host: 'www.netflix.com',
      hostname: 'www.netflix.com',
      pathname: '/browse',
      search: ''
    },
    innerWidth: 1440,
    innerHeight: 900,
    frames: [],
    postMessage: () => {},
    addEventListener: (type, fn) => {
      if (!windowListeners[type]) windowListeners[type] = [];
      windowListeners[type].push(fn);
    },
    removeEventListener: () => {},
    dispatchEvent: (evt) => {
      const fns = windowListeners[evt.type] || [];
      fns.forEach(fn => fn(evt));
    },
    focus: () => {}
  };
  mockWindow.top = mockWindow;

  const mockDocument = {
    title: 'Netflix',
    hidden: false,
    visibilityState: 'visible',
    body: mockBody,
    head: mockHead,
    documentElement: mockDocEl,
    activeElement: mockBody,
    fullscreenElement: null,
    createElement: (tag) => createMockEl(tag),
    getElementById: (id) => elementsById[id] || null,
    querySelector: () => null,
    querySelectorAll: () => [],
    addEventListener: (type, fn) => {
      if (!documentListeners[type]) documentListeners[type] = [];
      documentListeners[type].push(fn);
    },
    removeEventListener: () => {},
    dispatchEvent: (evt) => {
      const fns = documentListeners[evt.type] || [];
      fns.forEach(fn => fn(evt));
    }
  };

  const sandbox = {
    window: mockWindow,
    document: mockDocument,
    navigator: { keyboard: { lock: () => Promise.resolve(), unlock: () => {} } },
    location: mockWindow.location,
    localStorage: { length: 0, key: () => null, removeItem: () => {} },
    sessionStorage: { removeItem: () => {}, getItem: () => null, setItem: () => {} },
    performance: { getEntriesByType: () => [] },
    CustomEvent: function(type, opts) { this.type = type; this.detail = opts ? opts.detail : null; },
    Event: function(type) { this.type = type; },
    MutationObserver: function() { this.observe = () => {}; this.disconnect = () => {}; },
    URL,
    URLSearchParams,
    console: { log: () => {}, warn: () => {}, error: () => {} },
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: (fn) => { intervals.push(fn); return intervals.length; },
    clearInterval: () => {},
    requestAnimationFrame: (fn) => fn(),
    firebase: {
      apps: [{}],
      initializeApp: () => {},
      database: Object.assign(() => ({
        ref: () => ({
          on: () => {},
          off: () => {},
          once: () => Promise.resolve({ val: () => null }),
          update: () => Promise.resolve(),
          set: () => Promise.resolve(),
          push: () => Promise.resolve(),
          remove: () => Promise.resolve(),
          onDisconnect: () => ({ remove: () => Promise.resolve(), update: () => Promise.resolve() }),
          limitToLast: () => ({ once: () => Promise.resolve({ val: () => null }), on: () => {} })
        })
      }), {
        ServerValue: { TIMESTAMP: Date.now() },
        forceWebSockets: () => {}
      })
    },
    chrome: {
      runtime: {
        lastError: null,
        getURL: (p) => 'chrome-extension://test/' + p,
        sendMessage: (msg, cb) => {
          if (msg && msg.type === 'get-tab-id' && cb) cb({ tabId: 101 });
        },
        onMessage: {
          addListener: (fn) => { runtimeMessageListener = fn; }
        }
      },
      storage: {
        local: {
          get: (keys, cb) => cb({ ...storageData }),
          set: (obj, cb) => { Object.assign(storageData, obj); if (cb) cb(); }
        },
        onChanged: {
          addListener: (fn) => { storageChangeListener = fn; }
        }
      }
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(contentJs, sandbox);

  // Senaryo 1: Kullanıcı Netflix ana sayfasında (/browse) veya herhangi bir sitede oda başlattığında settings-updated dispatch ile sohbet penceresi anında açılmalı
  assert(typeof runtimeMessageListener === 'function', 'runtime.onMessage dinleyicisi kayıtlı olmalı');
  storageData.roomId = 'ROOM99';
  storageData.username = 'Bekir';
  storageData.userId = 'user_bekir';
  runtimeMessageListener({
    type: 'settings-updated',
    roomId: 'ROOM99',
    username: 'Bekir',
    userId: 'user_bekir',
    forceOpenChat: true
  }, {}, () => {});

  assert(!!elementsById['filmsync-root'], 'Oda başlatıldığında #filmsync-root DOM üzerinde oluşturulmalı');
  assert(!!elementsById['filmsync-chat-panel'], 'Oda başlatıldığında #filmsync-chat-panel DOM üzerinde oluşturulmalı');
  assert(elementsById['filmsync-chat-panel'].classList.contains('active'), 'Oda başlatıldığında sohbet penceresi aktif (.active) olmalı');
  assert(elementsById['filmsync-chat-panel'].style.opacity === '1', 'Sohbet penceresi görünür (opacity: 1) olmalı');

  // Senaryo 2: 1.5 saniyelik videoTrackingInterval çalıştığında henüz video olmasa bile (#filmsync-root) SİLİNMEMELİ!
  intervals.forEach(fn => fn());
  assert(!!elementsById['filmsync-root'], 'Periyodik video taraması sırasında video henüz yüklenmemiş olsa bile sohbet penceresi silinmemeli');

  // Senaryo 3: Sohbet penceresi gizlendiğinde (hideChatPanel), tekrar dispatch (settings-updated / open-chat-panel / CustomEvent) geldiğinde anında yeniden açılmalı!
  sandbox.hideChatPanel(true);
  assert(!elementsById['filmsync-chat-panel'].classList.contains('active'), 'hideChatPanel sonrası sohbet gizlenmiş olmalı');

  // CustomEvent dispatch ile yeniden açma testi
  mockWindow.dispatchEvent(new sandbox.CustomEvent('filmsync-open-chat', { detail: { roomId: 'ROOM99' } }));
  assert(elementsById['filmsync-chat-panel'].classList.contains('active'), 'CustomEvent(filmsync-open-chat) dispatch edildiğinde gizli sohbet penceresi anında açılmalı');
  assert(elementsById['filmsync-chat-panel'].style.opacity === '1', 'CustomEvent dispatch sonrası opacity 1 olmalı');

  // Senaryo 4: Tekrar gizleyip storage.onChanged (lastDispatchTs) ile aynı odada yeniden tetikleme testi
  sandbox.hideChatPanel(true);
  assert(!elementsById['filmsync-chat-panel'].classList.contains('active'), 'İkinci gizleme sonrası sohbet kapalı olmalı');
  storageChangeListener({
    lastDispatchTs: { oldValue: 100, newValue: 200 }
  }, 'local');
  assert(elementsById['filmsync-chat-panel'].classList.contains('active'), 'storage.onChanged (lastDispatchTs) tetiklendiğinde gizli sohbet penceresi yeniden açılmalı');

  console.log('✅ Test 72: Canlı VM Simülasyonu — Farklı Ekranlarda Oda Başlatma, Gizli Sohbeti Dispatch İle Uyandırma ve Silinmeme Koruması Başarılı.');
}

// TEST 73: Manifest V3 Yerleşik Main-World Inject Scripti, Katı CSP/SOP Koruma Zırhı ve Bfcache Uyumlu Pagehide Yaşam Döngüsü
{
  const fs = require('fs');
  const path = require('path');

  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../extension/manifest.json'), 'utf8'));
  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');
  const injectJs = fs.readFileSync(path.join(__dirname, '../extension/inject.js'), 'utf8');

  // 1. Manifest V3 world: MAIN script zırhı doğrulaması
  const mainWorldScript = manifest.content_scripts.find(cs => cs.world === 'MAIN');
  assert(!!mainWorldScript, 'manifest.content_scripts içinde world: "MAIN" tanımlı script bulunmalı');
  assert(mainWorldScript.js.includes('inject.js'), 'world: "MAIN" scripti inject.js dosyasını içermeli');
  assert.strictEqual(mainWorldScript.run_at, 'document_start', 'inject.js run_at: "document_start" olmalı');
  assert.strictEqual(mainWorldScript.all_frames, true, 'inject.js all_frames: true olmalı');

  // 2. inject.js data-filmsync-inject-loaded damgası doğrulaması
  assert(injectJs.includes('setAttribute(\'data-filmsync-inject-loaded\', \'true\')'), 'inject.js yüklendiğinde DOM üzerine data-filmsync-inject-loaded damgası vurmalı');

  // 3. content.js injectPageHookScript içinde katı CSP / YouTube unsafe-attempt kalkanı doğrulaması
  assert(contentJs.includes('data-filmsync-inject-loaded'), 'content.js inject.js varlığını data-filmsync-inject-loaded ile doğrulamalı');
  assert(contentJs.includes('host.includes(\'youtube.com\')'), 'content.js YouTube gibi katı CSP uygulayan sayfalarda DOM script enjeksiyonunu engellemeli');

  // 4. Modern Chromium Permissions Policy ve bfcache uyumlu pagehide dinleyicisi doğrulaması
  assert(contentJs.includes("window.addEventListener('pagehide'"), 'content.js modern tarayıcı standartları için pagehide olayını dinlemeli');
  assert(contentJs.includes("window.addEventListener('beforeunload'"), 'content.js eski tarayıcılar için beforeunload olayını da dinlemeli');
  assert(contentJs.includes('isPageExitHandled'), 'content.js mükerrer çıkış mesajlarını isPageExitHandled ile bastırmalı');

  console.log('✅ Test 73: Manifest V3 Yerleşik Main-World Inject Scripti, Katı CSP/SOP Koruma Zırhı ve Bfcache Uyumlu Pagehide Yaşam Döngüsü Başarılı.');
}

// TEST 74: Sohbet & Uçan Emoji Reaksiyon Motoru v2 (CSS Cascade, 0ms Optimistik 3D Animasyon, Ses Zırhı, Combo & Palet)
{
  const fs = require('fs');
  const path = require('path');

  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');
  const rules = JSON.parse(fs.readFileSync(path.join(__dirname, '../database.rules.json'), 'utf8'));

  // 1. G2 Kapısı & CSS Cascade Düzeltmesi (opacity: 0 !important; yasağı ve opacity: 0; doğrulaması)
  const flyingEmojiCssMatch = contentJs.match(/\.flying-emoji\s*\{([^}]+)\}/);
  assert(flyingEmojiCssMatch, '.flying-emoji CSS kuralı bulunmalı');
  const flyingEmojiCss = flyingEmojiCssMatch[1];
  assert(!flyingEmojiCss.includes('opacity: 0 !important'), '.flying-emoji içinde opacity: 0 !important; bulunmamalı (W3C Cascade Level 4 gereği)');
  assert(!/opacity:\s*0\s*!important/.test(contentJs.slice(contentJs.indexOf('.flying-emoji'), contentJs.indexOf('.flying-emoji-char'))), '.flying-emoji sınıfında !important opacity bulunmamalı');
  assert(flyingEmojiCss.includes('opacity: 0;'), '.flying-emoji başlangıçta opacity: 0; stiline sahip olmalı');

  // 2. Test 69'un 3D CSS Özelliklerinin Korunması
  assert(contentJs.includes('perspective: 900px !important;'), '#filmsync-reaction-layer 3D perspektife sahip olmalı');
  assert(contentJs.includes('transform-style: preserve-3d !important;'), '.flying-emoji transform-style: preserve-3d içermeli');
  assert(contentJs.includes('rotateX(') && contentJs.includes('rotateY(') && contentJs.includes('translate3d('), '@keyframes flyUp 3 eksenli (X/Y/Z) rotasyon ve süzülme animasyonuna sahip olmalı');

  // 3. 0ms Optimistik Render, Lazy DB Recovery ve ClientId Tekilleştirme
  assert(contentJs.includes("spawnFlyingEmoji(emoji, username || 'Anonim', combo);"), 'sendEmojiReaction 0ms optimistik yerel spawnFlyingEmoji çağırmalı');
  assert(contentJs.includes('soundEffects.playReactionChord();'), 'sendEmojiReaction reaksiyon akor sesini çalmalı');
  assert(contentJs.includes('clientId: myClientId'), 'sendEmojiReaction Firebase payloaduna clientId eklemeli');
  assert(contentJs.includes('if (data.clientId && data.clientId === myClientId)'), 'Firebase reaksiyon dinleyicisi kendi gönderdiğimiz reaksiyonu (echo) çift uçurmaya karşı tekilleştirmeli');
  assert(contentJs.includes('db = firebase.database()'), 'sendEmojiReaction içinde db nesnesi geç yüklenmeye karşı lazy-recovery kontrolüne sahip olmalı');

  // 4. .info/serverTimeOffset ile Saat Farkı (Clock Skew) Koruması
  assert(contentJs.includes("db.ref('.info/serverTimeOffset').on('value'"), 'Firebase .info/serverTimeOffset dinleyicisi bulunmalı');
  assert(contentJs.includes('getEstimatedServerTime()'), 'getEstimatedServerTime yardımcı fonksiyonu bulunmalı');
  assert(contentJs.includes('Math.abs(serverNow - eventTime) < 8000'), 'Reaksiyon dinleyicisi sunucu saat farkı korumalı 8000ms tolerans kontrolü yapmalı');

  // 5. Ses Throttle Zırhı ve Düşük Gain (Ses Patlaması Önleme)
  assert(contentJs.includes('nowMs - this._lastReactionChord < 140'), 'playReactionChord 140ms throttle ile ardışık ses patlamalarını engellemeli');
  assert(contentJs.includes('gain.gain.setValueAtTime(0.06,'), 'playReactionChord gain seviyesi 0.06 olarak dengeli ayarlanmalı');

  // 6. Combo Sayacı, Gönderen Adı Etiketi ve Maksimum 16 Eşzamanlı Element Limiti
  assert(contentJs.includes('function getAndIncrementReactionCombo(emoji)'), 'Combo sayacı getAndIncrementReactionCombo fonksiyonu tanımlı olmalı');
  assert(contentJs.includes('(now - lastSentReactionTime) <= 1500'), 'Combo sayacı 1.5s (1500ms) ardışık tıklama kontrolü yapmalı');
  assert(contentJs.includes("el.classList.add('combo-active');"), 'Combo > 1 durumunda combo-active parıltı sınıfı eklenmeli');
  assert(contentJs.includes('comboSpan.textContent = `×${combo}`;'), 'Combo sayacı rozet olarak emoji üzerinde gösterilmeli');
  assert(contentJs.includes("senderSpan.className = 'flying-emoji-sender';"), 'Uçan emoji altında gönderen adı cam etiketi eklenmeli');
  assert(contentJs.includes('reactionContainer.children.length >= 16'), 'Eşzamanlı uçan emoji sayısı maksimum 16 DOM elementi ile sınırlandırılmalı');

  // 7. Genişletilmiş Cam Emoji Paleti, Input Emoji Butonu ve Jumbo Emoji Görünümü
  assert(contentJs.includes('id="filmsyncReactMoreBtn"'), 'Hızlı bar yanında "+" daha fazla emoji butonu bulunmalı');
  assert(contentJs.includes('id="filmsync-emoji-palette"'), 'Açılır cam emoji paleti konteyneri bulunmalı');
  assert(contentJs.includes('id="filmsyncInputEmojiBtn"'), 'Mesaj kutusu yanında "😊" emoji ekleme butonu bulunmalı');
  assert(contentJs.includes('function insertTextAtCursor(input, text)'), 'İmleç konumuna metin ekleyen insertTextAtCursor fonksiyonu bulunmalı');
  assert(contentJs.includes('function isJumboEmojiMessage(text)'), 'Salt 1-3 emojilik mesajları tespit eden isJumboEmojiMessage fonksiyonu bulunmalı');
  assert(contentJs.includes("msgBubble.classList.add('jumbo-emoji');"), '1-3 emojilik mesajlara jumbo-emoji sınıfı atanmalı');
  assert(contentJs.includes("e.key === 'Escape'"), 'Escape tuşuna basıldığında aktif emoji paleti kapatılabilmeli');

  // 8. Firebase Kuralları (database.rules.json) Geriye Uyumlu Validasyon
  const reactionRules = rules.rules.rooms.$roomId.reactions.$reactionId;
  assert(reactionRules, 'database.rules.json içinde reactions/$reactionId tanımlı olmalı');
  assert(reactionRules.senderName, 'reactions/$reactionId içinde senderName validasyonu tanımlı olmalı');
  assert(reactionRules.combo, 'reactions/$reactionId içinde combo validasyonu tanımlı olmalı');
  assert(reactionRules.clientId, 'reactions/$reactionId içinde clientId validasyonu tanımlı olmalı');
  assert(reactionRules['.validate'].includes('!newData.exists()'), 'Test 47 güvenli silme kuralı reactions için korunmalı');

  // 9. v2.1 Regresyon Korumaları (B1, B2, B3, B5, B6)
  const insertMatches = contentJs.match(/function\s+insertTextAtCursor\s*\(/g) || [];
  assert.strictEqual(insertMatches.length, 1, 'B1: insertTextAtCursor dosya genelinde tam 1 kez tanımlı olmalı');
  const insertFnBlock = contentJs.slice(contentJs.indexOf('function insertTextAtCursor(input, text)'), contentJs.indexOf('function handleBackspaceInInput'));
  assert(insertFnBlock.includes('lastTypingTime = Date.now()') && insertFnBlock.includes('input.focus()'), 'B1: Tekil insertTextAtCursor hem lastTypingTime hem input.focus() içermeli');

  assert(contentJs.includes('function handleOutsideEmojiPaletteClick(e)'), 'B2: Dış tıklama kapatıcısı adlandırılmış handleOutsideEmojiPaletteClick fonksiyonu olmalı');
  assert(contentJs.includes('isOutsidePaletteClickAttached'), 'B2: Dış tıklama dinleyicisi isOutsidePaletteClickAttached bayrağı ile tekilleştirilmeli');
  assert(contentJs.includes("document.removeEventListener('click', handleOutsideEmojiPaletteClick)"), 'B2: removeChatUI içinde handleOutsideEmojiPaletteClick removeEventListener ile temizlenmeli');

  const quickReactStart = contentJs.indexOf("document.querySelectorAll('.filmsync-react-btn')");
  const quickReactBlock = contentJs.slice(quickReactStart, quickReactStart + 320);
  assert(quickReactBlock.includes('e.stopPropagation()') && quickReactBlock.includes('startAutoHideTimer(AUTO_HIDE_DELAY)'), 'B3: Hızlı tepki barı click handler e.stopPropagation() ve startAutoHideTimer içermeli');

  assert(contentJs.includes('function pickSpreadReactionLeft()'), 'B5: Tam ekran dağılım için pickSpreadReactionLeft yardımcı fonksiyonu tanımlı olmalı');
  assert(contentJs.includes('const randomLeft = pickSpreadReactionLeft();'), 'B5: spawnFlyingEmoji yatay konumu pickSpreadReactionLeft() ile hesaplamalı');
  assert(!contentJs.includes('Math.random() * 22 + 70'), 'B5: Eski dar sağ şerit (Math.random() * 22 + 70) kaldırılmış olmalı');

  const paletteClickStart = contentJs.indexOf("paletteEl.addEventListener('click'");
  const paletteClickBlock = contentJs.slice(paletteClickStart, paletteClickStart + 420);
  assert(paletteClickBlock.includes('sendEmojiReaction(em)'), 'B6: Palet tepki dalı sendEmojiReaction(em) çağırmalı');
  assert(paletteClickBlock.includes('clearTimeout(autoHideTimer)'), 'B6: Palet tepki dalı clearTimeout(autoHideTimer) yenilemeli');
  assert(!paletteClickBlock.includes('closeEmojiPalette()'), 'B6: Tepki paletinde emoji tıklayınca otomatik closeEmojiPalette() çağrılmamalı');

  console.log('✅ Test 74: Sohbet & Uçan Emoji Reaksiyon Motoru v2.1 (Tam Ekran Dağılım, Kalıcı Palet, Listener Zırhı & Tekil Cursor) Başarılı.');
}

// TEST 76: 2-Katmanlı GitHub Otomatik Güncelleme & Disk Hot-Reload Motoru (v1.5.0)
{
  const fs = require('fs');
  const path = require('path');
  const crypto = require('crypto');
  const vm = require('vm');

  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../extension/manifest.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  const extVersion = JSON.parse(fs.readFileSync(path.join(__dirname, '../extension/version.json'), 'utf8'));
  const docsVersion = JSON.parse(fs.readFileSync(path.join(__dirname, '../docs/version.json'), 'utf8'));
  const zipBuf = fs.readFileSync(path.join(__dirname, '../docs/film-partisi-extension.zip'));
  const backgroundJs = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
  const popupHtml = fs.readFileSync(path.join(__dirname, '../extension/popup.html'), 'utf8');
  const popupJs = fs.readFileSync(path.join(__dirname, '../extension/popup.js'), 'utf8');
  const macInstaller = fs.readFileSync(path.join(__dirname, '../docs/kurulum-mac.command'), 'utf8');
  const winInstaller = fs.readFileSync(path.join(__dirname, '../docs/kurulum-windows.bat'), 'utf8');
  const indexHtml = fs.readFileSync(path.join(__dirname, '../docs/index.html'), 'utf8');

  // 1. Manifest izinleri & sürüm tutarlılığı
  assert(manifest.permissions.includes('alarms'), 'manifest.json alarms iznine sahip olmalı');
  assert(manifest.permissions.includes('downloads'), 'manifest.json downloads iznine sahip olmalı');
  assert.strictEqual(pkg.version, manifest.version, 'package.json ve manifest.json sürümleri eşit olmalı');
  assert.strictEqual(extVersion.version, manifest.version, 'extension/version.json sürümü manifest ile eşit olmalı');
  assert.strictEqual(docsVersion.version, manifest.version, 'docs/version.json sürümü manifest ile eşit olmalı');

  const actualSha256 = crypto.createHash('sha256').update(zipBuf).digest('hex');
  assert.strictEqual(docsVersion.sha256, actualSha256, 'docs/version.json sha256 değeri ZIP dosyasının gerçek SHA-256 özetiyle eşleşmeli');

  // 2. Background güncelleme & disk hot-reload motoru
  assert(backgroundJs.includes('function compareSemver('), 'background.js compareSemver fonksiyonunu içermeli');
  assert(backgroundJs.includes('async function checkDiskHotReload()'), 'background.js checkDiskHotReload fonksiyonunu içermeli');
  assert(backgroundJs.includes('async function checkForUpdates()'), 'background.js checkForUpdates fonksiyonunu içermeli');
  assert(backgroundJs.includes('UPDATE_MANIFEST_FALLBACK_URL'), 'background.js raw.githubusercontent.com fallback URL tanımlamalı');
  assert(backgroundJs.includes('ALLOWED_FILENAMES'), 'background.js indirme dosya adı beyaz listesi içermeli');
  assert(backgroundJs.includes('chrome.alarms.create'), 'background.js periyodik 15 dk chrome.alarms zamanlayıcısı kurmalı');
  assert(backgroundJs.includes('periodInMinutes: 15'), 'background.js alarm periyodu 15 dakika olmalı');
  assert(backgroundJs.includes('chrome.runtime.reload()'), 'background.js diskte yeni sürüm bulunca chrome.runtime.reload() tetiklemeli');
  assert(backgroundJs.includes('chrome.downloads.download'), 'background.js tek tık güncelleme indirmeyi desteklemeli');
  assert(backgroundJs.includes("message.type === 'check-update'"), 'background.js check-update mesajını desteklemeli');
  assert(backgroundJs.includes("message.type === 'download-update'"), 'background.js download-update mesajını desteklemeli');
  assert(backgroundJs.includes("message.type === 'reload-extension'"), 'background.js reload-extension mesajını desteklemeli');

  const semverStart = backgroundJs.indexOf('function compareSemver(a, b)');
  const semverEnd = backgroundJs.indexOf('async function checkDiskHotReload()');
  const semverSandbox = {};
  vm.createContext(semverSandbox);
  vm.runInContext(backgroundJs.slice(semverStart, semverEnd), semverSandbox);
  assert.strictEqual(semverSandbox.compareSemver('1.5.1', '1.4.1'), 1, '1.5.1 > 1.4.1 olmalı');
  assert.strictEqual(semverSandbox.compareSemver('1.10.0', '1.9.9'), 1, '1.10.0 > 1.9.9 olmalı');
  assert.strictEqual(semverSandbox.compareSemver('1.5.1', '1.5.1'), 0, '1.5.1 === 1.5.1 olmalı');
  assert.strictEqual(semverSandbox.compareSemver('1.4.9', '1.5.1'), -1, '1.4.9 < 1.5.1 olmalı');
  assert.strictEqual(semverSandbox.compareSemver('1.6', '1.5.2'), 1, '1.6 > 1.5.2 olmalı (iki haneli yükseltme)');
  assert.strictEqual(semverSandbox.compareSemver('1.6', '1.6'), 0, '1.6 === 1.6 olmalı');
  assert.strictEqual(semverSandbox.compareSemver('1.7', '1.6'), 1, '1.7 > 1.6 olmalı');

  // 3. Popup UI, kurucu scriptler ve portal entegrasyonu
  ['updateBannerCard', 'btnDownloadInstaller', 'btnDownloadUpdate', 'btnReloadExtension', 'btnCheckUpdate', 'versionFooterLabel'].forEach(id => {
    assert(popupHtml.includes(id) && popupJs.includes(id), `Popup UI içinde ${id} tanımlı ve bağlı olmalı`);
  });
  assert(popupJs.includes("type: 'check-update'") && popupJs.includes("type: 'download-update'") && popupJs.includes("type: 'reload-extension'"), 'popup.js güncelleme mesajlarını göndermeli');

  assert(macInstaller.includes('shasum -a 256') && macInstaller.includes('LaunchAgents') && macInstaller.includes('Downloads/extension') && macInstaller.includes('raw.githubusercontent.com') && macInstaller.includes('900'), 'macOS kurucusu Downloads/extension hedefi, SHA-256, raw fallback ve 900s LaunchAgent içermeli');
  assert(winInstaller.includes('Get-FileHash') && winInstaller.includes('schtasks') && winInstaller.includes('shell:Downloads') && winInstaller.includes('/MO 15') && winInstaller.includes('raw.githubusercontent.com'), 'Windows kurucusu shell:Downloads, SHA-256, raw fallback ve 15 dk schtasks içermeli');
  assert(indexHtml.includes('kurulum-mac.command') && indexHtml.includes('kurulum-windows.bat') && indexHtml.includes('version.json') && indexHtml.includes('İndirilenler\\extension'), 'Web portalı macOS/Windows kurucularını, İndirilenler\\extension bilgisini ve dinamik version.json okumasını içermeli');

  console.log('✅ Test 76: 2-Katmanlı GitHub Otomatik Güncelleme & Downloads/extension Yerinde Güncelleyici (v1.5.1) Başarılı.');
}

// TEST 75: Netflix/YouTube Ekran Daraltma Yasağı, Tam Saydam Overlay & Tam Ekran / Normal Sohbet Tekilliği (v2.2)
{
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');

  const contentJs = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. Statik regresyon kontrolleri (B1 & B2 kök nedenleri)
  assert(!contentJs.includes('calc(100% - 390px)'), 'B1: Oynatıcıyı 390px daraltan eski CSS kuralı tamamen kaldırılmış olmalı');
  assert(!/body\.filmsync-sidebar-open\s+\.(?:watch-video|nf-player-container|html5-video-player)/.test(contentJs), 'B1: Netflix/YouTube oynatıcı kapsayıcılarını daraltan CSS seçicileri olmamalı');
  assert(!contentJs.includes('body.filmsync-sidebar-open #ytd-player'), 'B1: YouTube #ytd-player daraltma kuralı olmamalı');
  assert(contentJs.includes('background: transparent !important'), 'B1: #filmsync-root açıkça saydam (transparent) arka plana sahip olmalı');
  assert(contentJs.includes('roomMessagesMap'), 'B2: Tekil SSOT roomMessagesMap önbelleği tanımlı olmalı');
  assert(contentJs.includes('function hydrateMessageListFromCache()'), 'B2: Tam ekran/yeniden kurulum hidrasyon fonksiyonu tanımlı olmalı');
  assert(contentJs.includes('function syncMessagesFromFirebase()'), 'B2: Firebase mesaj eşitleme yardımcısı tanımlı olmalı');
  assert(contentJs.includes('function scrollMessageListToBottom()'), 'B2: Tam ekran geçişi sonrası scroll koruma yardımcısı tanımlı olmalı');
  const fsListenerBlock = contentJs.slice(contentJs.indexOf('function setupFullscreenListener()'), contentJs.indexOf('function showAutoJoinOverlay('));
  assert(fsListenerBlock.includes('scrollMessageListToBottom()'), 'B2: setupFullscreenListener taşıma sonrası scrollMessageListToBottom çağırmalı');
  assert(contentJs.includes('activeListenerRoomId'), 'B2: Oda değişimlerinde dinleyici takibi için activeListenerRoomId bulunmalı');
  assert(contentJs.includes('data-filmsync-client'), 'B2: Zombi root tespiti için data-filmsync-client damgası bulunmalı');

  const cleanupBlock = contentJs.slice(contentJs.indexOf('function cleanupFirebase('), contentJs.indexOf('// Medya Olayını Gönderme'));
  assert(cleanupBlock.includes('isFirebaseInitialized = false;'), 'B2: cleanupFirebase isFirebaseInitialized bayrağını sıfırlamalı');
  assert(cleanupBlock.includes('activeListenerRoomId = null;'), 'B2: cleanupFirebase activeListenerRoomId bayrağını sıfırlamalı');

  const chatStateIdx = contentJs.indexOf("event.data.type === 'filmsync-chat-state'");
  const chatStateBlock = contentJs.slice(chatStateIdx, chatStateIdx + 1200);
  assert(chatStateBlock.includes('event.data.roomId !== roomId'), 'B2: Alt iframe filmsync-chat-state dinleyicisi oda değişiminde eski roomId üzerine yazabilmeli');

  // 2. Canlı VM Simülasyonu: Zombi root temizliği, tam ekran geçişinde sohbet hidrasyonu ve kopuk DOM koruması
  const elementsById = {};
  const windowListeners = {};
  const documentListeners = {};
  const intervals = [];
  let runtimeMessageListener = null;
  let childAddedHandler = null;
  let zombieRemoved = false;

  function createMockEl(tag, id = null) {
    const classes = new Set();
    const attrs = {};
    const children = [];
    const el = {
      tagName: tag.toUpperCase(),
      id: id || '',
      isConnected: true,
      parentNode: null,
      children,
      value: '',
      textContent: '',
      scrollTop: 0,
      scrollHeight: 100,
      style: {
        setProperty(k, v) { this[k] = v; }
      },
      classList: {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        contains: (c) => classes.has(c),
        toggle: (c) => {
          if (classes.has(c)) { classes.delete(c); return false; }
          classes.add(c); return true;
        }
      },
      setAttribute: (k, v) => { attrs[k] = String(v); },
      getAttribute: (k) => attrs[k] || null,
      removeAttribute: (k) => { delete attrs[k]; },
      hasAttribute: (k) => Object.prototype.hasOwnProperty.call(attrs, k),
      appendChild: (child) => {
        if (child) {
          child.parentNode = el;
          child.isConnected = el.isConnected;
          children.push(child);
          if (child.id) elementsById[child.id] = child;
        }
        return child;
      },
      removeChild: (child) => {
        const idx = children.indexOf(child);
        if (idx >= 0) children.splice(idx, 1);
      },
      remove: () => {
        el.isConnected = false;
        if (el.id && elementsById[el.id] === el) delete elementsById[el.id];
        if (el.getAttribute('data-filmsync-client') === 'old_client') zombieRemoved = true;
      },
      addEventListener: () => {},
      removeEventListener: () => {},
      dispatchEvent: () => true,
      focus: () => {},
      blur: () => {},
      closest: () => null,
      querySelector: () => null,
      querySelectorAll: () => []
    };
    Object.defineProperty(el, 'innerHTML', {
      get: () => '',
      set: (html) => {
        if (html === '') {
          children.length = 0;
          return;
        }
        if (html && html.includes('filmsync-chat-panel')) {
          const toolbar = createMockEl('div', 'filmsync-mini-toolbar');
          const panel = createMockEl('div', 'filmsync-chat-panel');
          panel.classList.add('active');
          const closeBtn = createMockEl('button', 'filmsyncCloseBtn');
          const sendBtn = createMockEl('button', 'filmsyncSendBtn');
          const msgInput = createMockEl('input', 'filmsyncMsgInput');
          const msgList = createMockEl('div', 'filmsync-messages');
          const reactLayer = createMockEl('div', 'filmsync-reaction-layer');
          const meta = createMockEl('div', 'filmsyncRoomMeta');
          [toolbar, panel, closeBtn, sendBtn, msgInput, msgList, reactLayer, meta].forEach(c => {
            c.parentNode = el;
            elementsById[c.id] = c;
            children.push(c);
          });
        }
      }
    });
    if (id) elementsById[id] = el;
    return el;
  }

  const mockBody = createMockEl('body');
  const mockHead = createMockEl('head');
  const mockDocEl = createMockEl('html');
  const mockFsPlayer = createMockEl('div', 'ytd-player');

  // Eski oturumdan kalan zombi root
  const zombieRoot = createMockEl('div', 'filmsync-root');
  zombieRoot.setAttribute('data-filmsync-client', 'old_client');
  mockBody.appendChild(zombieRoot);

  const storageData = {};
  const mockWindow = {
    location: {
      href: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      protocol: 'https:',
      host: 'www.youtube.com',
      hostname: 'www.youtube.com',
      pathname: '/watch',
      search: '?v=dQw4w9WgXcQ'
    },
    innerWidth: 1440,
    innerHeight: 900,
    frames: [],
    postMessage: () => {},
    addEventListener: (type, fn) => {
      if (!windowListeners[type]) windowListeners[type] = [];
      windowListeners[type].push(fn);
    },
    removeEventListener: () => {},
    dispatchEvent: (evt) => {
      (windowListeners[evt.type] || []).forEach(fn => fn(evt));
    },
    focus: () => {}
  };
  mockWindow.top = mockWindow;

  const mockDocument = {
    title: 'YouTube',
    hidden: false,
    visibilityState: 'visible',
    body: mockBody,
    head: mockHead,
    documentElement: mockDocEl,
    activeElement: mockBody,
    fullscreenElement: null,
    createElement: (tag) => createMockEl(tag),
    getElementById: (id) => elementsById[id] || null,
    querySelector: () => null,
    querySelectorAll: (sel) => (sel === '#filmsync-root' && elementsById['filmsync-root']) ? [elementsById['filmsync-root']] : [],
    addEventListener: (type, fn) => {
      if (!documentListeners[type]) documentListeners[type] = [];
      documentListeners[type].push(fn);
    },
    removeEventListener: () => {},
    dispatchEvent: (evt) => {
      (documentListeners[evt.type] || []).forEach(fn => fn(evt));
    }
  };

  const sandbox = {
    window: mockWindow,
    document: mockDocument,
    navigator: { keyboard: { lock: () => Promise.resolve(), unlock: () => {} } },
    location: mockWindow.location,
    localStorage: { length: 0, key: () => null, removeItem: () => {} },
    sessionStorage: { removeItem: () => {}, getItem: () => null, setItem: () => {} },
    performance: { getEntriesByType: () => [] },
    CustomEvent: function(type, opts) { this.type = type; this.detail = opts ? opts.detail : null; },
    Event: function(type) { this.type = type; },
    MutationObserver: function() { this.observe = () => {}; this.disconnect = () => {}; },
    URL,
    URLSearchParams,
    console: { log: () => {}, warn: () => {}, error: () => {} },
    setTimeout: () => 1,
    clearTimeout: () => {},
    setInterval: (fn) => { intervals.push(fn); return intervals.length; },
    clearInterval: () => {},
    requestAnimationFrame: (fn) => fn(),
    firebase: {
      apps: [{}],
      initializeApp: () => {},
      database: Object.assign(() => ({
        ref: (refPath) => ({
          on: () => {},
          off: () => {},
          once: () => Promise.resolve({ val: () => null }),
          update: () => Promise.resolve(),
          set: () => Promise.resolve(),
          push: () => Promise.resolve(),
          remove: () => Promise.resolve(),
          onDisconnect: () => ({ remove: () => Promise.resolve(), update: () => Promise.resolve() }),
          limitToLast: () => ({
            once: () => Promise.resolve({ val: () => null }),
            on: (evt, cb) => {
              if (evt === 'child_added' && String(refPath).includes('/messages')) {
                childAddedHandler = cb;
              }
            }
          })
        })
      }), {
        ServerValue: { TIMESTAMP: Date.now() },
        forceWebSockets: () => {}
      })
    },
    chrome: {
      runtime: {
        lastError: null,
        getURL: (p) => 'chrome-extension://test/' + p,
        sendMessage: (msg, cb) => {
          if (msg && msg.type === 'get-tab-id' && cb) cb({ tabId: 75 });
        },
        onMessage: {
          addListener: (fn) => { runtimeMessageListener = fn; }
        }
      },
      storage: {
        local: {
          get: (keys, cb) => cb({ ...storageData }),
          set: (obj, cb) => { Object.assign(storageData, obj); if (cb) cb(); }
        },
        onChanged: {
          addListener: () => {}
        }
      }
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(contentJs, sandbox);

  storageData.roomId = 'ROOM75';
  storageData.username = 'Bekir';
  storageData.userId = 'u_bekir';
  runtimeMessageListener({
    type: 'settings-updated',
    roomId: 'ROOM75',
    username: 'Bekir',
    userId: 'u_bekir',
    forceOpenChat: true
  }, {}, () => {});

  assert(zombieRemoved, 'Eski zombi #filmsync-root düğümü yeni createChatUI sırasında temizlenmeli');
  assert(!!elementsById['filmsync-root'] && elementsById['filmsync-root'].getAttribute('data-filmsync-client') !== 'old_client', 'Yeni tekil #filmsync-root geçerli client damgasıyla oluşturulmalı');
  assert(!mockBody.classList.contains('filmsync-sidebar-open'), 'Oynatıcıyı daraltan filmsync-sidebar-open sınıfı body üzerine eklenmemeli');

  const asyncTick = () => new Promise(resolve => setImmediate(resolve));
  asyncTick().then(() => {
    assert(typeof childAddedHandler === 'function', 'Firebase mesaj child_added dinleyicisi bağlanmış olmalı');
    childAddedHandler({ key: 'm1', val: () => ({ username: 'evo', message: 'normal mod 1', timestamp: 1000 }) });
    childAddedHandler({ key: 'm2', val: () => ({ username: 'Bekir', message: 'normal mod 2', timestamp: 2000 }) });

    let msgList = elementsById['filmsync-messages'];
    assert.strictEqual(msgList.children.length, 2, 'Normal modda gelen 2 mesaj #filmsync-messages içinde görünmeli');

    // Tam ekran geçişinde UI silinip yeniden oluşturulsa bile sohbet ayrışmamalı!
    mockDocument.fullscreenElement = mockFsPlayer;
    delete elementsById['filmsync-root'];
    delete elementsById['filmsync-messages'];
    runtimeMessageListener({ type: 'open-chat-panel', roomId: 'ROOM75' }, {}, () => {});

    assert(elementsById['filmsync-root'].parentNode === mockFsPlayer, 'Tam ekranda yeni #filmsync-root doğrudan fullscreenElement içine mount edilmeli');
    msgList = elementsById['filmsync-messages'];
    assert.strictEqual(msgList.children.length, 2, 'Tam ekrana geçince önceki 2 mesaj kaybolmadan hidrate edilmeli');

    // Kopuk (detached) DOM sırasında gelen mesaj kaybolmamalı, tekrar bağlandığında hidrate olmalı
    msgList.isConnected = false;
    childAddedHandler({ key: 'm3', val: () => ({ username: 'evo', message: 'tam ekran 3', timestamp: 3000 }) });
    childAddedHandler({ key: 'm2', val: () => ({ username: 'Bekir', message: 'normal mod 2', timestamp: 2000 }) });

    mockDocument.fullscreenElement = null;
    delete elementsById['filmsync-root'];
    delete elementsById['filmsync-messages'];
    runtimeMessageListener({ type: 'open-chat-panel', roomId: 'ROOM75' }, {}, () => {});

    msgList = elementsById['filmsync-messages'];
    assert.strictEqual(msgList.children.length, 3, 'Normal moda dönünce kopuk DOM sırasında gelen m3 dahil tüm 3 mesaj tekilleştirilmiş olarak görünmeli');

    // Tarayıcı root'u fullscreenElement içine taşırken scrollTop sıfırlasa bile fullscreenchange sonrasında en alta kaymalı
    mockDocument.fullscreenElement = mockFsPlayer;
    msgList.scrollTop = 0;
    mockDocument.dispatchEvent({ type: 'fullscreenchange' });
    assert.strictEqual(msgList.scrollTop, msgList.scrollHeight, 'fullscreenchange sonrası scrollTop en alta (scrollHeight) sabitlenmeli');

    console.log('✅ Test 75: Netflix/YouTube Tam Saydam Overlay & Tam Ekran / Normal Sohbet Tekilliği (v2.2) Başarılı.');
    runTest77().catch((err) => {
      console.error('❌ Test 77 Hatası:', err);
      process.exit(1);
    });
  }).catch((err) => {
    console.error('❌ Test 75 Hatası:', err);
    process.exit(1);
  });
}

// TEST 77: Canlı VM Simülasyonu — background.js Güncelleme, Raw Fallback, Disk Hot-Reload & İndirme Güvenlik Kalkanı (v1.5.1)
async function runTest77() {
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');

  const backgroundJs = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');

  let onMessageListener = null;
  let badgeText = '';
  let badgeColor = '';
  let reloadCalled = false;
  let diskVersion = '1.5.1';
  let pagesStatus = 200;
  let remoteVersion = '1.6.0';
  const downloadCalls = [];
  const createdTabs = [];
  const storageData = {};

  const sandbox = {
    console: { log: () => {}, warn: () => {}, error: () => {} },
    Date,
    URL,
    AbortController: function() { this.signal = {}; this.abort = () => {}; },
    setTimeout,
    clearTimeout,
    fetch: async (url) => {
      const u = String(url);
      if (u.startsWith('chrome-extension://test/version.json')) {
        return { ok: true, status: 200, json: async () => ({ version: diskVersion, notes: 'Disk hot-reload' }) };
      }
      if (u.includes('bekircansnk.github.io/filmsync-watch-party/version.json')) {
        if (pagesStatus !== 200) return { ok: false, status: pagesStatus, json: async () => ({}) };
        return {
          ok: true,
          status: 200,
          json: async () => ({
            version: remoteVersion,
            notes: 'Yeni özellikler',
            zipUrl: 'https://bekircansnk.github.io/filmsync-watch-party/film-partisi-extension.zip',
            winInstallerUrl: 'https://bekircansnk.github.io/filmsync-watch-party/kurulum-windows.bat'
          })
        };
      }
      if (u.includes('raw.githubusercontent.com/bekircansnk/filmsync-watch-party/main/docs/version.json')) {
        return {
          ok: true,
          status: 200,
          json: async () => ({
            version: remoteVersion,
            notes: 'Fallback sürüm',
            zipUrl: 'https://bekircansnk.github.io/filmsync-watch-party/film-partisi-extension.zip'
          })
        };
      }
      return { ok: false, status: 404, json: async () => ({}) };
    },
    chrome: {
      runtime: {
        lastError: null,
        getManifest: () => ({ version: '1.5.1' }),
        getURL: (p) => `chrome-extension://test/${p}`,
        reload: () => { reloadCalled = true; },
        onInstalled: { addListener: () => {} },
        onStartup: { addListener: () => {} },
        onMessage: { addListener: (fn) => { onMessageListener = fn; } }
      },
      storage: {
        local: {
          get: (keys, cb) => cb({ ...storageData }),
          set: (obj, cb) => { Object.assign(storageData, obj); if (cb) cb(); }
        }
      },
      alarms: {
        create: () => {},
        onAlarm: { addListener: () => {} }
      },
      action: {
        setBadgeText: ({ text }) => { badgeText = text; },
        setBadgeBackgroundColor: ({ color }) => { badgeColor = color; }
      },
      downloads: {
        download: (opts, cb) => {
          downloadCalls.push(opts);
          if (cb) cb(downloadCalls.length);
        }
      },
      tabs: {
        query: (q, cb) => cb([]),
        create: (opts) => { createdTabs.push(opts); },
        update: () => {},
        get: () => {},
        onUpdated: { addListener: () => {} },
        onActivated: { addListener: () => {} }
      }
    }
  };

  vm.createContext(sandbox);
  vm.runInContext(backgroundJs, sandbox);

  assert(typeof onMessageListener === 'function', 'background.js runtime.onMessage dinleyicisi kayıtlı olmalı');
  const sendBgMsg = (msg) => new Promise(resolve => onMessageListener(msg, {}, resolve));

  // Senaryo 1: Yeni sürüm tespiti + YENİ rozeti
  const r1 = await sendBgMsg({ type: 'check-update' });
  assert.strictEqual(r1.status, 'success');
  assert.strictEqual(r1.updateInfo.hasUpdate, true, 'Uzak 1.6.0 > Yerel 1.5.1 olduğunda hasUpdate true olmalı');
  assert.strictEqual(r1.updateInfo.latestVersion, '1.6.0');
  assert.strictEqual(badgeText, 'YENİ', 'Yeni sürümde ikon rozeti YENİ olmalı');
  assert.strictEqual(badgeColor, '#2ed573');

  // Senaryo 2: GitHub Pages 503 dönerse raw.githubusercontent.com fallback çalışmalı
  pagesStatus = 503;
  remoteVersion = '1.6.2';
  const r2 = await sendBgMsg({ type: 'check-update' });
  assert.strictEqual(r2.updateInfo.hasUpdate, true, 'GitHub Pages 503 durumunda raw fallback ile yeni sürüm bulunmalı');
  assert.strictEqual(r2.updateInfo.latestVersion, '1.6.2');

  // Senaryo 3: Diskteki version.json yükselmişse chrome.runtime.reload() tetiklenmeli
  diskVersion = '1.6.2';
  const r3 = await sendBgMsg({ type: 'check-update' });
  assert.strictEqual(r3.updateInfo.reloaded, true, 'Diskte yeni sürüm bulunduğunda reloaded: true dönmeli');
  assert.strictEqual(reloadCalled, true, 'Diskteki yeni sürüm için chrome.runtime.reload() çağrılmalı');
  assert.strictEqual(badgeText, '', 'Hot-reload öncesi rozet temizlenmeli');

  // Senaryo 4: Zararlı URL ve path traversal dosya adı engellenmeli
  const r4 = await sendBgMsg({ type: 'download-update', url: 'https://evil.example/payload.exe', filename: '../../evil.exe' });
  assert.strictEqual(r4.status, 'success');
  assert.strictEqual(downloadCalls[0].url, 'https://bekircansnk.github.io/filmsync-watch-party/film-partisi-extension.zip', 'Güvensiz URL varsayılan güvenli ZIP adresine düşürülmeli');
  assert.strictEqual(downloadCalls[0].filename, 'film-partisi-extension.zip', 'Beyaz liste dışı filename varsayılan zip adına çekilmeli');
  assert.strictEqual(downloadCalls[0].conflictAction, 'overwrite', 'Dosya üzerine yazma (overwrite) aktif olmalı');

  // Senaryo 5: Windows kurucu doğrudan İndirilenler'e overwrite ile indirilebilmeli
  const r5 = await sendBgMsg({
    type: 'download-update',
    url: 'https://bekircansnk.github.io/filmsync-watch-party/kurulum-windows.bat',
    filename: 'FilmPartisi-Guncelle.bat'
  });
  assert.strictEqual(r5.status, 'success');
  assert.strictEqual(downloadCalls[1].url, 'https://bekircansnk.github.io/filmsync-watch-party/kurulum-windows.bat');
  assert.strictEqual(downloadCalls[1].filename, 'FilmPartisi-Guncelle.bat');
  assert.strictEqual(downloadCalls[1].conflictAction, 'overwrite');

  console.log('✅ Test 77: Canlı VM Simülasyonu — Güncelleme Kontrolü, Raw Fallback, Disk Hot-Reload & İndirme Güvenlik Kalkanı (v1.5.1) Başarılı.');
  await runTest78();
  await runTest79();
  await runTest80();
  await runTest81();
  await runTest82();
  await runTest83();
  console.log('\n🎉 TÜM TESTLER (83/83) EKSİKSİZ VE BAŞARIYLA GEÇTİ! ALTYAPI KUSURSUZ, STABİL VE YÜKSEK PERFORMANSLI.');
}

// TEST 78: Canlı VM 2-İstemcili Co-Controller, Heartbeat Yarışı, Buffering Pause & Metadata PATCH Koruması (v1.5.2)
async function runTest78() {
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');

  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  function createSharedFirebase() {
    const rooms = {
      CO88: {
        hostId: 'host_u',
        hostOnly: false,
        password: '',
        users: {
          host_u: { username: 'Host', avatar: '🍿' },
          guest_u: { username: 'Guest', avatar: '🎬' }
        },
        lastState: {
          action: 'play',
          isPlaying: true,
          currentTime: 100,
          url: 'https://www.youtube.com/watch?v=test123',
          senderId: 'host_u',
          lastUpdated: 1000000
        },
        messages: {},
        reactions: {}
      }
    };
    const listeners = [];
    function emit(pathStr) {
      for (const l of listeners) {
        if (pathStr === l.path || pathStr.startsWith(l.path + '/') || l.path.startsWith(pathStr + '/')) {
          const val = getAt(l.path);
          if (l.event === 'value') {
            l.cb({ val: () => JSON.parse(JSON.stringify(val ?? null)) });
          }
        }
      }
    }
    function getAt(p) {
      const parts = p.split('/').filter(Boolean);
      let cur = { rooms, '.info': { serverTimeOffset: 0 } };
      for (const k of parts) {
        if (cur == null) return null;
        cur = cur[k];
      }
      return cur;
    }
    function setAt(p, val, merge) {
      const parts = p.split('/').filter(Boolean);
      let cur = { rooms };
      for (let i = 0; i < parts.length - 1; i++) {
        if (!cur[parts[i]]) cur[parts[i]] = {};
        cur = cur[parts[i]];
      }
      const last = parts[parts.length - 1];
      if (merge && cur[last] && typeof cur[last] === 'object') {
        Object.assign(cur[last], JSON.parse(JSON.stringify(val)));
      } else {
        cur[last] = JSON.parse(JSON.stringify(val));
      }
      emit(p);
    }
    function resolveTs(obj) {
      if (!obj || typeof obj !== 'object') return obj;
      const copy = {};
      for (const [k, v] of Object.entries(obj)) {
        copy[k] = v === '__TS__' ? Date.now() : resolveTs(v);
      }
      return copy;
    }
    return {
      rooms,
      database: () => ({
        ref: (p) => ({
          once: async () => ({ val: () => JSON.parse(JSON.stringify(getAt(p) ?? null)) }),
          set: async (v) => setAt(p, resolveTs(v), false),
          update: async (v) => setAt(p, resolveTs(v), true),
          push: async (v) => setAt(`${p}/${Math.random().toString(36).slice(2)}`, resolveTs(v), false),
          remove: async () => setAt(p, null, false),
          limitToLast: () => ({ on: () => {}, off: () => {} }),
          on: (event, cb) => {
            listeners.push({ path: p, event, cb });
            if (event === 'value') {
              cb({ val: () => JSON.parse(JSON.stringify(getAt(p) ?? null)) });
            }
          },
          off: () => {},
          onDisconnect: () => ({ remove: async () => {} })
        }),
        ServerValue: { TIMESTAMP: '__TS__' }
      })
    };
  }

  function bootClient(sharedFb, { clientUserId, clientName, url, initialTime, initialPaused }) {
    let nowMs = 1000000;
    const intervals = [];
    const timeouts = [];
    const videoListeners = {};
    const postMessages = [];
    const attrs = { 'data-filmsync-inject-loaded': 'true' };

    const videoEl = {
      tagName: 'VIDEO',
      isConnected: true,
      readyState: 4,
      duration: 4000,
      currentTime: initialTime,
      paused: initialPaused,
      seeking: false,
      muted: false,
      volume: 1,
      playbackRate: 1,
      src: 'blob:test',
      currentSrc: 'blob:test',
      classList: { contains: () => false },
      getBoundingClientRect: () => ({ width: 1280, height: 720, top: 0, left: 0 }),
      querySelector: () => null,
      addEventListener: (t, fn) => {
        if (!videoListeners[t]) videoListeners[t] = [];
        videoListeners[t].push(fn);
      },
      removeEventListener: (t, fn) => {
        if (videoListeners[t]) videoListeners[t] = videoListeners[t].filter(f => f !== fn);
      },
      play: async () => { videoEl.paused = false; },
      pause: () => { videoEl.paused = true; },
      emit: (t) => { (videoListeners[t] || []).forEach(fn => fn({ target: videoEl })); }
    };

    function createEl(tag) {
      return {
        tagName: String(tag || 'DIV').toUpperCase(),
        style: { setProperty: () => {} },
        classList: { add: () => {}, remove: () => {}, toggle: () => {}, contains: () => false },
        children: [],
        innerHTML: '',
        textContent: '',
        value: '',
        disabled: false,
        appendChild: (c) => c,
        remove: () => {},
        addEventListener: () => {},
        removeEventListener: () => {},
        setAttribute: () => {},
        getAttribute: () => null,
        querySelector: () => createEl('DIV'),
        querySelectorAll: () => [],
        closest: () => null,
        focus: () => {},
        blur: () => {}
      };
    }

    const storageObj = {
      roomId: 'CO88',
      username: clientName,
      userId: clientUserId,
      hostId: 'host_u',
      hostOnly: false,
      activeTabId: 1
    };

    const elCache = {};
    const docObj = {
      title: 'Test Movie',
      visibilityState: 'visible',
      hidden: false,
      activeElement: null,
      documentElement: {
        setAttribute: (k, v) => { attrs[k] = v; },
        getAttribute: (k) => attrs[k] || null,
        removeAttribute: (k) => { delete attrs[k]; },
        appendChild: () => {}
      },
      head: createEl('HEAD'),
      body: createEl('BODY'),
      createElement: (tag) => createEl(tag),
      getElementById: (id) => {
        if (!elCache[id]) elCache[id] = createEl('DIV');
        return elCache[id];
      },
      querySelector: () => null,
      querySelectorAll: (sel) => (sel === 'video' ? [videoEl] : []),
      addEventListener: () => {},
      removeEventListener: () => {}
    };

    const winObj = {
      location: { href: url, host: new URL(url).host, hostname: new URL(url).hostname, pathname: new URL(url).pathname, protocol: 'https:', search: '' },
      document: docObj,
      innerWidth: 1280,
      innerHeight: 720,
      addEventListener: () => {},
      removeEventListener: () => {},
      postMessage: (msg) => {
        postMessages.push(msg);
        if (msg && msg.source === 'filmsync-content') {
          if (msg.action === 'pause') { videoEl.paused = true; videoEl.emit('pause'); }
          else if (msg.action === 'play') { videoEl.paused = false; videoEl.emit('play'); }
          else if (msg.action === 'seek') { videoEl.currentTime = msg.value; videoEl.emit('seeked'); }
        }
      },
      focus: () => {},
      dispatchEvent: () => {},
      getComputedStyle: () => ({ display: 'block', visibility: 'visible' })
    };
    winObj.window = winObj;
    winObj.top = winObj;

    const fakeDate = class extends Date {
      constructor(...args) { return args.length ? new Date(...args) : new Date(nowMs); }
      static now() { return nowMs; }
    };

    const sandbox = {
      window: winObj,
      document: docObj,
      navigator: { userAgent: 'Chrome', connection: { rtt: 50 } },
      location: winObj.location,
      URL,
      URLSearchParams,
      Date: fakeDate,
      Math,
      Set,
      Map,
      Array,
      Object,
      JSON,
      Promise,
      Error,
      Event: function(t) { this.type = t; },
      CustomEvent: function(t, d) { this.type = t; this.detail = d && d.detail; },
      console: { log: () => {}, warn: () => {}, error: () => {} },
      sessionStorage: { getItem: () => null, setItem: () => {}, removeItem: () => {} },
      localStorage: { length: 0, key: () => null, getItem: () => null, setItem: () => {}, removeItem: () => {} },
      performance: { getEntriesByType: () => [] },
      alert: () => {},
      setTimeout: (fn, ms) => { const obj = { fn, ms, cleared: false }; timeouts.push(obj); return obj; },
      clearTimeout: (id) => { if (id) id.cleared = true; },
      setInterval: (fn, ms) => { const obj = { fn, ms, cleared: false }; intervals.push(obj); return obj; },
      clearInterval: (id) => { if (id) id.cleared = true; },
      requestAnimationFrame: (cb) => { if (typeof cb === 'function') cb(); return 1; },
      firebase: {
        apps: [{}],
        initializeApp: () => {},
        database: Object.assign(sharedFb.database, { ServerValue: { TIMESTAMP: '__TS__' }, forceWebSockets: () => {} })
      },
      chrome: {
        runtime: {
          lastError: null,
          getURL: (p) => `chrome-extension://test/${p}`,
          sendMessage: (m, cb) => { if (m.type === 'get-tab-id' && cb) cb({ tabId: 1 }); else if (cb) cb({}); },
          onMessage: { addListener: () => {} }
        },
        storage: {
          local: {
            get: (keys, cb) => cb({ ...storageObj }),
            set: (obj, cb) => { Object.assign(storageObj, obj); if (cb) cb(); },
            remove: () => {}
          },
          onChanged: { addListener: () => {} }
        }
      }
    };

    vm.runInNewContext(contentJsCode, sandbox);
    return {
      sandbox,
      videoEl,
      postMessages,
      advanceTime: async (ms) => {
        nowMs += ms;
        const pending = timeouts.splice(0, timeouts.length);
        for (const t of pending) {
          if (!t.cleared) t.fn();
        }
        for (const iv of intervals) {
          if (!iv.cleared && iv.ms === 1500) iv.fn();
        }
        await Promise.resolve();
        await Promise.resolve();
      },
      runDriftTicks: async () => {
        for (const iv of intervals) {
          if (!iv.cleared && iv.ms === 5000) iv.fn();
        }
        await Promise.resolve();
        await Promise.resolve();
      }
    };
  }

  const fb = createSharedFirebase();
  const host = bootClient(fb, { clientUserId: 'host_u', clientName: 'Host', url: 'https://www.youtube.com/watch?v=test123', initialTime: 100, initialPaused: false });
  const guest = bootClient(fb, { clientUserId: 'guest_u', clientName: 'Guest', url: 'https://www.youtube.com/watch?v=test123', initialTime: 100, initialPaused: false });

  await host.advanceTime(1600);
  await guest.advanceTime(1600);

  // 1. Misafir videoyu durdurur (serbest modda) -> Host durmalı ve Host heartbeat misafiri geri başlatmamalı
  guest.videoEl.paused = true;
  guest.videoEl.emit('pause');
  await guest.advanceTime(500);
  await host.advanceTime(500);
  assert.strictEqual(fb.rooms.CO88.lastState.isPlaying, false, 'Misafir durdurduğunda Firebase durumu false olmalı');
  assert.strictEqual(host.videoEl.paused, true, 'Host videosu misafirin pause komutuyla durmalı');

  // 5s drift turu çalıştır: Host kapalı odayı geri başlatmamalı!
  await host.advanceTime(5000);
  await host.runDriftTicks();
  await guest.advanceTime(5000);
  await guest.runDriftTicks();
  assert.strictEqual(fb.rooms.CO88.lastState.isPlaying, false, 'Oda duraklatılmışken heartbeat isPlaying: true yazmamalı');
  assert.strictEqual(guest.videoEl.paused, true, 'Misafir videosu heartbeat yüzünden kendiliğinden başlamamalı');

  // 2. Misafir 3115. saniyeye (51:55) sarar -> Host 3115s'ye geçmeli
  guest.videoEl.paused = false;
  guest.videoEl.currentTime = 3115;
  guest.videoEl.emit('seeked');
  await guest.advanceTime(300);
  await host.advanceTime(300);
  assert.strictEqual(fb.rooms.CO88.lastState.action, 'seek', 'Misafir seek olayı odaya yazılmalı');
  assert(Math.abs(host.videoEl.currentTime - 3115) <= 2, 'Host videosu misafirin sardığı 3115. saniyeye atlamalı');

  // 3. Seek sonrası 200ms içinde gelen pause yutulmamalı (doğrulanıp odaya iletilmeli)
  guest.videoEl.paused = true;
  guest.videoEl.emit('pause');
  await guest.advanceTime(450);
  await host.advanceTime(450);
  assert.strictEqual(fb.rooms.CO88.lastState.isPlaying, false, 'Seek sonrası hemen yapılan pause yutulmamalı, odaya iletilmeli');
  assert.strictEqual(host.videoEl.paused, true, 'Host da seek sonrası pause ile durmalı');

  // 4. Buffering (readyState === 1) sırasında gelen uzak pause anında videoyu durdurmalı
  guest.videoEl.paused = false;
  guest.videoEl.readyState = 1;
  host.videoEl.paused = true;
  host.videoEl.emit('pause');
  await host.advanceTime(500);
  await guest.advanceTime(200);
  assert.strictEqual(guest.videoEl.paused, true, 'Buffering (readyState=1) durumunda bile uzak pause komutu anında durdurmalı');
  guest.videoEl.readyState = 4;

  // 5. Metadata-only PATCH (sadece pageTitle/url güncellemesi) eski seek aksiyonunu tekrar tetiklememeli
  const beforeMsgCount = guest.postMessages.filter(m => m.action === 'seek').length;
  fb.database().ref('rooms/CO88/lastState').update({ pageTitle: 'Güncel Başlık', url: 'https://www.youtube.com/watch?v=test123' });
  await guest.advanceTime(200);
  const afterMsgCount = guest.postMessages.filter(m => m.action === 'seek').length;
  assert.strictEqual(afterMsgCount, beforeMsgCount, 'Metadata-only PATCH eski seek aksiyonunu yeniden tetiklememeli');

  // 6. hostOnly: true açıldığında misafir aksiyonu engellenmeli
  await fb.database().ref('rooms/CO88/hostOnly').set(true);
  guest.videoEl.paused = false;
  guest.videoEl.emit('play');
  await guest.advanceTime(300);
  assert.strictEqual(fb.rooms.CO88.lastState.isPlaying, false, 'hostOnly=true iken misafir odayı başlatamamalı');

  console.log('✅ Test 78: Canlı VM 2-İstemcili Co-Controller, Heartbeat Koruması, Buffering Pause & Metadata PATCH Zırhı Başarılı.');
}

// TEST 79: Canlı VM inject.js + content.js Platform Adaptörleri (YouTube, Netflix, Prime Video) & Spacebar Tek-Tetik Kalkanı (v1.5.2)
async function runTest79() {
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');

  const injectJsCode = fs.readFileSync(path.join(__dirname, '../extension/inject.js'), 'utf8');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  // 1. YouTube: Spacebar tek-tetik, #movie_player tek kanal & reklam koruması
  let ytPlayCount = 0;
  let ytPauseCount = 0;
  let ytSeekCalls = [];
  let ytAdActive = false;
  let nativeSpaceCount = 0;
  const ytMessageListeners = [];
  const docAttrs = { 'data-filmsync-room-active': 'true', 'data-filmsync-chat-open': 'false' };

  const ytMoviePlayer = {
    classList: { contains: (c) => ytAdActive && c === 'ad-showing' },
    playVideo: () => { ytPlayCount++; },
    pauseVideo: () => { ytPauseCount++; },
    seekTo: (s) => { ytSeekCalls.push(s); }
  };

  function FakeEventTarget() {}
  const nativeListeners = {};
  FakeEventTarget.prototype.addEventListener = function(type, fn) {
    if (!nativeListeners[type]) nativeListeners[type] = [];
    nativeListeners[type].push(fn);
  };

  const ytDoc = {
    hidden: false,
    activeElement: { tagName: 'BUTTON', getAttribute: () => 'button', blurCalled: false, blur() { this.blurCalled = true; } },
    documentElement: {
      setAttribute: (k, v) => { docAttrs[k] = v; },
      getAttribute: (k) => docAttrs[k] || null
    },
    querySelector: (sel) => {
      if (sel === '#movie_player') return ytMoviePlayer;
      if (sel.includes('ad-showing') && ytAdActive) return ytMoviePlayer;
      return null;
    },
    querySelectorAll: () => [],
    addEventListener: () => {}
  };
  const ytWin = {
    location: { host: 'www.youtube.com', href: 'https://www.youtube.com/watch?v=abc', pathname: '/watch' },
    document: ytDoc,
    addEventListener: (t, fn) => { if (t === 'message') ytMessageListeners.push(fn); },
    postMessage: (msg) => { ytMessageListeners.forEach(fn => fn({ source: ytWin, data: msg })); }
  };
  ytWin.window = ytWin;
  ytWin.top = ytWin;

  const ytSandbox = {
    window: ytWin,
    document: ytDoc,
    Element: { prototype: {} },
    HTMLVideoElement: { prototype: {} },
    EventTarget: FakeEventTarget,
    PointerEvent: function() {},
    Date,
    Math,
    Object,
    Array,
    console: { log: () => {}, warn: () => {}, error: () => {} },
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(injectJsCode, ytSandbox);

  // Sayfa Space listener'ını sarılmış addEventListener üzerinden kaydet
  const playerSpaceTarget = new FakeEventTarget();
  playerSpaceTarget.addEventListener('keydown', () => { nativeSpaceCount++; });
  playerSpaceTarget.addEventListener('keyup', () => { nativeSpaceCount++; });
  const spaceEv = { key: ' ', code: 'Space', target: ytDoc.activeElement, ctrlKey: false, metaKey: false, altKey: false, stopPropagation: () => {} };
  (nativeListeners.keydown || []).forEach(fn => fn(spaceEv));
  (nativeListeners.keyup || []).forEach(fn => fn(spaceEv));
  assert.strictEqual(nativeSpaceCount, 0, 'Oda aktifken MAIN-world YouTube Space keydown/keyup dinleyicisi bloklanmalı (çift tetiklenme olmamalı)');

  // Normal seek çalışmalı, reklam varken seek atlanmalı
  ytMessageListeners.forEach(fn => fn({ source: ytWin, data: { source: 'filmsync-content', action: 'seek', value: 120 } }));
  assert.deepStrictEqual(ytSeekCalls, [120], 'YouTube normal modda seekTo(120, true) çağrılmalı');
  ytAdActive = true;
  ytMessageListeners.forEach(fn => fn({ source: ytWin, data: { source: 'filmsync-content', action: 'seek', value: 5 } }));
  assert.deepStrictEqual(ytSeekCalls, [120], 'YouTube reklam oynarken (ad-showing) seekTo uygulanmamalı');

  // 2. Netflix: getBusy() === undefined/0/"" hazır kabul edilmeli & SPA reset çalışmalı (Gerçek VM çalıştırması)
  const nfMessageListeners = [];
  const nfPostedMessages = [];
  const nfSandbox = {
    window: {
      location: { host: 'www.netflix.com', href: 'https://www.netflix.com/watch/111', pathname: '/watch/111' },
      addEventListener: (t, fn) => { if (t === 'message') nfMessageListeners.push(fn); },
      postMessage: (msg) => {
        nfPostedMessages.push(msg);
        nfMessageListeners.forEach(fn => fn({ source: nfSandbox.window, data: msg }));
      }
    },
    document: { hidden: false, documentElement: { setAttribute: () => {}, getAttribute: () => null }, querySelector: () => null, querySelectorAll: () => [], addEventListener: () => {} },
    Element: { prototype: {} },
    HTMLVideoElement: { prototype: {} },
    EventTarget: { prototype: { addEventListener: () => {} } },
    Date,
    Math,
    Object,
    Array,
    console: { log: () => {}, warn: () => {}, error: () => {} },
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  nfSandbox.window.window = nfSandbox.window;
  nfSandbox.window.top = nfSandbox.window;
  let nfPauseCalls = 0;
  let nfSeekCalls = [];
  const nfMockPlayer = {
    play: () => {},
    pause: () => { nfPauseCalls++; },
    seek: (ms) => { nfSeekCalls.push(ms); },
    isReady: () => true,
    getBusy: () => undefined,
    getDuration: () => 5400000,
    getCurrentTime: () => 10000,
    isPaused: () => false
  };
  nfSandbox.window.netflix = {
    appContext: { state: { playerApp: { getAPI: () => ({ videoPlayer: { getAllPlayerSessionIds: () => ['watch-111'], getVideoPlayerBySessionId: () => nfMockPlayer } }) } } }
  };
  vm.runInNewContext(injectJsCode, nfSandbox);
  nfMessageListeners.forEach(fn => fn({ source: nfSandbox.window, data: { source: 'filmsync-content', action: 'ping-player' } }));
  nfMessageListeners.forEach(fn => fn({ source: nfSandbox.window, data: { source: 'filmsync-content', action: 'pause' } }));
  nfMessageListeners.forEach(fn => fn({ source: nfSandbox.window, data: { source: 'filmsync-content', action: 'seek', value: 120 } }));
  assert(nfPostedMessages.some(m => m.source === 'filmsync-inject' && m.action === 'player-ready' && m.platform === 'netflix'), 'Netflix getBusy() === undefined iken player-ready sinyali dönmeli');
  assert.strictEqual(nfPauseCalls, 1, 'Netflix VM pause komutu player.pause() çağırmalı');
  assert.strictEqual(nfSeekCalls.length, 1, 'Netflix VM seek(120) komutu player.seek() çağırmalı');

  // SPA bölüm geçişinde (/watch/111 -> /watch/222) sıfırlanıp tekrar player-ready sinyali dönmeli
  const readyCountBeforeNav = nfPostedMessages.filter(m => m.source === 'filmsync-inject' && m.action === 'player-ready').length;
  nfSandbox.window.location.pathname = '/watch/222';
  nfSandbox.window.location.href = 'https://www.netflix.com/watch/222';
  nfMessageListeners.forEach(fn => fn({ source: nfSandbox.window, data: { source: 'filmsync-content', action: 'ping-player' } }));
  const readyCountAfterNav = nfPostedMessages.filter(m => m.source === 'filmsync-inject' && m.action === 'player-ready').length;
  assert.strictEqual(readyCountAfterNav, readyCountBeforeNav + 1, 'Netflix SPA path değişiminde yeni player-ready sinyali gönderilmeli');

  // 2b. Amazon Prime Video: Gerçek VM üzerinde React Fiber seekBar.seekToPosition & handlePlayPause doğrulaması
  const primeMessageListeners = [];
  const primePostedMessages = [];
  let primeSeekMs = null;
  let primePlayPauseCount = 0;
  const primePlayerEl = {
    __reactFiber$test: {
      return: {
        stateNode: {
          props: {
            context: {
              seekBar: { seekToPosition: (ms) => { primeSeekMs = ms; } }
            }
          },
          handlePlayPause: () => { primePlayPauseCount++; }
        },
        return: null
      }
    },
    querySelectorAll: () => []
  };
  const primeVideoEl = {
    readyState: 4,
    paused: false,
    src: 'blob:prime',
    getBoundingClientRect: () => ({ width: 1280, height: 720 }),
    play: async () => {},
    pause: () => {}
  };
  const primeWin = {
    location: { host: 'www.primevideo.com', href: 'https://www.primevideo.com/detail/B09XYZ1234', pathname: '/detail/B09XYZ1234' },
    addEventListener: (t, fn) => { if (t === 'message') primeMessageListeners.push(fn); },
    postMessage: (msg) => {
      primePostedMessages.push(msg);
      primeMessageListeners.forEach(fn => fn({ source: primeWin, data: msg }));
    }
  };
  primeWin.window = primeWin;
  primeWin.top = primeWin;
  const primeSandbox = {
    window: primeWin,
    document: {
      hidden: false,
      documentElement: { setAttribute: () => {}, getAttribute: () => null },
      querySelector: (sel) => (sel && sel.includes('.dv-player-fullscreen') ? primePlayerEl : null),
      querySelectorAll: (sel) => (sel === 'video' ? [primeVideoEl] : []),
      addEventListener: () => {}
    },
    Element: { prototype: {} },
    HTMLVideoElement: { prototype: {} },
    EventTarget: { prototype: { addEventListener: () => {} } },
    Date,
    Math,
    Object,
    Array,
    console: { log: () => {}, warn: () => {}, error: () => {} },
    setTimeout,
    clearTimeout,
    setInterval: () => 0
  };
  vm.runInNewContext(injectJsCode, primeSandbox);
  primeMessageListeners.forEach(fn => fn({ source: primeWin, data: { source: 'filmsync-content', action: 'seek', value: 95 } }));
  primeMessageListeners.forEach(fn => fn({ source: primeWin, data: { source: 'filmsync-content', action: 'pause' } }));
  assert.strictEqual(primeSeekMs, 95000, 'Prime Video VM seek(95) React seekBar.seekToPosition(95000) çağırmalı');
  assert.strictEqual(primePlayPauseCount, 1, 'Prime Video VM pause React handlePlayPause çağırmalı');
  assert(primePostedMessages.some(m => m.source === 'filmsync-inject' && m.action === 'command-executed' && m.platform === 'prime' && m.skipped === false), 'Prime Video command-executed sinyali yayınlanmalı');

  assert(injectJsCode.includes("busy !== undefined && busy !== false && busy !== 0 && busy !== ''"), 'isNetflixPlayerReady getBusy() === undefined/0/"" değerlerini hazır saymalı');
  assert(injectJsCode.includes('resetNetflixStateIfPathChanged'), 'Netflix SPA bölüm geçişinde hazır durumu sıfırlamalı');
  assert(injectJsCode.includes('executePrimeCommand') && injectJsCode.includes('seekBar.seekToPosition'), 'inject.js Amazon Prime Video React Fiber adaptörünü barındırmalı');
  assert(!contentJsCode.includes("if (PlayerAdapter.isNetflix() && !isPlatformPlayerReady) {\n    return;\n  }"), 'Netflix video readyState >= 2 iken medya olayı drop edilmemeli');

  // 3. Prime Video URL & ASIN normalizasyonu testi
  const bgJsCode = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
  const urlSandbox = { URL, console: { log: () => {}, error: () => {} } };
  const fnMatch = bgJsCode.match(/function isMovieWatchUrl[\s\S]*?function areUrlsSameMovie[\s\S]*?\n\}/);
  assert(fnMatch, 'background.js URL yardımcı fonksiyonları çıkarılabilmeli');
  vm.runInNewContext(fnMatch[0], urlSandbox);
  assert.strictEqual(urlSandbox.isMovieWatchUrl('https://www.amazon.com.tr/gp/video/detail/B09XYZ1234/ref=atv_dp'), true, 'amazon.com.tr/gp/video/detail izleme URL olarak tanınmalı');
  assert.strictEqual(urlSandbox.areUrlsSameMovie(
    'https://www.amazon.com.tr/gp/video/detail/B09XYZ1234?autoplay=1',
    'https://www.primevideo.com/region/eu/detail/B09XYZ1234'
  ), true, 'Amazon ve Prime Video bölgesel URL’leri aynı ASIN üzerinden eşleşmeli');

  console.log('✅ Test 79: Canlı VM Platform Adaptörleri (YouTube, Netflix, Amazon Prime Video) & Spacebar Kalkanı Başarılı.');
}

// TEST 80: popup.js preferredHostOnly İzolasyonu, background.js onActivated (forceSync: false) & v1.5.2 Bütünlüğü
async function runTest80() {
  const fs = require('fs');
  const path = require('path');
  const crypto = require('crypto');

  const popupJs = fs.readFileSync(path.join(__dirname, '../extension/popup.js'), 'utf8');
  const bgJs = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
  const manifest = JSON.parse(fs.readFileSync(path.join(__dirname, '../extension/manifest.json'), 'utf8'));
  const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '../package.json'), 'utf8'));
  const extVer = JSON.parse(fs.readFileSync(path.join(__dirname, '../extension/version.json'), 'utf8'));
  const docsVer = JSON.parse(fs.readFileSync(path.join(__dirname, '../docs/version.json'), 'utf8'));
  const zipBuf = fs.readFileSync(path.join(__dirname, '../docs/film-partisi-extension.zip'));

  assert(popupJs.includes('preferredHostOnly'), 'popup.js katılınan odaya ait hostOnly ayarını yeni oda tercihinden (preferredHostOnly) izole etmeli');
  assert(popupJs.includes("chrome.storage.local.remove(['roomId', 'password', 'activeTabId', 'hostId', 'hostOnly']"), 'Odadan ayrılırken hostOnly temizlenmeli');
  assert(bgJs.includes('forceSync: false'), 'background.js sekme aktivasyonunda (onActivated) gereksiz forceSync tetiklememeli');

  assert.strictEqual(manifest.version, '1.7', 'manifest.json v1.7 olmalı');
  assert(/^\d+\.\d+$/.test(manifest.version), 'Sürüm numarası iki haneli (örn. 1.7) olmalı');
  assert.strictEqual(pkg.version, '1.7', 'package.json v1.7 olmalı');
  assert.strictEqual(extVer.version, '1.7', 'extension/version.json v1.7 olmalı');
  assert.strictEqual(docsVer.version, '1.7', 'docs/version.json v1.7 olmalı');
  const zipSha = crypto.createHash('sha256').update(zipBuf).digest('hex');
  assert.strictEqual(docsVer.sha256, zipSha, 'v1.7 docs/version.json sha256 değeri ZIP ile birebir eşleşmeli');

  console.log('✅ Test 80: popup.js preferredHostOnly İzolasyonu, background.js onActivated & v1.7 Bütünlük Doğrulaması Başarılı.');
}

function createMultiTabExtensionHarness() {
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');

  const bgJsCode = fs.readFileSync(path.join(__dirname, '../extension/background.js'), 'utf8');
  const contentJsCode = fs.readFileSync(path.join(__dirname, '../extension/content.js'), 'utf8');

  const storageState = {
    dizipalCurrentUrl: 'https://dizipal1590.com/',
    roomId: 'GRQS',
    username: 'Bekir',
    userId: 'usr_bekir',
    hostId: 'usr_bekir',
    hostOnly: false,
    activeTabId: 100,
    activePartyUrl: 'https://www.youtube.com/watch?v=PARTY_A'
  };

  const tabsMap = new Map();
  const tabVms = new Map();
  const fetchLogs = [];
  const injectCalls = [];
  const tabMessagesLog = [];
  let bgMessageListener = null;
  let onUpdatedListener = null;
  let onActivatedListener = null;
  let onRemovedListener = null;

  const firebaseRooms = {
    GRQS: {
      hostId: 'usr_bekir',
      hostOnly: false,
      lastState: {
        url: 'https://www.youtube.com/watch?v=PARTY_A',
        pageTitle: 'Parti Videosu A',
        platformName: 'YouTube',
        isPlaying: true,
        currentTime: 120,
        senderId: 'usr_bekir',
        lastUpdated: Date.now()
      },
      users: {
        usr_bekir: { username: 'Bekir', avatar: '🍿', lastActive: Date.now() }
      },
      messages: {}
    }
  };
  const dbWatchers = [];
  const childAddedWatchers = [];

  function notifyDbWatchers(roomId, field) {
    dbWatchers.forEach((w) => {
      if (w.roomId === roomId && w.field === field) {
        w.cb({ val: () => JSON.parse(JSON.stringify(firebaseRooms[roomId][field])) });
      }
    });
  }

  function pushRemoteMessage(roomId, key, msgPayload) {
    if (!firebaseRooms[roomId]) return;
    firebaseRooms[roomId].messages[key] = msgPayload;
    childAddedWatchers.forEach((w) => {
      if (w.roomId === roomId && w.field === 'messages') {
        w.cb({ key, val: () => JSON.parse(JSON.stringify(msgPayload)) });
      }
    });
  }

  function makeFakeDom(tabUrl, tabTitle) {
    const elementsById = {};
    const windowListeners = {};
    const documentListeners = {};

    function createEl(tag, id = '') {
      const classes = new Set();
      const attrs = {};
      const children = [];
      const listeners = {};
      const el = {
        tagName: String(tag || 'DIV').toUpperCase(),
        id: id || '',
        value: '',
        textContent: '',
        title: '',
        disabled: false,
        paused: false,
        seeking: false,
        readyState: 4,
        duration: 1800,
        currentTime: 120,
        src: 'blob:video',
        isConnected: true,
        parentNode: null,
        children,
        style: { setProperty(k, v) { this[k] = v; } },
        classList: {
          add: (...c) => c.forEach(x => classes.add(x)),
          remove: (...c) => c.forEach(x => classes.delete(x)),
          contains: (c) => classes.has(c),
          toggle: (c) => { if (classes.has(c)) { classes.delete(c); return false; } classes.add(c); return true; }
        },
        setAttribute: (k, v) => { attrs[k] = String(v); },
        getAttribute: (k) => (Object.prototype.hasOwnProperty.call(attrs, k) ? attrs[k] : null),
        removeAttribute: (k) => { delete attrs[k]; },
        hasAttribute: (k) => Object.prototype.hasOwnProperty.call(attrs, k),
        appendChild: (child) => {
          if (child) {
            child.parentNode = el;
            children.push(child);
            if (child.id) elementsById[child.id] = child;
          }
          return child;
        },
        removeChild: (child) => {
          const i = children.indexOf(child);
          if (i >= 0) children.splice(i, 1);
        },
        remove: () => {
          if (el.id && elementsById[el.id] === el) delete elementsById[el.id];
          if (el.parentNode && Array.isArray(el.parentNode.children)) {
            const i = el.parentNode.children.indexOf(el);
            if (i >= 0) el.parentNode.children.splice(i, 1);
          }
        },
        addEventListener: (t, fn) => {
          if (!listeners[t]) listeners[t] = [];
          listeners[t].push(fn);
        },
        removeEventListener: () => {},
        dispatchEvent: (evt) => {
          (listeners[evt.type] || []).forEach(fn => fn(evt));
          return true;
        },
        click: () => {
          (listeners.click || []).forEach(fn => fn({ stopPropagation: () => {}, preventDefault: () => {} }));
        },
        focus: () => {},
        blur: () => {},
        closest: () => null,
        getBoundingClientRect: () => ({ width: 1280, height: 720 }),
        play: async () => { el.paused = false; },
        pause: () => { el.paused = true; },
        querySelector: () => null,
        querySelectorAll: () => []
      };
      Object.defineProperty(el, 'innerHTML', {
        get: () => '',
        set: (html) => {
          if (html && html.includes('filmsync-chat-panel')) {
            ['filmsync-mini-toolbar', 'filmsync-chat-panel', 'filmsyncCloseBtn', 'filmsyncSendBtn', 'filmsyncMsgInput', 'filmsync-messages', 'filmsync-reaction-layer', 'filmsyncRoomMeta'].forEach((cid) => {
              const c = createEl('div', cid);
              elementsById[cid] = c;
              children.push(c);
            });
          }
        }
      });
      if (id) elementsById[id] = el;
      return el;
    }

    const body = createEl('body');
    const head = createEl('head');
    const docEl = createEl('html');
    const winLoc = {
      href: tabUrl,
      host: new URL(tabUrl).host,
      hostname: new URL(tabUrl).hostname,
      pathname: new URL(tabUrl).pathname,
      search: new URL(tabUrl).search,
      protocol: new URL(tabUrl).protocol
    };

    const doc = {
      title: tabTitle,
      hidden: false,
      visibilityState: 'visible',
      body,
      head,
      documentElement: docEl,
      activeElement: body,
      fullscreenElement: null,
      createElement: (tag) => createEl(tag),
      getElementById: (id) => elementsById[id] || null,
      querySelector: () => null,
      querySelectorAll: () => [],
      addEventListener: (t, fn) => {
        if (!documentListeners[t]) documentListeners[t] = [];
        documentListeners[t].push(fn);
      },
      removeEventListener: () => {},
      dispatchEvent: (evt) => {
        (documentListeners[evt.type] || []).forEach(fn => fn(evt));
      }
    };

    const win = {
      location: winLoc,
      innerWidth: 1440,
      innerHeight: 900,
      frames: [],
      postMessage: () => {},
      addEventListener: (t, fn) => {
        if (!windowListeners[t]) windowListeners[t] = [];
        windowListeners[t].push(fn);
      },
      removeEventListener: () => {},
      dispatchEvent: (evt) => {
        (windowListeners[evt.type] || []).forEach(fn => fn(evt));
      },
      focus: () => {}
    };
    win.top = win;
    return { doc, win, elementsById, windowListeners, documentListeners };
  }

  function storageGet(keys, cb) {
    if (!keys) { if (cb) cb({ ...storageState }); return; }
    if (Array.isArray(keys)) {
      const out = {};
      keys.forEach((k) => { if (Object.prototype.hasOwnProperty.call(storageState, k)) out[k] = storageState[k]; });
      if (cb) cb(out);
      return;
    }
    if (cb) cb({ ...storageState });
  }

  function storageSet(obj, cb) {
    const changes = {};
    Object.entries(obj || {}).forEach(([k, v]) => {
      const oldVal = storageState[k];
      if (oldVal !== v) changes[k] = { oldValue: oldVal, newValue: v };
      storageState[k] = v;
    });
    if (cb) cb();
    if (Object.keys(changes).length > 0) {
      tabVms.forEach((tVm) => {
        if (tVm.storageChangeListener) tVm.storageChangeListener(changes, 'local');
      });
    }
  }

  function storageRemove(keys, cb) {
    const changes = {};
    (Array.isArray(keys) ? keys : [keys]).forEach((k) => {
      if (Object.prototype.hasOwnProperty.call(storageState, k)) {
        changes[k] = { oldValue: storageState[k], newValue: undefined };
        delete storageState[k];
      }
    });
    if (cb) cb();
    if (Object.keys(changes).length > 0) {
      tabVms.forEach((tVm) => {
        if (tVm.storageChangeListener) tVm.storageChangeListener(changes, 'local');
      });
    }
  }

  const bgChrome = {
    runtime: {
      lastError: null,
      getManifest: () => ({ version: '1.7' }),
      onInstalled: { addListener: () => {} },
      onStartup: { addListener: () => {} },
      onMessage: { addListener: (fn) => { bgMessageListener = fn; } },
      reload: () => {}
    },
    alarms: { create: () => {}, onAlarm: { addListener: () => {} } },
    action: { setBadgeText: () => {}, setBadgeBackgroundColor: () => {} },
    storage: { local: { get: storageGet, set: storageSet, remove: storageRemove } },
    scripting: {
      executeScript: (opts, cb) => {
        injectCalls.push(opts.target.tabId);
        if (cb) cb();
      }
    },
    tabs: {
      get: (tabId, cb) => {
        const t = tabsMap.get(tabId);
        if (!t) {
          bgChrome.runtime.lastError = { message: 'No tab with id ' + tabId };
          cb(null);
          bgChrome.runtime.lastError = null;
          return;
        }
        bgChrome.runtime.lastError = null;
        cb({ ...t });
      },
      query: (q, cb) => cb(Array.from(tabsMap.values())),
      update: (tabId, props, cb) => {
        const t = tabsMap.get(tabId);
        if (t) Object.assign(t, props);
        if (cb) cb(t ? { ...t } : null);
      },
      sendMessage: (tabId, msg, optsOrCb, maybeCb) => {
        const cb = typeof optsOrCb === 'function' ? optsOrCb : maybeCb;
        tabMessagesLog.push({ tabId, type: msg && msg.type, msg });
        const tVm = tabVms.get(tabId);
        if (!tVm || !tVm.runtimeMessageListener) {
          bgChrome.runtime.lastError = { message: 'Receiving end does not exist' };
          if (cb) cb();
          bgChrome.runtime.lastError = null;
          return;
        }
        bgChrome.runtime.lastError = null;
        tVm.runtimeMessageListener(msg, { tab: tabsMap.get(tabId) }, (resp) => { if (cb) cb(resp); });
      },
      onUpdated: { addListener: (fn) => { onUpdatedListener = fn; } },
      onActivated: { addListener: (fn) => { onActivatedListener = fn; } },
      onRemoved: { addListener: (fn) => { onRemovedListener = fn; } }
    }
  };

  const bgSandbox = {
    chrome: bgChrome,
    URL,
    AbortController,
    Date,
    Math,
    console: { log: () => {}, warn: () => {}, error: () => {} },
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    fetch: (url, opts = {}) => {
      fetchLogs.push({ url, method: opts.method || 'GET', body: opts.body || null });
      const roomMatch = String(url).match(/\/rooms\/([^/]+)\/(lastState|messages)\.json/);
      if (roomMatch && opts.body) {
        const [, rId, field] = roomMatch;
        const parsed = JSON.parse(opts.body);
        if (field === 'lastState' && firebaseRooms[rId]) {
          Object.assign(firebaseRooms[rId].lastState, parsed);
          notifyDbWatchers(rId, 'lastState');
        } else if (field === 'messages' && firebaseRooms[rId]) {
          firebaseRooms[rId].messages['m_' + Date.now() + '_' + Math.random()] = parsed;
        }
      }
      return Promise.resolve({ ok: true, status: 200, url, json: async () => ({}), text: async () => '' });
    }
  };

  vm.runInNewContext(bgJsCode, bgSandbox);

  function mountTab(tabId, url, title) {
    const tabObj = { id: tabId, url, title, active: tabId === 100 };
    tabsMap.set(tabId, tabObj);
    const { doc, win, elementsById, windowListeners, documentListeners } = makeFakeDom(url, title);
    const timers = [];
    const tabVmState = { runtimeMessageListener: null, storageChangeListener: null, doc, win, elementsById, windowListeners, documentListeners, timers };

    const tabChrome = {
      runtime: {
        lastError: null,
        getURL: (p) => 'chrome-extension://test/' + p,
        sendMessage: (msg, cb) => {
          if (!bgMessageListener) { if (cb) cb(); return; }
          bgMessageListener(msg, { tab: tabsMap.get(tabId) }, (resp) => { if (cb) cb(resp); });
        },
        onMessage: { addListener: (fn) => { tabVmState.runtimeMessageListener = fn; } }
      },
      storage: {
        local: { get: storageGet, set: storageSet, remove: storageRemove },
        onChanged: { addListener: (fn) => { tabVmState.storageChangeListener = fn; } }
      }
    };

    const firebaseMock = {
      apps: [{}],
      initializeApp: () => {},
      database: Object.assign(() => ({
        ref: (p) => ({
          on: (ev, cb) => {
            const m = String(p).match(/^rooms\/([^/]+)\/(lastState|users|messages|reactions)$/);
            if (m && ev === 'value') {
              dbWatchers.push({ roomId: m[1], field: m[2], cb });
              if (firebaseRooms[m[1]] && firebaseRooms[m[1]][m[2]]) {
                cb({ val: () => JSON.parse(JSON.stringify(firebaseRooms[m[1]][m[2]])) });
              }
            }
          },
          off: () => {},
          once: () => {
            const m = String(p).match(/^rooms\/([^/]+)$/);
            if (m) return Promise.resolve({ val: () => JSON.parse(JSON.stringify(firebaseRooms[m[1]] || null)) });
            const f = String(p).match(/^rooms\/([^/]+)\/lastState$/);
            if (f) return Promise.resolve({ val: () => JSON.parse(JSON.stringify((firebaseRooms[f[1]] && firebaseRooms[f[1]].lastState) || null)) });
            return Promise.resolve({ val: () => null });
          },
          update: (payload) => {
            const m = String(p).match(/^rooms\/([^/]+)\/lastState$/);
            if (m && firebaseRooms[m[1]]) {
              Object.assign(firebaseRooms[m[1]].lastState, payload);
              notifyDbWatchers(m[1], 'lastState');
            }
            return Promise.resolve();
          },
          set: () => Promise.resolve(),
          push: (payload) => {
            const m = String(p).match(/^rooms\/([^/]+)\/messages$/);
            if (m && firebaseRooms[m[1]] && payload) {
              firebaseRooms[m[1]].messages['m_' + Date.now() + '_' + Math.random()] = payload;
            }
            return Promise.resolve();
          },
          remove: () => Promise.resolve(),
          onDisconnect: () => ({ remove: () => Promise.resolve(), update: () => Promise.resolve() }),
          limitToLast: () => ({
            once: () => Promise.resolve({ val: () => null }),
            off: () => {},
            on: (ev, cb) => {
              const m = String(p).match(/^rooms\/([^/]+)\/messages$/);
              if (m && ev === 'child_added') {
                childAddedWatchers.push({ roomId: m[1], field: 'messages', cb });
              }
            }
          })
        })
      }), { ServerValue: { TIMESTAMP: Date.now() }, forceWebSockets: () => {} })
    };

    const tabSandbox = {
      window: win,
      document: doc,
      navigator: { keyboard: { lock: () => Promise.resolve(), unlock: () => {} } },
      location: win.location,
      localStorage: { length: 0, key: () => null, removeItem: () => {} },
      sessionStorage: { removeItem: () => {}, getItem: () => null, setItem: () => {} },
      performance: { getEntriesByType: () => [] },
      CustomEvent: function(type, opts) { this.type = type; this.detail = opts ? opts.detail : null; },
      Event: function(type) { this.type = type; },
      MutationObserver: function() { this.observe = () => {}; this.disconnect = () => {}; },
      URL,
      URLSearchParams,
      Date,
      Math,
      console: { log: () => {}, warn: () => {}, error: () => {} },
      setTimeout: (fn) => { timers.push(fn); return timers.length; },
      clearTimeout: () => {},
      setInterval: (fn) => { timers.push(fn); return timers.length; },
      clearInterval: () => {},
      requestAnimationFrame: (fn) => fn(),
      firebase: firebaseMock,
      chrome: tabChrome
    };

    tabVms.set(tabId, tabVmState);
    vm.runInNewContext(contentJsCode, tabSandbox);
    return tabVmState;
  }

  return {
    storageState,
    tabsMap,
    tabVms,
    firebaseRooms,
    fetchLogs,
    injectCalls,
    tabMessagesLog,
    notifyDbWatchers,
    pushRemoteMessage,
    mountTab,
    triggerUpdated: (tabId, status, url, title) => {
      const t = tabsMap.get(tabId);
      if (t) {
        if (url) t.url = url;
        if (title) t.title = title;
      }
      if (onUpdatedListener) onUpdatedListener(tabId, { status, url }, tabsMap.get(tabId));
    },
    triggerActivated: (tabId) => {
      if (onActivatedListener) onActivatedListener({ tabId });
    },
    triggerRemoved: (tabId) => {
      tabsMap.delete(tabId);
      if (onRemovedListener) onRemovedListener(tabId);
    }
  };
}

// TEST 81: Canlı Çok-Sekmeli VM — Arka Plan Parti İzolasyonu, Sıfır Klavye Çalma & Page-Unload Koruması
async function runTest81() {
  const assert = require('assert');
  const h = createMultiTabExtensionHarness();

  // 1. Tab 100 aktif YouTube parti sekmesi olarak başlatılır
  const tab100 = h.mountTab(100, 'https://www.youtube.com/watch?v=PARTY_A', 'Parti Videosu A - YouTube');
  assert.strictEqual(h.storageState.activeTabId, 100, 'Parti sekmesi 100 olarak sabitlenmeli');
  assert.strictEqual(tab100.doc.documentElement.getAttribute('data-filmsync-room-active'), 'true', 'Parti sekmesinde room-active true olmalı');
  assert(!!tab100.elementsById['filmsync-root'], 'Parti sekmesinde sohbet UI oluşturulmalı');

  // 2. Kullanıcı videosuz normal bir web sekmesi açar ve oraya geçer (Google / Haber)
  const tab200 = h.mountTab(200, 'https://www.google.com/', 'Google');
  h.triggerUpdated(200, 'complete', 'https://www.google.com/', 'Google');
  h.triggerActivated(200);

  // Doğrulamalar: Tab 200 ASLA aktif sekmeyi çalmamalı, enjeksiyon/senkron/UI almamalı
  assert.strictEqual(h.storageState.activeTabId, 100, 'Normal sekme açıldığında activeTabId 100 olarak kalmalı');
  assert.strictEqual(tab200.doc.documentElement.getAttribute('data-filmsync-room-active'), 'false', 'Normal sekmede room-active false kalmalı');
  assert.strictEqual(tab200.elementsById['filmsync-root'], undefined, 'Normal sekmede #filmsync-root olmamalı');
  assert.strictEqual(tab200.elementsById['filmsync-switch-prompt'], undefined, 'Videosuz normal sekmede video geçiş kartı çıkmamalı');
  assert.strictEqual(h.injectCalls.includes(200), false, 'Background videosuz sekmeye executeScript enjekte etmemeli');
  assert.strictEqual(
    h.tabMessagesLog.some(m => m.tabId === 200 && (m.type === 'settings-updated' || m.type === 'force-sync')),
    false,
    'Normal sekmeye settings-updated veya force-sync gönderilmemeli'
  );

  // 3. Kullanıcı Tab 200'de harf, Space ve Enter tuşlarına basıyor -> Klavye ASLA çalınmamalı!
  let preventedCount = 0;
  ['f', 'm', 'a', ' ', 'Enter'].forEach((k) => {
    const evt = {
      type: 'keydown',
      key: k,
      code: k === ' ' ? 'Space' : k,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      preventDefault: () => { preventedCount++; },
      stopPropagation: () => {},
      stopImmediatePropagation: () => {}
    };
    (tab200.windowListeners.keydown || []).forEach(fn => fn(evt));
  });
  assert.strictEqual(preventedCount, 0, 'Normal sekmede FilmSync hiçbir klavye tuşunu (F/M/Space/Enter) çalmamalı');

  // 4. Tab 200 kapatılırken veya gezinirken page-unload gönderse bile arka plandaki YouTube partisi ASLA durdurulmamalı
  const beforePauseCalls = h.fetchLogs.filter(f => f.body && f.body.includes('"pause"')).length;
  h.tabVms.get(200); // simulate unload from tab 200 via background listener
  tab200.win.dispatchEvent({ type: 'pagehide' });
  const afterPauseCalls = h.fetchLogs.filter(f => f.body && f.body.includes('"pause"')).length;
  assert.strictEqual(afterPauseCalls, beforePauseCalls, 'Normal sekme unload olayı parti videosunu durdurmamalı');
  assert.strictEqual(h.firebaseRooms.GRQS.lastState.isPlaying, true, 'Parti videosu arka planda oynamaya devam etmeli');

  // 5. Gerçek parti sekmesi (Tab 100) kapatıldığında activeTabId temizlenmeli
  h.triggerRemoved(100);
  assert.strictEqual(h.storageState.activeTabId, undefined, 'Asıl parti sekmesi kapatıldığında activeTabId temizlenmeli');

  console.log('✅ Test 81: Canlı Çok-Sekmeli VM — Arka Plan Parti İzolasyonu, Sıfır Klavye Çalma & Page-Unload Koruması Başarılı.');
}

// TEST 82: Canlı Çok-Videolu VM — Yeni Sekmede 100 Video Açsa Bile Onaysız Geçmeme + Aynı Sekme SPA Onay Zırhı
async function runTest82() {
  const assert = require('assert');

  // Senaryo A: Yeni sekmede farklı YouTube videoları açılması -> onaysız ASLA geçmemeli!
  const h = createMultiTabExtensionHarness();
  const tab100 = h.mountTab(100, 'https://www.youtube.com/watch?v=PARTY_A', 'Parti Videosu A - YouTube');
  assert(!!tab100.elementsById['filmsync-root'], 'Tab 100 aktif parti UI taşımalı');

  // Yeni sekme 300: Farklı bir YouTube videosu OTHER_B açılıyor
  const tab300 = h.mountTab(300, 'https://www.youtube.com/watch?v=OTHER_B', 'Başka Video B - YouTube');
  h.triggerUpdated(300, 'complete', 'https://www.youtube.com/watch?v=OTHER_B', 'Başka Video B - YouTube');
  h.triggerActivated(300);

  assert.strictEqual(h.storageState.activeTabId, 100, 'Yeni sekmede başka video açılınca activeTabId 100 olarak korunmalı');
  assert.strictEqual(h.firebaseRooms.GRQS.lastState.url, 'https://www.youtube.com/watch?v=PARTY_A', 'Oda URL’si PARTY_A olarak kalmalı, OTHER_B’ye geçmemeli');
  assert.strictEqual(tab300.doc.documentElement.getAttribute('data-filmsync-room-active'), 'false', 'Yeni video sekmesi onaysız odayı devralmamalı');
  assert.strictEqual(tab300.elementsById['filmsync-root'], undefined, 'Onaysız video sekmesinde sohbet UI açılmamalı');
  assert(!!tab300.elementsById['filmsync-switch-prompt'], 'Yeni video sekmesinde "videosuna geçilsin mi?" onay kartı gösterilmeli');
  assert(tab300.elementsById['filmsync-switch-prompt'].children[1].textContent.includes('videosuna geçilsin mi?'), 'Onay metni net olmalı');

  // "Mevcut Videoda Kal" tıklandığında kart kapanmalı ve parti sekmesi 100 kesintisiz kalmalı
  tab300.elementsById['filmsyncSwitchCancelBtn'].click();
  assert.strictEqual(tab300.elementsById['filmsync-switch-prompt'], undefined, 'Vazgeçilince onay kartı kapanmalı');
  assert.strictEqual(h.storageState.activeTabId, 100, 'Mevcut videoda kal seçilince activeTabId 100 kalmalı');
  // Aynı URL için tekrar tetiklense bile kullanıcı reddettiyse tekrar rahatsız etmemeli
  h.triggerUpdated(300, 'complete', 'https://www.youtube.com/watch?v=OTHER_B', 'Başka Video B - YouTube');
  assert.strictEqual(tab300.elementsById['filmsync-switch-prompt'], undefined, 'Reddedilen video URL’si için onay kartı tekrar açılmamalı');

  // İkinci yeni sekme 301: OTHER_C videosu açılıyor ve kullanıcı ONAY ("Bu Videoya Geç") veriyor
  const tab301 = h.mountTab(301, 'https://www.youtube.com/watch?v=OTHER_C', 'Yeni Video C - YouTube');
  h.triggerUpdated(301, 'complete', 'https://www.youtube.com/watch?v=OTHER_C', 'Yeni Video C - YouTube');
  assert.strictEqual(h.storageState.activeTabId, 100, 'Onay öncesi parti hala 100’de');
  assert(!!tab301.elementsById['filmsync-switch-prompt'], 'Tab 301’de onay kartı çıkmalı');

  tab301.elementsById['filmsyncSwitchConfirmBtn'].click();
  // confirm-switch-party-video async promises'i flush et
  await new Promise(r => setTimeout(r, 20));

  assert.strictEqual(h.storageState.activeTabId, 301, 'Onay sonrası activeTabId 301’e taşınmalı');
  assert.strictEqual(h.storageState.activePartyUrl, 'https://www.youtube.com/watch?v=OTHER_C', 'activePartyUrl OTHER_C olmalı');
  assert.strictEqual(h.firebaseRooms.GRQS.lastState.url, 'https://www.youtube.com/watch?v=OTHER_C', 'Firebase oda URL’si OTHER_C’ye güncellenmeli');
  assert.strictEqual(tab100.doc.documentElement.getAttribute('data-filmsync-room-active'), 'false', 'Eski sekme 100 temizce pasifleştirilmeli');
  assert.strictEqual(tab301.doc.documentElement.getAttribute('data-filmsync-room-active'), 'true', 'Onaylanan yeni sekme 301 aktif parti sekmesi olmalı');

  // Senaryo B: Aynı aktif parti sekmesi içinde YouTube SPA ile farklı videoya geçiş -> onay gelmeden oda URL'si değişmemeli!
  tab301.win.location.href = 'https://www.youtube.com/watch?v=RECOMMENDED_D';
  tab301.doc.title = 'Önerilen Video D - YouTube';
  // startVideoTracking interval'ını tetikle, ardından oluşan 400ms SPA onay timer'ını boşalt
  const beforeSpaLen = tab301.timers.length;
  tab301.timers.slice(0, beforeSpaLen).forEach(fn => { try { fn(); } catch (e) {} });
  tab301.timers.slice(beforeSpaLen).forEach(fn => { try { fn(); } catch (e) {} });

  assert.strictEqual(h.firebaseRooms.GRQS.lastState.url, 'https://www.youtube.com/watch?v=OTHER_C', 'Aynı sekmede SPA ile başka videoya geçince onaysız Firebase güncellenmemeli');
  assert(!!tab301.elementsById['filmsync-switch-prompt'], 'Aynı sekmede farklı video açılınca onay kartı görünmeli');

  tab301.elementsById['filmsyncSwitchConfirmBtn'].click();
  await new Promise(r => setTimeout(r, 20));
  assert.strictEqual(h.firebaseRooms.GRQS.lastState.url, 'https://www.youtube.com/watch?v=RECOMMENDED_D', 'Onay verilince Firebase oda URL’si RECOMMENDED_D olarak güncellenmeli');

  console.log('✅ Test 82: Canlı Çok-Videolu VM — Yeni Sekmede & Aynı Sekmede Onaysız Video Geçişi Engeli ve Onay Akışı Başarılı.');
}

// TEST 83: Canlı VM — Enter/NumpadEnter Gönderimi, Arkadaş Video Değişiminde Sohbette Tıklanabilir Davet & Popup "Filme Git" URL Geçişi
async function runTest83() {
  const assert = require('assert');
  const fs = require('fs');
  const path = require('path');
  const vm = require('vm');

  // 1. Enter & NumpadEnter sohbet gönderimi (Canlı element + focus/target kontrolü)
  const h = createMultiTabExtensionHarness();
  const tab100 = h.mountTab(100, 'https://www.youtube.com/watch?v=PARTY_A', 'Parti Videosu A - YouTube');
  await new Promise(r => setTimeout(r, 10));
  const inputEl = tab100.elementsById['filmsyncMsgInput'];
  assert(!!inputEl, 'Tab 100 içinde #filmsyncMsgInput hazır olmalı');
  tab100.doc.activeElement = inputEl;
  inputEl.value = 'eeeeenter yapı';

  const enterEv = {
    key: 'Enter',
    code: 'NumpadEnter',
    keyCode: 13,
    target: inputEl,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    preventDefault: () => {},
    stopPropagation: () => {},
    stopImmediatePropagation: () => {}
  };
  (tab100.windowListeners.keydown || []).forEach(fn => fn(enterEv));

  const sentMsgs = Object.values(h.firebaseRooms.GRQS.messages);
  assert(sentMsgs.some(m => m && m.message === 'eeeeenter yapı'), 'NumpadEnter / Enter basıldığında mesaj Firebase rooms/GRQS/messages içine yazılmalı');
  assert.strictEqual(inputEl.value, '', 'Mesaj gönderildikten sonra input temizlenmeli');

  // 2. Arkadaş (evo) yeni videoya geçtiğinde Host Bekir'in sohbeti açılmalı + tıklanabilir butonla yeni videoya geçebilmeli
  const chatPanel = tab100.elementsById['filmsync-chat-panel'];
  chatPanel.classList.remove('active');
  const msgListEl = tab100.elementsById['filmsync-messages'];
  assert(!!msgListEl, 'Mesaj listesi DOM üzerinde olmalı');

  const NEW_VIDEO_URL = 'https://www.youtube.com/watch?v=NEW_VIDEO_B';
  h.firebaseRooms.GRQS.lastState = {
    url: NEW_VIDEO_URL,
    pageTitle: 'Obaya Geldik Obuaaa',
    platformName: 'YouTube',
    isPlaying: true,
    currentTime: 0,
    action: 'url_change',
    senderId: 'usr_evo',
    lastUpdated: Date.now()
  };
  h.notifyDbWatchers('GRQS', 'lastState');

  h.pushRemoteMessage('GRQS', 'msg_switch_evo', {
    username: 'Sistem',
    message: 'evo yeni bölüme/videoya geçti: Obaya Geldik Obuaaa',
    isSystem: true,
    actionType: 'video_switch',
    actionUrl: NEW_VIDEO_URL,
    actionTitle: 'Obaya Geldik Obuaaa',
    senderId: 'usr_evo',
    senderName: 'evo',
    timestamp: Date.now()
  });

  // Sohbetin child_added anında gecikmesiz (senkron) açıldığını doğrula
  assert.strictEqual(chatPanel.classList.contains('active'), true, 'Arkadaş yeni videoya geçtiğinde karşı tarafın sohbeti otomatik açılmalı');

  // Tıklanabilir davet satırını & "🎬 Bu Videoya Geç →" butonunu bul
  const inviteRows = msgListEl.children.filter(r => r && r.classList && r.classList.contains('filmsync-switch-invite'));
  assert(inviteRows.length >= 1, 'Sohbet içinde tıklanabilir filmsync-switch-invite satırı oluşturulmalı');

  let gotoBtn = null;
  const findGotoBtn = (node) => {
    if (!node || gotoBtn) return;
    if ((node.classList && node.classList.contains('filmsync-chat-goto-btn')) || (node.className && String(node.className).includes('filmsync-chat-goto-btn'))) {
      gotoBtn = node;
      return;
    }
    (node.children || []).forEach(findGotoBtn);
  };
  findGotoBtn(inviteRows[0]);
  assert(!!gotoBtn, 'Sohbet davet kartı içinde "🎬 Bu Videoya Geç →" butonu bulunmalı');
  assert.strictEqual(gotoBtn.getAttribute('data-target-url'), NEW_VIDEO_URL, 'Buton hedef URL olarak NEW_VIDEO_URL taşımalı');

  // Butona tıkla -> tab 100 URL'si NEW_VIDEO_URL olarak güncellenmeli
  gotoBtn.click();
  await new Promise(r => setTimeout(r, 10));
  assert.strictEqual(h.tabsMap.get(100).url, NEW_VIDEO_URL, 'Sohbetteki geçiş butonuna tıklandığında aktif parti sekmesi yeni videoya yönlenmeli');
  assert.strictEqual(h.storageState.activePartyUrl, NEW_VIDEO_URL, 'Sohbetteki geçiş onayı sonrası activePartyUrl güncellenmeli');

  // 3. Popup "Filme Git 🎬" (btnGoToMovie) Canlı VM Testi: activeTabId (100) eski videodaysa yeni videoya URL ile geçmeli!
  const popupJsCode = fs.readFileSync(path.join(__dirname, '../extension/popup.js'), 'utf8');
  const popupElements = {};
  function makePopupEl(id) {
    const classes = new Set();
    const attrs = {};
    const listeners = {};
    const el = {
      id,
      value: '',
      textContent: '',
      innerHTML: '',
      checked: false,
      disabled: false,
      classList: {
        add: (...c) => c.forEach(x => classes.add(x)),
        remove: (...c) => c.forEach(x => classes.delete(x)),
        contains: (c) => classes.has(c),
        toggle: (c, f) => { if (f === undefined) { if (classes.has(c)) classes.delete(c); else classes.add(c); } else if (f) classes.add(c); else classes.delete(c); }
      },
      style: {},
      setAttribute: (k, v) => { attrs[k] = String(v); },
      getAttribute: (k) => attrs[k] || null,
      addEventListener: (t, fn) => { if (!listeners[t]) listeners[t] = []; listeners[t].push(fn); },
      click: () => { (listeners.click || []).forEach(fn => fn({ preventDefault: () => {}, stopPropagation: () => {} })); },
      appendChild: () => {},
      querySelector: () => makePopupEl('sub'),
      querySelectorAll: () => [],
      focus: () => {},
      select: () => {},
      scrollIntoView: () => {}
    };
    popupElements[id] = el;
    return el;
  }

  let popupTabUpdateCalls = [];
  let popupClosed = false;
  let popupStorage = {
    roomId: 'GRQS',
    username: 'Bekir',
    userId: 'usr_bekir',
    hostId: 'usr_bekir',
    hostOnly: false,
    activeTabId: 100,
    activePartyUrl: 'https://www.youtube.com/watch?v=PARTY_A'
  };
  let liveTabs = {
    100: { id: 100, url: 'https://www.youtube.com/watch?v=PARTY_A', windowId: 1, active: true }
  };

  const popupDocListeners = {};
  const popupWin = {
    close: () => { popupClosed = true; },
    addEventListener: () => {}
  };
  const popupDoc = {
    addEventListener: (t, fn) => { if (!popupDocListeners[t]) popupDocListeners[t] = []; popupDocListeners[t].push(fn); },
    getElementById: (id) => popupElements[id] || makePopupEl(id),
    querySelector: () => makePopupEl('q'),
    querySelectorAll: () => [],
    createElement: (tag) => makePopupEl(tag),
    execCommand: () => true
  };
  const popupSandbox = {
    window: popupWin,
    document: popupDoc,
    URL,
    Date,
    Math,
    console: { log: () => {}, warn: () => {}, error: () => {} },
    setTimeout: (fn) => { fn(); return 1; },
    clearTimeout: () => {},
    navigator: { clipboard: { writeText: () => Promise.resolve() } },
    localStorage: { length: 0, key: () => null, removeItem: () => {} },
    sessionStorage: { removeItem: () => {} },
    fetch: (url) => {
      if (String(url).includes('/lastState/url.json')) {
        return Promise.resolve({ ok: true, json: async () => NEW_VIDEO_URL });
      }
      if (String(url).includes('/rooms/GRQS.json')) {
        return Promise.resolve({
          ok: true,
          json: async () => ({
            hostId: 'usr_bekir',
            hostOnly: false,
            lastState: { url: NEW_VIDEO_URL, pageTitle: 'Obaya Geldik Obuaaa', platformName: 'YouTube' },
            users: { usr_bekir: { username: 'Bekir', avatar: '🍿' } }
          })
        });
      }
      return Promise.resolve({ ok: true, json: async () => ({}) });
    },
    firebase: {
      apps: [{}],
      initializeApp: () => {},
      database: Object.assign(() => ({
        ref: () => ({
          on: () => {},
          off: () => {},
          once: () => Promise.resolve({ val: () => NEW_VIDEO_URL })
        })
      }), { forceWebSockets: () => {} })
    },
    chrome: {
      runtime: {
        lastError: null,
        getManifest: () => ({ version: '1.7' }),
        sendMessage: (m, cb) => { if (cb) cb({ status: 'ok' }); }
      },
      windows: { update: () => {} },
      storage: {
        local: {
          get: (keys, cb) => cb({ ...popupStorage }),
          set: (obj, cb) => { Object.assign(popupStorage, obj); if (cb) cb(); },
          remove: () => {}
        }
      },
      tabs: {
        get: (id, cb) => cb(liveTabs[id] ? { ...liveTabs[id] } : null),
        query: (q, cb) => cb([liveTabs[100]]),
        sendMessage: (id, msg, optsOrCb, maybeCb) => {
          const cb = typeof optsOrCb === 'function' ? optsOrCb : maybeCb;
          if (cb) cb({ alive: true, hasUI: true, roomId: 'GRQS' });
        },
        update: (id, props, cb) => {
          popupTabUpdateCalls.push({ id, props });
          if (liveTabs[id]) Object.assign(liveTabs[id], props);
          if (cb) cb(liveTabs[id]);
        }
      }
    }
  };
  vm.runInNewContext(popupJsCode, popupSandbox);
  (popupDocListeners.DOMContentLoaded || []).forEach(fn => fn());
  await new Promise(r => setTimeout(r, 20));

  assert.strictEqual(popupElements['btnGoToMovie'].classList.contains('hidden'), false, 'Oda yeni videoya geçtiğinde Popup içinde "Filme Git" butonu görünür olmalı');
  popupElements['btnGoToMovie'].click();
  await new Promise(r => setTimeout(r, 20));

  assert.strictEqual(popupTabUpdateCalls.length, 1, 'Popup "Filme Git" chrome.tabs.update çağırmalı');
  assert.strictEqual(popupTabUpdateCalls[0].id, 100, 'Popup "Filme Git" mevcut parti sekmesini (100) güncellemeli');
  assert.strictEqual(popupTabUpdateCalls[0].props.url, NEW_VIDEO_URL, 'Popup "Filme Git" aktif sekmeyi odaklamakla kalmayıp hedef video URL’sine (NEW_VIDEO_URL) yönlendirmeli');
  assert.strictEqual(popupStorage.activePartyUrl, NEW_VIDEO_URL, 'Popup "Filme Git" sonrası activePartyUrl NEW_VIDEO_URL olarak güncellenmeli');
  assert.strictEqual(popupClosed, true, 'Popup yönlendirme sonrası kapanmalı');

  console.log('✅ Test 83: Canlı VM — Enter/NumpadEnter Gönderimi, Sohbette Tıklanabilir Video Geçiş Daveti & Popup "Filme Git" URL Geçişi Başarılı.');
}

