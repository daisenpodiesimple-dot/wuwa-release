import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

import { MAX_REDPACKET_AMOUNT } from '../shared/contracts/economy-constants.js';
import { formatFeixunRedPacketTag, parseFeixunRedPacketTag } from '../shared/contracts/feixun-log-format.js';
import { extractAiRedPacketTags } from '../packages/terminal/core/redpacket-claim-task.js';
import { formatRedPacketContextLine, formatRedPacketDetailSuffix } from '../packages/terminal/core/redpacket-reaction.js';

const rpHelpersSrc = fs.readFileSync(new URL('../packages/terminal/core/redpacket-helpers.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?;\r?\n/gm, '')
  .replace(/^export /gm, '');

const rpEngineSrc = fs.readFileSync(new URL('../packages/terminal/core/redpacket-engine.js', import.meta.url), 'utf8')
  .replace(/^import[\s\S]*?;\r?\n/gm, '')
  .replace(/^export \{[^}]+\} from ['"][^'"]+['"];\r?\n/gm, '')
  .replace(/^export /gm, '');

const walletSrc = fs.readFileSync(new URL('../packages/terminal/core/economy-wallet.js', import.meta.url), 'utf8');
const payModalsSrc = fs.readFileSync(new URL('../packages/terminal/ui/payment-modals-ui.js', import.meta.url), 'utf8');

function createRedPacketHarness(initialLogs = {}, groups = {}) {
  const logs = initialLogs;
  const tasks = [];
  const walletCalls = [];
  const notifies = [];
  const unreads = {};
  let seq = 1;
  let saves = 0;

  const helpersCtx = vm.createContext({
    MAX_REDPACKET_AMOUNT,
    formatShellCredits: (n) => Number(n || 0).toLocaleString('en-US'),
    formatFeixunRedPacketTag,
    generateUUID: () => `uuid_${seq++}`,
    getNextMsgId: (arr) => `No.${arr.length + 1}`,
    getPlayerName: () => '漂泊者',
    uiHooks: {
      renderChatMessages: () => {},
      buildContactList: () => {},
      updateFloatingBallBadge: () => {},
      showBallNotify: () => {},
      dismissRedPacketToast: () => {},
      showRedPacketToast: () => {},
    },
    uiState: { currentChatChar: '' },
    withStoreLock: async (fn) => fn(),
    calcMsgCount: () => 2,
    getFeixunGroups: () => groups,
    getFeixunLogs: () => logs,
    getFxGlobalConfig: () => ({}),
    getUnreadCounts: () => unreads,
    saveFeixunLogs: async () => { saves++; },
    saveUnreadCounts: async () => {},
    createPrefixedId: (p) => `${p}_${seq++}`,
    fxResolveSignature: () => '岁主共鸣者',
    getCurrentGameTime: () => '新历624年 4月6日 12:00',
    getDisplayName: (k) => k,
    enqueueTask: (t) => { tasks.push(t); },
    applyWalletTransaction: async (p) => {
      walletCalls.push(p);
      return { ok: true, balance: 100000 + (Number(p.delta) || 0), mvuLine: p.mvuLine || '' };
    },
    appendPaymentSystemNotice: (arr, content, gameTime, extra) => {
      arr.push({ msgId: `No.${arr.length + 1}`, globalMsgId: `sys_${seq++}`, type: 'poke', content, gameTime, ...(extra || {}) });
    },
    getEmojiListText: () => '',
    isRedPacketReadyForReaction: () => false,
  });
  vm.runInContext(rpHelpersSrc, helpersCtx);

  const engineCtx = vm.createContext({
    MAX_REDPACKET_AMOUNT,
    formatShellCredits: (n) => Number(n || 0).toLocaleString('en-US'),
    formatFeixunRedPacketTag,
    withChatMutation: async (_k, fn) => fn(),
    getPlayerName: () => '漂泊者',
    notify: (lvl, msg) => notifies.push({ lvl, msg }),
    isWatchingChat: () => false,
    uiHooks: helpersCtx.uiHooks,
    uiState: helpersCtx.uiState,
    withStoreLock: helpersCtx.withStoreLock,
    getFeixunGroups: () => groups,
    getFeixunLogs: () => logs,
    saveFeixunLogs: helpersCtx.saveFeixunLogs,
    getCurrentGameTime: helpersCtx.getCurrentGameTime,
    getDisplayName: helpersCtx.getDisplayName,
    createPrefixedId: helpersCtx.createPrefixedId,
    cancelGroupQueueTasks: () => {},
    fxConsumeQuietPending: () => [],
    emitLocalAutoReply: async () => {},
    enqueueGroupAvailabilityScreen: async () => {},
    getUnscreenedGroupMembers: () => [],
    isCharUnavailableToday: () => false,
    applyWalletTransaction: helpersCtx.applyWalletTransaction,
    rollbackAndEraseLedgerEntries: async () => {},
    splitRedPacketAmounts: (tot, cnt) => Array(cnt).fill(Math.floor(tot / cnt)),
    appendPaymentSystemNotice: helpersCtx.appendPaymentSystemNotice,
    dispatchFeixunSync: async () => {},
    buildPendingScheduleForRedPacket: () => [],
    isRedPacketReadyForReaction: () => false,
    triggerRedPacketGroupReaction: () => {},
    enqueueRedPacketClaimTask: () => {},
    wakeRedPacketClaimTask: () => {},
    appendRedPacketLogEntry: helpersCtx.appendRedPacketLogEntry,
    appendRedPacketMvuLine: helpersCtx.appendRedPacketMvuLine,
    applyDueRedPacketClaims: helpersCtx.applyDueRedPacketClaims,
    buildPrivateRedPacketObject: helpersCtx.buildPrivateRedPacketObject,
    createIncomingPrivateRedPacket: helpersCtx.createIncomingPrivateRedPacket,
    enqueuePrivateRedPacketTask: helpersCtx.enqueuePrivateRedPacketTask,
    markPrivateClaimReactionTriggered: helpersCtx.markPrivateClaimReactionTriggered,
    markRedPacketReacted: helpersCtx.markRedPacketReacted,
    restoreClaimRollback: helpersCtx.restoreClaimRollback,
    restoreRefundRollback: helpersCtx.restoreRefundRollback,
    rollbackRedPacketMutation: helpersCtx.rollbackRedPacketMutation,
    safeApplyWalletTransaction: helpersCtx.safeApplyWalletTransaction,
    validatePlayerRedPacketInput: helpersCtx.validatePlayerRedPacketInput,
    console,
  });
  vm.runInContext(rpEngineSrc, engineCtx);

  return { logs, tasks, walletCalls, notifies, helpersCtx, engineCtx, saves: () => saves };
}

test('1. MAX_REDPACKET_AMOUNT = 50000 在私聊、群聊与 AI <rp_send> 全链路强制生效', async () => {
  assert.equal(MAX_REDPACKET_AMOUNT, 50000);
  const env = createRedPacketHarness({}, { group_1: { name: '今州小队', members: ['漂泊者', '今汐', '长离'] } });

  const dmOver = env.helpersCtx.validatePlayerRedPacketInput('今汐', { total: 50001, note: '超限' });
  assert.equal(dmOver.ok, false);
  assert.match(dmOver.reason, /50,000/);
  const dmOk = env.helpersCtx.validatePlayerRedPacketInput('今汐', { total: 50000, count: 9, note: '刚好' });
  assert.deepEqual([dmOk.ok, dmOk.isGroup, dmOk.tot, dmOk.cnt], [true, false, 50000, 1]);

  const grpOver = env.helpersCtx.validatePlayerRedPacketInput('group_1', { total: 60000, count: 2 });
  assert.equal(grpOver.ok, false);
  assert.match(grpOver.reason, /50,000/);
  const grpOk = env.helpersCtx.validatePlayerRedPacketInput('group_1', { total: 50000, count: 2 });
  assert.deepEqual([grpOk.ok, grpOk.isGroup, grpOk.tot, grpOk.cnt], [true, true, 50000, 2]);

  const aiTags = extractAiRedPacketTags('<sms>发福利</sms><rp_send total="88888" count="2" note="发财"/>', 3);
  assert.equal(aiTags.cleaned, '<sms>发福利</sms>');
  assert.deepEqual(aiTags.items, [{ total: 50000, count: 2, note: '发财' }]);

  const incomingDm = await env.helpersCtx.createIncomingPrivateRedPacket('今汐', { total: 99999, note: '心意' });
  assert.equal(incomingDm.total, 50000);
  assert.deepEqual([...incomingDm.slots], [50000]);
});

test('2. 私聊红包未拆开盲盒金额 4 大出口严格保密，拆开后准确揭晓', async () => {
  const secretAmt = 18888;
  const env = createRedPacketHarness({});
  const sendRes = await env.engineCtx.sendPlayerRedPacket('今汐', { total: secretAmt, note: '节日快乐' });
  assert.equal(sendRes.ok, true);

  // 出口 1: entry.content (日志与物理楼层标签)
  const entry = env.logs['今汐'].find((m) => m.type === 'redpacket');
  assert.ok(entry, 'private redpacket entry must be written');
  assert.doesNotMatch(entry.content, /18,?888/, 'entry.content must hide unopened DM amount');
  assert.match(entry.content, /私聊红包 \| 未拆开/);
  assert.deepEqual(parseFeixunRedPacketTag(entry.content), {
    note: '节日快乐', mode: 'normal', scope: 'private', total: 0, count: 1, status: 'open',
  });

  // 出口 2: formatRedPacketContextLine (AI 上下文历史行)
  const ctxLine = formatRedPacketContextLine(entry, '今汐');
  assert.doesNotMatch(ctxLine, /18,?888/, 'context line must not leak unopened DM amount');
  assert.match(ctxLine, /未拆开，金额未知/);

  // 出口 3: formatRedPacketDetailSuffix (AI 上下文详情尾注)
  const detailSuffix = formatRedPacketDetailSuffix(entry, '今汐');
  assert.doesNotMatch(detailSuffix, /18,?888/, 'detail suffix must not leak unopened DM amount');
  assert.match(detailSuffix, /金额未知/);

  // 出口 4: _贝币账本 redactMvuAmount 脱敏 mvuLine（sendPlayerRedPacket 参数 + economy-wallet 源码契约）
  assert.equal(env.walletCalls.length, 1);
  assert.equal(env.walletCalls[0].redactMvuAmount, true);
  assert.doesNotMatch(env.walletCalls[0].mvuLine, /18,?888/, 'redacted mvuLine must hide unopened DM amount');
  assert.match(env.walletCalls[0].mvuLine, /金额待拆开揭晓/);
  assert.match(walletSrc, /if\s*\(redactMvuAmount\)\s*\{[\s\S]*?金额待拆开揭晓/);

  // 首轮发给 AI 的 paymentHint 也严禁泄露金额
  assert.equal(env.tasks.length, 1);
  assert.doesNotMatch(env.tasks[0].payload.paymentHint, /18,?888/);
  assert.match(env.tasks[0].payload.paymentHint, /<rp_open id=/);
});

test('3. 私聊红包 2 步盲拆 <rp_open/> 揭晓金额 + claimReactionTriggered 防循环守卫', async () => {
  const env = createRedPacketHarness({});
  const sendRes = await env.engineCtx.sendPlayerRedPacket('今汐', { total: 6666, note: '一点心意' });
  assert.equal(sendRes.ok, true);
  assert.equal(env.tasks.length, 1);

  // 第 1 次 AI 输出 <rp_open/>：揭晓真实金额并仅触发 1 次高优反应任务（同时清掉非法 <rp_refund/>）
  const r1 = await env.helpersCtx.applyAiRedPacketOpenActions(
    '今汐',
    `<sms>咦，红包？我拆开看看</sms><rp_open id="${sendRes.rpId}"/><rp_refund id="${sendRes.rpId}"/>`
  );
  assert.equal(r1.cleaned, '<sms>咦，红包？我拆开看看</sms>');
  assert.equal(r1.opened.length, 1);
  assert.equal(r1.opened[0].amount, 6666);

  const entry = env.logs['今汐'].find((m) => m.type === 'redpacket');
  assert.equal(entry.redpacket.status, 'claimed');
  assert.equal(entry.redpacket.blindRevealed, true);
  assert.equal(entry.redpacket.claimReactionTriggered, true);
  assert.match(entry.content, /6666贝币 \| 已领取/);
  assert.match(formatRedPacketContextLine(entry, '今汐'), /6,666/);
  assert.match(formatRedPacketDetailSuffix(entry, '今汐'), /6,666/);

  assert.equal(env.tasks.length, 2, 'must enqueue 1 reaction task after blind reveal');
  assert.equal(env.tasks[1]._priorityHead, true);
  assert.equal(env.tasks[1]._bypassLimit, true);
  assert.match(env.tasks[1].payload.paymentHint, /6,666/);

  // 第 2 次重复 <rp_open/>：已拆且 claimReactionTriggered=true，绝不重复触发反应循环
  const r2 = await env.helpersCtx.applyAiRedPacketOpenActions('今汐', `<sms>谢谢</sms><rp_open id="${sendRes.rpId}"/>`);
  assert.equal(r2.opened.length, 0);
  assert.equal(env.tasks.length, 2, 'duplicate <rp_open/> must not loop reactions');
});

test('4. 玩家拆开 NPC 私聊红包入账、无退还按钮且严格只触发 1 次 NPC 反应', async () => {
  const env = createRedPacketHarness({});
  const rpObj = await env.helpersCtx.createIncomingPrivateRedPacket('长离', { total: 8888, note: '买点好吃的' });
  assert.ok(rpObj);
  const entry = env.logs['长离'].find((m) => m.type === 'redpacket');
  assert.doesNotMatch(entry.content, /8,?888/, 'unopened incoming DM RP hides amount');

  // 玩家点击拆开
  const claimRes = await env.engineCtx.claimIncomingRedPacket('长离', entry.msgId);
  assert.equal(claimRes.ok, true);
  assert.equal(claimRes.amount, 8888);
  assert.equal(claimRes.redpacket.status, 'claimed');
  assert.equal(claimRes.redpacket.blindRevealed, true);
  assert.equal(claimRes.redpacket.claimReactionTriggered, true);
  assert.equal(env.walletCalls.length, 1);
  assert.equal(env.walletCalls[0].delta, 8888);
  assert.equal(env.walletCalls[0].category, 'redpacket_in');
  assert.equal(env.tasks.length, 1, 'player claiming NPC DM RP triggers 1 NPC reaction');
  assert.match(env.tasks[0].payload.paymentHint, /8,888/);

  // 重复拆开被拦，不重复入账、不重复触发反应
  const dupRes = await env.engineCtx.claimIncomingRedPacket('长离', entry.msgId);
  assert.equal(dupRes.ok, false);
  assert.equal(dupRes.alreadyClaimed, true);
  assert.equal(env.walletCalls.length, 1);
  assert.equal(env.tasks.length, 1);

  // UI 契约：未拆私聊红包隐藏「查看领取详情」，且整个红包弹窗零退还/拒绝按钮
  assert.match(payModalsSrc, /const hideDetailLink\s*=\s*isPrivate\s*&&\s*!rp\.fromUser\s*&&\s*rp\.status\s*===\s*'open'/);
  const rpModalSlice = payModalsSrc.slice(payModalsSrc.indexOf('export function openRedPacketModal'), payModalsSrc.indexOf('export function openRedPacketDetailView'));
  assert.doesNotMatch(rpModalSlice, /退还|拒绝|refund|reject/i, 'DM redpacket modal must have zero reject button');
});
