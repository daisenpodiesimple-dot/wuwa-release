/**
 * @file moments-tab-helpers.js
 * @description 好友动态模板挂载、地区抽屉 HTML、摘要/互动弹窗与动态流点击事件分发
 */

import { escHtml, DisposableStore, asElement } from '../../../shared/utils/dom.js';
import { MOMENTS_REFRESH_GROUPS, matchesRefreshRegion } from '../data/char-regions.js';
import { getCurrentGameTime } from '../core/time-quote.js';
import { syncMomentsToWorldbookIfNeeded } from '../core/worldbook-sync.js';
import { isTaskInFlight } from '../core/services/task-runner.js';
import {
  MOMENTS_PLAYER_TOKEN, getMomentsConfig, getMomentsStore, markMomentNotificationsRead,
  togglePlayerMomentLike, toggleMomentMainlineSync, deleteMomentPost, deleteMomentComment,
} from '../core/moments-store.js';
import { extractMomentCommentMentions } from '../core/moments-helpers.js';
import { resolveMomentActorName, buildMomentsPlan, getUnlockedMomentFriends, resolveMomentPostAudience } from '../core/moments-planner.js';
import { requestMomentReactions, cancelQueuedMomentPostTasks } from '../core/moments-engine.js';
import { expandMomentsPageLimit, ensureMomentsPageForIndex, isMomentsSortByTimeEnabled } from '../core/feed-time-pager.js';
import { openCharTagsModal } from './char-tags-modal.js';
import { buildMomentSharePayload, openShareToChatModal } from './chat-share-modal.js';
import { fxRestoreEmojiPanelToChat } from './emoji-panel-ui.js';
import { openModal, closeModal, confirmDialog, openLightbox } from './kit/dialog.js';
import {
  updateDiscoverBadge, buildDigestModalContent, buildNotifModalHtml, buildInteractBoxHtml, buildMainlineSyncChipHtml,
} from './moments-render.js';
import momentsViewHtml from './templates/moments-view.html';

export function refreshSyncChipsInPlace(p$) {
  if (!p$) return;
  const plan = buildMomentsPlan(null);
  const syncOn = getMomentsConfig().sync_to_mainline !== false;
  plan.posts.forEach((post) => {
    const $slot = p$(`#fx-mom-stream .fx-mom-card[data-post-id="${post.id}"] .fx-mom-head-sync`);
    if (!$slot.length) return;
    if (!syncOn) { if ($slot[0].childElementCount > 0 || $slot[0].textContent) $slot.empty(); return; }
    const nextHtml = buildMainlineSyncChipHtml({
      syncOn, isSynced: plan.syncedPostIds.has(post.id), excluded: Boolean(post.excludeFromMainline),
      actionAttrName: 'data-mom-action', idAttrName: 'data-post-id', actionTargetId: post.id, itemLabel: '这条动态',
    });
    if ($slot[0]._fxSyncHtml !== nextHtml) { $slot[0]._fxSyncHtml = nextHtml; $slot.html(nextHtml); }
  });
}

export function computeMomentsBaseSig(plan, replyState) {
  const syncOn = getMomentsConfig().sync_to_mainline !== false;
  const synced = plan.syncedPostIds || new Set();
  const postsSig = (plan.posts || []).map((p) => (
    `${p.id}:${p.text?.length || 0}:${(p.likes || []).join(',')}:${(p.comments || []).map((c) => c.id).join(',')}:${p.excludeFromMainline ? 1 : 0}:${synced.has(p.id) ? 1 : 0}:${isTaskInFlight('moments', (t) => !t._finished && t.payload?.targetPostId === p.id) ? 1 : 0}`
  )).join('|');
  return `${getCurrentGameTime()}|${syncOn ? 1 : 0}|${isMomentsSortByTimeEnabled() ? 1 : 0}|${(plan.friends || []).join(',')}|${replyState.activeReplyPostId}:${replyState.activeReplyTarget}:${replyState.activeReplyCommentId}|${postsSig}`;
}

export function mountMomentsTemplate(p$, doc) {
  if (doc.getElementById('fx-view-moments')) return;
  const holder = doc.createElement('div');
  holder.innerHTML = momentsViewHtml;
  const tplDiscover = holder.querySelector('#fx-tpl-discover-menu');
  const tplHdrBtns = holder.querySelector('#fx-tpl-moments-hdr-btns');
  const tplPopover = holder.querySelector('#fx-tpl-moments-popover');
  const tplViews = holder.querySelector('#fx-tpl-moments-views');
  if (tplDiscover) {
    p$('#fx-view-discover .fx-discover-empty').remove();
    const $existing = p$('#fx-view-discover .fx-discover-list');
    if ($existing.length) $existing.prepend(p$('<div></div>').html(tplDiscover.innerHTML).find('.fx-discover-list').children());
    else p$('#fx-view-discover').append(tplDiscover.innerHTML);
  }
  if (tplHdrBtns) p$('#fx-float-close-btn').before(tplHdrBtns.innerHTML);
  if (tplPopover) p$('.fx-header-main').append(tplPopover.innerHTML);
  if (tplViews) p$('#fx-bottom-tabs').before(tplViews.innerHTML);
  p$('#fx-view-set-moments').attr('data-theme', p$('#fx-main-panel').attr('data-theme') || 'light');
}

function buildRegionGroupsHtml(friends, pw, isPlaceMode, composeRegionTag = '') {
  return MOMENTS_REFRESH_GROUPS.map((grp) => {
    const chipsHtml = grp.options.map((opt) => {
      const cnt = friends.filter((k) => matchesRefreshRegion(k, opt.id, pw)).length;
      if (!isPlaceMode) {
        const cls = opt.isParent ? 'fx-mom-reg-chip is-parent' : 'fx-mom-reg-chip';
        return `<button type="button" class="${cls}" data-refresh-region="${escHtml(opt.id)}"${cnt === 0 ? ' disabled' : ''}><span class="fx-mom-reg-name">${escHtml(opt.label)}</span><span class="fx-mom-reg-cnt">${cnt}</span></button>`;
      }
      const activeCls = composeRegionTag === opt.id ? ' is-parent' : '';
      return `<button type="button" class="fx-mom-reg-chip${activeCls}" data-compose-place="region" data-region-id="${escHtml(opt.id)}"><span class="fx-mom-reg-name">${escHtml(opt.label)}</span><span class="fx-mom-reg-cnt">${cnt}</span></button>`;
    }).join('');
    const gridCls = grp.options.length === 2 ? 'fx-mom-reg-grid is-cols-2' : 'fx-mom-reg-grid';
    return `<div class="fx-mom-reg-group"><div class="fx-mom-reg-title">${escHtml(grp.groupLabel)}</div><div class="${gridCls}">${chipsHtml}</div></div>`;
  }).join('');
}

export function buildRefreshRegionSheetHtml(friends, pw) {
  return (
    `<button type="button" class="fx-mom-reg-random" data-refresh-region="random"${friends.length === 0 ? ' disabled' : ''}>` +
      `<span class="fx-mom-reg-rand-left"><i class="fa-solid fa-shuffle"></i><span>完全随机</span></span>` +
      `<span class="fx-mom-reg-cnt">全部好友 ${friends.length}</span>` +
    `</button>${buildRegionGroupsHtml(friends, pw, false)}`
  );
}

export function buildComposePlaceSheetHtml(friends, pw, { liveWorldPlace = '', composePlaceText = '', composeRegionTag = '' } = {}) {
  const worldBtn = liveWorldPlace
    ? `<button type="button" class="fx-mom-reg-random" data-compose-place="world"><span class="fx-mom-reg-rand-left"><i class="fa-solid fa-location-dot"></i><span>${escHtml(liveWorldPlace)}</span></span><span class="fx-mom-reg-cnt">当前地点</span></button>`
    : '';
  const clearBtn = '<button type="button" class="fx-mom-reg-chip" style="width:100%;justify-content:center;" data-compose-place="none">不显示地点（全图随机回应）</button>';
  const customRow =
    `<div class="fx-mom-custom-place-row">` +
      `<input type="text" class="fx-compose-cap-input" id="fx-mom-custom-place-input" maxlength="60" value="${escHtml(composePlaceText)}" placeholder="输入自定义位置（如：今州城·攀花饭馆）">` +
      `<button type="button" class="fx-btn-primary" data-compose-place="custom">确定</button>` +
    `</div>`;
  return `${worldBtn}${customRow}${buildRegionGroupsHtml(friends, pw, true, composeRegionTag)}${clearBtn}`;
}

export function openMomentsDigestDialog() {
  const { meta, html } = buildDigestModalContent();
  openModal({
    id: 'fx-mom-digest-modal',
    title: '正文可见动态摘要',
    maxWidth: '372px',
    bodyHtml: `${meta ? `<div class="fx-mom-modal-sub">${escHtml(meta)}</div>` : ''}<div class="fx-form-stack">${html}</div>`,
  });
}

export async function openMomentsNotifDialog({ p$, renderMomentsView, parentStore }) {
  const modalStore = new DisposableStore();
  parentStore?.add?.(() => modalStore.dispose());
  const modal = openModal({
    id: 'fx-mom-notif-modal',
    title: '收到的互动',
    maxWidth: '372px',
    bodyHtml: `<div class="fx-form-stack">${buildNotifModalHtml()}</div>`,
    disposables: modalStore,
  });
  if (modal?.el) {
    modalStore.listen(modal.el, 'click', (ev) => {
      const row = asElement(ev.target)?.closest?.('[data-jump-post]');
      if (!row) return;
      const pid = row.getAttribute('data-jump-post');
      closeModal('fx-mom-notif-modal');
      const idx = (getMomentsStore().posts || []).findIndex((x) => x && x.id === pid);
      if (idx >= 0) { ensureMomentsPageForIndex(idx); renderMomentsView(); }
      const card = p$(`#fx-mom-stream .fx-mom-card[data-post-id="${pid}"]`)[0];
      if (card) {
        card.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
        p$(card).removeClass('is-flash'); void card.offsetWidth; p$(card).addClass('is-flash');
      }
    });
  }
  await markMomentNotificationsRead();
  updateDiscoverBadge();
}

export async function handleMomentsStreamClick(ev, ctx) {
  const {
    p$, scrollEl, store, state, setCardReplyDrawerState, setCardReactBusyInPlace,
    refreshSyncChipsInPlace, openSharedEmojiPicker, submitInlineReply, renderMomentsView, showMomentsToast,
  } = ctx;
  const target = asElement(ev.target);
  if (!target) return;

  const openChatEl = target.closest('[data-mom-open-chat]');
  if (openChatEl) {
    ev.stopPropagation();
    const charKey = openChatEl.getAttribute('data-mom-open-chat');
    if (charKey) {
      openCharTagsModal(charKey, {
        onBeforeChat: () => fxRestoreEmojiPanelToChat(),
        chatOpts: { returnToMoments: true, momentsScrollTop: scrollEl ? scrollEl.scrollTop : 0 },
      });
    }
    return;
  }

  const delComBtn = target.closest('[data-mom-del-comment]');
  if (delComBtn) {
    ev.stopPropagation();
    const postId = delComBtn.getAttribute('data-post-id');
    const commentId = delComBtn.getAttribute('data-mom-del-comment');
    if (!postId || !commentId) return;
    if (!(await confirmDialog({ title: '删除评论', message: '确定删除这条评论吗？', confirmText: '删除', danger: true }))) return;
    await deleteMomentComment(postId, commentId);
    const fresh = getMomentsStore().posts.find((x) => x && x.id === postId);
    if (fresh) p$(`#fx-mom-stream .fx-mom-interact-slot[data-interact-slot="${postId}"]`).html(buildInteractBoxHtml(fresh, state.activeReplyPostId === postId ? state.activeReplyCommentId : ''));
    refreshSyncChipsInPlace(); ctx.syncMomentsSig?.(); syncMomentsToWorldbookIfNeeded().catch(() => {});
    return;
  }

  const replyRow = target.closest('[data-mom-reply-comment]');
  if (replyRow && !target.closest('.fx-emoji-broken')) {
    const postId = replyRow.getAttribute('data-mom-reply-comment') || '';
    const commentId = replyRow.getAttribute('data-mom-comment-id') || '';
    const targetAuthor = replyRow.getAttribute('data-mom-reply-author') || '';
    if (targetAuthor === MOMENTS_PLAYER_TOKEN) {
      if (await confirmDialog({ title: '删除评论', message: '要删除你的这条评论吗？', confirmText: '删除', danger: true })) {
        await deleteMomentComment(postId, commentId);
        const fresh = getMomentsStore().posts.find((x) => x && x.id === postId);
        if (fresh) p$(`#fx-mom-stream .fx-mom-interact-slot[data-interact-slot="${postId}"]`).html(buildInteractBoxHtml(fresh));
        refreshSyncChipsInPlace(); ctx.syncMomentsSig?.(); syncMomentsToWorldbookIfNeeded().catch(() => {});
      }
      return;
    }
    setCardReplyDrawerState(postId, true, targetAuthor, commentId);
    return;
  }

  if (target.closest('.fx-mom-reply-target-clear')) {
    if (state.activeReplyPostId) setCardReplyDrawerState(state.activeReplyPostId, true, '', '');
    return;
  }
  const mentionBtn = target.closest('[data-mom-mention-trigger="reply"]');
  if (mentionBtn) {
    ev.stopPropagation();
    const inp = mentionBtn.closest('.fx-mom-reply-box')?.querySelector?.('.fx-mom-reply-input');
    ctx.toggleMomentsMentionFromButton?.(mentionBtn, inp, {
      onEmpty: () => showMomentsToast('当前暂无可提及的已解锁好友', false),
    });
    return;
  }
  const emojiBtn = target.closest('[data-mom-emoji-trigger="reply"]');
  if (emojiBtn) {
    ev.stopPropagation();
    ctx.closeMomentsMentionPopup?.();
    const postId = emojiBtn.getAttribute('data-post-id') || '';
    const post = getMomentsStore().posts.find((x) => x && x.id === postId);
    const inp = emojiBtn.closest('.fx-mom-reply-box')?.querySelector?.('.fx-mom-reply-input');
    const members = [];
    if (post?.author && post.author !== MOMENTS_PLAYER_TOKEN) members.push(post.author);
    if (state.activeReplyTarget && state.activeReplyTarget !== MOMENTS_PLAYER_TOKEN && !members.includes(state.activeReplyTarget)) members.push(state.activeReplyTarget);
    const postPool = post ? resolveMomentPostAudience(post, getUnlockedMomentFriends()) : getUnlockedMomentFriends();
    extractMomentCommentMentions(inp?.value || '', postPool, resolveMomentActorName).forEach((mk) => {
      if (!members.includes(mk)) members.push(mk);
    });
    openSharedEmojiPicker(members, inp, emojiBtn);
    return;
  }
  const sendBtn = target.closest('.fx-mom-reply-send');
  if (sendBtn) { const pid = sendBtn.getAttribute('data-post-id'); if (pid) submitInlineReply(pid); return; }

  const lightboxBox = target.closest('[data-mom-open-lightbox]');
  if (lightboxBox) {
    const src = lightboxBox.querySelector('.fx-photo-img')?.getAttribute('src');
    if (src) openLightbox({ id: 'fx-mom-lightbox', src, caption: lightboxBox.getAttribute('data-mom-caption') || '', disposables: store });
    return;
  }

  const actBtn = target.closest('[data-mom-action]');
  if (!actBtn) return;
  const action = actBtn.getAttribute('data-mom-action');
  const postId = actBtn.getAttribute('data-post-id') || '';
  if (action === 'like' && postId) {
    const { liked } = await togglePlayerMomentLike(postId);
    const $btn = p$(actBtn).toggleClass('is-liked', liked).removeClass('is-pop');
    $btn.find('i').attr('class', `${liked ? 'fa-solid' : 'fa-regular'} fa-heart`);
    $btn.find('span').text(liked ? '已赞' : '赞');
    if (liked) { void actBtn.offsetWidth; $btn.addClass('is-pop'); }
    const fresh = getMomentsStore().posts.find((x) => x && x.id === postId);
    if (fresh) p$(`#fx-mom-stream .fx-mom-interact-slot[data-interact-slot="${postId}"]`).html(buildInteractBoxHtml(fresh, state.activeReplyPostId === postId ? state.activeReplyCommentId : ''));
    refreshSyncChipsInPlace(); ctx.syncMomentsSig?.(); syncMomentsToWorldbookIfNeeded().catch(() => {});
  } else if (action === 'comment' && postId) {
    setCardReplyDrawerState(postId, !(state.activeReplyPostId === postId && !state.activeReplyTarget), '', '');
  } else if (action === 'share' && postId) {
    const post = getMomentsStore().posts.find((x) => x && x.id === postId);
    if (post) {
      openShareToChatModal(buildMomentSharePayload(post), {
        returnToMoments: true,
        momentsScrollTop: scrollEl ? scrollEl.scrollTop : 0,
      });
    }
  } else if (action === 'react' && postId && !isTaskInFlight('moments', (t) => !t._finished && t.payload?.targetPostId === postId)) {
    setCardReactBusyInPlace(postId, true);
    const res = await requestMomentReactions(postId, { force: true });
    if (res?.skipped) setCardReactBusyInPlace(postId, false);
  } else if (action === 'toggle-sync' && postId) {
    const excluded = await toggleMomentMainlineSync(postId);
    refreshSyncChipsInPlace(); ctx.syncMomentsSig?.(); syncMomentsToWorldbookIfNeeded().catch(() => {});
    showMomentsToast(excluded ? '已将该动态排除出正文同步' : '已恢复该动态正文同步', false);
  } else if (action === 'load-more') {
    if (expandMomentsPageLimit(getMomentsStore().posts.length)) (ctx.appendMomentsPage || renderMomentsView)();
  } else if (action === 'delete' && postId) {
    if (!(await confirmDialog({ title: '删除动态', message: '确定删除这条动态吗？', confirmText: '删除', danger: true }))) return;
    cancelQueuedMomentPostTasks(postId);
    if (state.activeReplyPostId === postId) setCardReplyDrawerState('', false);
    await deleteMomentPost(postId);
    syncMomentsToWorldbookIfNeeded().catch(() => {});
    (ctx.removeMomentCardInPlace || renderMomentsView)(postId);
  }
}
