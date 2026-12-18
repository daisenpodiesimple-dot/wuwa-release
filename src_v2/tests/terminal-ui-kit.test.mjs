import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DisposableStore } from '../shared/utils/dom.js';
import { ALLOWED_GLOBAL_KEYS } from '../shared/contracts/registry.js';
import { runAllRuntimeResets } from '../packages/terminal/core/services/store-kit.js';
import { OVERLAY_LAYER_TOKENS, resolveLayerZIndex, createOverlayStack, getDefaultOverlayStack, resetOverlayStack } from '../packages/terminal/ui/kit/overlay-stack.js';
import { openModal, openSheet, confirmDialog, promptDialog, openLightbox } from '../packages/terminal/ui/kit/dialog.js';
import { createToastController, showToast, hideToast, teardownToast } from '../packages/terminal/ui/kit/toast.js';
import { bindSwipeGesture, bindHorizontalDragScroll } from '../packages/terminal/ui/kit/gestures.js';
import { clampNumericValue, createSettingsBinder } from '../packages/terminal/ui/kit/settings-form.js';
import { renderAvatarHtml, bindAvatarFallback, syncMarqueeText, renderRichTextWithEmojis } from '../packages/terminal/ui/kit/avatar-media.js';
import { renderEmptyState, renderChipBar, renderPager, renderCharPicker, filterCharPickerDom, renderSummaryCardList } from '../packages/terminal/ui/kit/list-widgets.js';
import * as overlayFacade from '../packages/terminal/ui/kit/overlay.js';
import * as dragTabsHelper from '../packages/terminal/ui/drag-tabs-helper.js';
import { uiState } from '../packages/terminal/core/state.js';
import { syncHeaderMarquee, setHeaderState } from '../packages/terminal/ui/shell/shell-header.js';
import { resolveTargetViewConfig } from '../packages/terminal/ui/kit/view-routes.js';

const RT_KEY = ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME;
const VOID_TAGS = new Set(['input', 'img', 'br', 'hr', 'path']);
const toCamel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const fire = (el, type, extra = {}) => { const ev = { type, bubbles: true, ...extra }; el.dispatchEvent(ev); return ev; };

function withDomEnv(fn) {
  const saved = { window: globalThis.window, document: globalThis.document, $: globalThis.$, rt: globalThis[RT_KEY] };
  const doc = createMiniDoc();
  const win = {
    document: doc, parent: null, setTimeout, clearTimeout,
    getComputedStyle: (el) => ({ overflowX: el?.style?.overflowX || '', overflow: el?.style?.overflow || '' }),
    addEventListener: (t, h, o) => doc.addEventListener(t, h, o), removeEventListener: (t, h, o) => doc.removeEventListener(t, h, o),
  };
  win.parent = win; doc.defaultView = win;
  const panel = doc.createElement('div'); panel.id = 'fx-main-panel'; panel.style.display = 'block'; doc.body.appendChild(panel);
  const p$ = createMiniJQ(doc); globalThis.window = win; globalThis.document = doc; globalThis.$ = p$;
  return Promise.resolve().then(() => fn({ doc, win, panel, p$ })).finally(() => {
    try { resetOverlayStack(); } catch {} try { teardownToast(); } catch {} try { runAllRuntimeResets('test-teardown'); } catch {}
    for (const [k, v] of [['window', saved.window], ['document', saved.document], ['$', saved.$], [RT_KEY, saved.rt]]) {
      if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
    }
  });
}

function createMiniDoc() {
  const doc = { activeElement: null, defaultView: null, _l: [] };
  class El {
    constructor(tag) {
      Object.assign(this, {
        nodeType: 1, tagName: tag.toUpperCase(), ownerDocument: doc, id: '', _cls: new Set(), attrs: new Map(), dataset: {},
        children: [], parentNode: null, _text: '', _l: [], value: '', checked: false, disabled: false,
        type: '', min: '', max: '', step: '', scrollLeft: 0, scrollWidth: 0, clientWidth: 0, offsetWidth: 100,
        style: { display: '', zIndex: '', overflow: '', setProperty(k, v) { this[k] = String(v); }, getPropertyValue(k) { return this[k] ?? ''; } },
      });
      this.classList = {
        add: (...cs) => cs.forEach((c) => c && this._cls.add(c)), remove: (...cs) => cs.forEach((c) => this._cls.delete(c)),
        contains: (c) => this._cls.has(c),
        toggle: (c, f) => (f === undefined ? !this._cls.delete(c) && (this._cls.add(c), true) : (f ? (this._cls.add(c), true) : (this._cls.delete(c), false))),
      };
    }
    get className() { return [...this._cls].join(' '); } set className(v) { this._cls = new Set(String(v || '').trim().split(/\s+/).filter(Boolean)); }
    get textContent() { return this._text || this.children.map((c) => c.textContent).join(''); } set textContent(v) { this.children = []; this._text = String(v ?? ''); }
    get isConnected() { let p = this; while (p) { if (p === doc.documentElement) return true; p = p.parentNode; } return false; }
    set innerHTML(html) { this.children = []; this._text = ''; parseHtml(html, this, doc); }
    setAttribute(k, v) {
      const sv = String(v); this.attrs.set(k, sv);
      if (k === 'id') this.id = sv; else if (k === 'class') this.className = sv; else if (k === 'value') this.value = sv;
      else if (k === 'type' || k === 'min' || k === 'max' || k === 'step') this[k] = sv;
      else if (k === 'disabled') this.disabled = true; else if (k.startsWith('data-')) this.dataset[toCamel(k.slice(5))] = sv;
    }
    getAttribute(k) {
      if (k === 'id') return this.id || null; if (k === 'class') return this.className || null; if (k === 'value') return this.value;
      if (k.startsWith('data-') && this.dataset[toCamel(k.slice(5))] !== undefined) return this.dataset[toCamel(k.slice(5))];
      return this.attrs.has(k) ? this.attrs.get(k) : null;
    }
    removeAttribute(k) { this.attrs.delete(k); if (k.startsWith('data-')) delete this.dataset[toCamel(k.slice(5))]; if (k === 'disabled') this.disabled = false; }
    hasAttribute(k) { return this.getAttribute(k) !== null; }
    toggleAttribute(k, f) { const on = f === undefined ? !this.hasAttribute(k) : Boolean(f); if (on) this.setAttribute(k, ''); else this.removeAttribute(k); return on; }
    appendChild(c) { if (!c) return c; c.parentNode?.removeChild?.(c); c.parentNode = this; this.children.push(c); return c; }
    insertAdjacentElement(pos, c) { if (pos === 'afterend' && this.parentNode) { c.parentNode?.removeChild?.(c); c.parentNode = this.parentNode; const i = this.parentNode.children.indexOf(this); this.parentNode.children.splice(i >= 0 ? i + 1 : this.parentNode.children.length, 0, c); } return c; }
    removeChild(c) { const i = this.children.indexOf(c); if (i >= 0) { this.children.splice(i, 1); c.parentNode = null; } return c; }
    remove() { this.parentNode?.removeChild(this); }
    contains(o) { let cur = o; while (cur) { if (cur === this) return true; cur = cur.parentNode; } return false; }
    focus() { doc.activeElement = this; } select() {} scrollTo(x) { this.scrollLeft = Number(typeof x === 'object' ? x.left : x) || 0; }
    getBoundingClientRect() { return this._rect || { left: 0, right: 200, width: 200, height: 40 }; }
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
  doc.createElement = (t) => new El(t); doc.documentElement = new El('html'); doc.body = new El('body'); doc.documentElement.appendChild(doc.body);
  doc.querySelector = (s) => doc.documentElement.querySelector(s); doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s);
  doc.getElementById = (id) => doc.documentElement.querySelector(`#${id}`);
  doc.addEventListener = (t, fn, opt) => doc._l.push({ t, fn, cap: typeof opt === 'boolean' ? opt : Boolean(opt?.capture) });
  doc.removeEventListener = (t, fn, opt) => { const cap = typeof opt === 'boolean' ? opt : Boolean(opt?.capture); doc._l = doc._l.filter((x) => !(x.t === t && x.fn === fn && x.cap === cap)); };
  return doc;
}

function parseHtml(html, root, doc) {
  const stack = [root];
  for (const m of String(html || '').matchAll(/<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)>|<([a-zA-Z0-9-]+)((?:\s+[^<>]*)?)(\/?)>|([^<]+)/g)) {
    if (m[1]) { if (stack.length > 1) stack.pop(); }
    else if (m[2]) {
      const el = doc.createElement(m[2]);
      for (const a of (m[3] || '').matchAll(/([a-zA-Z0-9:-]+)(?:="([^"]*)")?/g)) el.setAttribute(a[1], a[2] ?? '');
      stack[stack.length - 1].appendChild(el);
      if (!m[4] && !VOID_TAGS.has(m[2].toLowerCase())) stack.push(el);
    } else if (m[5]) stack[stack.length - 1]._text += m[5];
  }
}

function matchCompound(el, comp) {
  const parts = comp.match(/(\[[^\]]+\]|#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|[a-zA-Z0-9*-]+)/g) || [];
  return parts.length > 0 && parts.every((p) => {
    if (p[0] === '#') return el.id === p.slice(1); if (p[0] === '.') return el.classList.contains(p.slice(1));
    if (p[0] === '[') { const [, k, v] = p.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/) || []; const cur = el.getAttribute(k); return v !== undefined ? cur === v : cur !== null; }
    return p === '*' || el.tagName === p.toUpperCase();
  });
}

function matchSelectorList(el, sel) {
  return String(sel || '').split(',').map((s) => s.trim()).filter(Boolean).some((chain) => {
    const segs = chain.match(/(?:[^\s[\]]+|\[[^\]]+\])+/g) || [];
    if (!segs.length || !matchCompound(el, segs[segs.length - 1])) return false;
    let cur = el.parentNode;
    for (let i = segs.length - 2; i >= 0; i--) { while (cur && cur.nodeType === 1 && !matchCompound(cur, segs[i])) cur = cur.parentNode; if (!cur || cur.nodeType !== 1) return false; cur = cur.parentNode; }
    return true;
  });
}

function createMiniJQ(doc) {
  const wrap = (arr) => {
    const o = Object.assign([...new Set(arr.filter(Boolean))], {
      hasClass: (c) => o.some((e) => e.classList?.contains(c)),
      addClass: (c) => { o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.add(k))); return o; },
      removeClass: (c) => { o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.remove(k))); return o; },
      toggleClass: (c, f) => { o.forEach((e) => e.classList.toggle(c, f)); return o; },
      attr: (k, v) => (v === undefined ? o[0]?.getAttribute(k) : (o.forEach((e) => e.setAttribute(k, v)), o)),
      text: (v) => (v === undefined ? (o[0]?.textContent ?? '') : (o.forEach((e) => { e.textContent = String(v); }), o)),
      html: (v) => (v === undefined ? (o[0]?.innerHTML ?? '') : (o.forEach((e) => { e.innerHTML = String(v); }), o)),
      val: (v) => (v === undefined ? o[0]?.value ?? '' : (o.forEach((e) => { e.value = String(v); }), o)),
      show: () => { o.forEach((e) => { e.style.display = ''; }); return o; }, hide: () => { o.forEach((e) => { e.style.display = 'none'; }); return o; },
      toggle: (f) => (f === undefined ? o : (f ? o.show() : o.hide())), fadeOut: () => o.hide(),
      is: (s) => (s === ':visible' ? Boolean(o[0] && o[0].style.display !== 'none') : o.some((e) => e.matches(s))),
      find: (s) => wrap(o.flatMap((e) => e.querySelectorAll(s))), closest: (s) => wrap(o.map((e) => e.closest(s))),
      filter: (fn) => wrap(Array.prototype.filter.call(o, (e, i) => fn.call(e, i, e))), each: (fn) => { o.forEach((e, i) => fn.call(e, i, e)); return o; },
      toArray: () => [...o], last: () => wrap(o.length ? [o[o.length - 1]] : []),
      remove: () => { o.forEach((e) => e.remove()); return o; }, trigger: (t) => { o.forEach((e) => fire(e, t)); return o; },
      on: (ev, sOrFn, mFn) => { const [sel, fn] = typeof sOrFn === 'string' ? [sOrFn, mFn] : [null, sOrFn]; o.forEach((e) => e.addEventListener(ev, (eObj) => { if (!sel) return fn.call(e, eObj); const hit = eObj.target?.closest?.(sel); if (hit && e.contains(hit)) return fn.call(hit, eObj); })); return o; },
    });
    return o;
  };
  return (arg) => wrap(!arg ? [] : typeof arg === 'string' ? doc.querySelectorAll(arg) : arg.nodeType ? [arg] : Array.isArray(arg) ? arg : arg[0] ? [arg[0]] : []);
}

test('overlay-stack: LIFO layering, scroll/focus lock, single bubble Escape & reset', async () => {
  await withDomEnv(({ doc, panel }) => {
    const stack = createOverlayStack({ getDoc: () => doc, getPanel: () => panel });
    const trigger = doc.createElement('button'); panel.appendChild(trigger); trigger.focus();
    const [m1, s1, locked] = [doc.createElement('div'), doc.createElement('div'), doc.createElement('div')];
    m1.id = 'm1'; s1.id = 's1'; panel.appendChild(m1); panel.appendChild(s1); let closed1 = 0;
    stack.push({ id: 'm1', el: m1, layer: 'modal', lockScrollEl: locked, onClose: () => { closed1++; } });
    assert.equal(OVERLAY_LAYER_TOKENS.modal.rank, 112); assert.equal(m1.style.zIndex, 'var(--fx-z-modal, 112)'); assert.equal(locked.style.overflow, 'hidden');
    stack.push({ id: 's1', el: s1, layer: 'sheet-nested', dismissible: false, blocking: true });
    assert.equal(s1.style.zIndex, 'var(--fx-z-sheet-nested, 106)'); assert.equal(resolveLayerZIndex('modal', undefined, 1), 'calc(var(--fx-z-modal, 112) + 1)');
    const caps = []; const origAdd = doc.addEventListener;
    doc.addEventListener = (t, fn, opt) => { if (t === 'keydown') caps.push(opt); return origAdd(t, fn, opt); };
    const escStore = new DisposableStore(); stack.bindEscape(escStore, { doc });
    assert.equal(caps[0], false);
    fire(panel, 'keydown', { key: 'Escape' }); assert.equal(stack.size(), 2); assert.equal(closed1, 0);
    stack.close('s1'); const ev2 = fire(panel, 'keydown', { key: 'Escape' });
    assert.equal(closed1, 1); assert.equal(ev2.defaultPrevented, true); assert.equal(locked.style.overflow, ''); assert.equal(doc.activeElement, trigger);
    stack.push({ id: 'm1', el: m1, layer: 'modal' }); stack.reset('done'); assert.equal(stack.size(), 0); escStore.dispose();

    let disposedOld = 0; const oldStore = new DisposableStore(); oldStore.add(() => { disposedOld++; });
    stack.push({ id: 'dup', el: doc.createElement('div'), disposables: oldStore });
    stack.push({ id: 'dup', el: doc.createElement('div'), disposables: new DisposableStore() });
    assert.equal(disposedOld, 1); assert.equal(stack.size(), 1); stack.reset('done');
  });
});

test('overlay-stack: entering layout is committed and reopening cancels pending removal', async () => {
  await withDomEnv(async ({ doc, panel }) => {
    const stack = createOverlayStack({ getDoc: () => doc });
    const el = doc.createElement('div'); el.id = 'reopen'; el.className = 'fx-modal'; panel.appendChild(el);
    let measuredClosed = 0;
    el.getBoundingClientRect = () => { if (!el.classList.contains('is-open')) measuredClosed++; return {}; };
    stack.push({ id: el.id, el, removeOnClose: true });
    assert.equal(measuredClosed, 1);
    stack.close(el.id);
    assert.equal(el.parentNode, panel, '关闭后保留节点播放退场');
    stack.push({ id: el.id, el, removeOnClose: true });
    await new Promise((resolve) => setTimeout(resolve, 370));
    assert.equal(el.parentNode, panel, '重开后旧计时器不得删除节点');
    assert.equal(el.classList.contains('is-open'), true);
    stack.close(el.id);
    await new Promise((resolve) => setTimeout(resolve, 300));
    assert.equal(el.parentNode, panel, '节点必须覆盖完整的320ms卡片过渡');
    await new Promise((resolve) => setTimeout(resolve, 70));
    assert.equal(el.parentNode, null);
    stack.reset('test');
  });
});

test('dialog: openModal, confirmDialog, promptDialog validation, openSheet & openLightbox', async () => {
  await withDomEnv(async ({ doc, panel }) => {
    const stack = getDefaultOverlayStack();
    const md = openModal({ title: '测试窗', bodyHtml: '<p>内容</p>', container: panel, doc, stack });
    assert.equal(md.el.querySelector('h3').textContent, '测试窗');
    fire(md.el.querySelector('[data-dialog-close]'), 'click'); assert.equal(stack.has(md.id), false);

    const pYes = confirmDialog({ title: '删除确认', message: '确定删除？', danger: true, container: panel, doc, stack });
    const cNode = doc.getElementById(stack.getTop().id);
    assert.equal(cNode.querySelector('[data-action="cancel"]').textContent, '取消');
    assert.equal(cNode.querySelector('[data-action="confirm"]').textContent, '确定');
    fire(cNode.querySelector('[data-action="confirm"]'), 'click'); assert.equal(await pYes, true);

    const pNo = confirmDialog('取消测试', { container: panel, doc, stack });
    fire(doc.getElementById(stack.getTop().id), 'click'); assert.equal(await pNo, false);

    const pPrompt = promptDialog({ title: '重命名', defaultValue: '  ', trim: true, container: panel, doc, stack, validate: (v) => (v ? true : '名称不能为空') });
    const prEl = doc.getElementById(stack.getTop().id);
    fire(prEl.querySelector('[data-action="confirm"]'), 'click');
    assert.equal(prEl.querySelector('[data-role="error"]').textContent, '名称不能为空');
    assert.equal(prEl.querySelector('.fx-dialog-input').getAttribute('aria-invalid'), 'true');
    prEl.querySelector('.fx-dialog-input').value = '  守岸人  ';
    fire(prEl.querySelector('[data-action="confirm"]'), 'click'); assert.equal(await pPrompt, '守岸人');

    let picked = '';
    openSheet({ title: '操作', nested: true, container: panel, doc, stack, actions: [{ label: '复制', value: 'copy', onClick: (v) => { picked = v; } }] });
    assert.equal(stack.getTop().el.style.zIndex, 'var(--fx-z-sheet-nested, 106)');
    fire(stack.getTop().el.querySelector('[data-sheet-act-idx="0"]'), 'click'); assert.equal(picked, 'copy');

    const lb = openLightbox({ items: [{ src: 'a.png', caption: 'A' }, { src: 'b.png', caption: 'B' }], container: panel, doc, stack });
    assert.equal(lb.el.querySelector('[data-role="img"]').getAttribute('src'), 'a.png');
    fire(panel, 'keydown', { key: 'ArrowRight' }); assert.equal(lb.el.querySelector('[data-role="img"]').getAttribute('src'), 'b.png');
    const baseDocL = doc._l.length;
    openLightbox({ id: 'lb-dup', items: [{ src: '1.png' }, { src: '2.png' }], container: panel, doc, stack });
    const lb2 = openLightbox({ id: 'lb-dup', items: [{ src: 'x.png' }, { src: 'y.png' }], container: panel, doc, stack });
    assert.equal(doc._l.length, baseDocL + 1);
    fire(panel, 'keydown', { key: 'ArrowRight' }); assert.equal(lb2.el.querySelector('[data-role="img"]').getAttribute('src'), 'y.png');
    lb.close({ immediate: true }); lb2.close({ immediate: true }); stack.reset('end');
  });
});

test('toast: styling, timer replacement, action click & runtime teardown', async () => {
  await withDomEnv(async ({ doc, panel }) => {
    let acted = 0; const t1 = showToast('已保存', { type: 'success', duration: 30, container: panel, doc });
    assert.equal(t1.el.style.zIndex, 'var(--fx-z-toast, 165)'); assert.equal(t1.el.classList.contains('is-show') && t1.el.classList.contains('is-success'), true);
    await new Promise((r) => setTimeout(r, 15));
    showToast('新消息', { type: 'warning', duration: 90, actionText: '撤销', onAction: () => { acted++; }, container: panel, doc });
    await new Promise((r) => setTimeout(r, 25)); assert.equal(t1.el.classList.contains('is-show'), true);
    fire(t1.el.querySelector('.fx-toast-action'), 'click'); assert.equal(acted, 1); assert.equal(t1.el.classList.contains('is-show'), false);
    const ctrl = createToastController({ container: panel, doc, id: 'custom-toast' });
    ctrl.show('常驻', { keepOpen: true }); assert.equal(doc.getElementById('custom-toast').classList.contains('is-show'), true);
    ctrl.teardown(); assert.equal(doc.getElementById('custom-toast'), null); hideToast();
  });
});

test('settings-form: clamp, sync, slider+number link, validation, reset & dispose', async () => {
  await withDomEnv(async ({ panel }) => {
    assert.equal(clampNumericValue('99', { min: 1, max: 10, fallback: 5 }), 10); assert.equal(clampNumericValue('bad', { min: 1, max: 10, fallback: 5 }), 5);
    panel.innerHTML = `<div id="f"><input id="chk" type="checkbox"><select id="sel"><option value="a">A</option><option value="b">B</option></select><input id="rng" type="range" min="0" max="10" step="1"><input id="num" type="number" min="0" max="10"><span id="lbl"></span><button type="button" class="fx-num-up" data-for="num"></button><div id="seg"><button type="button" data-val="s1">1</button><button type="button" data-val="s2">2</button></div><input id="txt" type="text"><div id="extra"></div></div>`;
    let model = { enabled: false, mode: 'a', vol: 4, tab: 's1', nick: 'Rover' }; let savedCount = 0; let errHit = '';
    const binder = createSettingsBinder({
      root: '#f', defaults: { enabled: true, mode: 'b', vol: 8, tab: 's2', nick: 'Default' },
      load: () => model, save: (next) => { savedCount++; model = next; }, onValidationError: (k, r) => { errHit = `${k}:${r}`; },
      fields: { enabled: { type: 'checkbox', selector: '#chk', toggleTarget: '#extra', visibleWhen: (s) => Boolean(s.enabled) }, mode: { type: 'select', selector: '#sel' }, vol: { type: 'range', selector: '#rng', numberSelector: '#num', labelSelector: '#lbl', unit: '%' }, tab: { type: 'seg', selector: '#seg' }, nick: { type: 'text', selector: '#txt', trim: true, validate: (v) => (v.length >= 2 ? true : '过短') } },
    });
    binder.sync();
    assert.equal(panel.querySelector('#extra').style.display, 'none'); assert.equal(panel.querySelector('#rng').style.getPropertyValue('--fill'), '40%'); assert.equal(panel.querySelector('#lbl').textContent, '4%');
    panel.querySelector('#chk').checked = true; fire(panel.querySelector('#chk'), 'change'); assert.equal(panel.querySelector('#extra').style.display, 'flex');
    panel.querySelector('#num').value = '999'; fire(panel.querySelector('#num'), 'change'); assert.equal(model.vol, 10);
    fire(panel.querySelector('#seg [data-val="s2"]'), 'click'); assert.equal(model.tab, 's2');
    const prevSaved = savedCount; panel.querySelector('#txt').value = ' x '; fire(panel.querySelector('#txt'), 'change');
    assert.equal(errHit, 'nick:过短'); assert.equal(panel.querySelector('#txt').hasAttribute('data-invalid'), true); assert.equal(savedCount, prevSaved);
    await binder.reset(); assert.equal(model.mode, 'b'); assert.equal(model.vol, 8);
    binder.dispose(); panel.querySelector('#chk').checked = false; fire(panel.querySelector('#chk'), 'change'); assert.equal(model.enabled, true);
  });
});

test('gestures: swipe axis lock, opt-out, mouse & horizontal drag scroll', async () => {
  await withDomEnv(({ doc, panel }) => {
    const [stage, noSwipe] = [doc.createElement('div'), doc.createElement('div')];
    noSwipe.setAttribute('data-no-swipe', '1'); stage.appendChild(noSwipe); panel.appendChild(stage);
    const commits = []; const stop = bindSwipeGesture(stage, { onCommit: (d) => commits.push(d), threshold: 40, axisLockDistance: 10 });
    const touch = (el, t, x, y) => el.dispatchEvent({ type: t, [t === 'touchend' ? 'changedTouches' : 'touches']: [{ identifier: 1, clientX: x, clientY: y }], target: el });
    touch(stage, 'touchstart', 100, 100); touch(stage, 'touchmove', 102, 140); touch(stage, 'touchend', 180, 140); assert.equal(commits.length, 0);
    touch(noSwipe, 'touchstart', 20, 20); touch(noSwipe, 'touchmove', 90, 20); touch(noSwipe, 'touchend', 90, 20); assert.equal(commits.length, 0);
    fire(stage, 'pointerdown', { pointerType: 'mouse', pointerId: 3, button: 0, clientX: 160, clientY: 50 });
    fire(stage, 'pointermove', { pointerId: 3, clientX: 90, clientY: 52 }); fire(stage, 'pointerup', { pointerId: 3, clientX: 80, clientY: 52 });
    assert.deepEqual(commits, ['next']); stop();
    const bar = doc.createElement('div'); bar.scrollWidth = 300; bar.clientWidth = 100; bar.scrollLeft = 10;
    const stopBar = bindHorizontalDragScroll(bar); fire(bar, 'wheel', { deltaY: 25, deltaX: 0 }); assert.equal(bar.scrollLeft, 35); stopBar();
  });
});

test('avatar-media & list-widgets: safe HTML without inline events', async () => {
  await withDomEnv(({ doc, panel }) => {
    const avHtml = renderAvatarHtml({ name: '椿', src: 'bad.png', size: 40 });
    assert.equal(/\bon[a-z]+\s*=/i.test(avHtml), false);
    panel.innerHTML = avHtml; const stopFb = bindAvatarFallback(panel);
    const img = panel.querySelector('img'); img.dispatchEvent({ type: 'error', bubbles: false });
    assert.equal(img.style.display, 'none'); assert.equal(panel.querySelector('.fx-avatar-fallback').textContent, '椿'); stopFb();

    const mEl = doc.createElement('span'); panel.appendChild(mEl); mEl.clientWidth = 80; mEl.scrollWidth = 140;
    syncMarqueeText(mEl, '超长音乐标题', { delay: 0 }); assert.equal(mEl.classList.contains('fx-marquee'), true);

    const rich = renderRichTextWithEmojis('<b>你好</b>[表情: 笑]', { resolveEmoji: (n) => (n === '笑' ? { src: 'https://x/s.png' } : null) });
    assert.match(rich, /&lt;b&gt;你好&lt;\/b&gt;<img[^>]+src="https:\/\/x\/s\.png"/);

    const widgetsHtml = [
      renderEmptyState({ title: '暂无', action: 'refresh', actionText: '重试' }), renderChipBar({ items: [{ id: 'all', label: '全部' }, { id: 'a', label: '漂泊者' }], activeId: 'a' }),
      renderPager({ shownCount: 10, totalCount: 25 }), renderCharPicker({ items: [{ key: '1', name: '今汐' }], selected: ['1'] }),
      renderSummaryCardList({ items: [{ title: '摘要', metaRight: '今天', body: '内容', action: 'open', dataAttrs: { 'data-id': 's1' } }] }),
    ].join('');
    assert.equal(/\bon[a-z]+\s*=/i.test(widgetsHtml), false);
    panel.innerHTML = widgetsHtml;
    assert.equal(filterCharPickerDom(panel.querySelector('[data-role="picker-list"]'), '忌炎'), 0);
    assert.equal(filterCharPickerDom(panel.querySelector('[data-role="picker-list"]'), '今汐'), 1);
  });
});

test('overlay.js facade & drag-tabs-helper.js compatibility exports', async () => {
  await withDomEnv(async ({ panel }) => {
    assert.equal(typeof overlayFacade.CLOSE_X_SVG, 'string'); assert.equal(typeof dragTabsHelper.openFxModal, 'function');
    assert.equal(typeof dragTabsHelper.bindHorizontalDragScroll, 'function'); assert.equal(typeof dragTabsHelper.bindMemberSearch, 'function');
    assert.equal('closeHdrPopover' in dragTabsHelper, false);

    panel.innerHTML = `<button id="pop-btn" data-popover-target="#pop"></button><div id="pop" class="fx-hdr-popover"><div class="fx-popover-item">x</div></div><div id="m1" class="fx-modal"><button data-close-fx-modal="1"></button></div><div id="s1" class="fx-sheet-mask"></div><button id="srch-btn"></button><div id="srch-bar"><input id="srch-in" type="text"><button id="srch-clr"></button></div>`;
    const store = new DisposableStore(); overlayFacade.bindGlobalOverlayHandlers(store);
    let closedEv = 0; panel.querySelector('#m1').addEventListener('fx:closed', () => { closedEv++; });
    overlayFacade.openFxModal('#m1'); assert.equal(overlayFacade.hasBlockingOverlay(), true);
    panel.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });
    assert.equal(closedEv, 1); assert.equal(overlayFacade.hasBlockingOverlay(), false);

    overlayFacade.openFxSheet('#s1'); assert.equal(overlayFacade.isFxSheetOpen('#s1'), true);
    assert.equal(overlayFacade.closeTopOverlay(), true); assert.equal(overlayFacade.isFxSheetOpen('#s1'), false);
    const $dm = overlayFacade.createDynamicModal({ id: 'dyn1', title: '动态' });
    assert.ok($dm?.length); assert.equal(overlayFacade.hasAnyOpenOverlay(), true); overlayFacade.closeFxModal('#dyn1', { remove: true });

    let q = '';
    const calls = [];
    const srchIn = panel.querySelector('#srch-in');
    const srchClr = panel.querySelector('#srch-clr');
    overlayFacade.bindToggleSearchBar({ btnSel: '#srch-btn', barSel: '#srch-bar', inputSel: '#srch-in', clearSel: '#srch-clr', disposables: store, onSearch: (v) => { q = v; calls.push(v); } });
    panel.querySelector('#srch-btn').dispatchEvent({ type: 'click', bubbles: true }); assert.equal(panel.querySelector('#srch-bar').classList.contains('is-open'), true);

    srchIn.value = '忌炎'; srchIn.dispatchEvent({ type: 'input', bubbles: true });
    assert.equal(q, ''); assert.deepEqual(calls, []);
    await new Promise((r) => setTimeout(r, 180));
    assert.equal(q, '忌炎'); assert.deepEqual(calls, ['忌炎']);

    srchIn.value = '长离'; srchIn.dispatchEvent({ type: 'input', bubbles: true });
    assert.equal(q, '忌炎'); assert.deepEqual(calls, ['忌炎']);
    srchIn.value = ''; srchIn.dispatchEvent({ type: 'input', bubbles: true });
    assert.equal(q, ''); assert.deepEqual(calls, ['忌炎', '']);

    srchIn.value = '今汐'; srchIn.dispatchEvent({ type: 'input', bubbles: true });
    assert.equal(q, ''); assert.deepEqual(calls, ['忌炎', '']);
    srchIn.dispatchEvent({ type: 'keydown', key: 'Enter', bubbles: true });
    assert.equal(q, '今汐'); assert.deepEqual(calls, ['忌炎', '', '今汐']);

    srchIn.value = '守岸人'; srchIn.dispatchEvent({ type: 'input', bubbles: true });
    assert.equal(q, '今汐'); assert.deepEqual(calls, ['忌炎', '', '今汐']);
    srchClr.dispatchEvent({ type: 'click', bubbles: true });
    assert.equal(srchIn.value, ''); assert.equal(q, ''); assert.deepEqual(calls, ['忌炎', '', '今汐', '']);
    store.dispose();
  });
});

test('dialog + overlay.js: bindGlobalOverlayHandlers 与 confirmDialog closeOnBackdrop 集成', async () => {
  await withDomEnv(async ({ doc, panel }) => {
    const stack = getDefaultOverlayStack(); const store = new DisposableStore();
    overlayFacade.bindGlobalOverlayHandlers(store);
    let settledNo = false;
    const pNo = confirmDialog({ title: '禁点背景', closeOnBackdrop: false, container: panel, doc, stack });
    pNo.then(() => { settledNo = true; });
    const elNo = doc.getElementById(stack.getTop().id);
    fire(elNo, 'click'); await Promise.resolve();
    assert.equal(settledNo, false); assert.equal(stack.has(elNo.id), true);
    assert.equal(elNo.isConnected, true); assert.equal(elNo.classList.contains('is-open'), true);
    fire(elNo.querySelector('[data-action="cancel"]'), 'click'); assert.equal(await pNo, false);

    const pYes = confirmDialog({ title: '可点背景', closeOnBackdrop: true, container: panel, doc, stack });
    const elYes = doc.getElementById(stack.getTop().id);
    fire(elYes, 'click');
    assert.equal(stack.has(elYes.id), false); assert.equal(elYes.classList.contains('is-open'), false);
    assert.equal(elYes.isConnected, true);
    fire(elYes, 'click'); await new Promise((r) => setTimeout(r, 20));
    assert.equal(elYes.isConnected, true); assert.equal(await pYes, false);
    store.dispose(); stack.reset('done');
  });
});

test('shell-header & view-routes: 跑马灯初读回写与论坛/委托聊天返回深度', async () => {
  await withDomEnv(({ doc, panel }) => {
    const sign = doc.createElement('div'); sign.id = 'fx-header-sign'; sign.textContent = '超长个性签名跑马灯测试';
    sign.clientWidth = 80; sign.scrollWidth = 180; panel.appendChild(sign);
    syncHeaderMarquee({ immediate: true });
    assert.equal(sign.dataset.fxSignRaw, '超长个性签名跑马灯测试'); assert.equal(sign.classList.contains('fx-marquee'), true);

    const saved = { root: uiState.activeRootTab, sub: uiState.activeSubView, ov: uiState.activeOverlayView, ovRet: uiState.overlayReturnView, ret: uiState.chatReturnTarget, ch: uiState.currentChatChar };
    try {
      uiState.activeRootTab = 'feixun'; uiState.activeSubView = 'chat'; uiState.currentChatChar = '守岸人'; uiState.overlayReturnView = null;
      for (const type of ['moments', 'forum', 'bounty']) {
        uiState.chatReturnTarget = { type }; uiState.activeOverlayView = null;
        assert.equal(resolveTargetViewConfig().depth, 2);
        uiState.activeOverlayView = 'set-feixun';
        assert.equal(resolveTargetViewConfig().depth, 3);
      }
    } finally {
      Object.assign(uiState, { activeRootTab: saved.root, activeSubView: saved.sub, activeOverlayView: saved.ov, overlayReturnView: saved.ovRet, chatReturnTarget: saved.ret, currentChatChar: saved.ch });
    }
  });
});

test('R22-A: 手机桌面进入论坛/委托/全路由禁顶栏边框闪线（核心 fx-no-hdr-trans + 透明 border-bottom-color + 双 rAF 回收）', async () => {
  await withDomEnv(({ doc, win, panel }) => {
    const rafQueue = [];
    let rafId = 1;
    win.requestAnimationFrame = (fn) => { const id = rafId++; rafQueue.push({ id, fn }); return id; };
    win.cancelAnimationFrame = (id) => { const i = rafQueue.findIndex((x) => x.id === id); if (i >= 0) rafQueue.splice(i, 1); };
    const flushRaf = () => { const items = rafQueue.splice(0, rafQueue.length); items.forEach((x) => x.fn()); };

    const hdr = doc.createElement('div'); hdr.className = 'fx-header';
    const title = doc.createElement('span'); title.id = 'fx-header-title';
    hdr.appendChild(title); panel.appendChild(hdr);

    // 1) 从桌面/普通页进入论坛或委托（fx-forum-immersive）：必须立即挂 fx-no-hdr-trans，2 帧后回收
    setHeaderState({ title: '索拉论坛', immersiveCls: 'fx-forum-immersive' });
    assert.equal(panel.classList.contains('fx-forum-immersive'), true);
    assert.equal(panel.classList.contains('fx-no-hdr-trans'), true);
    flushRaf();
    assert.equal(panel.classList.contains('fx-no-hdr-trans'), true);
    flushRaf();
    assert.equal(panel.classList.contains('fx-no-hdr-trans'), false);

    // 2) 跨不同沉浸态切换（fx-forum-immersive -> fx-moments-immersive）同样挂 fx-no-hdr-trans
    setHeaderState({ title: '好友动态', immersiveCls: 'fx-moments-immersive' });
    assert.equal(panel.classList.contains('fx-moments-immersive'), true);
    assert.equal(panel.classList.contains('fx-no-hdr-trans'), true);
    flushRaf(); flushRaf();
    assert.equal(panel.classList.contains('fx-no-hdr-trans'), false);

    // 3) 显式 suppressTransition（桌面进入/退出普通页面如飞讯/图鉴/神鱼/钱包/设置）同样禁顶栏过渡
    setHeaderState({ title: '飞讯', immersiveCls: '', suppressTransition: true });
    assert.equal(panel.classList.contains('fx-no-hdr-trans'), true);
    flushRaf(); flushRaf();
    assert.equal(panel.classList.contains('fx-no-hdr-trans'), false);
  });

  const termUi = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../packages/terminal/ui');
  const readUi = (rel) => fs.readFileSync(path.join(termUi, rel), 'utf8');
  const wechatCss = readUi('styles/wechat-nav.css');
  const momentsCss = readUi('styles/moments.css');
  const iosHomeCss = readUi('styles/ios-home.css');
  const desktopCss = readUi('styles/desktop-chat.css');
  const layoutJs = readUi('shell-layout.js');

  assert.match(wechatCss, /#fx-main-panel\.fx-no-hdr-trans\s+:is\([^)]*\.fx-header[^)]*\)\s*\{\s*transition:\s*none\s*!important;\s*\}/);
  assert.doesNotMatch(momentsCss, /#fx-main-panel\.fx-no-hdr-trans\s+\.fx-header/);
  assert.match(iosHomeCss, /#fx-main-panel\.fx-phone-home:not\(\.fx-classic\)\[data-home-mode="ios"\]\s+\.fx-header\s*\{[^}]*border:\s*0;\s*border-bottom-color:\s*transparent;/);
  assert.match(desktopCss, /#fx-main-panel\.fx-pc-unified-bar\s+\.fx-header\s*\{[^}]*border:\s*0;\s*border-bottom-color:\s*transparent;/);
  assert.match(layoutJs, /prevHome !== home \? \{ suppressTransition: true \} : \{\}/);
  assert.ok(layoutJs.indexOf('setHeaderState({') < layoutJs.indexOf('void $v[0]?.offsetWidth;'), 'setHeaderState 必须在 animCls 强制回流前执行');
});
