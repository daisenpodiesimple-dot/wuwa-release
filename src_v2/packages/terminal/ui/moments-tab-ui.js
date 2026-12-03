/**
 * @file moments-tab-ui.js
 * @description 「发现」入口挂载与「好友动态」沉浸式视图主控制器（滚动透明顶栏、增量 DOM 更新、共享表情面板与信息流互动）
 */

import { getHostDoc, getJQ, notify, getPlayerName, hostConfirm } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { getFxUserProfile } from '../core/storage-config.js';
import { syncMomentsToWorldbookIfNeeded } from '../core/worldbook-sync.js';
import { fxEmojiManualRetry } from '../core/emoji-loader.js';
import {
  MOMENTS_PLAYER_TOKEN,
  getMomentsConfig,
  getMomentsStore,
  markMomentsRead,
  addPlayerMomentComment,
  togglePlayerMomentLike,
  toggleMomentMainlineSync,
  deleteMomentPost,
  deleteMomentComment,
} from '../core/moments-store.js';
import { buildMomentsPlan } from '../core/moments-planner.js';
import { loadMomentsCoverUrl } from '../core/moments-media.js';
import {
  requestMomentsFeed,
  requestMomentReactions,
  hasPendingMomentsTask,
  cancelQueuedMomentPostTasks,
} from '../core/moments-engine.js';
import { syncHeaderAndViews, openTerminalToChat, switchRootTab } from './shell-layout.js';
import { toggleHdrPopover } from './drag-tabs-helper.js';
import {
  fxRenderEmojiPanel,
  fxSetEmojiPickerContext,
  fxRestoreEmojiPanelToChat,
} from './emoji-panel-ui.js';
import {
  hydrateMomentPhotos,
  updateDiscoverBadge,
  renderDiscoverTab,
  buildMomentsStreamHtml,
  buildInteractBoxHtml,
  buildReplyDrawerInnerHtml,
} from './moments-render.js';
import {
  setMomentsHasCustomCover,
  syncComposeWorldPlace,
  openMomentsDigestModal,
  openRefreshRegionSheet,
  updateComposeAudienceUI,
  bindMomentsComposeAndOverlays,
} from './moments-compose-ui.js';
import momentsViewHtml from './templates/moments-view.html';

export { updateDiscoverBadge, renderDiscoverTab, openMomentsDigestModal };

let activeReplyPostId = '';
let activeReplyTarget = '';
let activeReplyCommentId = '';
let toastTimer = null;

function showMomentsToast(msg, keepOpen = false) {
  const p$ = getJQ();
  if (!p$) return;
  const $pill = p$('#fx-mom-toast-pill');
  if (toastTimer) { clearTimeout(toastTimer); toastTimer = null; }
  if (!msg) { $pill.removeClass('is-show'); return; }
  $pill.text(msg).addClass('is-show');
  if (!keepOpen) {
    toastTimer = setTimeout(() => {
      toastTimer = null;
      p$('#fx-mom-toast-pill').removeClass('is-show');
      if (uiState.momentsStatusText === msg) uiState.momentsStatusText = '';
    }, 2400);
  }
}

function insertTextAtCursor(el, text) {
  if (!el) return;
  const start = typeof el.selectionStart === 'number' ? el.selectionStart : el.value.length;
  const end = typeof el.selectionEnd === 'number' ? el.selectionEnd : el.value.length;
  el.value = el.value.slice(0, start) + text + el.value.slice(end);
  const pos = start + text.length;
  try { el.setSelectionRange(pos, pos); } catch { /* ignore */ }
  el.focus();
}

function openSharedEmojiPicker(explicitMembers, targetEl) {
  const p$ = getJQ();
  if (!p$) return;
  const $ep = p$('#fx-emoji-panel');
  const $view = p$('#fx-view-moments');
  if (!$ep.length || !$view.length) return;
  if ($ep.parent()[0] === $view[0] && $ep.is(':visible')) {
    $ep.fadeOut(140);
    return;
  }
  fxSetEmojiPickerContext({
    explicitMembers,
    onPick: (tag) => insertTextAtCursor(targetEl, tag),
  });
  uiState.emojiManageMode = false;
  uiState.emojiTabsExpanded = false;
  $ep.addClass('is-moments-picker').appendTo($view);
  fxRenderEmojiPanel('group_moments', true);
  $ep.css('display', 'flex').hide().fadeIn(140);
}

function syncScrollHeaderState() {
  const p$ = getJQ();
  if (!p$) return;
  const $panel = p$('#fx-main-panel');
  const hdrEl = $panel.find('.fx-header')[0];
  if (hdrEl && $panel[0]) {
    const h = Math.round(hdrEl.getBoundingClientRect().height);
    if (h > 0) $panel[0].style.setProperty('--fx-hdr-h', `${h}px`);
  }
  if (uiState.activeRootTab !== 'discover' || uiState.activeDiscoverSubView !== 'moments' || uiState.activeOverlayView) return;
  const el = p$('#fx-mom-scroll')[0];
  $panel.toggleClass('fx-moments-scrolled', Boolean(el && el.scrollTop > 142));
}

function refreshSyncChipsInPlace() {
  const p$ = getJQ();
  if (!p$) return;
  const plan = buildMomentsPlan(null);
  const syncOn = getMomentsConfig().sync_to_mainline !== false;
  const syncedSet = plan.syncedPostIds;
  plan.posts.forEach((post) => {
    const $card = p$(`#fx-mom-stream .fx-mom-card[data-post-id="${post.id}"]`);
    if (!$card.length) return;
    $card.find('.fx-mom-sync-chip').remove();
    if (!syncOn) return;
    const isSynced = syncedSet.has(post.id);
    const chipHtml = isSynced
      ? `<button type="button" class="fx-mom-sync-chip" data-mom-action="toggle-sync" data-post-id="${post.id}" title="这条动态会同步给正文剧情，点击可设为不同步">正文可见</button>`
      : post.excludeFromMainline
        ? `<button type="button" class="fx-mom-sync-chip is-off" data-mom-action="toggle-sync" data-post-id="${post.id}" title="已手动排除出正文同步，点击恢复">已排除同步</button>`
        : '';
    if (chipHtml) $card.find('.fx-mom-time').after(chipHtml);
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
    activeReplyPostId = '';
    activeReplyTarget = '';
    activeReplyCommentId = '';
    p$('#fx-emoji-panel.is-moments-picker').fadeOut(120);
    return;
  }

  activeReplyPostId = postId;
  activeReplyTarget = targetAuthor;
  activeReplyCommentId = commentId;
  const $card = p$(`#fx-mom-stream .fx-mom-card[data-post-id="${postId}"]`);
  const $wrap = $card.find(`.fx-mom-reply-wrap[data-reply-wrap="${postId}"]`);
  const $inner = $wrap.find('.fx-mom-reply-inner');
  $inner.html(buildReplyDrawerInnerHtml(postId, targetAuthor));
  $card.find('[data-mom-action="comment"]').addClass('is-active');
  if (commentId) $card.find(`.fx-mom-comment-row[data-mom-comment-id="${commentId}"]`).addClass('is-replying');
  void $wrap[0]?.offsetHeight;
  $wrap.addClass('is-open');
  setTimeout(() => { $inner.find('.fx-mom-reply-input')[0]?.focus(); }, 50);
}

function setCardReactBusyInPlace(postId, busy) {
  const p$ = getJQ();
  if (!p$) return;
  const $btn = p$(`#fx-mom-stream .fx-mom-card[data-post-id="${postId}"] [data-mom-action="react"]`);
  if (!$btn.length) return;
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
    if (coverUrl) {
      if ($img.attr('src') !== coverUrl) $img.attr('src', coverUrl);
      $img.show();
    } else {
      $img.attr('src', '').hide();
    }
  }).catch(() => {});

  const plan = buildMomentsPlan(null);
  const busyFeed = hasPendingMomentsTask(null);
  p$('#fx-moments-refresh-btn').toggleClass('is-spinning', busyFeed);
  updateComposeAudienceUI(plan.friends);
  updateDiscoverBadge();

  if (uiState.momentsStatusText && !uiState.momentsStatusText.includes('正在')) {
    showMomentsToast(uiState.momentsStatusText, false);
  } else {
    showMomentsToast('', false);
  }

  syncComposeWorldPlace(plan.worldCtx.place || '');

  const scrollEl = p$('#fx-mom-scroll')[0];
  const targetTop =
    typeof uiState.pendingMomentsScrollTop === 'number'
      ? uiState.pendingMomentsScrollTop
      : scrollEl
        ? scrollEl.scrollTop
        : 0;
  uiState.pendingMomentsScrollTop = null;
  const $stream = p$('#fx-mom-stream');
  $stream.html(buildMomentsStreamHtml(plan, { activeReplyPostId, activeReplyTarget, activeReplyCommentId }));
  hydrateMomentPhotos($stream);
  if (scrollEl && targetTop > 0) {
    const prevBeh = scrollEl.style.scrollBehavior;
    scrollEl.style.scrollBehavior = 'auto';
    scrollEl.scrollTop = targetTop;
    scrollEl.style.scrollBehavior = prevBeh;
  }
  syncScrollHeaderState();
}

export async function openMomentsSubView() {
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
    showMomentsToast('', false);
    const res = await requestMomentsFeed({ force: true, silent: false, regionFilter });
    if (res?.skipped) {
      if (p$) p$('#fx-moments-refresh-btn').removeClass('is-spinning');
    }
  } catch (err) {
    console.warn('[终端] 刷新好友动态失败:', err);
    if (p$) p$('#fx-moments-refresh-btn').removeClass('is-spinning');
    notify('warning', err?.message || '刷新好友动态失败');
  }
}

export function mountAndBindMomentsUI() {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc) return;

  const holder = doc.createElement('div');
  holder.innerHTML = momentsViewHtml;
  const tplDiscover = holder.querySelector('#fx-tpl-discover-menu');
  const tplHdrBtns = holder.querySelector('#fx-tpl-moments-hdr-btns');
  const tplPopover = holder.querySelector('#fx-tpl-moments-popover');
  const tplViews = holder.querySelector('#fx-tpl-moments-views');

  if (tplDiscover) p$('#fx-view-discover').empty().append(tplDiscover.innerHTML);
  if (tplHdrBtns) p$('#fx-float-close-btn').before(tplHdrBtns.innerHTML);
  if (tplPopover) p$('.fx-header-main').append(tplPopover.innerHTML);
  if (tplViews) p$('#fx-bottom-tabs').before(tplViews.innerHTML);
  p$('#fx-view-set-moments').attr('data-theme', p$('#fx-main-panel').attr('data-theme') || 'light');

  p$('#fx-discover-open-moments').on('click', () => { openMomentsSubView().catch(() => {}); });
  p$('#fx-main-panel').on('click', '#fx-moments-refresh-btn', (e) => {
    e.stopPropagation();
    if (hasPendingMomentsTask(null)) {
      notify('info', '正在刷新动态，请稍候');
      return;
    }
    openRefreshRegionSheet();
  });
  p$('#fx-main-panel').on('click', '#fx-moments-plus-btn', function (e) {
    e.stopPropagation();
    toggleHdrPopover(p$('#fx-moments-popover'), p$(this));
  });
  p$('#fx-mom-scroll').on('scroll', () => syncScrollHeaderState());
  p$('#fx-mom-hero-avatar').on('click', (e) => { e.stopPropagation(); switchRootTab('me'); });

  bindMomentsComposeAndOverlays({
    openSharedEmojiPicker,
    renderMomentsView,
    setCardReactBusyInPlace,
    onSelectRefreshRegion: (regionId) => handleRefreshAction(regionId),
  });

  const submitInlineReply = async (postId) => {
    const $card = p$(`#fx-mom-stream .fx-mom-card[data-post-id="${postId}"]`);
    const text = String($card.find('.fx-mom-reply-input').val() || '').trim();
    if (!text) return;
    try {
      await addPlayerMomentComment(postId, text, activeReplyTarget);
      setCardReplyDrawerState('', false);
      const freshPost = getMomentsStore().posts.find((x) => x && x.id === postId);
      if (freshPost) {
        $card.find(`.fx-mom-interact-slot[data-interact-slot="${postId}"]`).html(buildInteractBoxHtml(freshPost));
      }
      refreshSyncChipsInPlace();
      syncMomentsToWorldbookIfNeeded().catch(() => {});
      showMomentsToast('评论已发送', false);
      if (getMomentsConfig().auto_react_player) {
        setCardReactBusyInPlace(postId, true);
        await requestMomentReactions(postId, { force: true });
      }
    } catch (err) {
      notify('error', err?.message || '评论发送失败');
    }
  };

  p$('#fx-mom-stream')
    .on('click', '.fx-mom-inline-emoji, .fx-mom-comment-emoji', function (e) {
      if (fxEmojiManualRetry(this)) {
        e.stopPropagation();
        e.preventDefault();
      }
    })
    .on('click', '[data-mom-open-chat]', function (e) {
      e.stopPropagation();
      const charKey = p$(this).attr('data-mom-open-chat');
      if (charKey) {
        const scrollEl = p$('#fx-mom-scroll')[0];
        const momentsScrollTop = scrollEl ? scrollEl.scrollTop : 0;
        fxRestoreEmojiPanelToChat();
        openTerminalToChat(charKey, { returnToMoments: true, momentsScrollTop });
      }
    })
    .on('click', '[data-mom-action="like"]', async function () {
      const $btn = p$(this);
      const postId = $btn.attr('data-post-id');
      if (!postId) return;
      const { liked } = await togglePlayerMomentLike(postId);
      $btn.toggleClass('is-liked', liked).removeClass('is-pop');
      $btn.find('i').attr('class', `${liked ? 'fa-solid' : 'fa-regular'} fa-heart`);
      $btn.find('span').text(liked ? '已赞' : '赞');
      if (liked) { void $btn[0]?.offsetWidth; $btn.addClass('is-pop'); }
      const freshPost = getMomentsStore().posts.find((x) => x && x.id === postId);
      if (freshPost) {
        p$(`#fx-mom-stream .fx-mom-interact-slot[data-interact-slot="${postId}"]`).html(
          buildInteractBoxHtml(freshPost, activeReplyPostId === postId ? activeReplyCommentId : '')
        );
      }
      refreshSyncChipsInPlace();
      syncMomentsToWorldbookIfNeeded().catch(() => {});
    })
    .on('click', '[data-mom-action="comment"]', function () {
      const postId = p$(this).attr('data-post-id') || '';
      const shouldOpen = !(activeReplyPostId === postId && !activeReplyTarget);
      setCardReplyDrawerState(postId, shouldOpen, '', '');
    })
    .on('click', '[data-mom-action="react"]', async function () {
      const postId = p$(this).attr('data-post-id');
      if (!postId || hasPendingMomentsTask(postId)) return;
      setCardReactBusyInPlace(postId, true);
      const res = await requestMomentReactions(postId, { force: true });
      if (res?.skipped) setCardReactBusyInPlace(postId, false);
    })
    .on('click', '[data-mom-action="toggle-sync"]', async function () {
      const postId = p$(this).attr('data-post-id');
      if (!postId) return;
      const excluded = await toggleMomentMainlineSync(postId);
      refreshSyncChipsInPlace();
      syncMomentsToWorldbookIfNeeded().catch(() => {});
      showMomentsToast(excluded ? '已将该动态排除出正文同步' : '已恢复该动态正文同步', false);
    })
    .on('click', '[data-mom-action="delete"]', async function () {
      const postId = p$(this).attr('data-post-id');
      if (!postId || !(await hostConfirm('确定删除这条动态吗？'))) return;
      cancelQueuedMomentPostTasks(postId);
      if (activeReplyPostId === postId) setCardReplyDrawerState('', false);
      await deleteMomentPost(postId);
      syncMomentsToWorldbookIfNeeded().catch(() => {});
      renderMomentsView();
    })
    .on('click', '[data-mom-del-comment]', async function (e) {
      e.stopPropagation();
      const postId = p$(this).attr('data-post-id');
      const commentId = p$(this).attr('data-mom-del-comment');
      if (!postId || !commentId || !(await hostConfirm('确定删除这条评论吗？'))) return;
      await deleteMomentComment(postId, commentId);
      const freshPost = getMomentsStore().posts.find((x) => x && x.id === postId);
      if (freshPost) {
        p$(`#fx-mom-stream .fx-mom-interact-slot[data-interact-slot="${postId}"]`).html(
          buildInteractBoxHtml(freshPost, activeReplyPostId === postId ? activeReplyCommentId : '')
        );
      }
      refreshSyncChipsInPlace();
      syncMomentsToWorldbookIfNeeded().catch(() => {});
    })
    .on('click', '[data-mom-reply-comment]', async function (e) {
      if (p$(e.target).closest('[data-mom-del-comment], [data-mom-open-chat], .fx-emoji-broken').length) return;
      const postId = p$(this).attr('data-mom-reply-comment') || '';
      const commentId = p$(this).attr('data-mom-comment-id') || '';
      const targetAuthor = p$(this).attr('data-mom-reply-author') || '';
      if (targetAuthor === MOMENTS_PLAYER_TOKEN) {
        if (await hostConfirm('要删除你的这条评论吗？')) {
          await deleteMomentComment(postId, commentId);
          const freshPost = getMomentsStore().posts.find((x) => x && x.id === postId);
          if (freshPost) {
            p$(`#fx-mom-stream .fx-mom-interact-slot[data-interact-slot="${postId}"]`).html(buildInteractBoxHtml(freshPost));
          }
          refreshSyncChipsInPlace();
          syncMomentsToWorldbookIfNeeded().catch(() => {});
        }
        return;
      }
      setCardReplyDrawerState(postId, true, targetAuthor, commentId);
    })
    .on('click', '.fx-mom-reply-target-clear', () => {
      if (activeReplyPostId) setCardReplyDrawerState(activeReplyPostId, true, '', '');
    })
    .on('click', '[data-mom-emoji-trigger="reply"]', function (e) {
      e.stopPropagation();
      const postId = p$(this).attr('data-post-id') || '';
      const post = getMomentsStore().posts.find((x) => x && x.id === postId);
      const members = [];
      if (post?.author && post.author !== MOMENTS_PLAYER_TOKEN) members.push(post.author);
      if (activeReplyTarget && activeReplyTarget !== MOMENTS_PLAYER_TOKEN && !members.includes(activeReplyTarget)) {
        members.push(activeReplyTarget);
      }
      const inp = p$(this).closest('.fx-mom-reply-box').find('.fx-mom-reply-input')[0];
      openSharedEmojiPicker(members, inp);
    })
    .on('click', '.fx-mom-reply-send', function () {
      const postId = p$(this).attr('data-post-id');
      if (postId) submitInlineReply(postId);
    })
    .on('keydown', '.fx-mom-reply-input', function (e) {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const postId = p$(this).closest('.fx-mom-reply-box').attr('data-post-id');
        if (postId) submitInlineReply(postId);
      } else if (e.key === 'Escape') {
        setCardReplyDrawerState('', false);
      }
    })
    .on('click', '[data-mom-open-lightbox]', function () {
      const src = p$(this).find('.fx-mom-photo-img').attr('src');
      const cap = p$(this).attr('data-mom-caption') || '';
      if (!src) return;
      p$('#fx-mom-lightbox-img').attr('src', src);
      if (cap) p$('#fx-mom-lightbox-cap').text(cap).show();
      else p$('#fx-mom-lightbox-cap').text('').hide();
      p$('#fx-mom-lightbox').addClass('is-open');
    });

  updateDiscoverBadge();
}
