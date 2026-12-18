/**
 * @file chat-share-modal.js
 * @description 「论坛帖子 / 好友动态」一键转发至私聊/群聊选择器弹窗与点击卡片跳回原帖逻辑
 */

import { DisposableStore, asElement, escHtml } from '../../../shared/utils/dom.js';
import { getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { FORUM_CHANNEL_MAP } from '../data/forum-config.js';
import { getCharRegions } from '../data/char-regions.js';
import { getHostDoc, getJQ, getPlayerName } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import { getFeixunGroups } from '../core/storage-config.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-system.js';
import { getCurrentPlotWeight, getDisplayName, fxResolveAvatar, fxWashEmojiTags } from '../core/time-quote.js';
import { MOMENTS_PLAYER_TOKEN, getMomentsStore } from '../core/moments-store.js';
import { getUnlockedMomentFriends, resolveMomentActorName } from '../core/moments-planner.js';
import { getForumStore } from '../core/forum-store.js';
import { ensureMomentsPageForIndex, getOrderedMomentsPosts } from '../core/feed-time-pager.js';
import { normalizeShareMeta } from '../core/chat-share-format.js';
import { openModal, closeModal } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { renderCharPicker, bindCharPickerSearch } from './kit/list-widgets.js';
import { bindAvatarFallback } from './kit/avatar-media.js';
import { commitShareAttachment } from './chat-composer-ui.js';
import { getDetailPostId } from './forum-detail-ui.js';
import { doOpenPostDetail } from './forum-tab-ui.js';

export function buildMomentSharePayload(post) {
  if (!post) return null;
  const authorName = post.author === MOMENTS_PLAYER_TOKEN
    ? (getPlayerName() || '漂泊者')
    : resolveMomentActorName(post.author);
  const rawBody = fxWashEmojiTags(post.text || '').trim()
    || (post.imageCaption ? `[配图] ${post.imageCaption}` : post.scene ? `[随手拍] ${post.scene}` : '分享了一条动态');
  return normalizeShareMeta({
    kind: 'moment',
    targetId: post.id,
    sourceLabel: '好友动态',
    authorName,
    title: '',
    snippet: rawBody,
  });
}

export function buildForumSharePayload(post) {
  if (!post) return null;
  const ch = FORUM_CHANNEL_MAP[post.forum];
  const rawBody = fxWashEmojiTags(post.text || '').trim()
    || (post.imageCaption ? `[配图] ${post.imageCaption}` : post.scene ? `[配图] ${post.scene}` : '');
  return normalizeShareMeta({
    kind: 'forum',
    targetId: post.id,
    sourceLabel: ch?.name || '索拉论坛',
    authorName: post.author || '匿名共鸣者',
    title: post.title || '无标题帖子',
    snippet: rawBody,
    hiddenAuthorRoleKey: post.authorRoleKey || '',
  });
}

function buildShareTargetPickerItems() {
  const pw = getCurrentPlotWeight();
  const groups = getFeixunGroups() || {};
  const groupItems = Object.entries(groups)
    .filter(([, g]) => g && Array.isArray(g.members) && g.members.length > 0)
    .map(([gk, g]) => ({
      key: gk,
      name: g.name || '群聊',
      avatar: g.avatar || getDefaultAvatarBase64(),
      subText: `群聊 · ${g.members.length} 人`,
      searchText: `${g.name || ''} 群聊`,
    }));

  const friendItems = getUnlockedMomentFriends().map((k) => {
    const rawAv = fxResolveAvatar(k) || '';
    const regs = getCharRegions(k, pw);
    return {
      key: k,
      name: getDisplayName(k),
      avatar: rawAv ? fxResolveEmojiRenderSrc(rawAv) : '',
      subText: regs.slice(0, 2).join(' · ') || '好友',
      searchText: `${k} ${regs.join(' ')}`,
    };
  });

  return [...groupItems, ...friendItems];
}

export function openShareToChatModal(rawPayload, chatOpts = {}) {
  const sharePayload = normalizeShareMeta(rawPayload);
  if (!sharePayload) return;
  const items = buildShareTargetPickerItems();
  if (!items.length) {
    showToast('当前暂无可转发的已解锁好友或群聊', { type: 'info' });
    return;
  }

  const previewLine = sharePayload.kind === 'forum'
    ? `[${sharePayload.sourceLabel}] 《${sharePayload.title}》`
    : `[好友动态] ${sharePayload.authorName}：${sharePayload.snippet || '分享了一条动态'}`;

  const modalId = 'fx-share-target-modal';
  const modalStore = new DisposableStore();
  const bodyHtml =
    `<div class="fx-set-sec">` +
      `<div class="fx-set-cap" style="margin-top:0;">${escHtml(previewLine)}</div>` +
      `<div class="fx-set-card fx-mom-acl-picker-wrap">` +
        renderCharPicker({
          items, mode: 'single', itemAction: 'pick-share-target',
          searchId: 'fx-share-search', clearId: 'fx-share-clear', listId: 'fx-share-list',
          searchPlaceholder: '搜索好友或群聊...', emptyText: '未找到匹配的好友或群聊',
        }) +
      `</div>` +
    `</div>`;

  const modal = openModal({
    id: modalId,
    title: sharePayload.kind === 'forum' ? '转发帖子到飞讯' : '转发动态到飞讯',
    bodyHtml,
    disposables: modalStore,
  });
  if (!modal?.el) { modalStore.dispose(); return; }

  bindAvatarFallback(modal.el, { disposables: modalStore });
  bindCharPickerSearch({ rootEl: modal.el, emptyText: '未找到匹配的好友或群聊', disposables: modalStore });

  modalStore.listen(modal.el, 'click', async (ev) => {
    const pickBtn = asElement(ev.target)?.closest?.('[data-action="pick-share-target"]');
    if (!pickBtn) return;
    const targetKey = String(pickBtn.getAttribute('data-char-key') || '').trim();
    closeModal(modalId, { remove: true });
    if (!targetKey) return;
    await uiHooks.openTerminalToChat(targetKey, { ...chatOpts, preserveDraft: true });
    commitShareAttachment(sharePayload);
    try { getJQ()?.('#fx-input')[0]?.focus?.(); } catch { /* ignore */ }
  });
}

export async function jumpToSharedTarget(shareMeta) {
  const kind = shareMeta?.kind;
  const targetId = String(shareMeta?.targetId || '').trim();
  if (kind === 'forum') {
    const post = targetId ? getForumStore().posts.find((p) => p && p.id === targetId) : null;
    if (!post) {
      showToast(targetId ? '原帖子已被删除' : '历史记录无法定位原帖', { type: 'info' });
      return;
    }
    uiState.chatReturnTarget = null;
    uiState.currentChatChar = null;
    await uiHooks.openForumSubView?.({ detailPostId: post.id, push: true });
    if (getDetailPostId() !== post.id) {
      doOpenPostDetail(post.id, false);
    }
    return;
  }
  if (kind === 'moment') {
    const orderedPosts = getOrderedMomentsPosts(getMomentsStore().posts || []);
    const idx = targetId ? orderedPosts.findIndex((p) => p && p.id === targetId) : -1;
    if (idx < 0) {
      showToast(targetId ? '原动态已被删除' : '历史记录无法定位原动态', { type: 'info' });
      return;
    }
    uiState.chatReturnTarget = null;
    uiState.currentChatChar = null;
    await uiHooks.openMomentsSubView?.({ targetPostId: targetId, push: true });
    ensureMomentsPageForIndex(idx);
    const doc = getHostDoc();
    let cardEl = doc?.querySelector?.(`#fx-mom-stream .fx-mom-card[data-post-id="${targetId}"]`);
    if (!cardEl) {
      uiHooks.renderMomentsView?.();
      cardEl = doc?.querySelector?.(`#fx-mom-stream .fx-mom-card[data-post-id="${targetId}"]`);
    }
    if (cardEl) {
      try { cardEl.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch { /* ignore */ }
      cardEl.classList?.remove?.('is-flash');
      void cardEl.offsetWidth;
      cardEl.classList?.add?.('is-flash');
    }
  }
}
