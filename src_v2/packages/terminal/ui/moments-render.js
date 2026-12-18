/**
 * @file moments-render.js
 * @description 好友动态流与局部增量 HTML 渲染（复用 list-widgets、avatar-media 与 task-runner 状态查询）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { getJQ } from '../core/host-env.js';
import { getFxUserProfile } from '../core/storage-config.js';
import { fxMatchEmojiKey, fxOrigEmojiUrls } from '../core/image-cache.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-system.js';
import {
  getCurrentGameTime, fxParseGameTime, fxResolveAvatar, fxWashEmojiTags, isPostludeModeActive,
} from '../core/time-quote.js';
import { MOMENTS_PLAYER_TOKEN, getMomentsConfig, getMomentsUnreadMeta, getMomentNotifications } from '../core/moments-store.js';
import {
  resolveMomentActorName, formatRelativeMomentTime, getMainlineSyncedPosts,
  getUnlockedMomentFriends, resolveMomentPostAudience, isRestrictedMomentPost,
} from '../core/moments-planner.js';
import { loadMomentMediaUrl } from '../core/moments-media.js';
import { isTaskInFlight } from '../core/services/task-runner.js';
import { getForumUnreadMeta } from '../core/forum-store.js';
import { getBountyPendingBadgeCount } from '../core/bounty-store.js';
import { getMomentsPageLimit } from '../core/feed-time-pager.js';
import { hydrateMediaImages } from './kit/media.js';
import { renderEmptyState, renderPager, renderSummaryCardList } from './kit/list-widgets.js';
import { renderAvatarHtml, renderRichTextWithEmojis, extractEmojiTokens } from './kit/avatar-media.js';

const SCENE_PALETTES = [
  ['#1d2a44', '#5b8def', '#93c5fd', '#38bdf8'], ['#2f2136', '#f59e0b', '#fb7185', '#f472b6'],
  ['#192f34', '#14b8a6', '#38bdf8', '#22d3ee'], ['#26203c', '#8b5cf6', '#c084fc', '#60a5fa'],
  ['#1b2e26', '#22c55e', '#34d399', '#67e8f9'], ['#332420', '#fb923c', '#f59e0b', '#fca5a5'],
  ['#1e2738', '#6366f1', '#38bdf8', '#818cf8'], ['#31212f', '#ec4899', '#a855f7', '#fb7185'],
  ['#1d2c36', '#0ea5e9', '#2dd4bf', '#93c5fd'], ['#2d2822', '#d97706', '#fbbf24', '#f472b6'],
];

function hashSeed(str) {
  let h = 2166136261;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

const resolveMomentsEmoji = (rawKey) => {
  const key = fxMatchEmojiKey(rawKey);
  const origUrl = key ? fxOrigEmojiUrls[key] || FEIXUN_DB.emojis[key] : '';
  return key && origUrl ? { key, origSrc: origUrl, src: fxResolveEmojiRenderSrc(origUrl) } : null;
};

export function renderTextWithEmojis(rawText, isComment = false) {
  return renderRichTextWithEmojis(rawText, {
    wash: fxWashEmojiTags,
    imgClass: isComment ? 'fx-inline-emoji is-sm fx-mom-comment-emoji' : 'fx-inline-emoji fx-mom-inline-emoji',
    resolveEmoji: resolveMomentsEmoji,
  });
}

function resolveAuthorAvatarHtml(authorKey, clickable = false) {
  const isPlayer = authorKey === MOMENTS_PLAYER_TOKEN;
  const name = resolveMomentActorName(authorKey);
  const avatarSrc = isPlayer ? getFxUserProfile().avatar : fxResolveAvatar(authorKey) || getDefaultAvatarBase64();
  const canOpen = clickable && !isPlayer;
  return renderAvatarHtml({
    src: avatarSrc, name, fallbackChar: '漂', size: 40,
    wrapperClass: canOpen ? 'fx-mom-avatar-wrap is-clickable' : 'fx-mom-avatar-wrap',
    imgClass: 'fx-avatar-img', fallbackClass: 'fx-mom-avatar-fallback',
    title: canOpen ? `查看 ${name} 的资料` : '',
    attrs: canOpen ? { 'data-mom-open-chat': authorKey } : null,
    lazy: true,
  });
}

export function buildScenePhotoHtml(post) {
  const seed = hashSeed(`${post.id}|${post.scene}`);
  const pal = SCENE_PALETTES[seed % SCENE_PALETTES.length];
  const styleVar = [
    `--sc-base:${pal[0]}`, `--sc-c1:${pal[1]}`, `--sc-c2:${pal[2]}`, `--sc-c3:${pal[3]}`,
    `--sc-x1:${15 + (seed % 30)}%`, `--sc-y1:${16 + ((seed >>> 5) % 28)}%`,
    `--sc-x2:${62 + ((seed >>> 10) % 28)}%`, `--sc-y2:${58 + ((seed >>> 15) % 30)}%`,
    `--sc-x3:${34 + ((seed >>> 20) % 34)}%`, `--sc-y3:${38 + ((seed >>> 24) % 30)}%`,
  ].join(';');
  const badgeText = post.place || '随手拍';
  const badgeIcon = post.place ? 'fa-location-dot' : 'fa-camera';
  return (
    `<div class="fx-scene-photo" style="${styleVar};">` +
      `<div class="fx-scene-blur"></div><div class="fx-scene-scrim"></div>` +
      `<span class="fx-scene-badge"><i class="fa-solid ${badgeIcon}"></i><span>${escHtml(badgeText)}</span></span>` +
      `<div class="fx-scene-text">${escHtml(post.scene)}</div>` +
    `</div>`
  );
}

export function buildPlayerPhotoHtml(post) {
  const placeBadgeHtml = post.place ? `<span class="fx-photo-place-badge"><i class="fa-solid fa-location-dot"></i><span>${escHtml(post.place)}</span></span>` : '';
  const capHtml = post.imageCaption ? `<div class="fx-photo-cap-overlay">${escHtml(post.imageCaption)}</div>` : '';
  return (
    `<div class="fx-photo-box" data-mom-open-lightbox="${escHtml(post.id)}" data-mom-caption="${escHtml(post.imageCaption || '')}">` +
      `<img class="fx-photo-img" data-mom-media-id="${escHtml(post.imageId)}" src="" alt="动态配图" loading="lazy" decoding="async">${placeBadgeHtml}${capHtml}` +
    `</div>`
  );
}

const COMMENT_MENTION_BOUNDARY_RE = /^[\s,，。！？!?、；;：:~～…—\-@\[\]【】「」『』]/;

function buildMentionAliasList(unlockedFriends) {
  const list = Array.isArray(unlockedFriends) ? unlockedFriends : getUnlockedMomentFriends();
  const pairs = [];
  const seen = new Set();
  for (const key of list) {
    if (!key || key === MOMENTS_PLAYER_TOKEN) continue;
    const dName = resolveMomentActorName(key);
    if (dName && !seen.has(dName)) { seen.add(dName); pairs.push({ alias: dName, key }); }
    if (!seen.has(key)) { seen.add(key); pairs.push({ alias: key, key }); }
  }
  return pairs.sort((a, b) => b.alias.length - a.alias.length);
}

function renderCommentPlainWithMentions(plainSlice, aliasPairs) {
  if (!plainSlice || !plainSlice.includes('@') || aliasPairs.length === 0) return escHtml(plainSlice);
  let out = '';
  let last = 0;
  for (let i = 0; i < plainSlice.length; i++) {
    if (plainSlice.charCodeAt(i) !== 64) continue;
    if (i > 0 && /[A-Za-z0-9_]/.test(plainSlice.charAt(i - 1))) continue;
    const rest = plainSlice.slice(i + 1);
    for (const { alias, key } of aliasPairs) {
      if (!rest.startsWith(alias)) continue;
      const nextCh = rest.charAt(alias.length);
      if (nextCh && !COMMENT_MENTION_BOUNDARY_RE.test(nextCh)) continue;
      if (i > last) out += escHtml(plainSlice.slice(last, i));
      const dName = resolveMomentActorName(key);
      out += `<span class="fx-mom-c-mention fx-mom-actor-link" data-mom-open-chat="${escHtml(key)}" title="查看 ${escHtml(dName)} 的资料">@${escHtml(alias)}</span>`;
      i += alias.length;
      last = i + 1;
      break;
    }
  }
  if (last < plainSlice.length) out += escHtml(plainSlice.slice(last));
  return out;
}

function renderMomentCommentText(rawText, aliasPairs) {
  const washed = String(fxWashEmojiTags(rawText ?? '') ?? '');
  if (!washed.includes('@') || aliasPairs.length === 0) return renderTextWithEmojis(rawText, true);
  const emojiTokens = extractEmojiTokens(washed);
  if (emojiTokens.length === 0) return renderCommentPlainWithMentions(washed, aliasPairs);
  const parts = [];
  let cursor = 0;
  for (const tok of emojiTokens) {
    if (tok.index > cursor) parts.push(renderCommentPlainWithMentions(washed.slice(cursor, tok.index), aliasPairs));
    const resolved = resolveMomentsEmoji(tok.name);
    if (resolved?.src) {
      const key = resolved.key || tok.name;
      const origAttr = resolved.origSrc ? ` data-orig-src="${escHtml(resolved.origSrc)}"` : '';
      parts.push(`<img class="fx-inline-emoji is-sm fx-mom-comment-emoji" src="${escHtml(resolved.src)}"${origAttr} alt="${escHtml(key)}" data-mom-emoji-name="${escHtml(key)}">`);
    } else {
      parts.push(escHtml(tok.raw));
    }
    cursor = tok.index + tok.raw.length;
  }
  if (cursor < washed.length) parts.push(renderCommentPlainWithMentions(washed.slice(cursor), aliasPairs));
  return parts.join('');
}

function buildActorLinkHtml(actorKey, extraCls = '') {
  const name = resolveMomentActorName(actorKey);
  if (!actorKey || actorKey === MOMENTS_PLAYER_TOKEN) return extraCls ? `<span class="${extraCls}">${escHtml(name)}</span>` : escHtml(name);
  const cls = extraCls ? `${extraCls} fx-mom-actor-link` : 'fx-mom-actor-link';
  return `<span class="${cls}" data-mom-open-chat="${escHtml(actorKey)}" title="查看 ${escHtml(name)} 的资料">${escHtml(name)}</span>`;
}

export function buildInteractBoxHtml(post, replyingCommentId = '', unlockedFriends = null) {
  const likes = Array.isArray(post?.likes) ? post.likes : [];
  const comments = Array.isArray(post?.comments) ? post.comments : [];
  const postVisible = comments.some((c) => String(c?.text || '').includes('@'))
    ? resolveMomentPostAudience(post, unlockedFriends)
    : [];
  const aliasPairs = postVisible.length > 0 ? buildMentionAliasList(postVisible) : [];
  const likesHtml = likes.length > 0 ? `<div class="fx-mom-likes"><i class="fa-regular fa-heart"></i>${likes.map((k) => buildActorLinkHtml(k)).join('、')}</div>` : '';
  const commentsHtml = comments.length > 0
    ? `<div class="fx-mom-comments">${comments.map((c) => {
        const replyPrefix = c.replyTo ? ` 回复 ${buildActorLinkHtml(c.replyTo, 'fx-mom-c-name')}` : '';
        const isReplying = replyingCommentId && replyingCommentId === c.id;
        return (
          `<div class="fx-mom-comment-row${isReplying ? ' is-replying' : ''}" data-mom-reply-comment="${escHtml(post.id)}" data-mom-comment-id="${escHtml(c.id)}" data-mom-reply-author="${escHtml(c.author)}">` +
            `<div class="fx-mom-comment-text">${buildActorLinkHtml(c.author, 'fx-mom-c-name')}${replyPrefix}：${renderMomentCommentText(c.text, aliasPairs)}</div>` +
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
      (targetName ? `<div class="fx-mom-reply-target"><span>回复 ${escHtml(targetName)}</span><button type="button" class="fx-mom-reply-target-clear" title="改为直接评论动态">✕</button></div>` : '') +
      `<div class="fx-mom-reply-row">` +
        `<div class="fx-tok-wrap is-single-line is-mom-reply"><div class="fx-input-mirror fx-tok-mirror" aria-hidden="true"></div><input type="text" class="fx-mom-reply-input fx-tok-input" maxlength="500" placeholder="${targetName ? `回复 ${escHtml(targetName)}...` : '写一句评论...'}"></div>` +
        `<button type="button" class="fx-mom-reply-at-btn" data-mom-mention-trigger="reply" data-post-id="${escHtml(postId)}" title="提及好友">@</button>` +
        `<button type="button" class="fx-mom-reply-emoji-btn" data-mom-emoji-trigger="reply" data-emoji-trigger="1" data-post-id="${escHtml(postId)}" title="插入表情包"><i class="fa-regular fa-face-smile"></i></button>` +
        `<button type="button" class="fx-mom-reply-send" data-post-id="${escHtml(postId)}">发送</button>` +
      `</div>` +
    `</div>`
  );
}

export function hydrateMomentPhotos($root) {
  hydrateMediaImages($root, 'data-mom-media-id', loadMomentMediaUrl);
}

function setEntryBadge(p$, sel, count, cap99 = false) {
  const $el = p$(sel);
  if (!$el.length) return;
  if (count > 0) $el.text(cap99 && count > 99 ? '99+' : String(count)).css('display', 'inline-flex');
  else $el.hide();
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

  p$('#fx-discover-badge, #fx-classic-discover-badge').toggle(hasMomUnread || hasForumUnread || bountyPending > 0);
  setEntryBadge(p$, '#fx-app-moments-badge', count + notifCount, true);
  const $btyCell = p$('#fx-discover-open-bounty');
  if ($btyCell.length) $btyCell.toggleClass('is-locked', !postludeUnlocked);
  p$('#fx-discover-bounty-lock').css('display', postludeUnlocked ? 'none' : 'inline-flex');
  setEntryBadge(p$, '#fx-discover-bounty-badge, #fx-app-bounty-badge', bountyPending, false);
  setEntryBadge(p$, '#fx-discover-forum-badge, #fx-app-forum-badge', forumUnread.count + forumUnread.notifCount, true);

  const $prev = p$('#fx-discover-mom-preview');
  if ($prev.length) {
    if (hasMomUnread) {
      const pick = author || latestNotifAuthor;
      p$('#fx-discover-mom-preview-img').attr('src', (pick && pick !== MOMENTS_PLAYER_TOKEN ? fxResolveAvatar(pick) : '') || getDefaultAvatarBase64());
      $prev.css('display', 'inline-flex');
    } else $prev.hide();
  }
  const $notifWrap = p$('#fx-mom-notif-wrap');
  if ($notifWrap.length) {
    if (notifCount > 0) {
      p$('#fx-mom-notif-avatar').attr('src', (latestNotifAuthor && latestNotifAuthor !== MOMENTS_PLAYER_TOKEN ? fxResolveAvatar(latestNotifAuthor) : '') || getDefaultAvatarBase64());
      p$('#fx-mom-notif-text').text(`收到 ${notifCount} 条新互动`);
      $notifWrap.addClass('is-show');
    } else $notifWrap.removeClass('is-show');
  }
  const $frmNotifWrap = p$('#fx-frm-notif-wrap');
  if ($frmNotifWrap.length) {
    if (forumUnread.notifCount > 0) { p$('#fx-frm-notif-text').text(`收到 ${forumUnread.notifCount} 条新回复`); $frmNotifWrap.addClass('is-show'); }
    else $frmNotifWrap.removeClass('is-show');
  }
}

export const renderDiscoverTab = () => updateDiscoverBadge();

export function buildMainlineSyncChipHtml({ syncOn, isSynced, excluded, idAttrName, actionAttrName, actionTargetId, itemLabel = '内容' }) {
  if (!syncOn) return '';
  const safeId = escHtml(actionTargetId || '');
  if (isSynced) return `<button type="button" class="fx-mom-sync-chip" ${actionAttrName}="toggle-sync" ${idAttrName}="${safeId}" title="${escHtml(itemLabel)}会同步给正文，点击可排除">正文可见</button>`;
  if (excluded) return `<button type="button" class="fx-mom-sync-chip is-off" ${actionAttrName}="toggle-sync" ${idAttrName}="${safeId}" title="已排除正文同步，点击恢复">已排除</button>`;
  return `<button type="button" class="fx-mom-sync-chip is-unlinked" disabled title="当前未同步正文">未同步正文</button>`;
}

function buildMomentCardHtml(post, ctx) {
  const { syncOn, syncedSet, nowParsed, friends, activeReplyPostId, activeReplyTarget, activeReplyCommentId } = ctx;
  const isPlayerPost = post.author === MOMENTS_PLAYER_TOKEN;
  const playerLiked = (Array.isArray(post.likes) ? post.likes : []).includes(MOMENTS_PLAYER_TOKEN);
  const relTime = formatRelativeMomentTime(post.time, nowParsed);
  const isBusyReact = isTaskInFlight('moments', (t) => !t._finished && t.payload?.targetPostId === post.id);
  const canReact = resolveMomentPostAudience(post, friends).length > 0;
  const photoHtml = post.imageId ? buildPlayerPhotoHtml(post) : post.scene ? buildScenePhotoHtml(post) : '';
  const placeHtml = post.place && !post.scene && !post.imageId ? `<div class="fx-mom-place"><i class="fa-solid fa-location-dot"></i><span>${escHtml(post.place)}</span></div>` : '';
  const syncChipHtml = buildMainlineSyncChipHtml({
    syncOn, isSynced: syncOn && syncedSet.has(post.id), excluded: Boolean(post.excludeFromMainline),
    actionAttrName: 'data-mom-action', idAttrName: 'data-post-id', actionTargetId: post.id, itemLabel: '这条动态',
  });
  const delBtnHtml = isPlayerPost
    ? `<button type="button" class="fx-mom-del-link" data-mom-action="delete" data-post-id="${escHtml(post.id)}">删除</button>`
    : `<button type="button" class="fx-mom-del-link is-icon-only" data-mom-action="delete" data-post-id="${escHtml(post.id)}" title="删除这条动态"><i class="fa-regular fa-trash-can"></i></button>`;
  const aclTagHtml = isPlayerPost && post.customAcl && Array.isArray(post.audience)
    ? `<span class="fx-mom-acl-tag" title="可见好友：${escHtml(post.audience.map(resolveMomentActorName).join('、'))}"><i class="fa-solid fa-user-group"></i><span>${post.audience.length}人可见</span></span>`
    : '';
  const remindsHtml = Array.isArray(post.remindFriends) && post.remindFriends.length > 0
    ? `<div class="fx-mom-reminds">提到了：${post.remindFriends.map((k) => buildActorLinkHtml(k)).join('、')}</div>`
    : '';
  const isReplyOpen = activeReplyPostId === post.id;
  const shareBtnHtml = `<button type="button" class="fx-mom-act-btn" data-mom-action="share" data-post-id="${escHtml(post.id)}" title="转发到飞讯聊天"><i class="fa-solid fa-share"></i><span>分享</span></button>`;
  const reactBtnHtml = canReact
    ? `<button type="button" class="fx-mom-act-btn${isBusyReact ? ' is-busy' : ''}" data-mom-action="react" data-post-id="${escHtml(post.id)}"${isBusyReact ? ' disabled' : ''} title="看看好友有没有新点赞或回复"><i class="${isBusyReact ? 'fa-solid fa-spinner fa-spin' : 'fa-regular fa-comment-dots'}"></i><span>${isBusyReact ? '等待回应...' : '等回应'}</span></button>`
    : '';

  return (
    `<article class="fx-mom-card" data-post-id="${escHtml(post.id)}">` +
      resolveAuthorAvatarHtml(post.author, true) +
      `<div class="fx-mom-body">` +
        `<div class="fx-mom-head-row"><div class="fx-mom-author">${buildActorLinkHtml(post.author)}</div><div class="fx-mom-head-sync">${syncChipHtml}</div></div>` +
        (post.text ? `<div class="fx-mom-text">${renderTextWithEmojis(post.text, false)}</div>` : '') +
        `${photoHtml}${placeHtml}${remindsHtml}` +
        `<div class="fx-mom-footer"><div class="fx-mom-meta-left"><span class="fx-mom-time" title="${escHtml(post.time || '')}">${escHtml(relTime)}</span>${aclTagHtml}${delBtnHtml}</div>` +
          `<div class="fx-mom-actions"><button type="button" class="fx-mom-act-btn${playerLiked ? ' is-liked' : ''}" data-mom-action="like" data-post-id="${escHtml(post.id)}"><i class="${playerLiked ? 'fa-solid' : 'fa-regular'} fa-heart"></i><span>${playerLiked ? '已赞' : '赞'}</span></button><button type="button" class="fx-mom-act-btn${isReplyOpen ? ' is-active' : ''}" data-mom-action="comment" data-post-id="${escHtml(post.id)}"><i class="fa-regular fa-comment"></i><span>评论</span></button>${shareBtnHtml}${reactBtnHtml}</div></div>` +
        `<div class="fx-mom-reply-wrap${isReplyOpen ? ' is-open' : ''}" data-reply-wrap="${escHtml(post.id)}"><div class="fx-mom-reply-inner">${isReplyOpen ? buildReplyDrawerInnerHtml(post.id, activeReplyTarget) : ''}</div></div>` +
        `<div class="fx-mom-interact-slot" data-interact-slot="${escHtml(post.id)}">${buildInteractBoxHtml(post, isReplyOpen ? activeReplyCommentId : '', ctx.friends)}</div>` +
      `</div>` +
    `</article>`
  );
}

export function buildMomentsSliceHtml(plan, startIdx = 0, endIdx = getMomentsPageLimit(), {
  activeReplyPostId = '', activeReplyTarget = '', activeReplyCommentId = '', includePager = true,
} = {}) {
  const allPosts = plan.posts || [];
  const posts = allPosts.slice(startIdx, endIdx);
  const cfg = getMomentsConfig();
  const ctx = {
    syncOn: cfg.sync_to_mainline !== false,
    syncedSet: plan.syncedPostIds || new Set(),
    nowParsed: fxParseGameTime(getCurrentGameTime()),
    friends: plan.friends || [],
    activeReplyPostId,
    activeReplyTarget,
    activeReplyCommentId,
  };
  const htmlParts = posts.map((post) => buildMomentCardHtml(post, ctx));
  if (includePager) {
    htmlParts.push(renderPager({ shownCount: Math.min(endIdx, allPosts.length), totalCount: allPosts.length, pageSize: 10, action: 'load-more', actionAttr: 'data-mom-action' }));
  }
  return htmlParts.join('');
}

export function buildMomentsStreamHtml(plan, { activeReplyPostId = '', activeReplyTarget = '', activeReplyCommentId = '', hasSearch = false } = {}) {
  const allPosts = plan.posts || [];
  if (allPosts.length === 0) {
    return renderEmptyState({
      desc: plan.friends.length > 0
        ? '这里还很安静，刷新看看好友动态，或发一条新动态。'
        : '发下来的日常会留在这里。解锁好友后，大家就能互相看到新动态。',
    });
  }
  const endIdx = hasSearch ? allPosts.length : getMomentsPageLimit();
  return buildMomentsSliceHtml(plan, 0, endIdx, { activeReplyPostId, activeReplyTarget, activeReplyCommentId, includePager: !hasSearch });
}

export function buildDigestModalContent() {
  const cfg = getMomentsConfig();
  if (cfg.sync_to_mainline === false) {
    return { meta: '当前已在「动态设置」中关闭正文同步，好友动态世界书条目已自动卸载。', html: renderEmptyState({ desc: '未开启正文同步', compact: true }) };
  }
  const posts = getMainlineSyncedPosts();
  const friends = getUnlockedMomentFriends();
  const modeHint = cfg.sync_prioritize_interacted ? '（优先包含你点赞或评论过的动态）' : '';
  const meta = `独立世界书条目同步中（深度 ${cfg.sync_depth}）${modeHint}：最多同步 ${cfg.sync_limit} 条（当前命中 ${posts.length} 条，无动态时自动卸载）。`;
  const items = posts.map((p) => {
    const extra = [];
    if (isRestrictedMomentPost(p, friends)) {
      const vis = resolveMomentPostAudience(p, friends);
      extra.push(`可见：${vis.length}人`);
    }
    if (p.imageId) extra.push(p.imageCaption ? `配图：${p.imageCaption}` : '玩家本机照片');
    else if (p.scene) extra.push(`随手拍：${p.scene}`);
    const likes = (p.likes || []).map(resolveMomentActorName);
    if (likes.length) extra.push(`赞：${likes.join('、')}`);
    if ((p.comments || []).length > 0) extra.push(`评论 ${p.comments.length} 条`);
    return { title: resolveMomentActorName(p.author), metaRight: p.time || '', body: fxWashEmojiTags(p.text || '（无文字）'), sub: extra.join(' · ') };
  });
  return { meta, html: renderSummaryCardList({ items, emptyDesc: '当前暂无同步给正文的动态' }) };
}

export function buildNotifModalHtml() {
  const list = getMomentNotifications();
  if (list.length === 0) return renderEmptyState({ desc: '暂时还没有收到新的互动消息', compact: true });
  return list.map((n) => {
    const actorName = resolveMomentActorName(n.actor);
    const av = fxResolveAvatar(n.actor) || getDefaultAvatarBase64();
    const actionTxt = n.kind === 'like' ? '赞了你的动态' : `评论：${n.text || ''}`;
    return (
      `<div class="fx-mom-notif-row" data-jump-post="${escHtml(n.postId)}">` +
        `<img src="${escHtml(av)}" alt="${escHtml(actorName)}" loading="lazy" decoding="async">` +
        `<div class="fx-mom-notif-main"><div><span class="fx-mom-c-name">${escHtml(actorName)}</span> ${escHtml(actionTxt)}</div><div class="fx-mom-notif-sub">${escHtml(n.postPreview || '')} · ${escHtml(n.time || '')}</div></div>` +
      `</div>`
    );
  }).join('');
}
