import test from 'node:test';
import assert from 'node:assert/strict';
import { fetchAndCachePortrait, abortAllPortraitCaching, closePortraitDB } from '../packages/status-bar/core/portrait-db.js';
import { applyReliableBgVar, clearResolvedBgCache } from '../packages/plot-logic/ui/media-loader.js';
import { clearBgUrlCache } from '../shared/utils/cdn-image.js';
import { validatePortraitImage } from '../packages/status-bar/core/portrait-image-validation.js';

const url = 'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/StandingIllus/test.webp';
test('portrait loading reaches an alternate source and exposes total failure instead of a broken URL', async () => {
  const original = globalThis.fetch;
  try {
    let calls = [];
    globalThis.fetch = async (u) => { calls.push(u); return { ok: calls.length > 1, blob: async () => new Blob(['x'.repeat(220)], { type: 'image/webp' }) }; };
    assert.ok(await fetchAndCachePortrait(url) instanceof Blob);
    assert.ok(calls.length >= 2);
    calls = [];
    globalThis.fetch = async (u) => { calls.push(u); return { ok: false }; };
    assert.equal(await fetchAndCachePortrait(url), '');
    assert.ok(calls.at(-1).startsWith('https://raw.githubusercontent.com/'));
    const beforeRetry = calls.length;
    assert.equal(await fetchAndCachePortrait(url), '');
    assert.ok(calls.length > beforeRetry, 'failure must not become a cached success');
  } finally { globalThis.fetch = original; abortAllPortraitCaching(); }
});

test('portrait cancellation cannot publish a late response', async () => {
  const original = globalThis.fetch;
  let started;
  const ready = new Promise(r => { started = r; });
  let finish;
  try {
    globalThis.fetch = () => { started(); return new Promise(r => { finish = r; }); };
    const pending = fetchAndCachePortrait(url);
    await ready;
    abortAllPortraitCaching();
    finish({ ok: true, blob: async () => new Blob(['x'.repeat(220)], { type: 'image/webp' }) });
    assert.equal(await pending, '');
  } finally { globalThis.fetch = original; abortAllPortraitCaching(); }
});

test('an older CSS background request cannot overwrite a newer assignment', async () => {
  const original = globalThis.Image;
  const probes = [];
  globalThis.Image = class {
    constructor() { this.handlers = {}; probes.push(this); this.naturalWidth = 10; }
    addEventListener(type, fn) { this.handlers[type] = fn; }
    set src(value) { this.url = value; }
  };
  const values = new Map();
  const target = { isConnected: true, style: { setProperty: (k,v) => values.set(k,v) }, classList: { remove() {}, add() {} } };
  const settle = async () => { for (let n=0;n<6;n++) await Promise.resolve(); };
  try {
    clearBgUrlCache(); clearResolvedBgCache();
    applyReliableBgVar(target, '--scene', 'JourneyArt/old.webp');
    applyReliableBgVar(target, '--scene', 'JourneyArt/new.webp');
    assert.equal(probes.length, 2);
    probes[1].handlers.load(); await settle();
    probes[0].handlers.load(); await settle();
    assert.match(values.get('--scene'), /new\.webp/);
  } finally { globalThis.Image = original; clearBgUrlCache(); clearResolvedBgCache(); }
});

function installDecodingImage(outcomes) {
  const original = globalThis.Image;
  const revoked = [];
  const revoke = URL.revokeObjectURL;
  URL.revokeObjectURL = (url) => { revoked.push(url); revoke.call(URL, url); };
  globalThis.Image = class {
    constructor() { this.events = new Map(); this.naturalWidth = 20; this.naturalHeight = 30; }
    addEventListener(type, fn) { this.events.set(type, fn); }
    removeEventListener(type) { this.events.delete(type); }
    set src(value) {
      if (!value) return;
      const ok = outcomes.shift();
      queueMicrotask(() => this.events.get(ok ? 'load' : 'error')?.());
    }
  };
  return { revoked, restore() { globalThis.Image = original; URL.revokeObjectURL = revoke; } };
}

test('a corrupt image response is decoded, rejected, and replaced by an alternate candidate', async () => {
  const original = globalThis.fetch;
  const image = installDecodingImage([false, true]);
  let count = 0;
  try {
    globalThis.fetch = async () => { count++; return { ok: true, blob: async () => new Blob(['x'.repeat(220)], { type: 'image/webp' }) }; };
    assert.ok(await fetchAndCachePortrait(url) instanceof Blob);
    assert.equal(count, 2);
    assert.equal(image.revoked.length, 2, 'both probe URLs must be released');
  } finally { globalThis.fetch = original; image.restore(); abortAllPortraitCaching(); }
});

test('a corrupt cached image is deleted and replaced from the network', async () => {
  const originalFetch = globalThis.fetch, originalIdb = globalThis.indexedDB;
  const image = installDecodingImage([false, true]);
  const cached = new Blob(['bad'.repeat(100)], { type: 'image/webp' });
  const records = new Map([[url, cached]]), deleted = [];
  const eventTarget = () => ({ listeners: {}, addEventListener(type, fn) { this.listeners[type] = fn; } });
  const db = {
    addEventListener() {}, close() {},
    transaction() {
      const tx = eventTarget();
      tx.objectStore = () => ({
        get(key) { const req = eventTarget(); req.result = records.get(key); queueMicrotask(() => req.listeners.success?.()); return req; },
        delete(key) { records.delete(key); deleted.push(key); },
        put(value, key) { records.set(key, value); },
      });
      queueMicrotask(() => tx.listeners.complete?.());
      return tx;
    },
  };
  closePortraitDB();
  globalThis.indexedDB = { open() { const req = eventTarget(); queueMicrotask(() => req.listeners.success?.({ target: { result: db } })); return req; } };
  let count = 0;
  try {
    globalThis.fetch = async () => { count++; return { ok: true, blob: async () => new Blob(['good'.repeat(100)], { type: 'image/webp' }) }; };
    const result = await fetchAndCachePortrait(url);
    assert.ok(result instanceof Blob);
    assert.notEqual(result, cached);
    assert.deepEqual(deleted, [url]);
    assert.equal(count, 1);
    assert.equal(records.get(url), result);
  } finally { closePortraitDB(); abortAllPortraitCaching(); image.restore(); globalThis.fetch = originalFetch; globalThis.indexedDB = originalIdb; }
});

test('portrait decoding falls back to global URL when the host exposes only revocation', async () => {
  const originalWindow = globalThis.window;
  const image = installDecodingImage([true]);
  globalThis.window = { URL: { revokeObjectURL() { throw new Error('wrong realm URL API'); } }, Image: globalThis.Image };
  try {
    const blob = new Blob(['x'.repeat(220)], { type: 'image/webp' });
    assert.equal(await validatePortraitImage(blob), true);
    assert.equal(image.revoked.length, 1);
  } finally { globalThis.window = originalWindow; image.restore(); }
});
