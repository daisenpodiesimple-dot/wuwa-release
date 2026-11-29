// ========================================================================
    // 2.5. 物理楼层批量安全注入机制 (统合增强版)
    // ========================================================================
    
    // 【新】统合格式化渲染器
    function formatConsolidatedRecordsText(recordsMap) {
        const userName = getPlayerName();
        let text = `[系统提示：${userName}拿起了终端设备，以下是汇总的飞讯通讯记录：]\n---\n`;

        let privateText = "";
        let groupText = "";

        Object.keys(recordsMap).forEach(charKey => {
            // 【新增遮罩拦截】：如果当前角色正在队列中生成回复，忽略其数据，使其在正文中“暂时隐身”
            if (pWindow.fxMaskedCharKey === charKey) return;

            const records = recordsMap[charKey];
            if (!records || records.length === 0) return;

            let sectionText = "";
            const isGroup = charKey.startsWith('group_');
            if (isGroup) {
                const groupInfo = getFeixunGroups()[charKey];
                sectionText += `[群聊：${groupInfo ? groupInfo.name : '未知群聊'}]\n`;
            } else {
                sectionText += `[私聊：${getDisplayName(charKey)}]\n`;
            }

            records.forEach(r => {
                if (r.type === 'poke') sectionText += `[${r.gameTime || '未知'}] 系统: ${fxWashEmojiTags(r.content)}\n`;
                else sectionText += `[${r.gameTime || '未知'}] ${getDisplayName(r.senderName)}${fxFormatQuoteForPrompt(r.replyTo)}: ${fxWashEmojiTags(r.content)}\n`;
            });
            sectionText += "\n";

            if (isGroup) groupText += sectionText;
            else privateText += sectionText;
        });

        if (privateText) text += `【💬 私聊频道】\n${privateText}`;
        if (groupText) text += `【👥 群聊频道】\n${groupText}`;

        text += `---\n[系统提示：飞讯通讯记录展示完毕。]`;
        return text;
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

        // ===== 【替换原有逻辑】拦截无新消息时的隐身解除刷新 =====
        if (!hasPending) {
            // 虽然没有新消息，但我们检查一下正文是否需要因为隐身锁的解除而重绘
            try {
                const isHide = getFxGlobalConfig().hide_injected_text;
                const lastId848 = getChatMessages(-1)[0]?.message_id || 0;
                const startId848 = Math.max(0, lastId848 - 20);
                const msgs = getChatMessages(startId848 + '-' + lastId848);
                let needsUpdate = [];
                
                msgs.forEach(msg => {
                    if (msg.role === 'system' && msg.data && msg.data.is_feixun_record && msg.data.is_consolidated) {
                        // 按照当前最新的遮罩状态（此时 fxMaskedCharKey 应该是 null）重新生成预期文本
                        let expectedText = isHide ? "" : formatConsolidatedRecordsText(msg.data.fx_records_map || {});
                        // 如果酒馆里的现存文本和预期文本不一致（说明被遗留隐身了），强制揪出来刷新！
                        if (msg.message !== expectedText) {
                            needsUpdate.push({ message_id: msg.message_id, data: msg.data, message: expectedText });
                        }
                    }
                });
                
                if (needsUpdate.length > 0) {
                    await setChatMessages(needsUpdate, { refresh: 'affected' });
                    // console.log("[飞讯] 触发防卡死重绘，释放隐身记录");
                }
            } catch (e) {}
            return; 
        }
        // =========================================================
        
        pWindow.fxIsSyncing = true; // 上锁

        // toastr.info('检测到未归档记录，正在按频道统合注入物理楼层...', '飞讯系统');

        try {
            await cleanDirtyFeixunData();

            const allMsgs = getChatMessages(-1);
            let lastMsg = allMsgs.length > 0 ? allMsgs[0] : null;
            const isHide = getFxGlobalConfig().hide_injected_text; // 【新增】读取隐藏配置

            if (lastMsg && lastMsg.role === 'system' && lastMsg.data && lastMsg.data.is_feixun_record && lastMsg.data.is_consolidated) {
                let currentMap = lastMsg.data.fx_records_map || {};

                Object.keys(pendingMap).forEach(key => {
                    if (!currentMap[key]) currentMap[key] = [];
                    currentMap[key] = [...currentMap[key], ...pendingMap[key]];
                    pendingMap[key].forEach(m => { m.isInjected = true; m.injectedFloorId = lastMsg.message_id; });
                });

                lastMsg.data.fx_records_map = currentMap;
                // 【新增】如果开启隐藏，则直接写入空字符串，否则正常渲染
                let newText = isHide ? "" : formatConsolidatedRecordsText(currentMap);

                await setChatMessages([{ message_id: lastMsg.message_id, data: lastMsg.data, message: newText }], { refresh: 'affected' });
                console.log(`[飞讯] 追加同步统合记录 ${pendingCount} 条`);

            } else {
                let newData = { is_feixun_record: true, is_consolidated: true, fx_records_map: JSON.parse(JSON.stringify(pendingMap)) };
                let newText = isHide ? "" : formatConsolidatedRecordsText(newData.fx_records_map);

                await createChatMessages([{ role: 'system', message: newText, data: newData }], { insert_before: 'end' });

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
                if (checkMsgs && checkMsgs.length > 0 && checkMsgs[0].role === 'system' && checkMsgs[0].data?.is_feixun_record) foundFloor = checkMsgs[0];
            }
            if (!foundFloor) {
                const lastId = getChatMessages(-1)[0]?.message_id || 0;
                const startId = Math.max(0, lastId - 20);
                let recentMsgs = getChatMessages(`${startId}-${lastId}`);
                foundFloor = recentMsgs.reverse().find(m => {
                    if (m.role !== 'system') return false; 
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
                        let text = "";
                        if (!isHide) {
                            const uName = getPlayerName();
                            text = `[系统提示：${uName}拿起了终端设备查看飞讯APP，以下是实时的通讯记录：]\n---\n【私聊联系人：${getDisplayName(foundFloor.data.fx_char)}】\n`;
                            newRecords.forEach(r => text += `[${r.gameTime || '未知'}] ${r.senderName}: ${fxWashEmojiTags(r.content)}\n`);
                            text += `---\n[系统提示：飞讯通讯记录展示完毕。]`;
                        }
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
                    if (checkMsgs && checkMsgs.length > 0 && checkMsgs[0].role === 'system' && checkMsgs[0].data?.is_feixun_record) {
                        floors.set(m.injectedFloorId, checkMsgs[0]);
                    }
                }
            }
            // 2. 扫描最近 20 条 system 楼层兜底（聚合/旧格式按 globalMsgId 匹配）
            const lastId = getChatMessages(-1)[0]?.message_id || 0;
            const startId = Math.max(0, lastId - 20);
            let recentMsgs = getChatMessages(`${startId}-${lastId}`);
            for (const floor of recentMsgs.reverse()) {
                if (floors.has(floor.message_id)) continue;
                if (floor.role !== 'system' || !floor.data?.is_feixun_record) continue;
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
                        let text = "";
                        if (!isHide) {
                            const uName = getPlayerName();
                            text = `[系统提示：${uName}拿起了终端设备查看飞讯APP，以下是实时的通讯记录：]\n---\n【私聊联系人：${getDisplayName(floor.data.fx_char)}】\n`;
                            newRecords.forEach(r => text += `[${r.gameTime || '未知'}] ${r.senderName}: ${fxWashEmojiTags(r.content)}\n`);
                            text += `---\n[系统提示：飞讯通讯记录展示完毕。]`;
                        }
                        await setChatMessages([{ message_id: floor.message_id, data: floor.data, message: text }], { refresh: 'affected' });
                    }
                }
            }
        } catch (e) { console.error("[飞讯] 批量物理楼层抹除失败", e); }
    }

// ==========================================
    // 【新增】实时切换隐藏/显示正文物理楼层引擎
    // ==========================================
    async function toggleHideInjectedText(isHide) {
        try {
            // 获取正文全部楼层
            const msgs = getChatMessages('0-{{lastMessageId}}');
            let updatedMsgs = [];

            // 遍历寻找所有带有飞讯标记的系统楼层（仅收集内容真正发生变化的楼层，避免无意义重写）
            msgs.forEach(msg => {
                if (msg.role === 'system' && msg.data && msg.data.is_feixun_record) {
                    let newText = "";
                    // 如果是取消隐藏，我们需要把数据还原成文本
                    if (!isHide) {
                        if (msg.data.is_consolidated) {
                            newText = formatConsolidatedRecordsText(msg.data.fx_records_map || {});
                        } else {
                            // 兼容早期非统合版本的格式还原
                            const records = msg.data.fx_records || [];
                            const uName = getPlayerName();
                            newText = `[系统提示：${uName}拿起了终端设备查看飞讯APP，以下是实时的通讯记录：]\n---\n【私聊联系人：${getDisplayName(msg.data.fx_char)}】\n`;
                            records.forEach(r => newText += `[${r.gameTime || '未知'}] ${r.senderName}: ${fxWashEmojiTags(r.content)}\n`);
                            newText += `---\n[系统提示：飞讯通讯记录展示完毕。]`;
                        }
                    }
                    if ((msg.message || '') === newText) return;
                    // 更新对象的 message 字段（隐藏时为 ""，显示时为正常文本）
                    msg.message = newText;
                    updatedMsgs.push({ message_id: msg.message_id, data: msg.data, message: newText });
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
            notify('success', isHide ? '已将正文中的飞讯通讯记录完全隐藏。' : '已恢复正文中的飞讯通讯记录显示。');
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

