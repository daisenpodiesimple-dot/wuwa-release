/**
 * @file chat-composer-ui.js
 * @description 飞讯底部方案 A 扩展抽屉（+）、附件预览条、发送照片弹窗（文字照片+可选本地实图）与发送位置弹窗
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { getJQ, notify, getPlayerName } from '../core/host-env.js';
import { getCurrentWorldPlace, getDisplayName } from '../core/time-quote.js';
import { uiState, uiHooks } from '../core/state.js';
import {
  compressLocalImageFile,
  loadMomentMediaUrl,
} from '../core/moments-media.js';
import { CLOSE_X_SVG, closeFxModal, createDynamicModal } from './kit/overlay.js';
import { closeMentionPopup } from './chat-mention-ui.js';
import {
  registerReplyToken,
  registerPhotoToken,
  registerLocationToken,
  hasRegisteredInlineTokens,
} from './composer-tokens.js';
import { insertBlockTokenAtCaret } from './composer-draft.js';
import { openTransferPage, openRedPacketPage } from './payment-ui.js';
import { COMPOSER_TRANSFER_SVG, buildWechatRedPacketSvg } from './payment-icons.js';

function revokeAttachmentPreview(att) {
  if (att && !att.imageId && att.previewUrl && att.previewUrl.startsWith('blob:')) {
    try { URL.revokeObjectURL(att.previewUrl); } catch { /* ignore */ }
  }
}

export function closePlusDrawer() {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-plus-drawer').removeClass('is-open');
  p$('#fx-plus-toggle').removeClass('is-open');
}

export function togglePlusDrawer(forceOpen) {
  const p$ = getJQ();
  if (!p$) return;
  const $drawer = p$('#fx-plus-drawer');
  const next = typeof forceOpen === 'boolean' ? forceOpen : !$drawer.hasClass('is-open');
  if (next) {
    p$('#fx-emoji-panel').hide();
    closeMentionPopup();
    const isGroup = Boolean(uiState.currentChatChar && String(uiState.currentChatChar).startsWith('group_'));
    p$('#fx-plus-pay-lbl').text(isGroup ? '红包' : '转账');
    p$('#fx-plus-pay-ico').html(
      isGroup ? buildWechatRedPacketSvg(24, 27) : COMPOSER_TRANSFER_SVG
    );
  }
  $drawer.toggleClass('is-open', next);
  p$('#fx-plus-toggle').toggleClass('is-open', next);
}

/**
 * 渲染输入框上方的待发送附件预览条（照片 / 位置）
 */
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
      ? `<img class="fx-att-thumb-img" src="${escHtml(att.previewUrl)}" alt="">`
      : '<span class="fx-att-thumb-ico is-photo"><i class="fa-solid fa-camera"></i></span>';
    titleText = att.place ? `照片 · ${att.place}` : '照片';
    subText = att.desc || '本地图片';
  } else if (att.type === 'location') {
    thumbHtml = '<span class="fx-att-thumb-ico is-loc"><i class="fa-solid fa-location-dot"></i></span>';
    titleText = '位置';
    subText = att.place || '';
  }

  $bar
    .html(
      `${thumbHtml}` +
        `<div class="fx-att-info">` +
          `<div class="fx-att-title">${escHtml(titleText)}</div>` +
          `<div class="fx-att-sub">${escHtml(subText)}</div>` +
        `</div>` +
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
  if (uiState.pendingAttachment && uiState.pendingAttachment !== att) {
    revokeAttachmentPreview(uiState.pendingAttachment);
  }
  const next = att ? { ...att, charKey: uiState.currentChatChar } : null;
  uiState.pendingAttachment = next;
  renderPendingAttachmentBar();
  if (next && next.type === 'photo' && next.imageId && !next.previewUrl) {
    loadMomentMediaUrl(next.imageId)
      .then((url) => {
        if (url && uiState.pendingAttachment === next) {
          next.previewUrl = url;
          renderPendingAttachmentBar();
        }
      })
      .catch(() => {});
  }
}

/**
 * 将顶部预览条（#fx-attach-bar / #fx-reply-bar）无损降落到 #fx-input 第 1 行令牌中，
 * 确保切换为多行/多条模式时绝对不乱序、不打架
 */
export function demoteTopBarsIntoInput() {
  const p$ = getJQ();
  if (!p$) return false;
  const inputEl = p$('#fx-input')[0];
  if (!inputEl) return false;
  const ck = uiState.currentChatChar;
  const att =
    uiState.pendingAttachment && (!uiState.pendingAttachment.charKey || uiState.pendingAttachment.charKey === ck)
      ? uiState.pendingAttachment
      : null;
  const rep =
    uiState.pendingReply && uiState.pendingReply.charKey === ck ? uiState.pendingReply : null;
  if (!att && !rep) return false;

  const val = String(inputEl.value || '');
  const oldCaret = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : val.length;
  let replyPrefix = '';
  if (rep) {
    const senderDisplay =
      rep.senderName === getPlayerName() ? getPlayerName() : getDisplayName(rep.senderName);
    replyPrefix = `${registerReplyToken({ ...rep, senderDisplay }).text} `;
    uiState.pendingReply = null;
    p$('#fx-reply-bar').hide();
    p$('#fx-reply-bar-text').text('');
  }

  let prepend = '';
  if (att) {
    const tok =
      att.type === 'photo'
        ? registerPhotoToken(att)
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

function shouldUseTopAttachBar(targetType) {
  const p$ = getJQ();
  if (!p$) return false;
  const val = String(p$('#fx-input').val() || '');
  if (val.trim() || hasRegisteredInlineTokens(val)) return false;
  const ck = uiState.currentChatChar;
  const cur =
    uiState.pendingAttachment && (!uiState.pendingAttachment.charKey || uiState.pendingAttachment.charKey === ck)
      ? uiState.pendingAttachment
      : null;
  return !cur || cur.type === targetType;
}

/**
 * 打开「发送照片」轻弹窗（默认文字照片，可选附加本地实图 + 一句画面说明 + 可选拍摄地点）
 */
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

  const worldBtnHtml = worldPlace
    ? `<button type="button" class="fx-cp-quick-loc" id="fx-cp-use-world" title="填入当前位置"><i class="fa-solid fa-location-dot"></i><span>${escHtml(worldPlace)}</span></button>`
    : '';

  const $m = createDynamicModal({
    id: 'fx-chat-photo-modal',
    title: '发送照片',
    bodyHtml:
      `<div class="fx-cp-field">` +
        `<label class="fx-cp-lbl" for="fx-cp-desc">画面描述</label>` +
        `<textarea id="fx-cp-desc" class="fx-cp-textarea" rows="3" maxlength="200" placeholder="描述你想拍下的画面，例如：桌上刚端上来的今州烩，还冒着热气">${escHtml(existing?.desc || '')}</textarea>` +
      `</div>` +
      `<div class="fx-cp-field">` +
        `<div class="fx-cp-lbl-row">` +
          `<label class="fx-cp-lbl" for="fx-cp-place">拍摄地点（选填）</label>` +
          worldBtnHtml +
        `</div>` +
        `<input type="text" id="fx-cp-place" class="fx-set-input" maxlength="40" value="${escHtml(existing?.place || '')}" placeholder="留空则不显示地点">` +
      `</div>` +
      `<div class="fx-cp-field">` +
        `<div class="fx-cp-lbl-row">` +
          `<span class="fx-cp-lbl">附带本地图片（选填）</span>` +
          `<button type="button" class="fx-cp-pick-btn" id="fx-cp-pick-img"><i class="fa-regular fa-image"></i><span>选择图片</span></button>` +
          `<input type="file" id="fx-cp-file" accept="image/png,image/jpeg,image/webp,image/gif" style="display:none;">` +
        `</div>` +
        `<div class="fx-cp-preview-box" id="fx-cp-preview-box" style="display:${stagedPreviewUrl ? 'flex' : 'none'};">` +
          `<img id="fx-cp-preview-img" src="${escHtml(stagedPreviewUrl)}" alt="">` +
          `<span class="fx-cp-preview-tip">将直接展示该图片，画面描述会同步给角色以理解照片内容</span>` +
          `<button type="button" class="fx-cp-preview-rm" id="fx-cp-remove-img" title="移除本地图片"><i class="fa-solid fa-xmark"></i></button>` +
        `</div>` +
      `</div>`,
    footerHtml: '<button type="button" class="fx-set-done fx-cp-confirm">添加到输入框</button>',
    onClose: () => {
      if (!keepBlobOnClose && modalOwnedPreview && stagedPreviewUrl.startsWith('blob:')) {
        try { URL.revokeObjectURL(stagedPreviewUrl); } catch { /* ignore */ }
      }
    },
  });
  if (!$m) return;
  $m.find('.fx-modal-content').addClass('fx-cp-shell');
  $m.find('.fx-modal-body').addClass('fx-cp-body');
  setTimeout(() => p$('#fx-cp-desc')[0]?.focus(), 80);

  $m.find('#fx-cp-use-world').on('click', () => { p$('#fx-cp-place').val(worldPlace); });
  $m.find('#fx-cp-pick-img').on('click', () => { p$('#fx-cp-file')[0]?.click(); });
  $m.find('#fx-cp-file').on('change', async function () {
    const file = this.files && this.files[0];
    this.value = '';
    if (!file) return;
    try {
      const { blob, previewUrl } = await compressLocalImageFile(file, { maxSide: 720, quality: 0.85 });
      if (modalOwnedPreview && stagedPreviewUrl.startsWith('blob:')) {
        try { URL.revokeObjectURL(stagedPreviewUrl); } catch { /* ignore */ }
      }
      stagedBlob = blob;
      stagedPreviewUrl = previewUrl;
      stagedImageId = '';
      modalOwnedPreview = true;
      p$('#fx-cp-preview-img').attr('src', previewUrl);
      p$('#fx-cp-preview-box').css('display', 'flex');
    } catch (err) {
      notify('error', err?.message || '图片处理失败');
    }
  });
  $m.find('#fx-cp-remove-img').on('click', () => {
    if (modalOwnedPreview && stagedPreviewUrl.startsWith('blob:')) {
      try { URL.revokeObjectURL(stagedPreviewUrl); } catch { /* ignore */ }
    }
    stagedBlob = null;
    stagedPreviewUrl = '';
    stagedImageId = '';
    modalOwnedPreview = false;
    p$('#fx-cp-preview-img').attr('src', '');
    p$('#fx-cp-preview-box').hide();
  });

  $m.find('.fx-cp-confirm').on('click', () => {
    const desc = String(p$('#fx-cp-desc').val() || '').trim();
    const place = String(p$('#fx-cp-place').val() || '').trim();
    if (!desc && !stagedBlob && !stagedImageId) {
      notify('warning', '请填写画面描述，或选择一张本地图片');
      return;
    }
    const photoPayload = {
      type: 'photo',
      desc: desc || '一张随手拍下的照片',
      place,
      blob: stagedBlob,
      previewUrl: stagedPreviewUrl,
      imageId: stagedImageId,
    };
    if (shouldUseTopAttachBar('photo')) {
      setPendingAttachment(photoPayload);
    } else {
      demoteTopBarsIntoInput();
      const inputEl = p$('#fx-input')[0];
      const tok = registerPhotoToken(photoPayload);
      if (inputEl) {
        insertBlockTokenAtCaret(inputEl, tok.text);
        p$(inputEl).trigger('input');
      }
    }
    keepBlobOnClose = true;
    closeFxModal($m, { remove: true });
    try { p$('#fx-input')[0]?.focus(); } catch { /* ignore */ }
  });
}

/**
 * 打开「发送位置」轻弹窗（支持一键使用当前世界位置，或输入自定义位置）
 */
export function openChatLocationModal() {
  const p$ = getJQ();
  if (!p$) return;
  closePlusDrawer();

  const worldPlace = getCurrentWorldPlace();
  const canUseTop = shouldUseTopAttachBar('location');
  const existing = canUseTop && uiState.pendingAttachment?.type === 'location' ? uiState.pendingAttachment : null;
  const worldCardHtml = worldPlace
    ? `<button type="button" class="fx-cl-world-btn" id="fx-cl-world-pick">` +
        `<span class="fx-cl-world-ico"><i class="fa-solid fa-location-crosshairs"></i></span>` +
        `<span class="fx-cl-world-meta"><span class="fx-cl-world-lbl">当前位置</span><span class="fx-cl-world-val">${escHtml(worldPlace)}</span></span>` +
        `<span class="fx-cl-world-act">一键选用</span>` +
      `</button>`
    : '';
  const fillBtnHtml = worldPlace
    ? `<button type="button" class="fx-cp-quick-loc" id="fx-cl-fill-world" title="填入当前位置再编辑"><i class="fa-solid fa-location-dot"></i><span>填入当前位置</span></button>`
    : '';

  const $m = createDynamicModal({
    id: 'fx-chat-loc-modal',
    title: '发送位置',
    bodyHtml:
      `${worldCardHtml}` +
      `<div class="fx-cp-field">` +
        `<div class="fx-cp-lbl-row">` +
          `<label class="fx-cp-lbl" for="fx-cl-input">自定义位置</label>` +
          fillBtnHtml +
        `</div>` +
        `<input type="text" id="fx-cl-input" class="fx-set-input" maxlength="60" value="${escHtml(existing?.place || '')}" placeholder="例如：今州城·攀花饭馆">` +
      `</div>`,
    footerHtml: '<button type="button" class="fx-set-done fx-cl-confirm">添加到输入框</button>',
  });
  if (!$m) return;
  $m.find('.fx-modal-content').addClass('fx-cp-shell');
  $m.find('.fx-modal-body').addClass('fx-cp-body');
  setTimeout(() => p$('#fx-cl-input')[0]?.focus(), 80);

  const commitPlace = (place) => {
    const clean = String(place || '').trim();
    if (!clean) { notify('warning', '请输入位置名称'); return; }
    if (shouldUseTopAttachBar('location')) {
      setPendingAttachment({ type: 'location', place: clean });
    } else {
      demoteTopBarsIntoInput();
      const inputEl = p$('#fx-input')[0];
      const tok = registerLocationToken(clean);
      if (inputEl) {
        insertBlockTokenAtCaret(inputEl, tok.text);
        p$(inputEl).trigger('input');
      }
    }
    closeFxModal($m, { remove: true });
    try { p$('#fx-input')[0]?.focus(); } catch { /* ignore */ }
  };

  $m.find('#fx-cl-world-pick').on('click', () => commitPlace(worldPlace));
  $m.find('#fx-cl-fill-world').on('click', () => {
    p$('#fx-cl-input').val(worldPlace);
    try { p$('#fx-cl-input')[0]?.focus(); } catch { /* ignore */ }
  });
  $m.find('.fx-cl-confirm').on('click', () => commitPlace(p$('#fx-cl-input').val()));
  $m.find('#fx-cl-input').on('keydown', (ev) => {
    if (ev.key === 'Enter') { ev.preventDefault(); commitPlace(p$('#fx-cl-input').val()); }
  });
}

/**
 * 绑定方案 A 扩展抽屉与附件条事件（照片灯箱关闭由 kit/overlay 统一接管）
 */
export function bindChatComposerEvents() {
  const p$ = getJQ();
  if (!p$) return;

  p$('#fx-plus-toggle').on('click', (e) => {
    e.stopPropagation();
    togglePlusDrawer();
  });
  p$('#fx-plus-photo-btn').on('click', (e) => {
    e.stopPropagation();
    openChatPhotoModal();
  });
  p$('#fx-plus-loc-btn').on('click', (e) => {
    e.stopPropagation();
    openChatLocationModal();
  });
  p$('#fx-plus-pay-btn').on('click', (e) => {
    e.stopPropagation();
    closePlusDrawer();
    const key = uiState.currentChatChar;
    if (!key) return;
    if (String(key).startsWith('group_')) openRedPacketPage(key);
    else openTransferPage(key);
  });
  p$('#fx-attach-bar').on('click', '#fx-attach-clear', (e) => {
    e.stopPropagation();
    clearPendingAttachment();
  });
  p$('#fx-chat-area').on('click', () => { closePlusDrawer(); });
}
