/**
 * @file avatar-emoji.js
 * @description 角色/群聊头像渲染、消息内表情包渲染，以及基于捕获阶段事件委托的图片加载失败降级处理（零内联 onerror）
 */

import { getFeixunAssets } from '../../../shared/contracts/feixun-assets.js';
import {
  cleanFeixunMessageText,
  FX_EMOJI_ONLY_RE,
  FX_EMOJI_TAG_RE,
} from '../../../shared/contracts/feixun-log-format.js';
import { escHtml } from '../../../shared/utils/dom.js';

const AVATAR_PALETTE = [
  '#4a9eff',
  '#38b2ac',
  '#805ad5',
  '#dd6b20',
  '#d53f8c',
  '#3182ce',
  '#319795',
  '#667eea',
];

/**
 * 根据名称计算稳定的兜底头像背景色
 * @param {string} name
 * @returns {string}
 */
export function hashColor(name) {
  let h = 0;
  const str = String(name || '?');
  for (let i = 0; i < str.length; i++) {
    h = (h * 31 + str.charCodeAt(i)) >>> 0;
  }
  return AVATAR_PALETTE[h % AVATAR_PALETTE.length];
}

/**
 * 渲染单聊/群聊头像 HTML（图片失败由 bindImageFallbackGuard 捕获降级）
 * @param {string} name
 * @param {boolean} isGroup
 * @param {number} sizePx
 * @param {string} [extraClass]
 * @returns {string}
 */
export function renderAvatarHtml(name, isGroup, sizePx, extraClass) {
  const assets = getFeixunAssets();
  let src = '';
  if (assets) {
    try {
      src = isGroup
        ? assets.resolveGroupAvatar?.(name) || ''
        : assets.resolveAvatar?.(name) || '';
    } catch {
      // 忽略异常走首字兜底
    }
  }

  const cls = extraClass || 'fxp-msg-av';
  const rawInitial = String(name || '?').trim().charAt(0) || '?';
  const initial = escHtml(rawInitial);
  const bg = hashColor(name);
  const fontSize = Math.round(sizePx * 0.44);

  if (src) {
    return (
      `<img src="${escHtml(src)}" class="${escHtml(cls)}" alt="${escHtml(name)}" ` +
      `loading="lazy" decoding="async" data-av-fallback="1" ` +
      `data-av-cls="${escHtml(cls)}" data-av-size="${sizePx}" ` +
      `data-av-font="${fontSize}" data-av-bg="${bg}" data-av-initial="${initial}">`
    );
  }
  return (
    `<span class="${escHtml(cls)} fxp-av-fallback" ` +
    `style="width:${sizePx}px;height:${sizePx}px;font-size:${fontSize}px;background:${bg}">${initial}</span>`
  );
}

/**
 * 渲染本人自定义头像 HTML（默认未设置时返回空串，不展示任何头像或首字圆标）
 * @param {string} [extraClass]
 * @returns {string}
 */
export function renderUserAvatarHtml(extraClass) {
  const assets = getFeixunAssets();
  let src = '';
  try {
    src = assets?.resolveUserAvatar?.() || '';
  } catch {
    src = '';
  }
  if (!src) return '';
  const cls = extraClass || 'fxp-msg-av';
  return `<img src="${escHtml(src)}" class="${escHtml(cls)}" alt="" loading="lazy" decoding="async" data-user-av="1">`;
}

/**
 * 渲染单条聊天文本与内嵌/纯表情包标签
 * @param {string} rawContent
 * @returns {{ html: string, isEmojiOnly: boolean }}
 */
export function renderMessageContent(rawContent) {
  const clean = cleanFeixunMessageText(rawContent);
  const isEmojiOnly = FX_EMOJI_ONLY_RE.test(clean);
  const assets = getFeixunAssets();
  const emojiRe = new RegExp(FX_EMOJI_TAG_RE.source, 'g');

  let out = '';
  let lastIdx = 0;
  let m;
  let hasResolvedImg = false;

  while ((m = emojiRe.exec(clean)) !== null) {
    if (m.index > lastIdx) {
      const piece = clean.slice(lastIdx, m.index);
      if (!isEmojiOnly) out += escHtml(piece);
    }
    const rawName = m[1].trim();
    const info = assets && typeof assets.resolveEmoji === 'function' ? assets.resolveEmoji(rawName) : null;
    if (info && info.url) {
      hasResolvedImg = true;
      const cls = isEmojiOnly ? 'fxp-emoji-big' : 'fxp-emoji-inline';
      out += (
        `<img src="${escHtml(info.url)}" class="${cls}" ` +
        `title="${escHtml(info.key || rawName)}" alt="[表情:${escHtml(rawName)}]" ` +
        `loading="lazy" decoding="async" data-emoji-fallback="${escHtml(rawName)}">`
      );
    } else {
      out += `<span class="fxp-emoji-tag-fallback">[表情: ${escHtml(rawName)}]</span>`;
    }
    lastIdx = emojiRe.lastIndex;
  }

  if (lastIdx < clean.length) {
    const tail = clean.slice(lastIdx);
    if (!isEmojiOnly) out += escHtml(tail);
  }

  return {
    html: out || escHtml(clean),
    isEmojiOnly: isEmojiOnly && hasResolvedImg,
  };
}

/**
 * 在外壳根容器上捕获阶段监听图片加载失败，安全替换为兜底 DOM（替代内联 onerror）
 * @param {import('../../../shared/utils/dom.js').DisposableStore} disposables
 * @param {HTMLElement | null} root
 */
export function bindImageFallbackGuard(disposables, root) {
  if (!root) return;
  disposables.listen(
    root,
    'error',
    (event) => {
      const target = event.target;
      if (!(target instanceof HTMLImageElement)) return;

      if (target.getAttribute('data-user-av') === '1') {
        target.remove();
        return;
      }

      if (target.getAttribute('data-av-fallback') === '1') {
        const cls = target.getAttribute('data-av-cls') || 'fxp-msg-av';
        const size = target.getAttribute('data-av-size') || '34';
        const font = target.getAttribute('data-av-font') || '15';
        const bg = target.getAttribute('data-av-bg') || '#4a9eff';
        const initial = target.getAttribute('data-av-initial') || '?';

        const span = document.createElement('span');
        span.className = `${cls} fxp-av-fallback`;
        span.style.width = `${size}px`;
        span.style.height = `${size}px`;
        span.style.fontSize = `${font}px`;
        span.style.background = bg;
        span.textContent = initial;
        target.replaceWith(span);
        return;
      }

      const emojiFallback = target.getAttribute('data-emoji-fallback');
      if (emojiFallback !== null) {
        const span = document.createElement('span');
        span.className = 'fxp-emoji-tag-fallback';
        span.textContent = `[表情: ${emojiFallback}]`;
        target.replaceWith(span);
      }
    },
    true
  );
}
