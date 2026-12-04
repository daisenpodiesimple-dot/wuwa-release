/**
 * @file forum-compose-ui.js
 * @description 索拉论坛底部发帖弹窗与刷新选择弹窗控制（相册配图、文字配图、表情插入、话题种子点选/忽略与发帖提交）
 */

import { getJQ, notify } from '../core/host-env.js';
import { syncMomentsToWorldbookIfNeeded } from '../core/worldbook-sync.js';
import { compressLocalImageFile, saveMomentMediaBlob } from '../core/moments-media.js';
import { makeUniqueForumId, getForumConfig, getForumStore } from '../core/forum-store.js';
import { addPlayerForumPost, dismissForumSeed } from '../core/forum-mutations.js';
import { getForumUnlockStatus, getUnlockedForumIds } from '../core/forum-planner.js';
import { requestForumFeed, requestForumPostReplies, hasPendingForumTask } from '../core/forum-engine.js';
import { openFxSheet, closeFxSheet } from './kit/overlay.js';
import { insertEmojiTokenAtCursor } from './composer-tokens.js';
import { fxCloseEmojiPanel, fxOpenScopedEmojiPicker } from './emoji-panel-ui.js';
import { closeForumPersonaSheet, getForumPersona, renderPersonaBars } from './forum-persona-ui.js';
import {
  buildForumRefreshSheetHtml,
  buildForumComposeForumsHtml,
  hydrateForumMediaImages,
} from './forum-render.js';

let composeForum = 'huanglong';
let pendingPhotoBlob = null;
let pendingPhotoPreviewUrl = '';

export function openForumEmojiPicker(targetEl, triggerEl) {
  fxOpenScopedEmojiPicker({
    triggerEl,
    chatKey: 'group_forum',
    context: {
      simpleGroupId: 'guguhetun',
      onPick: (tag) => insertEmojiTokenAtCursor(targetEl, tag),
    },
  });
}

export function setForumComposeForum(fid) {
  if (fid) composeForum = fid;
}

export function clearPendingForumPhoto() {
  pendingPhotoBlob = null;
  if (pendingPhotoPreviewUrl) {
    try { URL.revokeObjectURL(pendingPhotoPreviewUrl); } catch { /* ignore */ }
    pendingPhotoPreviewUrl = '';
  }
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-frm-photo-input').val('');
  p$('#fx-frm-photo-caption').val('');
  p$('#fx-frm-compose-photo-img').attr('src', '');
  p$('#fx-frm-compose-photo-panel').hide();
  p$('#fx-frm-pick-photo').removeClass('is-active');
}

export function clearPendingForumScene() {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-frm-scene-input').val('');
  p$('#fx-frm-compose-scene-panel').hide();
  p$('#fx-frm-pick-scene').removeClass('is-active');
}

export function renderForumSheetOptions() {
  const p$ = getJQ();
  if (!p$) return;
  const store = getForumStore();
  const unlockStatus = getForumUnlockStatus();
  const unlockedIds = getUnlockedForumIds(unlockStatus);
  if (!unlockStatus[composeForum]?.unlocked && unlockedIds.length > 0) {
    composeForum = unlockedIds[0];
  }

  const $refBody = p$('#fx-frm-refresh-body').html(
    buildForumRefreshSheetHtml(unlockStatus, store.pendingSeeds || [])
  );
  hydrateForumMediaImages($refBody[0]);

  const $cRow = p$('#fx-frm-compose-forums').html(
    buildForumComposeForumsHtml(composeForum, unlockStatus)
  );
  hydrateForumMediaImages($cRow[0]);
  renderPersonaBars();
}

export function closeForumSheets() {
  closeForumPersonaSheet();
  closeFxSheet('#fx-frm-refresh-sheet');
  closeFxSheet('#fx-frm-compose-sheet');
  fxCloseEmojiPanel(false);
}

export function isForumSheetOpen() {
  const p$ = getJQ();
  if (!p$) return false;
  return p$('#fx-frm-compose-sheet').hasClass('is-open') || p$('#fx-frm-refresh-sheet').hasClass('is-open');
}

export function openRefreshSheet(presetTopic = '') {
  const p$ = getJQ();
  if (!p$) return;
  if (presetTopic) p$('#fx-frm-refresh-topic').val(presetTopic);
  renderForumSheetOptions();
  openFxSheet('#fx-frm-refresh-sheet');
}

export function openComposeSheet(activeForum = 'all') {
  const p$ = getJQ();
  if (!p$) return;
  const unlockedIds = getUnlockedForumIds();
  if (unlockedIds.length === 0) {
    notify('info', '在任一地区结识至少 3 位好友后即可发帖');
    return;
  }
  if (activeForum !== 'all' && unlockedIds.includes(activeForum)) {
    composeForum = activeForum;
  } else if (!unlockedIds.includes(composeForum)) {
    composeForum = unlockedIds[0];
  }
  renderForumSheetOptions();
  openFxSheet('#fx-frm-compose-sheet');
  setTimeout(() => p$('#fx-frm-compose-title')[0]?.focus(), 200);
}

async function submitComposePost({ onPostCreated }) {
  const p$ = getJQ();
  if (!p$) return;
  const unlockStatus = getForumUnlockStatus();
  if (!unlockStatus[composeForum]?.unlocked) {
    notify('info', '请选择已开放的论坛');
    return;
  }
  const title = String(p$('#fx-frm-compose-title').val() || '').trim();
  const text = String(p$('#fx-frm-compose-text').val() || '').trim();
  const imageCaption = String(p$('#fx-frm-photo-caption').val() || '').trim();
  const scene = pendingPhotoBlob ? '' : String(p$('#fx-frm-scene-input').val() || '').trim();
  if (!title) {
    notify('warning', '请填写帖子标题');
    p$('#fx-frm-compose-title')[0]?.focus();
    return;
  }
  if (!text && !pendingPhotoBlob && !scene) {
    notify('warning', '请填写正文或添加配图');
    p$('#fx-frm-compose-text')[0]?.focus();
    return;
  }
  try {
    let imageId = '';
    if (pendingPhotoBlob) {
      imageId = makeUniqueForumId('frm_img');
      await saveMomentMediaBlob(imageId, pendingPhotoBlob);
    }
    const persona = getForumPersona();
    const post = await addPlayerForumPost({
      forum: composeForum,
      title,
      text,
      author: persona.nickname,
      ip: persona.ip,
      scene,
      imageId,
      imageCaption,
    });
    p$('#fx-frm-compose-title').val('');
    p$('#fx-frm-compose-text').val('').trigger('input');
    clearPendingForumPhoto();
    clearPendingForumScene();
    closeForumSheets();
    syncMomentsToWorldbookIfNeeded().catch(() => {});
    if (typeof onPostCreated === 'function') onPostCreated(post);
    if (getForumConfig().auto_reply_player) {
      await requestForumPostReplies(post.id, { mode: 'post_replies', force: true });
      if (typeof onPostCreated === 'function') onPostCreated(post, true);
    }
  } catch (err) {
    notify('error', err?.message || '发布帖子失败');
  }
}

export function bindForumComposeEvents() {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-frm-compose-sheet').on('fx:closed', () => fxCloseEmojiPanel(false));

  p$('#fx-frm-photo-input').on('change', async function () {
    const file = this.files && this.files[0];
    this.value = '';
    if (!file) return;
    try {
      clearPendingForumScene();
      clearPendingForumPhoto();
      const { blob, previewUrl } = await compressLocalImageFile(file, { maxSide: 720, quality: 0.85 });
      pendingPhotoBlob = blob;
      pendingPhotoPreviewUrl = previewUrl;
      p$('#fx-frm-compose-photo-img').attr('src', previewUrl);
      p$('#fx-frm-compose-photo-panel').css('display', 'flex');
      p$('#fx-frm-pick-photo').addClass('is-active');
    } catch (err) {
      notify('error', err?.message || '图片处理失败');
    }
  });
  p$('#fx-frm-photo-remove').on('click', () => clearPendingForumPhoto());
  p$('#fx-frm-scene-remove').on('click', () => clearPendingForumScene());
}

/** 处理刷新/发帖 Sheet 相关 data-frm-action；命中返回 true */
export async function handleForumSheetAction(act, el, e, { activeForum, onPostCreated }) {
  const p$ = getJQ();
  if (!p$) return false;

  if (act === 'open-refresh') {
    if (hasPendingForumTask(null)) {
      notify('info', '正在刷新论坛帖子，请稍候');
      return true;
    }
    el.classList.remove('is-spin-once');
    void el.offsetWidth;
    el.classList.add('is-spin-once');
    openRefreshSheet('');
    return true;
  }
  if (act === 'close-refresh' || act === 'close-compose') {
    closeForumSheets();
    return true;
  }
  if (act === 'pick-seed') {
    const topic = p$(el).attr('data-topic') || '';
    if (topic) p$('#fx-frm-refresh-topic').val(topic).trigger('focus');
    return true;
  }
  if (act === 'dismiss-seed') {
    e.stopPropagation();
    const shash = p$(el).attr('data-seed-hash') || '';
    if (shash) {
      await dismissForumSeed(shash);
      renderForumSheetOptions();
    }
    return true;
  }
  if (act === 'pick-refresh') {
    if (p$(el).prop('disabled')) return true;
    const forumFilter = p$(el).attr('data-forum') || 'all';
    const ipFilter = p$(el).attr('data-ip') || '';
    const extraTopic = String(p$('#fx-frm-refresh-topic').val() || '').trim();
    p$('#fx-frm-refresh-topic').val('');
    closeForumSheets();
    p$('#fx-frm-fab-refresh').addClass('is-spinning');
    const res = await requestForumFeed({ forumFilter, ipFilter, extraTopic, force: true, silent: false });
    if (res?.skipped) p$('#fx-frm-fab-refresh').removeClass('is-spinning');
    return true;
  }
  if (act === 'open-compose') {
    openComposeSheet(activeForum);
    return true;
  }
  if (act === 'pick-compose-forum') {
    if (p$(el).prop('disabled')) return true;
    composeForum = p$(el).attr('data-forum') || composeForum;
    renderForumSheetOptions();
    return true;
  }
  if (act === 'compose-photo') {
    p$('#fx-frm-photo-input')[0]?.click();
    return true;
  }
  if (act === 'compose-scene') {
    const $panel = p$('#fx-frm-compose-scene-panel');
    if ($panel.is(':visible')) clearPendingForumScene();
    else {
      clearPendingForumPhoto();
      $panel.css('display', 'flex');
      p$('#fx-frm-pick-scene').addClass('is-active');
      setTimeout(() => p$('#fx-frm-scene-input')[0]?.focus(), 30);
    }
    return true;
  }
  if (act === 'compose-emoji') {
    e.stopPropagation();
    openForumEmojiPicker(p$('#fx-frm-compose-text')[0], el);
    return true;
  }
  if (act === 'submit-post') {
    await submitComposePost({ onPostCreated });
    return true;
  }
  return false;
}
