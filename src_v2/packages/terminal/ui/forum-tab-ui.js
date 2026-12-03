/**
 * @file forum-tab-ui.js
 * @description 发现页「匿名论坛」前端挂载、沉浸式渐变与 FLIP 头像升起转场、发帖/刷新底部弹窗与详情浏览
 */

import forumViewHtml from './templates/forum-view.html';
import { FORUM_CHANNELS, FORUM_CHANNEL_MAP, FORUM_SAMPLE_POSTS } from '../data/forum-sample-data.js';
import { getHostDoc, getJQ } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { fxResolveEmojiRenderSrc, fxEmojiManualRetry } from '../core/emoji-system.js';
import { syncHeaderAndViews } from './shell-layout.js';
import { toggleHdrPopover } from './drag-tabs-helper.js';
import { bindEmojiTokenInput, insertEmojiTokenAtCursor } from './composer-tokens.js';
import {
  fxRenderEmojiPanel,
  fxSetEmojiPickerContext,
  fxRestoreEmojiPanelToChat,
  fxOpenAnchoredEmojiPanel,
} from './emoji-panel-ui.js';
import { bindEmojiImgEvents } from './emoji-mgr-ui.js';
import {
  bindForumPersonaEvents,
  openForumPersonaSheet,
  closeForumPersonaSheet,
  isForumPersonaSheetOpen,
  renderPersonaBars,
} from './forum-persona-ui.js';
import {
  buildForumGridHtml,
  buildForumDockHtml,
  buildForumFeedHtml,
  buildForumDetailHtml,
  buildForumPostSearchText,
  buildForumRefreshSheetHtml,
  buildForumComposeForumsHtml,
  applyFlipAvatarMotion,
  hydrateForumMediaImages,
} from './forum-render.js';

const forumState = {
  activeForum: 'all',
  composeForum: 'huanglong',
  searchQuery: '',
  detailPostId: null,
  onlyOp: false,
  replyTargetAuthor: '',
  replyTargetKey: '',
  headerScrolled: false,
  posts: FORUM_SAMPLE_POSTS.map((p) => JSON.parse(JSON.stringify(p))),
};

/** 复用全局 #fx-emoji-panel，并以纯净单组模式仅展示咕咕河豚 */
function openForumEmojiPicker(targetEl, triggerEl) {
  const p$ = getJQ();
  if (!p$) return;
  fxSetEmojiPickerContext({
    simpleGroupId: 'guguhetun',
    onPick: (tag) => insertEmojiTokenAtCursor(targetEl, tag),
  });
  p$('#fx-emoji-panel').addClass('is-moments-picker');
  fxOpenAnchoredEmojiPanel(triggerEl, () => fxRenderEmojiPanel('group_forum', true));
}

/** 轻量滚动顶栏状态同步（带迟滞区间 + 仅状态变化时操作 class，彻底消除移动端滚顶回弹闪烁） */
function syncForumScrollHeader(force = false) {
  const p$ = getJQ();
  if (!p$) return;
  if (uiState.activeRootTab !== 'discover' || uiState.activeDiscoverSubView !== 'forum' || uiState.activeOverlayView) {
    return;
  }
  const inDetail = Boolean(forumState.detailPostId);
  const top = Math.max(0, p$('#fx-frm-scroll')[0]?.scrollTop || 0);
  let nextScrolled = forumState.headerScrolled;
  if (inDetail) {
    nextScrolled = false;
  } else if (force) {
    nextScrolled = top > 28;
  } else if (!forumState.headerScrolled && top > 32) {
    nextScrolled = true;
  } else if (forumState.headerScrolled && top < 12) {
    nextScrolled = false;
  }
  if (force || nextScrolled !== forumState.headerScrolled) {
    forumState.headerScrolled = nextScrolled;
    p$('#fx-main-panel').toggleClass('fx-forum-scrolled', nextScrolled);
  }
}

function syncForumHeaderChrome() {
  const p$ = getJQ();
  if (!p$) return;
  const $panel = p$('#fx-main-panel');
  const hdrEl = $panel.find('.fx-header')[0];
  if (hdrEl && $panel[0]) {
    const h = Math.round(hdrEl.getBoundingClientRect().height);
    if (h > 0) $panel[0].style.setProperty('--fx-hdr-h', `${h}px`);
  }
  if (uiState.activeRootTab !== 'discover' || uiState.activeDiscoverSubView !== 'forum' || uiState.activeOverlayView) {
    return;
  }
  const inDetail = Boolean(forumState.detailPostId);
  $panel.toggleClass('fx-forum-in-detail', inDetail);
  syncForumScrollHeader(true);

  const ch = FORUM_CHANNEL_MAP[forumState.activeForum];
  if (inDetail) {
    const post = forumState.posts.find((x) => x.id === forumState.detailPostId);
    const postCh = post ? FORUM_CHANNEL_MAP[post.forum] : null;
    p$('#fx-header-title').text(postCh ? postCh.name : '帖子详情');
    p$('#fx-forum-search-btn, #fx-forum-plus-btn').hide();
  } else {
    p$('#fx-header-title').text(ch ? ch.name : '匿名论坛');
    p$('#fx-forum-search-btn').show().toggleClass('is-active', p$('#fx-frm-search-bar').hasClass('is-open'));
    p$('#fx-forum-plus-btn').show();
  }
}

function renderForumStage() {
  const p$ = getJQ();
  if (!p$) return;
  const $view = p$('#fx-view-forum');
  const $stage = p$('#fx-frm-stage');
  const isHero = forumState.activeForum !== 'all';

  $view.attr('data-forum', forumState.activeForum);
  $stage.toggleClass('is-hero', isHero);
  $view.find('.fx-frm-atmo-layer').each(function () {
    p$(this).toggleClass('is-active', p$(this).attr('data-atmo') === forumState.activeForum);
  });

  const $grid = p$('#fx-frm-grid').html(buildForumGridHtml());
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
    if (infoEl) {
      infoEl.style.animation = 'none';
      void infoEl.offsetWidth;
      infoEl.style.animation = '';
    }
    const $dock = p$('#fx-frm-hero-dock').html(buildForumDockHtml(forumState.activeForum));
    hydrateForumMediaImages($dock[0]);
  }
  syncForumHeaderChrome();
}

function renderForumFeed(stagger = false) {
  const p$ = getJQ();
  if (!p$) return;
  const q = forumState.searchQuery.trim().toLowerCase();
  const filtered = forumState.posts.filter((post) => {
    if (forumState.activeForum !== 'all' && post.forum !== forumState.activeForum) return false;
    if (!q) return true;
    return buildForumPostSearchText(post).includes(q);
  });
  const $feed = p$('#fx-frm-feed').html(buildForumFeedHtml(filtered, forumState.activeForum, stagger));
  hydrateForumMediaImages($feed[0]);
}

function renderForumDetail() {
  const p$ = getJQ();
  if (!p$) return;
  const post = forumState.posts.find((x) => x.id === forumState.detailPostId);
  if (!post) return;
  const $scroll = p$('#fx-frm-detail-scroll').html(buildForumDetailHtml(post, forumState.onlyOp, forumState.replyTargetKey));
  hydrateForumMediaImages($scroll[0]);
  syncReplyTargetUI();
}

function renderForumSheetOptions() {
  const p$ = getJQ();
  if (!p$) return;
  const $refBody = p$('#fx-frm-refresh-body').html(buildForumRefreshSheetHtml());
  hydrateForumMediaImages($refBody[0]);

  const $cRow = p$('#fx-frm-compose-forums').html(buildForumComposeForumsHtml(forumState.composeForum));
  hydrateForumMediaImages($cRow[0]);
  renderPersonaBars();
}

function syncReplyTargetUI() {
  const p$ = getJQ();
  if (!p$) return;
  const hasTarget = Boolean(forumState.replyTargetAuthor);
  p$('#fx-frm-reply-target').toggleClass('is-show', hasTarget);
  p$('#fx-frm-detail-scroll .is-replying').removeClass('is-replying');
  if (forumState.replyTargetKey) {
    p$(`#fx-frm-detail-scroll [data-frm-reply-key="${forumState.replyTargetKey}"]`).addClass('is-replying');
  }
  if (hasTarget) {
    p$('#fx-frm-reply-target-text').empty().append('回复 ').append(p$('<b></b>').text(forumState.replyTargetAuthor));
    p$('#fx-frm-reply-input').attr('placeholder', `回复 ${forumState.replyTargetAuthor}...`);
  } else {
    p$('#fx-frm-reply-input').attr('placeholder', '写一句回复...');
  }
}

function selectForumWithMotion(nextForum, triggerEl) {
  const p$ = getJQ();
  if (!p$ || nextForum === forumState.activeForum) return;
  const prevForum = forumState.activeForum;

  let sourceRect = null;
  if (nextForum !== 'all' && triggerEl) {
    const orb = triggerEl.querySelector('.fx-frm-logo-orb, .fx-frm-dock-ico');
    if (orb) sourceRect = orb.getBoundingClientRect();
  } else if (nextForum === 'all' && prevForum !== 'all') {
    const heroAv = p$('#fx-frm-hero-avatar')[0];
    if (heroAv) sourceRect = heroAv.getBoundingClientRect();
  }

  forumState.activeForum = nextForum;
  if (nextForum !== 'all') forumState.composeForum = nextForum;
  renderForumStage();
  renderForumFeed(true);

  const targetEl =
    nextForum !== 'all'
      ? p$('#fx-frm-hero-avatar')[0]
      : p$(`#fx-frm-grid [data-flip-orb="${prevForum}"]`)[0];
  applyFlipAvatarMotion(sourceRect, targetEl);

  const sheetEl = p$('#fx-frm-sheet')[0];
  if (sheetEl) {
    sheetEl.style.transition = 'none';
    sheetEl.style.transform = 'translate3d(0, 10px, 0)';
    void sheetEl.offsetWidth;
    sheetEl.style.transition = 'transform 340ms var(--frm-ease-out)';
    sheetEl.style.transform = 'translate3d(0, 0, 0)';
  }
  const scrollEl = p$('#fx-frm-scroll')[0];
  if (scrollEl) scrollEl.scrollTo({ top: 0, behavior: 'smooth' });
}

function closeForumSheets() {
  const p$ = getJQ();
  if (!p$) return;
  closeForumPersonaSheet();
  p$('#fx-frm-refresh-sheet, #fx-frm-compose-sheet').removeClass('is-open');
  p$('#fx-emoji-panel.is-moments-picker').fadeOut(120);
}

function openPostDetail(postId, focusInput = false) {
  const p$ = getJQ();
  if (!p$) return;
  closeForumSheets();
  forumState.detailPostId = postId;
  forumState.onlyOp = false;
  forumState.replyTargetAuthor = '';
  forumState.replyTargetKey = '';
  renderForumDetail();
  renderPersonaBars();
  const detailScroll = p$('#fx-frm-detail-scroll')[0];
  if (detailScroll) detailScroll.scrollTop = 0;
  p$('#fx-frm-list-screen').addClass('is-receded');
  p$('#fx-frm-detail-screen').addClass('is-open').attr('aria-hidden', 'false');
  p$('#fx-frm-fab-stack').addClass('is-hidden');
  syncForumHeaderChrome();
  if (focusInput) setTimeout(() => p$('#fx-frm-reply-input').trigger('focus'), 320);
}

function closePostDetail() {
  const p$ = getJQ();
  if (!p$) return;
  forumState.detailPostId = null;
  forumState.replyTargetAuthor = '';
  forumState.replyTargetKey = '';
  fxRestoreEmojiPanelToChat();
  p$('#fx-frm-detail-screen').removeClass('is-open').attr('aria-hidden', 'true');
  p$('#fx-frm-list-screen').removeClass('is-receded');
  p$('#fx-frm-fab-stack').removeClass('is-hidden');
  renderForumFeed(false);
  syncForumHeaderChrome();
}

export function renderForumView() {
  renderForumStage();
  renderForumFeed(false);
  renderPersonaBars();
  if (forumState.detailPostId) renderForumDetail();
  syncForumHeaderChrome();
}

export function handleForumBack() {
  const p$ = getJQ();
  if (isForumPersonaSheetOpen()) {
    closeForumPersonaSheet();
    return true;
  }
  if (p$ && (p$('#fx-frm-compose-sheet').hasClass('is-open') || p$('#fx-frm-refresh-sheet').hasClass('is-open'))) {
    closeForumSheets();
    return true;
  }
  if (forumState.detailPostId) {
    closePostDetail();
    return true;
  }
  if (forumState.activeForum !== 'all') {
    selectForumWithMotion('all', null);
    return true;
  }
  return false;
}

export function openForumSubView() {
  uiState.activeOverlayView = null;
  uiState.activeRootTab = 'discover';
  uiState.activeDiscoverSubView = 'forum';
  forumState.detailPostId = null;
  forumState.activeForum = 'all';
  syncHeaderAndViews();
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
    const $list = p$('#fx-view-discover .fx-discover-list');
    if ($list.length) $list.append(tplDiscoverCell.innerHTML);
    else p$('#fx-view-discover').append(`<div class="fx-discover-list">${tplDiscoverCell.innerHTML}</div>`);
  }
  if (tplHdrBtns) p$('#fx-float-close-btn').before(tplHdrBtns.innerHTML);
  if (tplPopover) p$('.fx-header-main').append(tplPopover.innerHTML);
  if (tplViews) p$('#fx-bottom-tabs').before(tplViews.innerHTML);

  bindEmojiTokenInput(p$('#fx-frm-reply-input')[0]);
  bindEmojiTokenInput(p$('#fx-frm-compose-text')[0]);
  bindForumPersonaEvents();

  p$('#fx-discover-open-forum').on('click', () => openForumSubView());
  p$('#fx-frm-scroll').on('scroll', () => syncForumScrollHeader(false));

  p$('#fx-main-panel').on('click', '#fx-forum-plus-btn', function (e) {
    e.stopPropagation();
    toggleHdrPopover(p$('#fx-forum-popover'), p$(this));
  });
  p$('#fx-frm-pop-persona').on('click', () => openForumPersonaSheet());

  p$('#fx-main-panel').on('click', '#fx-forum-search-btn', (e) => {
    e.stopPropagation();
    const $bar = p$('#fx-frm-search-bar');
    const willOpen = !$bar.hasClass('is-open');
    $bar.toggleClass('is-open', willOpen);
    p$('#fx-forum-search-btn').toggleClass('is-active', willOpen);
    if (willOpen) {
      setTimeout(() => p$('#fx-frm-search-input').trigger('focus'), 180);
    } else {
      forumState.searchQuery = '';
      p$('#fx-frm-search-input').val('');
      p$('#fx-frm-search-clear').hide();
      renderForumFeed(false);
    }
  });

  p$('#fx-frm-search-input').on('input', function () {
    forumState.searchQuery = String(p$(this).val() || '');
    p$('#fx-frm-search-clear').toggle(Boolean(forumState.searchQuery));
    renderForumFeed(false);
  });
  p$('#fx-frm-search-clear').on('click', () => {
    forumState.searchQuery = '';
    p$('#fx-frm-search-input').val('').trigger('focus');
    p$('#fx-frm-search-clear').hide();
    renderForumFeed(false);
  });

  p$('#fx-frm-refresh-sheet, #fx-frm-compose-sheet').on('click', function (e) {
    if (e.target === this) closeForumSheets();
  });

  p$('#fx-view-forum')
    .on('click', '.fx-mom-inline-emoji, .fx-mom-comment-emoji', function (e) {
      if (fxEmojiManualRetry(this)) {
        e.stopPropagation();
        e.preventDefault();
      }
    })
    .on('click', '[data-frm-action]', function (e) {
      const act = p$(this).attr('data-frm-action');
      if (act === 'select-forum') {
        selectForumWithMotion(p$(this).attr('data-forum') || 'all', this);
      } else if (act === 'open-post') {
        openPostDetail(p$(this).attr('data-id'), false);
      } else if (act === 'open-post-reply') {
        e.stopPropagation();
        openPostDetail(p$(this).attr('data-id'), true);
      } else if (act === 'like-post') {
        e.stopPropagation();
        const post = forumState.posts.find((x) => x.id === p$(this).attr('data-id'));
        if (!post) return;
        post.liked = !post.liked;
        post.likes = Math.max(0, (post.likes || 0) + (post.liked ? 1 : -1));
        if (forumState.detailPostId === post.id) renderForumDetail();
        renderForumFeed(false);
      } else if (act === 'like-floor') {
        e.stopPropagation();
        const post = forumState.posts.find((x) => x.id === forumState.detailPostId);
        const fl = post && (post.replies || []).find((x) => x.id === p$(this).attr('data-floor'));
        if (!fl) return;
        fl.liked = !fl.liked;
        fl.likes = Math.max(0, (fl.likes || 0) + (fl.liked ? 1 : -1));
        renderForumDetail();
      } else if (act === 'like-sub') {
        e.stopPropagation();
        const post = forumState.posts.find((x) => x.id === forumState.detailPostId);
        const fl = post && (post.replies || []).find((x) => x.id === p$(this).attr('data-floor'));
        const sub = fl && (fl.subs || []).find((x) => x.id === p$(this).attr('data-sub'));
        if (!sub) return;
        sub.liked = !sub.liked;
        sub.likes = Math.max(0, (sub.likes || 0) + (sub.liked ? 1 : -1));
        renderForumDetail();
      } else if (act === 'toggle-only-op') {
        forumState.onlyOp = !forumState.onlyOp;
        renderForumDetail();
      } else if (act === 'reply-floor' || act === 'reply-sub') {
        e.stopPropagation();
        const floorId = p$(this).attr('data-floor') || '';
        const subId = p$(this).attr('data-sub') || '';
        const nextKey = act === 'reply-sub' ? `sub:${floorId}:${subId}` : `floor:${floorId}`;
        if (forumState.replyTargetKey === nextKey) {
          forumState.replyTargetAuthor = '';
          forumState.replyTargetKey = '';
        } else {
          forumState.replyTargetAuthor = p$(this).attr('data-target') || '';
          forumState.replyTargetKey = nextKey;
        }
        syncReplyTargetUI();
        if (forumState.replyTargetAuthor) p$('#fx-frm-reply-input').trigger('focus');
      } else if (act === 'focus-reply' || act === 'clear-reply-target') {
        forumState.replyTargetAuthor = '';
        forumState.replyTargetKey = '';
        syncReplyTargetUI();
        if (act === 'focus-reply') p$('#fx-frm-reply-input').trigger('focus');
      } else if (act === 'open-emoji') {
        e.stopPropagation();
        openForumEmojiPicker(p$('#fx-frm-reply-input')[0], this);
      } else if (act === 'open-refresh') {
        const btn = this;
        btn.classList.remove('is-spin-once');
        void btn.offsetWidth;
        btn.classList.add('is-spin-once');
        renderForumSheetOptions();
        p$('#fx-frm-refresh-sheet').addClass('is-open');
      } else if (act === 'close-refresh' || act === 'pick-refresh') {
        closeForumSheets();
      } else if (act === 'open-compose') {
        if (forumState.activeForum !== 'all') forumState.composeForum = forumState.activeForum;
        renderForumSheetOptions();
        p$('#fx-frm-compose-sheet').addClass('is-open');
        setTimeout(() => p$('#fx-frm-compose-title')[0]?.focus(), 200);
      } else if (act === 'pick-compose-forum') {
        forumState.composeForum = p$(this).attr('data-forum') || 'huanglong';
        renderForumSheetOptions();
      } else if (act === 'compose-emoji') {
        e.stopPropagation();
        openForumEmojiPicker(p$('#fx-frm-compose-text')[0], this);
      } else if (act === 'close-compose' || act === 'submit-post') {
        closeForumSheets();
      }
    });
}
