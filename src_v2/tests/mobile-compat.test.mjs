import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { inlineLoaderCache } from '../tools/loader-cache.mjs';
import { bindRuntimeUnload } from '../shared/bridge/lifecycle.js';
import { isComposingKey } from '../shared/utils/panel-keyboard.js';
import { positionAnchoredEmojiPanel } from '../packages/terminal/ui/kit/emoji-anchor.js';

const readTool = name => readFileSync(new URL('../tools/' + name, import.meta.url), 'utf8');

test('输入法候选确认由输入法处理，普通回车与换行仍交给原监听器', () => {
  for (const event of [{ isComposing: true }, { keyCode: 229 }, { originalEvent: { isComposing: true } },
    { originalEvent: { keyCode: 229 } }]) assert.equal(isComposingKey(event), true);
  for (const shiftKey of [false, true]) assert.equal(isComposingKey({ key: 'Enter', keyCode: 13, shiftKey }), false);
});

test('通用下载接口和旧缓存不触发平台提示，明确兼容标志只触发通知', () => {
  const notices = [];
  const host = Object.freeze({ toastr: { warning: (...args) => notices.push(args) } });
  for (const flag of ['', '__piupiuSandboxCompat', '__piupiuTavernHelperCompat']) {
    const before = notices.length;
    const window = Object.freeze({ parent: host, AndroidDownloader: {}, ...(flag ? { [flag]: true } : {}) });
    const storage = Object.freeze({ length: 1, key: () => 'piupiu_old', getItem: () => '1' });
    runInNewContext(readTool('sentinel.template.js'), { window, localStorage: storage });
    assert.equal(notices.length, before + Number(Boolean(flag)));
  }
  assert.ok(notices.every(([, , options]) => options.closeButton && options.preventDuplicates));
});

test('往返缓存暂存不触发卸载，恢复后正常离开只清理一次', () => {
  const prev = globalThis.window;
  const target = globalThis.window = new EventTarget();
  const calls = [];
  try {
    const stop = bindRuntimeUnload(null, reason => calls.push(reason));
    target.dispatchEvent(Object.assign(new Event('pagehide'), { persisted: true }));
    assert.deepEqual(calls, []);
    target.dispatchEvent(new Event('pageshow'));
    target.dispatchEvent(new Event('pagehide'));
    target.dispatchEvent(new Event('pagehide'));
    assert.deepEqual(calls, ['pagehide']);
    stop();
  } finally {
    if (prev === undefined) delete globalThis.window;
    else globalThis.window = prev;
  }
});

test('横屏表情面板保留按钮且回到竖屏时恢复高度', () => {
  const prev = globalThis.window;
  let height = 288;
  const trigger = {
    isConnected: true,
    getBoundingClientRect: () => ({ left: 10, width: 34, height: 34, top: height - 50, bottom: height - 16 }),
  };
  const host = { getBoundingClientRect: () => ({ top: 0, left: 0, width: 360, height, bottom: height }) };
  const panel = {
    style: {}, dataset: {}, classList: { toggle() {} }, offsetWidth: 306,
    get offsetHeight() { return Math.min(294, parseInt(this.style.maxHeight) || 294); },
  };
  globalThis.window = { $: id => [id === '#fx-main-panel' ? host : panel] };
  try {
    assert.ok(positionAnchoredEmojiPanel(trigger));
    assert.ok(Number(panel.dataset.fxAnchorBaseTop) + panel.offsetHeight < trigger.getBoundingClientRect().top);
    height = 760;
    assert.ok(positionAnchoredEmojiPanel(trigger));
    assert.equal(panel.offsetHeight, 294);
  } finally {
    if (prev === undefined) delete globalThis.window;
    else globalThis.window = prev;
  }
});

function cacheHarness() {
  const req = {};
  let timer, closed = 0;
  const window = { indexedDB: { open: () => req } };
  const entry = inlineLoaderCache('/* __WUWA_LOADER_CACHE__ */\naccessLoaderCache');
  const access = runInNewContext(entry, {
    window, setTimeout(fn) { timer = fn; return 1; }, clearTimeout() { timer = null; },
  });
  return {
    req, window, access: record => access('db', 'store', 'key', record),
    ready(transaction) {
      req.result = { close() { closed++; }, transaction };
      req.onsuccess();
    },
    expire() { timer(); },
    closed: () => closed,
  };
}

test('加载器在数据库不可用、权限拒绝或读写同步抛错时返回未命中', async () => {
  const unavailable = cacheHarness();
  unavailable.window.indexedDB = null;
  assert.equal(await unavailable.access(), null);
  Object.defineProperty(unavailable.window, 'indexedDB', { get() { throw new Error('denied'); } });
  assert.equal(await unavailable.access(), null);
  for (const record of [undefined, { html: 'test' }]) {
    const cache = cacheHarness();
    const result = cache.access(record);
    cache.ready(() => { throw new Error('transaction unavailable'); });
    assert.equal(await result, null);
    assert.equal(cache.closed(), 1);
  }
});

test('加载器阻塞或超时后关闭迟到的连接，不创建迟到的事务', async () => {
  for (const blocked of [false, true]) {
    const cache = cacheHarness();
    const result = cache.access();
    if (blocked) cache.req.onblocked();
    else cache.expire();
    assert.equal(await result, null);
    let transactions = 0;
    cache.ready(() => { transactions++; });
    assert.equal(transactions, 0);
    assert.equal(cache.closed(), 1);
  }
});

test('加载器等事务完成才认定成功，配额中止与超时不阻止联网', async () => {
  for (const mode of ['read', 'write', 'abort', 'timeout']) {
    const cache = cacheHarness();
    const record = { html: 'cached' };
    const tx = { objectStore: () => ({ get: () => ({ result: record }), put: () => ({}) }) };
    let aborts = 0;
    tx.abort = () => { aborts++; };
    const result = cache.access(mode === 'read' ? undefined : record);
    cache.ready(() => tx);
    if (mode === 'timeout') cache.expire();
    else if (mode === 'abort') tx.onabort();
    else tx.oncomplete();
    assert.equal(await result, mode === 'read' ? record : mode === 'write' ? true : null);
    assert.equal(aborts, mode === 'timeout' ? 1 : 0);
    assert.equal(cache.closed(), 1);
  }
});
