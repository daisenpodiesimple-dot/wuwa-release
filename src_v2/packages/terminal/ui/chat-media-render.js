/**
 * @file chat-media-render.js
 * @description 飞讯聊天流中的「照片卡片」（复用动态氛围光晕卡与本地实图灯箱）与「位置卡片」（类微信抽象矢量地图）渲染及交互
 */

import { escHtml } from '../../../shared/utils/dom.js';
import {
  buildFeixunSceneStyleVars,
  parseFeixunPhotoTag,
  parseFeixunLocationTag,
} from '../../../shared/contracts/feixun-log-format.js';
import { getJQ } from '../core/host-env.js';
import { loadMomentMediaUrl } from '../core/moments-media.js';

/**
 * 判断消息对象对应的照片元数据（兼容结构化 entry.photo 与纯文本 [照片: ...]）
 * @param {object} msg
 * @returns {{ desc: string, place: string, imageId: string } | null}
 */
export function resolveChatPhotoMeta(msg) {
  if (!msg) return null;
  if (msg.type === 'photo' && msg.photo) {
    return {
      desc: String(msg.photo.desc || '').trim(),
      place: String(msg.photo.place || '').trim(),
      imageId: String(msg.photo.imageId || '').trim(),
    };
  }
  const parsed = parseFeixunPhotoTag(msg.content);
  if (parsed) return { desc: parsed.desc, place: parsed.place, imageId: '' };
  return null;
}

/**
 * 判断消息对象对应的位置元数据（兼容结构化 entry.location 与纯文本 [位置: ...]）
 * @param {object} msg
 * @returns {{ place: string } | null}
 */
export function resolveChatLocationMeta(msg) {
  if (!msg) return null;
  if (msg.type === 'location' && msg.location?.place) {
    return { place: String(msg.location.place).trim() };
  }
  return parseFeixunLocationTag(msg.content);
}

/**
 * 渲染聊天区照片卡片（直接复用好友动态的 .fx-mom-scene-photo / .fx-mom-photo-box 视觉体系）
 * @param {{ desc: string, place: string, imageId: string }} meta
 * @param {string} msgId
 * @returns {string}
 */
export function buildChatPhotoCardHtml(meta, msgId) {
  const desc = meta.desc || '';
  const place = meta.place || '';
  const imageId = meta.imageId || '';

  if (imageId) {
    const placeBadge = place
      ? `<span class="fx-mom-photo-place-badge"><i class="fa-solid fa-location-dot"></i><span>${escHtml(place)}</span></span>`
      : '';
    const capHtml = desc
      ? `<div class="fx-mom-photo-cap-overlay">${escHtml(desc)}</div>`
      : '';
    return (
      `<div class="fx-mom-photo-box fx-chat-photo-real" data-chat-photo-open="real" data-photo-desc="${escHtml(desc)}" data-photo-place="${escHtml(place)}" title="点击查看大图">` +
        `<img class="fx-mom-photo-img" data-chat-media-id="${escHtml(imageId)}" src="" alt="照片">` +
        placeBadge +
        capHtml +
      `</div>`
    );
  }

  const styleVar = buildFeixunSceneStyleVars(`${msgId || ''}|${desc}`);
  const badgeText = place || '照片';
  const badgeIcon = place ? 'fa-location-dot' : 'fa-camera';
  return (
    `<div class="fx-mom-scene-photo fx-chat-scene-photo" style="${styleVar}" data-chat-photo-open="scene" data-photo-desc="${escHtml(desc)}" data-photo-place="${escHtml(place)}" data-photo-style="${escHtml(styleVar)}" title="点击查看完整照片">` +
      `<div class="fx-mom-scene-blur"></div>` +
      `<div class="fx-mom-scene-scrim"></div>` +
      `<span class="fx-mom-scene-badge"><i class="fa-solid ${badgeIcon}"></i><span>${escHtml(badgeText)}</span></span>` +
      `<div class="fx-mom-scene-text">${escHtml(desc)}</div>` +
    `</div>`
  );
}

/**
 * 渲染聊天区位置卡片（仿微信顶部单行地名 + 精致抽象矢量地图与定位针）
 * @param {{ place: string }} meta
 * @returns {string}
 */
export function buildChatLocationCardHtml(meta) {
  const place = String(meta?.place || '').trim();
  return (
    `<div class="fx-loc-card">` +
      `<div class="fx-loc-card-head">` +
        `<div class="fx-loc-card-title">${escHtml(place)}</div>` +
      `</div>` +
      `<div class="fx-loc-map" aria-hidden="true">` +
        `<svg class="fx-loc-map-svg" viewBox="0 0 260 110" preserveAspectRatio="xMidYMid slice">` +
          `<rect class="fx-lm-land" width="260" height="110"/>` +
          `<path class="fx-lm-park" d="M-4,72 Q34,54 66,76 T134,88 L134,114 L-4,114 Z"/>` +
          `<path class="fx-lm-park" d="M168,-4 L264,-4 L264,44 Q224,52 196,30 T168,-4 Z"/>` +
          `<path class="fx-lm-water" d="M-8,28 Q56,42 118,20 T268,36 L268,48 Q194,30 120,34 T-8,40 Z"/>` +
          `<g class="fx-lm-blocks">` +
            `<rect x="18" y="8" width="28" height="14" rx="3"/>` +
            `<rect x="54" y="6" width="22" height="16" rx="3"/>` +
            `<rect x="148" y="48" width="32" height="18" rx="3"/>` +
            `<rect x="192" y="58" width="38" height="16" rx="3"/>` +
            `<rect x="86" y="48" width="24" height="16" rx="3"/>` +
            `<rect x="28" y="46" width="26" height="14" rx="3"/>` +
            `<rect x="150" y="76" width="28" height="18" rx="3"/>` +
            `<rect x="196" y="82" width="30" height="14" rx="3"/>` +
          `</g>` +
          `<path class="fx-lm-road-sub" d="M80,-4 L68,114 M186,-4 L172,114 M-4,66 L264,54"/>` +
          `<path class="fx-lm-road-main" d="M-6,96 C62,76 116,58 144,34 C166,15 204,10 266,2"/>` +
          `<path class="fx-lm-road-accent" d="M126,-4 L138,114"/>` +
        `</svg>` +
        `<div class="fx-loc-pin-wrap">` +
          `<span class="fx-loc-pin-shadow"></span>` +
          `<span class="fx-loc-pin-pulse"></span>` +
          `<svg class="fx-loc-pin-svg" viewBox="0 0 28 36" width="26" height="33">` +
            `<path d="M14 1.5C7.1 1.5 1.5 7.05 1.5 13.9c0 9.05 11.2 19.65 11.68 20.1a1.2 1.2 0 0 0 1.64 0C15.3 33.55 26.5 22.95 26.5 13.9 26.5 7.05 20.9 1.5 14 1.5Z" fill="#07c160" stroke="#ffffff" stroke-width="1.8"/>` +
            `<circle cx="14" cy="13.5" r="4.8" fill="#ffffff"/>` +
          `</svg>` +
        `</div>` +
      `</div>` +
    `</div>`
  );
}

/**
 * 异步加载聊天流内所有本地真实照片（复用 moments-media.js IndexedDB）
 * @param {any} $root
 */
export function hydrateChatPhotos($root) {
  if (!$root || !$root.length) return;
  $root.find('img[data-chat-media-id]').each(function () {
    const imgEl = this;
    const mediaId = imgEl.getAttribute('data-chat-media-id');
    if (!mediaId || imgEl.dataset.loaded === '1') return;
    loadMomentMediaUrl(mediaId)
      .then((url) => {
        if (url && imgEl.isConnected) {
          imgEl.src = url;
          imgEl.dataset.loaded = '1';
        }
      })
      .catch(() => {});
  });
}

/**
 * 打开聊天照片灯箱（支持本地实图与氛围文字照片两种模式）
 * @param {HTMLElement} cardEl
 */
export function openChatPhotoLightbox(cardEl) {
  const p$ = getJQ();
  if (!p$ || !cardEl) return;
  const $lb = p$('#fx-chat-lightbox');
  if (!$lb.length) return;
  const mode = cardEl.getAttribute('data-chat-photo-open') || 'scene';
  const desc = cardEl.getAttribute('data-photo-desc') || '';
  const place = cardEl.getAttribute('data-photo-place') || '';
  const $stage = p$('#fx-chat-lightbox-stage').empty();

  if (mode === 'real') {
    const imgEl = cardEl.querySelector('img');
    const src = imgEl?.currentSrc || imgEl?.getAttribute('src') || '';
    if (!src) return;
    const placeHtml = place
      ? `<div class="fx-chat-lb-place"><i class="fa-solid fa-location-dot"></i><span>${escHtml(place)}</span></div>`
      : '';
    const capHtml = desc ? `<div class="fx-chat-lb-cap">${escHtml(desc)}</div>` : '';
    $stage.html(`<img class="fx-chat-lb-img" src="${escHtml(src)}" alt="照片">${placeHtml}${capHtml}`);
  } else {
    const styleVar = cardEl.getAttribute('data-photo-style') || buildFeixunSceneStyleVars(desc);
    const badgeText = place || '照片';
    const badgeIcon = place ? 'fa-location-dot' : 'fa-camera';
    $stage.html(
      `<div class="fx-mom-scene-photo fx-chat-lb-scene" style="${escHtml(styleVar)}">` +
        `<div class="fx-mom-scene-blur"></div>` +
        `<div class="fx-mom-scene-scrim"></div>` +
        `<span class="fx-mom-scene-badge"><i class="fa-solid ${badgeIcon}"></i><span>${escHtml(badgeText)}</span></span>` +
        `<div class="fx-mom-scene-text">${escHtml(desc)}</div>` +
      `</div>`
    );
  }
  $lb.addClass('is-open');
}

/**
 * 格式化联系人列表或引用条中的照片/位置简短预览
 * @param {string} rawText
 * @returns {string | null}
 */
export function formatChatMediaSummary(rawText) {
  const photo = parseFeixunPhotoTag(rawText);
  if (photo) {
    const shortDesc = photo.desc.length > 18 ? `${photo.desc.slice(0, 18)}…` : photo.desc;
    return `[照片] ${shortDesc}`;
  }
  const loc = parseFeixunLocationTag(rawText);
  if (loc) return `[位置] ${loc.place}`;
  return null;
}
