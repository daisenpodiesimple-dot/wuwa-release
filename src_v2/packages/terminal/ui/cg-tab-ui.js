/**
 * @file cg-tab-ui.js
 * @description 终端内置「CG图鉴」页签 UI：三级解锁、科乐美秘籍、好感度降序、角色横向拖拽+向下展开抽屉与三列网格
 */

import { escHtml, asElement, isImgElement, DisposableStore } from '../../../shared/utils/dom.js';
import { AFF_THRESHOLD } from '../data/cg-embedded-map.js';
import { getHostDoc, getJQ } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import {
  cgState, imgUrl, getCgCached, clearCgImgCache, readCheatUnlock, writeCheatUnlock, isSceneUnlocked,
  getCharStats, isPreviewOpen, unlockAllForCharacter, closePreviewForCharacter, matchCGCharacter, getAffection, checkCgUpdates,
} from '../core/cg-store.js';
import { openTerminalPanel } from './shell-layout.js';
import { setHeaderState } from './shell/shell-header.js';
import { bindHorizontalDragScroll } from './kit/gestures.js';
import { bindToggleSearchBar } from './kit/overlay.js';
import { renderEmptyState } from './kit/list-widgets.js';
import { showToast } from './kit/toast.js';

function syncCgHeader() {
  if (uiState.activeRootTab !== 'cg' || uiState.activeOverlayView || !uiHooks.isPanelVisible?.()) return;
  setHeaderState({
    title: 'CG图鉴',
    visibleSelectors: ['#cg-header-search-btn', '#cg-header-plus-btn'],
    searchPair: ['#cg-header-search-btn', '#cg-search-bar'],
    suppressTransition: true,
  });
}

async function hydrateGridThumbnails() {
  const doc = getHostDoc();
  if (!doc) return;
  for (const node of doc.querySelectorAll('#cg-grid img[data-cg-src]')) {
    const img = /** @type {HTMLImageElement} */ (node);
    const url = img.dataset.cgSrc;
    if (!url || url.startsWith('data:')) continue;
    const cached = await getCgCached(url);
    if (cached && img.isConnected && img.src !== cached) img.src = cached;
  }
}

function buildModePanelHtml(allChars, chars) {
  const noMatchHtml = renderEmptyState({ desc: '无匹配角色', className: 'cg-empty', compact: true });
  const moreTipHtml = chars.length ? '<div class="cg-more-tip">更多角色持续更新中……</div>' : '';
  const isProg = cgState.curMode === 'progress';
  let headHtml = '';
  if (isProg) {
    let [tu, tt] = [0, 0];
    for (const c of allChars) { const s = getCharStats(c); tu += s.已解锁; tt += s.总数; }
    const pct = tt > 0 ? Math.round((tu / tt) * 100) : 0;
    headHtml = `<div class="cg-panel-bar" id="cg-panel-bar"><span class="cg-panel-title"><i class="fa-solid fa-chart-simple"></i> 原解锁进度</span><span class="cg-panel-pct">${pct}%</span><span class="cg-panel-sub">${tu}/${tt} 场景</span><i class="fa-solid fa-chevron-right cg-panel-arrow"></i></div>`;
  } else {
    let opened = 0;
    for (const c of allChars) if (isPreviewOpen(c)) opened++;
    headHtml = `<div class="cg-panel-bar" id="cg-panel-bar"><span class="cg-panel-title"><i class="fa-solid fa-key"></i> 满好感解锁</span><span class="cg-panel-sub">已开 ${opened} 人 · 好感≥${AFF_THRESHOLD}</span><i class="fa-solid fa-chevron-right cg-panel-arrow"></i></div>`;
  }
  const rowsHtml = chars.length ? chars.map((c) => {
    const [s, aff] = [getCharStats(c), getAffection(c)];
    if (isProg) {
      const cp = s.总数 > 0 ? Math.round((s.已解锁 / s.总数) * 100) : 0;
      return `<div class="cg-char-row" data-char="${escHtml(c)}"><span class="cg-char-name">${escHtml(c)}</span><span class="cg-aff"><i class="fa-solid fa-heart"></i> ${aff}</span><span class="cg-char-bar"><i style="width:${cp}%"></i></span><span class="cg-char-num">${s.已解锁}/${s.总数}</span></div>`;
    }
    const [canUnlock, open] = [aff >= AFF_THRESHOLD, isPreviewOpen(c)];
    return `<div class="cg-char-row" data-char="${escHtml(c)}"><span class="cg-char-name">${escHtml(c)}</span><span class="cg-char-num">原解锁 ${s.已解锁}/${s.总数}</span><span class="cg-aff-badge${canUnlock ? ' hi' : ' lo'}"><i class="fa-solid fa-heart"></i> ${aff}</span><i class="cg-prev-ic fa-solid ${canUnlock ? 'fa-lock-open' : 'fa-lock'}" title="${canUnlock ? '满好感解锁' : '好感度不足，无法开启'}"></i><label class="cg-toggle" title="${open ? '关闭满好感解锁' : canUnlock ? '开启满好感解锁' : '好感度不足，无法开启'}"><input type="checkbox" data-char="${escHtml(c)}" ${open ? 'checked' : ''} ${canUnlock || open ? '' : 'disabled'}><span class="cg-slider"></span></label></div>`;
  }).join('') : noMatchHtml;
  return `${headHtml}<div class="cg-panel-drawer"><div class="cg-panel-drawer-inner"><div class="cg-char-list">${rowsHtml}${moreTipHtml}</div></div></div>`;
}

export function renderCgTab() {
  const doc = getHostDoc();
  if (!doc || !doc.getElementById('fx-view-cg')) return;

  try { cgState.cheatUnlock = readCheatUnlock(); } catch { /* ignore */ }
  const allChars = cgState.characters || Object.keys(cgState.cgMap.角色 || {});
  if (!cgState.curChar) cgState.curChar = allChars[0] || null;
  if (!cgState.curChar) return;

  doc.querySelectorAll('#cg-mode-seg button').forEach((b) => {
    const btn = /** @type {HTMLElement} */ (b);
    btn.classList.toggle('active', btn.dataset.mode === cgState.curMode);
  });

  const q = cgState.searchQuery;
  const chars = (q
    ? allChars.filter((c) => {
        const trigs = ((cgState.cgMap.角色[c]?.触发词) || [c]).join('');
        return c.includes(q) || trigs.includes(q);
      })
    : allChars.slice()
  ).sort((a, b) => getAffection(b) - getAffection(a));
  if (!chars.includes(cgState.curChar)) cgState.curChar = chars.length ? chars[0] : null;

  const tabsShell = doc.getElementById('cg-char-tabs-shell');
  const tabsEl = doc.getElementById('cg-char-tabs');
  const expandBtn = doc.getElementById('cg-char-tabs-expand');
  const contribEl = doc.getElementById('cg-contrib');
  const ft = doc.getElementById('cg-form-tabs');
  const panel = doc.getElementById('cg-mode-panel');
  const grid = doc.getElementById('cg-grid');
  if (!tabsEl || !ft || !panel || !grid) return;

  if (!cgState.curChar) {
    const emptyHtml = renderEmptyState({ desc: '没有匹配的角色', className: 'cg-empty', compact: true });
    tabsEl.innerHTML = '';
    if (expandBtn) expandBtn.style.display = 'none';
    tabsShell?.classList.remove('is-expanded');
    if (contribEl) { contribEl.style.display = 'none'; contribEl.innerHTML = ''; }
    ft.innerHTML = '';
    ft.style.display = 'none';
    panel.innerHTML = emptyHtml;
    grid.innerHTML = emptyHtml;
    syncCgHeader();
    return;
  }

  const info = cgState.cgMap.角色[cgState.curChar];
  if (!cgState.curForm || !(info.形态 || []).includes(cgState.curForm)) cgState.curForm = (info.形态 || ['默认'])[0];

  const listScroll = (panel.querySelector('.cg-char-list') || { scrollTop: 0 }).scrollTop;
  panel.innerHTML = buildModePanelHtml(allChars, chars);
  panel.classList.toggle('is-open', Boolean(cgState.panelExpanded));
  const listAfter = panel.querySelector('.cg-char-list');
  if (listAfter && listScroll) listAfter.scrollTop = listScroll;

  tabsEl.innerHTML = chars.map((c) => `<button type="button" class="cg-chip${c === cgState.curChar ? ' active' : ''}" data-char="${escHtml(c)}" draggable="false">${escHtml(c)}</button>`).join('');
  if (expandBtn) {
    expandBtn.style.display = chars.length > 3 ? 'inline-flex' : 'none';
    expandBtn.title = uiState.cgCharTabsExpanded ? '收起角色列表' : `展开全部角色（共 ${chars.length} 位）`;
  }
  tabsShell?.classList.toggle('is-expanded', Boolean(uiState.cgCharTabsExpanded && chars.length > 3));

  let activeChip = null;
  tabsEl.querySelectorAll('.cg-chip').forEach((el) => { if (/** @type {HTMLElement} */ (el).dataset.char === cgState.curChar) activeChip = el; });
  if (activeChip) {
    const [tr, vr] = [activeChip.getBoundingClientRect(), tabsEl.getBoundingClientRect()];
    if (vr.width > 0 && (tr.left < vr.left || tr.right > vr.right)) {
      try { activeChip.scrollIntoView({ inline: 'center', block: 'nearest', behavior: 'smooth' }); } catch { activeChip.scrollIntoView(true); }
    }
  }

  const contribs = (info.贡献人 || []).filter(Boolean);
  if (contribEl) {
    if (contribs.length) {
      contribEl.style.display = '';
      contribEl.innerHTML = '<span class="cg-contrib-label"><i class="fa-solid fa-palette"></i> 贡献者：</span>' +
        contribs.map((n) => `<span class="cg-contrib-name">${escHtml(n)}</span>`).join('<span class="cg-contrib-dot">·</span>');
    } else {
      contribEl.style.display = 'none';
      contribEl.innerHTML = '';
    }
  }

  const forms = info.形态 || ['默认'];
  ft.style.display = forms.length > 1 ? '' : 'none';
  ft.innerHTML = forms.map((f) => `<button type="button" class="cg-chip${f === cgState.curForm ? ' active' : ''}" data-form="${escHtml(f)}" draggable="false">${escHtml(f)}</button>`).join('');

  const max = cgState.cgMap.编号上限 || 2;
  const sepHtml = (tag) => `<div class="cg-sep"><span class="cg-sep-line"></span><span class="cg-sep-tag">${tag}</span><span class="cg-sep-line"></span></div>`;
  const sectionHtml = (cat) => (cgState.cgMap.场景[cat] || []).map((s) => {
    if (!isSceneUnlocked(cgState.curChar, cgState.curForm, cat, s)) {
      return `<div class="cg-item locked"><i class="fa-solid fa-lock"></i><span>locked</span><div class="cg-item-label">${escHtml(s)}</div></div>`;
    }
    const url = imgUrl(cgState.curChar, cgState.curForm, cat, s, 1);
    return `<div class="cg-item unlocked" data-char="${escHtml(cgState.curChar)}" data-form="${escHtml(cgState.curForm)}" data-cat="${cat}" data-scene="${escHtml(s)}" data-n="1"><img data-cg-src="${escHtml(url)}" src="${escHtml(url)}" alt="${escHtml(s)}" loading="lazy">${max > 1 ? `<div class="cg-switch">1/${max}</div>` : ''}<div class="cg-item-label">${escHtml(s)}</div></div>`;
  }).join('');

  const gridKey = `${cgState.curChar || ''}::${cgState.curForm || ''}`;
  const gridChanged = grid.dataset.cgRenderKey !== gridKey;
  grid.dataset.cgRenderKey = gridKey;
  const hasScenes = ((cgState.cgMap.场景?.SFW?.length || 0) + (cgState.cgMap.场景?.NSFW?.length || 0)) > 0;
  grid.innerHTML = hasScenes
    ? (sepHtml('SFW') + sectionHtml('SFW') + sepHtml('NSFW') + sectionHtml('NSFW'))
    : renderEmptyState({ desc: '暂无场景', className: 'cg-empty', compact: true });
  if (gridChanged) {
    grid.classList.remove('cg-grid-anim');
    void grid.offsetWidth;
    grid.classList.add('cg-grid-anim');
  }
  syncCgHeader();
  hydrateGridThumbnails();
}

export function openCGGallery(charName) {
  const matched = charName ? (cgState.cgMap.角色[charName] ? charName : matchCGCharacter(charName)) : null;
  openTerminalPanel({ tab: 'cg', cgCharacter: matched || null, skipUnauth: true });
}

export function bindCgTabEvents(disposables) {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc) return;
  const store = disposables || new DisposableStore();

  cgState.cheatUnlock = readCheatUnlock();
  if (cgState.cheatUnlock) { p$('#cg-cheat-row').css('display', 'flex'); p$('#cg-cheat-switch').prop('checked', true); }

  store.listen(doc.getElementById('cg-check-update'), 'click', (e) => { e.stopPropagation(); checkCgUpdates(); });
  store.listen(doc.getElementById('cg-clear-cache'), 'click', (e) => { e.stopPropagation(); clearCgImgCache(); });

  bindToggleSearchBar({
    btnSel: '#cg-header-search-btn', barSel: '#cg-search-bar', inputSel: '#cg-search-input', clearSel: '#cg-search-clear',
    focusDelay: 40, onToggle: () => syncCgHeader(),
    onSearch: (raw) => {
      const v = String(raw || '').replace(/\s+/g, '').toLowerCase();
      if (v === '上上下下左右左右ba' || v === '↑↑↓↓←→←→ba' || v === 'ssxxzyzyba' || v === 'uuddlrlrba') {
        p$('#cg-search-input').val(''); p$('#cg-search-clear').hide(); cgState.searchQuery = ''; renderCgTab();
        p$('#cg-cheat-row').css('display', 'flex'); p$('#cg-cheat-switch').prop('checked', cgState.cheatUnlock);
        showToast('作弊码已生效', { type: 'success' });
        return;
      }
      cgState.searchQuery = String(raw || '').trim();
      renderCgTab();
    },
  });

  store.listen(doc.getElementById('cg-cheat-switch'), 'change', async function () {
    cgState.cheatUnlock = Boolean(this.checked);
    await writeCheatUnlock(cgState.cheatUnlock);
    showToast(cgState.cheatUnlock ? '已开启作弊模式：全部 CG 已解锁' : '已关闭作弊模式', { type: cgState.cheatUnlock ? 'success' : 'info' });
    renderCgTab();
    if (!cgState.cheatUnlock) p$('#cg-cheat-row').hide();
  });

  store.listen(doc.getElementById('cg-mode-seg'), 'click', (e) => {
    const btn = asElement(e.target)?.closest?.('button');
    if (!btn) return;
    cgState.curMode = btn.getAttribute('data-mode') || 'progress';
    renderCgTab();
  });

  const modePanelEl = doc.getElementById('cg-mode-panel');
  store.listen(modePanelEl, 'click', (e) => {
    const t = asElement(e.target);
    if (!t) return;
    if (t.closest('#cg-panel-bar')) { cgState.panelExpanded = !cgState.panelExpanded; modePanelEl.classList.toggle('is-open', cgState.panelExpanded); return; }
    const row = t.closest('.cg-char-row');
    const c = row && !t.closest('.cg-toggle') ? row.getAttribute('data-char') : null;
    if (c && cgState.cgMap.角色[c]) { cgState.curChar = c; cgState.curForm = (cgState.cgMap.角色[c].形态 || ['默认'])[0]; renderCgTab(); }
  });
  store.listen(modePanelEl, 'change', (e) => {
    const input = /** @type {HTMLInputElement | null} */ (asElement(e.target)?.closest?.('.cg-toggle input'));
    const c = input?.getAttribute('data-char');
    if (!input || !c) return;
    if (input.checked) {
      if (getAffection(c) < AFF_THRESHOLD) { input.checked = false; showToast(`${c} 的好感度不足 ${AFF_THRESHOLD}，无法开启`, { type: 'warning' }); return; }
      unlockAllForCharacter(c, true);
      showToast(`已开启 ${c} 的满好感解锁`, { type: 'success' });
    } else {
      closePreviewForCharacter(c);
      showToast(`已关闭 ${c} 的满好感解锁`, { type: 'info' });
    }
    renderCgTab();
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
  store.listen(formTabsEl, 'click', (e) => {
    const chip = asElement(e.target)?.closest?.('.cg-chip');
    if (chip) { cgState.curForm = chip.getAttribute('data-form') || '默认'; renderCgTab(); }
  });
  bindHorizontalDragScroll(charTabsEl, store);
  bindHorizontalDragScroll(formTabsEl, store);

  const gridEl = doc.getElementById('cg-grid');
  if (gridEl) {
    store.listen(gridEl, 'error', (e) => { if (isImgElement(e.target)) e.target.style.opacity = '0.15'; }, true);
    store.listen(gridEl, 'click', (e) => {
      const t = asElement(e.target);
      if (!t) return;
      const sw = t.closest('.cg-switch');
      if (sw) {
        e.stopPropagation();
        const item = sw.closest('.cg-item');
        if (!item) return;
        const max = cgState.cgMap.编号上限 || 2;
        const n = (parseInt(item.getAttribute('data-n') || '1', 10) >= max) ? 1 : parseInt(item.getAttribute('data-n') || '1', 10) + 1;
        item.setAttribute('data-n', String(n));
        const url = imgUrl(item.getAttribute('data-char'), item.getAttribute('data-form'), item.getAttribute('data-cat'), item.getAttribute('data-scene'), n);
        const img = item.querySelector('img');
        if (img) getCgCached(url).then((c) => { if (img.isConnected) img.src = c || url; });
        sw.textContent = `${n}/${max}`;
        return;
      }
      const card = t.closest('.cg-item.unlocked');
      if (card) uiHooks.showCgViewer(imgUrl(card.getAttribute('data-char'), card.getAttribute('data-form'), card.getAttribute('data-cat'), card.getAttribute('data-scene'), parseInt(card.getAttribute('data-n') || '1', 10) || 1));
    });
  }
}
