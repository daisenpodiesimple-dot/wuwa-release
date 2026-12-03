/**
 * @file moments-compose-ui.js
 * @description 好友动态发帖抽屉（配图+图注+可见名单）、封面管理 ActionSheet、正文摘要与新互动弹窗
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { MOMENTS_REFRESH_GROUPS, matchesRefreshRegion, inferRegionFromPlace } from '../data/char-regions.js';
import { getJQ, notify } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { getCurrentPlotWeight, getCurrentWorldPlace } from '../core/time-quote.js';
import { syncMomentsToWorldbookIfNeeded } from '../core/worldbook-sync.js';
import {
  makeUniqueMomentId,
  getMomentsConfig,
  getMomentsStore,
  markMomentNotificationsRead,
  addPlayerMomentPost,
} from '../core/moments-store.js';
import { getUnlockedMomentFriends, resolveMomentActorName } from '../core/moments-planner.js';
import {
  compressLocalImageFile,
  saveMomentMediaBlob,
  saveMomentsCoverFile,
  clearMomentsCover,
} from '../core/moments-media.js';
import { requestMomentReactions } from '../core/moments-engine.js';
import {
  updateDiscoverBadge,
  buildDigestModalContent,
  buildNotifModalHtml,
} from './moments-render.js';

let pendingPhotoBlob = null;
let pendingPhotoPreviewUrl = '';
let composePlaceText = '';
let composeRegionTag = '';
let latestWorldPlace = '';
let regionSheetMode = 'refresh';
let hasCustomCover = false;

export function setMomentsHasCustomCover(flag) {
  hasCustomCover = Boolean(flag);
}

export function getMomentsHasCustomCover() {
  return hasCustomCover;
}

function updateComposePlaceButtonUI() {
  const p$ = getJQ();
  if (!p$) return;
  const active = Boolean(composePlaceText || composeRegionTag);
  const label = composePlaceText || composeRegionTag || '地点';
  p$('#fx-mom-place-label').text(label);
  p$('#fx-mom-toggle-place').toggleClass('is-active', active);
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
  p$('#fx-mom-photo-input').val('');
  p$('#fx-mom-photo-caption').val('');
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

export function openMomentsDigestModal() {
  const p$ = getJQ();
  if (!p$) return;
  const { meta, html } = buildDigestModalContent();
  p$('#fx-mom-digest-meta').text(meta);
  p$('#fx-mom-digest-body').html(html);
  p$('#fx-mom-digest-modal').addClass('is-open');
}

export function openCoverActionSheet() {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-mom-sheet-remove').toggle(hasCustomCover);
  p$('#fx-mom-cover-sheet').addClass('is-open');
}

export function openRefreshRegionSheet() {
  const p$ = getJQ();
  if (!p$) return;
  regionSheetMode = 'refresh';
  p$('#fx-mom-region-title').text('选择刷新地区');
  const friends = getUnlockedMomentFriends();
  const pw = getCurrentPlotWeight();
  const total = friends.length;

  const groupsHtml = MOMENTS_REFRESH_GROUPS.map((grp) => {
    const chipsHtml = grp.options
      .map((opt) => {
        const cnt = friends.filter((k) => matchesRefreshRegion(k, opt.id, pw)).length;
        const disabled = cnt === 0 ? 'disabled' : '';
        const cls = opt.isParent ? 'fx-mom-reg-chip is-parent' : 'fx-mom-reg-chip';
        return `<button type="button" class="${cls}" data-refresh-region="${escHtml(opt.id)}" ${disabled}><span class="fx-mom-reg-name">${escHtml(opt.label)}</span><span class="fx-mom-reg-cnt">${cnt}</span></button>`;
      })
      .join('');
    const gridCls = grp.options.length === 2 ? 'fx-mom-reg-grid is-cols-2' : 'fx-mom-reg-grid';
    return `<div class="fx-mom-reg-group"><div class="fx-mom-reg-title">${escHtml(grp.groupLabel)}</div><div class="${gridCls}">${chipsHtml}</div></div>`;
  }).join('');

  const html =
    `<button type="button" class="fx-mom-reg-random" data-refresh-region="random" ${total === 0 ? 'disabled' : ''}>` +
    `<span class="fx-mom-reg-rand-left"><i class="fa-solid fa-shuffle"></i><span>完全随机</span></span>` +
    `<span class="fx-mom-reg-cnt">全部好友 ${total}</span>` +
    `</button>${groupsHtml}`;

  p$('#fx-mom-region-body').html(html);
  p$('#fx-mom-region-sheet').addClass('is-open');
}

export function openComposePlaceSheet() {
  const p$ = getJQ();
  if (!p$) return;
  regionSheetMode = 'place';
  p$('#fx-mom-region-title').text('选择动态地点');
  const friends = getUnlockedMomentFriends();
  const pw = getCurrentPlotWeight();
  const liveWorldPlace = getCurrentWorldPlace() || latestWorldPlace;
  if (liveWorldPlace) latestWorldPlace = liveWorldPlace;

  const worldBtn = liveWorldPlace
    ? `<button type="button" class="fx-mom-reg-random" data-compose-place="world">` +
        `<span class="fx-mom-reg-rand-left"><i class="fa-solid fa-location-dot"></i><span>${escHtml(liveWorldPlace)}</span></span>` +
        `<span class="fx-mom-reg-cnt">当前地点</span>` +
      `</button>`
    : '';
  const clearBtn =
    `<button type="button" class="fx-mom-reg-chip" style="width:100%; justify-content:center;" data-compose-place="none">不显示地点（全图随机回应）</button>`;

  const customRow =
    `<div class="fx-mom-custom-place-row">` +
      `<input type="text" class="fx-mom-photo-cap-input" id="fx-mom-custom-place-input" maxlength="60" value="${escHtml(composePlaceText)}" placeholder="输入自定义位置（如：今州城·攀花饭馆）">` +
      `<button type="button" class="fx-mom-place-ok" data-compose-place="custom">确定</button>` +
    `</div>`;

  const groupsHtml = MOMENTS_REFRESH_GROUPS.map((grp) => {
    const chipsHtml = grp.options
      .map((opt) => {
        const cnt = friends.filter((k) => matchesRefreshRegion(k, opt.id, pw)).length;
        const activeCls = composeRegionTag === opt.id ? ' is-parent' : '';
        return `<button type="button" class="fx-mom-reg-chip${activeCls}" data-compose-place="region" data-region-id="${escHtml(opt.id)}"><span class="fx-mom-reg-name">${escHtml(opt.label)}</span><span class="fx-mom-reg-cnt">${cnt}</span></button>`;
      })
      .join('');
    const gridCls = grp.options.length === 2 ? 'fx-mom-reg-grid is-cols-2' : 'fx-mom-reg-grid';
    return `<div class="fx-mom-reg-group"><div class="fx-mom-reg-title">${escHtml(grp.groupLabel)}</div><div class="${gridCls}">${chipsHtml}</div></div>`;
  }).join('');

  p$('#fx-mom-region-body').html(
    `${worldBtn}${customRow}${groupsHtml}${clearBtn}`
  );
  p$('#fx-mom-region-sheet').addClass('is-open');
}

export function updateComposeAudienceUI(friends) {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-mom-aud-summary').text(friends.length > 0 ? `可见好友 ${friends.length} 位` : '暂无已解锁好友');
  p$('#fx-mom-aud-list').text(
    friends.length > 0 ? friends.map(resolveMomentActorName).join('、') : '解锁好友后，发布动态时大家就能看到。'
  );
}

export function toggleComposeDrawer(forceOpen) {
  const p$ = getJQ();
  if (!p$) return;
  const $shell = p$('#fx-mom-compose-shell');
  const nextOpen = typeof forceOpen === 'boolean' ? forceOpen : !$shell.hasClass('is-open');
  $shell.toggleClass('is-open', nextOpen);
  if (nextOpen) {
    setTimeout(() => p$('#fx-mom-compose-text')[0]?.focus(), 180);
  } else {
    p$('#fx-mom-compose-audience').removeClass('is-expanded');
    p$('#fx-emoji-panel.is-moments-picker').fadeOut(120);
  }
}

export function applyMomentsSearchFilter() {
  const p$ = getJQ();
  if (!p$) return;
  const q = String(p$('#fx-mom-search-input').val() || '').trim().toLowerCase();
  p$('#fx-mom-search-clear').toggle(Boolean(q));
  const postMap = new Map((getMomentsStore().posts || []).map((x) => [x.id, x]));
  p$('#fx-mom-stream .fx-mom-card').each(function () {
    if (!q) { p$(this).show(); return; }
    const pid = p$(this).attr('data-post-id');
    const post = postMap.get(pid);
    const parts = [p$(this).text()];
    if (post) {
      parts.push(
        post.author, resolveMomentActorName(post.author), post.text,
        post.place, post.regionTag, post.scene, post.imageCaption, post.time
      );
      (post.likes || []).forEach((k) => parts.push(k, resolveMomentActorName(k)));
      (post.comments || []).forEach((c) => {
        parts.push(
          c.author, resolveMomentActorName(c.author),
          c.replyTo, c.replyTo ? resolveMomentActorName(c.replyTo) : '',
          c.text, c.time
        );
      });
    }
    p$(this).toggle(parts.filter(Boolean).join(' ').toLowerCase().includes(q));
  });
}

export function bindMomentsComposeAndOverlays({
  openSharedEmojiPicker,
  renderMomentsView,
  setCardReactBusyInPlace,
  onSelectRefreshRegion,
}) {
  const p$ = getJQ();
  if (!p$) return;

  p$('#fx-mom-region-sheet, #fx-mom-region-close').on('click', (e) => {
    if (e.target === p$('#fx-mom-region-sheet')[0] || p$(e.target).closest('#fx-mom-region-close').length) {
      p$('#fx-mom-region-sheet').removeClass('is-open');
    }
  });
  p$('#fx-mom-region-body')
    .on('click', '[data-refresh-region]', function () {
      if (regionSheetMode !== 'refresh' || p$(this).prop('disabled')) return;
      const regionId = p$(this).attr('data-refresh-region') || 'random';
      p$('#fx-mom-region-sheet').removeClass('is-open');
      if (typeof onSelectRefreshRegion === 'function') onSelectRefreshRegion(regionId);
    })
    .on('click', '[data-compose-place]', function () {
      if (regionSheetMode !== 'place') return;
      const mode = p$(this).attr('data-compose-place');
      const customTxt = String(p$('#fx-mom-custom-place-input').val() || '').trim();
      if (mode === 'none') {
        resetComposePlace();
      } else if (mode === 'custom') {
        if (!customTxt) { notify('warning', '请先输入位置名称'); return; }
        composePlaceText = customTxt;
        composeRegionTag = inferRegionFromPlace(customTxt);
        updateComposePlaceButtonUI();
      } else if (mode === 'world') {
        composePlaceText = latestWorldPlace;
        composeRegionTag = inferRegionFromPlace(latestWorldPlace);
        updateComposePlaceButtonUI();
      } else if (mode === 'region') {
        const rid = String(p$(this).attr('data-region-id') || '').trim();
        composeRegionTag = rid;
        composePlaceText = customTxt || rid;
        updateComposePlaceButtonUI();
      }
      p$('#fx-mom-region-sheet').removeClass('is-open');
    })
    .on('keydown', '#fx-mom-custom-place-input', function (ev) {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        p$('#fx-mom-region-body [data-compose-place="custom"]').trigger('click');
      }
    });

  p$('#fx-moments-compose-fab').on('click', () => toggleComposeDrawer(true));
  p$('#fx-mom-compose-shell, #fx-mom-compose-close').on('click', (e) => {
    if (e.target === p$('#fx-mom-compose-shell')[0] || p$(e.target).closest('#fx-mom-compose-close').length) {
      toggleComposeDrawer(false);
    }
  });
  p$('#fx-main-panel').on('click', '#fx-moments-search-btn', (e) => {
    e.stopPropagation();
    const $bar = p$('#fx-mom-search-bar');
    const willOpen = !$bar.hasClass('is-open');
    $bar.toggleClass('is-open', willOpen);
    p$('#fx-moments-search-btn').toggleClass('is-active', willOpen);
    p$('#fx-main-panel').toggleClass('fx-moments-scrolled', willOpen || (p$('#fx-mom-scroll')[0]?.scrollTop || 0) > 142);
    if (willOpen) {
      setTimeout(() => p$('#fx-mom-search-input')[0]?.focus(), 160);
    } else {
      p$('#fx-mom-search-input').val('');
      applyMomentsSearchFilter();
    }
  });
  p$('#fx-mom-search-input').on('input', applyMomentsSearchFilter);
  p$('#fx-mom-search-clear').on('click', () => {
    p$('#fx-mom-search-input').val('').trigger('focus');
    applyMomentsSearchFilter();
  });
  p$('#fx-mom-pop-digest').on('click', () => openMomentsDigestModal());
  p$('#fx-mom-pop-cover').on('click', () => openCoverActionSheet());

  p$('#fx-mom-hero').on('click', (e) => {
    if (p$(e.target).closest('.fx-mom-hero-user, #fx-mom-cover-input').length) return;
    if (hasCustomCover) openCoverActionSheet();
    else p$('#fx-mom-cover-input')[0]?.click();
  });
  p$('#fx-mom-sheet-pick').on('click', () => {
    p$('#fx-mom-cover-sheet').removeClass('is-open');
    p$('#fx-mom-cover-input')[0]?.click();
  });
  p$('#fx-mom-sheet-remove').on('click', async () => {
    p$('#fx-mom-cover-sheet').removeClass('is-open');
    await clearMomentsCover();
    hasCustomCover = false;
    p$('#fx-mom-cover-img').attr('src', '').hide();
    p$('#fx-mom-set-cover-thumb').attr('src', '').hide();
    notify('info', '已移除背景图片');
  });
  p$('#fx-mom-sheet-cancel, #fx-mom-cover-sheet').on('click', (e) => {
    if (e.target === p$('#fx-mom-cover-sheet')[0] || p$(e.target).closest('#fx-mom-sheet-cancel').length) {
      p$('#fx-mom-cover-sheet').removeClass('is-open');
    }
  });
  p$('#fx-mom-cover-input').on('change', async function () {
    const file = this.files && this.files[0];
    this.value = '';
    if (!file) return;
    try {
      const url = await saveMomentsCoverFile(file);
      hasCustomCover = true;
      p$('#fx-mom-cover-img').attr('src', url).show();
      p$('#fx-mom-set-cover-thumb').attr('src', url).show();
      notify('success', '背景图片已更新');
    } catch (err) {
      notify('error', err?.message || '背景更新失败');
    }
  });

  p$('#fx-mom-notif-pill').on('click', async () => {
    p$('#fx-mom-notif-body').html(buildNotifModalHtml());
    p$('#fx-mom-notif-modal').addClass('is-open');
    await markMomentNotificationsRead();
    updateDiscoverBadge();
  });
  p$('#fx-mom-notif-body').on('click', '[data-jump-post]', function () {
    const pid = p$(this).attr('data-jump-post');
    p$('#fx-mom-notif-modal').removeClass('is-open');
    const card = p$(`#fx-mom-stream .fx-mom-card[data-post-id="${pid}"]`)[0];
    if (card) {
      card.scrollIntoView({ behavior: 'smooth', block: 'center' });
      p$(card).removeClass('is-flash');
      void card.offsetWidth;
      p$(card).addClass('is-flash');
    }
  });
  p$('[data-close-mom-modal]').on('click', function () { p$(this).closest('.fx-mom-modal-mask').removeClass('is-open'); });
  p$('.fx-mom-modal-mask').on('click', function (e) { if (e.target === this) p$(this).removeClass('is-open'); });

  p$('#fx-mom-aud-toggle').on('click', () => p$('#fx-mom-compose-audience').toggleClass('is-expanded'));
  p$('#fx-mom-compose-cancel').on('click', () => {
    clearPendingPhoto();
    clearPendingScene();
    resetComposePlace();
    p$('#fx-mom-compose-text').val('').trigger('input');
    toggleComposeDrawer(false);
  });
  p$('#fx-mom-pick-photo').on('click', () => p$('#fx-mom-photo-input')[0]?.click());
  p$('#fx-mom-pick-scene').on('click', () => {
    const $panel = p$('#fx-mom-compose-scene-panel');
    if ($panel.is(':visible')) {
      clearPendingScene();
    } else {
      clearPendingPhoto();
      $panel.css('display', 'flex');
      p$('#fx-mom-pick-scene').addClass('is-active');
      setTimeout(() => p$('#fx-mom-scene-input')[0]?.focus(), 30);
    }
  });
  p$('#fx-mom-scene-remove').on('click', () => clearPendingScene());
  p$('#fx-mom-photo-input').on('change', async function () {
    const file = this.files && this.files[0];
    this.value = '';
    if (!file) return;
    try {
      clearPendingScene();
      clearPendingPhoto();
      const { blob, previewUrl } = await compressLocalImageFile(file, { maxSide: 720, quality: 0.85 });
      pendingPhotoBlob = blob;
      pendingPhotoPreviewUrl = previewUrl;
      p$('#fx-mom-compose-photo-img').attr('src', previewUrl);
      p$('#fx-mom-compose-photo-panel').css('display', 'flex');
      p$('#fx-mom-pick-photo').addClass('is-active');
    } catch (err) {
      notify('error', err?.message || '图片处理失败');
    }
  });
  p$('#fx-mom-photo-remove').on('click', () => clearPendingPhoto());
  p$('#fx-mom-toggle-emoji').on('click', function (e) {
    e.stopPropagation();
    openSharedEmojiPicker([], p$('#fx-mom-compose-text')[0], this);
  });
  p$('#fx-mom-toggle-place').on('click', () => {
    openComposePlaceSheet();
  });

  p$('#fx-mom-compose-publish').on('click', async () => {
    const text = String(p$('#fx-mom-compose-text').val() || '').trim();
    const imageCaption = String(p$('#fx-mom-photo-caption').val() || '').trim();
    const scene = pendingPhotoBlob ? '' : String(p$('#fx-mom-scene-input').val() || '').trim();
    if (!text && !pendingPhotoBlob && !scene) { notify('warning', '请填写动态内容或添加配图'); return; }
    try {
      let imageId = '';
      if (pendingPhotoBlob) {
        imageId = makeUniqueMomentId('img');
        await saveMomentMediaBlob(imageId, pendingPhotoBlob);
      }
      const place = composePlaceText || composeRegionTag || '';
      const regionTag = composeRegionTag || inferRegionFromPlace(place);
      const audience = getUnlockedMomentFriends();
      const post = await addPlayerMomentPost({ text, place, regionTag, imageId, imageCaption, scene, audience });
      clearPendingPhoto();
      clearPendingScene();
      resetComposePlace();
      p$('#fx-mom-compose-text').val('').trigger('input');
      toggleComposeDrawer(false);
      syncMomentsToWorldbookIfNeeded().catch(() => {});
      uiState.momentsStatusText = '动态已发布';
      renderMomentsView();
      if (getMomentsConfig().auto_react_player && post.audience.length > 0) {
        setCardReactBusyInPlace(post.id, true);
        await requestMomentReactions(post.id, { force: true });
      }
    } catch (err) {
      notify('error', err?.message || '发布动态失败');
    }
  });

  p$('#fx-mom-lightbox, #fx-mom-lightbox-close').on('click', (e) => {
    if (e.target === p$('#fx-mom-lightbox')[0] || p$(e.target).closest('#fx-mom-lightbox-close').length) {
      p$('#fx-mom-lightbox').removeClass('is-open');
    }
  });

  const hideEmojiHover = () => {
    p$('#fx-mom-emoji-hover').removeClass('is-show');
  };
  p$('#fx-mom-stream')
    .on('mouseenter', '.fx-mom-inline-emoji, .fx-mom-comment-emoji', function () {
      if (this.dataset.fxBroken === '1') return;
      const $tip = p$('#fx-mom-emoji-hover');
      const viewEl = p$('#fx-view-moments')[0];
      if (!$tip.length || !viewEl) return;
      const src = this.currentSrc || this.getAttribute('src') || '';
      const origSrc = this.dataset.origSrc || src;
      const name = this.getAttribute('data-mom-emoji-name') || this.getAttribute('alt') || '';
      if (!src) return;
      const tipImg = p$('#fx-mom-emoji-hover-img')[0];
      if (tipImg) {
        tipImg.dataset.fxRetry = '0';
        tipImg.dataset.fxBroken = '0';
        tipImg.classList.remove('fx-emoji-broken');
        tipImg.dataset.origSrc = origSrc;
        tipImg.src = src;
      }
      p$('#fx-mom-emoji-hover-name').text(name);
      const viewRect = viewEl.getBoundingClientRect();
      const imgRect = this.getBoundingClientRect();
      const hdrRect = p$('#fx-main-panel .fx-header')[0]?.getBoundingClientRect();
      const safeTop = hdrRect ? Math.max(0, hdrRect.bottom - viewRect.top) : 0;
      const tipW = Math.max(118, $tip[0].offsetWidth || 124);
      const tipH = Math.max(120, $tip[0].offsetHeight || 136);
      const topSpace = imgRect.top - (viewRect.top + safeTop + 8);
      const botSpace = viewRect.bottom - 8 - imgRect.bottom;
      const showBelow = topSpace < tipH && botSpace > topSpace;
      const rawTop = showBelow
        ? imgRect.bottom - viewRect.top + 8
        : imgRect.top - viewRect.top - tipH - 8;
      const top = Math.max(safeTop + 6, Math.min(viewRect.height - tipH - 8, rawTop));
      const rawLeft = imgRect.left + imgRect.width / 2 - viewRect.left - tipW / 2;
      const left = Math.max(10, Math.min(viewRect.width - tipW - 10, rawLeft));
      $tip.toggleClass('is-below', showBelow).css({ top: `${Math.round(top)}px`, left: `${Math.round(left)}px` }).addClass('is-show');
    })
    .on('mouseleave', '.fx-mom-inline-emoji, .fx-mom-comment-emoji', hideEmojiHover);
  p$('#fx-mom-scroll').on('scroll', hideEmojiHover);
}
