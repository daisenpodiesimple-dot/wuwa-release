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
  const MAX_RETRIES = 1;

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

  function openCacheDB() {
    return new Promise((resolve, reject) => {
      const idb = (typeof indexedDB !== 'undefined' && indexedDB) || (window.parent && window.parent.indexedDB);
      if (!idb) return resolve(null);
      const req = idb.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) db.createObjectStore(STORE_NAME);
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }

  async function readCache() {
    try {
      const db = await openCacheDB();
      if (!db) return null;
      return await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(SCRIPT_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
      });
    } catch (_) {
      return null;
    }
  }

  async function writeCache(record) {
    try {
      const db = await openCacheDB();
      if (!db) return;
      await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(record, SCRIPT_KEY);
        tx.oncomplete = () => resolve();
        tx.onerror = () => resolve();
      });
    } catch (_) {}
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

  async function fetchManifestShared(forceFresh = false) {
    const pWin = window.parent || window;
    const now = Date.now();
    const shared = pWin.__wuwaV2ManifestFetch;
    if (!forceFresh && shared && shared.promise && now - shared.ts < 5000) {
      return await shared.promise;
    }
    const promise = fetchWithRetry(`${MANIFEST_URL}?t=${now}`, true, MANIFEST_TIMEOUT_MS, MAX_RETRIES).catch((err) => {
      if (pWin.__wuwaV2ManifestFetch && pWin.__wuwaV2ManifestFetch.promise === promise) {
        delete pWin.__wuwaV2ManifestFetch;
      }
      throw err;
    });
    pWin.__wuwaV2ManifestFetch = { ts: now, promise };
    return await promise;
  }

  async function verifyHash(code, expectedHash) {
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
    return code.length > 500 && (!VERIFY_TOKEN || code.includes(VERIFY_TOKEN));
  }

  const cached = await readCache();
  let codeToRun = null;
  let activeMeta = null;
  let loadMode = 'cache';

  if (isAutoUpdateDisabled() && cached && cached.code) {
    codeToRun = cached.code;
    activeMeta = cached;
    loadMode = 'locked-cache';
    logInfo(`已关闭自动更新，使用本地缓存 (${cached.shortHash || 'local'})`);
  } else {
    try {
      const manifest = await fetchManifestShared();
      const entry = manifest && manifest.scripts && manifest.scripts[SCRIPT_KEY];
      if (!entry || !entry.file) throw new Error(`manifest 缺少 ${SCRIPT_KEY} 配置`);

      if (cached && cached.hash === entry.hash && cached.code) {
        codeToRun = cached.code;
        activeMeta = { ...cached, updatedAt: entry.updatedAt || cached.updatedAt };
        loadMode = 'cache';
        logInfo(`命中本地缓存 v${entry.version} (${entry.shortHash || entry.hash.slice(0, 8)})`);
      } else {
        const remoteCode = await fetchWithRetry(`${BASE_URL}/${entry.file}`, false, BUNDLE_TIMEOUT_MS, MAX_RETRIES);
        const ok = await verifyHash(remoteCode, entry.hash);
        if (!ok) throw new Error('远端脚本完整性校验失败');
        codeToRun = remoteCode;
        activeMeta = {
          version: entry.version,
          hash: entry.hash,
          shortHash: entry.shortHash,
          updatedAt: entry.updatedAt || new Date().toISOString(),
          code: remoteCode,
          savedAt: Date.now(),
        };
        await writeCache(activeMeta);
        loadMode = cached ? 'updated' : 'initial';
        logInfo(`已${cached ? '热更新' : '首次拉取'} v${entry.version} (${entry.shortHash || entry.hash.slice(0, 8)})`);
      }
    } catch (err) {
      logWarn('远端检查/拉取失败，尝试回退本地缓存:', err && err.message ? err.message : err);
      if (cached && cached.code) {
        codeToRun = cached.code;
        activeMeta = cached;
        loadMode = 'fallback';
        logInfo(`已回退至本地缓存版本 (${cached.shortHash || 'local'})`);
      } else {
        logWarn('无可用本地缓存，启动失败');
        notifyUser('error', `${DISPLAY_NAME}加载失败且无本地缓存，请检查网络后刷新页面。`);
        return;
      }
    }
  }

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

      const remoteCode = await fetchWithRetry(`${BASE_URL}/${entry.file}`, false, BUNDLE_TIMEOUT_MS, MAX_RETRIES);
      const ok = await verifyHash(remoteCode, entry.hash);
      if (!ok) throw new Error(`${DISPLAY_NAME}远端脚本完整性校验失败`);

      activeMeta = {
        version: entry.version,
        hash: entry.hash,
        shortHash: entry.shortHash,
        updatedAt: entry.updatedAt || new Date().toISOString(),
        code: remoteCode,
        savedAt: Date.now(),
      };
      await writeCache(activeMeta);
      pWindow.__wuwaHotUpdateMeta[SCRIPT_KEY] = {
        displayName: DISPLAY_NAME,
        version: activeMeta.version,
        hash: activeMeta.hash,
        shortHash: activeMeta.shortHash,
        updatedAt: activeMeta.updatedAt,
        loadMode: 'updated',
        autoNotified: true,
      };
      eval(remoteCode + `\n//# sourceURL=wuwa-v2-${SCRIPT_KEY}-remote.js`);
      logInfo(`手动检查已热更新至 v${entry.version} (${entry.shortHash || entry.hash.slice(0, 8)})`);
      return { key: SCRIPT_KEY, displayName: DISPLAY_NAME, updated: true, version: entry.version };
    };

    eval(codeToRun + `\n//# sourceURL=wuwa-v2-${SCRIPT_KEY}-remote.js`);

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
