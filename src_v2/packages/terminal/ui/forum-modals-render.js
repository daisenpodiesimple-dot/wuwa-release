/**
 * @file forum-modals-render.js
 * @description 索拉论坛底部刷新/发帖弹窗、正文可见摘要弹窗、互动通知弹窗渲染与 FLIP 头像动效
 */

import { escHtml } from '../../../shared/utils/dom.js';
import {
  FORUM_CHANNELS,
  FORUM_CHANNEL_MAP,
  FORUM_REFRESH_OPTIONS,
} from '../data/forum-config.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-system.js';
import { fxWashEmojiTags } from '../core/time-quote.js';
import { getForumConfig, getForumNotifications } from '../core/forum-store.js';
import { getMainlineSyncedForumPosts } from '../core/forum-planner.js';

const AV_COLORS = ['#4f81bd', '#c87d46', '#5e9678', '#7d68b8', '#b86277', '#3f8a9c', '#9c7a44'];

export function hashForumColor(name) {
  let h = 0;
  for (const ch of String(name || '匿')) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return AV_COLORS[h % AV_COLORS.length];
}

export function buildLogoImgHtml(channel, extraAttrs = '') {
  const orig = channel?.logoUrl || '';
  const src = fxResolveEmojiRenderSrc(orig);
  return `<img src="${escHtml(src)}" data-orig-src="${escHtml(orig)}" alt="${escHtml(channel?.name || '')}" loading="lazy" decoding="async"${extraAttrs}>`;
}

export function countForumReplies(post) {
  return (post?.replies || []).reduce((acc, r) => acc + 1 + (r.subs ? r.subs.length : 0), 0);
}

/** 简化版刷新弹窗：随机刷新 + 四个主论坛 2×2 网格 */
export function buildForumRefreshSheetHtml(unlockStatus = {}, pendingSeeds = []) {
  const unlockedCount = Object.values(unlockStatus).filter((x) => x?.unlocked).length;
  const visibleSeeds = (pendingSeeds || []).filter(
    (s) => s && s.topic && (!s.forum || unlockStatus[s.forum]?.unlocked)
  );
  const seedHtml = visibleSeeds.length > 0
    ? `<div class="fx-frm-seed-box"><span class="fx-frm-seed-lbl">待热议话题（点击填入，刷新自动带入）</span><div class="fx-frm-seed-list">${visibleSeeds
        .slice(0, 4)
        .map(
          (s) =>
            `<span class="fx-frm-seed-pill">` +
              `<button type="button" class="fx-frm-seed-pick" data-frm-action="pick-seed" data-topic="${escHtml(s.topic)}">${escHtml(s.topic)}</button>` +
              `<button type="button" class="fx-frm-seed-rm" data-frm-action="dismiss-seed" data-seed-hash="${escHtml(s.hash || '')}" title="忽略此话题">×</button>` +
            `</span>`
        )
        .join('')}</div></div>`
    : '';

  const chipsHtml = FORUM_REFRESH_OPTIONS.map((opt) => {
    const ch = FORUM_CHANNEL_MAP[opt.forum];
    const st = unlockStatus[opt.forum] || { unlocked: false, count: 0, minRequired: 3 };
    const rightTxt = st.unlocked ? opt.region : `${st.count}/${st.minRequired}`;
    return (
      `<button type="button" class="fx-mom-reg-chip" data-frm-action="pick-refresh" data-forum="${escHtml(opt.forum)}" data-ip=""${st.unlocked ? '' : ' disabled'}>` +
        `<span class="fx-frm-ref-chip-left">${buildLogoImgHtml(ch, ' class="fx-frm-ref-chip-ico"')}<span class="fx-mom-reg-name">${escHtml(opt.label)}</span></span>` +
        `<span class="fx-mom-reg-cnt">${escHtml(rightTxt)}</span>` +
      `</button>`
    );
  }).join('');

  return (
    seedHtml +
    `<button type="button" class="fx-mom-reg-random" data-frm-action="pick-refresh" data-forum="all" data-ip=""${unlockedCount === 0 ? ' disabled' : ''}>` +
      `<span class="fx-mom-reg-rand-left"><i class="fa-solid fa-shuffle"></i><span>随机刷新</span></span>` +
      `<span class="fx-mom-reg-cnt">${unlockedCount > 0 ? `已开放 ${unlockedCount} 个论坛` : '暂未开放'}</span>` +
    `</button>` +
    `<div class="fx-mom-reg-group"><div class="fx-mom-reg-title">选择指定论坛</div><div class="fx-mom-reg-grid is-cols-2">${chipsHtml}</div></div>`
  );
}

export function buildForumComposeForumsHtml(activeComposeForum, unlockStatus = {}) {
  return FORUM_CHANNELS.map((ch) => {
    const st = unlockStatus[ch.id] || { unlocked: false, count: 0, minRequired: 3 };
    const activeCls = st.unlocked && ch.id === activeComposeForum ? ' is-active' : '';
    const lockCls = st.unlocked ? '' : ' is-locked';
    return (
      `<button type="button" class="fx-frm-c-chip${activeCls}${lockCls}" data-frm-action="pick-compose-forum" data-forum="${escHtml(ch.id)}"${st.unlocked ? '' : ' disabled'} title="${st.unlocked ? escHtml(ch.name) : `需 ${st.minRequired} 位${escHtml(ch.region)}好友（${st.count}/${st.minRequired}）`}">` +
        buildLogoImgHtml(ch) +
        `<span>${escHtml(ch.name)}</span>` +
      `</button>`
    );
  }).join('');
}

export function buildForumDigestModalContent() {
  const cfg = getForumConfig();
  if (cfg.sync_to_mainline === false) {
    return {
      meta: '当前已在「论坛设置」中关闭正文同步，论坛世界书条目已自动卸载。',
      html: '<div class="fx-mom-empty" style="padding:26px 8px;">未开启正文同步</div>',
    };
  }
  const posts = getMainlineSyncedForumPosts();
  const modeHint = cfg.sync_prioritize_interacted ? '（优先包含我参与过的帖子）' : '';
  const meta = `独立世界书条目同步中（深度 ${cfg.sync_depth}）${modeHint}：最多同步 ${cfg.sync_limit} 篇（当前命中 ${posts.length} 篇，无帖时自动卸载）。`;
  if (posts.length === 0) {
    return { meta, html: '<div class="fx-mom-empty" style="padding:26px 8px;">当前暂无同步给正文的论坛帖子</div>' };
  }
  const html = posts.map((p) => {
    const chName = FORUM_CHANNEL_MAP[p.forum]?.name || p.forum;
    const cnt = countForumReplies(p);
    return (
      `<div class="fx-mom-digest-item">` +
        `<div class="fx-mom-digest-head"><span>[${escHtml(chName)}] ${escHtml(p.author)}</span><span>${escHtml(p.time || '')}</span></div>` +
        `<div style="font-weight:600;margin-bottom:3px;">${escHtml(p.title)}</div>` +
        `<div>${escHtml(fxWashEmojiTags(p.text || '（图片帖）').slice(0, 120))}</div>` +
        `<div style="margin-top:4px;font-size:11px;color:var(--fx-time);">属地：${escHtml(p.ip)} · 回复 ${cnt} · 赞 ${p.likes || 0}</div>` +
      `</div>`
    );
  }).join('');
  return { meta, html };
}

export function buildForumNotifModalHtml() {
  const list = getForumNotifications();
  if (list.length === 0) {
    return '<div class="fx-mom-empty" style="padding:28px 8px;">暂时还没有收到新的论坛互动</div>';
  }
  return list.map((n) => (
    `<div class="fx-mom-notif-row" data-frm-jump-post="${escHtml(n.postId)}">` +
      `<span class="fx-frm-anon-av" style="background:${hashForumColor(n.actor)}">${escHtml((n.actor || '匿').slice(0, 1))}</span>` +
      `<div class="fx-mom-notif-main">` +
        `<div><span class="fx-mom-c-name">${escHtml(n.actor)}</span> ${escHtml(n.text || '')}</div>` +
        `<div class="fx-mom-notif-sub">${escHtml(n.postTitle || '')} · ${escHtml(n.time || '')}</div>` +
      `</div>` +
    `</div>`
  )).join('');
}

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
