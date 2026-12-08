/**
 * @file chat-view-render.js
 * @description 飞讯聊天消息区纯 HTML 模板、时间悬浮与富文本表情渲染助手
 */

import { asElement, escHtml } from '../../../shared/utils/dom.js';
import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { sharedQueue, uiState } from '../core/state.js';
import { fxOrigEmojiUrls, fxMatchEmojiKey } from '../core/image-cache.js';
import {
  getCurrentGameTime,
  fxParseGameTime,
  fxFormatShortGameTime,
  fxShouldShowTimeDivider,
  fxWashEmojiTags,
  getDisplayName,
  fxResolveAvatar,
} from '../core/time-quote.js';
import { fxGetFavoriteEmojis, fxResolveEmojiRenderSrc } from '../core/emoji-system.js';
import { isProactiveErrorMsg, buildProactiveRerollBarHtml } from '../core/proactive-reroll.js';
import { renderRichTextWithEmojis } from './kit/avatar-media.js';
import {
  resolveChatPhotoMeta,
  resolveChatLocationMeta,
  resolveChatTransferMeta,
  resolveChatRedPacketMeta,
  buildChatPhotoCardHtml,
  buildChatLocationCardHtml,
  buildChatTransferCardHtml,
  buildChatRedPacketCardHtml,
  formatChatMediaSummary,
} from './chat-media-render.js';

export function buildTypingRowHtml(charKey, animateLast) {
  if (!sharedQueue.isQueueRunning || sharedQueue.generationQueue.length === 0) return '';
  const activeTask = sharedQueue.generationQueue[0];
  if (!activeTask || activeTask._cancelled || activeTask.charKey !== charKey) return '';
  if (!['private', 'proactive', 'group', 'poke'].includes(activeTask.type)) return '';
  let tName = '';
  let tAvatar = getDefaultAvatarBase64();
  if (activeTask.type === 'private' || activeTask.type === 'proactive') {
    tName = getDisplayName(charKey);
    tAvatar = fxResolveAvatar(charKey) || getDefaultAvatarBase64();
  } else if (activeTask.type === 'group') {
    tName = activeTask.payload.currentSpeaker;
    tAvatar = fxResolveAvatar(tName) || getDefaultAvatarBase64();
  } else if (activeTask.type === 'poke') {
    tName = activeTask.payload.targetName;
    tAvatar = fxResolveAvatar(tName) || getDefaultAvatarBase64();
  }
  if (!tName) return '';
  const anim = animateLast ? 'fx-anim-fade-up-delayed' : 'fx-anim-fade-up';
  return (
    `<div class="fx-msg-row other fx-typing-row ${anim}">` +
      `<img src="${escHtml(tAvatar)}" class="fx-msg-avatar" alt="">` +
      `<div class="fx-msg-wrapper other">` +
        `<div class="fx-msg-sender"><span>${escHtml(getDisplayName(tName))}</span></div>` +
        `<div class="fx-msg-bubble fx-typing-bubble"><div class="fx-typing-indicator"><div class="fx-dot"></div><div class="fx-dot"></div><div class="fx-dot"></div></div></div>` +
      `</div>` +
    `</div>`
  );
}

export function buildChatTextWithEmojisHtml(rawContent, { isMine, isStandaloneEmoji, favEmojiSet }) {
  return renderRichTextWithEmojis(rawContent, {
    resolveEmoji: (rawName) => {
      const matchedKey = fxMatchEmojiKey(rawName);
      if (!matchedKey) return null;
      const origUrl = fxOrigEmojiUrls[matchedKey] || FEIXUN_DB.emojis[matchedKey];
      return { key: matchedKey, src: fxResolveEmojiRenderSrc(origUrl), origSrc: origUrl };
    },
    renderEmoji: (resolved) => {
      const escKey = escHtml(resolved.key);
      const imgHtml = `<img src="${escHtml(resolved.src)}" data-orig-src="${escHtml(resolved.origSrc)}" class="feixun-emoji" data-mom-emoji-name="${escKey}" alt="${escKey}">`;
      const isFav = favEmojiSet.has(resolved.key);
      const favBtnHtml = `<button type="button" class="fx-emoji-fav-btn${isFav ? ' is-fav' : ''}" data-emoji-key="${escKey}" title="${isFav ? '取消收藏' : '加入收藏'}" aria-label="收藏表情"><i class="${isFav ? 'fa-solid' : 'fa-regular'} fa-star"></i></button>`;
      return isStandaloneEmoji
        ? `<span class="fx-emoji-msg-unit ${isMine ? 'mine' : 'other'}"><span class="fx-emoji-img-box">${imgHtml}${favBtnHtml}<span class="fx-emoji-hover-tip">${escKey}</span></span></span>`
        : `<span class="fx-emoji-inline-unit ${isMine ? 'mine' : 'other'}">${imgHtml}</span>`;
    },
  });
}

function buildChatMsgRowHtml({
  msg, index, totalCount, charKey, isGroup, userName, userAvatar, bm, lastUserIndex, fxHiddenFromIdx, isTimeValid, favEmojiSet, animClass,
}) {
  if (msg.type === 'poke') {
    const pSel = bm && uiState.batchSelected.has(msg.msgId);
    const pHiddenIcon = index < fxHiddenFromIdx ? '<i class="fa-solid fa-eye-slash fx-msg-hidden-tag" title="原文已隐藏：超出「保留最新的X条原文」范围，不会进入AI上下文"></i>' : '';
    const tail = bm
      ? `<div class="fx-batch-row-mask" data-msgid="${escHtml(msg.msgId)}"></div>`
      : `<i class="fa-solid fa-trash-can fx-poke-delete" data-action="delete-msg" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}" title="删除该记录"></i>`;
    return `<div class="fx-msg-poke-wrapper ${animClass}${pSel ? ' fx-batch-selected' : ''}" data-row-msgid="${escHtml(msg.msgId)}"${bm ? ` data-msgid="${escHtml(msg.msgId)}"` : ''}>${bm ? '<span class="fx-batch-check"></span>' : ''}<span>${escHtml(msg.content)}${pHiddenIcon}</span>${tail}</div>`;
  }

  const isMine = msg.isUser;
  const displaySender = escHtml(isMine ? userName : getDisplayName(msg.senderName));
  const rawContent = String(msg.content || '').replace(/<\/?emoji>/g, '').trim();
  const photoMeta = resolveChatPhotoMeta(msg);
  const locMeta = photoMeta ? null : resolveChatLocationMeta(msg);
  const txMeta = photoMeta || locMeta ? null : resolveChatTransferMeta(msg);
  const rpMeta = photoMeta || locMeta || txMeta ? null : resolveChatRedPacketMeta(msg);
  const isMediaCard = Boolean(photoMeta || locMeta || txMeta || rpMeta);
  const isStandaloneEmoji = !isMediaCard && /^(\[表情[：:].*?\])+$/.test(rawContent);
  const isErrorMsg = isProactiveErrorMsg(msg);
  const bubbleClass = isMediaCard
    ? 'fx-msg-bubble fx-msg-bubble-media'
    : isStandaloneEmoji
      ? 'fx-msg-bubble fx-msg-bubble-transparent'
      : isErrorMsg
        ? 'fx-msg-bubble fx-msg-bubble-error'
        : 'fx-msg-bubble';

  let displayContent = '';
  if (photoMeta) displayContent = buildChatPhotoCardHtml(photoMeta, msg.msgId);
  else if (locMeta) displayContent = buildChatLocationCardHtml(locMeta);
  else if (txMeta) displayContent = buildChatTransferCardHtml(txMeta, msg.msgId);
  else if (rpMeta) displayContent = buildChatRedPacketCardHtml(rpMeta, msg.msgId);
  else displayContent = buildChatTextWithEmojisHtml(rawContent, { isMine, isStandaloneEmoji, favEmojiSet });

  const targetAvatar = isGroup ? fxResolveAvatar(msg.senderName) : fxResolveAvatar(charKey);
  const avatarHtml = isMine
    ? userAvatar ? `<img src="${escHtml(userAvatar)}" class="fx-msg-avatar fx-msg-avatar-mine" alt="">` : ''
    : `<img src="${escHtml(targetAvatar || getDefaultAvatarBase64())}" class="fx-msg-avatar" title="单击查看资料 · 双击戳一戳" data-sender="${escHtml(msg.senderName)}" alt="">`;

  const isPayMsg = msg.type === 'transfer' || msg.type === 'redpacket';
  const editBtnHtml = !bm && index === lastUserIndex ? `<i class="fa-solid fa-rotate-right fx-msg-edit" data-action="edit-msg" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}" title="${isPayMsg ? '撤回并退回贝币' : '撤回并重新编辑'}"></i>` : '';
  const replyBtnHtml = !bm && !isErrorMsg ? `<i class="fa-solid fa-quote-left fx-msg-reply" data-action="reply-msg" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}" title="引用此消息"></i>` : '';
  const delBtnHtml = `<i class="fa-solid fa-trash-can fx-msg-delete" data-action="delete-msg" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}" title="删除该记录"></i>`;
  const hiddenIcon = index < fxHiddenFromIdx ? '<i class="fa-solid fa-eye-slash fx-msg-hidden-tag" title="原文已隐藏：超出「保留最新的X条原文」范围，不会进入AI上下文"></i>' : '';
  const fixIcon = !isTimeValid ? ` <i class="fa-solid fa-triangle-exclamation fx-time-fix" title="时间格式异常，点击修复" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}"></i>` : '';
  const timeHtml = `<span class="fx-msg-time${isTimeValid ? ' fx-time-hover-only' : ''}" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}">${escHtml(msg.gameTime || '未知时间')}${hiddenIcon}${fixIcon}</span>`;
  const headerHtml = `<div class="fx-msg-sender ${isMine ? 'mine' : ''}">${isMine ? timeHtml : ''}${!bm && isMine ? `<div class="fx-msg-actions">${replyBtnHtml} ${delBtnHtml} ${editBtnHtml}</div>` : ''}<span>${displaySender}</span>${!bm && !isMine ? `<div class="fx-msg-actions">${replyBtnHtml} ${editBtnHtml} ${delBtnHtml}</div>` : ''}${!isMine ? timeHtml : ''}</div>`;

  const washedQuote = msg.replyTo && msg.replyTo.content ? fxWashEmojiTags(msg.replyTo.content) : '';
  const quoteDisplay = washedQuote ? (formatChatMediaSummary(washedQuote) || washedQuote) : '';
  const quoteHtml = quoteDisplay ? `<div class="fx-msg-quote" data-char="${escHtml(charKey)}" data-target-msgid="${escHtml(msg.replyTo.msgId || '')}" title="点击定位原消息"><span class="fx-msg-quote-sender">${escHtml(getDisplayName(msg.replyTo.senderName || '未知'))}:</span>${escHtml(quoteDisplay)}</div>` : '';
  const isSel = bm && uiState.batchSelected.has(msg.msgId);

  return (
    `<div class="fx-msg-row ${isMine ? 'mine' : 'other'} ${animClass}${isSel ? ' fx-batch-selected' : ''}" data-row-msgid="${escHtml(msg.msgId)}"${bm ? ` data-msgid="${escHtml(msg.msgId)}"` : ''}>` +
      `${bm ? '<span class="fx-batch-check"></span>' : ''}${avatarHtml}` +
      `<div class="fx-msg-wrapper ${isMine ? 'mine' : 'other'}">${headerHtml}<div class="${bubbleClass}">${displayContent}</div>${quoteHtml}${buildProactiveRerollBarHtml(bm, isGroup, index, totalCount, charKey, msg, isErrorMsg)}</div>` +
      `${bm ? `<div class="fx-batch-row-mask" data-msgid="${escHtml(msg.msgId)}"></div>` : ''}` +
    `</div>`
  );
}

export function buildChatAreaHtml({ charKey, logs, startIdx, animateLast, animateCount, bm, fxHiddenFromIdx, userName, userAvatar, isGroup }) {
  const chunks = [];
  if (logs.length === 0) {
    chunks.push(`<div class="fx-chat-empty-tip">${isGroup ? '群聊创建成功，开始聊天吧！' : '我们已经是好友了，快来打个招呼吧！'}</div>`);
  }
  let lastUserIndex = -1;
  for (let i = logs.length - 1; i >= 0; i--) {
    if (logs[i].isUser && logs[i].type !== 'poke') { lastUserIndex = i; break; }
  }
  const safeAnimateCount = Math.max(1, parseInt(String(animateCount), 10) || 1);
  const animateFromIndex = animateLast ? Math.max(startIdx, logs.length - safeAnimateCount) : -1;
  if (startIdx > 0) {
    chunks.push('<div class="fx-load-more" id="fx-load-more"><i class="fa-solid fa-chevron-up"></i> 上拉加载更多</div>');
  }
  const nowGameParsed = fxParseGameTime(getCurrentGameTime());
  const favEmojiSet = new Set(fxGetFavoriteEmojis());
  let lastValidTimeParsed = null;
  let lastShownDividerParsed = null;
  let msgsSinceLastDivider = 0;

  for (let i = startIdx; i < logs.length; i++) {
    const msg = logs[i];
    const animClass = animateFromIndex >= 0 && i >= animateFromIndex ? 'fx-anim-fade-up' : '';
    const curTimeParsed = fxParseGameTime(msg.gameTime);
    const isTimeValid = Boolean(curTimeParsed);
    if (isTimeValid && fxShouldShowTimeDivider(lastShownDividerParsed, lastValidTimeParsed, curTimeParsed, msgsSinceLastDivider)) {
      const shortTime = fxFormatShortGameTime(curTimeParsed, nowGameParsed);
      chunks.push(`<div class="fx-time-divider"><span class="fx-time-divider-pill" data-short="${escHtml(shortTime)}" data-full="${escHtml(curTimeParsed.raw)}" data-expanded="0" title="点击切换完整时间">${escHtml(shortTime)}</span></div>`);
      lastShownDividerParsed = curTimeParsed;
      msgsSinceLastDivider = 0;
    }
    if (isTimeValid) lastValidTimeParsed = curTimeParsed;
    msgsSinceLastDivider++;
    chunks.push(buildChatMsgRowHtml({
      msg, index: i, totalCount: logs.length, charKey, isGroup, userName, userAvatar, bm, lastUserIndex, fxHiddenFromIdx, isTimeValid, favEmojiSet, animClass,
    }));
  }
  const typingHtml = buildTypingRowHtml(charKey, animateLast);
  if (typingHtml) chunks.push(typingHtml);
  return chunks.join('');
}

export function clearTimeHideTimers(p$, activeTimeHideTimers) {
  for (const tid of activeTimeHideTimers) clearTimeout(tid);
  activeTimeHideTimers.clear();
  if (p$) p$('#fx-chat-area .fx-msg-row').each(function () { this._fxTimeHideTimer = null; });
}

export function bindChatHoverReveal(areaEl, p$, disposables, activeTimeHideTimers) {
  disposables.listen(areaEl, 'mouseover', (e) => {
    if (uiState.batchMode) return;
    const row = asElement(e.target)?.closest('.fx-msg-row');
    const rel = asElement(e.relatedTarget);
    if (!row || (rel && row.contains(rel))) return;
    p$('#fx-chat-area .fx-msg-row.fx-time-revealed').each(function () {
      if (this !== row) {
        if (this._fxTimeHideTimer) { clearTimeout(this._fxTimeHideTimer); activeTimeHideTimers.delete(this._fxTimeHideTimer); this._fxTimeHideTimer = null; }
        p$(this).removeClass('fx-time-revealed');
      }
    });
    if (row._fxTimeHideTimer) { clearTimeout(row._fxTimeHideTimer); activeTimeHideTimers.delete(row._fxTimeHideTimer); row._fxTimeHideTimer = null; }
    p$(row).addClass('fx-time-revealed');
  });

  disposables.listen(areaEl, 'mouseout', (e) => {
    const row = asElement(e.target)?.closest('.fx-msg-row');
    const rel = asElement(e.relatedTarget);
    if (!row || (rel && row.contains(rel))) return;
    if (row._fxTimeHideTimer) { clearTimeout(row._fxTimeHideTimer); activeTimeHideTimers.delete(row._fxTimeHideTimer); }
    const tid = setTimeout(() => { activeTimeHideTimers.delete(tid); row._fxTimeHideTimer = null; p$(row).removeClass('fx-time-revealed'); }, 120);
    row._fxTimeHideTimer = tid;
    activeTimeHideTimers.add(tid);
  });
}

export function bindChatAreaScroll(areaEl, p$, disposables, scrollPagState, onNeedMore, onBottomState) {
  disposables.listen(areaEl, 'scroll', () => {
    if (areaEl.scrollTop < 50 && scrollPagState.startIdx > 0 && !scrollPagState.loading && scrollPagState.charKey) {
      scrollPagState.loading = true;
      const targetChar = scrollPagState.charKey;
      p$('#fx-load-more').html('<i class="fa-solid fa-spinner fa-spin"></i>');
      const prevHeight = areaEl.scrollHeight;
      scrollPagState.timer = setTimeout(() => {
        scrollPagState.timer = null;
        onNeedMore(targetChar, prevHeight);
        scrollPagState.loading = false;
      }, 100);
    }
    const distFromBottom = areaEl.scrollHeight - areaEl.scrollTop - areaEl.clientHeight;
    onBottomState(distFromBottom <= 100);
    p$('#fx-scroll-bottom-btn').toggleClass('is-show', distFromBottom > 200);
  }, { passive: true });
}
