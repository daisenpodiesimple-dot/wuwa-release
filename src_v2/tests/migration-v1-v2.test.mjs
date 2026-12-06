import test from 'node:test';
import assert from 'node:assert/strict';

import { hasSubstantiveV2Domains } from '../shared/migration/v2-domain-guard.js';
import {
  isV1StatData,
  migrateV1ToV2,
  needsFullV1Migration,
  needsV1MigrationOrCleanup,
} from '../shared/migration/v1-to-v2.js';
import { calculateStoryLogic } from '../packages/plot-logic/core/story-calculator.js';
import { runV1AutoMigration } from '../packages/plot-logic/core/v1-migration-flow.js';
import { ALLOWED_GLOBAL_KEYS } from '../shared/contracts/registry.js';
import {
  getAllWorldbookNamesStrict,
  getCurrentCharIdentity,
  getSharedSyncLock,
  isSameCharIdentity,
} from '../packages/sync-hub/core/host-bridge.js';
import { checkAndSyncWorldbook } from '../packages/sync-hub/core/worldbook-sync.js';
import { bootSyncHub } from '../packages/sync-hub/index.js';

function createPureV1Save() {
  return {
    _storyState: { majorVerIdx: 0, partIdx: 0, isPostScript: false },
    当前时间: '第1年 3月4日 周一 09:00',
    所在地点: '今州城',
    剧情显示: 'v1.0 Part 1: 初醒今州',
    剧情权重: 1101,
    主角信息: {
      是否是漂泊者: true,
      性别: '男',
      身份与额外设定: '苏醒的共鸣者',
      当前穿着: '黑色长风衣',
      物品栏: { 贝币袋: { 数量: 1, 描述: '沉甸甸的袋子', 类型: '杂物' } },
      性爱状态: { 是否正在性爱: false, 高潮进度: 0, 高潮计数: 0 },
    },
    NPC漂泊者: { 是否存在: false, 性别: '女' },
    女性角色: {
      秧秧: {
        是否在场: true,
        好感度: 65,
        声痕位置: '额头',
        基础信息: { 外貌: '黑发飘逸', 是否为处女: false },
        当前穿着: { 上装: '夜归制式外衣', 下装: '短裙', 饰品: '发饰', 其它: '' },
        额外信息: { 内心想法: '很高兴再次见到你' },
        私密资料: {
          性爱经验: '有过一次',
          持久痕迹: '无',
          性爱日志: [{ 时间: '第1年 3月1日', 内容: '共鸣共振', 结果: '加深羁绊' }],
        },
        性爱状态: { 是否正在性爱: false, 高潮进度: 0, 高潮计数: 1 },
      },
    },
    已完成的上一个事件: '苏醒于今州郊外',
    当前演绎事件: '前往今州城',
    剧情触发器: [{ 事件类别: '明线', 事件简述: '会见今汐', 事件计时: '1天内', 状态: '待触发' }],
    伏笔: [{ 伏笔内容: '古旧信标', 指向的预期结果: '黑海岸线索' }],
  };
}

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

function withGlobalBackup(keys, fn) {
  const saved = new Map();
  for (const k of keys) {
    saved.set(k, Object.prototype.hasOwnProperty.call(globalThis, k) ? globalThis[k] : undefined);
  }
  const restore = () => {
    for (const [k, v] of saved.entries()) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  };
  try {
    const out = fn();
    if (out && typeof out.then === 'function') return out.finally(restore);
    restore();
    return out;
  } catch (err) {
    restore();
    throw err;
  }
}

test('calculateStoryLogic 对纯 V1 与未迁移 V1(_schemaVer=2) 数据保持只读原样返回', () => {
  const pureV1 = createPureV1Save();
  const snap = structuredClone(pureV1);
  const res1 = calculateStoryLogic(pureV1);
  assert.equal(res1, pureV1);
  assert.deepEqual(res1, snap);
  assert.equal(res1._storyState._schemaVer, undefined);
  assert.equal(res1.角色, undefined);

  const poisoned = {
    ...createPureV1Save(),
    _storyState: { majorVerIdx: 0, partIdx: 0, isPostScript: false, _schemaVer: 2 },
    世界: {},
    玩家: {},
    角色: {},
    剧情: { 剧情显示: 'v1.0 Part 1: 未知过渡章节', 主线进度: {}, 事件: {}, 分歧: {}, 约定: {} },
  };
  const poisonedSnap = structuredClone(poisoned);
  const res2 = calculateStoryLogic(poisoned);
  assert.equal(res2, poisoned);
  assert.deepEqual(res2, poisonedSnap);
});

test('hasSubstantiveV2Domains 不被空角色域 + 非空女性角色 + 派生剧情显示误导', () => {
  const poisoned = {
    ...createPureV1Save(),
    _storyState: { majorVerIdx: 0, partIdx: 0, isPostScript: false, _schemaVer: 2 },
    世界: { 当前时间: '新历624年 1月1日 周一 00:00', 所在地点: '未知地点', NPC漂泊者: { 是否存在: null, 性别: '女' } },
    玩家: { 是否是漂泊者: null, 身份与额外设定: '', 当前穿着: '', 物品栏: {}, 共鸣能力: {} },
    角色: {},
    剧情: { 剧情显示: 'v1.0 Part 1: 炽霞与秧秧', 主线进度: {}, 事件: {}, 分歧: {}, 约定: {}, 剧情触发器: [], 伏笔: [] },
  };
  assert.equal(hasSubstantiveV2Domains(poisoned), false);

  const realEmptyRoleV2 = {
    _storyState: { majorVerIdx: 0, partIdx: 0, isPostScript: false, _schemaVer: 2 },
    角色: {},
    剧情: { 剧情显示: 'v1.0 Part 1: 炽霞与秧秧', 主线进度: {} },
  };
  assert.equal(hasSubstantiveV2Domains(realEmptyRoleV2), true);

  const hybridV2 = {
    角色: { 秧秧: { 是否在场: true } },
    女性角色: { 秧秧: { 是否在场: true } },
  };
  assert.equal(hasSubstantiveV2Domains(hybridV2), true);
});

test('migrateV1ToV2 在被误打 _schemaVer:2 时仍执行完整 V1→V2 迁移且不误删旧键', () => {
  const poisoned = {
    ...createPureV1Save(),
    _storyState: { majorVerIdx: 0, partIdx: 0, isPostScript: false, _schemaVer: 2 },
    世界: {},
    玩家: {},
    角色: {},
    剧情: { 剧情显示: 'v1.0 Part 1: 初醒今州', 主线进度: {} },
  };

  assert.equal(isV1StatData(poisoned), false);
  assert.equal(needsFullV1Migration(poisoned), true);
  assert.equal(needsV1MigrationOrCleanup(poisoned), true);

  const migrated = migrateV1ToV2(poisoned);
  assert.equal(migrated._storyState._schemaVer, 2);
  assert.equal(migrated.女性角色, undefined);
  assert.equal(migrated.主角信息, undefined);
  assert.ok(migrated.角色.秧秧);
  assert.equal(migrated.角色.秧秧.对主角关系.好感度, 65);
  assert.equal(migrated.角色.秧秧.私密资料.已经历初夜, true);
  assert.equal(migrated.角色.秧秧.外貌与声痕, '黑发飘逸；声痕位置：额头');
  assert.equal(migrated.世界.当前时间, '新历624年 3月4日 周一 09:00');
  assert.equal(migrated.世界.所在地点, '今州城');

  const noSubstantiveV2OnlyLegacy = {
    _storyState: { _schemaVer: 2 },
    _已知角色名单: ['秧秧'],
  };
  const untouched = migrateV1ToV2(noSubstantiveV2OnlyLegacy);
  assert.deepEqual(untouched._已知角色名单, ['秧秧']);

  const hybrid = {
    _storyState: { majorVerIdx: 0, partIdx: 0, isPostScript: false, _schemaVer: 2 },
    世界: { 当前时间: '新历624年 3月4日 周一 09:00', 所在地点: '今州城' },
    玩家: { 是否是漂泊者: true },
    角色: { 秧秧: { 是否在场: true } },
    女性角色: { 秧秧: { 好感度: 65 } },
    _已知角色名单: ['秧秧'],
  };
  const cleanedHybrid = migrateV1ToV2(hybrid);
  assert.equal(cleanedHybrid.女性角色, undefined);
  assert.equal(cleanedHybrid._已知角色名单, undefined);
  assert.ok(cleanedHybrid.角色.秧秧);
});

test('runV1AutoMigration 使用 needsFullV1Migration 准确识别并提示已误打 _schemaVer:2 的旧档', async () => {
  const keys = ['Mvu', 'toastr', 'injectPrompts', 'uninjectPrompts', 'getLastMessageId'];
  await withGlobalBackup(keys, async () => {
    let storedStat = {
      ...createPureV1Save(),
      _storyState: { majorVerIdx: 0, partIdx: 0, isPostScript: false, _schemaVer: 2 },
      世界: {},
      玩家: {},
      角色: {},
      剧情: { 剧情显示: 'v1.0 Part 1: 初醒今州', 主线进度: {} },
    };
    const toasts = [];
    globalThis.getLastMessageId = () => 1;
    globalThis.injectPrompts = () => {};
    globalThis.uninjectPrompts = () => {};
    globalThis.toastr = {
      success: (m) => toasts.push({ type: 'success', m }),
      error: (m) => toasts.push({ type: 'error', m }),
      warning: (m) => toasts.push({ type: 'warning', m }),
    };
    globalThis.Mvu = {
      getMvuData: async () => ({ stat_data: structuredClone(storedStat) }),
      replaceMvuData: async (next) => {
        storedStat = next.stat_data;
      },
    };

    const res = await runV1AutoMigration({ onUiUpdate: () => {}, isDisposed: () => false }, { trigger: 'test' });
    assert.equal(res.migrated, true);
    assert.ok(storedStat.角色.秧秧);
    assert.equal(storedStat.女性角色, undefined);
    assert.ok(toasts.some((t) => t.type === 'success' && t.m.includes('旧版存档')));
  });
});

test('host-bridge 身份识别、严格相等判定与严格世界书列表读取', () => {
  const keys = ['SillyTavern', 'getCurrentCharacterId', 'getCurrentCharacterName', 'getWorldbookNames'];
  withGlobalBackup(keys, () => {
    globalThis.getCurrentCharacterId = () => undefined;
    globalThis.getCurrentCharacterName = () => '群聊名';
    globalThis.SillyTavern = { getContext: () => ({ groupId: 'grp-42', name2: '群聊名' }) };
    assert.deepEqual(getCurrentCharIdentity(), { charId: '', charName: '群聊名', groupId: 'grp-42' });

    assert.equal(isSameCharIdentity({ charId: '1', charName: 'A' }, { charId: '1', charName: 'B' }), true);
    assert.equal(isSameCharIdentity({ charId: '1' }, { charId: '2' }), false);
    assert.equal(isSameCharIdentity({ charId: '1', charName: 'A' }, { charId: '', charName: 'A' }), false);
    assert.equal(isSameCharIdentity({ charId: '1', groupId: 'g1' }, { charId: '1', groupId: 'g2' }), false);
    assert.equal(isSameCharIdentity({ charId: '', charName: 'A', groupId: 'g1' }, { charId: '', charName: 'A', groupId: 'g1' }), true);
    assert.equal(isSameCharIdentity({ charId: '', charName: 'A', groupId: 'g1' }, { charId: '', charName: 'A', groupId: 'g2' }), false);
    assert.equal(isSameCharIdentity({ charId: '', charName: '', groupId: '' }, { charId: '', charName: '', groupId: '' }), false);

    globalThis.getWorldbookNames = () => null;
    assert.equal(getAllWorldbookNamesStrict().ok, false);
    globalThis.getWorldbookNames = () => {
      throw new Error('transient');
    };
    assert.equal(getAllWorldbookNamesStrict().ok, false);
    globalThis.getWorldbookNames = () => [];
    assert.deepEqual(getAllWorldbookNamesStrict(), { ok: true, names: [] });
  });
});

test('worldbook-sync 瞬态读取异常严禁自动覆写且多点复核防切卡串台', async () => {
  const keys = [
    'getCurrentCharacterId',
    'getCurrentCharacterName',
    'getCharWorldbookNames',
    'getWorldbookNames',
    'getWorldbook',
    'createOrReplaceWorldbook',
    'rebindCharWorldbooks',
    'callGenericPopup',
    'fetch',
    'toastr',
    'localStorage',
    ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME,
  ];
  await withGlobalBackup(keys, async () => {
    const ls = createMemoryStorage();
    globalThis.localStorage = ls;
    globalThis.toastr = { info() {}, success() {}, warning() {}, error() {} };
    let replaceCalls = 0;
    let rebindCalls = 0;
    let fetchCalls = 0;
    globalThis.createOrReplaceWorldbook = async () => {
      replaceCalls++;
    };
    globalThis.rebindCharWorldbooks = async () => {
      rebindCalls++;
    };
    globalThis.fetch = async () => {
      fetchCalls++;
      return { ok: true, text: async () => JSON.stringify([{ name: 'e1' }]) };
    };
    globalThis.getCurrentCharacterId = () => 'char-1';
    globalThis.getCurrentCharacterName = () => '鸣潮';

    const wbMeta = { bookName: 'WuWa World Info MVU', build: 2026120601, versionLabel: 'v2', url: 'https://x.test/wb.json', entryCount: 1 };

    // 1. 世界书列表读取返回 null / 抛错 → read-error，禁止 auto-install
    globalThis.getCharWorldbookNames = () => ({ primary: null, additional: [] });
    globalThis.getWorldbookNames = () => null;
    assert.deepEqual(await checkAndSyncWorldbook(wbMeta), { status: 'read-error', popupShown: false });

    globalThis.getWorldbookNames = () => {
      throw new Error('boom');
    };
    assert.deepEqual(await checkAndSyncWorldbook(wbMeta), { status: 'read-error', popupShown: false });

    // 2. 条目读取返回 null / 抛错 → read-error，禁止 auto-install
    globalThis.getWorldbookNames = () => ['WuWa World Info MVU'];
    globalThis.getWorldbook = async () => null;
    assert.deepEqual(await checkAndSyncWorldbook(wbMeta), { status: 'read-error', popupShown: false });
    globalThis.getWorldbook = async () => {
      throw new Error('read entries failed');
    };
    assert.deepEqual(await checkAndSyncWorldbook(wbMeta), { status: 'read-error', popupShown: false });
    assert.equal(replaceCalls, 0);
    assert.equal(fetchCalls, 0);

    // 3. 切卡拦截：弹窗确认期间切换角色卡 → aborted-char-switch
    let currentChar = 'char-1';
    globalThis.getCurrentCharacterId = () => currentChar;
    globalThis.getCharWorldbookNames = () => ({ primary: 'WuWa World Info MVU', additional: [] });
    globalThis.getWorldbook = async () => [{ name: 'old', content: '{}' }];
    globalThis.callGenericPopup = async () => {
      currentChar = 'char-2';
      return true;
    };
    const popupAbort = await checkAndSyncWorldbook(wbMeta, { manual: true });
    assert.equal(popupAbort.status, 'aborted-char-switch');
    assert.equal(replaceCalls, 0);

    // 4. 切卡拦截：下载期间与写入后重绑前切卡
    currentChar = 'char-1';
    globalThis.callGenericPopup = async () => true;
    globalThis.fetch = async () => {
      currentChar = 'char-2';
      return { ok: true, text: async () => JSON.stringify([{ name: 'e1' }]) };
    };
    const dlAbort = await checkAndSyncWorldbook(wbMeta, { manual: true });
    assert.equal(dlAbort.status, 'aborted-char-switch');
    assert.equal(replaceCalls, 0);

    currentChar = 'char-1';
    globalThis.getCharWorldbookNames = () => ({ primary: null, additional: [] });
    globalThis.getWorldbook = async () => [];
    globalThis.fetch = async () => ({ ok: true, text: async () => JSON.stringify([{ name: 'e1' }]) });
    globalThis.createOrReplaceWorldbook = async () => {
      replaceCalls++;
      currentChar = 'char-2';
    };
    const rebindAbort = await checkAndSyncWorldbook(wbMeta);
    assert.equal(rebindAbort.status, 'aborted-char-switch');
    assert.equal(replaceCalls, 1);
    assert.equal(rebindCalls, 0);

    // 5. 切卡拦截：自动重绑已有未绑定世界书（Branch 2 非空）前切换角色卡
    currentChar = 'char-1';
    globalThis.getCharWorldbookNames = () => ({ primary: null, additional: [] });
    globalThis.getWorldbook = async () => {
      currentChar = 'char-2';
      return [{ name: 'existing' }];
    };
    const autoRebindAbort = await checkAndSyncWorldbook(wbMeta);
    assert.equal(autoRebindAbort.status, 'aborted-char-switch');
    assert.equal(rebindCalls, 0);
  });
});

test('sync-hub 过期 handoffState (>30s) 被清理且未自更新时释放 handoffState', async () => {
  const keys = [
    'localStorage',
    'fetch',
    'toastr',
    'getCurrentCharacterId',
    'getCurrentCharacterName',
    'getCharWorldbookNames',
    'getWorldbookNames',
    'getWorldbook',
    ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME,
    ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB,
    ALLOWED_GLOBAL_KEYS.WUWA_HOT_UPDATE_CHECKERS,
  ];
  await withGlobalBackup(keys, async () => {
    const ls = createMemoryStorage();
    ls.setItem('wuwa_v2_auto_update_disabled', '1');
    globalThis.localStorage = ls;
    globalThis.toastr = { info() {}, success() {}, warning() {}, error() {} };
    globalThis.getCurrentCharacterId = () => 'char-1';
    globalThis.getCurrentCharacterName = () => '鸣潮';
    globalThis.getCharWorldbookNames = () => ({ primary: 'WuWa World Info MVU', additional: [] });
    globalThis.getWorldbookNames = () => ['WuWa World Info MVU'];
    globalThis.getWorldbook = async () =>
      Array.from({ length: 100 }, (_, idx) =>
        idx === 0 ? { name: '🔧[系统]世界书版本印章', extra: { wuwa_wb_meta: { build: 2026120601, versionLabel: 'v2' } } } : { name: `e${idx}` }
      );
    let fetchCount = 0;
    globalThis.fetch = async () => {
      fetchCount++;
      return { ok: true, text: async () => '{}' };
    };

    const staleAt = Date.now() - 35000;
    const lock = getSharedSyncLock();
    lock.syncing = true;
    lock.syncingAt = staleAt;
    lock.handoffState = { manual: true, updatedNames: ['终端'], at: staleAt };

    await bootSyncHub();
    assert.equal(fetchCount, 0);
    assert.equal(getSharedSyncLock().handoffState, null);
    assert.equal(getSharedSyncLock().syncing, false);

    await globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME]?.['sync-hub']?.teardown?.();
  });
});

test('sync-hub 自热更交接在关闭自动更新时保留锁并由新实例立即续跑 manual 检查', async () => {
  const keys = [
    'localStorage',
    'fetch',
    'toastr',
    'callGenericPopup',
    'getCurrentCharacterId',
    'getCurrentCharacterName',
    'getCharWorldbookNames',
    'getWorldbookNames',
    'getWorldbook',
    ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME,
    ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB,
    ALLOWED_GLOBAL_KEYS.WUWA_HOT_UPDATE_CHECKERS,
  ];
  await withGlobalBackup(keys, async () => {
    const ls = createMemoryStorage();
    ls.setItem('wuwa_v2_auto_update_disabled', '1');
    globalThis.localStorage = ls;
    globalThis.toastr = { info() {}, success() {}, warning() {}, error() {} };
    globalThis.getCurrentCharacterId = () => 'char-1';
    globalThis.getCurrentCharacterName = () => '鸣潮';
    globalThis.getCharWorldbookNames = () => ({ primary: 'WuWa World Info MVU', additional: [] });
    globalThis.getWorldbookNames = () => ['WuWa World Info MVU'];
    globalThis.getWorldbook = async () =>
      Array.from({ length: 100 }, (_, idx) =>
        idx === 0 ? { name: '🔧[系统]世界书版本印章', extra: { wuwa_wb_meta: { build: 2026120601, versionLabel: 'v2' } } } : { name: `e${idx}` }
      );

    let popupCount = 0;
    globalThis.callGenericPopup = async () => {
      popupCount++;
      return true;
    };

    const fetchedUrls = [];
    globalThis.fetch = async (url) => {
      fetchedUrls.push(String(url));
      if (String(url).includes('scripts/manifest.json')) {
        return { ok: true, text: async () => JSON.stringify({ schema: 2, scripts: {} }) };
      }
      if (String(url).includes('release-manifest.json')) {
        return {
          ok: true,
          text: async () =>
            JSON.stringify({
              schema: 'wuwa-release-sync/v2',
              worldbook: { bookName: 'WuWa World Info MVU', build: 2026120601, versionLabel: 'v2', url: 'https://x.test/wb.json' },
            }),
        };
      }
      return { ok: true, text: async () => '{}' };
    };

    let observedHandoffDuringReload = null;
    globalThis[ALLOWED_GLOBAL_KEYS.WUWA_HOT_UPDATE_CHECKERS] = {
      other_script: async () => ({ updated: true, displayName: '终端' }),
      sync_hub: async () => {
        observedHandoffDuringReload = structuredClone(getSharedSyncLock().handoffState);
        return { updated: true, displayName: '云端同步' };
      },
    };

    await bootSyncHub();
    const firstHub = globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB];
    const firstRes = await firstHub.runSyncCheck({ manual: true });
    assert.equal(firstRes, null);
    assert.equal(popupCount, 1);
    assert.equal(observedHandoffDuringReload?.manual, true);
    assert.deepEqual(observedHandoffDuringReload?.updatedNames, ['终端']);

    // 旧实例交接退出时不得释放 sharedLock.syncing
    const lockBeforeTakeover = getSharedSyncLock();
    assert.equal(lockBeforeTakeover.syncing, true);
    assert.ok(lockBeforeTakeover.handoffState);

    // 模拟新实例加载：无进一步自更新，在关闭自动更新前提下跳过确认弹窗直接续跑
    globalThis[ALLOWED_GLOBAL_KEYS.WUWA_HOT_UPDATE_CHECKERS].sync_hub = async () => ({ updated: false });
    fetchedUrls.length = 0;
    await bootSyncHub();

    assert.equal(popupCount, 2); // 仅第2次弹窗为更新日志通知，绝无二次「关闭自动更新」确认窗
    assert.ok(fetchedUrls.some((u) => u.includes('release-manifest.json')));
    assert.equal(getSharedSyncLock().syncing, false);
    assert.equal(getSharedSyncLock().handoffState, null);

    await globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME]?.['sync-hub']?.teardown?.();
  });
});
