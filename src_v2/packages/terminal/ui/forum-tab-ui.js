/**
 * @file forum-tab-ui.js
 * @description 发现页「索拉论坛」前端主控（地区好友解锁门禁、沉浸转场、原地展开热议栏、乱入竞猜跳飞讯与灯箱查看）
 */

import forumViewHtml from './templates/forum-view.html';
import { FORUM_CHANNELS, FORUM_CHANNEL_MAP } from '../data/forum-config.js';
import { getHostDoc, getJQ, notify, hostConfirm } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-system.js';
import { syncForumToWorldbook } from '../core/worldbook-sync.js';
import { getForumConfig, getForumStore, getForumUnreadMeta, markForumRead, markForumNotificationsRead } from '../core/forum-store.js';
import { toggleForumLike, toggleForumPostMainlineSync, deleteForumPost } from '../core/forum-mutations.js';
import { getForumUnlockStatus, getUnlockedForumIds, getUnlockedContactSet, getMainlineSyncedForumPostIds } from '../core/forum-planner.js';
import { hasPendingForumTask, cancelQueuedForumPostTasks } from '../core/forum-engine.js';
import { resetForumPageLimit, expandForumPageLimit, getOrderedForumPosts, isForumSortByTimeEnabled, toggleForumSortByTime } from '../core/feed-time-pager.js';
import { syncHeaderAndViews } from './shell-layout.js';
import { openFxModal, closeFxModal, bindToggleSearchBar } from './kit/overlay.js';
import { createImmersiveScrollController, syncPanelHeaderHeight } from './kit/media.js';
import { bindEmojiTokenInput } from './composer-tokens.js';
import { bindEmojiImgEvents } from './emoji-mgr-ui.js';
import {
  bindForumPersonaEvents, openForumPersonaSheet, closeForumPersonaSheet,
  isForumPersonaSheetOpen, renderPersonaBars,
} from './forum-persona-ui.js';
import {
  setForumComposeForum, clearPendingForumPhoto, clearPendingForumScene,
  closeForumSheets, isForumSheetOpen, openRefreshSheet,
  bindForumComposeEvents, handleForumSheetAction,
} from './forum-compose-ui.js';
import {
  getDetailPostId, resetForumDetailState, renderForumDetail, openPostDetail,
  closePostDetail, submitDetailReply, resizeForumReplyInput, handleForumDetailAction,
} from './forum-detail-ui.js';
import { bindForumGuessEvents, handleForumGuessAction } from './forum-guess-ui.js';
import {
  buildForumGridHtml, buildForumDockHtml, buildForumHotBarHtml, buildForumFeedHtml,
  buildForumPostSearchText, buildForumDigestModalContent, buildForumNotifModalHtml,
  applyFlipAvatarMotion, hydrateForumMediaImages,
} from './forum-render.js';

const forumState = { activeForum: 'all', searchQuery: '', hotExpanded: false, hotScrollLeft: 0 };

let toastTimer = null;

function showForumToast(msg) {
  const p$ = getJQ();
  if (!p$) return;
  const $pill = p$('#fx-frm-toast-pill');
  if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
  if (!msg) { $pill.removeClass('is-show'); return; }
  $pill.text(msg).addClass('is-show');
  toastTimer = setTimeout(() => {
    toastTimer = null;
    p$('#fx-frm-toast-pill').removeClass('is-show');
    if (uiState.forumStatusText === msg) uiState.forumStatusText = '';
  }, 2400);
}

const syncForumScrollHeader = createImmersiveScrollController({
  scrollSel: '#fx-frm-scroll',
  scrolledClass: 'fx-forum-scrolled',
  enterTop: 32,
  exitTop: 12,
  forceTop: 28,
  isViewActive: () => uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'forum' && !uiState.activeOverlayView,
  isDisabled: () => Boolean(getDetailPostId()),
});

function syncForumHeaderChrome() {
  const p$ = getJQ();
  if (!p$) return;
  const $panel = p$('#fx-main-panel');
  syncPanelHeaderHeight();
  if (uiState.activeRootTab !== 'discover' || uiState.activeDiscoverSubView !== 'forum' || uiState.activeOverlayView) {
    return;
  }
  const detailId = getDetailPostId();
  const inDetail = Boolean(detailId);
  $panel.toggleClass('fx-forum-in-detail', inDetail);
  syncForumScrollHeader(true);

  const ch = FORUM_CHANNEL_MAP[forumState.activeForum];
  if (inDetail) {
    const post = getForumStore().posts.find((x) => x.id === detailId);
    const postCh = post ? FORUM_CHANNEL_MAP[post.forum] : null;
    p$('#fx-header-title').text(postCh ? postCh.name : '帖子详情');
    p$('#fx-forum-search-btn, #fx-forum-plus-btn').hide();
  } else {
    p$('#fx-header-title').text(ch ? ch.name : '索拉论坛');
    p$('#fx-forum-search-btn').show().toggleClass('is-active', p$('#fx-frm-search-bar').hasClass('is-open'));
    p$('#fx-forum-plus-btn').show();
  }
}

function syncHotBarOverflow() {
  const p$ = getJQ();
  if (!p$) return;
  const chipsEl = p$('#fx-frm-hot-chips')[0];
  const btnEl = p$('#fx-frm-hot-expand-btn')[0];
  if (!chipsEl || !btnEl) return;
  if (forumState.hotExpanded) {
    btnEl.style.display = 'inline-flex';
    return;
  }
  if (forumState.hotScrollLeft > 0) chipsEl.scrollLeft = forumState.hotScrollLeft;
  const overflows = chipsEl.scrollWidth > chipsEl.clientWidth + 4;
  btnEl.style.display = overflows ? 'inline-flex' : 'none';
}

function renderForumStage(unlockStatus, store) {
  const p$ = getJQ();
  if (!p$) return;
  const $view = p$('#fx-view-forum');
  const $stage = p$('#fx-frm-stage');
  if (forumState.activeForum !== 'all' && !unlockStatus[forumState.activeForum]?.unlocked) {
    forumState.activeForum = 'all';
  }
  const isHero = forumState.activeForum !== 'all';

  $view.attr('data-forum', forumState.activeForum);
  $stage.toggleClass('is-hero', isHero);
  $view.find('.fx-frm-atmo-layer').each(function () {
    p$(this).toggleClass('is-active', p$(this).attr('data-atmo') === forumState.activeForum);
  });

  const $grid = p$('#fx-frm-grid').html(buildForumGridHtml(unlockStatus, store.unreadByForum));
  hydrateForumMediaImages($grid[0]);

  if (isHero) {
    const ch = FORUM_CHANNEL_MAP[forumState.activeForum] || FORUM_CHANNELS[0];
    p$('#fx-frm-hero-avatar').attr('class', `fx-frm-hero-avatar fx-frm-logo-orb ${ch.orbClass}`);
    const imgEl = p$('#fx-frm-hero-avatar-img')[0];
    if (imgEl) {
      imgEl.dataset.origSrc = ch.logoUrl;
      imgEl.src = fxResolveEmojiRenderSrc(ch.logoUrl);
      imgEl.alt = ch.name;
      bindEmojiImgEvents(imgEl);
    }
    p$('#fx-frm-hero-title').text(ch.name);
    p$('#fx-frm-hero-desc').text(ch.desc);
    const infoEl = p$('#fx-frm-hero-info')[0];
    if (infoEl) { infoEl.style.animation = 'none'; void infoEl.offsetWidth; infoEl.style.animation = ''; }
    const $dock = p$('#fx-frm-hero-dock').html(buildForumDockHtml(forumState.activeForum, unlockStatus));
    hydrateForumMediaImages($dock[0]);
  }
  syncForumHeaderChrome();
}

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
  p$('#fx-frm-hot-slot').html(
    buildForumHotBarHtml(store.hotWords, forumState.activeForum, unlockedIds, forumState.hotExpanded)
  );
  setTimeout(syncHotBarOverflow, 0);

  const q = forumState.searchQuery.trim().toLowerCase();
  p$('#fx-frm-pop-sort').toggleClass('is-active', isForumSortByTimeEnabled());
  const filtered = getOrderedForumPosts(store.posts || []).filter((post) => {
    if (!post || !unlockedSet.has(post.forum)) return false;
    if (forumState.activeForum !== 'all' && post.forum !== forumState.activeForum) return false;
    return !q || buildForumPostSearchText(post).includes(q);
  });
  forumState.filteredTotal = filtered.length;

  const syncOn = getForumConfig().sync_to_mainline !== false;
  const syncedSet = syncOn ? getMainlineSyncedForumPostIds() : new Set();
  const $feed = p$('#fx-frm-feed').html(
    buildForumFeedHtml(filtered, forumState.activeForum, {
      stagger, unlockedCount: unlockedIds.length, searchQuery: q, syncedSet, syncOn,
      store, unlockedContactSet: getUnlockedContactSet(),
    })
  );
  hydrateForumMediaImages($feed[0]);
}

function doClosePostDetail() {
  closePostDetail({ onAfterClose: () => { renderForumFeed(false); syncForumHeaderChrome(); } });
}

function doOpenPostDetail(postId, focusInput = false) {
  openPostDetail(postId, focusInput, { onSyncChrome: syncForumHeaderChrome });
}

function selectForumWithMotion(nextForum, triggerEl) {
  const p$ = getJQ();
  if (!p$ || nextForum === forumState.activeForum) return;
  const unlockStatus = getForumUnlockStatus();
  if (nextForum !== 'all' && !unlockStatus[nextForum]?.unlocked) {
    const st = unlockStatus[nextForum];
    const ch = FORUM_CHANNEL_MAP[nextForum];
    if (ch && st) {
      notify('info', `需结识至少 ${st.minRequired} 位${ch.region}好友后开放${ch.name}（当前 ${st.count}/${st.minRequired}）`);
    }
    return;
  }

  const prevForum = forumState.activeForum;
  resetForumPageLimit();
  let sourceRect = null;
  if (nextForum !== 'all' && triggerEl) {
    const orb = triggerEl.querySelector('.fx-frm-logo-orb, .fx-frm-dock-ico');
    if (orb) sourceRect = orb.getBoundingClientRect();
  } else if (nextForum === 'all' && prevForum !== 'all') {
    const heroAv = p$('#fx-frm-hero-avatar')[0];
    if (heroAv) sourceRect = heroAv.getBoundingClientRect();
  }

  forumState.activeForum = nextForum;
  forumState.hotExpanded = false;
  forumState.hotScrollLeft = 0;
  if (nextForum !== 'all') {
    setForumComposeForum(nextForum);
    markForumRead(nextForum).then(() => uiHooks.updateDiscoverBadge()).catch(() => {});
  }
  const store = getForumStore();
  renderForumStage(unlockStatus, store);
  renderForumFeed(true, { store, unlockStatus });

  const targetEl = nextForum !== 'all' ? p$('#fx-frm-hero-avatar')[0] : p$(`#fx-frm-grid [data-flip-orb="${prevForum}"]`)[0];
  applyFlipAvatarMotion(sourceRect, targetEl);
  const sheetEl = p$('#fx-frm-sheet')[0];
  if (sheetEl) {
    sheetEl.style.transition = 'none'; sheetEl.style.transform = 'translate3d(0, 10px, 0)';
    void sheetEl.offsetWidth;
    sheetEl.style.transition = 'transform 340ms var(--frm-ease-out)'; sheetEl.style.transform = 'translate3d(0, 0, 0)';
  }
  const scrollEl = p$('#fx-frm-scroll')[0];
  if (scrollEl) scrollEl.scrollTo({ top: 0, behavior: 'smooth' });
}

export function openForumDigestModal() {
  const p$ = getJQ();
  if (!p$) return;
  const { meta, html } = buildForumDigestModalContent();
  p$('#fx-frm-digest-meta').text(meta);
  p$('#fx-frm-digest-body').html(html);
  openFxModal('#fx-frm-digest-modal');
}

export function renderForumView() {
  const p$ = getJQ();
  if (!p$ || !p$('#fx-view-forum').length) return;
  const store = getForumStore();
  const unlockStatus = getForumUnlockStatus();
  p$('#fx-frm-fab-refresh').toggleClass('is-spinning', hasPendingForumTask(null));
  renderForumStage(unlockStatus, store);
  renderForumFeed(false, { store, unlockStatus });
  renderPersonaBars();
  uiHooks.updateDiscoverBadge();
  if (uiState.forumStatusText && !uiState.forumStatusText.includes('正在')) {
    showForumToast(uiState.forumStatusText);
  }

  // 从飞讯私聊返回论坛时精准恢复原帖与滚动高度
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
  syncForumHeaderChrome();
}

export function handleForumBack() {
  const p$ = getJQ();
  if (p$ && p$('#fx-frm-lightbox').hasClass('is-open')) { p$('#fx-frm-lightbox').removeClass('is-open'); return true; }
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

export function mountAndBindForumUI() {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc) return;

  const holder = doc.createElement('div');
  holder.innerHTML = forumViewHtml;
  const tplDiscoverCell = holder.querySelector('#fx-tpl-forum-discover-cell');
  const tplHdrBtns = holder.querySelector('#fx-tpl-forum-hdr-btns');
  const tplPopover = holder.querySelector('#fx-tpl-forum-popover');
  const tplViews = holder.querySelector('#fx-tpl-forum-views');

  if (tplDiscoverCell) {
    p$('#fx-view-discover .fx-discover-empty').remove();
    const $list = p$('#fx-view-discover .fx-discover-list');
    if ($list.length) $list.append(tplDiscoverCell.innerHTML);
    else p$('#fx-view-discover').append(`<div class="fx-discover-list">${tplDiscoverCell.innerHTML}</div>`);
  }
  if (tplHdrBtns) p$('#fx-float-close-btn').before(tplHdrBtns.innerHTML);
  if (tplPopover) p$('.fx-header-main').append(tplPopover.innerHTML);
  if (tplViews) p$('#fx-bottom-tabs').before(tplViews.innerHTML);
  p$('#fx-view-set-forum').attr('data-theme', p$('#fx-main-panel').attr('data-theme') || 'light');

  bindEmojiTokenInput(p$('#fx-frm-reply-input')[0]);
  bindEmojiTokenInput(p$('#fx-frm-compose-text')[0]);
  bindForumPersonaEvents();
  bindForumComposeEvents();
  bindForumGuessEvents();

  p$('#fx-discover-open-forum').on('click', () => { openForumSubView().catch(() => {}); });
  p$('#fx-frm-scroll').on('scroll', function () {
    syncForumScrollHeader(false);
    if (this.scrollHeight - this.scrollTop - this.clientHeight <= 140) {
      if (expandForumPageLimit(forumState.filteredTotal || 0)) renderForumFeed(false);
    }
  });
  p$('#fx-frm-pop-sort').on('click', async () => {
    const on = await toggleForumSortByTime();
    const sc = p$('#fx-frm-scroll')[0]; if (sc) sc.scrollTop = 0;
    renderForumView();
    showForumToast(on ? '已按时间从新到旧排序' : '已恢复默认排序');
  });
  p$('#fx-frm-pop-persona').on('click', () => openForumPersonaSheet());
  p$('#fx-frm-pop-digest').on('click', () => openForumDigestModal());

  p$('#fx-frm-notif-pill').on('click', async () => {
    p$('#fx-frm-notif-body').html(buildForumNotifModalHtml());
    openFxModal('#fx-frm-notif-modal');
    await markForumNotificationsRead();
    renderForumNotifPill();
    uiHooks.updateDiscoverBadge();
  });
  p$('#fx-frm-notif-body').on('click', '[data-frm-jump-post]', function () {
    const pid = p$(this).attr('data-frm-jump-post');
    closeFxModal('#fx-frm-notif-modal');
    if (pid) doOpenPostDetail(pid, false);
  });

  p$('#fx-frm-reply-input')
    .on('input', () => resizeForumReplyInput())
    .on('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        submitDetailReply({ onToast: showForumToast });
      }
    });

  // 热议栏折叠态支持滚轮横向滚动
  p$('#fx-frm-hot-slot').on('wheel', '#fx-frm-hot-chips', function (ev) {
    const e = ev.originalEvent || ev;
    if (forumState.hotExpanded) return;
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      this.scrollLeft += e.deltaY;
      forumState.hotScrollLeft = this.scrollLeft;
      ev.preventDefault();
    }
  });

  bindToggleSearchBar({
    btnSel: '#fx-forum-search-btn',
    barSel: '#fx-frm-search-bar',
    inputSel: '#fx-frm-search-input',
    clearSel: '#fx-frm-search-clear',
    focusDelay: 180,
    onSearch: (q) => { resetForumPageLimit(); forumState.searchQuery = String(q || ''); renderForumFeed(false); },
  });

  p$('#fx-view-forum')
    .on('click', '[data-mom-open-lightbox]', function (e) {
      e.stopPropagation();
      const src = p$(this).find('.fx-mom-photo-img').attr('src');
      const cap = p$(this).attr('data-mom-caption') || '';
      if (!src) return;
      p$('#fx-frm-lightbox-img').attr('src', src);
      p$('#fx-frm-lightbox-cap').text(cap).toggle(Boolean(cap));
      p$('#fx-frm-lightbox').addClass('is-open');
    })
    .on('click', '[data-frm-action]', async function (e) {
      const act = p$(this).attr('data-frm-action');
      if (
        await handleForumSheetAction(act, this, e, {
          activeForum: forumState.activeForum,
          onPostCreated: (post, isReplyQueued = false) => {
            if (isReplyQueued) { renderForumDetail(false, doClosePostDetail); return; }
            renderForumView();
            doOpenPostDetail(post.id, false);
            showForumToast('帖子已发布');
          },
        })
      ) return;

      if (
        await handleForumDetailAction(act, this, e, {
          onRefreshFeed: () => renderForumFeed(false),
          onToast: showForumToast,
        })
      ) return;

      if (act === 'load-more') {
        if (expandForumPageLimit(forumState.filteredTotal || 0)) renderForumFeed(false);
        return;
      }
      if (act === 'toggle-hot-expand') {
        const chipsEl = p$('#fx-frm-hot-chips')[0];
        if (chipsEl && !forumState.hotExpanded) forumState.hotScrollLeft = chipsEl.scrollLeft;
        forumState.hotExpanded = !forumState.hotExpanded;
        p$('#fx-frm-hot-bar').toggleClass('is-expanded', forumState.hotExpanded);
        p$('#fx-frm-hot-expand-btn').attr('title', forumState.hotExpanded ? '收起热议' : '展开全部热议');
        if (chipsEl && !forumState.hotExpanded) chipsEl.scrollLeft = forumState.hotScrollLeft;
      } else if (await handleForumGuessAction(act, this, e, { getDetailPostId, onUpdated: () => { renderForumFeed(false); if (getDetailPostId()) renderForumDetail(false, doClosePostDetail); } })) {
        return;
      } else if (act === 'select-forum') { selectForumWithMotion(p$(this).attr('data-forum') || 'all', this);
      } else if (act === 'pick-hotword') { const word = p$(this).attr('data-word') || ''; if (word) openRefreshSheet(word);
      } else if (act === 'open-post') { doOpenPostDetail(p$(this).attr('data-id'), false);
      } else if (act === 'open-post-reply') { e.stopPropagation(); doOpenPostDetail(p$(this).attr('data-id'), true);
      } else if (act === 'like-post') {
        e.stopPropagation();
        const pid = p$(this).attr('data-id');
        if (!pid) return;
        await toggleForumLike({ postId: pid });
        if (getDetailPostId() === pid) renderForumDetail(false, doClosePostDetail);
        renderForumFeed(false);
      } else if (act === 'toggle-sync') {
        e.stopPropagation();
        const pid = p$(this).attr('data-id');
        if (!pid) return;
        const excluded = await toggleForumPostMainlineSync(pid);
        syncForumToWorldbook().catch(() => {});
        if (getDetailPostId() === pid) renderForumDetail(false, doClosePostDetail);
        renderForumFeed(false);
        showForumToast(excluded ? '已排除出正文同步' : '已恢复正文同步');
      } else if (act === 'delete-post') {
        e.stopPropagation();
        const pid = p$(this).attr('data-id');
        if (!pid || !(await hostConfirm('确定删除这篇帖子吗？'))) return;
        cancelQueuedForumPostTasks(pid);
        await deleteForumPost(pid);
        if (getDetailPostId() === pid) doClosePostDetail();
        syncForumToWorldbook().catch(() => {});
        renderForumView();
      }
    });
}
