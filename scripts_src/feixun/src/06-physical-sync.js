// ========================================================================
    // 2.5. 物理楼层批量安全注入机制 (统合增强版)
    // ========================================================================
    
    // 【新】统合格式化渲染器（固定标签格式：对 AI 清晰省 Token，供正则渲染为飞讯小手机）
    function formatConsolidatedRecordsText(recordsMap) {
        const userName = getPlayerName();
        const safeAttr = String(userName || '漂泊者').replace(/"/g, '&quot;');
        const sections = [];

        const privateSections = [];
        const groupSections = [];

        Object.keys(recordsMap).forEach(charKey => {
            // 【新增遮罩拦截】：如果当前角色正在队列中生成回复，忽略其数据，使其在正文中“暂时隐身”
            if (pWindow.fxMaskedCharKey === charKey) return;

            const records = recordsMap[charKey];
            if (!records || records.length === 0) return;

            const isGroup = charKey.startsWith('group_');
            let header = '';
            if (isGroup) {
                const groupInfo = getFeixunGroups()[charKey];
                const gName = (groupInfo && groupInfo.name) ? groupInfo.name : '未知群聊';
                const members = (groupInfo && Array.isArray(groupInfo.members) && groupInfo.members.length > 0)
                    ? `|成员:${groupInfo.members.map(m => getDisplayName(m)).join(',')}`
                    : '';
                header = `[群聊|${gName}${members}]`;
            } else {
                header = `[私聊|${getDisplayName(charKey)}]`;
            }

            const lines = [header];
            records.forEach(r => {
                const t = r.gameTime || '未知';
                const body = fxWashEmojiTags(r.content);
                if (r.type === 'poke') {
                    lines.push(`[${t}] 系统: ${body}`);
                } else {
                    const sender = r.isUser ? userName : getDisplayName(r.senderName);
                    lines.push(`[${t}] ${sender}${fxFormatQuoteForPrompt(r.replyTo)}: ${body}`);
                }
            });

            if (isGroup) groupSections.push(lines.join('\n'));
            else privateSections.push(lines.join('\n'));
        });

        sections.push(...privateSections, ...groupSections);
        if (sections.length === 0) return '';
        return `<feixun_log player="${safeAttr}">\n${sections.join('\n\n')}\n</feixun_log>`;
    }

    // 【安全判定】仅认带有明确 is_feixun_record 标记的非第 0 层 user 飞讯楼层，彻底脱离历史 system 楼层，绝不误伤开场白或普通对话楼层
    function fxIsOwnedFeixunFloor(msg) {
        return !!(msg && msg.message_id > 0 && msg.role === 'user' && msg.data && msg.data.is_feixun_record);
    }

    // 【新】聚合型物理楼层注入引擎
    async function syncAllPendingFeixunRecords() {
	// 【新增并发锁】：防止事件冒泡或快速点击导致多次注入
        if (pWindow.fxIsSyncing) return;
        const allLogs = getFeixunLogs();
        let pendingMap = {};
        let hasPending = false;
        let pendingCount = 0;

        // 【防剧透】飞讯主面板未打开时，所有飞讯消息都不注入正文，避免用户还没看飞讯就被正文剧透
        const fxPanelOpen = p$('#fx-main-panel').is(':visible');
        Object.keys(allLogs).forEach(key => {
            // 【性能优化】当前正在队列中生成的频道跳过待注入扫描，避免刚发出的消息在 AI 开跑前白做一次全量楼层注入再隐身
            if (pWindow.fxMaskedCharKey === key) return;
            const unInjected = allLogs[key].filter(m => !m.isInjected && fxPanelOpen);
            if (unInjected.length > 0) {
                pendingMap[key] = unInjected;
                hasPending = true;
                pendingCount += unInjected.length;
            }
        });

        // ===== 拦截无新消息时的隐身解除刷新 =====
        if (!hasPending) {
            try {
                const isHide = getFxGlobalConfig().hide_injected_text;
                const lastId848 = getChatMessages(-1, { role: 'all', hide_state: 'all', include_swipes: false })[0]?.message_id || 0;
                const startId848 = Math.max(1, lastId848 - 20);
                if (lastId848 >= 1) {
                    const msgs = getChatMessages(startId848 + '-' + lastId848, { role: 'all', hide_state: 'all', include_swipes: false }) || [];
                    let needsUpdate = [];
                    msgs.forEach(msg => {
                        if (fxIsOwnedFeixunFloor(msg) && msg.data.is_consolidated) {
                            let expectedText = isHide ? "" : formatConsolidatedRecordsText(msg.data.fx_records_map || {});
                            if ((msg.message || '') !== expectedText) {
                                needsUpdate.push({ message_id: msg.message_id, data: msg.data, message: expectedText });
                            }
                        }
                    });
                    if (needsUpdate.length > 0) {
                        await setChatMessages(needsUpdate, { refresh: 'affected' });
                    }
                }
            } catch (e) {}
            return;
        }
        // =========================================================
        
        pWindow.fxIsSyncing = true; // 上锁

        try {
            await cleanDirtyFeixunData(true);

            const allMsgs = getChatMessages(-1, { role: 'all', hide_state: 'all', include_swipes: false });
            let lastMsg = allMsgs.length > 0 ? allMsgs[0] : null;
            const isHide = getFxGlobalConfig().hide_injected_text;

            if (lastMsg && fxIsOwnedFeixunFloor(lastMsg) && lastMsg.data.is_consolidated) {
                let currentMap = lastMsg.data.fx_records_map || {};

                Object.keys(pendingMap).forEach(key => {
                    if (!currentMap[key]) currentMap[key] = [];
                    currentMap[key] = [...currentMap[key], ...pendingMap[key]];
                    pendingMap[key].forEach(m => { m.isInjected = true; m.injectedFloorId = lastMsg.message_id; });
                });

                lastMsg.data.fx_records_map = currentMap;
                lastMsg.data.fx_owner_floor_id = lastMsg.message_id;
                let newText = isHide ? "" : formatConsolidatedRecordsText(currentMap);

                await setChatMessages([{ message_id: lastMsg.message_id, data: lastMsg.data, message: newText }], { refresh: 'affected' });
                console.log(`[飞讯] 追加同步统合记录 ${pendingCount} 条`);

            } else {
                const expectedFloorId = (lastMsg ? lastMsg.message_id : 0) + 1;
                let newData = { is_feixun_record: true, is_consolidated: true, fx_owner_floor_id: expectedFloorId, fx_records_map: JSON.parse(JSON.stringify(pendingMap)) };
                let newText = isHide ? "" : formatConsolidatedRecordsText(newData.fx_records_map);

                await createChatMessages([{ role: 'user', message: newText, data: newData }], { insert_before: 'end' });

                const lastNewId = getChatMessages(-1, { role: 'all', hide_state: 'all', include_swipes: false })[0]?.message_id || 0;
                const startNewId = Math.max(1, lastNewId - 20);
                let createdMsg = lastNewId >= 1
                    ? (getChatMessages(startNewId + '-' + lastNewId, { role: 'all', hide_state: 'all', include_swipes: false }) || []).reverse().find(m => fxIsOwnedFeixunFloor(m) && m.data.is_consolidated)
                    : null;
                if (createdMsg && createdMsg.data.fx_owner_floor_id !== createdMsg.message_id) {
                    createdMsg.data.fx_owner_floor_id = createdMsg.message_id;
                    await setChatMessages([{ message_id: createdMsg.message_id, data: createdMsg.data }], { refresh: 'none' });
                }
                Object.keys(pendingMap).forEach(key => {
                    pendingMap[key].forEach(m => {
                        m.isInjected = true;
                        m.injectedFloorId = createdMsg ? createdMsg.message_id : -999;
                    });
                });
                console.log(`[飞讯] 新建统合楼层同步记录 ${pendingCount} 条`);
            }

            // 【归档偏移修复】注入标记在锁内对最新快照重放落库，不再直接写回函数开头的陈旧全量，防止覆盖并发入账
            const markPlan = {};
            Object.keys(pendingMap).forEach(key => {
                markPlan[key] = pendingMap[key].map(m => ({ globalMsgId: m.globalMsgId, injectedFloorId: m.injectedFloorId }));
            });
            await withStoreLock(async () => {
                const freshLogs = getFeixunLogs();
                Object.keys(markPlan).forEach(key => {
                    const arr = freshLogs[key];
                    if (!arr) return;
                    markPlan[key].forEach(plan => {
                        const msg = arr.find(m => m.globalMsgId === plan.globalMsgId);
                        if (msg) { msg.isInjected = true; msg.injectedFloorId = plan.injectedFloorId; }
                    });
                });
                await saveFeixunLogs(freshLogs);
            });
        } catch (e) {
            console.error(`[飞讯] 消息统合注入失败`, e);
        } finally {
            pWindow.fxIsSyncing = false; // 【解锁】保证生命周期安全
        }
    }

    async function deletePhysicalFeixunMessage(charKey, targetMsg) {
        if (!targetMsg || !targetMsg.isInjected) return;
        try {
            let foundFloor = null;
            if (targetMsg.injectedFloorId && targetMsg.injectedFloorId !== -999) {
                let checkMsgs = getChatMessages(targetMsg.injectedFloorId);
                if (checkMsgs && checkMsgs.length > 0 && fxIsOwnedFeixunFloor(checkMsgs[0])) foundFloor = checkMsgs[0];
            }
            if (!foundFloor) {
                const lastId = getChatMessages(-1)[0]?.message_id || 0;
                const startId = Math.max(1, lastId - 20);
                let recentMsgs = lastId >= 1 ? getChatMessages(`${startId}-${lastId}`) : [];
                foundFloor = recentMsgs.reverse().find(m => {
                    if (!fxIsOwnedFeixunFloor(m)) return false;
                    if (m.data.is_consolidated) {
                        return m.data.fx_records_map?.[charKey]?.some(r => r.globalMsgId === targetMsg.globalMsgId);
                    } else { 
                        return m.data.fx_char === charKey && m.data.fx_records?.some(r => r.globalMsgId === targetMsg.globalMsgId);
                    }
                });
            }

            if (foundFloor) {
                const isHide = getFxGlobalConfig().hide_injected_text; // 【新增】读取隐藏配置
                
                if (foundFloor.data.is_consolidated) {
                    let currentMap = foundFloor.data.fx_records_map;
                    if (currentMap[charKey]) {
                        currentMap[charKey] = currentMap[charKey].filter(r => r.globalMsgId !== targetMsg.globalMsgId);
                        if (currentMap[charKey].length === 0) delete currentMap[charKey];
                    }
                    
                    if (Object.keys(currentMap).length === 0) {
                        await deleteChatMessages([foundFloor.message_id], { refresh: 'affected' });
                    } else {
                        foundFloor.data.fx_records_map = currentMap;
                        let newText = isHide ? "" : formatConsolidatedRecordsText(currentMap);
                        await setChatMessages([{ message_id: foundFloor.message_id, data: foundFloor.data, message: newText }], { refresh: 'affected' });
                    }
                } else {
                    let newRecords = foundFloor.data.fx_records.filter(r => r.globalMsgId !== targetMsg.globalMsgId);
                    if (newRecords.length === 0) {
                        await deleteChatMessages([foundFloor.message_id], { refresh: 'affected' });
                    } else {
                        foundFloor.data.fx_records = newRecords;
                        let text = isHide ? "" : formatConsolidatedRecordsText({ [foundFloor.data.fx_char]: newRecords });
                        await setChatMessages([{ message_id: foundFloor.message_id, data: foundFloor.data, message: text }], { refresh: 'affected' });
                    }
                }
            }
        } catch (e) { console.error("[飞讯] 物理楼层抹除失败", e); }
    }

    // ==========================================
    // 【新增】批量物理楼层抹除（楼层合并重写：N 条记录对同一楼层只重写一次）
    // ==========================================
    async function deletePhysicalFeixunMessages(charKey, msgs) {
        if (!msgs || !msgs.length) return;
        const idSet = new Set(msgs.filter(m => m && m.isInjected).map(m => m.globalMsgId));
        if (idSet.size === 0) return;
        try {
            const floors = new Map(); // floorId -> 楼层消息
            // 1. 按 injectedFloorId 定位楼层（同一楼层只定位一次）
            for (const m of msgs) {
                if (m.isInjected && m.injectedFloorId && m.injectedFloorId !== -999 && !floors.has(m.injectedFloorId)) {
                    let checkMsgs = getChatMessages(m.injectedFloorId);
                    if (checkMsgs && checkMsgs.length > 0 && fxIsOwnedFeixunFloor(checkMsgs[0])) {
                        floors.set(m.injectedFloorId, checkMsgs[0]);
                    }
                }
            }
            // 2. 扫描最近 20 条飞讯楼层兜底（聚合/旧格式按 globalMsgId 匹配）
            const lastId = getChatMessages(-1)[0]?.message_id || 0;
            const startId = Math.max(1, lastId - 20);
            let recentMsgs = lastId >= 1 ? getChatMessages(`${startId}-${lastId}`) : [];
            for (const floor of recentMsgs.reverse()) {
                if (floors.has(floor.message_id)) continue;
                if (!fxIsOwnedFeixunFloor(floor)) continue;
                if (floor.data.is_consolidated) {
                    if ((floor.data.fx_records_map?.[charKey] || []).some(r => idSet.has(r.globalMsgId))) floors.set(floor.message_id, floor);
                } else {
                    if ((floor.data.fx_records || []).some(r => idSet.has(r.globalMsgId))) floors.set(floor.message_id, floor);
                }
            }
            // 3. 每个楼层只重写一次
            const isHide = getFxGlobalConfig().hide_injected_text;
            for (const floor of floors.values()) {
                if (floor.data.is_consolidated) {
                    let currentMap = floor.data.fx_records_map;
                    if (currentMap[charKey]) {
                        currentMap[charKey] = currentMap[charKey].filter(r => !idSet.has(r.globalMsgId));
                        if (currentMap[charKey].length === 0) delete currentMap[charKey];
                    }
                    if (Object.keys(currentMap).length === 0) {
                        await deleteChatMessages([floor.message_id], { refresh: 'affected' });
                    } else {
                        floor.data.fx_records_map = currentMap;
                        let newText = isHide ? "" : formatConsolidatedRecordsText(currentMap);
                        await setChatMessages([{ message_id: floor.message_id, data: floor.data, message: newText }], { refresh: 'affected' });
                    }
                } else {
                    let newRecords = floor.data.fx_records.filter(r => !idSet.has(r.globalMsgId));
                    if (newRecords.length === 0) {
                        await deleteChatMessages([floor.message_id], { refresh: 'affected' });
                    } else {
                        floor.data.fx_records = newRecords;
                        let text = isHide ? "" : formatConsolidatedRecordsText({ [floor.data.fx_char]: newRecords });
                        await setChatMessages([{ message_id: floor.message_id, data: floor.data, message: text }], { refresh: 'affected' });
                    }
                }
            }
        } catch (e) { console.error("[飞讯] 批量物理楼层抹除失败", e); }
    }

    // ==========================================
    // 【新增】实时切换隐藏/显示正文物理楼层引擎（绝不删楼、绝不碰第 0 层）
    // ==========================================
    async function toggleHideInjectedText(isHide) {
        try {
            const msgs = getChatMessages('1-{{lastMessageId}}', { role: 'all', hide_state: 'all', include_swipes: false }) || [];
            let updatedMsgs = [];

            msgs.forEach(msg => {
                if (fxIsOwnedFeixunFloor(msg)) {
                    let newText = "";
                    if (!isHide) {
                        if (msg.data.is_consolidated) {
                            newText = formatConsolidatedRecordsText(msg.data.fx_records_map || {});
                        } else {
                            const records = msg.data.fx_records || [];
                            newText = formatConsolidatedRecordsText({ [msg.data.fx_char]: records });
                        }
                    }
                    if ((msg.message || '') === newText) return;
                    msg.message = newText;
                    updatedMsgs.push({ message_id: msg.message_id, data: msg.data, message: newText });
                }
            });

            if (updatedMsgs.length > 0) {
                const BATCH = 10;
                for (let i = 0; i < updatedMsgs.length; i += BATCH) {
                    const chunk = updatedMsgs.slice(i, i + BATCH);
                    await setChatMessages(chunk, { refresh: 'affected' });
                    if (i + BATCH < updatedMsgs.length) {
                        await new Promise(r => setTimeout(r, 16));
                    }
                }
            }
            
            notify(
                isHide ? 'warning' : 'success',
                isHide
                    ? '已将正文中的飞讯记录全部清空隐藏（注意：正文AI也将看不见这些飞讯聊天记录）。'
                    : '已恢复正文中的飞讯通讯记录显示。'
            );
        } catch (e) {
            console.error("[飞讯] 切换隐藏状态失败", e);
        }
    }

    // ========================================================================
    // 3. 群聊工具 (修复头像不全的 Bug)
    // ========================================================================
    function extractMentions(text, groupMembers) {
        const mentions = [];
        let mentionAll = false;
        const regex = /@([^\s，。！？,!?]+)/g; let match;
        while ((match = regex.exec(text)) !== null) {
            const name = match[1];
            if (name === '所有人' || name === '全体成员') {
                mentionAll = true;
                continue;
            }
            // 【修复】兼容艾特显示的去后缀名称
            const matchedMember = groupMembers.find(m => m === name || getDisplayName(m) === name);
            if (matchedMember && matchedMember !== getPlayerName()) mentions.push(matchedMember);
        }
        const uniqueNamed = [...new Set(mentions)];
        if (mentionAll) {
            const player = getPlayerName();
            const rest = groupMembers
                .filter(m => m !== player && !uniqueNamed.includes(m))
                .sort(() => Math.random() - 0.5);
            return uniqueNamed.concat(rest);
        }
        return uniqueNamed;
    }

    async function generateGroupAvatar(memberKeys) {
        const otherKeys = memberKeys.filter(k => k !== getPlayerName());
        // 并行加载头像 + 单张 2 秒超时兜底，避免慢图床串行卡死建群
        const loadImg = (src) => new Promise(res => {
            if (!src) return res(null);
            let settled = false;
            const done = (val) => { if (!settled) { settled = true; clearTimeout(timer); res(val); } };
            const timer = setTimeout(() => done(null), 2000);
            const img = new Image();
            img.crossOrigin = "Anonymous";
            img.onload = () => done(img);
            img.onerror = () => done(null);
            img.src = src;
        });

        const srcs = otherKeys.map(k => fxResolveAvatar(k)).filter(Boolean).slice(0, 6);
        const loaded = await Promise.all(srcs.map(s => loadImg(s)));
        const validImgs = loaded.filter(Boolean).slice(0, 4);

        // 使用本地原生 SVG 替代图床
        if (validImgs.length === 0) return getDefaultAvatarBase64();

        const canvas = document.createElement('canvas');
        canvas.width = 100; canvas.height = 100;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = "#e2e8f0"; ctx.fillRect(0, 0, 100, 100);

        const padding = 4;
        const size = (100 - padding * 3) / 2;

        validImgs.forEach((img, index) => {
            let x = padding, y = padding;
            if (validImgs.length === 1) {
                ctx.drawImage(img, padding, padding, 100 - padding*2, 100 - padding*2);
                return;
            } else if (validImgs.length === 2) {
                x = index === 0 ? padding : size + padding * 2; y = (100 - size) / 2;
            } else if (validImgs.length === 3) {
                if (index === 0) { x = (100 - size) / 2; y = padding; }
                else { x = index === 1 ? padding : size + padding * 2; y = size + padding * 2; }
            } else if (validImgs.length === 4) {
                x = (index % 2 === 0) ? padding : size + padding * 2;
                y = (index < 2) ? padding : size + padding * 2;
            }
            if (validImgs.length > 1) ctx.drawImage(img, x, y, size, size);
        });
        return canvas.toDataURL('image/png');
    }

    // ========================================================================
    // 【正则小手机资源与偏好桥接】供楼层内的 <feixun_log> 正则小手机零 Token 获取头像/表情与全局设置
    // ========================================================================
    const FX_PHONE_PREFS_KEY = 'fx_phone_card_prefs';
    const FX_PHONE_PREFS_DEFAULT = { theme: 'dark', defaultCollapsed: false };

    function fxReadPhonePrefs() {
        let prefs = { ...FX_PHONE_PREFS_DEFAULT };
        try {
            const gv = getVariables({ type: 'global' })?.[FX_PHONE_PREFS_KEY];
            if (gv && typeof gv === 'object') {
                if (gv.theme === 'light' || gv.theme === 'dark') prefs.theme = gv.theme;
                if (typeof gv.defaultCollapsed === 'boolean') prefs.defaultCollapsed = gv.defaultCollapsed;
                return prefs;
            }
        } catch (e) {}
        try {
            const ls = pWindow.localStorage?.getItem(FX_PHONE_PREFS_KEY);
            if (ls) {
                const parsed = JSON.parse(ls);
                if (parsed.theme === 'light' || parsed.theme === 'dark') prefs.theme = parsed.theme;
                if (typeof parsed.defaultCollapsed === 'boolean') prefs.defaultCollapsed = parsed.defaultCollapsed;
            }
        } catch (e) {}
        return prefs;
    }

    async function fxWritePhonePrefs(patch) {
        const next = { ...fxReadPhonePrefs(), ...(patch || {}) };
        next.theme = next.theme === 'light' ? 'light' : 'dark';
        next.defaultCollapsed = !!next.defaultCollapsed;
        try {
            pWindow.localStorage?.setItem(FX_PHONE_PREFS_KEY, JSON.stringify(next));
        } catch (e) {}
        try {
            await insertOrAssignVariables({ [FX_PHONE_PREFS_KEY]: next }, { type: 'global' });
        } catch (e) {
            console.warn('[飞讯] 写入小手机全局偏好失败', e);
        }
        try {
            pWindow.dispatchEvent(new pWindow.CustomEvent('fx-phone-prefs-changed', { detail: next }));
        } catch (e) {}
        return next;
    }

    function fxResolveAvatarByAnyName(name) {
        if (!name) return '';
        const clean = String(name).trim();
        let src = fxResolveAvatar(clean);
        if (src) return src;
        const keys = Object.keys(FEIXUN_DB.characters || {});
        for (let i = 0; i < keys.length; i++) {
            const k = keys[i];
            if (getDisplayName(k) === clean) {
                src = fxResolveAvatar(k);
                if (src) return src;
            }
        }
        return '';
    }

    function fxResolveGroupAvatarByName(groupName) {
        if (!groupName) return '';
        const clean = String(groupName).trim();
        const groups = getFeixunGroups() || {};
        const keys = Object.keys(groups);
        for (let i = 0; i < keys.length; i++) {
            const g = groups[keys[i]];
            if (g && g.name === clean && g.avatar) return g.avatar;
        }
        return '';
    }

    function fxResolveEmojiForCard(rawName) {
        if (!rawName) return null;
        try {
            const matchedKey = fxMatchEmojiKey(rawName);
            if (!matchedKey) return null;
            const origUrl = fxOrigEmojiUrls[matchedKey] || FEIXUN_DB.emojis[matchedKey];
            if (!origUrl) return null;
            const renderSrc = fxResolveEmojiRenderSrc(origUrl);
            return { key: matchedKey, url: renderSrc || origUrl, origUrl };
        } catch (e) {
            return null;
        }
    }

    pWindow.__FX_ASSETS__ = {
        ready: true,
        resolveAvatar: fxResolveAvatarByAnyName,
        resolveGroupAvatar: fxResolveGroupAvatarByName,
        resolveEmoji: fxResolveEmojiForCard,
        getDefaultAvatar: getDefaultAvatarBase64,
        getCurrentGameTime: getCurrentGameTime,
        getPhonePrefs: fxReadPhonePrefs,
        setPhonePrefs: fxWritePhonePrefs
    };
    try {
        pWindow.dispatchEvent(new pWindow.CustomEvent('fx-assets-ready'));
    } catch (e) {}


