/**
 * @file oracle-sidequest-adapt.test.mjs
 * @description 故事神鱼主线/支线解耦、v3.4 权重映射、三态大纲投喂、JSONPatch 防绕过与严格门禁回归测试
 */

import test from 'node:test';
import assert from 'node:assert/strict';

import {
  beginOracleMvuPatch,
  endOracleMvuPatch,
  isOracleMvuPatchActive,
} from '../shared/contracts/mvu-keys.js';
import { ALLOWED_GLOBAL_KEYS } from '../shared/contracts/registry.js';
import { LOCAL_STORY_MAP, LOCAL_COMPANION_MAP } from '../packages/plot-logic/data/story-db.js';
import { calculateStoryLogic } from '../packages/plot-logic/core/story-calculator.js';
import { protectMvuVariablesOnUpdate } from '../packages/plot-logic/core/mvu-guards.js';
import { resetPlotRuntimeFlags } from '../packages/plot-logic/core/manual-actions.js';
import { getPendingAiAdvanceOffer, resetRuntimeFlowState, runLogicFlow } from '../packages/plot-logic/core/runtime-flow.js';
import { buildWuwaMvuSchema } from '../packages/var-schema/core/schema-builder.js';
import {
  buildSystemInternalStateBlock,
  cleanEntryTitle,
  matchCompanionByStep,
  resolveCurrentChapterInfo,
} from '../packages/terminal/core/oracle-wb-helpers.js';
import { buildStoryOutlinePack } from '../packages/terminal/core/oracle-worldbook.js';
import {
  applyOracleJsonPatch,
  clearOracleUndoStack,
  extractAndInspectPatch,
  isReadonlyPatchPath,
  normalizePatchPath,
} from '../packages/terminal/core/oracle-mvu-patch.js';
import { doesBatchLeaveSideQuest, validateCommandOpsBeforeApply } from '../packages/terminal/core/oracle-command-guard.js';
import { buildChaptersSheetBodyHtml, buildPatchHtml } from '../packages/terminal/ui/oracle-render.js';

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

function setupSharedMaps(customCompanions = LOCAL_COMPANION_MAP) {
  const prevShared = globalThis.WuWaShared;
  globalThis.WuWaShared = {
    STORY_MAP: LOCAL_STORY_MAP,
    COMPANION_MAP: customCompanions,
    LOCAL_STORY_MAP,
    isReady: true,
  };
  return () => {
    if (prevShared === undefined) delete globalThis.WuWaShared;
    else globalThis.WuWaShared = prevShared;
  };
}

function withMockWorldbook(entries, fn) {
  const prevGetBookNames = globalThis.getCharWorldbookNames;
  const prevGetBook = globalThis.getWorldbook;
  globalThis.getCharWorldbookNames = () => ({ primary: 'WuWa_Test_WB', additional: [] });
  globalThis.getWorldbook = async () => entries;
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      if (prevGetBookNames === undefined) delete globalThis.getCharWorldbookNames;
      else globalThis.getCharWorldbookNames = prevGetBookNames;
      if (prevGetBook === undefined) delete globalThis.getWorldbook;
      else globalThis.getWorldbook = prevGetBook;
    });
}

function applyPatchOpsForTest(statData, ops) {
  const next = JSON.parse(JSON.stringify(statData));
  for (const opItem of ops) {
    const segs = opItem.path.slice(1).split('/').map((s) => s.replace(/~1/g, '/').replace(/~0/g, '~'));
    const leaf = segs.pop();
    let cur = next;
    for (const seg of segs) {
      if (!cur || typeof cur !== 'object') throw new Error(`Missing parent for ${opItem.path}`);
      cur = cur[seg];
    }
    if (opItem.op === 'remove') {
      if (!Object.hasOwn(cur, leaf)) throw new Error(`RFC 6902 remove failed: missing ${opItem.path}`);
      delete cur[leaf];
    } else if (opItem.op === 'add' || opItem.op === 'replace') {
      if (opItem.op === 'replace' && !Object.hasOwn(cur, leaf)) {
        throw new Error(`RFC 6902 replace failed: missing ${opItem.path}`);
      }
      cur[leaf] = JSON.parse(JSON.stringify(opItem.value));
    }
  }
  return next;
}

function createV2State(ver = '1.0', partIdx = 0, isPostScript = false) {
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
      当前伴星: null,
      已完成伴星: {},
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

test('收紧 createMockZod：拦截非法类型并验证 P2-1 退出伴星 null/字符串布尔契约', () => {
  const z = createMockZod();
  assert.throws(() => z.boolean().parse('false'), TypeError);
  assert.throws(() => z.coerce.number().parse('abc'), TypeError);
  assert.throws(() => z.string().parse(123), TypeError);
  assert.throws(() => z.number().parse('123'), TypeError);

  const schema = buildWuwaMvuSchema(z);
  const base = createV2State('3.3', 6, true);

  const nullMark = schema.parse({ ...base, 指令: { ...base.指令, 退出伴星: { markCompleted: null } } });
  assert.deepEqual(nullMark.指令.退出伴星, { markCompleted: null });

  const strTrue = schema.parse({ ...base, 指令: { ...base.指令, 退出伴星: 'true' } });
  assert.deepEqual(strTrue.指令.退出伴星, { markCompleted: false });

  const strFalse = schema.parse({ ...base, 指令: { ...base.指令, 退出伴星: 'false' } });
  assert.equal(strFalse.指令.退出伴星, null);

  const markStrFalse = schema.parse({ ...base, 指令: { ...base.指令, 退出伴星: { markCompleted: 'false' } } });
  assert.deepEqual(markStrFalse.指令.退出伴星, { markCompleted: false });

  const markStrTrue = schema.parse({ ...base, 指令: { ...base.指令, 退出伴星: { markCompleted: 'true' } } });
  assert.deepEqual(markStrTrue.指令.退出伴星, { markCompleted: true });

  assert.throws(() => schema.parse({ ...base, 指令: { ...base.指令, 开启伴星: { character: 123 } } }));
  assert.throws(() => schema.parse({ ...base, 指令: { ...base.指令, 开启伴星: { character: '吟霖', stepIdx: 'abc' } } }));
});

test('v3.4 后日谈、主线态支线标签、缺 _storyState 兜底与 v3.8 末版边界（P1-2 / P2-4 / P2-6）', () => {
  const restore = setupSharedMaps();
  try {
    const stat34 = createV2State('3.4', 1, true);
    stat34.剧情.剧情显示 = 'v3.4 后日谈: 我们选择天空 (已完结)';
    stat34.剧情.剧情权重 = 3406;
    stat34.剧情.已完成伴星 = { 吟霖: true };

    const cur34 = resolveCurrentChapterInfo(stat34, LOCAL_STORY_MAP, []);
    assert.equal(cur34.mode, 'epilogue');
    assert.equal(cur34.version, '3.4');
    assert.equal(cur34.part, 5, 'v3.4 后日谈必须映射到 weightPartNum=5');

    const block34 = buildSystemInternalStateBlock(stat34);
    assert.match(block34, /"当前剧情模式": "主线后日谈"/);
    assert.match(block34, /v3\.4: Part 4 ~ Part 5/);
    assert.doesNotMatch(block34, /v3\.4: Part 1 ~ Part 2/);
    assert.match(block34, /边缘行者联动（边缘行者联动 · 边缘幻梦｜前置 v3\.3 后日谈｜v3\.4 P1~P3｜已解锁待体验）/);
    assert.match(block34, /璇心如月寄尘情（璇心如月寄尘情｜前置 v3\.7 后日谈｜v3\.7 P4｜未解锁）/);

    // 主线进行中状态：前置已过支线改标「已解锁（进入后日谈可开启）」
    const statMain13 = createV2State('1.3', 1, false);
    const blockMain13 = buildSystemInternalStateBlock(statMain13);
    assert.match(blockMain13, /吟霖（吟霖 · 此际我独行｜前置 v1\.0 后日谈｜v1\.0 P4~P5｜已解锁（进入后日谈可开启））/);
    assert.doesNotMatch(blockMain13, /吟霖.*已解锁待体验/);

    // v3.8 最后一版本后日谈边界
    const stat38 = createV2State('3.8', 1, true);
    stat38.剧情.剧情显示 = 'v3.8 后日谈: 予以明日的花束 (已完结)';
    const cur38 = resolveCurrentChapterInfo(stat38, LOCAL_STORY_MAP, []);
    assert.equal(cur38.mode, 'epilogue');
    assert.equal(cur38.version, '3.8');
    assert.equal(cur38.part, 2);

    // 离线无 WuWaShared：支线识别、繁体 (簡) 剥离、缺 _storyState 仅凭 剧情显示 识别 v3.4 后日谈
    delete globalThis.WuWaShared;
    assert.equal(matchCompanionByStep('3.4', 1, '边缘幻梦 (上)', '✍️v3.4_P1__(简)_🌙边缘幻梦_(上)').character, '边缘行者联动');
    assert.equal(matchCompanionByStep('2.1', 2, '老人鱼海', '✍️v2.1_P2：老人鱼海').character, '老人鱼海');
    assert.equal(matchCompanionByStep('3.4', 4, '我们选择天空 (上)', '✍️v3.4_P4__我们选择天空（上）').isCompanion, false);
    assert.equal(cleanEntryTitle('(簡) 🌙边缘幻梦（上）'), '边缘幻梦 (上)');

    const noStoryState = {
      剧情: { 剧情显示: 'v3.4 后日谈: 我们选择天空 (已完结)', 当前伴星: null, 已完成伴星: {} },
    };
    const offlineList = [
      { key: 'v3.4 P4', version: '3.4', part: 4, isCompanion: false },
      { key: 'v3.4 P5', version: '3.4', part: 5, isCompanion: false },
    ];
    const curNoState = resolveCurrentChapterInfo(noStoryState, [], offlineList);
    assert.equal(curNoState.mode, 'epilogue');
    assert.equal(curNoState.version, '3.4');
    assert.equal(curNoState.part, 5);
  } finally {
    restore();
  }
});

test('大纲自动投喂：在线三态、离线无 WuWaShared（v3.4/v3.3 后日谈防串轨）、manualKeys 与 v3.8 末版边界', async () => {
  const mockEntries = [
    { name: '✍️v3.3 P1：昨夜群星 (上)', enabled: true, content: '[章节核心目标]\n3.3 开篇' },
    { name: '✍️v3.3 P7：在熔解的夜空下 (下)', enabled: true, content: '[章节核心目标]\n完成 3.3 主线收尾' },
    { name: '✍️v3.4 P1：[支线](简) 边缘行者联动 - 边缘幻梦 (上)', enabled: true, content: '[章节前置状态]\n- 地点：星炬学院\n[章节核心目标]\n初遇露西与丽贝卡' },
    { name: '✍️v3.4 P1：[支线](繁) 邊緣幻夢 (上)', enabled: false, content: '[章节核心目标]\n繁体版' },
    { name: '✍️v3.4 P2：[支线](简) 边缘行者联动 - 边缘幻梦 (中)', enabled: true, content: '[章节核心目标]\n深入幻梦街区' },
    { name: '✍️v3.4 P3：[支线](简) 边缘行者联动 - 边缘幻梦 (下)', enabled: true, content: '[章节核心目标]\n告别访客' },
    { name: '✍️v3.4 P4：我们选择天空 (上)', enabled: true, content: '[章节核心目标]\n踏上选择天空之路' },
    { name: '✍️v3.4 P5：我们选择天空 (下)', enabled: true, content: '[章节核心目标]\n3.4 主线决战与终章' },
    { name: '✍️v3.5 P1：遗音扶剑，荡梦而歌 (上)', enabled: true, content: '[章节核心目标]\n前往 3.5 新篇' },
    { name: '✍️v3.7 P4：[支线](简) 璇心如月寄尘情', enabled: true, content: '[章节核心目标]\n璇心支线' },
    { name: '✍️v3.8 P1：予以明日的花束 (上)', enabled: true, content: '[章节核心目标]\n3.8 上半' },
    { name: '✍️v3.8 P2：予以明日的花束 (下)', enabled: true, content: '[章节核心目标]\n3.8 终章' },
  ];

  const restore = setupSharedMaps();
  await withMockWorldbook(mockEntries, async () => {
    try {
      const idx33 = LOCAL_STORY_MAP.findIndex((v) => v.version === '3.3');
      // 1. 支线进行中
      const sideStat = createV2State('3.3', 6, false);
      sideStat._storyState.activeCompanion = {
        character: '边缘行者联动',
        sourceVer: '3.4',
        stepIdx: 0,
        returnMain: { majorVerIdx: idx33, partIdx: 6, isPostScript: true, _anchorVer: '3.3' },
      };
      sideStat.剧情.剧情显示 = 'v3.4 Part 1: 边缘行者联动 - 边缘幻梦 (上)';
      sideStat.剧情.当前伴星 = '边缘行者联动';

      const sidePack = await buildStoryOutlinePack(sideStat, { windowSize: 1 });
      assert.match(sidePack.promptText, /\[当前支线原文 · 边缘行者联动 · 边缘幻梦（第 1\/3 幕）\] v3\.4 P1/);
      assert.match(sidePack.promptText, /v3\.4 P2/);
      assert.match(sidePack.promptText, /v3\.4 P3/);
      assert.match(sidePack.promptText, /【主线冻结断点】主线当前停留在 v3\.3 后日谈/);
      assert.doesNotMatch(sidePack.promptText, /遗音扶剑/);

      // 2. 在线 v3.4 后日谈
      const epi34 = createV2State('3.4', 1, true);
      epi34.剧情.剧情显示 = 'v3.4 后日谈: 我们选择天空 (已完结)';
      const epiPack = await buildStoryOutlinePack(epi34, { windowSize: 1 });
      assert.match(epiPack.promptText, /\[当前主线章节原文（当前处于后日谈）\] v3\.4 P5/);
      assert.match(epiPack.promptText, /支线键名：边缘行者联动/);
      assert.match(epiPack.promptText, /v3\.5 P1/);

      // 3. manualKeys 手动自选覆盖模式（主线态下可指定任意主/支线条目）
      const manualPack = await buildStoryOutlinePack(createV2State('3.3', 0, false), {
        manualKeys: ['v3.4 P1', 'v3.4 P4'],
      });
      assert.equal(manualPack.isManual, true);
      assert.equal(manualPack.fedSummary, '自选 2 章');
      assert.deepEqual(manualPack.fedKeys, ['v3.4 P1', 'v3.4 P4']);
      assert.match(manualPack.promptText, /\[自选支线\] v3\.4 P1/);
      assert.match(manualPack.promptText, /\[自选章节\] v3\.4 P4/);

      // 4. v3.8 末版后日谈边界
      const epi38 = createV2State('3.8', 1, true);
      epi38.剧情.剧情显示 = 'v3.8 后日谈: 予以明日的花束 (已完结)';
      const pack38 = await buildStoryOutlinePack(epi38, { windowSize: 1 });
      assert.match(pack38.promptText, /\[当前主线章节原文（当前处于后日谈）\] v3\.8 P2/);
      assert.doesNotMatch(pack38.promptText, /【后续主线版本摘要/);
      assert.match(pack38.promptText, /支线键名：璇心如月寄尘情/);

      // 5. P1-2：离线无 WuWaShared 时 v3.4 后日谈与 v3.3 后日谈均不误喂支线或首幕
      delete globalThis.WuWaShared;
      const off34Pack = await buildStoryOutlinePack(epi34, { windowSize: 1 });
      assert.match(off34Pack.promptText, /\[当前主线章节原文（当前处于后日谈）\] v3\.4 P5/);
      assert.doesNotMatch(off34Pack.promptText, /\[当前主线章节原文[^\]]*\] v3\.4 P1/);

      const epi33 = createV2State('3.3', 6, true);
      epi33.剧情.剧情显示 = 'v3.3 后日谈: 在熔解的夜空下 (已完结)';
      const off33Pack = await buildStoryOutlinePack(epi33, { windowSize: 1 });
      assert.match(off33Pack.promptText, /\[当前主线章节原文（当前处于后日谈）\] v3\.3 P7/);
      assert.doesNotMatch(off33Pack.promptText, /\[当前主线章节原文[^\]]*\] v3\.3 P1/);
    } finally {
      restore();
    }
  });
});

test('P0-1 & P1-4：跳转版本 "v3.4"（无 Part）、"v3.4 P5" 简写与纯支线 "v1.4" 门禁对齐', () => {
  const restore = setupSharedMaps();
  try {
    const schema = buildWuwaMvuSchema(createMockZod());
    const main10 = createV2State('1.0', 1, false);
    const epi10 = createV2State('1.0', 2, true);
    const epi13 = createV2State('1.3', 2, true);
    const epi33 = createV2State('3.3', 6, true);
    const sideActive = createV2State('3.3', 6, false);
    sideActive._storyState.activeCompanion = {
      character: '边缘行者联动',
      sourceVer: '3.4',
      stepIdx: 0,
      returnMain: { majorVerIdx: sideActive._storyState.majorVerIdx, partIdx: 6, isPostScript: true, _anchorVer: '3.3' },
    };
    sideActive.剧情.当前伴星 = '边缘行者联动';

    // P0-1a: 主线态 "v3.4" 放行，不误判成边缘行者支线
    const mainJump34 = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/跳转版本","value":"v3.4"}]</JSONPatch></UpdateVariable>',
      main10
    );
    assert.equal(mainJump34.ops.length, 1);
    assert.equal(mainJump34.dropped.length, 0);
    assert.equal(mainJump34.ops[0].path, '/指令/跳转版本');
    assert.equal(mainJump34.ops[0].value, 'v3.4');

    // P0-1b: 后日谈态 "v3.4" 保持为 /指令/跳转版本 且经 calculateStoryLogic 落到 v3.4 Part 4
    const epiJump34 = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/跳转版本","value":"v3.4"}]</JSONPatch></UpdateVariable>',
      epi33
    );
    assert.equal(epiJump34.ops[0].path, '/指令/跳转版本');
    const verified34 = validateCommandOpsBeforeApply(epiJump34.ops, epi33);
    const calc34 = calculateStoryLogic(schema.parse(applyPatchOpsForTest(epi33, verified34)));
    assert.equal(calc34.剧情.当前伴星, null);
    assert.equal(calc34.剧情.是否为后日谈, false);
    assert.match(calc34.剧情.剧情显示, /^v3\.4 Part 4: 我们选择天空 \(上\)/);

    // P0-1c: 支线态 doesBatchLeaveSideQuest 判定 "v3.4" 为离开支线，且同批 修改后日谈模式为 放行
    assert.equal(doesBatchLeaveSideQuest([{ op: 'replace', path: '/指令/跳转版本', value: 'v3.4' }]), true);
    const leaveBatch = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/跳转版本","value":"v3.4"},{"op":"replace","path":"/指令/修改后日谈模式为","value":false}]</JSONPatch></UpdateVariable>',
      sideActive
    );
    assert.equal(leaveBatch.ops.length, 2);
    assert.equal(validateCommandOpsBeforeApply(leaveBatch.ops, sideActive).length, 2);

    // P0-1d: 纯支线版本 "v1.4" 仍按支线走门禁（主线拦截 / 未解锁拦截 / 已解锁转开启伴星）
    const v14InMain = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/跳转版本","value":"v1.4"}]</JSONPatch></UpdateVariable>',
      main10
    );
    assert.equal(v14InMain.ops.length, 0);
    assert.match(v14InMain.dropped[0], /主线剧情进行中无法开启支线「椿」/);

    const v14Locked = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/跳转版本","value":"v1.4"}]</JSONPatch></UpdateVariable>',
      epi10
    );
    assert.equal(v14Locked.ops.length, 0);
    assert.match(v14Locked.dropped[0], /需先完成 v1\.3 主线进入后日谈/);

    const v14Unlocked = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/跳转版本","value":"v1.4"}]</JSONPatch></UpdateVariable>',
      epi13
    );
    assert.equal(v14Unlocked.ops.length, 1);
    assert.equal(v14Unlocked.ops[0].path, '/指令/开启伴星');
    assert.deepEqual(v14Unlocked.ops[0].value, { character: '椿', stepIdx: 0 });

    // 离线无 WuWaShared 时 "v3.4" 仍放行主线，"v1.4" 仍按纯支线门禁处理
    delete globalThis.WuWaShared;
    assert.equal(
      extractAndInspectPatch('<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/跳转版本","value":"v3.4"}]</JSONPatch></UpdateVariable>', main10).ops.length,
      1
    );
    assert.equal(
      extractAndInspectPatch('<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/跳转版本","value":"v1.4"}]</JSONPatch></UpdateVariable>', main10).ops.length,
      0
    );
  } finally {
    restore();
  }

  // P1-4: "v3.4 P5" 归一化为 "v3.4 Part 5" 并精确落到 Part 5
  const restore2 = setupSharedMaps();
  try {
    const schema = buildWuwaMvuSchema(createMockZod());
    const epi33 = createV2State('3.3', 6, true);
    const p5Inspect = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/跳转版本","value":"v3.4 P5"}]</JSONPatch></UpdateVariable>',
      epi33
    );
    assert.equal(p5Inspect.ops.length, 1);
    assert.equal(p5Inspect.ops[0].value, 'v3.4 Part 5');
    const p5Verified = validateCommandOpsBeforeApply([{ op: 'replace', path: '/指令/跳转版本', value: 'v3.4 P5' }], epi33);
    assert.equal(p5Verified[0].value, 'v3.4 Part 5');
    const calcP5 = calculateStoryLogic(schema.parse(applyPatchOpsForTest(epi33, p5Verified)));
    assert.match(calcP5.剧情.剧情显示, /^v3\.4 Part 5: 我们选择天空 \(下\)/);
  } finally {
    restore2();
  }
});

test('P0-2 & P1-5 & P2-2 & P2-3：JSONPatch 四条绕过路径双重拦截、路径归一化、离线 stepIdx 与无效 remove', () => {
  const main10 = createV2State('1.0', 1, false);
  const epi10 = createV2State('1.0', 2, true);
  const epi33 = createV2State('3.3', 6, true);

  const restore = setupSharedMaps();
  try {
    const bypassCases = [
      { label: '整块替换 /指令', op: { op: 'replace', path: '/指令', value: { 开启伴星: { character: '璇心如月寄尘情', stepIdx: 0 } } }, state: main10 },
      { label: '整块替换 /剧情', op: { op: 'replace', path: '/剧情', value: { 已完成伴星: { 璇心如月寄尘情: true } } }, state: main10 },
      { label: '空串路径 ""', op: { op: 'replace', path: '', value: {} }, state: main10 },
      { label: '根路径 "/"', op: { op: 'replace', path: '/', value: {} }, state: main10 },
      { label: 'move 移入 /指令/*', op: { op: 'move', from: '/剧情/事件/tmp', path: '/指令/开启伴星' }, state: main10 },
      { label: 'move 移出 /指令/*', op: { op: 'move', from: '/指令/跳转版本/', path: '/剧情/事件/tmp' }, state: main10 },
      { label: '二级子路径 /指令/开启伴星/character', op: { op: 'replace', path: '/指令/开启伴星/character', value: '璇心如月寄尘情' }, state: epi10 },
      { label: '二级子路径 /指令/退出伴星/markCompleted', op: { op: 'replace', path: '/指令/退出伴星/markCompleted', value: true }, state: epi10 },
      { label: '点路径 stat_data.剧情.剧情权重', op: { op: 'replace', path: 'stat_data.剧情.剧情权重', value: 9999 }, state: main10 },
      { label: '带 stat_data 前缀指令子路径', op: { op: 'replace', path: '/stat_data/指令/开启伴星/stepIdx', value: 2 }, state: epi10 },
    ];

    for (const tc of bypassCases) {
      const res = extractAndInspectPatch(`<UpdateVariable><JSONPatch>${JSON.stringify([tc.op])}</JSONPatch></UpdateVariable>`, tc.state);
      assert.equal(res.ops.length, 0, `${tc.label} 必须在体检阶段拦截`);
      assert.ok(res.dropped.length >= 1, `${tc.label} 必须有拦截说明`);
      assert.throws(() => validateCommandOpsBeforeApply([tc.op], tc.state), Error, `${tc.label} 必须在落盘复核阶段抛错`);
    }

    // P1-5: 路径归一化与尾斜杠协同
    assert.equal(normalizePatchPath(''), '');
    assert.equal(normalizePatchPath('stat_data.剧情.剧情权重'), '/剧情/剧情权重');
    assert.equal(normalizePatchPath('/stat_data/指令/跳转版本/'), '/指令/跳转版本');
    assert.equal(isReadonlyPatchPath('stat_data.剧情.剧情权重'), true);
    assert.equal(isReadonlyPatchPath(''), true);
    assert.equal(doesBatchLeaveSideQuest([{ op: 'replace', path: '/指令/跳转版本/', value: 'v3.4 Part 4' }]), true);

    // P2-3: 不存在的可选支线指令键 op: "remove" 拦截；存在时放行
    const rmMissing = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"remove","path":"/指令/开启伴星"}]</JSONPatch></UpdateVariable>',
      epi33
    );
    assert.equal(rmMissing.ops.length, 0);
    assert.match(rmMissing.dropped[0], /当前为空，无需移除/);
    assert.throws(() => validateCommandOpsBeforeApply([{ op: 'remove', path: '/指令/开启伴星' }], epi33), /当前为空/);

    const withOpen = { ...epi33, 指令: { ...epi33.指令, 开启伴星: { character: '吟霖', stepIdx: 0 } } };
    const rmPresent = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"remove","path":"/指令/开启伴星"}]</JSONPatch></UpdateVariable>',
      withOpen
    );
    assert.equal(rmPresent.ops.length, 1);
  } finally {
    restore();
  }

  // P2-2: COMPANION_MAP 缺失 steps 时内置兜底匹配 3.4/2 保留 stepIdx: 1
  const strippedCompanions = [{ character: '边缘行者联动', sourceVer: '3.4', unlockAtVer: '3.3' }];
  const restoreStripped = setupSharedMaps(strippedCompanions);
  try {
    const jump34p2 = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/跳转版本","value":"v3.4 Part 2"}]</JSONPatch></UpdateVariable>',
      epi33
    );
    assert.equal(jump34p2.ops.length, 1);
    assert.deepEqual(jump34p2.ops[0].value, { character: '边缘行者联动', stepIdx: 1 });
  } finally {
    restoreStripped();
  }
});

test('P0-3：主线正文 AI 回复经 protectMvuVariablesOnUpdate / runLogicFlow 拦截清空未授权支线指令', async () => {
  const restore = setupSharedMaps();
  try {
    const baseMain = createV2State('1.0', 1, false);
    const oldVars = { stat_data: JSON.parse(JSON.stringify(baseMain)) };

    // 1. protectMvuVariablesOnUpdate 直接清空
    const varsForGuard = { stat_data: JSON.parse(JSON.stringify(baseMain)) };
    varsForGuard.stat_data.指令.开启伴星 = { character: '边缘行者联动', stepIdx: 0 };
    varsForGuard.stat_data.指令.退出伴星 = { markCompleted: true };
    varsForGuard.stat_data.指令.设置伴星完成 = { character: '吟霖', completed: true };
    protectMvuVariablesOnUpdate(varsForGuard, oldVars);
    assert.equal(varsForGuard.stat_data.指令.开启伴星, undefined);
    assert.equal(varsForGuard.stat_data.指令.退出伴星, undefined);
    assert.equal(varsForGuard.stat_data.指令.设置伴星完成, undefined);

    // 2. runLogicFlow 拦截清空，绝不切入支线或篡改已完成伴星
    const varsForFlow = { stat_data: JSON.parse(JSON.stringify(baseMain)) };
    varsForFlow.stat_data.指令.开启伴星 = { character: '边缘行者联动', stepIdx: 0 };
    varsForFlow.stat_data.指令.退出伴星 = { markCompleted: true };
    varsForFlow.stat_data.指令.设置伴星完成 = { character: '吟霖', completed: true };
    await runLogicFlow(varsForFlow, false, { isDisposed: () => false });

    assert.equal(varsForFlow.stat_data.指令.开启伴星, undefined);
    assert.equal(varsForFlow.stat_data.指令.退出伴星, undefined);
    assert.equal(varsForFlow.stat_data.指令.设置伴星完成, undefined);
    assert.equal(varsForFlow.stat_data.剧情.当前伴星, null);
    assert.equal(varsForFlow.stat_data.剧情.已完成伴星['吟霖'], undefined);
    assert.equal(varsForFlow.stat_data.剧情.是否为后日谈, false);
    assert.equal(varsForFlow.stat_data._storyState.majorVerIdx, baseMain._storyState.majorVerIdx);
    assert.equal(varsForFlow.stat_data._storyState.partIdx, 1);
  } finally {
    resetRuntimeFlowState();
    resetPlotRuntimeFlags();
    restore();
  }
});

test('P1-1 / P1-3 / 端到端闭环：指令清空无残留、字符串布尔与同批互斥', () => {
  const restore = setupSharedMaps();
  try {
    const schema = buildWuwaMvuSchema(createMockZod());
    const main10 = createV2State('1.0', 1, false);
    const epi10 = createV2State('1.0', 2, true);
    const epi33 = createV2State('3.3', 6, true);
    epi33.剧情.剧情权重 = 3308;

    // 1. 主线禁止与未解锁禁止
    const blocked1 = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/开启伴星","value":{"character":"吟霖","stepIdx":0}},{"op":"replace","path":"/指令/跳转版本","value":"v1.0 Part 4"}]</JSONPatch></UpdateVariable>',
      main10
    );
    assert.equal(blocked1.ops.length, 0);
    assert.equal(blocked1.dropped.length, 2);

    const blocked2 = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"add","path":"/指令/开启伴星","value":{"character":"边缘行者联动"}}]</JSONPatch></UpdateVariable>',
      epi10
    );
    assert.equal(blocked2.ops.length, 0);
    assert.match(blocked2.dropped[0], /需先完成 v3\.3 主线进入后日谈/);

    // 2. 端到端开启 -> 清空残留验证 -> 字符串布尔暂离("false") -> 再开启 -> 标完成 -> 取消完成("0")
    const enterRes = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/开启伴星","value":{"character":"边缘行者联动","stepIdx":0}}]</JSONPatch></UpdateVariable>',
      epi33
    );
    const verifiedEnter = validateCommandOpsBeforeApply(enterRes.ops, epi33);
    const calcEnter = calculateStoryLogic(schema.parse(applyPatchOpsForTest(epi33, verifiedEnter)));
    assert.equal(calcEnter.剧情.当前伴星, '边缘行者联动');
    assert.equal(calcEnter.剧情.剧情权重, 3308);
    assert.equal(calcEnter.指令.开启伴星, undefined, 'calculateStoryLogic 执行后必须彻底清空开启伴星');
    assert.equal(calcEnter.指令.退出伴星, undefined);
    assert.equal(calcEnter.指令.设置伴星完成, undefined);

    // P1-1: 字符串布尔 "false" 暂离不标记完成
    const tempLeave = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"add","path":"/指令/退出伴星","value":{"markCompleted":"false"}}]</JSONPatch></UpdateVariable>',
      calcEnter
    );
    assert.deepEqual(tempLeave.ops[0].value, { markCompleted: false });
    const calcTempLeave = calculateStoryLogic(schema.parse(applyPatchOpsForTest(calcEnter, tempLeave.ops)));
    assert.equal(calcTempLeave.剧情.当前伴星, null);
    assert.equal(calcTempLeave.剧情.已完成伴星['边缘行者联动'], undefined);
    assert.equal(calcTempLeave.指令.退出伴星, undefined);

    // P1-1: 字符串布尔 退出伴星: "false" 归 null 且不报错；是否为后日谈: "false" 阻断开启支线
    const exitFalse = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"add","path":"/指令/退出伴星","value":"false"}]</JSONPatch></UpdateVariable>',
      calcTempLeave
    );
    assert.equal(exitFalse.ops[0].value, null);

    const strFalsePsState = {
      剧情: { 剧情显示: 'v1.0 Part 2: 但觉今州胜旧州 (中)', 是否为后日谈: 'false', 当前伴星: null, 已完成伴星: {} },
    };
    const blockedStrPs = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"add","path":"/指令/开启伴星","value":{"character":"吟霖"}}]</JSONPatch></UpdateVariable>',
      strFalsePsState
    );
    assert.equal(blockedStrPs.ops.length, 0);
    assert.match(buildSystemInternalStateBlock(strFalsePsState), /"是否为后日谈": false/);

    // P1-1: 设置伴星完成 completed: true -> completed: "0" 取消完成
    const markOn = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"add","path":"/指令/设置伴星完成","value":{"character":"吟霖","completed":true}}]</JSONPatch></UpdateVariable>',
      calcTempLeave
    );
    const calcMarkOn = calculateStoryLogic(schema.parse(applyPatchOpsForTest(calcTempLeave, markOn.ops)));
    assert.equal(calcMarkOn.剧情.已完成伴星['吟霖'], true);
    assert.equal(calcMarkOn.指令.设置伴星完成, undefined);

    const markOff = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"add","path":"/指令/设置伴星完成","value":{"character":"吟霖","completed":"0"}}]</JSONPatch></UpdateVariable>',
      calcMarkOn
    );
    assert.deepEqual(markOff.ops[0].value, { character: '吟霖', completed: false });
    const calcMarkOff = calculateStoryLogic(schema.parse(applyPatchOpsForTest(calcMarkOn, markOff.ops)));
    assert.equal(calcMarkOff.剧情.已完成伴星['吟霖'], false);

    // P1-3: 同批互斥拦截 + 夹带无效 copy op 不误放行 + 合法组合放行
    const conflict1 = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"add","path":"/指令/退出伴星","value":{"markCompleted":true}},{"op":"replace","path":"/指令/修改后日谈模式为","value":false}]</JSONPatch></UpdateVariable>',
      calcEnter
    );
    assert.equal(conflict1.ops.length, 1);
    assert.equal(conflict1.ops[0].path, '/指令/退出伴星');
    assert.match(conflict1.dropped[0], /支线任务进行中无法切换后日谈模式|同批指令冲突/);
    assert.throws(
      () => validateCommandOpsBeforeApply(
        [{ op: 'add', path: '/指令/退出伴星', value: { markCompleted: true } }, { op: 'replace', path: '/指令/修改后日谈模式为', value: false }],
        calcEnter
      ),
      /支线任务进行中无法切换后日谈模式|同批指令冲突/
    );

    const conflictModeAdvance = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/修改后日谈模式为","value":false},{"op":"replace","path":"/指令/推进剧情","value":true}]</JSONPatch></UpdateVariable>',
      epi33
    );
    assert.equal(conflictModeAdvance.ops.length, 1);
    assert.match(conflictModeAdvance.dropped[0], /同批指令冲突/);
    assert.throws(
      () => validateCommandOpsBeforeApply(
        [{ op: 'replace', path: '/指令/修改后日谈模式为', value: false }, { op: 'replace', path: '/指令/推进剧情', value: true }],
        epi33
      ),
      /同批指令冲突/
    );

    const conflict2 = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"add","path":"/指令/退出伴星","value":{"markCompleted":true}},{"op":"replace","path":"/指令/跳转版本","value":"v3.4 Part 4"}]</JSONPatch></UpdateVariable>',
      calcEnter
    );
    assert.equal(conflict2.ops.length, 1);
    assert.match(conflict2.dropped[0], /同批指令冲突/);

    const conflict3 = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"add","path":"/指令/开启伴星","value":{"character":"吟霖"}},{"op":"add","path":"/指令/退出伴星","value":{"markCompleted":false}}]</JSONPatch></UpdateVariable>',
      epi33
    );
    assert.equal(conflict3.ops.length, 1);
    assert.match(conflict3.dropped[0], /无需退出支线|同批指令冲突/);

    // 原始数组夹带无效 op: "copy" 时 doesBatchLeaveSideQuest 不误放行 修改后日谈模式为
    const dirtyCopyBatch = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"copy","from":"/a","path":"/指令/跳转版本","value":"v3.4"},{"op":"replace","path":"/指令/修改后日谈模式为","value":false}]</JSONPatch></UpdateVariable>',
      calcEnter
    );
    assert.equal(dirtyCopyBatch.ops.length, 0);
    assert.equal(dirtyCopyBatch.dropped.length, 2);

    // 合法组合：主线 跳转版本 + 修改后日谈模式为；以及 跳转版本 + 独立指令 设置伴星完成
    const legalPair = extractAndInspectPatch(
      '<UpdateVariable><JSONPatch>[{"op":"replace","path":"/指令/跳转版本","value":"v3.4 Part 4"},{"op":"replace","path":"/指令/修改后日谈模式为","value":false},{"op":"add","path":"/指令/设置伴星完成","value":{"character":"吟霖","completed":true}}]</JSONPatch></UpdateVariable>',
      calcEnter
    );
    assert.equal(legalPair.ops.length, 3);
    assert.equal(legalPair.dropped.length, 0);
    assert.equal(validateCommandOpsBeforeApply(legalPair.ops, calcEnter).length, 3);
  } finally {
    restore();
  }
});

test('UI 边界：自选章节徽章、空操作栏隐藏、持久化错误盒与 formatPatchDiff 全边界形态', () => {
  const restore = setupSharedMaps();
  try {
    const catalog = [
      { key: 'v3.4 P4', version: '3.4', part: 4, title: '我们选择天空 (上)', isCompanion: false },
      { key: 'v3.4 P1', version: '3.4', part: 1, title: '边缘幻梦 (上)', isCompanion: true, companionCharacter: '边缘行者联动', companionDisplayName: '边缘行者联动 · 边缘幻梦' },
    ];
    const stat = createV2State('3.4', 1, true);
    stat.剧情.已完成伴星 = { 边缘行者联动: true };
    const html = buildChaptersSheetBodyHtml(catalog, ['v3.4 P1'], stat);
    assert.match(html, /主线章节/);
    assert.match(html, /支线任务/);
    assert.match(html, /fx-ora-ch-group/);
    assert.match(html, /已完成/);

    // 全部拦截且撤销栈为空 -> 不渲染空 .fx-ora-patch-acts
    const emptyActsHtml = buildPatchHtml({
      id: 'ora_blocked',
      patch: { found: true, doubleBlock: false, ops: [], dropped: ['主线剧情进行中无法开启支线'], applied: false },
    });
    assert.match(emptyActsHtml, /已拦截 1 项暂不可执行的操作：/);
    assert.doesNotMatch(emptyActsHtml, /fx-ora-patch-acts/);

    // 持久化错误盒渲染 + applied 后隐藏 + XSS 转义
    const errHtml = buildPatchHtml(
      {
        id: 'ora_err',
        patch: { found: true, doubleBlock: false, ops: [{ op: 'add', path: '/指令/开启伴星', value: { character: '吟霖', stepIdx: 0 } }], dropped: [], applied: false },
      },
      { patchError: '无法应用：<script>alert(1)</script>' }
    );
    assert.match(errHtml, /fx-ora-warn-box is-error/);
    assert.match(errHtml, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);

    const appliedHtml = buildPatchHtml(
      {
        id: 'ora_done',
        patch: { found: true, doubleBlock: false, ops: [{ op: 'add', path: '/指令/开启伴星', value: { character: '吟霖', stepIdx: 0 } }], dropped: [], applied: true },
      },
      { patchError: '旧错误不应再显示' }
    );
    assert.doesNotMatch(appliedHtml, /is-error/);

    // formatPatchDiff 边界形态（null / 字符串 / 空 character / stepIdx: null / 字符串布尔）
    const diffHtml = buildPatchHtml({
      id: 'ora_diffs',
      patch: {
        found: true,
        doubleBlock: false,
        ops: [
          { op: 'add', path: '/指令/开启伴星', value: null },
          { op: 'add', path: '/指令/开启伴星', value: '吟霖' },
          { op: 'add', path: '/指令/开启伴星', value: { character: '', stepIdx: null } },
          { op: 'add', path: '/指令/开启伴星', value: { character: '吟霖', stepIdx: 1 } },
          { op: 'add', path: '/指令/退出伴星', value: null },
          { op: 'add', path: '/指令/退出伴星', value: { markCompleted: 'false' } },
          { op: 'add', path: '/指令/设置伴星完成', value: null },
          { op: 'add', path: '/指令/设置伴星完成', value: { character: '', completed: 'false' } },
        ],
        dropped: [],
        applied: false,
      },
    });
    assert.match(diffHtml, /清空指令/);
    assert.match(diffHtml, /开启支线「吟霖」<\/span>/);
    assert.match(diffHtml, /开启支线「未指定」<\/span>/);
    assert.match(diffHtml, /开启支线「吟霖」（第 2 幕）/);
    assert.match(diffHtml, /暂离当前支线并返回主线/);
    assert.match(diffHtml, /取消支线「未指定」完成标记/);
  } finally {
    restore();
  }
});

test('P0-3-R2：applyOracleJsonPatch 真实宿主 parseMessage/replaceMvuData 触发 VARIABLE_UPDATE_ENDED 时放行且不影响主线 AI 拦截', async () => {
  const restore = setupSharedMaps();
  const keysToSave = [
    'Mvu',
    'getLastMessageId',
    'getChatMessages',
    'getVariables',
    'insertOrAssignVariables',
    'calculateStoryLogic',
    'eventEmit',
  ];
  const saved = new Map();
  for (const k of keysToSave) {
    saved.set(k, Object.hasOwn(globalThis, k) ? { existed: true, val: globalThis[k] } : { existed: false });
  }

  try {
    const schema = buildWuwaMvuSchema(createMockZod());
    const initialStat = createV2State('3.3', 6, true);
    initialStat.世界.NPC漂泊者 = { 是否存在: false, 性别: '女' };
    initialStat.玩家.身份与额外设定 = '原有身份设定';
    let storedMvu = { stat_data: JSON.parse(JSON.stringify(initialStat)) };
    const chatVars = {};
    const emittedEvents = [];

    const simulatePlotVariableUpdateEnded = async (vars, oldVars) => {
      if (isOracleMvuPatchActive()) return;
      protectMvuVariablesOnUpdate(vars, oldVars);
      await runLogicFlow(vars, false, { isDisposed: () => false });
    };

    globalThis.calculateStoryLogic = calculateStoryLogic;
    globalThis.getLastMessageId = () => 5;
    globalThis.getChatMessages = () => [{ swipe_id: 0 }];
    globalThis.getVariables = () => chatVars;
    globalThis.insertOrAssignVariables = (patch) => Object.assign(chatVars, patch);
    globalThis.eventEmit = (name) => emittedEvents.push(name);
    globalThis.Mvu = {
      events: { VARIABLE_UPDATE_ENDED: 'mvu:variable_update_ended' },
      getMvuData: () => JSON.parse(JSON.stringify(storedMvu)),
      parseMessage: async (block, curData) => {
        const m = String(block || '').match(/<JSONPatch>([\s\S]*?)<\/JSONPatch>/i);
        const ops = JSON.parse(m[1]);
        const oldVars = JSON.parse(JSON.stringify(curData));
        const patchedStat = schema.parse(applyPatchOpsForTest(curData.stat_data, ops));
        const nextVars = { ...curData, stat_data: patchedStat };
        // 模拟真实酒馆 MagVarUpdate 在 parseMessage 内部触发 VARIABLE_UPDATE_ENDED（含异步微任务）
        await Promise.resolve();
        await simulatePlotVariableUpdateEnded(nextVars, oldVars);
        return nextVars;
      },
      replaceMvuData: async (nextData) => {
        const oldVars = JSON.parse(JSON.stringify(storedMvu));
        storedMvu = JSON.parse(JSON.stringify(nextData));
        await simulatePlotVariableUpdateEnded(storedMvu, oldVars);
        return true;
      },
    };

    // 1. 神谕应用：开启伴星 + NPC漂泊者 + 身份与额外设定（作用域内不被 VARIABLE_UPDATE_ENDED 删除/回滚）
    const patch1 = [
      { op: 'add', path: '/指令/开启伴星', value: { character: '边缘行者联动', stepIdx: 0 } },
      { op: 'replace', path: '/世界/NPC漂泊者/是否存在', value: true },
      { op: 'replace', path: '/玩家/身份与额外设定', value: '漂泊者新设定' },
    ];
    const res1 = await applyOracleJsonPatch(patch1, '开启支线并更新设定', 'ora_r2_1');
    assert.equal(res1.applied, 3);
    assert.equal(res1.unchanged, false);
    assert.equal(storedMvu.stat_data.剧情.当前伴星, '边缘行者联动');
    assert.equal(storedMvu.stat_data.剧情.是否为后日谈, false);
    assert.equal(storedMvu.stat_data.指令.开启伴星, undefined);
    assert.equal(storedMvu.stat_data.世界.NPC漂泊者.是否存在, true);
    assert.equal(storedMvu.stat_data.玩家.身份与额外设定, '漂泊者新设定');
    assert.equal(isOracleMvuPatchActive(), false);
    assert.equal(Object.hasOwn(globalThis, ALLOWED_GLOBAL_KEYS.FX_ORACLE_PATCH_ACTIVE), false);
    assert.equal(getPendingAiAdvanceOffer(), null);

    // 2. 神谕应用：跳转版本 "v3.4 Part 5" 离开支线（不误触 scheduleAiJumpFlow）
    const res2 = await applyOracleJsonPatch(
      [{ op: 'replace', path: '/指令/跳转版本', value: 'v3.4 Part 5' }],
      '跳转主线 v3.4 P5',
      'ora_r2_2'
    );
    assert.equal(res2.applied, 1);
    assert.equal(storedMvu.stat_data.剧情.当前伴星, null);
    assert.match(storedMvu.stat_data.剧情.剧情显示, /^v3\.4 Part 5: 我们选择天空 \(下\)/);
    assert.equal(isOracleMvuPatchActive(), false);
    assert.ok(emittedEvents.includes('mvu:variable_update_ended'));

    // 3. 紧接着常规主线正文 AI 回复（无 beginOracleMvuPatch）触发 VARIABLE_UPDATE_ENDED 仍 100% 拦截清空
    const oldMainVars = JSON.parse(JSON.stringify(storedMvu));
    const aiReplyVars = JSON.parse(JSON.stringify(storedMvu));
    aiReplyVars.stat_data.指令.开启伴星 = { character: '吟霖', stepIdx: 0 };
    aiReplyVars.stat_data.指令.退出伴星 = { markCompleted: true };
    aiReplyVars.stat_data.指令.设置伴星完成 = { character: '吟霖', completed: true };
    await simulatePlotVariableUpdateEnded(aiReplyVars, oldMainVars);

    assert.equal(aiReplyVars.stat_data.指令.开启伴星, undefined);
    assert.equal(aiReplyVars.stat_data.指令.退出伴星, undefined);
    assert.equal(aiReplyVars.stat_data.指令.设置伴星完成, undefined);
    assert.equal(aiReplyVars.stat_data.剧情.当前伴星, null);
    assert.equal(aiReplyVars.stat_data.剧情.已完成伴星['吟霖'], undefined);
    assert.match(aiReplyVars.stat_data.剧情.剧情显示, /^v3\.4 Part 5: 我们选择天空 \(下\)/);

    // 4. 校验嵌套令牌计数清理行为
    const tokA = beginOracleMvuPatch();
    const tokB = beginOracleMvuPatch();
    assert.equal(isOracleMvuPatchActive(), true);
    endOracleMvuPatch(tokA);
    assert.equal(isOracleMvuPatchActive(), true);
    endOracleMvuPatch(tokB);
    assert.equal(isOracleMvuPatchActive(), false);
    assert.equal(Object.hasOwn(globalThis, ALLOWED_GLOBAL_KEYS.FX_ORACLE_PATCH_ACTIVE), false);

    await clearOracleUndoStack();
  } finally {
    resetRuntimeFlowState();
    resetPlotRuntimeFlags();
    delete globalThis[ALLOWED_GLOBAL_KEYS.FX_ORACLE_PATCH_ACTIVE];
    for (const [k, rec] of saved.entries()) {
      if (rec.existed) globalThis[k] = rec.val;
      else delete globalThis[k];
    }
    restore();
  }
});
