/**
 * @file emoji-panel-ui.js
 * @description 飞讯表情包面板 UI（最近使用、全局收藏夹、全局解锁搜索、底部横向拖拽与向上展开抽屉）
 */

import { DisposableStore, asElement } from '../../../shared/utils/dom.js';
import { FX_EMBEDDED_EMOJI_MAP } from '../data/feixun-db.js';
import { getHostWin, getHostDoc, getJQ } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { fxNormalizeEmojiName } from '../core/image-cache.js';
import {
  getFxEmojiMap, fxGetFavoriteEmojis, fxToggleFavoriteEmoji, fxGetManualEmojiGroups,
  fxSyncEmojiMap, fxGetActiveEmojiGroups, fxLazyCacheQueue, fxRecordRecentEmoji,
} from '../core/emoji-system.js';
import { buildEmojiSearchResults, fxConfirmForceUnlockEmojiGroup, renderEmojiManagerBody } from './emoji-mgr-ui.js';
import { bindHorizontalDragScroll } from './kit/gestures.js';
import { showToast } from './kit/toast.js';
import { insertInlineTextAtCaret } from './composer-draft.js';
import { positionAnchoredEmojiPanel, startEmojiAnchorTracker, stopEmojiAnchorTracker } from './kit/emoji-anchor.js';
import {
  buildEmojiPanelShellHtml, buildEmojiTabsAndChipsHtml, hideEmojiPreview, syncEmojiControls,
  resolveEmojiViewData, createEmojiCardEl, bindEmojiGridHoverAndClicks,
} from './emoji-panel-render.js';

let customEmojiCtx = null, lastEmojiAnchorEl = null, panelShellStore = null, mgrBodyStore = null;
let activeChatKey = '', pendingBatchHandle = null, searchFocusTimer = null, searchDebounceTimer = null, emojiCloseTimer = null;

function clearEmojiCloseTimer() {
  if (emojiCloseTimer) { clearTimeout(emojiCloseTimer); emojiCloseTimer = null; }
}

function clearSearchDebounce() {
  if (searchDebounceTimer) { clearTimeout(searchDebounceTimer); searchDebounceTimer = null; }
}

function cancelScheduledBatch() {
  if (!pendingBatchHandle) return;
  const hw = getHostWin();
  if (pendingBatchHandle.isRaf) (hw?.cancelAnimationFrame || globalThis.cancelAnimationFrame)?.(pendingBatchHandle.id);
  else clearTimeout(pendingBatchHandle.id);
  pendingBatchHandle = null;
}

function disposeEmojiPanelRuntime() {
  cancelScheduledBatch();
  clearSearchDebounce();
  clearEmojiCloseTimer();
  if (searchFocusTimer) { clearTimeout(searchFocusTimer); searchFocusTimer = null; }
  mgrBodyStore?.dispose(); mgrBodyStore = null;
  panelShellStore?.dispose(); panelShellStore = null;
  stopEmojiAnchorTracker();
  lastEmojiAnchorEl?.classList?.remove?.('is-open');
  lastEmojiAnchorEl = null; customEmojiCtx = null;
}

function resetEmojiPanelSession() {
  clearSearchDebounce();
  if (searchFocusTimer) { clearTimeout(searchFocusTimer); searchFocusTimer = null; }
  mgrBodyStore?.dispose(); mgrBodyStore = null;
  Object.assign(uiState, { activeEmojiTabId: null, emojiManageMode: false, emojiSearchOpen: false, emojiSearchQuery: '', emojiTabsExpanded: false });
  fxRestoreEmojiPanelToChat();
}

function ensureEmojiPanelResetRegistered() {
  registerRuntimeResettable('terminal:emoji-panel:session', resetEmojiPanelSession, { scope: 'chat_changed' });
  registerRuntimeResettable('terminal:emoji-panel', disposeEmojiPanelRuntime, { scope: 'teardown' });
}

export function fxSetEmojiPickerContext(ctx) {
  customEmojiCtx = ctx || null;
}

export function fxCloseEmojiPanel(immediate = false) {
  const p$ = getJQ();
  cancelScheduledBatch();
  clearSearchDebounce();
  lastEmojiAnchorEl?.classList?.remove?.('is-open');
  lastEmojiAnchorEl = null;
  stopEmojiAnchorTracker();
  if (!p$) { clearEmojiCloseTimer(); return; }
  p$('#fx-emoji-toggle').removeClass('is-open');
  const $ep = p$('#fx-emoji-panel');
  if (!$ep.length) { clearEmojiCloseTimer(); return; }
  if (!immediate && $ep.hasClass('is-closing')) return;
  clearEmojiCloseTimer();
  if (immediate || !$ep.hasClass('is-open')) {
    $ep.removeClass('is-open is-closing').hide();
    return;
  }
  $ep.removeClass('is-open').addClass('is-closing');
  emojiCloseTimer = setTimeout(() => {
    emojiCloseTimer = null;
    $ep.removeClass('is-closing').hide();
  }, 200);
}

export function fxRestoreEmojiPanelToChat() {
  const p$ = getJQ();
  cancelScheduledBatch();
  clearSearchDebounce();
  clearEmojiCloseTimer();
  customEmojiCtx = null;
  lastEmojiAnchorEl?.classList?.remove?.('is-open');
  lastEmojiAnchorEl = null;
  stopEmojiAnchorTracker();
  if (!p$) return;
  p$('#fx-emoji-toggle').removeClass('is-open');
  const $ep = p$('#fx-emoji-panel');
  if ($ep.length) $ep.removeClass('is-open is-closing is-moments-picker is-simple-picker is-below').hide();
}

export function fxOpenAnchoredEmojiPanel(triggerEl, renderFn) {
  ensureEmojiPanelResetRegistered();
  const p$ = getJQ(), $ep = p$?.('#fx-emoji-panel'), $host = p$?.('#fx-main-panel');
  if (!$ep?.length || !$host?.length) return false;
  if ($ep.hasClass('is-open') && triggerEl && lastEmojiAnchorEl === triggerEl) { fxCloseEmojiPanel(false); return false; }
  clearEmojiCloseTimer();
  $ep.removeClass('is-closing');
  if ($ep.parent()[0] !== $host[0]) $ep.appendTo($host);
  if (lastEmojiAnchorEl && lastEmojiAnchorEl !== triggerEl) lastEmojiAnchorEl.classList?.remove?.('is-open');
  lastEmojiAnchorEl = triggerEl || null;
  p$('#fx-emoji-toggle').toggleClass('is-open', triggerEl?.id === 'fx-emoji-toggle');
  if (typeof renderFn === 'function') renderFn();

  $ep.css({ display: 'flex', visibility: 'hidden', left: '8px', top: '8px', bottom: 'auto', right: 'auto' });
  positionAnchoredEmojiPanel(triggerEl);
  $ep.css('visibility', '').addClass('is-open');
  startEmojiAnchorTracker(triggerEl, () => fxCloseEmojiPanel(true));
  return true;
}

export function fxOpenScopedEmojiPicker({ triggerEl, chatKey, context, momentsStyle = true }) {
  const p$ = getJQ();
  if (!p$) return false;
  fxSetEmojiPickerContext(context || null);
  uiState.emojiManageMode = false;
  uiState.emojiTabsExpanded = false;
  p$('#fx-emoji-panel').toggleClass('is-moments-picker', Boolean(momentsStyle)).removeClass('is-simple-picker');
  return fxOpenAnchoredEmojiPanel(triggerEl, () => fxRenderEmojiPanel(chatKey, true));
}

export function bindEmojiPanelOutsideClick(disposables) {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc || !disposables) return;
  disposables.add(disposeEmojiPanelRuntime);
  disposables.listen(doc, 'click', (e) => {
    if (!p$('#fx-emoji-panel').hasClass('is-open')) return;
    if (!p$(e.target).closest('#fx-emoji-panel, #fx-emoji-unlock-modal, [data-emoji-trigger]').length) fxCloseEmojiPanel(false);
  });
}

export function fxSyncChatEmojiFavButtons(fullKey, isFav) {
  const p$ = getJQ();
  if (!fullKey || !p$) return;
  const fav = Boolean(isFav);
  p$('#fx-global-emoji-fav, #fx-chat-area .fx-emoji-fav-btn')
    .filter((_, el) => p$(el).attr('data-emoji-key') === fullKey)
    .each((_, el) => {
      const $btn = p$(el);
      $btn.toggleClass('is-fav', fav).attr('title', fav ? '取消收藏' : '加入收藏');
      $btn.find('i').attr('class', `${fav ? 'fa-solid' : 'fa-regular'} fa-star`);
    });
}

function mountShellAndBind($panel, fxEmojiMap, activeList, tabsSignature) {
  panelShellStore?.dispose();
  const shellStore = new DisposableStore();
  panelShellStore = shellStore;
  clearSearchDebounce();
  if (searchFocusTimer) { clearTimeout(searchFocusTimer); searchFocusTimer = null; }
  shellStore.add(clearSearchDebounce);

  $panel.attr('data-tabs-sig', tabsSignature).html(buildEmojiPanelShellHtml((fxEmojiMap && fxEmojiMap.version) || '-'));
  $panel.find('#fx-emoji-search-clear').hide();

  const populateTabsBar = ($tabsEl, listToRender) => {
    const { tabsHtml, chipsHtml } = buildEmojiTabsAndChipsHtml(listToRender);
    $tabsEl.html(tabsHtml);
    $panel.find('#fx-emoji-up-drawer').html(chipsHtml);
  };
  const $tabs = $panel.find('.fx-emoji-tabs');
  bindHorizontalDragScroll($tabs[0], { disposables: shellStore });
  populateTabsBar($tabs, activeList);

  const selectGroupTab = (gid) => {
    clearSearchDebounce();
    uiState.emojiManageMode = false; uiState.emojiTabsExpanded = false;
    if (uiState.emojiSearchOpen && uiState.emojiSearchQuery) {
      uiState.emojiSearchQuery = '';
      $panel.find('#fx-emoji-search-input').val(''); $panel.find('#fx-emoji-search-clear').hide();
    }
    uiState.activeEmojiTabId = gid;
    fxRenderEmojiPanel(activeChatKey, false);
  };

  const panelEl = $panel[0];
  if (panelEl) {
    shellStore.listen(panelEl, 'click', (ev) => {
      const target = asElement(ev.target);
      if (!target) return;
      const tabBtn = target.closest('.fx-emoji-tab');
      if (tabBtn) {
        ev.stopPropagation();
        const gid = tabBtn.getAttribute('data-gid');
        if (gid && (uiState.emojiManageMode || uiState.emojiTabsExpanded || uiState.emojiSearchQuery || uiState.activeEmojiTabId !== gid)) selectGroupTab(gid);
        return;
      }
      const chipBtn = target.closest('.fx-emoji-up-chip');
      if (chipBtn) { ev.stopPropagation(); const gid = chipBtn.getAttribute('data-gid'); if (gid) selectGroupTab(gid); return; }
      if (target.closest('#fx-emoji-refresh-btn')) { ev.stopPropagation(); fxSyncEmojiMap(true); return; }
      if (target.closest('#fx-emoji-search-btn')) {
        ev.stopPropagation(); clearSearchDebounce();
        uiState.emojiManageMode = false; uiState.emojiTabsExpanded = false; uiState.emojiSearchOpen = !uiState.emojiSearchOpen;
        if (!uiState.emojiSearchOpen && uiState.emojiSearchQuery) {
          uiState.emojiSearchQuery = ''; $panel.find('#fx-emoji-search-input').val(''); $panel.find('#fx-emoji-search-clear').hide();
        }
        fxRenderEmojiPanel(activeChatKey, false);
        if (uiState.emojiSearchOpen) {
          if (searchFocusTimer) clearTimeout(searchFocusTimer);
          searchFocusTimer = setTimeout(() => { searchFocusTimer = null; try { $panel.find('#fx-emoji-search-input')[0]?.focus(); } catch { /* ignore */ } }, 35);
        }
        return;
      }
      if (target.closest('#fx-emoji-search-clear')) {
        ev.stopPropagation(); clearSearchDebounce();
        uiState.emojiSearchQuery = ''; $panel.find('#fx-emoji-search-input').val(''); $panel.find('#fx-emoji-search-clear').hide();
        fxRenderEmojiPanel(activeChatKey, false);
        try { $panel.find('#fx-emoji-search-input')[0]?.focus(); } catch { /* ignore */ }
        return;
      }
      if (target.closest('#fx-emoji-search-wrap')) { ev.stopPropagation(); return; }
      if (target.closest('#fx-emoji-tab-add')) {
        ev.stopPropagation(); uiState.emojiTabsExpanded = false; uiState.emojiManageMode = !uiState.emojiManageMode;
        fxRenderEmojiPanel(activeChatKey, false);
        return;
      }
      if (target.closest('#fx-emoji-expand-btn')) {
        ev.stopPropagation(); uiState.emojiManageMode = false; uiState.emojiTabsExpanded = !uiState.emojiTabsExpanded;
        $panel.find('#fx-emoji-up-drawer').toggleClass('is-open', uiState.emojiTabsExpanded);
        $panel.find('#fx-emoji-expand-btn').toggleClass('is-open', uiState.emojiTabsExpanded);
      }
    });

    const searchInpEl = $panel.find('#fx-emoji-search-input')[0];
    if (searchInpEl) {
      shellStore.listen(searchInpEl, 'input', () => {
        const val = String(searchInpEl.value || '');
        uiState.emojiSearchQuery = val.trim();
        $panel.find('#fx-emoji-search-clear').toggle(Boolean(val));
        clearSearchDebounce();
        if (!uiState.emojiSearchQuery) { fxRenderEmojiPanel(activeChatKey, false); return; }
        searchDebounceTimer = setTimeout(() => { searchDebounceTimer = null; fxRenderEmojiPanel(activeChatKey, false); }, 150);
      });
      shellStore.listen(searchInpEl, 'keydown', (ev) => {
        if (ev.key !== 'Enter') return;
        ev.preventDefault(); clearSearchDebounce();
        uiState.emojiSearchQuery = String(searchInpEl.value || '').trim();
        fxRenderEmojiPanel(activeChatKey, false);
      });
    }
  }
  return populateTabsBar;
}

export function fxRenderEmojiPanel(chatKey, forceRebuildTabs = false, preserveMgrState = null) {
  ensureEmojiPanelResetRegistered();
  const p$ = getJQ();
  const docObj = getHostDoc();
  const hw = getHostWin();
  if (!p$ || !docObj) return;

  activeChatKey = chatKey;
  cancelScheduledBatch();
  mgrBodyStore?.dispose();
  mgrBodyStore = null;

  const $panel = p$('#fx-emoji-panel');
  const fxEmojiMap = getFxEmojiMap();
  const simpleGroupId = String(customEmojiCtx?.simpleGroupId || '').trim();
  const isSimpleMode = Boolean(simpleGroupId);
  $panel.toggleClass('is-simple-picker', isSimpleMode);
  const explicitMembers = customEmojiCtx?.explicitMembers ?? null;
  const activeList = fxGetActiveEmojiGroups(chatKey, explicitMembers);
  const allGroups = fxEmojiMap && Array.isArray(fxEmojiMap.groups) ? fxEmojiMap.groups : FX_EMBEDDED_EMOJI_MAP.groups;
  const activeIds = new Set(activeList.map((x) => x.group.id));
  const tabsSignature = (isSimpleMode ? `simple:${simpleGroupId}` : activeList.map((x) => x.group.id).join('|')) + '@' + ((fxEmojiMap && fxEmojiMap.version) || '');

  if (isSimpleMode) {
    uiState.emojiManageMode = false; uiState.emojiSearchOpen = false;
    uiState.emojiSearchQuery = ''; uiState.emojiTabsExpanded = false;
    uiState.activeEmojiTabId = simpleGroupId;
  } else if (!uiState.activeEmojiTabId || (uiState.activeEmojiTabId !== '__recent__' && uiState.activeEmojiTabId !== '__fav__' && !activeIds.has(uiState.activeEmojiTabId))) {
    uiState.activeEmojiTabId = activeList.length > 0 ? activeList[0].group.id : '__recent__';
  }

  const renderSeq = ++uiState.emojiRenderSeq;
  fxLazyCacheQueue.length = 0;

  let populateTabsBar = null;
  if (forceRebuildTabs || $panel.attr('data-tabs-sig') !== tabsSignature || !$panel.find('.fx-emoji-tabs').length) {
    populateTabsBar = mountShellAndBind($panel, fxEmojiMap, activeList, tabsSignature);
  } else {
    populateTabsBar = ($tabsEl, listToRender) => {
      const { tabsHtml, chipsHtml } = buildEmojiTabsAndChipsHtml(listToRender);
      $tabsEl.html(tabsHtml);
      $panel.find('#fx-emoji-up-drawer').html(chipsHtml);
    };
  }

  const isSearching = !uiState.emojiManageMode && uiState.emojiSearchOpen && Boolean(uiState.emojiSearchQuery);
  syncEmojiControls(p$, $panel, isSearching);

  const $body = $panel.find('#fx-emoji-body').empty();
  if (uiState.emojiManageMode) {
    mgrBodyStore = new DisposableStore();
    renderEmojiManagerBody($panel, $body, chatKey, allGroups, new Set(fxGetManualEmojiGroups()), preserveMgrState, populateTabsBar, explicitMembers, mgrBodyStore);
    return;
  }

  const viewData = resolveEmojiViewData({
    isSimpleMode, simpleGroupId, isSearching, activeTabId: uiState.activeEmojiTabId, activeIds, allGroups, activeList, searchQuery: uiState.emojiSearchQuery, buildSearchResults: buildEmojiSearchResults,
  });
  $panel.find('#fx-emoji-hdr-title').text(viewData.title);
  $panel.find('#fx-emoji-hdr-tag').text(viewData.tag);

  const $grid = p$('<div class="fx-emoji-grid"></div>');
  $body.append($grid);
  if (viewData.items.length === 0) { $grid.append(`<div class="fx-emoji-empty">${viewData.emptyText}</div>`); return; }

  const gridEl = $grid[0];
  const panelFavSet = new Set(fxGetFavoriteEmojis());
  const gridStore = new DisposableStore();
  mgrBodyStore = gridStore;

  bindEmojiGridHoverAndClicks({
    gridEl, $panel, hw, isSimpleMode, isSearching, panelFavSet, gridStore,
    onToggleFav: async (favBtn, fullKey) => {
      const res = await fxToggleFavoriteEmoji(fullKey);
      if (res.added) panelFavSet.add(fullKey); else panelFavSet.delete(fullKey);
      fxSyncChatEmojiFavButtons(fullKey, res.added);
      showToast(res.added ? `已收藏表情「${fullKey}」` : `已取消收藏「${fullKey}」`, res.added ? { type: 'success' } : {});
      if (uiState.activeEmojiTabId === '__fav__' && !isSearching) {
        hideEmojiPreview($panel);
        if (!res.added) {
          favBtn.closest('.fx-emoji-card')?.remove();
          const rmIdx = viewData.items.findIndex((x) => x.fullKey === fullKey);
          if (rmIdx >= 0) { viewData.items.splice(rmIdx, 1); if (rmIdx < offset) offset--; }
          const lockedCnt = viewData.items.filter((x) => x.isLocked).length;
          $panel.find('#fx-emoji-hdr-title').text(`收藏夹 (${viewData.items.length})`);
          $panel.find('#fx-emoji-hdr-tag').text(lockedCnt > 0 ? `含 ${lockedCnt} 个未解锁` : '全局收藏');
          if (viewData.items.length === 0) $grid.append(`<div class="fx-emoji-empty">${viewData.emptyText}</div>`);
        } else fxRenderEmojiPanel(activeChatKey, false);
      } else {
        favBtn.classList.toggle('is-fav', res.added);
        favBtn.title = res.added ? '取消收藏' : '加入收藏';
        favBtn.innerHTML = `<i class="${res.added ? 'fa-solid' : 'fa-regular'} fa-star"></i>`;
      }
    },
    onPickLocked: (groupId, groupName) => {
      fxConfirmForceUnlockEmojiGroup(activeChatKey, groupId, groupName, fxRenderEmojiPanel);
    },
    onPickEmoji: (fullKey) => {
      if (!isSimpleMode) fxRecordRecentEmoji(fullKey);
      const tag = `[表情: ${fxNormalizeEmojiName(fullKey)}]`;
      if (customEmojiCtx && typeof customEmojiCtx.onPick === 'function') customEmojiCtx.onPick(tag);
      else {
        const $input = p$('#fx-input');
        const el = $input[0];
        if (el) {
          insertInlineTextAtCaret(el, tag);
          if (typeof el.dispatchEvent === 'function') {
            el.dispatchEvent(typeof Event === 'function' ? new Event('input', { bubbles: true }) : { type: 'input', bubbles: true });
          }
          try { el.focus(); } catch { /* ignore */ }
        }
      }
      fxCloseEmojiPanel(false);
    },
  });

  const BATCH_SIZE = 10;
  let offset = 0;
  const mountNextBatch = () => {
    pendingBatchHandle = null;
    if (renderSeq !== uiState.emojiRenderSeq || !gridEl || !gridEl.isConnected) return;
    const frag = docObj.createDocumentFragment();
    const end = Math.min(offset + BATCH_SIZE, viewData.items.length);
    for (let i = offset; i < end; i++) frag.appendChild(createEmojiCardEl(docObj, viewData.items[i], { isSimpleMode, panelFavSet }));
    gridEl.appendChild(frag);
    offset = end;
    if (offset < viewData.items.length) {
      const raf = hw?.requestAnimationFrame || globalThis.requestAnimationFrame;
      pendingBatchHandle = typeof raf === 'function' ? { isRaf: true, id: raf(mountNextBatch) } : { isRaf: false, id: setTimeout(mountNextBatch, 16) };
    }
  };
  mountNextBatch();
}
