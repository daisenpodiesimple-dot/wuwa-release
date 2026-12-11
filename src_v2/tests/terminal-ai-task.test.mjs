import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const TERMINAL_CORE_DIR = path.resolve(__dirname, '../packages/terminal/core');

const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const origConsole = { log: console.log, info: console.info, debug: console.debug };
const mockEnv = {
  chatVars: {}, globalVars: {}, mvuData: null, notifyCalls: [], logCalls: [],
  generateCalls: [], stopByIdCalls: [], stopAllCalls: 0, viewRefreshes: [],
};

function resetEnv() {
  mockEnv.chatVars = {
    feixun_logs: {}, fx_groups: { group_1: { name: '黑海岸频道', members: ['漂泊者', '秧秧', '炽霞'] } },
    fx_unread: {}, fx_summaries: {}, fx_unavailable_chars: {}, fx_proactive_state: {},
  };
  mockEnv.globalVars = {
    fx_global_config: {
      retain_raw_count: 10, exclude_summary_count: 0, summary_chunk_size: 10,
      jb_enhance: true, allow_rel_change: true, proactive_notify: true,
      fx_custom_api: { enabled: false, thinking_mode: 'gemini', thinking_mode_auto: false },
      proactive: { enabled: true },
    },
  };
  mockEnv.mvuData = {
    stat_data: {
      世界: { 当前时间: '新历624年 3月12日 周三 14:30', 所在地点: '今州城' },
      玩家: { 贝币: 1000, 是否是漂泊者: true },
      角色: {
        秧秧: { 联系方式: true, 对主角关系: { 好感度: 50, 信任度: 40, 亲密度: 10 } },
        炽霞: { 联系方式: true, 对主角关系: { 好感度: 40, 信任度: 30, 亲密度: 5 } },
      },
      剧情: { 剧情权重: 500 },
    },
  };
  mockEnv.notifyCalls = []; mockEnv.logCalls = []; mockEnv.generateCalls = [];
  mockEnv.stopByIdCalls = []; mockEnv.stopAllCalls = 0; mockEnv.viewRefreshes = [];
}

globalThis.SillyTavern = { getContext: () => ({ name1: '漂泊者' }) };
globalThis.toastr = {
  info: (m) => mockEnv.notifyCalls.push(['info', m]), success: (m) => mockEnv.notifyCalls.push(['success', m]),
  warning: (m) => mockEnv.notifyCalls.push(['warning', m]), error: (m) => mockEnv.notifyCalls.push(['error', m]),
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
  getMvuData: () => clone(mockEnv.mvuData),
  replaceMvuData: async (next) => { mockEnv.mvuData = clone(next); },
};
globalThis.getLastMessageId = () => 0;
globalThis.getChatMessages = () => [{ message_id: 0, role: 'user', name: '漂泊者', message: '出发吧', data: {} }];
globalThis.stopGenerationById = async (id) => { mockEnv.stopByIdCalls.push(id); return true; };
globalThis.stopAllGeneration = async () => { mockEnv.stopAllCalls++; return true; };
globalThis.generateRaw = async (cfg) => {
  mockEnv.generateCalls.push(cfg);
  return '核对完成。</konatan_planning~><sms>收到</sms><elapsed>1</elapsed>';
};

// Isolate stdout console methods from Node --test child-v8 IPC framing on process.stdout
const captureStdoutLog = (...args) => mockEnv.logCalls.push(args.map(String).join(' '));
Object.assign(console, { log: captureStdoutLog, info: captureStdoutLog, debug: captureStdoutLog });

const { runAllRuntimeResets } = await import('../packages/terminal/core/services/store-kit.js');
const aiClient = await import('../packages/terminal/core/services/ai-client.js');
const taskRunner = await import('../packages/terminal/core/services/task-runner.js');
const { sharedQueue, uiState, uiHooks } = await import('../packages/terminal/core/state.js');
const { shieldGenerateConfig, handleTerminalShieldSettingsReady, getInFlightMarkers } = await import('../packages/terminal/core/prompt-shield.js');
const genStop = await import('../packages/terminal/core/generation-stop.js');
const aiGen = await import('../packages/terminal/core/ai-generate.js');
const taskQueue = await import('../packages/terminal/core/task-queue.js');
const { processPrivateTask, processGroupTask } = await import('../packages/terminal/core/chat-reply-runner.js');
const { processPokeTask } = await import('../packages/terminal/core/poke-runner.js');
const { processProactiveTask } = await import('../packages/terminal/core/proactive-engine.js');
const { fxExecuteSummaryChunk } = await import('../packages/terminal/core/summary-engine.js');

beforeEach(() => {
  resetEnv();
  taskRunner.clearTaskRuntimeState({ clearHandlers: false });
  globalThis.generateRaw = async (cfg) => {
    mockEnv.generateCalls.push(cfg);
    return '核对完成。</konatan_planning~><sms>收到</sms><elapsed>1</elapsed>';
  };
  uiState.currentChatChar = null;
  uiState.activeRootTab = 'feixun';
  uiState.activeDiscoverSubView = null;
  Object.assign(uiHooks, {
    updateGlobalBannerUI: () => {}, updateCurrentTimeBarUI: () => {}, updateFloatingBallBadge: () => {},
    buildContactList: () => mockEnv.viewRefreshes.push('contacts'),
    renderChatMessages: (c) => mockEnv.viewRefreshes.push(`chat:${c}`),
    updateChatRelBarUI: () => {}, syncTypingBubbleUI: () => {}, triggerPokeShake: () => {},
    showBallNotify: () => {}, renderBountyView: () => mockEnv.viewRefreshes.push('bounty'),
    renderOracleView: () => mockEnv.viewRefreshes.push('oracle'),
    renderMomentsView: () => mockEnv.viewRefreshes.push('moments'),
    renderForumView: () => mockEnv.viewRefreshes.push('forum'),
    isPanelVisible: () => false,
  });
});

after(() => { taskRunner.clearTaskRuntimeState({ clearHandlers: false }); Object.assign(console, origConsole); });

test('ai-client: 4 类软失败特征检测、重试恢复与耗尽报错，且无 PVP 文案', async () => {
  const signatures = [
    'API错误: rate limit', '[API 错误] upstream busy',
    'OpenAI endpoint failed: 502', '生成失败，请稍后重试',
    '[请求失败: timeout]', '[Request Failed 500]',
    '<think>只有思考</think>', '   ',
  ];
  for (const sample of signatures) {
    assert.equal(aiClient.isAiSoftFailure(sample), true, `应判定软失败: ${sample}`);
  }
  assert.equal(aiClient.isAiSoftFailure('<think>ok</think><sms>早安</sms>'), false);

  // 逐一验证 4 个主错误特征均触发重试并最终抛出干净错误
  for (const sig of ['API错误', '[API 错误]', 'OpenAI endpoint failed', '生成失败']) {
    let calls = 0;
    let retryCount = 0;
    await assert.rejects(
      () => aiClient.requestAi({
        prompt: 'ping',
        maxAttempts: 3,
        retryDelayMs: 0,
        generateRawFn: async () => { calls++; return sig; },
        onRetry: () => { retryCount++; },
      }),
      (err) => err?.code === 'FX_AI_SOFT_FAILURE' && err.message.includes(sig)
    );
    assert.equal(calls, 3);
    assert.equal(retryCount, 2);
  }

  // 第 1 次软失败 -> 第 2 次成功
  let seq = 0;
  const recovered = await aiClient.requestAi({
    prompt: 'hello',
    maxAttempts: 3,
    retryDelayMs: 0,
    generateRawFn: async () => (++seq === 1 ? 'OpenAI endpoint failed' : '<think>思路</think><sms>来了</sms>'),
  });
  assert.equal(recovered.ok, true);
  assert.equal(recovered.attempts, 2);
  assert.equal(recovered.visibleText, '<sms>来了</sms>');

  // 确认 prompt-shield 与所有编辑文件不含 PVP
  for (const rel of [
    'prompt-shield.js', 'ai-generate.js', 'generation-stop.js', 'task-queue.js',
    'task-runners.js', 'chat-reply-runner.js', 'poke-runner.js', 'proactive-engine.js',
    'summary-engine.js', 'services/ai-client.js', 'services/task-runner.js',
  ]) {
    const content = fs.readFileSync(path.join(TERMINAL_CORE_DIR, rel), 'utf8');
    assert.equal(/\bPVP\b/i.test(content), false, `${rel} 不得包含 PVP 文案`);
  }
});

test('ai-client: extractJsonObject / extractJsonArray 与 requestAiJson 噪声容错重试', async () => {
  const noisyObj = `<think>草稿 {"fake": true}</think>
说明文字 {非JSON}
\`\`\`json
{"posts": [{"author": "秧秧", "text": "晴天",}],}
\`\`\`
完毕`;
  assert.deepEqual(aiClient.extractJsonObject(noisyObj), { posts: [{ author: '秧秧', text: '晴天' }] });
  assert.deepEqual(aiClient.extractJsonArray('前缀 [1, 2, 3,] 尾注'), [1, 2, 3]);
  assert.equal(aiClient.extractJsonObject('完全没有JSON'), null);

  let jsonTry = 0;
  const jsonRes = await aiClient.requestAiJson({
    prompt: 'give json',
    maxAttempts: 3,
    retryDelayMs: 0,
    generateRawFn: async () => (++jsonTry === 1 ? '抱歉，格式出错了' : '```json\n{"items": [1, 2,],}\n```'),
    validateJson: (obj) => Array.isArray(obj.items) && obj.items.length === 2,
  });
  assert.equal(jsonRes.ok, true);
  assert.equal(jsonRes.attempts, 2);
  assert.deepEqual(jsonRes.data, { items: [1, 2] });
});

test('ai-client & prompt-shield: AbortSignal 取消、护盾 marker 入 sharedQueue 与 SETTINGS_READY 联动', async () => {
  const { config: shielded, release } = shieldGenerateConfig({
    ordered_prompts: [{ role: 'system', content: 'CRITICAL INSTRUCTIONS: hello' }],
    user_input: '测试内容',
    custom_api: { temperature: 1 },
  });
  assert.equal(sharedQueue.inFlightMarkers instanceof Map, true);
  assert.equal(getInFlightMarkers().size, 1);
  assert.ok(shielded.ordered_prompts[0].content.includes('CRITICAL<!--'));

  const readyPayload = { messages: [{ role: 'system', content: shielded.ordered_prompts[0].content }], temperature: 1 };
  handleTerminalShieldSettingsReady(readyPayload);
  release();
  assert.equal(getInFlightMarkers().size, 0);

  // AbortSignal 在重试退避阶段立即中止（不应等到 5000ms）
  const ac = new AbortController();
  let calls = 0;
  const t0 = Date.now();
  const res = await aiClient.requestAi({
    prompt: 'abort test',
    signal: ac.signal,
    maxAttempts: 3,
    retryDelayMs: 5000,
    generateRawFn: async () => {
      calls++;
      setTimeout(() => ac.abort(), 15);
      throw new Error('transient');
    },
  });
  assert.equal(res.ok, false);
  assert.equal(res.cancelled, true);
  assert.equal(calls, 1);
  assert.ok(Date.now() - t0 < 1000);
});

test('task-runner & task-queue: 声明式注册、防重入队、sharedQueue 状态清理与 generation-stop 跨处理器取消', async () => {
  const unreg = taskRunner.registerTaskHandler('demo_singleton', {
    dedupeKey: (t) => t.payload?.key || '',
    getLabel: (t) => `执行:${t.payload?.key}`,
    run: async (t) => { await new Promise((r) => setTimeout(r, t.payload?.delayMs || 10)); },
    onCancel: ({ reason }) => mockEnv.viewRefreshes.push(`cancel:demo:${reason}`),
  });

  try {
    assert.ok(taskRunner.getTaskHandler('demo_singleton'));
    assert.ok(taskRunner.listTaskHandlers().some((h) => h.type === 'demo_singleton'));

    let slowStarted;
    const waitStart = new Promise((r) => { slowStarted = r; });
    const unregSlow = taskRunner.registerTaskHandler('demo_slow', {
      allowConcurrent: false, getLabel: () => '慢任务',
      run: async () => { slowStarted(); await new Promise((r) => setTimeout(r, 60)); },
      onCancel: () => mockEnv.viewRefreshes.push('cancel:demo_slow'),
    });

    const id1 = await taskQueue.enqueueTask({ type: 'demo_slow', charKey: 'k1', payload: {} });
    const dupId = await taskQueue.enqueueTask({ type: 'demo_slow', charKey: 'k1', payload: {} });
    assert.ok(id1);
    assert.equal(dupId, null);
    assert.equal(taskRunner.isTaskInFlight('demo_slow'), true);

    await waitStart;
    const stopped = genStop.stopTasksByType('demo_slow');
    assert.equal(stopped, 1);
    assert.equal(sharedQueue.cancelledGenIds.has(id1), true);
    assert.equal(genStop.isGenerationCancelled(id1), true);
    assert.ok(mockEnv.viewRefreshes.includes('cancel:demo_slow'));

    // 等待队列清理并测试 dedupeKey、stopTaskById、stopGroupTasks 与 stopAllQueueTasks
    await new Promise((r) => setTimeout(r, 70));
    unregSlow();
    const unregGrp = taskRunner.registerTaskHandler('demo_grp', {
      isChatTask: true, groupInterruptible: true,
      run: async () => new Promise((r) => setTimeout(r, 80)),
      onCancel: ({ reason }) => mockEnv.viewRefreshes.push(`cancel:grp:${reason}`),
    });
    const d1 = await taskQueue.enqueueTask({ type: 'demo_singleton', charKey: 'c1', payload: { key: 'k1', delayMs: 80 } });
    assert.equal(await taskQueue.enqueueTask({ type: 'demo_singleton', charKey: 'c1', payload: { key: 'k1' } }), null);
    const d2 = await taskQueue.enqueueTask({ type: 'demo_singleton', charKey: 'c2', payload: { key: 'k2', delayMs: 80 } });
    const g1 = await taskQueue.enqueueTask({ type: 'demo_grp', charKey: 'group_1', payload: {} });
    assert.ok(d1 && d2 && g1);
    assert.equal(genStop.stopTaskById(d2), true);
    assert.equal(genStop.stopGroupTasks('group_1'), 1);
    await genStop.stopAllQueueTasks({ silent: true });
    assert.ok(mockEnv.viewRefreshes.includes('cancel:demo:stop_all'));
    assert.ok(mockEnv.viewRefreshes.includes('cancel:grp:stop_group'));
    unregGrp();

    // 确认 runAllRuntimeResets 清理 sharedQueue 内全部瞬态状态
    shieldGenerateConfig({ user_input: 'marker-keep' });
    genStop.abortGenerationByIds(['gen_x_1']);
    sharedQueue.inFlightGenIds.add('gen_x_2');
    assert.ok(sharedQueue.inFlightMarkers.size > 0);
    assert.ok(sharedQueue.cancelledGenIds.has('gen_x_1'));

    runAllRuntimeResets('chat_changed');
    assert.equal(sharedQueue.inFlightMarkers.size, 0);
    assert.equal(sharedQueue.cancelledGenIds.size, 0);
    assert.equal(sharedQueue.inFlightGenIds.size, 0);
    assert.equal(sharedQueue.generationQueue.length, 0);
    assert.equal(sharedQueue.isQueueRunning, false);
  } finally {
    unreg();
  }
});

test('migrated runners: 私聊/群聊/戳一戳/主动消息/记忆归档走通 ai-client 与 task-runner', async () => {
  // 1. 私聊回复 + <rel> + <elapsed>
  globalThis.generateRaw = async () => '核对完成。</konatan_planning~><think>thinking</think><sms>早安呀</sms><elapsed>2</elapsed><rel fav="1" trust="1" intimacy="0"/>';
  sharedQueue.isQueueRunning = true;
  sharedQueue.activeTaskId = 't_priv';
  await processPrivateTask({
    taskId: 't_priv', type: 'private', charKey: '秧秧',
    payload: { charKey: '秧秧', userName: '漂泊者', gameTime: '新历624年 3月12日 周三 14:30', displayName: '秧秧', charSignature: '清风', msgCount: 1 },
  });
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'].length, 1);
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'][0].content, '早安呀');
  assert.equal(mockEnv.mvuData.stat_data['角色']['秧秧']['对主角关系']['好感度'], 51);

  // 2. 戳一戳含 {{poke}}
  globalThis.generateRaw = async () => '核对完成。</konatan_planning~><sms>{{poke}}别戳啦</sms><elapsed>1</elapsed>';
  sharedQueue.activeTaskId = 't_poke';
  await processPokeTask({
    taskId: 't_poke', type: 'poke', charKey: '秧秧',
    payload: { charKey: '秧秧', targetName: '秧秧', userName: '漂泊者', gameTime: '新历624年 3月12日 周三 14:32' },
  });
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'].some((m) => m.type === 'poke'), true);
  assert.equal(mockEnv.chatVars.feixun_logs['秧秧'].some((m) => m.content === '别戳啦'), true);

  // 3. 主动消息 <fx_skip>
  globalThis.generateRaw = async () => '核对完成。</konatan_planning~><fx_skip></fx_skip>';
  sharedQueue.activeTaskId = 't_pro';
  await processProactiveTask({
    taskId: 't_pro', type: 'proactive', charKey: '炽霞',
    payload: { charKey: '炽霞', userName: '漂泊者', gameTime: '新历624年 3月12日 周三 14:33', displayName: '炽霞', charSignature: '冲锋', msgCount: 1 },
  });
  assert.equal(Boolean(mockEnv.chatVars.fx_unavailable_chars['炽霞']), true);

  // 4. 群聊回复
  globalThis.generateRaw = async () => '核对完成。</konatan_planning~><sms>群里真热闹</sms><elapsed>1</elapsed>';
  sharedQueue.activeTaskId = 't_grp';
  await processGroupTask({
    taskId: 't_grp', type: 'group', charKey: 'group_1',
    payload: {
      charKey: 'group_1', currentSpeaker: '秧秧', gameTime: '新历624年 3月12日 周三 14:33',
      groupInfo: mockEnv.chatVars.fx_groups.group_1, emojiListText: '', msgCount: 1, hasSpoken: ['秧秧'],
    },
  });
  assert.equal(mockEnv.chatVars.feixun_logs['group_1'].length, 1);
  await genStop.stopAllQueueTasks({ silent: true });
  genStop.stopSummaryTasks({ silent: true });

  // 5. 记忆归档总结（含软失败自动重试 + 落盘）
  let sumCalls = 0;
  globalThis.generateRaw = async () => (++sumCalls === 1 ? 'API错误' : '<content>漂泊者与秧秧互道早安并约定稍后联络。</content>');
  const sumRes = await fxExecuteSummaryChunk('秧秧', mockEnv.chatVars.feixun_logs['秧秧'].slice(0, 2), () => false);
  assert.equal(sumRes.ok, true);
  assert.equal(sumCalls, 2);
  assert.equal(mockEnv.chatVars.fx_summaries['秧秧'].length, 1);

  // 6. 缺失 generateRaw 时立刻返回 fatal 而不浪费重试
  const savedGenRaw = globalThis.generateRaw;
  delete globalThis.generateRaw;
  try {
    const fatalRes = await fxExecuteSummaryChunk('秧秧', mockEnv.chatVars.feixun_logs['秧秧'].slice(0, 1), () => false);
    assert.equal(fatalRes.ok, false);
    assert.equal(fatalRes.fatal, true);
  } finally {
    globalThis.generateRaw = savedGenRaw;
  }

  // 7. ai-generate 兼容门面 safeGenerate / fxDetectThinkingMode
  globalThis.generateRaw = async (cfg) => {
    mockEnv.generateCalls.push(cfg);
    return '核对完成。</konatan_planning~><sms>收到</sms><elapsed>1</elapsed>';
  };
  assert.equal(aiGen.fxDetectThinkingMode('gemini-2.5-pro'), 'gemini');
  assert.equal(aiGen.fxDetectThinkingMode('deepseek-r1'), 'deepseek');
  sharedQueue.isQueueRunning = true;
  sharedQueue.activeTaskId = 't_safe';
  const safeOut = await aiGen.safeGenerate('hi', '秧秧', 't_safe', '秧秧');
  assert.equal(safeOut, '核对完成。</konatan_planning~><sms>收到</sms><elapsed>1</elapsed>');
  assert.equal(aiGen.stripThinkTags(safeOut), '<sms>收到</sms><elapsed>1</elapsed>');
});
