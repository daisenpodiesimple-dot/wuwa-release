import test from 'node:test';
import assert from 'node:assert/strict';

import { hasSubstantiveV2Domains } from '../shared/migration/v2-domain-guard.js';
import { migrateV1ToV2, needsFullV1Migration } from '../shared/migration/v1-to-v2.js';
import { buildWuwaMvuSchema } from '../packages/var-schema/core/schema-builder.js';
import { ALLOWED_GLOBAL_KEYS } from '../shared/contracts/registry.js';
import { getSharedSyncLock } from '../packages/sync-hub/core/host-bridge.js';
import { syncManagedScriptTrees } from '../packages/sync-hub/core/script-tree-sync.js';
import { bootSyncHub } from '../packages/sync-hub/index.js';
import { grantBountyBonusItems } from '../packages/terminal/core/economy-wallet.js';
import { mergeAdjacentFeixunFloors } from '../packages/terminal/core/physical-floor-merge.js';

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

function createMemoryStorage() {
  const map = new Map();
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
}

test('女性角色为空的污染 V1 旧档(_schemaVer=2)仍触发完整迁移而非删空旧键', () => {
  const soloV1Stamped = {
    _storyState: { majorVerIdx: 0, partIdx: 0, isPostScript: false, _schemaVer: 2 },
    当前时间: '第2年 5月1日 周二 10:00',
    所在地点: '黑海岸',
    主角信息: {
      是否是漂泊者: true,
      性别: '男',
      身份与额外设定: '失忆共鸣者',
      当前穿着: '黑色大衣',
    },
    女性角色: {},
    已完成的上一个事件: '抵达黑海岸',
    角色: {},
    世界: { 当前时间: '新历624年 1月1日 周一 00:00', 所在地点: '未知地点', NPC漂泊者: {} },
    玩家: { 物品栏: {}, 共鸣能力: {} },
    剧情: { 剧情显示: 'v1.0 Part 1: 黑海岸篇', 主线进度: {}, 事件: {}, 分歧: {}, 约定: {}, 剧情触发器: [], 伏笔: [] },
  };

  assert.equal(hasSubstantiveV2Domains(soloV1Stamped), false);
  assert.equal(needsFullV1Migration(soloV1Stamped), true);

  const migrated = migrateV1ToV2(soloV1Stamped);
  assert.equal(migrated.世界.当前时间, '新历625年 5月1日 周二 10:00');
  assert.equal(migrated.世界.所在地点, '黑海岸');
  assert.equal(migrated.玩家.身份与额外设定, '失忆共鸣者');
  assert.equal(migrated.剧情.主线进度.已完成事件, '抵达黑海岸');
  assert.equal('主角信息' in migrated, false);

  // 验证 var-schema 根 preprocess 同样识别该污染旧档并执行迁移
  let rootPreprocessFn = null;
  const makeNode = () => ({
    describe: () => makeNode(),
    prefault: () => makeNode(),
    optional: () => makeNode(),
    nullable: () => makeNode(),
    readonly: () => makeNode(),
    min: () => makeNode(),
    max: () => makeNode(),
  });
  const fakeZ = {
    preprocess: (fn, schema) => {
      rootPreprocessFn = fn;
      return Object.assign(makeNode(), { fn, schema });
    },
    object: () => makeNode(),
    looseObject: () => makeNode(),
    record: () => makeNode(),
    array: () => makeNode(),
    string: () => makeNode(),
    number: () => makeNode(),
    boolean: () => makeNode(),
    enum: () => makeNode(),
    coerce: { number: () => makeNode() },
  };
  buildWuwaMvuSchema(fakeZ);
  assert.equal(typeof rootPreprocessFn, 'function');
  const preprocessed = rootPreprocessFn(soloV1Stamped);
  assert.equal(preprocessed.世界.所在地点, '黑海岸');
  assert.equal(preprocessed.玩家.身份与额外设定, '失忆共鸣者');
});

test('sync-hub 在同步等待期间切卡卸载时正确释放 sharedLock.syncing 且不泄漏 handoffState', async () => {
  const keys = [
    'localStorage',
    'fetch',
    'toastr',
    'callGenericPopup',
    'getTavernRegexes',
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
    globalThis.callGenericPopup = async () => true;
    globalThis.getTavernRegexes = () => [];
    globalThis.getCurrentCharacterId = () => '0';
    globalThis.getCurrentCharacterName = () => '今汐';
    globalThis.getCharWorldbookNames = () => ({ primary: 'WuWa', additional: [] });
    globalThis.getWorldbookNames = () => ['WuWa'];
    globalThis.getWorldbook = async () => [];

    let releaseRegexFetch;
    const regexFetchStarted = new Promise((resolve) => {
      globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.includes('release-manifest.json')) {
          return {
            ok: true,
            text: async () =>
              JSON.stringify({
                schema: 'wuwa-release-sync/v2',
                regex: { hash: 'h1', url: 'https://x.test/regex.json', count: 1 },
              }),
          };
        }
        if (u.includes('regex.json')) {
          resolve();
          await new Promise((r) => {
            releaseRegexFetch = r;
          });
          return { ok: true, text: async () => JSON.stringify({ schema: 'wuwa-regex-sync/v2', items: [] }) };
        }
        return { ok: true, text: async () => '{}' };
      };
    });

    await bootSyncHub();
    const hub = globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB];
    const runPromise = hub.runSyncCheck({ manual: true });
    await regexFetchStarted;

    // 模拟用户此时切卡：触发旧实例 teardown（disposed = true）
    await globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME]?.['sync-hub']?.teardown?.();
    releaseRegexFetch();

    const res = await runPromise;
    assert.equal(res, null);
    assert.equal(getSharedSyncLock().syncing, false);
    assert.equal(getSharedSyncLock().handoffState, null);
  });
});

test('script-tree-sync 拦截从 charId="0" 切往群聊或未选中角色卡', async () => {
  const keys = [
    'localStorage',
    'fetch',
    'getCurrentCharacterId',
    'getCurrentCharacterName',
    'getScriptTrees',
    'updateScriptTreesWith',
  ];
  await withGlobalBackup(keys, async () => {
    let charId = 0;
    let charName = '秧秧';
    let writeCalls = 0;
    globalThis.localStorage = createMemoryStorage();
    globalThis.getCurrentCharacterId = () => charId;
    globalThis.getCurrentCharacterName = () => charName;
    globalThis.getScriptTrees = () => [];
    globalThis.updateScriptTreesWith = async () => {
      writeCalls++;
    };
    globalThis.fetch = async () => {
      // 网络返回前切走角色卡（0 -> 空）
      charId = null;
      charName = '';
      return {
        ok: true,
        text: async () =>
          JSON.stringify({
            schema: 'wuwa-script-trees-sync/v2',
            items: [{ id: 's1', name: '终端', content: 'console.log(1)' }],
          }),
      };
    };

    const res = await syncManagedScriptTrees({ hash: 'st1', url: 'https://x.test/st.json', count: 1 }, { force: true });
    assert.equal(res.updated, false);
    assert.equal(res.skippedReason, 'char-changed');
    assert.equal(writeCalls, 0);
  });
});

test('grantBountyBonusItems 在 MVU 写库返回 false 时返回空数组', async () => {
  const keys = ['getVariables', 'insertOrAssignVariables', 'replaceVariables'];
  await withGlobalBackup(keys, async () => {
    const mvuState = { stat_data: { 玩家: { 物品栏: {}, 资产: {} } } };
    globalThis.getVariables = () => JSON.parse(JSON.stringify(mvuState));
    globalThis.insertOrAssignVariables = async () => {
      throw new Error('mvu write blocked');
    };

    const granted = await grantBountyBonusItems([{ name: '星声礼盒', qty: 1 }]);
    assert.deepEqual(granted, []);
  });
});

test('physical-floor-merge 老并入新、仅删老楼，删楼后全量重扫修正所有保留楼层位移与 injectedFloorId', async () => {
  const keys = [
    'getVariables',
    'insertOrAssignVariables',
    'getChatMessages',
    'setChatMessages',
    'deleteChatMessages',
  ];
  await withGlobalBackup(keys, async () => {
    const chatVars = {
      feixun_logs: {
        秧秧: [
          { globalMsgId: 'g1', injectedFloorId: 2 },
          { globalMsgId: 'g2', injectedFloorId: 3 },
          { globalMsgId: 'g3', injectedFloorId: 5 },
          { globalMsgId: 'g4', injectedFloorId: 6 },
          { globalMsgId: 'g5', injectedFloorId: 8 },
        ],
      },
    };
    const globalVars = { fx_global_config: { hide_injected_text: true } };
    let messages = [
      { message_id: 0, role: 'system', message: 'open', data: {} },
      { message_id: 1, role: 'assistant', message: 'story1', data: {} },
      { message_id: 2, role: 'user', message: 'fx', data: { is_feixun_record: true, fx_char: '秧秧', fx_records: [{ globalMsgId: 'g1' }] } },
      { message_id: 3, role: 'user', message: 'fx', data: { is_feixun_record: true, fx_char: '秧秧', fx_records: [{ globalMsgId: 'g2' }] } },
      { message_id: 4, role: 'assistant', message: 'story2', data: {} },
      { message_id: 5, role: 'user', message: 'fx', data: { is_feixun_record: true, fx_char: '秧秧', fx_records: [{ globalMsgId: 'g3' }] } },
      { message_id: 6, role: 'user', message: 'fx', data: { is_feixun_record: true, fx_char: '秧秧', fx_records: [{ globalMsgId: 'g4' }] } },
      { message_id: 7, role: 'assistant', message: 'story3', data: {} },
      { message_id: 8, role: 'user', message: 'fx', data: { is_feixun_record: true, fx_char: '秧秧', fx_records: [{ globalMsgId: 'g5' }] } },
    ];

    globalThis.getVariables = (opts) => (opts?.type === 'global' ? globalVars : chatVars);
    globalThis.insertOrAssignVariables = async (patch, opts) => {
      Object.assign(opts?.type === 'global' ? globalVars : chatVars, patch);
    };
    globalThis.getChatMessages = (range) => {
      if (range === -1) return [messages[messages.length - 1]];
      return messages.filter((m) => m.message_id >= 1);
    };
    globalThis.setChatMessages = async (updates) => {
      for (const u of updates) {
        const hit = messages.find((m) => m.message_id === u.message_id);
        if (hit) {
          if (u.data !== undefined) hit.data = u.data;
          if (u.message !== undefined) hit.message = u.message;
        }
      }
    };
    globalThis.deleteChatMessages = async (ids) => {
      const delSet = new Set(ids);
      messages = messages
        .filter((m) => !delSet.has(m.message_id))
        .map((m, idx) => ({ ...m, message_id: idx }));
    };

    await mergeAdjacentFeixunFloors();

    // 删掉老楼 2 和 5 后：原 [2,3] 保留最新楼层并迁移至 2，[5,6] 保留最新楼层并迁移至 4，独立楼层 8 前移至 6
    const keptFloors = messages.filter((m) => m.data?.is_feixun_record);
    assert.deepEqual(
      keptFloors.map((m) => m.message_id),
      [2, 4, 6]
    );
    assert.deepEqual(
      keptFloors.map((m) => m.data?.fx_owner_floor_id),
      [2, 4, 6]
    );
    assert.deepEqual(
      keptFloors[0]?.data?.fx_records_map?.秧秧?.map((r) => r.globalMsgId),
      ['g1', 'g2']
    );
    assert.deepEqual(
      keptFloors[1]?.data?.fx_records_map?.秧秧?.map((r) => r.globalMsgId),
      ['g3', 'g4']
    );
    assert.deepEqual(
      chatVars.feixun_logs.秧秧.map((r) => r.injectedFloorId),
      [2, 2, 4, 4, 6]
    );
  });
});
