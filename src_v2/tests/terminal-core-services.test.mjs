import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';

const env = {
  chatVars: {}, globalVars: {}, mvuData: null, replaceCalls: 0, insertCalls: 0,
  storyLogicCalls: 0, events: [], failReplaceMvu: false, failInsertMvu: false, timeBarUpdates: 0,
};

const listeners = new Map();
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));

function resetEnv() {
  env.chatVars = {
    feixun_logs: {}, fx_groups: {}, fx_wallet_ledger: [], fx_rel_daily_quota: {},
    fx_proactive_state: {}, fx_forced_unlocks: {}, fx_custom_chars: {},
  };
  env.globalVars = {
    fx_global_config: {
      allow_rel_change: true, auto_fix_time: false, proactive: { enabled: true },
      moments: { posts_per_refresh: 3 }, forum: { posts_per_refresh: 3 }, bounty: { bounties_per_refresh: 4 },
    },
  };
  env.mvuData = {
    stat_data: {
      世界: { 当前时间: '新历624年 3月12日 周三 14:30', 所在地点: '今州城', 剧情权重: 9999 },
      玩家: { 贝币: 1000, _贝币账本: [], 是否是漂泊者: true },
      角色: {
        秧秧: { 联系方式: true, 对主角关系: { 好感度: 50, 信任度: 40, 亲密度: 10 } },
        炽霞: { 联系方式: null, 对主角关系: { 好感度: 30, 信任度: 30, 亲密度: 5 } },
      },
      剧情: { 剧情权重: 500 },
    },
  };
  env.replaceCalls = 0; env.insertCalls = 0; env.storyLogicCalls = 0;
  env.events = []; env.failReplaceMvu = false; env.failInsertMvu = false; env.timeBarUpdates = 0;
  listeners.clear();
}

globalThis.SillyTavern = { getContext: () => ({ name1: '漂泊者' }) };
globalThis.CustomEvent = class MockCustomEvent {
  constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
};
globalThis.addEventListener = (type, fn) => {
  if (!listeners.has(type)) listeners.set(type, new Set());
  listeners.get(type).add(fn);
};
globalThis.removeEventListener = (type, fn) => listeners.get(type)?.delete(fn);
globalThis.dispatchEvent = (ev) => {
  env.events.push({ type: ev.type, detail: clone(ev.detail) });
  for (const fn of listeners.get(ev.type) || []) fn(ev);
  return true;
};
globalThis.calculateStoryLogic = (statData) => {
  env.storyLogicCalls++;
  if (statData?.['剧情'] && typeof statData['剧情']['剧情权重'] === 'number') {
    statData['剧情权重'] = statData['剧情']['剧情权重'];
  }
  return statData;
};
globalThis.getVariables = (opts) => (
  opts?.type === 'chat' ? env.chatVars : opts?.type === 'global' ? env.globalVars : clone(env.mvuData)
);
globalThis.insertOrAssignVariables = async (patch, opts) => {
  if (opts?.type === 'message') {
    env.insertCalls++;
    if (env.failInsertMvu) throw new Error('insert mvu failed');
    if (patch?.stat_data) env.mvuData = { stat_data: clone(patch.stat_data) };
    return;
  }
  Object.assign(opts?.type === 'global' ? env.globalVars : env.chatVars, clone(patch));
};
globalThis.Mvu = {
  getMvuData: () => clone(env.mvuData),
  replaceMvuData: async (next) => {
    env.replaceCalls++;
    if (env.failReplaceMvu) throw new Error('replace mvu failed');
    env.mvuData = clone(next);
  },
};

const storeKit = await import('../packages/terminal/core/services/store-kit.js');
const mvuBridge = await import('../packages/terminal/core/services/mvu-bridge.js');
const timeKit = await import('../packages/terminal/core/services/time-kit.js');
const textIdKit = await import('../packages/terminal/core/services/text-id-kit.js');
const { withStoreLock, uiHooks } = await import('../packages/terminal/core/state.js');
const { getFxGlobalConfig, patchFxGlobalConfig, saveFxGlobalConfig } = await import('../packages/terminal/core/storage-config.js');
const { syncMvuOnSceneNpcContacts } = await import('../packages/terminal/core/contact-unlock.js');
const timeQuote = await import('../packages/terminal/core/time-quote.js');
const { applyWalletTransaction, rollbackAndEraseLedgerEntries, getPlayerBalance } = await import('../packages/terminal/core/economy-wallet.js');
const { applyFeixunRelationDelta, rollbackFeixunRelationDeltas, resolveGameDayKey } = await import('../packages/terminal/core/relation-sync.js');
const { saveProactiveConfig, ensureMvuContactTrue, pickProactiveChar } = await import('../packages/terminal/core/proactive-candidates.js');

beforeEach(() => {
  resetEnv();
  uiHooks.updateCurrentTimeBarUI = () => {
    env.timeBarUpdates++;
  };
  uiHooks.refreshWalletBalanceUI = () => {};
  uiHooks.buildContactList = () => {};
});

test('store-kit: withDomainLock 同域严格互斥、跨域并行、超时中止绝不并发放行', async () => {
  let activeA = 0;
  let maxActiveA = 0;
  const order = [];

  await Promise.all([
    storeKit.withDomainLock('alpha', async () => {
      activeA++; maxActiveA = Math.max(maxActiveA, activeA); order.push('a1-start');
      await new Promise((r) => setTimeout(r, 30)); order.push('a1-end'); activeA--;
    }),
    storeKit.withDomainLock('alpha', async () => {
      activeA++; maxActiveA = Math.max(maxActiveA, activeA); order.push('a2-start');
      await new Promise((r) => setTimeout(r, 10)); order.push('a2-end'); activeA--;
    }),
  ]);
  assert.equal(maxActiveA, 1);
  assert.deepEqual(order, ['a1-start', 'a1-end', 'a2-start', 'a2-end']);

  let releaseSlow;
  const slowStarted = new Promise((res) => {
    storeKit.withDomainLock('domain-slow', async () => {
      res();
      await new Promise((r) => { releaseSlow = r; });
    });
  });
  await slowStarted;

  let fastDone = false;
  await storeKit.withDomainLock('domain-fast', async () => { fastDone = true; }, { timeoutMs: 30 });
  assert.equal(fastDone, true);

  let timedOutRan = false;
  let waiter3RanWhileSlowHeld = false;
  let slowStillHeld = true;

  await assert.rejects(
    () => storeKit.withDomainLock('domain-slow', async () => { timedOutRan = true; }, { timeoutMs: 20, warnOnTimeout: false }),
    (err) => err?.code === 'WUWA_LOCK_TIMEOUT'
  );
  assert.equal(timedOutRan, false);

  const waiter3Promise = storeKit.withDomainLock('domain-slow', async () => {
    if (slowStillHeld) waiter3RanWhileSlowHeld = true;
    return 'waiter3-ok';
  }, { timeoutMs: 1000 });

  await new Promise((r) => setTimeout(r, 35));
  assert.equal(timedOutRan, false);
  slowStillHeld = false;
  releaseSlow();

  assert.equal(await waiter3Promise, 'waiter3-ok');
  assert.equal(waiter3RanWhileSlowHeld, false);

  // onTimeout: 'wait' 仅记录日志而不破坏串行
  let slow2Done = false;
  const pHold = storeKit.withDomainLock('wait-dom', async () => {
    await new Promise((r) => setTimeout(r, 40));
    slow2Done = true;
  });
  const waitRes = await storeKit.withDomainLock('wait-dom', async () => slow2Done, { timeoutMs: 10, onTimeout: 'wait', warnOnTimeout: false });
  await pHold;
  assert.equal(waitRes, true);

  assert.equal(await withStoreLock(async () => 'delegated-ok'), 'delegated-ok');
});

test('store-kit: patchGlobalConfigSlice 并发打补丁原子合并绝不互相覆盖', async () => {
  await Promise.all([
    storeKit.patchGlobalConfigSlice('moments', async (cur) => {
      await new Promise((r) => setTimeout(r, 15));
      return { ...(cur || {}), posts_per_refresh: 5, customTag: 'm' };
    }),
    storeKit.patchGlobalConfigSlice('forum', async (cur) => {
      await new Promise((r) => setTimeout(r, 5));
      return { ...(cur || {}), posts_per_refresh: 2, customTag: 'f' };
    }),
    saveProactiveConfig({
      enabled: false, mode: 'custom', gender_filter: 'female', whitelist: ['今汐'], blacklist: [],
      affinity_threshold: 60, floor_gap: 10, probability: 45, affinity_weight: false,
      suppress_streak: true, quiet_hours_enabled: true, quiet_start: 1, quiet_end: 7,
      last_floor: 3, recent_names: ['今汐'], last_result: 'ok', last_result_name: '今汐',
    }),
    patchFxGlobalConfig(async (draft) => {
      await new Promise((r) => setTimeout(r, 8));
      draft.inject_depth = 7;
    }),
  ]);

  const cfg = getFxGlobalConfig();
  assert.equal(cfg.moments.posts_per_refresh, 5);
  assert.equal(cfg.moments.customTag, 'm');
  assert.equal(cfg.forum.posts_per_refresh, 2);
  assert.equal(cfg.forum.customTag, 'f');
  assert.equal(cfg.proactive.mode, 'custom');
  assert.deepEqual(cfg.proactive.whitelist, ['今汐']);
  assert.equal(cfg.bounty.bounties_per_refresh, 4);
  assert.equal(cfg.inject_depth, 7);

  // saveFxGlobalConfig 依然保持兼容并串行执行规范化保存
  await saveFxGlobalConfig({ ...getFxGlobalConfig(), inject_depth: 9 });
  assert.equal(getFxGlobalConfig().inject_depth, 9);
});

test('store-kit: registerRuntimeResettable 与 runAllRuntimeResets 逆序安全清理并隔离异常', () => {
  const calls = [];
  const unregA = storeKit.registerRuntimeResettable('mod-a', (reason) => calls.push(`a:${reason}`));
  storeKit.registerRuntimeResettable('mod-b', () => {
    calls.push('b-throw');
    throw new Error('reset boom');
  });
  // 同名覆写应幂等替换而不重复登记
  storeKit.registerRuntimeResettable('mod-c', (reason) => calls.push(`c1:${reason}`));
  storeKit.registerRuntimeResettable('mod-c', (reason) => calls.push(`c2:${reason}`));

  const summary = storeKit.runAllRuntimeResets('chat_changed');
  assert.equal(summary.total, 3);
  assert.equal(summary.failed.length, 1);
  assert.equal(summary.failed[0].name, 'mod-b');
  assert.deepEqual(calls, ['c2:chat_changed', 'b-throw', 'a:chat_changed']);

  unregA();
  assert.equal(storeKit.listRuntimeResettables().includes('mod-a'), false);
});

test('mvu-bridge: readMvuSnapshot / getStoryWeight / mutateMvu 规范读写、回退与域锁串行', async () => {
  assert.equal(mvuBridge.getStoryWeight(env.mvuData.stat_data), 500);
  assert.equal(mvuBridge.getStoryWeight({ 剧情权重: 220 }), 220);
  assert.equal(mvuBridge.getStoryWeight({ 世界: { 剧情权重: 9999 } }), 0);

  // skip commit on false
  const skippedRes = await mvuBridge.mutateMvu(() => false);
  assert.equal(skippedRes.ok, true);
  assert.equal(skippedRes.committed, false);
  assert.equal(skippedRes.skipped, true);
  assert.equal(env.replaceCalls, 0);

  // 并发 MVU 写入必须串行累加
  await Promise.all([
    mvuBridge.mutateMvu((sd) => {
      sd['玩家']['贝币'] += 100;
    }, { source: 'test-1' }),
    mvuBridge.mutateMvu((sd) => {
      sd['玩家']['贝币'] += 250;
    }, { source: 'test-2' }),
  ]);
  assert.equal(getPlayerBalance(), 1350);
  assert.equal(env.replaceCalls, 2);
  assert.equal(env.storyLogicCalls, 2);
  assert.equal(env.events.filter((e) => e.type === 'wuwa:mvu-updated').length, 2);

  // replaceMvuData 异常时回退 insertOrAssignVariables
  env.failReplaceMvu = true;
  const fallbackRes = await mvuBridge.mutateMvu((sd) => {
    sd['玩家']['贝币'] += 50;
  });
  assert.equal(fallbackRes.ok, true);
  assert.equal(env.insertCalls, 1);
  assert.equal(getPlayerBalance(), 1400);
});

test('contact-unlock: 修复世界.剧情权重误读，按 剧情.剧情权重 判定基线解锁', async () => {
  // 场景1：剧情.剧情权重 = 10，而 世界.剧情权重 = 9999（旧 bug 曾误读世界节点）
  env.mvuData.stat_data['剧情']['剧情权重'] = 10;
  env.mvuData.stat_data['世界']['剧情权重'] = 9999;
  await syncMvuOnSceneNpcContacts(null, { silent: true });
  assert.equal(env.chatVars.fx_notified_contacts.includes('炽霞'), false);

  // 场景2：重置基线且 剧情.剧情权重 = 4000 -> 应按 剧情.剧情权重 自动解锁炽霞
  delete env.chatVars.fx_notified_contacts;
  env.mvuData.stat_data['剧情']['剧情权重'] = 4000;
  env.mvuData.stat_data['世界']['剧情权重'] = 0;
  await syncMvuOnSceneNpcContacts(null, { silent: true });
  assert.equal(env.chatVars.fx_notified_contacts.includes('炽霞'), true);
});

test('time-quote & time-kit: 解析、偏移、分隔与 fxResolveAiExtractedTime 走标准 MVU 通道', async () => {
  const parsed = timeKit.parseSolarisTime('第2年 3月12日 周三 23:50');
  assert.equal(parsed.year, 625);
  assert.equal(parsed.month, 3);
  assert.equal(parsed.day, 12);

  const shifted = timeKit.shiftGameTimeMinutes('新历624年 3月12日 周三 23:50', 20);
  assert.equal(shifted, '新历624年 3月13日 周四 00:10');
  assert.equal(timeKit.shiftGameTimeMinutes('第1年 3月12日 周三 14:30', 30), '第1年 3月12日 周三 15:00');
  assert.equal(timeKit.shiftGameTimeMinutes('第1年 12月31日 周三 23:50', 20), '第2年 1月1日 周四 00:10');
  assert.equal(timeKit.subtractGameTimeMinutes('第2年 1月1日 周四 00:10', 20), '第1年 12月31日 周三 23:50');
  assert.equal(timeKit.shiftGameTimeMinutes('第1年 1月1日 周三 00:10', -20), '新历623年 12月31日 周二 23:50');
  const back = timeKit.subtractGameTimeMinutes('新历624年 3月13日 周四 00:10', 20);
  assert.equal(back, '新历624年 3月12日 周三 23:50');
  assert.equal(timeKit.getSolarisDayKey(shifted), '新历624-3-13');
  assert.equal(resolveGameDayKey(shifted), '新历624-3-13');
  assert.equal(timeQuote.shiftGameTime('新历624年 3月12日 周三 14:30', 5), '新历624年 3月12日 周三 14:35');

  const resolved1 = await timeQuote.fxResolveAiExtractedTime('<elapsed>2</elapsed><sms>hi</sms>', '秧秧');
  assert.equal(resolved1, '新历624年 3月12日 周三 14:32');
  assert.equal(env.mvuData.stat_data['世界']['当前时间'], '新历624年 3月12日 周三 14:32');
  assert.equal(env.replaceCalls, 1);
  assert.equal(env.storyLogicCalls, 1);
  assert.equal(env.events.length, 1);
  assert.equal(env.timeBarUpdates, 1);

  const resolved2 = await timeQuote.fxResolveAiExtractedTime('<time>新历624年 3月13日 周四 09:00</time>', '秧秧');
  assert.equal(resolved2, '新历624年 3月13日 周四 09:00');
  assert.equal(env.replaceCalls, 2);
});

test('economy-wallet / relation-sync / proactive-candidates: MVU 桥梁集成回归验证', async () => {
  const wRes = await applyWalletTransaction({ delta: 300, summary: '测试入账', refId: 'tx_rb_1' });
  assert.equal(wRes.ok, true);
  assert.equal(wRes.balance, 1300);
  assert.equal(env.chatVars.fx_wallet_ledger.length, 1);

  env.failReplaceMvu = true;
  env.failInsertMvu = true;
  const rbFail = await rollbackAndEraseLedgerEntries({ delta: -300, refIds: ['tx_rb_1'], ledgerLines: [wRes.mvuLine] });
  assert.equal(rbFail.ok, false);
  assert.equal(env.chatVars.fx_wallet_ledger.length, 1);
  assert.equal(getPlayerBalance(), 1300);
  env.failReplaceMvu = false;
  env.failInsertMvu = false;
  const rbOk = await rollbackAndEraseLedgerEntries({ delta: -300, refIds: ['tx_rb_1'], ledgerLines: [wRes.mvuLine] });
  assert.equal(rbOk.ok, true);
  assert.equal(rbOk.balance, 1000);
  assert.equal(env.chatVars.fx_wallet_ledger.length, 0);
  assert.equal(env.mvuData.stat_data['玩家']['_贝币账本'].length, 0);

  const rRes = await applyFeixunRelationDelta('秧秧', { fav: 2, trust: 1, intimacy: 0 }, '新历624年 3月12日 周三 14:30');
  assert.deepEqual(rRes.delta, { fav: 1, trust: 1, intimacy: 0, dayKey: '新历624-3-12' });
  assert.equal(env.mvuData.stat_data['角色']['秧秧']['对主角关系']['好感度'], 51);

  const rb = await rollbackFeixunRelationDeltas('秧秧', [{ relDelta: rRes.delta }]);
  assert.deepEqual(rb, { fav: -1, trust: -1, intimacy: 0 });
  assert.equal(env.mvuData.stat_data['角色']['秧秧']['对主角关系']['好感度'], 50);

  assert.equal(await ensureMvuContactTrue('炽霞'), true);
  assert.equal(env.mvuData.stat_data['角色']['炽霞']['联系方式'], true);
  assert.equal(pickProactiveChar(['秧秧', '炽霞'], { affinity_weight: false, suppress_streak: false }) !== null, true);
});

test('text-id-kit: FNV-1a、clampInt、无偏洗牌、前缀ID、单引号转义与表情提示行', () => {
  assert.equal(textIdKit.fnv1aHash('solaris-3'), textIdKit.fnv1aHash('solaris-3'));
  assert.notEqual(textIdKit.fnv1aHex('a'), textIdKit.fnv1aHex('b'));

  assert.equal(textIdKit.clampInt(25, 0, 23, 0), 23);
  assert.equal(textIdKit.clampInt(true, 0, 24, 8), 8);
  assert.equal(textIdKit.clampInt('', 1, 10, 5), 5);
  assert.equal(textIdKit.clampInt(-9, -5, 1, 0), -5);

  const orig = [1, 2, 3, 4, 5, 6];
  const shuffled = textIdKit.shuffleArray(orig);
  assert.deepEqual(orig, [1, 2, 3, 4, 5, 6]);
  assert.deepEqual([...shuffled].sort((a, b) => a - b), orig);

  // 验证无偏洗牌不会固定首元素且支持 inPlace
  const arrInPlace = [10, 20, 30];
  let idx = 0;
  const seq = [0.0, 0.0];
  textIdKit.shuffleArray(arrInPlace, { inPlace: true, rng: () => seq[idx++] ?? 0 });
  assert.deepEqual(arrInPlace, [20, 30, 10]);

  const seen = new Set();
  for (let i = 0; i < 20; i++) {
    const id = textIdKit.createPrefixedId('fx!', { existingIds: seen });
    assert.match(id, /^fx_[a-z0-9]+_[a-z0-9]+_[a-z0-9]+$/);
    assert.equal(seen.has(id), false);
    seen.add(id);
  }

  const escaped = textIdKit.escapeHtml(`<a title="x" data-k='y'>&</a>`);
  for (const ch of ['<', '>', '"', "'"]) assert.equal(escaped.includes(ch), false);
  assert.match(escaped, /&#39;/);
  assert.match(escaped, /&amp;/);

  const line = textIdKit.buildEmojiPromptLine({ '秧秧-开心': 'u1', '炽霞-加油': 'u2' });
  assert.equal(line, '[表情: 秧秧-开心]、[表情: 炽霞-加油]');
});
