import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const V2_ROOT = path.resolve(__dirname, '..');
const readV2 = (rel) => fs.readFileSync(path.join(V2_ROOT, rel), 'utf8');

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
      if (key === 'hidden') el.hidden = true;
      else if (key === 'value') el.value = val;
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
    hidden: Boolean(opts.hidden),
    disabled: false,
    _textContent: opts.textContent || '',
    _innerHtml: '',
    clientWidth: opts.clientWidth ?? 800,
    scrollWidth: opts.scrollWidth ?? 800,
    offsetWidth: opts.offsetWidth ?? 120,
    offsetHeight: opts.offsetHeight ?? 200,
    offsetLeft: opts.offsetLeft ?? 0,
    offsetTop: opts.offsetTop ?? 0,
    ownerDocument: opts.ownerDocument || null,
    _connectedRoot: Boolean(opts._connectedRoot),
    children: [],
    parentNode: null,
    shadowRoot: null,
    dataset,
    style: {
      cssText: '',
      left: '',
      top: '',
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
    get childElementCount() {
      return node.children.length;
    },
    setAttribute(k, v) {
      const val = String(v);
      attrs.set(k, val);
      if (k === 'id') node.id = val;
      else if (k === 'class') node.className = val;
      else if (k === 'hidden') node.hidden = true;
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
      else if (k === 'hidden') node.hidden = false;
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
      for (const item of items) if (item && typeof item === 'object') node.appendChild(item);
    },
    insertBefore(child, ref) {
      if (!child) return child;
      child.remove?.();
      child.parentNode = node;
      if (!child.ownerDocument && node.ownerDocument) child.ownerDocument = node.ownerDocument;
      const idx = ref ? node.children.indexOf(ref) : -1;
      if (idx === -1) node.children.push(child);
      else node.children.splice(idx, 0, child);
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
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener: (type, fn) => listeners.get(type)?.delete(fn),
    dispatchEvent(ev) {
      const event = ev && typeof ev === 'object' ? ev : { type: String(ev) };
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
    focus() {},
    click() {
      return node.dispatchEvent({ type: 'click', bubbles: true });
    },
  };
  return node;
}

class MockCustomEvent {
  constructor(type, init = {}) {
    this.type = type;
    this.cancelable = Boolean(init.cancelable);
    this.detail = init.detail;
    this.defaultPrevented = false;
  }
  preventDefault() {
    if (this.cancelable) this.defaultPrevented = true;
  }
}

function createWinDispatcher(CustomEvtCtor = MockCustomEvent) {
  const listeners = new Map();
  const events = [];
  return {
    CustomEvent: CustomEvtCtor,
    events,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatchEvent(ev) {
      events.push(ev);
      listeners.get(ev.type)?.forEach((fn) => fn(ev));
      return !ev.defaultPrevented;
    },
  };
}

function setupTestEnv({ innerWidth = 1280, innerHeight = 800 } = {}) {
  const map = new Map();
  const storage = {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => map.set(k, String(v)),
    removeItem: (k) => map.delete(k),
  };
  const toasts = [];
  const toastr = {
    info: (m, t) => toasts.push({ level: 'info', msg: m, title: t }),
    success: (m, t) => toasts.push({ level: 'success', msg: m, title: t }),
    warning: (m, t) => toasts.push({ level: 'warning', msg: m, title: t }),
    error: (m, t) => toasts.push({ level: 'error', msg: m, title: t }),
  };

  const doc = {
    documentElement: null,
    body: null,
    createElement: (tag) => createDomNode(tag, { ownerDocument: doc }),
    getElementById: (id) => doc.documentElement.getElementById(id),
    querySelector: (sel) => doc.documentElement.querySelector(sel),
    querySelectorAll: (sel) => doc.documentElement.querySelectorAll(sel),
  };
  doc.documentElement = createDomNode('HTML', { _connectedRoot: true, ownerDocument: doc });
  doc.body = createDomNode('BODY', { id: 'body', ownerDocument: doc });
  doc.documentElement.appendChild(doc.body);

  const hostDisp = createWinDispatcher();
  const hostWin = {
    document: doc,
    localStorage: storage,
    innerWidth,
    innerHeight,
    toastr,
    CustomEvent: MockCustomEvent,
    getComputedStyle: () => ({ paddingLeft: '12', paddingRight: '12' }),
    requestAnimationFrame: () => 0,
    addEventListener: hostDisp.addEventListener,
    removeEventListener: hostDisp.removeEventListener,
    dispatchEvent: hostDisp.dispatchEvent,
  };
  doc.defaultView = hostWin;

  const curDisp = createWinDispatcher();
  const curWin = {
    parent: hostWin,
    document: doc,
    localStorage: storage,
    CustomEvent: MockCustomEvent,
    addEventListener: curDisp.addEventListener,
    removeEventListener: curDisp.removeEventListener,
    dispatchEvent: curDisp.dispatchEvent,
  };

  return { doc, hostWin, hostEvents: hostDisp.events, curWin, curEvents: curDisp.events, toasts, toastr, storage };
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

test('静态结构与规范：清理旧提示文案、三入口结构完整、零内联事件且文件 <= 450 行', () => {
  const tplHtml = readV2('packages/status-bar/ui/template.html');
  assert.equal(tplHtml.includes('📖 请使用剧情控制台控制版本与后日谈状态'), false);
  assert.match(tplHtml, /id="btn-open-plot-trail-dock"[^>]*data-action="open-plot-trail"/);
  assert.match(tplHtml, /id="btn-open-plot-trail-dock"[^>]*title="打开漂泊行迹"/);
  assert.match(tplHtml, /class="ww-quick-dot"[^>]*id="dock-plot-trail-dot"/);

  const dockCss = readV2('packages/status-bar/ui/styles/01-dock-header.css');
  assert.match(dockCss, /\.ww-quick-dot\s*\{/);
  assert.match(dockCss, /\.sb-root\.light-mode\s+\.ww-quick-dot\s*\{/);

  const panelsCss = readV2('packages/status-bar/ui/styles/02-panels-content.css');
  assert.match(panelsCss, /\.story-trail-entry\s*\{/);
  assert.match(panelsCss, /\.story-trail-primary\s*\{/);
  assert.match(panelsCss, /\.story-trail-pill\s*\{/);
  assert.match(panelsCss, /\.story-trail-badge\s*\{/);

  const floatCss =
    readV2('packages/status-bar/ui/styles/03-portrait-stage.css') +
    '\n' +
    readV2('packages/status-bar/ui/styles/05-floating-hud.css');
  assert.match(floatCss, /\[data-float-action="plot-trail"\]/);
  assert.match(floatCss, /\.ww-float-root\.is-mini[\s\S]*?\.ww-float-nav/);

  const plotEntrySrc = readV2('packages/status-bar/core/plot-entry.js');
  assert.match(plotEntrySrc, /shared\/contracts\/companion\.js/);
  assert.equal(plotEntrySrc.includes('此际我独行'), false);
  assert.equal(plotEntrySrc.includes('离火弈长生'), false);

  const statusBarDir = path.join(V2_ROOT, 'packages', 'status-bar');
  const walk = (dir, out = []) => {
    for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, ent.name);
      if (ent.isDirectory()) walk(full, out);
      else out.push(full);
    }
    return out;
  };
  for (const file of walk(statusBarDir)) {
    const rel = path.relative(V2_ROOT, file).replace(/\\/g, '/');
    const raw = fs.readFileSync(file, 'utf8');
    const lineCount = raw.split(/\r?\n/).length;
    assert.ok(lineCount <= 450, `${rel} 超出 450 行限制 (${lineCount})`);
    assert.doesNotMatch(raw, /\bon(?:click|change|input|load|error)\s*=/i, `${rel} 不得包含内联事件`);
  }
});

test('顶栏快捷「行迹」按钮、金色提醒圆点逻辑与窄屏布局切换', async () => {
  await withRestoredGlobals(['window', 'document', 'requestAnimationFrame', 'CustomEvent', 'WuWaShared'], async () => {
    const env = setupTestEnv();
    globalThis.window = env.curWin;
    globalThis.document = env.doc;
    globalThis.requestAnimationFrame = () => 0;
    globalThis.CustomEvent = MockCustomEvent;

    const tplHtml = readV2('packages/status-bar/ui/template.html');
    const host = createDomNode('DIV', { id: 'wuwa-live-statusbar', ownerDocument: env.doc });
    env.doc.body.appendChild(host);
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = tplHtml;

    const dockBtn = sr.getElementById('btn-open-plot-trail-dock');
    const dockDot = sr.getElementById('dock-plot-trail-dot');
    assert.ok(dockBtn);
    assert.ok(dockDot);
    assert.equal(dockBtn.getAttribute('data-action'), 'open-plot-trail');
    assert.equal(dockBtn.getAttribute('title'), '打开漂泊行迹');
    assert.ok(dockBtn.textContent.includes('行迹'));

    const header = sr.querySelector('.tide-header');
    const rightEl = header.querySelector('.header-right');
    const compass = header.querySelector('.ww-compass');
    compass.offsetWidth = 40;
    header.clientWidth = 960;
    header.scrollWidth = 960;
    rightEl.offsetWidth = 340;

    const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
    const { renderHeader, syncHeaderLayoutMode, resetHeaderDockState } = await import('../packages/status-bar/ui/header-dock.js');
    setShadowRoot(sr);
    try {
      // 1. 普通主线无推进建议 -> 隐藏圆点，宽屏单行
      renderHeader({
        世界: { 所在地点: '今州城 · 边庭', 当前时间: '新历624年 1月1日' },
        玩家: { 贝币: 5000 },
        剧情: { 剧情显示: 'v1.3 Part 1: 黑海岸', 是否为后日谈: false, 已完成支线: {} },
        指令: { 推进剧情: null },
        角色: {},
      });
      assert.equal(dockDot.hidden, true);
      assert.equal(dockBtn.getAttribute('data-has-notice'), '0');
      assert.equal(header.classList.contains('is-two-row'), false);

      // 2. 后日谈且存在已解锁未体验伴星 -> 显示圆点
      renderHeader({
        世界: { 所在地点: '黑海岸', 当前时间: '新历624年 1月2日' },
        玩家: { 贝币: 5000 },
        剧情: {
          剧情显示: 'v1.3 后日谈: 岸边 (已完结)',
          是否为后日谈: true,
          已完成支线: { 吟霖: true, 长离: true, 折枝: true },
        },
        指令: { 推进剧情: null },
        角色: {},
      });
      assert.equal(dockDot.hidden, false);
      assert.equal(dockBtn.getAttribute('data-has-notice'), '1');

      // 3. 后日谈但截止当前版本所有伴星均已完成 -> 隐藏圆点
      renderHeader({
        世界: { 所在地点: '今州城', 当前时间: '新历624年 1月3日' },
        玩家: { 贝币: 5000 },
        剧情: {
          剧情显示: 'v1.0 后日谈: 瑝珑 (已完结)',
          是否为后日谈: true,
          已完成支线: { 吟霖: true },
        },
        指令: { 推进剧情: false },
        角色: {},
      });
      assert.equal(dockDot.hidden, true);

      // 4. 存在 AI 推进剧情建议 -> 显示圆点
      renderHeader({
        世界: { 所在地点: '今州城', 当前时间: '新历624年 1月3日' },
        玩家: { 贝币: 5000 },
        剧情: { 剧情显示: 'v1.0 Part 1: 瑝珑', 是否为后日谈: false, 已完成支线: { 吟霖: true } },
        指令: { 推进剧情: true },
        角色: {},
      });
      assert.equal(dockDot.hidden, false);

      // 5. 窄屏宽度（含新按钮占位后 rightW+compassW+170 > availW）-> 自动切换两行不挤压场景名
      header.clientWidth = 520;
      rightEl.offsetWidth = 360;
      syncHeaderLayoutMode();
      assert.equal(header.classList.contains('is-two-row'), true);
    } finally {
      resetHeaderDockState();
      setShadowRoot(null);
    }
  });
});

test('悬浮状态条「行迹」按钮、小屏自动收起与迷你态/行动开关兼容', async () => {
  await withRestoredGlobals(['window', 'document', 'localStorage', 'CustomEvent'], async () => {
    const env = setupTestEnv({ innerWidth: 390, innerHeight: 844 });
    globalThis.window = env.curWin;
    globalThis.document = env.doc;
    globalThis.localStorage = env.storage;
    globalThis.CustomEvent = MockCustomEvent;

    const { state } = await import('../packages/status-bar/core/state-settings.js');
    const { createFloatingHud } = await import('../packages/status-bar/ui/floating-hud.js');
    const prevActionUi = state.actionUiEnabled;
    const prevDarkMode = state.isDarkMode;
    const prevFloatOpen = state.isFloatHudOpen;

    let openCalls = [];
    let returnOk = true;
    const hud = createFloatingHud({
      cssText: '',
      getStateData: () => ({ 世界: { 所在地点: '拉古那城', 当前时间: '12:00' }, 玩家: { 贝币: 100 }, 剧情: {} }),
      onOpenPlotTrail: (view) => {
        openCalls.push(view);
        return returnOk;
      },
    });

    try {
      state.actionUiEnabled = true;
      state.isDarkMode = false;
      assert.equal(hud.open(), true);

      const panel = env.doc.body.querySelector('#wuwa-statusbar-float');
      assert.ok(panel);
      const sr = panel.shadowRoot;
      const plotBtn = sr.querySelector('[data-float-action="plot-trail"]');
      assert.ok(plotBtn);
      assert.equal(plotBtn.textContent, '行迹');
      assert.ok(sr.getElementById('ww-float-root').classList.contains('light-mode'));

      // 关闭行动按钮后，行迹按钮与飞讯仍保持稳定存在
      state.actionUiEnabled = false;
      hud.update({ 世界: { 所在地点: '拉古那城', 当前时间: '12:00' }, 玩家: { 贝币: 100 }, 剧情: {} });
      assert.equal(sr.querySelectorAll('.ww-float-nav button').length, 5);
      state.actionUiEnabled = true;
      hud.update({ 世界: { 所在地点: '拉古那城', 当前时间: '12:00' }, 玩家: { 贝币: 100 }, 剧情: {} });
      assert.equal(sr.querySelectorAll('.ww-float-nav button').length, 6);

      // 迷你胶囊切换正常
      const foldBtn = sr.getElementById('ww-float-fold');
      foldBtn.click();
      assert.equal(sr.getElementById('ww-float-root').classList.contains('is-mini'), true);
      foldBtn.click();
      assert.equal(sr.getElementById('ww-float-root').classList.contains('is-mini'), false);

      // 脚本未就绪时（returnOk = false）保留悬浮窗并提示
      returnOk = false;
      plotBtn.click();
      assert.deepEqual(openCalls, ['current']);
      assert.equal(hud.isOpen(), true);
      assert.equal(sr.getElementById('ww-float-msg').textContent, '漂泊行迹脚本未就绪。');

      // 脚本就绪且小屏（390px <= 560px）时点击行迹唤起并自动收起防遮挡
      returnOk = true;
      plotBtn.click();
      assert.deepEqual(openCalls, ['current', 'current']);
      assert.equal(hud.isOpen(), false);
    } finally {
      hud.destroy();
      state.actionUiEnabled = prevActionUi;
      state.isDarkMode = prevDarkMode;
      state.isFloatHudOpen = prevFloatOpen;
    }
  });
});

test('剧情页主入口卡片渲染、伴星计数、原有区块保留与全链路事件委托/降级提示', async () => {
  await withRestoredGlobals(['window', 'document', 'CustomEvent', 'WuWaShared'], async () => {
    const env = setupTestEnv();
    globalThis.window = env.curWin;
    globalThis.document = env.doc;
    globalThis.CustomEvent = MockCustomEvent;

    const tplHtml = readV2('packages/status-bar/ui/template.html');
    const host = createDomNode('DIV', { id: 'wuwa-live-statusbar', ownerDocument: env.doc });
    env.doc.body.appendChild(host);
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = tplHtml;

    const { BUILTIN_COMPANIONS } = await import('../shared/contracts/companion.js');
    const { DisposableStore } = await import('../shared/utils/dom.js');
    const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
    const { renderStoryTab } = await import('../packages/status-bar/ui/tab-user-story.js');
    const { createActionDelegates } = await import('../packages/status-bar/core/action-handlers.js');
    const { dispatchOpenPlotTrail } = await import('../packages/status-bar/core/plot-entry.js');

    setShadowRoot(sr);
    const store = new DisposableStore();
    try {
      const delegates = createActionDelegates({ switchTab: () => {}, openSettings: () => {}, toggleFloatHud: () => {}, syncHostVisualFlags: () => {} });
      store.delegateActions(sr.getElementById('sb-root'), 'click', delegates.click);

      // 1. v1.3 主线状态（1.3 主线未完结，安可与椿需进入 1.3 后日谈后解锁，当前仅折枝 1 篇已解锁待体验）
      renderStoryTab({
        剧情: {
          剧情显示: 'v1.3 Part 2: 岸边',
          是否为后日谈: false,
          当前长期目标: '探索黑海岸',
          章节终止条件: '前往泰缇斯核心',
          已完成支线: { 吟霖: true, 长离: true },
          主线进度: {
            当前事件: '抵达群岛',
            当前节点: '海岸线',
            下一节点: '中枢',
            已完成事件: '乘船',
            已完成节点: '港口',
          },
          事件: { 抵达黑海岸: '事件状态[进行中] | 与守岸人汇合' },
          分歧: {},
          约定: {},
          剧情触发器: [],
          伏笔: [],
        },
      });

      const pageStory = sr.getElementById('page-story');
      assert.equal(pageStory.querySelector('.story-trail-phase')?.textContent, 'v1.3 · 主线');
      assert.equal(
        pageStory.querySelector('.story-trail-stat')?.textContent,
        `已完成支线 2/${BUILTIN_COMPANIONS.length} · 待体验 1`
      );
      assert.equal(pageStory.querySelector('#btn-open-plot-companions .story-trail-badge')?.textContent, '1');
      assert.equal(pageStory.querySelector('#btn-open-plot-companions span')?.textContent, '支线');
      // 保留原有剧情字段与区块
      assert.ok(pageStory.textContent.includes('探索黑海岸'));
      assert.ok(pageStory.textContent.includes('抵达群岛'));
      assert.ok(pageStory.textContent.includes('前往泰缇斯核心'));
      assert.ok(pageStory.textContent.includes('重要事件 (1)'));

      // 2. 伴星进行中状态
      renderStoryTab({
        剧情: {
          剧情显示: 'v1.0 Part 1: 吟霖伴星',
          是否为后日谈: false,
          当前支线: '吟霖',
          已完成支线: { 吟霖: false },
          主线进度: {},
        },
        _storyState: { _anchorVer: '1.0', activeCompanion: { character: '吟霖', returnMain: { _anchorVer: '1.0' } } },
      });
      assert.equal(pageStory.querySelector('.story-trail-phase')?.textContent, '支线 · 吟霖');

      // 3. 绑定 hostWin 消费 wuwa:plot-open：验证三个按钮分别派发 current / atlas / companions
      const received = [];
      const hostListener = (ev) => {
        received.push({ target: 'host', view: ev.detail?.view, cancelable: ev.cancelable });
        ev.preventDefault();
      };
      env.hostWin.addEventListener('wuwa:plot-open', hostListener);

      sr.getElementById('btn-open-plot-trail-dock').click();
      sr.getElementById('btn-open-plot-trail').click();
      sr.getElementById('btn-open-plot-atlas').click();
      sr.getElementById('btn-open-plot-companions').click();

      assert.deepEqual(
        received.map((r) => r.view),
        ['current', 'current', 'atlas', 'companions']
      );
      assert.ok(received.every((r) => r.cancelable === true));
      assert.equal(env.curEvents.length, 0);
      assert.equal(env.toasts.length, 0);

      // 4. hostWin 未消费时回退当前 window
      env.hostWin.removeEventListener('wuwa:plot-open', hostListener);
      const curListener = (ev) => {
        received.push({ target: 'window', view: ev.detail?.view });
        ev.preventDefault();
      };
      env.curWin.addEventListener('wuwa:plot-open', curListener);
      assert.equal(dispatchOpenPlotTrail('atlas'), true);
      assert.deepEqual(received[received.length - 1], { target: 'window', view: 'atlas' });
      assert.equal(env.toasts.length, 0);

      // 5. 两者都未消费时优雅降级轻提示
      env.curWin.removeEventListener('wuwa:plot-open', curListener);
      assert.equal(dispatchOpenPlotTrail('companions'), false);
      assert.deepEqual(env.toasts, [{ level: 'warning', msg: '漂泊行迹脚本未就绪', title: undefined }]);
    } finally {
      store.dispose();
      setShadowRoot(null);
    }
  });
});

test('状态栏剧情入口与剧情页兼容新键 已完成支线/当前支线 及老档回退 已完成伴星/当前伴星', async () => {
  await withRestoredGlobals(['window', 'document', 'CustomEvent', 'WuWaShared'], async () => {
    const env = setupTestEnv();
    globalThis.window = env.curWin;
    globalThis.document = env.doc;
    globalThis.CustomEvent = MockCustomEvent;

    const tplHtml = readV2('packages/status-bar/ui/template.html');
    const host = createDomNode('DIV', { id: 'wuwa-live-statusbar', ownerDocument: env.doc });
    env.doc.body.appendChild(host);
    const sr = host.attachShadow({ mode: 'open' });
    sr.innerHTML = tplHtml;

    const { BUILTIN_COMPANIONS } = await import('../shared/contracts/companion.js');
    const { setShadowRoot } = await import('../packages/status-bar/core/dom-scope.js');
    const { getPlotTrailEntrySummary } = await import('../packages/status-bar/core/plot-entry.js');
    const { renderStoryTab } = await import('../packages/status-bar/ui/tab-user-story.js');
    const { renderHeader, resetHeaderDockState } = await import('../packages/status-bar/ui/header-dock.js');

    setShadowRoot(sr);
    try {
      // 1. 新键 已完成支线 / 当前支线
      const newSummary = getPlotTrailEntrySummary({
        剧情: {
          剧情显示: 'v1.3 后日谈: 岸边 (已完结)',
          是否为后日谈: true,
          已完成支线: { 吟霖: true, 长离: true, 折枝: true },
          当前支线: null,
        },
      });
      assert.equal(newSummary.completedCount, 3);
      assert.equal(newSummary.unlockedPendingCount, 2); // 安可 + 椿
      assert.equal(newSummary.showDockDot, true);

      // 2. 老档回退 已完成伴星 / 当前伴星（仅旧键）
      const legacySummary = getPlotTrailEntrySummary({
        剧情: {
          剧情显示: 'v1.3 后日谈: 岸边 (已完结)',
          是否为后日谈: true,
          已完成伴星: { 吟霖: true, 长离: true, 折枝: true },
          当前伴星: null,
        },
      });
      assert.equal(legacySummary.completedCount, 3);
      assert.equal(legacySummary.unlockedPendingCount, 2);
      assert.equal(legacySummary.showDockDot, true);

      // 3. 老档支线进行中（仅 当前伴星 / 已完成伴星，无 _storyState.activeCompanion）
      const legacyActive = {
        世界: { 所在地点: '今州城', 当前时间: '新历624年 1月4日' },
        玩家: { 贝币: 5000 },
        剧情: {
          剧情显示: 'v1.0 Part 4: 吟霖伴星',
          是否为后日谈: false,
          当前伴星: '吟霖',
          已完成伴星: { 长离: true },
          主线进度: {},
        },
        指令: {},
        角色: {},
      };
      renderHeader(legacyActive);
      renderStoryTab(legacyActive);
      const pageStory = sr.getElementById('page-story');
      assert.equal(pageStory.querySelector('.story-trail-phase')?.textContent, '支线 · 吟霖');
      assert.equal(
        pageStory.querySelector('.story-trail-stat')?.textContent,
        `已完成支线 1/${BUILTIN_COMPANIONS.length}`
      );
      assert.equal(sr.getElementById('btn-open-plot-trail-dock').getAttribute('data-has-notice'), '0');
      // 4. 混合态 { 已完成支线: {}, 已完成伴星: { 吟霖: true, 长离: true } } 不被空 {} 遮蔽
      const mixedEmptyNew = {
        剧情: {
          剧情显示: 'v1.3 后日谈: 岸边 (已完结)',
          是否为后日谈: true,
          已完成支线: {},
          已完成伴星: { 吟霖: true, 长离: true },
          当前支线: null,
          主线进度: {},
        },
      };
      const mixedSummary = getPlotTrailEntrySummary(mixedEmptyNew);
      assert.equal(mixedSummary.completedCount, 2);
      assert.equal(mixedSummary.unlockedPendingCount, 3); // 折枝 + 安可 + 椿
      assert.equal(mixedSummary.showDockDot, true);

      renderStoryTab(mixedEmptyNew);
      assert.equal(
        pageStory.querySelector('.story-trail-stat')?.textContent,
        `已完成支线 2/${BUILTIN_COMPANIONS.length} · 待体验 3`
      );
    } finally {
      resetHeaderDockState();
      setShadowRoot(null);
    }
  });
});
