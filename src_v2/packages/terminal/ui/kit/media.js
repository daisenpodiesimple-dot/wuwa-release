/**
 * @file kit/media.js
 * @description 终端公共媒体与视图辅助：1:1 头像裁剪、IndexedDB 图片水合、破图重试委托与顶栏滚动联动
 */

import { getHostDoc, getJQ, notify } from '../../core/host-env.js';
import { fxEmojiManualRetry } from '../../core/emoji-loader.js';

/** 将用户选择的图片居中裁剪为正方形 WebP/PNG DataURL */
export function cropSquareImageDataUrl(file, size = 152) {
  return new Promise((resolve, reject) => {
    if (!file) {
      reject(new Error('未选择图片文件'));
      return;
    }
    const doc = getHostDoc() || document;
    const reader = new FileReader();
    reader.addEventListener('load', (ev) => {
      const img = new Image();
      img.addEventListener('load', () => {
        try {
          const canvas = doc.createElement('canvas');
          canvas.width = size;
          canvas.height = size;
          const ctx = canvas.getContext('2d');
          const srcSize = Math.min(img.width, img.height);
          const sx = (img.width - srcSize) / 2;
          const sy = (img.height - srcSize) / 2;
          ctx.drawImage(img, sx, sy, srcSize, srcSize, 0, 0, size, size);
          let dataUrl = '';
          try {
            dataUrl = canvas.toDataURL('image/webp', 0.92);
          } catch {
            dataUrl = canvas.toDataURL('image/png');
          }
          resolve(dataUrl);
        } catch (err) {
          reject(err);
        }
      });
      img.addEventListener('error', () => {
        notify('error', '图片加载失败');
        reject(new Error('图片加载失败'));
      });
      img.src = String(ev.target?.result || '');
    });
    reader.readAsDataURL(file);
  });
}

/** 批量将带 IndexedDB mediaId 属性的 img 水合为 Blob URL */
export function hydrateMediaImages($root, attrName, loadUrlFn) {
  const p$ = getJQ();
  if (!p$ || !$root?.length || typeof loadUrlFn !== 'function') return;
  $root.find(`img[${attrName}]`).each(function () {
    const imgEl = this;
    const mediaId = imgEl.getAttribute(attrName);
    if (!mediaId || imgEl.dataset.loaded === '1') return;
    loadUrlFn(mediaId)
      .then((url) => {
        if (url && imgEl.isConnected) {
          imgEl.src = url;
          imgEl.dataset.loaded = '1';
        }
      })
      .catch(() => {});
  });
}

/** 测量并同步主面板 .fx-header 高度至 CSS 变量 --fx-hdr-h（使用 offsetHeight 规避入场缩放变形） */
export function syncPanelHeaderHeight() {
  const p$ = getJQ();
  if (!p$) return;
  const $panel = p$('#fx-main-panel');
  const hdrEl = $panel.find('.fx-header')[0];
  if (hdrEl && $panel[0]) {
    const h = hdrEl.offsetHeight || Math.round(hdrEl.getBoundingClientRect().height);
    if (h > 0) $panel[0].style.setProperty('--fx-hdr-h', `${h}px`);
  }
}

/** 为沉浸式滚动视图提供带迟滞防闪烁的顶栏滚动联动器 */
export function createImmersiveScrollController({
  scrollSel,
  scrolledClass,
  enterTop = 32,
  exitTop = 12,
  forceTop = 28,
  isViewActive,
  isForced = null,
  isDisabled = null,
}) {
  let scrolled = false;

  return function sync(force = false) {
    const p$ = getJQ();
    if (!p$) return;
    if (force) syncPanelHeaderHeight();
    if (typeof isViewActive === 'function' && !isViewActive()) return;
    const disabled = typeof isDisabled === 'function' ? Boolean(isDisabled()) : false;
    const forced = !disabled && typeof isForced === 'function' ? Boolean(isForced()) : false;
    const top = Math.max(0, p$(scrollSel)[0]?.scrollTop || 0);
    let nextScrolled = scrolled;
    if (disabled) {
      nextScrolled = false;
    } else if (forced) {
      nextScrolled = true;
    } else if (force) {
      nextScrolled = top > forceTop;
    } else if (!scrolled && top > enterTop) {
      nextScrolled = true;
    } else if (scrolled && top < exitTop) {
      nextScrolled = false;
    }
    if (force || nextScrolled !== scrolled) {
      scrolled = nextScrolled;
      p$('#fx-main-panel').toggleClass(scrolledClass, nextScrolled);
    }
  };
}

/** 为指定滚动区域提供悬浮半透明覆盖式滚动条（不占内容宽度，可透出顶部全幅封面） */
export function createOverlayScrollbarController({ scrollSel, trackSel, thumbSel }) {
  let boundEl = null;
  let rafId = 0;

  const getEls = () => {
    const p$ = getJQ();
    if (!p$) return {};
    return {
      scrollEl: p$(scrollSel)[0] || null,
      trackEl: p$(trackSel)[0] || null,
      thumbEl: p$(thumbSel)[0] || null,
    };
  };

  const renderThumb = () => {
    rafId = 0;
    const { scrollEl, trackEl, thumbEl } = getEls();
    if (!scrollEl || !trackEl || !thumbEl) return;
    const viewH = scrollEl.clientHeight;
    const totalH = scrollEl.scrollHeight;
    const trackH = trackEl.clientHeight;
    if (viewH <= 0 || trackH <= 0 || totalH <= viewH + 2) {
      trackEl.classList.remove('is-scrollable');
      return;
    }
    const maxScroll = totalH - viewH;
    const thumbH = Math.max(28, Math.round((viewH / totalH) * trackH));
    const maxOffset = Math.max(0, trackH - thumbH);
    const ratio = maxScroll > 0 ? Math.min(1, Math.max(0, scrollEl.scrollTop / maxScroll)) : 0;
    const offset = Math.round(ratio * maxOffset);
    trackEl.classList.add('is-scrollable');
    thumbEl.style.height = `${thumbH}px`;
    thumbEl.style.transform = `translate3d(0, ${offset}px, 0)`;
  };

  const scheduleSync = () => {
    const doc = getHostDoc() || document;
    const win = doc.defaultView || window;
    if (rafId) return;
    rafId = (win.requestAnimationFrame || requestAnimationFrame)(renderThumb);
  };

  const ensureBound = () => {
    const { scrollEl, trackEl, thumbEl } = getEls();
    if (!scrollEl || !trackEl || !thumbEl || boundEl === scrollEl) return;
    boundEl = scrollEl;
    const doc = getHostDoc() || document;
    const win = doc.defaultView || window;

    scrollEl.addEventListener('scroll', scheduleSync, { passive: true });
    scrollEl.addEventListener('load', scheduleSync, true);

    const ResizeObs = win.ResizeObserver || globalThis.ResizeObserver;
    if (ResizeObs) {
      const ro = new ResizeObs(scheduleSync);
      ro.observe(scrollEl);
      for (const child of scrollEl.children) ro.observe(child);
    }

    const MutationObs = win.MutationObserver || globalThis.MutationObserver;
    if (MutationObs) {
      const mo = new MutationObs(scheduleSync);
      mo.observe(scrollEl, { childList: true, subtree: true });
    }

    thumbEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();
      const viewH = scrollEl.clientHeight;
      const totalH = scrollEl.scrollHeight;
      const trackH = trackEl.clientHeight;
      const maxScroll = totalH - viewH;
      const thumbH = thumbEl.offsetHeight || 28;
      const maxOffset = Math.max(1, trackH - thumbH);
      if (maxScroll <= 0) return;

      const startY = e.clientY;
      const startTop = scrollEl.scrollTop;
      const prevBehavior = scrollEl.style.scrollBehavior;
      scrollEl.style.scrollBehavior = 'auto';
      trackEl.classList.add('is-dragging');

      const onMove = (ev) => {
        const deltaY = ev.clientY - startY;
        scrollEl.scrollTop = Math.min(maxScroll, Math.max(0, startTop + (deltaY / maxOffset) * maxScroll));
      };
      const onUp = () => {
        scrollEl.style.scrollBehavior = prevBehavior;
        trackEl.classList.remove('is-dragging');
        doc.removeEventListener('pointermove', onMove);
        doc.removeEventListener('pointerup', onUp);
        doc.removeEventListener('pointercancel', onUp);
      };
      doc.addEventListener('pointermove', onMove);
      doc.addEventListener('pointerup', onUp);
      doc.addEventListener('pointercancel', onUp);
    });
  };

  return function sync(immediate = false) {
    ensureBound();
    if (immediate) renderThumb();
    else scheduleSync();
  };
}

/** 全局委托处理动态与论坛流中的破图表情点击重试 */
export function bindGlobalInlineEmojiRetry() {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-main-panel').on('click', '.fx-mom-inline-emoji, .fx-mom-comment-emoji', function (e) {
    if (fxEmojiManualRetry(this)) {
      e.stopPropagation();
      e.preventDefault();
    }
  });
}
