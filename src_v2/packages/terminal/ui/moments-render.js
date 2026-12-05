/**
 * @file moments-render.js
 * @description 好友动态流与局部增量 HTML 渲染（圆形头像、氛围模糊照片卡、真实照片图注、正文摘要与互动弹窗）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { getJQ } from '../core/host-env.js';
import { getFxUserProfile } from '../core/storage-config.js';
import { fxMatchEmojiKey, fxOrigEmojiUrls } from '../core/image-cache.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-system.js';
import {
  getCurrentGameTime,
  fxParseGameTime,
  fxResolveAvatar,
  fxWashEmojiTags,
  isPostludeModeActive,
} from '../core/time-quote.js';
import {
  MOMENTS_PLAYER_TOKEN,
  getMomentsConfig,
  getMomentsUnreadMeta,
  getMomentNotifications,
} from '../core/moments-store.js';
import {
  resolveMomentActorName,
  formatRelativeMomentTime,
  getMainlineSyncedPosts,
} from '../core/moments-planner.js';
import { loadMomentMediaUrl } from '../core/moments-media.js';
import { hasPendingMomentsTask } from '../core/moments-engine.js';
import { getForumUnreadMeta } from '../core/forum-store.js';
import { getBountyPendingBadgeCount } from '../core/bounty-store.js';
import { getMomentsPageLimit, buildFeedLazyFooterHtml } from '../core/feed-time-pager.js';
import { hydrateMediaImages } from './kit/media.js';

const SCENE_PALETTES = [
  ['#1d2a44', '#5b8def', '#93c5fd', '#38bdf8'],
  ['#2f2136', '#f59e0b', '#fb7185', '#f472b6'],
  ['#192f34', '#14b8a6', '#38bdf8', '#22d3ee'],
  ['#26203c', '#8b5cf6', '#c084fc', '#60a5fa'],
  ['#1b2e26', '#22c55e', '#34d399', '#67e8f9'],
  ['#332420', '#fb923c', '#f59e0b', '#fca5a5'],
  ['#1e2738', '#6366f1', '#38bdf8', '#818cf8'],
  ['#31212f', '#ec4899', '#a855f7', '#fb7185'],
  ['#1d2c36', '#0ea5e9', '#2dd4bf', '#93c5fd'],
  ['#2d2822', '#d97706', '#fbbf24', '#f472b6'],
];

function hashSeed(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  }
  return h >>> 0;
}

export function renderTextWithEmojis(rawText, isComment = false) {
  const washed = fxWashEmojiTags(rawText || '');
  const cls = isComment ? 'fx-mom-comment-emoji' : 'fx-mom-inline-emoji';
  const parts = [];
  const regex = /\[表情[:：]\s*([^\]]+)\]/g;
  let lastIdx = 0;
  let m;
  while ((m = regex.exec(washed)) !== null) {
    if (m.index > lastIdx) parts.push(escHtml(washed.slice(lastIdx, m.index)));
    const key = fxMatchEmojiKey(m[1].trim());
    const origUrl = key ? fxOrigEmojiUrls[key] || FEIXUN_DB.emojis[key] : '';
    if (key && origUrl) {
      const src = fxResolveEmojiRenderSrc(origUrl);
      parts.push(`<img class="${cls}" src="${escHtml(src)}" data-orig-src="${escHtml(origUrl)}" alt="${escHtml(key)}" data-mom-emoji-name="${escHtml(key)}">`);
    } else {
      parts.push(escHtml(m[0]));
    }
    lastIdx = regex.lastIndex;
  }
  if (lastIdx < washed.length) parts.push(escHtml(washed.slice(lastIdx)));
  return parts.join('');
}

function resolveAuthorAvatarHtml(authorKey, clickable = false) {
  const isPlayer = authorKey === MOMENTS_PLAYER_TOKEN;
  const name = resolveMomentActorName(authorKey);
  const avatarSrc = isPlayer
    ? getFxUserProfile().avatar
    : fxResolveAvatar(authorKey) || getDefaultAvatarBase64();
  const cls = clickable && !isPlayer ? 'fx-mom-avatar-wrap is-clickable' : 'fx-mom-avatar-wrap';
  const attrs = clickable && !isPlayer
    ? ` data-mom-open-chat="${escHtml(authorKey)}" title="查看 ${escHtml(name)} 的资料"`
    : '';
  if (avatarSrc) {
    return `<div class="${cls}"${attrs}><img src="${escHtml(avatarSrc)}" alt="${escHtml(name)}"></div>`;
  }
  const initial = escHtml((name || '漂').slice(0, 1));
  return `<div class="${cls}"${attrs}><span class="fx-mom-avatar-fallback">${initial}</span></div>`;
}

export function buildScenePhotoHtml(post) {
  const seed = hashSeed(`${post.id}|${post.scene}`);
  const pal = SCENE_PALETTES[seed % SCENE_PALETTES.length];
  const x1 = 15 + (seed % 30);
  const y1 = 16 + ((seed >>> 5) % 28);
  const x2 = 62 + ((seed >>> 10) % 28);
  const y2 = 58 + ((seed >>> 15) % 30);
  const x3 = 34 + ((seed >>> 20) % 34);
  const y3 = 38 + ((seed >>> 24) % 30);
  const styleVar =
    `--sc-base:${pal[0]};--sc-c1:${pal[1]};--sc-c2:${pal[2]};--sc-c3:${pal[3]};` +
    `--sc-x1:${x1}%;--sc-y1:${y1}%;--sc-x2:${x2}%;--sc-y2:${y2}%;--sc-x3:${x3}%;--sc-y3:${y3}%;`;
  const badgeText = post.place ? post.place : '随手拍';
  const badgeIcon = post.place ? 'fa-location-dot' : 'fa-camera';
  return (
    `<div class="fx-mom-scene-photo" style="${styleVar}">` +
      `<div class="fx-mom-scene-blur"></div>` +
      `<div class="fx-mom-scene-scrim"></div>` +
      `<span class="fx-mom-scene-badge"><i class="fa-solid ${badgeIcon}"></i><span>${escHtml(badgeText)}</span></span>` +
      `<div class="fx-mom-scene-text">${escHtml(post.scene)}</div>` +
    `</div>`
  );
}

export function buildPlayerPhotoHtml(post) {
  const placeBadgeHtml = post.place
    ? `<span class="fx-mom-photo-place-badge"><i class="fa-solid fa-location-dot"></i><span>${escHtml(post.place)}</span></span>`
    : '';
  const capHtml = post.imageCaption
    ? `<div class="fx-mom-photo-cap-overlay">${escHtml(post.imageCaption)}</div>`
    : '';
  return (
    `<div class="fx-mom-photo-box" data-mom-open-lightbox="${escHtml(post.id)}" data-mom-caption="${escHtml(post.imageCaption || '')}">` +
      `<img class="fx-mom-photo-img" data-mom-media-id="${escHtml(post.imageId)}" src="" alt="动态配图">` +
      placeBadgeHtml +
      capHtml +
    `</div>`
  );
}

function buildActorLinkHtml(actorKey, extraCls = '') {
  const name = resolveMomentActorName(actorKey);
  if (!actorKey || actorKey === MOMENTS_PLAYER_TOKEN) {
    return extraCls ? `<span class="${extraCls}">${escHtml(name)}</span>` : escHtml(name);
  }
  const cls = extraCls ? `${extraCls} fx-mom-actor-link` : 'fx-mom-actor-link';
  return `<span class="${cls}" data-mom-open-chat="${escHtml(actorKey)}" title="查看 ${escHtml(name)} 的资料">${escHtml(name)}</span>`;
}

export function buildInteractBoxHtml(post, replyingCommentId = '') {
  const likes = Array.isArray(post?.likes) ? post.likes : [];
  const comments = Array.isArray(post?.comments) ? post.comments : [];
  const likesHtml = likes.length > 0
    ? `<div class="fx-mom-likes"><i class="fa-regular fa-heart"></i>${likes.map((k) => buildActorLinkHtml(k)).join('、')}</div>`
    : '';
  const commentsHtml = comments.length > 0
    ? `<div class="fx-mom-comments">${comments.map((c) => {
        const cAuthorHtml = buildActorLinkHtml(c.author, 'fx-mom-c-name');
        const replyPrefix = c.replyTo
          ? ` 回复 ${buildActorLinkHtml(c.replyTo, 'fx-mom-c-name')}`
          : '';
        const isReplying = replyingCommentId && replyingCommentId === c.id;
        return (
          `<div class="fx-mom-comment-row${isReplying ? ' is-replying' : ''}" data-mom-reply-comment="${escHtml(post.id)}" data-mom-comment-id="${escHtml(c.id)}" data-mom-reply-author="${escHtml(c.author)}">` +
            `<div class="fx-mom-comment-text">${cAuthorHtml}${replyPrefix}：${renderTextWithEmojis(c.text, true)}</div>` +
            `<button type="button" class="fx-mom-c-del" data-mom-del-comment="${escHtml(c.id)}" data-post-id="${escHtml(post.id)}" title="删除评论">✕</button>` +
          `</div>`
        );
      }).join('')}</div>`
    : '';
  if (!likesHtml && !commentsHtml) return '';
  return `<div class="fx-mom-interact">${likesHtml}${commentsHtml}</div>`;
}

export function buildReplyDrawerInnerHtml(postId, replyTarget = '') {
  const targetName = replyTarget ? resolveMomentActorName(replyTarget) : '';
  return (
    `<div class="fx-mom-reply-box" data-post-id="${escHtml(postId)}">` +
      (targetName
        ? `<div class="fx-mom-reply-target"><span>回复 ${escHtml(targetName)}</span><button type="button" class="fx-mom-reply-target-clear" title="改为直接评论动态">✕</button></div>`
        : '') +
      `<div class="fx-mom-reply-row">` +
        `<div class="fx-tok-wrap is-single-line is-mom-reply">` +
          `<div class="fx-input-mirror fx-tok-mirror" aria-hidden="true"></div>` +
          `<input type="text" class="fx-mom-reply-input fx-tok-input" maxlength="500" placeholder="${targetName ? `回复 ${escHtml(targetName)}...` : '写一句评论...'}">` +
        `</div>` +
        `<button type="button" class="fx-mom-reply-emoji-btn" data-mom-emoji-trigger="reply" data-emoji-trigger="1" data-post-id="${escHtml(postId)}" title="插入表情包"><i class="fa-regular fa-face-smile"></i></button>` +
        `<button type="button" class="fx-mom-reply-send" data-post-id="${escHtml(postId)}">发送</button>` +
      `</div>` +
    `</div>`
  );
}

export function hydrateMomentPhotos($root) {
  hydrateMediaImages($root, 'data-mom-media-id', loadMomentMediaUrl);
}

export function updateDiscoverBadge() {
  const p$ = getJQ();
  if (!p$) return;
  const { count, author, notifCount, latestNotifAuthor } = getMomentsUnreadMeta();
  const forumUnread = getForumUnreadMeta();
  const hasMomUnread = count > 0 || notifCount > 0;
  const hasForumUnread = forumUnread.count > 0 || forumUnread.notifCount > 0;
  const postludeUnlocked = isPostludeModeActive();
  const bountyPending = postludeUnlocked ? getBountyPendingBadgeCount() : 0;
  p$('#fx-discover-badge').toggle(hasMomUnread || hasForumUnread || bountyPending > 0);
  const $btyCell = p$('#fx-discover-open-bounty');
  if ($btyCell.length) $btyCell.toggleClass('is-locked', !postludeUnlocked);
  p$('#fx-discover-bounty-lock').css('display', postludeUnlocked ? 'none' : 'inline-flex');
  const $btyBadge = p$('#fx-discover-bounty-badge');
  if ($btyBadge.length) {
    if (bountyPending > 0) $btyBadge.text(String(bountyPending)).css('display', 'inline-flex');
    else $btyBadge.hide();
  }

  const $prev = p$('#fx-discover-mom-preview');
  if ($prev.length) {
    if (hasMomUnread) {
      const pickAuthor = author || latestNotifAuthor;
      const src =
        (pickAuthor && pickAuthor !== MOMENTS_PLAYER_TOKEN ? fxResolveAvatar(pickAuthor) : '') ||
        getDefaultAvatarBase64();
      p$('#fx-discover-mom-preview-img').attr('src', src);
      $prev.css('display', 'inline-flex');
    } else {
      $prev.hide();
    }
  }
  const $frmBadge = p$('#fx-discover-forum-badge');
  if ($frmBadge.length) {
    const totalFrm = forumUnread.count + forumUnread.notifCount;
    if (totalFrm > 0) {
      $frmBadge.text(totalFrm > 99 ? '99+' : String(totalFrm)).css('display', 'inline-flex');
    } else {
      $frmBadge.hide();
    }
  }
  const $notifWrap = p$('#fx-mom-notif-wrap');
  if ($notifWrap.length) {
    if (notifCount > 0) {
      const avSrc =
        (latestNotifAuthor && latestNotifAuthor !== MOMENTS_PLAYER_TOKEN ? fxResolveAvatar(latestNotifAuthor) : '') ||
        getDefaultAvatarBase64();
      p$('#fx-mom-notif-avatar').attr('src', avSrc);
      p$('#fx-mom-notif-text').text(`收到 ${notifCount} 条新互动`);
      $notifWrap.addClass('is-show');
    } else {
      $notifWrap.removeClass('is-show');
    }
  }
  const $frmNotifWrap = p$('#fx-frm-notif-wrap');
  if ($frmNotifWrap.length) {
    if (forumUnread.notifCount > 0) {
      p$('#fx-frm-notif-text').text(`收到 ${forumUnread.notifCount} 条新回复`);
      $frmNotifWrap.addClass('is-show');
    } else {
      $frmNotifWrap.removeClass('is-show');
    }
  }
}

export function renderDiscoverTab() {
  updateDiscoverBadge();
}

export function buildMainlineSyncChipHtml({
  syncOn,
  isSynced,
  excluded,
  idAttrName,
  actionAttrName,
  actionTargetId,
  itemLabel = '内容',
}) {
  if (!syncOn) return '';
  const safeId = escHtml(actionTargetId || '');
  if (isSynced) {
    return `<button type="button" class="fx-mom-sync-chip" ${actionAttrName}="toggle-sync" ${idAttrName}="${safeId}" title="${escHtml(itemLabel)}会同步给正文，点击可排除">正文可见</button>`;
  }
  if (excluded) {
    return `<button type="button" class="fx-mom-sync-chip is-off" ${actionAttrName}="toggle-sync" ${idAttrName}="${safeId}" title="已排除正文同步，点击恢复">已排除</button>`;
  }
  return `<button type="button" class="fx-mom-sync-chip is-unlinked" disabled title="当前未同步正文">未同步正文</button>`;
}

export function buildMomentsStreamHtml(plan, { activeReplyPostId = '', activeReplyTarget = '', activeReplyCommentId = '', hasSearch = false } = {}) {
  const allPosts = plan.posts || [];
  if (allPosts.length === 0) {
    const emptyText = plan.friends.length > 0
      ? '这里还很安静。点右下角刷新看看好友动态，或点右下角相机按钮发一条。'
      : '发下来的日常会留在这里。解锁好友后，大家就能互相看到新动态。';
    return `<div class="fx-mom-empty">${escHtml(emptyText)}</div>`;
  }

  const posts = hasSearch ? allPosts : allPosts.slice(0, getMomentsPageLimit());
  const cfg = getMomentsConfig();
  const syncOn = cfg.sync_to_mainline !== false;
  const syncedSet = plan.syncedPostIds || new Set();
  const nowParsed = fxParseGameTime(getCurrentGameTime());
  const htmlParts = [];

  posts.forEach((post) => {
    const isPlayerPost = post.author === MOMENTS_PLAYER_TOKEN;
    const authorName = resolveMomentActorName(post.author);
    const likes = Array.isArray(post.likes) ? post.likes : [];
    const playerLiked = likes.includes(MOMENTS_PLAYER_TOKEN);
    const relTime = formatRelativeMomentTime(post.time, nowParsed);
    const isSynced = syncOn && syncedSet.has(post.id);
    const isBusyReact = hasPendingMomentsTask(post.id);
    const canReact = (post.audience || []).some((k) => plan.friends.includes(k)) ||
      (!isPlayerPost && plan.friends.includes(post.author));

    const photoHtml = post.imageId
      ? buildPlayerPhotoHtml(post)
      : post.scene
        ? buildScenePhotoHtml(post)
        : '';
    const placeHtml =
      post.place && !post.scene && !post.imageId
        ? `<div class="fx-mom-place"><i class="fa-solid fa-location-dot"></i><span>${escHtml(post.place)}</span></div>`
        : '';
    const syncChipHtml = buildMainlineSyncChipHtml({
      syncOn,
      isSynced,
      excluded: Boolean(post.excludeFromMainline),
      actionAttrName: 'data-mom-action',
      idAttrName: 'data-post-id',
      actionTargetId: post.id,
      itemLabel: '这条动态',
    });
    const delBtnHtml = isPlayerPost
      ? `<button type="button" class="fx-mom-del-link" data-mom-action="delete" data-post-id="${escHtml(post.id)}">删除</button>`
      : `<button type="button" class="fx-mom-del-link is-icon-only" data-mom-action="delete" data-post-id="${escHtml(post.id)}" title="删除这条动态"><i class="fa-regular fa-trash-can"></i></button>`;

    const isReplyOpen = activeReplyPostId === post.id;
    const replyDrawerHtml =
      `<div class="fx-mom-reply-wrap${isReplyOpen ? ' is-open' : ''}" data-reply-wrap="${escHtml(post.id)}">` +
        `<div class="fx-mom-reply-inner">${isReplyOpen ? buildReplyDrawerInnerHtml(post.id, activeReplyTarget) : ''}</div>` +
      `</div>`;
    const interactSlotHtml =
      `<div class="fx-mom-interact-slot" data-interact-slot="${escHtml(post.id)}">` +
        buildInteractBoxHtml(post, isReplyOpen ? activeReplyCommentId : '') +
      `</div>`;

    const reactBtnHtml = canReact
      ? `<button type="button" class="fx-mom-act-btn${isBusyReact ? ' is-busy' : ''}" data-mom-action="react" data-post-id="${escHtml(post.id)}"${isBusyReact ? ' disabled' : ''} title="看看好友有没有新点赞或回复">` +
          `<i class="${isBusyReact ? 'fa-solid fa-spinner fa-spin' : 'fa-regular fa-comment-dots'}"></i>` +
          `<span>${isBusyReact ? '等待回应...' : '等回应'}</span>` +
        `</button>`
      : '';

    htmlParts.push(
      `<article class="fx-mom-card" data-post-id="${escHtml(post.id)}">` +
        resolveAuthorAvatarHtml(post.author, true) +
        `<div class="fx-mom-body">` +
          `<div class="fx-mom-head-row">` +
            `<div class="fx-mom-author">${buildActorLinkHtml(post.author)}</div>` +
            `<div class="fx-mom-head-sync">${syncChipHtml}</div>` +
          `</div>` +
          (post.text ? `<div class="fx-mom-text">${renderTextWithEmojis(post.text, false)}</div>` : '') +
          photoHtml + placeHtml +
          `<div class="fx-mom-footer">` +
            `<div class="fx-mom-meta-left">` +
              `<span class="fx-mom-time" title="${escHtml(post.time || '')}">${escHtml(relTime)}</span>` +
              delBtnHtml +
            `</div>` +
            `<div class="fx-mom-actions">` +
              `<button type="button" class="fx-mom-act-btn${playerLiked ? ' is-liked' : ''}" data-mom-action="like" data-post-id="${escHtml(post.id)}"><i class="${playerLiked ? 'fa-solid' : 'fa-regular'} fa-heart"></i><span>${playerLiked ? '已赞' : '赞'}</span></button>` +
              `<button type="button" class="fx-mom-act-btn${isReplyOpen ? ' is-active' : ''}" data-mom-action="comment" data-post-id="${escHtml(post.id)}"><i class="fa-regular fa-comment"></i><span>评论</span></button>` +
              reactBtnHtml +
            `</div>` +
          `</div>` +
          replyDrawerHtml + interactSlotHtml +
        `</div>` +
      `</article>`
    );
  });

  if (!hasSearch) {
    htmlParts.push(buildFeedLazyFooterHtml(posts.length, allPosts.length, 'data-mom-action'));
  }
  return htmlParts.join('');
}

export function buildDigestModalContent() {
  const cfg = getMomentsConfig();
  if (cfg.sync_to_mainline === false) {
    return {
      meta: '当前已在「动态设置」中关闭正文同步，好友动态世界书条目已自动卸载。',
      html: '<div class="fx-mom-empty" style="padding:26px 8px;">未开启正文同步</div>',
    };
  }
  const posts = getMainlineSyncedPosts();
  const modeHint = cfg.sync_prioritize_interacted ? '（优先包含你点赞或评论过的动态）' : '';
  const meta = `独立世界书条目同步中（深度 ${cfg.sync_depth}）${modeHint}：最多同步 ${cfg.sync_limit} 条（当前命中 ${posts.length} 条，无动态时自动卸载）。`;
  if (posts.length === 0) {
    return { meta, html: '<div class="fx-mom-empty" style="padding:26px 8px;">当前暂无同步给正文的动态</div>' };
  }
  const html = posts.map((p) => {
    const author = resolveMomentActorName(p.author);
    const likes = (p.likes || []).map(resolveMomentActorName);
    const cCount = (p.comments || []).length;
    const extra = [];
    if (p.imageId) extra.push(p.imageCaption ? `配图：${p.imageCaption}` : '配图：本机照片');
    else if (p.scene) extra.push(`随手拍：${p.scene}`);
    if (likes.length) extra.push(`赞：${likes.join('、')}`);
    if (cCount > 0) extra.push(`评论 ${cCount} 条`);
    return (
      `<div class="fx-mom-digest-item">` +
        `<div class="fx-mom-digest-head"><span>${escHtml(author)}</span><span>${escHtml(p.time || '')}</span></div>` +
        `<div>${escHtml(fxWashEmojiTags(p.text || '（无文字）'))}</div>` +
        (extra.length ? `<div style="margin-top:4px;font-size:11px;color:var(--fx-time);">${escHtml(extra.join(' · '))}</div>` : '') +
      `</div>`
    );
  }).join('');
  return { meta, html };
}

export function buildNotifModalHtml() {
  const list = getMomentNotifications();
  if (list.length === 0) {
    return '<div class="fx-mom-empty" style="padding:28px 8px;">暂时还没有收到新的互动消息</div>';
  }
  return list.map((n) => {
    const actorName = resolveMomentActorName(n.actor);
    const av = fxResolveAvatar(n.actor) || getDefaultAvatarBase64();
    const actionTxt = n.kind === 'like' ? '赞了你的动态' : `评论：${n.text || ''}`;
    return (
      `<div class="fx-mom-notif-row" data-jump-post="${escHtml(n.postId)}">` +
        `<img src="${escHtml(av)}" alt="${escHtml(actorName)}">` +
        `<div class="fx-mom-notif-main">` +
          `<div><span class="fx-mom-c-name">${escHtml(actorName)}</span> ${escHtml(actionTxt)}</div>` +
          `<div class="fx-mom-notif-sub">${escHtml(n.postPreview || '')} · ${escHtml(n.time || '')}</div>` +
        `</div>` +
      `</div>`
    );
  }).join('');
}
