/**
 * @file kit/emoji-preview.js
 * @description 全局跨视图表情包悬浮 / 手机端 350ms 长按预览浮窗（覆盖动态、论坛、飞讯单发与混排表情及选图面板卡片）
 */

import { escHtml } from '../../../../shared/utils/dom.js';
import { getHostDoc, getJQ } from '../../core/host-env.js';

const LOCK_SVG =
  '<svg width="9" height="9" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="4" y="11" width="16" height="10" rx="2"/><path d="M8 11V7a4 4 0 0 1 8 0v4"/></svg>';

const TARGET_SEL =
  '.fx-mom-inline-emoji, .fx-mom-comment-emoji, .fx-emoji-msg-unit .feixun-emoji, .fx-emoji-inline-unit .feixun-emoji, #fx-emoji-panel .fx-emoji-card';

function ensureGlobalPreviewEl(p$) {
  const $panel = p$('#fx-main-panel');
  if (!$panel.length) return null;
  let $tip = $panel.find('#fx-global-emoji-hover');
  if (!$tip.length) {
    $tip = p$(
      '<div class="fx-mom-emoji-hover fx-global-emoji-hover" id="fx-global-emoji-hover" aria-hidden="true">' +
        '<img id="fx-global-emoji-hover-img" src="" alt="">' +
        '<div class="fx-mom-emoji-hover-name" id="fx-global-emoji-hover-name"></div>' +
      '</div>'
    );
    $panel.append($tip);
  }
  return $tip;
}

function extractEmojiMeta(el) {
  if (!el) return null;
  if (el.classList.contains('fx-emoji-card')) {
    const img = el.querySelector('img.fx-emoji-item');
    if (!img || img.dataset.fxBroken === '1') return null;
    const src = img.currentSrc || img.getAttribute('src') || '';
    if (!src) return null;
    return {
      el: img,
      src,
      origSrc: img.dataset.origSrc || src,
      name: el.dataset.emojiFullKey || el.querySelector('.fx-emoji-label')?.textContent || '',
      isLocked: el.classList.contains('is-locked'),
      fromPickerCard: true,
    };
  }
  if (el.dataset.fxBroken === '1') return null;
  const src = el.currentSrc || el.getAttribute('src') || '';
  if (!src) return null;
  const name = el.getAttribute('data-mom-emoji-name') || el.getAttribute('title') || el.getAttribute('alt') || '';
  return {
    el,
    src,
    origSrc: el.dataset.origSrc || src,
    name,
    isLocked: false,
    fromPickerCard: false,
  };
}

export function bindGlobalEmojiPreview(disposables) {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$ || !doc || !disposables) return;

  const $panel = p$('#fx-main-panel');
  if (!$panel.length) return;

  let pressTimer = null;
  let activeEl = null;
  let startX = 0;
  let startY = 0;
  let suppressClickUntil = 0;

  const hidePreview = () => {
    p$('#fx-global-emoji-hover').removeClass('is-show');
    activeEl = null;
  };

  const clearTimer = () => {
    if (pressTimer) {
      clearTimeout(pressTimer);
      pressTimer = null;
    }
  };

  const showForElement = (targetEl) => {
    const meta = extractEmojiMeta(targetEl);
    if (!meta) return;
    const $tip = ensureGlobalPreviewEl(p$);
    const panelEl = $panel[0];
    if (!$tip || !$tip.length || !panelEl) return;

    const tipImg = $tip.find('#fx-global-emoji-hover-img')[0];
    if (tipImg) {
      tipImg.dataset.fxRetry = '0';
      tipImg.dataset.fxBroken = '0';
      tipImg.classList.remove('fx-emoji-broken');
      tipImg.dataset.origSrc = meta.origSrc;
      tipImg.src = meta.src;
    }
    const $name = $tip.find('#fx-global-emoji-hover-name');
    if (meta.isLocked) $name.html(`<span class="fx-emoji-preview-lock">${LOCK_SVG}</span>${escHtml(meta.name)}`);
    else $name.text(meta.name);

    const pRect = panelEl.getBoundingClientRect();
    const eRect = targetEl.getBoundingClientRect();
    const hdrEl = panelEl.querySelector('.fx-header');
    const hdrRect = hdrEl ? hdrEl.getBoundingClientRect() : null;
    const safeTop = hdrRect && hdrRect.bottom > pRect.top ? Math.max(0, hdrRect.bottom - pRect.top) : 0;
    const tipW = Math.max(120, $tip[0].offsetWidth || 128);
    const tipH = Math.max(122, $tip[0].offsetHeight || 138);
    const topSpace = eRect.top - (pRect.top + safeTop + 8);
    const botSpace = pRect.bottom - 8 - eRect.bottom;
    const showBelow = topSpace < tipH && botSpace > topSpace;
    const rawTop = showBelow ? eRect.bottom - pRect.top + 8 : eRect.top - pRect.top - tipH - 8;
    const top = Math.max(safeTop + 6, Math.min(pRect.height - tipH - 8, rawTop));
    const rawLeft = eRect.left + eRect.width / 2 - pRect.left - tipW / 2;
    const left = Math.max(10, Math.min(pRect.width - tipW - 10, rawLeft));

    activeEl = targetEl;
    $tip.toggleClass('is-below', showBelow).css({ top: `${Math.round(top)}px`, left: `${Math.round(left)}px` }).addClass('is-show');
  };

  $panel
    .on('mouseenter.fxEmojiPreview', TARGET_SEL, function (ev) {
      if (ev.pointerType === 'touch') return;
      if (this.classList.contains('fx-emoji-card')) return;
      showForElement(this);
    })
    .on('mouseleave.fxEmojiPreview', TARGET_SEL, function () {
      if (activeEl === this) hidePreview();
    });

  const panelEl = $panel[0];
  disposables.listen(
    panelEl,
    'touchstart',
    (ev) => {
      const target = ev.target?.closest?.(TARGET_SEL);
      clearTimer();
      if (!target) {
        if (activeEl) hidePreview();
        return;
      }
      const touch = ev.touches?.[0];
      if (!touch) return;
      startX = touch.clientX;
      startY = touch.clientY;
      pressTimer = setTimeout(() => {
        pressTimer = null;
        suppressClickUntil = Date.now() + 500;
        showForElement(target);
      }, 350);
    },
    { passive: true }
  );

  disposables.listen(
    panelEl,
    'touchmove',
    (ev) => {
      if (!pressTimer && !activeEl) return;
      const touch = ev.touches?.[0];
      if (!touch) return;
      if (Math.hypot(touch.clientX - startX, touch.clientY - startY) > 10) {
        clearTimer();
        hidePreview();
      }
    },
    { passive: true }
  );

  const endTouch = () => {
    clearTimer();
    if (activeEl) hidePreview();
  };
  disposables.listen(panelEl, 'touchend', endTouch, { passive: true });
  disposables.listen(panelEl, 'touchcancel', endTouch, { passive: true });
  disposables.listen(
    panelEl,
    'click',
    (ev) => {
      if (Date.now() < suppressClickUntil) {
        ev.preventDefault();
        ev.stopPropagation();
      }
    },
    true
  );
  disposables.listen(panelEl, 'scroll', hidePreview, true);
}
