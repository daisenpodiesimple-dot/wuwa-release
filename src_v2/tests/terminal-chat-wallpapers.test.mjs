import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';
import { createAssetMinifyPlugin } from '../tools/build-minify-plugin.mjs';
import { DisposableStore } from '../shared/utils/dom.js';
import { wallpaperFor, wallpaperLink } from '../packages/terminal/core/chat-wallpapers.js';
import { bindChatAppearance, syncChatWallpaper, resetChatAppearance } from '../packages/terminal/ui/chat-appearance.js';

test('只接受网页图片直链或本酒馆壁纸目录，保留旧本机壁纸', () => {
  assert.equal(wallpaperLink(' https://img.example/蓝 海.jpg '), 'https://img.example/%E8%93%9D%20%E6%B5%B7.jpg');
  for (const url of ['not-a-link', 'https://', 'javascript:noop', 'file:///images/1.jpg', 'data:image/png,x', '//host/pic', 'https://a:b@example.com/x']) {
    assert.equal(wallpaperLink(url), '');
  }
  assert.equal(wallpaperFor({}, '', 'upload').value, 'upload');
  assert.equal(wallpaperFor({}, '今汐', 'upload').value, 'inherit');
  const image = 'user/images/wuwa-wallpapers/fx-1234.webp';
  const common = wallpaperFor({ all: { value: 'image', image } }, '', 'default');
  assert.equal(common.image, '/' + image);
  assert.equal(common.value, 'image');
  for (const other of ['/user/images/other/file.jpg', '/user/images/wuwa-wallpapers/../bad.jpg', '//example.com/img.jpg']) {
    assert.equal(wallpaperFor({ all: { value: 'image', image: other } }, '', 'default').value, 'default');
  }
});

function createClient(t, account) {
  const store = new DisposableStore();
  const elements = new Map();
  const get = selector => elements.get(selector);
  for (const key of ['main-panel', 'wallpaper', 'wallpaper-scope', 'wallpaper-link', 'wallpaper-apply', 'appearance-note', 'chat-area', 'skin-preview']) {
    const el = new EventTarget();
    const styles = new Map();
    Object.assign(el, {
      querySelector: get, querySelectorAll: () => [], dataset: {}, classList: { toggle() {} },
      style: { setProperty: styles.set.bind(styles), removeProperty: styles.delete.bind(styles), get: styles.get.bind(styles) },
    });
    elements.set('#fx-' + key, el);
  }
  const host = Object.assign(new EventTarget(), { document: { querySelector: get } });
  const mock = {
    window: host,
    localStorage: { getItem: () => null, setItem() {} },
    getVariables: opts => opts.type === 'chat' ? { fx_groups: { group_123: { name: '测试群' } } } : structuredClone(account),
    updateVariablesWith: async (fn, opts) => {
      assert.equal(opts.type, 'global');
      Object.assign(account, fn(structuredClone(account)));
    },
  };
  const old = {};
  for (const [k, v] of Object.entries(mock)) { old[k] = globalThis[k]; globalThis[k] = v; }
  let closed = false;
  const close = () => {
    if (closed) return;
    closed = true;
    store.dispose();
    for (const [key, value] of Object.entries(old)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  };
  t.after(close);
  bindChatAppearance(store);
  return {
    close, host, get,
    chat: () => get('#fx-chat-area').style.get('--fx-scene'),
    preview: () => get('#fx-skin-preview').style.get('--fx-scene'),
    common: () => get('#fx-main-panel').style.get('--fx-game-scene'),
    async choose(suffix, value) {
      const control = get('#fx-wallpaper' + suffix);
      control.value = value;
      control.dispatchEvent(new Event('change'));
      await settle();
    },
    async link(value) {
      get('#fx-wallpaper-link').value = value;
      get('#fx-wallpaper-apply').dispatchEvent(new Event('click'));
      await settle();
    },
  };
}

const settle = () => new Promise(resolve => setImmediate(resolve));
const sky = 'https://example.com/sky.png';
const sea = 'https://example.com/sea.png';
const css = url => 'url("' + url + '")';

test('独立背景优先，切换范围只切预览，新设备继承、群聊、恢复统一与重置', async t => {
  const account = { untouched: 42 };
  const a = createClient(t, account);
  await a.link(sky);
  syncChatWallpaper('今汐', true);
  await a.link(sea);
  assert.equal(a.chat(), css(sea));
  assert.equal(a.common(), css(sky));
  await a.choose('-scope', 'all');
  assert.equal(a.preview(), css(sky));
  assert.equal(a.chat(), css(sea));
  syncChatWallpaper('group_123', true);
  await a.choose('', 'default');
  assert.equal(a.chat(), undefined);
  assert.equal(a.common(), css(sky));
  a.close();

  const b = createClient(t, account);
  for (const [key, expected] of [['今汐', css(sea)], ['group_123', undefined], ['卡提希娅', css(sky)], ['今汐', css(sea)]]) {
    syncChatWallpaper(key, true);
    await settle();
    assert.equal(b.chat(), expected);
  }
  await b.choose('', 'inherit');
  assert.equal(b.chat(), css(sky));
  await b.choose('-scope', 'all');
  await b.link(sea);
  assert.equal(b.chat(), css(sea));
  await resetChatAppearance();
  assert.equal(b.chat(), undefined);
  assert.deepEqual(account, { untouched: 42, fx_chat_wallpapers: { all: { value: 'default' } } });
});

test('失效链接保留旧背景，切换或重置后忽略迟到的图片', async t => {
  const account = {};
  const client = createClient(t, account);
  syncChatWallpaper('今汐', true);
  await client.link(sky);
  const pending = [];
  client.host.Image = class extends EventTarget {
    set src(url) {
      if (url === sea) pending.push(() => this.dispatchEvent(new Event('load')));
      else this.dispatchEvent(new Event(url === sky ? 'load' : 'error'));
    }
  };
  await client.link('https://example.com/missing.png');
  assert.match(client.get('#fx-appearance-note').textContent, /打不开/);
  assert.equal(client.chat(), css(sky));
  await client.link(sea);
  syncChatWallpaper('卡提希娅', true);
  pending.shift()();
  await settle();
  assert.equal(client.chat(), undefined);
  assert.equal(account.fx_chat_wallpapers['chat:今汐'].link, sky);
  assert.equal(account.fx_chat_wallpapers['chat:卡提希娅'], undefined);
  await client.link(sea);
  await resetChatAppearance();
  pending.shift()();
  await settle();
  assert.equal(client.chat(), undefined);
});

test('全部终端样式提取高频片段后与原压缩结果逐字一致', async () => {
  const resolveDir = fileURLToPath(new URL('../packages/terminal/ui/styles/', import.meta.url));
  const names = (await fs.readdir(resolveDir)).filter(name => name.endsWith('.css'));
  assert.ok(names.includes('chat-appearance.css') && names.includes('app-home.css'));
  const contents = names.map((name, i) => `export {default as style${i}} from './${name}';`).join('\n');
  const result = await esbuild.build({
    stdin: { contents, resolveDir },
    write: false, format: 'esm', bundle: true, minify: true, plugins: [createAssetMinifyPlugin()],
  });
  const compiled = await import('data:text/javascript;base64,' + Buffer.from(result.outputFiles[0].text).toString('base64'));
  for (const [i, name] of names.entries()) {
    const raw = await fs.readFile(path.join(resolveDir, name), 'utf8');
    const expected = await esbuild.transform(raw, { loader: 'css', minify: true, charset: 'utf8', legalComments: 'none' });
    assert.equal(compiled['style' + i], expected.code.trim(), name);
  }
});
