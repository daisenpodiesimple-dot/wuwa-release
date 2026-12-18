/**
 * @file kit/list-widgets.js
 * @description 子应用公共列表与筛选控件：Chip 栏、滚动分页器、空/加载态、单/多选角色选择器与摘要卡片
 */

import { escHtml, DisposableStore, asElement } from '../../../../shared/utils/dom.js';
import { renderAvatarHtml } from './avatar-media.js';

function attrsToHtml(attrs) {
  if (!attrs || typeof attrs !== 'object') return '';
  return Object.entries(attrs)
    .filter(([, v]) => v !== undefined && v !== null && v !== false)
    .map(([k, v]) => (v === true ? ` ${escHtml(k)}` : ` ${escHtml(k)}="${escHtml(v)}"`))
    .join('');
}

export const EMPTY_CREST_SVG =
  '<svg class="fx-empty-mark" width="56" height="56" viewBox="0 0 72 72" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">' +
    '<path d="M58.94 19.94A28 28 0 0 1 19.94 58.94M13.06 52.06A28 28 0 0 1 52.06 13.06"/>' +
    '<path d="M56.77 41.56A21.5 21.5 0 0 1 15.23 41.56M15.23 30.44A21.5 21.5 0 0 1 56.77 30.44" stroke-opacity="0.55"/>' +
    '<path d="M14 36H19.5C21.5 36 22.3 31.5 24 31.5C26 31.5 27.2 45.5 29.5 45.5C32 45.5 33.4 22 36 22C38.6 22 40 45.5 42.5 45.5C44.8 45.5 46 31.5 48 31.5C49.7 31.5 50.5 36 52.5 36H58"/>' +
    '<path d="M55.8 14.3L57.7 16.2L55.8 18.1L53.9 16.2Z" fill="currentColor" stroke="none"/>' +
    '<path d="M16.2 53.9L18.1 55.8L16.2 57.7L14.3 55.8Z" fill="currentColor" stroke="none"/>' +
  '</svg>';

/** 渲染统一空状态或加载态（复用 `.fx-empty-state` 与 `.fx-spin-ring`） */
export function renderEmptyState({ iconHtml = '', title = '', desc = '', loading = false, actionText = '', action = 'retry', actionData = null, className = '', compact = false, showMark = true } = {}) {
  const iconBlock = loading
    ? '<span class="fx-spin-ring" aria-hidden="true"></span>'
    : iconHtml
      ? `<div class="fx-empty-icon" aria-hidden="true">${iconHtml}</div>`
      : showMark !== false
        ? `<div class="fx-empty-mark-wrap" aria-hidden="true">${EMPTY_CREST_SVG}</div>`
        : '';
  const titleBlock = title ? `<div class="fx-empty-title">${escHtml(title)}</div>` : '';
  const descBlock = desc ? `<div class="fx-empty-desc">${escHtml(desc)}</div>` : '';
  const btnBlock = actionText ? `<button type="button" class="fx-set-btn fx-btn-compact" data-action="${escHtml(action)}"${attrsToHtml(actionData)}>${escHtml(actionText)}</button>` : '';
  const cls = `fx-empty-state${compact ? ' is-compact' : ''}${className ? ` ${escHtml(className)}` : ''}`;
  return `<div class="${cls}">${iconBlock}${titleBlock}${descBlock}${btnBlock}</div>`;
}

/** 渲染横向可折叠筛选 Chip 栏（零内联事件，统一 `data-action` 委托） */
export function renderChipBar({
  items = [], activeId = '', action = 'select-chip', idAttr = 'data-chip-id',
  chipClass = 'fx-chip', activeClass = 'is-active', barClass = '', id = '',
  expandBtn = false, expanded = false, expandAction = 'toggle-expand', expandTitle = '',
} = {}) {
  const chipsHtml = (items || []).map((item) => {
    const val = String(item.id ?? item.value ?? '');
    const isActive = val === String(activeId ?? '');
    const countHtml = item.count !== undefined && item.count !== null ? `<span class="fx-chip-cnt">${escHtml(item.count)}</span>` : '';
    const extraCls = item.className ? ` ${escHtml(item.className)}` : '';
    return `<button type="button" class="${escHtml(chipClass)}${extraCls}${isActive ? ` ${escHtml(activeClass)}` : ''}" data-action="${escHtml(action)}" ${escHtml(idAttr)}="${escHtml(val)}"${item.disabled ? ' disabled' : ''}><span>${escHtml(item.label ?? val)}</span>${countHtml}</button>`;
  }).join('');
  const expTitle = expandTitle || (expanded ? '收起列表' : '展开全部');
  const expHtml = expandBtn
    ? `<button type="button" class="fx-chip-expand" data-action="${escHtml(expandAction)}" title="${escHtml(expTitle)}" aria-expanded="${expanded ? 'true' : 'false'}"><i class="fa-solid fa-chevron-down" aria-hidden="true"></i></button>`
    : '';
  return `<div class="fx-chip-bar${expanded ? ' is-expanded' : ''}${barClass ? ` ${escHtml(barClass)}` : ''}"${id ? ` id="${escHtml(id)}"` : ''}><div class="fx-chip-scroll">${chipsHtml}</div>${expHtml}</div>`;
}

export function syncChipBarOverflow(scrollEl, expandBtnEl, { expanded = false, scrollLeft = 0, tolerance = 4 } = {}) {
  const el = asElement(scrollEl);
  const btn = asElement(expandBtnEl);
  if (!el || !btn || !btn.style) return false;
  if (expanded) { btn.style.display = 'inline-flex'; return true; }
  if (scrollLeft > 0) el.scrollLeft = scrollLeft;
  const overflows = (el.scrollWidth || 0) > (el.clientWidth || 0) + tolerance;
  btn.style.display = overflows ? 'inline-flex' : 'none';
  return overflows;
}

/** 渲染分页加载页脚（支持点击加载更多 / 加载中 / 已显示全部） */
export function renderPager({ shownCount = 0, totalCount = 0, pageSize = 10, loading = false, action = 'load-more', actionAttr = 'data-action', moreText = '', endText = '', loadingText = '正在加载更多...' } = {}) {
  if (totalCount <= 0) return '';
  if (loading) return `<div class="fx-feed-more-wrap"><span class="fx-feed-more-end">${escHtml(loadingText)}</span></div>`;
  if (shownCount < totalCount) {
    const label = moreText || `继续下滑或点击加载更多（剩余 ${totalCount - shownCount} 条）`;
    return `<div class="fx-feed-more-wrap"><button type="button" class="fx-feed-more-btn" ${escHtml(actionAttr)}="${escHtml(action)}">${escHtml(label)}</button></div>`;
  }
  return totalCount > pageSize ? `<div class="fx-feed-more-end">${escHtml(endText || `已显示全部 ${totalCount} 条`)}</div>` : '';
}

export function bindScrollLoadMore(scrollEl, { onLoadMore, threshold = 140, canLoadMore = null, disposables = null } = {}) {
  const el = asElement(scrollEl);
  if (!el || typeof onLoadMore !== 'function') return () => {};
  let pending = false;
  const handler = () => {
    if (pending || (typeof canLoadMore === 'function' && !canLoadMore(el))) return;
    if ((el.scrollHeight || 0) - (el.scrollTop || 0) - (el.clientHeight || 0) > threshold) return;
    pending = true;
    Promise.resolve(onLoadMore(el)).finally(() => { pending = false; });
  };
  if (disposables?.listen) disposables.listen(el, 'scroll', handler, { passive: true });
  else el.addEventListener?.('scroll', handler, { passive: true });
  return () => el.removeEventListener?.('scroll', handler);
}

/** 渲染统一角色单/多选选择器 */
export function renderCharPicker({
  items = [], mode = 'multi', selected = [], query = '', itemAction = 'pick-char',
  searchId = '', clearId = '', listId = '', searchPlaceholder = '搜索联系人...', emptyText = '未找到匹配的联系人', showSearch = true,
} = {}) {
  const q = String(query || '').trim().toLowerCase();
  const selSet = new Set(Array.isArray(selected) ? selected : [selected].filter(Boolean));
  const filtered = (items || []).filter((it) => it && (!q || `${it.key || ''} ${it.name || ''} ${it.searchText || ''} ${it.subText || ''}`.toLowerCase().includes(q)));

  const rowsHtml = filtered.length
    ? filtered.map((it) => {
        const key = String(it.key || '');
        const name = String(it.name || key);
        const searchName = `${name} ${it.searchText || ''}`.trim().toLowerCase();
        const avHtml = renderAvatarHtml({ src: it.avatar || '', name, size: 30, imgClass: 'fx-picker-avatar', fallbackClass: 'fx-avatar-fallback' });
        const subHtml = it.subText ? `<span class="fx-picker-sub" style="font-size:calc(11px * var(--fx-font-scale, 1));color:var(--fx-time);margin-left:auto;">${escHtml(it.subText)}</span>` : '';
        const badgeHtml = it.badgeText ? `<span class="${it.badgeDanger ? 'fx-danger-note' : ''}" style="font-size:calc(10px * var(--fx-font-scale, 1));">（${escHtml(it.badgeText)}）</span>` : '';
        const dis = it.disabled ? ' disabled' : '';
        if (mode === 'single') {
          return `<button type="button" class="fx-modal-char${selSet.has(key) ? ' is-selected' : ''}" data-action="${escHtml(itemAction)}" data-char-key="${escHtml(key)}" data-search-name="${escHtml(searchName)}"${dis}>${avHtml}<span>${escHtml(name)}${badgeHtml}</span>${subHtml}</button>`;
        }
        return `<label class="fx-modal-char" data-search-name="${escHtml(searchName)}"><input type="checkbox" value="${escHtml(key)}"${selSet.has(key) ? ' checked' : ''}${dis}>${avHtml}<span>${escHtml(name)}${badgeHtml}</span>${subHtml}</label>`;
      }).join('')
    : renderEmptyState({ desc: emptyText, compact: true, showMark: false });

  const searchHtml = showSearch
    ? `<div class="fx-member-search-box"><i class="fa-solid fa-magnifying-glass fx-member-search-ico"></i><input type="text"${searchId ? ` id="${escHtml(searchId)}"` : ''} class="fx-member-search-input" data-role="picker-search" value="${escHtml(query)}" placeholder="${escHtml(searchPlaceholder)}"><span class="fx-member-search-clear"${clearId ? ` id="${escHtml(clearId)}"` : ''} data-role="picker-clear" style="display:${query ? 'inline' : 'none'};">✕</span></div>`
    : '';
  return `${searchHtml}<div class="fx-set-list"${listId ? ` id="${escHtml(listId)}"` : ''} data-role="picker-list">${rowsHtml}</div>`;
}

export function filterCharPickerDom(listEl, query, emptyText = '未找到匹配的联系人') {
  const list = asElement(listEl);
  if (!list) return 0;
  const q = String(query || '').trim().toLowerCase();
  list.querySelector('.fx-member-search-empty')?.remove?.();
  const rows = Array.from(list.querySelectorAll('.fx-modal-char'));
  if (!rows.length) return 0;
  let visible = 0;
  rows.forEach((row) => {
    const hit = !q || String(row.getAttribute('data-search-name') || row.textContent || '').toLowerCase().includes(q);
    if (row.style) row.style.display = hit ? '' : 'none';
    if (hit) visible++;
  });
  if (q && visible === 0 && list.ownerDocument) {
    const empty = list.ownerDocument.createElement('div');
    empty.className = 'fx-member-search-empty';
    empty.textContent = emptyText;
    list.appendChild(empty);
  }
  return visible;
}

export function bindCharPickerSearch({ rootEl, inputSel = '[data-role="picker-search"]', clearSel = '[data-role="picker-clear"]', listSel = '[data-role="picker-list"]', emptyText = '未找到匹配的联系人', onFilter = null, disposables = null } = {}) {
  const root = asElement(rootEl);
  if (!root) return () => {};
  const store = new DisposableStore();
  if (disposables?.add) disposables.add(() => store.dispose());
  const inputEl = root.querySelector(inputSel);
  const clearEl = root.querySelector(clearSel);
  const listEl = root.querySelector(listSel);
  const apply = (val) => {
    if (clearEl?.style) clearEl.style.display = val ? 'inline' : 'none';
    if (typeof onFilter === 'function') onFilter(val);
    else if (listEl) filterCharPickerDom(listEl, val, emptyText);
  };
  if (inputEl) store.listen(inputEl, 'input', () => apply(String(inputEl.value || '')));
  if (clearEl) store.listen(clearEl, 'click', () => { if (inputEl) { inputEl.value = ''; try { inputEl.focus?.(); } catch { /* ignore */ } } apply(''); });
  return () => store.dispose();
}

export function renderSummaryCard({ title = '', metaRight = '', body = '', sub = '', badge = '', footer = '', extraClass = '', action = '', dataAttrs = null } = {}) {
  const actionAttr = action ? ` data-action="${escHtml(action)}"` : '';
  return (
    `<div class="fx-digest-item${extraClass ? ` ${escHtml(extraClass)}"` : '"'}${actionAttr}${attrsToHtml(dataAttrs)}>` +
      `<div class="fx-digest-head"><span>${escHtml(title)}</span><span>${escHtml(metaRight)}</span></div>` +
      (badge ? `<div>${badge}</div>` : '') +
      `<div>${escHtml(body)}</div>` +
      (sub ? `<div style="margin-top:4px;font-size:calc(11px * var(--fx-font-scale, 1));color:var(--fx-time);">${escHtml(sub)}</div>` : '') +
      (footer ? `<div>${footer}</div>` : '') +
    `</div>`
  );
}

export function renderSummaryCardList({ items = [], emptyTitle = '', emptyDesc = '暂无记录', cardDefaults = {} } = {}) {
  if (!Array.isArray(items) || !items.length) return renderEmptyState({ title: emptyTitle, desc: emptyDesc, compact: true });
  return items.map((item) => renderSummaryCard({ ...cardDefaults, ...item })).join('');
}
