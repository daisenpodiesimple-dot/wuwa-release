import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const V2_ROOT = path.resolve(__dirname, '..');
const readV2 = (rel) => fs.readFileSync(path.join(V2_ROOT, rel), 'utf8');
const tick = (ms = 20) => new Promise((r) => setTimeout(r, ms));

function createMockElement(id = '', tagName = 'DIV') {
  const listeners = new Map();
  const classes = new Set();
  const attrs = new Map();
  const children = new Map();
  const props = new Map();
  return {
    id, tagName, value: '', min: '0', max: '100', checked: false, disabled: false,
    textContent: '', innerHTML: '', files: [], dataset: {},
    style: {
      props,
      setProperty: (k, v) => props.set(k, String(v)),
      removeProperty: (k) => props.delete(k),
      getPropertyValue: (k) => props.get(k) || '',
    },
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, f) => {
        const next = f === undefined ? !classes.has(c) : Boolean(f);
        if (next) classes.add(c); else classes.delete(c);
        return next;
      },
      contains: (c) => classes.has(c),
    },
    setAttribute: (k, v) => attrs.set(k, String(v)),
    getAttribute: (k) => (attrs.has(k) ? attrs.get(k) : null),
    removeAttribute: (k) => attrs.delete(k),
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => listeners.get(type)?.delete(fn),
    dispatchEvent(ev) {
      const event = ev && typeof ev === 'object' ? ev : { type: String(ev) };
      listeners.get(event.type)?.forEach((fn) => fn(event));
      return true;
    },
    querySelector: (sel) => children.get(sel) || null,
    querySelectorAll: () => [],
    registerChild: (sel, child) => (children.set(sel, child), child),
    focus() {},
    click() {},
  };
}

function createJqMock(registry) {
  const wrap = (target) => {
    const items = Array.isArray(target)
      ? target.filter(Boolean)
      : target && typeof target === 'object'
        ? [target]
        : typeof target === 'string'
          ? target.split(',').map((s) => registry.get(s.trim())).filter(Boolean)
          : [];
    const api = {
      length: items.length,
      0: items[0],
      val(v) { return arguments.length ? (items.forEach((e) => { e.value = v; }), api) : (items[0]?.value ?? ''); },
      text(v) { return arguments.length ? (items.forEach((e) => { e.textContent = String(v); }), api) : (items[0]?.textContent ?? ''); },
      html(v) { return arguments.length ? (items.forEach((e) => { e.innerHTML = String(v); }), api) : (items[0]?.innerHTML ?? ''); },
      attr(k, v) { return arguments.length === 1 ? items[0]?.getAttribute?.(k) : (items.forEach((e) => e.setAttribute?.(k, v)), api); },
      prop(k, v) { return arguments.length === 1 ? items[0]?.[k] : (items.forEach((e) => { e[k] = v; }), api); },
      is: (sel) => (sel === ':checked' ? Boolean(items[0]?.checked) : false),
      toggle: (s) => (items.forEach((e) => { e._visible = Boolean(s); }), api),
      show: () => (items.forEach((e) => { e._visible = true; }), api),
      hide: () => (items.forEach((e) => { e._visible = false; }), api),
      addClass: (c) => (String(c).split(/\s+/).filter(Boolean).forEach((k) => items.forEach((e) => e.classList?.add(k))), api),
      removeClass: (c) => (String(c).split(/\s+/).filter(Boolean).forEach((k) => items.forEach((e) => e.classList?.remove(k))), api),
      toggleClass: (c, f) => (items.forEach((e) => e.classList?.toggle(c, f)), api),
      hasClass: (c) => Boolean(items[0]?.classList?.contains(c)),
      css: () => api, on: () => api, off: () => api, each: () => api,
      find: () => wrap([]), map: () => ({ get: () => [] }), filter: () => api,
      empty: () => (items.forEach((e) => { e.innerHTML = ''; }), api),
      append: () => api, closest: () => wrap([]), remove: () => api, data: () => undefined, trigger: () => api,
    };
    return api;
  };
  return wrap;
}

class MockCustomEvent {
  constructor(type, init = {}) { this.type = type; this.detail = init.detail; }
}

function setupGlobalEnv() {
  const map = new Map();
  let failWrite = false;
  const storage = {
    setFailWrite: (v) => { failWrite = Boolean(v); },
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { if (failWrite) throw new Error('QuotaExceededError'); map.set(k, String(v)); },
    removeItem: (k) => map.delete(k),
    clear: () => map.clear(),
  };
  const docElements = new Map();
  const hostListeners = new Map();
  const dispatchedEvents = [];
  const registry = new Map();
  const jq = createJqMock(registry);
  const documentMock = {
    body: createMockElement('body', 'BODY'),
    documentElement: createMockElement('html', 'HTML'),
    querySelector: (sel) => docElements.get(sel) || null,
    getElementById: (id) => docElements.get('#' + id) || null,
    querySelectorAll: () => [],
    createElement: (tag) => createMockElement('', tag.toUpperCase()),
  };
  const hostWin = {
    document: documentMock,
    localStorage: storage,
    CustomEvent: MockCustomEvent,
    $: jq,
    URL: { revoked: [], revokeObjectURL(u) { this.revoked.push(u); } },
    confirm: () => true,
    prompt: () => '',
    alert: () => {},
    addEventListener(t, fn) {
      if (!hostListeners.has(t)) hostListeners.set(t, new Set());
      hostListeners.get(t).add(fn);
    },
    removeEventListener: (t, fn) => hostListeners.get(t)?.delete(fn),
    dispatchEvent(ev) {
      dispatchedEvents.push(ev.type);
      hostListeners.get(ev.type)?.forEach((fn) => fn(ev));
      return true;
    },
  };
  globalThis.window = { parent: hostWin, document: documentMock, localStorage: storage, $: jq, addEventListener() {}, removeEventListener() {} };
  globalThis.document = documentMock;
  globalThis.localStorage = storage;
  globalThis.$ = jq;
  globalThis.CustomEvent = MockCustomEvent;
  globalThis.Event = class { constructor(type, opts = {}) { this.type = type; this.bubbles = Boolean(opts.bubbles); } };
  globalThis.confirm = () => true;
  globalThis.prompt = () => '';
  globalThis.alert = () => {};
  return { storage, docElements, registry, hostWin, dispatchedEvents };
}

test('终端 chat-appearance.css 严格限定作用域、排除媒体与报错气泡并修复混排折行', () => {
  const css = readV2('packages/terminal/ui/styles/chat-appearance.css');
  assert.match(css, /#fx-skin-preview\s+\.fx-msg-bubble\s*\{[^}]*display:\s*inline-block\s*;/);
  assert.doesNotMatch(css, /#fx-main-panel\[data-fx-bold="true"\]\s+\.fx-msg-bubble\b/);
  assert.match(css, /#fx-main-panel\[data-fx-bold="true"\]\s+#fx-view-chat\s+\.fx-msg-bubble/);
  assert.match(css, /#fx-main-panel\[data-fx-bold="true"\]\s+#fx-skin-preview\s+\.fx-msg-bubble/);
  assert.doesNotMatch(css, /flex-direction:\s*column[\s\S]*?justify-content:\s*center/);
  assert.match(css, /display:\s*block;\s*\r?\n\s*align-content:\s*center;/);

  const cleanCss = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const extractSelectors = (text) => [...text.matchAll(/([^\{\}]+)\{/g)].map((m) => m[1].trim());
  const selectors = extractSelectors(cleanCss);
  const bubbleSkinSelectors = selectors.filter((s) => s.includes('[data-fx-bubble'));
  assert.ok(bubbleSkinSelectors.length >= 10);
  for (const rawSel of bubbleSkinSelectors) {
    for (const part of rawSel.split(',').map((p) => p.trim())) {
      assert.ok(part.includes('#fx-view-chat') || part.includes('#fx-skin-preview'), `未限定作用域: ${part}`);
      if (part.includes('.fx-msg-bubble')) {
        assert.ok(
          part.includes(':not(.fx-msg-bubble-transparent)') &&
            part.includes(':not(.fx-msg-bubble-media)') &&
            part.includes(':not(.fx-msg-bubble-error)'),
          `未排除特殊气泡: ${part}`
        );
      }
    }
  }
  const wpSelectors = selectors.filter((s) => s.includes('.fx-has-wallpaper'));
  assert.ok(wpSelectors.length >= 12);
  for (const rawSel of wpSelectors) {
    for (const part of rawSel.split(',').map((p) => p.trim())) {
      assert.ok(part.includes('#fx-main-panel'), `壁纸规则未限定作用域: ${part}`);
    }
  }
  const assertWpOtherExclusions = (list, label) => {
    for (const rawSel of list) {
      for (const part of rawSel.split(',').map((p) => p.trim())) {
        assert.ok(part.includes('#fx-main-panel'), `${label}未限定作用域: ${part}`);
        assert.ok(part.includes('.fx-msg-bubble'), `${label}缺少 .fx-msg-bubble: ${part}`);
        assert.ok(part.includes(':not(.fx-msg-bubble-transparent)'), `${label}未排除透明气泡: ${part}`);
        assert.ok(part.includes(':not(.fx-msg-bubble-media)'), `${label}未排除媒体气泡: ${part}`);
        assert.ok(part.includes(':not(.fx-msg-bubble-error)'), `${label}未排除报错气泡: ${part}`);
      }
    }
  };
  const wpOther = selectors.filter((s) => s.includes('.fx-has-wallpaper') && s.includes('.fx-msg-wrapper.other'));
  assert.equal(wpOther.length, 4);
  assertWpOtherExclusions(wpOther, '壁纸气泡规则');

  const mobileMediaMatch = cleanCss.match(
    /@media\s*\(hover:\s*none\)\s*and\s*\(pointer:\s*coarse\)\s*\{((?:[^{}]*|\{[^{}]*\})*)\}/
  );
  assert.ok(mobileMediaMatch, '缺少触屏移动端壁纸降级 @media 规则');
  const mobileBlock = mobileMediaMatch[1];
  const mobileWpOther = extractSelectors(mobileBlock).filter(
    (s) => s.includes('.fx-has-wallpaper') && s.includes('.fx-msg-wrapper.other')
  );
  assert.equal(mobileWpOther.length, 2);
  assert.ok(mobileWpOther.some((s) => !s.includes('[data-theme="dark"]')));
  assert.ok(mobileWpOther.some((s) => s.includes('[data-theme="dark"]')));
  assertWpOtherExclusions(mobileWpOther, '移动端壁纸气泡规则');
  assert.match(mobileBlock, /backdrop-filter:\s*none\s*;/);

  const desktopCss = cleanCss.replace(mobileMediaMatch[0], '');
  const desktopWpOther = extractSelectors(desktopCss).filter(
    (s) => s.includes('.fx-has-wallpaper') && s.includes('.fx-msg-wrapper.other')
  );
  assert.equal(desktopWpOther.length, 2);
  assert.ok(desktopWpOther.some((s) => !s.includes('[data-theme="dark"]')));
  assert.ok(desktopWpOther.some((s) => s.includes('[data-theme="dark"]')));
  assertWpOtherExclusions(desktopWpOther, '桌面端壁纸气泡规则');
});

test('楼层小手机 03-chat-appearance.css 修复时间分隔选择器、壁纸对比度与行内混排', () => {
  const css = readV2('packages/regex-feixun-phone/ui/styles/03-chat-appearance.css');
  assert.doesNotMatch(css, /\.fxp-time-sep\b/);
  assert.match(css, /\.fxp-shell\[data-fx-has-wallpaper\]\s+\.fxp-time-divider\s+\.fxp-time-pill/);
  assert.match(css, /\.fxp-shell\[data-theme="light"\]\[data-fx-has-wallpaper\]\s+\.fxp-time-divider\s+\.fxp-time-pill/);
  assert.match(css, /\.fxp-shell\[data-fx-has-wallpaper\]\s+\.fxp-poke\s+span/);
  assert.match(css, /\.fxp-shell\[data-theme="light"\]\[data-fx-has-wallpaper\]\s+\.fxp-poke\s+span/);
  assert.match(css, /\.fxp-shell\[data-fx-has-wallpaper\]\s+\.fxp-quote[\s\S]*?backdrop-filter:\s*blur\(/);
  assert.match(css, /\.fxp-shell\[data-theme="light"\]\[data-fx-has-wallpaper\]\s+\.fxp-quote/);
  assert.doesNotMatch(css, /display:\s*flex;\s*\r?\n\s*flex-direction:\s*column;/);
  assert.doesNotMatch(css, /justify-content:\s*center;/);
  assert.match(css, /\.fxp-bubble:not\(\.is-emoji-only\):not\(\.is-media-card\)\s*\{[^}]*display:\s*block;\s*\r?\n\s*align-content:\s*center;/);
});

test('chat-appearance.js 保留写入失败提示、清缓存后恢复皮肤并支持重置闭环与句柄清理', async () => {
  const env = setupGlobalEnv();
  const { DisposableStore } = await import('../shared/utils/dom.js');
  const { FX_EVENT_APPEARANCE_CHANGED } = await import('../shared/contracts/feixun-assets.js');
  const { fxBlobUrlMap, fxClearImageCache } = await import('../packages/terminal/core/image-cache.js');
  const { DEFAULT_APPEARANCE_PREFS, resolveWallpaperItem, resolveBubbleItem } = await import('../packages/terminal/data/feixun-skins.js');
  const { bindChatAppearance, refreshChatAppearance, resetChatAppearance } = await import('../packages/terminal/ui/chat-appearance.js');

  const panel = createMockElement('fx-main-panel');
  const bgSelect = panel.registerChild('#fx-wallpaper', createMockElement('fx-wallpaper', 'SELECT'));
  const bubbleSelect = panel.registerChild('#fx-bubbles', createMockElement('fx-bubbles', 'SELECT'));
  const boldToggle = panel.registerChild('#fx-appearance-bold', createMockElement('fx-appearance-bold', 'INPUT'));
  const noteEl = panel.registerChild('#fx-appearance-note', createMockElement('fx-appearance-note', 'OUTPUT'));
  const previewEl = panel.registerChild('#fx-skin-preview', createMockElement('fx-skin-preview'));
  const chatAreaEl = panel.registerChild('#fx-chat-area', createMockElement('fx-chat-area'));
  env.docElements.set('#fx-main-panel', panel);

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false });
  const disposables = new DisposableStore();
  try {
    bindChatAppearance(disposables);
    await tick();

    env.storage.setFailWrite(true);
    bgSelect.value = '80820002';
    bubbleSelect.value = '80810002';
    boldToggle.checked = true;
    bgSelect.dispatchEvent({ type: 'change' });
    await tick();
    assert.equal(noteEl.textContent, '当前浏览器未能保存外观设置。');

    env.storage.setFailWrite(false);
    bgSelect.dispatchEvent({ type: 'change' });
    await tick();
    assert.match(noteEl.textContent, /.+/);

    const wp = resolveWallpaperItem('80820002');
    const bb = resolveBubbleItem('80810002');
    fxBlobUrlMap.set(wp.url, 'blob:stale-wp');
    fxBlobUrlMap.set(bb.base, 'blob:stale-bb');
    await refreshChatAppearance();
    assert.equal(panel.style.getPropertyValue('--fx-game-scene'), 'url("blob:stale-wp")');

    await fxClearImageCache();
    env.dispatchedEvents.length = 0;
    await refreshChatAppearance();
    assert.equal(panel.style.getPropertyValue('--fx-game-scene'), '');
    assert.equal(panel.style.getPropertyValue('--fx-bubble-base'), '');
    assert.ok(env.dispatchedEvents.includes(FX_EVENT_APPEARANCE_CHANGED));
    assert.equal(chatAreaEl.classList.contains('fx-has-wallpaper'), false);
    assert.equal(previewEl.classList.contains('fx-has-wallpaper'), false);

    env.dispatchedEvents.length = 0;
    await resetChatAppearance();
    assert.equal(bgSelect.value, DEFAULT_APPEARANCE_PREFS.background);
    assert.equal(bubbleSelect.value, DEFAULT_APPEARANCE_PREFS.bubble);
    assert.equal(boldToggle.checked, DEFAULT_APPEARANCE_PREFS.boldText);
    assert.equal(panel.dataset.fxBubble, undefined);
    assert.equal(panel.dataset.fxBold, undefined);
    assert.equal(panel.dataset.fxHasWallpaper, undefined);
    assert.deepEqual(JSON.parse(env.storage.getItem('wuwa.feixun.appearance.v1')), DEFAULT_APPEARANCE_PREFS);
    assert.ok(env.dispatchedEvents.includes(FX_EVENT_APPEARANCE_CHANGED));

    disposables.dispose();
    panel.dataset.fxBubble = 'sentinel';
    await refreshChatAppearance();
    assert.equal(panel.dataset.fxBubble, 'sentinel');
  } finally {
    disposables.dispose();
    globalThis.fetch = origFetch;
  }
});

test('settings-modals-ui.js 清缓存刷新外观与重置飞讯设置重置外观联动生效', async () => {
  const env = setupGlobalEnv();
  const { DisposableStore } = await import('../shared/utils/dom.js');
  const { bindChatAppearance } = await import('../packages/terminal/ui/chat-appearance.js');
  const { bindSettingsModalsEvents, runClearFxImageCache, runResetFeixunSettings } = await import('../packages/terminal/ui/settings-modals-ui.js');
  const { resolveWallpaperItem, DEFAULT_APPEARANCE_PREFS } = await import('../packages/terminal/data/feixun-skins.js');
  const { fxBlobUrlMap } = await import('../packages/terminal/core/image-cache.js');
  const { resetOverlayStack } = await import('../packages/terminal/ui/kit/overlay-stack.js');
  const { teardownToast } = await import('../packages/terminal/ui/kit/toast.js');

  const panel = createMockElement('fx-main-panel');
  const bgSelect = panel.registerChild('#fx-wallpaper', createMockElement('fx-wallpaper', 'SELECT'));
  const bubbleSelect = panel.registerChild('#fx-bubbles', createMockElement('fx-bubbles', 'SELECT'));
  const boldToggle = panel.registerChild('#fx-appearance-bold', createMockElement('fx-appearance-bold', 'INPUT'));
  panel.registerChild('#fx-appearance-note', createMockElement('fx-appearance-note', 'OUTPUT'));
  panel.registerChild('#fx-skin-preview', createMockElement('fx-skin-preview'));
  panel.registerChild('#fx-chat-area', createMockElement('fx-chat-area'));
  const appendedNodes = [];
  let confirmDialogCount = 0;
  const origCreateEl = globalThis.document.createElement;
  const enhanceMockNode = (el) => {
    if (!el || el._enhanced) return el;
    el._enhanced = true;
    el.nodeType = 1;
    el.ownerDocument = globalThis.document;
    el.isConnected = true;
    el.parentNode = null;
    el._kids = [];
    el.querySelectorAll ??= () => [];
    el.contains ??= (t) => t === el || Boolean(el._fakeContains && t === el._fakeContains);
    el.closest ??= (sel) => (sel === '[data-action]' && el.getAttribute('data-action') ? el : null);
    el.remove ??= () => { el.parentNode = null; };
    el.appendChild ??= (child) => {
      enhanceMockNode(child);
      child.parentNode = el;
      el._kids.push(child);
      if (child.id) el.registerChild?.('#' + child.id, child);
      return child;
    };
    return el;
  };
  enhanceMockNode(panel);
  const origPanelAppend = panel.appendChild;
  panel.appendChild = (child) => {
    origPanelAppend(child);
    appendedNodes.push(child);
    if (child.getAttribute('role') === 'alertdialog') {
      confirmDialogCount++;
      const btn = enhanceMockNode(createMockElement('', 'BUTTON'));
      btn.setAttribute('data-action', 'confirm');
      child._fakeContains = btn;
      queueMicrotask(() => child.dispatchEvent({ type: 'click', target: btn, stopPropagation() {} }));
    }
    return child;
  };
  globalThis.document.createElement = (tag) => enhanceMockNode(origCreateEl(tag));
  env.docElements.set('#fx-main-panel', panel);
  env.registry.set('#fx-main-panel', panel);

  let globalVars = {};
  globalThis.getVariables = (opts) => (opts?.type === 'global' ? globalVars : {});
  globalThis.replaceVariables = async (next, opts) => { if (opts?.type === 'global') globalVars = next; };
  globalThis.insertOrAssignVariables = async () => {};

  const origFetch = globalThis.fetch;
  globalThis.fetch = async () => ({ ok: false });
  const disposables = new DisposableStore();
  try {
    bindSettingsModalsEvents();
    bindChatAppearance(disposables);
    await tick();

    bgSelect.value = '80820004';
    bubbleSelect.value = '80810003';
    boldToggle.checked = true;
    bgSelect.dispatchEvent({ type: 'change' });
    await tick();

    const wp = resolveWallpaperItem('80820004');
    fxBlobUrlMap.set(wp.url, 'blob:expired-wallpaper');
    await runClearFxImageCache();
    assert.equal(panel.style.getPropertyValue('--fx-game-scene'), '');

    await runResetFeixunSettings();
    assert.equal(confirmDialogCount, 1);
    const toastNode = appendedNodes.find((n) => n.id === 'fx-kit-toast-pill');
    assert.ok(toastNode && toastNode._kids.some((k) => k.textContent.includes('已恢复默认设置')));
    assert.equal(bgSelect.value, DEFAULT_APPEARANCE_PREFS.background);
    assert.equal(bubbleSelect.value, DEFAULT_APPEARANCE_PREFS.bubble);
    assert.equal(boldToggle.checked, false);
    assert.deepEqual(JSON.parse(env.storage.getItem('wuwa.feixun.appearance.v1')), DEFAULT_APPEARANCE_PREFS);
  } finally {
    disposables.dispose();
    teardownToast();
    resetOverlayStack('test-cleanup');
    globalThis.document.createElement = origCreateEl;
    globalThis.fetch = origFetch;
  }
});

function matchesCompound(node, compound) {
  let s = String(compound || '').trim();
  if (!s) return false;
  const tagMatch = s.match(/^[a-zA-Z][\w-]*/);
  if (tagMatch) {
    if (node.tagName !== tagMatch[0].toUpperCase()) return false;
    s = s.slice(tagMatch[0].length);
  }
  while (s.length > 0) {
    if (s.startsWith('#')) {
      const m = s.match(/^#([\w-]+)/);
      if (!m || node.id !== m[1]) return false;
      s = s.slice(m[0].length);
    } else if (s.startsWith('.')) {
      const m = s.match(/^\.([\w-]+)/);
      if (!m || !node.classList.contains(m[1])) return false;
      s = s.slice(m[0].length);
    } else if (s.startsWith(':not(')) {
      const end = s.indexOf(')');
      if (end === -1) return false;
      if (matchesCompound(node, s.slice(5, end))) return false;
      s = s.slice(end + 1);
    } else if (s.startsWith('[')) {
      const m = s.match(/^\[([^\]]+)\]/);
      if (!m) return false;
      const expr = m[1];
      const eq = expr.indexOf('=');
      if (eq === -1) {
        if (node.getAttribute(expr.trim()) === null) return false;
      } else {
        const k = expr.slice(0, eq).trim();
        const v = expr.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
        if (node.getAttribute(k) !== v) return false;
      }
      s = s.slice(m[0].length);
    } else {
      return false;
    }
  }
  return true;
}

function matchesSelector(node, selector) {
  for (const rawPart of String(selector).split(',')) {
    const parts = rawPart.trim().split(/\s+/).filter(Boolean);
    if (!parts.length) continue;
    if (!matchesCompound(node, parts[parts.length - 1])) continue;
    let cur = node.parentNode;
    let idx = parts.length - 2;
    while (idx >= 0 && cur) {
      if (matchesCompound(cur, parts[idx])) idx--;
      cur = cur.parentNode;
    }
    if (idx < 0) return true;
  }
  return false;
}

const VOID_HTML_TAGS = new Set([
  'AREA', 'BASE', 'BR', 'COL', 'EMBED', 'HR', 'IMG', 'INPUT',
  'LINK', 'META', 'PARAM', 'SOURCE', 'TRACK', 'WBR',
]);
const BUBBLING_EVENTS = new Set([
  'click', 'dblclick', 'input', 'change', 'keydown', 'keyup',
  'pointerdown', 'pointerup', 'focusout', 'touchstart', 'touchend',
]);
const HTML_DECODE_MAP = { quot: '"', lt: '<', gt: '>', amp: '&' };

function decodeHtmlText(str) {
  return String(str || '').replace(/&(quot|#0*39|#x0*27|lt|gt|amp);/gi, (_, ent) => {
    const low = ent.toLowerCase();
    return low.startsWith('#') ? "'" : (HTML_DECODE_MAP[low] || `&${ent};`);
  });
}

function populateNodeFromHtml(root, html, ownerDoc) {
  const clean = String(html || '').replace(/<!--[\s\S]*?-->/g, '');
  const stack = [root];
  const tokenRe = /<\/?([a-zA-Z][\w-]*)((?:"[^"]*"|'[^']*'|[^>"'])*)\s*(\/?)>|([^<]+)/g;
  const attrRe = /([^\s=/>]+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;
  let m;
  while ((m = tokenRe.exec(clean)) !== null) {
    if (m[4] !== undefined) {
      const top = stack[stack.length - 1];
      const txt = decodeHtmlText(m[4]);
      if (top) {
        top._textContent = (top._textContent || '') + txt;
        if (top.tagName === 'TEXTAREA') top.value = top._textContent;
      }
      continue;
    }
    const tagUpper = m[1].toUpperCase();
    if (m[0].startsWith('</')) {
      for (let i = stack.length - 1; i >= 1; i--) {
        if (stack[i].tagName === tagUpper) {
          const closed = stack[i];
          if (closed.tagName === 'OPTION' && !closed.hasAttribute('value')) {
            closed.value = closed._textContent || '';
          } else if (closed.tagName === 'SELECT') {
            const opts = closed.children.filter((c) => c.tagName === 'OPTION');
            const sel = opts.find((o) => o._selected) || opts[0];
            closed.value = sel ? sel.value : '';
          }
          stack.length = i;
          break;
        }
      }
      continue;
    }
    const el = createDomNode(tagUpper, { ownerDocument: ownerDoc });
    attrRe.lastIndex = 0;
    let am;
    while ((am = attrRe.exec(m[2] || '')) !== null) {
      const key = am[1].toLowerCase();
      const val = decodeHtmlText(am[2] ?? am[3] ?? am[4] ?? '');
      el.setAttribute(key, val);
      if (tagUpper === 'INPUT') {
        if (key === 'value') el.value = val;
        else if (key === 'checked') el.checked = true;
      } else if (tagUpper === 'OPTION') {
        if (key === 'value') el.value = val;
        else if (key === 'selected') el._selected = true;
      }
    }
    stack[stack.length - 1].appendChild(el);
    if (!m[3] && !VOID_HTML_TAGS.has(tagUpper)) stack.push(el);
  }
}

function createDomNode(tagName = 'DIV', opts = {}) {
  const classes = new Set(String(opts.className || '').split(/\s+/).filter(Boolean));
  const attrs = new Map();
  const listeners = new Map();
  const props = new Map();
  const dataset = {};
  const node = {
    nodeType: opts.nodeType ?? 1,
    tagName: String(tagName || 'DIV').toUpperCase(),
    id: opts.id || '',
    value: '',
    checked: false,
    disabled: false,
    open: false,
    _textContent: opts.textContent || '',
    _innerHtml: '',
    clientWidth: opts.clientWidth ?? 800,
    scrollWidth: opts.scrollWidth ?? 800,
    offsetWidth: opts.offsetWidth ?? 100,
    ownerDocument: opts.ownerDocument || null,
    _connectedRoot: Boolean(opts._connectedRoot),
    children: [],
    parentNode: null,
    shadowRoot: null,
    dataset,
    style: {
      display: '',
      cssText: '',
      marginTop: '',
      transition: '',
      opacity: '',
      width: '',
      transform: '',
      left: '',
      right: '',
      backgroundImage: '',
      backgroundSize: '',
      props,
      setProperty: (k, v) => props.set(k, String(v)),
      removeProperty: (k) => props.delete(k),
      getPropertyValue: (k) => props.get(k) || '',
    },
    get textContent() {
      if (!node.children.length) return node._textContent;
      return node._textContent + node.children.map((c) => c.textContent).join('');
    },
    set textContent(val) {
      node._textContent = String(val ?? '');
      node._innerHtml = '';
      node.children = [];
    },
    get innerHTML() {
      return node._innerHtml;
    },
    set innerHTML(val) {
      node._innerHtml = String(val ?? '');
      node._textContent = '';
      node.children = [];
      if (node._innerHtml.includes('<')) populateNodeFromHtml(node, node._innerHtml, node.ownerDocument);
      else node._textContent = decodeHtmlText(node._innerHtml);
    },
    get className() {
      return [...classes].join(' ');
    },
    set className(val) {
      classes.clear();
      String(val || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c));
    },
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)),
      remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, f) => {
        const next = f === undefined ? !classes.has(c) : Boolean(f);
        if (next) classes.add(c); else classes.delete(c);
        return next;
      },
      contains: (c) => classes.has(c),
    },
    get isConnected() {
      let cur = node;
      while (cur) {
        if (cur._connectedRoot) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    get firstChild() {
      return node.children[0] || null;
    },
    get childElementCount() {
      return node.children.length;
    },
    get nextSibling() {
      return node.nextElementSibling;
    },
    get nextElementSibling() {
      if (!node.parentNode) return null;
      const list = node.parentNode.children;
      const idx = list.indexOf(node);
      return idx >= 0 && idx + 1 < list.length ? list[idx + 1] : null;
    },
    get previousElementSibling() {
      if (!node.parentNode) return null;
      const list = node.parentNode.children;
      const idx = list.indexOf(node);
      return idx > 0 ? list[idx - 1] : null;
    },
    setAttribute(k, v) {
      const val = String(v);
      attrs.set(k, val);
      if (k === 'id') node.id = val;
      else if (k === 'class') node.className = val;
      else if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        dataset[camel] = val;
      }
    },
    getAttribute(k) {
      if (k === 'id') return node.id || null;
      if (k === 'class') return node.className || null;
      if (attrs.has(k)) return attrs.get(k);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        if (camel in dataset) return String(dataset[camel]);
      }
      return null;
    },
    hasAttribute(k) {
      return node.getAttribute(k) !== null;
    },
    removeAttribute(k) {
      attrs.delete(k);
      if (k === 'id') node.id = '';
      else if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        delete dataset[camel];
      }
    },
    appendChild(child) {
      if (!child) return child;
      child.remove?.();
      child.parentNode = node;
      if (!child.ownerDocument && node.ownerDocument) child.ownerDocument = node.ownerDocument;
      node.children.push(child);
      return child;
    },
    append(...items) {
      for (const item of items) {
        if (item && typeof item === 'object') node.appendChild(item);
      }
    },
    replaceChildren(...items) {
      for (const ch of [...node.children]) ch.parentNode = null;
      node.children = [];
      node.append(...items);
    },
    insertAdjacentElement(pos, child) {
      if (!child) return null;
      if (pos === 'beforeend') return node.appendChild(child);
      if (pos === 'afterbegin') {
        child.remove?.();
        child.parentNode = node;
        node.children.unshift(child);
        return child;
      }
      if (!node.parentNode) return null;
      child.remove?.();
      const siblings = node.parentNode.children;
      const idx = siblings.indexOf(node);
      if (idx === -1) return null;
      child.parentNode = node.parentNode;
      if (!child.ownerDocument && node.ownerDocument) child.ownerDocument = node.ownerDocument;
      siblings.splice(pos === 'beforebegin' ? idx : idx + 1, 0, child);
      return child;
    },
    remove() {
      if (!node.parentNode) return;
      const list = node.parentNode.children;
      const idx = list.indexOf(node);
      if (idx >= 0) list.splice(idx, 1);
      node.parentNode = null;
    },
    attachShadow() {
      const sr = createDomNode('#SHADOW-ROOT', { nodeType: 11, _connectedRoot: true, ownerDocument: node.ownerDocument });
      sr.host = node;
      node.shadowRoot = sr;
      return sr;
    },
    showModal() { node.open = true; },
    close() { node.open = false; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => listeners.get(type)?.delete(fn),
    dispatchEvent(ev) {
      const event = ev && typeof ev === 'object' ? { ...ev } : { type: String(ev) };
      if (!event.target) event.target = node;
      if (typeof event.preventDefault !== 'function') event.preventDefault = () => { event.defaultPrevented = true; };
      if (typeof event.stopPropagation !== 'function') event.stopPropagation = () => { event._stopped = true; };
      const shouldBubble = event.bubbles !== undefined ? Boolean(event.bubbles) : BUBBLING_EVENTS.has(event.type);
      let cur = node;
      while (cur) {
        event.currentTarget = cur;
        cur._listeners?.get(event.type)?.forEach((fn) => fn(event));
        if (!shouldBubble || event._stopped) break;
        cur = cur.parentNode;
      }
      return !event.defaultPrevented;
    },
    _listeners: listeners,
    contains(target) {
      let cur = target;
      while (cur) {
        if (cur === node) return true;
        cur = cur.parentNode;
      }
      return false;
    },
    closest(sel) {
      let cur = node;
      while (cur) {
        if (cur.nodeType === 1 && matchesSelector(cur, sel)) return cur;
        cur = cur.parentNode;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (cur) => {
        for (const ch of cur.children || []) {
          if (matchesSelector(ch, sel)) out.push(ch);
          walk(ch);
        }
      };
      walk(node);
      return out;
    },
    querySelector(sel) {
      return node.querySelectorAll(sel)[0] || null;
    },
    getElementById(id) {
      const cleanId = String(id || '').replace(/^#/, '');
      const walk = (cur) => {
        for (const ch of cur.children || []) {
          if (ch.id === cleanId) return ch;
          const hit = walk(ch);
          if (hit) return hit;
        }
        return null;
      };
      return walk(node);
    },
    scrollIntoView() {},
    select() {},
    focus() {},
    click() {
      node.dispatchEvent({ type: 'click', bubbles: true });
    },
  };
  if (opts.attrs) {
    for (const [k, v] of Object.entries(opts.attrs)) node.setAttribute(k, v);
  }
  return node;
}

function createMiniDocument(hostWin) {
  const html = createDomNode('HTML', { _connectedRoot: true });
  const body = createDomNode('BODY', { id: 'body' });
  const doc = {
    documentElement: html,
    body,
    defaultView: hostWin,
    createElement: (tag) => createDomNode(tag, { ownerDocument: doc }),
    getElementById: (id) => html.getElementById(id),
    querySelector: (sel) => html.querySelector(sel),
    querySelectorAll: (sel) => html.querySelectorAll(sel),
  };
  html.ownerDocument = doc;
  body.ownerDocument = doc;
  html.appendChild(body);
  return doc;
}

function createDomJq(doc) {
  const wrap = (input) => {
    const items = Array.isArray(input)
      ? input.filter(Boolean)
      : input && typeof input === 'object'
        ? [input]
        : typeof input === 'string'
          ? doc.querySelectorAll(input)
          : [];
    const api = {
      length: items.length,
      0: items[0],
      first: () => wrap(items.slice(0, 1)),
      val(v) { return arguments.length ? (items.forEach((e) => { e.value = v; }), api) : (items[0]?.value ?? ''); },
      text(v) { return arguments.length ? (items.forEach((e) => { e.textContent = String(v); }), api) : (items[0]?.textContent ?? ''); },
      html(v) { return arguments.length ? (items.forEach((e) => { e.innerHTML = String(v); }), api) : (items[0]?.innerHTML ?? ''); },
      prop(k, v) { return arguments.length === 1 ? items[0]?.[k] : (items.forEach((e) => { e[k] = v; }), api); },
      show: () => (items.forEach((e) => { e.style.display = 'block'; }), api),
      hide: () => (items.forEach((e) => { e.style.display = 'none'; }), api),
      append: (child) => (items.forEach((e) => { if (child && typeof child === 'object') e.appendChild(child); }), api),
      empty: () => (items.forEach((e) => { e.children = []; e.innerHTML = ''; }), api),
      addClass: (c) => (String(c).split(/\s+/).filter(Boolean).forEach((k) => items.forEach((e) => e.classList.add(k))), api),
      removeClass: (c) => (String(c).split(/\s+/).filter(Boolean).forEach((k) => items.forEach((e) => e.classList.remove(k))), api),
      hasClass: (c) => Boolean(items[0]?.classList.contains(c)),
    };
    return api;
  };
  return wrap;
}

function withRestoredGlobals(keys, fn) {
  const backup = new Map();
  for (const k of keys) {
    backup.set(k, Object.prototype.hasOwnProperty.call(globalThis, k) ? globalThis[k] : undefined);
  }
  const restore = () => {
    for (const [k, v] of backup.entries()) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  };
  try {
    const res = fn();
    if (res && typeof res.then === 'function') return res.finally(restore);
    restore();
    return res;
  } catch (err) {
    restore();
    throw err;
  }
}

test('status-bar tab-opt-settings.js 优先读取 V2 stat_data.角色 并兼容 V1 女性角色', async () => {
  await withRestoredGlobals(
    ['window', 'document', 'localStorage', '$', 'getAllVariables', 'getVariables', 'fetch', 'requestAnimationFrame'],
    async () => {
      const env = setupGlobalEnv();
      const doc = createMiniDocument(env.hostWin);
      const sbRoot = createDomNode('DIV', { id: 'sb-root', className: 'sb-root', ownerDocument: doc });
      const card = createDomNode('DIV', { className: 'tide-card expanded', ownerDocument: doc });
      card.appendChild(createDomNode('DIV', { className: 'char-portrait-layer', ownerDocument: doc }));
      card.appendChild(createDomNode('DIV', { id: 'portrait-toggle-btn', ownerDocument: doc }));
      card.appendChild(createDomNode('DIV', { className: 'portrait-settings-body', ownerDocument: doc }));
      const pageChars = createDomNode('DIV', { id: 'page-chars', className: 'tab-page active', ownerDocument: doc });
      const detailEl = createDomNode('DIV', { id: 'char-detail', ownerDocument: doc });
      pageChars.appendChild(createDomNode('DIV', { id: 'portrait-switch-btn', ownerDocument: doc }));
      pageChars.appendChild(detailEl);
      card.appendChild(pageChars);
      sbRoot.appendChild(card);
      const host = createDomNode('DIV', { id: 'wuwa-live-statusbar', ownerDocument: doc });
      doc.body.appendChild(host);
      const sr = host.attachShadow({ mode: 'open' });
      sr.appendChild(sbRoot);

      const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
      const { state } = await import('../packages/status-bar/core/state-settings.js');
      const { toggleCharPortrait } = await import('../packages/status-bar/ui/tab-opt-settings.js');

      globalThis.fetch = async () => ({ ok: false });
      globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
      env.hostWin.requestAnimationFrame = globalThis.requestAnimationFrame;
      setShadowRoot(sr);

      try {
        let curStatData = {
          角色: { 守岸人: { 性别: '女', 身份: '黑海岸守岸人', 是否在场: true, 对主角关系: { 好感度: 60, 信任度: 60, 亲密度: 40 } } },
        };
        globalThis.getAllVariables = () => ({ stat_data: curStatData });
        globalThis.getVariables = () => ({ stat_data: curStatData });

        state.targetMessageId = -1;
        state.showCharPortrait = true;
        state.currentActiveChar = '守岸人';
        state.tabRendered['page-chars'] = true;
        toggleCharPortrait();
        await tick(40);
        assert.ok(detailEl.innerHTML.includes('黑海岸守岸人'));

        state.showCharPortrait = true;
        state.currentActiveChar = '秧秧';
        curStatData = {
          女性角色: { 秧秧: { 性别: '女', 身份: '夜归巡尉', 是否在场: true, 对主角关系: { 好感度: 50, 信任度: 50, 亲密度: 20 } } },
        };
        toggleCharPortrait();
        await tick(40);
        assert.ok(detailEl.innerHTML.includes('夜归巡尉'));
      } finally {
        setShadowRoot(null);
      }
    }
  );
});

async function waitForEditModal(root, expectedTitle = '') {
  for (let i = 0; i < 80; i++) {
    const dlg = root.querySelector('#wuwa-edit-modal');
    const isOpen = dlg && (dlg.open || dlg.classList.contains('open')) && !dlg.classList.contains('is-closing');
    if (isOpen) {
      const title = dlg.querySelector('.ww-modal-title')?.textContent || '';
      if (!expectedTitle || title === expectedTitle) return dlg;
    }
    await tick(10);
  }
  throw new Error(`等待弹窗超时${expectedTitle ? `: ${expectedTitle}` : ''}`);
}

test('status-bar profile-store.js 暂存 pendingEditMode 不污染缓存、拆分武器前缀并保存姓名与去重武器名', async () => {
  await withRestoredGlobals(
    ['window', 'document', 'localStorage', '$', 'CSS', 'getVariables', 'replaceVariables', 'insertOrAssignVariables', 'updateVariablesWith', 'getAllVariables', 'Mvu', 'requestAnimationFrame', 'cancelAnimationFrame'],
    async () => {
      delete globalThis.insertOrAssignVariables;
      delete globalThis.updateVariablesWith;
      const env = setupGlobalEnv();
      const doc = createMiniDocument(env.hostWin);
      env.hostWin.document = doc;
      globalThis.document = doc;
      globalThis.CSS = { escape: (v) => String(v).replace(/["\\]/g, '\\$&') };
      globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
      globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
      env.hostWin.requestAnimationFrame = globalThis.requestAnimationFrame;
      env.hostWin.cancelAnimationFrame = globalThis.cancelAnimationFrame;

      const sbRoot = createDomNode('DIV', { id: 'sb-root', className: 'sb-root', ownerDocument: doc });
      const host = createDomNode('DIV', { id: 'wuwa-live-statusbar', ownerDocument: doc });
      doc.body.appendChild(host);
      const sr = host.attachShadow({ mode: 'open' });
      sr.appendChild(sbRoot);

      let chatVars = { 主角档案: { 模式: '原著漂泊者', 基础信息: { 姓名: '旧名' }, 战斗信息: { 武器类别: '', 常用武器: '' } } };
      let mvuStore = {
        stat_data: { 玩家: { 是否是漂泊者: true, 性别: '男', 常用武器: '迅刀 · 血誓盟约', 共鸣能力: {} }, 角色: {}, 世界: {}, 剧情: {} },
      };
      globalThis.getVariables = async () => JSON.parse(JSON.stringify(chatVars));
      globalThis.replaceVariables = async (next) => { chatVars = JSON.parse(JSON.stringify(next)); };
      globalThis.getAllVariables = () => mvuStore;
      globalThis.Mvu = {
        async getMvuData() { return JSON.parse(JSON.stringify(mvuStore)); },
        async replaceMvuData(next) { mvuStore = JSON.parse(JSON.stringify(next)); },
      };

      const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
      const { state } = await import('../packages/status-bar/core/state-settings.js');
      const { disposeEditModal } = await import('../packages/status-bar/ui/edit-modal.js');
      const { openProfileEdit, getProfileCached } = await import(
        '../packages/status-bar/core/profile-store.js'
      );

      setShadowRoot(sr);
      state.targetMessageId = -1;
      try {
        // 1. 取消自研确认弹窗：不进入编辑且不打开档案弹窗
        const cancelOpen = openProfileEdit();
        const cancelDlg = await waitForEditModal(sbRoot, '切换为自定义漂泊者');
        await tick(10);
        assert.equal(cancelDlg.classList.contains('is-open'), true);
        cancelDlg.querySelector('[data-modal-action="cancel"]').click();
        await cancelOpen;
        assert.equal(cancelDlg.open, false);

        // 2. 确认切换并打开统一表单弹窗：校验拆分字段与取消不污染缓存
        const confirmOpen = openProfileEdit();
        const confirmDlg = await waitForEditModal(sbRoot, '切换为自定义漂泊者');
        confirmDlg.querySelector('[data-modal-action="submit"]').click();
        const formDlg = await waitForEditModal(sbRoot, '编辑个人档案 · 自定义漂泊者');
        await tick(10);
        assert.equal(formDlg.open, true);
        assert.equal(formDlg.classList.contains('is-open'), true);
        assert.equal(formDlg.querySelector('[data-modal-select="武器类别"]').value, '迅刀');
        assert.equal(formDlg.querySelector('[data-modal-input="常用武器"]').value, '血誓盟约');
        assert.equal(formDlg.querySelector('[data-modal-input="姓名"]').value, '旧名');
        formDlg.querySelector('[data-modal-action="cancel"]').click();
        await confirmOpen;
        await tick(180);
        assert.equal(formDlg.open, false);
        assert.equal(formDlg.classList.contains('is-closing'), false);
        assert.equal((await getProfileCached()).模式, '原著漂泊者');

        // 3. 重新确认进入并保存：校验去重武器名与双通道落盘
        const reopen = openProfileEdit();
        (await waitForEditModal(sbRoot, '切换为自定义漂泊者')).querySelector('[data-modal-action="submit"]').click();
        const reopenFormDlg = await waitForEditModal(sbRoot, '编辑个人档案 · 自定义漂泊者');
        reopenFormDlg.querySelector('[data-modal-input="姓名"]').value = '漂子';
        reopenFormDlg.querySelector('[data-modal-select="武器类别"]').value = '迅刀';
        reopenFormDlg.querySelector('[data-modal-input="常用武器"]').value = '迅刀 · 迅刀 · 千古洑流';
        reopenFormDlg.querySelector('[data-modal-action="submit"]').click();
        await reopen;

        assert.equal(mvuStore.stat_data.玩家.常用武器, '迅刀 · 千古洑流');
        assert.equal(chatVars.主角档案.模式, '自定义漂泊者');
        assert.equal(chatVars.主角档案.基础信息.姓名, '漂子');
        assert.equal(chatVars.主角档案.战斗信息.武器类别, '迅刀');
        assert.equal(chatVars.主角档案.战斗信息.常用武器, '千古洑流');

        // 4. 已切换为自定义漂泊者后再次打开无需二次确认，且空姓名不覆盖已有姓名
        const thirdOpen = openProfileEdit();
        const thirdFormDlg = await waitForEditModal(sbRoot, '编辑个人档案 · 自定义漂泊者');
        thirdFormDlg.querySelector('[data-modal-input="姓名"]').value = '   ';
        thirdFormDlg.querySelector('[data-modal-action="submit"]').click();
        await thirdOpen;
        assert.equal(chatVars.主角档案.基础信息.姓名, '漂子');
      } finally {
        disposeEditModal();
        setShadowRoot(null);
      }
    }
  );
});

test('status-bar mvu-editors-char.js 与 mvu-editors.js 补齐 charSubTabUserPicked 与全量 injectChangePrompt', async () => {
  await withRestoredGlobals(
    ['window', 'document', 'localStorage', '$', 'CSS', 'Mvu', 'requestAnimationFrame', 'cancelAnimationFrame'],
    async () => {
      const env = setupGlobalEnv();
      const doc = createMiniDocument(env.hostWin);
      env.hostWin.document = doc;
      globalThis.document = doc;
      globalThis.CSS = { escape: (v) => String(v).replace(/["\\]/g, '\\$&') };
      globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
      globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
      env.hostWin.requestAnimationFrame = globalThis.requestAnimationFrame;
      env.hostWin.cancelAnimationFrame = globalThis.cancelAnimationFrame;

      const sendTextarea = createDomNode('TEXTAREA', { id: 'send_textarea', ownerDocument: doc });
      doc.body.appendChild(sendTextarea);
      const sbRoot = createDomNode('DIV', { id: 'sb-root', className: 'sb-root', ownerDocument: doc });
      const host = createDomNode('DIV', { id: 'wuwa-live-statusbar', ownerDocument: doc });
      doc.body.appendChild(host);
      const sr = host.attachShadow({ mode: 'open' });
      sr.appendChild(sbRoot);

      const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
      const { state } = await import('../packages/status-bar/core/state-settings.js');
      const { disposeEditModal } = await import('../packages/status-bar/ui/edit-modal.js');
      const mvuEditors = await import('../packages/status-bar/core/mvu-editors.js');
      const mvuChar = await import('../packages/status-bar/core/mvu-editors-char.js');

      setShadowRoot(sr);
      state.targetMessageId = -1;
      state.isInjectionEnabled = true;
      state.charSubTabUserPicked = false;
      let mvuStore = {
        stat_data: {
          世界: {},
          玩家: { 共鸣能力: { 衍射: '属性[衍射] | 光 | 聚爆 | 熟练' } },
          角色: {
            守岸人: {
              归属: '牵绊',
              私密资料: { 已经历初夜: false, 性爱经验: '无', 持久痕迹: '无', 性爱日志: [{ 时间: 't1', 内容: 'c1', 结果: 'r1' }] },
              性爱状态: { 是否正在性爱: false },
            },
          },
          剧情: {
            主线进度: {}, 事件: {}, 分歧: {},
            约定: { A1: '约定状态[待履行] | 对象:守岸人', A2: '约定状态[待履行] | 对象:秧秧' },
            剧情触发器: [{ 事件类别: '明线', 事件简述: '测试1', 状态: '待触发', 事件计时: '' }],
            伏笔: [{ 伏笔内容: '旧伏笔', 指向的预期结果: '旧结果' }],
          },
        },
      };
      globalThis.Mvu = {
        async getMvuData() { return JSON.parse(JSON.stringify(mvuStore)); },
        async replaceMvuData(next) { mvuStore = JSON.parse(JSON.stringify(next)); },
      };

      const runWithModal = async (fn, expectedTitle, actor, { expectInject = true } = {}) => {
        sendTextarea.value = '';
        const pending = fn();
        const dlg = await waitForEditModal(sbRoot, expectedTitle);
        await actor(dlg);
        await pending;
        if (expectInject) {
          assert.ok(sendTextarea.value.includes('[系统最高优先级指令（状态变量强制变更）：'), `${expectedTitle} 未触发 injectChangePrompt`);
        }
      };

      try {
        await runWithModal(() => mvuChar.editLog('守岸人', 0), '编辑性爱日志', (dlg) => {
          dlg.querySelector('[data-modal-input="时间"]').value = 't2';
          dlg.querySelector('[data-modal-input="内容"]').value = 'c2';
          dlg.querySelector('[data-modal-input="结果"]').value = 'r2';
          dlg.querySelector('[data-modal-action="submit"]').click();
        });
        assert.deepEqual(mvuStore.stat_data.角色.守岸人.私密资料.性爱日志[0], { 时间: 't2', 内容: 'c2', 结果: 'r2' });

        await runWithModal(() => mvuChar.deleteLog('守岸人', 0), '删除性爱日志', (dlg) => {
          dlg.querySelector('[data-modal-action="submit"]').click();
        });
        assert.equal(mvuStore.stat_data.角色.守岸人.私密资料.性爱日志.length, 0);

        await runWithModal(() => mvuChar.toggleCharPrivateModule('守岸人'), '移回同伴分组', (dlg) => {
          dlg.querySelector('[data-modal-action="submit"]').click();
        });
        assert.equal(state.charSubTabUserPicked, true);
        assert.equal(state.charSubTab, 'companion');

        await runWithModal(() => mvuEditors.manageAbility('衍射'), '编辑共鸣能力', (dlg) => {
          dlg.querySelector('[data-modal-input="desc"]').value = '新能力描述';
          dlg.querySelector('[data-modal-action="submit"]').click();
        });
        assert.equal(mvuStore.stat_data.玩家.共鸣能力.衍射, '属性[衍射] | 光 | 新能力描述 | 熟练');

        await runWithModal(() => mvuEditors.manageAbility('衍射'), '编辑共鸣能力', async (dlg) => {
          dlg.querySelector('[data-modal-action="danger"]').click();
          const confirmDlg = await waitForEditModal(sbRoot, '删除共鸣能力');
          confirmDlg.querySelector('[data-modal-action="submit"]').click();
        });
        assert.equal(mvuStore.stat_data.玩家.共鸣能力.衍射, undefined);

        sendTextarea.value = '';
        await mvuEditors.toggleAppointmentStatus('A1');
        assert.ok(sendTextarea.value.includes('[系统最高优先级指令（状态变量强制变更）：'));

        await runWithModal(() => mvuEditors.deleteAppointment('A1'), '删除约定', (dlg) => {
          dlg.querySelector('[data-modal-action="submit"]').click();
        });
        await runWithModal(() => mvuEditors.deleteAllAppointments(), '清空约定', (dlg) => {
          dlg.querySelector('[data-modal-action="submit"]').click();
        });

        await runWithModal(() => mvuEditors.editTrigger(0), '编辑剧情触发器', (dlg) => {
          dlg.querySelector('[data-modal-input="事件简述"]').value = '新简述';
          dlg.querySelector('[data-modal-action="select-opt"][data-field="状态"][data-value="进行中"]').click();
          dlg.querySelector('[data-modal-input="事件计时"]').value = '1天';
          dlg.querySelector('[data-modal-action="submit"]').click();
        });
        assert.deepEqual(mvuStore.stat_data.剧情.剧情触发器[0], {
          事件类别: '明线', 事件简述: '新简述', 状态: '进行中', 事件计时: '1天',
        });

        await runWithModal(() => mvuEditors.deleteTrigger(0), '删除剧情触发器', (dlg) => {
          dlg.querySelector('[data-modal-action="submit"]').click();
        });
        await runWithModal(() => mvuEditors.deleteAllTriggers(), '清空剧情触发器', (dlg) => {
          dlg.querySelector('[data-modal-action="submit"]').click();
        });

        await runWithModal(() => mvuEditors.addForeshadow(), '新增暗线伏笔', (dlg) => {
          dlg.querySelector('[data-modal-input="伏笔内容"]').value = '新增伏笔内容';
          dlg.querySelector('[data-modal-input="指向的预期结果"]').value = '新增预期';
          dlg.querySelector('[data-modal-action="submit"]').click();
        });
        await runWithModal(() => mvuEditors.editForeshadow(0), '编辑暗线伏笔', (dlg) => {
          dlg.querySelector('[data-modal-input="伏笔内容"]').value = '修改伏笔内容';
          dlg.querySelector('[data-modal-input="指向的预期结果"]').value = '修改预期';
          dlg.querySelector('[data-modal-action="submit"]').click();
        });
        assert.deepEqual(mvuStore.stat_data.剧情.伏笔[0], {
          伏笔内容: '修改伏笔内容', 指向的预期结果: '修改预期',
        });

        await runWithModal(() => mvuEditors.deleteForeshadow(0), '删除暗线伏笔', (dlg) => {
          dlg.querySelector('[data-modal-action="submit"]').click();
        });
        await runWithModal(() => mvuEditors.deleteAllForeshadows(), '清空暗线伏笔', (dlg) => {
          dlg.querySelector('[data-modal-action="submit"]').click();
        });
      } finally {
        disposeEditModal();
        setShadowRoot(null);
      }
    }
  );
});

test('dom-scope.js getUserName() 优先读取 name1、回退 substituteParams 并拦截字面量 {{user}}', async () => {
  await withRestoredGlobals(['window', 'SillyTavern', 'substituteParams'], async () => {
    const env = setupGlobalEnv();
    const { getUserName } = await import('../packages/status-bar/core/dom-scope.js');

    env.hostWin.SillyTavern = { getContext: () => ({ name1: '  阿漂  ' }) };
    env.hostWin.substituteParams = () => '备用名';
    assert.equal(getUserName(), '阿漂');

    env.hostWin.SillyTavern = { getContext: () => ({ name1: '  {{user}}  ' }) };
    env.hostWin.substituteParams = () => '星海行者';
    assert.equal(getUserName(), '星海行者');

    env.hostWin.SillyTavern = { getContext: () => ({ name1: '' }) };
    env.hostWin.substituteParams = () => '{{user}}';
    assert.equal(getUserName(), '漂泊者');

    delete env.hostWin.SillyTavern;
    delete env.hostWin.substituteParams;
    assert.equal(getUserName(), '漂泊者');
  });
});

test('floor-injector.js 定位最新非用户楼层、以 .mes_text 同级 afterend 挂载抗流式冲刷并避让封面开场白', async () => {
  await withRestoredGlobals(['window', 'document', 'getChatMessages', 'getLastMessageId'], async () => {
    const env = setupGlobalEnv();
    const doc = createMiniDocument(env.hostWin);
    env.hostWin.document = doc;
    globalThis.document = doc;

    const chatEl = createDomNode('DIV', { id: 'chat', ownerDocument: doc });
    const makeMes = (mesid, isUser, isSystem, withTextBlock = true) => {
      const attrs = { mesid: String(mesid), is_user: isUser ? 'true' : 'false' };
      if (isSystem) attrs.is_system = 'true';
      const mes = createDomNode('DIV', { className: 'mes', attrs, ownerDocument: doc });
      if (withTextBlock) {
        const block = createDomNode('DIV', { className: 'mes_block', ownerDocument: doc });
        const text = createDomNode('DIV', { className: 'mes_text', ownerDocument: doc });
        const extra = createDomNode('DIV', { className: 'mes_buttons', ownerDocument: doc });
        block.append(text, extra);
        mes.appendChild(block);
      }
      return mes;
    };

    const mes0 = makeMes(0, false, false);
    const mes1 = makeMes(1, true, false);
    const mes2 = makeMes(2, false, false);
    const mes3Sys = makeMes(3, false, true);
    const mes4User = makeMes(4, true, false);
    chatEl.append(mes0, mes1, mes2, mes3Sys, mes4User);
    doc.body.appendChild(chatEl);

    const { DisposableStore } = await import('../shared/utils/dom.js');
    const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
    const {
      createFloorInjector,
      findLatestNonUserFloor,
      isOpeningOrCoverFloor,
    } = await import('../packages/status-bar/core/floor-injector.js');

    const located = findLatestNonUserFloor(env.hostWin, doc);
    assert.equal(located.mode, 'chat');
    assert.equal(located.floorId, 2);
    assert.equal(located.mesEl, mes2);

    const disposables = new DisposableStore();
    try {
      const injector = createFloorInjector({
        cssText: '',
        templateHtml: '',
        disposables,
        onSync: () => {},
      });
      injector.syncNow(null, true);

      const mes2Block = mes2.querySelector('.mes_block');
      const mes2Text = mes2.querySelector('.mes_text');
      const hostEl = injector.getMountHost();
      assert.ok(hostEl);
      assert.equal(hostEl.parentNode, mes2Block);
      assert.notEqual(hostEl.parentNode, mes2Text);
      assert.equal(mes2Text.nextElementSibling, hostEl);
      assert.equal(hostEl.style.display, 'block');

      // 模拟酒馆流式重绘覆写 .mes_text.innerHTML，状态栏宿主不被清除且仍位于 .mes_text 之后
      mes2Text.innerHTML = '<p>流式输出内容刷新</p>';
      injector.syncNow(null, false);
      assert.equal(hostEl.parentNode, mes2Block);
      assert.equal(mes2Text.nextElementSibling, hostEl);
      assert.equal(hostEl.isConnected, true);

      // 模拟回到第 0 楼封面/开场白占位时自动隐藏并通知 onFloorChange(visible: false)
      const floorSignals = [];
      const injector2 = createFloorInjector({
        cssText: '',
        templateHtml: '',
        disposables,
        onSync: () => {},
        onFloorChange: (sig) => floorSignals.push(sig),
      });
      injector2.syncNow(null, true);
      mes1.remove();
      mes2.remove();
      mes3Sys.remove();
      mes4User.remove();
      globalThis.getChatMessages = () => [{ message_id: 0, message: '【鸣潮封面】' }];
      assert.equal(isOpeningOrCoverFloor(env.hostWin, { mode: 'chat', floorId: 0, mesEl: mes0 }), true);
      injector2.syncNow(null, true);
      const hiddenHost = injector2.getMountHost();
      assert.equal(hiddenHost.style.display, 'none');
      assert.equal(floorSignals[floorSignals.length - 1]?.visible, false);

      // 第 0 楼若改为正式开场正文（非占位符），恢复显示
      globalThis.getChatMessages = () => [{ message_id: 0, message: '今州城门外晨风微凉。' }];
      assert.equal(isOpeningOrCoverFloor(env.hostWin, { mode: 'chat', floorId: 0, mesEl: mes0 }), false);
      injector2.syncNow(null, true);
      assert.equal(hiddenHost.style.display, 'block');
      assert.equal(floorSignals[floorSignals.length - 1]?.visible, true);

      // 无 .mes_text 时回退到 mesEl.appendChild
      const mesNoText = makeMes(5, false, false, false);
      chatEl.appendChild(mesNoText);
      injector2.syncNow(null, false);
      assert.equal(hiddenHost.parentNode, mesNoText);
    } finally {
      disposables.dispose();
      setShadowRoot(null);
    }
  });
});

test('header-dock.js 地域风物识别与去红大头针检查', async () => {
  await withRestoredGlobals(['window', 'document', 'requestAnimationFrame'], async () => {
    const env = setupGlobalEnv();
    const doc = createMiniDocument(env.hostWin);
    env.hostWin.getComputedStyle = () => ({ paddingLeft: '10', paddingRight: '10' });
    globalThis.requestAnimationFrame = () => 0;
    env.hostWin.requestAnimationFrame = () => 0;

    const sbRoot = createDomNode('DIV', { id: 'sb-root', className: 'sb-root', ownerDocument: doc });
    const header = createDomNode('DIV', { className: 'tide-header', ownerDocument: doc, clientWidth: 1000, scrollWidth: 1000 });
    header.appendChild(createDomNode('DIV', { className: 'ww-compass', ownerDocument: doc, offsetWidth: 28 }));
    const row1 = createDomNode('DIV', { id: 'head-row1', ownerDocument: doc });
    const headLoc = createDomNode('DIV', { id: 'head-loc', ownerDocument: doc, clientWidth: 300, scrollWidth: 200 });
    row1.appendChild(headLoc);
    const metaRow = createDomNode('DIV', { className: 'ww-meta-row', ownerDocument: doc });
    const headTime = createDomNode('DIV', { id: 'head-time', ownerDocument: doc });
    const headEnvChips = createDomNode('DIV', { id: 'head-env-chips', ownerDocument: doc });
    const headEnvToggle = createDomNode('BUTTON', { id: 'head-env-toggle', ownerDocument: doc });
    metaRow.append(headTime, headEnvChips, headEnvToggle);
    const rightEl = createDomNode('DIV', { className: 'header-right', ownerDocument: doc, offsetWidth: 240 });
    rightEl.appendChild(createDomNode('DIV', { id: 'head-credits', ownerDocument: doc }));
    header.append(row1, metaRow, rightEl);
    sbRoot.appendChild(header);

    const host = createDomNode('DIV', { id: 'wuwa-live-statusbar', ownerDocument: doc });
    doc.body.appendChild(host);
    const sr = host.attachShadow({ mode: 'open' });
    sr.appendChild(sbRoot);

    const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
    const { detectRegion, renderHeader } = await import('../packages/status-bar/ui/header-dock.js');

    assert.equal(typeof detectRegion, 'function');
    assert.equal(detectRegion({ 世界: { 所在地点: '瑝珑 · 今州城' } }), 'jin');
    assert.equal(detectRegion({ 世界: { 所在地点: '黑海岸地表' } }), 'jin');
    assert.equal(detectRegion({ 世界: { 所在地点: '黎那汐塔 · 拉古那城' } }), 'rina');
    assert.equal(detectRegion({ 世界: { 所在地点: '拉海洛 · 星炬学院' } }), 'lahai');
    assert.equal(detectRegion({ 世界: { 所在地点: '瑝珑 · 玄方地界' } }), 'meng');
    assert.equal(detectRegion({ 世界: { 所在地点: '未知海域' }, 剧情: { 剧情显示: 'v2.4 七丘篇' } }), 'rina');
    assert.equal(detectRegion({ 世界: { 所在地点: '未知海域' }, 剧情: { 剧情显示: 'v3.8 予以明日的花束' } }), 'meng');

    const headerSrc = readV2('packages/status-bar/ui/header-dock.js');
    assert.equal(headerSrc.includes('📍'), false, 'header-dock.js 不应保留红大头针 📍');

    setShadowRoot(sr);
    try {
      renderHeader({
        世界: { 所在地点: '拉古那城·埃弗拉德金库', 天气: '微雨', 环境状态: '平静', 当前时间: '新历624年 5月1日 18:00' },
        玩家: { 贝币: 128500 },
        剧情: { 战斗状态: '非战斗', 剧情显示: 'v2.0 Part 1: 黎那汐塔' },
        角色: { 椿: { 是否在场: true } },
      });
      assert.equal(headLoc.textContent.includes('📍'), false);
      assert.ok(headLoc.textContent.includes('拉古那城·埃弗拉德金库'));
      assert.equal(headLoc.querySelector('.loc-place-item')?.querySelector('.txt-gradient')?.textContent, '拉古那城·埃弗拉德金库');
      assert.equal(sbRoot.getAttribute('data-region') || sbRoot.dataset.region, 'rina');
    } finally {
      setShadowRoot(null);
    }
  });
});

test('sync-hub / export-tavern / registry.js 已登记 status_bar 且 regex-opening 环境自检接入状态栏探测', async () => {
  const { ALLOWED_GLOBAL_KEYS, ALLOWED_GLOBAL_KEY_SET } = await import('../shared/contracts/registry.js');
  assert.equal(ALLOWED_GLOBAL_KEYS.WUWA_STATUS_BAR_READY, '__WUWA_STATUS_BAR_READY__');
  assert.equal(ALLOWED_GLOBAL_KEY_SET.has('__WUWA_STATUS_BAR_READY__'), true);

  const statusMeta = JSON.parse(readV2('packages/status-bar/package.meta.json'));
  assert.equal(statusMeta.name, 'status_bar');
  assert.equal(statusMeta.displayName, '浪潮状态栏');
  assert.equal(statusMeta.verifyToken, '__WUWA_STATUS_BAR_READY__');

  const syncHubPrefsSrc = readV2('packages/sync-hub/core/prefs-handoff.js');
  assert.match(syncHubPrefsSrc, /SCRIPT_DISPLAY_FALLBACK\s*=\s*\{[\s\S]*?status_bar:\s*['"]浪潮状态栏['"]/);
  const syncHubSrc = readV2('packages/sync-hub/index.js');
  const treeCallIdx = syncHubSrc.indexOf('syncManagedScriptTrees(');
  const regexCallIdx = syncHubSrc.indexOf('syncManagedRegexes(');
  assert.ok(treeCallIdx > 0 && regexCallIdx > 0 && treeCallIdx < regexCallIdx, 'syncManagedScriptTrees 必须在 syncManagedRegexes 之前调用');
  assert.match(syncHubSrc, /['"]api-unavailable['"]/);
  assert.match(syncHubSrc, /['"]char-changed['"]/);

  const exportTavernSrc = readV2('tools/export-tavern.mjs');
  const orderMatch = exportTavernSrc.match(/SCRIPT_ORDER\s*=\s*\[([^\]]+)\]/);
  assert.ok(orderMatch, 'export-tavern.mjs 缺少 SCRIPT_ORDER');
  assert.match(orderMatch[1], /'feixun'\s*,\s*'status_bar'\s*,\s*'sync_hub'/);

  await withRestoredGlobals(
    ['window', 'document', 'localStorage', '$', 'jQuery', 'setTimeout'],
    async () => {
      const env = setupGlobalEnv();
      const doc = createMiniDocument(env.hostWin);
      const panel = createDomNode('DIV', { className: 'dep-panel collapsed', ownerDocument: doc });
      panel.appendChild(createDomNode('SPAN', { id: 'dep-master', ownerDocument: doc }));
      panel.appendChild(createDomNode('SPAN', { id: 'dep-summary-text', ownerDocument: doc }));
      const list = createDomNode('DIV', { className: 'dep-list', ownerDocument: doc });
      for (const id of ['mvu', 'varstruct', 'storylogic', 'worldctrl', 'feixun', 'storydb', 'ejs', 'worldbook', 'cggallery']) {
        const item = createDomNode('DIV', { className: 'dep-item', ownerDocument: doc });
        item.appendChild(createDomNode('SPAN', { id: `dep-${id}`, className: 'dep-dot', ownerDocument: doc }));
        item.appendChild(createDomNode('SPAN', { id: `dep-${id}-tag`, className: 'dep-tag', textContent: '检测中', ownerDocument: doc }));
        list.appendChild(item);
      }
      panel.appendChild(list);
      panel.appendChild(createDomNode('DIV', { id: 'dep-fix-hint', ownerDocument: doc }));
      doc.body.appendChild(panel);

      const domJq = createDomJq(doc);
      globalThis.document = doc;
      globalThis.window.document = doc;
      globalThis.window.jQuery = domJq;
      globalThis.jQuery = domJq;
      globalThis.$ = domJq;

      const { ST_WIN } = await import('../packages/regex-opening/core/host-api.js');
      const { detectEnvironment } = await import('../packages/regex-opening/core/env-restore.js');
      const stKeys = [
        'document', 'Mvu', '__wuwa_varstruct_loaded__', 'calculateStoryLogic',
        'SWITCHER_CONFIG', 'WuWaShared', 'openCGGallery', 'SillyTavern',
        'getCharWorldbookNames', 'getWorldbook', 'updateWorldbookWith', '__WUWA_STATUS_BAR_READY__',
      ];
      const stBackup = new Map(stKeys.map((k) => [k, Object.prototype.hasOwnProperty.call(ST_WIN, k) ? ST_WIN[k] : undefined]));
      const origDateNow = Date.now;
      const origSetTimeout = globalThis.setTimeout;
      try {
        let fakeNow = origDateNow();
        Date.now = () => fakeNow;
        globalThis.setTimeout = (fn, ms = 0) => {
          if (ms === 400) {
            fakeNow += 400;
            queueMicrotask(fn);
            return 0;
          }
          return origSetTimeout(fn, ms);
        };

        const fxStatus = createDomNode('DIV', { id: 'fx-global-status', ownerDocument: doc });
        doc.body.appendChild(fxStatus);
        Object.assign(ST_WIN, {
          document: doc,
          Mvu: { getMvuData: async () => ({}) },
          __wuwa_varstruct_loaded__: true,
          calculateStoryLogic: (x) => x,
          SWITCHER_CONFIG: {},
          WuWaShared: { STORY_MAP: [{ version: '1.0', parts: ['P1'] }] },
          openCGGallery: () => {},
          SillyTavern: { getContext: () => ({ extensionSettings: { EjsTemplate: { enabled: true } } }) },
          getCharWorldbookNames: () => ({ primary: 'WuWa' }),
          getWorldbook: async () => [
            { uid: 1, name: '[initvar]' },
            { uid: 2, name: '[opening]', content: '' },
          ],
          updateWorldbookWith: async () => {},
        });
        delete ST_WIN.__WUWA_STATUS_BAR_READY__;

        await detectEnvironment();
        assert.ok(doc.getElementById('dep-statusbar'));
        assert.equal(doc.getElementById('dep-statusbar').classList.contains('fail'), true);
        assert.equal(doc.getElementById('dep-statusbar-tag').textContent, '未检测到');
        assert.equal(doc.getElementById('dep-summary-text').innerHTML, '✗ 1 项异常');
        assert.match(doc.getElementById('dep-statusbar-hint').textContent, /浪潮状态栏/);

        ST_WIN.__WUWA_STATUS_BAR_READY__ = { version: '2.1.0' };
        await detectEnvironment();
        assert.equal(doc.getElementById('dep-statusbar').classList.contains('ok'), true);
        assert.equal(doc.getElementById('dep-summary-text').innerHTML, '✓ 全部就绪');
        assert.equal(doc.getElementById('dep-statusbar-hint').style.display, 'none');
      } finally {
        Date.now = origDateNow;
        globalThis.setTimeout = origSetTimeout;
        for (const [k, v] of stBackup.entries()) {
          if (v === undefined) delete ST_WIN[k];
          else ST_WIN[k] = v;
        }
      }
    }
  );
});

test('sync-hub P1-1 先同步脚本树再同步正则，并在 api-unavailable / char-changed / 失败时跳过正则置空以保留旧状态栏', async () => {
  const { ALLOWED_GLOBAL_KEYS } = await import('../shared/contracts/registry.js');
  const { bootSyncHub } = await import('../packages/sync-hub/index.js');
  const keys = [
    'window', 'document', 'localStorage', '$', 'fetch', 'toastr', 'callGenericPopup',
    'isCharacterTavernRegexesEnabled', 'getTavernRegexes', 'updateTavernRegexesWith',
    'getScriptTrees', 'updateScriptTreesWith', 'getCurrentCharacterId', 'getCurrentCharacterName',
    'getCharWorldbookNames', 'getWorldbookNames', 'getWorldbook',
    ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME,
    ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB,
    ALLOWED_GLOBAL_KEYS.WUWA_HOT_UPDATE_CHECKERS,
  ];

  await withRestoredGlobals(keys, async () => {
    delete globalThis.window;
    delete globalThis.document;
    delete globalThis.$;

    const runScenario = async ({ hasScriptApi, switchCharOnFetch, failScriptFetch }) => {
      const env = setupGlobalEnv();
      delete globalThis.window;
      delete globalThis.document;
      delete globalThis.$;

      env.storage.setItem('wuwa_v2_auto_update_disabled', '1');
      globalThis.localStorage = env.storage;

      const toasts = { info: [], success: [], warning: [], error: [] };
      globalThis.toastr = {
        info: (m) => toasts.info.push(String(m)),
        success: (m) => toasts.success.push(String(m)),
        warning: (m) => toasts.warning.push(String(m)),
        error: (m) => toasts.error.push(String(m)),
      };
      globalThis.callGenericPopup = async () => true;
      globalThis.isCharacterTavernRegexesEnabled = () => true;

      let charId = 'char-1';
      let charName = '今汐';
      globalThis.getCurrentCharacterId = () => charId;
      globalThis.getCurrentCharacterName = () => charName;
      globalThis.getCharWorldbookNames = () => ({ primary: 'WuWa World Info MVU', additional: [] });
      globalThis.getWorldbookNames = () => ['WuWa World Info MVU'];
      globalThis.getWorldbook = async () =>
        Array.from({ length: 100 }, (_, idx) =>
          idx === 0
            ? { name: '🔧[系统]世界书版本印章', extra: { wuwa_wb_meta: { build: 2026120701, versionLabel: 'v2' } } }
            : { name: `e${idx}` }
        );

      const legacyStatusRegex = {
        id: 'legacy-status-bar-id',
        script_name: '[状态栏]MVU浪潮状态栏',
        enabled: true,
        find_regex: '<StatusPlaceHolderImpl/>',
        replace_string: '<div>legacy status bar</div>',
        source: { user_input: false, ai_output: true, slash_command: false, world_info: false },
        destination: { display: true, prompt: false },
        run_on_edit: true,
      };
      let regexList = [legacyStatusRegex];
      let scriptTrees = [];
      const order = [];
      let regexUpdateCalls = 0;

      globalThis.getTavernRegexes = () => regexList;
      globalThis.updateTavernRegexesWith = async (updater) => {
        regexUpdateCalls++;
        order.push('updateRegex');
        regexList = await updater(regexList);
        return regexList;
      };

      if (hasScriptApi) {
        globalThis.getScriptTrees = () => scriptTrees;
        globalThis.updateScriptTreesWith = async (updater) => {
          order.push('updateScriptTrees');
          scriptTrees = await updater(scriptTrees);
          return scriptTrees;
        };
      } else {
        delete globalThis.getScriptTrees;
        delete globalThis.updateScriptTreesWith;
      }

      globalThis.fetch = async (url) => {
        const u = String(url);
        if (u.includes('release-manifest.json')) {
          return {
            ok: true,
            text: async () =>
              JSON.stringify({
                schema: 'wuwa-release-sync/v2',
                scriptTrees: { hash: 'st-h1', url: 'https://x.test/script-trees.json', count: 1 },
                regex: { hash: 'rx-h1', url: 'https://x.test/regex.json', count: 1 },
                worldbook: {
                  bookName: 'WuWa World Info MVU',
                  build: 2026120701,
                  versionLabel: 'v2',
                  url: 'https://x.test/wb.json',
                },
              }),
          };
        }
        if (u.includes('script-trees.json')) {
          order.push('fetchScriptTrees');
          if (failScriptFetch) return { ok: false, status: 500, text: async () => 'server error' };
          if (switchCharOnFetch) {
            charId = 'char-2';
            charName = '椿';
          }
          return {
            ok: true,
            text: async () =>
              JSON.stringify({
                schema: 'wuwa-script-trees-sync/v2',
                items: [{ id: 'sb-1', name: '浪潮状态栏', content: 'console.log("sb")' }],
              }),
          };
        }
        if (u.includes('regex.json')) {
          order.push('fetchRegex');
          return {
            ok: true,
            text: async () =>
              JSON.stringify({
                schema: 'wuwa-regex-sync/v2',
                items: [{ ...legacyStatusRegex, find_regex: '', replace_string: '' }],
              }),
          };
        }
        return { ok: true, text: async () => '{}' };
      };

      delete globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME];
      delete globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB];
      delete globalThis[ALLOWED_GLOBAL_KEYS.WUWA_HOT_UPDATE_CHECKERS];

      await bootSyncHub();
      try {
        const hub = globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB];
        const res = await hub.runSyncCheck({ manual: true });
        return { res, order, regexList, regexUpdateCalls, scriptTrees, toasts };
      } finally {
        await globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME]?.['sync-hub']?.teardown?.();
      }
    };

    // 1. 正常场景：脚本树先于正则执行，完成后再更新正则
    const okRun = await runScenario({ hasScriptApi: true, switchCharOnFetch: false, failScriptFetch: false });
    assert.deepEqual(okRun.order, ['fetchScriptTrees', 'updateScriptTrees', 'fetchRegex', 'updateRegex']);
    assert.equal(okRun.scriptTrees.length, 1);
    assert.equal(okRun.regexList[0].replace_string, '');

    // 2. 旧版酒馆助手缺少脚本 API (api-unavailable)：跳过正则置空，保留旧状态栏正则
    const apiMissingRun = await runScenario({ hasScriptApi: false, switchCharOnFetch: false, failScriptFetch: false });
    assert.equal(apiMissingRun.regexUpdateCalls, 0);
    assert.equal(apiMissingRun.order.includes('fetchRegex'), false);
    assert.equal(apiMissingRun.res.regexRes.skippedReason, 'script-tree-api-unavailable');
    assert.equal(apiMissingRun.regexList[0].replace_string, '<div>legacy status bar</div>');
    assert.equal(apiMissingRun.toasts.success.includes('当前已是最新版本'), false);
    assert.ok(apiMissingRun.toasts.warning.length >= 1);

    // 3. 脚本树同步中途切卡 (char-changed)：跳过正则置空，保留旧状态栏正则
    const charChangedRun = await runScenario({ hasScriptApi: true, switchCharOnFetch: true, failScriptFetch: false });
    assert.equal(charChangedRun.regexUpdateCalls, 0);
    assert.equal(charChangedRun.order.includes('fetchRegex'), false);
    assert.equal(charChangedRun.res.regexRes.skippedReason, 'script-tree-char-changed');
    assert.equal(charChangedRun.regexList[0].replace_string, '<div>legacy status bar</div>');

    // 4. 脚本树拉取失败：跳过正则置空，保留旧状态栏正则且不误报已是最新
    const failedRun = await runScenario({ hasScriptApi: true, switchCharOnFetch: false, failScriptFetch: true });
    assert.equal(failedRun.regexUpdateCalls, 0);
    assert.equal(failedRun.order.includes('fetchRegex'), false);
    assert.equal(failedRun.res.regexRes.skippedReason, 'script-tree-failed');
    assert.equal(failedRun.regexList[0].replace_string, '<div>legacy status bar</div>');
    assert.equal(failedRun.toasts.success.includes('当前已是最新版本'), false);
    assert.ok(failedRun.toasts.warning.length >= 1);
  });
});

test('所有已修改文件满足 <=500 行、零内联事件与正则包字符安全规范', () => {
  const ownedFiles = [
    'packages/terminal/ui/styles/chat-appearance.css',
    'packages/terminal/ui/chat-appearance.js',
    'packages/terminal/ui/settings-modals-ui.js',
    'packages/regex-feixun-phone/ui/styles/03-chat-appearance.css',
    'packages/status-bar/ui/tab-opt-settings.js',
    'packages/status-bar/core/profile-store.js',
    'packages/status-bar/core/mvu-editors-char.js',
    'packages/status-bar/core/mvu-editors.js',
    'packages/status-bar/core/dom-scope.js',
    'packages/status-bar/core/floor-injector.js',
    'packages/status-bar/ui/header-dock.js',
    'packages/regex-opening/core/env-restore.js',
    'packages/sync-hub/index.js',
  ];
  for (const rel of ownedFiles) {
    const text = readV2(rel);
    assert.ok(text.split(/\r?\n/).length <= 500, `${rel} 超出 500 行限制`);
    assert.doesNotMatch(text, /\bon(?:click|dblclick|change|input|submit|focus|blur|load|error)\s*=/i, `${rel} 含内联事件`);
    if (rel.startsWith('packages/regex-')) {
      assert.doesNotMatch(text, /&(?:#\d+|#x[0-9a-fA-F]+|[a-zA-Z][a-zA-Z0-9]+);/, `${rel} 含字面量 HTML 实体`);
      assert.doesNotMatch(text, /\$[&`'$]/, `${rel} 含 String.replace 特殊替换符`);
    }
  }
});

test('静态扫描 status-bar 全部 .js 文件零调用原生 prompt/confirm/alert 与 hostPrompt/hostConfirm/hostAlert', async () => {
  const { stripComments } = await import('../tools/verify.mjs');
  const statusBarDir = path.join(V2_ROOT, 'packages', 'status-bar');
  const jsFiles = [];
  const walk = (dir) => {
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.name.endsWith('.js')) jsFiles.push(full);
    }
  };
  walk(statusBarDir);
  assert.ok(jsFiles.length >= 15, `扫描到的 status-bar JS 文件数量异常: ${jsFiles.length}`);

  for (const file of jsFiles) {
    const rel = path.relative(V2_ROOT, file).replace(/\\/g, '/');
    const raw = fs.readFileSync(file, 'utf8');
    const cleaned = stripComments(raw, false);
    assert.doesNotMatch(cleaned, /\b(?:hostPrompt|hostConfirm|hostAlert)\b/, `${rel} 残留原生弹窗桥接调用`);
    assert.doesNotMatch(
      cleaned,
      /\b(?:window|globalThis|self|top|parent|hostWin|hw)\s*\.\s*(?:prompt|confirm|alert)\b/,
      `${rel} 出现宿主原生弹窗属性访问`
    );
    assert.doesNotMatch(
      cleaned,
      /(?:^|[^\w$.])(?:prompt|confirm|alert)\s*\(/m,
      `${rel} 出现原生 prompt/confirm/alert 调用`
    );
  }

  const domScope = await import('../packages/status-bar/core/dom-scope.js');
  assert.equal('hostPrompt' in domScope, false);
  assert.equal('hostConfirm' in domScope, false);
  assert.equal('hostAlert' in domScope, false);
});

test('飞讯↔状态栏实时同步：targetMessageId=5 时仍优先读写 -1 楼层 6 贝币、派发并响应 wuwa:mvu-updated 与顶栏脉冲', async () => {
  await withRestoredGlobals(
    ['window', 'document', 'localStorage', '$', 'Mvu', 'getVariables', 'getAllVariables', 'MutationObserver', 'requestAnimationFrame'],
    async () => {
      const env = setupGlobalEnv();
      const doc = createMiniDocument(env.hostWin);
      env.hostWin.document = doc;
      globalThis.document = doc;
      env.hostWin.getComputedStyle = () => ({ paddingLeft: '0', paddingRight: '0' });
      globalThis.requestAnimationFrame = () => 0;
      env.hostWin.requestAnimationFrame = () => 0;

      let moCallback = null;
      class MockMutationObserver {
        constructor(cb) { moCallback = cb; }
        observe() {}
        disconnect() {}
      }
      globalThis.MutationObserver = MockMutationObserver;
      env.hostWin.MutationObserver = MockMutationObserver;

      const chatEl = createDomNode('DIV', { id: 'chat', ownerDocument: doc });
      const makeMes = (mesid, isUser) => {
        const mes = createDomNode('DIV', { className: 'mes', attrs: { mesid: String(mesid), is_user: String(isUser) }, ownerDocument: doc });
        const block = createDomNode('DIV', { className: 'mes_block', ownerDocument: doc });
        block.append(
          createDomNode('DIV', { className: 'mes_text', ownerDocument: doc }),
          createDomNode('DIV', { className: 'mes_buttons', ownerDocument: doc })
        );
        mes.appendChild(block);
        return mes;
      };
      // 楼层 5 为非用户楼层，楼层 6 为飞讯产生的 role:'user' 最新楼层
      chatEl.append(makeMes(5, false), makeMes(6, true));
      doc.body.appendChild(chatEl);

      const floor5Store = { stat_data: { 世界: {}, 玩家: { 贝币: 12000 }, 角色: {}, 剧情: {} } };
      let floor6Store = { stat_data: { 世界: {}, 玩家: { 贝币: 88000 }, 角色: {}, 剧情: {} } };
      const replaceCalls = [];
      let asyncMode = false;

      globalThis.Mvu = {
        getMvuData({ message_id }) {
          const data = message_id === 5 ? floor5Store : floor6Store;
          const snap = JSON.parse(JSON.stringify(data));
          return asyncMode ? Promise.resolve(snap) : snap;
        },
        async replaceMvuData(next, opts) {
          replaceCalls.push(opts);
          if (opts?.message_id === -1) floor6Store = JSON.parse(JSON.stringify(next));
        },
      };
      globalThis.getVariables = ({ message_id }) => JSON.parse(JSON.stringify(message_id === 5 ? floor5Store : floor6Store));
      globalThis.getAllVariables = () => JSON.parse(JSON.stringify(floor5Store));

      const { DisposableStore } = await import('../shared/utils/dom.js');
      const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
      const { state } = await import('../packages/status-bar/core/state-settings.js');
      const { getData, saveMvuAndRender } = await import('../packages/status-bar/core/mvu-editors.js');
      const { createFloorInjector } = await import('../packages/status-bar/core/floor-injector.js');
      const { renderHeader, resetHeaderDockState } = await import('../packages/status-bar/ui/header-dock.js');

      const disposables = new DisposableStore();
      const syncEvents = [];
      try {
        state.targetMessageId = 5;
        // 1. 同步 Mvu.getMvuData 读取：忽略陈旧 targetMessageId=5 (12000)，读到 -1 楼层 6 的 88000
        assert.equal(getData().玩家.贝币, 88000);
        // 2. 若 Mvu.getMvuData 返回 Promise，同步回退 getVariables({ message_id: -1 }) 仍读到 88000
        asyncMode = true;
        assert.equal(getData().玩家.贝币, 88000);

        // 3. saveMvuAndRender 优先读写 -1 并派发 wuwa:mvu-updated
        env.dispatchedEvents.length = 0;
        const mvuEvents = [];
        env.hostWin.addEventListener('wuwa:mvu-updated', (ev) => mvuEvents.push(ev.detail));
        await saveMvuAndRender((md) => { md.stat_data.玩家.贝币 = 99500; });
        assert.deepEqual(replaceCalls[0], { type: 'message', message_id: -1 });
        assert.equal(floor6Store.stat_data.玩家.贝币, 99500);
        assert.equal(floor5Store.stat_data.玩家.贝币, 12000);
        assert.ok(env.dispatchedEvents.includes('wuwa:mvu-updated'));
        assert.equal(mvuEvents[0]?.source, 'status-bar');
        assert.equal(mvuEvents[0]?.stat_data?.玩家?.贝币, 99500);

        // 4. floor-injector 挂载在 5 楼（非用户楼层），但响应 wuwa:mvu-updated 与 #chat 新增 user 楼层触发重绘
        const injector = createFloorInjector({
          cssText: '',
          templateHtml: '<div id="sb-root" class="sb-root"><div class="tide-header"><div id="head-loc"></div><div id="head-credits"></div></div></div>',
          disposables,
          onSync: (forcedData, meta) => {
            syncEvents.push({ forcedData, meta });
            renderHeader(forcedData || getData());
          },
        });
        injector.syncNow(null, true);
        injector.bindWatchers();
        assert.equal(state.targetMessageId, 5);
        syncEvents.length = 0;

        env.hostWin.dispatchEvent(new MockCustomEvent('wuwa:mvu-updated', {
          detail: { stat_data: { 世界: {}, 玩家: { 贝币: 77777 }, 角色: {}, 剧情: {} }, source: 'terminal' },
        }));
        await tick(60);
        assert.equal(syncEvents.length, 1);
        assert.equal(syncEvents[0].forcedData?.玩家?.贝币, 77777);
        const creditsEl = injector.shadowRoot.getElementById('head-credits');
        assert.equal(creditsEl.classList.contains('is-sync-pulse'), true);
        await tick(420);
        assert.equal(creditsEl.classList.contains('is-sync-pulse'), false);

        // 5. #chat 新增飞讯 role:'user' 楼层时 MutationObserver 强制重绘
        syncEvents.length = 0;
        chatEl.appendChild(makeMes(7, true));
        moCallback?.([]);
        await tick(130);
        assert.equal(syncEvents.length, 1);
      } finally {
        resetHeaderDockState();
        disposables.dispose();
        setShadowRoot(null);
      }
    }
  );
});

test('零延迟立绘舞台：tab-chars.js 无 420ms 延迟、同步挂载 .portrait-stage-on 与双层交叉淡化及卸载清理', async () => {
  await withRestoredGlobals(
    ['window', 'document', 'localStorage', '$', 'fetch', 'requestAnimationFrame', 'cancelAnimationFrame'],
    async () => {
      const tabCharsSrc = readV2('packages/status-bar/ui/tab-chars.js');
      assert.doesNotMatch(tabCharsSrc, /\b420\b/, 'tab-chars.js 不应保留 420ms 延迟弹出');
      assert.equal(tabCharsSrc.includes('读取档案中'), false, 'tab-chars.js 不应保留 20ms 读取档案闪屏');
      assert.ok(tabCharsSrc.includes('portrait-stage-on'), 'tab-chars.js 缺少 .portrait-stage-on 类名切换');
      assert.ok(tabCharsSrc.includes('char-portrait-layer-prev'), 'tab-chars.js 缺少双层交叉淡化背层');

      const env = setupGlobalEnv();
      const doc = createMiniDocument(env.hostWin);
      env.hostWin.document = doc;
      globalThis.document = doc;
      globalThis.fetch = async () => ({ ok: true, blob: async () => new Blob(['x'.repeat(220)], { type: 'image/webp' }) });
      globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
      globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
      env.hostWin.requestAnimationFrame = globalThis.requestAnimationFrame;
      env.hostWin.cancelAnimationFrame = globalThis.cancelAnimationFrame;

      const sbRoot = createDomNode('DIV', { id: 'sb-root', className: 'sb-root', ownerDocument: doc });
      const card = createDomNode('DIV', { className: 'tide-card expanded', ownerDocument: doc });
      const bodyWrap = createDomNode('DIV', { className: 'tide-body-wrap', ownerDocument: doc });
      const prevLayer = createDomNode('DIV', { className: 'char-portrait-layer-prev', ownerDocument: doc });
      const layer = createDomNode('DIV', { className: 'char-portrait-layer', ownerDocument: doc });
      const pageChars = createDomNode('DIV', { id: 'page-chars', className: 'tab-page active', ownerDocument: doc });
      const eyeBtn = createDomNode('DIV', { id: 'portrait-eye-btn', ownerDocument: doc });
      const switchBtn = createDomNode('DIV', { id: 'portrait-switch-btn', ownerDocument: doc });
      const detailEl = createDomNode('DIV', { id: 'char-detail', ownerDocument: doc });
      pageChars.append(eyeBtn, switchBtn, detailEl);
      bodyWrap.append(prevLayer, layer, pageChars);
      card.appendChild(bodyWrap);
      sbRoot.appendChild(card);

      const host = createDomNode('DIV', { id: 'wuwa-live-statusbar', ownerDocument: doc });
      doc.body.appendChild(host);
      const sr = host.attachShadow({ mode: 'open' });
      sr.appendChild(sbRoot);

      const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
      const { state } = await import('../packages/status-bar/core/state-settings.js');
      const { renderCharDetail, disposeCharsTab } = await import('../packages/status-bar/ui/tab-chars.js');

      setShadowRoot(sr);
      state.showCharPortrait = true;
      const roleA = { 性别: '女', 身份: '黑海岸守岸人', 是否在场: true, 对主角关系: { 好感度: 80, 信任度: 80, 亲密度: 60 } };
      const roleB = { 性别: '女', 身份: '今州令尹', 是否在场: true, 对主角关系: { 好感度: 75, 信任度: 70, 亲密度: 50 } };
      const roleNone = { 性别: '未知', 身份: '路人', 是否在场: false, 对主角关系: { 好感度: 10, 信任度: 10, 亲密度: 0 } };

      try {
        // 1. 首次渲染即 0ms 同步挂 .portrait-stage-on 与 .char-has-portrait 及 spacer，无 420ms 等待
        state.currentActiveChar = '守岸人';
        const firstRender = renderCharDetail('守岸人', roleA);
        assert.equal(card.classList.contains('portrait-stage-on'), true);
        assert.equal(card.classList.contains('char-has-portrait'), true);
        assert.equal(card.classList.contains('portrait-active'), true);
        assert.ok(detailEl.querySelector('.char-portrait-spacer'));
        await firstRender;
        await tick(15);
        assert.ok(layer.style.backgroundImage.includes('blob:'));
        const firstPortraitBackground = layer.style.backgroundImage;
        assert.equal(layer.classList.contains('is-visible'), true);
        assert.equal(prevLayer.classList.contains('is-visible'), false);

        // 2. 切角至今汐：背层瞬时接管旧图进行双层交叉淡出，并在 320ms 后清理背层
        state.currentActiveChar = '今汐';
        await renderCharDetail('今汐', roleB);
        assert.equal(prevLayer.style.backgroundImage, firstPortraitBackground);
        assert.ok(layer.style.backgroundImage.includes('blob:'));
        assert.notEqual(layer.style.backgroundImage, firstPortraitBackground);
        assert.equal(prevLayer.classList.contains('is-visible'), true);
        assert.equal(layer.classList.contains('is-entering'), true);
        await tick(20);
        assert.equal(layer.classList.contains('is-visible'), true);
        assert.equal(layer.classList.contains('is-entering'), false);
        assert.equal(prevLayer.classList.contains('is-visible'), false);
        await tick(340);
        assert.equal(prevLayer.style.backgroundImage, 'none');

        // 3. 切至无立绘角色：保留 .portrait-stage-on 稳定占位，取消 .char-has-portrait
        state.currentActiveChar = '无立绘角色';
        await renderCharDetail('无立绘角色', roleNone);
        assert.equal(card.classList.contains('portrait-stage-on'), true);
        assert.equal(card.classList.contains('char-has-portrait'), false);
        await tick(340);
        assert.equal(layer.style.backgroundImage, 'none');
      } finally {
        disposeCharsTab();
        setShadowRoot(null);
      }
    }
  );
});

test('status-bar 自研弹窗验证与联动编辑（关系滑块钳制 / 环境差异更新 / 必填校验与防误触遮罩）', async () => {
  await withRestoredGlobals(
    ['window', 'document', 'localStorage', '$', 'CSS', 'Mvu', 'requestAnimationFrame', 'cancelAnimationFrame'],
    async () => {
      const env = setupGlobalEnv();
      const doc = createMiniDocument(env.hostWin);
      env.hostWin.document = doc;
      globalThis.document = doc;
      globalThis.CSS = { escape: (v) => String(v).replace(/["\\]/g, '\\$&') };
      globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
      globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
      env.hostWin.requestAnimationFrame = globalThis.requestAnimationFrame;
      env.hostWin.cancelAnimationFrame = globalThis.cancelAnimationFrame;

      const sbRoot = createDomNode('DIV', { id: 'sb-root', className: 'sb-root', ownerDocument: doc });
      const host = createDomNode('DIV', { id: 'wuwa-live-statusbar', ownerDocument: doc });
      doc.body.appendChild(host);
      const sr = host.attachShadow({ mode: 'open' });
      sr.appendChild(sbRoot);

      let mvuStore = {
        stat_data: {
          世界: { 当前时间: '新历624年 5月1日 12:00', 所在地点: '今州城', 天气: '晴朗', 环境状态: '平静' },
          玩家: { 贝币: 5000 },
          角色: { 守岸人: { 对主角关系: { 好感度: 50, 信任度: 40, 亲密度: 20, 关系定位: '朋友' } } },
          剧情: {},
        },
      };
      globalThis.Mvu = {
        async getMvuData() { return JSON.parse(JSON.stringify(mvuStore)); },
        async replaceMvuData(next) { mvuStore = JSON.parse(JSON.stringify(next)); },
      };

      const { ALLOWED_GLOBAL_KEYS } = await import('../shared/contracts/registry.js');
      const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
      const { state } = await import('../packages/status-bar/core/state-settings.js');
      const { openFormModal, disposeEditModal } = await import('../packages/status-bar/ui/edit-modal.js');
      const { editRelationAxis } = await import('../packages/status-bar/core/mvu-editors-char.js');
      const { editWeather } = await import('../packages/status-bar/core/mvu-editors.js');

      setShadowRoot(sr);
      state.targetMessageId = -1;
      state.isInjectionEnabled = false;
      try {
        // 1. 关系三轴单窗整合与 0~100 钳制 + 联动锁标记
        delete env.hostWin[ALLOWED_GLOBAL_KEYS.FX_USER_BOND_EDIT];
        const relTask = editRelationAxis('守岸人', '好感度');
        const relDlg = await waitForEditModal(sbRoot, '编辑关系数值');
        const favNum = relDlg.querySelector('[data-modal-range-num="好感度"]');
        favNum.value = '150';
        favNum.dispatchEvent({ type: 'change', bubbles: true });
        relDlg.querySelector('[data-modal-action="pick-chip"][data-field="关系定位"][data-value="恋人"]').click();
        relDlg.querySelector('[data-modal-action="submit"]').click();
        await relTask;
        assert.equal(mvuStore.stat_data.角色.守岸人.对主角关系.好感度, 100);
        assert.equal(mvuStore.stat_data.角色.守岸人.对主角关系.关系定位, '恋人');
        assert.ok(typeof env.hostWin[ALLOWED_GLOBAL_KEYS.FX_USER_BOND_EDIT] === 'number');

        // 2. 环境多字段单窗：点选天气芯片仅写回变更字段
        const envTask = editWeather();
        const envDlg = await waitForEditModal(sbRoot, '编辑环境信息');
        envDlg.querySelector('[data-modal-action="pick-chip"][data-field="天气"][data-value="雷暴"]').click();
        envDlg.querySelector('[data-modal-action="submit"]').click();
        await envTask;
        assert.equal(mvuStore.stat_data.世界.天气, '雷暴');
        assert.equal(mvuStore.stat_data.世界.所在地点, '今州城');

        // 3. 必填校验阻断提交 + 卡片内拖拽至遮罩防误触 + 真实点击遮罩取消
        const valTask = openFormModal({
          title: '校验测试',
          fields: [{ name: 'title', label: '名称', type: 'text', required: true, value: '' }],
        });
        const valDlg = await waitForEditModal(sbRoot, '校验测试');
        valDlg.querySelector('[data-modal-action="submit"]').click();
        assert.equal(valDlg.querySelector('[data-field-wrap="title"]').classList.contains('has-error'), true);
        assert.match(valDlg.querySelector('[data-field-error="title"]').textContent, /请填写名称/);

        // 从卡片内按下再在遮罩抬起：不应关闭弹窗
        const cardEl = valDlg.querySelector('.ww-modal-card');
        cardEl.dispatchEvent({ type: 'pointerdown', bubbles: true });
        valDlg.dispatchEvent({ type: 'click', bubbles: true });
        assert.equal(valDlg.classList.contains('is-closing'), false);

        // 在遮罩按下并在遮罩点击：正常关闭返回 null
        valDlg.dispatchEvent({ type: 'pointerdown', bubbles: true });
        valDlg.dispatchEvent({ type: 'click', bubbles: true });
        assert.equal(await valTask, null);
      } finally {
        disposeEditModal();
        setShadowRoot(null);
      }
    }
  );
});

test('手势防火墙回归：floor-injector.js 与 floating-hud.js 写入防滑动属性并在冒泡阶段拦截 touch/swiped 事件且不调用 preventDefault', async () => {
  const floorSrc = readV2('packages/status-bar/core/floor-injector.js');
  const floatSrc = readV2('packages/status-bar/ui/floating-hud.js');
  assert.match(floorSrc, /\['data-swipe-ignore',\s*'true'\]/);
  assert.match(floorSrc, /\['data-swipe-threshold',\s*'999999'\]/);
  assert.match(floorSrc, /\['data-swipe-timeout',\s*'1'\]/);
  const firewallBlock = floorSrc.match(/export function attachSwipeFirewall\([\s\S]*?\n\}/)?.[0] || '';
  assert.ok(firewallBlock.length > 0, 'floor-injector.js 缺少 attachSwipeFirewall');
  assert.doesNotMatch(firewallBlock, /\bpreventDefault\b/, 'attachSwipeFirewall 不应调用 preventDefault');
  assert.match(floatSrc, /attachSwipeFirewall\(panel\)/);

  await withRestoredGlobals(
    ['window', 'document', 'localStorage', '$', 'requestAnimationFrame', 'cancelAnimationFrame'],
    async () => {
      const env = setupGlobalEnv();
      const doc = createMiniDocument(env.hostWin);
      env.hostWin.document = doc;
      globalThis.document = doc;
      globalThis.requestAnimationFrame = () => 0;
      env.hostWin.requestAnimationFrame = () => 0;

      doc._listeners = new Map();
      doc.addEventListener = (type, fn) => {
        if (!doc._listeners.has(type)) doc._listeners.set(type, new Set());
        doc._listeners.get(type).add(fn);
      };
      doc.removeEventListener = (type, fn) => doc._listeners.get(type)?.delete(fn);
      doc.documentElement.parentNode = doc;

      const origCreateElement = doc.createElement.bind(doc);
      doc.createElement = (tag) => {
        const el = origCreateElement(tag);
        el.offsetHeight = 160;
        el.offsetLeft = 0;
        el.offsetTop = 0;
        el._listenerMeta = [];
        const origAdd = el.addEventListener.bind(el);
        el.addEventListener = (type, fn, opts) => {
          el._listenerMeta.push({
            type,
            capture: Boolean(typeof opts === 'boolean' ? opts : opts?.capture),
            passive: Boolean(typeof opts === 'object' && opts?.passive),
          });
          return origAdd(type, fn, opts);
        };
        return el;
      };

      const chatEl = createDomNode('DIV', { id: 'chat', ownerDocument: doc });
      const mes = createDomNode('DIV', { className: 'mes', attrs: { mesid: '1', is_user: 'false' }, ownerDocument: doc });
      const block = createDomNode('DIV', { className: 'mes_block', ownerDocument: doc });
      block.append(
        createDomNode('DIV', { className: 'mes_text', ownerDocument: doc }),
        createDomNode('DIV', { className: 'mes_buttons', ownerDocument: doc })
      );
      mes.appendChild(block);
      chatEl.appendChild(mes);
      doc.body.appendChild(chatEl);

      const { DisposableStore } = await import('../shared/utils/dom.js');
      const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
      const { state } = await import('../packages/status-bar/core/state-settings.js');
      const { createFloorInjector } = await import('../packages/status-bar/core/floor-injector.js');
      const { createFloatingHud } = await import('../packages/status-bar/ui/floating-hud.js');

      const touchEvents = ['touchstart', 'touchmove', 'touchend', 'touchcancel'];
      const swipedEvents = ['swiped', 'swiped-left', 'swiped-right', 'swiped-up', 'swiped-down'];
      const allEvents = [...touchEvents, ...swipedEvents];

      const parentHits = [];
      for (const evType of allEvents) {
        chatEl.addEventListener(evType, (e) => parentHits.push(`chat:${e.type}`));
        doc.body.addEventListener(evType, (e) => parentHits.push(`body:${e.type}`));
        doc.addEventListener(evType, (e) => parentHits.push(`doc:${e.type}`));
      }

      const disposables = new DisposableStore();
      const injector = createFloorInjector({ cssText: '', templateHtml: '', disposables, onSync: () => {} });
      const hud = createFloatingHud({ cssText: '', getStateData: () => ({ 世界: {}, 玩家: {}, 剧情: {} }) });

      try {
        injector.syncNow(null, true);
        const hostEl = injector.getMountHost();
        assert.ok(hostEl);
        assert.equal(hud.open(), true);
        const floatPanel = doc.getElementById('wuwa-statusbar-float');
        assert.ok(floatPanel);

        for (const container of [hostEl, floatPanel]) {
          assert.equal(container.getAttribute('data-swipe-ignore'), 'true');
          assert.equal(container.getAttribute('data-swipe-threshold'), '999999');
          assert.equal(container.getAttribute('data-swipe-timeout'), '1');
          assert.equal(container.classList.contains('swipe-ignore'), true);
          for (const evType of touchEvents) {
            const meta = container._listenerMeta.find((m) => m.type === evType);
            assert.ok(meta, `缺少 ${evType} 监听`);
            assert.equal(meta.capture, false, `${evType} 不应注册在捕获阶段`);
            assert.equal(meta.passive, true, `${evType} 应为 passive: true`);
          }
          for (const evType of swipedEvents) {
            const meta = container._listenerMeta.find((m) => m.type === evType);
            assert.ok(meta, `缺少 ${evType} 监听`);
            assert.equal(meta.capture, false, `${evType} 不应注册在捕获阶段`);
          }
        }

        for (const container of [hostEl, floatPanel]) {
          const inner = doc.createElement('div');
          const innerHits = [];
          container.appendChild(inner);
          for (const evType of allEvents) {
            inner.addEventListener(evType, (e) => innerHits.push(e.type));
          }
          parentHits.length = 0;

          for (const evType of allEvents) {
            let preventCalls = 0;
            let immediateStopCalls = 0;
            const ok = inner.dispatchEvent({
              type: evType,
              bubbles: true,
              cancelable: true,
              preventDefault() { preventCalls++; this.defaultPrevented = true; },
              stopImmediatePropagation() { immediateStopCalls++; },
            });
            assert.equal(ok, true, `${evType} 不应被 preventDefault`);
            assert.equal(preventCalls, 0, `${evType} 不应调用 preventDefault()`);
            if (swipedEvents.includes(evType)) {
              assert.ok(immediateStopCalls >= 1, `${evType} 应调用 stopImmediatePropagation()`);
            }
          }
          assert.deepEqual(innerHits, allEvents);
          assert.deepEqual(parentHits, []);
        }

        const plainChild = doc.createElement('div');
        block.appendChild(plainChild);
        parentHits.length = 0;
        plainChild.dispatchEvent({ type: 'touchstart', bubbles: true });
        plainChild.dispatchEvent({ type: 'swiped-left', bubbles: true });
        assert.deepEqual(parentHits, [
          'chat:touchstart', 'body:touchstart', 'doc:touchstart',
          'chat:swiped-left', 'body:swiped-left', 'doc:swiped-left',
        ]);
      } finally {
        hud.destroy();
        disposables.dispose();
        setShadowRoot(null);
        state.isFloatHudOpen = false;
        state.targetMessageId = -1;
      }
    }
  );
});

test('顶栏场景展开按钮回归：template.html #head-row1 内含带 SVG 的 #head-env-toggle，toggleHeaderEnv 切换不破坏 SVG', async () => {
  const tplHtml = readV2('packages/status-bar/ui/template.html');
  const headRow1Match = tplHtml.match(/<div\b[^>]*id="head-row1"[^>]*>([\s\S]*?)<\/div>\s*<div\b[^>]*id="head-meta-row"/);
  assert.ok(headRow1Match, 'template.html 缺少 #head-row1');
  const toggleMarkup = headRow1Match[1].match(/<button\b[^>]*id="head-env-toggle"[^>]*>[\s\S]*?<\/button>/)?.[0] || '';
  assert.match(toggleMarkup, /\bclass="[^"]*\bheader-expand-btn\b[^"]*"/);
  assert.match(toggleMarkup, /<svg\b[\s\S]*?<\/svg>/);

  await withRestoredGlobals(['window', 'document', 'requestAnimationFrame', 'cancelAnimationFrame'], async () => {
    const env = setupGlobalEnv();
    const doc = createMiniDocument(env.hostWin);
    env.hostWin.document = doc;
    globalThis.document = doc;
    env.hostWin.getComputedStyle = () => ({ paddingLeft: '12', paddingRight: '12' });
    globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
    globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
    env.hostWin.requestAnimationFrame = globalThis.requestAnimationFrame;
    env.hostWin.cancelAnimationFrame = globalThis.cancelAnimationFrame;

    const host = createDomNode('DIV', { id: 'wuwa-live-statusbar', ownerDocument: doc });
    doc.body.appendChild(host);
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = tplHtml;

    const header = sr.querySelector('.tide-header');
    const row1 = sr.getElementById('head-row1');
    const metaRow = sr.getElementById('head-meta-row');
    const envBox = sr.getElementById('head-env-chips');
    const rightEl = header.querySelector('.header-right');
    const toggleBtn = row1.querySelector('#head-env-toggle.header-expand-btn');
    assert.ok(toggleBtn);
    assert.equal(toggleBtn.getAttribute('data-action'), 'toggle-header-env');
    assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');

    const svgEl = toggleBtn.querySelector('svg');
    assert.ok(svgEl, '#head-env-toggle 内部缺少 <svg>');
    assert.ok(svgEl.querySelector('polyline'), '#head-env-toggle SVG 缺少 <polyline>');

    header.clientWidth = 360;
    header.scrollWidth = 360;
    rightEl.offsetWidth = 180;

    const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
    const { renderHeader, toggleHeaderEnv, resetHeaderDockState } = await import('../packages/status-bar/ui/header-dock.js');

    setShadowRoot(sr);
    try {
      renderHeader({
        世界: { 所在地点: '今州城 · 边庭广场', 天气: '细雨', 环境状态: '微风', 当前时间: '新历624年 5月1日 12:00' },
        玩家: { 贝币: 2400 },
        剧情: {},
        角色: {},
      });
      await tick(20);
      assert.equal(toggleBtn.hidden, false);
      assert.equal(header.classList.contains('is-env-expanded'), false);
      assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
      assert.equal(envBox.hidden, true);

      let stopCalled = 0;
      toggleHeaderEnv({ stopPropagation: () => { stopCalled++; } }, toggleBtn);
      assert.equal(stopCalled, 1);
      assert.equal(header.classList.contains('is-env-expanded'), true);
      assert.equal(row1.classList.contains('is-expanded'), true);
      assert.equal(metaRow.classList.contains('is-expanded'), true);
      assert.equal(toggleBtn.getAttribute('aria-expanded'), 'true');
      assert.equal(envBox.hidden, false);
      assert.equal(toggleBtn.querySelector('svg'), svgEl);
      assert.equal(svgEl.querySelector('polyline')?.getAttribute('points'), '6 9 12 15 18 9');

      toggleHeaderEnv({ stopPropagation: () => { stopCalled++; } }, toggleBtn);
      assert.equal(stopCalled, 2);
      assert.equal(header.classList.contains('is-env-expanded'), false);
      assert.equal(row1.classList.contains('is-expanded'), false);
      assert.equal(metaRow.classList.contains('is-expanded'), false);
      assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
      assert.equal(envBox.hidden, true);
      assert.equal(toggleBtn.querySelector('svg'), svgEl);
      assert.equal(svgEl.querySelector('polyline')?.getAttribute('points'), '6 9 12 15 18 9');
    } finally {
      resetHeaderDockState();
      setShadowRoot(null);
    }
  });
});

test('行动页换行、角色名主题配色、默认立绘遮罩透明度 60% 与无假拖动横杠契约回归', async () => {
  const tokensCss = readV2('packages/status-bar/ui/styles/00-tokens-theme.css');
  const panelsCss =
    readV2('packages/status-bar/ui/styles/02-panels-content.css') +
    '\n' +
    readV2('packages/status-bar/ui/styles/02b-panels-chars.css');
  const portraitFloatCss =
    readV2('packages/status-bar/ui/styles/03-portrait-stage.css') +
    '\n' +
    readV2('packages/status-bar/ui/styles/05-floating-hud.css');
  const editModalCss = readV2('packages/status-bar/ui/styles/04-edit-modal.css');
  const tplHtml = readV2('packages/status-bar/ui/template.html');

  assert.match(panelsCss, /#page-opt,\s*#opt-list\s*\{[^}]*width:\s*100%;[^}]*min-width:\s*0;[^}]*max-width:\s*100%;/);
  const optBtnBlock = panelsCss.match(/\.opt-btn,\s*\.opt-card\s*\{[^}]*\}/)?.[0] || '';
  assert.ok(optBtnBlock.length > 0, '02-panels-content.css 缺少 .opt-btn, .opt-card 规则');
  assert.match(optBtnBlock, /white-space:\s*normal\s*!important\s*;/);
  assert.match(optBtnBlock, /word-break:\s*break-word\s*;/);
  assert.match(optBtnBlock, /overflow-wrap:\s*anywhere\s*;/);
  assert.doesNotMatch(optBtnBlock, /white-space:\s*nowrap\b/);
  assert.match(panelsCss, /\.opt-btn\s*\*,\s*\.opt-card\s*\*\s*\{[^}]*white-space:\s*normal\s*!important;[^}]*word-break:\s*break-word;[^}]*overflow-wrap:\s*anywhere;/);
  assert.match(panelsCss, /\.opt-fast-tag\s*\{[^}]*white-space:\s*normal\s*!important;[^}]*word-break:\s*break-word;[^}]*overflow-wrap:\s*anywhere;/);

  const giantNameBlock = panelsCss.match(/\.giant-name\s*\{[^}]*\}/)?.[0] || '';
  assert.ok(giantNameBlock.length > 0, '02-panels-content.css 缺少 .giant-name 规则');
  assert.match(giantNameBlock, /font-weight:\s*800\s*;/);
  assert.match(giantNameBlock, /--char-name-start/);
  assert.match(giantNameBlock, /--char-name-mid/);
  assert.match(giantNameBlock, /--char-name-end/);

  const lightGiantNameBlock = panelsCss.match(/\.sb-root\.light-mode\s+\.giant-name\s*\{[^}]*\}/)?.[0] || '';
  assert.ok(lightGiantNameBlock.length > 0, '02-panels-content.css 缺少 .sb-root.light-mode .giant-name 规则');
  assert.match(lightGiantNameBlock, /color:\s*var\(--char-name-color/);
  assert.doesNotMatch(lightGiantNameBlock, /#be185d/i);

  const pinkThemeBlock = tokensCss.match(/:host\(\.theme-pink\)[^{]*\{[^}]*\}/)?.[0] || '';
  const slateThemeBlock = tokensCss.match(/:host\(\.theme-slate\)[^{]*\{[^}]*\}/)?.[0] || '';
  assert.match(pinkThemeBlock, /--char-name-start:\s*#fff2f8;\s*--char-name-mid:\s*#ffb6d8;\s*--char-name-end:\s*#f792c2;/);
  assert.match(slateThemeBlock, /--char-name-start:\s*#f0f8fc;\s*--char-name-mid:\s*#b8d8e8;\s*--char-name-end:\s*#8eb9ce;/);
  for (const lightCharNameMatch of tokensCss.matchAll(/--char-name-color:\s*([^;]+);/g)) {
    assert.notEqual(lightCharNameMatch[1].trim().toLowerCase(), '#be185d');
  }

  const { state } = await import('../packages/status-bar/core/state-settings.js');
  assert.equal(state.portraitOverlayOpacity, 60);
  assert.match(tplHtml, /id="overlay-opacity-slider"[^>]*value="60"/);

  assert.doesNotMatch(editModalCss, /\.ww-modal-card\s*::?before\b/);
  assert.doesNotMatch(portraitFloatCss, /\.pf-card\s*::?before\b/);
});

test('portrait-pool-edges.js 复用相同 data: URL 的 Blob URL、disposePortraitCache 回收释放并在默认淡出时移除 data-edge-fade', async () => {
  const origCreateObjectURL = URL.createObjectURL;
  const origRevokeObjectURL = URL.revokeObjectURL;

  await withRestoredGlobals(['window', 'document', 'localStorage', '$', 'Image'], async () => {
    const env = setupGlobalEnv();
    const doc = createMiniDocument(env.hostWin);
    env.hostWin.document = doc;
    globalThis.document = doc;

    const sbRoot = createDomNode('DIV', { id: 'sb-root', className: 'sb-root', ownerDocument: doc });
    const layer = createDomNode('DIV', { className: 'char-portrait-layer', ownerDocument: doc });
    const prevLayer = createDomNode('DIV', { className: 'char-portrait-layer-prev', ownerDocument: doc });
    sbRoot.append(prevLayer, layer);

    const host = createDomNode('DIV', { id: 'wuwa-live-statusbar', ownerDocument: doc });
    doc.body.appendChild(host);
    const sr = host.attachShadow({ mode: 'open' });
    sr.appendChild(sbRoot);

    let blobSeq = 0;
    const createdUrls = [];
    const revokedUrls = [];
    URL.createObjectURL = () => {
      const u = `blob:wuwa-test-${++blobSeq}`;
      createdUrls.push(u);
      return u;
    };
    URL.revokeObjectURL = (u) => {
      revokedUrls.push(u);
    };

    class MockImage {
      constructor() {
        this._listeners = new Map();
        this.naturalWidth = 0;
        this.naturalHeight = 0;
      }
      addEventListener(type, fn) {
        if (!this._listeners.has(type)) this._listeners.set(type, []);
        this._listeners.get(type).push(fn);
      }
      set src(_val) {
        this.naturalWidth = 200;
        this.naturalHeight = 400;
        for (const fn of this._listeners.get('load') || []) fn();
      }
    }
    globalThis.Image = MockImage;
    env.hostWin.Image = MockImage;

    const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
    const { state } = await import('../packages/status-bar/core/state-settings.js');
    const {
      portraitToBlobUrl,
      disposePortraitCache,
      updatePortraitEdges,
      calcPortraitEdges,
    } = await import('../packages/status-bar/core/portrait-pool-edges.js');

    const prevFitMode = state.portraitFitMode;
    setShadowRoot(sr);
    disposePortraitCache();
    createdUrls.length = 0;
    revokedUrls.length = 0;

    try {
      const dataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
      const blobA = await portraitToBlobUrl(dataUrl);
      const blobB = await portraitToBlobUrl(dataUrl);
      assert.ok(blobA.startsWith('blob:'));
      assert.equal(blobB, blobA);
      assert.equal(createdUrls.length, 1);
      assert.equal(revokedUrls.length, 0);

      disposePortraitCache();
      assert.deepEqual(revokedUrls, [blobA]);
      const blobC = await portraitToBlobUrl(dataUrl);
      assert.notEqual(blobC, blobA);
      assert.equal(createdUrls.length, 2);
      disposePortraitCache();
      assert.ok(revokedUrls.includes(blobC));

      let layerRect = { width: 500, height: 400 };
      layer.getBoundingClientRect = () => layerRect;
      state.portraitFitMode = 'height';

      updatePortraitEdges('https://example.test/portrait-narrow.webp');
      assert.equal(layer.getAttribute('data-edge-fade'), '1');
      assert.equal(layer.style.getPropertyValue('--fade-end-left'), '30.0%');

      layerRect = { width: 200, height: 400 };
      calcPortraitEdges();
      assert.equal(layer.getAttribute('data-edge-fade'), null);
      assert.equal(layer.style.getPropertyValue('--fade-end-left'), '0%');
      assert.equal(layer.style.getPropertyValue('--fade-end-right'), '100%');

      layerRect = { width: 500, height: 400 };
      calcPortraitEdges();
      assert.equal(layer.getAttribute('data-edge-fade'), '1');
      state.portraitFitMode = 'width';
      calcPortraitEdges();
      assert.equal(layer.getAttribute('data-edge-fade'), null);

      state.portraitFitMode = 'height';
      calcPortraitEdges();
      assert.equal(layer.getAttribute('data-edge-fade'), '1');
      updatePortraitEdges('');
      assert.equal(layer.getAttribute('data-edge-fade'), null);
    } finally {
      state.portraitFitMode = prevFitMode;
      updatePortraitEdges('');
      disposePortraitCache();
      setShadowRoot(null);
      URL.createObjectURL = origCreateObjectURL;
      URL.revokeObjectURL = origRevokeObjectURL;
    }
  });
});

test('Neon XHigh CSS 与模板回归：03-portrait-stage.css 渐变与 1.18 窄屏系数、01-dock-header.css 断行与触控热区及 template.html 文案', () => {
  const portraitFloatCss = readV2('packages/status-bar/ui/styles/03-portrait-stage.css');
  const dockHeaderCss = readV2('packages/status-bar/ui/styles/01-dock-header.css');
  const tplHtml = readV2('packages/status-bar/ui/template.html');

  // 1. 03-portrait-stage.css：昼夜渐进 scrim + 窄屏 1.18 统一线性系数（无 1.45/1.55 死区）
  assert.match(
    portraitFloatCss,
    /rgba\(12,\s*19,\s*28,\s*0\.14\)\s*0%,\s*rgba\(12,\s*19,\s*28,\s*0\.28\)\s*34%,\s*rgba\(12,\s*19,\s*28,\s*0\.78\)\s*58%,\s*rgba\(12,\s*19,\s*28,\s*0\.93\)\s*100%/
  );
  assert.match(
    portraitFloatCss,
    /rgba\(246,\s*243,\s*238,\s*0\.10\)\s*0%,\s*rgba\(246,\s*243,\s*238,\s*0\.24\)\s*34%,\s*rgba\(246,\s*243,\s*238,\s*0\.84\)\s*58%,\s*rgba\(246,\s*243,\s*238,\s*0\.96\)\s*100%/
  );
  const narrowBlock = portraitFloatCss.match(/@container\s+sb\s*\(max-width:\s*719px\)\s*\{[\s\S]*?\n\}/)?.[0] || '';
  assert.ok(narrowBlock.length > 0, '03-portrait-floating.css 缺少 @container sb (max-width: 719px) 块');
  assert.doesNotMatch(narrowBlock, /\b1\.(?:45|55)\b/, '窄屏遮罩不应残留 1.45 / 1.55 死区系数');
  assert.doesNotMatch(portraitFloatCss, /\*\s*1\.(?:45|55)\b/);
  assert.match(narrowBlock, /clamp\(0,\s*calc\(var\(--portrait-overlay-opacity,\s*0\.6\)\s*\*\s*1\.18\),\s*1\)/);

  // 2. 01-dock-header.css：展开态断行与按钮顶部对齐、34x34 热区、touch-action 与删除冗余 ww-tab-fade
  assert.match(dockHeaderCss, /\.header-expand-btn\s*\{[^}]*position:\s*relative;/);
  assert.match(dockHeaderCss, /\.header-expand-btn::after\s*\{\s*content:\s*"";\s*position:\s*absolute;\s*inset:\s*-5px;\s*\}/);
  assert.match(dockHeaderCss, /#head-row1\.is-expanded,\s*\.tide-header\.is-env-expanded\s+\.tide-header-row1\s*\{\s*align-items:\s*flex-start;\s*\}/);
  assert.match(dockHeaderCss, /margin-top:\s*2px;/);
  assert.match(dockHeaderCss, /\.tide-header\.is-env-expanded\s+\.loc-place-item[\s\S]*?word-break:\s*normal;\s*overflow-wrap:\s*anywhere;/);
  assert.match(dockHeaderCss, /\.tide-viewport\s*\{[^}]*touch-action:\s*pan-y;/);
  assert.doesNotMatch(dockHeaderCss, /ww-tab-fade/);

  // 3. template.html：昼夜通用遮罩文案
  assert.match(tplHtml, /数值越大遮罩越浓/);
  assert.doesNotMatch(tplHtml, /数值越大越暗/);
});

test('Neon XHigh JS 回归：attachSwipeFirewall 隔离键盘冒泡、loadSettings 钳制遮罩透明度至 85、tab-chars 使用水平 scrollTo', async () => {
  await withRestoredGlobals(
    ['window', 'document', 'localStorage', '$', 'getVariables', 'getAllVariables', 'fetch', 'requestAnimationFrame', 'cancelAnimationFrame'],
    async () => {
      const env = setupGlobalEnv();
      const doc = createMiniDocument(env.hostWin);
      env.hostWin.document = doc;
      globalThis.document = doc;
      doc._listeners = new Map();
      doc.addEventListener = (type, fn) => {
        if (!doc._listeners.has(type)) doc._listeners.set(type, new Set());
        doc._listeners.get(type).add(fn);
      };
      doc.removeEventListener = (type, fn) => doc._listeners.get(type)?.delete(fn);
      doc.documentElement.parentNode = doc;
      globalThis.fetch = async () => ({ ok: false });
      globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
      globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
      env.hostWin.requestAnimationFrame = globalThis.requestAnimationFrame;
      env.hostWin.cancelAnimationFrame = globalThis.cancelAnimationFrame;

      const chatEl = createDomNode('DIV', { id: 'chat', ownerDocument: doc });
      const hostEl = createDomNode('DIV', { id: 'wuwa-live-statusbar', ownerDocument: doc });
      chatEl.appendChild(hostEl);
      doc.body.appendChild(chatEl);

      const sr = hostEl.attachShadow({ mode: 'open' });
      const sbRoot = createDomNode('DIV', { id: 'sb-root', className: 'sb-root', ownerDocument: doc });
      const card = createDomNode('DIV', { className: 'tide-card expanded', ownerDocument: doc });
      const bodyWrap = createDomNode('DIV', { className: 'tide-body-wrap', ownerDocument: doc });
      const prevLayer = createDomNode('DIV', { className: 'char-portrait-layer-prev', ownerDocument: doc });
      const layer = createDomNode('DIV', { className: 'char-portrait-layer', ownerDocument: doc });
      const pageChars = createDomNode('DIV', { id: 'page-chars', className: 'tab-page active', ownerDocument: doc });
      const shadowInput = createDomNode('INPUT', { id: 'tag-open-input', ownerDocument: doc });
      bodyWrap.append(prevLayer, layer, pageChars);
      card.appendChild(bodyWrap);
      sbRoot.append(card, shadowInput);
      sr.appendChild(sbRoot);

      const { setShadowRoot, byId, qa } = await import('../packages/status-bar/core/dom-scope.js');
      const { attachSwipeFirewall } = await import('../packages/status-bar/core/floor-injector.js');
      const { state, loadSettings } = await import('../packages/status-bar/core/state-settings.js');
      const { renderCharsTab, disposeCharsTab, toggleCharNav, switchCharSubTab } = await import('../packages/status-bar/ui/tab-chars.js');

      const prevState = {
        portraitOverlayOpacity: state.portraitOverlayOpacity,
        currentActiveChar: state.currentActiveChar,
        charSubTab: state.charSubTab,
        charSubTabUserPicked: state.charSubTabUserPicked,
        showCharPortrait: state.showCharPortrait,
        isCharNavExpanded: state.isCharNavExpanded,
      };

      // a) attachSwipeFirewall 拦截 ArrowLeft/ArrowRight/Escape 与 Shadow DOM INPUT 的 keydown/keyup
      const leaked = [];
      for (const evType of ['keydown', 'keyup']) {
        chatEl.addEventListener(evType, (e) => leaked.push(`chat:${e.type}:${e.key}`));
        doc.addEventListener(evType, (e) => leaked.push(`doc:${e.type}:${e.key}`));
      }
      const dispatchShadowKey = (origin, type, key) => {
        const path = [];
        let cur = origin;
        while (cur) {
          path.push(cur);
          cur = cur.parentNode || cur.host || null;
        }
        let stoppedInShadow = false;
        origin.dispatchEvent({
          type,
          key,
          bubbles: true,
          composed: true,
          target: origin,
          composedPath: () => path,
          stopPropagation() {
            stoppedInShadow = true;
            this._stopped = true;
          },
        });
        if (!stoppedInShadow) {
          hostEl.dispatchEvent({
            type,
            key,
            bubbles: true,
            composed: true,
            target: hostEl, // 模拟 Shadow DOM 跨边界 target 重定向
            composedPath: () => path,
          });
        }
      };

      const disposeFirewall = attachSwipeFirewall(hostEl);
      try {
        for (const key of ['ArrowLeft', 'ArrowRight', 'Escape']) {
          for (const evType of ['keydown', 'keyup']) {
            dispatchShadowKey(pageChars, evType, key);
          }
        }
        for (const evType of ['keydown', 'keyup']) {
          dispatchShadowKey(shadowInput, evType, 'a');
        }
        assert.deepEqual(leaked, []);

        dispatchShadowKey(pageChars, 'keydown', 'r');
        assert.deepEqual(leaked, ['chat:keydown:r', 'doc:keydown:r']);
      } finally {
        disposeFirewall();
      }

      leaked.length = 0;
      dispatchShadowKey(shadowInput, 'keydown', 'ArrowLeft');
      dispatchShadowKey(shadowInput, 'keyup', 'Escape');
      assert.deepEqual(leaked, [
        'chat:keydown:ArrowLeft', 'doc:keydown:ArrowLeft',
        'chat:keyup:Escape', 'doc:keyup:Escape',
      ]);

      // b) loadSettings 钳制超限 portraitOverlayOpacity（如 95 -> 85）
      try {
        globalThis.getVariables = async () => ({ statusBarSettings: { portraitOverlayOpacity: 95 } });
        await loadSettings();
        assert.equal(state.portraitOverlayOpacity, 85);

        // c) tab-chars.js / tab-chars-gestures.js 使用水平 scrollTo 而非 scrollIntoView
        const tabCharsSrc = readV2('packages/status-bar/ui/tab-chars.js');
        const tabCharsGesturesSrc = readV2('packages/status-bar/ui/tab-chars-gestures.js');
        const bindSwipeBlock = tabCharsGesturesSrc.match(/function bindCharSwipe\([\s\S]*?\n\}/)?.[0] || '';
        assert.ok(bindSwipeBlock.length > 0, 'tab-chars-gestures.js 缺少 bindCharSwipe');
        assert.doesNotMatch(tabCharsSrc, /\bscrollIntoView\b/, 'tab-chars.js 不应调用 scrollIntoView');
        assert.doesNotMatch(tabCharsGesturesSrc, /\bscrollIntoView\b/, 'tab-chars-gestures.js 不应调用 scrollIntoView');
        assert.match(bindSwipeBlock, /\.scrollTo\b/, 'bindCharSwipe 应调用横向 scrollTo');

        setShadowRoot(sr);
        const roles = {
          守岸人: { 归属: '牵绊', 性别: '女', 身份: '守岸人', 是否在场: true, 对主角关系: { 好感度: 80, 信任度: 80, 亲密度: 60 } },
          长离: { 归属: '牵绊', 是否在场: false },
          今汐: { 归属: '同伴', 性别: '女', 身份: '今州令尹', 是否在场: 'true', 对主角关系: { 好感度: 75, 信任度: 70, 亲密度: 50 } },
        };
        globalThis.getAllVariables = () => ({ stat_data: { 角色: roles } });
        state.showCharPortrait = false;
        state.charSubTab = 'bond';
        state.charSubTabUserPicked = true;
        state.isCharNavExpanded = false;
        state.currentActiveChar = '守岸人';

        renderCharsTab({ 角色: roles });
        const nav = byId('char-nav');
        const pills = qa('#char-nav .char-pill');
        const names = () => qa('#char-nav .char-pill').map((p) => p.getAttribute('data-char-name'));
        assert.deepEqual(names(), ['守岸人', '今汐']);
        assert.equal(qa('.char-subtab-bar').length, 0);
        assert.equal(byId('char-nav-expand-btn').getAttribute('aria-expanded'), 'false');
        assert.equal(qa('#char-nav .heart-icon').length, 0);
        nav.clientWidth = 200;
        pills[1].offsetLeft = 240;
        pills[1].offsetWidth = 80;

        const scrollToCalls = [];
        let scrollIntoViewCalls = 0;
        nav.scrollTo = (opts) => scrollToCalls.push(opts);
        for (const p of pills) p.scrollIntoView = () => { scrollIntoViewCalls++; };

        const detailEl = byId('char-detail');
        detailEl.dispatchEvent({ type: 'touchstart', bubbles: true, touches: [{ clientX: 220, clientY: 120 }] });
        detailEl.dispatchEvent({ type: 'touchmove', bubbles: true, touches: [{ clientX: 120, clientY: 122 }] });
        detailEl.dispatchEvent({ type: 'touchend', bubbles: true, changedTouches: [{ clientX: 110, clientY: 122 }] });
        await tick(30);

        assert.equal(state.currentActiveChar, '今汐');
        assert.equal(scrollIntoViewCalls, 0);
        assert.deepEqual(scrollToCalls, [{ left: 180, behavior: 'smooth' }]);

        // 展开定位到当前在场角色的分组，离场角色只在完整名单里出现。
        toggleCharNav();
        assert.equal(byId('char-nav-expand-btn').getAttribute('aria-expanded'), 'true');
        assert.equal(qa('.char-subtab-btn').length, 2);
        assert.deepEqual(names(), ['今汐']);
        switchCharSubTab('bond');
        assert.deepEqual(names(), ['守岸人', '长离']);
        state.currentActiveChar = '长离';
        toggleCharNav();
        assert.equal(state.currentActiveChar, '守岸人');
        assert.deepEqual(names(), ['守岸人', '今汐']);
        roles.守岸人.是否在场 = false;
        roles.今汐.是否在场 = false;
        renderCharsTab({ 角色: roles });
        assert.deepEqual(names(), []);
        assert.equal(state.currentActiveChar, null);
        assert.ok(byId('char-nav-expand-btn'));
        toggleCharNav();
        assert.deepEqual(names(), ['守岸人', '长离']);
      } finally {
        disposeCharsTab();
        setShadowRoot(null);
        state.portraitOverlayOpacity = prevState.portraitOverlayOpacity;
        state.currentActiveChar = prevState.currentActiveChar;
        state.charSubTab = prevState.charSubTab;
        state.charSubTabUserPicked = prevState.charSubTabUserPicked;
        state.showCharPortrait = prevState.showCharPortrait;
        state.isCharNavExpanded = prevState.isCharNavExpanded;
      }
    }
  );
});

test('Round 8 CSS/HTML/入口契约：舞台锁高与宽屏无跳变、Grid 0fr↔1fr 平滑折叠、视口隔离与防挤压', () => {
  const portraitFloatCss = readV2('packages/status-bar/ui/styles/03-portrait-stage.css');
  const dockHeaderCss = readV2('packages/status-bar/ui/styles/01-dock-header.css');
  const panelsCss =
    readV2('packages/status-bar/ui/styles/02-panels-content.css') +
    '\n' +
    readV2('packages/status-bar/ui/styles/02b-panels-chars.css');
  const tplHtml = readV2('packages/status-bar/ui/template.html');
  const indexSrc = readV2('packages/status-bar/index.js');

  // 1. 03-portrait-stage.css：舞台层锁高、::after will-change、宽屏右侧布局不带 :not(.portrait-focus)、#portrait-switch-btn left: 48px
  assert.match(
    portraitFloatCss,
    /\.char-portrait-layer,\s*\.char-portrait-layer-prev,\s*\.char-portrait-slot\s*\{[^}]*bottom:\s*auto;\s*height:\s*var\(--viewport-height,\s*380px\);/
  );
  assert.match(
    portraitFloatCss,
    /\.tide-body-wrap::after\s*\{[^}]*bottom:\s*auto;\s*height:\s*var\(--viewport-height,\s*380px\);[^}]*will-change:\s*opacity;/
  );
  assert.match(
    portraitFloatCss,
    /\.char-portrait-empty\s*\{[^}]*bottom:\s*auto;[^}]*height:\s*var\(--viewport-height,\s*380px\);/
  );
  assert.match(portraitFloatCss, /\.char-subtab-bar,\s*\.char-nav-shell,\s*\.char-scroll-nav\s*\{[^}]*transition:\s*opacity\s+240ms\s+ease;/);

  const wideBlock = portraitFloatCss.match(/@container\s+sb\s*\(min-width:\s*720px\)\s*\{[\s\S]*?\n\}/)?.[0] || '';
  assert.ok(wideBlock.length > 0, '03-portrait-floating.css 缺少 @container sb (min-width: 720px) 块');
  const wideRightRule = wideBlock.match(/[^\}]*margin-left:\s*36%;\s*width:\s*64%;[^\}]*\}/)?.[0] || '';
  assert.ok(wideRightRule.includes('#char-detail'), '宽屏右侧档案规则缺失');
  assert.doesNotMatch(wideRightRule, /:not\(\.portrait-focus\)/, '宽屏右侧档案布局不应带 :not(.portrait-focus)');
  const wideSpacerRule = wideBlock.match(/[^\}]*\.char-portrait-spacer[^\}]*display:\s*none;\s*height:\s*0;[^\}]*\}/)?.[0] || '';
  assert.ok(wideSpacerRule.length > 0);
  assert.doesNotMatch(wideSpacerRule, /:not\(\.portrait-focus\)/);
  const wideHeroRule = wideBlock.match(/[^\}]*\.char-hero-header[^\}]*padding-top:\s*0\s*!important;[^\}]*\}/)?.[0] || '';
  assert.ok(wideHeroRule.length > 0);
  assert.doesNotMatch(wideHeroRule, /:not\(\.portrait-focus\)/);
  assert.match(wideBlock, /\.tide-card\.portrait-focus\s+#page-chars\s+#portrait-switch-btn\s*\{\s*left:\s*48px;\s*\}/);

  // 2. 01-dock-header.css：展开态 env-chip 自动换行、tide-nav-wrap Grid 0fr↔1fr、nav-btn-action 平滑过渡、tide-viewport 恒定 padding:0 + pointer-events 隔离
  assert.match(
    dockHeaderCss,
    /\.tide-header\.is-env-expanded\s+\.env-chip:not\(\.combat\)[\s\S]*?white-space:\s*normal;[\s\S]*?overflow-wrap:\s*anywhere;/
  );
  assert.match(dockHeaderCss, /\.tide-nav-wrap\s*\{[^}]*display:\s*grid;\s*grid-template-rows:\s*0fr;/);
  assert.match(dockHeaderCss, /\.tide-card\.expanded\s+\.tide-nav-wrap\s*\{\s*grid-template-rows:\s*1fr;\s*opacity:\s*1;\s*pointer-events:\s*auto;\s*\}/);
  assert.match(dockHeaderCss, /\.tide-nav-clip\s*\{\s*overflow:\s*hidden;\s*min-height:\s*0;\s*\}/);
  assert.doesNotMatch(dockHeaderCss, /flex:\s*0\s+0\s+0\s*!important/);
  assert.match(dockHeaderCss, /\.nav-btn-action\s*\{[^}]*transition:[^}]*flex-grow\s+280ms[^}]*max-width\s+280ms/);
  assert.match(dockHeaderCss, /\.tide-nav\.action-disabled\s+\.nav-btn-action[^{]*\{[^}]*flex-grow:\s*0;\s*max-width:\s*0;/);
  assert.match(dockHeaderCss, /\.tide-viewport\s*\{[^}]*height:\s*0;\s*padding:\s*0;[^}]*overflow-y:\s*auto;[^}]*pointer-events:\s*none;/);
  assert.match(dockHeaderCss, /\.tide-card\.expanded\s+\.tide-viewport\s*\{[^}]*pointer-events:\s*auto;\s*\}/);

  // 3. template.html、02-panels-content.css、index.js：settings-collapse-inner Grid 0fr↔1fr、PREWARM_TABS、collapseCard、switchTab 与防挤压
  assert.match(tplHtml, /<div class="action-settings-body">\s*<div class="settings-collapse-inner">/);
  assert.match(tplHtml, /<div class="portrait-settings-body">\s*<div class="settings-collapse-inner">/);
  assert.match(tplHtml, /<div class="tide-nav-wrap">\s*<div class="tide-nav-clip">/);
  assert.equal((tplHtml.match(/<div class="tag-pair-item">/g) || []).length, 2);

  assert.match(panelsCss, /\.portrait-settings-body,\s*\.action-settings-body\s*\{[^}]*display:\s*grid;[^}]*grid-template-rows:\s*1fr;/);
  assert.match(panelsCss, /\.portrait-settings-body\.collapsed,\s*\.action-settings-body\.collapsed\s*\{\s*grid-template-rows:\s*0fr;\s*opacity:\s*0;\s*pointer-events:\s*none;\s*\}/);
  assert.match(panelsCss, /\.portrait-settings-body\s*>\s*\.settings-collapse-inner,\s*\.action-settings-body\s*>\s*\.settings-collapse-inner\s*\{\s*overflow:\s*hidden;\s*min-height:\s*0;\s*min-width:\s*0;\s*\}/);
  assert.match(panelsCss, /\.setting-row\s*\{[^}]*transition:\s*margin-bottom\s+280ms/);
  assert.match(panelsCss, /\.setting-row:has\(\+\s*\.action-settings-body\.collapsed\),\s*\.setting-row:has\(\+\s*\.portrait-settings-body\.collapsed\)\s*\{\s*margin-bottom:\s*0;\s*\}/);
  assert.match(panelsCss, /\.tag-pair-item\s*\{\s*display:\s*inline-flex;\s*align-items:\s*center;\s*gap:\s*6px;\s*flex:\s*1\s+1\s+132px;\s*min-width:\s*0;\s*\}/);
  assert.match(panelsCss, /\.char-hero-col-right\s*\{[^}]*flex-shrink:\s*0;\s*max-width:\s*48%;\s*min-width:\s*0;/);
  assert.match(panelsCss, /\.char-badge-v\s*\{[^}]*min-width:\s*0;\s*overflow:\s*hidden;\s*text-overflow:\s*ellipsis;/);
  assert.match(panelsCss, /\.attitude-tip-wrap\s*\{[^}]*max-width:\s*100%;\s*min-width:\s*0;/);

  const navChromeSrc = readV2('packages/status-bar/core/nav-chrome.js');
  assert.match(indexSrc, /function scheduleInitialPortraitPrewarm\s*\(/);
  assert.match(indexSrc, /if\s*\(!state\.tabRendered\['page-settings'\]\)\s*doRenderTab\('page-settings'/);
  const collapseBlock = navChromeSrc.match(/export function collapseCard\(card\)\s*\{[\s\S]*?\n\}/)?.[0] || '';
  assert.ok(collapseBlock.length > 0, 'nav-chrome.js 缺少 collapseCard');
  assert.doesNotMatch(collapseBlock, /\.tab-page|activateTabPage/);
  const switchTabBlock = indexSrc.match(/export function switchTab\([\s\S]*?\n\}/)?.[0] || '';
  const renderIdx = switchTabBlock.indexOf('doRenderTab(');
  const expandIdx = switchTabBlock.indexOf("card.classList.add('expanded')");
  assert.ok(renderIdx > 0 && expandIdx > renderIdx, 'switchTab 应在 card.classList.add("expanded") 之前预渲染页签');
  assert.match(indexSrc, /navRo\.observe\(navEl\);\s*if\s*\(firstNavBtn\)\s*navRo\.observe\(firstNavBtn\);/);
});

test('Round 8 立绘舞台与边缘计算回归：收起保活与跨角 is-swapping、专注切无图自动退出、折叠清空与防抖门控', async () => {
  await withRestoredGlobals(
    ['window', 'document', 'localStorage', '$', 'fetch', 'Image', 'ResizeObserver', 'requestAnimationFrame', 'cancelAnimationFrame'],
    async () => {
      const env = setupGlobalEnv();
      const doc = createMiniDocument(env.hostWin);
      env.hostWin.document = doc;
      globalThis.document = doc;
      globalThis.fetch = async () => ({ ok: true, blob: async () => new Blob(['x'.repeat(220)], { type: 'image/webp' }) });
      globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
      globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
      env.hostWin.requestAnimationFrame = globalThis.requestAnimationFrame;
      env.hostWin.cancelAnimationFrame = globalThis.cancelAnimationFrame;

      class MockImage {
        constructor() { this._listeners = new Map(); this.naturalWidth = 0; this.naturalHeight = 0; }
        addEventListener(type, fn) {
          if (!this._listeners.has(type)) this._listeners.set(type, []);
          this._listeners.get(type).push(fn);
        }
        set src(_val) {
          this.naturalWidth = 200;
          this.naturalHeight = 400;
          for (const fn of this._listeners.get('load') || []) fn();
        }
      }
      globalThis.Image = MockImage;
      env.hostWin.Image = MockImage;

      let roCallback = null;
      const roObserved = [];
      let roDisconnected = false;
      class MockResizeObserver {
        constructor(cb) { roCallback = cb; }
        observe(el) { roObserved.push(el); }
        disconnect() { roDisconnected = true; }
      }
      globalThis.ResizeObserver = MockResizeObserver;
      env.hostWin.ResizeObserver = MockResizeObserver;

      const sbRoot = createDomNode('DIV', { id: 'sb-root', className: 'sb-root', ownerDocument: doc });
      const card = createDomNode('DIV', { className: 'tide-card expanded', ownerDocument: doc });
      const bodyWrap = createDomNode('DIV', { className: 'tide-body-wrap', ownerDocument: doc });
      const prevLayer = createDomNode('DIV', { className: 'char-portrait-layer-prev', ownerDocument: doc });
      const layer = createDomNode('DIV', { className: 'char-portrait-layer', ownerDocument: doc });
      const pageChars = createDomNode('DIV', { id: 'page-chars', className: 'tab-page active', ownerDocument: doc });
      const eyeBtn = createDomNode('BUTTON', { id: 'portrait-eye-btn', ownerDocument: doc });
      const switchBtn = createDomNode('BUTTON', { id: 'portrait-switch-btn', ownerDocument: doc });
      const detailEl = createDomNode('DIV', { id: 'char-detail', ownerDocument: doc });
      pageChars.append(eyeBtn, switchBtn, detailEl);
      bodyWrap.append(prevLayer, layer, pageChars);
      card.appendChild(bodyWrap);
      sbRoot.appendChild(card);

      const host = createDomNode('DIV', { id: 'wuwa-live-statusbar', ownerDocument: doc });
      doc.body.appendChild(host);
      const sr = host.attachShadow({ mode: 'open' });
      sr.appendChild(sbRoot);

      let layerRect = { width: 500, height: 400 };
      layer.getBoundingClientRect = () => layerRect;
      let fadeWriteCount = 0;
      const origSetProp = layer.style.setProperty;
      layer.style.setProperty = (k, v) => {
        if (k === '--fade-end-left') fadeWriteCount++;
        return origSetProp(k, v);
      };

      const { DisposableStore } = await import('../shared/utils/dom.js');
      const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
      const { state } = await import('../packages/status-bar/core/state-settings.js');
      const {
        renderCharDetail, syncPortraitActive, togglePortraitFocus, disposeCharsTab,
      } = await import('../packages/status-bar/ui/tab-chars.js');
      const {
        updatePortraitEdges, calcPortraitEdges, bindPortraitResize, disposePortraitCache, clearLayerFadeVars,
      } = await import('../packages/status-bar/core/portrait-pool-edges.js');

      const prevState = {
        showCharPortrait: state.showCharPortrait,
        currentActiveChar: state.currentActiveChar,
        portraitFitMode: state.portraitFitMode,
        viewportHeight: state.viewportHeight,
      };

      const disposables = new DisposableStore();
      setShadowRoot(sr);
      state.showCharPortrait = true;
      state.portraitFitMode = 'height';
      state.viewportHeight = 400;

      const roleA = { 性别: '女', 身份: '黑海岸守岸人', 是否在场: true, 对主角关系: { 关系定位: '挚友', 好感度: 80, 信任度: 80, 亲密度: 60 } };
      const roleB = { 性别: '女', 身份: '今州令尹', 是否在场: true, 对主角关系: { 关系定位: '特别长特别长的关系定位用于测试悬停完整提示', 好感度: 75, 信任度: 70, 亲密度: 50 } };
      const roleNone = { 性别: '未知', 身份: '路人', 是否在场: false, 对主角关系: { 好感度: 10, 信任度: 10, 亲密度: 0 } };

      try {
        // 1. 展开渲染守岸人并收起保活舞台与立绘
        state.currentActiveChar = '守岸人';
        await renderCharDetail('守岸人', roleA);
        await tick(25);
        assert.ok(layer.style.backgroundImage.includes('blob:'));
        assert.equal(layer.classList.contains('is-visible'), true);

        card.classList.remove('expanded');
        syncPortraitActive();
        assert.equal(card.classList.contains('portrait-stage-on'), true);
        assert.equal(card.classList.contains('char-has-portrait'), true);
        assert.ok(layer.style.backgroundImage.includes('blob:'));

        // 2. P1 #1：收起态跨角切换先同步加上 is-swapping，再展开正常淡入今汐；检查关系徽章完整 title
        state.currentActiveChar = '今汐';
        const swapPromise = renderCharDetail('今汐', roleB);
        assert.equal(layer.classList.contains('is-swapping'), true);
        card.classList.add('expanded');
        await swapPromise;
        await tick(25);
        assert.ok(layer.style.backgroundImage.includes('blob:'));
        assert.equal(layer.classList.contains('is-swapping'), false);
        assert.equal(layer.classList.contains('is-visible'), true);
        assert.equal(
          detailEl.querySelector('.char-rel-badge')?.getAttribute('title'),
          '关系定位：特别长特别长的关系定位用于测试悬停完整提示（点击修改）'
        );

        // 3. P0 #1：专注看立绘切至无立绘角色，自动退出 portrait-focus 并复位眼睛按钮
        togglePortraitFocus();
        assert.equal(card.classList.contains('portrait-focus'), true);
        assert.equal(eyeBtn.getAttribute('aria-pressed'), 'true');
        state.currentActiveChar = '无立绘角色';
        await renderCharDetail('无立绘角色', roleNone);
        assert.equal(card.classList.contains('portrait-focus'), false);
        assert.equal(eyeBtn.getAttribute('aria-pressed'), 'false');
        assert.equal(card.classList.contains('char-has-portrait'), false);
        await tick(340);

        // 4. P1 #3a：折叠态清空角色先走清理分支，不残留旧舞台与旧图
        state.currentActiveChar = '守岸人';
        await renderCharDetail('守岸人', roleA);
        await tick(25);
        assert.equal(card.classList.contains('char-has-portrait'), true);
        card.classList.remove('expanded');
        state.currentActiveChar = null;
        syncPortraitActive();
        assert.equal(card.classList.contains('char-has-portrait'), false);
        assert.equal(card.classList.contains('portrait-active'), false);
        assert.equal(eyeBtn.classList.contains('portrait-blur-box'), false);
        await tick(340);
        assert.equal(layer.style.backgroundImage, 'none');

        // 5. portrait-pool-edges.js：lastFadeKey 去重、layerW < 60 保护、rawH < 60 回退 state.viewportHeight 与 > 1px 门控
        disposePortraitCache();
        fadeWriteCount = 0;
        layerRect = { width: 500, height: 400 };
        updatePortraitEdges('https://example.test/portrait-r8.webp');
        await tick(70);
        assert.equal(layer.style.getPropertyValue('--fade-end-left'), '30.0%');
        const writesAfterInit = fadeWriteCount;
        calcPortraitEdges();
        assert.equal(fadeWriteCount, writesAfterInit, '相同尺寸应命中 lastFadeKey 去重不再重复写入');

        layerRect = { width: 48, height: 400 };
        calcPortraitEdges();
        assert.equal(layer.style.getPropertyValue('--fade-end-left'), '30.0%', 'layerW < 60 应保持原值');

        state.viewportHeight = 300;
        layerRect = { width: 500, height: 20 };
        calcPortraitEdges();
        assert.equal(layer.style.getPropertyValue('--fade-end-left'), '35.0%', 'rawH < 60 应回退 state.viewportHeight');

        bindPortraitResize(disposables);
        assert.ok(roObserved.includes(layer));
        layerRect = { width: 500, height: 400 };
        roCallback?.();
        await tick(100);
        assert.equal(layer.style.getPropertyValue('--fade-end-left'), '30.0%');

        clearLayerFadeVars(layer);
        layer.style.setProperty('--fade-end-left', 'sentinel');
        layerRect = { width: 500.8, height: 400.5 };
        roCallback?.();
        await tick(100);
        assert.equal(layer.style.getPropertyValue('--fade-end-left'), 'sentinel', '宽高变化 <= 1px 应被门控跳过');

        layerRect = { width: 560, height: 400 };
        roCallback?.();
        await tick(100);
        assert.equal(layer.style.getPropertyValue('--fade-end-left'), '32.1%', '宽高变化 > 1px 应触发重算');
      } finally {
        disposables.dispose();
        assert.equal(roDisconnected, true);
        disposeCharsTab();
        disposePortraitCache();
        setShadowRoot(null);
        state.showCharPortrait = prevState.showCharPortrait;
        state.currentActiveChar = prevState.currentActiveChar;
        state.portraitFitMode = prevState.portraitFitMode;
        state.viewportHeight = prevState.viewportHeight;
      }
    }
  );
});

test('Round 8 顶栏溢出检测与设置折叠隔离：envOverflow / timeOverflow 与 syncCollapseBody inert/blur 闭环', async () => {
  await withRestoredGlobals(
    ['window', 'document', 'localStorage', 'getVariables', 'replaceVariables', 'requestAnimationFrame', 'cancelAnimationFrame'],
    async () => {
      const env = setupGlobalEnv();
      const doc = createMiniDocument(env.hostWin);
      env.hostWin.document = doc;
      globalThis.document = doc;
      env.hostWin.getComputedStyle = () => ({ paddingLeft: '12', paddingRight: '12' });
      globalThis.requestAnimationFrame = (cb) => setTimeout(cb, 0);
      globalThis.cancelAnimationFrame = (id) => clearTimeout(id);
      env.hostWin.requestAnimationFrame = globalThis.requestAnimationFrame;
      env.hostWin.cancelAnimationFrame = globalThis.cancelAnimationFrame;
      globalThis.getVariables = () => ({});
      globalThis.replaceVariables = () => {};

      const tplHtml = readV2('packages/status-bar/ui/template.html');
      const host = createDomNode('DIV', { id: 'wuwa-live-statusbar', ownerDocument: doc });
      doc.body.appendChild(host);
      const sr = host.attachShadow({ mode: 'open' });
      sr.innerHTML = tplHtml;

      const header = sr.querySelector('.tide-header');
      const rightEl = header.querySelector('.header-right');
      const envBox = sr.getElementById('head-env-chips');
      const timeBadge = sr.getElementById('head-time');
      const toggleBtn = sr.getElementById('head-env-toggle');
      header.clientWidth = 1000;
      header.scrollWidth = 1000;
      rightEl.offsetWidth = 180;

      const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
      const { state } = await import('../packages/status-bar/core/state-settings.js');
      const { renderHeader, syncHeaderLayoutMode, toggleHeaderEnv, resetHeaderDockState } = await import(
        '../packages/status-bar/ui/header-dock.js'
      );
      const { renderSettingsTab, toggleActionUi, toggleCharPortrait } = await import(
        '../packages/status-bar/ui/tab-opt-settings.js'
      );

      const prevState = {
        actionUiEnabled: state.actionUiEnabled,
        showCharPortrait: state.showCharPortrait,
        currentActiveChar: state.currentActiveChar,
        tabRenderedChars: state.tabRendered['page-chars'],
      };

      setShadowRoot(sr);
      try {
        // 1. header-dock.js：窄环境胶囊/时间文本溢出也显示展开按钮
        renderHeader({
          世界: { 所在地点: '今州城', 天气: '晴朗雾霭笼罩', 环境状态: '微风', 当前时间: '新历624年 5月1日 12:00' },
          玩家: { 贝币: 1200 },
          剧情: {},
          角色: {},
        });
        await tick(20);
        assert.equal(toggleBtn.hidden, true);

        const firstChip = envBox.querySelector('.env-chip');
        firstChip.clientWidth = 80;
        firstChip.scrollWidth = 150;
        syncHeaderLayoutMode();
        assert.equal(toggleBtn.hidden, false, 'envOverflow 应显示展开按钮');
        toggleHeaderEnv();
        assert.equal(header.classList.contains('is-env-expanded'), true);

        firstChip.clientWidth = 800;
        firstChip.scrollWidth = 800;
        toggleHeaderEnv();
        assert.equal(header.classList.contains('is-env-expanded'), false);

        const timeEditable = timeBadge.querySelector('.head-editable');
        timeEditable.clientWidth = 80;
        timeEditable.scrollWidth = 160;
        syncHeaderLayoutMode();
        assert.equal(toggleBtn.hidden, false, 'timeOverflow 应显示展开按钮');

        // 2. tab-opt-settings.js：syncCollapseBody inert + blur() 焦点隔离
        const actionBody = sr.querySelector('.action-settings-body');
        const portraitBody = sr.querySelector('.portrait-settings-body');
        const tagOpenInput = sr.getElementById('tag-open-input');
        const opacitySlider = sr.getElementById('overlay-opacity-slider');
        actionBody.getRootNode = () => sr;
        portraitBody.getRootNode = () => sr;

        let tagBlurCount = 0;
        let sliderBlurCount = 0;
        tagOpenInput.blur = () => { tagBlurCount++; if (sr.activeElement === tagOpenInput) sr.activeElement = null; };
        opacitySlider.blur = () => { sliderBlurCount++; if (sr.activeElement === opacitySlider) sr.activeElement = null; };

        state.actionUiEnabled = true;
        state.showCharPortrait = true;
        state.currentActiveChar = null;
        state.tabRendered['page-chars'] = false;
        renderSettingsTab();
        assert.equal(actionBody.inert, false);
        assert.equal(actionBody.classList.contains('collapsed'), false);
        assert.equal(actionBody.getAttribute('aria-hidden'), null);
        assert.equal(portraitBody.inert, false);

        sr.activeElement = tagOpenInput;
        toggleActionUi();
        assert.equal(tagBlurCount, 1);
        assert.equal(sr.activeElement, null);
        assert.equal(actionBody.inert, true);
        assert.equal(actionBody.classList.contains('collapsed'), true);
        assert.equal(actionBody.getAttribute('aria-hidden'), 'true');

        toggleActionUi();
        assert.equal(actionBody.inert, false);
        assert.equal(actionBody.classList.contains('collapsed'), false);
        assert.equal(actionBody.getAttribute('aria-hidden'), null);

        sr.activeElement = opacitySlider;
        toggleCharPortrait();
        assert.equal(sliderBlurCount, 1);
        assert.equal(sr.activeElement, null);
        assert.equal(portraitBody.inert, true);
        assert.equal(portraitBody.classList.contains('collapsed'), true);
        assert.equal(portraitBody.getAttribute('aria-hidden'), 'true');
      } finally {
        resetHeaderDockState();
        setShadowRoot(null);
        state.actionUiEnabled = prevState.actionUiEnabled;
        state.showCharPortrait = prevState.showCharPortrait;
        state.currentActiveChar = prevState.currentActiveChar;
        state.tabRendered['page-chars'] = prevState.tabRenderedChars;
      }
    }
  );
});

test('顶栏移除重复在场名单，空白区域可折叠，设置按钮不触发折叠', async () => {
  const env = setupGlobalEnv();
  const doc = createMiniDocument();
  env.hostWin.document = doc;

  await withRestoredGlobals(['window', 'document', 'parent'], async () => {
      globalThis.window = env.hostWin;
      globalThis.document = doc;
      globalThis.parent = env.hostWin;
      const host = createDomNode('DIV', { id: 'wuwa-live-statusbar', ownerDocument: doc });
      doc.body.appendChild(host);
      const sr = host.attachShadow({ mode: 'open' });
      const tpl = readV2('packages/status-bar/ui/template.html');
      populateNodeFromHtml(sr, tpl, doc);

      const headerEl = sr.querySelector('.tide-header');
      assert.equal(sr.getElementById('head-party'), null);
      const metaRow = sr.getElementById('head-meta-row');
      const compass = sr.querySelector('.ww-compass');
      const settingsBtn = sr.getElementById('gear-settings-btn');
      assert.ok(settingsBtn);

      const { DisposableStore } = await import('../shared/utils/dom.js');
      const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
      const { bindHeaderInteractions, clearHeaderInteractionState } = await import(
        '../packages/status-bar/core/action-handlers.js'
      );

      const store = new DisposableStore();
      setShadowRoot(sr);
      let toggleCount = 0;

      try {
        bindHeaderInteractions(store, {
          isDisposed: () => false,
          onToggleExpand: () => { toggleCount++; },
        });

        // 点击时间行空白区 → 触发展开/收起
        headerEl.dispatchEvent({ type: 'click', target: metaRow, stopPropagation() {} });
        assert.equal(toggleCount, 1);

        // 点击罗盘 → 触发展开/收起
        headerEl.dispatchEvent({ type: 'click', target: compass, stopPropagation() {} });
        assert.equal(toggleCount, 2);

        // 点击文本节点（nodeType 3，parentElement 为 compass）→ 触发展开/收起
        headerEl.dispatchEvent({
          type: 'click',
          target: { nodeType: 3, parentElement: compass },
          stopPropagation() {},
        });
        assert.equal(toggleCount, 3);

        // 点击设置按钮 → 不触发展开/收起
        headerEl.dispatchEvent({ type: 'click', target: settingsBtn, stopPropagation() {} });
        assert.equal(toggleCount, 3);
      } finally {
        clearHeaderInteractionState();
        store.dispose();
        setShadowRoot(null);
      }
    }
  );
});
