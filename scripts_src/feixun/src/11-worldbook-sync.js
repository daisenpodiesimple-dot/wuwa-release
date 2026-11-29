    // ========================================================================
    // 5.5 世界书无缝注入与路由分发引擎 (Worldbook & Dispatch Engine)
    // ========================================================================
    let pLastCheckedUid = null; // 记录上次检查时的聊天UID
    let isCleaningWb = false;   // 防止异步并发的执行锁

    // 【存在性核验】角色绑定的书名 ≠ 实书存在：用户重新导入/替换世界书时，primary 可能指向
    // 一本已被删除的书。任何写入前必须确认该书真实存在于世界书列表（getWorldbookNames），
    // 否则返回 null 直接跳过，绝不凭绑定名强行写入（旧版助手曾把不存在的书名物化成新书，导致书里只剩聊天记录）。
    function fxResolveTargetWb() {
        const charWbs = getCharWorldbookNames('current');
        const candidate = (charWbs && charWbs.primary) || ((charWbs && charWbs.additional && charWbs.additional.length) ? charWbs.additional[0] : null);
        if (!candidate) return null;
        try { if (typeof getWorldbookNames === 'function' && !getWorldbookNames().includes(candidate)) return null; }
        catch (e) { return null; }
        return candidate;
    }

    async function checkAndCleanDirtyWorldbook() {
        if (isCleaningWb) return;
        try {
            let chatVars = getVariables({ type: 'chat' }) || {};
            let chatUid = chatVars.fx_wb_uid;

            // 【核心修复】如果当前 UID 存在，且与上次检查的完全一致，说明没切聊天，直接静默退出
            if (chatUid && pLastCheckedUid === chatUid) return;

            isCleaningWb = true;

            // 如果是全新聊天（没有 UID），则分配并注入新 UID
            if (!chatUid) {
                chatUid = generateUUID();
                await insertOrAssignVariables({ fx_wb_uid: chatUid }, { type: 'chat' });
            }

            const expectedName = `[chat_history]_${chatUid}`;
            const cfg = getFxGlobalConfig();

            const targetWb = fxResolveTargetWb();   // 存在性核验失败则返回 null，直接跳过
            
            if (targetWb) {
                let hasDirty = false;
                let hasCurrentEntry = false; // 【新增】用于标记当前聊天的词条是否已经存在

                await updateWorldbookWith(targetWb, (worldbook) => {
                    const cleanedWb = worldbook.filter(entry => {
                        if (entry.name && entry.name.startsWith('[chat_history]_')) {
                            if (entry.name !== expectedName) {
                                hasDirty = true; // 发现前缀匹配但 UID 不同的脏数据
                                return false;
                            } else {
                                hasCurrentEntry = true; // 发现了当前聊天完全匹配的合法词条
                            }
                        }
                        return true;
                    });
                    return hasDirty ? cleanedWb : worldbook;
                });
                

                // 【核心修复】：如果开启了世界书模式或共存模式，且缺少当前聊天的词条（或者刚刚清理了脏数据），立刻触发挂载同步
                if ((cfg.inject_mode === 'worldbook' || cfg.inject_mode === 'both') && (!hasCurrentEntry || hasDirty)) {
                    await syncFeixunToWorldbook(); 
                    // 注：syncFeixunToWorldbook 内部自带 hasData 判断，没有飞讯记录的纯洁聊天会自动 return，不会产生空词条
					notify('info', '检测到对话切换，已自动替换新的世界书聊天记录。');
                }
            }
            
            // 更新追踪锁，将当前 UUID 记录下来
            pLastCheckedUid = chatUid; 
        } catch (e) { 
            console.error("[飞讯] 脏数据校验失败", e); 
        } finally {
            isCleaningWb = false;
        }
    }

    // 切回正文模式时：卸载当前合法世界书条目的引擎
    async function removeFeixunWorldbook() {
        try {
            let chatVars = getVariables({ type: 'chat' });
            let chatUid = chatVars.fx_wb_uid;
            if (!chatUid) return;
            const entryName = `[chat_history]_${chatUid}`;
            const targetWb = fxResolveTargetWb();   // 存在性核验失败则返回 null，直接跳过
            if (targetWb) {
                await updateWorldbookWith(targetWb, (worldbook) => worldbook.filter(entry => entry.name !== entryName));
                pWindow.__fxLastWbSyncSig = null;
            }
        } catch(e) {}
    }

    // 世界书模式时：静默无痕的同步引擎
    async function syncFeixunToWorldbook() {
        try {
            let chatVars = getVariables({ type: 'chat' });
            let chatUid = chatVars.fx_wb_uid;
            if (!chatUid) {
                chatUid = generateUUID();
                await insertOrAssignVariables({ fx_wb_uid: chatUid }, { type: 'chat' });
            }
            const entryName = `[chat_history]_${chatUid}`;
            const cfg = getFxGlobalConfig();
            const allLogs = getFeixunLogs();
            const allSummaries = getFxSummaries();
            
            let hasData = false;
            let contentStr = "---\n<Feixun_Chat_History>\n# 飞讯聊天记录\n\n";
            Object.keys(allLogs).forEach(charKey => {

                // 【新增遮罩拦截】：如果当前角色正在生成回复，阻止其数据输出到世界书中
                if (pWindow.fxMaskedCharKey === charKey) return;
				
                const logs = allLogs[charKey];
                if (!logs || logs.length === 0) return;
                hasData = true;
                const displayName = getDisplayName(charKey);
                const isGroup = charKey.startsWith('group_');
                contentStr += `【${isGroup ? '群聊频道' : '私聊频道'}：${displayName}】\n`;
                const summaries = allSummaries[charKey] || [];
                if (summaries.length > 0) {
                    contentStr += "[前期记忆摘要]\n";
                    // 【修改】：在此处拼接 sum.startTime 和 sum.endTime，修复时间丢失问题
                    summaries.forEach(sum => { contentStr += `- [${sum.startTime} ~ ${sum.endTime}] ${sum.content}\n`; });
                }
                const retainCount = cfg.retain_raw_count;
                const recentLogs = logs.slice(-retainCount);
                contentStr += "[近期通讯记录]\n";
                if (recentLogs.length > 0) {
                    recentLogs.forEach(m => {
                        if (m.type === 'poke') contentStr += `[${m.gameTime}] 系统: ${fxWashEmojiTags(m.content)}\n`;
                        else contentStr += `[${m.gameTime}] ${getDisplayName(m.senderName)}${fxFormatQuoteForPrompt(m.replyTo)}: ${fxWashEmojiTags(m.content)}\n`;
                    });
                } else contentStr += "无\n";
                contentStr += "\n";
            });
            contentStr += "</Feixun_Chat_History>\n---";

            if (!hasData) return;

            const targetWb = fxResolveTargetWb();
            if (!targetWb) return; // 什么书都没挂，或绑定的书实际不存在（重导入中）：退避，绝不凭书名强行写入

            const targetDepth = Math.max(0, Math.min(20, cfg.inject_depth ?? 4));
            const syncSig = `${targetWb}|${entryName}|${targetDepth}|${contentStr}`;
            if (pWindow.__fxLastWbSyncSig === syncSig) return;

            await updateWorldbookWith(targetWb, (worldbook) => {
                const existingIdx = worldbook.findIndex(entry => entry.name === entryName);
                const newEntry = {
                    name: entryName, enabled: true,
                    strategy: { type: 'constant', keys: [], keys_secondary: { logic: 'and_any', keys: [] }, scan_depth: 'same_as_global' },
                    // 系统消息注入在指定深度（默认4）：条目仍写入角色绑定的世界书，仅位置参数从「角色定义之后」改为深度注入
                    position: { type: 'at_depth', depth: targetDepth, role: 'system' },
                    content: contentStr, probability: 100,
                    recursion: { prevent_incoming: false, prevent_outgoing: false, delay_until: null },
                    effect: { sticky: null, cooldown: null, delay: null }
                };
                if (existingIdx !== -1) {
                    newEntry.uid = worldbook[existingIdx].uid; // 继承 UID
                    worldbook[existingIdx] = newEntry;
                } else worldbook.push(newEntry);
                return worldbook;
            });
            pWindow.__fxLastWbSyncSig = syncSig;
        } catch (e) { console.error("[飞讯] 世界书同步失败", e); }
    }

    // 【增量更新正在输入气泡】无需清空整屏重绘聊天记录，只更新末尾的 .fx-typing-row 并滚动到底部
    function fxSyncTypingBubbleUI(charKey, animateLast = true) {
        if (currentChatChar !== charKey) return;
        const $area = p$('#fx-chat-area');
        if (!$area.length) return;
        $area.find('.fx-typing-row').remove();
        if (!(pWindow.fxIsQueueRunning && pWindow.fxGenerationQueue && pWindow.fxGenerationQueue.length > 0)) return;
        const activeTask = pWindow.fxGenerationQueue[0];
        if (!activeTask || activeTask.charKey !== charKey) return;
        let tName = "系统";
        let tAvatar = getDefaultAvatarBase64();
        if (activeTask.type === 'private' || activeTask.type === 'proactive') {
            tName = getDisplayName(charKey);
            tAvatar = fxResolveAvatar(charKey) || getDefaultAvatarBase64();
        } else if (activeTask.type === 'group') {
            tName = activeTask.payload.currentSpeaker;
            tAvatar = fxResolveAvatar(tName) || getDefaultAvatarBase64();
        } else if (activeTask.type === 'poke') {
            tName = activeTask.payload.targetName;
            tAvatar = fxResolveAvatar(tName) || getDefaultAvatarBase64();
        }
        const typingAnimClass = animateLast ? "fx-anim-fade-up-delayed" : "fx-anim-fade-up";
        $area.append(`
            <div class="fx-msg-row other fx-typing-row ${typingAnimClass}">
                <img src="${tAvatar}" class="fx-msg-avatar">
                <div class="fx-msg-wrapper other">
                    <div class="fx-msg-sender"><span>${getDisplayName(tName)}</span></div>
                    <div class="fx-msg-bubble" style="display:flex;align-items:center;height:34px;">
                        <div class="fx-typing-indicator"><div class="fx-dot"></div><div class="fx-dot"></div><div class="fx-dot"></div></div>
                    </div>
                </div>
            </div>
        `);
        const el = $area[0];
        if (el) el.scrollTop = el.scrollHeight;
    }

    // 全局路由：异步同步分发器
    async function dispatchFeixunSync() {
        const cfg = getFxGlobalConfig();
        if (cfg.inject_mode === 'both') {
            await syncFeixunToWorldbook();
            await syncAllPendingFeixunRecords();
        } else if (cfg.inject_mode === 'worldbook') {
            await syncFeixunToWorldbook();
        } else {
            await syncAllPendingFeixunRecords();
        }
    }


