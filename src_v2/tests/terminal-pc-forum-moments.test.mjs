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
const { MOMENTS_PLAYER_TOKEN, getMomentsStore } = await import('../packages/terminal/core/moments-store.js');
const { registerRoute, resetRouter, navigateTo, getCurrentRoute } = await import('../packages/terminal/ui/shell/shell-router.js');
const { invokeHeaderBackOverride, resetHeader } = await import('../packages/terminal/ui/shell/shell-header.js');
const {
  isForumPcSplitActive, syncForumPcSplitState, openPostDetail, closePostDetail, getDetailPostId, resetForumDetailState,
} = await import('../packages/terminal/ui/forum-detail-ui.js');
const { applyForumHeaderChrome, markForumBackButtonClick, renderForumStageView } = await import('../packages/terminal/ui/forum-tab-helpers.js');
const {
  isMomentsPcDesktopActive, buildMomentsRecentAuthors, matchesMomentsPcFilter,
  mountMomentsPcSidebar, syncMomentsPcSidebar, applyMomentsPcFilter, hasMomentsPcFilter, resetMomentsPcFilter,
} = await import('../packages/terminal/ui/pc-moments-desktop.js');

const UI_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../packages/terminal/ui');
const readUi = (rel) => fs.readFileSync(path.join(UI_DIR, rel), 'utf8');
const PC_GUARD = '#fx-main-panel.fx-pc-wide';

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

function makeEl(id = '', { tag = 'div', classes = [], attrs = {}, clientWidth = 0 } = {}) {
  const attrMap = new Map(Object.entries(attrs));
  const listeners = new Map();
  let [innerHtml, textVal] = ['', ''];
  const el = {
    id, tagName: tag.toUpperCase(), nodeType: 1, clientWidth,
    classList: makeClassList(classes), style: { display: '' }, dataset: {}, children: [], parentNode: null, isConnected: true, clickedCount: 0,
    get className() { return this.classList.toArray().join(' '); },
    set className(v) { this.classList = makeClassList(String(v || '').split(/\s+/).filter(Boolean)); },
    get innerHTML() { return innerHtml; }, set innerHTML(v) { innerHtml = String(v ?? ''); },
    get textContent() { return textVal; }, set textContent(v) { textVal = String(v ?? ''); },
    getAttribute(k) { return attrMap.has(k) ? attrMap.get(k) : null; },
    setAttribute(k, v) { attrMap.set(k, String(v)); if (k === 'data-pc-companion') this.dataset.pcCompanion = String(v); },
    removeAttribute(k) { attrMap.delete(k); if (k === 'data-pc-companion') delete this.dataset.pcCompanion; },
    appendChild(child) { child.parentNode = this; this.children.push(child); return child; },
    insertBefore(child, ref) { child.parentNode = this; const i = this.children.indexOf(ref); if (i >= 0) this.children.splice(i, 0, child); else this.children.push(child); return child; },
    remove() { const i = this.parentNode?.children?.indexOf(this) ?? -1; if (i >= 0) this.parentNode.children.splice(i, 1); this.parentNode = null; },
    addEventListener(type, fn) { if (!listeners.has(type)) listeners.set(type, new Set()); listeners.get(type).add(fn); },
    removeEventListener(type, fn) { listeners.get(type)?.delete(fn); },
    dispatch(type, target = el) { const ev = { type, target, stopPropagation() {}, preventDefault() {} }; for (const fn of [...(listeners.get(type) || [])]) fn(ev); },
    click() { this.clickedCount += 1; this.dispatch('click', this); },
    closest(sel) {
      for (let cur = this; cur; cur = cur.parentNode) {
        if (sel.startsWith('[') && sel.endsWith(']') && cur.getAttribute?.(sel.slice(1, -1)) !== null) return cur;
        if (sel.startsWith('.') && cur.classList?.contains?.(sel.slice(1))) return cur;
      }
      return null;
    },
    querySelectorAll(sel) {
      const out = [];
      const walk = (n) => { for (const c of n.children || []) { if ((sel.startsWith('.') && c.classList?.contains?.(sel.slice(1))) || (sel.startsWith('[') && sel.endsWith(']') && c.getAttribute?.(sel.slice(1, -1)) !== null)) out.push(c); walk(c); } };
      walk(this); return out;
    },
    querySelector(sel) { return this.querySelectorAll(sel)[0] || null; },
  };
  if (attrs['data-pc-companion']) el.dataset.pcCompanion = attrs['data-pc-companion'];
  return el;
}

function makeFakeHost(elementsMap) {
  const byId = new Map(Object.entries(elementsMap));
  const doc = { getElementById: (id) => byId.get(id) || null, createElement: (tag) => makeEl('', { tag }), querySelectorAll: () => [] };
  const wrap = (arr) => {
    const list = arr.filter(Boolean);
    const obj = {
      length: list.length,
      addClass(cls) { String(cls).split(/\s+/).forEach((c) => list.forEach((e) => e.classList.add(c))); return obj; },
      removeClass(cls) { String(cls).split(/\s+/).forEach((c) => list.forEach((e) => e.classList.remove(c))); return obj; },
      toggleClass(cls, force) { list.forEach((e) => e.classList.toggle(cls, force)); return obj; },
      hasClass(cls) { return list.some((e) => e.classList.contains(cls)); },
      attr(k, v) { if (v === undefined) return list[0]?.getAttribute(k) ?? undefined; list.forEach((e) => e.setAttribute(k, v)); return obj; },
      removeAttr(k) { list.forEach((e) => e.removeAttribute(k)); return obj; },
      html(v) { if (v === undefined) return list[0]?.innerHTML || ''; list.forEach((e) => { e.innerHTML = v; }); return obj; },
      text(v) { if (v === undefined) return list[0]?.textContent || ''; list.forEach((e) => { e.textContent = String(v); }); return obj; },
      css(k, v) { list.forEach((e) => { e.style[k] = String(v); }); return obj; },
      show() { list.forEach((e) => { e.style.display = 'block'; }); return obj; },
      hide() { list.forEach((e) => { e.style.display = 'none'; }); return obj; },
      is: () => false,
      find: (sel) => wrap(sel === '.fx-frm-pc-empty' && list.some((e) => e.innerHTML.includes('fx-frm-pc-empty')) ? [makeEl()] : []),
      filter: (fn) => wrap(list.filter((e, i) => fn.call(e, i, e))),
      each(fn) { list.forEach((e, i) => fn.call(e, i, e)); return obj; },
      empty() { list.forEach((e) => { e.innerHTML = ''; }); return obj; },
      append: () => obj, remove: () => obj, trigger: () => obj,
    };
    list.forEach((e, i) => { obj[i] = e; });
    return obj;
  };
  const $ = (sel) => {
    if (typeof sel !== 'string') return wrap(sel ? [sel] : []);
    if (sel === '#fx-frm-feed .fx-frm-card') return wrap(byId.get('fx-frm-feed')?.children || []);
    if (sel.includes(',')) return wrap(sel.split(',').flatMap((s) => { const m = s.trim().match(/^#([A-Za-z0-9_-]+)$/); return m ? [byId.get(m[1])] : []; }));
    const m = sel.match(/^#([A-Za-z0-9_-]+)$/);
    return wrap(m ? [byId.get(m[1])] : []);
  };
  return { doc, $ };
}

test('Owned files obey <=400L (pc-moments-desktop <=180L), zero inline events, and plain Chinese copy', () => {
  for (const [rel, cap] of [
    ['forum-detail-ui.js', 400], ['forum-tab-ui.js', 400], ['forum-tab-helpers.js', 400], ['forum-guess-ui.js', 400],
    ['pc-moments-desktop.js', 180], ['moments-tab-ui.js', 400],
    ['styles/forum.css', 360], ['styles/forum-detail.css', 395], ['styles/moments.css', 395],
    ['styles/bounty.css', 400], ['styles/settings-tabs-extra.css', 340],
  ]) {
    const src = readUi(rel);
    const lines = src.split(/\r?\n/).length;
    assert.ok(lines <= cap, `${rel} is ${lines}L (cap ${cap}L)`);
    assert.doesNotMatch(src, /\bon(?:click|change|input|keydown|mousedown)\s*=/i, `${rel} forbids inline events`);
    assert.doesNotMatch(src, /泰缇斯终端|V2 CLOUD EDITION|无需重导卡/, `${rel} forbids chuunibyou/meta copy`);
  }
});

test('CSS wide desktop guard isolates Phone, Companion, and Free-Float while defining 2-pane geometry', () => {
  const [frmCss, frmDetCss, momCss] = ['styles/forum.css', 'styles/forum-detail.css', 'styles/moments.css'].map(readUi);
  for (const [name, css] of [['forum.css', frmCss], ['forum-detail.css', frmDetCss], ['moments.css', momCss]]) {
    assert.ok(css.includes(PC_GUARD), `${name} must use canonical PC wide guard selector`);
    assert.match(css, /@media\s*\(min-width:\s*720px\)/, `${name} must guard PC 2-pane behind >=720px`);
  }
  assert.match(frmCss, /#fx-forum-search-btn,\s*#fx-frm-hero,\s*#fx-frm-fab-stack\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(frmCss, /#fx-frm-stage\.is-hero\s+#fx-frm-grid\s*\{\s*display:\s*grid\s*!important;\s*\}/);
  assert.match(frmCss, /\.fx-frm-pc-actions\s*\{\s*display:\s*flex;/);
  const pcMomJs = readUi('pc-moments-desktop.js');
  assert.match(pcMomJs, /class="fx-mom-pc-compose"[\s\S]*?<svg[^>]*>[\s\S]*?<circle cx="12" cy="13" r="3\.3"/);
  assert.match(frmCss, /grid-template-columns:\s*clamp\(304px,\s*37%,\s*368px\)\s+minmax\(0,\s*1fr\)/);
  assert.match(frmCss, /\.fx-frm-card\.is-selected[\s\S]*?box-shadow:\s*inset\s+3px\s+0\s+0\s+#0a84ff/);
  assert.match(frmCss, /#fx-frm-list-screen\.is-receded[\s\S]*?transform:\s*none\s*!important/);
  assert.match(frmCss, /#fx-frm-hot-bar\s+\.fx-chip-bar:not\(\.is-expanded\)\s+\.fx-chip-scroll\s*\{[^}]*mask-image:\s*linear-gradient\(90deg,\s*#000\s+calc\(100%\s*-\s*26px\),\s*transparent\)/);
  assert.match(frmDetCss, /#fx-frm-detail-screen:not\(\.is-open\)\s+(?:#fx-frm-reply-dock|:is\(#fx-frm-reply-dock,\s*#fx-frm-detail-scroll\))\s*\{\s*display:\s*none;\s*\}/);
  assert.match(frmDetCss, /\.fx-frm-pc-empty\s+svg[\s\S]*?width:\s*64px;\s*height:\s*64px;\s*opacity:\s*0\.1[36]/);
  assert.match(frmDetCss, /max-width:\s*680px/);
  assert.match(frmDetCss, /120ms\s+ease-out/);
  assert.match(momCss, /\.fx-mom-pc-sidebar\s*\{\s*display:\s*none;\s*\}/);
  assert.match(momCss, /grid-template-columns:\s*236px\s+minmax\(0,\s*1fr\)/);
  assert.match(momCss, /#fx-mom-stream[\s\S]*?max-width:\s*640px/);
  assert.match(momCss, /:is\(#fx-mom-hero,\s*#fx-mom-hero-meta,\s*\.fx-mom-hero-meta,\s*#fx-mom-fab-stack\)\s*\{\s*display:\s*none\s*!important;\s*\}/);
  assert.match(momCss, /repeat\(3,\s*minmax\(0,\s*1fr\)\)/);
});

test('isForumPcSplitActive and isMomentsPcDesktopActive gate strictly on >=720px non-compact desktop', () => {
  for (const [opts, expected] of [
    [{ classes: ['fx-desktop'], clientWidth: 880 }, true],
    [{ classes: ['fx-desktop'], clientWidth: 720 }, true],
    [{ classes: ['fx-desktop'], clientWidth: 719 }, false],
    [{ classes: [], clientWidth: 880 }, false],
    [{ classes: ['fx-desktop', 'fx-phone-home'], clientWidth: 880 }, false],
    [{ classes: ['fx-desktop'], attrs: { 'data-pc-companion': 'left' }, clientWidth: 880 }, false],
    [{ classes: ['fx-desktop'], attrs: { 'data-pc-companion': 'right' }, clientWidth: 880 }, false],
    [{ classes: ['fx-desktop'], attrs: { 'data-pc-companion': 'float' }, clientWidth: 880 }, false],
  ]) {
    const panel = makeEl('fx-main-panel', opts);
    assert.equal(isForumPcSplitActive(panel), expected);
    assert.equal(isMomentsPcDesktopActive(panel), expected);
  }
});

test('Forum detail controller keeps list/FAB accessible, highlights active card, and renders 64x64 crest on PC split', () => {
  const [prevDoc, prevJq, prevTh] = [globalThis.document, globalThis.$, globalThis.TavernHelper];
  const panel = makeEl('fx-main-panel', { classes: ['fx-desktop'], clientWidth: 920 });
  const feed = makeEl('fx-frm-feed');
  const [card1, card2] = ['p1', 'p2'].map((id) => makeEl('', { tag: 'article', classes: ['fx-frm-card'], attrs: { 'data-id': id } }));
  feed.appendChild(card1); feed.appendChild(card2);
  const [listScreen, detailScreen, detailScroll, fabStack] = [
    makeEl('fx-frm-list-screen'), makeEl('fx-frm-detail-screen', { attrs: { 'aria-hidden': 'true' } }),
    makeEl('fx-frm-detail-scroll'), makeEl('fx-frm-fab-stack'),
  ];
  const host = makeFakeHost({ 'fx-main-panel': panel, 'fx-frm-feed': feed, 'fx-frm-list-screen': listScreen, 'fx-frm-detail-screen': detailScreen, 'fx-frm-detail-scroll': detailScroll, 'fx-frm-fab-stack': fabStack });
  const chatVars = { fx_forum: { posts: [{ id: 'p1', forum: 'huanglong', title: '测试贴', text: '正文内容', author: '路人甲', ip: '今州', time: '2026-01-01 12:00', likes: 1, replies: [] }] } };
  globalThis.document = host.doc; globalThis.$ = host.$;
  globalThis.TavernHelper = { getVariables: () => chatVars, insertOrAssignVariables: async () => {} };
  try {
    resetForumDetailState();
    assert.equal(syncForumPcSplitState(), true);
    assert.equal(detailScreen.getAttribute('aria-hidden'), 'false');
    assert.match(detailScroll.innerHTML, /fx-frm-pc-empty/);
    assert.match(detailScroll.innerHTML, /width="64"\s+height="64"/);
    assert.equal(detailScroll.innerHTML.replace(/<[^>]+>/g, '').trim(), '');

    // 统一板块药丸栏：activeForum='all' 时 #fx-frm-hero-dock 仍完整渲染「全部」(.is-active) + 4 个板块，零重复药丸
    const dockEl = makeEl('fx-frm-hero-dock');
    const stageHost = makeFakeHost({
      'fx-view-forum': makeEl('fx-view-forum'), 'fx-frm-stage': makeEl('fx-frm-stage'),
      'fx-frm-grid': makeEl('fx-frm-grid'), 'fx-frm-hero-dock': dockEl,
    });
    const unlockAll = { huanglong: { unlocked: true }, blackshores: { unlocked: true }, rinascita: { unlocked: true }, lahai_roi: { unlocked: true } };
    renderForumStageView(stageHost.$, unlockAll, { unreadByForum: {} }, { activeForum: 'all' }, () => {});
    assert.match(dockEl.innerHTML, /fx-frm-dock-all is-active"[^>]*data-forum="all"[^>]*><span>全部<\/span>/);
    assert.equal((dockEl.innerHTML.match(/data-frm-action="select-forum"/g) || []).length, 5, 'must render 全部 + 4 boards');
    for (const rel of ['forum-render.js', 'moments-render.js', 'bounty-tab-ui.js']) {
      assert.equal(readUi(rel).includes('右下角'), false, `${rel} must use device-neutral empty copy`);
    }

    openPostDetail('p1', false);
    assert.equal(getDetailPostId(), 'p1');
    assert.equal(card1.classList.contains('is-selected'), true);
    assert.equal(card2.classList.contains('is-selected'), false);
    assert.equal(listScreen.classList.contains('is-receded'), false);
    assert.equal(fabStack.classList.contains('is-hidden'), false);
    assert.equal(detailScreen.classList.contains('is-open'), true);

    closePostDetail();
    assert.equal(getDetailPostId(), null);
    assert.equal(card1.classList.contains('is-selected'), false);
    assert.equal(detailScreen.classList.contains('is-open'), false);
    assert.equal(detailScreen.getAttribute('aria-hidden'), 'false');
    assert.match(detailScroll.innerHTML, /fx-frm-pc-empty/);

    panel.setAttribute('data-pc-companion', 'right');
    openPostDetail('p1', false);
    assert.equal(listScreen.classList.contains('is-receded'), true);
    assert.equal(fabStack.classList.contains('is-hidden'), true);
    closePostDetail();
    assert.equal(detailScreen.getAttribute('aria-hidden'), 'true');
  } finally {
    resetForumDetailState();
    globalThis.TavernHelper = prevTh; globalThis.document = prevDoc; globalThis.$ = prevJq;
  }
});

test('applyForumHeaderChrome keeps solid desktop header on PC split; Back exits directly while Esc closes detail first', () => {
  const [prevDoc, prevJq, prevTh] = [globalThis.document, globalThis.$, globalThis.TavernHelper];
  const panel = makeEl('fx-main-panel', { classes: ['fx-desktop'], clientWidth: 920 });
  const ids = ['fx-header-title', 'fx-header-sign', 'fx-back-btn', 'fx-forum-plus-btn', 'fx-forum-search-btn', 'fx-frm-list-screen', 'fx-frm-detail-screen', 'fx-frm-detail-scroll', 'fx-frm-fab-stack'];
  const map = Object.fromEntries([['fx-main-panel', panel], ...ids.map((id) => [id, makeEl(id)])]);
  const host = makeFakeHost(map);
  const chatVars = { fx_forum: { posts: [{ id: 'p1', forum: 'huanglong', title: '测试', text: '内容', author: '甲', ip: '今州', time: '', likes: 0, replies: [] }] } };
  globalThis.document = host.doc; globalThis.$ = host.$;
  globalThis.TavernHelper = { getVariables: () => chatVars, insertOrAssignVariables: async () => {} };
  try {
    resetRouter('test');
    registerRoute('discover:main', { domId: 'fx-view-discover', kind: 'tab', rootTab: 'discover', depth: 0 });
    registerRoute('discover:forum', { domId: 'fx-view-forum', kind: 'subview', rootTab: 'discover', discoverSubView: 'forum', depth: 1 });
    navigateTo('discover:main'); navigateTo('discover:forum');
    Object.assign(uiState, { activeRootTab: 'discover', activeDiscoverSubView: 'forum', activeOverlayView: null });

    openPostDetail('p1', false);
    let backCalls = 0;
    const onBack = () => { backCalls += 1; closePostDetail(); return true; };
    applyForumHeaderChrome({ activeForum: 'all', syncForumScrollHeader: () => {}, onBack });
    assert.equal(map['fx-header-title'].textContent, '索拉论坛');
    assert.equal(panel.classList.contains('fx-forum-immersive'), false);
    assert.equal(panel.classList.contains('fx-forum-in-detail'), false);
    assert.equal(map['fx-forum-search-btn'].style.display, 'none');

    assert.equal(invokeHeaderBackOverride(), true);
    assert.equal(backCalls, 1);
    assert.equal(getDetailPostId(), null);
    assert.equal(getCurrentRoute()?.routeId, 'discover:forum');
    assert.equal(invokeHeaderBackOverride(), true);
    assert.equal(getCurrentRoute()?.routeId, 'discover:main');

    navigateTo('discover:forum');
    openPostDetail('p1', false);
    applyForumHeaderChrome({ activeForum: 'huanglong', syncForumScrollHeader: () => {}, onBack });
    assert.equal(map['fx-header-title'].textContent, '今涯论坛');
    markForumBackButtonClick();
    assert.equal(invokeHeaderBackOverride(), true);
    assert.equal(getDetailPostId(), null);
    assert.equal(getCurrentRoute()?.routeId, 'discover:main');
  } finally {
    resetForumDetailState(); resetHeader(); resetRouter('test');
    globalThis.TavernHelper = prevTh; globalThis.document = prevDoc; globalThis.$ = prevJq;
  }
});

test('PC Moments sidebar hydrates top-12 authors, delegates triggers, and filters cards without mutating store', () => {
  const posts = Array.from({ length: 15 }, (_, i) => ({
    id: `m${i}`, author: i === 0 ? MOMENTS_PLAYER_TOKEN : `char_${i}`, text: `动态 ${i}`,
    imageId: i % 3 === 0 ? `img_${i}` : '', scene: i === 2 ? '夕阳下的今州城门' : '',
  }));
  posts.push({ id: 'm_extra', author: 'char_1', text: '再发一条', imageId: '', scene: '' });

  const authors = buildMomentsRecentAuthors(posts, 12);
  assert.equal(authors.length, 12);
  assert.equal(authors[0].key, MOMENTS_PLAYER_TOKEN);
  assert.equal(authors[1].key, 'char_1');
  assert.equal(authors[1].count, 2);
  assert.equal(matchesMomentsPcFilter(posts[0], { tab: 'mine', author: '' }), true);
  assert.equal(matchesMomentsPcFilter(posts[1], { tab: 'mine', author: '' }), false);
  assert.doesNotMatch(readUi('pc-moments-desktop.js'), /含图动态/);

  const panel = makeEl('fx-main-panel', { classes: ['fx-desktop'], clientWidth: 960 });
  const [view, scroll, stream, hero, composeFab, refreshBtn] = ['fx-view-moments', 'fx-mom-scroll', 'fx-mom-stream', 'fx-mom-hero', 'fx-moments-compose-fab', 'fx-moments-refresh-btn'].map((id) => makeEl(id));
  const cards = posts.slice(0, 4).map((p) => { const c = makeEl('', { tag: 'article', classes: ['fx-mom-card'], attrs: { 'data-post-id': p.id } }); stream.appendChild(c); return c; });
  view.appendChild(scroll);
  const elMap = { 'fx-main-panel': panel, 'fx-view-moments': view, 'fx-mom-scroll': scroll, 'fx-mom-stream': stream, 'fx-mom-hero': hero, 'fx-moments-compose-fab': composeFab, 'fx-moments-refresh-btn': refreshBtn };
  const doc = {
    getElementById: (id) => elMap[id] || null,
    createElement: (tag) => {
      const proxy = new Proxy(makeEl('', { tag }), { set(t, p, v) { t[p] = v; if (p === 'id' && v) elMap[v] = proxy; return true; } });
      return proxy;
    },
  };
  const prevTh = globalThis.TavernHelper;
  const momPosts = posts.slice(0, 4);
  const snapshotIds = momPosts.map((p) => p.id);
  globalThis.TavernHelper = { getVariables: () => ({ fx_moments: { posts: momPosts } }), insertOrAssignVariables: async () => {} };
  const disposables = new DisposableStore();
  try {
    resetMomentsPcFilter();
    const sidebar = mountMomentsPcSidebar(doc, disposables);
    assert.ok(sidebar);
    assert.equal(mountMomentsPcSidebar(doc, disposables), sidebar, 'mount must be idempotent');

    const [coverBtn, compBtn, refBtn] = ['cover', 'compose', 'refresh'].map((a) => makeEl('', { tag: 'button', attrs: { 'data-mom-pc-action': a } }));
    [coverBtn, compBtn, refBtn].forEach((b) => { sidebar.appendChild(b); sidebar.dispatch('click', b); });
    assert.equal(hero.clickedCount, 1); assert.equal(composeFab.clickedCount, 1); assert.equal(refreshBtn.clickedCount, 1);

    const mineTab = makeEl('', { tag: 'button', attrs: { 'data-mom-pc-tab': 'mine' } });
    sidebar.appendChild(mineTab); sidebar.dispatch('click', mineTab);
    assert.equal(hasMomentsPcFilter(), true);
    assert.equal(cards[0].classList.contains('is-pc-filtered-out'), false);
    assert.equal(cards[1].classList.contains('is-pc-filtered-out'), true);
    assert.deepEqual(getMomentsStore().posts.map((p) => p.id), snapshotIds, 'filter must not mutate store');

    const allTab = makeEl('', { tag: 'button', attrs: { 'data-mom-pc-tab': 'all' } });
    const authorChip = makeEl('', { tag: 'button', attrs: { 'data-mom-pc-author': 'char_1' } });
    sidebar.appendChild(allTab); sidebar.appendChild(authorChip);
    sidebar.dispatch('click', allTab); sidebar.dispatch('click', authorChip);
    assert.equal(authorChip.classList.contains('is-active'), true);
    assert.equal(cards[0].classList.contains('is-pc-filtered-out'), true);
    assert.equal(cards[1].classList.contains('is-pc-filtered-out'), false);

    sidebar.dispatch('click', mineTab);
    assert.equal(authorChip.classList.contains('is-active'), false);
    assert.equal(authorChip.getAttribute('aria-pressed'), 'false');
    assert.equal(cards[0].classList.contains('is-pc-filtered-out'), false);
    assert.equal(cards[1].classList.contains('is-pc-filtered-out'), true);

    panel.setAttribute('data-pc-companion', 'float');
    applyMomentsPcFilter(doc, momPosts);
    assert.equal(cards[0].classList.contains('is-pc-filtered-out'), false);

    panel.removeAttribute('data-pc-companion');
    elMap['fx-mom-pc-name'] = makeEl('fx-mom-pc-name');
    elMap['fx-mom-pc-authors'] = makeEl('fx-mom-pc-authors');
    syncMomentsPcSidebar({ playerName: '阿漂', profile: { signature: '海风微凉' }, posts: momPosts, doc });
    assert.equal(elMap['fx-mom-pc-name'].textContent, '阿漂');
    assert.match(elMap['fx-mom-pc-authors'].innerHTML, /data-mom-pc-author="char_1"/);

    disposables.dispose();
    assert.equal(hasMomentsPcFilter(), false);
  } finally {
    globalThis.TavernHelper = prevTh;
    resetMomentsPcFilter();
  }
});

test('R5 Forum PC wide left-pane zero-jump scrollbar, sibling scrollbars, slide guard, and one-shot detail fade', () => {
  const [frmCss, frmDetCss, momCss, btyCss, setExtraCss, frmTabJs, frmHelpJs, frmGuessJs] = [
    'styles/forum.css', 'styles/forum-detail.css', 'styles/moments.css', 'styles/bounty.css',
    'styles/settings-tabs-extra.css', 'forum-tab-ui.js', 'forum-tab-helpers.js', 'forum-guess-ui.js',
  ].map(readUi);

  assert.match(frmCss, /\.fx-frm-scroll::-webkit-scrollbar-track\s*\{\s*background:\s*transparent;\s*\}/);
  const pcWideFrm = frmCss.slice(frmCss.indexOf(PC_GUARD));
  assert.match(pcWideFrm, /#fx-frm-scroll\s*\{\s*padding-top:\s*0;\s*overflow-y:\s*auto;\s*overflow-x:\s*hidden;\s*scrollbar-gutter:\s*stable;\s*\}/);
  assert.match(pcWideFrm, /#fx-frm-search-bar\s*\{[^}]*position:\s*relative;\s*flex-shrink:\s*0;[^}]*background:\s*transparent;/);
  assert.match(pcWideFrm, /#fx-frm-sheet\s*\{[^}]*flex:\s*1 0 auto;\s*min-height:\s*0;\s*overflow:\s*visible;[^}]*transition:\s*none;/);
  assert.doesNotMatch(pcWideFrm, /#fx-frm-sheet\s*\{[^}]*scrollbar-width:\s*thin/);

  assert.match(momCss, /#fx-mom-pc-sidebar::-webkit-scrollbar\s*\{\s*width:\s*4px;\s*\}/);
  assert.match(momCss, /#fx-mom-pc-sidebar::-webkit-scrollbar-track\s*\{\s*background:\s*transparent;\s*\}/);
  assert.match(btyCss, /:is\(#fx-bty-stage,\s*#fx-view-bounty\s+\.fx-bty-sheet\)::-webkit-scrollbar\s*\{\s*width:\s*4px;\s*\}/);
  assert.match(btyCss, /:is\(#fx-bty-stage,\s*#fx-view-bounty\s+\.fx-bty-sheet\)::-webkit-scrollbar-track\s*\{\s*background:\s*transparent;\s*\}/);
  assert.match(setExtraCss, /\.fx-pc-set-nav-scroll::-webkit-scrollbar-track\s*\{\s*background:\s*transparent;\s*\}/);

  assert.match(frmTabJs, /export const getForumListScroller\b/);
  assert.match(frmTabJs, /if\s*\(!pcSplit\)\s*\{[\s\S]*?sheetEl\.style\.transform\s*=\s*'translate3d\(0,\s*10px,\s*0\)'[\s\S]*?\}\s*else\s+if\s*\(sheetEl\)\s*\{[\s\S]*?sheetEl\.style\.transform\s*=\s*''/);
  assert.match(frmTabJs, /bindScrollLoadMore\(sheetScrollEl,\s*loadMoreOpts\)/);
  assert.match(frmHelpJs, /fx-frm-sheet'\)\?\.scrollTop\s*\|\|\s*doc\.getElementById\('fx-frm-scroll'\)\?\.scrollTop/);
  assert.match(frmGuessJs, /fx-frm-sheet'\)\[0\]\?\.scrollTop\s*\|\|\s*p\$\('#fx-frm-scroll'\)\[0\]\?\.scrollTop/);

  assert.doesNotMatch(frmDetCss, /#fx-frm-detail-screen\.is-open\s+#fx-frm-detail-scroll\s*\{[^}]*animation:\s*fxFrmPcFade/);
  assert.match(frmDetCss, /#fx-frm-detail-screen\.is-open\s+#fx-frm-detail-scroll\.fx-frm-detail-fade\s*\{\s*animation:\s*fxFrmPcFade\s+120ms\s+ease-out;\s*\}/);

  const [prevDoc, prevJq, prevTh] = [globalThis.document, globalThis.$, globalThis.TavernHelper];
  const panel = makeEl('fx-main-panel', { classes: ['fx-desktop'], clientWidth: 920 });
  const sheet = makeEl('fx-frm-sheet');
  sheet.style.transform = 'translate3d(0, 10px, 0)';
  sheet.style.transition = 'transform 340ms ease';
  const [listScreen, detailScreen, detailScroll, fabStack] = [
    makeEl('fx-frm-list-screen'), makeEl('fx-frm-detail-screen'), makeEl('fx-frm-detail-scroll'), makeEl('fx-frm-fab-stack'),
  ];
  const host = makeFakeHost({
    'fx-main-panel': panel, 'fx-frm-sheet': sheet, 'fx-frm-list-screen': listScreen,
    'fx-frm-detail-screen': detailScreen, 'fx-frm-detail-scroll': detailScroll, 'fx-frm-fab-stack': fabStack,
  });
  const posts = [
    { id: 'p1', forum: 'huanglong', title: '帖子一', text: '正文一', author: '甲', ip: '今州', time: '', likes: 0, replies: [] },
    { id: 'p2', forum: 'huanglong', title: '帖子二', text: '正文二', author: '乙', ip: '今州', time: '', likes: 0, replies: [] },
  ];
  globalThis.document = host.doc; globalThis.$ = host.$;
  globalThis.TavernHelper = { getVariables: () => ({ fx_forum: { posts } }), insertOrAssignVariables: async () => {} };
  try {
    resetForumDetailState();
    assert.equal(syncForumPcSplitState(), true);
    assert.equal(sheet.style.transform, '');
    assert.equal(sheet.style.transition, '');

    openPostDetail('p1', false);
    assert.equal(detailScroll.classList.contains('fx-frm-detail-fade'), true);
    detailScroll.dispatch('animationend', detailScroll);
    assert.equal(detailScroll.classList.contains('fx-frm-detail-fade'), false);

    detailScroll.scrollTop = 180;
    openPostDetail('p1', false);
    assert.equal(detailScroll.scrollTop, 180, 're-clicking active post must be a no-op');
    assert.equal(detailScroll.classList.contains('fx-frm-detail-fade'), false);

    panel.setAttribute('data-pc-companion', 'right');
    assert.equal(syncForumPcSplitState(), false);
    panel.removeAttribute('data-pc-companion');
    assert.equal(syncForumPcSplitState(), true);
    assert.equal(detailScroll.classList.contains('fx-frm-detail-fade'), false, 'window-mode toggle must not replay detail fade');

    openPostDetail('p2', false);
    assert.equal(detailScroll.classList.contains('fx-frm-detail-fade'), true, 'switching to a new post plays one-shot fade');
    closePostDetail();
    assert.equal(detailScroll.classList.contains('fx-frm-detail-fade'), false);
  } finally {
    resetForumDetailState();
    globalThis.TavernHelper = prevTh; globalThis.document = prevDoc; globalThis.$ = prevJq;
  }
});
