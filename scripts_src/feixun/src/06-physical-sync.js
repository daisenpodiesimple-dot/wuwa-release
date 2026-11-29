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

    // 【新】统一识别飞讯楼层（兼容新版 user、老版 system、被酒馆归类为 assistant 且 name='system' 的旧楼层，以及孤儿飞讯楼层）
    function fxIsFeixunFloor(msg) {
        if (!msg) return false;
        const txt = String(msg.message || '').trim();
        // 1. 强特征正文直接识别（无论 role 是 user / system / assistant）
        if (/^<feixun_log[\s>]/.test(txt) && txt.includes('</feixun_log>')) return true;
        if (txt.startsWith('[系统提示：') && txt.includes('飞讯通讯记录')) return true;
        // 2. 元数据标记识别（防普通 AI 回复误继承脏数据：assistant 仅在空正文或 name=system 时认）
        if (msg.data && msg.data.is_feixun_record) {
            if (msg.role === 'user' || msg.role === 'system') return true;
            if (msg.role === 'assistant' && (txt === '' || msg.name === 'system')) return true;
        }
        return false;
    }

    // 【新】从单个飞讯楼层提取结构化 recordsMap（兼容统合版、早期单人版、以及孤儿 <feixun_log> 文本反解析）
    function fxExtractRecordsMapFromFloor(msg) {
        if (!msg) return {};
        if (msg.data?.is_consolidated && msg.data.fx_records_map && typeof msg.data.fx_records_map === 'object') {
            return JSON.parse(JSON.stringify(msg.data.fx_records_map));
        }
        if (msg.data?.fx_char && Array.isArray(msg.data.fx_records)) {
            return { [msg.data.fx_char]: JSON.parse(JSON.stringify(msg.data.fx_records)) };
        }
        const txt = String(msg.message || '').trim();
        const logMatch = txt.match(/<feixun_log(?:\s+player="([^"]*)")?>([\s\S]*?)<\/feixun_log>/);
        if (!logMatch) return {};

        const player = (logMatch[1] || getPlayerName() || '漂泊者').trim();
        const body = logMatch[2] || '';
        const lines = body.replace(/\r\n?/g, '\n').split('\n');
        const map = {};
        const groups = getFeixunGroups() || {};
        const charKeys = Object.keys(FEIXUN_DB.characters || {});

        const findCharKey = (displayName) => {
            if (FEIXUN_DB.characters?.[displayName]) return displayName;
            for (let i = 0; i < charKeys.length; i++) {
                if (getDisplayName(charKeys[i]) === displayName) return charKeys[i];
            }
            return displayName;
        };
        const findGroupKey = (groupName) => {
            const gKeys = Object.keys(groups);
            for (let i = 0; i < gKeys.length; i++) {
                if (groups[gKeys[i]]?.name === groupName) return gKeys[i];
            }
            return `group_${groupName}`;
        };

        let curKey = null;
        for (let i = 0; i < lines.length; i++) {
            const line = lines[i];
            const trimmed = line.trim();
            if (!trimmed) continue;
            const chMatch = trimmed.match(/^\[(私聊|群聊)\|([^|\]]+)(?:\|成员:[^\]]*)?\]$/);
            if (chMatch) {
                curKey = chMatch[1] === '群聊' ? findGroupKey(chMatch[2].trim()) : findCharKey(chMatch[2].trim());
                if (!map[curKey]) map[curKey] = [];
                continue;
            }
            const mMatch = line.match(/^\[([^\]]+)\]\s+(.+?):\s(.*)$/);
            if (mMatch && curKey) {
                const gameTime = mMatch[1].trim();
                let senderRaw = mMatch[2].trim();
                const content = mMatch[3];
                if (senderRaw === '系统') {
                    map[curKey].push({ type: 'poke', gameTime, senderName: '系统', content, isUser: false, isInjected: true });
                    continue;
                }
                let replyTo = null;
                const qMatch = senderRaw.match(/^(.+?)\s+\(回复\s+(?:(#?\S+)\s+)?(.+?)「([\s\S]*?)」\)$/);
                if (qMatch) {
                    senderRaw = qMatch[1].trim();
                    replyTo = { msgId: qMatch[2] || '', senderName: qMatch[3].trim(), content: qMatch[4] };
                }
                const isUser = senderRaw === player;
                map[curKey].push({
                    type: 'text',
                    gameTime,
                    senderName: isUser ? player : findCharKey(senderRaw),
                    isUser,
                    replyTo,
                    content,
                    isInjected: true
                });
            } else if (curKey && map[curKey] && map[curKey].length > 0) {
                map[curKey][map[curKey].length - 1].content += '\n' + line;
            }
        }
        return map;
    }

    function fxMergeRecordsMaps(targetMap, sourceMap) {
        Object.keys(sourceMap || {}).forEach(key => {
            const srcArr = sourceMap[key];
            if (!Array.isArray(srcArr) || srcArr.length === 0) return;
            if (!targetMap[key]) targetMap[key] = [];
            const seenIds = new Set(targetMap[key].map(r => r.globalMsgId).filter(Boolean));
            const seenSigs = new Set(targetMap[key].map(r => `${r.gameTime || ''}|${r.senderName || ''}|${r.content || ''}`));
            srcArr.forEach(r => {
                if (r.globalMsgId && seenIds.has(r.globalMsgId)) return;
                const sig = `${r.gameTime || ''}|${r.senderName || ''}|${r.content || ''}`;
                if (!r.globalMsgId && seenSigs.has(sig)) return;
                if (r.globalMsgId) seenIds.add(r.globalMsgId);
                seenSigs.add(sig);
                targetMap[key].push(r);
            });
        });
        return targetMap;
    }

    // 【新】自动检测并合并相邻的分裂飞讯楼层（同时自动修复历史 system 遗留楼层）
    async function mergeAdjacentFeixunFloors(scanAll = false, isHideOverride = undefined) {
        try {
            let lastId = -1;
            try { lastId = getLastMessageId(); } catch (e) {}
            if (lastId < 0) {
                const lastMsgArr = getChatMessages(-1, { role: 'all', hide_state: 'all', include_swipes: false });
                lastId = lastMsgArr?.[0]?.message_id ?? -1;
            }
            if (lastId < 0) return false;

            const range = scanAll ? `0-${lastId}` : `${Math.max(0, lastId - 25)}-${lastId}`;
            const msgs = getChatMessages(range, { role: 'all', hide_state: 'all', include_swipes: false }) || [];
            if (msgs.length === 0) return false;

            // 按连续相邻分组
            const runs = [];
            let curRun = [];
            for (let i = 0; i < msgs.length; i++) {
                if (fxIsFeixunFloor(msgs[i])) {
                    curRun.push(msgs[i]);
                } else {
                    if (curRun.length > 0) { runs.push(curRun); curRun = []; }
                }
            }
            if (curRun.length > 0) runs.push(curRun);

            const isHide = typeof isHideOverride === 'boolean' ? isHideOverride : !!getFxGlobalConfig().hide_injected_text;
            let didChange = false;
            let mergedCount = 0;

            // 从后往前处理，避免删除多余楼层导致前面楼层 message_id 偏移
            for (let rIdx = runs.length - 1; rIdx >= 0; rIdx--) {
                const run = runs[rIdx];
                const first = run[0];
                const needMerge = run.length >= 2;
                const needUpgrade = first.role !== 'user' || first.name === 'system' || !first.data?.is_feixun_record || !first.data?.is_consolidated;
                if (!needMerge && !needUpgrade) continue;

                const mergedMap = {};
                run.forEach(floor => {
                    fxMergeRecordsMaps(mergedMap, fxExtractRecordsMapFromFloor(floor));
                });
                const hasAnyRecord = Object.keys(mergedMap).length > 0;
                if (!hasAnyRecord && !needMerge) continue;

                const mergedData = Object.assign({}, first.data || {}, {
                    is_feixun_record: true,
                    is_consolidated: true,
                    fx_records_map: mergedMap
                });
                delete mergedData.fx_char;
                delete mergedData.fx_records;

                const newText = isHide ? "" : formatConsolidatedRecordsText(mergedMap);
                const isAtTail = run[run.length - 1].message_id === lastId;

                if (isAtTail && (first.role !== 'user' || first.name === 'system')) {
                    // 末尾旧 system/assistant 飞讯楼层（含相邻分裂层）：整体删除并刷新 DOM，再重建为干净的 user 楼层
                    await deleteChatMessages(run.map(m => m.message_id), { refresh: 'affected' });
                    await createChatMessages([{ role: 'user', message: newText, data: mergedData }], { insert_before: 'end', refresh: 'affected' });
                } else {
                    // 更新首层为干净 user 统合楼层，并删掉后面多余的分裂楼层
                    await setChatMessages([{
                        message_id: first.message_id,
                        role: 'user',
                        name: getPlayerName(),
                        data: mergedData,
                        message: newText
                    }], { refresh: 'affected' });
                    if (run.length > 1) {
                        await deleteChatMessages(run.slice(1).map(m => m.message_id), { refresh: 'affected' });
                    }
                }
                didChange = true;
                mergedCount++;
            }
            if (mergedCount > 0) {
                console.log(`[飞讯] 已自动合并/修复 ${mergedCount} 组飞讯楼层`);
            }
            return didChange;
        } catch (e) {
            console.warn('[飞讯] 自动合并相邻飞讯楼层异常:', e);
            return false;
        }
    }

    // 【新】聚合型物理楼层注入引擎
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

        // ===== 【替换原有逻辑】拦截无新消息时的隐身解除刷新 + 自动合并相邻分裂楼层 =====
        if (!hasPending) {
            // 虽然没有新消息，但我们检查一下是否有分裂楼层或隐身遗留需要刷新
            try {
                await mergeAdjacentFeixunFloors(false);
                const isHide = getFxGlobalConfig().hide_injected_text;
                const lastId848 = getChatMessages(-1, { role: 'all', hide_state: 'all', include_swipes: false })[0]?.message_id || 0;
                const startId848 = Math.max(0, lastId848 - 20);
                const msgs = getChatMessages(startId848 + '-' + lastId848, { role: 'all', hide_state: 'all', include_swipes: false });
                let needsUpdate = [];
                
                msgs.forEach(msg => {
                    if (fxIsFeixunFloor(msg) && msg.data && msg.data.is_consolidated) {
                        // 按照当前最新的遮罩状态（此时 fxMaskedCharKey 应该是 null）重新生成预期文本
                        let expectedText = isHide ? "" : formatConsolidatedRecordsText(msg.data.fx_records_map || {});
                        if ((msg.message || '') !== expectedText) {
                            needsUpdate.push({ message_id: msg.message_id, data: msg.data, message: expectedText });
                        }
                    }
                });
                
                if (needsUpdate.length > 0) {
                    await setChatMessages(needsUpdate, { refresh: 'affected' });
                }
            } catch (e) {}
            return; 
        }
        // =========================================================
        
        pWindow.fxIsSyncing = true; // 上锁

        // toastr.info('检测到未归档记录，正在按频道统合注入物理楼层...', '飞讯系统');

        try {
            await cleanDirtyFeixunData();
            await mergeAdjacentFeixunFloors(false);

            const allMsgs = getChatMessages(-1, { role: 'all', hide_state: 'all', include_swipes: false });
            let lastMsg = allMsgs.length > 0 ? allMsgs[0] : null;
            const isHide = getFxGlobalConfig().hide_injected_text; // 【新增】读取隐藏配置

            if (lastMsg && fxIsFeixunFloor(lastMsg)) {
                let currentMap = fxExtractRecordsMapFromFloor(lastMsg);

                Object.keys(pendingMap).forEach(key => {
                    if (!currentMap[key]) currentMap[key] = [];
                    currentMap[key] = [...currentMap[key], ...pendingMap[key]];
                });

                lastMsg.data = Object.assign({}, lastMsg.data || {}, {
                    is_feixun_record: true,
                    is_consolidated: true,
                    fx_records_map: currentMap
                });
                // 【新增】如果开启隐藏，则直接写入空字符串，否则正常渲染
                let newText = isHide ? "" : formatConsolidatedRecordsText(currentMap);

                // 如果上一楼是历史遗留的 system/assistant 楼层或残留名字为 system，先删除再重建为干净的 user 楼层，彻底防止分裂与名字异常
                if (lastMsg.role !== 'user' || lastMsg.name === 'system') {
                    const mergedData = JSON.parse(JSON.stringify(lastMsg.data));
                    await deleteChatMessages([lastMsg.message_id], { refresh: 'affected' });
                    await createChatMessages([{ role: 'user', message: newText, data: mergedData }], { insert_before: 'end', refresh: 'affected' });
                    const newFloorId = getChatMessages(-1, { role: 'all', hide_state: 'all', include_swipes: false })[0]?.message_id ?? -999;
                    Object.keys(pendingMap).forEach(key => {
                        pendingMap[key].forEach(m => { m.isInjected = true; m.injectedFloorId = newFloorId; });
                    });
                    console.log(`[飞讯] 合并旧楼层并重建 user 统合楼层，同步记录 ${pendingCount} 条`);
                } else {
                    Object.keys(pendingMap).forEach(key => {
                        pendingMap[key].forEach(m => { m.isInjected = true; m.injectedFloorId = lastMsg.message_id; });
                    });
                    await setChatMessages([{ message_id: lastMsg.message_id, data: lastMsg.data, message: newText }], { refresh: 'affected' });
                    console.log(`[飞讯] 追加同步统合记录 ${pendingCount} 条`);
                }

            } else {
                let newData = { is_feixun_record: true, is_consolidated: true, fx_records_map: JSON.parse(JSON.stringify(pendingMap)) };
                let newText = isHide ? "" : formatConsolidatedRecordsText(newData.fx_records_map);

                await createChatMessages([{ role: 'user', message: newText, data: newData }], { insert_before: 'end' });

                const lastNewId = getChatMessages(-1)[0]?.message_id || 0;
                const startNewId = Math.max(0, lastNewId - 20);
                let createdMsg = getChatMessages(startNewId + '-' + lastNewId).reverse().find(m => m.data && m.data.is_feixun_record && m.data.is_consolidated);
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
                if (checkMsgs && checkMsgs.length > 0 && (checkMsgs[0].role === 'user' || checkMsgs[0].role === 'system') && checkMsgs[0].data?.is_feixun_record) foundFloor = checkMsgs[0];
            }
            if (!foundFloor) {
                const lastId = getChatMessages(-1)[0]?.message_id || 0;
                const startId = Math.max(0, lastId - 20);
                let recentMsgs = getChatMessages(`${startId}-${lastId}`);
                foundFloor = recentMsgs.reverse().find(m => {
                    if (m.role !== 'user' && m.role !== 'system') return false; 
                    if (!m.data?.is_feixun_record) return false;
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
                    if (checkMsgs && checkMsgs.length > 0 && (checkMsgs[0].role === 'user' || checkMsgs[0].role === 'system') && checkMsgs[0].data?.is_feixun_record) {
                        floors.set(m.injectedFloorId, checkMsgs[0]);
                    }
                }
            }
            // 2. 扫描最近 20 条飞讯楼层兜底（聚合/旧格式按 globalMsgId 匹配）
            const lastId = getChatMessages(-1)[0]?.message_id || 0;
            const startId = Math.max(0, lastId - 20);
            let recentMsgs = getChatMessages(`${startId}-${lastId}`);
            for (const floor of recentMsgs.reverse()) {
                if (floors.has(floor.message_id)) continue;
                if ((floor.role !== 'user' && floor.role !== 'system') || !floor.data?.is_feixun_record) continue;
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
    // 【新增】实时切换隐藏/显示正文物理楼层引擎（兼容老 system 与孤儿飞讯楼层）
    // ==========================================
    async function toggleHideInjectedText(isHide) {
        try {
            // 先合并并升级全量相邻分裂/老 system/孤儿飞讯楼层，确保隐藏前数据已完整落入 data.fx_records_map
            await mergeAdjacentFeixunFloors(true, isHide);

            // 获取正文全部楼层（必须传 role: 'all', hide_state: 'all'，否则可能漏掉老 system 楼层）
            const msgs = getChatMessages('0-{{lastMessageId}}', { role: 'all', hide_state: 'all', include_swipes: false }) || [];
            let updatedMsgs = [];

            // 遍历寻找所有飞讯楼层（含新 user、老 system 与孤儿楼层）
            msgs.forEach(msg => {
                if (fxIsFeixunFloor(msg)) {
                    const map = fxExtractRecordsMapFromFloor(msg);
                    const nextData = Object.assign({}, msg.data || {}, {
                        is_feixun_record: true,
                        is_consolidated: true,
                        fx_records_map: Object.keys(map).length > 0 ? map : (msg.data?.fx_records_map || {})
                    });
                    delete nextData.fx_char;
                    delete nextData.fx_records;

                    let newText = isHide ? "" : formatConsolidatedRecordsText(nextData.fx_records_map || {});
                    if ((msg.message || '') === newText && msg.role === 'user' && msg.name !== 'system' && msg.data?.is_feixun_record) return;

                    msg.message = newText;
                    updatedMsgs.push({
                        message_id: msg.message_id,
                        role: 'user',
                        name: getPlayerName(),
                        data: nextData,
                        message: newText
                    });
                }
            });

            // 分片提交给酒馆 API，楼层较多时每批让出一帧避免主线程长时间冻结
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
            
            // 弹出即时响应的提示
            notify(
                isHide ? 'warning' : 'success',
                isHide
                    ? '已将正文中的飞讯记录全部清空隐藏（注意：正文AI也将看不见这些飞讯聊天记录）。'
                    : '已恢复正文中的飞讯通讯记录显示，并自动合并了相邻飞讯楼层。'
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


