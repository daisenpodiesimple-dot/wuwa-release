import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash, webcrypto } from 'node:crypto';
import { createFontLoader } from '../packages/terminal/core/font-loader.js';
import { readFile } from 'node:fs/promises';
import { TERMINAL_FONTS } from '../packages/terminal/data/terminal-fonts.js';

test('GitHub 字体清单的字节数和版本哈希与实际入库文件一致', async () => {
  for (const font of TERMINAL_FONTS.filter(f => f.url)) {
    const name = new URL(font.url).pathname.split('/').at(-1);
    const data = await readFile(new URL(`../../Fonts/${name}`, import.meta.url));
    assert.equal(data.length,font.bytes,name);
    assert.equal(createHash('sha256').update(data).digest('hex'),font.hash,name);
  }
});

const bytes = new TextEncoder().encode('verified-font-data');
const item = { id: 'test', family: 'TestFont', bytes: bytes.length,
  hash: createHash('sha256').update(bytes).digest('hex'), url: 'https://example.test/font.woff2' };
function fixture({ brokenCache = false, writeFails = false, request: customRequest } = {}) {
  const entries = new Map(brokenCache ? [[`test:${item.hash}`, new Uint8Array(bytes.length).buffer]] : []);
  const added = new Set(); let requests = 0;
  const cache = { get: async k => entries.get(k), put: async (k,v) => {
    if (writeFails) throw Error('quota'); entries.set(k,v); return true;
  }, delete: async k => entries.delete(k), clear: async () => { entries.clear(); return true; } };
  const host = { crypto: webcrypto, document: { fonts: { add: f => added.add(f), delete: f => added.delete(f) } },
    FontFace: class { constructor(family, buffer) { this.family = family; this.buffer = buffer; }
      async load() { return this; } },
  };
  const request = customRequest || (async (_, opts) => {
    requests++; opts.onProgress(5); opts.onProgress(bytes.length);
    const blob = new Blob([bytes]); await opts.validateBlob(blob); return blob;
  });
  return { loader: createFontLoader({ host, cache, request }), host, entries, added, cache, requestCount: () => requests };
}

test('字体校验后缓存二进制，命中持久化缓存时不重新请求', async () => {
  const f = fixture(); const progress = [];
  await f.loader.load(item, { onProgress: (loaded, total) => progress.push([loaded,total]) });
  assert.deepEqual(progress.at(-1), [bytes.length, bytes.length]);
  assert.equal(f.requestCount(), 1); assert.equal(f.entries.size, 1);
  const second = createFontLoader({ host: f.host, cache: f.cache, request: async () => { throw Error('offline'); } });
  await second.load(item); assert.equal(f.added.size, 2);
  second.dispose(); f.loader.dispose(); assert.equal(f.added.size, 0);
});

test('损坏缓存按键淘汰再下载，配额不足仍可应用字体', async () => {
  const f = fixture({ brokenCache: true, writeFails: true });
  await f.loader.load(item); assert.equal(f.requestCount(),1); assert.equal(f.added.size,1);
  assert.equal(f.entries.size,0); f.loader.dispose();
});

test('错误字体即使大小正确也无法通过哈希校验', async () => {
  const f = fixture();
  await assert.rejects(f.loader.load({ ...item, hash: '0'.repeat(64) }), /font_hash/);
  assert.equal(f.entries.size,0); assert.equal(f.added.size,0); f.loader.dispose();
});

for (const action of ['abort', 'clear', 'dispose']) {
  test(`${action} 后迟到字体不应用也不复活缓存`, async () => {
    let release;
    const f = fixture({ request: () => new Promise(r => { release = r; }) });
    const controller = new AbortController();
    const pending = f.loader.load(item, { signal: controller.signal });
    await new Promise(setImmediate);
    if (action === 'abort') controller.abort();
    else if (action === 'clear') await f.loader.clear();
    else f.loader.dispose();
    release(new Blob([bytes]));
    await assert.rejects(pending);
    assert.equal(f.added.size,0); assert.equal(f.entries.size,0); f.loader.dispose();
  });
}
