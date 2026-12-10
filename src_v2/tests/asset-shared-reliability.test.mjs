import test from 'node:test';
import assert from 'node:assert/strict';
import { validateImageSource, validateImageBlob } from '../shared/utils/image-validation.js';
import { attachImageRetryGuard } from '../shared/utils/cdn-image.js';
import { DisposableStore } from '../shared/utils/dom.js';

test('图片校验拒绝HTML，取消时清除临时Image请求', async () => {
  assert.equal(await validateImageBlob(new Blob(['<html>error</html>'], { type: 'text/html' })), false);
  let image;
  class PendingImage {
    constructor() { image = this; this.events = new Map(); }
    addEventListener(name, fn) { this.events.set(name, fn); }
    removeEventListener(name) { this.events.delete(name); }
    set src(value) { this.current = value; }
  }
  const controller = new AbortController();
  const pending = validateImageSource('https://example.test/a.webp', { ImageCtor: PendingImage, signal: controller.signal });
  controller.abort();
  assert.equal(await pending, false); assert.equal(image.current, ''); assert.equal(image.events.size, 0);
});

test('图片超时会停止临时Image请求，解码错误也不能当作成功', async () => {
  let image;
  class DecodeImage {
    constructor() { image = this; this.events = new Map(); this.naturalWidth = 10; this.naturalHeight = 10; }
    addEventListener(name, fn) { this.events.set(name, fn); }
    removeEventListener(name) { this.events.delete(name); }
    set src(value) { this.current = value; }
    decode() { return Promise.reject(new Error('corrupt')); }
  }
  assert.equal(await validateImageSource('https://example.test/a.webp', { ImageCtor: DecodeImage, timeoutMs: 5 }), false);
  assert.equal(image.current, '');
  const pending = validateImageSource('https://example.test/a.webp', { ImageCtor: DecodeImage });
  image.events.get('load')(); assert.equal(await pending, false);
});

function fixture({ lazy = false, source = '', explicit = true } = {}) {
  const previous = { MutationObserver: globalThis.MutationObserver, IntersectionObserver: globalThis.IntersectionObserver, setTimeout, clearTimeout };
  let observer, intersect, id = 0;
  const timers = new Map(), handlers = new Map();
  globalThis.MutationObserver = class { constructor(fn) { observer = fn; } observe() {} disconnect() {} };
  globalThis.IntersectionObserver = class { constructor(fn) { intersect = fn; } observe() {} unobserve() {} disconnect() {} };
  globalThis.setTimeout = (fn) => { timers.set(++id, fn); return id; };
  globalThis.clearTimeout = (key) => timers.delete(key);
  const img = { nodeType: 1, tagName: 'IMG', dataset: explicit ? { assetPath: 'Avatars/example.webp' } : {}, isConnected: true, complete: !source, naturalWidth: 0,
    loading: lazy ? 'lazy' : 'eager', src: source, classList: { toggle() {} }, closest() {},
    getAttribute(key) { return key === 'src' ? this.src : key === 'data-asset-path' ? this.dataset.assetPath : null; } };
  const root = { querySelectorAll: () => [img], addEventListener: (name, fn) => handlers.set(name, fn), removeEventListener() {} };
  const store = new DisposableStore(); attachImageRetryGuard(root, store, { backoffBaseMs: 0 });
  return { img, timers, handlers, mutate: () => observer([{ type: 'attributes', attributeName: 'src', target: img }]), intersect: () => intersect([{ target: img, isIntersecting: true }]),
    close() { store.dispose(); Object.assign(globalThis, previous); } };
}

test('无src占位图从首选源开始，lazy仅进入视口后启动保护', () => {
  const f = fixture({ lazy: true });
  try {
    assert.match(f.img.src, /^https:\/\/testingcf/); assert.equal(f.img.dataset.imgMirror, '0'); assert.equal(f.timers.size, 0);
    f.img.complete = false; f.intersect(); assert.equal(f.timers.size, 1);
  } finally { f.close(); }
});

test('共享守卫合并重复错误，成功取消重试，换源保留稳定URL', () => {
  const f = fixture({ source: 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/Avatars/example.webp' });
  try {
    f.img.complete = true;
    f.handlers.get('error')({ target: f.img }); f.handlers.get('error')({ target: f.img });
    assert.equal(f.timers.size, 1); assert.equal(f.img.dataset.imgMirror, '1');
    const retry = [...f.timers.values()][0]; f.timers.clear(); retry();
    assert.match(f.img.src, /^https:\/\/gh-proxy/); assert.doesNotMatch(f.img.src, /_r=|\?\d/);
    f.img.naturalWidth = 100; f.handlers.get('load')({ target: f.img }); assert.equal(f.timers.size, 0);
  } finally { f.close(); }
});

test('重试不写入会被观察器误判为业务换图的assetPath，迟到错误不破坏成功图片', () => {
  const f = fixture({ explicit: false, source: 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/Avatars/example.webp' });
  try {
    f.img.complete = true; f.handlers.get('error')({ target: f.img });
    assert.equal(f.img.dataset.assetPath, undefined);
    const retry = [...f.timers.values()][0]; f.timers.clear(); retry();
    f.mutate(); assert.equal(f.img.dataset.imgMirror, '1'); assert.match(f.img.src, /^https:\/\/gh-proxy/);
    f.img.naturalWidth = 100; f.handlers.get('load')({ target: f.img });
    f.handlers.get('error')({ target: f.img }); assert.equal(f.timers.size, 0); assert.equal(f.img.dataset.imgState, 'loaded');
  } finally { f.close(); }
});
