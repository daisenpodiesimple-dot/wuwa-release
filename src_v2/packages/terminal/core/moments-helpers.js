/**
 * @file moments-helpers.js
 * @description 好友动态纯辅助函数：配置校验、存档规范化与撞 ID 自愈、2:2:3 地区选人算法及 AI 结果条目构造
 */

import {
  getCharRegions,
  getRegionFilterMatchLevel,
  matchesRefreshRegion,
  computeRegionAffinity,
  computeMaxRegionAffinity,
  sampleByRegionBuckets,
  inferRegionFromPlace,
} from '../data/char-regions.js';
import { resolveFeedMinutesAgo } from './feed-time-pager.js';
import { subtractGameTimeMinutes } from './services/time-kit.js';
import { clampInt, createPrefixedId, shuffleArray } from './services/text-id-kit.js';
import { getMvuRoleEntry } from './mvu-role-resolver.js';

export const MOMENTS_PLAYER_TOKEN = '__PLAYER__';
export const MAX_MOMENT_MENTION_PRIORITY = 3;
const MOMENT_MENTION_BOUNDARY_RE = /^[\s,，。！？!?、；;：:~～…—\-@\[\]【】「」『』]/;

/** 从动态评论文本中提取合法的 @提及 好友键（严格限定在已解锁联系人列表内，兼容备注昵称） */
export function extractMomentCommentMentions(text, unlockedFriends = [], displayNameResolver = null) {
  const raw = String(text || '');
  if (!raw.includes('@') || !Array.isArray(unlockedFriends) || unlockedFriends.length === 0) return [];
  const aliasPairs = [];
  const seenAlias = new Set();
  for (const key of unlockedFriends) {
    if (!key || key === MOMENTS_PLAYER_TOKEN) continue;
    const kt = String(key).trim();
    if (kt && !seenAlias.has(kt)) { seenAlias.add(kt); aliasPairs.push({ alias: kt, key }); }
    const dn = typeof displayNameResolver === 'function' ? String(displayNameResolver(key) || '').trim() : '';
    if (dn && !seenAlias.has(dn)) { seenAlias.add(dn); aliasPairs.push({ alias: dn, key }); }
  }
  if (!aliasPairs.length) return [];
  aliasPairs.sort((a, b) => b.alias.length - a.alias.length);
  const matchedKeys = [], seenKeys = new Set();
  for (let i = 0; i < raw.length; i++) {
    if (raw.charCodeAt(i) !== 64 || (i > 0 && /[A-Za-z0-9_]/.test(raw.charAt(i - 1)))) continue;
    const rest = raw.slice(i + 1);
    for (const { alias, key } of aliasPairs) {
      if (!rest.startsWith(alias)) continue;
      const nextCh = rest.charAt(alias.length);
      if (nextCh && !MOMENT_MENTION_BOUNDARY_RE.test(nextCh)) continue;
      if (!seenKeys.has(key)) { seenKeys.add(key); matchedKeys.push(key); }
      i += alias.length;
      break;
    }
  }
  return matchedKeys;
}

export const MOMENTS_DEEPSEEK_TEMPLATE =
  '\n<思考要求>\n你在 reasoning_content 中，请依照前文 <cot> 的结构逐项完成思考，覆盖有限视角与人设核查。\n在 <｜end▁of▁thinking｜> 之后的 final answer 中，只输出最终所需的合法纯 JSON 对象，不附带额外解说或代码块围栏。\n</思考要求>';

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
  posts_per_refresh: 4,
  sort_by_time: false,
});

/**
 * 规范化好友动态配置并夹紧数值区间
 * @param {Record<string, any>} raw
 */
export function normalizeMomentsConfig(raw) {
  const g = raw && typeof raw === 'object' ? raw : {};
  return {
    auto_refresh: typeof g.auto_refresh === 'boolean' ? g.auto_refresh : DEFAULT_MOMENTS_CONFIG.auto_refresh,
    floor_gap: clampInt(g.floor_gap, 3, 20, DEFAULT_MOMENTS_CONFIG.floor_gap),
    probability: clampInt(g.probability, 5, 100, DEFAULT_MOMENTS_CONFIG.probability),
    auto_notify: typeof g.auto_notify === 'boolean' ? g.auto_notify : DEFAULT_MOMENTS_CONFIG.auto_notify,
    auto_react_player: typeof g.auto_react_player === 'boolean' ? g.auto_react_player : DEFAULT_MOMENTS_CONFIG.auto_react_player,
    gender_filter: ['all', 'female', 'male'].includes(g.gender_filter) ? g.gender_filter : 'all',
    sync_to_mainline: typeof g.sync_to_mainline === 'boolean' ? g.sync_to_mainline : DEFAULT_MOMENTS_CONFIG.sync_to_mainline,
    sync_prioritize_interacted:
      typeof g.sync_prioritize_interacted === 'boolean'
        ? g.sync_prioritize_interacted
        : DEFAULT_MOMENTS_CONFIG.sync_prioritize_interacted,
    sync_limit: clampInt(g.sync_limit, 3, 10, DEFAULT_MOMENTS_CONFIG.sync_limit),
    sync_depth: clampInt(g.sync_depth, 0, 20, DEFAULT_MOMENTS_CONFIG.sync_depth),
    max_participants: clampInt(g.max_participants, 4, 15, DEFAULT_MOMENTS_CONFIG.max_participants),
    posts_per_refresh: clampInt(g.posts_per_refresh, 1, 6, DEFAULT_MOMENTS_CONFIG.posts_per_refresh),
    sort_by_time: typeof g.sort_by_time === 'boolean' ? g.sort_by_time : DEFAULT_MOMENTS_CONFIG.sort_by_time,
  };
}

export function emptyMomentsStore() {
  return {
    posts: [],
    checkedTickets: [],
    unreadCount: 0,
    latestUnreadAuthor: '',
    notifications: [],
  };
}

/**
 * 修复存量动态及评论缺失/冲突 ID，并规范化通知列表
 * @param {Record<string, any>} store
 */
export function healMomentsStoreIds(store) {
  let mutated = false;
  const seenPostIds = new Set();
  const posts = [];
  for (const rawPost of Array.isArray(store?.posts) ? store.posts : []) {
    if (!rawPost || typeof rawPost !== 'object') { mutated = true; continue; }
    const post = { ...rawPost };
    if (!post.id || typeof post.id !== 'string' || seenPostIds.has(post.id)) {
      post.id = createPrefixedId('mom');
      mutated = true;
    }
    seenPostIds.add(post.id);
    const seenCIds = new Set();
    const nextComments = [];
    for (const rawC of Array.isArray(post.comments) ? post.comments : []) {
      if (!rawC || typeof rawC !== 'object') { mutated = true; continue; }
      const c = { ...rawC };
      if (!c.id || typeof c.id !== 'string' || seenCIds.has(c.id)) {
        c.id = createPrefixedId('mc');
        mutated = true;
      }
      seenCIds.add(c.id);
      nextComments.push(c);
    }
    post.comments = nextComments;
    if (!Array.isArray(post.likes)) { post.likes = []; mutated = true; }
    else post.likes = post.likes.slice();
    if (Array.isArray(post.audience)) {
      const cleanAud = post.audience.filter((k) => typeof k === 'string' && k.trim());
      if (cleanAud.length !== post.audience.length) mutated = true;
      post.audience = cleanAud;
    } else if (post.audience !== undefined && post.audience !== null) {
      post.audience = null;
      mutated = true;
    }
    posts.push(post);
  }
  const notifications = Array.isArray(store?.notifications)
    ? store.notifications.filter((n) => n && typeof n === 'object' && seenPostIds.has(n.postId)).slice(0, 30)
    : [];
  return {
    mutated,
    store: {
      posts,
      checkedTickets: Array.isArray(store?.checkedTickets) ? store.checkedTickets.slice() : [],
      unreadCount: typeof store?.unreadCount === 'number' && store.unreadCount > 0 ? Math.round(store.unreadCount) : 0,
      latestUnreadAuthor: typeof store?.latestUnreadAuthor === 'string' ? store.latestUnreadAuthor : '',
      notifications,
    },
  };
}

export function sanitizeMomentsStore(store) {
  return {
    posts: Array.isArray(store?.posts) ? store.posts.slice(0, 80) : [],
    checkedTickets: Array.isArray(store?.checkedTickets) ? store.checkedTickets.slice(-80) : [],
    unreadCount: typeof store?.unreadCount === 'number' && store.unreadCount > 0 ? Math.round(store.unreadCount) : 0,
    latestUnreadAuthor: typeof store?.latestUnreadAuthor === 'string' ? store.latestUnreadAuthor : '',
    notifications: Array.isArray(store?.notifications) ? store.notifications.slice(0, 30) : [],
  };
}

/**
 * 将 AI 解析出的动态列表转化为带交错时间戳的存储条目
 */
export function buildAiMomentsPostEntries(plan, parsedPosts, baseTime, floorId) {
  const rawList = Array.isArray(parsedPosts) ? parsedPosts : [];
  let fallbackPrev = 0;
  const list = rawList
    .map((it, idx) => {
      const minAgo = resolveFeedMinutesAgo(it.minutesAgo, idx, fallbackPrev);
      fallbackPrev = minAgo;
      return { ...it, _minAgo: minAgo };
    })
    .sort((a, b) => a._minAgo - b._minAgo);

  const baseTs = Date.now();
  let latestAuthor = '';
  const newEntries = list.map((item) => {
    const accOffsetMin = item._minAgo;
    const itemTime = subtractGameTimeMinutes(baseTime, accOffsetMin);
    const likes = Array.isArray(item.likes) ? item.likes : [];
    const comments = (item.comments || []).map((c, ci) => ({
      id: createPrefixedId('mc'),
      author: c.author,
      replyTo: c.replyTo || '',
      text: c.text,
      time: itemTime,
      timestamp: baseTs - accOffsetMin * 60000 + (ci + 1) * 1000,
    }));
    if (!latestAuthor) latestAuthor = item.author;
    return {
      id: createPrefixedId('mom'),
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
    };
  });
  return { newEntries, latestAuthor };
}

export function buildMomentNotification(post, actor, kind, text, time) {
  return {
    id: createPrefixedId('mn'),
    postId: post.id,
    actor,
    kind,
    text,
    postPreview: (post.text || post.imageCaption || post.scene || '一条动态').slice(0, 26),
    time,
    read: false,
  };
}

export function weightedSampleWithoutReplacement(pool, count, weightFn) {
  const left = pool.slice();
  const picked = [];
  while (picked.length < count && left.length > 0) {
    let total = 0;
    const weights = left.map((k) => {
      const w = Math.max(1, Number(weightFn(k)) || 1);
      total += w;
      return w;
    });
    let r = Math.random() * total;
    let idx = left.length - 1;
    for (let i = 0; i < weights.length; i++) {
      r -= weights[i];
      if (r <= 0) { idx = i; break; }
    }
    picked.push(left.splice(idx, 1)[0]);
  }
  return picked;
}

export function pick223Subset(subPool, count, mvuRoles, allLogs, recentPosters, weightOf) {
  const unique = Array.from(new Set(subPool || []));
  if (count <= 0 || unique.length === 0) return [];
  if (unique.length <= count) return unique;

  const chosen = [];
  const chosenSet = new Set();
  const addKey = (k) => {
    if (!k || chosenSet.has(k) || chosen.length >= count) return;
    chosenSet.add(k);
    chosen.push(k);
  };

  const coreQuota = Math.max(1, Math.round((count * 2) / 7));
  const relQuota = Math.max(1, Math.round((count * 2) / 7));

  unique
    .map((k) => {
      const onScene = getMvuRoleEntry(mvuRoles, k)?.['是否在场'] === true ? 1 : 0;
      const logs = allLogs[k];
      const lastTs = Array.isArray(logs) && logs.length > 0 ? Number(logs[logs.length - 1]?.timestamp) || 0 : 0;
      return { k, onScene, lastTs };
    })
    .filter((x) => x.onScene > 0 || x.lastTs > 0)
    .sort((a, b) => (b.onScene - a.onScene) || (b.lastTs - a.lastTs))
    .slice(0, coreQuota)
    .forEach((x) => addKey(x.k));

  weightedSampleWithoutReplacement(unique.filter((k) => !chosenSet.has(k)), relQuota, weightOf).forEach(addKey);

  const afterRel = unique.filter((k) => !chosenSet.has(k));
  const freshPool = shuffleArray(afterRel.filter((k) => !recentPosters.has(k)));
  const stalePool = shuffleArray(afterRel.filter((k) => recentPosters.has(k)));
  [...freshPool, ...stalePool].slice(0, count - chosen.length).forEach(addKey);
  return chosen;
}

export function selectTargetPostParticipants(uniquePool, maxCount, targetPost, weightOf, pw, mentionedFriends = []) {
  const priorityMentions = (Array.isArray(mentionedFriends) ? mentionedFriends : [])
    .filter((k) => k && k !== MOMENTS_PLAYER_TOKEN && uniquePool.includes(k))
    .slice(0, MAX_MOMENT_MENTION_PRIORITY);
  if (uniquePool.length <= maxCount) {
    if (priorityMentions.length === 0) return uniquePool;
    return [...priorityMentions, ...uniquePool.filter((k) => !priorityMentions.includes(k))];
  }
  const chosen = [];
  const chosenSet = new Set();
  const addKey = (k) => {
    if (!k || chosenSet.has(k) || chosen.length >= maxCount || !uniquePool.includes(k)) return;
    chosenSet.add(k);
    chosen.push(k);
  };

  priorityMentions.forEach(addKey);
  const isNpcPost = Boolean(targetPost.author && targetPost.author !== MOMENTS_PLAYER_TOKEN);
  if (isNpcPost) addKey(targetPost.author);
  const comments = Array.isArray(targetPost.comments) ? targetPost.comments : [];
  const lastPlayerC = comments.filter((c) => c && c.author === MOMENTS_PLAYER_TOKEN).slice(-1)[0];
  if (lastPlayerC?.replyTo && lastPlayerC.replyTo !== MOMENTS_PLAYER_TOKEN) addKey(lastPlayerC.replyTo);
  const npcCommenters = [];
  for (let i = comments.length - 1; i >= 0 && npcCommenters.length < 4; i--) {
    const a = comments[i]?.author;
    if (a && a !== MOMENTS_PLAYER_TOKEN && !npcCommenters.includes(a)) npcCommenters.push(a);
  }
  npcCommenters.forEach(addKey);

  const rest = uniquePool.filter((k) => !chosenSet.has(k));
  const needCount = maxCount - chosen.length;
  if (isNpcPost) {
    sampleByRegionBuckets(rest, needCount, getCharRegions(targetPost.author, pw), weightOf, pw).forEach(addKey);
    return chosen;
  }
  const targetRegion = String(targetPost.regionTag || '').trim() || inferRegionFromPlace(targetPost.place);
  if (targetRegion) {
    const localPool = rest.filter((k) => matchesRefreshRegion(k, targetRegion, pw));
    const otherPool = rest.filter((k) => !matchesRefreshRegion(k, targetRegion, pw));
    const localQuota = Math.min(localPool.length, Math.max(1, Math.round(needCount * 0.65)));
    weightedSampleWithoutReplacement(localPool, localQuota, (k) =>
      weightOf(k) * (getRegionFilterMatchLevel(k, targetRegion, pw) >= 2 ? 2.0 : 1.0)
    ).forEach(addKey);
    weightedSampleWithoutReplacement(otherPool, maxCount - chosen.length, (k) =>
      weightOf(k) * (computeRegionAffinity([targetRegion], getCharRegions(k, pw)) >= 1.8 ? 1.6 : 1.0)
    ).forEach(addKey);
    if (chosen.length < maxCount) {
      weightedSampleWithoutReplacement(
        localPool.filter((k) => !chosenSet.has(k)),
        maxCount - chosen.length,
        weightOf
      ).forEach(addKey);
    }
    return chosen;
  }
  weightedSampleWithoutReplacement(rest, needCount, weightOf).forEach(addKey);
  return chosen;
}

export function selectRegionMomentsParticipants(
  uniquePool,
  { maxCount, regionFilter, postsPerRefresh, mvuRoles, allLogs, recentPosters, weightOf, isPosterOk, pw }
) {
  const regionPool = uniquePool.filter((k) => matchesRefreshRegion(k, regionFilter, pw));
  const chosen = [];
  const chosenSet = new Set();
  const addKey = (k) => {
    if (!k || chosenSet.has(k) || chosen.length >= maxCount) return;
    chosenSet.add(k);
    chosen.push(k);
  };
  const regionWeightOf = (k) => weightOf(k) * (getRegionFilterMatchLevel(k, regionFilter, pw) >= 2 ? 2.4 : 1.0);
  const regionPosters = regionPool.filter(isPosterOk);
  const posterQuota = Math.min(maxCount, Math.max(postsPerRefresh + 2, Math.ceil(maxCount * 0.65)));
  if (regionPosters.length > 0) {
    pick223Subset(regionPosters, Math.min(regionPosters.length, posterQuota), mvuRoles, allLogs, recentPosters, regionWeightOf)
      .forEach(addKey);
  }
  const needExtraPosters = Math.max(0, Math.min(postsPerRefresh, maxCount) - chosen.filter(isPosterOk).length);
  if (needExtraPosters > 0) {
    const anchors = regionPool.length > 0 ? regionPool : chosen;
    weightedSampleWithoutReplacement(
      uniquePool.filter((k) => !chosenSet.has(k) && isPosterOk(k)),
      needExtraPosters,
      (k) => weightOf(k) * computeMaxRegionAffinity(anchors, k, pw)
    ).forEach(addKey);
  }
  const leftInRegion = regionPool.filter((k) => !chosenSet.has(k));
  if (leftInRegion.length > 0 && chosen.length < maxCount) {
    pick223Subset(leftInRegion, maxCount - chosen.length, mvuRoles, allLogs, recentPosters, regionWeightOf).forEach(addKey);
  }
  if (chosen.length < maxCount) {
    const anchors = chosen.length > 0 ? chosen : regionPool;
    weightedSampleWithoutReplacement(
      uniquePool.filter((k) => !chosenSet.has(k)),
      maxCount - chosen.length,
      (k) => weightOf(k) * computeMaxRegionAffinity(anchors, k, pw)
    ).forEach(addKey);
  }
  return chosen;
}
