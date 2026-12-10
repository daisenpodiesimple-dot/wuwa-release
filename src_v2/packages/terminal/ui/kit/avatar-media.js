/**
 * @file kit/avatar-media.js
 * @description 终端公共头像渲染与兜底降级、顶栏跑马灯溢出检测、富文本表情解析与图片重试委托
 */

import { buildGithubAssetUrls } from '../../../../shared/utils/github-assets.js';
import { escHtml, asElement, isImgElement } from '../../../../shared/utils/dom.js';

export const DEFAULT_AVATAR_PALETTE = Object.freeze([
  '#4f81bd', '#c87d46', '#5e9678', '#7d68b8', '#b86277', '#3f8a9c', '#9c7a44',
]);

const EMOJI_TOKEN_RE = /\[表情[:：]\s*([^\]]+)\]/g;

export function hashAvatarColor(seed, palette = DEFAULT_AVATAR_PALETTE) {
  let h = 0;
  const s = String(seed || '匿');
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  const list = Array.isArray(palette) && palette.length ? palette : DEFAULT_AVATAR_PALETTE;
  return list[h % list.length];
}

export function resolveInitialChar(name, fallback = '漂') {
  const clean = String(name || '').trim();
  return clean ? clean.slice(0, 1) : fallback;
}

function serializeAttrs(attrs) {
  if (!attrs || typeof attrs !== 'object') return '';
  return Object.entries(attrs)
    .filter(([, v]) => v !== undefined && v !== null && v !== false)
    .map(([k, v]) => (v === true ? ` ${escHtml(k)}` : ` ${escHtml(k)}="${escHtml(v)}"`))
    .join('');
}

/** 统一渲染头像 HTML（无图或破图时展示单字占位兜底） */
export function renderAvatarHtml({
  src = '',
  origSrc = '',
  name = '',
  alt = '',
  fallbackChar = '漂',
  size = 0,
  shape = 'circle',
  wrapperClass = '',
  imgClass = 'fx-avatar-img',
  fallbackClass = 'fx-avatar-fallback',
  fallbackBg = '',
  title = '',
  attrs = null,
  lazy = true,
} = {}) {
  const initial = resolveInitialChar(name, fallbackChar);
  const rad = shape === 'rounded' ? 'border-radius:8px;' : shape === 'square' ? 'border-radius:0;' : '';
  const dim = size > 0 ? `width:${Number(size)}px;height:${Number(size)}px;` : '';
  const imgStyle = dim || rad ? ` style="${dim}${rad}object-fit:cover;"` : '';
  const fbBg = fallbackBg ? `background:${escHtml(fallbackBg)};` : '';
  const fbFont = size > 0 ? `font-size:${Math.max(11, Math.round(Number(size) * 0.44))}px;` : '';
  const fbStyle = dim || rad || fbBg || fbFont ? ` style="${dim}${rad}${fbBg}${fbFont}"` : '';
  const routedSrc = buildGithubAssetUrls(src)[0] || src;
  const sourceKey = origSrc || (routedSrc !== src ? src : '');
  const origAttr = sourceKey ? ` data-orig-src="${escHtml(sourceKey)}"` : '';
  const lazyAttr = lazy ? ' loading="lazy" decoding="async"' : '';
  const titleAttr = title ? ` title="${escHtml(title)}"` : '';
  const extraAttrs = serializeAttrs(attrs);

  const innerHtml = src
    ? `<img class="${escHtml(imgClass)}" src="${escHtml(routedSrc)}"${origAttr} alt="${escHtml(alt || name || '')}" data-avatar-fallback="${escHtml(initial)}" data-avatar-fallback-class="${escHtml(fallbackClass)}"${lazyAttr}${imgStyle}>`
    : `<span class="${escHtml(fallbackClass)}"${fbStyle}>${escHtml(initial)}</span>`;

  if (wrapperClass) return `<div class="${escHtml(wrapperClass)}"${titleAttr}${extraAttrs}>${innerHtml}</div>`;
  return (extraAttrs || titleAttr) ? innerHtml.replace(/^(<(?:img|span)\b)/, `$1${titleAttr}${extraAttrs}`) : innerHtml;
}

/** 统一捕获头像破图事件，原地降级为单字占位节点（零内联 onerror） */
export function bindAvatarFallback(rootEl, { disposables = null, defaultFallbackClass = 'fx-avatar-fallback' } = {}) {
  const root = asElement(rootEl);
  if (!root || typeof root.addEventListener !== 'function') return () => {};
  const handler = (ev) => {
    const target = ev.target;
    if (!isImgElement(target)) return;
    const source = target.dataset.origSrc || target.getAttribute('src') || '';
    if (buildGithubAssetUrls(source).length > 1 && target.dataset.fxRetry && target.dataset.fxBroken !== '1') return;
    const ch = target.getAttribute('data-avatar-fallback');
    if (ch === null || target.dataset?.avatarFallbackDone === '1') return;
    if (target.dataset) target.dataset.avatarFallbackDone = '1';
    const doc = target.ownerDocument || root.ownerDocument || (typeof document !== 'undefined' ? document : null);
    if (!doc) return;
    const span = doc.createElement('span');
    span.className = target.getAttribute('data-avatar-fallback-class') || defaultFallbackClass;
    span.textContent = ch;
    span.dataset.fxAvatarPlaceholder = '1';
    span.title = '点击重新加载';
    target.style.display = 'none';
    target.insertAdjacentElement?.('afterend', span);
  };
  if (disposables?.listen) { disposables.listen(root, 'error', handler, true); }
  else { root.addEventListener('error', handler, true); }
  return () => root.removeEventListener('error', handler, true);
}

/** 统一设置文案并在超出宽度时平滑开启双份无缝跑马灯（自动防重入定时器清理） */
export function syncMarqueeText(el, text, opts = {}) {
  const domEl = asElement(el) || el?.[0];
  if (!domEl) return () => {};
  if (domEl._fxMarqueeTimer) { clearTimeout(domEl._fxMarqueeTimer); domEl._fxMarqueeTimer = null; }

  const cleanText = String(text ?? '');
  const marqueeClass = opts.marqueeClass || 'fx-marquee';
  const contentClass = opts.contentClass || 'fx-marquee-content';
  const gapPx = Number.isFinite(opts.gapPx) ? opts.gapPx : 30;
  const delay = Number.isFinite(opts.delay) ? opts.delay : 180;
  const tolerance = Number.isFinite(opts.tolerance) ? opts.tolerance : 2;

  domEl.classList?.remove?.(marqueeClass);
  domEl.textContent = cleanText;
  if (domEl.style && opts.hideWhenEmpty !== false) domEl.style.display = cleanText ? '' : 'none';
  if (!cleanText) return () => {};

  const applyCheck = () => {
    domEl._fxMarqueeTimer = null;
    if (domEl.isConnected === false) return;
    if (typeof opts.isActive === 'function' && !opts.isActive()) return;
    if ((domEl.scrollWidth || 0) > (domEl.clientWidth || 0) + tolerance) {
      const safe = escHtml(cleanText);
      domEl.innerHTML = `<div class="${escHtml(contentClass)}"><span>${safe}</span><span style="padding-left:${gapPx}px;">${safe}</span></div>`;
      domEl.classList?.add?.(marqueeClass);
    }
  };

  if (delay <= 0) { applyCheck(); return () => {}; }
  domEl._fxMarqueeTimer = setTimeout(applyCheck, delay);
  const cancel = () => { if (domEl._fxMarqueeTimer) { clearTimeout(domEl._fxMarqueeTimer); domEl._fxMarqueeTimer = null; } };
  if (opts.disposables?.add) opts.disposables.add(cancel);
  return cancel;
}

export function extractEmojiTokens(rawText) {
  const list = [];
  const text = String(rawText ?? '');
  EMOJI_TOKEN_RE.lastIndex = 0;
  let m;
  while ((m = EMOJI_TOKEN_RE.exec(text)) !== null) list.push({ raw: m[0], name: m[1].trim(), index: m.index });
  return list;
}

/** 将含 `[表情: ...]` 的文本安全转义并渲染为内联图文 HTML */
export function renderRichTextWithEmojis(rawText, opts = {}) {
  const washed = typeof opts.wash === 'function' ? String(opts.wash(rawText ?? '') ?? '') : String(rawText ?? '');
  const imgClass = opts.imgClass || 'fx-inline-emoji';
  const resolveEmoji = typeof opts.resolveEmoji === 'function' ? opts.resolveEmoji : null;
  const renderEmoji = typeof opts.renderEmoji === 'function' ? opts.renderEmoji : null;

  const parts = [];
  EMOJI_TOKEN_RE.lastIndex = 0;
  let lastIdx = 0;
  let matchIdx = 0;
  let m;
  while ((m = EMOJI_TOKEN_RE.exec(washed)) !== null) {
    if (m.index > lastIdx) parts.push(escHtml(washed.slice(lastIdx, m.index)));
    const rawName = m[1].trim();
    const resolved = resolveEmoji ? resolveEmoji(rawName) : null;
    if (resolved?.src) {
      if (renderEmoji) {
        parts.push(renderEmoji(resolved, { fullMatch: m[0], index: matchIdx }));
      } else {
        const key = resolved.key || rawName;
        const routedSrc = buildGithubAssetUrls(resolved.src)[0] || resolved.src;
        const sourceKey = resolved.origSrc || (routedSrc !== resolved.src ? resolved.src : '');
        const origAttr = sourceKey ? ` data-orig-src="${escHtml(sourceKey)}"` : '';
        parts.push(`<img class="${escHtml(imgClass)}" src="${escHtml(routedSrc)}"${origAttr} alt="${escHtml(key)}" data-mom-emoji-name="${escHtml(key)}" loading="lazy" decoding="async">`);
      }
      matchIdx++;
    } else {
      parts.push(escHtml(m[0]));
    }
    lastIdx = EMOJI_TOKEN_RE.lastIndex;
  }
  if (lastIdx < washed.length) parts.push(escHtml(washed.slice(lastIdx)));
  return parts.join('');
}

/** 统一为容器内表情/媒体图片绑定单份委托点击重试与捕获阶段 load/error 处理 */
export function bindImageRetryHandler(rootEl, opts = {}) {
  const { selector = 'img[data-orig-src]', onRetry = null, onLoad: handleImgLoad = null, onError: handleImgError = null, disposables = null } = opts;
  const root = asElement(rootEl);
  if (!root || typeof root.addEventListener !== 'function') return () => {};
  const listen = (t, fn, cap) => (disposables?.listen ? disposables.listen(root, t, fn, cap) : root.addEventListener(t, fn, cap));
  const matchImg = (node) => isImgElement(node) && (!selector || node.matches?.(selector));
  const hLoad = (ev) => { if (matchImg(ev.target)) handleImgLoad?.(ev.target, ev); };
  const hErr = (ev) => { if (matchImg(ev.target)) handleImgError?.(ev.target, ev); };
  const hClick = (ev) => {
    const img = asElement(ev.target)?.closest?.(selector);
    if (img && isImgElement(img) && onRetry?.(img, ev)) { ev.preventDefault?.(); ev.stopPropagation?.(); }
  };
  if (handleImgLoad) listen('load', hLoad, true);
  if (handleImgError) listen('error', hErr, true);
  if (onRetry) listen('click', hClick, false);
  return () => {
    if (handleImgLoad) root.removeEventListener('load', hLoad, true);
    if (handleImgError) root.removeEventListener('error', hErr, true);
    if (onRetry) root.removeEventListener('click', hClick, false);
  };
}
