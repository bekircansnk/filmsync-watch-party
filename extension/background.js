// Film Partisi Background Service Worker
const DEFAULT_DIZIPAL_URL = 'https://dizipal1590.com/';
const DIZIPAL_SHORTLINK_URL = 'https://t.ly/dizipalgiris';
const UPDATE_MANIFEST_URL = 'https://bekircansnk.github.io/filmsync-watch-party/version.json';
const UPDATE_MANIFEST_FALLBACK_URL = 'https://raw.githubusercontent.com/bekircansnk/filmsync-watch-party/main/docs/version.json';
const UPDATE_PORTAL_URL = 'https://bekircansnk.github.io/filmsync-watch-party/';
const UPDATE_ALARM_NAME = 'filmsync-update-check';
const ALLOWED_FILENAMES = ['film-partisi-extension.zip', 'FilmPartisi-Guncelle.bat', 'FilmPartisi-Guncelle.command'];
let lastDiskCheckTs = 0;

function compareSemver(a, b) {
  const pa = String(a || '0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const pb = String(b || '0').replace(/^v/i, '').split('.').map(n => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length, 3);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

async function checkDiskHotReload() {
  try {
    if (!chrome.runtime || !chrome.runtime.getManifest || !chrome.runtime.getURL) return false;
    const currentVersion = chrome.runtime.getManifest().version || '0.0.0';
    const resp = await fetch(`${chrome.runtime.getURL('version.json')}?t=${Date.now()}`, { cache: 'no-store' });
    if (!resp || !resp.ok) return false;
    const diskData = await resp.json();
    if (diskData && diskData.version && compareSemver(diskData.version, currentVersion) > 0) {
      try {
        if (chrome.action && chrome.action.setBadgeText) {
          chrome.action.setBadgeText({ text: '' });
        }
      } catch (e) {}
      try {
        chrome.storage.local.set({
          updateInfo: {
            hasUpdate: false,
            currentVersion: diskData.version,
            latestVersion: diskData.version,
            notes: diskData.notes || '',
            autoReloadedAt: Date.now()
          }
        }, () => {
          chrome.runtime.reload();
        });
      } catch (e) {
        chrome.runtime.reload();
      }
      return true;
    }
  } catch (e) {}
  return false;
}

async function fetchRemoteUpdateManifest() {
  const candidates = [UPDATE_MANIFEST_URL, UPDATE_MANIFEST_FALLBACK_URL];
  let lastErr = null;
  for (const baseUrl of candidates) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 6000);
      const resp = await fetch(`${baseUrl}?t=${Date.now()}`, { cache: 'no-store', signal: ctrl.signal });
      clearTimeout(timer);
      if (!resp || !resp.ok) {
        lastErr = new Error(`HTTP ${resp ? resp.status : 'network_error'}`);
        continue;
      }
      return await resp.json();
    } catch (e) {
      lastErr = e;
    }
  }
  throw lastErr || new Error('manifest_unreachable');
}

async function checkForUpdates() {
  if (await checkDiskHotReload()) {
    return { reloaded: true };
  }
  const currentVersion = (chrome.runtime && chrome.runtime.getManifest) ? (chrome.runtime.getManifest().version || '0.0.0') : '0.0.0';
  try {
    const remote = await fetchRemoteUpdateManifest();
    const latestVersion = (remote && remote.version) ? String(remote.version) : currentVersion;
    const hasUpdate = compareSemver(latestVersion, currentVersion) > 0;
    const updateInfo = {
      hasUpdate,
      currentVersion,
      latestVersion,
      notes: (remote && remote.notes) || '',
      zipUrl: (remote && remote.zipUrl) || `${UPDATE_PORTAL_URL}film-partisi-extension.zip`,
      portalUrl: (remote && remote.portalUrl) || UPDATE_PORTAL_URL,
      macInstallerUrl: (remote && remote.macInstallerUrl) || `${UPDATE_PORTAL_URL}kurulum-mac.command`,
      winInstallerUrl: (remote && remote.winInstallerUrl) || `${UPDATE_PORTAL_URL}kurulum-windows.bat`,
      sha256: (remote && remote.sha256) || '',
      checkedAt: Date.now()
    };
    chrome.storage.local.set({ updateInfo });
    try {
      if (chrome.action && chrome.action.setBadgeText) {
        chrome.action.setBadgeText({ text: hasUpdate ? 'YENİ' : '' });
        if (hasUpdate && chrome.action.setBadgeBackgroundColor) {
          chrome.action.setBadgeBackgroundColor({ color: '#2ed573' });
        }
      }
    } catch (e) {}
    return updateInfo;
  } catch (err) {
    return {
      hasUpdate: false,
      currentVersion,
      latestVersion: currentVersion,
      checkedAt: Date.now(),
      error: String(err)
    };
  }
}

function scheduleUpdateAlarm() {
  try {
    if (chrome.alarms && chrome.alarms.create) {
      chrome.alarms.create(UPDATE_ALARM_NAME, { periodInMinutes: 15 });
    }
  } catch (e) {}
}

// Aktif parti sekmesinin hâlâ tarayıcıda açık olup olmadığını doğrular
function checkActivePartyTabAlive(activeTabId, callback) {
  if (!activeTabId || typeof activeTabId !== 'number') {
    if (callback) callback(false, null);
    return;
  }
  try {
    chrome.tabs.get(activeTabId, (tab) => {
      if (chrome.runtime.lastError || !tab) {
        if (callback) callback(false, null);
      } else {
        if (callback) callback(true, tab);
      }
    });
  } catch (e) {
    if (callback) callback(false, null);
  }
}

// Sekmede (özellikle ana çerçeve frameId: 0 içinde) content.js ve sohbet arayüzünün aktif olduğundan emin olan zırhlı yardımcı
function ensureTabHasContentScriptAndUI(tabId, roomPayload = null, callback = null) {
  if (!tabId) {
    if (callback) callback();
    return;
  }
  const syncMsg = {
    type: 'settings-updated',
    forceOpenChat: !!(roomPayload && roomPayload.forceOpenChat),
    forceTakeover: !!(roomPayload && roomPayload.forceTakeover),
    activeTabId: roomPayload && roomPayload.activeTabId ? roomPayload.activeTabId : undefined,
    activePartyUrl: roomPayload && roomPayload.activePartyUrl ? roomPayload.activePartyUrl : undefined,
    roomId: roomPayload && roomPayload.roomId ? roomPayload.roomId : undefined,
    username: roomPayload && roomPayload.username ? roomPayload.username : undefined,
    userId: roomPayload && roomPayload.userId ? roomPayload.userId : undefined,
    hostId: roomPayload && roomPayload.hostId ? roomPayload.hostId : undefined,
    hostOnly: roomPayload && roomPayload.hostOnly !== undefined ? roomPayload.hostOnly : undefined,
    selectedAvatar: roomPayload && roomPayload.selectedAvatar ? roomPayload.selectedAvatar : undefined
  };

  const shouldForceSync = roomPayload ? (roomPayload.forceSync !== false) : true;

  // Önce doğrudan ana pencereyi (frameId: 0) yokla; yan reklam/about:blank iframelerinin sahte yanıt dönmesini engelle!
  chrome.tabs.sendMessage(tabId, { type: 'ping-content' }, { frameId: 0 }, (resp) => {
    const needsInject = Boolean(chrome.runtime.lastError || !resp || !resp.alive);
    if (needsInject && chrome.scripting && chrome.scripting.executeScript) {
      chrome.scripting.executeScript({
        target: { tabId: tabId, frameIds: [0] },
        files: ['libs/firebase-app.js', 'libs/firebase-database.js', 'content.js']
      }, () => {
        if (chrome.runtime.lastError) {}
        chrome.scripting.executeScript({
          target: { tabId: tabId, allFrames: true },
          files: ['libs/firebase-app.js', 'libs/firebase-database.js', 'content.js']
        }, () => {
          if (chrome.runtime.lastError) {}
        });
        setTimeout(() => {
          chrome.tabs.sendMessage(tabId, syncMsg, { frameId: 0 }, () => {
            if (chrome.runtime.lastError) {}
          });
          chrome.tabs.sendMessage(tabId, syncMsg, () => {
            if (chrome.runtime.lastError) {}
          });
          if (shouldForceSync) {
            chrome.tabs.sendMessage(tabId, { type: 'force-sync', forceOpenChat: syncMsg.forceOpenChat }, () => {
              if (chrome.runtime.lastError) {}
              if (callback) callback();
            });
          } else if (callback) {
            callback();
          }
        }, 120);
      });
    } else {
      const alreadyAliveInRoom = Boolean(!needsInject && resp && resp.alive && resp.roomId && syncMsg.roomId && resp.roomId === syncMsg.roomId && resp.hasUI);
      if (alreadyAliveInRoom && !shouldForceSync) {
        if (callback) callback();
        return;
      }
      chrome.tabs.sendMessage(tabId, syncMsg, { frameId: 0 }, () => {
        if (chrome.runtime.lastError) {}
      });
      chrome.tabs.sendMessage(tabId, syncMsg, () => {
        if (chrome.runtime.lastError) {}
      });
      if (shouldForceSync) {
        chrome.tabs.sendMessage(tabId, { type: 'force-sync', forceOpenChat: syncMsg.forceOpenChat }, () => {
          if (chrome.runtime.lastError) {}
          if (callback) callback();
        });
      } else if (callback) {
        callback();
      }
    }
  });
}

// Eklenti kurulduğunda, güncellendiğinde veya yeniden başlatıldığında YALNIZCA aktif parti sekmesini kurtar
function reinjectContentScriptsIntoOpenTabs() {
  try {
    chrome.storage.local.get(['roomId', 'activeTabId', 'activePartyUrl', 'username', 'userId', 'hostId', 'hostOnly', 'selectedAvatar'], (res) => {
      if (!res || !res.roomId || !res.activeTabId) return;
      checkActivePartyTabAlive(res.activeTabId, (alive, tab) => {
        if (!alive || !tab || !tab.url) return;
        if (tab.url.startsWith('chrome://') || tab.url.startsWith('https://chrome.google.com/webstore')) return;
        if (tab.url.startsWith('http://') || tab.url.startsWith('https://')) {
          ensureTabHasContentScriptAndUI(res.activeTabId, {
            forceOpenChat: false,
            forceSync: false,
            activeTabId: res.activeTabId,
            activePartyUrl: res.activePartyUrl,
            roomId: res.roomId,
            username: res.username,
            userId: res.userId,
            hostId: res.hostId,
            hostOnly: res.hostOnly,
            selectedAvatar: res.selectedAvatar
          });
        }
      });
    });
  } catch (e) {}
}

chrome.runtime.onInstalled.addListener(() => {
  console.log('Film Partisi eklentisi hazır.');
  chrome.storage.local.get(['dizipalCurrentUrl'], (res) => {
    if (!res || !res.dizipalCurrentUrl) {
      chrome.storage.local.set({ dizipalCurrentUrl: DEFAULT_DIZIPAL_URL });
    }
  });
  reinjectContentScriptsIntoOpenTabs();
  scheduleUpdateAlarm();
  checkForUpdates();
});

if (chrome.runtime.onStartup) {
  chrome.runtime.onStartup.addListener(() => {
    reinjectContentScriptsIntoOpenTabs();
    scheduleUpdateAlarm();
    checkForUpdates();
  });
}

if (chrome.alarms && chrome.alarms.onAlarm) {
  chrome.alarms.onAlarm.addListener((alarm) => {
    if (alarm && alarm.name === UPDATE_ALARM_NAME) {
      checkForUpdates();
    }
  });
}

// Metin/HTML içerisinden en güncel dizipalXXXX.com adresini ayıklayan yardımcı
function extractDizipalDomainFromText(text) {
  if (!text || typeof text !== 'string') return null;
  const regex = /dizipal(\d{2,5})\.(com|org|net|tv|link|uk|cc|xyz|club|site|online|fun|me|io|co|in|pro|live)/gi;
  let match;
  let bestDomain = null;
  let bestNum = 0;
  while ((match = regex.exec(text)) !== null) {
    const num = parseInt(match[1], 10);
    const tld = match[2].toLowerCase();
    // İlk karşılaşılan (arama sonucunda en üstte çıkan) veya geçerli aralıktaki domaini seç
    if (!bestDomain && num >= 100 && num <= 99999) {
      bestDomain = `https://dizipal${num}.${tld}/`;
      bestNum = num;
    }
  }
  return bestDomain;
}

// Güncel Dizipal Adresini Arama Motorları ve Yönlendirme Zincirinden Otomatik Çözümleyen Motor
async function resolveLatestDizipalUrl(fallbackUrl = DEFAULT_DIZIPAL_URL) {
  // 1. Önce mevcut/bilinen adrese erişilebiliyor mu hızlıca kontrol et (2.2s timeout)
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 2200);
    const probeResp = await fetch(fallbackUrl, { method: 'GET', cache: 'no-store', signal: ctrl.signal });
    clearTimeout(timer);
    if (probeResp && (probeResp.ok || probeResp.status === 403 || probeResp.status === 503)) {
      const finalUrl = probeResp.url || fallbackUrl;
      const extracted = extractDizipalDomainFromText(finalUrl);
      if (extracted) {
        chrome.storage.local.set({ dizipalCurrentUrl: extracted });
        return extracted;
      }
      return fallbackUrl;
    }
  } catch (e) {
    // Mevcut domain engellenmiş veya düşmüş olabilir -> Arama ve kısa link çözümleyiciye geç
  }

  // 2. t.ly/dizipalgiris ve Arama Motorlarından En Üstteki Güncel Dizipal Adresini Bul
  const searchEndpoints = [
    DIZIPAL_SHORTLINK_URL,
    'https://html.duckduckgo.com/html/?q=dizipal+guncel+giris+adresi',
    'https://www.bing.com/search?q=dizipal+guncel+giris'
  ];

  for (const endpoint of searchEndpoints) {
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 3000);
      const res = await fetch(endpoint, { cache: 'no-store', signal: ctrl.signal });
      clearTimeout(timer);

      const fromFinalUrl = extractDizipalDomainFromText(res.url || '');
      if (fromFinalUrl) {
        chrome.storage.local.set({ dizipalCurrentUrl: fromFinalUrl });
        return fromFinalUrl;
      }

      const bodyText = await res.text();
      const fromBody = extractDizipalDomainFromText(bodyText);
      if (fromBody) {
        chrome.storage.local.set({ dizipalCurrentUrl: fromBody });
        return fromBody;
      }
    } catch (e) {}
  }

  // 3. Ardışık Numara Tarama (Örn: 1590 kapandıysa 1591..1595 arasını paralel yokla)
  const currentMatch = (fallbackUrl || '').match(/dizipal(\d+)/i);
  const baseNum = currentMatch ? parseInt(currentMatch[1], 10) : 1590;
  for (let offset = 1; offset <= 4; offset++) {
    const candidate = `https://dizipal${baseNum + offset}.com/`;
    try {
      const ctrl = new AbortController();
      const timer = setTimeout(() => ctrl.abort(), 1500);
      const res = await fetch(candidate, { method: 'HEAD', cache: 'no-store', signal: ctrl.signal });
      clearTimeout(timer);
      if (res && (res.ok || res.status === 403)) {
        chrome.storage.local.set({ dizipalCurrentUrl: candidate });
        return candidate;
      }
    } catch (e) {}
  }

  return fallbackUrl || DEFAULT_DIZIPAL_URL;
}

// Sekme Yönlendirme ve Bilgi Dinleyicisi
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (message.type === 'open-dizipal-direct') {
    chrome.storage.local.get(['dizipalCurrentUrl'], (st) => {
      const initialUrl = (st && st.dizipalCurrentUrl) ? st.dizipalCurrentUrl : (message.fallbackUrl || DEFAULT_DIZIPAL_URL);
      chrome.tabs.create({ url: initialUrl }, (createdTab) => {
        sendResponse({ status: 'success', opened: true, url: initialUrl });
        // Arka planda güncel adresi doğrula; adres değişmişse sekmeyi otomatik yeni adrese geçir
        resolveLatestDizipalUrl(initialUrl).then((resolvedUrl) => {
          if (resolvedUrl && resolvedUrl !== initialUrl && createdTab && createdTab.id) {
            chrome.tabs.update(createdTab.id, { url: resolvedUrl });
          }
        }).catch(() => {});
      });
    });
    return true;
  } else if (message.type === 'redirect-tab' && message.url) {
    const tabId = message.tabId || (sender && sender.tab ? sender.tab.id : null);
    const cleanRedirectUrl = normalizeMovieUrl(message.url) || message.url;
    if (tabId) {
      console.log(`[FilmSync Background] Sekme ${tabId} yeni adrese yönlendiriliyor: ${cleanRedirectUrl}`);
      lastSyncedMovieUrl = cleanRedirectUrl;
      if (syncMovieUrlTimer) {
        clearTimeout(syncMovieUrlTimer);
        syncMovieUrlTimer = null;
      }
      chrome.storage.local.set({
        activeTabId: tabId,
        activePartyUrl: cleanRedirectUrl,
        lastDispatchTs: Date.now()
      }, () => {
        chrome.tabs.update(tabId, { active: true, url: cleanRedirectUrl }, () => {
          sendResponse({ status: 'success', url: cleanRedirectUrl });
        });
      });
      return true;
    }
  } else if (message.type === 'activate-room-in-tab') {
    const targetTabId = message.tabId || (sender && sender.tab ? sender.tab.id : null);
    if (targetTabId) {
      ensureTabHasContentScriptAndUI(targetTabId, {
        forceOpenChat: message.forceOpenChat !== false,
        forceSync: message.forceSync !== false,
        forceTakeover: !!message.forceTakeover,
        activeTabId: message.activeTabId || targetTabId,
        activePartyUrl: message.activePartyUrl,
        roomId: message.roomId,
        username: message.username,
        userId: message.userId,
        hostId: message.hostId,
        hostOnly: message.hostOnly,
        selectedAvatar: message.selectedAvatar
      }, () => {
        sendResponse({ status: 'success' });
      });
      return true;
    }
    sendResponse({ status: 'no_tab' });
    return false;
  } else if (message.type === 'confirm-switch-party-video') {
    chrome.storage.local.get(['roomId', 'userId', 'username', 'hostId', 'hostOnly', 'selectedAvatar', 'activeTabId'], (res) => {
      if (!res || !res.roomId) {
        sendResponse({ status: 'no_room' });
        return;
      }
      const isHost = !res.hostId || res.userId === res.hostId;
      const canControlUrl = isHost || !res.hostOnly;
      if (!canControlUrl) {
        sendResponse({ status: 'forbidden' });
        return;
      }
      const targetTabId = message.tabId || (sender && sender.tab ? sender.tab.id : null);
      const previousTabId = res.activeTabId || null;
      const rawUrl = message.url || (sender && sender.tab ? sender.tab.url : '');
      const cleanUrl = normalizeMovieUrl(rawUrl);
      if (!targetTabId || !cleanUrl) {
        sendResponse({ status: 'invalid' });
        return;
      }

      const cleanTitle = (message.pageTitle || (sender && sender.tab ? sender.tab.title : '') || '').slice(0, 200);
      const platformName = (message.platformName || detectPlatformName(cleanUrl)).slice(0, 80);
      lastSyncedMovieUrl = cleanUrl;
      if (syncMovieUrlTimer) {
        clearTimeout(syncMovieUrlTimer);
        syncMovieUrlTimer = null;
      }

      chrome.storage.local.set({
        activeTabId: targetTabId,
        activePartyUrl: cleanUrl,
        lastDispatchTs: Date.now()
      }, () => {
        if (previousTabId && previousTabId !== targetTabId) {
          try {
            chrome.tabs.sendMessage(previousTabId, { type: 'deactivate-party-tab' }, { frameId: 0 }, () => {
              if (chrome.runtime.lastError) {}
            });
            chrome.tabs.sendMessage(previousTabId, { type: 'deactivate-party-tab' }, () => {
              if (chrome.runtime.lastError) {}
            });
          } catch (e) {}
        }

        if (!message.skipFirebaseWrite) {
          const patchPayload = {
            url: cleanUrl,
            pageTitle: cleanTitle,
            platformName: platformName,
            currentTime: 0,
            isPlaying: true,
            action: 'url_change',
            senderId: res.userId || 'system',
            lastUpdated: Date.now()
          };
          fetch(`https://movieparty-af87f-default-rtdb.firebaseio.com/rooms/${res.roomId}/lastState.json`, {
            method: 'PATCH',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(patchPayload)
          }).catch(err => console.error('[FilmSync Video Switch PATCH Hatası]', err));

          fetch(`https://movieparty-af87f-default-rtdb.firebaseio.com/rooms/${res.roomId}/messages.json`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              username: 'Sistem',
              message: `${res.username || 'Katılımcı'} yeni bölüme/videoya geçti${cleanTitle ? ': ' + cleanTitle : '.'}`,
              isSystem: true,
              actionType: 'video_switch',
              actionUrl: cleanUrl,
              actionTitle: cleanTitle,
              senderId: res.userId || '',
              senderName: res.username || 'Katılımcı',
              timestamp: Date.now()
            })
          }).catch(err => console.error('[FilmSync Video Switch Msg Hatası]', err));
        }

        ensureTabHasContentScriptAndUI(targetTabId, {
          forceOpenChat: false,
          forceSync: false,
          forceTakeover: true,
          activeTabId: targetTabId,
          activePartyUrl: cleanUrl,
          roomId: res.roomId,
          username: res.username,
          userId: res.userId,
          hostId: res.hostId,
          hostOnly: res.hostOnly,
          selectedAvatar: res.selectedAvatar
        }, () => {
          sendResponse({ status: 'success', activeTabId: targetTabId, url: cleanUrl });
        });
      });
    });
    return true;
  } else if (message.type === 'get-tab-id') {
    const tabId = sender.tab ? sender.tab.id : null;
    const topUrl = (sender.tab && sender.tab.url) ? sender.tab.url : '';
    const topTitle = (sender.tab && sender.tab.title) ? sender.tab.title : '';
    chrome.storage.local.get(['roomId', 'activeTabId', 'activePartyUrl'], (st) => {
      const storedActiveTabId = (st && st.activeTabId) || null;
      const storedPartyUrl = (st && st.activePartyUrl) || '';
      checkActivePartyTabAlive(storedActiveTabId, (alive, activeTab) => {
        const derivedPartyUrl = storedPartyUrl || (alive && activeTab && activeTab.url && isMovieWatchUrl(activeTab.url) ? normalizeMovieUrl(activeTab.url) : '');
        sendResponse({
          tabId: tabId,
          topUrl: topUrl,
          topTitle: topTitle,
          activeTabId: storedActiveTabId,
          activeTabAlive: alive,
          activePartyUrl: derivedPartyUrl
        });
      });
    });
    return true;
  } else if (message.type === 'page-unload') {
    const senderTabId = (sender && sender.tab && typeof sender.tab.id === 'number') ? sender.tab.id : null;
    chrome.storage.local.get(['activeTabId'], (st) => {
      if (st && st.activeTabId && senderTabId !== null && senderTabId !== st.activeTabId) {
        sendResponse({ status: 'ignored_non_party_tab' });
        return;
      }
      const { roomId, username, userId, currentTime, isHost, isWatchPage } = message;
      if (roomId && username) {
        // Video oynatılıyorsa (> 1s) veya aktif izleme sayfasında yetkili kullanıcı sayfayı yenilediyse filmi duraklat
        if ((typeof currentTime === 'number' && currentTime > 1.0) || (isWatchPage && isHost !== false)) {
          if (isHost !== false) {
            const patchBody = {
              action: 'pause',
              isPlaying: false,
              lastUpdated: Date.now(),
              senderId: (userId || 'unloaded_user') + '_reload'
            };
            if (typeof currentTime === 'number' && currentTime > 1.0) {
              patchBody.currentTime = currentTime;
            }

            fetch(`https://movieparty-af87f-default-rtdb.firebaseio.com/rooms/${roomId}/lastState.json`, {
              method: 'PATCH',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify(patchBody)
            }).catch(err => console.error('[FilmSync Unload Patch Hatası]', err));

            fetch(`https://movieparty-af87f-default-rtdb.firebaseio.com/rooms/${roomId}/messages.json`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                username: 'Sistem',
                message: `${username} sayfayı yeniledi, film duraklatıldı.`,
                isSystem: true,
                timestamp: Date.now()
              })
            }).catch(err => console.error('[FilmSync Unload Msg Hatası]', err));
          } else {
            fetch(`https://movieparty-af87f-default-rtdb.firebaseio.com/rooms/${roomId}/messages.json`, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({
                username: 'Sistem',
                message: `${username} sayfayı yeniledi.`,
                isSystem: true,
                timestamp: Date.now()
              })
            }).catch(err => console.error('[FilmSync Unload Msg Hatası]', err));
          }
        } else {
          fetch(`https://movieparty-af87f-default-rtdb.firebaseio.com/rooms/${roomId}/messages.json`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              username: 'Sistem',
              message: `${username} sayfayı yeniledi.`,
              isSystem: true,
              timestamp: Date.now()
            })
          }).catch(err => console.error('[FilmSync Unload Msg Hatası]', err));
        }

        // Otomatik zaman aşımı olan inaktif odaları temizle
        cleanupExpiredRoomsREST();
      }
      sendResponse({ status: 'success' });
    });
    return true;
  } else if (message.type === 'create-room') {
    const { roomId, hostId, username, avatar, hostOnly, isPublic, url, pageTitle, platformName } = message;
    const cleanRoomId = (roomId || '').trim().toUpperCase();
    const nowTs = Date.now();

    const roomData = {
      password: '',
      createdAt: nowTs,
      hostId: hostId,
      hostOnly: hostOnly || false,
      isPublic: isPublic !== false,
      users: {
        [hostId]: {
          username: username || 'Anonim',
          avatar: avatar || '🍿',
          lastActive: nowTs,
          lastSeen: nowTs
        }
      },
      lastState: {
        isPlaying: false,
        currentTime: 0,
        url: url ? normalizeMovieUrl(url) : '',
        pageTitle: (pageTitle || '').slice(0, 200),
        platformName: (platformName || detectPlatformName(url || '')).slice(0, 80),
        lastUpdated: nowTs
      }
    };

    const initialWatchUrl = (url && isMovieWatchUrl(url)) ? normalizeMovieUrl(url) : '';
    if (initialWatchUrl) {
      lastSyncedMovieUrl = initialWatchUrl;
      chrome.storage.local.set({ activePartyUrl: initialWatchUrl });
    } else {
      lastSyncedMovieUrl = '';
      chrome.storage.local.remove(['activePartyUrl']);
    }

    fetch(`https://movieparty-af87f-default-rtdb.firebaseio.com/rooms/${cleanRoomId}.json`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      cache: 'no-store',
      body: JSON.stringify(roomData)
    })
      .then(res => res.json())
      .then(data => sendResponse({ status: 'success', data }))
      .catch(err => sendResponse({ status: 'error', error: err.toString() }));

    return true;
  } else if (message.type === 'join-room') {
    const { roomId, userId, username, avatar } = message;
    const cleanRoomId = (roomId || '').trim().toUpperCase();

    // Doğrudan spesifik odayı çek (tüm veritabanını indirme!)
    fetch(`https://movieparty-af87f-default-rtdb.firebaseio.com/rooms/${cleanRoomId}.json`)
      .then(res => res.json())
      .then(roomData => {
        if (!roomData) {
          sendResponse({ status: 'not_found' });
          return;
        }

        const roomWatchUrl = (roomData.lastState && roomData.lastState.url && isMovieWatchUrl(roomData.lastState.url))
          ? normalizeMovieUrl(roomData.lastState.url)
          : '';
        if (roomWatchUrl) {
          lastSyncedMovieUrl = roomWatchUrl;
          chrome.storage.local.set({ activePartyUrl: roomWatchUrl });
        }

        // Kullanıcıyı odaya ekle
        fetch(`https://movieparty-af87f-default-rtdb.firebaseio.com/rooms/${cleanRoomId}/users/${userId}.json`, {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            username: username || 'Anonim',
            avatar: avatar || '🍿',
            lastActive: Date.now()
          })
        })
          .then(() => sendResponse({ status: 'success', roomData, roomId: cleanRoomId, hostId: roomData.hostId }))
          .catch(err => sendResponse({ status: 'error', error: err.toString() }));
      })
      .catch(err => sendResponse({ status: 'error', error: err.toString() }));

    return true;
  } else if (message.type === 'check-update') {
    checkForUpdates()
      .then((updateInfo) => sendResponse({ status: 'success', updateInfo }))
      .catch((err) => sendResponse({ status: 'error', error: String(err) }));
    return true;
  } else if (message.type === 'download-update') {
    const rawUrl = (message && typeof message.url === 'string') ? message.url.trim() : '';
    const allowedPrefix1 = 'https://bekircansnk.github.io/filmsync-watch-party/';
    const allowedPrefix2 = 'https://github.com/bekircansnk/filmsync-watch-party/';
    const targetUrl = (rawUrl.startsWith(allowedPrefix1) || rawUrl.startsWith(allowedPrefix2))
      ? rawUrl
      : `${UPDATE_PORTAL_URL}film-partisi-extension.zip`;
    const safeFilename = (message && typeof message.filename === 'string' && ALLOWED_FILENAMES.includes(message.filename))
      ? message.filename
      : 'film-partisi-extension.zip';
    if (chrome.downloads && chrome.downloads.download) {
      chrome.downloads.download({
        url: targetUrl,
        filename: safeFilename,
        conflictAction: 'overwrite',
        saveAs: false
      }, (downloadId) => {
        if (chrome.runtime.lastError || !downloadId) {
          chrome.tabs.create({ url: targetUrl });
          sendResponse({ status: 'fallback_tab', url: targetUrl, filename: safeFilename });
        } else {
          sendResponse({ status: 'success', downloadId, url: targetUrl, filename: safeFilename });
        }
      });
      return true;
    }
    chrome.tabs.create({ url: targetUrl });
    sendResponse({ status: 'fallback_tab', url: targetUrl, filename: safeFilename });
    return false;
  } else if (message.type === 'open-extensions-page') {
    chrome.tabs.create({ url: 'chrome://extensions/' });
    sendResponse({ status: 'success' });
    return false;
  } else if (message.type === 'reload-extension') {
    sendResponse({ status: 'reloading' });
    setTimeout(() => {
      try { chrome.runtime.reload(); } catch (e) {}
    }, 80);
    return false;
  }
});

// Arka planda 3 saattir inaktif veya 24 saatliği geçmiş odaları temizleyen REST fonksiyonu
function cleanupExpiredRoomsREST() {
  fetch('https://movieparty-af87f-default-rtdb.firebaseio.com/rooms.json')
    .then(res => res.json())
    .then(rooms => {
      if (!rooms) return;
      const now = Date.now();
      const THREE_HOURS_MS = 3 * 60 * 60 * 1000;
      const TWENTY_FOUR_HOURS_MS = 24 * 60 * 60 * 1000;

      Object.entries(rooms).forEach(([rId, rData]) => {
        if (!rData || !rId || rId.length !== 4) return;
        const lastUpdated = (rData.lastState && rData.lastState.lastUpdated) ? rData.lastState.lastUpdated : 0;
        const users = rData.users || {};
        const activeUserCount = Object.keys(users).length;

        let latestUserActivity = lastUpdated;
        Object.values(users).forEach(u => {
          if (u.lastActive && u.lastActive > latestUserActivity) {
            latestUserActivity = u.lastActive;
          }
        });

        const isExpired24h = (lastUpdated > 0 && (now - lastUpdated > TWENTY_FOUR_HOURS_MS));
        const isInactive3h = (now - latestUserActivity > THREE_HOURS_MS);

        if (isExpired24h || (activeUserCount === 0 && isInactive3h)) {
          console.log(`[FilmSync Background İmha] Oda ${rId} siliniyor.`);
          fetch(`https://movieparty-af87f-default-rtdb.firebaseio.com/rooms/${rId}.json`, {
            method: 'DELETE'
          }).catch(err => console.error(`[FilmSync Delete Hatası ${rId}]`, err));
        }
      });
    })
    .catch(err => console.error('[FilmSync REST Cleanup Hatası]', err));
}

// Platform adını URL'den tespit eden yardımcı
function detectPlatformName(url) {
  if (!url || typeof url !== 'string') return 'Film Partisi';
  const u = url.toLowerCase();
  if (u.includes('netflix.com')) return 'Netflix';
  if (u.includes('youtube.com') || u.includes('youtu.be')) return 'YouTube';
  if (u.includes('primevideo.com') || u.includes('amazon.')) return 'Prime Video';
  if (u.includes('disneyplus.com')) return 'Disney+';
  if (u.includes('fullhdfilmizlesene')) return 'FullHDFilmizlesene';
  if (u.includes('hdfilmcehennemi')) return 'HDFilmCehennemi';
  if (u.includes('filmcehennemi')) return 'FilmCehennemi';
  if (u.includes('dizipal')) return 'Dizipal';
  if (u.includes('hdfilmizle')) return 'HDFilmİzle';
  if (u.includes('blutv.com')) return 'BluTV';
  if (u.includes('exxen.com')) return 'Exxen';
  if (u.includes('gain.tv')) return 'GAİN';
  if (u.includes('todtv.com')) return 'TOD';
  if (u.includes('tabii.com')) return 'tabii';
  if (u.includes('mubi.com')) return 'MUBI';
  if (u.includes('crunchyroll.com')) return 'Crunchyroll';
  if (u.includes('twitch.tv')) return 'Twitch';
  if (u.includes('kick.com')) return 'Kick';
  try {
    const parsed = new URL(url);
    return parsed.hostname.replace(/^www\./, '');
  } catch (e) {
    return 'Web Video';
  }
}

// Film/Dizi Adres Doğrulayıcı (Yalnızca gerçek oynatma sayfalarını hedefle, arama/browse sayfalarını filtrele)
function isMovieWatchUrl(url) {
  if (!url || typeof url !== 'string') return false;
  const u = url.toLowerCase();
  if (!u.startsWith('http://') && !u.startsWith('https://')) return false;

  // Arama motorları, eklenti sayfaları ve bilinen liste/browse sayfaları hariç
  if (u.includes('google.com/search') || u.includes('bing.com/search') || u.includes('yandex.com')) return false;
  if (u.includes('github.com/') || u.includes('github.io/filmsync')) return false;

  // Netflix: Sadece /watch/ aktif oynatma sayfasıdır (/browse ve /title fragmanları atlanır)
  if (u.includes('netflix.com')) {
    return u.includes('netflix.com/watch');
  }
  // YouTube: Sadece /watch veya /shorts aktif oynatma sayfasıdır (/feed, /results ve anasayfa atlanır)
  if (u.includes('youtube.com')) {
    return u.includes('youtube.com/watch') || u.includes('youtube.com/shorts/');
  }
  if (u.includes('youtu.be/')) return true;

  // Disney+: /video/ sayfası
  if (u.includes('disneyplus.com')) {
    return u.includes('disneyplus.com/video/') || u.includes('/video/');
  }

  // Amazon Prime Video
  if (u.includes('primevideo.com') || u.includes('amazon.')) {
    return u.includes('/detail') || u.includes('/watch') || u.includes('/gp/video') || u.includes('/region/');
  }

  // Bilinen Türk ve Global Film/Dizi Platformları
  if (
    u.includes('hdfilmcehennemi') ||
    u.includes('filmcehennemi') ||
    u.includes('fullhdfilmizlesene') ||
    u.includes('dizipal') ||
    u.includes('hdfilmizle') ||
    u.includes('filmizle') ||
    u.includes('jetfilmizle') ||
    u.includes('kultfilmler') ||
    u.includes('yabancidizi') ||
    u.includes('dizibox') ||
    u.includes('sezonlukdizi') ||
    u.includes('sinefy') ||
    u.includes('dizilla') ||
    u.includes('dizigom') ||
    u.includes('webteizle') ||
    u.includes('blutv.com') ||
    u.includes('exxen.com') ||
    u.includes('gain.tv') ||
    u.includes('todtv.com.tr') ||
    u.includes('tabii.com') ||
    u.includes('puhutv.com') ||
    u.includes('mubi.com') ||
    u.includes('crunchyroll.com')
  ) {
    return true;
  }

  return false;
}

// Film URL'lerini platform bazlı kanonik hale getiren motor
function normalizeMovieUrl(url) {
  if (!url || typeof url !== 'string') return '';
  try {
    const parsed = new URL(url);
    // Netflix: Sadece /watch/ID kısmını al, tüm trackId, tctx vb. parametreleri temizle!
    const netflixMatch = parsed.pathname.match(/\/watch\/(\d+)/);
    if (parsed.hostname.includes('netflix.com') && netflixMatch) {
      return `https://www.netflix.com/watch/${netflixMatch[1]}`;
    }
    // YouTube: v parametresini al
    if (parsed.hostname.includes('youtube.com')) {
      const v = parsed.searchParams.get('v');
      if (v) return `https://www.youtube.com/watch?v=${v}`;
      if (parsed.pathname.includes('/shorts/')) {
        return `https://www.youtube.com${parsed.pathname.replace(/\/$/, '')}`;
      }
    }
    if (parsed.hostname.includes('youtu.be')) {
      const v = parsed.pathname.replace(/^\//, '');
      if (v) return `https://www.youtube.com/watch?v=${v}`;
    }
    // Disney+: Sadece /video/ID kısmını al
    const disneyMatch = parsed.pathname.match(/\/video\/([a-zA-Z0-9-]+)/);
    if (parsed.hostname.includes('disneyplus.com') && disneyMatch) {
      return `https://www.disneyplus.com/video/${disneyMatch[1]}`;
    }
    // Prime Video / Amazon: ASIN tabanlı kanonik URL
    if (parsed.hostname.includes('primevideo.com') || parsed.hostname.includes('amazon.')) {
      const primeAsinMatch = parsed.pathname.match(/\/(?:gp\/video\/)?detail\/([A-Z0-9]{8,})/i) || parsed.pathname.match(/\/dp\/([A-Z0-9]{8,})/i);
      if (primeAsinMatch) {
        return `${parsed.origin}/detail/${primeAsinMatch[1].toUpperCase()}`;
      }
    }
    // Genel video siteleri: query ve hash'i kırp, trailing slash temizle
    return `${parsed.origin}${parsed.pathname}`.replace(/\/$/, '');
  } catch (e) {
    return url.split('?')[0].split('#')[0].replace(/\/$/, '');
  }
}

// İki URL'nin aynı filme/bölüme ait olup olmadığını doğrulayan karşılaştırıcı
function areUrlsSameMovie(url1, url2) {
  if (!url1 || !url2) return false;
  if (url1 === url2) return true;
  const n1 = normalizeMovieUrl(url1);
  const n2 = normalizeMovieUrl(url2);
  if (n1 && n2 && n1 === n2) return true;
  // Prime Video / Amazon bölgesel URL veya Dizipal numara değişse bile aynı film/bölüm yolunu eşleştir
  try {
    const p1 = new URL(url1);
    const p2 = new URL(url2);
    const isPrime1 = p1.hostname.includes('primevideo.com') || p1.hostname.includes('amazon.');
    const isPrime2 = p2.hostname.includes('primevideo.com') || p2.hostname.includes('amazon.');
    if (isPrime1 && isPrime2) {
      const asin1 = p1.pathname.match(/\/(?:gp\/video\/)?detail\/([A-Z0-9]{8,})/i) || p1.pathname.match(/\/dp\/([A-Z0-9]{8,})/i);
      const asin2 = p2.pathname.match(/\/(?:gp\/video\/)?detail\/([A-Z0-9]{8,})/i) || p2.pathname.match(/\/dp\/([A-Z0-9]{8,})/i);
      if (asin1 && asin2 && asin1[1].toUpperCase() === asin2[1].toUpperCase()) return true;
    }
    if (/dizipal\d*\./i.test(p1.hostname) && /dizipal\d*\./i.test(p2.hostname)) {
      const path1 = p1.pathname.replace(/\/$/, '');
      const path2 = p2.pathname.replace(/\/$/, '');
      if (path1 && path1.length > 1 && path1 === path2) return true;
    }
  } catch (e) {}
  return false;
}

let lastSyncedMovieUrl = '';
let syncMovieUrlTimer = null;

function sendPromptVideoSwitchMessage(tabId, payload) {
  if (!tabId || !payload || !payload.url) return;
  try {
    chrome.tabs.sendMessage(tabId, { type: 'prompt-video-switch', ...payload }, { frameId: 0 }, () => {
      if (chrome.runtime.lastError) {
        // Sadece yeni video onay kartı için yüklü olmayan izleme sekmelerinde content.js yoksa sessizce yoksay veya yalnız watch sekmesinde hazır olduğunda çalışır
      }
    });
  } catch (e) {}
}

function maybePromptOtherTabVideoSwitch(tabId, tab, res, activeTab) {
  if (!tabId || !tab || !tab.url || !isMovieWatchUrl(tab.url)) return;
  if (!res || !res.roomId) return;
  const isHost = !res.hostId || res.userId === res.hostId;
  const canControlUrl = isHost || !res.hostOnly;
  if (!canControlUrl) return;

  const pinnedUrl = res.activePartyUrl ||
    ((activeTab && activeTab.url && isMovieWatchUrl(activeTab.url)) ? normalizeMovieUrl(activeTab.url) : '');
  const cleanCandidate = normalizeMovieUrl(tab.url);
  if (!cleanCandidate) return;
  if (pinnedUrl && areUrlsSameMovie(cleanCandidate, pinnedUrl)) return;

  sendPromptVideoSwitchMessage(tabId, {
    roomId: res.roomId,
    url: cleanCandidate,
    pageTitle: tab.title || '',
    platformName: detectPlatformName(cleanCandidate),
    currentPartyUrl: pinnedUrl,
    currentPartyTitle: (activeTab && activeTab.title) || '',
    source: 'other-tab'
  });
}

// Sekme Güncellendiğinde Arka Planda Film Adresini Firebase'e Yaz (Yeni videoda kullanıcı onayı ister)
function syncCurrentTabMovieUrl(tabId, url, tabTitle = '') {
  if (!isMovieWatchUrl(url)) return;
  const cleanUrl = normalizeMovieUrl(url);

  chrome.storage.local.get(['roomId', 'userId', 'username', 'activeTabId', 'activePartyUrl', 'hostId', 'hostOnly'], (res) => {
    // Sadece aktif bir oda varsa ve bu sekme belirlenmiş aktif sekme ise yaz
    if (!res.roomId) return;
    if (res.activeTabId && res.activeTabId !== tabId) return;

    // Eğer "Yalnızca ben kontrol edeyim" (hostOnly) açıksa sadece host değiştirebilir.
    // Ancak serbest moddaysa (hostOnly === false) ve kullanıcı zaten aktif parti sekmesindeyse yeni bölüme geçebilir.
    const isHost = !res.hostId || res.userId === res.hostId;
    const canControlUrl = isHost || !res.hostOnly;
    if (!canControlUrl) {
      return;
    }

    const pinnedUrl = (res.activePartyUrl && isMovieWatchUrl(res.activePartyUrl)) ? res.activePartyUrl : '';
    if (pinnedUrl && !areUrlsSameMovie(cleanUrl, pinnedUrl)) {
      // Kullanıcı mevcut aktif videoyu kapatmadan aynı sekmede farklı videoya geçtiyse doğrudan geçme, onay iste!
      sendPromptVideoSwitchMessage(tabId, {
        roomId: res.roomId,
        url: cleanUrl,
        pageTitle: tabTitle || '',
        platformName: detectPlatformName(cleanUrl),
        currentPartyUrl: pinnedUrl,
        source: 'same-tab'
      });
      return;
    }

    if (areUrlsSameMovie(cleanUrl, lastSyncedMovieUrl)) return;

    if (syncMovieUrlTimer) clearTimeout(syncMovieUrlTimer);
    syncMovieUrlTimer = setTimeout(() => {
      const previousUrl = lastSyncedMovieUrl;
      lastSyncedMovieUrl = cleanUrl;
      chrome.storage.local.set({ activePartyUrl: cleanUrl });
      console.log(`[FilmSync Background] Canlı film adresi Firebase'e yazılıyor: ${cleanUrl}`);
      const payload = {
        url: cleanUrl,
        platformName: detectPlatformName(cleanUrl),
        senderId: res.userId || 'system'
      };
      if (tabTitle) {
        payload.pageTitle = tabTitle.slice(0, 200);
      }
      fetch(`https://movieparty-af87f-default-rtdb.firebaseio.com/rooms/${res.roomId}/lastState.json`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      }).then(() => {
        if (previousUrl && !areUrlsSameMovie(previousUrl, cleanUrl)) {
          console.log(`[FilmSync Background] ${res.username || 'Katılımcı'} yeni bölüme/filme geçti: ${cleanUrl}`);
        }
      }).catch(err => console.error('[FilmSync URL Sync Hatası]', err));
    }, 800);
  });
}

// Tab Olay Dinleyicileri (SPA içi URL değişiminde, Dizipal güncel domain takibinde ve sıkı sekme izolasyonunda tetikle)
chrome.tabs.onUpdated.addListener((tabId, changeInfo, tab) => {
  if ((changeInfo.status === 'complete' || changeInfo.url) && tab && tab.url) {
    try {
      const parsed = new URL(tab.url);
      // 1. Kullanıcı güncel bir dizipalXXXX.com adresine girdiğinde otomatik öğren ve kaydet
      if (/^dizipal\d*\.(com|org|net|tv|link|uk|cc|xyz|club|site|online|fun|me|io|co|in|pro|live)$/i.test(parsed.hostname.replace(/^www\./, ''))) {
        const latestOrigin = `${parsed.protocol}//${parsed.hostname}/`;
        chrome.storage.local.set({ dizipalCurrentUrl: latestOrigin });
      }
      // 2. t.ly/dizipalgiris sonrası Google aramasına düşüldüğünde sorguda dizipalXXXX.com varsa anında yönlendir
      if (parsed.hostname.includes('google.') && parsed.pathname === '/search') {
        const q = parsed.searchParams.get('q') || '';
        const directFromQuery = extractDizipalDomainFromText(q);
        if (directFromQuery) {
          chrome.storage.local.set({ dizipalCurrentUrl: directFromQuery });
          chrome.tabs.update(tabId, { url: directFromQuery });
          return;
        }
      }
    } catch (e) {}

    if (!(tab.url.startsWith('http://') || tab.url.startsWith('https://'))) return;

    chrome.storage.local.get(['roomId', 'username', 'userId', 'hostId', 'hostOnly', 'selectedAvatar', 'activeTabId', 'activePartyUrl'], (res) => {
      if (!res || !res.roomId) return;
      checkActivePartyTabAlive(res.activeTabId, (activeTabAlive, activeTab) => {
        if (res.activeTabId && activeTabAlive && tabId !== res.activeTabId) {
          // Aktif parti sekmesi arka planda açıkken başka sekmelere ASLA enjeksiyon/senkron yapma; yalnızca video sekmesiyse onay iste!
          if (isMovieWatchUrl(tab.url)) {
            maybePromptOtherTabVideoSwitch(tabId, tab, res, activeTab);
          }
          return;
        }

        if (res.activeTabId && activeTabAlive && tabId === res.activeTabId) {
          if (changeInfo.status === 'complete') {
            ensureTabHasContentScriptAndUI(tabId, {
              forceOpenChat: false,
              forceSync: false,
              activeTabId: tabId,
              activePartyUrl: res.activePartyUrl,
              roomId: res.roomId,
              username: res.username,
              userId: res.userId,
              hostId: res.hostId,
              hostOnly: res.hostOnly,
              selectedAvatar: res.selectedAvatar
            });
          }
          syncCurrentTabMovieUrl(tabId, tab.url, tab.title || '');
          return;
        }

        // Eski aktif sekme kapatıldıysa veya henüz sekme atanmadıysa, YALNIZCA izleme sekmelerini devral
        if (!res.activeTabId || !activeTabAlive) {
          if (isMovieWatchUrl(tab.url)) {
            chrome.storage.local.set({ activeTabId: tabId });
            if (changeInfo.status === 'complete') {
              ensureTabHasContentScriptAndUI(tabId, {
                forceOpenChat: false,
                forceSync: false,
                activeTabId: tabId,
                activePartyUrl: res.activePartyUrl,
                roomId: res.roomId,
                username: res.username,
                userId: res.userId,
                hostId: res.hostId,
                hostOnly: res.hostOnly,
                selectedAvatar: res.selectedAvatar
              });
            }
            syncCurrentTabMovieUrl(tabId, tab.url, tab.title || '');
          }
        }
      });
    });
  }
});

if (chrome.tabs && chrome.tabs.onActivated) {
  chrome.tabs.onActivated.addListener((activeInfo) => {
    const now = Date.now();
    if (now - lastDiskCheckTs >= 180000) {
      lastDiskCheckTs = now;
      checkDiskHotReload();
    }
    if (!activeInfo || !activeInfo.tabId) return;
    chrome.storage.local.get(['roomId', 'username', 'userId', 'hostId', 'hostOnly', 'selectedAvatar', 'activeTabId', 'activePartyUrl'], (res) => {
      if (res && res.roomId) {
        checkActivePartyTabAlive(res.activeTabId, (activeTabAlive, activeTab) => {
          chrome.tabs.get(activeInfo.tabId, (tab) => {
            if (chrome.runtime.lastError || !tab || !tab.url) return;
            if (!(tab.url.startsWith('http://') || tab.url.startsWith('https://'))) return;

            if (res.activeTabId && activeTabAlive && activeInfo.tabId !== res.activeTabId) {
              // Aktif parti sekmesi başka bir sekmede açıkken yeni geçilen sekmeye ASLA müdahale etme!
              if (isMovieWatchUrl(tab.url)) {
                maybePromptOtherTabVideoSwitch(activeInfo.tabId, tab, res, activeTab);
              }
              return;
            }

            if ((!res.activeTabId || !activeTabAlive) && !isMovieWatchUrl(tab.url)) {
              return;
            }

            if (!res.activeTabId || !activeTabAlive) {
              chrome.storage.local.set({ activeTabId: activeInfo.tabId });
            }

            ensureTabHasContentScriptAndUI(activeInfo.tabId, {
              forceOpenChat: false,
              forceSync: false,
              activeTabId: activeInfo.tabId,
              activePartyUrl: res.activePartyUrl,
              roomId: res.roomId,
              username: res.username,
              userId: res.userId,
              hostId: res.hostId,
              hostOnly: res.hostOnly,
              selectedAvatar: res.selectedAvatar
            });
          });
        });
      }
    });
  });
}

if (chrome.tabs && chrome.tabs.onRemoved) {
  chrome.tabs.onRemoved.addListener((removedTabId) => {
    chrome.storage.local.get(['roomId', 'activeTabId'], (res) => {
      if (res && res.roomId && res.activeTabId && res.activeTabId === removedTabId) {
        lastSyncedMovieUrl = '';
        chrome.storage.local.remove(['activeTabId']);
      }
    });
  });
}
