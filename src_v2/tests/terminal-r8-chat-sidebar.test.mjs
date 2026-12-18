import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { DisposableStore } from '../shared/utils/dom.js';
import { uiHooks, uiState } from '../packages/terminal/core/state.js';
import { syncDesktopChat } from '../packages/terminal/ui/shell/desktop-chat.js';
import {
  PC_COMPOSER_DEFAULT_H,
  PC_COMPOSER_MIN_H,
  PC_COMPOSER_MAX_H,
  PC_COMPOSER_MAX_RATIO,
  PC_COMPOSER_HEIGHT_LS,
  clampComposerHeight,
  ensureComposerGripDom,
  syncPcComposerResize,
  bindPcComposerResize,
} from '../packages/terminal/ui/shell/pc-composer-resize.js';
import {
  PC_DRAWER_MIN_PANEL_W,
  syncPcInfoDrawer,
  bindPcInfoDrawer,
  readDrawerPref,
} from '../packages/terminal/ui/shell/pc-chat-info-drawer.js';
import {
  mutateGroupMembers,
  onGroupMutated,
} from '../packages/terminal/ui/group-modals-ui.js';
import { bindChatScrollAndInputEvents } from '../packages/terminal/ui/chat-view-scroll.js';
import {
  fxOpenAnchoredEmojiPanel,
  fxCloseEmojiPanel,
  fxRestoreEmojiPanelToChat,
} from '../packages/terminal/ui/emoji-panel-ui.js';
import { COMPOSER_TRANSFER_SVG, COMPOSER_REDPACKET_SVG } from '../packages/terminal/ui/payment-icons.js';
import { SEARCH_LENS_SVG } from '../packages/terminal/ui/shell/pc-chat-inspector-actions.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const readSrc = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function makeClassList(initial = '') {
  const set = new Set(String(initial).split(/\s+/).filter(Boolean));
  return {
    add: (...cs) => cs.forEach((c) => c && set.add(c)),
    remove: (...cs) => cs.forEach((c) => set.delete(c)),
    contains: (c) => set.has(c),
    toggle: (c, force) => {
      const next = force === undefined ? !set.has(c) : Boolean(force);
      if (next) set.add(c);
      else set.delete(c);
      return next;
    },
    toString: () => [...set].join(' '),
  };
}

function makeNode(tag = 'div', { id = '', className = '', attrs = {} } = {}) {
  const attrMap = new Map(Object.entries(attrs));
  const listeners = new Map();
  const cssVars = new Map();
  let capturedPid = null;
  const node = {
    tagName: tag.toUpperCase(),
    id,
    classList: makeClassList(className),
    dataset: {},
    style: {
      setProperty: (k, v) => cssVars.set(k, String(v)),
      getPropertyValue: (k) => cssVars.get(k) || '',
      removeProperty: (k) => cssVars.delete(k),
    },
    children: [],
    parentNode: null,
    parentElement: null,
    hidden: false,
    innerHTML: '',
    textContent: '',
    value: '',
    clientWidth: 0,
    clientHeight: 0,
    offsetHeight: 0,
    scrollHeight: 160,
    get firstChild() { return this.children[0] || null; },
    get className() { return this.classList.toString(); },
    set className(v) { this.classList = makeClassList(v); },
    getAttribute(k) { return k === 'id' ? this.id : (attrMap.has(k) ? attrMap.get(k) : null); },
    setAttribute(k, v) { if (k === 'id') this.id = String(v); else attrMap.set(k, String(v)); },
    removeAttribute(k) { attrMap.delete(k); },
    appendChild(child) {
      if (!child) return child;
      if (child.parentNode) child.parentNode.children = child.parentNode.children.filter((x) => x !== child);
      child.parentNode = this;
      child.parentElement = this;
      this.children.push(child);
      return child;
    },
    insertBefore(child, ref) {
      if (!child) return child;
      if (child.parentNode) child.parentNode.children = child.parentNode.children.filter((x) => x !== child);
      child.parentNode = this;
      child.parentElement = this;
      const idx = ref ? this.children.indexOf(ref) : -1;
      if (idx >= 0) this.children.splice(idx, 0, child);
      else this.children.push(child);
      return child;
    },
    prepend(child) { return this.insertBefore(child, this.children[0] || null); },
    after(sibling) {
      if (!this.parentNode || !sibling) return;
      if (sibling.parentNode) sibling.parentNode.children = sibling.parentNode.children.filter((x) => x !== sibling);
      const idx = this.parentNode.children.indexOf(this);
      sibling.parentNode = this.parentNode;
      sibling.parentElement = this.parentNode;
      this.parentNode.children.splice(idx + 1, 0, sibling);
    },
    before(sibling) {
      if (!this.parentNode || !sibling) return;
      if (sibling.parentNode) sibling.parentNode.children = sibling.parentNode.children.filter((x) => x !== sibling);
      const idx = this.parentNode.children.indexOf(this);
      sibling.parentNode = this.parentNode;
      sibling.parentElement = this.parentNode;
      this.parentNode.children.splice(Math.max(0, idx), 0, sibling);
    },
    contains(target) {
      let cur = target;
      while (cur) { if (cur === this) return true; cur = cur.parentNode; }
      return false;
    },
    matches(sel) {
      return String(sel).split(',').map((s) => s.trim()).filter(Boolean).some((part) => {
        const tokens = part.split(/\s+/);
        const matchOne = (el, tok) => {
          const idM = tok.match(/#([A-Za-z0-9_-]+)/g) || [];
          for (const m of idM) if (el.id !== m.slice(1)) return false;
          const clsM = tok.match(/\.([A-Za-z0-9_-]+)/g) || [];
          for (const m of clsM) if (!el.classList.contains(m.slice(1))) return false;
          const attrM = tok.match(/\[([^\]=]+)(?:="([^"]*)")?\]/g) || [];
          for (const m of attrM) {
            const [, k, v] = m.match(/\[([^\]=]+)(?:="([^"]*)")?\]/);
            const got = el.getAttribute(k);
            if (v === undefined ? got === null : got !== v) return false;
          }
          return true;
        };
        if (!matchOne(this, tokens[tokens.length - 1])) return false;
        let anc = this.parentNode;
        for (let i = tokens.length - 2; i >= 0; i--) {
          let ok = false;
          while (anc) { if (matchOne(anc, tokens[i])) { ok = true; anc = anc.parentNode; break; } anc = anc.parentNode; }
          if (!ok) return false;
        }
        return true;
      });
    },
    closest(sel) {
      let cur = this;
      while (cur) { if (cur.matches?.(sel)) return cur; cur = cur.parentNode; }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => {
        for (const c of n.children) { if (c.matches?.(sel)) out.push(c); walk(c); }
      };
      walk(this);
      return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      const event = { target: this, currentTarget: this, preventDefault() {}, stopPropagation() {}, ...ev };
      for (const fn of [...(listeners.get(ev.type) || [])]) fn(event);
    },
    setPointerCapture(pid) { capturedPid = pid; },
    hasPointerCapture(pid) { return capturedPid === pid; },
    click() { this.dispatchEvent({ type: 'click', target: this }); },
  };
  return node;
}

test('1. Unified Composer Outline Icons, #fx-emoji-toggle Reparenting, .is-open Parity & chat-composer.css', (t) => {
  const panelHtml = readSrc('packages/terminal/ui/templates/panel.html');
  const composerCss = readSrc('packages/terminal/ui/styles/chat-composer.css');

  // All 7 composer icons unified to inline outline SVGs; #fx-send-icon preserved; zero FA residue on replaced buttons
  assert.match(panelHtml, /id="fx-plus-toggle"[^>]*><svg class="fx-plus-ico"[^>]*viewBox="0 0 24 24"[^>]*stroke-width="1\.85"/);
  assert.match(panelHtml, /id="fx-emoji-toggle"[^>]*><svg[^>]*viewBox="0 0 24 24"[^>]*stroke-width="1\.75"/);
  assert.match(panelHtml, /id="fx-newline-btn"[^>]*><svg[^>]*viewBox="0 0 24 24"[^>]*stroke-width="1\.75"/);
  assert.match(panelHtml, /id="fx-plus-photo-btn"[\s\S]*?<svg[^>]*viewBox="0 0 24 24"[^>]*stroke-width="1\.75"/);
  assert.match(panelHtml, /id="fx-plus-loc-btn"[\s\S]*?<svg[^>]*viewBox="0 0 24 24"[^>]*stroke-width="1\.75"/);
  assert.match(panelHtml, /id="fx-plus-transfer-btn"[\s\S]*?<svg[^>]*viewBox="0 0 24 24"[^>]*stroke-width="1\.75"/);
  assert.match(panelHtml, /id="fx-plus-redpacket-btn"[\s\S]*?<svg[^>]*viewBox="0 0 24 24"[^>]*stroke-width="1\.75"/);
  assert.match(panelHtml, /<i class="fa-solid fa-paper-plane" id="fx-send-icon"><\/i>/);
  for (const legacy of ['fa-face-smile', 'fa-image', 'fa-location-dot', 'fa-comment-medical']) {
    assert.equal(panelHtml.includes(legacy), false, `legacy icon ${legacy} must not remain in panel.html`);
  }
  assert.match(COMPOSER_TRANSFER_SVG, /stroke-width="1\.75"/);
  assert.match(COMPOSER_REDPACKET_SVG, /stroke-width="1\.75"/);

  // Zero static drawer/toggle/grip markup in panel.html
  assert.equal(panelHtml.includes('fx-pc-composer-grip'), false);
  assert.equal(panelHtml.includes('fx-pc-info-drawer'), false);

  // chat-composer.css unification & reduced motion
  assert.match(composerCss, /#fx-main-panel\.fx-split \.fx-plus-grid > :is\(\.fx-inline-emoji-btn, \.fx-plus-tile\)/);
  assert.match(composerCss, /\.fx-plus-tile-ico[\s\S]*transform:\s*none;/);
  assert.match(composerCss, /#fx-main-panel\.fx-split \.fx-input-area #fx-send-btn[\s\S]*min-width:\s*88px;\s*width:\s*auto;/);
  assert.match(composerCss, /font-size:\s*calc\(14px \* var\(--fx-font-scale,\s*1\)\);\s*line-height:\s*1\.45;/);
  assert.match(composerCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)/);

  // syncDesktopChat moves #fx-emoji-toggle to firstChild of .fx-plus-grid in split and restores to .fx-input-box
  const prevParent = globalThis.parent;
  const prevWin = globalThis.window;
  const prevChat = uiState.currentChatChar;
  const doc = { createElement: (tag) => makeNode(tag), addEventListener() {}, removeEventListener() {} };
  globalThis.parent = { document: doc, localStorage: { getItem: () => null, setItem() {} }, addEventListener() {}, removeEventListener() {} };
  globalThis.window = globalThis.parent;
  t.after(() => { globalThis.parent = prevParent; globalThis.window = prevWin; uiState.currentChatChar = prevChat; });

  const panel = makeNode('div', { id: 'fx-main-panel', className: 'fx-desktop' });
  panel.ownerDocument = doc;
  const pages = makeNode('div', { className: 'fx-thread-pages' });
  const chatView = makeNode('div', { id: 'fx-view-chat', className: 'fx-view active' });
  const inputArea = makeNode('div', { className: 'fx-input-area' });
  const inputBox = makeNode('div', { className: 'fx-input-box' });
  const emojiBtn = makeNode('button', { id: 'fx-emoji-toggle', className: 'fx-inline-emoji-btn' });
  const drawerInner = makeNode('div', { className: 'fx-plus-drawer-inner' });
  const plusGrid = makeNode('div', { className: 'fx-plus-grid' });
  const photoBtn = makeNode('button', { id: 'fx-plus-photo-btn', className: 'fx-plus-tile' });
  inputBox.appendChild(emojiBtn);
  inputArea.appendChild(inputBox);
  plusGrid.appendChild(photoBtn);
  drawerInner.appendChild(plusGrid);
  chatView.appendChild(inputArea);
  chatView.appendChild(drawerInner);
  pages.appendChild(chatView);
  panel.appendChild(pages);

  syncDesktopChat(panel, true);
  assert.equal(plusGrid.parentNode, inputArea);
  assert.equal(plusGrid.firstChild, emojiBtn);

  syncDesktopChat(panel, false);
  assert.equal(plusGrid.parentNode, drawerInner);
  assert.equal(emojiBtn.parentNode, inputBox);

  // .is-open parity on #fx-emoji-toggle via emoji-panel-ui.js
  const epNode = makeNode('div', { id: 'fx-emoji-panel' });
  panel.appendChild(epNode);
  const makeJqObj = (el) => ({
    0: el,
    length: el ? 1 : 0,
    parent: () => makeJqObj(el?.parentNode || null),
    appendTo: (target) => { target?.[0]?.appendChild?.(el); return makeJqObj(el); },
    hasClass: (c) => Boolean(el?.classList?.contains(c)),
    addClass: (c) => { String(c).split(/\s+/).forEach((k) => el?.classList?.add(k)); return makeJqObj(el); },
    removeClass: (c) => { String(c).split(/\s+/).forEach((k) => el?.classList?.remove(k)); return makeJqObj(el); },
    toggleClass: (c, f) => { el?.classList?.toggle(c, f); return makeJqObj(el); },
    css: () => makeJqObj(el),
    hide: () => makeJqObj(el),
  });
  const jq = (sel) => {
    if (sel === '#fx-emoji-panel') return makeJqObj(epNode);
    if (sel === '#fx-main-panel') return makeJqObj(panel);
    if (sel === '#fx-emoji-toggle') return makeJqObj(emojiBtn);
    return makeJqObj(null);
  };
  globalThis.parent.$ = jq;
  globalThis.parent.jQuery = jq;
  emojiBtn.getBoundingClientRect = () => ({ left: 20, top: 400, right: 52, bottom: 432, width: 32, height: 32 });
  panel.getBoundingClientRect = () => ({ left: 0, top: 0, right: 1000, bottom: 700, width: 1000, height: 700 });
  epNode.getBoundingClientRect = () => ({ left: 0, top: 0, right: 300, bottom: 260, width: 300, height: 260 });

  assert.equal(fxOpenAnchoredEmojiPanel(emojiBtn, () => {}), true);
  assert.equal(emojiBtn.classList.contains('is-open'), true);
  fxCloseEmojiPanel(true);
  assert.equal(emojiBtn.classList.contains('is-open'), false);
  fxOpenAnchoredEmojiPanel(emojiBtn, () => {});
  assert.equal(emojiBtn.classList.contains('is-open'), true);
  fxRestoreEmojiPanelToChat();
  assert.equal(emojiBtn.classList.contains('is-open'), false);
});

test('2. PC Composer Resize: Clamp, Pointer Drag, Dblclick, Keyboard, Cleanup & Scroll Guard', (t) => {
  assert.equal(PC_COMPOSER_DEFAULT_H, 118);
  assert.equal(PC_COMPOSER_MIN_H, 104);
  assert.equal(PC_COMPOSER_MAX_H, 340);
  assert.equal(PC_COMPOSER_MAX_RATIO, 0.48);

  assert.equal(clampComposerHeight(50, 800), 104);
  assert.equal(clampComposerHeight(500, 800), 340);
  assert.equal(clampComposerHeight(300, 500), 240); // floor(500 * 0.48) = 240
  assert.equal(clampComposerHeight(200, 200), 104); // never below min 104

  const prevParent = globalThis.parent;
  const prevWin = globalThis.window;
  const ls = new Map();
  let roCb = null;
  let roDisconnected = false;
  const doc = { createElement: (tag) => makeNode(tag), getElementById: (id) => (id === 'fx-input' ? inputEl : null) };
  globalThis.parent = {
    document: doc,
    localStorage: { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)) },
    ResizeObserver: class {
      constructor(cb) { roCb = cb; }
      observe() {}
      disconnect() { roDisconnected = true; }
    },
  };
  globalThis.window = globalThis.parent;
  t.after(() => { globalThis.parent = prevParent; globalThis.window = prevWin; });

  const panel = makeNode('div', { id: 'fx-main-panel', className: 'fx-desktop fx-split' });
  panel.ownerDocument = doc;
  const chatView = makeNode('div', { id: 'fx-view-chat', className: 'fx-view active' });
  chatView.clientHeight = 700;
  const inputArea = makeNode('div', { className: 'fx-input-area' });
  inputArea.offsetHeight = 118;
  const inputEl = makeNode('textarea', { id: 'fx-input', className: 'fx-input' });
  inputArea.appendChild(inputEl);
  chatView.appendChild(inputArea);
  panel.appendChild(chatView);

  const grip1 = ensureComposerGripDom(panel);
  const grip2 = ensureComposerGripDom(panel);
  assert.ok(grip1 && grip1 === grip2, 'ensureComposerGripDom must be idempotent');

  const store = new DisposableStore();
  bindPcComposerResize(store, panel);
  assert.equal(syncPcComposerResize(panel, true), 118);
  assert.equal(chatView.style.getPropertyValue('--fx-pc-composer-h'), '118px');

  // Pointer drag up by 82px -> 200px
  grip1.dispatchEvent({ type: 'pointerdown', button: 0, isPrimary: true, clientY: 500, pointerId: 7 });
  assert.equal(panel.classList.contains('fx-composer-resizing'), true);
  grip1.dispatchEvent({ type: 'pointermove', clientY: 418, pointerId: 7 });
  assert.equal(chatView.style.getPropertyValue('--fx-pc-composer-h'), '200px');
  grip1.dispatchEvent({ type: 'pointerup', pointerId: 7 });
  assert.equal(panel.classList.contains('fx-composer-resizing'), false);
  assert.equal(ls.get(PC_COMPOSER_HEIGHT_LS), '200');

  // ResizeObserver shrinks chatView -> clamps without overwriting saved pref
  chatView.clientHeight = 350; // floor(350 * 0.48) = 168
  roCb?.();
  assert.equal(chatView.style.getPropertyValue('--fx-pc-composer-h'), '168px');
  assert.equal(ls.get(PC_COMPOSER_HEIGHT_LS), '200');
  chatView.clientHeight = 700;
  roCb?.();
  assert.equal(chatView.style.getPropertyValue('--fx-pc-composer-h'), '200px');

  // Keyboard ArrowUp (+16), ArrowDown (-16), Home (reset 118)
  grip1.dispatchEvent({ type: 'keydown', key: 'ArrowUp' });
  assert.equal(chatView.style.getPropertyValue('--fx-pc-composer-h'), '216px');
  grip1.dispatchEvent({ type: 'keydown', key: 'ArrowDown' });
  assert.equal(chatView.style.getPropertyValue('--fx-pc-composer-h'), '200px');
  grip1.dispatchEvent({ type: 'keydown', key: 'Home' });
  assert.equal(chatView.style.getPropertyValue('--fx-pc-composer-h'), '118px');
  assert.equal(ls.get(PC_COMPOSER_HEIGHT_LS), '118');

  // Dblclick resets to default
  grip1.dispatchEvent({ type: 'keydown', key: 'ArrowUp' });
  assert.equal(chatView.style.getPropertyValue('--fx-pc-composer-h'), '134px');
  grip1.dispatchEvent({ type: 'dblclick' });
  assert.equal(chatView.style.getPropertyValue('--fx-pc-composer-h'), '118px');

  // Scroll guard in chat-view-scroll.js: skips Math.min(sh, 116) in .fx-split, applies in mobile
  const scrollStore = new DisposableStore();
  bindChatScrollAndInputEvents({ doc, hw: null, p$: () => ({ trigger() {} }), areaEl: null, disposables: scrollStore, onLoadMoreScroll: () => {} });
  inputEl.scrollHeight = 160;
  inputEl.style.height = '';
  inputEl.dispatchEvent({ type: 'input' });
  assert.equal(inputEl.style.height, '', 'PC .fx-split must NOT clamp #fx-input height via inline style');

  panel.classList.remove('fx-split');
  syncPcComposerResize(panel, false);
  assert.equal(chatView.style.getPropertyValue('--fx-pc-composer-h'), '');
  inputEl.dispatchEvent({ type: 'input' });
  assert.equal(inputEl.style.height, '116px', 'Mobile/Compact retains 116px auto-grow cap');

  scrollStore.dispose();
  store.dispose();
  assert.equal(roDisconnected, true);
});

test('3. Unified PC Right Inspector Absorbs ··· Menu, Quick Invite/Kick & mutateGroupMembers Owner Protection', async (t) => {
  const prevParent = globalThis.parent;
  const prevWin = globalThis.window;
  const prevGetVars = globalThis.getVariables;
  const prevInsertVars = globalThis.insertOrAssignVariables;
  const prevChat = uiState.currentChatChar;
  const prevConfirm = uiHooks.confirmDialog;
  const prevBuildList = uiHooks.buildContactList;
  const prevRenderMsgs = uiHooks.renderChatMessages;
  const prevGenerateRaw = globalThis.generateRaw;

  const chatVars = {
    fx_groups: {
      group_r8: { name: '黑海岸联络群', members: ['漂泊者', '今汐', '秧秧'] },
    },
    feixun_logs: {
      group_r8: [{ msgId: 'm1', content: 'hi' }],
      今汐: [],
    },
    fx_pinned_chars: [],
  };
  const ls = new Map();
  const doc = { createElement: (tag) => makeNode(tag), addEventListener() {}, removeEventListener() {} };
  globalThis.parent = {
    document: doc,
    localStorage: { getItem: (k) => ls.get(k) ?? null, setItem: (k, v) => ls.set(k, String(v)) },
  };
  globalThis.window = globalThis.parent;
  globalThis.getVariables = () => chatVars;
  globalThis.insertOrAssignVariables = async (patch) => { Object.assign(chatVars, patch); };
  globalThis.generateRaw = async () => '{"unavailable":[]}';

  let settingsClicks = 0;
  let apiClicks = 0;
  let confirmCalls = [];
  let confirmResult = false;
  uiHooks.confirmDialog = async (opts) => { confirmCalls.push(opts); return confirmResult; };
  uiHooks.buildContactList = () => {};
  uiHooks.renderChatMessages = () => {};

  t.after(() => {
    globalThis.parent = prevParent;
    globalThis.window = prevWin;
    globalThis.getVariables = prevGetVars;
    globalThis.insertOrAssignVariables = prevInsertVars;
    uiState.currentChatChar = prevChat;
    uiHooks.confirmDialog = prevConfirm;
    uiHooks.buildContactList = prevBuildList;
    uiHooks.renderChatMessages = prevRenderMsgs;
    globalThis.generateRaw = prevGenerateRaw;
  });

  const panel = makeNode('div', { id: 'fx-main-panel', className: 'fx-desktop fx-split fx-in-chat' });
  panel.ownerDocument = doc;
  panel.clientWidth = 1080;
  const pages = makeNode('div', { className: 'fx-thread-pages' });
  pages.clientWidth = 1000;
  const hdrRight = makeNode('div', { className: 'fx-header-right' });
  const morePop = makeNode('div', { id: 'fx-chat-more-popover', className: 'fx-hdr-popover is-open' });
  const setBtn = makeNode('button', { attrs: { 'data-open-fx-settings': '' } });
  const apiBtn = makeNode('button', { attrs: { 'data-open-fx-api': '' } });
  setBtn.addEventListener('click', () => { settingsClicks++; });
  apiBtn.addEventListener('click', () => { apiClicks++; });
  morePop.appendChild(setBtn);
  morePop.appendChild(apiBtn);
  const chatView = makeNode('div', { id: 'fx-view-chat', className: 'fx-view active' });
  pages.appendChild(hdrRight);
  pages.appendChild(morePop);
  pages.appendChild(chatView);
  panel.appendChild(pages);

  const store = new DisposableStore();
  bindPcInfoDrawer(store, panel);

  // Group chat: eligible -> sets .fx-pc-drawer-ready, closes stale #fx-chat-more-popover, renders 2x3 + invite + non-nested kick
  uiState.currentChatChar = 'group_r8';
  assert.equal(syncPcInfoDrawer(panel, true), true);
  assert.equal(panel.classList.contains('fx-pc-drawer-ready'), true);
  assert.equal(morePop.classList.contains('is-open'), false);
  const drawer = pages.querySelector('#fx-pc-info-drawer');
  for (const act of ['group-mgr', 'summary', 'batch-msg', 'toggle-pin', 'feixun-settings', 'api-settings', 'quick-invite']) {
    assert.ok(drawer.innerHTML.includes(`data-drawer-act="${act}"`), `Group drawer missing ${act}`);
  }
  assert.equal(drawer.innerHTML.includes('群公告'), false);
  assert.match(drawer.innerHTML, /群聊成员 3/);
  // Owner row has NO kick button; member rows have non-nested data-drawer-member + data-drawer-kick
  assert.equal(drawer.innerHTML.includes('data-drawer-kick="漂泊者"'), false);
  assert.ok(drawer.innerHTML.includes('data-drawer-member="今汐"'));
  assert.ok(drawer.innerHTML.includes('data-drawer-kick="今汐"'));
  assert.equal(/<button\b[^>]*>(?:(?!<\/button>)[\s\S])*<button\b/i.test(drawer.innerHTML), false, 'Must not contain nested <button> tags');

  // Responsive fallback: narrow panel clears .fx-pc-drawer-ready so ··· restores
  panel.clientWidth = PC_DRAWER_MIN_PANEL_W - 100;
  pages.clientWidth = 800;
  assert.equal(syncPcInfoDrawer(panel, true), false);
  assert.equal(panel.classList.contains('fx-pc-drawer-ready'), false);
  panel.clientWidth = 1080;
  pages.clientWidth = 1000;
  syncPcInfoDrawer(panel, true);

  // Delegate feixun-settings, api-settings & toggle-pin
  const fxSetAct = makeNode('button', { attrs: { 'data-drawer-act': 'feixun-settings' } });
  const apiAct = makeNode('button', { attrs: { 'data-drawer-act': 'api-settings' } });
  const pinAct = makeNode('button', { attrs: { 'data-drawer-act': 'toggle-pin' } });
  drawer.appendChild(fxSetAct);
  drawer.appendChild(apiAct);
  drawer.appendChild(pinAct);
  panel.dispatchEvent({ type: 'click', target: fxSetAct });
  panel.dispatchEvent({ type: 'click', target: apiAct });
  assert.equal(settingsClicks, 1);
  assert.equal(apiClicks, 1);
  panel.dispatchEvent({ type: 'click', target: pinAct });
  await new Promise((r) => setTimeout(r, 15));
  assert.ok(chatVars.fx_pinned_chars.includes('group_r8'));
  assert.match(drawer.innerHTML, /已置顶/);

  // mutateGroupMembers invite + idempotency + onGroupMutated subscription
  const mutatedEvents = [];
  const unsub = onGroupMutated((gid) => mutatedEvents.push(gid));
  const inv1 = await mutateGroupMembers('group_r8', 'invite', ['守岸人'], { triggerReaction: false });
  assert.equal(inv1.ok, true);
  assert.deepEqual(inv1.changed, ['守岸人']);
  assert.equal(chatVars.fx_groups.group_r8.members.includes('守岸人'), true);
  assert.ok(mutatedEvents.includes('group_r8'));
  assert.match(drawer.innerHTML, /群聊成员 4/);
  const invDup = await mutateGroupMembers('group_r8', 'invite', ['守岸人'], { triggerReaction: false });
  assert.equal(invDup.ok, false);

  // mutateGroupMembers kick protects owner ('漂泊者')
  const kickRes = await mutateGroupMembers('group_r8', 'kick', ['漂泊者', '秧秧'], { triggerReaction: false });
  assert.equal(kickRes.ok, true);
  assert.deepEqual(kickRes.changed, ['秧秧']);
  assert.equal(chatVars.fx_groups.group_r8.members.includes('漂泊者'), true);
  assert.equal(chatVars.fx_groups.group_r8.members.includes('秧秧'), false);
  assert.match(drawer.innerHTML, /群聊成员 3/);
  unsub();

  // Quick kick button confirm flow: cancel -> unchanged; confirm -> removes member & refreshes drawer
  const kickBtn = makeNode('button', { attrs: { 'data-drawer-kick': '今汐' } });
  drawer.appendChild(kickBtn);
  confirmResult = false;
  panel.dispatchEvent({ type: 'click', target: kickBtn, stopPropagation() {} });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(confirmCalls.length, 1);
  assert.equal(confirmCalls[0].danger, true);
  assert.equal(chatVars.fx_groups.group_r8.members.includes('今汐'), true);

  confirmResult = true;
  panel.dispatchEvent({ type: 'click', target: kickBtn, stopPropagation() {} });
  await new Promise((r) => setTimeout(r, 15));
  assert.equal(confirmCalls.length, 2);
  assert.equal(chatVars.fx_groups.group_r8.members.includes('今汐'), false);
  assert.match(drawer.innerHTML, /群聊成员 2/);

  // DM defaults collapsed; when opened renders all 6 DM actions
  uiState.currentChatChar = '今汐';
  assert.equal(readDrawerPref(false), false);
  assert.equal(syncPcInfoDrawer(panel, true), false);
  assert.equal(panel.classList.contains('fx-pc-drawer-ready'), true);
  const toggleBtn = hdrRight.querySelector('#fx-chat-drawer-toggle');
  panel.dispatchEvent({ type: 'click', target: toggleBtn, stopPropagation() {} });
  assert.equal(pages.classList.contains('fx-info-drawer-open'), true);
  for (const act of ['char-tags', 'summary', 'batch-msg', 'toggle-pin', 'feixun-settings', 'api-settings']) {
    assert.ok(drawer.innerHTML.includes(`data-drawer-act="${act}"`), `DM drawer missing ${act}`);
  }
  store.dispose();
});

test('4. Coordinator Lock 1 CSS, Quick Invite CTA/Search SVG Polish & Engineering Guardrails', () => {
  const inspectorCss = readSrc('packages/terminal/ui/styles/pc-chat-inspector.css');
  const inspectorActionsJs = readSrc('packages/terminal/ui/shell/pc-chat-inspector-actions.js');
  assert.match(inspectorCss, /height:\s*var\(--fx-pc-composer-h,\s*118px\);/);
  assert.doesNotMatch(inspectorCss, /height:\s*max\(var\(--fx-pc-composer-h/, 'Must NOT lock composer height above PC_COMPOSER_MIN_H via max(..., 118px * scale)');
  assert.match(inspectorCss, /min-height:\s*104px/);
  assert.match(inspectorCss, /grid-template-rows:\s*32px minmax\(0,\s*1fr\) auto/);
  assert.doesNotMatch(inspectorCss, /#fx-scroll-bottom-btn/, 'PC scroll-bottom button now anchors directly to #fx-chat-area via .fx-scroll-bottom-anchor');
  assert.match(inspectorCss, /#fx-main-panel\.fx-pc-drawer-ready\.fx-split\.fx-in-chat #fx-chat-more-btn\s*\{\s*display:\s*none !important;/);
  assert.equal(inspectorCss.includes('padding-left: 34px'), false, 'Must NOT hack .fx-plus-grid padding-left');
  assert.equal(inspectorCss.includes('top: -30px'), false, 'Must NOT hack .fx-inline-emoji-btn top offset');
  assert.equal(inspectorCss.includes('#ededed'), false, 'Must NOT hardcode opaque #ededed');
  assert.equal(/background:\s*#fff(?:fff)?\b/i.test(inspectorCss), false, 'Must NOT hardcode opaque #fff background');
  // Quick Invite primary CTA (#fx-qi-confirm / .fx-set-btn.is-primary) & search SVG alignment
  assert.match(inspectorCss, /\.fx-set-btn\.is-primary[\s\S]*#fx-qi-confirm\s*\{[\s\S]*background:\s*var\(--fx-accent,\s*#2f7de0\);[\s\S]*color:\s*#ffffff;[\s\S]*border:\s*1px solid transparent;[\s\S]*font-weight:\s*600;/);
  assert.match(inspectorCss, /#fx-qi-confirm:hover:not\(:disabled\)\s*\{[\s\S]*filter:\s*brightness\(1\.07\);/);
  assert.match(inspectorCss, /#fx-qi-confirm:active:not\(:disabled\)\s*\{[\s\S]*transform:\s*scale\(0\.97\);/);
  assert.match(inspectorCss, /#fx-qi-confirm:disabled\s*\{[\s\S]*opacity:\s*0\.42;[\s\S]*filter:\s*none;[\s\S]*cursor:\s*not-allowed;/);
  assert.match(inspectorCss, /\.fx-member-search-box svg\s*\{[\s\S]*width:\s*14px;[\s\S]*height:\s*14px;[\s\S]*display:\s*block;/);
  assert.match(SEARCH_LENS_SVG, /^<svg[^>]*class="fx-member-search-ico"[^>]*width="14"[^>]*height="14"[^>]*viewBox="0 0 24 24"[^>]*fill="none"[^>]*stroke="currentColor"[^>]*stroke-width="1\.75"[^>]*stroke-linecap="round"[^>]*stroke-linejoin="round"/);
  assert.equal(inspectorActionsJs.includes('fa-magnifying-glass'), false, 'openQuickInviteModal must not use FA magnifying glass');
  assert.equal(inspectorActionsJs.includes('fa-solid'), false, 'pc-chat-inspector-actions.js must not contain FA icons');
  assert.ok(inspectorActionsJs.includes('${SEARCH_LENS_SVG}'), 'openQuickInviteModal must render SEARCH_LENS_SVG');
  // Every font-size in pc-chat-inspector.css scales with --fx-font-scale
  for (const m of inspectorCss.matchAll(/font-size:\s*([^;]+);/g)) {
    assert.match(m[1], /--fx-font-scale/, `Unscaled font-size in pc-chat-inspector.css: ${m[0]}`);
  }

  const caps = [
    ['packages/terminal/ui/shell/pc-composer-resize.js', 350],
    ['packages/terminal/ui/shell/pc-chat-inspector-actions.js', 350],
    ['packages/terminal/ui/styles/pc-chat-inspector.css', 350],
    ['packages/terminal/ui/templates/panel.html', 400],
    ['packages/terminal/ui/payment-icons.js', 500],
    ['packages/terminal/ui/shell/desktop-chat.js', 400],
    ['packages/terminal/ui/emoji-panel-ui.js', 500],
    ['packages/terminal/ui/styles/chat-composer.css', 500],
    ['packages/terminal/ui/chat-view-scroll.js', 500],
    ['packages/terminal/ui/shell/pc-chat-info-drawer.js', 260],
    ['packages/terminal/ui/group-modals-ui.js', 500],
    ['packages/terminal/ui/char-tags-modal.js', 500],
  ];
  const inlineEvtRe = /\bon(?:click|change|input|submit|keydown|keyup|mouseover|mouseout|mousedown|mouseup|focus|blur|dblclick)\s*=/i;
  for (const [rel, cap] of caps) {
    const content = readSrc(rel);
    const lines = content.split(/\r?\n/).length;
    assert.ok(lines <= cap, `${rel} is ${lines}L (cap ${cap}L)`);
    if (rel.endsWith('.js') || rel.endsWith('.html')) {
      assert.equal(inlineEvtRe.test(content), false, `${rel} must not contain inline event handlers`);
    }
  }
});
