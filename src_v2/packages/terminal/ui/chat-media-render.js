/**
 * @file chat-media-render.js
 * @description 飞讯聊天流中的「照片卡片」（复用动态氛围光晕卡，纯内嵌展示不弹灯箱）与「位置卡片」（类微信抽象矢量地图）渲染及交互
 */

import { escHtml } from '../../../shared/utils/dom.js';
import {
  buildFeixunSceneStyleVars,
  parseFeixunPhotoTag,
  parseFeixunLocationTag,
  parseFeixunTransferTag,
  parseFeixunRedPacketTag,
} from '../../../shared/contracts/feixun-log-format.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { renderShellCreditMonoSvg } from '../../../shared/contracts/economy-icons.js';
import { loadMomentMediaUrl } from '../core/moments-media.js';
import { resolveChatShareMeta, parseFeixunShareTag } from '../core/chat-share-format.js';
import { hydrateMediaImages } from './kit/media.js';
import { buildWechatRedPacketSvg, buildWechatTransferSvg } from './payment-icons.js';

export { resolveChatShareMeta };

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

export function resolveChatTransferMeta(msg) {
  if (!msg) return null;
  if (msg.type === 'transfer' && msg.transfer) {
    const targetName = String(msg.transfer.targetName || '').trim();
    return {
      amount: Number(msg.transfer.amount) || 0,
      note: String(msg.transfer.note || '').trim(),
      status: msg.transfer.status || 'pending',
      fromUser: Boolean(msg.transfer.fromUser),
      targetKey: String(msg.transfer.targetKey || '').trim(),
      targetName,
      isGroup: Boolean(msg.transfer.isGroup || targetName),
    };
  }
  const parsed = parseFeixunTransferTag(msg.content);
  if (parsed) {
    const targetName = String(parsed.targetName || '').trim();
    return { ...parsed, fromUser: Boolean(msg.isUser), targetKey: '', targetName, isGroup: Boolean(targetName) };
  }
  return null;
}

export function resolveChatRedPacketMeta(msg) {
  if (!msg) return null;
  if (msg.type === 'redpacket' && msg.redpacket) {
    return {
      total: Number(msg.redpacket.total) || 0,
      count: Number(msg.redpacket.count) || 1,
      mode: msg.redpacket.mode || 'lucky',
      scope: msg.redpacket.scope || 'group',
      note: String(msg.redpacket.note || '恭喜发财，大吉大利').trim(),
      status: msg.redpacket.status || 'open',
      fromUser: Boolean(msg.redpacket.fromUser),
      screenPending: Boolean(msg.redpacket.screenPending),
      screenFailed: Boolean(msg.redpacket.screenFailed),
    };
  }
  const parsed = parseFeixunRedPacketTag(msg.content);
  if (parsed) {
    return { ...parsed, scope: parsed.scope || 'group', fromUser: Boolean(msg.isUser), screenPending: false, screenFailed: false };
  }
  return null;
}

export function buildChatTransferCardHtml(meta, msgId) {
  const settled = meta.status === 'accepted' || meta.status === 'refunded';
  const targetName = String(meta.targetName || '').trim();
  let stText = '';
  if (targetName) {
    stText = meta.status === 'accepted'
      ? `向 ${targetName} 转账 · 已收款`
      : meta.status === 'refunded'
        ? `向 ${targetName} 转账 · 已退还`
        : meta.note ? `给 ${targetName} · ${meta.note}` : `向 ${targetName} 转账`;
  } else {
    stText = meta.status === 'accepted'
      ? '已收款'
      : meta.status === 'refunded'
        ? '已退还'
        : meta.note || (meta.fromUser ? '待对方收款' : '请收款');
  }
  const footText = targetName ? `飞讯转账 · 收款人：${targetName}` : '飞讯转账';
  return (
    `<div class="fx-pay-card is-transfer${settled ? ' is-settled' : ''}" data-pay-card="transfer" data-msgid="${escHtml(msgId || '')}">` +
      `<div class="fx-pay-card-body">` +
        `<span class="fx-pay-card-ico">${buildWechatTransferSvg(meta.status, 38)}</span>` +
        `<div class="fx-pay-card-info">` +
          `<div class="fx-pay-card-title">${renderShellCreditMonoSvg(15, 'fx-pay-sc-ico')}<span>${escHtml(formatShellCredits(meta.amount))} 贝币</span></div>` +
          `<div class="fx-pay-card-sub">${escHtml(stText)}</div>` +
        `</div>` +
      `</div>` +
      `<div class="fx-pay-card-foot">${escHtml(footText)}</div>` +
    `</div>`
  );
}

export function buildChatRedPacketCardHtml(meta, msgId) {
  const settled = meta.status === 'claimed' || meta.status === 'empty';
  const isPrivate = meta.scope === 'private';
  let stText = '';
  if (meta.screenFailed) stText = '状态核验失败 · 点击重试';
  else if (meta.screenPending) stText = '正在核验群成员...';
  else if (isPrivate) {
    stText = settled
      ? (meta.fromUser ? '对方已领取' : '已领取')
      : (meta.fromUser ? '待对方领取' : '点击领取');
  } else {
    stText = meta.status === 'empty'
      ? '已被领完'
      : meta.status === 'claimed'
        ? '已领取'
        : meta.fromUser ? '查看领取详情' : '点击领取';
  }
  return (
    `<div class="fx-pay-card is-redpacket${settled ? ' is-settled' : ''}" data-pay-card="redpacket" data-msgid="${escHtml(msgId || '')}">` +
      `<div class="fx-pay-card-body">` +
        `<span class="fx-pay-card-ico">${buildWechatRedPacketSvg(34, 39)}</span>` +
        `<div class="fx-pay-card-info">` +
          `<div class="fx-pay-card-title">${escHtml(meta.note || '恭喜发财，大吉大利')}</div>` +
          `<div class="fx-pay-card-sub">${escHtml(stText)}</div>` +
        `</div>` +
      `</div>` +
      `<div class="fx-pay-card-foot">飞讯红包</div>` +
    `</div>`
  );
}

/**
 * 渲染聊天区照片卡片（直接复用公共 .fx-scene-photo / .fx-photo-box 视觉体系）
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
      ? `<span class="fx-photo-place-badge"><i class="fa-solid fa-location-dot"></i><span>${escHtml(place)}</span></span>`
      : '';
    const capHtml = desc
      ? `<div class="fx-photo-cap-overlay">${escHtml(desc)}</div>`
      : '';
    return (
      `<div class="fx-photo-box fx-chat-photo-real">` +
        `<img class="fx-photo-img" data-chat-media-id="${escHtml(imageId)}" src="" loading="lazy" decoding="async" alt="照片">` +
        placeBadge +
        capHtml +
      `</div>`
    );
  }

  const styleVar = buildFeixunSceneStyleVars(`${msgId || ''}|${desc}`);
  const badgeText = place || '照片';
  const badgeIcon = place ? 'fa-location-dot' : 'fa-camera';
  return (
    `<div class="fx-scene-photo fx-chat-scene-photo" style="${styleVar}">` +
      `<div class="fx-scene-blur"></div>` +
      `<div class="fx-scene-scrim"></div>` +
      `<span class="fx-scene-badge"><i class="fa-solid ${badgeIcon}"></i><span>${escHtml(badgeText)}</span></span>` +
      `<div class="fx-scene-text">${escHtml(desc)}</div>` +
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
            `<path d="M14 1.5C7.1 1.5 1.5 7.05 1.5 13.9c0 9.05 11.2 19.65 11.68 20.1a1.2 1.2 0 0 0 1.64 0C15.3 33.55 26.5 22.95 26.5 13.9 26.5 7.05 20.9 1.5 14 1.5Z" fill="#2f7de0" stroke="#ffffff" stroke-width="1.8"/>` +
            `<circle cx="14" cy="13.5" r="4.8" fill="#ffffff"/>` +
          `</svg>` +
        `</div>` +
      `</div>` +
    `</div>`
  );
}

export function buildChatShareCardHtml(meta, msgId) {
  const isForum = meta.kind === 'forum';
  const headTitle = isForum
    ? meta.title || '无标题帖子'
    : `${meta.authorName || '好友'}的动态`;
  const snippet = meta.snippet || (isForum ? `来自 ${meta.sourceLabel || '索拉论坛'}` : '点击查看动态详情');
  const footLeft = isForum ? (meta.sourceLabel || '索拉论坛') : '好友动态';
  const footRight = meta.targetId ? (isForum ? '查看原帖' : '查看动态') : '';
  const iconCls = isForum ? 'fa-comments' : 'fa-compass';
  return (
    `<div class="fx-share-card${meta.targetId ? ' is-clickable' : ''}" data-share-card="${escHtml(meta.kind)}" data-msgid="${escHtml(msgId || '')}">` +
      `<div class="fx-share-card-body">` +
        `<div class="fx-share-card-main">` +
          `<div class="fx-share-card-title">${escHtml(headTitle)}</div>` +
          `<div class="fx-share-card-desc">${escHtml(snippet)}</div>` +
        `</div>` +
        `<span class="fx-share-card-ico is-${escHtml(meta.kind)}"><i class="fa-solid ${iconCls}"></i></span>` +
      `</div>` +
      `<div class="fx-share-card-foot"><span>${escHtml(footLeft)}</span>${footRight ? `<span class="fx-share-card-jump">${escHtml(footRight)}</span>` : ''}</div>` +
    `</div>`
  );
}

/**
 * 异步加载聊天流内所有本地真实照片（复用 moments-media.js IndexedDB）
 * @param {any} $root
 */
export function hydrateChatPhotos($root) {
  hydrateMediaImages($root, 'data-chat-media-id', loadMomentMediaUrl);
}

/**
 * 格式化联系人列表或引用条中的照片/位置/分享简短预览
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
  const share = parseFeixunShareTag(rawText);
  if (share) {
    const label = share.kind === 'forum' ? share.title : share.snippet;
    const shortTxt = label && label.length > 18 ? `${label.slice(0, 18)}…` : (label || '');
    return share.kind === 'forum' ? `[帖子] ${shortTxt}` : `[动态] ${shortTxt}`;
  }
  const tx = parseFeixunTransferTag(rawText);
  if (tx) return tx.targetName ? `[转账给${tx.targetName}] ${formatShellCredits(tx.amount)} 贝币` : `[转账] ${formatShellCredits(tx.amount)} 贝币`;
  const rp = parseFeixunRedPacketTag(rawText);
  if (rp) return `[红包] ${rp.note}`;
  return null;
}
