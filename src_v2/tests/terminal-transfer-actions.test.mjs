import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../packages/terminal/core/transfer-helpers.js', import.meta.url), 'utf8')
  .replace(/^import .*;\r?\n/gm, '')
  .replace(/^export /gm, '');

function setup() {
  const logs = { 秧秧: [1, 2].map((n) => ({
    msgId: `No.${n}`, type: 'transfer',
    transfer: { txId: `tx_${n}`, amount: 100, fromUser: true, status: 'pending' },
  })) };
  const walletCalls = [];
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
    formatFeixunTransferTag: ({ status }) => status,
    applyWalletTransaction: async (data) => { walletCalls.push(data); return {}; },
    syncTransferGiftRecord: async () => {},
  });
  vm.runInContext(source, context);
  return { logs, walletCalls, context, saves: () => saves };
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
