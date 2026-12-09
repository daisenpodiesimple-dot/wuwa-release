import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const origConsole = { log: console.log, info: console.info, debug: console.debug };
const mockEnv = { chatVars: {}, globalVars: {}, mvuData: null, notifyCalls: [], logCalls: [] };

function resetMocks() {
  mockEnv.chatVars = {
    feixun_logs: {}, fx_groups: {}, fx_unread: {}, fx_summaries: {}, fx_unavailable_chars: {},
  };
  mockEnv.globalVars = {
    fx_global_config: {
      retain_raw_count: 10, private_msg_count_max: 2, group_msg_count_max: 2, msg_count_min: 1,
      bounty: { auto_refresh: false, sync_to_mainline: true },
    },
  };
  mockEnv.mvuData = {
    stat_data: {
      世界: { 当前时间: '新历624年 3月12日 周三 14:30' },
      玩家: { 贝币: 10000, 是否是漂泊者: true },
      角色: { 守岸人: { 联系方式: true, 对主角关系: { 好感度: 60, 信任度: 60, 亲密度: 20 } } },
      剧情: { 剧情权重: 500, 是否为后日谈: true },
    },
  };
  mockEnv.notifyCalls = [];
  mockEnv.logCalls = [];
}

globalThis.SillyTavern = { getContext: () => ({ name1: '漂泊者' }) };
globalThis.toastr = {
  info: (m) => mockEnv.notifyCalls.push(['info', m]),
  success: (m) => mockEnv.notifyCalls.push(['success', m]),
  warning: (m) => mockEnv.notifyCalls.push(['warning', m]),
  error: (m) => mockEnv.notifyCalls.push(['error', m]),
};
globalThis.getVariables = (opts) => (
  opts?.type === 'chat' ? mockEnv.chatVars : opts?.type === 'global' ? mockEnv.globalVars : clone(mockEnv.mvuData)
);
globalThis.insertOrAssignVariables = async (patch, opts) => {
  if (opts?.type === 'message') {
    if (patch?.stat_data) mockEnv.mvuData = { stat_data: clone(patch.stat_data) };
    return;
  }
  Object.assign(opts?.type === 'global' ? mockEnv.globalVars : mockEnv.chatVars, clone(patch));
};
globalThis.Mvu = {
  events: { VARIABLE_UPDATE_ENDED: 'mvu_var_update_ended' },
  getMvuData: () => clone(mockEnv.mvuData),
  replaceMvuData: async (next) => { mockEnv.mvuData = clone(next); },
};
globalThis.getLastMessageId = () => 0;
globalThis.getChatMessages = () => [{ message_id: 0, role: 'system', message: 'opening', data: {} }];
globalThis.getCharWorldbookNames = () => ({ primary: 'MainWB', additional: [] });
globalThis.getWorldbookNames = () => ['MainWB'];
globalThis.updateWorldbookWith = async () => {};

// Isolate stdout console methods from Node --test child-v8 IPC framing on process.stdout
const captureStdoutLog = (...args) => mockEnv.logCalls.push(args.map(String).join(' '));
Object.assign(console, { log: captureStdoutLog, info: captureStdoutLog, debug: captureStdoutLog });

const { sharedQueue, uiHooks, withStoreLock } = await import('../packages/terminal/core/state.js');
const { clearTaskRuntimeState } = await import('../packages/terminal/core/services/task-runner.js');
const { handleSendMessageBatch } = await import('../packages/terminal/core/send-engine.js');
const { getFeixunLogs } = await import('../packages/terminal/core/storage-config.js');
const { getBountyConfig, saveBountyConfig } = await import('../packages/terminal/core/bounty-store.js');

function resetQueueState() {
  for (const t of sharedQueue.generationQueue || []) t._cancelled = true;
  sharedQueue.generationQueue = [];
  sharedQueue.isQueueRunning = false;
  sharedQueue.activeTaskId = null;
  sharedQueue.pendingLogs = {};
  sharedQueue.quietPending = {};
}

beforeEach(() => {
  resetMocks();
  resetQueueState();
  clearTaskRuntimeState({ clearHandlers: false });
  Object.assign(uiHooks, {
    updateGlobalBannerUI: () => {}, renderChatMessages: () => {},
    updateFloatingBallBadge: () => {}, syncTypingBubbleUI: () => {},
  });
});

after(async () => {
  await withStoreLock(() => {});
  resetQueueState();
  clearTaskRuntimeState({ clearHandlers: false });
  Object.assign(console, origConsole);
});

test('send-engine: handleSendMessageBatch 私聊批发送正常入队 private 任务且不抛 ReferenceError', async () => {
  // 置位运行标记以拦截 startQueueProcessor 抢先消费，直接检验入队任务结构
  sharedQueue.isQueueRunning = true;
  const parts = [
    { type: 'photo', content: '[图片: 黑海岸暮色]', photo: { id: 'p_1', desc: '黑海岸暮色' } },
    { type: 'location', content: '[位置: 泰缇斯枢纽]', location: { place: '泰缇斯枢纽' } },
  ];

  await handleSendMessageBatch('守岸人', parts);

  assert.equal(sharedQueue.generationQueue.length, 1);
  const task = sharedQueue.generationQueue[0];
  assert.equal(task.type, 'private');
  assert.equal(task.charKey, '守岸人');
  assert.equal(task.payload.charKey, '守岸人');
  assert.equal(task.payload.userName, '漂泊者');
  assert.equal(task.payload.batchIds.length, 2);

  await withStoreLock(() => {});
  const logs = getFeixunLogs()['守岸人'] || [];
  assert.equal(logs.length, 2);
  assert.equal(logs[0].type, 'photo');
  assert.equal(logs[1].type, 'location');
});

test('bounty-store: saveBountyConfig 在落盘前通过 normalizeBountyConfig 归一化并夹紧越界参数', async () => {
  const saved = await saveBountyConfig({
    bounties_per_refresh: 99,
    max_active_bounties: 0,
    ref_char_count: -5,
    floor_gap: 1,
    probability: 500,
    sync_depth: 99,
    auto_refresh: 'yes',
    allow_future_spoiler: false,
  });

  const expected = {
    bounties_per_refresh: 6,
    max_active_bounties: 1,
    ref_char_count: 0,
    allow_future_spoiler: false,
    auto_refresh: false,
    floor_gap: 3,
    probability: 100,
    auto_notify: true,
    sync_to_mainline: true,
    sync_depth: 20,
  };
  assert.deepEqual(saved, expected);
  assert.deepEqual(mockEnv.globalVars.fx_global_config.bounty, expected);
  assert.deepEqual(getBountyConfig(), expected);

  // 既有脏值与局部补丁负越界同步被夹紧
  mockEnv.globalVars.fx_global_config.bounty.floor_gap = 999;
  const patched = await saveBountyConfig({ sync_depth: -3, bounties_per_refresh: 0 });
  assert.equal(patched.floor_gap, 20);
  assert.equal(patched.sync_depth, 0);
  assert.equal(patched.bounties_per_refresh, 1);
  assert.equal(mockEnv.globalVars.fx_global_config.bounty.floor_gap, 20);
  assert.equal(mockEnv.globalVars.fx_global_config.bounty.sync_depth, 0);
});
