import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchBlob } from '../packages/terminal/core/services/http-cache.js';
import { bindGithubImageRetry } from '../packages/terminal/ui/kit/github-image-retry.js';
import { fxQueueLazyEmojiCache, fxLazyCacheQueue, disposeEmojiLoader, prepareGithubImageSource, fxEmojiImgErrorHandler } from '../packages/terminal/core/emoji-loader.js';
import { fxFetchAndCacheImage, fxBlobUrlMap } from '../packages/terminal/core/image-cache.js';

const source = 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/TerminalIcons/reliability.webp';

test('图片首请求服从缓存选路，普通 Blob 下载保留原地址顺序', async () => {
  const previous = globalThis.localStorage;
  globalThis.localStorage = { getItem: (key) => key === 'wuwa.asset.routes.v1' ? JSON.stringify({
    at: Date.now(), names: ['gh-proxy', 'gitproxy', 'ghfast', 'testingcf', 'jsdmirror', 'raw'],
  }) : null };
  try {
    const requests = [];
    const fetchFn = async (url) => { requests.push(url); return new Response('image'); };
    await fetchBlob(source, { preferAssetRouting: true, fetchFn, dedupe: false });
    assert.match(requests[0], /^https:\/\/gh-proxy\.com\//);
    await fetchBlob(source, { mirrors: ['https://example.test/backup'], fetchFn, dedupe: false });
    assert.equal(requests[1], source);
  } finally { globalThis.localStorage = previous; }
});

test('整轮预算耗尽后不继续请求下一镜像', async () => {
  const previousNow = Date.now;
  let clock = 100, requests = 0;
  Date.now = () => clock;
  try {
    await assert.rejects(fetchBlob('https://example.test/a', {
      totalTimeoutMs: 30, timeoutMs: 1000, mirrors: ['https://example.test/b'], dedupe: false,
      fetchFn: async () => { requests++; clock += 31; throw new Error('connection reset'); },
    }), /connection reset/);
    assert.equal(requests, 1);
  } finally { Date.now = previousNow; }
});

function fakeTimers() {
  const previousSet = globalThis.setTimeout, previousClear = globalThis.clearTimeout;
  const tasks = new Map(); let seq = 0;
  globalThis.setTimeout = (fn, ms) => { tasks.set(++seq, { fn, ms }); return seq; };
  globalThis.clearTimeout = (id) => tasks.delete(id);
  return { tasks, async run(ms) {
    const entry = [...tasks].find(([, task]) => task.ms === ms);
    assert.ok(entry, `missing timer ${ms}`);
    tasks.delete(entry[0]); await entry[1].fn();
  }, close() { globalThis.setTimeout = previousSet; globalThis.clearTimeout = previousClear; } };
}

test('测速缓存顺序在重试间改变，不改变该图片已固定的候选链', async () => {
  const timer = fakeTimers(), previousStorage = globalThis.localStorage;
  let names = ['gh-proxy', 'gitproxy', 'ghfast', 'testingcf', 'jsdmirror', 'raw'];
  globalThis.localStorage = { getItem: (key) => key === 'wuwa.asset.routes.v1' ? JSON.stringify({ at: Date.now(), names }) : null };
  const img = { tagName: 'IMG', src: source, dataset: {}, complete: false, naturalWidth: 0,
    isConnected: true, style: {}, classList: { add() {}, remove() {} },
    getAttribute(key) { return key === 'src' ? this.src : null; },
  };
  try {
    prepareGithubImageSource(img);
    assert.equal(img.src, source); // 不打断已经开始的请求。
    names = ['gitproxy', 'ghfast', 'gh-proxy', 'testingcf', 'jsdmirror', 'raw'];
    img.complete = true;
    fxEmojiImgErrorHandler(img);
    let task = [...timer.tasks][0]; timer.tasks.delete(task[0]); await task[1].fn();
    assert.match(img.src, /^https:\/\/gh-proxy\.com\//);
    names = ['ghfast', 'gh-proxy', 'gitproxy', 'testingcf', 'jsdmirror', 'raw'];
    fxEmojiImgErrorHandler(img);
    task = [...timer.tasks][0]; timer.tasks.delete(task[0]); await task[1].fn();
    assert.match(img.src, /^https:\/\/api\.gitproxy\.dev\//);
  } finally { disposeEmojiLoader(); timer.close(); globalThis.localStorage = previousStorage; }
});

test('懒加载图仅在进入视口后启动超时保护，卸载时清理观察器', async () => {
  const timer = fakeTimers(); let intersect, disconnected = false;
  const img = { tagName: 'IMG', src: source, dataset: {}, loading: 'lazy', complete: false,
    naturalWidth: 0, isConnected: true, classList: { add() {}, remove() {} },
    getAttribute(key) { return key === 'src' ? this.src : null; }, style: {},
  };
  const panel = { querySelectorAll: () => [img], addEventListener() {}, removeEventListener() {},
    ownerDocument: { defaultView: { IntersectionObserver: class {
      constructor(fn) { intersect = fn; } observe() {} unobserve() {} disconnect() { disconnected = true; }
    } } },
  };
  const close = bindGithubImageRetry(panel);
  try {
    assert.equal(timer.tasks.size, 0);
    intersect([{ target: img, isIntersecting: true }]);
    assert.equal([...timer.tasks.values()][0].ms, 12000);
    await timer.run(12000);
    assert.equal(img.dataset.fxRetry, '1');
  } finally { close(); disposeEmojiLoader(); timer.close(); }
  assert.equal(disconnected, true);
});

test('头像下载拒绝 HTTP 200 HTML，不把错误页面写入缓存', async () => {
  const previousFetch = globalThis.fetch;
  const url = 'https://example.test/html-as-avatar.webp';
  globalThis.fetch = async () => new Response('<html>denied</html>', { headers: { 'Content-Type': 'text/html' } });
  try {
    assert.equal(await fxFetchAndCacheImage(url), url);
    assert.equal(fxBlobUrlMap.has(url), false);
  } finally { globalThis.fetch = previousFetch; }
});

test('表情后台缓存失败后冷却，冷却结束可再次排队', async () => {
  disposeEmojiLoader();
  const timer = fakeTimers(), previousFetch = globalThis.fetch, previousNow = Date.now;
  let clock = 100000;
  Date.now = () => clock;
  globalThis.fetch = async () => { throw new Error('offline'); };
  const url = 'https://example.test/cooldown.webp';
  try {
    fxQueueLazyEmojiCache(url, url);
    assert.equal(fxLazyCacheQueue.length, 1);
    await timer.run(900); await timer.run(180);
    await new Promise((resolve) => setImmediate(resolve));
    assert.equal(fxLazyCacheQueue.length, 0);
    fxQueueLazyEmojiCache(url, url);
    assert.equal(fxLazyCacheQueue.length, 0);
    clock += 30001;
    fxQueueLazyEmojiCache(url, url);
    assert.equal(fxLazyCacheQueue.length, 1);
  } finally { disposeEmojiLoader(); timer.close(); globalThis.fetch = previousFetch; Date.now = previousNow; }
});

function memoryIndexedDb(values) {
  const request = (action) => {
    const events = new Map();
    const req = { addEventListener: (name, fn) => events.set(name, fn) };
    queueMicrotask(() => { req.result = action(); events.get('success')?.({ target: req }); });
    return req;
  };
  const db = { objectStoreNames: { contains: () => true }, addEventListener() {}, close() {},
    transaction() {
      const events = new Map();
      const op = (fn) => request(() => {
        const result = fn(); queueMicrotask(() => events.get('complete')?.()); return result;
      });
      return { addEventListener: (name, fn) => events.set(name, fn), objectStore: () => ({
        get: (key) => op(() => values.get(key)), getAllKeys: () => op(() => [...values.keys()]),
        put: (value, key) => op(() => values.set(key, value)), delete: (key) => op(() => values.delete(key)),
        clear: () => op(() => values.clear()),
      }) };
    },
  };
  return { open: () => request(() => db) };
}

test('批量预加载发现坏 IndexedDB 头像后，本轮删除并重新下载再应用', async () => {
  const cache = await import('../packages/terminal/core/image-cache.js');
  const { FEIXUN_DB } = await import('../packages/terminal/data/feixun-db.js');
  const { closeAllIdbStores } = await import('../packages/terminal/core/services/idb-kit.js');
  const previousIdb = globalThis.indexedDB, previousFetch = globalThis.fetch, previousImage = globalThis.Image;
  const previousCreate = URL.createObjectURL, previousRevoke = URL.revokeObjectURL;
  const values = new Map(cache.fxAllImageUrls.map((url) => [url, new Blob(['valid'], { type: 'image/webp' })]));
  const [name, target] = Object.entries(cache.fxOrigAvatarUrls)[0];
  values.set(target, new Blob(['<html>denied</html>'], { type: 'text/html' }));
  const localBlobs = new Map(); let sequence = 0, fetched = 0;
  cache.disposeImageCache(); closeAllIdbStores();
  globalThis.indexedDB = memoryIndexedDb(values);
  URL.createObjectURL = (blob) => { const url = `blob:preload-${++sequence}`; localBlobs.set(url, blob); return url; };
  URL.revokeObjectURL = () => {};
  globalThis.Image = class {
    constructor() { this.events = new Map(); this.naturalWidth = this.naturalHeight = 1; }
    addEventListener(name, fn) { this.events.set(name, fn); }
    removeEventListener(name) { this.events.delete(name); }
    set src(url) { if (url) queueMicrotask(() => this.events.get(localBlobs.get(url)?.type === 'text/html' ? 'error' : 'load')?.()); }
  };
  globalThis.fetch = async () => { fetched++; return new Response('recovered', { headers: { 'Content-Type': 'image/webp' } }); };
  try {
    await cache.fxPreloadImages(true);
    assert.equal(fetched, 1);
    assert.equal(values.get(target).type, 'image/webp');
    assert.equal(await values.get(target).text(), 'recovered');
    assert.equal(localBlobs.get(FEIXUN_DB.characters[name].avatar)?.type, 'image/webp');
  } finally {
    cache.disposeImageCache(); closeAllIdbStores();
    globalThis.indexedDB = previousIdb; globalThis.fetch = previousFetch; globalThis.Image = previousImage;
    URL.createObjectURL = previousCreate; URL.revokeObjectURL = previousRevoke;
  }
});

test('后台预取优先列表头像，连续失败后冷却，手动刷新可立即重试', async () => {
  const cache = await import('../packages/terminal/core/image-cache.js');
  const { closeAllIdbStores } = await import('../packages/terminal/core/services/idb-kit.js');
  const previousIdb = globalThis.indexedDB, previousFetch = globalThis.fetch;
  const urls = [...cache.fxAllImageUrls];
  const sample = Array.from({ length: 32 }, (_, i) => 'https://example.test/avatar-' + i + '.webp');
  const attempts = [];
  cache.disposeImageCache(); closeAllIdbStores();
  cache.fxAllImageUrls.splice(0, urls.length, ...sample);
  globalThis.indexedDB = memoryIndexedDb(new Map());
  globalThis.fetch = async url => { attempts.push(url); throw new Error('offline'); };
  try {
    await cache.fxPreloadImages(false, [sample[30], 'https://example.test/unknown']);
    assert.equal(attempts[0], sample[30]);
    const count = attempts.length;
    assert.ok(count >= 5 && count <= 9, '停止新增任务，允许并发中的请求收尾');
    await cache.fxPreloadImages();
    assert.equal(attempts.length, count);
    await cache.fxPreloadImages(true);
    assert.ok(attempts.length > count);
  } finally {
    cache.disposeImageCache(); closeAllIdbStores();
    cache.fxAllImageUrls.splice(0, sample.length, ...urls);
    globalThis.indexedDB = previousIdb; globalThis.fetch = previousFetch;
  }
});
