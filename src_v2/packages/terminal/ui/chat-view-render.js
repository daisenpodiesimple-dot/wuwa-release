/**
 * @file chat-view-render.js
 * @description 飞讯聊天消息区纯 HTML 模板、时间悬浮与富文本表情渲染助手
 */

import { asElement, escHtml } from '../../../shared/utils/dom.js';
import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { getHostWin } from '../core/host-env.js';
import { sharedQueue, uiState } from '../core/state.js';
import { fxOrigEmojiUrls, fxMatchEmojiKey } from '../core/image-cache.js';
import { getCurrentGameTime, fxParseGameTime, fxFormatShortGameTime, fxShouldShowTimeDivider, fxWashEmojiTags, getDisplayName, fxResolveAvatar } from '../core/time-quote.js';
import { chatMutationAttrs } from './chat-mutation-ui.js';
import { fxGetFavoriteEmojis, fxResolveEmojiRenderSrc } from '../core/emoji-system.js';
import { isProactiveErrorMsg, buildProactiveRerollBarHtml } from '../core/proactive-reroll.js';
import { getMsgBatchKey, isMsgBatchSelected } from '../core/send-delete.js';
import { renderRichTextWithEmojis } from './kit/avatar-media.js';
import {
  resolveChatPhotoMeta, resolveChatLocationMeta, resolveChatShareMeta, resolveChatTransferMeta, resolveChatRedPacketMeta,
  buildChatPhotoCardHtml, buildChatLocationCardHtml, buildChatShareCardHtml, buildChatTransferCardHtml, buildChatRedPacketCardHtml, formatChatMediaSummary,
} from './chat-media-render.js';

let [unreadJumpCount, userScrolledUp, pendingPreserveToken] = [0, false, 0];

function syncScrollBtnPillDom(scrollBtnEl, show) {
  if (!scrollBtnEl?.classList) return;
  const hasUnread = unreadJumpCount > 0;
  let txtEl = scrollBtnEl.querySelector?.('.fx-scroll-unread-txt') || null;
  if (hasUnread && !txtEl && scrollBtnEl.ownerDocument?.createElement) {
    txtEl = scrollBtnEl.ownerDocument.createElement('span');
    txtEl.className = 'fx-scroll-unread-txt';
    txtEl.classList?.add?.('fx-scroll-unread-txt');
    scrollBtnEl.appendChild?.(txtEl);
  }
  if (txtEl) txtEl.textContent = hasUnread ? `${unreadJumpCount} 条新消息` : '';
  scrollBtnEl.classList.toggle('has-unread', hasUnread);
  scrollBtnEl.classList.toggle('is-show', Boolean(show || hasUnread));
}

export function getUnreadJumpCount() { return unreadJumpCount; }
export function setUserScrolledUpFlag(flag) { userScrolledUp = Boolean(flag); if (!userScrolledUp) pendingPreserveToken++; }

export function resetUnreadJumpPill(doc = null) {
  unreadJumpCount = 0; pendingPreserveToken++;
  const btn = (doc || getHostWin()?.document)?.getElementById?.('fx-scroll-bottom-btn');
  if (btn) { btn.classList?.remove?.('has-unread'); const t = btn.querySelector?.('.fx-scroll-unread-txt'); if (t) t.textContent = ''; }
}

export function bumpUnreadJumpPill(areaEl, addedCount = 1, doc = null) {
  const n = Math.max(0, Math.round(Number(addedCount) || 0));
  if (!n) return unreadJumpCount;
  unreadJumpCount += n;
  const btn = (areaEl?.ownerDocument || doc || getHostWin()?.document)?.getElementById?.('fx-scroll-bottom-btn');
  if (btn) syncScrollBtnPillDom(btn, true);
  return unreadJumpCount;
}

export function resolveTypingBubbleTarget(charKey) {
  if (!sharedQueue.isQueueRunning || sharedQueue.generationQueue.length === 0) return null;
  const activeTask = sharedQueue.generationQueue[0];
  if (!activeTask || activeTask._cancelled || activeTask.charKey !== charKey) return null;
  if (!['private', 'proactive', 'group', 'poke'].includes(activeTask.type)) return null;
  const tName = activeTask.type === 'group' ? activeTask.payload.currentSpeaker
    : activeTask.type === 'poke' ? activeTask.payload.targetName : getDisplayName(charKey);
  if (!tName) return null;
  return { activeTask, tName };
}

export function buildTypingRowHtml(charKey, animateLast) {
  const target = resolveTypingBubbleTarget(charKey);
  if (!target) return '';
  const { activeTask, tName } = target;
  const tAvatar = fxResolveAvatar(activeTask.type === 'private' || activeTask.type === 'proactive' ? charKey : tName) || getDefaultAvatarBase64();
  const anim = animateLast ? 'fx-anim-fade-up-delayed' : 'fx-anim-fade-up';
  return `<div class="fx-msg-row other fx-typing-row ${anim}" data-typing-key="${escHtml(charKey)}" data-typing-name="${escHtml(tName)}"><img src="${escHtml(tAvatar)}" class="fx-msg-avatar" loading="lazy" decoding="async" alt=""><div class="fx-msg-wrapper other"><div class="fx-msg-sender"><span>${escHtml(getDisplayName(tName))}</span></div><div class="fx-msg-bubble fx-typing-bubble"><div class="fx-typing-indicator"><div class="fx-dot"></div><div class="fx-dot"></div><div class="fx-dot"></div></div></div></div></div>`;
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
      const imgHtml = `<img src="${escHtml(resolved.src)}" data-orig-src="${escHtml(resolved.origSrc)}" class="feixun-emoji" data-mom-emoji-name="${escKey}" loading="lazy" decoding="async" alt="${escKey}">`;
      const isFav = favEmojiSet.has(resolved.key);
      const favBtnHtml = `<button type="button" class="fx-emoji-fav-btn${isFav ? ' is-fav' : ''}" data-emoji-key="${escKey}" title="${isFav ? '取消收藏' : '加入收藏'}" aria-label="收藏表情"><i class="${isFav ? 'fa-solid' : 'fa-regular'} fa-star"></i></button>`;
      return isStandaloneEmoji
        ? `<span class="fx-emoji-msg-unit ${isMine ? 'mine' : 'other'}"><span class="fx-emoji-img-box">${imgHtml}${favBtnHtml}<span class="fx-emoji-hover-tip">${escKey}</span></span></span>`
        : `<span class="fx-emoji-inline-unit ${isMine ? 'mine' : 'other'}">${imgHtml}</span>`;
    },
  });
}

export function computeMsgRenderSig(msg, { index, totalCount, isLastUser, isHidden, isGroup, bm, isSelected }) {
  const pay = msg.transfer
    ? `tx:${msg.transfer.status}:${msg.transfer.amount}:${msg.transfer.note || ''}:${msg.transfer.targetKey || ''}`
    : msg.redpacket
      ? `rp:${msg.redpacket.status}:${msg.redpacket.scope || ''}:${msg.redpacket.screenPending ? 1 : 0}:${msg.redpacket.screenFailed ? 1 : 0}:${msg.redpacket.note || ''}`
      : '';
  const photo = msg.photo ? `ph:${msg.photo.imageId || ''}:${msg.photo.place || ''}:${msg.photo.desc || ''}` : '';
  const loc = msg.location ? `loc:${msg.location.place || ''}` : '';
  const sh = msg.share ? `sh:${msg.share.kind}:${msg.share.targetId || ''}:${msg.share.title || ''}:${msg.share.snippet || ''}` : '';
  const rep = msg.replyTo ? `rep:${msg.replyTo.msgId || ''}:${msg.replyTo.content || ''}` : '';
  const reroll = index === totalCount - 1 && !bm && !isGroup && !msg.isUser && msg.type !== 'poke' ? 1 : 0;
  return `${msg.msgId}|${msg.type || ''}|${msg.isUser ? 1 : 0}|${msg.senderName || ''}|${msg.content || ''}|${msg.gameTime || ''}|${isLastUser ? 1 : 0}|${isHidden ? 1 : 0}|${isSelected ? 1 : 0}|${reroll}|${pay}|${photo}|${loc}|${sh}|${rep}`;
}
export function buildChatMsgRowHtml({
  msg, index, totalCount, charKey, isGroup, userName, userAvatar, bm, lastUserIndex, fxHiddenFromIdx, isTimeValid, favEmojiSet, animClass,
}) {
  const batchKey = getMsgBatchKey(msg);
  if (msg.type === 'poke') {
    const pSel = bm && isMsgBatchSelected(msg, uiState.batchSelected);
    const pHiddenIcon = index < fxHiddenFromIdx ? '<i class="fa-solid fa-eye-slash fx-msg-hidden-tag" title="原文已隐藏：超出「保留最新的X条原文」范围，不会进入AI上下文"></i>' : '';
    const tail = bm
      ? `<div class="fx-batch-row-mask" data-batch-key="${escHtml(batchKey)}" data-msgid="${escHtml(msg.msgId)}"></div>`
      : `<i class="fa-solid fa-trash-can fx-poke-delete"${chatMutationAttrs(charKey)} data-action="delete-msg" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}" data-batch-key="${escHtml(batchKey)}" title="删除该记录"></i>`;
    return `<div class="fx-msg-poke-wrapper ${animClass}${pSel ? ' fx-batch-selected' : ''}" data-row-key="${escHtml(batchKey)}" data-row-msgid="${escHtml(msg.msgId)}"${bm ? ` data-batch-key="${escHtml(batchKey)}" data-msgid="${escHtml(msg.msgId)}"` : ''}>${bm ? '<span class="fx-batch-check"></span>' : ''}<span class="fx-system-notice">${escHtml(msg.content)}</span>${!bm ? pHiddenIcon : ''}${tail}</div>`;
  }

  const isMine = msg.isUser;
  const displaySender = escHtml(isMine ? userName : getDisplayName(msg.senderName));
  const rawContent = String(msg.content || '').replace(/<\/?emoji>/g, '').trim();
  const photoMeta = resolveChatPhotoMeta(msg);
  const locMeta = photoMeta ? null : resolveChatLocationMeta(msg);
  const shareMeta = photoMeta || locMeta ? null : resolveChatShareMeta(msg);
  const txMeta = photoMeta || locMeta || shareMeta ? null : resolveChatTransferMeta(msg);
  const rpMeta = photoMeta || locMeta || shareMeta || txMeta ? null : resolveChatRedPacketMeta(msg);
  const isMediaCard = Boolean(photoMeta || locMeta || shareMeta || txMeta || rpMeta);
  const isStandaloneEmoji = !isMediaCard && /^(\[表情[：:].*?\])+$/.test(rawContent);
  const isErrorMsg = isProactiveErrorMsg(msg);
  const bubbleClass = isMediaCard ? 'fx-msg-bubble fx-msg-bubble-media' : isStandaloneEmoji ? 'fx-msg-bubble fx-msg-bubble-transparent' : isErrorMsg ? 'fx-msg-bubble fx-msg-bubble-error' : 'fx-msg-bubble';

  let displayContent = '';
  if (photoMeta) displayContent = buildChatPhotoCardHtml(photoMeta, msg.msgId);
  else if (locMeta) displayContent = buildChatLocationCardHtml(locMeta);
  else if (shareMeta) displayContent = buildChatShareCardHtml(shareMeta, msg.msgId);
  else if (txMeta) displayContent = buildChatTransferCardHtml(txMeta, msg.msgId);
  else if (rpMeta) displayContent = buildChatRedPacketCardHtml(rpMeta, msg.msgId);
  else displayContent = buildChatTextWithEmojisHtml(rawContent, { isMine, isStandaloneEmoji, favEmojiSet });

  const targetAvatar = isGroup ? fxResolveAvatar(msg.senderName) : fxResolveAvatar(charKey);
  const avatarHtml = isMine
    ? userAvatar ? `<img src="${escHtml(userAvatar)}" class="fx-msg-avatar fx-msg-avatar-mine" loading="lazy" decoding="async" alt="">` : ''
    : `<img src="${escHtml(targetAvatar || getDefaultAvatarBase64())}" class="fx-msg-avatar" title="单击查看资料 · 双击戳一戳" data-sender="${escHtml(msg.senderName)}" loading="lazy" decoding="async" alt="">`;

  const isPayMsg = msg.type === 'transfer' || msg.type === 'redpacket';
  const editBtnHtml = !bm && index === lastUserIndex ? `<i class="fa-solid fa-rotate-right fx-msg-edit"${chatMutationAttrs(charKey)} data-action="edit-msg" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}" title="${isPayMsg ? '撤回并退回贝币' : '撤回并重新编辑'}"></i>` : '';
  const replyBtnHtml = !bm && !isErrorMsg ? `<i class="fa-solid fa-quote-left fx-msg-reply" data-action="reply-msg" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}" title="引用此消息"></i>` : '';
  const delBtnHtml = `<i class="fa-solid fa-trash-can fx-msg-delete"${chatMutationAttrs(charKey)} data-action="delete-msg" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}" data-batch-key="${escHtml(batchKey)}" title="删除该记录"></i>`;
  const hiddenIcon = index < fxHiddenFromIdx ? '<i class="fa-solid fa-eye-slash fx-msg-hidden-tag" title="原文已隐藏：超出「保留最新的X条原文」范围，不会进入AI上下文"></i>' : '';
  const fixIcon = !isTimeValid ? `<i class="fa-solid fa-triangle-exclamation fx-time-fix" title="时间格式异常，点击修复" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}"></i> ` : '';
  const timeHtml = `<span class="fx-msg-time${isTimeValid ? ' fx-time-hover-only' : ''}" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}">${fixIcon}${escHtml(msg.gameTime || '未知时间')}</span>`;
  const headerHtml = `<div class="fx-msg-sender ${isMine ? 'mine' : ''}">${isMine ? hiddenIcon : ''}${isMine ? timeHtml : ''}${!bm && isMine ? `<div class="fx-msg-actions">${replyBtnHtml} ${delBtnHtml} ${editBtnHtml}</div>` : ''}<span>${displaySender}</span>${!bm && !isMine ? `<div class="fx-msg-actions">${replyBtnHtml} ${editBtnHtml} ${delBtnHtml}</div>` : ''}${!isMine ? timeHtml : ''}${!isMine ? hiddenIcon : ''}</div>`;

  const washedQuote = msg.replyTo && msg.replyTo.content ? fxWashEmojiTags(msg.replyTo.content) : '';
  const quoteDisplay = washedQuote ? (formatChatMediaSummary(washedQuote) || washedQuote) : '';
  const quoteHtml = quoteDisplay ? `<div class="fx-msg-quote" data-char="${escHtml(charKey)}" data-target-msgid="${escHtml(msg.replyTo.msgId || '')}" title="点击定位原消息"><span class="fx-msg-quote-sender">${escHtml(getDisplayName(msg.replyTo.senderName || '未知'))}:</span>${escHtml(quoteDisplay)}</div>` : '';
  const isSel = bm && isMsgBatchSelected(msg, uiState.batchSelected);

  return (
    `<div class="fx-msg-row ${isMine ? 'mine' : 'other'} ${animClass}${isSel ? ' fx-batch-selected' : ''}" data-row-key="${escHtml(batchKey)}" data-row-msgid="${escHtml(msg.msgId)}"${bm ? ` data-batch-key="${escHtml(batchKey)}" data-msgid="${escHtml(msg.msgId)}"` : ''}>` +
      `${bm ? '<span class="fx-batch-check"></span>' : ''}${avatarHtml}` +
      `<div class="fx-msg-wrapper ${isMine ? 'mine' : 'other'}">${headerHtml}<div class="${bubbleClass}">${displayContent}</div>${quoteHtml}${buildProactiveRerollBarHtml(bm, isGroup, index, totalCount, charKey, msg, isErrorMsg)}</div>` +
      `${bm ? `<div class="fx-batch-row-mask" data-batch-key="${escHtml(batchKey)}" data-msgid="${escHtml(msg.msgId)}"></div>` : ''}` +
    `</div>`
  );
}

export function buildChatSliceHtml({
  charKey, logs, fromIdx, toIdx, animateFromIndex = -1, bm, fxHiddenFromIdx, userName, userAvatar, isGroup,
  lastUserIndex, nowGameParsed, favEmojiSet, dividerState = null,
}) {
  const chunks = [], msgIds = [], sigs = new Map();
  let lastValidTimeParsed = dividerState?.lastValidTimeParsed || null;
  let lastShownDividerParsed = dividerState?.lastShownDividerParsed || null;
  let msgsSinceLastDivider = dividerState?.msgsSinceLastDivider || 0;
  for (let i = fromIdx; i < toIdx; i++) {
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
    chunks.push(buildChatMsgRowHtml({ msg, index: i, totalCount: logs.length, charKey, isGroup, userName, userAvatar, bm, lastUserIndex, fxHiddenFromIdx, isTimeValid, favEmojiSet, animClass }));
    const bKey = getMsgBatchKey(msg);
    msgIds.push(bKey);
    sigs.set(bKey, computeMsgRenderSig(msg, { index: i, totalCount: logs.length, isLastUser: i === lastUserIndex, isHidden: i < fxHiddenFromIdx, isGroup, bm, isSelected: Boolean(bm && isMsgBatchSelected(msg, uiState.batchSelected)) }));
  }
  return { html: chunks.join(''), msgIds, sigs, dividerState: { lastValidTimeParsed, lastShownDividerParsed, msgsSinceLastDivider } };
}

export function buildChatAreaWithMeta(opts) {
  const { charKey, logs, startIdx, animateLast, animateCount, bm, fxHiddenFromIdx, userName, userAvatar, isGroup } = opts;
  const chunks = [];
  if (logs.length === 0) chunks.push(`<div class="fx-chat-empty-tip"><span class="fx-system-notice">${isGroup ? '群聊创建成功，开始聊天吧！' : '我们已经是好友了，快来打个招呼吧！'}</span></div>`);
  let lastUserIndex = -1;
  for (let i = logs.length - 1; i >= 0; i--) if (logs[i].isUser && logs[i].type !== 'poke') { lastUserIndex = i; break; }
  const safeAnimCnt = Math.max(1, parseInt(String(animateCount), 10) || 1);
  const animateFromIndex = animateLast ? Math.max(startIdx, logs.length - safeAnimCnt) : -1;
  if (startIdx > 0) chunks.push('<div class="fx-load-more" id="fx-load-more"><i class="fa-solid fa-chevron-up"></i> 上拉加载更多</div>');
  const slice = buildChatSliceHtml({
    charKey, logs, fromIdx: startIdx, toIdx: logs.length, animateFromIndex, bm, fxHiddenFromIdx, userName, userAvatar, isGroup,
    lastUserIndex, nowGameParsed: fxParseGameTime(getCurrentGameTime()), favEmojiSet: new Set(fxGetFavoriteEmojis()),
  });
  if (slice.html) chunks.push(slice.html);
  const typingHtml = buildTypingRowHtml(charKey, animateLast);
  if (typingHtml) chunks.push(typingHtml);
  return { html: chunks.join(''), slice, lastUserIndex };
}

export const buildChatAreaHtml = (opts) => buildChatAreaWithMeta(opts).html;

export function clearTimeHideTimers(p$, activeTimeHideTimers) {
  for (const tid of activeTimeHideTimers) clearTimeout(tid);
  activeTimeHideTimers.clear();
  if (p$) p$('#fx-chat-area .fx-msg-row').each(function () { this._fxTimeHideTimer = null; });
}

export function bindChatHoverReveal(areaEl, p$, disposables, activeTimeHideTimers) {
  disposables.listen(areaEl, 'mouseover', (e) => {
    if (uiState.batchMode) return;
    const row = asElement(e.target)?.closest('.fx-msg-row'), rel = asElement(e.relatedTarget);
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
    const row = asElement(e.target)?.closest('.fx-msg-row'), rel = asElement(e.relatedTarget);
    if (!row || (rel && row.contains(rel))) return;
    if (row._fxTimeHideTimer) { clearTimeout(row._fxTimeHideTimer); activeTimeHideTimers.delete(row._fxTimeHideTimer); }
    const tid = setTimeout(() => { activeTimeHideTimers.delete(tid); row._fxTimeHideTimer = null; p$(row).removeClass('fx-time-revealed'); }, 120);
    row._fxTimeHideTimer = tid; activeTimeHideTimers.add(tid);
  });
}

export function bindChatAreaScroll(areaEl, p$, disposables, scrollPagState, onNeedMore, onBottomState) {
  const hw = getHostWin();
  const scrollBtnEl = areaEl.ownerDocument?.getElementById('fx-scroll-bottom-btn') || null;
  let rafId = 0, cancelFn = null;
  const cancelRaf = () => { if (rafId) { try { (cancelFn || clearTimeout)(rafId); } catch { /* ignore */ } rafId = 0; cancelFn = null; } };
  disposables.add(cancelRaf);
  const flushScroll = () => {
    rafId = 0; cancelFn = null;
    if (scrollPagState.suppressUntil && Date.now() < scrollPagState.suppressUntil) {
      if (areaEl.scrollHeight > areaEl.clientHeight) areaEl.scrollTop = areaEl.scrollHeight;
      onBottomState(true); resetUnreadJumpPill(areaEl.ownerDocument);
      if (scrollBtnEl) scrollBtnEl.classList.remove('is-show'); else p$('#fx-scroll-bottom-btn').removeClass('is-show');
      return;
    }
    if (areaEl.scrollTop <= 8 && areaEl.scrollHeight > areaEl.clientHeight && scrollPagState.startIdx > 0 && !scrollPagState.loading && scrollPagState.charKey && Date.now() >= (scrollPagState.cooldownUntil || 0)) {
      scrollPagState.loading = true;
      const targetChar = scrollPagState.charKey, prevHeight = areaEl.scrollHeight;
      p$('#fx-load-more').html('<i class="fa-solid fa-spinner fa-spin"></i>');
      scrollPagState.timer = setTimeout(() => { scrollPagState.timer = null; onNeedMore(targetChar, prevHeight); scrollPagState.loading = false; scrollPagState.cooldownUntil = Date.now() + 320; }, 100);
    }
    const dist = areaEl.scrollHeight - areaEl.scrollTop - areaEl.clientHeight;
    if (dist <= 100) resetUnreadJumpPill(areaEl.ownerDocument);
    onBottomState(dist <= 100);
    if (scrollBtnEl) syncScrollBtnPillDom(scrollBtnEl, dist > 200);
    else p$('#fx-scroll-bottom-btn').toggleClass('is-show', dist > 200 || unreadJumpCount > 0);
  };
  disposables.listen(areaEl, 'scroll', () => {
    if (rafId) return;
    const raf = hw?.requestAnimationFrame || globalThis.requestAnimationFrame;
    if (typeof raf === 'function') { cancelFn = hw?.cancelAnimationFrame || globalThis.cancelAnimationFrame; rafId = raf(flushScroll); }
    else { cancelFn = clearTimeout; rafId = setTimeout(flushScroll, 16); }
  }, { passive: true });
}

export function findMsgRowEl(areaEl, keyOrMsgId) {
  const ch = areaEl && keyOrMsgId ? areaEl.children : null;
  if (!ch) return null;
  for (let i = 0; i < ch.length; i++) {
    if (ch[i]?.getAttribute?.('data-row-key') === keyOrMsgId || ch[i]?.getAttribute?.('data-row-msgid') === keyOrMsgId) return ch[i];
  }
  return null;
}
const parseHtmlNodes = (doc, html) => { if (!doc || !html) return []; const t = doc.createElement('div'); t.innerHTML = html; return t.children ? Array.from(t.children) : []; };

export function appendHtmlToArea(areaEl, doc, html, beforeEl = null) {
  const prevScrollTop = Number(areaEl?.scrollTop) || 0;
  const prevDist = (Number(areaEl?.scrollHeight) || 0) - prevScrollTop - (Number(areaEl?.clientHeight) || 0);
  const nodes = parseHtmlNodes(doc, html);
  let incoming = 0;
  let hasMine = false;
  for (const node of nodes) {
    if (beforeEl && typeof areaEl.insertBefore === 'function') areaEl.insertBefore(node, beforeEl);
    else areaEl.appendChild(node);
    const cls = node?.classList;
    if (cls?.contains?.('fx-msg-row') && !cls.contains('fx-typing-row')) { if (cls.contains('mine')) hasMine = true; else incoming += 1; }
    else if (cls?.contains?.('fx-msg-poke-wrapper')) incoming += 1;
  }
  if (hasMine) { userScrolledUp = false; resetUnreadJumpPill(areaEl?.ownerDocument || doc); }
  else if (incoming > 0 && prevDist > 200) {
    bumpUnreadJumpPill(areaEl, incoming, doc);
    if (userScrolledUp) {
      const token = ++pendingPreserveToken;
      Promise.resolve().then(() => {
        if (token !== pendingPreserveToken || !userScrolledUp || unreadJumpCount <= 0) return;
        areaEl.scrollTop = prevScrollTop;
        const btn = (areaEl?.ownerDocument || doc)?.getElementById?.('fx-scroll-bottom-btn');
        if (btn) syncScrollBtnPillDom(btn, true);
      });
    }
  }
  return nodes;
}

export function prependHtmlToArea(areaEl, doc, html) {
  const nodes = parseHtmlNodes(doc, html);
  const first = areaEl.children?.[0] || null;
  if (typeof areaEl.insertBefore === 'function') { for (const node of nodes) areaEl.insertBefore(node, first); }
  else { const rest = areaEl.children ? Array.from(areaEl.children) : []; areaEl.children = []; nodes.forEach((n) => areaEl.appendChild(n)); rest.forEach((o) => areaEl.appendChild(o)); }
  return nodes;
}

export function replaceRowElWithHtml(areaEl, doc, oldRow, html) {
  const nextRow = parseHtmlNodes(doc, html)[0] || null;
  if (!oldRow || !nextRow) return null;
  if (typeof oldRow.replaceWith === 'function') oldRow.replaceWith(nextRow);
  else if (typeof areaEl?.insertBefore === 'function') {
    areaEl.insertBefore(nextRow, oldRow);
    if (typeof oldRow.remove === 'function') oldRow.remove();
    else if (typeof areaEl.removeChild === 'function') areaEl.removeChild(oldRow);
  } else if (areaEl?.children) {
    const idx = Array.from(areaEl.children).indexOf(oldRow);
    if (idx >= 0 && typeof areaEl.children.splice === 'function') { nextRow.parentNode = areaEl; oldRow.parentNode = null; areaEl.children.splice(idx, 1, nextRow); }
  }
  return nextRow;
}

export function bindChatAreaClicks(areaEl, p$, disposables, ops) {
  let [avatarClickTimer, lastAvatarClickTarget] = [null, null];
  disposables.add(() => { if (avatarClickTimer) { clearTimeout(avatarClickTimer); avatarClickTimer = null; } lastAvatarClickTarget = null; });
  disposables.listen(areaEl, 'click', (e) => {
    const target = asElement(e.target);
    if (!target) return;
    const loadMoreEl = target.closest('.fx-load-more');
    if (loadMoreEl) { e.stopPropagation(); ops.onLoadMore?.(); return; }
    const pillEl = target.closest('.fx-time-divider-pill');
    if (pillEl) {
      e.stopPropagation();
      const exp = pillEl.getAttribute('data-expanded') === '1';
      pillEl.textContent = exp ? (pillEl.getAttribute('data-short') || '') : (pillEl.getAttribute('data-full') || '');
      pillEl.setAttribute('data-expanded', exp ? '0' : '1');
      return;
    }
    if (uiState.batchMode) {
      const rowEl = target.closest('.fx-msg-row[data-batch-key], .fx-msg-poke-wrapper[data-batch-key], .fx-msg-row[data-msgid], .fx-msg-poke-wrapper[data-msgid]');
      if (!rowEl) return;
      e.stopPropagation();
      const bKey = rowEl.getAttribute('data-batch-key') || rowEl.getAttribute('data-msgid');
      if (!bKey) return;
      if (uiState.batchSelected.has(bKey)) uiState.batchSelected.delete(bKey); else uiState.batchSelected.add(bKey);
      p$(rowEl).toggleClass('fx-batch-selected', uiState.batchSelected.has(bKey));
      ops.onBatchChange();
      return;
    }
    const actEl = target.closest('[data-action]');
    if (actEl) { e.stopPropagation(); ops.onAction(actEl.getAttribute('data-action'), actEl.getAttribute('data-char'), actEl.getAttribute('data-msgid'), actEl.getAttribute('data-batch-key')); return; }
    const quoteEl = target.closest('.fx-msg-quote');
    if (quoteEl) { e.stopPropagation(); ops.onQuote(quoteEl.getAttribute('data-char'), quoteEl.getAttribute('data-target-msgid')); return; }
    const timeEl = target.closest('.fx-msg-time');
    if (timeEl) {
      const [ck, mid] = [timeEl.getAttribute('data-char'), timeEl.getAttribute('data-msgid')];
      if (target.closest('.fx-time-fix')) { e.stopPropagation(); ops.onTimeFix(ck, mid); } else ops.onTimeEdit(ck, mid);
      return;
    }
    const shareEl = target.closest('.fx-share-card');
    if (shareEl && !uiState.batchMode) { e.stopPropagation(); ops.onShareCard?.(shareEl.getAttribute('data-msgid') || ''); return; }
    const payEl = target.closest('.fx-pay-card');
    if (payEl && !uiState.batchMode) { e.stopPropagation(); ops.onPayCard(payEl.getAttribute('data-pay-card'), payEl.getAttribute('data-msgid') || ''); return; }
    const avEl = target.closest('.fx-msg-avatar:not(.fx-msg-avatar-mine)');
    if (avEl) {
      const name = avEl.getAttribute('data-sender');
      if (!name) return;
      if (avatarClickTimer && lastAvatarClickTarget === avEl) {
        clearTimeout(avatarClickTimer); avatarClickTimer = null; lastAvatarClickTarget = null; ops.onAvatarDblClick(name); return;
      }
      if (avatarClickTimer) clearTimeout(avatarClickTimer);
      lastAvatarClickTarget = avEl;
      avatarClickTimer = setTimeout(() => { avatarClickTimer = null; lastAvatarClickTarget = null; ops.onAvatarClick(name); }, 260);
      return;
    }
    if (uiState.batchMode || target.closest('.fx-emoji-fav-btn, .fx-load-more, .fx-pay-card')) return;
    const $row = p$(target).closest('.fx-msg-row');
    if (!$row.length) { p$('#fx-chat-area .fx-msg-row.fx-time-revealed').removeClass('fx-time-revealed'); return; }
    const rowEl = $row[0];
    p$('#fx-chat-area .fx-msg-row.fx-time-revealed').each(function () { if (this !== rowEl) p$(this).removeClass('fx-time-revealed'); });
    $row.toggleClass('fx-time-revealed');
  });
}
