import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  load: (u, c, n) => (!u.endsWith('.html') && !u.endsWith('.css')
    ? n(u, c)
    : { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(fs.readFileSync(fileURLToPath(u), 'utf8'))};` }),
});

const TERMINAL_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../packages/terminal');
const VOID_TAGS = new Set(['input', 'img', 'br', 'hr', 'path', 'rect', 'circle', 'line', 'polyline', 'polygon']);
const toCamel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const origConsole = { log: console.log, info: console.info, debug: console.debug };
const capturedLogs = [];
const env = { chatVars: {}, globalVars: {}, mvuData: null, lsMap: new Map() };

let stripComments, ALLOWED_GLOBAL_KEYS, DisposableStore, storeKit, uiState, resetOverlayStack;
let emojiPanelUi, chatActionsUi, chatViewUi, chatMentionUi, chatComposerUi;

function walkTerminalFiles(dir = TERMINAL_DIR, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkTerminalFiles(full, out);
    else if (/\.(js|mjs|css|html)$/.test(entry.name)) out.push(full);
  }
  return out;
}

const matchOne = (el, seg) => {
  const mt = seg.match(/^[a-zA-Z][\w-]*/);
  if (mt) { if (el.tagName !== mt[0].toUpperCase()) return false; seg = seg.slice(mt[0].length); }
  return (seg.match(/#[\w-]+|\.[\w-]+|\[[^\]]+\]/g) || []).every((t) => {
    if (t[0] === '#') return el.id === t.slice(1);
    if (t[0] === '.') return el.classList.contains(t.slice(1));
    const [, k, v] = t.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/) || [];
    return v !== undefined ? el.getAttribute(k) === v : el.getAttribute(k) !== null;
  }) && Boolean(mt || seg);
};
const matchSel = (el, sel) => String(sel || '').split(',').some((ch) => {
  const ps = ch.trim().split(/\s+/).filter(Boolean);
  if (!ps.length || !matchOne(el, ps.at(-1))) return false;
  let cur = el.parentNode;
  for (let i = ps.length - 2; i >= 0; i--) { while (cur && !matchOne(cur, ps[i])) cur = cur.parentNode; if (!cur) return false; cur = cur.parentNode; }
  return true;
});

function parseHtml(html, root, doc) {
  const stack = [root];
  for (const m of String(html || '').matchAll(/<!--[\s\S]*?-->|<\/([a-zA-Z0-9-]+)>|<([a-zA-Z0-9-]+)((?:\s+[^<>]*)?)(\/?)>|([^<]+)/g)) {
    if (m[1]) { if (stack.length > 1) stack.pop(); }
    else if (m[2]) {
      const el = doc.createElement(m[2]);
      for (const a of (m[3] || '').matchAll(/([a-zA-Z0-9:-]+)(?:="([^"]*)")?/g)) el.setAttribute(a[1], a[2] ?? '');
      stack.at(-1).appendChild(el);
      if (!m[4] && !VOID_TAGS.has(m[2].toLowerCase())) stack.push(el);
    } else if (m[5]) stack.at(-1)._text += m[5];
  }
}

function createRegressionDom() {
  const doc = { activeElement: null, defaultView: null, _l: [] };
  class El {
    constructor(tag = 'div', attrs = {}, parent = null) {
      Object.assign(this, {
        nodeType: 1, tagName: tag.toUpperCase(), ownerDocument: doc, id: '', _cls: new Set(), _attrs: new Map(),
        dataset: {}, children: [], parentNode: null, _text: '', _l: [], value: '', selectionStart: 0, selectionEnd: 0,
        scrollTop: 0, scrollLeft: 0, scrollWidth: 100, scrollHeight: 40, clientWidth: 100, offsetWidth: 300,
        style: { display: '', height: '', overflow: '', overflowY: '', zIndex: '', setProperty(k, v) { this[k] = String(v); }, getPropertyValue(k) { return this[k] ?? ''; } },
      });
      this.classList = {
        add: (...cs) => cs.forEach((c) => c && this._cls.add(c)), remove: (...cs) => cs.forEach((c) => this._cls.delete(c)),
        contains: (c) => this._cls.has(c),
        toggle: (c, f) => (f === undefined ? (this._cls.has(c) ? (this._cls.delete(c), false) : (this._cls.add(c), true)) : (f ? (this._cls.add(c), true) : (this._cls.delete(c), false))),
      };
      for (const [k, v] of Object.entries(attrs)) this.setAttribute(k, v);
      parent?.appendChild(this);
    }
    get className() { return [...this._cls].join(' '); } set className(v) { this._cls = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
    get textContent() { return (this._text || '') + this.children.map((c) => c.textContent).join(''); } set textContent(v) { this.children = []; this._rawHtml = null; this._text = String(v ?? ''); }
    get innerHTML() { return this._rawHtml ?? (this._text || ''); } set innerHTML(h) { this.children = []; this._text = ''; this._rawHtml = String(h ?? ''); parseHtml(h, this, doc); }
    get isConnected() { for (let p = this; p; p = p.parentNode) if (p === doc.documentElement) return true; return false; }
    setAttribute(k, v) { const sv = String(v); this._attrs.set(k, sv); if (k === 'id') this.id = sv; else if (k === 'class') this.className = sv; else if (k === 'value') this.value = sv; else if (k.startsWith('data-')) this.dataset[toCamel(k.slice(5))] = sv; }
    getAttribute(k) { return k === 'id' ? (this.id || null) : k === 'class' ? (this.className || null) : (k.startsWith('data-') && this.dataset[toCamel(k.slice(5))] !== undefined) ? this.dataset[toCamel(k.slice(5))] : (this._attrs.get(k) ?? null); }
    removeAttribute(k) { this._attrs.delete(k); }
    appendChild(c) { if (!c) return c; if (c.tagName === '#FRAG') { c.children.slice().forEach((x) => this.appendChild(x)); return c; } c.remove?.(); c.parentNode = this; this.children.push(c); return c; }
    remove() { const a = this.parentNode?.children; if (a) { const i = a.indexOf(this); if (i >= 0) a.splice(i, 1); this.parentNode = null; } }
    contains(o) { for (let c = o; c; c = c.parentNode) if (c === this) return true; return false; }
    focus() { doc.activeElement = this; } select() {} setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; }
    getBoundingClientRect() { return { left: 0, right: 360, top: 0, bottom: 600, width: 360, height: 600 }; }
    matches(sel) { return matchSel(this, sel); } closest(sel) { for (let c = this; c?.nodeType === 1; c = c.parentNode) if (c.matches(sel)) return c; return null; }
    querySelectorAll(sel) { const out = []; const w = (n) => { for (const c of n.children) { if (c.matches(sel)) out.push(c); w(c); } }; w(this); return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(t, fn, opt) { this._l.push({ t, fn, cap: typeof opt === 'boolean' ? opt : Boolean(opt?.capture) }); }
    removeEventListener(t, fn, opt) { const cap = typeof opt === 'boolean' ? opt : Boolean(opt?.capture); this._l = this._l.filter((x) => !(x.t === t && x.fn === fn && x.cap === cap)); }
    dispatchEvent(ev) {
      const e = ev && typeof ev === 'object' ? ev : { type: String(ev) };
      e.target ??= this; e.bubbles ??= true; e.preventDefault ??= () => { e.defaultPrevented = true; }; e.stopPropagation ??= () => { e._stop = true; };
      for (let c = this; c && !e._stop; c = c.parentNode) for (const h of [...c._l]) if (h.t === e.type && !h.cap) { e.currentTarget = c; h.fn.call(c, e); }
      return !e.defaultPrevented;
    }
  }
  doc.createElement = (t) => new El(t); doc.createDocumentFragment = () => new El('#frag');
  doc.documentElement = new El('html'); doc.body = new El('body', {}, doc.documentElement);
  doc.querySelector = (s) => doc.documentElement.querySelector(s); doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s); doc.getElementById = (id) => doc.documentElement.querySelector(`#${id}`);
  doc.addEventListener = (t, fn, opt) => doc._l.push({ t, fn, cap: typeof opt === 'boolean' ? opt : Boolean(opt?.capture) });
  doc.removeEventListener = (t, fn, opt) => { const cap = typeof opt === 'boolean' ? opt : Boolean(opt?.capture); doc._l = doc._l.filter((x) => !(x.t === t && x.fn === fn && x.cap === cap)); };

  const jq = (arg) => {
    const arr = !arg ? [] : typeof arg === 'string' ? (arg.trim().startsWith('<') ? (() => { const d = new El('div'); d.innerHTML = arg; return d.children; })() : doc.querySelectorAll(arg)) : arg.nodeType ? [arg] : Array.isArray(arg) ? arg : arg[0] ? [arg[0]] : [];
    const o = Object.assign([...new Set(Array.from(arr).filter(Boolean))], {
      first: () => jq(o.slice(0, 1)), last: () => jq(o.length ? [o.at(-1)] : []), not: (s) => jq(Array.prototype.filter.call(o, (e) => !e.matches(s))), find: (s) => jq(o.flatMap((e) => e.querySelectorAll(s))),
      closest: (s) => jq(o.map((e) => e.closest(s))), parent: () => jq(o.map((e) => e.parentNode)),
      filter: (fn) => jq(Array.prototype.filter.call(o, (e, i) => (typeof fn === 'function' ? fn.call(e, i, e) : e.matches(fn)))),
      each: (fn) => (o.forEach((e, i) => fn.call(e, i, e)), o), empty: () => (o.forEach((e) => { e.children = []; e._text = ''; e._rawHtml = null; }), o),
      append: (...cs) => (o[0] && cs.forEach((c) => (typeof c === 'string' ? (() => { const d = new El('div'); d.innerHTML = c; d.children.forEach((x) => o[0].appendChild(x)); })() : jq(c).forEach((x) => o[0].appendChild(x)))), o),
      appendTo: (t) => (jq(t)[0]?.appendChild(o[0]), o), remove: () => (o.forEach((e) => e.remove()), o),
      hasClass: (c) => o.some((e) => e.classList.contains(c)), addClass: (c) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.add(k))), o),
      removeClass: (c) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.remove(k))), o),
      toggleClass: (c, f) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.toggle(k, f))), o),
      attr: (k, v) => (v === undefined ? o[0]?.getAttribute(k) : (o.forEach((e) => e.setAttribute(k, v)), o)),
      prop: (k, v) => (v === undefined ? o[0]?.[k] : (o.forEach((e) => { e[k] = v; }), o)),
      val: (v) => (v === undefined ? (o[0]?.value ?? '') : (o.forEach((e) => { e.value = String(v); }), o)),
      text: (v) => (v === undefined ? (o[0]?.textContent ?? '') : (o.forEach((e) => { e.textContent = String(v); }), o)),
      html: (v) => (v === undefined ? (o[0]?.innerHTML ?? '') : (o.forEach((e) => { e.innerHTML = String(v); }), o)),
      css: (k, v) => (typeof k === 'object' ? (o.forEach((e) => Object.assign(e.style, k)), o) : typeof v === 'string' ? (o.forEach((e) => { e.style[k] = v; }), o) : (o[0]?.style?.[k] ?? '')),
      show: () => (o.forEach((e) => { e.style.display = ''; }), o), hide: () => (o.forEach((e) => { e.style.display = 'none'; }), o),
      toggle: (f) => (f === undefined ? o : (f ? o.show() : o.hide())), stop: () => o, fadeIn: () => o.show(), fadeOut: () => o.hide(),
      focus: () => (o[0]?.focus(), o), trigger: (t) => (o.forEach((e) => e.dispatchEvent({ type: t })), o),
      is: (s) => (s === ':visible' ? Boolean(o[0] && o[0].style.display !== 'none') : false), on: () => o, off: () => o,
    });
    return o;
  };
  const win = { document: doc, parent: null, localStorage: globalThis.localStorage, setTimeout, clearTimeout, getComputedStyle: (el) => ({ overflowX: el?.style?.overflowX || '' }), addEventListener: (t, h, o) => doc.addEventListener(t, h, o), removeEventListener: (t, h, o) => doc.removeEventListener(t, h, o) };
  win.parent = win; doc.defaultView = win;
  return { doc, win, jq, El };
}

before(async () => {
  Object.assign(console, { log: (...a) => capturedLogs.push(a.join(' ')), info: (...a) => capturedLogs.push(a.join(' ')), debug: (...a) => capturedLogs.push(a.join(' ')) });
  const storage = { getItem: (k) => (env.lsMap.has(k) ? env.lsMap.get(k) : null), setItem: (k, v) => env.lsMap.set(k, String(v)), removeItem: (k) => env.lsMap.delete(k), clear: () => env.lsMap.clear() };
  Object.assign(globalThis, {
    localStorage: storage, SillyTavern: { getContext: () => ({ name1: '漂泊者' }) }, toastr: { info() {}, success() {}, warning() {}, error() {} },
    Event: class { constructor(type, opts = {}) { this.type = type; this.bubbles = Boolean(opts.bubbles); } },
    getVariables: (o) => (o?.type === 'chat' ? env.chatVars : o?.type === 'global' ? env.globalVars : clone(env.mvuData)),
    insertOrAssignVariables: async (p, o) => { Object.assign(o?.type === 'global' ? env.globalVars : env.chatVars, clone(p)); },
    Mvu: { getMvuData: () => clone(env.mvuData), replaceMvuData: async (n) => { env.mvuData = clone(n); } },
  });
  ({ stripComments } = await import('../tools/verify.mjs'));
  ({ ALLOWED_GLOBAL_KEYS } = await import('../shared/contracts/registry.js'));
  ({ DisposableStore } = await import('../shared/utils/dom.js'));
  storeKit = await import('../packages/terminal/core/services/store-kit.js');
  ({ uiState } = await import('../packages/terminal/core/state.js'));
  ({ resetOverlayStack } = await import('../packages/terminal/ui/kit/overlay-stack.js'));
  emojiPanelUi = await import('../packages/terminal/ui/emoji-panel-ui.js');
  chatActionsUi = await import('../packages/terminal/ui/chat-actions-ui.js');
  chatViewUi = await import('../packages/terminal/ui/chat-view-ui.js');
  chatMentionUi = await import('../packages/terminal/ui/chat-mention-ui.js');
  chatComposerUi = await import('../packages/terminal/ui/chat-composer-ui.js');
});

beforeEach(() => {
  env.lsMap.clear();
  env.chatVars = { feixun_logs: {}, fx_groups: {}, fx_unread: {}, fx_manual_emoji_groups: [] };
  env.globalVars = { fx_global_config: {}, fx_recent_emojis: [], fx_favorite_emojis: [] };
  env.mvuData = { stat_data: { 世界: { 当前时间: '新历624年 3月12日 周三 12:00', 所在地点: '今州城' }, 剧情: { 剧情权重: 0 }, 角色: { 秧秧: { 联系方式: true } } } };
});

after(() => {
  try { resetOverlayStack?.('test-end'); } catch {}
  try { storeKit?.runAllRuntimeResets?.('test-end'); } catch {}
  if (ALLOWED_GLOBAL_KEYS) delete globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME];
  Object.assign(console, origConsole);
});

test('全域架构守卫：零原生弹窗/core DOM/PVP/内联事件/@import/.trigger/跨前缀与样式阈值', () => {
  const inlineRe = /\bon(?:click|dblclick|change|input|submit|focus|blur|keydown|keyup|keypress|mousedown|mouseup|mouseenter|mouseleave|mouseover|mouseout|touchstart|touchend|touchmove|load|error)\s*=/i;
  const kfMap = new Map();
  let importantTotal = 0;

  for (const file of walkTerminalFiles()) {
    const rel = path.relative(TERMINAL_DIR, file).replace(/\\/g, '/');
    const raw = fs.readFileSync(file, 'utf8');
    const isCss = file.endsWith('.css');
    const isHtml = file.endsWith('.html');
    const cleaned = stripComments(raw, isHtml);

    if (rel !== 'core/host-env.js') {
      assert.equal(/\b(?:hostConfirm|hostPrompt|window\.confirm|window\.prompt)\b/.test(cleaned), false, `${rel} 残留旧弹窗调用`);
    }
    if (rel.startsWith('core/') && rel !== 'core/host-env.js') {
      assert.equal(/#fx-|getJQ\(/.test(cleaned), false, `${rel} 违规在 core/ 访问终端 DOM`);
    }
    assert.equal(raw.includes('PVP') || /\bPVP\b/i.test(raw), false, `${rel} 含违禁 PVP 文案`);
    assert.equal(inlineRe.test(cleaned), false, `${rel} 含禁止使用的内联事件属性`);
    assert.equal(/\.trigger\(\s*['"](?:input|change)['"]\s*\)/.test(cleaned), false, `${rel} 残留 jQuery .trigger('input'|'change')`);
    if (isCss || rel === 'ui/styles-bundle.js') {
      assert.equal(/@import\b/i.test(cleaned), false, `${rel} 禁止使用 CSS @import`);
      importantTotal += (raw.match(/!important\b/g) || []).length;
      for (const m of cleaned.matchAll(/@keyframes\s+([a-zA-Z0-9_-]+)/g)) {
        if (!kfMap.has(m[1])) kfMap.set(m[1], []);
        kfMap.get(m[1]).push(rel);
      }
    }
    if (!/^moments[-.]/.test(path.basename(rel))) {
      const crossHit = cleaned.match(/\.(?:fx-mom-scene-photo|fx-mom-photo-img|fx-mom-digest-item)\b/);
      assert.equal(Boolean(crossHit), false, `${rel} 存在跨前缀借壳: ${crossHit?.[0] || ''}`);
    }
  }
  const dupKf = [...kfMap.entries()].filter(([, locs]) => locs.length > 1);
  assert.deepEqual(dupKf, [], `存在重名 @keyframes: ${JSON.stringify(dupKf)}`);
  assert.ok(importantTotal <= 480, `全终端 !important 总数 ${importantTotal} 超过上限 480`);
});

test('[P0-1] fxRenderEmojiPanel 非管理态默认渲染与搜索态渲染均正常触发 buildEmojiSearchResults 且无 ReferenceError', async () => {
  const { doc, win, jq, El } = createRegressionDom();
  Object.assign(globalThis, { window: win, document: doc, $: jq });
  const panel = new El('div', { id: 'fx-main-panel' }, doc.body);
  new El('div', { id: 'fx-emoji-panel' }, panel);
  new El('textarea', { id: 'fx-input' }, panel);

  Object.assign(uiState, { emojiManageMode: false, emojiSearchOpen: false, emojiSearchQuery: '', activeEmojiTabId: null });
  emojiPanelUi.fxSetEmojiPickerContext(null);
  emojiPanelUi.fxRenderEmojiPanel('秧秧', true);
  assert.match(doc.getElementById('fx-emoji-hdr-title').textContent, /^咕咕河豚/);
  assert.ok(doc.querySelectorAll('#fx-emoji-body .fx-emoji-card').length > 0);

  uiState.emojiSearchOpen = true;
  const searchInp = doc.getElementById('fx-emoji-search-input');
  searchInp.value = '庆祝';
  searchInp.dispatchEvent({ type: 'input' });
  assert.match(doc.getElementById('fx-emoji-hdr-title').textContent, /^咕咕河豚/);
  await new Promise((r) => setTimeout(r, 180));
  assert.match(doc.getElementById('fx-emoji-hdr-title').textContent, /^搜索结果 \(\d+\)/);
  const hitCards = doc.querySelectorAll('#fx-emoji-body .fx-emoji-card');
  assert.ok(hitCards.length >= 1 && hitCards.every((c) => String(c.dataset.emojiFullKey || '').includes('庆祝')));

  searchInp.value = '';
  searchInp.dispatchEvent({ type: 'input' });
  assert.match(doc.getElementById('fx-emoji-hdr-title').textContent, /^咕咕河豚/);
  assert.ok(doc.querySelectorAll('#fx-emoji-body .fx-emoji-card').length > 0);

  searchInp.value = '冒泡';
  searchInp.dispatchEvent({ type: 'input' });
  assert.match(doc.getElementById('fx-emoji-hdr-title').textContent, /^咕咕河豚/);
  searchInp.dispatchEvent({ type: 'keydown', key: 'Enter' });
  assert.match(doc.getElementById('fx-emoji-hdr-title').textContent, /^搜索结果 \(\d+\)/);
  const enterHits = doc.querySelectorAll('#fx-emoji-body .fx-emoji-card');
  assert.ok(enterHits.length >= 1 && enterHits.every((c) => String(c.dataset.emojiFullKey || '').includes('冒泡')));

  doc.getElementById('fx-emoji-search-clear').dispatchEvent({ type: 'click' });
  assert.equal(searchInp.value, '');
  assert.match(doc.getElementById('fx-emoji-hdr-title').textContent, /^咕咕河豚/);
});

test('[P1-4] 聊天输入侧各调用点派发原生 input 事件可触发原生 addEventListener 监听', () => {
  const { doc, win, jq, El } = createRegressionDom();
  Object.assign(globalThis, { window: win, document: doc, $: jq });
  const panel = new El('div', { id: 'fx-main-panel' }, doc.body);
  const chatView = new El('div', { id: 'fx-view-chat', class: 'fx-view active' }, panel);
  const mk = (tag, id, p = chatView) => new El(tag, { id }, p);
  ['fx-chat-area', 'fx-scroll-bottom-btn', 'fx-batch-bar', 'fx-batch-count', 'fx-batch-selectall', 'fx-batch-delete', 'fx-batch-cancel',
    'fx-reply-bar', 'fx-reply-bar-text', 'fx-reply-bar-close', 'fx-attach-bar', 'fx-emoji-panel', 'fx-mention-panel', 'fx-input-mirror',
    'fx-newline-btn', 'fx-send-btn', 'fx-send-icon', 'fx-quiet-badge', 'fx-plus-drawer', 'fx-plus-toggle', 'fx-plus-photo-btn', 'fx-plus-loc-btn', 'fx-plus-pay-btn',
  ].forEach((id) => mk('div', id));
  const inputEl = mk('textarea', 'fx-input');

  env.chatVars.fx_groups.group_p14 = { id: 'group_p14', name: '测试群', members: ['今汐', '秧秧', '漂泊者'] };
  env.chatVars.feixun_logs.group_p14 = [{ msgId: 'No.1', isUser: false, senderName: '今汐', content: '茶馆见', type: 'text' }];
  uiState.currentChatChar = 'group_p14';

  const store = new DisposableStore();
  let nativeInputHits = 0;
  store.listen(inputEl, 'input', () => { nativeInputHits++; });
  chatViewUi.bindChatViewEvents(store);
  chatMentionUi.bindChatMentionEvents(store);
  chatComposerUi.bindChatComposerEvents(store);

  chatActionsUi.fxRestoreDraftFromMessages('group_p14', [{ content: '第一行\n第二行', type: 'text' }], new Set());
  assert.equal(nativeInputHits, 1);

  chatActionsUi.fxSetPendingReply('group_p14', 'No.1');
  assert.ok(nativeInputHits >= 2);

  chatMentionUi.insertMentionToken('秧秧', false);
  assert.ok(nativeInputHits >= 3);
  assert.match(doc.getElementById('fx-input-mirror').innerHTML || doc.getElementById('fx-input-mirror').textContent, /秧秧/);

  chatComposerUi.openChatLocationModal();
  doc.getElementById('fx-cl-input').value = '黑海岸';
  doc.querySelector('#fx-chat-loc-modal .fx-cl-confirm').dispatchEvent({ type: 'click' });
  assert.ok(nativeInputHits >= 4);

  emojiPanelUi.fxSetEmojiPickerContext(null);
  emojiPanelUi.fxRenderEmojiPanel('group_p14', true);
  doc.querySelector('#fx-emoji-body .fx-emoji-card').dispatchEvent({ type: 'click' });
  assert.ok(nativeInputHits >= 5);
  assert.match(inputEl.value, /\[表情:/);
  store.dispose();
});

test('[P2-6] registerRuntimeResettable 区分 scope: teardown vs both，切聊不清理常驻 DOM 监听', () => {
  const [teardownCalls, bothCalls, defaultCalls] = [[], [], []];
  const unregTd = storeKit.registerRuntimeResettable('test:r4-teardown', (r) => teardownCalls.push(r), { scope: 'teardown' });
  const unregBoth = storeKit.registerRuntimeResettable('test:r4-both', (r) => bothCalls.push(r), { scope: 'both' });
  const unregDef = storeKit.registerRuntimeResettable('test:r4-default', (r) => defaultCalls.push(r));
  try {
    storeKit.runAllRuntimeResets('chat_changed');
    assert.deepEqual(teardownCalls, [], 'chat_changed 不应触发 scope: teardown 的常驻 DOM 监听清理器');
    assert.deepEqual(bothCalls, ['chat_changed']);
    assert.deepEqual(defaultCalls, ['chat_changed']);

    storeKit.runAllRuntimeResets('teardown');
    assert.deepEqual(teardownCalls, ['teardown']);
    assert.deepEqual(bothCalls, ['chat_changed', 'teardown']);
    assert.deepEqual(defaultCalls, ['chat_changed', 'teardown']);
  } finally {
    unregTd(); unregBoth(); unregDef();
  }
});

test('openChat 自动滚至最新消息：气泡行禁用 content-visibility，进会话稳态贴底且上滚即刻解除贴底锁', async () => {
  const shellChatCss = stripComments(fs.readFileSync(path.join(TERMINAL_DIR, 'ui/styles/shell-chat.css'), 'utf8'), false);
  const msgRowRule = shellChatCss.match(/\.fx-msg-row\s*\{[^}]*\}/)?.[0] || '';
  assert.ok(msgRowRule.length > 0, 'shell-chat.css 应包含 .fx-msg-row 规则');
  assert.equal(/content-visibility\s*:\s*auto/i.test(msgRowRule), false, '.fx-msg-row 禁止启用 content-visibility: auto 以免破坏滚底高度计算');

  const { doc, win, jq, El } = createRegressionDom();
  Object.assign(globalThis, { window: win, document: doc, $: jq });
  const panel = new El('div', { id: 'fx-main-panel' }, doc.body);
  const chatView = new El('div', { id: 'fx-view-chat', class: 'fx-view active' }, panel);
  const mk = (tag, id, p = chatView) => new El(tag, { id }, p);
  const areaEl = mk('div', 'fx-chat-area');
  const scrollBtnEl = mk('div', 'fx-scroll-bottom-btn');
  ['fx-batch-bar', 'fx-batch-count', 'fx-batch-selectall', 'fx-batch-delete', 'fx-batch-cancel',
    'fx-reply-bar', 'fx-reply-bar-text', 'fx-reply-bar-close', 'fx-attach-bar', 'fx-emoji-panel', 'fx-mention-panel', 'fx-input-mirror',
    'fx-newline-btn', 'fx-send-btn', 'fx-send-icon', 'fx-quiet-badge', 'fx-plus-drawer', 'fx-plus-toggle', 'fx-plus-photo-btn', 'fx-plus-loc-btn', 'fx-plus-pay-btn',
  ].forEach((id) => mk('div', id));
  mk('textarea', 'fx-input');

  areaEl.clientHeight = 300;
  areaEl.scrollHeight = 520;
  areaEl.scrollTop = 0;

  let onAreaResize, observerDisconnected = false;
  win.ResizeObserver = class {
    constructor(callback) { onAreaResize = callback; }
    observe(target) { assert.equal(target, areaEl); }
    disconnect() { observerDisconnected = true; }
  };
  const totalMsgs = (uiState.pageSize || 30) + 10;
  env.chatVars.feixun_logs['秧秧'] = Array.from({ length: totalMsgs }, (_, idx) => ({
    msgId: `m-${idx + 1}`,
    isUser: idx % 2 === 0,
    senderName: idx % 2 === 0 ? '漂泊者' : '秧秧',
    content: `测试消息 ${idx + 1}`,
    gameTime: '新历624年 3月12日 周三 12:00',
    type: 'text',
  }));

  const store = new DisposableStore();
  chatViewUi.bindChatViewEvents(store);
  try {
    await chatViewUi.openChat('秧秧');
    assert.equal(areaEl.scrollTop, 520, 'openChat 同步阶段应滚至当前底部');
    assert.equal(scrollBtnEl.classList.contains('is-show'), false);

    // 模拟开场过渡/异步内容撑高容器，且中间态意外落在顶部阈值内
    areaEl.scrollHeight = 980;
    areaEl.scrollTop = 12;
    areaEl.dispatchEvent({ type: 'scroll' });
    await new Promise((r) => setTimeout(r, 90));
    assert.equal(areaEl.scrollTop, 980, '稳态贴底窗口内撑高后应自动补齐贴底');
    assert.equal(uiState.loadedCount['秧秧'], uiState.pageSize, '刚进入会话时的中间滚动态不应误触历史记录分页');
    assert.equal(scrollBtnEl.classList.contains('is-show'), false);

    // 再次进入会话后用户主动上滚（wheel deltaY < 0），贴底锁与图片 load 补滚应立即让位
    areaEl.scrollHeight = 1200;
    await chatViewUi.openChat('秧秧');
    assert.equal(areaEl.scrollTop, 1200);
    areaEl.scrollTop = 320;
    areaEl.dispatchEvent({ type: 'wheel', deltaY: -120 });
    for (const h of [...areaEl._l]) {
      if (h.t === 'load' && h.cap) h.fn.call(areaEl, { type: 'load', target: areaEl });
    }
    await new Promise((r) => setTimeout(r, 95));
    assert.equal(areaEl.scrollTop, 320, '用户主动上滚后不应被后续定时器或图片 load 拉回底部');

    const fireLoad = () => {
      for (const h of [...areaEl._l]) if (h.t === 'load' && h.cap) h.fn.call(areaEl, { type: 'load', target: areaEl });
    };
    const fireKey = (key, target = areaEl, shiftKey = false) => {
      for (const h of [...doc._l]) if (h.t === 'keydown') h.fn({ key, target, shiftKey });
    };
    for (const input of ['wheel', 'touchmove', 'pointerdown', 'PageUp', 'Home', 'ArrowUp', ' ']) {
      await chatViewUi.openChat('秧秧');
      if (['PageUp', 'Home', 'ArrowUp', ' '].includes(input)) fireKey(input, areaEl, input === ' ');
      else areaEl.dispatchEvent({ type: input, deltaY: -120, clientX: 350, pointerType: 'mouse' });
      // 浏览器会把 scrollTop 限制在 scrollHeight - clientHeight；这里只上翻 80px。
      areaEl.scrollTop = 820;
      fireLoad();
      assert.equal(areaEl.scrollTop, 820, `${input} 应立即阻止图片加载补滚`);
      areaEl.dispatchEvent({ type: 'scroll' });
      await new Promise((r) => setTimeout(r, 250));
      fireLoad();
      assert.equal(areaEl.scrollTop, 820, `${input} 后接近底部仍应保留阅读位置，包括 220ms 定时器`);
      assert.equal(uiState.loadedCount['秧秧'], uiState.pageSize);
    }

    // 在输入框使用导航键不应抢占聊天滚动；没有主动上翻时继续跟随延迟图片。
    await chatViewUi.openChat('秧秧');
    areaEl.dispatchEvent({ type: 'pointerdown', clientX: 50, pointerType: 'mouse' });
    areaEl.dispatchEvent({ type: 'pointerup', clientX: 50, pointerType: 'mouse' });
    areaEl.scrollHeight = 1300;
    fireLoad();
    assert.equal(areaEl.scrollTop, 1300, '普通点击气泡不能关闭延迟图片贴底');
    fireKey('Home', doc.getElementById('fx-input'));
    areaEl.scrollHeight = 1400;
    fireLoad();
    assert.equal(areaEl.scrollTop, 1400);

    // 手动翻阅后，回到实际底部（而非 100px 阈值内）才重新跟随。
    areaEl.dispatchEvent({ type: 'touchmove' });
    areaEl.scrollTop = 1100;
    areaEl.dispatchEvent({ type: 'scroll' });
    await new Promise((r) => setTimeout(r, 30));
    areaEl.scrollHeight = 1600;
    fireLoad();
    assert.equal(areaEl.scrollTop, 1600);

    for (const key of ['End', 'ArrowDown', 'PageDown', ' ']) {
      areaEl.scrollTop = areaEl.scrollHeight - areaEl.clientHeight;
      fireKey(key);
      areaEl.scrollHeight += 100;
      fireLoad();
      assert.equal(areaEl.scrollTop, areaEl.scrollHeight, `${key} 在底部不应关闭图片跟随`);
    }

    // 键盘挤小聊天区时，先发生的 scroll 不能丢掉点输入框前的底部状态。
    await chatViewUi.openChat('秧秧');
    await new Promise((r) => setTimeout(r, 250));
    const composer = doc.getElementById('fx-input');
    areaEl.dispatchEvent({ type: 'touchmove' });
    areaEl.scrollTop = areaEl.scrollHeight - areaEl.clientHeight - 80;
    composer.dispatchEvent({ type: 'touchstart' });
    composer.focus(); composer.dispatchEvent({ type: 'focus' });
    areaEl.scrollTop = areaEl.scrollHeight - areaEl.clientHeight;
    areaEl.clientHeight = 120;
    areaEl.dispatchEvent({ type: 'scroll' });
    await new Promise((r) => setTimeout(r, 30));
    onAreaResize();
    assert.equal(areaEl.scrollTop, areaEl.scrollHeight, '键盘缩小区域后仍应跟随底部');
    areaEl.scrollTop = areaEl.scrollHeight - 120; areaEl.clientHeight = 90;
    areaEl.dispatchEvent({ type: 'scroll' });
    await new Promise((r) => setTimeout(r, 30));
    onAreaResize();
    assert.equal(areaEl.scrollTop, areaEl.scrollHeight, '键盘连续动画应继续贴底');
    areaEl.dispatchEvent({ type: 'touchmove' }); areaEl.scrollTop = 200;
    onAreaResize();
    await new Promise((r) => setTimeout(r, 350));
    assert.equal(areaEl.scrollTop, 200, '键盘展开期间主动上翻应立即取消跟随');
    composer.dispatchEvent({ type: 'blur' }); composer.dispatchEvent({ type: 'touchstart' });
    composer.dispatchEvent({ type: 'focus' }); onAreaResize();
    await new Promise((r) => setTimeout(r, 350));
    assert.equal(areaEl.scrollTop, 200, '查看历史时点输入框不应跳到底部');
    areaEl.clientHeight = 300;

    // 主动翻到顶部仍能分页，开场贴底限制不能吞掉此次滚动。
    await chatViewUi.openChat('秧秧');
    areaEl.dispatchEvent({ type: 'pointerdown', clientX: 350, pointerType: 'mouse' });
    areaEl.scrollTop = 0;
    areaEl.dispatchEvent({ type: 'scroll' });
    await new Promise((r) => setTimeout(r, 150));
    assert.ok(uiState.loadedCount['秧秧'] > uiState.pageSize);

    await chatViewUi.openChat('秧秧');
    const quotedRow = areaEl.querySelector(`[data-row-msgid="m-${totalMsgs}"]`);
    assert.ok(quotedRow);
    quotedRow.scrollIntoView = () => { areaEl.scrollTop = 320; areaEl.dispatchEvent({ type: 'scroll' }); };
    const quote = new El('div', { class: 'fx-msg-quote', 'data-char': '秧秧', 'data-target-msgid': `m-${totalMsgs}` }, areaEl);
    quote.dispatchEvent({ type: 'click' });
    await new Promise((r) => setTimeout(r, 250));
    fireLoad();
    assert.equal(areaEl.scrollTop, 320, '引用定位后不应被开场补滚覆盖');

    await chatViewUi.openChat('秧秧');
    store.dispose();
    assert.ok(observerDisconnected, '销毁界面应解除聊天区域尺寸监听');
    areaEl.scrollTop = 200;
    await new Promise((r) => setTimeout(r, 250));
    assert.equal(areaEl.scrollTop, 200, '销毁界面后不得残留贴底定时器');
  } finally {
    store.dispose();
  }
});

test('飞讯分页防连环加载与被隐藏消息小眼睛独立悬浮可见性回归', async () => {
  const shellCss = fs.readFileSync(path.join(TERMINAL_DIR, 'ui/styles/shell-chat.css'), 'utf8');
  assert.match(shellCss, /#fx-chat-area\s*\{[^}]*overflow-anchor:\s*none;/, '#fx-chat-area 必须禁用原生 scroll anchoring 避免与分页回正冲突');
  const panelHtml = fs.readFileSync(path.join(TERMINAL_DIR, 'ui/templates/panel.html'), 'utf8');
  assert.match(panelHtml, /<div id="fx-chat-area"><\/div>\s*<div class="fx-scroll-bottom-anchor"><div id="fx-scroll-bottom-btn">/, '回到底部按钮应通过零高度锚点紧贴消息区底边，自动避让多选栏/引用栏/附件栏与可调输入区');
  assert.match(shellCss, /\.fx-scroll-bottom-anchor\s*\{[^}]*position:\s*relative;[^}]*height:\s*0;/, '零高度定位锚点不得占用布局空间');
  assert.match(shellCss, /#fx-scroll-bottom-btn\s*\{[^}]*bottom:\s*16px;/, '回到底部按钮应始终悬浮在消息区底边上方 16px');
  assert.doesNotMatch(shellCss, /#fx-chat-area\.fx-batch-mode\s*\+\s*#fx-scroll-bottom-btn/, '不得再硬编码多选栏回到底部偏移');
  const appearCss = fs.readFileSync(path.join(TERMINAL_DIR, 'ui/styles/chat-appearance.css'), 'utf8');
  assert.match(shellCss, /#fx-chat-area\s+\.fx-msg-sender\s*>\s*\.fx-msg-hidden-tag,\s*[\r\n]+\s*#fx-chat-area\s+\.fx-msg-poke-wrapper\s*>\s*\.fx-msg-hidden-tag\s*\{[^}]*opacity:\s*0;[^}]*pointer-events:\s*none;/, '飞讯普通消息与系统消息小眼睛默认必须隐藏，仅悬浮时显示');
  assert.match(shellCss, /#fx-chat-area\s+\.fx-msg-poke-wrapper\s*>\s*\.fx-msg-hidden-tag\s*\{[^}]*position:\s*absolute;[^}]*right:\s*4px;/, '系统消息小眼睛应绝对定位悬浮在最右侧，不得把居中系统消息挤偏');
  assert.match(shellCss, /#fx-chat-area\s+\.fx-msg-poke-wrapper\s*>\s*\.fx-msg-hidden-tag\s*\+\s*\.fx-poke-delete\s*\{[^}]*right:\s*22px;/, '系统消息有小眼睛时删除按钮应让位至小眼睛左侧');
  assert.match(shellCss, /\.fx-poke-delete\s*\{[^}]*position:\s*absolute;/, '系统消息删除按钮应绝对定位在右侧，保持系统消息严格居中');
  assert.match(shellCss, /#fx-chat-area\s+\.fx-msg-poke-wrapper:hover\s*>\s*\.fx-msg-hidden-tag\s*\{[^}]*opacity:\s*0\.68;/, '小眼睛作为非按钮提示标识，悬浮时应保持清晰易辨的半透明');
  assert.doesNotMatch(appearCss, /\.fx-msg-hidden-tag/, '小眼睛不得套用壁纸胶囊按钮底框');

  const { buildChatMsgRowHtml } = await import('../packages/terminal/ui/chat-view-render.js');
  const html = buildChatMsgRowHtml({
    msg: { msgId: 'm1', isUser: false, senderName: '秧秧', content: '短消息', gameTime: '新历624年 10月13日 周日 14:25', type: 'text' },
    index: 0,
    totalCount: 30,
    charKey: '秧秧',
    isGroup: false,
    userName: '漂泊者',
    userAvatar: '',
    bm: false,
    lastUserIndex: -1,
    fxHiddenFromIdx: 20,
    isTimeValid: true,
    favEmojiSet: new Set(),
    animClass: '',
  });
  assert.match(
    html,
    /<span>秧秧<\/span><div class="fx-msg-actions">[\s\S]*?<\/div><span class="fx-msg-time[^>]*>[^<]*<\/span><i class="fa-solid fa-eye-slash fx-msg-hidden-tag"[^>]*><\/i><\/div>/,
    '他人消息的隐藏小眼睛应位于最右侧（时间外侧），既不混入名称也不被时间裁切'
  );
  const mineHtml = buildChatMsgRowHtml({
    msg: { msgId: 'm2', isUser: true, senderName: '漂泊者', content: '我发的消息', gameTime: '新历624年 10月13日 周日 14:26', type: 'text' },
    index: 0,
    totalCount: 30,
    charKey: '秧秧',
    isGroup: false,
    userName: '漂泊者',
    userAvatar: '',
    bm: false,
    lastUserIndex: -1,
    fxHiddenFromIdx: 20,
    isTimeValid: true,
    favEmojiSet: new Set(),
    animClass: '',
  });
  assert.match(
    mineHtml,
    /<div class="fx-msg-sender mine"><i class="fa-solid fa-eye-slash fx-msg-hidden-tag"[^>]*><\/i><span class="fx-msg-time[^>]*>[^<]*<\/span><div class="fx-msg-actions">[\s\S]*?<\/div><span>漂泊者<\/span><\/div>/,
    '我方消息的隐藏小眼睛应位于最左侧（时间外侧）'
  );
  assert.doesNotMatch(
    html,
    /<span class="fx-msg-time[^>]*>[^<]*fx-msg-hidden-tag/,
    '隐藏小眼睛不得放在可截断的 .fx-msg-time 尾部'
  );
  const pokeHtml = buildChatMsgRowHtml({
    msg: { msgId: 'p1', isUser: false, senderName: '系统', content: '琳奈 领取了 西格莉卡 的红包', gameTime: '新历624年 10月13日 周日 14:25', type: 'poke' },
    index: 0,
    totalCount: 30,
    charKey: 'group_1',
    isGroup: true,
    userName: '漂泊者',
    userAvatar: '',
    bm: false,
    lastUserIndex: -1,
    fxHiddenFromIdx: 20,
    isTimeValid: true,
    favEmojiSet: new Set(),
    animClass: '',
  });
  assert.match(
    pokeHtml,
    /<span class="fx-system-notice">琳奈 领取了 西格莉卡 的红包<\/span><i class="fa-solid fa-eye-slash fx-msg-hidden-tag"[^>]*><\/i><i class="fa-solid fa-trash-can fx-poke-delete"/,
    '系统消息小眼睛应独立置于 .fx-system-notice 外侧，不混入文本胶囊内'
  );

  // 未滑到顶（scrollTop=30）不提前触发加载；滑到顶后冷却期内不连环加载
  const totalMsgs = 65;
  env.chatVars.feixun_logs = {
    秧秧: Array.from({ length: totalMsgs }, (_, i) => ({
      msgId: `p-${i + 1}`,
      isUser: i % 2 === 1,
      senderName: i % 2 === 1 ? '漂泊者' : '秧秧',
      content: `分页测试消息 ${i + 1}`,
      gameTime: `新历624年 3月12日 周三 14:${String(i % 60).padStart(2, '0')}`,
      type: 'text',
    })),
  };
  const store = new DisposableStore();
  const areaEl = globalThis.window.document.getElementById('fx-chat-area');
  areaEl.clientHeight = 300;
  areaEl.scrollHeight = 1200;
  chatViewUi.bindChatViewEvents(store);
  try {
    await chatViewUi.openChat('秧秧');
    areaEl.dispatchEvent({ type: 'wheel', deltaY: -40 });
    areaEl.scrollTop = 30;
    areaEl.dispatchEvent({ type: 'scroll' });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(uiState.loadedCount['秧秧'], uiState.pageSize, '未真正滑到顶部（scrollTop=30）不得提前触发加载');

    areaEl.scrollTop = 0;
    areaEl.dispatchEvent({ type: 'scroll' });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(uiState.loadedCount['秧秧'], uiState.pageSize * 2, '滑到顶部应精确加载一批');

    // 紧接着在冷却期内再次处于 scrollTop=0，不得连环触发第三批
    areaEl.scrollTop = 0;
    areaEl.dispatchEvent({ type: 'scroll' });
    await new Promise((r) => setTimeout(r, 150));
    assert.equal(uiState.loadedCount['秧秧'], uiState.pageSize * 2, '分页冷却期内不得连环加载下一批');
  } finally {
    store.dispose();
  }
});

test('AI 引用前缀兼容 #83 / No.083 / 083 等多种编号格式，且上下文窗口排除红包领取提示', async () => {
  const { fxParseAiQuotePrefix } = await import('../packages/terminal/core/time-quote.js');
  const { resolveFeixunContextLogs } = await import('../packages/terminal/core/ai-generate.js');
  const logs = [
    { msgId: 'No.082', globalMsgId: 'g-82', isUser: true, senderName: '钟楚天', content: '上一条', type: 'text' },
    { msgId: 'No.083', globalMsgId: 'g-83', isUser: false, senderName: '钟楚天', content: '好啦，那打算什么时候开始我们的团建活动呢？', type: 'text' },
    { msgId: 'No.084', globalMsgId: 'g-84', isUser: false, senderName: '千咲', content: '我今天下午刚好没有工学部的值班', type: 'text' },
  ];
  for (const prefix of ['[引用:#83]', '[引用:#083]', '[引用:No.083]', '[引用:#No.083]', '[引用：83]', '[引用:no.83]']) {
    const res = fxParseAiQuotePrefix(`${prefix} @钟楚天 现在就去集合呀？`, logs);
    assert.equal(res.content, '@钟楚天 现在就去集合呀？', `${prefix} 应正确剥离引用前缀`);
    assert.ok(res.replyTo, `${prefix} 应命中 No.083`);
    assert.equal(res.replyTo.msgId, 'No.083');
    assert.equal(res.replyTo.senderName, '钟楚天');
  }
  const chatRunnerSrc = fs.readFileSync(path.join(TERMINAL_DIR, 'core/chat-reply-runner.js'), 'utf8');
  assert.match(chatRunnerSrc, /\[引用:No\.005\]/, '私聊引用提示词示例应与 No.XXX 编号一致');
  assert.match(chatRunnerSrc, /\[引用:No\.008\]/, '群聊引用提示词示例应与 No.XXX 编号一致');

  env.globalVars.fx_global_config = { retain_raw_count: 3 };
  const mixed = [
    ...logs,
    { msgId: 'No.085', globalMsgId: 'g-85', type: 'poke', content: '琳奈 领取了 西格莉卡 的红包' },
    { msgId: 'No.086', globalMsgId: 'g-86', type: 'poke', content: '爱弥斯 领取了 西格莉卡 的红包' },
  ];
  const visible = resolveFeixunContextLogs(mixed, []);
  assert.deepEqual(visible.map((m) => m.msgId), ['No.082', 'No.083', 'No.084'], '红包领取提示不得把可见消息挤出上下文引用窗口');
});
