import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DisposableStore } from '../shared/utils/dom.js';
import { uiState } from '../packages/terminal/core/state.js';
import {
  PC_COMPANION_KEY, bindPcCompanionControls, clearPcCompanionSheldDock, cyclePcCompanionMode,
  getPcCompanionMode, readPcCompanionMode, setPcCompanionMode, setPcModePopoverOpen, syncPcBackdropScrim,
} from '../packages/terminal/ui/shell/pc-companion.js';
import { clampExpandedPanelPos, snapPanelDropPos } from '../packages/terminal/ui/shell/panel-geometry.js';
import { morphPanelGeometry, cancelPanelMorph } from '../packages/terminal/ui/shell/pc-window-morph.js';
import { handleTerminalEscape } from '../packages/terminal/ui/shell-layout.js';
import { fxApplyPanelPosition, fxApplyTerminalIcon, fxResetPanelPosition, initPanelDragAndFloatingBall } from '../packages/terminal/ui/shell-drag-ball.js';
import { bindIosHome, renderIosHome, toggleIosQuickControl } from '../packages/terminal/ui/shell/ios-home.js';
import { bindPcProfilePopover, closePcProfilePopover, togglePcProfilePopover } from '../packages/terminal/ui/shell/pc-profile-popover.js';
import { closePcRailPopover, togglePcRailPopover } from '../packages/terminal/ui/shell/pc-settings-split.js';
import { fxCloseEmojiPanel, fxOpenAnchoredEmojiPanel } from '../packages/terminal/ui/emoji-panel-ui.js';
import { closeMentionPopup } from '../packages/terminal/ui/chat-mention-ui.js';
import { closeMomentsMentionPopup } from '../packages/terminal/ui/moments-mention-ui.js';
import { bindCgTabEvents } from '../packages/terminal/ui/cg-tab-ui.js';
import { bindGlobalOverlayHandlers, bindToggleSearchBar, closeAllHdrPopovers, closeHdrPopover, focusActiveTerminalSearch } from '../packages/terminal/ui/kit/overlay.js';
import { getDefaultOverlayStack, resetOverlayStack, setTerminalKeyScope } from '../packages/terminal/ui/kit/overlay-stack.js';
import {
  appendHtmlToArea, bumpUnreadJumpPill, getUnreadJumpCount, resetUnreadJumpPill, setUserScrolledUpFlag,
} from '../packages/terminal/ui/chat-view-render.js';
import { schedulePinChatToBottom } from '../packages/terminal/ui/chat-view-scroll.js';
import { computeWbFooterSummary, highlightMatchHtml } from '../packages/worldbook-ctrl/ui/panel-tab-chars.js';
import { currentData, SWITCHER_STATE } from '../packages/worldbook-ctrl/core/state.js';
import { ensureWbStyles, removeWbStyles } from '../packages/worldbook-ctrl/data/styles.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_V2 = path.resolve(__dirname, '..');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cs) => cs.forEach((c) => c && set.add(c)),
    remove: (...cs) => cs.forEach((c) => c && set.delete(c)),
    contains: (c) => set.has(c),
    toggle: (c, f) => { const on = f === undefined ? !set.has(c) : Boolean(f); if (on) set.add(c); else set.delete(c); return on; },
  };
}

function makeStyle(display = 'flex') {
  const props = new Map();
  return {
    display,
    setProperty(k, v) { props.set(k, String(v)); this[k] = String(v); },
    getPropertyValue(k) { return props.get(k) || ''; },
    removeProperty(k) { props.delete(k); delete this[k]; },
  };
}

function makeNode(tag, { id = '', classes = [], attrs = {}, doc = null } = {}) {
  const attrMap = new Map(Object.entries(attrs));
  if (id) attrMap.set('id', id);
  const listeners = new Map(), children = [], classList = makeClassList(classes);
  const node = {
    nodeType: 1, tagName: tag.toUpperCase(),
    get id() { return attrMap.get('id') || ''; },
    set id(v) { attrMap.set('id', String(v)); },
    className: classes.join(' '), classList, style: makeStyle('block'), dataset: {},
    parentNode: null, get parentElement() { return this.parentNode; },
    children, value: '', textContent: '', focused: false, blurred: false, ownerDocument: doc,
    setAttribute(k, v) { attrMap.set(k, String(v)); },
    getAttribute(k) { return attrMap.get(k) ?? null; },
    removeAttribute(k) { attrMap.delete(k); },
    hasAttribute(k) { return attrMap.has(k); },
    appendChild(child) { if (!child) return child; child.parentNode = node; children.push(child); return child; },
    removeChild(child) { const i = children.indexOf(child); if (i >= 0) { children.splice(i, 1); child.parentNode = null; } return child; },
    remove() { if (node.parentNode) node.parentNode.removeChild(node); },
    contains(other) { let c = other; while (c) { if (c === node) return true; c = c.parentNode; } return false; },
    matches(sel) {
      return String(sel).split(',').some((part) => {
        const s = part.trim();
        if (!s) return false;
        if (s.startsWith('#') && !s.includes('.')) return node.id === s.slice(1);
        if (s.startsWith('.')) return s.slice(1).split('.').every((c) => classList.contains(c));
        const mAttr = s.match(/^\[([^=\]]+)(?:="([^"]+)")?\]$/);
        if (mAttr) return mAttr[2] === undefined ? attrMap.has(mAttr[1]) : attrMap.get(mAttr[1]) === mAttr[2];
        const mIdCls = s.match(/^#([\w-]+)\.([\w-]+)$/);
        return Boolean(mIdCls && node.id === mIdCls[1] && classList.contains(mIdCls[2]));
      });
    },
    closest(sel) { let c = node; while (c && c.nodeType === 1) { if (c.matches(sel)) return c; c = c.parentNode; } return null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => { for (const c of n.children || []) { if (c.matches?.(sel)) out.push(c); walk(c); } };
      walk(node); return out;
    },
    querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
    focus() { node.focused = true; node.blurred = false; },
    blur() { node.focused = false; node.blurred = true; },
    select() {},
    addEventListener(type, fn, cap = false) { const k = `${type}:${cap ? 1 : 0}`; if (!listeners.has(k)) listeners.set(k, new Set()); listeners.get(k).add(fn); },
    removeEventListener(type, fn, cap = false) { listeners.get(`${type}:${cap ? 1 : 0}`)?.delete(fn); },
    dispatchEvent(ev, cap = false) { for (const fn of [...(listeners.get(`${ev.type}:${cap ? 1 : 0}`) || [])]) fn(ev); },
  };
  return node;
}

function makeMiniJQ(doc) {
  const delegated = new Map();
  const wrap = (arr) => {
    const list = arr.filter(Boolean);
    const api = {
      length: list.length,
      is: (s) => (s === ':visible' ? list.some((n) => n.style?.display !== 'none') : list.some((n) => n.matches?.(s))),
      hasClass: (c) => Boolean(list[0]?.classList?.contains?.(c)),
      addClass: (c) => { list.forEach((n) => c.split(/\s+/).forEach((k) => n.classList?.add?.(k))); return api; },
      removeClass: (c) => { list.forEach((n) => c.split(/\s+/).forEach((k) => n.classList?.remove?.(k))); return api; },
      toggleClass: (c, f) => { list.forEach((n) => n.classList?.toggle?.(c, f)); return api; },
      toggle: (show) => { list.forEach((n) => { n.style.display = show ? '' : 'none'; }); return api; },
      hide: () => { list.forEach((n) => { n.style.display = 'none'; }); return api; },
      val: (v) => (v === undefined ? (list[0]?.value ?? '') : (list.forEach((n) => { n.value = String(v); }), api)),
      attr: (k, v) => (v === undefined ? list[0]?.getAttribute?.(k) : (list.forEach((n) => n.setAttribute?.(k, v)), api)),
      text: (v) => (v === undefined ? (list[0]?.textContent ?? '') : (list.forEach((n) => { n.textContent = String(v); }), api)),
      css: (k, v) => {
        if (typeof k === 'string') { if (v === undefined) return list[0]?.style?.[k] || ''; list.forEach((n) => { n.style[k] = v; }); }
        else list.forEach((n) => Object.assign(n.style, k));
        return api;
      },
      parent: () => wrap(list.map((n) => n.parentNode).filter(Boolean)),
      appendTo: (target) => { const host = target?.[0] || target; list.forEach((n) => host?.appendChild?.(n)); return api; },
      outerWidth: () => 920, outerHeight: () => 780,
      closest: (sel) => wrap(list.map((n) => n.closest?.(sel)).filter(Boolean)),
      find: (sel) => wrap(list.flatMap((n) => n.querySelectorAll?.(sel) || [])),
      each: (fn) => { list.forEach((n, i) => fn.call(n, i, n)); return api; },
      filter: (fn) => wrap(list.filter((n, i) => fn.call(n, i, n))),
      toArray: () => [...list],
      on: (type, sel, fn) => {
        if (!delegated.has(type)) delegated.set(type, []);
        delegated.get(type).push({ sel, fn });
        return api;
      },
    };
    list.forEach((n, i) => { api[i] = n; });
    return api;
  };
  const $ = (sel) => (typeof sel === 'string' ? wrap(doc.querySelectorAll(sel)) : wrap(Array.isArray(sel) ? sel : [sel]));
  $.fireDelegated = (type, target, ev = {}) => {
    for (const h of delegated.get(type) || []) {
      const m = target.closest?.(h.sel);
      if (m) h.fn.call(m, ev);
    }
  };
  return $;
}

function installHost(t, { vpW = 1440, vpH = 900, globalVars = {} } = {}) {
  const prev = { window: globalThis.window, document: globalThis.document, $: globalThis.$, jQuery: globalThis.jQuery, getVariables: globalThis.getVariables };
  const storage = new Map(), docListeners = new Map();
  const doc = {
    body: null, head: null, documentElement: null,
    createElement: (tag) => makeNode(tag, { doc }),
    getElementById: (id) => doc.body?.querySelector?.(`#${id}`) || doc.head?.querySelector?.(`#${id}`) || null,
    querySelector: (sel) => doc.body?.querySelector?.(sel) || null,
    querySelectorAll: (sel) => doc.body?.querySelectorAll?.(sel) || [],
    addEventListener(type, fn, cap = false) { const k = `${type}:${cap ? 1 : 0}`; if (!docListeners.has(k)) docListeners.set(k, new Set()); docListeners.get(k).add(fn); },
    removeEventListener(type, fn, cap = false) { docListeners.get(`${type}:${cap ? 1 : 0}`)?.delete(fn); },
    dispatchEvent(ev, cap = false) { for (const fn of [...(docListeners.get(`${ev.type}:${cap ? 1 : 0}`) || [])]) fn(ev); },
  };
  doc.head = makeNode('head', { doc }); doc.body = makeNode('body', { doc }); doc.documentElement = makeNode('html', { doc });
  doc.documentElement.appendChild(doc.head); doc.documentElement.appendChild(doc.body);

  const sheld = makeNode('div', { id: 'sheld', doc });
  const backdrop = makeNode('div', { id: 'fx-backdrop', doc });
  const panel = makeNode('div', { id: 'fx-main-panel', classes: ['fx-desktop'], doc });
  panel.dataset = { theme: 'dark', homeMode: 'ios', desktopHome: 'ios', phoneHome: 'ios' };
  panel.style.display = 'flex';
  const titlebar = makeNode('div', { id: 'fx-pc-titlebar', classes: ['fx-pc-window-bar'], doc });
  const modeBtn = makeNode('button', { id: 'fx-pc-companion-btn', classes: ['fx-pc-win-btn'], attrs: { 'data-action': 'pc-companion-toggle' }, doc });
  const modeTxt = makeNode('span', { classes: ['fx-pc-mode-txt'], doc });
  modeBtn.appendChild(modeTxt); titlebar.appendChild(modeBtn); panel.appendChild(titlebar);
  backdrop.appendChild(panel); doc.body.appendChild(sheld); doc.body.appendChild(backdrop);

  const $ = makeMiniJQ(doc);
  const win = {
    document: doc, innerWidth: vpW, innerHeight: vpH, visualViewport: { width: vpW, height: vpH, addEventListener() {}, removeEventListener() {} },
    matchMedia: () => ({ matches: false }), $, jQuery: $,
    localStorage: { getItem: (k) => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: (k) => storage.delete(k) },
    getComputedStyle: (el) => ({ display: el.style?.display || 'block', visibility: 'visible', zIndex: '10000' }),
    getVariables: () => ({ ...globalVars }),
    addEventListener() {}, removeEventListener() {},
  };
  doc.defaultView = win;
  Object.assign(globalThis, { window: win, document: doc, $, jQuery: $, getVariables: win.getVariables });
  t.after(() => {
    resetOverlayStack('test_cleanup'); clearPcCompanionSheldDock(doc); removeWbStyles();
    resetUnreadJumpPill(doc); setUserScrolledUpFlag(false); uiState.panelCustomPos = null;
    for (const [k, v] of Object.entries(prev)) { if (v === undefined) delete globalThis[k]; else globalThis[k] = v; }
  });
  return { win, doc, $, sheld, backdrop, panel, titlebar, modeBtn, modeTxt, storage };
}

test('1. 统一背景遮罩不变式、旧配置 hide_backdrop 迁移与双层点击守卫', async (t) => {
  const { backdrop, panel, storage } = installHost(t, { globalVars: { fx_global_config: { hide_backdrop: true } } });
  assert.equal(readPcCompanionMode(), 'float');
  storage.set(PC_COMPANION_KEY, 'off');
  assert.equal(readPcCompanionMode(), 'off');

  setPcCompanionMode(panel, 'off', false);
  for (const [homeMode, home] of [['ios', true], ['ios', false], ['classic', false]]) {
    panel.dataset.homeMode = homeMode;
    syncPcBackdropScrim(panel, { desktop: true, home, visible: true });
    assert.equal(backdrop.classList.contains('fx-pc-scrim'), true);
    assert.equal(backdrop.classList.contains('fx-pc-ios-scrim'), true);
  }
  // R19 Round-2: 居中大窗切往紧凑态（float/left/right）先挂 180ms fx-pc-scrim-mode-out 轻淡出，结束后彻底移除遮罩
  setPcCompanionMode(panel, 'float', false);
  syncPcBackdropScrim(panel, { desktop: true, home: true, visible: true });
  assert.equal(backdrop.classList.contains('fx-pc-scrim-out'), true);
  assert.equal(backdrop.classList.contains('fx-pc-scrim-mode-out'), true);
  await new Promise((r) => setTimeout(r, 210));
  assert.equal(backdrop.classList.contains('fx-pc-scrim'), false);
  assert.equal(backdrop.classList.contains('fx-pc-scrim-mode-out'), false);
  for (const mode of ['left', 'right']) {
    setPcCompanionMode(panel, mode, false);
    syncPcBackdropScrim(panel, { desktop: true, home: true, visible: true });
    assert.equal(backdrop.classList.contains('fx-pc-scrim'), false);
  }
  setPcCompanionMode(panel, 'off', false);
  panel.classList.add('fx-suspended');
  syncPcBackdropScrim(panel, { desktop: true, visible: true });
  assert.equal(backdrop.classList.contains('fx-pc-scrim'), false);
  panel.classList.remove('fx-suspended');

  const store = new DisposableStore(); t.after(() => store.dispose());
  let closeCalls = 0;
  bindPcCompanionControls(store, panel, { onClose: () => { closeCalls += 1; } });
  syncPcBackdropScrim(panel, { desktop: true, visible: true });
  const stack = getDefaultOverlayStack();
  stack.push({ id: 'confirm-test', kind: 'modal', dismissible: true });
  backdrop.dispatchEvent({ type: 'click', target: backdrop, stopPropagation() {} });
  assert.equal(stack.size(), 0); assert.equal(closeCalls, 0);
  backdrop.dispatchEvent({ type: 'click', target: backdrop, stopPropagation() {} });
  assert.equal(closeCalls, 1);
});

test('2. 窗口模式 4 态选择浮层、cyclePcCompanionMode 与 Popover 捕获隔离', (t) => {
  const { doc, sheld, backdrop, panel, modeBtn, modeTxt } = installHost(t);
  const store = new DisposableStore(); t.after(() => store.dispose());
  const changes = [];
  bindGlobalOverlayHandlers(store);
  bindPcCompanionControls(store, panel, { onModeChanged: (m) => changes.push(m) });

  panel.dispatchEvent({ type: 'click', target: modeBtn, stopPropagation() {} });
  const pop = panel.querySelector('#fx-pc-mode-popover');
  assert.ok(pop && pop.classList.contains('fx-hdr-popover') && pop.classList.contains('is-open'));
  const opts = pop.querySelectorAll('[data-action="pc-companion-mode"]');
  assert.equal(opts.length, 4);
  assert.match(opts[0].innerHTML, /居中大窗.*点击背景可退出/);
  assert.match(opts[1].innerHTML, /自由悬浮.*可同时操作酒馆/);

  // Capture-phase click on #fx-backdrop closes popover, syncs aria-expanded="false", AND stops propagation; click on #sheld passes through
  assert.equal(modeBtn.getAttribute('aria-expanded'), 'true');
  let stoppedOnBackdrop = false;
  doc.dispatchEvent({ type: 'click', target: backdrop, preventDefault() {}, stopPropagation() { stoppedOnBackdrop = true; } }, true);
  assert.equal(pop.classList.contains('is-open'), false);
  assert.equal(modeBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(stoppedOnBackdrop, true);

  // closeHdrPopover also syncs aria-expanded="false" on #fx-rail-menu-btn for #fx-pc-rail-popover
  const railBtn = makeNode('button', { id: 'fx-rail-menu-btn', attrs: { 'aria-expanded': 'true' }, doc });
  const railPop = makeNode('div', { id: 'fx-pc-rail-popover', classes: ['fx-hdr-popover', 'is-open'], doc });
  panel.appendChild(railBtn); panel.appendChild(railPop);
  closeHdrPopover({ length: 1, 0: railPop, hasClass: () => true, removeClass: (c) => { c.split(/\s+/).forEach((k) => railPop.classList.remove(k)); return { addClass() {} }; } }, true);
  assert.equal(railBtn.getAttribute('aria-expanded'), 'false');

  panel.dispatchEvent({ type: 'click', target: modeBtn, stopPropagation() {} });
  let stoppedOnSheld = false;
  doc.dispatchEvent({ type: 'click', target: sheld, preventDefault() {}, stopPropagation() { stoppedOnSheld = true; } }, true);
  assert.equal(pop.classList.contains('is-open'), false);
  assert.equal(stoppedOnSheld, false, 'clicks on #sheld outside #fx-backdrop must pass through');

  // Direct select & programmatic cyclePcCompanionMode (option click enters .is-closing fade-out!)
  panel.dispatchEvent({ type: 'click', target: modeBtn, stopPropagation() {} });
  assert.equal(pop.classList.contains('is-open'), true);
  panel.dispatchEvent({ type: 'click', target: opts[3], stopPropagation() {} });
  assert.equal(pop.classList.contains('is-open'), false);
  assert.equal(pop.classList.contains('is-closing'), true, '#fx-pc-mode-popover must play .is-closing fade-out on option click');
  assert.equal(getPcCompanionMode(panel), 'right');
  assert.equal(modeTxt.textContent, '右伴');
  assert.deepEqual(changes, ['right']);
  assert.equal(cyclePcCompanionMode(panel, false), 'off');
  assert.equal(cyclePcCompanionMode(panel, false), 'float');
  store.dispose();
  assert.equal(pop.classList.contains('is-closing'), false, 'store.dispose() must clear #fx-pc-mode-popover exit state cleanly');
});

test('3. 交互边界修复：中屏抽屉 ESC、展开视口夹紧、拖拽 16px 磁吸、Classic 拖宽与双击重置', (t) => {
  const { doc, panel } = installHost(t, { vpW: 1440, vpH: 900 });
  const pages = makeNode('div', { classes: ['fx-thread-pages', 'fx-drawer-open'], doc });
  const toggleBtn = makeNode('button', { attrs: { 'data-action': 'pc-list-toggle', 'aria-expanded': 'true' }, doc });
  panel.appendChild(pages); panel.appendChild(toggleBtn);
  assert.equal(handleTerminalEscape(), true);
  assert.equal(pages.classList.contains('fx-drawer-open'), false);
  assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');

  let rect = { left: 820, top: 80, width: 600, height: 720 };
  panel.getBoundingClientRect = () => ({ ...rect });
  Object.defineProperty(panel, 'offsetWidth', { get: () => rect.width });
  morphPanelGeometry(panel, () => { rect = { left: 820, top: 80, width: 920, height: 780 }; }, {
    anchorLeft: true, hasCustomPos: true, vp: { w: 1440, h: 900 },
  });
  assert.equal(panel.style.left, '508px');
  cancelPanelMorph(panel);

  const jqPanel = { 0: panel, is: () => true, outerWidth: () => 920, outerHeight: () => 780 };
  assert.deepEqual(clampExpandedPanelPos(820, 80, jqPanel), { left: 504, top: 80 });

  const floatJq = { 0: panel, is: () => true, outerWidth: () => 400, outerHeight: () => 720 };
  assert.deepEqual(snapPanelDropPos(20, 200, floatJq), { left: 16, top: 200, snapped: true });
  assert.deepEqual(snapPanelDropPos(1018, 200, floatJq), { left: 1024, top: 200, snapped: true });
  assert.deepEqual(snapPanelDropPos(512, 200, floatJq), { left: 520, top: 200, snapped: true });
  assert.deepEqual(snapPanelDropPos(300, 200, floatJq), { left: 300, top: 200, snapped: false });

  panel.classList.add('fx-pc-classic');
  panel.style.setProperty('--fx-chat-width', '980px');
  panel.dataset.chatLeft = '180';
  uiState.panelCustomPos = null;
  fxApplyPanelPosition();
  assert.equal(panel.style.left, '180px');
  fxResetPanelPosition(false);
  assert.equal(panel.style.getPropertyValue('--fx-chat-width'), '');
  assert.equal(panel.dataset.chatLeft, undefined);
});

test('4. 未读新消息浮标 (↓ N 条新消息)、Quick-Find (/) 与搜索框二段 ESC', (t) => {
  const { doc, $, panel } = installHost(t);
  const area = makeNode('div', { id: 'fx-chat-area', doc });
  area.scrollHeight = 1400; area.clientHeight = 500; area.scrollTop = 200;
  const scrollBtn = makeNode('div', { id: 'fx-scroll-bottom-btn', doc });
  panel.appendChild(area); panel.appendChild(scrollBtn);

  const mkDoc = {
    createElement: (tag) => {
      const wrap = makeNode(tag, { doc });
      Object.defineProperty(wrap, 'innerHTML', {
        set(html) {
          wrap.children.length = 0;
          const m = String(html).match(/class="([^"]+)"/);
          if (m) wrap.appendChild(makeNode('div', { classes: m[1].split(/\s+/), doc }));
        },
      });
      return wrap;
    },
  };
  appendHtmlToArea(area, mkDoc, '<div class="fx-msg-row other"></div>');
  assert.equal(getUnreadJumpCount(), 1);
  assert.equal(scrollBtn.classList.contains('is-show'), true);
  assert.equal(scrollBtn.classList.contains('has-unread'), true);
  assert.equal(scrollBtn.querySelector('.fx-scroll-unread-txt')?.textContent, '1 条新消息');
  bumpUnreadJumpPill(area, 2, doc);
  assert.equal(scrollBtn.querySelector('.fx-scroll-unread-txt')?.textContent, '3 条新消息');
  schedulePinChatToBottom('char_a');
  assert.equal(getUnreadJumpCount(), 0);
  assert.equal(scrollBtn.classList.contains('has-unread'), false);

  // Quick-Find + 2-stage search Escape (1st clears text, 2nd collapses & blurs)
  const cgView = makeNode('div', { id: 'fx-view-cg', classes: ['fx-view', 'active'], doc });
  const cgBar = makeNode('div', { id: 'cg-search-bar', classes: ['fx-top-search-bar'], doc });
  const cgInput = makeNode('input', { id: 'cg-search-input', classes: ['fx-top-search-input'], doc });
  const cgClear = makeNode('span', { id: 'cg-search-clear', doc });
  const cgBtn = makeNode('button', { id: 'cg-header-search-btn', doc });
  cgBar.appendChild(cgInput); cgBar.appendChild(cgClear); cgView.appendChild(cgBar);
  panel.appendChild(cgBtn); panel.appendChild(cgView);
  const queries = [];
  bindToggleSearchBar({ btnSel: '#cg-header-search-btn', barSel: '#cg-search-bar', inputSel: '#cg-search-input', clearSel: '#cg-search-clear', onSearch: (q) => queries.push(q) });
  assert.equal(focusActiveTerminalSearch(panel), true);
  assert.equal(cgBar.classList.contains('is-open'), true);
  assert.equal(cgInput.focused, true);

  cgInput.value = '今汐';
  $.fireDelegated('keydown', cgInput, { key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(cgInput.value, '');
  assert.equal(cgBar.classList.contains('is-open'), true, '1st Esc clears query without collapsing');
  assert.deepEqual(queries, ['']);
  $.fireDelegated('keydown', cgInput, { key: 'Escape', preventDefault() {}, stopPropagation() {} });
  assert.equal(cgBar.classList.contains('is-open'), false, '2nd Esc collapses search bar');
  assert.equal(cgInput.blurred, true);
  setTerminalKeyScope(false);
});

test('5. 世界书实时底栏统计、搜索高亮与双端统一模糊遮罩 CSS 契约', (t) => {
  const { doc } = installHost(t);
  assert.equal(highlightMatchHtml('今汐<Pro>', '今汐'), `<mark class='wb-hl'>今汐</mark>&lt;Pro&gt;`);
  assert.equal(highlightMatchHtml('v1.0 P1：瑝珑序幕', 'p1'), `v1.0 <mark class='wb-hl'>P1</mark>：瑝珑序幕`);
  assert.equal(highlightMatchHtml('长离', ''), '长离');

  SWITCHER_STATE.simpTradMode = 'simp';
  currentData.pairs = [
    { proEnabled: true, liteEnabled: false, simpTrad: 'none' },
    { proEnabled: true, liteEnabled: false, simpTrad: 'simp' },
    { proEnabled: false, liteEnabled: true, simpTrad: 'none' },
  ];
  currentData.stories = [
    { enabled: true, simpTrad: 'none', strategy: { type: 'constant' } },
    { enabled: true, simpTrad: 'none', strategy: { type: 'selective' } },
    { enabled: false, simpTrad: 'none', strategy: { type: 'constant' } },
  ];
  currentData.summaries = [
    { enabled: true, simpTrad: 'none', strategy: { type: 'constant' } },
    { enabled: true, simpTrad: 'none', strategy: { type: 'selective' } },
  ];
  assert.equal(computeWbFooterSummary(3), '角色 Pro 2/3 · 蓝灯 2 · 绿灯 2');

  ensureWbStyles();
  const wbCss = doc.getElementById('wuwa-wb-styles')?.textContent || '';
  assert.match(wbCss, /background:rgba\(8,12,22,0\.38\);backdrop-filter:blur\(4px\)/);
  assert.match(wbCss, /rgba\(15,23,42,0\.22\)/);
  assert.match(wbCss, /@media \(max-width:767px\),\(prefers-reduced-motion:reduce\)\{\s*#wb-switcher-backdrop\{backdrop-filter:none/);
  assert.match(wbCss, /\.wb-hl\{/);

  const desktopCss = fs.readFileSync(path.join(SRC_V2, 'packages/terminal/ui/styles/desktop-chat.css'), 'utf8');
  assert.match(desktopCss, /--fx-pc-winbar-h:\s*30px/);
  assert.match(desktopCss, /height:\s*var\(--fx-pc-winbar-h,\s*30px\)/);
  assert.match(desktopCss, /#fx-backdrop\.fx-pc-scrim/);
  assert.match(desktopCss, /backdrop-filter:\s*blur\(4px\)/);
  assert.match(desktopCss, /\.fx-rail-btn::before/);
  assert.match(desktopCss, /width:\s*3px;\s*height:\s*18px/);
  assert.match(desktopCss, /transform:\s*scale\(0\.94\)/);
  assert.match(desktopCss, /#fx-main-panel:is\(\.fx-split, \.fx-pc-classic, \.fx-pc-wide\):not\(\[data-pc-companion\]\) \.fx-resize-edge/);

  const shellChatCss = fs.readFileSync(path.join(SRC_V2, 'packages/terminal/ui/styles/shell-chat.css'), 'utf8');
  assert.match(shellChatCss, /#fx-scroll-bottom-btn\.has-unread/);
  assert.match(shellChatCss, /@keyframes fxUnreadPillIn/);
  assert.match(shellChatCss, /\.fx-ball-fallback-svg/);
  assert.equal(/content\s*:\s*["']\/["']/.test(shellChatCss), false, 'shell-chat.css must have zero "/" keycap pill CSS');
  assert.equal(/content\s*:\s*["']\/["']/.test(wbCss), false, 'worldbook styles must have zero "/" keycap pill CSS');
  const snappingRule = shellChatCss.match(/#fx-main-panel\.fx-panel-snapping\s*\{[^}]*\}/)?.[0] || '';
  assert.match(snappingRule, /#fx-main-panel\.fx-panel-snapping \{ transition: left var\(--fx-dur-morph, 320ms\) var\(--fx-ease-spring, [^;]+?\), top var\(--fx-dur-morph, 320ms\) var\(--fx-ease-spring, [^;]+?\); \}/);
  assert.doesNotMatch(snappingRule, /\b(?:background|color)\b/);

  const panelHtml = fs.readFileSync(path.join(SRC_V2, 'packages/terminal/ui/templates/panel.html'), 'utf8');
  const toggleBtnHtml = panelHtml.match(/<button[^>]*id="fx-pc-list-toggle"[\s\S]*?<\/button>/)?.[0] || '';
  assert.ok(toggleBtnHtml.includes('<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16"/>'), '#fx-pc-list-toggle must use sidebar SVG');
  assert.equal(toggleBtnHtml.includes('M15 18l-6-6 6-6'), false, '#fx-pc-list-toggle must not use < chevron');

  assert.match(desktopCss, /z-index:\s*calc\(var\(--fx-z-pop,\s*40\) \+ 5\)/);
  assert.match(desktopCss, /z-index:\s*calc\(var\(--fx-z-popover,\s*60\) \+ 10\)/);
  assert.match(desktopCss, /z-index:\s*var\(--fx-z-host-panel,\s*10000\)/);
  assert.match(desktopCss, /#fx-main-panel\.fx-split \.fx-header-center \{ flex: 1 1 0%; min-width: 0; overflow: hidden;/);
  assert.match(desktopCss, /#fx-main-panel\.fx-pc-classic \.fx-statusbar/);
  assert.match(desktopCss, /@keyframes fxMorphContentIn \{ from \{ opacity: 0\.86;/);
  assert.match(desktopCss, /padding:\s*0 10px;/);
  assert.match(desktopCss, /#fx-main-panel\.fx-desktop\.fx-pc-compact-bar #fx-pc-titlebar,\s*#fx-main-panel\.fx-desktop\[data-pc-companion\] #fx-pc-titlebar \{\s*display:\s*none !important;\s*\}/);
  assert.match(desktopCss, /#fx-main-panel\.fx-desktop\.fx-pc-compact-bar:not\(\[data-pc-companion\]\) \.fx-statusbar \{\s*height:\s*40px;\s*padding:\s*0 18px;\s*\}/);
  assert.match(desktopCss, /#fx-pc-rail \.fx-rail-avatar\.is-active \{ box-shadow: 0 0 0 2px var\(--fx-accent,\s*#2f7de0\); \}/);
  assert.doesNotMatch(desktopCss, /#07c160/i, 'desktop-chat.css must contain zero legacy WeChat green #07c160');
  assert.match(desktopCss, /#fx-rail-avatar \{ display: none; \}/);

  const mobileHomeCss = fs.readFileSync(path.join(SRC_V2, 'packages/terminal/ui/styles/mobile-home.css'), 'utf8');
  assert.match(mobileHomeCss, /#fx-main-panel:not\(\.fx-desktop\)\s+\.fx-statusbar\s+#fx-ios-home-close-btn\s*\{/);
  assert.doesNotMatch(mobileHomeCss, /#fx-phone-exit/);

  const iosHomeCss = fs.readFileSync(path.join(SRC_V2, 'packages/terminal/ui/styles/ios-home.css'), 'utf8');
  assert.match(iosHomeCss, /\.fx-ios-main \.ios-grid \.ios-widget\s*\{\s*width: 100%;/);
  assert.match(iosHomeCss, /\.ios-grid \{\s*max-width:\s*358px;/);
  assert.match(iosHomeCss, /clamp\(9px,\s*2\.4cqw,\s*10px\)/);
});

test('6. R2 交互修复：Float 双击居中/归位切换与悬浮球离线 SVG 回退', (t) => {
  const { doc, panel, titlebar } = installHost(t, { vpW: 1440, vpH: 900 });
  const prevBall = uiState.floatingBall;
  const ballEl = makeNode('div', { id: 'fx-floating-ball', doc });
  const ballInner = makeNode('div', { classes: ['fx-ball-inner'], doc });
  const ballImg = makeNode('img', { classes: ['fx-ball-icon-img'], doc });
  ballImg.complete = true; ballImg.naturalWidth = 0;
  ballInner.insertAdjacentHTML = (_pos, html) => {
    if (String(html).includes('fx-ball-fallback-svg')) ballInner.appendChild(makeNode('svg', { classes: ['fx-ball-fallback-svg'], doc }));
  };
  ballInner.appendChild(ballImg); ballEl.appendChild(ballInner); doc.body.appendChild(ballEl);
  uiState.floatingBall = Object.assign([ballEl], {
    length: 1, toggleClass: () => uiState.floatingBall,
    css: () => '0px',
    find: (sel) => (sel === '.fx-ball-inner' ? Object.assign([ballInner], { length: 1, find: () => [ballImg] }) : { length: 0 }),
  });
  t.after(() => { uiState.floatingBall = prevBall; });

  // Offline floating ball error -> alt="" + hides broken img + injects monochrome SVG crest; load clears fallback
  fxApplyTerminalIcon({ terminal_icon: 'rover' });
  assert.equal(ballImg.alt, '');
  ballImg.dispatchEvent({ type: 'error' });
  assert.equal(ballImg.hidden, true);
  assert.ok(ballInner.querySelector('.fx-ball-fallback-svg'));
  ballImg.naturalWidth = 64;
  ballImg.dispatchEvent({ type: 'load' });
  assert.equal(ballImg.hidden, false);
  assert.equal(ballInner.querySelector('.fx-ball-fallback-svg'), null);

  // Float mode titlebar dblclick toggles between dead-center (vp.w - w)/2 and default right-anchor
  const store = new DisposableStore();
  t.after(() => store.dispose());
  setPcCompanionMode(panel, 'float', false);
  let curRect = { left: 1031, top: 72, width: 389, height: 756 };
  panel.getBoundingClientRect = () => ({ ...curRect });
  initPanelDragAndFloatingBall(store, () => {});
  titlebar.dispatchEvent({ type: 'dblclick', target: titlebar });
  const centerLeft = Math.round((1440 - 389) / 2);
  assert.equal(panel.style.left, `${centerLeft}px`);
  curRect.left = centerLeft;
  titlebar.dispatchEvent({ type: 'dblclick', target: titlebar });
  assert.notEqual(panel.style.left, `${centerLeft}px`);
});

test('7. R4 交互与全菜单淡出契约：PC 顶栏单击/双击/拖拽无冲突 + 全浮层 180-200ms 淡出', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { doc, $, panel, titlebar } = installHost(t, { vpW: 1440, vpH: 900 });
  panel.classList.add('fx-phone-home', 'fx-pc-wide');
  setPcCompanionMode(panel, 'float', false);

  const statusbar = makeNode('div', { classes: ['fx-statusbar'], doc });
  const controlBtn = makeNode('button', { classes: ['fx-ios-control'], doc });
  statusbar.appendChild(controlBtn);
  const homeView = makeNode('div', { id: 'fx-view-home', classes: ['fx-view', 'active'], doc });
  const iosRoot = makeNode('div', { classes: ['fx-ios'], doc });
  const iosShade = makeNode('div', { classes: ['ios-shade'], doc });
  iosShade.hidden = true;
  iosRoot.appendChild(iosShade); homeView.appendChild(iosRoot);
  panel.appendChild(statusbar); panel.appendChild(homeView);

  let curRect = { left: 1031, top: 72, width: 389, height: 756 };
  panel.getBoundingClientRect = () => ({ ...curRect });
  const prevBall = uiState.floatingBall;
  uiState.floatingBall = Object.assign([makeNode('div', { id: 'fx-floating-ball', doc })], { length: 1, css: () => '0px' });
  t.after(() => { uiState.floatingBall = prevBall; });
  const store = new DisposableStore();
  t.after(() => store.dispose());
  bindIosHome(store, panel, () => {}, () => {}, () => {}, () => {});
  assert.equal(renderIosHome(), true);
  initPanelDragAndFloatingBall(store, () => {});

  // 1) Single-click empty float statusbar opens CC after 220ms dblclick guard
  statusbar.dispatchEvent({ type: 'pointerdown', isPrimary: true, button: 0, pointerId: 1, pointerType: 'mouse', clientX: 180, clientY: 18, target: statusbar, preventDefault() {} });
  statusbar.dispatchEvent({ type: 'pointerup', pointerId: 1, pointerType: 'mouse', clientX: 180, clientY: 18, target: statusbar });
  assert.equal(iosShade.hidden, true, 'must wait for 220ms dblclick guard before opening CC');
  t.mock.timers.tick(220);
  assert.equal(iosShade.hidden, false);
  assert.equal(iosShade.classList.contains('is-open'), true);
  // Close CC cleanly
  controlBtn.dispatchEvent({ type: 'click', target: controlBtn });
  t.mock.timers.tick(200);
  assert.equal(iosShade.hidden, true);

  // 2) Double-click float statusbar cancels 220ms timer -> centers panel with ZERO CC flash
  statusbar.dispatchEvent({ type: 'pointerdown', isPrimary: true, button: 0, pointerId: 2, pointerType: 'mouse', clientX: 180, clientY: 18, target: statusbar, preventDefault() {} });
  statusbar.dispatchEvent({ type: 'pointerup', pointerId: 2, pointerType: 'mouse', clientX: 180, clientY: 18, target: statusbar });
  statusbar.dispatchEvent({ type: 'dblclick', target: statusbar });
  t.mock.timers.tick(300);
  assert.equal(iosShade.hidden, true, 'double-click must NEVER flash Control Center open');
  assert.equal(panel.style.left, `${Math.round((1440 - 389) / 2)}px`);

  // 3) Drag > 4px moves panel and NEVER opens CC
  statusbar.dispatchEvent({ type: 'pointerdown', isPrimary: true, button: 0, pointerId: 3, pointerType: 'mouse', clientX: 180, clientY: 18, target: statusbar, preventDefault() {} });
  statusbar.dispatchEvent({ type: 'pointermove', pointerId: 3, pointerType: 'mouse', clientX: 230, clientY: 22, target: statusbar });
  statusbar.dispatchEvent({ type: 'pointerup', pointerId: 3, pointerType: 'mouse', clientX: 230, clientY: 22, target: statusbar });
  t.mock.timers.tick(300);
  assert.equal(iosShade.hidden, true, 'dragging top bar must NEVER open Control Center');

  // 4) PC profile popover: item click plays 200ms .is-closing instead of instant snap
  const profBtn = makeNode('button', { id: 'fx-pc-win-profile', doc });
  titlebar.appendChild(profBtn);
  let walletOpened = 0;
  bindPcProfilePopover(store, panel, { onOpenWallet: () => { walletOpened += 1; } });
  assert.equal(togglePcProfilePopover(panel), true);
  const profPop = panel.querySelector('#fx-pc-profile-popover');
  const walletBtn = makeNode('button', { attrs: { 'data-ppop-act': 'wallet' }, doc });
  profPop.appendChild(walletBtn);
  profPop.dispatchEvent({ type: 'click', target: walletBtn, stopPropagation() {} });
  assert.equal(walletOpened, 1);
  assert.equal(profPop.classList.contains('is-open'), false);
  assert.equal(profPop.classList.contains('is-closing'), true);
  t.mock.timers.tick(200);
  assert.equal(profPop.classList.contains('is-closing'), false);

  // 5) Emoji & Mention popups play .is-closing fade-out before hiding
  const emojiEl = makeNode('div', { id: 'fx-emoji-panel', doc });
  emojiEl.style.display = 'none';
  const anchorBtn = makeNode('button', { id: 'fx-emoji-toggle', doc });
  panel.appendChild(emojiEl); panel.appendChild(anchorBtn);
  assert.equal(fxOpenAnchoredEmojiPanel(anchorBtn, () => {}), true);
  assert.equal(emojiEl.classList.contains('is-open'), true);
  fxCloseEmojiPanel(false);
  assert.equal(emojiEl.classList.contains('is-open'), false);
  assert.equal(emojiEl.classList.contains('is-closing'), true);
  assert.notEqual(emojiEl.style.display, 'none');
  t.mock.timers.tick(200);
  assert.equal(emojiEl.classList.contains('is-closing'), false);
  assert.equal(emojiEl.style.display, 'none');

  const mentionEl = makeNode('div', { id: 'fx-mention-panel', classes: ['is-open'], doc });
  const momMentionEl = makeNode('div', { id: 'fx-mom-mention-panel', classes: ['is-open', 'is-below'], doc });
  panel.appendChild(mentionEl); panel.appendChild(momMentionEl);
  closeMentionPopup(false);
  closeMomentsMentionPopup(false);
  assert.equal(mentionEl.classList.contains('is-closing'), true);
  assert.equal(momMentionEl.classList.contains('is-closing'), true);
  assert.equal(momMentionEl.classList.contains('is-below'), true, 'preserve .is-below during downward fade-out');
  t.mock.timers.tick(195);
  assert.equal(mentionEl.classList.contains('is-closing'), false);
  assert.equal(mentionEl.style.display, 'none');
  assert.equal(momMentionEl.classList.contains('is-closing'), false);
  assert.equal(momMentionEl.classList.contains('is-below'), false);
  assert.equal(momMentionEl.style.display, 'none');

  // 6) CSS fade-out & z-index preservation contracts
  const readCss = (f) => fs.readFileSync(path.join(SRC_V2, 'packages/terminal/ui/styles', f), 'utf8');
  assert.match(readCss('wechat-nav.css'), /#fx-main-panel\s+\.fx-header:has\(\.fx-hdr-popover\.is-open,\s*\.fx-hdr-popover\.is-closing\)\s*\{\s*z-index:/);
  assert.match(readCss('desktop-chat.css'), /#fx-main-panel\.fx-pc-unified-bar\s+\.fx-header:has\(\.fx-hdr-popover\.is-open,\s*\.fx-hdr-popover\.is-closing\)/);
  assert.match(readCss('settings-tabs-extra.css'), /fxRailPopIn 200ms[\s\S]*fxRailPopOut 190ms/);
  assert.match(readCss('pc-modals-dialogs.css'), /fxProfPopIn 200ms[\s\S]*fxProfPopOut 190ms/);
  const motionCss = readCss('motion.css');
  assert.match(motionCss, /@keyframes fxFloatPanelOut[\s\S]*@keyframes fxFloatPanelDownOut/);
  assert.match(motionCss, /#fx-emoji-panel\.is-closing,\s*#fx-mention-panel\.is-closing,\s*#fx-mom-mention-panel\.is-closing\s*\{[^}]*pointer-events:\s*none;\s*animation:\s*fxFloatPanelOut 0\.19s/);
  const composerCss = readCss('chat-composer.css');
  assert.match(composerCss, /#fx-plus-drawer\s*\{[^}]*border-top:\s*1px solid transparent;[^}]*border-top-color 0\.18s ease/);
  assert.match(composerCss, /\.fx-plus-drawer-inner\s*\{[^}]*opacity:\s*0;\s*transform:\s*translateY\(6px\);\s*pointer-events:\s*none;/);
  void $;
});

test('8. R4 重入关闭回归：Popover / 资料卡 / Rail / CC / @提及 / 表情面板双关保活定时器 + #fx-cg-popover 点击淡出', (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => { throw new Error('offline-test'); };
  t.after(() => { globalThis.fetch = prevFetch; });

  const { doc, $, panel, titlebar } = installHost(t, { vpW: 1440, vpH: 900 });
  panel.getBoundingClientRect = () => ({ left: 100, top: 60, width: 920, height: 780, right: 1020, bottom: 840 });
  const store = new DisposableStore();
  t.after(() => store.dispose());

  // 1) Double closeHdrPopover / closeAllHdrPopovers keeps .is-closing timer alive & cleans up at 205ms
  const plusPop = makeNode('div', { id: 'fx-plus-popover', classes: ['fx-hdr-popover', 'is-open'], doc });
  panel.appendChild(plusPop);
  closeHdrPopover($(plusPop), false);
  assert.equal(plusPop.classList.contains('is-open'), false);
  assert.equal(plusPop.classList.contains('is-closing'), true);
  const firstHdrTimer = plusPop._fxPopCloseTimer;
  assert.ok(firstHdrTimer, 'first closeHdrPopover must schedule close timer');
  closeHdrPopover($(plusPop), false);
  closeAllHdrPopovers(false);
  assert.equal(plusPop._fxPopCloseTimer, firstHdrTimer, 're-entrant close must NOT kill active .is-closing timer');
  assert.equal(plusPop.classList.contains('is-closing'), true);
  t.mock.timers.tick(205);
  assert.equal(plusPop.classList.contains('is-closing'), false);
  assert.equal(plusPop._fxPopCloseTimer, null);

  // 2) Double setPcModePopoverOpen(panel, false) + option click triggering onModeChanged -> closeAllHdrPopovers(false)
  bindPcCompanionControls(store, panel, { onModeChanged: () => closeAllHdrPopovers(false) });
  assert.equal(setPcModePopoverOpen(panel, true, panel.querySelector('#fx-pc-companion-btn')), true);
  const modePop = panel.querySelector('#fx-pc-mode-popover');
  assert.equal(modePop.classList.contains('is-open'), true);
  setPcModePopoverOpen(panel, false, panel.querySelector('#fx-pc-companion-btn'));
  const modeTimer = modePop._fxPopCloseTimer;
  assert.ok(modeTimer);
  assert.equal(modePop.classList.contains('is-closing'), true);
  setPcModePopoverOpen(panel, false, panel.querySelector('#fx-pc-companion-btn'));
  closeAllHdrPopovers(false);
  assert.equal(modePop._fxPopCloseTimer, modeTimer, 're-entrant setPcModePopoverOpen(false) must keep timer alive');
  assert.equal(modePop.classList.contains('is-closing'), true);
  t.mock.timers.tick(205);
  assert.equal(modePop.classList.contains('is-closing'), false);

  // Option click triggers setPcModePopoverOpen(false) then onModeChanged -> closeAllHdrPopovers(false)
  assert.equal(setPcModePopoverOpen(panel, true, panel.querySelector('#fx-pc-companion-btn')), true);
  const modeOpt = modePop.querySelector('[data-val="left"]');
  assert.ok(modeOpt);
  panel.dispatchEvent({ type: 'click', target: modeOpt, stopPropagation() {} });
  assert.equal(modePop.classList.contains('is-open'), false);
  assert.equal(modePop.classList.contains('is-closing'), true);
  assert.ok(modePop._fxPopCloseTimer);
  t.mock.timers.tick(205);
  assert.equal(modePop.classList.contains('is-closing'), false);

  // Sibling popovers: pc-profile-popover, pc-rail-popover, ios-home quick shade
  const profBtn = makeNode('button', { id: 'fx-pc-win-profile', doc });
  const railBtn = makeNode('button', { id: 'fx-rail-menu-btn', doc });
  titlebar.appendChild(profBtn); panel.appendChild(railBtn);
  bindPcProfilePopover(store, panel);
  assert.equal(togglePcProfilePopover(panel), true);
  const profPop = panel.querySelector('#fx-pc-profile-popover');
  closePcProfilePopover(panel, false);
  const profTimer = profPop._fxProfCloseTimer;
  assert.ok(profTimer);
  closePcProfilePopover(panel, false);
  assert.equal(profPop._fxProfCloseTimer, profTimer);
  assert.equal(profPop.classList.contains('is-closing'), true);
  t.mock.timers.tick(200);
  assert.equal(profPop.classList.contains('is-closing'), false);

  assert.equal(togglePcRailPopover(panel), true);
  const railPop = panel.querySelector('#fx-pc-rail-popover');
  closePcRailPopover(panel, false);
  const railTimer = railPop._fxPopCloseTimer;
  assert.ok(railTimer);
  closePcRailPopover(panel, false);
  assert.equal(railPop._fxPopCloseTimer, railTimer);
  assert.equal(railPop.classList.contains('is-closing'), true);
  t.mock.timers.tick(200);
  assert.equal(railPop.classList.contains('is-closing'), false);

  const homeView = makeNode('div', { id: 'fx-view-home', classes: ['fx-view', 'active'], doc });
  const iosRoot = makeNode('div', { classes: ['fx-ios'], doc });
  const iosShade = makeNode('div', { classes: ['ios-shade'], doc });
  iosShade.hidden = true;
  iosRoot.appendChild(iosShade); homeView.appendChild(iosRoot); panel.appendChild(homeView);
  bindIosHome(store, panel, () => {}, () => {}, () => {}, () => {});
  assert.equal(renderIosHome(), true);
  assert.equal(toggleIosQuickControl(true), true);
  assert.equal(iosShade.classList.contains('is-open'), true);
  assert.equal(toggleIosQuickControl(false), true);
  assert.equal(iosShade.classList.contains('is-closing'), true);
  assert.equal(iosShade.hidden, false);
  assert.equal(toggleIosQuickControl(false), true);
  assert.equal(iosShade.classList.contains('is-closing'), true, 're-entrant quick(false) must not snap shade hidden');
  assert.equal(iosShade.hidden, false);
  t.mock.timers.tick(200);
  assert.equal(iosShade.classList.contains('is-closing'), false);
  assert.equal(iosShade.hidden, true);

  // 3) Double closeMentionPopup / closeMomentsMentionPopup / fxCloseEmojiPanel keeps .is-closing alive instead of snapping .hide()
  const mentionEl = makeNode('div', { id: 'fx-mention-panel', classes: ['is-open'], doc });
  const momMentionEl = makeNode('div', { id: 'fx-mom-mention-panel', classes: ['is-open', 'is-below'], doc });
  const emojiEl = makeNode('div', { id: 'fx-emoji-panel', doc });
  const anchorBtn = makeNode('button', { id: 'fx-emoji-toggle', doc });
  emojiEl.style.display = 'none';
  panel.appendChild(mentionEl); panel.appendChild(momMentionEl); panel.appendChild(emojiEl); panel.appendChild(anchorBtn);

  closeMentionPopup(false);
  closeMentionPopup(false);
  assert.equal(mentionEl.classList.contains('is-closing'), true);
  assert.notEqual(mentionEl.style.display, 'none', 'double closeMentionPopup(false) must NOT snap hide()');
  t.mock.timers.tick(195);
  assert.equal(mentionEl.classList.contains('is-closing'), false);
  assert.equal(mentionEl.style.display, 'none');

  closeMomentsMentionPopup(false);
  closeMomentsMentionPopup(false);
  assert.equal(momMentionEl.classList.contains('is-closing'), true);
  assert.equal(momMentionEl.classList.contains('is-below'), true);
  assert.notEqual(momMentionEl.style.display, 'none', 'double closeMomentsMentionPopup(false) must NOT snap hide()');
  t.mock.timers.tick(195);
  assert.equal(momMentionEl.classList.contains('is-closing'), false);
  assert.equal(momMentionEl.style.display, 'none');

  assert.equal(fxOpenAnchoredEmojiPanel(anchorBtn, () => {}), true);
  fxCloseEmojiPanel(false);
  fxCloseEmojiPanel(false);
  assert.equal(emojiEl.classList.contains('is-closing'), true);
  assert.notEqual(emojiEl.style.display, 'none', 'double fxCloseEmojiPanel(false) must NOT snap hide()');
  t.mock.timers.tick(200);
  assert.equal(emojiEl.classList.contains('is-closing'), false);
  assert.equal(emojiEl.style.display, 'none');

  // 4) #cg-check-update and #cg-clear-cache close #fx-cg-popover smoothly via .is-closing
  const cgPop = makeNode('div', { id: 'fx-cg-popover', classes: ['fx-hdr-popover', 'is-open'], doc });
  const cgUpdateBtn = makeNode('button', { id: 'cg-check-update', classes: ['fx-popover-item'], doc });
  const cgClearBtn = makeNode('button', { id: 'cg-clear-cache', classes: ['fx-popover-item'], doc });
  cgPop.appendChild(cgUpdateBtn); cgPop.appendChild(cgClearBtn); panel.appendChild(cgPop);
  bindCgTabEvents(store);

  cgUpdateBtn.dispatchEvent({ type: 'click', target: cgUpdateBtn, stopPropagation() {} });
  assert.equal(cgPop.classList.contains('is-open'), false, '#cg-check-update must close #fx-cg-popover');
  assert.equal(cgPop.classList.contains('is-closing'), true, '#cg-check-update must animate .is-closing fade-out');
  t.mock.timers.tick(205);
  assert.equal(cgPop.classList.contains('is-closing'), false);

  cgPop.classList.add('is-open');
  cgClearBtn.dispatchEvent({ type: 'click', target: cgClearBtn, stopPropagation() {} });
  assert.equal(cgPop.classList.contains('is-open'), false, '#cg-clear-cache must close #fx-cg-popover');
  assert.equal(cgPop.classList.contains('is-closing'), true, '#cg-clear-cache must animate .is-closing fade-out');
  t.mock.timers.tick(205);
  assert.equal(cgPop.classList.contains('is-closing'), false);
});
