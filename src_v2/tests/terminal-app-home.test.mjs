import test from 'node:test';
import assert from 'node:assert/strict';
import { bindMobileHome, setAppIcons, setAppLayout, setDesktopHome, setPhoneHome, updateHomeMessages, usesClassicHome } from '../packages/terminal/ui/shell/mobile-home.js';
import { paintAppIcons } from '../packages/terminal/ui/shell/app-icons.js';
import { appLayout, DEFAULT_LAYOUT, GRID_SIZE, moveApp } from '../packages/terminal/ui/shell/app-layout.js';
import { appWallpaper, readAppWallpaper, saveAppWallpaper, writeWallpaper } from '../packages/terminal/core/chat-wallpapers.js';
import { ensureTerminalRoutesRegistered } from '../packages/terminal/ui/kit/view-routes.js';
import { navigateTo, getNavStack, goBack, reconcileUiState, resetRouter } from '../packages/terminal/ui/shell/shell-router.js';

function mountHome(t) {
  const previous = globalThis.window;
  t.after(() => {
    if (previous) globalThis.window = previous;
    else delete globalThis.window;
  });
  const handlers = {};
  const store = { add() {}, listen(el, type, fn) { handlers[type] = fn; } };
  const items = new Map();
  const panel = { dataset: {}, classList: { contains: () => false } };
  const variables = {};
  const win = globalThis.window = {
    matchMedia: () => ({ matches: true }),
    localStorage: { setItem: (k, v) => items.set(k, v), getItem: k => items.get(k) },
    document: { getElementById: () => panel, querySelector: () => null },
    getVariables: () => variables,
  };
  const bind = () => bindMobileHome(store, panel, () => {}, () => {});
  const change = (value, name = 'fx-phone-home') => handlers.change({ target: { name, checked: true, value } });
  bind();
  return { panel, win, variables, bind, change, items };
}

test('手机默认显示 iOS 桌面，保留已选桌面，电脑不会改写手机偏好', t => {
  const { panel, win, variables, bind, change, items } = mountHome(t);
  const mode = () => panel.dataset.phoneHome;
  assert.equal(mode(), 'ios');
  assert.equal(items.size, 0);
  change('wind');
  bind();
  assert.equal(mode(), 'wind');
  change('apps');
  assert.equal(mode(), 'apps');
  panel.dataset = {};
  bind();
  assert.equal(mode(), 'apps');
  win.matchMedia = () => ({ matches: false });
  change('wind');
  assert.equal(mode(), 'apps');
  win.matchMedia = () => ({ matches: true });
  change('wind');
  bind();
  assert.equal(mode(), 'wind');
  assert.deepEqual(variables, {});
  change('ios');
  assert.equal(items.get('wuwa.fx.phoneHome'), 'ios');
  bind();
  assert.equal(mode(), 'ios');
  win.localStorage.getItem = () => 'invalid';
  bind();
  assert.equal(mode(), 'ios');
  win.localStorage.getItem = () => { throw new Error('storage disabled'); };
  bind();
  assert.equal(mode(), 'ios');
});

test('经典桌面可分别在手机、电脑上选择，重开或恢复默认时互不覆盖', t => {
  const { panel, win, bind, change, items } = mountHome(t);
  let phone = true;
  win.matchMedia = () => ({ matches: phone });
  const classic = () => usesClassicHome(panel);
  assert.equal(panel.dataset.desktopHome, 'wind');
  change('classic', 'fx-desktop-home');
  assert.equal(items.size, 0);
  change('classic');
  bind();
  assert.equal(classic(), true);
  phone = false;
  assert.equal(classic(), false);
  change('classic', 'fx-desktop-home');
  change('wind');
  panel.dataset = {};
  bind();
  assert.equal(classic(), true);
  assert.equal(panel.dataset.phoneHome, 'classic');
  setDesktopHome(panel);
  bind();
  assert.equal(panel.dataset.desktopHome, 'wind');
  assert.equal(classic(), false);
  phone = true;
  assert.equal(classic(), true);
  setPhoneHome(panel);
  assert.equal(panel.dataset.phoneHome, 'ios');
  items.set('wuwa.fx.desktopHome', 'unknown');
  bind();
  assert.equal(panel.dataset.desktopHome, 'wind');
});

test('应用桌面默认使用鸣潮图标，保留用户选择，移除的扩展包回退到原版', t => {
  const { panel, win, bind, change, variables, items } = mountHome(t);
  const icons = value => change(value, 'fx-app-icons');
  assert.equal(panel.dataset.appIcons, 'wuwa');
  assert.equal(items.size, 0);
  change('wind');
  icons('tactical');
  assert.equal(panel.dataset.appIcons, 'wuwa');
  change('apps');
  icons('tactical');
  change('wind');
  bind();
  assert.equal(panel.dataset.appIcons, 'tactical');
  change('apps');
  win.matchMedia = () => ({ matches: false });
  icons('classic');
  bind();
  assert.equal(panel.dataset.appIcons, 'tactical');
  win.matchMedia = () => ({ matches: true });
  icons('classic');
  bind();
  assert.equal(panel.dataset.appIcons, 'classic');
  assert.equal(panel.dataset.phoneHome, 'apps');
  assert.deepEqual(variables, {});
  for (const bad of ['unknown', '__proto__', 'constructor']) {
    items.set('wuwa.fx.appIcons', bad);
    bind();
    assert.equal(panel.dataset.appIcons, 'classic');
  }
  win.localStorage.getItem = () => { throw new Error('storage disabled'); };
  bind();
  assert.equal(panel.dataset.appIcons, 'wuwa');
});

test('恢复默认和首次读取返回 null 时都显示 iOS 桌面', t => {
  const { panel, win, items, bind, change } = mountHome(t);
  win.localStorage.getItem = k => items.get(k) ?? null;
  bind();
  assert.equal(panel.dataset.phoneHome, 'ios');
  assert.equal(panel.dataset.appIcons, 'wuwa');
  change('apps');
  change('classic', 'fx-app-icons');
  assert.equal(panel.dataset.appIcons, 'classic');
  change('wind');
  setPhoneHome(panel);
  setAppIcons(panel);
  panel.dataset = {};
  bind();
  assert.equal(panel.dataset.phoneHome, 'ios');
  assert.equal(panel.dataset.appIcons, 'wuwa');
});

test('十个应用可成套换图，保留角标，重复刷新不重画', () => {
  const apps = ['moments', 'forum', 'radio', 'bounty', 'oracle', 'wallet', 'feixun', 'cg', 'me', 'settings'];
  let draws = 0;
  const icons = apps.map((id, i) => ({
    parentElement: { dataset: i < 6 ? { homeApp: id } : { appTab: id } },
    dataset: {}, badge: '4', svg: '',
    querySelector(selector) {
      assert.equal(selector, 'svg, img');
      return this.svg ? { remove: () => { this.svg = ''; } } : null;
    },
    insertAdjacentHTML(where, svg) {
      assert.equal(where, 'afterbegin');
      assert.equal(this.svg, '');
      this.svg = svg;
      draws++;
    },
  }));
  const root = { dataset: {}, querySelectorAll: () => icons };
  for (const style of ['wuwa', 'classic', 'tactical', 'wuwa']) {
    paintAppIcons(root, style);
    paintAppIcons(root, style);
    assert.equal(new Set(icons.map(icon => icon.svg)).size, 10);
    for (const icon of icons) {
      assert.equal(icon.dataset.style, style);
      assert.equal(icon.badge, '4');
      assert.equal(icon.svg.includes('#ff790e'), style === 'tactical');
    }
  }
  assert.equal(draws, 40);
});

test('桌面图标可以拖到空位、跨栏互换、再拖回原位，越界或空位起拖不改布局', () => {
  const changed = moveApp(DEFAULT_LAYOUT, 0, 7);
  assert.equal(appLayout(changed)[0], '');
  assert.equal(appLayout(changed)[7], 'moments');
  const swapped = moveApp(changed, GRID_SIZE, 7);
  assert.equal(appLayout(swapped)[7], 'feixun');
  assert.equal(appLayout(swapped)[GRID_SIZE], 'moments');
  assert.equal(moveApp(swapped, 0, 7), swapped);
  for (const other of [-1, 7, 16, 3.5, NaN]) assert.equal(moveApp(swapped, 7, other), swapped);
  assert.equal(moveApp(moveApp(swapped, 7, GRID_SIZE), 7, 0), DEFAULT_LAYOUT);
});

test('保存的排列必须包含所有应用且不重复，异常时恢复默认入口', () => {
  for (const bad of [
    null, {}, '', DEFAULT_LAYOUT + ',', DEFAULT_LAYOUT.replace('settings', 'me'),
    DEFAULT_LAYOUT.replace('me,settings', 'me,other'), DEFAULT_LAYOUT.replace(',,', ',cg,'),
  ]) assert.equal(appLayout(bad).join(','), DEFAULT_LAYOUT);
});

test('图标位置仅在本机保存，切换风格与风车桌面时保留，单独恢复位置不重置其他选项', t => {
  const { panel, items, variables, change, bind } = mountHome(t);
  panel.querySelector = () => null;
  change('apps');
  const positions = moveApp(DEFAULT_LAYOUT, 15, 8);
  setAppLayout(panel, positions);
  change('tactical', 'fx-app-icons');
  change('wind');
  panel.dataset = {};
  bind();
  change('apps');
  assert.equal(panel.dataset.appLayout, positions);
  assert.equal(items.get('wuwa.fx.appLayout'), positions);
  setAppLayout(panel);
  bind();
  assert.deepEqual(panel.dataset, { phoneHome: 'apps', desktopHome: 'wind', appIcons: 'tactical', appLayout: DEFAULT_LAYOUT });
  assert.deepEqual(variables, {});
});

test('应用壁纸只接受酒馆上传路径或图片直链，亮度和模糊有上下限', () => {
  assert.deepEqual(appWallpaper(), { src: '', brightness: 100, blur: 0 });
  const src = 'user/images/wuwa-wallpapers/fx-123.webp';
  assert.deepEqual(appWallpaper({ src, brightness: 151, blur: -1 }), { src: '/' + src, brightness: 150, blur: 0 });
  assert.deepEqual(appWallpaper({ brightness: -50, blur: 200 }), { src: '', brightness: 20, blur: 20 });
  for (const bad of ['file:///a', 'data:image/png;base64,abcd', 'https://user:pass@example.org/a', '/user/images/other/x.jpg', '//host/path', 42]) {
    assert.deepEqual(appWallpaper({ src: bad, brightness: NaN, blur: '2px' }), appWallpaper());
  }
});

test('应用壁纸和效果按账号保存，切换设备后能读取，重置与聊天背景相互独立', async t => {
  const { win, variables } = mountHome(t);
  const src = 'https://images.example/wall.jpg';
  const chat = { all: { value: 'default' }, 'chat:今汐': { value: 'inherit' } };
  variables.fx_chat_wallpapers = chat;
  win.updateVariablesWith = (update, options) => {
    assert.deepEqual(options, { type: 'global' });
    Object.assign(variables, update(variables));
  };
  await saveAppWallpaper({ src });
  await saveAppWallpaper({ brightness: 73 });
  await saveAppWallpaper({ blur: 5 });
  const second = structuredClone(variables);
  win.getVariables = ({ type }) => type === 'global' ? second : {};
  assert.deepEqual(readAppWallpaper(), { src, brightness: 73, blur: 5 });
  win.getVariables = () => variables;
  await saveAppWallpaper(appWallpaper());
  assert.deepEqual(variables.fx_chat_wallpapers, chat);
  await saveAppWallpaper({ src });
  await writeWallpaper('', { value: 'default' }, true);
  assert.equal(readAppWallpaper().src, src);
  win.updateVariablesWith = () => {};
  await assert.rejects(saveAppWallpaper({ blur: 10 }), /未能保存/);
  assert.equal(readAppWallpaper().blur, 0);
});

test('应用桌面复用飞讯未读数，不读风车图片，不清空消息，电脑不更新隐藏图标', t => {
  const { panel, variables, change } = mountHome(t);
  const mark = {};
  const tile = { querySelector: () => mark, setAttribute(k, v) { this[k] = v; } };
  panel.querySelector = () => ({ querySelector: () => tile });
  change('apps');
  variables.fx_unread = { '今汐': 90, '守岸人': 11 };
  updateHomeMessages();
  assert.equal(mark.textContent, '99+');
  assert.equal(mark.hidden, false);
  assert.match(tile['aria-label'], /101条未读/);
  assert.equal(variables.fx_unread['今汐'], 90);
  panel.classList.contains = cls => cls === 'fx-desktop';
  variables.fx_unread = {};
  updateHomeMessages();
  assert.equal(mark.hidden, false);
  panel.classList.contains = () => false;
  updateHomeMessages();
  assert.equal(mark.hidden, true);
});

test('应用桌面直达子页后返回桌面，从原有入口进入时仍返回原来的列表', t => {
  ensureTerminalRoutesRegistered();
  t.after(resetRouter);
  for (const app of ['moments', 'forum', 'oracle', 'bounty']) {
    const route = 'discover:' + app;
    const entries = ['mobile:home', 'discover:main'];
    if (app === 'oracle') entries.push('mobile:settings');
    for (const start of entries) {
      navigateTo(start);
      navigateTo(route);
      reconcileUiState();
      assert.deepEqual(getNavStack().map(f => f.routeId), [start, route]);
      assert.ok(goBack());
      assert.equal(getNavStack()[0].routeId, start);
    }
  }
});
