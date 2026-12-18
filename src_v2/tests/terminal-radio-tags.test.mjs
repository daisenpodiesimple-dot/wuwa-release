import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { DisposableStore } from '../shared/utils/dom.js';
import { createRadioSearchUI } from '../packages/terminal/ui/radio-search-ui.js';
import { bindHorizontalDragScroll as bindRadioHorizontalDragScroll } from '../packages/terminal/ui/radio-gestures.js';
import { bindHorizontalDragScroll } from '../packages/terminal/ui/kit/gestures.js';
import { bindLyricsResizeObserver } from '../packages/terminal/ui/radio-lyrics-helpers.js';

const readUi = (name) => readFile(new URL(`../packages/terminal/ui/${name}`, import.meta.url), 'utf8');

function createClassList(initial = []) {
  const set = new Set(initial);
  return {
    add: (...cls) => cls.forEach((c) => set.add(c)),
    remove: (...cls) => cls.forEach((c) => set.delete(c)),
    contains: (c) => set.has(c),
    toggle: (c, force) => {
      const next = force === undefined ? !set.has(c) : Boolean(force);
      if (next) set.add(c); else set.delete(c);
      return next;
    },
  };
}

function createEventTarget(extra = {}) {
  const listeners = new Map();
  return {
    ...extra,
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, new Set());
      listeners.get(type).add(fn);
    },
    removeEventListener(type, fn) {
      listeners.get(type)?.delete(fn);
    },
    dispatch(type, event = { type }) {
      for (const fn of [...(listeners.get(type) || [])]) fn(event);
    },
    listenerCount(type) {
      return listeners.get(type)?.size || 0;
    },
  };
}

function createMockSearchFixture({ lazyAttach = false } = {}) {
  const panel = createEventTarget({ classList: createClassList(), dataset: {} });
  let attached = !lazyAttach;
  let resizeCb = null;
  let disconnected = false;
  class MockResizeObserver {
    constructor(cb) { resizeCb = cb; }
    observe() {}
    disconnect() { disconnected = true; }
  }

  let moodRow = null;
  let moodToggle = null;
  let moodChips = null;
  let activeMoodChip = null;
  let scrollIntoViewCalls = [];
  let filterPanelRenders = 0;
  let filterPanelHtml = '';
  const buildMoodDom = (html) => {
    const isOpen = /class="search-mood-row is-open"/.test(html);
    const hasActiveMood = /id="radio-mood-tags"[^>]*>[\s\S]*?search-chip active/.test(html);
    const attrs = new Map([
      ['aria-expanded', String(isOpen)],
      ['aria-label', `${isOpen ? '收起' : '展开'}氛围标签`],
    ]);
    activeMoodChip = hasActiveMood ? { scrollIntoView: (opts) => scrollIntoViewCalls.push(opts) } : null;
    moodChips = {
      scrollWidth: 320,
      scrollLeft: 0,
      querySelector: (sel) => (sel === '.search-chip.active' ? activeMoodChip : null),
    };
    moodToggle = {
      hidden: false,
      focused: 0,
      setAttribute: (k, v) => attrs.set(k, String(v)),
      getAttribute: (k) => attrs.get(k) ?? null,
      focus: () => { moodToggle.focused += 1; },
    };
    moodRow = {
      clientWidth: 200,
      classList: createClassList(isOpen ? ['search-mood-row', 'is-open'] : ['search-mood-row']),
      querySelector: (sel) => (sel === '.search-chip-scroll' ? moodChips : (sel === '.search-mood-toggle' ? moodToggle : null)),
    };
  };

  const filterPanelEl = {
    get innerHTML() { return filterPanelHtml; },
    set innerHTML(val) {
      filterPanelHtml = val;
      filterPanelRenders += 1;
      buildMoodDom(val);
    },
    querySelector: (sel) => {
      if (sel === '.search-mood-row') return moodRow;
      if (sel === '.search-mood-toggle') return moodToggle;
      if (sel === '.search-chip-scroll') return moodChips;
      if (sel === '.search-chip-scroll .search-chip.active') return activeMoodChip;
      return null;
    },
  };

  let resultsHtml = '';
  let resultsWrites = 0;
  const resultsEl = {
    get innerHTML() { return resultsHtml; },
    set innerHTML(val) { resultsHtml = val; resultsWrites += 1; },
    insertAdjacentHTML: (_pos, val) => { resultsHtml += val; },
  };
  const searchInputEl = { value: '' };
  const searchClearBtn = { classList: createClassList() };
  const tabSearchEl = createEventTarget({ scrollTop: 0, scrollHeight: 800, clientHeight: 400 });
  const appEl = {
    ownerDocument: { defaultView: { ResizeObserver: MockResizeObserver } },
    closest: (sel) => (attached && sel === '#fx-main-panel' ? panel : null),
    querySelector: (sel) => ({
      '#tabSearch': tabSearchEl,
      '#searchInput': searchInputEl,
      '#searchClearBtn': searchClearBtn,
      '#searchFilterPanel': filterPanelEl,
      '#searchResults': resultsEl,
    }[sel] || null),
  };

  let filterCalls = 0;
  const tracks = [
    { id: 't1', title: '共鸣之声', artist: '鸣潮', vocalType: '人声', tags: ['治愈', '史诗'], region: '今州', version: '1.0' },
    { id: 't2', title: '长夜回响', artist: '鸣潮', vocalType: '纯音乐', tags: ['战斗', '史诗'], region: '黎那汐塔', version: '2.0' },
  ];
  const facets = {
    vocalTypes: [{ value: '人声', label: '人声', count: 1 }, { value: '纯音乐', label: '纯音乐', count: 1 }],
    roles: [],
    moods: [{ value: '治愈', label: '治愈', count: 1 }, { value: '战斗', label: '战斗', count: 1 }, { value: '史诗', label: '史诗', count: 2 }],
    regions: [{ value: '今州', label: '今州', count: 1 }],
    versions: [{ value: '2.0', label: 'v2.0', count: 1 }],
    characters: [],
  };
  const ui = createRadioSearchUI({
    appEl,
    audio: { getCurrentTrack: () => null, isPlaying: false },
    getCatalogState: () => ({ tracks, albums: [] }),
    catalogApi: {
      getTagFacets: () => facets,
      filterTracks: () => { filterCalls += 1; return tracks; },
    },
    favorites: { has: () => false },
    uiKit: { ICONS: { play: '', shuffle: '' }, getStarSvg: () => '' },
    coverUrl: () => '',
  });

  return {
    ui, panel, searchInputEl, resultsEl, filterPanelEl,
    attachPanel: () => { attached = true; },
    getMoodRow: () => moodRow,
    getMoodToggle: () => moodToggle,
    getMoodChips: () => moodChips,
    getScrollIntoViewCalls: () => scrollIntoViewCalls,
    getFilterPanelRenders: () => filterPanelRenders,
    getResultsWrites: () => resultsWrites,
    getFilterCalls: () => filterCalls,
    triggerResize: () => resizeCb?.(),
    isDisconnected: () => disconnected,
  };
}

test('电台搜索铺满宽度，标签按钮具备亮色对比、字号缩放、右侧淡出与焦点可访问性', async () => {
  const [libraryCss, discoveryCss, tokensCss, searchJs, gesturesJs] = await Promise.all([
    readUi('styles/radio-library.css'), readUi('styles/radio-discovery.css'),
    readUi('styles/radio-tokens.css'), readUi('radio-search-ui.js'), readUi('radio-gestures.js'),
  ]);
  assert.match(libraryCss, /\.search-bar-box\s*\{[^}]*width:\s*100%;[^}]*box-sizing:\s*border-box/);
  assert.match(libraryCss, /\.search-bar-box:focus-within\s*\{[^}]*border-color:/);
  assert.match(libraryCss, /\.search-clear-btn\s*\{[^}]*flex-shrink:\s*0/);
  assert.match(libraryCss, /\.search-input\s*\{[^}]*min-width:\s*0/);
  assert.doesNotMatch(libraryCss, /\.search-bar-box\s*\{\s*max-width:/);
  assert.match(discoveryCss, /\.search-chip-scroll\s*\{[^}]*flex:\s*1;[^}]*min-width:\s*0/);
  assert.match(discoveryCss, /\.search-mood-toggle\s*\{[^}]*width:\s*calc\(32px \* var\(--fx-font-scale-tight,\s*1\)\);[^}]*height:\s*calc\(28px \* var\(--fx-font-scale-tight,\s*1\)\);[^}]*border:\s*1px solid var\(--am-divider\);[^}]*transition:\s*background 0\.16s ease,\s*border-color 0\.16s ease,\s*color 0\.16s ease/);
  assert.match(discoveryCss, /\.search-mood-toggle:hover\s*\{[^}]*background:\s*var\(--am-hover\);[^}]*color:\s*var\(--am-text\)/);
  assert.match(discoveryCss, /\.search-mood-toggle\[aria-expanded="true"\]\s*\{[^}]*color:\s*var\(--am-accent\);[^}]*border-color:\s*rgba\(250,\s*45,\s*72,\s*0\.28\);[^}]*background:\s*var\(--am-accent-soft\)/);
  assert.match(discoveryCss, /\.search-mood-toggle::before\s*\{[^}]*border-top:\s*6px solid currentColor;[^}]*transition:\s*transform 0\.22s var\(--spring-snappy\)/);
  assert.match(discoveryCss, /\.is-open\s+\.search-chip-scroll\s*\{[^}]*flex-wrap:\s*wrap/);
  assert.match(discoveryCss, /\.search-mood-row:not\(\.is-open\):has\(\.search-mood-toggle:not\(\[hidden\]\)\)\s+\.search-chip-scroll\s*\{[^}]*padding-right:\s*18px;[^}]*mask-image:\s*linear-gradient\(to right,\s*#000 calc\(100% - 20px\),\s*transparent\)/);
  assert.match(discoveryCss, /#fx-main-panel:not\(\[data-theme="dark"\]\)\s+#fx-view-radio\s+\.search-mood-toggle:not\(\[aria-expanded="true"\]\)[\s\S]*?\.search-chip:not\(\.active\)[\s\S]*?background:\s*var\(--fx-input-field,\s*#f7f8fb\);[^}]*border-color:\s*var\(--am-border,\s*rgba\(15,\s*23,\s*42,\s*0\.12\)\)/);
  assert.match(tokensCss, /\.search-mood-toggle:focus-visible,\s*#fx-main-panel #fx-view-radio \.search-chip:focus-visible\s*\{[^}]*outline:\s*2px solid var\(--am-accent\);[^}]*outline-offset:\s*2px/);
  assert.match(searchJs, /data-action="search-toggle-moods"[^>]*aria-expanded="\$\{filterState\.moodsOpen\}"/);
  assert.match(searchJs, /moodsOpen\s*=\s*!filterState\.moodsOpen/);
  assert.match(gesturesJs, /\.search-mood-row:not\(\.is-open\) \.search-chip-scroll/);
});

test('search-toggle-moods 原地切换 .is-open 与 aria-expanded，不触发 render() 也不清空结果', () => {
  const fx = createMockSearchFixture();
  fx.searchInputEl.value = '共鸣';
  fx.ui.render();
  fx.resultsEl.insertAdjacentHTML('beforeend', '<div data-lazy-batch="2"></div>');

  const snapshotHtml = fx.resultsEl.innerHTML;
  const writesBefore = fx.getResultsWrites();
  const filterCallsBefore = fx.getFilterCalls();
  const panelRendersBefore = fx.getFilterPanelRenders();

  assert.equal(fx.ui.handleAction('search-toggle-moods'), true);
  assert.equal(fx.getMoodRow().classList.contains('is-open'), true);
  assert.equal(fx.getMoodToggle().getAttribute('aria-expanded'), 'true');
  assert.equal(fx.getMoodToggle().getAttribute('aria-label'), '收起氛围标签');
  assert.equal(fx.getResultsWrites(), writesBefore);
  assert.equal(fx.getFilterCalls(), filterCallsBefore);
  assert.equal(fx.getFilterPanelRenders(), panelRendersBefore);
  assert.equal(fx.resultsEl.innerHTML, snapshotHtml);

  assert.equal(fx.ui.handleAction('search-toggle-moods'), true);
  assert.equal(fx.getMoodRow().classList.contains('is-open'), false);
  assert.equal(fx.getMoodToggle().getAttribute('aria-expanded'), 'false');
  assert.equal(fx.getMoodToggle().getAttribute('aria-label'), '展开氛围标签');
  assert.equal(fx.getResultsWrites(), writesBefore);
  assert.equal(fx.resultsEl.innerHTML, snapshotHtml);

  // 展开后再切换其它筛选标签，filterPanel 重绘且保留 moodsOpen 展开态
  fx.ui.handleAction('search-toggle-moods');
  const facetBtn = { getAttribute: (k) => (k === 'data-facet-kind' ? 'vocal' : '人声') };
  fx.ui.handleAction('search-toggle-facet', facetBtn);
  assert.equal(fx.getFilterPanelRenders(), panelRendersBefore + 1);
  assert.equal(fx.getMoodRow().classList.contains('is-open'), true);
  assert.equal(fx.getMoodToggle().getAttribute('aria-expanded'), 'true');
  fx.ui.destroy();
});

test('ResizeObserver 在面板 morph 期间跳过 syncMoodToggle，并在 fx:panel-morph-end 补同步一次', () => {
  const fx = createMockSearchFixture();
  fx.ui.render();
  fx.getMoodRow().clientWidth = 240;
  fx.getMoodChips().scrollWidth = 120;
  fx.getMoodToggle().hidden = false;

  // 1) class 标记 morphing 期间跳过
  fx.panel.classList.add('fx-panel-morphing');
  fx.triggerResize();
  assert.equal(fx.getMoodToggle().hidden, false);

  // morph 结束事件触发待同步逻辑
  fx.panel.classList.remove('fx-panel-morphing');
  fx.panel.dispatch('fx:panel-morph-end');
  assert.equal(fx.getMoodToggle().hidden, true);

  // 无 pendingSync 时再次收到 morph-end 不重复同步
  fx.getMoodToggle().hidden = false;
  fx.panel.dispatch('fx:panel-morph-end');
  assert.equal(fx.getMoodToggle().hidden, false);

  // 2) dataset.fxMorphing === '1' 同样跳过并在 morph-end 补同步
  fx.panel.dataset.fxMorphing = '1';
  fx.triggerResize();
  assert.equal(fx.getMoodToggle().hidden, false);
  fx.panel.dataset.fxMorphing = '';
  fx.panel.dispatch('fx:panel-morph-end');
  assert.equal(fx.getMoodToggle().hidden, true);

  assert.equal(fx.panel.listenerCount('fx:panel-morph-end'), 1);
  fx.ui.destroy();
  assert.equal(fx.isDisconnected(), true);
  assert.equal(fx.panel.listenerCount('fx:panel-morph-end'), 0);
});

test('radio-gestures 监听 .search-mood-row 原地 class 变化以启停横向拖滚', () => {
  const store = new DisposableStore();
  const moodRow = { classList: createClassList(['search-mood-row']) };
  const chipScroll = createEventTarget({
    nodeType: 1,
    closest: () => null,
    dataset: {},
    classList: createClassList(['search-chip-scroll']),
    style: {},
  });
  const filterPanel = {
    querySelector: (sel) => (
      sel === '.search-mood-row:not(.is-open) .search-chip-scroll' && !moodRow.classList.contains('is-open')
        ? chipScroll : null
    ),
  };
  let observedOpts = null;
  let moCallback = null;
  class MockMO {
    constructor(cb) { moCallback = cb; }
    observe(_target, opts) { observedOpts = opts; }
    disconnect() {}
  }
  const hw = createEventTarget({ MutationObserver: MockMO });
  const rootEl = createEventTarget({
    querySelector: (sel) => (sel === '#searchFilterPanel' ? filterPanel : null),
  });

  bindRadioHorizontalDragScroll({ rootEl, store, hw });
  assert.deepEqual(observedOpts, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
  const boundCount = chipScroll.listenerCount('pointerdown');
  assert.ok(boundCount > 0);

  // 无关元素（如 chipScroll 自身拖拽态 class）变更不会卸载横向拖滚
  moCallback([{ type: 'attributes', target: chipScroll }]);
  assert.equal(chipScroll.listenerCount('pointerdown'), boundCount);

  // 原地添加 .is-open 卸载横向拖滚
  moodRow.classList.add('is-open');
  moCallback([{ type: 'attributes', target: moodRow }]);
  assert.equal(chipScroll.listenerCount('pointerdown'), 0);

  // 原地移除 .is-open 重新绑定横向拖滚
  moodRow.classList.remove('is-open');
  moCallback([{ type: 'attributes', target: moodRow }]);
  assert.equal(chipScroll.listenerCount('pointerdown'), boundCount);

  store.dispose();
  assert.equal(chipScroll.listenerCount('pointerdown'), 0);
});

test('kit/gestures 横向滚轮在不溢出或已抵左右边界时不劫持页面纵向滚动', () => {
  const el = createEventTarget({ nodeType: 1, closest: () => null, dataset: {}, classList: createClassList(), scrollWidth: 200, clientWidth: 200, scrollLeft: 0 });
  const stop = bindHorizontalDragScroll(el);
  const wheel = (deltaY, deltaX = 0) => {
    let prevented = false;
    el.dispatch('wheel', { deltaY, deltaX, preventDefault: () => { prevented = true; } });
    return prevented;
  };
  assert.equal(wheel(40), false);
  el.scrollWidth = 360;
  assert.equal(wheel(-30), false);
  assert.equal(wheel(60), true);
  assert.equal(el.scrollLeft, 60);
  el.scrollLeft = 160;
  assert.equal(wheel(30), false);
  assert.equal(wheel(-40), true);
  assert.equal(el.scrollLeft, 120);
  stop();
});

test('收起态点击标签保留 scrollLeft，applyTagFilter 收起 moodsOpen 并滚动激活标签可见，延迟挂载可绑定 morph-end', () => {
  const fx = createMockSearchFixture({ lazyAttach: true });
  fx.ui.render();
  fx.getMoodChips().scrollLeft = 148;
  const moodBtn = { getAttribute: (k) => (k === 'data-facet-kind' ? 'mood' : '史诗') };
  fx.ui.handleAction('search-toggle-facet', moodBtn);
  assert.equal(fx.getMoodChips().scrollLeft, 148);

  fx.ui.handleAction('search-toggle-moods');
  assert.equal(fx.getMoodRow().classList.contains('is-open'), true);
  fx.ui.applyTagFilter({ kind: 'mood', value: '史诗' });
  assert.equal(fx.getMoodRow().classList.contains('is-open'), false);
  assert.equal(fx.getMoodToggle().getAttribute('aria-expanded'), 'false');
  assert.deepEqual(fx.getScrollIntoViewCalls().at(-1), { inline: 'nearest', block: 'nearest' });

  // 延迟挂载至 #fx-main-panel 后，morph 期间跳过并在 morph-end 补同步
  fx.attachPanel();
  fx.getMoodRow().clientWidth = 260;
  fx.getMoodChips().scrollWidth = 120;
  fx.getMoodToggle().hidden = false;
  fx.panel.classList.add('fx-panel-morphing');
  fx.triggerResize();
  assert.equal(fx.getMoodToggle().hidden, false);
  assert.equal(fx.panel.listenerCount('fx:panel-morph-end'), 1);
  fx.panel.classList.remove('fx-panel-morphing');
  fx.panel.dispatch('fx:panel-morph-end');
  assert.equal(fx.getMoodToggle().hidden, true);
  fx.ui.destroy();
  assert.equal(fx.panel.listenerCount('fx:panel-morph-end'), 0);
});

test('bindLyricsResizeObserver 在面板 morph 期间暂缓回调，并在 fx:panel-morph-end 补同步与卸载清理', () => {
  const panel = createEventTarget({ classList: createClassList(), dataset: {} });
  const stageEl = { closest: (sel) => (sel === '#fx-main-panel' ? panel : null) };
  let roCb = null, disconnected = false, calls = 0;
  class MockRO { constructor(cb) { roCb = cb; } observe() {} disconnect() { disconnected = true; } }
  const store = new DisposableStore();
  bindLyricsResizeObserver({ ResizeObserver: MockRO }, stageEl, store, () => { calls += 1; });

  panel.classList.add('fx-panel-morphing');
  roCb(); roCb();
  assert.equal(calls, 0);
  panel.classList.remove('fx-panel-morphing');
  panel.dispatch('fx:panel-morph-end');
  assert.equal(calls, 1);
  panel.dispatch('fx:panel-morph-end');
  assert.equal(calls, 1);

  panel.dataset.fxMorphing = '1';
  roCb();
  assert.equal(calls, 1);
  panel.dataset.fxMorphing = '';
  panel.dispatch('fx:panel-morph-end');
  assert.equal(calls, 2);

  store.dispose();
  assert.equal(disconnected, true);
  assert.equal(panel.listenerCount('fx:panel-morph-end'), 0);
});
