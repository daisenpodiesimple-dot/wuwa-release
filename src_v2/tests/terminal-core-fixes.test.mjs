import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CORE_DIR = path.resolve(__dirname, '../packages/terminal/core');

const mockEnv = {
  chatVars: {},
  globalVars: {},
  mvuData: null,
  confirmResult: true,
  failWalletWrite: false,
  deleteMode: 'ok',
  deleteCalls: [],
  setChatCalls: [],
  notifyCalls: [],
  worldbooks: { MainWB: [] },
  onReplaceMvuHook: null,
};

function clone(val) {
  return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
}

function resetMocks() {
  mockEnv.chatVars = {
    feixun_logs: {},
    fx_groups: {},
    fx_unread: {},
    fx_bounties: { items: [], notices: [], lastLocation: '', lastRegionId: 'huanglong', lastRefreshedAt: 0 },
    fx_summaries: {},
    fx_wallet_ledger: [],
    fx_wb_uid: 'wb-uid-1',
  };
  mockEnv.globalVars = {
    fx_global_config: {
      retain_raw_count: 10,
      hide_injected_text: false,
      inject_mode: 'chat',
      inject_depth: 4,
      mainline_linkage: { enabled: true, allow_ai_trigger: true, inline_card: true },
      proactive: { enabled: false, last_floor: 0 },
      moments: { auto_refresh: false, sync_to_mainline: false },
      forum: { auto_refresh: false, sync_to_mainline: false },
      bounty: { auto_refresh: false, sync_to_mainline: false },
    },
  };
  mockEnv.mvuData = {
    stat_data: {
      世界: { 当前时间: '新历624年 3月12日 周三 14:30' },
      玩家: { 贝币: 10000, _贝币账本: [], 物品栏: {}, 资产: {}, 是否是漂泊者: true },
      角色: {
        秧秧: { 联系方式: true, 对主角关系: { 好感度: 50, 信任度: 50, 亲密度: 10 } },
        炽霞: { 联系方式: true, 对主角关系: { 好感度: 40, 信任度: 40, 亲密度: 5 } },
      },
      剧情: { 剧情权重: 500, 是否为后日谈: true },
    },
  };
  mockEnv.chatMessages = [{ message_id: 0, role: 'system', message: 'opening', data: {} }];
  mockEnv.confirmResult = true;
  mockEnv.failWalletWrite = false;
  mockEnv.deleteMode = 'ok';
  mockEnv.deleteCalls = [];
  mockEnv.setChatCalls = [];
  mockEnv.notifyCalls = [];
  mockEnv.worldbooks = { MainWB: [] };
  mockEnv.onReplaceMvuHook = null;
}

globalThis.SillyTavern = { getContext: () => ({ name1: '漂泊者' }) };
globalThis.toastr = {
  info: (m) => mockEnv.notifyCalls.push(['info', m]),
  success: (m) => mockEnv.notifyCalls.push(['success', m]),
  warning: (m) => mockEnv.notifyCalls.push(['warning', m]),
  error: (m) => mockEnv.notifyCalls.push(['error', m]),
};
globalThis.confirm = () => mockEnv.confirmResult;
globalThis.generateRaw = async () => '<sms>谢谢老板</sms>';
globalThis.getVariables = (opts) => {
  if (opts?.type === 'chat') return mockEnv.chatVars;
  if (opts?.type === 'global') return mockEnv.globalVars;
  return clone(mockEnv.mvuData);
};
globalThis.insertOrAssignVariables = async (patch, opts) => {
  if (opts?.type === 'message') {
    if (mockEnv.failWalletWrite) throw new Error('simulated mvu write failure');
    if (patch.stat_data) mockEnv.mvuData = { stat_data: clone(patch.stat_data) };
    return;
  }
  const target = opts?.type === 'global' ? mockEnv.globalVars : mockEnv.chatVars;
  Object.assign(target, clone(patch));
};
globalThis.Mvu = {
  events: { VARIABLE_UPDATE_ENDED: 'mvu_var_update_ended' },
  getMvuData: () => clone(mockEnv.mvuData),
  replaceMvuData: async (next) => {
    if (mockEnv.failWalletWrite) throw new Error('simulated mvu write failure');
    mockEnv.mvuData = clone(next);
    if (typeof mockEnv.onReplaceMvuHook === 'function') await mockEnv.onReplaceMvuHook(next);
  },
};
globalThis.getLastMessageId = () => (mockEnv.chatMessages.length ? mockEnv.chatMessages[mockEnv.chatMessages.length - 1].message_id : -1);
globalThis.getChatMessages = (range) => {
  const arr = mockEnv.chatMessages;
  if (range === -1) return arr.length ? [arr[arr.length - 1]] : [];
  if (typeof range === 'number') {
    const hit = arr.find((m) => m.message_id === range);
    return hit ? [hit] : [];
  }
  const m = String(range || '').match(/^(\d+)-(\d+)$/);
  if (m) {
    const s = Number(m[1]), e = Number(m[2]);
    return arr.filter((x) => x.message_id >= s && x.message_id <= e);
  }
  return arr.slice();
};
globalThis.setChatMessages = async (items) => {
  mockEnv.setChatCalls.push(clone(items));
  for (const upd of items || []) {
    const hit = mockEnv.chatMessages.find((m) => m.message_id === upd.message_id);
    if (hit) {
      if (upd.data !== undefined) hit.data = clone(upd.data);
      if (upd.message !== undefined) hit.message = upd.message;
    }
  }
};
globalThis.createChatMessages = async (items) => {
  for (const it of items || []) {
    const nextId = (globalThis.getLastMessageId() || 0) + 1;
    mockEnv.chatMessages.push({ message_id: nextId, ...clone(it) });
  }
};
globalThis.deleteChatMessages = async (ids) => {
  mockEnv.deleteCalls.push([...ids]);
  if (mockEnv.deleteMode === 'throw') throw new Error('deleteChatMessages failed');
  if (mockEnv.deleteMode === 'false') return false;
  const delSet = new Set(ids);
  mockEnv.chatMessages = mockEnv.chatMessages.filter((m) => !delSet.has(m.message_id));
  return true;
};
globalThis.getCharWorldbookNames = () => ({ primary: 'MainWB', additional: [] });
globalThis.getWorldbookNames = () => ['MainWB'];
globalThis.updateWorldbookWith = async (wbName, updater) => {
  const cur = mockEnv.worldbooks[wbName] || [];
  mockEnv.worldbooks[wbName] = updater(cur) || cur;
};

const { sharedQueue, uiState, uiHooks } = await import('../packages/terminal/core/state.js');
const { fxIsOwnedFeixunFloor, extractFloorRecordsMap, mergeAdjacentFeixunFloors } = await import('../packages/terminal/core/physical-floor-merge.js');
const { formatConsolidatedRecordsText } = await import('../packages/terminal/core/physical-sync.js');
const { createIncomingTransfer, settleIncomingTransfer } = await import('../packages/terminal/core/transfer-engine.js');
const { claimBountyReward } = await import('../packages/terminal/core/bounty-engine.js');
const { claimIncomingRedPacket, refundRedPacketRemainder } = await import('../packages/terminal/core/redpacket-engine.js');
const { importMainlineMessages, reconcileMainlineWindow, readMainlineContextForPrompt } = await import('../packages/terminal/core/mainline-sync-store.js');
const { fxEditMessage } = await import('../packages/terminal/core/send-delete.js');

function clearTaskQueue() {
  for (const t of sharedQueue.generationQueue || []) t._cancelled = true;
  sharedQueue.generationQueue = [];
  sharedQueue.isQueueRunning = false;
}

beforeEach(() => {
  resetMocks();
  clearTaskQueue();
  sharedQueue.isSyncing = false;
  sharedQueue.isMainGenerating = false;
  sharedQueue.firedMainlineHashes = [];
  sharedQueue.pendingLogs = {};
  sharedQueue.quietPending = {};
  sharedQueue.wbSyncSigs = {};
  uiState.currentChatChar = null;
  uiState.activeOverlayView = null;
  uiHooks.showBallNotify = () => {};
  uiHooks.renderChatMessages = () => {};
  uiHooks.buildContactList = () => {};
  uiHooks.updateFloatingBallBadge = () => {};
  uiHooks.updateChatRelBarUI = () => {};
  uiHooks.restoreDraftFromMessages = () => {};
  uiHooks.updateSendButtonIcon = () => {};
  uiHooks.renderBountyView = () => {};
  uiHooks.updateDiscoverBadge = () => {};
  uiHooks.renderCheckpointsMonitor = () => {};
  uiHooks.isPanelVisible = () => false;
});

afterEach(() => {
  clearTaskQueue();
});

test('physical-floor-merge: does not reverse-import physical-sync and merges/dedups adjacent floors', async () => {
  const src = fs.readFileSync(path.join(CORE_DIR, 'physical-floor-merge.js'), 'utf8');
  assert.equal(src.includes('physical-sync'), false);
  assert.ok(src.split(/\r?\n/).length <= 150);

  assert.equal(fxIsOwnedFeixunFloor({ message_id: 0, role: 'user', data: { is_feixun_record: true } }), false);
  assert.equal(fxIsOwnedFeixunFloor({ message_id: 2, role: 'assistant', data: { is_feixun_record: true } }), false);
  assert.equal(fxIsOwnedFeixunFloor({ message_id: 2, role: 'user', data: { is_feixun_record: true } }), true);

  assert.deepEqual(extractFloorRecordsMap({ data: { is_consolidated: true, fx_records_map: { 秧秧: [{ globalMsgId: 'g1' }], 空频道: [] } } }), {
    秧秧: [{ globalMsgId: 'g1' }],
  });
  assert.deepEqual(extractFloorRecordsMap({ data: { fx_char: '炽霞', fx_records: [{ globalMsgId: 'g2' }] } }), {
    炽霞: [{ globalMsgId: 'g2' }],
  });
  assert.deepEqual(extractFloorRecordsMap(null), {});

  mockEnv.chatVars.feixun_logs = {
    秧秧: [
      { msgId: 'No.001', globalMsgId: 'g1', isInjected: true, injectedFloorId: 2, isUser: false, senderName: '秧秧', content: '早安', gameTime: '14:00' },
      { msgId: 'No.002', globalMsgId: 'g2', isInjected: true, injectedFloorId: 3, isUser: true, senderName: '漂泊者', content: '早呀', gameTime: '14:01' },
    ],
  };
  mockEnv.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: {} },
    { message_id: 1, role: 'assistant', message: 'story', data: {} },
    {
      message_id: 2, role: 'user', message: 'old-1',
      data: { is_feixun_record: true, is_consolidated: true, fx_owner_floor_id: 2, fx_records_map: { 秧秧: [{ globalMsgId: 'g1', isUser: false, senderName: '秧秧', content: '早安', gameTime: '14:00' }] } },
    },
    {
      message_id: 3, role: 'user', message: 'old-2',
      data: {
        is_feixun_record: true, fx_char: '秧秧',
        fx_records: [
          { globalMsgId: 'g1', isUser: false, senderName: '秧秧', content: '早安', gameTime: '14:00' },
          { globalMsgId: 'g2', isUser: true, senderName: '漂泊者', content: '早呀', gameTime: '14:01' },
        ],
      },
    },
  ];

  await mergeAdjacentFeixunFloors({ role: 'all', hide_state: 'all', include_swipes: false }, formatConsolidatedRecordsText);

  assert.deepEqual(mockEnv.deleteCalls, [[3]]);
  assert.equal(mockEnv.chatMessages.length, 3);
  const anchor = mockEnv.chatMessages.find((m) => m.message_id === 2);
  assert.equal(anchor.data.is_consolidated, true);
  assert.equal(anchor.data.fx_owner_floor_id, 2);
  assert.equal(anchor.data.fx_records_map['秧秧'].length, 2);
  assert.ok(anchor.message.includes('<feixun_log'));
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'][1].injectedFloorId, 2);
});

test('physical-floor-merge: degrades redundant floors when deleteChatMessages throws and respects hide_injected_text', async () => {
  mockEnv.globalVars.fx_global_config.hide_injected_text = true;
  mockEnv.deleteMode = 'throw';
  mockEnv.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: {} },
    { message_id: 1, role: 'user', message: 'a', data: { is_feixun_record: true, is_consolidated: true, fx_records_map: { 秧秧: [{ globalMsgId: 'g1', content: 'hi' }] } } },
    { message_id: 2, role: 'user', message: 'b', data: { is_feixun_record: true, is_consolidated: true, fx_owner_floor_id: 2, fx_records_map: { 秧秧: [{ globalMsgId: 'g2', content: 'yo' }] } } },
  ];

  await mergeAdjacentFeixunFloors({ role: 'all', hide_state: 'all', include_swipes: false }, formatConsolidatedRecordsText);

  const floor1 = mockEnv.chatMessages.find((m) => m.message_id === 1);
  const floor2 = mockEnv.chatMessages.find((m) => m.message_id === 2);
  assert.equal(floor1.message, '');
  assert.equal(floor1.data.fx_records_map['秧秧'].length, 2);
  assert.equal(floor2.data.is_feixun_record, false);
  assert.equal(floor2.message, '');
  assert.equal(floor2.data.fx_records_map, undefined);
  assert.equal(floor2.data.is_consolidated, undefined);
});

test('transfer-engine: amt ReferenceError fix, wallet failure safety, concurrent guard and rollback on status drift', async () => {
  let notifiedBody = '';
  uiHooks.showBallNotify = (info) => { notifiedBody = info?.body || ''; };

  const created = await createIncomingTransfer('秧秧', 2500, '买奶茶', { source: 'feixun' });
  assert.ok(created);
  assert.match(notifiedBody, /2,500/);

  // Wallet failure must keep status pending without notice
  mockEnv.failWalletWrite = true;
  const failRes = await settleIncomingTransfer('秧秧', created.msgId, 'accept');
  assert.equal(failRes.ok, false);
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'][0].transfer.status, 'pending');
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'].length, 1);

  // Concurrent calls block double credit
  mockEnv.failWalletWrite = false;
  const [r1, r2] = await Promise.all([
    settleIncomingTransfer('秧秧', created.msgId, 'accept'),
    settleIncomingTransfer('秧秧', created.msgId, 'accept'),
  ]);
  assert.equal([r1, r2].filter((r) => r.ok).length, 1);
  assert.equal([r1, r2].filter((r) => !r.ok).length, 1);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 12500);
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'].filter((m) => m.type === 'poke').length, 1);

  // Status drift after wallet credit must roll back credited shell credits
  const tx2 = await createIncomingTransfer('炽霞', 1000, '测试漂移', { source: 'feixun' });
  mockEnv.onReplaceMvuHook = () => {
    mockEnv.onReplaceMvuHook = null;
    mockEnv.chatVars.feixun_logs['炽霞'][0].transfer.status = 'refunded';
  };
  const driftRes = await settleIncomingTransfer('炽霞', tx2.msgId, 'accept');
  assert.equal(driftRes.ok, false);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 12500);
});

test('bounty-engine: claimBountyReward prevents concurrent double-claim and leaves state unchanged on wallet failure', async () => {
  mockEnv.chatVars.fx_bounties.items = [
    {
      id: 'JZ-101', title: '巡逻清理', issuerName: '秧秧', reward: 3000, status: 'ready_to_claim',
      alreadyPaidInMainline: false,
      bonusItems: [{ target: 'inventory', name: '夜息香', category: '材料', qty: 2, desc: '草药' }],
      bonusGranted: false,
    },
    {
      id: 'JZ-102', title: '已直付委托', issuerName: '炽霞', reward: 1500, status: 'ready_to_claim',
      alreadyPaidInMainline: true, bonusItems: [], bonusGranted: false,
    },
  ];

  mockEnv.failWalletWrite = true;
  assert.equal(await claimBountyReward('JZ-101'), false);
  assert.equal(mockEnv.chatVars.fx_bounties.items[0].status, 'ready_to_claim');
  assert.equal(mockEnv.mvuData.stat_data['玩家']['物品栏']['夜息香'], undefined);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 10000);

  mockEnv.failWalletWrite = false;
  const [c1, c2] = await Promise.all([claimBountyReward('JZ-101'), claimBountyReward('JZ-101')]);
  assert.equal([c1, c2].filter(Boolean).length, 1);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 13000);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['物品栏']['夜息香']['数量'], 2);
  assert.equal(mockEnv.chatVars.fx_bounties.items[0].status, 'completed');

  assert.equal(await claimBountyReward('JZ-102'), true);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 13000);
  assert.equal(mockEnv.chatVars.fx_bounties.items[1].status, 'completed');
});

test('redpacket-engine: rolls back refund and claim completely when applyWalletTransaction fails and blocks concurrency', async () => {
  const groupId = 'group_1';
  mockEnv.chatVars.fx_groups[groupId] = { groupId, name: '测试群', members: ['漂泊者', '秧秧'] };
  const origTag = '[红包: 恭喜发财 | 拼手气 500贝币/2份 | 待领取]';
  mockEnv.chatVars.feixun_logs[groupId] = [
    {
      msgId: 'No.001', globalMsgId: 'rp_msg_1', type: 'redpacket', isUser: true, content: origTag,
      redpacket: {
        rpId: 'rp_1', senderKey: '__USER__', senderName: '漂泊者', fromUser: true,
        total: 500, count: 2, mode: 'lucky', note: '恭喜发财', status: 'open',
        slots: [200, 300], claims: [], pendingSchedule: [], screenPending: false, screenFailed: false, reacted: false,
      },
    },
  ];

  // Refund failure rollback
  mockEnv.failWalletWrite = true;
  assert.equal(await refundRedPacketRemainder(groupId, 'rp_1'), false);
  const afterRefundFail = mockEnv.chatVars.feixun_logs[groupId][0];
  assert.deepEqual(afterRefundFail.redpacket.slots, [200, 300]);
  assert.equal(afterRefundFail.redpacket.status, 'open');
  assert.equal(afterRefundFail.redpacket.refundedAmount, undefined);
  assert.equal(afterRefundFail.content, origTag);
  assert.equal(mockEnv.chatVars.feixun_logs[groupId].length, 1);

  // Claim failure rollback
  const claimFailRes = await claimIncomingRedPacket(groupId, 'No.001');
  assert.equal(claimFailRes.ok, false);
  const afterClaimFail = mockEnv.chatVars.feixun_logs[groupId][0];
  assert.deepEqual(afterClaimFail.redpacket.slots, [200, 300]);
  assert.equal(afterClaimFail.redpacket.claims.length, 0);
  assert.equal(afterClaimFail.redpacket.status, 'open');
  assert.equal(afterClaimFail.content, origTag);
  assert.equal(mockEnv.chatVars.feixun_logs[groupId].length, 1);

  // Concurrent claim succeeds once
  mockEnv.failWalletWrite = false;
  const [k1, k2] = await Promise.all([claimIncomingRedPacket(groupId, 'No.001'), claimIncomingRedPacket(groupId, 'No.001')]);
  const oks = [k1, k2].filter((x) => x.ok);
  assert.equal(oks.length, 1);
  assert.equal(oks[0].amount, 200);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 10200);

  // Concurrent refund of remaining 300 succeeds once
  const [rf1, rf2] = await Promise.all([refundRedPacketRemainder(groupId, 'rp_1'), refundRedPacketRemainder(groupId, 'rp_1')]);
  assert.equal([rf1, rf2].filter(Boolean).length, 1);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 10500);
});

test('mainline-sync-store & coordinator: inject_mode works and excludeEnsureFloorId avoids double import', async () => {
  mockEnv.chatVars.feixun_logs['秧秧'] = [
    { msgId: 'No.001', globalMsgId: 'bg1', isInjected: false, source: 'feixun', type: 'text', senderName: '秧秧', content: '待同步消息', gameTime: '14:10', timestamp: 1000 },
  ];
  mockEnv.globalVars.fx_global_config.inject_mode = 'chat';
  assert.match(readMainlineContextForPrompt(), /近期尚未同步入楼层的飞讯新消息/);
  mockEnv.globalVars.fx_global_config.inject_mode = 'worldbook';
  assert.equal(readMainlineContextForPrompt().includes('近期尚未同步入楼层的飞讯新消息'), false);

  mockEnv.globalVars.fx_global_config.inject_mode = 'both';
  await importMainlineMessages([
    { threadKey: '秧秧', fromChar: '秧秧', isUser: false, senderName: '秧秧', content: '正文中消息', floorId: 1, hash: 'h_main_1', gameTime: '14:12' },
  ]);
  assert.ok(mockEnv.worldbooks.MainWB.some((e) => String(e.name).startsWith('[chat_history]_')));

  mockEnv.chatVars.feixun_logs['秧秧'] = [
    { msgId: 'No.001', globalMsgId: 'stale_1', source: 'main', sourceFloor: 1, sourceHash: 'h_stale', isUser: false, senderName: '秧秧', content: '旧内容' },
  ];
  mockEnv.chatVars.fx_unread = { 秧秧: 1 };
  mockEnv.chatVars.fx_bounties.items = [{ id: 'JZ-201', status: 'ready_to_claim', doneFloorId: 1, completedNote: 'ok' }];
  mockEnv.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: {} },
    {
      message_id: 1, role: 'assistant',
      message: '<fx_msg from="秧秧" to="漂泊者">新内容</fx_msg><fx_transfer from="秧秧" amount="500" note="压岁"/><fx_forum_seed topic="今州新菜" forum="jinzhou"/>',
      data: {},
    },
  ];

  await reconcileMainlineWindow(14, { excludeEnsureFloorId: 1 });
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'].length, 0);
  assert.equal(mockEnv.chatVars.fx_unread['秧秧'], 0);
  assert.equal(mockEnv.chatVars.fx_bounties.items[0].status, 'active');
  assert.equal((mockEnv.chatVars.fx_forum?.pendingSeeds || []).length, 0);

  const coordSrc = fs.readFileSync(path.join(CORE_DIR, 'mainline-coordinator.js'), 'utf8');
  assert.match(coordSrc, /await reconcileMainlineWindow\(14,\s*\{\s*excludeEnsureFloorId:\s*latestId\s*\}\)/);
});

test('send-delete: fxEditMessage awaits cleanup/rollback before resolving and prevents concurrent re-entry', async () => {
  let slowResolve;
  const origSetChat = globalThis.setChatMessages;
  globalThis.setChatMessages = async (items) => {
    await new Promise((r) => { slowResolve = r; });
    await origSetChat(items);
  };

  mockEnv.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: {} },
    {
      message_id: 1, role: 'user', message: '<feixun_log>...</feixun_log>',
      data: {
        is_feixun_record: true, is_consolidated: true, fx_owner_floor_id: 1,
        fx_records_map: { 秧秧: [{ globalMsgId: 'g_u1', content: '你好' }, { globalMsgId: 'g_a1', content: '你好呀' }] },
      },
    },
  ];
  mockEnv.chatVars.feixun_logs = {
    秧秧: [
      { msgId: 'No.001', globalMsgId: 'g_u1', isUser: true, senderName: '漂泊者', content: '你好', type: 'text', isInjected: true, injectedFloorId: 1 },
      { msgId: 'No.002', globalMsgId: 'g_a1', isUser: false, senderName: '秧秧', content: '你好呀', type: 'text', isInjected: true, injectedFloorId: 1, relDelta: { fav: 1, trust: 0, intimacy: 0 } },
    ],
  };
  mockEnv.mvuData.stat_data['角色']['秧秧']['对主角关系']['好感度'] = 51;

  let confirmCalls = 0;
  globalThis.confirm = () => { confirmCalls++; return true; };

  const p1 = fxEditMessage('秧秧', 'No.001');
  const p2 = fxEditMessage('秧秧', 'No.001');
  await p2;
  assert.equal(confirmCalls, 1);

  for (let i = 0; i < 20 && !slowResolve; i++) await new Promise((r) => setTimeout(r, 10));
  slowResolve();
  await p1;

  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'].length, 0);
  assert.equal(mockEnv.mvuData.stat_data['角色']['秧秧']['对主角关系']['好感度'], 50);
  assert.deepEqual(mockEnv.chatMessages[1].data.fx_records_map, {});
  globalThis.setChatMessages = origSetChat;
});
