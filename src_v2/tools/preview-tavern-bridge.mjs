/**
 * @file src_v2/tools/preview-tavern-bridge.mjs
 * @description 离线预览宿主 SillyTavern / TavernHelper / MVU / 事件总线模拟脚本（从 build-terminal-preview.mjs 拆分）
 */

export function buildMockTavernHostScript({ safeScenesJson, safeMockDataJson, mockAiSource }) {
  return String.raw`
      function pushToast(type, msg, titleText) {
        const stack = document.getElementById('preview-toastr-stack');
        if (!stack) return;
        const node = document.createElement('div');
        node.className = 'preview-toast';
        node.textContent = (titleText ? '[' + titleText + '] ' : '') + String(msg || '');
        stack.appendChild(node);
        nativeSetTimeout(() => node.remove(), 3200);
      }
      window.toastr = {
        info: (m, t) => pushToast('info', m, t),
        success: (m, t) => pushToast('success', m, t),
        warning: (m, t) => pushToast('warning', m, t),
        error: (m, t) => pushToast('error', m, t),
      };

      const eventBus = new Map();
      window.tavern_events = {
        CHAT_CHANGED: 'chat_id_changed', GENERATION_ENDED: 'generation_ended',
        CHAT_COMPLETION_SETTINGS_READY: 'chat_completion_settings_ready',
        MESSAGE_RECEIVED: 'message_received', MESSAGE_SENT: 'message_sent',
        MESSAGE_SWIPED: 'message_swiped', MESSAGE_UPDATED: 'message_updated',
        MESSAGE_EDITED: 'message_edited', MESSAGE_DELETED: 'message_deleted',
        MESSAGE_SWIPE_DELETED: 'message_swipe_deleted',
      };
      window.iframe_events = { GENERATION_ENDED: 'iframe_generation_ended' };
      window.eventOn = function (name, handler) {
        if (!eventBus.has(name)) eventBus.set(name, new Set());
        eventBus.get(name).add(handler);
        return { stop: () => eventBus.get(name)?.delete(handler) };
      };
      window.eventRemoveListener = function (name, handler) { eventBus.get(name)?.delete(handler); };
      window.eventEmit = function (name, ...args) {
        const set = eventBus.get(name);
        if (!set) return;
        for (const fn of Array.from(set)) {
          try { fn(...args); } catch (err) { console.error('[Preview eventEmit]', err); }
        }
      };

      const SCENES = ${safeScenesJson};
      const MOCK_BUNDLE = ${safeMockDataJson};
      let curSceneKey = 'jinzhou';
      let isPostludeMode = true;
      const chatFloors = structuredClone(MOCK_BUNDLE.INITIAL_FLOORS);
      const MOCK_WORLDBOOK = structuredClone(MOCK_BUNDLE.MOCK_WORLDBOOK);
      const chatVars = structuredClone(MOCK_BUNDLE.INITIAL_CHAT_VARS);
      const globalVars = { fx_theme_mode: 'dark', wuwa_max_pro_count: 3 };

      function buildMvuSnapshot() {
        const s = SCENES[curSceneKey] || SCENES.jinzhou;
        return {
          stat_data: {
            世界: { 当前时间: s.time, 所在地点: s.location, 天气: s.weather, 环境状态: s.mood, NPC漂泊者: { 是否存在: false, 性别: '女' } },
            剧情: { 战斗状态: '非战斗', 剧情权重: 3200, 剧情显示: s.chapterDisplay, 是否为后日谈: isPostludeMode, 主线进度: { 当前章节: s.chapter, 当前事件: s.chapterTitle } },
            玩家: { 是否是漂泊者: true, 性别: '女', 贝币: 285000, _贝币账本: ['[6月15日 20:50] 转账给守岸人(带一份今州桂花糕) | -2,000贝币 | 终端已扣款'], 身份与额外设定: '失忆苏醒的漂泊者，近期常驻今州与黑海岸往返联络。', 物品栏: { 糖醋里脊: { 数量: 2, 描述: '攀花饭馆招牌菜', 类型: '食物' } }, 资产: { 今州旧居钥匙: '城南小院一处' }, 信物: { 星海共鸣石: '守岸人赠予的微光信物' } },
            角色: structuredClone(MOCK_BUNDLE.ROLES_TEMPLATE),
            女性角色: structuredClone(MOCK_BUNDLE.FEMALE_ROLES_TEMPLATE),
            _storyState: { majorVerIdx: 0, partIdx: 0, isPostScript: isPostludeMode },
            指令: { 推进剧情: false, 跳转版本: null, 跳转版本_选项: null, 修改后日谈模式为: null, 重置高潮计数_角色名: null },
          },
        };
      }
      let mvuData = buildMvuSnapshot();
      applyPreviewRadioBase(previewSourceMode);

      function renderMvuInspector() {
        const pre = document.getElementById('pv-mvu-json');
        if (!pre) return;
        const sd = mvuData?.stat_data || {};
        pre.textContent = JSON.stringify({ 世界: sd.世界, 剧情: sd.剧情, 玩家贝币: sd.玩家?.贝币 }, null, 2);
      }
      function resolveTargetBucket(opts) {
        if (opts?.type === 'global') return globalVars;
        if (opts?.type === 'message') return mvuData;
        return chatVars;
      }

      window.Mvu = {
        events: { VARIABLE_UPDATE_ENDED: 'mvu_variable_update_ended' },
        getMvuData: () => structuredClone(mvuData),
        replaceMvuData: async (next) => { if (next) mvuData = structuredClone(next); renderMvuInspector(); },
      };
      window.waitGlobalInitialized = async () => true;
      window.getVariables = (opts) => resolveTargetBucket(opts);
      window.insertOrAssignVariables = async (patch, opts) => {
        const target = resolveTargetBucket(opts);
        Object.assign(target, patch || {});
        if (opts?.type === 'message') renderMvuInspector();
        return target;
      };
      window.updateVariablesWith = async (updater, opts) => {
        const target = resolveTargetBucket(opts);
        const next = updater(target);
        if (next && typeof next === 'object' && next !== target) Object.assign(target, next);
        if (opts?.type === 'message') renderMvuInspector();
        return target;
      };
      window.replaceVariables = async (next, opts) => {
        const target = resolveTargetBucket(opts);
        Object.keys(target).forEach((k) => delete target[k]);
        Object.assign(target, next || {});
      };
      window.deleteVariable = async (key, opts) => { delete resolveTargetBucket(opts)[key]; };

      window.getLastMessageId = () => chatFloors.length - 1;
      window.getChatMessages = (range) => {
        const list = chatFloors.map((m) => ({
          message_id: m.message_id, role: m.is_user ? 'user' : 'assistant',
          is_user: m.is_user, name: m.name, message: m.mes, mes: m.mes, data: m.data || {},
        }));
        if (range === -1 || range === '-1') return list.slice(-1);
        if (typeof range === 'number') return list[range] ? [list[range]] : [];
        return list;
      };
      window.setChatMessages = async (items) => {
        if (!Array.isArray(items)) return;
        items.forEach((it) => {
          const hit = chatFloors.find((f) => f.message_id === it.message_id);
          if (hit && typeof it.message === 'string') hit.mes = it.message;
        });
        renderChatAndScene();
      };
      window.createChatMessages = async (items) => {
        if (!Array.isArray(items)) return;
        items.forEach((it) => chatFloors.push({ message_id: chatFloors.length, is_user: it.role === 'user', name: it.name || '漂泊者', mes: String(it.message || '') }));
        renderChatAndScene();
      };
      window.deleteChatMessages = async () => {};

      window.getCharWorldbookNames = () => ({ primary: 'WuWa_Mock_World', additional: [] });
      window.getWorldbookNames = () => ['WuWa_Mock_World'];
      window.getWorldbook = async () => structuredClone(MOCK_WORLDBOOK);
      window.updateWorldbookWith = async (_name, fn) => {
        const next = fn(structuredClone(MOCK_WORLDBOOK));
        if (Array.isArray(next)) { MOCK_WORLDBOOK.length = 0; MOCK_WORLDBOOK.push(...next); }
      };
      window.injectPrompts = () => {};
      window.uninjectPrompts = () => {};
      window.EjsTemplate = {
        prepareContext: async () => ({}),
        evalTemplate: async (tpl) => String(tpl || '').replace(/<%[\s\S]*?%>/g, '').trim(),
      };

      const buildMockAiResponse = ${mockAiSource};
      window.generateRaw = async function (config) {
        return buildMockAiResponse(config || {}, { sceneLabel: SCENES[curSceneKey]?.label || '日常', chatFloorsCount: chatFloors.length });
      };
      window.getContext = () => ({
        chat: chatFloors, characters: [{ name: '鸣潮群像测试卡', avatar: '' }],
        characterId: 0, groupId: '', name1: '漂泊者', name2: '守岸人', chatId: 'preview-chat-001',
        mainApi: 'openai', chatCompletionSettings: { chat_completion_source: 'makersuite', makersuite_model: 'gemini-2.5-pro' },
        generateRaw: window.generateRaw,
      });
      window.SillyTavern = { getContext: window.getContext };
      window.TavernHelper = {
        getVariables: window.getVariables, insertOrAssignVariables: window.insertOrAssignVariables,
        updateVariablesWith: window.updateVariablesWith, replaceVariables: window.replaceVariables,
        deleteVariable: window.deleteVariable, getChatMessages: window.getChatMessages,
        setChatMessages: window.setChatMessages, createChatMessages: window.createChatMessages,
        deleteChatMessages: window.deleteChatMessages, getLastMessageId: window.getLastMessageId,
        generateRaw: window.generateRaw, getCharWorldbookNames: window.getCharWorldbookNames,
        getWorldbookNames: window.getWorldbookNames, getWorldbook: window.getWorldbook,
        updateWorldbookWith: window.updateWorldbookWith, injectPrompts: window.injectPrompts,
        uninjectPrompts: window.uninjectPrompts,
      };
  `;
}
