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

test('正常生成排队允许发送，撤回删除锁进行中精准拦截并保留草稿且温和禁用发送按钮', async () => {
  const { context: c, queue, notices } = setup();
  // 1. 正常排队/处理中：isChatMutationInProgress 为 false，checkChatSendAllowed 放行
  queue.generationQueue = [{ type: 'private', charKey: 'A' }];
  const releaseTask = c.trackChatTask({ type: 'private', charKey: 'A' });
  assert.equal(c.isChatMutationBlocked('A'), true);
  assert.equal(c.isChatMutationInProgress('A'), false);
  assert.equal(c.checkChatSendAllowed('A'), true);
  releaseTask();
  queue.generationQueue = [];

  // 2. 修改锁进行中：仅锁定对应会话发送，其他会话不受影响
  const releaseMut = c.tryBeginChatMutation('A');
  assert.equal(c.isChatMutationInProgress('A'), true);
  assert.equal(c.isChatMutationInProgress('B'), false);
  assert.equal(c.checkChatSendAllowed('B'), true);
  assert.equal(c.checkChatSendAllowed('A'), false);
  assert.equal(notices.at(-1)[0], 'warning');

  // 3. UI 按钮温和禁用：仅设 aria-disabled 与提示 title，不写死 disabled，解锁后恢复原标题与 disabled 状态
  const mkBtn = (id, title, disabled = false) => {
    const attrs = new Map([['title', title]]);
    return {
      id, dataset: {}, disabled,
      hasAttribute: (k) => attrs.has(k), getAttribute: (k) => attrs.get(k) ?? null,
      setAttribute: (k, v) => attrs.set(k, String(v)), removeAttribute: (k) => attrs.delete(k),
    };
  };
  const sendBtn = mkBtn('fx-send-btn', '发送并触发回复', false);
  const newlineBtn = mkBtn('fx-newline-btn', '仅发出（暂不触发回复）', true);
  c.uiState.currentChatChar = 'A';
  c.getHostDoc = () => ({ querySelectorAll: () => [sendBtn, newlineBtn] });
  load(c, 'ui/chat-mutation-ui.js');

  c.refreshChatMutationControls();
  assert.equal(sendBtn.getAttribute('aria-disabled'), 'true');
  assert.equal(sendBtn.getAttribute('title'), '正在完成撤回或删除同步，请稍候再发送。');
  assert.equal(sendBtn.disabled, false, '发送按钮不应设置 disabled 以便点击提示且保留原有状态');
  assert.equal(newlineBtn.getAttribute('aria-disabled'), 'true');
  assert.equal(newlineBtn.disabled, true, '原有 disabled 状态必须保留');

  // 正常排队时不应禁用发送按钮
  releaseMut();
  queue.generationQueue = [{ type: 'private', charKey: 'A' }];
  c.refreshChatMutationControls();
  assert.equal(sendBtn.hasAttribute('aria-disabled'), false);
  assert.equal(sendBtn.getAttribute('title'), '发送并触发回复');
  assert.equal(newlineBtn.hasAttribute('aria-disabled'), false);
  assert.equal(newlineBtn.disabled, true);
});

test('send-engine 入口在修改锁进行中拦截发送且不消耗 quietPending', async () => {
  const { context: c, notices } = setup();
  let appended = 0;
  let enqueued = 0;
  c.sharedQueue.quietPending = { A: [{ globalMsgId: 'g1', content: '未发出的静音消息' }] };
  Object.assign(c, {
    FEIXUN_DB: { emojis: [] },
    generateUUID: () => 'u1',
    getPlayerName: () => '漂泊者',
    getNextMsgId: () => '2',
    getFeixunLogs: () => ({ A: [{ msgId: '1', globalMsgId: 'g1', content: '未发出的静音消息' }] }),
    fxAppendLogsOptimistic: () => { appended++; },
    sanitizeGroup: async () => ({ members: [] }),
    getFxGlobalConfig: () => ({ group_responder_max: 1 }),
    calcMsgCount: () => 1,
    fxNormalizeEmojiName: (x) => x,
    getCurrentGameTime: () => '新历624年 1月1日 周一 12:00',
    getDisplayName: (x) => x,
    fxResolveSignature: () => '',
    buildEmojiPromptLine: () => '',
    shuffleArray: (a) => a,
    extractMentions: () => [],
    enqueueTask: () => { enqueued++; },
    ensureMvuContactTrue: async () => {},
    isCharUnavailableToday: () => false,
    emitLocalAutoReply: async () => {},
  });
  load(c, 'core/send-engine.js');
  const releaseMut = c.tryBeginChatMutation('A');
  c.handleQuietSendMessage('A', [{ type: 'text', content: '草稿' }]);
  await c.handleTriggerQuietReplies('A');
  await c.handlePrivateMessage('A', '你好');
  await c.handleGroupSendMessage('A', '群消息');
  await c.handleSendMessage('A', '你好');
  await c.handleSendMessageBatch('A', [{ type: 'text', content: '批发送' }]);
  assert.equal(appended, 0);
  assert.equal(enqueued, 0);
  assert.equal(c.sharedQueue.quietPending.A.length, 1, '被拦截时不得消耗 quietPending');
  assert.equal(notices.length, 6);
  releaseMut();
});

test('chat-actions-ui 点击发送与换行发送在修改锁期间拦截且 100% 保留草稿、附件与引用', async () => {
  const { context: c, notices } = setup();
  const listeners = new Map();
  const inputState = { val: '撤回回到输入框的草稿' };
  let sendCalls = 0;
  let quietSendCalls = 0;
  let clearedAttachment = 0;
  let clearedReply = 0;
  const makeEl = (id) => ({
    id, nodeType: 1, dataset: {}, _attrs: new Map([['title', '发送并触发回复']]),
    hasAttribute(k) { return this._attrs.has(k); },
    getAttribute(k) { return this._attrs.get(k) ?? null; },
    setAttribute(k, v) { this._attrs.set(k, String(v)); },
    removeAttribute(k) { this._attrs.delete(k); },
    addEventListener(t, fn) { if (!listeners.has(id)) listeners.set(id, []); listeners.get(id).push({ t, fn }); },
    removeEventListener() {},
  });
  const elements = {
    'fx-send-btn': makeEl('fx-send-btn'),
    'fx-newline-btn': makeEl('fx-newline-btn'),
    'fx-reply-bar-close': makeEl('fx-reply-bar-close'),
  };
  const doc = {
    activeElement: null,
    getElementById: (id) => elements[id] || null,
    querySelectorAll: () => [elements['fx-send-btn'], elements['fx-newline-btn']],
  };
  const jq = (sel) => {
    if (sel === '#fx-input') {
      return {
        length: 1, 0: { value: inputState.val },
        val: (v) => (v === undefined ? inputState.val : ((inputState.val = v), jq(sel))),
        css: () => jq(sel),
      };
    }
    if (sel === '#fx-send-btn') return Object.assign([elements['fx-send-btn']], { attr: () => {} });
    if (sel === '#fx-newline-btn') return { toggleClass: () => {} };
    if (sel === '#fx-quiet-badge') return { text: () => ({ show: () => {} }), hide: () => {} };
    if (sel === '#fx-send-icon') return { removeClass: () => ({ addClass: () => {} }) };
    if (sel === '#fx-reply-bar' || sel === '#fx-reply-bar-text' || sel === '#fx-plus-drawer') {
      return { hide: () => { clearedReply++; }, text: () => {}, removeClass: () => {}, css: () => {} };
    }
    return { length: 0, each: () => {}, addClass: () => {}, removeClass: () => {}, attr: () => {} };
  };
  class MockDisposableStore {
    add() {}
    listen(el, t, fn) { el?.addEventListener?.(t, fn); }
    dispose() {}
  }
  Object.assign(c, {
    DisposableStore: MockDisposableStore,
    escHtml: (s) => String(s ?? ''),
    getHostDoc: () => doc,
    getJQ: () => jq,
    getPlayerName: () => '漂泊者',
    withStoreLock: async (fn) => fn(),
    getFeixunLogs: () => ({ A: [] }),
    saveFeixunLogs: async () => {},
    fxFindLastValidTime: () => '',
    fxWashEmojiTags: (s) => s,
    getDisplayName: (s) => s,
    fxGetQuietPending: () => [],
    handleQuietSendMessage: () => { quietSendCalls++; },
    handleTriggerQuietReplies: () => {},
    handleGroupSendMessage: () => {},
    handleSendMessage: () => { sendCalls++; },
    handleSendMessageBatch: () => { sendCalls++; },
    updateBatchBarUI() {},
    fxExitBatchMode() {},
    fxBatchDelete: async () => {},
    openModal: () => null,
    closeModal() {},
    showToast() {},
    formatChatMediaSummary: (s) => s,
    insertMentionToken() {},
    resetMentionState() {},
    restoreMentionsFromText() {},
    clearPendingAttachment: () => { clearedAttachment++; },
    setPendingAttachment() {},
    demoteTopBarsIntoInput() {},
    closePlusDrawer() {},
    resetComposerTokens() {},
    registerReplyToken: () => ({ text: '' }),
    hasRegisteredInlineTokens: () => false,
    parseComposerDraft: (v) => (v ? [{ type: 'text', content: v }] : []),
    materializeComposerParts: async (p) => p,
    insertReplyTokenOnCaretLine() {},
    buildRestoredDraftFromMessages: () => ({}),
    setTimeout,
    clearTimeout,
  });
  c.uiState.currentChatChar = 'A';
  c.uiState.pendingAttachment = { charKey: 'A', type: 'photo', photo: { url: 'x.png' } };
  c.uiState.pendingReply = { charKey: 'A', msgId: 'm1', senderName: '秧秧', content: '在吗' };
  load(c, 'ui/chat-mutation-ui.js');
  load(c, 'ui/chat-actions-ui.js');

  c.bindChatSendAndBatchBar(doc, jq);
  const releaseMut = c.tryBeginChatMutation('A');
  assert.equal(c.isChatMutationInProgress('A'), true);

  for (const btnId of ['fx-send-btn', 'fx-newline-btn']) {
    const clickFn = listeners.get(btnId)?.find((x) => x.t === 'click')?.fn;
    assert.ok(clickFn, `${btnId} 应已绑定 click`);
    await clickFn();
    assert.equal(inputState.val, '撤回回到输入框的草稿', `${btnId} 被拦截后不得清空输入框草稿`);
    assert.ok(c.uiState.pendingAttachment, `${btnId} 被拦截后不得清空附件`);
    assert.ok(c.uiState.pendingReply, `${btnId} 被拦截后不得清空引用`);
  }
  assert.equal(sendCalls, 0);
  assert.equal(quietSendCalls, 0);
  assert.equal(clearedAttachment, 0);
  assert.equal(clearedReply, 0);
  assert.equal(notices.length, 2);

  releaseMut();
  const sendClick = listeners.get('fx-send-btn')?.find((x) => x.t === 'click')?.fn;
  await sendClick();
  assert.equal(sendCalls, 1, '修改锁释放后点击发送应正常发送');
});

test('等待修改锁期间停止队列或取消任务可立刻唤醒 waitForChatMutation 并避免任务执行与悬浮球残留', async () => {
  const { context: c, queue } = setup();
  const executed = [];
  const ballClasses = new Set();
  c.uiState.floatingBall = {
    find: () => ({
      addClass: (cls) => ballClasses.add(cls),
      removeClass: (cls) => ballClasses.delete(cls),
    }),
  };
  Object.assign(c, {
    getHostWin: () => ({}), resolveApiFn: () => null, syncSharedQueueLength() {},
    getTaskHandler: () => ({ isChatTask: false }), isChatTaskType: () => false,
    isGroupInterruptibleTaskType: () => false, notifyTaskCancelHandlers() {},
    wakeAllRedPacketClaimTasks() {}, ensureBuiltinTaskHandlers() {},
    registerTaskRuntimeReset() {}, getFxGlobalConfig: () => ({}),
    shouldTaskYieldToMainChat: () => false, resolveTaskStatusText: () => '生成中...',
    dispatchFeixunSync: async () => {}, notifyTaskCompleteHandler: async () => {},
    notifyQueueIdleHandlers: async () => {}, checkAndEnqueueSummaries() {},
    executeRegisteredTask: async (task) => { executed.push(task.taskId); },
    setTimeout, clearTimeout,
  });
  load(c, 'core/generation-stop.js');
  load(c, 'core/task-queue.js');

  const releaseMut = c.tryBeginChatMutation('A');
  const task1 = { type: 'private', charKey: 'A', taskId: 't1' };
  const task2 = { type: 'private', charKey: 'B', taskId: 't2' };
  queue.generationQueue = [task1, task2];
  const proc = c.startQueueProcessor();
  await new Promise((r) => setImmediate(r));
  assert.equal(queue.currentTaskDesc, '等待当前操作完成...');
  assert.equal(ballClasses.has('fx-generating'), true);

  // stopTaskById 真实取消队头任务并唤醒 waitForChatMutation：t1 跳过，t2 正常执行
  assert.equal(c.stopTaskById('t1'), true);
  await proc;
  assert.deepEqual(executed, ['t2']);
  assert.equal(queue.generationQueue.length, 0);
  assert.equal(ballClasses.has('fx-generating'), false);

  // stopAllQueueTasks 真实作废整队列：立即唤醒退出、置空 queueProcessorToken 并清理悬浮球 .fx-generating
  const task3 = { type: 'private', charKey: 'A', taskId: 't3' };
  queue.generationQueue = [task3];
  const proc2 = c.startQueueProcessor();
  await new Promise((r) => setImmediate(r));
  assert.equal(ballClasses.has('fx-generating'), true);
  await c.stopAllQueueTasks({ silent: true });
  assert.equal(queue.queueProcessorToken, null);
  assert.equal(ballClasses.has('fx-generating'), false, 'stopAllQueueTasks 置空 token 后必须同步清除 .fx-generating');
  await proc2;
  assert.deepEqual(executed, ['t2']);
  releaseMut();
});

test('send-delete 单步清理超时兜底不会锁死 releaseMutation', async () => {
  const { context: c } = setup();
  const logs = { A: [{ msgId: '1', isUser: true, content: '你好' }] };
  let syncCalls = 0;
  const warns = [];
  c.console = { warn: (...args) => warns.push(args.join(' ')), log() {}, error() {} };
  Object.assign(c, {
    getFeixunLogs: () => logs,
    getFxSummaries: () => ({}),
    getDisplayName: (k) => k,
    summarizeMessagesRelDeltas: () => ({ hasChange: false }),
    withStoreLock: async (fn) => fn(),
    persistShrunkFeixunState: async () => {},
    fxPurgePendingLogs() {},
    fxPurgeQuietPending() {},
    deletePhysicalFeixunMessages: () => new Promise(() => {}), // 故意永不 resolve 模拟卡死
    rollbackFeixunRelationDeltas: async () => null,
    rollbackAndEraseLedgerEntries: async () => {},
    dispatchFeixunSync: async () => { syncCalls++; },
    setTimeout,
    clearTimeout,
  });
  c.uiHooks._cleanupStepTimeoutMs = 20;
  c.uiHooks.confirmDialog = async () => true;
  c.uiHooks.restoreDraftFromMessages = () => {};
  c.uiHooks.updateSendButtonIcon = () => {};
  c.uiHooks.renderChatMessages = () => {};
  c.uiHooks.updateChatRelBarUI = () => {};
  load(c, 'core/send-delete.js');

  await c.fxEditMessage('A', '1');
  assert.equal(c.isChatMutationInProgress('A'), false, '超时后 finally 必须释放修改锁');
  assert.equal(syncCalls, 1, '超时跳过卡死步骤后应继续后续同步收尾');
  assert.ok(warns.some((w) => w.includes('超时')), '应打印超时告警');
});

test('群聊静音发送后再发单条消息时，立即消耗 quietPending 并恢复骰子且隐藏角标', async () => {
  const { context: c } = setup();
  const groupId = 'group_test_1';
  const logs = { [groupId]: [] };
  const enqueued = [];
  let uuidSeq = 0;
  let resolveSanitize = null;
  let iconUpdateCalls = 0;
  c.uiState.currentChatChar = groupId;
  c.sharedQueue.quietPending = {};
  Object.assign(c, {
    FEIXUN_DB: { emojis: [] },
    generateUUID: () => `gid_${++uuidSeq}`,
    getPlayerName: () => '漂泊者',
    getNextMsgId: (arr) => String((arr?.length || 0) + 1),
    getFeixunLogs: () => logs,
    fxAppendLogsOptimistic: (ck, entries) => { logs[ck] = (logs[ck] || []).concat(entries); },
    sanitizeGroup: () => new Promise((resolve) => { resolveSanitize = resolve; }),
    getFxGlobalConfig: () => ({ group_responder_max: 2 }),
    calcMsgCount: () => 1,
    fxNormalizeEmojiName: (x) => x,
    getCurrentGameTime: () => '新历624年 1月1日 周一 12:00',
    getDisplayName: (x) => x,
    fxResolveSignature: () => '',
    buildEmojiPromptLine: () => '',
    shuffleArray: (a) => a,
    extractMentions: () => [],
    enqueueTask: (t) => enqueued.push(t),
    ensureMvuContactTrue: async () => {},
    isCharUnavailableToday: () => false,
    emitLocalAutoReply: async () => {},
  });
  c.uiHooks.renderChatMessages = () => {};
  c.uiHooks.updateSendButtonIcon = () => { iconUpdateCalls++; };
  load(c, 'core/send-engine.js');

  c.handleQuietSendMessage(groupId, [{ type: 'text', content: '先静默发一条' }]);
  assert.equal(c.fxGetQuietPending(groupId).length, 1);
  assert.equal(iconUpdateCalls, 1, '静默发送后应同步刷新发送按钮');

  // 触发单条普通发送：sanitizeGroup 尚未 resolve 时 quietPending 必须已同步消耗完毕
  const sendPromise = c.handleSendMessage(groupId, '再发一条触发群聊');
  assert.equal(c.fxGetQuietPending(groupId).length, 0, 'await sanitizeGroup 前必须先同步消耗 quietPending');
  assert.equal(iconUpdateCalls, 2, '消耗 quietPending 时应同步触发按钮状态更新');

  resolveSanitize({ members: ['漂泊者', '莉莉'] });
  await sendPromise;
  assert.equal(enqueued.length, 1);
  assert.deepEqual([...enqueued[0].payload.batchIds], ['gid_1', 'gid_2'], '静默消息与新消息应合并进入同一批次');
});

test('chat-appearance.css 生成禁用态不会把默认隐藏的 .fx-poke-delete 强行显出', () => {
  const css = fs.readFileSync(new URL('../packages/terminal/ui/styles/chat-appearance.css', import.meta.url), 'utf8');
  assert.doesNotMatch(
    css,
    /#fx-main-panel\s+\[aria-disabled="true"\]\s*\{/,
    '通用 aria-disabled 规则不得直接覆盖未悬浮的 .fx-poke-delete opacity:0'
  );
  assert.match(css, /#fx-main-panel\s+\[aria-disabled="true"\]:not\(\.fx-poke-delete\)\s*\{[^}]*opacity:\s*0\.4/);
  assert.match(css, /#fx-main-panel\s+\.fx-msg-poke-wrapper:hover\s+\.fx-poke-delete\[aria-disabled="true"\]\s*\{[^}]*opacity:\s*0\.4/);
});

test('暂存发送后再发转账、红包或戳一戳触发回复时，同步消耗 quietPending 并刷新按钮状态', async () => {
  const { context: c } = setup();
  const logs = {
    A: [{ msgId: '1', globalMsgId: 'q_tx_1', content: '给你转点钱' }],
    group_rp: [{ msgId: '1', globalMsgId: 'q_rp_1', content: '发个红包' }],
    B: [{ msgId: '1', globalMsgId: 'q_pk_1', content: '在吗' }],
  };
  const enqueued = [];
  let iconUpdates = 0;
  let uuidSeq = 0;
  c.uiState.currentChatChar = 'group_rp';
  c.sharedQueue.quietPending = {
    A: [{ globalMsgId: 'q_tx_1', content: '给你转点钱' }],
    group_rp: [{ globalMsgId: 'q_rp_1', content: '发个红包' }],
    B: [{ globalMsgId: 'q_pk_1', content: '在吗' }],
  };
  Object.assign(c, {
    FEIXUN_DB: { emojis: [] },
    generateUUID: () => `u_${++uuidSeq}`,
    getPlayerName: () => '漂泊者',
    getNextMsgId: (arr) => String((arr?.length || 0) + 1),
    getFeixunLogs: () => logs,
    saveFeixunLogs: async () => {},
    withStoreLock: async (fn) => fn(),
    fxAppendLogsOptimistic: (ck, entries) => { logs[ck] = (logs[ck] || []).concat(entries); },
    sanitizeGroup: async () => ({ name: '测试群', members: ['漂泊者', '莉莉'] }),
    getFeixunGroups: () => ({ group_rp: { name: '测试群', members: ['漂泊者', '莉莉'] } }),
    getFxGlobalConfig: () => ({ group_responder_max: 2 }),
    calcMsgCount: () => 1,
    fxNormalizeEmojiName: (x) => x,
    getCurrentGameTime: () => '新历624年 1月1日 周一 12:00',
    getDisplayName: (x) => x,
    fxResolveSignature: () => '',
    buildEmojiPromptLine: () => '',
    getEmojiListText: () => '',
    shuffleArray: (a) => a,
    extractMentions: () => [],
    enqueueTask: (t) => enqueued.push(t),
    ensureMvuContactTrue: async () => {},
    isCharUnavailableToday: () => false,
    emitLocalAutoReply: async () => {},
    formatShellCredits: (n) => String(n),
    formatFeixunTransferTag: () => '[转账]',
    formatFeixunRedPacketTag: () => '[红包]',
    applyWalletTransaction: async () => ({ ok: true, balance: 9900, mvuLine: '' }),
    rollbackAndEraseLedgerEntries: async () => {},
    syncTransferGiftRecord: async () => '',
    deletePhysicalFeixunMessages: async () => {},
    dispatchFeixunSync: async () => {},
    appendPaymentSystemNotice: async () => {},
    applyAiTransferActions: async () => {},
    createPrefixedId: (p) => `${p}_1`,
    splitRedPacketAmounts: () => [50, 50],
    getUnscreenedGroupMembers: () => [],
    getEligibleGroupMembers: () => ['莉莉'],
    validatePlayerRedPacketInput: () => ({ ok: true, tot: 100, cnt: 2, group: { name: '测试群', members: ['漂泊者', '莉莉'] }, cleanNote: '大吉大利' }),
    buildPendingScheduleForRedPacket: () => [{ member: '莉莉', dueAt: Date.now() }],
    appendRedPacketLogEntry: async () => {},
    cancelGroupQueueTasks: () => {},
    enqueueRedPacketClaimTask: () => {},
    enqueueGroupAvailabilityScreen: async () => {},
    isWatchingChat: () => true,
    registerTaskHandler: () => {},
    isRedPacketReadyForReaction: () => true,
    triggerRedPacketGroupReaction: async () => {},
    wakeRedPacketClaimTask: () => {},
    appendRedPacketMvuLine: async () => {},
    applyDueRedPacketClaims: async () => {},
    markRedPacketReacted: async () => {},
    restoreClaimRollback: async () => {},
    restoreRefundRollback: async () => {},
    rollbackRedPacketMutation: async () => {},
    safeApplyWalletTransaction: async () => ({ ok: true }),
    requestAi: async () => ({ ok: false }),
    stripThinkTags: (x) => x,
    fxResolveAiExtractedTime: () => '',
    buildFeixunChatConfig: () => ({}),
    buildFeixunUserIdentityBlock: () => '',
    buildFeixunContext: () => '',
    getAntiMechPrompt: () => '',
    markCharUnavailableToday: () => {},
    fxPurgePendingLogs: () => {},
    getUnreadCounts: () => ({}),
    persistShrunkFeixunState: async () => {},
    saveUnreadCounts: async () => {},
  });
  c.uiHooks.renderChatMessages = () => {};
  c.uiHooks.triggerPokeShake = () => {};
  c.uiHooks.updateSendButtonIcon = () => { iconUpdates++; };
  load(c, 'core/send-engine.js');
  load(c, 'core/transfer-engine.js');
  load(c, 'core/redpacket-engine.js');
  load(c, 'core/poke-runner.js');

  const txRes = await c.sendPlayerTransfer('A', 100, '喝茶');
  assert.equal(txRes.ok, true);
  assert.equal(c.fxGetQuietPending('A').length, 0, '发送转账后应清空该会话 quietPending');
  assert.deepEqual([...enqueued[0].payload.batchIds], ['q_tx_1', 'u_1'], '转账任务应合并暂存消息 batchIds');

  const rpRes = await c.sendPlayerRedPacket('group_rp', { total: 100, count: 2, note: '大吉大利' });
  assert.equal(rpRes.ok, true);
  assert.equal(c.fxGetQuietPending('group_rp').length, 0, '群聊发红包后应清空该群 quietPending');

  await c.handlePokeAction('B', 'B');
  assert.equal(c.fxGetQuietPending('B').length, 0, '戳一戳触发回复后应清空该会话 quietPending');
  assert.equal(iconUpdates, 3, '转账、发红包、戳一戳均应同步触发按钮刷新');
});
