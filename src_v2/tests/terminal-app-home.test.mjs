import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { bindMobileHome, setDesktopHome, setPhoneHome, updateHomeMessages, usesClassicHome } from '../packages/terminal/ui/shell/mobile-home.js';
import { bindAppWallpaper } from '../packages/terminal/ui/shell/app-wallpaper.js';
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

test('手机默认显示 iOS 桌面，旧值 wind/apps 归一化为 ios，电脑不会改写手机偏好', t => {
  const { panel, win, variables, bind, change, items } = mountHome(t);
  const mode = () => panel.dataset.phoneHome;
  assert.equal(mode(), 'ios');
  assert.equal(items.size, 0);
  change('classic');
  bind();
  assert.equal(mode(), 'classic');
  change('wind');
  assert.equal(mode(), 'ios');
  change('apps');
  assert.equal(mode(), 'ios');
  change('classic');
  panel.dataset = {};
  bind();
  assert.equal(mode(), 'classic');
  win.matchMedia = () => ({ matches: false });
  change('ios');
  assert.equal(mode(), 'classic');
  win.matchMedia = () => ({ matches: true });
  change('ios');
  assert.equal(items.get('wuwa.fx.phoneHome'), 'ios');
  bind();
  assert.equal(mode(), 'ios');
  assert.deepEqual(variables, {});
  win.localStorage.getItem = () => 'invalid';
  bind();
  assert.equal(mode(), 'ios');
  win.localStorage.getItem = () => { throw new Error('storage disabled'); };
  bind();
  assert.equal(mode(), 'ios');
});

test('经典布局与手机桌面在手机、电脑端各自独立默认与保存，重开或恢复默认时互不覆盖', t => {
  const { panel, win, bind, change, items } = mountHome(t);
  let phone = true;
  win.matchMedia = () => ({ matches: phone });
  const classic = () => usesClassicHome(panel);
  assert.equal(panel.dataset.phoneHome, 'ios');
  assert.equal(panel.dataset.desktopHome, 'classic');
  assert.equal(classic(), false);
  phone = false;
  assert.equal(classic(), true);
  phone = true;
  change('ios', 'fx-desktop-home');
  assert.equal(items.size, 0);
  change('classic');
  bind();
  assert.equal(classic(), true);
  assert.equal(panel.dataset.phoneHome, 'classic');
  assert.equal(panel.dataset.desktopHome, 'classic');
  phone = false;
  change('ios', 'fx-desktop-home');
  change('ios');
  panel.dataset = {};
  bind();
  assert.equal(classic(), false);
  assert.equal(panel.dataset.desktopHome, 'ios');
  assert.equal(panel.dataset.phoneHome, 'classic');
  setDesktopHome(panel);
  bind();
  assert.equal(panel.dataset.desktopHome, 'classic');
  assert.equal(classic(), true);
  phone = true;
  assert.equal(classic(), true);
  setPhoneHome(panel);
  assert.equal(panel.dataset.phoneHome, 'ios');
  assert.equal(panel.dataset.desktopHome, 'classic');
  items.set('wuwa.fx.desktopHome', 'unknown');
  items.set('wuwa.fx.homeMode', 'ios');
  bind();
  assert.equal(panel.dataset.desktopHome, 'classic');
  assert.equal(panel.dataset.phoneHome, 'ios');
});

test('恢复默认和首次读取返回 null 时手机默认手机桌面、PC 默认经典布局且互不干扰', t => {
  const { panel, win, items, bind, change } = mountHome(t);
  win.localStorage.getItem = k => items.get(k) ?? null;
  bind();
  assert.equal(panel.dataset.phoneHome, 'ios');
  assert.equal(panel.dataset.desktopHome, 'classic');
  change('classic');
  assert.equal(panel.dataset.phoneHome, 'classic');
  assert.equal(panel.dataset.desktopHome, 'classic');
  setPhoneHome(panel);
  panel.dataset = {};
  bind();
  assert.equal(panel.dataset.phoneHome, 'ios');
  assert.equal(panel.dataset.desktopHome, 'classic');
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

test('iOS 桌面在手机与桌面两端均复用飞讯未读数，且不清空消息', t => {
  const { panel, variables, change } = mountHome(t);
  const mark = {};
  const tile = { querySelector: () => mark, setAttribute(k, v) { this[k] = v; } };
  panel.querySelector = () => ({ querySelector: () => tile });
  change('ios');
  variables.fx_unread = { '今汐': 90, '守岸人': 11 };
  updateHomeMessages();
  assert.equal(mark.textContent, '99+');
  assert.equal(mark.hidden, false);
  assert.match(tile['aria-label'], /101条未读/);
  assert.equal(variables.fx_unread['今汐'], 90);
  panel.classList.contains = cls => cls === 'fx-desktop';
  updateHomeMessages();
  assert.equal(mark.textContent, '99+');
  assert.equal(mark.hidden, false);
  variables.fx_unread = {};
  updateHomeMessages();
  assert.equal(mark.hidden, true);
});

test('应用桌面直达子页后返回桌面，从原有入口进入时仍返回原来的列表', t => {
  const { panel } = mountHome(t);
  ensureTerminalRoutesRegistered();
  t.after(resetRouter);
  for (const app of ['moments', 'forum', 'oracle', 'bounty']) {
    const route = 'discover:' + app;
    const entries = ['mobile:home', 'discover:main'];
    if (app === 'oracle') entries.push('mobile:settings');
    for (const start of entries) {
      panel.dataset.homeMode = start === 'mobile:home' ? 'ios' : 'classic';
      navigateTo(start);
      navigateTo(route);
      reconcileUiState();
      assert.deepEqual(getNavStack().map(f => f.routeId), [start, route]);
      assert.ok(goBack());
      assert.equal(getNavStack()[0].routeId, start);
    }
  }
});

function readTerminalText(relPath) {
  return readFileSync(new URL(`../packages/terminal/${relPath}`, import.meta.url), 'utf8');
}

function mountWallpaperRoot(t, initialWallpaper) {
  const { win, variables } = mountHome(t);
  if (initialWallpaper) variables.fx_app_wallpaper = structuredClone(initialWallpaper);
  win.updateVariablesWith = (update, options) => {
    assert.deepEqual(options, { type: 'global' });
    Object.assign(variables, update(variables));
  };

  const listeners = new Map();
  const store = {
    add() {},
    listen(el, type, fn) {
      if (!listeners.has(el)) listeners.set(el, new Map());
      listeners.get(el).set(type, fn);
    },
  };
  const makeSlider = (min, max, value) => ({
    min: String(min),
    max: String(max),
    value: String(value),
    style: { setProperty(k, v) { this[k] = v; } },
    previousElementSibling: { querySelector: () => ({ textContent: '' }) },
  });
  const fields = { disabled: false };
  const wall = {
    style: {},
    querySelector: () => null,
    ownerDocument: {
      createElement: () => ({
        setAttribute() {},
        getAttribute() { return ''; },
        remove() {},
        decode: () => Promise.resolve(),
      }),
    },
    append() {},
  };
  const file = { value: '', files: [], click() {} };
  const link = { value: '' };
  const dimSub = { textContent: '仅在深色模式下降低壁纸亮度' };
  const note = { textContent: '支持本地图片或图片直链，保存在当前酒馆' };
  const stateBadge = { textContent: '默认壁纸' };
  const light = makeSlider(20, 150, 100);
  const blur = makeSlider(0, 20, 0);
  const applyBtn = {};
  const uploadBtn = {};
  const resetBtn = {};
  const dimEl = { checked: false };
  const mask = makeSlider(0, 100, 0);
  mask.parentElement = { style: { display: 'block' } };
  const sample = { style: { setProperty(k, v) { this[k] = v; } } };
  const map = {
    fieldset: fields,
    '.fx-app-wall': wall,
    'input[type=file]': file,
    'input[type=url]': link,
    'small[role="status"]': note,
    small: dimSub,
    '#fx-paper-state': stateBadge,
    'summary span': stateBadge,
    '#fx-paper-light': light,
    '#fx-paper-blur': blur,
    '#fx-paper-dark-dim': dimEl,
    '#fx-paper-mask-opacity': mask,
    '.fx-paper-preview': sample,
    '#fx-paper-apply': applyBtn,
    '#fx-paper-upload': uploadBtn,
    '#fx-paper-reset': resetBtn,
  };
  const root = { open: false, querySelector: sel => map[sel] ?? null, closest: () => null };
  bindAppWallpaper(root, store);
  const fire = (el, type, ev = {}) => listeners.get(el)?.get(type)?.(ev);
  return { root, link, note, dimSub, stateBadge, applyBtn, resetBtn, dimEl, mask, sample, fire };
}

test('设置与桌面模板文案已清除同账号同步/账号与资料/iOS 桌面并保留兼容值', () => {
  const homeSettings = readTerminalText('ui/shell/home-settings.html');
  const mobileHome = readTerminalText('ui/shell/mobile-home.html');
  const appPaper = readTerminalText('ui/shell/app-wallpaper.html');
  const settingsGeneral = readTerminalText('ui/templates/settings-general.html');
  const settingsViews = readTerminalText('ui/templates/settings-views.html');
  const panelHtml = readTerminalText('ui/templates/panel.html');

  for (const html of [homeSettings, mobileHome, appPaper, settingsGeneral, settingsViews, panelHtml]) {
    assert.doesNotMatch(html, /同账号/);
    assert.doesNotMatch(html, /账号与资料/);
    assert.doesNotMatch(html, /iOS 桌面/);
  }
  assert.equal((homeSettings.match(/<span>手机桌面<\/span>/g) || []).length, 2);
  assert.equal((homeSettings.match(/value="ios"/g) || []).length, 2);
  assert.match(mobileHome, /aria-label="手机桌面"/);
  assert.match(homeSettings, /id="fx-home-reset-layout"[^>]*data-action="ios-reset-layout"/);
  assert.match(homeSettings, /恢复默认排列/);
  assert.match(appPaper, /<div class="fx-paper-dim-row">[\s\S]*?<label class="fx-toggle"><input type="checkbox" id="fx-paper-dark-dim"[^>]*><span class="fx-slider"><\/span><\/label>/);
  assert.doesNotMatch(appPaper, /<label class="fx-paper-dim-row">/);
  assert.match(appPaper, /深色壁纸压暗/);
  assert.match(appPaper, /仅在深色模式下降低壁纸亮度/);
  assert.match(appPaper, /<summary>桌面壁纸<span id="fx-paper-state">默认壁纸<\/span><\/summary>/);
  assert.match(appPaper, /<small role="status">支持本地图片或图片直链，保存在当前酒馆<\/small>/);
  assert.match(settingsViews, /<small>支持本地图片或图片直链，保存在当前酒馆<\/small>/);
  assert.match(settingsGeneral, /<option value="ios">IOS原生<\/option>/);
  assert.match(panelHtml, /title="个人资料"/);
  assert.match(panelHtml, /<span>个人资料<\/span>/);
});

test('桌面壁纸状态徽标在挂载、应用链接与恢复默认时动态切换', async t => {
  const empty = mountWallpaperRoot(t);
  assert.equal(empty.stateBadge.textContent, '默认壁纸');

  empty.root.open = true;
  empty.fire(empty.root, 'toggle');
  assert.equal(empty.note.textContent, '支持本地图片或图片直链，保存在当前酒馆');
  assert.equal(empty.dimSub.textContent, '仅在深色模式下降低壁纸亮度', '展开壁纸面板不得覆盖深色壁纸压暗副标题');
  assert.doesNotMatch(empty.note.textContent, /同账号/);
  assert.equal(empty.stateBadge.textContent, '默认壁纸');

  empty.link.value = 'https://images.example/custom-wall.webp';
  await empty.fire(empty.applyBtn, 'click');
  assert.equal(empty.stateBadge.textContent, '自定义壁纸');
  assert.equal(empty.dimSub.textContent, '仅在深色模式下降低壁纸亮度');

  await empty.fire(empty.resetBtn, 'click');
  assert.equal(empty.stateBadge.textContent, '默认壁纸');

  const preset = mountWallpaperRoot(t, { src: 'https://images.example/saved.jpg', brightness: 90, blur: 2 });
  assert.equal(preset.stateBadge.textContent, '自定义壁纸');

  // 深色壁纸压暗开关双向同步
  assert.equal(preset.dimEl.checked, true);
  preset.dimEl.checked = false;
  preset.fire(preset.dimEl, 'change');
  preset.root.open = true;
  preset.fire(preset.root, 'toggle');
  assert.equal(preset.dimEl.checked, false);
});

test('深色压暗默认开启，拖动实时预览，关闭后保留强度，壁纸重置恢复默认', async t => {
  const { root, dimEl, mask, sample, resetBtn, fire } = mountWallpaperRoot(t);
  const alpha = () => sample.style['--ios-dim-alpha'];
  assert.equal(dimEl.checked, true);
  assert.equal(alpha(), '0.65');
  root.open = true;
  for (const pct of [0, 100, 35]) {
    mask.value = String(pct);
    fire(mask, 'input');
    assert.equal(alpha(), String(pct / 100));
    fire(mask, 'change');
    fire(root, 'toggle');
    assert.equal(mask.value, String(pct));
  }
  dimEl.checked = false;
  fire(dimEl, 'change');
  assert.equal(mask.parentElement.hidden, true);
  assert.equal(alpha(), '0');
  dimEl.checked = true;
  fire(dimEl, 'change');
  assert.equal(alpha(), '0.35');
  dimEl.checked = false;
  fire(dimEl, 'change');
  await fire(resetBtn, 'click');
  assert.equal(dimEl.checked, true);
  assert.equal(mask.parentElement.hidden, false);
  assert.equal(alpha(), '0.65');
});

test('桌面壁纸亮度与模糊滑块统一复用加固后的 .fx-set-slider 样式', () => {
  const appHomeCss = readTerminalText('ui/styles/app-home.css');
  const modalsCss = readTerminalText('ui/styles/modals-settings.css');

  assert.doesNotMatch(appHomeCss, /height:\s*40px/);
  assert.doesNotMatch(appHomeCss, /::-webkit-slider-thumb/);
  assert.match(appHomeCss, /#fx-app-paper input\[type="range"\]\.fx-set-slider\s*\{\s*margin:\s*10px 0 16px;\s*pointer-events:\s*auto;\s*touch-action:\s*pan-y;\s*\}/);

  assert.match(modalsCss, /\.fx-set-scope input\[type="range"\]\.fx-set-slider\s*\{[^}]*height:\s*4px;[^}]*min-height:\s*0;[^}]*padding:\s*0;[^}]*border:\s*0;[^}]*box-shadow:\s*none;/);
  assert.match(modalsCss, /\.fx-set-scope input\[type="range"\]\.fx-set-slider::-webkit-slider-runnable-track\s*\{[^}]*height:\s*4px;[^}]*background:\s*transparent;/);
  assert.match(modalsCss, /\.fx-set-scope input\[type="range"\]\.fx-set-slider::-webkit-slider-thumb\s*\{[^}]*width:\s*14px;[^}]*height:\s*14px;[^}]*margin-top:\s*-5px;/);
  assert.match(modalsCss, /\.fx-set-scope input\[type="range"\]\.fx-set-slider::-moz-range-track\s*\{/);
  assert.match(modalsCss, /\.fx-set-scope input\[type="range"\]\.fx-set-slider::-moz-range-progress\s*\{/);
  assert.match(modalsCss, /\.fx-set-scope input\[type="range"\]\.fx-set-slider::-moz-range-thumb\s*\{/);
  assert.match(modalsCss, /\.fx-set-scope \.fx-refresh-count-box input\[type="range"\]\.fx-set-slider\s*\{/);
});

test('桌面图标排列重置行与点击逻辑仅在手机桌面模式下生效', () => {
  const appHomeCss = readTerminalText('ui/styles/app-home.css');
  const mobileHomeJs = readTerminalText('ui/shell/mobile-home.js');

  assert.match(appHomeCss, /#fx-main-panel \.fx-home-reset-row,\s*#fx-app-paper\s*\{\s*display:\s*none;\s*\}/);
  assert.match(appHomeCss, /#fx-main-panel:not\(\.fx-classic\)\[data-home-mode="ios"\] \.fx-home-reset-row\s*\{\s*display:\s*flex;\s*\}/);
  assert.match(appHomeCss, /#fx-app-paper \+ \.fx-set-srow,\s*#fx-app-paper \+ \.fx-set-row\s*\{\s*border-top:\s*1px solid var\(--s-line-soft\);\s*\}/);
  assert.match(mobileHomeJs, /\[data-action="ios-reset-layout"\][\s\S]*?if\s*\(usesClassicHome\(panel\)\)\s*return;/);
});
