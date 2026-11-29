    // 2. 状态管理 (Chat Variables)
    // ========================================================================
    pWindow.__fxPendingLogs = pWindow.__fxPendingLogs || {};
    function getFeixunLogs() {
        const stored = getVariables({ type: 'chat' })?.feixun_logs || {};
        const pendingMap = pWindow.__fxPendingLogs;
        if (!pendingMap) return stored;
        const pendingKeys = Object.keys(pendingMap).filter(k => Array.isArray(pendingMap[k]) && pendingMap[k].length > 0);
        if (pendingKeys.length === 0) return stored;
        const merged = Object.assign({}, stored);
        for (const k of pendingKeys) {
            const base = Array.isArray(stored[k]) ? stored[k] : [];
            const seen = new Set(base.map(m => m && m.globalMsgId).filter(Boolean));
            const extras = pendingMap[k].filter(m => m && (!m.globalMsgId || !seen.has(m.globalMsgId)));
            merged[k] = extras.length > 0 ? base.concat(extras) : base;
        }
        return merged;
    }
    async function saveFeixunLogs(logsDict) { await insertOrAssignVariables({ feixun_logs: logsDict }, { type: 'chat' }); }

    // 【发送零延迟·乐观缓冲】同步写入内存待落盘队列并立刻返回，后台经 withStoreLock 串行持久化
    function fxAppendLogsOptimistic(charKey, entries) {
        if (!Array.isArray(entries) || entries.length === 0) return;
        pWindow.__fxPendingLogs = pWindow.__fxPendingLogs || {};
        if (!Array.isArray(pWindow.__fxPendingLogs[charKey])) pWindow.__fxPendingLogs[charKey] = [];
        pWindow.__fxPendingLogs[charKey].push(...entries);
        const batchGids = new Set(entries.map(e => e.globalMsgId).filter(Boolean));
        withStoreLock(async () => {
            const pendingArr = pWindow.__fxPendingLogs?.[charKey] || [];
            // 只持久化仍留在待落盘队列中的条目（若落盘前已被撤回/删除则跳过）
            const toPersist = entries.filter(e => pendingArr.some(p => p.globalMsgId === e.globalMsgId));
            if (toPersist.length === 0) return;
            const stored = getVariables({ type: 'chat' })?.feixun_logs || {};
            const nextLogs = Object.assign({}, stored);
            const curArr = Array.isArray(nextLogs[charKey]) ? nextLogs[charKey].slice() : [];
            const seen = new Set(curArr.map(m => m && m.globalMsgId).filter(Boolean));
            let changed = false;
            for (const item of toPersist) {
                if (!item.globalMsgId || !seen.has(item.globalMsgId)) {
                    curArr.push(item);
                    if (item.globalMsgId) seen.add(item.globalMsgId);
                    changed = true;
                }
            }
            if (changed) {
                nextLogs[charKey] = curArr;
                await saveFeixunLogs(nextLogs);
            }
            if (Array.isArray(pWindow.__fxPendingLogs?.[charKey])) {
                pWindow.__fxPendingLogs[charKey] = pWindow.__fxPendingLogs[charKey].filter(m => !batchGids.has(m.globalMsgId));
            }
        }).catch(err => console.error('[飞讯] 乐观消息后台落盘失败:', err));
    }

    function fxPurgePendingLogs(charKey, removedMsgIdSet) {
        if (!pWindow.__fxPendingLogs || !Array.isArray(pWindow.__fxPendingLogs[charKey])) return;
        pWindow.__fxPendingLogs[charKey] = pWindow.__fxPendingLogs[charKey].filter(m => !removedMsgIdSet.has(m.msgId));
    }

    function getFeixunGroups() { return getVariables({ type: 'chat' })?.fx_groups || {}; }
    async function saveFeixunGroups(groupsDict) { await insertOrAssignVariables({ fx_groups: groupsDict }, { type: 'chat' }); }

    // 【归档偏移修复】飞讯数据互斥锁：feixun_logs / fx_summaries 的全部「读→改→写」循环都经该锁串行化，
    // 消除并发互相覆盖（丢更新）产生的脏 isSummarized 标记与消息丢失。锁挂 pWindow，跨 iframe 重启存活；
    // 前任持锁 10 秒未释放则强行放行，防止持锁方被 iframe 重启杀掉后死锁。
    async function withStoreLock(fn) {
        const prev = pWindow.__fxStoreLock || Promise.resolve();
        let release; const cur = new Promise(r => release = r);
        pWindow.__fxStoreLock = cur;
        await Promise.race([prev.catch(() => {}), new Promise(r => setTimeout(r, 10000))]);
        try { return await fn(); } finally { release(); }
    }

    // 校验群成员：剔除已不存在的角色（自定义角色被删除后，其它聊天的群仍可能引用其名）。
    // 判据：成员名既不在 FEIXUN_DB.characters（内置+自定义回灌后都在这），也不是玩家自己，视为无效。
    function sanitizeMembers(members) {
        if (!Array.isArray(members)) return members;
        const player = getPlayerName();
        return members.filter(m => m === player || FEIXUN_DB.characters[m]);
    }
    // 清理单个群的无效成员，若有变化则持久化；返回清理后的 group
    async function sanitizeGroup(groupId) {
        const all = getFeixunGroups();
        const g = all[groupId];
        if (!g || !Array.isArray(g.members)) return g;
        const before = g.members.length;
        g.members = sanitizeMembers(g.members);
        if (g.members.length !== before) {
            all[groupId] = g;
            await saveFeixunGroups(all);
            console.log(`[飞讯] 群【${g.name || groupId}】已清理无效成员 ${before - g.members.length} 个`);
        }
        return g;
    }

    function getUnreadCounts() { return getVariables({ type: 'chat' })?.fx_unread || {}; }
    async function saveUnreadCounts(dict) { await insertOrAssignVariables({ fx_unread: dict }, { type: 'chat' }); }

    // 【新增】全局总结配置系统
    // 【新增】全局总结配置系统

    // 密钥简单混淆：base64 编码存储，非明文
    function fxEncodeKey(key) { try { return btoa(unescape(encodeURIComponent(key || ''))); } catch(e) { return ''; } }
    function fxDecodeKey(encoded) { try { return decodeURIComponent(escape(atob(encoded || ''))); } catch(e) { return ''; } }

    function getFxGlobalConfig() {
        try {
            const config = getVariables({ type: 'global' })?.fx_global_config;
            if (config) {
                // 兼容老存档，若没有该字段则赋予默认值
                if (typeof config.hide_injected_text === 'undefined') config.hide_injected_text = false;
                if (typeof config.private_msg_count_max === 'undefined') config.private_msg_count_max = 2;
                if (typeof config.group_msg_count_max === 'undefined') config.group_msg_count_max = 2;
                if (typeof config.msg_count_min === 'undefined') config.msg_count_min = 1;
                // 兼容：连发上下限越界保护（老存档可能 min>max）
                if (config.msg_count_min > config.private_msg_count_max) config.msg_count_min = config.private_msg_count_max;
                if (config.msg_count_min > config.group_msg_count_max) config.msg_count_min = config.group_msg_count_max;
                if (typeof config.group_responder_max === 'undefined') config.group_responder_max = 2;
                if (typeof config.inject_mode === 'undefined') config.inject_mode = 'chat'; // 【新增】默认为正文注入
                if (typeof config.fx_custom_api === 'undefined') config.fx_custom_api = { enabled: false, apiurl: '', key_enc: '', model: '', source: 'openai', temperature: 1, thinking_mode: 'gemini', thinking_mode_auto: true, should_stream: false };
                if (typeof config.fx_custom_api_presets === 'undefined') config.fx_custom_api_presets = {};
                if (config.fx_custom_api && typeof config.fx_custom_api.thinking_mode === 'undefined') config.fx_custom_api.thinking_mode = 'gemini';
                if (config.fx_custom_api && typeof config.fx_custom_api.thinking_mode_auto === 'undefined') config.fx_custom_api.thinking_mode_auto = true;
                if (config.fx_custom_api && typeof config.fx_custom_api.should_stream === 'undefined') config.fx_custom_api.should_stream = false;
                if (config.fx_custom_api) { delete config.fx_custom_api.deepseek_boost; delete config.fx_custom_api.gemini_flash_stall; }
                if (typeof config.proactive_notify !== 'boolean') config.proactive_notify = true;
                if (typeof config.think_enhance !== 'boolean') config.think_enhance = true;
                if (typeof config.auto_fix_time !== 'boolean') config.auto_fix_time = false;
                if (typeof config.proactive !== 'object' || config.proactive === null) config.proactive = {};
                if (typeof config.inject_depth !== 'number') config.inject_depth = 4;
                if (typeof config.panel_opacity !== 'number' || isNaN(config.panel_opacity)) config.panel_opacity = 100;
                config.panel_opacity = Math.max(50, Math.min(100, Math.round(config.panel_opacity)));
                if (typeof config.ui_font_size !== 'number' || isNaN(config.ui_font_size)) config.ui_font_size = 13;
                config.ui_font_size = Math.max(11, Math.min(20, Math.round(config.ui_font_size)));
                return config;
            }
        } catch(e) {}
        return { 
            retain_raw_count: 10, exclude_summary_count: 0, summary_chunk_size: 10, 
            anti_mechanical: true, hide_injected_text: false, inject_mode: 'chat', // 【新增】
            private_msg_count_max: 2, group_msg_count_max: 2, group_responder_max: 2 , msg_count_min: 1 ,
            fx_custom_api: { enabled: false, apiurl: '', key_enc: '', model: '', source: 'openai', temperature: 1, thinking_mode: 'gemini', thinking_mode_auto: true, should_stream: false } 
            , fx_custom_api_presets: {} 
            , proactive_notify: true, auto_fix_time: false, think_enhance: true
            , panel_opacity: 100, ui_font_size: 13
        };
    }
    async function saveFxGlobalConfig(config) { 
        await insertOrAssignVariables({ fx_global_config: config }, { type: 'global' }); 
    }

    // 计算单次连发消息条数：在 [下限, 上限] 之间随机，保证 下限<=上限，且下限>=1。
    // isGroup: true 用群聊上限，false 用私聊上限（两者通常被 UI 同步成同值，但保留分开以兼容老存档）。
    function calcMsgCount(config, isGroup) {
        let max = isGroup ? config.group_msg_count_max : config.private_msg_count_max;
        let min = config.msg_count_min;
        if (typeof max !== 'number' || isNaN(max) || max < 1) max = 2;
        if (typeof min !== 'number' || isNaN(min) || min < 1) min = 1;
        if (min > max) min = max; // 越界保护：下限不可能大于上限
        return Math.floor(Math.random() * (max - min + 1)) + min;
    }

    // 第1条口吻句 + 数量总控行：数量要求放在【回复要求】块末尾，先讲格式规则再落数量，避免被复数规则稀释
    function buildMsgCountLine(name, count) {
        return '1. 以' + name + '的口吻，根据剧情连贯性回复。';
    }
    function buildMsgCountLimit(count, seq) {
        return seq + '. 本次任务你一共只能输出 ' + count + ' 条消息：你的整个回复中，<sms></sms> 标签必须恰好出现 ' + count + ' 对（一条消息严格对应一对标签）。';
    }

    // 【新增】聊天记忆总结数据库
    function getFxSummaries() { return getVariables({ type: 'chat' })?.fx_summaries || {}; }
    async function saveFxSummaries(summariesDict) { await insertOrAssignVariables({ fx_summaries: summariesDict }, { type: 'chat' }); }

