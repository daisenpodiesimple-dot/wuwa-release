/**
 * @file forum-compose-ui.js
 * @description 索拉论坛底部发帖抽屉与刷新选择抽屉控制（基于 dialog / toast / task-runner / DisposableStore）
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { getHostDoc, getJQ } from '../core/host-env.js';
import { syncMomentsToWorldbookIfNeeded } from '../core/worldbook-sync.js';
import { compressLocalImageFile, saveMomentMediaBlob } from '../core/moments-media.js';
import { makeUniqueForumId, getForumConfig, getForumStore } from '../core/forum-store.js';
import { addPlayerForumPost, dismissForumSeed } from '../core/forum-mutations.js';
import { getForumUnlockStatus, getUnlockedForumIds } from '../core/forum-planner.js';
import { requestForumFeed, requestForumPostReplies } from '../core/forum-engine.js';
import { isTaskInFlight } from '../core/services/task-runner.js';
import { openSheet, closeSheet } from './kit/dialog.js';
import { bindRefreshCountSlider, buildRefreshCountSliderHtml, readRefreshCountFrom } from './kit/settings-form.js';
import { showToast } from './kit/toast.js';
import { insertEmojiTokenAtCursor } from './composer-tokens.js';
import { fxCloseEmojiPanel, fxOpenScopedEmojiPicker } from './emoji-panel-ui.js';
import { closeForumPersonaSheet, getForumPersona, renderPersonaBars } from './forum-persona-ui.js';
import { buildForumRefreshSheetHtml, buildForumComposeForumsHtml, hydrateForumMediaImages } from './forum-render.js';

let composeForum = 'huanglong';
let pendingPhotoBlob = null;
let pendingPhotoPreviewUrl = '';
let composeStore = null;
let refreshSliderHandle = null;

const storeTimers = new WeakMap();

/** 登记受 DisposableStore 托管的延时回调，并在触发后自清理集合引用 */
function trackTimer(store, fn, ms) {
  let timers = typeof store?.add === 'function' ? storeTimers.get(store) : null;
  if (typeof store?.add === 'function' && !timers) {
    timers = new Set();
    storeTimers.set(store, timers);
    let disposed = false;
    store.add(() => {
      disposed = true;
      for (const id of timers) clearTimeout(id);
      timers.clear();
      storeTimers.delete(store);
    });
    if (disposed) return null;
  }
  const tid = setTimeout(() => {
    timers?.delete(tid);
    fn();
  }, ms);
  timers?.add(tid);
  return tid;
}

export function openForumEmojiPicker(targetEl, triggerEl) {
  fxOpenScopedEmojiPicker({
    triggerEl,
    chatKey: 'group_forum',
    context: { simpleGroupId: 'guguhetun', onPick: (tag) => insertEmojiTokenAtCursor(targetEl, tag) },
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
  if (!unlockStatus[composeForum]?.unlocked && unlockedIds.length > 0) composeForum = unlockedIds[0];

  const $refBody = p$('#fx-frm-refresh-body').html(buildForumRefreshSheetHtml(unlockStatus, store.pendingSeeds || []));
  hydrateForumMediaImages($refBody[0]);

  const $cRow = p$('#fx-frm-compose-forums').html(buildForumComposeForumsHtml(composeForum, unlockStatus));
  hydrateForumMediaImages($cRow[0]);
  renderPersonaBars();
}

export function closeForumSheets() {
  const doc = getHostDoc();
  closeForumPersonaSheet();
  closeSheet(doc?.getElementById('fx-frm-refresh-sheet') || '#fx-frm-refresh-sheet');
  closeSheet(doc?.getElementById('fx-frm-compose-sheet') || '#fx-frm-compose-sheet');
  fxCloseEmojiPanel(false);
}

export function isForumSheetOpen() {
  const doc = getHostDoc();
  return Boolean(
    doc?.getElementById('fx-frm-compose-sheet')?.classList?.contains('is-open') ||
    doc?.getElementById('fx-frm-refresh-sheet')?.classList?.contains('is-open')
  );
}

export function openRefreshSheet(presetTopic = '') {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$) return;
  if (presetTopic) p$('#fx-frm-refresh-topic').val(presetTopic);
  const defaultCount = getForumConfig().posts_per_refresh;
  const slotEl = doc?.getElementById('fx-frm-refresh-count-slot');
  if (slotEl) {
    slotEl.innerHTML = buildRefreshCountSliderHtml({
      id: 'fx-frm-refresh-count', label: '本次刷新帖子数', min: 1, max: 6, value: defaultCount,
    });
    refreshSliderHandle?.dispose?.();
    refreshSliderHandle = bindRefreshCountSlider(slotEl, { min: 1, max: 6, defaultValue: defaultCount, disposables: composeStore });
  }
  renderForumSheetOptions();
  openSheet('#fx-frm-refresh-sheet', { disposables: composeStore });
}

export function openComposeSheet(activeForum = 'all') {
  const p$ = getJQ();
  if (!p$) return;
  const unlockedIds = getUnlockedForumIds();
  if (unlockedIds.length === 0) {
    showToast('在任一地区结识至少 3 位好友后即可发帖', { type: 'info' });
    return;
  }
  if (activeForum !== 'all' && unlockedIds.includes(activeForum)) composeForum = activeForum;
  else if (!unlockedIds.includes(composeForum)) composeForum = unlockedIds[0];
  renderForumSheetOptions();
  openSheet('#fx-frm-compose-sheet', { disposables: composeStore, onClose: () => fxCloseEmojiPanel(false) });
  trackTimer(composeStore, () => { try { p$('#fx-frm-compose-title')[0]?.focus?.(); } catch { /* ignore */ } }, 200);
}

async function submitComposePost({ onPostCreated }) {
  const p$ = getJQ();
  if (!p$) return;
  if (!getForumUnlockStatus()[composeForum]?.unlocked) {
    showToast('请选择已开放的论坛', { type: 'info' });
    return;
  }
  const title = String(p$('#fx-frm-compose-title').val() || '').trim();
  const text = String(p$('#fx-frm-compose-text').val() || '').trim();
  const imageCaption = String(p$('#fx-frm-photo-caption').val() || '').trim();
  const scene = pendingPhotoBlob ? '' : String(p$('#fx-frm-scene-input').val() || '').trim();
  if (!title) {
    showToast('请填写帖子标题', { type: 'warning' });
    p$('#fx-frm-compose-title')[0]?.focus?.();
    return;
  }
  if (!text && !pendingPhotoBlob && !scene) {
    showToast('请填写正文或添加配图', { type: 'warning' });
    p$('#fx-frm-compose-text')[0]?.focus?.();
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
      forum: composeForum, title, text, author: persona.nickname, ip: persona.ip, scene, imageId, imageCaption,
    });
    p$('#fx-frm-compose-title').val('');
    p$('#fx-frm-compose-text').val('')[0]?.dispatchEvent?.(new Event('input', { bubbles: true }));
    clearPendingForumPhoto();
    clearPendingForumScene();
    closeForumSheets();
    syncMomentsToWorldbookIfNeeded().catch(() => {});
    onPostCreated?.(post);
    if (getForumConfig().auto_reply_player) {
      await requestForumPostReplies(post.id, { mode: 'post_replies', force: true });
      onPostCreated?.(post, true);
    }
  } catch (err) {
    showToast(err?.message || '发布帖子失败', { type: 'error' });
  }
}

export function bindForumComposeEvents(disposables = null) {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc) return;

  composeStore?.dispose?.();
  const store = new DisposableStore();
  composeStore = store;
  if (disposables?.add) disposables.add(() => store.dispose());
  store.add(() => {
    clearPendingForumPhoto();
    refreshSliderHandle?.dispose?.();
    refreshSliderHandle = null;
    if (composeStore === store) composeStore = null;
  });

  const photoInputEl = doc.getElementById('fx-frm-photo-input');
  if (photoInputEl) {
    store.listen(photoInputEl, 'change', async () => {
      const file = photoInputEl.files?.[0];
      photoInputEl.value = '';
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
        showToast(err?.message || '图片处理失败', { type: 'error' });
      }
    });
  }
  const photoRm = doc.getElementById('fx-frm-photo-remove');
  const sceneRm = doc.getElementById('fx-frm-scene-remove');
  if (photoRm) store.listen(photoRm, 'click', () => clearPendingForumPhoto());
  if (sceneRm) store.listen(sceneRm, 'click', () => clearPendingForumScene());
}

/** 处理刷新/发帖 Sheet 相关 data-frm-action；命中返回 true */
export async function handleForumSheetAction(act, el, e, { activeForum, onPostCreated }) {
  const p$ = getJQ();
  if (!p$) return false;

  if (act === 'open-refresh') {
    if (isTaskInFlight('forum', (t) => !t._finished && t.payload?.mode === 'feed')) {
      showToast('正在刷新论坛帖子，请稍候', { type: 'info' });
      return true;
    }
    el.classList.remove('is-spin-once');
    void el.offsetWidth;
    el.classList.add('is-spin-once');
    el.querySelector?.('svg')?.addEventListener?.('animationend', () => el.classList.remove('is-spin-once'), { once: true });
    openRefreshSheet('');
    return true;
  }
  if (act === 'close-refresh' || act === 'close-compose') { closeForumSheets(); return true; }
  if (act === 'pick-seed') {
    const topic = p$(el).attr('data-topic') || '';
    if (topic) p$('#fx-frm-refresh-topic').val(topic).trigger('focus');
    return true;
  }
  if (act === 'dismiss-seed') {
    e.stopPropagation();
    const shash = p$(el).attr('data-seed-hash') || '';
    if (shash) { await dismissForumSeed(shash); renderForumSheetOptions(); }
    return true;
  }
  if (act === 'pick-refresh') {
    if (p$(el).prop('disabled')) return true;
    const forumFilter = p$(el).attr('data-forum') || 'all';
    const ipFilter = p$(el).attr('data-ip') || '';
    const extraTopic = String(p$('#fx-frm-refresh-topic').val() || '').trim();
    const count = readRefreshCountFrom(getHostDoc()?.getElementById('fx-frm-refresh-sheet'), {
      min: 1, max: 6, fallback: getForumConfig().posts_per_refresh,
    });
    p$('#fx-frm-refresh-topic').val('');
    closeForumSheets();
    const $fab = p$('#fx-frm-fab-refresh').removeClass('is-spin-once').addClass('is-spinning');
    try {
      const res = await requestForumFeed({ forumFilter, ipFilter, extraTopic, count, force: true, silent: false });
      if (!res?.queued) $fab.removeClass('is-spinning');
    } catch (err) {
      $fab.removeClass('is-spinning');
      showToast(err?.message || '刷新论坛失败', { type: 'warning' });
    }
    return true;
  }
  if (act === 'open-compose') { openComposeSheet(activeForum); return true; }
  if (act === 'pick-compose-forum') {
    if (p$(el).prop('disabled')) return true;
    composeForum = p$(el).attr('data-forum') || composeForum;
    renderForumSheetOptions();
    return true;
  }
  if (act === 'compose-photo') { p$('#fx-frm-photo-input')[0]?.click?.(); return true; }
  if (act === 'compose-scene') {
    const $panel = p$('#fx-frm-compose-scene-panel');
    if ($panel.is(':visible')) clearPendingForumScene();
    else {
      clearPendingForumPhoto();
      $panel.css('display', 'flex');
      p$('#fx-frm-pick-scene').addClass('is-active');
      trackTimer(composeStore, () => { try { p$('#fx-frm-scene-input')[0]?.focus?.(); } catch { /* ignore */ } }, 30);
    }
    return true;
  }
  if (act === 'compose-emoji') {
    e.stopPropagation();
    openForumEmojiPicker(p$('#fx-frm-compose-text')[0], el);
    return true;
  }
  if (act === 'submit-post') { await submitComposePost({ onPostCreated }); return true; }
  return false;
}
