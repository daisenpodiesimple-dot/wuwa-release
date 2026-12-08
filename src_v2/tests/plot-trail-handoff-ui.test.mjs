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
import { buildPreviewHostHtml, buildPreviewSummaryEntries } from '../tools/plot-preview-mocks.mjs';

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
      if (typeof event.stopImmediatePropagation !== 'function') event.stopImmediatePropagation = () => { event._stopped = true; };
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

test('静态结构与规范：Dev B 全文件 <= 450 行、零内联事件、三态顶栏与弹窗样式完整', () => {
  const devBFiles = [
    'packages/plot-logic/ui/jump-handoff-dialog.js',
    'packages/plot-logic/ui/confirm-dialog.js',
    'packages/plot-logic/ui/trail-actions.js',
    'packages/plot-logic/ui/trail-chrome.js',
    'packages/plot-logic/ui/trail-delegates.js',
    'packages/plot-logic/ui/plot-trail-shell.js',
    'packages/plot-logic/ui/styles/00-chrome-layers.css',
    'packages/plot-logic/ui/styles/04-dialogs-mobile.css',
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
  assert.match(chromeCss, /@media\s*\(max-width:\s*560px\)\s*and\s*\(min-height:\s*501px\)/);
  assert.match(chromeCss, /@media\s*\(max-width:\s*560px\)\s*and\s*\(min-height:\s*501px\)[\s\S]*\.status-toast\s*\{[^}]*top:\s*112px[^}]*pointer-events:\s*none/);
  assert.match(chromeCss, /grid-template-columns:\s*repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
  assert.match(chromeCss, /@media\s*\(max-height:\s*500px\)[\s\S]*flex-wrap:\s*nowrap/);
  assert.match(chromeCss, /@media\s*\(max-height:\s*500px\)[\s\S]*\.status-toast\s*\{[^}]*top:\s*auto[^}]*bottom:\s*52px[^}]*pointer-events:\s*none/);
  assert.match(chromeCss, /\.notice-wb-inline\b/);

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
    assert.ok(skel.querySelector('.tools-nav [data-action="toggle-display-mode"] .btn-label-full'));
    assert.ok(skel.querySelector('.tools-nav [data-action="toggle-display-mode"] .btn-label-short'));
    assert.ok(skel.querySelector('.tools-util [data-action="toggle-search"]'));
    assert.ok(skel.querySelector('.tools-util [data-action="open-help-guide"]'));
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
    assert.ok(syncBox.textContent.includes('自动临时载入跳过版本的剧情梗概'));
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
        是否为后日谈: false, 已完成伴星: {},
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
    async activateTempJumpSummaries(versions, opts = {}) {
      activateCalls++;
      wbState = {
        active: true,
        uids: versions.map((_, i) => 100 + i),
        names: versions.map((v) => `🎬️${v}：剧情梗概`),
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
      assert.ok(handoffDlg.querySelector('.handoff-wb-status.is-active').textContent.includes('已临时开启 4 份过往版本梗概'));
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

test('壳状态隔离：引导、简洁模式持久化、搜索输入框保活不被心跳重建冲刷', async () => {
  const env = setupUiEnv();
  let mockMvu = {
    stat_data: {
      玩家: { 性别: '女' },
      世界: { 当前时间: '新历624年', 当前地点: '今州城' },
      角色: {},
      剧情: { 是否为后日谈: true, 已完成伴星: {}, 主线进度: {} },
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
      // 首次打开自动触发 4 步引导，点 4 次 tour-next 持久化 tourSeen
      await openPlotTrail({ view: 'atlas' });
      const root = env.doc.querySelector('.wuwa-plot-trail-dialog > div').shadowRoot;
      assert.equal(root.querySelector('.guide-layer').hidden, false);
      for (let i = 0; i < 4; i++) root.querySelector('[data-action="tour-next"]').click();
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
  assert.ok(wbEntries.some((e) => e.name.includes('3.4上🌙：(简)')));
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
      剧情: { 是否为后日谈: false, 已完成伴星: {}, 主线进度: {} },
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
