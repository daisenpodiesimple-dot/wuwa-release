/**
 * @file forum-detail-ui.js
 * @description 索拉论坛帖子详情侧滑层控制器（基于 dialog / toast，管理楼层渲染、回复目标与续盖）
 */

import { FORUM_CHANNEL_MAP } from '../data/forum-config.js';
import { getHostDoc, getJQ } from '../core/host-env.js';
import { syncMomentsToWorldbookIfNeeded } from '../core/worldbook-sync.js';
import { getForumConfig, getForumStore } from '../core/forum-store.js';
import { addPlayerForumReply, toggleForumLike, deleteForumReply } from '../core/forum-mutations.js';
import { isForumUnlocked } from '../core/forum-planner.js';
import { requestForumPostReplies } from '../core/forum-engine.js';
import { confirmDialog } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { armAnimClassCleanup } from './kit/anim-cleanup.js';
import { EMPTY_CREST_SVG } from './kit/list-widgets.js';
import { fxCloseEmojiPanel, fxRestoreEmojiPanelToChat } from './emoji-panel-ui.js';
import { getForumPersona, renderPersonaBars } from './forum-persona-ui.js';
import { openForumEmojiPicker, closeForumSheets } from './forum-compose-ui.js';
import { buildForumDetailHtml, hydrateForumMediaImages } from './forum-render.js';

const detailState = {
  postId: null,
  onlyOp: false,
  replyTargetFloorId: '',
  replyTargetAuthor: '',
  replyTargetKey: '',
  focusTimer: null,
};

function clearFocusTimer() {
  if (detailState.focusTimer) {
    clearTimeout(detailState.focusTimer);
    detailState.focusTimer = null;
  }
}

export function resizeForumReplyInput() {
  const el = getJQ()?.('#fx-frm-reply-input')[0];
  if (!el) return;
  el.style.height = 'auto';
  const nextH = Math.min(104, Math.max(26, el.scrollHeight));
  el.style.height = `${nextH}px`;
  el.style.overflowY = el.scrollHeight > 104 ? 'auto' : 'hidden';
}

export const getDetailPostId = () => detailState.postId;

export function resetForumDetailState() {
  clearFocusTimer();
  detailState.postId = null;
  detailState.onlyOp = false;
  detailState.replyTargetFloorId = '';
  detailState.replyTargetAuthor = '';
  detailState.replyTargetKey = '';
}

function clearReplyTarget() {
  detailState.replyTargetFloorId = '';
  detailState.replyTargetAuthor = '';
  detailState.replyTargetKey = '';
}

export function syncReplyTargetUI() {
  const p$ = getJQ();
  if (!p$) return;
  const hasTarget = Boolean(detailState.replyTargetAuthor);
  p$('#fx-frm-reply-target').toggleClass('is-show', hasTarget);
  p$('#fx-frm-detail-scroll .is-replying').removeClass('is-replying');
  if (detailState.replyTargetKey) {
    p$(`#fx-frm-detail-scroll [data-frm-reply-key="${detailState.replyTargetKey}"]`).addClass('is-replying');
  }
  if (hasTarget) {
    p$('#fx-frm-reply-target-text').empty().append('回复 ').append(p$('<b></b>').text(detailState.replyTargetAuthor));
    p$('#fx-frm-reply-input').attr('placeholder', `回复 ${detailState.replyTargetAuthor}...`);
  } else {
    p$('#fx-frm-reply-input').attr('placeholder', '写一句回复...');
  }
}

const PC_EMPTY_CREST_HTML = `<div class="fx-frm-pc-empty" aria-hidden="true">${EMPTY_CREST_SVG.replace('width="56" height="56"', 'width="64" height="64"')}</div>`;

export function isForumPcSplitActive(panelEl = null) {
  const panel = panelEl || getHostDoc()?.getElementById?.('fx-main-panel') || getJQ()?.('#fx-main-panel')?.[0];
  if (!panel || !panel.classList?.contains?.('fx-desktop')) return false;
  if (panel.classList?.contains?.('fx-phone-home')) return false;
  const comp = panel.getAttribute?.('data-pc-companion') || panel.dataset?.pcCompanion || '';
  if (comp === 'left' || comp === 'right' || comp === 'float') return false;
  const width = Number(panel.clientWidth || panel.getBoundingClientRect?.().width || 0);
  return width >= 720;
}

export function syncForumSelectedCard(postId = detailState.postId) {
  const p$ = getJQ();
  const list = getHostDoc()?.querySelectorAll?.('#fx-frm-feed .fx-frm-card');
  const items = list?.length ? list : (p$ ? p$('#fx-frm-feed .fx-frm-card') : null);
  const targetId = postId ? String(postId) : '';
  for (let i = 0; i < (items?.length || 0); i++) {
    const el = items[i];
    const matched = Boolean(targetId) && (el?.getAttribute?.('data-id') === targetId || el?.getAttribute?.('data-post-id') === targetId);
    el?.classList?.toggle?.('is-selected', matched);
  }
}

function renderForumPcEmptyCrest(p$) {
  const $scroll = p$('#fx-frm-detail-scroll');
  if (!$scroll.length) return;
  if (!$scroll.find('.fx-frm-pc-empty').length) $scroll.html(PC_EMPTY_CREST_HTML);
}

export function syncForumPcSplitState() {
  const p$ = getJQ();
  if (!p$) return false;
  const pcSplit = isForumPcSplitActive();
  syncForumSelectedCard(detailState.postId);
  if (pcSplit) {
    const sheetEl = p$('#fx-frm-sheet')[0];
    if (sheetEl && (sheetEl.style.transform || sheetEl.style.transition)) {
      sheetEl.style.transform = '';
      sheetEl.style.transition = '';
    }
    p$('#fx-frm-list-screen').removeClass('is-receded');
    p$('#fx-frm-fab-stack').removeClass('is-hidden');
    p$('#fx-frm-detail-screen').attr('aria-hidden', 'false');
    if (!detailState.postId) {
      p$('#fx-frm-detail-screen').removeClass('is-open');
      renderForumPcEmptyCrest(p$);
    }
  } else if (detailState.postId) {
    p$('#fx-frm-list-screen').addClass('is-receded');
    p$('#fx-frm-fab-stack').addClass('is-hidden');
    p$('#fx-frm-detail-screen').addClass('is-open').attr('aria-hidden', 'false');
  } else {
    p$('#fx-frm-detail-screen').removeClass('is-open').attr('aria-hidden', 'true');
  }
  return pcSplit;
}

export function renderForumDetail(resetScroll = false, onMissingPost = null) {
  const p$ = getJQ();
  if (!p$) return;
  if (!detailState.postId) {
    syncForumSelectedCard(null);
    if (isForumPcSplitActive()) renderForumPcEmptyCrest(p$);
    return;
  }
  const post = getForumStore().posts.find((x) => x.id === detailState.postId);
  if (!post) {
    onMissingPost?.();
    return;
  }
  const scrollEl = p$('#fx-frm-detail-scroll')[0];
  const prevTop = !resetScroll && scrollEl ? scrollEl.scrollTop : 0;
  const $scroll = p$('#fx-frm-detail-scroll').html(
    buildForumDetailHtml(post, detailState.onlyOp, detailState.replyTargetKey)
  );
  hydrateForumMediaImages($scroll[0]);
  if (scrollEl) scrollEl.scrollTop = prevTop;
  syncReplyTargetUI();
  syncForumSelectedCard(detailState.postId);
}

export function openPostDetail(postId, focusInput = false, { onSyncChrome } = {}) {
  const p$ = getJQ();
  if (!p$) return;
  if (!getForumStore().posts.some((x) => x.id === postId)) return;
  const prevPostId = detailState.postId;
  if (prevPostId === postId && !focusInput && p$('#fx-frm-detail-screen').hasClass('is-open')) return;
  closeForumSheets();
  clearFocusTimer();
  detailState.postId = postId;
  detailState.onlyOp = false;
  clearReplyTarget();
  renderForumDetail(true);
  renderPersonaBars();
  const pcSplit = isForumPcSplitActive();
  p$('#fx-frm-list-screen').toggleClass('is-receded', !pcSplit);
  p$('#fx-frm-detail-screen').addClass('is-open').attr('aria-hidden', 'false');
  p$('#fx-frm-fab-stack').toggleClass('is-hidden', !pcSplit);
  if (pcSplit && prevPostId !== postId) {
    const scrollEl = p$('#fx-frm-detail-scroll')[0];
    if (scrollEl?.classList) {
      scrollEl.classList.remove('fx-frm-detail-fade');
      void scrollEl.offsetWidth;
      scrollEl.classList.add('fx-frm-detail-fade');
      armAnimClassCleanup(scrollEl, 'fx-frm-detail-fade', 180);
    }
  }
  onSyncChrome?.();
  if (focusInput) {
    detailState.focusTimer = setTimeout(() => {
      detailState.focusTimer = null;
      try { p$('#fx-frm-reply-input').trigger('focus'); } catch { /* ignore */ }
    }, 320);
  }
}

export function closePostDetail({ onAfterClose } = {}) {
  const p$ = getJQ();
  if (!p$) return;
  clearFocusTimer();
  detailState.postId = null;
  clearReplyTarget();
  fxRestoreEmojiPanelToChat();
  const pcSplit = isForumPcSplitActive();
  syncForumSelectedCard(null);
  p$('#fx-frm-detail-screen').removeClass('is-open').attr('aria-hidden', pcSplit ? 'false' : 'true');
  p$('#fx-frm-detail-scroll').removeClass('fx-frm-detail-fade');
  p$('#fx-frm-list-screen').removeClass('is-receded');
  p$('#fx-frm-fab-stack').removeClass('is-hidden');
  if (pcSplit) renderForumPcEmptyCrest(p$);
  onAfterClose?.();
}

export async function submitDetailReply({ onToast } = {}) {
  const p$ = getJQ();
  if (!p$ || !detailState.postId) return;
  const post = getForumStore().posts.find((x) => x.id === detailState.postId);
  if (!post) return;
  if (!isForumUnlocked(post.forum)) {
    const ch = FORUM_CHANNEL_MAP[post.forum];
    showToast(ch ? `${ch.name}当前未开放，需结识至少 3 位${ch.region}好友` : '该论坛当前未开放', { type: 'info' });
    return;
  }
  const $inp = p$('#fx-frm-reply-input');
  const text = String($inp.val() || '').trim();
  if (!text) return;
  const persona = getForumPersona();
  const postId = detailState.postId;
  try {
    await addPlayerForumReply({
      postId, text, author: persona.nickname, ip: persona.ip,
      floorId: detailState.replyTargetFloorId, replyTo: detailState.replyTargetAuthor,
    });
    $inp.val('')[0]?.dispatchEvent?.(new Event('input', { bubbles: true }));
    resizeForumReplyInput();
    clearReplyTarget();
    fxCloseEmojiPanel(false);
    renderForumDetail(false);
    syncMomentsToWorldbookIfNeeded().catch(() => {});
    if (typeof onToast === 'function') onToast('回复已发出');
    else showToast('回复已发出', { type: 'success' });
    if (getForumConfig().auto_reply_player) {
      await requestForumPostReplies(postId, { mode: 'thread_continue', force: true });
      renderForumDetail(false);
    }
  } catch (err) {
    showToast(err?.message || '回复发送失败', { type: 'warning' });
  }
}

export async function handleForumDetailAction(act, el, e, { onRefreshFeed, onToast }) {
  const p$ = getJQ();
  if (!p$) return false;

  if (act === 'like-floor' || act === 'like-sub') {
    e.stopPropagation();
    const flId = p$(el).attr('data-floor');
    const subId = act === 'like-sub' ? p$(el).attr('data-sub') : '';
    if (!detailState.postId || !flId || (act === 'like-sub' && !subId)) return true;
    await toggleForumLike({ postId: detailState.postId, floorId: flId, subId });
    renderForumDetail(false);
    return true;
  }
  if (act === 'delete-floor' || act === 'delete-sub') {
    e.stopPropagation();
    const flId = p$(el).attr('data-floor');
    const subId = act === 'delete-sub' ? p$(el).attr('data-sub') : '';
    const msg = act === 'delete-sub' ? '确定删除这条楼中楼回复吗？' : '确定删除这一楼层吗？';
    if (!detailState.postId || !flId || (act === 'delete-sub' && !subId)) return true;
    const confirmed = await confirmDialog({
      title: act === 'delete-sub' ? '删除回复' : '删除楼层',
      message: msg,
      confirmText: '删除',
      danger: true,
    });
    if (!confirmed) return true;
    await deleteForumReply(detailState.postId, flId, subId);
    syncMomentsToWorldbookIfNeeded().catch(() => {});
    renderForumDetail(false);
    onRefreshFeed?.();
    return true;
  }
  if (act === 'toggle-only-op') {
    detailState.onlyOp = !detailState.onlyOp;
    renderForumDetail(false);
    return true;
  }
  if (act === 'reply-floor' || act === 'reply-sub') {
    e.stopPropagation();
    const floorId = p$(el).attr('data-floor') || '';
    const subId = p$(el).attr('data-sub') || '';
    const nextKey = act === 'reply-sub' ? `sub:${floorId}:${subId}` : `floor:${floorId}`;
    if (detailState.replyTargetKey === nextKey) clearReplyTarget();
    else {
      detailState.replyTargetFloorId = floorId;
      detailState.replyTargetAuthor = p$(el).attr('data-target') || '';
      detailState.replyTargetKey = nextKey;
    }
    syncReplyTargetUI();
    if (detailState.replyTargetAuthor) p$('#fx-frm-reply-input').trigger('focus');
    return true;
  }
  if (act === 'focus-reply' || act === 'clear-reply-target') {
    clearReplyTarget();
    syncReplyTargetUI();
    if (act === 'focus-reply') p$('#fx-frm-reply-input').trigger('focus');
    return true;
  }
  if (act === 'open-emoji') {
    e.stopPropagation();
    openForumEmojiPicker(p$('#fx-frm-reply-input')[0], el);
    return true;
  }
  if (act === 'submit-reply') {
    await submitDetailReply({ onToast });
    return true;
  }
  if (act === 'check-replies') {
    const pid = p$(el).attr('data-id') || detailState.postId;
    if (!pid) return true;
    const post = getForumStore().posts.find((x) => x.id === pid);
    const mode = post?.isPlayer && !post.replies?.length ? 'post_replies' : 'thread_continue';
    const res = await requestForumPostReplies(pid, { mode, force: true });
    if (res?.queued) renderForumDetail(false);
    return true;
  }
  return false;
}
