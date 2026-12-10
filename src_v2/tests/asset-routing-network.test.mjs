import test from 'node:test';
import assert from 'node:assert/strict';
import { createGithubAssetRouter } from '../shared/utils/github-asset-routing.js';

const providers = ['first', 'fast', 'partial', 'raw'].map((name) => ({ name, build: ({ path }) => `https://${name}.test/${path}` }));
function storageFixture() {
  const items = new Map();
  return { items, getItem: (key) => items.get(key) || null, setItem: (key, value) => items.set(key, value), removeItem: (key) => items.delete(key) };
}

test('选路以两种图片完整成功优先，缓存共享六小时且Raw最后', async () => {
  const storage = storageFixture(); let offset = 0, calls = 0;
  const now = () => Date.now() + offset;
  const router = createGithubAssetRouter(providers, { storage, now, probe: async (url) => {
    calls++; await new Promise((resolve) => setTimeout(resolve, url.includes('fast.test') ? 1 : 15));
    return !url.includes('partial.test/OpeningLogos');
  } });
  const first = router.ensure(); assert.equal(first, router.ensure());
  assert.deepEqual((await first).map((p) => p.name), ['fast', 'first', 'partial', 'raw']);
  assert.equal(calls, 6);
  const next = createGithubAssetRouter(providers, { storage, now, probe: async () => { throw new Error('cache should avoid probe'); } });
  assert.equal(next.ordered()[0].name, 'fast'); await next.ensure();
  offset += 6 * 60 * 60 * 1000 + 1;
  assert.equal(next.ordered()[0].name, 'first');
});

test('跨脚本测速租约避免并行探测风暴', async () => {
  const storage = storageFixture(); let finish;
  const blocked = new Promise((resolve) => { finish = resolve; }); let calls = 0;
  const options = { storage, now: () => 100, probe: async () => { calls++; await blocked; return true; } };
  const first = createGithubAssetRouter(providers, options), second = createGithubAssetRouter(providers, options);
  const pending = first.ensure(); await second.ensure();
  assert.equal(calls, 2);
  finish(); await pending; assert.equal(calls, 6);
});

test('同一张失败图片不会触发重测，三张不同图片会触发一次并冷却', async () => {
  const storage = storageFixture(); let now = 100, calls = 0;
  const router = createGithubAssetRouter(providers, { storage, now: () => now, probe: async () => { calls++; return true; } });
  await router.ensure(); assert.equal(calls, 6);
  now += 60001;
  for (let i = 0; i < 5; i++) router.report('first', 'same.webp', false);
  assert.equal(calls, 6);
  router.report('first', 'other.webp', false); router.report('first', 'third.webp', false);
  await router.ensure(); assert.equal(calls, 12);
  await router.ensure({ force: true }); assert.equal(calls, 12);
  now += 60001; await router.ensure({ force: true }); assert.equal(calls, 18);
});

test('所有探测失败仅短时冷却，不缓存错误顺序六小时', async () => {
  const storage = storageFixture(); let now = 100, calls = 0;
  const router = createGithubAssetRouter(providers, { storage, now: () => now, probe: async () => { calls++; return false; } });
  await router.ensure(); await router.ensure(); assert.equal(calls, 6);
  now += 60001; await router.ensure(); assert.equal(calls, 12);
});
