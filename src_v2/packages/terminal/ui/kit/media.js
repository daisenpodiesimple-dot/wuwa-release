/**
 * @file kit/media.js
 * @description 终端公共媒体与视图辅助：1:1 头像裁剪、IndexedDB 图片水合、破图重试委托与顶栏滚动联动
 */

import { asElement } from '../../../../shared/utils/dom.js';
import { getHostDoc, getHostWin, getJQ, notify } from '../../core/host-env.js';
import { registerRuntimeResettable } from '../../core/services/store-kit.js';
import { bindGithubImageRetry } from './github-image-retry.js';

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

const isPanelMorphingEl = (el) => Boolean(el?.classList?.contains?.('fx-panel-morphing') || el?.dataset?.fxMorphing === '1');
const headerState = { obs: null, hdrEl: null, panelEl: null, lastH: 0, rafId: 0, cancelRaf: null, pendingMorph: false, morphHandler: null };
let emojiRetryCleanup = null;

function cleanupHeaderHeightObserver() {
  if (headerState.rafId) { try { (headerState.cancelRaf || globalThis.cancelAnimationFrame || clearTimeout)(headerState.rafId); } catch { /* ignore */ } }
  if (headerState.obs) { try { headerState.obs.disconnect(); } catch { /* ignore */ } }
  if (headerState.panelEl && headerState.morphHandler) try { headerState.panelEl.removeEventListener?.('fx:panel-morph-end', headerState.morphHandler); } catch { /* ignore */ }
  Object.assign(headerState, { obs: null, hdrEl: null, panelEl: null, lastH: 0, rafId: 0, cancelRaf: null, pendingMorph: false, morphHandler: null });
}

function applyPanelHeaderHeightValue(panelEl, rawHeight) {
  const h = Math.round(Number(rawHeight) || 0);
  if (h > 0 && h !== headerState.lastH && panelEl?.isConnected !== false) {
    headerState.lastH = h;
    panelEl.style.setProperty('--fx-hdr-h', `${h}px`);
  }
}

function measurePanelHeaderHeight(panelEl, hdrEl, boxH = 0) {
  if (panelEl?.classList?.contains?.('fx-pc-unified-bar')) {
    const bar = panelEl.querySelector?.('#fx-pc-titlebar');
    return bar?.offsetHeight || bar?.getBoundingClientRect?.().height || 44;
  }
  if (panelEl?.classList?.contains?.('fx-split')) {
    const bar = panelEl.querySelector?.('#fx-pc-titlebar');
    const main = panelEl.querySelector?.('.fx-header-main');
    const barH = bar?.offsetHeight || bar?.getBoundingClientRect?.().height || 36;
    const mainH = main?.offsetHeight || main?.getBoundingClientRect?.().height || 0;
    return Math.round(barH + mainH);
  }
  return boxH || hdrEl?.offsetHeight || hdrEl?.getBoundingClientRect?.().height || 0;
}

/** 按需以 ResizeObserver（无 ResizeObserver 时单 rAF 降级）同步 .fx-header 高度至 --fx-hdr-h */
export function syncPanelHeaderHeight() {
  const p$ = getJQ();
  const $panel = p$ ? p$('#fx-main-panel') : null;
  const [panelEl, hdrEl] = [$panel?.[0], $panel?.find?.('.fx-header')?.[0] || $panel?.[0]?.querySelector?.('.fx-header')];
  if (!hdrEl || !panelEl) return;
  if (headerState.hdrEl === hdrEl && headerState.panelEl === panelEl && headerState.obs) {
    if (isPanelMorphingEl(panelEl)) { headerState.pendingMorph = true; return; }
    applyPanelHeaderHeightValue(panelEl, measurePanelHeaderHeight(panelEl, hdrEl));
    return;
  }

  cleanupHeaderHeightObserver();
  registerRuntimeResettable('terminal:header-height-observer', cleanupHeaderHeightObserver, { scope: 'teardown' });
  const win = getHostWin() || (getHostDoc() || document).defaultView || globalThis;
  const ResizeObs = win?.ResizeObserver || globalThis.ResizeObserver;
  headerState.hdrEl = hdrEl;
  headerState.panelEl = panelEl;

  if (typeof ResizeObs === 'function') {
    headerState.obs = new ResizeObs((entries) => {
      if (isPanelMorphingEl(panelEl)) { headerState.pendingMorph = true; return; }
      const entry = entries?.[0];
      const boxH = entry?.borderBoxSize?.[0]?.blockSize ?? entry?.borderBoxSize?.blockSize ?? entry?.contentRect?.height;
      applyPanelHeaderHeightValue(panelEl, measurePanelHeaderHeight(panelEl, hdrEl, boxH));
    });
    headerState.morphHandler = () => {
      if (!headerState.pendingMorph) return;
      headerState.pendingMorph = false;
      if (hdrEl.isConnected !== false && panelEl.isConnected !== false) applyPanelHeaderHeightValue(panelEl, measurePanelHeaderHeight(panelEl, hdrEl));
    };
    panelEl.addEventListener?.('fx:panel-morph-end', headerState.morphHandler);
    headerState.obs.observe(hdrEl);
    if (isPanelMorphingEl(panelEl)) headerState.pendingMorph = true;
    else applyPanelHeaderHeightValue(panelEl, measurePanelHeaderHeight(panelEl, hdrEl));
    return;
  }
  const raf = win?.requestAnimationFrame || globalThis.requestAnimationFrame;
  const useRaf = typeof raf === 'function';
  headerState.cancelRaf = useRaf ? (win?.cancelAnimationFrame || globalThis.cancelAnimationFrame) : clearTimeout;
  const flush = () => {
    headerState.rafId = 0;
    headerState.cancelRaf = null;
    if (hdrEl.isConnected && panelEl.isConnected) applyPanelHeaderHeightValue(panelEl, measurePanelHeaderHeight(panelEl, hdrEl));
  };
  headerState.rafId = useRaf ? raf(flush) : setTimeout(flush, 16);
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

/**
 * 为指定滚动区域提供悬浮半透明覆盖式滚动条（不占内容宽度，可透出顶部全幅封面）
 * 返回兼容函数（同时挂载 `.refresh` 与 `.destroy` 句柄），支持传入 `disposables` 自动卸载监听与观察器
 */
export function createOverlayScrollbarController({ scrollSel, trackSel, thumbSel, disposables = null }) {
  let boundEl = null, rafId = 0, cancelScheduledFrame = null, resizeObs = null, mutationObs = null;
  let boundCleanups = [], activeDragCleanup = null, destroyed = false, pendingMorph = false;

  const getEls = () => {
    const p$ = getJQ();
    return p$ ? { scrollEl: p$(scrollSel)[0] || null, trackEl: p$(trackSel)[0] || null, thumbEl: p$(thumbSel)[0] || null } : {};
  };

  const cancelPendingRaf = () => {
    if (!rafId) return;
    try { (cancelScheduledFrame || globalThis.cancelAnimationFrame || clearTimeout)(rafId); } catch { /* ignore */ }
    rafId = 0; cancelScheduledFrame = null;
  };

  const cleanupBinding = () => {
    cancelPendingRaf();
    pendingMorph = false;
    if (typeof activeDragCleanup === 'function') { try { activeDragCleanup(); } catch { /* ignore */ } activeDragCleanup = null; }
    if (resizeObs) { try { resizeObs.disconnect(); } catch { /* ignore */ } resizeObs = null; }
    if (mutationObs) { try { mutationObs.disconnect(); } catch { /* ignore */ } mutationObs = null; }
    while (boundCleanups.length > 0) { try { boundCleanups.pop()(); } catch { /* ignore */ } }
    boundEl = null;
  };

  const renderThumb = () => {
    rafId = 0;
    cancelScheduledFrame = null;
    if (destroyed) return;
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
    if (destroyed || rafId) return;
    const doc = getHostDoc() || document;
    const win = doc.defaultView || window;
    const raf = win.requestAnimationFrame || globalThis.requestAnimationFrame;
    if (typeof raf === 'function') {
      cancelScheduledFrame = win.cancelAnimationFrame || globalThis.cancelAnimationFrame;
      rafId = raf(renderThumb);
    } else {
      cancelScheduledFrame = clearTimeout;
      rafId = setTimeout(renderThumb, 16);
    }
  };

  const ensureBound = () => {
    if (destroyed) return;
    const { scrollEl, trackEl, thumbEl } = getEls();
    if (!scrollEl || !trackEl || !thumbEl) {
      if (boundEl && !boundEl.isConnected) cleanupBinding();
      return;
    }
    if (boundEl === scrollEl) return;
    if (boundEl) cleanupBinding();

    boundEl = scrollEl;
    const doc = getHostDoc() || document;
    const win = doc.defaultView || window;

    scrollEl.addEventListener('scroll', scheduleSync, { passive: true });
    scrollEl.addEventListener('load', scheduleSync, true);
    boundCleanups.push(() => {
      scrollEl.removeEventListener('scroll', scheduleSync, { passive: true });
      scrollEl.removeEventListener('load', scheduleSync, true);
    });

    const panelEl = scrollEl.closest?.('#fx-main-panel') || doc.getElementById?.('fx-main-panel') || null;
    const onObserved = () => {
      if (isPanelMorphingEl(panelEl)) { pendingMorph = true; return; }
      scheduleSync();
    };
    if (panelEl) {
      const onMorphEnd = () => {
        if (!pendingMorph || destroyed) return;
        pendingMorph = false;
        cancelPendingRaf();
        renderThumb();
      };
      panelEl.addEventListener?.('fx:panel-morph-end', onMorphEnd);
      boundCleanups.push(() => panelEl.removeEventListener?.('fx:panel-morph-end', onMorphEnd));
    }

    const ResizeObs = win.ResizeObserver || globalThis.ResizeObserver;
    if (ResizeObs) {
      resizeObs = new ResizeObs(onObserved);
      resizeObs.observe(scrollEl);
      for (const child of scrollEl.children) resizeObs.observe(child);
    }

    const MutationObs = win.MutationObserver || globalThis.MutationObserver;
    if (MutationObs) {
      mutationObs = new MutationObs(onObserved);
      mutationObs.observe(scrollEl, { childList: true, subtree: true });
    }

    const onPointerDown = (e) => {
      if (e.button !== 0 || destroyed) return;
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
      const finishDrag = () => {
        scrollEl.style.scrollBehavior = prevBehavior;
        trackEl.classList.remove('is-dragging');
        doc.removeEventListener('pointermove', onMove);
        doc.removeEventListener('pointerup', finishDrag);
        doc.removeEventListener('pointercancel', finishDrag);
        if (activeDragCleanup === finishDrag) activeDragCleanup = null;
      };
      activeDragCleanup = finishDrag;
      doc.addEventListener('pointermove', onMove);
      doc.addEventListener('pointerup', finishDrag);
      doc.addEventListener('pointercancel', finishDrag);
    };

    thumbEl.addEventListener('pointerdown', onPointerDown);
    boundCleanups.push(() => thumbEl.removeEventListener('pointerdown', onPointerDown));
  };

  function destroy() {
    if (destroyed) return;
    destroyed = true;
    cleanupBinding();
  }

  function sync(immediate = false) {
    if (destroyed) return;
    ensureBound();
    if (immediate) renderThumb();
    else scheduleSync();
  }

  sync.refresh = sync;
  sync.destroy = destroy;
  if (disposables && typeof disposables.add === 'function') {
    disposables.add(destroy);
  }
  return sync;
}

/** 全局委托处理聊天、动态与论坛流中的破图表情点击重试（支持 disposables 与 teardown 自动释放） */
export function bindGlobalInlineEmojiRetry(disposables = null) {
  try { emojiRetryCleanup?.(); } catch { /* ignore */ }
  emojiRetryCleanup = null;
  const panelEl = getHostDoc()?.getElementById?.('fx-main-panel') || getJQ()?.('#fx-main-panel')?.[0] || null;
  if (!panelEl || typeof panelEl.addEventListener !== 'function') return () => {};
  const detach = bindGithubImageRetry(panelEl);
  const cleanup = () => { detach(); if (emojiRetryCleanup === cleanup) emojiRetryCleanup = null; };
  emojiRetryCleanup = cleanup;
  registerRuntimeResettable('terminal:inline-emoji-retry', cleanup, { scope: 'teardown' });
  if (disposables && typeof disposables.add === 'function') disposables.add(cleanup);
  return cleanup;
}
