/**
 * @file moments-planner.js
 * @description 好友动态可见好友池、2:2:3 透明选人机制、相对时间格式化、Ticket 指纹门禁与正文单一摘要构造
 */

import { FEIXUN_DB } from '../data/feixun-db.js';
import {
  ALL_REGIONS_TAG,
  getCharRegions,
  sampleByRegionBuckets,
} from '../data/char-regions.js';
import { getPlayerName, apiGetVariables, apiGetLastMessageId } from './host-env.js';
import { getFeixunLogs } from './storage-config.js';
import {
  getCurrentGameTime,
  getCurrentWorldPlace,
  getCurrentPlotWeight,
  getRoverStatus,
  getDisplayName,
  fxWashEmojiTags,
} from './time-quote.js';
import { isCharContactUnlocked } from './contact-unlock.js';
import { matchesGenderFilter } from './proactive-candidates.js';
import { getOrderedMomentsPosts } from './feed-time-pager.js';
import { readMvuSnapshot } from './services/mvu-bridge.js';
import { getMvuRoleEntry } from './mvu-role-resolver.js';
import { parseSolarisTime, formatSolarisShortTime } from './services/time-kit.js';
import { fnv1aHex } from './services/text-id-kit.js';
import {
  MOMENTS_PLAYER_TOKEN,
  getMomentsConfig,
  getMomentsStore,
} from './moments-store.js';
import {
  weightedSampleWithoutReplacement,
  pick223Subset,
  extractMomentCommentMentions,
  selectTargetPostParticipants,
  selectRegionMomentsParticipants,
} from './moments-helpers.js';

/** 2:2:3 + 有序地区分桶选人（单帖回复第一标签优先；指定地区不足自动补齐；完全随机按锚点分桶配圈） */
export function selectMomentsParticipants(
  pool,
  {
    maxCount = 8,
    targetPost = null,
    recentPosts = [],
    genderFilter = 'all',
    postsPerRefresh = 3,
    regionFilter = 'random',
    mentionedFriends = null,
  } = {}
) {
  const uniquePool = Array.from(new Set(pool || []));
  if (uniquePool.length === 0) return [];

  const pw = getCurrentPlotWeight();
  const statData = readMvuSnapshot().statData;
  const mvuRoles = statData?.['角色'] || {};
  const recentPosters = new Set(
    (recentPosts || []).slice(0, 5).map((p) => p?.author).filter((a) => a && a !== MOMENTS_PLAYER_TOKEN)
  );
  const weightOf = (k) => {
    const fav = Number(getMvuRoleEntry(mvuRoles, k, statData)?.['对主角关系']?.['好感度']) || 0;
    const base = 20 + Math.max(0, fav);
    return recentPosters.has(k) ? base * 0.25 : base;
  };
  const isPosterOk = (k) => genderFilter === 'all' || matchesGenderFilter(k, genderFilter, mvuRoles);

  if (targetPost) {
    const allowedPool = resolveMomentPostAudience(targetPost, uniquePool);
    if (allowedPool.length === 0) return [];
    const lastPlayerC = Array.isArray(targetPost.comments)
      ? targetPost.comments.filter((c) => c && c.author === MOMENTS_PLAYER_TOKEN).slice(-1)[0]
      : null;
    const resolvedMentions = Array.isArray(mentionedFriends)
      ? mentionedFriends.filter((k) => allowedPool.includes(k))
      : extractMomentCommentMentions(lastPlayerC?.text, allowedPool, getDisplayName);
    const postReminds = Array.isArray(targetPost.remindFriends)
      ? targetPost.remindFriends.filter((k) => allowedPool.includes(k))
      : [];
    const priorityList = [...resolvedMentions, ...postReminds.filter((k) => !resolvedMentions.includes(k))];
    return selectTargetPostParticipants(allowedPool, maxCount, targetPost, weightOf, pw, priorityList);
  }

  const allLogs = getFeixunLogs();
  if (regionFilter && regionFilter !== 'random') {
    return selectRegionMomentsParticipants(uniquePool, {
      maxCount, regionFilter, postsPerRefresh, mvuRoles, allLogs, recentPosters, weightOf, isPosterOk, pw,
    });
  }

  if (uniquePool.length <= maxCount) return uniquePool;
  const eligiblePosters = uniquePool.filter(isPosterOk);
  const anchorSource = eligiblePosters.length > 0 ? eligiblePosters : uniquePool;
  const anchorQuota = Math.min(
    anchorSource.length,
    Math.max(postsPerRefresh, Math.min(postsPerRefresh + 1, Math.ceil(maxCount * 0.45))),
    maxCount
  );
  const picked = pick223Subset(anchorSource, anchorQuota, mvuRoles, allLogs, recentPosters, weightOf);
  const pickedSet = new Set(picked);
  const needCompanions = maxCount - picked.length;
  if (needCompanions > 0 && picked.length > 0) {
    const basePer = Math.floor(needCompanions / picked.length);
    let extra = needCompanions % picked.length;
    for (const ak of picked.slice()) {
      const q = basePer + (extra > 0 ? 1 : 0);
      if (extra > 0) extra--;
      if (q <= 0 || picked.length >= maxCount) continue;
      sampleByRegionBuckets(uniquePool.filter((k) => !pickedSet.has(k)), q, getCharRegions(ak, pw), weightOf, pw)
        .forEach((k) => {
          if (!pickedSet.has(k) && picked.length < maxCount) { pickedSet.add(k); picked.push(k); }
        });
    }
  }
  if (picked.length < maxCount) {
    weightedSampleWithoutReplacement(uniquePool.filter((k) => !pickedSet.has(k)), maxCount - picked.length, weightOf)
      .forEach((k) => { if (!pickedSet.has(k)) { pickedSet.add(k); picked.push(k); } });
  }
  return picked;
}

export function resolveMomentActorName(authorKey) {
  if (!authorKey || authorKey === MOMENTS_PLAYER_TOKEN) return getPlayerName() || '漂泊者';
  return getDisplayName(authorKey);
}

/**
 * 相对游戏时间格式化（刚刚 / X分钟前 / 今天 HH:MM / 昨天 HH:MM / M月D日 HH:MM）
 */
export function formatRelativeMomentTime(timeStr, nowParsed = null) {
  const parsed = parseSolarisTime(timeStr);
  if (!parsed) return timeStr || '';
  const now = nowParsed || parseSolarisTime(getCurrentGameTime());
  if (!now) return formatSolarisShortTime(parsed, null) || timeStr;
  const diffMin = now.totalMinutes - parsed.totalMinutes;
  const hhmm = parsed.hhmm || `${String(parsed.hour).padStart(2, '0')}:${String(parsed.minute).padStart(2, '0')}`;
  if (diffMin >= -2 && diffMin < 2) return '刚刚';
  if (diffMin >= 2 && diffMin < 60) return `${diffMin}分钟前`;
  if (now.totalDays === parsed.totalDays) return `今天 ${hhmm}`;
  if (now.totalDays - parsed.totalDays === 1) return `昨天 ${hhmm}`;
  return formatSolarisShortTime(parsed, now) || `${parsed.month}月${parsed.day}日 ${hhmm}`;
}

/**
 * 获取当前解锁的好友动态角色池：
 * - 非漂泊者模式：严格要求 stat_data.角色[k].联系方式 === true ∪ 强行解锁 ∪ 自建角色
 * - 漂泊者模式：跟随飞讯联系人列表解锁规则（剧情权重 / 联系方式 / 强行解锁 / 自建 / 已知角色）
 */
export function getUnlockedMomentFriends(opts = {}) {
  const genderFilter = opts.genderFilter || 'all';
  const mvuStat = readMvuSnapshot().statData || {};
  const mvuRoles = mvuStat['角色'] || {};
  const isRoverPlayer = mvuStat['玩家']?.['是否是漂泊者'] !== false;
  const plotWeight = getCurrentPlotWeight();
  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  const forcedUnlocks = Array.isArray(chatVars.fx_forced_unlocks) ? chatVars.fx_forced_unlocks : [];
  const roverStatus = getRoverStatus();
  const allLogs = getFeixunLogs() || {};
  const gCustom = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};
  const cCustom = chatVars.fx_custom_chars || {};
  const customKeys = new Set(Object.keys({ ...gCustom, ...cCustom }));

  const unlocked = [];
  Object.entries(FEIXUN_DB.characters).forEach(([key, data]) => {
    if (key === '漂泊者（男）' || key === '漂泊者（女）') {
      let ok = false;
      if (roverStatus?.['是否存在']) {
        if (roverStatus['性别'] === '男' && key === '漂泊者（男）') ok = true;
        if (roverStatus['性别'] === '女' && key === '漂泊者（女）') ok = true;
      }
      if (!ok) return;
    }
    const isUnlocked = isCharContactUnlocked(key, {
      data, mvuRoles, isRoverPlayer, plotWeight, forcedUnlocks, customKeys, allLogs, statData: mvuStat,
    });
    if (!isUnlocked) return;
    if (genderFilter !== 'all' && !matchesGenderFilter(key, genderFilter, mvuRoles)) return;
    unlocked.push(key);
  });

  unlocked.sort((a, b) => {
    const aRole = getMvuRoleEntry(mvuRoles, a, mvuStat);
    const bRole = getMvuRoleEntry(mvuRoles, b, mvuStat);
    const aReal = aRole ? 1 : 0;
    const bReal = bRole ? 1 : 0;
    if (aReal !== bReal) return bReal - aReal;
    const aFav = Number(aRole?.['对主角关系']?.['好感度']) || 0;
    const bFav = Number(bRole?.['对主角关系']?.['好感度']) || 0;
    if (aFav !== bFav) return bFav - aFav;
    return a.localeCompare(b, 'zh-Hans-CN');
  });
  return unlocked;
}

export function filterMomentPostAuthors(pool = [], genderFilter = null) {
  const filter = genderFilter || getMomentsConfig().gender_filter || 'all';
  const list = Array.isArray(pool) ? pool : [];
  if (filter === 'all') return list.slice();
  const mvuRoles = readMvuSnapshot().statData?.['角色'] || {};
  return list.filter((k) => matchesGenderFilter(k, filter, mvuRoles));
}

export function buildParticipantRelationSummary(participants = []) {
  const statData = readMvuSnapshot().statData;
  const mvuRoles = statData?.['角色'] || {};
  const pw = getCurrentPlotWeight();
  const list = [];
  for (const key of participants) {
    const entry = { 姓名: key };
    const tags = getCharRegions(key, pw);
    if (tags.length > 0 && !tags.includes(ALL_REGIONS_TAG)) {
      entry['主归属'] = tags[0];
      if (tags.length > 1) entry['其他关联'] = tags.slice(1);
    }
    const r = getMvuRoleEntry(mvuRoles, key, statData);
    if (r && typeof r === 'object') {
      const rel = r['对主角关系'] || {};
      if (rel['好感度'] !== undefined) entry['好感'] = rel['好感度'];
      if (rel['信任度'] !== undefined) entry['信任'] = rel['信任度'];
      if (rel['亲密度'] !== undefined) entry['亲密'] = rel['亲密度'];
      if (rel['态度'] || r['对主角的态度']) entry['态度'] = String(rel['态度'] || r['对主角的态度']).slice(0, 40);
      if (r['是否在场'] === true) entry['状态'] = '此刻在主角身旁';
    }
    if (Object.keys(entry).length > 1) list.push(entry);
  }
  return list;
}

export function getMomentsWorldContext(friends = []) {
  const mvuStat = readMvuSnapshot().statData || {};
  const world = mvuStat['世界'] || {};
  const roles = mvuStat['角色'] || {};
  const plot = mvuStat['剧情'] || {};
  const place = getCurrentWorldPlace();
  const weather = String(world['天气'] || world['当前天气'] || '').trim();
  const time = getCurrentGameTime();
  const floorId = Math.max(0, apiGetLastMessageId());
  const together = friends.filter((k) => getMvuRoleEntry(roles, k, mvuStat)?.['是否在场'] === true);
  const eventsRaw = plot['事件'];
  const events = Array.isArray(eventsRaw)
    ? eventsRaw.filter((x) => typeof x === 'string' && x.trim()).slice(-6)
    : eventsRaw && typeof eventsRaw === 'object'
      ? Object.values(eventsRaw).filter((x) => typeof x === 'string' && x.trim()).slice(-6)
      : [];
  return { floorId, time, place, weather, together, events };
}

function hasPlayerInteractedPost(post) {
  if (!post) return false;
  if (Array.isArray(post.likes) && post.likes.includes(MOMENTS_PLAYER_TOKEN)) return true;
  return Array.isArray(post.comments) && post.comments.some((c) => c && c.author === MOMENTS_PLAYER_TOKEN);
}

/**
 * 解析单条动态的实际可见好友池：
 * - 旧数据未设名单（audience == null）：默认回退当前已解锁好友池；
 * - 显式数组（含空数组 []）：严格按数组过滤，[] 明确返回 []（无人可见，绝不回退全部好友）。
 */
export function resolveMomentPostAudience(post, unlockedFriends = null) {
  const friends = Array.isArray(unlockedFriends) ? unlockedFriends : getUnlockedMomentFriends();
  if (!post || typeof post !== 'object') return friends.slice();
  if (!Array.isArray(post.audience)) {
    const out = friends.slice();
    if (post.author && post.author !== MOMENTS_PLAYER_TOKEN && FEIXUN_DB.characters[post.author] && !out.includes(post.author)) {
      out.unshift(post.author);
    }
    return out;
  }
  if (post.audience.length === 0) return [];
  const snap = post.audience;
  const out = friends.filter((k) => snap.includes(k));
  if (
    post.author &&
    post.author !== MOMENTS_PLAYER_TOKEN &&
    FEIXUN_DB.characters[post.author] &&
    snap.includes(post.author) &&
    !out.includes(post.author)
  ) {
    out.unshift(post.author);
  }
  return out;
}

export function isRestrictedMomentPost(post, unlockedFriends = null) {
  if (!post || !Array.isArray(post.audience)) return false;
  if (post.customAcl) return true;
  const friends = Array.isArray(unlockedFriends) ? unlockedFriends : getUnlockedMomentFriends();
  const vis = resolveMomentPostAudience(post, friends);
  return vis.length === 0 || friends.some((k) => !vis.includes(k));
}

export function getMainlineSyncedPosts() {
  const cfg = getMomentsConfig();
  if (cfg.sync_to_mainline === false) return [];
  const friends = getUnlockedMomentFriends();
  const eligible = getOrderedMomentsPosts(getMomentsStore().posts || []).filter((p) => {
    if (!p || p.excludeFromMainline) return false;
    if (Array.isArray(p.audience) && resolveMomentPostAudience(p, friends).length === 0) return false;
    return true;
  });
  if (!cfg.sync_prioritize_interacted) return eligible.slice(0, cfg.sync_limit);
  const pickedIds = new Set(
    [...eligible.filter(hasPlayerInteractedPost), ...eligible.filter((p) => !hasPlayerInteractedPost(p))]
      .slice(0, cfg.sync_limit)
      .map((p) => p.id)
  );
  return eligible.filter((p) => pickedIds.has(p.id));
}

export function getMainlineSyncedPostIds() {
  return new Set(getMainlineSyncedPosts().map((p) => p.id));
}

export function buildMomentsPlan(targetPostId = null, { regionFilter = 'random' } = {}) {
  const store = getMomentsStore();
  const cfg = getMomentsConfig();
  const friends = getUnlockedMomentFriends();
  const worldCtx = getMomentsWorldContext(friends);
  const targetPost = targetPostId ? store.posts.find((p) => p && p.id === targetPostId) || null : null;

  const audience = targetPost ? resolveMomentPostAudience(targetPost, friends) : friends;
  const lastPlayerComment = targetPost ? (targetPost.comments || []).filter((c) => c && c.author === MOMENTS_PLAYER_TOKEN).slice(-1)[0] : null;
  const mentionedFriends = targetPost && lastPlayerComment
    ? extractMomentCommentMentions(lastPlayerComment.text, audience, getDisplayName)
    : [];

  const eligiblePostAuthors = filterMomentPostAuthors(audience, cfg.gender_filter);
  const remindFriends = targetPost && Array.isArray(targetPost.remindFriends)
    ? targetPost.remindFriends.filter((k) => audience.includes(k)).slice(0, 3)
    : [];
  const playerLiked = targetPost ? (targetPost.likes || []).includes(MOMENTS_PLAYER_TOKEN) : false;
  const normRegion = targetPostId ? 'random' : regionFilter || 'random';
  const ticketPayload = JSON.stringify([
    worldCtx.floorId, worldCtx.time, worldCtx.place, worldCtx.weather,
    targetPostId || 'FEED', targetPostId ? 'all' : cfg.gender_filter, normRegion,
    audience.slice(0, 24), worldCtx.together,
    lastPlayerComment?.id || '', mentionedFriends, remindFriends, targetPost ? (targetPost.comments || []).length : 0,
    targetPost ? (targetPost.likes || []).length : 0, playerLiked ? 1 : 0,
  ]);
  const ticket = `${fnv1aHex(ticketPayload)}${fnv1aHex(`#${ticketPayload}`)}`;
  return {
    targetPostId: targetPost ? targetPost.id : null,
    targetPost, friends, audience, mentionedFriends, remindFriends, eligiblePostAuthors, worldCtx, ticket,
    checked: store.checkedTickets.includes(ticket),
    posts: getOrderedMomentsPosts(store.posts),
    syncedPostIds: getMainlineSyncedPostIds(),
    regionFilter: normRegion,
  };
}

export function buildMomentsMainlineDigest() {
  try {
    const posts = getMainlineSyncedPosts().reverse();
    if (posts.length === 0) return '';
    const friends = getUnlockedMomentFriends();
    const playerName = getPlayerName() || '漂泊者';
    const lines = [
      '【近期飞讯好友动态】',
      '（动态仅在可见好友间传播；凡标有「仅可见好友」的受限动态，未列在名单内的角色对此完全不知情，严禁在言行中透露或暗示）',
    ];
    posts.forEach((p) => {
      const author = p.author === MOMENTS_PLAYER_TOKEN ? playerName : getDisplayName(p.author);
      const likes = (p.likes || []).map((k) => resolveMomentActorName(k));
      const comments = (p.comments || []).slice(-4).map((c) => ({
        署名: resolveMomentActorName(c.author),
        ...(c.replyTo ? { 回复: resolveMomentActorName(c.replyTo) } : {}),
        内容: fxWashEmojiTags(c.text),
      }));
      const photoNote = p.imageId
        ? p.imageCaption ? `玩家照片：${p.imageCaption}` : '玩家本机照片'
        : p.scene || '';
      const restricted = isRestrictedMomentPost(p, friends);
      const visNames = restricted ? resolveMomentPostAudience(p, friends).map((k) => resolveMomentActorName(k)) : [];
      const obj = {
        时间: p.time || '',
        发布人: author,
        动态: fxWashEmojiTags(p.text || ''),
        ...(restricted ? { 仅可见好友: visNames } : {}),
        ...(p.place ? { 地点: p.place } : {}),
        ...(photoNote ? { 配图: photoNote } : {}),
        ...(likes.length ? { 点赞: likes } : {}),
        ...(comments.length ? { 评论: comments } : {}),
      };
      lines.push(JSON.stringify(obj));
    });
    return lines.join('\n');
  } catch {
    return '';
  }
}
