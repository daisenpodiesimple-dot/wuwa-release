/**
 * @file chat-view-ui.js
 * @description 飞讯聊天会话视图：消息列表渲染、表情与引用渲染、委托事件绑定与批量操作栏
 */

import { escHtml, isImgElement } from '../../../shared/utils/dom.js';
import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { getHostWin, getHostDoc, getJQ, notify, getPlayerName } from '../core/host-env.js';
import { sharedQueue, uiState } from '../core/state.js';
import {
  getFeixunLogs,
  getUnreadCounts,
  saveUnreadCounts,
  getFxGlobalConfig,
  getFxUserProfile,
} from '../core/storage-config.js';
import { fxOrigEmojiUrls, fxMatchEmojiKey } from '../core/image-cache.js';
import {
  getCurrentGameTime,
  fxParseGameTime,
  fxFormatShortGameTime,
  fxShouldShowTimeDivider,
  fxWashEmojiTags,
  getDisplayName,
  fxResolveAvatar,
  fxResolveSignature,
} from '../core/time-quote.js';
import {
  fxGetFavoriteEmojis,
  fxToggleFavoriteEmoji,
  fxResolveEmojiRenderSrc,
  fxEmojiImgLoadHandler,
  fxEmojiImgErrorHandler,
  fxEmojiManualRetry,
} from '../core/emoji-system.js';
import { handlePokeAction } from '../core/poke-runner.js';
import { isProactiveErrorMsg, buildProactiveRerollBarHtml, fxRerollProactiveMessage } from '../core/proactive-reroll.js';
import {
  updateBatchBarUI,
  fxEnterBatchMode,
  fxExitBatchMode,
  fxEditMessage,
} from '../core/send-delete.js';
import { switchSubView, updateFloatingBallBadge, updateCurrentTimeBarUI } from './shell-layout.js';
import { renderContactList } from './contact-list-ui.js';
import { fxRenderEmojiPanel, fxSyncChatEmojiFavButtons, fxRestoreEmojiPanelToChat, fxOpenAnchoredEmojiPanel } from './emoji-panel-ui.js';
import { refreshGroupHeaderUI } from './group-modals-ui.js';
import { updateChatRelBarUI } from './chat-rel-bar-ui.js';
import {
  doForceScroll,
  triggerPokeShake,
  updateSendButtonIcon,
  fxClearPendingReply,
  fxSetPendingReply,
  fxRestoreDraftFromMessages,
  fxJumpToQuotedMessage,
  fxFixTime,
  fxEditTime,
  bindChatSendAndBatchBar,
} from './chat-actions-ui.js';
import { resetComposerTokens } from './composer-tokens.js';
import { openCharTagsModal } from './char-tags-modal.js';
import {
  resolveChatPhotoMeta,
  resolveChatLocationMeta,
  resolveChatTransferMeta,
  resolveChatRedPacketMeta,
  buildChatPhotoCardHtml,
  buildChatLocationCardHtml,
  buildChatTransferCardHtml,
  buildChatRedPacketCardHtml,
  hydrateChatPhotos,
  formatChatMediaSummary,
} from './chat-media-render.js';
import { advancePendingRedPackets } from '../core/payment-engine.js';
import { openTransferActionModal, openRedPacketModal } from './payment-ui.js';
import {
  resetMentionState,
  closeMentionPopup,
  handleMentionKeydown,
  bindChatMentionEvents,
} from './chat-mention-ui.js';
import {
  closePlusDrawer,
  clearPendingAttachment,
  bindChatComposerEvents,
} from './chat-composer-ui.js';

export { doForceScroll, triggerPokeShake, updateSendButtonIcon, fxRestoreDraftFromMessages };

let fxWasNearBottom = true;

function snapshotNearBottom(doc) {
  const a = doc?.getElementById('fx-chat-area');
  if (!a) return;
  fxWasNearBottom = a.scrollHeight - a.scrollTop - a.clientHeight <= 100;
}

function buildTypingRowHtml(charKey, animateLast) {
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
  return `<div class="fx-msg-row other fx-typing-row ${anim}"><img src="${escHtml(tAvatar)}" class="fx-msg-avatar"><div class="fx-msg-wrapper other"><div class="fx-msg-sender"><span>${escHtml(getDisplayName(tName))}</span></div><div class="fx-msg-bubble" style="display:flex;align-items:center;height:34px;"><div class="fx-typing-indicator"><div class="fx-dot"></div><div class="fx-dot"></div><div class="fx-dot"></div></div></div></div></div>`;
}

export function fxSyncTypingBubbleUI(charKey, animateLast = true) {
  if (uiState.currentChatChar !== charKey) return;
  const p$ = getJQ();
  if (!p$) return;
  const $area = p$('#fx-chat-area');
  if (!$area.length) return;
  $area.find('.fx-typing-row').remove();
  const html = buildTypingRowHtml(charKey, animateLast);
  if (!html) return;
  $area.append(html);
  if ($area[0]) $area[0].scrollTop = $area[0].scrollHeight;
}

export async function openChat(charKey) {
  const p$ = getJQ();
  if (!p$) return;
  uiState.currentChatChar = charKey;
  uiState.loadedCount[charKey] = uiState.pageSize;
  const isGroup = charKey.startsWith('group_');

  const unreads = getUnreadCounts();
  if (unreads[charKey]) {
    unreads[charKey] = 0;
    await saveUnreadCounts(unreads);
    updateFloatingBallBadge();
  }

  switchSubView('chat');
  const $signContainer = p$('#fx-header-sign');
  if (isGroup) {
    refreshGroupHeaderUI(charKey);
  } else {
    const signText = fxResolveSignature(charKey) || '';
    $signContainer.text(signText).show().removeClass('fx-marquee');
    setTimeout(() => {
      const domNode = $signContainer[0];
      if (domNode && domNode.scrollWidth > domNode.clientWidth + 2) {
        $signContainer.html(`<div class="fx-marquee-content"><span>${escHtml(signText)}</span><span style="padding-left:30px;">${escHtml(signText)}</span></div>`).addClass('fx-marquee');
      }
    }, 400);
  }

  uiState.activeEmojiTabId = null;
  uiState.emojiManageMode = false;
  p$('#fx-emoji-panel').empty().hide();
  closePlusDrawer();
  clearPendingAttachment();
  fxClearPendingReply();
  resetComposerTokens();
  resetMentionState();
  p$('#fx-input').val('').css('height', 'auto');
  updateChatRelBarUI(charKey);
  updateSendButtonIcon();
  renderChatMessages(charKey, false);
  if (isGroup) advancePendingRedPackets(charKey).catch(() => {});
}

export function renderChatMessages(charKey, animateLast = false, animateCount = 1, autoScroll = true) {
  const p$ = getJQ();
  if (!p$) return;
  if (uiState.batchMode && uiState.batchCharKey !== charKey) fxExitBatchMode();
  if (uiState.pendingReply && uiState.pendingReply.charKey !== charKey) fxClearPendingReply();
  updateCurrentTimeBarUI();

  const logs = getFeixunLogs()[charKey] || [];
  const $area = p$('#fx-chat-area').empty();
  const fxRetainCount = Math.max(0, parseInt(getFxGlobalConfig().retain_raw_count, 10) || 0);
  const fxHiddenFromIdx = logs.length - fxRetainCount;
  const bm = Boolean(uiState.batchMode && uiState.batchCharKey === charKey);
  $area.toggleClass('fx-batch-mode', bm);

  const userName = getPlayerName();
  const userAvatar = getFxUserProfile().avatar;
  const isGroup = charKey.startsWith('group_');
  if (!uiState.loadedCount[charKey]) uiState.loadedCount[charKey] = uiState.pageSize;
  const showCount = Math.min(uiState.loadedCount[charKey], logs.length);
  const startIdx = logs.length - showCount;

  if (logs.length === 0) {
    $area.append(`<div style="text-align:center; font-size:11px; color:var(--fx-time); margin-top:20px;">${isGroup ? '群聊创建成功，开始聊天吧！' : '我们已经是好友了，快来打个招呼吧！'}</div>`);
  }

  let lastUserIndex = -1;
  for (let i = logs.length - 1; i >= 0; i--) {
    if (logs[i].isUser && logs[i].type !== 'poke') { lastUserIndex = i; break; }
  }

  const safeAnimateCount = Math.max(1, parseInt(String(animateCount), 10) || 1);
  const animateFromIndex = animateLast ? Math.max(startIdx, logs.length - safeAnimateCount) : -1;
  if (startIdx > 0) {
    $area.append('<div class="fx-load-more" id="fx-load-more"><i class="fa-solid fa-chevron-up"></i> 上拉加载更多</div>');
  }

  const nowGameParsed = fxParseGameTime(getCurrentGameTime());
  const favEmojiSet = new Set(fxGetFavoriteEmojis());
  let lastValidTimeParsed = null;
  let lastShownDividerParsed = null;
  let msgsSinceLastDivider = 0;

  for (let i = startIdx; i < logs.length; i++) {
    const msg = logs[i];
    const isMine = msg.isUser;
    const displaySender = escHtml(isMine ? userName : getDisplayName(msg.senderName));
    const animClass = animateFromIndex >= 0 && i >= animateFromIndex ? 'fx-anim-fade-up' : '';
    const curTimeParsed = fxParseGameTime(msg.gameTime);
    const isTimeValid = Boolean(curTimeParsed);

    if (isTimeValid && fxShouldShowTimeDivider(lastShownDividerParsed, lastValidTimeParsed, curTimeParsed, msgsSinceLastDivider)) {
      const shortTime = fxFormatShortGameTime(curTimeParsed, nowGameParsed);
      $area.append(`<div class="fx-time-divider"><span class="fx-time-divider-pill" data-short="${escHtml(shortTime)}" data-full="${escHtml(curTimeParsed.raw)}" data-expanded="0" title="点击切换完整时间">${escHtml(shortTime)}</span></div>`);
      lastShownDividerParsed = curTimeParsed;
      msgsSinceLastDivider = 0;
    }
    if (isTimeValid) lastValidTimeParsed = curTimeParsed;
    msgsSinceLastDivider++;

    if (msg.type === 'poke') {
      const pSel = bm && uiState.batchSelected.has(msg.msgId);
      const pHiddenIcon = i < fxHiddenFromIdx ? '<i class="fa-solid fa-eye-slash fx-msg-hidden-tag" title="原文已隐藏：超出「保留最新的X条原文」范围，不会进入AI上下文"></i>' : '';
      $area.append(`<div class="fx-msg-poke-wrapper ${animClass}${pSel ? ' fx-batch-selected' : ''}" data-row-msgid="${escHtml(msg.msgId)}"${bm ? ` data-msgid="${escHtml(msg.msgId)}"` : ''}>${bm ? '<span class="fx-batch-check"></span>' : ''}<span>${escHtml(msg.content)}${pHiddenIcon}</span>${bm ? `<div class="fx-batch-row-mask" data-msgid="${escHtml(msg.msgId)}"></div>` : `<i class="fa-solid fa-trash-can fx-poke-delete" data-action="delete-msg" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}" title="删除该记录"></i>`}</div>`);
      continue;
    }

    const rawContent = String(msg.content || '').replace(/<\/?emoji>/g, '').trim();
    const photoMeta = resolveChatPhotoMeta(msg);
    const locMeta = photoMeta ? null : resolveChatLocationMeta(msg);
    const txMeta = photoMeta || locMeta ? null : resolveChatTransferMeta(msg);
    const rpMeta = photoMeta || locMeta || txMeta ? null : resolveChatRedPacketMeta(msg);
    const isMediaCard = Boolean(photoMeta || locMeta || txMeta || rpMeta);
    const isStandaloneEmoji = !isMediaCard && /^(\[表情[：:].*?\])+$/.test(rawContent);
    const isErrorMsg = isProactiveErrorMsg(msg);
    const bubbleClass = isMediaCard ? 'fx-msg-bubble fx-msg-bubble-media' : isStandaloneEmoji ? 'fx-msg-bubble fx-msg-bubble-transparent' : isErrorMsg ? 'fx-msg-bubble fx-msg-bubble-error' : 'fx-msg-bubble';
    let displayContent = '';
    if (photoMeta) {
      displayContent = buildChatPhotoCardHtml(photoMeta, msg.msgId);
    } else if (locMeta) {
      displayContent = buildChatLocationCardHtml(locMeta);
    } else if (txMeta) {
      displayContent = buildChatTransferCardHtml(txMeta, msg.msgId);
    } else if (rpMeta) {
      displayContent = buildChatRedPacketCardHtml(rpMeta, msg.msgId);
    } else {
      displayContent = escHtml(rawContent).replace(/\[表情[：:]\s*(.*?)\]/g, (fullMatch, eNameEsc) => {
        const eName = eNameEsc.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&');
        const matchedKey = fxMatchEmojiKey(eName);
        if (!matchedKey) return fullMatch;
        const origUrl = fxOrigEmojiUrls[matchedKey] || FEIXUN_DB.emojis[matchedKey];
        const renderSrc = fxResolveEmojiRenderSrc(origUrl);
        const escKey = escHtml(matchedKey);
        const isFav = favEmojiSet.has(matchedKey);
        const starBtnHtml = !bm ? `<button type="button" class="fx-emoji-fav-btn${isFav ? ' is-fav' : ''}" data-emoji-key="${escKey}" title="${isFav ? '取消收藏' : '加入收藏'}"><i class="${isFav ? 'fa-solid' : 'fa-regular'} fa-star"></i></button>` : '';
        const imgHtml = `<img src="${escHtml(renderSrc)}" data-orig-src="${escHtml(origUrl)}" class="feixun-emoji" data-mom-emoji-name="${escKey}" alt="${escKey}">`;
        return isStandaloneEmoji
          ? `<span class="fx-emoji-msg-unit ${isMine ? 'mine' : 'other'}"><span class="fx-emoji-img-box">${imgHtml}</span>${starBtnHtml}</span>`
          : `<span class="fx-emoji-inline-unit ${isMine ? 'mine' : 'other'}">${imgHtml}${starBtnHtml}</span>`;
      });
    }

    const targetAvatar = isGroup ? fxResolveAvatar(msg.senderName) : fxResolveAvatar(charKey);
    const avatarHtml = isMine
      ? userAvatar
        ? `<img src="${escHtml(userAvatar)}" class="fx-msg-avatar fx-msg-avatar-mine" alt="">`
        : ''
      : `<img src="${escHtml(targetAvatar || getDefaultAvatarBase64())}" class="fx-msg-avatar" title="单击查看资料 · 双击戳一戳" data-sender="${escHtml(msg.senderName)}">`;
    const isPayMsg = msg.type === 'transfer' || msg.type === 'redpacket';
    const editTitle = isPayMsg ? '撤回并退回贝币' : '撤回并重新编辑';
    const editBtnHtml = !bm && i === lastUserIndex ? `<i class="fa-solid fa-rotate-right fx-msg-edit" data-action="edit-msg" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}" title="${editTitle}"></i>` : '';
    const replyBtnHtml = !bm && !isErrorMsg ? `<i class="fa-solid fa-quote-left fx-msg-reply" data-action="reply-msg" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}" title="引用此消息"></i>` : '';
    const delBtnHtml = `<i class="fa-solid fa-trash-can fx-msg-delete" data-action="delete-msg" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}" title="删除该记录"></i>`;
    const hiddenIcon = i < fxHiddenFromIdx ? '<i class="fa-solid fa-eye-slash fx-msg-hidden-tag" title="原文已隐藏：超出「保留最新的X条原文」范围，不会进入AI上下文"></i>' : '';
    const timeHtml = `<span class="fx-msg-time${isTimeValid ? ' fx-time-hover-only' : ''}" style="cursor:pointer;" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}">${escHtml(msg.gameTime || '未知时间')}${hiddenIcon}${!isTimeValid ? ` <i class="fa-solid fa-triangle-exclamation fx-time-fix" style="color:#e53e3e; cursor:pointer;" title="时间格式异常，点击修复" data-char="${escHtml(charKey)}" data-msgid="${escHtml(msg.msgId)}"></i>` : ''}</span>`;
    const headerHtml = `<div class="fx-msg-sender ${isMine ? 'mine' : ''}">${isMine ? timeHtml : ''}${!bm && isMine ? `<div class="fx-msg-actions">${replyBtnHtml} ${delBtnHtml} ${editBtnHtml}</div>` : ''}<span>${displaySender}</span>${!bm && !isMine ? `<div class="fx-msg-actions">${replyBtnHtml} ${editBtnHtml} ${delBtnHtml}</div>` : ''}${!isMine ? timeHtml : ''}</div>`;
    const washedQuote = msg.replyTo && msg.replyTo.content ? fxWashEmojiTags(msg.replyTo.content) : '';
    const quoteDisplay = washedQuote ? (formatChatMediaSummary(washedQuote) || washedQuote) : '';
    const quoteHtml = quoteDisplay ? `<div class="fx-msg-quote" data-char="${escHtml(charKey)}" data-target-msgid="${escHtml(msg.replyTo.msgId || '')}" title="点击定位原消息"><span class="fx-msg-quote-sender">${escHtml(getDisplayName(msg.replyTo.senderName || '未知'))}:</span>${escHtml(quoteDisplay)}</div>` : '';
    const isSel = bm && uiState.batchSelected.has(msg.msgId);

    $area.append(`<div class="fx-msg-row ${isMine ? 'mine' : 'other'} ${animClass}${isSel ? ' fx-batch-selected' : ''}" data-row-msgid="${escHtml(msg.msgId)}"${bm ? ` data-msgid="${escHtml(msg.msgId)}"` : ''}>${bm ? '<span class="fx-batch-check"></span>' : ''}${avatarHtml}<div class="fx-msg-wrapper ${isMine ? 'mine' : 'other'}">${headerHtml}<div class="${bubbleClass}">${displayContent}</div>${quoteHtml}${buildProactiveRerollBarHtml(bm, isGroup, i, logs.length, charKey, msg, isErrorMsg)}</div>${bm ? `<div class="fx-batch-row-mask" data-msgid="${escHtml(msg.msgId)}"></div>` : ''}</div>`);
  }

  hydrateChatPhotos($area);

  const typingHtml = buildTypingRowHtml(charKey, animateLast);
  if (typingHtml) $area.append(typingHtml);

  let fxScrollLoading = false;
  $area.off('scroll.fxpag').on('scroll.fxpag', function () {
    const area = this;
    if (area.scrollTop < 50 && startIdx > 0 && !fxScrollLoading) {
      fxScrollLoading = true;
      p$('#fx-load-more').html('<i class="fa-solid fa-spinner fa-spin"></i>');
      const prevHeight = area.scrollHeight;
      setTimeout(() => {
        uiState.loadedCount[charKey] = (uiState.loadedCount[charKey] || uiState.pageSize) + uiState.pageSize;
        renderChatMessages(charKey, false, 1, false);
        const newArea = p$('#fx-chat-area')[0];
        if (newArea) newArea.scrollTop = newArea.scrollHeight - prevHeight;
        fxScrollLoading = false;
      }, 100);
    }
    const distFromBottom = area.scrollHeight - area.scrollTop - area.clientHeight;
    fxWasNearBottom = distFromBottom <= 100;
    p$('#fx-scroll-bottom-btn').toggleClass('is-show', distFromBottom > 200);
  });

  if (autoScroll && !bm) {
    fxWasNearBottom = true;
    doForceScroll();
  }
}

export function bindChatViewEvents(disposables) {
  const p$ = getJQ();
  const doc = getHostDoc();
  const hw = getHostWin();
  if (!p$ || !doc) return;

  const panelEl = doc.getElementById('fx-main-panel');
  if (panelEl) {
    disposables.listen(panelEl, 'load', (e) => { if (isImgElement(e.target) && e.target.dataset.origSrc) fxEmojiImgLoadHandler(e.target); }, true);
    disposables.listen(panelEl, 'error', (e) => { if (isImgElement(e.target) && e.target.dataset.origSrc) fxEmojiImgErrorHandler(e.target); }, true);
  }

  const $area = p$('#fx-chat-area');
  $area.on('click', '[data-action]', function (e) {
    e.stopPropagation();
    const act = p$(this).attr('data-action');
    const ck = p$(this).attr('data-char');
    const mid = p$(this).attr('data-msgid');
    if (act === 'delete-msg') fxEnterBatchMode(ck, mid);
    else if (act === 'edit-msg') fxEditMessage(ck, mid);
    else if (act === 'reply-msg') fxSetPendingReply(ck, mid);
    else if (act === 'reroll-proactive') fxRerollProactiveMessage(ck, mid);
  });
  $area.on('click', 'img.feixun-emoji', function (e) { if (fxEmojiManualRetry(this)) e.stopPropagation(); });
  $area.on('click', '.fx-emoji-fav-btn', async function (e) {
    e.stopPropagation();
    const fullKey = p$(this).attr('data-emoji-key');
    if (!fullKey) return;
    const res = await fxToggleFavoriteEmoji(fullKey);
    fxSyncChatEmojiFavButtons(fullKey, res.added);
    notify(res.added ? 'success' : 'info', res.added ? `已收藏表情「${fullKey}」` : `已取消收藏「${fullKey}」`);
    if (p$('#fx-emoji-panel').is(':visible') && !uiState.emojiManageMode && uiState.activeEmojiTabId === '__fav__' && uiState.currentChatChar) fxRenderEmojiPanel(uiState.currentChatChar, false);
  });
  $area.on('click', '.fx-msg-quote', function (e) { e.stopPropagation(); fxJumpToQuotedMessage(p$(this).attr('data-char'), p$(this).attr('data-target-msgid')); });
  $area.on('click', '.fx-time-divider-pill', function (e) {
    e.stopPropagation();
    const $el = p$(this);
    const expanded = $el.attr('data-expanded') === '1';
    $el.text(expanded ? $el.attr('data-short') : $el.attr('data-full')).attr('data-expanded', expanded ? '0' : '1');
  });
  $area.on('click', '.fx-msg-time', function (e) {
    if (p$(e.target).hasClass('fx-time-fix')) { e.stopPropagation(); fxFixTime(p$(this).attr('data-char'), p$(this).attr('data-msgid')); }
    else fxEditTime(p$(this).attr('data-char'), p$(this).attr('data-msgid'));
  });
  $area.on('click', '.fx-batch-row-mask', function (e) {
    e.stopPropagation();
    if (!uiState.batchMode) return;
    const msgId = p$(this).attr('data-msgid');
    if (!msgId) return;
    if (uiState.batchSelected.has(msgId)) uiState.batchSelected.delete(msgId);
    else uiState.batchSelected.add(msgId);
    p$(this).closest('.fx-msg-row, .fx-msg-poke-wrapper').toggleClass('fx-batch-selected', uiState.batchSelected.has(msgId));
    updateBatchBarUI();
  });
  $area.on('mouseenter', '.fx-msg-row', function () {
    if (uiState.batchMode) return;
    const el = this;
    p$('#fx-chat-area .fx-msg-row.fx-time-revealed').each(function () {
      if (this !== el) { if (this._fxTimeHideTimer) { clearTimeout(this._fxTimeHideTimer); this._fxTimeHideTimer = null; } p$(this).removeClass('fx-time-revealed'); }
    });
    if (el._fxTimeHideTimer) { clearTimeout(el._fxTimeHideTimer); el._fxTimeHideTimer = null; }
    p$(el).addClass('fx-time-revealed');
  }).on('mouseleave', '.fx-msg-row', function () {
    const el = this;
    if (el._fxTimeHideTimer) clearTimeout(el._fxTimeHideTimer);
    el._fxTimeHideTimer = setTimeout(() => { el._fxTimeHideTimer = null; p$(el).removeClass('fx-time-revealed'); }, 120);
  }).on('click', function (e) {
    if (uiState.batchMode) return;
    if (p$(e.target).closest('[data-action], .fx-emoji-fav-btn, .fx-msg-quote, .fx-msg-time, .fx-msg-avatar, .fx-time-divider-pill, .fx-load-more, .fx-pay-card').length) return;
    const $row = p$(e.target).closest('.fx-msg-row');
    if (!$row.length) {
      p$('#fx-chat-area .fx-msg-row.fx-time-revealed').removeClass('fx-time-revealed');
      return;
    }
    const rowEl = $row[0];
    p$('#fx-chat-area .fx-msg-row.fx-time-revealed').each(function () {
      if (this !== rowEl) p$(this).removeClass('fx-time-revealed');
    });
    $row.toggleClass('fx-time-revealed');
  });

  $area.on('click', '.fx-pay-card', function (e) {
    if (uiState.batchMode) return;
    e.stopPropagation();
    const kind = p$(this).attr('data-pay-card');
    const msgId = p$(this).attr('data-msgid') || '';
    const key = uiState.currentChatChar;
    if (!key || !msgId) return;
    if (kind === 'transfer') openTransferActionModal(key, msgId);
    else if (kind === 'redpacket') openRedPacketModal(key, msgId);
  });

  let avatarClickTimer = null;
  let lastAvatarClickTarget = null;
  $area.on('click', '.fx-msg-avatar:not(.fx-msg-avatar-mine)', function () {
    const targetName = p$(this).attr('data-sender');
    if (!targetName) return;
    if (avatarClickTimer && lastAvatarClickTarget === this) {
      clearTimeout(avatarClickTimer); avatarClickTimer = null; lastAvatarClickTarget = null;
      if (sharedQueue.isQueueRunning) { notify('warning', '后台任务处理中，请稍后再戳。'); return; }
      if (uiState.currentChatChar) handlePokeAction(uiState.currentChatChar, targetName);
      return;
    }
    if (avatarClickTimer) clearTimeout(avatarClickTimer);
    lastAvatarClickTarget = this;
    const profileKey = uiState.currentChatChar && !String(uiState.currentChatChar).startsWith('group_') ? uiState.currentChatChar : targetName;
    avatarClickTimer = setTimeout(() => { avatarClickTimer = null; lastAvatarClickTarget = null; openCharTagsModal(profileKey); }, 260);
  });

  p$('#fx-scroll-bottom-btn').on('click', () => { $area.animate({ scrollTop: $area[0].scrollHeight }, 200); p$('#fx-scroll-bottom-btn').removeClass('is-show'); });

  p$('#fx-input')
    .on('touchstart mousedown', () => snapshotNearBottom(doc))
    .on('focus', () => {
      closePlusDrawer();
      if (!fxWasNearBottom || uiState.batchMode) return;
      doForceScroll();
      setTimeout(() => { if (fxWasNearBottom && !uiState.batchMode) doForceScroll(); }, 120);
      setTimeout(() => { if (fxWasNearBottom && !uiState.batchMode) doForceScroll(); }, 320);
    })
    .on('input', function () {
      this.style.height = 'auto';
      const nextH = Math.min(this.scrollHeight, 116);
      this.style.height = nextH + 'px';
      this.style.overflowY = this.scrollHeight > 116 ? 'auto' : 'hidden';
      if (fxWasNearBottom) doForceScroll();
      updateSendButtonIcon();
    })
    .on('keydown', function (e) {
      if (handleMentionKeydown(e, this)) return;
      if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); p$('#fx-send-btn').trigger('click'); }
    });

  p$('#fx-emoji-toggle').on('click', function (e) {
    e.stopPropagation();
    const $ep = p$('#fx-emoji-panel');
    if ($ep.is(':visible') && !$ep.hasClass('is-moments-picker')) {
      fxRestoreEmojiPanelToChat();
      return;
    }
    fxRestoreEmojiPanelToChat();
    closeMentionPopup();
    closePlusDrawer();
    uiState.emojiManageMode = false;
    fxOpenAnchoredEmojiPanel(this, () => fxRenderEmojiPanel(uiState.currentChatChar));
  });
  disposables.listen(doc, 'click', (e) => {
    if (!p$(e.target).closest('#fx-mention-panel, #fx-input').length) closeMentionPopup();
  });

  bindChatMentionEvents();
  bindChatComposerEvents();
  bindChatSendAndBatchBar(doc, p$);

  const handleViewportResize = () => {
    if (!uiState.currentChatChar || uiState.batchMode || !fxWasNearBottom) return;
    doForceScroll();
    setTimeout(() => { if (fxWasNearBottom && !uiState.batchMode) doForceScroll(); }, 140);
  };
  if (hw.visualViewport) {
    disposables.listen(hw.visualViewport, 'resize', handleViewportResize);
  }
  disposables.listen(hw, 'resize', handleViewportResize);
}
