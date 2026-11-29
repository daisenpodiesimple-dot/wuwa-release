// ==========================================
// 3. 全局监听与初始化
// ==========================================
$(async () => {
    try {
        await waitGlobalInitialized('Mvu');
    } catch (e) {
        if (typeof toastr !== 'undefined') toastr.error("MVU框架未加载，请检查！");
        console.error("MVU Framework not found.");
        return;
    }

    // ★★★ 在这里插入这一行，保证在后续逻辑执行前，最多花3秒等待数据库加载 ★★★
    await ensureGlobalStoryMap();

    if (typeof uninjectPrompts === 'function') {
        uninjectPrompts(['Chapter_Transition_Guide', 'OneOff_Transition_Guide', 'Transition_Guide_Persistent']);
    }

    const BTN_NAME = "📖 剧情控制台";
    if (typeof appendInexistentScriptButtons === 'function') {
        appendInexistentScriptButtons([{ name: BTN_NAME, visible: true }]);
        const btnEvent = getButtonEvent(BTN_NAME);
        
        eventOn(btnEvent, async () => {
            await loadUiDarkMode();
            await loadUiSizeMode();
            const $ui = $(`#${UI_ID}`);
            if ($ui.length === 0) {
                createOrUpdateUI(null); 
                try {
                    const d = await Mvu.getMvuData({ type: 'message', message_id: -1 });
                    if (d && d.stat_data) {
                        createOrUpdateUI(d.stat_data);
                    }
                } catch (e) {
                    console.warn("[StoryCtrl] UI初始化读取失败", e);
                }
            } else {
                $ui.toggle();
                // 重新显示时若位置已出界（隐藏期间窗口变化过）立即修正
                if ($ui.is(':visible')) storyClampFloat();
            }
        });
    }

    // ==========================================
    // 3.1 AI 自动逻辑流 (含新增的跳转逻辑)
    // ==========================================
    async function runLogicFlow(vars, persist) {
        if (isLogicUpdating) return;
        let data = vars.stat_data; 
        if (!data) return;

        // ★ 新增：AI 触发的剧情跳转 (初始化/中途)
        if (data.指令 && (data.指令.跳转版本 || data.指令.跳转版本_选项)) {
            setTimeout(async () => {
                const currentDepth = typeof getLastMessageId === 'function' ? getLastMessageId() : 0;
                
                // 为了通用，如果AI使用选项格式也兼容处理
                const targetVer = data.指令.跳转版本_选项 ? `下拉列表跳转` : data.指令.跳转版本;
                const targetPS = data.指令.修改后日谈模式为;

                // --- 情况 A: 开局初始化 (楼层 <= 2) ---
                if (currentDepth <= 2) {
                    console.log(`[StoryCtrl] 检测到开局跳转指令: ${targetVer} (楼层: ${currentDepth}) - 静默执行`);
                    try {
                        const currentMvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
                        const currentStatData = currentMvuData.stat_data || {};

                        if (!currentStatData.指令) currentStatData.指令 = {};
                        if (data.指令.跳转版本_选项) {
                             currentStatData.指令.跳转版本_选项 = data.指令.跳转版本_选项;
                        } else {
                             currentStatData.指令.跳转版本 = targetVer;
                        }
                        currentStatData.指令.修改后日谈模式为 = (targetPS !== undefined && targetPS !== null) ? targetPS : false;

                        const processedData = calculateStoryLogic(currentStatData);
                        
                        currentMvuData.stat_data = processedData;
                        syncInjections(processedData);
                        await Mvu.replaceMvuData(currentMvuData, { type: 'message', message_id: -1 });
                        createOrUpdateUI(processedData);
                        if (typeof toastr !== 'undefined') toastr.success(`剧情已初始化至: ${processedData.剧情显示}`);
                    } catch (e) { console.error(e); }
                    return;
                }

                // --- 情况 B: 中途跳转 (楼层 > 2) ---
                const userConfirmed = confirm(`【剧情跳转提示】\nAI 请求跳转至剧情版本：${targetVer}\n\n点击 [确定] 允许跳转。\n点击 [取消] 拒绝跳转。`);
                
                isLogicUpdating = true;
                try {
                    const currentMvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
                    const currentStatData = currentMvuData.stat_data || {};

                    if (userConfirmed) {
                        currentStatData._backupContext = {
                            storyState: _.cloneDeep(currentStatData._storyState || { majorVerIdx: 0, partIdx: 0, isPostScript: false }),
                            currentEvent: currentStatData.当前演绎事件,
                            currentNode: currentStatData.当前演绎事件节点,
                            prevEvent: currentStatData.已完成的上一个事件,
                            prevNode: currentStatData.已完成的上一个事件节点,
                            nextNode: currentStatData.即将进行的下一个事件节点,
                            termCondition: currentStatData.章节终止条件
                        };

                        const oldState = currentStatData._backupContext.storyState;
                        const oldTitle = getStoryDisplayString(oldState.majorVerIdx, oldState.partIdx, oldState.isPostScript);

                        if (!currentStatData.指令) currentStatData.指令 = {};
                        if (data.指令.跳转版本_选项) {
                             currentStatData.指令.跳转版本_选项 = data.指令.跳转版本_选项;
                        } else {
                             currentStatData.指令.跳转版本 = targetVer;
                        }
                        currentStatData.指令.修改后日谈模式为 = (targetPS !== undefined && targetPS !== null) ? targetPS : false;

                        const tempProcessed = calculateStoryLogic(_.cloneDeep(currentStatData));
                        const newTitle = tempProcessed.剧情显示;

                        currentStatData._trans_depth = currentDepth;
                        currentStatData._trans_prompt = `【剧情跳转指示】\n原定剧情线：${oldTitle}\n跳转目标剧情：${newTitle}\n\n用户同意了AI提出的时间线/版本跳转请求。请忽略原有的线性发展，直接根据“跳转目标剧情”的完整设定，以合理的叙事手段（如回忆结束、时间跳跃、梦境醒来、或直接转场）将剧情引导至新的篇章。`;
                        currentStatData.章节终止条件 = "（系统指令：剧情已发生时空跳转，请根据跳转后的新章节内容，在此处重新填写合理的章节终止条件）";

                        const processedData = calculateStoryLogic(currentStatData);
                        currentMvuData.stat_data = processedData;

                        syncInjections(processedData);
                        await Mvu.replaceMvuData(currentMvuData, { type: 'message', message_id: -1 });
                        createOrUpdateUI(processedData);
                        if (typeof toastr !== 'undefined') toastr.success(`已跳转至: ${newTitle}`);
                    } else {
                        // 取消跳转
                        if (currentStatData.指令) {
                             currentStatData.指令.跳转版本 = null;
                             currentStatData.指令.跳转版本_选项 = null;
                        }
                        const processedData = calculateStoryLogic(currentStatData); 
                        currentMvuData.stat_data = processedData;
                        syncInjections(processedData);
                        await Mvu.replaceMvuData(currentMvuData, { type: 'message', message_id: -1 });
                        createOrUpdateUI(processedData);
                        if (typeof toastr !== 'undefined') toastr.warning("剧情跳转已取消");
                    }
                } catch (e) { console.error(e); } finally { isLogicUpdating = false; }

            }, 10);
            return;
        }

        // --- 原有逻辑：AI 推进剧情 ---
        if (data.指令 && data.指令.推进剧情 === true) {
            setTimeout(async () => {
                const currentDepth = typeof getLastMessageId === 'function' ? getLastMessageId() : 0;
                
                if (currentDepth <= 0) {
                    console.warn("[StoryCtrl] 拦截了首层自动推进请求");
                    return;
                }

                const reason = data.章节终止条件 || "（未指定原因）";
                
                // ★★★ 预先计算好即将跳转的目标章节（新语义） ★★★
                let preNextMajor = data._storyState ? data._storyState.majorVerIdx : 0;
                let preNextPart = data._storyState ? data._storyState.partIdx : 0;
                let preNextPS = data._storyState ? data._storyState.isPostScript : false;
                const preWasPS = preNextPS;
                const preCurPart = preNextPart;

                const preVerData = STORY_MAP[preNextMajor];
                if (preVerData) {
                    const totalParts = preVerData.parts.length;
                    if (preNextPS) {
                        if (preNextPart >= totalParts - 1) {
                            preNextPS = false; 
                            preNextMajor += 1; 
                            preNextPart = 0;
                            if (preNextMajor >= STORY_MAP.length) {
                                preNextMajor = STORY_MAP.length - 1; 
                                preNextPS = true;
                            }
                        } else {
                            preNextPS = false;
                            preNextPart += 1;
                        }
                    } else if (preNextPart >= totalParts - 1) {
                        preNextPS = true;
                    } else {
                        preNextPart += 1;
                    }
                }
                const nextChapterTitle = getStoryDisplayString(preNextMajor, preNextPart, preNextPS);
                const preCurMajor = data._storyState ? data._storyState.majorVerIdx : 0;
                const currentChapterTitle = getStoryDisplayString(preCurMajor, preCurPart, preWasPS);
                // 大版本末尾判定：非后日谈且当前是本版本最后一个 Part（正常推进将进入后日谈）
                const atVersionEnd = !preWasPS && preNextPS;

                // ★ 弹窗一：章节终止条件确认
                let confirmMessage = `【剧情推进提示】\nAI 检测到当前章节「${currentChapterTitle}」终止条件已满足：\n“${reason}”\n\n`;
                if (!atVersionEnd) {
                    confirmMessage += `即将推进至下一章节：\n👉 ${nextChapterTitle}\n\n`;
                }
                confirmMessage += `是否推进剧情？\n\n点击 [确定] 允许推进。\n点击 [取消] 拒绝推进。`;

                let userConfirmed = confirm(confirmMessage);

                // ★ 弹窗二：大版本主线完结，让用户选择进入本版本后日谈还是跳到下一版本 Part 1
                let jumpNextVersion = false;
                if (userConfirmed && atVersionEnd) {
                    const epilogueTitle = getStoryDisplayString(preCurMajor, preCurPart, true);
                    const hasNextVersion = preCurMajor + 1 < STORY_MAP.length;
                    const nextVerTitle = hasNextVersion ? getStoryDisplayString(preCurMajor + 1, 0, false) : null;
                    let msg2 = `【大版本完结提示】\n检测到当前大版本主线已完结。\n\n是否进入后日谈模式？\n\n[确定] 进入后日谈：${epilogueTitle}\n`;
                    if (nextVerTitle) {
                        msg2 += `[取消] 跳过后日谈，直接推进至下一版本：${nextVerTitle}\n`;
                    } else {
                        msg2 += `（下一版本尚未更新，取消后将默认留在本版本后日谈）\n`;
                    }
                    msg2 += `\n后日谈模式不会主动推进主线，尽量不要引导AI主动推进主线（会导致剧情跑偏）；若要推进到下一个章节，请手动在剧情控制台进行。`;
                    const enterEpilogue = confirm(msg2);
                    if (!enterEpilogue) {
                        if (hasNextVersion) jumpNextVersion = true;
                        else if (typeof toastr !== 'undefined') toastr.warning("下一版本尚未更新，已默认进入本版本后日谈。");
                    }
                }
                
                isLogicUpdating = true;
                try {
                    const currentMvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
                    const currentStatData = currentMvuData.stat_data || {};
                    
                    if (userConfirmed) {
                        currentStatData._backupContext = {
                            storyState: _.cloneDeep(currentStatData._storyState || { majorVerIdx: 0, partIdx: 0, isPostScript: false }),
                            currentEvent: currentStatData.当前演绎事件,
                            currentNode: currentStatData.当前演绎事件节点,
                            prevEvent: currentStatData.已完成的上一个事件,
                            prevNode: currentStatData.已完成的上一个事件节点,
                            nextNode: currentStatData.即将进行的下一个事件节点,
                            termCondition: currentStatData.章节终止条件
                        };

                        const oldState = currentStatData._backupContext.storyState;
                        const oldTitle = getStoryDisplayString(oldState.majorVerIdx, oldState.partIdx, oldState.isPostScript);
                        
                        let nextMajor = oldState.majorVerIdx;
                        let nextPart = oldState.partIdx;
                        let nextPS = oldState.isPostScript;
                        const currentVerData = STORY_MAP[nextMajor];
                        if (currentVerData) {
                            const totalParts = currentVerData.parts.length;
                            if (nextPS) {
                                if (nextPart >= totalParts - 1) {
                                    nextPS = false; 
                                    nextMajor += 1; 
                                    nextPart = 0;
                                    if (nextMajor >= STORY_MAP.length) { 
                                        nextMajor = STORY_MAP.length - 1; 
                                        nextPS = true;
                                        if (typeof toastr !== 'undefined') toastr.warning("已是最终版本，无法继续推进。");
                                    }
                                } else {
                                    nextPS = false;
                                    nextPart += 1;
                                }
                            } else if (nextPart >= totalParts - 1) {
                                nextPS = true;
                            } else {
                                nextPart += 1;
                            }
                        }
                        // 大版本末尾用户选择跳过后日谈：直接推进至下一版本 Part 1
                        if (jumpNextVersion) {
                            nextMajor += 1;
                            nextPart = 0;
                            nextPS = false;
                        }
                        const newTitle = getStoryDisplayString(nextMajor, nextPart, nextPS);
                        // ★ 修复：弹窗二选择"跳过后日谈"时，原实现只改了提示文案，实际状态仍由下方 calculateStoryLogic
                        //   的推进指令处理（大版本末尾固定进入后日谈），导致取消后依然落在后日谈。
                        //   改用精准跳转指令驱动状态落到下一版本 Part 1，并清掉推进指令防止内部再推一格；
                        //   事件字段按推进逻辑的标准初始化。
                        if (jumpNextVersion) {
                            currentStatData.指令 = { 推进剧情: null, 跳转版本: null, 跳转版本_选项: { v: nextMajor, p: nextPart, ps: false }, 修改后日谈模式为: null, 重置高潮计数_角色名: null };
                            currentStatData.已完成的上一个事件 = currentStatData.当前演绎事件 || '无';
                            currentStatData.已完成的上一个事件节点 = currentStatData.当前演绎事件节点 || '无';
                            currentStatData.当前演绎事件 = `【${newTitle}】的初始阶段，处于最新章节的第一部分，请将当前事件和当前节点更新为对应章节的“主线事件1”和其第一个节点，并根据当前所处场景，为全新的剧情进行铺垫和衔接性演绎。`;
                            currentStatData.当前演绎事件节点 = `等待AI填入对应节点完整信息`;
                            currentStatData.即将进行的下一个事件节点 = `等待AI填入对应节点完整信息`;
                        }
                        currentStatData._trans_depth = currentDepth;
                        currentStatData._trans_prompt = `【剧情推进指示】\n上一章节：${oldTitle}\n当前章节（即将开始）：${newTitle}\n\n检测到剧情刚刚发生推进。请基于“上一章节”的结尾与“当前章节”的初始背景，撰写一段流畅自然的过渡剧情。`;
                        currentStatData.章节终止条件 = "（系统指令：剧情已进入新篇章，旧终止条件已失效。请根据当前新章节的剧情走向，在此处重新填写一个合理的章节终止条件）";

                        const processedData = calculateStoryLogic(currentStatData);
                        currentMvuData.stat_data = processedData;
                        
                        syncInjections(processedData); 
                        await Mvu.replaceMvuData(currentMvuData, { type: 'message', message_id: -1 });
                        createOrUpdateUI(processedData);
                        if (typeof toastr !== 'undefined') toastr.info("剧情已推进");
                    } else {
                        if (currentStatData.指令) currentStatData.指令.推进剧情 = null;
                        const processedData = calculateStoryLogic(currentStatData);
                        currentMvuData.stat_data = processedData;
                        syncInjections(processedData);
                        await Mvu.replaceMvuData(currentMvuData, { type: 'message', message_id: -1 });
                        createOrUpdateUI(processedData);
                        if (typeof toastr !== 'undefined') toastr.warning("剧情推进已取消");
                    }
                } catch(e) { console.error(e); } finally { isLogicUpdating = false; }
            }, 10);
            return;
        }

        const processedData = calculateStoryLogic(_.cloneDeep(data)); 

        if (!_.isEqual(data, processedData)) {
            console.log("[StoryCtrl] 状态变更，更新注入...");
            vars.stat_data = processedData; 
            syncInjections(processedData);
            createOrUpdateUI(processedData);
            // 心跳触发的补写：派生字段（剧情显示/剧情权重/是否为后日谈）只在内存里算出来，
            // 不写回存储的话状态栏、变量调试器、下一条消息的基底会一直停在初始化中。
            if (persist && processedData.剧情显示 && processedData.剧情显示 !== 'Database Missing' && processedData.剧情显示 !== 'Data Error') {
                isPersisting = true;
                try {
                    await Mvu.replaceMvuData(vars, { type: 'message', message_id: -1 });
                    console.log("[StoryCtrl] 剧情显示已写回存储:", processedData.剧情显示);
                } catch (e) {
                    console.warn("[StoryCtrl] 剧情显示写回失败", e);
                } finally {
                    setTimeout(() => { isPersisting = false; }, 2000);
                }
            }
        } else {
            createOrUpdateUI(data);
            syncInjections(data);
        }
    }

eventOn(Mvu.events.VARIABLE_UPDATE_ENDED, async (vars, oldVars) => {
        // 这一整段是"保护/修正"逻辑，任何一条脏数据都不该把后面的自动逻辑流一起带崩
        try {
        if (oldVars && oldVars.stat_data && oldVars.stat_data.女性角色 && vars.stat_data && vars.stat_data.女性角色) {
            const oldChars = oldVars.stat_data.女性角色;
            const newChars = vars.stat_data.女性角色;
            const oldNames = Object.keys(oldChars);
            Object.keys(newChars).forEach(newName => {
                const matchedOldName = oldNames.find(oldKey => oldKey === newName);
                if (matchedOldName) {
                    const oldCharData = oldChars[matchedOldName];
                    if (!oldCharData || typeof oldCharData !== 'object') return;
                    const wasPresent = oldCharData ? (oldCharData.是否在场 === true) : false;
                    if (!wasPresent) {
                        const isBecomingPresent = newChars[newName].是否在场 === true;
                        if (isBecomingPresent) {
                            const restoredChar = _.cloneDeep(oldCharData);
                            restoredChar.是否在场 = true;
                            // 允许AI更新的可变字段：内心想法、当前穿着、物品、好感度
                            const newCharData = newChars[newName];
                            if (newCharData) {
                                if (newCharData.额外信息 && newCharData.额外信息.内心想法 !== undefined) {
                                    _.set(restoredChar, '额外信息.内心想法', newCharData.额外信息.内心想法);
                                }
                                if (newCharData.当前穿着) {
                                    restoredChar.当前穿着 = _.cloneDeep(newCharData.当前穿着);
                                }
                                if (newCharData.物品 !== undefined) {
                                    restoredChar.物品 = newCharData.物品;
                                }
                                if (newCharData.好感度 !== undefined) {
                                    restoredChar.好感度 = newCharData.好感度;
                                }
                            }
                            vars.stat_data.女性角色[newName] = restoredChar;
                        } else {
                            // 不在场→仍不在场：只放行好感度，其余字段保持旧数据
                            const restoredChar = _.cloneDeep(oldCharData);
                            if (newChars[newName]?.好感度 !== undefined) {
                                restoredChar.好感度 = newChars[newName].好感度;
                            }
                            vars.stat_data.女性角色[newName] = restoredChar;
                        }
                    }
                }
            });
        }
        } catch (e) { console.warn("[StoryCtrl] 女性角色保护异常", e); }

        // 【NPC漂泊者保护】拦截 AI 对 stat_data.NPC漂泊者 的擅自修改。
        // '是否存在'是世界设定（有无此NPC），不是'是否在场'。用户选定后不得改。
        // 仅拦 AI：状态栏 editNPCRover 改前会设 window.__fxUserNpcEdit 时间窗标记，标记有效则放行。
        try {
            const oldNpc = oldVars?.stat_data?.NPC漂泊者;
            const newNpc = vars?.stat_data?.NPC漂泊者;
            if (oldNpc && newNpc && JSON.stringify(oldNpc) !== JSON.stringify(newNpc)) {
                const userEditTs = (typeof window !== 'undefined') ? window.__fxUserNpcEdit : 0;
                const isUserEdit = userEditTs && (Date.now() - userEditTs < 3000);
                if (!isUserEdit) {
                    console.warn('[StoryCtrl] 拦截 AI 修改 NPC漂泊者，已还原:', newNpc, '->', oldNpc);
                    vars.stat_data.NPC漂泊者 = _.cloneDeep(oldNpc);
                }
            }
        } catch (e) { console.warn('[StoryCtrl] NPC漂泊者拦截异常', e); }

        try { await runLogicFlow(vars); } catch (e) { console.warn("[StoryCtrl] 自动逻辑流异常", e); }
    });

    setInterval(async () => {
        if ($(`#${UI_ID}`).is(':visible')) {
            try {
                const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
                if (mvuData && mvuData.stat_data) {
                    createOrUpdateUI(mvuData.stat_data);
                }
            } catch(e) {}
        }
        try {
            const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
            if (mvuData && mvuData.stat_data) {
                const title = mvuData.stat_data.剧情显示;
                const st = mvuData.stat_data._storyState || {};
                // 派生字段缺失/脏（开局 initvar 没写、或上一条消息继承了初始化中）时补算并落盘。
                // 只改内存不写回的话，状态栏和变量调试器会永远停在「初始化中...」。
                const psStale = String(mvuData.stat_data.是否为后日谈) !== String(!!st.isPostScript);
                const needFix = mvuData.stat_data._storyState
                    && (!title || title === '初始化中...' || title === 'Data Error' || !mvuData.stat_data.剧情权重 || psStale);
                if (needFix && !isLogicUpdating && !isPersisting) {
                    await runLogicFlow(mvuData, true);
                }
                syncInjections(mvuData.stat_data);
            }
        } catch(e) { console.warn("[StoryCtrl] 心跳补算失败", e); }
    }, 1000);

    // ==========================================
    // 3.2 物理清理：挂载生命周期卸载事件 (防止幽灵UI残留)
    // ==========================================
    function destroyStoryUI() {
        closeStoryJumpModal();
        const $ui = $(`#${UI_ID}`);
        if ($ui.length > 0) {
            $ui.remove();
            console.log("[StoryCtrl] 生命周期结束，剧情悬浮窗已被物理销毁。");
        }
        // 同步清理注入的缩放样式标签
        $(`#style_${UI_ID}`).remove();
    }
    // 监听脚本所在的 window 被卸载或隐藏瞬间，强制拔除 DOM
    $(window).on('unload', destroyStoryUI);
    $(window).on('pagehide', destroyStoryUI);

    console.log("【WuWa 剧情控制台 v3.4.6】已挂载 (数据源解耦版+增强防残留)");
});

