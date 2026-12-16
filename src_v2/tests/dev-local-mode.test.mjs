import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { ALLOWED_GLOBAL_KEYS, ALLOWED_GLOBAL_KEY_SET } from '../shared/contracts/registry.js';
import { STORAGE_KEYS } from '../packages/sync-hub/data/constants.js';
import { bootSyncHub, resolveLocalDevConfig } from '../packages/sync-hub/index.js';
import { createPrefsHandoffManager } from '../packages/sync-hub/core/prefs-handoff.js';
import { fetchPresetsCatalog, handleLaunchPresetOpening } from '../packages/regex-opening/ui/presets-gallery.js';
import { applyLocalDevCoverImage, triggerWorldbookRetry } from '../packages/regex-cover/index.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SYNC_HUB_ENTRY = path.resolve(__dirname, '../packages/sync-hub/index.js');

function saveGlobals(keys) {
  return new Map(keys.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
}

function restoreGlobals(saved) {
  for (const [key, descriptor] of saved) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else delete globalThis[key];
  }
}

test('registry.js registers WUWA_LOCAL_DEV_MODE and WUWA_LOCAL_OPENING', () => {
  assert.equal(ALLOWED_GLOBAL_KEYS.WUWA_LOCAL_DEV_MODE, '__WUWA_LOCAL_DEV_MODE__');
  assert.equal(ALLOWED_GLOBAL_KEYS.WUWA_LOCAL_OPENING, '__WUWA_LOCAL_OPENING__');
  assert.equal(ALLOWED_GLOBAL_KEY_SET.has('__WUWA_LOCAL_DEV_MODE__'), true);
  assert.equal(ALLOWED_GLOBAL_KEY_SET.has('__WUWA_LOCAL_OPENING__'), true);
});

test('presets-gallery hits __WUWA_LOCAL_OPENING__ with zero R2 fetches and falls back cleanly in prod', async () => {
  const saved = saveGlobals([
    '__WUWA_LOCAL_OPENING__',
    'fetch',
    'setChatMessages',
    'getChatMessages',
    'document',
    'toastr',
  ]);
  const fetchUrls = [];
  const writtenBatches = [];
  const sampleBody = '这是一段足够长度的本地测试预设开场白文本内容，用于验证直接命中本地缓存而不触发任何远端 R2 请求。'.repeat(2);
  const remoteBody = '这是一段足够长度的远端 R2 预设开场白文本内容，用于验证正式卡在未注入本地测试数据时正常回退。'.repeat(2);
  const localPayload = {
    version: 'dev-1',
    builtAt: '2026-12-16T00:00:00Z',
    hallHtml: '<div>hall</div>',
    presetsCatalog: [
      { id: 'local-1', character: '守岸人', region: '黑海岸', title: '本地测试开局', summary: '本地', file: 'preset-local.txt' },
    ],
    presetsByFile: { 'preset-local.txt': sampleBody },
  };
  const makeBtn = (presetId) => {
    const attrs = new Map([['data-preset-id', presetId]]);
    return {
      textContent: '选择此开场白',
      getAttribute: (k) => attrs.get(k) ?? null,
      setAttribute: (k, v) => attrs.set(k, v),
      removeAttribute: (k) => attrs.delete(k),
    };
  };
  try {
    globalThis.document = { getElementById: () => null };
    globalThis.toastr = { info() {}, success() {}, warning() {}, error() {} };
    globalThis.getChatMessages = () => [{ swipes: ['cover', 'hall'], swipes_data: [{}, {}] }];
    globalThis.setChatMessages = async (payload) => { writtenBatches.push(payload); };
    globalThis.fetch = async (url) => {
      fetchUrls.push(String(url));
      if (String(url).includes('presets-manifest.json')) {
        return new Response(JSON.stringify({
          items: [{ id: 'r2-1', character: '长离', region: '瑝珑', title: 'R2开局', summary: '远端', file: 'preset-r2.txt' }],
        }));
      }
      return new Response(remoteBody);
    };

    // 1. Local dev hit: 0 fetches, cloned catalog copy
    globalThis.__WUWA_LOCAL_OPENING__ = localPayload;
    const localItems = await fetchPresetsCatalog();
    assert.equal(fetchUrls.length, 0);
    assert.equal(localItems.length, 1);
    assert.equal(localItems[0].id, 'local-1');
    localItems[0].title = 'mutated';
    assert.equal(localPayload.presetsCatalog[0].title, '本地测试开局');

    await handleLaunchPresetOpening(makeBtn('local-1'));
    assert.equal(fetchUrls.length, 0);
    assert.equal(writtenBatches.length, 1);
    assert.match(writtenBatches[0][0].swipes[2], /本地测试预设开场白/);

    // 2. Prod fallback when __WUWA_LOCAL_OPENING__ is undefined
    delete globalThis.__WUWA_LOCAL_OPENING__;
    const prodItems = await fetchPresetsCatalog();
    assert.equal(prodItems[0].id, 'r2-1');
    assert.equal(fetchUrls.length, 1);
    assert.match(fetchUrls[0], /presets-manifest\.json/);

    await handleLaunchPresetOpening(makeBtn('r2-1'));
    assert.equal(fetchUrls.length, 2);
    assert.match(fetchUrls[1], /preset-r2\.txt$/);
    assert.equal(writtenBatches.length, 2);
    assert.match(writtenBatches[1][0].swipes[2], /远端 R2 预设开场白/);
  } finally {
    restoreGlobals(saved);
  }
});

test('sync-hub dev mode guards R2/localStorage, renders local changelog, and cleans globals on teardown', async () => {
  const saved = saveGlobals([
    '__WUWA_V2_RUNTIME__',
    '__WUWA_V2_SYNC_HUB__',
    '__WUWA_LOCAL_DEV_MODE__',
    '__WUWA_LOCAL_OPENING__',
    'localStorage',
    'fetch',
    'toastr',
    'callGenericPopup',
    'dispatchEvent',
    'appendInexistentScriptButtons',
    'getButtonEvent',
  ]);
  const storageMap = new Map([[STORAGE_KEYS.AUTO_UPDATE_DISABLED, '']]);
  const toasts = [];
  const popups = [];
  const dispatched = [];
  let fetchCount = 0;

  try {
    // Direct Node call without esbuild defines must not throw ReferenceError
    const defaultCfg = resolveLocalDevConfig();
    assert.deepEqual(defaultCfg, { isLocalDevMode: false, openingPayload: null, embeddedChangelog: '' });

    globalThis.localStorage = {
      getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
      setItem: (k, v) => { storageMap.set(k, String(v)); },
      removeItem: (k) => { storageMap.delete(k); },
    };
    globalThis.fetch = async () => { fetchCount++; throw new Error('must not fetch in local dev mode'); };
    globalThis.toastr = Object.fromEntries(
      ['info', 'success', 'warning', 'error'].map((lvl) => [lvl, (msg) => toasts.push({ lvl, msg })])
    );
    globalThis.callGenericPopup = async (html) => { popups.push(html); return 1; };
    globalThis.dispatchEvent = (ev) => { dispatched.push(ev); return true; };

    const openingPayload = {
      version: 'dev-20261216',
      builtAt: '2026-12-16T09:00:00Z',
      hallHtml: '<div>local hall</div>',
      presetsCatalog: [],
      presetsByFile: {},
    };
    await bootSyncHub({
      devConfig: {
        isLocalDevMode: true,
        openingPayload,
        changelog: '## 2026-12-16\n### 测试\n- 本地更新日志条目',
      },
    });

    assert.equal(globalThis.__WUWA_LOCAL_DEV_MODE__, true);
    assert.equal(globalThis.__WUWA_LOCAL_OPENING__, openingPayload);
    const updatedEv = dispatched.find((ev) => ev?.type === 'wuwa:local-opening-updated');
    assert.ok(updatedEv, 'expected wuwa:local-opening-updated event');
    assert.equal(updatedEv.detail?.version, 'dev-20261216');

    const hub = globalThis.__WUWA_V2_SYNC_HUB__;
    assert.ok(hub);
    assert.equal(hub.isLocalDevMode, true);
    assert.equal(hub.isAutoUpdateEnabled(), false);

    // No-op preference setters must never touch prod localStorage
    const beforeStorage = new Map(storageMap);
    hub.setAutoUpdateEnabled(true);
    hub.setAutoUpdateEnabled(false);
    hub.setAutoChangelogEnabled(true);
    hub.setAutoChangelogEnabled(false);
    assert.deepEqual([...storageMap.entries()], [...beforeStorage.entries()]);

    // Auto & manual sync check short-circuit with 0 fetches
    const autoRes = await hub.runSyncCheck({ manual: false });
    assert.deepEqual(autoRes, { skippedReason: 'local-dev-mode', updatedItems: [] });
    assert.equal(toasts.length, 0);

    const manualRes = await hub.runSyncCheck({ manual: true });
    assert.deepEqual(manualRes, { skippedReason: 'local-dev-mode', updatedItems: [] });
    assert.equal(toasts.length, 1);
    assert.equal(toasts[0].lvl, 'info');
    assert.equal(toasts[0].msg, '当前为本地测试模式，已跳过云端更新');

    // Changelog viewer renders embedded changelog locally without fetch or localStorage mutation
    await hub.openChangelogViewer();
    assert.equal(popups.length, 1);
    assert.match(popups[0], /本地更新日志条目/);
    assert.deepEqual([...storageMap.entries()], [...beforeStorage.entries()]);

    // Empty changelog fallback copy
    const emptyPrefs = createPrefsHandoffManager({ isLocalDevMode: true, devChangelog: '' });
    await emptyPrefs.openChangelogViewer(() => false);
    assert.equal(popups.length, 2);
    assert.match(popups[1], /本地测试模式下暂无更新日志/);

    assert.equal(fetchCount, 0);

    // Teardown cleans dev globals cleanly (zero cross-card leakage)
    await globalThis.__WUWA_V2_RUNTIME__['sync-hub'].teardown();
    assert.equal('__WUWA_LOCAL_DEV_MODE__' in globalThis, false);
    assert.equal('__WUWA_LOCAL_OPENING__' in globalThis, false);
    assert.equal('__WUWA_V2_SYNC_HUB__' in globalThis, false);
  } finally {
    try { await globalThis.__WUWA_V2_RUNTIME__?.['sync-hub']?.teardown?.(); } catch { /* ignore */ }
    restoreGlobals(saved);
  }
});

test('sync-hub esbuild compile-time dev defines bundle cleanly', async () => {
  const result = await esbuild.build({
    entryPoints: [SYNC_HUB_ENTRY],
    bundle: true,
    write: false,
    format: 'iife',
    platform: 'browser',
    define: {
      __WUWA_DEV_LOCAL_MODE__: 'true',
      __WUWA_DEV_OPENING_PAYLOAD__: JSON.stringify({
        version: 'dev-build',
        builtAt: '2026-12-16',
        hallHtml: '<div>ok</div>',
        presetsCatalog: [],
        presetsByFile: {},
      }),
      __WUWA_DEV_CHANGELOG__: JSON.stringify('## 2026-12-16\n- dev'),
    },
  });
  assert.equal(result.errors.length, 0);
  const bundled = result.outputFiles[0].text;
  assert.match(bundled, /dev-build/);
  assert.match(bundled, /wuwa:local-opening-updated/);
});

test('regex-cover skips cloud worldbook retry in dev mode and resolves local character avatar', () => {
  const saved = saveGlobals([
    '__WUWA_LOCAL_DEV_MODE__',
    '__WUWA_V2_SYNC_HUB__',
    'SillyTavern',
    'this_chid',
    'document',
  ]);
  let syncCalls = 0;
  try {
    globalThis.document = { getElementById: () => null };
    globalThis.__WUWA_V2_SYNC_HUB__ = {
      isLocalDevMode: false,
      runSyncCheck: () => { syncCalls++; },
    };

    // Dev flag via __WUWA_LOCAL_DEV_MODE__ blocks cloud sync
    globalThis.__WUWA_LOCAL_DEV_MODE__ = true;
    assert.equal(triggerWorldbookRetry(), false);
    assert.equal(syncCalls, 0);

    // Dev flag via hub.isLocalDevMode blocks cloud sync
    delete globalThis.__WUWA_LOCAL_DEV_MODE__;
    globalThis.__WUWA_V2_SYNC_HUB__.isLocalDevMode = true;
    assert.equal(triggerWorldbookRetry(), false);
    assert.equal(syncCalls, 0);

    // Prod mode triggers cloud sync normally
    globalThis.__WUWA_V2_SYNC_HUB__.isLocalDevMode = false;
    assert.equal(triggerWorldbookRetry(), true);
    assert.equal(syncCalls, 1);

    // Cover image local avatar resolution
    const fallbackSrc = 'https://wuwaimages.dpdns.org/v2-beta/opening/cover.png';
    const imgProd = { src: fallbackSrc };
    const hostProd = {
      __WUWA_LOCAL_DEV_MODE__: false,
      SillyTavern: { getContext: () => ({ characters: [{ avatar: 'WuWa Dev.png' }], characterId: 0 }) },
    };
    assert.equal(applyLocalDevCoverImage(imgProd, hostProd), false);
    assert.equal(imgProd.src, fallbackSrc);

    const imgDev = { src: fallbackSrc };
    const hostDev = {
      __WUWA_LOCAL_DEV_MODE__: true,
      SillyTavern: { getContext: () => ({ characters: [{ avatar: 'WuWa Dev 01.png' }], this_chid: 0 }) },
    };
    assert.equal(applyLocalDevCoverImage(imgDev, hostDev), true);
    assert.equal(imgDev.src, '/characters/WuWa%20Dev%2001.png');

    // Missing avatar keeps fallback
    const imgMissing = { src: fallbackSrc };
    const hostMissing = {
      __WUWA_LOCAL_DEV_MODE__: true,
      SillyTavern: { getContext: () => ({ characters: [{}], characterId: 0 }) },
    };
    assert.equal(applyLocalDevCoverImage(imgMissing, hostMissing), false);
    assert.equal(imgMissing.src, fallbackSrc);
  } finally {
    restoreGlobals(saved);
  }
});
