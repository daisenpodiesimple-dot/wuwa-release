/**
 * @file moments-compose-ui.js
 * @description 好友动态发帖抽屉、封面/地区 Bottom Sheet、搜索与发帖提交（基于 dialog / toast / DisposableStore）
 */

import { DisposableStore, asElement } from '../../../shared/utils/dom.js';
import { inferRegionFromPlace } from '../data/char-regions.js';
import { getHostDoc, getJQ } from '../core/host-env.js';
import { uiHooks, uiState } from '../core/state.js';
import { getCurrentPlotWeight, getCurrentWorldPlace } from '../core/time-quote.js';
import { syncMomentsToWorldbookIfNeeded } from '../core/worldbook-sync.js';
import { makeUniqueMomentId, getMomentsConfig, getMomentsStore, addPlayerMomentPost } from '../core/moments-store.js';
import { getUnlockedMomentFriends, resolveMomentActorName, resolveMomentPostAudience } from '../core/moments-planner.js';
import { compressLocalImageFile, saveMomentMediaBlob, saveMomentsCoverFile, clearMomentsCover } from '../core/moments-media.js';
import { requestMomentReactions } from '../core/moments-engine.js';
import { fxCloseEmojiPanel } from './emoji-panel-ui.js';
import { closeAllHdrPopovers } from './kit/overlay.js';
import { openSheet, closeSheet } from './kit/dialog.js';
import { bindRefreshCountSlider, buildRefreshCountSliderHtml, readRefreshCountFrom } from './kit/settings-form.js';
import { showToast } from './kit/toast.js';
import { renderEmptyState } from './kit/list-widgets.js';
import {
  buildRefreshRegionSheetHtml, buildComposePlaceSheetHtml, openMomentsDigestDialog, openMomentsNotifDialog,
} from './moments-tab-helpers.js';
import {
  ensureComposeAclResetRegistered, resetComposeAclState, syncComposeAclUI,
  resolveComposeAudienceAndReminds, openComposeAclModal, openComposeRemindModal,
} from './moments-compose-acl-ui.js';

let pendingPhotoBlob = null;
let pendingPhotoPreviewUrl = '';
let composePlaceText = '';
let composeRegionTag = '';
let latestWorldPlace = '';
let regionSheetMode = 'refresh';
let hasCustomCover = false;
let composeStore = null;
let refreshSliderHandle = null;

export const setMomentsHasCustomCover = (flag) => { hasCustomCover = Boolean(flag); };
export const getMomentsHasCustomCover = () => hasCustomCover;
export const openMomentsDigestModal = () => openMomentsDigestDialog();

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

function updateComposePlaceButtonUI() {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-mom-place-label').text(composePlaceText || composeRegionTag || '地点');
  p$('#fx-mom-toggle-place').toggleClass('is-active', Boolean(composePlaceText || composeRegionTag));
}

export function syncComposeWorldPlace(worldPlace) {
  latestWorldPlace = String(worldPlace || '').trim();
  updateComposePlaceButtonUI();
}

export function resetComposePlace() {
  composePlaceText = '';
  composeRegionTag = '';
  updateComposePlaceButtonUI();
}

export function clearPendingPhoto() {
  pendingPhotoBlob = null;
  if (pendingPhotoPreviewUrl) {
    try { URL.revokeObjectURL(pendingPhotoPreviewUrl); } catch { /* ignore */ }
    pendingPhotoPreviewUrl = '';
  }
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-mom-photo-input').val(''); p$('#fx-mom-photo-caption').val('');
  p$('#fx-mom-compose-photo-img').attr('src', '');
  p$('#fx-mom-compose-photo-panel').hide();
  p$('#fx-mom-pick-photo').removeClass('is-active');
}

export function clearPendingScene() {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-mom-scene-input').val('');
  p$('#fx-mom-compose-scene-panel').hide();
  p$('#fx-mom-pick-scene').removeClass('is-active');
}

export function openCoverActionSheet() {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-mom-sheet-remove').toggle(hasCustomCover);
  openSheet('#fx-mom-cover-sheet');
}

export function openRefreshRegionSheet() {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$) return;
  regionSheetMode = 'refresh';
  p$('#fx-mom-region-title').text('选择刷新地区');
  const defaultCount = getMomentsConfig().posts_per_refresh;
  const sliderHtml = buildRefreshCountSliderHtml({
    id: 'fx-mom-refresh-count', label: '本次刷新动态数', min: 1, max: 6, value: defaultCount,
  });
  p$('#fx-mom-region-body').html(sliderHtml + buildRefreshRegionSheetHtml(getUnlockedMomentFriends(), getCurrentPlotWeight()));
  refreshSliderHandle?.dispose?.();
  refreshSliderHandle = bindRefreshCountSlider(doc?.getElementById('fx-mom-region-body'), {
    min: 1, max: 6, defaultValue: defaultCount, disposables: composeStore,
  });
  openSheet('#fx-mom-region-sheet', { disposables: composeStore });
}

export function openComposePlaceSheet() {
  const p$ = getJQ();
  if (!p$) return;
  regionSheetMode = 'place';
  p$('#fx-mom-region-title').text('选择动态地点');
  const liveWorldPlace = getCurrentWorldPlace() || latestWorldPlace;
  if (liveWorldPlace) latestWorldPlace = liveWorldPlace;
  p$('#fx-mom-region-body').html(buildComposePlaceSheetHtml(getUnlockedMomentFriends(), getCurrentPlotWeight(), {
    liveWorldPlace, composePlaceText, composeRegionTag,
  }));
  openSheet('#fx-mom-region-sheet');
}

export function updateComposeAudienceUI(friends) {
  syncComposeAclUI(friends);
}

export function toggleComposeDrawer(forceOpen) {
  const p$ = getJQ();
  if (!p$) return;
  const $shell = p$('#fx-mom-compose-shell');
  const nextOpen = typeof forceOpen === 'boolean' ? forceOpen : !$shell.hasClass('is-open');
  if (nextOpen) {
    syncComposeAclUI();
    openSheet($shell, {
      disposables: composeStore,
      initialFocus: '#fx-mom-compose-text',
      onClose: () => {
        p$('#fx-mom-compose-audience').removeClass('is-expanded');
        fxCloseEmojiPanel(false);
      },
    });
  } else {
    closeSheet($shell);
  }
}

function clearAndCloseComposeDrawer(p$) {
  clearPendingPhoto();
  clearPendingScene();
  resetComposePlace();
  resetComposeAclState();
  syncComposeAclUI();
  p$('#fx-mom-compose-text').val('')[0]?.dispatchEvent?.(new Event('input', { bubbles: true }));
  toggleComposeDrawer(false);
}

export function applyMomentsSearchFilter() {
  const p$ = getJQ();
  if (!p$) return;
  const q = String(p$('#fx-mom-search-input').val() || '').trim().toLowerCase();
  p$('#fx-mom-search-clear').toggle(Boolean(q));
  const $stream = p$('#fx-mom-stream');
  const $empty = $stream.find?.('.fx-mom-search-empty, .fx-mom-pc-empty');
  if ($empty?.remove) $empty.remove(); else $stream[0]?.querySelectorAll?.('.fx-mom-search-empty, .fx-mom-pc-empty').forEach((el) => el.remove?.());
  const postMap = new Map((getMomentsStore().posts || []).map((x) => [x.id, x]));
  let total = 0;
  let visible = 0;
  $stream.find('.fx-mom-card').each(function () {
    total += 1;
    const $c = p$(this);
    if (!q) { $c.show(); if (!$c.hasClass('is-pc-filtered-out')) visible += 1; return; }
    const post = postMap.get($c.attr('data-post-id'));
    const parts = [$c.text()];
    if (post) {
      parts.push(post.author, resolveMomentActorName(post.author), post.text, post.place, post.regionTag, post.scene, post.imageCaption, post.time);
      (post.likes || []).forEach((k) => parts.push(k, resolveMomentActorName(k)));
      (post.comments || []).forEach((c) => parts.push(c.author, resolveMomentActorName(c.author), c.replyTo, c.replyTo ? resolveMomentActorName(c.replyTo) : '', c.text, c.time));
    }
    const hit = parts.filter(Boolean).join(' ').toLowerCase().includes(q);
    $c.toggle(hit);
    if (hit && !$c.hasClass('is-pc-filtered-out')) visible += 1;
  });
  if (q && total > 0 && visible === 0) $stream.append?.(renderEmptyState({ desc: '没有匹配的动态', className: 'fx-mom-search-empty' }));
}

function bindComposeSearch(doc, store, renderMomentsView, onSyncScrollHeader) {
  const btnEl = doc.getElementById('fx-moments-search-btn');
  const barEl = doc.getElementById('fx-mom-search-bar');
  const inputEl = doc.getElementById('fx-mom-search-input');
  const clearEl = doc.getElementById('fx-mom-search-clear');
  if (!btnEl || !barEl || !inputEl) return;
  const syncClear = () => { if (clearEl?.style) clearEl.style.display = inputEl.value ? 'inline' : 'none'; };

  store.listen(btnEl, 'click', (e) => {
    e.stopPropagation();
    closeAllHdrPopovers(false);
    const willOpen = !barEl.classList.contains('is-open');
    barEl.classList.toggle('is-open', willOpen);
    btnEl.classList.toggle('is-active', willOpen);
    onSyncScrollHeader?.(true);
    if (willOpen) trackTimer(store, () => { try { inputEl.focus?.(); } catch { /* ignore */ } }, 160);
    else { const had = Boolean(inputEl.value); inputEl.value = ''; syncClear(); if (had) renderMomentsView(); }
  });
  store.listen(inputEl, 'input', () => { syncClear(); renderMomentsView(); });
  if (clearEl) {
    store.listen(clearEl, 'click', () => {
      inputEl.value = ''; syncClear(); renderMomentsView();
      try { inputEl.focus?.(); } catch { /* ignore */ }
    });
  }
}

export function bindMomentsComposeAndOverlays({
  openSharedEmojiPicker, renderMomentsView, setCardReactBusyInPlace, onSelectRefreshRegion, onSyncScrollHeader, disposables = null,
}) {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc) return;

  composeStore?.dispose?.();
  const store = new DisposableStore();
  composeStore = store;
  if (disposables?.add) disposables.add(() => store.dispose());
  store.add(() => {
    clearPendingPhoto();
    refreshSliderHandle?.dispose?.();
    refreshSliderHandle = null;
    if (composeStore === store) composeStore = null;
  });
  const onIdClick = (id, fn) => { const el = doc.getElementById(id); if (el) store.listen(el, 'click', fn); };
  const closeSheetById = (id) => closeSheet(doc.getElementById(id) || `#${id}`);

  const regionBody = doc.getElementById('fx-mom-region-body');
  if (regionBody) {
    store.listen(regionBody, 'click', (ev) => {
      const target = asElement(ev.target);
      const refBtn = target?.closest?.('[data-refresh-region]');
      if (refBtn && regionSheetMode === 'refresh' && !refBtn.disabled) {
        const count = readRefreshCountFrom(regionBody, { min: 1, max: 6, fallback: getMomentsConfig().posts_per_refresh });
        closeSheetById('fx-mom-region-sheet');
        onSelectRefreshRegion?.(refBtn.getAttribute('data-refresh-region') || 'random', count);
        return;
      }
      const placeBtn = target?.closest?.('[data-compose-place]');
      if (!placeBtn || regionSheetMode !== 'place') return;
      const mode = placeBtn.getAttribute('data-compose-place');
      const customTxt = String(p$('#fx-mom-custom-place-input').val() || '').trim();
      if (mode === 'none') resetComposePlace();
      else if (mode === 'custom') {
        if (!customTxt) { showToast('请先输入位置名称', { type: 'warning' }); return; }
        composePlaceText = customTxt; composeRegionTag = inferRegionFromPlace(customTxt); updateComposePlaceButtonUI();
      } else if (mode === 'world') {
        composePlaceText = latestWorldPlace; composeRegionTag = inferRegionFromPlace(latestWorldPlace); updateComposePlaceButtonUI();
      } else if (mode === 'region') {
        const rid = String(placeBtn.getAttribute('data-region-id') || '').trim();
        composeRegionTag = rid; composePlaceText = customTxt || rid; updateComposePlaceButtonUI();
      }
      closeSheetById('fx-mom-region-sheet');
    });
    store.listen(regionBody, 'keydown', (ev) => {
      if (ev.key === 'Enter' && asElement(ev.target)?.id === 'fx-mom-custom-place-input') {
        ev.preventDefault(); regionBody.querySelector('[data-compose-place="custom"]')?.click?.();
      }
    });
  }

  onIdClick('fx-moments-compose-fab', () => toggleComposeDrawer(true));
  bindComposeSearch(doc, store, renderMomentsView, onSyncScrollHeader);
  onIdClick('fx-mom-pop-digest', () => openMomentsDigestDialog());
  onIdClick('fx-mom-pop-cover', () => openCoverActionSheet());
  onIdClick('fx-mom-hero', (e) => {
    if (asElement(e.target)?.closest?.('.fx-mom-hero-user, #fx-mom-cover-input')) return;
    if (hasCustomCover) openCoverActionSheet(); else doc.getElementById('fx-mom-cover-input')?.click?.();
  });
  onIdClick('fx-mom-sheet-pick', () => { closeSheetById('fx-mom-cover-sheet'); doc.getElementById('fx-mom-cover-input')?.click?.(); });
  onIdClick('fx-mom-sheet-remove', async () => {
    closeSheetById('fx-mom-cover-sheet'); await clearMomentsCover(); hasCustomCover = false;
    uiHooks.updateHomeRecord?.();
    p$('#fx-mom-cover-img').attr('src', '').hide(); p$('#fx-mom-set-cover-thumb').attr('src', '').hide();
    showToast('已移除背景图片', { type: 'info' });
  });

  const coverInputEl = doc.getElementById('fx-mom-cover-input');
  if (coverInputEl) {
    store.listen(coverInputEl, 'change', async () => {
      const file = coverInputEl.files?.[0]; coverInputEl.value = ''; if (!file) return;
      try {
        const url = await saveMomentsCoverFile(file); hasCustomCover = true;
        uiHooks.updateHomeRecord?.();
        p$('#fx-mom-cover-img').attr('src', url).show(); p$('#fx-mom-set-cover-thumb').attr('src', url).show();
        showToast('背景图片已更新', { type: 'success' });
      } catch (err) { showToast(err?.message || '背景更新失败', { type: 'error' }); }
    });
  }

  ensureComposeAclResetRegistered();
  onIdClick('fx-mom-notif-pill', () => openMomentsNotifDialog({ p$, renderMomentsView, parentStore: store }));
  onIdClick('fx-mom-aud-toggle', () => openComposeAclModal(store));
  onIdClick('fx-mom-aud-preview-btn', () => p$('#fx-mom-compose-audience').toggleClass('is-expanded'));
  onIdClick('fx-mom-remind-btn', () => openComposeRemindModal(store));
  onIdClick('fx-mom-compose-cancel', () => clearAndCloseComposeDrawer(p$));
  onIdClick('fx-mom-pick-photo', () => doc.getElementById('fx-mom-photo-input')?.click?.());
  onIdClick('fx-mom-pick-scene', () => {
    const $panel = p$('#fx-mom-compose-scene-panel');
    if ($panel.is(':visible')) clearPendingScene();
    else {
      clearPendingPhoto(); $panel.css('display', 'flex'); p$('#fx-mom-pick-scene').addClass('is-active');
      doc.getElementById('fx-mom-scene-input')?.focus?.();
    }
  });
  onIdClick('fx-mom-scene-remove', () => clearPendingScene());

  const photoInputEl = doc.getElementById('fx-mom-photo-input');
  if (photoInputEl) {
    store.listen(photoInputEl, 'change', async () => {
      const file = photoInputEl.files?.[0]; photoInputEl.value = ''; if (!file) return;
      try {
        clearPendingScene(); clearPendingPhoto();
        const { blob, previewUrl } = await compressLocalImageFile(file, { maxSide: 720, quality: 0.85 });
        pendingPhotoBlob = blob; pendingPhotoPreviewUrl = previewUrl;
        p$('#fx-mom-compose-photo-img').attr('src', previewUrl);
        p$('#fx-mom-compose-photo-panel').css('display', 'flex'); p$('#fx-mom-pick-photo').addClass('is-active');
      } catch (err) { showToast(err?.message || '图片处理失败', { type: 'error' }); }
    });
  }
  onIdClick('fx-mom-photo-remove', () => clearPendingPhoto());
  onIdClick('fx-mom-toggle-emoji', (e) => { e.stopPropagation(); openSharedEmojiPicker([], doc.getElementById('fx-mom-compose-text'), doc.getElementById('fx-mom-toggle-emoji')); });
  onIdClick('fx-mom-toggle-place', () => openComposePlaceSheet());
  onIdClick('fx-mom-compose-publish', async () => {
    const text = String(p$('#fx-mom-compose-text').val() || '').trim();
    const imageCaption = String(p$('#fx-mom-photo-caption').val() || '').trim();
    const scene = pendingPhotoBlob ? '' : String(p$('#fx-mom-scene-input').val() || '').trim();
    if (!text && !pendingPhotoBlob && !scene) { showToast('请填写动态内容或添加配图', { type: 'warning' }); return; }
    const acl = resolveComposeAudienceAndReminds();
    if (acl.visibilityMode !== 'all' && acl.audience.length === 0) {
      showToast('请至少保留 1 位可见好友', { type: 'warning' });
      return;
    }
    try {
      const imageId = pendingPhotoBlob ? makeUniqueMomentId('img') : '';
      if (pendingPhotoBlob) await saveMomentMediaBlob(imageId, pendingPhotoBlob);
      const place = composePlaceText || composeRegionTag || '';
      const post = await addPlayerMomentPost({
        text, place, regionTag: composeRegionTag || inferRegionFromPlace(place),
        imageId, imageCaption, scene,
        audience: acl.customAcl ? acl.audience : null,
        remindFriends: acl.remindFriends, customAcl: acl.customAcl,
      });
      clearAndCloseComposeDrawer(p$);
      syncMomentsToWorldbookIfNeeded().catch(() => {}); uiState.momentsStatusText = '动态已发布'; renderMomentsView();
      if (getMomentsConfig().auto_react_player && resolveMomentPostAudience(post).length > 0) {
        setCardReactBusyInPlace(post.id, true);
        await requestMomentReactions(post.id, { force: true });
      }
    } catch (err) { showToast(err?.message || '发布动态失败', { type: 'error' }); }
  });
}
