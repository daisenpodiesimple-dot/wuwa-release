/**
 * @file emoji-panel-render.js
 * @description 飞讯表情包面板纯模板、分组筛选、状态同步与卡片节点构造助手
 */

import { asElement, escHtml } from '../../../shared/utils/dom.js';
import { uiState } from '../core/state.js';
import { fxOrigEmojiUrls } from '../core/image-cache.js';
import {
  fxEmojiFullUrl,
  fxGetRecentEmojis,
  fxGetFavoriteEmojis,
  fxFindEmojiMeta,
  fxResolveEmojiRenderSrc,
  fxEmojiManualRetry,
} from '../core/emoji-system.js';

export const EMOJI_LOCK_SVG =
  '<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

export function buildEmojiPanelShellHtml(emojiVersion = '-') {
  return (
    `<div id="fx-emoji-preview" class="fx-emoji-preview"><img src="" alt="" decoding="async"><div class="fx-emoji-preview-name"></div></div>` +
    `<div class="fx-emoji-inner">` +
      `<div class="fx-emoji-header">` +
        `<span id="fx-emoji-hdr-title"></span>` +
        `<div class="fx-emoji-header-right">` +
          `<span id="fx-emoji-hdr-tag" class="fx-emoji-header-tag"></span>` +
          `<button type="button" id="fx-emoji-search-btn" class="fx-emoji-refresh-btn" title="搜索表情组或表情名"><i class="fa-solid fa-magnifying-glass"></i></button>` +
          `<button type="button" id="fx-emoji-refresh-btn" class="fx-emoji-refresh-btn" title="检查并更新表情包（当前 ${escHtml(emojiVersion)}）"><i class="fa-solid fa-arrows-rotate"></i></button>` +
        `</div>` +
      `</div>` +
      `<div id="fx-emoji-search-wrap" class="fx-emoji-search-wrap">` +
        `<div class="fx-emoji-search-inner"><div class="fx-emoji-search-box">` +
          `<i class="fa-solid fa-magnifying-glass"></i>` +
          `<input type="text" id="fx-emoji-search-input" class="fx-emoji-search-input" placeholder="搜索表情组或表情名称...">` +
          `<span id="fx-emoji-search-clear" class="fx-emoji-search-clear">✕</span>` +
        `</div></div>` +
      `</div>` +
      `<div id="fx-emoji-body" class="fx-emoji-body-wrap"></div>` +
      `<div id="fx-emoji-up-drawer" class="fx-emoji-up-drawer"></div>` +
      `<div class="fx-emoji-footer">` +
        `<div class="fx-emoji-tabs" title="按住左右拖动或滚轮切换"></div>` +
        `<div class="fx-emoji-footer-ops">` +
          `<button type="button" id="fx-emoji-tab-add" class="fx-emoji-tab-add" title="手动解锁/管理其他表情包分组"><i class="fa-solid fa-plus"></i></button>` +
          `<button type="button" id="fx-emoji-expand-btn" class="fx-emoji-expand-btn" title="展开全部可用分组"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg></button>` +
        `</div>` +
      `</div>` +
    `</div>`
  );
}

export function buildEmojiTabsAndChipsHtml(listToRender) {
  const tabs = [];
  const chips = [];
  const pushPair = (gid, title, iconHtml) => {
    const safeGid = escHtml(gid);
    const safeTitle = escHtml(title);
    tabs.push(`<button type="button" class="fx-emoji-tab" data-gid="${safeGid}" title="${safeTitle}" draggable="false">${iconHtml}</button>`);
    chips.push(`<button type="button" class="fx-emoji-up-chip" data-gid="${safeGid}">${iconHtml}<span>${safeTitle}</span></button>`);
  };
  pushPair('__recent__', '最近使用', '<i class="fa-regular fa-clock"></i>');
  pushPair('__fav__', '收藏夹', '<i class="fa-solid fa-star"></i>');
  listToRender.forEach(({ group }) => {
    const iconOrig = fxEmojiFullUrl(group.icon);
    const iconSrc = fxResolveEmojiRenderSrc(iconOrig);
    pushPair(group.id, group.name, `<img src="${escHtml(iconSrc)}" data-orig-src="${escHtml(iconOrig)}" loading="lazy" decoding="async" alt="">`);
  });
  return { tabsHtml: tabs.join(''), chipsHtml: chips.join('') };
}

export function showEmojiPreview($panel, src, fullName, isLocked = false) {
  const $preview = $panel.find('#fx-emoji-preview');
  $preview.find('img').attr('src', src);
  const $nameEl = $preview.find('.fx-emoji-preview-name');
  if (isLocked) $nameEl.html(`<span class="fx-emoji-preview-lock">${EMOJI_LOCK_SVG}</span>${escHtml(fullName)}`);
  else $nameEl.text(fullName);
  $preview.css('display', 'flex');
}

export function hideEmojiPreview($panel) {
  $panel.find('#fx-emoji-preview').hide();
}

export function syncEmojiControls(p$, $panel, isSearching) {
  hideEmojiPreview($panel);
  $panel.find('#fx-emoji-search-btn').toggleClass('is-active', !uiState.emojiManageMode && uiState.emojiSearchOpen);
  $panel.find('#fx-emoji-search-wrap').toggleClass('is-open', !uiState.emojiManageMode && uiState.emojiSearchOpen);
  if (uiState.emojiSearchQuery && $panel.find('#fx-emoji-search-input').val() !== uiState.emojiSearchQuery) {
    $panel.find('#fx-emoji-search-input').val(uiState.emojiSearchQuery);
    $panel.find('#fx-emoji-search-clear').show();
  }
  $panel.find('#fx-emoji-up-drawer').toggleClass('is-open', !uiState.emojiManageMode && uiState.emojiTabsExpanded);
  $panel.find('#fx-emoji-expand-btn').toggleClass('is-open', !uiState.emojiManageMode && uiState.emojiTabsExpanded);

  $panel.find('.fx-emoji-tab, .fx-emoji-up-chip').each(function () {
    const isAct = !uiState.emojiManageMode && !isSearching && p$(this).attr('data-gid') === uiState.activeEmojiTabId;
    p$(this).toggleClass('active', isAct);
    if (isAct && p$(this).hasClass('fx-emoji-tab') && typeof this.scrollIntoView === 'function') {
      try { this.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' }); } catch { /* ignore */ }
    }
  });
  $panel.find('#fx-emoji-tab-add').toggleClass('active', uiState.emojiManageMode)
    .find('i').attr('class', `fa-solid ${uiState.emojiManageMode ? 'fa-check' : 'fa-plus'}`);
}

export function resolveEmojiViewData({
  isSimpleMode, simpleGroupId, isSearching, activeTabId, activeIds, allGroups, activeList, searchQuery, buildSearchResults,
}) {
  let items = [];
  let title = '';
  let tag = '';
  let emptyText = '当前分组暂无表情';

  if (isSimpleMode) {
    const sg = allGroups.find((g) => g && g.id === simpleGroupId) || activeList[0]?.group || null;
    title = sg ? `${sg.name} (${sg.items.length})` : '暂无可用表情';
    if (sg) items = sg.items.map((it) => { const fk = `${sg.name}-${it.name}`; return { fullKey: fk, shortName: it.name, origUrl: fxOrigEmojiUrls[fk] || fxEmojiFullUrl(it.file) }; });
  } else if (isSearching) {
    items = buildSearchResults(allGroups, activeIds, searchQuery);
    const lockedCnt = items.filter((x) => x.isLocked).length;
    title = `搜索结果 (${items.length})`;
    tag = lockedCnt > 0 ? `含 ${lockedCnt} 个未解锁` : '全部可用';
    emptyText = '没有匹配的表情，试试其他关键词';
  } else if (activeTabId === '__recent__') {
    const unlockedMap = new Map();
    activeList.forEach(({ group }) => {
      group.items.forEach((it) => { const fk = `${group.name}-${it.name}`; unlockedMap.set(fk, { fullKey: fk, shortName: it.name, origUrl: fxOrigEmojiUrls[fk] || fxEmojiFullUrl(it.file) }); });
    });
    items = fxGetRecentEmojis().map((fk) => unlockedMap.get(fk)).filter(Boolean);
    title = `最近使用 (${items.length})`;
    tag = '快捷';
    emptyText = '还没有最近使用过的表情，先去挑一个发送吧~';
  } else if (activeTabId === '__fav__') {
    items = fxGetFavoriteEmojis().map((fk) => { const m = fxFindEmojiMeta(fk); return m ? { ...m, isLocked: Boolean(m.groupId && !activeIds.has(m.groupId)) } : null; }).filter(Boolean);
    const lockedCnt = items.filter((x) => x.isLocked).length;
    title = `收藏夹 (${items.length})`;
    tag = lockedCnt > 0 ? `含 ${lockedCnt} 个未解锁` : '全局收藏';
    emptyText = '还没有收藏的表情，点击聊天中表情旁的 ★ 即可收藏~';
  } else {
    const curEntry = activeList.find((x) => x.group.id === activeTabId) || activeList[0];
    const curGroup = curEntry ? curEntry.group : null;
    title = curGroup ? `${curGroup.name} (${curGroup.items.length})` : '暂无可用表情';
    tag = curEntry ? curEntry.reason : '';
    if (curGroup) items = curGroup.items.map((it) => { const fk = `${curGroup.name}-${it.name}`; return { fullKey: fk, shortName: it.name, origUrl: fxOrigEmojiUrls[fk] || fxEmojiFullUrl(it.file) }; });
  }
  return { items, title, tag, emptyText };
}

export function createEmojiCardEl(docObj, it, { isSimpleMode, panelFavSet }) {
  const card = docObj.createElement('div');
  card.className = 'fx-emoji-card' + (it.isLocked ? ' is-locked' : '');
  card.dataset.emojiFullKey = it.fullKey;
  card.dataset.emojiLocked = it.isLocked ? '1' : '0';
  if (it.groupId) card.dataset.emojiGroupId = it.groupId;
  if (it.groupName) card.dataset.emojiGroupName = it.groupName;

  const slot = docObj.createElement('div');
  slot.className = 'fx-emoji-slot';
  const img = docObj.createElement('img');
  img.className = 'fx-emoji-item';
  img.loading = 'lazy';
  img.decoding = 'async';
  img.dataset.origSrc = it.origUrl;
  img.src = fxResolveEmojiRenderSrc(it.origUrl);
  slot.appendChild(img);

  if (it.isLocked) {
    const lockBadge = docObj.createElement('span');
    lockBadge.className = 'fx-emoji-lock-badge';
    lockBadge.innerHTML = EMOJI_LOCK_SVG;
    slot.appendChild(lockBadge);
  }
  if (!isSimpleMode) {
    const isCardFav = panelFavSet.has(it.fullKey);
    const favBtn = docObj.createElement('button');
    favBtn.type = 'button';
    favBtn.className = 'fx-emoji-card-fav' + (isCardFav ? ' is-fav' : '');
    favBtn.title = isCardFav ? '取消收藏' : '加入收藏';
    favBtn.innerHTML = `<i class="${isCardFav ? 'fa-solid' : 'fa-regular'} fa-star"></i>`;
    slot.appendChild(favBtn);
  }

  const label = docObj.createElement('div');
  label.className = 'fx-emoji-label';
  label.textContent = it.shortName;
  card.appendChild(slot);
  card.appendChild(label);
  return card;
}

export function bindEmojiGridHoverAndClicks({
  gridEl, $panel, hw, isSimpleMode, isSearching, panelFavSet, onToggleFav, onPickLocked, onPickEmoji, gridStore,
}) {
  gridStore.listen(gridEl, 'mouseleave', () => hideEmojiPreview($panel));
  gridStore.listen(gridEl, 'mouseover', (ev) => {
    const card = asElement(ev.target)?.closest('.fx-emoji-card');
    const rel = asElement(ev.relatedTarget);
    if (!card || (rel && card.contains(rel)) || (hw?.matchMedia && !hw.matchMedia('(hover: hover)').matches)) return;
    const img = card.querySelector('.fx-emoji-item');
    if (img && img.dataset?.fxBroken !== '1') {
      showEmojiPreview($panel, img.currentSrc || img.src, card.dataset.emojiFullKey || '', card.dataset.emojiLocked === '1');
    }
  });
  gridStore.listen(gridEl, 'mouseout', (ev) => {
    const card = asElement(ev.target)?.closest('.fx-emoji-card');
    const rel = asElement(ev.relatedTarget);
    if (card && (!rel || !card.contains(rel))) hideEmojiPreview($panel);
  });
  gridStore.listen(gridEl, 'click', async (ev) => {
    const target = asElement(ev.target);
    if (!target) return;
    const favBtn = target.closest('.fx-emoji-card-fav');
    if (favBtn) {
      ev.stopPropagation();
      const fullKey = favBtn.closest('.fx-emoji-card')?.dataset?.emojiFullKey || '';
      if (fullKey) await onToggleFav(favBtn, fullKey, isSearching, panelFavSet);
      return;
    }
    const card = target.closest('.fx-emoji-card');
    if (!card) return;
    ev.stopPropagation();
    const img = card.querySelector('.fx-emoji-item');
    if (img && fxEmojiManualRetry(img)) return;
    const fullKey = card.dataset.emojiFullKey || '';
    if (card.dataset.emojiLocked === '1') {
      hideEmojiPreview($panel);
      onPickLocked(card.dataset.emojiGroupId, card.dataset.emojiGroupName);
      return;
    }
    hideEmojiPreview($panel);
    onPickEmoji(fullKey, isSimpleMode);
  });
}
