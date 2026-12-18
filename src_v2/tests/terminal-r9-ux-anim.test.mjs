import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

registerHooks({
  load(url, context, nextLoad) {
    if (url.endsWith('.html')) {
      return { format: 'module', shortCircuit: true, source: `export default ${JSON.stringify(fs.readFileSync(fileURLToPath(url), 'utf8'))};` };
    }
    return nextLoad(url, context);
  },
});

const { DisposableStore } = await import('../shared/utils/dom.js');
const { uiState } = await import('../packages/terminal/core/state.js');
const {
  VIEW_ANIM_CLASS_LIST,
  playHomeModeTransition,
  stripStalePanelAnimations,
} = await import('../packages/terminal/ui/kit/anim-cleanup.js');
const {
  syncPcInfoDrawer,
  bindPcInfoDrawer,
  PC_DRAWER_LS_GROUP,
} = await import('../packages/terminal/ui/shell/pc-chat-info-drawer.js');
const { applyMomentsSearchFilter } = await import('../packages/terminal/ui/moments-compose-ui.js');
const { applyMomentsPcFilter, resetMomentsPcFilter } = await import('../packages/terminal/ui/pc-moments-desktop.js');
const { renderCgTab } = await import('../packages/terminal/ui/cg-tab-ui.js');
const { cgState } = await import('../packages/terminal/core/cg-store.js');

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
  let blurCount = 0;
  const node = {
    tagName: tag.toUpperCase(),
    id,
    classList: makeClassList(className),
    dataset: {},
    style: {},
    children: [],
    parentNode: null,
    parentElement: null,
    hidden: false,
    inert: false,
    innerHTML: '',
    textContent: '',
    clientWidth: 0,
    offsetWidth: 100,
    get blurCount() { return blurCount; },
    blur() { blurCount += 1; },
    get className() { return this.classList.toString(); },
    set className(v) { this.classList = makeClassList(v); },
    getAttribute(k) { return k === 'id' ? this.id : (attrMap.has(k) ? attrMap.get(k) : null); },
    setAttribute(k, v) { if (k === 'id') this.id = String(v); else attrMap.set(k, String(v)); },
    appendChild(c) {
      if (!c) return c;
      c.parentNode = this;
      c.parentElement = this;
      this.children.push(c);
      return c;
    },
    remove() {
      if (!this.parentNode) return;
      this.parentNode.children = this.parentNode.children.filter((x) => x !== this);
      this.parentNode = null;
      this.parentElement = null;
    },
    after(s) {
      if (!this.parentNode || !s) return;
      const idx = this.parentNode.children.indexOf(this);
      s.parentNode = this.parentNode;
      s.parentElement = this.parentNode;
      this.parentNode.children.splice(idx + 1, 0, s);
    },
    before(s) {
      if (!this.parentNode || !s) return;
      const idx = this.parentNode.children.indexOf(this);
      s.parentNode = this.parentNode;
      s.parentElement = this.parentNode;
      this.parentNode.children.splice(Math.max(0, idx), 0, s);
    },
    contains(other) {
      for (let cur = other; cur; cur = cur.parentNode) if (cur === this) return true;
      return false;
    },
    matches(sel) {
      return String(sel).split(',').some((raw) => {
        const s = raw.trim();
        if (!s) return false;
        let rest = s;
        const idM = rest.match(/#([\w-]+)/);
        if (idM) {
          if (this.id !== idM[1]) return false;
          rest = rest.replace(idM[0], '');
        }
        for (const attrM of rest.matchAll(/\[([^=\]]+)(?:="([^"]*)")?\]/g)) {
          const val = this.getAttribute(attrM[1]);
          if (attrM[2] !== undefined ? val !== attrM[2] : val === null) return false;
          rest = rest.replace(attrM[0], '');
        }
        for (const clsM of rest.matchAll(/\.([\w-]+)/g)) {
          if (!this.classList.contains(clsM[1])) return false;
        }
        return true;
      });
    },
    closest(sel) {
      for (let cur = this; cur; cur = cur.parentNode) if (cur.matches?.(sel)) return cur;
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (root) => {
        for (const ch of root.children) {
          if (ch.matches?.(sel)) out.push(ch);
          walk(ch);
        }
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
    dispatch(type, ev = {}) {
      const payload = { type, target: this, stopPropagation() {}, ...ev };
      for (const fn of [...(listeners.get(type) || [])]) fn(payload);
    },
  };
  return node;
}

test('1. Item 1: PC modal height expansion, group-name input styling, and icon scaling', () => {
  const pcModals = readSrc('packages/terminal/ui/styles/pc-modals-dialogs.css');
  const profCss = readSrc('packages/terminal/ui/styles/contact-profile.css');

  assert.match(pcModals, /#fx-main-panel\.fx-pc-wide \.fx-modal\s*\{\s*padding:\s*12px 20px;/);
  assert.match(pcModals, /max-height:\s*min\(var\(--fx-dlg-mh,\s*92%\),\s*calc\(100% - 8px\),\s*780px\);/);
  assert.match(pcModals, /:is\(#fx-group-modal,\s*#fx-group-mgr-modal\)\s*\{\s*--fx-dlg-w:\s*472px;\s*--fx-dlg-mh:\s*94%;/);
  assert.match(pcModals, /#fx-main-panel\.fx-pc-wide #fx-quick-invite-modal\s*\{\s*--fx-dlg-w:\s*420px;\s*--fx-dlg-mh:\s*90%;/);
  assert.match(pcModals, /#fx-main-panel\.fx-pc-wide \.fx-sheet-mask\s*\{[\s\S]*?padding:\s*12px 20px;/);
  assert.match(pcModals, /max-height:\s*min\(var\(--fx-sheet-mh,\s*90%\),\s*calc\(100% - 8px\),\s*780px\);/);
  assert.match(pcModals, /max-height:\s*min\(var\(--fx-pc-dlg-mh,\s*92%\),\s*calc\(100% - 20px\),\s*780px\);/);
  assert.match(pcModals, /#fx-main-panel\.fx-pc-wide \.fx-qi-list\s*\{\s*max-height:\s*min\(500px,\s*68dvh\);/);
  assert.match(pcModals, /#fx-main-panel\.fx-pc-wide \.fx-pay-target-picker \.fx-set-list\s*\{\s*max-height:\s*min\(320px,\s*46dvh\);/);
  assert.match(pcModals, /#fx-main-panel\.fx-pc-wide \.fx-pay-members-grid\s*\{\s*max-height:\s*min\(220px,\s*34dvh\);/);
  assert.match(pcModals, /\.fx-pc-dlg-close svg\s*\{[^}]*--fx-icon-scale/);
  assert.match(pcModals, /\.fx-ppop-ico svg\s*\{[^}]*--fx-icon-scale/);

  assert.match(profCss, /#fx-main-panel :is\(input,\s*textarea\)\.fx-prof-sig-input\s*\{/);
  assert.match(profCss, /#fx-main-panel :is\(input,\s*textarea\)\.fx-prof-sig-input:focus\s*\{/);
  assert.match(profCss, /\.fx-grm-name-row\s*\{\s*display:\s*flex;\s*align-items:\s*stretch;\s*gap:\s*8px;/);
  assert.match(profCss, /\.fx-grm-name-row \.fx-prof-sig-input\s*\{[^}]*min-height:\s*36px;/);
  assert.match(profCss, /#fx-main-panel button\.fx-grm-save-btn\s*\{[^}]*min-height:\s*36px;/);
  assert.match(profCss, /\.fx-prof-close svg\s*\{[^}]*--fx-icon-scale/);
  assert.match(profCss, /\.fx-member-search-ico\s*\{[^}]*--fx-icon-scale/);
  assert.match(profCss, /\.fx-member-search-clear\s*\{[^}]*--fx-icon-scale/);
});

test('2. Item 2: Group member row eliminates sticky :focus-within residue and blurs on click', () => {
  const inspectorCss = readSrc('packages/terminal/ui/styles/pc-chat-inspector.css');
  const drawerJs = readSrc('packages/terminal/ui/shell/pc-chat-info-drawer.js');

  assert.equal(inspectorCss.includes(':focus-within'), false, 'pc-chat-inspector.css must not use :focus-within');
  assert.equal((inspectorCss.match(/\.fx-pcd-m\.is-member:is\(:hover,\s*:has\(:focus-visible\)\)/g) || []).length, 3);
  assert.match(inspectorCss, /grid-template-rows:\s*auto minmax\(0,\s*1fr\) auto;/);
  assert.match(inspectorCss, /\.fx-pcd-qbtn svg\s*\{[^}]*--fx-icon-scale/);
  assert.match(inspectorCss, /\.fx-pcd-invite-btn svg\s*\{[^}]*--fx-icon-scale/);
  assert.match(inspectorCss, /\.fx-pcd-kick svg\s*\{[^}]*--fx-icon-scale/);
  assert.match(inspectorCss, /\.fx-member-search-box svg\s*\{[^}]*--fx-icon-scale/);

  assert.match(drawerJs, /kickBtn\.blur\?\.\(\);/);
  assert.match(drawerJs, /mBtn\.blur\?\.\(\);/);
  assert.match(drawerJs, /onClose:\s*\(\)\s*=>\s*\{\s*mBtn\.blur\?\.\(\);\s*refreshDrawer\(\);\s*\}/);

  const prevDoc = globalThis.document;
  const doc = { createElement: (t) => makeNode(t) };
  globalThis.document = doc;
  const panel = makeNode('div', { id: 'fx-main-panel', className: 'fx-desktop fx-split fx-in-chat' });
  panel.ownerDocument = doc;
  panel.clientWidth = 1040;
  const pages = makeNode('div', { className: 'fx-thread-pages' });
  const chat = makeNode('div', { id: 'fx-view-chat', className: 'fx-view active' });
  const hdrRight = makeNode('div', { className: 'fx-header-right' });
  const kickBtn = makeNode('button', { attrs: { 'data-drawer-kick': 'char_a' } });
  const memberBtn = makeNode('button', { attrs: { 'data-drawer-member': 'char_b' } });
  pages.appendChild(chat);
  panel.appendChild(hdrRight);
  panel.appendChild(pages);
  panel.appendChild(kickBtn);
  panel.appendChild(memberBtn);

  const prevChar = uiState.currentChatChar;
  uiState.currentChatChar = '';
  const store = new DisposableStore();
  try {
    bindPcInfoDrawer(store, panel);
    panel.dispatch('click', { target: kickBtn });
    assert.equal(kickBtn.blurCount, 1, 'clicking [data-drawer-kick] must blur the button');
    panel.dispatch('click', { target: memberBtn });
    assert.equal(memberBtn.blurCount, 1, 'clicking [data-drawer-member] must blur the button');
  } finally {
    store.dispose();
    uiState.currentChatChar = prevChar;
    if (prevDoc !== undefined) globalThis.document = prevDoc;
    else delete globalThis.document;
  }
});

test('3. Item 3A & 3B opacity: PC wide forum zero tearing/seam + harmonized empty-crest opacity', () => {
  const frmDetCss = readSrc('packages/terminal/ui/styles/forum-detail.css');
  const frmCss = readSrc('packages/terminal/ui/styles/forum.css');
  const glassCss = readSrc('packages/terminal/ui/styles/translucent-glass.css');
  const desktopCss = readSrc('packages/terminal/ui/styles/desktop-chat.css');

  const wideDet = frmDetCss.slice(frmDetCss.indexOf('#fx-main-panel.fx-pc-wide'));
  assert.match(wideDet, /#fx-frm-detail-screen\s*\{[^}]*transform:\s*none !important;[^}]*transition:\s*none !important;/);
  const wideFrm = frmCss.slice(frmCss.indexOf('#fx-main-panel.fx-pc-wide'));
  assert.match(wideFrm, /#fx-frm-list-screen\s*\{[^}]*transition:\s*none !important;/);

  assert.match(
    glassCss,
    /#fx-main-panel\.fx-is-translucent\.fx-pc-wide\s*:is\(#fx-frm-list-screen,\s*#fx-frm-search-bar,\s*#fx-frm-detail-screen\)\s*\{\s*background:\s*transparent;\s*\}/,
  );
  assert.match(desktopCss, /\.fx-thread-empty-mark\s*\{[^}]*opacity:\s*0\.18;/);
  assert.match(frmDetCss, /\.fx-frm-pc-crest\s*\{[^}]*opacity:\s*0\.18;/);

  assert.match(frmCss, /\.fx-frm-notif-pill i:last-child\s*\{[^}]*--fx-icon-scale/);
  assert.match(frmCss, /\.fx-frm-dock-ico\s*\{[^}]*--fx-icon-scale/);
  assert.match(frmDetCss, /\.fx-frm-emoji-btn\s*\{[^}]*--fx-icon-scale/);
  assert.match(frmDetCss, /\.fx-frm-persona-auto-left i\s*\{[^}]*--fx-icon-scale/);
  assert.match(frmDetCss, /\.fx-frm-ref-chip-ico\s*\{[^}]*--fx-icon-scale/);
});

test('4. Item 4: Asymmetric solid/hollow sidebar icons, smooth left & right drawer transitions, and drawer.inert', () => {
  const panelHtml = readSrc('packages/terminal/ui/templates/panel.html');
  const drawerJs = readSrc('packages/terminal/ui/shell/pc-chat-info-drawer.js');
  const profCss = readSrc('packages/terminal/ui/styles/contact-profile.css');
  const desktopCss = readSrc('packages/terminal/ui/styles/desktop-chat.css');
  const listCss = readSrc('packages/terminal/ui/styles/contact-list.css');

  assert.match(panelHtml, /id="fx-pc-list-expand"[\s\S]*?class="fx-sb-ico fx-sb-ico-left"[\s\S]*?class="fx-sb-fill"[\s\S]*?d="M9 4v16"/);
  assert.match(panelHtml, /id="fx-pc-list-toggle"[\s\S]*?class="fx-sb-ico fx-sb-ico-left"[\s\S]*?class="fx-sb-fill"[\s\S]*?d="M9 4v16"/);
  assert.match(drawerJs, /class="fx-sb-ico fx-sb-ico-right"[\s\S]*?class="fx-sb-fill"[\s\S]*?d="M15 4v16"/);

  assert.match(profCss, /\.fx-sb-ico \.fx-sb-fill\s*\{\s*fill-opacity:\s*0;\s*transition:\s*fill-opacity 180ms ease;\s*\}/);
  assert.match(profCss, /#fx-main-panel\.fx-split:where\(\.fx-pc-drawer-ready\.fx-in-chat\) \.fx-thread-pages\s*\{[^}]*0px;/);
  assert.match(profCss, /#fx-main-panel\.fx-split:where\(\.fx-pc-drawer-ready\.fx-in-chat\) \.fx-thread-pages\.fx-list-collapsed\s*\{[^}]*72px minmax\(420px, 1fr\) 0px;/);
  assert.match(profCss, /\.fx-pcd-body\s*\{[^}]*min-width:\s*220px;/);
  assert.match(profCss, /@media \(prefers-reduced-motion: reduce\)\s*\{[\s\S]*?\.fx-sb-ico \.fx-sb-fill,\s*#fx-pc-info-drawer,\s*\.fx-pcd-body/);

  assert.match(desktopCss, /grid-template-columns:\s*clamp\(216px,\s*var\(--fx-left,\s*256px\),\s*340px\) minmax\(440px,\s*1fr\);/);
  assert.match(desktopCss, /\.fx-pc-win-btn svg\s*\{[^}]*--fx-icon-scale/);
  assert.match(desktopCss, /\.fx-rail-btn svg\s*\{[^}]*--fx-icon-scale/);

  assert.match(listCss, /#fx-main-panel\.fx-split #fx-list-search-bar \.fx-top-search-inner\s*\{[^}]*transition:/);
  assert.match(listCss, /#fx-main-panel\.fx-split \.fx-ci-body\s*\{[^}]*transition:/);
  assert.match(listCss, /\.fx-col-resizing :is\(#fx-list-search-bar, \.fx-top-search-inner, \.fx-contact-item, \.fx-ci-body, \.fx-ci-avatar-wrap, \.fx-avatar-list\)\s*\{\s*transition:\s*none !important;\s*\}/);
  assert.match(listCss, /\.fx-ci-state-ico\s*\{[^}]*--fx-icon-scale/);

  // Runtime check: syncPcInfoDrawer toggles drawer.inert & aria-hidden cleanly
  const prevDoc = globalThis.document;
  const prevLs = globalThis.localStorage;
  const lsMap = new Map([[PC_DRAWER_LS_GROUP, '1']]);
  globalThis.localStorage = {
    getItem: (k) => (lsMap.has(k) ? lsMap.get(k) : null),
    setItem: (k, v) => lsMap.set(k, String(v)),
  };
  const doc = { createElement: (t) => makeNode(t) };
  globalThis.document = doc;
  const panel = makeNode('div', { id: 'fx-main-panel', className: 'fx-desktop fx-split fx-in-chat' });
  panel.ownerDocument = doc;
  panel.clientWidth = 1040;
  const pages = makeNode('div', { className: 'fx-thread-pages' });
  const chat = makeNode('div', { id: 'fx-view-chat', className: 'fx-view active' });
  const hdrRight = makeNode('div', { className: 'fx-header-right' });
  pages.appendChild(chat);
  panel.appendChild(hdrRight);
  panel.appendChild(pages);
  const prevChar = uiState.currentChatChar;
  uiState.currentChatChar = 'group_test';
  try {
    assert.equal(syncPcInfoDrawer(panel, true), true);
    const drawer = pages.querySelector('#fx-pc-info-drawer');
    assert.ok(drawer);
    assert.equal(drawer.inert, false);
    assert.equal(drawer.getAttribute('aria-hidden'), 'false');

    lsMap.set(PC_DRAWER_LS_GROUP, '0');
    assert.equal(syncPcInfoDrawer(panel, true), false);
    assert.equal(drawer.inert, true);
    assert.equal(drawer.getAttribute('aria-hidden'), 'true');
  } finally {
    uiState.currentChatChar = prevChar;
    if (prevDoc !== undefined) globalThis.document = prevDoc;
    else delete globalThis.document;
    if (prevLs !== undefined) globalThis.localStorage = prevLs;
    else delete globalThis.localStorage;
  }
});

test('5. Item 5: Home <-> Classic single-phase layout transition, cleanup, and no-op guard', () => {
  for (const cls of ['fx-home-to-classic', 'fx-classic-to-home', 'fx-rail-slide-in', 'fx-tabs-slide-in']) {
    assert.ok(VIEW_ANIM_CLASS_LIST.includes(cls), `VIEW_ANIM_CLASS_LIST must include ${cls}`);
  }

  const panel = makeNode('div', { id: 'fx-main-panel', className: 'fx-desktop fx-pc-classic' });
  const viewList = makeNode('div', { id: 'fx-view-list', className: 'fx-view active' });
  const viewHome = makeNode('div', { id: 'fx-view-home', className: 'fx-view' });
  const rail = makeNode('nav', { id: 'fx-pc-rail' });
  const tabs = makeNode('div', { id: 'fx-bottom-tabs' });
  panel.appendChild(viewList);
  panel.appendChild(viewHome);
  panel.appendChild(rail);
  panel.appendChild(tabs);

  // PC home -> classic: arms fx-home-to-classic on active view + fx-rail-slide-in on #fx-pc-rail
  playHomeModeTransition(panel, { toMode: 'classic', leftHome: true, desktop: true });
  assert.equal(viewList.classList.contains('fx-home-to-classic'), true);
  assert.equal(rail.classList.contains('fx-rail-slide-in'), true);
  assert.equal(tabs.classList.contains('fx-tabs-slide-in'), false);

  // animationend cleans up cleanly
  viewList.dispatch('animationend', { target: viewList });
  assert.equal(viewList.classList.contains('fx-home-to-classic'), false);

  // stripStalePanelAnimations strips #fx-pc-rail & #fx-bottom-tabs classes
  stripStalePanelAnimations(panel);
  assert.equal(rail.classList.contains('fx-rail-slide-in'), false);

  // Mobile home -> classic: arms fx-tabs-slide-in on #fx-bottom-tabs
  playHomeModeTransition(panel, { toMode: 'classic', leftHome: true, desktop: false });
  assert.equal(viewList.classList.contains('fx-home-to-classic'), true);
  assert.equal(tabs.classList.contains('fx-tabs-slide-in'), true);
  stripStalePanelAnimations(panel);
  assert.equal(tabs.classList.contains('fx-tabs-slide-in'), false);

  // Classic -> Phone Home: arms fx-classic-to-home on #fx-view-home.active
  viewList.classList.remove('active');
  viewHome.classList.add('active');
  playHomeModeTransition(panel, { toMode: 'ios', leftHome: false, desktop: true });
  assert.equal(viewHome.classList.contains('fx-classic-to-home'), true);
  stripStalePanelAnimations(panel);
  assert.equal(viewHome.classList.contains('fx-classic-to-home'), false);

  const wiringJs = readSrc('packages/terminal/ui/shell/pc-shell-wiring.js');
  const motionCss = readSrc('packages/terminal/ui/styles/motion.css');
  assert.match(wiringJs, /const prevMode = resolveIsClassicMode\(panelEl, desktop\) \? 'classic' : 'ios';\s*if \(prevMode === norm\) return;/);
  const onModeBlock = wiringJs.slice(wiringJs.indexOf('const onModeChanged'), wiringJs.indexOf('const onHomeModeChanged'));
  assert.equal(onModeBlock.includes('playHomeModeTransition'), false, 'window-mode switch must NEVER trigger playHomeModeTransition');
  const onHomeBlock = wiringJs.slice(wiringJs.indexOf('const onHomeModeChanged'), wiringJs.indexOf('const switchHomeMode'));
  assert.equal(onHomeBlock.includes('playHomeModeTransition'), true, 'onHomeModeChanged must invoke playHomeModeTransition');

  for (const kf of ['@keyframes fxHomeToClassic', '@keyframes fxClassicToHome', '@keyframes fxRailSlideIn', '@keyframes fxTabsSlideIn']) {
    assert.ok(motionCss.includes(kf), `motion.css must define ${kf}`);
  }
  const rmBlock = motionCss.slice(motionCss.indexOf('@media (prefers-reduced-motion: reduce)'));
  assert.match(rmBlock, /#fx-pc-rail,\s*#fx-bottom-tabs/);
});

test('6. Engineering Guardrails: strict line caps and zero inline event handlers across all 13 owned files', () => {
  const caps = [
    ['packages/terminal/ui/styles/pc-modals-dialogs.css', 400],
    ['packages/terminal/ui/styles/contact-profile.css', 380],
    ['packages/terminal/ui/styles/pc-chat-inspector.css', 350],
    ['packages/terminal/ui/shell/pc-chat-info-drawer.js', 260],
    ['packages/terminal/ui/styles/desktop-chat.css', 400],
    ['packages/terminal/ui/styles/contact-list.css', 500],
    ['packages/terminal/ui/templates/panel.html', 400],
    ['packages/terminal/ui/styles/forum-detail.css', 395],
    ['packages/terminal/ui/styles/forum.css', 360],
    ['packages/terminal/ui/styles/translucent-glass.css', 350],
    ['packages/terminal/ui/kit/anim-cleanup.js', 400],
    ['packages/terminal/ui/shell/pc-shell-wiring.js', 400],
    ['packages/terminal/ui/styles/motion.css', 400],
    ['packages/terminal/ui/cg-tab-ui.js', 400],
    ['packages/terminal/ui/pc-moments-desktop.js', 180],
    ['packages/terminal/ui/moments-compose-ui.js', 400],
    ['packages/terminal/ui/styles/moments.css', 395],
  ];
  const inlineEvtRe = /\bon(?:click|change|input|submit|keydown|keyup|mouseover|mouseout|mousedown|mouseup|focus|blur|dblclick)\s*=/i;
  for (const [rel, cap] of caps) {
    const text = readSrc(rel);
    const lines = text.split(/\r?\n/).length;
    assert.ok(lines <= cap, `${rel} is ${lines}L (cap ${cap}L)`);
    if (rel.endsWith('.js') || rel.endsWith('.html')) {
      assert.equal(inlineEvtRe.test(text), false, `${rel} must have zero inline event handlers`);
    }
  }
});

test('7. Round 9 Lane A polish: Moments/CG search-miss empty states, Forum atmo fade, Radio crest, drawer 0px border, PC SVG & 20px sizing', (t) => {
  // 7A. P1-1 Moments search-miss empty state (Mobile jQuery + PC desktop filter)
  const [prevWin, prevDoc, prevJq, prevTh] = [globalThis.window, globalThis.document, globalThis.$, globalThis.TavernHelper];
  const [prevMap, prevChars, prevCurChar, prevCurForm, prevQuery] = [cgState.cgMap, cgState.characters, cgState.curChar, cgState.curForm, cgState.searchQuery];
  t.after(() => {
    resetMomentsPcFilter();
    cgState.cgMap = prevMap; cgState.characters = prevChars; cgState.curChar = prevCurChar; cgState.curForm = prevCurForm; cgState.searchQuery = prevQuery;
    if (prevWin !== undefined) globalThis.window = prevWin; else delete globalThis.window;
    if (prevDoc !== undefined) globalThis.document = prevDoc; else delete globalThis.document;
    if (prevJq !== undefined) globalThis.$ = prevJq; else delete globalThis.$;
    if (prevTh !== undefined) globalThis.TavernHelper = prevTh; else delete globalThis.TavernHelper;
  });

  const posts = [{ id: 'p1', author: '今汐', text: '今州城清晨', place: '今州' }];
  globalThis.TavernHelper = { getVariables: () => ({ fx_moments: { posts } }), insertOrAssignVariables: async () => {} };

  const panel = makeNode('div', { id: 'fx-main-panel', className: 'fx-desktop' });
  panel.clientWidth = 960;
  const searchInput = makeNode('input', { id: 'fx-mom-search-input' });
  const searchClear = makeNode('span', { id: 'fx-mom-search-clear' });
  const stream = makeNode('div', { id: 'fx-mom-stream' });
  const card = makeNode('article', { className: 'fx-mom-card', attrs: { 'data-post-id': 'p1' } });
  card.textContent = '今汐 今州城清晨';
  stream.appendChild(card);
  const byId = new Map([
    ['fx-main-panel', panel], ['fx-mom-search-input', searchInput], ['fx-mom-search-clear', searchClear], ['fx-mom-stream', stream],
  ]);
  const doc = {
    body: panel,
    getElementById: (id) => byId.get(id) || null,
    createElement: (tag) => makeNode(tag),
    querySelectorAll: () => [],
  };
  const wrapJq = (els) => {
    const list = els.filter(Boolean);
    const obj = {
      length: list.length,
      val(v) { if (v === undefined) return list[0]?.value ?? ''; list.forEach((e) => { e.value = String(v); }); return obj; },
      text() { return list[0]?.textContent || ''; },
      attr(k) { return list[0]?.getAttribute?.(k) ?? undefined; },
      hasClass(c) { return list.some((e) => e.classList.contains(c)); },
      show() { list.forEach((e) => { e.style.display = ''; }); return obj; },
      toggle(f) { list.forEach((e) => { e.style.display = f ? '' : 'none'; }); return obj; },
      each(fn) { list.forEach((e, i) => fn.call(e, i, e)); return obj; },
      find(sel) { return wrapJq(list.flatMap((e) => e.querySelectorAll(sel))); },
      remove() {
        list.forEach((e) => {
          if (e.parentNode) e.parentNode.children = e.parentNode.children.filter((x) => x !== e);
          e.parentNode = null;
        });
        return obj;
      },
      append(html) {
        list.forEach((e) => {
          const box = makeNode('div', { className: 'fx-empty-state fx-mom-search-empty' });
          box.innerHTML = String(html);
          e.appendChild(box);
        });
        return obj;
      },
    };
    list.forEach((e, i) => { obj[i] = e; });
    return obj;
  };
  const $ = (sel) => {
    if (typeof sel !== 'string') return wrapJq(sel ? [sel] : []);
    const m = sel.match(/^#([A-Za-z0-9_-]+)$/);
    return wrapJq(m ? [byId.get(m[1])] : []);
  };
  globalThis.document = doc;
  globalThis.$ = $;
  globalThis.window = { document: doc, $, getComputedStyle: () => ({}), requestAnimationFrame: () => 0, cancelAnimationFrame: () => {} };

  searchInput.value = '不存在的关键词XYZ';
  applyMomentsSearchFilter();
  assert.equal(card.style.display, 'none');
  const searchEmpty1 = stream.querySelector('.fx-mom-search-empty');
  assert.ok(searchEmpty1, 'unmatched search must show .fx-mom-search-empty');
  assert.match(searchEmpty1.innerHTML, /fx-empty-mark/);
  assert.match(searchEmpty1.innerHTML, /没有匹配的动态/);

  // PC filter pass with !hasMomentsPcFilter() keeps exactly ONE .fx-mom-search-empty with crest
  resetMomentsPcFilter();
  applyMomentsPcFilter(doc, posts);
  const allSearchEmpties = stream.querySelectorAll('.fx-mom-search-empty');
  assert.equal(allSearchEmpties.length, 1);
  assert.match(allSearchEmpties[0].innerHTML, /fx-empty-mark/);
  assert.match(allSearchEmpties[0].innerHTML, /没有匹配的动态/);

  // Clearing query restores card & removes empty state immediately
  searchInput.value = '';
  applyMomentsSearchFilter();
  applyMomentsPcFilter(doc, posts);
  assert.equal(card.style.display, '');
  assert.equal(stream.querySelector('.fx-mom-search-empty'), null);
  assert.equal(stream.querySelector('.fx-mom-pc-empty'), null);

  // 7B. P2-1 CG search-miss renders ONLY ONE empty state (hides #cg-mode-panel)
  const viewCg = makeNode('div', { id: 'fx-view-cg' });
  const tabsShell = makeNode('div', { id: 'cg-char-tabs-shell' });
  const tabsEl = makeNode('div', { id: 'cg-char-tabs' });
  const expandBtn = makeNode('button', { id: 'cg-char-tabs-expand' });
  const contribEl = makeNode('div', { id: 'cg-contrib' });
  const formTabsEl = makeNode('div', { id: 'cg-form-tabs' });
  const modePanelEl = makeNode('div', { id: 'cg-mode-panel' });
  const gridEl = makeNode('div', { id: 'cg-grid' });
  for (const el of [viewCg, tabsShell, tabsEl, expandBtn, contribEl, formTabsEl, modePanelEl, gridEl]) byId.set(el.id, el);
  cgState.cgMap = { 编号上限: 2, 角色: { 今汐: { 形态: ['默认'] } }, 场景: { SFW: ['日常'], NSFW: [] } };
  cgState.characters = ['今汐'];
  cgState.curChar = '今汐';
  cgState.curForm = '默认';
  cgState.searchQuery = '不存在的角色ZZZ';

  renderCgTab();
  assert.equal(modePanelEl.innerHTML, '', '#cg-mode-panel must not render duplicate empty state');
  assert.equal(modePanelEl.style.display, 'none', '#cg-mode-panel must be hidden on search miss');
  assert.match(gridEl.innerHTML, /fx-empty-mark/);
  assert.match(gridEl.innerHTML, /没有匹配的角色/);
  assert.equal((gridEl.innerHTML.match(/class="fx-empty-mark"/g) || []).length, 1);

  cgState.searchQuery = '';
  renderCgTab();
  assert.equal(modePanelEl.style.display, '', '#cg-mode-panel must restore visibility when matches return');
  assert.match(modePanelEl.innerHTML, /cg-panel-bar/);

  // 7C. P2-2 Forum atmo fade mask & P3-1 Radio empty crest opacity in translucent-glass.css
  const glassCss = readSrc('packages/terminal/ui/styles/translucent-glass.css');
  assert.match(glassCss, /#fx-main-panel\.fx-is-translucent\.fx-pc-wide #fx-frm-list-screen \.fx-frm-atmo-backdrop\s*\{[^}]*-webkit-mask-image:\s*linear-gradient\(90deg,\s*#000 0%,\s*#000 58%,\s*transparent 100%\);[^}]*mask-image:\s*linear-gradient\(90deg,\s*#000 0%,\s*#000 58%,\s*transparent 100%\);/);
  assert.match(glassCss, /#fx-main-panel\.fx-is-translucent #fx-view-radio \.empty-state \.fx-empty-mark-wrap\s*\{\s*opacity:\s*0\.24;\s*\}/);

  // 7D. P3-2 Closed drawer exact 0px border in contact-profile.css
  const profCss = readSrc('packages/terminal/ui/styles/contact-profile.css');
  assert.match(profCss, /\.fx-thread-pages #fx-pc-info-drawer\s*\{[^}]*border-left:\s*0 solid transparent;/);
  assert.match(profCss, /\.fx-thread-pages\.fx-info-drawer-open #fx-pc-info-drawer\s*\{[^}]*border-left:\s*1px solid var\(--fx-border\);/);

  // 7E. Shard 2 P2-2 Forum & Moments PC compose/refresh SVG icon scaling
  const frmCss = readSrc('packages/terminal/ui/styles/forum.css');
  const momCss = readSrc('packages/terminal/ui/styles/moments.css');
  assert.match(frmCss, /\.fx-frm-pc-compose svg,\s*\.fx-frm-pc-refresh svg\s*\{\s*width:\s*calc\(14px \* var\(--fx-icon-scale,\s*1\)\);\s*height:\s*calc\(14px \* var\(--fx-icon-scale,\s*1\)\);\s*flex-shrink:\s*0;\s*\}/);
  assert.match(momCss, /\.fx-mom-pc-compose svg,\s*\.fx-mom-pc-refresh svg\s*\{\s*width:\s*calc\(14px \* var\(--fx-icon-scale,\s*1\)\);\s*height:\s*calc\(14px \* var\(--fx-icon-scale,\s*1\)\);\s*flex-shrink:\s*0;\s*\}/);

  // 7F. Shard 2 P2-3 PC right inspector 2x3 qbtn zero-ellipsis at 20px + P3-2 composer height scaling
  const inspectorCss = readSrc('packages/terminal/ui/styles/pc-chat-inspector.css');
  assert.match(inspectorCss, /\.fx-pcd-qgrid\s*\{[^}]*gap:\s*5px;[^}]*padding:\s*8px 8px 6px;/);
  assert.match(inspectorCss, /#fx-main-panel \.fx-pcd-qbtn\s*\{[^}]*padding:\s*6px 4px;[^}]*font-size:\s*clamp\(10\.5px,\s*calc\(11\.5px \* var\(--fx-font-scale-tight,\s*1\)\),\s*13\.2px\);[^}]*gap:\s*3px;/);
  assert.match(inspectorCss, /#fx-main-panel \.fx-pcd-qbtn svg\s*\{[^}]*width:\s*clamp\(13px,\s*calc\(14px \* var\(--fx-icon-scale,\s*1\)\),\s*15\.5px\);[^}]*height:\s*clamp\(13px,\s*calc\(14px \* var\(--fx-icon-scale,\s*1\)\),\s*15\.5px\);/);
  assert.match(inspectorCss, /height:\s*var\(--fx-pc-composer-h,\s*118px\);/);
  assert.match(inspectorCss, /min-height:\s*calc\(104px \* var\(--fx-font-scale-tight,\s*1\)\);/);
});
