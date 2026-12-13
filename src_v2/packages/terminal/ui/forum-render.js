/**
 * @file forum-render.js
 * @description 索拉论坛列表、锁态 4 格入口、renderChipBar 热议栏、乱入问号/揭晓胶囊与两级楼中楼渲染
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { FORUM_CHANNELS, FORUM_CHANNEL_MAP } from '../data/forum-config.js';
import { getCurrentGameTime, fxParseGameTime } from '../core/time-quote.js';
import { formatRelativeMomentTime } from '../core/moments-planner.js';
import { loadMomentMediaUrl } from '../core/moments-media.js';
import { getForumConfig, getForumStore, getForumGameDayKey } from '../core/forum-store.js';
import { getUnlockedContactSet, getMainlineSyncedForumPostIds } from '../core/forum-planner.js';
import { isTaskInFlight } from '../core/services/task-runner.js';
import { getForumPageLimit } from '../core/feed-time-pager.js';
import { hydrateMediaImages } from './kit/media.js';
import { renderEmptyState, renderChipBar, renderPager } from './kit/list-widgets.js';
import {
  renderTextWithEmojis, buildScenePhotoHtml, buildPlayerPhotoHtml, buildMainlineSyncChipHtml,
} from './moments-render.js';
import { bindEmojiImgEvents } from './emoji-mgr-ui.js';
import { buildForumMaskParts } from './forum-guess-ui.js';
import {
  hashForumColor, buildLogoImgHtml, countForumReplies,
  buildForumRefreshSheetHtml, buildForumComposeForumsHtml, buildForumDigestModalContent,
  buildForumNotifModalHtml, applyFlipAvatarMotion,
} from './forum-modals-render.js';

export {
  hashForumColor, countForumReplies, buildForumRefreshSheetHtml, buildForumComposeForumsHtml,
  buildForumDigestModalContent, buildForumNotifModalHtml, applyFlipAvatarMotion,
};

const ICON_REPLY = '<i class="fa-regular fa-comment" aria-hidden="true"></i>';
const ICON_LOCK = '<i class="fa-solid fa-lock" aria-hidden="true"></i>';
const iconHeart = (filled) => `<i class="${filled ? 'fa-solid' : 'fa-regular'} fa-heart" aria-hidden="true"></i>`;

export function hydrateForumMediaImages(containerEl) {
  if (!containerEl) return;
  containerEl.querySelectorAll('img[data-orig-src]').forEach((img) => bindEmojiImgEvents(img));
  hydrateMediaImages(containerEl, 'data-mom-media-id', loadMomentMediaUrl);
}

/** 将楼中楼整理为清晰两级树 */
export function buildSubReplyThreads(floorReply) {
  const subs = floorReply?.subs || [];
  const threads = [];
  const authorToThread = new Map();
  subs.forEach((sub) => {
    const target = sub.replyTo;
    if (target && target !== floorReply.author && authorToThread.has(target)) {
      const parentThread = authorToThread.get(target);
      parentThread.children.push(sub);
      authorToThread.set(sub.author, parentThread);
    } else {
      const th = { root: sub, children: [] };
      threads.push(th);
      authorToThread.set(sub.author, th);
    }
  });
  return threads;
}

export function buildForumGridHtml(unlockStatus = {}, unreadByForum = {}) {
  return FORUM_CHANNELS.map((ch) => {
    const st = unlockStatus[ch.id] || { unlocked: false, count: 0, minRequired: 3 };
    const unread = st.unlocked ? Number(unreadByForum[ch.id]) || 0 : 0;
    const subText = st.unlocked ? ch.region : `${st.count}/${st.minRequired}`;
    const badgeHtml = !st.unlocked
      ? `<span class="fx-frm-orb-lock" title="需结识 ${st.minRequired} 位${escHtml(ch.region)}好友">${ICON_LOCK}</span>`
      : unread > 0 ? '<span class="fx-frm-orb-dot"></span>' : '';
    return (
      `<button type="button" class="fx-frm-grid-card${st.unlocked ? '' : ' is-locked'}" data-frm-action="select-forum" data-forum="${escHtml(ch.id)}">` +
        `<div class="fx-frm-logo-orb ${escHtml(ch.orbClass)}" data-flip-orb="${escHtml(ch.id)}">${buildLogoImgHtml(ch)}${badgeHtml}</div>` +
        `<span class="fx-frm-grid-name">${escHtml(ch.name)}</span><span class="fx-frm-grid-sub">${escHtml(subText)}</span>` +
      `</button>`
    );
  }).join('');
}

export function buildForumDockHtml(activeForum, unlockStatus = {}) {
  return FORUM_CHANNELS.map((ch) => {
    const st = unlockStatus[ch.id] || { unlocked: false };
    const cls = ['fx-frm-dock-pill', ch.id === activeForum ? 'is-active' : '', !st.unlocked ? 'is-locked' : ''].filter(Boolean).join(' ');
    const icoHtml = st.unlocked
      ? buildLogoImgHtml(ch, ` class="fx-frm-dock-ico" data-flip-dock="${escHtml(ch.id)}"`)
      : `<span class="fx-frm-dock-lock">${ICON_LOCK}</span>`;
    return `<button type="button" class="${cls}" data-frm-action="select-forum" data-forum="${escHtml(ch.id)}">${icoHtml}<span>${escHtml(ch.name)}</span></button>`;
  }).join('');
}

export function buildForumHotBarHtml(hotWordsMap = {}, activeForum = 'all', unlockedIds = [], expanded = false) {
  const words = [];
  const fids = activeForum === 'all' ? unlockedIds : [activeForum];
  fids.forEach((fid) => (hotWordsMap[fid] || []).forEach((w) => { if (w && !words.includes(w)) words.push(w); }));
  if (words.length === 0) return '';
  const items = words.slice(0, activeForum === 'all' ? 20 : 8).map((w) => ({ id: w, label: `#${w}` }));
  const chipBarHtml = renderChipBar({
    id: 'fx-frm-hot-chip-bar',
    items,
    action: 'pick-hotword',
    idAttr: 'data-word',
    expandBtn: true,
    expanded,
    expandAction: 'toggle-hot-expand',
    expandTitle: expanded ? '收起热议' : '展开全部热议',
  });
  return `<div class="fx-frm-hot-bar" id="fx-frm-hot-bar"><span class="fx-frm-hot-lbl"><i class="fa-solid fa-fire"></i>热议</span>${chipBarHtml}</div>`;
}

export function buildForumFeedHtml(posts, activeForum, opts = {}) {
  const {
    stagger = false, unlockedCount = 0, searchQuery = '', syncedSet = new Set(), syncOn = true,
    store = null, unlockedContactSet = null,
  } = opts;
  if (!posts.length) {
    if (searchQuery) return renderEmptyState({ desc: '没有找到匹配的帖子' });
    if (unlockedCount === 0) return renderEmptyState({ desc: '在任一地区结识至少 3 位好友后，将开放对应地区论坛。' });
    return renderEmptyState({ desc: '这里还很安静。点右下角刷新看看大家在聊什么，或发一篇新帖。' });
  }
  const st = store || getForumStore();
  const uSet = unlockedContactSet || getUnlockedContactSet();
  const todayKey = getForumGameDayKey();
  const nowParsed = fxParseGameTime(getCurrentGameTime());
  const totalCount = posts.length;
  const visiblePosts = posts.slice(0, getForumPageLimit());
  const footerHtml = renderPager({ shownCount: visiblePosts.length, totalCount, pageSize: 10, action: 'load-more', actionAttr: 'data-frm-action' });

  const cardsHtml = visiblePosts.map((p, idx) => {
    const ch = FORUM_CHANNEL_MAP[p.forum] || FORUM_CHANNELS[0];
    const hot = (p.replies || [])[0];
    const delayStyle = stagger ? ` style="animation-delay:${Math.min(idx, 6) * 40}ms"` : ' style="animation:none"';
    const sourcePill = activeForum === 'all' ? `<span class="fx-frm-source-pill">${buildLogoImgHtml(ch)}<span>${escHtml(ch.name)}</span></span>` : '';
    const mediaHtml = p.imageId ? buildPlayerPhotoHtml(p) : p.scene ? buildScenePhotoHtml(p) : '';
    const hotHtml = hot ? `<div class="fx-frm-hot-snippet"><span class="fx-frm-hot-name">${escHtml(hot.author)}：</span><span>${renderTextWithEmojis(hot.text, true)}</span></div>` : '';
    const relTime = formatRelativeMomentTime(p.time, nowParsed) || p.time || '';
    const syncChip = buildMainlineSyncChipHtml({
      syncOn, isSynced: syncOn && syncedSet.has(p.id), excluded: Boolean(p.excludeFromMainline),
      actionAttrName: 'data-frm-action', idAttrName: 'data-id', actionTargetId: p.id, itemLabel: '这篇帖子',
    });
    const { avatarHtml, revealChipHtml } = buildForumMaskParts({
      postId: p.id, author: p.author, authorRoleKey: p.authorRoleKey, clueText: p.title,
      isSub: false, unlockedSet: uSet, revealedMasks: st.revealedMasks, guessCooldowns: st.guessCooldowns, todayKey,
    });
    const replyCnt = countForumReplies(p);
    const hotBadge = replyCnt >= 6 || (p.likes || 0) >= 80 ? '<span class="fx-frm-hot-tag">热</span>' : '';

    return (
      `<article class="fx-frm-card" data-frm-action="open-post" data-id="${escHtml(p.id)}"${delayStyle}>` +
        `<div class="fx-frm-post-head">${avatarHtml}<div class="fx-frm-post-meta"><div class="fx-frm-name-row"><span class="fx-frm-author">${escHtml(p.author)}</span>${p.isPlayer ? '<span class="fx-frm-me-tag">我</span>' : ''}${revealChipHtml}</div><div class="fx-frm-sub" title="${escHtml(p.time || '')}">${escHtml(relTime)} · 属地：${escHtml(p.ip)}</div></div>${sourcePill}</div>` +
        `<h3 class="fx-frm-title">${hotBadge}${escHtml(p.title)}</h3>` +
        (p.text ? `<div class="fx-frm-body">${renderTextWithEmojis(p.text, true)}</div>` : '') +
        `${mediaHtml}${hotHtml}` +
        `<div class="fx-frm-foot">` +
          `<div class="fx-frm-foot-left">${syncChip}<button type="button" class="fx-frm-del-btn" data-frm-action="delete-post" data-id="${escHtml(p.id)}" title="删除帖子"><i class="fa-regular fa-trash-can"></i></button></div>` +
          `<div class="fx-frm-foot-right">` +
            `<button type="button" class="fx-frm-act-btn" data-frm-action="share-post" data-id="${escHtml(p.id)}" title="转发到飞讯聊天"><i class="fa-solid fa-share" aria-hidden="true"></i></button>` +
            `<button type="button" class="fx-frm-act-btn" data-frm-action="open-post-reply" data-id="${escHtml(p.id)}" title="查看与回复">${ICON_REPLY}<span>${replyCnt}</span></button>` +
            `<button type="button" class="fx-frm-act-btn${p.liked ? ' is-liked' : ''}" data-frm-action="like-post" data-id="${escHtml(p.id)}" title="点赞">${iconHeart(p.liked)}<span>${p.likes || 0}</span></button>` +
          `</div>` +
        `</div>` +
      `</article>`
    );
  }).join('');
  return cardsHtml + footerHtml;
}

function buildSubItemHtml(postId, floorId, item, isOp, showReplyTarget, activeReplyKey, nowParsed, maskCtx, extraCls = '') {
  const arrowPart = showReplyTarget ? `<span class="fx-frm-sub-arrow">▸</span><span class="fx-frm-sub-name">${escHtml(item.replyTo)}</span>` : '';
  const rowKey = `sub:${floorId}:${item.id}`;
  const replyingCls = activeReplyKey === rowKey ? ' is-replying' : '';
  const relTime = formatRelativeMomentTime(item.time, nowParsed) || item.time || '';
  const { avatarHtml, revealChipHtml } = buildForumMaskParts({
    postId, author: item.author, authorRoleKey: item.authorRoleKey, clueText: item.text, isSub: true, ...maskCtx,
  });

  return (
    `<div class="fx-frm-sub-item${replyingCls}${extraCls}" data-frm-reply-key="${escHtml(rowKey)}" data-frm-action="reply-sub" data-floor="${escHtml(floorId)}" data-sub="${escHtml(item.id)}" data-target="${escHtml(item.author)}">` +
      avatarHtml +
      `<div class="fx-frm-sub-content">` +
        `<div class="fx-frm-sub-line"><span class="fx-frm-sub-name">${escHtml(item.author)}</span>${isOp ? ' <span class="fx-frm-lz-tag">楼主</span>' : ''}${item.isPlayer ? ' <span class="fx-frm-me-tag">我</span>' : ''}${revealChipHtml ? ` ${revealChipHtml}` : ''}${arrowPart}：${renderTextWithEmojis(item.text, true)}</div>` +
        `<div class="fx-frm-sub-foot"><span class="fx-frm-sub-meta" title="${escHtml(item.time || '')}">${escHtml(relTime)} · ${escHtml(item.ip)}</span>` +
          `<span class="fx-frm-sub-icons">` +
            `<button type="button" class="fx-frm-icon-act" data-frm-action="delete-sub" data-floor="${escHtml(floorId)}" data-sub="${escHtml(item.id)}" title="删除回复"><i class="fa-regular fa-trash-can"></i></button>` +
            `<button type="button" class="fx-frm-icon-act" data-frm-action="reply-sub" data-floor="${escHtml(floorId)}" data-sub="${escHtml(item.id)}" data-target="${escHtml(item.author)}" title="回复 ${escHtml(item.author)}">${ICON_REPLY}</button>` +
            `<button type="button" class="fx-frm-icon-act${item.liked ? ' is-liked' : ''}" data-frm-action="like-sub" data-floor="${escHtml(floorId)}" data-sub="${escHtml(item.id)}" title="点赞">${iconHeart(item.liked)}<span>${item.likes || ''}</span></button>` +
          `</span>` +
        `</div>` +
      `</div>` +
    `</div>`
  );
}

export function buildForumDetailHtml(post, onlyOp = false, activeReplyKey = '') {
  if (!post) return '';
  const st = getForumStore();
  const maskCtx = {
    unlockedSet: getUnlockedContactSet(), revealedMasks: st.revealedMasks || {},
    guessCooldowns: st.guessCooldowns || {}, todayKey: getForumGameDayKey(),
  };
  const nowParsed = fxParseGameTime(getCurrentGameTime());
  const replies = onlyOp ? (post.replies || []).filter((r) => r.author === post.author) : post.replies || [];
  const busyReplies = isTaskInFlight('forum', (t) => !t._finished && t.payload?.targetPostId === post.id);

  const floorsHtml = replies.length
    ? replies.map((r) => {
        const isOp = r.author === post.author;
        const subCount = (r.subs || []).length;
        const floorKey = `floor:${r.id}`;
        const relTime = formatRelativeMomentTime(r.time, nowParsed) || r.time || '';
        const flMask = buildForumMaskParts({ postId: post.id, author: r.author, authorRoleKey: r.authorRoleKey, clueText: r.text, isSub: false, ...maskCtx });
        const threads = buildSubReplyThreads(r);
        const subsHtml = threads.length
          ? `<div class="fx-frm-sub-box">${threads.map((th) => {
              const chHtml = th.children.length
                ? `<div class="fx-frm-sub-children">${th.children.map((ch) => `<div class="fx-frm-sub-child-wrap">${buildSubItemHtml(post.id, r.id, ch, ch.author === post.author, true, activeReplyKey, nowParsed, maskCtx)}</div>`).join('')}</div>`
                : '';
              return `<div class="fx-frm-sub-thread">${buildSubItemHtml(post.id, r.id, th.root, th.root.author === post.author, false, activeReplyKey, nowParsed, maskCtx, th.children.length ? ' is-has-children' : '')}${chHtml}</div>`;
            }).join('')}</div>`
          : '';
        return (
          `<div class="fx-frm-floor-item${activeReplyKey === floorKey ? ' is-replying' : ''}" data-frm-reply-key="${escHtml(floorKey)}">` +
            `<div class="fx-frm-floor-top">${flMask.avatarHtml}<div class="fx-frm-floor-main">` +
              `<div class="fx-frm-name-row"><span class="fx-frm-author">${escHtml(r.author)}</span>${isOp ? '<span class="fx-frm-lz-tag">楼主</span>' : ''}${r.isPlayer ? '<span class="fx-frm-me-tag">我</span>' : ''}${flMask.revealChipHtml}<span class="fx-frm-floor-num">#${r.floor}F</span></div>` +
              `<div class="fx-frm-floor-body" data-frm-action="reply-floor" data-floor="${escHtml(r.id)}" data-target="${escHtml(r.author)}">${renderTextWithEmojis(r.text, false)}</div>` +
              `<div class="fx-frm-floor-foot"><span class="fx-frm-floor-meta" title="${escHtml(r.time || '')}">${escHtml(relTime)} · 属地：${escHtml(r.ip)}</span>` +
                `<span class="fx-frm-floor-icons">` +
                  `<button type="button" class="fx-frm-icon-act" data-frm-action="delete-floor" data-floor="${escHtml(r.id)}" title="删除楼层"><i class="fa-regular fa-trash-can"></i></button>` +
                  `<button type="button" class="fx-frm-icon-act" data-frm-action="reply-floor" data-floor="${escHtml(r.id)}" data-target="${escHtml(r.author)}" title="回复 ${escHtml(r.author)}">${ICON_REPLY}${subCount ? `<span>${subCount}</span>` : ''}</button>` +
                  `<button type="button" class="fx-frm-icon-act${r.liked ? ' is-liked' : ''}" data-frm-action="like-floor" data-floor="${escHtml(r.id)}" title="点赞">${iconHeart(r.liked)}<span>${r.likes || ''}</span></button>` +
                `</span>` +
              `</div>${subsHtml}` +
            `</div></div>` +
          `</div>`
        );
      }).join('')
    : renderEmptyState({ desc: onlyOp ? '楼主暂未在楼层补充回复' : '暂无楼层回复，发一条回复或点「看看新回复」' });

  const opMask = buildForumMaskParts({ postId: post.id, author: post.author, authorRoleKey: post.authorRoleKey, clueText: post.title, isSub: false, ...maskCtx });
  const mediaHtml = post.imageId ? buildPlayerPhotoHtml(post) : post.scene ? buildScenePhotoHtml(post) : '';
  const postRelTime = formatRelativeMomentTime(post.time, nowParsed) || post.time || '';
  const placeSuffix = post.place && post.place !== post.ip ? ` · ${post.place}` : '';
  const syncOn = getForumConfig().sync_to_mainline !== false;
  const syncChip = buildMainlineSyncChipHtml({
    syncOn, isSynced: syncOn && getMainlineSyncedForumPostIds().has(post.id), excluded: Boolean(post.excludeFromMainline),
    actionAttrName: 'data-frm-action', idAttrName: 'data-id', actionTargetId: post.id, itemLabel: '这篇帖子',
  });

  return (
    `<div class="fx-frm-detail-op">` +
      `<div class="fx-frm-post-head" style="margin-bottom:0;">${opMask.avatarHtml}<div class="fx-frm-post-meta"><div class="fx-frm-name-row"><span class="fx-frm-author">${escHtml(post.author)}</span><span class="fx-frm-lz-tag">楼主</span>${post.isPlayer ? '<span class="fx-frm-me-tag">我</span>' : ''}${opMask.revealChipHtml}<span class="fx-frm-floor-num">#1F</span></div><div class="fx-frm-sub" title="${escHtml(post.time || '')}">${escHtml(postRelTime)} · 属地：${escHtml(post.ip)}${escHtml(placeSuffix)}</div></div></div>` +
      `<h2 class="fx-frm-detail-title">${escHtml(post.title)}</h2>` +
      (post.text ? `<div class="fx-frm-detail-body">${renderTextWithEmojis(post.text, false)}</div>` : '') +
      `${mediaHtml}` +
      `<div class="fx-frm-foot"><div class="fx-frm-foot-left"><button type="button" class="fx-frm-act-btn${busyReplies ? ' is-busy' : ''}" data-frm-action="check-replies" data-id="${escHtml(post.id)}"${busyReplies ? ' disabled' : ''}><i class="${busyReplies ? 'fa-solid fa-spinner fa-spin' : 'fa-regular fa-comment-dots'}"></i><span>${busyReplies ? '等待回复...' : '看看新回复'}</span></button>${syncChip}</div>` +
        `<div class="fx-frm-foot-right"><button type="button" class="fx-frm-act-btn" data-frm-action="share-post" data-id="${escHtml(post.id)}" title="转发到飞讯聊天"><i class="fa-solid fa-share" aria-hidden="true"></i><span>分享</span></button><button type="button" class="fx-frm-act-btn" data-frm-action="focus-reply" title="回复主楼">${ICON_REPLY}<span>${countForumReplies(post)}</span></button><button type="button" class="fx-frm-act-btn${post.liked ? ' is-liked' : ''}" data-frm-action="like-post" data-id="${escHtml(post.id)}" title="点赞">${iconHeart(post.liked)}<span>${post.likes || 0}</span></button></div></div>` +
    `</div>` +
    `<div class="fx-frm-floor-bar"><span>全部回复 (${countForumReplies(post)})</span><button type="button" class="fx-frm-lz-toggle${onlyOp ? ' is-on' : ''}" data-frm-action="toggle-only-op">只看楼主</button></div>` +
    `<div class="fx-frm-floor-list">${floorsHtml}</div>`
  );
}

export function buildForumPostSearchText(post) {
  if (!post) return '';
  const ch = FORUM_CHANNEL_MAP[post.forum];
  const parts = [post.title, post.text, post.author, post.ip, post.place, post.scene, post.imageCaption, post.time, ch?.name, ch?.region];
  (post.replies || []).forEach((r) => {
    parts.push(r.author, r.text, r.ip, r.time);
    (r.subs || []).forEach((s) => parts.push(s.author, s.replyTo, s.text, s.ip, s.time));
  });
  return parts.filter(Boolean).join(' ').toLowerCase();
}
