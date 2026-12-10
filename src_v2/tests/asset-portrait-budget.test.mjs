import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchAndCachePortrait, abortAllPortraitCaching, closePortraitDB } from '../packages/status-bar/core/portrait-db.js';

const url = 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/budget.webp';

test('立绘给正在下载的首选源12秒，整轮截止后不再强行请求Raw', async () => {
  const original = { fetch: globalThis.fetch, now: Date.now, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  const durations = [];
  let now = 1000;
  let calls = 0;
  try {
    Date.now = () => now;
    globalThis.setTimeout = (_fn, ms) => { durations.push(ms); return durations.length; };
    globalThis.clearTimeout = () => {};
    globalThis.fetch = async () => { calls++; now += 31000; throw new Error('network timeout'); };
    assert.equal(await fetchAndCachePortrait(url), '');
    assert.equal(durations[0], 12000);
    assert.equal(calls, 1, 'overall deadline must also apply to the last candidate');
  } finally {
    globalThis.fetch = original.fetch;
    Date.now = original.now;
    globalThis.setTimeout = original.setTimeout;
    globalThis.clearTimeout = original.clearTimeout;
    abortAllPortraitCaching();
    closePortraitDB();
  }
});

test('立绘读取完整响应体前保留超时保护，完成后释放计时器', async () => {
  const original = { fetch: globalThis.fetch, setTimeout: globalThis.setTimeout, clearTimeout: globalThis.clearTimeout };
  const active = new Set();
  let next = 0;
  const blob = new Blob(['x'.repeat(220)], { type: 'image/webp' });
  try {
    globalThis.setTimeout = () => { active.add(++next); return next; };
    globalThis.clearTimeout = (id) => active.delete(id);
    globalThis.fetch = async () => ({ ok: true, blob: async () => {
      assert.equal(active.size, 1, 'headers alone do not finish the download');
      return blob;
    } });
    assert.equal(await fetchAndCachePortrait(url), blob);
    assert.equal(active.size, 0);
  } finally {
    globalThis.fetch = original.fetch;
    globalThis.setTimeout = original.setTimeout;
    globalThis.clearTimeout = original.clearTimeout;
    abortAllPortraitCaching();
    closePortraitDB();
  }
});
