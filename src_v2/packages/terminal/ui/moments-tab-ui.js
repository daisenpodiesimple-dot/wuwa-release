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
import { getMomentsPageLimit, resetMomentsPageLimit, ensureMomentsPageForIndex, expandMomentsPageLimit, getOrderedMomentsPosts, isMomentsSortByTimeEnabled, toggleMomentsSortByTime } from '../core/feed-time-pager.js';
import { syncHeaderAndViews } from './shell-layout.js';
import { navigateTo } from './shell/shell-router.js';
import { bindEmojiTokenInput, insertEmojiTokenAtCursor } from './composer-tokens.js';
import { createImmersiveScrollController, createOverlayScrollbarController } from './kit/media.js';
import { createToastController } from './kit/toast.js';
import { bindScrollLoadMore, renderPager } from './kit/list-widgets.js';
import { bindAvatarFallback } from './kit/avatar-media.js';
import { fxCloseEmojiPanel, fxOpenScopedEmojiPicker } from './emoji-panel-ui.js';
import { hydrateMomentPhotos, updateDiscoverBadge, renderDiscoverTab as renderDiscoverTabBase, buildMomentsStreamHtml, buildMomentsSliceHtml, buildInteractBoxHtml, buildReplyDrawerInnerHtml } from './moments-render.js';
import { setMomentsHasCustomCover, syncComposeWorldPlace, openMomentsDigestModal, openRefreshRegionSheet, updateComposeAudienceUI, applyMomentsSearchFilter, bindMomentsComposeAndOverlays } from './moments-compose-ui.js';
import { mountMomentsTemplate, handleMomentsStreamClick, computeMomentsBaseSig, refreshSyncChipsInPlace } from './moments-tab-helpers.js';
import { bindMomentsReplyInput, bindMomentsMentionOverlay, closeMomentsMentionPopup, handleMomentsMentionKeydown, toggleMomentsMentionFromButton } from './moments-mention-ui.js';
import { isMomentsPcDesktopActive, mountMomentsPcSidebar, syncMomentsPcSidebar, syncMomentsPcCover, applyMomentsPcFilter, hasMomentsPcFilter, resetMomentsPcFilter } from './pc-moments-desktop.js';

export { updateDiscoverBadge, openMomentsDigestModal };
export function renderDiscoverTab() { renderDiscoverTabBase(); uiHooks.syncDiscoverRadioPill?.(); }

const replyState = { activeReplyPostId: '', activeReplyTarget: '', activeReplyCommentId: '' };
let [momentsMountStore, streamInputsStore, replyDrawerStore, syncMomentsScrollbar] = [null, null, null, null];
let [lastMomBaseSig, lastMomLimit, lastMomQuery, lastMomHasSearch] = ['', 0, '', false];

const resetMomentsRenderCache = () => { lastMomBaseSig = ''; lastMomLimit = 0; lastMomQuery = ''; lastMomHasSearch = false; };
const disposeReplyDrawer = () => { closeMomentsMentionPopup(); replyDrawerStore?.dispose?.(); replyDrawerStore = null; };
const disposeStreamInputs = () => { closeMomentsMentionPopup(); streamInputsStore?.dispose?.(); streamInputsStore = null; };
const syncMomentsSig = (plan = null) => { if (lastMomBaseSig) lastMomBaseSig = computeMomentsBaseSig(plan || buildMomentsPlan(null), replyState); };
const momentsToast = createToastController({ id: 'fx-mom-toast-pill' });

function ensureMomentsScrollbar() {
  if (!syncMomentsScrollbar && momentsMountStore) {
    syncMomentsScrollbar = createOverlayScrollbarController({
      scrollSel: '#fx-mom-scroll', trackSel: '#fx-mom-scrollbar', thumbSel: '#fx-mom-scrollbar-thumb', disposables: momentsMountStore,
    });
  }
  return syncMomentsScrollbar;
}

function trackTimer(store, fn, ms) { const tid = setTimeout(fn, ms); store?.add?.(() => clearTimeout(tid)); return tid; }

function showMomentsToast(msg, keepOpen = false) {
  if (!msg) { momentsToast.hide(); return; }
  momentsToast.show(msg, { keepOpen, onAutoHide: () => { if (uiState.momentsStatusText === msg) uiState.momentsStatusText = ''; } });
}

function openSharedEmojiPicker(explicitMembers, targetEl, triggerEl) {
  fxOpenScopedEmojiPicker({ triggerEl, chatKey: 'group_moments', context: { explicitMembers, onPick: (tag) => insertEmojiTokenAtCursor(targetEl, tag) } });
}

const syncImmersiveHeader = createImmersiveScrollController({
  scrollSel: '#fx-mom-scroll', scrolledClass: 'fx-moments-scrolled', enterTop: 142, exitTop: 108, forceTop: 142,
  isViewActive: () => uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'moments' && !uiState.activeOverlayView,
  isForced: () => Boolean(getJQ()?.('#fx-mom-search-bar').hasClass('is-open')) || isMomentsPcDesktopActive(),
});

function syncScrollHeaderState(immediate = false) { syncImmersiveHeader(immediate); syncMomentsScrollbar?.(immediate); }

function setCardReplyDrawerState(postId, open, targetAuthor = '', commentId = '') {
  const p$ = getJQ();
  if (!p$) return;
  disposeReplyDrawer();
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
    syncMomentsSig();
    return;
  }

  replyState.activeReplyPostId = postId;
  replyState.activeReplyTarget = targetAuthor;
  replyState.activeReplyCommentId = commentId;
  const $card = p$(`#fx-mom-stream .fx-mom-card[data-post-id="${postId}"]`);
  const $wrap = $card.find(`.fx-mom-reply-wrap[data-reply-wrap="${postId}"]`);
  const $inner = $wrap.find('.fx-mom-reply-inner').html(buildReplyDrawerInnerHtml(postId, targetAuthor));
  replyDrawerStore = new DisposableStore();
  bindMomentsReplyInput($inner.find('.fx-mom-reply-input')[0], replyDrawerStore);
  $card.find('[data-mom-action="comment"]').addClass('is-active');
  if (commentId) $card.find(`.fx-mom-comment-row[data-mom-comment-id="${commentId}"]`).addClass('is-replying');
  void $wrap[0]?.offsetHeight;
  $wrap.addClass('is-open');
  syncMomentsSig();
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
    syncMomentsPcCover(coverUrl);
  }).catch(() => {});

  const plan = buildMomentsPlan(null);
  const refreshing = isTaskInFlight('moments', (t) => !t._finished && t.payload?.mode === 'feed');
  p$('#fx-mom-pop-sort').toggleClass('is-active', isMomentsSortByTimeEnabled());
  p$('#fx-moments-refresh-btn').toggleClass('is-spinning', refreshing);
  updateComposeAudienceUI(plan.friends);
  updateDiscoverBadge();
  showMomentsToast(uiState.momentsStatusText && !uiState.momentsStatusText.includes('正在') ? uiState.momentsStatusText : '', false);
  syncComposeWorldPlace(plan.worldCtx.place || '');

  const [scrollEl, hasExplicitTop] = [p$('#fx-mom-scroll')[0], typeof uiState.pendingMomentsScrollTop === 'number'];
  const targetTop = hasExplicitTop ? uiState.pendingMomentsScrollTop : scrollEl ? scrollEl.scrollTop : 0;
  uiState.pendingMomentsScrollTop = null;
  ensureMomentsScrollbar();
  const $stream = p$('#fx-mom-stream');
  const streamEl = $stream[0];
  const q = String(p$('#fx-mom-search-input').val() || '').trim();
  const hasSearch = Boolean(q) || hasMomentsPcFilter();
  const limit = getMomentsPageLimit();
  const baseSig = computeMomentsBaseSig(plan, replyState);
  const canSkipAll = Boolean(streamEl?.children?.length && baseSig === lastMomBaseSig && hasSearch === lastMomHasSearch && (hasSearch || limit === lastMomLimit));

  if (canSkipAll) {
    // 原地切换过的等待按钮也需同步，停止时动态内容可能完全未变。
    $stream.find('[data-mom-action="react"]').each(function () {
      const postId = p$(this).attr('data-post-id');
      setCardReactBusyInPlace(postId, isTaskInFlight('moments', (t) => !t._finished && t.payload?.targetPostId === postId));
    });
    if (q !== lastMomQuery) { lastMomQuery = q; applyMomentsSearchFilter(); }
  } else {
    disposeReplyDrawer();
    disposeStreamInputs();
    streamInputsStore = new DisposableStore();
    $stream.html(buildMomentsStreamHtml(plan, { ...replyState, hasSearch }));
    $stream.find('.fx-mom-reply-input').each(function () { bindMomentsReplyInput(this, streamInputsStore); });
    hydrateMomentPhotos($stream);
    applyMomentsSearchFilter();
    lastMomBaseSig = baseSig; lastMomLimit = limit; lastMomQuery = q; lastMomHasSearch = hasSearch;
  }
  syncMomentsPcSidebar({ playerName, profile, posts: getOrderedMomentsPosts(getMomentsStore().posts || []), refreshing });
  if (scrollEl && (hasExplicitTop || targetTop > 0)) {
    const prevBeh = scrollEl.style.scrollBehavior;
    scrollEl.style.scrollBehavior = 'auto'; scrollEl.scrollTop = targetTop; scrollEl.style.scrollBehavior = prevBeh;
  }
  syncScrollHeaderState(true);
}

function appendMomentsPage() {
  const p$ = getJQ();
  const streamEl = p$?.('#fx-mom-stream')[0];
  if (!streamEl || typeof streamEl.insertAdjacentHTML !== 'function' || lastMomHasSearch) { renderMomentsView(); return; }
  const plan = buildMomentsPlan(null);
  const baseSig = computeMomentsBaseSig(plan, replyState);
  const prevCards = streamEl.querySelectorAll('.fx-mom-card');
  const nextLimit = getMomentsPageLimit();
  if (baseSig !== lastMomBaseSig || prevCards.length === 0 || nextLimit <= prevCards.length) { renderMomentsView(); return; }

  streamEl.querySelectorAll('.fx-feed-more-wrap, .fx-feed-more-end').forEach((el) => el.remove());
  const prevChildCount = streamEl.children.length;
  const sliceHtml = buildMomentsSliceHtml(plan, prevCards.length, nextLimit, { ...replyState, includePager: true });
  streamEl.insertAdjacentHTML('beforeend', sliceHtml);
  const newCards = Array.from(streamEl.children).slice(prevChildCount).filter((el) => el.classList?.contains('fx-mom-card'));
  if (newCards.length) {
    if (!streamInputsStore) streamInputsStore = new DisposableStore();
    newCards.forEach((card) => card.querySelectorAll('.fx-mom-reply-input').forEach((inp) => bindMomentsReplyInput(inp, streamInputsStore)));
    hydrateMomentPhotos(p$(newCards));
  }
  lastMomLimit = nextLimit;
  applyMomentsPcFilter();
  syncScrollHeaderState(true);
}

function removeMomentCardInPlace(postId) {
  const p$ = getJQ();
  const streamEl = p$?.('#fx-mom-stream')[0];
  if (!streamEl) { renderMomentsView(); return; }
  p$(`#fx-mom-stream .fx-mom-card[data-post-id="${postId}"]`).remove();
  const remaining = streamEl.querySelectorAll('.fx-mom-card').length;
  if (remaining === 0) { resetMomentsRenderCache(); renderMomentsView(); return; }
  if (!lastMomHasSearch) {
    streamEl.querySelectorAll('.fx-feed-more-wrap, .fx-feed-more-end').forEach((el) => el.remove());
    const pagerHtml = renderPager({ shownCount: remaining, totalCount: getMomentsStore().posts.length, pageSize: 10, action: 'load-more', actionAttr: 'data-mom-action' });
    if (pagerHtml) streamEl.insertAdjacentHTML('beforeend', pagerHtml);
  }
  refreshSyncChipsInPlace(p$);
  syncMomentsSig();
  syncScrollHeaderState(true);
}

export async function openMomentsSubView(opts = {}) {
  const targetPostId = String(opts?.targetPostId || '').trim();
  resetMomentsPageLimit();
  if (targetPostId) {
    resetMomentsPcFilter();
    const ordered = getOrderedMomentsPosts(getMomentsStore().posts || []);
    const idx = ordered.findIndex((p) => p && p.id === targetPostId);
    if (idx >= 0) ensureMomentsPageForIndex(idx);
    uiState.pendingMomentsScrollTop = 0;
    const p$ = getJQ();
    if (p$) {
      p$('#fx-mom-search-input').val('');
      p$('#fx-mom-search-clear').hide();
      p$('#fx-mom-search-bar').removeClass('is-open');
      p$('#fx-moments-search-btn').removeClass('is-active');
    }
  }
  uiState.activeOverlayView = null;
  uiState.activeRootTab = 'discover';
  uiState.activeDiscoverSubView = 'moments';
  await markMomentsRead();
  updateDiscoverBadge();
  syncHeaderAndViews({ ...(opts?.push ? { push: true } : {}), ...(opts?.root ? { root: true } : {}) });
}

async function handleRefreshAction(regionFilter = 'random', count = null) {
  const p$ = getJQ();
  try {
    if (p$) p$('#fx-moments-refresh-btn, #fx-mom-pc-refresh').addClass('is-spinning');
    uiState.momentsStatusText = '';
    momentsToast.hide();
    const res = await requestMomentsFeed({ force: true, silent: false, regionFilter, count });
    if (!res?.queued && p$) p$('#fx-moments-refresh-btn, #fx-mom-pc-refresh').removeClass('is-spinning');
  } catch (err) {
    console.warn('[终端] 刷新好友动态失败:', err);
    if (p$) p$('#fx-moments-refresh-btn, #fx-mom-pc-refresh').removeClass('is-spinning');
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
    refreshSyncChipsInPlace(p$); syncMomentsSig(); syncMomentsToWorldbookIfNeeded().catch(() => {});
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
  store.add(() => {
    momentsToast.hide();
    disposeReplyDrawer();
    disposeStreamInputs();
    resetMomentsRenderCache();
    if (momentsMountStore === store) { momentsMountStore = null; syncMomentsScrollbar = null; }
  });

  mountMomentsTemplate(p$, doc);
  mountMomentsPcSidebar(doc, store, { onFilterChange: () => renderMomentsView() });
  bindEmojiTokenInput(doc.getElementById('fx-mom-compose-text'), null, store);
  bindMomentsMentionOverlay(store);

  const onIdClick = (id, fn) => { const el = doc.getElementById(id); if (el) store.listen(el, 'click', fn); };
  onIdClick('fx-discover-open-moments', () => { openMomentsSubView().catch(() => {}); });
  onIdClick('fx-moments-refresh-btn', (e) => {
    e.stopPropagation();
    if (isTaskInFlight('moments', (t) => !t._finished && t.payload?.mode === 'feed')) { momentsToast.show('正在刷新动态，请稍候', { type: 'info' }); return; }
    openRefreshRegionSheet();
  });

  const scrollEl = doc.getElementById('fx-mom-scroll');
  if (scrollEl) {
    store.listen(scrollEl, 'scroll', () => syncScrollHeaderState(), { passive: true });
    bindScrollLoadMore(scrollEl, {
      threshold: 140,
      canLoadMore: () => !String(doc.getElementById('fx-mom-search-input')?.value || '').trim() && !hasMomentsPcFilter(),
      onLoadMore: () => { if (expandMomentsPageLimit(getMomentsStore().posts.length)) appendMomentsPage(); },
      disposables: store,
    });
  }

  onIdClick('fx-mom-pop-sort', async () => {
    const on = await toggleMomentsSortByTime();
    if (scrollEl) scrollEl.scrollTop = 0;
    renderMomentsView();
    showMomentsToast(on ? '已按时间从新到旧排序' : '已恢复默认排序', false);
  });
  onIdClick('fx-mom-hero-avatar', (e) => { e.stopPropagation(); navigateTo('me:main', { push: true, standalone: true }); });

  bindMomentsComposeAndOverlays({
    openSharedEmojiPicker, renderMomentsView, setCardReactBusyInPlace,
    onSelectRefreshRegion: (regionId, count) => handleRefreshAction(regionId, count),
    onSyncScrollHeader: () => syncScrollHeaderState(true),
    disposables: store,
  });

  const streamEl = doc.getElementById('fx-mom-stream');
  if (streamEl) {
    bindAvatarFallback(streamEl, { disposables: store });
    store.listen(streamEl, 'click', (ev) => handleMomentsStreamClick(ev, {
      p$, scrollEl, store, state: replyState, setCardReplyDrawerState, setCardReactBusyInPlace,
      refreshSyncChipsInPlace: () => refreshSyncChipsInPlace(p$), openSharedEmojiPicker, submitInlineReply,
      toggleMomentsMentionFromButton, closeMomentsMentionPopup,
      renderMomentsView, appendMomentsPage, removeMomentCardInPlace, syncMomentsSig, showMomentsToast,
    }));
    store.listen(streamEl, 'keydown', (ev) => {
      const inp = asElement(ev.target)?.closest?.('.fx-mom-reply-input');
      if (!inp) return;
      if (handleMomentsMentionKeydown(ev, inp)) return;
      if (ev.key === 'Enter' && !ev.shiftKey) {
        ev.preventDefault();
        const pid = inp.closest('.fx-mom-reply-box')?.getAttribute('data-post-id');
        if (pid) submitInlineReply(pid);
      } else if (ev.key === 'Escape') {
        ev.preventDefault();
        ev.stopPropagation();
        setCardReplyDrawerState('', false);
      }
    });
  }
  updateDiscoverBadge();
}
