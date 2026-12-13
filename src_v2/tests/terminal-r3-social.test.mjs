import test, { after, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({ load: (u, c, n) => (!u.endsWith('.html') && !u.endsWith('.css') ? n(u, c) : { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(fs.readFileSync(fileURLToPath(u), 'utf8'))};` }) });
const origConsole = { log: console.log, info: console.info, debug: console.debug };
const capLogs = [];
Object.assign(console, { log: (...a) => capLogs.push(a.join(' ')), info: (...a) => capLogs.push(a.join(' ')), debug: (...a) => capLogs.push(a.join(' ')) });

const UI_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../packages/terminal/ui');
const [clone, tick, mockEnv] = [(v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v))), (ms = 25) => new Promise((r) => setTimeout(r, ms)), { chatVars: {}, globalVars: {}, mvuData: null }];

function matchOne(el, s) {
  const mt = s.match(/^[a-zA-Z][\w-]*/);
  if (mt) { if (el.tagName !== mt[0].toUpperCase()) return false; s = s.slice(mt[0].length); }
  return (s.match(/#[\w-]+|\.[\w-]+|\[[^\]]+\]/g) || []).every((t) => {
    if (t[0] === '#') return el.id === t.slice(1);
    if (t[0] === '.') return el.classList.contains(t.slice(1));
    const [, k, v] = t.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/) || [];
    return v !== undefined ? el.getAttribute(k) === v : el.getAttribute(k) !== null;
  }) && Boolean(mt || s);
}
const matchSel = (el, sel) => String(sel || '').split(',').some((ch) => {
  const ps = ch.trim().split(/\s+/).filter(Boolean);
  if (!ps.length || !matchOne(el, ps.at(-1))) return false;
  let cur = el.parentNode;
  for (let i = ps.length - 2; i >= 0; i--) { while (cur && !matchOne(cur, ps[i])) cur = cur.parentNode; if (!cur) return false; cur = cur.parentNode; }
  return true;
});

function createMiniEnv() {
  const doc = { activeElement: null, defaultView: null };
  class El {
    constructor(tag = 'div', attrs = {}, parent = null) {
      this._cls = new Set(); this._attrs = new Map(); this._l = [];
      Object.assign(this, { nodeType: 1, tagName: tag.toUpperCase(), ownerDocument: doc, id: '', children: [], parentNode: null, dataset: {}, value: '', textContent: '', innerHTML: '', scrollLeft: 0, scrollWidth: 300, clientWidth: 100, scrollHeight: 40, style: { display: '', zIndex: '', overflow: '', height: '', overflowY: '', setProperty(k, v) { this[k] = String(v); }, getPropertyValue(k) { return this[k] ?? ''; } } });
      this.classList = { add: (...cs) => cs.forEach((c) => c && this._cls.add(c)), remove: (...cs) => cs.forEach((c) => this._cls.delete(c)), contains: (c) => this._cls.has(c), toggle: (c, f) => (f === undefined ? (this._cls.has(c) ? (this._cls.delete(c), false) : (this._cls.add(c), true)) : (f ? (this._cls.add(c), true) : (this._cls.delete(c), false))) };
      for (const [k, v] of Object.entries(attrs)) this.setAttribute(k, v);
      parent?.appendChild(this);
    }
    get className() { return [...this._cls].join(' '); } set className(v) { this._cls = new Set(String(v || '').split(/\s+/).filter(Boolean)); }
    get isConnected() { for (let p = this; p; p = p.parentNode) if (p === doc.documentElement) return true; return false; }
    setAttribute(k, v) { const sv = String(v); this._attrs.set(k, sv); if (k === 'id') this.id = sv; else if (k === 'class') this.className = sv; else if (k === 'value') this.value = sv; }
    getAttribute(k) { return k === 'id' ? (this.id || null) : k === 'class' ? (this.className || null) : (this._attrs.get(k) ?? null); }
    removeAttribute(k) { this._attrs.delete(k); } appendChild(c) { c.parentNode = this; this.children.push(c); return c; }
    remove() { const a = this.parentNode?.children; if (a) { const i = a.indexOf(this); if (i >= 0) a.splice(i, 1); this.parentNode = null; } }
    contains(o) { for (let c = o; c; c = c.parentNode) if (c === this) return true; return false; }
    closest(sel) { for (let c = this; c?.nodeType === 1; c = c.parentNode) if (matchSel(c, sel)) return c; return null; }
    querySelectorAll(sel) { const out = []; const w = (n) => { for (const c of n.children) { if (matchSel(c, sel)) out.push(c); w(c); } }; w(this); return out; }
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; }
    addEventListener(t, fn) { this._l.push({ t, fn }); } removeEventListener(t, fn) { this._l = this._l.filter((x) => !(x.t === t && x.fn === fn)); }
    dispatchEvent(ev) {
      const e = ev instanceof Event ? { type: ev.type, bubbles: ev.bubbles, target: this, preventDefault: () => ev.preventDefault(), stopPropagation() { this._stop = true; } } : { target: this, stopPropagation() { this._stop = true; }, preventDefault() {}, ...(typeof ev === 'object' ? ev : { type: String(ev) }) };
      for (let c = this; c && !e._stop; c = c.parentNode) for (const h of [...c._l]) if (h.t === e.type) h.fn.call(c, e);
      return true;
    }
    focus() {}
  }
  doc.createElement = (t) => new El(t); doc.documentElement = new El('html'); doc.body = new El('body', {}, doc.documentElement);
  doc.querySelector = (s) => doc.documentElement.querySelector(s); doc.querySelectorAll = (s) => doc.documentElement.querySelectorAll(s); doc.getElementById = (id) => doc.documentElement.querySelector(`#${id}`);
  const panel = new El('div', { id: 'fx-main-panel' }, doc.body);
  const p$ = (arg) => {
    const arr = !arg ? [] : typeof arg === 'string' ? doc.querySelectorAll(arg) : arg.nodeType ? [arg] : Array.isArray(arg) ? arg : arg[0] ? [arg[0]] : [];
    const o = Object.assign([...new Set(arr.filter(Boolean))], {
      hasClass: (c) => o.some((e) => e.classList.contains(c)), addClass: (c) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.add(k))), o),
      removeClass: (c) => (o.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.remove(k))), o), toggleClass: (c, f) => (o.forEach((e) => e.classList.toggle(c, f)), o),
      attr: (k, v) => (v === undefined ? o[0]?.getAttribute(k) : (o.forEach((e) => e.setAttribute(k, v)), o)), prop: (k, v) => (v === undefined ? Boolean(o[0]?.[k]) : (o.forEach((e) => { e[k] = v; }), o)),
      find: (sel) => p$(o.flatMap((e) => e.querySelectorAll(sel))), each: (fn) => (o.forEach((e, i) => fn.call(e, i, e)), o),
      text: (v) => (v === undefined ? (o[0]?.textContent ?? '') : (o.forEach((e) => { e.textContent = String(v); }), o)), html: (v) => (v === undefined ? (o[0]?.innerHTML ?? '') : (o.forEach((e) => { e.innerHTML = String(v); }), o)),
      val: (v) => (v === undefined ? (o[0]?.value ?? '') : (o.forEach((e) => { e.value = String(v); }), o)), css: () => o, empty: () => (o.forEach((e) => { e.textContent = ''; e.children = []; }), o),
      show: () => (o.forEach((e) => { e.style.display = ''; }), o), hide: () => (o.forEach((e) => { e.style.display = 'none'; }), o), toggle: (f) => (f === undefined ? o : (f ? o.show() : o.hide())),
      fadeOut: () => o.hide(), stop: () => o, is: (s) => (s === ':visible' ? Boolean(o[0] && o[0].style.display !== 'none') : false), append: () => o, on: () => o, off: () => o, trigger: () => o,
    });
    return o;
  };
  const win = { document: doc, parent: null, $: p$, addEventListener() {}, removeEventListener() {}, setTimeout, clearTimeout };
  win.parent = win; doc.defaultView = win; Object.assign(globalThis, { window: win, document: doc, $: p$ });
  const mk = (tag, attrs, parent = panel) => new El(tag, attrs, parent);
  return { doc, mk, mkIds: (...ids) => ids.forEach((id) => mk('div', { id })) };
}

function resetMocks() {
  mockEnv.chatVars = { fx_forum: { posts: [] }, fx_moments: { posts: [] } };
  mockEnv.globalVars = { fx_global_config: { forum: { auto_reply_player: false }, moments: { auto_react_player: false } } };
  mockEnv.mvuData = { stat_data: { 世界: { 当前时间: '新历624年 3月12日 周三 14:30', 所在地点: '今州城' }, 玩家: { 是否是漂泊者: true }, 剧情: { 剧情权重: 500 }, 角色: { 今汐: { 联系方式: true, 对主角关系: { 好感度: 50 } }, 忌炎: { 联系方式: true, 对主角关系: { 好感度: 50 } }, 秧秧: { 联系方式: true, 对主角关系: { 好感度: 50 } } } } };
}
resetMocks();
Object.assign(globalThis, {
  SillyTavern: { getContext: () => ({ name1: '漂泊者' }) }, toastr: { info() {}, success() {}, warning() {}, error() {} },
  getVariables: (o) => (o?.type === 'chat' ? mockEnv.chatVars : o?.type === 'global' ? mockEnv.globalVars : clone(mockEnv.mvuData)),
  insertOrAssignVariables: async (p, o) => { Object.assign(o?.type === 'global' ? mockEnv.globalVars : mockEnv.chatVars, clone(p)); },
  Mvu: { getMvuData: () => clone(mockEnv.mvuData), replaceMvuData: async (n) => { mockEnv.mvuData = clone(n); } },
  getLastMessageId: () => 0, getChatMessages: () => [{ message_id: 0, role: 'system', message: 'opening', data: {} }],
  getCharWorldbookNames: () => ({ primary: '', additional: [] }), getWorldbookNames: () => [], updateWorldbookWith: async () => {},
});

const { DisposableStore } = await import('../shared/utils/dom.js');
const { resetOverlayStack, getDefaultOverlayStack } = await import('../packages/terminal/ui/kit/overlay-stack.js');
const { closeSheet } = await import('../packages/terminal/ui/kit/dialog.js');
const { wireHotChipsBar, handleForumViewClick } = await import('../packages/terminal/ui/forum-tab-helpers.js');
const { bindForumComposeEvents, openComposeSheet, closeForumSheets, handleForumSheetAction } = await import('../packages/terminal/ui/forum-compose-ui.js');
const { openPostDetail, submitDetailReply } = await import('../packages/terminal/ui/forum-detail-ui.js');
const { toggleComposeDrawer, bindMomentsComposeAndOverlays } = await import('../packages/terminal/ui/moments-compose-ui.js');

beforeEach(() => { resetMocks(); resetOverlayStack('test-reset'); });
after(() => { resetOverlayStack('test-end'); Object.assign(console, origConsole); });

test('forum-tab-helpers: 热议芯片与展开点击生效且 wireHotChipsBar 不重复注册清理', async () => {
  const { doc, mk, mkIds } = createMiniEnv();
  const bar = mk('div', { id: 'fx-frm-hot-chip-bar', class: 'fx-chip-bar' });
  const scroll = mk('div', { class: 'fx-chip-scroll' }, bar); scroll.scrollLeft = 42;
  Object.defineProperties(scroll, {
    clientWidth: { get: () => 260 },
    scrollWidth: { get: () => bar.classList.contains('is-expanded') ? 260 : 620 },
  });
  const chipSpan = mk('span', {}, mk('button', { class: 'fx-chip', 'data-action': 'pick-hotword', 'data-word': '潮汐任务' }, scroll));
  const expBtn = mk('button', { class: 'fx-chip-expand', 'data-action': 'toggle-hot-expand' }, bar);
  mk('div', { id: 'fx-frm-refresh-sheet', class: 'fx-sheet-mask' }); mk('input', { id: 'fx-frm-refresh-topic' });
  mkIds('fx-frm-refresh-body', 'fx-frm-compose-forums');
  const parentStore = new DisposableStore();
  const forumState = { activeForum: 'all', hotExpanded: false, hotScrollLeft: 0 };
  const syncHotChipsFn = wireHotChipsBar(doc, forumState, parentStore);
  for (let i = 0; i < 6; i++) syncHotChipsFn();
  assert.equal(parentStore._cleanups.length, 1);
  let syncCalls = 0;
  const ctx = { doc, store: parentStore, forumState, syncHotChipsFn: () => { syncCalls++; syncHotChipsFn(); } };
  await handleForumViewClick({ target: expBtn, stopPropagation() {} }, ctx);
  assert.equal(forumState.hotExpanded, true); assert.equal(forumState.hotScrollLeft, 42);
  assert.equal(bar.classList.contains('is-expanded'), true); assert.equal(expBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(syncCalls, 1); assert.equal(parentStore._cleanups.length, 1);
  scroll.scrollLeft = 0;
  await handleForumViewClick({ target: expBtn, stopPropagation() {} }, ctx);
  assert.equal(forumState.hotExpanded, false); assert.equal(scroll.scrollLeft, 42);
  assert.equal(expBtn.style.display, 'inline-flex');
  for (let i = 0; i < 3; i++) {
    await handleForumViewClick({ target: expBtn, stopPropagation() {} }, ctx);
    await handleForumViewClick({ target: expBtn, stopPropagation() {} }, ctx);
    assert.equal(expBtn.style.display, 'inline-flex');
    assert.equal(expBtn.getAttribute('aria-expanded'), 'false');
  }
  await handleForumViewClick({ target: chipSpan, stopPropagation() {} }, ctx);
  assert.equal(doc.getElementById('fx-frm-refresh-topic').value, '潮汐任务');
  assert.equal(doc.getElementById('fx-frm-refresh-sheet').classList.contains('is-open'), true);
  parentStore.dispose();
});

test('发帖与动态抽屉只在本次入场完成后聚焦，关闭、重开、手动选框时不抢焦点', async () => {
  const { doc, mk, mkIds } = createMiniEnv();
  mkIds('fx-frm-refresh-body', 'fx-frm-compose-forums');
  const store = new DisposableStore();
  bindForumComposeEvents(store);
  bindMomentsComposeAndOverlays({ renderMomentsView() {}, setCardReactBusyInPlace() {}, disposables: store });
  for (const [sheetId, fieldId, open] of [
    ['fx-frm-compose-sheet', 'fx-frm-compose-title', () => openComposeSheet('huanglong')],
    ['fx-mom-compose-shell', 'fx-mom-compose-text', () => toggleComposeDrawer(true)],
  ]) {
    const sheet = mk('div', { id: sheetId, class: 'fx-sheet-mask' });
    const card = mk('div', { class: 'fx-sheet-card' }, sheet);
    const field = mk('input', { id: fieldId }, card);
    const calls = [];
    field.focus = (options) => calls.push(options);
    let motion = Promise.withResolvers();
    card.getAnimations = () => [{ transitionProperty: 'transform', finished: motion.promise }];
    open();
    closeSheet(sheet);
    const oldMotion = motion;
    motion = Promise.withResolvers();
    open();
    oldMotion.resolve();
    await tick(0);
    assert.deepEqual(calls, [], '关闭后旧回调不能聚焦重新打开的抽屉');
    motion.resolve();
    await tick(0);
    assert.deepEqual(calls, [{ preventScroll: true }]);
    closeSheet(sheet);
    motion = Promise.withResolvers();
    open();
    doc.activeElement = mk('textarea', {}, card);
    motion.resolve();
    await tick(0);
    assert.equal(calls.length, 1, '用户已选择其他输入框');
    closeSheet(sheet);
    doc.activeElement = doc.body;
    card.getAnimations = () => [];
    open();
    await tick(0);
    assert.equal(calls.length, 2, '关闭动画时仍能聚焦');
    closeSheet(sheet);
  }
  store.dispose();
});

test('compose sheets & P1-4: 关闭清理走 onClose 且清空输入派发原生 input', async () => {
  const { mk, mkIds } = createMiniEnv();
  const emojiPanel = mk('div', { id: 'fx-emoji-panel' });
  const momShell = mk('div', { id: 'fx-mom-compose-shell', class: 'fx-sheet-mask' });
  const momAud = mk('div', { id: 'fx-mom-compose-audience', class: 'is-expanded' }, momShell);
  const momText = mk('textarea', { id: 'fx-mom-compose-text' }, momShell);
  const momCancel = mk('button', { id: 'fx-mom-compose-cancel' }, momShell);
  const momPub = mk('button', { id: 'fx-mom-compose-publish' }, momShell);
  const frmSheet = mk('div', { id: 'fx-frm-compose-sheet', class: 'fx-sheet-mask' });
  const frmTitle = mk('input', { id: 'fx-frm-compose-title' }, frmSheet);
  const frmText = mk('textarea', { id: 'fx-frm-compose-text' }, frmSheet);
  const frmReply = mk('textarea', { id: 'fx-frm-reply-input' });
  mkIds('fx-mom-region-body', 'fx-frm-refresh-body', 'fx-frm-compose-forums', 'fx-frm-detail-scroll');
  const store = new DisposableStore();
  bindMomentsComposeAndOverlays({ renderMomentsView() {}, setCardReactBusyInPlace() {}, disposables: store });
  bindForumComposeEvents(store);
  let [momInputs, frmInputs, replyInputs] = [0, 0, 0];
  momText.addEventListener('input', () => { momInputs++; });
  frmText.addEventListener('input', () => { frmInputs++; });
  frmReply.addEventListener('input', () => { replyInputs++; });
  toggleComposeDrawer(true); assert.equal(momShell.classList.contains('is-open'), true);
  closeSheet(momShell); assert.equal(momAud.classList.contains('is-expanded'), false); assert.equal(emojiPanel.style.display, 'none');
  emojiPanel.style.display = 'flex';
  openComposeSheet('huanglong'); assert.equal(frmSheet.classList.contains('is-open'), true);
  closeSheet('#fx-frm-compose-sheet');
  assert.equal(emojiPanel.style.display, 'none'); assert.equal(getDefaultOverlayStack().has('fx-frm-compose-sheet'), false);
  openComposeSheet('huanglong'); closeForumSheets(); assert.equal(getDefaultOverlayStack().has('fx-frm-compose-sheet'), false);
  momText.value = '草稿'; momCancel.dispatchEvent({ type: 'click' });
  momText.value = '正式动态'; momPub.dispatchEvent({ type: 'click' }); await tick();
  assert.equal(momInputs, 2);
  frmTitle.value = '夜话'; frmText.value = '正文';
  await handleForumSheetAction('submit-post', frmSheet, { stopPropagation() {} }, { activeForum: 'huanglong', onPostCreated() {} });
  assert.equal(frmInputs, 1);
  openPostDetail(mockEnv.chatVars.fx_forum.posts[0].id);
  frmReply.value = '收到'; await submitDetailReply();
  assert.equal(replyInputs, 1);
  store.dispose();
  for (const name of ['forum-tab-helpers.js', 'forum-compose-ui.js', 'forum-detail-ui.js', 'moments-compose-ui.js']) {
    const src = fs.readFileSync(path.join(UI_DIR, name), 'utf8');
    assert.equal(/\.trigger\(\s*['"](?:input|change)['"]\s*\)/.test(src), false, `${name} 仍有残留 trigger`);
    assert.equal(src.includes('fx:closed'), false, `${name} 仍有残留 fx:closed`);
  }
});


test('好友动态停止回应后，即使内容缓存命中也恢复按钮；论坛停止后恢复回复按钮', async () => {
  const { mk, mkIds } = createMiniEnv();
  const { renderMomentsView } = await import('../packages/terminal/ui/moments-tab-ui.js');
  const { renderForumDetail } = await import('../packages/terminal/ui/forum-detail-ui.js');
  const { sharedQueue, uiState, uiHooks } = await import('../packages/terminal/core/state.js');
  const { stopAllQueueTasks, stopTasksByType } = await import('../packages/terminal/core/generation-stop.js');
  const { clearTaskRuntimeState } = await import('../packages/terminal/core/services/task-runner.js');
  const { addPlayerMomentPost } = await import('../packages/terminal/core/moments-store.js');
  const { addPlayerForumPost } = await import('../packages/terminal/core/forum-mutations.js');
  clearTaskRuntimeState();
  globalThis.stopGenerationById = async () => true;
  mkIds('fx-view-moments', 'fx-mom-scroll', 'fx-frm-detail-scroll');
  const stream = mk('div', { id: 'fx-mom-stream' });
  const post = await addPlayerMomentPost({ text: '测试动态' });
  const postId = post.id;
  const card = mk('div', { class: 'fx-mom-card', 'data-post-id': postId }, stream);
  const btn = mk('button', { 'data-mom-action': 'react', 'data-post-id': postId }, card);
  const label = mk('span', {}, btn); const icon = mk('i', {}, btn);
  const draft = mk('input', { class: 'fx-mom-reply-input' }, card); draft.value = '评论草稿';
  uiState.activeRootTab = 'discover'; uiState.activeDiscoverSubView = 'moments'; uiState.activeOverlayView = null;
  uiHooks.isPanelVisible = () => true;
  uiHooks.renderMomentsView = renderMomentsView;
  uiHooks.updateGlobalBannerUI = () => {};
  uiHooks.updateDiscoverBadge = () => {};
  renderMomentsView(); // 建立空闲状态的渲染缓存。
  const htmlBefore = stream.innerHTML;
  for (const stop of [() => stopAllQueueTasks({ silent: true }), () => stopTasksByType('moments')]) {
    btn.classList.add('is-busy'); btn.disabled = true; label.textContent = '等待回应...';
    const task = { type: 'moments', taskId: 'stop-mom', payload: { mode: 'react', targetPostId: postId } };
    sharedQueue.generationQueue = [task]; sharedQueue.isQueueRunning = true; sharedQueue.activeTaskId = task.taskId;
    await stop();
    assert.equal(btn.disabled, false);
    assert.equal(btn.classList.contains('is-busy'), false);
    assert.equal(label.textContent, '等回应');
    assert.equal(icon.getAttribute('class'), 'fa-regular fa-comment-dots');
    assert.equal(stream.innerHTML, htmlBefore, '无需重建动态卡片');
    assert.equal(draft.value, '评论草稿');
    clearTaskRuntimeState();
  }
  const forumPost = await addPlayerForumPost({ forum: 'huanglong', title: '测试', text: '测试正文' });
  openPostDetail(forumPost.id);
  uiState.activeDiscoverSubView = 'forum';
  uiHooks.renderForumView = () => renderForumDetail(false);
  const task = { type: 'forum', taskId: 'stop-forum', payload: { mode: 'post_replies', targetPostId: forumPost.id } };
  sharedQueue.generationQueue = [task]; sharedQueue.isQueueRunning = true; sharedQueue.activeTaskId = task.taskId;
  renderForumDetail(false);
  assert.match(document.getElementById('fx-frm-detail-scroll').innerHTML, /等待回复/);
  await stopAllQueueTasks({ silent: true });
  const detailHtml = document.getElementById('fx-frm-detail-scroll').innerHTML;
  assert.doesNotMatch(detailHtml, /等待回复/);
  assert.match(detailHtml, /看看新回复/);
  clearTaskRuntimeState();
  delete globalThis.stopGenerationById;
});
