    function fxGetIDB() {
        if (typeof indexedDB !== 'undefined') return indexedDB;
        if (window.parent && window.parent.indexedDB) return window.parent.indexedDB;
        return null;
    }

    function openFxImgDB() {
        return new Promise((resolve, reject) => {
            const idb = fxGetIDB();
            if (!idb) { reject(new Error('no IndexedDB')); return; }
            const req = idb.open(FX_IMG_DB_NAME, 1);
            req.onupgradeneeded = (e) => {
                const db = e.target.result;
                if (!db.objectStoreNames.contains(FX_IMG_STORE)) db.createObjectStore(FX_IMG_STORE);
            };
            req.onsuccess = (e) => { fxImgDB = e.target.result; resolve(fxImgDB); };
            req.onerror = (e) => reject(e.target.error);
        });
    }

    // 读取缓存：内存优先，其次 IndexedDB（命中后回填内存）
    async function fxGetCachedImage(url) {
        try {
            if (fxImgMemCache.has(url)) return fxImgMemCache.get(url);
            if (!fxImgDB) await openFxImgDB();
            return await new Promise((resolve) => {
                const tx = fxImgDB.transaction([FX_IMG_STORE], 'readonly');
                const req = tx.objectStore(FX_IMG_STORE).get(url);
                req.onsuccess = () => {
                    const v = req.result;
                    if (typeof v === 'string') { fxMemSet(url, v); resolve(v); }
                    else resolve(null);
                };
                req.onerror = () => resolve(null);
            });
        } catch (e) { return null; }
    }

    // 下载图片 → Canvas 转 base64 → 存入 IndexedDB，返回可用的 dataURL（失败回退原 URL）
    // 下载图片并转 base64 存入 IndexedDB（与 StatusBar 立绘缓存同款方法：fetch + blob + FileReader）
    // cache:'reload' 强制绕过浏览器 HTTP 缓存，确保始终从 jsdelivr 真实重新下载
    async function fxFetchAndCacheImage(url) {
        const cached = await fxGetCachedImage(url);
        if (cached) return cached;
        try {
            const resp = await fetch(url, { cache: 'reload' });
            if (!resp.ok) throw new Error('HTTP ' + resp.status);
            const blob = await resp.blob();
            const dataUrl = await new Promise((resolve, reject) => {
                const reader = new FileReader();
                reader.onload = () => resolve(reader.result);
                reader.onerror = () => reject(reader.error);
                reader.readAsDataURL(blob);
            });
            // 存入 IndexedDB（base64 dataURL）
            if (!fxImgDB) await openFxImgDB();
            await new Promise((resolve, reject) => {
                const tx = fxImgDB.transaction([FX_IMG_STORE], 'readwrite');
                tx.objectStore(FX_IMG_STORE).put(dataUrl, url);
                tx.oncomplete = () => resolve();
                tx.onerror = () => reject(tx.error);
            });
            fxMemSet(url, dataUrl);
            return dataUrl;
        } catch (e) {
            return url; // 下载失败回退到原始直链
        }
    }

    // ===== base64 → Blob URL 转换（避免 base64 常驻内存；刷新后由 fxPreloadImages 重建）=====
    const fxBlobUrlMap = new Map();   // 原始URL -> Blob URL（页面生命周期内有效）
    function fxRevokeBlobUrl(url) {
        try { const b = fxBlobUrlMap.get(url); if (b) { URL.revokeObjectURL(b); fxBlobUrlMap.delete(url); } } catch (e) {}
    }
    function fxDataUrlToBlobUrl(dataUrl) {
        try {
            if (!dataUrl || !dataUrl.startsWith('data:')) return dataUrl;
            const m = /^data:([^;,]+)?(;base64)?,(.*)$/s.exec(dataUrl);
            if (!m) return dataUrl;
            const mime = m[1] || 'image/png';
            const isB64 = !!m[2];
            const data = isB64 ? atob(m[3]) : decodeURIComponent(m[3]);
            const bytes = new Uint8Array(data.length);
            for (let i = 0; i < data.length; i++) bytes[i] = data.charCodeAt(i);
            return URL.createObjectURL(new Blob([bytes], { type: mime }));
        } catch (e) { return dataUrl; }
    }
    
    // 把缓存中的 base64 写回 FEIXUN_DB，使所有渲染自动用本地图片
    function fxApplyCacheToDB() {
        // 写 Blob URL（而非 base64）进 FEIXUN_DB：图片照常显示，但内存只持有小字符串
        for (const [k, url] of Object.entries(fxOrigAvatarUrls)) {
            const b = fxImgMemCache.get(url);
            if (b && b !== url && FEIXUN_DB.characters[k]) {
                fxRevokeBlobUrl(url);
                FEIXUN_DB.characters[k].avatar = fxDataUrlToBlobUrl(b);
            }
        }
        for (const [k, url] of Object.entries(fxOrigEmojiUrls)) {
            const b = fxImgMemCache.get(url);
            if (b && b !== url) {
                fxRevokeBlobUrl(url);
                FEIXUN_DB.emojis[k] = fxDataUrlToBlobUrl(b);
            }
        }
    }

    // 【批量回读】单个 readonly 事务一次性取全部键值（替代逐张串行事务），返回 { map, missed }
    async function fxBatchReadCache() {
        try {
            if (!fxImgDB) await openFxImgDB();
            const batch = await new Promise((resolve, reject) => {
                const tx = fxImgDB.transaction([FX_IMG_STORE], 'readonly');
                const store = tx.objectStore(FX_IMG_STORE);
                const vReq = store.getAll();
                const kReq = store.getAllKeys();
                tx.oncomplete = () => resolve({ keys: kReq.result || [], values: vReq.result || [] });
                tx.onerror = () => reject(tx.error);
            });
            const map = new Map();
            batch.keys.forEach((k, i) => { const v = batch.values[i]; if (typeof v === 'string') map.set(k, v); });
            const missed = fxAllImageUrls.filter(u => !map.has(u));
            return { map, missed };
        } catch (e) { return { map: new Map(), missed: [...fxAllImageUrls] }; }
    }

    // 【无闪更新】缓存回读完成后原地替换列表头像 src（不重建DOM、不重播淡入动画，避免闪烁）
    function fxApplyLiveImgSrc() {
        try {
            p$('#fx-contact-container img.fx-avatar-list[data-char]').each(function() {
                const k = p$(this).attr('data-char');
                const c = FEIXUN_DB.characters[k];
                if (c && c.avatar && this.src !== c.avatar) this.src = c.avatar;
            });
        } catch (e) {}
    }

    // 缓存全部图片（带进度回调），完成后写回 FEIXUN_DB；preBatch 传入可复用已做的批量回读结果
    async function fxCacheAllImages(onProgress, preBatch) {
        try { if (!fxImgDB) await openFxImgDB(); }
        catch (e) { console.warn('[飞讯] 图片缓存DB初始化失败', e); fxApplyCacheToDB(); fxImgCacheReady = true; return; }
        const { map, missed } = preBatch || await fxBatchReadCache();
        // 命中的批量写内存（无网络请求）
        for (const url of fxAllImageUrls) {
            const b64 = map.get(url);
            if (b64 && b64 !== url) fxMemSet(url, b64);
        }
        // 仅缺失的逐张网络下载
        let done = 0;
        for (const url of missed) {
            const b64 = await fxFetchAndCacheImage(url);
            if (b64 && b64 !== url) fxMemSet(url, b64);
            done++;
            if (onProgress) onProgress(done, missed.length);
        }
        fxApplyCacheToDB();
        fxImgCacheReady = true;
    }

    // 清除图片缓存：清空 IndexedDB + 内存 + 还原 FEIXUN_DB 原始 URL
    async function fxClearImageCache() {
        try {
            try { if (!fxImgDB) await openFxImgDB(); } catch (e) {}
            if (fxImgDB) {
                await new Promise((resolve) => {
                    const tx = fxImgDB.transaction([FX_IMG_STORE], 'readwrite');
                    tx.objectStore(FX_IMG_STORE).clear();
                    tx.oncomplete = () => resolve();
                    tx.onerror = () => resolve();
                });
            }
        } catch (e) {}
        fxImgMemCache.clear();
        // 释放所有 Blob URL
        try { for (const b of fxBlobUrlMap.values()) { URL.revokeObjectURL(b); } fxBlobUrlMap.clear(); } catch (e) {}
        fxImgCacheReady = false;
        for (const [k, url] of Object.entries(fxOrigAvatarUrls)) { if (FEIXUN_DB.characters[k]) FEIXUN_DB.characters[k].avatar = url; }
        for (const [k, url] of Object.entries(fxOrigEmojiUrls)) { FEIXUN_DB.emojis[k] = url; }
    }

    // 预加载入口：先批量回读探测——缓存齐全则静默重建（无进度条），仅真有缺失下载时才显示进度条。
    // 互斥保护：列表页每次进出都会触发本函数，进行中时重复触发直接复用同一实例，
    // 否则会并发跑起多份全量下载、各刷各的进度条导致进度来回跳；force（清缓存后强制重载）排在现任任务之后串行执行，同样绝不并发
    let fxImgPreloading = null;
    let fxImgPreloadTail = Promise.resolve();
    function fxPreloadImages(force) {
        if (fxImgPreloading && !force) return fxImgPreloading;
        const run = (async () => {
            await fxImgPreloadTail.catch(() => {});
            // 已缓存：直接把本地 base64 写回 FEIXUN_DB 并刷新列表（不走进度条）
            if (fxImgCacheReady) { fxApplyCacheToDB(); if (!currentChatChar) buildContactList(); return; }
            const batch = await fxBatchReadCache();
            if (batch.missed.length === 0 || !p$('#fx-img-progress').length) {
                // 全命中（或无进度条DOM）：静默完成，不显示任何加载UI
                await fxCacheAllImages(null, batch);
                if (!currentChatChar) fxApplyLiveImgSrc(); // 原地换src，不重建列表（避免二次淡入动画闪烁）
                return;
            }
            const $prog = p$('#fx-img-progress');
            const $bar = p$('#fx-img-progress-bar');
            const $cnt = p$('#fx-img-progress-count');
            const $label = p$('#fx-img-progress-label');
            $prog.css('display', 'flex');
            $bar.css('width', '0%');
            $label.text('正在下载图片资源');
            $cnt.text('0/' + batch.missed.length);
            try {
                await fxCacheAllImages((done, total) => {
                    $bar.css('width', (done / total * 100) + '%');
                    $cnt.text(done + '/' + total);
                }, batch);
                // 下载完成：把已转好的 base64 应用到当前列表（无感切换本地图）
                if (!currentChatChar) buildContactList();
            } catch (e) {
                console.warn('[飞讯] 图片预加载出错', e);
            }
            $prog.css('display', 'none');
        })();
        fxImgPreloading = run;
        fxImgPreloadTail = run.catch(() => {});
        run.catch(() => {}).finally(() => { if (fxImgPreloading === run) fxImgPreloading = null; });
        return run;
    }

  // ========================================================================
    // 【新增】表情名归一化与匹配工具：统一全角/半角，提升鲁棒性
    function fxNormalizeEmojiName(s) {
        return String(s || '')
            .replace(/ㄒㄧㄠˇ/g, '小')
            .replace(/ㄧㄡˋ/g, '幼')
            .replace(/，/g, ', ').replace(/？/g, '? ').replace(/！/g, '! ')
            .replace(/：/g, ': ').replace(/；/g, '; ')
            .replace(/（/g, '(').replace(/）/g, ')')
            .replace(/、/g, ', ').replace(/“/g, '"').replace(/”/g, '"').replace(/‘/g, "'").replace(/’/g, "'")
            .replace(/…/g, '...').replace(/—/g, '-').replace(/～/g, '~')
            .replace(/\s+/g, ' ').trim();
    }
    function fxMatchEmojiKey(rawName) {
        const norm = fxNormalizeEmojiName(rawName);
        for (const k of Object.keys(FEIXUN_DB.emojis)) {
            if (fxNormalizeEmojiName(k) === norm) return k;
        }
        if (FEIXUN_DB.emojis[rawName]) return rawName;
        return null;
    }
