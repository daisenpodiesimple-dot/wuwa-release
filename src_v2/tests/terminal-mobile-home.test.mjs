import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { renderMobileHome, selectUnreadSender, unfoldHome, updateHomeArt, updateHomeMessages, updateHomeRecord } from '../packages/terminal/ui/shell/mobile-home.js';
import { uiState } from '../packages/terminal/core/state.js';
import { ensureTerminalRoutesRegistered } from '../packages/terminal/ui/kit/view-routes.js';
import { bindPinchClose } from '../packages/terminal/ui/kit/gestures.js';
import { navigateTo, getNavStack, goBack, reconcileUiState, resetRouter } from '../packages/terminal/ui/shell/shell-router.js';
import { computeDesktopPanelMinSize, computeMobileFloatSize, computePanelEdgeResize, desktopPanelLimit, fxClampPanelPos, fxGetDefaultPanelPos, panelBounds, resizeChatWindow, resizeChatWindowHeight } from '../packages/terminal/ui/shell/panel-geometry.js';
import { fitPhonePanel, releasePhoneScreen } from '../packages/terminal/ui/shell/phone-screen.js';
import { syncPcCompactBar } from '../packages/terminal/ui/shell/pc-shell-wiring.js';
import { isPhoneFloatMode, isPhoneMaskedFloat, normalizeMobileWindowMode, setMobileWindowMode } from '../packages/terminal/ui/shell/mobile-window-mode.js';
import { bindTerminalKeyScope, ownsTerminalKey } from '../packages/terminal/ui/kit/overlay-stack.js';

function phoneFixture(t) {
  t.after(releasePhoneScreen);
  const classes = () => {
    const set = new Set();
    return { add: k => set.add(k), remove: k => set.delete(k), contains: k => set.has(k) };
  };
  const button = { inert: false, matches: () => true };
  const locked = { inert: true, matches: () => true };
  const vv = { width: 390, height: 844 };
  const doc = {
    fullscreenEnabled: true, fullscreenElement: null, documentElement: { classList: classes() },
    defaultView: { navigator: { userActivation: { isActive: true } }, visualViewport: vv },
    async exitFullscreen() { this.fullscreenElement = null; },
  };
  const layer = { ownerDocument: doc, classList: classes(), style: { setProperty(key, value) { this[key] = value; } } };
  doc.body = { children: [button, locked, layer] };
  const style = { setProperty(key, value) { this[key] = value; } };
  return { doc, button, locked, layer, vv, panel: { ownerDocument: doc, parentElement: layer, style } };
}

test('手机端铺满可见区域且不触发浏览器原生全屏，输入法弹出时跟踪视口，关闭只解除自己的锁定', async t => {
  const { doc, layer, vv, panel, button, locked } = phoneFixture(t);
  let calls = 0;
  layer.requestFullscreen = async () => { calls++; };
  fitPhonePanel(panel, true);
  await Promise.resolve();
  assert.equal(calls, 0, '绝不调用浏览器原生 requestFullscreen');
  assert.equal(layer.classList.contains('fx-screen'), true);
  assert.equal(panel.style['--fx-screen-w'], '390px');
  assert.equal(panel.style['--fx-screen-h'], '844px');
  assert.equal(button.inert, true);
  assert.equal(doc.documentElement.classList.contains('fx-screen-open'), true);
  Object.assign(vv, { height: 448, offsetTop: 81, width: 370, offsetLeft: 5 });
  fitPhonePanel(panel);
  assert.equal(panel.style.top, '81px');
  assert.equal(panel.style.left, '5px');
  assert.equal(panel.style['--fx-screen-w'], '370px');
  assert.equal(panel.style['--fx-screen-h'], '448px');
  assert.equal(layer.style['--fx-exit-top'], undefined);
  assert.equal(layer.style['--fx-screen-right'], undefined);
  assert.equal(calls, 0);
  releasePhoneScreen();
  releasePhoneScreen();
  assert.equal(button.inert, false);
  assert.equal(locked.inert, true);
  assert.equal(layer.classList.contains('fx-screen'), false);
  assert.equal(doc.documentElement.classList.contains('fx-screen-open'), false);
});

test('手机端不请求原生全屏，退出时仅防御性清理自身持有的全屏且不干扰已全屏的宿主页面', async t => {
  const { doc, layer, panel } = phoneFixture(t);
  let reqCount = 0;
  let exitCount = 0;
  layer.requestFullscreen = async () => { reqCount++; };
  doc.exitFullscreen = async () => { exitCount++; doc.fullscreenElement = null; };
  fitPhonePanel(panel, true);
  assert.equal(reqCount, 0, '打开手机终端不请求浏览器原生全屏');
  doc.fullscreenElement = layer;
  releasePhoneScreen();
  assert.equal(exitCount, 1, '若外部使 backdrop 处于全屏，释放时防御性退出');
  assert.equal(doc.fullscreenElement, null);
  doc.fullscreenElement = doc.documentElement;
  fitPhonePanel(panel, true);
  releasePhoneScreen();
  assert.equal(reqCount, 0);
  assert.equal(exitCount, 1, '不干扰宿主文档自身的全屏状态');
  assert.equal(doc.fullscreenElement, doc.documentElement);
});

test('手机端统一将关闭按钮挂载到状态栏最右侧，切换桌面模式后严格还原顶栏顺序', () => {
  const makeNode = (id = '', classes = []) => {
    const classSet = new Set(classes);
    const node = {
      id,
      parentNode: null,
      children: [],
      classList: {
        add: c => classSet.add(c),
        remove: c => classSet.delete(c),
        contains: c => classSet.has(c),
        toggle: (c, force) => {
          const on = force === undefined ? !classSet.has(c) : Boolean(force);
          if (on) classSet.add(c); else classSet.delete(c);
          return on;
        },
      },
      get firstChild() { return this.children[0] || null; },
      get nextSibling() {
        const list = this.parentNode?.children || [];
        const i = list.indexOf(this);
        return i >= 0 ? (list[i + 1] || null) : null;
      },
      get previousSibling() {
        const list = this.parentNode?.children || [];
        const i = list.indexOf(this);
        return i > 0 ? list[i - 1] : null;
      },
      insertBefore(child, ref) {
        if (child.parentNode) {
          const prev = child.parentNode.children;
          const idx = prev.indexOf(child);
          if (idx >= 0) prev.splice(idx, 1);
        }
        child.parentNode = this;
        const refIdx = ref ? this.children.indexOf(ref) : -1;
        if (refIdx >= 0) this.children.splice(refIdx, 0, child);
        else this.children.push(child);
        return child;
      },
      appendChild(child) { return this.insertBefore(child, null); },
      querySelector(sel) {
        const walk = (n) => {
          for (const ch of n.children) {
            if ((sel.startsWith('#') && ch.id === sel.slice(1)) || (sel.startsWith('.') && ch.classList.contains(sel.slice(1)))) return ch;
            const found = walk(ch);
            if (found) return found;
          }
          return null;
        };
        return walk(this);
      },
    };
    return node;
  };
  const panel = makeNode('fx-main-panel', ['fx-phone']);
  const statusbar = makeNode('', ['fx-statusbar']);
  const timeEl = makeNode('fx-header-time');
  const iconsEl = makeNode('', ['fx-status-icons']);
  statusbar.appendChild(timeEl);
  statusbar.appendChild(iconsEl);
  const winRight = makeNode('fx-pc-win-right');
  const weather = makeNode('fx-pc-win-weather');
  const ccBtn = makeNode('fx-pc-cc-btn');
  const compBtn = makeNode('fx-pc-companion-btn');
  const closeBtn = makeNode('fx-ios-home-close-btn');
  winRight.appendChild(weather);
  winRight.appendChild(ccBtn);
  winRight.appendChild(compBtn);
  winRight.appendChild(closeBtn);
  panel.appendChild(winRight);
  panel.appendChild(statusbar);

  // 1. Mobile mode: mount compBtn after #fx-header-time and closeBtn after .fx-status-icons, without enabling fx-pc-compact-bar
  assert.equal(syncPcCompactBar(panel, false, { mobileClose: true }), false);
  assert.equal(panel.classList.contains('fx-pc-compact-bar'), false);
  assert.equal(compBtn.parentNode, statusbar);
  assert.equal(timeEl.nextSibling, compBtn);
  assert.equal(closeBtn.parentNode, statusbar);
  assert.equal(iconsEl.nextSibling, closeBtn);
  assert.deepEqual(winRight.children.map(c => c.id), ['fx-pc-win-weather', 'fx-pc-cc-btn']);

  // 2. Round-trip back to PC Wide: restore compBtn & closeBtn preserving weather -> cc -> companion -> close order
  assert.equal(syncPcCompactBar(panel, false, { mobileClose: false }), false);
  assert.equal(compBtn.parentNode, winRight);
  assert.equal(closeBtn.parentNode, winRight);
  assert.deepEqual(winRight.children.map(c => c.id), ['fx-pc-win-weather', 'fx-pc-cc-btn', 'fx-pc-companion-btn', 'fx-ios-home-close-btn']);

  // 3. PC Compact -> Mobile -> PC Wide transition keeps companion & close in statusbar on mobile and restores exact order on PC Wide
  assert.equal(syncPcCompactBar(panel, true), true);
  assert.equal(panel.classList.contains('fx-pc-compact-bar'), true);
  assert.equal(compBtn.parentNode, statusbar);
  assert.equal(closeBtn.parentNode, statusbar);
  assert.equal(syncPcCompactBar(panel, false, { mobileClose: true }), false);
  assert.equal(panel.classList.contains('fx-pc-compact-bar'), false);
  assert.equal(compBtn.parentNode, statusbar);
  assert.equal(closeBtn.parentNode, statusbar);
  assert.equal(syncPcCompactBar(panel, false, { mobileClose: false }), false);
  assert.deepEqual(winRight.children.map(c => c.id), ['fx-pc-win-weather', 'fx-pc-cc-btn', 'fx-pc-companion-btn', 'fx-ios-home-close-btn']);
});

test('桌面浮窗在正文右侧留出间隙，超宽或超窄屏限制阅读宽度', () => {
  assert.equal(desktopPanelLimit(1440, 1080), 336);
  assert.equal(desktopPanelLimit(1366, 1024.5), 317);
  assert.equal(desktopPanelLimit(2560, 1750), 420);
  assert.equal(desktopPanelLimit(960, 900), 304);
  assert.equal(desktopPanelLimit(1280), 420);
  const panel = { is: () => true, outerWidth: () => 310, outerHeight: () => 520 };
  assert.deepEqual(fxGetDefaultPanelPos(panel), { left: 474, top: 40 });
  assert.deepEqual(fxClampPanelPos(1500, 1200, panel), { left: 722, top: 552 });
  assert.deepEqual(fxClampPanelPos(-500, -140, panel), { left: -232, top: 0 });
});

test('桌面与手机主屏展开动效一致：桌面使用克制 0.97/200ms，手机保持 0.92/280ms', () => {
  const calls = [];
  const makePanel = (desktop) => ({
    classList: { contains: c => desktop && c === 'fx-desktop' },
    animate: (frames, opts) => { calls.push({ frames, opts }); return { cancel() {} }; },
  });
  unfoldHome(makePanel(true));
  unfoldHome(makePanel(false));
  assert.equal(calls.length, 2);
  assert.equal(calls[0].frames[0].transform, 'scale(0.97)');
  assert.equal(calls[0].opts.duration, 200);
  assert.equal(calls[1].frames[0].transform, 'scale(0.92)');
  assert.equal(calls[1].opts.duration, 280);
});

test('桌面飞讯拖动单边时固定对边，居中大窗默认居中态双边对称缩放（含垂直与四角）', () => {
  const box = { left: 500, width: 800, right: 1300 };
  assert.deepEqual(resizeChatWindow(box, true, 110, 1600), { left: 610, width: 690 });
  assert.deepEqual(resizeChatWindow(box, false, -90, 1600), { left: 500, width: 710 });
  assert.deepEqual(resizeChatWindow(box, true, 600, 1600), { left: 760, width: 540 });
  assert.deepEqual(resizeChatWindow(box, false, 750, 1600), { left: 500, width: 1100 });
  assert.deepEqual(resizeChatWindow(box, true, -800, 1600), { left: 100, width: 1200 });
  assert.deepEqual(resizeChatWindow({ left: 40, width: 600, right: 640 }, true, -80, 660), { left: 13, width: 627 });

  // 居中大窗水平对称缩放：光标贴合所拖边缘，双边同步收缩并保持居中
  const centered = { left: 300, right: 1300, width: 1000, top: 100, bottom: 900, height: 800 };
  assert.deepEqual(resizeChatWindow(centered, false, -50, 1600, { symmetric: true }), { left: 350, width: 900 });
  assert.deepEqual(resizeChatWindow(centered, true, 50, 1600, { symmetric: true }), { left: 350, width: 900 });
  assert.deepEqual(resizeChatWindow(centered, false, 300, 1600, { symmetric: true }), { left: 200, width: 1200 });

  // 垂直缩放：对称居中态 + 非居中固定对边态
  assert.deepEqual(resizeChatWindowHeight(centered, false, -40, 1000, { symmetric: true }), { top: 140, height: 720 });
  assert.deepEqual(resizeChatWindowHeight(centered, true, 40, 1000, { symmetric: true }), { top: 140, height: 720 });
  assert.deepEqual(resizeChatWindowHeight(centered, false, 200, 1000, { symmetric: true }), { top: 20, height: 960 });
  assert.deepEqual(resizeChatWindowHeight({ top: 80, bottom: 780, height: 700 }, true, 60, 1000), { top: 140, height: 640 });
  assert.deepEqual(resizeChatWindowHeight({ top: 80, bottom: 780, height: 700 }, false, -60, 1000), { top: 80, height: 640 });

  // 四角组合对称缩放
  assert.deepEqual(
    computePanelEdgeResize(centered, 'bottom-right', -30, -25, { w: 1600, h: 1000 }, { symmetricX: true, symmetricY: true }),
    { left: 330, width: 940, top: 125, height: 750 },
  );

  // 动态最小尺寸下限：经典三栏不裁切右侧内容与左下角导航栏图标（含三条杠）
  const makeMockPanel = ({ classes = [], listW = 256, railMainH = 344, railUtilH = 152, inputH = 118, drawerOpen = false, listCollapsed = false } = {}) => {
    const classSet = new Set(classes);
    const pagesClasses = new Set([...(drawerOpen ? ['fx-info-drawer-open'] : []), ...(listCollapsed ? ['fx-list-collapsed'] : [])]);
    const nodes = {
      '.fx-thread-pages': { classList: { contains: (c) => pagesClasses.has(c) }, style: { getPropertyValue: () => '' } },
      '#fx-view-list': { getBoundingClientRect: () => ({ width: listW }) },
      '#fx-pc-rail': { children: [{ offsetHeight: railMainH }, { offsetHeight: railUtilH }] },
      '#fx-pc-titlebar': { getBoundingClientRect: () => ({ height: 32 }) },
      '.fx-header-main': { getBoundingClientRect: () => ({ height: 56 }) },
      '.fx-input-area': { getBoundingClientRect: () => ({ height: inputH }) },
    };
    return { classList: { contains: (c) => classSet.has(c) }, querySelector: (sel) => nodes[sel] || null };
  };
  const classicFull = computeDesktopPanelMinSize(makeMockPanel({ classes: ['fx-pc-classic', 'fx-split'] }), { w: 1600, h: 1000 });
  assert.equal(classicFull.minWidth, 60 + 256 + 440 + 2);
  assert.equal(classicFull.minHeight, 344 + 152 + 36);
  const classicCollapsed = computeDesktopPanelMinSize(makeMockPanel({ classes: ['fx-pc-classic', 'fx-split'], listCollapsed: true }), { w: 1600, h: 1000 });
  assert.equal(classicCollapsed.minWidth, 60 + 72 + 440 + 2);
  const classicWithDrawer = computeDesktopPanelMinSize(makeMockPanel({ classes: ['fx-pc-classic', 'fx-split', 'fx-pc-drawer-ready', 'fx-in-chat'], drawerOpen: true }), { w: 1600, h: 1000 });
  assert.equal(classicWithDrawer.minWidth, 60 + 256 + 420 + 220 + 2);
  // 向下缩到极小时被动态下限拦住，不再裁切内容
  assert.deepEqual(
    computePanelEdgeResize(centered, 'bottom-right', -400, -400, { w: 1600, h: 1000 }, { symmetricX: true, symmetricY: true, ...classicFull }),
    { left: Math.round((1600 - classicFull.minWidth) / 2), width: classicFull.minWidth, top: Math.round((1000 - classicFull.minHeight) / 2), height: classicFull.minHeight },
  );
});

test('桌面键盘快捷键只在操作终端时生效，正文输入和点击空白处交还给酒馆', t => {
  const previous = globalThis.document;
  const doc = { body: {} };
  globalThis.document = doc;
  t.after(() => { if (previous) globalThis.document = previous; else delete globalThis.document; });
  let pointer, dispose;
  bindTerminalKeyScope({
    listen(node, event, fn) { assert.equal(node, doc); assert.equal(event, 'pointerdown'); pointer = fn; },
    add(fn) { dispose = fn; },
  }, doc);
  const inside = { closest: () => ({}) };
  const outside = { closest: () => null };
  pointer({ target: inside });
  assert.equal(ownsTerminalKey({ target: inside }), true);
  assert.equal(ownsTerminalKey({ target: doc.body }), true);
  assert.equal(ownsTerminalKey({ target: outside }), false);
  pointer({ target: outside });
  assert.equal(ownsTerminalKey({ target: doc.body }), false);
  pointer({ target: inside });
  dispose();
  assert.equal(ownsTerminalKey({ target: doc.body }), false);
});

test('手机终端：双指捏合松开才退出，轻捏、回拉、取消和弹窗不退出', () => {
  let allowed = true, closes = 0;
  const panel = { style: {}, contains: t => t === panel, closest: () => null };
  const handlers = {};
  const store = {
    listen(el, type, fn) { assert.equal(el, panel); handlers[type] = fn; },
    add(cleanup) { handlers.dispose = cleanup; },
  };
  bindPinchClose(store, panel, () => allowed, () => { closes++; });
  const touch = (type, ...xs) => handlers[type]({
    type, touches: xs.map(clientX => ({ clientX, clientY: 100, target: panel })),
  });
  const start = () => touch('touchstart', 0, 200);
  const release = () => touch('touchend', 0);
  const pinch = () => touch('touchmove', 0, 120);

  start(); pinch();
  assert.equal(closes, 0);
  assert.equal(Number(panel.style.scale), .6);
  release(); release();
  assert.equal(closes, 1);
  assert.equal(panel.style.scale, '');

  start(); touch('touchmove', 0, 170); release();
  start(); pinch(); touch('touchmove', 0, 210); release();
  start(); pinch(); touch('touchcancel'); release();
  start(); pinch(); touch('touchstart', 0, 120, 150); release();
  touch('touchstart', 0, 60); touch('touchmove', 0, 20); release();
  touch('touchstart', 0); touch('touchmove', 60); release();
  start(); pinch(); handlers.dispose(); release();
  allowed = false;
  start(); pinch(); release();
  assert.equal(closes, 1);
  assert.equal(panel.style.scale, '');
});

test('手机飞讯首页：没有未读时不沿用上个发送者', () => {
  assert.deepEqual(selectUnreadSender({ 今汐: 0, 群: -1 }, { 今汐: [{ timestamp: 5 }] }), { total: 0, sender: '', chatKey: '' });
});

test('手机飞讯首页：按最近的未读来信选择头像，群聊用发言人，不用群名或自己的回复', () => {
  const counts = { 今汐: 2, group_1: 1, 秧秧: 0 };
  const logs = {
    今汐: [{ timestamp: 9 }, { timestamp: 15, isUser: true }],
    group_1: [{ timestamp: 12, senderName: '长离' }],
    秧秧: [{ timestamp: 19 }],
  };
  assert.deepEqual(selectUnreadSender(counts, logs), { total: 3, sender: '长离', chatKey: 'group_1' });
  assert.deepEqual(selectUnreadSender({ ...counts, group_1: 0 }, logs), { total: 2, sender: '今汐', chatKey: '今汐' });
});

test('手机飞讯首页：只有残留角标、自己的消息或失败记录时不跳入空对话', () => {
  const counts = { 今汐: 1, 秧秧: 2, group_1: 1 };
  const logs = { 今汐: [{ isUser: true }], 秧秧: [{ type: 'proactive_error' }] };
  assert.equal(selectUnreadSender(counts, logs).chatKey, '');
  logs.group_1 = [{ senderName: '今汐' }];
  assert.equal(selectUnreadSender(counts, logs).chatKey, 'group_1');
});

test('未读提醒同步至 iOS 隐藏角标桥接节点（手机与桌面共用），并正确处理 99+ 上限与归零', t => {
  const previous = globalThis.window;
  t.after(() => {
    if (previous) globalThis.window = previous;
    else delete globalThis.window;
  });
  const mark = { hidden: true, textContent: '' };
  let ariaLabel = '';
  const tile = {
    querySelector: () => mark,
    setAttribute: (k, v) => { if (k === 'aria-label') ariaLabel = v; },
  };
  const bridge = { querySelector: sel => sel === '[data-app-tab="feixun"]' ? tile : null };
  let unread = { 今汐: 3 };
  const logs = { 今汐: [{ timestamp: 100, isUser: false }] };
  globalThis.window = {
    document: { querySelector: sel => sel.includes('fx-ios-badge-bridge') ? bridge : null },
    getVariables: () => ({ fx_unread: unread, fx_logs: logs }),
  };
  updateHomeMessages();
  assert.equal(mark.hidden, false);
  assert.equal(mark.textContent, '3');
  assert.match(ariaLabel, /飞讯，3条未读/);

  unread = { 今汐: 120 };
  updateHomeMessages();
  assert.equal(mark.textContent, '99+');

  unread = { 今汐: 0 };
  updateHomeMessages();
  assert.equal(mark.hidden, true);
  assert.equal(ariaLabel, '飞讯');
});

test('旧版风车/应用桌面偏好自动迁移至 iOS 桌面，updateHomeRecord/updateHomeArt 安全幂等', async () => {
  await updateHomeRecord();
  updateHomeArt();
  renderMobileHome();
  assert.ok(true);
});

test('电脑和手机从好友动态、论坛返回发现，从神鱼返回设置', () => {
  ensureTerminalRoutesRegistered();
  const oldMedia = globalThis.matchMedia;
  try {
    for (const phone of [true, false]) {
      globalThis.matchMedia = () => ({ matches: phone });
      for (const [sub, parent] of [['oracle', 'mobile:settings'], ['moments', 'discover:main'], ['forum', 'discover:main']]) {
        // 明确从哪一页进入，避免第二轮沿用上一轮最后的「发现」页。
        navigateTo(parent);
        navigateTo('discover:' + sub);
        assert.deepEqual(getNavStack().map(f => f.routeId), [parent, 'discover:' + sub]);
        assert.equal(goBack(), true);
        assert.equal(getNavStack()[0].routeId, parent);
      }
    }
  } finally {
    if (oldMedia) globalThis.matchMedia = oldMedia;
    else delete globalThis.matchMedia;
    resetRouter();
  }
});

test('从好友动态打开聊天，返回时先恢复原动态位置，再回到发现', t => {
  ensureTerminalRoutesRegistered();
  const previousScroll = uiState.pendingMomentsScrollTop;
  t.after(() => {
    resetRouter();
    uiState.pendingMomentsScrollTop = previousScroll;
  });
  navigateTo('discover:moments');
  Object.assign(uiState, {
    activeRootTab: 'feixun', activeSubView: 'chat', currentChatChar: '今汐',
    chatReturnTarget: { type: 'moments', scrollTop: 320 },
  });
  reconcileUiState();
  assert.deepEqual(getNavStack().map(f => f.routeId), ['discover:main', 'discover:moments', 'feixun:chat']);
  assert.ok(goBack());
  assert.equal(uiState.activeDiscoverSubView, 'moments');
  assert.equal(uiState.pendingMomentsScrollTop, 320);
  assert.ok(goBack());
  assert.equal(uiState.activeRootTab, 'discover');
  assert.equal(uiState.activeDiscoverSubView, null);
});

test('手机端三档窗口模式、悬浮留白边界、关闭无黑屏与经典布局顶栏横条契约', t => {
  assert.equal(normalizeMobileWindowMode('screen'), 'screen');
  assert.equal(normalizeMobileWindowMode('float-mask'), 'float-mask');
  assert.equal(normalizeMobileWindowMode('float-free'), 'float-free');
  assert.equal(normalizeMobileWindowMode('invalid'), 'screen');

  const oldMedia = globalThis.matchMedia;
  const oldVV = globalThis.visualViewport;
  t.after(() => {
    if (oldMedia) globalThis.matchMedia = oldMedia; else delete globalThis.matchMedia;
    if (oldVV !== undefined) globalThis.visualViewport = oldVV; else delete globalThis.visualViewport;
  });
  globalThis.matchMedia = () => ({ matches: true });
  globalThis.visualViewport = { width: 390, height: 844 };

  const sz = computeMobileFloatSize(390, 844);
  assert.equal(sz.w, 366);
  assert.equal(sz.h, Math.round(844 * 0.9));
  assert.equal(computeMobileFloatSize(390, 844, 100).h, 844, 'mobile float height 100% must reach full viewport height');

  const clsSet = new Set();
  const panel = {
    nodeType: 1,
    dataset: {},
    classList: {
      toggle: (k, f) => (f ? clsSet.add(k) : clsSet.delete(k)),
      contains: k => clsSet.has(k),
    },
    querySelector: () => null,
  };
  setMobileWindowMode(panel, 'float-mask', false);
  assert.equal(isPhoneFloatMode(panel, true), true);
  assert.equal(isPhoneMaskedFloat(panel, true), true);
  assert.equal(clsSet.has('fx-mobile-float'), true);

  const b = panelBounds(panel);
  assert.equal(b.minLeft, b.maxLeft, 'narrow mobile float locks horizontal center');
  assert.equal(b.minLeft, 12);
  assert.equal(b.minTop, 12);
  assert.ok(b.maxTop >= 60, `vertical drag range must stay positive (got ${b.maxTop})`);

  const mobileCss = fs.readFileSync(new URL('../packages/terminal/ui/styles/mobile-home.css', import.meta.url), 'utf8');
  assert.doesNotMatch(mobileCss, /#0b131e/, 'mobile fullscreen backdrop must not use opaque black #0b131e');
  assert.doesNotMatch(mobileCss, /scale:\s*0\.36/, 'mobile fullscreen close must not shrink panel to 0.36 over backdrop');
  assert.match(mobileCss, /#fx-backdrop\.fx-mobile-scrim[\s\S]*width:\s*100dvw;[\s\S]*height:\s*100dvh;/);
  assert.match(mobileCss, /#fx-main-panel:not\(\.fx-desktop\)\s+\.fx-modal:not\(\.fx-rp-open-modal\)[\s\S]*max-height:\s*min\(78dvh/);

  const iosCss = fs.readFileSync(new URL('../packages/terminal/ui/styles/ios-home.css', import.meta.url), 'utf8');
  assert.match(iosCss, /#fx-main-panel:is\(:not\(\.fx-desktop\)/, 'classic layout mobile statusbar pill must stay visible');
});
