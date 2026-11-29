    function getCurrentGameTime() {
        try {
            const mvuData = getVariables({ type: 'message', message_id: -1 });
            if (mvuData?.stat_data?.['当前时间']) return mvuData.stat_data['当前时间'];
        } catch (e) {} return "未知时间"; 
    }

    // 时间格式校验：只需以"第N年 M月D日"开头即视为合格
    const FX_TIME_REGEX = /^第\d+年\s*\d+月\d+日/;
    function fxValidateTime(timeStr) {
        return typeof timeStr === 'string' && FX_TIME_REGEX.test(timeStr.trim());
    }

    // 解析游戏时间字符串（如 "第1年 4月6日 周日 18:50"）为结构化对象，用于微信/QQ 风格时间分组与相对时间计算
    const FX_MONTH_DAYS = [0, 31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];
    function fxParseGameTime(timeStr) {
        if (!fxValidateTime(timeStr)) return null;
        const s = timeStr.trim();
        const m = s.match(/^第(\d+)年\s*(\d+)月(\d+)日(?:\s*(?:周|星期)([一二三四五六日天]))?(?:\s*(\d{1,2}):(\d{2}))?/);
        if (!m) return null;
        const year = parseInt(m[1], 10);
        const month = parseInt(m[2], 10);
        const day = parseInt(m[3], 10);
        const weekday = m[4] || '';
        const hasClock = m[5] !== undefined && m[6] !== undefined;
        const hour = hasClock ? parseInt(m[5], 10) : 0;
        const minute = hasClock ? parseInt(m[6], 10) : 0;
        if (month < 1 || month > 12 || day < 1 || day > 31 || hour > 23 || minute > 59) return null;
        let dayOfYear = day;
        for (let i = 1; i < month; i++) dayOfYear += FX_MONTH_DAYS[i];
        const totalDays = (year - 1) * 365 + dayOfYear;
        const totalMinutes = totalDays * 1440 + hour * 60 + minute;
        const hhmm = hasClock ? `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}` : '';
        return { year, month, day, weekday, hasClock, hour, minute, hhmm, totalDays, totalMinutes, raw: s };
    }

    // 生成居中时间分隔条的简短文本（对比当前游戏时间）：当天→HH:mm；1~6天前→N天前 HH:mm；更早/跨年→第N年 M月D日 HH:mm
    function fxFormatShortGameTime(parsed, nowParsed) {
        if (!parsed) return '';
        const clockPart = parsed.hhmm ? ` ${parsed.hhmm}` : '';
        if (nowParsed) {
            const diffDays = nowParsed.totalDays - parsed.totalDays;
            if (diffDays === 0) return parsed.hhmm || `${parsed.month}月${parsed.day}日`;
            if (diffDays >= 1 && diffDays <= 6) return `${diffDays}天前${clockPart}`;
            if (parsed.year === nowParsed.year && diffDays > 6) return `${parsed.month}月${parsed.day}日${clockPart}`;
        }
        return `第${parsed.year}年 ${parsed.month}月${parsed.day}日${clockPart}`;
    }

    // 判断是否需要插入新的居中时间分隔条（微信/QQ 风格动态节奏）：
    // 1) 首条有效时间消息；2) 跨天；3) 单步间隔 >= 3 分钟；
    // 4) 距离上次显示时间条已累计 >= 5 分钟且至少间隔 3 条消息；
    // 5) 连续密集刷屏累计达到 16 条消息自动补打一次时间锚点
    function fxShouldShowTimeDivider(lastShownParsed, prevParsed, curParsed, msgsSinceDivider) {
        if (!curParsed) return false;
        if (!lastShownParsed || !prevParsed) return true;
        if (lastShownParsed.totalDays !== curParsed.totalDays || prevParsed.totalDays !== curParsed.totalDays) return true;
        if (!prevParsed.hasClock || !curParsed.hasClock || !lastShownParsed.hasClock) return prevParsed.raw !== curParsed.raw;
        const stepDiff = Math.abs(curParsed.totalMinutes - prevParsed.totalMinutes);
        if (stepDiff >= 3) return true;
        const anchorDiff = Math.abs(curParsed.totalMinutes - lastShownParsed.totalMinutes);
        if (anchorDiff >= 5 && msgsSinceDivider >= 3) return true;
        if (msgsSinceDivider >= 16) return true;
        return false;
    }

    // 往前找最近一条格式正确的飞讯时间（不包含 beforeIndex 本身）
    function fxFindLastValidTime(charKey, beforeIndex) {
        const logs = getFeixunLogs()[charKey] || [];
        for (let i = (beforeIndex !== undefined ? beforeIndex - 1 : logs.length - 1); i >= 0; i--) {
            if (fxValidateTime(logs[i]?.gameTime)) return logs[i].gameTime;
        }
        return null;
    }

    // 辅助：0ms 乐观更新单条消息的时间 DOM（含合法性样式切换），后台落盘后再静默保位刷新时间分隔条
    function fxApplyTimeOptimisticDOM(charKey, msgId, newTime) {
        const isValid = fxValidateTime(newTime);
        const $t = p$(`#fx-chat-area .fx-msg-time[data-char="${charKey}"][data-msgid="${msgId}"]`);
        if ($t.length) {
            const $hidden = $t.find('.fx-msg-hidden-tag').clone();
            $t.toggleClass('fx-time-hover-only', isValid).empty().append(document.createTextNode(newTime));
            if ($hidden.length) $t.append($hidden);
            if (!isValid) {
                $t.append(` <i class="fa-solid fa-triangle-exclamation fx-time-fix" style="color:#e53e3e; cursor:pointer;" title="时间格式异常，点击修复" data-char="${charKey}" data-msgid="${msgId}"></i>`);
            }
        }
        // 同步更新待落盘内存缓冲中的对应记录
        const pendingArr = pWindow.__fxPendingLogs?.[charKey];
        if (Array.isArray(pendingArr)) {
            const pItem = pendingArr.find(m => m && m.msgId === msgId);
            if (pItem) pItem.gameTime = newTime;
        }
    }

    function fxPersistTimeChangeAsync(charKey, msgId, newTime) {
        (async () => {
            try {
                await withStoreLock(async () => {
                    const freshLogs = getFeixunLogs();
                    const fArr = freshLogs[charKey] || [];
                    const fTarget = fArr.find(m => m.msgId === msgId);
                    if (fTarget) { fTarget.gameTime = newTime; await saveFeixunLogs(freshLogs); }
                });
                // 落盘后若仍在当前聊天且未处于批量模式，保持滚动位置静默刷新时间分隔条
                if (currentChatChar === charKey && !pWindow.fxBatchMode) {
                    const _area = pWindow.document.getElementById('fx-chat-area');
                    const _st = _area ? _area.scrollTop : 0;
                    renderChatMessages(charKey, false, 1, false);
                    if (_area) _area.scrollTop = _st;
                }
            } catch (e) {
                console.warn('[飞讯] 消息时间后台落盘异常:', e);
            }
        })();
    }

    // 手动修复单条消息时间：找最近有效时间替代，找不到则提示用户手动编辑
    async function fxFixTime(charKey, msgId) {
        const allLogs = getFeixunLogs();
        const logs = allLogs[charKey] || [];
        const idx = logs.findIndex(m => m.msgId === msgId);
        if (idx === -1) return;
        const validTime = fxFindLastValidTime(charKey, idx);
        if (validTime) {
            fxApplyTimeOptimisticDOM(charKey, msgId, validTime);
            notify('success', '时间已修复为：' + validTime);
            fxPersistTimeChangeAsync(charKey, msgId, validTime);
        } else {
            notify('warning', '未找到可参考的正确时间，请点击该消息的时间进行手动修改。');
        }
    }

    // 手动编辑时间弹窗
    async function fxEditTime(charKey, msgId) {
        const allLogs = getFeixunLogs();
        const logs = allLogs[charKey] || [];
        const msg = logs.find(m => m.msgId === msgId);
        if (!msg) return;
        const oldTime = msg.gameTime || '';
        const modalId = 'fx-edit-time-modal';
        if (p$('#' + modalId).length) p$('#' + modalId).remove();
        p$('body').append(`
            <div class="fx-modal fx-set-scope" id="${modalId}" style="display:flex;" data-theme="${p$('#fx-main-panel').attr('data-theme') || 'light'}">
                <div class="fx-modal-content fx-set-shell">
                    <div class="fx-set-head">
                        <span class="rule"></span>
                        <div class="ttl"><h3>编辑消息时间</h3></div>
                        <span class="rule"></span>
                    </div>
                    <div class="fx-modal-body fx-set-body">
                        <div class="fx-set-sec">
                            <div class="fx-set-sec-head"><span class="dot"></span><span class="t">时间原文</span><span class="ln"></span></div>
                            <div class="fx-set-card" style="padding: 12px 14px;">
                                <div class="fx-set-field">
                                    <span class="f-lbl">该条消息显示的游戏内时间</span>
                                    <input type="text" id="fx-et-input" class="fx-set-input" value="${oldTime.replace(/"/g, '&quot;')}">
                                </div>
                            </div>
                        </div>
                        <div class="fx-set-sec">
                            <div class="fx-set-sec-head"><span class="dot"></span><span class="t">格式说明</span><span class="ln"></span></div>
                            <div class="fx-set-cap">标准格式：第N年 M月D日 周X HH:MM<br>示例：第1年 2月3日 周一 04:05</div>
                        </div>
                    </div>
                    <div class="fx-modal-footer fx-set-foot" style="justify-content:flex-end; gap:8px;">
                        <button type="button" class="fx-set-btn fx-et-cancel">取消</button>
                        <button type="button" class="fx-set-done fx-et-confirm">确认</button>
                    </div>
                </div>
            </div>
        `);
        p$('#' + modalId + ' .fx-et-close, #' + modalId + ' .fx-et-cancel').off('click').on('click', () => p$('#' + modalId).remove());
        p$('#' + modalId + ' .fx-et-confirm').off('click').on('click', () => {
            const newTime = p$('#fx-et-input').val().trim();
            if (!newTime) { notify('warning', '时间不能为空'); return; }
            p$('#' + modalId).remove();
            fxApplyTimeOptimisticDOM(charKey, msgId, newTime);
            notify('success', '时间已更新为：' + newTime);
            fxPersistTimeChangeAsync(charKey, msgId, newTime);
        });
    }
    pWindow.fxFixTime = fxFixTime;
    pWindow.fxEditTime = fxEditTime;

    // 刷新顶部手机状态栏左侧「当前时间」显示（含格式自检警告）
    function updateCurrentTimeBarUI() {
        const $bar = p$('#fx-header-time');
        if (!$bar.length) return;
        const curTime = getCurrentGameTime();
        const isValid = fxValidateTime(curTime);
        p$('#fx-current-time-text').text(curTime || '未知时间');
        p$('#fx-current-time-warn').toggle(!isValid);
        $bar.toggleClass('fx-time-bar-invalid', !isValid);
    }

    // 初始化顶部手机状态栏电量（支持 navigator.getBattery 时读取真实电量与充电状态，否则默认满电）
    function fxInitBatteryStatus() {
        const applyBattery = (levelRatio, charging) => {
            const clamped = Math.max(0, Math.min(1, Number.isFinite(levelRatio) ? levelRatio : 1));
            const pct = Math.round(clamped * 100);
            const fillW = Math.max(1.6, +(clamped * 15.5).toFixed(2));
            const $fill = p$('#fx-battery-fill');
            const $bolt = p$('#fx-battery-bolt');
            const $wrap = p$('#fx-status-battery');
            if ($fill.length) {
                $fill.attr('width', fillW);
                $fill.attr('fill', charging ? '#34c759' : (pct <= 20 ? '#e53e3e' : 'currentColor'));
            }
            if ($bolt.length) $bolt.toggle(!!charging);
            if ($wrap.length) $wrap.attr('title', `终端电量 ${pct}%${charging ? '（充电中）' : ''}`);
        };
        applyBattery(1, false);
        try {
            const nav = pWindow.navigator || navigator;
            if (nav && typeof nav.getBattery === 'function') {
                nav.getBattery().then((bat) => {
                    if (!bat) return;
                    const sync = () => applyBattery(bat.level, bat.charging);
                    sync();
                    if (typeof bat.addEventListener === 'function') {
                        bat.addEventListener('levelchange', sync);
                        bat.addEventListener('chargingchange', sync);
                    }
                }).catch(() => {});
            }
        } catch (e) {}
    }

    // 编辑全局 MVU「当前时间」变量弹窗
    async function fxEditGlobalCurrentTime() {
        const oldTime = getCurrentGameTime();
        const modalId = 'fx-edit-global-time-modal';
        if (p$('#' + modalId).length) p$('#' + modalId).remove();
        p$('body').append(`
            <div class="fx-modal fx-set-scope" id="${modalId}" style="display:flex;" data-theme="${p$('#fx-main-panel').attr('data-theme') || 'light'}">
                <div class="fx-modal-content fx-set-shell">
                    <div class="fx-set-head">
                        <span class="rule"></span>
                        <div class="ttl"><h3>修改当前游戏时间</h3></div>
                        <span class="rule"></span>
                    </div>
                    <div class="fx-modal-body fx-set-body">
                        <div class="fx-set-sec">
                            <div class="fx-set-sec-head"><span class="dot"></span><span class="t">当前时间变量</span><span class="ln"></span></div>
                            <div class="fx-set-card" style="padding: 12px 14px;">
                                <div class="fx-set-field">
                                    <span class="f-lbl">直接更新 MVU 变量的「当前时间」</span>
                                    <input type="text" id="fx-gt-input" class="fx-set-input" value="${String(oldTime || '').replace(/"/g, '&quot;')}">
                                </div>
                            </div>
                        </div>
                        <div class="fx-set-sec">
                            <div class="fx-set-sec-head"><span class="dot"></span><span class="t">格式说明</span><span class="ln"></span></div>
                            <div class="fx-set-cap">标准格式：第N年 M月D日 周X HH:MM<br>示例：第1年 4月6日 周日 18:50</div>
                        </div>
                    </div>
                    <div class="fx-modal-footer fx-set-foot" style="justify-content:flex-end; gap:8px;">
                        <button type="button" class="fx-set-btn fx-gt-cancel">取消</button>
                        <button type="button" class="fx-set-done fx-gt-confirm">确认</button>
                    </div>
                </div>
            </div>
        `);
        p$('#' + modalId + ' .fx-gt-cancel').off('click').on('click', () => p$('#' + modalId).remove());
        p$('#' + modalId + ' .fx-gt-confirm').off('click').on('click', async () => {
            const newTime = p$('#fx-gt-input').val().trim();
            if (!newTime) { notify('warning', '时间不能为空'); return; }
            try {
                const mvuData = getVariables({ type: 'message', message_id: -1 });
                if (mvuData?.stat_data) {
                    mvuData.stat_data['当前时间'] = newTime;
                    await insertOrAssignVariables(mvuData, { type: 'message', message_id: -1 });
                }
            } catch (e) {}
            p$('#' + modalId).remove();
            updateCurrentTimeBarUI();
            if (currentChatChar) renderChatMessages(currentChatChar, false);
            notify('success', '当前时间已更新为：' + newTime);
        });
    }

    // 统一解析 AI 输出的 <time> 标签：
    // 仅当 AI 原始输出的时间本身格式正确时，才同步写入 MVU「当前时间」；
    // 若原始时间异常，绝不覆盖 MVU「当前时间」（开启自动修正时仅修正本条消息显示时间）。
    async function fxResolveAiExtractedTime(aiResponse, charKey) {
        const allTimeMatches = [...String(aiResponse || '').matchAll(/<time>((?:(?!<time>)[\s\S])*)<\/time>/gi)];
        if (allTimeMatches.length === 0) return getCurrentGameTime();
        const lastTimeMatch = allTimeMatches[allTimeMatches.length - 1];
        const rawExtracted = lastTimeMatch[1].trim();
        const rawValid = fxValidateTime(rawExtracted);
        if (rawValid && rawExtracted.length <= 50) {
            try {
                const mvuData = getVariables({ type: 'message', message_id: -1 });
                if (mvuData?.stat_data) {
                    mvuData.stat_data['当前时间'] = rawExtracted;
                    await insertOrAssignVariables(mvuData, { type: 'message', message_id: -1 });
                }
            } catch (e) {}
            updateCurrentTimeBarUI();
            return rawExtracted;
        }
        // 原始时间格式异常：不触碰 MVU「当前时间」
        if (getFxGlobalConfig().auto_fix_time) {
            const vt = fxFindLastValidTime(charKey);
            if (vt) return vt;
            const cur = getCurrentGameTime();
            if (fxValidateTime(cur)) return cur;
        }
        return rawExtracted || getCurrentGameTime();
    }

    // ===== 微信风格消息引用子系统（双向支持 + 保留完整原文 + 群聊自动 @）=====
    let fxPendingReply = null;
    function fxEscapeHtml(s) {
        return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }
    function fxFormatQuoteForPrompt(replyTo) {
        if (!replyTo || !replyTo.content) return '';
        const who = getDisplayName(replyTo.senderName || '未知');
        const idTag = replyTo.msgId ? `${replyTo.msgId} ` : '';
        return ` (回复 ${idTag}${who}「${fxWashEmojiTags(replyTo.content)}」)`;
    }
    function fxClearPendingReply() {
        fxPendingReply = null;
        p$('#fx-reply-bar').hide();
        p$('#fx-reply-bar-text').text('');
    }
    function fxSetPendingReply(charKey, msgId) {
        const logs = getFeixunLogs()[charKey] || [];
        const msg = logs.find(m => m.msgId === msgId);
        if (!msg || msg.type === 'poke') return;
        const rawText = fxWashEmojiTags(msg.content).trim();
        const senderDisplay = msg.isUser ? getPlayerName() : getDisplayName(msg.senderName);
        fxPendingReply = {
            charKey: charKey,
            msgId: msg.msgId,
            senderName: msg.isUser ? getPlayerName() : msg.senderName,
            content: rawText
        };
        p$('#fx-reply-bar-text').text(`${senderDisplay}：${rawText}`);
        p$('#fx-reply-bar').css('display', 'flex');

        // 群聊引用他人消息时，自动在输入框艾特该消息发送人
        const $input = p$('#fx-input');
        if (charKey && charKey.startsWith('group_') && !msg.isUser && $input.length) {
            const mentionToken = `@${senderDisplay}`;
            const curVal = $input.val() || '';
            if (!curVal.includes(mentionToken)) {
                const nextVal = curVal ? `${mentionToken} ${curVal}` : `${mentionToken} `;
                $input.val(nextVal);
                updateSendButtonIcon();
            }
        }
        try { $input.focus(); } catch (e) {}
    }
    pWindow.fxSetPendingReply = fxSetPendingReply;

    // 解析 AI 行首可选的 [引用:#编号] 标记，仅允许引用当前 AI 可见的历史消息；无效则静默剥离
    function fxParseAiQuotePrefix(rawText, visibleLogs) {
        const text = String(rawText || '').trim();
        const m = text.match(/^\[引用[：:]\s*#?([^\]]+)\]\s*/);
        if (!m) return { content: text, replyTo: null };
        const idClean = m[1].trim().replace(/^#/, '');
        const stripped = text.slice(m[0].length).trim() || text;
        const target = (visibleLogs || []).find(item => {
            if (!item || item.type === 'poke') return false;
            const itemId = String(item.msgId || '').trim().replace(/^#/, '');
            return itemId && itemId === idClean;
        });
        if (!target) return { content: stripped, replyTo: null };
        return {
            content: stripped,
            replyTo: {
                msgId: target.msgId,
                senderName: target.isUser ? getPlayerName() : target.senderName,
                content: fxWashEmojiTags(target.content).trim()
            }
        };
    }

    // 点击气泡下方引用条：定位并短暂高亮原消息
    function fxJumpToQuotedMessage(charKey, targetMsgId) {
        if (!charKey || !targetMsgId) return;
        const logs = getFeixunLogs()[charKey] || [];
        const idx = logs.findIndex(m => m.msgId === targetMsgId);
        if (idx === -1) {
            notify('info', '被引用的原消息已被删除');
            return;
        }
        const needCount = logs.length - idx;
        if (!fxLoadedCount[charKey] || fxLoadedCount[charKey] < needCount) {
            fxLoadedCount[charKey] = needCount + 5;
            renderChatMessages(charKey, false, 1, false);
        }
        const $target = p$('#fx-chat-area .fx-msg-row').filter(function() {
            return p$(this).attr('data-row-msgid') === targetMsgId;
        }).first();
        if ($target.length) {
            try { $target[0].scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) {}
            $target.removeClass('fx-msg-jump-highlight');
            void $target[0].offsetWidth;
            $target.addClass('fx-msg-jump-highlight');
            setTimeout(() => { $target.removeClass('fx-msg-jump-highlight'); }, 1500);
        }
    }

    function getCurrentPlotWeight() {
        try {
            const mvuData = getVariables({ type: 'message', message_id: -1 });
            if (mvuData?.stat_data?.['剧情权重'] !== undefined) return Number(mvuData.stat_data['剧情权重']);
        } catch (e) {} return 0; 
    }
    function fxResolveAvatar(charKey) {
        if (charKey === '秧秧' && getCurrentPlotWeight() > 3503) {
            const cached = fxImgMemCache.get(FX_YY_NEW_AVATAR);
            if (cached) return cached;
            return FX_YY_NEW_AVATAR;
        }
        if (FEIXUN_DB.characters[charKey]) return FEIXUN_DB.characters[charKey].avatar;
        // 群聊头像存在 fx_groups 中
        if (charKey.startsWith('group_')) {
            const group = getFeixunGroups()[charKey];
            if (group?.avatar) return group.avatar;
        }
        return undefined;
    }
    function fxResolveSignature(charKey) {
        if (charKey === '秧秧' && getCurrentPlotWeight() > 3503) return FX_YY_NEW_SIGNATURE;
        if (FEIXUN_DB.characters[charKey]) return FEIXUN_DB.characters[charKey].signature;
        if (charKey.startsWith('group_')) {
            const group = getFeixunGroups()[charKey];
            if (group?.signature) return group.signature;
        }
        return undefined;
    }
    // 【提前解锁】读取楼层变量 stat_data._已知角色名单（出场过的角色），用于运行时合并解锁判定
    function getKnownCharSet() {
        try {
            const mvuData = getVariables({ type: 'message', message_id: -1 });
            const arr = mvuData?.stat_data?.['_已知角色名单'];
            if (Array.isArray(arr)) return new Set(arr);
        } catch (e) {}
        return new Set();
    }

    function getRoverStatus() {
        try {
            const mvuData = getVariables({ type: 'message', message_id: -1 });
            if (mvuData?.stat_data?.['NPC漂泊者']) return mvuData.stat_data['NPC漂泊者'];
        } catch(e) {} return null;
    }

    function getDisplayName(charKey) {
        if (charKey.startsWith('group_')) {
            const groupInfo = getFeixunGroups()[charKey];
            return groupInfo ? groupInfo.name : '未知群聊';
        }
        return charKey.startsWith('漂泊者') ? '漂泊者' : charKey;
    }
    
    function getUserIdentityInfo() {
        try {
            const mvuData = getVariables({ type: 'message', message_id: -1 });
            if (mvuData?.stat_data?.['主角信息']?.['身份与额外设定']) {
                return mvuData.stat_data['主角信息']['身份与额外设定'];
            }
        } catch(e) {}
        return null;
    }

