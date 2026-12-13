import test, { before, after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({ load: (u, c, n) => (!u.endsWith('.html') && !u.endsWith('.css')
  ? n(u, c) : { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(fs.readFileSync(fileURLToPath(u), 'utf8'))};` }) });

const VOID_TAGS = new Set(['input', 'img', 'br', 'hr', 'path', 'rect', 'circle', 'line', 'polyline', 'polygon']);
const toCamel = (s) => s.replace(/-([a-z])/g, (_, c) => c.toUpperCase());
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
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


const env = { chatVars: {}, globalVars: {}, mvuData: null };
const globalsBefore = new Map();
let state, chatView, composer, tokens, draft, shareUi, shell, overlays, storeKit, router, openOpts;
let oldHooks;

before(async () => {
  for (const key of ['window','document','$','SillyTavern','Mvu','getVariables','insertOrAssignVariables','Event','toastr']) {
    globalsBefore.set(key, globalThis[key]);
  }
  Object.assign(globalThis, {
    SillyTavern: { getContext: () => ({ name1: '漂泊者' }) },
    Mvu: { getMvuData: () => clone(env.mvuData) },
    getVariables: (o) => clone(o?.type === 'global' ? env.globalVars : env.chatVars),
    insertOrAssignVariables: async (p, o) => Object.assign(o?.type === 'global' ? env.globalVars : env.chatVars, clone(p)),
    Event: class { constructor(type, opts = {}) { this.type = type; Object.assign(this, opts); } },
    toastr: { info() {}, success() {}, warning() {}, error() {} },
  });
  state = await import('../packages/terminal/core/state.js');
  chatView = await import('../packages/terminal/ui/chat-view-ui.js');
  composer = await import('../packages/terminal/ui/chat-composer-ui.js');
  tokens = await import('../packages/terminal/ui/composer-tokens.js');
  draft = await import('../packages/terminal/ui/composer-draft.js');
  shareUi = await import('../packages/terminal/ui/chat-share-modal.js');
  shell = await import('../packages/terminal/ui/shell-layout.js');
  router = await import('../packages/terminal/ui/shell/shell-router.js');
  overlays = await import('../packages/terminal/ui/kit/overlay-stack.js');
  storeKit = await import('../packages/terminal/core/services/store-kit.js');
  oldHooks = { openChat: state.uiHooks.openChat, openTerminalToChat: state.uiHooks.openTerminalToChat };
  state.registerTerminalUiHooks({
    openTerminalToChat: shell.openTerminalToChat,
    openChat: (key, opts) => { openOpts = opts; return chatView.openChat(key, opts); },
  });
});
beforeEach(() => {
  overlays.resetOverlayStack('test-reset');
  storeKit.runAllRuntimeResets('test-reset');
  env.chatVars = { feixun_logs: {}, fx_groups: { group_review: { name: '测试群', members: ['秧秧','今汐'] } }, fx_unread: {} };
  env.globalVars = {};
  env.mvuData = { stat_data: { 玩家: { 是否是漂泊者: false }, 世界: {}, 角色: { 秧秧: { 联系方式: true }, 今汐: { 联系方式: true } } } };
  Object.assign(state.uiState, { currentChatChar: '秧秧', activeRootTab: 'discover', activeDiscoverSubView: 'moments', activeSubView: 'chat', pendingReply: null, pendingAttachment: null });
  tokens.resetComposerTokens(); openOpts = null;
});
after(() => {
  overlays.resetOverlayStack('test-end'); storeKit.runAllRuntimeResets('test-end');
  state.registerTerminalUiHooks(oldHooks);
  for (const [key, value] of globalsBefore) { if (value === undefined) delete globalThis[key]; else globalThis[key] = value; }
});

async function mountChat({ hidden = false } = {}) {
  const dom = createRegressionDom();
  Object.assign(globalThis, { window: dom.win, document: dom.doc, $: dom.jq });
  const panel = new dom.El('div', { id: 'fx-main-panel' }, dom.doc.body);
  panel.style.display = 'flex';
  const view = new dom.El('div', { id: 'fx-view-chat', class: 'fx-view active' }, panel);
  const mk = (tag, id) => new dom.El(tag, { id }, view);
  ['fx-chat-area','fx-scroll-bottom-btn','fx-reply-bar','fx-reply-bar-text','fx-attach-bar','fx-emoji-panel','fx-mention-panel','fx-plus-drawer','fx-plus-toggle','fx-send-icon','fx-quiet-badge','fx-input-mirror'].forEach(id => mk('div', id));
  const input = mk('textarea','fx-input');
  // The normal test DOM only needs :visible; this flow also exercises reopening a hidden panel.
  const jq = (arg) => {
    const result = dom.jq(arg), oldIs = result.is;
    result.outerWidth = () => 360; result.outerHeight = () => 600;
    result.is = (selector) => selector === ':hidden' ? Boolean(result[0] && result[0].style.display === 'none') : oldIs(selector);
    return result;
  };
  globalThis.$ = jq;
  await shell.openTerminalToChat('秧秧');
  if (hidden) panel.style.display = 'none';
  const revoked = [], oldRevoke = URL.revokeObjectURL;
  URL.revokeObjectURL = (url) => revoked.push(url);
  return { ...dom, input, revoked, cleanup: () => { URL.revokeObjectURL = oldRevoke; } };
}
const forumShare = { kind: 'forum', targetId: 'frm_share', title: '今州茶话', snippet: '来喝茶' };
const momentShare = { kind: 'moment', targetId: 'mom_share', authorName: '今汐', snippet: '晚饭吃什么' };
async function chooseShareTarget(dom, payload, key = '秧秧') {
  shareUi.openShareToChatModal(payload, { returnToMoments: true });
  const modal = dom.doc.getElementById('fx-share-target-modal');
  assert.ok(modal, '应打开真实转发选择器');
  const button = modal.querySelector(`[data-action="pick-share-target"][data-char-key="${key}"]`);
  assert.ok(button, '转发目标应在选择器内');
  const ev = { type: 'click', target: button, preventDefault() {}, stopPropagation() {} };
  for (const h of [...modal._l]) if (h.t === 'click') await h.fn(ev);
}
const parseInput = (dom) => draft.parseComposerDraft(dom.input.value, state.uiState.pendingAttachment, state.uiState.pendingReply);

for (const hidden of [false, true]) test(`完整转发流程保留文字、引用、内联令牌与待发照片（面板${hidden ? '隐藏' : '可见'}）`, async () => {
  const dom = await mountChat({ hidden });
  try {
    const oldToken = tokens.registerLocationToken('攀花饭馆');
    dom.input.value = `原草稿\n${oldToken.text}`;
    dom.input.setSelectionRange(dom.input.value.length, dom.input.value.length);
    state.uiState.pendingReply = { charKey: '秧秧', msgId: 'No.1', senderName: '秧秧', content: '今晚见' };
    composer.setPendingAttachment({ type: 'photo', desc: '晚饭照片', previewUrl: 'blob:keep-photo' });
    assert.equal(router.goBack(), true);
    assert.equal(state.uiState.currentChatChar, null, '真实返回会清空路由联系人');
    assert.equal(state.uiState.composerCharKey, '秧秧', '编辑器所属聊天应保留');
    await chooseShareTarget(dom, forumShare);
    assert.equal(openOpts.preserveDraft, true);
    assert.match(dom.input.value, /原草稿/);
    assert.ok(tokens.getRegisteredToken(oldToken.id), '原内联令牌仍应能解析');
    assert.ok(!dom.revoked.includes('blob:keep-photo'), '原照片不能被销毁');
    let parts = parseInput(dom);
    assert.ok(parts.some(p => p.type === 'photo' && p.photo.previewUrl === 'blob:keep-photo' && p.replyTo?.msgId === 'No.1'));
    assert.ok(parts.some(p => p.type === 'location' && p.location.place === '攀花饭馆'));
    assert.ok(parts.some(p => p.type === 'share' && p.share.targetId === forumShare.targetId));
    await chooseShareTarget(dom, momentShare);
    parts = parseInput(dom);
    assert.deepEqual(parts.filter(p => p.type === 'share').map(p => p.share.targetId), ['frm_share','mom_share']);
    assert.ok(parts.some(p => p.type === 'photo' && p.photo.previewUrl === 'blob:keep-photo'));
    assert.equal(state.uiState.chatReturnTarget?.type, 'moments');
  } finally { dom.cleanup(); }
});

test('完整转发流程保留待发位置；空草稿仍使用顶部分享条', async () => {
  const dom = await mountChat();
  try {
    composer.setPendingAttachment({ type: 'location', place: '今州城' });
    await chooseShareTarget(dom, forumShare);
    assert.deepEqual(parseInput(dom).map(p => p.type), ['location','share']);
    await shell.openTerminalToChat('秧秧');
    await chooseShareTarget(dom, momentShare);
    assert.equal(dom.input.value, '');
    assert.equal(state.uiState.pendingAttachment?.share?.targetId, 'mom_share');
  } finally { dom.cleanup(); }
});

for (const target of ['今汐', 'group_review']) test(`转发到其他聊天 ${target} 时不带入原聊天草稿和附件`, async () => {
  const dom = await mountChat();
  try {
    dom.input.value = '秧秧的私聊草稿';
    const token = tokens.registerLocationToken('攀花饭馆');
    state.uiState.pendingReply = { charKey: '秧秧', msgId: 'No.1', senderName: '秧秧', content: '今晚见' };
    composer.setPendingAttachment({ type: 'photo', desc: '原聊天照片', previewUrl: 'blob:other-chat' });
    await chooseShareTarget(dom, forumShare, target);
    assert.equal(openOpts.preserveDraft, false);
    assert.equal(state.uiState.currentChatChar, target);
    assert.equal(dom.input.value, '');
    assert.equal(state.uiState.pendingReply, null);
    assert.equal(tokens.getRegisteredToken(token.id), null);
    assert.ok(dom.revoked.includes('blob:other-chat'));
    assert.equal(state.uiState.pendingAttachment?.share?.targetId, 'frm_share');
  } finally { dom.cleanup(); }
});

test('普通打开同一聊天仍按原行为清空草稿和令牌', async () => {
  const dom = await mountChat();
  try {
    dom.input.value = '普通打开时重置';
    const token = tokens.registerLocationToken('今州城');
    composer.setPendingAttachment({ type: 'location', place: '今州城' });
    await shell.openTerminalToChat('秧秧');
    assert.equal(openOpts.preserveDraft, false);
    assert.equal(dom.input.value, '');
    assert.equal(state.uiState.pendingAttachment, null);
    assert.equal(tokens.getRegisteredToken(token.id), null);
  } finally { dom.cleanup(); }
});


test('转发分享追加到末尾，选中的旧文字和选区中的令牌全部保留', async () => {
  const dom = await mountChat();
  try {
    const oldToken = tokens.registerLocationToken('攀花饭馆');
    const original = `保留选中的文字\n${oldToken.text}`;
    dom.input.value = original;
    dom.input.setSelectionRange(0, original.length);
    router.goBack();
    await chooseShareTarget(dom, forumShare);
    assert.ok(dom.input.value.startsWith(original));
    assert.deepEqual(parseInput(dom).map(p => p.type), ['text','location','share']);
    const inside = dom.input.value.indexOf(oldToken.text) + 3;
    dom.input.setSelectionRange(inside, inside);
    await chooseShareTarget(dom, momentShare);
    assert.ok(dom.input.value.startsWith(original), '光标在旧令牌内部时也应保留整个令牌');
    assert.deepEqual(parseInput(dom).map(p => p.type), ['text','location','share','share']);
  } finally { dom.cleanup(); }
});

test('切换酒馆聊天后草稿归属失效，不把旧草稿带入同名联系人', async () => {
  const dom = await mountChat();
  try {
    dom.input.value = '上个酒馆聊天的草稿';
    storeKit.runAllRuntimeResets('chat_changed');
    assert.equal(state.uiState.composerCharKey, null);
    await chooseShareTarget(dom, forumShare);
    assert.equal(openOpts.preserveDraft, false);
    assert.equal(dom.input.value, '');
    assert.equal(state.uiState.pendingAttachment?.share.targetId, 'frm_share');
  } finally { dom.cleanup(); }
});
