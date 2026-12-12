import test, { before, beforeEach, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({ load: (url, ctx, next) => /\.(html|css)$/.test(url)
  ? { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(fs.readFileSync(fileURLToPath(url), 'utf8'))}` }
  : next(url, ctx) });

const clone = (v) => structuredClone(v);
const env = { chat: {}, global: {}, stat: {}, floors: [], fail: false };
let db, parser, store, resolver, contactOps, unlock, migrate, state;
let baseKeys;
const previous = new Map();
before(async () => {
  const globals = {
    SillyTavern: { getContext: () => ({ name1: '玩家甲', chatId: env.chatId }) },
    getVariables: ({ type } = {}) => type === 'chat' ? env.chat : type === 'global' ? env.global : { stat_data: env.stat },
    insertOrAssignVariables: async (patch, { type } = {}) => {
      if (env.fail && patch.feixun_logs) throw new Error('save failed');
      Object.assign(type === 'global' ? env.global : env.chat, clone(patch));
    },
    updateVariablesWith: async (fn, { type } = {}) => {
      const key = type === 'global' ? 'global' : 'chat';
      env[key] = clone(fn(clone(env[key]))); return clone(env[key]);
    },
    getLastMessageId: () => env.floors.at(-1)?.message_id ?? -1,
    getChatMessages: (range) => {
      if (typeof range === 'number') return clone(env.floors.filter((m) => m.message_id === (range === -1 ? env.floors.at(-1)?.message_id : range)));
      const [a, b] = String(range).split('-').map(Number);
      return clone(env.floors.filter((m) => m.message_id >= a && m.message_id <= b));
    },
    Mvu: {
      getMvuData: () => ({ stat_data: clone(env.stat) }),
      replaceMvuData: async (data) => { env.stat = clone(data.stat_data); },
    },
    toastr: { info() {}, success() {}, warning() {}, error() {} },
  };
  for (const [key, value] of Object.entries(globals)) { previous.set(key, globalThis[key]); globalThis[key] = value; }
  ({ FEIXUN_DB: db } = await import('../packages/terminal/data/feixun-db.js'));
  baseKeys = new Set(Object.keys(db.characters));
  parser = await import('../packages/terminal/core/mainline-parser.js');
  store = await import('../packages/terminal/core/mainline-sync-store.js');
  resolver = await import('../packages/terminal/core/mvu-role-resolver.js');
  contactOps = await import('../packages/terminal/core/contact-ops.js');
  unlock = await import('../packages/terminal/core/contact-unlock.js');
  ({ migrateAutoRoverContacts: migrate } = await import('../packages/terminal/core/rover-contact-migration.js'));
  state = await import('../packages/terminal/core/state.js');
});
after(() => { for (const [k, v] of previous) { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; } });
beforeEach(() => {
  env.chatId = 'A';
  for (const key of Object.keys(db.characters)) if (!baseKeys.has(key)) delete db.characters[key];
  env.chat = { feixun_logs: {}, fx_custom_chars: {}, fx_groups: {}, fx_unread: {}, fx_forced_unlocks: [] };
  env.global = { fx_global_config: {
    inject_mode: 'chat', mainline_linkage: { enabled: true, allow_ai_trigger: false },
    proactive: { enabled: false }, moments: { auto_refresh: false, sync_to_mainline: false },
    forum: { auto_refresh: false, sync_to_mainline: false }, bounty: { auto_refresh: false, sync_to_mainline: false },
  } };
  env.stat = { 玩家: { 是否是漂泊者: false, 性别: '男', 贝币: 100 },
    世界: { 当前时间: '新历624年3月12日 12:00', NPC漂泊者: { 是否存在: true, 性别: '女' } },
    剧情: { 剧情权重: 0 }, 角色: { 今汐: { 联系方式: false }, 女漂泊者: { 性别: '女', 是否在场: true, 联系方式: true } } };
  env.floors = []; env.fail = false;
  Object.assign(state.sharedQueue, { pendingLogs: {}, isMainGenerating: false, isQueueRunning: false, isSummaryRunning: false, pendingMainlineBackfill: false });
  Object.assign(state.uiState, { disposed: false, currentChatChar: null });
  Object.assign(state.uiHooks, { isPanelVisible: () => false, buildContactList() {}, updateFloatingBallBadge() {}, showBallNotify() {}, markTabsDirty() {} });
});

function parse(text, floorId = 10) { return parser.parseMainlineProtocols(text, { floorId, statData: env.stat }).messages; }
const incoming = (name, text = '你好') => `<fx_msg from="${name}" to="user">${text}</fx_msg>`;

test('跳剧情、联系方式 false 的内置角色来信会加好友、修正变量并收录', async () => {
  assert.equal((await store.importMainlineMessages(parse(incoming('今汐')))).importedCount, 1);
  assert.equal(env.stat.角色.今汐.联系方式, true);
  assert.ok(env.chat.fx_forced_unlocks.includes('今汐'));
  assert.equal(env.chat.feixun_logs.今汐[0].source, 'main');
  assert.equal(env.chat.feixun_logs.今汐[0].isInjected, true);
});

test('人物表已有或完全新出现的 NPC 来信都建立会话；不创建完整 MVU 人物', async () => {
  env.stat.角色.驿站管理员 = { 性别: '女', 联系方式: false, 是否在场: false };
  for (const name of ['驿站管理员', '来信旅人']) {
    assert.equal((await store.importMainlineMessages(parse(incoming(name)))).importedCount, 1);
    assert.equal(env.chat.fx_custom_chars[name].name, name);
    assert.equal(env.chat.feixun_logs[name][0].content, '你好');
  }
  assert.equal(env.stat.角色.驿站管理员.联系方式, true);
  assert.equal(env.chat.fx_custom_chars.驿站管理员.gender, '女');
  assert.equal(env.stat.角色.来信旅人, undefined);
});

test('第三方通讯不添加玩家好友；群聊新发送者与玩家代发可收录', async () => {
  await store.importMainlineMessages(parse('<fx_msg from="路人甲" to="路人乙">私事</fx_msg>'));
  assert.deepEqual(env.chat.fx_custom_chars, {});
  env.chat.fx_groups.group_1 = { name: '同行群', members: ['玩家甲'] };
  await store.importMainlineMessages(parse('<fx_msg from="路人甲" to="同行群">大家好</fx_msg>'));
  assert.equal(env.chat.feixun_logs.group_1[0].senderName, '路人甲');
  await store.importMainlineMessages(parse('<fx_msg from="user" to="今汐">晚上见</fx_msg>', 11));
  assert.equal(env.chat.feixun_logs.今汐[0].isUser, true);
});

test('同楼幂等、不同楼同文、同楼两条同文均按各次发送保留', async () => {
  const a = parse(incoming('今汐', '好的。'), 10);
  assert.equal((await store.importMainlineMessages(a)).importedCount, 1);
  assert.equal((await store.importMainlineMessages(a)).importedCount, 0);
  assert.equal((await store.importMainlineMessages(parse(incoming('今汐', '好的。'), 11))).importedCount, 1);
  assert.equal((await store.importMainlineMessages(parse(incoming('今汐', '好的。').repeat(2), 12))).importedCount, 2);
  assert.equal(env.chat.feixun_logs.今汐.length, 4);
});

test('保存失败不污染存档；重试能收录；第三方和危险键不会误建联系人', async () => {
  env.fail = true;
  await assert.rejects(store.importMainlineMessages(parse(incoming('今汐'))), /save failed/);
  assert.equal(env.chat.feixun_logs.今汐, undefined);
  env.fail = false;
  assert.equal((await store.importMainlineMessages(parse(incoming('今汐')))).importedCount, 1);
  for (const name of ['__proto__', 'constructor', 'prototype']) {
    await store.importMainlineMessages(parse(incoming(name)));
    assert.equal(Object.hasOwn(env.chat.fx_custom_chars, name), false);
  }
});

test('女漂泊者别名双向归属同一联系人，自动同步不会误建', async () => {
  for (const name of ['女漂泊者', '漂泊者（女）', '漂泊者(女)', '漂泊者']) {
    assert.equal(parser.resolveFeixunCharKey(name, env.stat), '漂泊者（女）');
  }
  assert.equal(resolver.resolveMvuRoleKey(env.stat.角色, '漂泊者（女）', env.stat), '女漂泊者');
  await unlock.syncMvuOnSceneNpcContacts(env.stat);
  assert.equal(env.chat.fx_custom_chars.女漂泊者, undefined);
  await store.importMainlineMessages(parse(incoming('女漂泊者')));
  assert.equal(env.chat.feixun_logs['漂泊者（女）'][0].senderName, '漂泊者（女）');
});

test('男女主角与 NPC 分开，显式性别冲突不串人，无 NPC 不给自己建好友', async () => {
  env.stat.玩家.是否是漂泊者 = true;
  assert.equal(parser.isPlayerIdentity('男漂泊者', env.stat), true);
  assert.equal(parser.isPlayerIdentity('女漂泊者', env.stat), false);
  assert.equal(parser.resolveFeixunCharKey('男漂泊者', env.stat), null);
  assert.equal(parse(incoming('女漂泊者'))[0].threadKey, '漂泊者（女）');
  env.stat.世界.NPC漂泊者.是否存在 = false;
  env.stat.玩家.性别 = '女';
  assert.equal(parse(incoming('女漂泊者')).length, 0);
});

test('用户手建同名角色保持独立，不被别名规则或迁移覆盖', async () => {
  const custom = { name: '女漂泊者', gender: '女', signature: '独立角色' };
  env.chat.fx_custom_chars.女漂泊者 = custom;
  db.characters.女漂泊者 = custom;
  assert.equal(parser.resolveFeixunCharKey('女漂泊者', env.stat), '女漂泊者');
  assert.equal(await migrate(env.stat), false);
  assert.equal(env.chat.fx_custom_chars.女漂泊者.signature, '独立角色');
  const manual = { name: '漂泊者(女)', gender: '女', signature: '手建半角名' };
  env.chat.fx_custom_chars['漂泊者(女)'] = manual;
  db.characters['漂泊者(女)'] = manual;
  env.stat.角色['漂泊者(女)'] = { 性别: '女', 联系方式: false };
  env.stat.角色.漂泊者 = { 性别: '女', 联系方式: false };
  delete env.stat.角色.女漂泊者;
  assert.equal(resolver.resolveMvuRoleKey(env.stat.角色, '漂泊者（女）', env.stat), '漂泊者');
  await store.importMainlineMessages(parse(incoming('漂泊者')));
  assert.equal(env.stat.角色['漂泊者(女)'].联系方式, false);
  assert.equal(env.stat.角色.漂泊者.联系方式, true);
});

test('误建旧档归并消息、未读、群成员、置顶、强解、摘要与来源；重复执行不增生', async () => {
  env.chat.fx_custom_chars.女漂泊者 = { name: '女漂泊者', autoFromMvu: true };
  db.characters.女漂泊者 = env.chat.fx_custom_chars.女漂泊者;
  env.floors = [{ message_id: 10, role: 'assistant', message: incoming('女漂泊者'), variables: { stat_data: clone(env.stat) } }];
  const oldHash = parser.computeMainlineHash('msg|10|1|女漂泊者|女漂泊者|你好');
  env.chat.feixun_logs = {
    '漂泊者（女）': [{ msgId: 'No.001', globalMsgId: 'old', timestamp: 1, content: '旧消息' }],
    女漂泊者: [{ msgId: 'No.001', globalMsgId: 'new', timestamp: 2, content: '你好', senderName: '女漂泊者', isUser: false, source: 'main', sourceFloor: 10, sourceHash: oldHash }],
  };
  env.chat.fx_unread = { 女漂泊者: 2, '漂泊者（女）': 1 };
  env.chat.fx_pinned_chars = ['女漂泊者']; env.chat.fx_forced_unlocks = ['女漂泊者'];
  env.chat.fx_groups.group_1 = { name: '同行', members: ['女漂泊者', '漂泊者（女）'] };
  env.chat.fx_summaries = { 女漂泊者: [{ summaryId: 'sum', coveredMsgIds: ['new'], content: '记忆' }] };
  assert.equal(await migrate(env.stat), true);
  assert.equal(env.chat.fx_custom_chars.女漂泊者, undefined);
  assert.equal(env.chat.feixun_logs.女漂泊者, undefined);
  assert.equal(env.chat.feixun_logs['漂泊者（女）'].length, 2);
  assert.equal(env.chat.fx_unread['漂泊者（女）'], 3);
  assert.deepEqual(env.chat.fx_groups.group_1.members, ['漂泊者（女）']);
  assert.deepEqual(env.chat.fx_pinned_chars, ['漂泊者（女）']);
  assert.equal(env.chat.fx_summaries['漂泊者（女）'][0].endMsgId, 'No.002');
  assert.equal(await migrate(env.stat), false);
  assert.equal((await store.importMainlineMessages(parse(incoming('女漂泊者')))).importedCount, 0);
});

test('强解补录只处理当前 assistant 消息，不执行转账/调用；生成期间延后', async () => {
  env.floors = [
    { message_id: 1, role: 'assistant', message: incoming('今汐') + '<fx_transfer from="今汐" amount="50"/><fx_call char="今汐" intent="回复"/>' },
    { message_id: 2, role: 'user', message: incoming('长离') },
  ];
  state.sharedQueue.isMainGenerating = true;
  await contactOps.forceUnlockContact('今汐');
  assert.equal(env.chat.feixun_logs.今汐, undefined);
  assert.equal(state.sharedQueue.pendingMainlineBackfill, true);
  state.sharedQueue.isMainGenerating = false;
  await store.backfillMainlineMessages();
  assert.equal(env.chat.feixun_logs.今汐.length, 1);
  assert.equal(env.chat.feixun_logs.长离, undefined);
  assert.equal(env.stat.玩家.贝币, 100);
  assert.equal(state.sharedQueue.generationQueue.length, 0);
  await store.backfillMainlineMessages();
  assert.equal(env.chat.feixun_logs.今汐.length, 1);
});

test('真实回合事件：保存失败自动重试，同楼不重复；强解的延后补录在生成结束完成', async () => {
  const { initMainlineCoordinator } = await import('../packages/terminal/core/mainline-coordinator.js');
  const { DisposableStore } = await import('../shared/utils/dom.js');
  const nativeSet = globalThis.setTimeout, nativeClear = globalThis.clearTimeout;
  const timers = new Map(), handlers = new Map();
  let id = 0;
  globalThis.setTimeout = (fn, delay) => { timers.set(++id, { fn, delay }); return id; };
  globalThis.clearTimeout = (key) => timers.delete(key);
  const disposables = new DisposableStore();
  const flush = async () => { for (let i = 0; i < 30; i++) await new Promise(setImmediate); };
  const run = async (delay) => {
    const entry = [...timers].find(([, t]) => t.delay === delay);
    assert.ok(entry, `缺少 ${delay}ms 调度`);
    timers.delete(entry[0]); entry[1].fn(); await flush();
  };
  try {
    initMainlineCoordinator(disposables, (name, fn) => handlers.set(name, fn), state.sharedQueue.proactiveVer);
    handlers.get('chat_id_changed')(); timers.clear();
    env.floors = [{ message_id: 10, role: 'assistant', message: incoming('今汐', '最新消息') }];
    env.fail = true;
    handlers.get('generation_started')(); handlers.get('generation_ended')();
    await run(1200);
    assert.equal(env.chat.feixun_logs.今汐, undefined);
    env.fail = false;
    await run(1500);
    assert.equal(env.chat.feixun_logs.今汐.length, 1);
    handlers.get('generation_ended')(); await run(1200);
    assert.equal(env.chat.feixun_logs.今汐.length, 1);
    env.floors.unshift({ message_id: 5, role: 'assistant', message: incoming('长离', '之前的消息') });
    handlers.get('generation_started')();
    await contactOps.forceUnlockContact('长离');
    handlers.get('generation_ended')(); await run(1200);
    assert.equal(env.chat.feixun_logs.长离.length, 1);
    assert.equal(state.sharedQueue.pendingMainlineBackfill, false);
  } finally {
    disposables.dispose(); globalThis.setTimeout = nativeSet; globalThis.clearTimeout = nativeClear;
  }
});

test('归并较早记录后编号全序唯一、回复及摘要范围正确，下一条不会撞号', async () => {
  env.chat.fx_custom_chars.女漂泊者 = { name: '女漂泊者', autoFromMvu: true };
  db.characters.女漂泊者 = env.chat.fx_custom_chars.女漂泊者;
  env.chat.feixun_logs = {
    '漂泊者（女）': [{ msgId: 'No.001', globalMsgId: 'later', timestamp: 100, content: '后发' }],
    女漂泊者: [{ msgId: 'No.001', globalMsgId: 'early', timestamp: 1, content: '先发', senderName: '女漂泊者' },
      { msgId: 'No.002', globalMsgId: 'reply', timestamp: 2, content: '接话', replyTo: { msgId: 'No.001', senderName: '女漂泊者', content: '先发' } }],
  };
  await migrate(env.stat);
  await store.importMainlineMessages(parse(incoming('女漂泊者', '新消息'), 20));
  const logs = env.chat.feixun_logs['漂泊者（女）'];
  assert.deepEqual(logs.map((m) => m.msgId), ['No.001', 'No.002', 'No.003', 'No.004']);
  assert.equal(logs[1].replyTo.msgId, 'No.001');
});

test('有待写消息而暂缓迁移时，旧裸名联系人及记录都保留', async () => {
  env.chat.fx_custom_chars.漂泊者 = { name: '漂泊者', autoFromMvu: true };
  db.characters.漂泊者 = env.chat.fx_custom_chars.漂泊者;
  env.chat.feixun_logs.漂泊者 = [{ globalMsgId: 'keep', content: '保留' }];
  state.sharedQueue.pendingLogs.今汐 = [{ globalMsgId: 'pending', content: '待写' }];
  await unlock.syncMvuOnSceneNpcContacts(env.stat);
  assert.ok(env.chat.fx_custom_chars.漂泊者);
  assert.equal(env.chat.feixun_logs.漂泊者[0].globalMsgId, 'keep');
});

test('联系人写入等待期间切聊天，旧工作取消，不把来信和 MVU 写进新聊天', async () => {
  const original = globalThis.insertOrAssignVariables;
  let entered, release;
  const ready = new Promise((r) => { entered = r; });
  const blocked = new Promise((r) => { release = r; });
  globalThis.insertOrAssignVariables = async (patch, opts) => {
    if (patch.fx_forced_unlocks) { entered(); await blocked; }
    return original(patch, opts);
  };
  try {
    const work = store.importMainlineMessages(parse(incoming('今汐', 'A的消息')));
    await ready;
    env.chatId = 'B'; env.chat = { feixun_logs: {}, fx_custom_chars: {}, fx_unread: {} };
    release();
    await assert.rejects(work, (err) => err.code === 'FX_CHAT_CHANGED');
    assert.deepEqual(env.chat.feixun_logs, {});
    assert.equal(env.stat.角色.今汐.联系方式, false);
  } finally { globalThis.insertOrAssignVariables = original; }
});

test('MVU 两个写入口均失败时要求重试；重试补联系方式，不重复消息和未读', async () => {
  const originalMvu = globalThis.Mvu.replaceMvuData, originalInsert = globalThis.insertOrAssignVariables;
  globalThis.Mvu.replaceMvuData = async () => { throw new Error('MVU failed'); };
  globalThis.insertOrAssignVariables = async (patch, opts) => {
    if (opts?.type === 'message') throw new Error('MVU fallback failed');
    return originalInsert(patch, opts);
  };
  try { await assert.rejects(store.importMainlineMessages(parse(incoming('今汐'))), /MVU fallback failed/); }
  finally { globalThis.Mvu.replaceMvuData = originalMvu; globalThis.insertOrAssignVariables = originalInsert; }
  assert.equal(env.chat.feixun_logs.今汐.length, 1);
  assert.equal(env.chat.fx_unread.今汐, 1);
  await store.importMainlineMessages(parse(incoming('今汐')));
  assert.equal(env.stat.角色.今汐.联系方式, true);
  assert.equal(env.chat.feixun_logs.今汐.length, 1);
  assert.equal(env.chat.fx_unread.今汐, 1);
});

test('迁移同步健康和无元数据物理楼层；受损旧文本仍可精确修剪', async () => {
  const { pruneDamagedFeixunLogText } = await import('../packages/terminal/core/physical-log-prune.js');
  const originalSet = globalThis.setChatMessages;
  globalThis.setChatMessages = async (updates) => {
    for (const update of updates) Object.assign(env.floors.find((m) => m.message_id === update.message_id), clone(update));
  };
  const old = { msgId: 'No.001', globalMsgId: 'physical', timestamp: 1, gameTime: '12:00', senderName: '女漂泊者', content: '旧来信', isUser: false };
  const text = '<feixun_log player="玩家甲">\n[私聊|女漂泊者]\n[12:00] 女漂泊者: 旧来信\n</feixun_log>';
  env.chat.fx_custom_chars.女漂泊者 = { name: '女漂泊者', autoFromMvu: true };
  db.characters.女漂泊者 = env.chat.fx_custom_chars.女漂泊者;
  env.chat.feixun_logs.女漂泊者 = [old];
  env.floors = [
    { message_id: 1, role: 'user', message: text, data: { is_feixun_record: true, fx_records_map: { 女漂泊者: [old] } } },
    { message_id: 2, role: 'user', message: text, data: {} },
    { message_id: 3, role: 'user', message: '', data: { is_feixun_record: true, fx_records_map: { 女漂泊者: [old] } } },
  ];
  try { await migrate(env.stat); } finally { globalThis.setChatMessages = originalSet; }
  for (const floor of env.floors) {
    assert.ok(floor.data.fx_records_map['漂泊者（女）']);
    assert.equal(floor.data.fx_records_map.女漂泊者, undefined);
    assert.ok(!floor.message.includes('女漂泊者'));
  }
  assert.equal(env.floors[2].message, '');
  const result = pruneDamagedFeixunLogText(text, { charKey: '漂泊者（女）', displayName: '漂泊者', playerName: '玩家甲',
    targetMsgs: env.chat.feixun_logs['漂泊者（女）'] });
  assert.equal(result.text.trim(), '');
});
