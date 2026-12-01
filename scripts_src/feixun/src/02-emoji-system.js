    // ========================================================================
    // 【图片缓存系统】Canvas→base64→IndexedDB，加载所有头像/表情并本地化
    // 加载后把 base64 写回 FEIXUN_DB，使所有 <img src> 渲染自动使用本地缓存，
    // 不再单纯依赖浏览器 HTML 缓存。（参考 StatusBar 立绘缓存机制）
    // ========================================================================
    const FX_IMG_DB_NAME = 'feixunImgCacheDB';
    const FX_IMG_STORE = 'images';
    let fxImgDB = null;
    let fxImgCacheReady = false;
    const fxImgMemCache = new Map();     // url -> base64 dataURL
    const FX_IMG_MEM_LIMIT = 30;         // 内存缓存上限：超过删最旧，防止 base64 无限常驻
    function fxMemSet(url, val) {
        fxImgMemCache.set(url, val);
        while (fxImgMemCache.size > FX_IMG_MEM_LIMIT) {
            const oldestKey = fxImgMemCache.keys().next().value;
            if (oldestKey === undefined) break;
            fxImgMemCache.delete(oldestKey);
        }
    }
    // 秧秧在剧情权重大于3503后更换头像（玄翎形态），个性签名同步更换
    const FX_YY_NEW_AVATAR = 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/Avatars/yangyang_new.webp';
    const FX_YY_NEW_SIGNATURE = '出差中，暂时不在今州。大家别担心，我一切安好。';

    const fxOrigAvatarUrls = {};          // charKey -> 原始 URL
    const fxOrigEmojiUrls = {};           // emojiName -> 原始 URL
    let fxAllImageUrls = [];               // 需缓存的唯一 URL 列表

    // 在 FEIXUN_DB 被改写前快照所有原始图片 URL
    (function fxSnapshotOrigUrls() {
        Object.entries(FEIXUN_DB.characters).forEach(([k, v]) => {
            if (v && v.avatar) fxOrigAvatarUrls[k] = v.avatar;
        });
        Object.entries(FEIXUN_DB.emojis).forEach(([k, v]) => {
            if (v) fxOrigEmojiUrls[k] = v;
        });
        // 仅预缓存头像（表情包改为按分组/按需加载，避免 300+ 表情拖慢启动）
        fxAllImageUrls = [...new Set([...Object.values(fxOrigAvatarUrls), FX_YY_NEW_AVATAR])];
    })();

    // ========================================================================
    // 【表情包热更新与分组解锁系统】（对齐 CG 图鉴远程清单架构）
    // - 图片存 GitHub (testingcf.jsdelivr.net)，清单存 R2 (wuwaimages.dpdns.org/emoji_map.json)
    // - 启动实时拉取更新，失败依次回退：全局变量缓存 → 内嵌 fallback
    // ========================================================================
    const FX_EMOJI_META_URL = 'https://wuwaimages.dpdns.org/emoji_map.json';
    const FX_EMOJI_GV_KEY = 'fx_emoji_map_cache';
    const FX_EMOJI_MANUAL_KEY = 'fx_manual_emoji_groups';
    const FX_EMOJI_RECENT_KEY = 'fx_recent_emojis';
    const FX_EMOJI_FAV_KEY = 'fx_favorite_emojis';
    let fxRecentEmojisCache = null;
    let fxFavoriteEmojisCache = null;

    function fxGetRecentEmojis() {
        try {
            const gv = getVariables({ type: 'global' })?.[FX_EMOJI_RECENT_KEY];
            if (Array.isArray(gv)) {
                fxRecentEmojisCache = gv.filter(k => typeof k === 'string' && k);
                return fxRecentEmojisCache.slice();
            }
        } catch (e) {}
        if (Array.isArray(fxRecentEmojisCache)) return fxRecentEmojisCache.slice();
        return [];
    }
    async function fxRecordRecentEmoji(fullKey) {
        if (!fullKey) return;
        try {
            const list = fxGetRecentEmojis().filter(k => k !== fullKey);
            list.unshift(fullKey);
            const next = list.slice(0, 20);
            fxRecentEmojisCache = next;
            await insertOrAssignVariables({ [FX_EMOJI_RECENT_KEY]: next }, { type: 'global' });
        } catch (e) {}
    }

    function fxGetFavoriteEmojis() {
        try {
            const gv = getVariables({ type: 'global' })?.[FX_EMOJI_FAV_KEY];
            if (Array.isArray(gv)) {
                fxFavoriteEmojisCache = gv.filter(k => typeof k === 'string' && k);
                return fxFavoriteEmojisCache.slice();
            }
        } catch (e) {}
        if (Array.isArray(fxFavoriteEmojisCache)) return fxFavoriteEmojisCache.slice();
        return [];
    }
    function fxIsFavoriteEmoji(fullKey) {
        if (!fullKey) return false;
        return fxGetFavoriteEmojis().includes(fullKey);
    }
    async function fxToggleFavoriteEmoji(fullKey) {
        if (!fullKey) return { added: false, list: fxGetFavoriteEmojis() };
        const cur = fxGetFavoriteEmojis();
        const exists = cur.includes(fullKey);
        const next = exists ? cur.filter(k => k !== fullKey) : [fullKey, ...cur];
        fxFavoriteEmojisCache = next;
        try {
            await insertOrAssignVariables({ [FX_EMOJI_FAV_KEY]: next }, { type: 'global' });
        } catch (e) { console.warn('[飞讯] 保存收藏表情失败', e); }
        return { added: !exists, list: next };
    }
    function fxFindEmojiMeta(fullKey) {
        if (!fullKey) return null;
        const groups = (fxEmojiMap && Array.isArray(fxEmojiMap.groups)) ? fxEmojiMap.groups : FX_EMBEDDED_EMOJI_MAP.groups;
        for (const g of groups) {
            if (!g || !Array.isArray(g.items)) continue;
            for (const it of g.items) {
                if (!it || !it.name || !it.file) continue;
                const fk = `${g.name}-${it.name}`;
                if (fk === fullKey) {
                    return {
                        fullKey: fk,
                        shortName: it.name,
                        groupId: g.id,
                        groupName: g.name,
                        origUrl: fxOrigEmojiUrls[fk] || fxEmojiFullUrl(it.file)
                    };
                }
            }
        }
        const fallbackUrl = fxOrigEmojiUrls[fullKey] || FEIXUN_DB.emojis[fullKey];
        if (fallbackUrl) {
            const dashIdx = fullKey.indexOf('-');
            return {
                fullKey,
                shortName: dashIdx > 0 ? fullKey.slice(dashIdx + 1) : fullKey,
                groupId: null,
                groupName: dashIdx > 0 ? fullKey.slice(0, dashIdx) : '',
                origUrl: fallbackUrl
            };
        }
        return null;
    }
    const FX_EMBEDDED_EMOJI_MAP = {
        version: 'embedded_v1',
        baseUrl: 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/',
        groups: [
            {
                id: 'guguhetun', name: '咕咕河豚', type: 'common', icon: 'GuguHetun/wink.png', triggers: [], minWeight: 0,
                items: [
                    { name: '庆祝', file: 'GuguHetun/qingzhu.gif' },
                    { name: '流汗了', file: 'GuguHetun/liuhanle.gif' },
                    { name: '冒泡', file: 'GuguHetun/maopao.png' },
                    { name: '求求你了', file: 'GuguHetun/qiuqiunile.png' },
                    { name: 'wink', file: 'GuguHetun/wink.png' },
                    { name: '给你心心', file: 'GuguHetun/geinixinxin.gif' }
                ]
            },
            {
                id: 'abby', name: '阿布', type: 'common', icon: 'Abby/dazhaohu.png', triggers: [], minWeight: 1004,
                items: Object.entries(FEIXUN_DB.emojis)
                    .filter(([k]) => k.startsWith('阿布-'))
                    .map(([k, v]) => ({ name: k.slice(3), file: v.replace(/^https?:\/\/[^/]+\/gh\/[^/]+\/[^/]+\//, '') }))
            }
        ]
    };

    let fxEmojiMap = (() => {
        try {
            const cached = getVariables({ type: 'global' })?.[FX_EMOJI_GV_KEY];
            if (cached && Array.isArray(cached.groups) && cached.groups.length > 0) return cached;
        } catch (e) {}
        return FX_EMBEDDED_EMOJI_MAP;
    })();
    let fxActiveEmojiTabId = null;
    let fxEmojiManageMode = false;

    function fxEmojiFullUrl(relPath) {
        if (!relPath) return '';
        if (/^https?:\/\//i.test(relPath)) return relPath;
        const base = (fxEmojiMap && fxEmojiMap.baseUrl) || FX_EMBEDDED_EMOJI_MAP.baseUrl;
        return base + String(relPath).replace(/^\/+/, '');
    }

    function fxRebuildEmojiIndex() {
        const groups = (fxEmojiMap && Array.isArray(fxEmojiMap.groups)) ? fxEmojiMap.groups : FX_EMBEDDED_EMOJI_MAP.groups;
        groups.forEach(g => {
            if (!g || !Array.isArray(g.items)) return;
            g.items.forEach(it => {
                if (!it || !it.name || !it.file) return;
                const fullKey = `${g.name}-${it.name}`;
                const url = fxEmojiFullUrl(it.file);
                FEIXUN_DB.emojis[fullKey] = url;
                fxOrigEmojiUrls[fullKey] = url;
            });
        });
    }
    fxRebuildEmojiIndex();

    function fxGetManualEmojiGroups() {
        try {
            const arr = getVariables({ type: 'chat' })?.[FX_EMOJI_MANUAL_KEY];
            return Array.isArray(arr) ? arr : [];
        } catch (e) { return []; }
    }
    async function fxSaveManualEmojiGroups(ids) {
        try {
            const uniq = [...new Set((ids || []).filter(Boolean))];
            await insertOrAssignVariables({ [FX_EMOJI_MANUAL_KEY]: uniq }, { type: 'chat' });
        } catch (e) { console.warn('[飞讯] 保存手动解锁表情包失败', e); }
    }

    async function fxSyncEmojiMap(manual = false) {
        const $btn = manual ? p$('#fx-emoji-refresh-btn i') : null;
        if ($btn && $btn.length) $btn.addClass('fa-spin');
        try {
            const ctrl = new AbortController();
            const timer = setTimeout(() => ctrl.abort(), 8000);
            let resp;
            try { resp = await fetch(`${FX_EMOJI_META_URL}?t=${Date.now()}`, { cache: 'no-store', signal: ctrl.signal }); }
            finally { clearTimeout(timer); }
            if (!resp.ok) throw new Error('HTTP ' + resp.status);
            const data = await resp.json();
            if (!data || !Array.isArray(data.groups) || data.groups.length === 0) throw new Error('bad data');
            const changed = !fxEmojiMap || fxEmojiMap.version !== data.version || JSON.stringify(fxEmojiMap.groups) !== JSON.stringify(data.groups);
            if (!changed) {
                if (manual && typeof notify === 'function') notify('info', `表情包已是最新（${fxEmojiMap.version || '-'}）`);
                return;
            }
            const oldV = (fxEmojiMap && fxEmojiMap.version) || '-';
            fxEmojiMap = data;
            fxRebuildEmojiIndex();
            try { await insertOrAssignVariables({ [FX_EMOJI_GV_KEY]: data }, { type: 'global' }); } catch (e) {}
            console.log(`[飞讯] 表情包清单已更新: ${oldV} → ${data.version} (${data.groups.length} 组)`);
            if (typeof notify === 'function') {
                notify('success', manual
                    ? `检测到表情包更新，已同步 ${oldV} → ${data.version || '-'}`
                    : `表情包配置已自动更新：${oldV} → ${data.version || '-'}`);
            }
            try {
                if (p$('#fx-emoji-panel').is(':visible') && currentChatChar) fxRenderEmojiPanel(currentChatChar);
            } catch (e) {}
        } catch (e) {
            console.warn('[飞讯] 远程表情包清单拉取失败，使用本地缓存/内嵌版', e.message || e);
            if (manual && typeof notify === 'function') notify('error', '无法连接表情包更新服务器，请稍后重试');
        } finally {
            if ($btn && $btn.length) $btn.removeClass('fa-spin');
        }
    }
    // 异步实时拉取最新表情包清单（不阻塞界面初始化）
    setTimeout(() => { fxSyncEmojiMap(false); }, 300);

    function fxGetRoverPresence(gender) {
        try {
            const sd = getVariables({ type: 'message', message_id: -1 })?.stat_data;
            if (!sd) return { isPlayer: false, isNpc: false };
            const player = sd['主角信息'];
            const npc = sd['NPC漂泊者'];
            return {
                isPlayer: !!(player && player['是否是漂泊者'] === true && player['性别'] === gender),
                isNpc: !!(npc && npc['是否存在'] === true && npc['性别'] === gender)
            };
        } catch (e) { return { isPlayer: false, isNpc: false }; }
    }

    function fxMatchGroupTrigger(group, activeCharNames) {
        if (!group || !Array.isArray(group.triggers) || group.triggers.length === 0) return false;
        return group.triggers.some(t => activeCharNames.some(c => c === t || (c && t && (c.includes(t) || t.includes(c)))));
    }

    function fxGetActiveEmojiGroups(chatKey, explicitMembers = null) {
        const groups = (fxEmojiMap && Array.isArray(fxEmojiMap.groups)) ? fxEmojiMap.groups : FX_EMBEDDED_EMOJI_MAP.groups;
        const weight = typeof getCurrentPlotWeight === 'function' ? Number(getCurrentPlotWeight() || 0) : 0;
        const manualSet = new Set(fxGetManualEmojiGroups());
        const isGroup = !!(chatKey && String(chatKey).startsWith('group_'));
        const rawMembers = isGroup
            ? (Array.isArray(explicitMembers) ? explicitMembers : (getFeixunGroups()[chatKey]?.members || [])).filter(m => m && m !== getPlayerName())
            : (chatKey ? [chatKey] : []);
        const activeNames = [];
        rawMembers.forEach(m => {
            activeNames.push(m);
            const dn = getDisplayName(m);
            if (dn && dn !== m) activeNames.push(dn);
        });

        const commonUnlocked = [];
        const playerMatched = [];
        const charMatched = [];
        const manualExtra = [];

        groups.forEach(g => {
            if (!g || !Array.isArray(g.items) || g.items.length === 0) return;
            const isManual = manualSet.has(g.id);
            const minW = Number(g.minWeight) || 0;
            const weightOk = weight >= minW;

            // 男/女漂泊者专属判定：仅当前存在对应性别漂泊者（主角是该性别漂泊者，或NPC漂泊者存在且为该性别）才可自动触发
            if (g.roverGender) {
                const { isPlayer, isNpc } = fxGetRoverPresence(g.roverGender);
                const npcInChat = isNpc && rawMembers.some(m => (g.triggers || []).includes(m));
                if (weightOk && isPlayer) {
                    playerMatched.push({ group: g, reason: '主角漂泊者' });
                } else if (weightOk && npcInChat) {
                    charMatched.push({ group: g, reason: '当前角色' });
                } else if (isManual) {
                    manualExtra.push({ group: g, reason: '手动解锁' });
                }
                return;
            }

            const triggerOk = fxMatchGroupTrigger(g, activeNames);

            if (g.type === 'character' || g.type === 'special') {
                if (triggerOk && weightOk) {
                    charMatched.push({ group: g, reason: g.type === 'special' ? '限定联动' : '当前角色' });
                } else if (isManual) {
                    manualExtra.push({ group: g, reason: '手动解锁' });
                }
            } else {
                // common: 阿布(>=1004) → 咕咕河豚(默认解锁)，或用户手动提前解锁
                if (weightOk) {
                    commonUnlocked.push({ group: g, reason: '通用' });
                } else if (isManual) {
                    manualExtra.push({ group: g, reason: '手动解锁' });
                }
            }
        });

        // 排序：通用表情（阿布→咕咕河豚） → 主角表情 → 其他角色/联动表情 → 额外手动解锁
        return [...commonUnlocked, ...playerMatched, ...charMatched, ...manualExtra];
    }

    function fxBuildEmojiPromptBlock(chatKey, explicitMembers = null) {
        const active = fxGetActiveEmojiGroups(chatKey, explicitMembers);
        if (active.length === 0) return '';
        const lines = [
            '<AVAILABLE_EMOJIS>',
            '说明：以下飞讯表情包均为对应角色或小动物、声骸、吉祥物的Q版形象，由先行公约制作并发行。',
            '选图原则：角色不必局限于使用自己专属的表情包，应根据当下情绪与语境挑选最贴合的一张；尤其可以优先或自然选用其他声骸、小动物或吉祥物类表情包。',
            '本次飞讯回复仅允许使用以下已解锁的表情包（格式为 <emoji>[表情: 名称]</emoji>，严禁自造未列出的表情包）：'
        ];
        active.forEach(({ group }) => {
            const listStr = group.items.map(it => `[表情: ${fxNormalizeEmojiName(`${group.name}-${it.name}`)}]`).join('、');
            lines.push(`- 【${group.name}】：${listStr}`);
        });
        lines.push('</AVAILABLE_EMOJIS>');
        return lines.join('\n');
    }

    // ========================================================================
    // 【表情包防裂图重载 + 多 CDN 备源切换 + 空闲单并发懒缓存】
    // 覆盖面板网格、底栏图标、管理列表、聊天气泡全部表情 <img>
    // ========================================================================
    function fxBuildEmojiMirrorUrls(origUrl) {
        const clean = String(origUrl || '').split('?')[0];
        const m = clean.match(/^https?:\/\/[^/]+\/gh\/([^/]+\/[^/@]+)@([^/]+)\/(.+)$/);
        if (!m) return [`${clean}?_r=${Date.now()}`];
        const [, repo, branch, relPath] = m;
        return [
            `${clean}?_r=${Date.now()}`,
            `https://fastly.jsdelivr.net/gh/${repo}@${branch}/${relPath}`,
            `https://cdn.jsdelivr.net/gh/${repo}@${branch}/${relPath}`,
            `https://gcore.jsdelivr.net/gh/${repo}@${branch}/${relPath}`,
            `https://raw.githubusercontent.com/${repo}/${branch}/${relPath}`
        ];
    }

    const fxLazyCachePending = new Set();
    const fxLazyCacheQueue = [];
    let fxLazyCacheTimer = null;
    let fxLazyCacheRunning = false;
    let fxEmojiRenderSeq = 0;

    function fxScheduleIdle(fn) {
        const ric = pWindow.requestIdleCallback || window.requestIdleCallback;
        if (typeof ric === 'function') ric(fn, { timeout: 2500 });
        else setTimeout(fn, 180);
    }

    function fxQueueLazyEmojiCache(origUrl, fetchUrl) {
        if (!origUrl || !/^https?:\/\//i.test(origUrl)) return;
        if (fxBlobUrlMap.has(origUrl) || fxLazyCachePending.has(origUrl)) return;
        fxLazyCachePending.add(origUrl);
        fxLazyCacheQueue.push({ origUrl, fetchUrl: fetchUrl || origUrl });
        if (!fxLazyCacheTimer && !fxLazyCacheRunning) {
            fxLazyCacheTimer = setTimeout(() => {
                fxLazyCacheTimer = null;
                fxPumpLazyEmojiCache();
            }, 900);
        }
    }

    function fxPumpLazyEmojiCache() {
        if (fxLazyCacheRunning || fxLazyCacheQueue.length === 0) return;
        fxLazyCacheRunning = true;
        fxScheduleIdle(async () => {
            const job = fxLazyCacheQueue.shift();
            if (!job) { fxLazyCacheRunning = false; return; }
            try {
                const cached = await fxGetCachedImage(job.origUrl);
                if (cached) {
                    if (!fxBlobUrlMap.has(job.origUrl)) fxBlobUrlMap.set(job.origUrl, fxDataUrlToBlobUrl(cached));
                } else {
                    const resp = await fetch(job.fetchUrl, { cache: 'force-cache' });
                    if (resp.ok) {
                        const blob = await resp.blob();
                        const dataUrl = await new Promise((res, rej) => {
                            const r = new FileReader();
                            r.onload = () => res(r.result);
                            r.onerror = () => rej(r.error);
                            r.readAsDataURL(blob);
                        });
                        if (!fxImgDB) await openFxImgDB();
                        await new Promise((res, rej) => {
                            const tx = fxImgDB.transaction([FX_IMG_STORE], 'readwrite');
                            tx.objectStore(FX_IMG_STORE).put(dataUrl, job.origUrl);
                            tx.oncomplete = () => res();
                            tx.onerror = () => rej(tx.error);
                        });
                        fxMemSet(job.origUrl, dataUrl);
                        if (!fxBlobUrlMap.has(job.origUrl)) fxBlobUrlMap.set(job.origUrl, fxDataUrlToBlobUrl(dataUrl));
                    }
                }
            } catch (e) {
            } finally {
                fxLazyCacheRunning = false;
                if (fxLazyCacheQueue.length > 0) {
                    fxLazyCacheTimer = setTimeout(() => {
                        fxLazyCacheTimer = null;
                        fxPumpLazyEmojiCache();
                    }, 120);
                }
            }
        });
    }

    function fxResolveEmojiRenderSrc(origUrl) {
        if (!origUrl) return '';
        if (fxBlobUrlMap.has(origUrl)) return fxBlobUrlMap.get(origUrl);
        if (fxImgMemCache.has(origUrl)) {
            const b = fxDataUrlToBlobUrl(fxImgMemCache.get(origUrl));
            fxBlobUrlMap.set(origUrl, b);
            return b;
        }
        return origUrl;
    }

    function fxEmojiImgLoadHandler(img) {
        if (!img) return;
        img.dataset.fxBroken = '0';
        img.classList.remove('fx-emoji-broken');
        const orig = img.dataset.origSrc;
        if (orig && img.src && /^https?:\/\//i.test(img.src)) {
            fxQueueLazyEmojiCache(orig, img.src);
        }
    }

    function fxEmojiImgErrorHandler(img) {
        if (!img) return;
        const orig = img.dataset.origSrc || img.getAttribute('src') || '';
        if (!orig) return;
        if (!img.dataset.origSrc) img.dataset.origSrc = orig;
        const retry = parseInt(img.dataset.fxRetry || '0', 10);
        const mirrors = fxBuildEmojiMirrorUrls(orig);
        if (retry < mirrors.length) {
            img.dataset.fxRetry = String(retry + 1);
            const nextUrl = mirrors[retry];
            const delay = 450 + retry * 450 + Math.floor(Math.random() * 250);
            setTimeout(() => {
                if (!img.isConnected) return;
                img.src = nextUrl;
            }, delay);
        } else {
            img.dataset.fxBroken = '1';
            img.classList.add('fx-emoji-broken');
            if (!img.dataset.origTitle) img.dataset.origTitle = img.title || '';
            img.title = (img.dataset.origTitle ? img.dataset.origTitle + ' - ' : '') + '加载失败，点击重新加载';
        }
    }

    function fxEmojiManualRetry(img) {
        if (!img || img.dataset.fxBroken !== '1') return false;
        const orig = img.dataset.origSrc || '';
        if (!orig) return false;
        img.dataset.fxRetry = '0';
        img.dataset.fxBroken = '0';
        img.classList.remove('fx-emoji-broken');
        if (img.dataset.origTitle) img.title = img.dataset.origTitle;
        img.src = `${orig.split('?')[0]}?_m=${Date.now()}`;
        return true;
    }

    pWindow.fxEmojiImgError = fxEmojiImgErrorHandler;
    pWindow.fxEmojiImgLoad = fxEmojiImgLoadHandler;
    pWindow.fxEmojiManualRetry = fxEmojiManualRetry;
    window.fxEmojiImgError = fxEmojiImgErrorHandler;
    window.fxEmojiImgLoad = fxEmojiImgLoadHandler;
    window.fxEmojiManualRetry = fxEmojiManualRetry;

    // 启动时从持久化(chat变量)回灌自定义角色到 FEIXUN_DB（不覆盖同名内置角色）
    (function fxLoadCustomChars() {
        try {
            // 优先全局，chat 补充；全局跨聊天可见
            const gCustom = getVariables({type: 'global'})?.fx_custom_chars;
            const cCustom = getVariables({type: 'chat'})?.fx_custom_chars;
            const merged = Object.assign({}, gCustom || {}, cCustom || {});
            if (merged && typeof merged === 'object') {
                Object.entries(merged).forEach(([k, v]) => {
                    if (v && v.name && !FEIXUN_DB.characters[k]) FEIXUN_DB.characters[k] = v;
                });
            }
        } catch (e) { console.warn('[飞讯] 回灌自定义角色失败', e); }
    })();

