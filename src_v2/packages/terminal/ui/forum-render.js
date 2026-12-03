/**
 * @file forum-render.js
 * @description 匿名论坛列表、Hero 切换条、帖子详情与两级树状楼中楼渲染（直接复用好友动态表情渲染与氛围照片卡）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import {
  FORUM_CHANNELS,
  FORUM_CHANNEL_MAP,
  FORUM_REFRESH_GROUPS,
} from '../data/forum-sample-data.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-system.js';
import { renderTextWithEmojis, buildScenePhotoHtml } from './moments-render.js';
import { bindEmojiImgEvents } from './emoji-mgr-ui.js';

const AV_COLORS = ['#4f81bd', '#c87d46', '#5e9678', '#7d68b8', '#b86277', '#3f8a9c', '#9c7a44'];

const SVG_REPLY =
  '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.3 8.8 8.8 0 0 1-3.9-.9L3 20.5l1.4-4.3a8.2 8.2 0 0 1-1.2-4.7 8.4 8.4 0 0 1 8.5-8.3 8.4 8.4 0 0 1 9.3 8.3Z"/></svg>';
const SVG_REPLY_SM =
  '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 11.5a8.4 8.4 0 0 1-8.5 8.3 8.8 8.8 0 0 1-3.9-.9L3 20.5l1.4-4.3a8.2 8.2 0 0 1-1.2-4.7 8.4 8.4 0 0 1 8.5-8.3 8.4 8.4 0 0 1 9.3 8.3Z"/></svg>';

function svgHeart(filled) {
  return filled
    ? '<svg width="15" height="15" viewBox="0 0 24 24" fill="currentColor" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.4s-7.4-4.7-9.5-9C.9 8.1 2.7 4.5 6.3 4.5c2 0 3.6 1 4.7 2.5 1.1-1.5 2.7-2.5 4.7-2.5 3.6 0 5.4 3.6 3.8 6.9-2.1 4.3-9.5 9-9.5 9Z"/></svg>'
    : '<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true"><path d="M12 20.4s-7.4-4.7-9.5-9C.9 8.1 2.7 4.5 6.3 4.5c2 0 3.6 1 4.7 2.5 1.1-1.5 2.7-2.5 4.7-2.5 3.6 0 5.4 3.6 3.8 6.9-2.1 4.3-9.5 9-9.5 9Z"/></svg>';
}

function hashColor(name) {
  let h = 0;
  for (const ch of String(name || '匿')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AV_COLORS[h % AV_COLORS.length];
}

function buildLogoImgHtml(channel, extraAttrs = '') {
  const orig = channel?.logoUrl || '';
  const src = fxResolveEmojiRenderSrc(orig);
  return `<img src="${escHtml(src)}" data-orig-src="${escHtml(orig)}" alt="${escHtml(channel?.name || '')}" loading="lazy" decoding="async"${extraAttrs}>`;
}

export function hydrateForumMediaImages(containerEl) {
  if (!containerEl) return;
  containerEl.querySelectorAll('img[data-orig-src]').forEach((img) => {
    bindEmojiImgEvents(img);
  });
}

export function countForumReplies(post) {
  return (post?.replies || []).reduce((acc, r) => acc + 1 + (r.subs ? r.subs.length : 0), 0);
}

/** 将楼中楼整理为清晰两级树：直接回层主为 L1，回楼中楼他人的缩进挂在对应线程下 */
export function buildSubReplyThreads(floorReply) {
  const subs = floorReply?.subs || [];
  const threads = [];
  const authorToThread = new Map();

  subs.forEach((sub) => {
    const target = sub.replyTo;
    const isDirectToFloor = !target || target === floorReply.author;
    if (!isDirectToFloor && authorToThread.has(target)) {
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

export function buildForumGridHtml() {
  return FORUM_CHANNELS.map(
    (ch) =>
      `<button type="button" class="fx-frm-grid-card" data-frm-action="select-forum" data-forum="${escHtml(ch.id)}">` +
        `<div class="fx-frm-logo-orb ${escHtml(ch.orbClass)}" data-flip-orb="${escHtml(ch.id)}">` +
          buildLogoImgHtml(ch) +
        `</div>` +
        `<span class="fx-frm-grid-name">${escHtml(ch.name)}</span>` +
        `<span class="fx-frm-grid-sub">${escHtml(ch.region)}</span>` +
      `</button>`
  ).join('');
}

export function buildForumDockHtml(activeForum) {
  return FORUM_CHANNELS.map(
    (ch) =>
      `<button type="button" class="fx-frm-dock-pill${ch.id === activeForum ? ' is-active' : ''}" data-frm-action="select-forum" data-forum="${escHtml(ch.id)}">` +
        buildLogoImgHtml(ch, ` class="fx-frm-dock-ico" data-flip-dock="${escHtml(ch.id)}"`) +
        `<span>${escHtml(ch.name)}</span>` +
      `</button>`
  ).join('');
}

export function buildForumFeedHtml(posts, activeForum, stagger = false) {
  if (!posts.length) return '<div class="fx-frm-empty">暂无相关帖子</div>';
  return posts
    .map((p, idx) => {
      const ch = FORUM_CHANNEL_MAP[p.forum] || FORUM_CHANNELS[0];
      const hot = (p.replies || [])[0];
      const delayStyle = stagger
        ? ` style="animation-delay:${Math.min(idx, 6) * 40}ms"`
        : ' style="animation:none"';
      const sourcePill =
        activeForum === 'all'
          ? `<span class="fx-frm-source-pill">${buildLogoImgHtml(ch)}<span>${escHtml(ch.name)}</span></span>`
          : '';
      const sceneHtml = p.scene ? buildScenePhotoHtml(p) : '';
      const hotHtml = hot
        ? `<div class="fx-frm-hot-snippet"><span class="fx-frm-hot-name">${escHtml(hot.author)}：</span><span>${renderTextWithEmojis(hot.text, true)}</span></div>`
        : '';

      return (
        `<article class="fx-frm-card" data-frm-action="open-post" data-id="${escHtml(p.id)}"${delayStyle}>` +
          `<div class="fx-frm-post-head">` +
            `<span class="fx-frm-anon-av" style="background:${hashColor(p.author)}">${escHtml(p.author.slice(0, 1))}</span>` +
            `<div class="fx-frm-post-meta">` +
              `<div class="fx-frm-author">${escHtml(p.author)}</div>` +
              `<div class="fx-frm-sub">${escHtml(p.time)} · 属地：${escHtml(p.ip)}</div>` +
            `</div>` +
            sourcePill +
          `</div>` +
          `<h3 class="fx-frm-title">${escHtml(p.title)}</h3>` +
          `<div class="fx-frm-body">${renderTextWithEmojis(p.text, true)}</div>` +
          sceneHtml +
          hotHtml +
          `<div class="fx-frm-foot">` +
            `<button type="button" class="fx-frm-act-btn" data-frm-action="open-post-reply" data-id="${escHtml(p.id)}" title="查看与回复">${SVG_REPLY}<span>${countForumReplies(p)}</span></button>` +
            `<button type="button" class="fx-frm-act-btn${p.liked ? ' is-liked' : ''}" data-frm-action="like-post" data-id="${escHtml(p.id)}" title="点赞">${svgHeart(p.liked)}<span>${p.likes}</span></button>` +
          `</div>` +
        `</article>`
      );
    })
    .join('');
}

function buildSubItemHtml(floorId, item, isOp, showReplyTarget, activeReplyKey = '') {
  const arrowPart = showReplyTarget
    ? `<span class="fx-frm-sub-arrow">▸</span><span class="fx-frm-sub-name">${escHtml(item.replyTo)}</span>`
    : '';
  const rowKey = `sub:${floorId}:${item.id}`;
  const replyingCls = activeReplyKey === rowKey ? ' is-replying' : '';
  return (
    `<div class="fx-frm-sub-item${replyingCls}" data-frm-reply-key="${escHtml(rowKey)}" data-frm-action="reply-sub" data-floor="${escHtml(floorId)}" data-sub="${escHtml(item.id)}" data-target="${escHtml(item.author)}">` +
      `<span class="fx-frm-sub-av" style="background:${hashColor(item.author)}">${escHtml(item.author.slice(0, 1))}</span>` +
      `<div class="fx-frm-sub-content">` +
        `<div class="fx-frm-sub-line">` +
          `<span class="fx-frm-sub-name">${escHtml(item.author)}</span>` +
          (isOp ? ' <span class="fx-frm-lz-tag">楼主</span>' : '') +
          arrowPart +
          `：${renderTextWithEmojis(item.text, true)}` +
        `</div>` +
        `<div class="fx-frm-sub-foot">` +
          `<span class="fx-frm-sub-meta">${escHtml(item.time)} · ${escHtml(item.ip)}</span>` +
          `<span class="fx-frm-sub-icons">` +
            `<button type="button" class="fx-frm-icon-act" data-frm-action="reply-sub" data-floor="${escHtml(floorId)}" data-sub="${escHtml(item.id)}" data-target="${escHtml(item.author)}" title="回复 ${escHtml(item.author)}">${SVG_REPLY_SM}</button>` +
            `<button type="button" class="fx-frm-icon-act${item.liked ? ' is-liked' : ''}" data-frm-action="like-sub" data-floor="${escHtml(floorId)}" data-sub="${escHtml(item.id)}" title="点赞">${svgHeart(item.liked)}<span>${item.likes || ''}</span></button>` +
          `</span>` +
        `</div>` +
      `</div>` +
    `</div>`
  );
}

export function buildForumDetailHtml(post, onlyOp = false, activeReplyKey = '') {
  if (!post) return '';
  const replies = onlyOp
    ? (post.replies || []).filter((r) => r.author === post.author)
    : post.replies || [];

  const floorsHtml = replies.length
    ? replies
        .map((r) => {
          const isOp = r.author === post.author;
          const subCount = (r.subs || []).length;
          const floorKey = `floor:${r.id}`;
          const replyingCls = activeReplyKey === floorKey ? ' is-replying' : '';
          const threads = buildSubReplyThreads(r);
          const subsHtml = threads.length
            ? `<div class="fx-frm-sub-box">${threads
                .map((th) => {
                  const childrenHtml = th.children.length
                    ? `<div class="fx-frm-sub-children">${th.children
                        .map(
                          (ch) =>
                            `<div class="fx-frm-sub-child-wrap">${buildSubItemHtml(r.id, ch, ch.author === post.author, true, activeReplyKey)}</div>`
                        )
                        .join('')}</div>`
                    : '';
                  return `<div class="fx-frm-sub-thread">${buildSubItemHtml(r.id, th.root, th.root.author === post.author, false, activeReplyKey)}${childrenHtml}</div>`;
                })
                .join('')}</div>`
            : '';

          return (
            `<div class="fx-frm-floor-item${replyingCls}" data-frm-reply-key="${escHtml(floorKey)}">` +
              `<div class="fx-frm-floor-top">` +
                `<span class="fx-frm-anon-av" style="background:${hashColor(r.author)}">${escHtml(r.author.slice(0, 1))}</span>` +
                `<div class="fx-frm-floor-main">` +
                  `<div class="fx-frm-name-row">` +
                    `<span class="fx-frm-author">${escHtml(r.author)}</span>` +
                    (isOp ? '<span class="fx-frm-lz-tag">楼主</span>' : '') +
                    `<span class="fx-frm-floor-num">#${r.floor}F</span>` +
                  `</div>` +
                  `<div class="fx-frm-floor-body" data-frm-action="reply-floor" data-floor="${escHtml(r.id)}" data-target="${escHtml(r.author)}">${renderTextWithEmojis(r.text, false)}</div>` +
                  `<div class="fx-frm-floor-foot">` +
                    `<span class="fx-frm-floor-meta">${escHtml(r.time)} · 属地：${escHtml(r.ip)}</span>` +
                    `<span class="fx-frm-floor-icons">` +
                      `<button type="button" class="fx-frm-icon-act" data-frm-action="reply-floor" data-floor="${escHtml(r.id)}" data-target="${escHtml(r.author)}" title="回复 ${escHtml(r.author)}">${SVG_REPLY}${subCount ? `<span>${subCount}</span>` : ''}</button>` +
                      `<button type="button" class="fx-frm-icon-act${r.liked ? ' is-liked' : ''}" data-frm-action="like-floor" data-floor="${escHtml(r.id)}" title="点赞">${svgHeart(r.liked)}<span>${r.likes || ''}</span></button>` +
                    `</span>` +
                  `</div>` +
                  subsHtml +
                `</div>` +
              `</div>` +
            `</div>`
          );
        })
        .join('')
    : '<div class="fx-frm-empty">暂无楼层回复</div>';

  return (
    `<div class="fx-frm-detail-op">` +
      `<div class="fx-frm-post-head" style="margin-bottom:0;">` +
        `<span class="fx-frm-anon-av" style="background:${hashColor(post.author)}">${escHtml(post.author.slice(0, 1))}</span>` +
        `<div class="fx-frm-post-meta">` +
          `<div class="fx-frm-name-row">` +
            `<span class="fx-frm-author">${escHtml(post.author)}</span>` +
            `<span class="fx-frm-lz-tag">楼主</span>` +
            `<span class="fx-frm-floor-num">#1F</span>` +
          `</div>` +
          `<div class="fx-frm-sub">${escHtml(post.time)} · 属地：${escHtml(post.ip)}</div>` +
        `</div>` +
      `</div>` +
      `<h2 class="fx-frm-detail-title">${escHtml(post.title)}</h2>` +
      `<div class="fx-frm-detail-body">${renderTextWithEmojis(post.text, false)}</div>` +
      (post.scene ? buildScenePhotoHtml(post) : '') +
      `<div class="fx-frm-foot">` +
        `<button type="button" class="fx-frm-act-btn" data-frm-action="focus-reply" title="回复主楼">${SVG_REPLY}<span>${countForumReplies(post)}</span></button>` +
        `<button type="button" class="fx-frm-act-btn${post.liked ? ' is-liked' : ''}" data-frm-action="like-post" data-id="${escHtml(post.id)}" title="点赞">${svgHeart(post.liked)}<span>${post.likes}</span></button>` +
      `</div>` +
    `</div>` +
    `<div class="fx-frm-floor-bar">` +
      `<span>全部回复 (${countForumReplies(post)})</span>` +
      `<button type="button" class="fx-frm-lz-toggle${onlyOp ? ' is-on' : ''}" data-frm-action="toggle-only-op">只看楼主</button>` +
    `</div>` +
    `<div class="fx-frm-floor-list">${floorsHtml}</div>`
  );
}

/** 构造帖子全量可检索文本（覆盖主楼、频道名、配图文字、所有楼层与楼中楼的作者/被回复人/内容/属地） */
export function buildForumPostSearchText(post) {
  if (!post) return '';
  const ch = FORUM_CHANNEL_MAP[post.forum];
  const parts = [
    post.title,
    post.text,
    post.author,
    post.ip,
    post.place,
    post.scene,
    post.time,
    ch?.name,
    ch?.region,
  ];
  (post.replies || []).forEach((r) => {
    parts.push(r.author, r.text, r.ip, r.time);
    (r.subs || []).forEach((s) => {
      parts.push(s.author, s.replyTo, s.text, s.ip, s.time);
    });
  });
  return parts.filter(Boolean).join(' ').toLowerCase();
}

export function buildForumRefreshSheetHtml() {
  const groupsHtml = FORUM_REFRESH_GROUPS.map((grp) => {
    const ch = grp.forumId ? FORUM_CHANNEL_MAP[grp.forumId] : null;
    const titleHtml = ch
      ? `<div class="fx-mom-reg-title fx-frm-ref-grp-title">${buildLogoImgHtml(ch)}<span>${escHtml(grp.groupLabel)}</span></div>`
      : `<div class="fx-mom-reg-title">${escHtml(grp.groupLabel)}</div>`;
    const chipsHtml = grp.options
      .map((opt) => {
        const optCh = opt.showLogo ? FORUM_CHANNEL_MAP[opt.forum] : null;
        const cls = opt.isParent ? 'fx-mom-reg-chip is-parent' : 'fx-mom-reg-chip';
        const leftHtml = optCh
          ? `<span class="fx-frm-ref-chip-left">${buildLogoImgHtml(optCh, ' class="fx-frm-ref-chip-ico"')}<span class="fx-mom-reg-name">${escHtml(opt.label)}</span></span>`
          : `<span class="fx-mom-reg-name">${escHtml(opt.label)}</span>`;
        const rightHtml = opt.subLabel ? `<span class="fx-mom-reg-cnt">${escHtml(opt.subLabel)}</span>` : '';
        return `<button type="button" class="${cls}" data-frm-action="pick-refresh" data-forum="${escHtml(opt.forum)}" data-ip="${escHtml(opt.ip || '')}">${leftHtml}${rightHtml}</button>`;
      })
      .join('');
    const gridCls = grp.options.length === 2 ? 'fx-mom-reg-grid is-cols-2' : 'fx-mom-reg-grid';
    return `<div class="fx-mom-reg-group">${titleHtml}<div class="${gridCls}">${chipsHtml}</div></div>`;
  }).join('');

  return (
    `<button type="button" class="fx-mom-reg-random" data-frm-action="pick-refresh" data-forum="all" data-ip="">` +
      `<span class="fx-mom-reg-rand-left"><i class="fa-solid fa-shuffle"></i><span>随机刷新</span></span>` +
      `<span class="fx-mom-reg-cnt">全部论坛</span>` +
    `</button>${groupsHtml}`
  );
}

export function buildForumComposeForumsHtml(activeComposeForum) {
  return FORUM_CHANNELS.map(
    (ch) =>
      `<button type="button" class="fx-frm-c-chip${ch.id === activeComposeForum ? ' is-active' : ''}" data-frm-action="pick-compose-forum" data-forum="${escHtml(ch.id)}">` +
        buildLogoImgHtml(ch) +
        `<span>${escHtml(ch.name)}</span>` +
      `</button>`
  ).join('');
}

/** 执行 4 格总览与单论坛 Hero 头像之间的 FLIP 升起/回落动效 */
export function applyFlipAvatarMotion(sourceRect, targetEl) {
  if (!sourceRect || sourceRect.width <= 0 || !targetEl) return;
  const lastRect = targetEl.getBoundingClientRect();
  if (lastRect.width <= 0) return;
  const dx = sourceRect.left + sourceRect.width / 2 - (lastRect.left + lastRect.width / 2);
  const dy = sourceRect.top + sourceRect.height / 2 - (lastRect.top + lastRect.height / 2);
  const sc = Math.max(0.35, Math.min(1.6, sourceRect.width / lastRect.width));
  targetEl.style.transition = 'none';
  targetEl.style.transform = `translate3d(${dx}px, ${dy}px, 0) scale(${sc})`;
  void targetEl.offsetWidth;
  targetEl.style.transition = 'transform 430ms var(--frm-ease-spatial)';
  targetEl.style.transform = 'translate3d(0, 0, 0) scale(1)';
  setTimeout(() => {
    targetEl.style.transition = '';
    targetEl.style.transform = '';
  }, 460);
}
