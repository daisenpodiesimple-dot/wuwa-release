import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DisposableStore } from '../shared/utils/dom.js';
import { ALLOWED_GLOBAL_KEYS } from '../shared/contracts/registry.js';
import { uiState } from '../packages/terminal/core/state.js';
import { bindSwipeGesture } from '../packages/terminal/ui/kit/gestures.js';
import { bindRootTabSwipe, bindSwipeBackViews } from '../packages/terminal/ui/tab-swipe.js';
import { syncPcDialogHost, closePcDialogHost } from '../packages/terminal/ui/shell/pc-dialog-host.js';
import { bindPcCompanionControls } from '../packages/terminal/ui/shell/pc-companion.js';
import { attachBackdropClickGuard, openModal, openSheet } from '../packages/terminal/ui/kit/dialog.js';
import { getDefaultOverlayStack, resetOverlayStack } from '../packages/terminal/ui/kit/overlay-stack.js';
import { bindGlobalOverlayHandlers, openFxModal, openFxSheet } from '../packages/terminal/ui/kit/overlay.js';
import { registerRoute, resetRouter, navigateTo, getNavStack, setRouteRenderer } from '../packages/terminal/ui/shell/shell-router.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const RT_KEY = ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME;
const toCamel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

function matchSimple(el, sel) {
  const s = sel.trim();
  if (!s) return false;
  let rest = s;
  const tagMatch = rest.match(/^([a-zA-Z0-9_-]+)/);
  if (tagMatch) {
    if (el.tagName !== tagMatch[1].toUpperCase()) return false;
    rest = rest.slice(tagMatch[0].length);
  }
  const tokens = rest.match(/#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|\[[^\]]+\]/g) || [];
  if (tokens.join('') !== rest) return false;
  for (const tok of tokens) {
    if (tok.startsWith('#')) { if (el.id !== tok.slice(1)) return false; }
    else if (tok.startsWith('.')) { if (!el.classList.contains(tok.slice(1))) return false; }
    else if (tok.startsWith('[')) {
      const m = tok.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      if (!m) return false;
      const val = el.getAttribute(m[1]);
      if (m[2] !== undefined ? val !== m[2] : val === null) return false;
    }
  }
  return true;
}

function matchSelectorList(el, sel) {
  return String(sel || '').split(',').some((part) => {
    const chain = part.trim().split(/\s+/).filter(Boolean);
    if (!chain.length || !matchSimple(el, chain[chain.length - 1])) return false;
    let cur = el.parentNode;
    for (let i = chain.length - 2; i >= 0; i--) {
      while (cur && cur.nodeType === 1 && !matchSimple(cur, chain[i])) cur = cur.parentNode;
      if (!cur || cur.nodeType !== 1) return false;
      cur = cur.parentNode;
    }
    return true;
  });
}

function createEnv({ phone = false, selection = '' } = {}) {
  const state = { phone, selection };
  const doc = { activeElement: null, defaultView: null, _l: [] };
  class El {
    constructor(tag) {
      Object.assign(this, {
        nodeType: 1, tagName: tag.toUpperCase(), ownerDocument: doc, id: '', _cls: new Set(), attrs: new Map(), dataset: {},
        children: [], parentNode: null, _l: [], scrollLeft: 0, scrollWidth: 0, clientWidth: 0, offsetWidth: 360, offsetHeight: 640, offsetTop: 0,
        style: { display: '', zIndex: '', transform: '', opacity: '', transition: '', willChange: '', setProperty(k, v) { this[k] = String(v); }, removeProperty(k) { delete this[k]; } },
      });
      this.classList = {
        add: (...cs) => cs.forEach((c) => c && this._cls.add(c)),
        remove: (...cs) => cs.forEach((c) => this._cls.delete(c)),
        contains: (c) => this._cls.has(c),
        toggle: (c, f) => (f === undefined ? !this._cls.delete(c) && (this._cls.add(c), true) : (f ? (this._cls.add(c), true) : (this._cls.delete(c), false))),
      };
    }
    get parentElement() { return this.parentNode?.nodeType === 1 ? this.parentNode : null; }
    get className() { return [...this._cls].join(' '); }
    set className(v) { this._cls = new Set(String(v || '').trim().split(/\s+/).filter(Boolean)); }
    set innerHTML(html) {
      this.children = [];
      const stack = [this];
      for (const m of String(html || '').matchAll(/<\/([a-z0-9-]+)>|<([a-z0-9-]+)([^>]*)>/gi)) {
        if (m[1]) { if (stack.length > 1) stack.pop(); continue; }
        const el = doc.createElement(m[2]);
        for (const a of (m[3] || '').matchAll(/([a-z0-9_-]+)(?:="([^"]*)")?/gi)) el.setAttribute(a[1], a[2] ?? '');
        stack[stack.length - 1].appendChild(el);
        if (!/\/$/.test(m[3] || '') && !['input', 'img', 'br', 'hr', 'path'].includes(m[2].toLowerCase())) stack.push(el);
      }
    }
    get isConnected() { let p = this; while (p) { if (p === doc.documentElement) return true; p = p.parentNode; } return false; }
    setAttribute(k, v) {
      const sv = String(v); this.attrs.set(k, sv);
      if (k === 'id') this.id = sv; else if (k === 'class') this.className = sv;
      else if (k.startsWith('data-')) this.dataset[toCamel(k.slice(5))] = sv;
    }
    getAttribute(k) {
      if (k === 'id') return this.id || null; if (k === 'class') return this.className || null;
      if (k.startsWith('data-') && this.dataset[toCamel(k.slice(5))] !== undefined) return this.dataset[toCamel(k.slice(5))];
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    removeAttribute(k) { this.attrs.delete(k); if (k.startsWith('data-')) delete this.dataset[toCamel(k.slice(5))]; }
    appendChild(c) { c.parentNode?.removeChild?.(c); c.parentNode = this; this.children.push(c); return c; }
    prepend(c) { c.parentNode?.removeChild?.(c); c.parentNode = this; this.children.unshift(c); return c; }
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) { this.children.splice(i, 1); c.parentNode = null; } return c; }
    remove() { this.parentNode?.removeChild(this); }
    contains(o) { let cur = o; while (cur) { if (cur === this) return true; cur = cur.parentNode; } return false; }
    getBoundingClientRect() { return { left: 0, right: this.offsetWidth || 360, top: 0, bottom: 640, width: this.offsetWidth || 360, height: 640 }; }
    matches(sel) { return matchSelectorList(this, sel); }
    closest(sel) { let c = this; while (c && c.nodeType === 1) { if (c.matches(sel)) return c; c = c.parentNode; } return null; }
    querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.children) { if (c.matches(sel)) out.push(c); walk(c); } }; walk(this); return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(t, fn, opt) { this._l.push({ t, fn, cap: typeof opt === 'boolean' ? opt : Boolean(opt?.capture) }); }
    removeEventListener(t, fn, opt) { const cap = typeof opt === 'boolean' ? opt : Boolean(opt?.capture); this._l = this._l.filter((x) => !(x.t === t && x.fn === fn && x.cap === cap)); }
    dispatchEvent(ev) {
      ev.target ??= this; ev.defaultPrevented = false; ev.preventDefault = () => { ev.defaultPrevented = true; };
      ev.stopPropagation = () => { ev._stop = true; }; ev.stopImmediatePropagation = () => { ev._stop = ev._imm = true; };
      const chain = []; for (let p = this; p; p = p.parentNode) chain.push(p); chain.push(doc);
      const run = (node, cap) => { for (const h of [...node._l]) if (h.t === ev.type && h.cap === cap && !ev._imm) { ev.currentTarget = node; h.fn.call(node, ev); } };
      for (let i = chain.length - 1; i >= 0 && !ev._stop; i--) run(chain[i], true);
      for (let i = 0; i < (ev.bubbles === false ? 1 : chain.length) && !ev._stop; i++) run(chain[i], false);
      return !ev.defaultPrevented;
    }
  }
  doc.documentElement = new El('html');
  doc.body = new El('body');
  doc.documentElement.appendChild(doc.body);
  doc.createElement = (tag) => new El(tag);
  doc.getElementById = (id) => doc.documentElement.querySelector(`#${id}`);
  doc.querySelector = (sel) => doc.documentElement.querySelector(sel);
  doc.querySelectorAll = (sel) => doc.documentElement.querySelectorAll(sel);
  doc.addEventListener = (t, fn, opt) => doc._l.push({ t, fn, cap: typeof opt === 'boolean' ? opt : Boolean(opt?.capture) });
  doc.removeEventListener = (t, fn, opt) => { const cap = typeof opt === 'boolean' ? opt : Boolean(opt?.capture); doc._l = doc._l.filter((x) => !(x.t === t && x.fn === fn && x.cap === cap)); };
  doc.getSelection = () => ({ toString: () => state.selection });
  const win = {
    document: doc, parent: null, setTimeout, clearTimeout,
    matchMedia: () => ({ matches: state.phone }),
    getSelection: () => ({ toString: () => state.selection }),
    getComputedStyle: () => ({ overflowX: '', overflow: '', backgroundColor: 'rgb(255, 255, 255)' }),
    addEventListener: (t, fn, opt) => doc.addEventListener(t, fn, opt),
    removeEventListener: (t, fn, opt) => doc.removeEventListener(t, fn, opt),
  };
  win.parent = win; doc.defaultView = win;

  const p$ = (selOrEl) => {
    const els = !selOrEl ? [] : typeof selOrEl === 'string' ? doc.querySelectorAll(selOrEl) : selOrEl._isJq ? selOrEl._els : [selOrEl];
    const jq = {
      _isJq: true, _els: els, length: els.length,
      is: (expr) => expr === ':visible' ? els.some((e) => e.style.display !== 'none' && !e.classList.contains('hidden')) : false,
      hasClass: (c) => els.some((e) => e.classList.contains(c)),
      addClass: (cs) => { els.forEach((e) => String(cs).split(/\s+/).forEach((c) => e.classList.add(c))); return jq; },
      removeClass: (cs) => { els.forEach((e) => String(cs).split(/\s+/).forEach((c) => e.classList.remove(c))); return jq; },
      toggleClass: (c, f) => { els.forEach((e) => e.classList.toggle(c, f)); return jq; },
      removeAttr: (k) => { els.forEach((e) => e.removeAttribute(k)); return jq; },
      attr: (k, v) => (v === undefined ? els[0]?.getAttribute?.(k) : (els.forEach((e) => e.setAttribute(k, v)), jq)),
      closest: (s) => p$(els[0]?.closest?.(s) || null),
      each: (fn) => { els.forEach((e, i) => fn.call(e, i, e)); return jq; },
      find: (s) => p$(els.flatMap((e) => e.querySelectorAll?.(s) || [])),
      hide: () => { els.forEach((e) => { e.style.display = 'none'; }); return jq; },
      show: () => { els.forEach((e) => { e.style.display = ''; }); return jq; },
      toggle: (f) => { els.forEach((e) => { e.style.display = f ? '' : 'none'; }); return jq; },
      remove: () => { els.forEach((e) => e.remove?.()); return jq; },
      text: (v) => (v === undefined ? '' : jq),
      html: () => jq,
      append: () => jq,
      empty: () => jq,
      css: () => jq,
      outerWidth: () => els[0]?.offsetWidth || 360,
      outerHeight: () => els[0]?.offsetHeight || 640,
      toArray: () => [...els],
      trigger: () => jq,
      on(evType, sel, fn) {
        if (typeof sel === 'function') { els.forEach((e) => e.addEventListener(evType, sel)); return jq; }
        els.forEach((e) => e.addEventListener(evType, (ev) => {
          const hit = ev.target?.closest?.(sel);
          if (hit && e.contains(hit)) fn.call(hit, ev);
        }));
        return jq;
      },
    };
    els.forEach((e, i) => { jq[i] = e; });
    return jq;
  };
  return { doc, win, p$, state };
}

function withEnv(opts, fn) {
  const saved = { window: globalThis.window, document: globalThis.document, $: globalThis.$, rt: globalThis[RT_KEY] };
  const env = createEnv(opts);
  globalThis.window = env.win; globalThis.document = env.doc; globalThis.$ = env.p$;
  return Promise.resolve().then(() => fn(env)).finally(() => {
    try { resetOverlayStack(); } catch {}
    try { resetRouter(); } catch {}
    for (const [k, v] of [['window', saved.window], ['document', saved.document], ['$', saved.$], [RT_KEY, saved.rt]]) {
      if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
    }
  });
}

const fire = (el, type, extra = {}) => { const ev = { type, bubbles: true, ...extra }; el.dispatchEvent(ev); return ev; };

function pointerSwipe(el, pointerType, dx, { isPrimary = true, pointerId = 7 } = {}) {
  fire(el, 'pointerdown', { pointerType, pointerId, isPrimary, button: 0, clientX: 40, clientY: 120 });
  fire(el, 'pointermove', { pointerType, pointerId, isPrimary, clientX: 40 + dx * 0.5, clientY: 122 });
  fire(el, 'pointerup', { pointerType, pointerId, isPrimary, clientX: 40 + dx, clientY: 122 });
}

function touchSwipe(el, dx) {
  fire(el, 'touchstart', { touches: [{ identifier: 2, clientX: 40, clientY: 120 }] });
  fire(el, 'touchmove', { touches: [{ identifier: 2, clientX: 40 + dx * 0.5, clientY: 122 }], cancelable: true });
  fire(el, 'touchend', { changedTouches: [{ identifier: 2, clientX: 40 + dx, clientY: 122 }] });
}

test('gestures.js: mouse:false 严格只放行主触控 touch，拦截 mouse/pen/空值与副指', async () => {
  await withEnv({ phone: true }, ({ doc, win }) => {
    const box = doc.createElement('div');
    doc.body.appendChild(box);
    const commits = [];
    const stop = bindSwipeGesture(box, { win, direction: 'right', mouse: false, threshold: 40, onCommit: (d) => commits.push(d) });
    pointerSwipe(box, 'mouse', 90);
    pointerSwipe(box, 'pen', 90);
    pointerSwipe(box, '', 90);
    pointerSwipe(box, undefined, 90);
    pointerSwipe(box, 'touch', 90, { isPrimary: false });
    assert.deepEqual(commits, []);
    pointerSwipe(box, 'touch', 90, { isPrimary: true });
    assert.deepEqual(commits, ['prev']);
    stop();
  });
});

test('tab-swipe.js: PC 四种窗口模式下任何指针/触屏右滑与左右切页均不触发，仅手机视口触屏可用', async () => {
  await withEnv({ phone: false }, ({ doc, state }) => {
    const backdrop = doc.createElement('div'); backdrop.id = 'fx-backdrop';
    const panel = doc.createElement('div'); panel.id = 'fx-main-panel'; panel.style.display = 'block';
    const unauth = doc.createElement('div'); unauth.id = 'fx-unauth-mask'; unauth.style.display = 'none';
    const listView = doc.createElement('div'); listView.id = 'fx-view-list'; listView.className = 'fx-view active'; listView.setAttribute('data-swipe-back', '1');
    const chatView = doc.createElement('div'); chatView.id = 'fx-view-chat'; chatView.className = 'fx-view'; chatView.setAttribute('data-swipe-back', '1');
    const msgBubble = doc.createElement('div'); msgBubble.className = 'fx-msg-bubble'; chatView.appendChild(msgBubble);
    const cgView = doc.createElement('div'); cgView.id = 'fx-view-cg'; cgView.className = 'fx-view';
    const discView = doc.createElement('div'); discView.id = 'fx-view-discover'; discView.className = 'fx-view';
    const setView = doc.createElement('div'); setView.id = 'fx-view-settings'; setView.className = 'fx-view';
    [unauth, listView, chatView, cgView, discView, setView].forEach((n) => panel.appendChild(n));
    backdrop.appendChild(panel); doc.body.appendChild(backdrop);

    const prevUi = { tab: uiState.activeRootTab, sub: uiState.activeSubView, ov: uiState.activeOverlayView };
    registerRoute('feixun:list', { domId: 'fx-view-list', rootTab: 'feixun', depth: 0 });
    registerRoute('feixun:chat', { domId: 'fx-view-chat', rootTab: 'feixun', depth: 1 });
    registerRoute('cg:main', { domId: 'fx-view-cg', rootTab: 'cg', depth: 0 });
    setRouteRenderer(() => {});

    const store = new DisposableStore();
    try {
      bindRootTabSwipe(store);
      bindSwipeBackViews(store);

      // 1. 验证 PC 四种模式（居中大窗 / 自由悬浮 / 左侧伴随 / 右侧伴随）均完全拦截右滑返回
      const pcModes = [
        { name: '居中大窗', cls: ['fx-desktop', 'fx-pc-wide', 'fx-classic'], mode: '' },
        { name: '自由悬浮', cls: ['fx-desktop', 'fx-classic'], mode: 'float' },
        { name: '左侧伴随', cls: ['fx-desktop', 'fx-classic'], mode: 'left' },
        { name: '右侧伴随', cls: ['fx-desktop', 'fx-classic'], mode: 'right' },
      ];
      for (const m of pcModes) {
        state.phone = false;
        panel.className = m.cls.join(' ');
        if (m.mode) panel.dataset.pcCompanion = m.mode; else delete panel.dataset.pcCompanion;
        resetRouter();
        setRouteRenderer(() => {});
        navigateTo('feixun:list', {}, { replace: true });
        navigateTo('feixun:chat');
        chatView.classList.add('active'); listView.classList.remove('active');
        pointerSwipe(msgBubble, 'mouse', 110);
        pointerSwipe(msgBubble, 'pen', 110);
        pointerSwipe(msgBubble, 'touch', 110);
        touchSwipe(msgBubble, 110);
        assert.equal(getNavStack().length, 2, `${m.name} 右滑绝不应触发返回`);

        // 验证一级 Tab 切页也全部拦截
        resetRouter();
        setRouteRenderer(() => {});
        navigateTo('feixun:list', {}, { replace: true });
        uiState.activeRootTab = 'feixun'; uiState.activeSubView = 'list'; uiState.activeOverlayView = null;
        listView.classList.add('active'); chatView.classList.remove('active');
        pointerSwipe(listView, 'mouse', -110);
        pointerSwipe(listView, 'pen', -110);
        pointerSwipe(listView, 'touch', -110);
        touchSwipe(listView, -110);
        assert.equal(uiState.activeRootTab, 'feixun', `${m.name} 滑动绝不应触发切页`);
      }

      // 2. 手机视口下：touch 正常触发右滑返回，mouse/pen 与存在文字选区时被拦截
      state.phone = true;
      panel.className = 'fx-classic';
      panel.dataset.phoneHome = 'classic';
      delete panel.dataset.pcCompanion;
      resetRouter();
      setRouteRenderer(() => {});
      navigateTo('feixun:list', {}, { replace: true });
      navigateTo('feixun:chat');
      chatView.classList.add('active'); listView.classList.remove('active');

      pointerSwipe(msgBubble, 'mouse', 110);
      pointerSwipe(msgBubble, 'pen', 110);
      assert.equal(getNavStack().length, 2, '手机视口下 mouse/pen 仍拦截');

      state.selection = '正在选中的聊天文本';
      pointerSwipe(msgBubble, 'touch', 110);
      touchSwipe(msgBubble, 110);
      assert.equal(getNavStack().length, 2, '存在文字选区时禁止触发右滑返回');

      state.selection = '';
      pointerSwipe(msgBubble, 'touch', 110);
      assert.equal(getNavStack().length, 1, '手机视口无选区 touch 右滑应正常返回');
      assert.equal(getNavStack()[0].routeId, 'feixun:list');

      // 3. 手机视口下 touchstart 兜底也能触发右滑返回
      navigateTo('feixun:chat');
      chatView.classList.add('active'); listView.classList.remove('active');
      touchSwipe(msgBubble, 110);
      assert.equal(getNavStack().length, 1, '手机视口无选区 touchstart 右滑应正常返回');
      assert.equal(getNavStack()[0].routeId, 'feixun:list');

      // 4. 手机视口但仍挂着 fx-desktop 类时也禁止触发
      navigateTo('feixun:chat');
      panel.classList.add('fx-desktop');
      chatView.classList.add('active'); listView.classList.remove('active');
      pointerSwipe(msgBubble, 'touch', 110);
      assert.equal(getNavStack().length, 2, '带 fx-desktop 类时即使手机视口也不触发右滑返回');

      // 5. 手机视口（无 fx-desktop）下一级 Tab 左右滑正常切页
      panel.classList.remove('fx-desktop');
      resetRouter();
      setRouteRenderer(() => {});
      navigateTo('feixun:list', {}, { replace: true });
      uiState.activeRootTab = 'feixun'; uiState.activeSubView = 'list'; uiState.activeOverlayView = null;
      listView.classList.add('active'); chatView.classList.remove('active');
      pointerSwipe(listView, 'touch', -110);
      assert.equal(uiState.activeRootTab, 'cg', '手机视口 touch 左滑应正常切至下一 Tab (cg)');
    } finally {
      store.dispose();
      uiState.activeRootTab = prevUi.tab; uiState.activeSubView = prevUi.sub; uiState.activeOverlayView = prevUi.ov;
    }
  });
});

test('遮罩拖拽选字同源守卫: pc-dialog-host / pc-companion / dialog / overlay 均拦截拖选松手且保留直接点击关闭', async () => {
  await withEnv({ phone: false }, ({ doc, state }) => {
    const backdrop = doc.createElement('div'); backdrop.id = 'fx-backdrop'; backdrop.className = 'fx-pc-scrim';
    const panel = doc.createElement('div'); panel.id = 'fx-main-panel'; panel.style.display = 'block';
    const innerText = doc.createElement('div'); innerText.className = 'fx-msg-text';
    panel.appendChild(innerText);
    const dlgView = doc.createElement('div'); dlgView.id = 'fx-view-profile'; dlgView.className = 'fx-view';
    const dlgContent = doc.createElement('p'); dlgView.appendChild(dlgContent);
    panel.appendChild(dlgView);
    backdrop.appendChild(panel);
    doc.body.appendChild(backdrop);

    const store = new DisposableStore();
    try {
      // A. pc-companion (#fx-backdrop)
      let panelClosed = 0;
      bindPcCompanionControls(store, panel, { onClose: () => { panelClosed++; } });
      fire(innerText, 'pointerdown', { clientX: 120, clientY: 100 });
      fire(innerText, 'mousedown', { clientX: 120, clientY: 100 });
      fire(backdrop, 'click', { clientX: 380, clientY: 100 });
      assert.equal(panelClosed, 0, '面板内按下拖选到 #fx-backdrop 松手绝不应关闭终端');
      // 存在文字选区时：无前置 pointerdown 的合成 click 仍回退拦截，避免误关
      state.selection = '选中文字';
      fire(backdrop, 'click');
      assert.equal(panelClosed, 0, '无前置 pointerdown 且存在文字选区时应回退拦截');
      // 在遮罩上拖动超过阈值不关闭
      fire(backdrop, 'pointerdown', { clientX: 10, clientY: 10 });
      fire(backdrop, 'click', { clientX: 60, clientY: 10 });
      assert.equal(panelClosed, 0);
      // 存在残留文字选区时，直接在遮罩上 pointerdown + 0px click 首次即可一点即关
      fire(backdrop, 'pointerdown', { clientX: 10, clientY: 10 });
      fire(backdrop, 'click', { clientX: 10, clientY: 10 });
      assert.equal(panelClosed, 1, '有残留文字选区时直接点击遮罩应首次即关闭');
      state.selection = '';
      // 无 pointerdown 且无选区的直接单击 #fx-backdrop 正常关闭
      fire(backdrop, 'click');
      assert.equal(panelClosed, 2);

      // B. pc-dialog-host (#fx-pc-dialog-backdrop)
      let pcDlgClosed = 0;
      syncPcDialogHost(panel, { domId: 'fx-view-profile', title: '资料', pcDialog: { w: 460 } }, { isPcWide: true, onBackdropClose: () => { pcDlgClosed++; } });
      const pcBd = doc.getElementById('fx-pc-dialog-backdrop');
      fire(dlgContent, 'pointerdown', { clientX: 140, clientY: 120 });
      fire(pcBd, 'click', { clientX: 10, clientY: 120 });
      assert.equal(pcDlgClosed, 0, '对话框内容按下拖选松手到 #fx-pc-dialog-backdrop 不应触发返回');
      fire(pcBd, 'pointerdown', { clientX: 10, clientY: 120 });
      fire(pcBd, 'click', { clientX: 10, clientY: 120 });
      assert.equal(pcDlgClosed, 1, '直接单击 #fx-pc-dialog-backdrop 应正常返回');
      closePcDialogHost(panel);

      // C. dialog.js (openModal & openSheet)
      const stack = getDefaultOverlayStack();
      const modalHandle = openModal({ id: 'guard-modal', title: '测试', bodyHtml: '<div class="inner">文字</div>', container: panel, doc, stack });
      const modalInner = modalHandle.el.querySelector('.fx-modal-body');
      fire(modalInner, 'pointerdown', { clientX: 100, clientY: 100 });
      fire(modalHandle.el, 'click', { clientX: 10, clientY: 100 });
      assert.equal(stack.has('guard-modal'), true, 'Modal 内拖选松手到遮罩不应关闭');
      fire(modalHandle.el, 'click');
      assert.equal(stack.has('guard-modal'), false, 'Modal 遮罩直接点击应正常关闭');

      const sheetHandle = openSheet({ id: 'guard-sheet', title: '抽屉', container: panel, doc, stack });
      fire(sheetHandle.el.children[0], 'mousedown', { clientX: 100, clientY: 200 });
      fire(sheetHandle.el, 'click', { clientX: 10, clientY: 200 });
      assert.equal(stack.has('guard-sheet'), true, 'Sheet 内拖选松手到遮罩不应关闭');
      fire(sheetHandle.el, 'pointerdown', { clientX: 10, clientY: 200 });
      fire(sheetHandle.el, 'click', { clientX: 10, clientY: 200 });
      assert.equal(stack.has('guard-sheet'), false, 'Sheet 遮罩直接点击应正常关闭');

      // D. overlay.js 静态遮罩委托 (.fx-modal)
      bindGlobalOverlayHandlers(store);
      const staticMask = doc.createElement('div'); staticMask.id = 'static-m'; staticMask.className = 'fx-modal';
      const staticBody = doc.createElement('div'); staticBody.className = 'fx-modal-content';
      staticMask.appendChild(staticBody); panel.appendChild(staticMask);
      openFxModal('#static-m');
      assert.equal(staticMask.classList.contains('is-open'), true);
      fire(staticBody, 'pointerdown', { clientX: 120, clientY: 120 });
      fire(staticMask, 'click', { clientX: 5, clientY: 120 });
      assert.equal(staticMask.classList.contains('is-open'), true, '静态 Modal 内拖选松手到遮罩不应关闭');
      fire(staticMask, 'pointerdown', { clientX: 5, clientY: 120 });
      fire(staticMask, 'click', { clientX: 5, clientY: 120 });
      assert.equal(staticMask.classList.contains('is-open'), false, '静态 Modal 直接点击遮罩应正常关闭');
    } finally {
      store.dispose();
    }
  });
});

test('attachBackdropClickGuard: 残留文字选区下直接点击遮罩首次返回 true，内容区拖出到遮罩仍返回 false', async () => {
  await withEnv({ phone: false, selection: '已选中的对话文本' }, ({ doc, state }) => {
    const mask = doc.createElement('div');
    const content = doc.createElement('div');
    mask.appendChild(content);
    doc.body.appendChild(mask);
    const guard = attachBackdropClickGuard(mask);
    try {
      // 1. 内容区按下 -> 拖选文字 -> 松手到遮罩上：必须被 wasInside 100% 拦截
      fire(content, 'pointerdown', { clientX: 120, clientY: 100 });
      fire(content, 'mousedown', { clientX: 120, clientY: 100 });
      assert.equal(guard.consume({ target: mask, clientX: 380, clientY: 100 }), false, '内容区拖选松手到遮罩必须返回 false');

      // 2. 页面已有非空文字选区时，直接在遮罩上 pointerdown + 0px click：首次即返回 true（一点即关）
      fire(mask, 'pointerdown', { clientX: 16, clientY: 24 });
      assert.equal(guard.consume({ target: mask, clientX: 16, clientY: 24 }), true, '残留文字选区下直接点击遮罩首次必须返回 true');

      // 3. 在遮罩自身按下但拖动超过 DRAG_CLICK_SLOP (8px)：仍返回 false
      fire(mask, 'pointerdown', { clientX: 16, clientY: 24 });
      assert.equal(guard.consume({ target: mask, clientX: 40, clientY: 24 }), false, '遮罩上拖动超过阈值必须返回 false');

      // 4. 无前置 pointerdown 的合成 click：有选区时回退返回 false，清空选区后返回 true
      assert.equal(guard.consume({ target: mask }), false, '无前置 pointerdown 且有选区时应回退返回 false');
      state.selection = '';
      assert.equal(guard.consume({ target: mask }), true, '无前置 pointerdown 且无选区时应返回 true');
    } finally {
      guard.dispose();
    }
  });
});

test('shell-chat.css: #fx-main-panel 包含 overscroll-behavior-x: contain 防止 PC 触控板横滑历史回退', () => {
  const css = fs.readFileSync(path.resolve(__dirname, '../packages/terminal/ui/styles/shell-chat.css'), 'utf8');
  const rule = css.match(/#fx-main-panel\s*\{[^}]+\}/)?.[0] || '';
  assert.match(rule, /overscroll-behavior-x:\s*contain\b/, '#fx-main-panel 必须声明 overscroll-behavior-x: contain');
});
