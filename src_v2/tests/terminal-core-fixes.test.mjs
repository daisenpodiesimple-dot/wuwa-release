import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const CORE_DIR = path.resolve(__dirname, '../packages/terminal/core');

const mockEnv = {
  chatVars: {}, globalVars: {}, mvuData: null, confirmResult: true, failWalletWrite: false, failMvuIf: null,
  failChatBountyWrite: false, deleteMode: 'ok', deleteCalls: [], setChatCalls: [], createChatCalls: [], notifyCalls: [],
  worldbooks: { MainWB: [] }, onReplaceMvuHook: null,
};

function clone(val) {
  return val === undefined ? undefined : JSON.parse(JSON.stringify(val));
}

function resetMocks() {
  mockEnv.chatVars = {
    feixun_logs: {}, fx_groups: {}, fx_unread: {}, fx_summaries: {}, fx_wallet_ledger: [], fx_wb_uid: 'wb-uid-1',
    fx_bounties: { items: [], notices: [], lastLocation: '', lastRegionId: 'huanglong', lastRefreshedAt: 0 },
  };
  mockEnv.globalVars = {
    fx_global_config: {
      retain_raw_count: 10, hide_injected_text: false, inject_mode: 'chat', inject_depth: 4,
      mainline_linkage: { enabled: true, allow_ai_trigger: true, inline_card: true },
      proactive: { enabled: false, last_floor: 0 }, moments: { auto_refresh: false, sync_to_mainline: false },
      forum: { auto_refresh: false, sync_to_mainline: false }, bounty: { auto_refresh: false, sync_to_mainline: false },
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
  mockEnv.confirmResult = true; mockEnv.failWalletWrite = false; mockEnv.failMvuIf = null; mockEnv.failChatBountyWrite = false;
  mockEnv.deleteMode = 'ok'; mockEnv.deleteCalls = []; mockEnv.setChatCalls = []; mockEnv.createChatCalls = []; mockEnv.notifyCalls = [];
  mockEnv.worldbooks = { MainWB: [] }; mockEnv.onReplaceMvuHook = null;
}

globalThis.SillyTavern = { getContext: () => ({ name1: '漂泊者' }) };
globalThis.toastr = {
  info: (m) => mockEnv.notifyCalls.push(['info', m]), success: (m) => mockEnv.notifyCalls.push(['success', m]),
  warning: (m) => mockEnv.notifyCalls.push(['warning', m]), error: (m) => mockEnv.notifyCalls.push(['error', m]),
};
globalThis.confirm = () => mockEnv.confirmResult;
globalThis.generateRaw = async () => '<sms>谢谢老板</sms>';
globalThis.getVariables = (opts) => (opts?.type === 'chat' ? mockEnv.chatVars : opts?.type === 'global' ? mockEnv.globalVars : clone(mockEnv.mvuData));
globalThis.insertOrAssignVariables = async (patch, opts) => {
  if (opts?.type === 'message') {
    if (mockEnv.failWalletWrite || (typeof mockEnv.failMvuIf === 'function' && mockEnv.failMvuIf(patch))) throw new Error('simulated mvu write failure');
    if (patch.stat_data) mockEnv.mvuData = { stat_data: clone(patch.stat_data) };
    return;
  }
  if (opts?.type !== 'global' && mockEnv.failChatBountyWrite && patch?.fx_bounties) throw new Error('simulated chat bounty write failure');
  Object.assign(opts?.type === 'global' ? mockEnv.globalVars : mockEnv.chatVars, clone(patch));
};
const defaultGetMvuData = () => clone(mockEnv.mvuData);
globalThis.Mvu = {
  events: { VARIABLE_UPDATE_ENDED: 'mvu_var_update_ended' },
  getMvuData: defaultGetMvuData,
  replaceMvuData: async (next) => {
    if (typeof mockEnv.onReplaceMvuHook === 'function') await mockEnv.onReplaceMvuHook(next);
    if (mockEnv.failWalletWrite || (typeof mockEnv.failMvuIf === 'function' && mockEnv.failMvuIf(next))) {
      throw new Error('simulated mvu write failure');
    }
    mockEnv.mvuData = clone(next);
  },
};
globalThis.getLastMessageId = () => (mockEnv.chatMessages.length ? mockEnv.chatMessages[mockEnv.chatMessages.length - 1].message_id : -1);
globalThis.getChatMessages = (range) => {
  const arr = mockEnv.chatMessages;
  if (range === -1) return arr.length ? [arr[arr.length - 1]] : [];
  if (typeof range === 'number') { const hit = arr.find((m) => m.message_id === range); return hit ? [hit] : []; }
  const m = String(range || '').match(/^(\d+)-(\d+)$/);
  if (m) { const s = Number(m[1]), e = Number(m[2]); return arr.filter((x) => x.message_id >= s && x.message_id <= e); }
  return arr.slice();
};
globalThis.setChatMessages = async (items) => {
  mockEnv.setChatCalls.push(clone(items));
  for (const upd of items || []) {
    const hit = mockEnv.chatMessages.find((m) => m.message_id === upd.message_id);
    if (hit) { if (upd.data !== undefined) hit.data = clone(upd.data); if (upd.message !== undefined) hit.message = upd.message; }
  }
};
globalThis.createChatMessages = async (items, opts) => {
  mockEnv.createChatCalls.push({ items: clone(items), opts: clone(opts) });
  const created = (items || []).map((it) => ({ message_id: 0, ...clone(it) }));
  const insertBefore = opts?.insert_before;
  if (typeof insertBefore === 'number' && insertBefore >= 0 && insertBefore < mockEnv.chatMessages.length) {
    mockEnv.chatMessages.splice(insertBefore, 0, ...created);
    mockEnv.chatMessages.forEach((m, idx) => { m.message_id = idx; });
  } else {
    for (const it of created) {
      it.message_id = (globalThis.getLastMessageId() >= 0 ? globalThis.getLastMessageId() + 1 : 0);
      mockEnv.chatMessages.push(it);
    }
  }
};
globalThis.deleteChatMessages = async (ids) => {
  mockEnv.deleteCalls.push([...ids]);
  if (mockEnv.deleteMode === 'throw') throw new Error('deleteChatMessages failed');
  if (mockEnv.deleteMode === 'false') return false;
  if (mockEnv.deleteMode === 'null') return null;
  if (mockEnv.deleteMode === 'ok_false') return { ok: false };
  const delSet = new Set(ids);
  const kept = mockEnv.chatMessages.filter((m) => !delSet.has(m.message_id));
  mockEnv.chatMessages = mockEnv.deleteMode === 'reindex' ? kept.map((m, idx) => ({ ...m, message_id: idx })) : kept;
  return true;
};
globalThis.getCharWorldbookNames = () => ({ primary: 'MainWB', additional: [] });
globalThis.getWorldbookNames = () => ['MainWB'];
globalThis.updateWorldbookWith = async (wbName, updater) => { mockEnv.worldbooks[wbName] = updater(mockEnv.worldbooks[wbName] || []) || (mockEnv.worldbooks[wbName] || []); };

const { sharedQueue, uiState, uiHooks } = await import('../packages/terminal/core/state.js');
const { fxIsOwnedFeixunFloor, extractFloorRecordsMap, mergeAdjacentFeixunFloors, resolveFeixunInjectionTarget } = await import('../packages/terminal/core/physical-floor-merge.js');
const { formatConsolidatedRecordsText, cleanDirtyFeixunData, syncAllPendingFeixunRecords } = await import('../packages/terminal/core/physical-sync.js');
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
  globalThis.Mvu.getMvuData = defaultGetMvuData;
  globalThis.confirm = () => mockEnv.confirmResult;
  clearTaskQueue();
  Object.assign(sharedQueue, {
    isSyncing: false, pendingPhysicalResync: false, pendingPhysicalSyncAfterMainGen: false,
    isMainGenerating: false, firedMainlineHashes: [], pendingLogs: {}, quietPending: {}, wbSyncSigs: {},
  });
  uiState.currentChatChar = null;
  uiState.activeOverlayView = null;
  Object.assign(uiHooks, {
    showBallNotify: () => {}, renderChatMessages: () => {}, buildContactList: () => {},
    updateFloatingBallBadge: () => {}, updateChatRelBarUI: () => {}, restoreDraftFromMessages: () => {},
    updateSendButtonIcon: () => {}, renderBountyView: () => {}, updateDiscoverBadge: () => {},
    renderCheckpointsMonitor: () => {}, isPanelVisible: () => false, confirmDialog: undefined,
  });
});

afterEach(clearTaskQueue);

test('physical-floor-merge: merges older into newer, deletes only older [2] keeping [3], migrates stat_data, and has <= 500 lines', async () => {
  const src = fs.readFileSync(path.join(CORE_DIR, 'physical-floor-merge.js'), 'utf8');
  assert.equal(src.includes('physical-sync'), false);
  assert.ok(src.split(/\r?\n/).length <= 500);

  assert.equal(fxIsOwnedFeixunFloor({ message_id: 0, role: 'user', data: { is_feixun_record: true } }), false);
  assert.equal(fxIsOwnedFeixunFloor({ message_id: 2, role: 'assistant', data: { is_feixun_record: true } }), false);
  assert.equal(fxIsOwnedFeixunFloor({ message_id: 2, role: 'user', data: { is_feixun_record: true } }), true);

  assert.deepEqual(extractFloorRecordsMap({ data: { is_consolidated: true, fx_records_map: { 秧秧: [{ globalMsgId: 'g1' }], 空频道: [] } } }), { 秧秧: [{ globalMsgId: 'g1' }] });
  assert.deepEqual(extractFloorRecordsMap({ data: { fx_char: '炽霞', fx_records: [{ globalMsgId: 'g2' }] } }), { 炽霞: [{ globalMsgId: 'g2' }] });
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
      data: {
        is_feixun_record: true, is_consolidated: true, fx_owner_floor_id: 2,
        stat_data: { 世界: { 当前时间: '新历624年 3月12日 14:00' } }, display_data: { d: 1 }, delta_data: { k: 1 },
        fx_records_map: { 秧秧: [{ globalMsgId: 'g1', isUser: false, senderName: '秧秧', content: '早安', gameTime: '14:00' }] },
      },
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

  assert.deepEqual(mockEnv.deleteCalls, [[2]]);
  assert.equal(mockEnv.chatMessages.length, 3);
  const newestKept = mockEnv.chatMessages.find((m) => m.message_id === 3);
  assert.ok(newestKept);
  assert.equal(newestKept.data.is_consolidated, true);
  assert.equal(newestKept.data.fx_owner_floor_id, 3);
  assert.equal(newestKept.data.fx_records_map['秧秧'].length, 2);
  assert.deepEqual(newestKept.data.stat_data, { 世界: { 当前时间: '新历624年 3月12日 14:00' } });
  assert.deepEqual(newestKept.data.display_data, { d: 1 });
  assert.deepEqual(newestKept.data.delta_data, { k: 1 });
  assert.ok(newestKept.message.includes('<feixun_log'));
  assert.deepEqual(mockEnv.chatVars.feixun_logs['秧秧'].map((m) => m.injectedFloorId), [3, 3]);
});

test('physical-floor-merge: rescans shifted floors and updates fx_owner_floor_id and injectedFloorId across multi-run deletes', async () => {
  mockEnv.deleteMode = 'reindex';
  mockEnv.globalVars.fx_global_config.hide_injected_text = true;
  mockEnv.chatVars.feixun_logs = {
    秧秧: [
      { msgId: 'No.001', globalMsgId: 'g1', injectedFloorId: 2 }, { msgId: 'No.002', globalMsgId: 'g2', injectedFloorId: 3 },
      { msgId: 'No.003', globalMsgId: 'g3', injectedFloorId: 5 }, { msgId: 'No.004', globalMsgId: 'g4', injectedFloorId: 6 },
      { msgId: 'No.005', globalMsgId: 'g5', injectedFloorId: 8 },
    ],
  };
  mockEnv.chatMessages = [
    { message_id: 0, role: 'system', message: 'open', data: {} }, { message_id: 1, role: 'assistant', message: 's1', data: {} },
    { message_id: 2, role: 'user', message: 'fx', data: { is_feixun_record: true, fx_owner_floor_id: 2, fx_char: '秧秧', fx_records: [{ globalMsgId: 'g1' }] } },
    { message_id: 3, role: 'user', message: 'fx', data: { is_feixun_record: true, fx_owner_floor_id: 3, fx_char: '秧秧', fx_records: [{ globalMsgId: 'g2' }] } },
    { message_id: 4, role: 'assistant', message: 's2', data: {} },
    { message_id: 5, role: 'user', message: 'fx', data: { is_feixun_record: true, fx_owner_floor_id: 5, fx_char: '秧秧', fx_records: [{ globalMsgId: 'g3' }] } },
    { message_id: 6, role: 'user', message: 'fx', data: { is_feixun_record: true, fx_owner_floor_id: 6, fx_char: '秧秧', fx_records: [{ globalMsgId: 'g4' }] } },
    { message_id: 7, role: 'assistant', message: 's3', data: {} },
    { message_id: 8, role: 'user', message: 'fx', data: { is_feixun_record: true, fx_owner_floor_id: 8, fx_char: '秧秧', fx_records: [{ globalMsgId: 'g5' }] } },
  ];
  await mergeAdjacentFeixunFloors();
  assert.deepEqual(mockEnv.deleteCalls, [[5], [2]]);
  const owned = mockEnv.chatMessages.filter((m) => m.data?.is_feixun_record);
  assert.deepEqual(owned.map((m) => m.message_id), [2, 4, 6]);
  assert.deepEqual(owned.map((m) => m.data.fx_owner_floor_id), [2, 4, 6]);
  assert.deepEqual(mockEnv.chatVars.feixun_logs['秧秧'].map((m) => m.injectedFloorId), [2, 2, 4, 4, 6]);
});

test('physical-floor-merge: degrades older floors when deleteChatMessages fails and respects hide_injected_text', async () => {
  for (const mode of ['throw', 'false', 'null', 'ok_false']) {
    resetMocks();
    mockEnv.globalVars.fx_global_config.hide_injected_text = true;
    mockEnv.deleteMode = mode;
    mockEnv.chatVars.feixun_logs = {
      秧秧: [{ msgId: 'No.001', globalMsgId: 'g1', isInjected: true, injectedFloorId: 1 }, { msgId: 'No.002', globalMsgId: 'g2', isInjected: true, injectedFloorId: 2 }],
    };
    mockEnv.chatMessages = [
      { message_id: 0, role: 'system', message: 'opening', data: {} },
      { message_id: 1, role: 'user', message: 'a', data: { is_feixun_record: true, is_consolidated: true, fx_owner_floor_id: 1, fx_records_map: { 秧秧: [{ globalMsgId: 'g1', content: 'hi' }] } } },
      { message_id: 2, role: 'user', message: 'b', data: { is_feixun_record: true, fx_char: '秧秧', fx_records: [{ globalMsgId: 'g2', content: 'yo' }] } },
    ];
    await mergeAdjacentFeixunFloors({ role: 'all', hide_state: 'all', include_swipes: false }, formatConsolidatedRecordsText);

    const olderFloor = mockEnv.chatMessages.find((m) => m.message_id === 1);
    const newestFloor = mockEnv.chatMessages.find((m) => m.message_id === 2);
    assert.equal(olderFloor.data.is_feixun_record, false);
    assert.equal(olderFloor.message, '');
    for (const k of ['is_consolidated', 'fx_owner_floor_id', 'fx_records_map', 'fx_char', 'fx_records']) assert.equal(olderFloor.data[k], undefined);
    assert.equal(newestFloor.data.is_feixun_record, true);
    assert.equal(newestFloor.data.fx_owner_floor_id, 2);
    assert.equal(newestFloor.message, '');
    assert.equal(newestFloor.data.fx_records_map['秧秧'].length, 2);
    assert.deepEqual(mockEnv.chatVars.feixun_logs['秧秧'].map((m) => m.injectedFloorId), [2, 2]);
  }
});

test('transfer-engine: amt ReferenceError fix, wallet failure safety, concurrent guard and rollback on status drift', async () => {
  let notifiedBody = '';
  uiHooks.showBallNotify = (info) => { notifiedBody = info?.body || ''; };
  const created = await createIncomingTransfer('秧秧', 2500, '买奶茶', { source: 'feixun' });
  assert.ok(created);
  assert.match(notifiedBody, /2,500/);

  mockEnv.failWalletWrite = true;
  const failRes = await settleIncomingTransfer('秧秧', created.msgId, 'accept');
  assert.equal(failRes.ok, false);
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'][0].transfer.status, 'pending');
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'].length, 1);

  mockEnv.failWalletWrite = false;
  const [r1, r2] = await Promise.all([settleIncomingTransfer('秧秧', created.msgId, 'accept'), settleIncomingTransfer('秧秧', created.msgId, 'accept')]);
  assert.equal([r1, r2].filter((r) => r.ok).length, 1);
  assert.equal([r1, r2].filter((r) => !r.ok).length, 1);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 12500);
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'].filter((m) => m.type === 'poke').length, 1);

  const tx2 = await createIncomingTransfer('炽霞', 1000, '测试漂移', { source: 'feixun' });
  mockEnv.onReplaceMvuHook = () => { mockEnv.onReplaceMvuHook = null; mockEnv.chatVars.feixun_logs['炽霞'][0].transfer.status = 'refunded'; };
  const driftRes = await settleIncomingTransfer('炽霞', tx2.msgId, 'accept');
  assert.equal(driftRes.ok, false);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 12500);
});

test('bounty-engine: claimBountyReward guards concurrency, rolls back wallet on bonus write failure or !saved, and skips double pay', async () => {
  mockEnv.chatVars.fx_bounties.items = [
    { id: 'JZ-101', title: '巡逻清理', issuerName: '秧秧', reward: 3000, status: 'ready_to_claim', alreadyPaidInMainline: false, bonusItems: [{ target: 'inventory', name: '夜息香', category: '材料', qty: 2, desc: '草药' }], bonusGranted: false },
    { id: 'JZ-102', title: '已直付委托', issuerName: '炽霞', reward: 1500, status: 'ready_to_claim', alreadyPaidInMainline: true, bonusItems: [], bonusGranted: false },
  ];

  mockEnv.failWalletWrite = true;
  assert.equal(await claimBountyReward('JZ-101'), false);
  assert.equal(mockEnv.chatVars.fx_bounties.items[0].status, 'ready_to_claim');
  assert.equal(mockEnv.mvuData.stat_data['玩家']['物品栏']['夜息香'], undefined);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 10000);

  mockEnv.failWalletWrite = false;
  mockEnv.failMvuIf = (patch) => Boolean(patch?.stat_data?.['玩家']?.['物品栏']?.['夜息香']);
  assert.equal(await claimBountyReward('JZ-101'), false);
  assert.equal(mockEnv.chatVars.fx_bounties.items[0].status, 'ready_to_claim');
  assert.equal(mockEnv.chatVars.fx_bounties.items[0].bonusGranted, false);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 10000);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['_贝币账本'].length, 0);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['物品栏']['夜息香'], undefined);
  assert.ok(mockEnv.notifyCalls.some(([t, m]) => t === 'error' && String(m).includes('附赠道具入库失败')));

  mockEnv.failMvuIf = null;
  const [c1, c2] = await Promise.all([claimBountyReward('JZ-101'), claimBountyReward('JZ-101')]);
  assert.equal([c1, c2].filter(Boolean).length, 1);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 13000);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['物品栏']['夜息香']['数量'], 2);
  assert.equal(mockEnv.chatVars.fx_bounties.items[0].status, 'completed');

  mockEnv.chatVars.fx_bounties.items.push({ id: 'JZ-103', title: '并发失效单', issuerName: '秧秧', reward: 2000, status: 'ready_to_claim', alreadyPaidInMainline: false, bonusItems: [], bonusGranted: false });
  mockEnv.onReplaceMvuHook = () => { mockEnv.onReplaceMvuHook = null; mockEnv.chatVars.fx_bounties.items[2].status = 'completed'; };
  assert.equal(await claimBountyReward('JZ-103'), false);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 13000);

  assert.equal(await claimBountyReward('JZ-102'), true);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 13000);
  assert.equal(mockEnv.chatVars.fx_bounties.items[1].status, 'completed');

  // Owned asset bonus item succeeds without triggering false rollback or error toast
  mockEnv.notifyCalls = [];
  mockEnv.mvuData.stat_data['玩家']['资产'] = { 巡航飞翼: '已拥有' };
  mockEnv.chatVars.fx_bounties.items.push({ id: 'JZ-104', title: '已有资产奖', issuerName: '秧秧', reward: 1000, status: 'ready_to_claim', alreadyPaidInMainline: false, bonusItems: [{ target: 'asset', name: '巡航飞翼', desc: '飞翼' }], bonusGranted: false });
  assert.equal(await claimBountyReward('JZ-104'), true);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 14000);
  assert.equal(mockEnv.chatVars.fx_bounties.items[3].status, 'completed');
  assert.equal(mockEnv.chatVars.fx_bounties.items[3].bonusGranted, true);
  assert.equal(mockEnv.notifyCalls.some(([t]) => t === 'error'), false);

  // fx_bounties chat write throw rolls back credited reward and ledger
  mockEnv.chatVars.fx_bounties.items.push({ id: 'JZ-105', title: '落盘抛错单', issuerName: '秧秧', reward: 1200, status: 'ready_to_claim', alreadyPaidInMainline: false, bonusItems: [], bonusGranted: false });
  mockEnv.failChatBountyWrite = true;
  assert.equal(await claimBountyReward('JZ-105'), false);
  mockEnv.failChatBountyWrite = false;
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 14000);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['_贝币账本'].some((l) => String(l).includes('#JZ-105')), false);
});

test('redpacket-engine: rolls back on wallet write fail or throw, recalculates status/tag on AI drift, and blocks concurrency', async () => {
  const groupId = 'group_1';
  mockEnv.chatVars.fx_groups[groupId] = { groupId, name: '测试群', members: ['漂泊者', '秧秧'] };
  const origTag = '[红包: 恭喜发财 | 拼手气 500贝币/2份 | 待领取]';
  mockEnv.chatVars.feixun_logs[groupId] = [{
    msgId: 'No.001', globalMsgId: 'rp_msg_1', type: 'redpacket', isUser: true, content: origTag,
    redpacket: {
      rpId: 'rp_1', senderKey: '__USER__', senderName: '漂泊者', fromUser: true, total: 500, count: 2,
      mode: 'lucky', note: '恭喜发财', status: 'open', slots: [200, 300], claims: [], pendingSchedule: [],
      screenPending: false, screenFailed: false, reacted: false,
    },
  }];

  // Refund failure rollback when applyWalletTransaction returns ok: false
  mockEnv.failWalletWrite = true;
  assert.equal(await refundRedPacketRemainder(groupId, 'rp_1'), false);
  const afterRefundFail = mockEnv.chatVars.feixun_logs[groupId][0];
  assert.deepEqual(afterRefundFail.redpacket.slots, [200, 300]);
  assert.equal(afterRefundFail.redpacket.status, 'open');
  assert.equal(afterRefundFail.redpacket.refundedAmount, undefined);
  assert.equal(afterRefundFail.content, origTag);
  assert.equal(mockEnv.chatVars.feixun_logs[groupId].length, 1);

  // Refund & Claim rollback when applyWalletTransaction THROWS an error
  mockEnv.failWalletWrite = false;
  globalThis.Mvu.getMvuData = () => ({ stat_data: { get 玩家() { throw new Error('unexpected wallet throw'); } } });
  assert.equal(await refundRedPacketRemainder(groupId, 'rp_1'), false);
  assert.deepEqual(mockEnv.chatVars.feixun_logs[groupId][0].redpacket.slots, [200, 300]);
  assert.equal(mockEnv.chatVars.feixun_logs[groupId][0].redpacket.status, 'open');
  assert.equal(mockEnv.chatVars.feixun_logs[groupId].length, 1);

  const claimThrowRes = await claimIncomingRedPacket(groupId, 'No.001');
  assert.equal(claimThrowRes.ok, false);
  assert.equal(claimThrowRes.reason, 'unexpected wallet throw');
  assert.deepEqual(mockEnv.chatVars.feixun_logs[groupId][0].redpacket.slots, [200, 300]);
  assert.equal(mockEnv.chatVars.feixun_logs[groupId][0].redpacket.claims.length, 0);
  assert.equal(mockEnv.chatVars.feixun_logs[groupId][0].redpacket.status, 'open');
  assert.equal(mockEnv.chatVars.feixun_logs[groupId][0].content, origTag);
  assert.equal(mockEnv.chatVars.feixun_logs[groupId].length, 1);

  // Claim rollback dynamically recalculates status & content when AI concurrently claims during wallet failure
  globalThis.Mvu.getMvuData = defaultGetMvuData;
  mockEnv.failWalletWrite = true;
  mockEnv.onReplaceMvuHook = () => {
    mockEnv.onReplaceMvuHook = null;
    const rp = mockEnv.chatVars.feixun_logs[groupId][0].redpacket;
    const aiAmt = rp.slots.shift();
    rp.claims.push({ key: '秧秧', name: '秧秧', isUser: false, amount: aiAmt, time: '14:31', ts: Date.now() });
    rp.status = rp.slots.length === 0 ? 'empty' : 'claimed';
  };
  const claimDriftFail = await claimIncomingRedPacket(groupId, 'No.001');
  assert.equal(claimDriftFail.ok, false);
  const rpAfterDrift = mockEnv.chatVars.feixun_logs[groupId][0];
  assert.deepEqual(rpAfterDrift.redpacket.slots, [200]);
  assert.equal(rpAfterDrift.redpacket.claims.length, 1);
  assert.equal(rpAfterDrift.redpacket.claims[0].key, '秧秧');
  assert.equal(rpAfterDrift.redpacket.status, 'claimed');
  assert.equal(rpAfterDrift.content, '[红包: 恭喜发财 | 拼手气 500贝币/2份 | 已领取]');

  Object.assign(rpAfterDrift.redpacket, { slots: [200, 300], claims: [], status: 'open' });
  rpAfterDrift.content = origTag;
  mockEnv.failWalletWrite = false;

  const [k1, k2] = await Promise.all([claimIncomingRedPacket(groupId, 'No.001'), claimIncomingRedPacket(groupId, 'No.001')]);
  const oks = [k1, k2].filter((x) => x.ok);
  assert.equal(oks.length, 1);
  assert.equal(oks[0].amount, 200);
  assert.equal(mockEnv.mvuData.stat_data['玩家']['贝币'], 10200);

  // Successful claiming starts group replies: refund waits until those replies finish.
  const { isChatMutationBlocked } = await import('../packages/terminal/core/chat-mutation-guard.js');

  assert.equal(await refundRedPacketRemainder(groupId, 'rp_1'), false);
  const { stopAllFeixunQueueTasks } = await import('../packages/terminal/core/task-queue.js');
  await stopAllFeixunQueueTasks();
  for (let i = 0; i < 200 && isChatMutationBlocked(groupId); i++) await new Promise((r) => setTimeout(r, 5));
  assert.equal(isChatMutationBlocked(groupId), false);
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
    { message_id: 1, role: 'assistant', message: '<fx_msg from="秧秧" to="漂泊者">新内容</fx_msg><fx_transfer from="秧秧" amount="500" note="压岁"/><fx_forum_seed topic="今州新菜" forum="jinzhou"/>', data: {} },
  ];

  await reconcileMainlineWindow(14, { excludeEnsureFloorId: 1 });
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'].length, 0);
  assert.equal(mockEnv.chatVars.fx_unread['秧秧'], 0);
  assert.equal(mockEnv.chatVars.fx_bounties.items[0].status, 'active');
  assert.equal((mockEnv.chatVars.fx_forum?.pendingSeeds || []).length, 0);

  const coordSrc = fs.readFileSync(path.join(CORE_DIR, 'mainline-coordinator.js'), 'utf8');
  assert.match(coordSrc, /await reconcileMainlineWindow\(14,\s*\{\s*excludeEnsureFloorId:\s*latestId\s*\}\)/);
});

test('send-delete: fxEditMessage awaits cleanup/rollback before resolving, notifies after persistence, and blocks concurrent re-entry', async () => {
  let slowResolve;
  const origSetChat = globalThis.setChatMessages;
  globalThis.setChatMessages = async (items) => { await new Promise((r) => { slowResolve = r; }); await origSetChat(items); };

  mockEnv.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: {} },
    { message_id: 1, role: 'user', message: '<feixun_log>...</feixun_log>', data: { is_feixun_record: true, is_consolidated: true, fx_owner_floor_id: 1, fx_records_map: { 秧秧: [{ globalMsgId: 'g_u1', content: '你好' }, { globalMsgId: 'g_a1', content: '你好呀' }] } } },
  ];
  mockEnv.chatVars.feixun_logs = {
    秧秧: [
      { msgId: 'No.001', globalMsgId: 'g_u1', isUser: true, senderName: '漂泊者', content: '你好', type: 'text', isInjected: true, injectedFloorId: 1 },
      { msgId: 'No.002', globalMsgId: 'g_a1', isUser: false, senderName: '秧秧', content: '你好呀', type: 'text', isInjected: true, injectedFloorId: 1, relDelta: { fav: 1, trust: 0, intimacy: 0 } },
    ],
  };
  mockEnv.mvuData.stat_data['角色']['秧秧']['对主角关系']['好感度'] = 51;

  // 未注册 uiHooks.confirmDialog 时，破坏性撤回操作安全中止
  await fxEditMessage('秧秧', 'No.001');
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'].length, 2);

  let confirmCalls = 0;
  uiHooks.confirmDialog = async () => { confirmCalls++; return true; };

  const p1 = fxEditMessage('秧秧', 'No.001');
  const p2 = fxEditMessage('秧秧', 'No.001');
  await p2;
  assert.equal(confirmCalls, 1);

  for (let i = 0; i < 20 && !slowResolve; i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(mockEnv.notifyCalls.some(([t]) => t === 'success'), false);
  slowResolve();
  await p1;

  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'].length, 0);
  assert.equal(mockEnv.mvuData.stat_data['角色']['秧秧']['对主角关系']['好感度'], 50);
  assert.deepEqual(mockEnv.chatMessages[1].data.fx_records_map, {});
  assert.ok(mockEnv.notifyCalls.some(([t, m]) => t === 'success' && String(m).includes('已撤回 2 条记录')));
  globalThis.setChatMessages = origSetChat;

  mockEnv.notifyCalls = [];
  mockEnv.chatVars.feixun_logs = { 秧秧: [{ msgId: 'No.001', globalMsgId: 'g_u2', isUser: true, senderName: '漂泊者', content: '再试一次', type: 'text' }] };
  const origInsert = globalThis.insertOrAssignVariables;
  globalThis.insertOrAssignVariables = async () => { throw new Error('chat write failed'); };
  try { await fxEditMessage('秧秧', 'No.001'); } finally { globalThis.insertOrAssignVariables = origInsert; }
  assert.equal(mockEnv.notifyCalls.some(([t]) => t === 'success'), false);
  assert.ok(mockEnv.notifyCalls.some(([t, m]) => t === 'error' && String(m).includes('撤回落盘失败')));
});

test('physical-sync: upward search preserves trailing user floor and appends or inserts beneath assistant', async () => {
  const origLog = console.log;
  const origWarn = console.warn;
  console.log = () => {};
  console.warn = () => {};
  try {
  uiHooks.isPanelVisible = () => true;

  // 1) [0: open, 1: assistant, 2: user(story)] -> inserts beneath assistant (insert_before: 2), user shifts to 3
  mockEnv.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: {} },
    { message_id: 1, role: 'assistant', message: '剧情回复', data: {} },
    { message_id: 2, role: 'user', message: '漂泊者走进今州城', data: {} },
  ];
  mockEnv.chatVars.feixun_logs = {
    秧秧: [{ msgId: 'No.001', globalMsgId: 'g_ins_1', isInjected: false, injectedFloorId: null, isUser: false, senderName: '秧秧', content: '记得带伞', gameTime: '14:10' }],
  };
  await syncAllPendingFeixunRecords();

  assert.equal(mockEnv.createChatCalls.length, 1);
  assert.equal(mockEnv.createChatCalls[0].opts.insert_before, 2);
  assert.equal(mockEnv.chatMessages.length, 4);
  assert.equal(mockEnv.chatMessages[1].role, 'assistant');
  assert.equal(mockEnv.chatMessages[2].data.is_feixun_record, true);
  assert.equal(mockEnv.chatMessages[2].data.fx_owner_floor_id, 2);
  assert.ok(mockEnv.chatMessages[2].message.includes('记得带伞'));
  assert.equal(mockEnv.chatMessages[3].role, 'user');
  assert.equal(mockEnv.chatMessages[3].message, '漂泊者走进今州城');
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'][0].isInjected, true);
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'][0].injectedFloorId, 2);

  // 2) Second Feixun message while floor 3 is STILL user(story) -> walks up to floor 2 (Feixun) and appends in-place!
  mockEnv.chatVars.feixun_logs['秧秧'].push({
    msgId: 'No.002', globalMsgId: 'g_ins_2', isInjected: false, injectedFloorId: null, isUser: true, senderName: '漂泊者', content: '好，已经带了', gameTime: '14:11',
  });
  await syncAllPendingFeixunRecords();

  assert.equal(mockEnv.createChatCalls.length, 1, '不应新建第二条飞讯楼层');
  assert.equal(mockEnv.chatMessages.length, 4);
  assert.equal(mockEnv.chatMessages[2].data.fx_records_map['秧秧'].length, 2);
  assert.ok(mockEnv.chatMessages[2].message.includes('好，已经带了'));
  assert.equal(mockEnv.chatMessages[3].message, '漂泊者走进今州城');
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'][1].injectedFloorId, 2);

  // 3) Multiple consecutive user floors + legacy non-consolidated Feixun floor with stat_data above
  resetMocks();
  uiHooks.isPanelVisible = () => true;
  mockEnv.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: {} },
    { message_id: 1, role: 'assistant', message: 's1', data: {} },
    {
      message_id: 2, role: 'user', message: '<feixun_log>legacy</feixun_log>',
      data: {
        is_feixun_record: true, fx_owner_floor_id: 2, fx_char: '秧秧',
        stat_data: { 世界: { 当前时间: '14:00' } },
        fx_records: [{ globalMsgId: 'g_leg_1', isUser: false, senderName: '秧秧', content: '旧消息', gameTime: '14:00' }],
      },
    },
    { message_id: 3, role: 'user', message: '用户输入1', data: {} },
    { message_id: 4, role: 'user', message: '用户输入2', data: {} },
  ];
  mockEnv.chatVars.feixun_logs = {
    秧秧: [
      { msgId: 'No.001', globalMsgId: 'g_leg_1', isInjected: true, injectedFloorId: 2, isUser: false, senderName: '秧秧', content: '旧消息', gameTime: '14:00' },
      { msgId: 'No.002', globalMsgId: 'g_leg_2', isInjected: false, injectedFloorId: null, isUser: true, senderName: '漂泊者', content: '新回复', gameTime: '14:05' },
    ],
  };
  await syncAllPendingFeixunRecords();

  assert.equal(mockEnv.createChatCalls.length, 0);
  assert.equal(mockEnv.chatMessages[2].data.is_consolidated, true);
  assert.deepEqual(mockEnv.chatMessages[2].data.stat_data, { 世界: { 当前时间: '14:00' } });
  assert.equal(mockEnv.chatMessages[2].data.fx_records_map['秧秧'].length, 2);
  assert.equal(mockEnv.chatMessages[3].message, '用户输入1');
  assert.equal(mockEnv.chatMessages[4].message, '用户输入2');

  // 4) Multiple consecutive user floors with NO Feixun floor above, crossing >20-floor batch boundary
  resetMocks();
  uiHooks.isPanelVisible = () => true;
  mockEnv.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: {} },
    { message_id: 1, role: 'assistant', message: 's1', data: {} },
    ...Array.from({ length: 24 }, (_, idx) => ({ message_id: idx + 2, role: 'user', message: `用户连续楼_${idx + 1}`, data: {} })),
  ];
  const deepPlan = resolveFeixunInjectionTarget();
  assert.deepEqual(deepPlan, { mode: 'create', insertBefore: 2, expectedFloorId: 2 });

  // 5) Only floor 0 (opening) + floor 1 (user) -> inserts at insert_before: 1, never before floor 0
  resetMocks();
  uiHooks.isPanelVisible = () => true;
  mockEnv.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: {} },
    { message_id: 1, role: 'user', message: '首轮输入', data: {} },
  ];
  mockEnv.chatVars.feixun_logs = {
    秧秧: [{ msgId: 'No.001', globalMsgId: 'g_f0', isInjected: false, injectedFloorId: null, isUser: false, senderName: '秧秧', content: '初见你好', gameTime: '14:00' }],
  };
  await syncAllPendingFeixunRecords();
  assert.equal(mockEnv.chatMessages[0].message, 'opening');
  assert.equal(mockEnv.chatMessages[1].data.is_feixun_record, true);
  assert.equal(mockEnv.chatMessages[2].message, '首轮输入');
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'][0].injectedFloorId, 1);

  // 6) Latest floor is assistant -> creates at 'end'
  resetMocks();
  mockEnv.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: {} },
    { message_id: 1, role: 'assistant', message: 's1', data: {} },
  ];
  assert.deepEqual(resolveFeixunInjectionTarget(), { mode: 'create', insertBefore: 'end', expectedFloorId: 2 });
  } finally {
    console.log = origLog;
    console.warn = origWarn;
  }
});

test('physical-sync robustness: multi-floor dirty cleanup protects user text, guards creation failure, main-gen deferral, and resync coalescing', async () => {
  const origLog = console.log;
  const origWarn = console.warn;
  console.log = () => {};
  console.warn = () => {};
  try {
  uiHooks.isPanelVisible = () => true;

  // 1) Multi-floor MVU dirty inheritance (including ownerId === message_id collision on real user text!)
  mockEnv.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: {} },
    { message_id: 1, role: 'assistant', message: 's1', data: { is_feixun_record: true, fx_owner_floor_id: 1 } },
    { message_id: 2, role: 'user', message: '<feixun_log player="漂泊者">ok</feixun_log>', data: { is_feixun_record: true, is_consolidated: true, fx_owner_floor_id: 3, fx_records_map: { 秧秧: [{ globalMsgId: 'g_ok', content: 'ok', isUser: false, senderName: '秧秧', gameTime: '14:00' }] } } },
    { message_id: 3, role: 'user', message: '我刚删过一楼然后发了正文', data: { is_feixun_record: true, is_consolidated: true, fx_owner_floor_id: 3, fx_records_map: { 秧秧: [{ globalMsgId: 'g_ok' }] } } },
    { message_id: 4, role: 'user', message: '第二条用户正文', data: { is_feixun_record: true, is_consolidated: true, fx_owner_floor_id: 3 } },
  ];
  await cleanDirtyFeixunData();
  assert.equal(mockEnv.chatMessages[1].data.is_feixun_record, false, 'assistant 脏标记应清除');
  assert.equal(mockEnv.chatMessages[2].data.is_feixun_record, true, '真飞讯楼应保留');
  assert.equal(mockEnv.chatMessages[2].data.fx_owner_floor_id, 2, '真飞讯楼偏移的 ownerId 应自愈');
  assert.equal(mockEnv.chatMessages[3].data.is_feixun_record, false, '即使 ownerId 碰撞，含正文文本的 user 楼绝不能误判为飞讯楼');
  assert.equal(mockEnv.chatMessages[4].data.is_feixun_record, false, '连续多条带脏标记的 user 楼应全部清洗');

  // 2) createChatMessages silent failure must NOT mark messages isInjected=true
  resetMocks();
  uiHooks.isPanelVisible = () => true;
  mockEnv.chatMessages = [
    { message_id: 0, role: 'system', message: 'opening', data: {} },
    { message_id: 1, role: 'assistant', message: 's1', data: {} },
    { message_id: 2, role: 'user', message: '用户输入', data: {} },
  ];
  mockEnv.chatVars.feixun_logs = {
    秧秧: [{ msgId: 'No.001', globalMsgId: 'g_fail_1', isInjected: false, injectedFloorId: null, isUser: false, senderName: '秧秧', content: '测试失败保护', gameTime: '14:20' }],
  };
  const origCreate = globalThis.createChatMessages;
  globalThis.createChatMessages = async () => {};
  try {
    await syncAllPendingFeixunRecords();
    assert.equal(mockEnv.chatVars.feixun_logs['秧秧'][0].isInjected, false, '创建失败不得误标已注入');
  } finally {
    globalThis.createChatMessages = origCreate;
  }

  // 3) isMainGenerating defers without mutating chat floors
  sharedQueue.isMainGenerating = true;
  await syncAllPendingFeixunRecords();
  assert.equal(sharedQueue.pendingPhysicalSyncAfterMainGen, true);
  assert.equal(mockEnv.createChatCalls.length, 0);
  sharedQueue.isMainGenerating = false;

  // 4) Concurrent sync coalesces newly arrived message into follow-up pass
  let firstCallPaused = false;
  let releaseFirst;
  const origCreate2 = globalThis.createChatMessages;
  globalThis.createChatMessages = async (items, opts) => {
    if (!firstCallPaused) {
      firstCallPaused = true;
      await new Promise((r) => { releaseFirst = r; });
    }
    return origCreate2(items, opts);
  };
  try {
    const p1 = syncAllPendingFeixunRecords();
    for (let i = 0; i < 20 && !releaseFirst; i++) await new Promise((r) => setTimeout(r, 5));
    mockEnv.chatVars.feixun_logs['秧秧'].push({
      msgId: 'No.002', globalMsgId: 'g_coalesce_2', isInjected: false, injectedFloorId: null, isUser: true, senderName: '漂泊者', content: '并发补发', gameTime: '14:21',
    });
    const p2 = syncAllPendingFeixunRecords();
    await p2;
    assert.equal(sharedQueue.pendingPhysicalResync, true);
    releaseFirst();
    await p1;
    assert.deepEqual(mockEnv.chatVars.feixun_logs['秧秧'].map((m) => [m.isInjected, m.injectedFloorId]), [[true, 2], [true, 2]]);
    assert.equal(mockEnv.chatMessages[2].data.fx_records_map['秧秧'].length, 2);
    assert.equal(mockEnv.chatMessages[3].message, '用户输入');
  } finally {
    globalThis.createChatMessages = origCreate2;
  }
  } finally {
    console.log = origLog;
    console.warn = origWarn;
  }
});
