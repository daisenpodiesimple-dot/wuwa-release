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

/** 测量并同步主面板 .fx-header 高度至 CSS 变量 --fx-hdr-h */
export function syncPanelHeaderHeight() {
  const p$ = getJQ();
  if (!p$) return;
  const $panel = p$('#fx-main-panel');
  const hdrEl = $panel.find('.fx-header')[0];
  if (hdrEl && $panel[0]) {
    const h = Math.round(hdrEl.getBoundingClientRect().height);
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
