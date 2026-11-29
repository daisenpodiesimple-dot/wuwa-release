    // ========================================================================
    // 4.5. 发送拦截层 (打包任务并抛入引擎)
    // ========================================================================
    // 【临时发送缓存】记录各频道“仅发出、尚未触发 AI 回复”的消息，供后续点击正式发送键时合并触发
    pWindow.__fxQuietPending = pWindow.__fxQuietPending || {};

    function fxGetQuietPending(charKey) {
        if (!charKey) return [];
        const list = pWindow.__fxQuietPending?.[charKey];
        if (!Array.isArray(list) || list.length === 0) return [];
        const existingIds = new Set((getFeixunLogs()[charKey] || []).map(m => m.globalMsgId).filter(Boolean));
        const alive = list.filter(item => item && item.globalMsgId && existingIds.has(item.globalMsgId));
        pWindow.__fxQuietPending[charKey] = alive;
        return alive;
    }

    function fxConsumeQuietPending(charKey) {
        const alive = fxGetQuietPending(charKey);
        if (charKey && pWindow.__fxQuietPending) {
            pWindow.__fxQuietPending[charKey] = [];
        }
        return alive;
    }

    // 临时发送：仅把消息写入聊天记录并 0ms 上屏，不触发 AI 回复（支持主动结束话题或连发后统一触发）
    function handleQuietSendMessage(chatKey, parts, replyTo = null) {
        if (!chatKey || !Array.isArray(parts) || parts.length === 0) return;
        const userName = getPlayerName();
        const gameTime = getCurrentGameTime();
        const curLogs = (getFeixunLogs()[chatKey] || []).slice();
        const entries = [];
        const quietRecords = [];
        for (let pi = 0; pi < parts.length; pi++) {
            const content = String(parts[pi] || '').trim();
            if (!content) continue;
            const entry = {
                msgId: getNextMsgId(curLogs),
                globalMsgId: generateUUID(), timestamp: Date.now(), gameTime: gameTime,
                isUser: true, senderName: userName, content: content, type: 'text', isInjected: false, injectedFloorId: null
            };
            if (entries.length === 0 && replyTo) entry.replyTo = replyTo;
            curLogs.push(entry);
            entries.push(entry);
            quietRecords.push({ globalMsgId: entry.globalMsgId, content: entry.content });
        }
        if (entries.length === 0) return;
        pWindow.__fxQuietPending = pWindow.__fxQuietPending || {};
        if (!Array.isArray(pWindow.__fxQuietPending[chatKey])) pWindow.__fxQuietPending[chatKey] = [];
        pWindow.__fxQuietPending[chatKey].push(...quietRecords);
        fxAppendLogsOptimistic(chatKey, entries);
        renderChatMessages(chatKey, true, entries.length);
    }

    // 输入框为空且存在未触发回复的临时消息时，直接触发 AI 回复这批消息（不发新气泡、不触发群聊戳一戳）
    async function handleTriggerQuietReplies(chatKey) {
        const quietItems = fxConsumeQuietPending(chatKey);
        if (quietItems.length === 0) return;
        const batchIds = quietItems.map(item => item.globalMsgId);
        const combinedText = quietItems.map(item => item.content).join('\n');
        const userName = getPlayerName();
        const gameTime = getCurrentGameTime();
        const config = getFxGlobalConfig();

        if (chatKey.startsWith('group_')) {
            const groupId = chatKey;
            const group = await sanitizeGroup(groupId);
            const allMembers = (group?.members || []).filter(m => m !== userName);
            let replyQueue = extractMentions(combinedText, group?.members || []);
            const actualMaxResponders = Math.min(config.group_responder_max, allMembers.length);
            const randomCount = Math.floor(Math.random() * actualMaxResponders) + 1;
            let neededExtra = randomCount - replyQueue.length;
            if (neededExtra > 0) {
                const remainingMembers = allMembers.filter(m => !replyQueue.includes(m));
                const shuffled = [...remainingMembers].sort(() => Math.random() - 0.5);
                replyQueue = replyQueue.concat(shuffled.slice(0, neededExtra));
            }
            const hasSpoken = [userName];
            replyQueue.forEach(speaker => {
                hasSpoken.push(speaker);
                enqueueTask({
                    type: 'group', charKey: groupId,
                    payload: {
                        charKey: groupId, currentSpeaker: speaker, gameTime: gameTime, groupInfo: group,
                        emojiListText: Object.keys(FEIXUN_DB.emojis).map(k => `[表情: ${fxNormalizeEmojiName(k)}]`).join('、'),
                        msgCount: calcMsgCount(config, true),
                        hasSpoken: hasSpoken,
                        batchIds: batchIds
                    }
                });
            });
        } else {
            enqueueTask({
                type: 'private', charKey: chatKey,
                payload: {
                    charKey: chatKey, userName: userName, gameTime: gameTime,
                    displayName: getDisplayName(chatKey), charSignature: fxResolveSignature(chatKey) || '无',
                    msgCount: calcMsgCount(config, false),
                    emojiListText: Object.keys(FEIXUN_DB.emojis).map(k => `[表情: ${fxNormalizeEmojiName(k)}]`).join('、'),
                    batchIds: batchIds
                }
            });
        }
    }

    async function handlePrivateMessage(charKey, text, replyTo = null) {
        const userName = getPlayerName(); const gameTime = getCurrentGameTime();
        const quietItems = fxConsumeQuietPending(charKey);
        const quietBatchIds = quietItems.map(item => item.globalMsgId);
        // 【发送零延迟·乐观渲染】同步生成消息并写入内存待落盘缓冲，0ms 上屏并立刻入队，后台串行持久化
        const curLogs = getFeixunLogs()[charKey] || [];
        const entry = {
            msgId: getNextMsgId(curLogs),
            globalMsgId: generateUUID(), timestamp: Date.now(), gameTime: gameTime,
            isUser: true, senderName: userName, content: text.trim(), type: 'text', isInjected: false, injectedFloorId: null
        };
        if (replyTo) entry.replyTo = replyTo;
        fxAppendLogsOptimistic(charKey, [entry]);
        renderChatMessages(charKey, true);

        const config = getFxGlobalConfig();

        // 【重构】读取全局单人私聊上限控制
        enqueueTask({
            type: 'private', charKey: charKey,
            payload: {
                charKey: charKey, userName: userName, gameTime: gameTime,
                displayName: getDisplayName(charKey), charSignature: fxResolveSignature(charKey) || '无',
                msgCount: calcMsgCount(config, false),
                emojiListText: Object.keys(FEIXUN_DB.emojis).map(k => `[表情: ${fxNormalizeEmojiName(k)}]`).join('、'),
                batchIds: [...quietBatchIds, entry.globalMsgId]
            }
        });
    }

   async function handleGroupSendMessage(groupId, text, isDice = false, replyTo = null) {
        const group = await sanitizeGroup(groupId);
        const allMembers = (group?.members || []).filter(m => m !== getPlayerName());
        const userName = getPlayerName(); const gameTime = getCurrentGameTime();
        const config = getFxGlobalConfig(); // 获取群聊动态配置
        const quietItems = !isDice ? fxConsumeQuietPending(groupId) : [];
        const quietBatchIds = quietItems.map(item => item.globalMsgId);
        const quietText = quietItems.map(item => item.content).join('\n');
        
        // 【发送零延迟·乐观渲染】同步生成消息并写入内存待落盘缓冲，0ms 上屏并立刻入队，后台串行持久化
        const curLogs = getFeixunLogs()[groupId] || [];
        const entry = !isDice ? {
            msgId: getNextMsgId(curLogs),
            globalMsgId: generateUUID(), timestamp: Date.now(), gameTime: gameTime,
            isUser: true, senderName: userName, content: text.trim(), type: 'text', isInjected: false, injectedFloorId: null
        } : {
            msgId: getNextMsgId(curLogs),
            globalMsgId: generateUUID(), timestamp: Date.now(), gameTime: gameTime,
            isUser: false, senderName: '系统', content: `${userName} 戳了戳群成员`, type: 'poke', isInjected: false, injectedFloorId: null
        };
        if (!isDice && replyTo) entry.replyTo = replyTo;
        fxAppendLogsOptimistic(groupId, [entry]);
        const userMsgId = entry.globalMsgId;
        renderChatMessages(groupId, true);

        const mentionSource = quietText ? `${quietText}\n${text}` : text;
        let replyQueue = extractMentions(mentionSource, group.members); // 艾特的人排在最前面

        // 【逻辑重构】直接读取滑块设置的并发最大响应人数，处理群聊人数少于滑块值的边缘情况
        const actualMaxResponders = Math.min(config.group_responder_max, allMembers.length);
        const randomCount = Math.floor(Math.random() * actualMaxResponders) + 1;

        if (isDice) {
            // 如果是纯骰子动作，直接全随机抽取
            const shuffled = [...allMembers].sort(() => Math.random() - 0.5);
            replyQueue = shuffled.slice(0, randomCount);
        } else {
            // 【保持老逻辑】：如果艾特人数已经超标，就不切断，由他们全额回答；若没超标，则靠随机群友补齐
            let neededExtra = randomCount - replyQueue.length;
            if (neededExtra > 0) {
                const remainingMembers = allMembers.filter(m => !replyQueue.includes(m));
                const shuffled = [...remainingMembers].sort(() => Math.random() - 0.5);
                const extras = shuffled.slice(0, neededExtra);
                replyQueue = replyQueue.concat(extras);
            }
        }

        const mergedBatchIds = userMsgId ? [...quietBatchIds, userMsgId] : quietBatchIds;
        const hasSpoken = [userName]; 
        replyQueue.forEach(speaker => {
            hasSpoken.push(speaker);
            enqueueTask({
                type: 'group', charKey: groupId,
                payload: {
                    charKey: groupId, currentSpeaker: speaker, gameTime: gameTime, groupInfo: group,
                    emojiListText: Object.keys(FEIXUN_DB.emojis).map(k => `[表情: ${fxNormalizeEmojiName(k)}]`).join('、'),
                    msgCount: calcMsgCount(config, true), // 读取群聊单人连发上限
                    hasSpoken: hasSpoken,
                    batchIds: mergedBatchIds
                }
            });
        });
    }

    async function handleSendMessage(chatKey, text, replyTo = null) {
        if (!text.trim()) return;
        if (chatKey.startsWith('group_')) await handleGroupSendMessage(chatKey, text, false, replyTo);
        else await handlePrivateMessage(chatKey, text, replyTo);
    }

    // 批量发送多条用户消息，只触发一次回复
    async function handleSendMessageBatch(chatKey, parts, replyTo = null) {
        const quietItems = fxConsumeQuietPending(chatKey);
        const quietBatchIds = quietItems.map(item => item.globalMsgId);
        const quietText = quietItems.map(item => item.content).join('\n');
        if (chatKey.startsWith('group_')) {
            const groupId = chatKey;
            const group = await sanitizeGroup(groupId);
            const allMembers = (group?.members || []).filter(m => m !== getPlayerName());
            const userName = getPlayerName(); const gameTime = getCurrentGameTime();
            const config = getFxGlobalConfig();
            const combinedText = quietText ? `${quietText}\n${parts.join('\n')}` : parts.join('\n');
            // 【发送零延迟·乐观渲染】整批消息同步写入内存待落盘缓冲，0ms 上屏并立刻入队
            const curLogs = (getFeixunLogs()[groupId] || []).slice();
            const entries = [];
            const batchIds = [...quietBatchIds];
            for (let pi = 0; pi < parts.length; pi++) {
                const part = parts[pi];
                const entry = {
                    msgId: getNextMsgId(curLogs),
                    globalMsgId: generateUUID(), timestamp: Date.now(), gameTime: gameTime,
                    isUser: true, senderName: userName, content: part.trim(), type: 'text', isInjected: false, injectedFloorId: null
                };
                if (pi === 0 && replyTo) entry.replyTo = replyTo;
                curLogs.push(entry);
                entries.push(entry);
                batchIds.push(entry.globalMsgId);
            }
            fxAppendLogsOptimistic(groupId, entries);
            renderChatMessages(groupId, true, entries.length);
            let replyQueue = extractMentions(combinedText, group.members);
            const actualMaxResponders = Math.min(config.group_responder_max, allMembers.length);
            const randomCount = Math.floor(Math.random() * actualMaxResponders) + 1;
            let neededExtra = randomCount - replyQueue.length;
            if (neededExtra > 0) {
                const remainingMembers = allMembers.filter(m => !replyQueue.includes(m));
                const shuffled = [...remainingMembers].sort(() => Math.random() - 0.5);
                replyQueue = replyQueue.concat(shuffled.slice(0, neededExtra));
            }
            const hasSpoken = [userName];
            replyQueue.forEach(speaker => {
                hasSpoken.push(speaker);
                enqueueTask({
                    type: 'group', charKey: groupId,
                    payload: {
                        charKey: groupId, currentSpeaker: speaker, gameTime: gameTime, groupInfo: group,
                        emojiListText: Object.keys(FEIXUN_DB.emojis).map(k => `[表情: ${fxNormalizeEmojiName(k)}]`).join('、'),
                        msgCount: calcMsgCount(config, true),
                        hasSpoken: hasSpoken,
                        batchIds: batchIds || []
                    }
                });
            });
        } else {
            const userName = getPlayerName();
            const gameTime = getCurrentGameTime();
            // 【发送零延迟·乐观渲染】整批消息同步写入内存待落盘缓冲，0ms 上屏并立刻入队
            const curLogs = (getFeixunLogs()[chatKey] || []).slice();
            const entries = [];
            const batchIds = [...quietBatchIds];
            for (let pi = 0; pi < parts.length; pi++) {
                const part = parts[pi];
                const entry = {
                    msgId: getNextMsgId(curLogs),
                    globalMsgId: generateUUID(), timestamp: Date.now(), gameTime: gameTime,
                    isUser: true, senderName: userName, content: part.trim(), type: 'text', isInjected: false, injectedFloorId: null
                };
                if (pi === 0 && replyTo) entry.replyTo = replyTo;
                curLogs.push(entry);
                entries.push(entry);
                batchIds.push(entry.globalMsgId);
            }
            fxAppendLogsOptimistic(chatKey, entries);
            renderChatMessages(chatKey, true, entries.length);
            const config = getFxGlobalConfig();
            enqueueTask({
                type: 'private', charKey: chatKey,
                payload: {
                    charKey: chatKey, userName: userName, gameTime: gameTime,
                    displayName: getDisplayName(chatKey), charSignature: fxResolveSignature(chatKey) || '无',
                    msgCount: calcMsgCount(config, false),
                    emojiListText: Object.keys(FEIXUN_DB.emojis).map(k => `[表情: ${fxNormalizeEmojiName(k)}]`).join('、'),
                    batchIds: batchIds || []
                }
            });
        }
    }

    // ========================================================================
    // 5. 数据删除与编辑引擎
    // ========================================================================
    pWindow.fxDeleteMessage = async function(charKey, msgId) {
        // 【批量删除】点击删除按钮不再直接删除，改为进入批量删除模式并预选该条
        fxEnterBatchMode(charKey, msgId);
    }

    // ===== 批量删除模式 =====
    function fxEnterBatchMode(charKey, msgId) {
        if (!pWindow.fxBatchSelected) pWindow.fxBatchSelected = new Set();
        pWindow.fxBatchMode = true;
        pWindow.fxBatchCharKey = charKey;
        pWindow.fxBatchSelected.clear();
        if (msgId) pWindow.fxBatchSelected.add(msgId);
        p$('#fx-batch-bar').css('display', 'flex');
        p$('#fx-batch-delete').text('删除').prop('disabled', false);
        renderChatMessages(charKey, false);
        updateBatchBar();
    }
    function fxExitBatchMode() {
        pWindow.fxBatchMode = false;
        pWindow.fxBatchCharKey = null;
        if (pWindow.fxBatchSelected) pWindow.fxBatchSelected.clear();
        p$('#fx-batch-bar').hide();
    }
    function updateBatchBar() {
        const n = pWindow.fxBatchSelected ? pWindow.fxBatchSelected.size : 0;
        p$('#fx-batch-count').text('已选 ' + n + ' 条');
        p$('#fx-batch-delete').prop('disabled', n === 0);
    }
    // 【批量删除】检测选中消息会影响的总结归档：取最小编号 minNo，所有 endMsgId >= minNo 的归档都受影响（命中 + 后续归档）
    function findAffectedSummaries(charKey, ids) {
        try {
            const nums = (ids || []).map(id => parseInt(String(id).replace(/\D/g, ''), 10) || 0);
            if (nums.length === 0) return [];
            const minNo = Math.min(...nums);
            if (minNo <= 0) return [];
            const summaries = getFxSummaries()[charKey] || [];
            return summaries.filter(s => {
                const endNo = parseInt(String(s.endMsgId || '').replace(/\D/g, ''), 10) || 0;
                return endNo >= minNo;
            });
        } catch (e) { return []; }
    }

    const fxBatchDelete = async () => {
        const charKey = pWindow.fxBatchCharKey;
        const sel = pWindow.fxBatchSelected;
        if (!charKey || !sel || sel.size === 0) { notify('warning', '请先选择要删除的消息'); return; }
        const ids = Array.from(sel);
        // 【批量删除 + 总结归档联动】检测受影响归档，命中则先弹合并确认，一次说清
        const affectedSums = findAffectedSummaries(charKey, ids);
        if (affectedSums.length > 0) {
            const okDel = (pWindow.confirm || window.confirm)(
                '选中的 ' + sel.size + ' 条消息关联了 ' + affectedSums.length + ' 条总结归档（含受影响的后继归档）。\n' +
                '点击「确定」将同时删除这些消息与总结归档，删除后需要你手动重新总结；点击「取消」则不进行任何删除。'
            );
            if (!okDel) return; // 取消：整个删除不执行
        } else {
            if (!(pWindow.confirm || window.confirm)('确定删除选中的 ' + sel.size + ' 条消息吗？此操作不可恢复。')) return;
        }
        // 【零延迟乐观删除】点确认后立刻从界面移除勾选消息并退出批量模式，
        // 合并落盘与正文物理楼层清理放到后台串行异步完成，彻底消除等待卡顿
        const idSet = new Set(ids);
        const allLogs = getFeixunLogs();
        const targetMsgs = (allLogs[charKey] || []).filter(m => idSet.has(m.msgId));
        fxPurgePendingLogs(charKey, idSet);

        const _area = pWindow.document.getElementById('fx-chat-area');
        const _st = _area ? _area.scrollTop : 0;
        fxExitBatchMode();
        p$('#fx-chat-area').removeClass('fx-batch-mode');
        p$('#fx-chat-area .fx-msg-row, #fx-chat-area .fx-msg-poke-wrapper').each(function() {
            const $row = p$(this);
            const rid = $row.attr('data-row-msgid') || $row.attr('data-msgid');
            if (rid && idSet.has(rid)) {
                $row.remove();
            } else {
                $row.removeClass('fx-batch-selected');
                $row.find('.fx-batch-check, .fx-batch-row-mask').remove();
            }
        });
        while (p$('#fx-chat-area').children().last().hasClass('fx-time-divider')) {
            p$('#fx-chat-area').children().last().remove();
        }
        if (_area) _area.scrollTop = _st;
        if (affectedSums.length > 0) {
            notify('warning', '已删除 ' + targetMsgs.length + ' 条消息与 ' + affectedSums.length + ' 条关联总结归档，请手动重新总结。');
        } else {
            notify('success', '已删除 ' + targetMsgs.length + ' 条记录。');
        }

        (async () => {
            try {
                await withStoreLock(async () => {
                    const freshLogs = getFeixunLogs();
                    freshLogs[charKey] = (freshLogs[charKey] || []).filter(m => !idSet.has(m.msgId));
                    const patch = { feixun_logs: freshLogs };
                    if (affectedSums.length > 0) {
                        const freshSummaries = getFxSummaries();
                        const sumIds = new Set(affectedSums.map(s => s.summaryId));
                        freshSummaries[charKey] = (freshSummaries[charKey] || []).filter(s => !sumIds.has(s.summaryId));
                        patch.fx_summaries = freshSummaries;
                    }
                    await insertOrAssignVariables(patch, { type: 'chat' });
                });
                // 落盘后若仍在当前聊天且未重新进入批量模式，保持滚动位置静默重绘以刷新操作图标与时间分隔条
                if (currentChatChar === charKey && !pWindow.fxBatchMode) {
                    const a = pWindow.document.getElementById('fx-chat-area');
                    const curSt = a ? a.scrollTop : 0;
                    renderChatMessages(charKey, false, 1, false);
                    if (a) a.scrollTop = curSt;
                }
                await deletePhysicalFeixunMessages(charKey, targetMsgs);
                await dispatchFeixunSync();
            } catch (err) {
                console.warn('[飞讯] 批量删除后台落盘或清理异常:', err);
                notify('error', '批量删除后台同步异常：' + (err.message || err));
            }
        })();
    };

    pWindow.fxEditMessage = async function(charKey, msgId) {
        let allLogs = getFeixunLogs();
        if (allLogs[charKey]) {
            const logs = allLogs[charKey];
            const targetIndex = logs.findIndex(m => m.msgId === msgId);
            if (targetIndex !== -1) {
                // 【撤回】从目标消息向前合并连续的用户消息（戳一戳不算），整段一起撤回
                let runStart = targetIndex;
                while (runStart > 0) {
                    const prev = logs[runStart - 1];
                    if (prev && prev.isUser && prev.type !== 'poke') runStart--;
                    else break;
                }
                const removedMessages = logs.slice(runStart);
                // 连续用户消息按换行合并回输入框
                const userTexts = [];
                for (let i = runStart; i < logs.length; i++) {
                    if (logs[i].isUser && logs[i].type !== 'poke') userTexts.push(logs[i].content);
                    else break;
                }
                const rawText = userTexts.join('\n') || logs[targetIndex].content;
                // 【撤回 + 总结归档联动】复用批量删除的检测：endMsgId >= 段首编号的归档全部作废
                const affectedSums = findAffectedSummaries(charKey, removedMessages.map(m => m.msgId));
                let confirmMsg = "确定要撤回此消息及其之后的所有回复，并重新编辑吗？\n(这将会同步抹除正文中已经被注入的相关通讯楼层)";
                if (affectedSums.length > 0) {
                    confirmMsg += `\n\n此次撤回将同时作废 ${affectedSums.length} 条总结归档。`;
                }
                if (!confirm(confirmMsg)) return;
                // 【零延迟乐观更新】点确认后立刻从界面移除被撤回消息并把原文放回输入框，
                // 聊天变量落盘（合并单次写入）与物理楼层批量清理放到后台串行锁内异步完成，不再卡顿等待
                const removedIdSet = new Set(removedMessages.map(m => m.msgId));
                fxPurgePendingLogs(charKey, removedIdSet);
                p$('#fx-chat-area .fx-msg-row, #fx-chat-area .fx-msg-poke-wrapper').each(function() {
                    const $row = p$(this);
                    const rid = $row.attr('data-row-msgid') || $row.attr('data-msgid');
                    if (rid && removedIdSet.has(rid)) $row.remove();
                });
                while (p$('#fx-chat-area').children().last().hasClass('fx-time-divider')) {
                    p$('#fx-chat-area').children().last().remove();
                }
                const $input = p$('#fx-input');
                $input.val(rawText).trigger('input');
                try { $input.focus(); } catch (e) {}
                notify('success', `已成功撤回 ${removedMessages.length} 条记录${affectedSums.length > 0 ? `（${affectedSums.length} 条总结归档已作废）` : ''}，同时将消息返回输入框`);

                (async () => {
                    try {
                        await withStoreLock(async () => {
                            const freshLogs = getFeixunLogs();
                            freshLogs[charKey] = (freshLogs[charKey] || []).slice(0, runStart);
                            const patch = { feixun_logs: freshLogs };
                            if (affectedSums.length > 0) {
                                const freshSummaries = getFxSummaries();
                                const sumIds = new Set(affectedSums.map(s => s.summaryId));
                                freshSummaries[charKey] = (freshSummaries[charKey] || []).filter(s => !sumIds.has(s.summaryId));
                                patch.fx_summaries = freshSummaries;
                            }
                            await insertOrAssignVariables(patch, { type: 'chat' });
                        });
                        // 落盘后若用户尚未重发新消息，静默重绘一次以恢复上一条用户消息的撤回图标
                        if (currentChatChar === charKey && (getFeixunLogs()[charKey] || []).length === runStart) {
                            renderChatMessages(charKey, false);
                        }
                        await deletePhysicalFeixunMessages(charKey, removedMessages);
                        await dispatchFeixunSync();
                    } catch (e) {
                        console.warn('[飞讯] 撤回后台落盘或清理物理楼层异常:', e);
                    }
                })();
            }
        }
    }

