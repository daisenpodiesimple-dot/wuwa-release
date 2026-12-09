import { bindGithubImageRetry } from '../packages/terminal/ui/kit/github-image-retry.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildJsDelivrMirrors, fetchBlob } from '../packages/terminal/core/services/http-cache.js';
import { fxEmojiImgErrorHandler, fxEmojiImgLoadHandler, fxEmojiManualRetry, disposeEmojiLoader } from '../packages/terminal/core/emoji-loader.js';

const source = 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/TerminalIcons/example.webp';

test('父窗口 Blob 与脚本窗口构造器不同时，皮肤验证和缓存仍返回有效 URL', async () => {
  const cache = await import('../packages/terminal/core/image-cache.js');
  const { resolveSkinAssetUrl } = await import('../packages/terminal/ui/chat-appearance.js');
  const NativeBlob = globalThis.Blob, previousWindow = globalThis.window;
  const url = 'https://example.test/cross-window.webp';
  const host = { Blob: NativeBlob, URL, document: {},
    fetch: async () => ({ ok: true, status: 200,
      blob: async () => new NativeBlob(['x'.repeat(100)], { type: 'image/webp' }) }),
    Image: class {
      constructor() { this.events = new Map(); }
      addEventListener(name, fn) { this.events.set(name, fn); }
      removeEventListener(name) { this.events.delete(name); }
      set src(value) { queueMicrotask(() => this.events.get(typeof value === 'string' && value.startsWith('blob:') ? 'load' : 'error')?.()); }
    },
  };
  host.parent = host;
  globalThis.window = { parent: host };
  globalThis.Blob = class ScriptWindowBlob {};
  try {
    const blob = new NativeBlob(['valid'], { type: 'image/webp' });
    assert.equal(blob instanceof globalThis.Blob, false);
    const temporary = cache.fxDataUrlToBlobUrl(blob);
    assert.equal(typeof temporary, 'string');
    assert.match(temporary, /^blob:/);
    URL.revokeObjectURL(temporary);
    const resolved = await resolveSkinAssetUrl(url);
    assert.match(resolved, /^blob:/);
    assert.equal(await resolveSkinAssetUrl(url), resolved);
    assert.equal(await cache.fxGetCachedImage(url), resolved);
  } finally {
    await cache.fxDeleteCachedImage(url);
    globalThis.Blob = NativeBlob;
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
  }
});

test('终端代理链包含独立 GitHub 代理并以官方 Raw 兜底', () => {
  const urls = buildJsDelivrMirrors(source);
  assert.ok(urls.some((url) => url.startsWith('https://gh-proxy.com/')));
  assert.ok(urls.some((url) => url.startsWith('https://ghfast.top/')));
  assert.match(urls.at(-1), /^https:\/\/raw\.githubusercontent\.com\//);
  assert.ok(!urls.includes(source));
  assert.deepEqual(buildJsDelivrMirrors('https://example.com/picture.webp'), []);
});

test('200 HTML 及损坏图片验证失败后仍继续下一镜像', async () => {
  const calls = [];
  const result = await fetchBlob('https://example.test/a', {
    mirrors: ['https://example.test/b', 'https://example.test/c'], dedupe: false,
    fetchFn: async (url) => {
      calls.push(url);
      return new Response(url.endsWith('/a') ? '<html>error</html>' : url.endsWith('/b') ? 'broken' : 'good', { headers: { 'Content-Type': url.endsWith('/a') ? 'text/html' : 'image/webp' } });
    },
    validateBlob: async (blob) => {
      if (blob.type !== 'image/webp' || await blob.text() !== 'good') throw new Error('invalid_image');
    },
  });
  assert.equal(await result.text(), 'good');
  assert.equal(calls.length, 3);
});

test('调用方取消后不再尝试其他镜像', async () => {
  const controller = new AbortController(); let calls = 0;
  await assert.rejects(fetchBlob('https://example.test/a', {
    mirrors: ['https://example.test/b'], signal: controller.signal,
    fetchFn: async () => { calls++; controller.abort(); throw new Error('network'); },
  }));
  assert.equal(calls, 1);
});

test('重复错误事件只安排一次换源，旧请求成功后取消待执行换源', () => {
  const originalSet = globalThis.setTimeout; const originalClear = globalThis.clearTimeout;
  const tasks = new Map(); let seq = 0;
  globalThis.setTimeout = (fn) => { tasks.set(++seq, fn); return seq; };
  globalThis.clearTimeout = (id) => tasks.delete(id);
  const img = { dataset: {}, src: source, title: '', style: {}, isConnected: true,
    classList: { add() {}, remove() {} }, getAttribute: () => source };
  try {
    fxEmojiImgErrorHandler(img); fxEmojiImgErrorHandler(img);
    assert.equal(tasks.size, 1);
    assert.equal(img.dataset.fxRetry, '1');
    fxEmojiImgLoadHandler(img);
    // load handler also schedules the existing idle cache; pending retry was removed.
    assert.equal(img.dataset.fxBroken, '0');
    assert.ok(!tasks.has(1));
    img.dataset.fxBroken = '1';
    assert.equal(fxEmojiManualRetry(img), true);
    assert.equal(img.src, source);
    assert.equal(img.dataset.fxRetry, '0');
  } finally { disposeEmojiLoader(); globalThis.setTimeout = originalSet; globalThis.clearTimeout = originalClear; }
});

function imageGuardFixture(loading = 'eager') {
  const originalSet = globalThis.setTimeout, originalClear = globalThis.clearTimeout;
  const tasks = new Map(), listeners = new Map(); let seq = 0, mutation;
  globalThis.setTimeout = (fn) => { tasks.set(++seq, fn); return seq; };
  globalThis.clearTimeout = (id) => tasks.delete(id);
  let src = source;
  const img = { tagName: 'IMG', dataset: {}, loading, complete: false, naturalWidth: 0,
    title: '', style: {}, isConnected: true, classList: { add() {}, remove() {} },
    getAttribute: (key) => key === 'src' ? src : null,
    get src() { return src; }, set src(value) { src = value; },
  };
  const panel = { querySelectorAll: () => [img], contains: () => true,
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: (name) => listeners.delete(name),
    ownerDocument: { defaultView: { MutationObserver: class {
      constructor(fn) { mutation = fn; } observe() {} disconnect() {}
    } } },
  };
  const close = bindGithubImageRetry(panel);
  return { img, tasks, listeners, mutate: () => mutation([{ type: 'attributes', target: img }]),
    close: () => { close(); disposeEmojiLoader(); globalThis.setTimeout = originalSet; globalThis.clearTimeout = originalClear; } };
}

test('复用 img 从 A 切到 B 时取消 A 重试，迟到错误不会覆盖 B，B 失败只请求 B', () => {
  const f = imageGuardFixture();
  try {
    f.img.complete = true;
    f.listeners.get('error')({ target: f.img });
    const obsolete = [...f.tasks.values()][0];
    const second = source.replace('example.webp', 'second.webp');
    f.img.src = second; f.img.complete = false; f.mutate();
    assert.equal(f.img.dataset.origSrc, second);
    assert.equal(f.img.dataset.fxRetry, '0');
    obsolete();
    assert.equal(f.img.src, second);
    f.listeners.get('error')({ target: f.img });
    assert.equal(f.img.dataset.fxRetry, '0');
    assert.equal(f.tasks.size, 1); // 新图 watchdog 保留。
    f.img.complete = true;
    f.listeners.get('error')({ target: f.img });
    const retry = [...f.tasks.values()][0]; retry();
    assert.match(f.img.src, /second\.webp/);
    assert.doesNotMatch(f.img.src, /example\.webp/);
    assert.equal(f.img.dataset.origSrc, second);
  } finally { f.close(); }
});

test('原生 lazy 图片屏外等待不启动 watchdog，但实际 error 仍会换源', () => {
  const f = imageGuardFixture('lazy');
  try {
    assert.equal(f.tasks.size, 0);
    assert.equal(f.img.dataset.fxRetry, undefined);
    f.img.complete = true;
    f.listeners.get('error')({ target: f.img });
    assert.equal(f.tasks.size, 1);
    assert.equal(f.img.dataset.fxRetry, '1');
  } finally { f.close(); }
});

test('失效 Blob 或损坏内存缓存会逐键淘汰，重新加载从代理恢复且保留其他缓存', async () => {
  const { resolveSkinAssetUrl } = await import('../packages/terminal/ui/chat-appearance.js');
  const { fxBlobUrlMap, fxImgMemCache, fxDeleteCachedImage } = await import('../packages/terminal/core/image-cache.js');
  const previousImage = globalThis.Image, previousFetch = globalThis.fetch;
  const unrelated = source.replace('example.webp', 'unrelated.webp');
  let fetches = 0;
  globalThis.Image = class {
    constructor() { this.events = new Map(); }
    addEventListener(name, fn) { this.events.set(name, fn); }
    removeEventListener(name) { this.events.delete(name); }
    set src(value) { queueMicrotask(() => this.events.get(value.includes('revoked') || value.includes('broken') ? 'error' : 'load')?.()); }
  };
  globalThis.fetch = async () => {
    fetches++;
    return new Response('x'.repeat(100), { headers: { 'Content-Type': 'image/webp' } });
  };
  fxImgMemCache.set(unrelated, 'blob:other-valid');
  try {
    fxBlobUrlMap.set(source, 'blob:revoked');
    const restored = await resolveSkinAssetUrl(source);
    assert.ok(restored.startsWith('blob:'));
    assert.notEqual(restored, 'blob:revoked');
    assert.equal(fetches, 1);
    assert.equal(fxImgMemCache.get(unrelated), 'blob:other-valid');
    await fxDeleteCachedImage(source);
    fxImgMemCache.set(source, 'data:image/webp;base64,broken');
    const retried = await resolveSkinAssetUrl(source);
    assert.ok(retried.startsWith('blob:'));
    assert.equal(fetches, 2);
    assert.equal(fxImgMemCache.get(unrelated), 'blob:other-valid');
  } finally {
    await fxDeleteCachedImage(source); fxImgMemCache.delete(unrelated);
    globalThis.Image = previousImage; globalThis.fetch = previousFetch;
  }
});

for (const operation of ['clear', 'dispose']) {
  test(`${operation} 后迟到的皮肤网络响应不会复活图片缓存`, async () => {
    const { resolveSkinAssetUrl } = await import('../packages/terminal/ui/chat-appearance.js');
    const cache = await import('../packages/terminal/core/image-cache.js');
    const previousFetch = globalThis.fetch;
    const url = source.replace('example.webp', `late-${operation}.webp`);
    let release;
    globalThis.fetch = () => new Promise((resolve) => { release = resolve; });
    try {
      const pending = resolveSkinAssetUrl(url);
      await new Promise(setImmediate);
      assert.equal(typeof release, 'function');
      if (operation === 'clear') await cache.fxClearImageCache();
      else cache.disposeImageCache();
      release(new Response('x'.repeat(100), { headers: { 'Content-Type': 'image/webp' } }));
      assert.equal(await pending, '');
      assert.equal(cache.fxBlobUrlMap.has(url), false);
      assert.equal(cache.fxImgMemCache.has(url), false);
    } finally { globalThis.fetch = previousFetch; await cache.fxDeleteCachedImage(url); }
  });
}

test('新运行代次同 URL 独立请求，旧请求 finally 不会删除新代次 inflight', async () => {
  const { resolveSkinAssetUrl } = await import('../packages/terminal/ui/chat-appearance.js');
  const cache = await import('../packages/terminal/core/image-cache.js');
  const previousFetch = globalThis.fetch, releases = [];
  const url = source.replace('example.webp', 'runtime-generation.webp');
  globalThis.fetch = () => new Promise((resolve) => releases.push(resolve));
  const response = () => new Response('x'.repeat(100), { headers: { 'Content-Type': 'image/webp' } });
  try {
    const previous = resolveSkinAssetUrl(url);
    await new Promise(setImmediate);
    cache.disposeImageCache();
    const current = resolveSkinAssetUrl(url);
    await new Promise(setImmediate);
    assert.equal(releases.length, 2);
    releases[0](response());
    assert.equal(await previous, '');
    const sameGeneration = resolveSkinAssetUrl(url);
    await new Promise(setImmediate);
    assert.equal(releases.length, 2);
    releases[1](response());
    const result = await current;
    assert.ok(result.startsWith('blob:'));
    assert.equal(await sameGeneration, result);
    assert.equal(cache.fxBlobUrlMap.get(url), result);
  } finally { globalThis.fetch = previousFetch; await cache.fxDeleteCachedImage(url); }
});
