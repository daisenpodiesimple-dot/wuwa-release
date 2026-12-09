/**
 * @name __DISPLAY_NAME__ (V2 R2 云端热更新加载器)
 * @description 从 R2 v2-beta 清单拉取最新 __DISPLAY_NAME__ 模块化构建包，自带 IndexedDB 离线缓存兜底
 * @version __VERSION__-v2-loader
 */

(async () => {
  const BASE_URL = 'https://wuwaimages.dpdns.org/v2-beta/scripts';
  const MANIFEST_URL = `${BASE_URL}/manifest.json`;
  const SCRIPT_KEY = '__SCRIPT_KEY__';
  const DISPLAY_NAME = '__DISPLAY_NAME__';
  const VERIFY_TOKEN = '__VERIFY_TOKEN__';
  const DB_NAME = 'wuwaHotUpdateV2BetaDB';
  const STORE_NAME = 'bundles';
  const AUTO_UPDATE_DISABLED_KEY = 'wuwa_v2_auto_update_disabled';
  const MANIFEST_TIMEOUT_MS = 6000;
  const BUNDLE_TIMEOUT_MS = 15000;
  const FAST_MANIFEST_TIMEOUT_MS = SCRIPT_KEY === 'var_schema' ? 3000 : 1500;
  const FAST_BUNDLE_TIMEOUT_MS = 4000;
  const MAX_RETRIES = 1;
  const RACE_TIMEOUT = {};

  function isAutoUpdateDisabled() {
    try {
      const ls = (window.parent && window.parent.localStorage) || window.localStorage;
      return Boolean(ls && ls.getItem(AUTO_UPDATE_DISABLED_KEY) === '1');
    } catch (_) {
      return false;
    }
  }

  function logInfo(...args) {
    console.log(`[${DISPLAY_NAME} V2 Loader]`, ...args);
  }
  function logWarn(...args) {
    console.warn(`[${DISPLAY_NAME} V2 Loader]`, ...args);
  }

  function notifyUser(type, msg) {
    try {
      const t = (typeof toastr !== 'undefined' && toastr) || (window.parent && window.parent.toastr);
      if (t && typeof t[type] === 'function') t[type](msg, DISPLAY_NAME);
    } catch (_) {}
  }

  function formatVersionTime(isoStr) {
    if (!isoStr) return '未知时间';
    const d = new Date(isoStr);
    if (isNaN(d.getTime())) return String(isoStr);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function closeDB(db) {
    try {
      if (db) db.close();
    } catch (_) {}
  }

  function openCacheDB() {
    return new Promise((resolve, reject) => {
      const idb = (typeof indexedDB !== 'undefined' && indexedDB) || (window.parent && window.parent.indexedDB);
      if (!idb) return resolve(null);
      const req = idb.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => closeDB(db);
        resolve(db);
      };
      req.onerror = () => reject(req.error);
    });
  }

  async function readCache() {
    let db = null;
    try {
      db = await openCacheDB();
      if (!db) return null;
      return await new Promise((resolve) => {
        let result = null;
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(SCRIPT_KEY);
        req.onsuccess = () => { result = req.result || null; };
        tx.oncomplete = () => { closeDB(db); resolve(result); };
        tx.onerror = () => { closeDB(db); resolve(null); };
        tx.onabort = () => { closeDB(db); resolve(null); };
      });
    } catch (_) {
      closeDB(db);
      return null;
    }
  }

  async function writeCache(record) {
    let db = null;
    try {
      db = await openCacheDB();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record, SCRIPT_KEY);
        tx.oncomplete = () => { closeDB(db); resolve(); };
        tx.onerror = () => { closeDB(db); resolve(); };
        tx.onabort = () => { closeDB(db); resolve(); };
      });
    } catch (_) {
      closeDB(db);
    }
  }

  async function fetchWithTimeout(url, asJson, timeoutMs) {
    const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    const timer = ctrl ? setTimeout(() => ctrl.abort(), timeoutMs) : null;
    try {
      const res = await fetch(url, { cache: 'no-store', signal: ctrl ? ctrl.signal : undefined });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return asJson ? await res.json() : await res.text();
    } finally {
      if (timer) clearTimeout(timer);
    }
  }

  async function fetchWithRetry(url, asJson, timeoutMs, retries = MAX_RETRIES) {
    let lastErr = null;
    for (let attempt = 0; attempt <= retries; attempt++) {
      try {
        return await fetchWithTimeout(url, asJson, timeoutMs);
      } catch (err) {
        lastErr = err;
        if (attempt < retries) {
          await new Promise((r) => setTimeout(r, 500 * (attempt + 1)));
        }
      }
    }
    throw lastErr;
  }

  function fetchManifestShared(forceFresh = false) {
    const pWin = window.parent || window;
    const now = Date.now();
    const shared = pWin.__wuwaV2ManifestFetch;
    if (!forceFresh && shared && shared.promise && now - shared.ts < 5000) {
      return shared.promise;
    }
    const promise = fetchWithRetry(`${MANIFEST_URL}?t=${now}`, true, MANIFEST_TIMEOUT_MS, MAX_RETRIES).catch((err) => {
      if (pWin.__wuwaV2ManifestFetch && pWin.__wuwaV2ManifestFetch.promise === promise) {
        delete pWin.__wuwaV2ManifestFetch;
      }
      throw err;
    });
    pWin.__wuwaV2ManifestFetch = { ts: now, promise };
    return promise;
  }

  function raceWithTimeout(promise, ms) {
    let timer = null;
    return Promise.race([
      promise,
      new Promise((resolve) => {
        timer = setTimeout(() => resolve(RACE_TIMEOUT), ms);
      }),
    ]).finally(() => {
      if (timer) clearTimeout(timer);
    });
  }

  function utf8ByteLength(str) {
    if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(str).length;
    try {
      return unescape(encodeURIComponent(str)).length;
    } catch (_) {
      return str.length;
    }
  }

  async function verifyHash(code, expectedHash, expectedSize) {
    if (!expectedHash) return true;
    try {
      if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
        const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
        const hex = Array.from(new Uint8Array(buf))
          .map((b) => b.toString(16).padStart(2, '0'))
          .join('');
        return hex === expectedHash;
      }
    } catch (_) {}
    if (typeof expectedSize === 'number' && expectedSize > 0 && utf8ByteLength(code) !== expectedSize) {
      return false;
    }
    return code.length > 500 && (!VERIFY_TOKEN || code.includes(VERIFY_TOKEN));
  }

  function pickMeta(src, mode, sizeOverride) {
    return {
      version: src.version,
      hash: src.hash,
      shortHash: src.shortHash,
      updatedAt: src.updatedAt || new Date().toISOString(),
      loadMode: mode,
      size: typeof sizeOverride === 'number' ? sizeOverride : src.size,
    };
  }

  function buildCacheRecord(entry, code) {
    return {
      version: entry.version,
      hash: entry.hash,
      shortHash: entry.shortHash,
      updatedAt: entry.updatedAt || new Date().toISOString(),
      size: entry.size,
      code,
      savedAt: Date.now(),
    };
  }

  function persistBundleInBackground(bundlePromise, entry) {
    bundlePromise
      .then(async (remoteCode) => {
        if (await verifyHash(remoteCode, entry.hash, entry.size)) {
          await writeCache(buildCacheRecord(entry, remoteCode));
          logInfo(`后台静默更新缓存完成 v${entry.version} (${entry.shortHash || entry.hash.slice(0, 8)})`);
        }
      })
      .catch(() => {});
  }

  function refreshInBackground(manifestPromise, cachedHash) {
    manifestPromise
      .then((manifest) => {
        const entry = manifest && manifest.scripts && manifest.scripts[SCRIPT_KEY];
        if (!entry || !entry.file || entry.hash === cachedHash) return;
        const bp = fetchWithRetry(`${BASE_URL}/${entry.file}`, false, BUNDLE_TIMEOUT_MS, MAX_RETRIES);
        persistBundleInBackground(bp, entry);
      })
      .catch(() => {});
  }

  async function resolveInitialBundle() {
    const cached = await readCache();
    const hasCache = Boolean(cached && cached.code);

    if (isAutoUpdateDisabled() && hasCache) {
      logInfo(`已关闭自动更新，使用本地缓存 (${cached.shortHash || 'local'})`);
      return { codeToRun: cached.code, activeMeta: pickMeta(cached, 'locked-cache'), loadMode: 'locked-cache' };
    }

    try {
      const manifestPromise = fetchManifestShared();
      const racedManifest = hasCache ? await raceWithTimeout(manifestPromise, FAST_MANIFEST_TIMEOUT_MS) : await manifestPromise;

      if (racedManifest === RACE_TIMEOUT) {
        refreshInBackground(manifestPromise, cached.hash);
        logInfo(`网络较慢，先运行本地缓存 (${cached.shortHash || 'local'}) 并后台检查更新`);
        return { codeToRun: cached.code, activeMeta: pickMeta(cached, 'cache'), loadMode: 'cache' };
      }

      const manifest = racedManifest;
      const entry = manifest && manifest.scripts && manifest.scripts[SCRIPT_KEY];
      if (!entry || !entry.file) throw new Error(`manifest 缺少 ${SCRIPT_KEY} 配置`);

      if (hasCache && cached.hash === entry.hash) {
        logInfo(`命中本地缓存 v${entry.version} (${entry.shortHash || entry.hash.slice(0, 8)})`);
        return {
          codeToRun: cached.code,
          activeMeta: pickMeta({ ...cached, updatedAt: entry.updatedAt || cached.updatedAt }, 'cache', entry.size || cached.size),
          loadMode: 'cache',
        };
      }

      const bundlePromise = fetchWithRetry(`${BASE_URL}/${entry.file}`, false, BUNDLE_TIMEOUT_MS, MAX_RETRIES);
      const racedBundle = hasCache ? await raceWithTimeout(bundlePromise, FAST_BUNDLE_TIMEOUT_MS) : await bundlePromise;

      if (racedBundle === RACE_TIMEOUT) {
        persistBundleInBackground(bundlePromise, entry);
        logInfo(`新版下载超时，先运行本地缓存 (${cached.shortHash || 'local'}) 并后台拉取更新`);
        return { codeToRun: cached.code, activeMeta: pickMeta(cached, 'cache'), loadMode: 'cache' };
      }

      const remoteCode = racedBundle;
      const ok = await verifyHash(remoteCode, entry.hash, entry.size);
      if (!ok) throw new Error('远端脚本完整性校验失败');
      await writeCache(buildCacheRecord(entry, remoteCode));
      const mode = hasCache ? 'updated' : 'initial';
      logInfo(`已${hasCache ? '热更新' : '首次拉取'} v${entry.version} (${entry.shortHash || entry.hash.slice(0, 8)})`);
      return { codeToRun: remoteCode, activeMeta: pickMeta(entry, mode), loadMode: mode };
    } catch (err) {
      logWarn('远端检查/拉取失败，尝试回退本地缓存:', err && err.message ? err.message : err);
      if (hasCache) {
        logInfo(`已回退至本地缓存版本 (${cached.shortHash || 'local'})`);
        return { codeToRun: cached.code, activeMeta: pickMeta(cached, 'fallback'), loadMode: 'fallback' };
      }
      logWarn('无可用本地缓存，启动失败');
      notifyUser('error', `${DISPLAY_NAME}加载失败且无本地缓存，请检查网络后刷新页面。`);
      return null;
    }
  }

  let resolved = await resolveInitialBundle();
  if (!resolved) return;

  let codeToRun = resolved.codeToRun;
  let activeMeta = resolved.activeMeta;
  const loadMode = resolved.loadMode;
  resolved = null;

  try {
    const pWindow = window.parent || window;
    pWindow.__wuwaHotUpdateMeta = pWindow.__wuwaHotUpdateMeta || {};
    pWindow.__wuwaHotUpdateMeta[SCRIPT_KEY] = {
      displayName: DISPLAY_NAME,
      version: activeMeta.version,
      hash: activeMeta.hash,
      shortHash: activeMeta.shortHash,
      updatedAt: activeMeta.updatedAt,
      loadMode,
      autoNotified: false,
    };

    pWindow.__wuwaHotUpdateCheckers = pWindow.__wuwaHotUpdateCheckers || {};
    pWindow.__wuwaHotUpdateCheckers[SCRIPT_KEY] = async function checkAndHotReload(prefetchedManifest) {
      const manifest = prefetchedManifest || (await fetchManifestShared(true));
      const entry = manifest && manifest.scripts && manifest.scripts[SCRIPT_KEY];
      if (!entry || !entry.file) {
        return { key: SCRIPT_KEY, displayName: DISPLAY_NAME, updated: false };
      }
      if (activeMeta && activeMeta.hash === entry.hash) {
        activeMeta.updatedAt = entry.updatedAt || activeMeta.updatedAt;
        if (pWindow.__wuwaHotUpdateMeta && pWindow.__wuwaHotUpdateMeta[SCRIPT_KEY]) {
          pWindow.__wuwaHotUpdateMeta[SCRIPT_KEY].updatedAt = activeMeta.updatedAt;
        }
        return { key: SCRIPT_KEY, displayName: DISPLAY_NAME, updated: false, version: entry.version };
      }

      let remoteCode = await fetchWithRetry(`${BASE_URL}/${entry.file}`, false, BUNDLE_TIMEOUT_MS, MAX_RETRIES);
      const ok = await verifyHash(remoteCode, entry.hash, entry.size);
      if (!ok) throw new Error(`${DISPLAY_NAME}远端脚本完整性校验失败`);

      activeMeta = pickMeta(entry, 'updated');
      await writeCache(buildCacheRecord(entry, remoteCode));
      pWindow.__wuwaHotUpdateMeta[SCRIPT_KEY] = {
        displayName: DISPLAY_NAME,
        version: activeMeta.version,
        hash: activeMeta.hash,
        shortHash: activeMeta.shortHash,
        updatedAt: activeMeta.updatedAt,
        loadMode: 'updated',
        autoNotified: true,
      };
      try {
        (0, eval)(remoteCode + `\n//# sourceURL=wuwa-v2-${SCRIPT_KEY}-remote.js`);
      } finally {
        remoteCode = null;
      }
      logInfo(`手动检查已热更新至 v${entry.version} (${entry.shortHash || entry.hash.slice(0, 8)})`);
      return { key: SCRIPT_KEY, displayName: DISPLAY_NAME, updated: true, version: entry.version };
    };

    try {
      (0, eval)(codeToRun + `\n//# sourceURL=wuwa-v2-${SCRIPT_KEY}-remote.js`);
    } finally {
      codeToRun = null;
    }

    // 正常加载与静默热更新不弹 toastr，仅在网络异常回退 IndexedDB 缓存或报错时提示
    if (loadMode === 'fallback') {
      const timeLabel = formatVersionTime(activeMeta.updatedAt);
      notifyUser('warning', `${DISPLAY_NAME}：网络异常，已回退本地缓存版（${timeLabel}）`);
    }
  } catch (execErr) {
    console.error(`[${DISPLAY_NAME} V2 Loader] 执行脚本异常:`, execErr);
    notifyUser('error', `${DISPLAY_NAME}执行出错，请打开控制台查看详情。`);
  }
})();
