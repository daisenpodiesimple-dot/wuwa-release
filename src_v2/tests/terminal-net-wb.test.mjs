import test, { beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';

function createMockStorage() {
  const m = new Map();
  return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear() };
}

function createMockIndexedDB() {
  const dbs = new Map(), stats = { openCount: 0, closeCount: 0 };
  const makeReq = (exec) => {
    const ls = new Map();
    const req = {
      result: undefined, error: null,
      addEventListener: (t, fn) => { if (!ls.has(t)) ls.set(t, []); ls.get(t).push(fn); },
      _emit: (t, ev) => { for (const fn of ls.get(t) || []) fn(ev); if (typeof req[`on${t}`] === 'function') req[`on${t}`](ev); },
    };
    queueMicrotask(() => exec(req));
    return req;
  };
  return {
    stats, dbs,
    open(dbName, version = 1) {
      stats.openCount++;
      return makeReq((openReq) => {
        let storeMap = dbs.get(dbName);
        const needUpgrade = !storeMap;
        if (!storeMap) { storeMap = new Map(); dbs.set(dbName, storeMap); }
        const dbObj = {
          name: dbName, version,
          objectStoreNames: { contains: (s) => storeMap.has(s) },
          createObjectStore: (s) => { if (!storeMap.has(s)) storeMap.set(s, new Map()); },
          close: () => { stats.closeCount++; },
          addEventListener() {},
          transaction(storeNames) {
            const sName = Array.isArray(storeNames) ? storeNames[0] : storeNames;
            if (!storeMap.has(sName)) storeMap.set(sName, new Map());
            const kv = storeMap.get(sName);
            const txL = new Map();
            let scheduled = false;
            const tx = {
              addEventListener(t, fn) { if (!txL.has(t)) txL.set(t, []); txL.get(t).push(fn); },
              _done() { if (!scheduled) { scheduled = true; queueMicrotask(() => { for (const fn of txL.get('complete') || []) fn({}); }); } },
              objectStore: () => ({
                get: (k) => makeReq((r) => { r.result = kv.get(k); r._emit('success', { target: r }); tx._done(); }),
                put: (v, k) => makeReq((r) => { kv.set(k, v); r.result = k; r._emit('success', { target: r }); tx._done(); }),
                delete: (k) => makeReq((r) => { kv.delete(k); r._emit('success', { target: r }); tx._done(); }),
                clear: () => makeReq((r) => { kv.clear(); r._emit('success', { target: r }); tx._done(); }),
                getAllKeys: () => makeReq((r) => { r.result = Array.from(kv.keys()); r._emit('success', { target: r }); tx._done(); }),
                getAll: () => makeReq((r) => { r.result = Array.from(kv.values()); r._emit('success', { target: r }); tx._done(); }),
              }),
            };
            return tx;
          },
        };
        openReq.result = dbObj;
        if (needUpgrade) openReq._emit('upgradeneeded', { target: openReq });
        openReq._emit('success', { target: openReq });
      });
    },
  };
}

const GLOBAL_KEYS = [
  'fetch', 'indexedDB', 'localStorage', 'TavernHelper', 'EjsTemplate',
  'Mvu', 'generateRaw', 'getVariables', 'insertOrAssignVariables',
];
let savedGlobals, savedUrlFns;
beforeEach(() => {
  savedGlobals = Object.fromEntries(GLOBAL_KEYS.map((k) => [k, globalThis[k]]));
  savedUrlFns = { createObjectURL: globalThis.URL.createObjectURL, revokeObjectURL: globalThis.URL.revokeObjectURL };
  globalThis.localStorage = createMockStorage();
});

afterEach(async () => {
  const { closeAllIdbStores } = await import('../packages/terminal/core/services/idb-kit.js');
  const { invalidateWorldbookCache } = await import('../packages/terminal/core/services/worldbook-ejs.js');
  const { resetRadioConfigCacheForTest } = await import('../packages/terminal/core/radio-config.js');
  const { resetRadioCatalogForTest } = await import('../packages/terminal/core/radio-catalog.js');
  closeAllIdbStores();
  invalidateWorldbookCache();
  resetRadioConfigCacheForTest();
  resetRadioCatalogForTest();
  for (const k of GLOBAL_KEYS) globalThis[k] = savedGlobals[k];
  Object.assign(globalThis.URL, savedUrlFns);
});

test('http-cache: fetchWithTimeout 超时中止、外部信号取消、镜像回退、ETag 304 与并发去重', async () => {
  const { fetchWithTimeout, fetchJson, fetchBlob, buildJsDelivrMirrors } = await import('../packages/terminal/core/services/http-cache.js');

  globalThis.fetch = (_url, init) => new Promise((_resolve, reject) => {
    init.signal.addEventListener('abort', () => reject(init.signal.reason || new Error('aborted')));
  });
  await assert.rejects(() => fetchWithTimeout('https://example.com/slow', { timeoutMs: 25 }), /timeout|abort/i);

  const triedUrls = [];
  globalThis.fetch = async (url) => { triedUrls.push(url); throw new Error('network error'); };
  const extAc = new AbortController();
  extAc.abort(new Error('user_cancelled'));
  await assert.rejects(
    () => fetchJson('https://example.com/a.json', { signal: extAc.signal, mirrors: ['https://mirror.example.com/a.json'] }),
    /user_cancelled/
  );
  assert.equal(triedUrls.length, 0);

  // 3. mirror fallback + jsDelivr mirrors
  const mirrors = buildJsDelivrMirrors('https://testingcf.jsdelivr.net/gh/foo/bar@main/img.webp');
  assert.equal(mirrors.length, 5);
  assert.ok(mirrors[0].startsWith('https://gh-proxy.com/'));
  assert.ok(mirrors.at(-1).startsWith('https://raw.githubusercontent.com/'));

  const seen = [];
  globalThis.fetch = async (url) => {
    seen.push(url);
    if (url.includes('primary')) return { ok: false, status: 502 };
    return { ok: true, status: 200, headers: new Headers({ etag: '"v2"' }), json: async () => ({ ok: 1 }) };
  };
  const resMeta = await fetchJson('https://primary.test/data.json', { mirrors: ['https://mirror.test/data.json'], withMeta: true });
  assert.deepEqual(seen, ['https://primary.test/data.json', 'https://mirror.test/data.json']);
  assert.deepEqual(resMeta, { status: 200, ok: true, notModified: false, etag: '"v2"', data: { ok: 1 } });

  // 4. ETag If-None-Match & 304
  let sentHeader = '';
  globalThis.fetch = async (_url, init) => {
    sentHeader = init?.headers?.['If-None-Match'] || '';
    return { ok: false, status: 304, headers: new Headers({ etag: '"v2"' }) };
  };
  const res304 = await fetchJson('https://cdn.test/meta.json', { etag: '"v2"', withMeta: true });
  assert.equal(sentHeader, '"v2"');
  assert.equal(res304.notModified, true);
  assert.equal(res304.status, 304);

  // 5. in-flight dedupe + byte-stream progress
  let fetchCount = 0;
  globalThis.fetch = async () => {
    fetchCount++;
    await new Promise((r) => setTimeout(r, 15));
    return { ok: true, status: 200, json: async () => ({ shared: true }) };
  };
  const [a, b] = await Promise.all([fetchJson('https://cdn.test/dedupe.json'), fetchJson('https://cdn.test/dedupe.json')]);
  assert.equal(fetchCount, 1);
  assert.deepEqual([a, b], [{ shared: true }, { shared: true }]);

  const progressSteps = [];
  globalThis.fetch = async () => ({
    ok: true, status: 200,
    headers: new Headers({ 'content-length': '10', 'content-type': 'image/webp' }),
    body: new ReadableStream({
      start(c) { c.enqueue(new Uint8Array([1, 2, 3, 4])); c.enqueue(new Uint8Array([5, 6, 7, 8, 9, 10])); c.close(); },
    }),
  });
  const blob = await fetchBlob('https://cdn.test/cg.webp', { onProgress: (loaded, total) => progressSteps.push([loaded, total]) });
  assert.equal(blob.size, 10);
  assert.deepEqual([progressSteps[0], progressSteps[progressSteps.length - 1]], [[4, 10], [10, 10]]);

  // 6. P2-2: timeout & external AbortSignal forwarding during body stream read
  let streamCancelled = false;
  globalThis.fetch = async () => ({
    ok: true, status: 200, headers: new Headers({ 'content-length': '10' }),
    body: new ReadableStream({
      start(c) { c.enqueue(new Uint8Array([1, 2])); },
      cancel() { streamCancelled = true; },
    }),
  });
  await assert.rejects(() => fetchBlob('https://cdn.test/stall.webp', { timeoutMs: 25, onProgress: () => {} }), /timeout|abort/i);
  assert.equal(streamCancelled, true);

  const bodyAc = new AbortController();
  let removedAbortListener = false;
  const origRm = bodyAc.signal.removeEventListener.bind(bodyAc.signal);
  bodyAc.signal.removeEventListener = (...args) => { removedAbortListener = true; return origRm(...args); };
  globalThis.fetch = async () => ({
    ok: true, status: 200, headers: new Headers({ 'content-length': '10' }),
    body: new ReadableStream({ start(c) { c.enqueue(new Uint8Array([1])); } }),
  });
  setTimeout(() => bodyAc.abort(new Error('stream_aborted')), 15);
  await assert.rejects(() => fetchBlob('https://cdn.test/abort-body.webp', { signal: bodyAc.signal, onProgress: () => {} }), /stream_aborted/);
  assert.equal(removedAbortListener, true);
});

test('createManagedBlobUrlPool 与 disposeImageCache / disposeEmojiLoader 零泄漏回收', async () => {
  let seq = 0;
  const revoked = [];
  globalThis.URL.createObjectURL = () => `blob:mock-${++seq}`;
  globalThis.URL.revokeObjectURL = (u) => revoked.push(u);

  const { createManagedBlobUrlPool } = await import('../packages/terminal/core/services/http-cache.js');
  const pool = createManagedBlobUrlPool();
  const u1 = pool.create('k1', new Blob(['a']));
  const u2 = pool.create('k1', new Blob(['b']));
  pool.create('k2', new Blob(['c']));
  assert.equal(u1, 'blob:mock-1');
  assert.equal(u2, 'blob:mock-2');
  assert.equal(pool.get('k1'), 'blob:mock-2');
  assert.deepEqual(revoked, ['blob:mock-1']);

  pool.revokeAll();
  assert.equal(pool.map.size, 0);
  assert.deepEqual(revoked, ['blob:mock-1', 'blob:mock-2', 'blob:mock-3']);

  const { fxBlobUrlMap, disposeImageCache } = await import('../packages/terminal/core/image-cache.js');
  const { fxQueueLazyEmojiCache, fxLazyCacheQueue, disposeEmojiLoader } = await import('../packages/terminal/core/emoji-loader.js');
  fxBlobUrlMap.set('https://cdn.test/avatar.png', 'blob:avatar-1');
  disposeImageCache();
  assert.equal(fxBlobUrlMap.size, 0);
  assert.ok(revoked.includes('blob:avatar-1'));

  fxQueueLazyEmojiCache('https://cdn.test/e1.png', 'https://cdn.test/e1.png');
  assert.equal(fxLazyCacheQueue.length, 1);
  disposeEmojiLoader();
  assert.equal(fxLazyCacheQueue.length, 0);

  // P2-4: disposed mid-await does not leak Blob URLs into fxBlobUrlMap
  const { uiState } = await import('../packages/terminal/core/state.js');
  const prevRic = globalThis.requestIdleCallback;
  let markFetchHit;
  const fetchHit = new Promise((r) => { markFetchHit = r; });
  globalThis.requestIdleCallback = (cb) => { setTimeout(() => cb({ timeRemaining: () => 50 }), 0); return 1; };
  globalThis.fetch = async () => { uiState.disposed = true; markFetchHit(); return { ok: true, status: 200, blob: async () => new Blob(['x']) }; };
  try {
    fxQueueLazyEmojiCache('https://cdn.test/race.png', 'https://cdn.test/race.png');
    await fetchHit;
    await new Promise((r) => setTimeout(r, 20));
    assert.equal(fxBlobUrlMap.has('https://cdn.test/race.png'), false);
  } finally {
    uiState.disposed = false;
    globalThis.requestIdleCallback = prevRic;
    disposeEmojiLoader();
  }
});

test('idb-kit: 连接池复用、4个原有库名保留、优雅降级与 radio-catalog 连接复用', async () => {
  const { openIdbStore, closeAllIdbStores, TERMINAL_IDB_STORES } = await import(
    '../packages/terminal/core/services/idb-kit.js'
  );
  assert.deepEqual(TERMINAL_IDB_STORES.FEIXUN_IMAGES, { dbName: 'feixunImgCacheDB', version: 1, storeName: 'images' });
  assert.deepEqual(TERMINAL_IDB_STORES.CG_IMAGES, { dbName: 'wuwa_cg_cache', version: 1, storeName: 'imgs' });
  assert.deepEqual(TERMINAL_IDB_STORES.MOMENTS_MEDIA, { dbName: 'feixunMomentsMediaDB', version: 1, storeName: 'media' });
  assert.deepEqual(TERMINAL_IDB_STORES.RADIO_CATALOG, { dbName: 'wuwa_radio_catalog_db', version: 1, storeName: 'catalog' });

  const mockIdb = createMockIndexedDB();
  globalThis.indexedDB = mockIdb;
  const store = openIdbStore(TERMINAL_IDB_STORES.RADIO_CATALOG);
  assert.equal(await store.put('k1', { hello: 1 }), true);
  assert.deepEqual(await store.get('k1'), { hello: 1 });
  assert.deepEqual(await store.getAllKeys(), ['k1']);
  assert.equal(mockIdb.stats.openCount, 1);
  assert.equal(mockIdb.stats.closeCount, 0);

  assert.equal(await store.delete('k1'), true);
  assert.equal(await store.get('k1'), null);
  assert.equal(mockIdb.stats.openCount, 1);

  // radio-catalog + radio-lyrics integration with pooled IDB & ETag
  const { refreshRemoteCatalog, initRadioCatalog } = await import('../packages/terminal/core/radio-catalog.js');
  const { createLyricsManager } = await import('../packages/terminal/core/radio-lyrics.js');
  let etagSeen = '';
  globalThis.fetch = async (url, init) => {
    if (url.includes('r2_manifest.json')) {
      etagSeen = init?.headers?.['If-None-Match'] || '';
      if (etagSeen === '"m1"') return { ok: false, status: 304, headers: new Headers({ etag: '"m1"' }) };
      return { ok: true, status: 200, headers: new Headers({ etag: '"m1"' }), json: async () => ({ schemaVersion: 2, version: '2.0', catalogPath: 'catalog_curated.json' }) };
    }
    if (url.includes('catalog_curated.json')) {
      return { ok: true, status: 200, headers: new Headers({ etag: '"c1"' }), json: async () => ({ schemaVersion: 2, version: '2.0', albums: [{ id: 'alb1', title: 'A1', tracks: [{ id: 't1', title: 'S1', src: 'a.mp3', hasLyrics: true, lyrics: 'a.lrc' }] }] }) };
    }
    return { ok: true, status: 200, text: async () => '[00:01.00]Hello Solaris' };
  };
  await initRadioCatalog({ awaitRemote: true });
  const r2 = await refreshRemoteCatalog();
  assert.equal(r2.reason, 'up_to_date');
  assert.equal(etagSeen, '"m1"');
  assert.equal(mockIdb.stats.openCount, 1);
  assert.equal(mockIdb.stats.closeCount, 0);

  const lrcMgr = createLyricsManager({ resolveUrl: (p) => `https://cdn.test/${p}`, getAlternateUrl: () => '' });
  const lines = await lrcMgr.loadTrackLyrics({ id: 't1', hasLyrics: true, lyrics: 'a.lrc' });
  assert.equal(lines.length, 1);
  assert.equal(lines[0].text, 'Hello Solaris');

  closeAllIdbStores();
  assert.equal(mockIdb.stats.closeCount, 1);

  // Graceful degradation without indexedDB
  globalThis.indexedDB = undefined;
  const fallbackStore = openIdbStore({ dbName: 'missingDB', storeName: 's' });
  assert.equal(await fallbackStore.get('x'), null);
  assert.equal(await fallbackStore.put('x', 'y'), false);
  assert.equal(await fallbackStore.delete('x'), false);
  assert.equal(await fallbackStore.clear(), false);
  assert.deepEqual(await fallbackStore.getAllKeys(), []);
});

test('worldbook-ejs: 单次扫库批量加载 Pro 词条、缓存失效及 availability-store 消除6次串行扫库', async () => {
  let loreReads = 0;
  globalThis.TavernHelper = {
    getCharLorebooks: async () => ({ primary: 'MainWB', additional: ['ExtraWB'] }),
    getLorebookEntries: async (book) => {
      loreReads++;
      if (book === 'MainWB') {
        return [
          { uid: 1, comment: '[Pro] 秧秧', content: '秧秧设定:<%= mvu.flag %>' },
          { uid: 2, comment: '[Pro] 炽霞', content: '炽霞设定' },
          { uid: 3, comment: '[Lite] 白芷', content: '不应被Pro匹配' },
        ];
      }
      return [{ uid: 4, comment: '[Pro] 今汐', content: '今汐设定' }];
    },
  };
  globalThis.EjsTemplate = {
    prepareContext: async () => ({}),
    evalTemplate: async (tpl, ctx) => tpl.replace('<%= mvu.flag %>', String(ctx.mvu?.flag || '')),
  };
  let mvuMsgIdSeen = null;
  globalThis.Mvu = { getMvuData: async (o) => { mvuMsgIdSeen = o?.message_id; return { stat_data: { flag: 'OK' } }; } };

  const { loadProEntriesBatch, invalidateWorldbookCache, prepareEjsContext } = await import(
    '../packages/terminal/core/services/worldbook-ejs.js'
  );
  const res = await loadProEntriesBatch(['秧秧', '炽霞', '白芷', '今汐', '忌炎', '维里奈', '散华'], { limit: 6 });
  assert.equal(loreReads, 2); // 1 scan across 2 books instead of 6*2=12 calls
  assert.equal(mvuMsgIdSeen, -1);
  assert.deepEqual(res.contents, ['秧秧设定:OK', '炽霞设定', '今汐设定']);

  // P2-6: prepareEjsContext falls back via readMvuSnapshot(-1) -> getVariables when Mvu is absent
  globalThis.Mvu = undefined;
  let gvMsgId = null;
  globalThis.getVariables = (o) => { gvMsgId = o?.message_id; return { stat_data: { flag: 'GV' } }; };
  const fbCtx = await prepareEjsContext();
  assert.equal(gvMsgId, -1);
  assert.equal(fbCtx.mvu.flag, 'GV');
  globalThis.Mvu = { getMvuData: async () => ({ stat_data: { flag: 'OK' } }) };

  // TTL cache hit
  await loadProEntriesBatch(['秧秧'], { limit: 6 });
  assert.equal(loreReads, 2);
  invalidateWorldbookCache();
  await loadProEntriesBatch(['秧秧'], { limit: 6 });
  assert.equal(loreReads, 4);

  // availability-store integration: 6 candidates -> 1 batch scan
  invalidateWorldbookCache();
  loreReads = 0;
  let capturedOrderedPrompts = null;
  globalThis.getVariables = (opts) => {
    if (opts?.type === 'chat') {
      return { fx_groups: { group_1: { name: '测试群', members: ['秧秧', '炽霞', '今汐', '忌炎', '散华', '莫特斐'] } }, fx_unavailable_chars: {}, fx_group_screen_cache: {} };
    }
    return opts?.type === 'global' ? { fx_global_config: {} } : { stat_data: { 世界: { 当前时间: '新历624年 3月12日 周三 14:30' }, 角色: {} } };
  };
  globalThis.insertOrAssignVariables = async () => {};
  globalThis.generateRaw = async (cfg) => { capturedOrderedPrompts = cfg.ordered_prompts; return '核对完成。</konatan_planning~>ALL_AVAILABLE'; };
  const { sharedQueue } = await import('../packages/terminal/core/state.js');
  const { processAvailabilityTask } = await import('../packages/terminal/core/availability-store.js');
  const [prevRunning, prevActiveId] = [sharedQueue.isQueueRunning, sharedQueue.activeTaskId];
  sharedQueue.isQueueRunning = true;
  sharedQueue.activeTaskId = 'avail-t1';
  try {
    await processAvailabilityTask({ taskId: 'avail-t1', payload: { groupId: 'group_1', silent: true } });
  } finally {
    sharedQueue.isQueueRunning = prevRunning;
    sharedQueue.activeTaskId = prevActiveId;
  }
  assert.equal(loreReads, 2);
  for (const exp of ['秧秧设定:OK', '炽霞设定', '今汐设定']) assert.ok(capturedOrderedPrompts.some((m) => m?.content === exp));
});

test('radio-config.js 保留 autoBgmVocalPref 并统一间隔边界 1..20；radio-utils.js escapeHtml 转义单引号', async () => {
  const { RADIO_AUTO_BGM_INTERVAL_MIN, RADIO_AUTO_BGM_INTERVAL_MAX, getRadioConfig, updateRadioConfig, subscribeRadioConfig, resetRadioConfigCacheForTest } =
    await import('../packages/terminal/core/radio-config.js');
  const { escapeHtml, fetchWithTimeout } = await import('../packages/terminal/core/radio-utils.js');

  assert.equal(RADIO_AUTO_BGM_INTERVAL_MIN, 1);
  assert.equal(RADIO_AUTO_BGM_INTERVAL_MAX, 20);
  assert.equal(getRadioConfig().autoBgmVocalPref, 'auto');

  const events = [];
  const unsub = subscribeRadioConfig((next) => events.push(next.autoBgmVocalPref));
  const updated = updateRadioConfig({ autoBgmVocalPref: 'instrumental', autoBgmInterval: 99 });
  assert.equal(updated.autoBgmVocalPref, 'instrumental');
  assert.equal(updated.autoBgmInterval, 20);
  assert.deepEqual(events, ['instrumental']);

  resetRadioConfigCacheForTest();
  const reloaded = getRadioConfig();
  assert.equal(reloaded.autoBgmVocalPref, 'instrumental');
  assert.equal(reloaded.autoBgmInterval, 20);

  const lowClamp = updateRadioConfig({ autoBgmInterval: 0, autoBgmVocalPref: 'invalid' });
  assert.equal(lowClamp.autoBgmInterval, 1);
  assert.equal(lowClamp.autoBgmVocalPref, 'auto');
  unsub();

  assert.equal(escapeHtml(`<a href="x" title='y'>&`), '&lt;a href=&quot;x&quot; title=&#39;y&#39;&gt;&amp;');
  assert.equal(typeof fetchWithTimeout, 'function');
});
