/**
 * @file cg-tab-ui.js
 * @description 终端内置「CG图鉴」页签 UI：三级解锁、科乐美秘籍、好感度降序、角色横向拖拽+向下展开抽屉与三列网格
 */

import { escHtml, isImgElement } from '../../../shared/utils/dom.js';
import { AFF_THRESHOLD } from '../data/cg-embedded-map.js';
import { getHostDoc, getJQ, notify } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import {
  cgState,
  imgUrl,
  getCgCached,
  clearCgImgCache,
  readCheatUnlock,
  writeCheatUnlock,
  isSceneUnlocked,
  getCharStats,
  isPreviewOpen,
  unlockAllForCharacter,
  closePreviewForCharacter,
  matchCGCharacter,
  getAffection,
  checkCgUpdates,
} from '../core/cg-store.js';
import { openTerminalPanel } from './shell-layout.js';
import { bindHorizontalDragScroll } from './drag-tabs-helper.js';

async function hydrateGridThumbnails() {
  const doc = getHostDoc();
  if (!doc) return;
  const imgs = doc.querySelectorAll('#cg-grid img[data-cg-src]');
  for (const node of imgs) {
    const img = /** @type {HTMLImageElement} */ (node);
    const url = img.dataset.cgSrc;
    if (!url || url.startsWith('data:')) continue;
    const cached = await getCgCached(url);
    if (cached && img.isConnected && img.src !== cached) img.src = cached;
  }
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
        const ci = cgState.cgMap.角色[c];
        const trigs = ((ci && ci.触发词) || [c]).join('');
        return c.includes(q) || trigs.includes(q);
      })
    : allChars.slice()
  ).sort((a, b) => getAffection(b) - getAffection(a));

  if (!chars.includes(cgState.curChar)) cgState.curChar = chars.length ? chars[0] : null;

  const tabsShell = doc.getElementById('cg-char-tabs-shell');
  const tabsEl = doc.getElementById('cg-char-tabs');
  const drawerGrid = doc.getElementById('cg-char-drawer-grid');
  const expandBtn = doc.getElementById('cg-char-tabs-expand');
  const contribEl = doc.getElementById('cg-contrib');
  const ft = doc.getElementById('cg-form-tabs');
  const panel = doc.getElementById('cg-mode-panel');
  const grid = doc.getElementById('cg-grid');
  if (!tabsEl || !ft || !panel || !grid) return;

  if (!cgState.curChar) {
    tabsEl.innerHTML = '';
    if (drawerGrid) drawerGrid.innerHTML = '';
    if (expandBtn) expandBtn.style.display = 'none';
    if (tabsShell) tabsShell.classList.remove('is-expanded');
    if (contribEl) { contribEl.style.display = 'none'; contribEl.innerHTML = ''; }
    ft.innerHTML = '';
    ft.style.display = 'none';
    panel.innerHTML = '<div class="cg-empty">没有匹配的角色</div>';
    grid.innerHTML = '<div class="cg-empty">没有匹配的角色</div>';
    return;
  }

  const info = cgState.cgMap.角色[cgState.curChar];
  if (!cgState.curForm || !(info.形态 || []).includes(cgState.curForm)) {
    cgState.curForm = (info.形态 || ['默认'])[0];
  }

  const listScroll = (panel.querySelector('.cg-char-list') || { scrollTop: 0 }).scrollTop;
  let ph = '';
  if (cgState.curMode === 'progress') {
    let tu = 0;
    let tt = 0;
    for (const c of allChars) {
      const s = getCharStats(c);
      tu += s.已解锁;
      tt += s.总数;
    }
    const pct = tt > 0 ? Math.round((tu / tt) * 100) : 0;
    ph = `<div class="cg-panel-bar" id="cg-panel-bar"><span class="cg-panel-title"><i class="fa-solid fa-chart-simple"></i> 原解锁进度</span><span class="cg-panel-pct">${pct}%</span><span class="cg-panel-sub">${tu}/${tt} 场景</span><i class="fa-solid fa-chevron-right cg-panel-arrow"></i></div>`;
    ph += `<div class="cg-panel-drawer"><div class="cg-panel-drawer-inner"><div class="cg-char-list">${chars.length ? chars.map((c) => {
      const s = getCharStats(c);
      const cp = s.总数 > 0 ? Math.round((s.已解锁 / s.总数) * 100) : 0;
      const aff = getAffection(c);
      return `<div class="cg-char-row" data-char="${escHtml(c)}"><span class="cg-char-name">${escHtml(c)}</span><span class="cg-aff"><i class="fa-solid fa-heart"></i> ${aff}</span><span class="cg-char-bar"><i style="width:${cp}%"></i></span><span class="cg-char-num">${s.已解锁}/${s.总数}</span></div>`;
    }).join('') : '<div class="cg-empty">无匹配角色</div>'}${chars.length ? '<div style="text-align:center;color:var(--cg-sub2);font-size:11px;padding:10px 0 4px;opacity:.8">更多角色持续更新中……</div>' : ''}</div></div></div>`;
  } else {
    let openedCount = 0;
    for (const c of allChars) if (isPreviewOpen(c)) openedCount++;
    ph = `<div class="cg-panel-bar" id="cg-panel-bar"><span class="cg-panel-title"><i class="fa-solid fa-key"></i> 满好感解锁</span><span class="cg-panel-sub">已开 ${openedCount} 人 · 好感≥${AFF_THRESHOLD}</span><i class="fa-solid fa-chevron-right cg-panel-arrow"></i></div>`;
    ph += `<div class="cg-panel-drawer"><div class="cg-panel-drawer-inner"><div class="cg-char-list">${chars.length ? chars.map((c) => {
      const s = getCharStats(c);
      const aff = getAffection(c);
      const canUnlock = aff >= AFF_THRESHOLD;
      const open = isPreviewOpen(c);
      return `<div class="cg-char-row" data-char="${escHtml(c)}"><span class="cg-char-name">${escHtml(c)}</span><span class="cg-char-num">原解锁 ${s.已解锁}/${s.总数}</span><span class="cg-aff-badge${canUnlock ? ' hi' : ' lo'}"><i class="fa-solid fa-heart"></i> ${aff}</span><i class="cg-prev-ic fa-solid ${canUnlock ? 'fa-lock-open' : 'fa-lock'}" title="${canUnlock ? '满好感解锁' : '好感度不足，无法开启'}"></i><label class="cg-toggle" title="${open ? '关闭满好感解锁' : canUnlock ? '开启满好感解锁' : '好感度不足，无法开启'}"><input type="checkbox" data-char="${escHtml(c)}" ${open ? 'checked' : ''} ${canUnlock || open ? '' : 'disabled'}><span class="cg-slider"></span></label></div>`;
    }).join('') : '<div class="cg-empty">无匹配角色</div>'}${chars.length ? '<div style="text-align:center;color:var(--cg-sub2);font-size:11px;padding:10px 0 4px;opacity:.8">更多角色持续更新中……</div>' : ''}</div></div></div>`;
  }
  panel.innerHTML = ph;
  panel.classList.toggle('is-open', Boolean(cgState.panelExpanded));
  const listAfter = panel.querySelector('.cg-char-list');
  if (listAfter && listScroll) listAfter.scrollTop = listScroll;

  const chipsHtml = chars
    .map((c) => `<button type="button" class="cg-chip${c === cgState.curChar ? ' active' : ''}" data-char="${escHtml(c)}" draggable="false">${escHtml(c)}</button>`)
    .join('');
  tabsEl.innerHTML = chipsHtml;
  if (drawerGrid) drawerGrid.innerHTML = chipsHtml;
  if (expandBtn) {
    expandBtn.style.display = chars.length > 3 ? 'inline-flex' : 'none';
    expandBtn.title = uiState.cgCharTabsExpanded ? '收起角色列表' : `展开全部角色（共 ${chars.length} 位）`;
  }
  if (tabsShell) tabsShell.classList.toggle('is-expanded', Boolean(uiState.cgCharTabsExpanded && chars.length > 3));

  let activeChip = null;
  tabsEl.querySelectorAll('.cg-chip').forEach((el) => {
    if (/** @type {HTMLElement} */ (el).dataset.char === cgState.curChar) activeChip = el;
  });
  if (activeChip) {
    const tr = activeChip.getBoundingClientRect();
    const vr = tabsEl.getBoundingClientRect();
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
  const sectionHtml = (cat) =>
    (cgState.cgMap.场景[cat] || []).map((s) => {
      if (!isSceneUnlocked(cgState.curChar, cgState.curForm, cat, s)) {
        return `<div class="cg-item locked"><i class="fa-solid fa-lock"></i><span>locked</span><div class="cg-item-label">${escHtml(s)}</div></div>`;
      }
      const url = imgUrl(cgState.curChar, cgState.curForm, cat, s, 1);
      return `<div class="cg-item unlocked" data-char="${escHtml(cgState.curChar)}" data-form="${escHtml(cgState.curForm)}" data-cat="${cat}" data-scene="${escHtml(s)}" data-n="1"><img data-cg-src="${escHtml(url)}" src="${escHtml(url)}" alt="${escHtml(s)}" loading="lazy">${max > 1 ? `<div class="cg-switch">1/${max}</div>` : ''}<div class="cg-item-label">${escHtml(s)}</div></div>`;
    }).join('');

  const gridKey = `${cgState.curChar || ''}::${cgState.curForm || ''}`;
  const gridChanged = grid.dataset.cgRenderKey !== gridKey;
  grid.dataset.cgRenderKey = gridKey;
  grid.innerHTML = sepHtml('SFW') + sectionHtml('SFW') + sepHtml('NSFW') + sectionHtml('NSFW') || '<div class="cg-empty">暂无场景</div>';
  if (gridChanged) {
    grid.classList.remove('cg-grid-anim');
    void grid.offsetWidth;
    grid.classList.add('cg-grid-anim');
  }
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

  cgState.cheatUnlock = readCheatUnlock();
  if (cgState.cheatUnlock) {
    p$('#cg-cheat-row').css('display', 'flex');
    p$('#cg-cheat-switch').prop('checked', true);
  }

  p$('#cg-check-update').on('click', (e) => { e.stopPropagation(); checkCgUpdates(); });
  p$('#cg-clear-cache').on('click', (e) => { e.stopPropagation(); clearCgImgCache(); });

  const toggleSearchClear = () => {
    p$('#cg-search-clear').toggle(Boolean(p$('#cg-search-input').val()));
  };

  p$('#cg-search-input').on('input', function () {
    const raw = String(this.value || '');
    const v = raw.replace(/\s+/g, '').toLowerCase();
    if (v === '上上下下左右左右ba' || v === '↑↑↓↓←→←→ba' || v === 'ssxxzyzyba' || v === 'uuddlrlrba') {
      this.value = '';
      cgState.searchQuery = '';
      renderCgTab();
      toggleSearchClear();
      p$('#cg-cheat-row').css('display', 'flex');
      p$('#cg-cheat-switch').prop('checked', cgState.cheatUnlock);
      notify('info', '作弊码生效！');
      return;
    }
    cgState.searchQuery = raw.trim();
    renderCgTab();
    toggleSearchClear();
  });

  p$('#cg-search-clear').on('click', () => {
    const $inp = p$('#cg-search-input');
    $inp.val('');
    cgState.searchQuery = '';
    renderCgTab();
    toggleSearchClear();
    try { $inp.focus(); } catch { /* ignore */ }
  });

  p$('#cg-cheat-switch').on('change', async function () {
    cgState.cheatUnlock = Boolean(this.checked);
    await writeCheatUnlock(cgState.cheatUnlock);
    notify('info', cgState.cheatUnlock ? '作弊模式开启：全部 CG 已解锁' : '作弊模式关闭');
    renderCgTab();
    if (!cgState.cheatUnlock) p$('#cg-cheat-row').hide();
  });

  p$('#cg-mode-seg').on('click', 'button', function () {
    cgState.curMode = p$(this).attr('data-mode') || 'progress';
    renderCgTab();
  });

  p$('#cg-mode-panel').on('click', '#cg-panel-bar', () => {
    cgState.panelExpanded = !cgState.panelExpanded;
    p$('#cg-mode-panel').toggleClass('is-open', cgState.panelExpanded);
  });
  p$('#cg-mode-panel').on('click', '.cg-char-row', function (e) {
    if (p$(e.target).closest('.cg-toggle').length) return;
    const c = p$(this).attr('data-char');
    if (c && cgState.cgMap.角色[c]) {
      cgState.curChar = c;
      cgState.curForm = (cgState.cgMap.角色[c].形态 || ['默认'])[0];
      renderCgTab();
    }
  });
  p$('#cg-mode-panel').on('change', '.cg-toggle input', function () {
    const c = p$(this).attr('data-char');
    if (!c) return;
    if (this.checked) {
      if (getAffection(c) < AFF_THRESHOLD) {
        this.checked = false;
        notify('warning', `${c} 的好感度不足 ${AFF_THRESHOLD}，无法开启`);
        return;
      }
      unlockAllForCharacter(c, true);
      notify('success', `已开启 ${c} 的满好感解锁`);
    } else {
      closePreviewForCharacter(c);
      notify('info', `已关闭 ${c} 的满好感解锁`);
    }
    renderCgTab();
  });

  p$('#cg-char-tabs-expand').on('click', (e) => {
    e.stopPropagation();
    uiState.cgCharTabsExpanded = !uiState.cgCharTabsExpanded;
    p$('#cg-char-tabs-shell').toggleClass('is-expanded', uiState.cgCharTabsExpanded);
    p$('#cg-char-tabs-expand').attr('title', uiState.cgCharTabsExpanded ? '收起角色列表' : '展开全部角色');
  });

  const selectCgCharAndAutoCollapse = (c) => {
    if (!c || !cgState.cgMap.角色[c]) return;
    cgState.curChar = c;
    cgState.curForm = (cgState.cgMap.角色[c].形态 || ['默认'])[0];
    if (uiState.cgCharTabsExpanded) {
      uiState.cgCharTabsExpanded = false;
      p$('#cg-char-tabs-shell').removeClass('is-expanded');
    }
    renderCgTab();
  };

  p$('#cg-char-tabs').on('click', '.cg-chip', function () {
    selectCgCharAndAutoCollapse(p$(this).attr('data-char'));
  });
  p$('#cg-char-drawer-grid').on('click', '.cg-chip', function () {
    selectCgCharAndAutoCollapse(p$(this).attr('data-char'));
  });
  p$('#cg-form-tabs').on('click', '.cg-chip', function () {
    cgState.curForm = p$(this).attr('data-form') || '默认';
    renderCgTab();
  });

  bindHorizontalDragScroll(doc.getElementById('cg-char-tabs'), disposables);
  bindHorizontalDragScroll(doc.getElementById('cg-form-tabs'), disposables);

  const gridEl = doc.getElementById('cg-grid');
  if (gridEl) {
    disposables.listen(gridEl, 'error', (e) => {
      if (isImgElement(e.target)) e.target.style.opacity = '0.15';
    }, true);
  }

  p$('#cg-grid').on('click', '.cg-item.unlocked', function (e) {
    if (p$(e.target).closest('.cg-switch').length) return;
    const el = p$(this);
    const curIdx = parseInt(el.attr('data-n') || '1', 10) || 1;
    uiHooks.showCgViewer(imgUrl(el.attr('data-char'), el.attr('data-form'), el.attr('data-cat'), el.attr('data-scene'), curIdx));
  });
  p$('#cg-grid').on('click', '.cg-switch', function (e) {
    e.stopPropagation();
    const $item = p$(this).closest('.cg-item');
    const max = cgState.cgMap.编号上限 || 2;
    const cur = parseInt($item.attr('data-n') || '1', 10);
    const n = cur >= max ? 1 : cur + 1;
    $item.attr('data-n', String(n));
    const url = imgUrl($item.attr('data-char'), $item.attr('data-form'), $item.attr('data-cat'), $item.attr('data-scene'), n);
    const img = $item.find('img')[0];
    if (img) getCgCached(url).then((c) => { img.src = c || url; });
    p$(this).text(`${n}/${max}`);
  });
}
