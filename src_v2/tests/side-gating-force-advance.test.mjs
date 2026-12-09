import test from 'node:test';
import assert from 'node:assert/strict';

import {
  BUILTIN_COMPANIONS,
  getCompanionStatusList,
  isSideQuestUnlocked,
} from '../shared/contracts/companion.js';
import { buildUnifiedSideQuestList } from '../packages/plot-logic/ui/branch-tree-model.js';
import { buildForceAdvanceInputPrompt, buildForceAdvanceTransPrompt } from '../packages/plot-logic/data/attitude-prompts.js';
import { normalizeJumpPayload, selectTempJumpEntries } from '../packages/worldbook-ctrl/core/wuwa-meta.js';
import { buildForceAdvancePrevSpec } from '../packages/plot-logic/core/jump-handoff.js';
import { manualAction } from '../packages/plot-logic/core/manual-actions.js';

function withMockGlobals(overrides, fn) {
  const saved = new Map();
  for (const [k, v] of Object.entries(overrides)) {
    saved.set(k, Object.hasOwn(globalThis, k) ? { existed: true, val: globalThis[k] } : { existed: false });
    globalThis[k] = v;
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [k, rec] of saved.entries()) {
        if (rec.existed) globalThis[k] = rec.val;
        else delete globalThis[k];
      }
    });
}

test('支线解锁规则：前置主线完结进入后日谈后才解锁（含 1.0 吟霖与 1.4 椿）', () => {
  // 1.0 主线进行中 -> 1.0 伴星未解锁
  assert.equal(isSideQuestUnlocked('1.0', '1.0', false), false);
  // 1.0 后日谈 -> 1.0 伴星解锁
  assert.equal(isSideQuestUnlocked('1.0', '1.0', true), true);
  // 1.1 主线进行中 -> 1.0 伴星已解锁，1.1 伴星未解锁
  assert.equal(isSideQuestUnlocked('1.0', '1.1', false), true);
  assert.equal(isSideQuestUnlocked('1.1', '1.1', false), false);

  // 1.3 主线进行中 -> 1.3 安可与 1.4 椿（unlockAtVer=1.3）均未解锁
  const listMain13 = getCompanionStatusList('1.3', BUILTIN_COMPANIONS, {}, { isPostScript: false });
  assert.equal(listMain13.find((c) => c.character === '折枝')?.unlocked, true);
  assert.equal(listMain13.find((c) => c.character === '安可')?.unlocked, false);
  assert.equal(listMain13.find((c) => c.character === '椿')?.unlocked, false);

  // 1.3 后日谈 -> 1.3 安可与 1.4 椿同步解锁
  const listPs13 = getCompanionStatusList('1.3', BUILTIN_COMPANIONS, {}, { isPostScript: true });
  assert.equal(listPs13.find((c) => c.character === '安可')?.unlocked, true);
  assert.equal(listPs13.find((c) => c.character === '椿')?.unlocked, true);
  assert.equal(listPs13.find((c) => c.character === '椿')?.isNewThisVersion, true);
  assert.equal(listPs13.find((c) => c.character === '珂莱塔')?.unlocked, false);

  // buildUnifiedSideQuestList 保持完全一致
  const uiMain10 = buildUnifiedSideQuestList({ currentMainVer: '1.0', isPostScript: false });
  assert.equal(uiMain10.find((c) => c.key === '吟霖')?.unlocked, false);
  assert.equal(uiMain10.find((c) => c.key === '吟霖')?.state, 'future');

  const uiPs10 = buildUnifiedSideQuestList({ currentMainVer: '1.0', isPostScript: true });
  assert.equal(uiPs10.find((c) => c.key === '吟霖')?.unlocked, true);
  assert.equal(uiPs10.find((c) => c.key === '吟霖')?.state, 'available');
});

test('manualAction 强校验：主线进行中禁止切换支线，且未解锁支线在后日谈也禁止开启', async () => {
  let storedMvu = null;
  const mockHost = {
    getLastMessageId: () => 4,
    injectPrompts: () => {},
    uninjectPrompts: () => {},
    SillyTavern: {
      getContext: () => ({
        characterId: 'wuwa',
        chatId: 'chat-1',
        chat: [{}, {}, {}, {}, {}],
      }),
    },
    toastr: { success: () => {}, warning: () => {}, error: () => {} },
    Mvu: {
      getMvuData: async () => storedMvu,
      replaceMvuData: async (next) => {
        storedMvu = next;
      },
    },
  };

  await withMockGlobals(
    {
      window: mockHost,
      parent: mockHost,
      toastr: mockHost.toastr,
      Mvu: mockHost.Mvu,
      getLastMessageId: mockHost.getLastMessageId,
      injectPrompts: mockHost.injectPrompts,
      uninjectPrompts: mockHost.uninjectPrompts,
    },
    async () => {
    // 场景 A：v1.3 主线进行中，即使 1.0 吟霖已解锁也不允许切换支线
    storedMvu = {
      stat_data: {
        _storyState: { majorVerIdx: 3, partIdx: 1, isPostScript: false, _anchorVer: '1.3', _schemaVer: 4 },
        剧情: { 已完成支线: {}, 主线进度: {} },
        角色: {},
        指令: {},
      },
    };
    const resInMain = await manualAction({ 开启支线: { character: '吟霖', stepIdx: 0 } });
    assert.equal(resInMain.ok, false);
    assert.match(resInMain.reason || '', /后日谈/);

    // 场景 B：v1.0 后日谈，尝试开启未解锁的 1.4 椿支线 -> 被拦截
    storedMvu = {
      stat_data: {
        _storyState: { majorVerIdx: 0, partIdx: 2, isPostScript: true, _anchorVer: '1.0', _schemaVer: 4 },
        剧情: { 已完成支线: {}, 主线进度: {} },
        角色: {},
        指令: {},
      },
    };
    const resLocked = await manualAction({ 开启支线: { character: '椿', stepIdx: 0 } });
    assert.equal(resLocked.ok, false);
    assert.match(resLocked.reason || '', /v1\.3/);

    // 场景 C：v1.3 后日谈，开启已解锁的 1.4 椿支线 -> 成功
    storedMvu = {
      stat_data: {
        _storyState: { majorVerIdx: 3, partIdx: 2, isPostScript: true, _anchorVer: '1.3', _schemaVer: 4 },
        剧情: { 已完成支线: {}, 主线进度: {} },
        角色: {},
        指令: {},
      },
    };
    const resOk = await manualAction({ 开启支线: { character: '椿', stepIdx: 0 } });
    assert.equal(resOk.ok, true);
    assert.equal(resOk.statData?.剧情?.当前支线, '椿');

    // 场景 D：强制推进写入强制推进系统过渡提示词
    storedMvu = {
      stat_data: {
        _storyState: { majorVerIdx: 0, partIdx: 0, isPostScript: false, _anchorVer: '1.0', _schemaVer: 4 },
        剧情: { 已完成支线: {}, 主线进度: {} },
        角色: {},
        指令: {},
      },
    };
    const resForce = await manualAction({ 推进剧情: true, forceAdvance: true });
    assert.equal(resForce.ok, true);
    assert.match(resForce.statData?._trans_prompt || '', /强制推进/);
  });
});

test('强制推进精确蓝灯匹配（支持主线幕次与 1.4/2.1/2.3 支线幕次）与提示词生成', () => {
  const payload = normalizeJumpPayload({
    exactStories: [
      { version: '1.0', partNum: 1, weightPartNum: 1, kind: 'main', displayText: 'v1.0 Part 1：但觉今州胜旧州（上）' },
      { version: '1.4', partNum: 1, weightPartNum: 1, kind: 'side', displayText: 'v1.4 Part 1：椿伴星' },
    ],
  });
  assert.equal(payload.exactStories.length, 2);

  const allStories = [
    { uid: 101, enabled: true, name: '✍️v1.0 P1：但觉今州胜旧州（上）', simpTrad: 'none' },
    { uid: 102, enabled: true, name: '✍️v1.0 P2：但觉今州胜旧州（中）', simpTrad: 'none' },
    { uid: 201, enabled: true, name: '✍️v1.4 P1：[伴星] 椿伴星-小径分叉的星海（上）', simpTrad: 'none' },
  ];
  const { matchedItems } = selectTempJumpEntries({
    allSummaries: [],
    allStories,
    targetVersions: [],
    targetParts: [],
    exactStories: payload.exactStories,
    mode: 'simp',
    manualBlueUids: [],
    matchSimpTradMode: () => true,
  });
  assert.deepEqual(
    matchedItems.map((i) => i.uid).sort((a, b) => a - b),
    [101, 201]
  );

  const prevSpec = buildForceAdvancePrevSpec({
    isPostScript: false,
    activeCompanion: null,
    activeMainRow: { version: '1.0', p: 1, weightPartNum: 1 },
    displayStr: 'v1.0 Part 1：但觉今州胜旧州（上）',
  });
  assert.equal(prevSpec?.version, '1.0');
  assert.equal(prevSpec?.partNum, 1);
  assert.equal(prevSpec?.kind, 'main');

  const inputPrompt = buildForceAdvanceInputPrompt({ fromTitle: '但觉今州胜旧州（上）', toTitle: '但觉今州胜旧州（中）' });
  assert.match(inputPrompt, /但觉今州胜旧州（上）/);
  assert.match(inputPrompt, /但觉今州胜旧州（中）/);
  assert.match(buildForceAdvanceTransPrompt('A', 'B'), /强制推进/);
});
