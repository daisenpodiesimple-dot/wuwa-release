import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { IOS_APPS, iosLayout, placeIosApp } from '../packages/terminal/ui/shell/ios-layout.js';
import { setPhoneHome } from '../packages/terminal/ui/shell/mobile-home.js';

test('手机默认使用 iOS，切换桌面保留应用桌面的图标排列和风格', () => {
  const panel = { dataset: { appLayout: 'original', appIcons: 'tactical' } };
  for (const [choice, expected] of [['apps', 'apps'], ['ios', 'ios'], ['wind', 'wind'], [undefined, 'ios']]) {
    setPhoneHome(panel, choice, false);
    assert.equal(panel.dataset.phoneHome, expected);
    assert.equal(panel.dataset.appLayout, 'original');
    assert.equal(panel.dataset.appIcons, 'tactical');
  }
});

test('主屏和底栏共十个应用，余下三个保留在应用库', () => {
  const { grid, dock } = iosLayout();
  assert.equal(grid.length, 6);
  assert.equal(dock.length, 4);
  assert.deepEqual(Object.keys(IOS_APPS).filter(id => ![...grid, ...dock].includes(id)), ['radio', 'me', 'api']);
});

test('拖入已满的底栏时末位回主屏，移入应用库、放回、重新载入不丢应用', () => {
  const original = iosLayout();
  const moved = placeIosApp(original, 'wallet', 'dock', 1);
  assert.deepEqual(moved.dock, ['feixun', 'wallet', 'moments', 'forum']);
  assert.equal(moved.grid[0], 'plot');
  assert.deepEqual(original, iosLayout());
  const hidden = placeIosApp(moved, 'settings', 'more');
  assert.equal(hidden.grid.includes('settings'), false);
  const restored = placeIosApp(hidden, 'settings', 'grid');
  assert.deepEqual(iosLayout(JSON.parse(JSON.stringify(restored))), moved);
  assert.equal(new Set([...moved.dock, ...moved.grid]).size, 10);
});

test('忽略损坏的桌面位置，允许空主屏，不接受重复和未知项', () => {
  assert.deepEqual(iosLayout({ grid: 4 }), iosLayout());
  const {grid, dock} = iosLayout({ grid: ['api', 'api', 'new', 'constructor'], dock: ['api', null, 'me'] });
  assert.deepEqual(grid, []);
  assert.deepEqual(dock, ['api', 'me']);
  assert.deepEqual(iosLayout({ grid: [], dock: [] }).dock, []);
});

test('浅色和深色图标一一对应，三个个人头像都已提供', async () => {
  const names = [...Object.values(IOS_APPS).map(([file]) => file), '09_me_female', '09_me_male'];
  assert.equal(new Set(names).size, 15);
  for (const theme of ['light', 'dark']) for (const file of names) {
    const url = new URL('../../TerminalIcons/ios/' + theme + '/' + file + '.svg', import.meta.url);
    const svg = await readFile(url, 'utf8');
    assert.match(svg, /<svg\b[^>]*viewBox="0 0 128 128"/);
    assert.doesNotMatch(svg, /<script|<foreignObject|\son\w+=|href=["'](?!#)/i);
  }
});
