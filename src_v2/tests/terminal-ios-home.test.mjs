import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { IOS_APPS, IOS_LAYOUT_SCHEMA, iosLayout, placeIosApp, computeFlipDelta, bindIosGestures } from '../packages/terminal/ui/shell/ios-layout.js';
import { DisposableStore } from '../shared/utils/dom.js';
import { bindIosHome, isIosHomeMode, renderIosHome, resolveDevIosIconUrl, toggleIosQuickControl, resetIosHomeLayout, getIosHomeDim, setIosHomeDim } from '../packages/terminal/ui/shell/ios-home.js';
import { animateAppOpen, animateAppClose } from '../packages/terminal/ui/shell/ios-motion.js';
import { hostAction, readWorldbookQuickState } from '../packages/terminal/ui/shell/ios-widgets.js';
import { uiHooks, uiState } from '../packages/terminal/core/state.js';
import { getRadioConfig, resetRadioConfigCacheForTest } from '../packages/terminal/core/radio-config.js';
import { normalizeHomeMode, setPhoneHome, setDesktopHome, usesClassicHome } from '../packages/terminal/ui/shell/mobile-home.js';
import { buildDevIosIconsMap } from '../tools/dev-card-icons.mjs';

test('仅保留手机桌面与经典布局两种模式，旧版 wind/apps 映射为 ios，空值按端回退（手机 ios / PC classic）', () => {
  const panel = { dataset: { appLayout: 'original', appIcons: 'tactical' }, classList: { contains: () => false } };
  for (const [choice, phoneExpected, desktopExpected] of [
    ['apps', 'ios', 'ios'],
    ['wind', 'ios', 'ios'],
    ['ios', 'ios', 'ios'],
    ['classic', 'classic', 'classic'],
    [undefined, 'ios', 'classic'],
    ['unknown', 'ios', 'classic'],
  ]) {
    assert.equal(normalizeHomeMode(choice, 'ios'), phoneExpected);
    assert.equal(normalizeHomeMode(choice, 'classic'), desktopExpected);
    setPhoneHome(panel, choice, false);
    assert.equal(panel.dataset.phoneHome, phoneExpected);
    setDesktopHome(panel, choice, false);
    assert.equal(panel.dataset.desktopHome, desktopExpected);
    assert.equal(panel.dataset.appLayout, 'original');
    assert.equal(panel.dataset.appIcons, 'tactical');
  }
});

test('iOS 桌面在手机与桌面（居中/伴随）均启用，经典模式下关闭', () => {
  const makePanel = (classes, dataset) => ({
    dataset,
    classList: { contains: cls => classes.includes(cls) },
  });
  assert.equal(isIosHomeMode(makePanel(['fx-phone'], { phoneHome: 'ios', homeMode: 'ios' })), true);
  assert.equal(isIosHomeMode(makePanel(['fx-phone', 'fx-desktop'], { desktopHome: 'ios', homeMode: 'ios' })), true);
  assert.equal(isIosHomeMode(makePanel(['fx-phone', 'fx-desktop'], { desktopHome: 'ios', pcCompanion: 'right' })), true);
  assert.equal(isIosHomeMode(makePanel(['fx-phone', 'fx-desktop', 'fx-classic'], { desktopHome: 'classic', homeMode: 'classic' })), false);
  assert.equal(usesClassicHome(makePanel(['fx-phone', 'fx-desktop'], { desktopHome: 'ios', phoneHome: 'classic' }), true), false);
  assert.equal(usesClassicHome(makePanel(['fx-phone', 'fx-desktop'], { desktopHome: 'ios', phoneHome: 'classic' }), false), true);
});

test('主屏和底栏共十一个应用，电台与独立 API 保留在应用库，且支持 v1/v2→v3 安全迁移', () => {
  const def = iosLayout();
  assert.equal(def.v, 3);
  assert.equal(def.v, IOS_LAYOUT_SCHEMA);
  assert.deepEqual(def.dock, ['feixun', 'cg', 'me', 'settings']);
  assert.deepEqual(def.grid, ['moments', 'forum', 'bounty', 'oracle', 'wallet', 'plot', 'book']);
  assert.equal(def.labels, false);
  assert.equal(iosLayout({ grid: def.grid, dock: def.dock, labels: true }).labels, false);
  assert.deepEqual(Object.keys(IOS_APPS).filter(id => ![...def.grid, ...def.dock].includes(id)), ['radio', 'api']);
  const upV1 = iosLayout({ dock: ['feixun', 'moments', 'forum', 'plot'], grid: ['book', 'cg', 'bounty', 'oracle', 'wallet', 'settings'], dim: false, reverse: true });
  assert.deepEqual([upV1.v, upV1.dim, upV1.reverse], [3, false, true]);
  assert.deepEqual(upV1.dock, def.dock); assert.deepEqual(upV1.grid, def.grid);
  const upV2 = iosLayout({ v: 2, dock: ['feixun', 'plot', 'cg', 'settings'], grid: ['moments', 'forum', 'bounty', 'oracle', 'radio', 'wallet', 'book', 'me'], dim: false, reverse: true });
  assert.deepEqual([upV2.v, upV2.dim, upV2.reverse], [3, false, true]);
  assert.deepEqual(upV2.dock, def.dock); assert.deepEqual(upV2.grid, def.grid);
  const custom = iosLayout({ dock: ['feixun', 'cg', 'settings', 'plot'], grid: ['book', 'moments'], dim: false });
  assert.deepEqual([custom.v, custom.dim], [3, false]);
  assert.deepEqual(custom.dock, ['feixun', 'cg', 'settings', 'plot']); assert.deepEqual(custom.grid, ['book', 'moments']);
});

test('拖入已满的底栏时末位回主屏，移入应用库、放回、重新载入不丢应用', () => {
  const original = iosLayout();
  const moved = placeIosApp(original, 'wallet', 'dock', 1);
  assert.deepEqual(moved.dock, ['feixun', 'wallet', 'cg', 'me']);
  assert.equal(moved.grid[0], 'settings');
  assert.equal(moved.labels, false);
  assert.deepEqual(original, iosLayout());
  const hidden = placeIosApp(moved, 'me', 'more');
  assert.equal(hidden.dock.includes('me'), false);
  assert.equal(hidden.grid.includes('me'), false);
  const restored = placeIosApp(hidden, 'me', 'dock', 3);
  assert.deepEqual(iosLayout(JSON.parse(JSON.stringify(restored))), moved);
  assert.equal(new Set([...moved.dock, ...moved.grid]).size, 11);
});

test('忽略损坏的桌面位置，允许空主屏，不接受重复和未知项', () => {
  assert.deepEqual(iosLayout({ grid: 4 }), iosLayout());
  const { grid, dock } = iosLayout({ grid: ['api', 'api', 'new', 'constructor'], dock: ['api', null, 'me'] });
  assert.deepEqual(grid, []);
  assert.deepEqual(dock, ['api', 'me']);
  assert.deepEqual(iosLayout({ grid: [], dock: [] }).dock, []);
});

test('FLIP 偏移计算精确过滤微抖动并保留真实位移', () => {
  assert.deepEqual(computeFlipDelta({ left: 100, top: 200 }, { left: 100.2, top: 199.8 }), { dx: -0.2, dy: 0.2, moved: false });
  assert.deepEqual(computeFlipDelta({ left: 28, top: 300 }, { left: 120.5, top: 300 }), { dx: -92.5, dy: 0, moved: true });
});

test('浅色和深色共 30 个图标一一对应，含显式 128×128 尺寸、深色无白描边且无不安全内容', async () => {
  const names = [...Object.values(IOS_APPS).map(([file]) => file), '09_me_female', '09_me_male'];
  assert.equal(new Set(names).size, 15);
  for (const theme of ['light', 'dark']) {
    for (const file of names) {
      const url = new URL(`../../TerminalIcons/ios/${theme}/${file}.svg`, import.meta.url);
      const svg = await readFile(url, 'utf8');
      assert.match(svg, /<svg\b[^>]*width="128" height="128"[^>]*viewBox="0 0 128 128"/);
      assert.doesNotMatch(svg, /<script|<foreignObject|\son\w+=|href=["'](?!#)/i);
      if (theme === 'dark') {
        assert.doesNotMatch(svg, /v2d-[^"]*-rim/, `${theme}/${file}.svg 不得保留深色白描边渐变或路径`);
      }
      if (theme === 'light' && file === '08_wallet') {
        assert.match(svg, /v2g-wl-rim[\s\S]*?stop-opacity="0\.28"/);
        assert.doesNotMatch(svg, /v2g-wl-rim[\s\S]*?stop-opacity="0\.90"/);
      }
    }
  }
});

test('开发测试卡内嵌 iOS 图标映射与 __WUWA_DEV_IOS_ICONS__ 优先解析', t => {
  const workspaceRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
  const iconMap = buildDevIosIconsMap(workspaceRoot);
  assert.equal(Object.keys(iconMap).length, 30);
  assert.ok(iconMap['ios/dark/01_feixun.svg']?.startsWith('data:image/svg+xml;charset=utf-8,'));
  assert.ok(iconMap['ios/light/08_wallet.svg']?.startsWith('data:image/svg+xml;charset=utf-8,'));
  const decoded = decodeURIComponent(iconMap['ios/dark/01_feixun.svg'].slice('data:image/svg+xml;charset=utf-8,'.length));
  assert.match(decoded, /width="128" height="128"/);
  assert.doesNotMatch(decoded, /v2d-feixun-rim/);

  const prevIcons = globalThis.__WUWA_DEV_IOS_ICONS__;
  t.after(() => {
    if (prevIcons === undefined) delete globalThis.__WUWA_DEV_IOS_ICONS__;
    else globalThis.__WUWA_DEV_IOS_ICONS__ = prevIcons;
  });
  delete globalThis.__WUWA_DEV_IOS_ICONS__;
  assert.equal(resolveDevIosIconUrl('ios/dark/01_feixun.svg'), '');
  globalThis.__WUWA_DEV_IOS_ICONS__ = null;
  assert.equal(resolveDevIosIconUrl('ios/dark/01_feixun.svg'), '');
  globalThis.__WUWA_DEV_IOS_ICONS__ = iconMap;
  assert.equal(resolveDevIosIconUrl('ios/dark/01_feixun.svg'), iconMap['ios/dark/01_feixun.svg']);
});

test('模板与样式契约：零底栏标签、极简圆点页签、深色图标零白边与全局控制中心样式', async () => {
  const html = await readFile(new URL('../packages/terminal/ui/shell/mobile-home.html', import.meta.url), 'utf8');
  const css = await readFile(new URL('../packages/terminal/ui/styles/ios-home.css', import.meta.url), 'utf8');
  const ccCss = await readFile(new URL('../packages/terminal/ui/styles/ios-control-center.css', import.meta.url), 'utf8');
  const ccJs = await readFile(new URL('../packages/terminal/ui/shell/ios-control-center.js', import.meta.url), 'utf8');
  const mobileCss = await readFile(new URL('../packages/terminal/ui/styles/mobile-home.css', import.meta.url), 'utf8');
  const panelHtml = await readFile(new URL('../packages/terminal/ui/templates/panel.html', import.meta.url), 'utf8');
  assert.ok(ccCss.split(/\r?\n/).length <= 350, 'ios-control-center.css must be <= 350L');
  assert.ok(ccJs.split(/\r?\n/).length <= 350, 'ios-control-center.js must be <= 350L');
  assert.doesNotMatch(ccJs, /wb-float|x-float|控灯浮窗/);
  assert.doesNotMatch(ccJs, /\bon(?:click|change|input|keydown|mousedown|pointerdown)\s*=/i, 'ios-control-center.js must have zero inline events');
  assert.doesNotMatch(html, /底栏名称|左右切换|往右切换|fx-pinwheel|class="ios-shade"|\son[a-z]+\s*=/i);
  assert.match(html, /class="ios-page-dot"[^>]*data-ios="main"[^>]*><\/button>/);
  assert.match(html, /class="ios-page-dot"[^>]*data-ios="library"[^>]*><\/button>/);
  assert.match(html, /class="ios-done-pill"[^>]*data-ios="done"[^>]*hidden>完成<\/button>/);
  assert.match(html, /data-action="radio-toggle"/);
  assert.match(html, /class="fx-ios-pager"/);
  assert.match(html, /class="fx-ios-track"/);
  const libHtml = html.match(/<section[^>]*ios-library[\s\S]*?<\/section>/)?.[0] || '';
  assert.ok(libHtml, '.ios-library section must exist');
  assert.match(libHtml, /class="ios-lib-title"/);
  assert.match(libHtml, /class="ios-lib-hd"/);
  assert.doesNotMatch(libHtml, /<h[23]\b/i, '.ios-library must not use bare <h2>/<h3>');
  assert.doesNotMatch(css, /\.fx-ios-control::after/, '不得保留重复的 .fx-ios-control::after 拉条');
  assert.match(css, /\.fx-statusbar::after\s*\{\s*content:\s*"";\s*position:\s*absolute;\s*left:\s*50%;\s*top:\s*50%;\s*width:\s*30px;\s*height:\s*4px;/);
  assert.match(css, /\.fx-ios-control:hover\s*~\s*\.fx-status-icons/);
  assert.match(ccCss, /#fx-main-panel\s+\.ios-shade\s*\{[\s\S]*?z-index:\s*140;/);
  assert.match(ccCss, /#fx-main-panel\s+\.ios-shade\.is-open,\s*\.ios-shade\.is-open\s*\{\s*opacity:\s*1;\s*pointer-events:\s*auto;\s*\}/);
  assert.match(ccCss, /#fx-main-panel\s+\.ios-shade\.is-closing,\s*\.ios-shade\.is-closing\s*\{\s*opacity:\s*0;\s*pointer-events:\s*none;\s*\}/);
  assert.match(ccCss, /#fx-backdrop\.fx-cc-open\s+#fx-floating-ball\.fx-ball-elevated\s*\{/);
  assert.doesNotMatch(ccCss, /#fx-phone-exit/);
  assert.doesNotMatch(css, /#fx-phone-exit/);
  assert.doesNotMatch(mobileCss, /#fx-phone-exit/);
  assert.doesNotMatch(panelHtml, /fx-phone-exit/);
  assert.match(ccCss, /\.cc-vslider\.is-lbl-light\s+\.cc-vslider-lbl/);
  assert.match(ccCss, /\.cc-vslider\.is-ico-light\s+\.cc-vslider-btn/);
  assert.match(ccCss, /\.cc-vslider\.is-val-dark\s+\.cc-vslider-val/);
  assert.match(ccCss, /#fx-main-panel:not\(\.fx-pc-wide\)\s+\.fx-statusbar\s*\{\s*cursor:\s*pointer;\s*\}/);
  assert.match(ccCss, /\.cc-vslider-val\s*\{[^}]*margin-top:\s*6px;/);
  assert.doesNotMatch(ccCss, /\.cc-vslider\.is-low\b/);
  assert.match(css, /#fx-main-panel:not\(\.fx-pc-wide\)\s+\.fx-statusbar\s*\{\s*position:\s*relative;/);
  assert.match(css, /#fx-main-panel:not\(\.fx-pc-wide\)\s+\.fx-ios-control\s*\{[^}]*display:\s*block;[^}]*pointer-events:\s*auto;/);
  assert.match(ccCss, /\.ios-shade\.is-open\s+\.ios-quick\s*\{\s*transform-origin:\s*top center;/);
  assert.match(ccCss, /\.ios-shade\.is-closing\s+\.ios-quick\s*\{\s*transform-origin:\s*top center;\s*animation:\s*fx-ios-quick-out\s+190ms/);
  assert.match(ccCss, /#fx-main-panel\.fx-pc-wide:not\(\.fx-phone-home\)\s+#fx-pc-cc-btn\s*\{\s*display:\s*inline-flex;/);
  assert.match(ccCss, /:not\(\[data-pc-companion="float"\]\):not\(\[data-pc-companion="left"\]\):not\(\[data-pc-companion="right"\]\)\s+\.ios-quick\s*\{[^}]*right:\s*16px;\s*top:\s*46px;\s*width:\s*clamp\(348px,/);
  assert.match(ccCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\.ios-shade[\s\S]*?\.ios-quick/);
  assert.doesNotMatch(css, /0 0 6px rgba\(0,\s*0,\s*0,\s*0\.45\)/, '图标标签禁止全向黑晕遮罩');
  assert.doesNotMatch(css, /\[data-theme="dark"\]\s+\.fx-ios:not\(\.ios-dim\)[^{]*\.ios-label/, '深色无压暗默认壁纸禁止黑阴影');
  assert.match(css, /:has\(\.fx-app-wall img:not\(\[hidden\]\)\)\s+\.fx-ios-main\s+\.ios-tile\s*>\s*button:first-child\s*>\s*\.ios-label\s*\{\s*color:\s*#fff;\s*text-shadow:\s*0 1px 2px rgba\(0,\s*0,\s*0,\s*0\.28\)\s*!important;/);
  assert.match(css, /#fx-main-panel\.fx-phone-home:not\(\.fx-classic\)\[data-home-mode="ios"\]:has\(\.fx-ios \.fx-app-wall img:not\(\[hidden\]\)\)\s+:is\(\.fx-header,\s*\.fx-statusbar,\s*#fx-header-time\),/);
  assert.match(css, /#fx-main-panel\.fx-phone-home:not\(\.fx-classic\)\[data-home-mode="ios"\]:has\(\.fx-ios \.fx-app-wall img:not\(\[hidden\]\)\)\s+\.fx-statusbar:not\(:hover\)::after\s*\{\s*opacity:\s*0\.44;/);
  assert.match(css, /#fx-main-panel\.fx-phone-home:not\(\.fx-classic\)\[data-home-mode="ios"\]:has\(\.fx-ios \.fx-app-wall img:not\(\[hidden\]\)\)\s+\.fx-statusbar\s+:is\(\.fx-status-icons,\s*#fx-header-time,\s*#fx-pc-companion-btn,\s*#fx-ios-home-close-btn\)\s*\{\s*color:\s*#fff;/);
  assert.doesNotMatch(css, /#fx-pc-companion-btn\.is-active\s*\{[^}]*background:/, '自定义壁纸桌面状态栏窗口模式按钮不得叠加白色背景遮罩');
  assert.doesNotMatch(mobileCss, /#fx-pc-companion-btn\.is-active\s*\{[^}]*background:/, '移动端沉浸顶栏窗口模式按钮不得叠加白色背景遮罩');
  assert.match(css, /#fx-main-panel\.fx-phone-home:not\(\.fx-classic\)\[data-home-mode="ios"\]:has\(\.fx-ios \.fx-app-wall img:not\(\[hidden\]\)\)\s+\.fx-ios\s+\.ios-page-dot\s*\{\s*background:\s*#fff;\s*\}/);
  assert.doesNotMatch(css, /#fx-ios-profile/, '已移除旧版 #fx-ios-profile 样式');
  assert.match(css, /#fx-main-panel\.fx-ios-has-api:not\(\.fx-classic\)\[data-home-mode="ios"\]\s+#fx-view-settings\s+#fx-api-btn,/);
  assert.match(css, /\.fx-ios \.fx-ios-track\s*\{\s*transform: translate3d\(calc\(-100% \* var\(--ios-page/);
  assert.match(css, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?\.fx-ios-track[\s\S]*?\.fx-statusbar::after/);
  assert.match(css, /\.ios-dock\s+\.ios-art\s*\+\s*span[\s\S]*display:\s*none\s*!important/);
  assert.match(css, /#fx-main-panel\.fx-desktop\.fx-phone-home/);
  assert.doesNotMatch(css, /:not\(\.fx-desktop\)[^{]*\.fx-ios\b/);
  assert.doesNotMatch(css, /\.ios-drop\b/);
  assert.doesNotMatch(css, /\.ios-art::after/);
  assert.doesNotMatch(css, /--ios-icon-glow/);
  assert.match(css, /\.ios-art\s*\{[\s\S]*background:\s*transparent;\s*box-shadow:\s*none;/);
  assert.match(css, /\.ios-art img\s*\{[\s\S]*border-radius:\s*0;[\s\S]*drop-shadow/);
  assert.match(css, /#fx-main-panel\[data-theme="dark"\]\s+\.ios-art i:empty\s*\{\s*border-color:\s*rgba\(24,\s*28,\s*38,\s*0\.92\)/);
  assert.match(css, /--ios-gap:\s*clamp\(24px,\s*calc\(\(min\(100cqw,\s*448px\)\s*-\s*4\s*\*\s*var\(--ios-icon\)\)\s*\/\s*5\),\s*38px\);/);
  assert.match(css, /--ios-icon:\s*64px;\s*--ios-gap:\s*34px;\s*--ios-pad-x:\s*36px;/);
  assert.match(css, /\.ios-wave i\s*\{[^}]*height:\s*3px;[^}]*opacity:\s*0\.45;/);
  assert.match(css, /\.ios-player\.is-playing \.ios-wave i\s*\{\s*height:\s*46%;\s*opacity:\s*1;\s*\}/);
  assert.match(mobileCss, /#fx-backdrop\.fx-screen\s*\{[\s\S]*?background:\s*transparent;/);
  assert.doesNotMatch(mobileCss, /#fx-backdrop\.fx-screen #fx-main-panel\.fx-phone\.fx-anim-down\s*\{\s*scale:\s*0\.36/);
  assert.doesNotMatch(mobileCss, /(?:^|\n)#fx-main-panel\.fx-phone\.fx-anim-down\b/);
});

test('应用启动动效统一：手机端剥离冲突 CSS 入场类再跑 WAAPI，桌面端交由窗口变形不叠加缩放', () => {
  const makePanel = (classes) => ({
    classList: { contains: c => classes.includes(c) },
    ownerDocument: { defaultView: { matchMedia: () => ({ matches: false }) } },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 844 }),
  });
  let animCalls = 0;
  const viewClasses = new Set(['fx-view', 'active', 'fx-anim-slide-in', 'fx-anim-tab-in']);
  const targetView = {
    style: {},
    classList: { remove: (...cls) => cls.forEach(c => viewClasses.delete(c)), contains: c => viewClasses.has(c) },
    animate: () => { animCalls++; return { onfinish: null, oncancel: null }; },
  };
  const tile = { getBoundingClientRect: () => ({ left: 40, top: 200, width: 60, height: 60 }) };

  // PC 桌面端不叠加 WAAPI 缩放
  assert.equal(animateAppOpen(makePanel(['fx-phone', 'fx-desktop']), targetView, tile), null);
  assert.equal(animateAppClose(makePanel(['fx-phone', 'fx-desktop']), targetView), null);
  assert.equal(animCalls, 0);

  // 手机端清理冲突 CSS 入场类并执行单次 WAAPI 弹簧展开
  const anim = animateAppOpen(makePanel(['fx-phone']), targetView, tile);
  assert.ok(anim);
  assert.equal(animCalls, 1);
  assert.equal(viewClasses.has('fx-anim-slide-in'), false);
  assert.equal(viewClasses.has('fx-anim-tab-in'), false);
});

test('世界书与漂泊行迹跨包交接：派发标准事件、被接管时挂起终端面板，支持自动控灯无界面切换', async t => {
  const prevWin = globalThis.window;
  const dispatched = [];
  const listeners = new Map();
  const fakeWin = {
    CustomEvent: globalThis.CustomEvent,
    addEventListener(type, fn) { listeners.set(type, fn); },
    dispatchEvent(ev) {
      dispatched.push(ev);
      listeners.get(ev.type)?.(ev);
      return !ev.defaultPrevented;
    },
  };
  globalThis.window = fakeWin;
  t.after(() => {
    if (prevWin) globalThis.window = prevWin;
    else delete globalThis.window;
  });

  const classes = new Set();
  let closed = 0;
  const panel = {
    dataset: { theme: 'dark' },
    classList: { add: k => classes.add(k), contains: k => classes.has(k) },
  };
  const anchorEl = { getBoundingClientRect: () => ({ left: 40, top: 320, width: 60, height: 60 }) };

  // 未被接管时不挂起也不崩溃
  const unhandled = await hostAction('book', { panel, anchorEl, returnTab: 'home', close: () => { closed++; } });
  assert.equal(unhandled, false);
  assert.equal(classes.has('fx-suspended'), false);
  assert.equal(closed, 0);

  // 被 worldbook-ctrl 接管时挂起终端面板（不硬关闭）
  fakeWin.addEventListener('wuwa:worldbook-open', ev => ev.preventDefault());
  const handledBook = await hostAction('book', { panel, anchorEl, returnTab: 'home', close: () => { closed++; } });
  assert.equal(handledBook, true);
  assert.equal(classes.has('fx-suspended'), true);
  assert.equal(closed, 0);
  const bookEv = dispatched.at(-1);
  assert.equal(bookEv.type, 'wuwa:worldbook-open');
  assert.equal(bookEv.detail.source, 'terminal');
  assert.equal(bookEv.detail.returnToTerminal, true);
  assert.equal(bookEv.detail.returnTab, 'home');
  assert.deepEqual(bookEv.detail.anchorRect, { left: 40, top: 320, width: 60, height: 60 });

  // 自动控灯与浮窗快捷切换
  const handledAuto = await hostAction('auto', { panel });
  assert.equal(handledAuto, true);
  assert.deepEqual(dispatched.at(-1).detail, { source: 'terminal', action: 'toggle-auto' });
  const handledFloat = await hostAction('float', { panel });
  assert.equal(handledFloat, true);
  assert.deepEqual(dispatched.at(-1).detail, { source: 'terminal', action: 'toggle-float' });
  fakeWin.WUWA_WB_CTRL = { getState: () => ({ autoMode: true, floatVisible: false }) };
  assert.deepEqual(readWorldbookQuickState(), { autoMode: true, floatVisible: false });

  // 漂泊行迹交接
  classes.clear();
  fakeWin.addEventListener('wuwa:plot-open', ev => ev.preventDefault());
  const handledPlot = await hostAction('plot', { panel, anchorEl, returnTab: 'home', close: () => { closed++; } });
  assert.equal(handledPlot, true);
  assert.equal(classes.has('fx-suspended'), true);
  assert.equal(dispatched.at(-1).type, 'wuwa:plot-open');
  assert.equal(dispatched.at(-1).detail.returnToTerminal, true);
});

test('iOS 编辑态真实指针拖拽：立即起拖、rAF 节流合并、DOM 互换触发 260ms FLIP 并在松手持久化', t => {
  const store = new DisposableStore();
  t.after(() => store.dispose());
  const rafQueue = [];
  let nextRafId = 1;
  const makeCls = (init = []) => {
    const s = new Set(init);
    return { add: (...a) => a.forEach(c => s.add(c)), remove: (...a) => a.forEach(c => s.delete(c)), contains: c => s.has(c), toggle: (c, f) => (f === undefined ? (s.has(c) ? (s.delete(c), false) : (s.add(c), true)) : (f ? s.add(c) : s.delete(c), Boolean(f))) };
  };
  const makeStyle = () => ({
    transition: '', transform: '', translate: '',
    removeProperty(k) { this[k] = ''; },
  });
  const makeEmitter = () => {
    const map = new Map();
    return {
      addEventListener(type, fn) { if (!map.has(type)) map.set(type, new Set()); map.get(type).add(fn); },
      removeEventListener(type, fn) { map.get(type)?.delete(fn); },
      emit(type, ev) { for (const fn of [...(map.get(type) || [])]) fn({ type, preventDefault() {}, stopPropagation() {}, ...ev }); },
    };
  };
  const win = {
    ...makeEmitter(),
    matchMedia: () => ({ matches: false }),
    requestAnimationFrame(cb) { const id = nextRafId++; rafQueue.push({ id, cb }); return id; },
    cancelAnimationFrame(id) { const idx = rafQueue.findIndex(r => r.id === id); if (idx >= 0) rafQueue.splice(idx, 1); },
  };
  const doc = { ...makeEmitter(), defaultView: win };

  const makeZone = (name, rect) => {
    const zone = {
      dataset: { zone: name }, children: [],
      getBoundingClientRect: () => rect,
      insertBefore(node, ref) {
        const cur = this.children.indexOf(node);
        if (cur >= 0) this.children.splice(cur, 1);
        const idx = ref ? this.children.indexOf(ref) : -1;
        if (idx >= 0) this.children.splice(idx, 0, node);
        else this.children.push(node);
        node.parentElement = this;
        return node;
      },
      append(node) { return this.insertBefore(node, null); },
    };
    return zone;
  };
  const grid = makeZone('grid', { left: 20, top: 180, right: 360, bottom: 320, width: 340, height: 140 });
  const dock = makeZone('dock', { left: 20, top: 740, right: 360, bottom: 826, width: 340, height: 86 });

  const makeTile = (id) => {
    const tile = {
      dataset: { id }, classList: makeCls(['ios-tile']), style: makeStyle(), isConnected: true, parentElement: grid,
      get nextSibling() { const i = this.parentElement.children.indexOf(this); return this.parentElement.children[i + 1] || null; },
      closest(sel) { return sel.includes('[data-id]') ? this : null; },
      getBoundingClientRect() {
        const i = this.parentElement.children.indexOf(this);
        const left = 20 + i * 90;
        return { left, top: 180, right: left + 60, bottom: 240, width: 60, height: 60 };
      },
    };
    grid.children.push(tile);
    return tile;
  };
  const tile0 = makeTile('book');
  const tile1 = makeTile('cg');
  const dockTile = {
    dataset: { id: 'feixun' }, classList: makeCls(['ios-tile']), style: makeStyle(), isConnected: true, parentElement: dock,
    get nextSibling() { return null; }, closest: () => null,
    getBoundingClientRect: () => ({ left: 28, top: 750, right: 88, bottom: 810, width: 60, height: 60 }),
  };
  dock.children.push(dockTile);

  const root = {
    ...makeEmitter(),
    ownerDocument: doc,
    classList: makeCls(['fx-ios', 'ios-edit']),
    offsetHeight: 800,
    querySelector: sel => sel === '[data-zone="grid"]' ? grid : sel === '[data-zone="dock"]' ? dock : null,
    querySelectorAll: () => grid.children,
  };
  let committed = null;
  bindIosGestures(store, root, {
    edit: () => {}, page: () => {}, inLibrary: () => false, swap: () => {},
    preview: (tile, pos) => {
      if (pos.clientX < 120 || grid.children[1] === tile) return false;
      grid.append(tile);
      return true;
    },
    finish: save => { if (save) committed = { g: grid.children.map(el => el.dataset.id), d: dock.children.map(el => el.dataset.id) }; },
  });

  // 1. 编辑态下按下 Tile 0 并立即拖动 > 4px -> 立刻起拖（不被 80ms timer 误杀）
  root.emit('pointerdown', { isPrimary: true, button: 0, pointerId: 1, clientX: 50, clientY: 210, target: tile0 });
  // 同一帧连发 4 次 pointermove -> 仅排入 1 个 rAF 回调（防高频回流）
  doc.emit('pointermove', { pointerId: 1, clientX: 70, clientY: 210 });
  doc.emit('pointermove', { pointerId: 1, clientX: 100, clientY: 210 });
  doc.emit('pointermove', { pointerId: 1, clientX: 135, clientY: 210 });
  doc.emit('pointermove', { pointerId: 1, clientX: 140, clientY: 210 });
  assert.equal(tile0.classList.contains('ios-lift'), true);
  assert.equal(rafQueue.length, 1, 'multiple pointermoves in one frame must coalesce into 1 rAF');

  // 执行 rAF 回调 -> 完成 DOM 互换并触发 260ms FLIP 过渡
  rafQueue.shift().cb();
  assert.deepEqual(grid.children.map(el => el.dataset.id), ['cg', 'book']);
  assert.match(tile1.style.transition, /transform 260ms cubic-bezier/);

  // 松手 -> 持久化新顺序
  doc.emit('pointerup', { pointerId: 1, clientX: 140, clientY: 210 });
  assert.deepEqual(committed, { g: ['cg', 'book'], d: ['feixun'] });

  // 非编辑态水平滑动：实跟手 translate3d + --ios-p + 0.24x 橡皮筋 + 越阈提交翻页
  let inLib = false; const paged = []; const props = new Map(); const trackStyle = makeStyle();
  const pagerEl = { ...makeEmitter(), getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 700 }) };
  const swipeRoot = {
    ...makeEmitter(), ownerDocument: doc, classList: makeCls(['fx-ios']), style: { setProperty: (k, v) => props.set(k, String(v)) },
    querySelector: sel => (sel === '.fx-ios-pager' ? pagerEl : sel === '.fx-ios-track' ? { style: trackStyle } : null), querySelectorAll: () => [],
  };
  const blank = { closest: () => null }; const sStore = new DisposableStore(); t.after(() => sStore.dispose());
  bindIosGestures(sStore, swipeRoot, { edit: () => {}, swap: () => {}, inLibrary: () => inLib, state: () => ({ index: Number(inLib), homes: 1, count: 2 }), page: (v) => { inLib = Boolean(v); paged.push(inLib); } });
  swipeRoot.emit('pointerdown', { isPrimary: true, button: 0, pointerId: 2, clientX: 280, clientY: 300, target: blank });
  doc.emit('pointermove', { pointerId: 2, clientX: 180, clientY: 302 });
  assert.equal(swipeRoot.classList.contains('is-swiping'), true);
  rafQueue.shift().cb();
  assert.equal(trackStyle.transform, 'translate3d(-100.0px, 0, 0)'); assert.equal(props.get('--ios-p'), '0.256');
  doc.emit('pointerup', { pointerId: 2, clientX: 180, clientY: 302 });
  assert.equal(swipeRoot.classList.contains('is-swiping'), false); assert.equal(trackStyle.transform, ''); assert.deepEqual(paged, [true]);
  inLib = false;
  swipeRoot.emit('pointerdown', { isPrimary: true, button: 0, pointerId: 3, clientX: 100, clientY: 300, target: blank });
  doc.emit('pointermove', { pointerId: 3, clientX: 200, clientY: 300 });
  rafQueue.shift().cb();
  assert.equal(trackStyle.transform, 'translate3d(24.0px, 0, 0)');
  doc.emit('pointerup', { pointerId: 3, clientX: 200, clientY: 300 }); assert.deepEqual(paged, [true]);
});

test('R4 快捷控制淡出状态机与非拖拽模式顶栏点击/下拉手势（含零定时器泄漏）', t => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const prevWin = globalThis.window;
  const makeCls = (init = []) => {
    const s = new Set(init);
    return {
      add: (...a) => a.forEach(c => c && s.add(c)),
      remove: (...a) => a.forEach(c => c && s.delete(c)),
      contains: c => s.has(c),
      toggle: (c, f) => { const on = f === undefined ? !s.has(c) : Boolean(f); if (on) s.add(c); else s.delete(c); return on; },
    };
  };
  const makeEmitter = () => {
    const map = new Map();
    return {
      addEventListener(type, fn) { if (!map.has(type)) map.set(type, new Set()); map.get(type).add(fn); },
      removeEventListener(type, fn) { map.get(type)?.delete(fn); },
      emit(type, ev = {}) { for (const fn of [...(map.get(type) || [])]) fn({ type, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...ev }); },
    };
  };
  const doc = {
    ...makeEmitter(),
    createElement: (tag) => ({
      tagName: tag.toUpperCase(), className: '', dataset: {}, style: {}, children: [],
      setAttribute() {}, append(...a) { this.children.push(...a); }, addEventListener() {},
    }),
  };
  const win = { innerWidth: 390, innerHeight: 844, document: doc, matchMedia: (q) => ({ matches: String(q).includes('640px') }) };
  doc.defaultView = win;
  globalThis.window = win;
  t.after(() => { if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin; });

  const shade = { ...makeEmitter(), hidden: true, classList: makeCls(['ios-shade']), offsetWidth: 390, matches: s => s === '.ios-shade', querySelector: s => (s.includes('close') ? closeBtn : null) };
  const triggerAttrs = new Map();
  const trigger = {
    ...makeEmitter(),
    nodeType: 1,
    setAttribute: (k, v) => triggerAttrs.set(k, String(v)),
    closest: (s) => (s.includes('.fx-ios-control') ? trigger : null),
  };
  const statusbar = { ...makeEmitter(), nodeType: 1, closest: () => null };
  const closeBtn = { focused: false, focus() { this.focused = true; } };
  const root = {
    ...makeEmitter(), ownerDocument: doc, classList: makeCls(['fx-ios']), style: { setProperty() {} },
    closest: (s) => (s === '.fx-view.active' ? {} : null),
    querySelector: (s) => (s === '.ios-shade' ? shade : s === '[data-ios="close"]' ? closeBtn : null),
    querySelectorAll: () => [],
  };
  const panel = {
    ...makeEmitter(), ownerDocument: doc, style: { display: 'flex' },
    dataset: { theme: 'dark', homeMode: 'ios', desktopHome: 'ios', phoneHome: 'ios' },
    classList: makeCls(['fx-phone', 'fx-phone-home']),
    querySelector: (s) => (s === '.fx-ios-control' ? trigger : s === '.fx-statusbar' ? statusbar : s === '.fx-ios' ? root : null),
  };

  const store = new DisposableStore();
  t.after(() => store.dispose());
  bindIosHome(store, panel, () => {}, () => {}, () => {}, () => {});
  // Global CC unlocked in BOTH Classic and Phone Desktop modes
  panel.dataset.homeMode = 'classic';
  assert.equal(toggleIosQuickControl(true), true);
  assert.equal(shade.classList.contains('is-open'), true);
  assert.equal(toggleIosQuickControl(false), true);
  t.mock.timers.tick(200);
  assert.equal(shade.hidden, true);
  panel.dataset.homeMode = 'ios';
  assert.equal(toggleIosQuickControl(true), true);
  assert.equal(shade.classList.contains('is-open'), true);
  assert.equal(toggleIosQuickControl(false), true);
  t.mock.timers.tick(200);
  assert.equal(shade.hidden, true);
  assert.equal(renderIosHome(), true);

  // 1. Mobile tap on .fx-statusbar opens CC in 0ms; immediate synthesized click does NOT double-toggle
  statusbar.emit('pointerdown', { isPrimary: true, button: 0, pointerId: 1, clientX: 180, clientY: 16, target: statusbar });
  statusbar.emit('pointerup', { pointerId: 1, clientX: 182, clientY: 17 });
  statusbar.emit('click', { target: statusbar });
  assert.equal(shade.hidden, false);
  assert.equal(shade.classList.contains('is-open'), true);
  assert.equal(triggerAttrs.get('aria-expanded'), 'true');

  // 2. Closing via toggleIosQuickControl(false) plays 190ms .is-closing before hiding at 200ms
  assert.equal(toggleIosQuickControl(false), true);
  assert.equal(shade.classList.contains('is-open'), false);
  assert.equal(shade.classList.contains('is-closing'), true);
  assert.equal(shade.hidden, false);
  // Reopening mid-exit cancels timer and restores .is-open cleanly
  assert.equal(toggleIosQuickControl(true), true);
  assert.equal(shade.classList.contains('is-closing'), false);
  assert.equal(shade.classList.contains('is-open'), true);
  t.mock.timers.tick(250);
  assert.equal(shade.hidden, false, 'cancelled close timer must not hide reopened shade');

  // 3. Full animated close completes after 200ms
  assert.equal(toggleIosQuickControl(false), true);
  t.mock.timers.tick(200);
  assert.equal(shade.classList.contains('is-closing'), false);
  assert.equal(shade.hidden, true);

  // 4. Downward pull dy >= 20px on .fx-statusbar opens CC even when pointerup lands on doc,
  // and trailing LCA click on #fx-main-panel (even after a slow >400ms drag) must NOT immediately close CC
  const prevNow = Date.now;
  let fakeNow = Date.now() + 500;
  Date.now = () => fakeNow;
  t.after(() => { Date.now = prevNow; });
  statusbar.emit('pointerdown', { isPrimary: true, button: 0, pointerId: 2, clientX: 180, clientY: 14, target: statusbar });
  doc.emit('pointermove', { pointerId: 2, clientX: 182, clientY: 38 });
  assert.equal(shade.hidden, false);
  assert.equal(shade.classList.contains('is-open'), true);
  fakeNow += 450; // slow drag before releasing finger
  doc.emit('pointerup', { pointerId: 2, clientX: 184, clientY: 120 });
  doc.emit('click', { target: panel, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {} });
  assert.equal(shade.hidden, false, 'LCA click synthesized after pull-down release must not close CC');
  assert.equal(shade.classList.contains('is-open'), true, 'CC must stay open after pull-down release');

  // 5. Direct click on .fx-statusbar (after >=350ms guard) toggles CC & skips interactive descendants
  assert.equal(toggleIosQuickControl(false), true);
  t.mock.timers.tick(200);
  // Click within 350ms of close is ignored (prevents double-toggle after pointerup close)
  fakeNow += 100;
  statusbar.emit('click', { target: statusbar });
  assert.equal(shade.classList.contains('is-open'), false);
  // Click on interactive descendant (#dynamicIsland) is ignored
  fakeNow += 400;
  statusbar.emit('click', { target: { nodeType: 1, closest: s => (s.includes('#dynamicIsland') ? {} : null) } });
  assert.equal(shade.classList.contains('is-open'), false);
  // Direct click on .fx-statusbar opens CC cleanly (supports Blink Mobile Touch Adjustment interactive target)
  statusbar.emit('click', { target: statusbar });
  assert.equal(shade.classList.contains('is-open'), true);

  // 6. Dynamic Island active fallback: .fx-ios-control still toggles CC in 0ms
  panel.classList.add('island-compact');
  trigger.emit('click');
  assert.equal(shade.classList.contains('is-closing'), true);
  // Dispose clears timer & resets immediately
  store.dispose();
  assert.equal(shade.hidden, true);
  assert.equal(shade.classList.contains('is-closing'), false);
});

test('R7 全局 Bento 控制中心：PC 顶栏入口、动态头栏、全部磁贴/滑条/步进器与非主屏条件电台条', async t => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevPlayer = uiHooks.homePlayer;
  const prevSwitch = uiHooks.switchHomeMode;
  const prevCustomPos = uiState.panelCustomPos;
  const ls = new Map();
  const gVars = {
    fx_global_config: {
      panel_opacity: 100, ui_font_size: 13, proactive_notify: true,
      fx_custom_api: { enabled: false, apiurl: '', model: 'openai/gpt-4o-mini' },
    },
  };
  let wbState = { autoMode: true, floatVisible: true };
  let switchedTo = null, volValue = 0.8, lastVolOpts = null, radioOps = [], goHomeCalls = [];
  const dispatched = [];
  const winListeners = new Map();

  const makeEl = (tag, init = {}) => {
    const attrs = new Map(Object.entries(init.attrs || {}));
    if (init.id) attrs.set('id', init.id);
    const cls = new Set(init.classes || []);
    const listeners = new Map();
    const styleProps = new Map();
    const el = {
      nodeType: 1, tagName: tag.toUpperCase(),
      get id() { return attrs.get('id') || ''; }, set id(v) { attrs.set('id', String(v)); },
      className: [...cls].join(' '),
      classList: {
        add: (...a) => a.forEach(c => c && cls.add(c)),
        remove: (...a) => a.forEach(c => c && cls.delete(c)),
        contains: c => cls.has(c),
        toggle: (c, f) => { const on = f === undefined ? !cls.has(c) : Boolean(f); if (on) cls.add(c); else cls.delete(c); return on; },
      },
      style: {
        display: init.display || 'flex',
        setProperty(k, v) { styleProps.set(k, String(v)); this[k] = String(v); },
        getPropertyValue(k) { return styleProps.get(k) || ''; },
        removeProperty(k) { styleProps.delete(k); delete this[k]; },
      },
      dataset: { ...(init.dataset || {}) },
      children: [], parentNode: null, hidden: Boolean(init.hidden), disabled: false, textContent: '', value: '',
      ownerDocument: null, offsetWidth: 360,
      setAttribute(k, v) { attrs.set(k, String(v)); if (k.startsWith('data-')) { const ck = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase()); el.dataset[ck] = String(v); } },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { if (c.parentNode) c.remove(); c.parentNode = el; el.children.push(c); return c; },
      insertBefore(c, ref) { if (c.parentNode) c.remove(); c.parentNode = el; const i = el.children.indexOf(ref); if (i >= 0) el.children.splice(i, 0, c); else el.children.push(c); return c; },
      remove() { if (el.parentNode) { const i = el.parentNode.children.indexOf(el); if (i >= 0) el.parentNode.children.splice(i, 1); el.parentNode = null; } },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      emit(type, ev = {}) { for (const fn of [...(listeners.get(type) || [])]) fn({ type, target: el, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...ev }); },
      click() { el.emit('click'); },
      focus() {},
      getBoundingClientRect: () => ({ left: 0, top: 100, width: 64, height: 140 }),
      matches(sel) {
        return String(sel).split(',').some(part => {
          const s = part.trim();
          if (s.startsWith('#')) {
            const [idPart, ...clsParts] = s.slice(1).split('.');
            return el.id === idPart && clsParts.every(c => cls.has(c));
          }
          if (s.startsWith('.')) return s.slice(1).split('.').every(c => cls.has(c));
          const m = s.match(/^\[([^=\]]+)(?:="([^"]+)")?\]$/);
          return Boolean(m && (m[2] === undefined ? attrs.has(m[1]) : attrs.get(m[1]) === m[2]));
        });
      },
      closest(sel) { let cur = el; while (cur && cur.nodeType === 1) { if (cur.matches(sel)) return cur; cur = cur.parentNode; } return null; },
      querySelectorAll(sel) {
        const out = [];
        const walk = n => { for (const c of n.children) { if (c.matches(sel)) out.push(c); walk(c); } };
        walk(el); return out;
      },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    };
    return el;
  };

  const doc = makeEl('document');
  const win = {
    innerWidth: 1440, innerHeight: 900, document: doc,
    CustomEvent: globalThis.CustomEvent,
    matchMedia: () => ({ matches: false }),
    localStorage: { getItem: k => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)) },
    getVariables: () => gVars,
    insertOrAssignVariables: async (patch) => Object.assign(gVars, patch),
    WUWA_WB_CTRL: { getState: () => ({ ...wbState }) },
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn); },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      dispatched.push(ev);
      if (ev.type === 'wuwa:worldbook-open') {
        ev.preventDefault();
        if (ev.detail?.action === 'toggle-auto') wbState.autoMode = !wbState.autoMode;
        if (ev.detail?.action === 'toggle-float') wbState.floatVisible = !wbState.floatVisible;
      }
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(ev);
      return !ev.defaultPrevented;
    },
  };
  doc.defaultView = win;
  doc.location = { protocol: 'file:' };
  doc.createElement = tag => { const n = makeEl(tag); n.ownerDocument = doc; return n; };
  globalThis.window = win;
  globalThis.document = doc;
  resetRadioConfigCacheForTest();

  const panel = makeEl('div', { id: 'fx-main-panel', classes: ['fx-phone', 'fx-desktop', 'fx-pc-wide'], dataset: { theme: 'light', homeMode: 'ios', desktopHome: 'ios', phoneHome: 'ios' } });
  panel.ownerDocument = doc;
  const winRight = makeEl('div', { id: 'fx-pc-win-right' });
  const compBtn = makeEl('button', { id: 'fx-pc-companion-btn' });
  winRight.appendChild(compBtn);
  const homeView = makeEl('div', { id: 'fx-view-home', classes: ['fx-view', 'active'] });
  let apiBtnClicked = 0, meOpenGenClicked = 0;
  const apiBtn = makeEl('button', { id: 'fx-api-btn' });
  apiBtn.click = () => { apiBtnClicked++; };
  const meOpenGenBtn = makeEl('button', { id: 'fx-me-open-general' });
  meOpenGenBtn.click = () => { meOpenGenClicked++; };
  // Pre-build structured shade DOM matching ios-control-center.js controls
  const shade = makeEl('div', { id: 'fx-ios-cc-shade', classes: ['ios-shade'], hidden: true });
  const quick = makeEl('section', { classes: ['ios-quick'] });
  const editBtn = makeEl('button', { attrs: { 'data-cc': 'edit' }, hidden: true });
  const resetBtn = makeEl('button', { attrs: { 'data-cc': 'reset-pos' }, hidden: true });
  const apiTile = makeEl('button', { attrs: { 'data-cc': 'api' } });
  const apiSub = makeEl('small', { attrs: { 'data-cc-sub': 'api' } });
  apiTile.appendChild(apiSub);
  const autoTile = makeEl('button', { attrs: { 'data-cc': 'auto' } });
  const autoSub = makeEl('small', { attrs: { 'data-cc-sub': 'auto' } });
  autoTile.appendChild(autoSub);
  const themeBtn = makeEl('button', { attrs: { 'data-cc': 'theme' } });
  const dndBtn = makeEl('button', { attrs: { 'data-cc': 'dnd' } });
  const bgmBtn = makeEl('button', { attrs: { 'data-cc': 'bgm' } });
  const oracleBtn = makeEl('button', { attrs: { 'data-cc': 'oracle-auto' } });
  const opSlider = makeEl('div', { attrs: { 'data-cc-slider': 'opacity' } });
  const opTap = makeEl('button', { attrs: { 'data-cc-slider-tap': 'opacity' } });
  opSlider.appendChild(opTap);
  const volSlider = makeEl('div', { attrs: { 'data-cc-slider': 'volume' } });
  const volTap = makeEl('button', { attrs: { 'data-cc-slider-tap': 'volume' } });
  volSlider.appendChild(volTap);
  const fontDec = makeEl('button', { attrs: { 'data-cc': 'font-dec' } });
  const fontVal = makeEl('span', { attrs: { 'data-cc-val': 'font' } });
  const fontInc = makeEl('button', { attrs: { 'data-cc': 'font-inc' } });
  const classicBtn = makeEl('button', { attrs: { 'data-cc': 'to-classic' } });
  const settingsBtn = makeEl('button', { classes: ['cc-span4'], attrs: { 'data-cc': 'settings' } });
  const homeBtn = makeEl('button', { classes: ['cc-span2'], attrs: { 'data-cc': 'home' }, hidden: true });
  const radioBar = makeEl('div', { classes: ['cc-radio-bar'], hidden: true });
  const radioTitle = makeEl('b', { attrs: { 'data-cc-radio': 'title' } });
  const radioToggle = makeEl('button', { attrs: { 'data-cc': 'radio-toggle' } });
  radioBar.appendChild(radioTitle); radioBar.appendChild(radioToggle);
  for (const n of [editBtn, resetBtn, apiTile, autoTile, themeBtn, dndBtn, bgmBtn, oracleBtn, opSlider, volSlider, fontDec, fontVal, fontInc, classicBtn, settingsBtn, homeBtn, radioBar]) quick.appendChild(n);
  shade.appendChild(quick);
  panel.appendChild(winRight); panel.appendChild(homeView); panel.appendChild(apiBtn); panel.appendChild(meOpenGenBtn); panel.appendChild(shade);

  uiHooks.homePlayer = () => ({
    track: { title: '黎那汐塔夜曲' }, cover: '', playing: false,
    volume: volValue, setVolume: (v, o) => { volValue = v; lastVolOpts = o; },
    prev: () => radioOps.push('prev'), toggle: () => radioOps.push('toggle'), next: () => radioOps.push('next'),
  });
  uiHooks.switchHomeMode = (m) => { switchedTo = m; };
  uiState.panelCustomPos = { left: 100, top: 80 };

  const store = new DisposableStore();
  t.after(() => {
    store.dispose();
    uiHooks.homePlayer = prevPlayer;
    uiHooks.switchHomeMode = prevSwitch;
    uiState.panelCustomPos = prevCustomPos;
    resetRadioConfigCacheForTest();
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  });

  bindIosHome(store, panel, (tab, opts) => { goHomeCalls.push({ tab, opts }); }, () => {}, () => {}, () => {});

  // 1) PC Wide mounts #fx-pc-cc-btn before #fx-pc-companion-btn & opens CC
  const pcBtn = winRight.querySelector('#fx-pc-cc-btn');
  assert.ok(pcBtn);
  assert.equal(winRight.children.indexOf(pcBtn), 0);
  pcBtn.click();
  assert.equal(shade.classList.contains('is-open'), true);
  assert.equal(editBtn.hidden, false, '[编辑] shown on Home Screen');
  assert.equal(resetBtn.hidden, false, '[复位] shown on PC with custom geom');
  assert.equal(radioBar.hidden, true, 'radio bar hidden on Home Screen');
  assert.equal(homeBtn.hidden, true, '[返回主页] hidden on Home Screen');
  assert.equal(settingsBtn.classList.contains('cc-span4'), true);
  assert.equal(settingsBtn.classList.contains('cc-span2'), false);

  // 2) Switch to sub-view (Home inactive) -> [编辑] hidden, conditional radio bar + [返回主页] shown!
  homeView.classList.remove('active');
  uiState.panelCustomPos = null;
  toggleIosQuickControl(false);
  toggleIosQuickControl(true);
  assert.equal(editBtn.hidden, true);
  assert.equal(resetBtn.hidden, true);
  assert.equal(radioBar.hidden, false);
  assert.equal(homeBtn.hidden, false, '[返回主页] shown on Phone Desktop sub-view');
  assert.equal(settingsBtn.classList.contains('cc-span2'), true);
  assert.equal(settingsBtn.classList.contains('cc-span4'), false);
  assert.equal(radioTitle.textContent, '黎那汐塔夜曲');
  shade.emit('click', { target: radioToggle });
  assert.deepEqual(radioOps, ['toggle']);

  // 3) Empty API URL redirects to #fx-api-btn; configured API URL toggles cleanly
  shade.emit('click', { target: apiTile });
  assert.equal(apiBtnClicked, 1);
  gVars.fx_global_config.fx_custom_api.apiurl = 'https://api.example.com/v1';
  toggleIosQuickControl(true);
  shade.emit('click', { target: apiTile });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(gVars.fx_global_config.fx_custom_api.enabled, true);
  assert.equal(apiSub.textContent, 'gpt-4o-mini');

  // 4) Auto-light, Oracle, Theme, DND, BGM toggles + live worldbook state event
  shade.emit('click', { target: autoTile });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(wbState.autoMode, false);
  assert.equal(autoSub.textContent, '世界书 · 手动');
  assert.equal(oracleBtn.getAttribute('aria-pressed'), 'true');
  gVars.fx_oracle_config = { autoCheckEnabled: true, autoCheckInterval: 17 };
  shade.emit('click', { target: oracleBtn });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(wbState.floatVisible, true);
  assert.equal(gVars.fx_oracle_config.autoCheckEnabled, false);
  assert.equal(gVars.fx_oracle_config.autoCheckInterval, 17);
  assert.equal(oracleBtn.getAttribute('aria-pressed'), 'false');
  shade.emit('click', { target: oracleBtn });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(gVars.fx_oracle_config.autoCheckEnabled, true);
  assert.equal(oracleBtn.getAttribute('aria-pressed'), 'true');

  shade.emit('click', { target: themeBtn });
  assert.equal(panel.dataset.theme, 'dark');
  shade.emit('click', { target: dndBtn });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(gVars.fx_global_config.proactive_notify, false);
  shade.emit('click', { target: bgmBtn });
  assert.equal(getRadioConfig().autoBgmEnabled, true);

  // 5) Opacity & Volume sliders (drag + icon tap reset/mute)
  shade.emit('pointerdown', { button: 0, pointerId: 1, clientX: 20, clientY: 170, target: opSlider });
  doc.emit('pointerup', { pointerId: 1, clientX: 20, clientY: 170 });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(gVars.fx_global_config.panel_opacity, 75);
  shade.emit('pointerdown', { button: 0, pointerId: 2, clientX: 20, clientY: 220, target: opTap });
  doc.emit('pointerup', { pointerId: 2, clientX: 20, clientY: 220 });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(gVars.fx_global_config.panel_opacity, 100);

  shade.emit('pointerdown', { button: 0, pointerId: 3, clientX: 20, clientY: 220, target: volTap });
  doc.emit('pointerup', { pointerId: 3, clientX: 20, clientY: 220 });
  assert.equal(volValue, 0);
  assert.deepEqual(lastVolOpts, { persist: true });
  shade.emit('pointerdown', { button: 0, pointerId: 4, clientX: 20, clientY: 220, target: volTap });
  doc.emit('pointerup', { pointerId: 4, clientX: 20, clientY: 220 });
  assert.equal(volValue, 0.8);

  // 6) Font stepper (11..20px), Terminal Settings, Go Home, Switch to classic layout, Dim & Reset exports
  shade.emit('click', { target: fontInc });
  await new Promise(r => setTimeout(r, 10));
  assert.equal(gVars.fx_global_config.ui_font_size, 14);
  assert.equal(fontVal.textContent, '14px');
  shade.emit('click', { target: settingsBtn });
  assert.equal(meOpenGenClicked, 1);
  assert.equal(shade.classList.contains('is-open'), false);

  toggleIosQuickControl(true);
  shade.emit('click', { target: homeBtn });
  assert.equal(shade.hidden, true);
  assert.deepEqual(goHomeCalls, [{ tab: 'home', opts: { isBack: true } }]);

  toggleIosQuickControl(true);
  shade.emit('click', { target: classicBtn });
  assert.equal(shade.hidden, true);
  assert.equal(switchedTo, 'classic');

  assert.equal(setIosHomeDim(false), false);
  assert.equal(getIosHomeDim(), false);
  assert.equal(resetIosHomeLayout(), true);
});

test('R7 精修回归：鬼点拦截、#fx-backdrop.fx-cc-open、#fx-pc-cc-btn 重锚定、三段滑条对比类与破损封面回退', async t => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevPlayer = uiHooks.homePlayer;
  const prevNow = Date.now;
  let now = 10_000;
  Date.now = () => now;
  const gVars = { fx_global_config: { panel_opacity: 100, ui_font_size: 13, proactive_notify: true } };
  const observers = [];
  let volValue = 0.22;
  let coverUrl = 'https://broken.example/404.jpg';

  const makeEl = (tag, init = {}) => {
    const attrs = new Map(Object.entries(init.attrs || {}));
    if (init.id) attrs.set('id', init.id);
    const cls = new Set(init.classes || []);
    const listeners = new Map();
    const el = {
      nodeType: 1, tagName: tag.toUpperCase(),
      get id() { return attrs.get('id') || ''; }, set id(v) { attrs.set('id', String(v)); },
      className: [...cls].join(' '),
      classList: {
        add: (...a) => a.forEach(c => c && cls.add(c)),
        remove: (...a) => a.forEach(c => c && cls.delete(c)),
        contains: c => cls.has(c),
        toggle: (c, f) => { const on = f === undefined ? !cls.has(c) : Boolean(f); if (on) cls.add(c); else cls.delete(c); return on; },
      },
      style: { display: 'flex', setProperty(k, v) { this[k] = String(v); }, removeProperty(k) { delete this[k]; } },
      dataset: { ...(init.dataset || {}) }, children: [], parentNode: null, hidden: Boolean(init.hidden),
      complete: false, naturalWidth: 0, textContent: '', ownerDocument: null, offsetWidth: 360,
      get nextSibling() { if (!el.parentNode) return null; const i = el.parentNode.children.indexOf(el); return i >= 0 ? (el.parentNode.children[i + 1] || null) : null; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      removeAttribute(k) { attrs.delete(k); },
      appendChild(c) { if (c.parentNode) c.remove(); c.parentNode = el; el.children.push(c); return c; },
      insertBefore(c, ref) { if (c.parentNode) c.remove(); c.parentNode = el; const i = el.children.indexOf(ref); if (i >= 0) el.children.splice(i, 0, c); else el.children.push(c); return c; },
      remove() { if (el.parentNode) { const i = el.parentNode.children.indexOf(el); if (i >= 0) el.parentNode.children.splice(i, 1); el.parentNode = null; } },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      emit(type, ev = {}) { for (const fn of [...(listeners.get(type) || [])]) fn({ type, target: el, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...ev }); },
      focus() {},
      matches(sel) {
        return String(sel).split(',').some(part => {
          const s = part.trim();
          if (s.includes(' ')) {
            const parts = s.split(/\s+/);
            return el.matches(parts.at(-1)) && Boolean(el.parentNode?.closest?.(parts.slice(0, -1).join(' ')));
          }
          if (s.startsWith('#')) {
            const [idPart, ...clsParts] = s.slice(1).split('.');
            return el.id === idPart && clsParts.every(c => cls.has(c));
          }
          if (s.startsWith('.')) return s.slice(1).split('.').every(c => cls.has(c));
          if (/^[a-z]+$/i.test(s)) return el.tagName === s.toUpperCase();
          const m = s.match(/^\[([^=\]]+)(?:="([^"]+)")?\]$/);
          return Boolean(m && (m[2] === undefined ? attrs.has(m[1]) : attrs.get(m[1]) === m[2]));
        });
      },
      closest(sel) { let cur = el; while (cur && cur.nodeType === 1) { if (cur.matches(sel)) return cur; cur = cur.parentNode; } return null; },
      querySelectorAll(sel) { const out = []; const walk = n => { for (const c of n.children) { if (c.matches(sel)) out.push(c); walk(c); } }; walk(el); return out; },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    };
    return el;
  };

  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; this.target = null; this.disconnected = false; observers.push(this); }
    observe(target) { this.target = target; }
    disconnect() { this.disconnected = true; }
    trigger(records = []) { if (!this.disconnected) this.cb(records); }
  }

  const doc = makeEl('document');
  const win = {
    innerWidth: 1440, innerHeight: 900, document: doc, MutationObserver: FakeMutationObserver,
    matchMedia: () => ({ matches: false }),
    getVariables: () => gVars,
    insertOrAssignVariables: async (p) => Object.assign(gVars, p),
    addEventListener() {}, removeEventListener() {},
  };
  doc.defaultView = win;
  doc.location = { protocol: 'file:' };
  doc.createElement = tag => { const n = makeEl(tag); n.ownerDocument = doc; return n; };
  globalThis.window = win;
  globalThis.document = doc;

  const backdrop = makeEl('div', { id: 'fx-backdrop', classes: ['fx-screen'] });
  const panel = makeEl('div', { id: 'fx-main-panel', classes: ['fx-phone', 'fx-desktop', 'fx-pc-wide'], dataset: { theme: 'dark', homeMode: 'ios', desktopHome: 'ios', phoneHome: 'ios' } });
  panel.ownerDocument = doc;
  backdrop.appendChild(panel);
  const winRight = makeEl('div', { id: 'fx-pc-win-right' });
  const weatherBtn = makeEl('button', { id: 'fx-pc-win-weather' });
  const compBtn = makeEl('button', { id: 'fx-pc-companion-btn' });
  const closeWinBtn = makeEl('button', { id: 'fx-ios-home-close-btn' });
  // Simulate PC Home compact bar: compBtn & closeWinBtn temporarily outside winRight during mount
  winRight.appendChild(weatherBtn);
  const shade = makeEl('div', { id: 'fx-ios-cc-shade', classes: ['ios-shade'], hidden: true });
  const quick = makeEl('section', { classes: ['ios-quick'] });
  const opSlider = makeEl('div', { attrs: { 'data-cc-slider': 'opacity' } });
  const volSlider = makeEl('div', { attrs: { 'data-cc-slider': 'volume' } });
  const radioBar = makeEl('div', { classes: ['cc-radio-bar'], hidden: true });
  const thumb = makeEl('span', { classes: ['cc-radio-thumb'] });
  const thumbImg = makeEl('img', { hidden: true });
  thumb.appendChild(thumbImg);
  radioBar.appendChild(thumb);
  quick.appendChild(opSlider); quick.appendChild(volSlider); quick.appendChild(radioBar);
  shade.appendChild(quick);
  panel.appendChild(winRight); panel.appendChild(shade);

  uiHooks.homePlayer = () => ({ track: { title: '静默海潮' }, get cover() { return coverUrl; }, playing: false, get volume() { return volValue; } });

  const store = new DisposableStore();
  t.after(() => {
    store.dispose();
    Date.now = prevNow;
    uiHooks.homePlayer = prevPlayer;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  });

  bindIosHome(store, panel, () => {}, () => {}, () => {}, () => {});

  // P1-2: When syncPcCompactBar later restores compBtn & closeWinBtn right after weather (before ccBtn), rightObs re-anchors ccBtn before compBtn!
  const ccBtn = winRight.querySelector('#fx-pc-cc-btn');
  assert.ok(ccBtn);
  winRight.insertBefore(compBtn, ccBtn);
  winRight.insertBefore(closeWinBtn, ccBtn);
  assert.deepEqual(winRight.children.map(c => c.id), ['fx-pc-win-weather', 'fx-pc-companion-btn', 'fx-ios-home-close-btn', 'fx-pc-cc-btn']);
  const rightObs = observers.find(o => o.target === winRight);
  assert.ok(rightObs, 'must observe #fx-pc-win-right childList');
  rightObs.trigger();
  assert.deepEqual(winRight.children.map(c => c.id), ['fx-pc-win-weather', 'fx-pc-cc-btn', 'fx-pc-companion-btn', 'fx-ios-home-close-btn']);

  // P0-2 + P1-1: Open sets fx-cc-open on #fx-backdrop; ghost click within 320ms on shade is ignored; click after 320ms closes!
  assert.equal(toggleIosQuickControl(true), true);
  assert.equal(backdrop.classList.contains('fx-cc-open'), true);
  now += 80;
  shade.emit('click', { target: shade });
  assert.equal(shade.classList.contains('is-open'), true, 'ghost click within 320ms must not close CC');
  assert.equal(backdrop.classList.contains('fx-cc-open'), true);

  // P1-3 + P2-2 + P2-A: Verify 3-threshold contrast classes across 0%, 22%, 50%, 85%, 91%, 92%, 100%
  // At open: opacity=100% (100% track) -> is-val-dark=true; volume=22% -> is-lbl-light=false, is-ico-light=true, is-val-dark=false
  assert.equal(opSlider.classList.contains('is-val-dark'), true);
  assert.equal(opSlider.classList.contains('is-ico-light'), false);
  assert.equal(opSlider.classList.contains('is-lbl-light'), false);
  assert.equal(volSlider.classList.contains('is-lbl-light'), false, 'at 22% label sits inside white fill -> dark text');
  assert.equal(volSlider.classList.contains('is-ico-light'), true, 'at 22% icon sits above white fill -> light icon');
  assert.equal(volSlider.classList.contains('is-val-dark'), false);

  volValue = 0;
  toggleIosQuickControl(true);
  assert.equal(volSlider.classList.contains('is-lbl-light'), true);
  assert.equal(volSlider.classList.contains('is-ico-light'), true);
  assert.equal(volSlider.classList.contains('is-val-dark'), false);

  volValue = 0.5;
  toggleIosQuickControl(true);
  assert.equal(volSlider.classList.contains('is-lbl-light'), false);
  assert.equal(volSlider.classList.contains('is-ico-light'), false);
  assert.equal(volSlider.classList.contains('is-val-dark'), false);

  volValue = 0.85;
  toggleIosQuickControl(true);
  assert.equal(volSlider.classList.contains('is-val-dark'), false, 'default 85% stays light text above white fill');

  volValue = 0.91;
  toggleIosQuickControl(true);
  assert.equal(volSlider.classList.contains('is-val-dark'), false, '91% stays light text until fill covers value');

  volValue = 0.92;
  toggleIosQuickControl(true);
  assert.equal(volSlider.classList.contains('is-val-dark'), true, '92%+ switches to dark text on white fill');

  // P2-3: Broken cover stays hidden before load, clears src on error, unhides only on load of valid cover
  assert.equal(thumbImg.hidden, true, 'unloaded cover stays hidden');
  assert.equal(thumbImg.getAttribute('src'), 'https://broken.example/404.jpg');
  thumbImg.emit('error');
  assert.equal(thumbImg.hidden, true);
  assert.equal(thumbImg.getAttribute('src'), null);
  toggleIosQuickControl(true);
  assert.equal(thumbImg.getAttribute('src'), null, 'same broken cover is not re-fetched');
  coverUrl = 'https://good.example/cover.webp';
  toggleIosQuickControl(true);
  assert.equal(thumbImg.hidden, true);
  assert.equal(thumbImg.getAttribute('src'), 'https://good.example/cover.webp');
  thumbImg.emit('load');
  assert.equal(thumbImg.hidden, false);

  // Backdrop click after 320ms initiates close; immediate close / dispose clears fx-cc-open & disconnects observer
  now += 350;
  shade.emit('click', { target: shade });
  assert.equal(shade.classList.contains('is-closing'), true);
  assert.equal(backdrop.classList.contains('fx-cc-open'), true, 'keep elevated floating ball hidden during closing animation');
  store.dispose();
  assert.equal(backdrop.classList.contains('fx-cc-open'), false);
  assert.equal(rightObs.disconnected, true);
});

test('R18 Round-4: renderIosHome 冷态立即渲染，温态在 morph 期间延迟至 fx:panel-morph-end（切走自动取消）', (t) => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const makeClassList = (initial = []) => {
    const set = new Set(initial);
    return {
      add: (...c) => c.forEach(x => x && set.add(x)),
      remove: (...c) => c.forEach(x => set.delete(x)),
      contains: c => set.has(c),
      toggle: (c, f) => (f === undefined ? (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) : (f ? set.add(c) : set.delete(c), Boolean(f))),
    };
  };
  const makeEl = (tag = 'div', { id = '', cls = [], dataset = {} } = {}) => {
    const listeners = new Map();
    const attrs = new Map();
    const clsSet = new Set(cls);
    if (id) attrs.set('id', id);
    const el = {
      nodeType: 1, tagName: tag.toUpperCase(),
      get id() { return attrs.get('id') || ''; }, set id(v) { attrs.set('id', String(v)); },
      get className() { return [...clsSet].join(' '); },
      set className(v) { clsSet.clear(); String(v || '').split(/\s+/).forEach(c => c && clsSet.add(c)); },
      classList: {
        add: (...c) => c.forEach(x => x && clsSet.add(x)),
        remove: (...c) => c.forEach(x => clsSet.delete(x)),
        contains: c => clsSet.has(c),
        toggle: (c, f) => (f === undefined ? (clsSet.has(c) ? (clsSet.delete(c), false) : (clsSet.add(c), true)) : (f ? clsSet.add(c) : clsSet.delete(c), Boolean(f))),
      },
      dataset: { ...dataset },
      style: { display: 'flex', setProperty(k, v) { this[k] = String(v); }, removeProperty(k) { delete this[k]; } },
      children: [], parentElement: null, parentNode: null, hidden: false, inert: false,
      offsetTop: 0, offsetHeight: 20, clientHeight: 600, clientWidth: 360, textContent: '',
      get childElementCount() { return this.children.length; },
      get firstElementChild() { return this.children[0] || null; },
      setAttribute(k, v) { attrs.set(k, String(v)); },
      getAttribute(k) { return attrs.get(k) ?? null; },
      remove() {
        const p = this.parentElement || this.parentNode;
        if (!p) return;
        const i = p.children.indexOf(this);
        if (i >= 0) p.children.splice(i, 1);
        this.parentElement = null; this.parentNode = null;
      },
      append(...nodes) {
        for (const n of nodes) {
          if (!n) continue;
          n.remove?.();
          n.parentElement = this; n.parentNode = this;
          this.children.push(n);
        }
      },
      appendChild(n) { this.append(n); return n; },
      insertBefore(node, ref) {
        node.remove?.();
        node.parentElement = this; node.parentNode = this;
        const idx = ref ? this.children.indexOf(ref) : -1;
        if (idx >= 0) this.children.splice(idx, 0, node);
        else this.children.push(node);
        return node;
      },
      replaceChildren(...nodes) {
        for (const c of [...this.children]) { c.parentElement = null; c.parentNode = null; }
        this.children.length = 0;
        this.append(...nodes);
      },
      cloneNode(deep = false) {
        const copy = makeEl(tag, { dataset: { ...this.dataset } });
        copy.offsetTop = this.offsetTop; copy.offsetHeight = this.offsetHeight;
        copy.clientHeight = this.clientHeight; copy.clientWidth = this.clientWidth;
        copy.textContent = this.textContent;
        for (const k of ['fx-ios-main', 'ios-library', 'ios-grid', 'ios-lib-card', 'ios-lib-count', 'ios-lib-title', 'ios-tile', 'ios-label', 'ios-page-dot']) {
          if (this.classList.contains(k)) copy.classList.add(k);
        }
        if (deep) copy.append(...this.children.map(c => c.cloneNode(true)));
        return copy;
      },
      addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
      removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
      dispatchEvent(ev) { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); return true; },
      matches(sel) {
        return String(sel).split(',').some(part => {
          const s = part.trim();
          if (s.includes(' ')) {
            const ps = s.split(/\s+/);
            return el.matches(ps.at(-1)) && Boolean(el.parentElement?.closest?.(ps.slice(0, -1).join(' ')));
          }
          if (s.startsWith('#')) {
            const [idPart, ...clsParts] = s.slice(1).split('.');
            return el.id === idPart && clsParts.every(c => el.classList.contains(c));
          }
          if (s.startsWith('.')) return s.slice(1).split('.').every(c => el.classList.contains(c));
          const m = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
          if (m) {
            const val = m[1].startsWith('data-') ? el.dataset[m[1].slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())] : attrs.get(m[1]);
            return m[2] === undefined ? val !== undefined : val === m[2];
          }
          return el.tagName === s.toUpperCase();
        });
      },
      closest(sel) { let cur = el; while (cur && cur.nodeType === 1) { if (cur.matches(sel)) return cur; cur = cur.parentElement; } return null; },
      querySelectorAll(sel) { const out = []; const walk = n => { for (const c of n.children) { if (c.matches(sel)) out.push(c); walk(c); } }; walk(el); return out; },
      querySelector(sel) { return el.querySelectorAll(sel)[0] || null; },
    };
    return el;
  };

  let styleReads = 0;
  const doc = makeEl('document');
  const win = {
    document: doc, innerWidth: 1440, innerHeight: 900,
    matchMedia: () => ({ matches: false }),
    getComputedStyle: () => { styleReads += 1; return { rowGap: '12px', gridTemplateColumns: '60px', paddingTop: '16px' }; },
    addEventListener() {}, removeEventListener() {},
  };
  doc.defaultView = win;
  doc.location = { protocol: 'file:' };
  doc.createElement = tag => { const n = makeEl(tag); n.ownerDocument = doc; return n; };
  globalThis.window = win;
  globalThis.document = doc;

  const panel = makeEl('div', { id: 'fx-main-panel', cls: ['fx-phone', 'fx-desktop', 'fx-phone-home'], dataset: { theme: 'dark', homeMode: 'ios', desktopHome: 'ios', phoneHome: 'ios' } });
  panel.ownerDocument = doc;
  const homeView = makeEl('div', { id: 'fx-view-home', cls: ['fx-view', 'active'] });
  const root = makeEl('div', { cls: ['fx-ios'] }); root.ownerDocument = doc;
  const pager = makeEl('div', { cls: ['fx-ios-pager'] }); pager.clientHeight = 620; pager.clientWidth = 360;
  const track = makeEl('div', { cls: ['fx-ios-track'] });
  const main = makeEl('section', { cls: ['fx-ios-main'] });
  const mainInner = makeEl('div'); mainInner.append(makeEl('div', { cls: ['ios-grid'] })); main.append(mainInner);
  const lib = makeEl('section', { cls: ['ios-library'] });
  const libInner = makeEl('div'); const title = makeEl('div', { cls: ['ios-lib-title'] });
  const mkCard = () => { const c = makeEl('div', { cls: ['ios-lib-card'] }); c.append(makeEl('span', { cls: ['ios-lib-count'] }), makeEl('div', { cls: ['ios-grid'] })); return c; };
  libInner.append(title, mkCard(), mkCard()); lib.append(libInner);
  track.append(main, lib); pager.append(track);
  const dock = makeEl('div', { cls: ['ios-dock'] });
  const dots = makeEl('div', { cls: ['ios-pages'] }); dots.offsetTop = 540;
  dots.append(makeEl('button', { cls: ['ios-page-dot'] }), makeEl('button', { cls: ['ios-done-pill'] }));
  const stash = makeEl('div', { cls: ['fx-ios-widgets'] });
  for (const w of ['world', 'player']) stash.append(makeEl('div', { dataset: { widget: w } }));
  root.append(pager, dock, dots, stash);
  homeView.append(root);
  panel.append(homeView);

  let afterRenderCalls = 0;
  const store = new DisposableStore();
  t.after(() => {
    store.dispose();
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  });

  bindIosHome(store, panel, () => {}, () => {}, () => {}, () => {}, () => { afterRenderCalls += 1; });

  // 1) Cold first render renders immediately even if panel is morphing (zero blank frame)
  panel.dataset.fxMorphing = '1';
  assert.equal(renderIosHome(), true, 'cold first render must run immediately');
  assert.ok(root.querySelectorAll('.ios-tile').length > 0, 'cold render must populate home tiles');
  assert.ok(styleReads > 0, 'cold render must compute initial page layout');

  // 2) Warm re-render during morph defers paint/reflow/badges to fx:panel-morph-end
  styleReads = 0;
  assert.equal(renderIosHome(), false, 'warm render during morph must defer');
  assert.equal(styleReads, 0, 'warm deferred render must perform zero synchronous layout reads on Frame 0');
  assert.equal(afterRenderCalls, 0);

  // 3) fx:panel-morph-end settles warm deferred render ONCE cleanly
  delete panel.dataset.fxMorphing;
  pager.clientHeight = 640;
  panel.dispatchEvent({ type: 'fx:panel-morph-end' });
  assert.equal(afterRenderCalls, 1, 'deferred home badges/sync must run once on fx:panel-morph-end');
  assert.ok(styleReads > 0, 'settled morph-end must run layout once at final dimensions');

  // 4) Navigating away from Home mid-morph cancels deferred Home render cleanly
  panel.dataset.fxMorphing = '1';
  styleReads = 0;
  assert.equal(renderIosHome(), false);
  homeView.classList.remove('active');
  delete panel.dataset.fxMorphing;
  panel.dispatchEvent({ type: 'fx:panel-morph-end' });
  assert.equal(afterRenderCalls, 1, 'deferred Home render must cancel if Home is no longer active');
  assert.equal(styleReads, 0, 'cancelled deferred Home render must do zero layout work');

  // 5) Non-morphing warm re-render runs synchronously as normal
  homeView.classList.add('active');
  assert.equal(renderIosHome(), true);
});
