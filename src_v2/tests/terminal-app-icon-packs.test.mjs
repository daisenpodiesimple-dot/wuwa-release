import test from 'node:test';
import assert from 'node:assert/strict';
import { readdir, stat } from 'node:fs/promises';
import { APP_ICON_PACKS } from '../packages/terminal/ui/shell/app-icon-packs.js';
import { DEFAULT_LAYOUT } from '../packages/terminal/ui/shell/app-layout.js';
import { iconStyle, paintAppIcons, registerAppIconPack } from '../packages/terminal/ui/shell/app-icons.js';

test('应用图标清单里的风格都能选中，图片路径与仓库文件的大小写一致', async () => {
  const seen = new Set(['wuwa', 'classic', 'tactical']);
  for (const pack of APP_ICON_PACKS) {
    assert.ok(!seen.has(pack.id), '图标风格重名 ' + pack.id);
    assert.equal(iconStyle(pack.id), pack.id, '无法登记图标风格 ' + pack.id);
    seen.add(pack.id);
    for (const path of Object.values(pack.icons)) {
      let dir = new URL('../../TerminalIcons/', import.meta.url);
      const names = path.split('/');
      const file = names.pop();
      for (const part of names) {
        assert.ok((await readdir(dir)).includes(part), path);
        dir = new URL(part + '/', dir);
      }
      assert.ok((await readdir(dir)).includes(file), path);
      assert.ok((await stat(new URL(file, dir))).isFile(), path);
    }
  }
});

const example = { id: 'test-amber', label: '示例', icons: { feixun: '08_feixun.png' } };
test('拒绝重名、未知应用、无效预览、外链和越界路径，不覆盖原版', () => {
  for (const patch of [
    { id: 'wuwa' }, { id: 'classic' }, { id: 'tactical' }, { id: '__proto__' }, { id: 'bad name' },
    { label: ' ' }, { icons: {} }, { icons: { wrong: 'f.png' } }, { preview: ['cg'] },
    ...['../avatar.png', '/a.jpg', 'https://example.org/x.svg', 'a.js', 'a.webp?x', 'a/../b.png']
      .map(feixun => ({ icons: { feixun } })),
  ]) assert.equal(registerAppIconPack({ ...example, ...patch }), false);
  assert.equal(iconStyle(example.id), 'classic');
  assert.equal(registerAppIconPack(example), true);
  assert.equal(registerAppIconPack(example), false);
  assert.equal(iconStyle(example.id), example.id);
});

function mockTile(homeApp, decode) {
  return {
    parentElement: { dataset: { homeApp } }, dataset: {}, isConnected: true,
    ownerDocument: { location: { protocol: 'file:' }, createElement: () => ({ decode }) },
    querySelector() { return this.firstElementChild; },
    insertAdjacentHTML(pos, svg) {
      const parent = this;
      this.firstElementChild = {
        svg, parentElement: parent,
        remove() { this.parentElement = null; parent.firstElementChild = null; },
        replaceWith(image) { this.remove(); parent.firstElementChild = Object.assign(image, { parentElement: parent, remove: this.remove }); },
      };
    },
  };
}

test('鸣潮桌面十个图标都使用内置图案和银色描边，飞讯也无需加载外部图片', () => {
  const requested = [];
  const tiles = DEFAULT_LAYOUT.split(',').filter(Boolean).map(id => mockTile(id, () => requested.push(id)));
  const apps = { dataset: {}, querySelectorAll: () => tiles };
  paintAppIcons(apps);
  assert.equal(apps.dataset.style, 'wuwa');
  assert.deepEqual(requested, []);
  assert.equal(tiles.length, 10);
  assert.equal(new Set(tiles.map(t => t.firstElementChild.svg)).size, 10);
  for (const tile of tiles) {
    assert.equal(tile.dataset.style, 'wuwa');
    assert.match(tile.firstElementChild.svg, /url\(#fx-ww-edge\)/);
    assert.match(tile.firstElementChild.svg, /url\(#fx-ww-face\)/);
  }
});

test('局部换图时未提供和加载失败的图保留原版，迟到的图片不覆盖新选择', async () => {
  const id = 'test-harbor';
  assert.equal(registerAppIconPack({ id, label: '海港', icons: {
    me: 'harbor/me.png', forum: 'harbor/forum.svg', radio: 'harbor/radio.webp',
  } }), true);
  let finish;
  const pending = new Promise(resolve => { finish = resolve; });
  const tiles = [
    mockTile('me', async () => {}), mockTile('forum', async () => { throw new Error('缺图'); }),
    mockTile('radio', () => pending), mockTile('wallet'),
  ];
  const apps = { dataset: {}, querySelectorAll: () => tiles };
  paintAppIcons(apps, id);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(tiles[0].firstElementChild.src, '../TerminalIcons/harbor/me.png');
  assert.deepEqual(tiles.map(t => t.dataset.style), ['image', 'classic', 'classic', 'classic']);
  paintAppIcons(apps, 'tactical');
  finish();
  await pending;
  assert.ok(tiles.every(tile => tile.dataset.style === 'tactical' && tile.firstElementChild.svg));
});
