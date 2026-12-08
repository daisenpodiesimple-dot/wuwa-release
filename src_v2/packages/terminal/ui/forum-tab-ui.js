/**
 * @file forum-tab-ui.js
 * @description 发现页「索拉论坛」前端主控（shell-header/router、UI Kit 轻提示/滚动加载与生命周期）
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { FORUM_CHANNEL_MAP } from '../data/forum-config.js';
import { getHostDoc, getJQ } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import { getForumConfig, getForumStore, getForumUnreadMeta, markForumRead } from '../core/forum-store.js';
import { getForumUnlockStatus, getUnlockedForumIds, getUnlockedContactSet, getMainlineSyncedForumPostIds } from '../core/forum-planner.js';
import { isTaskInFlight } from '../core/services/task-runner.js';
import { resetForumPageLimit, expandForumPageLimit, getOrderedForumPosts, isForumSortByTimeEnabled, toggleForumSortByTime } from '../core/feed-time-pager.js';
import { syncHeaderAndViews } from './shell-layout.js';
import { closeModal } from './kit/dialog.js';
import { createToastController } from './kit/toast.js';
import { bindScrollLoadMore } from './kit/list-widgets.js';
import { createImmersiveScrollController } from './kit/media.js';
import { bindEmojiTokenInput } from './composer-tokens.js';
import { bindForumPersonaEvents, openForumPersonaSheet, closeForumPersonaSheet, isForumPersonaSheetOpen, renderPersonaBars } from './forum-persona-ui.js';
import { setForumComposeForum, clearPendingForumPhoto, clearPendingForumScene, closeForumSheets, isForumSheetOpen, bindForumComposeEvents } from './forum-compose-ui.js';
import { getDetailPostId, resetForumDetailState, renderForumDetail, openPostDetail, closePostDetail, submitDetailReply, resizeForumReplyInput } from './forum-detail-ui.js';
import { bindForumGuessEvents } from './forum-guess-ui.js';
import { buildForumHotBarHtml, buildForumFeedHtml, buildForumPostSearchText, applyFlipAvatarMotion, hydrateForumMediaImages } from './forum-render.js';
import {
  mountForumTemplate, applyForumHeaderChrome, renderForumStageView, wireHotChipsBar, bindForumSearchBar,
  openForumDigestDialog, openForumNotifDialog, handleForumViewClick,
} from './forum-tab-helpers.js';

const forumState = { activeForum: 'all', searchQuery: '', hotExpanded: false, hotScrollLeft: 0, filteredTotal: 0 };
let forumMountStore = null;
let syncHotChipsFn = null;

const forumToast = createToastController({ id: 'fx-frm-toast-pill' });

const showForumToast = (msg, opts = {}) => {
  if (!msg) { forumToast.hide(); return; }
  forumToast.show(msg, { ...opts, onAutoHide: () => { if (uiState.forumStatusText === msg) uiState.forumStatusText = ''; } });
};

const syncForumScrollHeader = createImmersiveScrollController({
  scrollSel: '#fx-frm-scroll',
  scrolledClass: 'fx-forum-scrolled',
  enterTop: 32,
  exitTop: 12,
  forceTop: 28,
  isViewActive: () => uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'forum' && !uiState.activeOverlayView,
  isDisabled: () => Boolean(getDetailPostId()),
});

const syncChrome = () => applyForumHeaderChrome({
  activeForum: forumState.activeForum,
  syncForumScrollHeader,
  onBack: () => Boolean(uiHooks.handleForumBack?.()),
});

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
  const store = preloaded?.store || getForumStore();
  const unlockStatus = preloaded?.unlockStatus || getForumUnlockStatus();
  const unlockedIds = getUnlockedForumIds(unlockStatus);
  const unlockedSet = new Set(unlockedIds);

  renderForumNotifPill();
  p$('#fx-frm-hot-slot').html(buildForumHotBarHtml(store.hotWords, forumState.activeForum, unlockedIds, forumState.hotExpanded));
  syncHotChipsFn?.();

  const q = forumState.searchQuery.trim().toLowerCase();
  p$('#fx-frm-pop-sort').toggleClass('is-active', isForumSortByTimeEnabled());
  const filtered = getOrderedForumPosts(store.posts || []).filter((post) => (
    post && unlockedSet.has(post.forum) &&
    (forumState.activeForum === 'all' || post.forum === forumState.activeForum) &&
    (!q || buildForumPostSearchText(post).includes(q))
  ));
  forumState.filteredTotal = filtered.length;

  const syncOn = getForumConfig().sync_to_mainline !== false;
  const syncedSet = syncOn ? getMainlineSyncedForumPostIds() : new Set();
  const $feed = p$('#fx-frm-feed').html(buildForumFeedHtml(filtered, forumState.activeForum, {
    stagger, unlockedCount: unlockedIds.length, searchQuery: q, syncedSet, syncOn, store, unlockedContactSet: getUnlockedContactSet(),
  }));
  hydrateForumMediaImages($feed[0]);
}

const doClosePostDetail = () => closePostDetail({ onAfterClose: () => { renderForumFeed(false); syncChrome(); } });
const doOpenPostDetail = (postId, focusInput = false) => openPostDetail(postId, focusInput, { onSyncChrome: syncChrome });

function selectForumWithMotion(nextForum, triggerEl) {
  const p$ = getJQ();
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
  let sourceRect = null;
  if (nextForum !== 'all' && triggerEl) sourceRect = triggerEl.querySelector('.fx-frm-logo-orb, .fx-frm-dock-ico')?.getBoundingClientRect() || null;
  else if (nextForum === 'all' && prevForum !== 'all') sourceRect = p$('#fx-frm-hero-avatar')[0]?.getBoundingClientRect() || null;

  forumState.activeForum = nextForum;
  forumState.hotExpanded = false;
  forumState.hotScrollLeft = 0;
  if (nextForum !== 'all') {
    setForumComposeForum(nextForum);
    markForumRead(nextForum).then(() => uiHooks.updateDiscoverBadge()).catch(() => {});
  }
  const store = getForumStore();
  renderForumStageView(p$, unlockStatus, store, forumState, syncChrome);
  renderForumFeed(true, { store, unlockStatus });

  const targetEl = nextForum !== 'all' ? p$('#fx-frm-hero-avatar')[0] : p$(`#fx-frm-grid [data-flip-orb="${prevForum}"]`)[0];
  applyFlipAvatarMotion(sourceRect, targetEl, forumMountStore);
  const sheetEl = p$('#fx-frm-sheet')[0];
  if (sheetEl) {
    sheetEl.style.transition = 'none'; sheetEl.style.transform = 'translate3d(0, 10px, 0)';
    void sheetEl.offsetWidth;
    sheetEl.style.transition = 'transform 340ms var(--frm-ease-out)'; sheetEl.style.transform = 'translate3d(0, 0, 0)';
  }
  p$('#fx-frm-scroll')[0]?.scrollTo?.({ top: 0, behavior: 'smooth' });
}

export const openForumDigestModal = () => openForumDigestDialog();

export function renderForumView() {
  const p$ = getJQ();
  if (!p$ || !p$('#fx-view-forum').length) return;
  const store = getForumStore();
  const unlockStatus = getForumUnlockStatus();
  p$('#fx-frm-fab-refresh').toggleClass('is-spinning', isTaskInFlight('forum', (t) => !t._finished && t.payload?.mode === 'feed'));
  renderForumStageView(p$, unlockStatus, store, forumState, syncChrome);
  renderForumFeed(false, { store, unlockStatus });
  renderPersonaBars();
  uiHooks.updateDiscoverBadge();
  if (uiState.forumStatusText && !uiState.forumStatusText.includes('正在')) showForumToast(uiState.forumStatusText);

  const ret = uiState.pendingForumReturnState;
  if (ret) {
    uiState.pendingForumReturnState = null;
    const listScroll = p$('#fx-frm-scroll')[0];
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

export async function openForumSubView() {
  resetForumPageLimit();
  uiState.activeOverlayView = null;
  uiState.activeRootTab = 'discover';
  uiState.activeDiscoverSubView = 'forum';
  resetForumDetailState();
  forumState.activeForum = 'all';
  forumState.hotExpanded = false;
  await markForumRead('all');
  uiHooks.updateDiscoverBadge();
  syncHeaderAndViews();
}

export function resetForumUiForChatChange() {
  forumState.activeForum = 'all';
  forumState.hotExpanded = false;
  forumState.hotScrollLeft = 0;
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
    if (forumMountStore === store) { forumMountStore = null; syncHotChipsFn = null; }
  });

  mountForumTemplate(p$, doc);
  bindEmojiTokenInput(doc.getElementById('fx-frm-reply-input'));
  bindEmojiTokenInput(doc.getElementById('fx-frm-compose-text'));
  bindForumPersonaEvents(store);
  bindForumComposeEvents(store);
  bindForumGuessEvents();
  syncHotChipsFn = wireHotChipsBar(doc, forumState, store);

  const onIdClick = (id, fn) => { const el = doc.getElementById(id); if (el) store.listen(el, 'click', fn); };
  const scrollEl = doc.getElementById('fx-frm-scroll');
  onIdClick('fx-discover-open-forum', () => { openForumSubView().catch(() => {}); });
  if (scrollEl) {
    store.listen(scrollEl, 'scroll', () => syncForumScrollHeader(false), { passive: true });
    bindScrollLoadMore(scrollEl, {
      threshold: 140,
      onLoadMore: () => { if (expandForumPageLimit(forumState.filteredTotal || 0)) renderForumFeed(false); },
      disposables: store,
    });
  }
  onIdClick('fx-frm-pop-sort', async () => {
    const on = await toggleForumSortByTime();
    if (scrollEl) scrollEl.scrollTop = 0;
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
    }));
  }
}
