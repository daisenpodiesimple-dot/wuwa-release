/**
 * @name __DISPLAY_NAME__ (R2 热更新加载器)
 * @description 从 R2 清单拉取最新 __DISPLAY_NAME__ 版本，带 IndexedDB 本地缓存与断网自动回退
 * @version __VERSION__-loader
 */

(async () => {
    const BASE_URL = 'https://wuwaimages.dpdns.org/scripts';
    const MANIFEST_URL = `${BASE_URL}/manifest.json`;
    const SCRIPT_KEY = '__SCRIPT_KEY__';
    const DISPLAY_NAME = '__DISPLAY_NAME__';
    const VERIFY_TOKEN = '__VERIFY_TOKEN__';
    const DB_NAME = 'wuwaHotUpdateDB';
    const STORE_NAME = 'bundles';
    const MANIFEST_TIMEOUT_MS = 15000;
    const BUNDLE_TIMEOUT_MS = 30000;
    const MAX_RETRIES = 2;

    function logInfo(...args) { console.log(`[${DISPLAY_NAME} Loader]`, ...args); }
    function logWarn(...args) { console.warn(`[${DISPLAY_NAME} Loader]`, ...args); }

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
        } catch (_) { return null; }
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
                    const delay = 800 * (attempt + 1);
                    logWarn(`请求失败，${delay}ms 后进行第 ${attempt + 2} 次尝试:`, err && err.message ? err.message : err);
                    await new Promise((r) => setTimeout(r, delay));
                }
            }
        }
        throw lastErr;
    }

    // 多个热更新脚本同时启动时共享同一份 manifest 请求（5 秒窗口去重），减少并发 TLS 抖动
    async function fetchManifestShared() {
        const pWin = window.parent || window;
        const now = Date.now();
        const shared = pWin.__wuwaManifestFetch;
        if (shared && shared.promise && (now - shared.ts) < 5000) {
            return await shared.promise;
        }
        const promise = fetchWithRetry(`${MANIFEST_URL}?t=${now}`, true, MANIFEST_TIMEOUT_MS, MAX_RETRIES)
            .catch((err) => {
                if (pWin.__wuwaManifestFetch && pWin.__wuwaManifestFetch.promise === promise) {
                    delete pWin.__wuwaManifestFetch;
                }
                throw err;
            });
        pWin.__wuwaManifestFetch = { ts: now, promise };
        return await promise;
    }

    async function verifyHash(code, expectedHash) {
        if (!expectedHash) return true;
        try {
            if (typeof crypto !== 'undefined' && crypto.subtle && typeof TextEncoder !== 'undefined') {
                const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(code));
                const hex = Array.from(new Uint8Array(buf)).map((b) => b.toString(16).padStart(2, '0')).join('');
                return hex === expectedHash;
            }
        } catch (_) {}
        return code.length > 5000 && (!VERIFY_TOKEN || code.includes(VERIFY_TOKEN));
    }

    const cached = await readCache();
    let codeToRun = null;
    let activeMeta = null;
    let loadMode = 'cache'; // 'cache' | 'updated' | 'initial' | 'fallback'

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

    try {
        const pWindow = window.parent || window;
        pWindow.__wuwaHotUpdateMeta = pWindow.__wuwaHotUpdateMeta || {};
        pWindow.__wuwaHotUpdateMeta[SCRIPT_KEY] = {
            version: activeMeta.version,
            hash: activeMeta.hash,
            shortHash: activeMeta.shortHash,
            updatedAt: activeMeta.updatedAt,
            loadMode,
        };
        // 在当前酒馆脚本沙箱上下文内直接执行，100% 保持原全局变量与 API 访问权限
        eval(codeToRun + `\n//# sourceURL=wuwa-${SCRIPT_KEY}-remote.js`);

        const timeLabel = formatVersionTime(activeMeta.updatedAt);
        if (loadMode === 'updated') {
            notifyUser('info', `${DISPLAY_NAME}已热更新至最新版并加载成功（版本时间：${timeLabel}）`);
        } else if (loadMode === 'fallback') {
            notifyUser('warning', `网络异常，已加载本地缓存版（版本时间：${timeLabel}）`);
        } else {
            notifyUser('success', `${DISPLAY_NAME}加载成功（版本时间：${timeLabel}）`);
        }
    } catch (execErr) {
        console.error(`[${DISPLAY_NAME} Loader] 执行脚本异常:`, execErr);
        notifyUser('error', `${DISPLAY_NAME}执行出错，请打开控制台查看详情。`);
    }
})();
