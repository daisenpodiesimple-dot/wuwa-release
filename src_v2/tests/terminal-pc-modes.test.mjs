import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  PC_COMPANION_KEY,
  COMPANION_DOCK_LEFT_CLS,
  COMPANION_DOCK_RIGHT_CLS,
  COMPANION_RESERVE_VAR,
  COMPANION_SHELD_STYLE_ID,
  normalizeHomeMode,
  syncHomeModeDataset,
  normalizePcCompanionMode,
  getNextPcWindowMode,
  readPcCompanionMode,
  setPcCompanionMode,
  getPcCompanionMode,
  isPcCompanionActive,
  isPcFloatMode,
  isPcCompactMode,
  computeCompanionPanelWidth,
  computeCompanionCoordination,
  applyPcCompanionSheldDock,
  clearPcCompanionSheldDock,
  syncPcBackdropScrim,
  beginPcBackdropScrimExit,
  suspendTerminalPanel,
  restoreTerminalPanel,
  dispatchTerminalHandoff,
  bindTerminalReturnHandoff,
  bindPcCompanionControls,
  setPcModePopoverOpen,
} from '../packages/terminal/ui/shell/pc-companion.js';
import {
  resolveActiveRailKey,
  syncPcClassicRail,
  bindPcClassicRail,
} from '../packages/terminal/ui/shell/pc-classic-rail.js';
import {
  COL2_MIN_W,
  COL2_MAX_W,
  clampContactListWidth,
  bindContactDivider,
  expandSplitContactList,
  syncDesktopChat,
} from '../packages/terminal/ui/shell/desktop-chat.js';
import {
  computeFloatPanelSize,
  fxGetDefaultPanelPos,
  panelBounds,
  fxClampPanelPos,
} from '../packages/terminal/ui/shell/panel-geometry.js';
import {
  bindMorphGuard,
  cancelDeferredMorphRender,
  cancelPanelMorph,
  deferUntilMorphEnd,
  isPanelMorphing,
  isPanelShown,
  morphPanelGeometry,
  shouldMorphPanelRoute,
} from '../packages/terminal/ui/shell/pc-window-morph.js';
import { ensureTerminalRoutesRegistered } from '../packages/terminal/ui/kit/view-routes.js';
import { createRadioLibraryUI } from '../packages/terminal/ui/radio-library-ui.js';
import { resolveRouteTransitionAnim, shouldShowHeaderBack, onPcPanelClosed, syncPcShellState, syncPcWideIslandAnchor, syncPcUnifiedRightActions } from '../packages/terminal/ui/shell/pc-shell-wiring.js';
import { openPcSettingsCategory } from '../packages/terminal/ui/shell/pc-settings-split.js';
import { armAnimClassCleanup, stripStalePanelAnimations } from '../packages/terminal/ui/kit/anim-cleanup.js';
import { syncPanelHeaderHeight } from '../packages/terminal/ui/kit/media.js';
import { setDesktopHome } from '../packages/terminal/ui/shell/mobile-home.js';
import {
  registerRoute,
  resetRouter,
  navigateTo,
  reconcileUiState,
  goBack,
  getCurrentRoute,
  getNavStack,
  setRouteRenderer,
} from '../packages/terminal/ui/shell/shell-router.js';
import { handleTerminalEscape, handleHeaderBack } from '../packages/terminal/ui/shell-layout.js';
import { DisposableStore } from '../shared/utils/dom.js';
import { uiHooks, uiState } from '../packages/terminal/core/state.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => c && set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    contains: (c) => set.has(c),
    toggle: (c, force) => {
      if (force === undefined) {
        if (set.has(c)) { set.delete(c); return false; }
        set.add(c); return true;
      }
      if (force) set.add(c); else set.delete(c);
      return Boolean(force);
    },
    toArray: () => [...set],
  };
}

function makeStyle() {
  const props = new Map();
  return {
    display: 'flex',
    setProperty(k, v) { props.set(k, String(v)); this[k] = String(v); },
    getPropertyValue(k) { return props.get(k) || ''; },
    removeProperty(k) { props.delete(k); delete this[k]; },
  };
}

function makeEventTarget() {
  const map = new Map();
  return {
    addEventListener(type, fn) {
      if (!map.has(type)) map.set(type, new Set());
      map.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      map.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      let prevented = false;
      const wrapped = {
        ...ev,
        defaultPrevented: Boolean(ev.defaultPrevented),
        preventDefault() { prevented = true; this.defaultPrevented = true; },
      };
      for (const fn of [...(map.get(ev.type) || [])]) fn(wrapped);
      return !prevented && !wrapped.defaultPrevented;
    },
    listenerCount(type) { return map.get(type)?.size || 0; },
  };
}

function makeMockHost(t, { vpW = 1440, vpH = 900, phone = false, sheldRect = { left: 320, right: 1120, width: 800, height: 900 } } = {}) {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevCE = globalThis.CustomEvent;
  const storage = new Map();
  const stylesById = new Map();
  const backdrop = { id: 'fx-backdrop', classList: makeClassList(), ...makeEventTarget() };
  const panel = {
    id: 'fx-main-panel', nodeType: 1,
    dataset: { theme: 'dark', phoneHome: 'ios', desktopHome: 'ios', homeMode: 'ios' },
    classList: makeClassList(['fx-desktop']), style: makeStyle(), attrs: new Map(), focused: false, tabIndex: -1,
    setAttribute(k, v) { this.attrs.set(k, String(v)); }, getAttribute(k) { return this.attrs.get(k) ?? null; },
    hasAttribute(k) { return this.attrs.has(k); }, focus() { this.focused = true; },
    contains: () => true, appendChild: (c) => c, querySelector: () => null, querySelectorAll: () => [],
    ...makeEventTarget(),
  };
  const sheld = { id: 'sheld', getBoundingClientRect: () => ({ ...sheldRect }) };
  const head = {
    appendChild(el) { if (el?.id) stylesById.set(el.id, el); return el; },
  };
  const doc = {
    head,
    body: { appendChild: head.appendChild },
    documentElement: { classList: makeClassList(), style: makeStyle() },
    getElementById(id) {
      if (id === 'fx-main-panel') return panel;
      if (id === 'fx-backdrop') return backdrop;
      if (id === 'sheld') return sheld;
      return stylesById.get(id) || null;
    },
    createElement(tag) {
      const attrs = new Map();
      return {
        tagName: tag.toUpperCase(),
        id: '',
        className: '',
        textContent: '',
        classList: makeClassList(),
        style: makeStyle(),
        dataset: {},
        setAttribute(k, v) { attrs.set(k, String(v)); },
        getAttribute(k) { return attrs.get(k) ?? null; },
        appendChild(child) { return child; },
        remove() { if (this.id) stylesById.delete(this.id); },
      };
    },
  };
  panel.ownerDocument = doc;
  backdrop.ownerDocument = doc;
  const win = {
    innerWidth: vpW, innerHeight: vpH, visualViewport: { width: vpW, height: vpH }, document: doc,
    matchMedia: () => ({ matches: phone }),
    localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
    CustomEvent: class CustomEventMock {
      constructor(type, init = {}) {
        this.type = type; this.detail = init.detail; this.cancelable = Boolean(init.cancelable);
        this.bubbles = Boolean(init.bubbles); this.defaultPrevented = false;
      }
      preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
    },
    ...makeEventTarget(),
  };
  globalThis.window = win;
  globalThis.document = doc;
  globalThis.CustomEvent = win.CustomEvent;
  t.after(() => {
    clearPcCompanionSheldDock(doc);
    if (prevWin !== undefined) globalThis.window = prevWin; else delete globalThis.window;
    if (prevDoc !== undefined) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevCE !== undefined) globalThis.CustomEvent = prevCE; else delete globalThis.CustomEvent;
  });
  return { win, doc, panel, backdrop, sheld, storage, stylesById };
}

test('1. 双桌面模式归一化：仅保留 ios / classic，彻底移除风车/应用桌面与图标包设置项', () => {
  assert.equal(normalizeHomeMode('ios'), 'ios');
  assert.equal(normalizeHomeMode('classic'), 'classic');
  assert.equal(normalizeHomeMode('wind'), 'ios');
  assert.equal(normalizeHomeMode('apps'), 'ios');
  assert.equal(normalizeHomeMode(null), 'ios');
  assert.equal(normalizeHomeMode('invalid'), 'ios');

  const emptyPanel = { dataset: {} };
  assert.equal(syncHomeModeDataset(emptyPanel, true), 'classic');
  assert.equal(emptyPanel.dataset.desktopHome, 'classic');
  assert.equal(emptyPanel.dataset.phoneHome, 'ios');
  assert.equal(syncHomeModeDataset(emptyPanel, false), 'ios');

  const panel = { dataset: { phoneHome: 'apps', desktopHome: 'wind' } };
  assert.equal(syncHomeModeDataset(panel, true), 'ios');
  assert.equal(panel.dataset.phoneHome, 'ios');
  assert.equal(panel.dataset.desktopHome, 'ios');
  assert.equal(panel.dataset.homeMode, 'ios');

  panel.dataset.desktopHome = 'classic';
  assert.equal(syncHomeModeDataset(panel, true), 'classic');
  assert.equal(panel.dataset.homeMode, 'classic');
  assert.equal(syncHomeModeDataset(panel, false), 'ios');
  assert.equal(panel.dataset.homeMode, 'ios');

  const homeSettingsHtml = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/shell/home-settings.html'), 'utf8');
  assert.match(homeSettingsHtml, /手机桌面/);
  assert.doesNotMatch(homeSettingsHtml, /iOS 桌面/);
  assert.match(homeSettingsHtml, /经典布局/);
  assert.doesNotMatch(homeSettingsHtml, /经典桌面/);
  assert.doesNotMatch(homeSettingsHtml, /风车桌面|应用桌面|value="wind"|value="apps"|fx-app-icon-setting/);

  const settingsGeneralHtml = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/templates/settings-general.html'), 'utf8');
  assert.match(settingsGeneralHtml, /id="fx-pc-companion-seg"/);
  assert.match(settingsGeneralHtml, /data-action="pc-companion-mode" data-val="off"/);
  assert.match(settingsGeneralHtml, /data-action="pc-companion-mode" data-val="float"/);
  assert.match(settingsGeneralHtml, /data-action="pc-companion-mode" data-val="left"/);
  assert.match(settingsGeneralHtml, /data-action="pc-companion-mode" data-val="right"/);
});

test('2. 独立 30px PC 窗口顶栏、10 枚统一 1.75 描边左栏图标（Scheme P-A）、72×72 鸣潮声痕水印与折叠/抽屉展开', (t) => {
  const panelHtml = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/templates/panel.html'), 'utf8');
  assert.match(panelHtml, /id="fx-pc-rail"/);
  assert.doesNotMatch(panelHtml, /id="fx-rail-avatar"/);
  assert.match(panelHtml, /class="fx-pc-window-bar" id="fx-pc-titlebar"/);
  const titlebarMatch = panelHtml.match(/<div class="fx-pc-window-bar" id="fx-pc-titlebar"[\s\S]*?<\/div>\s*<div class="fx-header">/);
  assert.ok(titlebarMatch, '#fx-pc-titlebar must sit directly above .fx-header');
  assert.match(titlebarMatch[0], /id="fx-pc-companion-btn"/);
  assert.match(titlebarMatch[0], /id="fx-ios-home-close-btn"/);
  assert.match(titlebarMatch[0], /class="fx-pc-win-pill"/);
  const statusbarMatch = panelHtml.match(/<div class="fx-statusbar">([\s\S]*?)<\/div>\s*<div class="fx-header-main">/);
  assert.ok(statusbarMatch, '.fx-statusbar must exist');
  assert.doesNotMatch(statusbarMatch[1], /fx-pc-companion-btn|fx-ios-home-close-btn/, '.fx-statusbar must stay 100% pure with zero window controls');
  const railSlice = panelHtml.match(/<nav id="fx-pc-rail"[\s\S]*?<\/nav>/)?.[0] || '';
  for (const act of ['feixun', 'moments', 'forum', 'radio', 'cg', 'bounty', 'oracle', 'plot', 'worldbook']) {
    assert.match(railSlice, new RegExp(`data-rail-action="${act}"[^>]*><svg[^>]*stroke-width="1\\.75"`), `rail icon ${act} must use 1.75 stroke`);
  }
  assert.match(railSlice, /data-rail-action="rail-menu"[^>]*><svg[^>]*stroke-width="1\.75"/);
  assert.doesNotMatch(railSlice, /data-rail-action="theme"|data-rail-action="settings"/);
  const emptyMatch = panelHtml.match(/<div class="fx-thread-empty"[^>]*>([\s\S]*?)<\/div>/);
  assert.ok(emptyMatch, 'fx-thread-empty must exist');
  assert.match(emptyMatch[1], /<svg[^>]*width="72"[^>]*height="72"[^>]*viewBox="0 0 72 72"/);
  assert.equal(emptyMatch[1].replace(/<[^>]+>/g, '').trim(), '', 'empty pane must have zero verbose CTA text');
  assert.doesNotMatch(panelHtml, /选择左侧联系人开始聊天|选择一位联系人开始对话/);

  assert.equal(clampContactListWidth(120, 900), COL2_MIN_W);
  assert.equal(clampContactListWidth(500, 900), COL2_MAX_W);
  assert.equal(clampContactListWidth(256, 900), 256);
  assert.equal(clampContactListWidth(320, 700), 260, 'keeps >= 440px for Col 3');

  // Test divider collapse toggle & mid-width drawer toggle
  const store = new DisposableStore();
  t.after(() => store.dispose());
  const pagesClasses = makeClassList();
  const pagesStyle = makeStyle();
  const toggleBtn = {
    attrs: new Map(),
    setAttribute(k, v) { this.attrs.set(k, v); },
    closest(sel) { return sel === '[data-action="pc-list-toggle"]' ? this : null; },
  };
  const grip = {
    ...makeEventTarget(),
    attrs: new Map(),
    setAttribute(k, v) { this.attrs.set(k, v); },
    hasPointerCapture: () => false,
  };
  const listEl = { offsetWidth: 256 };
  const pages = {
    clientWidth: 900,
    classList: pagesClasses,
    style: pagesStyle,
    querySelector(sel) {
      if (sel === '.fx-divider') return grip;
      if (sel === '#fx-view-list') return listEl;
      return null;
    },
  };
  const mockPanel = {
    classList: makeClassList(['fx-desktop', 'fx-classic', 'fx-pc-classic', 'fx-split']),
    contains: () => true,
    querySelector: (sel) => (sel === '.fx-thread-pages' ? pages : null),
    querySelectorAll: (sel) => (sel === '[data-action="pc-list-toggle"]' ? [toggleBtn] : []),
    ...makeEventTarget(),
  };
  bindContactDivider(store, mockPanel);
  mockPanel.dispatchEvent({ type: 'click', target: toggleBtn, stopPropagation() {} });
  assert.equal(pagesClasses.contains('fx-list-collapsed'), true);
  assert.equal(toggleBtn.attrs.get('aria-expanded'), 'false');
  mockPanel.dispatchEvent({ type: 'click', target: toggleBtn, stopPropagation() {} });
  assert.equal(pagesClasses.contains('fx-list-collapsed'), false);

  // expandSplitContactList expands collapsed list or opens mid-width drawer cleanly
  pagesClasses.add('fx-list-collapsed');
  mockPanel.classList.remove('fx-pc-mid');
  assert.equal(expandSplitContactList(mockPanel), true);
  assert.equal(pagesClasses.contains('fx-list-collapsed'), false);
  assert.equal(expandSplitContactList(mockPanel), false);

  // Mid-width 768–899px drawer mode
  mockPanel.classList.add('fx-pc-mid');
  assert.equal(expandSplitContactList(mockPanel), true);
  assert.equal(pagesClasses.contains('fx-drawer-open'), true);
  mockPanel.dispatchEvent({ type: 'click', target: toggleBtn, stopPropagation() {} });
  assert.equal(pagesClasses.contains('fx-drawer-open'), false);

  // Rail active key resolution
  assert.equal(resolveActiveRailKey({ activeRootTab: 'feixun', activeOverlayView: null }), 'feixun');
  assert.equal(resolveActiveRailKey({ activeRootTab: 'discover', activeDiscoverSubView: 'forum', activeOverlayView: null }), 'forum');
  assert.equal(resolveActiveRailKey({ activeRootTab: 'discover', activeDiscoverSubView: 'oracle', activeOverlayView: null }), 'oracle');
  assert.equal(resolveActiveRailKey({ activeRootTab: 'cg', activeOverlayView: null }), 'cg');
  assert.equal(resolveActiveRailKey({ activeRootTab: 'feixun', activeOverlayView: 'set-general' }), 'settings');
});

test('3. PC 伴随模式：三档 #sheld 协调、防抖不震荡、几何锁定、无遮罩与同步清理', (t) => {
  // Pure 3-tier coordination tests
  assert.equal(computeCompanionPanelWidth(1440), 382);
  assert.equal(computeCompanionPanelWidth(1920), 400);
  assert.equal(computeCompanionPanelWidth(1024), 350);

  // Tier 1: Ample gutter (1920px, #sheld centered 800px -> 560px gutter >= 424px reserve)
  const t1 = computeCompanionCoordination({ vpW: 1920, sheldRect: { left: 560, right: 1360, width: 800 }, side: 'right' });
  assert.equal(t1.tier, 1);
  assert.equal(t1.dockClass, '');
  assert.equal(t1.reserve, 0);

  // Tier 2: 1440px, #sheld centered 800px -> 320px gutter < 406px reserve
  const t2 = computeCompanionCoordination({ vpW: 1440, sheldRect: { left: 320, right: 1120, width: 800 }, side: 'right' });
  assert.equal(t2.tier, 2);
  assert.equal(t2.dockClass, COMPANION_DOCK_RIGHT_CLS);
  assert.equal(t2.reserve, 382 + 24);

  // Tier 2 non-oscillation: once docked, #sheld.right becomes 1034 (free = 406), naturalGutter is still 320 -> stays Tier 2!
  const t2Stable = computeCompanionCoordination({
    vpW: 1440,
    sheldRect: { left: 234, right: 1034, width: 800 },
    side: 'right',
    currentlyDocked: true,
  });
  assert.equal(t2Stable.tier, 2);
  assert.equal(t2Stable.dockClass, COMPANION_DOCK_RIGHT_CLS);

  // Tier 2 Left dock
  const t2Left = computeCompanionCoordination({ vpW: 1440, sheldRect: { left: 320, right: 1120, width: 800 }, side: 'left' });
  assert.equal(t2Left.tier, 2);
  assert.equal(t2Left.dockClass, COMPANION_DOCK_LEFT_CLS);

  // Tier 3: Narrow desktop 900px (< 1024px) -> floating overlay, 0 #sheld mutation
  const t3 = computeCompanionCoordination({ vpW: 900, sheldRect: { left: 50, right: 850, width: 800 }, side: 'right' });
  assert.equal(t3.tier, 3);
  assert.equal(t3.dockClass, '');
  assert.equal(t3.reserve, 0);

  // Live DOM apply + synchronous cleanup + geometry + no backdrop scrim
  const { doc, panel, backdrop, storage, stylesById } = makeMockHost(t, { vpW: 1440, vpH: 900 });
  assert.equal(normalizePcCompanionMode('bad'), 'off');
  setPcCompanionMode(panel, 'right', true);
  assert.equal(storage.get(PC_COMPANION_KEY), 'right');
  assert.equal(readPcCompanionMode(), 'right');
  assert.equal(getPcCompanionMode(panel), 'right');
  assert.equal(isPcCompanionActive(panel, true), true);
  assert.equal(doc.documentElement.classList.contains(COMPANION_DOCK_RIGHT_CLS), true);
  assert.equal(doc.documentElement.style.getPropertyValue(COMPANION_RESERVE_VAR), '406px');
  assert.ok(stylesById.has(COMPANION_SHELD_STYLE_ID));

  // Companion mode NEVER shows blocking backdrop scrim
  syncPcBackdropScrim(panel, { desktop: true, home: true, visible: true });
  assert.equal(backdrop.classList.contains('fx-pc-ios-scrim'), false);

  // Companion panel geometry locks to right edge (1440 - 382 - 12 = 1046, top = 12)
  const jqMock = { 0: panel, is: () => true, outerWidth: () => 382, outerHeight: () => 876 };
  assert.deepEqual(fxGetDefaultPanelPos(jqMock), { left: 1046, top: 12 });
  assert.deepEqual(panelBounds(jqMock), { minLeft: 1046, maxLeft: 1046, minTop: 12, maxTop: 12 });
  assert.deepEqual(fxClampPanelPos(100, 200, jqMock), { left: 1046, top: 12 });

  // Switch to left companion
  setPcCompanionMode(panel, 'left', true);
  assert.equal(doc.documentElement.classList.contains(COMPANION_DOCK_LEFT_CLS), true);
  assert.equal(doc.documentElement.classList.contains(COMPANION_DOCK_RIGHT_CLS), false);
  assert.deepEqual(fxGetDefaultPanelPos(jqMock), { left: 12, top: 12 });

  // Free-floating window mode (float): compact size, zero backdrop scrim, zero #sheld dock, generous drag bounds
  assert.equal(getNextPcWindowMode('off'), 'float');
  assert.equal(getNextPcWindowMode('float'), 'left');
  assert.equal(getNextPcWindowMode('left'), 'right');
  assert.equal(getNextPcWindowMode('right'), 'off');
  setPcCompanionMode(panel, 'float', true);
  assert.equal(getPcCompanionMode(panel), 'float');
  assert.equal(isPcFloatMode(panel, true), true);
  assert.equal(isPcCompactMode(panel, true), true);
  assert.equal(isPcCompanionActive(panel, true), false, 'float must remain freely draggable without #sheld docking');
  assert.equal(doc.documentElement.classList.contains(COMPANION_DOCK_LEFT_CLS), false);
  assert.equal(doc.documentElement.classList.contains(COMPANION_DOCK_RIGHT_CLS), false);
  syncPcBackdropScrim(panel, { desktop: true, home: true, visible: true });
  assert.equal(backdrop.classList.contains('fx-pc-ios-scrim'), false, 'float must NOT show blocking backdrop scrim');
  assert.deepEqual(computeFloatPanelSize(1440, 900), { w: 389, h: 810 });
  assert.equal(computeFloatPanelSize(1440, 900, 55).h, 495);
  assert.equal(computeFloatPanelSize(1920, 1200, 90).h, 1080);
  assert.equal(computeFloatPanelSize(1440, 900, 100).h, 900);
  const floatBounds = panelBounds({ 0: panel, is: () => true, outerWidth: () => 389, outerHeight: () => 756 });
  assert.equal(floatBounds.minLeft, -(389 - 80));
  assert.equal(floatBounds.maxLeft, 1440 - 80);
  assert.equal(floatBounds.minTop, 0);
  assert.equal(floatBounds.maxTop, 900 - 48);

  // Turning off synchronously cleans #sheld dock classes & CSS var while keeping <style> persistently mounted across toggles
  setPcCompanionMode(panel, 'off', true);
  assert.equal(doc.documentElement.classList.contains(COMPANION_DOCK_LEFT_CLS), false);
  assert.equal(doc.documentElement.classList.contains(COMPANION_DOCK_RIGHT_CLS), false);
  assert.equal(doc.documentElement.style.getPropertyValue(COMPANION_RESERVE_VAR), '');
  assert.equal(stylesById.has(COMPANION_SHELD_STYLE_ID), true, 'sheld dock <style> must stay mounted across mode toggles');

  // Centered desktop shows unified scrim across ALL pages (iOS Home, iOS sub-app, Classic)
  panel.classList.add('fx-phone-home');
  syncPcBackdropScrim(panel, { desktop: true, home: true, visible: true });
  assert.equal(backdrop.classList.contains('fx-pc-scrim'), true);
  assert.equal(backdrop.classList.contains('fx-pc-ios-scrim'), true);
  panel.classList.remove('fx-phone-home');
  panel.dataset.homeMode = 'classic';
  syncPcBackdropScrim(panel, { desktop: true, home: false, visible: true });
  assert.equal(backdrop.classList.contains('fx-pc-scrim'), true);
  assert.equal(backdrop.classList.contains('fx-pc-ios-scrim'), true);
  panel.dataset.homeMode = 'ios';
  panel.classList.add('fx-phone-home');
  const centeredMock = { 0: panel, is: () => true, outerWidth: () => 620, outerHeight: () => 720 };
  assert.deepEqual(fxGetDefaultPanelPos(centeredMock), { left: 410, top: 90 });

  // Companion suppresses .fx-split
  const pages = {
    classList: makeClassList(),
    dataset: {},
    querySelector: (s) => (s === '#fx-view-list.active' ? {} : null),
  };
  panel.querySelector = (s) => (s === '.fx-thread-pages' ? pages : null);
  setPcCompanionMode(panel, 'right', false);
  syncDesktopChat(panel, true);
  assert.equal(panel.classList.contains('fx-split'), false);
});

test('4. 跨包挂起/返回生命周期与 ESC 守卫：世界书/行迹派发、挂起、ESC 透传、返回恢复与 teardown 清理', (t) => {
  const { win, doc, panel } = makeMockHost(t, { vpW: 1440, vpH: 900 });
  const store = new DisposableStore();
  let restoredCount = 0;
  bindTerminalReturnHandoff(store, panel, () => { restoredCount += 1; });
  assert.equal(win.listenerCount('wuwa:terminal-return'), 1);

  // Unhandled handoff does NOT suspend panel
  const fakeBtn = { getBoundingClientRect: () => ({ left: 10, top: 500, width: 42, height: 42 }), closest: () => panel };
  assert.equal(dispatchTerminalHandoff('worldbook', fakeBtn, { returnTab: 'feixun' }), false);
  assert.equal(panel.classList.contains('fx-suspended'), false);

  // Handled worldbook handoff -> suspends panel cleanly
  let receivedDetail = null;
  win.addEventListener('wuwa:worldbook-open', (ev) => {
    receivedDetail = ev.detail;
    ev.preventDefault();
  });
  assert.equal(dispatchTerminalHandoff('worldbook', fakeBtn, { returnTab: 'feixun' }), true);
  assert.equal(panel.classList.contains('fx-suspended'), true);
  assert.equal(receivedDetail.source, 'terminal');
  assert.equal(receivedDetail.returnToTerminal, true);
  assert.equal(receivedDetail.returnTab, 'feixun');
  assert.deepEqual(receivedDetail.anchorRect, { left: 10, top: 500, width: 42, height: 42 });

  // ESC while suspended MUST return false immediately without closing Terminal
  assert.equal(handleTerminalEscape(), false);
  assert.equal(panel.classList.contains('fx-suspended'), true);

  // Plot handoff event check
  let plotDetail = null;
  win.addEventListener('wuwa:plot-open', (ev) => {
    plotDetail = ev.detail;
    ev.preventDefault();
  });
  restoreTerminalPanel(panel);
  assert.equal(dispatchTerminalHandoff('plot', fakeBtn, { returnTab: 'feixun' }), true);
  assert.equal(plotDetail.source, 'terminal');
  assert.equal(plotDetail.returnToTerminal, true);
  assert.equal(panel.classList.contains('fx-suspended'), true);

  // wuwa:terminal-return removes .fx-suspended and restores keyboard focus
  panel.focused = false;
  win.dispatchEvent(new win.CustomEvent('wuwa:terminal-return', { detail: { from: 'plot', returnTab: 'feixun' } }));
  assert.equal(panel.classList.contains('fx-suspended'), false);
  assert.equal(panel.focused, true);
  assert.equal(restoredCount, 1);

  // navigate-statusbar short-circuits restoreTerminalPanel() (zero flash / zero focus steal) and invokes onRestore with reason
  panel.focused = false;
  panel.classList.remove('fx-resuming');
  let navReason = '';
  const navStore = new DisposableStore();
  bindTerminalReturnHandoff(navStore, panel, (detail) => { navReason = detail?.reason || ''; });
  panel.classList.add('fx-suspended');
  win.dispatchEvent(new win.CustomEvent('wuwa:terminal-return', { detail: { from: 'plot', returnTab: 'feixun', reason: 'navigate-statusbar' } }));
  assert.equal(navReason, 'navigate-statusbar');
  assert.equal(panel.focused, false, 'navigate-statusbar must not focus or flash Terminal visible');
  assert.equal(panel.classList.contains('fx-resuming'), false);
  panel.classList.remove('fx-suspended');
  navStore.dispose();

  // bindPcCompanionControls + bindPcClassicRail teardown cleans listeners & #sheld dock synchronously
  const ctrlStore = new DisposableStore();
  let modeChanges = 0;
  bindPcCompanionControls(ctrlStore, panel, { onModeChanged: () => { modeChanges += 1; } });
  setPcCompanionMode(panel, 'right', true);
  assert.equal(doc.documentElement.classList.contains(COMPANION_DOCK_RIGHT_CLS), true);

  const rail = { ...makeEventTarget(), contains: () => true };
  panel.querySelector = (s) => (s === '#fx-pc-rail' ? rail : null);
  let switchedTab = '';
  bindPcClassicRail(ctrlStore, panel, { switchRootTab: (tab) => { switchedTab = tab; } });
  const cgBtn = { getAttribute: () => 'cg', closest: () => null };
  cgBtn.closest = (sel) => (sel === '[data-rail-action]' ? cgBtn : null);
  rail.dispatchEvent({ type: 'click', target: cgBtn, stopPropagation() {} });
  assert.equal(switchedTab, 'cg');

  // Rail mid-width breakpoint check
  assert.equal(syncPcClassicRail(panel, { desktop: true, classic: true, companion: false, vpW: 840 }), true);
  assert.equal(panel.classList.contains('fx-pc-classic'), true);
  assert.equal(panel.classList.contains('fx-pc-mid'), true);
  assert.equal(syncPcClassicRail(panel, { desktop: true, classic: true, companion: false, vpW: 1440 }), true);
  assert.equal(panel.classList.contains('fx-pc-mid'), false);

  ctrlStore.dispose();
  store.dispose();
  assert.equal(win.listenerCount('wuwa:terminal-return'), 0);
  assert.equal(doc.documentElement.classList.contains(COMPANION_DOCK_RIGHT_CLS), false);
  assert.equal(doc.documentElement.style.getPropertyValue(COMPANION_RESERVE_VAR), '');
  assert.equal(doc.getElementById(COMPANION_SHELD_STYLE_ID), null, 'teardown must remove persistent sheld dock <style>');
  assert.equal(modeChanges, 0);
  void uiState;
});

test('5. 工程铁律审计：所有本任务编辑/新建文件 <= 400 行（shell-layout <= 390 行）且零内联事件', () => {
  const ownedFiles = [
    'packages/terminal/ui/kit/anim-cleanup.js',
    'packages/terminal/ui/shell-layout.js',
    'packages/terminal/ui/shell-drag-ball.js',
    'packages/terminal/ui/shell/pc-companion.js',
    'packages/terminal/ui/shell/pc-classic-rail.js',
    'packages/terminal/ui/shell/pc-shell-wiring.js',
    'packages/terminal/ui/shell/pc-window-morph.js',
    'packages/terminal/ui/shell/desktop-chat.js',
    'packages/terminal/ui/shell/panel-geometry.js',
    'packages/terminal/ui/shell/shell-router.js',
    'packages/terminal/ui/styles/desktop-chat.css',
    'packages/terminal/ui/styles/mobile-home.css',
    'packages/terminal/ui/styles/ios-home.css',
    'packages/terminal/ui/styles/shell-chat.css',
    'packages/terminal/ui/kit/overlay.js',
    'packages/terminal/ui/styles/motion.css',
    'packages/terminal/ui/templates/panel.html',
    'packages/terminal/ui/templates/settings-views.html',
  ];
  const inlineEventRe = /\son(?:click|change|input|keydown|keyup|mousedown|mouseup|mouseover|mouseout|focus|blur|submit|load|error)\s*=/i;
  for (const rel of ownedFiles) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const lines = content.split(/\r?\n/).length;
    assert.ok(lines <= 400, `${rel} exceeds 400 lines (${lines})`);
    if (rel === 'packages/terminal/ui/shell-layout.js') {
      assert.ok(lines <= 390, `shell-layout.js exceeds 390 lines (${lines})`);
    }
    assert.equal(inlineEventRe.test(content), false, `${rel} contains inline event handler`);
  }
  const css = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/desktop-chat.css'), 'utf8');
  assert.match(css, /\.fx-suspended/);
  assert.match(css, /\.fx-pc-window-bar/);
  assert.match(css, /\.fx-panel-morphing/);
  assert.match(css, /\[data-dragging="true"\]/);
  assert.match(css, /data-pc-companion="float"/);
  assert.match(css, /data-pc-companion="left"/);
  assert.match(css, /data-pc-companion="right"/);
  assert.match(css, /#fx-pc-rail/);
  assert.match(css, /\.fx-pc-classic:is\(\.fx-moments-immersive, \.fx-forum-immersive\) :is\(\.fx-header, #fx-global-status\) \{ left: 60px; \}/);
  assert.match(css, /fxPcWindowIn 260ms cubic-bezier\(0\.22, 1, 0\.36, 1\)/);
  assert.match(css, /fxPcWindowOut 240ms cubic-bezier\(0\.4, 0, 0\.2, 1\)/);
  assert.match(css, /fxScrimIn 240ms cubic-bezier\(0\.22, 1, 0\.36, 1\)/);
  assert.match(css, /fxScrimOut 240ms cubic-bezier\(0\.4, 0, 0\.2, 1\)/);
  assert.match(css, /@keyframes fxPcDockLeftIn[\s\S]*?@keyframes fxPcDockLeftOut[\s\S]*?@keyframes fxPcDockRightIn[\s\S]*?@keyframes fxPcDockRightOut/);
  const motionCss = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/motion.css'), 'utf8');
  assert.match(motionCss, /--fx-ease-spring:\s*cubic-bezier\(0\.22, 1, 0\.36, 1\)/);
  assert.match(motionCss, /--fx-ease-exit:\s*cubic-bezier\(0\.32, 0\.72, 0, 1\)/);
  assert.match(motionCss, /--fx-dur-morph:\s*320ms/);
  assert.match(motionCss, /--fx-dur-view:\s*240ms/);
  assert.match(motionCss, /--fx-dur-tab:\s*180ms/);
});

test('6. PC 窗口几何平滑变形（向右展开与收缩）与统一动效路由判定', (t) => {
  const { panel } = makeMockHost(t, { vpW: 1440, vpH: 900 });
  let rect = { left: 180, top: 80, width: 600, height: 740 };
  panel.getBoundingClientRect = () => ({ ...rect });
  Object.defineProperty(panel, 'offsetWidth', { get: () => rect.width });

  assert.equal(shouldMorphPanelRoute({ desktop: true, visible: true, prevHome: true, home: false }), true);
  assert.equal(shouldMorphPanelRoute({ desktop: true, visible: true, compactMode: true, prevHome: true, home: false }), false);

  // Custom-positioned PC iOS Home -> Feixun Split: anchors left edge (180) and unfolds rightward (600 -> 900)
  const expanded = morphPanelGeometry(panel, () => {
    rect = { left: 270, top: 60, width: 900, height: 780 };
  }, { anchorLeft: true, hasCustomPos: true, vp: { w: 1440, h: 900 } });
  assert.equal(expanded, true);
  assert.equal(panel.classList.contains('fx-panel-morphing'), true);
  assert.equal(panel.dataset.morphReturnLeft, '180');
  assert.equal(panel.style.left, '180px');
  assert.equal(panel.style.width, '900px');

  // Back to Home: contracts smoothly back to exact saved origin (180, 80)
  rect = { left: 180, top: 80, width: 900, height: 780 };
  const contracted = morphPanelGeometry(panel, () => {
    rect = { left: 420, top: 80, width: 600, height: 740 };
  }, { contracting: true, hasCustomPos: true, vp: { w: 1440, h: 900 } });
  assert.equal(contracted, true);
  assert.equal(panel.classList.contains('is-contracting'), true);
  assert.equal(panel.style.left, '180px');
  assert.equal(panel.style.width, '600px');
  assert.equal(panel.dataset.morphReturnLeft, undefined);
  cancelPanelMorph(panel);

  // Active pointer drag skips morph immediately (0ms tracking)
  panel.dataset.dragging = 'true';
  assert.equal(morphPanelGeometry(panel, () => { rect = { left: 300, top: 90, width: 800, height: 760 }; }), false);
  delete panel.dataset.dragging;

  // Unified motion resolver: PC peer switches -> fx-anim-peer-in; drill-down/back -> symmetric slide; morph/phone-home -> ''
  assert.equal(resolveRouteTransitionAnim({ desktop: true, prevRouteId: 'feixun:list', nextRouteId: 'discover:moments', prevDepth: 0, nextDepth: 1, viewChanged: true }), 'fx-anim-peer-in');
  assert.equal(resolveRouteTransitionAnim({ desktop: true, prevRouteId: 'mobile:settings', nextRouteId: 'overlay:set-general', prevDepth: 0, nextDepth: 2, viewChanged: true }), 'fx-anim-slide-in');
  assert.equal(resolveRouteTransitionAnim({ desktop: true, prevRouteId: 'overlay:set-general', nextRouteId: 'mobile:settings', prevDepth: 2, nextDepth: 0, viewChanged: true, isBack: true }), 'fx-anim-slide-back');
  assert.equal(resolveRouteTransitionAnim({ desktop: true, prevRouteId: 'mobile:home', nextRouteId: 'feixun:list', viewChanged: true, willMorph: true }), '');
  assert.equal(resolveRouteTransitionAnim({ desktop: false, prevRouteId: 'mobile:home', nextRouteId: 'feixun:list', prevHome: true, home: false, viewChanged: true }), '');
});

test('7. 全视图返回导航修复：设置→我保留栈、set-general 逐层返回、iOS 聊天回退至主屏不落入 discover:main', (t) => {
  const { panel } = makeMockHost(t, { vpW: 1440, vpH: 900 });
  panel.dataset.homeMode = 'ios';
  t.after(() => resetRouter());
  resetRouter();
  registerRoute('mobile:home', { kind: 'tab', rootTab: 'home', domId: 'fx-view-home', depth: 0 });
  registerRoute('mobile:settings', { kind: 'tab', rootTab: 'settings', domId: 'fx-view-me', depth: 0 });
  registerRoute('me:main', { kind: 'tab', rootTab: 'me', domId: 'fx-view-me', depth: 0 });
  registerRoute('feixun:list', { kind: 'tab', rootTab: 'feixun', subView: 'list', domId: 'fx-view-list', depth: 0 });
  registerRoute('feixun:chat', { kind: 'subview', rootTab: 'feixun', subView: 'chat', domId: 'fx-view-chat', depth: 1 });
  registerRoute('discover:main', { kind: 'tab', rootTab: 'discover', domId: 'fx-view-discover', depth: 0 });
  registerRoute('discover:moments', { kind: 'subview', rootTab: 'discover', discoverSubView: 'moments', domId: 'fx-view-moments', depth: 1 });
  registerRoute('overlay:set-general', { kind: 'overlay', overlayKey: 'set-general', domId: 'fx-view-set-general', depth: 2 });

  // Bug 5d & 5c: mobile:settings -> me:main -> overlay:set-general pops 1 level each time
  navigateTo('mobile:settings');
  uiState.activeRootTab = 'me';
  reconcileUiState();
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:settings', 'me:main']);
  uiState.activeOverlayView = 'set-general';
  reconcileUiState();
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:settings', 'me:main', 'overlay:set-general']);
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'me:main');
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'mobile:settings');

  // Bug 5e: openTerminalToChat in iOS mode goes chat -> list -> home (and moments -> home, never discover:main)
  uiState.activeOverlayView = null;
  uiState.chatReturnTarget = null;
  uiState.activeRootTab = 'feixun';
  uiState.activeSubView = 'chat';
  reconcileUiState();
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:home', 'feixun:list', 'feixun:chat']);
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'feixun:list');
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'mobile:home');

  uiState.chatReturnTarget = { type: 'moments', scrollTop: 120 };
  uiState.activeRootTab = 'feixun';
  uiState.activeSubView = 'chat';
  reconcileUiState();
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:home', 'discover:moments', 'feixun:chat']);
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'discover:moments');
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'mobile:home');

  // Verify set-general forced-jump hack & Classic root executeCloseTerminal fallback are gone from shell-layout.js
  const layoutSrc = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/shell-layout.js'), 'utf8');
  assert.doesNotMatch(layoutSrc, /prevRoute\?\.routeId === 'overlay:set-general' && cur\?\.routeId/);
  const backFnBody = layoutSrc.slice(layoutSrc.indexOf('export function handleHeaderBack()'), layoutSrc.indexOf('export function switchSubView'));
  assert.doesNotMatch(backFnBody, /executeCloseTerminal/, 'Classic root Back must never call executeCloseTerminal()');
});

test('8. 返回键真值表、Classic 根返回不关窗与遮罩同步淡出 (beginPcBackdropScrimExit / onPcPanelClosed)', (t) => {
  const { panel, backdrop } = makeMockHost(t, { vpW: 1440, vpH: 900 });
  assert.equal(shouldShowHeaderBack({ id: 'mobile:home' }, { desktop: true, classic: false }), false);
  // PC iOS Wide: 所有非主屏均显示返回键
  for (const id of ['feixun:list', 'feixun:chat', 'cg:main', 'discover:forum', 'radio:main', 'overlay:wallet']) {
    assert.equal(shouldShowHeaderBack({ id }, { desktop: true, classic: false, compact: false }), true, `iOS wide ${id}`);
  }
  // PC Classic Wide: 根导航隐藏，真实子层（电台专辑详情 / 添加角色 / 钱包 / chatReturnTarget）显示
  for (const def of [
    { id: 'feixun:list' }, { id: 'feixun:chat' }, { id: 'cg:main' }, { id: 'discover:moments' },
    { id: 'discover:forum' }, { id: 'discover:bounty' }, { id: 'discover:oracle' }, { id: 'me:main' },
    { id: 'overlay:set-general', overlayKey: 'set-general' }, { id: 'radio:main' },
  ]) {
    assert.equal(shouldShowHeaderBack(def, { desktop: true, classic: true, compact: false }), false, `classic root ${def.id}`);
  }
  assert.equal(shouldShowHeaderBack({ id: 'radio:main' }, { desktop: true, classic: true, radioInDetail: true }), true);
  assert.equal(shouldShowHeaderBack({ id: 'feixun:chat' }, { desktop: true, classic: true, hasChatReturn: true }), true);
  assert.equal(shouldShowHeaderBack({ id: 'feixun:add-char' }, { desktop: true, classic: true }), true);
  assert.equal(shouldShowHeaderBack({ id: 'overlay:wallet', overlayKey: 'wallet' }, { desktop: true, classic: true }), true);
  // Compact / Phone 保持既有 showTabs / hdrBtns 规则
  assert.equal(shouldShowHeaderBack({ id: 'feixun:list', showTabs: true }, { desktop: false, classic: true }), false);
  assert.equal(shouldShowHeaderBack({ id: 'feixun:list', showTabs: true }, { desktop: false, classic: false }), true);
  assert.equal(shouldShowHeaderBack({ id: 'feixun:chat', showTabs: false, hdrBtns: ['#fx-back-btn'] }, { desktop: true, classic: true, compact: true }), true);

  // Classic 根页面调用 handleHeaderBack 不会触发关窗
  t.after(() => resetRouter());
  resetRouter();
  panel.dataset.desktopHome = 'classic'; panel.dataset.homeMode = 'classic';
  registerRoute('feixun:list', { kind: 'tab', rootTab: 'feixun', subView: 'list', domId: 'fx-view-list', depth: 0 });
  navigateTo('feixun:list');
  handleHeaderBack();
  assert.equal(panel.classList.contains('fx-anim-down'), false);
  assert.equal(panel.style.display, 'flex');

  // beginPcBackdropScrimExit 仅在 .fx-pc-scrim 激活时加 .fx-pc-scrim-out，onPcPanelClosed 彻底清除
  assert.equal(beginPcBackdropScrimExit(panel), false);
  assert.equal(backdrop.classList.contains('fx-pc-scrim-out'), false);
  syncPcBackdropScrim(panel, { desktop: true, home: false, visible: true });
  assert.equal(backdrop.classList.contains('fx-pc-scrim'), true);
  assert.equal(beginPcBackdropScrimExit(panel), true);
  assert.equal(backdrop.classList.contains('fx-pc-scrim-out'), true);
  onPcPanelClosed(panel);
  assert.deepEqual(['fx-pc-scrim', 'fx-pc-ios-scrim', 'fx-pc-scrim-out'].map((c) => backdrop.classList.contains(c)), [false, false, false]);
});

test('9. R5 Issue 2：杜绝视图未切换时的残留淡入重播（morph 门控、自动回收、同目标无操作与全屏电台保持）', async (t) => {
  const desktopCss = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/desktop-chat.css'), 'utf8');
  assert.match(desktopCss, /#fx-main-panel\.fx-desktop\.fx-panel-morphing\.fx-morph-content-fade \.fx-view\.active\s*\{\s*animation:\s*fxMorphContentIn/);

  // 1. morphPanelGeometry(contentFade: false vs true) & stale animation stripping
  const { panel } = makeMockHost(t, { vpW: 1440, vpH: 900 });
  const fakeView = { classList: makeClassList(['fx-view', 'active', 'fx-anim-slide-in']) };
  const fakeTitle = { classList: makeClassList(['fx-title-swap']) };
  const fakeCgGrid = { classList: makeClassList(['cg-grid-anim']) };
  panel.classList.add('fx-anim-up');
  panel.querySelector = (sel) => (sel === '#fx-header-title' ? fakeTitle : sel === '#cg-grid' ? fakeCgGrid : null);
  panel.querySelectorAll = (sel) => (sel === '.fx-view' ? [fakeView] : []);
  let rect = { left: 180, top: 80, width: 600, height: 740 };
  panel.getBoundingClientRect = () => ({ ...rect });
  Object.defineProperty(panel, 'offsetWidth', { get: () => rect.width });

  const morphedNoFade = morphPanelGeometry(panel, () => {
    rect = { left: 12, top: 12, width: 382, height: 876 };
  }, { vp: { w: 1440, h: 900 }, contentFade: false });
  assert.equal(morphedNoFade, true);
  assert.equal(panel.classList.contains('fx-panel-morphing'), true);
  assert.equal(panel.classList.contains('fx-morph-content-fade'), false, 'same-view morph must NOT add fx-morph-content-fade');
  assert.equal(panel.classList.contains('fx-anim-up'), false, 'stale fx-anim-up must be stripped');
  assert.equal(fakeView.classList.contains('fx-anim-slide-in'), false, 'stale view anim must be stripped');
  assert.equal(fakeTitle.classList.contains('fx-title-swap'), false, 'stale fx-title-swap must be stripped');
  assert.equal(fakeCgGrid.classList.contains('cg-grid-anim'), false, 'stale cg-grid-anim must be stripped');
  cancelPanelMorph(panel);

  rect = { left: 180, top: 80, width: 600, height: 740 };
  const morphedWithFade = morphPanelGeometry(panel, () => {
    rect = { left: 270, top: 60, width: 900, height: 780 };
  }, { vp: { w: 1440, h: 900 }, contentFade: true });
  assert.equal(morphedWithFade, true);
  assert.equal(panel.classList.contains('fx-morph-content-fade'), true, 'route-change morph must add fx-morph-content-fade');
  cancelPanelMorph(panel);
  assert.equal(panel.classList.contains('fx-morph-content-fade'), false, 'cancelPanelMorph must remove fx-morph-content-fade');
  stripStalePanelAnimations(panel);

  // 2. armAnimClassCleanup: sync preserve + animationend remove + fallbackMs remove
  const animEl1 = { classList: makeClassList(['fx-anim-slide-in']), ...makeEventTarget() };
  armAnimClassCleanup(animEl1, 'fx-anim-slide-in', 80);
  assert.equal(animEl1.classList.contains('fx-anim-slide-in'), true, 'class must remain synchronously after arming');
  animEl1.dispatchEvent({ type: 'animationend', target: {} });
  assert.equal(animEl1.classList.contains('fx-anim-slide-in'), true, 'bubbled child animationend must be ignored');
  animEl1.dispatchEvent({ type: 'animationend', target: animEl1 });
  assert.equal(animEl1.classList.contains('fx-anim-slide-in'), false, 'own animationend must remove class immediately');

  const animEl2 = { classList: makeClassList(['fx-anim-peer-in']), ...makeEventTarget() };
  armAnimClassCleanup(animEl2, 'fx-anim-peer-in', 30);
  assert.equal(animEl2.classList.contains('fx-anim-peer-in'), true);
  await new Promise((r) => setTimeout(r, 55));
  assert.equal(animEl2.classList.contains('fx-anim-peer-in'), false, 'fallbackMs must clean class if animationend never fires');

  // 3. Same-mode click in pc-companion.js is a strict no-op
  const ctrlStore = new DisposableStore();
  t.after(() => ctrlStore.dispose());
  let modeChangeCalls = 0;
  bindPcCompanionControls(ctrlStore, panel, { onModeChanged: () => { modeChangeCalls += 1; } });
  setPcCompanionMode(panel, 'float', false);
  const sameBtn = { getAttribute: (k) => (k === 'data-val' ? 'float' : null), closest: (sel) => (sel === '[data-action="pc-companion-mode"]' ? sameBtn : null) };
  panel.dispatchEvent({ type: 'click', target: sameBtn, stopPropagation() {} });
  assert.equal(modeChangeCalls, 0, 'clicking already-active window mode must not invoke onModeChanged');

  // 4. Same-category click in pc-settings-split.js is a strict no-op
  const prevOv = uiState.activeOverlayView;
  t.after(() => { uiState.activeOverlayView = prevOv; });
  uiState.activeOverlayView = 'set-general';
  let ovOpened = 0;
  assert.equal(openPcSettingsCategory('set-general', panel, { openOverlayView: () => { ovOpened += 1; }, syncHeaderAndViews: () => { ovOpened += 1; } }), true);
  assert.equal(ovOpened, 0, 'clicking already-active settings category must be a no-op');

  // 5. Same-rail-target click in pc-classic-rail.js: root is no-op, dirty 2-frame discover:main stack self-heals (L1)
  t.after(() => resetRouter());
  resetRouter();
  panel.dataset.desktopHome = 'classic';
  panel.dataset.homeMode = 'classic';
  registerRoute('discover:main', { kind: 'tab', rootTab: 'discover', domId: 'fx-view-discover', depth: 0 });
  registerRoute('discover:forum', { kind: 'subview', rootTab: 'discover', discoverSubView: 'forum', domId: 'fx-view-forum', depth: 1 });
  registerRoute('radio:main', { kind: 'fullscreen', domId: 'fx-view-radio', depth: 2 });
  navigateTo('discover:forum', { root: true });
  uiState.activeOverlayView = null;
  uiState.pendingRailSwitch = false;
  const savedForumHook = uiHooks.openForumSubView;
  let forumOpenCalls = 0;
  uiHooks.openForumSubView = () => { forumOpenCalls += 1; };
  t.after(() => { uiHooks.openForumSubView = savedForumHook; });
  const rail = { ...makeEventTarget(), contains: () => true };
  panel.querySelector = (s) => (s === '#fx-pc-rail' ? rail : null);
  bindPcClassicRail(ctrlStore, panel, {});
  const forumBtn = { getAttribute: () => 'forum', closest: (sel) => (sel === '[data-rail-action]' ? forumBtn : null) };
  rail.dispatchEvent({ type: 'click', target: forumBtn, stopPropagation() {} });
  assert.equal(forumOpenCalls, 0, 'clicking already-active root forum rail icon must not call openForumSubView');
  assert.equal(uiState.pendingRailSwitch, false, 'clicking already-active rail icon must not leak pendingRailSwitch');
  // Dirty 2-frame stack ['discover:main', 'discover:forum'] must self-heal via openForumSubView({ root: true })
  navigateTo('discover:main', { root: true });
  navigateTo('discover:forum', { push: true });
  rail.dispatchEvent({ type: 'click', target: forumBtn, stopPropagation() {} });
  assert.equal(forumOpenCalls, 1, 'dirty 2-frame discover:main stack must self-heal on rail click');
  uiState.pendingRailSwitch = false;

  // 6. reconcileUiState({ preserveFullscreen: true }) keeps radio:main active with viewChanged === false
  let lastRenderPayload = null;
  setRouteRenderer((payload) => { lastRenderPayload = payload; });
  t.after(() => setRouteRenderer(null));
  navigateTo('radio:main');
  assert.equal(getCurrentRoute()?.routeId, 'radio:main');
  reconcileUiState({ skipEnterAnim: true, preserveFullscreen: true });
  assert.equal(getCurrentRoute()?.routeId, 'radio:main', 'preserveFullscreen must keep radio:main active');
  assert.equal(lastRenderPayload?.viewChanged, false, 'preserveFullscreen must not mark viewChanged');
});

test('10. R5 Issue 5：PC 居中手机桌面单行 40px 融合顶栏、宽屏还原、弹层左对齐与断点切换', (t) => {
  const { doc, panel } = makeMockHost(t, { vpW: 1440, vpH: 900 });
  const makeNode = (id, classes = []) => {
    const node = {
      id, parentNode: null, children: [], classList: makeClassList(classes), style: makeStyle(), dataset: {},
      attrs: new Map(),
      setAttribute(k, v) { this.attrs.set(k, String(v)); }, getAttribute(k) { return this.attrs.get(k) ?? null; },
      hasAttribute(k) { return this.attrs.has(k); },
      appendChild(ch) {
        if (ch.parentNode) { const i = ch.parentNode.children.indexOf(ch); if (i >= 0) ch.parentNode.children.splice(i, 1); }
        ch.parentNode = this; this.children.push(ch); return ch;
      },
      after(ch) {
        if (!this.parentNode) return;
        if (ch.parentNode) { const i = ch.parentNode.children.indexOf(ch); if (i >= 0) ch.parentNode.children.splice(i, 1); }
        ch.parentNode = this.parentNode;
        const idx = this.parentNode.children.indexOf(this);
        this.parentNode.children.splice(idx + 1, 0, ch);
      },
      before(ch) {
        if (!this.parentNode) return;
        if (ch.parentNode) { const i = ch.parentNode.children.indexOf(ch); if (i >= 0) ch.parentNode.children.splice(i, 1); }
        ch.parentNode = this.parentNode;
        const idx = this.parentNode.children.indexOf(this);
        this.parentNode.children.splice(Math.max(0, idx), 0, ch);
      },
      get nextSibling() { if (!this.parentNode) return null; const i = this.parentNode.children.indexOf(this); return this.parentNode.children[i + 1] || null; },
      get previousSibling() { if (!this.parentNode) return null; const i = this.parentNode.children.indexOf(this); return i > 0 ? this.parentNode.children[i - 1] : null; },
      querySelector(sel) {
        for (const ch of this.children) {
          if ((sel.startsWith('#') && ch.id === sel.slice(1)) || (sel.startsWith('.') && ch.classList.contains(sel.slice(1)))) return ch;
          const hit = ch.querySelector?.(sel);
          if (hit) return hit;
        }
        return null;
      },
      querySelectorAll: () => [],
    };
    return node;
  };

  const titlebar = makeNode('fx-pc-titlebar', ['fx-pc-window-bar']);
  const winRight = makeNode('fx-pc-win-right', ['fx-pc-win-right']);
  const weather = makeNode('fx-pc-win-weather');
  const compBtn = makeNode('fx-pc-companion-btn', ['fx-pc-win-btn']);
  const closeBtn = makeNode('fx-ios-home-close-btn', ['fx-pc-win-btn']);
  winRight.appendChild(weather); winRight.appendChild(compBtn); winRight.appendChild(closeBtn);
  titlebar.appendChild(winRight);

  const statusbar = makeNode('', ['fx-statusbar']);
  const timeEl = makeNode('fx-header-time');
  const iconsEl = makeNode('', ['fx-status-icons']);
  statusbar.appendChild(timeEl); statusbar.appendChild(iconsEl);

  const popNode = makeNode('fx-pc-mode-popover', ['fx-hdr-popover', 'fx-pc-mode-popover']);
  panel.children = [titlebar, statusbar, popNode];
  panel.querySelector = (sel) => {
    const map = {
      '#fx-pc-titlebar': titlebar, '#fx-pc-win-right': winRight, '#fx-pc-win-weather': weather,
      '#fx-pc-companion-btn': compBtn, '#fx-ios-home-close-btn': closeBtn,
      '.fx-statusbar': statusbar, '#fx-header-time': timeEl, '.fx-status-icons': iconsEl,
      '#fx-pc-mode-popover': popNode,
    };
    return map[sel] || null;
  };
  panel.getBoundingClientRect = () => ({ left: 400, top: 70, right: 1020, bottom: 830, width: 620, height: 760 });
  compBtn.getBoundingClientRect = () => ({ left: 462, top: 79, right: 516, bottom: 101, width: 54, height: 22 });

  // 1. PC Centered Home enables .fx-pc-compact-bar and moves controls into .fx-statusbar
  panel.dataset.desktopHome = 'ios'; panel.dataset.homeMode = 'ios';
  delete panel.dataset.pcCompanion;
  syncPcShellState(panel, { desktop: true, home: true, visible: true });
  assert.equal(panel.classList.contains('fx-pc-compact-bar'), true, 'PC Centered Home must enable fx-pc-compact-bar');
  assert.equal(compBtn.parentNode, statusbar);
  assert.equal(timeEl.nextSibling, compBtn, '#fx-pc-companion-btn must sit immediately after #fx-header-time');
  assert.equal(closeBtn.parentNode, statusbar);
  assert.equal(iconsEl.nextSibling, closeBtn, '#fx-ios-home-close-btn must sit immediately after .fx-status-icons');

  // 2. Popover aligns left underneath [⊞ 居中] on PC Centered Home
  setPcModePopoverOpen(panel, true, compBtn);
  assert.equal(popNode.classList.contains('is-align-left'), true, 'popover must set is-align-left on PC Centered Home');
  assert.equal(popNode.style.getPropertyValue('--pop-left'), '12px');
  assert.equal(popNode.style.getPropertyValue('--arrow-left'), '72px');
  setPcModePopoverOpen(panel, false, compBtn, { immediate: true });

  // 3. Transitioning Home -> Wide App removes .fx-pc-compact-bar and restores buttons into #fx-pc-win-right
  syncPcShellState(panel, { desktop: true, home: false, visible: true });
  assert.equal(panel.classList.contains('fx-pc-compact-bar'), false);
  assert.equal(compBtn.parentNode, winRight);
  assert.equal(closeBtn.parentNode, winRight);

  // 4. Switching to mobile removes .fx-pc-compact-bar while keeping mode switcher & close inline in .fx-statusbar; PC classic restores to winRight
  syncPcShellState(panel, { desktop: true, home: true, visible: true });
  assert.equal(panel.classList.contains('fx-pc-compact-bar'), true);
  syncPcShellState(panel, { desktop: false, home: true, visible: true });
  assert.equal(panel.classList.contains('fx-pc-compact-bar'), false);
  assert.equal(compBtn.parentNode, statusbar);
  assert.equal(closeBtn.parentNode, statusbar);

  syncPcShellState(panel, { desktop: true, home: true, visible: true });
  panel.dataset.desktopHome = 'classic'; panel.dataset.homeMode = 'classic';
  syncPcShellState(panel, { desktop: true, home: true, visible: true });
  assert.equal(panel.classList.contains('fx-pc-compact-bar'), false);
  assert.equal(compBtn.parentNode, winRight);
  void doc;

  // 5. CSS specificity & Dynamic Island centering contracts
  const iosHomeCss = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/ios-home.css'), 'utf8');
  assert.match(iosHomeCss, /#fx-main-panel\.fx-desktop\.fx-phone-home:not\(\.fx-classic\)\[data-home-mode="ios"\] \.fx-statusbar \{ padding: 0 18px; gap: 0; \}/);
  assert.match(iosHomeCss, /#fx-main-panel\.fx-desktop\.fx-phone-home:not\(\.fx-classic\):not\(\[data-pc-companion\]\)\[data-home-mode="ios"\] \.fx-ios-control \{ right: 46px; width: 70px; \}/);
  assert.match(iosHomeCss, /#fx-main-panel\.fx-desktop\.fx-phone-home:not\(\.fx-classic\)\[data-home-mode="ios"\] #fx-img-progress \{ top: 44px; \}/);
  const islandCss = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/radio-island.css'), 'utf8');
  assert.match(islandCss, /#fx-main-panel\.fx-desktop:not\(\.fx-pc-wide\):not\(\[data-pc-companion\]\) \.dynamic-island \{ top: 7px; \}/);
});

test('11. R5 回归：桌面样式 radio 切换（mobile-home 先写 dataset 后仍触发）、伴随退居中几何居中不读 382px 与 --fx-hdr-h 重同步', (t) => {
  const { win, panel } = makeMockHost(t, { vpW: 1440, vpH: 900 });

  // 1. P0 Regression: mobile-home.js updates panel.dataset.desktopHome BEFORE pc-companion.js change listener runs
  const store = new DisposableStore();
  t.after(() => store.dispose());
  const homeCalls = [];
  store.listen(panel, 'change', ({ target }) => {
    if (target?.checked && target.name === 'fx-desktop-home') setDesktopHome(panel, target.value, false);
  });
  bindPcCompanionControls(store, panel, {
    onHomeModeChanged: (mode) => {
      homeCalls.push(mode);
      syncPcClassicRail(panel, { desktop: true, classic: mode === 'classic', companion: false, vpW: 1440 });
    },
  });
  panel.dispatchEvent({ type: 'change', target: { checked: true, name: 'fx-desktop-home', value: 'classic' } });
  assert.deepEqual(homeCalls, ['classic'], 'switching ios -> classic must invoke onHomeModeChanged even after setDesktopHome mutated dataset');
  assert.equal(panel.classList.contains('fx-pc-classic'), true, '.fx-pc-classic must toggle ON');

  panel.dispatchEvent({ type: 'change', target: { checked: true, name: 'fx-desktop-home', value: 'ios' } });
  assert.deepEqual(homeCalls, ['classic', 'ios'], 'switching classic -> ios must invoke onHomeModeChanged cleanly');
  assert.equal(panel.classList.contains('fx-pc-classic'), false, '.fx-pc-classic must toggle OFF');

  // 2. P1 Regression: exiting left/right companion -> off clears stale inline companion geometry & never centers with stale 382px
  setPcCompanionMode(panel, 'right', false);
  panel.style.setProperty('--fx-companion-width', '382px');
  panel.style.width = '382px';
  panel.style.height = '876px';
  panel.style.bottom = '12px';
  setPcCompanionMode(panel, 'off', false);
  assert.equal(panel.dataset.pcCompanion, undefined);
  assert.equal(panel.style.getPropertyValue('--fx-companion-width'), '', '--fx-companion-width must be removed on exit');
  assert.equal(panel.style.width, '', 'inline width must be cleared on exit');
  assert.equal(panel.style.height, '', 'inline height must be cleared on exit');
  assert.equal(panel.style.bottom, '', 'inline bottom must be cleared on exit');

  // Even while .fx-panel-morphing is active and outerWidth() still reports mid-transition 382px, fxGetDefaultPanelPos uses true target centered width
  panel.classList.add('fx-panel-morphing');
  const staleMorphJq = { 0: panel, is: () => true, outerWidth: () => 382, outerHeight: () => 876 };

  // Radio / Forum (.fx-pc-wide): 1440 * 0.66 = 950 -> left = (1440 - 950) / 2 = 245 (NEVER 529)
  panel.classList.add('fx-pc-wide');
  panel.classList.remove('fx-split', 'fx-phone-home', 'fx-pc-classic');
  assert.equal(fxGetDefaultPanelPos(staleMorphJq).left, 245);

  // Chat (.fx-pc-wide.fx-split): 1440 * 0.64 = 922 -> left = (1440 - 922) / 2 = 259 (NEVER 529)
  panel.classList.add('fx-split');
  assert.equal(fxGetDefaultPanelPos(staleMorphJq).left, 259);

  // Home (.fx-phone-home): min(680, 1440 * 0.48) = 680 -> left = (1440 - 680) / 2 = 380 (NEVER 529)
  panel.classList.remove('fx-pc-wide', 'fx-split');
  panel.classList.add('fx-phone-home');
  panel.dataset.homeMode = 'ios';
  assert.equal(fxGetDefaultPanelPos(staleMorphJq).left, 380);
  panel.classList.remove('fx-panel-morphing', 'fx-phone-home');

  // 3. morphPanelGeometry invokes onFinish on natural transitionend, NOT on cancelPanelMorph
  let rect = { left: 1046, top: 12, width: 382, height: 876 };
  panel.getBoundingClientRect = () => ({ ...rect });
  Object.defineProperty(panel, 'offsetWidth', { configurable: true, get: () => rect.width });
  let finished = 0;
  morphPanelGeometry(panel, () => { rect = { left: 259, top: 63, width: 922, height: 774 }; }, {
    vp: { w: 1440, h: 900 }, contentFade: false, onFinish: () => { finished += 1; },
  });
  panel.dispatchEvent({ type: 'transitionend', target: panel, propertyName: 'left' });
  assert.equal(finished, 1, 'onFinish must run on natural morph completion');

  rect = { left: 1046, top: 12, width: 382, height: 876 };
  morphPanelGeometry(panel, () => { rect = { left: 259, top: 63, width: 922, height: 774 }; }, {
    vp: { w: 1440, h: 900 }, contentFade: false, onFinish: () => { finished += 1; },
  });
  cancelPanelMorph(panel);
  assert.equal(finished, 1, 'cancelPanelMorph must NOT invoke onFinish');

  // 4. syncPanelHeaderHeight updates --fx-hdr-h cleanly across companion (83px) -> Chat .fx-split (92px) -> unified bar (44px)
  const hdrEl = { offsetHeight: 83, isConnected: true, getBoundingClientRect: () => ({ height: 83 }) };
  const titlebarEl = { offsetHeight: 36, getBoundingClientRect: () => ({ height: 36 }) };
  const hdrMainEl = { offsetHeight: 56, getBoundingClientRect: () => ({ height: 56 }) };
  panel.isConnected = true;
  panel.querySelector = (sel) => (sel === '#fx-pc-titlebar' ? titlebarEl : sel === '.fx-header-main' ? hdrMainEl : null);
  const prevJQ = win.$;
  win.$ = (sel) => (sel === '#fx-main-panel' ? { 0: panel, find: (s) => (s === '.fx-header' ? { 0: hdrEl } : {}) } : {});
  win.ResizeObserver = class MockRO { observe() {} disconnect() {} };
  t.after(() => { if (prevJQ !== undefined) win.$ = prevJQ; else delete win.$; delete win.ResizeObserver; });

  panel.classList.remove('fx-split', 'fx-pc-unified-bar');
  syncPanelHeaderHeight();
  assert.equal(panel.style.getPropertyValue('--fx-hdr-h'), '83px');

  // Exit right companion -> Chat centered (.fx-split has display: contents so .fx-header offsetHeight = 0)
  hdrEl.offsetHeight = 0;
  hdrEl.getBoundingClientRect = () => ({ height: 0 });
  panel.classList.add('fx-split');
  syncPanelHeaderHeight();
  assert.equal(panel.style.getPropertyValue('--fx-hdr-h'), '92px', 'Chat .fx-split must recompute --fx-hdr-h (36 + 56 = 92px), never stay stale at 83px');

  // Switch to unified bar (Radio/Forum, titlebar 44px)
  titlebarEl.offsetHeight = 44;
  titlebarEl.getBoundingClientRect = () => ({ height: 44 });
  panel.classList.remove('fx-split');
  panel.classList.add('fx-pc-unified-bar');
  syncPanelHeaderHeight();
  assert.equal(panel.style.getPropertyValue('--fx-hdr-h'), '44px');
});

test('PC 悬浮窗高度随占比变化，条件设置按窗口模式收放', () => {
  const desktopCss = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/desktop-chat.css'), 'utf8');
  const companionJs = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/shell/pc-companion.js'), 'utf8');
  const winPosVisJs = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/shell/window-pos-visibility.js'), 'utf8');
  assert.match(desktopCss, /\[data-pc-companion="float"\]\s*\{[\s\S]*?height:\s*var\(--fx-panel-vh, 90vh\)/);
  assert.match(companionJs, /syncWindowSettingsVisibility\(panel,\s*\{\s*desktop:\s*true\s*\}\)/);
  assert.match(winPosVisJs, /getPcCompanionMode\(panelEl\)\s*===\s*'float'/);
  assert.match(winPosVisJs, /isPanelPositionDisplaced\(panelEl,\s*2,\s*isDesktop\)/);
  assert.match(desktopCss, /\.fx-rail-btn::before\s*\{[^}]*left:\s*calc\(50% - 29\.5px\)/);
  assert.match(desktopCss, /\.fx-rail-btn::before\s*\{[^}]*transition:\s*transform\s+180ms/);
  const morphBlock = desktopCss.match(/#fx-main-panel\.fx-desktop\.fx-panel-morphing:not\(\.fx-panel-dragging\)[^{]*\{([^}]*)\}/)?.[1] || '';
  assert.ok(morphBlock.length > 0, 'morph transition rule must exist');
  assert.doesNotMatch(morphBlock, /will-change\s*:/, 'morph rule must not set will-change: left, top, width, height');
  assert.doesNotMatch(morphBlock, /box-shadow/, 'morph rule must not transition box-shadow');
});

test('12. R18 窗口变形契约：重入守卫、fx:panel-morph-end 派发、持久 sheld 样式与顶栏 RO 节流', (t) => {
  const { win, doc, panel, stylesById } = makeMockHost(t, { vpW: 1440, vpH: 900 });
  let rect = { left: 180, top: 80, width: 600, height: 740 };
  panel.getBoundingClientRect = () => ({ ...rect });
  Object.defineProperty(panel, 'offsetWidth', { configurable: true, get: () => rect.width });

  const morphEnds = [];
  panel.addEventListener('fx:panel-morph-end', () => {
    morphEnds.push({ morphingCls: panel.classList.contains('fx-panel-morphing'), dataMorph: panel.dataset.fxMorphing });
  });

  // 1. Nested morphPanelGeometry re-entrancy guard: inner call mutates & returns false without breaking outer morph
  let innerRan = false;
  let innerResult = null;
  let seenDatasetDuringOuter = null;
  const outerResult = morphPanelGeometry(panel, () => {
    seenDatasetDuringOuter = panel.dataset.fxMorphing;
    innerResult = morphPanelGeometry(panel, () => {
      innerRan = true;
      rect = { left: 260, top: 60, width: 900, height: 780 };
    }, { vp: { w: 1440, h: 900 } });
  }, { vp: { w: 1440, h: 900 } });
  assert.equal(seenDatasetDuringOuter, '1');
  assert.equal(innerRan, true);
  assert.equal(innerResult, false, 'nested morphPanelGeometry must bail out and return false');
  assert.equal(outerResult, true, 'outer morphPanelGeometry must still run normally');
  assert.equal(panel.dataset.fxMorphing, '1');
  assert.equal(morphEnds.length, 0);

  // Normal finish accepts height / top as well as width / left and clears dataset before dispatching fx:panel-morph-end
  panel.dispatchEvent({ type: 'transitionend', target: panel, propertyName: 'height' });
  assert.equal(morphEnds.length, 1);
  assert.deepEqual(morphEnds[0], { morphingCls: false, dataMorph: undefined });

  // 2. delta < 4 fast-exit clears dataset.fxMorphing and dispatches fx:panel-morph-end
  rect = { left: 260, top: 60, width: 900, height: 780 };
  const fastExit = morphPanelGeometry(panel, () => {
    rect = { left: 261, top: 60, width: 900, height: 780 };
  }, { vp: { w: 1440, h: 900 } });
  assert.equal(fastExit, false);
  assert.equal(panel.dataset.fxMorphing, undefined);
  assert.equal(morphEnds.length, 2);

  // 3. Reduced-motion fast-exit clears dataset.fxMorphing and dispatches fx:panel-morph-end
  const origMM = win.matchMedia;
  win.matchMedia = (q) => ({ matches: q === '(prefers-reduced-motion: reduce)' });
  const rmResult = morphPanelGeometry(panel, () => {
    rect = { left: 100, top: 40, width: 500, height: 700 };
  }, { vp: { w: 1440, h: 900 } });
  win.matchMedia = origMM;
  assert.equal(rmResult, false);
  assert.equal(panel.dataset.fxMorphing, undefined);
  assert.equal(morphEnds.length, 3);

  // 4. cancelPanelMorph({ settle: false }) clears dataset without dispatching; default settle: true dispatches fx:panel-morph-end (still skips onFinish)
  rect = { left: 180, top: 80, width: 600, height: 740 };
  let cancelFinishCalls = 0;
  assert.equal(morphPanelGeometry(panel, () => {
    rect = { left: 260, top: 60, width: 900, height: 780 };
  }, { vp: { w: 1440, h: 900 }, onFinish: () => { cancelFinishCalls += 1; } }), true);
  cancelPanelMorph(panel, { settle: false });
  assert.equal(panel.dataset.fxMorphing, undefined);
  assert.equal(morphEnds.length, 3, 'cancelPanelMorph({ settle: false }) must NOT dispatch fx:panel-morph-end');

  rect = { left: 180, top: 80, width: 600, height: 740 };
  assert.equal(morphPanelGeometry(panel, () => {
    rect = { left: 260, top: 60, width: 900, height: 780 };
  }, { vp: { w: 1440, h: 900 }, onFinish: () => { cancelFinishCalls += 1; } }), true);
  cancelPanelMorph(panel);
  assert.equal(panel.dataset.fxMorphing, undefined);
  assert.equal(panel.classList.contains('fx-panel-morphing'), false);
  assert.equal(morphEnds.length, 4, 'external cancelPanelMorph (default settle: true) must dispatch fx:panel-morph-end');
  assert.deepEqual(morphEnds[3], { morphingCls: false, dataMorph: undefined });
  assert.equal(cancelFinishCalls, 0, 'cancelPanelMorph must never invoke onFinish');

  // 4b. runMutate throw cleans dataset.fxMorphing and dispatches fx:panel-morph-end before rethrowing
  assert.throws(() => morphPanelGeometry(panel, () => { throw new Error('boom'); }, { vp: { w: 1440, h: 900 } }), /boom/);
  assert.equal(panel.dataset.fxMorphing, undefined);
  assert.equal(morphEnds.length, 5, 'runMutate throw must settle observers via fx:panel-morph-end');

  // 4c. isPanelMorphing & bindMorphGuard (eager + lazy getter + dispose cleanup)
  assert.equal(isPanelMorphing(panel), false);
  panel.dataset.fxMorphing = '1';
  assert.equal(isPanelMorphing(panel), true);
  // panel-geometry.js uses pure math during dataset.fxMorphing === '1' (no outerWidth read)
  panel.classList.add('fx-pc-wide');
  panel.classList.remove('fx-split', 'fx-phone-home', 'fx-pc-classic');
  assert.equal(fxGetDefaultPanelPos({ 0: panel, is: () => true, outerWidth: () => 382, outerHeight: () => 876 }).left, 245);
  // syncPcWideIslandAnchor & syncPcUnifiedRightActions skip while morphing
  assert.equal(syncPcWideIslandAnchor(panel), 0);
  assert.equal(syncPcUnifiedRightActions(panel), false);
  delete panel.dataset.fxMorphing;
  panel.classList.add('fx-panel-morphing');
  assert.equal(isPanelMorphing(panel), true);
  const gStore = new DisposableStore();
  let settled = 0;
  let lazyPanel = null;
  const guard = bindMorphGuard(gStore, () => lazyPanel, () => { settled += 1; });
  assert.equal(guard.isMorphing(), false);
  lazyPanel = panel;
  assert.equal(guard.isMorphing(), true);
  guard.defer();
  guard.defer();
  panel.classList.remove('fx-panel-morphing');
  panel.dispatchEvent(new win.CustomEvent('fx:panel-morph-end'));
  assert.equal(settled, 1, 'bindMorphGuard must flush once on fx:panel-morph-end');
  panel.dispatchEvent(new win.CustomEvent('fx:panel-morph-end'));
  assert.equal(settled, 1, 'bindMorphGuard must not double-flush when idle');
  guard.defer();
  gStore.dispose();
  panel.dispatchEvent(new win.CustomEvent('fx:panel-morph-end'));
  assert.equal(settled, 1, 'disposed bindMorphGuard must detach cleanly');

  // 5. Persistent #wuwa-pc-companion-sheld-style across mode toggles (with ZERO #sheld CSS transition), removed only on runtime teardown
  const ctrlStore = new DisposableStore();
  bindPcCompanionControls(ctrlStore, panel, {});
  setPcCompanionMode(panel, 'right', false);
  const injectedStyle = doc.getElementById(COMPANION_SHELD_STYLE_ID);
  assert.ok(injectedStyle);
  assert.doesNotMatch(injectedStyle.textContent, /transition\s*:/, '#sheld dock CSS must have zero transition to avoid per-frame #chat reflows');
  setPcCompanionMode(panel, 'off', false);
  assert.equal(doc.getElementById(COMPANION_SHELD_STYLE_ID), injectedStyle, 'style element must persist on undock');
  setPcCompanionMode(panel, 'left', false);
  assert.equal(doc.getElementById(COMPANION_SHELD_STYLE_ID), injectedStyle, 'style element must be reused without reinjection');
  ctrlStore.dispose();
  assert.equal(stylesById.has(COMPANION_SHELD_STYLE_ID), false, 'style element must be removed on runtime teardown');

  // 6. syncPanelHeaderHeight RO skips writes while morphing and settles once on fx:panel-morph-end
  const hdrEl = { offsetHeight: 80, isConnected: true, getBoundingClientRect: () => ({ height: 80 }) };
  panel.isConnected = true;
  let roCb = null;
  const prevJQ = win.$;
  win.$ = (sel) => (sel === '#fx-main-panel' ? { 0: panel, find: (s) => (s === '.fx-header' ? { 0: hdrEl } : {}) } : {});
  win.ResizeObserver = class MockRO { constructor(cb) { roCb = cb; } observe() {} disconnect() {} };
  t.after(() => { if (prevJQ !== undefined) win.$ = prevJQ; else delete win.$; delete win.ResizeObserver; });
  syncPanelHeaderHeight();
  assert.equal(panel.style.getPropertyValue('--fx-hdr-h'), '80px');
  panel.classList.add('fx-panel-morphing');
  hdrEl.offsetHeight = 64;
  roCb?.([{ contentRect: { height: 64 } }]);
  assert.equal(panel.style.getPropertyValue('--fx-hdr-h'), '80px', 'RO must skip --fx-hdr-h write during morph');
  panel.classList.remove('fx-panel-morphing');
  panel.dispatchEvent(new win.CustomEvent('fx:panel-morph-end'));
  assert.equal(panel.style.getPropertyValue('--fx-hdr-h'), '64px', 'deferred header sync must settle on fx:panel-morph-end');

  // 7. R18 Round-2 CSS & compositor performance contracts
  const shellCss = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/shell-chat.css'), 'utf8');
  const mainPanelRule = shellCss.match(/#fx-main-panel\s*\{([^}]*)\}/)?.[1] || '';
  assert.ok(mainPanelRule.length > 0, '#fx-main-panel base rule must exist');
  assert.doesNotMatch(mainPanelRule, /transition\s*:/, '#fx-main-panel base rule must NOT have color/background transition');
  const snapRule = shellCss.match(/#fx-main-panel\.fx-panel-snapping\s*\{([^}]*)\}/)?.[1] || '';
  assert.doesNotMatch(snapRule, /color|background/, '#fx-main-panel.fx-panel-snapping must NOT transition color/background');

  const desktopCss = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/desktop-chat.css'), 'utf8');
  const morphRule = desktopCss.match(/#fx-main-panel\.fx-desktop\.fx-panel-morphing:not\(\.fx-panel-dragging\)[^{]*\{([^}]*)\}/)?.[1] || '';
  assert.match(morphRule, /max-width:\s*none\s*!important/);
  assert.match(morphRule, /max-height:\s*none\s*!important/);
  assert.doesNotMatch(morphRule, /color|background|padding-left|box-shadow|will-change/);
  assert.match(
    desktopCss,
    /#fx-main-panel\.fx-panel-morphing\[data-pc-companion\]\s*:is\([^)]*#fx-view-set-general[^)]*\)\s*\{\s*container-type:\s*normal\s*!important;\s*\}/,
    'container-type pause must target compact companion morph view containers via :is(...)'
  );
  assert.doesNotMatch(
    desktopCss,
    /#fx-main-panel:is\(\.fx-panel-morphing,\s*\.fx-height-dragging\)\s*\*\s*\{\s*container-type:\s*normal/,
    'must not blanket-reset container-type on * or .fx-height-dragging'
  );
  assert.doesNotMatch(
    desktopCss,
    /\.fx-height-dragging[^{]*\{[^}]*container-type:\s*normal/,
    'must not pause container-type during .fx-height-dragging'
  );
  assert.match(desktopCss, /#fx-main-panel#fx-main-panel:is\(\.fx-panel-morphing,\s*\.fx-height-dragging\)\.fx-is-translucent[\s\S]*?backdrop-filter:\s*none\s*!important/);
  assert.match(desktopCss, /#fx-main-panel\.fx-height-dragging\s*\{\s*box-shadow:\s*0 0 0 1\.5px/);
  const morphKeyframes = desktopCss.match(/@keyframes fxMorphContentIn\s*\{([^}]*\}[^}]*)\}/)?.[0] || '';
  assert.match(morphKeyframes, /opacity:\s*0\.86/);
  assert.doesNotMatch(morphKeyframes, /scale\(/, 'fxMorphContentIn must be opacity-only (no scale)');
  assert.match(desktopCss, /#fx-main-panel\.fx-desktop\.fx-split\.fx-panel-morphing\.fx-morph-content-fade #fx-view-list/);
  assert.match(desktopCss, /\.fx-rail-btn:active svg\s*\{\s*transform:\s*scale\(0\.94\)/);
  assert.doesNotMatch(desktopCss, /\.fx-rail-btn:active\s*\{\s*transform:\s*scale/);
  assert.match(desktopCss, /\.fx-rail-btn\.is-active\s*\{[^}]*color:\s*#2f7de0/);
  assert.match(desktopCss, /\[data-theme="dark"\][^{]*\.fx-rail-btn\.is-active\s*\{[^}]*color:\s*#5ca8ff/);
  const dragBallSrc = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/shell-drag-ball.js'), 'utf8');
  assert.match(dragBallSrc, /removeClass\('fx-panel-snapping'\);\s*\},\s*330\)/);
});

test('13. R18 Round-3 性能与半透明变形终审契约：零继承过渡、遮罩/毛玻璃暂停、零回流 isPanelShown、RO 守卫顺序与 onRender 前置', () => {
  // 1. mobile-home.css must NOT contain transition:.*color (eliminates duplicate inherited color transition bomb on #fx-main-panel.fx-phone)
  const mobileHomeCss = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/mobile-home.css'), 'utf8');
  assert.doesNotMatch(mobileHomeCss, /transition\s*:[^;}]*color/, 'mobile-home.css must not define inherited color transition on #fx-main-panel.fx-phone');

  // 2. desktop-chat.css: #fx-backdrop::before static blur(4px) layer (never stripped during morph/drag) + high-specificity (2,2,0) translucent frosted fallback
  const desktopCss = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/desktop-chat.css'), 'utf8');
  assert.match(
    desktopCss,
    /#fx-backdrop\.fx-pc-scrim::before,\s*#fx-backdrop\.fx-pc-ios-scrim::before\s*\{[^}]*backdrop-filter:\s*blur\(4px\);[^}]*-webkit-backdrop-filter:\s*blur\(4px\)/,
    '#fx-backdrop.fx-pc-scrim::before must host persistent blur(4px)'
  );
  assert.doesNotMatch(
    desktopCss,
    /#fx-backdrop:has\(#fx-main-panel:is\(\.fx-panel-morphing/,
    'desktop-chat.css must never strip #fx-backdrop blur during morph/height drag'
  );
  assert.match(
    desktopCss,
    /#fx-main-panel#fx-main-panel:is\(\.fx-panel-morphing,\s*\.fx-height-dragging\)\.fx-is-translucent\s*\{[^}]*backdrop-filter:\s*none\s*!important;[^}]*-webkit-backdrop-filter:\s*none\s*!important;[^}]*background:\s*var\(--fx-popover-bg,\s*var\(--fx-bg\)\)\s*!important/,
    'translucent morph/drag rule must use (2,2,0) specificity + --fx-popover-bg frosted fallback'
  );

  // 3. isPanelShown zero-reflow contract (must never touch offsetWidth / offsetHeight / getBoundingClientRect)
  const makeReflowTrapEl = (display, hidden = false) => {
    const el = { nodeType: 1, hidden, style: { display } };
    const boom = () => { throw new Error('FORCED_REFLOW'); };
    Object.defineProperty(el, 'offsetWidth', { get: boom });
    Object.defineProperty(el, 'offsetHeight', { get: boom });
    el.getBoundingClientRect = boom;
    return el;
  };
  assert.equal(isPanelShown(null), false);
  assert.equal(isPanelShown(undefined), false);
  assert.equal(isPanelShown({ length: 0 }), false);
  assert.equal(isPanelShown(makeReflowTrapEl('')), false, 'empty inline display (CSS display:none initial state) must return false');
  assert.equal(isPanelShown(makeReflowTrapEl('none')), false);
  assert.equal(isPanelShown(makeReflowTrapEl('flex', true)), false, 'hidden attribute must return false');
  assert.equal(isPanelShown(makeReflowTrapEl('flex')), true);
  assert.equal(isPanelShown(makeReflowTrapEl('block')), true);
  assert.equal(isPanelShown({ 0: makeReflowTrapEl('flex'), length: 1 }), true, 'jQuery-like wrapper must unwrap el[0] with zero reflow');
  assert.equal(isPanelShown({ 0: makeReflowTrapEl('none'), length: 1 }), false);

  // 4. Zero jQuery :visible / :hidden reflow checks on panel/sign in shell-layout.js, shell-drag-ball.js, shell-header.js
  const layoutSrc = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/shell-layout.js'), 'utf8');
  const dragBallSrc = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/shell-drag-ball.js'), 'utf8');
  const headerSrc = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/shell/shell-header.js'), 'utf8');
  assert.doesNotMatch(layoutSrc, /\.is\(['"]:(?:visible|hidden)['"]\)/, 'shell-layout.js must use zero-reflow isPanelShown');
  assert.doesNotMatch(dragBallSrc, /\.is\(['"]:(?:visible|hidden)['"]\)/, 'shell-drag-ball.js must use zero-reflow isPanelShown');
  assert.doesNotMatch(headerSrc, /\.is\(['"]:(?:visible|hidden)['"]\)/, 'shell-header.js must use zero-reflow isPanelShown');

  // 5. shell-drag-ball.js #sheld ResizeObserver checks sheldMorph.isMorphing() BEFORE isPanelShown($panel)
  const sheldRoMatch = dragBallSrc.match(/new hw\.ResizeObserver\(\(entries\)\s*=>\s*\{([\s\S]*?)\}\);/);
  assert.ok(sheldRoMatch, '#sheld ResizeObserver callback must exist');
  const morphGuardIdx = sheldRoMatch[1].indexOf('sheldMorph.isMorphing()');
  const visCheckIdx = sheldRoMatch[1].indexOf('isPanelShown($panel)');
  assert.ok(morphGuardIdx >= 0 && visCheckIdx > morphGuardIdx, 'sheldMorph.isMorphing() must run BEFORE isPanelShown($panel) inside #sheld ResizeObserver');

  // 6. shell-layout.js runs renderMobileHome() and def.onRender() INSIDE applyLayoutAndPosition (before runPanelRouteMorph starts PLAY transition)
  const routeMatch = layoutSrc.match(/const applyLayoutAndPosition\s*=\s*\(\)\s*=>\s*\{([\s\S]*?)\n\s*\};\s*\n\s*runPanelRouteMorph\(el,\s*applyLayoutAndPosition,\s*morphOpts\);([\s\S]*?)\n\}/);
  assert.ok(routeMatch, 'renderActiveRoute applyLayoutAndPosition + runPanelRouteMorph block must exist');
  assert.match(routeMatch[1], /if\s*\(home\)\s*uiHooks\.renderMobileHome\?\.\(\);/, 'renderMobileHome must run inside applyLayoutAndPosition before PLAY');
  assert.match(routeMatch[1], /def\.onRender\?\.\(p\$,\s*current\);/, 'def.onRender must run inside applyLayoutAndPosition before PLAY');
  assert.doesNotMatch(routeMatch[2], /renderMobileHome|def\.onRender/, 'renderMobileHome / def.onRender must NOT run synchronously after runPanelRouteMorph');
});

test('14. R18 Round-4 Frame-0 变形延迟契约：deferUntilMorphEnd、电台冷/温态 onRender 延迟与中途切页取消、懒渲染非活动 Tab 及行数红线', (t) => {
  const { win, panel } = makeMockHost(t, { vpW: 1440, vpH: 900 });
  const savedOpenRadio = uiHooks.openRadioView;
  t.after(() => {
    cancelDeferredMorphRender(panel);
    uiHooks.openRadioView = savedOpenRadio;
    resetRouter('r4_test_cleanup');
    setRouteRenderer(null);
  });

  // 1) deferUntilMorphEnd: non-morphing runs immediately; morphing defers to fx:panel-morph-end; superseding & cancelPanelMorph detach cleanly
  let runs = [];
  assert.equal(deferUntilMorphEnd(panel, () => runs.push('sync')), false);
  assert.deepEqual(runs, ['sync']);

  panel.dataset.fxMorphing = '1';
  assert.equal(deferUntilMorphEnd(panel, () => runs.push('stale'), () => true), true);
  assert.equal(deferUntilMorphEnd(panel, () => runs.push('latest'), () => true), true);
  assert.equal(panel.listenerCount('fx:panel-morph-end'), 1, 'superseded deferred render must replace previous listener');
  assert.deepEqual(runs, ['sync']);

  delete panel.dataset.fxMorphing;
  panel.dispatchEvent(new win.CustomEvent('fx:panel-morph-end'));
  assert.deepEqual(runs, ['sync', 'latest']);
  assert.equal(panel.listenerCount('fx:panel-morph-end'), 0, 'listener must self-detach after firing');

  // Guard false skips execution on morph-end
  panel.dataset.fxMorphing = '1';
  deferUntilMorphEnd(panel, () => runs.push('cancelled_by_guard'), () => false);
  delete panel.dataset.fxMorphing;
  panel.dispatchEvent(new win.CustomEvent('fx:panel-morph-end'));
  assert.deepEqual(runs, ['sync', 'latest']);

  // cancelPanelMorph({ settle: false }) clears pending deferred render without running it
  panel.dataset.fxMorphing = '1';
  deferUntilMorphEnd(panel, () => runs.push('cancelled_by_morph'), () => true);
  cancelPanelMorph(panel, { settle: false });
  assert.equal(panel.listenerCount('fx:panel-morph-end'), 0);
  panel.dispatchEvent(new win.CustomEvent('fx:panel-morph-end'));
  assert.deepEqual(runs, ['sync', 'latest']);

  // 2) radio:main onEnter does zero openRadioView work before FIRST; cold onRender runs immediately, warm onRender during morph defers & cancels on route switch
  ensureTerminalRoutesRegistered();
  const radioAppEl = { classList: makeClassList(['apple-music-app']) };
  const quickBarEl = { children: [] };
  const radioViewEl = {
    querySelector: (s) => (s === '#appleMusicApp' ? radioAppEl : s === '#homeTagQuickBar' ? quickBarEl : null),
  };
  panel.querySelector = (s) => (s === '#fx-view-radio' ? radioViewEl : null);

  const radioOpens = [];
  uiHooks.openRadioView = (opts) => radioOpens.push(opts);
  let capturedRender = null;
  setRouteRenderer((ev) => { capturedRender = ev; });

  // 2a) Cold radio (empty #homeTagQuickBar) while morphing -> onEnter silent, onRender runs immediately (zero blank frame)
  panel.dataset.fxMorphing = '1';
  navigateTo('radio:main', { source: 'home' });
  assert.equal(radioOpens.length, 0, 'radio:main onEnter must not call openRadioView before morph FIRST');
  capturedRender.def.onRender(null, capturedRender.current);
  assert.equal(radioOpens.length, 1, 'cold radio onRender must run immediately');
  assert.equal(Boolean(radioOpens[0].skipOpenMotion), false);

  // 2b) Warm radio (#homeTagQuickBar populated) while morphing -> Frame 0 reveals .is-open immediately & defers openRadioView to fx:panel-morph-end
  quickBarEl.children = [{}];
  radioAppEl.classList.remove('is-open');
  delete panel.dataset.radioOpen;
  navigateTo('mobile:home');
  panel.dataset.fxMorphing = '1';
  navigateTo('radio:main', { source: 'home' });
  assert.equal(radioOpens.length, 1);
  capturedRender.def.onRender(null, capturedRender.current);
  assert.equal(panel.dataset.radioOpen, '1', 'warm deferred radio must mark data-radio-open on Frame 0');
  assert.equal(radioAppEl.classList.contains('is-open'), true, 'warm deferred radio must reveal .is-open on Frame 0 (zero blank flash)');
  assert.equal(radioOpens.length, 1, 'warm radio refresh must defer out of Frame 0');

  delete panel.dataset.fxMorphing;
  panel.dispatchEvent(new win.CustomEvent('fx:panel-morph-end'));
  assert.equal(radioOpens.length, 2, 'warm radio refresh must run once on fx:panel-morph-end');
  assert.equal(radioOpens[1].skipOpenMotion, true, 'settled deferred radio open must skip post-morph launch animation');

  // 2c) Route switch mid-morph cancels deferred warm radio open cleanly
  navigateTo('mobile:home');
  panel.dataset.fxMorphing = '1';
  navigateTo('radio:main', { source: 'home' });
  capturedRender.def.onRender(null, capturedRender.current);
  assert.equal(radioOpens.length, 2);
  navigateTo('mobile:home');
  delete panel.dataset.fxMorphing;
  panel.dispatchEvent(new win.CustomEvent('fx:panel-morph-end'));
  assert.equal(radioOpens.length, 2, 'switching route mid-morph must cancel deferred radio open');

  // 3) createRadioLibraryUI lazy per-tab rendering: init renders only active tab (home), deferring library/favorites/search until switchTab
  const mkNode = (id, cls = []) => ({
    nodeType: 1, id, classList: makeClassList(cls), dataset: {}, hidden: false,
    innerHTML: '', textContent: '', value: '', scrollTop: 0, scrollLeft: 0, scrollWidth: 0, clientWidth: 0, scrollHeight: 0, clientHeight: 0,
    style: makeStyle(), children: [],
    addEventListener() {}, removeEventListener() {}, querySelector: () => null, querySelectorAll: () => [],
    insertAdjacentHTML(_p, h) { this.innerHTML += h; },
  });
  const nodes = {
    tabHome: mkNode('tabHome', ['am-tab-view', 'active']), tabLibrary: mkNode('tabLibrary', ['am-tab-view']),
    tabFavorites: mkNode('tabFavorites', ['am-tab-view']), tabSearch: mkNode('tabSearch', ['am-tab-view']),
    homeTagQuickBar: mkNode('homeTagQuickBar'), homeCharSection: mkNode('homeCharSection'), homeCharShelf: mkNode('homeCharShelf'),
    homeRegionSection: mkNode('homeRegionSection'), homeRegionShelf: mkNode('homeRegionShelf'),
    homeFeaturedSection: mkNode('homeFeaturedSection'), homeFeaturedGrid: mkNode('homeFeaturedGrid'),
    homeRecentSection: mkNode('homeRecentSection'), homeRecentShelf: mkNode('homeRecentShelf'),
    libraryAlbumGrid: mkNode('libraryAlbumGrid'), favoritesList: mkNode('favoritesList'),
    searchFilterPanel: mkNode('searchFilterPanel'), searchResults: mkNode('searchResults'),
  };
  const mockRadioApp = {
    ownerDocument: { defaultView: {} },
    closest: () => panel,
    querySelector: (s) => (s.startsWith('#') ? (nodes[s.slice(1)] || null) : null),
    querySelectorAll: () => [],
  };
  const mockRadioView = { classList: makeClassList(), closest: () => panel };
  const tracks = [{ id: 't1', title: '星海', artist: '鸣潮', albumId: 'a1', cover: 'c.jpg', vocalType: '人声', tags: ['治愈'] }];
  const albums = [{ id: 'a1', title: '原声一', cover: 'c.jpg', tracks }];
  const libUi = createRadioLibraryUI({
    viewEl: mockRadioView, appEl: mockRadioApp,
    audio: { getCurrentTrack: () => null, isPlaying: false, setQueue() {} },
    getCatalogState: () => ({ tracks, albums, playlists: [], albumById: new Map([['a1', albums[0]]]), trackById: new Map([['t1', tracks[0]]]) }),
    catalogApi: { getPlaylists: () => [], getTagFacets: () => ({ vocalTypes: [{ value: '人声', label: '人声', count: 1 }], roles: [], moods: [{ value: '治愈', label: '治愈', count: 1 }], regions: [], versions: [], characters: [] }) },
    utils: { loadFavorites: () => new Set(), saveFavorites() {}, loadRecents: () => [], pushRecent: () => [], resolveAssetUrl: (p) => p, getSyncBlurredBg: () => '', getBlurredBg() {} },
    uiKit: { getStarSvg: () => '', triggerBloom() {}, ICONS: { play: '', shuffle: '' } },
  });
  assert.ok(nodes.homeTagQuickBar.innerHTML.length > 0, 'active home tab must render on init');
  assert.equal(nodes.libraryAlbumGrid.innerHTML, '', 'inactive library tab must stay lazy on init');
  assert.equal(nodes.favoritesList.innerHTML, '', 'inactive favorites tab must stay lazy on init');
  assert.equal(nodes.searchResults.innerHTML, '', 'inactive search tab must stay lazy on init');
  libUi.switchTab('library');
  assert.ok(nodes.libraryAlbumGrid.innerHTML.includes('原声一'), 'switching to library must lazily render albums');
  libUi.switchTab('favorites');
  assert.ok(nodes.favoritesList.innerHTML.length > 0, 'switching to favorites must lazily render favorites');
  libUi.switchTab('search');
  assert.ok(nodes.searchResults.innerHTML.length > 0, 'switching to search must lazily render search results');
  libUi.destroy();

  // 4) Strict Round-4 line caps & zero inline event handlers across all touched files
  const caps = [
    ['packages/terminal/ui/shell-layout.js', 390],
    ['packages/terminal/ui/shell/pc-window-morph.js', 398],
    ['packages/terminal/ui/shell/ios-home.js', 398],
    ['packages/terminal/ui/shell/mobile-home.js', 398],
    ['packages/terminal/ui/shell/ios-pages.js', 398],
    ['packages/terminal/ui/kit/view-routes.js', 398],
    ['packages/terminal/ui/radio-host.js', 398],
    ['packages/terminal/ui/radio-controller-helpers.js', 398],
    ['packages/terminal/ui/radio-controller.js', 398],
    ['packages/terminal/ui/radio-library-ui.js', 398],
    ['packages/terminal/ui/radio-search-ui.js', 398],
  ];
  for (const [rel, cap] of caps) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const lines = src.split(/\r?\n/).length;
    assert.ok(lines <= cap, `${rel} (${lines}L) must stay <= ${cap}L`);
    assert.doesNotMatch(src, /\son(?:click|change|input|keydown|mousedown|pointerdown|submit)\s*=/i, `${rel} must have zero inline event handlers`);
  }
});
