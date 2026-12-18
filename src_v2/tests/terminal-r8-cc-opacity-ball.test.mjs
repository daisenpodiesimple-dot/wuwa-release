/**
 * @file tests/terminal-r8-cc-opacity-ball.test.mjs
 * @description Round 8 回归单测：全局控制中心全模式解锁与互斥、统一毛玻璃透明度与 WCAG 对比度、通用设置悬浮球实时预览与核心字号缩放
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DisposableStore } from '../shared/utils/dom.js';
import { uiHooks, uiState } from '../packages/terminal/core/state.js';
import { resetRadioConfigCacheForTest } from '../packages/terminal/core/radio-config.js';
import { computeAppearanceTokens } from '../packages/terminal/ui/shell/appearance-tokens.js';
import { bindIosControlCenter } from '../packages/terminal/ui/shell/ios-control-center.js';
import { buildCcMarkup } from '../packages/terminal/ui/shell/ios-cc-markup.js';
import { clampBallElPosition, getSafeBallBounds, getSafeBallViewport, syncFloatingBallElevation } from '../packages/terminal/ui/shell/ball-preview.js';
import { fxClampBall, initPanelDragAndFloatingBall } from '../packages/terminal/ui/shell-drag-ball.js';
import { executeCloseTerminal } from '../packages/terminal/ui/shell-layout.js';
import { applyPcCompanionSheldDock, setPcModePopoverOpen, syncHomeModeDataset } from '../packages/terminal/ui/shell/pc-companion.js';
import { bindPcRailMenu, togglePcRailPopover } from '../packages/terminal/ui/shell/pc-rail-menu.js';
import { bindPcProfilePopover, togglePcProfilePopover } from '../packages/terminal/ui/shell/pc-profile-popover.js';
import { fitPhonePanel, releasePhoneScreen } from '../packages/terminal/ui/shell/phone-screen.js';
import { bindChatScrollAndInputEvents } from '../packages/terminal/ui/chat-view-scroll.js';
import { syncPanelHeaderHeight, createOverlayScrollbarController } from '../packages/terminal/ui/kit/media.js';
import { startEmojiAnchorTracker, stopEmojiAnchorTracker } from '../packages/terminal/ui/kit/emoji-anchor.js';
import { showToast } from '../packages/terminal/ui/kit/toast.js';
import { renderCgTab } from '../packages/terminal/ui/cg-tab-ui.js';
import { cgState } from '../packages/terminal/core/cg-store.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SRC_V2 = path.resolve(__dirname, '..');
const TERM_UI = path.join(SRC_V2, 'packages/terminal/ui');

function parseRgb(str) {
  const s = String(str || '').trim();
  const hex = s.match(/^#([0-9a-f]{6})$/i);
  if (hex) {
    const n = parseInt(hex[1], 16);
    return [(n >> 16) & 255, (n >> 8) & 255, n & 255, 1];
  }
  const rgba = s.match(/^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)(?:\s*,\s*([\d.]+))?\s*\)$/i);
  assert.ok(rgba, `Cannot parse color: ${str}`);
  return [+rgba[1], +rgba[2], +rgba[3], rgba[4] === undefined ? 1 : +rgba[4]];
}

function blendOver(fg, bg) {
  const a = fg[3];
  return [fg[0] * a + bg[0] * (1 - a), fg[1] * a + bg[1] * (1 - a), fg[2] * a + bg[2] * (1 - a), 1];
}

function relLuminance([r, g, b]) {
  const lin = (c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

function contrastRatio(c1, c2) {
  const [l1, l2] = [relLuminance(c1), relLuminance(c2)];
  return (Math.max(l1, l2) + 0.05) / (Math.min(l1, l2) + 0.05);
}

function makeMockEl(tag, init = {}) {
  const cls = new Set(init.classes || []);
  const attrs = new Map(Object.entries(init.attrs || {}));
  if (init.id) attrs.set('id', init.id);
  const listeners = new Map();
  const props = new Map();
  const el = {
    nodeType: 1,
    tagName: tag.toUpperCase(),
    id: init.id || '',
    hidden: Boolean(init.hidden),
    inert: false,
    textContent: init.text || '',
    innerHTML: '',
    dataset: { ...(init.dataset || {}) },
    parentNode: null,
    get parentElement() { return this.parentNode; },
    children: [],
    offsetWidth: init.offsetWidth ?? 52,
    offsetHeight: init.offsetHeight ?? init.offsetWidth ?? 52,
    ownerDocument: init.doc || null,
    style: {
      display: init.display || '',
      zIndex: '',
      left: init.left ?? '20px',
      top: init.top ?? '80px',
      right: init.right ?? '',
      bottom: init.bottom ?? '',
      transform: init.transform ?? '',
      setProperty: (k, v) => props.set(k, String(v)),
      getPropertyValue: (k) => props.get(k) || '',
      removeProperty: (k) => props.delete(k),
    },
    classList: {
      add: (...xs) => xs.forEach((x) => cls.add(x)),
      remove: (...xs) => xs.forEach((x) => cls.delete(x)),
      toggle: (x, f) => (f === undefined ? (cls.has(x) ? (cls.delete(x), false) : (cls.add(x), true)) : (f ? (cls.add(x), true) : (cls.delete(x), false))),
      contains: (x) => cls.has(x),
    },
    setAttribute: (k, v) => { attrs.set(k, String(v)); if (k === 'id') el.id = String(v); },
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    removeAttribute: (k) => attrs.delete(k),
    hasAttribute: (k) => attrs.has(k),
    addEventListener: (t, fn) => { if (!listeners.has(t)) listeners.set(t, new Set()); listeners.get(t).add(fn); },
    removeEventListener: (t, fn) => listeners.get(t)?.delete(fn),
    emit(t, ev = {}) {
      const e = { type: t, target: el, stopPropagation() {}, preventDefault() {}, stopImmediatePropagation() {}, ...ev };
      for (const fn of [...(listeners.get(t) || [])]) fn(e);
      return e;
    },
    click() { this.emit('click', { target: this }); },
    appendChild(child) {
      if (child.parentNode && child.parentNode !== this) {
        const idx = child.parentNode.children.indexOf(child);
        if (idx >= 0) child.parentNode.children.splice(idx, 1);
      }
      child.parentNode = this;
      if (!this.children.includes(child)) this.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (child.parentNode) {
        const old = child.parentNode.children.indexOf(child);
        if (old >= 0) child.parentNode.children.splice(old, 1);
      }
      child.parentNode = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child); else this.children.push(child);
      return child;
    },
    after(node) { this.parentNode?.appendChild?.(node); },
    remove() {
      if (!this.parentNode) return;
      const i = this.parentNode.children.indexOf(this);
      if (i >= 0) this.parentNode.children.splice(i, 1);
      this.parentNode = null;
    },
    contains(other) {
      let cur = other;
      while (cur) { if (cur === this) return true; cur = cur.parentNode; }
      return false;
    },
    matches(sel) {
      if (sel.includes(':not(script')) return true;
      return sel.split(',').map((s) => s.trim()).some((part) => {
        if (part.includes(' ')) {
          const segs = part.split(/\s+/);
          if (!el.matches(segs[segs.length - 1])) return false;
          let cur = el.parentNode;
          for (let i = segs.length - 2; i >= 0; i--) {
            while (cur && !cur.matches?.(segs[i])) cur = cur.parentNode;
            if (!cur) return false;
            cur = cur.parentNode;
          }
          return true;
        }
        if (part === '[data-cc]') return attrs.has('data-cc');
        if (part === '[data-cc-slider]') return attrs.has('data-cc-slider');
        if (part === '[data-cc-slider-tap]') return attrs.has('data-cc-slider-tap');
        if (part === '[data-ios="close"]') return attrs.get('data-ios') === 'close';
        if (part === '#fx-backdrop') return el.id === 'fx-backdrop';
        if (part === '.fx-hdr-popover.is-open') return cls.has('fx-hdr-popover') && cls.has('is-open');
        if (part.startsWith('#')) {
          const [idPart, ...clsParts] = part.slice(1).split('.');
          return el.id === idPart && clsParts.every((c) => cls.has(c));
        }
        if (part.startsWith('.')) return cls.has(part.slice(1));
        const attrM = part.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        if (attrM) return attrM[2] === undefined ? attrs.has(attrM[1]) : attrs.get(attrM[1]) === attrM[2];
        return false;
      });
    },
    closest(sel) {
      let cur = this;
      while (cur) { if (cur.matches?.(sel)) return cur; cur = cur.parentNode; }
      return null;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => { for (const c of n.children || []) { if (c.matches?.(sel)) out.push(c); walk(c); } };
      walk(this);
      return out;
    },
    getBoundingClientRect: () => ({ left: 0, top: 0, right: 360, bottom: 200, width: 360, height: 200 }),
  };
  return el;
}

test('1. 控制中心全模式解锁（经典布局动态切换/4字标签/返回主页与终端设置对称行）+ PC Popover 双向互斥 + 透明度拖动透视', (t) => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevPlayer = uiHooks.homePlayer;
  const prevSwitch = uiHooks.switchHomeMode;
  const prevCloseCc = uiHooks.closeControlCenter;
  const prevCloseRadio = uiHooks.closeRadioIfOpen;
  resetRadioConfigCacheForTest();

  const docListeners = new Map();
  const body = makeMockEl('body');
  const backdrop = makeMockEl('div', { id: 'fx-backdrop' });
  const panel = makeMockEl('div', {
    id: 'fx-main-panel',
    classes: ['fx-phone', 'fx-desktop', 'fx-pc-wide', 'fx-pc-classic', 'fx-classic'],
    dataset: { theme: 'light', homeMode: 'classic', desktopHome: 'classic', phoneHome: 'classic' },
    display: 'flex',
  });
  const doc = {
    body,
    documentElement: makeMockEl('html'),
    head: makeMockEl('head'),
    createElement: (tag) => makeMockEl(tag, { doc }),
    getElementById: (id) => (id === 'fx-backdrop' ? backdrop : id === 'fx-main-panel' ? panel : backdrop.querySelector(`#${id}`) || body.querySelector(`#${id}`)),
    addEventListener: (ev, fn) => { if (!docListeners.has(ev)) docListeners.set(ev, new Set()); docListeners.get(ev).add(fn); },
    removeEventListener: (ev, fn) => docListeners.get(ev)?.delete(fn),
    emit(ev, payload) { for (const fn of [...(docListeners.get(ev) || [])]) fn({ stopPropagation() {}, preventDefault() {}, ...payload }); },
  };
  body.ownerDocument = backdrop.ownerDocument = panel.ownerDocument = doc;
  const win = {
    innerWidth: 1440, innerHeight: 900, document: doc,
    matchMedia: () => ({ matches: false }),
    getVariables: () => ({ fx_global_config: { panel_opacity: 100, ui_font_size: 13, proactive_notify: true } }),
    insertOrAssignVariables: async () => {},
  };
  doc.defaultView = win;
  globalThis.window = win;
  globalThis.document = doc;
  body.appendChild(backdrop);
  backdrop.appendChild(panel);

  const winRight = makeMockEl('div', { id: 'fx-pc-win-right', doc });
  const compBtn = makeMockEl('button', { id: 'fx-pc-companion-btn', doc });
  winRight.appendChild(compBtn);
  const rail = makeMockEl('nav', { id: 'fx-pc-rail', doc });
  const shade = makeMockEl('div', { id: 'fx-ios-cc-shade', classes: ['ios-shade'], hidden: true, doc });
  const quick = makeMockEl('section', { classes: ['ios-quick'], doc });
  const editBtn = makeMockEl('button', { attrs: { 'data-cc': 'edit' }, hidden: true, doc });
  const modeBtn = makeMockEl('button', { attrs: { 'data-cc': 'to-classic' }, doc });
  const modeLbl = makeMockEl('b', { attrs: { 'data-cc-lbl': 'home-mode' }, text: '切经典布局', doc });
  modeBtn.appendChild(modeLbl);
  const settingsBtn = makeMockEl('button', { classes: ['cc-span4'], attrs: { 'data-cc': 'settings' }, doc });
  const homeBtn = makeMockEl('button', { classes: ['cc-span2'], attrs: { 'data-cc': 'home' }, hidden: true, doc });
  const opSlider = makeMockEl('div', { attrs: { 'data-cc-slider': 'opacity' }, doc });
  const opVal = makeMockEl('span', { attrs: { 'data-cc-val': 'opacity' }, text: '100%', doc });
  opSlider.appendChild(opVal);
  const radioBar = makeMockEl('div', { classes: ['cc-radio-bar'], hidden: true, doc });
  for (const n of [editBtn, modeBtn, settingsBtn, homeBtn, opSlider, radioBar]) quick.appendChild(n);
  shade.appendChild(quick);
  const homeView = makeMockEl('div', { id: 'fx-view-home', classes: ['fx-view'], doc });
  const radioView = makeMockEl('div', { id: 'fx-view-radio', classes: ['fx-view'], doc });
  const genView = makeMockEl('div', { id: 'fx-view-set-general', classes: ['fx-view'], doc });
  const pcSetNav = makeMockEl('nav', { id: 'fx-pc-settings-nav', doc });
  let pcSetGenClicks = 0, meOpenGenClicks = 0, radioClosedModes = [], goHomeCount = 0;
  const pcSetGenBtn = makeMockEl('button', { attrs: { 'data-pc-set': 'set-general' }, doc });
  pcSetGenBtn.click = () => { pcSetGenClicks += 1; };
  pcSetNav.appendChild(pcSetGenBtn);
  const meOpenGenBtn = makeMockEl('button', { id: 'fx-me-open-general', doc });
  meOpenGenBtn.click = () => { meOpenGenClicks += 1; };
  panel.appendChild(winRight); panel.appendChild(rail); panel.appendChild(homeView); panel.appendChild(radioView); panel.appendChild(genView); panel.appendChild(pcSetNav); panel.appendChild(meOpenGenBtn); panel.appendChild(shade);

  let switchedTo = null;
  uiHooks.switchHomeMode = (m) => { switchedTo = m; };
  uiHooks.homePlayer = () => ({ track: { title: '汐海回响' }, cover: '', playing: false, volume: 0.7 });
  uiHooks.closeRadioIfOpen = (mode) => { radioClosedModes.push(mode); radioView.classList.remove('active'); panel.removeAttribute('data-radio-open'); };

  const store = new DisposableStore();
  t.after(() => {
    store.dispose();
    uiHooks.homePlayer = prevPlayer;
    uiHooks.switchHomeMode = prevSwitch;
    uiHooks.closeControlCenter = prevCloseCc;
    uiHooks.closeRadioIfOpen = prevCloseRadio;
    resetRadioConfigCacheForTest();
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  });

  // Markup contains exact 4-char labels, 切经典布局, 返回主页, 终端设置, and zero 检查更新 / 经典桌面
  const ccHtml = buildCcMarkup();
  assert.match(ccHtml, /data-cc-lbl="home-mode">切经典布局<\/b>/);
  for (const lbl of ['深色模式', '消息勿扰', '自动配乐', '剧情检查', '返回主页', '终端设置']) {
    assert.ok(ccHtml.includes(lbl), `buildCcMarkup must contain ${lbl}`);
  }
  assert.match(ccHtml, /class="cc-tile cc-span4 cc-row-compact" data-cc="settings"/);
  assert.match(ccHtml, /class="cc-tile cc-span2 cc-row-compact" data-cc="home" hidden/);
  assert.doesNotMatch(ccHtml, /检查更新|data-cc="update"|经典桌面/);
  // R22-B: 底部双按钮 DOM/Tab 顺序为「终端设置」在左、「返回主页」在右（右手拇指顺手点击），不依赖 CSS order 或 [style*=]
  const classicIdx = ccHtml.indexOf('data-cc="to-classic"');
  const settingsIdx = ccHtml.indexOf('data-cc="settings"');
  const homeIdx = ccHtml.indexOf('data-cc="home"');
  const radioBarIdx = ccHtml.indexOf('class="cc-radio-bar');
  assert.ok(classicIdx > 0 && settingsIdx > classicIdx && homeIdx > settingsIdx && radioBarIdx > homeIdx,
    'DOM & Tab order must be to-classic -> settings (left) -> home (right) -> radio-bar');
  const ccCss = fs.readFileSync(path.join(TERM_UI, 'styles/ios-control-center.css'), 'utf8');
  assert.doesNotMatch(ccCss, /\[style\*=/i, 'ios-control-center.css must not use [style*=] selectors');
  assert.doesNotMatch(ccCss, /\border\s*:/, 'Bottom action row order must be native DOM order, not CSS order');
  assert.match(ccCss, /\.ios-shade\[hidden\],\s*#fx-main-panel\s+\.ios-shade\s+\[hidden\]\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(ccCss, /\.cc-span2\s*\{\s*grid-column:\s*span 2;\s*\}/);
  assert.match(ccCss, /\.cc-span4\s*\{\s*grid-column:\s*span 4;\s*\}/);

  const isIosActive = () => panel.dataset.homeMode === 'ios' && !panel.classList.contains('fx-classic');
  const ctrl = bindIosControlCenter(store, panel, { isIosActive, onGoHome: () => { goHomeCount += 1; } });
  assert.equal(typeof uiHooks.closeControlCenter, 'function');

  // Classic Layout: CC opens freely, [编辑] & [返回主页] hidden, [终端设置] spans 4 cols, radioBar visible, label = '切手机桌面'
  assert.equal(ctrl.open(), true);
  assert.equal(shade.classList.contains('is-open'), true);
  assert.equal(editBtn.hidden, true, 'Classic mode must hide [编辑]');
  assert.equal(homeBtn.hidden, true, 'Classic layout must hide [返回主页]');
  assert.equal(settingsBtn.classList.contains('cc-span4'), true);
  assert.equal(settingsBtn.classList.contains('cc-span2'), false);
  assert.equal(radioBar.hidden, false, 'Classic mode must show radio bar when track exists');
  assert.equal(modeLbl.textContent, '切手机桌面');

  // Phone Desktop Home / Sub-view / Radio symmetry + settings & home actions
  panel.classList.remove('fx-classic', 'fx-pc-classic');
  panel.dataset.homeMode = 'ios';
  homeView.classList.add('active');
  ctrl.sync();
  assert.equal(modeLbl.textContent, '切经典布局');
  assert.equal(homeBtn.hidden, true, 'Phone Home must hide [返回主页]');
  assert.equal(settingsBtn.classList.contains('cc-span4'), true);
  assert.equal(settingsBtn.classList.contains('cc-span2'), false);

  // Radio fullscreen over Phone Home -> [返回主页] + [终端设置] form 2+2 row; clicking settings closes Radio first
  radioView.classList.add('active');
  ctrl.sync();
  assert.equal(homeBtn.hidden, false, 'Radio over Phone Home must show [返回主页]');
  assert.equal(settingsBtn.classList.contains('cc-span2'), true);
  assert.equal(settingsBtn.classList.contains('cc-span4'), false);
  shade.emit('click', { target: settingsBtn });
  assert.deepEqual(radioClosedModes, ['immediate']);
  assert.equal(meOpenGenClicks, 1);

  // Phone Sub-view (Home inactive) -> 2+2 row; already on #fx-view-set-general.active is a clean no-op
  homeView.classList.remove('active');
  genView.classList.add('active');
  assert.equal(ctrl.open(), true);
  assert.equal(homeBtn.hidden, false, 'Phone sub-view must show [返回主页]');
  assert.equal(settingsBtn.classList.contains('cc-span2'), true);
  shade.emit('click', { target: settingsBtn });
  assert.equal(meOpenGenClicks, 1, 'Already on #fx-view-set-general.active must not re-navigate');
  assert.equal(shade.classList.contains('is-open'), false);

  // PC Settings Split on another category -> clicks #fx-pc-settings-nav [data-pc-set="set-general"]
  genView.classList.remove('active');
  panel.classList.add('fx-pc-settings-split');
  assert.equal(ctrl.open(), true);
  shade.emit('click', { target: settingsBtn });
  assert.equal(pcSetGenClicks, 1);
  assert.equal(meOpenGenClicks, 1);
  panel.classList.remove('fx-pc-settings-split');

  // Clicking [返回主页] invokes onGoHome & closes CC
  assert.equal(ctrl.open(), true);
  shade.emit('click', { target: homeBtn });
  assert.equal(goHomeCount, 1);
  assert.equal(shade.hidden, true);

  // Restore Classic Layout for remaining assertions
  panel.classList.add('fx-classic', 'fx-pc-classic');
  panel.dataset.homeMode = 'classic';
  assert.equal(ctrl.open(), true);

  // Opacity slider drag adds/removes .is-dragging-opacity & updates live readout even across sync()
  shade.emit('pointerdown', { button: 0, pointerId: 7, clientX: 20, clientY: 140, target: opSlider });
  assert.equal(shade.classList.contains('is-dragging-opacity'), true);
  doc.emit('pointermove', { pointerId: 7, clientX: 20, clientY: 144 });
  assert.equal(opVal.textContent, '64%', 'Live drag must update opacity readout immediately');
  assert.equal(opSlider.getAttribute('aria-valuenow'), '64');
  assert.equal(opSlider.style.getPropertyValue('--cc-pct'), '28%');
  ctrl.sync();
  assert.equal(opVal.textContent, '64%', 'Mid-drag sync() must not reset live opacity readout to 100%');
  doc.emit('pointerup', { pointerId: 7, clientX: 20, clientY: 144 });
  assert.equal(shade.classList.contains('is-dragging-opacity'), false);

  // syncHomeModeDataset avoids redundant DOM attribute writes when unchanged
  let homeModeWrites = 0;
  let curHomeMode = 'classic';
  const trackedPanel = {
    dataset: {
      phoneHome: 'classic',
      desktopHome: 'classic',
      get homeMode() { return curHomeMode; },
      set homeMode(v) { homeModeWrites += 1; curHomeMode = v; },
    },
  };
  assert.equal(syncHomeModeDataset(trackedPanel, true), 'classic');
  assert.equal(homeModeWrites, 0, 'syncHomeModeDataset must not rewrite unchanged data-home-mode');

  // PC 1st-click mutual exclusion: Rail/Profile outside-click capture closes popover WITHOUT swallowing #fx-pc-cc-btn
  const railMenuBtn = makeMockEl('button', { id: 'fx-rail-menu-btn', doc });
  const profBtn = makeMockEl('button', { id: 'fx-pc-win-profile', doc });
  rail.appendChild(railMenuBtn);
  panel.appendChild(profBtn);
  bindPcRailMenu(store, panel);
  bindPcProfilePopover(store, panel);
  const pcCcBtn = panel.querySelector('#fx-pc-cc-btn');
  assert.ok(pcCcBtn, '#fx-pc-cc-btn must be mounted');

  assert.equal(togglePcRailPopover(panel), true);
  assert.equal(shade.classList.contains('is-open'), false, 'Rail popover must close CC');
  let railClickStopped = false;
  doc.emit('click', { target: pcCcBtn, stopPropagation() { railClickStopped = true; }, stopImmediatePropagation() { railClickStopped = true; } });
  assert.equal(railClickStopped, false, 'Rail outside-click capture must NOT swallow #fx-pc-cc-btn click');
  assert.equal(panel.querySelector('#fx-pc-rail-popover')?.classList.contains('is-open'), false);
  pcCcBtn.click();
  assert.equal(shade.classList.contains('is-open'), true, '1st click on #fx-pc-cc-btn opens CC immediately');

  // CC open: background content is locked (like header popover); clicking background/rail closes CC AND swallows event
  let ccBgStopped = false;
  assert.equal(panel.classList.contains('fx-cc-panel-open'), true, 'CC open must mark #fx-main-panel.fx-cc-panel-open');
  doc.emit('click', { target: railMenuBtn, stopPropagation() { ccBgStopped = true; } });
  assert.equal(ccBgStopped, true, 'CC outside-click inside panel must swallow background click');
  assert.equal(shade.classList.contains('is-open'), false, 'CC must close when clicking outside card');
  assert.equal(panel.classList.contains('fx-cc-panel-open'), false, 'CC close must immediately clear fx-cc-panel-open');

  assert.equal(setPcModePopoverOpen(panel, true), true);
  assert.equal(shade.classList.contains('is-open'), false, 'Mode popover must close CC');
  assert.equal(ctrl.open(), true);
  assert.equal(panel.querySelector('#fx-pc-mode-popover')?.classList.contains('is-open'), false, 'CC must close Mode popover');

  assert.equal(togglePcProfilePopover(panel), true);
  assert.equal(shade.classList.contains('is-open'), false, 'Profile popover must close CC');
  let profClickStopped = false;
  doc.emit('click', { target: pcCcBtn, stopPropagation() { profClickStopped = true; }, stopImmediatePropagation() { profClickStopped = true; } });
  assert.equal(profClickStopped, false, 'Profile outside-click capture must NOT swallow #fx-pc-cc-btn click');
  assert.equal(panel.querySelector('#fx-pc-profile-popover')?.classList.contains('is-open'), false);
  pcCcBtn.click();
  assert.equal(shade.classList.contains('is-open'), true, '1st click from Profile popover opens CC immediately');

  // Classic mode toggle switches to 'ios'
  shade.emit('click', { target: modeBtn });
  assert.equal(switchedTo, 'ios');
  assert.equal(shade.hidden, true);
});

test('2. computeAppearanceTokens()：5 级统一表面、100% 零侵入与 50%/75% 明暗双态 WCAG >= 4.5:1 对比度', () => {
  const opaqueLight = computeAppearanceTokens({ panelOpacity: 100, uiFontSize: 13, panelHeightVh: 90, isDark: false });
  assert.equal(opaqueLight.translucent, false);
  assert.equal(opaqueLight.backdropFilter, 'none');
  assert.equal(opaqueLight.vars['--fx-bg'], '#f5f6fa');
  assert.equal(opaqueLight.vars['--fx-rail-bg'], '#ededed');
  assert.equal(opaqueLight.vars['--fx-text'], '#333333');
  assert.equal(opaqueLight.vars['--fx-wall-alpha'], '1');

  const opaqueDark = computeAppearanceTokens({ panelOpacity: 100, uiFontSize: 16, panelHeightVh: 85, isDark: true });
  assert.equal(opaqueDark.translucent, false);
  assert.equal(opaqueDark.vars['--fx-bg'], '#1e2026');
  assert.equal(opaqueDark.vars['--fx-rail-bg'], '#1e2025');
  assert.equal(opaqueDark.vars['--fx-font-size'], '16px');
  assert.equal(opaqueDark.vars['--fx-font-scale'], (16 / 13).toFixed(4));

  const darkTavernHost = [20, 22, 26, 1];
  for (const pct of [50, 75]) {
    const light = computeAppearanceTokens({ panelOpacity: pct, uiFontSize: 13, panelHeightVh: 90, isDark: false });
    assert.equal(light.translucent, true);
    assert.match(light.backdropFilter, /blur\(22px\)/);
    assert.equal(light.vars['--fx-radio-bg'], 'transparent');
    const lightPanelComposite = blendOver(parseRgb(light.vars['--fx-bg']), darkTavernHost);
    for (const key of ['--fx-text', '--fx-text-sub', '--fx-time', '--fx-text-muted']) {
      const cr = contrastRatio(parseRgb(light.vars[key]), lightPanelComposite);
      assert.ok(cr >= 4.5, `Light ${pct}% ${key} (${light.vars[key]}) contrast ${cr.toFixed(2)} < 4.5`);
    }

    const dark = computeAppearanceTokens({ panelOpacity: pct, uiFontSize: 13, panelHeightVh: 90, isDark: true });
    assert.equal(dark.translucent, true);
    assert.match(dark.backdropFilter, /brightness\(0\.88\)/);
    const darkPanelComposite = blendOver(parseRgb(dark.vars['--fx-bg']), darkTavernHost);
    for (const key of ['--fx-text', '--fx-text-sub', '--fx-time', '--fx-text-muted']) {
      const cr = contrastRatio(parseRgb(dark.vars[key]), darkPanelComposite);
      assert.ok(cr >= 4.5, `Dark ${pct}% ${key} (${dark.vars[key]}) contrast ${cr.toFixed(2)} < 4.5`);
    }
  }
});

test('3. region-immersive.css 零不透明天幕断层 & translucent-glass.css 全视图覆盖且零 backdrop-filter 过渡', () => {
  const regCss = fs.readFileSync(path.join(TERM_UI, 'styles/region-immersive.css'), 'utf8');
  const atmoSection = regCss.slice(regCss.indexOf('.fx-frm-atmo-all'));
  assert.doesNotMatch(atmoSection, /var\(--fx-bg\)/, 'Atmo gradients must end in transparent, never var(--fx-bg)');
  assert.doesNotMatch(atmoSection, /#[0-9a-f]{3,8}\b/i, 'Atmo gradients must contain zero opaque hex stops');
  assert.equal((atmoSection.match(/transparent\s+100%/g) || []).length, 10, 'All 10 .fx-frm-atmo-* gradients must fade to transparent 100%');

  const glassCss = fs.readFileSync(path.join(TERM_UI, 'styles/translucent-glass.css'), 'utf8');
  assert.doesNotMatch(glassCss, /transition\s*:[^;{}]*backdrop-filter/i, 'Zero backdrop-filter transition allowed');
  for (const sel of [
    '#fx-backdrop.fx-pc-scrim.fx-backdrop-translucent',
    '#fx-backdrop.fx-screen.fx-backdrop-translucent',
    '#fx-view-list', '#fx-view-forum', '#fx-view-bounty', '#fx-view-moments',
    '#fx-view-oracle', '.fx-wallet-scroll', '#fx-pc-info-drawer', '.fx-me-profile',
    '--cg-card: var(--fx-list-item-bg)', '--frm-sheet-grad: transparent',
    '--fx-ora-sub: transparent', '--fx-mom-card-bg: transparent',
    '::placeholder', 'opacity: 0.94',
  ]) {
    assert.ok(glassCss.includes(sel), `translucent-glass.css missing required selector/token: ${sel}`);
  }
});

test('4. 通用设置终端悬浮球实时预览：PC 伴随协同 + 手机全屏 Top Layer 迁入与 releasePhoneScreen 安全迁回', (t) => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevBall = uiState.floatingBall;
  const prevOverlay = uiState.activeOverlayView;

  let isMobile = false;
  const body = makeMockEl('body');
  const backdrop = makeMockEl('div', { id: 'fx-backdrop' });
  const panel = makeMockEl('div', { id: 'fx-main-panel', display: 'flex' });
  const ball = makeMockEl('div', { id: 'fx-floating-ball', left: '9999px', top: '9999px' });
  const doc = {
    body,
    documentElement: makeMockEl('html'),
    head: makeMockEl('head'),
    createElement: (tag) => makeMockEl(tag, { doc }),
    getElementById: (id) => (id === 'fx-backdrop' ? backdrop : id === 'fx-main-panel' ? panel : id === 'fx-floating-ball' ? ball : null),
  };
  body.ownerDocument = backdrop.ownerDocument = panel.ownerDocument = ball.ownerDocument = doc;
  const win = {
    innerWidth: 1440, innerHeight: 900, document: doc,
    matchMedia: () => ({ matches: isMobile }),
    getComputedStyle: () => ({ paddingLeft: '0', paddingTop: '0', paddingRight: '0', paddingBottom: '0' }),
    navigator: { userActivation: { isActive: false } },
  };
  doc.defaultView = win;
  globalThis.window = win;
  globalThis.document = doc;
  body.appendChild(backdrop);
  backdrop.appendChild(panel);
  body.appendChild(ball);
  uiState.floatingBall = [ball];

  t.after(() => {
    releasePhoneScreen(panel);
    uiState.floatingBall = prevBall;
    uiState.activeOverlayView = prevOverlay;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  });

  // PC mode: open set-general -> ball elevated to 10020 & companion hide exempted
  uiState.activeOverlayView = 'set-general';
  ball.classList.add('fx-ball-hidden-companion');
  assert.equal(syncFloatingBallElevation(true), true);
  assert.equal(ball.classList.contains('fx-ball-elevated'), true);
  assert.equal(ball.classList.contains('fx-ball-hidden-companion'), false);
  assert.equal(ball.style.zIndex, '10020');
  assert.equal(parseFloat(ball.style.left) <= 1440 - 52, true, 'elevated ball must clamp inside viewport');
  applyPcCompanionSheldDock(panel, { vpW: 1440 });
  assert.equal(ball.classList.contains('fx-ball-hidden-companion'), false, 'PC companion dock must exempt set-general');

  // Leave set-general -> ball drops to 9999 & re-hides while PC panel visible
  uiState.activeOverlayView = null;
  assert.equal(syncFloatingBallElevation(false), false);
  assert.equal(ball.classList.contains('fx-ball-elevated'), false);
  assert.equal(ball.style.zIndex, '9999');
  assert.equal(ball.classList.contains('fx-ball-hidden-companion'), true);

  // Mobile fullscreen (.fx-screen): ball hides outside General Settings, migrates into #fx-backdrop in General Settings
  isMobile = true;
  win.innerWidth = 390; win.innerHeight = 844;
  fitPhonePanel(panel, false);
  assert.equal(backdrop.classList.contains('fx-screen'), true);
  assert.equal(ball.inert, true, 'regular ball outside fullscreen is inert before set-general');
  assert.equal(ball.classList.contains('fx-ball-hidden-screen'), true, 'ball must hide while mobile .fx-screen is active outside General Settings');

  uiState.activeOverlayView = 'set-general';
  assert.equal(syncFloatingBallElevation(true), true);
  assert.equal(ball.parentNode, backdrop, 'ball must migrate into #fx-backdrop in fullscreen');
  assert.equal(ball.inert, false);
  assert.equal(ball.classList.contains('fx-ball-hidden-screen'), false, 'elevated ball in General Settings must stay visible');
  assert.equal(ball.style.zIndex, '2147483647');

  // Leaving General Settings while still in mobile .fx-screen re-hides the ball
  uiState.activeOverlayView = null;
  assert.equal(syncFloatingBallElevation(false), false);
  assert.equal(ball.parentNode, body);
  assert.equal(ball.classList.contains('fx-ball-hidden-screen'), true, 'ball must re-hide when leaving General Settings on mobile');

  // Re-elevate and verify releasePhoneScreen safely restores ball to doc.body & removes screen hide
  assert.equal(syncFloatingBallElevation(true), true);
  releasePhoneScreen(panel);
  assert.equal(ball.parentNode, body, 'releasePhoneScreen must restore ball to doc.body');
  assert.equal(ball.classList.contains('fx-ball-hidden-screen'), false, 'releasePhoneScreen must restore ball visibility');
});

test('6. Round 8 Polish 回归：移动端毛玻璃/防压扁/拉条/浅色50%对比度与20px大字防裁切契约', () => {
  const cgCss = fs.readFileSync(path.join(TERM_UI, 'styles/cg-gallery.css'), 'utf8');
  assert.match(cgCss, /\.cg-char-row\s*\{[^}]*flex-shrink:\s*0;/, '.cg-char-row must have flex-shrink: 0');
  assert.match(cgCss, /\.cg-sep-tag\s*\{[^}]*calc\(9px \* var\(--fx-font-scale-tight,\s*1\)\)/, '.cg-sep-tag must scale');

  const shellCss = fs.readFileSync(path.join(TERM_UI, 'styles/shell-chat.css'), 'utf8');
  assert.match(shellCss, /#fx-main-panel:not\(\.fx-is-translucent\)\s*\{\s*backdrop-filter:\s*none !important;/);
  assert.match(shellCss, /#fx-floating-ball\.fx-ball-hidden-screen:not\(\.fx-ball-elevated\)/);
  assert.match(shellCss, /\.fx-banner-stop-btn\s*\{[^}]*white-space:\s*nowrap;[^}]*flex-shrink:\s*0;/);

  const glassCss = fs.readFileSync(path.join(TERM_UI, 'styles/translucent-glass.css'), 'utf8');
  assert.match(glassCss, /@media\s*\(hover:\s*none\)\s*and\s*\(pointer:\s*coarse\)[\s\S]*#fx-main-panel\.fx-is-translucent[\s\S]*blur\(18px\)/);
  assert.match(glassCss, /#fx-main-panel\.fx-is-translucent:not\(\[data-theme="dark"\]\)\s+\.cg-item\.locked/);
  assert.match(glassCss, /#fx-main-panel\.fx-is-translucent:not\(\[data-theme="dark"\]\)\s+\.cg-contrib-name[\s\S]*#0a2458/);
  assert.match(glassCss, /#fx-main-panel\.fx-is-translucent:not\(\[data-theme="dark"\]\)\s+#fx-view-radio\s+#amBottomNav/);
  assert.match(glassCss, /#fx-main-panel\.fx-is-translucent:not\(\[data-theme="dark"\]\)\s+\.fx-wallet-filter-pill\.is-active/);
  assert.match(glassCss, /#fx-main-panel\.fx-is-translucent:not\(\[data-theme="dark"\]\)\s+#fx-view-bounty[\s\S]*--bty-accent:\s*#5c2d02/);
  assert.match(glassCss, /#fx-main-panel\.fx-is-translucent:not\(\[data-theme="dark"\]\)\.fx-pc-classic\s+#fx-pc-rail/);

  // Verify numeric WCAG >= 4.5:1 for the Light 50% contrast fixes
  assert.ok(contrastRatio(parseRgb('#0a2458'), [144, 147, 152, 1]) >= 4.5, 'CG contributor navy must be >= 4.5:1 on 50% light panel');
  assert.ok(contrastRatio(parseRgb('#5c2d02'), [193, 195, 197, 1]) >= 6.0, 'Bounty bronze-amber must be >= 6.0:1 on 50% light card');
  assert.ok(contrastRatio(parseRgb('#ffffff'), parseRgb('#1d5fc4')) >= 5.0, 'Wallet active blue pill must be >= 5.0:1');
  assert.ok(contrastRatio(parseRgb('#ffffff'), parseRgb('#c81e3a')) >= 5.0, 'Radio active red item must be >= 5.0:1');
  assert.ok(contrastRatio(parseRgb('#1e293b'), [170, 173, 179, 1]) >= 5.5, 'Rail icon ink must be >= 5.5:1 on 50% light rail');

  const ccCss = fs.readFileSync(path.join(TERM_UI, 'styles/ios-control-center.css'), 'utf8');
  assert.match(ccCss, /:is\(\.fx-statusbar,\s*\.fx-ios-control\)\s*\{\s*touch-action:\s*none;\s*\}/);
  assert.doesNotMatch(ccCss, /\.ios-shade\.is-open\s*\{\s*pointer-events:\s*none;\s*\}/, 'PC .ios-shade.is-open must NOT set pointer-events: none (prevents background hover/click leaks)');
  assert.match(ccCss, /#fx-main-panel\.fx-cc-panel-open\s*>\s*:not\(\.ios-shade\):not\(#fx-toast\):not\(#fx-unauth-mask\)\s*\{\s*pointer-events:\s*none\s*!important;\s*\}/);
  assert.match(ccCss, /#fx-main-panel\.fx-pc-wide\s+\.ios-shade\.is-dragging-opacity[\s\S]*backdrop-filter:\s*none;/);

  const iosHomeCss = fs.readFileSync(path.join(TERM_UI, 'styles/ios-home.css'), 'utf8');
  assert.match(iosHomeCss, /\.ios-clock\s+\.ios-date\s*\{[^}]*max-width:\s*100%;[^}]*overflow:\s*hidden;\s*text-overflow:\s*ellipsis;\s*white-space:\s*nowrap;/);
  assert.match(iosHomeCss, /\.ios-album\s*\{[^}]*calc\(46px \/ var\(--fx-font-scale-tight,\s*1\)\)/);

  const deskCss = fs.readFileSync(path.join(TERM_UI, 'styles/desktop-chat.css'), 'utf8');
  assert.match(deskCss, /\.fx-pc-win-btn#fx-pc-companion-btn\s*\{[^}]*white-space:\s*nowrap;\s*flex-shrink:\s*0;/);
  assert.match(deskCss, /\.fx-split\s+#fx-list-search-bar,\s*\.fx-split\s+\.fx-header-main\s*\{[^}]*min-height:\s*calc\(56px \* var\(--fx-font-scale-tight,\s*1\)\);\s*height:\s*auto;/);

  const btyCss = fs.readFileSync(path.join(TERM_UI, 'styles/bounty.css'), 'utf8');
  assert.match(btyCss, /\.fx-bty-seg-btn:where\([^)]*\)\s*\{[^}]*padding:\s*6px 4px;/);

  const modCss = fs.readFileSync(path.join(TERM_UI, 'styles/modals-settings.css'), 'utf8');
  assert.match(modCss, /#fx-img-progress\s*\{[^}]*position:\s*absolute;[^}]*min-height:\s*26px;\s*height:\s*auto;/);
  assert.match(modCss, /\.fx-banner-stop-btn\s*\{[^}]*white-space:\s*nowrap;\s*flex-shrink:\s*0;/);
});

test('5. 共享字号缩放令牌、门户传播与全文件严守行上限 & 零内联事件红线', () => {
  const tokensCss = fs.readFileSync(path.join(TERM_UI, 'styles/tokens.css'), 'utf8');
  assert.match(tokensCss, /--fx-font-scale-tight:\s*clamp\(/);
  assert.match(tokensCss, /--fx-font-scale-display:\s*clamp\(/);
  assert.match(tokensCss, /--fx-icon-scale:\s*clamp\(0\.88,\s*calc\(1 \+ \(var\(--fx-font-scale,\s*1\) - 1\) \* 0\.55\),\s*1\.32\);/);
  assert.match(tokensCss, /:where\(#fx-backdrop,\s*#fx-main-panel,\s*#cg-viewer,\s*#fx-floating-ball\)/);

  const layoutJs = fs.readFileSync(path.join(TERM_UI, 'shell-layout.js'), 'utf8');
  assert.match(layoutJs, /computeAppearanceTokens\(/);
  assert.match(layoutJs, /fx-is-translucent/);
  assert.match(layoutJs, /fx-backdrop-translucent/);
  assert.match(layoutJs, /syncFloatingBallElevation\(uiState\.activeOverlayView === 'set-general'\)/);

  const cgViewerJs = fs.readFileSync(path.join(TERM_UI, 'cg-viewer-ui.js'), 'utf8');
  assert.match(cgViewerJs, /--fx-font-scale/);

  const caps = [
    ['packages/terminal/ui/shell/ios-cc-markup.js', 350],
    ['packages/terminal/ui/shell/appearance-tokens.js', 350],
    ['packages/terminal/ui/shell/ball-preview.js', 350],
    ['packages/terminal/ui/styles/translucent-glass.css', 350],
    ['packages/terminal/ui/shell/ios-control-center.js', 350],
    ['packages/terminal/ui/styles/ios-control-center.css', 350],
    ['packages/terminal/ui/styles/ios-home.css', 400],
    ['packages/terminal/ui/shell/pc-rail-menu.js', 350],
    ['packages/terminal/ui/shell/pc-profile-popover.js', 400],
    ['packages/terminal/ui/shell/pc-companion.js', 400],
    ['packages/terminal/ui/shell-layout.js', 390],
    ['packages/terminal/ui/shell-drag-ball.js', 400],
    ['packages/terminal/ui/shell/phone-screen.js', 400],
    ['packages/terminal/ui/styles/region-immersive.css', 400],
    ['packages/terminal/ui/styles/tokens.css', 500],
    ['packages/terminal/ui/styles/desktop-chat.css', 400],
    ['packages/terminal/ui/styles/shell-chat.css', 400],
    ['packages/terminal/ui/styles/wechat-nav.css', 500],
    ['packages/terminal/ui/styles/cg-gallery.css', 500],
    ['packages/terminal/ui/cg-viewer-ui.js', 400],
    ['packages/terminal/ui/styles/bounty.css', 270],
    ['packages/terminal/ui/styles-bundle.js', 400],
  ];
  const inlineRe = /\son(?:click|change|input|keydown|keyup|mousedown|mouseup|mouseover|mouseout|focus|blur|submit|load|error)\s*=/i;
  for (const [rel, cap] of caps) {
    const content = fs.readFileSync(path.join(SRC_V2, rel), 'utf8');
    const lines = content.split(/\r?\n/).length;
    assert.ok(lines <= cap, `${rel} exceeds cap ${cap} (${lines}L)`);
    assert.equal(inlineRe.test(content), false, `${rel} contains inline event handler`);
  }
});

function makeMiniJQ(doc, body, elementsBySel) {
  const wrap = (el) => {
    const list = el ? [el] : [];
    const jq = Object.assign(list, {
      is(sel) {
        if (!el) return false;
        if (sel === ':visible') return el.style?.display !== 'none';
        if (sel === ':hidden') return el.style?.display === 'none';
        return false;
      },
      css(k, v) {
        if (!el) return typeof k === 'string' && v === undefined ? '' : jq;
        if (typeof k === 'string' && v === undefined) return el.style?.[k] || '';
        if (typeof k === 'string') el.style[k] = String(v);
        else if (k && typeof k === 'object') Object.entries(k).forEach(([pk, pv]) => { el.style[pk] = String(pv); });
        return jq;
      },
      attr(k, v) {
        if (!el) return v === undefined ? undefined : jq;
        if (v === undefined) return el.getAttribute?.(k);
        el.setAttribute?.(k, v);
        return jq;
      },
      removeAttr(k) { el?.removeAttribute?.(k); return jq; },
      html(v) { if (el && v !== undefined) el.innerHTML = String(v); return jq; },
      addClass(cls) { String(cls).split(/\s+/).filter(Boolean).forEach((c) => el?.classList?.add(c)); return jq; },
      removeClass(cls) { String(cls).split(/\s+/).filter(Boolean).forEach((c) => el?.classList?.remove(c)); return jq; },
      hasClass(c) { return Boolean(el?.classList?.contains?.(c)); },
      toggleClass(c, f) { el?.classList?.toggle?.(c, f); return jq; },
      hide() { if (el) el.style.display = 'none'; return jq; },
      show() { if (el) el.style.display = 'flex'; return jq; },
      find(sel) { return wrap(el?.querySelector?.(sel) || null); },
      append(child) { const node = child?.[0] || child; if (el && node) el.appendChild?.(node); return jq; },
      each(fn) { list.forEach((node, idx) => fn.call(node, idx, node)); return jq; },
      on() { return jq; },
    });
    return jq;
  };
  return (sel) => {
    if (sel === '<div>') return wrap(doc.createElement('div'));
    if (sel === 'body') return wrap(body);
    if (typeof sel === 'string') return wrap(elementsBySel[sel] || doc.getElementById?.(sel.replace(/^#/, '')) || null);
    return wrap(sel?.[0] || sel || null);
  };
}

test('7. Round 10 悬浮球边缘保护核心算法：越界/隐藏/放大100px/空值NaN/残留transform与0x0视口保护', (t) => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevBall = uiState.floatingBall;

  const htmlEl = makeMockEl('html');
  htmlEl.clientWidth = 390;
  htmlEl.clientHeight = 844;
  const body = makeMockEl('body');
  const backdrop = makeMockEl('div', { id: 'fx-backdrop', classes: ['fx-screen'] });
  const panel = makeMockEl('div', { id: 'fx-main-panel', display: 'flex' });
  const doc = {
    body,
    documentElement: htmlEl,
    head: makeMockEl('head'),
    createElement: (tag) => makeMockEl(tag, { doc }),
    getElementById: (id) => (id === 'fx-backdrop' ? backdrop : id === 'fx-main-panel' ? panel : body.querySelector(`#${id}`)),
  };
  const win = {
    innerWidth: 390,
    innerHeight: 844,
    visualViewport: { width: 390, height: 844, scale: 1 },
    document: doc,
    matchMedia: () => ({ matches: true }),
  };
  doc.defaultView = win;
  htmlEl.ownerDocument = body.ownerDocument = backdrop.ownerDocument = panel.ownerDocument = doc;
  body.appendChild(backdrop);
  backdrop.appendChild(panel);
  globalThis.window = win;
  globalThis.document = doc;

  t.after(() => {
    uiState.floatingBall = prevBall;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  });

  // (a) Out-of-bounds 1360x820 -> 390x844 with 6px margin, including hidden ball (offsetWidth === 0)
  const hiddenBall = makeMockEl('div', { id: 'fx-floating-ball', left: '1360px', top: '820px', offsetWidth: 0, offsetHeight: 0, doc });
  body.appendChild(hiddenBall);
  const res1 = clampBallElPosition(hiddenBall, { cfgSize: 52 });
  assert.ok(res1);
  assert.equal(res1.left, 332, '390 - 52 - 6 = 332');
  assert.equal(res1.top, 786, '844 - 52 - 6 = 786');
  assert.equal(hiddenBall.style.left, '332px');
  assert.equal(hiddenBall.style.top, '786px');

  // (b) Enlarged --fx-ball-size: 100px before layout flush (offsetWidth still 0)
  hiddenBall.style.setProperty('--fx-ball-size', '100px');
  hiddenBall.style.left = '350px';
  hiddenBall.style.top = '800px';
  const b100 = getSafeBallBounds(hiddenBall, 52);
  assert.equal(b100.sz, 100);
  assert.equal(b100.maxLeft, 284, '390 - 100 - 6 = 284');
  assert.equal(b100.maxTop, 738, '844 - 100 - 6 = 738');
  const res100 = clampBallElPosition(hiddenBall, { cfgSize: 52 });
  assert.equal(res100.left, 284);
  assert.equal(res100.top, 738);

  // (c) Empty / NaN inline left/top + stale transform + right/bottom cleanup
  const dirtyBall = makeMockEl('div', {
    id: 'fx-floating-ball', left: '', top: 'NaNpx', right: '12px', bottom: '18px',
    transform: 'translate3d(400px, 200px, 0)', offsetWidth: 52, doc,
  });
  const resDirty = clampBallElPosition(dirtyBall, { cfgSize: 52 });
  assert.equal(resDirty.changed, true);
  assert.equal(resDirty.left, 310, 'fallback maxLeft(332) - 22 = 310');
  assert.equal(resDirty.top, 100, 'fallback top = 100');
  assert.equal(dirtyBall.style.left, '310px');
  assert.equal(dirtyBall.style.top, '100px');
  assert.equal(dirtyBall.style.right, 'auto');
  assert.equal(dirtyBall.style.bottom, 'auto');
  assert.equal(dirtyBall.style.transform, '');

  // (d) Pinched visualViewport (scale > 1.01) is ignored; normal visualViewport takes min
  win.visualViewport = { width: 200, height: 300, scale: 1.8 };
  assert.deepEqual(getSafeBallViewport(doc), { w: 390, h: 844, valid: true });
  win.visualViewport = { width: 390, height: 520, scale: 1 };
  assert.deepEqual(getSafeBallViewport(doc), { w: 390, h: 520, valid: true });

  // (e) Transient 0x0 viewport no-op guard preserves existing coordinates
  win.innerWidth = 0; win.innerHeight = 0;
  htmlEl.clientWidth = 0; htmlEl.clientHeight = 0;
  win.visualViewport = { width: 0, height: 0, scale: 1 };
  assert.equal(getSafeBallViewport(doc).valid, false);
  dirtyBall.style.left = '240px'; dirtyBall.style.top = '180px';
  assert.equal(clampBallElPosition(dirtyBall, { cfgSize: 52 }), null);
  assert.equal(dirtyBall.style.left, '240px');
  assert.equal(dirtyBall.style.top, '180px');

  // (f) syncFloatingBallElevation(false) re-clamps ball after moving back to doc.body
  win.innerWidth = 390; win.innerHeight = 844;
  htmlEl.clientWidth = 390; htmlEl.clientHeight = 844;
  win.visualViewport = { width: 390, height: 844, scale: 1 };
  const previewBall = makeMockEl('div', { id: 'fx-floating-ball', left: '120px', top: '120px', offsetWidth: 52, doc });
  backdrop.appendChild(previewBall);
  uiState.floatingBall = [previewBall];
  previewBall.style.left = '1200px';
  previewBall.style.top = '900px';
  assert.equal(syncFloatingBallElevation(false), false);
  assert.equal(previewBall.parentNode, body);
  assert.equal(previewBall.style.left, '332px', 'syncFloatingBallElevation(false) must re-clamp after moving back to body');
  assert.equal(previewBall.style.top, '786px');
});

test('8. Round 10 生命周期全覆盖：手机开窗 resize 不跳过 clamp + fullscreenchange/orientationchange + 关闭终端与 rAF 复夹紧', async (t) => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevBall = uiState.floatingBall;

  const winListeners = new Map();
  const docListeners = new Map();
  const vvListeners = new Map();
  const rafQueue = [];
  const savedVars = [];

  const htmlEl = makeMockEl('html');
  htmlEl.clientWidth = 390; htmlEl.clientHeight = 844;
  const body = makeMockEl('body');
  const backdrop = makeMockEl('div', { id: 'fx-backdrop', classes: ['fx-screen'] });
  const panel = makeMockEl('div', { id: 'fx-main-panel', display: 'flex' });
  const radioView = makeMockEl('div', { id: 'fx-view-radio' });
  const doc = {
    body,
    documentElement: htmlEl,
    head: makeMockEl('head'),
    createElement: (tag) => makeMockEl(tag, { doc }),
    getElementById: (id) => (id === 'fx-backdrop' ? backdrop : id === 'fx-main-panel' ? panel : id === 'fx-view-radio' ? radioView : body.querySelector(`#${id}`) || backdrop.querySelector(`#${id}`)),
    addEventListener: (ev, fn) => { if (!docListeners.has(ev)) docListeners.set(ev, new Set()); docListeners.get(ev).add(fn); },
    removeEventListener: (ev, fn) => docListeners.get(ev)?.delete(fn),
    emit: (ev) => { for (const fn of [...(docListeners.get(ev) || [])]) fn({ type: ev }); },
  };
  const vv = {
    width: 390, height: 844, offsetLeft: 0, offsetTop: 0, scale: 1,
    addEventListener: (ev, fn) => { if (!vvListeners.has(ev)) vvListeners.set(ev, new Set()); vvListeners.get(ev).add(fn); },
    removeEventListener: (ev, fn) => vvListeners.get(ev)?.delete(fn),
  };
  const win = {
    innerWidth: 390, innerHeight: 844, document: doc, visualViewport: vv,
    matchMedia: (q) => ({ matches: q.includes('max-width: 640px') }),
    getComputedStyle: () => ({ paddingLeft: '0', paddingTop: '0', paddingRight: '0', paddingBottom: '0' }),
    requestAnimationFrame: (cb) => { rafQueue.push(cb); return rafQueue.length; },
    addEventListener: (ev, fn) => { if (!winListeners.has(ev)) winListeners.set(ev, new Set()); winListeners.get(ev).add(fn); },
    removeEventListener: (ev, fn) => winListeners.get(ev)?.delete(fn),
    emit: (ev) => { for (const fn of [...(winListeners.get(ev) || [])]) fn({ type: ev }); },
    getVariables: () => ({ fx_ball_position: { left: null, top: null }, fx_global_config: { terminal_ball_size: 52 } }),
    insertOrAssignVariables: async (v) => { savedVars.push(v); },
  };
  doc.defaultView = win;
  htmlEl.ownerDocument = body.ownerDocument = backdrop.ownerDocument = panel.ownerDocument = doc;
  body.appendChild(backdrop);
  backdrop.appendChild(panel);
  panel.appendChild(radioView);
  const p$ = makeMiniJQ(doc, body, { '#fx-main-panel': panel, '#fx-backdrop': backdrop, '#fx-view-radio': radioView });
  win.jQuery = p$;
  win.$ = p$;
  globalThis.window = win;
  globalThis.document = doc;
  uiState.floatingBall = null;

  const store = new DisposableStore();
  t.after(() => {
    store.dispose();
    releasePhoneScreen(panel);
    uiState.floatingBall = prevBall;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  });

  initPanelDragAndFloatingBall(store, () => {});
  const ball = uiState.floatingBall?.[0];
  assert.ok(ball, 'floating ball must be mounted');
  // Null saved pos must NOT collapse to 0px (fixes Number(null) === 0 bug)
  assert.equal(ball.style.left, '310px', 'null saved left must fall back to maxLeft - 22 = 310px');
  assert.equal(ball.style.top, '100px');

  // (a) handleResize while mobile panel is visible MUST NOT skip fxClampBall() and must NOT overwrite global saved coords
  ball.style.left = '1360px';
  ball.style.top = '820px';
  win.emit('resize');
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(ball.style.left, '332px', 'mobile visible resize must clamp ball');
  assert.equal(ball.style.top, '786px');
  assert.equal(savedVars.length, 0, 'transient resize clamp must not overwrite global fx_ball_position');

  // (b) fullscreenchange triggers re-clamp
  ball.style.left = '900px';
  ball.style.top = '900px';
  doc.emit('fullscreenchange');
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(ball.style.left, '332px', 'fullscreenchange must trigger re-clamp');
  assert.equal(ball.style.top, '786px');

  // (c) orientationchange triggers re-clamp for rotated viewport
  win.innerWidth = 640; win.innerHeight = 360;
  htmlEl.clientWidth = 640; htmlEl.clientHeight = 360;
  vv.width = 640; vv.height = 360;
  ball.style.left = '900px';
  ball.style.top = '780px';
  win.emit('orientationchange');
  await new Promise((r) => setTimeout(r, 150));
  assert.equal(ball.style.left, '582px', '640 - 52 - 6 = 582');
  assert.equal(ball.style.top, '302px', '360 - 52 - 6 = 302');

  // (d) executeCloseTerminal / finalizeClose invokes immediate fxClampBall() + post-close rAF clamp (scrollbar shrink)
  win.innerWidth = 390; win.innerHeight = 844;
  htmlEl.clientWidth = 390; htmlEl.clientHeight = 844;
  vv.width = 390; vv.height = 844;
  panel.style.display = 'flex';
  ball.style.left = '1360px';
  ball.style.top = '820px';
  rafQueue.length = 0;
  await executeCloseTerminal({ immediate: true });
  assert.equal(ball.style.left, '332px', 'finalizeClose must clamp ball immediately');
  assert.equal(ball.style.top, '786px');
  assert.ok(rafQueue.length >= 1, 'finalizeClose must schedule post-close rAF clamp');

  // Simulate scrollbar restoration shrinking clientWidth by 15px on next frame
  htmlEl.clientWidth = 375;
  while (rafQueue.length) rafQueue.shift()();
  assert.equal(ball.style.left, '317px', 'post-close rAF clamp must adjust for restored scrollbar (375 - 52 - 6)');

  // (e) fxClampBall({ save: true }) persists only when explicitly requested
  assert.equal(savedVars.filter((v) => v && 'fx_ball_position' in v).length, 0, 'close/resize clamps must not overwrite global fx_ball_position');
  ball.style.left = '999px';
  const savedRes = fxClampBall({ save: true });
  assert.equal(savedRes.left, 317);
  const ballSaves = savedVars.filter((v) => v && 'fx_ball_position' in v);
  assert.equal(ballSaves.length, 1);
  assert.deepEqual(ballSaves[0].fx_ball_position, { top: 786, left: 317 });
});

test('8. 控制中心「独立 API」「自动控灯」长按直达二级界面并抑制误切开关 + 去除世界书图标右上角绿点', async (t) => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevCloseCc = uiHooks.closeControlCenter;
  const wbEvents = [];
  const docListeners = new Map();
  const panel = makeMockEl('div', { id: 'fx-main-panel', classes: ['fx-phone', 'fx-desktop', 'fx-pc-wide'], dataset: { theme: 'light', homeMode: 'ios', desktopHome: 'ios' } });
  const apiBtn = makeMockEl('button', { id: 'fx-api-btn' });
  let apiOpens = 0;
  apiBtn.click = () => { apiOpens++; };
  const shade = makeMockEl('div', { id: 'fx-ios-cc-shade', classes: ['ios-shade'], hidden: true });
  const quick = makeMockEl('section', { classes: ['ios-quick'] });
  const apiTile = makeMockEl('button', { attrs: { 'data-cc': 'api' } });
  const autoTile = makeMockEl('button', { attrs: { 'data-cc': 'auto' } });
  quick.appendChild(apiTile); quick.appendChild(autoTile); shade.appendChild(quick);
  panel.appendChild(apiBtn); panel.appendChild(shade);

  const doc = {
    body: makeMockEl('body'),
    getElementById: (id) => (id === 'fx-main-panel' ? panel : id === 'fx-api-btn' ? apiBtn : null),
    createElement: (tag) => makeMockEl(tag, { doc }),
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    emit(type, ev = {}) { for (const fn of [...(docListeners.get(type) || [])]) fn({ target: panel, preventDefault() {}, stopPropagation() {}, ...ev }); },
  };
  panel.ownerDocument = doc; shade.ownerDocument = doc; apiTile.ownerDocument = doc; autoTile.ownerDocument = doc;
  const win = {
    innerWidth: 1280, innerHeight: 800,
    document: doc,
    parent: null, top: null,
    localStorage: { getItem: () => null, setItem() {} },
    dispatchEvent(ev) {
      if (ev?.type === 'wuwa:worldbook-open') { wbEvents.push(ev.detail); return false; }
      return true;
    },
    addEventListener() {}, removeEventListener() {},
  };
  win.parent = win; win.top = win;
  globalThis.window = win; globalThis.document = doc;

  const store = new DisposableStore();
  t.after(() => {
    store.dispose();
    uiHooks.closeControlCenter = prevCloseCc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  });

  const ctrl = bindIosControlCenter(store, panel, { isIosActive: () => true });
  ctrl.open();
  assert.equal(ctrl.isOpen(), true);

  // (a) 移动超过 10px 应取消长按，不进入独立 API
  shade.emit('pointerdown', { target: apiTile, button: 0, pointerId: 1, clientX: 50, clientY: 50 });
  assert.equal(apiTile.classList.contains('is-holding'), true);
  doc.emit('pointermove', { target: apiTile, pointerId: 1, clientX: 68, clientY: 50 });
  assert.equal(apiTile.classList.contains('is-holding'), false);
  await new Promise((r) => setTimeout(r, 460));
  assert.equal(apiOpens, 0, '滑动取消后不应触发长按进入独立 API');

  // (b) 长按「独立 API」进入设置页，且随后的尾随 click 被吞掉不误切开关
  shade.emit('pointerdown', { target: apiTile, button: 0, pointerId: 2, clientX: 50, clientY: 50 });
  await new Promise((r) => setTimeout(r, 460));
  assert.equal(apiOpens, 1, '长按独立 API 必须触发进入独立 API 视图');
  assert.equal(ctrl.isOpen(), false, '长按进入独立 API 后应关闭控制中心');
  shade.emit('click', { target: apiTile });
  assert.equal(apiOpens, 1, '尾随 click 必须被抑制，不得重复触发');

  // (c) 长按「自动控灯」进入世界书控制面板（无 action: toggle-auto），且尾随 click 不误切自动控灯
  ctrl.open();
  shade.emit('pointerdown', { target: autoTile, button: 0, pointerId: 3, clientX: 180, clientY: 50 });
  await new Promise((r) => setTimeout(r, 460));
  assert.equal(wbEvents.length, 1, '长按自动控灯必须派发 wuwa:worldbook-open 打开面板');
  assert.equal(wbEvents[0].action, undefined, '长按打开面板不得带 toggle-auto');
  assert.equal(wbEvents[0].returnToTerminal, true);
  assert.equal(ctrl.isOpen(), false);
  shade.emit('click', { target: autoTile });
  await new Promise((r) => setTimeout(r, 20));
  assert.equal(wbEvents.length, 1, '尾随 click 必须被抑制，不得误切自动控灯');

  // (d) 静态契约：世界书图标右上角绿点已移除（手机桌面 + PC 经典左栏）
  const iosHomeJs = fs.readFileSync(path.join(TERM_UI, 'shell/ios-home.js'), 'utf8');
  const iosHomeCss = fs.readFileSync(path.join(TERM_UI, 'styles/ios-home.css'), 'utf8');
  const railCss = fs.readFileSync(path.join(TERM_UI, 'styles/settings-tabs-extra.css'), 'utf8');
  assert.doesNotMatch(iosHomeJs, /自动控灯已开/);
  assert.match(iosHomeCss, /\[data-id="book"\] \.ios-art i\s*\{\s*display:\s*none;\s*\}/);
  assert.match(railCss, /#fx-pc-rail \.fx-rail-dot\.fx-rail-wb-dot\s*\{\s*display:\s*none;\s*\}/);
});

test('9. 控制中心呼出隔离背景交互 + 点击顶部通知栏关闭一次且不再延时重弹', async (t) => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevCloseCc = uiHooks.closeControlCenter;
  const docListeners = new Map();
  const backdrop = makeMockEl('div', { id: 'fx-backdrop', classes: ['fx-pc-ios-scrim'] });
  const panel = makeMockEl('div', { id: 'fx-main-panel', classes: ['fx-phone', 'fx-desktop', 'fx-phone-home', 'fx-pc-compact-bar'], dataset: { theme: 'light', homeMode: 'ios', desktopHome: 'ios' } });
  const statusbar = makeMockEl('div', { classes: ['fx-statusbar'] });
  const shade = makeMockEl('div', { id: 'fx-ios-cc-shade', classes: ['ios-shade'], hidden: true });
  const quick = makeMockEl('section', { classes: ['ios-quick'] });
  shade.appendChild(quick); panel.appendChild(statusbar); panel.appendChild(shade); backdrop.appendChild(panel);
  const doc = {
    body: makeMockEl('body'),
    getElementById: (id) => (id === 'fx-main-panel' ? panel : id === 'fx-backdrop' ? backdrop : null),
    createElement: (tag) => makeMockEl(tag, { doc }),
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    emit(type, ev = {}) { for (const fn of [...(docListeners.get(type) || [])]) fn({ target: panel, preventDefault() {}, stopPropagation() {}, stopImmediatePropagation() {}, ...ev }); },
  };
  for (const el of [backdrop, panel, statusbar, shade, quick]) el.ownerDocument = doc;
  const win = { innerWidth: 1280, innerHeight: 800, document: doc, localStorage: { getItem: () => null, setItem() {} }, addEventListener() {}, removeEventListener() {} };
  win.parent = win; win.top = win;
  globalThis.window = win; globalThis.document = doc;

  const store = new DisposableStore();
  t.after(() => {
    store.dispose();
    uiHooks.closeControlCenter = prevCloseCc;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  });

  const ctrl = bindIosControlCenter(store, panel, { isIosActive: () => true });
  assert.equal(ctrl.open(), true);
  assert.equal(panel.classList.contains('fx-cc-panel-open'), true);
  assert.equal(backdrop.classList.contains('fx-cc-open'), true);

  // Clicking #fx-backdrop closes CC & swallows event so terminal does not dismiss
  let bdPrevented = false, bdStopped = false;
  doc.emit('click', { target: backdrop, preventDefault() { bdPrevented = true; }, stopPropagation() { bdStopped = true; }, stopImmediatePropagation() {} });
  assert.equal(ctrl.isOpen(), false);
  assert.equal(panel.classList.contains('fx-cc-panel-open'), false);
  assert.equal(bdPrevented, true);
  assert.equal(bdStopped, true);

  // Clicking shade stops propagation and closes once without reopening
  ctrl.open();
  await new Promise((r) => setTimeout(r, 340));
  let shadeStopped = false;
  shade.emit('click', { target: shade, stopPropagation() { shadeStopped = true; } });
  assert.equal(shadeStopped, true);
  assert.equal(ctrl.isOpen(), false);
  assert.equal(shade.classList.contains('is-closing'), true);
  await new Promise((r) => setTimeout(r, 260));
  assert.equal(ctrl.isOpen(), false, 'closing CC via shade must stay closed and never reopen');
  assert.equal(shade.hidden, true);

  // Static contract: shell-drag-ball guards statusbar tap/drag against open/closing CC
  const dragJs = fs.readFileSync(path.join(TERM_UI, 'shell-drag-ball.js'), 'utf8');
  assert.match(dragJs, /isCcBusy\s*=\s*\(\)\s*=>\s*Boolean\(panelEl\.querySelector\?\.\('\.ios-shade\.is-open, \.ios-shade\.is-closing'\)\)/);
  assert.match(dragJs, /if\s*\(!isCcBusy\(\)\)\s*toggleIosQuickControl\(true\)/);
});

test('10. R18 控制中心「剧情检查」长按进神鱼设置（含懒挂载/PC设置双栏/防误切）、点击频率 Toast、禁用态样式与面板 MO 变形守卫', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevCloseCc = uiHooks.closeControlCenter;
  const prevEnsureRoute = uiHooks.ensureRouteMounted;
  const prevOpenOracle = uiHooks.openOracleSettingsView;

  const ccHtml = buildCcMarkup();
  assert.match(ccHtml, /data-cc="oracle-auto"[^>]*title="点击开关 · 长按进入神鱼设置"/);
  const ccCss = fs.readFileSync(path.join(TERM_UI, 'styles/ios-control-center.css'), 'utf8');
  assert.match(ccCss, /\.cc-circ\[data-cc="oracle-auto"\]\s*\{\s*-webkit-touch-callout:\s*none;\s*\}/);
  assert.match(ccCss, /\.cc-circ\[data-cc="oracle-auto"\]\.is-holding\s*\{/);
  assert.match(ccCss, /#fx-main-panel\s+\.ios-quick\s+\.cc-circ:disabled\s*\{\s*opacity:\s*0\.45;\s*cursor:\s*default;\s*transform:\s*none;\s*\}/);

  const docListeners = new Map();
  const oracleVars = { fx_oracle_config: { autoCheckEnabled: false, autoCheckInterval: 12 }, fx_global_config: { panel_opacity: 100, ui_font_size: 13 } };
  let saveCalls = 0;
  const panel = makeMockEl('div', { id: 'fx-main-panel', classes: ['fx-phone', 'fx-desktop', 'fx-pc-wide'], dataset: { theme: 'light', homeMode: 'ios', desktopHome: 'ios' }, display: 'flex' });
  const winRight = makeMockEl('div', { id: 'fx-pc-win-right' });
  const compBtn = makeMockEl('button', { id: 'fx-pc-companion-btn' });
  winRight.appendChild(compBtn);
  const pcSetNav = makeMockEl('nav', { id: 'fx-pc-settings-nav' });
  const pcSetOracleBtn = makeMockEl('button', { attrs: { 'data-pc-set': 'set-oracle' } });
  let pcSetOracleClicks = 0;
  pcSetOracleBtn.click = () => { pcSetOracleClicks += 1; };
  pcSetNav.appendChild(pcSetOracleBtn);
  const shade = makeMockEl('div', { id: 'fx-ios-cc-shade', classes: ['ios-shade'], hidden: true });
  const quick = makeMockEl('section', { classes: ['ios-quick'] });
  const oracleBtn = makeMockEl('button', { classes: ['cc-circ'], attrs: { 'data-cc': 'oracle-auto', 'aria-pressed': 'false' } });
  quick.appendChild(oracleBtn); shade.appendChild(quick);
  panel.appendChild(winRight); panel.appendChild(pcSetNav); panel.appendChild(shade);

  const doc = {
    body: makeMockEl('body'),
    getElementById: (id) => (id === 'fx-main-panel' ? panel : panel.querySelector(`#${id}`)),
    createElement: (tag) => makeMockEl(tag, { doc }),
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, new Set()); docListeners.get(type).add(fn); },
    removeEventListener(type, fn) { docListeners.get(type)?.delete(fn); },
    emit(type, ev = {}) { for (const fn of [...(docListeners.get(type) || [])]) fn({ target: panel, preventDefault() {}, stopPropagation() {}, ...ev }); },
  };
  for (const el of [panel, winRight, compBtn, pcSetNav, pcSetOracleBtn, shade, quick, oracleBtn]) el.ownerDocument = doc;

  const moList = [];
  class FakeMutationObserver {
    constructor(cb) { this.cb = cb; this.target = null; this.disconnected = false; moList.push(this); }
    observe(target) { this.target = target; }
    disconnect() { this.disconnected = true; }
    trigger(records) { if (!this.disconnected) this.cb(records); }
  }
  const win = {
    innerWidth: 1280, innerHeight: 800, document: doc, MutationObserver: FakeMutationObserver,
    localStorage: { getItem: () => null, setItem() {} },
    getVariables: () => ({ ...oracleVars, fx_oracle_config: { ...oracleVars.fx_oracle_config } }),
    insertOrAssignVariables: async (patch) => {
      saveCalls += 1;
      if (patch?.fx_oracle_config) oracleVars.fx_oracle_config = { ...oracleVars.fx_oracle_config, ...patch.fx_oracle_config };
    },
    addEventListener() {}, removeEventListener() {},
  };
  win.parent = win; win.top = win; doc.defaultView = win;
  globalThis.window = win; globalThis.document = doc;

  const ensuredRoutes = [];
  let oracleOpenCalls = 0;
  uiHooks.ensureRouteMounted = (r) => { ensuredRoutes.push(r); };
  uiHooks.openOracleSettingsView = () => { oracleOpenCalls += 1; };

  const store = new DisposableStore();
  t.after(() => {
    showToast('');
    store.dispose();
    uiHooks.closeControlCenter = prevCloseCc;
    uiHooks.ensureRouteMounted = prevEnsureRoute;
    uiHooks.openOracleSettingsView = prevOpenOracle;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  });

  const ctrl = bindIosControlCenter(store, panel, { isIosActive: () => true });
  ctrl.open();

  // (a) Long-press outside PC settings split: ensures lazy-mount, calls openOracleSettingsView, suppresses trailing click
  shade.emit('pointerdown', { target: oracleBtn, button: 0, pointerId: 11, clientX: 80, clientY: 90 });
  assert.equal(oracleBtn.classList.contains('is-holding'), true);
  t.mock.timers.tick(450);
  assert.equal(oracleBtn.classList.contains('is-holding'), false);
  assert.deepEqual(ensuredRoutes, ['overlay:set-oracle']);
  assert.equal(oracleOpenCalls, 1);
  assert.equal(ctrl.isOpen(), false);
  shade.emit('click', { target: oracleBtn });
  await Promise.resolve();
  assert.equal(saveCalls, 0, 'trailing click after long-press must NOT toggle oracle-auto');

  // (b) Long-press inside PC settings split clicks #fx-pc-settings-nav [data-pc-set="set-oracle"]
  panel.classList.add('fx-pc-settings-split');
  ctrl.open();
  shade.emit('pointerdown', { target: oracleBtn, button: 0, pointerId: 12, clientX: 80, clientY: 90 });
  t.mock.timers.tick(450);
  assert.equal(pcSetOracleClicks, 1);
  assert.equal(ensuredRoutes.length, 2);
  panel.classList.remove('fx-pc-settings-split');

  // (c) Tap toggles oracle-auto and shows cadence toast (ON: 每 12 楼 / OFF: 已关闭剧情检查)
  t.mock.timers.tick(700);
  ctrl.open();
  shade.emit('click', { target: oracleBtn });
  await new Promise((r) => queueMicrotask(r));
  await new Promise((r) => queueMicrotask(r));
  assert.equal(oracleVars.fx_oracle_config.autoCheckEnabled, true);
  assert.equal(oracleBtn.getAttribute('aria-pressed'), 'true');
  assert.equal(panel.querySelector('#fx-kit-toast-pill')?.children?.at(-1)?.textContent, '已开启剧情检查（每 12 楼）');

  shade.emit('click', { target: oracleBtn });
  await new Promise((r) => queueMicrotask(r));
  await new Promise((r) => queueMicrotask(r));
  assert.equal(oracleVars.fx_oracle_config.autoCheckEnabled, false);
  assert.equal(oracleBtn.getAttribute('aria-pressed'), 'false');
  assert.equal(panel.querySelector('#fx-kit-toast-pill')?.children?.at(-1)?.textContent, '已关闭剧情检查');

  // (d) Panel MutationObserver skips anchorPcCcBtn while morphing (.fx-panel-morphing or dataset.fxMorphing==='1') and flushes once on fx:panel-morph-end
  const pcCcBtn = winRight.querySelector('#fx-pc-cc-btn');
  assert.ok(pcCcBtn);
  const panelMo = moList.find((m) => m.target === panel);
  assert.ok(panelMo);
  winRight.children.reverse();
  assert.equal(winRight.children.indexOf(pcCcBtn), 1, 'misplaced pcCcBtn after compBtn');
  panel.dataset.fxMorphing = '1';
  panelMo.trigger([{ attributeName: 'class' }]);
  assert.equal(winRight.children.indexOf(pcCcBtn), 1, 'must skip anchorPcCcBtn while dataset.fxMorphing==="1"');
  delete panel.dataset.fxMorphing;
  panel.classList.add('fx-panel-morphing');
  panelMo.trigger([{ attributeName: 'class' }]);
  assert.equal(winRight.children.indexOf(pcCcBtn), 1, 'must skip anchorPcCcBtn while .fx-panel-morphing');
  panel.classList.remove('fx-panel-morphing');
  panel.emit('fx:panel-morph-end');
  assert.equal(winRight.children.indexOf(pcCcBtn), 0, 'fx:panel-morph-end must flush deferred anchorPcCcBtn once');
});

test('11. R18 四处形态热路径观察器守卫（chat-view-scroll / kit/media / kit/emoji-anchor / cg-tab-ui）与分层/行数红线', (t) => {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const prevChar = uiState.currentChatChar;
  const prevBatch = uiState.batchMode;
  const prevCgMap = cgState.cgMap;
  const prevCgChars = cgState.characters;
  const prevCurChar = cgState.curChar;
  const prevCurForm = cgState.curForm;

  const roList = [];
  const moList = [];
  const rafQueue = [];
  class FakeRO {
    constructor(cb) { this.cb = cb; this.targets = []; this.disconnected = false; roList.push(this); }
    observe(el) { this.targets.push(el); }
    disconnect() { this.disconnected = true; }
    trigger(entries = []) { if (!this.disconnected) this.cb(entries); }
  }
  class FakeMO {
    constructor(cb) { this.cb = cb; this.target = null; this.disconnected = false; moList.push(this); }
    observe(el) { this.target = el; }
    disconnect() { this.disconnected = true; }
    trigger(records = []) { if (!this.disconnected) this.cb(records); }
  }

  const body = makeMockEl('body');
  const panel = makeMockEl('div', { id: 'fx-main-panel', display: 'flex' });
  const hdrEl = makeMockEl('div', { classes: ['fx-header'] });
  let hdrOffsetReads = 0, hdrH = 56;
  Object.defineProperty(hdrEl, 'offsetHeight', { get() { hdrOffsetReads += 1; return hdrH; } });
  const areaEl = makeMockEl('div', { id: 'fx-chat-area' });
  let chatScrollWrites = 0, chatScrollTopVal = 0;
  areaEl.scrollHeight = 1200; areaEl.clientHeight = 500;
  Object.defineProperty(areaEl, 'scrollTop', { get() { return chatScrollTopVal; }, set(v) { chatScrollWrites += 1; chatScrollTopVal = v; } });

  const scrollEl = makeMockEl('div', { id: 'fx-mom-scroll' });
  const trackEl = makeMockEl('div', { id: 'fx-mom-track' });
  const thumbEl = makeMockEl('div', { id: 'fx-mom-thumb' });
  let scrollHeightReads = 0;
  scrollEl.clientHeight = 400; scrollEl.scrollTop = 0; trackEl.clientHeight = 400;
  Object.defineProperty(scrollEl, 'scrollHeight', { get() { scrollHeightReads += 1; return 1200; } });

  const epEl = makeMockEl('div', { id: 'fx-emoji-panel', display: 'block' });
  const triggerEl = makeMockEl('button', { id: 'fx-emoji-toggle' });
  triggerEl.isConnected = true;
  let hostRectReads = 0;
  panel.getBoundingClientRect = () => { hostRectReads += 1; return { left: 0, top: 0, right: 390, bottom: 800, width: 390, height: 800 }; };

  const cgView = makeMockEl('div', { id: 'fx-view-cg' });
  const cgTabs = makeMockEl('div', { id: 'cg-char-tabs' }); cgTabs.isConnected = true;
  const cgForms = makeMockEl('div', { id: 'cg-form-tabs' });
  const cgModePanel = makeMockEl('div', { id: 'cg-mode-panel' });
  const cgGrid = makeMockEl('div', { id: 'cg-grid' });
  cgView.appendChild(cgTabs); cgView.appendChild(cgForms); cgView.appendChild(cgModePanel); cgView.appendChild(cgGrid);

  for (const n of [hdrEl, areaEl, scrollEl, trackEl, thumbEl, epEl, triggerEl, cgView]) panel.appendChild(n);
  body.appendChild(panel);
  const doc = {
    body, documentElement: makeMockEl('html'),
    createElement: (tag) => makeMockEl(tag, { doc }),
    getElementById: (id) => (id === 'fx-main-panel' ? panel : panel.querySelector(`#${id}`)),
    querySelectorAll: (sel) => panel.querySelectorAll(sel),
    addEventListener() {}, removeEventListener() {},
  };
  for (const n of [body, panel, hdrEl, areaEl, scrollEl, trackEl, thumbEl, epEl, triggerEl, cgView, cgTabs, cgForms, cgModePanel, cgGrid]) n.ownerDocument = doc;
  const p$ = makeMiniJQ(doc, body, {
    '#fx-main-panel': panel, '#fx-chat-area': areaEl, '#fx-mom-scroll': scrollEl,
    '#fx-mom-track': trackEl, '#fx-mom-thumb': thumbEl, '#fx-emoji-panel': epEl,
  });
  const win = {
    innerWidth: 1280, innerHeight: 800, document: doc, $: p$, jQuery: p$,
    ResizeObserver: FakeRO, MutationObserver: FakeMO,
    requestAnimationFrame: (cb) => { rafQueue.push(cb); return rafQueue.length; },
    cancelAnimationFrame: () => {},
    addEventListener() {}, removeEventListener() {},
  };
  doc.defaultView = win;
  globalThis.window = win; globalThis.document = doc;
  uiState.currentChatChar = 'char_a'; uiState.batchMode = false;

  const store = new DisposableStore();
  t.after(() => {
    stopEmojiAnchorTracker();
    store.dispose();
    uiState.currentChatChar = prevChar; uiState.batchMode = prevBatch;
    cgState.cgMap = prevCgMap; cgState.characters = prevCgChars; cgState.curChar = prevCurChar; cgState.curForm = prevCurForm;
    if (prevWin === undefined) delete globalThis.window; else globalThis.window = prevWin;
    if (prevDoc === undefined) delete globalThis.document; else globalThis.document = prevDoc;
  });

  // (a) chat-view-scroll ResizeObserver skips doForceScroll during morph and settles once on fx:panel-morph-end
  bindChatScrollAndInputEvents({ doc, hw: win, p$, areaEl, disposables: store });
  const chatRo = roList.find((r) => r.targets.includes(areaEl));
  assert.ok(chatRo);
  chatScrollWrites = 0;
  panel.dataset.fxMorphing = '1';
  chatRo.trigger();
  assert.equal(chatScrollWrites, 0, 'chat-view-scroll RO must skip doForceScroll during dataset.fxMorphing==="1"');
  delete panel.dataset.fxMorphing;
  panel.classList.add('fx-panel-morphing');
  chatRo.trigger();
  assert.equal(chatScrollWrites, 0, 'chat-view-scroll RO must skip doForceScroll during .fx-panel-morphing');
  panel.classList.remove('fx-panel-morphing');
  panel.emit('fx:panel-morph-end');
  assert.equal(chatScrollWrites, 1, 'fx:panel-morph-end must settle chat scroll once');

  // (b) kit/media syncPanelHeaderHeight skips offsetHeight on re-entry during dataset.fxMorphing==='1' and flushes on morph-end
  syncPanelHeaderHeight();
  assert.equal(panel.style.getPropertyValue('--fx-hdr-h'), '56px');
  const readsBefore = hdrOffsetReads;
  hdrH = 44;
  panel.dataset.fxMorphing = '1';
  syncPanelHeaderHeight();
  assert.equal(hdrOffsetReads, readsBefore, 'syncPanelHeaderHeight must skip offsetHeight during dataset.fxMorphing==="1"');
  assert.equal(panel.style.getPropertyValue('--fx-hdr-h'), '56px');
  delete panel.dataset.fxMorphing;
  panel.emit('fx:panel-morph-end');
  assert.equal(panel.style.getPropertyValue('--fx-hdr-h'), '44px');

  // (c) kit/media createOverlayScrollbarController guards both RO & MO and settles renderThumb once on morph-end
  const ovScroll = createOverlayScrollbarController({ scrollSel: '#fx-mom-scroll', trackSel: '#fx-mom-track', thumbSel: '#fx-mom-thumb', disposables: store });
  ovScroll(false);
  while (rafQueue.length) rafQueue.shift()();
  const ovRo = roList.find((r) => r.targets.includes(scrollEl));
  const ovMo = moList.find((m) => m.target === scrollEl);
  assert.ok(ovRo && ovMo);
  const shBefore = scrollHeightReads;
  panel.classList.add('fx-panel-morphing');
  ovRo.trigger(); ovMo.trigger();
  assert.equal(rafQueue.length, 0, 'overlay scrollbar RO/MO must not queue rAF while morphing');
  assert.equal(scrollHeightReads, shBefore);
  panel.classList.remove('fx-panel-morphing');
  panel.emit('fx:panel-morph-end');
  assert.equal(scrollHeightReads, shBefore + 1, 'fx:panel-morph-end must settle renderThumb once');
  ovScroll.destroy();

  // (d) kit/emoji-anchor ResizeObserver defers reposition during morph and settles once on morph-end
  startEmojiAnchorTracker(triggerEl, null, store);
  const emojiRo = roList.find((r) => r.targets.includes(panel));
  assert.ok(emojiRo);
  const rectBefore = hostRectReads;
  panel.dataset.fxMorphing = '1';
  emojiRo.trigger();
  assert.equal(rafQueue.length, 0, 'emoji-anchor RO must not schedule rAF while morphing');
  assert.equal(hostRectReads, rectBefore);
  delete panel.dataset.fxMorphing;
  panel.emit('fx:panel-morph-end');
  assert.equal(rafQueue.length, 1, 'fx:panel-morph-end must schedule single emoji reposition');
  while (rafQueue.length) rafQueue.shift()();
  assert.equal(hostRectReads, rectBefore + 1);
  stopEmojiAnchorTracker();

  // (e) cg-tab-ui suppresses cg-grid-anim and defers chip scroll during dataset.fxMorphing==='1', settling on morph-end
  cgState.cgMap = { 编号上限: 2, 场景: { SFW: ['晨光'], NSFW: [] }, 角色: { 今汐: { 形态: ['默认'], 触发词: ['今汐'] } } };
  cgState.characters = ['今汐']; cgState.curChar = '今汐'; cgState.curForm = '默认';
  rafQueue.length = 0;
  panel.dataset.fxMorphing = '1';
  renderCgTab();
  assert.equal(cgGrid.classList.contains('cg-grid-anim'), false, 'cg-grid-anim must be suppressed during dataset.fxMorphing==="1"');
  assert.equal(rafQueue.length, 0, 'chip scroll rAF must defer while dataset.fxMorphing==="1"');
  delete panel.dataset.fxMorphing;
  panel.emit('fx:panel-morph-end');
  assert.equal(rafQueue.length, 1, 'fx:panel-morph-end must schedule deferred chip scroll once');

  // (f) Layering & line caps
  const mediaSrc = fs.readFileSync(path.join(TERM_UI, 'kit/media.js'), 'utf8');
  const emojiSrc = fs.readFileSync(path.join(TERM_UI, 'kit/emoji-anchor.js'), 'utf8');
  assert.doesNotMatch(mediaSrc, /from\s+['"][^'"]*shell\//, 'kit/media.js must NOT import ui/shell/*');
  assert.doesNotMatch(emojiSrc, /from\s+['"][^'"]*shell\//, 'kit/emoji-anchor.js must NOT import ui/shell/*');
  const r18Caps = [
    ['shell/ios-control-center.js', 348],
    ['kit/media.js', 396],
    ['cg-tab-ui.js', 400],
    ['chat-view-scroll.js', 400],
    ['kit/emoji-anchor.js', 400],
  ];
  for (const [rel, cap] of r18Caps) {
    const lines = fs.readFileSync(path.join(TERM_UI, rel), 'utf8').split(/\r?\n/).length;
    assert.ok(lines <= cap, `${rel} exceeds R18 cap ${cap} (${lines}L)`);
  }
});
