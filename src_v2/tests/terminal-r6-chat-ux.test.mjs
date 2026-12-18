import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DisposableStore } from '../shared/utils/dom.js';
import { getNextMsgId } from '../packages/terminal/core/host-env.js';
import { registerTerminalUiHooks, sharedQueue, uiHooks, uiState } from '../packages/terminal/core/state.js';
import { fxPurgePendingLogs } from '../packages/terminal/core/storage-config.js';
import {
  fxBatchDelete,
  fxEnterBatchMode,
  fxExitBatchMode,
  getMsgBatchKey,
  isMsgBatchSelected,
} from '../packages/terminal/core/send-delete.js';
import { bindChatAreaClicks, buildChatSliceHtml, findMsgRowEl } from '../packages/terminal/ui/chat-view-render.js';
import { bindChatSendAndBatchBar } from '../packages/terminal/ui/chat-actions-ui.js';
import {
  PC_LIST_COLLAPSED_LS,
  bindContactDivider,
  expandSplitContactList,
  syncDesktopChat,
} from '../packages/terminal/ui/shell/desktop-chat.js';
import { syncPcInfoDrawer } from '../packages/terminal/ui/shell/pc-chat-info-drawer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...c) => c.forEach((x) => x && set.add(x)),
    remove: (...c) => c.forEach((x) => set.delete(x)),
    contains: (c) => set.has(c),
    toggle: (c, f) => (f === undefined ? (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) : (f ? set.add(c) : set.delete(c), Boolean(f))),
  };
}

function makeNode(tag, { id = '', className = '', attrs = {}, textContent = '' } = {}) {
  const listeners = new Map();
  const attrMap = new Map(Object.entries(attrs));
  const props = {};
  const matchOne = (n, s) => {
    if (!s) return false;
    if (s.startsWith('#')) {
      const [idPart, ...cls] = s.slice(1).split('.');
      return n.id === idPart && cls.every((c) => n.classList.contains(c));
    }
    if (s.startsWith('.')) {
      const attrs = [];
      const stripped = s.replace(/\[([^\]]+)\]/g, (_, inner) => { attrs.push(inner); return ''; });
      const okC = stripped.slice(1).split('.').filter(Boolean).every((c) => n.classList.contains(c));
      const okA = attrs.every((p) => {
        const m = p.match(/^([^=]+)(?:="([^"]*)")?$/);
        return !m || (m[2] === undefined ? n._a.has(m[1]) : n._a.get(m[1]) === m[2]);
      });
      return okC && okA;
    }
    const m = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    return Boolean(m && (m[2] === undefined ? n._a.has(m[1]) : n._a.get(m[1]) === m[2]));
  };
  const node = {
    nodeType: 1, tagName: tag.toUpperCase(), id, _a: attrMap, _props: props,
    classList: makeClassList(className ? className.split(/\s+/) : []),
    dataset: {}, style: { setProperty(k, v) { this[k] = v; } }, hidden: false,
    children: [], parentNode: null, innerHTML: '', textContent, clientWidth: 0, offsetWidth: 0,
    set className(v) { this.classList = makeClassList(String(v || '').split(/\s+/).filter(Boolean)); },
    get className() { return ''; },
    setAttribute(k, v) { attrMap.set(k, String(v)); if (k === 'id') this.id = String(v); },
    getAttribute(k) { return attrMap.has(k) ? attrMap.get(k) : null; },
    appendChild(c) { if (c) { c.parentNode = this; this.children.push(c); } return c; },
    insertBefore(c, r) { if (!c) return c; c.parentNode = this; const i = r ? this.children.indexOf(r) : -1; i >= 0 ? this.children.splice(i, 0, c) : this.children.push(c); return c; },
    before(s) { this.parentNode?.insertBefore(s, this); },
    after(s) { if (!this.parentNode || !s) return; s.parentNode = this.parentNode; const i = this.parentNode.children.indexOf(this); i >= 0 ? this.parentNode.children.splice(i + 1, 0, s) : this.parentNode.children.push(s); },
    remove() { if (!this.parentNode) return; const i = this.parentNode.children.indexOf(this); if (i >= 0) this.parentNode.children.splice(i, 1); this.parentNode = null; },
    contains(o) { for (let c = o; c; c = c.parentNode) if (c === this) return true; return false; },
    matches(sel) { return sel.split(',').some((p) => matchOne(this, p.trim())); },
    closest(sel) {
      for (const part of sel.split(',')) {
        const s = part.trim();
        for (let c = this; c; c = c.parentNode) if (matchOne(c, s)) return c;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const parts = sel.split(',').map((p) => p.trim()).filter(Boolean);
      const matchChain = (n, chain) => {
        const segs = chain.split(/\s+/);
        if (!matchOne(n, segs[segs.length - 1])) return false;
        let cur = n.parentNode;
        for (let i = segs.length - 2; i >= 0; i--) {
          let found = false;
          while (cur) {
            if (matchOne(cur, segs[i])) { found = true; cur = cur.parentNode; break; }
            cur = cur.parentNode;
          }
          if (!found) return false;
        }
        return true;
      };
      const walk = (n) => {
        for (const c of n.children) {
          if (parts.some((p) => matchChain(c, p))) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) { for (const fn of [...(listeners.get(ev.type) || [])]) fn(ev); },
    setPointerCapture(pid) { this._cap = pid; },
    hasPointerCapture(pid) { return this._cap === pid; },
  };
  return node;
}

function makeMiniJQ(root) {
  const wrap = (els) => {
    const arr = els.filter(Boolean);
    const obj = Object.assign(arr, {
      addClass(c) { arr.forEach((el) => el.classList.add(c)); return obj; },
      removeClass(c) { arr.forEach((el) => el.classList.remove(c)); return obj; },
      toggleClass(c, f) { arr.forEach((el) => el.classList.toggle(c, f)); return obj; },
      attr(k) { return arr[0]?.getAttribute(k) ?? undefined; },
      each(fn) { arr.forEach((el, i) => fn.call(el, i, el)); return obj; },
      text(v) { if (v === undefined) return arr[0]?.textContent || ''; arr.forEach((el) => { el.textContent = String(v); }); return obj; },
      prop(k, v) { if (v === undefined) return arr[0]?._props?.[k]; arr.forEach((el) => { el._props[k] = v; }); return obj; },
      closest(s) { return wrap(arr.map((el) => el.closest(s)).filter(Boolean)); },
    });
    return obj;
  };
  return (sel) => {
    if (typeof sel !== 'string') return wrap(Array.isArray(sel) ? sel : [sel]);
    if (sel.startsWith('#') && !sel.includes(' ') && !sel.includes(',')) {
      const hit = root.id === sel.slice(1) ? root : root.querySelector(sel);
      return wrap(hit ? [hit] : []);
    }
    return wrap(root.querySelectorAll(sel));
  };
}

test('1. getNextMsgId scans max No.NNN and group creation pushes notices sequentially', () => {
  assert.equal(getNextMsgId([]), 'No.001');
  assert.equal(getNextMsgId([{ msgId: 'No.001' }]), 'No.002');
  assert.equal(getNextMsgId([{ msgId: 'No.005' }, { msgId: 'No.002' }, { msgId: 'No.001' }]), 'No.006');
  assert.equal(getNextMsgId([{ msgId: 'bad' }, { msgId: 'also_bad' }]), 'No.003');

  const groupModalsSrc = readSrc('packages/terminal/ui/group-modals-ui.js');
  assert.equal(groupModalsSrc.includes("createGroupNoticeEntry('No.001'"), false);
  const pushMatches = groupModalsSrc.match(/allLogs\[groupId\]\.push\(/g) || [];
  assert.ok(pushMatches.length >= 2, 'group-modals-ui.js should push initial notices sequentially');
});

test('2. Legacy duplicate No.001 group logs select, toggle, select-all, and delete strictly 1:1', async (t) => {
  const prevParent = globalThis.parent;
  const prevWin = globalThis.window;
  const prevGetVars = globalThis.getVariables;
  const prevAssignVars = globalThis.insertOrAssignVariables;
  const prevReplaceVars = globalThis.replaceVariables;
  const prevChatChar = uiState.currentChatChar;
  const prevBatchMode = uiState.batchMode;
  const prevBatchChar = uiState.batchCharKey;
  const prevHooks = { ...uiHooks };

  const chatVars = {
    feixun_logs: {
      group_dup: [
        { msgId: 'No.001', globalMsgId: 'g1', type: 'poke', senderName: '系统', content: '群聊创建。', gameTime: '01月01日 09:00' },
        { msgId: 'No.001', globalMsgId: 'g2', type: 'poke', senderName: '系统', content: '群聊初始成员：今汐、秧秧。', gameTime: '01月01日 09:00' },
        { msgId: 'No.002', globalMsgId: 'g3', type: 'text', isUser: false, senderName: '今汐', content: '大家好', gameTime: '01月01日 09:01' },
      ],
    },
    fx_summaries: { group_dup: [] },
  };
  sharedQueue.pendingLogs = {
    group_dup: [
      { msgId: 'No.001', globalMsgId: 'g1' },
      { msgId: 'No.001', globalMsgId: 'g2' },
    ],
  };

  const docRoot = makeNode('div', { id: 'doc-root' });
  const area = makeNode('div', { id: 'fx-chat-area' });
  const countEl = makeNode('span', { id: 'fx-batch-count' });
  const selectAllBtn = makeNode('button', { id: 'fx-batch-selectall', textContent: '全选' });
  const delBtn = makeNode('button', { id: 'fx-batch-delete', textContent: '删除' });
  const cancelBtn = makeNode('button', { id: 'fx-batch-cancel', textContent: '取消' });
  [area, countEl, selectAllBtn, delBtn, cancelBtn].forEach((n) => docRoot.appendChild(n));
  const p$ = makeMiniJQ(docRoot);
  const mockDoc = {
    getElementById: (id) => (docRoot.id === id ? docRoot : docRoot.querySelector(`#${id}`)),
    createElement: (tag) => makeNode(tag),
  };
  globalThis.parent = { document: mockDoc, jQuery: p$ };
  globalThis.window = globalThis.parent;
  globalThis.getVariables = () => chatVars;
  globalThis.insertOrAssignVariables = async (patch) => { Object.assign(chatVars, patch); };
  globalThis.replaceVariables = async (next) => { Object.assign(chatVars, next); };

  const removedDomSets = [];
  let confirmMsg = '';
  const syncBatchUi = (n) => {
    p$('#fx-batch-count').text(`已选 ${n} 条`);
    p$('#fx-batch-delete').prop('disabled', n === 0);
    const total = p$('#fx-chat-area .fx-msg-row[data-batch-key], #fx-chat-area .fx-msg-poke-wrapper[data-batch-key]').length;
    const selVis = p$('#fx-chat-area .fx-msg-row[data-batch-key].fx-batch-selected, #fx-chat-area .fx-msg-poke-wrapper[data-batch-key].fx-batch-selected').length;
    p$('#fx-batch-selectall').text(total > 0 && selVis === total ? '取消全选' : '全选');
  };
  registerTerminalUiHooks({
    confirmDialog: async ({ message }) => { confirmMsg = message; return true; },
    updateBatchBarUI: syncBatchUi,
    updateGlobalBannerUI: () => {},
    setBatchBarVisible: () => {},
    renderChatMessages: () => {},
    updateSendButtonIcon: () => {},
    removeChatRowsFromDom: (set) => { removedDomSets.push(new Set(set)); },
  });

  t.after(() => {
    fxExitBatchMode();
    globalThis.parent = prevParent;
    globalThis.window = prevWin;
    globalThis.getVariables = prevGetVars;
    globalThis.insertOrAssignVariables = prevAssignVars;
    globalThis.replaceVariables = prevReplaceVars;
    uiState.currentChatChar = prevChatChar;
    uiState.batchMode = prevBatchMode;
    uiState.batchCharKey = prevBatchChar;
    sharedQueue.pendingLogs = {};
    Object.assign(uiHooks, prevHooks);
  });

  // 1) Entering batch mode via legacy msgId 'No.001' resolves to ONLY 'g1'
  fxEnterBatchMode('group_dup', 'No.001');
  assert.equal(uiState.batchSelected.size, 1);
  assert.equal(uiState.batchSelected.has('g1'), true);
  assert.equal(uiState.batchSelected.has('g2'), false);
  assert.equal(isMsgBatchSelected(chatVars.feixun_logs.group_dup[0], uiState.batchSelected), true);
  assert.equal(isMsgBatchSelected(chatVars.feixun_logs.group_dup[1], uiState.batchSelected), false);

  // 2) buildChatSliceHtml renders 3 unique sigs and ONLY 1 selected row
  const slice = buildChatSliceHtml({
    charKey: 'group_dup',
    logs: chatVars.feixun_logs.group_dup,
    fromIdx: 0,
    toIdx: 3,
    bm: true,
    fxHiddenFromIdx: 0,
    userName: '漂泊者',
    userAvatar: '',
    isGroup: true,
    lastUserIndex: -1,
    nowGameParsed: null,
    favEmojiSet: new Set(),
  });
  assert.deepEqual(slice.msgIds, ['g1', 'g2', 'g3']);
  assert.equal(slice.sigs.size, 3);
  assert.equal((slice.html.match(/fx-batch-selected/g) || []).length, 1);
  assert.equal(slice.html.includes('data-batch-key="g1"'), true);
  assert.equal(slice.html.includes('data-batch-key="g2"'), true);

  // 3) Build DOM rows (including a .fx-typing-row) and test click toggling + select-all toggle
  const row1 = makeNode('div', { className: 'fx-msg-poke-wrapper fx-batch-selected', attrs: { 'data-row-key': 'g1', 'data-row-msgid': 'No.001', 'data-batch-key': 'g1', 'data-msgid': 'No.001' } });
  const row2 = makeNode('div', { className: 'fx-msg-poke-wrapper', attrs: { 'data-row-key': 'g2', 'data-row-msgid': 'No.001', 'data-batch-key': 'g2', 'data-msgid': 'No.001' } });
  const row2Mask = makeNode('div', { className: 'fx-batch-row-mask', attrs: { 'data-batch-key': 'g2', 'data-msgid': 'No.001' } });
  row2.appendChild(row2Mask);
  const row3 = makeNode('div', { className: 'fx-msg-row other', attrs: { 'data-row-key': 'g3', 'data-row-msgid': 'No.002', 'data-batch-key': 'g3', 'data-msgid': 'No.002' } });
  const row3Quote = makeNode('div', { className: 'fx-msg-quote', attrs: { 'data-char': 'group_dup', 'data-target-msgid': 'No.001' } });
  row3.appendChild(row3Quote);
  const typingRow = makeNode('div', { className: 'fx-msg-row other fx-typing-row' });
  [row1, row2, row3, typingRow].forEach((n) => area.appendChild(n));

  assert.equal(findMsgRowEl(area, 'g2'), row2);

  const store = new DisposableStore();
  let hijackedQuote = false;
  bindChatAreaClicks(area, p$, store, {
    onAction: () => { hijackedQuote = true; },
    onQuote: () => { hijackedQuote = true; },
    onTimeFix: () => {},
    onTimeEdit: () => {},
    onBatchChange: () => syncBatchUi(uiState.batchSelected.size),
    onPayCard: () => {},
    onAvatarDblClick: () => {},
    onAvatarClick: () => {},
  });
  bindChatSendAndBatchBar(mockDoc, p$, store);

  // Clicking row2 mask selects g2 -> 2 selected
  area.dispatchEvent({ type: 'click', target: row2Mask, stopPropagation() {} });
  assert.equal(uiState.batchSelected.size, 2);
  assert.equal(row2.classList.contains('fx-batch-selected'), true);
  assert.equal(countEl.textContent, '已选 2 条');

  // Clicking quote child inside row3 during batchMode selects g3 WITHOUT firing onQuote
  area.dispatchEvent({ type: 'click', target: row3Quote, stopPropagation() {} });
  assert.equal(hijackedQuote, false);
  assert.equal(uiState.batchSelected.size, 3);
  assert.equal(selectAllBtn.textContent, '取消全选');

  // Clicking typingRow does nothing
  area.dispatchEvent({ type: 'click', target: typingRow, stopPropagation() {} });
  assert.equal(typingRow.classList.contains('fx-batch-selected'), false);
  assert.equal(uiState.batchSelected.size, 3);

  // Clicking select-all when all selected clears all and restores label to '全选'
  selectAllBtn.dispatchEvent({ type: 'click', stopPropagation() {} });
  assert.equal(uiState.batchSelected.size, 0);
  assert.equal(selectAllBtn.textContent, '全选');
  assert.equal(countEl.textContent, '已选 0 条');

  // Clicking select-all again selects all 3 selectable rows and skips typingRow
  selectAllBtn.dispatchEvent({ type: 'click', stopPropagation() {} });
  assert.equal(uiState.batchSelected.size, 3);
  assert.equal(typingRow.classList.contains('fx-batch-selected'), false);
  assert.equal(selectAllBtn.textContent, '取消全选');

  // 4) Delete ONLY g1 -> g2 (duplicate No.001) and g3 survive untouched!
  uiState.batchSelected.clear();
  uiState.batchSelected.add(getMsgBatchKey(chatVars.feixun_logs.group_dup[0]));
  await fxBatchDelete();
  assert.match(confirmMsg, /选中的 1 条消息/);
  assert.deepEqual(chatVars.feixun_logs.group_dup.map((m) => m.globalMsgId), ['g2', 'g3']);
  assert.deepEqual(sharedQueue.pendingLogs.group_dup.map((m) => m.globalMsgId), ['g2']);
  assert.equal(removedDomSets.length, 1);
  assert.equal(removedDomSets[0].has('g1'), true);
  assert.equal(removedDomSets[0].has('g2'), false);

  // Direct fxPurgePendingLogs key test
  fxPurgePendingLogs('group_dup', new Set(['g2']));
  assert.equal(sharedQueue.pendingLogs.group_dup.length, 0);
  store.dispose();
});

test('3. Right group drawer removes 群公告 completely and places group-mgr in member header', (t) => {
  const prevParent = globalThis.parent;
  const prevWin = globalThis.window;
  const prevGetVars = globalThis.getVariables;
  const prevChatChar = uiState.currentChatChar;

  const panel = makeNode('div', { id: 'fx-main-panel', className: 'fx-desktop fx-split fx-in-chat' });
  panel.clientWidth = 1040;
  const pages = makeNode('div', { className: 'fx-thread-pages' });
  pages.clientWidth = 980;
  const hdrRight = makeNode('div', { className: 'fx-header-right' });
  const chatView = makeNode('div', { id: 'fx-view-chat', className: 'fx-view active' });
  pages.appendChild(hdrRight);
  pages.appendChild(chatView);
  panel.appendChild(pages);
  const doc = { createElement: (tag) => makeNode(tag) };
  panel.ownerDocument = doc;
  const ls = new Map();
  globalThis.parent = { document: doc, localStorage: { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)) } };
  globalThis.window = globalThis.parent;
  globalThis.getVariables = () => ({
    fx_groups: { group_test: { name: '群聊测试', notice: '旧公告不应出现', members: ['漂泊者', '今汐', '秧秧'] } },
  });
  uiState.currentChatChar = 'group_test';

  t.after(() => {
    globalThis.parent = prevParent;
    globalThis.window = prevWin;
    globalThis.getVariables = prevGetVars;
    uiState.currentChatChar = prevChatChar;
  });

  assert.equal(syncPcInfoDrawer(panel, true), true);
  const drawer = pages.querySelector('#fx-pc-info-drawer');
  assert.equal(drawer.innerHTML.includes('群公告'), false);
  assert.equal(drawer.innerHTML.includes('暂无群公告'), false);
  assert.match(drawer.innerHTML, /data-drawer-act="group-mgr"/);
  assert.match(drawer.innerHTML, /群聊成员 3/);
  assert.match(drawer.innerHTML, /data-drawer-act="quick-invite"/);

  const profileCss = readSrc('packages/terminal/ui/styles/contact-profile.css');
  assert.equal(profileCss.includes('.fx-pcd-ntc'), false);
});

test('4. 72px Avatar-Only left sidebar collapse persists state, disables transition during drag, and styles cleanly', (t) => {
  const prevParent = globalThis.parent;
  const prevWin = globalThis.window;
  const ls = new Map();
  globalThis.parent = { localStorage: { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)) } };
  globalThis.window = globalThis.parent;
  t.after(() => { globalThis.parent = prevParent; globalThis.window = prevWin; });

  const panel = makeNode('div', { id: 'fx-main-panel', className: 'fx-desktop' });
  const pages = makeNode('div', { className: 'fx-thread-pages' });
  pages.clientWidth = 960;
  const viewList = makeNode('div', { id: 'fx-view-list', className: 'fx-view active' });
  viewList.offsetWidth = 256;
  const searchBar = makeNode('div', { id: 'fx-list-search-bar' });
  const toggleBtn = makeNode('button', { id: 'fx-pc-list-toggle', attrs: { 'data-action': 'pc-list-toggle' } });
  searchBar.appendChild(toggleBtn);
  viewList.appendChild(searchBar);
  const divider = makeNode('div', { className: 'fx-divider' });
  pages.appendChild(viewList);
  pages.appendChild(divider);
  panel.appendChild(pages);

  const store = new DisposableStore();
  bindContactDivider(store, panel);
  syncDesktopChat(panel, true);
  assert.equal(pages.classList.contains('fx-list-collapsed'), false);

  // Click toggle -> collapses & persists
  panel.dispatchEvent({ type: 'click', target: toggleBtn, stopPropagation() {} });
  assert.equal(pages.classList.contains('fx-list-collapsed'), true);
  assert.equal(ls.get(PC_LIST_COLLAPSED_LS), '1');
  assert.equal(toggleBtn.getAttribute('aria-expanded'), 'false');
  assert.equal(toggleBtn.classList.contains('is-collapsed'), true);

  // Divider pointerdown disables transition via .fx-col-resizing; pointerup restores
  divider.dispatchEvent({ type: 'pointerdown', button: 0, isPrimary: true, clientX: 72, pointerId: 1 });
  assert.equal(pages.classList.contains('fx-col-resizing'), true);
  divider.dispatchEvent({ type: 'pointerup', pointerId: 1 });
  assert.equal(pages.classList.contains('fx-col-resizing'), false);

  // Leave split and re-enter split -> restores persisted collapsed state
  viewList.classList.remove('active');
  syncDesktopChat(panel, true);
  assert.equal(pages.classList.contains('fx-list-collapsed'), false);
  viewList.classList.add('active');
  syncDesktopChat(panel, true);
  assert.equal(pages.classList.contains('fx-list-collapsed'), true);

  // expandSplitContactList expands & persists '0'
  assert.equal(expandSplitContactList(panel), true);
  assert.equal(pages.classList.contains('fx-list-collapsed'), false);
  assert.equal(ls.get(PC_LIST_COLLAPSED_LS), '0');
  store.dispose();

  const desktopCss = readSrc('packages/terminal/ui/styles/desktop-chat.css');
  const profileCss = readSrc('packages/terminal/ui/styles/contact-profile.css');
  const listCss = readSrc('packages/terminal/ui/styles/contact-list.css');
  const listJs = readSrc('packages/terminal/ui/contact-list-ui.js');

  assert.match(desktopCss, /\.fx-split \.fx-thread-pages\.fx-list-collapsed\s*\{\s*grid-template-columns:\s*72px minmax\(440px, 1fr\);/);
  assert.equal(desktopCss.includes('.fx-list-collapsed #fx-view-list'), false);
  assert.match(desktopCss, /\.fx-split \.fx-thread-pages\.fx-col-resizing\s*\{\s*transition:\s*none !important;\s*\}/);
  assert.match(profileCss, /\.fx-list-collapsed\.fx-info-drawer-open\s*\{\s*grid-template-columns:\s*72px minmax\(420px, 1fr\) 220px;/);
  assert.match(listCss, /\.fx-list-collapsed #fx-plus-popover\s*\{\s*left:\s*8px;\s*right:\s*auto;/);
  assert.match(listCss, /\.fx-list-collapsed \.fx-contact-item\.is-current::before/);
  assert.match(listJs, /class="\$\{rowCls\}" data-char="\$\{escHtml\(c\.key\)\}" title="\$\{escHtml\(c\.rawDisplayName\)\}"/);
  assert.match(listJs, /rowEl\.title = info\.rawDisplayName;/);
});

test('5. Header popovers (open & closing) elevate strictly above #fx-global-status without clipping', () => {
  const desktopCss = readSrc('packages/terminal/ui/styles/desktop-chat.css');
  const wechatCss = readSrc('packages/terminal/ui/styles/wechat-nav.css');
  const shellCss = readSrc('packages/terminal/ui/styles/shell-chat.css');

  assert.match(shellCss, /#fx-global-status[\s\S]*z-index:\s*var\(--fx-z-status-banner,\s*34\)/);
  assert.match(desktopCss, /#fx-main-panel\.fx-split \.fx-header-main:has\(\.fx-hdr-popover\.is-open, \.fx-hdr-popover\.is-closing\)/);
  assert.match(desktopCss, /#fx-main-panel\.fx-split #fx-list-search-bar:has\(\.fx-hdr-popover\.is-open, \.fx-hdr-popover\.is-closing\)\s*\{\s*z-index:\s*calc\(var\(--fx-z-popover, 60\) \+ 4\);/);
  assert.match(desktopCss, /#fx-main-panel\.fx-split #fx-view-list:has\(\.fx-hdr-popover\.is-open, \.fx-hdr-popover\.is-closing\)\s*\{\s*z-index:\s*calc\(var\(--fx-z-popover, 60\) \+ 4\);\s*overflow:\s*visible;\s*contain:\s*none;/);
  assert.match(desktopCss, /#fx-main-panel:has\(#fx-pc-mode-popover\.is-open, #fx-pc-mode-popover\.is-closing\) \.fx-pc-window-bar/);
  assert.match(wechatCss, /#fx-main-panel#fx-main-panel\.fx-has-popover-open \.fx-header,\s*#fx-main-panel#fx-main-panel \.fx-header:has\(\.fx-hdr-popover\.is-open, \.fx-hdr-popover\.is-closing\)\s*\{\s*z-index:\s*calc\(var\(--fx-z-popover, 60\) \+ 4\);/);
});

test('6. All touched R6 Chat UX files stay within line budgets and have zero inline event handlers', () => {
  const caps = [
    ['packages/terminal/ui/group-modals-ui.js', 500],
    ['packages/terminal/core/host-env.js', 500],
    ['packages/terminal/core/send-delete.js', 500],
    ['packages/terminal/core/storage-config.js', 500],
    ['packages/terminal/ui/chat-view-render.js', 500],
    ['packages/terminal/ui/chat-view-ui.js', 500],
    ['packages/terminal/ui/chat-actions-ui.js', 500],
    ['packages/terminal/ui/settings-modals-ui.js', 500],
    ['packages/terminal/ui/styles/shell-chat.css', 400],
    ['packages/terminal/ui/shell/pc-chat-info-drawer.js', 500],
    ['packages/terminal/ui/styles/contact-profile.css', 500],
    ['packages/terminal/ui/shell/desktop-chat.js', 400],
    ['packages/terminal/ui/contact-list-ui.js', 500],
    ['packages/terminal/ui/styles/desktop-chat.css', 400],
    ['packages/terminal/ui/styles/contact-list.css', 500],
    ['packages/terminal/ui/styles/wechat-nav.css', 500],
  ];
  const inlineEvtRe = /\bon(?:click|change|input|submit|keydown|keyup|mouseover|mouseout|mousedown|mouseup|focus|blur|dblclick)\s*=/i;
  for (const [rel, cap] of caps) {
    const content = readSrc(rel);
    const lines = content.split(/\r?\n/).length;
    assert.ok(lines <= cap, `${rel} is ${lines} lines (cap ${cap})`);
    if (rel.endsWith('.js')) {
      assert.equal(inlineEvtRe.test(content), false, `${rel} must not contain inline event handlers`);
    }
  }
});
