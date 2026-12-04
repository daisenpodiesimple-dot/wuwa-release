/**
 * @file avatar-emoji.js
 * @description 角色/群聊头像渲染、消息内表情包渲染，以及基于捕获阶段事件委托的图片加载失败降级处理（零内联 onerror）
 */

import { getFeixunAssets } from '../../../shared/contracts/feixun-assets.js';
import {
  buildFeixunSceneStyleVars,
  cleanFeixunMessageText,
  FX_EMOJI_ONLY_RE,
  FX_EMOJI_TAG_RE,
  parseFeixunPhotoTag,
  parseFeixunLocationTag,
  parseFeixunTransferTag,
  parseFeixunRedPacketTag,
} from '../../../shared/contracts/feixun-log-format.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { renderShellCreditMonoSvg } from '../../../shared/contracts/economy-icons.js';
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
  const photo = parseFeixunPhotoTag(clean);
  if (photo) {
    const styleVar = buildFeixunSceneStyleVars(photo.desc);
    const badgeText = photo.place || '照片';
    const badgeSvg = photo.place
      ? '<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2a7 7 0 0 0-7 7c0 5.25 7 13 7 13s7-7.75 7-13a7 7 0 0 0-7-7Zm0 9.5a2.5 2.5 0 1 1 0-5 2.5 2.5 0 0 1 0 5Z"/></svg>'
      : '<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M9 3 7.17 5H4a2 2 0 0 0-2 2v12a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V7a2 2 0 0 0-2-2h-3.17L15 3H9Zm3 15a5 5 0 1 1 0-10 5 5 0 0 1 0 10Z"/></svg>';
    return {
      html:
        `<div class="fxp-photo-card" style="${styleVar}">` +
          `<div class="fxp-photo-blur"></div><div class="fxp-photo-scrim"></div>` +
          `<span class="fxp-photo-badge">${badgeSvg}<span>${escHtml(badgeText)}</span></span>` +
          `<div class="fxp-photo-text">${escHtml(photo.desc)}</div>` +
        `</div>`,
      isEmojiOnly: false,
      isMediaCard: true,
    };
  }
  const loc = parseFeixunLocationTag(clean);
  if (loc) {
    return {
      html:
        `<div class="fxp-loc-card">` +
          `<div class="fxp-loc-head"><div class="fxp-loc-title">${escHtml(loc.place)}</div></div>` +
          `<div class="fxp-loc-map" aria-hidden="true">` +
            `<svg viewBox="0 0 260 110" preserveAspectRatio="xMidYMid slice">` +
              `<rect class="fxp-lm-land" width="260" height="110"/>` +
              `<path class="fxp-lm-park" d="M-4,72 Q34,54 66,76 T134,88 L134,114 L-4,114 Z"/>` +
              `<path class="fxp-lm-park" d="M168,-4 L264,-4 L264,44 Q224,52 196,30 T168,-4 Z"/>` +
              `<path class="fxp-lm-water" d="M-8,28 Q56,42 118,20 T268,36 L268,48 Q194,30 120,34 T-8,40 Z"/>` +
              `<g class="fxp-lm-blocks"><rect x="18" y="8" width="28" height="14" rx="3"/><rect x="54" y="6" width="22" height="16" rx="3"/><rect x="148" y="48" width="32" height="18" rx="3"/><rect x="192" y="58" width="38" height="16" rx="3"/><rect x="86" y="48" width="24" height="16" rx="3"/><rect x="150" y="76" width="28" height="18" rx="3"/></g>` +
              `<path class="fxp-lm-road-sub" d="M80,-4 L68,114 M186,-4 L172,114 M-4,66 L264,54"/>` +
              `<path class="fxp-lm-road-main" d="M-6,96 C62,76 116,58 144,34 C166,15 204,10 266,2"/>` +
              `<path class="fxp-lm-road-accent" d="M126,-4 L138,114"/>` +
            `</svg>` +
            `<svg class="fxp-loc-pin" viewBox="0 0 28 36" width="24" height="30"><path d="M14 1.5C7.1 1.5 1.5 7.05 1.5 13.9c0 9.05 11.2 19.65 11.68 20.1a1.2 1.2 0 0 0 1.64 0C15.3 33.55 26.5 22.95 26.5 13.9 26.5 7.05 20.9 1.5 14 1.5Z" fill="#07c160" stroke="#ffffff" stroke-width="1.8"/><circle cx="14" cy="13.5" r="4.8" fill="#ffffff"/></svg>` +
          `</div>` +
        `</div>`,
      isEmojiOnly: false,
      isMediaCard: true,
    };
  }
  const tx = parseFeixunTransferTag(clean);
  if (tx) {
    const settled = tx.status === 'accepted' || tx.status === 'refunded';
    const stText = tx.status === 'accepted' ? '已收款' : tx.status === 'refunded' ? '已退还' : tx.note || '请收款';
    const bg = settled ? '#fce1c3' : '#fa9d3b';
    const txSvg =
      tx.status === 'accepted'
        ? '<svg width="32" height="32" viewBox="0 0 38 38" fill="none"><circle cx="19" cy="19" r="16.5" stroke="#fff" stroke-width="2"/><path d="M12.2 19.3L16.9 24L26.2 14.5" stroke="#fff" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"/></svg>'
        : '<svg width="32" height="32" viewBox="0 0 38 38" fill="none"><circle cx="19" cy="19" r="16.5" stroke="#fff" stroke-width="2"/><path d="M12.5 15.6H25.2L21.8 12.2M25.5 22.4H12.8L16.2 25.8" stroke="#fff" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    return {
      html:
        `<div style="width:214px;border-radius:6px;overflow:hidden;background:${bg};color:#fff;box-shadow:0 1px 4px rgba(0,0,0,0.08);">` +
          `<div style="display:flex;align-items:center;gap:9px;padding:10px 11px;">` +
            `<span style="flex-shrink:0;display:inline-flex;">${txSvg}</span>` +
            `<div style="min-width:0;flex:1;text-align:left;"><div style="font-weight:600;font-size:13.5px;line-height:1.3;display:flex;align-items:center;gap:4px;">${renderShellCreditMonoSvg(14)}<span>${escHtml(formatShellCredits(tx.amount))} 贝币</span></div><div style="font-size:11px;opacity:0.9;margin-top:2px;">${escHtml(stText)}</div></div>` +
          `</div>` +
          `<div style="padding:4px 11px 5px;font-size:10.5px;background:#fff;color:#9ca3af;text-align:left;">飞讯转账</div>` +
        `</div>`,
      isEmojiOnly: false,
      isMediaCard: true,
    };
  }
  const rp = parseFeixunRedPacketTag(clean);
  if (rp) {
    const settled = rp.status === 'claimed' || rp.status === 'empty';
    const stText = rp.status === 'empty' ? '已被领完' : rp.status === 'claimed' ? '已领取' : '点击领取';
    const bg = settled ? '#fce1c3' : '#fa9d3b';
    const rpSvg = '<svg width="30" height="34" viewBox="0 0 36 42" fill="none"><rect x="2" y="2" width="32" height="38" rx="4.5" fill="#E3503E"/><path d="M2 6.5C2 4.01 4.01 2 6.5 2H29.5C31.99 2 34 4.01 34 6.5V15.5C28.8 19.6 23.5 21.4 18 21.4C12.5 21.4 7.2 19.6 2 15.5V6.5Z" fill="#EC6350"/><circle cx="18" cy="21.4" r="5.6" fill="#FBE09F" stroke="#F4C268" stroke-width="1"/><path d="M18 18.2L20.6 21.4L18 24.6L15.4 21.4L18 18.2Z" fill="#D54635"/></svg>';
    return {
      html:
        `<div style="width:214px;border-radius:6px;overflow:hidden;background:${bg};color:#fff;box-shadow:0 1px 4px rgba(0,0,0,0.08);">` +
          `<div style="display:flex;align-items:center;gap:9px;padding:10px 11px;">` +
            `<span style="flex-shrink:0;display:inline-flex;">${rpSvg}</span>` +
            `<div style="min-width:0;flex:1;text-align:left;"><div style="font-weight:600;font-size:13.5px;line-height:1.3;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escHtml(rp.note)}</div><div style="font-size:11px;opacity:0.9;margin-top:2px;">${escHtml(stText)}</div></div>` +
          `</div>` +
          `<div style="padding:4px 11px 5px;font-size:10.5px;background:#fff;color:#9ca3af;text-align:left;">飞讯红包</div>` +
        `</div>`,
      isEmojiOnly: false,
      isMediaCard: true,
    };
  }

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
    isMediaCard: false,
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
