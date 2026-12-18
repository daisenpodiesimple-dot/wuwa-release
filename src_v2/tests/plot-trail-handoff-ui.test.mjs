import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.css')) {
      const cssText = fs.readFileSync(fileURLToPath(url), 'utf8');
      return { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(cssText)};` };
    }
    return nextLoad(url, context);
  },
});

import { ALLOWED_GLOBAL_KEYS } from '../shared/contracts/registry.js';
import { buildPreviewHostHtml, buildPreviewScenarios, buildPreviewStoryPartEntries, buildPreviewSummaryEntries } from '../tools/plot-preview-mocks.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const V2_ROOT = path.resolve(__dirname, '..');
const REPO_ROOT = path.resolve(V2_ROOT, '..');
const readV2 = (rel) => fs.readFileSync(path.join(V2_ROOT, rel), 'utf8');
const tick = (ms = 25) => new Promise((r) => setTimeout(r, ms));

const VOID_HTML_TAGS = new Set(['BR', 'HR', 'IMG', 'INPUT', 'LINK', 'META']);
const BUBBLING_EVENTS = new Set(['click', 'input', 'change', 'keydown', 'keyup', 'cancel']);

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
    if (parts.includes('>')) {
      const segs = rawPart.trim().split(/\s*>\s*/).filter(Boolean);
      if (!matchesCompound(node, segs[segs.length - 1])) continue;
      let cur = node.parentNode;
      let ok = true;
      for (let i = segs.length - 2; i >= 0; i--) {
        if (!cur || !matchesCompound(cur, segs[i])) { ok = false; break; }
        cur = cur.parentNode;
      }
      if (ok) return true;
      continue;
    }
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
    type: '',
    value: '',
    checked: false,
    disabled: false,
    hidden: false,
    open: false,
    rows: 4,
    scrollLeft: 0,
    scrollTop: 0,
    clientWidth: 800,
    scrollWidth: 800,
    clientHeight: 600,
    scrollHeight: 600,
    offsetWidth: 120,
    offsetHeight: 80,
    options: [],
    selectedIndex: 0,
    _textContent: opts.textContent || '',
    ownerDocument: opts.ownerDocument || null,
    _connectedRoot: Boolean(opts._connectedRoot),
    children: [],
    parentNode: null,
    shadowRoot: null,
    dataset,
    style: {
      cssText: '', left: '', top: '', width: '', transform: '', props,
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
      node.children = [];
    },
    get className() { return [...classes].join(' '); },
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
    get nextSibling() { return node.nextElementSibling; },
    get nextElementSibling() {
      if (!node.parentNode) return null;
      const list = node.parentNode.children;
      const idx = list.indexOf(node);
      return idx >= 0 && idx + 1 < list.length ? list[idx + 1] : null;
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
      if (k === 'type') return node.type || attrs.get(k) || null;
      if (attrs.has(k)) return attrs.get(k);
      if (k.startsWith('data-')) {
        const camel = k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase());
        if (camel in dataset) return String(dataset[camel]);
      }
      return null;
    },
    hasAttribute: (k) => node.getAttribute(k) !== null,
    removeAttribute(k) {
      attrs.delete(k);
      if (k === 'hidden') node.hidden = false;
    },
    appendChild(child) {
      if (!child || typeof child !== 'object') return child;
      child.remove?.();
      child.parentNode = node;
      if (!child.ownerDocument && node.ownerDocument) child.ownerDocument = node.ownerDocument;
      node.children.push(child);
      return child;
    },
    prepend(...items) {
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i];
        if (it && typeof it === 'object') {
          it.remove?.();
          it.parentNode = node;
          node.children.unshift(it);
        }
      }
    },
    append(...items) {
      for (const item of items) {
        if (item && typeof item === 'object') {
          if (item.nodeType === 3) node._textContent += item._textContent || '';
          else node.appendChild(item);
        }
      }
    },
    insertBefore(child, ref) {
      if (!child) return child;
      child.remove?.();
      child.parentNode = node;
      const idx = ref ? node.children.indexOf(ref) : -1;
      if (idx === -1) node.children.push(child);
      else node.children.splice(idx, 0, child);
      return child;
    },
    replaceChildren(...items) {
      for (const ch of [...node.children]) ch.parentNode = null;
      node.children = [];
      node._textContent = '';
      node.append(...items);
    },
    remove() {
      if (!node.parentNode) return;
      const list = node.parentNode.children;
      const idx = list.indexOf(node);
      if (idx >= 0) list.splice(idx, 1);
      node.parentNode = null;
    },
    add(opt) {
      node.options.push(opt);
      if (node.options.length === 1) {
        node.selectedIndex = 0;
        node.value = opt.value;
      }
    },
    attachShadow() {
      const sr = createDomNode('#SHADOW-ROOT', { nodeType: 11, _connectedRoot: true, ownerDocument: node.ownerDocument });
      sr.host = node;
      sr.activeElement = null;
      node.shadowRoot = sr;
      return sr;
    },
    showModal() { node.open = true; },
    close() { node.open = false; },
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 320, height: 180, right: 320, bottom: 180 }),
    scrollTo({ left = 0, top = 0 } = {}) { node.scrollLeft = left; node.scrollTop = top; },
    scrollBy({ left = 0, top = 0 } = {}) { node.scrollLeft += left; node.scrollTop += top; },
    scrollIntoView() {},
    select() {},
    focus() {
      if (node.ownerDocument) node.ownerDocument.activeElement = node;
    },
    setSelectionRange() {},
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
      if (typeof event.stopImmediatePropagation !== 'function') event.stopImmediatePropagation = () => { event._stopped = true; event._immStopped = true; };
      const shouldBubble = event.bubbles !== undefined ? Boolean(event.bubbles) : BUBBLING_EVENTS.has(event.type);
      let cur = node;
      while (cur) {
        event.currentTarget = cur;
        for (const fn of [...(cur._listeners?.get(event.type) || [])]) {
          fn(event);
          if (event._immStopped) break;
        }
        if (!shouldBubble || event._stopped) break;
        cur = cur.parentNode;
      }
      return !event.defaultPrevented;
    },
    _listeners: listeners,
    contains(target) {
      let cur = target;
      while (cur) { if (cur === node) return true; cur = cur.parentNode; }
      return false;
    },
    closest(sel) {
      let cur = node;
      while (cur) { if (cur.nodeType === 1 && matchesSelector(cur, sel)) return cur; cur = cur.parentNode; }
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
    querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
    click() { return node.dispatchEvent({ type: 'click', bubbles: true }); },
  };
  return node;
}

function setupUiEnv() {
  const storageMap = new Map();
  const storage = {
    getItem: (k) => (storageMap.has(k) ? storageMap.get(k) : null),
    setItem: (k, v) => storageMap.set(k, String(v)),
    removeItem: (k) => storageMap.delete(k),
    clear: () => storageMap.clear(),
  };
  const winListeners = new Map();
  const toasts = [];
  const copied = [];
  const doc = {
    documentElement: null,
    body: null,
    activeElement: null,
    defaultView: null,
    createElement: (tag) => createDomNode(tag, { ownerDocument: doc }),
    createElementNS: (_ns, tag) => createDomNode(tag, { ownerDocument: doc }),
    createTextNode: (txt) => ({ nodeType: 3, _textContent: String(txt ?? ''), textContent: String(txt ?? '') }),
    querySelector: (sel) => doc.documentElement.querySelector(sel),
    querySelectorAll: (sel) => doc.documentElement.querySelectorAll(sel),
    execCommand: () => false,
  };
  doc.documentElement = createDomNode('HTML', { _connectedRoot: true, ownerDocument: doc });
  doc.body = createDomNode('BODY', { id: 'body', ownerDocument: doc });
  doc.documentElement.appendChild(doc.body);

  const hostWin = {
    document: doc,
    localStorage: storage,
    navigator: { clipboard: { writeText: async (txt) => { copied.push(txt); } } },
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    requestAnimationFrame: () => 0,
    cancelAnimationFrame: () => {},
    toastr: {
      info: (m) => toasts.push({ level: 'info', m }),
      success: (m) => toasts.push({ level: 'success', m }),
      warning: (m) => toasts.push({ level: 'warning', m }),
      error: (m) => toasts.push({ level: 'error', m }),
    },
    CustomEvent: class { constructor(t, init = {}) { this.type = t; this.detail = init.detail; } },
    Event: class { constructor(t, init = {}) { this.type = t; this.bubbles = Boolean(init.bubbles); } },
    addEventListener(t, fn) {
      if (!winListeners.has(t)) winListeners.set(t, new Set());
      winListeners.get(t).add(fn);
    },
    removeEventListener: (t, fn) => winListeners.get(t)?.delete(fn),
    dispatchEvent(ev) {
      winListeners.get(ev.type)?.forEach((fn) => fn(ev));
      return true;
    },
  };
  doc.defaultView = hostWin;
  return { doc, hostWin, storage, toasts, copied };
}

function withGlobals(overrides, fn) {
  const keys = new Set(Object.keys(overrides));
  const backup = new Map();
  for (const k of keys) backup.set(k, Object.hasOwn(globalThis, k) ? globalThis[k] : undefined);
  Object.assign(globalThis, overrides);
  const restore = () => {
    for (const [k, v] of backup.entries()) {
      if (v === undefined) delete globalThis[k];
      else globalThis[k] = v;
    }
  };
  try {
    const res = fn();
    return res && typeof res.then === 'function' ? res.finally(restore) : (restore(), res);
  } catch (err) {
    restore();
    throw err;
  }
}

test('静态结构与规范：Dev B 全文件 <= 450 行、零内联事件、双缓冲/指令舱/聚光灯样式完整', () => {
  const devBFiles = [
    'packages/plot-logic/ui/bg-stage-controller.js',
    'packages/plot-logic/ui/command-dock.js',
    'packages/plot-logic/ui/spotlight-tour.js',
    'packages/plot-logic/ui/tour-search-ui.js',
    'packages/plot-logic/ui/jump-handoff-dialog.js',
    'packages/plot-logic/ui/confirm-dialog.js',
    'packages/plot-logic/ui/trail-actions.js',
    'packages/plot-logic/ui/trail-chrome.js',
    'packages/plot-logic/ui/trail-delegates.js',
    'packages/plot-logic/ui/plot-trail-shell.js',
    'packages/plot-logic/ui/styles/00-chrome-layers.css',
    'packages/plot-logic/ui/styles/04-dialogs-mobile.css',
    'packages/plot-logic/ui/styles/06-chrome-command-tour.css',
    'tools/plot-preview-mocks.mjs',
    'tools/build-plot-preview.mjs',
  ];
  for (const rel of devBFiles) {
    const src = readV2(rel);
    const lines = src.split(/\r?\n/).length;
    assert.ok(lines <= 450, `${rel} 超出 450 行 (${lines})`);
    assert.doesNotMatch(src, /\bon(?:click|change|input|load|error)\s*=/i, `${rel} 严禁内联事件`);
  }

  const chromeCss = readV2('packages/plot-logic/ui/styles/00-chrome-layers.css');
  assert.match(chromeCss, /\.notice-wb-inline\b/);
  assert.match(chromeCss, /\.notice-dismiss-btn\s*\{[^}]*min-width:\s*44px[^}]*min-height:\s*44px/);

  const tourCss = readV2('packages/plot-logic/ui/styles/06-chrome-command-tour.css');
  assert.match(tourCss, /@media\s*\(max-width:\s*560px\)\s*and\s*\(min-height:\s*501px\)/);
  assert.match(tourCss, /grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(tourCss, /\.status-toast\s*\{[^}]*bottom:\s*calc\(74px\s*\+\s*env\(safe-area-inset-bottom\)\)[^}]*z-index:\s*25[^}]*pointer-events:\s*none/);
  assert.match(tourCss, /@media\s*\(max-height:\s*500px\)[\s\S]*flex-wrap:\s*nowrap/);
  assert.match(tourCss, /@media\s*\(max-height:\s*500px\)[\s\S]*\.status-toast\s*\{[^}]*top:\s*auto[^}]*bottom:\s*54px/);
  for (const cls of ['.bg-stage', '.bg-buffer', '.bg-scrim', '.view-tabs', 'footer.trail-dock', '.dock-primary-cta', '.dock-more-popover', '.dock-region-beacon', '.guide-layer', '.tour-mask-svg', '.tour-blocker', '.tour-spotlight-ring']) {
    assert.ok(tourCss.includes(cls), `06-chrome-command-tour.css 缺少样式 ${cls}`);
  }

  const dialogCss = readV2('packages/plot-logic/ui/styles/04-dialogs-mobile.css');
  for (const cls of ['.jump-wb-sync-box', '.jump-handoff-dialog', '.handoff-wb-status', '.handoff-textarea', '.handoff-actions']) {
    assert.ok(dialogCss.includes(cls), `缺少样式 ${cls}`);
  }
});

test('骨架 DOM 与跳转弹窗动态计算跳过版本、文案平实且无技术黑话', async () => {
  const env = setupUiEnv();
  await withGlobals({
    window: env.hostWin,
    document: env.doc,
    localStorage: env.storage,
    Option: class { constructor(text = '', value = '') { this.text = text; this.value = value; } },
  }, async () => {
    const { buildSkeletonDom } = await import('../packages/plot-logic/ui/trail-delegates.js');
    const { openJumpModalDialog } = await import('../packages/plot-logic/ui/confirm-dialog.js');
    const { getStoryMap } = await import('../packages/plot-logic/data/story-db.js');

    const root = createDomNode('DIV', { ownerDocument: env.doc }).attachShadow();
    const skel = buildSkeletonDom(env.doc, true, 'minimal');
    root.append(skel);
    assert.equal(skel.dataset.displayMode, 'minimal');
    assert.ok(skel.querySelector('.bg-stage .bg-buffer-a.is-active'));
    assert.ok(skel.querySelector('.bg-stage .bg-buffer-b'));
    assert.ok(skel.querySelector('.layers .bg-scrim'));
    assert.ok(skel.querySelector('.view-tabs [data-action="nav-back"]'));
    assert.ok(skel.querySelector('.view-tabs [data-action="open-region-map"]'));
    assert.ok(skel.querySelector('.view-tabs [data-action="open-companions"]'));
    assert.ok(skel.querySelector('.tools-nav [data-action="toggle-display-mode"] .btn-label-full'));
    assert.ok(skel.querySelector('.tools-nav [data-action="toggle-display-mode"] .btn-label-short'));
    assert.ok(skel.querySelector('.tools-util [data-action="toggle-search"]'));
    assert.ok(skel.querySelector('.tools-util [data-action="open-help-guide"]'));
    assert.ok(skel.querySelector('footer.trail-dock'));
    assert.equal(skel.querySelector('footer.bottom-bar'), null);
    const searchIcon = skel.querySelector('.tools-util [data-action="toggle-search"] svg.icon-search');
    assert.ok(searchIcon);
    assert.equal(searchIcon.getAttribute('stroke'), 'currentColor');
    assert.equal(searchIcon.getAttribute('aria-hidden'), 'true');
    const themeBtn = skel.querySelector('.tools-util [data-action="toggle-theme"]');
    assert.ok(themeBtn.querySelector('svg.icon-sun'));
    assert.ok(themeBtn.querySelector('svg.icon-moon'));
    assert.equal(themeBtn.querySelector('svg.icon-sun').hasAttribute('hidden'), false);
    assert.equal(themeBtn.querySelector('svg.icon-moon').hasAttribute('hidden'), true);
    assert.equal(skel.querySelector('.search-drawer').parentNode, skel);
    assert.equal(skel.querySelector('.guide-layer').parentNode, skel);

    const storyMap = getStoryMap();
    const results = [];
    openJumpModalDialog(root, {
      storyMap,
      currentVerIdx: 0,
      currentPartIdx: 0,
      currentIsPS: false,
      currentVersion: '1.0',
      getScenesForChapter: () => ['开端场景'],
      onConfirmJump: (choice, meta) => results.push({ choice, meta }),
    });

    const dlg = root.querySelector('dialog.advance-confirm');
    const syncBox = dlg.querySelector('.jump-wb-sync-box');
    const syncInput = syncBox.querySelector('input[type="checkbox"]');
    assert.equal(syncBox.hidden, true);

    // 切换目标至 v2.0 P1 -> 显示跳过 v1.0 ~ v1.3 勾选框且默认勾选
    const v20Btn = dlg.querySelector('.jump-part-btn[data-v="4"][data-p="0"]');
    assert.ok(v20Btn);
    v20Btn.click();
    assert.equal(syncBox.hidden, false);
    assert.equal(syncInput.checked, true);
    assert.ok(syncBox.textContent.includes('自动临时载入跳过章节的剧情梗概'));
    assert.ok(syncBox.textContent.includes('v1.0 ~ v1.3'));
    for (const banned of ['蓝灯', 'constant', 'selective', 'MVU', 'Token']) {
      assert.equal(syncBox.textContent.includes(banned), false);
    }

      // 切回 v1.0 P1 后日谈(未勾后日谈时) -> 无跳过版本；勾选后日谈 -> 同版直跳后日谈含 v1.0
      const v10Btn = dlg.querySelector('.jump-part-btn[data-v="0"][data-p="0"]');
      v10Btn.click();
      assert.equal(syncBox.hidden, true);
      const psCheck = dlg.querySelector('input[type="checkbox"]');
      psCheck.checked = true;
      psCheck.dispatchEvent({ type: 'change', bubbles: true });
      assert.equal(syncBox.hidden, false);
      assert.ok(syncBox.textContent.includes('v1.0'));
      psCheck.checked = false;
      psCheck.dispatchEvent({ type: 'change', bubbles: true });
      v20Btn.click();
      psCheck.checked = true;
      psCheck.dispatchEvent({ type: 'change', bubbles: true });
      assert.equal(syncBox.hidden, false);
      assert.ok(syncBox.textContent.includes('v1.0 ~ v2.0'));

    // 取消勾选进入后日谈，再确认跳转
    psCheck.checked = false;
    psCheck.dispatchEvent({ type: 'change', bubbles: true });
    assert.ok(syncBox.textContent.includes('v1.0 ~ v1.3'));
    dlg.querySelector('.confirm-buttons .primary-btn').click();
    assert.equal(results.length, 1);
    assert.equal(results[0].meta.syncSkippedSummaries, true);
    assert.deepEqual(results[0].meta.skippedVersions, ['1.0', '1.1', '1.2', '1.3']);
  });
});

test('跳转闭环全链路：0楼拦截不开灯 / 跳转激活临时梗概 / 一键填入 #send_textarea 并聚焦 / 通知条手动恢复', async () => {
  const env = setupUiEnv();
  let mockDepth = 0;
  let mockMvu = {
    stat_data: {
      玩家: { 性别: '女' },
      世界: { 当前时间: '新历624年', 当前地点: '云陵谷' },
      角色: {},
      剧情: {
        是否为后日谈: false, 已完成支线: {},
        主线进度: { 当前事件: '苏醒', 当前节点: '初遇', 下一节点: '进城', 已完成事件: '无', 已完成节点: '无' },
      },
      指令: {},
      _storyState: { _schemaVer: 3, _companionMigrated: true, majorVerIdx: 0, partIdx: 0, isPostScript: false, activeCompanion: null },
    },
  };
  let wbState = { active: false, uids: [], names: [], versions: [], armedAtDepth: 0, expireAtDepth: 0, sourceLabel: '' };
  let activateCalls = 0;
  let clearCalls = 0;

  const mockWbCtrl = {
    async activateTempJumpSummaries(payload, opts = {}) {
      activateCalls++;
      const versions = Array.isArray(payload) ? payload : (payload?.versions || []);
      const parts = Array.isArray(payload) ? [] : (payload?.parts || []);
      const uids = [...versions.map((_, i) => 100 + i), ...parts.map((_, i) => 200 + i)];
      const names = [...versions.map((v) => `🎬️${v}：剧情梗概`), ...parts.map((p) => `✍️v${p.version} P${p.partNum}`)];
      wbState = {
        active: uids.length > 0,
        uids,
        names,
        versions: [...versions],
        armedAtDepth: mockDepth,
        expireAtDepth: mockDepth + 2,
        sourceLabel: opts.sourceLabel || '',
      };
      env.hostWin.dispatchEvent(new env.hostWin.CustomEvent('wuwa:wb-temp-summaries-changed', { detail: wbState }));
      return { ok: true, activatedCount: wbState.uids.length, activatedNames: wbState.names, versions: wbState.versions };
    },
    async clearTempJumpSummaries() {
      clearCalls++;
      const restoredCount = wbState.uids.length;
      wbState = { active: false, uids: [], names: [], versions: [], armedAtDepth: 0, expireAtDepth: 0, sourceLabel: '' };
      env.hostWin.dispatchEvent(new env.hostWin.CustomEvent('wuwa:wb-temp-summaries-changed', { detail: wbState }));
      return { ok: true, restoredCount };
    },
    getTempJumpSummaryState: () => ({ ...wbState }),
  };

  await withGlobals({
    window: env.hostWin,
    document: env.doc,
    localStorage: env.storage,
    Option: class { constructor(text = '', value = '') { this.text = text; this.value = value; } },
    Event: env.hostWin.Event,
    CustomEvent: env.hostWin.CustomEvent,
    toastr: env.hostWin.toastr,
    getLastMessageId: () => mockDepth,
    Mvu: {
      events: { VARIABLE_UPDATE_ENDED: 'MVU_VARIABLE_UPDATE_ENDED' },
      getMvuData: async () => JSON.parse(JSON.stringify(mockMvu)),
      replaceMvuData: async (next) => { mockMvu = JSON.parse(JSON.stringify(next)); },
    },
    [ALLOWED_GLOBAL_KEYS.WUWA_WB_CTRL]: mockWbCtrl,
  }, async () => {
    const { openPlotTrail, closePlotTrail, isPlotTrailVisible, refreshPlotTrailUI } = await import('../packages/plot-logic/ui/plot-trail-shell.js');
    const { setPendingAiAdvanceOffer } = await import('../packages/plot-logic/core/runtime-events.js');
    const { computeUiFingerprint } = await import('../packages/plot-logic/ui/trail-chrome.js');
    const { executeJumpWithHandoff } = await import('../packages/plot-logic/ui/trail-actions.js');
    const { getStoryMap } = await import('../packages/plot-logic/data/story-db.js');

    try {
      const openerBtn = env.doc.createElement('button');
      env.doc.body.appendChild(openerBtn);
      openerBtn.focus();

      await openPlotTrail({ view: 'region', skipTour: true });
      assert.equal(isPlotTrailVisible(), true);
      const root = env.doc.querySelector('.wuwa-plot-trail-dialog > div').shadowRoot;

      // 1. 0 楼拦截：绝不开启临时梗概、不弹 handoff 弹窗
      const zeroOk = await executeJumpWithHandoff({
        shadowRoot: root,
        commandObj: { 跳转版本_选项: { v: 4, p: 0, ps: false } },
        meta: { storyMap: getStoryMap(), skippedVersions: ['1.0', '1.1', '1.2', '1.3'], syncSkippedSummaries: true },
        ctx: { announce: () => {}, closePlotTrail },
      });
      assert.equal(zeroOk, false);
      assert.equal(activateCalls, 0);
      assert.equal(root.querySelector('.jump-handoff-dialog'), null);

      // 2. 切至 6 楼正常正向跳转 -> 激活临时梗概并弹出 handoff 弹窗
      mockDepth = 6;
      const jumpOk = await executeJumpWithHandoff({
        shadowRoot: root,
        commandObj: { 跳转版本_选项: { v: 4, p: 0, ps: false } },
        meta: {
          storyMap: getStoryMap(), fromLabel: 'v1.0 P1', toVersion: '2.0', toTitle: '致缄默以欢歌 (上)',
          toPartNum: 1, skippedVersions: ['1.0', '1.1', '1.2', '1.3'], syncSkippedSummaries: true,
        },
        ctx: {
          announce: () => {},
          closePlotTrail,
          onTempSummariesUpdated: () => refreshPlotTrailUI(mockMvu.stat_data),
          refreshFromStore: async () => { refreshPlotTrailUI(mockMvu.stat_data); },
        },
      });
      assert.equal(jumpOk, true);
      assert.equal(activateCalls, 1);

      const handoffDlg = root.querySelector('.jump-handoff-dialog');
      assert.ok(handoffDlg);
      assert.equal(handoffDlg.parentNode.classList.contains('scene'), true);
      assert.ok(handoffDlg.querySelector('.handoff-wb-status.is-active').textContent.includes('已临时开启 4 份过往剧情梗概'));
      const textarea = handoffDlg.querySelector('.handoff-textarea');
      assert.ok(textarea.value.includes('v2.0'));

      // 复制指令
      const copyBtn = handoffDlg.querySelector('[data-action="handoff-copy-text"]');
      copyBtn.click();
      await tick(5);
      assert.equal(env.copied.length, 1);
      assert.equal(copyBtn.textContent, '已复制 ✓');

      // 缺少 #send_textarea 时保持弹窗并提示
      const fillBtn = handoffDlg.querySelector('[data-action="handoff-fill-input"]');
      fillBtn.click();
      assert.equal(isPlotTrailVisible(), true);
      assert.ok(handoffDlg.querySelector('.handoff-feedback').textContent.includes('未找到酒馆输入框'));

      // 通知条显示临时梗概状态、「过渡指令」回看入口与「立即恢复」按钮，且指纹随状态稳定/变化
      const notice = root.querySelector('.notice-strip');
      assert.equal(notice.hidden, false);
      assert.ok(notice.textContent.includes('v1.0~v1.3'));
      assert.ok(notice.querySelector('[data-action="reopen-jump-handoff"]'));
      assert.ok(notice.querySelector('[data-action="clear-temp-wb-summaries"]'));
      const fpBefore = computeUiFingerprint(mockMvu.stat_data);
      assert.equal(computeUiFingerprint(mockMvu.stat_data), fpBefore);

      // 注入真实 #send_textarea -> 点击「一键填入输入框」写入、关闭手账并聚焦 #send_textarea
      const sendTextarea = env.doc.createElement('textarea');
      sendTextarea.id = 'send_textarea';
      env.doc.body.appendChild(sendTextarea);
      fillBtn.click();
      assert.equal(sendTextarea.value, textarea.value);
      assert.equal(isPlotTrailVisible(), false);
      assert.equal(env.doc.activeElement, sendTextarea);

      // 模拟误删输入框内容后重开手账 -> 点击通知条「过渡指令」可回显原过渡指令并重填
      sendTextarea.value = '';
      await openPlotTrail({ view: 'region', skipTour: true });
      const rootReopen = env.doc.querySelector('.wuwa-plot-trail-dialog > div').shadowRoot;
      const reopenBtn = rootReopen.querySelector('[data-action="reopen-jump-handoff"]');
      assert.ok(reopenBtn);
      reopenBtn.click();
      const reopenedDlg = rootReopen.querySelector('.jump-handoff-dialog');
      assert.ok(reopenedDlg);
      assert.ok(reopenedDlg.querySelector('.handoff-textarea').value.includes('v2.0'));
      reopenedDlg.querySelector('[data-action="handoff-dismiss"]').click();
      closePlotTrail();

      // 高优先级通知（AI 推进建议）与临时梗概并存时展示「过渡指令」与 .notice-wb-inline 直达按钮
      setPendingAiAdvanceOffer({ revision: 'r1', stamp: 's1', termCond: '满足推进条件', nextLabel: '下一章' });
      await openPlotTrail({ view: 'region', skipTour: true });
      const root2 = env.doc.querySelector('.wuwa-plot-trail-dialog > div').shadowRoot;
      assert.ok(root2.querySelector('.notice-wb-inline[data-action="reopen-jump-handoff"]'));
      const inlineWbBtn = root2.querySelector('.notice-wb-inline[data-action="clear-temp-wb-summaries"]');
      assert.ok(inlineWbBtn);
      inlineWbBtn.click();
      await tick(10);
      assert.equal(clearCalls, 1);
      assert.equal(wbState.active, false);
      assert.notEqual(computeUiFingerprint(mockMvu.stat_data), fpBefore);

      // 清理 AI 推进建议后，无通知时自动隐藏
      setPendingAiAdvanceOffer(null);
      refreshPlotTrailUI(mockMvu.stat_data);
      assert.equal(root2.querySelector('.notice-strip').hidden, true);
      closePlotTrail();

      // 卸载 WUWA_WB_CTRL 时跳转衔接优雅降级提示（模拟发送过渡消息推进 +2楼解除过渡锁）
      delete globalThis[ALLOWED_GLOBAL_KEYS.WUWA_WB_CTRL];
      mockDepth += 2;
      mockMvu.stat_data._trans_prompt = null;
      mockMvu.stat_data._trans_depth = null;
      await openPlotTrail({ view: 'region', skipTour: true });
      const root3 = env.doc.querySelector('.wuwa-plot-trail-dialog > div').shadowRoot;
      const prevActivate = activateCalls;
      await executeJumpWithHandoff({
        shadowRoot: root3,
        commandObj: { 跳转版本_选项: { v: 4, p: 0, ps: false } },
        meta: { storyMap: getStoryMap(), toVersion: '2.0', toTitle: '致缄默以欢歌 (上)', toPartNum: 1, skippedVersions: ['1.0'], syncSkippedSummaries: true },
        ctx: { announce: () => {}, closePlotTrail },
      });
      assert.equal(activateCalls, prevActivate);
      const fallbackDlg = root3.querySelector('.jump-handoff-dialog');
      assert.ok(fallbackDlg.querySelector('.handoff-wb-status.is-warn').textContent.includes('未检测到世界书控制插件'));
      fallbackDlg.querySelector('[data-action="handoff-dismiss"]').click();
      assert.equal(isPlotTrailVisible(), true);
    } finally {
      setPendingAiAdvanceOffer(null);
      closePlotTrail();
    }
  });
});

test('剧情控制台 ESC 与触屏右滑按详情、路线、总览逐级返回', async () => {
  const env = setupUiEnv();
  await withGlobals({ window: env.hostWin, document: env.doc, localStorage: env.storage,
    Option: class { constructor(text = '', value = '') { this.text = text; this.value = value; } },
    Event: env.hostWin.Event, CustomEvent: env.hostWin.CustomEvent, getLastMessageId: () => 1,
    Mvu: { getMvuData: async () => ({ stat_data: { 玩家: { 性别: '女' }, 世界: {}, 角色: {}, 剧情: {}, 指令: {},
      _storyState: { _schemaVer: 3, _companionMigrated: true, majorVerIdx: 0, partIdx: 0, activeCompanion: null } } }) },
  }, async () => {
    const { openPlotTrail, closePlotTrail } = await import('../packages/plot-logic/ui/plot-trail-shell.js');
    try {
      await openPlotTrail({ view: 'region', skipTour: true });
      const shell = env.doc.querySelector('.wuwa-plot-trail-dialog');
      const root = env.doc.querySelector('.wuwa-plot-trail-dialog > div').shadowRoot;
      const card = root.querySelector('.trail-dock [data-action="open-current-folio"]');
      assert.ok(card);
      card.dispatchEvent({ type: 'click', bubbles: true });
      assert.equal(root.querySelector('.folio-back').textContent, '‹ 返回路线');
      root.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });
      assert.equal(root.querySelector('.scene').dataset.page, 'map');
      assert.equal(root.querySelector('.scene').dataset.view, 'region');
      const t = (x) => ({ identifier: 1, clientX: x, clientY: 0 });
      // PC 视口（matchMedia matches: false）下触屏右滑不应触发返回
      root.dispatchEvent({ type: 'touchstart', touches: [t(0)] });
      root.dispatchEvent({ type: 'touchmove', touches: [t(100)], cancelable: true });
      root.dispatchEvent({ type: 'touchend', changedTouches: [t(100)] });
      assert.equal(root.querySelector('.scene').dataset.view, 'region');
      // 手机视口下触屏右滑正常逐级返回至总览
      env.hostWin.matchMedia = (q) => ({ matches: String(q || '').includes('max-width: 640px'), addEventListener() {}, removeEventListener() {} });
      root.dispatchEvent({ type: 'touchstart', touches: [t(0)] });
      root.dispatchEvent({ type: 'touchmove', touches: [t(100)], cancelable: true });
      root.dispatchEvent({ type: 'touchend', changedTouches: [t(100)] });
      assert.equal(root.querySelector('.scene').dataset.view, 'atlas');
      root.dispatchEvent({ type: 'keydown', key: 'Escape', repeat: true, bubbles: true });
      assert.equal(shell.isConnected, true);
      root.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });
      assert.equal(shell.isConnected, false);
    } finally { closePlotTrail(); }
  });
});

test('壳状态隔离：引导、简洁模式持久化、搜索输入框保活不被心跳重建冲刷', async () => {
  const env = setupUiEnv();
  let mockMvu = {
    stat_data: {
      玩家: { 性别: '女' },
      世界: { 当前时间: '新历624年', 当前地点: '今州城' },
      角色: {},
      剧情: { 是否为后日谈: true, 已完成支线: {}, 主线进度: {} },
      指令: {},
      _storyState: { _schemaVer: 3, _companionMigrated: true, majorVerIdx: 3, partIdx: 2, isPostScript: true, activeCompanion: null },
    },
  };
  await withGlobals({
    window: env.hostWin,
    document: env.doc,
    localStorage: env.storage,
    Event: env.hostWin.Event,
    CustomEvent: env.hostWin.CustomEvent,
    getLastMessageId: () => 16,
    Mvu: {
      events: { VARIABLE_UPDATE_ENDED: 'MVU_VARIABLE_UPDATE_ENDED' },
      getMvuData: async () => JSON.parse(JSON.stringify(mockMvu)),
      replaceMvuData: async () => {},
    },
  }, async () => {
    const { openPlotTrail, closePlotTrail, refreshPlotTrailUI } = await import('../packages/plot-logic/ui/plot-trail-shell.js');

    try {
      // 首次打开自动触发 5 步交互式聚光灯引导，点 5 次 tour-next 持久化 tourSeen
      await openPlotTrail({ view: 'atlas' });
      const root = env.doc.querySelector('.wuwa-plot-trail-dialog > div').shadowRoot;
      assert.equal(root.querySelector('.scene').dataset.view, 'region');
      assert.equal(root.querySelector('.scene').dataset.displayMode, 'full');
      assert.equal(root.querySelector('.guide-layer').hidden, false);
      for (let i = 0; i < 5; i++) root.querySelector('[data-action="tour-next"]').click();
      assert.equal(root.querySelector('.guide-layer').hidden, true);
      assert.equal(env.storage.getItem('wuwa.plotTrail.tourSeen.v1'), '1');

      // 切换简洁模式持久化并隐藏底栏翻页箭头
      root.querySelector('[data-action="toggle-display-mode"]').click();
      assert.equal(env.storage.getItem('wuwa.plotTrail.displayMode'), 'minimal');
      assert.equal(root.querySelector('.scene').dataset.displayMode, 'minimal');
      assert.equal(root.querySelector('.foot-tools').hidden, true);

      // 打开搜索抽屉并输入，后台强制触发 MVU 状态变更刷新后，.search-input DOM 节点保持同一实例与输入内容
      root.querySelector('[data-action="toggle-search"]').click();
      const inputRef = root.querySelector('.search-input');
      assert.ok(inputRef);
      inputRef.value = '守岸人';
      inputRef.dispatchEvent({ type: 'input', bubbles: true });
      assert.ok(root.querySelector('.search-results').textContent.includes('守岸人'));

      mockMvu.stat_data.世界.当前时间 = '新历624年 晚';
      refreshPlotTrailUI(mockMvu.stat_data);
      assert.equal(root.querySelector('.search-input'), inputRef);
      assert.equal(root.querySelector('.search-input').value, '守岸人');

      // Escape 关闭搜索抽屉
      inputRef.dispatchEvent({ type: 'keydown', key: 'Escape', bubbles: true });
      assert.equal(root.querySelector('.search-drawer').hidden, true);
      closePlotTrail();

      // 二次打开自动继承简洁模式且不重弹引导
      await openPlotTrail({ view: 'atlas' });
      const root2 = env.doc.querySelector('.wuwa-plot-trail-dialog > div').shadowRoot;
      assert.equal(root2.querySelector('.scene').dataset.displayMode, 'minimal');
      assert.equal(root2.querySelector('.guide-layer').hidden, true);
    } finally {
      closePlotTrail();
    }
  });
});

test('独立预览器 Mock 世界书梗概与宿主面板结构完整性', () => {
  const wbEntries = buildPreviewSummaryEntries();
  assert.ok(wbEntries.length >= 24);
  assert.ok(wbEntries.some((e) => e.name.includes('1.0')));
  assert.ok(wbEntries.some((e) => e.name.includes('3.3上')));
  assert.ok(wbEntries.some((e) => e.name.includes('3.4上🌙：[支线](简)')));
  assert.ok(wbEntries.some((e) => e.name.includes('3.8')));

  const hostHtml = buildPreviewHostHtml('console.log(1)', 'https://example.local/');
  assert.ok(hostHtml.includes('id="send_textarea"'));
  assert.ok(hostHtml.includes('id="host-send-msg"'));
  assert.ok(hostHtml.includes('id="host-clear-input"'));
  assert.ok(hostHtml.includes('id="host-wb-list"'));
  assert.ok(hostHtml.includes('data-host-plot-view="current"'));
  assert.ok(hostHtml.includes('data-host-plot-view="atlas"'));
  assert.ok(hostHtml.includes('data-host-plot-view="companions"'));
  assert.doesNotMatch(hostHtml, /\bon(?:click|change|input|load|error)\s*=/i);
});

test('P1-1 简洁模式展开保滚动、/ 键搜索、theme SVG 切换与重进兜底重构过渡指令', async () => {
  const env = setupUiEnv();
  let mockMvu = {
    stat_data: {
      玩家: { 性别: '女' },
      世界: { 当前时间: '新历624年', 当前地点: '七丘' },
      角色: {},
      剧情: { 是否为后日谈: false, 已完成支线: {}, 主线进度: {} },
      指令: {},
      _storyState: { _schemaVer: 3, _companionMigrated: true, majorVerIdx: 9, partIdx: 0, isPostScript: false, activeCompanion: null },
    },
  };
  const activeWbState = {
    active: true,
    uids: [101, 102],
    names: ['🎬️1.0🐉：但觉今州胜旧州', '🎬️1.1🐉：往岁乘霄醒惊蛰'],
    versions: ['1.0', '1.1'],
    armedAtDepth: 8,
    expireAtDepth: 10,
    sourceLabel: 'v2.4 Part 1 · 荣耀暗面 (上)',
  };

  await withGlobals({
    window: env.hostWin,
    document: env.doc,
    localStorage: env.storage,
    Event: env.hostWin.Event,
    CustomEvent: env.hostWin.CustomEvent,
    toastr: env.hostWin.toastr,
    getLastMessageId: () => 8,
    Mvu: {
      events: { VARIABLE_UPDATE_ENDED: 'MVU_VARIABLE_UPDATE_ENDED' },
      getMvuData: async () => JSON.parse(JSON.stringify(mockMvu)),
      replaceMvuData: async () => {},
    },
    [ALLOWED_GLOBAL_KEYS.WUWA_WB_CTRL]: {
      activateTempJumpSummaries: async () => ({ ok: true }),
      clearTempJumpSummaries: async () => ({ ok: true, restoredCount: 2 }),
      getTempJumpSummaryState: () => ({ ...activeWbState }),
    },
  }, async () => {
    const { openPlotTrail, closePlotTrail } = await import('../packages/plot-logic/ui/plot-trail-shell.js');
    env.storage.setItem('wuwa.plotTrail.displayMode', 'minimal');
    env.storage.setItem('wuwa.plotTrail.tourSeen.v1', '1');

    try {
      await openPlotTrail({ view: 'region', skipTour: true });
      const dlg = env.doc.querySelector('.wuwa-plot-trail-dialog');
      const root = dlg.querySelector('div').shadowRoot;

      // 1. 昼夜切换同步太阳/弯月 SVG 显隐（无文本 Emoji）
      const themeBtn = root.querySelector('[data-action="toggle-theme"]');
      assert.equal(themeBtn.querySelector('.icon-sun').hasAttribute('hidden'), false);
      assert.equal(themeBtn.querySelector('.icon-moon').hasAttribute('hidden'), true);
      themeBtn.click();
      await tick(10);
      assert.equal(themeBtn.querySelector('.icon-sun').hasAttribute('hidden'), true);
      assert.equal(themeBtn.querySelector('.icon-moon').hasAttribute('hidden'), false);

      // 2. P1-1: 简洁模式滚动到中下部展开/收起版本卡，保留 .minimal-stage.scrollTop 不弹回 0
      const minStageBefore = root.querySelector('.minimal-stage');
      assert.ok(minStageBefore);
      minStageBefore.scrollTop = 577;
      const expandBtn = root.querySelector('.min-ver-card[data-version="1.3"] [data-action="toggle-version-stack"]');
      assert.ok(expandBtn);
      expandBtn.click();
      const minStageAfterExpand = root.querySelector('.minimal-stage');
      assert.equal(minStageAfterExpand.scrollTop, 577);
      assert.ok(root.querySelector('.min-ver-card[data-version="1.3"] .min-ver-acts'));

      const collapseBtn = root.querySelector('.min-ver-card[data-version="1.3"] [data-action="toggle-version-stack"]');
      collapseBtn.click();
      assert.equal(root.querySelector('.minimal-stage').scrollTop, 577);

      // 3. 小巧思 #3 动作侧: 筛选藏起当前版本后点击 minimal-scroll-current，自动恢复全部并高亮脉冲
      root.querySelector('[data-action="filter-minimal-region"][data-region-id="jin"]').click();
      let scrolledTarget = null;
      const locateBtn = env.doc.createElement('button');
      locateBtn.dataset.action = 'minimal-scroll-current';
      root.querySelector('.minimal-stage').append(locateBtn);
      const origCreate = env.doc.createElement;
      const actCardHook = () => {
        const cards = root.querySelectorAll('.min-ver-card');
        cards.forEach((c) => {
          if (c.classList.contains('is-state-current')) {
            c.scrollIntoView = (opts) => { scrolledTarget = { ver: c.dataset.version, opts }; };
          }
        });
      };
      locateBtn.click();
      const resetCard = root.querySelector('.min-ver-card.is-state-current');
      assert.ok(resetCard, '应自动切回全部地区并找到当前版本卡片');
      assert.equal(resetCard.classList.contains('is-locate-pulse'), true);
      // 验证再点击一次可调用 scrollIntoView
      actCardHook();
      root.querySelector('.minimal-stage').append(locateBtn);
      locateBtn.click();
      assert.equal(scrolledTarget?.opts?.block, 'center');
      assert.equal(typeof origCreate, 'function');

      // 4. 小巧思 #1 刷新重进后无内存缓存场景：按 tempWbState + activeInfo 现算过渡指令并支持填入
      const sendBox = env.doc.createElement('textarea');
      sendBox.id = 'send_textarea';
      env.doc.body.appendChild(sendBox);
      root.querySelector('[data-action="reopen-jump-handoff"]').click();
      const fallbackHandoff = root.querySelector('.jump-handoff-dialog');
      assert.ok(fallbackHandoff);
      assert.ok(fallbackHandoff.querySelector('.handoff-wb-status.is-active'));
      const rebuiltCmd = fallbackHandoff.querySelector('.handoff-textarea').value;
      assert.ok(rebuiltCmd.includes('v1.0、v1.1'));

      // 模态 dialog 打开时按 / 键不应唤出搜索
      const modalSlashEv = { type: 'keydown', key: '/', bubbles: true };
      root.dispatchEvent(modalSlashEv);
      assert.equal(root.querySelector('.search-drawer').hidden, true);
      fallbackHandoff.querySelector('[data-action="handoff-dismiss"]').click();

      // 5. 小巧思 #4: 非编辑态按 / 键唤出搜索并聚焦输入框；在可编辑节点或带 Ctrl 时不拦截
      const ceDiv = env.doc.createElement('div');
      ceDiv.setAttribute('contenteditable', 'true');
      root.querySelector('.scene').append(ceDiv);
      const ceSlashEv = { type: 'keydown', key: '/', bubbles: true, composedPath: () => [ceDiv, root] };
      ceDiv.dispatchEvent(ceSlashEv);
      assert.equal(root.querySelector('.search-drawer').hidden, true);

      const ctrlSlashEv = { type: 'keydown', key: '/', ctrlKey: true, bubbles: true };
      dlg.dispatchEvent(ctrlSlashEv);
      assert.equal(root.querySelector('.search-drawer').hidden, true);

      const openSlashEv = { type: 'keydown', key: '/', bubbles: true };
      assert.equal(dlg.dispatchEvent(openSlashEv), false);
      assert.equal(root.querySelector('.search-drawer').hidden, false);
      const searchInput = root.querySelector('.search-input');
      assert.equal(env.doc.activeElement, searchInput);

      // 搜索框聚焦后按 / 正常输入，不重复拦截
      const inputSlashEv = { type: 'keydown', key: '/', bubbles: true };
      assert.equal(searchInput.dispatchEvent(inputSlashEv), true);

      // 6. 重进弹窗点一键填入，写入 #send_textarea 并关闭手账
      root.querySelector('[data-action="reopen-jump-handoff"]').click();
      root.querySelector('[data-action="handoff-fill-input"]').click();
      assert.equal(sendBox.value, rebuiltCmd);
    } finally {
      closePlotTrail();
    }
  });
});

test('Round 6 双缓冲背景控制器：Over-Fade 槽位交替、幂等短路、120ms 防抖与竞态保护', async () => {
  const env = setupUiEnv();
  let fetchCount = 0;
  const resolvers = [];
  await withGlobals({
    window: env.hostWin,
    document: env.doc,
    localStorage: env.storage,
    fetch: (url) => {
      fetchCount += 1;
      if (String(url).includes('slow_first')) {
        return new Promise((r) => resolvers.push(() => r({ ok: true, status: 200 })));
      }
      return Promise.resolve({ ok: true, status: 200 });
    },
  }, async () => {
    const { clearBgUrlCache } = await import('../shared/utils/cdn-image.js');
    const { buildSkeletonDom } = await import('../packages/plot-logic/ui/trail-delegates.js');
    const { transitionBgTo, scheduleBgTransition, disposeBgStage } = await import('../packages/plot-logic/ui/bg-stage-controller.js');
    clearBgUrlCache();

    const root = createDomNode('DIV', { ownerDocument: env.doc }).attachShadow();
    const skel = buildSkeletonDom(env.doc, true, 'full');
    root.append(skel);
    const uiState = { bgState: null };

    // 1. 首次切换 -> 槽位 b 激活，再调同一路径幂等短路不重复 fetch
    assert.equal(await transitionBgTo(root, uiState, 'JourneyArt/regions/scene_jinzhou.webp', { hostWin: env.hostWin, isReducedMotion: () => true }), true);
    assert.equal(uiState.bgState.activeSlot, 'b');
    assert.equal(root.querySelector('.bg-buffer-b').classList.contains('is-active'), true);
    assert.equal(root.querySelector('.bg-buffer-a').classList.contains('is-active'), false);
    const afterFirstFetch = fetchCount;
    assert.equal(await transitionBgTo(root, uiState, 'JourneyArt/regions/scene_jinzhou.webp', { hostWin: env.hostWin, isReducedMotion: () => true }), false);
    assert.equal(fetchCount, afterFirstFetch);

    // 2. 再次切换 -> 槽位 a 激活
    assert.equal(await transitionBgTo(root, uiState, 'JourneyArt/regions/scene_rinascita.webp', { hostWin: env.hostWin, isReducedMotion: () => true }), true);
    assert.equal(uiState.bgState.activeSlot, 'a');
    assert.equal(root.querySelector('.bg-buffer-a').classList.contains('is-active'), true);

    // 3. 120ms 地域滚动防抖：连续触发 3 次仅执行最后一次
    const beforeDebounce = fetchCount;
    scheduleBgTransition(root, uiState, 'JourneyArt/regions/scene_jinzhou.webp', { hostWin: env.hostWin, isReducedMotion: () => true, debounceMs: 50 });
    scheduleBgTransition(root, uiState, 'JourneyArt/regions/scene_lahai.webp', { hostWin: env.hostWin, isReducedMotion: () => true, debounceMs: 50 });
    scheduleBgTransition(root, uiState, 'JourneyArt/regions/scene_mengzhou.webp', { hostWin: env.hostWin, isReducedMotion: () => true, debounceMs: 50 });
    await tick(80);
    assert.equal(fetchCount, beforeDebounce + 1);
    assert.equal(uiState.bgState.activePath, 'JourneyArt/regions/scene_mengzhou.webp');

    // 4. pendingToken 异步竞态：旧请求晚归不得覆盖新请求
    const slowPromise = transitionBgTo(root, uiState, 'JourneyArt/regions/slow_first.webp', { hostWin: env.hostWin, isReducedMotion: () => true });
    await transitionBgTo(root, uiState, 'JourneyArt/regions/scene_rinascita.webp', { hostWin: env.hostWin, isReducedMotion: () => true });
    resolvers.forEach((fn) => fn());
    assert.equal(await slowPromise, false);
    assert.equal(uiState.bgState.activePath, 'JourneyArt/regions/scene_rinascita.webp');
    disposeBgStage(uiState);
    clearBgUrlCache();
  });
});

test('Round 6 指令舱 (.trail-dock) 全状态映射、定位与进卷宗分离及移动端更多弹层', async () => {
  const env = setupUiEnv();
  let mockDepth = 0;
  const mockMvu = {
    stat_data: {
      玩家: { 性别: '女' }, 世界: { 当前时间: '新历624年', 当前地点: '今州城' }, 角色: {},
      剧情: { 是否为后日谈: false, 已完成支线: {}, 主线进度: {} }, 指令: {},
      _storyState: { _schemaVer: 3, _companionMigrated: true, majorVerIdx: 3, partIdx: 2, isPostScript: false, activeCompanion: null },
    },
  };
  await withGlobals({
    window: env.hostWin,
    document: env.doc,
    localStorage: env.storage,
    Option: class { constructor(text = '', value = '') { this.text = text; this.value = value; } },
    fetch: async () => ({ ok: true, status: 200 }),
    Event: env.hostWin.Event,
    CustomEvent: env.hostWin.CustomEvent,
    getLastMessageId: () => mockDepth,
    Mvu: { events: { VARIABLE_UPDATE_ENDED: 'MVU_VARIABLE_UPDATE_ENDED' }, getMvuData: async () => JSON.parse(JSON.stringify(mockMvu)), replaceMvuData: async () => {} },
  }, async () => {
    const { resolveCommandDockModel } = await import('../packages/plot-logic/ui/command-dock.js');
    const { openPlotTrail, closePlotTrail, refreshPlotTrailUI } = await import('../packages/plot-logic/ui/plot-trail-shell.js');
    const { buildMainlineRows } = await import('../packages/plot-logic/ui/atlas-region-view.js');
    const { LOCAL_STORY_MAP, LOCAL_COMPANION_MAP } = await import('../packages/plot-logic/data/story-db.js');
    const { getCompanionStatusList } = await import('../shared/contracts/companion.js');
    const allRows = buildMainlineRows(LOCAL_STORY_MAP, 'm');
    const v13EndRow = allRows.find((r) => r.id === '1.3/3');
    const v10MidRow = allRows.find((r) => r.id === '1.0/1');
    const v38EndRow = allRows.find((r) => r.id === '3.8/2') || allRows[allRows.length - 1];
    const compList = getCompanionStatusList('1.3', LOCAL_COMPANION_MAP, {});

    assert.equal(resolveCommandDockModel({ rows: allRows, statData: {}, activeInfo: {} }, 0).cta.disabled, true);
    assert.equal(resolveCommandDockModel({ rows: allRows, statData: { _trans_prompt: 'lock' }, tempWbState: { active: true }, activeInfo: {} }, 4).cta.action, 'reopen-jump-handoff');
    assert.equal(resolveCommandDockModel({ rows: allRows, statData: {}, activeInfo: { pendingOffer: { termCond: 'ok' } } }, 4).cta.action, 'dock-review-ai-offer');
    assert.equal(resolveCommandDockModel({ rows: allRows, statData: {}, companionList: compList, activeInfo: { activeCompanion: { character: '吟霖', stepIdx: 0 } } }, 4).cta.label, '推进支线下一幕 →');
    assert.equal(resolveCommandDockModel({ rows: allRows, statData: {}, companionList: compList, activeInfo: { activeCompanion: { character: '吟霖', stepIdx: 1 } } }, 4).cta.label, '完成支线并返回');
    assert.equal(resolveCommandDockModel({ rows: allRows, statData: {}, activeInfo: { activeMainRow: v10MidRow, isPostScript: false, nextStep: { isPostScript: false } } }, 4).cta.label, '推进下一幕 →');
    assert.equal(resolveCommandDockModel({ rows: allRows, statData: {}, activeInfo: { activeMainRow: v13EndRow, isPostScript: false, nextStep: { isPostScript: true } } }, 4).cta.label, '进入后日谈 / 下一版 →');
    const psModel = resolveCommandDockModel({ rows: allRows, statData: { 剧情: { 已完成支线: {} } }, companionList: compList, activeInfo: { activeMainRow: v13EndRow, isPostScript: true, nextStep: { hitFinalEnd: false } } }, 4);
    assert.equal(psModel.cta.label, '前往下一版本 →');
    assert.ok(psModel.compHint?.label?.includes('支线'));
    assert.equal(resolveCommandDockModel({ rows: allRows, statData: {}, activeInfo: { activeMainRow: v38EndRow, isPostScript: true, nextStep: { hitFinalEnd: true } } }, 4).cta.action, 'open-companions');

    try {
      mockDepth = 10;
      await openPlotTrail({ view: 'atlas', skipTour: true });
      const root = env.doc.querySelector('.wuwa-plot-trail-dialog > div').shadowRoot;
      const ctaBtn = root.querySelector('.trail-dock .dock-primary-cta');
      assert.equal(ctaBtn.textContent, '进入后日谈 / 下一版 →');

      // 点击「定位」留在地图，展开当前版本并添加 .is-locate-pulse
      root.querySelector('.trail-dock [data-action="locate-current"]').click();
      assert.equal(root.querySelector('.scene').dataset.page, 'map');
      assert.equal(root.querySelector('.scene').dataset.view, 'region');
      assert.ok(root.querySelector('.version-group-expanded[data-version="1.3"]'));
      assert.ok(root.querySelector('.tile.is-locate-pulse'));

      // 切换「更多 ⋯」弹层并点击左上/左下坐标卡打开卷宗
      const moreBtn = root.querySelector('[data-action="toggle-dock-more"]');
      moreBtn.click();
      assert.equal(root.querySelector('.dock-more-popover').hidden, false);
      root.querySelector('.trail-dock [data-action="open-current-folio"]').click();
      assert.equal(root.querySelector('.scene').dataset.page, 'chapter');

      // 外部 view: 'current' 契约仍直达当前卷宗
      await openPlotTrail({ view: 'current', skipTour: true });
      assert.equal(root.querySelector('.scene').dataset.page, 'chapter');
      refreshPlotTrailUI(mockMvu.stat_data);
    } finally {
      closePlotTrail();
    }
  });
});

test('Round 6 5 步交互式聚光灯引导：Step 1 保护存档、Step 2~4 真实点击推进、心跳保滚动与引导不闪烁', async () => {
  const env = setupUiEnv();
  let replaceCount = 0;
  const mockMvu = {
    stat_data: {
      玩家: { 性别: '女' }, 世界: { 当前时间: '新历624年', 当前地点: '今州城' }, 角色: {},
      剧情: { 是否为后日谈: false, 已完成支线: {}, 主线进度: {} }, 指令: {},
      _storyState: { _schemaVer: 3, _companionMigrated: true, majorVerIdx: 3, partIdx: 2, isPostScript: false, activeCompanion: null },
    },
  };
  await withGlobals({
    window: env.hostWin,
    document: env.doc,
    localStorage: env.storage,
    Option: class { constructor(text = '', value = '') { this.text = text; this.value = value; } },
    fetch: async () => ({ ok: true, status: 200 }),
    Event: env.hostWin.Event,
    CustomEvent: env.hostWin.CustomEvent,
    getLastMessageId: () => 12,
    Mvu: {
      events: { VARIABLE_UPDATE_ENDED: 'MVU_VARIABLE_UPDATE_ENDED' },
      getMvuData: async () => JSON.parse(JSON.stringify(mockMvu)),
      replaceMvuData: async () => { replaceCount += 1; },
    },
  }, async () => {
    const { openPlotTrail, closePlotTrail, refreshPlotTrailUI } = await import('../packages/plot-logic/ui/plot-trail-shell.js');
    try {
      await openPlotTrail({ view: 'atlas' });
      const root = env.doc.querySelector('.wuwa-plot-trail-dialog > div').shadowRoot;
      assert.equal(root.querySelector('.guide-layer').dataset.tourStep, '0');
      assert.ok(root.querySelector('#wuwa-tour-hole-mask'));
      assert.equal(root.querySelectorAll('.tour-blocker').length, 4);

      // Step 1：真实点击底栏主 CTA 被安全拦截，绝不弹确认窗或改存档，260ms 后推进至 Step 2
      root.querySelector('.trail-dock .dock-primary-cta').click();
      assert.equal(root.querySelector('dialog.advance-confirm'), null);
      assert.equal(replaceCount, 0);
      assert.ok(root.querySelector('.tour-action-hint').textContent.includes('平时点击就会弹出确认'));
      await tick(290);
      assert.equal(root.querySelector('.guide-layer').dataset.tourStep, '1');

      // 模拟用户滚动与 1s 心跳刷新：保留 .rail.scrollLeft 与引导卡片实例，绝不重置步骤
      const rail = root.querySelector('.rail');
      rail.scrollLeft = 420;
      const tourCardRef = root.querySelector('.guide-card.is-tour');
      mockMvu.stat_data.世界.当前时间 = '新历624年 夜';
      refreshPlotTrailUI(mockMvu.stat_data);
      assert.equal(root.querySelector('.rail').scrollLeft, 420);
      assert.equal(root.querySelector('.guide-layer').dataset.tourStep, '1');
      assert.equal(root.querySelector('.guide-card.is-tour'), tourCardRef);

      // Step 2：真实点击叠卡展开后自动推进至 Step 3
      const stackTile = root.querySelector('.column.is-stack .tile.version-stack');
      assert.ok(stackTile);
      stackTile.click();
      assert.ok(root.querySelector('.version-group-expanded'));
      await tick(290);
      assert.equal(root.querySelector('.guide-layer').dataset.tourStep, '2');

      // Step 3：真实点击展开单幕卡片打开卷宗，停留在 Step 3 展示详情后按「下一步」进 Step 4
      root.querySelector('.version-group-expanded .tile.chapter').click();
      await tick(100);
      assert.equal(root.querySelector('.scene').dataset.page, 'chapter');
      assert.equal(root.querySelector('.guide-layer').dataset.tourStep, '2');
      root.querySelector('[data-action="tour-next"]').click();
      assert.equal(root.querySelector('.scene').dataset.page, 'map');
      assert.equal(root.querySelector('.guide-layer').dataset.tourStep, '3');

      // Step 4：真实点击「伴星」标签切换视图并推进至 Step 5
      root.querySelector('.top-bar [data-action="open-companions"]').click();
      assert.equal(root.querySelector('.scene').dataset.view, 'companions');
      await tick(290);
      assert.equal(root.querySelector('.guide-layer').dataset.tourStep, '4');

      // Step 5：点「开始使用」持久化并关闭
      root.querySelector('[data-action="tour-next"]').click();
      assert.equal(root.querySelector('.guide-layer').hidden, true);
      assert.equal(env.storage.getItem('wuwa.plotTrail.tourSeen.v1'), '1');
    } finally {
      closePlotTrail();
    }
  });
});

test('Round 7 专项回归：底栏信标金点、搜索键盘流、卷宗左右翻幕、简洁面包屑同步与横屏聚光灯安全区', async () => {
  const env = setupUiEnv();
  const mockMvu = {
    stat_data: {
      玩家: { 性别: '女' }, 世界: { 当前时间: '新历624年', 当前地点: '今州城' }, 角色: {},
      剧情: { 是否为后日谈: false, 已完成支线: {}, 主线进度: {} }, 指令: {},
      _storyState: { _schemaVer: 3, _companionMigrated: true, majorVerIdx: 3, partIdx: 2, isPostScript: false, activeCompanion: null },
    },
  };
  await withGlobals({
    window: env.hostWin,
    document: env.doc,
    localStorage: env.storage,
    Option: class { constructor(text = '', value = '') { this.text = text; this.value = value; } },
    fetch: async () => ({ ok: true, status: 200 }),
    Event: env.hostWin.Event,
    CustomEvent: env.hostWin.CustomEvent,
    getLastMessageId: () => 12,
    Mvu: { events: { VARIABLE_UPDATE_ENDED: 'MVU_VARIABLE_UPDATE_ENDED' }, getMvuData: async () => JSON.parse(JSON.stringify(mockMvu)), replaceMvuData: async () => {} },
  }, async () => {
    const { openPlotTrail, closePlotTrail } = await import('../packages/plot-logic/ui/plot-trail-shell.js');
    const { prepareTourStep, renderSpotlightTour, computeCoachmarkPosition } = await import('../packages/plot-logic/ui/spotlight-tour.js');
    env.storage.setItem('wuwa.plotTrail.tourSeen.v1', '1');
    env.storage.setItem('wuwa.plotTrail.displayMode', 'full');

    try {
      await openPlotTrail({ view: 'region', skipTour: true });
      const dlg = env.doc.querySelector('.wuwa-plot-trail-dialog');
      const root = dlg.querySelector('div').shadowRoot;

      // 1. 小巧思 #2：底栏地域快切主线信标金点 + 进度提示（切到黎那汐塔后，今州胶囊仍保留信标金点）
      root.querySelector('.dock-region-pill[data-region-id="rina"]').click();
      const jinPill = root.querySelector('.dock-region-pill[data-region-id="jin"]');
      const rinaPill = root.querySelector('.dock-region-pill[data-region-id="rina"]');
      assert.equal(jinPill.classList.contains('is-main-home'), true);
      assert.ok(jinPill.querySelector('.dock-region-beacon'));
      assert.ok(/\d+\/\d+/.test(jinPill.title));
      assert.equal(rinaPill.classList.contains('is-active'), true);
      assert.equal(rinaPill.querySelector('.dock-region-beacon'), null);
      assert.ok(/\d+\/\d+/.test(rinaPill.title));

      // 2. P2-R6-3：简洁模式左上 .crumb 同步当前筛选地区名
      root.querySelector('[data-action="toggle-display-mode"]').click();
      assert.equal(root.querySelector('.crumb').textContent, '全部地区');
      root.querySelector('[data-action="filter-minimal-region"][data-region-id="lahai"]').click();
      assert.equal(root.querySelector('.crumb').textContent, '罗伊冰原');
      root.querySelector('[data-action="toggle-display-mode"]').click();
      assert.equal(root.querySelector('.crumb').textContent, '黎那汐塔');

      // 3. 小巧思 #3：搜索抽屉纯键盘流（ArrowDown / ArrowUp / Enter 直达卷宗）
      dlg.dispatchEvent({ type: 'keydown', key: '/', bubbles: true });
      const searchInput = root.querySelector('.search-input');
      searchInput.value = '守岸人';
      searchInput.dispatchEvent({ type: 'input', bubbles: true });
      const hits = root.querySelectorAll('.search-hit');
      assert.ok(hits.length >= 2);
      assert.equal(hits[0].classList.contains('is-kb-active'), true);
      let scrolledToHit = null;
      hits[1].scrollIntoView = (opts) => { scrolledToHit = opts; };
      searchInput.dispatchEvent({ type: 'keydown', key: 'ArrowDown', bubbles: true });
      assert.equal(hits[0].classList.contains('is-kb-active'), false);
      assert.equal(hits[1].classList.contains('is-kb-active'), true);
      assert.deepEqual(scrolledToHit, { block: 'nearest' });
      searchInput.dispatchEvent({ type: 'keydown', key: 'ArrowUp', bubbles: true });
      assert.equal(hits[0].classList.contains('is-kb-active'), true);
      searchInput.dispatchEvent({ type: 'keydown', key: 'Enter', bubbles: true });
      assert.equal(root.querySelector('.scene').dataset.page, 'chapter');
      assert.equal(root.querySelector('.search-drawer').hidden, true);

      // 4. 小巧思 #4：卷宗页 ← / → 键盘连续翻幕，输入控件内或弹窗开启时不误触
      const firstTitle = root.querySelector('.folio h1').textContent;
      root.dispatchEvent({ type: 'keydown', key: 'ArrowRight', bubbles: true });
      const secondTitle = root.querySelector('.folio h1').textContent;
      assert.notEqual(secondTitle, firstTitle);
      const tempInput = env.doc.createElement('input');
      root.querySelector('.detail.folio').append(tempInput);
      tempInput.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', bubbles: true });
      assert.equal(root.querySelector('.folio h1').textContent, secondTitle);
      root.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', bubbles: true });
      assert.equal(root.querySelector('.folio h1').textContent, firstTitle);
      root.querySelector('.folio-back').click();

      // 5. P1-R6-2 & P2-R6-4：横屏聚光灯扣除顶底栏安全区贴合、气泡 0 重叠 & 窄屏竖屏 Step 5 贴合文案
      env.hostWin.innerWidth = 667;
      env.hostWin.innerHeight = 375;
      const topBar = root.querySelector('.top-bar');
      const dock = root.querySelector('.trail-dock');
      topBar.getBoundingClientRect = () => ({ left: 0, top: 0, right: 667, bottom: 48, width: 667, height: 48 });
      dock.getBoundingClientRect = () => ({ left: 0, top: 325, right: 667, bottom: 375, width: 667, height: 50 });
      const tourState = {
        view: 'region', page: 'map', regionId: 'jin', displayMode: 'full',
        rows: [], companionList: [], expandedVersions: new Set(), activeInfo: { activeMainRow: { version: '1.3', regionId: 'jin' } },
      };
      // 在区域视图下准备 Step 2（全宽叠卡原本穿透底栏 top:260, bottom:345 -> 自动滚贴合安全区）
      const stateForStep2 = { ...tourState };
      const stackTile = root.querySelector('.column.is-stack .tile.version-stack');
      const rail = root.querySelector('.rail');
      assert.ok(stackTile && rail);
      rail.clientHeight = 277;
      rail.scrollHeight = 900;
      rail.scrollTop = 100;
      stackTile.getBoundingClientRect = () => {
        const delta = rail.scrollTop - 100;
        return { left: 14, top: 260 - delta, right: 653, bottom: 345 - delta, width: 639, height: 85 };
      };
      prepareTourStep(root, stateForStep2, 1, { isReducedMotion: () => true });
      const snappedRect = stackTile.getBoundingClientRect();
      const hole = { left: 6, top: snappedRect.top - 8, right: 661, bottom: snappedRect.bottom + 8, width: 655, height: snappedRect.height + 16 };
      assert.ok(hole.top >= 48, `横屏洞口顶边不得穿透顶栏: ${hole.top}`);
      assert.ok(hole.bottom <= 325, `横屏洞口底边不得穿透底栏: ${hole.bottom}`);
      const bubblePos = computeCoachmarkPosition(hole, { width: 360, height: 162 }, { width: 667, height: 375 });
      const noOverlap = bubblePos.placement === 'top'
        ? bubblePos.top + 162 <= hole.top
        : bubblePos.placement === 'bottom' && bubblePos.top >= hole.bottom;
      assert.ok(noOverlap, `横屏气泡不得压盖洞口: placement=${bubblePos.placement}, top=${bubblePos.top}, hole=[${hole.top},${hole.bottom}]`);

      // 验证卡片位于轨道末尾（无法再向上滚，只能贴合安全区下缘）时气泡自动切到上方且 0 重叠
      rail.scrollTop = 580;
      stackTile.getBoundingClientRect = () => {
        const delta = rail.scrollTop - 580;
        return { left: 14, top: 235 - delta, right: 653, bottom: 320 - delta, width: 639, height: 85 };
      };
      prepareTourStep(root, stateForStep2, 1, { isReducedMotion: () => true });
      const endRect = stackTile.getBoundingClientRect();
      const endHole = { left: 6, top: endRect.top - 8, right: 661, bottom: endRect.bottom + 8, width: 655, height: endRect.height + 16 };
      assert.ok(endHole.bottom <= 325, `末尾卡片洞口底边不得穿透底栏: ${endHole.bottom}`);
      const topBubble = computeCoachmarkPosition(endHole, { width: 360, height: 162 }, { width: 667, height: 375 });
      assert.equal(topBubble.placement, 'top');
      assert.ok(topBubble.top + 162 <= endHole.top, '上方气泡底边不得压盖洞口顶边');

      // 窄屏竖屏 Step 5 洞口未包含「简洁」按钮时切换贴合文案
      env.hostWin.innerWidth = 390;
      env.hostWin.innerHeight = 844;
      root.querySelector('[data-action="toggle-display-mode"]').getBoundingClientRect = () => ({ left: 300, top: 58, right: 376, bottom: 102, width: 76, height: 44 });
      root.querySelector('.tools-util').getBoundingClientRect = () => ({ left: 210, top: 8, right: 380, bottom: 52, width: 170, height: 44 });
      const step5State = { tourOpen: true, tourStep: 4, page: 'map' };
      renderSpotlightTour(root, root.querySelector('.guide-layer'), step5State);
      assert.ok(root.querySelector('.guide-card.is-tour p').textContent.includes('下方「简洁」'));
    } finally {
      delete env.hostWin.innerWidth;
      delete env.hostWin.innerHeight;
      closePlotTrail();
    }
  });
});

test('Round 8 专项回归：Bug #1 跨区零回弹 / 支线折叠与检索保焦 / 多幕支线卷宗 / 简洁三态分化与全端零伴星残留', async () => {
  const env = setupUiEnv();
  const capturedWbCalls = [];
  let mockMvu = {
    stat_data: {
      玩家: { 性别: '女' }, 世界: { 当前时间: '新历624年', 当前地点: '今州城' }, 角色: {},
      剧情: { 是否为后日谈: false, 已完成支线: {}, 主线进度: {} }, 指令: {},
      _storyState: { _schemaVer: 4, _companionMigrated: true, _sideQuestMigrated: true, majorVerIdx: 4, partIdx: 0, isPostScript: false, activeCompanion: null },
    },
  };
  await withGlobals({
    window: env.hostWin,
    document: env.doc,
    localStorage: env.storage,
    Option: class { constructor(text = '', value = '') { this.text = text; this.value = value; } },
    Event: env.hostWin.Event,
    CustomEvent: env.hostWin.CustomEvent,
    toastr: env.hostWin.toastr,
    getLastMessageId: () => 18,
    Mvu: {
      events: { VARIABLE_UPDATE_ENDED: 'MVU_VARIABLE_UPDATE_ENDED' },
      getMvuData: async () => JSON.parse(JSON.stringify(mockMvu)),
      replaceMvuData: async (next) => { mockMvu = JSON.parse(JSON.stringify(next)); },
    },
    [ALLOWED_GLOBAL_KEYS.WUWA_WB_CTRL]: {
      async activateTempJumpSummaries(payload) {
        capturedWbCalls.push(payload);
        return { ok: true, activatedCount: (payload?.versions?.length || 0) + (payload?.parts?.length || 0), activatedNames: ['🎬️demo'], versions: payload?.versions || [] };
      },
      clearTempJumpSummaries: async () => ({ ok: true, restoredCount: 0 }),
      getTempJumpSummaryState: () => ({ active: false, uids: [], names: [], versions: [] }),
    },
  }, async () => {
    const { openPlotTrail, closePlotTrail } = await import('../packages/plot-logic/ui/plot-trail-shell.js');
    const { openJumpModalDialog } = await import('../packages/plot-logic/ui/confirm-dialog.js');
    const { getStoryMap } = await import('../packages/plot-logic/data/story-db.js');
    env.storage.setItem('wuwa.plotTrail.tourSeen.v1', '1');
    env.storage.setItem('wuwa.plotTrail.displayMode', 'full');

    try {
      await openPlotTrail({ view: 'region', skipTour: true });
      const root = env.doc.querySelector('.wuwa-plot-trail-dialog > div').shadowRoot;
      const tabText = [...root.querySelectorAll('.view-tabs .view-tab')].map((t) => t.textContent.replace(/\d+$/, '').trim());
      assert.deepEqual(tabText, ['总览', '路线', '支线']);
      assert.ok(root.querySelector('style').textContent.includes('route-branch-svg'));

      // 1. Bug #1：在路线视图展开 1.3（今州）-> 切总览 -> 点黎那汐塔或拉海洛 -> 绝不回弹拉回 1.3
      const stack13 = root.querySelector('.tile.version-stack[data-version="1.3"]');
      assert.ok(stack13);
      stack13.click();
      assert.ok(root.querySelector('.version-group-expanded[data-version="1.3"]'));
      root.querySelector('.view-tabs [data-action="nav-back"]').click();
      assert.equal(root.querySelector('.scene').dataset.view, 'atlas');
      root.querySelector('[data-action="select-region"][data-region-id="lahai"]').click();
      assert.equal(root.querySelector('.scene').dataset.view, 'region');
      const pickedCross = root.querySelector('.tile.picked');
      assert.equal(pickedCross?.dataset.regionId, 'lahai');

      // 切回总览再点原区 jin -> 精准落回上次展开的 1.3
      root.querySelector('.view-tabs [data-action="nav-back"]').click();
      root.querySelector('[data-action="select-region"][data-region-id="jin"]').click();
      assert.equal(root.querySelector('.tile.picked')?.dataset.regionId, 'jin');
      assert.equal(root.querySelector('.tile.picked')?.dataset.version, '1.3');

      // 2. 分支折叠按钮 toggle-branch-group（2.0 有 4 条支线 > 2，原地展开保滚动）
      const branchBtn = root.querySelector('[data-action="toggle-branch-group"][data-anchor-ver="2.0"]');
      assert.ok(branchBtn);
      branchBtn.click();
      assert.equal(root.querySelector('.branch-anchor-col[data-anchor-ver="2.0"]')?.dataset.expanded, 'true');

      // 3. Bug #2 UI：同版向前跳 v2.0 P1 -> P3 显示跳段提示条
      openJumpModalDialog(root, {
        storyMap: getStoryMap(), currentVerIdx: 4, currentPartIdx: 0, currentIsPS: false, currentVersion: '2.0',
        getScenesForChapter: () => ['序幕'], onConfirmJump: () => {},
      });
      const dlg = root.querySelector('dialog.advance-confirm');
      dlg.querySelector('.jump-part-btn[data-v="4"][data-p="2"]').click();
      const box = dlg.querySelector('.jump-wb-sync-box');
      assert.equal(box.hidden, false);
      assert.ok(box.textContent.includes('v2.0 Part 1~2'));
      dlg.querySelector('.confirm-buttons .quiet-btn').click();

      // 4. 支线搜索原位保焦 + 14 项支线多幕卷宗翻阅 + 简洁模式 0 <img> + .crumb 三态分化
      root.querySelector('.view-tabs [data-action="open-companions"]').click();
      const compInput = root.querySelector('.comp-search-input');
      assert.ok(compInput);
      compInput.value = '长夏';
      compInput.dispatchEvent({ type: 'input', bubbles: true });
      assert.equal(root.querySelector('.comp-search-input'), compInput);
      assert.ok(root.querySelector('.comp-card[data-quest-key="唯你的长夏永不凋落"]'));

      root.querySelector('[data-action="open-companion-folio"][data-character="唯你的长夏永不凋落"]').click();
      assert.equal(root.querySelector('.scene').dataset.page, 'chapter');
      const act1Title = root.querySelector('.folio h1').textContent;
      root.querySelector('[data-action="folio-next"]').click();
      assert.notEqual(root.querySelector('.folio h1').textContent, act1Title);
      root.dispatchEvent({ type: 'keydown', key: 'ArrowLeft', bubbles: true });
      assert.equal(root.querySelector('.folio h1').textContent, act1Title);
      assert.ok(root.querySelector('.chapter-dock [data-action="toggle-companion-done"]'));

      root.querySelector('[data-action="toggle-display-mode"]').click();
      assert.equal(root.querySelector('.folio-hero.is-minimal') !== null, true);
      assert.equal(root.querySelectorAll('.detail.folio img').length, 0);

      root.querySelector('.folio-back').click();
      assert.equal(root.querySelector('.crumb').textContent, '支线');
      root.querySelector('.view-tabs [data-action="nav-back"]').click();
      assert.equal(root.querySelector('.crumb').textContent, '地区总览');
      root.querySelector('[data-action="select-region"][data-region-id="rina"]').click();
      assert.equal(root.querySelector('.crumb').textContent, '黎那汐塔');

      // 5. 顶栏与全局导航/状态栏保持「支线」统一归类（单伴星任务标签在支线/卷宗内允许显示「伴星」）
      const uiPaths = [
        'packages/plot-logic/ui/trail-chrome.js', 'packages/plot-logic/ui/trail-delegates.js', 'packages/plot-logic/ui/command-dock.js',
        'packages/plot-logic/ui/folio-dock.js', 'packages/plot-logic/ui/confirm-dialog.js',
        'packages/plot-logic/ui/trail-actions.js', 'packages/plot-logic/ui/tour-search-ui.js', 'packages/plot-logic/ui/spotlight-tour.js',
        'packages/status-bar/core/plot-entry.js', 'packages/status-bar/ui/tab-user-story.js',
      ];
      for (const rel of uiPaths) {
        const cleaned = readV2(rel)
          .replace(/\/\*[\s\S]*?\*\//g, '')
          .replace(/\/\/.*$/gm, '')
          .replace(/已完成伴星|当前伴星|开启伴星|退出伴星|设置伴星完成/g, '');
        assert.equal(cleaned.includes('伴星'), false, `${rel} 仍残留玩家可见「伴星」文案`);
      }

      // 6. tree-svg-connectors MutationObserver 忽略 SVG 内部自触发变动，防止 60fps 空转
      const { bindRouteTreeConnectors } = await import('../packages/plot-logic/ui/tree-svg-connectors.js');
      let rafScheduled = 0;
      let moCb = null;
      const svgCol = env.doc.createElement('div');
      svgCol.className = 'branch-anchor-col';
      const svgNode = env.doc.createElement('svg');
      svgNode.className = 'route-branch-svg';
      const fakeRail = env.doc.createElement('div');
      fakeRail.append(svgCol);
      const mockHostWin = {
        matchMedia: () => ({ matches: false }),
        requestAnimationFrame: () => { rafScheduled += 1; return rafScheduled; },
        cancelAnimationFrame: () => {},
        MutationObserver: class {
          constructor(cb) { moCb = cb; }
          observe() {}
          takeRecords() { return []; }
          disconnect() {}
        },
      };
      const cleanConn = bindRouteTreeConnectors(fakeRail, mockHostWin);
      const baseRafCount = rafScheduled;
      moCb([{ target: svgCol, addedNodes: [svgNode], removedNodes: [] }]);
      assert.equal(rafScheduled, baseRafCount);
      moCb([{ target: svgNode, addedNodes: [env.doc.createElement('path')], removedNodes: [] }]);
      assert.equal(rafScheduled, baseRafCount);
      cleanConn();
    } finally {
      closePlotTrail();
    }
  });
});

test('Round 9 集成回归：简洁全部展开保滚 / 聚光灯四端底栏安全距与预览器 +2 楼自动恢复', async () => {
  const vm = await import('node:vm');
  const { buildIframeBootstrapScript } = await import('../tools/build-plot-preview.mjs');
  const { computeJumpContextPlan } = await import('../packages/plot-logic/core/jump-plan.js');
  const { LOCAL_STORY_MAP } = await import('../packages/plot-logic/data/story-db.js');
  const boot = buildIframeBootstrapScript(
    JSON.stringify(buildPreviewScenarios()),
    JSON.stringify([...buildPreviewSummaryEntries(), ...buildPreviewStoryPartEntries()]),
    ''
  );
  const domClicks = {};
  const winCtx = {
    window: null,
    document: {
      readyState: 'loading',
      addEventListener: (t, fn) => { if (t === 'DOMContentLoaded') fn(); },
      getElementById: (id) => ({ id, classList: { toggle() {} }, replaceChildren() {}, append() {}, addEventListener: (t, fn) => { if (t === 'click') domClicks[id] = fn; } }),
      querySelectorAll: () => [],
      querySelector: () => null,
      createElement: () => ({ append() {}, setAttribute() {}, classList: { toggle() {} } }),
    },
    CustomEvent: class { constructor(t, o = {}) { this.type = t; this.detail = o.detail; } },
    dispatchEvent() {},
    localStorage: { getItem: () => null, removeItem() {} },
    setTimeout: () => 0,
    clearTimeout() {},
    addEventListener() {},
    parent: null,
  };
  winCtx.window = winCtx;
  vm.runInNewContext(boot, winCtx);

  const idxOf = (v) => LOCAL_STORY_MAP.findIndex((x) => x.version === v);
  const p33Short = computeJumpContextPlan(
    { majorVerIdx: idxOf('3.3'), partIdx: 0, isPostScript: false },
    { majorVerIdx: idxOf('3.3'), partIdx: 2, isPostScript: false },
    LOCAL_STORY_MAP
  );
  const resShort = await winCtx.WUWA_WB_CTRL.activateTempJumpSummaries({ versions: p33Short.skippedFullVersions, parts: p33Short.skippedLeadingParts });
  assert.deepEqual([...resShort.activatedNames], ['✍️v3.3 P1：昨夜群星（上）', '✍️v3.3 P2：昨夜群星 (中)']);
  assert.equal(winCtx.WUWA_WB_CTRL.getTempJumpSummaryState().active, true);
  await domClicks['host-send-msg']();
  assert.equal(winCtx.WUWA_WB_CTRL.getTempJumpSummaryState().active, false);

  const env = setupUiEnv();
  const mockMvu = {
    stat_data: {
      玩家: { 性别: '女' }, 世界: { 当前时间: '新历624年', 当前地点: '今州城' }, 角色: {},
      剧情: { 是否为后日谈: false, 已完成支线: {}, 主线进度: {} }, 指令: {},
      _storyState: { _schemaVer: 4, _companionMigrated: true, _sideQuestMigrated: true, majorVerIdx: 3, partIdx: 2, isPostScript: false, activeCompanion: null },
    },
  };
  await withGlobals({
    window: env.hostWin,
    document: env.doc,
    localStorage: env.storage,
    Option: class { constructor(t = '', v = '') { this.text = t; this.value = v; } },
    Event: env.hostWin.Event,
    CustomEvent: env.hostWin.CustomEvent,
    getLastMessageId: () => 12,
    Mvu: { events: { VARIABLE_UPDATE_ENDED: 'MVU_VARIABLE_UPDATE_ENDED' }, getMvuData: async () => JSON.parse(JSON.stringify(mockMvu)), replaceMvuData: async () => {} },
  }, async () => {
    const { openPlotTrail, closePlotTrail } = await import('../packages/plot-logic/ui/plot-trail-shell.js');
    const { syncSpotlightLayout } = await import('../packages/plot-logic/ui/spotlight-tour.js');
    env.storage.setItem('wuwa.plotTrail.tourSeen.v1', '1');
    env.storage.setItem('wuwa.plotTrail.displayMode', 'minimal');
    try {
      await openPlotTrail({ view: 'region', skipTour: true });
      const root = env.doc.querySelector('.wuwa-plot-trail-dialog > div').shadowRoot;
      root.querySelector('[data-action="filter-minimal-region"][data-region-id="rina"]').click();
      root.querySelector('.minimal-stage').scrollTop = 240;
      const expandAllBtn = root.querySelector('[data-action="toggle-minimal-expand-all"]') || (() => {
        const b = env.doc.createElement('button');
        b.dataset.action = 'toggle-minimal-expand-all';
        root.querySelector('.minimal-stage').append(b);
        return b;
      })();
      expandAllBtn.click();
      assert.equal(root.querySelector('.minimal-stage').scrollTop, 240);
      assert.ok(root.querySelector('.min-ver-card[data-version="2.0"] .min-ver-acts'));
      assert.equal(root.querySelector('.min-ver-card[data-version="1.0"]'), null);
      const collapseAllBtn = root.querySelector('[data-action="toggle-minimal-expand-all"]') || (() => {
        const b = env.doc.createElement('button');
        b.dataset.action = 'toggle-minimal-expand-all';
        root.querySelector('.minimal-stage').append(b);
        return b;
      })();
      collapseAllBtn.click();
      assert.equal(root.querySelector('.minimal-stage').scrollTop, 240);
      assert.equal(root.querySelector('.min-ver-card[data-version="2.0"] .min-ver-acts'), null);

      root.querySelector('[data-action="toggle-display-mode"]').click();
      root.querySelector('[data-action="open-help-guide"]').click();
      root.querySelector('[data-action="tour-restart"]').click();
      root.querySelector('[data-action="tour-next"]').click();
      env.hostWin.innerWidth = 375;
      env.hostWin.innerHeight = 667;
      root.querySelector('.top-bar').getBoundingClientRect = () => ({ left: 0, top: 0, right: 375, bottom: 108, width: 375, height: 108 });
      root.querySelector('.trail-dock').getBoundingClientRect = () => ({ left: 0, top: 609, right: 375, bottom: 667, width: 375, height: 58 });
      const stackCard = root.querySelector('.column.is-stack .tile.version-stack');
      stackCard.getBoundingClientRect = () => ({ left: 16, top: 298, right: 359, bottom: 372, width: 343, height: 74 });
      const tourCard = root.querySelector('.guide-card.is-tour');
      tourCard.getBoundingClientRect = () => ({ left: 12, top: 0, width: 351, height: 250 });
      root.querySelector('.guide-tour-body').getBoundingClientRect = () => ({ left: 28, top: 40, width: 319, height: 140 });
      syncSpotlightLayout(root, { tourOpen: true, tourStep: 1, page: 'map' });
      assert.equal(root.querySelector('.guide-tour-body').style.overflowY, 'auto');
      assert.ok(parseInt(tourCard.style.maxHeight, 10) <= 609 - 8 - 392);
    } finally {
      delete env.hostWin.innerWidth;
      delete env.hostWin.innerHeight;
      closePlotTrail();
    }
  });
});
