/**
 * @file economy-icons.js
 * @description 跨模块共享贝币图标契约：彩色版走 GitHub TerminalIcons/shell_credit.svg，单色线稿版走 inline currentColor SVG
 */

import { escHtml } from '../utils/dom.js';

/** 贝币彩色立体图标（GitHub -> jsDelivr 主源） */
export const SHELL_CREDIT_ICON_URL =
  'https://testingcf.jsdelivr.net/gh/daisenpodiesimple-dot/wuwa-release@main/TerminalIcons/shell_credit.svg';

/** 贝币单色线稿图标（24x24 currentColor，适配深浅主题与橙底白字卡片） */
const SHELL_CREDIT_MONO_PATHS =
  '<path d="M1.9 10.2L1.65 11.4A10.45 9.35 -11 0 0 22.05 14.3L22.3 13.1" stroke="currentColor" stroke-width="1.15" stroke-linecap="round" stroke-linejoin="round" opacity="0.55"/>' +
  '<ellipse cx="12.1" cy="11.2" rx="10.45" ry="9.35" transform="rotate(-11 12.1 11.2)" stroke="currentColor" stroke-width="1.45"/>' +
  '<ellipse cx="11.8" cy="11.35" rx="7.65" ry="6.9" transform="rotate(-11 11.8 11.35)" stroke="currentColor" stroke-width="1.25"/>' +
  '<path d="M8.95 4.95L9.75 3.25L11.1 4.3ZM11.6 18.2L13 19.9L14.1 18Z" fill="currentColor"/>' +
  '<path d="M4.3 12.25C5.8 13.25 7.8 13.15 9.75 12.45" stroke="currentColor" stroke-width="1.2" stroke-linecap="round"/>' +
  '<circle cx="13.2" cy="14.75" r="3.25" stroke="currentColor" stroke-width="1.25"/>' +
  '<path d="M15.1 12.55C15.85 13.65 15.55 15.15 14.3 15.8C13.05 16.45 11.6 15.8 11.4 14.5C11.25 13.45 12.1 12.7 13.05 12.8C13.85 12.9 14.25 13.65 13.9 14.3C13.6 14.75 13 14.85 12.7 14.4" stroke="currentColor" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"/>';

/**
 * 渲染单色贝币 SVG（随当前文本 color 着色）
 * @param {number} [sizePx=14]
 * @param {string} [extraClass='']
 * @returns {string}
 */
export function renderShellCreditMonoSvg(sizePx = 14, extraClass = '') {
  const s = Math.max(10, Math.round(Number(sizePx) || 14));
  const cls = extraClass ? `fx-sc-mono ${extraClass}` : 'fx-sc-mono';
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" width="${s}" height="${s}" class="${escHtml(cls)}" aria-hidden="true" style="display:inline-block;vertical-align:-0.16em;flex-shrink:0;">${SHELL_CREDIT_MONO_PATHS}</svg>`;
}

/**
 * 渲染彩色贝币图标（<img>，支持 Terminal 多源降级缓存）
 * @param {number} [sizePx=15]
 * @param {string} [resolvedSrc]
 * @param {string} [extraClass='']
 * @returns {string}
 */
export function renderShellCreditIconImg(sizePx = 15, resolvedSrc = SHELL_CREDIT_ICON_URL, extraClass = '') {
  const s = Math.max(10, Math.round(Number(sizePx) || 15));
  const src = String(resolvedSrc || SHELL_CREDIT_ICON_URL);
  const cls = extraClass ? `fx-sc-img ${extraClass}` : 'fx-sc-img';
  return `<img src="${escHtml(src)}" data-orig-src="${escHtml(SHELL_CREDIT_ICON_URL)}" alt="贝币" width="${s}" height="${s}" class="${escHtml(cls)}" style="width:${s}px;height:${s}px;object-fit:contain;vertical-align:-0.18em;flex-shrink:0;display:inline-block;" loading="lazy" decoding="async"/>`;
}
