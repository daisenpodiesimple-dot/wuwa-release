import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../packages/terminal/core/transfer-helpers.js', import.meta.url), 'utf8')
  .replace(/^import .*;\r?\n/gm, '')
  .replace(/^export /gm, '');

function setup(initialLogs = null) {
  const logs = initialLogs || { 秧秧: [1, 2].map((n) => ({
    msgId: `No.${n}`, type: 'transfer',
    transfer: { txId: `tx_${n}`, amount: 100, fromUser: true, status: 'pending' },
  })) };
  const walletCalls = [];
  const giftCalls = [];
  let saves = 0;
  const context = vm.createContext({
    getFeixunLogs: () => logs,
    saveFeixunLogs: async () => { saves++; },
    withStoreLock: async (fn) => fn(),
    getDisplayName: (key) => key,
    getCurrentGameTime: () => '12:00',
    generateUUID: () => 'notice',
    getNextMsgId: (arr) => `No.${arr.length + 1}`,
    formatShellCredits: String,
    formatFeixunTransferTag: ({ status, targetName }) => (targetName ? `${targetName}:${status}` : status),
    applyWalletTransaction: async (data) => { walletCalls.push(data); return { ok: true, mvuLine: `refund:${data.refId}` }; },
    syncTransferGiftRecord: async (data) => { giftCalls.push(data); },
  });
  vm.runInContext(source, context);
  return { logs, walletCalls, giftCalls, context, saves: () => saves };
}

test('询问用途、暂缓决定及普通回应均保持转账待处理，不产生退款', async () => {
  const env = setup();
  for (const text of [
    '<sms>这钱我不能收，你先说是干嘛的？</sms>',
    '<sms>先放着，等你解释清楚。</sms>',
    '<sms>不用转，我先问问怎么回事。</sms>',
    '<sms>谢谢你想着我。</sms>',
  ]) {
    assert.equal(await env.context.applyAiTransferActions('秧秧', text), text);
    assert.deepEqual(env.logs.秧秧.map((m) => m.transfer.status), ['pending', 'pending']);
  }
  assert.equal(env.saves(), 0);
  assert.equal(env.walletCalls.length, 0);
});

test('暂留待定后可明确收下或退还指定转账，已处理转账不会重复退款', async () => {
  const env = setup();
  await env.context.applyAiTransferActions('秧秧', '<sms>这是什么钱？</sms>');
  const text = '<sms>那我收下啦。</sms>';
  assert.equal(await env.context.applyAiTransferActions('秧秧', `${text}<tx_act id="tx_1" action="accept"/>`), text);
  assert.equal(env.logs.秧秧[0].transfer.status, 'accepted');
  assert.equal(env.logs.秧秧[1].transfer.status, 'pending');
  assert.equal(env.walletCalls.length, 0);
  const refund = '<tx_act id="tx_2" action="refund"/>';
  await env.context.applyAiTransferActions('秧秧', refund);
  await env.context.applyAiTransferActions('秧秧', refund);
  assert.equal(env.logs.秧秧[1].transfer.status, 'refunded');
  assert.equal(env.walletCalls.length, 1);
  assert.equal(env.walletCalls[0].delta, 100);
});

test('群聊定向转账仅允许 targetKey 处理：旁观者被拒绝，NPC 间退款不触碰玩家钱包', async () => {
  const env = setup({
    group_jinzhou: [
      {
        msgId: 'No.1', type: 'transfer', senderName: '漂泊者',
        transfer: {
          txId: 'tx_g_user', isGroup: true, fromUser: true,
          senderKey: '__USER__', senderName: '漂泊者',
          targetKey: '今汐', targetName: '今汐',
          amount: 500, note: '茶点费', status: 'pending', mvuGiftKey: 'gift_jinxi_1',
        },
      },
      {
        msgId: 'No.2', type: 'transfer', senderName: '长离',
        transfer: {
          txId: 'tx_g_npc', isGroup: true, fromUser: false,
          senderKey: '长离', senderName: '长离',
          targetKey: '今汐', targetName: '今汐',
          amount: 800, note: '棋局彩头', status: 'pending',
        },
      },
    ],
  });

  // 1. 缺 actorKey 或旁观者（秧秧）尝试代收/代退均被拒绝
  await env.context.applyAiTransferActions('group_jinzhou', '<tx_act id="tx_g_user" action="accept"/>');
  await env.context.applyAiTransferActions('group_jinzhou', '<tx_act id="tx_g_user" action="accept"/>', { actorKey: '秧秧' });
  await env.context.applyAiTransferActions('group_jinzhou', '<tx_act id="tx_g_npc" action="refund"/>', { actorKey: '秧秧' });
  assert.equal(env.logs.group_jinzhou[0].transfer.status, 'pending');
  assert.equal(env.logs.group_jinzhou[1].transfer.status, 'pending');
  assert.equal(env.saves(), 0);
  assert.equal(env.walletCalls.length, 0);

  // 2. NPC-to-NPC 退款：收款人今汐退还长离转账，绝不调用 applyWalletTransaction 或 syncTransferGiftRecord
  await env.context.applyAiTransferActions('group_jinzhou', '<sms>不用啦</sms><tx_act id="tx_g_npc" action="refund"/>', { actorKey: '今汐' });
  assert.equal(env.logs.group_jinzhou[1].transfer.status, 'refunded');
  assert.equal(env.walletCalls.length, 0);
  assert.equal(env.giftCalls.length, 0);
  assert.match(env.logs.group_jinzhou.at(-1).content, /今汐 退还了 长离 的转账/);

  // 3. 玩家发给群内今汐的定向转账退款：恢复玩家钱包且 giftRemovals 目标使用 tx.targetKey（今汐）
  await env.context.applyAiTransferActions('group_jinzhou', '<tx_act id="tx_g_user" action="refund"/>', { actorKey: '今汐' });
  assert.equal(env.logs.group_jinzhou[0].transfer.status, 'refunded');
  assert.equal(env.walletCalls.length, 1);
  assert.equal(env.walletCalls[0].delta, 500);
  assert.equal(env.giftCalls.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(env.giftCalls[0])), { roleKeys: ['今汐', '今汐'], op: 'remove', giftKey: 'gift_jinxi_1' });
});

test('群聊定向转账撤回与删消息经济汇总均以 tx.targetKey 生成 giftRemovals（非 groupId）', async () => {
  // 验证 transfer-engine.js cancelOutgoingTransferImpl 与 send-delete.js summarizeMessagesEconomy
  const engineSrc = fs.readFileSync(new URL('../packages/terminal/core/transfer-engine.js', import.meta.url), 'utf8');
  const deleteSrc = fs.readFileSync(new URL('../packages/terminal/core/send-delete.js', import.meta.url), 'utf8');

  const cancelBody = engineSrc.match(/async function cancelOutgoingTransferImpl\([\s\S]*?\n\}/)?.[0];
  assert.ok(cancelBody, 'cancelOutgoingTransferImpl must exist');
  const rollbacks = [];
  const groupLogs = {
    group_jinzhou: [{
      msgId: 'No.9', type: 'transfer',
      transfer: {
        txId: 'tx_cancel_1', isGroup: true, fromUser: true,
        targetKey: '守岸人', targetName: '守岸人', amount: 1200, status: 'pending',
        mvuGiftKey: 'gift_sk_9', mvuLedgerLines: ['line_1'],
      },
    }],
  };
  const cancelCtx = vm.createContext({
    withStoreLock: async (fn) => fn(),
    getFeixunLogs: () => groupLogs,
    fxPurgePendingLogs: () => {},
    persistShrunkFeixunState: async () => {},
    getDisplayName: (k) => k,
    deletePhysicalFeixunMessages: async () => {},
    rollbackAndEraseLedgerEntries: async (p) => { rollbacks.push(p); },
    dispatchFeixunSync: async () => {},
    uiState: { currentChatChar: '' },
    uiHooks: { renderChatMessages: () => {} },
    notify: () => {},
    formatShellCredits: String,
  });
  vm.runInContext(cancelBody, cancelCtx);
  const res = await cancelCtx.cancelOutgoingTransferImpl('group_jinzhou', 'No.9');
  assert.equal(res.ok, true);
  assert.equal(rollbacks.length, 1);
  assert.deepEqual(JSON.parse(JSON.stringify(rollbacks[0].giftRemovals)), [{ roleKeys: ['守岸人', '守岸人'], giftKey: 'gift_sk_9' }]);
  assert.equal(rollbacks[0].delta, 1200);

  // 验证 send-delete.js summarizeMessagesEconomy
  const sumBody = deleteSrc.match(/function summarizeMessagesEconomy\([\s\S]*?\n\}/)?.[0];
  assert.ok(sumBody, 'summarizeMessagesEconomy must exist');
  const delCtx = vm.createContext({ getDisplayName: (k) => k });
  vm.runInContext(sumBody, delCtx);
  const summary = delCtx.summarizeMessagesEconomy([{
    msgId: 'No.10', type: 'transfer',
    transfer: {
      txId: 'tx_del_1', isGroup: true, fromUser: true,
      targetKey: '椿', targetName: '椿', amount: 666, status: 'pending',
      mvuGiftKey: 'gift_camellya_10',
    },
  }], 'group_jinzhou');
  assert.deepEqual(JSON.parse(JSON.stringify(summary.giftRemovals)), [{ roleKeys: ['椿', '椿'], giftKey: 'gift_camellya_10' }]);
  assert.equal(summary.netRefund, 666);
});
