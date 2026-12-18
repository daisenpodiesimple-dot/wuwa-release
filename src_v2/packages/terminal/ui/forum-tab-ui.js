/**
 * @file forum-tab-ui.js
 * @description 发现页「索拉论坛」前端主控（shell-header/router、UI Kit 轻提示/滚动加载与生命周期）
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { FORUM_CHANNEL_MAP } from '../data/forum-config.js';
import { getHostDoc, getJQ } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import { getCurrentGameTime } from '../core/time-quote.js';
import { getForumConfig, getForumStore, getForumUnreadMeta, markForumRead } from '../core/forum-store.js';
import { getForumUnlockStatus, getUnlockedForumIds, getUnlockedContactSet, getMainlineSyncedForumPostIds } from '../core/forum-planner.js';
import { isTaskInFlight } from '../core/services/task-runner.js';
import {
  getForumPageLimit, resetForumPageLimit, ensureForumPageForIndex, expandForumPageLimit,
  getOrderedForumPosts, isForumSortByTimeEnabled, toggleForumSortByTime,
} from '../core/feed-time-pager.js';
import { syncHeaderAndViews } from './shell-layout.js';
import { closeModal } from './kit/dialog.js';
import { createToastController } from './kit/toast.js';
import { bindScrollLoadMore, renderPager } from './kit/list-widgets.js';
import { createImmersiveScrollController } from './kit/media.js';
import { bindEmojiTokenInput } from './composer-tokens.js';
import { bindForumPersonaEvents, openForumPersonaSheet, closeForumPersonaSheet, isForumPersonaSheetOpen, renderPersonaBars } from './forum-persona-ui.js';
import { setForumComposeForum, clearPendingForumPhoto, clearPendingForumScene, closeForumSheets, isForumSheetOpen, bindForumComposeEvents } from './forum-compose-ui.js';
import { getDetailPostId, resetForumDetailState, renderForumDetail, openPostDetail, closePostDetail, submitDetailReply, resizeForumReplyInput, isForumPcSplitActive } from './forum-detail-ui.js';
import { bindForumGuessEvents } from './forum-guess-ui.js';
import { buildMainlineSyncChipHtml } from './moments-render.js';
import { buildForumHotBarHtml, buildForumFeedHtml, buildForumPostSearchText, applyFlipAvatarMotion, hydrateForumMediaImages } from './forum-render.js';
import {
  mountForumTemplate, applyForumHeaderChrome, renderForumStageView, wireHotChipsBar, bindForumSearchBar,
  openForumDigestDialog, openForumNotifDialog, handleForumViewClick,
} from './forum-tab-helpers.js';

const forumState = { activeForum: 'all', searchQuery: '', hotExpanded: false, hotScrollLeft: 0, filteredTotal: 0 };
let forumMountStore = null;
let syncHotChipsFn = null;
let [lastStageSig, lastHotSig, lastFeedBaseSig, lastFeedLimit] = ['', '', '', 0];

const resetForumRenderCache = () => { lastStageSig = ''; lastHotSig = ''; lastFeedBaseSig = ''; lastFeedLimit = 0; };

export const getForumListScroller = (doc = getHostDoc()) =>
  doc?.getElementById?.('fx-frm-scroll') || null;

function computeStageSig(unlockStatus, store) {
  const uSig = Object.entries(unlockStatus || {}).map(([k, v]) => `${k}:${v?.unlocked ? 1 : 0}:${v?.count || 0}`).join(',');
  const rSig = Object.entries(store?.unreadByForum || {}).map(([k, v]) => `${k}:${v || 0}`).join(',');
  return `${forumState.activeForum}|${uSig}|${rSig}`;
}

function getFilteredForumCtx(preloaded = null) {
  const store = preloaded?.store || getForumStore();
  const unlockStatus = preloaded?.unlockStatus || getForumUnlockStatus();
  const unlockedIds = getUnlockedForumIds(unlockStatus);
  const unlockedSet = new Set(unlockedIds);
  const q = forumState.searchQuery.trim().toLowerCase();
  const filtered = getOrderedForumPosts(store.posts || []).filter((post) => (
    post && unlockedSet.has(post.forum) &&
    (forumState.activeForum === 'all' || post.forum === forumState.activeForum) &&
    (!q || buildForumPostSearchText(post).includes(q))
  ));
  const syncOn = getForumConfig().sync_to_mainline !== false;
  const syncedSet = syncOn ? getMainlineSyncedForumPostIds() : new Set();
  return { store, unlockStatus, unlockedIds, q, filtered, syncOn, syncedSet };
}

function computeFeedBaseSig(ctx) {
  const { store, unlockedIds, q, filtered, syncOn, syncedSet } = ctx;
  const masksSig = Object.keys(store.revealedMasks || {}).length;
  const cooldownSig = Object.entries(store.guessCooldowns || {}).map(([k, v]) => `${k}=${v}`).sort().join(',');
  const postsSig = filtered.map((p) => (
    `${p.id}:${p.likes || 0}:${p.liked ? 1 : 0}:${p.excludeFromMainline ? 1 : 0}:${syncedSet.has(p.id) ? 1 : 0}:${(p.replies || []).map((r) => `${r.id}:${r.subs?.length || 0}`).join(',')}`
  )).join('|');
  return `${forumState.activeForum}|${q}|${isForumSortByTimeEnabled() ? 1 : 0}|${getCurrentGameTime()}|${unlockedIds.join(',')}|${syncOn ? 1 : 0}|${masksSig}|${cooldownSig}|${postsSig}`;
}

const forumToast = createToastController({ id: 'fx-frm-toast-pill' });

const showForumToast = (msg, opts = {}) => {
  if (!msg) { forumToast.hide(); return; }
  forumToast.show(msg, { ...opts, onAutoHide: () => { if (uiState.forumStatusText === msg) uiState.forumStatusText = ''; } });
};

const syncForumScrollHeader = createImmersiveScrollController({
  scrollSel: '#fx-frm-scroll', scrolledClass: 'fx-forum-scrolled', enterTop: 32, exitTop: 12, forceTop: 28,
  isViewActive: () => uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'forum' && !uiState.activeOverlayView,
  isDisabled: () => Boolean(getDetailPostId()),
});

const syncChrome = () => applyForumHeaderChrome({ activeForum: forumState.activeForum, syncForumScrollHeader, onBack: () => Boolean(uiHooks.handleForumBack?.()) });

function renderForumNotifPill() {
  const p$ = getJQ();
  if (!p$) return;
  const cnt = getForumUnreadMeta().notifCount || 0;
  p$('#fx-frm-notif-wrap').toggleClass('is-show', cnt > 0);
  if (cnt > 0) p$('#fx-frm-notif-text').text(`收到 ${cnt} 条新互动`);
}

function renderForumFeed(stagger = false, preloaded = null) {
  const p$ = getJQ();
  if (!p$) return;
  const ctx = getFilteredForumCtx(preloaded);
  const { store, unlockedIds, q, filtered, syncOn, syncedSet } = ctx;

  renderForumNotifPill();
  const fids = forumState.activeForum === 'all' ? unlockedIds : [forumState.activeForum];
  const hotSig = `${forumState.activeForum}|${forumState.hotExpanded ? 1 : 0}|${fids.map((id) => `${id}:${(store.hotWords?.[id] || []).join(',')}`).join(';')}`;
  if (hotSig !== lastHotSig) {
    p$('#fx-frm-hot-slot').html(buildForumHotBarHtml(store.hotWords, forumState.activeForum, unlockedIds, forumState.hotExpanded));
    syncHotChipsFn?.();
    lastHotSig = hotSig;
  }

  p$('#fx-frm-pop-sort').toggleClass('is-active', isForumSortByTimeEnabled());
  forumState.filteredTotal = filtered.length;
  const limit = getForumPageLimit();
  const baseSig = computeFeedBaseSig(ctx);
  const feedEl = p$('#fx-frm-feed')[0];
  if (!stagger && feedEl?.children?.length > 0 && baseSig === lastFeedBaseSig && limit === lastFeedLimit) return;

  const $feed = p$('#fx-frm-feed').html(buildForumFeedHtml(filtered, forumState.activeForum, {
    stagger, unlockedCount: unlockedIds.length, searchQuery: q, syncedSet, syncOn, store, unlockedContactSet: getUnlockedContactSet(),
  }));
  hydrateForumMediaImages($feed[0]);
  lastFeedBaseSig = baseSig;
  lastFeedLimit = limit;
}

function appendForumFeedPage() {
  const p$ = getJQ();
  const feedEl = p$?.('#fx-frm-feed')[0];
  if (!feedEl || typeof feedEl.insertAdjacentHTML !== 'function') { renderForumFeed(false); return; }
  const ctx = getFilteredForumCtx(null);
  const { store, unlockedIds, q, filtered, syncOn, syncedSet } = ctx;
  const baseSig = computeFeedBaseSig(ctx);
  const prevCards = feedEl.querySelectorAll('.fx-frm-card');
  const nextLimit = getForumPageLimit();
  if (baseSig !== lastFeedBaseSig || prevCards.length === 0 || nextLimit <= prevCards.length) { renderForumFeed(false, { store, unlockStatus: ctx.unlockStatus }); return; }

  feedEl.querySelectorAll('.fx-feed-more-wrap, .fx-feed-more-end').forEach((el) => el.remove());
  const prevChildCount = feedEl.children.length;
  const unlockedContactSet = getUnlockedContactSet();
  let newHtml = '';
  for (let i = prevCards.length; i < Math.min(nextLimit, filtered.length); i += 10) {
    newHtml += buildForumFeedHtml(filtered.slice(i, Math.min(i + 10, nextLimit, filtered.length)), forumState.activeForum, {
      stagger: false, unlockedCount: unlockedIds.length, searchQuery: q, syncedSet, syncOn, store, unlockedContactSet,
    });
  }
  const pagerHtml = renderPager({ shownCount: Math.min(nextLimit, filtered.length), totalCount: filtered.length, pageSize: 10, action: 'load-more', actionAttr: 'data-frm-action' });
  feedEl.insertAdjacentHTML('beforeend', newHtml + pagerHtml);
  Array.from(feedEl.children).slice(prevChildCount).forEach((el) => { if (el.classList?.contains('fx-frm-card')) hydrateForumMediaImages(el); });
  lastFeedLimit = nextLimit;
}

function patchForumLikeInPlace(postId) {
  const p$ = getJQ();
  const post = getForumStore().posts.find((x) => x && x.id === postId);
  const $btn = p$?.(`#fx-frm-feed .fx-frm-card[data-id="${postId}"] [data-frm-action="like-post"]`);
  if (!post || !$btn?.length) { renderForumFeed(false); return; }
  $btn.toggleClass('is-liked', Boolean(post.liked));
  $btn.find('i').attr('class', `${post.liked ? 'fa-solid' : 'fa-regular'} fa-heart`);
  $btn.find('span').text(String(post.likes || 0));
  if (lastFeedBaseSig) lastFeedBaseSig = computeFeedBaseSig(getFilteredForumCtx(null));
}

function refreshForumSyncChipsInPlace() {
  const p$ = getJQ();
  const feedEl = p$?.('#fx-frm-feed')[0];
  if (!feedEl) return;
  const ctx = getFilteredForumCtx(null);
  const postMap = new Map((ctx.store.posts || []).map((x) => [x.id, x]));
  feedEl.querySelectorAll('.fx-frm-card[data-id]').forEach((card) => {
    const pid = card.getAttribute('data-id');
    const post = postMap.get(pid);
    const leftEl = card.querySelector('.fx-frm-foot-left');
    if (!post || !leftEl) return;
    const nextHtml = ctx.syncOn ? buildMainlineSyncChipHtml({
      syncOn: true, isSynced: ctx.syncedSet.has(pid), excluded: Boolean(post.excludeFromMainline),
      actionAttrName: 'data-frm-action', idAttrName: 'data-id', actionTargetId: pid, itemLabel: '这篇帖子',
    }) : '';
    if (leftEl._fxSyncHtml === nextHtml) return;
    leftEl._fxSyncHtml = nextHtml;
    leftEl.querySelector('.fx-mom-sync-chip')?.remove();
    if (nextHtml) leftEl.insertAdjacentHTML('afterbegin', nextHtml);
  });
  if (lastFeedBaseSig) lastFeedBaseSig = computeFeedBaseSig(ctx);
}

const doClosePostDetail = () => closePostDetail({ onAfterClose: () => { renderForumFeed(false); syncChrome(); } });
export const doOpenPostDetail = (postId, focusInput = false) => openPostDetail(postId, focusInput, { onSyncChrome: syncChrome });

function selectForumWithMotion(nextForum, triggerEl) {
  const p$ = getJQ();
  const pcSplit = isForumPcSplitActive();
  if (pcSplit && nextForum !== 'all' && nextForum === forumState.activeForum) nextForum = 'all';
  if (!p$ || nextForum === forumState.activeForum) return;
  const unlockStatus = getForumUnlockStatus();
  if (nextForum !== 'all' && !unlockStatus[nextForum]?.unlocked) {
    const st = unlockStatus[nextForum];
    const ch = FORUM_CHANNEL_MAP[nextForum];
    if (ch && st) showForumToast(`需结识至少 ${st.minRequired} 位${ch.region}好友后开放${ch.name}（${st.count}/${st.minRequired}）`, { type: 'info' });
    return;
  }

  const prevForum = forumState.activeForum;
  resetForumPageLimit();
  const sourceRect = pcSplit ? null
    : (nextForum !== 'all' && triggerEl) ? (triggerEl.querySelector('.fx-frm-logo-orb, .fx-frm-dock-ico')?.getBoundingClientRect() || null)
    : (nextForum === 'all' && prevForum !== 'all') ? (p$('#fx-frm-hero-avatar')[0]?.getBoundingClientRect() || null) : null;

  forumState.activeForum = nextForum;
  forumState.hotExpanded = false;
  forumState.hotScrollLeft = 0;
  if (nextForum !== 'all') {
    setForumComposeForum(nextForum);
    markForumRead(nextForum).then(() => uiHooks.updateDiscoverBadge()).catch(() => {});
  }
  const store = getForumStore();
  renderForumStageView(p$, unlockStatus, store, forumState, syncChrome);
  lastStageSig = computeStageSig(unlockStatus, store);
  renderForumFeed(true, { store, unlockStatus });

  const sheetEl = p$('#fx-frm-sheet')[0];
  if (!pcSplit) {
    const targetEl = nextForum !== 'all' ? p$('#fx-frm-hero-avatar')[0] : p$(`#fx-frm-grid [data-flip-orb="${prevForum}"]`)[0];
    applyFlipAvatarMotion(sourceRect, targetEl, forumMountStore);
    if (sheetEl) {
      sheetEl.style.transition = 'none'; sheetEl.style.transform = 'translate3d(0, 10px, 0)';
      void sheetEl.offsetWidth;
      sheetEl.style.transition = 'transform 340ms var(--frm-ease-out)'; sheetEl.style.transform = 'translate3d(0, 0, 0)';
    }
    p$('#fx-frm-scroll')[0]?.scrollTo?.({ top: 0, behavior: 'smooth' });
  } else if (sheetEl) {
    sheetEl.style.transition = ''; sheetEl.style.transform = '';
    if (sheetEl.scrollTop > 0) sheetEl.scrollTop = 0;
  }
}

export const openForumDigestModal = () => openForumDigestDialog();

export function renderForumView() {
  const p$ = getJQ();
  if (!p$ || !p$('#fx-view-forum').length) return;
  const store = getForumStore();
  const unlockStatus = getForumUnlockStatus();
  const spinning = isTaskInFlight('forum', (t) => !t._finished && t.payload?.mode === 'feed');
  const $fab = p$('#fx-frm-fab-refresh, #fx-frm-pc-refresh');
  if (spinning) $fab.removeClass('is-spin-once');
  $fab.toggleClass('is-spinning', spinning);
  const stageSig = computeStageSig(unlockStatus, store);
  if (stageSig !== lastStageSig || !p$('#fx-frm-grid')[0]?.children?.length) {
    renderForumStageView(p$, unlockStatus, store, forumState, syncChrome);
    lastStageSig = stageSig;
  }
  renderForumFeed(false, { store, unlockStatus });
  renderPersonaBars();
  uiHooks.updateDiscoverBadge();
  if (uiState.forumStatusText && !uiState.forumStatusText.includes('正在')) showForumToast(uiState.forumStatusText);

  const ret = uiState.pendingForumReturnState;
  if (ret) {
    uiState.pendingForumReturnState = null;
    const listScroll = getForumListScroller();
    if (listScroll && ret.listScrollTop) listScroll.scrollTop = ret.listScrollTop;
    if (ret.detailPostId && store.posts.some((x) => x.id === ret.detailPostId)) {
      doOpenPostDetail(ret.detailPostId, false);
      const dScroll = p$('#fx-frm-detail-scroll')[0];
      if (dScroll && ret.detailScrollTop) dScroll.scrollTop = ret.detailScrollTop;
      return;
    }
  }
  if (getDetailPostId()) renderForumDetail(false, doClosePostDetail);
  syncChrome();
}

export function handleForumBack() {
  const doc = getHostDoc();
  if (doc?.getElementById('fx-frm-lightbox')?.classList?.contains('is-open')) { closeModal('fx-frm-lightbox'); return true; }
  if (isForumPersonaSheetOpen()) { closeForumPersonaSheet(); return true; }
  if (isForumSheetOpen()) { closeForumSheets(); return true; }
  if (getDetailPostId()) { doClosePostDetail(); return true; }
  if (forumState.activeForum !== 'all') { selectForumWithMotion('all', null); return true; }
  return false;
}

export async function openForumSubView(opts = {}) {
  const detailPostId = String(opts?.detailPostId || '').trim();
  resetForumPageLimit();
  resetForumDetailState();
  forumState.activeForum = 'all';
  forumState.hotExpanded = false;
  if (detailPostId) {
    forumState.searchQuery = '';
    const p$ = getJQ();
    if (p$) {
      p$('#fx-frm-search-input').val('');
      p$('#fx-frm-search-clear').hide();
      p$('#fx-frm-search-bar').removeClass('is-open');
      p$('#fx-forum-search-btn').removeClass('is-active');
    }
    const ordered = getOrderedForumPosts(getForumStore().posts || []);
    const unlockedSet = new Set(getUnlockedForumIds(getForumUnlockStatus()));
    const idx = ordered.filter((p) => p && unlockedSet.has(p.forum)).findIndex((p) => p.id === detailPostId);
    if (idx >= 0) ensureForumPageForIndex(idx);
    uiState.pendingForumReturnState = { detailPostId, listScrollTop: 0, detailScrollTop: 0 };
  }
  uiState.activeOverlayView = null;
  uiState.activeRootTab = 'discover';
  uiState.activeDiscoverSubView = 'forum';
  await markForumRead('all');
  uiHooks.updateDiscoverBadge();
  syncHeaderAndViews({ ...(opts?.push ? { push: true } : {}), ...(opts?.root ? { root: true } : {}) });
}

export function resetForumUiForChatChange() {
  forumState.activeForum = 'all';
  forumState.hotExpanded = false;
  forumState.hotScrollLeft = 0;
  resetForumRenderCache();
  resetForumDetailState();
  clearPendingForumPhoto();
  clearPendingForumScene();
  renderPersonaBars();
}

export function mountAndBindForumUI(disposables = null) {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc) return;

  forumMountStore?.dispose?.();
  const store = new DisposableStore();
  forumMountStore = store;
  if (disposables?.add) disposables.add(() => store.dispose());
  store.add(() => {
    forumToast.hide();
    resetForumRenderCache();
    if (forumMountStore === store) { forumMountStore = null; syncHotChipsFn = null; }
  });

  mountForumTemplate(p$, doc);
  bindEmojiTokenInput(doc.getElementById('fx-frm-reply-input'), null, store);
  bindEmojiTokenInput(doc.getElementById('fx-frm-compose-text'), null, store);
  bindForumPersonaEvents(store);
  bindForumComposeEvents(store);
  bindForumGuessEvents();
  syncHotChipsFn = wireHotChipsBar(doc, forumState, store);

  const onIdClick = (id, fn) => { const el = doc.getElementById(id); if (el) store.listen(el, 'click', fn); };
  const scrollEl = doc.getElementById('fx-frm-scroll');
  const sheetScrollEl = doc.getElementById('fx-frm-sheet');
  onIdClick('fx-discover-open-forum', () => { openForumSubView().catch(() => {}); });
  const loadMoreOpts = { threshold: 140, onLoadMore: () => { if (expandForumPageLimit(forumState.filteredTotal || 0)) appendForumFeedPage(); }, disposables: store };
  if (scrollEl) {
    store.listen(scrollEl, 'scroll', () => syncForumScrollHeader(false), { passive: true });
    bindScrollLoadMore(scrollEl, loadMoreOpts);
  }
  if (sheetScrollEl) bindScrollLoadMore(sheetScrollEl, loadMoreOpts);
  onIdClick('fx-frm-pop-sort', async () => {
    const on = await toggleForumSortByTime();
    if (scrollEl) scrollEl.scrollTop = 0;
    if (sheetScrollEl) sheetScrollEl.scrollTop = 0;
    renderForumView();
    showForumToast(on ? '已按时间从新到旧排序' : '已恢复默认排序');
  });
  onIdClick('fx-frm-pop-persona', () => openForumPersonaSheet());
  onIdClick('fx-frm-pop-digest', () => openForumDigestDialog());
  onIdClick('fx-frm-notif-pill', () => openForumNotifDialog({
    onJumpPost: (pid) => doOpenPostDetail(pid, false),
    onAfterRead: () => renderForumNotifPill(),
    parentStore: store,
  }));

  const replyEl = doc.getElementById('fx-frm-reply-input');
  if (replyEl) {
    store.listen(replyEl, 'input', () => resizeForumReplyInput());
    store.listen(replyEl, 'keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); submitDetailReply({ onToast: showForumToast }); }
    });
  }
  bindForumSearchBar(doc, store, { onSearch: (q) => { forumState.searchQuery = q; renderForumFeed(false); } });

  const viewEl = doc.getElementById('fx-view-forum');
  if (viewEl) {
    store.listen(viewEl, 'click', (ev) => handleForumViewClick(ev, {
      doc, store, forumState, syncHotChipsFn, renderForumView, renderForumFeed, renderForumDetail,
      doOpenPostDetail, doClosePostDetail, selectForumWithMotion, showForumToast,
      appendForumFeedPage, patchForumLikeInPlace, refreshForumSyncChipsInPlace,
    }));
  }
}
