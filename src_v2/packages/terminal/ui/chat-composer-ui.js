/**
 * @file chat-composer-ui.js
 * @description 飞讯底部方案 A 扩展抽屉（+）、附件预览条、发送照片弹窗（文字照片+可选本地实图）与发送位置弹窗
 */

import { DisposableStore, escHtml } from '../../../shared/utils/dom.js';
import { getJQ, getPlayerName } from '../core/host-env.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { getCurrentWorldPlace, getDisplayName } from '../core/time-quote.js';
import { uiState, uiHooks } from '../core/state.js';
import { compressLocalImageFile, loadMomentMediaUrl } from '../core/moments-media.js';
import { openModal, closeModal } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { closeMentionPopup } from './chat-mention-ui.js';
import { fxCloseEmojiPanel } from './emoji-panel-ui.js';
import {
  registerReplyToken, registerPhotoToken, registerLocationToken,
  registerShareToken, hasRegisteredInlineTokens,
} from './composer-tokens.js';
import { insertBlockTokenAtCaret } from './composer-draft.js';
import { openTransferFlow, openRedPacketFlow } from './payment-ui.js';
import { COMPOSER_REDPACKET_SVG } from './payment-icons.js';

let composerStore = null;

function revokeBlobUrl(url) {
  if (url && String(url).startsWith('blob:')) {
    try { URL.revokeObjectURL(url); } catch { /* ignore */ }
  }
}

function revokeAttachmentPreview(att) {
  if (att && !att.imageId) revokeBlobUrl(att.previewUrl);
}

export function closePlusDrawer() {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-plus-drawer').removeClass('is-open');
  p$('#fx-plus-toggle').removeClass('is-open');
}

/** 兼容旧调用点（转账与红包已固定拆为独立按钮） */
export function syncPaymentTile() {}

export function togglePlusDrawer(forceOpen) {
  const p$ = getJQ();
  if (!p$) return;
  const $drawer = p$('#fx-plus-drawer');
  const next = typeof forceOpen === 'boolean' ? forceOpen : !$drawer.hasClass('is-open');
  if (next) {
    fxCloseEmojiPanel(false);
    closeMentionPopup();
  }
  $drawer.toggleClass('is-open', next);
  p$('#fx-plus-toggle').toggleClass('is-open', next);
}

export function renderPendingAttachmentBar() {
  const p$ = getJQ();
  if (!p$) return;
  const $bar = p$('#fx-attach-bar');
  const att = uiState.pendingAttachment;
  if (!att || (att.charKey && att.charKey !== uiState.currentChatChar)) {
    $bar.hide().empty();
    uiHooks.updateSendButtonIcon();
    return;
  }

  let thumbHtml = '';
  let titleText = '';
  let subText = '';
  if (att.type === 'photo') {
    thumbHtml = att.previewUrl
      ? `<img class="fx-att-thumb-img" src="${escHtml(att.previewUrl)}" loading="lazy" decoding="async" alt="">`
      : '<span class="fx-att-thumb-ico is-photo"><i class="fa-solid fa-camera"></i></span>';
    titleText = att.place ? `照片 · ${att.place}` : '照片';
    subText = att.desc || '本地图片';
  } else if (att.type === 'location') {
    thumbHtml = '<span class="fx-att-thumb-ico is-loc"><i class="fa-solid fa-location-dot"></i></span>';
    titleText = '位置';
    subText = att.place || '';
  } else if (att.type === 'share' && att.share) {
    const isForum = att.share.kind === 'forum';
    thumbHtml = `<span class="fx-att-thumb-ico is-share"><i class="fa-solid ${isForum ? 'fa-comments' : 'fa-compass'}"></i></span>`;
    titleText = isForum ? `帖子 · ${att.share.sourceLabel || '索拉论坛'}` : `动态 · ${att.share.authorName || '好友动态'}`;
    subText = isForum ? `《${att.share.title || '帖子'}》` : (att.share.snippet || '分享了一条动态');
  }

  $bar
    .html(
      `${thumbHtml}` +
      `<div class="fx-att-info"><div class="fx-att-title">${escHtml(titleText)}</div><div class="fx-att-sub">${escHtml(subText)}</div></div>` +
      `<button type="button" class="fx-att-close" id="fx-attach-clear" title="移除附件" aria-label="移除附件"><i class="fa-solid fa-xmark"></i></button>`
    )
    .css('display', 'flex');
  uiHooks.updateSendButtonIcon();
}

export function clearPendingAttachment(keepPreview = false) {
  if (!keepPreview) revokeAttachmentPreview(uiState.pendingAttachment);
  uiState.pendingAttachment = null;
  renderPendingAttachmentBar();
}

export function setPendingAttachment(att) {
  if (uiState.pendingAttachment && uiState.pendingAttachment !== att) revokeAttachmentPreview(uiState.pendingAttachment);
  const next = att ? { ...att, charKey: uiState.currentChatChar } : null;
  uiState.pendingAttachment = next;
  renderPendingAttachmentBar();
  if (next && next.type === 'photo' && next.imageId && !next.previewUrl) {
    loadMomentMediaUrl(next.imageId)
      .then((url) => {
        if (url && uiState.pendingAttachment === next) { next.previewUrl = url; renderPendingAttachmentBar(); }
      })
      .catch(() => {});
  }
}

export function demoteTopBarsIntoInput() {
  const p$ = getJQ();
  if (!p$) return false;
  const inputEl = p$('#fx-input')[0];
  if (!inputEl) return false;
  const ck = uiState.currentChatChar;
  const att = uiState.pendingAttachment && (!uiState.pendingAttachment.charKey || uiState.pendingAttachment.charKey === ck) ? uiState.pendingAttachment : null;
  const rep = uiState.pendingReply && uiState.pendingReply.charKey === ck ? uiState.pendingReply : null;
  if (!att && !rep) return false;

  const val = String(inputEl.value || '');
  const oldCaret = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : val.length;
  let replyPrefix = '';
  if (rep) {
    const senderDisplay = rep.senderName === getPlayerName() ? getPlayerName() : getDisplayName(rep.senderName);
    replyPrefix = `${registerReplyToken({ ...rep, senderDisplay }).text} `;
    uiState.pendingReply = null;
    p$('#fx-reply-bar').hide();
    p$('#fx-reply-bar-text').text('');
  }

  let prepend = '';
  if (att) {
    const tok = att.type === 'photo'
      ? registerPhotoToken(att)
      : att.type === 'share'
        ? registerShareToken(att.share)
        : registerLocationToken(att.place || '');
    clearPendingAttachment(true);
    prepend = `${replyPrefix}${tok.text}${val.startsWith('\n') ? '' : '\n'}`;
  } else if (replyPrefix) {
    prepend = replyPrefix;
  }

  if (prepend) {
    inputEl.value = prepend + val;
    const nextCaret = oldCaret + prepend.length;
    try { inputEl.setSelectionRange(nextCaret, nextCaret); } catch { /* ignore */ }
  }
  return true;
}

function shouldUseTopAttachBar(targetType, { allowReplaceSameType = true } = {}) {
  const p$ = getJQ();
  if (!p$ || !p$('#fx-input')[0]) return false;
  const val = String(p$('#fx-input').val() || '');
  if (val.trim() || hasRegisteredInlineTokens(val)) return false;
  const ck = uiState.currentChatChar;
  const cur = uiState.pendingAttachment && (!uiState.pendingAttachment.charKey || uiState.pendingAttachment.charKey === ck) ? uiState.pendingAttachment : null;
  return !cur || (allowReplaceSameType && cur.type === targetType);
}

export function commitComposerAttachment(p$, type, attPayload, tokenMaker, opts = {}) {
  const jq = p$ || getJQ();
  const inputEl = jq ? jq('#fx-input')[0] : null;
  if (!inputEl || shouldUseTopAttachBar(type, opts)) {
    setPendingAttachment(attPayload);
    return;
  }
  demoteTopBarsIntoInput();
  const tok = tokenMaker();
  insertBlockTokenAtCaret(inputEl, tok.text);
  if (typeof inputEl.dispatchEvent === 'function') {
    inputEl.dispatchEvent(typeof Event === 'function' ? new Event('input', { bubbles: true }) : { type: 'input', bubbles: true });
  }
  uiHooks.updateSendButtonIcon?.();
}

export function commitShareAttachment(sharePayload) {
  if (!sharePayload) return;
  const inputEl = getJQ()?.('#fx-input')[0];
  if (inputEl) {
    const end = String(inputEl.value || '').length;
    try { inputEl.setSelectionRange(end, end); } catch { /* ignore */ }
  }
  commitComposerAttachment(
    getJQ(),
    'share',
    { type: 'share', share: sharePayload },
    () => registerShareToken(sharePayload),
    { allowReplaceSameType: false }
  );
}

export function openChatPhotoModal() {
  const p$ = getJQ();
  if (!p$) return;
  closePlusDrawer();

  const worldPlace = getCurrentWorldPlace();
  const canUseTop = shouldUseTopAttachBar('photo');
  const existing = canUseTop && uiState.pendingAttachment?.type === 'photo' ? uiState.pendingAttachment : null;
  let stagedBlob = existing?.blob || null;
  let stagedPreviewUrl = existing?.previewUrl || '';
  let stagedImageId = existing?.imageId || '';
  let modalOwnedPreview = false;
  let keepBlobOnClose = false;
  let focusTid = null;
  const modalId = 'fx-chat-photo-modal';
  const modalStore = new DisposableStore();

  const worldBtnHtml = worldPlace
    ? `<button type="button" class="fx-cp-quick-loc" id="fx-cp-use-world" title="填入当前位置"><i class="fa-solid fa-location-dot"></i><span>${escHtml(worldPlace)}</span></button>`
    : '';

  const modal = openModal({
    id: modalId,
    title: '发送照片',
    bodyHtml:
      `<div class="fx-cp-field"><label class="fx-cp-lbl" for="fx-cp-desc">画面描述</label><textarea id="fx-cp-desc" class="fx-cp-textarea" rows="3" maxlength="200" placeholder="描述你想拍下的画面，例如：桌上刚端上来的今州烩，还冒着热气">${escHtml(existing?.desc || '')}</textarea></div>` +
      `<div class="fx-cp-field"><div class="fx-cp-lbl-row"><label class="fx-cp-lbl" for="fx-cp-place">拍摄地点（选填）</label>${worldBtnHtml}</div><input type="text" id="fx-cp-place" class="fx-set-input" maxlength="40" value="${escHtml(existing?.place || '')}" placeholder="留空则不显示地点"></div>` +
      `<div class="fx-cp-field"><div class="fx-cp-lbl-row"><span class="fx-cp-lbl">附带本地图片（选填）</span><button type="button" class="fx-cp-pick-btn" id="fx-cp-pick-img"><i class="fa-regular fa-image"></i><span>选择图片</span></button><input type="file" id="fx-cp-file" accept="image/png,image/jpeg,image/webp,image/gif"></div><div class="fx-cp-preview-box${stagedPreviewUrl ? '' : ' is-hidden'}" id="fx-cp-preview-box"><img id="fx-cp-preview-img" src="${escHtml(stagedPreviewUrl)}" loading="lazy" decoding="async" alt=""><span class="fx-cp-preview-tip">将直接展示该图片，画面描述会同步给角色以理解照片内容</span><button type="button" class="fx-cp-preview-rm" id="fx-cp-remove-img" title="移除本地图片"><i class="fa-solid fa-xmark"></i></button></div></div>`,
    footerHtml: '<button type="button" class="fx-set-done fx-cp-confirm">添加到输入框</button>',
    disposables: modalStore,
    onClose: () => {
      if (focusTid) { clearTimeout(focusTid); focusTid = null; }
      if (!keepBlobOnClose && modalOwnedPreview) revokeBlobUrl(stagedPreviewUrl);
      modalStore.dispose();
    },
  });
  if (!modal?.el) return;
  const $m = p$(modal.el);
  $m.find('.fx-modal-content').addClass('fx-cp-shell');
  $m.find('.fx-modal-body').addClass('fx-cp-body');
  focusTid = setTimeout(() => { focusTid = null; p$('#fx-cp-desc')[0]?.focus(); }, 80);

  const listen = (sel, evt, fn) => { const el = modal.el.querySelector(sel); if (el) modalStore.listen(el, evt, fn); };
  listen('#fx-cp-use-world', 'click', () => { p$('#fx-cp-place').val(worldPlace); });
  listen('#fx-cp-pick-img', 'click', () => { p$('#fx-cp-file')[0]?.click(); });
  listen('#fx-cp-file', 'change', async (e) => {
    const inp = e.currentTarget;
    const file = inp?.files?.[0];
    if (inp) inp.value = '';
    if (!file) return;
    try {
      const { blob, previewUrl } = await compressLocalImageFile(file, { maxSide: 720, quality: 0.85 });
      if (modalOwnedPreview) revokeBlobUrl(stagedPreviewUrl);
      stagedBlob = blob; stagedPreviewUrl = previewUrl; stagedImageId = ''; modalOwnedPreview = true;
      p$('#fx-cp-preview-img').attr('src', previewUrl);
      p$('#fx-cp-preview-box').removeClass('is-hidden');
    } catch (err) {
      showToast(err?.message || '图片处理失败', { type: 'error' });
    }
  });
  listen('#fx-cp-remove-img', 'click', () => {
    if (modalOwnedPreview) revokeBlobUrl(stagedPreviewUrl);
    stagedBlob = null; stagedPreviewUrl = ''; stagedImageId = ''; modalOwnedPreview = false;
    p$('#fx-cp-preview-img').attr('src', '');
    p$('#fx-cp-preview-box').addClass('is-hidden');
  });
  listen('.fx-cp-confirm', 'click', () => {
    const desc = String(p$('#fx-cp-desc').val() || '').trim();
    const place = String(p$('#fx-cp-place').val() || '').trim();
    if (!desc && !stagedBlob && !stagedImageId) { showToast('请填写画面描述，或选择一张本地图片', { type: 'warning' }); return; }
    const payload = { type: 'photo', desc: desc || '一张随手拍下的照片', place, blob: stagedBlob, previewUrl: stagedPreviewUrl, imageId: stagedImageId };
    commitComposerAttachment(p$, 'photo', payload, () => registerPhotoToken(payload));
    keepBlobOnClose = true;
    closeModal(modalId);
    try { p$('#fx-input')[0]?.focus(); } catch { /* ignore */ }
  });
}

export function openChatLocationModal() {
  const p$ = getJQ();
  if (!p$) return;
  closePlusDrawer();

  const worldPlace = getCurrentWorldPlace();
  const canUseTop = shouldUseTopAttachBar('location');
  const existing = canUseTop && uiState.pendingAttachment?.type === 'location' ? uiState.pendingAttachment : null;
  const worldCardHtml = worldPlace
    ? `<button type="button" class="fx-cl-world-btn" id="fx-cl-world-pick"><span class="fx-cl-world-ico"><i class="fa-solid fa-location-crosshairs"></i></span><span class="fx-cl-world-meta"><span class="fx-cl-world-lbl">当前位置</span><span class="fx-cl-world-val">${escHtml(worldPlace)}</span></span><span class="fx-cl-world-act">一键选用</span></button>`
    : '';
  const fillBtnHtml = worldPlace
    ? `<button type="button" class="fx-cp-quick-loc" id="fx-cl-fill-world" title="填入当前位置再编辑"><i class="fa-solid fa-location-dot"></i><span>填入当前位置</span></button>`
    : '';

  const modalId = 'fx-chat-loc-modal';
  const modalStore = new DisposableStore();
  let focusTid = null;
  const modal = openModal({
    id: modalId,
    title: '发送位置',
    bodyHtml: `${worldCardHtml}<div class="fx-cp-field"><div class="fx-cp-lbl-row"><label class="fx-cp-lbl" for="fx-cl-input">自定义位置</label>${fillBtnHtml}</div><input type="text" id="fx-cl-input" class="fx-set-input" maxlength="60" value="${escHtml(existing?.place || '')}" placeholder="例如：今州城·攀花饭馆"></div>`,
    footerHtml: '<button type="button" class="fx-set-done fx-cl-confirm">添加到输入框</button>',
    disposables: modalStore,
    onClose: () => { if (focusTid) { clearTimeout(focusTid); focusTid = null; } modalStore.dispose(); },
  });
  if (!modal?.el) return;
  const $m = p$(modal.el);
  $m.find('.fx-modal-content').addClass('fx-cp-shell');
  $m.find('.fx-modal-body').addClass('fx-cp-body');
  focusTid = setTimeout(() => { focusTid = null; p$('#fx-cl-input')[0]?.focus(); }, 80);

  const commitPlace = (place) => {
    const clean = String(place || '').trim();
    if (!clean) { showToast('请输入位置名称', { type: 'warning' }); return; }
    commitComposerAttachment(p$, 'location', { type: 'location', place: clean }, () => registerLocationToken(clean));
    closeModal(modalId);
    try { p$('#fx-input')[0]?.focus(); } catch { /* ignore */ }
  };

  const listen = (sel, evt, fn) => { const el = modal.el.querySelector(sel); if (el) modalStore.listen(el, evt, fn); };
  listen('#fx-cl-world-pick', 'click', () => commitPlace(worldPlace));
  listen('#fx-cl-fill-world', 'click', () => {
    p$('#fx-cl-input').val(worldPlace);
    try { p$('#fx-cl-input')[0]?.focus(); } catch { /* ignore */ }
  });
  listen('.fx-cl-confirm', 'click', () => commitPlace(p$('#fx-cl-input').val()));
  listen('#fx-cl-input', 'keydown', (ev) => { if (ev.key === 'Enter') { ev.preventDefault(); commitPlace(p$('#fx-cl-input').val()); } });
}

export function bindChatComposerEvents(disposables = null) {
  const p$ = getJQ();
  if (!p$) return;

  composerStore?.dispose();
  const store = new DisposableStore();
  composerStore = store;
  registerRuntimeResettable('terminal:chat-composer:session', () => {
    clearPendingAttachment(false);
    closePlusDrawer();
  }, { scope: 'chat_changed' });
  registerRuntimeResettable('terminal:chat-composer', () => {
    composerStore?.dispose();
    composerStore = null;
  }, { scope: 'teardown' });
  if (disposables?.add) disposables.add(() => store.dispose());

  const listenSel = (sel, evt, fn) => { const el = p$(sel)[0]; if (el) store.listen(el, evt, fn); };
  listenSel('#fx-plus-toggle', 'click', (e) => { e.stopPropagation(); togglePlusDrawer(); });
  listenSel('#fx-plus-photo-btn', 'click', (e) => { e.stopPropagation(); openChatPhotoModal(); });
  listenSel('#fx-plus-loc-btn', 'click', (e) => { e.stopPropagation(); openChatLocationModal(); });
  const rpIco = p$('#fx-plus-redpacket-btn .fx-plus-tile-ico')[0];
  if (rpIco) rpIco.innerHTML = COMPOSER_REDPACKET_SVG;
  listenSel('#fx-plus-transfer-btn', 'click', (e) => {
    e.stopPropagation();
    closePlusDrawer();
    const key = uiState.currentChatChar;
    if (key) openTransferFlow({ chatKey: key, source: 'chat' });
  });
  listenSel('#fx-plus-redpacket-btn', 'click', (e) => {
    e.stopPropagation();
    closePlusDrawer();
    const key = uiState.currentChatChar;
    if (key) openRedPacketFlow({ chatKey: key, source: 'chat' });
  });
  listenSel('#fx-attach-bar', 'click', (e) => {
    if (e.target?.closest?.('#fx-attach-clear')) { e.stopPropagation(); clearPendingAttachment(); }
  });
  listenSel('#fx-chat-area', 'click', () => closePlusDrawer());
}
