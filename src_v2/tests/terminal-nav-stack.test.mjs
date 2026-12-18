import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.html')) {
      return { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(fs.readFileSync(fileURLToPath(url), 'utf8'))};` };
    }
    return nextLoad(url, context);
  },
});

import { DisposableStore } from '../shared/utils/dom.js';
import { uiState, uiHooks } from '../packages/terminal/core/state.js';
import { ensureTerminalRoutesRegistered } from '../packages/terminal/ui/kit/view-routes.js';
import {
  getCurrentRoute, getNavStack, goBack, navigateTo, rebaseNavStackForHomeMode, rebaseNavStackForLayout, reconcileUiState, registerRoute, resetRouter, setRouteRenderer,
} from '../packages/terminal/ui/shell/shell-router.js';
import {
  computeRebasedNavStack, resolveNavTopology, resolveParentRouteId, resolveViewShowBack,
} from '../packages/terminal/ui/shell/nav-topology.js';
import {
  bindPcShellFeatures, getNavStackFlags, handleViewportChange, resolvePcEscapeAction, shouldShowHeaderBack, syncPcShellState,
} from '../packages/terminal/ui/shell/pc-shell-wiring.js';
import {
  fxApplyAppearanceConfig, handleHeaderBack, isPanelVisible, openOverlayView, openTerminalToChat, switchRootTab, syncHeaderAndViews,
} from '../packages/terminal/ui/shell-layout.js';
import { bindRootTabSwipe, bindSwipeBackViews } from '../packages/terminal/ui/tab-swipe.js';
import { resolveRadioShowBack } from '../packages/terminal/ui/radio-controller-helpers.js';
const { createRadioHost } = await import('../packages/terminal/ui/radio-host.js');

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cs) => cs.forEach((c) => c && set.add(c)),
    remove: (...cs) => cs.forEach((c) => set.delete(c)),
    contains: (c) => set.has(c),
    toggle(c, f) { const on = f === undefined ? !set.has(c) : Boolean(f); if (on) set.add(c); else set.delete(c); return on; },
  };
}

function makeEl(tag, { id = '', classes = [], attrs = {}, ownerDocument = null } = {}) {
  const listeners = new Map();
  const attrMap = new Map(Object.entries(attrs));
  const el = {
    nodeType: 1, tagName: tag.toUpperCase(), id, parentNode: null, children: [],
    classList: makeClassList(classes), dataset: {}, style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
    ownerDocument, offsetWidth: 390, offsetHeight: 720, offsetTop: 0, scrollWidth: 390, clientWidth: 390, scrollLeft: 0,
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 390, height: 720, right: 390, bottom: 720 }),
    getAttribute(k) { return attrMap.has(k) ? attrMap.get(k) : (k.startsWith('data-') ? (this.dataset[k.slice(5)] ?? null) : null); },
    setAttribute(k, v) { attrMap.set(k, String(v)); if (k.startsWith('data-')) this.dataset[k.slice(5)] = String(v); },
    hasAttribute(k) { return attrMap.has(k); },
    removeAttribute(k) { attrMap.delete(k); },
    get parentElement() { return this.parentNode; },
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const event = { target: this, cancelable: true, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of Array.from(listeners.get(event.type) || [])) fn(event);
      if (this.parentNode && !event._stopped) this.parentNode.dispatchEvent(event);
    },
    matches(sel) {
      for (const part of sel.split(',').map((s) => s.trim()).filter(Boolean)) {
        if (part.includes(' ')) continue;
        let ok = true;
        const tagM = part.match(/^([a-z][\w-]*)/i);
        if (tagM && this.tagName !== tagM[1].toUpperCase()) ok = false;
        const idM = part.match(/#([\w-]+)/);
        if (idM && this.id !== idM[1]) ok = false;
        for (const clsM of part.matchAll(/\.([\w-]+)/g)) if (!this.classList.contains(clsM[1])) ok = false;
        for (const attrM of part.matchAll(/\[([\w-]+)(?:="([^"]*)")?\]/g)) {
          const val = this.getAttribute(attrM[1]);
          if (attrM[2] !== undefined ? val !== attrM[2] : val === null) ok = false;
        }
        if (ok) return true;
      }
      return false;
    },
    closest(sel) { let cur = this; while (cur && cur.nodeType === 1) { if (cur.matches(sel)) return cur; cur = cur.parentNode; } return null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => { for (const c of n.children || []) { if (c.matches?.(sel)) out.push(c); walk(c); } };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
  };
  return el;
}

function setupMockEnv(t, { vpW = 390, vpH = 844, homeMode = 'ios' } = {}) {
  const prevWin = globalThis.window;
  const prevDoc = globalThis.document;
  const savedHooks = { ...uiHooks };
  const doc = {
    body: makeEl('body'), documentElement: makeEl('html'),
    getElementById: (id) => nodes.get(id) || null,
    querySelector: (sel) => panel.matches(sel) ? panel : panel.querySelector(sel),
    querySelectorAll: (sel) => panel.querySelectorAll(sel),
    addEventListener() {}, removeEventListener() {},
  };
  const nodes = new Map();
  const panel = makeEl('div', { id: 'fx-main-panel', classes: homeMode === 'classic' ? ['fx-classic'] : [], ownerDocument: doc });
  panel.dataset.homeMode = homeMode;
  panel.dataset.phoneHome = homeMode;
  panel.dataset.desktopHome = homeMode;
  panel.style.display = 'flex';
  doc.body.appendChild(panel);
  nodes.set('fx-main-panel', panel);

  const viewDefs = [
    ['fx-view-home', false], ['fx-view-list', true], ['fx-view-chat', true], ['fx-view-cg', true],
    ['fx-view-discover', true], ['fx-view-settings', true], ['fx-view-me', true], ['fx-view-moments', true],
    ['fx-view-forum', true], ['fx-view-bounty', true], ['fx-view-oracle', true], ['fx-view-radio', true],
    ['fx-view-wallet', true], ['fx-view-transfer', true], ['fx-view-rp-detail', true], ['fx-view-set-general', true],
    ['fx-view-set-moments', true], ['fx-view-set-radio', true],
  ];
  const views = {};
  for (const [id, swipeBack] of viewDefs) {
    const v = makeEl('div', { id, classes: ['fx-view'], attrs: swipeBack ? { 'data-swipe-back': '1' } : {}, ownerDocument: doc });
    panel.appendChild(v);
    nodes.set(id, v);
    views[id] = v;
  }
  const bottomTabs = makeEl('div', { id: 'fx-bottom-tabs', ownerDocument: doc });
  const backBtn = makeEl('button', { id: 'fx-back-btn', ownerDocument: doc });
  const unauthMask = makeEl('div', { id: 'fx-unauth-mask', ownerDocument: doc });
  unauthMask.style.display = 'none';
  panel.appendChild(backBtn);
  panel.appendChild(bottomTabs);
  panel.appendChild(unauthMask);
  nodes.set('fx-back-btn', backBtn);
  nodes.set('fx-bottom-tabs', bottomTabs);
  nodes.set('fx-unauth-mask', unauthMask);

  const mkJq = (list) => ({
    length: list.length,
    get 0() { return list[0]; },
    is(sel) {
      if (sel === ':visible') return list.some((e) => e && e.style?.display !== 'none');
      if (sel === ':hidden') return !this.is(':visible');
      return false;
    },
    hasClass: (c) => list.some((e) => e?.classList?.contains?.(c)),
    addClass(c) { c.split(/\s+/).filter(Boolean).forEach((k) => list.forEach((e) => e?.classList?.add(k))); return this; },
    removeClass(c) { c.split(/\s+/).filter(Boolean).forEach((k) => list.forEach((e) => e?.classList?.remove(k))); return this; },
    toggleClass(c, f) { list.forEach((e) => e?.classList?.toggle(c, f)); return this; },
    css(k, v) { if (v === undefined) return list[0]?.style?.[k]; list.forEach((e) => { if (e?.style) e.style[k] = v; }); return this; },
    outerWidth: () => list[0]?.offsetWidth || vpW,
    outerHeight: () => list[0]?.offsetHeight || vpH,
    hide() { list.forEach((e) => { if (e?.style) e.style.display = 'none'; }); return this; },
    show() { list.forEach((e) => { if (e?.style) e.style.display = ''; }); return this; },
    text(v) { if (v === undefined) return list[0]?.textContent || ''; list.forEach((e) => { if (e) e.textContent = String(v); }); return this; },
    empty() { return this; }, html() { return this; }, append() { return this; }, remove() { return this; }, off() { return this; }, on() { return this; },
    attr(k, v) { if (v === undefined) return list[0]?.getAttribute?.(k) ?? null; list.forEach((e) => e?.setAttribute?.(k, v)); return this; },
    removeAttr(k) { list.forEach((e) => e?.removeAttribute?.(k)); return this; },
    not(sel) { return mkJq(list.filter((e) => !e?.matches?.(sel))); },
    each(fn) { list.forEach((e, i) => fn.call(e, i, e)); return this; },
    find(sel) { return mkJq(list.flatMap((e) => e?.querySelectorAll?.(sel) || [])); },
  });

  const win = {
    innerWidth: vpW, innerHeight: vpH, document: doc,
    matchMedia: (q) => ({ matches: q.includes('max-width') ? vpW <= 767 : false }),
    addEventListener() {}, removeEventListener() {},
    $: (sel) => {
      if (typeof sel !== 'string') return mkJq(sel ? [sel] : []);
      if (sel.startsWith('#') && !sel.includes(' ') && !sel.includes(',')) return mkJq(nodes.has(sel.slice(1)) ? [nodes.get(sel.slice(1))] : []);
      return mkJq(panel.querySelectorAll(sel));
    },
  };
  doc.defaultView = win;
  globalThis.window = win;
  globalThis.document = doc;

  resetRouter('test_init');
  ensureTerminalRoutesRegistered();
  setRouteRenderer(({ current }) => {
    for (const v of Object.values(views)) v.classList.remove('active');
    if (current?.domId && views[current.domId]) views[current.domId].classList.add('active');
  });

  t.after(() => {
    setRouteRenderer(null);
    resetRouter('test_cleanup');
    Object.assign(uiHooks, savedHooks);
    if (prevWin !== undefined) globalThis.window = prevWin; else delete globalThis.window;
    if (prevDoc !== undefined) globalThis.document = prevDoc; else delete globalThis.document;
  });

  return { doc, win, panel, views, bottomTabs, backBtn };
}

function swipeRight(target, { startX = 24, endX = 160, y = 200 } = {}) {
  target.dispatchEvent({ type: 'touchstart', touches: [{ identifier: 1, clientX: startX, clientY: y }] });
  target.dispatchEvent({ type: 'touchmove', touches: [{ identifier: 1, clientX: startX + 30, clientY: y }] });
  target.dispatchEvent({ type: 'touchmove', touches: [{ identifier: 1, clientX: endX, clientY: y }] });
  target.dispatchEvent({ type: 'touchend', changedTouches: [{ identifier: 1, clientX: endX, clientY: y }] });
}

test('1. 我 (me:main) KPI 跨视图跳转保留完整栈与 meStandalone 状态', (t) => {
  setupMockEnv(t, { homeMode: 'ios' });

  // mobile:home -> me:main (fromHome, standalone: true) -> cg:main (push: true)
  navigateTo('mobile:home');
  navigateTo('me:main', { fromHome: true, standalone: true });
  navigateTo('cg:main', { push: true });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:home', 'me:main', 'cg:main']);
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'me:main');
  assert.equal(uiState.meStandalone, true, 'returning to me:main from cg must preserve meStandalone=true');
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'mobile:home');

  // mobile:settings -> me:main (standalone: false) -> cg:main (push: true)
  navigateTo('mobile:settings', { root: true });
  navigateTo('me:main', { push: true, standalone: false });
  navigateTo('cg:main', { push: true });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:settings', 'me:main', 'cg:main']);
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'me:main');
  assert.equal(uiState.meStandalone, false);
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'mobile:settings');

  // me:main -> discover:moments (push: true) pops back to me:main (NOT discover:main or mobile:home)
  navigateTo('me:main', { root: true, standalone: true });
  navigateTo('discover:moments', { push: true });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['me:main', 'discover:moments']);
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'me:main');

  // me:main -> overlay:wallet -> overlay:transfer pops 1 level at a time
  navigateTo('overlay:wallet', { push: true });
  navigateTo('overlay:transfer', { push: true });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['me:main', 'overlay:wallet', 'overlay:transfer']);
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'overlay:wallet');
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'me:main');
});

test('2. 深层叠层、跨应用聊天、群成员私聊与电台设置保留父级栈帧', async (t) => {
  setupMockEnv(t, { homeMode: 'classic' });

  // feixun:chat(A) -> overlay:rp-detail -> overlay:wallet
  navigateTo('feixun:list', { root: true });
  navigateTo('feixun:chat', { push: true, charKey: 'yangyang' });
  navigateTo('overlay:rp-detail', { push: true });
  navigateTo('overlay:wallet', { push: true });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['feixun:list', 'feixun:chat', 'overlay:rp-detail', 'overlay:wallet']);
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'overlay:rp-detail');
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'feixun:chat');
  assert.equal(uiState.currentChatChar, 'yangyang');

  // feixun:chat(A) -> discover:forum (push: true, even with currentChatChar cleared during jump) -> goBack restores charKey
  uiState.currentChatChar = null;
  navigateTo('discover:forum', { push: true });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['feixun:list', 'feixun:chat', 'discover:forum']);
  assert.equal(goBack({ skipOnBack: true }), true);
  assert.equal(getCurrentRoute()?.routeId, 'feixun:chat');
  assert.equal(uiState.currentChatChar, 'yangyang');

  // feixun:chat(group_1) -> feixun:chat(char_b) (push: true) -> goBack restores group_1
  navigateTo('feixun:chat', { root: true, charKey: 'group_1' });
  navigateTo('feixun:chat', { push: true, charKey: 'char_b' });
  assert.deepEqual(getNavStack().map((f) => [f.routeId, f.params.charKey]), [['feixun:chat', 'group_1'], ['feixun:chat', 'char_b']]);
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'feixun:chat');
  assert.equal(uiState.currentChatChar, 'group_1');

  // overlay:wallet -> openTerminalToChat (push in place) -> goBack returns to overlay:wallet
  uiHooks.openChat = async (key, opts = {}) => {
    uiState.activeOverlayView = null;
    uiState.activeRootTab = 'feixun';
    uiState.activeSubView = 'chat';
    uiState.currentChatChar = key;
    reconcileUiState({ ...(opts.push ? { push: true } : {}), charKey: key });
  };
  navigateTo('me:main', { root: true });
  navigateTo('overlay:wallet', { push: true });
  await openTerminalToChat('group_1', { push: true });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['me:main', 'overlay:wallet', 'feixun:chat']);
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'overlay:wallet');

  // radio:main -> overlay:set-radio + reconcileUiState preserves radio:main underneath
  navigateTo('radio:main', { root: true });
  uiState.activeOverlayView = 'set-radio';
  reconcileUiState();
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['radio:main', 'overlay:set-radio']);
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'radio:main');

  // PC Settings Split sibling switch uses replace: true while preserving non-settings caller
  navigateTo('discover:moments', { root: true });
  navigateTo('overlay:set-moments', { push: true });
  navigateTo('overlay:set-general', { replace: true });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['discover:moments', 'overlay:set-general']);
  assert.equal(goBack(), true);
  assert.equal(getCurrentRoute()?.routeId, 'discover:moments');
});

test('3. 循环去重与 16 帧栈上限保底（保留根帧 index 0）', (t) => {
  setupMockEnv(t, { homeMode: 'ios' });

  // mobile:home -> me:main -> discover:moments -> me:main deduplicates earlier me:main
  navigateTo('mobile:home');
  navigateTo('me:main', { fromHome: true, standalone: true });
  navigateTo('discover:moments', { push: true });
  navigateTo('me:main', { push: true, standalone: true });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:home', 'discover:moments', 'me:main']);
  assert.deepEqual(getNavStack().map((f) => f.depth), [0, 1, 2]);

  // Pushing >16 distinct frames caps at 16 while preserving stack[0] = mobile:home
  navigateTo('mobile:home');
  for (let i = 1; i <= 20; i++) {
    const id = `test:view-${i}`;
    registerRoute(id, { kind: 'subview', domId: `fx-test-${i}`, depth: i });
    navigateTo(id, { push: true });
  }
  const capped = getNavStack();
  assert.equal(capped.length, 16);
  assert.equal(capped[0].routeId, 'mobile:home');
  assert.equal(capped[capped.length - 1].routeId, 'test:view-20');
  assert.deepEqual(capped.map((f) => f.depth), Array.from({ length: 16 }, (_, idx) => idx));
});

test('4. 顶栏返回键真值表、ESC 优先级、深栈标记与经典根切页重置', (t) => {
  const { panel } = setupMockEnv(t, { vpW: 1280, vpH: 800, homeMode: 'classic' });

  // shouldShowHeaderBack truth table
  assert.equal(shouldShowHeaderBack({ id: 'cg:main', showTabs: true }, { desktop: false, classic: true, isStacked: false }), false);
  assert.equal(shouldShowHeaderBack({ id: 'cg:main', showTabs: true }, { desktop: false, classic: true, isStacked: true }), true);
  assert.equal(shouldShowHeaderBack({ id: 'cg:main', showTabs: true }, { desktop: true, classic: true, isStacked: false }), false);
  assert.equal(shouldShowHeaderBack({ id: 'cg:main', showTabs: true }, { desktop: true, classic: true, isStacked: true }), true);
  assert.equal(shouldShowHeaderBack({ id: 'overlay:set-moments', overlayKey: 'set-moments' }, { desktop: true, classic: true, hasNonSettingsCaller: false }), false);
  assert.equal(shouldShowHeaderBack({ id: 'overlay:set-moments', overlayKey: 'set-moments' }, { desktop: true, classic: true, hasNonSettingsCaller: true }), true);
  assert.equal(shouldShowHeaderBack({ id: 'feixun:chat' }, { desktop: true, classic: true, hasPushedChatCaller: false }), false);
  assert.equal(shouldShowHeaderBack({ id: 'feixun:chat' }, { desktop: true, classic: true, hasPushedChatCaller: true }), true);

  // resolveRadioShowBack respects stacked navStack in PC Classic
  panel.classList.add('fx-pc-classic');
  navigateTo('radio:main', { root: true });
  assert.equal(resolveRadioShowBack(panel, false), false);
  navigateTo('me:main', { root: true });
  navigateTo('radio:main', { push: true });
  assert.equal(resolveRadioShowBack(panel, false), true);

  // resolvePcEscapeAction does not skip back to home when non-settings or pushed chat caller exists
  panel.classList.remove('fx-classic', 'fx-pc-classic');
  Object.assign(panel.dataset, { homeMode: 'ios', desktopHome: 'ios' });
  panel.classList.add('fx-pc-settings-split');
  navigateTo('discover:moments', { root: true });
  navigateTo('overlay:set-moments', { push: true });
  assert.equal(getNavStackFlags(getNavStack()).hasNonSettingsCaller, true);
  assert.equal(resolvePcEscapeAction(panel), 'ios');
  panel.classList.remove('fx-pc-settings-split');

  panel.classList.add('fx-split');
  navigateTo('me:main', { root: true });
  navigateTo('overlay:wallet', { push: true });
  navigateTo('feixun:chat', { push: true, charKey: 'yangyang' });
  assert.equal(getNavStackFlags(getNavStack()).hasPushedChatCaller, true);
  assert.equal(resolvePcEscapeAction(panel), 'ios');
  panel.classList.remove('fx-split');

  // syncPcShellState toggles fx-has-deep-stack on 2-frame stacked Classic root routes
  panel.classList.add('fx-classic', 'fx-pc-classic');
  Object.assign(panel.dataset, { homeMode: 'classic', desktopHome: 'classic' });
  navigateTo('me:main', { root: true });
  navigateTo('cg:main', { push: true });
  syncPcShellState(panel, { desktop: true, home: false, navStackLen: getNavStack().length, routeId: 'cg:main' });
  assert.equal(panel.classList.contains('fx-has-deep-stack'), true);

  // Top-level root switch resets stack to length 1 and clears fx-has-deep-stack
  navigateTo('cg:main', { root: true });
  syncPcShellState(panel, { desktop: true, home: false, navStackLen: getNavStack().length, routeId: 'cg:main' });
  assert.equal(getNavStack().length, 1);
  assert.equal(panel.classList.contains('fx-has-deep-stack'), false);

  // desktop-chat.css no longer uses legacy :has(#fx-view-forum.active) #fx-back-btn hack (L5 & L9)
  const css = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/desktop-chat.css'), 'utf8');
  assert.doesNotMatch(css, /:has\(#fx-view-forum\.active\)\s*#fx-back-btn/);
});

test('5. 手机端右滑返回与经典根页签横向滑动严格互斥，#fx-view-home 永不拦截', (t) => {
  // Static check: panel.html has data-swipe-back="1" on all 4 root views
  const panelHtml = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/templates/panel.html'), 'utf8');
  for (const id of ['fx-view-list', 'fx-view-cg', 'fx-view-discover', 'fx-view-settings']) {
    assert.match(panelHtml, new RegExp(`id="${id}"[^>]*data-swipe-back="1"`), `${id} must have data-swipe-back="1"`);
  }

  const { panel, views, bottomTabs } = setupMockEnv(t, { vpW: 390, vpH: 844, homeMode: 'classic' });
  uiHooks.renderContactList = (navOpts = {}) => {
    uiState.activeRootTab = 'feixun';
    uiState.activeSubView = 'list';
    reconcileUiState(navOpts);
  };
  uiHooks.renderMeTab = () => {};
  uiHooks.renderCgTab = () => {};
  uiHooks.renderMobileHome = () => {};

  const store = new DisposableStore();
  t.after(() => store.dispose());
  bindRootTabSwipe(store);
  bindSwipeBackViews(store);

  // A) Classic depth 0 on cg:main -> bindRootTabSwipe switches to feixun, bindSwipeBackViews declines
  navigateTo('cg:main', { root: true });
  assert.equal(views['fx-view-cg'].classList.contains('active'), true);
  swipeRight(views['fx-view-cg']);
  assert.equal(getCurrentRoute()?.routeId, 'feixun:list', 'Classic depth-0 right-swipe on cg must switch root tab to feixun');
  assert.equal(getNavStack().length, 1);

  // B) Classic stacked ['mobile:settings', 'me:main', 'cg:main'] -> bindRootTabSwipe declines, bindSwipeBackViews pops to me:main
  navigateTo('mobile:settings', { root: true });
  navigateTo('me:main', { push: true, standalone: false });
  navigateTo('cg:main', { push: true });
  swipeRight(views['fx-view-cg']);
  assert.equal(getCurrentRoute()?.routeId, 'me:main', 'Classic stacked right-swipe on cg must pop back to me:main');
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:settings', 'me:main']);
  assert.equal(bottomTabs.style.display, 'none', 'Bottom tabs must stay hidden while stacked');
  handleHeaderBack();
  assert.equal(getCurrentRoute()?.routeId, 'mobile:settings');
  assert.equal(bottomTabs.style.display, 'flex', 'Bottom tabs must reappear at Classic depth 0');

  // C) iOS mode ['mobile:home', 'cg:main'] -> bindRootTabSwipe declines, bindSwipeBackViews pops to mobile:home
  panel.classList.remove('fx-classic');
  Object.assign(panel.dataset, { homeMode: 'ios', phoneHome: 'ios' });
  navigateTo('mobile:home');
  navigateTo('cg:main', { fromHome: true });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:home', 'cg:main']);
  swipeRight(views['fx-view-cg']);
  assert.equal(getCurrentRoute()?.routeId, 'mobile:home', 'iOS right-swipe on cg must pop back to mobile:home');

  // D) On #fx-view-home, bindSwipeBackViews ALWAYS declines (stays on mobile:home)
  swipeRight(views['fx-view-home']);
  assert.equal(getCurrentRoute()?.routeId, 'mobile:home');
  assert.equal(getNavStack().length, 1);

  // Verify openOverlayView pushes by default and supports replace: true
  navigateTo('me:main', { root: true });
  openOverlayView('wallet');
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['me:main', 'overlay:wallet']);
  openOverlayView('transfer');
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['me:main', 'overlay:wallet', 'overlay:transfer']);
  handleHeaderBack();
  assert.equal(getCurrentRoute()?.routeId, 'overlay:wallet');
  openOverlayView('set-general', { replace: true });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['me:main', 'overlay:set-general']);
  switchRootTab('cg');
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['cg:main']);
});

test('6. 手机端（390×844）实时切换 手机桌面 ↔ 经典布局 重建导航栈、零多余动画且返回键/底栏精确', (t) => {
  const { panel, views, bottomTabs, backBtn } = setupMockEnv(t, { vpW: 390, vpH: 844, homeMode: 'ios' });
  uiHooks.renderMeTab = () => {};
  uiHooks.renderMobileHome = () => {};
  const store = new DisposableStore();
  t.after(() => store.dispose());
  bindPcShellFeatures(store, panel, {
    fxApplyAppearanceConfig, isPanelVisible, syncHeaderAndViews, fxApplyPanelPosition: () => {},
    executeCloseTerminal: () => {}, switchRootTab, applyUnifiedTheme: () => {}, openOverlayView,
  });

  // A) Mobile Phone-Home -> 设置 -> 通用设置: ['mobile:home', 'mobile:settings', 'overlay:set-general']
  switchRootTab('home');
  switchRootTab('settings', { fromHome: true });
  openOverlayView('set-general');
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:home', 'mobile:settings', 'overlay:set-general']);

  // Live switch 手机桌面 -> 经典布局
  views['fx-view-set-general'].classList.add('fx-anim-slide-in');
  panel.dispatchEvent({ type: 'change', target: { checked: true, name: 'fx-phone-home', value: 'classic' } });
  assert.equal(panel.classList.contains('fx-classic'), true);
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:settings', 'overlay:set-general'], 'leading mobile:home must be stripped');
  assert.equal(views['fx-view-set-general'].classList.contains('fx-anim-slide-in'), false, '0 spurious enter animations on live switch');
  assert.equal(backBtn.style.display !== 'none', true, 'back button stays visible inside overlay:set-general');

  // Tap < -> pops cleanly to Classic root mobile:settings with 4 bottom tabs visible & back button hidden
  handleHeaderBack();
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:settings']);
  assert.equal(backBtn.style.display, 'none', '#fx-back-btn must hide at Classic mobile:settings root');
  assert.equal(bottomTabs.style.display, 'flex', 'all 4 #fx-bottom-tabs must reappear at Classic mobile:settings root');

  // Tapping < again at Classic root must NOT strand user on #fx-view-home
  handleHeaderBack();
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:settings']);
  assert.equal(views['fx-view-home'].classList.contains('active'), false);

  // B) Reverse live switch inside Mobile Classic 设置 -> 通用设置: 经典布局 -> 手机桌面
  openOverlayView('set-general');
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:settings', 'overlay:set-general']);
  views['fx-view-set-general'].classList.add('fx-anim-slide-in');
  panel.dispatchEvent({ type: 'change', target: { checked: true, name: 'fx-phone-home', value: 'ios' } });
  assert.equal(panel.classList.contains('fx-classic'), false);
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:home', 'mobile:settings', 'overlay:set-general'], 'mobile:home must be prepended');
  assert.equal(views['fx-view-set-general'].classList.contains('fx-anim-slide-in'), false, '0 spurious enter animations on reverse switch');

  // Tap < -> 设置 (back visible, bottom tabs hidden) -> tap < -> 手机桌面 (back hidden)
  handleHeaderBack();
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:home', 'mobile:settings']);
  assert.equal(backBtn.style.display !== 'none', true, '#fx-back-btn must remain visible on mobile:settings under Phone-Home');
  assert.equal(bottomTabs.style.display, 'none', '#fx-bottom-tabs must stay hidden under Phone-Home');
  handleHeaderBack();
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:home']);
  assert.equal(backBtn.style.display, 'none', '#fx-back-btn must hide on mobile:home');
});

test('7. PC 宽屏（1440×900）实时切换 手机桌面 ↔ 经典布局 无残留返回键、零多余动画且双向回退精确', (t) => {
  const { panel, views, backBtn } = setupMockEnv(t, { vpW: 1440, vpH: 900, homeMode: 'ios' });
  panel.classList.add('fx-desktop');
  uiHooks.renderContactList = (navOpts = {}) => {
    uiState.activeRootTab = 'feixun';
    uiState.activeSubView = 'list';
    reconcileUiState(navOpts);
  };
  uiHooks.renderMobileHome = () => {};
  const store = new DisposableStore();
  t.after(() => store.dispose());
  bindPcShellFeatures(store, panel, {
    fxApplyAppearanceConfig, isPanelVisible, syncHeaderAndViews, fxApplyPanelPosition: () => {},
    executeCloseTerminal: () => {}, switchRootTab, applyUnifiedTheme: () => {}, openOverlayView,
  });

  // A) PC Wide Phone-Home -> 通用设置: ['mobile:home', 'overlay:set-general']
  switchRootTab('home');
  uiState.activeRootTab = 'settings';
  openOverlayView('set-general');
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:home', 'overlay:set-general']);
  assert.equal(backBtn.style.display !== 'none', true, 'Phone-Home PC Wide Settings shows back button');

  // Live switch 手机桌面 -> 经典布局: rebases to single clean root ['overlay:set-general'] (NO feixun:list underneath!)
  views['fx-view-set-general'].classList.add('fx-anim-peer-in');
  panel.dispatchEvent({ type: 'change', target: { checked: true, name: 'fx-desktop-home', value: 'classic' } });
  assert.equal(panel.classList.contains('fx-pc-classic'), true);
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['overlay:set-general'], 'must rebase to single root frame, not [feixun:list, overlay:set-general]');
  assert.equal(getNavStackFlags(getNavStack()).hasNonSettingsCaller, false);
  assert.equal(panel.classList.contains('fx-has-deep-stack'), false);
  assert.equal(backBtn.style.display, 'none', '#fx-back-btn must be hidden in Classic PC Wide Settings');
  assert.equal(views['fx-view-set-general'].classList.contains('fx-anim-peer-in'), false, '0 spurious animations on PC live switch');

  // B) Reverse live switch inside PC Wide Classic 通用设置: 经典布局 -> 手机桌面
  views['fx-view-set-general'].classList.add('fx-anim-peer-in');
  panel.dispatchEvent({ type: 'change', target: { checked: true, name: 'fx-desktop-home', value: 'ios' } });
  assert.equal(panel.classList.contains('fx-pc-classic'), false);
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:home', 'overlay:set-general'], 'must rebase to [mobile:home, curRoute]');
  assert.equal(backBtn.style.display !== 'none', true, '#fx-back-btn must appear in Phone-Home PC Wide Settings');
  assert.equal(views['fx-view-set-general'].classList.contains('fx-anim-peer-in'), false, '0 spurious animations on PC reverse live switch');

  // Clicking < returns directly to 手机桌面
  handleHeaderBack();
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:home']);
  assert.equal(backBtn.style.display, 'none');

  // C) Switching to classic while directly on mobile:home cleanly root-switches to feixun:list
  panel.dispatchEvent({ type: 'change', target: { checked: true, name: 'fx-desktop-home', value: 'classic' } });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['feixun:list']);
  assert.equal(backBtn.style.display, 'none');

  // Direct unit check on rebaseNavStackForHomeMode fallback when mobile classic has bare overlay
  navigateTo('overlay:set-general', { root: true });
  rebaseNavStackForHomeMode('classic', { pcWide: false, settingsRoute: true });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:settings', 'overlay:set-general']);
});

test('8. R7 三态导航拓扑、L1-L7/L9 根治与 Contract B switchHomeMode 全覆盖', (t) => {
  const { doc, win, panel, views, backBtn } = setupMockEnv(t, { vpW: 1440, vpH: 900, homeMode: 'classic' });
  panel.classList.add('fx-desktop', 'fx-pc-wide', 'fx-pc-classic');
  uiHooks.renderContactList = (navOpts = {}) => { uiState.activeRootTab = 'feixun'; uiState.activeSubView = 'list'; reconcileUiState(navOpts); };
  uiHooks.renderDiscoverTab = () => {};
  uiHooks.renderMomentsView = () => {};
  uiHooks.renderForumView = () => {};
  uiHooks.renderBountyView = () => {};
  uiHooks.renderMeTab = () => {};
  uiHooks.renderCgTab = () => {};
  uiHooks.renderMobileHome = () => {};

  // 1) resolveNavTopology 3 states
  assert.equal(resolveNavTopology(panel, true), 'pc-classic-wide');
  assert.equal(resolveNavTopology(panel, false), 'classic-compact');
  panel.dataset.pcCompanion = 'float';
  assert.equal(resolveNavTopology(panel, true), 'classic-compact');
  delete panel.dataset.pcCompanion;
  panel.dataset.homeMode = 'ios';
  assert.equal(resolveNavTopology(panel, true), 'ios');
  panel.dataset.homeMode = 'classic';

  // 2) L1: discover:bounty under pc-classic-wide mounts directly at root without phantom discover:main
  navigateTo('discover:bounty');
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['discover:bounty']);
  assert.equal(resolveParentRouteId({ id: 'discover:bounty', rootTab: 'discover' }, { topology: 'pc-classic-wide', navStack: [] }), null);
  assert.equal(resolveViewShowBack('discover:bounty', { panel, desktop: true }), false);

  // 3) L2: closed-panel openDiscoverEntry in index.js never leaks discover:main under pc-classic-wide or ios
  const indexSrc = fs.readFileSync(path.join(ROOT, 'packages/terminal/index.js'), 'utf8');
  assert.match(indexSrc, /const openTab = topology === 'ios' \? 'home' : topology === 'pc-classic-wide' \? 'feixun' : 'discover';/);
  assert.match(indexSrc, /if \(topology === 'pc-classic-wide'\) finalOpts = \{ root: true, \.\.\.finalOpts \};/);
  assert.match(indexSrc, /openRadioSubView: \(opts\) => openDiscoverEntry\('radio',/);

  // 4) L3 & L4: M1-W -> M1-C -> M1-W layout transitions + handleViewportChange + Contract B switchHomeMode
  const store = new DisposableStore();
  t.after(() => store.dispose());
  bindPcShellFeatures(store, panel, {
    fxApplyAppearanceConfig, isPanelVisible, syncHeaderAndViews, fxApplyPanelPosition: () => {},
    executeCloseTerminal: () => {}, switchRootTab, applyUnifiedTheme: () => {}, openOverlayView,
  });
  assert.equal(typeof uiHooks.switchHomeMode, 'function', 'Contract B must expose uiHooks.switchHomeMode');

  // M1-W -> M1-C on discover:moments rebases to ['discover:main', 'discover:moments']
  navigateTo('discover:moments');
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['discover:moments']);
  panel.dataset.pcCompanion = 'float';
  rebaseNavStackForLayout({ mode: 'classic', pcWide: false, settingsRoute: false });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['discover:main', 'discover:moments']);
  assert.equal(resolveViewShowBack('discover:moments', { panel, desktop: true }), true);
  assert.equal(goBack(), true);
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['discover:main']);

  // M1-C -> M1-W on bare discover:main redirects cleanly to ['discover:moments']
  delete panel.dataset.pcCompanion;
  rebaseNavStackForLayout({ mode: 'classic', pcWide: true, settingsRoute: false });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['discover:moments']);
  assert.equal(uiState.activeDiscoverSubView, 'moments');

  // M1-W -> M1-C on overlay:set-general and radio:main
  navigateTo('overlay:set-general', { root: true });
  rebaseNavStackForLayout({ mode: 'classic', pcWide: false, settingsRoute: true });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:settings', 'overlay:set-general']);
  navigateTo('radio:main', { root: true });
  rebaseNavStackForLayout({ mode: 'classic', pcWide: false, settingsRoute: false });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['discover:main', 'radio:main']);

  // handleViewportChange from PC Classic Wide (discover:moments) -> Phone Classic (<640px)
  navigateTo('discover:moments', { root: true });
  views['fx-view-moments'].classList.add('fx-anim-peer-in');
  win.innerWidth = 390;
  win.matchMedia = (q) => ({ matches: q.includes('max-width') });
  handleViewportChange(panel, { fxApplyAppearanceConfig, isPanelVisible, syncHeaderAndViews, fxApplyPanelPosition: () => {}, switchRootTab });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['discover:main', 'discover:moments']);
  assert.equal(views['fx-view-moments'].classList.contains('fx-anim-peer-in'), false);
  assert.equal(backBtn.style.display !== 'none', true);
  win.innerWidth = 1440;
  win.matchMedia = () => ({ matches: false });
  handleViewportChange(panel, { fxApplyAppearanceConfig, isPanelVisible, syncHeaderAndViews, fxApplyPanelPosition: () => {}, switchRootTab });
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['discover:moments']);
  assert.equal(backBtn.style.display, 'none');

  // Contract B: uiHooks.switchHomeMode('ios') -> 'classic' persists preference & syncs radios
  const lsMap = new Map();
  win.localStorage = { getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null), setItem: (k, v) => lsMap.set(k, String(v)), removeItem: (k) => lsMap.delete(k) };
  const rIos = makeEl('input', { attrs: { type: 'radio', name: 'fx-desktop-home', value: 'ios' }, ownerDocument: doc });
  const rClassic = makeEl('input', { attrs: { type: 'radio', name: 'fx-desktop-home', value: 'classic' }, ownerDocument: doc });
  rIos.value = 'ios'; rClassic.value = 'classic'; rIos.checked = false; rClassic.checked = true;
  panel.appendChild(rIos); panel.appendChild(rClassic);
  uiHooks.switchHomeMode('ios');
  assert.equal(panel.dataset.homeMode, 'ios');
  assert.equal(lsMap.get('wuwa.fx.desktopHome'), 'ios');
  assert.equal(rIos.checked, true);
  assert.equal(rClassic.checked, false);
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:home', 'discover:moments']);
  uiHooks.switchHomeMode('classic');
  assert.equal(panel.dataset.homeMode, 'classic');
  assert.equal(lsMap.get('wuwa.fx.desktopHome'), 'classic');
  assert.equal(rIos.checked, false);
  assert.equal(rClassic.checked, true);
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['discover:moments']);

  // 5) L5 & L9: forum / cg / radio all use resolveViewShowBack; cg preserveHomeRoot works in iOS
  assert.equal(resolveViewShowBack('discover:forum', { panel, desktop: true, navStack: [{ routeId: 'discover:forum' }] }), false);
  assert.equal(resolveViewShowBack('discover:forum', { panel, desktop: true, navStack: [{ routeId: 'feixun:chat' }, { routeId: 'discover:forum' }] }), true);
  assert.equal(resolveViewShowBack('cg:main', { panel, desktop: true, navStack: [{ routeId: 'cg:main' }] }), false);
  assert.equal(resolveViewShowBack('cg:main', { panel, desktop: true, navStack: [{ routeId: 'me:main' }, { routeId: 'cg:main' }] }), true);
  panel.dataset.homeMode = 'ios';
  panel.classList.remove('fx-classic', 'fx-pc-classic');
  uiState.activeRootTab = 'cg';
  uiState.activeOverlayView = null;
  uiState.preserveHomeRoot = true;
  reconcileUiState();
  uiState.preserveHomeRoot = false;
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:home', 'cg:main']);

  // 6) L6: fromDiscover chat buildExpectedChain never injects discover:main under pc-classic-wide
  panel.dataset.homeMode = 'classic';
  panel.classList.add('fx-classic', 'fx-pc-classic');
  uiState.chatReturnTarget = { type: 'moments', scrollTop: 120 };
  uiState.activeRootTab = 'feixun';
  uiState.activeSubView = 'chat';
  uiState.currentChatChar = 'yangyang';
  reconcileUiState();
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['discover:moments', 'feixun:chat']);
  uiState.chatReturnTarget = null;

  // 7) L7: radio-host.js pendingOpen preserves { root: true } across async exit -> onHostClosed
  const rHost = createRadioHost({ disposables: store });
  const rView = views['fx-view-radio'];
  const openedCalls = [];
  doc.createElement = (tag) => {
    const el = makeEl(tag, { ownerDocument: doc });
    const origQs = el.querySelector.bind(el);
    el.querySelector = (s) => (s === '#fx-view-radio' ? rView : origQs(s));
    return el;
  };
  rHost.mount(panel);
  delete doc.createElement;
  rHost.attachApp({
    open(o) { openedCalls.push(o); },
    close() {},
    setTheme() {},
    getState() { return { appOpen: false }; },
    getHeaderMeta() { return { title: '先约电台', actions: [] }; },
  });
  navigateTo('me:main', { root: true });
  rView.classList.add('is-exiting');
  assert.equal(rHost.open({ source: 'discover', root: true }), true);
  rView.classList.remove('is-exiting');
  let rafCb = null;
  win.requestAnimationFrame = (fn) => { rafCb = fn; };
  rHost.onHostClosed();
  assert.equal(typeof rafCb, 'function');
  rafCb();
  assert.deepEqual(getNavStack().map((f) => f.routeId), ['radio:main'], 'pendingOpen must preserve root: true');
  assert.equal(typeof computeRebasedNavStack, 'function');

  // Dispose clears uiHooks.switchHomeMode
  store.dispose();
  assert.equal(uiHooks.switchHomeMode, null);
});
