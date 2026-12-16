import test from 'node:test';
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import {
  BASELINE_SCHEMA_VERSION,
  allocateUniqueWorldbookName,
  buildOfficialEntryHashes,
  hashEntryContent,
  hashEntrySnapshot,
  hasValidBaselineForBuild,
  mergeWorldbookEntries,
  normalizeVersionTag,
  readWorldbookBaseline,
} from '../packages/sync-hub/core/worldbook-merge.js';
import { checkAndSyncWorldbook } from '../packages/sync-hub/core/worldbook-sync.js';

test('normalizeVersionTag strips leading separator and falls back cleanly', () => {
  assert.equal(normalizeVersionTag('丨v1204', 2026120401), 'v1204');
  assert.equal(normalizeVersionTag('v1204.03', 2026120403), 'v1204.03');
  assert.equal(normalizeVersionTag('旧版世界书', 2026120401), 'build2026120401');
  assert.equal(normalizeVersionTag('', 0), '旧版');
});

test('hashEntrySnapshot normalizes CRLF/LF and detects config-only edits (P2-4)', () => {
  assert.equal(hashEntryContent('line1\r\nline2'), hashEntryContent('line1\nline2'));

  const base = {
    uid: 1,
    name: '官方设定',
    enabled: true,
    content: 'same content\r\nline2',
    strategy: { type: 'selective', keys: ['今州'], scan_depth: 'same_as_global' },
    position: { type: 'at_depth', role: 'system', depth: 2, order: 100 },
    probability: 100,
    recursion: { prevent_incoming: false, prevent_outgoing: false },
    effect: { sticky: 0, cooldown: 0, delay: 0 },
  };

  // UID and key order differences must produce identical snapshot hash
  const reordered = {
    ...base,
    uid: 99,
    content: 'same content\nline2',
    position: { order: 100, depth: 2, role: 'system', type: 'at_depth' },
  };
  assert.equal(hashEntrySnapshot(base), hashEntrySnapshot(reordered));

  // Toggling enabled, changing keys, or changing depth must change snapshot hash
  assert.notEqual(hashEntrySnapshot(base), hashEntrySnapshot({ ...base, enabled: false }));
  assert.notEqual(
    hashEntrySnapshot(base),
    hashEntrySnapshot({ ...base, strategy: { ...base.strategy, keys: ['今州', '长离'] } })
  );
  assert.notEqual(
    hashEntrySnapshot(base),
    hashEntrySnapshot({ ...base, position: { ...base.position, depth: 4 } })
  );
});

test('mergeWorldbookEntries handles 3-way merge, config-only edits, and custom-vs-official name collisions (P1-3 & P2-4)', () => {
  const officialV1 = [
    { uid: 0, name: '🔧[系统]世界书版本印章', enabled: false, content: '{"build":2026120401,"versionLabel":"丨v1204"}' },
    { uid: 1, name: '官方未改_新版更新', enabled: true, content: 'old official A', position: { depth: 2 } },
    { uid: 2, name: '官方已改_玩家改正文', enabled: true, content: 'old official B', position: { depth: 2 } },
    { uid: 3, name: '官方已改_仅改关键词与开关', enabled: true, content: 'same official C', strategy: { keys: ['A'] } },
    { uid: 4, name: '官方旧条目_新版移除_未改', enabled: true, content: 'old official D' },
    { uid: 5, name: '官方旧条目_新版移除_已改', enabled: true, content: 'old official E' },
  ];

  const baselineV1 = {
    schema: BASELINE_SCHEMA_VERSION,
    build: 2026120401,
    versionLabel: '丨v1204',
    hashes: buildOfficialEntryHashes(officialV1),
  };

  const localEntries = [
    officialV1[0],
    officialV1[1],
    { ...officialV1[2], content: 'player customized B' },
    { ...officialV1[3], enabled: false, strategy: { keys: ['A', '自定义词'] } },
    officialV1[4],
    { ...officialV1[5], content: 'player customized E' },
    { uid: 10, name: '玩家自定义_开启', enabled: true, content: 'my OC lore' },
    { uid: 11, name: '玩家自定义_关闭', enabled: false, content: 'my disabled draft' },
    { uid: 12, name: '与新版官方撞名', enabled: true, content: 'player custom lore with colliding name' },
    { uid: 13, name: '历史备份_v1201', enabled: false, content: 'old backup', extra: { wuwa_wb_backup: true } },
  ];

  const cloudV2 = [
    { uid: 0, name: '🔧[系统]世界书版本印章', enabled: false, content: '{"build":2026120501,"versionLabel":"丨v1205"}' },
    { uid: 1, name: '官方未改_新版更新', enabled: true, content: 'new official A v2', position: { depth: 2 } },
    { uid: 2, name: '官方已改_玩家改正文', enabled: true, content: 'new official B v2', position: { depth: 2 } },
    { uid: 3, name: '官方已改_仅改关键词与开关', enabled: true, content: 'same official C', strategy: { keys: ['A'] } },
    { uid: 6, name: '与新版官方撞名', enabled: true, content: 'brand new official entry v2' },
  ];

  const { mergedEntries, stats } = mergeWorldbookEntries({
    localEntries,
    cloudEntries: cloudV2,
    localBuild: 2026120401,
    localVerLabel: '丨v1204',
    baseline: baselineV1,
  });

  const byName = new Map(mergedEntries.map((e) => [e.name, e]));

  // Unmodified official updated cleanly without backup
  assert.equal(byName.get('官方未改_新版更新').content, 'new official A v2');
  assert.equal(byName.has('官方未改_新版更新_v1204'), false);

  // Content-modified official -> main uses v2, player copy backed up disabled
  assert.equal(byName.get('官方已改_玩家改正文').content, 'new official B v2');
  assert.equal(byName.get('官方已改_玩家改正文_v1204').content, 'player customized B');
  assert.equal(byName.get('官方已改_玩家改正文_v1204').enabled, false);

  // Config-only modified official (P2-4) -> backed up disabled with player's keys
  assert.equal(byName.get('官方已改_仅改关键词与开关').enabled, true);
  assert.deepEqual(byName.get('官方已改_仅改关键词与开关_v1204').strategy.keys, ['A', '自定义词']);
  assert.equal(byName.get('官方已改_仅改关键词与开关_v1204').enabled, false);

  // Official removed: unmodified dropped, modified backed up
  assert.equal(byName.has('官方旧条目_新版移除_未改'), false);
  assert.equal(byName.get('官方旧条目_新版移除_已改_v1204').content, 'player customized E');
  assert.equal(byName.get('官方旧条目_新版移除_已改_v1204').enabled, false);

  // Player custom entries preserved with original enabled state
  assert.equal(byName.get('玩家自定义_开启').enabled, true);
  assert.equal(byName.get('玩家自定义_关闭').enabled, false);

  // P1-3: Player custom entry colliding with newly added official entry is preserved as _自定义, never swallowed
  assert.equal(byName.get('与新版官方撞名').content, 'brand new official entry v2');
  assert.equal(byName.get('与新版官方撞名_自定义').content, 'player custom lore with colliding name');
  assert.equal(byName.get('与新版官方撞名_自定义').enabled, true);

  // Historical backup preserved disabled
  assert.equal(byName.get('历史备份_v1201').enabled, false);

  assert.equal(stats.preservedCustom, 3);
  assert.equal(stats.backedUpModified, 3);
  assert.equal(stats.keptBackups, 1);
  assert.equal(new Set(mergedEntries.map((e) => e.uid)).size, mergedEntries.length);
});

test('mergeWorldbookEntries without baseline safely backs up differing same-name entries (P1-2)', () => {
  const { mergedEntries, stats } = mergeWorldbookEntries({
    localEntries: [
      { uid: 1, name: '相同条目', enabled: true, content: 'identical' },
      { uid: 2, name: '有差异的官方条目', enabled: true, content: 'player edited before baseline existed' },
      { uid: 3, name: '玩家自建', enabled: true, content: 'custom' },
    ],
    cloudEntries: [
      { uid: 1, name: '相同条目', enabled: true, content: 'identical' },
      { uid: 2, name: '有差异的官方条目', enabled: true, content: 'new official content' },
    ],
    localBuild: 2026120401,
    localVerLabel: '丨v1204',
    baseline: null,
  });

  const byName = new Map(mergedEntries.map((e) => [e.name, e]));
  assert.equal(byName.has('相同条目_v1204'), false);
  assert.equal(byName.get('有差异的官方条目').content, 'new official content');
  assert.equal(byName.get('有差异的官方条目_v1204').content, 'player edited before baseline existed');
  assert.equal(byName.get('有差异的官方条目_v1204').enabled, false);
  assert.equal(byName.get('玩家自建').enabled, true);
  assert.equal(stats.preservedCustom, 1);
  assert.equal(stats.backedUpModified, 1);
});

test('checkAndSyncWorldbook never writes local worldbook as official baseline when up-to-date (P1-1)', async () => {
  const storage = new Map();
  const prevLocalStorage = globalThis.localStorage;
  const prevGetCharWb = globalThis.getCharWorldbookNames;
  const prevGetWbNames = globalThis.getWorldbookNames;
  const prevGetWb = globalThis.getWorldbook;
  const prevThisChid = globalThis.this_chid;

  globalThis.localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };
  globalThis.this_chid = '0';
  globalThis.SillyTavern = { getContext: () => ({ characterId: 0, name2: '鸣潮' }) };
  globalThis.getCharWorldbookNames = () => ({ primary: 'WuWa World Info MVU', additional: [] });
  globalThis.getWorldbookNames = () => ['WuWa World Info MVU'];

  const localEntries = [
    { uid: 0, name: '🔧[系统]世界书版本印章', enabled: false, content: '{"build":2026120501,"versionLabel":"丨v1205"}' },
    ...Array.from({ length: 60 }, (_, idx) => ({
      uid: idx + 1,
      name: `官方条目_${idx + 1}`,
      enabled: true,
      content: idx === 0 ? 'player modified official' : `official ${idx + 1}`,
    })),
    { uid: 999, name: '玩家自建条目', enabled: true, content: 'player custom' },
  ];
  globalThis.getWorldbook = async () => localEntries;

  try {
    const res = await checkAndSyncWorldbook(
      { build: 2026120501, versionLabel: '丨v1205', entryCount: 60, url: 'wb.bin', bookName: 'WuWa World Info MVU' },
      { manual: false }
    );
    assert.equal(res.status, 'up-to-date');
    assert.equal(readWorldbookBaseline('WuWa World Info MVU'), null);
  } finally {
    globalThis.localStorage = prevLocalStorage;
    globalThis.getCharWorldbookNames = prevGetCharWb;
    globalThis.getWorldbookNames = prevGetWbNames;
    globalThis.getWorldbook = prevGetWb;
    globalThis.this_chid = prevThisChid;
  }
});

test('hasValidBaselineForBuild & allocateUniqueWorldbookName handle schema, build, and deduplication', () => {
  const valid = { schema: BASELINE_SCHEMA_VERSION, build: 2026121001, hashes: { A: '1111' } };
  assert.equal(hasValidBaselineForBuild(valid, 2026121001), true);
  assert.equal(hasValidBaselineForBuild(valid, 2026121101), false);
  assert.equal(hasValidBaselineForBuild({ ...valid, schema: 1 }, 2026121001), false);
  assert.equal(hasValidBaselineForBuild(null, 2026121001), false);

  assert.equal(
    allocateUniqueWorldbookName('WuWa World Info MVU', '丨v1210', 2026121001, ['WuWa World Info MVU']),
    'WuWa World Info MVU_备份_v1210'
  );
  assert.equal(
    allocateUniqueWorldbookName('WuWa World Info MVU', '丨v1210', 2026121001, [
      'WuWa World Info MVU',
      'WuWa World Info MVU_备份_v1210',
      'WuWa World Info MVU_备份_v1210_2',
    ]),
    'WuWa World Info MVU_备份_v1210_3'
  );
});

test('cold-start update without baseline backs up old book as unbound independent worldbook (Scheme B)', async () => {
  const storage = new Map();
  const writtenBooks = new Map();
  const prev = {
    localStorage: globalThis.localStorage,
    fetch: globalThis.fetch,
    this_chid: globalThis.this_chid,
    SillyTavern: globalThis.SillyTavern,
    getCharWorldbookNames: globalThis.getCharWorldbookNames,
    getWorldbookNames: globalThis.getWorldbookNames,
    getWorldbook: globalThis.getWorldbook,
    createOrReplaceWorldbook: globalThis.createOrReplaceWorldbook,
    rebindCharWorldbooks: globalThis.rebindCharWorldbooks,
    callGenericPopup: globalThis.callGenericPopup,
  };

  const localV10 = [
    { uid: 0, name: '🔧[系统]世界书版本印章', enabled: false, content: '{"build":2026120905,"versionLabel":"丨v1210"}' },
    { uid: 1, name: '官方旧条目', enabled: true, content: 'player edited old lore' },
    { uid: 2, name: '玩家自建条目', enabled: true, content: 'my custom lore' },
  ];
  const cloudV11 = [
    { uid: 0, name: '🔧[系统]世界书版本印章', enabled: false, content: '{"build":2026121101,"versionLabel":"丨v1211"}' },
    { uid: 1, name: '官方旧条目', enabled: true, content: 'new official v1211 lore' },
    { uid: 3, name: '官方新条目', enabled: true, content: 'brand new v1211' },
  ];
  const cloudJson = JSON.stringify(cloudV11);
  const cloudSha = crypto.createHash('sha256').update(cloudJson, 'utf8').digest('hex');

  let rebindCalls = 0;
  globalThis.localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };
  globalThis.this_chid = '0';
  globalThis.SillyTavern = { getContext: () => ({ characterId: 0, name2: '鸣潮' }) };
  globalThis.getCharWorldbookNames = () => ({ primary: 'WuWa World Info MVU', additional: [] });
  globalThis.getWorldbookNames = () => ['WuWa World Info MVU', ...writtenBooks.keys()];
  globalThis.getWorldbook = async () => localV10;
  globalThis.createOrReplaceWorldbook = async (name, entries) => {
    writtenBooks.set(name, entries);
  };
  globalThis.rebindCharWorldbooks = async () => {
    rebindCalls++;
  };
  globalThis.callGenericPopup = async () => 1;
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => cloudJson });

  try {
    const res = await checkAndSyncWorldbook(
      { build: 2026121101, versionLabel: '丨v1211', entryCount: 3, sha256: cloudSha, url: 'https://example.test/wb.json', bookName: 'WuWa World Info MVU' },
      { manual: true }
    );
    assert.equal(res.status, 'updated');
    assert.equal(res.mergeStats.backupBookName, 'WuWa World Info MVU_备份_v1210');
    // Unbound backup contains full old local worldbook
    assert.equal(writtenBooks.get('WuWa World Info MVU_备份_v1210').length, 3);
    assert.equal(writtenBooks.get('WuWa World Info MVU_备份_v1210')[1].content, 'player edited old lore');
    // Primary worldbook is cleanly replaced with cloud v1211 (no bloat)
    assert.equal(writtenBooks.get('WuWa World Info MVU').length, 3);
    assert.equal(writtenBooks.get('WuWa World Info MVU')[1].content, 'new official v1211 lore');
    // Backup book was NOT bound to character
    assert.equal(rebindCalls, 0);
    // Official baseline saved from verified cloud v1211
    const baseline = readWorldbookBaseline('WuWa World Info MVU');
    assert.equal(baseline.schema, BASELINE_SCHEMA_VERSION);
    assert.equal(baseline.build, 2026121101);
    assert.equal(baseline.hashes['官方旧条目'], hashEntrySnapshot(cloudV11[1]));
  } finally {
    Object.assign(globalThis, prev);
  }
});

test('cold-start Scheme B aborts before overwriting primary if backup write fails', async () => {
  const storage = new Map();
  const writtenBooks = new Map();
  const prev = {
    localStorage: globalThis.localStorage,
    fetch: globalThis.fetch,
    this_chid: globalThis.this_chid,
    SillyTavern: globalThis.SillyTavern,
    getCharWorldbookNames: globalThis.getCharWorldbookNames,
    getWorldbookNames: globalThis.getWorldbookNames,
    getWorldbook: globalThis.getWorldbook,
    createOrReplaceWorldbook: globalThis.createOrReplaceWorldbook,
    callGenericPopup: globalThis.callGenericPopup,
  };

  const localV10 = [
    { uid: 0, name: '🔧[系统]世界书版本印章', enabled: false, content: '{"build":2026120905,"versionLabel":"丨v1210"}' },
    { uid: 1, name: '官方旧条目', enabled: true, content: 'player edited old lore' },
  ];
  const cloudV11 = [
    { uid: 0, name: '🔧[系统]世界书版本印章', enabled: false, content: '{"build":2026121101,"versionLabel":"丨v1211"}' },
    { uid: 1, name: '官方旧条目', enabled: true, content: 'new official v1211 lore' },
  ];
  const cloudJson = JSON.stringify(cloudV11);
  const cloudSha = crypto.createHash('sha256').update(cloudJson, 'utf8').digest('hex');

  globalThis.localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };
  globalThis.this_chid = '0';
  globalThis.SillyTavern = { getContext: () => ({ characterId: 0, name2: '鸣潮' }) };
  globalThis.getCharWorldbookNames = () => ({ primary: 'WuWa World Info MVU', additional: [] });
  globalThis.getWorldbookNames = () => ['WuWa World Info MVU'];
  globalThis.getWorldbook = async () => localV10;
  globalThis.createOrReplaceWorldbook = async (name, entries) => {
    if (name.includes('_备份_')) throw new Error('disk full');
    writtenBooks.set(name, entries);
  };
  globalThis.callGenericPopup = async () => 1;
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => cloudJson });

  try {
    await assert.rejects(
      () =>
        checkAndSyncWorldbook(
          { build: 2026121101, versionLabel: '丨v1211', entryCount: 2, sha256: cloudSha, url: 'https://example.test/wb.json', bookName: 'WuWa World Info MVU' },
          { manual: true }
        ),
      /disk full/
    );
    assert.equal(writtenBooks.has('WuWa World Info MVU'), false);
    assert.equal(readWorldbookBaseline('WuWa World Info MVU'), null);
  } finally {
    Object.assign(globalThis, prev);
  }
});

test('up-to-date localBuild === cloudBuild seeds official baseline from verified cloud without modifying local book', async () => {
  const storage = new Map();
  let writeCalls = 0;
  const prev = {
    localStorage: globalThis.localStorage,
    fetch: globalThis.fetch,
    this_chid: globalThis.this_chid,
    SillyTavern: globalThis.SillyTavern,
    getCharWorldbookNames: globalThis.getCharWorldbookNames,
    getWorldbookNames: globalThis.getWorldbookNames,
    getWorldbook: globalThis.getWorldbook,
    createOrReplaceWorldbook: globalThis.createOrReplaceWorldbook,
  };

  const cloudEntries = [
    { uid: 0, name: '🔧[系统]世界书版本印章', enabled: false, content: '{"build":2026121101,"versionLabel":"丨v1211"}' },
    ...Array.from({ length: 60 }, (_, idx) => ({
      uid: idx + 1,
      name: `官方条目_${idx + 1}`,
      enabled: true,
      content: `pure cloud official ${idx + 1}`,
    })),
  ];
  const localEntries = [
    cloudEntries[0],
    { ...cloudEntries[1], content: 'player edited locally before baseline seeded' },
    ...cloudEntries.slice(2),
    { uid: 999, name: '玩家自建条目', enabled: true, content: 'player custom' },
  ];
  const cloudJson = JSON.stringify(cloudEntries);
  const cloudSha = crypto.createHash('sha256').update(cloudJson, 'utf8').digest('hex');

  globalThis.localStorage = {
    getItem: (k) => (storage.has(k) ? storage.get(k) : null),
    setItem: (k, v) => storage.set(k, String(v)),
    removeItem: (k) => storage.delete(k),
  };
  globalThis.this_chid = '0';
  globalThis.SillyTavern = { getContext: () => ({ characterId: 0, name2: '鸣潮' }) };
  globalThis.getCharWorldbookNames = () => ({ primary: 'WuWa World Info MVU', additional: [] });
  globalThis.getWorldbookNames = () => ['WuWa World Info MVU'];
  globalThis.getWorldbook = async () => localEntries;
  globalThis.createOrReplaceWorldbook = async () => {
    writeCalls++;
  };
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => cloudJson });

  try {
    const res = await checkAndSyncWorldbook(
      { build: 2026121101, versionLabel: '丨v1211', entryCount: 61, sha256: cloudSha, url: 'https://example.test/wb.json', bookName: 'WuWa World Info MVU' },
      { manual: false }
    );
    assert.equal(res.status, 'up-to-date');
    await new Promise((r) => setTimeout(r, 30));
    assert.equal(writeCalls, 0);
    const baseline = readWorldbookBaseline('WuWa World Info MVU');
    assert.ok(baseline);
    assert.equal(baseline.schema, BASELINE_SCHEMA_VERSION);
    assert.equal(baseline.build, 2026121101);
    // Baseline must reflect pure cloud official entry, NOT player's edited local entry or custom entry
    assert.equal(baseline.hashes['官方条目_1'], hashEntrySnapshot(cloudEntries[1]));
    assert.notEqual(baseline.hashes['官方条目_1'], hashEntrySnapshot(localEntries[1]));
    assert.equal(Object.prototype.hasOwnProperty.call(baseline.hashes, '玩家自建条目'), false);
  } finally {
    Object.assign(globalThis, prev);
  }
});
