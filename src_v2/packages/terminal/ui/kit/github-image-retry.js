/**
 * @file github-image-retry.js
 * @description 终端 GitHub 图片超时换源与裂图手动重试，卸载时清理观察器和计时器。
 */
import { buildGithubAssetUrls } from '../../../../shared/utils/github-assets.js';
import { fxEmojiImgErrorHandler, fxEmojiImgLoadHandler, fxEmojiManualRetry, syncEmojiImageSource, prepareGithubImageSource } from '../../core/emoji-loader.js';

export function bindGithubImageRetry(panel) {
  let active = true;
  const timers = new Map();
  const visibleLazy = new WeakSet();
  const ImageObserver = panel.ownerDocument?.defaultView?.IntersectionObserver || globalThis.IntersectionObserver;
  const lazyObserver = typeof ImageObserver === 'function' ? new ImageObserver((entries) => {
    for (const entry of entries) {
      if (!entry.isIntersecting) continue;
      visibleLazy.add(entry.target);
      lazyObserver.unobserve(entry.target);
      watch(entry.target);
    }
  }, { rootMargin: '160px' }) : null;
  const sourceOf = (img) => img?.dataset?.origSrc || img?.getAttribute?.('src') || '';
  const supported = (img) => img?.tagName === 'IMG' && buildGithubAssetUrls(sourceOf(img)).length > 1;
  const clear = (img) => { clearTimeout(timers.get(img)); timers.delete(img); };
  const watch = (img) => {
    if (!active || img?.tagName !== 'IMG') return;
    syncEmojiImageSource(img);
    clear(img);
    if (!supported(img)) return;
    if (img.dataset.fxBroken === '1') return;
    if (img.complete) {
      if (img.naturalWidth === 0) fxEmojiImgErrorHandler(img);
      return;
    }
    prepareGithubImageSource(img);
    // 原生懒加载图进入视口前不会发起请求，不对其启动超时。
    if (img.loading === 'lazy' && !visibleLazy.has(img)) {
      lazyObserver?.observe(img);
      return;
    }
    const timer = setTimeout(() => {
      if (timers.get(img) !== timer) return;
      timers.delete(img);
      if (active && img.isConnected && !img.complete) fxEmojiImgErrorHandler(img, 'timeout');
    }, 12000);
    timers.set(img, timer);
  };
  const scan = (root) => {
    if (root?.tagName === 'IMG') watch(root);
    root?.querySelectorAll?.('img').forEach(watch);
  };
  const handleError = (event) => {
    syncEmojiImageSource(event.target);
    if (!supported(event.target) || event.target.complete === false || event.target.naturalWidth > 0) return;
    clear(event.target);
    fxEmojiImgErrorHandler(event.target);
  };
  const handleLoad = (event) => {
    const img = event.target;
    syncEmojiImageSource(img);
    if (!supported(img) || img.complete === false || img.naturalWidth === 0) return;
    clear(img);
    fxEmojiImgLoadHandler(img);
    img.style.display = '';
    img.dataset.avatarFallbackDone = '0';
    if (img.nextElementSibling?.dataset?.fxAvatarPlaceholder === '1') img.nextElementSibling.remove();
  };
  const handleClick = (event) => {
    const target = event.target;
    const img = target?.dataset?.fxAvatarPlaceholder === '1' ? target.previousElementSibling : target?.closest?.('img[data-fx-broken="1"]');
    if (img && panel.contains(img) && fxEmojiManualRetry(img)) {
      event.preventDefault(); event.stopPropagation(); watch(img);
    }
  };
  panel.addEventListener('error', handleError, true);
  panel.addEventListener('load', handleLoad, true);
  panel.addEventListener('click', handleClick, true);
  const Observer = panel.ownerDocument?.defaultView?.MutationObserver || globalThis.MutationObserver;
  const observer = typeof Observer === 'function' ? new Observer((records) => {
    for (const record of records) {
      if (record.type === 'attributes') watch(record.target);
      else record.addedNodes.forEach(scan);
    }
    for (const img of timers.keys()) if (!img.isConnected) { clear(img); lazyObserver?.unobserve(img); }
  }) : null;
  observer?.observe(panel, { childList: true, subtree: true, attributes: true, attributeFilter: ['src'] });
  scan(panel);
  return () => {
    active = false;
    observer?.disconnect();
    lazyObserver?.disconnect();
    for (const img of timers.keys()) clear(img);
    panel.removeEventListener('error', handleError, true);
    panel.removeEventListener('load', handleLoad, true);
    panel.removeEventListener('click', handleClick, true);
  };
}
