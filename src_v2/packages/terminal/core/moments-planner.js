/**
 * @file moments-planner.js
 * @description 好友动态可见好友池、2:2:3 透明选人机制、相对时间格式化、Ticket 指纹门禁与正文单一摘要构造
 */

import { FEIXUN_DB } from '../data/feixun-db.js';
import {
  ALL_REGIONS_TAG,
  getCharRegions,
  getRegionFilterMatchLevel,
  matchesRefreshRegion,
  computeRegionAffinity,
  computeMaxRegionAffinity,
  sampleByRegionBuckets,
  inferRegionFromPlace,
} from '../data/char-regions.js';
import { getPlayerName, apiGetVariables, apiGetLastMessageId } from './host-env.js';
import { getFeixunLogs } from './storage-config.js';
import {
  getCurrentGameTime,
  getCurrentPlotWeight,
  getKnownCharSet,
  getRoverStatus,
  getDisplayName,
  fxParseGameTime,
  fxFormatShortGameTime,
  fxWashEmojiTags,
} from './time-quote.js';
import { matchesGenderFilter } from './proactive-candidates.js';
import {
  MOMENTS_PLAYER_TOKEN,
  getMomentsConfig,
  getMomentsStore,
} from './moments-store.js';

export function resolveMomentActorName(authorKey) {
  if (!authorKey || authorKey === MOMENTS_PLAYER_TOKEN) return getPlayerName() || '漂泊者';
  return getDisplayName(authorKey);
}

/**
 * 相对游戏时间格式化（刚刚 / X分钟前 / 今天 HH:MM / 昨天 HH:MM / M月D日 HH:MM）
 */
export function formatRelativeMomentTime(timeStr, nowParsed = null) {
  const parsed = fxParseGameTime(timeStr);
  if (!parsed) return timeStr || '';
  const now = nowParsed || fxParseGameTime(getCurrentGameTime());
  if (!now) return fxFormatShortGameTime(parsed, null) || timeStr;
  const toUtcMin = (p) =>
    Math.floor(Date.UTC(2000 + (p.year % 400), p.month - 1, p.day, p.hour, p.minute) / 60000);
  const diffMin = (now.year - parsed.year) * 525600 + (toUtcMin(now) - toUtcMin(parsed));
  const hhmm = `${String(parsed.hour).padStart(2, '0')}:${String(parsed.minute).padStart(2, '0')}`;
  if (diffMin >= -2 && diffMin < 2) return '刚刚';
  if (diffMin >= 2 && diffMin < 60) return `${diffMin}分钟前`;
  if (now.year === parsed.year && now.month === parsed.month && now.day === parsed.day) {
    return `今天 ${hhmm}`;
  }
  const nowDay = Math.floor(Date.UTC(2000 + (now.year % 400), now.month - 1, now.day) / 86400000);
  const pDay = Math.floor(Date.UTC(2000 + (parsed.year % 400), parsed.month - 1, parsed.day) / 86400000);
  if (now.year === parsed.year && nowDay - pDay === 1) return `昨天 ${hhmm}`;
  return fxFormatShortGameTime(parsed, now) || `${parsed.month}月${parsed.day}日 ${hhmm}`;
}

/**
 * 获取当前解锁的好友动态角色池：
 * - 非漂泊者模式：严格要求 stat_data.角色[k].联系方式 === true ∪ 强行解锁 ∪ 自建角色
 * - 漂泊者模式：跟随飞讯联系人列表解锁规则（剧情权重 / 联系方式 / 强行解锁 / 自建 / 已知角色）
 */
export function getUnlockedMomentFriends(opts = {}) {
  const genderFilter = opts.genderFilter || 'all';
  const mvuStat = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data || {};
  const mvuRoles = mvuStat['角色'] || {};
  const isRoverPlayer = mvuStat['玩家']?.['是否是漂泊者'] !== false;
  const plotWeight = getCurrentPlotWeight();
  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  const forcedUnlocks = Array.isArray(chatVars.fx_forced_unlocks) ? chatVars.fx_forced_unlocks : [];
  const knownSet = getKnownCharSet();
  const roverStatus = getRoverStatus();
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
    const contactVal = mvuRoles[key]?.['联系方式'];
    const isCustom = customKeys.has(key);
    const isUnlocked = isRoverPlayer
      ? plotWeight > (data.plotWeight || 0) ||
        contactVal === true ||
        forcedUnlocks.includes(key) ||
        isCustom ||
        knownSet.has(key)
      : contactVal === true || forcedUnlocks.includes(key) || isCustom;
    if (!isUnlocked) return;
    if (genderFilter !== 'all' && !matchesGenderFilter(key, genderFilter, mvuRoles)) return;
    unlocked.push(key);
  });

  unlocked.sort((a, b) => {
    const aRole = mvuRoles[a];
    const bRole = mvuRoles[b];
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
  const mvuRoles = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data?.['角色'] || {};
  return list.filter((k) => matchesGenderFilter(k, filter, mvuRoles));
}

function weightedSampleWithoutReplacement(pool, count, weightFn) {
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

function shuffleCopy(arr) {
  const out = arr.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

function pick223Subset(subPool, count, mvuRoles, allLogs, recentPosters, weightOf) {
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

  const coreCandidates = unique
    .map((k) => {
      const onScene = mvuRoles[k]?.['是否在场'] === true ? 1 : 0;
      const logs = allLogs[k];
      const lastTs = Array.isArray(logs) && logs.length > 0 ? Number(logs[logs.length - 1]?.timestamp) || 0 : 0;
      return { k, onScene, lastTs };
    })
    .filter((x) => x.onScene > 0 || x.lastTs > 0)
    .sort((a, b) => (b.onScene - a.onScene) || (b.lastTs - a.lastTs));
  coreCandidates.slice(0, coreQuota).forEach((x) => addKey(x.k));

  const afterCore = unique.filter((k) => !chosenSet.has(k));
  weightedSampleWithoutReplacement(afterCore, relQuota, weightOf).forEach(addKey);

  const afterRel = unique.filter((k) => !chosenSet.has(k));
  const freshPool = shuffleCopy(afterRel.filter((k) => !recentPosters.has(k)));
  const stalePool = shuffleCopy(afterRel.filter((k) => recentPosters.has(k)));
  [...freshPool, ...stalePool].slice(0, count - chosen.length).forEach(addKey);

  return chosen;
}

/** 2:2:3 + 有序地区分桶选人（单帖回复第一标签优先；指定地区不足自动补齐；完全随机按锚点分桶配圈） */
export function selectMomentsParticipants(
  pool,
  { maxCount = 8, targetPost = null, recentPosts = [], genderFilter = 'all', postsPerRefresh = 3, regionFilter = 'random' } = {}
) {
  const uniquePool = Array.from(new Set(pool || []));
  if (uniquePool.length === 0) return [];

  const pw = getCurrentPlotWeight();
  const mvuRoles = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data?.['角色'] || {};
  const recentPosters = new Set(
    (recentPosts || []).slice(0, 5).map((p) => p?.author).filter((a) => a && a !== MOMENTS_PLAYER_TOKEN)
  );
  const weightOf = (k) => {
    const fav = Number(mvuRoles[k]?.['对主角关系']?.['好感度']) || 0;
    const base = 20 + Math.max(0, fav);
    return recentPosters.has(k) ? base * 0.25 : base;
  };
  const isPosterOk = (k) => genderFilter === 'all' || matchesGenderFilter(k, genderFilter, mvuRoles);

  if (targetPost) {
    if (uniquePool.length <= maxCount) return uniquePool;
    const chosen = [];
    const chosenSet = new Set();
    const addKey = (k) => {
      if (!k || chosenSet.has(k) || chosen.length >= maxCount || !uniquePool.includes(k)) return;
      chosenSet.add(k);
      chosen.push(k);
    };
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
        const leftLocal = localPool.filter((k) => !chosenSet.has(k));
        weightedSampleWithoutReplacement(leftLocal, maxCount - chosen.length, weightOf).forEach(addKey);
      }
      return chosen;
    }
    weightedSampleWithoutReplacement(rest, needCount, weightOf).forEach(addKey);
    return chosen;
  }

  const allLogs = getFeixunLogs();
  const hasRegion = Boolean(regionFilter && regionFilter !== 'random');

  if (hasRegion) {
    const regionPool = uniquePool.filter((k) => matchesRefreshRegion(k, regionFilter, pw));
    const chosen = [];
    const chosenSet = new Set();
    const addKey = (k) => {
      if (!k || chosenSet.has(k) || chosen.length >= maxCount) return;
      chosenSet.add(k);
      chosen.push(k);
    };
    const regionWeightOf = (k) => {
      const lvl = getRegionFilterMatchLevel(k, regionFilter, pw);
      return weightOf(k) * (lvl >= 2 ? 2.4 : 1.0);
    };
    const regionPosters = regionPool.filter(isPosterOk);
    const posterQuota = Math.min(maxCount, Math.max(postsPerRefresh + 2, Math.ceil(maxCount * 0.65)));
    if (regionPosters.length > 0) {
      pick223Subset(regionPosters, Math.min(regionPosters.length, posterQuota), mvuRoles, allLogs, recentPosters, regionWeightOf)
        .forEach(addKey);
    }
    const needExtraPosters = Math.max(0, Math.min(postsPerRefresh, maxCount) - chosen.filter(isPosterOk).length);
    if (needExtraPosters > 0) {
      const otherPosters = uniquePool.filter((k) => !chosenSet.has(k) && isPosterOk(k));
      const anchors = regionPool.length > 0 ? regionPool : chosen;
      weightedSampleWithoutReplacement(otherPosters, needExtraPosters, (k) =>
        weightOf(k) * computeMaxRegionAffinity(anchors, k, pw)
      ).forEach(addKey);
    }
    const leftInRegion = regionPool.filter((k) => !chosenSet.has(k));
    if (leftInRegion.length > 0 && chosen.length < maxCount) {
      pick223Subset(leftInRegion, maxCount - chosen.length, mvuRoles, allLogs, recentPosters, regionWeightOf)
        .forEach(addKey);
    }
    if (chosen.length < maxCount) {
      const restAll = uniquePool.filter((k) => !chosenSet.has(k));
      const anchors = chosen.length > 0 ? chosen : regionPool;
      weightedSampleWithoutReplacement(restAll, maxCount - chosen.length, (k) =>
        weightOf(k) * computeMaxRegionAffinity(anchors, k, pw)
      ).forEach(addKey);
    }
    return chosen;
  }

  if (uniquePool.length <= maxCount) return uniquePool;
  const eligiblePosters = uniquePool.filter(isPosterOk);
  const anchorSource = eligiblePosters.length > 0 ? eligiblePosters : uniquePool;
  const anchorQuota = Math.min(
    anchorSource.length,
    Math.max(postsPerRefresh, Math.min(postsPerRefresh + 1, Math.ceil(maxCount * 0.45))),
    maxCount
  );
  const anchors = pick223Subset(anchorSource, anchorQuota, mvuRoles, allLogs, recentPosters, weightOf);
  const picked = anchors.slice();
  const pickedSet = new Set(picked);
  const needCompanions = maxCount - picked.length;
  if (needCompanions > 0 && anchors.length > 0) {
    const basePer = Math.floor(needCompanions / anchors.length);
    let extra = needCompanions % anchors.length;
    for (const ak of anchors) {
      const q = basePer + (extra > 0 ? 1 : 0);
      if (extra > 0) extra--;
      if (q <= 0 || picked.length >= maxCount) continue;
      const avail = uniquePool.filter((k) => !pickedSet.has(k));
      sampleByRegionBuckets(avail, q, getCharRegions(ak, pw), weightOf, pw).forEach((k) => {
        if (!pickedSet.has(k) && picked.length < maxCount) {
          pickedSet.add(k);
          picked.push(k);
        }
      });
    }
  }
  if (picked.length < maxCount) {
    const avail = uniquePool.filter((k) => !pickedSet.has(k));
    weightedSampleWithoutReplacement(avail, maxCount - picked.length, weightOf).forEach((k) => {
      if (!pickedSet.has(k)) { pickedSet.add(k); picked.push(k); }
    });
  }
  return picked;
}

export function buildParticipantRelationSummary(participants = []) {
  const mvuRoles = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data?.['角色'] || {};
  const pw = getCurrentPlotWeight();
  const list = [];
  for (const key of participants) {
    const entry = { 姓名: key };
    const tags = getCharRegions(key, pw);
    if (tags.length > 0 && !tags.includes(ALL_REGIONS_TAG)) {
      entry['主归属'] = tags[0];
      if (tags.length > 1) entry['其他关联'] = tags.slice(1);
    }
    const r = mvuRoles[key];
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
  const mvuStat = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data || {};
  const world = mvuStat['世界'] || {};
  const roles = mvuStat['角色'] || {};
  const plot = mvuStat['剧情'] || {};
  const place = String(world['当前地点'] || world['地点'] || '').trim();
  const weather = String(world['当前天气'] || world['天气'] || '').trim();
  const time = getCurrentGameTime();
  const floorId = Math.max(0, apiGetLastMessageId());
  const together = friends.filter((k) => roles[k]?.['是否在场'] === true);
  const eventsRaw = plot['事件'];
  const events = Array.isArray(eventsRaw)
    ? eventsRaw.filter((x) => typeof x === 'string' && x.trim()).slice(-6)
    : eventsRaw && typeof eventsRaw === 'object'
      ? Object.values(eventsRaw).filter((x) => typeof x === 'string' && x.trim()).slice(-6)
      : [];
  return { floorId, time, place, weather, together, events };
}

function hashTicketStr(str) {
  let h1 = 2166136261;
  let h2 = 2246822507;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 16777619);
    h2 = Math.imul(h2 ^ c, 3266489909);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

function hasPlayerInteractedPost(post) {
  if (!post) return false;
  if (Array.isArray(post.likes) && post.likes.includes(MOMENTS_PLAYER_TOKEN)) return true;
  return Array.isArray(post.comments) && post.comments.some((c) => c && c.author === MOMENTS_PLAYER_TOKEN);
}

export function getMainlineSyncedPosts() {
  const cfg = getMomentsConfig();
  if (cfg.sync_to_mainline === false) return [];
  const eligible = (getMomentsStore().posts || []).filter((p) => p && !p.excludeFromMainline);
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

  let audience = friends;
  if (targetPost) {
    const snap = Array.isArray(targetPost.audience) && targetPost.audience.length > 0 ? targetPost.audience : friends;
    audience = friends.filter((k) => snap.includes(k));
    if (targetPost.author && targetPost.author !== MOMENTS_PLAYER_TOKEN && FEIXUN_DB.characters[targetPost.author] && !audience.includes(targetPost.author)) {
      audience = [targetPost.author, ...audience];
    }
  }
  const eligiblePostAuthors = filterMomentPostAuthors(audience, cfg.gender_filter);
  const lastPlayerComment = targetPost ? (targetPost.comments || []).filter((c) => c && c.author === MOMENTS_PLAYER_TOKEN).slice(-1)[0] : null;
  const playerLiked = targetPost ? (targetPost.likes || []).includes(MOMENTS_PLAYER_TOKEN) : false;
  const normRegion = targetPostId ? 'random' : regionFilter || 'random';
  const ticketPayload = JSON.stringify([
    worldCtx.floorId, worldCtx.time, worldCtx.place, worldCtx.weather,
    targetPostId || 'FEED', targetPostId ? 'all' : cfg.gender_filter, normRegion,
    audience.slice(0, 24), worldCtx.together,
    lastPlayerComment?.id || '', targetPost ? (targetPost.comments || []).length : 0,
    targetPost ? (targetPost.likes || []).length : 0, playerLiked ? 1 : 0,
  ]);
  const ticket = hashTicketStr(ticketPayload);
  return {
    targetPostId: targetPost ? targetPost.id : null,
    targetPost, friends, audience, eligiblePostAuthors, worldCtx, ticket,
    checked: store.checkedTickets.includes(ticket),
    posts: store.posts,
    syncedPostIds: getMainlineSyncedPostIds(),
    regionFilter: normRegion,
  };
}

export function buildMomentsMainlineDigest() {
  try {
    const posts = getMainlineSyncedPosts().reverse();
    if (posts.length === 0) return '';
    const playerName = getPlayerName() || '漂泊者';
    const lines = [
      '【近期飞讯好友动态】',
      '（动态仅在可见好友间传播，角色是否刷到与实际知情范围仍以剧情和有限视角为准）',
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
      const obj = {
        时间: p.time || '',
        发布人: author,
        动态: fxWashEmojiTags(p.text || ''),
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
