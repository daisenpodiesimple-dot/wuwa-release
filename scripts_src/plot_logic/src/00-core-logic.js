/**
 * @name WuWa 剧情控制台 & 逻辑核心 (v3.5.0 - UI 紧凑化+大小切换版)
 * @description 适配了“即将进行的下一个事件节点”变量。
 * @description ★ 修改：数据源已解耦，现在强制读取全局 WuWaShared 数据，不再硬编码剧情文本。
 * @description ★ 新增：下拉框版本选择、后日谈快捷跳转、生命周期自动清理、后日谈推进警告。
 * @description ★ v3.5.0：UI 重设计(小模式174px/毛玻璃透明底/剧情区块+图标按钮+网格信息卡，参照StoryUI_Draft)；大小切换按钮(📐/📏,1.5x，参照WorldInfoController逐值缩放避免拖拽坐标错乱)；额外信息栏(楼层/后日谈/过渡/剧情权重)默认折叠；按钮文字改为"推进至下一章节"/"强制切换后日谈"。
 * @version 3.5.0
 */

// ==========================================
// 0. 数据源获取 (带异步重试机制)
// ==========================================

// 将其改为可变变量，等待异步加载
let STORY_MAP = [];

// 强力异步获取全局共享数据的函数 (最多尝试 3 次)
async function ensureGlobalStoryMap() {
    if (STORY_MAP.length > 0) return true;

    const targets = [
        typeof globalThis !== 'undefined' ? globalThis : null,
        typeof window !== 'undefined' ? window : null,
        typeof top !== 'undefined' ? top : null,
        typeof parent !== 'undefined' ? parent : null,
    ];

    for (let i = 0; i < 3; i++) {
        for (const target of targets) {
            if (target && target.WuWaShared && Array.isArray(target.WuWaShared.STORY_MAP)) {
                console.log(`[StoryCtrl] 成功从全局对象读取到剧情数据库 (第 ${i + 1} 次尝试)。`);
                STORY_MAP = target.WuWaShared.STORY_MAP;
                return true;
            }
        }
        
        console.warn(`[StoryCtrl] 暂未读取到剧情数据库，等待 1 秒后重试... (${i + 1}/3)`);
        await new Promise(resolve => setTimeout(resolve, 1000));
    }

    console.error("【严重错误】连续 3 次无法找到全局剧情数据库 (WuWaShared)！");
    if (typeof toastr !== 'undefined') toastr.error("剧情控制台启动失败：Database Missing！");
    return false;
}

// 辅助函数：生成显示用的标题字符串
function getStoryDisplayString(majorVerIdx, partIdx, isPostScript) {
    // 安全检查：如果数据库为空，直接返回错误
    if (!STORY_MAP || STORY_MAP.length === 0) return "Database Missing";

    majorVerIdx = parseInt(majorVerIdx, 10);
    if (!Number.isFinite(majorVerIdx) || majorVerIdx < 0) majorVerIdx = 0;
    if (majorVerIdx >= STORY_MAP.length) majorVerIdx = STORY_MAP.length - 1;
    const currentVerObj = STORY_MAP[majorVerIdx];
    if (!currentVerObj) return "Data Error";

    partIdx = parseInt(partIdx, 10);
    if (!Number.isFinite(partIdx) || partIdx < 0) partIdx = 0;
    if (partIdx >= currentVerObj.parts.length) partIdx = currentVerObj.parts.length - 1;
    const rawTitle = currentVerObj.parts[partIdx];
    const verStr = currentVerObj.version;
    const partVal = partIdx + 1;

    if (isPostScript) {
        const cleanTitle = rawTitle.replace(/\s*[（\(](上|中|下)[）\)]/g, '');
        return `v${verStr} 后日谈: ${cleanTitle} (已完结)`;
    } else {
    return `v${verStr} Part ${partVal}: ${rawTitle}`;
    }
}

// ==========================================
// 0.5 好感度 → 态度映射函数
// ==========================================
function getAttitudeByFavorability(favorability) {
    if (favorability < 10) return '对主角心怀戒备与排斥，将其视为不受欢迎的存在，本能地抵触与之有所牵扯';
    if (favorability < 20) return '对主角尚不熟悉，内心未建立明确印象，彼此间谈不上喜恶';
    if (favorability < 30) return '对主角既无特别好感也无明显恶感，视为普通的相识之人';
    if (favorability < 40) return '与主角有过一些往来，算得上脸熟，但还称不上了解，相处仍带客套';
    if (favorability < 50) return '与主角已不再陌生，内心将其视作认识的人，相处时较为自在';
    if (favorability < 60) return '对主角抱有正面的情感倾向，内心愿意与之建立更深的联系';
    if (favorability < 70) return '会不自觉地留意主角的动向，对方的言行容易牵动自己的情绪';
    if (favorability < 80) return '对主角的在意已越过寻常朋友的界限，内心生出难以言说的悸动';
    if (favorability < 90) return '对主角有明显的喜爱与信赖，愿意让其走进自己的世界';
    if (favorability < 100) return '对主角怀有真切的爱慕，离开时会牵挂，相见时会安心';
    return '对主角的爱意深沉而坚定，视其为珍视至极、再难割舍的存在';
}
// ==========================================
// 1. 核心逻辑处理函数 (保持原样)
// ==========================================
function calculateStoryLogic(stat_data) {

    if (!stat_data) return stat_data;
    const data = _.cloneDeep(stat_data);

    // ★ 自动清理已删除的变量字段（角色称号、特写、偏爱玩法）
    if (data.女性角色) {
        Object.keys(data.女性角色).forEach(key => {
            const char = data.女性角色[key];
            if (!char || typeof char !== 'object') return;
            if (char.额外信息 && char.额外信息.角色称号 !== undefined) delete char.额外信息.角色称号;
            if (char.特写 !== undefined) delete char.特写;
            if (char.私密资料 && char.私密资料.偏爱玩法 !== undefined) delete char.私密资料.偏爱玩法;
        });
    }

    let { majorVerIdx, partIdx, isPostScript, _anchorVer } = data._storyState || { majorVerIdx: 0, partIdx: 0, isPostScript: false };
    majorVerIdx = parseInt(majorVerIdx, 10);
    if (!Number.isFinite(majorVerIdx) || majorVerIdx < 0) majorVerIdx = 0;
    partIdx = parseInt(partIdx, 10);
    if (!Number.isFinite(partIdx) || partIdx < 0) partIdx = 0;

    // --- 过期清理逻辑 ---
    const currentDepth = typeof getLastMessageId === 'function' ? getLastMessageId() : 0;
    const triggerDepth = data._trans_depth !== undefined ? data._trans_depth : -999;
    
    // 只有当当前楼层超过触发楼层+1时，才视为结束
    if (data._trans_prompt && currentDepth > triggerDepth + 1) {
        console.log(`[StoryLogic] 过渡期结束，清理所有临时数据。`);
        data._trans_prompt = null;
        data._trans_depth = null;
        data._backupContext = null; 
    }

    // 锚点校验
    if (_anchorVer) {
        const currentObj = STORY_MAP[majorVerIdx];
        if (!currentObj || currentObj.version !== _anchorVer) {
            const correctIdx = STORY_MAP.findIndex(v => v.version === _anchorVer);
            if (correctIdx !== -1) {
                majorVerIdx = correctIdx;
            }
        }
    }

    const cmd = data.指令 || {};
    let storyJumped = false;

    // 1. 高潮重置
    if (cmd.重置高潮计数_角色名) {
        const targetName = cmd.重置高潮计数_角色名.trim();
        if (['主角', 'user', 'me'].includes(targetName.toLowerCase())) {
            if (data.主角信息?.性爱状态) data.主角信息.性爱状态.高潮计数 = 0;
        }
        else if (data.女性角色 && data.女性角色[targetName]?.性爱状态) {
            data.女性角色[targetName].性爱状态.高潮计数 = 0;
        }
    }

    // 2. 跳转版本 (支持下拉框的精准索引跳转 & 文本正则跳转保留做兼容)
if (cmd.跳转版本_选项) {
    const targetMajor = cmd.跳转版本_选项.v;
    const targetPart = cmd.跳转版本_选项.p;
    const targetPS = cmd.跳转版本_选项.ps;

    if (STORY_MAP[targetMajor]) {
        majorVerIdx = targetMajor;
        partIdx = targetPart;               // ✅ 始终使用用户选择的 Part
        isPostScript = targetPS;           // ✅ 直接采用用户勾选的后日谈状态
        storyJumped = true;
    }
}
    else if (cmd.跳转版本) {
        const jumpInput = cmd.跳转版本.trim();
        const jumpRegex = /v?(\d+\.\d+)(?:\s+Part\s+(\d+))?/i;
        const match = jumpInput.match(jumpRegex);
        if (match) {
            const targetVer = match[1];
            const targetPartNum = match[2] ? parseInt(match[2]) : 1;
            const targetIdx = STORY_MAP.findIndex(ver => ver.version === targetVer);
            if (targetIdx !== -1) {
                majorVerIdx = targetIdx;
                const maxParts = STORY_MAP[targetIdx].parts.length;
                partIdx = Math.max(0, Math.min(targetPartNum - 1, maxParts - 1));
                
                // UI跳转强制PS=false，除非有明确指令
                if (cmd.修改后日谈模式为 !== null && cmd.修改后日谈模式为 !== undefined) {
                      isPostScript = cmd.修改后日谈模式为 === true;
                } else {
                      isPostScript = false;
                }
                storyJumped = true;
            }
        }
    }
    // 单独的后日谈修改
    else if (cmd.修改后日谈模式为 !== null && cmd.修改后日谈模式为 !== undefined) {
        isPostScript = cmd.修改后日谈模式为 === true;
    }

    // 跳转后必须同步事件状态：仅改章节标题会残留旧版本节点，导致 AI 继续旧剧情。
    if (storyJumped) {
        data.已完成的上一个事件 = data.当前演绎事件 || '无';
        data.已完成的上一个事件节点 = data.当前演绎事件节点 || '无';
        const jumpedDisplayString = getStoryDisplayString(majorVerIdx, partIdx, isPostScript);
        data.当前演绎事件 = `【${jumpedDisplayString}】的初始阶段。立即停止并结束跳转前的事件，从目标章节的主线事件1开始演绎，不得延续旧章节节点。`;
        data.当前演绎事件节点 = `【${jumpedDisplayString}】主线事件1的第一个节点；请依据目标章节资料更新为完整节点信息，旧章节节点已全部失效。`;
        data.即将进行的下一个事件节点 = `请依据【${jumpedDisplayString}】主线事件1的节点顺序填写，禁止沿用跳转前节点。`;
    }

    // 3. 推进剧情（统一后日谈推进逻辑）
    if (cmd.推进剧情 === true) {
        const currentVerData = STORY_MAP[majorVerIdx];
        if (currentVerData) {
            const totalParts = currentVerData.parts.length;
            if (isPostScript) {
                // 后日谈推进：区分是否为本版本最后一个 Part
                if (partIdx >= totalParts - 1) {
                    // 当前版本最后一个 Part 的后日谈 → 跳版本
                    isPostScript = false;
                    majorVerIdx += 1;
                    partIdx = 0;
                    if (majorVerIdx >= STORY_MAP.length) {
                        // 已经是最终版本，无法推进，回退状态并提示
                        majorVerIdx = STORY_MAP.length - 1;
                        isPostScript = true;
                        if (typeof toastr !== 'undefined') toastr.warning("已是最终版本后日谈，无法继续推进。");
                    }
                } else {
                    // 非最后 Part 的后日谈 → 进入下一个 Part，退出后日谈
                    isPostScript = false;
                    partIdx += 1;
                }
            } else if (partIdx >= totalParts - 1) {
                // 非后日谈，当前是最后 Part → 进入后日谈
                isPostScript = true;
            } else {
                // 非后日谈，非最后 Part → 正常推进
                partIdx += 1;
            }
        }

        data.已完成的上一个事件 = data.当前演绎事件 || '无';
        data.已完成的上一个事件节点 = data.当前演绎事件节点 || '无';

        const newDisplayString = getStoryDisplayString(majorVerIdx, partIdx, isPostScript);
        data.当前演绎事件 = `【${newDisplayString}】的初始阶段，处于最新章节的第一部分，请将当前事件和当前节点更新为对应章节的“主线事件1”和其第一个节点，并根据当前所处场景，为全新的剧情进行铺垫和衔接性演绎。`;
        data.当前演绎事件节点 = `等待AI填入对应节点完整信息`;
        // ★ 新增：同步初始化下一节点
        data.即将进行的下一个事件节点 = `等待AI填入对应节点完整信息`;
    }

    // 4. 计算显示
    let displayString = '';
    let weightValue = 0;
    
    displayString = getStoryDisplayString(majorVerIdx, partIdx, isPostScript);
    
    if (majorVerIdx >= STORY_MAP.length) majorVerIdx = STORY_MAP.length - 1;
    const currentVerObj = STORY_MAP[majorVerIdx];
    const currentAnchorVer = currentVerObj ? currentVerObj.version : '1.0';
    if (currentVerObj) {
        const verStr = currentVerObj.version;
        const [major, minor] = verStr.split('.').map(n => parseInt(n) || 0);
        const partVal = partIdx + 1;
        const baseWeight = (major * 1000) + (minor * 100);
        if (isPostScript) {
            weightValue = baseWeight + 1 + partVal;
        } else {
            weightValue = baseWeight + partVal;
        }
    }

    // 5. 角色显隐
    const visibleCharacters = {};
    // ★ 修改：不再继承旧的_已知角色名单，而是每次清空。
    // 这样只要角色从 [女性角色] 里被删除了，名单里也会瞬间清理干净，不会留下幽灵名字。
    const knownCharacterSet = new Set(); 

    if (data.女性角色) {
        Object.keys(data.女性角色).forEach(key => {
            const char = data.女性角色[key];
            if (!char || typeof char !== 'object') return;
            knownCharacterSet.add(key); // 只有当前真正存在的角色，才会被加入已知名单

            // ★ 核心：每次逻辑循环都根据当前好感度实时计算 _对主角的态度
            const favorability = char.好感度 !== undefined ? char.好感度 : 0;
            char._对主角的态度 = getAttitudeByFavorability(favorability);

        if (char.是否在场 === true) {
            // 显示副本：将性爱日志数组转成数字键对象视图（键0,1,2即数组下标），供AI直接抄键进JSONPatch路径
            const displayChar = { ...char, 私密资料: char.私密资料 ? { ...char.私密资料 } : {} };
            if (Array.isArray(displayChar.私密资料.性爱日志)) {
                const logShow = {};
                displayChar.私密资料.性爱日志.forEach((entry, idx) => { logShow[String(idx)] = entry; });
                // 【修复】空日志保持 []：AI 看到 {} 会误学成对象结构，导致新增时写错 JSONPatch 路径
                displayChar.私密资料.性爱日志 = displayChar.私密资料.性爱日志.length ? logShow : [];
            }
            visibleCharacters[key] = displayChar;
        } else {
            // 不在场的角色：隐藏 _对主角的态度，只展示最基本信息
            visibleCharacters[key] = {
                是否在场: false,
                好感度: favorability,
                外貌特征: char.基础信息?.外貌 || '暂无描述',
                _提示: "若需召唤，请将[是否在场]改为true"
            };
        }
        });
    }

    // 5b. 精简模式展示键（与 _现场女性角色显示 平行计算，互不干扰；仅在精简模式条目里被读取）
    const minimalChars = {};
    if (data.女性角色) {
        Object.keys(data.女性角色).forEach(key => {
            const char = data.女性角色[key];
            if (!char || typeof char !== 'object') return;
            if (char.是否在场 === true) {
                // 在场：只保留现场可见字段（声痕位置不保留，属界面隐藏项）
                minimalChars[key] = {
                    是否在场: true,
                    性爱状态: char.性爱状态,
                };
            } else {
                minimalChars[key] = { 是否在场: false };
            }
        });
    }
    let minimalPlayer = null;
    if (data.主角信息) {
        const p = data.主角信息;
        minimalPlayer = {
            是否是漂泊者: p.是否是漂泊者,
            性别: p.性别,
            身份与额外设定: p.身份与额外设定 || '',
            性爱状态: p.性爱状态,
        };
    }


    data._storyState = { majorVerIdx, partIdx, isPostScript, _anchorVer: currentAnchorVer };
    // 重置指令 (加入了对下拉框选项的重置)
    data.指令 = { 推进剧情: null, 跳转版本: null, 跳转版本_选项: null, 修改后日谈模式为: null, 重置高潮计数_角色名: null };
    data.是否为后日谈 = String(isPostScript);
    data.剧情显示 = displayString;
    data.剧情权重 = weightValue;
    data._现场女性角色显示 = visibleCharacters;
    data._精简模式女性角色显示 = minimalChars;
    data._精简模式主角信息显示 = minimalPlayer;
    data._已知角色名单 = Array.from(knownCharacterSet);

    // 伏笔显示：将伏笔数组转成数字键对象视图（键0,1,2即数组下标），供AI直接抄键进JSONPatch路径
    // 形状兜底：AI 有概率把伏笔写回成 {0:...} 对象，这里统一回收成数组，避免 forEach 抛错卡死整条逻辑链
    const foreshadowArr = Array.isArray(data.伏笔)
        ? data.伏笔
        : (data.伏笔 && typeof data.伏笔 === 'object' ? Object.values(data.伏笔) : []);
    if (!Array.isArray(data.伏笔)) data.伏笔 = foreshadowArr;
    const foreshadowShow = {};
    foreshadowArr.forEach((item, idx) => { foreshadowShow[String(idx)] = item; });
    // 【修复】空伏笔保持 []：AI 看到 {} 会误学成对象结构，导致新增时写错 JSONPatch 路径
    data._伏笔显示 = foreshadowArr.length ? foreshadowShow : [];

    return data;
}

// ★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★
// 核心修复：强力穿透暴露
// 我们将函数挂载到所有可能的全局对象上，确保 UI 能够访问
// ★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★
(function exposeLogic() {
    try {
        if (typeof globalThis !== 'undefined') globalThis.calculateStoryLogic = calculateStoryLogic;
        if (typeof window !== 'undefined') window.calculateStoryLogic = calculateStoryLogic;
        if (typeof top !== 'undefined' && top !== window) {
            try { top.calculateStoryLogic = calculateStoryLogic; } catch(e){}
        }
        console.log("[StoryCtrl] 逻辑函数已强制全局暴露");
    } catch (e) {
        console.error("[StoryCtrl] 暴露函数严重失败:", e);
    }
})();

// ==========================================
// 1.1 严格同步注入逻辑
// ==========================================
function syncInjections(data) {
    if (!data) return;
    
    const TRANS_ID = 'Story_Transition_Prompt';
    
    if (data._trans_prompt && typeof data._trans_prompt === 'string' && data._trans_prompt.length > 0) {
        if (typeof injectPrompts === 'function') {
            injectPrompts([{
                id: TRANS_ID, content: data._trans_prompt, position: 'in_chat', 
                depth: 0, role: 'system', should_scan: false
            }]);
        }
    } else {
        if (typeof uninjectPrompts === 'function') {
            uninjectPrompts([TRANS_ID, 'Chapter_Transition_Guide', 'OneOff_Transition_Guide']); 
        }
    }

    const TITLE_ID = 'Plot_Title_Trigger';
    if (data.剧情显示 && data.剧情显示 !== 'Data Error' && data.剧情显示 !== '初始化中...') {
        if (typeof injectPrompts === 'function') {
            injectPrompts([{
                id: TITLE_ID, content: `当前激活的剧情章节：${data.剧情显示}`,
                position: 'none', role: 'system', should_scan: true,
            }]);
        }
    }

    const LOC_ID = 'Location_Scan_Trigger';
    if (data.所在地点) {
        if (typeof injectPrompts === 'function') {
            injectPrompts([{
                id: LOC_ID, content: data.所在地点,
                position: 'none', role: 'system', should_scan: true,
            }]);
        }
    }
    // ★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★
    // 修改确认：预载下一个节点（只触发绿灯，绝对不发给AI）
    // ★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★
    const NEXT_NODE_ID = 'Next_Node_Scan_Trigger';
	
    // ★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★
    // 修改一：预载当前节点（只触发绿灯，绝对不发给AI）
    // ★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★
    const CURRENT_NODE_ID = 'Current_Node_Scan_Trigger';
    
    if (data.当前演绎事件节点 && data.当前演绎事件节点 !== '无') {
        if (typeof injectPrompts === 'function') {
            injectPrompts([{
                id: CURRENT_NODE_ID,
                content: `[系统预扫描]当前事件节点：${data.当前演绎事件节点}`,
                position: 'none',  // 绝对不会发给 AI，不占用 token
                depth: 0,
                role: 'system', 
                should_scan: true, // 允许酒馆根据这段文本搜索并激活世界书绿灯
            }]);
        }
    } else {
        // 如果当前节点为空或“无”，及时清理遗留的注入
        if (typeof uninjectPrompts === 'function') uninjectPrompts([CURRENT_NODE_ID]);
    }
    // 检查变量是否存在且不为空
    if (data.即将进行的下一个事件节点 && data.即将进行的下一个事件节点 !== '无') {
        if (typeof injectPrompts === 'function') {
            injectPrompts([{
                id: NEXT_NODE_ID,
                content: `[系统预扫描]即将进行的事件节点：${data.即将进行的下一个事件节点}`,
                // 【核心设置】
                // position: 'none' -> 绝对不会发给 AI，不占用 token，不干扰 AI 理解剧情
                // should_scan: true -> 允许酒馆根据这段文本去搜索并激活世界书(绿灯)
                position: 'none', 
                depth: 0,
                role: 'system', 
                should_scan: true, 
            }]);
        }
    }
// ★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★
    // 新增：漂泊者身份预扫描触发（只触发绿灯，绝对不发给AI）
    // ★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★★
    const ROVER_IDENTITY_ID = 'Rover_Identity_Scan_Trigger';
    
    // 严谨校验：确保 主角信息 对象存在，且 是否是漂泊者 严格为 true
    if (data.主角信息 && data.主角信息.是否是漂泊者 === true) {
        if (typeof injectPrompts === 'function') {
            injectPrompts([{
                id: ROVER_IDENTITY_ID,
                content: `漂泊者`,         // 纯文本关键字，用于精准击中绿灯的 keys
                position: 'none',        // 静默模式：绝对不会发给 AI，零 token 消耗
                depth: 0,
                role: 'system', 
                should_scan: true,       // 允许酒馆根据这段文本去搜索并激活世界书(绿灯)
            }]);
        }
    } else {
        // 保持你代码的一贯风格：条件不满足时，干净地清理掉遗留的注入
        if (typeof uninjectPrompts === 'function') {
            uninjectPrompts([ROVER_IDENTITY_ID]);
        }
    }
}

