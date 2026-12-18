/**
 * @file forum-guess-ui.js
 * @description 索拉论坛「乱入角色马甲竞猜」弹窗（基于 dialog / list-widgets / avatar-media）、呼吸问号与揭示胶囊
 */

import { escHtml, DisposableStore, asElement } from '../../../shared/utils/dom.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { getCharRegions } from '../data/char-regions.js';
import { getJQ } from '../core/host-env.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-system.js';
import { getDisplayName, getCurrentPlotWeight } from '../core/time-quote.js';
import { getUnlockedMomentFriends } from '../core/moments-planner.js';
import {
  getForumStore, makeForumMaskKey, getForumGameDayKey, revealForumMask, recordForumGuessFail,
} from '../core/forum-store.js';
import { openModal, closeModal } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { renderCharPicker, bindCharPickerSearch } from './kit/list-widgets.js';
import { hashAvatarColor, bindAvatarFallback } from './kit/avatar-media.js';
import { openCharTagsModal } from './char-tags-modal.js';
import { bindEmojiImgEvents } from './emoji-mgr-ui.js';

let activeGuessCtx = null;

export function buildForumMaskParts({
  postId, author, authorRoleKey, clueText = '', isSub = false,
  unlockedSet, revealedMasks = {}, guessCooldowns = {}, todayKey = '',
}) {
  const safeAuthor = String(author || '匿');
  const maskKey = makeForumMaskKey(postId, safeAuthor);
  const revealedRole = revealedMasks[maskKey] || '';
  const canGuess = !revealedRole && Boolean(authorRoleKey) && unlockedSet?.has(authorRoleKey);
  const isCooldown = canGuess && guessCooldowns[maskKey] === todayKey;

  const avCls = isSub ? 'fx-frm-sub-av' : 'fx-frm-anon-av';
  const wrapCls = isSub ? 'fx-frm-av-wrap is-sub' : 'fx-frm-av-wrap';

  let qHtml = '';
  if (canGuess) {
    const title = isCooldown ? '今天已猜过一次，明天再来试试' : '语气有点眼熟？点此猜猜是谁';
    qHtml =
      `<button type="button" class="fx-frm-guess-q${isCooldown ? ' is-cooldown' : ''}" ` +
        `data-frm-action="guess-mask" data-post-id="${escHtml(postId)}" data-author="${escHtml(safeAuthor)}" ` +
        `data-role-key="${escHtml(authorRoleKey)}" data-clue="${escHtml(String(clueText || '').slice(0, 60))}" ` +
        `title="${title}">?</button>`;
  }

  const avatarHtml =
    `<span class="${wrapCls}">` +
      `<span class="${avCls}" style="background:${hashAvatarColor(safeAuthor)}">${escHtml(safeAuthor.slice(0, 1))}</span>` +
      qHtml +
    `</span>`;

  let revealChipHtml = '';
  if (revealedRole) {
    const disp = getDisplayName(revealedRole);
    const rawAv = FEIXUN_DB.characters?.[revealedRole]?.avatar || '';
    const imgHtml = rawAv
      ? `<img src="${escHtml(fxResolveEmojiRenderSrc(rawAv))}" data-orig-src="${escHtml(rawAv)}" loading="lazy" decoding="async" alt="${escHtml(disp)}">`
      : `<span class="fx-frm-reveal-fallback">${escHtml(disp.slice(0, 1))}</span>`;
    revealChipHtml =
      `<button type="button" class="fx-frm-reveal-chip" data-frm-action="open-revealed-chat" ` +
        `data-role-key="${escHtml(revealedRole)}" title="查看 ${escHtml(disp)} 的资料">` +
        `${imgHtml}<span>${escHtml(disp)}</span>` +
      `</button>`;
  }

  return { avatarHtml, revealChipHtml };
}

function buildGuessPickerHtml() {
  const pw = getCurrentPlotWeight();
  const friends = getUnlockedMomentFriends({ genderFilter: 'all' });
  const items = friends.map((k) => {
    const disp = getDisplayName(k);
    const rawAv = FEIXUN_DB.characters?.[k]?.avatar || '';
    const regs = getCharRegions(k, pw);
    return {
      key: k,
      name: disp,
      avatar: rawAv ? fxResolveEmojiRenderSrc(rawAv) : '',
      subText: regs.slice(0, 2).join(' · ') || '索拉里斯',
      searchText: `${k} ${regs.join(' ')}`,
    };
  });
  return renderCharPicker({
    items,
    mode: 'single',
    itemAction: 'pick-guess-char',
    searchId: 'fx-frm-guess-search',
    clearId: 'fx-frm-guess-search-clear',
    listId: 'fx-frm-guess-list',
    searchPlaceholder: '搜索好友姓名或地区...',
    emptyText: '没有匹配的好友',
  });
}

export function openForumGuessModal({ postId, author, roleKey, clueText = '', onUpdated = null }) {
  if (!postId || !author || !roleKey) return;
  const store = getForumStore();
  const maskKey = makeForumMaskKey(postId, author);
  if (store.revealedMasks?.[maskKey]) return;

  const todayKey = getForumGameDayKey();
  if (store.guessCooldowns?.[maskKey] === todayKey) {
    showToast('今天已经猜过一次了，明天再来试试吧', { type: 'info' });
    return;
  }

  activeGuessCtx = { postId, author, roleKey, onUpdated };
  const clue = clueText ? `「${author}」：${clueText}` : `匿名马甲「${author}」`;
  const bodyHtml =
    `<div class="fx-set-sec">` +
      `<div class="fx-set-cap" style="margin-top:0;">${escHtml(clue)}</div>` +
      `<div class="fx-set-card" style="padding:8px 8px 6px;">${buildGuessPickerHtml()}</div>` +
    `</div>`;

  const modalStore = new DisposableStore();
  const modal = openModal({
    id: 'fx-frm-guess-modal',
    title: '猜猜这是谁的马甲',
    bodyHtml,
    disposables: modalStore,
    onClose: () => { activeGuessCtx = null; },
  });
  if (!modal?.el) { modalStore.dispose(); return; }

  modal.el.querySelectorAll('img[data-orig-src]').forEach((img) => bindEmojiImgEvents(img));
  bindAvatarFallback(modal.el, { disposables: modalStore });
  bindCharPickerSearch({ rootEl: modal.el, emptyText: '没有匹配的好友', disposables: modalStore });

  modalStore.listen(modal.el, 'click', async (ev) => {
    const pickBtn = asElement(ev.target)?.closest?.('[data-action="pick-guess-char"]');
    if (!pickBtn || !activeGuessCtx) return;
    const pickedKey = String(pickBtn.getAttribute('data-char-key') || '');
    const ctx = activeGuessCtx;
    activeGuessCtx = null;
    closeModal('fx-frm-guess-modal', { remove: true });
    if (!pickedKey) return;

    if (pickedKey === ctx.roleKey) {
      await revealForumMask(ctx.postId, ctx.author, ctx.roleKey);
      showToast(`猜对了！这位匿名网友正是 ${getDisplayName(ctx.roleKey)}`, { type: 'success' });
    } else {
      await recordForumGuessFail(ctx.postId, ctx.author);
      showToast('好像不是这位，今天已猜过一次，明天再来试试吧', { type: 'warning' });
    }
    ctx.onUpdated?.();
  });
}

export function bindForumGuessEvents() {
  // 动态标准弹窗在每次打开时按需挂载与销毁，无需静态预绑定
}

export async function handleForumGuessAction(act, el, e, { getDetailPostId, onUpdated }) {
  const p$ = getJQ();
  if (!p$) return false;
  if (act === 'guess-mask') {
    e.stopPropagation();
    openForumGuessModal({
      postId: p$(el).attr('data-post-id'),
      author: p$(el).attr('data-author'),
      roleKey: p$(el).attr('data-role-key'),
      clueText: p$(el).attr('data-clue') || '',
      onUpdated,
    });
    return true;
  }
  if (act === 'open-revealed-chat') {
    e.stopPropagation();
    const roleKey = p$(el).attr('data-role-key');
    if (!roleKey) return true;
    openCharTagsModal(roleKey, {
      chatOpts: {
        returnToForum: true,
        forumListScrollTop: (p$('#fx-frm-sheet')[0]?.scrollTop || p$('#fx-frm-scroll')[0]?.scrollTop || 0),
        forumDetailPostId: typeof getDetailPostId === 'function' ? getDetailPostId() : null,
        forumDetailScrollTop: p$('#fx-frm-detail-scroll')[0]?.scrollTop || 0,
      },
    });
    return true;
  }
  return false;
}
