import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchCgImageBlob, isValidCgBlob } from '../packages/terminal/core/cg-image-download.js';
import { cgLoadImgWithProgress } from '../packages/terminal/ui/cg-viewer-loader.js';

const goodResponse = () => new Response('valid image bytes', { headers: { 'Content-Type': 'image/webp' } });
function replaceFetch(fn) {
  const old = globalThis.fetch;
  globalThis.fetch = fn;
  return () => { globalThis.fetch = old; };
}

test('CG 拒绝 HTTP 200 错误页，不把 MIME 改名当成图片', async () => {
  const restore = replaceFetch(async () => new Response('<html>error</html>', { headers: { 'Content-Type': 'text/html' } }));
  try { await assert.rejects(fetchCgImageBlob('https://example.test/cg.webp')); }
  finally { restore(); }
});

test('CG 持续收到字节时重置停滞计时，完整下载后才交付', async () => {
  const timers = [];
  const restore = replaceFetch(async () => new Response(new ReadableStream({
    start(controller) {
      for (let i = 0; i < 4; i++) timers.push(setTimeout(() => {
        controller.enqueue(new Uint8Array([i + 1]));
        if (i === 3) controller.close();
      }, 10 + i * 15));
    },
  }), { headers: { 'Content-Type': 'image/webp', 'Content-Length': '4' } }));
  try {
    const progress = [];
    const blob = await fetchCgImageBlob('https://example.test/cg.webp', { idleTimeoutMs: 30, onProgress: (loaded) => progress.push(loaded) });
    assert.equal(blob.size, 4);
    assert.deepEqual(progress.slice(0, 4), [1, 2, 3, 4]);
  } finally { timers.forEach(clearTimeout); restore(); }
});

test('CG 字节流停止后中止，而不是一直等待总时限', async () => {
  const restore = replaceFetch(async () => new Response(new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array([1])); } }), { headers: { 'Content-Type': 'image/webp' } }));
  try { await assert.rejects(fetchCgImageBlob('https://example.test/cg.webp', { idleTimeoutMs: 15, timeoutMs: 5000 })); }
  finally { restore(); }
});

test('取消 CG 查看器下载后不会回调失败并触发另一轮请求', async () => {
  const controller = new AbortController();
  let done = 0, fetches = 0;
  const restore = replaceFetch(async () => { fetches++; controller.abort(); throw new Error('cancelled'); });
  try {
    await cgLoadImgWithProgress('https://example.test/cg.webp', () => {}, () => { done++; }, controller.signal);
    assert.equal(done, 0);
    assert.equal(fetches, 1);
  } finally { restore(); }
});

test('CG 有效下载只请求 R2 原地址，不使用 GitHub 镜像', async () => {
  const calls = [];
  const restore = replaceFetch(async (url) => { calls.push(url); return goodResponse(); });
  try {
    const url = 'https://wuwaimages.dpdns.org/example.webp?v=1';
    const blob = await fetchCgImageBlob(url);
    assert.equal(await isValidCgBlob(blob), true);
    assert.deepEqual(calls, [url]);
  } finally { restore(); }
});

function fakeCgIdb(values) {
  const eventTarget = () => {
    const handlers = new Map();
    return { addEventListener(name, fn) { handlers.set(name, fn); }, emit(name) { handlers.get(name)?.({ target: this }); } };
  };
  const db = { ...eventTarget(), close() {}, transaction() {
    const tx = eventTarget();
    tx.objectStore = () => ({
      get(key) { const req = eventTarget(); req.result = values.get(key); queueMicrotask(() => req.emit('success')); return req; },
      put(value, key) { values.set(key, value); queueMicrotask(() => tx.emit('complete')); },
      delete(key) { values.delete(key); queueMicrotask(() => tx.emit('complete')); },
    });
    return tx;
  } };
  return { open() { const req = eventTarget(); req.result = db; queueMicrotask(() => req.emit('success')); return req; } };
}

test('CG 旧缓存错误页按键淘汰，损坏的新响应也不能进入缓存', async () => {
  const { getCgCached, fetchAndCacheCg, disposeCgCache } = await import('../packages/terminal/core/cg-cache.js');
  const oldIdb = globalThis.indexedDB, oldImage = globalThis.Image;
  const url = 'https://example.test/corrupt.webp';
  const unrelated = '0:https://example.test/keep.webp';
  const values = new Map([[`0:${url}`, new Blob(['error'], { type: 'text/html' })], [unrelated, 'keep']]);
  globalThis.indexedDB = fakeCgIdb(values);
  globalThis.Image = class {
    constructor() { this.handlers = new Map(); }
    addEventListener(name, fn) { this.handlers.set(name, fn); }
    removeEventListener(name) { this.handlers.delete(name); }
    set src(value) { if (value) queueMicrotask(() => this.handlers.get('error')?.()); }
  };
  const restore = replaceFetch(async () => goodResponse());
  try {
    assert.equal(await getCgCached(url), null);
    assert.equal(values.has(`0:${url}`), false);
    assert.equal(values.get(unrelated), 'keep');
    assert.equal(await fetchAndCacheCg(url), url);
    assert.equal(values.has(`0:${url}`), false);
  } finally {
    disposeCgCache(); restore();
    if (oldIdb === undefined) delete globalThis.indexedDB; else globalThis.indexedDB = oldIdb;
    if (oldImage === undefined) delete globalThis.Image; else globalThis.Image = oldImage;
  }
});
