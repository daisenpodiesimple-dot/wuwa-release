    // 强制获取主窗口(宿主环境)的 jQuery 和 Window 对象
    const p$ = window.parent.$ || window.$;
    const pWindow = window.parent || window;

    // 安全的通知包装器（仅加入同类消息防抖）
    let fxLastMsg = "";
    let fxNotifyTimer = 0;
    function notify(type, msg, opts) {
        const now = Date.now();
        // 防抖拦截：完全相同的提示在 1 秒内只允许弹出一次
        if (msg === fxLastMsg && now - fxNotifyTimer < 1000) return;
        fxLastMsg = msg;
        fxNotifyTimer = now;

        if (typeof toastr !== 'undefined') {
            toastr[type](msg, "飞讯系统", opts);
        } else {
            console.log(`[飞讯系统 - ${type}] ${msg}`);
        }
    }

    // 生成全局唯一 ID 
    function generateUUID() {
        return 'fx_' + Date.now().toString(36) + '_' + Math.random().toString(36).substr(2, 9);
    }

// 获取当前玩家的名称
    function getPlayerName() {
        return (typeof SillyTavern !== 'undefined' && SillyTavern.getContext().name1) ? SillyTavern.getContext().name1 : '{{user}}';
    }
	
	// ==========================================================
    // 【新增函数】：获取下一个安全的 MsgId (防删除乱序)
    // 插入位置：紧跟在 getPlayerName() 函数之后
    // ==========================================================
    function getNextMsgId(logsArray) {
        if (!logsArray || logsArray.length === 0) return 'No.001';
        const lastMsg = logsArray[logsArray.length - 1];
        // 提取最后一条消息的编号，并加 1
        const match = lastMsg.msgId.match(/No\.(\d+)/);
        if (match && match[1]) {
            const nextNum = parseInt(match[1], 10) + 1;
            return `No.${String(nextNum).padStart(3, '0')}`;
        }
        // 兜底方案
        return `No.${String(logsArray.length + 1).padStart(3, '0')}`;
    }

    // 【新增】零依赖纯本地 SVG 默认头像生成器 (防裂图)
    function getDefaultAvatarBase64() {
        const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="100" height="100" viewBox="0 0 100 100"><rect width="100" height="100" fill="#e2e8f0"/><circle cx="50" cy="40" r="18" fill="#a0aec0"/><path d="M20 90 Q50 60 80 90" stroke="#a0aec0" stroke-width="12" fill="none" stroke-linecap="round"/></svg>`;
        return `data:image/svg+xml;base64,${btoa(svg)}`;
    }

    // ========================================================================
    // 0. 全局变量心跳暴露 & 任务队列系统状态
    // ========================================================================
    // 初始化全局队列与状态 (跨域保持)
    pWindow.fxGenerationQueue = pWindow.fxGenerationQueue || [];
    pWindow.fxIsQueueRunning = pWindow.fxIsQueueRunning || false;
    pWindow.fxCurrentTaskDesc = pWindow.fxCurrentTaskDesc || "";
    pWindow.fxActiveTaskId = pWindow.fxActiveTaskId || null; // 【新增】当前全局任务唯一锁
    pWindow.fxMaskedCharKey = pWindow.fxMaskedCharKey || null; // 【新增】生成期临时数据遮罩锁

    pWindow._fxProactiveVer = (pWindow._fxProactiveVer || 0) + 1; // 【新增】主动消息监听版本号，每次 IIFE 启动递增
    const MY_VER = pWindow._fxProactiveVer;

    const FeixunShared = {

        isReady: true,
        queueLength: 0
    };

    (function exposeGlobal() {
        const targets = [
            typeof globalThis !== 'undefined' ? globalThis : null,
            typeof window !== 'undefined' ? window : null,
            typeof top !== 'undefined' ? top : null,
            typeof parent !== 'undefined' ? parent : null,
        ];
        targets.forEach(target => {
            if (target) { try { target.FeixunShared = FeixunShared; } catch (e) {} }
        });
    })();

// 【完全按你要求新增：脏数据自动清洗引擎】
    async function cleanDirtyFeixunData(fromSync = false) {
        try {
            // AI 生成遮罩期间，或心跳撞上正在同步时，绝不清洗楼层，防止误杀本尊楼层
            if (pWindow.fxMaskedCharKey) return;
            if (!fromSync && pWindow.fxIsSyncing) return;

            const msgs = getChatMessages(-1);
            if (!msgs || msgs.length === 0) return;
            let lastMsg = msgs[0];
            if (!lastMsg || lastMsg.message_id === 0) return;
            
            // 查看最新楼层是否是 is_feixun_record
            if (lastMsg.data && lastMsg.data.is_feixun_record) {
                // 彻底不碰历史 system 楼层
                if (lastMsg.role === 'system') return;

                if (lastMsg.role === 'user') {
                    const ownerId = lastMsg.data.fx_owner_floor_id;
                    if (typeof ownerId === 'number') {
                        // 本尊楼层：ID 匹配，无论正文是否被遮罩清空或被外部前缀改写，都绝不误杀
                        if (ownerId === lastMsg.message_id) return;
                        // 前序楼层被用户手动删除导致 ID 前移：同步更新 ownerId 后放行
                        if (lastMsg.message_id < ownerId) {
                            lastMsg.data.fx_owner_floor_id = lastMsg.message_id;
                            await setChatMessages([{ message_id: lastMsg.message_id, data: lastMsg.data }], { refresh: 'none' });
                            return;
                        }
                        // lastMsg.message_id > ownerId：明确是新发楼层继承了旧楼层的 data，走下方清洗
                    } else {
                        // 兼容无 fx_owner_floor_id 的存量 user 飞讯楼层：命中则补签 ownerId 后放行
                        const txt = String(lastMsg.message || '').trim();
                        if (txt === '' || txt.includes('<feixun_log') || txt.includes('飞讯通讯记录')) {
                            lastMsg.data.fx_owner_floor_id = lastMsg.message_id;
                            await setChatMessages([{ message_id: lastMsg.message_id, data: lastMsg.data }], { refresh: 'none' });
                            return;
                        }
                    }
                }

                // 非法继承的普通楼层，抹除所有飞讯记录标记
                lastMsg.data.is_feixun_record = false;
                delete lastMsg.data.is_consolidated;
                delete lastMsg.data.fx_owner_floor_id;
                delete lastMsg.data.fx_records_map;
                delete lastMsg.data.fx_char;
                delete lastMsg.data.fx_records;
                await setChatMessages([{ message_id: lastMsg.message_id, data: lastMsg.data }], { refresh: 'none' });
            }
        } catch (e) {}
    }

let currentChatChar = null;
    let fxPageSize = 20; // 每次加载的消息条数
    let fxLoadedCount = {}; // 每个聊天已加载的条数 { charKey: number } 
    let heartbeatInterval = setInterval(() => {
        if (typeof checkAndCleanDirtyWorldbook === 'function') checkAndCleanDirtyWorldbook();
        // 【回归老版架构】心跳不再盲同步世界书：每秒一次的同步会在用户重导入世界书的删书/建书窗口期
        // 撞上绑定名指向不存在之书的瞬间，凭空物化出只含聊天记录的幽灵书。同步只由消息事件、
        // 切聊检测与用户设置变更触发，且写入前有 fxResolveTargetWb 存在性核验兜底。


        FeixunShared.queueLength = pWindow.fxGenerationQueue.length;

        if (typeof cleanDirtyFeixunData === 'function') cleanDirtyFeixunData();
    }, 1000);

