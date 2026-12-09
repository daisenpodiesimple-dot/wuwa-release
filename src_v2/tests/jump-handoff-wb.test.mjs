import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

import { ALLOWED_GLOBAL_KEYS } from '../shared/contracts/registry.js';
import {
  computeJumpContextPlan, computeSkippedVersions, buildJumpTransitionCommand, injectPromptToChatInput,
  activateSkippedSummaries, clearSkippedSummaries, getSkippedSummariesState, subscribeTempSummariesChanged,
} from '../packages/plot-logic/core/jump-handoff.js';
import { LOCAL_STORY_MAP, parseWorldbookEntriesToStoryMap } from '../packages/plot-logic/data/story-db.js';
import {
  SWITCHER_STATE, runtimeState, resetRuntimeTransientState, loadTempJumpBlue, registerUiHooks,
} from '../packages/worldbook-ctrl/core/state.js';
import {
  extractSummaryVersion, getStoryActivationState, resolveStoryEntryMeta, resolveSummaryEntryMeta,
} from '../packages/worldbook-ctrl/core/entry-scanner.js';
import { cleanupResidualAutoBlue, syncAutoBlueStrategies, toggleStrategy } from '../packages/worldbook-ctrl/core/blue-strategy-sync.js';
import { masterLoop } from '../packages/worldbook-ctrl/core/master-loop.js';
import {
  activateTempJumpSummaries, getTempJumpSummaryState, publishWuwaWbCtrl, unpublishWuwaWbCtrl,
} from '../packages/worldbook-ctrl/core/jump-summary-bridge.js';
import { bootWorldbookCtrl } from '../packages/worldbook-ctrl/index.js';

const MOCK_GLOBAL_KEYS = [
  'document', 'Event', 'CustomEvent', 'TavernHelper', 'getLastMessageId', 'getVariables',
  'updateVariablesWith', 'insertOrAssignVariables', 'deleteVariable', 'getCharWorldbookNames',
  'getWorldbook', 'updateWorldbookWith', 'getChatMessages', ALLOWED_GLOBAL_KEYS.WUWA_WB_CTRL,
];

let savedGlobals = {};
let savedAutoMode = true;
let savedSimpTrad = 'simp';

function createMockEventTarget() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      const set = listeners.get(ev?.type);
      if (!set) return true;
      for (const fn of [...set]) fn(ev);
      return true;
    },
  };
}

function setupWorldbookEnv(initialEntries, { depth = 4, chatVars = {}, globalVars = {} } = {}) {
  let entries = initialEntries.map((e) => ({
    ...e,
    strategy: { ...(e.strategy || { type: 'selective', keys: [] }) },
  }));
  let currentDepth = depth;
  const cVars = { ...chatVars };
  const gVars = { ...globalVars };
  const bus = createMockEventTarget();

  globalThis.CustomEvent = class MockCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.detail = init.detail;
    }
  };
  globalThis.addEventListener = bus.addEventListener;
  globalThis.removeEventListener = bus.removeEventListener;
  globalThis.dispatchEvent = bus.dispatchEvent;

  globalThis.getLastMessageId = () => currentDepth;
  globalThis.getChatMessages = () => [{ message_id: currentDepth, data: { stat_data: {} } }];
  globalThis.getCharWorldbookNames = () => ({ primary: 'WuWa WB', additional: [] });
  globalThis.getWorldbook = async () =>
    entries.map((e) => ({ ...e, strategy: { ...(e.strategy || {}) } }));
  globalThis.updateWorldbookWith = async (_book, updater) => {
    entries = updater(entries.map((e) => ({ ...e, strategy: { ...(e.strategy || {}) } })));
    return entries;
  };
  globalThis.getVariables = async (opts) => (opts?.type === 'chat' ? { ...cVars } : { ...gVars });
  globalThis.updateVariablesWith = async (updater, opts) => {
    const target = opts?.type === 'chat' ? cVars : gVars;
    const next = updater({ ...target });
    for (const k of Object.keys(target)) delete target[k];
    Object.assign(target, next || {});
    return target;
  };

  return {
    getEntries: () => entries,
    setDepth: (d) => {
      currentDepth = d;
    },
    getChatVarsSnapshot: () => ({ ...cVars }),
    getGlobalVarsSnapshot: () => ({ ...gVars }),
    bus,
  };
}

beforeEach(async () => {
  await globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME]?.['worldbook-ctrl']?.teardown?.();
  savedGlobals = Object.fromEntries(MOCK_GLOBAL_KEYS.map((k) => [k, Object.hasOwn(globalThis, k) ? globalThis[k] : undefined]));
  savedAutoMode = SWITCHER_STATE.autoMode;
  savedSimpTrad = SWITCHER_STATE.simpTradMode;
  resetRuntimeTransientState();
  runtimeState.manualBlueUids = [];
  runtimeState.autoBlueUids = [];
  registerUiHooks({
    refreshFloatingWindowContent: async () => {}, refreshUIIfOpen: () => {},
    loadDataAndRender: async () => {}, createFloatingWindow: () => {},
  });
});

afterEach(async () => {
  await globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME]?.['worldbook-ctrl']?.teardown?.();
  unpublishWuwaWbCtrl();
  resetRuntimeTransientState();
  runtimeState.manualBlueUids = [];
  runtimeState.autoBlueUids = [];
  SWITCHER_STATE.autoMode = savedAutoMode;
  SWITCHER_STATE.simpTradMode = savedSimpTrad;
  for (const k of MOCK_GLOBAL_KEYS) {
    if (savedGlobals[k] === undefined) delete globalThis[k];
    else globalThis[k] = savedGlobals[k];
  }
  delete globalThis.addEventListener;
  delete globalThis.removeEventListener;
  delete globalThis.dispatchEvent;
});

test('computeSkippedVersions 精确计算正向跨越版本、后日谈与排除 1.4', () => {
  const from = (version, partIdx = 0, isPostScript = false) => ({ version, partIdx, isPostScript });
  const to = (version, partIdx = 0, isPostScript = false) => ({ version, partIdx, isPostScript });
  assert.deepEqual(computeSkippedVersions(from('1.0', 0, false), to('2.0', 0, false), LOCAL_STORY_MAP), ['1.0', '1.1', '1.2', '1.3']);
  assert.deepEqual(computeSkippedVersions(from('1.0', 2, false), to('2.0', 0, false), LOCAL_STORY_MAP), ['1.1', '1.2', '1.3']);
  assert.deepEqual(computeSkippedVersions(from('1.0', 0, true), to('2.0', 0, false), LOCAL_STORY_MAP), ['1.1', '1.2', '1.3']);
  assert.deepEqual(computeSkippedVersions(from('1.3', 2, true), to('2.0', 0, true), LOCAL_STORY_MAP), ['2.0']);
  assert.deepEqual(computeSkippedVersions(from('1.0', 0, false), to('2.0', 2, true), LOCAL_STORY_MAP), ['1.0', '1.1', '1.2', '1.3', '2.0']);
  // P2-4: 同版本主线直跳本版后日谈需纳入本版梗概，已处于后日谈或非后日谈跳同版保持空
  assert.deepEqual(computeSkippedVersions(from('1.0', 0, false), to('1.0', 0, true), LOCAL_STORY_MAP), ['1.0']);
  assert.deepEqual(computeSkippedVersions(from('2.0', 0, false), to('2.0', 2, true), LOCAL_STORY_MAP), ['2.0']);
  assert.deepEqual(computeSkippedVersions(from('2.0', 0, true), to('2.0', 2, true), LOCAL_STORY_MAP), []);
  assert.deepEqual(computeSkippedVersions(from('2.0', 2, false), to('2.0', 0, false), LOCAL_STORY_MAP), []);
  assert.deepEqual(computeSkippedVersions(from('1.4', 0, false), to('1.3', 2, true), LOCAL_STORY_MAP), []);
  assert.deepEqual(computeSkippedVersions(from('2.2', 0, false), to('1.1', 0, false), LOCAL_STORY_MAP), []);

  const customRows = [
    { version: '1.0', vi: 0, pi: 0 }, { version: '1.0', vi: 0, pi: 1 }, { version: '1.3', vi: 1, pi: 0 },
    { version: '1.4', vi: 2, pi: 0, kind: '伴星', title: '椿伴星' }, { version: '2.0', vi: 3, pi: 0 },
  ];
  assert.deepEqual(computeSkippedVersions({ majorVerIdx: 0, partIdx: 0, isPostScript: false }, { majorVerIdx: 3, partIdx: 0, isPostScript: false }, customRows), ['1.0', '1.3']);
});

test('buildJumpTransitionCommand 生成克制自然衔接词且无底层实现泄露', () => {
  const prompt = buildJumpTransitionCommand({
    fromLabel: 'v1.0 Part 1: 但觉今州胜旧州 (上)',
    toVersion: '2.0',
    toTitle: '致缄默以欢歌 (上)',
    toPartNum: 1,
    toIsPostScript: false,
    targetScene: '黑海岸的重逢与低语::',
    skippedVersions: ['1.0', '1.1', '1.2', '1.3'],
    companionNote: '椿伴星已按旅途顺延经历。',
  });
  assert.ok(prompt.startsWith('[剧情跳转衔接]'));
  assert.ok(prompt.includes('v2.0 Part 1《致缄默以欢歌 (上)》'));
  assert.ok(prompt.includes('黑海岸的重逢与低语'));
  assert.ok(prompt.includes('v1.0、v1.1、v1.2、v1.3'));
  assert.ok(prompt.includes('椿伴星已按旅途顺延经历。'));
  for (const banned of ['MVU', 'stat_data', '_storyState', '世界书', '蓝灯', 'constant', 'selective']) {
    assert.equal(prompt.includes(banned), false, `不应泄露底层词: ${banned}`);
  }

  const psPrompt = buildJumpTransitionCommand({
    toVersion: 'v2.2',
    toTitle: '圣者，忤逆者，告死者',
    toIsPostScript: true,
    skippedVersions: [],
  });
  assert.ok(psPrompt.includes('v2.2《圣者，忤逆者，告死者》（后日谈）'));
  assert.equal(psPrompt.includes('阶段经历已按既定历程'), false);
});

test('injectPromptToChatInput 支持空值写入、空行追加、覆盖与缺失兜底', () => {
  assert.deepEqual(injectPromptToChatInput('hello'), {
    ok: false,
    reason: '未找到酒馆对话输入框 (#send_textarea)',
  });

  const eventsFired = [];
  let focused = false;
  const textarea = {
    value: '', ownerDocument: null,
    dispatchEvent: (ev) => eventsFired.push(ev.type),
    focus: () => { focused = true; },
  };
  globalThis.Event = class MockEvent {
    constructor(type, init) { this.type = type; this.bubbles = Boolean(init?.bubbles); }
  };
  globalThis.document = { querySelector: (sel) => (sel === '#send_textarea' ? textarea : null) };

  assert.equal(injectPromptToChatInput('   ').ok, false);

  const r1 = injectPromptToChatInput('[剧情跳转衔接]\n第一段');
  assert.equal(r1.ok, true);
  assert.equal(textarea.value, '[剧情跳转衔接]\n第一段');
  assert.equal(focused, true);
  assert.deepEqual(eventsFired, ['input', 'change']);

  const r2 = injectPromptToChatInput('第二段');
  assert.equal(r2.ok, true);
  assert.equal(textarea.value, '[剧情跳转衔接]\n第一段\n\n第二段');

  const r3 = injectPromptToChatInput('覆盖内容', { mode: 'replace' });
  assert.equal(r3.ok, true);
  assert.equal(textarea.value, '覆盖内容');
});

test('jump-handoff 在 worldbook-ctrl 未加载时优雅降级不崩溃', async () => {
  const act = await activateSkippedSummaries(['1.1']);
  assert.equal(act.ok, false);
  assert.equal(act.unavailable, true);

  const clr = await clearSkippedSummaries();
  assert.equal(clr.ok, false);
  assert.equal(clr.unavailable, true);

  const st = getSkippedSummariesState();
  assert.equal(st.active, false);
  assert.equal(st.unavailable, true);
});

test('worldbook-ctrl 临时梗概蓝灯：版本解析/简繁过滤/手动蓝灯保护/心跳自动回收与跨包事件', async () => {
  assert.equal(extractSummaryVersion('🎬️1.0🐉：但觉今州胜旧州'), '1.0');
  assert.equal(extractSummaryVersion('🎬️3.3上🏫：昨夜群星'), '3.3');
  assert.equal(extractSummaryVersion('🎬️3.3下🏫：在熔解的夜空下'), '3.3');
  assert.equal(extractSummaryVersion('🎬️3.4上🌙：(简)_边缘幻梦'), '3.4');

  const env = setupWorldbookEnv(
    [
      { uid: 1, name: '🎬️1.0🐉：但觉今州胜旧州', enabled: true, strategy: { type: 'selective', keys: ['v1.0'] } },
      { uid: 2, name: '🎬️1.1🐉：往岁乘霄醒惊蛰', enabled: true, strategy: { type: 'constant', keys: ['v1.1'] } },
      { uid: 3, name: '🎬️3.3上🏫：昨夜群星 (P1-P4)', enabled: true, strategy: { type: 'selective', keys: ['v3.3'] } },
      { uid: 4, name: '🎬️3.3下🏫：在熔解的夜空下 (P5-P7)', enabled: true, strategy: { type: 'selective', keys: ['v3.3'] } },
      { uid: 5, name: '🎬️3.4上🌙：[支线](简) 边缘幻梦', enabled: true, strategy: { type: 'selective', keys: ['v3.4'] } },
      { uid: 6, name: '🎬️3.4上🌙：[支线](繁) 邊緣幻夢', enabled: true, strategy: { type: 'selective', keys: ['v3.4'] } },
      { uid: 7, name: '🎬️3.5🦊：禁用条目', enabled: false, strategy: { type: 'selective', keys: ['v3.5'] } },
      { uid: 8, name: '🎬️3.4下🏫：我们选择天空 (P4-P5)', enabled: true, strategy: { type: 'selective', keys: ['v3.4'] } },
    ],
    { depth: 6 }
  );

  // uid 2 为用户手动常驻蓝灯，绝不能被临时接管或清除
  runtimeState.manualBlueUids = [2];
  SWITCHER_STATE.simpTradMode = 'simp';
  SWITCHER_STATE.autoMode = true;

  publishWuwaWbCtrl();
  assert.equal(Object.isFrozen(globalThis[ALLOWED_GLOBAL_KEYS.WUWA_WB_CTRL]), true);

  const eventSnapshots = [];
  const unsub = subscribeTempSummariesChanged((snap) => eventSnapshots.push(snap));

  const res1 = await activateSkippedSummaries(['1.0', '1.1', '3.3', '3.4', '3.5'], {
    ttlRounds: 1,
    sourceLabel: '跳转至 v3.6',
  });
  assert.equal(res1.ok, true);
  assert.equal(res1.activatedCount, 4); // uid 1, 3, 4, 8（排除手动 2、支线 5、繁体 6、禁用 7）
  assert.deepEqual(res1.versions, ['1.0', '3.3', '3.4']);
  assert.equal(res1.armedAtDepth, 6);
  assert.equal(res1.expireAtDepth, 8);
  assert.equal(eventSnapshots.length, 1);
  assert.equal(eventSnapshots[0].active, true);

  const mapByUid = () => new Map(env.getEntries().map((e) => [e.uid, e]));
  assert.equal(mapByUid().get(1).strategy.type, 'constant');
  assert.equal(mapByUid().get(2).strategy.type, 'constant');
  assert.equal(mapByUid().get(3).strategy.type, 'constant');
  assert.equal(mapByUid().get(4).strategy.type, 'constant');
  assert.equal(mapByUid().get(5).strategy.type, 'selective');
  assert.equal(mapByUid().get(6).strategy.type, 'selective');
  assert.equal(mapByUid().get(7).strategy.type, 'selective');
  assert.equal(mapByUid().get(8).strategy.type, 'constant');

  // getStoryActivationState 识别为 tempBlue
  assert.deepEqual(getStoryActivationState(mapByUid().get(3), '', ''), { active: true, mode: 'tempBlue' });
  assert.deepEqual(getStoryActivationState(mapByUid().get(2), '', ''), { active: true, mode: 'manualBlue' });

  // 持久化至聊天变量，模拟刷新恢复
  assert.deepEqual(env.getChatVarsSnapshot().wuwa_temp_jump_blue.uids, [1, 3, 4, 8]);
  resetRuntimeTransientState();
  await loadTempJumpBlue();
  assert.deepEqual(getTempJumpSummaryState().uids, [1, 3, 4, 8]);

  // cleanupResidualAutoBlue 与 syncAutoBlueStrategies 保护 tempJumpBlue 不被降回绿灯
  const fakeData = {
    stories: [],
    summaries: env.getEntries().map((e) => ({
      uid: e.uid,
      name: e.name,
      content: e.content || '',
      enabled: e.enabled,
      bookName: 'WuWa WB',
      strategy: e.strategy,
      simpTrad: e.name.includes('(简)') ? 'simp' : e.name.includes('(繁)') ? 'trad' : 'none',
    })),
  };
  assert.equal(await cleanupResidualAutoBlue(fakeData), false);
  await syncAutoBlueStrategies(fakeData, 'v3.6');
  for (const uid of [1, 2, 3, 4, 8]) {
    assert.equal(mapByUid().get(uid).strategy.type, 'constant');
  }

  // 新跳转覆盖：只保留 3.4 主线（uid 8），旧的 1.0 与 3.3 应先恢复 selective
  const res2 = await activateTempJumpSummaries(['3.4'], { ttlRounds: 1, sourceLabel: '覆写跳转' });
  assert.equal(res2.activatedCount, 1);
  assert.equal(mapByUid().get(1).strategy.type, 'selective');
  assert.equal(mapByUid().get(3).strategy.type, 'selective');
  assert.equal(mapByUid().get(4).strategy.type, 'selective');
  assert.equal(mapByUid().get(5).strategy.type, 'selective');
  assert.equal(mapByUid().get(8).strategy.type, 'constant');
  assert.equal(mapByUid().get(2).strategy.type, 'constant');

  // depth = 7（玩家发送消息，AI 正在生成）：绝不提前回收！
  SWITCHER_STATE.autoMode = false; // 同时验证关闭 autoMode 时心跳仍负责到期回收
  env.setDepth(7);
  await masterLoop();
  assert.equal(getSkippedSummariesState().active, true);
  assert.equal(mapByUid().get(8).strategy.type, 'constant');

  // depth = 8（AI 回复完成，depth >= armedAtDepth + 2）：心跳自动回收蓝灯！
  env.setDepth(8);
  await masterLoop();
  assert.equal(getSkippedSummariesState().active, false);
  assert.equal(mapByUid().get(8).strategy.type, 'selective');
  assert.equal(mapByUid().get(2).strategy.type, 'constant'); // 手动蓝灯完好无损
  assert.equal(env.getChatVarsSnapshot().wuwa_temp_jump_blue, undefined);
  assert.equal(eventSnapshots[eventSnapshots.length - 1].active, false);

  // 手动提前恢复测试
  await activateSkippedSummaries(['1.0', '1.1'], { ttlRounds: 2 });
  assert.equal(mapByUid().get(1).strategy.type, 'constant');
  const clearRes = await clearSkippedSummaries();
  assert.equal(clearRes.ok, true);
  assert.equal(clearRes.restoredCount, 1); // 仅 1.0 恢复，1.1 是 manualBlue 不误关
  assert.equal(mapByUid().get(1).strategy.type, 'selective');
  assert.equal(mapByUid().get(2).strategy.type, 'constant');

  unsub();
  unpublishWuwaWbCtrl();
  assert.equal(globalThis[ALLOWED_GLOBAL_KEYS.WUWA_WB_CTRL], undefined);
});

test('繁体模式过滤、支线总结严格排除、toggleStrategy 升格手动蓝灯与生命周期', async () => {
  const env = setupWorldbookEnv(
    [
      { uid: 11, name: '🎬️3.4上🌙：[支线](简) 边缘幻梦', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 12, name: '🎬️3.4上🌙：[支线](繁) 邊緣幻夢', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 13, name: '🎬️3.4下🏫：我们选择天空 (P4-P5)', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 14, name: '🎬️3.7🦊：(简) 梦枢心相由心生', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 15, name: '🎬️3.7🦊：(繁) 夢樞心相由心生', enabled: true, strategy: { type: 'selective', keys: [] } },
    ],
    {
      depth: 10,
      globalVars: { wuwa_wb_simp_trad: 'trad' },
      chatVars: {
        wuwa_temp_jump_blue: {
          uids: [13, 15],
          names: ['🎬️3.4下🏫：我们选择天空 (P4-P5)', '🎬️3.7🦊：(繁) 夢樞心相由心生'],
          versions: ['3.4', '3.7'],
          armedAtDepth: 8,
          expireAtDepth: 12,
          sourceLabel: '刷新前延续',
        },
      },
    }
  );

  let chatChangedCb = null;
  globalThis.tavern_events = { CHAT_CHANGED: 'CHAT_CHANGED' };
  globalThis.eventOn = (evName, fn) => {
    if (evName === 'CHAT_CHANGED') chatChangedCb = fn;
    return { stop() { chatChangedCb = null; } };
  };
  globalThis.SWITCHER_CONFIG = undefined;

  try {
    await bootWorldbookCtrl();
    const api = globalThis[ALLOWED_GLOBAL_KEYS.WUWA_WB_CTRL];
    assert.ok(api && Object.isFrozen(api));
    assert.deepEqual(getTempJumpSummaryState().uids, [13, 15]);

    // 繁体模式重激活：仅激活主线 13 与繁体 15，严格排除支线 3.4上(11/12) 与简体 14
    SWITCHER_STATE.simpTradMode = 'trad';
    const tradRes = await api.activateTempJumpSummaries(['3.4', '3.7'], { ttlRounds: 1 });
    assert.equal(tradRes.activatedCount, 2);
    const byUid = () => new Map(env.getEntries().map((e) => [e.uid, e]));
    assert.equal(byUid().get(11).strategy.type, 'selective');
    assert.equal(byUid().get(12).strategy.type, 'selective');
    assert.equal(byUid().get(13).strategy.type, 'constant');
    assert.equal(byUid().get(14).strategy.type, 'selective');
    assert.equal(byUid().get(15).strategy.type, 'constant');

    // 手动将 15 设为常驻蓝灯后，clear/到期应只恢复 13 而保留 15
    await toggleStrategy('WuWa WB', 15);
    assert.ok(runtimeState.manualBlueUids.includes(15));
    assert.equal(getTempJumpSummaryState().uids.includes(15), false);

    // 触发 autoMode=true 下的过期自动回收
    SWITCHER_STATE.autoMode = true;
    env.setDepth(12);
    await masterLoop();
    assert.equal(getTempJumpSummaryState().active, false);
    assert.equal(byUid().get(15).strategy.type, 'constant');
    assert.equal(byUid().get(13).strategy.type, 'selective');

    // CHAT_CHANGED 重新加载聊天变量，teardown 干净清理 WUWA_WB_CTRL
    assert.equal(typeof chatChangedCb, 'function');
    await chatChangedCb();
    await globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME]?.['worldbook-ctrl']?.teardown?.();
    assert.equal(globalThis[ALLOWED_GLOBAL_KEYS.WUWA_WB_CTRL], undefined);
    assert.equal(chatChangedCb, null);
  } finally {
    await globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME]?.['worldbook-ctrl']?.teardown?.();
    delete globalThis.tavern_events;
    delete globalThis.eventOn;
    delete globalThis.SWITCHER_CONFIG;
  }
});

test('Bug #2：computeJumpContextPlan 与同版/跨版前置分幕临时总结精确启用及全量还原（严格排除 14 项支线）', async () => {
  // 1. 同版本向前跨幕 v2.0 P1 -> P3
  const plan20 = computeJumpContextPlan({ version: '2.0', partIdx: 0, isPostScript: false }, { version: '2.0', partIdx: 2, isPostScript: false }, LOCAL_STORY_MAP);
  assert.deepEqual(plan20.skippedFullVersions, []);
  assert.deepEqual(plan20.skippedLeadingParts.map((p) => `${p.version}/P${p.partNum}`), ['2.0/P1', '2.0/P2']);
  assert.equal(plan20.hasSkippedContext, true);

  // 2. 同版本大版向前跨幕 v3.3 P1 -> P6（涵盖前 5 幕 + 3.4上绝对不误入）
  const plan33 = computeJumpContextPlan({ version: '3.3', partIdx: 0, isPostScript: false }, { version: '3.3', partIdx: 5, isPostScript: false }, LOCAL_STORY_MAP);
  assert.deepEqual(plan33.skippedFullVersions, []);
  assert.deepEqual(plan33.skippedLeadingParts.map((p) => `${p.version}/P${p.partNum}:${p.weightPartNum}->${p.targetPartNum}`), [
    '3.3/P1:1->6', '3.3/P2:2->6', '3.3/P3:3->6', '3.3/P4:4->6', '3.3/P5:5->6',
  ]);

  // 3. 跨版本跳入非第 1 幕 v1.0 P1 -> v3.1 P4（整版严格跳过 1.4/2.1/2.3，并附带 v3.1 P1~P3）
  const planCross = computeJumpContextPlan({ version: '1.0', partIdx: 0, isPostScript: false }, { version: '3.1', partIdx: 3, isPostScript: false }, LOCAL_STORY_MAP);
  assert.deepEqual(planCross.skippedFullVersions, ['1.0', '1.1', '1.2', '1.3', '2.0', '2.2', '2.4', '2.5', '2.6', '2.7', '2.8', '3.0']);
  for (const excluded of ['1.4', '2.1', '2.3']) assert.equal(planCross.skippedFullVersions.includes(excluded), false);
  assert.deepEqual(planCross.skippedLeadingParts.map((p) => p.partNum), [1, 2, 3]);

  const env = setupWorldbookEnv(
    [
      { uid: 101, name: '🎬️1.0🐉：但觉今州胜旧州', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 102, name: '🎬️2.1🏛️：[支线]叶落无声/老人“鱼”海', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 103, name: '🎬️2.3🏛️：[支线]唯你的长夏永不凋落', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 104, name: '🎬️3.0🏫：冰原下的星炬', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 105, name: '🎬️3.3上🏫：昨夜群星 / 春风祝颂你的旅途 (P1-P4)', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 106, name: '🎬️3.3下🏫：在熔解的夜空下 (P5-P7)', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 107, name: '🎬️3.4上🌙：[支线](简) 边缘幻梦', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 201, name: '✍️v2.0 P1：神明不在的黎明', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 202, name: '✍️v2.0 P2：于此长夜尽头', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 203, name: '✍️v2.0 P3：致缄默以欢歌', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 204, name: '✍️v2.1 P1：[支线]叶落无声', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 205, name: '✍️v3.1 P1：冰原的来信', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 206, name: '✍️v3.3 P5：雪线下的余烬', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 207, name: '✍️v3.3 P6：夜空的答案', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 208, name: '✍️v1.0 P4：[伴星]吟霖伴星-此际我独行 (上)', enabled: true, strategy: { type: 'selective', keys: [] } },
      { uid: 209, name: '✍️v3.7 P4：[支线]璇心如月寄尘情', enabled: true, strategy: { type: 'selective', keys: [] } },
    ],
    { depth: 20 }
  );

  runtimeState.disposed = false;
  SWITCHER_STATE.simpTradMode = 'simp';
  SWITCHER_STATE.autoMode = true;
  publishWuwaWbCtrl();

  // Case A: v3.3 P1 -> P6（点亮分段 3.3上 105 + 前置 3.3 P5 206；不点亮下半段 3.3下 106 与任何支线）
  const act33 = await activateSkippedSummaries({ versions: plan33.skippedFullVersions, parts: plan33.skippedLeadingParts }, { ttlRounds: 1 });
  assert.equal(act33.ok, true);
  const byUid = () => new Map(env.getEntries().map((e) => [e.uid, e]));
  assert.equal(byUid().get(105).strategy.type, 'constant');
  assert.equal(byUid().get(206).strategy.type, 'constant');
  assert.equal(byUid().get(106).strategy.type, 'selective');
  assert.equal(byUid().get(207).strategy.type, 'selective');
  assert.equal(byUid().get(107).strategy.type, 'selective');
  assert.equal(byUid().get(204).strategy.type, 'selective');
  assert.equal(byUid().get(208).strategy.type, 'selective');
  assert.equal(byUid().get(209).strategy.type, 'selective');

  // 1 轮后（depth = 22）全部还原为绿灯
  env.setDepth(22);
  await masterLoop();
  assert.equal(byUid().get(105).strategy.type, 'selective');
  assert.equal(byUid().get(206).strategy.type, 'selective');
  assert.equal(getSkippedSummariesState().active, false);

  // Case B: v1.0 -> v3.1 P4（点亮整版 101/104 + 前置 205，严格排除 102/103/107/204/208/209）
  await activateSkippedSummaries({ versions: planCross.skippedFullVersions, parts: planCross.skippedLeadingParts }, { ttlRounds: 1 });
  assert.equal(byUid().get(101).strategy.type, 'constant');
  assert.equal(byUid().get(104).strategy.type, 'constant');
  assert.equal(byUid().get(205).strategy.type, 'constant');
  for (const sideUid of [102, 103, 107, 204, 208, 209]) assert.equal(byUid().get(sideUid).strategy.type, 'selective');

  env.setDepth(24);
  await masterLoop();
  assert.equal(byUid().get(101).strategy.type, 'selective');
  assert.equal(byUid().get(104).strategy.type, 'selective');
  assert.equal(byUid().get(205).strategy.type, 'selective');
});

test('标题方括号标记解析：[支线]/[伴星]/(P1-P4) 直读且无 @wuwa-meta 依赖', () => {
  assert.equal(resolveStoryEntryMeta({ name: '✍️v2.1 P1：[支线]叶落无声' }).kind, 'side');
  assert.equal(resolveStoryEntryMeta({ name: '✍️v1.0 P4：[伴星]吟霖伴星-此际我独行 (上)' }).kind, 'side');
  assert.equal(resolveStoryEntryMeta({ name: '✍️v3.4 P4：我们选择天空 (上)' }).kind, 'main');
  assert.equal(resolveStoryEntryMeta({ name: '✍️v3.4 P4：我们选择天空 (上)' }).weightPart, 4);

  const sum33a = resolveSummaryEntryMeta({ name: '🎬️3.3上🏫：昨夜群星 / 春风祝颂你的旅途 @phe_inane (P1-P4)' });
  assert.equal(sum33a.kind, 'main-summary');
  assert.equal(sum33a.partStart, 1);
  assert.equal(sum33a.partEnd, 4);
  const sum34side = resolveSummaryEntryMeta({ name: '🎬️3.4上🌙：[支线](简) 边缘幻梦' });
  assert.equal(sum34side.kind, 'side-summary');

  const parsed = parseWorldbookEntriesToStoryMap([
    { name: '✍️v1.0 P4：[伴星]吟霖伴星-此际我独行 (上) [@landadie]' },
    { name: '✍️v2.1 P1：[支线]叶落无声' },
    { name: '✍️v3.4 P1：[支线](简) 边缘行者联动 - 边缘幻梦 (上)' },
    { name: '✍️v3.4 P4：我们选择天空 (上)' },
    { name: '✍️v3.4 P5：我们选择天空 (下)' },
  ]);
  const v34 = parsed.storyMap.find((v) => v.version === '3.4');
  assert.ok(v34);
  assert.deepEqual(v34.partWeights, [4, 5]);
  assert.deepEqual(v34.parts, ['我们选择天空 (上)', '我们选择天空 (下)']);
  assert.ok(parsed.companionMap.some((c) => c.character === '吟霖'));
  assert.ok(parsed.companionMap.some((c) => c.character === '叶落无声'));
  assert.ok(parsed.companionMap.some((c) => c.character === '边缘行者联动'));
});
