/**
 * @file forum-guess-ui.js
 * @description 索拉论坛「乱入角色马甲竞猜」标准弹窗（复用 createDynamicModal 与 .fx-member-search-box）、呼吸小问号与身份揭示胶囊渲染
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { getCharRegions } from '../data/char-regions.js';
import { getJQ, notify } from '../core/host-env.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-system.js';
import { getDisplayName, getCurrentPlotWeight } from '../core/time-quote.js';
import { getUnlockedMomentFriends } from '../core/moments-planner.js';
import {
  getForumStore,
  makeForumMaskKey,
  getForumGameDayKey,
  revealForumMask,
  recordForumGuessFail,
} from '../core/forum-store.js';
import { createDynamicModal, closeFxModal } from './kit/overlay.js';
import { openCharTagsModal } from './char-tags-modal.js';
import { bindEmojiImgEvents } from './emoji-mgr-ui.js';

const AV_COLORS = ['#4f81bd', '#c87d46', '#5e9678', '#7d68b8', '#b86277', '#3f8a9c', '#9c7a44'];

function hashColor(name) {
  let h = 0;
  for (const ch of String(name || '匿')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AV_COLORS[h % AV_COLORS.length];
}

let activeGuessCtx = null;

/**
 * 渲染匿名头像（保留原圆头像，符合条件的已加好友乱入者在右下角挂呼吸小问号）
 * 以及猜对后的真实身份揭示胶囊（独立展示在昵称旁，点击跳转飞讯）
 */
export function buildForumMaskParts({
  postId,
  author,
  authorRoleKey,
  clueText = '',
  isSub = false,
  unlockedSet,
  revealedMasks = {},
  guessCooldowns = {},
  todayKey = '',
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
      `<span class="${avCls}" style="background:${hashColor(safeAuthor)}">${escHtml(safeAuthor.slice(0, 1))}</span>` +
      qHtml +
    `</span>`;

  let revealChipHtml = '';
  if (revealedRole) {
    const disp = getDisplayName(revealedRole);
    const rawAv = FEIXUN_DB.characters?.[revealedRole]?.avatar || '';
    const imgHtml = rawAv
      ? `<img src="${escHtml(fxResolveEmojiRenderSrc(rawAv))}" data-orig-src="${escHtml(rawAv)}" alt="${escHtml(disp)}">`
      : `<span class="fx-frm-reveal-fallback">${escHtml(disp.slice(0, 1))}</span>`;
    revealChipHtml =
      `<button type="button" class="fx-frm-reveal-chip" data-frm-action="open-revealed-chat" ` +
        `data-role-key="${escHtml(revealedRole)}" title="查看 ${escHtml(disp)} 的资料">` +
        `${imgHtml}<span>${escHtml(disp)}</span>` +
      `</button>`;
  }

  return { avatarHtml, revealChipHtml };
}

function renderGuessFriendList(query = '') {
  const p$ = getJQ();
  if (!p$) return;
  const $list = p$('#fx-frm-guess-list');
  if (!$list.length) return;
  const q = String(query || '').trim().toLowerCase();
  const pw = getCurrentPlotWeight();
  const friends = getUnlockedMomentFriends({ genderFilter: 'all' });

  const filtered = friends.filter((k) => {
    if (!q) return true;
    const disp = getDisplayName(k).toLowerCase();
    const regs = getCharRegions(k, pw).join(' ').toLowerCase();
    return k.toLowerCase().includes(q) || disp.includes(q) || regs.includes(q);
  });

  if (filtered.length === 0) {
    $list.html('<div class="fx-member-search-empty">没有匹配的好友</div>');
    return;
  }

  const html = filtered.map((k) => {
    const disp = getDisplayName(k);
    const rawAv = FEIXUN_DB.characters?.[k]?.avatar || '';
    const reg = getCharRegions(k, pw).slice(0, 2).join(' · ') || '索拉里斯';
    const avHtml = rawAv
      ? `<img class="fx-frm-guess-av" src="${escHtml(fxResolveEmojiRenderSrc(rawAv))}" data-orig-src="${escHtml(rawAv)}" alt="${escHtml(disp)}">`
      : `<span class="fx-frm-anon-av" style="background:${hashColor(disp)}">${escHtml(disp.slice(0, 1))}</span>`;
    return (
      `<button type="button" class="fx-frm-guess-item" data-guess-pick="${escHtml(k)}">` +
        avHtml +
        `<div class="fx-frm-guess-meta">` +
          `<div class="fx-frm-guess-name">${escHtml(disp)}</div>` +
          `<div class="fx-frm-guess-reg">${escHtml(reg)}</div>` +
        `</div>` +
        `<span class="fx-frm-guess-go">选 TA</span>` +
      `</button>`
    );
  }).join('');

  $list.html(html);
  $list[0].querySelectorAll('img[data-orig-src]').forEach((img) => bindEmojiImgEvents(img));
}

export function openForumGuessModal({ postId, author, roleKey, clueText = '', onUpdated = null }) {
  const p$ = getJQ();
  if (!p$ || !postId || !author || !roleKey) return;
  const store = getForumStore();
  const maskKey = makeForumMaskKey(postId, author);
  if (store.revealedMasks?.[maskKey]) return;

  const todayKey = getForumGameDayKey();
  if (store.guessCooldowns?.[maskKey] === todayKey) {
    notify('info', '今天已经猜过一次了，明天再来试试吧');
    return;
  }

  activeGuessCtx = { postId, author, roleKey, onUpdated };
  const clue = clueText ? `「${author}」：${clueText}` : `匿名马甲「${author}」`;
  const bodyHtml =
    `<div class="fx-set-sec">` +
      `<div class="fx-set-cap" style="margin-top:0;">${escHtml(clue)}</div>` +
      `<div class="fx-set-card" style="padding: 8px 8px 6px;">` +
        `<div class="fx-member-search-box">` +
          `<i class="fa-solid fa-magnifying-glass fx-member-search-ico"></i>` +
          `<input type="text" id="fx-frm-guess-search" class="fx-member-search-input" placeholder="搜索好友姓名或地区...">` +
          `<span class="fx-member-search-clear" id="fx-frm-guess-search-clear" style="display:none;">✕</span>` +
        `</div>` +
        `<div class="fx-set-list fx-frm-guess-list" id="fx-frm-guess-list"></div>` +
      `</div>` +
    `</div>`;

  const $modal = createDynamicModal({
    id: 'fx-frm-guess-modal',
    title: '猜猜这是谁的马甲',
    bodyHtml,
    onClose: () => { activeGuessCtx = null; },
  });
  if (!$modal) return;

  renderGuessFriendList('');

  const $search = $modal.find('#fx-frm-guess-search');
  const $clear = $modal.find('#fx-frm-guess-search-clear');
  $search.on('input', function () {
    const val = String(p$(this).val() || '');
    $clear.css('display', val ? 'inline' : 'none');
    renderGuessFriendList(val);
  });
  $clear.on('click', () => {
    $search.val('').trigger('input').trigger('focus');
  });
  $modal.find('#fx-frm-guess-list').on('click', '[data-guess-pick]', async function () {
    if (!activeGuessCtx) return;
    const pickedKey = String(p$(this).attr('data-guess-pick') || '');
    const ctx = activeGuessCtx;
    activeGuessCtx = null;
    closeFxModal($modal, { remove: true });
    if (!pickedKey) return;

    if (pickedKey === ctx.roleKey) {
      await revealForumMask(ctx.postId, ctx.author, ctx.roleKey);
      notify('success', `猜对了！这位匿名网友正是 ${getDisplayName(ctx.roleKey)}`);
    } else {
      await recordForumGuessFail(ctx.postId, ctx.author);
      notify('warning', '好像不是这位，今天已猜过一次，明天再来试试吧');
    }
    if (typeof ctx.onUpdated === 'function') ctx.onUpdated();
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
        forumListScrollTop: p$('#fx-frm-scroll')[0]?.scrollTop || 0,
        forumDetailPostId: typeof getDetailPostId === 'function' ? getDetailPostId() : null,
        forumDetailScrollTop: p$('#fx-frm-detail-scroll')[0]?.scrollTop || 0,
      },
    });
    return true;
  }
  return false;
}
