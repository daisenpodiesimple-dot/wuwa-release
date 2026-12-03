/**
 * @file emoji-panel-ui.js
 * @description 飞讯表情包面板 UI（最近使用、全局收藏夹、全局解锁搜索、底部横向拖拽与向上展开抽屉）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { FX_EMBEDDED_EMOJI_MAP } from '../data/feixun-db.js';
import { getHostWin, getHostDoc, getJQ, notify } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { fxOrigEmojiUrls, fxNormalizeEmojiName } from '../core/image-cache.js';
import {
  getFxEmojiMap, fxEmojiFullUrl, fxGetRecentEmojis, fxRecordRecentEmoji,
  fxGetFavoriteEmojis, fxToggleFavoriteEmoji, fxFindEmojiMeta, fxGetManualEmojiGroups,
  fxSyncEmojiMap, fxGetActiveEmojiGroups, fxLazyCacheQueue, fxResolveEmojiRenderSrc, fxEmojiManualRetry,
} from '../core/emoji-system.js';
import { bindEmojiImgEvents, buildEmojiSearchResults, fxConfirmForceUnlockEmojiGroup, renderEmojiManagerBody } from './emoji-mgr-ui.js';
import { bindHorizontalDragScroll } from './drag-tabs-helper.js';
import { insertInlineTextAtCaret } from './composer-draft.js';

const LOCK_SVG =
  '<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

let customEmojiCtx = null;
let lastEmojiAnchorEl = null;

export function fxSetEmojiPickerContext(ctx) {
  customEmojiCtx = ctx || null;
}

export function fxCloseEmojiPanel(immediate = false) {
  const p$ = getJQ();
  lastEmojiAnchorEl = null;
  if (!p$) return;
  const $ep = p$('#fx-emoji-panel');
  if (!$ep.length || !$ep.is(':visible')) return;
  $ep.stop(true, true);
  if (immediate) $ep.hide();
  else $ep.fadeOut(130);
}

export function fxRestoreEmojiPanelToChat() {
  const p$ = getJQ();
  customEmojiCtx = null;
  lastEmojiAnchorEl = null;
  if (!p$) return;
  const $ep = p$('#fx-emoji-panel');
  if ($ep.length) {
    $ep.removeClass('is-moments-picker is-simple-picker is-below').stop(true, true).hide();
  }
}

/** 统一锚点弹出：默认按钮上方居中，横向不超窗，上方空间不足时翻至按钮下方 */
export function fxOpenAnchoredEmojiPanel(triggerEl, renderFn) {
  const p$ = getJQ();
  const $ep = p$?.('#fx-emoji-panel');
  const $host = p$?.('#fx-main-panel');
  if (!$ep?.length || !$host?.length) return false;
  if ($ep.is(':visible') && triggerEl && lastEmojiAnchorEl === triggerEl) {
    fxCloseEmojiPanel(false);
    return false;
  }
  if ($ep.parent()[0] !== $host[0]) $ep.appendTo($host);
  lastEmojiAnchorEl = triggerEl || null;
  if (typeof renderFn === 'function') renderFn();

  $ep.css({ display: 'flex', visibility: 'hidden', left: '8px', top: '8px', bottom: 'auto', right: 'auto' });
  const hRect = $host[0].getBoundingClientRect();
  const pw = $ep[0].offsetWidth || Math.min(306, Math.max(220, hRect.width - 16));
  const ph = $ep[0].offsetHeight || 294;
  const pad = 8;
  const gap = 8;
  let left = Math.max(pad, (hRect.width - pw) / 2);
  let top = Math.max(pad, hRect.height - ph - 58);
  let isBelow = false;

  if (triggerEl && typeof triggerEl.getBoundingClientRect === 'function') {
    const bRect = triggerEl.getBoundingClientRect();
    left = Math.max(pad, Math.min(hRect.width - pw - pad, bRect.left + bRect.width / 2 - hRect.left - pw / 2));
    const above = bRect.top - hRect.top - pad;
    const below = hRect.bottom - bRect.bottom - pad;
    isBelow = above < ph + gap && below > above;
    top = isBelow
      ? Math.min(hRect.height - ph - pad, bRect.bottom - hRect.top + gap)
      : Math.max(pad, bRect.top - hRect.top - ph - gap);
  }
  $ep.toggleClass('is-below', isBelow)
    .css({ left: `${Math.round(left)}px`, top: `${Math.round(top)}px`, bottom: 'auto', right: 'auto', visibility: '' })
    .hide().fadeIn(140);
  return true;
}

/** 通用外部作用域唤起表情面板（供好友动态、匿名论坛等统一传参调用） */
export function fxOpenScopedEmojiPicker({ triggerEl, chatKey, context, momentsStyle = true }) {
  const p$ = getJQ();
  if (!p$) return false;
  fxSetEmojiPickerContext(context || null);
  uiState.emojiManageMode = false;
  uiState.emojiTabsExpanded = false;
  p$('#fx-emoji-panel').toggleClass('is-moments-picker', Boolean(momentsStyle)).removeClass('is-simple-picker');
  return fxOpenAnchoredEmojiPanel(triggerEl, () => fxRenderEmojiPanel(chatKey, true));
}

/** 由表情模块自身接管全局外部点击收起，彻底解除与具体业务视图的硬编码耦合 */
export function bindEmojiPanelOutsideClick(disposables) {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc || !disposables) return;
  disposables.listen(doc, 'click', (e) => {
    if (!p$('#fx-emoji-panel').is(':visible')) return;
    if (!p$(e.target).closest('#fx-emoji-panel, #fx-emoji-unlock-modal, [data-emoji-trigger]').length) {
      fxCloseEmojiPanel(false);
    }
  });
}

export function fxSyncChatEmojiFavButtons(fullKey, isFav) {
  const p$ = getJQ();
  if (!fullKey || !p$) return;
  p$('#fx-chat-area .fx-emoji-fav-btn').each(function () {
    if (p$(this).attr('data-emoji-key') !== fullKey) return;
    p$(this).toggleClass('is-fav', Boolean(isFav)).attr('title', isFav ? '取消收藏' : '加入收藏');
    p$(this).find('i').attr('class', `${isFav ? 'fa-solid' : 'fa-regular'} fa-star`);
  });
}

export function fxRenderEmojiPanel(chatKey, forceRebuildTabs = false, preserveMgrState = null) {
  const p$ = getJQ();
  const docObj = getHostDoc();
  const hw = getHostWin();
  if (!p$ || !docObj) return;

  const $panel = p$('#fx-emoji-panel');
  const fxEmojiMap = getFxEmojiMap();
  const simpleGroupId = String(customEmojiCtx?.simpleGroupId || '').trim();
  const isSimpleMode = Boolean(simpleGroupId);
  $panel.toggleClass('is-simple-picker', isSimpleMode);
  const explicitMembers = customEmojiCtx?.explicitMembers ?? null;
  const activeList = fxGetActiveEmojiGroups(chatKey, explicitMembers);
  const allGroups = fxEmojiMap && Array.isArray(fxEmojiMap.groups) ? fxEmojiMap.groups : FX_EMBEDDED_EMOJI_MAP.groups;
  const manualSet = new Set(fxGetManualEmojiGroups());
  const activeIds = new Set(activeList.map((x) => x.group.id));
  const tabsSignature =
    (isSimpleMode ? `simple:${simpleGroupId}` : activeList.map((x) => x.group.id).join('|')) +
    '@' + ((fxEmojiMap && fxEmojiMap.version) || '');

  if (isSimpleMode) {
    uiState.emojiManageMode = false;
    uiState.emojiSearchOpen = false;
    uiState.emojiSearchQuery = '';
    uiState.emojiTabsExpanded = false;
    uiState.activeEmojiTabId = simpleGroupId;
  } else if (
    !uiState.activeEmojiTabId ||
    (uiState.activeEmojiTabId !== '__recent__' && uiState.activeEmojiTabId !== '__fav__' && !activeIds.has(uiState.activeEmojiTabId))
  ) {
    uiState.activeEmojiTabId = activeList.length > 0 ? activeList[0].group.id : '__recent__';
  }

  const renderSeq = ++uiState.emojiRenderSeq;
  fxLazyCacheQueue.length = 0;

  const selectGroupTab = (gid) => {
    uiState.emojiManageMode = false;
    uiState.emojiTabsExpanded = false;
    if (uiState.emojiSearchOpen && uiState.emojiSearchQuery) {
      uiState.emojiSearchQuery = '';
      $panel.find('#fx-emoji-search-input').val('');
      $panel.find('#fx-emoji-search-clear').hide();
    }
    uiState.activeEmojiTabId = gid;
    fxRenderEmojiPanel(chatKey, false);
  };

  const populateTabsBar = ($tabsEl, listToRender) => {
    $tabsEl.empty();
    const $upDrawer = $panel.find('#fx-emoji-up-drawer').empty();

    const addTabAndChip = (gid, title, tabInnerHtml, chipInnerHtml) => {
      const $tab = p$(`<button type="button" class="fx-emoji-tab" data-gid="${escHtml(gid)}" title="${escHtml(title)}" draggable="false">${tabInnerHtml}</button>`);
      $tab.find('img[data-orig-src]').each(function () { bindEmojiImgEvents(this); });
      $tab.on('click', (ev) => {
        ev.stopPropagation();
        if (!uiState.emojiManageMode && !uiState.emojiTabsExpanded && !uiState.emojiSearchQuery && uiState.activeEmojiTabId === gid) return;
        selectGroupTab(gid);
      });
      $tabsEl.append($tab);

      if ($upDrawer.length) {
        const $chip = p$(`<button type="button" class="fx-emoji-up-chip" data-gid="${escHtml(gid)}">${chipInnerHtml}<span>${escHtml(title)}</span></button>`);
        $chip.find('img[data-orig-src]').each(function () { bindEmojiImgEvents(this); });
        $chip.on('click', (ev) => {
          ev.stopPropagation();
          selectGroupTab(gid);
        });
        $upDrawer.append($chip);
      }
    };

    addTabAndChip('__recent__', '最近使用', '<i class="fa-regular fa-clock"></i>', '<i class="fa-regular fa-clock"></i>');
    addTabAndChip('__fav__', '收藏夹', '<i class="fa-solid fa-star"></i>', '<i class="fa-solid fa-star"></i>');
    listToRender.forEach(({ group }) => {
      const iconOrig = fxEmojiFullUrl(group.icon);
      const iconSrc = fxResolveEmojiRenderSrc(iconOrig);
      const imgHtml = `<img src="${escHtml(iconSrc)}" data-orig-src="${escHtml(iconOrig)}" loading="lazy" decoding="async">`;
      addTabAndChip(group.id, group.name, imgHtml, imgHtml);
    });
  };

  if (forceRebuildTabs || $panel.attr('data-tabs-sig') !== tabsSignature || !$panel.find('.fx-emoji-tabs').length) {
    $panel.empty().attr('data-tabs-sig', tabsSignature);
    const $preview = p$('<div id="fx-emoji-preview" class="fx-emoji-preview"><img src="" alt=""><div class="fx-emoji-preview-name"></div></div>');
    const $inner = p$('<div class="fx-emoji-inner"></div>');
    const $header = p$(
      `<div class="fx-emoji-header">` +
      `<span id="fx-emoji-hdr-title"></span>` +
      `<div class="fx-emoji-header-right">` +
      `<span id="fx-emoji-hdr-tag" class="fx-emoji-header-tag"></span>` +
      `<button type="button" id="fx-emoji-search-btn" class="fx-emoji-refresh-btn" title="搜索表情组或表情名"><i class="fa-solid fa-magnifying-glass"></i></button>` +
      `<button type="button" id="fx-emoji-refresh-btn" class="fx-emoji-refresh-btn" title="检查并更新表情包（当前 ${escHtml((fxEmojiMap && fxEmojiMap.version) || '-')}）"><i class="fa-solid fa-arrows-rotate"></i></button>` +
      `</div></div>`
    );
    const $searchWrap = p$(
      `<div id="fx-emoji-search-wrap" class="fx-emoji-search-wrap">` +
      `<div class="fx-emoji-search-inner"><div class="fx-emoji-search-box">` +
      `<i class="fa-solid fa-magnifying-glass"></i>` +
      `<input type="text" id="fx-emoji-search-input" class="fx-emoji-search-input" placeholder="搜索表情组或表情名称...">` +
      `<span id="fx-emoji-search-clear" class="fx-emoji-search-clear" style="display:none">✕</span>` +
      `</div></div></div>`
    );
    const $body = p$('<div id="fx-emoji-body" style="flex:1;display:flex;flex-direction:column;overflow:hidden;"></div>');
    const $upDrawer = p$('<div id="fx-emoji-up-drawer" class="fx-emoji-up-drawer"></div>');
    const $footer = p$(
      `<div class="fx-emoji-footer">` +
      `<div class="fx-emoji-tabs" title="按住左右拖动或滚轮切换"></div>` +
      `<div class="fx-emoji-footer-ops">` +
      `<button type="button" id="fx-emoji-tab-add" class="fx-emoji-tab-add" title="手动解锁/管理其他表情包分组"><i class="fa-solid fa-plus"></i></button>` +
      `<button type="button" id="fx-emoji-expand-btn" class="fx-emoji-expand-btn" title="展开全部可用分组"><svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="18 15 12 9 6 15"/></svg></button>` +
      `</div></div>`
    );

    $header.find('#fx-emoji-refresh-btn').on('click', (ev) => { ev.stopPropagation(); fxSyncEmojiMap(true); });
    $header.find('#fx-emoji-search-btn').on('click', (ev) => {
      ev.stopPropagation();
      uiState.emojiManageMode = false;
      uiState.emojiTabsExpanded = false;
      uiState.emojiSearchOpen = !uiState.emojiSearchOpen;
      if (!uiState.emojiSearchOpen && uiState.emojiSearchQuery) {
        uiState.emojiSearchQuery = '';
        $searchWrap.find('#fx-emoji-search-input').val('');
        $searchWrap.find('#fx-emoji-search-clear').hide();
      }
      fxRenderEmojiPanel(chatKey, false);
      if (uiState.emojiSearchOpen) {
        setTimeout(() => { try { $searchWrap.find('#fx-emoji-search-input')[0]?.focus(); } catch { /* ignore */ } }, 35);
      }
    });

    $searchWrap.on('click', (ev) => ev.stopPropagation());
    $searchWrap.find('#fx-emoji-search-input').on('input', function () {
      uiState.emojiSearchQuery = String(this.value || '').trim();
      $searchWrap.find('#fx-emoji-search-clear').toggle(Boolean(this.value));
      fxRenderEmojiPanel(chatKey, false);
    });
    $searchWrap.find('#fx-emoji-search-clear').on('click', (ev) => {
      ev.stopPropagation();
      uiState.emojiSearchQuery = '';
      $searchWrap.find('#fx-emoji-search-input').val('');
      $searchWrap.find('#fx-emoji-search-clear').hide();
      fxRenderEmojiPanel(chatKey, false);
      try { $searchWrap.find('#fx-emoji-search-input')[0]?.focus(); } catch { /* ignore */ }
    });

    $footer.find('#fx-emoji-tab-add').on('click', (ev) => {
      ev.stopPropagation();
      uiState.emojiTabsExpanded = false;
      uiState.emojiManageMode = !uiState.emojiManageMode;
      fxRenderEmojiPanel(chatKey, false);
    });
    $footer.find('#fx-emoji-expand-btn').on('click', (ev) => {
      ev.stopPropagation();
      uiState.emojiManageMode = false;
      uiState.emojiTabsExpanded = !uiState.emojiTabsExpanded;
      $upDrawer.toggleClass('is-open', uiState.emojiTabsExpanded);
      $footer.find('#fx-emoji-expand-btn').toggleClass('is-open', uiState.emojiTabsExpanded);
    });

    $inner.append($header, $searchWrap, $body, $upDrawer, $footer);
    $panel.append($preview, $inner);

    const $tabs = $footer.find('.fx-emoji-tabs');
    bindHorizontalDragScroll($tabs[0]);
    populateTabsBar($tabs, activeList);
  }

  const $preview = $panel.find('#fx-emoji-preview').hide();
  const showPreview = (src, fullName, isLocked = false) => {
    $preview.find('img').attr('src', src);
    const $nameEl = $preview.find('.fx-emoji-preview-name');
    if (isLocked) $nameEl.html(`<span class="fx-emoji-preview-lock">${LOCK_SVG}</span>${escHtml(fullName)}`);
    else $nameEl.text(fullName);
    $preview.css('display', 'flex');
  };
  const hidePreview = () => $preview.hide();

  const isSearching = !uiState.emojiManageMode && uiState.emojiSearchOpen && Boolean(uiState.emojiSearchQuery);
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

  const $body = $panel.find('#fx-emoji-body').empty();
  if (uiState.emojiManageMode) {
    renderEmojiManagerBody($panel, $body, chatKey, allGroups, manualSet, preserveMgrState, populateTabsBar, explicitMembers);
    return;
  }

  let itemsToRender = [];
  if (isSimpleMode) {
    const simpleGroup = allGroups.find((g) => g && g.id === simpleGroupId) || activeList[0]?.group || null;
    $panel.find('#fx-emoji-hdr-title').text(simpleGroup ? `${simpleGroup.name} (${simpleGroup.items.length})` : '暂无可用表情');
    $panel.find('#fx-emoji-hdr-tag').text('');
    if (simpleGroup) {
      itemsToRender = simpleGroup.items.map((it) => {
        const fk = `${simpleGroup.name}-${it.name}`;
        return { fullKey: fk, shortName: it.name, origUrl: fxOrigEmojiUrls[fk] || fxEmojiFullUrl(it.file) };
      });
    }
  } else if (isSearching) {
    itemsToRender = buildEmojiSearchResults(allGroups, activeIds, uiState.emojiSearchQuery);
    const lockedCnt = itemsToRender.filter((x) => x.isLocked).length;
    $panel.find('#fx-emoji-hdr-title').text(`搜索结果 (${itemsToRender.length})`);
    $panel.find('#fx-emoji-hdr-tag').text(lockedCnt > 0 ? `含 ${lockedCnt} 个未解锁` : '全部可用');
  } else if (uiState.activeEmojiTabId === '__recent__') {
    const unlockedMap = new Map();
    activeList.forEach(({ group }) => {
      group.items.forEach((it) => {
        const fk = `${group.name}-${it.name}`;
        unlockedMap.set(fk, { fullKey: fk, shortName: it.name, origUrl: fxOrigEmojiUrls[fk] || fxEmojiFullUrl(it.file) });
      });
    });
    itemsToRender = fxGetRecentEmojis().map((fk) => unlockedMap.get(fk)).filter(Boolean);
    $panel.find('#fx-emoji-hdr-title').text(`最近使用 (${itemsToRender.length})`);
    $panel.find('#fx-emoji-hdr-tag').text('快捷');
  } else if (uiState.activeEmojiTabId === '__fav__') {
    itemsToRender = fxGetFavoriteEmojis()
      .map((fk) => {
        const meta = fxFindEmojiMeta(fk);
        return meta ? { ...meta, isLocked: Boolean(meta.groupId && !activeIds.has(meta.groupId)) } : null;
      })
      .filter(Boolean);
    const lockedCnt = itemsToRender.filter((x) => x.isLocked).length;
    $panel.find('#fx-emoji-hdr-title').text(`收藏夹 (${itemsToRender.length})`);
    $panel.find('#fx-emoji-hdr-tag').text(lockedCnt > 0 ? `含 ${lockedCnt} 个未解锁` : '全局收藏');
  } else {
    const curEntry = activeList.find((x) => x.group.id === uiState.activeEmojiTabId) || activeList[0];
    const curGroup = curEntry ? curEntry.group : null;
    $panel.find('#fx-emoji-hdr-title').text(curGroup ? `${curGroup.name} (${curGroup.items.length})` : '暂无可用表情');
    $panel.find('#fx-emoji-hdr-tag').text(curEntry ? curEntry.reason : '');
    if (curGroup) {
      itemsToRender = curGroup.items.map((it) => {
        const fk = `${curGroup.name}-${it.name}`;
        return { fullKey: fk, shortName: it.name, origUrl: fxOrigEmojiUrls[fk] || fxEmojiFullUrl(it.file) };
      });
    }
  }

  const $grid = p$('<div class="fx-emoji-grid"></div>');
  $grid.on('mouseleave', hidePreview);
  $body.append($grid);

  if (itemsToRender.length === 0) {
    const emptyText = isSearching
      ? '没有匹配的表情，试试其他关键词'
      : uiState.activeEmojiTabId === '__recent__'
        ? '还没有最近使用过的表情，先去挑一个发送吧~'
        : uiState.activeEmojiTabId === '__fav__'
          ? '还没有收藏的表情，点击聊天中表情旁的 ★ 即可收藏~'
          : '当前分组暂无表情';
    $grid.append(`<div class="fx-emoji-empty">${emptyText}</div>`);
    return;
  }

  const BATCH_SIZE = 10;
  let offset = 0;
  const panelFavSet = new Set(fxGetFavoriteEmojis());
  const mountNextBatch = () => {
    if (renderSeq !== uiState.emojiRenderSeq || !$grid[0] || !$grid[0].isConnected) return;
    const frag = docObj.createDocumentFragment();
    const end = Math.min(offset + BATCH_SIZE, itemsToRender.length);
    for (let i = offset; i < end; i++) {
      const it = itemsToRender[i];
      const card = docObj.createElement('div');
      card.className = 'fx-emoji-card' + (it.isLocked ? ' is-locked' : '');
      const slot = docObj.createElement('div');
      slot.className = 'fx-emoji-slot';
      const img = docObj.createElement('img');
      img.className = 'fx-emoji-item';
      img.loading = 'lazy';
      img.decoding = 'async';
      img.dataset.origSrc = it.origUrl;
      img.src = fxResolveEmojiRenderSrc(it.origUrl);
      bindEmojiImgEvents(img);
      slot.appendChild(img);
      if (it.isLocked) {
        const lockBadge = docObj.createElement('span');
        lockBadge.className = 'fx-emoji-lock-badge';
        lockBadge.innerHTML = LOCK_SVG;
        slot.appendChild(lockBadge);
      }
      if (!isSimpleMode) {
        const isCardFav = panelFavSet.has(it.fullKey);
        const favBtn = docObj.createElement('button');
        favBtn.type = 'button';
        favBtn.className = 'fx-emoji-card-fav' + (isCardFav ? ' is-fav' : '');
        favBtn.title = isCardFav ? '取消收藏' : '加入收藏';
        favBtn.innerHTML = `<i class="${isCardFav ? 'fa-solid' : 'fa-regular'} fa-star"></i>`;
        favBtn.addEventListener('click', async (ev) => {
          ev.stopPropagation();
          const res = await fxToggleFavoriteEmoji(it.fullKey);
          if (res.added) panelFavSet.add(it.fullKey);
          else panelFavSet.delete(it.fullKey);
          fxSyncChatEmojiFavButtons(it.fullKey, res.added);
          notify(res.added ? 'success' : 'info', res.added ? `已收藏表情「${it.fullKey}」` : `已取消收藏「${it.fullKey}」`);
          if (uiState.activeEmojiTabId === '__fav__' && !isSearching) {
            hidePreview();
            fxRenderEmojiPanel(chatKey, false);
          } else {
            favBtn.classList.toggle('is-fav', res.added);
            favBtn.title = res.added ? '取消收藏' : '加入收藏';
            favBtn.innerHTML = `<i class="${res.added ? 'fa-solid' : 'fa-regular'} fa-star"></i>`;
          }
        });
        slot.appendChild(favBtn);
      }
      const label = docObj.createElement('div');
      label.className = 'fx-emoji-label';
      label.textContent = it.shortName;
      card.appendChild(slot);
      card.appendChild(label);
      card.addEventListener('mouseenter', () => {
        if (img.dataset.fxBroken !== '1') showPreview(img.currentSrc || img.src, it.fullKey, Boolean(it.isLocked));
      });
      card.addEventListener('mouseleave', hidePreview);
      card.addEventListener('click', (ev) => {
        ev.stopPropagation();
        if (fxEmojiManualRetry(img)) return;
        if (it.isLocked) {
          hidePreview();
          fxConfirmForceUnlockEmojiGroup(chatKey, it.groupId, it.groupName, fxRenderEmojiPanel);
          return;
        }
        hidePreview();
        if (!isSimpleMode) fxRecordRecentEmoji(it.fullKey);
        const tag = `[表情: ${fxNormalizeEmojiName(it.fullKey)}]`;
        if (customEmojiCtx && typeof customEmojiCtx.onPick === 'function') {
          customEmojiCtx.onPick(tag);
        } else {
          const $input = p$('#fx-input');
          const el = $input[0];
          if (el) {
            insertInlineTextAtCaret(el, tag);
            $input.trigger('input');
            try { el.focus(); } catch { /* ignore */ }
          }
        }
        fxCloseEmojiPanel(true);
      });
      frag.appendChild(card);
    }
    $grid[0].appendChild(frag);
    offset = end;
    if (offset < itemsToRender.length) {
      const raf = hw?.requestAnimationFrame || globalThis.requestAnimationFrame || ((cb) => setTimeout(cb, 16));
      raf(mountNextBatch);
    }
  };
  mountNextBatch();
}
