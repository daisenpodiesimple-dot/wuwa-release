import test from 'node:test';
import assert from 'node:assert/strict';
import { buildGithubAssetUrls, parseGithubAssetUrl } from '../shared/utils/github-assets.js';
import { buildAssetFallbackChain, resolveAssetUrl, loadReliableBgUrl, clearBgUrlCache } from '../shared/utils/cdn-image.js';
import { attachImageRetryGuard } from '../shared/utils/cdn-image.js';
import { DisposableStore } from '../shared/utils/dom.js';

test('asset proxies preserve repository, immutable ref, query and official Raw last', () => {
  const input = 'https://fastly.jsdelivr.net/gh/example/assets@abc123/path/a.webp?v=2#preview';
  const chain = buildGithubAssetUrls(input);
  assert.equal(new Set(chain).size, chain.length);
  assert.equal(chain.at(-1), 'https://raw.githubusercontent.com/example/assets/abc123/path/a.webp?v=2#preview');
  assert.ok(chain.some((url) => url.startsWith('https://gh-proxy.com/https://raw.githubusercontent.com/')));
  assert.deepEqual(buildGithubAssetUrls(chain[2]), chain);
  assert.deepEqual(buildAssetFallbackChain(input), chain);
});

test('asset proxies do not rewrite external, upload, or credential URLs', () => {
  for (const value of ['https://example.com/a.webp', 'blob:http://localhost/id', 'data:image/png;base64,abc', 'https://raw.githubusercontent.com/a/b/main/a?token=private']) {
    assert.deepEqual(buildGithubAssetUrls(value), [value]);
    assert.deepEqual(buildAssetFallbackChain(value), [value]);
  }
  assert.equal(parseGithubAssetUrl('../private'), null);
  assert.deepEqual(buildGithubAssetUrls(''), []);
});

test('relative asset suffix survives and cache bust remains before fragment', () => {
  const url = resolveAssetUrl('Avatars/a.webp?v=2#preview', 1, 'retry=1');
  assert.equal(url, 'https://gh-proxy.com/https://raw.githubusercontent.com/daisenpodiesimple-dot/wuwa-release/main/Avatars/a.webp?v=2&retry=1#preview');
});

test('background fallback reaches official Raw, caches success and supports abort', async () => {
  clearBgUrlCache();
  const seen = [];
  const url = await loadReliableBgUrl('JourneyArt/example.webp', {
    backoffBaseMs: 0,
    fetchFn: async (candidate) => { seen.push(candidate); return { ok: candidate.startsWith('https://raw.githubusercontent.com/'), status: 503 }; },
  });
  assert.equal(seen.length, buildAssetFallbackChain('JourneyArt/example.webp').length);
  assert.equal(url, seen.at(-1));
  assert.equal(await loadReliableBgUrl('JourneyArt/example.webp', { fetchFn: () => { throw new Error('cached'); } }), url);
  const ctrl = new AbortController(); ctrl.abort();
  assert.equal(await loadReliableBgUrl('JourneyArt/cancel.webp', { signal: ctrl.signal, fetchFn: () => { throw new Error('unexpected'); } }), '');
  clearBgUrlCache();
});

test('reused image node retries its new source rather than an old image', () => {
  const previous = { MutationObserver: globalThis.MutationObserver, setTimeout, clearTimeout };
  let observe;
  const timers = new Map(); let id = 0;
  globalThis.MutationObserver = class { constructor(fn) { observe = fn; } observe() {} disconnect() {} };
  globalThis.setTimeout = (fn) => { timers.set(++id, fn); return id; };
  globalThis.clearTimeout = (key) => timers.delete(key);
  const handlers = new Map();
  const image = { nodeType: 1, tagName: 'IMG', dataset: {}, isConnected: true, complete: true, naturalWidth: 100,
    closest() {}, classList: { toggle() {} }, src: 'Avatars/first.webp',
    getAttribute(key) { return key === 'src' ? this.src : null; } };
  const root = { querySelectorAll: () => [image], addEventListener: (key, fn) => handlers.set(key, fn), removeEventListener() {} };
  const store = new DisposableStore();
  try {
    attachImageRetryGuard(root, store);
    image.src = 'Avatars/second.webp';
    observe([{ type: 'attributes', attributeName: 'src', target: image }]);
    // 新来源实际失败时，原生图片已完成且宽度为零；旧图的宽度不能沿用。
    image.naturalWidth = 0;
    handlers.get('error')({ target: image });
    const retry = [...timers.values()][0]; timers.clear(); retry();
    assert.match(image.src, /second\.webp/);
    assert.doesNotMatch(image.src, /first\.webp/);
  } finally {
    store.dispose();
    Object.assign(globalThis, previous);
  }
});
