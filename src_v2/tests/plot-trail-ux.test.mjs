import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const V2_ROOT = path.resolve(__dirname, '..');
const readV2 = (rel) => fs.readFileSync(path.join(V2_ROOT, rel), 'utf8');

function matchesCompound(node, compound) {
  let s = String(compound || '').trim();
  if (!s || node?.nodeType !== 1) return false;
  const tagMatch = s.match(/^[a-zA-Z][\w-]*/);
  if (tagMatch) {
    if (node.tagName !== tagMatch[0].toUpperCase()) return false;
    s = s.slice(tagMatch[0].length);
  }
  while (s.length > 0) {
    if (s[0] === '#') {
      const m = s.match(/^#([\w-]+)/);
      if (!m || node.id !== m[1]) return false;
      s = s.slice(m[0].length);
    } else if (s[0] === '.') {
      const m = s.match(/^\.([\w-]+)/);
      if (!m || !node.classList.contains(m[1])) return false;
      s = s.slice(m[0].length);
    } else if (s[0] === '[') {
      const m = s.match(/^\[([^\]]+)\]/);
      if (!m) return false;
      const eq = m[1].indexOf('=');
      if (eq === -1) { if (node.getAttribute(m[1].trim()) === null) return false; }
      else {
        const k = m[1].slice(0, eq).trim();
        const v = m[1].slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
        if (node.getAttribute(k) !== v) return false;
      }
      s = s.slice(m[0].length);
    } else return false;
  }
  return true;
}

function matchesSelector(node, selector) {
  for (const rawPart of String(selector).split(',')) {
    const tokens = rawPart.trim().replace(/\s*>\s*/g, ' > ').split(/\s+/).filter(Boolean);
    if (!tokens.length || !matchesCompound(node, tokens[tokens.length - 1])) continue;
    let cur = node.parentNode, idx = tokens.length - 2, ok = true;
    while (idx >= 0 && ok) {
      if (tokens[idx] === '>') { idx--; ok = Boolean(cur && matchesCompound(cur, tokens[idx])); }
      else { while (cur && !matchesCompound(cur, tokens[idx])) cur = cur.parentNode; ok = Boolean(cur); }
      cur = cur?.parentNode; idx--;
    }
    if (ok && idx < 0) return true;
  }
  return false;
}

function createNode(tagName, ownerDocument, isRoot = false) {
  const classes = new Set(), attrs = new Map(), props = new Map(), dataset = {};
  const node = {
    nodeType: isRoot ? 11 : 1, tagName: String(tagName || 'DIV').toUpperCase(), id: '', value: '', hidden: false, disabled: false, open: false,
    tabIndex: 0, scrollLeft: 0, scrollTop: 0, scrollWidth: 800, clientWidth: 800, scrollHeight: 400, clientHeight: 400, offsetWidth: 160,
    _text: '', ownerDocument, _connectedRoot: isRoot, children: [], parentNode: null, dataset,
    style: { setProperty: (k, v) => props.set(k, String(v)), getPropertyValue: (k) => props.get(k) || '', removeProperty: (k) => props.delete(k) },
    get textContent() { return node.children.length ? node._text + node.children.map((c) => c.textContent).join('') : node._text; },
    set textContent(v) { node._text = String(v ?? ''); node.children = []; },
    get className() { return [...classes].join(' '); },
    set className(v) { classes.clear(); String(v || '').split(/\s+/).filter(Boolean).forEach((c) => classes.add(c)); },
    classList: {
      add: (...c) => c.forEach((x) => classes.add(x)), remove: (...c) => c.forEach((x) => classes.delete(x)),
      toggle: (c, f) => { const n = f === undefined ? !classes.has(c) : Boolean(f); n ? classes.add(c) : classes.delete(c); return n; },
      contains: (c) => classes.has(c),
    },
    get isConnected() { for (let cur = node; cur; cur = cur.parentNode) if (cur._connectedRoot) return true; return false; },
    setAttribute(k, v) {
      const val = String(v); attrs.set(k, val);
      if (k === 'id') node.id = val;
      else if (k === 'class') node.className = val;
      else if (k === 'hidden') node.hidden = true;
      else if (k.startsWith('data-')) dataset[k.slice(5).replace(/-([a-z])/g, (_, c) => c.toUpperCase())] = val;
    },
    getAttribute(k) {
      if (k === 'id') return node.id || null;
      if (k === 'class') return node.className || null;
      if (attrs.has(k)) return attrs.get(k);
      if (k.startsWith('data-')) { const c = k.slice(5).replace(/-([a-z])/g, (_, x) => x.toUpperCase()); if (c in dataset) return String(dataset[c]); }
      return null;
    },
    append(...items) {
      for (const item of items) {
        if (item == null || typeof item !== 'object') { node.children.push({ nodeType: 3, textContent: String(item), remove() {} }); continue; }
        item.remove?.(); item.parentNode = node;
        if (!item.ownerDocument) item.ownerDocument = ownerDocument;
        node.children.push(item);
      }
    },
    appendChild(child) { node.append(child); return child; },
    insertBefore(child, ref) {
      if (!child) return child;
      child.remove?.(); child.parentNode = node;
      const idx = ref ? node.children.indexOf(ref) : -1;
      idx === -1 ? node.children.push(child) : node.children.splice(idx, 0, child);
      return child;
    },
    replaceChildren(...items) { node.children = []; node._text = ''; node.append(...items); },
    remove() { if (!node.parentNode) return; const i = node.parentNode.children.indexOf(node); if (i >= 0) node.parentNode.children.splice(i, 1); node.parentNode = null; },
    addEventListener() {}, removeEventListener() {}, add(opt) { if (opt) node.append(opt); }, focus() {}, scrollTo() {}, scrollIntoView() {},
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 160, height: 100 }),
    querySelectorAll(sel) {
      const out = [];
      const walk = (cur) => { for (const ch of cur.children || []) { if (ch.nodeType === 1) { if (matchesSelector(ch, sel)) out.push(ch); walk(ch); } } };
      walk(node);
      return out;
    },
    querySelector(sel) { return node.querySelectorAll(sel)[0] || null; },
  };
  return node;
}

function createMockDoc() {
  const doc = { createElement: (t) => createNode(t, doc), createElementNS: (_ns, t) => createNode(t, doc), createTextNode: (t) => ({ nodeType: 3, textContent: String(t ?? ''), remove() {} }) };
  const root = createNode('#SHADOW-ROOT', doc, true);
  const scene = createNode('main', doc);
  scene.className = 'scene'; scene.dataset.view = 'region'; scene.dataset.page = 'map'; scene.dataset.theme = 'dark';
  const stage = createNode('section', doc); stage.className = 'stage';
  const railSlot = createNode('div', doc); railSlot.className = 'rail-slot'; stage.append(railSlot);
  const compView = createNode('section', doc); compView.className = 'companions-view';
  const folio = createNode('section', doc); folio.className = 'detail folio';
  scene.append(stage, compView, folio);
  root.append(scene);
  return { doc, root, scene };
}

const createHostWinMock = () => ({ matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }), requestAnimationFrame: () => 1, cancelAnimationFrame() {}, addEventListener() {}, removeEventListener() {} });

function assertNoNestedButtons(root) {
  for (const b of root.querySelectorAll('button')) assert.equal(b.querySelectorAll('button').length, 0, `检测到禁止的嵌套 <button>: ${b.className}`);
}

const origGlobals = { Option: globalThis.Option, Image: globalThis.Image, fetch: globalThis.fetch };
test.before(() => {
  globalThis.Option = class MockOption { constructor(t = '', v = '') { this.tagName = 'OPTION'; this.textContent = String(t); this.value = String(v); this.remove = () => {}; } };
  globalThis.Image = undefined;
  globalThis.fetch = async () => ({ ok: true, status: 200 });
});
test.after(() => { globalThis.Option = origGlobals.Option; globalThis.Image = origGlobals.Image; globalThis.fetch = origGlobals.fetch; });

const { DisposableStore } = await import('../shared/utils/dom.js');
const { getCompanionStatusList } = await import('../shared/contracts/companion.js');
const { LOCAL_COMPANION_MAP, LOCAL_STORY_MAP } = await import('../packages/plot-logic/data/story-db.js');
const uiHelpers = await import('../packages/plot-logic/ui/ui-helpers.js');
const { buildMainlineRows, renderMapStage } = await import('../packages/plot-logic/ui/atlas-region-view.js');
const { buildVersionGroups } = await import('../packages/plot-logic/ui/version-stack-view.js');
const { renderCompanionsView } = await import('../packages/plot-logic/ui/companions-view.js');
const { renderFolioView } = await import('../packages/plot-logic/ui/folio-view.js');
const { renderSearchDrawer, renderTourOrHelpOverlay, searchPlotCatalog } = await import('../packages/plot-logic/ui/tour-search-ui.js');
const { computeCoachmarkPosition } = await import('../packages/plot-logic/ui/spotlight-tour.js');

const rows = buildMainlineRows(LOCAL_STORY_MAP, 'm');
function makeActiveInfo(ver, partNum, opts = {}) {
  const row = rows.find((r) => r.version === ver && r.p === partNum);
  assert.ok(row, `找不到测试章节 ${ver}/${partNum}`);
  return { majorVerIdx: row.vi, partIdx: row.pi, isPostScript: Boolean(opts.isPostScript), pendingOffer: opts.pendingOffer || null, activeCompanion: opts.activeCompanion || null, activeMainRow: row, nextStep: opts.nextStep || null };
}

test('ui-helpers 偏好持久化与沙箱 localStorage 异常兜底', () => {
  const storeMap = new Map(), prevLs = globalThis.localStorage;
  try {
    globalThis.localStorage = { getItem: (k) => (storeMap.has(k) ? storeMap.get(k) : null), setItem: (k, v) => storeMap.set(k, String(v)), removeItem: (k) => storeMap.delete(k) };
    assert.equal(uiHelpers.DISPLAY_MODE_STORAGE_KEY, 'wuwa.plotTrail.displayMode');
    assert.equal(uiHelpers.TOUR_SEEN_STORAGE_KEY, 'wuwa.plotTrail.tourSeen.v1');
    assert.equal(uiHelpers.loadDisplayMode(), 'full');
    uiHelpers.saveDisplayMode('minimal'); assert.equal(uiHelpers.loadDisplayMode(), 'minimal');
    uiHelpers.saveDisplayMode('invalid'); assert.equal(uiHelpers.loadDisplayMode(), 'full');
    assert.equal(uiHelpers.loadTourSeen(), false);
    uiHelpers.saveTourSeen(true); assert.equal(uiHelpers.loadTourSeen(), true);
    uiHelpers.saveTourSeen(false); assert.equal(uiHelpers.loadTourSeen(), false);
    globalThis.localStorage = { getItem() { throw new Error('SecurityError'); }, setItem() { throw new Error('SecurityError'); }, removeItem() { throw new Error('SecurityError'); } };
    assert.doesNotThrow(() => uiHelpers.saveDisplayMode('minimal'));
    assert.equal(uiHelpers.loadDisplayMode(), 'minimal');
    assert.doesNotThrow(() => uiHelpers.saveTourSeen(true));
    assert.equal(uiHelpers.loadTourSeen(), true);
  } finally { globalThis.localStorage = prevLs; }
});

test('extractVersionArcTitle 与三态进度解析（含 v3.3 完整 7 幕与断点）', () => {
  const v10Acts = rows.filter((r) => !r.isOptional && r.version === '1.0');
  const v30Acts = rows.filter((r) => !r.isOptional && r.version === '3.0');
  const v33Acts = rows.filter((r) => !r.isOptional && r.version === '3.3');
  assert.equal(v33Acts.length, 7);
  assert.equal(rows.find((r) => r.id === '3.3/4')?.isOptional, false);
  assert.equal(uiHelpers.extractVersionArcTitle(v10Acts), '但觉今州胜旧州');
  assert.equal(uiHelpers.extractVersionArcTitle(v30Acts), '冰原下的星炬 · 致第二次日出');
  assert.equal(uiHelpers.extractVersionArcTitle(v33Acts), '昨夜群星 · 在熔解的夜空下');
  assert.equal(uiHelpers.extractVersionArcTitle([{ version: '9.9', title: '星海之约 (上)' }, { version: '9.9', title: '星海之约 (下)' }]), '星海之约');

  const active13Ps = makeActiveInfo('1.3', 3, { isPostScript: true });
  assert.deepEqual(uiHelpers.resolveMainProgressInfo(rows.find((r) => r.id === '1.0/1'), active13Ps, null), { state: 'done', label: '✓ 已完成', cls: 'is-state-done' });
  assert.deepEqual(uiHelpers.resolveMainProgressInfo(rows.find((r) => r.id === '1.3/3'), active13Ps, null), { state: 'postscript', label: '后日谈', cls: 'is-state-postscript' });
  assert.deepEqual(uiHelpers.resolveMainProgressInfo(rows.find((r) => r.id === '2.0/1'), active13Ps, null), { state: 'future', label: '未到达', cls: 'is-state-future' });
  assert.equal(uiHelpers.resolveMainProgressInfo(rows.find((r) => r.id === '1.3/3'), active13Ps, '1.3/3').state, 'bookmarked');

  const active33Act4 = makeActiveInfo('3.3', 4);
  const g33 = uiHelpers.resolveGroupProgressInfo(v33Acts, active33Act4, null);
  assert.equal(g33.state, 'current');
  assert.equal(g33.activeActIdx, 3);
  assert.equal(uiHelpers.resolveMainProgressInfo(rows.find((r) => r.id === '3.3/4'), active33Act4, null).state, 'current');
});

test('Region 相册堆叠折叠、v3.3 向下展开 7 幕及 9 伴星/5 支线标签且零嵌套按钮', () => {
  const activeInfo = makeActiveInfo('1.3', 3, { isPostScript: true });
  const compList = getCompanionStatusList('1.3', LOCAL_COMPANION_MAP, { 吟霖: true });
  const { groups } = buildVersionGroups(rows, compList, activeInfo, null);
  assert.equal(groups.length, 20);
  const g33 = groups.find((g) => g.version === '3.3');
  assert.equal(g33.acts.length, 7);
  assert.equal(g33.forks.length, 0);

  const { root } = createMockDoc();
  const hostWin = createHostWinMock(), disposables = new DisposableStore();
  renderMapStage({ shadowRoot: root, hostWin, view: 'atlas', regionId: 'jin', rows, companionList: compList, activeMainRow: activeInfo.activeMainRow, focusKey: 'jin', roverVariant: 'm', isReducedMotion: () => true, isStale: () => false, stageDisposables: disposables, displayMode: 'full', activeInfo });
  assert.ok(root.querySelector('.atlas-wave-svg .atlas-wave-crest'));
  assert.ok(root.querySelector('.atlas-wave-svg .atlas-wave-droplet'));
  renderMapStage({ shadowRoot: root, hostWin, view: 'region', regionId: 'jin', rows, companionList: compList, activeMainRow: activeInfo.activeMainRow, focusKey: activeInfo.activeMainRow.id, roverVariant: 'm', isReducedMotion: () => true, isStale: () => false, stageDisposables: disposables, displayMode: 'full', expandedVersions: new Set(), expandedBranchAnchors: new Set(['2.0', '2.2', '3.3', '3.7']), activeInfo });
  assertNoNestedButtons(root);
  const stack13 = root.querySelector('.column.is-stack[data-version="1.3"]');
  assert.ok(stack13 && stack13.querySelector('.ver-corner-badge')?.textContent === 'v1.3');
  assert.equal(stack13.querySelector('.stack-count-badge')?.textContent, '第 3/3 幕');
  assert.equal(root.querySelector('.column.is-stack[data-version="1.0"]')?.querySelector('.stack-count-badge')?.textContent, '3 幕');
  assert.ok(stack13.querySelector('.tile.version-stack')?.classList.contains('picked'));
  for (const ch of ['吟霖', '长离', '折枝', '安可', '椿', '珂莱塔', '洛可可', '坎特蕾拉', '赞妮']) {
    assert.equal(root.querySelector(`.branch-node[data-character="${ch}"] .branch-kind-tag`)?.textContent, '伴星');
  }
  for (const sq of ['叶落无声', '老人鱼海', '唯你的长夏永不凋落', '边缘行者联动', '璇心如月寄尘情']) {
    assert.equal(root.querySelector(`.branch-node[data-character="${sq}"] .branch-kind-tag`)?.textContent, '支线');
  }
  renderMapStage({ shadowRoot: root, hostWin, view: 'region', regionId: 'lahai', rows, companionList: compList, activeMainRow: activeInfo.activeMainRow, focusKey: '3.3/5', roverVariant: 'm', isReducedMotion: () => true, isStale: () => false, stageDisposables: disposables, displayMode: 'full', expandedVersions: new Set(['3.3']), activeInfo });
  assertNoNestedButtons(root);
  const exp33 = root.querySelector('.version-group-expanded.is-downward[data-version="3.3"]');
  assert.ok(exp33 && exp33.querySelector('.expanded-anchor-card .stack-collapse-btn')?.dataset.version === '3.3');
  assert.equal(exp33.querySelectorAll('.expanded-acts-drawer .tile.chapter.is-drawer-act').length, 7);
  assert.equal(root.querySelectorAll('.rail > .branch-anchor-col[data-anchor-ver="3.3"]').length, 1);
  const singleRows = buildMainlineRows([{ version: '9.1', parts: ['序章'] }], 'm');
  renderMapStage({ shadowRoot: root, hostWin, view: 'region', regionId: 'extra', rows: singleRows, companionList: [], activeMainRow: singleRows[0], focusKey: singleRows[0].id, roverVariant: 'm', isReducedMotion: () => true, isStale: () => false, stageDisposables: disposables, displayMode: 'full' });
  assert.equal(root.querySelectorAll('.version-stack').length, 0);
  assert.equal(root.querySelectorAll('.column .tile.chapter').length, 1);
  disposables.dispose();
});

test('简洁模式三视图分化、0 张 img 零头图与多幕支线卷宗精简适配', () => {
  const { root, scene } = createMockDoc();
  const hostWin = createHostWinMock(), disposables = new DisposableStore();
  const activeInfo = makeActiveInfo('2.2', 2);
  const compList = getCompanionStatusList('2.2', LOCAL_COMPANION_MAP, { 吟霖: true });
  renderMapStage({ shadowRoot: root, hostWin, view: 'atlas', regionId: 'rina', rows, companionList: compList, activeMainRow: activeInfo.activeMainRow, focusKey: activeInfo.activeMainRow.id, roverVariant: 'm', isReducedMotion: () => true, isStale: () => false, stageDisposables: disposables, displayMode: 'minimal', expandedVersions: new Set(['3.3']), minimalRegionFilter: 'lahai', statData: {}, activeInfo, depth: 0 });
  assertNoNestedButtons(root);
  assert.equal(scene.dataset.displayMode, 'minimal');
  assert.ok(root.querySelector('.minimal-stage.is-minimal-atlas'));
  assert.equal(root.querySelectorAll('.min-atlas-card[data-action="select-region"]').length, 4);
  assert.equal(root.querySelectorAll('.minimal-stage img').length, 0);
  assert.doesNotMatch(root.querySelector('.minimal-stage').textContent, /\b(?:null|undefined)\b/);
  renderMapStage({ shadowRoot: root, hostWin, view: 'atlas', regionId: 'jin', rows: [], companionList: compList, activeMainRow: null, focusKey: '', roverVariant: 'm', isReducedMotion: () => true, isStale: () => false, stageDisposables: disposables, displayMode: 'minimal', expandedVersions: new Set(), minimalRegionFilter: 'all', statData: {}, activeInfo: null, depth: 0 });
  assert.doesNotMatch(root.querySelector('.minimal-stage').textContent, /\b(?:null|undefined)\b/);
  renderMapStage({ shadowRoot: root, hostWin, view: 'region', regionId: 'lahai', rows, companionList: compList, activeMainRow: activeInfo.activeMainRow, focusKey: activeInfo.activeMainRow.id, roverVariant: 'm', isReducedMotion: () => true, isStale: () => false, stageDisposables: disposables, displayMode: 'minimal', expandedVersions: new Set(['3.3']), minimalRegionFilter: 'lahai', statData: {}, activeInfo, depth: 0 });
  assert.ok(root.querySelector('.btn-min-locate[data-action="minimal-scroll-current"]'));
  assert.equal(root.querySelectorAll('.min-region-section').length, 1);
  assert.equal(root.querySelectorAll('.minimal-stage img').length, 0);
  const exp33 = root.querySelector('.min-ver-card[data-version="3.3"] .min-ver-acts');
  assert.ok(exp33 && exp33.querySelectorAll('.min-act-row').length === 7);
  for (const jumpBtn of exp33.querySelectorAll('[data-action="dock-jump-this-chapter"]')) assert.equal(jumpBtn.disabled, true);
  renderMapStage({ shadowRoot: root, hostWin, view: 'region', regionId: 'rina', rows, companionList: compList, activeMainRow: activeInfo.activeMainRow, focusKey: activeInfo.activeMainRow.id, roverVariant: 'm', isReducedMotion: () => true, isStale: () => false, stageDisposables: disposables, displayMode: 'minimal', expandedVersions: new Set(), minimalRegionFilter: 'all', statData: {}, activeInfo, depth: 3 });
  const activeCards = root.querySelectorAll('.min-ver-card[data-is-active="1"]');
  assert.ok(activeCards.length === 1 && activeCards[0].dataset.version === '2.2' && activeCards[0].classList.contains('is-active'));
  assert.doesNotMatch(root.querySelector('.minimal-stage').textContent, /\b(?:null|undefined)\b/);
  renderCompanionsView({ shadowRoot: root, companionList: compList, activeCompanion: null, isPostScript: false, roverVariant: 'm', displayMode: 'minimal' });
  assert.ok(root.querySelector('.companions-inner.is-minimal') && root.querySelectorAll('.comp-card').length === 14 && root.querySelectorAll('.companions-view img').length === 0);
  assert.doesNotMatch(root.querySelector('.companions-view').textContent, /\b(?:null|undefined)\b/);
  const folioDisposables = new DisposableStore();
  renderFolioView({ shadowRoot: root, hostWin, focusTarget: { kind: 'main', row: rows.find((r) => r.id === '1.0/2') }, activeInfo, rows, companionList: compList, statData: {}, depth: 3, ledgerTab: '分歧', brokenImageCount: 0, roverVariant: 'm', isStale: () => false, folioDisposables, handlers: {}, displayMode: 'minimal' });
  assert.ok(root.querySelector('.detail.folio.is-minimal') && root.querySelector('.folio-hero.is-minimal') && root.querySelectorAll('.detail.folio img').length === 0);
  assert.equal(root.querySelector('.folio .eyebrow')?.textContent, 'v1.0 · 第 2 幕');
  assert.equal(root.querySelector('.folio h1')?.textContent, '但觉今州胜旧州 (中)');
  folioDisposables.dispose();
  disposables.dispose();
});

test('章节快速搜索命中排序、输入框焦点保活与 5 步聚光灯引导/速查文案合规', () => {
  const activeInfo = makeActiveInfo('2.2', 3);
  const compList = getCompanionStatusList('2.2', LOCAL_COMPANION_MAP, {});
  const hit22 = searchPlotCatalog('v2.2', rows, compList, activeInfo);
  assert.equal(hit22.mainHits.length, 3);
  assert.equal(hit22.compHits[0]?.comp?.character, '坎特蕾拉');
  const hitShore = searchPlotCatalog('守岸人', rows, compList, activeInfo);
  assert.ok(hitShore.mainHits.some((h) => h.row.id === '1.3/3' && h.matchReason.includes('守岸人')));
  assert.ok(hitShore.mainHits.length + hitShore.compHits.length <= 24);
  assert.ok(searchPlotCatalog('远航星', rows, compList, activeInfo).mainHits.some((h) => h.row.version === '3.1'));
  assert.ok(searchPlotCatalog('拉古那', rows, compList, activeInfo).mainHits.some((h) => h.row.regionId === 'rina'));
  assert.equal(searchPlotCatalog('吟霖', rows, compList, activeInfo).compHits[0]?.comp?.character, '吟霖');
  const { root } = createMockDoc();
  const uiState = { rows, companionList: compList, activeInfo, searchOpen: true, searchQuery: '', tourOpen: true, tourStep: 0, helpOpen: false };
  renderSearchDrawer(root, uiState);
  const inputFirst = root.querySelector('.search-input');
  assert.ok(inputFirst);
  uiState.searchQuery = '守岸人';
  renderSearchDrawer(root, uiState);
  assert.ok(inputFirst === root.querySelector('.search-input') && root.querySelectorAll('.search-hit').length > 0);
  assertNoNestedButtons(root);
  const bannedWords = ['MVU', 'Shadow DOM', '权重', '排期', '原卡', 'CDN', 'Token', 'selective', 'constant', '蓝灯'];
  for (let step = 0; step < 5; step += 1) {
    uiState.tourStep = step;
    renderTourOrHelpOverlay(root, uiState);
    const card = root.querySelector('.guide-card.is-tour');
    assert.ok(card && root.querySelector('#wuwa-tour-hole-mask') && root.querySelectorAll('.tour-blocker').length === 4 && root.querySelector('.tour-spotlight-ring') && card.querySelector('.tour-action-hint'));
    assert.equal(card.querySelector('[data-action="tour-prev"]')?.disabled, step === 0);
    assert.equal(card.querySelector('[data-action="tour-next"]')?.textContent, step === 4 ? '开始使用' : '下一步');
    for (const w of bannedWords) assert.equal(card.textContent.toLowerCase().includes(w.toLowerCase()), false, `引导文案包含禁用词 ${w}`);
  }
  assert.equal(computeCoachmarkPosition({ left: 900, top: 820, right: 1120, bottom: 876, width: 220, height: 56 }, { width: 340, height: 210 }, { width: 1440, height: 900 }).placement, 'top');
  const pMob = computeCoachmarkPosition({ left: 20, top: 760, right: 370, bottom: 820, width: 350, height: 60 }, { width: 340, height: 210 }, { width: 390, height: 844 });
  assert.ok(pMob.left === 12 && pMob.placement === 'top');
  assert.equal(computeCoachmarkPosition({ left: 100, top: 100, right: 260, bottom: 250, width: 160, height: 150 }, { width: 320, height: 200 }, { width: 667, height: 375 }).placement, 'right');
  uiState.tourOpen = false; uiState.helpOpen = true;
  renderTourOrHelpOverlay(root, uiState);
  const helpCard = root.querySelector('.guide-card.is-help');
  assert.ok(helpCard && helpCard.querySelectorAll('.guide-quick-list li').length === 5 && helpCard.querySelector('[data-action="tour-restart"]') && helpCard.querySelector('[data-action="help-close"]'));
  for (const w of bannedWords) assert.equal(helpCard.textContent.toLowerCase().includes(w.toLowerCase()), false, `速查文案包含禁用词 ${w}`);
});

test('Dev A 源码规范：行数 <= 450、零内联事件且 Round 8/9 CSS/引导契约完备', () => {
  const files = [
    'packages/plot-logic/ui/ui-helpers.js', 'packages/plot-logic/ui/version-stack-view.js', 'packages/plot-logic/ui/atlas-region-view.js',
    'packages/plot-logic/ui/branch-tree-model.js', 'packages/plot-logic/ui/tree-svg-connectors.js', 'packages/plot-logic/ui/atlas-wave-svg.js', 'packages/plot-logic/ui/minimal-views.js',
    'packages/plot-logic/ui/companions-view.js', 'packages/plot-logic/ui/folio-view.js', 'packages/plot-logic/ui/tour-search-ui.js',
    'packages/plot-logic/ui/spotlight-tour.js', 'packages/plot-logic/ui/trail-delegates.js', 'tools/build-plot-preview.mjs',
    'tools/plot-preview-mocks.mjs', 'packages/plot-logic/ui/styles/00-tokens-theme.css', 'packages/plot-logic/ui/styles/00-chrome-layers.css',
    'packages/plot-logic/ui/styles/01-atlas-region.css', 'packages/plot-logic/ui/styles/01-route-tree.css', 'packages/plot-logic/ui/styles/01-region-mobile.css',
    'packages/plot-logic/ui/styles/05-stack-minimal.css', 'packages/plot-logic/ui/styles/06-chrome-command-tour.css', 'tests/plot-trail-ux.test.mjs',
  ];
  const inlineEventRe = /\bon(?:click|change|input|load|error)\s*=/i;
  for (const rel of files) {
    const raw = readV2(rel);
    assert.ok(raw.split(/\r?\n/).length <= 450, `${rel} 行数超过 450`);
    assert.equal(inlineEventRe.test(raw), false, `${rel} 存在禁止的内联事件属性`);
  }
  const cssChecks = [
    ['packages/plot-logic/ui/styles/05-stack-minimal.css', ['.print-stack-wrap', '.ver-corner-badge', '.stack-count-badge', '.version-group-expanded.is-downward', '.expanded-anchor-card', '.expanded-acts-drawer', '.tile.chapter.is-drawer-act', '.minimal-stage', '.min-grid', '.btn-min-locate', '.is-locate-pulse', '.search-drawer', '.search-hit.is-kb-active', 'position: sticky', 'align-items: start', 'white-space: nowrap', 'flex-basis: 100%']],
    ['packages/plot-logic/ui/styles/06-chrome-command-tour.css', ['.bg-stage', '.bg-scrim', '.view-tabs', 'footer.trail-dock', '.dock-primary-cta', '.dock-more-popover', '.dock-region-beacon', 'tour-ring-breathe', 'toast-reveal', 'translate: -50% 0', 'max-width: calc(100vw - 24px)', '.guide-layer', '.tour-mask-svg', '.tour-blocker', '.tour-spotlight-ring', 'flex: 0 0 auto', 'min-width: 46px']],
    ['packages/plot-logic/ui/styles/01-atlas-region.css', ['.ver-badge', '.state-pill', '.is-state-done', '.is-state-future', '.tile.version-stack > .tile-badges', '> .tile > .pin', 'translate: 0 -2px', 'scale: 0.975', 'mask-image:']],
    ['packages/plot-logic/ui/styles/01-route-tree.css', ['.node-plate-row', '.branch-anchor-col', '.route-branch-svg', '.route-spine-bridge']],
    ['packages/plot-logic/ui/styles/01-region-mobile.css', ['.chapter .node-plate', '.branch-anchor-col > .route-branch-svg', '--m-gap']],
    ['packages/plot-logic/ui/styles/00-tokens-theme.css', ['rgba(226, 240, 231, 0.90)']],
  ];
  for (const [cssRel, sels] of cssChecks) { const t = readV2(cssRel); for (const s of sels) assert.ok(t.includes(s), `${cssRel} 缺少 ${s}`); }
  const atlasCss = readV2('packages/plot-logic/ui/styles/01-atlas-region.css');
  assert.doesNotMatch(atlasCss, /\.tile:hover\s*\{\s*transform:/);
  assert.match(atlasCss, /\.atlas-wave-svg\s*\{/);
  assert.match(atlasCss, /\.atlas-wave-droplet\s*\{/);
  assert.doesNotMatch(readV2('packages/plot-logic/ui/styles/01-region-mobile.css'), /\.branch-node:not\(:last-child\)::after/);
  const chromeLayerCss = readV2('packages/plot-logic/ui/styles/00-chrome-layers.css');
  assert.doesNotMatch(chromeLayerCss, /\.heading\s*\{[^}]*overflow:\s*hidden/);
  assert.match(chromeLayerCss, /@media\s*\(max-width:\s*440px\)\s*\{[^}]*\.heading\s+\.icon-btn\s*\{[^}]*min-width:\s*44px/);
  const tourCss = readV2('packages/plot-logic/ui/styles/06-chrome-command-tour.css');
  assert.match(tourCss, /@media\s*\(max-width:\s*900px\)\s*\{[^}]*\.dock-comp-hint-btn[^}]*display:\s*none/);
  assert.match(tourCss, /@media\s*\(max-width:\s*560px\)\s*and\s*\(min-height:\s*501px\)[\s\S]*\.tools-util\s+\.icon-btn\s*\{[^}]*min-width:\s*44px/);
  assert.match(tourCss, /@media\s*\(max-height:\s*500px\)[\s\S]*\.dock-comp-hint-btn[^}]*display:\s*none/);
  assert.match(tourCss, /@media\s*\(max-height:\s*500px\)[\s\S]*\.view-tab\s*\{[^}]*min-width:\s*46px[^}]*min-height:\s*44px/);
  assert.doesNotMatch(tourCss, /@media\s*\(max-height:\s*500px\)[\s\S]*\.guide-card\.is-tour\s*\{[^}]*overflow-y:\s*auto/);
});

test('cleanLedgerDisplayValue 过滤过渡态指令原句并保留正常剧情描述', () => {
  for (const s of ['【v2.4 · 第 1 幕】的初始阶段。立即停止并结束跳转前的事件，从目标章节的主线事件1开始演绎，不得延续旧章节节点。', '从目标章节的主线事件1开始演绎', '【v2.4】主线事件1的第一个节点；请依据目标章节资料更新为完整节点信息，旧章节节点已全部失效。', '请将当前事件和当前节点更新为对应章节的“主线事件1”', '等待AI填入对应节点完整信息']) {
    assert.equal(uiHelpers.cleanLedgerDisplayValue(s), '');
  }
  assert.equal(uiHelpers.cleanLedgerDisplayValue('与卡提希娅一同调查沉没的神殿遗迹'), '与卡提希娅一同调查沉没的神殿遗迹');
});

test('Region 轨道滚动地域同步支持移动端纵轴与桌面端往返切回', () => {
  const activeInfo = makeActiveInfo('1.0', 1);
  const runSync = (vertical, steps) => {
    const scrollListeners = [], base = createMockDoc(), origCreate = base.doc.createElement;
    base.doc.createElement = (t) => { const n = origCreate(t); n.addEventListener = (ev, fn) => { if (ev === 'scroll') scrollListeners.push({ node: n, fn }); }; return n; };
    const synced = [], disposables = new DisposableStore();
    const hostWin = { ...createHostWinMock(), requestAnimationFrame: (cb) => { cb(); return 1; } };
    renderMapStage({ shadowRoot: base.root, hostWin, view: 'region', regionId: 'jin', rows, companionList: [], activeMainRow: activeInfo.activeMainRow, focusKey: activeInfo.activeMainRow.id, roverVariant: 'm', isReducedMotion: () => true, isStale: () => false, stageDisposables: disposables, onRegionScrollSync: (id) => synced.push(id), displayMode: 'full', expandedVersions: new Set(), activeInfo });
    const rail = base.root.querySelector('.rail');
    Object.assign(rail, { scrollHeight: vertical ? 2400 : 460, clientHeight: vertical ? 700 : 460, scrollWidth: vertical ? 390 : 3200, clientWidth: vertical ? 390 : 1200, getBoundingClientRect: () => ({ left: 0, top: 0, width: rail.clientWidth, height: rail.clientHeight }) });
    for (const targetReg of steps) {
      rail.querySelectorAll('.tile[data-region-id]').forEach((t) => {
        const reg = t.dataset.regionId;
        t.getBoundingClientRect = () => (vertical ? { left: 18, top: reg === targetReg ? 300 : reg === 'jin' ? -800 : 1200, width: 340, height: 90 } : { left: reg === targetReg ? 520 : reg === 'jin' ? -900 : 1900, top: 140, width: 180, height: 150 });
      });
      scrollListeners.filter((x) => x.node === rail).forEach((x) => x.fn());
    }
    disposables.dispose();
    return synced;
  };
  assert.deepEqual(runSync(true, ['rina']), ['rina']);
  assert.deepEqual(runSync(false, ['rina', 'jin']), ['rina', 'jin']);
});

test('Round 9：预览器 parseMeta/isSegmentCovered、toggle-minimal-expand-all 与聚光灯底栏安全距', async () => {
  const { buildIframeBootstrapScript } = await import('../tools/build-plot-preview.mjs');
  const { buildPreviewScenarios, buildPreviewStoryPartEntries, buildPreviewSummaryEntries } = await import('../tools/plot-preview-mocks.mjs');
  const { computeJumpContextPlan } = await import('../packages/plot-logic/core/jump-plan.js');
  const { bindShellDelegates } = await import('../packages/plot-logic/ui/trail-delegates.js');
  const boot = buildIframeBootstrapScript(JSON.stringify(buildPreviewScenarios()), JSON.stringify([...buildPreviewSummaryEntries(), ...buildPreviewStoryPartEntries()]), '');
  assert.doesNotMatch(boot, /<%#s*@wuwa-meta|\[A-Za-z_\]w\*|\[\\s\]/);
  const { doc: mockDoc, root } = createMockDoc();
  const minStage = createNode('div', mockDoc); minStage.className = 'minimal-stage'; minStage.scrollTop = 312; root.append(minStage);
  let clickMap = null, renderCalls = [];
  const winCtx = { window: null, document: { ...mockDoc, readyState: 'loading', addEventListener() {}, getElementById: () => null, querySelectorAll: () => [], querySelector: () => null }, CustomEvent: class { constructor(t, o = {}) { this.type = t; this.detail = o.detail; } }, dispatchEvent() {}, localStorage: { getItem: () => null, removeItem() {} }, addEventListener() {}, parent: null };
  winCtx.window = winCtx;
  vm.runInNewContext(boot, winCtx);
  const idxOf = (v) => LOCAL_STORY_MAP.findIndex((x) => x.version === v);
  const wb = winCtx.WUWA_WB_CTRL;
  const runCase = async (fv, fp, tv, tp) => {
    const plan = computeJumpContextPlan({ majorVerIdx: idxOf(fv), partIdx: fp, isPostScript: false }, { majorVerIdx: idxOf(tv), partIdx: tp, isPostScript: false }, LOCAL_STORY_MAP);
    return wb.activateTempJumpSummaries({ versions: plan.skippedFullVersions, parts: plan.skippedLeadingParts });
  };
  assert.deepEqual([...(await runCase('2.0', 0, '2.0', 2)).activatedNames], ['✍️v2.0 P1：神明不在的黎明', '✍️v2.0 P2：于此长夜尽头']);
  const r33 = await runCase('3.3', 0, '3.3', 5);
  assert.ok(r33.activatedNames.some((n) => n.startsWith('🎬️3.3上🏫：昨夜群星_春风祝颂你的旅途')) && r33.activatedNames.includes('✍️v3.3 P5：雪线下的余烬'));
  assert.equal(r33.activatedNames.some((n) => n.includes('3.3下') || n.includes('3.4')), false);
  const r31 = await runCase('1.0', 0, '3.1', 3);
  assert.ok(r31.activatedNames.filter((n) => n.startsWith('🎬️')).length === 12 && ['✍️v3.1 P1：冰原的来信', '✍️v3.1 P2：远航的群星', '✍️v3.1 P3：落雪处的守望'].every((n) => r31.activatedNames.includes(n)));
  const r34 = await runCase('2.2', 0, '3.4', 1);
  assert.ok(r34.activatedNames.includes('✍️v3.4 P4：我们选择天空 (上)') && !r34.activatedNames.some((n) => /叶落无声|边缘|长夏|繁/.test(n)));
  assert.equal((await wb.clearTempJumpSummaries()).restoredCount > 0 && wb.getTempJumpSummaryState().active === false, true);

  const uiState = { rows, companionList: [], expandedVersions: new Set(['1.0']), expandedBranchAnchors: new Set(), lastExpandedByRegion: new Map(), minimalRegionFilter: 'lahai', shell: { isConnected: true }, activeInfo: makeActiveInfo('1.0', 1) };
  bindShellDelegates(root, { listen() {}, add() {}, delegateActions: (_r, _ev, map) => { clickMap = map; } }, uiState, { actionCtx: {}, announce() {}, closePlotTrail() {}, isReducedMotion: () => true, locateCurrentFocus() {}, scrollMinimalToCurrent() {}, resetBgStagePaths() {}, renderActiveStageAndPage: (o) => renderCalls.push(o), renderChrome() {}, renderNoticeStrip() {} });
  clickMap['toggle-minimal-expand-all']();
  assert.ok(['3.0', '3.1', '3.2', '3.3', '3.4'].every((v) => uiState.expandedVersions.has(v)) && uiState.expandedVersions.has('1.0'));
  assert.deepEqual(renderCalls.at(-1), { preserveScroll: { left: 0, top: 312 }, skipAutoCenter: true, animateStage: false });
  clickMap['toggle-minimal-expand-all']();
  assert.ok(!['3.0', '3.1', '3.2', '3.3', '3.4'].some((v) => uiState.expandedVersions.has(v)) && uiState.expandedVersions.has('1.0'));

  const sb = { top: 104, bottom: 785 };
  const p390 = computeCoachmarkPosition({ left: 16, top: 442, right: 374, bottom: 530, width: 358, height: 88 }, { width: 366, height: 250 }, { width: 390, height: 844 }, sb);
  assert.ok(p390.placement === 'top' && p390.top + 250 <= 442 && p390.top >= sb.top + 8 && p390.top + 250 <= sb.bottom - 8);
  const p375 = computeCoachmarkPosition({ left: 16, top: 290, right: 359, bottom: 380, width: 343, height: 90 }, { width: 351, height: 250 }, { width: 375, height: 667 }, { top: 108, bottom: 609 });
  assert.ok(p375.maxHeight != null && p375.top >= 392 && p375.top + p375.maxHeight <= 609 - 8);
});
