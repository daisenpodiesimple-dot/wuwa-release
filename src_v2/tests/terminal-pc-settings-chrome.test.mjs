import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  SETTINGS_PC_GROUPS, SETTINGS_PC_KEYS, isPcWideSettingsEligible, resolveActiveSettingsKey,
  classifyTitlebarWeather, formatTitlebarWeatherText, syncPcTitlebarInfo,
  ensurePcRailPopoverMounted, openPcSettingsCategory, syncPcSettingsSplit,
  togglePcRailPopover, closePcRailPopover, bindPcSettingsAndChrome,
} from '../packages/terminal/ui/shell/pc-settings-split.js';
import { bindPcClassicRail, resolveActiveRailKey, syncPcClassicRail } from '../packages/terminal/ui/shell/pc-classic-rail.js';
import { resolvePcEscapeAction, shouldShowHeaderBack, syncPcUnifiedBar } from '../packages/terminal/ui/shell/pc-shell-wiring.js';
import { applyUnifiedTheme } from '../packages/terminal/ui/shell-layout.js';
import { renderMeProfileDossier } from '../packages/terminal/ui/me-profile-dossier.js';
import { ensureTerminalRoutesRegistered } from '../packages/terminal/ui/kit/view-routes.js';
import { navigateTo, resetRouter } from '../packages/terminal/ui/shell/shell-router.js';
import { DisposableStore } from '../shared/utils/dom.js';
import { uiHooks, uiState } from '../packages/terminal/core/state.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function makeClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => c && set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    contains: (c) => set.has(c),
    toggle: (c, force) => {
      if (force === undefined) { if (set.has(c)) { set.delete(c); return false; } set.add(c); return true; }
      if (force) set.add(c); else set.delete(c);
      return Boolean(force);
    },
    toArray: () => [...set],
  };
}

function makeEl(tag, { id = '', className = '', attrs = {}, parent = null, ownerDocument = null } = {}) {
  const listeners = new Map();
  const attrMap = new Map(Object.entries(attrs));
  const children = [];
  return {
    nodeType: 1, tagName: tag.toUpperCase(), id, classList: makeClassList(className.split(/\s+/).filter(Boolean)),
    dataset: {}, style: {}, hidden: false, textContent: '', clientWidth: 960, parentNode: parent, ownerDocument, children, _innerHTML: '',
    get className() { return this.classList.toArray().join(' '); },
    set className(v) { this.classList = makeClassList(String(v || '').split(/\s+/).filter(Boolean)); },
    get innerHTML() { return this._innerHTML; },
    set innerHTML(v) { this._innerHTML = String(v || ''); },
    getAttribute(k) { return k === 'id' ? this.id : attrMap.has(k) ? attrMap.get(k) : null; },
    setAttribute(k, v) { if (k === 'id') this.id = String(v); else attrMap.set(k, String(v)); },
    hasAttribute(k) { return k === 'id' ? Boolean(this.id) : attrMap.has(k); },
    appendChild(child) { child.parentNode = this; child.ownerDocument = this.ownerDocument; children.push(child); return child; },
    after(sibling) {
      if (!this.parentNode) return;
      sibling.parentNode = this.parentNode; sibling.ownerDocument = this.ownerDocument;
      const idx = this.parentNode.children.indexOf(this);
      this.parentNode.children.splice(idx >= 0 ? idx + 1 : this.parentNode.children.length, 0, sibling);
    },
    contains(node) { for (let cur = node; cur; cur = cur.parentNode) if (cur === this) return true; return false; },
    matches(sel) {
      return sel.split(',').map((s) => s.trim()).some((part) => {
        if (part.startsWith('#')) { const [idP, ...cls] = part.slice(1).split('.'); return this.id === idP && cls.every((c) => this.classList.contains(c)); }
        if (part.startsWith('.')) return part.slice(1).split('.').every((c) => this.classList.contains(c));
        const m = part.match(/^\[([^=\]]+)(?:="([^"]*)")?\]$/);
        return m ? (m[2] !== undefined ? this.getAttribute(m[1]) === m[2] : this.hasAttribute(m[1])) : false;
      });
    },
    closest(sel) { for (let cur = this; cur; cur = cur.parentNode) if (typeof cur.matches === 'function' && cur.matches(sel)) return cur; return null; },
    querySelectorAll(sel) {
      const out = [], parts = sel.split(',').map((s) => s.trim()).filter(Boolean);
      const walk = (node) => {
        for (const ch of node.children || []) {
          if (parts.some((p) => (p.includes(' ') ? (([a, b]) => ch.matches(b) && ch.parentNode?.closest?.(a))(p.split(/\s+/)) : ch.matches(p)))) out.push(ch);
          walk(ch);
        }
      };
      walk(this); return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
    addEventListener(type, fn, capture = false) { const k = `${type}:${Boolean(capture)}`; if (!listeners.has(k)) listeners.set(k, new Set()); listeners.get(k).add(fn); },
    removeEventListener(type, fn, capture = false) { listeners.get(`${type}:${Boolean(capture)}`)?.delete(fn); },
    listenerCount(type) { return (listeners.get(`${type}:false`)?.size || 0) + (listeners.get(`${type}:true`)?.size || 0); },
    fire(type, extra = {}, { capture = false } = {}) {
      let [stopped, immediateStopped, prevented] = [false, false, false];
      const ev = {
        type, target: extra.target || this, key: extra.key || '',
        stopPropagation() { stopped = true; },
        stopImmediatePropagation() { immediateStopped = true; },
        preventDefault() { prevented = true; },
        get stopped() { return stopped; },
        get immediateStopped() { return immediateStopped; },
        get defaultPrevented() { return prevented; },
        ...extra,
      };
      for (const fn of [...(listeners.get(`${type}:${Boolean(capture)}`) || [])]) fn(ev);
      return ev;
    },
    click() { return this.fire('click'); },
  };
}

function buildMockPanel(t) {
  const [prevWin, prevDoc, prevMvu] = [globalThis.window, globalThis.document, globalThis.Mvu];
  const doc = makeEl('document', { id: 'doc' });
  const backdrop = makeEl('div', { id: 'fx-backdrop', ownerDocument: doc });
  const sheld = makeEl('div', { id: 'sheld', ownerDocument: doc });
  const panel = makeEl('div', { id: 'fx-main-panel', className: 'fx-phone fx-desktop fx-pc-classic', ownerDocument: doc });
  Object.assign(panel.dataset, { theme: 'light', desktopHome: 'classic', homeMode: 'classic' });
  backdrop.appendChild(panel); doc.appendChild(sheld); doc.appendChild(backdrop);
  const rail = makeEl('nav', { id: 'fx-pc-rail', className: 'fx-pc-rail', ownerDocument: doc });
  const wbBtn = makeEl('button', { className: 'fx-rail-btn', attrs: { 'data-rail-action': 'worldbook' }, ownerDocument: doc });
  const wbDot = makeEl('span', { id: 'fx-rail-wb-dot', className: 'fx-rail-dot fx-rail-wb-dot', ownerDocument: doc });
  wbDot.hidden = true;
  wbBtn.appendChild(wbDot);
  const menuBtn = makeEl('button', { id: 'fx-rail-menu-btn', className: 'fx-rail-btn', attrs: { 'data-rail-action': 'rail-menu', 'aria-expanded': 'false' }, ownerDocument: doc });
  rail.appendChild(wbBtn); rail.appendChild(menuBtn); panel.appendChild(rail);
  const titlebar = makeEl('div', { id: 'fx-pc-titlebar', className: 'fx-pc-window-bar', ownerDocument: doc });
  const profBtn = makeEl('button', { id: 'fx-pc-win-profile', className: 'fx-pc-win-profile', ownerDocument: doc });
  const [avImg, avFb, nameEl, sigEl] = ['img:fx-pc-win-av-img', 'span:fx-pc-win-av-fb', 'span:fx-pc-win-name', 'span:fx-pc-win-sig']
    .map((s) => { const [tag, id] = s.split(':'); const n = makeEl(tag, { id, ownerDocument: doc }); profBtn.appendChild(n); return n; });
  const weatherBtn = makeEl('button', { id: 'fx-pc-win-weather', className: 'fx-pc-win-weather', ownerDocument: doc });
  const [weatherIco, weatherTxt] = [makeEl('svg', { className: 'fx-pc-win-wico', ownerDocument: doc }), makeEl('span', { id: 'fx-pc-win-weather-txt', ownerDocument: doc })];
  weatherBtn.appendChild(weatherIco); weatherBtn.appendChild(weatherTxt);
  const compBtn = makeEl('button', { id: 'fx-pc-companion-btn', className: 'fx-pc-win-btn', ownerDocument: doc });
  titlebar.appendChild(profBtn); titlebar.appendChild(weatherBtn); titlebar.appendChild(compBtn); panel.appendChild(titlebar);
  const [hdrTitle, backBtn] = [makeEl('span', { id: 'fx-header-title', className: 'fx-header-title', ownerDocument: doc }), makeEl('button', { id: 'fx-back-btn', className: 'fx-back-btn', ownerDocument: doc })];
  panel.appendChild(hdrTitle); panel.appendChild(backBtn);
  const nav = makeEl('aside', { id: 'fx-pc-settings-nav', className: 'fx-pc-settings-nav', ownerDocument: doc });
  for (const key of SETTINGS_PC_KEYS) nav.appendChild(makeEl('button', { className: 'fx-pc-set-item', attrs: { 'data-pc-set': key }, ownerDocument: doc }));
  panel.appendChild(nav);

  doc.getElementById = (id) => (id === 'fx-main-panel' ? panel : id === 'fx-backdrop' ? backdrop : id === 'sheld' ? sheld : panel.querySelector(`#${id}`));
  doc.createElement = (tag) => {
    const el = makeEl(tag, { ownerDocument: doc });
    const origSetHtml = Object.getOwnPropertyDescriptor(el, 'innerHTML').set;
    Object.defineProperty(el, 'innerHTML', {
      get: () => el._innerHTML,
      set(html) {
        origSetHtml.call(el, html);
        el.children.length = 0;
        const htmlStr = String(html);
        for (const m of htmlStr.matchAll(/data-rail-pop="([^"]+)"/g)) {
          const btn = makeEl('button', { className: 'fx-rail-pop-row', attrs: { 'data-rail-pop': m[1] }, ownerDocument: doc });
          if (m[1] === 'api-toggle') btn.appendChild(makeEl('small', { id: 'fx-rail-pop-api-state', className: 'fx-rail-pop-sub', ownerDocument: doc }));
          if (m[1] === 'theme') btn.appendChild(makeEl('small', { id: 'fx-rail-pop-theme-lbl', className: 'fx-rail-pop-sub', ownerDocument: doc }));
          if (m[1] === 'wb-auto') btn.appendChild(makeEl('span', { id: 'fx-rail-pop-wb-badge', className: 'fx-rail-pop-badge', ownerDocument: doc }));
          el.appendChild(btn);
        }
        for (const m of htmlStr.matchAll(/data-ppop-act="([^"]+)"/g)) {
          el.appendChild(makeEl('button', { className: 'fx-ppop-act-btn', attrs: { 'data-ppop-act': m[1] }, ownerDocument: doc }));
        }
      },
    });
    return el;
  };

  const winListeners = new Map();
  globalThis.document = doc;
  globalThis.window = {
    innerWidth: 1280, innerHeight: 800, document: doc,
    addEventListener(type, fn) { if (!winListeners.has(type)) winListeners.set(type, new Set()); winListeners.get(type).add(fn); },
    removeEventListener(type, fn) { winListeners.get(type)?.delete(fn); },
    dispatchEvent(ev) {
      let prevented = false;
      const wrapped = { ...ev, defaultPrevented: Boolean(ev.defaultPrevented), preventDefault() { prevented = true; this.defaultPrevented = true; } };
      for (const fn of [...(winListeners.get(ev.type) || [])]) fn(wrapped);
      return !prevented && !wrapped.defaultPrevented;
    },
    CustomEvent: class MockCE {
      constructor(type, init = {}) { this.type = type; this.detail = init.detail; this.cancelable = Boolean(init.cancelable); this.bubbles = Boolean(init.bubbles); this.defaultPrevented = false; }
      preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
    },
  };
  globalThis.CustomEvent = globalThis.window.CustomEvent;
  globalThis.Mvu = {
    getMvuData: () => ({ stat_data: { 玩家: { 姓名: '漂泊者' }, 世界: { 所在地点: '瑝珑·今州', 天气: '多云', 当前时间: '新历624年 4月6日 周日 15:20' } } }),
  };

  t.after(() => {
    resetRouter('test_cleanup');
    if (prevWin !== undefined) globalThis.window = prevWin; else delete globalThis.window;
    if (prevDoc !== undefined) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevMvu !== undefined) globalThis.Mvu = prevMvu; else delete globalThis.Mvu;
  });

  return { doc, backdrop, sheld, panel, rail, wbBtn, wbDot, menuBtn, profBtn, avImg, avFb, nameEl, sigEl, weatherBtn, weatherIco, weatherTxt, compBtn, hdrTitle, backBtn, nav };
}

test('1. 文件行数、零内联事件、SVG 图标统一与样式修复契约校验', () => {
  const checkFile = (rel, maxLines) => {
    const text = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const lines = text.split(/\r?\n/).length;
    assert.ok(lines <= maxLines, `${rel} is ${lines}L, must be <= ${maxLines}L`);
    assert.doesNotMatch(text, /\bon(click|change|input|keydown|mousedown|pointerdown)=/i, `${rel} must have zero inline events`);
    return text;
  };

  const panelHtml = checkFile('packages/terminal/ui/templates/panel.html', 400);
  const setGeneralHtml = checkFile('packages/terminal/ui/templates/settings-general.html', 400);
  const setViewsHtml = checkFile('packages/terminal/ui/templates/settings-views.html', 400);
  const tplIdxJs = checkFile('packages/terminal/ui/templates/index.js', 200);
  const splitJs = checkFile('packages/terminal/ui/shell/pc-settings-split.js', 320);
  const railMenuJs = checkFile('packages/terminal/ui/shell/pc-rail-menu.js', 350);
  ['pc-classic-rail.js', 'pc-shell-wiring.js', 'pc-profile-popover.js', 'window-pos-visibility.js'].forEach((f) => checkFile(`packages/terminal/ui/shell/${f}`, 400));
  checkFile('packages/terminal/ui/styles/settings-general.css', 400);
  const [extraCss, desktopCss, modalsCss, meCss, forumCss, forumDetCss, contactCss] = [
    ['settings-tabs-extra.css', 340], ['desktop-chat.css', 400], ['modals-settings.css', 400],
    ['me-tab.css', 350], ['forum.css', 360], ['forum-detail.css', 395], ['contact-profile.css', 380],
  ].map(([f, cap]) => checkFile(`packages/terminal/ui/styles/${f}`, cap));
  checkFile('packages/terminal/ui/styles/moments.css', 395);
  const pcModalsCss = checkFile('packages/terminal/ui/styles/pc-modals-dialogs.css', 400);
  const previewUi = checkFile('tools/preview-host-ui.mjs', 400);

  for (const re of [/id="fx-pc-win-profile"/, /id="fx-pc-win-weather"[^>]*title="点击修改时间、地点与天气"/, /id="fx-rail-wb-dot"/, /id="fx-rail-menu-btn"[^>]*data-rail-action="rail-menu"/, /id="fx-pc-settings-nav"/]) assert.match(panelHtml, re);
  assert.doesNotMatch(panelHtml, /id="fx-pc-rail-popover"/);
  assert.doesNotMatch(panelHtml, /id="fx-rail-avatar"/);
  assert.match(setGeneralHtml, /id="fx-theme-mode-row"[\s\S]*?id="fx-theme-seg"[\s\S]*?data-action="fx-theme-mode"[^>]*data-val="light"[^>]*>浅色<[\s\S]*?data-action="fx-theme-mode"[^>]*data-val="dark"[^>]*>深色</);
  assert.match(setGeneralHtml, /<div class="fx-set-group-hdr"><span>桌面<\/span><\/div>[\s\S]*?<!--HOME_SETTINGS-->[\s\S]*?fx-home-sub-group[\s\S]*?<!--HOME_RESET-->[\s\S]*?<!--APP_WALLPAPER-->/);
  assert.match(tplIdxJs, /buildGeneralSettingsHtml[\s\S]*?<!--HOME_SETTINGS-->[\s\S]*?<!--HOME_RESET-->[\s\S]*?<!--APP_WALLPAPER-->[\s\S]*?<!--BALL_SWITCH-->[\s\S]*?<!--QUICK_SETTINGS-->/);
  const setNavHtml = panelHtml.match(/<aside id="fx-pc-settings-nav"[\s\S]*?<\/aside>/)?.[0] || '';
  assert.doesNotMatch(setNavHtml, /<i\s+class="fa-/); assert.equal((setNavHtml.match(/<svg\b/g) || []).length, 10);
  assert.match(setNavHtml, /<div class="fx-pc-set-grp">应用设置<\/div>/);
  assert.doesNotMatch(setNavHtml, /终端应用/);
  assert.equal(SETTINGS_PC_GROUPS[1].label, '应用设置');
  assert.doesNotMatch(splitJs, /终端应用/);
  for (const key of SETTINGS_PC_KEYS) assert.match(setNavHtml, new RegExp(`data-pc-set="${key}"`));
  const popHtmlSlice = railMenuJs.slice(railMenuJs.indexOf('RAIL_POPOVER_HTML'), railMenuJs.indexOf('const safeRead'));
  assert.doesNotMatch(popHtmlSlice, /<i\s+class="fa-/); assert.match(popHtmlSlice, /fx-rail-ico-moon/); assert.match(popHtmlSlice, /fx-rail-ico-sun/);
  assert.match(popHtmlSlice, /<span>外观<\/span><small class="fx-rail-pop-sub" id="fx-rail-pop-theme-lbl">浅色<\/small>/);
  const termIndexJs = checkFile('packages/terminal/index.js', 400);
  assert.doesNotMatch(termIndexJs, /['"]unload['"]/);
  assert.match(termIndexJs, /disposables\.listen\(window,\s*'pagehide'/);
  assert.match(pcModalsCss, /\.fx-ppop-actions\s*\{\s*display:\s*grid;\s*grid-template-columns:\s*1fr;/);
  const profilePopJs = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/shell/pc-profile-popover.js'), 'utf8');
  assert.match(profilePopJs, /<div class="fx-ppop-actions"><button type="button" class="fx-ppop-act-btn is-primary" data-ppop-act="edit-profile">编辑资料<\/button><\/div>/);
  assert.match(desktopCss, /#fx-main-panel#fx-main-panel\.fx-pc-unified-bar\s*\{\s*--fx-pc-winbar-h:\s*44px;\s*--fx-hdr-h:\s*44px;/);
  for (const re of [
    /--fx-pc-winbar-h:\s*36px/, /\.fx-pc-set-nav-head\s*\{\s*display:\s*none;\s*\}/,
    /clamp\(780px,\s*66vw,\s*1020px\)/, /clamp\(880px,\s*72vw,\s*1140px\)/, /\.fx-pc-rail-popover\.fx-hdr-popover\.is-open/,
    /\.fx-rail-pop-tile:where\([^)]*\)\s*\{[^}]*justify-content:\s*flex-start;[^}]*min-height:\s*70px;\s*padding:\s*11px\s+4px\s+8px;/,
    /#fx-pc-rail-popover \.fx-rail-ico-moon\s*\{\s*display:\s*none;\s*\}/,
    /#fx-pc-rail-popover \.fx-rail-ico-sun\s*\{\s*display:\s*block;\s*\}/,
    /#fx-main-panel\[data-theme="dark"\] #fx-pc-rail-popover \.fx-rail-ico-sun\s*\{\s*display:\s*none;\s*\}/,
    /#fx-main-panel\[data-theme="dark"\] #fx-pc-rail-popover \.fx-rail-ico-moon\s*\{\s*display:\s*block;\s*\}/,
    /\.fx-rail-pop-sub\s*\{[^}]*color:\s*#526071;/,
    /#fx-main-panel\[data-theme="dark"\] \.fx-rail-pop-sub\s*\{\s*color:\s*#9fb0c7;\s*\}/,
    /\.fx-rail-pop-badge\s*\{[^}]*color:\s*#526071;/,
    /#fx-main-panel\[data-theme="dark"\] \.fx-rail-pop-badge\s*\{\s*color:\s*#a9bad0;\s*\}/,
  ]) assert.match(extraCss, re);
  assert.doesNotMatch(extraCss, /#fx-main-panel\.fx-pc-settings-split\s+\.fx-header\b|\.fx-moments-immersive/);
  assert.match(modalsCss, /\.fx-num-wrap\s*\{[^}]*var\(--fx-input-field/); assert.match(modalsCss, /\[data-theme="dark"\] \.fx-num-wrap[^}]*#3c4454/);
  assert.doesNotMatch(meCss, /#fx-main-panel\.fx-pc-settings-split #fx-view-me \.fx-phone-(tools|about)/); assert.doesNotMatch(meCss, /fxRailFadeIn/);
  assert.match(meCss, /#fx-view-settings/); assert.match(meCss, /\.fx-set-profile-card/);
  assert.match(meCss, /#fx-main-panel:not\(\.fx-classic\) #fx-settings-open-wallet/);
  assert.match(meCss, /font-variant-numeric:\s*tabular-nums/);
  const mobHomeCss = checkFile('packages/terminal/ui/styles/mobile-home.css', 160);
  assert.doesNotMatch(mobHomeCss, /\.fx-phone-settings|#fx-phone-oracle/);
  const classicTabsHtml = checkFile('packages/terminal/ui/shell/classic-tabs.html', 50);
  assert.match(classicTabsHtml, /data-root-tab="settings"[\s\S]*?>我</);
  const tabSwipeJs = checkFile('packages/terminal/ui/tab-swipe.js', 350);
  assert.match(tabSwipeJs, /ROOT_TABS\s*=\s*\['feixun',\s*'cg',\s*'discover',\s*'settings'\]/);
  assert.match(tabSwipeJs, /ROOT_VIEW_IDS\s*=\s*\['fx-view-list',\s*'fx-view-cg',\s*'fx-view-discover',\s*'fx-view-settings'\]/);
  assert.match(forumCss, /#fx-frm-search-bar\s*\{[^}]*padding:\s*10px\s+12px\s+6px/); assert.match(forumCss, /#fx-forum-search-btn,\s*#fx-frm-hero,\s*#fx-frm-fab-stack\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(forumDetCss, /@media\s*\(prefers-reduced-motion:\s*reduce\)[\s\S]*#fx-frm-detail-screen\.is-open\s+#fx-frm-detail-scroll\s*\{\s*animation:\s*none\s*!important;/);
  assert.match(contactCss, /\.fx-thread-pages\.fx-info-drawer-open\s+:is\(#fx-header-rel-bar,\s*#fx-chat-rel-bar\)\s*\{\s*display:\s*none\s*!important;/);
  for (const cls of ['fa-compass', 'fa-wand-magic-sparkles', 'fa-music', 'fa-heart', 'fa-comment', 'fa-share', 'fa-chevron-down', 'fa-chevron-right', 'fa-trash-can', 'fa-fire', 'fa-thumbtack']) assert.match(previewUi, new RegExp(`\\.${cls}::before`));
});

test('2. PC 设置双栏准入条件、自动跳过、10 分类切换与经典左栏 ☰ 高亮同步', (t) => {
  const { panel, hdrTitle, nav, menuBtn } = buildMockPanel(t);
  assert.equal(SETTINGS_PC_GROUPS.length, 3);
  assert.equal(SETTINGS_PC_KEYS.length, 10);

  assert.equal(isPcWideSettingsEligible(panel, true), true);
  assert.equal(isPcWideSettingsEligible(panel, false), false);
  panel.classList.add('fx-phone-home');
  assert.equal(isPcWideSettingsEligible(panel, true), false);
  panel.classList.remove('fx-phone-home');
  for (const mode of ['float', 'left', 'right']) {
    panel.dataset.pcCompanion = mode;
    assert.equal(isPcWideSettingsEligible(panel, true), false);
  }
  delete panel.dataset.pcCompanion;

  const mounted = [];
  const saved = { ...uiHooks };
  t.after(() => Object.assign(uiHooks, saved));
  const handlers = {
    openOverlayView: (k) => { uiState.activeOverlayView = k; },
    switchRootTab: (tab) => { uiState.activeOverlayView = null; uiState.activeRootTab = tab; },
    syncHeaderAndViews: () => {},
  };
  uiHooks.ensureRouteMounted = (r) => mounted.push(r);
  uiHooks.openMomentsSettingsView = () => handlers.openOverlayView('set-moments');
  uiHooks.openForumSettingsView = () => handlers.openOverlayView('set-forum');
  uiHooks.openBountySettingsView = () => handlers.openOverlayView('set-bounty');
  uiHooks.openOracleSettingsView = () => handlers.openOverlayView('set-oracle');
  uiHooks.openRadioSettingsView = () => handlers.openOverlayView('set-radio');
  uiHooks.renderMeTab = () => {};

  uiState.activeOverlayView = 'set-features';
  uiState.overlayReturnView = 'set-features';
  assert.equal(syncPcSettingsSplit(panel, { desktop: true, home: false, handlers }), true);
  assert.equal(uiState.activeOverlayView, 'set-feixun');
  assert.equal(uiState.overlayReturnView, null);
  assert.equal(panel.classList.contains('fx-pc-settings-split'), true);

  uiState.activeOverlayView = null;
  uiState.activeRootTab = 'settings';
  assert.equal(syncPcSettingsSplit(panel, { desktop: true, home: false, handlers }), true);
  assert.equal(uiState.activeOverlayView, 'set-general');
  assert.equal(nav.querySelector('[data-pc-set="set-general"]').classList.contains('is-active'), true);

  for (const key of SETTINGS_PC_KEYS) {
    assert.equal(openPcSettingsCategory(key, panel, handlers), true);
    assert.equal(uiState.overlayReturnView, null);
    syncPcSettingsSplit(panel, { desktop: true, home: false, handlers });
    assert.equal(resolveActiveSettingsKey(uiState), key);
    assert.equal(nav.querySelector(`[data-pc-set="${key}"]`).classList.contains('is-active'), true);
    syncPcClassicRail(panel, { desktop: true, classic: true, companion: false });
    assert.equal(menuBtn.classList.contains('is-active'), true, `rail menu button must stay active on ${key} when no settings rail button exists`);
  }
  assert.ok(mounted.includes('me:main') && mounted.includes('overlay:set-radio') && mounted.includes('overlay:about'));

  // resolveActiveRailKey returns 'settings' on me iff fx-pc-settings-split is active
  openPcSettingsCategory('me', panel, handlers);
  hdrTitle.textContent = '';
  syncPcSettingsSplit(panel, { desktop: true, home: false, handlers });
  assert.equal(hdrTitle.textContent, '个人资料');
  assert.equal(resolveActiveRailKey({ activeRootTab: 'me', activeOverlayView: null }, panel), 'settings');
  assert.equal(resolveActiveRailKey({ activeRootTab: 'feixun', activeOverlayView: 'credits' }, panel), 'settings');
  assert.equal(resolveActiveSettingsKey({ activeRootTab: 'feixun', activeOverlayView: 'credits' }, panel), 'about');
  panel.classList.remove('fx-pc-settings-split');
  assert.equal(resolveActiveRailKey({ activeRootTab: 'me', activeOverlayView: null }, panel), 'me');

  uiState.activeOverlayView = 'wallet';
  assert.equal(syncPcSettingsSplit(panel, { desktop: true, home: false, handlers }), false);
  assert.equal(panel.classList.contains('fx-pc-settings-split'), false);
});

test('3. NTQQ 36px 顶栏时间天气合并、Scheme P-A ☰ 菜单全功能、防双关与 L10 资料卡动态直达', async (t) => {
  const { doc, backdrop, sheld, panel, rail, wbDot, menuBtn, profBtn, nameEl, sigEl, weatherBtn, weatherIco, weatherTxt, compBtn } = buildMockPanel(t);
  assert.equal(classifyTitlebarWeather('小雨', '10:00'), 'rain');
  assert.equal(classifyTitlebarWeather('多云', '14:00'), 'cloud');
  assert.equal(classifyTitlebarWeather('晴', '21:30'), 'moon');
  assert.equal(classifyTitlebarWeather('晴', '11:00'), 'sun');
  assert.equal(formatTitlebarWeatherText({ 所在地点: '瑝珑·今州', 天气: '多云' }), '今州 · 多云');
  assert.equal(formatTitlebarWeatherText({ 天气: '晴' }), '晴');

  syncPcTitlebarInfo(panel);
  assert.equal(nameEl.textContent, '漂泊者');
  assert.equal(weatherTxt.textContent, '今州 · 多云 · 15:20');
  assert.equal(weatherBtn.title, '瑝珑·今州 · 点击修改时间、地点与天气');
  assert.equal(weatherIco.dataset.weatherKind, 'cloud');
  assert.equal(sigEl.hidden, true);

  const prevGetVars = globalThis.getVariables;
  const prevInsertVars = globalThis.insertOrAssignVariables;
  const prevHub = globalThis.__WUWA_V2_SYNC_HUB__;
  const savedHooks = { ...uiHooks };
  const globalVars = { fx_global_config: { fx_custom_api: { enabled: false, apiurl: '' } } };
  globalThis.getVariables = (o) => (o?.type === 'global' ? globalVars : {});
  globalThis.insertOrAssignVariables = async (patch, o) => { if (o?.type === 'global') Object.assign(globalVars, patch); };
  const hubCalls = [];
  globalThis.window.__WUWA_V2_SYNC_HUB__ = {
    runSyncCheck: async (opts) => hubCalls.push(['sync', opts]),
    openChangelogViewer: async () => hubCalls.push(['changelog']),
  };
  let wbAutoState = false;
  globalThis.window.WUWA_WB_CTRL = { getState: () => ({ autoMode: wbAutoState, floatVisible: false }) };
  globalThis.window.addEventListener('wuwa:worldbook-open', (ev) => {
    if (ev.detail?.action === 'toggle-auto') {
      ev.preventDefault();
      wbAutoState = !wbAutoState;
      globalThis.window.dispatchEvent(new globalThis.CustomEvent('wuwa:worldbook-state', { detail: { autoMode: wbAutoState, floatVisible: false } }));
    }
  });
  t.after(() => {
    Object.assign(uiHooks, savedHooks);
    if (prevGetVars !== undefined) globalThis.getVariables = prevGetVars; else delete globalThis.getVariables;
    if (prevInsertVars !== undefined) globalThis.insertOrAssignVariables = prevInsertVars; else delete globalThis.insertOrAssignVariables;
    if (prevHub !== undefined) globalThis.__WUWA_V2_SYNC_HUB__ = prevHub; else delete globalThis.__WUWA_V2_SYNC_HUB__;
  });

  const store = new DisposableStore();
  const calls = [];
  const openOpts = [];
  uiHooks.openWalletView = () => calls.push('wallet');
  uiHooks.openMomentsSubView = (opts) => calls.push(['moments', opts]);
  const handlers = {
    switchRootTab: (tab) => { calls.push(`tab:${tab}`); uiState.activeOverlayView = null; uiState.activeRootTab = tab; },
    openOverlayView: (k, opts) => { calls.push(`ov:${k}`); openOpts.push([k, opts]); uiState.activeOverlayView = k; },
    applyUnifiedTheme: (theme) => { calls.push(`theme:${theme}`); panel.dataset.theme = theme; },
    switchHomeMode: (mode) => calls.push(`home:${mode}`),
    editTime: () => calls.push('edit-time'),
    syncHeaderAndViews: () => {},
  };

  bindPcSettingsAndChrome(store, panel, handlers);
  bindPcClassicRail(store, panel, handlers);

  const pop = ensurePcRailPopoverMounted(panel);
  assert.ok(pop && pop.classList.contains('fx-pc-rail-popover') && pop.classList.contains('fx-hdr-popover'));

  const pEv = profBtn.fire('click');
  const profPop = panel.querySelector('#fx-pc-profile-popover');
  assert.deepEqual([pEv.stopped, Boolean(profPop?.classList.contains('is-open')), profBtn.getAttribute('aria-expanded'), calls.includes('tab:me')], [true, true, 'true', false]);
  // L10: profile popover moments CTA calls uiHooks.openMomentsSubView({ push: true })
  const momBtn = profPop.querySelector('[data-ppop-act="moments"]');
  assert.ok(momBtn);
  profPop.fire('click', { target: momBtn });
  assert.deepEqual(calls.at(-1), ['moments', { push: true }]);
  assert.equal(profPop.classList.contains('is-open'), false);
  const wEv = weatherBtn.fire('click'); assert.equal(wEv.stopped, true); assert.ok(calls.includes('edit-time'));

  rail.fire('click', { target: menuBtn });
  assert.equal(pop.classList.contains('is-open'), true);
  assert.equal(menuBtn.getAttribute('aria-expanded'), 'true');
  assert.equal(panel.classList.contains('fx-has-popover-open'), true);

  // Outside click inside #fx-backdrop / #fx-main-panel closes popover AND blocks double-dismiss
  const bdEv = doc.fire('click', { target: backdrop }, { capture: true });
  assert.deepEqual([pop.classList.contains('is-open'), bdEv.defaultPrevented, bdEv.stopped, bdEv.immediateStopped], [false, true, true, true]);
  assert.equal(menuBtn.getAttribute('aria-expanded'), 'false');

  // Outside click on SillyTavern #sheld closes popover WITHOUT blocking pass-through
  assert.equal(togglePcRailPopover(panel), true);
  const shEv = doc.fire('click', { target: sheld }, { capture: true });
  assert.deepEqual([pop.classList.contains('is-open'), shEv.defaultPrevented, shEv.stopped, shEv.immediateStopped], [false, false, false, false]);

  // Escape closes popover AND blocks terminal Escape double-dismiss
  assert.equal(togglePcRailPopover(panel), true);
  const escEv = doc.fire('keydown', { key: 'Escape' });
  assert.deepEqual([pop.classList.contains('is-open'), escEv.defaultPrevented, escEv.stopped, escEv.immediateStopped], [false, true, true, true]);

  // Tile 1: wallet closes popover and opens wallet
  togglePcRailPopover(panel);
  pop.fire('click', { target: pop.querySelector('[data-rail-pop="wallet"]') });
  assert.equal(pop.classList.contains('is-open'), false);
  assert.ok(calls.includes('wallet'));

  // Tile 2a: api-toggle with empty URL closes popover and navigates to api with { root: true }
  togglePcRailPopover(panel);
  pop.fire('click', { target: pop.querySelector('[data-rail-pop="api-toggle"]') });
  assert.equal(pop.classList.contains('is-open'), false);
  assert.ok(calls.includes('ov:api'));
  assert.equal(openOpts.at(-1)?.[1]?.root, true);

  // Tile 2b: api-toggle with configured URL toggles enabled, keeps popover open & live-syncs
  globalVars.fx_global_config.fx_custom_api = { enabled: false, apiurl: 'https://api.example.com/v1' };
  togglePcRailPopover(panel);
  const apiTile = pop.querySelector('[data-rail-pop="api-toggle"]');
  assert.equal(pop.querySelector('#fx-rail-pop-api-state').textContent, '已关');
  pop.fire('click', { target: apiTile });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(pop.classList.contains('is-open'), true, 'configured api-toggle should keep popover open');
  assert.equal(globalVars.fx_global_config.fx_custom_api.enabled, true);
  assert.equal(apiTile.classList.contains('is-on'), true);
  assert.equal(pop.querySelector('#fx-rail-pop-api-state').textContent, '已开');

  // Tile 3: theme toggles and keeps popover open & live-syncs label
  assert.equal(pop.querySelector('#fx-rail-pop-theme-lbl').textContent, '浅色');
  pop.fire('click', { target: pop.querySelector('[data-rail-pop="theme"]') });
  assert.equal(pop.classList.contains('is-open'), true, 'theme tile should keep popover open');
  assert.ok(calls.includes('theme:dark'));
  assert.equal(pop.querySelector('#fx-rail-pop-theme-lbl').textContent, '深色');

  // Row 2: wb-auto dispatches headless toggle-auto, keeps popover open & live-syncs popover badge while keeping #fx-rail-wb-dot hidden
  assert.equal(wbDot.hidden, true);
  pop.fire('click', { target: pop.querySelector('[data-rail-pop="wb-auto"]') });
  await new Promise((r) => setTimeout(r, 10));
  assert.equal(pop.classList.contains('is-open'), true);
  assert.equal(wbDot.hidden, true);
  assert.equal(pop.querySelector('#fx-rail-pop-wb-badge').textContent, '开');
  assert.equal(pop.querySelector('#fx-rail-pop-wb-badge').classList.contains('is-on'), true);

  // Row 1: switch-home -> 'ios'
  pop.fire('click', { target: pop.querySelector('[data-rail-pop="switch-home"]') });
  assert.equal(pop.classList.contains('is-open'), false);
  assert.ok(calls.includes('home:ios'));

  // Row 3 & 4: check-update & changelog invoke __WUWA_V2_SYNC_HUB__
  togglePcRailPopover(panel);
  pop.fire('click', { target: pop.querySelector('[data-rail-pop="check-update"]') });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(hubCalls[0], ['sync', { manual: true }]);
  togglePcRailPopover(panel);
  pop.fire('click', { target: pop.querySelector('[data-rail-pop="changelog"]') });
  await new Promise((r) => setTimeout(r, 10));
  assert.deepEqual(hubCalls[1], ['changelog']);

  // Row 5: settings passes { root: true } (fixes L8)
  uiState.activeOverlayView = null;
  togglePcRailPopover(panel);
  pop.fire('click', { target: pop.querySelector('[data-rail-pop="settings"]') });
  assert.equal(pop.classList.contains('is-open'), false);
  assert.equal(openOpts.at(-1)?.[0], 'set-general');
  assert.equal(openOpts.at(-1)?.[1]?.root, true);

  togglePcRailPopover(panel);
  syncPcClassicRail(panel, { desktop: true, classic: false, companion: false });
  assert.equal(pop.classList.contains('is-open'), false);

  assert.ok(doc.listenerCount('click') > 0 && doc.listenerCount('keydown') > 0);
  closePcRailPopover(panel, true);
  store.dispose();
  assert.equal(doc.listenerCount('click'), 0);
  assert.equal(doc.listenerCount('keydown'), 0);
  assert.equal(panel.classList.contains('fx-pc-settings-split'), false);
  assert.ok(compBtn);
});

test('4. 统一 44px 顶栏融合、设置返回真值表与外观模式分段双向同步', (t) => {
  const { doc, panel, backBtn } = buildMockPanel(t);
  panel.classList.remove('fx-pc-classic');
  Object.assign(panel.dataset, { desktopHome: 'ios', homeMode: 'ios' });
  panel.classList.add('fx-pc-settings-split');
  ensureTerminalRoutesRegistered();
  navigateTo('me:main');
  navigateTo('overlay:set-general');
  assert.equal(resolvePcEscapeAction(panel), 'home');
  assert.equal(shouldShowHeaderBack({ id: 'overlay:set-general', overlayKey: 'set-general' }, { desktop: true, classic: false }), true);
  assert.equal(shouldShowHeaderBack({ id: 'overlay:set-general', overlayKey: 'set-general' }, { desktop: true, classic: true }), false);

  // syncPcUnifiedBar 将 #fx-back-btn / .fx-header-center / .fx-header-right 融进统一 44px 顶栏并可逆向还原
  const tb = panel.querySelector('#fx-pc-titlebar');
  const [winL, winR, hdrMain, hdrL, hdrC, hdrR] = [
    makeEl('div', { id: 'fx-pc-win-left', ownerDocument: doc }), makeEl('div', { id: 'fx-pc-win-right', ownerDocument: doc }),
    makeEl('div', { className: 'fx-header-main', ownerDocument: doc }), makeEl('div', { className: 'fx-header-left', ownerDocument: doc }),
    makeEl('div', { className: 'fx-header-center', ownerDocument: doc }), makeEl('div', { className: 'fx-header-right', ownerDocument: doc }),
  ];
  tb.appendChild(winL); tb.appendChild(winR); hdrL.appendChild(backBtn); hdrMain.appendChild(hdrL); hdrMain.appendChild(hdrC); hdrMain.appendChild(hdrR); panel.appendChild(hdrMain);
  assert.equal(syncPcUnifiedBar(panel, true), true);
  assert.equal(panel.classList.contains('fx-pc-unified-bar'), true);
  assert.equal(backBtn.parentNode, winL); assert.equal(hdrC.parentNode, tb); assert.equal(hdrR.parentNode, winR);
  assert.equal(syncPcUnifiedBar(panel, false), false);
  assert.equal(panel.classList.contains('fx-pc-unified-bar'), false);
  assert.equal(backBtn.parentNode, hdrL); assert.equal(hdrC.parentNode, hdrMain); assert.equal(hdrR.parentNode, hdrMain);

  // applyUnifiedTheme 同步 #fx-theme-seg（浅色/深色）与 #fx-theme-switch
  const [sw, seg] = [makeEl('input', { id: 'fx-theme-switch', ownerDocument: doc }), makeEl('div', { id: 'fx-theme-seg', ownerDocument: doc })];
  const [bL, bD] = ['light', 'dark'].map((v) => makeEl('button', { attrs: { 'data-action': 'fx-theme-mode', 'data-val': v }, ownerDocument: doc }));
  seg.appendChild(bL); seg.appendChild(bD); panel.appendChild(sw); panel.appendChild(seg);
  const mkJq = (els) => ({
    prop(k, v) { els.forEach((e) => { e[k] = v; }); return this; },
    attr(k, v) { if (v === undefined) return els[0]?.getAttribute(k) ?? null; els.forEach((e) => e.setAttribute(k, v)); return this; },
    toggleClass(c, f) { els.forEach((e) => e.classList.toggle(c, f)); return this; },
    removeClass(c) { els.forEach((e) => c.split(/\s+/).forEach((k) => e.classList.remove(k))); return this; },
    each(fn) { els.forEach((e, i) => fn.call(e, i, e)); return this; },
  });
  globalThis.window.$ = (sel) => (typeof sel === 'string'
    ? mkJq(sel === '#fx-theme-switch' ? [sw] : sel.includes('#fx-theme-seg') ? [bL, bD] : sel.includes('#fx-main-panel') ? [panel] : [])
    : mkJq([sel]));
  applyUnifiedTheme('dark', false);
  assert.deepEqual([sw.checked, bD.classList.contains('on'), bD.getAttribute('aria-pressed'), bL.classList.contains('on')], [true, true, 'true', false]);
  applyUnifiedTheme('light', false);
  assert.deepEqual([sw.checked, bL.classList.contains('on'), bL.getAttribute('aria-pressed'), bD.classList.contains('on')], [false, true, 'true', false]);
  delete globalThis.window.$;
});

test('5. #fx-view-settings 与 #fx-view-me 物理拆分、无残留入口、KPI 余额无截断与扩展档案默认折叠', (t) => {
  const panelHtml = fs.readFileSync(path.join(ROOT, 'packages/terminal/ui/templates/panel.html'), 'utf8');
  const meStart = panelHtml.indexOf('<div class="fx-view" id="fx-view-me"');
  const setStart = panelHtml.indexOf('<div class="fx-view" id="fx-view-settings"');
  const featStart = panelHtml.indexOf('<div class="fx-view" id="fx-view-set-features"');
  assert.ok(meStart > 0 && setStart > meStart && featStart > setStart, 'panel.html must split #fx-view-me and #fx-view-settings');

  const meSlice = panelHtml.slice(meStart, setStart);
  const setSlice = panelHtml.slice(setStart, featStart);

  assert.match(meSlice, /id="fx-view-me"[^>]*data-swipe-back="1"/);
  assert.match(meSlice, /class="fx-me-profile"/);
  for (const forbidden of [/fx-phone-tools/, /fx-phone-about/, /fx-phone-oracle/, /fx-ios-profile/, /fx-me-theme-row/]) {
    assert.doesNotMatch(meSlice, forbidden, `#fx-view-me must not contain ${forbidden}`);
  }

  for (const required of [
    /id="fx-settings-profile-card"/, /id="fx-set-av-img"/, /id="fx-set-av-fb"/, /id="fx-set-name"/, /id="fx-set-sig"/,
    /id="fx-settings-quick-group"/, /id="fx-settings-open-wallet"/, /id="fx-settings-wallet-bal"/,
    /id="fx-me-theme-row"/, /id="fx-theme-switch"/, /id="fx-me-open-general"/, /id="fx-api-btn"/,
    /id="fx-me-open-features"/, /id="fx-me-open-about"/, /id="fx-me-about-ver"/,
  ]) {
    assert.match(setSlice, required, `#fx-view-settings must contain ${required}`);
  }
  for (const forbidden of [/fx-phone-oracle/, /fx-ios-profile/, /fx-me-kpi-strip/, /fx-me-dossier/]) {
    assert.doesNotMatch(setSlice, forbidden, `#fx-view-settings must not contain ${forbidden}`);
  }

  const { doc, panel } = buildMockPanel(t);
  globalThis.Mvu = {
    getMvuData: () => ({
      stat_data: {
        玩家: { 姓名: '夜东', 贝币: 200000, 年龄: '20', 势力归属: '黑海岸', 共鸣能力: { 衍射: {} } },
        世界: { 所在地点: '瑝珑·今州', 天气: '晴', 当前时间: '新历624年 4月6日 周日 15:20' },
      },
    }),
  };
  const origCreate = doc.createElement;
  doc.createElement = (tag) => {
    const el = origCreate(tag);
    const origSetHtml = Object.getOwnPropertyDescriptor(el, 'innerHTML').set;
    Object.defineProperty(el, 'innerHTML', {
      get: () => el._innerHTML,
      set(html) {
        origSetHtml.call(el, html);
        el.children.length = 0;
        const s = String(html);
        for (const m of s.matchAll(/<span\b[^>]*\bid="([^"]+)"[^>]*>([^<]*)<\/span>/g)) {
          const sp = makeEl('span', { id: m[1], ownerDocument: doc });
          sp.textContent = m[2];
          el.appendChild(sp);
        }
        const dm = s.match(/<details\b[^>]*class="([^"]*fx-me-ext-details[^"]*)"([^>]*)>/);
        if (dm) {
          const det = makeEl('details', { className: dm[1], ownerDocument: doc });
          det.open = /\bopen\b/.test(dm[2]);
          el.appendChild(det);
        }
      },
    });
    return el;
  };

  const viewMe = makeEl('div', { id: 'fx-view-me', ownerDocument: doc });
  viewMe.appendChild(makeEl('div', { className: 'fx-me-profile', ownerDocument: doc }));
  panel.appendChild(viewMe);

  renderMeProfileDossier(viewMe);
  const kpiStrip = viewMe.querySelector('#fx-me-kpi-strip');
  const dossier = viewMe.querySelector('#fx-me-dossier');
  assert.ok(kpiStrip && dossier, 'renderMeProfileDossier should mount #fx-me-kpi-strip and #fx-me-dossier');
  assert.equal(kpiStrip.querySelector('#fx-me-wallet-bal')?.textContent, '200,000');
  assert.doesNotMatch(kpiStrip.querySelector('#fx-me-wallet-bal')?.textContent || '', /贝币/);

  const firstDetails = dossier.querySelector('.fx-me-ext-details');
  assert.ok(firstDetails, 'dossier must render .fx-me-ext-details');
  assert.equal(firstDetails.open, false, '.fx-me-ext-details must be collapsed by default even when extended fields exist');

  firstDetails.open = true;
  renderMeProfileDossier(viewMe);
  assert.equal(dossier.querySelector('.fx-me-ext-details')?.open, true, '.fx-me-ext-details should preserve open state across live re-renders');
});
