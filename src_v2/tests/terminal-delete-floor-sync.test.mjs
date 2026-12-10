import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

const env = {
  chatVars: {},
  globalVars: {},
  chatMessages: [],
  mvuByFloor: new Map(),
  worldbooks: { MainWB: [] },
  notifyCalls: [],
  setChatCalls: [],
  getChatCalls: [],
  createChatCalls: [],
  updateVarCalls: [],
  insertVarCalls: [],
  replaceMvuCalls: [],
  wbUpdateCalls: [],
  generateCalls: [],
  timeline: [],
  simulateArrayMergeInsert: false,
  confirmResult: true,
};

function clone(val) {
  return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
}

function resetEnv() {
  env.chatVars = {
    feixun_logs: {},
    fx_groups: {},
    fx_unread: {},
    fx_summaries: {},
    fx_wallet_ledger: [],
    fx_wb_uid: 'wb-uid-test',
  };
  env.globalVars = {
    fx_global_config: {
      retain_raw_count: 10,
      hide_injected_text: false,
      inject_mode: 'both',
      inject_depth: 4,
      mainline_linkage: { enabled: true, allow_ai_trigger: true, inline_card: true },
      proactive: { enabled: false, last_floor: 0 },
      moments: { auto_refresh: false, sync_to_mainline: false },
      forum: { auto_refresh: false, sync_to_mainline: false },
      bounty: { auto_refresh: false, sync_to_mainline: false },
    },
  };
  env.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: { stat_data: makeBaseStatData() } },
  ];
  env.mvuByFloor = new Map();
  env.worldbooks = { MainWB: [] };
  env.notifyCalls = [];
  env.setChatCalls = [];
  env.getChatCalls = [];
  env.createChatCalls = [];
  env.updateVarCalls = [];
  env.insertVarCalls = [];
  env.replaceMvuCalls = [];
  env.wbUpdateCalls = [];
  env.generateCalls = [];
  env.timeline = [];
  env.simulateArrayMergeInsert = false;
  env.confirmResult = true;
}

function makeBaseStatData() {
  return {
    世界: { 当前时间: '新历624年 3月12日 周三 14:30', 所在地点: '今州城' },
    玩家: { 贝币: 10000, _贝币账本: [], 物品栏: {}, 资产: {}, 是否是漂泊者: true },
    角色: {
      秧秧: { 联系方式: true, 对主角关系: { 好感度: 50, 信任度: 50, 亲密度: 10 } },
      炽霞: { 联系方式: true, 对主角关系: { 好感度: 40, 信任度: 40, 亲密度: 5 } },
    },
    剧情: { 剧情权重: 500, 是否为后日谈: true, 主线进度: {}, 事件: {}, 分歧: {}, 约定: {} },
  };
}

function resolveFloorIndex(messageId) {
  if (!env.chatMessages.length) return -1;
  if (messageId === undefined || messageId === null || messageId === -1) {
    return env.chatMessages.length - 1;
  }
  return env.chatMessages.findIndex((m) => m.message_id === messageId);
}

function setupGlobals() {
  globalThis.SillyTavern = { getContext: () => ({ name1: '漂泊者' }) };
  globalThis.toastr = {
    info: (m) => env.notifyCalls.push(['info', m]),
    success: (m) => env.notifyCalls.push(['success', m]),
    warning: (m) => env.notifyCalls.push(['warning', m]),
    error: (m) => env.notifyCalls.push(['error', m]),
  };
  globalThis.confirm = () => env.confirmResult;
  globalThis.generateRaw = async () => {
    env.generateCalls.push(Date.now());
    env.timeline.push('generateRaw');
    return '<sms>好呀，马上到</sms>';
  };
  globalThis.getLastMessageId = () =>
    env.chatMessages.length ? env.chatMessages[env.chatMessages.length - 1].message_id : -1;
  globalThis.getChatMessages = (range, opts) => {
    env.getChatCalls.push({ range, opts: clone(opts) });
    let arr = env.chatMessages;
    if (opts?.hide_state !== 'all') {
      arr = arr.filter((m) => !m.is_hidden);
    }
    if (range === -1) return arr.length ? [clone(arr[arr.length - 1])] : [];
    if (typeof range === 'number') {
      const hit = arr.find((m) => m.message_id === range);
      return hit ? [clone(hit)] : [];
    }
    const str = String(range || '');
    if (str === '1-{{lastMessageId}}') {
      return arr.filter((m) => m.message_id >= 1).map(clone);
    }
    const m = str.match(/^(\d+)-(\d+)$/);
    if (m) {
      const s = Number(m[1]);
      const e = Number(m[2]);
      return arr.filter((x) => x.message_id >= s && x.message_id <= e).map(clone);
    }
    return arr.map(clone);
  };
  globalThis.setChatMessages = async (items, opts) => {
    env.setChatCalls.push({ items: clone(items), opts: clone(opts) });
    env.timeline.push('setChatMessages');
    for (const upd of items || []) {
      const hit = env.chatMessages.find((m) => m.message_id === upd.message_id);
      if (hit) {
        if (upd.data !== undefined) hit.data = clone(upd.data);
        if (upd.message !== undefined) hit.message = upd.message;
      }
    }
  };
  globalThis.createChatMessages = async (items, opts) => {
    env.createChatCalls.push({ items: clone(items), opts: clone(opts) });
    env.timeline.push('createChatMessages');
    const created = (items || []).map((it) => ({ message_id: 0, ...clone(it) }));
    const insertBefore = opts?.insert_before;
    if (typeof insertBefore === 'number' && insertBefore >= 0 && insertBefore < env.chatMessages.length) {
      env.chatMessages.splice(insertBefore, 0, ...created);
      env.chatMessages.forEach((m, idx) => {
        m.message_id = idx;
      });
    } else {
      for (const it of created) {
        const lastId = globalThis.getLastMessageId();
        it.message_id = lastId >= 0 ? lastId + 1 : 0;
        env.chatMessages.push(it);
      }
    }
  };
  globalThis.deleteChatMessages = async (ids) => {
    const delSet = new Set(ids);
    env.chatMessages = env.chatMessages.filter((m) => !delSet.has(m.message_id));
    return true;
  };
  globalThis.getVariables = (opts) => {
    if (opts?.type === 'chat') return clone(env.chatVars);
    if (opts?.type === 'global') return clone(env.globalVars);
    const idx = resolveFloorIndex(opts?.message_id);
    return idx >= 0 ? clone(env.chatMessages[idx].data || {}) : {};
  };
  globalThis.insertOrAssignVariables = async (patch, opts) => {
    env.insertVarCalls.push({ patch: clone(patch), opts: clone(opts) });
    if (opts?.type === 'chat') {
      if (env.simulateArrayMergeInsert && patch?.feixun_logs) {
        // 模拟旧版酒馆数组按索引合并语义：收缩后的数组仍被老数组多余元素复活
        for (const [k, nextArr] of Object.entries(patch.feixun_logs)) {
          const oldArr = Array.isArray(env.chatVars.feixun_logs?.[k]) ? env.chatVars.feixun_logs[k] : [];
          if (Array.isArray(nextArr) && oldArr.length > nextArr.length) {
            env.chatVars.feixun_logs[k] = nextArr.concat(oldArr.slice(nextArr.length));
          } else {
            env.chatVars.feixun_logs[k] = clone(nextArr);
          }
        }
        return clone(env.chatVars);
      }
      Object.assign(env.chatVars, clone(patch));
      return clone(env.chatVars);
    }
    if (opts?.type === 'global') {
      Object.assign(env.globalVars, clone(patch));
      return clone(env.globalVars);
    }
    const idx = resolveFloorIndex(opts?.message_id);
    if (idx >= 0) {
      env.chatMessages[idx].data = { ...(env.chatMessages[idx].data || {}), ...clone(patch) };
    }
    return {};
  };
  globalThis.updateVariablesWith = async (updater, opts) => {
    env.updateVarCalls.push({ opts: clone(opts) });
    if (opts?.type === 'chat') {
      const next = await updater(clone(env.chatVars));
      env.chatVars = clone(next);
      return clone(env.chatVars);
    }
    if (opts?.type === 'global') {
      const next = await updater(clone(env.globalVars));
      env.globalVars = clone(next);
      return clone(env.globalVars);
    }
    const idx = resolveFloorIndex(opts?.message_id);
    if (idx >= 0) {
      const next = await updater(clone(env.chatMessages[idx].data || {}));
      env.chatMessages[idx].data = clone(next);
      return clone(next);
    }
    return null;
  };
  globalThis.getCharWorldbookNames = () => ({ primary: 'MainWB', additional: [] });
  globalThis.getWorldbookNames = () => Object.keys(env.worldbooks);
  globalThis.getWorldbook = async (name) => clone(env.worldbooks[name] || []);
  globalThis.updateWorldbookWith = async (name, updater) => {
    env.wbUpdateCalls.push(name);
    env.timeline.push('updateWorldbookWith');
    const cur = clone(env.worldbooks[name] || []);
    const next = updater(cur);
    env.worldbooks[name] = clone(next);
    return clone(next);
  };
  // 模拟真实酒馆 MVU 行为：getMvuData(-1) 向前回溯返回仅有 stat_data 的纯 MVU 信封，
  // replaceMvuData(next, { type: 'message', message_id }) 整份覆盖目标楼层 variables！
  globalThis.Mvu = {
    events: { VARIABLE_UPDATE_ENDED: 'mvu_var_update_ended' },
    getMvuData: ({ message_id = -1 } = {}) => {
      const start = resolveFloorIndex(message_id);
      for (let i = start; i >= 0; i--) {
        const sd = env.chatMessages[i]?.data?.stat_data;
        if (sd && typeof sd === 'object') {
          return clone({ stat_data: sd, display_data: {}, delta_data: {} });
        }
      }
      return null;
    },
    replaceMvuData: async (next, opts = {}) => {
      env.replaceMvuCalls.push({ next: clone(next), opts: clone(opts) });
      env.timeline.push('replaceMvuData');
      const idx = resolveFloorIndex(opts?.message_id ?? -1);
      if (idx >= 0) {
        env.chatMessages[idx].data = clone(next);
      }
    },
  };
}

resetEnv();
setupGlobals();

const { mergeFeixunFloorVars } = await import('../shared/contracts/mvu-keys.js');
const { mutateMvu } = await import('../packages/terminal/core/services/mvu-bridge.js');
const { saveMvuAndRender } = await import('../packages/status-bar/core/mvu-service.js');
const { replaceMvuMessage } = await import('../packages/plot-logic/core/host-env.js');
const { state: sbState } = await import('../packages/status-bar/core/state-settings.js');
const { uiState, uiHooks, sharedQueue } = await import('../packages/terminal/core/state.js');
const {
  syncAllPendingFeixunRecords,
  deletePhysicalFeixunMessages,
  formatConsolidatedRecordsText,
} = await import('../packages/terminal/core/physical-sync.js');
const { fxEditMessage, fxBatchDelete, fxEnterBatchMode } = await import('../packages/terminal/core/send-delete.js');
const { fxRerollProactiveMessage } = await import('../packages/terminal/core/proactive-reroll.js');
const { dissolveGroupChat } = await import('../packages/terminal/core/contact-ops.js');
const { cancelOutgoingTransfer } = await import('../packages/terminal/core/transfer-engine.js');
const { resetWorldbookSyncCache } = await import('../packages/terminal/core/worldbook-sync.js');

beforeEach(() => {
  resetEnv();
  setupGlobals();
  resetWorldbookSyncCache();
  sbState.targetMessageId = -1;
  sbState.isFloorDeferred = false;
  uiState.currentChatChar = null;
  uiState.batchMode = false;
  uiState.batchCharKey = null;
  uiState.batchSelected = new Set();
  sharedQueue.isSyncing = false;
  sharedQueue.pendingPhysicalResync = false;
  sharedQueue.isMainGenerating = false;
  sharedQueue.pendingPhysicalSyncAfterMainGen = false;
  sharedQueue.generationQueue = [];
  sharedQueue.isQueueRunning = false;
  sharedQueue.pendingLogs = {};
  sharedQueue.quietPending = {};
  uiHooks.isPanelVisible = () => true;
  uiHooks.confirmDialog = async () => env.confirmResult;
  uiHooks.renderChatMessages = () => {};
  uiHooks.removeChatRowsFromDom = () => {};
  uiHooks.restoreDraftFromMessages = () => {};
  uiHooks.updateSendButtonIcon = () => {};
  uiHooks.updateChatRelBarUI = () => {};
  uiHooks.updateGlobalBannerUI = () => {};
  uiHooks.setBatchBarVisible = () => {};
  uiHooks.getChatScrollTop = () => 0;
  uiHooks.setChatScrollTop = () => {};
});

afterEach(() => {
  sharedQueue.generationQueue = [];
  sharedQueue.isQueueRunning = false;
});

test('1. MVU 写入最新飞讯楼层 (-1) 时保留全部飞讯楼层元数据，且不向普通楼层误继承', async () => {
  const fxRecordsMap = {
    秧秧: [{ msgId: 'No.001', globalMsgId: 'g_mvu_1', isUser: false, senderName: '秧秧', content: '记得带伞', gameTime: '14:30' }],
  };
  env.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: { stat_data: makeBaseStatData() } },
    { message_id: 1, role: 'assistant', message: '剧情回复', data: { stat_data: makeBaseStatData() } },
    {
      message_id: 2,
      role: 'user',
      message: '<feixun_log player="漂泊者">\n[私聊|秧秧]\n[14:30] 秧秧: 记得带伞\n</feixun_log>',
      data: {
        is_feixun_record: true,
        is_consolidated: true,
        fx_owner_floor_id: 2,
        fx_records_map: clone(fxRecordsMap),
      },
    },
  ];

  // (a) terminal mutateMvu
  const res1 = await mutateMvu((sd) => {
    sd.角色.秧秧.对主角关系.好感度 = 55;
  });
  assert.equal(res1.ok, true);
  assert.equal(env.chatMessages[2].data.stat_data.角色.秧秧.对主角关系.好感度, 55);
  assert.equal(env.chatMessages[2].data.is_feixun_record, true);
  assert.equal(env.chatMessages[2].data.is_consolidated, true);
  assert.equal(env.chatMessages[2].data.fx_owner_floor_id, 2);
  assert.deepEqual(env.chatMessages[2].data.fx_records_map, fxRecordsMap);

  // (b) status-bar saveMvuAndRender
  const res2 = await saveMvuAndRender((md) => {
    md.stat_data.角色.秧秧.对主角关系.信任度 = 60;
  });
  assert.ok(res2);
  assert.equal(env.chatMessages[2].data.stat_data.角色.秧秧.对主角关系.信任度, 60);
  assert.equal(env.chatMessages[2].data.is_feixun_record, true);
  assert.deepEqual(env.chatMessages[2].data.fx_records_map, fxRecordsMap);

  // (c) plot-logic replaceMvuMessage
  const plotEnvelope = globalThis.Mvu.getMvuData({ type: 'message', message_id: -1 });
  plotEnvelope.stat_data.剧情.剧情权重 = 600;
  await replaceMvuMessage(plotEnvelope, -1);
  assert.equal(env.chatMessages[2].data.stat_data.剧情.剧情权重, 600);
  assert.equal(env.chatMessages[2].data.is_feixun_record, true);
  assert.equal(env.chatMessages[2].data.fx_owner_floor_id, 2);
  assert.deepEqual(env.chatMessages[2].data.fx_records_map, fxRecordsMap);

  // (d) 当最新楼层变为普通 assistant 楼层时，绝不从前序飞讯楼层拷贝飞讯键，且剥离信封上残留的飞讯键
  env.chatMessages.push({
    message_id: 3,
    role: 'assistant',
    message: '新的剧情楼',
    data: { stat_data: makeBaseStatData() },
  });
  await mutateMvu((sd, mvuData) => {
    sd.玩家.贝币 = 12345;
    mvuData.is_feixun_record = true;
    mvuData.fx_records_map = { 秧秧: [{ globalMsgId: 'leaked_old' }] };
  });
  assert.equal(env.chatMessages[3].data.stat_data.玩家.贝币, 12345);
  assert.equal(env.chatMessages[3].data.is_feixun_record, undefined);
  assert.equal(env.chatMessages[3].data.fx_records_map, undefined);

  // (e) 当 MVU 信封携带了过时 fx_records_map 时，必须以目标楼层当前实况 fx_records_map 覆盖
  const staleEnvelope = {
    stat_data: makeBaseStatData(),
    is_feixun_record: true,
    is_consolidated: true,
    fx_owner_floor_id: 2,
    fx_records_map: {
      秧秧: [
        { msgId: 'No.001', globalMsgId: 'g_mvu_1', content: '记得带伞' },
        { msgId: 'No.002', globalMsgId: 'g_stale_resurrect', content: '已删旧消息' },
      ],
    },
  };
  await replaceMvuMessage(staleEnvelope, 2);
  assert.deepEqual(env.chatMessages[2].data.fx_records_map, fxRecordsMap, '过时信封的 fx_records_map 不得复活已删记录');

  // (f) mergeFeixunFloorVars 剥离非飞讯目标的残留键
  const stripped = mergeFeixunFloorVars(
    { stat_data: { ok: true }, is_feixun_record: true, fx_char: '秧秧', fx_records: [1] },
    { stat_data: { ok: true } }
  );
  assert.equal(stripped.is_feixun_record, undefined);
  assert.equal(stripped.fx_char, undefined);
  assert.equal(stripped.fx_records, undefined);
  assert.deepEqual(stripped.stat_data, { ok: true });
});

test('2. 正常飞讯楼层删条：隐藏楼层可见、confirm 期间新入楼/新回复不漏删、批量删防重入与防复活', async () => {
  // 2a. 隐藏飞讯楼层 + confirm 期间才被 sync 注入（预读快照 isInjected=false）+ confirm 期间新到 AI 回复
  env.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: { stat_data: makeBaseStatData() } },
    {
      message_id: 1,
      role: 'user',
      is_hidden: true,
      message: '',
      data: {
        is_feixun_record: true,
        is_consolidated: true,
        fx_owner_floor_id: 1,
        fx_records_map: {
          秧秧: [{ msgId: 'No.001', globalMsgId: 'g_keep', isUser: true, senderName: '漂泊者', content: '保留消息', gameTime: '14:00' }],
          炽霞: [{ msgId: 'No.001', globalMsgId: 'g_cx_1', isUser: false, senderName: '炽霞', content: '串频道保留', gameTime: '14:00' }],
        },
      },
    },
  ];
  env.chatVars.feixun_logs = {
    秧秧: [
      { msgId: 'No.001', globalMsgId: 'g_keep', isUser: false, senderName: '秧秧', content: '保留消息', gameTime: '14:00', isInjected: true, injectedFloorId: 1 },
      { msgId: 'No.002', globalMsgId: 'g_late_inj', isUser: true, senderName: '漂泊者', content: '待注入消息', gameTime: '14:05', isInjected: false, injectedFloorId: null },
    ],
  };

  uiHooks.confirmDialog = async () => {
    // 弹窗确认期间：g_late_inj 被注入到了隐藏楼层 #1，且 AI 新发来一条带好感变动的回复 No.003
    env.chatMessages[1].data.fx_records_map.秧秧.push({
      msgId: 'No.002', globalMsgId: 'g_late_inj', isUser: true, senderName: '漂泊者', content: '待注入消息', gameTime: '14:05',
    });
    env.chatVars.feixun_logs.秧秧[1].isInjected = true;
    env.chatVars.feixun_logs.秧秧[1].injectedFloorId = 1;
    env.chatMessages[1].data.fx_records_map.秧秧.push({
      msgId: 'No.003', globalMsgId: 'g_new_ai', isUser: false, senderName: '秧秧', content: '刚到回复', gameTime: '14:06',
    });
    env.chatVars.feixun_logs.秧秧.push({
      msgId: 'No.003', globalMsgId: 'g_new_ai', isUser: false, senderName: '秧秧', content: '刚到回复', gameTime: '14:06',
      isInjected: true, injectedFloorId: 1, relDelta: { fav: 1, trust: 0, intimacy: 0 },
    });
    env.chatMessages[0].data.stat_data.角色.秧秧.对主角关系.好感度 = 51;
    return true;
  };

  await fxEditMessage('秧秧', 'No.002');
  assert.equal(env.chatVars.feixun_logs.秧秧.length, 1);
  assert.equal(env.chatVars.feixun_logs.秧秧[0].globalMsgId, 'g_keep');
  assert.deepEqual(
    env.chatMessages[1].data.fx_records_map.秧秧.map((r) => r.globalMsgId),
    ['g_keep']
  );
  assert.equal(env.chatMessages[1].data.fx_records_map.炽霞.length, 1);
  assert.equal(globalThis.Mvu.getMvuData({ message_id: -1 }).stat_data.角色.秧秧.对主角关系.好感度, 50, '新到回复的关系变动也应回退');
  assert.ok(env.getChatCalls.every((c) => c.opts?.hide_state === 'all' && c.opts?.role === 'all'));

  // 2b. fxBatchDelete 防重入、await 完再提示、且走 updateVariablesWith 避免数组合并复活
  env.simulateArrayMergeInsert = true;
  env.notifyCalls = [];
  env.chatVars.feixun_logs = {
    秧秧: [
      { msgId: 'No.001', globalMsgId: 'g_b1', isUser: true, senderName: '漂泊者', content: '一', gameTime: '14:10', isInjected: false },
      { msgId: 'No.002', globalMsgId: 'g_b2', isUser: false, senderName: '秧秧', content: '二', gameTime: '14:11', isInjected: false },
    ],
  };
  env.chatMessages[1].data.fx_records_map = {
    秧秧: [
      { msgId: 'No.001', globalMsgId: 'g_b1', isUser: true, senderName: '漂泊者', content: '一', gameTime: '14:10' },
      { msgId: 'No.002', globalMsgId: 'g_b2', isUser: false, senderName: '秧秧', content: '二', gameTime: '14:11' },
    ],
  };
  env.chatMessages[1].message = formatConsolidatedRecordsText(env.chatMessages[1].data.fx_records_map);

  let releaseConfirm;
  let confirmCount = 0;
  uiHooks.confirmDialog = () => {
    confirmCount++;
    return new Promise((r) => {
      releaseConfirm = r;
    });
  };
  fxEnterBatchMode('秧秧', 'No.001');
  const bd1 = fxBatchDelete();
  const bd2 = fxBatchDelete();
  await bd2;
  assert.equal(confirmCount, 1, 'fxBatchDelete 并发重入必须被拦截');
  assert.equal(env.notifyCalls.some(([t]) => t === 'success'), false, '确认完成并清理完之前不得弹 success');
  releaseConfirm(true);
  await bd1;

  assert.equal(env.chatVars.feixun_logs.秧秧.length, 1);
  assert.equal(env.chatVars.feixun_logs.秧秧[0].globalMsgId, 'g_b2');
  assert.deepEqual(
    env.chatMessages[1].data.fx_records_map.秧秧.map((r) => r.globalMsgId),
    ['g_b2']
  );
  assert.ok(env.updateVarCalls.length >= 1, '应使用 updateVariablesWith 写回收缩后的数组');
  assert.ok(env.notifyCalls.some(([t, m]) => t === 'success' && String(m).includes('已删除 1 条记录')));
});

test('3. 并发 syncAllPendingFeixunRecords 与撤回/删除严格串行且写入前复核最新日志，绝不复活已删消息', async () => {
  const origLog = console.log;
  console.log = () => {};
  env.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: { stat_data: makeBaseStatData() } },
    { message_id: 1, role: 'assistant', message: '剧情', data: { stat_data: makeBaseStatData() } },
  ];
  env.chatVars.feixun_logs = {
    秧秧: [
      { msgId: 'No.001', globalMsgId: 'g_c1', isUser: false, senderName: '秧秧', content: '留下的', gameTime: '15:00', isInjected: false, injectedFloorId: null },
      { msgId: 'No.002', globalMsgId: 'g_c2', isUser: true, senderName: '漂泊者', content: '将被撤回的', gameTime: '15:01', isInjected: false, injectedFloorId: null },
    ],
  };

  // 让 cleanDirtyFeixunData 内部的第一次 setChatMessages 阶段插入异步停顿，
  // 模拟 sync 刚进入时读过待注入列表，随后在 await 期间用户撤回了 No.002
  let pausedOnce = false;
  let releaseSyncWait;
  const origSetChat = globalThis.setChatMessages;
  globalThis.setChatMessages = async (items, opts) => {
    if (!pausedOnce && items?.[0]?.data?.is_feixun_record === false) {
      pausedOnce = true;
      await new Promise((r) => {
        releaseSyncWait = r;
      });
    }
    return origSetChat(items, opts);
  };
  // 在楼层 1 上放一个非 user 脏标记，触发 cleanDirtyFeixunData 调用 setChatMessages 停顿
  env.chatMessages[1].data.is_feixun_record = true;

  const syncPromise = syncAllPendingFeixunRecords();
  try {
    for (let i = 0; i < 30 && !releaseSyncWait; i++) await new Promise((r) => setTimeout(r, 5));
    assert.ok(releaseSyncWait, 'sync 应暂停在 cleanDirtyFeixunData');

    // 并发触发撤回 No.002（不立即 resolve sync，让 edit 走完 store 削除再进物理删除队列）
    uiHooks.confirmDialog = async () => true;
    const editPromise = fxEditMessage('秧秧', 'No.002');
    // 稍等让 fxEditMessage 完成变量落盘，进入 deletePhysicalFeixunMessages 队列等待
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(env.chatVars.feixun_logs.秧秧.length, 1);

    releaseSyncWait();
    releaseSyncWait = null;
    await Promise.all([syncPromise, editPromise]);

    const fxFloors = env.chatMessages.filter((m) => m.data?.is_feixun_record);
    assert.equal(fxFloors.length, 1);
    assert.deepEqual(
      fxFloors[0].data.fx_records_map.秧秧.map((r) => r.globalMsgId),
      ['g_c1'],
      '已被撤回的 g_c2 绝不能被并发 sync 复活进物理楼层'
    );
    assert.ok(!fxFloors[0].message.includes('将被撤回的'));
  } finally {
    console.log = origLog;
    if (releaseSyncWait) releaseSyncWait();
    await syncPromise.catch(() => {});
    globalThis.setChatMessages = origSetChat;
  }
});

test('4. 受损 <feixun_log> 楼层（is_feixun_record/fx_records_map 已被擦除）精确文本修剪与边界保护', async () => {
  const damagedText = [
    '<feixun_log player="漂泊者">',
    '[私聊|秧秧]',
    '[14:10] 漂泊者: 重复的话',
    '[14:11] 秧秧: 重复的话',
    '[14:11] 系统: 【关系变动已结算】秧秧 好感 +1',
    '[14:12] 秧秧: 重复的话',
    '[14:12] 系统: 【关系变动已结算】秧秧 信任 +1',
    '[14:15] 漂泊者 (回复 No.002 秧秧「重复的话」): 谢谢',
    '',
    '[群聊|今州小队|成员:秧秧,炽霞]',
    '[14:20] 漂泊者: [红包: 恭喜发财 | 拼手气 1000贝币/2份 | 待领取]',
    '[14:20] 系统: 红包情况（0/2 份）：暂无人领取；尚有 2 份待领取',
    '[14:21] 炽霞: 冲鸭',
    '</feixun_log>',
  ].join('\n');

  env.chatMessages = [
    { message_id: 0, role: 'system', message: '<feixun_log player="漂泊者">\n[私聊|秧秧]\n[14:12] 秧秧: 重复的话\n</feixun_log>', data: { stat_data: makeBaseStatData() } },
    { message_id: 1, role: 'assistant', message: '<feixun_log player="漂泊者">\n[私聊|秧秧]\n[14:12] 秧秧: 重复的话\n</feixun_log>', data: { stat_data: makeBaseStatData() } },
    { message_id: 2, role: 'user', message: '漂泊者走在城门口\n<feixun_log player="漂泊者">\n[私聊|秧秧]\n[14:12] 秧秧: 重复的话\n</feixun_log>', data: {} },
    { message_id: 3, role: 'user', message: '今天天气真不错', data: {} },
    // 楼层 4：曾经是飞讯楼层，但 data 已被旧版 MVU 整份覆盖擦除了 is_feixun_record 和 fx_records_map
    { message_id: 4, role: 'user', message: damagedText, data: { stat_data: makeBaseStatData() } },
  ];

  // 4a. 部分删除：删除 14:12 的那一条「重复的话」（1:1 消费，且连带清理紧随其后的关系结算行，保留 14:11 与引用行）
  await deletePhysicalFeixunMessages('秧秧', [
    { msgId: 'No.003', globalMsgId: 'g_lost_3', isUser: false, senderName: '秧秧', content: '<emoji>重复的话</emoji>', gameTime: '14:12', isInjected: false },
  ]);

  assert.ok(env.chatMessages[0].message.includes('重复的话'), '开场白 0 楼绝不可修改');
  assert.ok(env.chatMessages[1].message.includes('重复的话'), 'assistant 楼层绝不可修改');
  assert.ok(env.chatMessages[2].message.includes('漂泊者走在城门口'), '含玩家正文的 user 楼层绝不可修改');
  assert.equal(env.chatMessages[3].message, '今天天气真不错');

  const afterPartial = env.chatMessages[4].message;
  assert.ok(afterPartial.includes('[14:11] 秧秧: 重复的话'));
  assert.ok(afterPartial.includes('[14:11] 系统: 【关系变动已结算】秧秧 好感 +1'));
  assert.ok(!afterPartial.includes('[14:12] 秧秧: 重复的话'));
  assert.ok(!afterPartial.includes('【关系变动已结算】秧秧 信任 +1'), '被删消息附着的关系结算明细行必须同步剥离');
  assert.ok(afterPartial.includes('[14:15] 漂泊者 (回复 No.002 秧秧「重复的话」): 谢谢'));
  assert.ok(afterPartial.includes('[群聊|今州小队|成员:秧秧,炽霞]'));

  // 4b. 删除带有红包明细行的群聊消息（连带清理系统红包明细行，但保留炽霞消息）
  env.chatVars.fx_groups = { group_1: { name: '今州小队', members: ['秧秧', '炽霞'] } };
  await deletePhysicalFeixunMessages('group_1', [
    { msgId: 'No.001', globalMsgId: 'g_rp_1', isUser: true, senderName: '漂泊者', content: '[红包: 恭喜发财 | 拼手气 1000贝币/2份 | 待领取]', gameTime: '14:20' },
  ]);
  const afterGroupPartial = env.chatMessages[4].message;
  assert.ok(!afterGroupPartial.includes('恭喜发财'));
  assert.ok(!afterGroupPartial.includes('红包情况（0/2 份）'));
  assert.ok(afterGroupPartial.includes('[14:21] 炽霞: 冲鸭'));

  // 4c. 删光群聊剩余消息 -> 整个 [群聊|今州小队...] 频道段自动移除
  await deletePhysicalFeixunMessages('group_1', [
    { msgId: 'No.002', globalMsgId: 'g_cx_last', isUser: false, senderName: '炽霞', content: '冲鸭', gameTime: '14:21' },
  ]);
  assert.ok(!env.chatMessages[4].message.includes('[群聊|今州小队'));
  assert.ok(env.chatMessages[4].message.includes('[私聊|秧秧]'));

  // 4d. 删光私聊剩余全部消息 -> 整个受损楼层清空为 ''
  await deletePhysicalFeixunMessages('秧秧', [
    { msgId: 'No.001', globalMsgId: 'g_1', isUser: true, senderName: '漂泊者', content: '重复的话', gameTime: '14:10' },
    { msgId: 'No.002', globalMsgId: 'g_2', isUser: false, senderName: '秧秧', content: '重复的话', gameTime: '14:11' },
    {
      msgId: 'No.004',
      globalMsgId: 'g_4',
      isUser: true,
      senderName: '漂泊者',
      content: '谢谢',
      gameTime: '14:15',
      replyTo: { msgId: 'No.002', senderName: '秧秧', content: '重复的话' },
    },
  ]);
  assert.equal(env.chatMessages[4].message, '');
  // 确保受损楼层的 stat_data 未被抹除
  assert.ok(env.chatMessages[4].data.stat_data);
});

test('5. proactive-reroll 在 enqueueTask 前 await 完物理清理与世界书同步；dissolveGroupChat 批量清理并同步世界书', async () => {
  // 5a. proactive-reroll
  env.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: { stat_data: makeBaseStatData() } },
    {
      message_id: 1,
      role: 'user',
      message: '<feixun_log player="漂泊者">\n[私聊|秧秧]\n[14:30] 秧秧: 主动来找你\n</feixun_log>',
      data: {
        is_feixun_record: true,
        is_consolidated: true,
        fx_owner_floor_id: 1,
        fx_records_map: {
          秧秧: [{ msgId: 'No.001', globalMsgId: 'g_pro_1', isUser: false, senderName: '秧秧', content: '主动来找你', gameTime: '14:30' }],
        },
      },
    },
  ];
  env.chatMessages[0].data.stat_data.角色.秧秧.对主角关系.好感度 = 51;
  env.chatVars.feixun_logs = {
    秧秧: [
      {
        msgId: 'No.001',
        globalMsgId: 'g_pro_1',
        isUser: false,
        senderName: '秧秧',
        content: '主动来找你',
        gameTime: '14:30',
        isProactive: true,
        isInjected: true,
        injectedFloorId: 1,
        relDelta: { fav: 1, trust: 0, intimacy: 0 },
      },
    ],
  };

  env.worldbooks.MainWB = [
    {
      uid: 1,
      name: '[chat_history]_wb-uid-test',
      enabled: true,
      strategy: { type: 'constant' },
      position: { type: 'at_depth', depth: 4, role: 'system' },
      content: '旧飞讯世界书记录',
    },
  ];
  // 暂停 queue 运行，确保断言能抓到入队瞬间清理是否已完成
  sharedQueue.isQueueRunning = true;
  await fxRerollProactiveMessage('秧秧', 'No.001');
  assert.equal(env.chatMessages[1].message, '', '入队前物理楼层应已抹除');
  assert.equal(env.chatMessages[1].data.is_feixun_record, true, 'MVU 回退写入最新楼层时不得擦除飞讯元数据');
  assert.equal(globalThis.Mvu.getMvuData({ message_id: -1 }).stat_data.角色.秧秧.对主角关系.好感度, 50, '入队前关系变动应已回退');
  assert.ok(env.wbUpdateCalls.length >= 1, '入队前 dispatchFeixunSync 应已同步世界书');
  assert.equal(env.worldbooks.MainWB.some((e) => e.name === '[chat_history]_wb-uid-test'), false);
  assert.equal(sharedQueue.generationQueue.length, 1);
  assert.equal(sharedQueue.generationQueue[0].type, 'proactive');

  // 5b. dissolveGroupChat 批量清理（单次 deletePhysicalFeixunMessages）并调用 dispatchFeixunSync
  resetEnv();
  setupGlobals();
  resetWorldbookSyncCache();
  sharedQueue.isQueueRunning = false;
  sharedQueue.generationQueue = [];

  env.chatVars.fx_groups = {
    group_squad: { name: '今州小队', members: ['秧秧', '炽霞'] },
  };
  env.chatVars.feixun_logs = {
    group_squad: [
      { msgId: 'No.001', globalMsgId: 'g_grp_1', isUser: true, senderName: '漂泊者', content: '群消息1', gameTime: '16:00', isInjected: true, injectedFloorId: 1 },
      { msgId: 'No.002', globalMsgId: 'g_grp_2', isUser: false, senderName: '秧秧', content: '群消息2', gameTime: '16:01', isInjected: true, injectedFloorId: 1 },
      { msgId: 'No.003', globalMsgId: 'g_grp_3', isUser: false, senderName: '炽霞', content: '群消息3', gameTime: '16:02', isInjected: true, injectedFloorId: 1 },
    ],
  };
  env.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: { stat_data: makeBaseStatData() } },
    {
      message_id: 1,
      role: 'user',
      message: '<feixun_log player="漂泊者">\n[群聊|今州小队|成员:秧秧,炽霞]\n[16:00] 漂泊者: 群消息1\n[16:01] 秧秧: 群消息2\n[16:02] 炽霞: 群消息3\n</feixun_log>',
      data: {
        is_feixun_record: true,
        is_consolidated: true,
        fx_owner_floor_id: 1,
        fx_records_map: {
          group_squad: clone(env.chatVars.feixun_logs.group_squad),
        },
      },
    },
  ];

  env.worldbooks.MainWB = [
    {
      uid: 2,
      name: '[chat_history]_wb-uid-test',
      enabled: true,
      strategy: { type: 'constant' },
      position: { type: 'at_depth', depth: 4, role: 'system' },
      content: '群聊世界书记录',
    },
  ];
  const okDissolve = await dissolveGroupChat('group_squad');
  assert.equal(okDissolve, true);
  assert.equal(env.setChatCalls.length, 1, 'dissolveGroupChat 应批量调用一次 deletePhysicalFeixunMessages（仅 1 次 setChatMessages）');
  assert.equal(env.chatMessages[1].message, '');
  assert.deepEqual(env.chatMessages[1].data.fx_records_map, {});
  assert.equal(env.chatVars.feixun_logs.group_squad, undefined);
  assert.equal(env.chatVars.fx_groups.group_squad, undefined);
  assert.ok(env.wbUpdateCalls.length >= 1, '解散群聊删除变量后应调用 dispatchFeixunSync');
  assert.equal(env.worldbooks.MainWB.some((e) => e.name === '[chat_history]_wb-uid-test'), false);
});

test('6. 跨健康/受损多楼层删条绝不误伤健康楼层，且支持多行空行、带冒号引用、戳一戳、状态变更红包转账与转账撤回', async () => {
  // 6a. 跨楼层：#2 受损楼层 [14:10] 秧秧: 嗯；#3 健康 owned 楼层也含 [14:10] 秧秧: 嗯 (g_keep_healthy)；#4 健康 owned 楼层含 g_del_healthy
  const damaged2 = '<feixun_log player="漂泊者">\n[私聊|秧秧]\n[14:10] 秧秧: 嗯\n</feixun_log>';
  const healthy3Text = '<feixun_log player="漂泊者">\n[私聊|秧秧]\n[14:10] 秧秧: 嗯\n</feixun_log>';
  const healthy4Text = '<feixun_log player="漂泊者">\n[私聊|秧秧]\n[14:15] 秧秧: 晚安\n</feixun_log>';
  env.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: { stat_data: makeBaseStatData() } },
    { message_id: 1, role: 'assistant', message: 'story', data: { stat_data: makeBaseStatData() } },
    { message_id: 2, role: 'user', message: damaged2, data: { stat_data: makeBaseStatData() } },
    {
      message_id: 3,
      role: 'user',
      message: healthy3Text,
      data: {
        is_feixun_record: true,
        is_consolidated: true,
        fx_owner_floor_id: 3,
        fx_records_map: {
          秧秧: [{ msgId: 'No.002', globalMsgId: 'g_keep_healthy', isUser: false, senderName: '秧秧', content: '嗯', gameTime: '14:10' }],
        },
      },
    },
    {
      message_id: 4,
      role: 'user',
      message: healthy4Text,
      data: {
        is_feixun_record: true,
        is_consolidated: true,
        fx_owner_floor_id: 4,
        fx_records_map: {
          秧秧: [{ msgId: 'No.003', globalMsgId: 'g_del_healthy', isUser: false, senderName: '秧秧', content: '晚安', gameTime: '14:15' }],
        },
      },
    },
  ];

  await deletePhysicalFeixunMessages('秧秧', [
    { msgId: 'No.001', globalMsgId: 'g_del_damaged', isUser: false, senderName: '秧秧', content: '嗯', gameTime: '14:10' },
    { msgId: 'No.003', globalMsgId: 'g_del_healthy', isUser: false, senderName: '秧秧', content: '晚安', gameTime: '14:15' },
  ]);

  assert.equal(env.chatMessages[4].message, '', '健康楼 #4 应被精准清空');
  assert.equal(env.chatMessages[3].message, healthy3Text, '健康楼 #3 虽有相同正文，绝不能退化为文本模糊修剪');
  assert.equal(env.chatMessages[3].data.fx_records_map.秧秧[0].globalMsgId, 'g_keep_healthy');
  assert.equal(env.chatMessages[2].message, '', '受损楼 #2 的 g_del_damaged 不得因 #4 命中而被误丢，应被修剪清空');

  // 6b. 受损楼层：多行空行消息、带 ": " 的引用表情/照片、多行引用、戳一戳、状态变更红包与转账
  const complexDamaged = [
    '<feixun_log player="漂泊者">',
    '[私聊|秧秧]',
    '[15:00] 秧秧: 第一段',
    '',
    '第二段',
    '[15:01] 漂泊者 (回复 No.001 秧秧「[表情: 秧秧-微笑]」): 哈哈',
    '[15:02] 漂泊者 (回复 No.002 秧秧「[照片: 海边]」): 好看',
    '[15:03] 系统: 你拍了拍秧秧',
    '[15:04] 漂泊者: [红包: 恭喜发财 | 拼手气 1000贝币/2份 | 待领取]',
    '[15:04] 系统: 红包情况（0/2 份）：暂无人领取；尚有 2 份待领取',
    '[15:05] 漂泊者: [转账: 500贝币 | 买奶茶 | 待收款]',
    '[15:06] 秧秧: 保留第一行',
    '',
    '保留第二行',
    '</feixun_log>',
  ].join('\n');

  env.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: { stat_data: makeBaseStatData() } },
    { message_id: 1, role: 'user', message: complexDamaged, data: {} },
  ];

  await deletePhysicalFeixunMessages('秧秧', [
    { msgId: 'No.001', globalMsgId: 'g_ml', isUser: false, senderName: '秧秧', content: '第一段\n\n第二段', gameTime: '15:00' },
    { msgId: 'No.002', globalMsgId: 'g_qe', isUser: true, senderName: '漂泊者', content: '哈哈', gameTime: '15:01', replyTo: { msgId: 'No.001', senderName: '秧秧', content: '[表情: 秧秧-微笑]' } },
    { msgId: 'No.003', globalMsgId: 'g_qp', isUser: true, senderName: '漂泊者', content: '好看', gameTime: '15:02', replyTo: { msgId: 'No.002', senderName: '秧秧', content: '[照片: 海边]' } },
    { msgId: 'No.004', globalMsgId: 'g_pk', type: 'poke', isUser: false, senderName: '系统', content: '你拍了拍秧秧', gameTime: '15:03' },
    { msgId: 'No.005', globalMsgId: 'g_rp', type: 'redpacket', isUser: true, senderName: '漂泊者', content: '[红包: 恭喜发财 | 拼手气 1000贝币/2份 | 已被领完]', gameTime: '15:04' },
    { msgId: 'No.006', globalMsgId: 'g_tx', type: 'transfer', isUser: true, senderName: '漂泊者', content: '[转账: 500贝币 | 买奶茶 | 已收款]', gameTime: '15:05' },
  ]);

  const survivingText = env.chatMessages[1].message;
  assert.ok(!survivingText.includes('第一段'));
  assert.ok(!survivingText.includes('哈哈'));
  assert.ok(!survivingText.includes('好看'));
  assert.ok(!survivingText.includes('拍了拍'));
  assert.ok(!survivingText.includes('恭喜发财'));
  assert.ok(!survivingText.includes('红包情况'));
  assert.ok(!survivingText.includes('买奶茶'));
  assert.ok(survivingText.includes('[15:06] 秧秧: 保留第一行\n\n保留第二行'), '保留的多行空行消息必须完整无损');

  // 6c. 受损群聊楼层解散：fx_groups 先删后仍可通过 groupName 修剪受损群聊记录；proactive-reroll 并发重入拦截
  resetEnv();
  setupGlobals();
  resetWorldbookSyncCache();
  env.chatVars.fx_groups = { group_damaged: { name: '残损群', members: ['秧秧'] } };
  env.chatVars.feixun_logs = {
    group_damaged: [
      { msgId: 'No.001', globalMsgId: 'g_dg_1', isUser: false, senderName: '秧秧', content: '群损消息', gameTime: '17:00', isInjected: false },
    ],
  };
  env.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: { stat_data: makeBaseStatData() } },
    {
      message_id: 1,
      role: 'user',
      message: '<feixun_log player="漂泊者">\n[群聊|残损群|成员:秧秧]\n[17:00] 秧秧: 群损消息\n</feixun_log>',
      data: { stat_data: makeBaseStatData() },
    },
  ];
  await dissolveGroupChat('group_damaged');
  assert.equal(env.chatMessages[1].message, '', '解散群聊时即使元数据已擦除且 fx_groups 已先删，仍应清理受损群聊楼层');

  // 6d. fxRerollProactiveMessage 并发重入防抖 + cancelOutgoingTransfer 走 updateVariablesWith 防复活
  const origLog6d = console.log;
  console.log = () => {};
  try {
  env.simulateArrayMergeInsert = true;
  env.chatVars.fx_summaries = {
    秧秧: [{ summaryId: 's1', endMsgId: 'No.001', content: 'summary' }],
  };
  env.chatVars.feixun_logs = {
    秧秧: [
      { msgId: 'No.001', globalMsgId: 'g_rr_1', isUser: false, senderName: '秧秧', content: '主动', gameTime: '18:00', isProactive: true },
      { msgId: 'No.002', globalMsgId: 'g_tx_out', type: 'transfer', isUser: true, senderName: '漂泊者', content: '[转账: 200贝币 | 路费 | 待收款]', gameTime: '18:01', transfer: { txId: 'tx_1', amount: 200, note: '路费', fromUser: true, status: 'pending' } },
    ],
  };
  let releaseRerollConfirm;
  let rerollConfirmCalls = 0;
  uiHooks.confirmDialog = () => {
    rerollConfirmCalls++;
    return new Promise((r) => {
      releaseRerollConfirm = r;
    });
  };
  sharedQueue.isQueueRunning = true;
  const r1 = fxRerollProactiveMessage('秧秧', 'No.001');
  const r2 = fxRerollProactiveMessage('秧秧', 'No.001');
  await r2;
  assert.equal(rerollConfirmCalls, 1, 'fxRerollProactiveMessage 并发重入必须拦截');
  releaseRerollConfirm(false);
  await r1;

  const cancelRes = await cancelOutgoingTransfer('秧秧', 'No.002');
  assert.equal(cancelRes.ok, true);
  assert.equal(env.chatVars.feixun_logs.秧秧.length, 1, 'cancelOutgoingTransfer 应走 updateVariablesWith 避免数组合并复活');
  } finally {
    console.log = origLog6d;
  }
});
