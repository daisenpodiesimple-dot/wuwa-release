/**
 * @file moments-tab-ui.js
 * @description 「发现」入口挂载与「好友动态」沉浸式视图主控制器（UI Kit 浮层/轻提示与 DisposableStore）
 */

import { DisposableStore, asElement } from '../../../shared/utils/dom.js';
import { getHostDoc, getJQ, getPlayerName } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import { getFxUserProfile } from '../core/storage-config.js';
import { syncMomentsToWorldbookIfNeeded } from '../core/worldbook-sync.js';
import { isTaskInFlight } from '../core/services/task-runner.js';
import { getMomentsConfig, getMomentsStore, markMomentsRead, addPlayerMomentComment } from '../core/moments-store.js';
import { buildMomentsPlan } from '../core/moments-planner.js';
import { loadMomentsCoverUrl } from '../core/moments-media.js';
import { requestMomentsFeed, requestMomentReactions } from '../core/moments-engine.js';
import {
  resetMomentsPageLimit, expandMomentsPageLimit, isMomentsSortByTimeEnabled, toggleMomentsSortByTime,
} from '../core/feed-time-pager.js';
import { syncHeaderAndViews, switchRootTab } from './shell-layout.js';
import { bindEmojiTokenInput, insertEmojiTokenAtCursor } from './composer-tokens.js';
import { createImmersiveScrollController, createOverlayScrollbarController } from './kit/media.js';
import { createToastController } from './kit/toast.js';
import { bindScrollLoadMore } from './kit/list-widgets.js';
import { bindAvatarFallback } from './kit/avatar-media.js';
import { fxCloseEmojiPanel, fxOpenScopedEmojiPicker } from './emoji-panel-ui.js';
import {
  hydrateMomentPhotos, updateDiscoverBadge, renderDiscoverTab as renderDiscoverTabBase,
  buildMomentsStreamHtml, buildInteractBoxHtml, buildReplyDrawerInnerHtml, buildMainlineSyncChipHtml,
} from './moments-render.js';
import {
  setMomentsHasCustomCover, syncComposeWorldPlace, openMomentsDigestModal,
  openRefreshRegionSheet, updateComposeAudienceUI, applyMomentsSearchFilter, bindMomentsComposeAndOverlays,
} from './moments-compose-ui.js';
import { mountMomentsTemplate, handleMomentsStreamClick } from './moments-tab-helpers.js';

export { updateDiscoverBadge, openMomentsDigestModal };

export function renderDiscoverTab() {
  renderDiscoverTabBase();
  uiHooks.syncDiscoverRadioPill?.();
}

const replyState = { activeReplyPostId: '', activeReplyTarget: '', activeReplyCommentId: '' };
let momentsMountStore = null;
let syncMomentsScrollbar = null;

const momentsToast = createToastController({ id: 'fx-mom-toast-pill' });

function trackTimer(store, fn, ms) {
  const tid = setTimeout(fn, ms);
  store?.add?.(() => clearTimeout(tid));
  return tid;
}

function showMomentsToast(msg, keepOpen = false) {
  if (!msg) { momentsToast.hide(); return; }
  momentsToast.show(msg, {
    keepOpen,
    onAutoHide: () => { if (uiState.momentsStatusText === msg) uiState.momentsStatusText = ''; },
  });
}

function openSharedEmojiPicker(explicitMembers, targetEl, triggerEl) {
  fxOpenScopedEmojiPicker({
    triggerEl, chatKey: 'group_moments',
    context: { explicitMembers, onPick: (tag) => insertEmojiTokenAtCursor(targetEl, tag) },
  });
}

const syncImmersiveHeader = createImmersiveScrollController({
  scrollSel: '#fx-mom-scroll', scrolledClass: 'fx-moments-scrolled', enterTop: 142, exitTop: 108, forceTop: 142,
  isViewActive: () => uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'moments' && !uiState.activeOverlayView,
  isForced: () => Boolean(getJQ()?.('#fx-mom-search-bar').hasClass('is-open')),
});

function syncScrollHeaderState(immediate = false) {
  syncImmersiveHeader(immediate);
  syncMomentsScrollbar?.(immediate);
}

function refreshSyncChipsInPlace() {
  const p$ = getJQ();
  if (!p$) return;
  const plan = buildMomentsPlan(null);
  const syncOn = getMomentsConfig().sync_to_mainline !== false;
  plan.posts.forEach((post) => {
    const $slot = p$(`#fx-mom-stream .fx-mom-card[data-post-id="${post.id}"] .fx-mom-head-sync`);
    if (!$slot.length) return;
    if (!syncOn) { $slot.empty(); return; }
    $slot.html(buildMainlineSyncChipHtml({
      syncOn, isSynced: plan.syncedPostIds.has(post.id), excluded: Boolean(post.excludeFromMainline),
      actionAttrName: 'data-mom-action', idAttrName: 'data-post-id', actionTargetId: post.id, itemLabel: '这条动态',
    }));
  });
}

function setCardReplyDrawerState(postId, open, targetAuthor = '', commentId = '') {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-mom-stream .fx-mom-reply-wrap.is-open').each(function () {
    const wid = p$(this).attr('data-reply-wrap');
    if (wid !== postId || !open) {
      p$(this).removeClass('is-open');
      p$(`#fx-mom-stream .fx-mom-card[data-post-id="${wid}"] [data-mom-action="comment"]`).removeClass('is-active');
    }
  });
  p$('#fx-mom-stream .fx-mom-comment-row.is-replying').removeClass('is-replying');

  if (!open || !postId) {
    replyState.activeReplyPostId = ''; replyState.activeReplyTarget = ''; replyState.activeReplyCommentId = '';
    fxCloseEmojiPanel(false);
    return;
  }

  replyState.activeReplyPostId = postId;
  replyState.activeReplyTarget = targetAuthor;
  replyState.activeReplyCommentId = commentId;
  const $card = p$(`#fx-mom-stream .fx-mom-card[data-post-id="${postId}"]`);
  const $wrap = $card.find(`.fx-mom-reply-wrap[data-reply-wrap="${postId}"]`);
  const $inner = $wrap.find('.fx-mom-reply-inner').html(buildReplyDrawerInnerHtml(postId, targetAuthor));
  bindEmojiTokenInput($inner.find('.fx-mom-reply-input')[0]);
  $card.find('[data-mom-action="comment"]').addClass('is-active');
  if (commentId) $card.find(`.fx-mom-comment-row[data-mom-comment-id="${commentId}"]`).addClass('is-replying');
  void $wrap[0]?.offsetHeight;
  $wrap.addClass('is-open');
  trackTimer(momentsMountStore, () => { try { $inner.find('.fx-mom-reply-input')[0]?.focus?.(); } catch { /* ignore */ } }, 50);
}

function setCardReactBusyInPlace(postId, busy) {
  const $btn = getJQ()?.(`#fx-mom-stream .fx-mom-card[data-post-id="${postId}"] [data-mom-action="react"]`);
  if (!$btn?.length) return;
  $btn.toggleClass('is-busy', busy).prop('disabled', busy);
  $btn.find('i').attr('class', busy ? 'fa-solid fa-spinner fa-spin' : 'fa-regular fa-comment-dots');
  $btn.find('span').text(busy ? '等待回应...' : '等回应');
}

export function renderMomentsView() {
  const p$ = getJQ();
  if (!p$ || !p$('#fx-view-moments').length) return;

  const playerName = getPlayerName() || '漂泊者';
  const profile = getFxUserProfile();
  p$('#fx-mom-hero-name').text(playerName);
  if (profile.avatar) {
    p$('#fx-mom-hero-avatar-img').attr('src', profile.avatar).show();
    p$('#fx-mom-hero-avatar-fallback').hide();
  } else {
    p$('#fx-mom-hero-avatar-img').attr('src', '').hide();
    p$('#fx-mom-hero-avatar-fallback').text(playerName.slice(0, 1) || '漂').show();
  }
  if (profile.signature) p$('#fx-mom-hero-sig').text(profile.signature).show();
  else p$('#fx-mom-hero-sig').hide();

  loadMomentsCoverUrl().then((coverUrl) => {
    setMomentsHasCustomCover(Boolean(coverUrl));
    const $img = p$('#fx-mom-cover-img');
    if (coverUrl) { if ($img.attr('src') !== coverUrl) $img.attr('src', coverUrl); $img.show(); }
    else $img.attr('src', '').hide();
  }).catch(() => {});

  const plan = buildMomentsPlan(null);
  p$('#fx-mom-pop-sort').toggleClass('is-active', isMomentsSortByTimeEnabled());
  p$('#fx-moments-refresh-btn').toggleClass('is-spinning', isTaskInFlight('moments', (t) => !t._finished && t.payload?.mode === 'feed'));
  updateComposeAudienceUI(plan.friends);
  updateDiscoverBadge();
  showMomentsToast(uiState.momentsStatusText && !uiState.momentsStatusText.includes('正在') ? uiState.momentsStatusText : '', false);
  syncComposeWorldPlace(plan.worldCtx.place || '');

  const scrollEl = p$('#fx-mom-scroll')[0];
  const targetTop = typeof uiState.pendingMomentsScrollTop === 'number' ? uiState.pendingMomentsScrollTop : scrollEl ? scrollEl.scrollTop : 0;
  uiState.pendingMomentsScrollTop = null;
  const $stream = p$('#fx-mom-stream');
  const hasSearch = Boolean(String(p$('#fx-mom-search-input').val() || '').trim());
  $stream.html(buildMomentsStreamHtml(plan, { ...replyState, hasSearch }));
  $stream.find('.fx-mom-reply-input').each(function () { bindEmojiTokenInput(this); });
  hydrateMomentPhotos($stream);
  applyMomentsSearchFilter();
  if (scrollEl && targetTop > 0) {
    const prevBeh = scrollEl.style.scrollBehavior;
    scrollEl.style.scrollBehavior = 'auto'; scrollEl.scrollTop = targetTop; scrollEl.style.scrollBehavior = prevBeh;
  }
  syncScrollHeaderState(true);
}

export async function openMomentsSubView() {
  resetMomentsPageLimit();
  uiState.activeOverlayView = null;
  uiState.activeRootTab = 'discover';
  uiState.activeDiscoverSubView = 'moments';
  await markMomentsRead();
  updateDiscoverBadge();
  syncHeaderAndViews();
}

async function handleRefreshAction(regionFilter = 'random') {
  const p$ = getJQ();
  try {
    if (p$) p$('#fx-moments-refresh-btn').addClass('is-spinning');
    uiState.momentsStatusText = '';
    momentsToast.hide();
    const res = await requestMomentsFeed({ force: true, silent: false, regionFilter });
    if (res?.skipped && p$) p$('#fx-moments-refresh-btn').removeClass('is-spinning');
  } catch (err) {
    console.warn('[终端] 刷新好友动态失败:', err);
    if (p$) p$('#fx-moments-refresh-btn').removeClass('is-spinning');
    momentsToast.show(err?.message || '刷新好友动态失败', { type: 'warning' });
  }
}

async function submitInlineReply(postId) {
  const p$ = getJQ();
  const $card = p$?.(`#fx-mom-stream .fx-mom-card[data-post-id="${postId}"]`);
  const text = String($card?.find('.fx-mom-reply-input').val() || '').trim();
  if (!text) return;
  try {
    await addPlayerMomentComment(postId, text, replyState.activeReplyTarget);
    setCardReplyDrawerState('', false);
    const freshPost = getMomentsStore().posts.find((x) => x && x.id === postId);
    if (freshPost) $card.find(`.fx-mom-interact-slot[data-interact-slot="${postId}"]`).html(buildInteractBoxHtml(freshPost));
    refreshSyncChipsInPlace(); syncMomentsToWorldbookIfNeeded().catch(() => {});
    showMomentsToast('评论已发送', false);
    if (getMomentsConfig().auto_react_player) {
      setCardReactBusyInPlace(postId, true);
      await requestMomentReactions(postId, { force: true });
    }
  } catch (err) {
    momentsToast.show(err?.message || '评论发送失败', { type: 'error' });
  }
}

export function mountAndBindMomentsUI(disposables = null) {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc) return;

  momentsMountStore?.dispose?.();
  const store = new DisposableStore();
  momentsMountStore = store;
  if (disposables?.add) disposables.add(() => store.dispose());
  store.add(() => { momentsToast.hide(); if (momentsMountStore === store) { momentsMountStore = null; syncMomentsScrollbar = null; } });

  mountMomentsTemplate(p$, doc);
  bindEmojiTokenInput(doc.getElementById('fx-mom-compose-text'));
  syncMomentsScrollbar = createOverlayScrollbarController({
    scrollSel: '#fx-mom-scroll', trackSel: '#fx-mom-scrollbar', thumbSel: '#fx-mom-scrollbar-thumb', disposables: store,
  });

  const onIdClick = (id, fn) => { const el = doc.getElementById(id); if (el) store.listen(el, 'click', fn); };
  onIdClick('fx-discover-open-moments', () => { openMomentsSubView().catch(() => {}); });
  onIdClick('fx-moments-refresh-btn', (e) => {
    e.stopPropagation();
    if (isTaskInFlight('moments', (t) => !t._finished && t.payload?.mode === 'feed')) {
      momentsToast.show('正在刷新动态，请稍候', { type: 'info' }); return;
    }
    openRefreshRegionSheet();
  });

  const scrollEl = doc.getElementById('fx-mom-scroll');
  if (scrollEl) {
    store.listen(scrollEl, 'scroll', () => syncScrollHeaderState(), { passive: true });
    bindScrollLoadMore(scrollEl, {
      threshold: 140,
      canLoadMore: () => !String(doc.getElementById('fx-mom-search-input')?.value || '').trim(),
      onLoadMore: () => { if (expandMomentsPageLimit(getMomentsStore().posts.length)) renderMomentsView(); },
      disposables: store,
    });
  }

  onIdClick('fx-mom-pop-sort', async () => {
    const on = await toggleMomentsSortByTime();
    if (scrollEl) scrollEl.scrollTop = 0;
    renderMomentsView();
    showMomentsToast(on ? '已按时间从新到旧排序' : '已恢复默认排序', false);
  });
  syncMomentsScrollbar(true);
  onIdClick('fx-mom-hero-avatar', (e) => { e.stopPropagation(); switchRootTab('me'); });

  bindMomentsComposeAndOverlays({
    openSharedEmojiPicker, renderMomentsView, setCardReactBusyInPlace,
    onSelectRefreshRegion: (regionId) => handleRefreshAction(regionId),
    onSyncScrollHeader: () => syncScrollHeaderState(true),
    disposables: store,
  });

  const streamEl = doc.getElementById('fx-mom-stream');
  if (streamEl) {
    bindAvatarFallback(streamEl, { disposables: store });
    store.listen(streamEl, 'click', (ev) => handleMomentsStreamClick(ev, {
      p$, scrollEl, store, state: replyState, setCardReplyDrawerState, setCardReactBusyInPlace,
      refreshSyncChipsInPlace, openSharedEmojiPicker, submitInlineReply, renderMomentsView, showMomentsToast,
    }));
    store.listen(streamEl, 'keydown', (ev) => {
      const inp = asElement(ev.target)?.closest?.('.fx-mom-reply-input');
      if (!inp) return;
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        const pid = inp.closest('.fx-mom-reply-box')?.getAttribute('data-post-id');
        if (pid) submitInlineReply(pid);
      } else if (ev.key === 'Escape') {
        setCardReplyDrawerState('', false);
      }
    });
  }
  updateDiscoverBadge();
}
