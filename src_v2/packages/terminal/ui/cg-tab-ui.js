/**
 * @file cg-tab-ui.js
 * @description 终端内置「CG图鉴」页签 UI：三级解锁、科乐美秘籍、好感度降序、角色横向拖拽+向下展开抽屉与三列网格
 */

import { escHtml, asElement, isImgElement, DisposableStore } from '../../../shared/utils/dom.js';
import { AFF_THRESHOLD, LS_UNLOCK, LS_VIRTUAL } from '../data/cg-embedded-map.js';
import { getHostDoc, getHostWin, getJQ, apiGetVariables } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import {
  cgState, cacheEpoch, uKey, imgUrl, getCgCached, clearCgImgCache, readCheatUnlock, writeCheatUnlock,
  isSceneUnlocked, getCharStats, isPreviewOpen, unlockAllForCharacter, closePreviewForCharacter,
  matchCGCharacter, getAffection, checkCgUpdates,
} from '../core/cg-store.js';
import { openTerminalPanel } from './shell-layout.js';
import { setHeaderState } from './shell/shell-header.js';
import { resolveNavTopology, resolveViewShowBack } from './shell/nav-topology.js';
import { bindHorizontalDragScroll } from './kit/gestures.js';
import { bindToggleSearchBar, closeAllHdrPopovers } from './kit/overlay.js';
import { renderEmptyState } from './kit/list-widgets.js';
import { showToast } from './kit/toast.js';
import { armAnimClassCleanup } from './kit/anim-cleanup.js';
const CG_TAB_BLOB_CACHE_LIMIT = 40;
const memBlobCache = new Map();
let [gridHydrateGen, chipScrollRafId, pendingMorphTabs, morphEndCleanup] = [0, 0, null, null];

const isPanelMorphing = (panel) => Boolean(panel?.classList?.contains?.('fx-panel-morphing') || panel?.dataset?.fxMorphing === '1');
const getRafHost = () => { const hw = getHostWin(); return typeof hw?.requestAnimationFrame === 'function' ? hw : globalThis; };
const clearMorphEndHook = () => { morphEndCleanup?.(); morphEndCleanup = null; pendingMorphTabs = null; };
const cancelChipScrollRaf = () => {
  clearMorphEndHook();
  if (!chipScrollRafId) return;
  try { getRafHost().cancelAnimationFrame?.(chipScrollRafId); } catch { /* ignore */ }
  chipScrollRafId = 0;
};
function memBlobCacheGet(url, epoch = cacheEpoch()) {
  const key = `${epoch}:${url}`, val = memBlobCache.get(key);
  if (!val) return '';
  memBlobCache.delete(key); memBlobCache.set(key, val); return val;
}
function memBlobCacheSet(url, val, epoch = cacheEpoch()) {
  if (!url || typeof val !== 'string' || !val.startsWith('blob:')) return;
  const key = `${epoch}:${url}`;
  if (memBlobCache.has(key)) memBlobCache.delete(key);
  memBlobCache.set(key, val);
  while (memBlobCache.size > CG_TAB_BLOB_CACHE_LIMIT) memBlobCache.delete(memBlobCache.keys().next().value);
}

function isVerticalCharTabs(tabsEl) {
  if (!tabsEl) return false;
  try { if ((getHostWin()?.getComputedStyle || globalThis.getComputedStyle)?.(tabsEl)?.flexDirection === 'column') return true; } catch { /* ignore */ }
  return (tabsEl.scrollHeight || 0) > (tabsEl.clientHeight || 0) + 1 && (tabsEl.scrollWidth || 0) <= (tabsEl.clientWidth || 0) + 1;
}

function scheduleActiveChipScroll(tabsEl) {
  cancelChipScrollRaf();
  const panelEl = tabsEl?.closest?.('#fx-main-panel') || getHostDoc()?.getElementById?.('fx-main-panel');
  if (isPanelMorphing(panelEl)) {
    pendingMorphTabs = tabsEl;
    const onEnd = () => { const t = pendingMorphTabs; clearMorphEndHook(); if (t?.isConnected !== false) scheduleActiveChipScroll(t); };
    panelEl?.addEventListener?.('fx:panel-morph-end', onEnd);
    morphEndCleanup = () => panelEl?.removeEventListener?.('fx:panel-morph-end', onEnd);
    return;
  }
  const host = getRafHost();
  if (typeof host.requestAnimationFrame !== 'function') return;
  chipScrollRafId = host.requestAnimationFrame(() => {
    chipScrollRafId = 0;
    if (!tabsEl.isConnected) return;
    const activeChip = Array.from(tabsEl.querySelectorAll('.cg-chip')).find((el) => /** @type {HTMLElement} */ (el).dataset.char === cgState.curChar);
    if (!activeChip) return;
    const [tr, vr] = [activeChip.getBoundingClientRect(), tabsEl.getBoundingClientRect()];
    if (isVerticalCharTabs(tabsEl)) {
      if (vr.height > 0 && (tr.top < vr.top || tr.bottom > vr.bottom)) {
        try { activeChip.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); } catch { activeChip.scrollIntoView(false); }
      }
      return;
    }
    if (vr.width > 0 && (tr.left < vr.left || tr.right > vr.right)) {
      try { activeChip.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); } catch { activeChip.scrollIntoView(true); }
    }
  });
}

function readCgTabSnapshot() {
  try {
    const v = apiGetVariables({ type: 'chat' });
    if (v && typeof v === 'object') {
      cgState.cheatUnlock = Boolean(v.cg_cheat_unlock);
      return { real: v[LS_UNLOCK] && typeof v[LS_UNLOCK] === 'object' ? v[LS_UNLOCK] : {}, virt: v[LS_VIRTUAL] && typeof v[LS_VIRTUAL] === 'object' ? v[LS_VIRTUAL] : {}, cheat: cgState.cheatUnlock };
    }
  } catch { /* ignore */ }
  return { real: {}, virt: {}, cheat: Boolean(cgState.cheatUnlock) };
}

function getFilteredSortedChars(allChars) {
  const q = cgState.searchQuery;
  const list = q ? allChars.filter((c) => c.includes(q) || ((cgState.cgMap.角色[c]?.触发词) || [c]).join('').includes(q)) : allChars.slice();
  return list.sort((a, b) => getAffection(b) - getAffection(a));
}

function applyOptimisticVirtSnapshot(snapshot, charName, wantOpen) {
  const info = cgState.cgMap.角色?.[charName];
  if (!info) return;
  const virt = { ...(snapshot.virt || {}) }, limit = cgState.cgMap.编号上限 || 2;
  for (const form of info.形态 || []) for (const cat of ['SFW', 'NSFW']) {
    const k = uKey(charName, form, cat);
    if (!wantOpen) { delete virt[k]; continue; }
    const row = { ...(virt[k] || {}) };
    for (const s of cgState.cgMap.场景?.[cat] || []) if (!row[s]) row[s] = limit;
    virt[k] = row;
  }
  snapshot.virt = virt;
}

function syncCgSearchClear(doc = getHostDoc()) {
  const clr = doc?.getElementById('cg-search-clear');
  if (!clr) return;
  const hasText = Boolean(/** @type {HTMLInputElement | null} */ (doc?.getElementById('cg-search-input'))?.value);
  clr.classList.toggle('has-text', hasText); clr.hidden = !hasText; clr.style.display = hasText ? '' : 'none';
}

function syncCgHeader() {
  if (uiState.activeRootTab !== 'cg' || uiState.activeOverlayView || !uiHooks.isPanelVisible?.()) return;
  setHeaderState({
    title: 'CG图鉴', showBack: resolveViewShowBack('cg:main'),
    visibleSelectors: ['#cg-header-search-btn', '#cg-header-plus-btn'],
    searchPair: ['#cg-header-search-btn', '#cg-search-bar'], suppressTransition: true,
  });
}

async function resolveAndApplyImgSrc(img, url, epoch = cacheEpoch(), fallbackToUrl = false, gen = gridHydrateGen) {
  const cached = await getCgCached(url);
  if (gen !== gridHydrateGen || !img.isConnected) return;
  if (cached) memBlobCacheSet(url, cached, epoch);
  const nextSrc = cached || (fallbackToUrl ? url : '');
  if (nextSrc && img.src !== nextSrc) img.src = nextSrc;
}
async function hydrateGridThumbnails(epoch = cacheEpoch()) {
  const doc = getHostDoc();
  if (!doc) return;
  const gen = ++gridHydrateGen;
  await Promise.all(Array.from(doc.querySelectorAll('#cg-grid img[data-cg-src]')).map((node) => {
    const img = /** @type {HTMLImageElement} */ (node), url = img.dataset.cgSrc;
    return (!url || url.startsWith('data:') || (img.src.startsWith('blob:') && memBlobCacheGet(url, epoch) === img.src)) ? null : resolveAndApplyImgSrc(img, url, epoch, false, gen);
  }));
}

function buildModePanelHtml(allChars, chars, snapshot) {
  const noMatchHtml = renderEmptyState({ desc: '无匹配角色', className: 'cg-empty', compact: true });
  const moreTipHtml = chars.length ? '<div class="cg-more-tip">更多角色持续更新中……</div>' : '';
  const isProg = cgState.curMode === 'progress';
  let headHtml = '';
  if (isProg) {
    let [tu, tt] = [0, 0];
    for (const c of allChars) { const s = getCharStats(c, snapshot.real); tu += s.已解锁; tt += s.总数; }
    const pct = tt > 0 ? Math.round((tu / tt) * 100) : 0;
    headHtml = `<div class="cg-panel-bar" id="cg-panel-bar"><span class="cg-panel-title"><i class="fa-solid fa-chart-simple"></i> 原解锁进度</span><span class="cg-panel-pct">${pct}%</span><span class="cg-panel-sub">${tu}/${tt} 场景</span><i class="fa-solid fa-chevron-right cg-panel-arrow"></i></div>`;
  } else {
    const opened = allChars.filter((c) => isPreviewOpen(c, snapshot.virt)).length;
    headHtml = `<div class="cg-panel-bar" id="cg-panel-bar"><span class="cg-panel-title"><i class="fa-solid fa-key"></i> 满好感解锁</span><span class="cg-panel-sub">已开 ${opened} 人 · 好感≥${AFF_THRESHOLD}</span><i class="fa-solid fa-chevron-right cg-panel-arrow"></i></div>`;
  }
  const rowsHtml = chars.length ? chars.map((c) => {
    const [s, aff] = [getCharStats(c, snapshot.real), getAffection(c)];
    if (isProg) {
      const cp = s.总数 > 0 ? Math.round((s.已解锁 / s.总数) * 100) : 0;
      return `<div class="cg-char-row" data-char="${escHtml(c)}"><span class="cg-char-name">${escHtml(c)}</span><span class="cg-aff"><i class="fa-solid fa-heart"></i> ${aff}</span><span class="cg-char-bar"><i style="width:${cp}%"></i></span><span class="cg-char-num">${s.已解锁}/${s.总数}</span></div>`;
    }
    const [canUnlock, open] = [aff >= AFF_THRESHOLD, isPreviewOpen(c, snapshot.virt)];
    return `<div class="cg-char-row" data-char="${escHtml(c)}"><span class="cg-char-name">${escHtml(c)}</span><span class="cg-char-num">原解锁 ${s.已解锁}/${s.总数}</span><span class="cg-aff-badge${canUnlock ? ' hi' : ' lo'}"><i class="fa-solid fa-heart"></i> ${aff}</span><i class="cg-prev-ic fa-solid ${canUnlock ? 'fa-lock-open' : 'fa-lock'}" title="${canUnlock ? '满好感解锁' : '好感度不足，无法开启'}"></i><label class="cg-toggle" title="${open ? '关闭满好感解锁' : canUnlock ? '开启满好感解锁' : '好感度不足，无法开启'}"><input type="checkbox" data-char="${escHtml(c)}" ${open ? 'checked' : ''} ${canUnlock || open ? '' : 'disabled'}><span class="cg-slider"></span></label></div>`;
  }).join('') : noMatchHtml;
  return `${headHtml}<div class="cg-panel-drawer"><div class="cg-panel-drawer-inner"><div class="cg-char-list">${rowsHtml}${moreTipHtml}</div></div></div>`;
}

function syncModeSegButtons(doc) {
  doc.querySelectorAll('#cg-mode-seg button').forEach((b) => /** @type {HTMLElement} */ (b).classList.toggle('active', /** @type {HTMLElement} */ (b).dataset.mode === cgState.curMode));
}

function renderModePanelSection(doc, allChars, chars, snapshot) {
  const panel = doc.getElementById('cg-mode-panel');
  if (!panel) return;
  syncModeSegButtons(doc);
  const prevList = cgState.panelExpanded ? panel.querySelector('.cg-char-list') : null;
  const listScroll = prevList ? prevList.scrollTop : 0;
  panel.innerHTML = buildModePanelHtml(allChars, chars, snapshot);
  panel.classList.toggle('is-open', Boolean(cgState.panelExpanded));
  const listAfter = panel.querySelector('.cg-char-list');
  if (listAfter && listScroll) listAfter.scrollTop = listScroll;
}

function renderCgGridSection(doc, snapshot) {
  const grid = doc.getElementById('cg-grid');
  if (!grid) return;
  const [max, epoch] = [cgState.cgMap.编号上限 || 2, cacheEpoch()];
  const sepHtml = (tag) => `<div class="cg-sep"><span class="cg-sep-line"></span><span class="cg-sep-tag">${tag}</span><span class="cg-sep-line"></span></div>`;
  const sectionHtml = (cat) => (cgState.cgMap.场景[cat] || []).map((s) => {
    if (!isSceneUnlocked(cgState.curChar, cgState.curForm, cat, s, snapshot)) {
      return `<div class="cg-item locked"><i class="fa-solid fa-lock"></i><span>locked</span><div class="cg-item-label">${escHtml(s)}</div></div>`;
    }
    const url = imgUrl(cgState.curChar, cgState.curForm, cat, s, 1);
    const src = memBlobCacheGet(url, epoch) || url;
    return `<div class="cg-item unlocked" data-char="${escHtml(cgState.curChar)}" data-form="${escHtml(cgState.curForm)}" data-cat="${cat}" data-scene="${escHtml(s)}" data-n="1"><img data-cg-src="${escHtml(url)}" src="${escHtml(src)}" alt="${escHtml(s)}" loading="lazy" decoding="async">${max > 1 ? `<div class="cg-switch">1/${max}</div>` : ''}<div class="cg-item-label">${escHtml(s)}</div></div>`;
  }).join('');
  const gridKey = `${cgState.curChar || ''}::${cgState.curForm || ''}`;
  const gridChanged = grid.dataset.cgRenderKey !== gridKey;
  grid.dataset.cgRenderKey = gridKey;
  const hasScenes = ((cgState.cgMap.场景?.SFW?.length || 0) + (cgState.cgMap.场景?.NSFW?.length || 0)) > 0;
  grid.innerHTML = hasScenes ? (sepHtml('SFW') + sectionHtml('SFW') + sepHtml('NSFW') + sectionHtml('NSFW')) : renderEmptyState({ desc: '暂无场景', className: 'cg-empty', compact: true });
  const playAnim = gridChanged && !isPanelMorphing(doc.getElementById('fx-main-panel'));
  grid.classList.toggle('cg-grid-anim', playAnim); if (playAnim) armAnimClassCleanup(grid, 'cg-grid-anim', 340);
  hydrateGridThumbnails(epoch);
}

function refreshModePanelScoped(doc, { charName = '', wantOpen = false } = {}) {
  const allChars = cgState.characters || Object.keys(cgState.cgMap.角色 || {});
  const chars = getFilteredSortedChars(allChars);
  if (!cgState.curChar || !chars.length) { renderCgTab(); return; }
  const snapshot = readCgTabSnapshot();
  if (charName) applyOptimisticVirtSnapshot(snapshot, charName, wantOpen);
  renderModePanelSection(doc, allChars, chars, snapshot);
  if (charName && charName === cgState.curChar && !snapshot.cheat) renderCgGridSection(doc, snapshot);
}

export function renderCgTab() {
  const doc = getHostDoc();
  if (!doc || !doc.getElementById('fx-view-cg')) return;
  syncCgSearchClear(doc);
  const snapshot = readCgTabSnapshot();
  const cheatSwitch = /** @type {HTMLInputElement | null} */ (doc.getElementById('cg-cheat-switch'));
  if (cheatSwitch) cheatSwitch.checked = cgState.cheatUnlock;
  const allChars = cgState.characters || Object.keys(cgState.cgMap.角色 || {});
  if (!cgState.curChar) cgState.curChar = allChars[0] || null;
  if (!cgState.curChar) return;
  const chars = getFilteredSortedChars(allChars);
  if (!chars.includes(cgState.curChar)) cgState.curChar = chars.length ? chars[0] : null;
  const [tabsShell, tabsEl, expandBtn] = [doc.getElementById('cg-char-tabs-shell'), doc.getElementById('cg-char-tabs'), doc.getElementById('cg-char-tabs-expand')];
  const [contribEl, ft, panel, grid] = [doc.getElementById('cg-contrib'), doc.getElementById('cg-form-tabs'), doc.getElementById('cg-mode-panel'), doc.getElementById('cg-grid')];
  if (!tabsEl || !ft || !panel || !grid) return;

  if (!cgState.curChar) {
    syncModeSegButtons(doc);
    tabsEl.innerHTML = ''; ft.innerHTML = ''; ft.style.display = 'none';
    if (expandBtn) expandBtn.style.display = 'none';
    tabsShell?.classList.remove('is-expanded');
    if (contribEl) { contribEl.style.display = 'none'; contribEl.innerHTML = ''; }
    panel.innerHTML = ''; panel.style.display = 'none';
    grid.innerHTML = renderEmptyState({ desc: '没有匹配的角色', className: 'cg-empty', compact: true });
    syncCgHeader();
    return;
  }

  const info = cgState.cgMap.角色[cgState.curChar];
  if (!cgState.curForm || !(info.形态 || []).includes(cgState.curForm)) cgState.curForm = (info.形态 || ['默认'])[0];
  panel.style.display = ''; renderModePanelSection(doc, allChars, chars, snapshot);
  tabsEl.innerHTML = chars.map((c) => `<button type="button" class="cg-chip${c === cgState.curChar ? ' active' : ''}" data-char="${escHtml(c)}" draggable="false">${escHtml(c)}</button>`).join('');
  if (expandBtn) {
    expandBtn.style.display = chars.length > 3 ? 'inline-flex' : 'none';
    expandBtn.title = uiState.cgCharTabsExpanded ? '收起角色列表' : `展开全部角色（共 ${chars.length} 位）`;
  }
  tabsShell?.classList.toggle('is-expanded', Boolean(uiState.cgCharTabsExpanded && chars.length > 3));
  scheduleActiveChipScroll(tabsEl);
  const contribs = (info.贡献人 || []).filter(Boolean);
  if (contribEl) {
    contribEl.style.display = contribs.length ? '' : 'none';
    contribEl.innerHTML = contribs.length ? '<span class="cg-contrib-label"><i class="fa-solid fa-palette"></i> 贡献者：</span>' + contribs.map((n) => `<span class="cg-contrib-name">${escHtml(n)}</span>`).join('<span class="cg-contrib-dot">·</span>') : '';
  }
  const forms = info.形态 || ['默认'];
  ft.style.display = forms.length > 1 ? '' : 'none';
  ft.innerHTML = forms.map((f) => `<button type="button" class="cg-chip${f === cgState.curForm ? ' active' : ''}" data-form="${escHtml(f)}" draggable="false">${escHtml(f)}</button>`).join('');
  renderCgGridSection(doc, snapshot);
  syncCgHeader();
}

export function openCGGallery(charName) {
  const matched = charName ? (cgState.cgMap.角色[charName] ? charName : matchCGCharacter(charName)) : null;
  uiState.preserveHomeRoot = resolveNavTopology() === 'ios';
  try { openTerminalPanel({ tab: 'cg', cgCharacter: matched || null, skipUnauth: true }); } finally { uiState.preserveHomeRoot = false; }
}

export function bindCgTabEvents(disposables) {
  const [p$, doc] = [getJQ(), getHostDoc()];
  if (!p$ || !doc) return;
  const store = disposables || new DisposableStore();
  store.add(() => { cancelChipScrollRaf(); memBlobCache.clear(); gridHydrateGen++; });
  cgState.cheatUnlock = readCheatUnlock();
  if (cgState.cheatUnlock) { p$('#cg-cheat-row').css('display', 'flex'); p$('#cg-cheat-switch').prop('checked', true); }

  store.listen(doc.getElementById('cg-check-update'), 'click', (e) => { e.stopPropagation(); closeAllHdrPopovers(false); checkCgUpdates(); });
  store.listen(doc.getElementById('cg-clear-cache'), 'click', (e) => { e.stopPropagation(); closeAllHdrPopovers(false); memBlobCache.clear(); clearCgImgCache(); });
  bindToggleSearchBar({
    btnSel: '#cg-header-search-btn', barSel: '#cg-search-bar', inputSel: '#cg-search-input', clearSel: '#cg-search-clear',
    focusDelay: 40, disposables: store, onToggle: () => { syncCgSearchClear(doc); syncCgHeader(); },
    onSearch: (raw) => {
      const v = String(raw || '').replace(/\s+/g, '').toLowerCase();
      if (v === '上上下下左右左右ba' || v === '↑↑↓↓←→←→ba' || v === 'ssxxzyzyba' || v === 'uuddlrlrba') {
        p$('#cg-search-input').val(''); syncCgSearchClear(doc); cgState.searchQuery = ''; renderCgTab();
        p$('#cg-cheat-row').css('display', 'flex'); p$('#cg-cheat-switch').prop('checked', cgState.cheatUnlock);
        showToast('作弊码已生效', { type: 'success' });
        return;
      }
      cgState.searchQuery = String(raw || '').trim();
      renderCgTab();
    },
  });
  store.listen(doc.getElementById('cg-search-input'), 'input', () => syncCgSearchClear(doc));
  syncCgSearchClear(doc);

  store.listen(doc.getElementById('cg-cheat-switch'), 'change', async function () {
    cgState.cheatUnlock = Boolean(this.checked);
    await writeCheatUnlock(cgState.cheatUnlock);
    showToast(cgState.cheatUnlock ? '已开启作弊模式：全部 CG 已解锁' : '已关闭作弊模式', { type: cgState.cheatUnlock ? 'success' : 'info' });
    if (cgState.curChar) renderCgGridSection(doc, readCgTabSnapshot());
    else renderCgTab();
    if (!cgState.cheatUnlock) p$('#cg-cheat-row').hide();
  });
  store.listen(doc.getElementById('cg-mode-seg'), 'click', (e) => {
    const nextMode = asElement(e.target)?.closest?.('button')?.getAttribute('data-mode');
    if (!nextMode || nextMode === cgState.curMode) return;
    cgState.curMode = nextMode;
    refreshModePanelScoped(doc);
  });

  const modePanelEl = doc.getElementById('cg-mode-panel');
  store.listen(modePanelEl, 'click', (e) => {
    const t = asElement(e.target);
    if (!t) return;
    if (t.closest('#cg-panel-bar')) { cgState.panelExpanded = !cgState.panelExpanded; modePanelEl.classList.toggle('is-open', cgState.panelExpanded); return; }
    const c = !t.closest('.cg-toggle') ? t.closest('.cg-char-row')?.getAttribute('data-char') : null;
    if (c && cgState.cgMap.角色[c]) { cgState.curChar = c; cgState.curForm = (cgState.cgMap.角色[c].形态 || ['默认'])[0]; renderCgTab(); }
  });
  store.listen(modePanelEl, 'change', (e) => {
    const input = /** @type {HTMLInputElement | null} */ (asElement(e.target)?.closest?.('.cg-toggle input'));
    const c = input?.getAttribute('data-char');
    if (!input || !c) return;
    const wantOpen = Boolean(input.checked);
    if (wantOpen && getAffection(c) < AFF_THRESHOLD) { input.checked = false; showToast(`${c} 的好感度不足 ${AFF_THRESHOLD}，无法开启`, { type: 'warning' }); return; }
    if (wantOpen) unlockAllForCharacter(c, true); else closePreviewForCharacter(c);
    showToast(`已${wantOpen ? '开启' : '关闭'} ${c} 的满好感解锁`, { type: wantOpen ? 'success' : 'info' });
    refreshModePanelScoped(doc, { charName: c, wantOpen });
  });

  store.listen(doc.getElementById('cg-char-tabs-expand'), 'click', (e) => {
    e.stopPropagation();
    uiState.cgCharTabsExpanded = !uiState.cgCharTabsExpanded;
    doc.getElementById('cg-char-tabs-shell')?.classList.toggle('is-expanded', uiState.cgCharTabsExpanded);
    doc.getElementById('cg-char-tabs-expand')?.setAttribute('title', uiState.cgCharTabsExpanded ? '收起角色列表' : '展开全部角色');
  });
  const [charTabsEl, formTabsEl] = [doc.getElementById('cg-char-tabs'), doc.getElementById('cg-form-tabs')];
  store.listen(charTabsEl, 'click', (e) => {
    const c = asElement(e.target)?.closest?.('.cg-chip')?.getAttribute('data-char');
    if (!c || !cgState.cgMap.角色[c]) return;
    cgState.curChar = c; cgState.curForm = (cgState.cgMap.角色[c].形态 || ['默认'])[0];
    if (uiState.cgCharTabsExpanded) { uiState.cgCharTabsExpanded = false; doc.getElementById('cg-char-tabs-shell')?.classList.remove('is-expanded'); }
    renderCgTab();
  });
  store.listen(formTabsEl, 'click', (e) => { const f = asElement(e.target)?.closest?.('.cg-chip')?.getAttribute('data-form'); if (f) { cgState.curForm = f; renderCgTab(); } });
  store.listen(charTabsEl, 'wheel', (e) => { if (isVerticalCharTabs(charTabsEl)) e.stopImmediatePropagation?.(); }, { passive: true });
  store.listen(charTabsEl, 'pointerdown', (e) => { if (isVerticalCharTabs(charTabsEl)) e.stopImmediatePropagation?.(); });
  bindHorizontalDragScroll(charTabsEl, store); bindHorizontalDragScroll(formTabsEl, store);

  const gridEl = doc.getElementById('cg-grid');
  if (!gridEl) return;
  const handleSwitch = (sw) => {
    const item = sw.closest('.cg-item');
    if (!item) return;
    const max = cgState.cgMap.编号上限 || 2;
    const n = (parseInt(item.getAttribute('data-n') || '1', 10) >= max) ? 1 : parseInt(item.getAttribute('data-n') || '1', 10) + 1;
    item.setAttribute('data-n', String(n));
    const url = imgUrl(item.getAttribute('data-char'), item.getAttribute('data-form'), item.getAttribute('data-cat'), item.getAttribute('data-scene'), n);
    const img = item.querySelector('img');
    if (img) {
      img.dataset.cgSrc = url; delete img.dataset.cgBlobFallback;
      const memHit = memBlobCacheGet(url);
      if (memHit) img.src = memHit; else resolveAndApplyImgSrc(img, url, cacheEpoch(), true);
    }
    sw.textContent = `${n}/${max}`;
  };
  store.listen(gridEl, 'error', (e) => {
    if (!isImgElement(e.target)) return;
    const [img, cgSrc] = [e.target, e.target.dataset.cgSrc];
    if (cgSrc && img.src.startsWith('blob:') && img.dataset.cgBlobFallback !== '1') {
      img.dataset.cgBlobFallback = '1';
      memBlobCache.delete(`${cacheEpoch()}:${cgSrc}`);
      resolveAndApplyImgSrc(img, cgSrc, cacheEpoch(), true).catch(() => { if (img.isConnected) img.src = cgSrc; });
      return;
    }
    img.style.opacity = '0.15';
  }, true);
  store.listen(gridEl, 'click', (e) => {
    const t = asElement(e.target);
    if (!t) return;
    const sw = t.closest('.cg-switch');
    if (sw) { e.stopPropagation(); handleSwitch(sw); return; }
    const card = t.closest('.cg-item.unlocked');
    if (card) uiHooks.showCgViewer(imgUrl(card.getAttribute('data-char'), card.getAttribute('data-form'), card.getAttribute('data-cat'), card.getAttribute('data-scene'), parseInt(card.getAttribute('data-n') || '1', 10) || 1));
  });
}
