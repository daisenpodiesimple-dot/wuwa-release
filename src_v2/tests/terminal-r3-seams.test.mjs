import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const origConsole = { log: console.log, info: console.info, debug: console.debug };
const capturedLogs = [], captureLog = (...args) => capturedLogs.push(args.map(String).join(' '));
Object.assign(console, { log: captureLog, info: captureLog, debug: captureLog });

const { DisposableStore } = await import('../shared/utils/dom.js');
const { ALLOWED_GLOBAL_KEYS } = await import('../shared/contracts/registry.js');
const { runAllRuntimeResets } = await import('../packages/terminal/core/services/store-kit.js');
const { uiHooks } = await import('../packages/terminal/core/state.js');
const { mountRadioIntegration } = await import('../packages/terminal/core/radio-wiring.js');
const { openSheet, closeSheet } = await import('../packages/terminal/ui/kit/dialog.js');
const { getDefaultOverlayStack, resetOverlayStack } = await import('../packages/terminal/ui/kit/overlay-stack.js');
const { bindGlobalOverlayHandlers } = await import('../packages/terminal/ui/kit/overlay.js');

const TERMINAL_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../packages/terminal');
const RT_KEY = ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME;
const toCamel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());

const matchComp = (el, comp) => (comp.match(/(\[[^\]]+\]|#[a-zA-Z0-9_-]+|\.[a-zA-Z0-9_-]+|[a-zA-Z0-9*-]+)/g) || []).every((p) => {
  if (p[0] === '#') return el.id === p.slice(1);
  if (p[0] === '.') return el.classList.contains(p.slice(1));
  if (p[0] === '[') { const [, k, v] = p.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/) || []; const cur = el.getAttribute(k); return v !== undefined ? cur === v : cur !== null; }
  return p === '*' || el.tagName === p.toUpperCase();
});
const matchSel = (el, sel) => String(sel || '').split(',').map((s) => s.trim()).filter(Boolean).some((chain) => {
  const segs = chain.match(/(?:[^\s[\]]+|\[[^\]]+\])+/g) || [];
  if (!segs.length || !matchComp(el, segs[segs.length - 1])) return false;
  let cur = el.parentNode;
  for (let i = segs.length - 2; i >= 0; i--) { while (cur && cur.nodeType === 1 && !matchComp(cur, segs[i])) cur = cur.parentNode; if (!cur || cur.nodeType !== 1) return false; cur = cur.parentNode; }
  return true;
});

function createTestDom() {
  const doc = { activeElement: null, defaultView: null, _l: [] };
  class El {
    constructor(tag = 'div', id = '', cls = '') {
      Object.assign(this, { nodeType: 1, tagName: tag.toUpperCase(), ownerDocument: doc, id, _cls: new Set(cls.split(/\s+/).filter(Boolean)), attrs: new Map(), dataset: {}, children: [], parentNode: null, _l: [], offsetWidth: 400, style: { display: '', zIndex: '', overflow: '' } });
      this.classList = { add: (...cs) => cs.forEach((c) => c && this._cls.add(c)), remove: (...cs) => cs.forEach((c) => this._cls.delete(c)), contains: (c) => this._cls.has(c), toggle: (c, f) => (f ? (this._cls.add(c), true) : (this._cls.delete(c), false)) };
    }
    get isConnected() { for (let p = this; p; p = p.parentNode) if (p === doc.documentElement) return true; return false; }
    setAttribute(k, v) { const sv = String(v); this.attrs.set(k, sv); if (k === 'id') this.id = sv; else if (k.startsWith('data-')) this.dataset[toCamel(k.slice(5))] = sv; }
    getAttribute(k) { if (k === 'id') return this.id || null; if (k.startsWith('data-') && this.dataset[toCamel(k.slice(5))] !== undefined) return this.dataset[toCamel(k.slice(5))]; return this.attrs.has(k) ? this.attrs.get(k) : null; }
    appendChild(c) { c.remove?.(); c.parentNode = this; this.children.push(c); return c; }
    remove() { if (!this.parentNode) return; const a = this.parentNode.children, i = a.indexOf(this); if (i >= 0) a.splice(i, 1); this.parentNode = null; }
    contains(o) { for (let c = o; c; c = c.parentNode) if (c === this) return true; return false; }
    getBoundingClientRect() { return { width: 400, height: 700 }; }
    matches(sel) { return matchSel(this, sel); }
    closest(sel) { for (let c = this; c && c.nodeType === 1; c = c.parentNode) if (c.matches(sel)) return c; return null; }
    querySelectorAll(sel) { const out = []; const walk = (n) => { for (const c of n.children) { if (c.matches(sel)) out.push(c); walk(c); } }; walk(this); return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(t, fn, opt) { this._l.push({ t, fn, cap: typeof opt === 'boolean' ? opt : Boolean(opt?.capture) }); }
    removeEventListener(t, fn, opt) { const cap = typeof opt === 'boolean' ? opt : Boolean(opt?.capture); this._l = this._l.filter((x) => !(x.t === t && x.fn === fn && x.cap === cap)); }
    dispatchEvent(ev) {
      ev.target ??= this; ev.defaultPrevented = false; ev.preventDefault = () => { ev.defaultPrevented = true; }; ev.stopPropagation = () => { ev._stop = true; };
      const chain = []; for (let p = this; p; p = p.parentNode) chain.push(p); chain.push(doc);
      const run = (n, cap) => { for (const h of [...n._l]) if (h.t === ev.type && h.cap === cap && !ev._stop) { ev.currentTarget = n; h.fn.call(n, ev); } };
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
  const jq = (arg) => {
    const arr = !arg ? [] : typeof arg === 'string' ? doc.querySelectorAll(arg) : arg.nodeType ? [arg] : Array.isArray(arg) ? arg : arg[0] ? [arg[0]] : [];
    const o = Object.assign([...new Set(arr.filter(Boolean))], {
      hasClass: (c) => o.some((e) => e.classList?.contains(c)),
      addClass: (c) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.add(k))), o),
      removeClass: (c) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.remove(k))), o),
      closest: (s) => jq(o.map((e) => e.closest(s))),
      is: (s) => (s === ':visible' ? Boolean(o[0] && o[0].style.display !== 'none') : o.some((e) => e.matches(s))),
      trigger: (t) => (o.forEach((e) => e.dispatchEvent({ type: t, bubbles: true })), o),
      on: (ev, sOrFn, mFn) => { const [sel, fn] = typeof sOrFn === 'string' ? [sOrFn, mFn] : [null, sOrFn]; o.forEach((e) => e.addEventListener(ev, (eObj) => { if (!sel) return fn.call(e, eObj); const hit = eObj.target?.closest?.(sel); if (hit && e.contains(hit)) return fn.call(hit, eObj); })); return o; },
    });
    return o;
  };
  return { doc, El, jq };
}
function withEnv(fn) {
  const saved = { window: globalThis.window, document: globalThis.document, $: globalThis.$, fetch: globalThis.fetch, rt: globalThis[RT_KEY] };
  const { doc, El, jq } = createTestDom();
  const win = { document: doc, parent: null, setTimeout, clearTimeout, addEventListener: (t, h, o) => doc.addEventListener(t, h, o), removeEventListener: (t, h, o) => doc.removeEventListener(t, h, o) };
  win.parent = win; doc.defaultView = win;
  const panel = new El('div', 'fx-main-panel'); panel.style.display = 'block'; doc.body.appendChild(panel);
  globalThis.window = win; globalThis.document = doc; globalThis.$ = jq; globalThis.fetch = async () => ({ ok: false });
  return Promise.resolve().then(() => fn({ doc, El, panel })).finally(() => {
    try { resetOverlayStack('test-done'); } catch {} try { runAllRuntimeResets('test-done'); } catch {}
    for (const [k, v] of [['window', saved.window], ['document', saved.document], ['$', saved.$], ['fetch', saved.fetch], [RT_KEY, saved.rt]]) {
      if (v === undefined) delete globalThis[k]; else globalThis[k] = v;
    }
  });
}

after(() => { Object.assign(console, origConsole); });

test('[P1-3] 静态 .fx-sheet-mask 经 openSheet 打开后点击遮罩与关闭按钮均能关闭并触发 onClose，且兼容 overlay 兜底', async () => {
  await withEnv(({ doc, El, panel }) => {
    const [stack, store, closes] = [getDefaultOverlayStack(), new DisposableStore(), []];
    bindGlobalOverlayHandlers(store);
    const makeSheet = (id) => {
      const mask = new El('div', id, 'fx-sheet-mask'), card = new El('div', '', 'fx-sheet-card'), closeBtn = new El('button', '', 'fx-sheet-close');
      closeBtn.setAttribute('data-close-fx-sheet', '1'); card.appendChild(closeBtn); mask.appendChild(card); panel.appendChild(mask);
      return { mask, card, closeBtn };
    };
    const { mask, card, closeBtn } = makeSheet('fx-mom-cover-sheet');
    openSheet('#fx-mom-cover-sheet', { doc, stack, onClose: (_e, o) => closes.push(o?.reason) });
    assert.equal(mask.classList.contains('is-open'), true);
    card.dispatchEvent({ type: 'click', bubbles: true });
    assert.equal(mask.classList.contains('is-open'), true);
    mask.dispatchEvent({ type: 'click', bubbles: true });
    assert.equal(mask.classList.contains('is-open') || stack.has('fx-mom-cover-sheet'), false);
    openSheet('#fx-mom-cover-sheet', { doc, stack, onClose: (_e, o) => closes.push(o?.reason) });
    closeBtn.dispatchEvent({ type: 'click', bubbles: true });
    openSheet('#fx-mom-cover-sheet', { doc, stack, onClose: () => closes.push('prog-close') });
    assert.equal(closeSheet('#fx-mom-cover-sheet', { doc, stack }), true);
    assert.equal(stack.has('fx-mom-cover-sheet') || mask.classList.contains('is-open'), false);
    assert.deepEqual(closes, ['backdrop', 'close-btn', 'prog-close']);
    const noBd = makeSheet('fx-static-no-bd').mask;
    openSheet('#fx-static-no-bd', { doc, stack, closeOnBackdrop: false, onClose: () => closes.push('no-bd') });
    noBd.dispatchEvent({ type: 'click', bubbles: true });
    assert.equal(noBd.classList.contains('is-open'), true);
    stack.close('fx-static-no-bd', { immediate: true });
    const anon = makeSheet('').mask;
    assert.match(openSheet(anon, { doc, stack, onClose: (_e, o) => closes.push(`anon:${o?.reason}`) }).id, /^fx-dialog-\d+$/);
    anon.dispatchEvent({ type: 'click', bubbles: true });
    assert.equal(anon.classList.contains('is-open') || closes.at(-1) !== 'anon:backdrop', false);
    const legacy = makeSheet('fx-legacy-sheet').mask; legacy.classList.add('is-open');
    legacy.dispatchEvent({ type: 'click', bubbles: true });
    assert.equal(legacy.classList.contains('is-open'), false);
    const dyn = makeSheet('fx-dyn-sheet').mask; dyn.setAttribute('data-fx-dynamic', '1'); dyn.classList.add('is-open');
    dyn.dispatchEvent({ type: 'click', bubbles: true });
    assert.equal(dyn.classList.contains('is-open'), true);
    store.dispose();
  });
});

test('[P1-2] radio-wiring 透传 closeRadioSettingsOverlay(opts)、源码 0 处 #fx-* 与 getStatus，且 [P2-2] bounty-tab-ui 传 activeStore', async () => {
  await withEnv(({ doc, El, panel }) => {
    const [queriedPanel, queriedDocAll, overlayOpts] = [[], [], []];
    const origPanelQs = panel.querySelector.bind(panel), origDocQsa = doc.querySelectorAll.bind(doc);
    panel.querySelector = (s) => (queriedPanel.push(s), origPanelQs(s));
    doc.querySelectorAll = (s) => (queriedDocAll.push(s), origDocQsa(s));
    const mountedViewEl = new El('section');
    let [capturedAppOpts, unmounted, destroyed] = [null, 0, 0];
    const savedHook = uiHooks.closeRadioSettingsOverlay, disposables = new DisposableStore();
    try {
      const wiring = mountRadioIntegration({
        panelEl: panel, disposables,
        ui: {
          createRadioHost: () => ({ mount: () => ({ viewEl: mountedViewEl }), attachApp() {}, syncDiscoverPill() {}, pulseDiscoverPill() {}, syncTheme() {}, syncClock() {}, open() {}, close() {}, handleBack() {}, onHostClosed() {}, unmount: () => { unmounted++; } }),
          createRadioApp: (opts) => { capturedAppOpts = opts; return { init() {}, destroy: () => { destroyed++; }, getState: () => ({}) }; },
          closeRadioSettingsOverlay: (opts) => { overlayOpts.push(opts); return true; },
        },
      });
      assert.equal(capturedAppOpts.rootEl, mountedViewEl);
      assert.equal('getStatus' in capturedAppOpts.hostBridge, false);
      assert.equal(queriedPanel.some((s) => s.includes('#fx-')), false);
      uiHooks.closeRadioSettingsOverlay({ immediate: true });
      uiHooks.closeRadioSettingsOverlay({ from: 'back' });
      assert.deepEqual(overlayOpts, [{ immediate: true }, { from: 'back' }]);
      wiring.teardown();
      assert.equal(unmounted === 1 && destroyed === 1, true);
      assert.deepEqual(overlayOpts.at(-1), { immediate: true });
      assert.equal(queriedDocAll.some((s) => s.includes('#fx-view-radio') || s.includes('#iosToast')), false);
    } finally { disposables.dispose(); uiHooks.closeRadioSettingsOverlay = savedHook; }
    assert.doesNotMatch(fs.readFileSync(path.join(TERMINAL_ROOT, 'core/radio-wiring.js'), 'utf8'), /#fx-|getJQ\(|batteryRatio/);
    const bountySrc = fs.readFileSync(path.join(TERMINAL_ROOT, 'ui/bounty-tab-ui.js'), 'utf8');
    assert.match(bountySrc, /activeStore\s*=\s*store/);
    assert.match(bountySrc, /bindHorizontalDragScroll\(scrollEl,\s*\{\s*disposables:\s*activeStore/);
    assert.doesNotMatch(bountySrc, /disposables:\s*fallbackStore/);
  });
});
