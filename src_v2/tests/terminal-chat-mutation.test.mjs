import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

function load(context, file) {
  const source = fs.readFileSync(new URL(`../packages/terminal/${file}`, import.meta.url), 'utf8')
    .replace(/^import[\s\S]*?;\r?\n/gm, '')
    .replace(/^export \{[\s\S]*?\};?\r?\n/gm, '')
    .replace(/^export /gm, '');
  vm.runInContext(source, context);
}

function setup() {
  const notices = [];
  const queue = { generationQueue: [] };
  const context = vm.createContext({
    sharedQueue: queue, uiHooks: { updateGlobalBannerUI() {} },
    uiState: { batchCharKey: 'A', batchSelected: new Set(['1']) },
    notify: (...args) => notices.push(args),
    registerRuntimeResettable: (_name, fn) => { context.resetGuard = fn; },
  });
  load(context, 'core/chat-mutation-guard.js');
  return { context, queue, notices };
}

test('同会话排队任务阻止修改，其他会话与已取消任务不误锁', () => {
  const { context: c, queue } = setup();
  for (const type of ['private', 'group', 'proactive', 'poke', 'availability', 'redpacket_claim']) {
    queue.generationQueue = [{ type, payload: { groupId: 'A' } }];
    assert.equal(c.isChatMutationBlocked('A'), true, type);
    assert.equal(c.isChatMutationBlocked('B'), false);
    queue.generationQueue[0]._cancelled = true;
    assert.equal(c.isChatMutationBlocked('A'), false);
  }
  queue.generationQueue = [{ type: 'moments', charKey: 'A' }];
  assert.equal(c.isChatMutationBlocked('A'), false);
});

test('停止并移除队列后，执行和清理尚未结束时保持保护', () => {
  const { context: c, queue } = setup();
  const task = { type: 'private', charKey: 'A' };
  queue.generationQueue = [task];
  const release = c.trackChatTask(task);
  task._cancelled = true;
  queue.generationQueue = [];
  assert.equal(c.isChatMutationBlocked('A'), true);
  release();
  assert.equal(c.isChatMutationBlocked('A'), false);
});

test('切换聊天释放旧会话保护，旧任务与修改的释放不会清除新会话保护', () => {
  const { context: c } = setup();
  const releaseOldTask = c.trackChatTask({ type: 'private', charKey: 'A' });
  c.resetGuard('chat_changed');
  assert.equal(c.isChatMutationBlocked('A'), false);
  const releaseOldMutation = c.tryBeginChatMutation('A');
  c.resetGuard('chat_changed');
  const releaseNewMutation = c.tryBeginChatMutation('A');
  releaseOldTask();
  releaseOldMutation();
  assert.equal(c.isChatMutationBlocked('A'), true);
  releaseNewMutation();
  assert.equal(c.isChatMutationBlocked('A'), false);
});

test('异步修改完成前任务等待，异常也释放保护且其他会话不等待', async () => {
  const { context: c } = setup();
  let finish;
  const held = new Promise((resolve) => { finish = resolve; });
  const mutation = c.withChatMutation('A', async () => { await held; throw Error('write failed'); });
  let resumed = false;
  const waiting = c.waitForChatMutation({ type: 'private', charKey: 'A' }).then(() => { resumed = true; });
  await c.waitForChatMutation({ type: 'private', charKey: 'B' });
  assert.equal(resumed, false);
  finish();
  await assert.rejects(mutation, /write failed/);
  await waiting;
  assert.equal(resumed, true);
  assert.equal(c.isChatMutationBlocked('A'), false);
});

test('消息撤回删除与支付入口直接调用也受保护，不产生存储修改', async () => {
  const { context: c, queue, notices } = setup();
  load(c, 'core/send-delete.js');
  load(c, 'core/transfer-engine.js');
  load(c, 'core/redpacket-engine.js');
  queue.generationQueue = [{ type: 'private', charKey: 'A' }];
  // No storage APIs are supplied: any attempt to mutate instead of rejecting fails this test.
  c.fxEnterBatchMode('A', '1');
  await c.fxBatchDelete();
  await c.fxEditMessage('A', '1');
  for (const [name, args] of [
    ['cancelOutgoingTransfer', ['A', '1']],
    ['settleIncomingTransfer', ['A', '1', 'refund']],
    ['claimIncomingRedPacket', ['A', '1']],
    ['refundRedPacketRemainder', ['A', 'rp_1']],
  ]) {
    const res = await c[name](...args);
    assert.equal(name === 'refundRedPacketRemainder' ? res : res.ok, false, name);
  }
  assert.equal(notices.length, 7);
});

test('确认弹窗打开期间新任务入队，确认后撤回和删除仍会拒绝', async () => {
  for (const method of ['fxEditMessage', 'fxBatchDelete']) {
    const { context: c, queue } = setup();
    const logs = { A: [{ msgId: '1', isUser: true, content: '你好' }] };
    Object.assign(c, {
      getFeixunLogs: () => logs, getFxSummaries: () => ({}), getDisplayName: (key) => key,
      summarizeMessagesRelDeltas: () => ({ hasChange: false }),
    });
    c.uiHooks.confirmDialog = async () => {
      queue.generationQueue.push({ type: 'private', charKey: 'A' });
      return true;
    };
    load(c, 'core/send-delete.js');
    await c[method]('A', '1');
    assert.equal(logs.A.length, 1);
    assert.equal(logs.A[0].content, '你好');
  }
});

test('按钮随会话状态恢复，保留其他原因禁用和空选区删除禁用', () => {
  const { context: c, queue } = setup();
  const attrs = new Map([['title', '撤回转账']]);
  const button = {
    id: 'fx-batch-delete', dataset: { chatMutation: 'A' }, disabled: false,
    hasAttribute: (k) => attrs.has(k), getAttribute: (k) => attrs.get(k) ?? null,
    setAttribute: (k, v) => attrs.set(k, v), removeAttribute: (k) => attrs.delete(k),
  };
  c.getHostDoc = () => ({ querySelectorAll: () => [button] });
  load(c, 'ui/chat-mutation-ui.js');
  queue.generationQueue = [{ type: 'private', charKey: 'A' }];
  c.refreshChatMutationControls();
  assert.equal(button.disabled, true);
  assert.equal(attrs.get('aria-disabled'), 'true');
  c.uiState.batchSelected.clear();
  queue.generationQueue = [];
  c.refreshChatMutationControls();
  assert.equal(button.disabled, true);
  assert.equal(attrs.get('title'), '撤回转账');
  assert.equal(attrs.has('aria-disabled'), false);
});

test('旧队列等修改期间切换聊天，旧处理器不会重复执行或清理新任务', async () => {
  const { context: c, queue } = setup();
  const calls = [];
  let finishNew;
  const newResult = new Promise((resolve) => { finishNew = resolve; });
  Object.assign(c, {
    ensureBuiltinTaskHandlers() {}, registerTaskRuntimeReset() {}, syncSharedQueueLength() {},
    getTaskHandler: () => ({ isChatTask: false }),
    getFxGlobalConfig: () => ({}), shouldTaskYieldToMainChat: () => false,
    resolveTaskStatusText: () => '', dispatchFeixunSync: async () => {},
    notifyTaskCompleteHandler: async () => {}, notifyQueueIdleHandlers: async () => {},
    checkAndEnqueueSummaries() {},
    executeRegisteredTask: async (task) => { calls.push(task.taskId); await newResult; },
  });
  load(c, 'core/task-queue.js');
  const releaseOldMutation = c.tryBeginChatMutation('A');
  const oldTask = { type: 'private', charKey: 'A', taskId: 'old' };
  queue.generationQueue = [oldTask];
  const oldProcessor = c.startQueueProcessor();
  oldTask._cancelled = true;
  queue.isQueueRunning = false;
  queue.queueProcessorToken = null;
  queue.generationQueue = [];
  c.resetGuard('chat_changed');
  queue.generationQueue = [{ type: 'private', charKey: 'A', taskId: 'new' }];
  const newProcessor = c.startQueueProcessor();
  await new Promise((resolve) => setImmediate(resolve));
  releaseOldMutation();
  await oldProcessor;
  assert.deepEqual(calls, ['new']);
  assert.equal(queue.isQueueRunning, true);
  assert.equal(queue.activeTaskId, 'new');
  finishNew();
  await newProcessor;
  assert.equal(queue.isQueueRunning, false);
});
