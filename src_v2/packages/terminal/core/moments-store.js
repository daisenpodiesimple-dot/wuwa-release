/**
 * @file moments-store.js
 * @description 好友动态存档读写、唯一 ID 生成与存量撞 ID 自愈、新互动通知与配置管理
 */

import { apiGetVariables, apiInsertOrAssignVariables, apiGetLastMessageId } from './host-env.js';
import { withStoreLock, uiHooks } from './state.js';
import { getFxGlobalConfig, saveFxGlobalConfig } from './storage-config.js';
import { getCurrentGameTime, fxParseGameTime, getDisplayName } from './time-quote.js';
import { deleteMomentMedia } from './moments-media.js';
import { resolveFeedMinutesAgo } from './feed-time-pager.js';

export const MOMENTS_PLAYER_TOKEN = '__PLAYER__';

let momentIdSeq = 0;

export function makeUniqueMomentId(prefix = 'mom') {
  momentIdSeq = (momentIdSeq + 1) % 1679616;
  const ts = Date.now().toString(36);
  const seq = momentIdSeq.toString(36).padStart(2, '0');
  const rnd = Math.random().toString(36).slice(2, 9);
  return `${prefix}_${ts}_${seq}_${rnd}`;
}

export const DEFAULT_MOMENTS_CONFIG = Object.freeze({
  auto_refresh: false,
  floor_gap: 8,
  probability: 25,
  auto_notify: true,
  auto_react_player: true,
  gender_filter: 'all',
  sync_to_mainline: true,
  sync_prioritize_interacted: false,
  sync_limit: 5,
  sync_depth: 4,
  max_participants: 8,
  posts_per_refresh: 3,
  sort_by_time: false,
});

function clampInt(val, min, max, fallback) {
  if (typeof val !== 'number' || Number.isNaN(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function getMomentsConfig() {
  const g = getFxGlobalConfig()?.moments || {};
  return {
    auto_refresh: typeof g.auto_refresh === 'boolean' ? g.auto_refresh : DEFAULT_MOMENTS_CONFIG.auto_refresh,
    floor_gap: clampInt(g.floor_gap, 3, 20, DEFAULT_MOMENTS_CONFIG.floor_gap),
    probability: clampInt(g.probability, 5, 100, DEFAULT_MOMENTS_CONFIG.probability),
    auto_notify: typeof g.auto_notify === 'boolean' ? g.auto_notify : DEFAULT_MOMENTS_CONFIG.auto_notify,
    auto_react_player: typeof g.auto_react_player === 'boolean' ? g.auto_react_player : DEFAULT_MOMENTS_CONFIG.auto_react_player,
    gender_filter: ['all', 'female', 'male'].includes(g.gender_filter) ? g.gender_filter : 'all',
    sync_to_mainline: typeof g.sync_to_mainline === 'boolean' ? g.sync_to_mainline : DEFAULT_MOMENTS_CONFIG.sync_to_mainline,
    sync_prioritize_interacted: typeof g.sync_prioritize_interacted === 'boolean' ? g.sync_prioritize_interacted : DEFAULT_MOMENTS_CONFIG.sync_prioritize_interacted,
    sync_limit: clampInt(g.sync_limit, 3, 10, DEFAULT_MOMENTS_CONFIG.sync_limit),
    sync_depth: clampInt(g.sync_depth, 0, 20, DEFAULT_MOMENTS_CONFIG.sync_depth),
    max_participants: clampInt(g.max_participants, 4, 15, DEFAULT_MOMENTS_CONFIG.max_participants),
    posts_per_refresh: clampInt(g.posts_per_refresh, 1, 5, DEFAULT_MOMENTS_CONFIG.posts_per_refresh),
    sort_by_time: typeof g.sort_by_time === 'boolean' ? g.sort_by_time : DEFAULT_MOMENTS_CONFIG.sort_by_time,
  };
}

export async function saveMomentsConfig(patch) {
  const next = { ...getMomentsConfig(), ...(patch || {}) };
  const globalCfg = getFxGlobalConfig();
  globalCfg.moments = next;
  await saveFxGlobalConfig(globalCfg);
  return next;
}

export function getMomentsAutoState() {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.fx_moments_auto_state;
    if (raw && typeof raw === 'object') {
      return { last_floor: typeof raw.last_floor === 'number' ? raw.last_floor : 0 };
    }
  } catch { /* ignore */ }
  return { last_floor: 0 };
}

export async function saveMomentsAutoState(st) {
  await apiInsertOrAssignVariables(
    { fx_moments_auto_state: { last_floor: Number(st?.last_floor) || 0 } },
    { type: 'chat' }
  );
}

function emptyStore() {
  return {
    posts: [],
    checkedTickets: [],
    unreadCount: 0,
    latestUnreadAuthor: '',
    notifications: [],
  };
}

function healStoreIds(store) {
  let mutated = false;
  const seenPostIds = new Set();
  const posts = [];
  for (const rawPost of Array.isArray(store.posts) ? store.posts : []) {
    if (!rawPost || typeof rawPost !== 'object') { mutated = true; continue; }
    const post = { ...rawPost };
    if (!post.id || typeof post.id !== 'string' || seenPostIds.has(post.id)) {
      post.id = makeUniqueMomentId('mom');
      mutated = true;
    }
    seenPostIds.add(post.id);
    const seenCIds = new Set();
    const nextComments = [];
    for (const rawC of Array.isArray(post.comments) ? post.comments : []) {
      if (!rawC || typeof rawC !== 'object') { mutated = true; continue; }
      const c = { ...rawC };
      if (!c.id || typeof c.id !== 'string' || seenCIds.has(c.id)) {
        c.id = makeUniqueMomentId('mc');
        mutated = true;
      }
      seenCIds.add(c.id);
      nextComments.push(c);
    }
    post.comments = nextComments;
    if (!Array.isArray(post.likes)) { post.likes = []; mutated = true; }
    posts.push(post);
  }
  const notifications = Array.isArray(store.notifications)
    ? store.notifications.filter((n) => n && typeof n === 'object' && seenPostIds.has(n.postId)).slice(0, 30)
    : [];
  return {
    mutated,
    store: {
      posts,
      checkedTickets: Array.isArray(store.checkedTickets) ? store.checkedTickets : [],
      unreadCount: typeof store.unreadCount === 'number' && store.unreadCount > 0 ? Math.round(store.unreadCount) : 0,
      latestUnreadAuthor: typeof store.latestUnreadAuthor === 'string' ? store.latestUnreadAuthor : '',
      notifications,
    },
  };
}

let healingQueued = false;

export function getMomentsStore() {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.fx_moments;
    if (raw && typeof raw === 'object') {
      const { mutated, store } = healStoreIds(raw);
      if (mutated && !healingQueued) {
        healingQueued = true;
        Promise.resolve().then(async () => {
          try {
            await withStoreLock(async () => {
              const latest = apiGetVariables({ type: 'chat' })?.fx_moments;
              if (latest && typeof latest === 'object') {
                const healed = healStoreIds(latest);
                if (healed.mutated) await saveMomentsStore(healed.store);
              }
            });
          } finally {
            healingQueued = false;
          }
        });
      }
      return store;
    }
  } catch { /* ignore */ }
  return emptyStore();
}

export async function saveMomentsStore(store) {
  const clean = {
    posts: Array.isArray(store.posts) ? store.posts.slice(0, 80) : [],
    checkedTickets: Array.isArray(store.checkedTickets) ? store.checkedTickets.slice(-80) : [],
    unreadCount: typeof store.unreadCount === 'number' && store.unreadCount > 0 ? Math.round(store.unreadCount) : 0,
    latestUnreadAuthor: typeof store.latestUnreadAuthor === 'string' ? store.latestUnreadAuthor : '',
    notifications: Array.isArray(store.notifications) ? store.notifications.slice(0, 30) : [],
  };
  await apiInsertOrAssignVariables({ fx_moments: clean }, { type: 'chat' });
  return clean;
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

function shiftGameTimeMinutes(baseTimeStr, minusMinutes) {
  if (!minusMinutes || minusMinutes <= 0) return baseTimeStr;
  const p = fxParseGameTime(baseTimeStr);
  if (!p) return baseTimeStr;
  const baseYear = 2000 + (p.year % 400);
  const orig = new Date(baseYear, p.month - 1, p.day, p.hour, p.minute);
  const d = new Date(orig.getTime() - minusMinutes * 60000);
  const dayDelta = Math.round(
    (Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) -
      Date.UTC(orig.getFullYear(), orig.getMonth(), orig.getDate())) /
      86400000
  );
  const outYear = p.year + (d.getFullYear() - baseYear);
  const origWdMatch = String(baseTimeStr || '').match(/周[日一二三四五六]/);
  const origWdIdx = origWdMatch ? WEEKDAYS.indexOf(origWdMatch[0]) : -1;
  const wd =
    origWdIdx >= 0
      ? WEEKDAYS[((origWdIdx + dayDelta) % 7 + 7) % 7]
      : WEEKDAYS[d.getDay()] || '';
  const eraPrefix = String(baseTimeStr || '').trim().startsWith('第') ? '第' : '新历';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${eraPrefix}${outYear}年 ${d.getMonth() + 1}月${d.getDate()}日 ${wd} ${hh}:${mm}`;
}

export function getMomentsUnreadMeta() {
  const s = getMomentsStore();
  const unreadNotifs = (s.notifications || []).filter((n) => !n.read);
  return {
    count: s.unreadCount || 0,
    author: s.latestUnreadAuthor || '',
    notifCount: unreadNotifs.length,
    latestNotifAuthor: unreadNotifs[0]?.actor || '',
  };
}

export function getMomentNotifications() {
  return getMomentsStore().notifications || [];
}

export async function markMomentsRead() {
  return withStoreLock(async () => {
    const s = getMomentsStore();
    if (!s.unreadCount && !s.latestUnreadAuthor) return s;
    s.unreadCount = 0;
    s.latestUnreadAuthor = '';
    return saveMomentsStore(s);
  });
}

export async function markMomentNotificationsRead() {
  return withStoreLock(async () => {
    const s = getMomentsStore();
    let changed = false;
    (s.notifications || []).forEach((n) => {
      if (!n.read) { n.read = true; changed = true; }
    });
    if (!changed) return s;
    return saveMomentsStore(s);
  });
}

export async function addPlayerMomentPost({ text, place = '', regionTag = '', imageId = '', imageCaption = '', scene = '', audience = [] }) {
  const cleanText = String(text || '').trim().slice(0, 1200);
  const cleanImgId = String(imageId || '').trim();
  const cleanScene = cleanImgId ? '' : String(scene || '').trim().slice(0, 160);
  if (!cleanText && !cleanImgId && !cleanScene) throw new Error('请输入动态内容或添加配图');
  const post = {
    id: makeUniqueMomentId('mom'),
    author: MOMENTS_PLAYER_TOKEN,
    text: cleanText,
    place: String(place || '').trim().slice(0, 80),
    regionTag: String(regionTag || '').trim().slice(0, 30),
    imageId: cleanImgId,
    imageCaption: cleanImgId ? String(imageCaption || '').trim().slice(0, 160) : '',
    scene: cleanScene,
    time: getCurrentGameTime(),
    timestamp: Date.now(),
    floorId: Math.max(0, apiGetLastMessageId()),
    audience: Array.isArray(audience) ? audience : [],
    excludeFromMainline: false,
    likes: [],
    comments: [],
  };
  await withStoreLock(async () => {
    const s = getMomentsStore();
    s.posts.unshift(post);
    await saveMomentsStore(s);
  });
  return post;
}

export async function addPlayerMomentComment(postId, text, replyTo = '') {
  const cleanText = String(text || '').trim().slice(0, 500);
  if (!cleanText) throw new Error('请输入评论内容');
  let created = null;
  await withStoreLock(async () => {
    const s = getMomentsStore();
    const post = s.posts.find((p) => p && p.id === postId);
    if (!post) throw new Error('未找到这条动态');
    created = {
      id: makeUniqueMomentId('mc'),
      author: MOMENTS_PLAYER_TOKEN,
      replyTo: String(replyTo || '').trim(),
      text: cleanText,
      time: getCurrentGameTime(),
      timestamp: Date.now(),
    };
    if (!Array.isArray(post.comments)) post.comments = [];
    post.comments.push(created);
    await saveMomentsStore(s);
  });
  return created;
}

export async function togglePlayerMomentLike(postId) {
  let liked = false;
  let likesSnapshot = [];
  await withStoreLock(async () => {
    const s = getMomentsStore();
    const post = s.posts.find((p) => p && p.id === postId);
    if (!post) return;
    if (!Array.isArray(post.likes)) post.likes = [];
    const idx = post.likes.indexOf(MOMENTS_PLAYER_TOKEN);
    if (idx >= 0) { post.likes.splice(idx, 1); liked = false; }
    else { post.likes.push(MOMENTS_PLAYER_TOKEN); liked = true; }
    likesSnapshot = post.likes.slice();
    await saveMomentsStore(s);
  });
  return { liked, likes: likesSnapshot };
}

export async function toggleMomentMainlineSync(postId) {
  let excluded = false;
  await withStoreLock(async () => {
    const s = getMomentsStore();
    const post = s.posts.find((p) => p && p.id === postId);
    if (!post) return;
    post.excludeFromMainline = !post.excludeFromMainline;
    excluded = Boolean(post.excludeFromMainline);
    await saveMomentsStore(s);
  });
  return excluded;
}

export async function deleteMomentPost(postId) {
  let removedImageId = '';
  await withStoreLock(async () => {
    const s = getMomentsStore();
    const target = s.posts.find((p) => p && p.id === postId);
    if (target?.imageId) removedImageId = target.imageId;
    s.posts = s.posts.filter((p) => p && p.id !== postId);
    s.notifications = (s.notifications || []).filter((n) => n && n.postId !== postId);
    await saveMomentsStore(s);
  });
  if (removedImageId) await deleteMomentMedia(removedImageId);
}

export async function deleteMomentComment(postId, commentId) {
  await withStoreLock(async () => {
    const s = getMomentsStore();
    const post = s.posts.find((p) => p && p.id === postId);
    if (!post || !Array.isArray(post.comments)) return;
    post.comments = post.comments.filter((c) => c && c.id !== commentId);
    await saveMomentsStore(s);
  });
}

export async function applyAiMomentsPosts(plan, parsedPosts, { markUnread = false } = {}) {
  let addedCount = 0;
  let latestAuthor = '';
  await withStoreLock(async () => {
    const s = getMomentsStore();
    const baseTime = plan.worldCtx?.time || getCurrentGameTime();
    const floorId = plan.worldCtx?.floorId ?? Math.max(0, apiGetLastMessageId());
    const rawList = Array.isArray(parsedPosts) ? parsedPosts : [];
    let fallbackPrev = 0;
    const list = rawList
      .map((it, idx) => {
        const minAgo = resolveFeedMinutesAgo(it.minutesAgo, idx, fallbackPrev);
        fallbackPrev = minAgo;
        return { ...it, _minAgo: minAgo };
      })
      .sort((a, b) => a._minAgo - b._minAgo);
    const newEntries = [];
    const baseTs = Date.now();
    for (let i = 0; i < list.length; i++) {
      const item = list[i];
      const accOffsetMin = item._minAgo;
      const itemTime = shiftGameTimeMinutes(baseTime, accOffsetMin);
      const likes = Array.isArray(item.likes) ? item.likes : [];
      const comments = (item.comments || []).map((c, ci) => ({
        id: makeUniqueMomentId('mc'),
        author: c.author,
        replyTo: c.replyTo || '',
        text: c.text,
        time: itemTime,
        timestamp: baseTs - accOffsetMin * 60000 + (ci + 1) * 1000,
      }));
      newEntries.push({
        id: makeUniqueMomentId('mom'),
        author: item.author,
        text: item.text,
        scene: item.scene || '',
        place: item.place || '',
        imageId: '',
        imageCaption: '',
        time: itemTime,
        timestamp: baseTs - accOffsetMin * 60000,
        floorId,
        audience: plan.audience,
        excludeFromMainline: false,
        likes,
        comments,
      });
      if (!latestAuthor) latestAuthor = item.author;
    }
    if (newEntries.length > 0) {
      s.posts = [...newEntries, ...s.posts].slice(0, 80);
      addedCount = newEntries.length;
      if (markUnread) {
        s.unreadCount = (s.unreadCount || 0) + addedCount;
        s.latestUnreadAuthor = newEntries[0].author || latestAuthor;
      }
    }
    if (plan.ticket && !s.checkedTickets.includes(plan.ticket)) s.checkedTickets.push(plan.ticket);
    await saveMomentsStore(s);
  });
  if (markUnread && addedCount > 0) uiHooks.showBallNotify?.({ kind: 'moments', title: '好友动态', body: latestAuthor ? `${getDisplayName(latestAuthor)} 发布了新动态` : `收到 ${addedCount} 条新动态`, targetType: 'moments' });
  return { addedCount, latestAuthor };
}

export async function applyAiMomentsReactions(plan, { likes = [], comments = [] }, { markUnread = false } = {}) {
  let addedLikes = 0;
  let addedComments = 0;
  let latestAuthor = '';
  await withStoreLock(async () => {
    const s = getMomentsStore();
    const post = s.posts.find((p) => p && p.id === plan.targetPostId);
    if (!post) return;
    if (!Array.isArray(post.likes)) post.likes = [];
    if (!Array.isArray(post.comments)) post.comments = [];
    if (!Array.isArray(s.notifications)) s.notifications = [];
    const nowTime = plan.worldCtx?.time || getCurrentGameTime();
    const isPlayerPost = post.author === MOMENTS_PLAYER_TOKEN;

    for (const who of likes) {
      if (!post.likes.includes(who)) {
        post.likes.push(who);
        addedLikes++;
        if (!latestAuthor) latestAuthor = who;
        if (isPlayerPost) {
          s.notifications.unshift({
            id: makeUniqueMomentId('mn'),
            postId: post.id,
            actor: who,
            kind: 'like',
            text: '赞了你的动态',
            postPreview: (post.text || post.imageCaption || '图片动态').slice(0, 26),
            time: nowTime,
            read: false,
          });
        }
      }
    }
    for (const c of comments) {
      post.comments.push({
        id: makeUniqueMomentId('mc'),
        author: c.author,
        replyTo: c.replyTo || '',
        text: c.text,
        time: nowTime,
        timestamp: Date.now(),
      });
      addedComments++;
      latestAuthor = c.author;
      if (isPlayerPost || c.replyTo === MOMENTS_PLAYER_TOKEN) {
        s.notifications.unshift({
          id: makeUniqueMomentId('mn'),
          postId: post.id,
          actor: c.author,
          kind: 'comment',
          text: c.text.slice(0, 60),
          postPreview: (post.text || post.imageCaption || post.scene || '一条动态').slice(0, 26),
          time: nowTime,
          read: false,
        });
      }
    }
    if (markUnread && (addedLikes > 0 || addedComments > 0)) {
      s.unreadCount = (s.unreadCount || 0) + addedComments + (addedComments === 0 ? 1 : 0);
      if (latestAuthor) s.latestUnreadAuthor = latestAuthor;
    }
    if (plan.ticket && !s.checkedTickets.includes(plan.ticket)) s.checkedTickets.push(plan.ticket);
    await saveMomentsStore(s);
  });
  if (markUnread && (addedLikes > 0 || addedComments > 0)) uiHooks.showBallNotify?.({ kind: 'moments', title: '好友动态', body: `${latestAuthor ? getDisplayName(latestAuthor) : '好友'}${addedComments > 0 ? '评论了动态' : '赞了你的动态'}`, targetType: 'moments' });
  return { addedLikes, addedComments, latestAuthor };
}

export async function clearAllMoments() {
  const imageIds = [];
  await withStoreLock(async () => {
    const s = getMomentsStore();
    s.posts.forEach((p) => { if (p?.imageId) imageIds.push(p.imageId); });
    await saveMomentsStore(emptyStore());
  });
  for (const id of imageIds) await deleteMomentMedia(id);
}
