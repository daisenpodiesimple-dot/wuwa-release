/**
 * @file sidequest-rename-migration.test.mjs
 * @description MVU 5 个支线变量更名（伴星 → 支线）无损迁移、回退读取与旧指令门禁回归测试
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getCompletedSideQuestsMap,
  getCurrentSideQuest,
  hasLegacyCompanionKeys,
  isCompanionCompleted,
  migrateLegacyCompanionKeys,
} from '../shared/contracts/companion.js';
import { migrateV1ToV2 } from '../shared/migration/v1-to-v2.js';
import { buildWuwaMvuSchema } from '../packages/var-schema/core/schema-builder.js';
import { LOCAL_COMPANION_MAP, LOCAL_STORY_MAP } from '../packages/plot-logic/data/story-db.js';
import { calculateStoryLogic } from '../packages/plot-logic/core/story-calculator.js';
import { stripUnauthorizedSideQuestCommands } from '../packages/plot-logic/core/mvu-guards.js';
import { extractAndInspectPatch, isReadonlyPatchPath } from '../packages/terminal/core/oracle-mvu-patch.js';
import {
  inspectPatchBatchOps,
  inspectStoryCommandOp,
  validateCommandOpsBeforeApply,
} from '../packages/terminal/core/oracle-command-guard.js';
import { buildSystemInternalStateBlock } from '../packages/terminal/core/oracle-wb-helpers.js';
import { buildChaptersSheetBodyHtml } from '../packages/terminal/ui/oracle-render.js';
import { isCharContactUnlocked } from '../packages/terminal/core/contact-unlock.js';

function createMockZod() {
  const cloneDefault = (d) => (typeof d === 'object' && d !== null ? JSON.parse(JSON.stringify(d)) : d);
  const wrap = (fn, extras = {}) => {
    const schema = {
      parse: (v) => fn(v),
      optional: () => wrap((v) => (v === undefined ? undefined : fn(v)), extras),
      nullable: () => wrap((v) => (v === null ? null : fn(v)), extras),
      prefault: (d) => wrap((v) => fn(v === undefined ? cloneDefault(d) : v), extras),
      readonly: () => schema,
      describe: () => schema,
      min: (m) =>
        wrap((v) => {
          const out = fn(v);
          if (typeof out === 'number' && out < m) throw new TypeError(`Expected >= ${m}, got ${out}`);
          if (typeof out === 'string' && out.length < m) throw new TypeError(`Expected len >= ${m}`);
          return out;
        }, extras),
      max: (m) =>
        wrap((v) => {
          const out = fn(v);
          if (typeof out === 'number' && out > m) throw new TypeError(`Expected <= ${m}, got ${out}`);
          if (typeof out === 'string' && out.length > m) throw new TypeError(`Expected len <= ${m}`);
          return out;
        }, extras),
      ...(extras.onPassthrough ? { passthrough: extras.onPassthrough } : {}),
    };
    return schema;
  };
  const makeObjectParser = (shape, loose) => (v) => {
    if (!v || typeof v !== 'object' || Array.isArray(v)) throw new TypeError('Expected object');
    const out = loose ? { ...v } : {};
    for (const [k, sub] of Object.entries(shape)) {
      const parsed = sub.parse(v[k]);
      if (parsed !== undefined) out[k] = parsed;
      else if (loose) delete out[k];
    }
    return out;
  };
  return {
    string: () =>
      wrap((v) => {
        if (typeof v !== 'string') throw new TypeError(`Expected string, got ${typeof v}`);
        return v;
      }),
    number: () =>
      wrap((v) => {
        if (typeof v !== 'number' || !Number.isFinite(v)) throw new TypeError(`Expected number, got ${String(v)}`);
        return v;
      }),
    boolean: () =>
      wrap((v) => {
        if (typeof v !== 'boolean') throw new TypeError(`Expected boolean, got ${typeof v}`);
        return v;
      }),
    enum: (vals) =>
      wrap((v) => {
        if (!vals.includes(v)) throw new TypeError(`Expected enum [${vals.join(', ')}], got ${String(v)}`);
        return v;
      }),
    any: () => wrap((v) => v),
    coerce: {
      number: () =>
        wrap((v) => {
          if (v === undefined || typeof v === 'symbol') throw new TypeError('Expected coercible number');
          const n = Number(v);
          if (!Number.isFinite(n)) throw new TypeError(`Invalid coerce.number: ${String(v)}`);
          return n;
        }),
    },
    array: (item) =>
      wrap((v) => {
        if (!Array.isArray(v)) throw new TypeError('Expected array');
        return v.map((x) => item.parse(x));
      }),
    record: (keySchema, valSchema) =>
      wrap((v) => {
        if (!v || typeof v !== 'object' || Array.isArray(v)) throw new TypeError('Expected record object');
        const out = {};
        for (const [k, item] of Object.entries(v)) {
          keySchema.parse(k);
          out[k] = valSchema.parse(item);
        }
        return out;
      }),
    preprocess: (pre, inner) => wrap((v) => inner.parse(pre(v))),
    object: (shape) => wrap(makeObjectParser(shape, false), { onPassthrough: () => wrap(makeObjectParser(shape, true)) }),
    looseObject: (shape) => wrap(makeObjectParser(shape, true)),
  };
}

function setupSharedMaps() {
  const prevShared = globalThis.WuWaShared;
  globalThis.WuWaShared = {
    STORY_MAP: LOCAL_STORY_MAP,
    COMPANION_MAP: LOCAL_COMPANION_MAP,
    LOCAL_STORY_MAP,
    isReady: true,
  };
  return () => {
    if (prevShared === undefined) delete globalThis.WuWaShared;
    else globalThis.WuWaShared = prevShared;
  };
}

function createCleanV4Stat(ver = '3.3', partIdx = 6, isPostScript = true) {
  const majorVerIdx = LOCAL_STORY_MAP.findIndex((v) => v.version === ver);
  assert.ok(majorVerIdx >= 0, `未找到版本 ${ver}`);
  return {
    _storyState: {
      majorVerIdx,
      partIdx,
      isPostScript,
      _anchorVer: ver,
      activeCompanion: null,
      _schemaVer: 4,
      _companionAutoUnlock: true,
      _companionMigrated: true,
      _sideQuestMigrated: true,
    },
    世界: { 当前时间: '新历624年 1月1日 周一 08:00', 所在地点: '今州城', 天气: '晴朗', 环境状态: '平静' },
    玩家: { 性别: '男', 物品栏: {}, 贝币: 100 },
    角色: {},
    剧情: {
      剧情显示: isPostScript ? `v${ver} 后日谈` : `v${ver} Part ${partIdx + 1}`,
      剧情权重: (Number(ver.replace('.', '')) || 10) * 100 + partIdx + 1,
      是否为后日谈: isPostScript,
      当前支线: null,
      已完成支线: {},
      主线进度: {},
    },
    指令: {
      推进剧情: null,
      跳转版本: null,
      跳转版本_选项: null,
      修改后日谈模式为: null,
      重置高潮计数_角色名: null,
    },
  };
}

test('companion.js：hasLegacyCompanionKeys、不可变 migrateLegacyCompanionKeys 与混合态优先级读取', () => {
  // 1. hasLegacyCompanionKeys 精准识别 6 个旧键位置与干净态
  assert.equal(hasLegacyCompanionKeys(null), false);
  assert.equal(hasLegacyCompanionKeys('str'), false);
  const clean = createCleanV4Stat('1.0', 0, false);
  assert.equal(hasLegacyCompanionKeys(clean), false);
  assert.equal(migrateLegacyCompanionKeys(clean), clean, '无旧键时应零拷贝原样返回');

  assert.equal(hasLegacyCompanionKeys({ 已完成伴星: { 吟霖: true } }), true);
  assert.equal(hasLegacyCompanionKeys({ 剧情: { 已完成伴星: {} } }), true);
  assert.equal(hasLegacyCompanionKeys({ 剧情: { 当前伴星: null } }), true);
  assert.equal(hasLegacyCompanionKeys({ 指令: { 开启伴星: null } }), true);
  assert.equal(hasLegacyCompanionKeys({ 指令: { 退出伴星: null } }), true);
  assert.equal(hasLegacyCompanionKeys({ 指令: { 设置伴星完成: null } }), true);

  // 2. 不可变性 + 混合态优先级（剧情.已完成支线 > 剧情.已完成伴星 > 顶层 已完成伴星）+ 3 条旧指令迁移
  const frozenInput = Object.freeze({
    已完成伴星: Object.freeze({ 吟霖: true, 长离: true, 安可: true }),
    剧情: Object.freeze({
      已完成支线: Object.freeze({ 吟霖: false, 椿: true }),
      已完成伴星: Object.freeze({ 吟霖: true, 长离: false, 折枝: true }),
      当前支线: null,
      当前伴星: '  长离  ',
    }),
    指令: Object.freeze({
      开启支线: Object.freeze({ character: '椿', stepIdx: 0 }),
      开启伴星: Object.freeze({ character: '吟霖', stepIdx: 0 }),
      退出伴星: Object.freeze({ markCompleted: true }),
      设置伴星完成: Object.freeze({ character: '安可', completed: true }),
    }),
  });

  const migrated = migrateLegacyCompanionKeys(frozenInput);
  assert.notEqual(migrated, frozenInput);
  assert.equal(hasLegacyCompanionKeys(migrated), false);
  assert.equal(Object.hasOwn(migrated, '已完成伴星'), false);
  assert.equal(Object.hasOwn(migrated.剧情, '已完成伴星'), false);
  assert.equal(Object.hasOwn(migrated.剧情, '当前伴星'), false);
  assert.equal(Object.hasOwn(migrated.指令, '开启伴星'), false);
  assert.equal(Object.hasOwn(migrated.指令, '退出伴星'), false);
  assert.equal(Object.hasOwn(migrated.指令, '设置伴星完成'), false);

  assert.deepEqual(migrated.剧情.已完成支线, {
    吟霖: false,
    椿: true,
    长离: false,
    折枝: true,
    安可: true,
  });
  assert.equal(migrated.剧情.当前支线, '长离');
  assert.deepEqual(migrated.指令.开启支线, { character: '椿', stepIdx: 0 }, '已有新指令键不被旧键覆盖');
  assert.deepEqual(migrated.指令.退出支线, { markCompleted: true });
  assert.deepEqual(migrated.指令.设置支线完成, { character: '安可', completed: true });

  // 3. 当前支线已有值时优先保留新键
  const keepCurNew = migrateLegacyCompanionKeys({
    剧情: { 当前支线: '折枝', 当前伴星: '吟霖' },
  });
  assert.equal(keepCurNew.剧情.当前支线, '折枝');
  assert.equal(Object.hasOwn(keepCurNew.剧情, '当前伴星'), false);

  // 4. 读取器 getCompletedSideQuestsMap / getCurrentSideQuest / isCompanionCompleted
  assert.deepEqual(getCompletedSideQuestsMap(frozenInput), {
    吟霖: false,
    长离: false,
    安可: true,
    折枝: true,
    椿: true,
  });
  assert.equal(isCompanionCompleted(frozenInput, '吟霖'), false, '新键 false 优先于旧键 true');
  assert.equal(isCompanionCompleted(frozenInput, '安可'), true, '顶层旧键应正常回退读取');
  assert.equal(isCompanionCompleted(frozenInput, '折枝'), true, '剧情旧键应正常回退读取');
  assert.equal(getCurrentSideQuest(frozenInput), '长离');
  assert.equal(getCurrentSideQuest({ 剧情: { 当前支线: '椿', 当前伴星: '吟霖' } }), '椿');
  assert.equal(getCurrentSideQuest({ 剧情: { 当前支线: null, 当前伴星: '' } }), null);
});

test('var-schema/schema-builder.js：老存档含旧伴星键经 buildWuwaMvuSchema 解析自动迁移且无旧键残留', () => {
  const schema = buildWuwaMvuSchema(createMockZod());
  const legacySave = {
    _storyState: { majorVerIdx: 3, partIdx: 2, isPostScript: true, _anchorVer: '1.3', _schemaVer: 4 },
    世界: { 当前时间: '新历624年', 所在地点: '黑海岸', 天气: '晴朗', 环境状态: '平静' },
    玩家: { 性别: '女', 物品栏: {}, 贝币: 200 },
    角色: {},
    已完成伴星: { 安可: true },
    剧情: {
      剧情显示: 'v1.3 后日谈',
      剧情权重: 1304,
      是否为后日谈: true,
      已完成伴星: { 吟霖: true, 折枝: 'true' },
      当前伴星: '长离',
      主线进度: {},
    },
    指令: {
      开启伴星: { character: '椿', stepIdx: '0' },
      退出伴星: { markCompleted: 'true' },
      设置伴星完成: { character: '赞妮', completed: '1' },
    },
  };

  const parsed = schema.parse(legacySave);
  assert.equal(hasLegacyCompanionKeys(parsed), false);
  assert.deepEqual(parsed.剧情.已完成支线, { 吟霖: true, 折枝: true, 安可: true });
  assert.equal(parsed.剧情.当前支线, '长离');
  assert.deepEqual(parsed.指令.开启支线, { character: '椿', stepIdx: 0 });
  assert.deepEqual(parsed.指令.退出支线, { markCompleted: true });
  assert.deepEqual(parsed.指令.设置支线完成, { character: '赞妮', completed: true });
  assert.equal(Object.hasOwn(parsed, '已完成伴星'), false);
  assert.equal(Object.hasOwn(parsed.剧情, '已完成伴星'), false);
  assert.equal(Object.hasOwn(parsed.剧情, '当前伴星'), false);
  assert.equal(Object.hasOwn(parsed.指令, '开启伴星'), false);
  assert.equal(Object.hasOwn(parsed.指令, '退出伴星'), false);
  assert.equal(Object.hasOwn(parsed.指令, '设置伴星完成'), false);

  // 字符串布尔旧指令 退出伴星: 'false' -> 退出支线: null
  const legacyExitFalse = schema.parse({
    ...createCleanV4Stat('3.3', 6, true),
    指令: { 退出伴星: 'false' },
  });
  assert.equal(legacyExitFalse.指令.退出支线, null);
  assert.equal(Object.hasOwn(legacyExitFalse.指令, '退出伴星'), false);
});

test('plot-logic：calculateStoryLogic 自动迁移旧档与兼容旧指令全清空；stripUnauthorizedSideQuestCommands 拦截新旧 6 键', () => {
  const restore = setupSharedMaps();
  try {
    // 1. 旧键存档自动迁移并删除旧键
    const legacyStat = createCleanV4Stat('3.3', 6, true);
    delete legacyStat.剧情.已完成支线;
    delete legacyStat.剧情.当前支线;
    legacyStat.已完成伴星 = { 安可: true };
    legacyStat.剧情.已完成伴星 = { 吟霖: true };
    legacyStat.剧情.当前伴星 = null;

    const migrated = calculateStoryLogic(legacyStat);
    assert.equal(hasLegacyCompanionKeys(migrated), false);
    assert.equal(migrated.剧情.已完成支线.吟霖, true);
    assert.equal(migrated.剧情.已完成支线.安可, true);
    assert.equal(migrated.剧情.当前支线, null);
    assert.equal(Object.hasOwn(migrated, '已完成伴星'), false);
    assert.equal(Object.hasOwn(migrated.剧情, '已完成伴星'), false);
    assert.equal(Object.hasOwn(migrated.剧情, '当前伴星'), false);

    // 2. 兼容执行旧指令名（开启伴星 -> 退出伴星 -> 设置伴星完成）并全清空
    const openLegacy = JSON.parse(JSON.stringify(migrated));
    openLegacy.指令.开启伴星 = { character: '边缘行者联动', stepIdx: 0 };
    const afterOpen = calculateStoryLogic(openLegacy);
    assert.equal(afterOpen.剧情.当前支线, '边缘行者联动');
    assert.equal(hasLegacyCompanionKeys(afterOpen), false);
    assert.equal(afterOpen.指令.开启支线, undefined);
    assert.equal(afterOpen.指令.开启伴星, undefined);

    const exitLegacy = JSON.parse(JSON.stringify(afterOpen));
    exitLegacy.指令.退出伴星 = { markCompleted: true };
    const afterExit = calculateStoryLogic(exitLegacy);
    assert.equal(afterExit.剧情.当前支线, null);
    assert.equal(afterExit.剧情.已完成支线['边缘行者联动'], true);
    assert.equal(hasLegacyCompanionKeys(afterExit), false);
    assert.equal(afterExit.指令.退出支线, undefined);
    assert.equal(afterExit.指令.退出伴星, undefined);

    const markLegacy = JSON.parse(JSON.stringify(afterExit));
    markLegacy.指令.设置伴星完成 = { character: '长离', completed: true };
    const afterMark = calculateStoryLogic(markLegacy);
    assert.equal(afterMark.剧情.已完成支线['长离'], true);
    assert.equal(hasLegacyCompanionKeys(afterMark), false);
    assert.equal(afterMark.指令.设置支线完成, undefined);
    assert.equal(afterMark.指令.设置伴星完成, undefined);

    // 3. stripUnauthorizedSideQuestCommands 同时拦截新旧 6 个指令键且保留无关指令
    const guardStat = createCleanV4Stat('1.0', 0, false);
    guardStat.指令 = {
      推进剧情: true,
      开启支线: { character: '吟霖', stepIdx: 0 },
      退出支线: { markCompleted: true },
      设置支线完成: { character: '吟霖', completed: true },
      开启伴星: { character: '椿', stepIdx: 0 },
      退出伴星: { markCompleted: false },
      设置伴星完成: { character: '椿', completed: true },
    };
    const stripped = stripUnauthorizedSideQuestCommands(guardStat);
    assert.equal(stripped.length, 6);
    for (const key of ['开启支线', '退出支线', '设置支线完成', '开启伴星', '退出伴星', '设置伴星完成']) {
      assert.equal(Object.hasOwn(guardStat.指令, key), false, `未清理指令键: ${key}`);
    }
    assert.equal(guardStat.指令.推进剧情, true, '无关指令不应被误清');
  } finally {
    restore();
  }
});

test('terminal/oracle-command-guard.js：旧伴星指令路径自动转为新键并受同一门禁与只读保护', () => {
  const restore = setupSharedMaps();
  try {
    const main10 = createCleanV4Stat('1.0', 1, false);
    const epi10 = createCleanV4Stat('1.0', 2, true);
    const epi33 = createCleanV4Stat('3.3', 6, true);
    const sideActiveLegacy = {
      _storyState: {
        majorVerIdx: epi33._storyState.majorVerIdx,
        partIdx: 6,
        isPostScript: false,
        _anchorVer: '3.3',
        activeCompanion: {
          character: '边缘行者联动',
          sourceVer: '3.4',
          stepIdx: 0,
          returnMain: { majorVerIdx: epi33._storyState.majorVerIdx, partIdx: 6, isPostScript: true, _anchorVer: '3.3' },
        },
      },
      剧情: { 剧情显示: 'v3.4 Part 1: 边缘行者联动', 是否为后日谈: false, 当前伴星: '边缘行者联动', 已完成伴星: {} },
      指令: {},
    };

    // 1. 主线期输出旧指令 /指令/开启伴星 -> 同样拦截，绝不放行
    const blockedMain = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/开启伴星","value":{"character":"吟霖","stepIdx":0}}]</JSONPatch></UpdateVariable>',
      main10
    );
    assert.equal(blockedMain.ops.length, 0);
    assert.match(blockedMain.dropped[0], /主线剧情进行中无法开启支线/);
    assert.throws(
      () => validateCommandOpsBeforeApply([{ op: 'replace', path: '/指令/开启伴星', value: { character: '吟霖', stepIdx: 0 } }], main10),
      /主线剧情进行中无法开启支线/
    );

    // 2. 后日谈但未解锁 -> /指令/开启伴星 同样拦截
    const blockedLocked = inspectStoryCommandOp(
      { op: 'add', path: '/指令/开启伴星', value: { character: '边缘行者联动', stepIdx: 0 } },
      epi10
    );
    assert.equal(blockedLocked.ok, false);
    assert.match(blockedLocked.reason, /需先完成 v3\.3 主线进入后日谈/);

    // 3. 未在支线中 -> /指令/退出伴星 同样拦截
    const blockedExit = inspectStoryCommandOp(
      { op: 'add', path: '/指令/退出伴星', value: { markCompleted: true } },
      epi33
    );
    assert.equal(blockedExit.ok, false);
    assert.match(blockedExit.reason, /无需退出支线/);

    // 4. 合法场景下 3 条旧指令均转为新键且不残留旧路径
    const openOk = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/开启伴星","value":{"character":"边缘行者联动","stepIdx":0}}]</JSONPatch></UpdateVariable>',
      epi33
    );
    assert.equal(openOk.ops.length, 1);
    assert.equal(openOk.ops[0].path, '/指令/开启支线');
    assert.equal(openOk.ops[0].op, 'add');
    assert.deepEqual(openOk.ops[0].value, { character: '边缘行者联动', stepIdx: 0 });
    assert.equal(validateCommandOpsBeforeApply([{ op: 'replace', path: '/指令/开启伴星', value: { character: '边缘行者联动' } }], epi33)[0].path, '/指令/开启支线');

    const exitOk = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"add","path":"/指令/退出伴星","value":{"markCompleted":"true"}}]</JSONPatch></UpdateVariable>',
      sideActiveLegacy
    );
    assert.equal(exitOk.ops.length, 1);
    assert.equal(exitOk.ops[0].path, '/指令/退出支线');
    assert.deepEqual(exitOk.ops[0].value, { markCompleted: true });

    const markOk = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/设置伴星完成","value":{"character":"吟霖","completed":"1"}}]</JSONPatch></UpdateVariable>',
      epi33
    );
    assert.equal(markOk.ops.length, 1);
    assert.equal(markOk.ops[0].path, '/指令/设置支线完成');
    assert.deepEqual(markOk.ops[0].value, { character: '吟霖', completed: true });

    // 5. 同批互斥门禁对旧键路径同样生效
    const legacyConflict = inspectPatchBatchOps(
      [
        { op: 'add', path: '/指令/退出伴星', value: { markCompleted: true } },
        { op: 'replace', path: '/指令/修改后日谈模式为', value: false },
      ],
      sideActiveLegacy
    );
    assert.equal(legacyConflict.ops.length, 1);
    assert.equal(legacyConflict.ops[0].path, '/指令/退出支线');
    assert.match(legacyConflict.dropped[0], /支线任务进行中无法切换后日谈模式|同批指令冲突/);

    // 6. 旧只读路径、顶层支线/伴星路径、嵌套子路径、move 与 copy 绕过全部拦截
    const readonlyPaths = [
      '/剧情/已完成伴星',
      '/剧情/已完成伴星/吟霖',
      '/剧情/当前伴星',
      '/剧情/当前伴星/sub',
      '/剧情/已完成支线',
      '/剧情/已完成支线/吟霖',
      '/剧情/当前支线',
      '/剧情/当前支线/sub',
      '/已完成伴星',
      '/已完成伴星/吟霖',
      '/已完成支线',
      '/已完成支线/吟霖',
      '/当前伴星',
      '/当前伴星/sub',
      '/当前支线',
      '/当前支线/sub',
      'stat_data.已完成伴星',
      '已完成伴星.吟霖',
      '/stat_data/已完成支线/吟霖',
    ];
    for (const p of readonlyPaths) {
      assert.equal(isReadonlyPatchPath(p), true, `只读路径必须拦截: ${p}`);
    }

    const legacyBypassOps = [
      { op: 'add', path: '/已完成伴星', value: { 吟霖: true } },
      { op: 'replace', path: '/已完成伴星/吟霖', value: true },
      { op: 'add', path: '/已完成支线', value: { 吟霖: true } },
      { op: 'replace', path: '/已完成支线/吟霖', value: true },
      { op: 'add', path: '/当前伴星', value: '吟霖' },
      { op: 'replace', path: '/当前伴星/nested', value: '吟霖' },
      { op: 'add', path: '/当前支线', value: '吟霖' },
      { op: 'replace', path: '/当前支线/nested', value: '吟霖' },
      { op: 'replace', path: '/剧情/已完成伴星/吟霖', value: true },
      { op: 'replace', path: '/剧情/当前伴星', value: '吟霖' },
      { op: 'replace', path: '/剧情/当前支线/nested', value: '吟霖' },
      { op: 'replace', path: '/指令/开启伴星/character', value: '吟霖' },
      { op: 'replace', path: '/stat_data/指令/退出伴星/markCompleted', value: true },
      { op: 'move', from: '/剧情/事件/tmp', path: '/指令/开启伴星' },
      { op: 'move', from: '/剧情/事件/tmp', path: '/已完成伴星' },
      { op: 'move', from: '/已完成伴星', path: '/剧情/事件/tmp' },
      { op: 'copy', from: '/剧情/事件/tmp', path: '/已完成伴星' },
      { op: 'copy', from: '/剧情/事件/tmp', path: '/指令/开启伴星' },
    ];
    for (const op of legacyBypassOps) {
      const inspected = inspectPatchBatchOps([op], epi33);
      assert.equal(inspected.ops.length, 0, `绕过攻击必须拦截: ${op.op} ${op.path}`);
      assert.throws(() => validateCommandOpsBeforeApply([op], epi33), Error, `落盘复核必须抛错: ${op.op} ${op.path}`);
    }
  } finally {
    restore();
  }
});

test('V1 扁平旧档与 V1/V2 混合清理迁移：顶层 已完成伴星/当前伴星 无损迁至 剧情.已完成支线/当前支线 且顶层零残留', () => {
  const restore = setupSharedMaps();
  try {
    const schema = buildWuwaMvuSchema(createMockZod());

    // 1. 纯 V1 扁平旧档（含顶层 已完成伴星 / 当前伴星 与旧指令）
    const v1Flat = {
      _storyState: { majorVerIdx: 0, partIdx: 0, isPostScript: false, _anchorVer: '1.0' },
      当前时间: '新历624年 3月1日 09:00',
      所在地点: '今州城',
      剧情显示: 'v1.0 Part 1: 但觉今州胜旧州 (上)',
      剧情权重: 1001,
      已完成伴星: { 吟霖: true, 长离: 'true' },
      当前伴星: '折枝',
      主角信息: { 性别: '女', 是否是漂泊者: true, 身份与额外设定: '漂泊者' },
      女性角色: {},
      指令: { 设置伴星完成: { character: '安可', completed: true } },
    };

    const migratedV1 = migrateV1ToV2(v1Flat);
    assert.deepEqual(migratedV1.剧情.已完成支线, { 吟霖: true, 长离: true });
    assert.equal(migratedV1.剧情.当前支线, '折枝');
    assert.equal(Object.hasOwn(migratedV1, '已完成伴星'), false);
    assert.equal(Object.hasOwn(migratedV1, '当前伴星'), false);
    assert.equal(hasLegacyCompanionKeys(migratedV1), false);

    // 经 buildWuwaMvuSchema + calculateStoryLogic 端到端闭环仍保留进度且顶层零残留
    const parsedV1 = schema.parse(v1Flat);
    assert.deepEqual(parsedV1.剧情.已完成支线, { 吟霖: true, 长离: true });
    assert.equal(parsedV1.剧情.当前支线, '折枝');
    assert.equal(hasLegacyCompanionKeys(parsedV1), false);

    const afterCalc = calculateStoryLogic(parsedV1);
    assert.equal(afterCalc.剧情.已完成支线.吟霖, true);
    assert.equal(afterCalc.剧情.已完成支线.长离, true);
    assert.equal(afterCalc.剧情.已完成支线.安可, true);
    assert.equal(hasLegacyCompanionKeys(afterCalc), false);
    assert.equal(Object.hasOwn(afterCalc, '已完成伴星'), false);
    assert.equal(Object.hasOwn(afterCalc, '当前伴星'), false);

    // 2. V1/V2 混合清理路径：先合并顶层旧键再清理，不覆盖新键且不降级 _schemaVer
    const mixedV1V2 = {
      ...createCleanV4Stat('1.3', 2, true),
      当前时间: '旧 V1 顶层时间残留',
      主角信息: { 性别: '男' },
      已完成伴星: { 吟霖: true, 安可: true },
      剧情: {
        ...createCleanV4Stat('1.3', 2, true).剧情,
        已完成支线: { 吟霖: false, 椿: true },
        当前支线: null,
        当前伴星: '长离',
      },
    };
    const cleaned = migrateV1ToV2(mixedV1V2);
    assert.equal(cleaned._storyState._schemaVer, 4, '清理混合残留时不应降级 _schemaVer');
    assert.deepEqual(cleaned.剧情.已完成支线, { 吟霖: false, 椿: true, 安可: true });
    assert.equal(cleaned.剧情.当前支线, '长离');
    assert.equal(Object.hasOwn(cleaned, '已完成伴星'), false);
    assert.equal(Object.hasOwn(cleaned, '当前伴星'), false);
    assert.equal(Object.hasOwn(cleaned, '当前时间'), false);
    assert.equal(hasLegacyCompanionKeys(cleaned), false);
  } finally {
    restore();
  }
});

test('混合态 { 已完成支线: {}, 已完成伴星: { 吟霖: true, 长离: true } }：terminal 读取器不被空对象遮蔽', () => {
  const restore = setupSharedMaps();
  try {
    const mixedStat = {
      ...createCleanV4Stat('1.3', 2, true),
      剧情: {
        剧情显示: 'v1.3 后日谈: 岸边 (已完结)',
        剧情权重: 1304,
        是否为后日谈: true,
        已完成支线: {},
        已完成伴星: { 吟霖: true, 长离: true },
        当前支线: null,
        主线进度: {},
      },
    };

    // 1. oracle-wb-helpers: buildSystemInternalStateBlock
    const block = buildSystemInternalStateBlock(mixedStat);
    assert.match(block, /"吟霖": true/);
    assert.match(block, /"长离": true/);
    assert.match(block, /吟霖（吟霖 · 此际我独行｜前置 v1\.0 后日谈｜v1\.0 P4~P5｜已完成）/);
    assert.match(block, /长离（长离 · 离火弈长生｜前置 v1\.1 后日谈｜v1\.1 P4~P5｜已完成）/);

    // 2. oracle-render: buildChaptersSheetBodyHtml
    const catalog = [
      { key: 'v1.0 P4', version: '1.0', part: 4, title: '此际我独行 (上)', isCompanion: true, companionCharacter: '吟霖', companionDisplayName: '吟霖 · 此际我独行' },
      { key: 'v1.1 P4', version: '1.1', part: 4, title: '离火弈长生 (上)', isCompanion: true, companionCharacter: '长离', companionDisplayName: '长离 · 离火弈长生' },
    ];
    const html = buildChaptersSheetBodyHtml(catalog, [], mixedStat);
    assert.equal((html.match(/已完成/g) || []).length, 2, '两位已完成支线角色均应渲染「已完成」状态');

    // 3. contact-unlock: isCharContactUnlocked
    assert.equal(
      isCharContactUnlocked('吟霖', {
        data: { plotWeight: 9999, companionKey: '吟霖' },
        isRoverPlayer: true,
        plotWeight: 1000,
        statData: mixedStat,
      }),
      true
    );
    assert.equal(
      isCharContactUnlocked('长离', {
        data: { plotWeight: 9999, companionKey: '长离' },
        isRoverPlayer: true,
        plotWeight: 1000,
        statData: mixedStat,
      }),
      true
    );
    assert.equal(
      isCharContactUnlocked('折枝', {
        data: { plotWeight: 9999, companionKey: '折枝' },
        isRoverPlayer: true,
        plotWeight: 1000,
        statData: mixedStat,
      }),
      false
    );
  } finally {
    restore();
  }
});
