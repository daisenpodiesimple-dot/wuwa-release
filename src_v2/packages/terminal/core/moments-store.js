/**
 * @file moments-store.js
 * @description 好友动态存档读写、唯一 ID 生成与存量撞 ID 自愈、新互动通知与配置管理
 */

import { apiGetVariables, apiGetLastMessageId } from './host-env.js';
import { uiHooks } from './state.js';
import { getFxGlobalConfig, normalizeFxGlobalConfig } from './storage-config.js';
import { getCurrentGameTime, getDisplayName } from './time-quote.js';
import { deleteMomentMedia } from './moments-media.js';
import {
  STORE_LOCK_DOMAINS,
  createChatVarRepo,
  patchGlobalConfigSlice,
  registerRuntimeResettable,
  withDomainLock,
} from './services/store-kit.js';
import { createPrefixedId } from './services/text-id-kit.js';
import {
  MOMENTS_PLAYER_TOKEN,
  DEFAULT_MOMENTS_CONFIG,
  normalizeMomentsConfig,
  emptyMomentsStore,
  healMomentsStoreIds,
  sanitizeMomentsStore,
  buildAiMomentsPostEntries,
  buildMomentNotification,
} from './moments-helpers.js';

export { MOMENTS_PLAYER_TOKEN, DEFAULT_MOMENTS_CONFIG };

/**
 * 生成好友动态/评论/通知唯一 ID
 * @param {string} [prefix='mom']
 * @returns {string}
 */
export function makeUniqueMomentId(prefix = 'mom') {
  return createPrefixedId(prefix);
}

const momentsAutoRepo = createChatVarRepo('fx_moments_auto_state', () => ({ last_floor: 0 }), {
  domain: STORE_LOCK_DOMAINS.MOMENTS,
  clone: false,
  normalize: (raw) => ({
    last_floor: Number.isFinite(Number(raw?.last_floor)) ? Number(raw.last_floor) : 0,
  }),
});

const momentsStoreRepo = createChatVarRepo('fx_moments', emptyMomentsStore, {
  domain: STORE_LOCK_DOMAINS.MOMENTS,
});

export function getMomentsConfig() {
  return normalizeMomentsConfig(getFxGlobalConfig()?.moments);
}

export async function saveMomentsConfig(patch) {
  let saved = null;
  await patchGlobalConfigSlice(
    'moments',
    (cur) => {
      saved = normalizeMomentsConfig({ ...(cur || {}), ...(patch || {}) });
      return saved;
    },
    { normalize: normalizeFxGlobalConfig }
  );
  return saved || getMomentsConfig();
}

export function getMomentsAutoState() {
  return momentsAutoRepo.read();
}

export async function saveMomentsAutoState(st) {
  await momentsAutoRepo.write({ last_floor: Number(st?.last_floor) || 0 });
}

let healingQueued = false;
let unregMomentReset = null;
const healedMomentsRefs = new WeakSet();

function releaseMomentHealReset() {
  healingQueued = false;
  if (unregMomentReset) {
    unregMomentReset();
    unregMomentReset = null;
  }
}

function mutateMomentsStore(mutator) {
  return withDomainLock(STORE_LOCK_DOMAINS.MOMENTS, async () => {
    const s = getMomentsStore({ forceHeal: true });
    const res = await mutator(s);
    if (res !== false) await saveMomentsStore(s);
    return s;
  });
}

export function getMomentsStore(opts) {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.fx_moments;
    if (raw && typeof raw === 'object') {
      if (!opts?.forceHeal && healedMomentsRefs.has(raw)) {
        return {
          posts: Array.isArray(raw.posts) ? raw.posts : [],
          checkedTickets: Array.isArray(raw.checkedTickets) ? raw.checkedTickets : [],
          unreadCount: typeof raw.unreadCount === 'number' && raw.unreadCount > 0 ? Math.round(raw.unreadCount) : 0,
          latestUnreadAuthor: typeof raw.latestUnreadAuthor === 'string' ? raw.latestUnreadAuthor : '',
          notifications: Array.isArray(raw.notifications) ? raw.notifications : [],
        };
      }
      const { mutated, store } = healMomentsStoreIds(raw);
      if (!mutated) healedMomentsRefs.add(raw);
      healedMomentsRefs.add(store);
      if (mutated && !healingQueued) {
        healingQueued = true;
        unregMomentReset = registerRuntimeResettable('moments-store', releaseMomentHealReset);
        Promise.resolve().then(async () => {
          try {
            await withDomainLock(STORE_LOCK_DOMAINS.MOMENTS, async () => {
              const latest = apiGetVariables({ type: 'chat' })?.fx_moments;
              if (latest && typeof latest === 'object') {
                const healed = healMomentsStoreIds(latest);
                if (healed.mutated) await saveMomentsStore(healed.store);
                else healedMomentsRefs.add(latest);
              }
            });
          } finally {
            releaseMomentHealReset();
          }
        });
      }
      return store;
    }
  } catch { /* ignore */ }
  return emptyMomentsStore();
}

export async function saveMomentsStore(store) {
  return momentsStoreRepo.write(sanitizeMomentsStore(store));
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
  return mutateMomentsStore((s) => {
    if (!s.unreadCount && !s.latestUnreadAuthor) return false;
    s.unreadCount = 0;
    s.latestUnreadAuthor = '';
  });
}

export async function markMomentNotificationsRead() {
  return mutateMomentsStore((s) => {
    let changed = false;
    (s.notifications || []).forEach((n) => {
      if (!n.read) { n.read = true; changed = true; }
    });
    if (!changed) return false;
  });
}

export async function addPlayerMomentPost({
  text, place = '', regionTag = '', imageId = '', imageCaption = '', scene = '',
  audience = null, remindFriends = [], customAcl = false,
}) {
  const cleanText = String(text || '').trim().slice(0, 1200);
  const cleanImgId = String(imageId || '').trim();
  const cleanScene = cleanImgId ? '' : String(scene || '').trim().slice(0, 160);
  if (!cleanText && !cleanImgId && !cleanScene) throw new Error('请输入动态内容或添加配图');
  const normAudience = Array.isArray(audience)
    ? audience.filter((k) => typeof k === 'string' && k.trim())
    : null;
  const cleanReminds = Array.from(new Set(Array.isArray(remindFriends) ? remindFriends : []))
    .filter((k) => k && k !== MOMENTS_PLAYER_TOKEN && (!normAudience || normAudience.includes(k)))
    .slice(0, 3);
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
    audience: normAudience,
    ...(cleanReminds.length > 0 ? { remindFriends: cleanReminds } : {}),
    ...(customAcl ? { customAcl: true } : {}),
    excludeFromMainline: false,
    likes: [],
    comments: [],
  };
  await mutateMomentsStore((s) => { s.posts.unshift(post); });
  return post;
}

export async function addPlayerMomentComment(postId, text, replyTo = '') {
  const cleanText = String(text || '').trim().slice(0, 500);
  if (!cleanText) throw new Error('请输入评论内容');
  let created = null;
  await mutateMomentsStore((s) => {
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
  });
  return created;
}

export async function togglePlayerMomentLike(postId) {
  let liked = false;
  let likesSnapshot = [];
  await mutateMomentsStore((s) => {
    const post = s.posts.find((p) => p && p.id === postId);
    if (!post) return false;
    if (!Array.isArray(post.likes)) post.likes = [];
    const idx = post.likes.indexOf(MOMENTS_PLAYER_TOKEN);
    if (idx >= 0) { post.likes.splice(idx, 1); liked = false; }
    else { post.likes.push(MOMENTS_PLAYER_TOKEN); liked = true; }
    likesSnapshot = post.likes.slice();
  });
  return { liked, likes: likesSnapshot };
}

export async function toggleMomentMainlineSync(postId) {
  let excluded = false;
  await mutateMomentsStore((s) => {
    const post = s.posts.find((p) => p && p.id === postId);
    if (!post) return false;
    post.excludeFromMainline = !post.excludeFromMainline;
    excluded = Boolean(post.excludeFromMainline);
  });
  return excluded;
}

export async function deleteMomentPost(postId) {
  let removedImageId = '';
  await mutateMomentsStore((s) => {
    const target = s.posts.find((p) => p && p.id === postId);
    if (target?.imageId) removedImageId = target.imageId;
    s.posts = s.posts.filter((p) => p && p.id !== postId);
    s.notifications = (s.notifications || []).filter((n) => n && n.postId !== postId);
  });
  if (removedImageId) await deleteMomentMedia(removedImageId);
}

export async function deleteMomentComment(postId, commentId) {
  await mutateMomentsStore((s) => {
    const post = s.posts.find((p) => p && p.id === postId);
    if (!post || !Array.isArray(post.comments)) return false;
    post.comments = post.comments.filter((c) => c && c.id !== commentId);
  });
}

export async function applyAiMomentsPosts(plan, parsedPosts, { markUnread = false } = {}) {
  let addedCount = 0;
  let latestAuthor = '';
  await mutateMomentsStore((s) => {
    const baseTime = plan.worldCtx?.time || getCurrentGameTime();
    const floorId = plan.worldCtx?.floorId ?? Math.max(0, apiGetLastMessageId());
    const built = buildAiMomentsPostEntries(plan, parsedPosts, baseTime, floorId);
    latestAuthor = built.latestAuthor;
    if (built.newEntries.length > 0) {
      s.posts = [...built.newEntries, ...s.posts].slice(0, 80);
      addedCount = built.newEntries.length;
      if (markUnread) {
        s.unreadCount = (s.unreadCount || 0) + addedCount;
        s.latestUnreadAuthor = built.newEntries[0].author || latestAuthor;
      }
    }
    if (plan.ticket && !s.checkedTickets.includes(plan.ticket)) s.checkedTickets.push(plan.ticket);
  });
  if (markUnread && addedCount > 0) {
    uiHooks.showBallNotify?.({
      kind: 'moments',
      title: '好友动态',
      body: latestAuthor ? `${getDisplayName(latestAuthor)} 发布了新动态` : `收到 ${addedCount} 条新动态`,
      targetType: 'moments',
    });
  }
  return { addedCount, latestAuthor };
}

export async function applyAiMomentsReactions(plan, { likes = [], comments = [] }, { markUnread = false } = {}) {
  let addedLikes = 0;
  let addedComments = 0;
  let latestAuthor = '';
  await mutateMomentsStore((s) => {
    const post = s.posts.find((p) => p && p.id === plan.targetPostId);
    if (!post) return false;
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
          s.notifications.unshift(buildMomentNotification(post, who, 'like', '赞了你的动态', nowTime));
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
        s.notifications.unshift(buildMomentNotification(post, c.author, 'comment', c.text.slice(0, 60), nowTime));
      }
    }
    if (markUnread && (addedLikes > 0 || addedComments > 0)) {
      s.unreadCount = (s.unreadCount || 0) + addedComments + (addedComments === 0 ? 1 : 0);
      if (latestAuthor) s.latestUnreadAuthor = latestAuthor;
    }
    if (plan.ticket && !s.checkedTickets.includes(plan.ticket)) s.checkedTickets.push(plan.ticket);
  });
  if (markUnread && (addedLikes > 0 || addedComments > 0)) {
    uiHooks.showBallNotify?.({
      kind: 'moments',
      title: '好友动态',
      body: `${latestAuthor ? getDisplayName(latestAuthor) : '好友'}${addedComments > 0 ? '评论了动态' : '赞了你的动态'}`,
      targetType: 'moments',
    });
  }
  return { addedLikes, addedComments, latestAuthor };
}

export async function clearAllMoments() {
  const imageIds = [];
  await withDomainLock(STORE_LOCK_DOMAINS.MOMENTS, async () => {
    const s = getMomentsStore();
    s.posts.forEach((p) => { if (p?.imageId) imageIds.push(p.imageId); });
    await saveMomentsStore(emptyMomentsStore());
  });
  for (const id of imageIds) await deleteMomentMedia(id);
}
