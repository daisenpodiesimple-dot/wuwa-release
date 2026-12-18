import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

import { DisposableStore } from '../shared/utils/dom.js';
import { createRadioLibraryUI } from '../packages/terminal/ui/radio-library-ui.js';
import { renderCgTab, bindCgTabEvents } from '../packages/terminal/ui/cg-tab-ui.js';
import { showCgViewer, destroyCgViewer } from '../packages/terminal/ui/cg-viewer-ui.js';
import { viewerTransformState } from '../packages/terminal/ui/cg-viewer-loader.js';
import { cgState, imgUrl } from '../packages/terminal/core/cg-store.js';
import { uiHooks, uiState } from '../packages/terminal/core/state.js';
import { ensureTerminalRoutesRegistered } from '../packages/terminal/ui/kit/view-routes.js';
import { getCurrentRoute, getNavStack, goBack, navigateTo, resetRouter, setRouteRenderer } from '../packages/terminal/ui/shell/shell-router.js';
import { switchRootTab, switchSubView } from '../packages/terminal/ui/shell-layout.js';
import { bindPcClassicRail, syncPcClassicRail } from '../packages/terminal/ui/shell/pc-classic-rail.js';
import { openPcSettingsCategory, resolveActiveSettingsKey, syncPcSettingsSplit } from '../packages/terminal/ui/shell/pc-settings-split.js';
import { shouldMorphPanelRoute } from '../packages/terminal/ui/shell/pc-window-morph.js';
import { applyRadioOpenMotion } from '../packages/terminal/ui/radio-controller-helpers.js';

const UI_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../packages/terminal/ui');
const GUARD = '#fx-main-panel.fx-pc-wide';

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cs) => cs.forEach((c) => c && set.add(c)),
    remove: (...cs) => cs.forEach((c) => set.delete(c)),
    contains: (c) => set.has(c),
    toggle: (c, f) => (f === undefined ? (set.has(c) ? (set.delete(c), false) : (set.add(c), true)) : (f ? set.add(c) : set.delete(c), Boolean(f))),
  };
}

function makeEl(tag = 'div', { id = '', classes = [], attrs = {}, parent = null } = {}) {
  const attrMap = new Map(Object.entries(attrs));
  const listeners = new Map();
  const children = [];
  const el = {
    nodeType: 1, tagName: tag.toUpperCase(), id, isConnected: true,
    classList: makeClassList(classes), dataset: {}, style: { setProperty(k, v) { this[k] = v; }, removeProperty(k) { delete this[k]; } },
    parentElement: parent, children, innerHTML: '', textContent: '', value: '',
    scrollTop: 0, scrollLeft: 0, scrollWidth: 0, clientWidth: 0, scrollHeight: 0, clientHeight: 0,
    appendChild(child) { child.parentElement = this; children.push(child); return child; },
    contains(n) { for (let c = n; c; c = c.parentElement) if (c === this) return true; return false; },
    remove() { if (this.parentElement) this.parentElement.children = this.parentElement.children.filter((x) => x !== this); },
    getAttribute: (k) => (attrMap.has(k) ? attrMap.get(k) : null),
    setAttribute: (k, v) => attrMap.set(k, String(v)),
    hasAttribute: (k) => attrMap.has(k),
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, []); listeners.get(type).push(fn); },
    removeEventListener(type, fn) { const arr = listeners.get(type); if (arr) listeners.set(type, arr.filter((x) => x !== fn)); },
    dispatch(type, ev = {}) {
      let [stopped, stoppedImm] = [false, false];
      const event = {
        type, target: ev.target || el, defaultPrevented: false,
        preventDefault() { this.defaultPrevented = true; },
        stopPropagation() { stopped = true; this.propagationStopped = true; },
        stopImmediatePropagation() { stoppedImm = true; this.immediatePropagationStopped = true; },
        ...ev,
      };
      for (let cur = el; cur && !stopped; cur = cur.parentElement) {
        for (const fn of [...(cur._listeners?.get(type) || [])]) { if (stoppedImm) break; fn(event); }
        if (stoppedImm) break;
      }
      return event;
    },
    matches(sel) {
      if (sel.startsWith('#')) return this.id === sel.slice(1);
      if (sel.startsWith('.')) return this.classList.contains(sel.slice(1));
      const m = sel.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
      return m ? (m[2] === undefined ? attrMap.has(m[1]) : attrMap.get(m[1]) === m[2]) : this.tagName.toLowerCase() === sel.toLowerCase();
    },
    closest(sel) {
      const parts = sel.split(',').map((s) => s.trim());
      for (let cur = this; cur && cur.nodeType === 1; cur = cur.parentElement) if (parts.some((p) => cur.matches(p))) return cur;
      return null;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    querySelectorAll(sel) {
      const out = [];
      const walk = (node) => {
        for (const c of node.children || []) {
          const ok = sel.includes(' ')
            ? (([a, b]) => c.matches(b) && Boolean(c.parentElement?.closest?.(a)))(sel.split(/\s+/))
            : sel.startsWith('#') ? c.id === sel.slice(1)
            : sel === '.am-tab-btn[data-tab]' ? c.classList.contains('am-tab-btn') && c.hasAttribute('data-tab')
            : sel === '.am-pc-nav-link[data-pc-radio-cat]' ? c.classList.contains('am-pc-nav-link') && c.hasAttribute('data-pc-radio-cat')
            : sel.startsWith('.') ? c.classList.contains(sel.slice(1)) : c.matches(sel);
          if (ok) out.push(c);
          walk(c);
        }
      };
      walk(this);
      return out;
    },
    getBoundingClientRect: () => ({ left: 0, right: 200, top: 0, bottom: 400, width: 200, height: 400 }),
    _listeners: listeners,
  };
  for (const [k, v] of attrMap) if (k.startsWith('data-')) el.dataset[k.slice(5).replace(/-([a-z])/g, (_, ch) => ch.toUpperCase())] = String(v);
  if (parent) parent.appendChild(el);
  return el;
}

test('PC 先约电台 HTML/CSS 契约：侧栏导航、底部 68px 播控栏、零内联事件与 Wave A 播放页完好', () => {
  const html = fs.readFileSync(path.join(UI_DIR, 'templates/radio-view.html'), 'utf8');
  const libCss = fs.readFileSync(path.join(UI_DIR, 'styles/radio-library.css'), 'utf8');
  const discCss = fs.readFileSync(path.join(UI_DIR, 'styles/radio-discovery.css'), 'utf8');
  const npCss = fs.readFileSync(path.join(UI_DIR, 'styles/radio-now-playing.css'), 'utf8');

  assert.equal(/\son[a-z]+\s*=/i.test(html), false, 'radio-view.html must have zero inline event handlers');
  assert.match(html, /id="miniPrevBtn"/);
  assert.match(html, /data-pc-radio-cat="albums"><svg[^>]*width="15"[^>]*height="15"[^>]*stroke-width="1\.75"[\s\S]*?<span>原声专辑<\/span></);
  assert.match(html, /data-pc-radio-cat="all-songs"><svg[^>]*width="15"[^>]*height="15"[^>]*stroke-width="1\.75"[\s\S]*?<span>全部歌曲<\/span></);
  assert.match(html, /data-pc-radio-cat="recent"><svg[^>]*width="15"[^>]*height="15"[^>]*stroke-width="1\.75"[\s\S]*?<span>最近播放<\/span></);
  assert.match(html, /data-open-radio-settings><svg[^>]*width="15"[^>]*height="15"[^>]*stroke-width="1\.75"[\s\S]*?<span>电台设置<\/span></);

  assert.ok(libCss.includes(GUARD), 'radio-library.css must use canonical PC wide guard');
  assert.match(libCss, /@media\s*\(min-width:\s*720px\)/);
  assert.match(libCss, /#fx-radio-search-btn,\s*&\s*#fxRadioSettingsBtn\s*\{\s*display:\s*none\s*!important;/);
  assert.match(libCss, /:not\(\[data-theme="dark"\]\)\s+#fx-view-radio\s+\.am-pill-btn\.primary\s*\{\s*background:\s*#fa2d48;[^}]*color:\s*#ffffff;/);
  assert.match(libCss, /mask-image:\s*linear-gradient\(to right,\s*#000 0,\s*#000 calc\(100% - 24px\),\s*transparent 100%\)/);
  assert.match(libCss, /196px\s+minmax\(0,\s*1fr\)/);
  assert.match(libCss, /68px/);
  assert.match(libCss, /:is\(\.album-grid,\s*\.featured-playlist-grid\)\s*\{\s*grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(144px,\s*1fr\)\)/);
  assert.match(libCss, /156px/);
  assert.match(libCss, /152px/);
  assert.match(libCss, /:is\(\.am-pc-nav-sep,\s*\.am-pc-nav-lbl,\s*\.am-pc-nav-link,\s*\.mini-prev-btn\)\s*\{\s*display:\s*none;/);
  assert.match(discCss, /width:\s*152px/);
  assert.match(discCss, /content:\s*"▶"/);
  assert.match(npCss, /@container\s+np-sheet\s*\(min-width:\s*680px\)/);
  assert.match(npCss, /@container\s+np-sheet\s*\(min-width:\s*680px\)\s*\{[\s\S]*?\.now-playing-sheet\.mode-fullcover\s+\.np-fullcover-lyric-pill\s*\{[^}]*left:\s*50%;[^}]*transform:\s*translateX\(-50%\);[^}]*text-align:\s*center;[^}]*rgba\(16,\s*18,\s*26,\s*0\.56\)[^}]*backdrop-filter:\s*blur\(12px\)/);
  assert.match(npCss, /\.np-artwork-stage\s*\{[^}]*justify-content:\s*flex-start;/);
  assert.doesNotMatch(npCss, /\.np-close-btn/);
  assert.ok(npCss.split(/\r?\n/).length <= 390, 'radio-now-playing.css must be <= 390L');
  const npJs = fs.readFileSync(path.join(UI_DIR, 'radio-now-playing-ui.js'), 'utf8');
  assert.ok(npJs.split(/\r?\n/).length <= 390, 'radio-now-playing-ui.js must be <= 390L');
  const tokCss = fs.readFileSync(path.join(UI_DIR, 'styles/radio-tokens.css'), 'utf8');
  assert.match(tokCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)\s*\{[\s\S]*?#fx-view-radio\s+\.apple-music-app,[\s\S]*?#fx-view-radio\s+\.apple-music-app\s+\*[\s\S]*?animation:\s*none\s*!important;[\s\S]*?transition:\s*none\s*!important;/);
});

test('PC 先约电台侧栏快捷项与 #miniPrevBtn 控制器交互：切资料库/打开详情/高亮同步/阻止冒泡与销毁', () => {
  const viewEl = makeEl('section', { id: 'fx-view-radio' });
  const appEl = makeEl('div', { id: 'appleMusicApp', parent: viewEl });
  const viewsEl = makeEl('div', { classes: ['am-views'], parent: appEl });
  const tabHome = makeEl('div', { id: 'tabHome', classes: ['am-tab-view', 'active'], parent: viewsEl });
  const tabLib = makeEl('div', { id: 'tabLibrary', classes: ['am-tab-view'], parent: viewsEl });
  makeEl('div', { id: 'tabFavorites', classes: ['am-tab-view'], parent: viewsEl });
  makeEl('div', { id: 'tabSearch', classes: ['am-tab-view'], parent: viewsEl });
  const detailView = makeEl('div', { id: 'albumDetailView', parent: viewsEl });
  makeEl('div', { id: 'detailAmbient', parent: detailView });
  const detailScroll = makeEl('div', { classes: ['detail-scroll'], parent: detailView });
  makeEl('div', { id: 'detailHero', parent: detailScroll });
  makeEl('div', { id: 'detailTrackList', parent: detailScroll });

  const miniPlayer = makeEl('div', { id: 'miniPlayer', parent: appEl });
  const miniPrevBtn = makeEl('button', { id: 'miniPrevBtn', classes: ['mini-btn', 'mini-prev-btn'], parent: miniPlayer });
  let miniPlayerClicks = 0;
  miniPlayer.addEventListener('click', () => { miniPlayerClicks++; });

  const nav = makeEl('nav', { id: 'amBottomNav', parent: appEl });
  const homeTabBtn = makeEl('button', { classes: ['am-tab-btn', 'active'], attrs: { 'data-tab': 'home' }, parent: nav });
  const libTabBtn = makeEl('button', { classes: ['am-tab-btn'], attrs: { 'data-tab': 'library' }, parent: nav });
  const albumsLink = makeEl('button', { classes: ['am-pc-nav-link'], attrs: { 'data-pc-radio-cat': 'albums' }, parent: nav });
  const allSongsLink = makeEl('button', { classes: ['am-pc-nav-link'], attrs: { 'data-pc-radio-cat': 'all-songs' }, parent: nav });
  const recentLink = makeEl('button', { classes: ['am-pc-nav-link'], attrs: { 'data-pc-radio-cat': 'recent' }, parent: nav });
  const settingsLink = makeEl('button', { classes: ['am-pc-nav-link'], attrs: { 'data-open-radio-settings': '' }, parent: nav });

  const tracks = [{ id: 't1', title: '曲目一', artist: '鸣潮', albumId: 'a1', cover: 'c1.jpg' }];
  const albums = [{ id: 'a1', title: '专辑一', cover: 'c1.jpg', tracks }];
  const catalogState = { tracks, albums, playlists: [], albumById: new Map([['a1', albums[0]]]), trackById: new Map([['t1', tracks[0]]]) };
  let [prevCalls, settingsCalls, headerTitle] = [0, 0, '先约电台'];

  const ui = createRadioLibraryUI({
    viewEl, appEl,
    audio: { getCurrentTrack: () => tracks[0], isPlaying: false, prev: () => { prevCalls++; }, setQueue() {} },
    getCatalogState: () => catalogState,
    catalogApi: { getPlaylists: () => [], getPlaylistById: () => null, getPlaylistTracks: () => [], getTrackDisplayTags: () => [] },
    utils: { loadFavorites: () => new Set(), saveFavorites() {}, loadRecents: () => ['t1'], pushRecent: () => ['t1'], resolveAssetUrl: (p) => p, getSyncBlurredBg: () => '', getBlurredBg() {} },
    uiKit: { getStarSvg: () => '', triggerBloom() {}, ICONS: { play: '', shuffle: '' } },
    callbacks: { onOpenSettings: () => { settingsCalls++; }, onHeaderTitleChange: (t) => { headerTitle = t; } },
  });

  tabLib.scrollTop = 180;
  albumsLink.dispatch('click');
  assert.equal(ui.getActiveTab(), 'library');
  assert.equal(libTabBtn.classList.contains('active'), true);
  assert.equal(albumsLink.classList.contains('is-active'), true);
  assert.equal(ui.isDetailOpen(), false);
  assert.equal(tabLib.scrollTop, 0);

  allSongsLink.dispatch('click');
  assert.equal(ui.isDetailOpen(), true);
  assert.equal(headerTitle, '全部歌曲');
  assert.equal(allSongsLink.classList.contains('is-active'), true);
  assert.equal(albumsLink.classList.contains('is-active'), false);

  recentLink.dispatch('click');
  assert.equal(headerTitle, '最近播放');
  assert.equal(recentLink.classList.contains('is-active'), true);
  assert.equal(allSongsLink.classList.contains('is-active'), false);

  settingsLink.dispatch('click');
  assert.equal(settingsCalls, 1);

  homeTabBtn.dispatch('click');
  assert.equal(ui.getActiveTab(), 'home');
  assert.equal(tabHome.classList.contains('active'), true);
  assert.equal(ui.isDetailOpen(), false);
  assert.equal(recentLink.classList.contains('is-active'), false);

  const ev = miniPrevBtn.dispatch('click');
  assert.equal(prevCalls, 1);
  assert.equal(ev.propagationStopped, true);
  assert.equal(miniPlayerClicks, 0);

  ui.destroy();
  miniPrevBtn.dispatch('click');
  settingsLink.dispatch('click');
  assert.equal(prevCalls, 1);
  assert.equal(settingsCalls, 1);
});

test('PC CG 图鉴 CSS 契约：204px 左侧栏、防行塌缩网格、进度两行块、90vw/86vh 大图框与 .cg-card 切片位置安全', async () => {
  const css = fs.readFileSync(path.join(UI_DIR, 'styles/cg-gallery.css'), 'utf8');
  assert.ok(css.includes(GUARD), 'cg-gallery.css must use canonical PC wide guard');
  assert.match(css, /\.cg-grid\s*\{[^}]*grid-auto-rows:\s*max-content;\s*align-items:\s*start;/);
  assert.match(css, /204px\s+minmax\(0,\s*1fr\)/);
  assert.match(css, /repeat\(auto-fill,\s*minmax\(154px,\s*1fr\)\);\s*grid-auto-rows:\s*max-content;\s*align-items:\s*start;/);
  assert.match(css, /#cg-search-bar\s*\{[^}]*grid-area:\s*1\s*\/\s*1;/);
  assert.match(css, /#cg-char-tabs-shell\s*\{[^}]*grid-area:\s*2\s*\/\s*1\s*\/\s*-1\s*\/\s*2;/);
  assert.match(css, /#cg-mode-seg\s*\{[^}]*grid-area:\s*1\s*\/\s*2;/);
  assert.match(css, /#cg-mode-panel\s*\{[^}]*grid-area:\s*3\s*\/\s*2;[\s\S]*?\.cg-char-list\s*\{[^}]*grid-template-columns:\s*repeat\(auto-fill,\s*minmax\(min\(100%,\s*calc\(260px\s*\*\s*var\(--fx-font-scale,\s*1\)\)\),\s*1fr\)\);[^}]*overflow-x:\s*hidden;/);
  assert.match(css, /#cg-header-search-btn,\s*&\s*#cg-char-tabs-expand\s*\{\s*display:\s*none\s*!important;/);
  assert.match(css, /#cg-viewer\s+img\s*\{\s*max-width:\s*90vw;\s*max-height:\s*86vh;/);
  assert.match(css, /#cg-v-hint\s*\{/);
  const minCss = (await esbuild.transform(css, { loader: 'css', minify: true })).code;
  const cardIdx = minCss.indexOf('.cg-card');
  assert.ok(cardIdx >= Math.floor(minCss.length * 0.5), `.cg-card slice index ${cardIdx}/${minCss.length} must remain in latter half`);
});

test('CG 图鉴垂直角色侧栏支持 block:nearest 自动滚动且滚轮不被横向拖拽劫持', (t) => {
  const [prevWin, prevDoc, prevMap, prevChars, prevCurChar, prevCurForm] = [globalThis.window, globalThis.document, cgState.cgMap, cgState.characters, cgState.curChar, cgState.curForm];
  const store = new DisposableStore();
  let flexDir = 'column';
  const scrollCalls = [];

  const viewCg = makeEl('div', { id: 'fx-view-cg', classes: ['active'] });
  const tabsShell = makeEl('div', { id: 'cg-char-tabs-shell', parent: viewCg });
  const tabsEl = makeEl('div', { id: 'cg-char-tabs', parent: tabsShell });
  const expandBtn = makeEl('button', { id: 'cg-char-tabs-expand', parent: tabsShell });
  const contribEl = makeEl('div', { id: 'cg-contrib', parent: viewCg });
  const formTabsEl = makeEl('div', { id: 'cg-form-tabs', parent: viewCg });
  const modePanelEl = makeEl('div', { id: 'cg-mode-panel', parent: viewCg });
  const gridEl = makeEl('div', { id: 'cg-grid', parent: viewCg });
  const chipA = makeEl('button', { classes: ['cg-chip'], attrs: { 'data-char': '今汐' }, parent: tabsEl });
  const chipB = makeEl('button', { classes: ['cg-chip', 'active'], attrs: { 'data-char': '长离' }, parent: tabsEl });
  tabsEl.getBoundingClientRect = () => ({ left: 0, right: 180, top: 0, bottom: 200, width: 180, height: 200 });
  chipB.getBoundingClientRect = () => (flexDir === 'column' ? { left: 0, right: 180, top: 260, bottom: 294, width: 180, height: 34 } : { left: 260, right: 320, top: 0, bottom: 32, width: 60, height: 32 });
  chipB.scrollIntoView = (opts) => scrollCalls.push(opts);
  tabsEl.querySelectorAll = () => [chipA, chipB];

  const byId = new Map([['fx-view-cg', viewCg], ['cg-char-tabs-shell', tabsShell], ['cg-char-tabs', tabsEl], ['cg-char-tabs-expand', expandBtn], ['cg-contrib', contribEl], ['cg-form-tabs', formTabsEl], ['cg-mode-panel', modePanelEl], ['cg-grid', gridEl]]);
  const rafQueue = [];
  const doc = { body: makeEl('body'), getElementById: (id) => byId.get(id) || null, querySelectorAll: () => [] };
  const jqObj = { css() { return this; }, prop() { return this; }, val() { return this; }, hide() { return this; }, show() { return this; }, on() { return this; }, off() { return this; } };
  const win = { document: doc, $: () => jqObj, getComputedStyle: (el) => (el === tabsEl ? { flexDirection: flexDir } : {}), requestAnimationFrame: (fn) => rafQueue.push(fn), cancelAnimationFrame() {}, addEventListener() {}, removeEventListener() {} };
  doc.defaultView = win;
  globalThis.window = win; globalThis.document = doc;
  cgState.cgMap = { 编号上限: 2, 角色: { 今汐: { 形态: ['默认'] }, 长离: { 形态: ['默认', '浴火'], 贡献人: ['画师A'] } }, 场景: { SFW: ['日常'], NSFW: [] } };
  cgState.characters = ['今汐', '长离']; cgState.curChar = '长离'; cgState.curForm = '默认';

  t.after(() => {
    store.dispose();
    cgState.cgMap = prevMap; cgState.characters = prevChars; cgState.curChar = prevCurChar; cgState.curForm = prevCurForm;
    if (prevWin !== undefined) globalThis.window = prevWin; else delete globalThis.window;
    if (prevDoc !== undefined) globalThis.document = prevDoc; else delete globalThis.document;
  });

  renderCgTab();
  rafQueue.splice(0).forEach((fn) => fn());
  assert.deepEqual(scrollCalls.at(-1), { block: 'nearest', behavior: 'smooth' });

  bindCgTabEvents(store);
  assert.equal(tabsEl.dispatch('wheel', { deltaY: 80, deltaX: 0 }).defaultPrevented, false);

  flexDir = 'row';
  renderCgTab();
  rafQueue.splice(0).forEach((fn) => fn());
  assert.deepEqual(scrollCalls.at(-1), { inline: 'center', block: 'nearest', behavior: 'smooth' });
  assert.equal(tabsEl.dispatch('wheel', { deltaY: 80, deltaX: 0 }).defaultPrevented, true);
  assert.equal(tabsEl.scrollLeft, 80);
});

test('CG 大图灯箱点击暗色背景阻止冒泡至 #fx-backdrop，且支持方向键与 +/-/0 缩放快捷键', async (t) => {
  const [prevWin, prevDoc, prevMap, prevCheat] = [globalThis.window, globalThis.document, cgState.cgMap, cgState.cheatUnlock];
  const backdrop = makeEl('div', { id: 'fx-backdrop' });
  let backdropClicks = 0;
  backdrop.addEventListener('click', () => { backdropClicks++; });

  const overlay = makeEl('div', { id: 'cg-viewer', parent: backdrop });
  const img = makeEl('img', { id: 'cg-viewer-img', parent: overlay });
  const sceneName = makeEl('div', { id: 'cg-v-scene-name', parent: overlay });
  const idxEl = makeEl('span', { id: 'cg-v-idx', parent: overlay });
  const loading = makeEl('div', { id: 'cg-v-loading', parent: overlay });
  const body = makeEl('body');
  body.appendChild(backdrop);

  const byId = new Map([['fx-backdrop', backdrop], ['cg-viewer', overlay], ['cg-viewer-img', img], ['cg-v-scene-name', sceneName], ['cg-v-idx', idxEl], ['cg-v-loading', loading]]);
  const docListeners = new Map();
  const doc = {
    body, getElementById: (id) => byId.get(id) || null, querySelector: () => null, querySelectorAll: () => [],
    addEventListener(type, fn) { if (!docListeners.has(type)) docListeners.set(type, []); docListeners.get(type).push(fn); },
    removeEventListener(type, fn) { const arr = docListeners.get(type); if (arr) docListeners.set(type, arr.filter((x) => x !== fn)); },
    dispatchKey(key, extra = {}) {
      const ev = { type: 'keydown', key, target: body, defaultPrevented: false, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, stopImmediatePropagation() {}, ...extra };
      for (const fn of [...(docListeners.get('keydown') || [])]) fn(ev);
      return ev;
    },
  };
  const win = { document: doc, getVariables: () => ({ cg_cheat_unlock: true }), getComputedStyle: () => ({ display: 'flex', visibility: 'visible' }), addEventListener() {}, removeEventListener() {} };
  doc.defaultView = win;
  globalThis.window = win; globalThis.document = doc;
  cgState.cgMap = { 编号上限: 2, 角色: { 长离: { 形态: ['默认'] } }, 场景: { SFW: ['清晨', '午后'], NSFW: [] } };
  cgState.cheatUnlock = true;

  t.after(() => {
    destroyCgViewer();
    cgState.cgMap = prevMap; cgState.cheatUnlock = prevCheat;
    if (prevWin !== undefined) globalThis.window = prevWin; else delete globalThis.window;
    if (prevDoc !== undefined) globalThis.document = prevDoc; else delete globalThis.document;
  });

  const flush = () => new Promise((r) => setTimeout(r, 10));
  showCgViewer(imgUrl('长离', '默认', 'SFW', '清晨', 1));
  await flush();
  assert.equal(overlay.classList.contains('open'), true);
  assert.equal(idxEl.textContent, '1/4');

  doc.dispatchKey('ArrowRight');
  await flush();
  assert.equal(idxEl.textContent, '2/4');
  doc.dispatchKey('ArrowLeft');
  await flush();
  assert.equal(idxEl.textContent, '1/4');
  doc.dispatchKey('+'); assert.equal(viewerTransformState.zoom, 1.5);
  doc.dispatchKey('='); assert.equal(viewerTransformState.zoom, 2);
  doc.dispatchKey('-'); assert.equal(viewerTransformState.zoom, 1.5);
  doc.dispatchKey('0'); assert.equal(viewerTransformState.zoom, 1);
  doc.dispatchKey('+', { target: makeEl('input') }); assert.equal(viewerTransformState.zoom, 1);

  const clickEv = overlay.dispatch('click', { target: overlay });
  assert.equal(clickEv.propagationStopped, true);
  assert.equal(overlay.classList.contains('open'), false);
  assert.equal(overlay.parentElement, body, '#cg-viewer must mount directly on doc.body when not in DOM fullscreen');
  assert.equal(overlay.style.zIndex, '10200');
  assert.equal(backdropClicks, 0, 'closing CG viewer via backdrop must NEVER bubble to #fx-backdrop');
});

test('CG 灯箱零 fa-solid 内联 SVG、故事神鱼建议卡片基线对齐与地区委托内联礼物 SVG', () => {
  const viewerJs = fs.readFileSync(path.join(UI_DIR, 'cg-viewer-ui.js'), 'utf8');
  assert.equal(/fa-solid/.test(viewerJs), false, 'cg-viewer-ui.js must not use raw fa-solid icons');
  assert.match(viewerJs, /width="16"\s+height="16"[^>]*stroke="currentColor"\s+stroke-width="1\.8"/);
  assert.match(viewerJs, /← → 切换 · \+ \/ - 缩放 · Esc 关闭/);
  assert.ok(viewerJs.split(/\r?\n/).length <= 400, 'cg-viewer-ui.js must be <= 400L');

  const oraCss = fs.readFileSync(path.join(UI_DIR, 'styles/oracle.css'), 'utf8');
  assert.match(oraCss, /\.fx-ora-sug-card\s*\{[^}]*display:\s*flex;\s*flex-direction:\s*column;/);
  assert.match(oraCss, /\.fx-ora-sug-btns\s*\{[^}]*margin-top:\s*auto;/);
  assert.ok(oraCss.split(/\r?\n/).length <= 398, 'oracle.css must be <= 398L');

  const btyCss = fs.readFileSync(path.join(UI_DIR, 'styles/bounty.css'), 'utf8');
  const btyJs = fs.readFileSync(path.join(UI_DIR, 'bounty-tab-ui.js'), 'utf8');
  assert.match(btyCss, /\.fx-bty-bonus-ico\s*\{\s*width:\s*13px;\s*height:\s*13px;/);
  assert.match(btyJs, /class="fx-bty-bonus-ico"\s+width="13"\s+height="13"/);
  assert.ok(btyCss.split(/\r?\n/).length <= 270, 'bounty.css must be <= 270L');
  assert.ok(btyJs.split(/\r?\n/).length <= 400, 'bounty-tab-ui.js must be <= 400L');
});

test('R4 先约电台跨视图切页与 PC Classic 导航栏：cg/feixun 返切不黑屏、同步退场、样式隔离与 no-op 防抖', (t) => {
  const tokCss = fs.readFileSync(path.join(UI_DIR, 'styles/radio-tokens.css'), 'utf8');
  assert.match(tokCss, /#fx-main-panel\.fx-pc-classic\s+#fx-view-radio\.is-exiting,\s*#fx-main-panel\.fx-pc-classic\s+#fx-view-radio\.is-swiping-back\s*\{[^}]*left:\s*60px;[^}]*z-index:\s*35;[^}]*border-bottom-left-radius:\s*0;/);
  assert.match(tokCss, /@keyframes\s+fxRadioPcFadeIn\s*\{[^}]*translate3d\(0,\s*6px,\s*0\)/);
  const indexJs = fs.readFileSync(path.join(UI_DIR, '../index.js'), 'utf8');
  assert.match(indexJs, /openBountySubView:\s*\(opts\)\s*=>\s*openDiscoverEntry\('bounty',\s*\(o\)\s*=>\s*openBountySubView\(o\),\s*opts\)/);
  assert.match(indexJs, /function openDiscoverEntry\([\s\S]*?if\s*\(!isPanelVisible\(\)\)\s*\{[\s\S]*?openTerminalPanel\(/);
  assert.equal(shouldMorphPanelRoute({ desktop: true, visible: true, classic: true, prevClassic: true, prevSplit: true, nextSplit: false }), false);
  assert.equal(shouldMorphPanelRoute({ desktop: true, visible: true, classic: false, prevClassic: false, prevSplit: true, nextSplit: false }), true);

  const [prevWin, prevDoc, savedHooks] = [globalThis.window, globalThis.document, { ...uiHooks }];
  const panel = makeEl('div', { id: 'fx-main-panel', classes: ['fx-phone', 'fx-desktop', 'fx-pc-wide', 'fx-pc-classic'] });
  Object.assign(panel.dataset, { desktopHome: 'classic', homeMode: 'classic', theme: 'dark' });
  const hdrTitle = makeEl('span', { id: 'fx-header-title', parent: panel });
  const rail = makeEl('nav', { id: 'fx-pc-rail', parent: panel });
  const railBtns = {};
  for (const act of ['feixun', 'cg', 'moments', 'forum', 'radio', 'bounty', 'oracle', 'settings', 'me']) {
    railBtns[act] = makeEl('button', { attrs: { 'data-rail-action': act }, parent: rail });
  }
  const views = {};
  for (const id of ['fx-view-list', 'fx-view-cg', 'fx-view-discover', 'fx-view-moments', 'fx-view-forum', 'fx-view-bounty', 'fx-view-oracle', 'fx-view-radio', 'fx-view-settings', 'fx-view-me', 'fx-view-wallet', 'fx-view-set-general', 'fx-view-set-radio']) {
    views[id] = makeEl('div', { id, classes: ['fx-view'], parent: panel });
  }
  const allEls = [panel, hdrTitle, rail, ...Object.values(railBtns), ...Object.values(views)];
  const byId = new Map(allEls.filter((e) => e.id).map((e) => [e.id, e]));
  const doc = { body: panel, getElementById: (id) => byId.get(id) || null, querySelector: (s) => panel.querySelector(s), querySelectorAll: (s) => panel.querySelectorAll(s) };
  panel.removeAttribute = (k) => { if (k === 'data-radio-open') delete panel.dataset.radioOpen; };
  const origGetAttr = panel.getAttribute;
  panel.getAttribute = (k) => (k === 'data-radio-open' ? (panel.dataset.radioOpen ?? null) : origGetAttr(k));
  const origSetAttr = panel.setAttribute;
  panel.setAttribute = (k, v) => { if (k === 'data-radio-open') panel.dataset.radioOpen = String(v); else origSetAttr(k, v); };
  const mkJq = (els) => ({
    length: els.length, 0: els[0],
    is: (sel) => sel === ':visible',
    css() { return this; }, hide() { return this; }, show() { return this; }, empty() { return this; }, append() { return this; },
    remove() { return this; }, prepend() { return this; }, before() { return this; }, html() { return this; },
    prop() { return this; }, val() { return ''; }, find() { return mkJq([]); }, children() { return mkJq([]); }, on() { return this; }, off() { return this; },
    outerWidth() { return 960; }, outerHeight() { return 640; }, width() { return 960; }, height() { return 640; },
    attr(k, v) { if (v === undefined) return els[0]?.getAttribute(k) ?? null; els.forEach((e) => e.setAttribute(k, v)); return this; },
    removeAttr(k) { els.forEach((e) => e.removeAttribute?.(k)); return this; },
    addClass(c) { els.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.add(k))); return this; },
    removeClass(c) { els.forEach((e) => String(c).split(/\s+/).forEach((k) => k && e.classList.remove(k))); return this; },
    toggleClass(c, f) { els.forEach((e) => e.classList.toggle(c, f)); return this; },
    hasClass(c) { return Boolean(els[0]?.classList?.contains(c)); },
    text(v) { if (v === undefined) return els[0]?.textContent || ''; els.forEach((e) => { e.textContent = String(v); }); return this; },
    not(s) { return mkJq(els.filter((e) => !e.matches?.(s))); },
    each(fn) { els.forEach((e, i) => fn.call(e, i, e)); return this; },
  });
  const win = { innerWidth: 1280, innerHeight: 800, document: doc, $: (s) => (typeof s === 'string' ? mkJq(s.startsWith('#') && !s.includes(' ') ? (byId.get(s.slice(1)) ? [byId.get(s.slice(1))] : []) : s === '.fx-view' ? Object.values(views) : []) : mkJq(s ? [s] : [])), addEventListener() {}, removeEventListener() {} };
  doc.defaultView = win; globalThis.window = win; globalThis.document = doc;

  const radioExits = [];
  let [listRenderCount, cgRenderCount, openRadioCalls] = [0, 0, 0];
  t.after(() => {
    resetRouter('test_cleanup');
    Object.assign(uiHooks, savedHooks);
    uiState.meStandalone = false;
    uiState.pendingRailSwitch = false;
    if (prevWin !== undefined) globalThis.window = prevWin; else delete globalThis.window;
    if (prevDoc !== undefined) globalThis.document = prevDoc; else delete globalThis.document;
  });

  ensureTerminalRoutesRegistered();
  uiHooks.closeRadioIfOpen = (arg) => {
    radioExits.push(arg);
    const imm = arg === 'immediate' || Boolean(arg?.immediate);
    if (imm) { views['fx-view-radio'].classList.remove('active', 'is-exiting'); delete panel.dataset.radioOpen; }
    else views['fx-view-radio'].classList.add('is-exiting');
  };
  uiHooks.openRadioView = () => { openRadioCalls++; views['fx-view-radio'].classList.add('active'); panel.setAttribute('data-radio-open', '1'); };
  uiHooks.renderContactList = () => { listRenderCount++; switchSubView('list'); };
  uiHooks.renderCgTab = () => { cgRenderCount++; };
  uiHooks.renderMeTab = () => {}; uiHooks.renderForumView = () => {}; uiHooks.renderMomentsView = () => {}; uiHooks.renderBountyView = () => {}; uiHooks.renderOracleView = () => {};

  // 1) cg -> radio -> cg 绝不早退黑屏
  switchRootTab('cg');
  navigateTo('radio:main');
  assert.equal(getCurrentRoute()?.routeId, 'radio:main');
  assert.equal(views['fx-view-radio'].classList.contains('active'), true);
  switchRootTab('cg');
  assert.equal(getCurrentRoute()?.routeId, 'cg:main');
  assert.equal(views['fx-view-cg'].classList.contains('active'), true);
  assert.equal(views['fx-view-radio'].classList.contains('active'), false);
  assert.equal(panel.getAttribute('data-radio-open'), null);
  assert.equal(hdrTitle.textContent, 'CG图鉴');
  assert.equal(railBtns.cg.classList.contains('is-active'), true);

  // 2) feixun:list -> radio -> feixun 绝不早退黑屏
  switchRootTab('feixun');
  const beforeList = listRenderCount;
  navigateTo('radio:main');
  switchRootTab('feixun');
  assert.equal(listRenderCount, beforeList + 1);
  assert.equal(getCurrentRoute()?.routeId, 'feixun:list');
  assert.equal(views['fx-view-list'].classList.contains('active'), true);
  assert.equal(hdrTitle.textContent, '飞讯');
  assert.equal(railBtns.feixun.classList.contains('is-active'), true);

  // 3) radio -> forum / moments / bounty / oracle / settings / wallet 全部同步 immediate 退场且帧 0 高亮目标
  const renderCalls = [];
  for (const [routeId, expectedRail] of [
    ['discover:forum', 'forum'], ['discover:moments', 'moments'], ['discover:bounty', 'bounty'],
    ['discover:oracle', 'oracle'], ['overlay:set-general', 'settings'], ['overlay:wallet', 'me'],
  ]) {
    navigateTo('radio:main');
    radioExits.length = 0;
    const origSet = uiHooks.closeRadioIfOpen;
    assert.ok(origSet);
    if (routeId.startsWith('overlay:')) {
      // radio -> overlay via navigateTo keeps radio on stack only for set-radio; direct peer switch clears radio
      views['fx-view-radio'].classList.remove('active', 'is-exiting'); delete panel.dataset.radioOpen;
      navigateTo(routeId);
    } else {
      navigateTo(routeId);
      assert.equal(radioExits.at(-1)?.immediate, true, `radio -> ${routeId} on PC must exit immediately`);
      assert.equal(views['fx-view-radio'].classList.contains('is-exiting'), false);
      assert.equal(panel.getAttribute('data-radio-open'), null);
    }
    syncPcClassicRail(panel, { desktop: true, classic: true, companion: false });
    assert.equal(railBtns[expectedRail].classList.contains('is-active'), true, `frame-0 rail must highlight ${expectedRail} for ${routeId}`);
    assert.equal(railBtns.radio.classList.contains('is-active'), false);
  }

  // 4) radio -> overlay:set-radio：即便 #fx-view-radio.active 仍在栈底，左栏必须高亮 settings
  navigateTo('radio:main');
  views['fx-view-radio'].classList.add('active'); panel.setAttribute('data-radio-open', '1');
  navigateTo('overlay:set-radio');
  syncPcClassicRail(panel, { desktop: true, classic: true, companion: false });
  assert.equal(railBtns.settings.classList.contains('is-active'), true);
  assert.equal(railBtns.radio.classList.contains('is-active'), false);

  // 5) 已在 radio:main 且无 overlay 时再点左栏电台图标为 no-op，不重复触发 openRadioView
  const store = new DisposableStore();
  bindPcClassicRail(store, panel, { switchRootTab });
  navigateTo('radio:main');
  const prevOpenCount = openRadioCalls;
  uiState.pendingRailSwitch = false;
  railBtns.radio.dispatch('click');
  assert.equal(openRadioCalls, prevOpenCount);
  assert.equal(uiState.pendingRailSwitch, false);
  store.dispose();

  // 6) PC iOS 宽屏从主屏展开电台时跳过 launch-from-icon，避免变形前透明度闪降
  const iosHomePanel = makeEl('div', { id: 'fx-main-panel', classes: ['fx-desktop', 'fx-phone-home'] });
  const rView = makeEl('div', { id: 'fx-view-radio' });
  const rApp = makeEl('div', { id: 'appleMusicApp' });
  applyRadioOpenMotion({ viewEl: rView, appEl: rApp, hostPanelEl: iosHomePanel, source: 'discover', openNP: false, isBackFromOverlay: false, isNpOpen: false, scheduleClear() {} });
  assert.equal(rApp.classList.contains('launch-from-icon'), false);

  // 7) skipFromRadio 仅在电台异步退场（.is-exiting）时生效；PC 同步退场放行目标页入场动画
  setRouteRenderer((ev) => renderCalls.push(ev));
  navigateTo('radio:main');
  renderCalls.length = 0;
  navigateTo('discover:forum');
  assert.equal(Boolean(renderCalls.at(-1)?.params?.skipEnterAnim), false);
  panel.classList.remove('fx-pc-wide', 'fx-desktop', 'fx-pc-classic');
  navigateTo('discover:main');
  navigateTo('radio:main');
  renderCalls.length = 0;
  assert.equal(goBack(), true);
  assert.equal(views['fx-view-radio'].classList.contains('is-exiting'), true);
  assert.equal(renderCalls.at(-1)?.params?.skipEnterAnim, true);
  setRouteRenderer(null);
  void cgRenderCount;
});

test('R4 设置与我双层路由栈（iOS + Classic）及 meStandalone 抑制 PC 设置双栏', (t) => {
  const [prevWin, prevDoc] = [globalThis.window, globalThis.document];
  const panel = makeEl('div', { id: 'fx-main-panel', classes: ['fx-phone', 'fx-desktop'] });
  const doc = { body: panel, getElementById: (id) => (id === 'fx-main-panel' ? panel : null), querySelector: () => null, querySelectorAll: () => [] };
  const win = { innerWidth: 1280, innerHeight: 800, document: doc, addEventListener() {}, removeEventListener() {} };
  doc.defaultView = win; globalThis.window = win; globalThis.document = doc;
  const rendered = [];
  t.after(() => {
    resetRouter('test_cleanup');
    setRouteRenderer(null);
    uiState.meStandalone = false;
    if (prevWin !== undefined) globalThis.window = prevWin; else delete globalThis.window;
    if (prevDoc !== undefined) globalThis.document = prevDoc; else delete globalThis.document;
  });

  ensureTerminalRoutesRegistered();
  setRouteRenderer((ev) => rendered.push(ev));

  for (const classic of [false, true]) {
    resetRouter('mode_switch');
    panel.classList.toggle('fx-classic', classic);
    navigateTo('mobile:settings');
    assert.equal(getCurrentRoute()?.def?.domId, 'fx-view-settings');
    assert.equal(getCurrentRoute()?.def?.getTitle?.(), classic ? '我' : '设置');
    navigateTo('me:main');
    assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:settings', 'me:main']);
    assert.equal(getCurrentRoute()?.depth, 1);
    assert.equal(goBack(), true);
    assert.deepEqual(getNavStack().map((f) => f.routeId), ['mobile:settings']);
  }

  // iOS PC 宽屏 Dock「我」带 standalone:true 不启用设置双栏；点击「账号与资料」开启设置双栏
  panel.classList.remove('fx-classic', 'fx-phone-home');
  uiState.activeOverlayView = null;
  uiState.activeRootTab = 'me';
  uiState.meStandalone = true;
  assert.equal(resolveActiveSettingsKey(uiState, panel, 'me:main'), '');
  assert.equal(syncPcSettingsSplit(panel, { desktop: true, home: false, routeId: 'me:main' }), false);
  assert.equal(panel.classList.contains('fx-pc-settings-split'), false);

  openPcSettingsCategory('me', panel, { switchRootTab: (tab) => { uiState.activeRootTab = tab; uiState.activeOverlayView = null; }, syncHeaderAndViews() {} });
  assert.equal(uiState.meStandalone, false);
  assert.equal(resolveActiveSettingsKey(uiState, panel, 'me:main'), 'me');
  assert.equal(syncPcSettingsSplit(panel, { desktop: true, home: false, routeId: 'me:main' }), true);
  assert.equal(panel.classList.contains('fx-pc-settings-split'), true);
});
