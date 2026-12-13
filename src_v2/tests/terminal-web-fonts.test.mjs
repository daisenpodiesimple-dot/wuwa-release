import test from 'node:test';
import assert from 'node:assert/strict';
import { createFontLoader } from '../packages/terminal/core/font-loader.js';
import { TERMINAL_FONTS } from '../packages/terminal/data/terminal-fonts.js';

const fonts = TERMINAL_FONTS.filter(font => font.format === 'css');
function fixture({ failMirror = false, pendingCss = false, pendingFont = false } = {}) {
  const links = new Set(), urls = [], loads = [];
  let finishFont;
  const host = { document: {
    createElement() { const link = new EventTarget(); link.remove = () => links.delete(link); return link; },
    head: { appendChild(link) {
      links.add(link); urls.push(link.href);
      if (!pendingCss) queueMicrotask(() => link.dispatchEvent(new Event(failMirror && link.href.includes('loli.net') ? 'error' : 'load')));
    } },
    fonts: { load(descriptor, text) {
      loads.push([descriptor, text]);
      return pendingFont ? new Promise(resolve => { finishFont = resolve; }) : Promise.resolve([{}]);
    } },
  } };
  const cache = { getAllKeys: async () => [], clear: async () => true };
  const loader = createFontLoader({ host, cache, request: () => { throw Error('网页字体不应下载整包'); } });
  return { loader, links, urls, loads, finishFont: () => finishFont?.([{}]) };
}
const tick = () => new Promise(setImmediate);

test('两款思源按 CSS 分片加载，不写整包缓存；重复选择复用样式，卸载移除样式', async () => {
  const f = fixture();
  for (const font of fonts) {
    await f.loader.load(font);
    await f.loader.load(font);
    assert.ok(f.loads.some(([descriptor]) => descriptor.includes(font.family)));
    assert.ok(new URL(font.url).searchParams.get('family').includes(font.weight.replace(' ', '..')));
  }
  assert.equal(f.urls.length, 2);
  assert.equal(f.links.size, 2);
  f.loader.dispose();
  assert.equal(f.links.size, 0);
});

test('镜像 CSS 失败时回退官方来源，失败的样式不残留', async () => {
  const f = fixture({ failMirror: true });
  await f.loader.load(fonts[0]);
  assert.equal(f.urls.length, 2);
  assert.equal(new URL(f.urls[1]).hostname, 'fonts.googleapis.com');
  assert.equal(f.links.size, 1);
  f.loader.dispose();
});

for (const pendingCss of [true, false]) {
  for (const action of ['abort', 'dispose']) {
    test(`${pendingCss ? 'CSS' : '字形'}加载中 ${action} 会撤销样式，迟到结果不重新应用`, async () => {
      const f = fixture({ pendingCss, pendingFont: !pendingCss });
      const controller = new AbortController();
      const promise = f.loader.load(fonts[0], { signal: controller.signal });
      await tick();
      assert.equal(f.links.size, 1);
      const link = [...f.links][0];
      if (action === 'abort') controller.abort(); else f.loader.dispose();
      await assert.rejects(promise, /font_cancelled/);
      assert.equal(f.links.size, 0);
      link.dispatchEvent(new Event('load')); f.finishFont(); await tick();
      assert.equal(f.links.size, 0);
      f.loader.dispose();
    });
  }
}
