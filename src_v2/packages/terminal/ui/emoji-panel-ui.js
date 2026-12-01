/**
 * @file emoji-panel-ui.js
 * @description 飞讯表情包面板 UI（最近使用、全局收藏夹、动态分组与分帧懒挂载）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { FX_EMBEDDED_EMOJI_MAP } from '../data/feixun-db.js';
import { getHostWin, getHostDoc, getJQ, notify } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { fxOrigEmojiUrls, fxNormalizeEmojiName } from '../core/image-cache.js';
import {
  getFxEmojiMap,
  fxEmojiFullUrl,
  fxGetRecentEmojis,
  fxRecordRecentEmoji,
  fxGetFavoriteEmojis,
  fxToggleFavoriteEmoji,
  fxFindEmojiMeta,
  fxGetManualEmojiGroups,
  fxSyncEmojiMap,
  fxGetActiveEmojiGroups,
  fxLazyCacheQueue,
  fxResolveEmojiRenderSrc,
  fxEmojiManualRetry,
} from '../core/emoji-system.js';
import {
  bindEmojiImgEvents,
  fxConfirmForceUnlockEmojiGroup,
  renderEmojiManagerBody,
} from './emoji-mgr-ui.js';

const LOCK_SVG =
  '<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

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
  const activeList = fxGetActiveEmojiGroups(chatKey);
  const allGroups = fxEmojiMap && Array.isArray(fxEmojiMap.groups) ? fxEmojiMap.groups : FX_EMBEDDED_EMOJI_MAP.groups;
  const manualSet = new Set(fxGetManualEmojiGroups());
  const activeIds = new Set(activeList.map((x) => x.group.id));
  const tabsSignature = activeList.map((x) => x.group.id).join('|') + '@' + ((fxEmojiMap && fxEmojiMap.version) || '');

  if (
    !uiState.activeEmojiTabId ||
    (uiState.activeEmojiTabId !== '__recent__' && uiState.activeEmojiTabId !== '__fav__' && !activeIds.has(uiState.activeEmojiTabId))
  ) {
    uiState.activeEmojiTabId = activeList.length > 0 ? activeList[0].group.id : '__recent__';
  }

  const renderSeq = ++uiState.emojiRenderSeq;
  fxLazyCacheQueue.length = 0;

  const populateTabsBar = ($tabsEl, listToRender) => {
    $tabsEl.empty();
    const addTab = (gid, title, innerHtml) => {
      const $tab = p$(`<button type="button" class="fx-emoji-tab" data-gid="${escHtml(gid)}" title="${escHtml(title)}">${innerHtml}</button>`);
      $tab.find('img[data-orig-src]').each(function () { bindEmojiImgEvents(this); });
      $tab.on('click', (ev) => {
        ev.stopPropagation();
        if (!uiState.emojiManageMode && uiState.activeEmojiTabId === gid) return;
        uiState.emojiManageMode = false;
        uiState.activeEmojiTabId = gid;
        fxRenderEmojiPanel(chatKey, false);
      });
      $tabsEl.append($tab);
    };

    addTab('__recent__', '最近使用', '<i class="fa-regular fa-clock"></i>');
    addTab('__fav__', '收藏夹', '<i class="fa-solid fa-star"></i>');
    listToRender.forEach(({ group }) => {
      const iconOrig = fxEmojiFullUrl(group.icon);
      const iconSrc = fxResolveEmojiRenderSrc(iconOrig);
      addTab(group.id, group.name, `<img src="${escHtml(iconSrc)}" data-orig-src="${escHtml(iconOrig)}" loading="lazy" decoding="async">`);
    });

    const $addBtn = p$('<button type="button" id="fx-emoji-tab-add" class="fx-emoji-tab-add" title="手动解锁/管理其他表情包分组"><i class="fa-solid fa-plus"></i></button>');
    $addBtn.on('click', (ev) => {
      ev.stopPropagation();
      uiState.emojiManageMode = !uiState.emojiManageMode;
      fxRenderEmojiPanel(chatKey, false);
    });
    $tabsEl.append($addBtn);
    $tabsEl.find('.fx-emoji-tab').each(function () {
      p$(this).toggleClass('active', !uiState.emojiManageMode && p$(this).attr('data-gid') === uiState.activeEmojiTabId);
    });
    $addBtn.toggleClass('active', uiState.emojiManageMode);
  };

  if (forceRebuildTabs || $panel.attr('data-tabs-sig') !== tabsSignature || !$panel.find('.fx-emoji-tabs').length) {
    $panel.empty().attr('data-tabs-sig', tabsSignature);
    const $preview = p$('<div id="fx-emoji-preview" class="fx-emoji-preview"><img src="" alt=""><div class="fx-emoji-preview-name"></div></div>');
    const $inner = p$('<div class="fx-emoji-inner"></div>');
    const $header = p$(`<div class="fx-emoji-header"><span id="fx-emoji-hdr-title"></span><div class="fx-emoji-header-right"><span id="fx-emoji-hdr-tag" class="fx-emoji-header-tag"></span><button type="button" id="fx-emoji-refresh-btn" class="fx-emoji-refresh-btn" title="检查并更新表情包（当前 ${escHtml((fxEmojiMap && fxEmojiMap.version) || '-')}）"><i class="fa-solid fa-arrows-rotate"></i></button></div></div>`);
    $header.find('#fx-emoji-refresh-btn').on('click', (ev) => { ev.stopPropagation(); fxSyncEmojiMap(true); });

    const $body = p$('<div id="fx-emoji-body" style="flex:1;display:flex;flex-direction:column;overflow:hidden;"></div>');
    const $tabs = p$('<div class="fx-emoji-tabs"></div>');
    $tabs[0].addEventListener('wheel', function (e) {
      if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { e.preventDefault(); this.scrollLeft += e.deltaY; }
    }, { passive: false });

    populateTabsBar($tabs, activeList);
    $inner.append($header, $body, $tabs);
    $panel.append($preview, $inner);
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

  $panel.find('.fx-emoji-tab').each(function () {
    const isAct = !uiState.emojiManageMode && p$(this).attr('data-gid') === uiState.activeEmojiTabId;
    p$(this).toggleClass('active', isAct);
    if (isAct && typeof this.scrollIntoView === 'function') {
      try { this.scrollIntoView({ behavior: 'smooth', inline: 'nearest', block: 'nearest' }); } catch { /* ignore */ }
    }
  });
  $panel.find('#fx-emoji-tab-add').toggleClass('active', uiState.emojiManageMode)
    .find('i').attr('class', `fa-solid ${uiState.emojiManageMode ? 'fa-check' : 'fa-plus'}`);

  const $body = $panel.find('#fx-emoji-body').empty();
  if (uiState.emojiManageMode) {
    renderEmojiManagerBody($panel, $body, chatKey, allGroups, manualSet, preserveMgrState, populateTabsBar);
    return;
  }

  let itemsToRender = [];
  if (uiState.activeEmojiTabId === '__recent__') {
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
    const emptyText = uiState.activeEmojiTabId === '__recent__'
      ? '还没有最近使用过的表情，先去挑一个发送吧~'
      : uiState.activeEmojiTabId === '__fav__'
        ? '还没有收藏的表情，点击聊天中表情旁的 ★ 即可收藏~'
        : '当前分组暂无表情';
    $grid.append(`<div class="fx-emoji-empty">${emptyText}</div>`);
    return;
  }

  const BATCH_SIZE = 8;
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
        if (uiState.activeEmojiTabId === '__fav__') {
          hidePreview();
          fxRenderEmojiPanel(chatKey, false);
        } else {
          favBtn.classList.toggle('is-fav', res.added);
          favBtn.title = res.added ? '取消收藏' : '加入收藏';
          favBtn.innerHTML = `<i class="${res.added ? 'fa-solid' : 'fa-regular'} fa-star"></i>`;
        }
      });
      slot.appendChild(favBtn);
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
        fxRecordRecentEmoji(it.fullKey);
        const $input = p$('#fx-input');
        $input.val(($input.val() || '') + `[表情: ${fxNormalizeEmojiName(it.fullKey)}]`).trigger('input');
        p$('#fx-emoji-panel').hide();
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
