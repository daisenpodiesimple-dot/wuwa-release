import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DisposableStore } from '../shared/utils/dom.js';
import { uiState } from '../packages/terminal/core/state.js';
import { bindContactDivider, syncDesktopChat } from '../packages/terminal/ui/shell/desktop-chat.js';
import {
  PC_DRAWER_LS_DM, PC_DRAWER_LS_GROUP, PC_DRAWER_MIN_PANEL_W,
  bindPcInfoDrawer, ensurePcInfoDrawerDom, isPcDrawerEligible,
  readDrawerPref, syncPcInfoDrawer, writeDrawerPref,
} from '../packages/terminal/ui/shell/pc-chat-info-drawer.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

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
  const matchOne = (n, s) => {
    if (!s) return false;
    if (s.startsWith('#')) {
      const [idPart, ...cls] = s.slice(1).split('.');
      return n.id === idPart && cls.every((c) => n.classList.contains(c));
    }
    if (s.startsWith('.')) {
      const [clsPart, ...ap] = s.split('[');
      const okC = clsPart.slice(1).split('.').every((c) => n.classList.contains(c));
      const okA = ap.every((p) => {
        const m = p.match(/^([^=\]]+)(?:="([^"]*)")?\]$/);
        return !m || (m[2] === undefined ? n._a.has(m[1]) : n._a.get(m[1]) === m[2]);
      });
      return okC && okA;
    }
    const m = s.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
    return Boolean(m && (m[2] === undefined ? n._a.has(m[1]) : n._a.get(m[1]) === m[2]));
  };
  const node = {
    tagName: tag.toUpperCase(), id, _a: attrMap,
    classList: makeClassList(className ? className.split(/\s+/) : []),
    dataset: {}, style: {}, hidden: false, children: [], parentNode: null,
    innerHTML: '', textContent, clientWidth: 0,
    set className(v) { this.classList = makeClassList(String(v || '').split(/\s+/).filter(Boolean)); },
    get className() { return ''; },
    setAttribute(k, v) { attrMap.set(k, String(v)); if (k === 'id') this.id = String(v); },
    getAttribute(k) { return attrMap.has(k) ? attrMap.get(k) : null; },
    appendChild(c) { c.parentNode = this; this.children.push(c); return c; },
    insertBefore(c, r) { c.parentNode = this; const i = r ? this.children.indexOf(r) : -1; i >= 0 ? this.children.splice(i, 0, c) : this.children.push(c); return c; },
    before(s) { this.parentNode?.insertBefore(s, this); },
    after(s) { if (!this.parentNode) return; s.parentNode = this.parentNode; const i = this.parentNode.children.indexOf(this); i >= 0 ? this.parentNode.children.splice(i + 1, 0, s) : this.parentNode.children.push(s); },
    contains(o) { for (let c = o; c; c = c.parentNode) if (c === this) return true; return false; },
    matches(sel) { return sel.split(',').some((p) => matchOne(this, p.trim())); },
    closest(sel) {
      if (sel.includes(' ')) {
        const [anc, leaf] = sel.trim().split(/\s+/);
        if (!this.matches(leaf)) return null;
        for (let p = this.parentNode; p; p = p.parentNode) if (p.matches(anc)) return this;
        return null;
      }
      for (let c = this; c; c = c.parentNode) if (c.matches(sel)) return c;
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children) {
          if (sel.includes(' ')) {
            const [anc, leaf] = sel.trim().split(/\s+/);
            if (c.matches(leaf)) {
              for (let p = c.parentNode; p; p = p.parentNode) if (p.matches(anc)) { out.push(c); break; }
            }
          } else if (c.matches(sel)) out.push(c);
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
    listenerCount(type) { return listeners.get(type)?.size || 0; },
  };
  return node;
}

function setupMockEnv(t, { panelW = 1040, groups = {}, logs = {}, rel = { fav: 45, trust: 62, intimacy: 18 } } = {}) {
  const prev = { w: globalThis.window, d: globalThis.document, l: globalThis.localStorage, r: globalThis.ResizeObserver, c: uiState.currentChatChar };
  const lsMap = new Map();
  const storage = { getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null), setItem: (k, v) => lsMap.set(k, String(v)), removeItem: (k) => lsMap.delete(k) };

  let roCb = null, roDisc = false, roObs = null;
  class MockRO {
    constructor(cb) { roCb = cb; }
    observe(el) { roObs = el; }
    disconnect() { roDisc = true; }
  }

  const doc = { createElement: (tag) => makeNode(tag), getElementById: (id) => (id === 'fx-main-panel' ? panel : panel.querySelector(`#${id}`)) };
  const panel = makeNode('div', { id: 'fx-main-panel', className: 'fx-desktop fx-split fx-in-chat' });
  panel.ownerDocument = doc;
  panel.clientWidth = panelW;

  const pages = makeNode('div', { className: 'fx-thread-pages' });
  pages.clientWidth = panelW - 60;
  panel.appendChild(pages);

  const hdrRight = makeNode('div', { className: 'fx-header-right' });
  const moreBtn = makeNode('button', { id: 'fx-chat-more-btn', className: 'fx-hdr-icon-btn' });
  hdrRight.appendChild(moreBtn);
  pages.appendChild(hdrRight);

  let settingsClicks = 0;
  const settingsBtn = makeNode('button', { attrs: { 'data-open-fx-settings': '' } });
  settingsBtn.click = () => { settingsClicks += 1; };
  pages.appendChild(settingsBtn);

  const chatView = makeNode('div', { id: 'fx-view-chat', className: 'fx-view active' });
  const payTile = makeNode('button', { id: 'fx-plus-pay-btn' });
  payTile.appendChild(makeNode('span', { id: 'fx-plus-pay-lbl', textContent: '转账' }));
  payTile.appendChild(makeNode('span', { id: 'fx-plus-pay-ico' }));
  chatView.appendChild(payTile);

  const relBar = makeNode('div', { id: 'fx-header-rel-bar' });
  for (const [axis, val] of Object.entries(rel)) {
    const chip = makeNode('span', { className: 'fx-rel-chip', attrs: { 'data-rel-axis': axis } });
    chip.appendChild(makeNode('b', { className: 'fx-rel-val', textContent: String(val) }));
    relBar.appendChild(chip);
  }
  chatView.appendChild(relBar);
  pages.appendChild(makeNode('div', { id: 'fx-view-list' }));
  pages.appendChild(makeNode('div', { className: 'fx-divider' }));
  pages.appendChild(chatView);

  const mockWin = {
    document: doc, localStorage: storage, ResizeObserver: MockRO,
    SillyTavern: { getContext: () => ({ name1: '漂泊者' }) },
    TavernHelper: { getVariables: ({ type } = {}) => (type === 'chat' ? { fx_groups: groups, feixun_logs: logs, fx_user_profile: { avatar: '' } } : {}) },
    addEventListener() {}, removeEventListener() {},
  };
  mockWin.parent = mockWin;
  Object.assign(globalThis, { window: mockWin, document: doc, localStorage: storage, ResizeObserver: MockRO });

  t.after(() => {
    Object.assign(globalThis, { window: prev.w, document: prev.d, localStorage: prev.l, ResizeObserver: prev.r });
    uiState.currentChatChar = prev.c;
  });
  return { panel, pages, hdrRight, moreBtn, storage, triggerRo: () => roCb?.(), getRo: () => ({ observed: roObs, disconnected: roDisc }), getSettingsClicks: () => settingsClicks };
}

test('1. 动态挂载抽屉与切换按钮（零修改 panel.html）且保持幂等', (t) => {
  const { panel, pages, hdrRight, moreBtn } = setupMockEnv(t);
  const first = ensurePcInfoDrawerDom(panel);
  assert.equal(first.drawer?.id, 'fx-pc-info-drawer');
  assert.equal(first.drawer?.parentNode, pages);
  assert.equal(first.toggleBtn?.id, 'fx-chat-drawer-toggle');
  assert.equal(first.toggleBtn?.getAttribute('data-action'), 'pc-info-drawer-toggle');
  assert.equal(hdrRight.children.indexOf(first.toggleBtn), hdrRight.children.indexOf(moreBtn) - 1);

  const second = ensurePcInfoDrawerDom(panel);
  assert.equal(second.drawer, first.drawer);
  assert.equal(second.toggleBtn, first.toggleBtn);

  const panelHtml = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/templates/panel.html'), 'utf8');
  assert.equal(panelHtml.includes('fx-pc-info-drawer'), false);
  assert.equal(panelHtml.includes('fx-chat-drawer-toggle'), false);
});

test('2. 群聊默认展开（含群主/群聊管理入口/成员筛选，无群公告占位）与私聊默认收起及持久化切换', (t) => {
  const env = setupMockEnv(t, {
    panelW: 1040,
    groups: {
      group_1: { name: '今州联络群', notice: '今晚八点边庭集合', members: ['漂泊者', '今汐', '秧秧', '炽霞', '散华', '白芷', '守岸人'] },
      group_2: { name: '三人小队', members: ['漂泊者', '今汐', '秧秧'] },
      group_3: { name: '空白公告群', members: ['漂泊者', '守岸人'] },
    },
    logs: { group_2: [{ type: 'notice', text: '群聊日志里的最新公告' }] },
    rel: { fav: 78, trust: 64, intimacy: 31 },
  });
  const store = new DisposableStore();
  bindPcInfoDrawer(store, env.panel);

  uiState.currentChatChar = 'group_1';
  assert.equal(readDrawerPref(true), true);
  assert.equal(syncPcInfoDrawer(env.panel, true), true);
  assert.equal(env.pages.classList.contains('fx-info-drawer-open'), true);
  const drawer = env.pages.querySelector('#fx-pc-info-drawer');
  assert.equal(drawer.innerHTML.includes('群公告'), false, '右侧群聊抽屉不应渲染不存在的群公告');
  assert.equal(drawer.innerHTML.includes('暂无群公告'), false);
  assert.match(drawer.innerHTML, /data-drawer-act="group-mgr"/);
  assert.match(drawer.innerHTML, /群聊成员 7/);
  assert.match(drawer.innerHTML, /群主/);
  assert.match(drawer.innerHTML, /data-drawer-role="member-filter"/);

  uiState.currentChatChar = 'group_2';
  assert.equal(syncPcInfoDrawer(env.panel, true), true);
  assert.equal(drawer.innerHTML.includes('群公告'), false);
  assert.match(drawer.innerHTML, /data-drawer-act="group-mgr"/);
  assert.match(drawer.innerHTML, /群聊成员 3/);
  assert.equal(drawer.innerHTML.includes('data-drawer-role="member-filter"'), false);

  uiState.currentChatChar = 'group_3';
  assert.equal(syncPcInfoDrawer(env.panel, true), true);
  assert.equal(drawer.innerHTML.includes('暂无群公告'), false);
  assert.match(drawer.innerHTML, /黑海岸/);

  const flt = makeNode('input', { attrs: { 'data-drawer-role': 'member-filter' } });
  const rowA = makeNode('button', { className: 'fx-pcd-m', attrs: { 'data-ms': '今汐 今州' } });
  const rowB = makeNode('button', { className: 'fx-pcd-m', attrs: { 'data-ms': '守岸人 黑海岸' } });
  const emptyNode = makeNode('div', { className: 'fx-pcd-mempty' });
  emptyNode.hidden = true;
  drawer.children.length = 0;
  [flt, rowA, rowB, emptyNode].forEach((n) => drawer.appendChild(n));
  flt.value = '守岸';
  env.panel.dispatchEvent({ type: 'input', target: flt });
  assert.equal(rowA.hidden, true);
  assert.equal(rowB.hidden, false);
  assert.equal(emptyNode.hidden, true);
  flt.value = '不存在';
  env.panel.dispatchEvent({ type: 'input', target: flt });
  assert.equal(rowB.hidden, true);
  assert.equal(emptyNode.hidden, false);

  // 1-on-1 DM: CLOSED by default
  uiState.currentChatChar = '今汐';
  assert.equal(readDrawerPref(false), false);
  assert.equal(syncPcInfoDrawer(env.panel, true), false);
  assert.equal(env.pages.classList.contains('fx-info-drawer-open'), false);

  // Toggle open DM drawer & persist
  const toggleBtn = env.hdrRight.querySelector('#fx-chat-drawer-toggle');
  env.panel.dispatchEvent({ type: 'click', target: toggleBtn, stopPropagation() {} });
  assert.equal(env.storage.getItem(PC_DRAWER_LS_DM), '1');
  assert.equal(env.pages.classList.contains('fx-info-drawer-open'), true);
  assert.equal(env.panel.classList.contains('fx-pc-drawer-ready'), true);
  for (const re of [/今汐/, /三轴关系/, /78/, /64/, /31/, /角色资料/, /记忆归档日志/, /会话外观/, /独立 API/, /批量管理/, /置顶聊天/]) {
    assert.match(drawer.innerHTML, re);
  }

  const appAct = makeNode('button', { attrs: { 'data-drawer-act': 'appearance' } });
  drawer.appendChild(appAct);
  env.panel.dispatchEvent({ type: 'click', target: appAct });
  assert.equal(env.getSettingsClicks(), 1);

  writeDrawerPref(true, false);
  assert.equal(env.storage.getItem(PC_DRAWER_LS_GROUP), '0');
  store.dispose();
});

test('3. 宽度守卫 (< 960px)、伴随/悬浮/中屏隔离、ResizeObserver 自动隐藏与 DisposableStore 清理', (t) => {
  const env = setupMockEnv(t, { panelW: 1020, groups: { group_1: { name: '测试群', members: ['漂泊者', '今汐'] } } });
  uiState.currentChatChar = 'group_1';
  const store = new DisposableStore();
  bindContactDivider(store, env.panel);

  assert.equal(env.getRo().observed, env.panel);
  syncDesktopChat(env.panel, true);
  assert.equal(env.pages.classList.contains('fx-info-drawer-open'), true);

  env.panel.clientWidth = PC_DRAWER_MIN_PANEL_W - 80;
  env.pages.clientWidth = 820;
  env.triggerRo();
  assert.equal(isPcDrawerEligible(env.panel, true), false);
  assert.equal(env.pages.classList.contains('fx-info-drawer-open'), false);
  assert.equal(env.hdrRight.querySelector('#fx-chat-drawer-toggle').hidden, true);

  env.panel.clientWidth = 1020;
  env.pages.clientWidth = 960;
  env.triggerRo();
  assert.equal(env.pages.classList.contains('fx-info-drawer-open'), true);

  for (const mode of ['left', 'right', 'float']) {
    env.panel.dataset.pcCompanion = mode;
    assert.equal(isPcDrawerEligible(env.panel, true), false);
  }
  delete env.panel.dataset.pcCompanion;
  env.panel.classList.add('fx-pc-mid');
  assert.equal(isPcDrawerEligible(env.panel, true), false);
  env.panel.classList.remove('fx-pc-mid');

  syncDesktopChat(env.panel, false);
  assert.equal(env.pages.classList.contains('fx-info-drawer-open'), false);

  store.dispose();
  assert.equal(env.getRo().disconnected, true);
  assert.equal(env.panel.listenerCount('click'), 0);
  assert.equal(env.panel.listenerCount('input'), 0);
});

test('4. CSS 桌面双栏守卫（地区委托 & 故事神鱼）与工程红线（行数 <= 400L、零内联事件）', () => {
  const guard = '#fx-main-panel.fx-pc-wide';
  const cpCss = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/contact-profile.css'), 'utf8');
  const btyCss = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/bounty.css'), 'utf8');
  const oraCss = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/styles/oracle.css'), 'utf8');

  assert.match(cpCss, /\.fx-thread-pages\.fx-info-drawer-open/);
  assert.match(cpCss, /minmax\(420px,\s*1fr\)\s*220px/);
  assert.match(cpCss, /#fx-pc-info-drawer/);
  assert.match(cpCss, /#fx-chat-drawer-toggle/);

  assert.equal(btyCss.includes(guard), true);
  assert.match(btyCss, /@media\s*\(min-width:\s*720px\)/);
  assert.match(btyCss, /grid-template-columns:\s*236px\s+minmax\(0,\s*1fr\)/);
  assert.match(btyCss, /content:\s*'刷新当地委托'/);
  assert.match(btyCss, /repeat\(auto-fill,\s*minmax\(260px,\s*1fr\)\)/);

  assert.equal(oraCss.includes(guard), true);
  assert.match(oraCss, /@media\s*\(min-width:\s*720px\)/);
  assert.match(oraCss, /grid-template-columns:\s*232px\s+minmax\(0,\s*1fr\)/);
  assert.match(oraCss, /max-width:\s*680px/);

  for (const [relPath, maxLines] of [
    ['packages/terminal/ui/shell/pc-chat-info-drawer.js', 260],
    ['packages/terminal/ui/shell/desktop-chat.js', 400],
    ['packages/terminal/ui/styles/contact-profile.css', 400],
    ['packages/terminal/ui/styles/bounty.css', 400],
    ['packages/terminal/ui/styles/oracle.css', 400],
    ['tests/terminal-pc-drawer-bounty-oracle.test.mjs', 400],
  ]) {
    const content = fs.readFileSync(path.join(ROOT, relPath), 'utf8');
    const lines = content.split(/\r?\n/).length;
    assert.ok(lines <= maxLines, `${relPath} line count ${lines} exceeds ${maxLines}`);
    if (relPath.endsWith('.js')) {
      assert.equal(/\bon(?:click|change|input|error|load)\s*=/i.test(content), false, `${relPath} must have zero inline events`);
    }
  }
});
