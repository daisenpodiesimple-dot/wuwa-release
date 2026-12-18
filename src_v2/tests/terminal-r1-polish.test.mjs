import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DisposableStore } from '../shared/utils/dom.js';
import { minifyHtmlAsset, packTerminalHtml } from '../tools/build-minify-plugin.mjs';
import { createOverlayStack, setTerminalKeyScope } from '../packages/terminal/ui/kit/overlay-stack.js';
import { bindRadioKeyboardShortcuts } from '../packages/terminal/ui/radio-controller-helpers.js';
import {
  COMPANION_DOCK_RIGHT_CLS,
  COMPANION_RESERVE_VAR,
  applyPcCompanionSheldDock,
  bindTerminalReturnHandoff,
  clearPcCompanionSheldDock,
  getPcCompanionMode,
  isPcCompanionActive,
  setPcCompanionMode,
  syncPcCompanionUi,
  suspendTerminalPanel,
  restoreTerminalPanel,
} from '../packages/terminal/ui/shell/pc-companion.js';
import { fitPhonePanel, releasePhoneScreen } from '../packages/terminal/ui/shell/phone-screen.js';
import { fxGetDefaultPanelPos } from '../packages/terminal/ui/shell/panel-geometry.js';
import { registerRoute, resetRouter, navigateTo, goBack, getCurrentRoute } from '../packages/terminal/ui/shell/shell-router.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_V2 = path.resolve(__dirname, '..');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...c) => c.forEach(k => k && set.add(k)),
    remove: (...c) => c.forEach(k => set.delete(k)),
    contains: k => set.has(k),
    toggle: (k, f) => {
      if (f === undefined) { if (set.has(k)) { set.delete(k); return false; } set.add(k); return true; }
      if (f) set.add(k); else set.delete(k);
      return Boolean(f);
    },
  };
}

function makeStyle(display = 'flex', zIndex = '10000') {
  const props = new Map();
  return {
    display, visibility: 'visible', zIndex,
    setProperty(k, v) { props.set(k, String(v)); this[k] = String(v); },
    getPropertyValue(k) { return props.get(k) || ''; },
    removeProperty(k) { props.delete(k); delete this[k]; },
  };
}

function makeEventHost() {
  const listeners = new Map();
  return {
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
    removeEventListener(type, fn) { const arr = listeners.get(type); if (arr) listeners.set(type, arr.filter(x => x !== fn)); },
    dispatchEvent(ev) { for (const fn of [...(listeners.get(ev?.type) || [])]) fn(ev); return !ev?.defaultPrevented; },
    dispatchKey(key, extra = {}) {
      let stoppedImmediate = false;
      const ev = {
        type: 'keydown', key, code: key === ' ' ? 'Space' : key,
        defaultPrevented: false, isComposing: false, repeat: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() {},
        stopImmediatePropagation() { stoppedImmediate = true; },
        ...extra,
      };
      for (const fn of [...(listeners.get('keydown') || [])]) {
        if (stoppedImmediate) break;
        fn(ev);
      }
      return ev;
    },
  };
}

test('共享 doc 6 级 ESC 共存：单次 ESC 仅关闭 1 层、不双关电台、挂起态与原生 dialog 彻底透传', t => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const store = new DisposableStore();
  let dialogOpen = false;
  let wbVisible = false;

  const panel = {
    id: 'fx-main-panel', isConnected: true, hidden: false,
    classList: makeClassList(['fx-desktop']),
    style: makeStyle('flex', '10000'),
    getClientRects: () => [{ width: 800, height: 700 }],
    closest: sel => sel.includes('#fx-main-panel') ? panel : null,
  };
  const wbPanel = {
    id: 'wb-switcher-panel', isConnected: true, hidden: false,
    classList: makeClassList(),
    style: makeStyle('flex', '10006'),
    getClientRects: () => (wbVisible ? [{ width: 420, height: 700 }] : []),
  };
  const doc = {
    ...makeEventHost(),
    body: { tagName: 'BODY' },
    activeElement: null,
    getElementById: id => (id === 'fx-main-panel' ? panel : id === 'wb-switcher-panel' ? wbPanel : null),
    querySelector: sel => (sel === 'dialog[open]' && dialogOpen ? { tagName: 'DIALOG' } : null),
    querySelectorAll: sel => (sel.includes('#fx-main-panel') ? (wbVisible ? [panel, wbPanel] : [panel]) : []),
  };
  const win = { document: doc, matchMedia: () => ({ matches: false }), getComputedStyle: el => el.style };
  doc.defaultView = win;
  panel.ownerDocument = doc;
  wbPanel.ownerDocument = doc;
  globalThis.window = win;
  globalThis.document = doc;
  setTerminalKeyScope(true);
  t.after(() => {
    store.dispose();
    setTerminalKeyScope(false);
    if (prevWin !== undefined) globalThis.window = prevWin; else delete globalThis.window;
    if (prevDoc !== undefined) globalThis.document = prevDoc; else delete globalThis.document;
  });

  const stack = createOverlayStack({ getDoc: () => doc, getPanel: () => panel, getWin: () => win });
  let npOpen = true;
  let radioOpen = true;
  let audioToggles = 0;
  const handleRadioBack = () => {
    if (npOpen) { npOpen = false; return true; }
    if (radioOpen) { radioOpen = false; return true; }
    return false;
  };
  stack.bindEscape(store, {
    doc,
    isActive: () => !panel.classList.contains('fx-suspended') && !dialogOpen && !wbVisible,
    onFallbackEscape: () => handleRadioBack(),
  });
  bindRadioKeyboardShortcuts({
    doc, store,
    audio: { togglePlay: () => { audioToggles++; }, prev() {}, next() {} },
    isOpenOrExpanded: () => radioOpen,
    handleBack: handleRadioBack,
  });

  // Level 1: 原生 <dialog open> (Plot Trail) 存在时，Terminal & Radio 均忽略 Escape 与 Space
  dialogOpen = true;
  doc.dispatchKey('Escape', { target: doc.body });
  doc.dispatchKey(' ', { target: doc.body });
  assert.equal(npOpen, true);
  assert.equal(radioOpen, true);
  assert.equal(audioToggles, 0);
  dialogOpen = false;

  // Level 2: 世界书浮层 z=10006 在前或 Terminal .fx-suspended 时，Terminal & Radio 均忽略
  wbVisible = true;
  panel.classList.add('fx-suspended');
  doc.dispatchKey('Escape', { target: doc.body });
  doc.dispatchKey(' ', { target: doc.body });
  assert.equal(npOpen, true);
  assert.equal(audioToggles, 0);
  wbVisible = false;
  panel.classList.remove('fx-suspended');

  // Level 4: 模态弹窗存在时，单次 Escape 仅关闭弹窗，不触发电台返回
  stack.push({ id: 'test-modal', kind: 'modal', dismissible: true });
  doc.dispatchKey('Escape', { target: doc.body });
  assert.equal(stack.size(), 0);
  assert.equal(npOpen, true);
  assert.equal(radioOpen, true);

  // Level 5: Now Playing 打开时，单次 Escape 仅关闭 Now Playing，绝不同步关闭 Radio 列表
  doc.dispatchKey('Escape', { target: doc.body });
  assert.equal(npOpen, false);
  assert.equal(radioOpen, true, 'single Escape must NOT double-close Radio');

  // 再按一次 Escape 关闭 Radio
  doc.dispatchKey('Escape', { target: doc.body });
  assert.equal(radioOpen, false);
});

test('PC 伴随模式跨 <768px ↔ ≥768px 缩放不丢失偏好、打开隐藏悬浮球、PC iOS 非伴随子页居中舞台', t => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  let phone = false;
  const storage = new Map();
  const styles = new Map();
  const ball = { id: 'fx-floating-ball', classList: makeClassList() };
  const sheld = { id: 'sheld', getBoundingClientRect: () => ({ left: 320, right: 1120, width: 800, height: 900 }) };
  const panel = {
    id: 'fx-main-panel', nodeType: 1,
    dataset: { theme: 'dark', phoneHome: 'ios', desktopHome: 'ios', homeMode: 'ios' },
    classList: makeClassList(['fx-desktop']),
    style: makeStyle('flex', '9990'),
    querySelector: () => null, querySelectorAll: () => [],
  };
  const doc = {
    head: { appendChild: el => { if (el?.id) styles.set(el.id, el); return el; } },
    body: {},
    documentElement: { classList: makeClassList(), style: makeStyle() },
    getElementById: id => id === 'fx-main-panel' ? panel : id === 'sheld' ? sheld : id === 'fx-floating-ball' ? ball : styles.get(id) || null,
    createElement: () => ({ id: '', textContent: '', remove() { styles.delete(this.id); } }),
  };
  panel.ownerDocument = doc;
  const win = {
    innerWidth: 1440, innerHeight: 900, visualViewport: { width: 1440, height: 900 }, document: doc,
    matchMedia: () => ({ matches: phone }),
    localStorage: { getItem: k => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) },
  };
  globalThis.window = win;
  globalThis.document = doc;
  t.after(() => {
    clearPcCompanionSheldDock(doc);
    if (prevWin !== undefined) globalThis.window = prevWin; else delete globalThis.window;
    if (prevDoc !== undefined) globalThis.document = prevDoc; else delete globalThis.document;
  });

  // 1. 开启右侧伴随 -> #sheld 停靠且悬浮球自动隐藏
  setPcCompanionMode(panel, 'right', true);
  assert.equal(doc.documentElement.classList.contains(COMPANION_DOCK_RIGHT_CLS), true);
  assert.equal(ball.classList.contains('fx-ball-hidden-companion'), true);

  // 2. 缩窄至手机宽度 <768px -> 释放 #sheld 和悬浮球，但保留 panel.dataset.pcCompanion === 'right'
  phone = true;
  syncPcCompanionUi(panel, false);
  applyPcCompanionSheldDock(panel);
  assert.equal(doc.documentElement.classList.contains(COMPANION_DOCK_RIGHT_CLS), false);
  assert.equal(ball.classList.contains('fx-ball-hidden-companion'), false);
  assert.equal(getPcCompanionMode(panel), 'right', 'narrow viewport must preserve persisted companion side');

  // 3. 恢复桌面宽度 ≥768px -> 自动恢复伴随停靠与隐藏悬浮球
  phone = false;
  syncPcCompanionUi(panel, true);
  applyPcCompanionSheldDock(panel);
  assert.equal(isPcCompanionActive(panel, true), true);
  assert.equal(doc.documentElement.classList.contains(COMPANION_DOCK_RIGHT_CLS), true);
  assert.equal(doc.documentElement.style.getPropertyValue(COMPANION_RESERVE_VAR), '406px');
  assert.equal(ball.classList.contains('fx-ball-hidden-companion'), true);

  // 4. 关闭伴随（居中大窗仍可见）-> 悬浮球保持隐藏，且 PC iOS 非伴随子页保持居中宽舞台；挂起或关闭后立即恢复悬浮球
  setPcCompanionMode(panel, 'off', true);
  assert.equal(ball.classList.contains('fx-ball-hidden-companion'), true);
  const subAppMock = { 0: panel, is: () => false, outerWidth: () => 0, outerHeight: () => 0 };
  const pos = fxGetDefaultPanelPos(subAppMock);
  // 1440 * 0.56 = 806px -> left = (1440 - 806) / 2 = 317px（完全居中，非 1440 - 304 - 16 = 1120px）
  assert.ok(pos.left >= 280 && pos.left <= 360, `expected centered PC iOS stage, got left=${pos.left}`);
  clearPcCompanionSheldDock(doc);
  assert.equal(ball.classList.contains('fx-ball-hidden-companion'), false);
});

test('手机端 (<768px) 跨包交接挂起时同步退出原生全屏并解除宿主 inert，返回后平滑恢复', t => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  t.after(() => {
    releasePhoneScreen();
    if (prevWin !== undefined) globalThis.window = prevWin; else delete globalThis.window;
    if (prevDoc !== undefined) globalThis.document = prevDoc; else delete globalThis.document;
  });

  let requestCalls = 0;
  let exitCalls = 0;
  const sibling = { inert: false, matches: () => true };
  const backdrop = {
    id: 'fx-backdrop', classList: makeClassList(), style: makeStyle(),
    async requestFullscreen() { requestCalls++; doc.fullscreenElement = backdrop; },
  };
  const panel = {
    id: 'fx-main-panel', parentElement: backdrop,
    classList: makeClassList(['fx-phone']), dataset: { homeMode: 'ios' },
    style: makeStyle('flex'), tabIndex: -1, hasAttribute: () => true, focus() {},
  };
  const doc = {
    fullscreenEnabled: true, fullscreenElement: null,
    documentElement: { classList: makeClassList(), style: makeStyle() },
    body: { children: [sibling, backdrop] },
    getElementById: id => id === 'fx-main-panel' ? panel : id === 'fx-backdrop' ? backdrop : null,
    async exitFullscreen() { exitCalls++; this.fullscreenElement = null; },
  };
  const win = {
    innerWidth: 393, innerHeight: 852, visualViewport: { width: 393, height: 852, offsetLeft: 0, offsetTop: 0 },
    navigator: { userActivation: { isActive: true } }, document: doc,
    matchMedia: () => ({ matches: true }),
  };
  doc.defaultView = win;
  backdrop.ownerDocument = doc;
  panel.ownerDocument = doc;
  globalThis.window = win;
  globalThis.document = doc;

  fitPhonePanel(panel, true);
  assert.equal(requestCalls, 0);
  assert.equal(doc.fullscreenElement, null);
  assert.equal(sibling.inert, true);

  // 若外部令 backdrop 处于全屏，挂起交接给世界书 / 漂泊行迹时仍防御性退出并释放 sibling.inert
  doc.fullscreenElement = backdrop;
  suspendTerminalPanel(panel);
  assert.equal(exitCalls, 1);
  assert.equal(doc.fullscreenElement, null);
  assert.equal(sibling.inert, false);
  assert.equal(panel.classList.contains('fx-suspended'), true);

  // 返回终端 -> 恢复 sibling.inert 并移除挂起类
  restoreTerminalPanel(panel, { from: 'worldbook' });
  assert.equal(panel.classList.contains('fx-suspended'), false);
  assert.equal(sibling.inert, true);
});

test('navigate-statusbar 返回事件彻底释放手机全屏锁与 PC 伴随停靠/隐藏悬浮球且不闪现终端', t => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const store = new DisposableStore();
  t.after(() => {
    store.dispose();
    releasePhoneScreen();
    clearPcCompanionSheldDock();
    if (prevWin !== undefined) globalThis.window = prevWin; else delete globalThis.window;
    if (prevDoc !== undefined) globalThis.document = prevDoc; else delete globalThis.document;
  });

  const sibling = { inert: false, matches: () => true };
  const ball = { id: 'fx-floating-ball', classList: makeClassList(['fx-ball-hidden-companion']) };
  const backdrop = { id: 'fx-backdrop', classList: makeClassList(['fx-screen', 'fx-backdrop-suspended']), style: makeStyle() };
  const panel = {
    id: 'fx-main-panel', parentElement: backdrop,
    classList: makeClassList(['fx-desktop', 'fx-suspended']), dataset: { homeMode: 'ios', pcCompanion: 'right' },
    style: makeStyle('flex'), focused: false, focus() { this.focused = true; },
  };
  const rootEl = { classList: makeClassList(['fx-screen-open', COMPANION_DOCK_RIGHT_CLS]), style: makeStyle() };
  rootEl.style.setProperty(COMPANION_RESERVE_VAR, '406px');
  const doc = {
    documentElement: rootEl, body: { children: [sibling, backdrop] },
    getElementById: id => id === 'fx-main-panel' ? panel : id === 'fx-backdrop' ? backdrop : id === 'fx-floating-ball' ? ball : null,
  };
  const win = {
    ...makeEventHost(), document: doc,
    CustomEvent: class CustomEvent { constructor(type, init = {}) { this.type = type; this.detail = init.detail; } },
  };
  doc.defaultView = win; backdrop.ownerDocument = doc; panel.ownerDocument = doc;
  globalThis.window = win; globalThis.document = doc;

  let silentCloseCount = 0;
  bindTerminalReturnHandoff(store, panel, (detail) => {
    if (detail?.reason === 'navigate-statusbar') {
      silentCloseCount++;
      clearPcCompanionSheldDock(doc);
      releasePhoneScreen(panel);
      panel.style.display = 'none';
      panel.classList.remove('fx-suspended', 'fx-resuming');
    }
  });

  win.dispatchEvent(new win.CustomEvent('wuwa:terminal-return', { detail: { from: 'plot', returnTab: 'feixun', reason: 'navigate-statusbar' } }));
  assert.equal(silentCloseCount, 1);
  assert.equal(panel.focused, false, 'must not steal focus from Status Bar');
  assert.equal(panel.style.display, 'none');
  assert.equal(rootEl.classList.contains('fx-screen-open'), false);
  assert.equal(backdrop.classList.contains('fx-screen'), false);
  assert.equal(backdrop.classList.contains('fx-backdrop-suspended'), false);
  assert.equal(rootEl.classList.contains(COMPANION_DOCK_RIGHT_CLS), false);
  assert.equal(ball.classList.contains('fx-ball-hidden-companion'), false);
});

test('PC 经典三栏打开故事神鱼后按返回不会误落入移动端设置页 mobile:settings', t => {
  t.after(() => resetRouter());
  resetRouter();
  registerRoute('feixun:list', { kind: 'tab', rootTab: 'feixun', domId: 'fx-view-list', depth: 0 });
  registerRoute('discover:main', { kind: 'tab', rootTab: 'discover', domId: 'fx-view-discover', depth: 0 });
  registerRoute('mobile:settings', { kind: 'tab', rootTab: 'me', domId: 'fx-view-me', depth: 0 });
  registerRoute('discover:oracle', { kind: 'subview', rootTab: 'discover', domId: 'fx-view-oracle', depth: 1 });
  navigateTo('feixun:list');
  navigateTo('discover:oracle');
  assert.equal(getCurrentRoute()?.routeId, 'discover:oracle');
  goBack();
  assert.notEqual(getCurrentRoute()?.routeId, 'mobile:settings');
  assert.equal(getCurrentRoute()?.routeId, 'discover:main');
});

test('自由悬浮窗 float 跨视口保留偏好、面板可见时隐藏悬浮球不挤占 #sheld，挂起/关闭即恢复', (t) => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  let phone = false;
  const storage = new Map();
  const ball = { id: 'fx-floating-ball', classList: makeClassList() };
  const sheld = { id: 'sheld', getBoundingClientRect: () => ({ left: 320, right: 1120, width: 800, height: 900 }) };
  const panel = {
    id: 'fx-main-panel', nodeType: 1,
    dataset: { theme: 'dark', phoneHome: 'ios', desktopHome: 'ios', homeMode: 'ios' },
    classList: makeClassList(['fx-desktop']),
    style: makeStyle('flex', '9995'),
    querySelector: () => null, querySelectorAll: () => [],
  };
  const doc = {
    head: { appendChild: (el) => el }, body: {},
    documentElement: { classList: makeClassList(), style: makeStyle() },
    getElementById: (id) => (id === 'fx-main-panel' ? panel : id === 'sheld' ? sheld : id === 'fx-floating-ball' ? ball : null),
    createElement: () => ({ id: '', textContent: '', remove() {} }),
  };
  panel.ownerDocument = doc;
  const win = {
    innerWidth: 1440, innerHeight: 900, visualViewport: { width: 1440, height: 900 }, document: doc,
    matchMedia: () => ({ matches: phone }),
    localStorage: { getItem: (k) => storage.get(k) ?? null, setItem: (k, v) => storage.set(k, String(v)) },
  };
  globalThis.window = win;
  globalThis.document = doc;
  t.after(() => {
    clearPcCompanionSheldDock(doc);
    if (prevWin !== undefined) globalThis.window = prevWin; else delete globalThis.window;
    if (prevDoc !== undefined) globalThis.document = prevDoc; else delete globalThis.document;
  });

  setPcCompanionMode(panel, 'float', true);
  assert.equal(getPcCompanionMode(panel), 'float');
  assert.equal(isPcCompanionActive(panel, true), false);
  assert.equal(doc.documentElement.classList.contains(COMPANION_DOCK_RIGHT_CLS), false);
  assert.equal(ball.classList.contains('fx-ball-hidden-companion'), true);
  suspendTerminalPanel(panel);
  assert.equal(ball.classList.contains('fx-ball-hidden-companion'), false, 'suspending PC float must restore floating ball');
  restoreTerminalPanel(panel);
  assert.equal(ball.classList.contains('fx-ball-hidden-companion'), true, 'restoring PC float must re-hide floating ball');
  phone = true;
  syncPcCompanionUi(panel, false);
  applyPcCompanionSheldDock(panel);
  assert.equal(getPcCompanionMode(panel), 'float');
  assert.equal(ball.classList.contains('fx-ball-hidden-companion'), false);
  phone = false;
  syncPcCompanionUi(panel, true);
  applyPcCompanionSheldDock(panel);
  assert.equal(getPcCompanionMode(panel), 'float');
  assert.equal(ball.classList.contains('fx-ball-hidden-companion'), true);
  clearPcCompanionSheldDock(doc);
  assert.equal(ball.classList.contains('fx-ball-hidden-companion'), false);
});

test('packTerminalHtml 无损压缩核心 HTML 模板并可逐字符还原', () => {
  let saved = 0;
  for (const rel of ['packages/terminal/ui/templates/panel.html', 'packages/terminal/ui/templates/settings-views.html']) {
    const html = minifyHtmlAsset(fs.readFileSync(path.join(SRC_V2, rel), 'utf8'));
    const packed = packTerminalHtml(html);
    assert.ok(packed && packed.loader === 'js', `${rel} should be packed`);
    const unpacked = new Function(packed.contents.replace('export default ', 'return '))();
    assert.equal(unpacked, html, `${rel} must round-trip losslessly`);
    saved += JSON.stringify(html).length - packed.contents.length;
  }
  assert.ok(saved >= 4000, `expected >= 4000B saved on panel+settings templates, got ${saved}B`);
});
