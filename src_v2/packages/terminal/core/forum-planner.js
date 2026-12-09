/**
 * @file forum-planner.js
 * @description 索拉论坛地区好友 ≥3 解锁门禁、随机参考角色与真实世界书关键词抽样、Ticket 防重刷与正文摘要构造
 */

import { FEIXUN_DB } from '../data/feixun-db.js';
import {
  ALL_REGIONS_TAG,
  getCharRegions,
  getRegionParent,
} from '../data/char-regions.js';
import {
  FORUM_UNLOCK_MIN_FRIENDS,
  FORUM_CHANNELS,
  FORUM_CHANNEL_MAP,
  FORUM_WORLD_KEYWORD_POOLS,
  resolveForumIdFromHint,
} from '../data/forum-config.js';
import { apiGetLastMessageId } from './host-env.js';
import {
  getCurrentGameTime,
  getCurrentWorldPlace,
  getCurrentPlotWeight,
  getRoverStatus,
  fxWashEmojiTags,
} from './time-quote.js';
import { getUnlockedMomentFriends } from './moments-planner.js';
import { getForumConfig, getForumStore } from './forum-store.js';
import { getOrderedForumPosts } from './feed-time-pager.js';
import { readMvuSnapshot } from './services/mvu-bridge.js';
import { clampInt, fnv1aHex, shuffleArray } from './services/text-id-kit.js';

/** 独立低概率：若当前世界存在 NPC 漂泊者，以约 18% 概率混入本次参考角色池（避免每刷必现） */
const ROVER_CAMEO_PROB = 0.18;

export function getUnlockedContactSet() {
  return new Set(getUnlockedMomentFriends({ genderFilter: 'all' }));
}

/** 判断角色是否归属于指定大区（任意一个归属标签命中该大区即算，排除「全地区」特殊标签） */
export function charMatchesForumRegion(charKey, regionName, plotWeight = null) {
  if (!charKey || !regionName) return false;
  const tags = getCharRegions(charKey, plotWeight);
  if (tags.length === 0 || tags.includes(ALL_REGIONS_TAG)) return false;
  return tags.some((tag) => tag === regionName || getRegionParent(tag) === regionName);
}

/**
 * 计算四大论坛当前解锁状态（以联系人已解锁列表为准，含强制解锁与自定义角色；任一归属标签命中即计入）
 */
export function getForumUnlockStatus() {
  const unlockedContacts = getUnlockedMomentFriends({ genderFilter: 'all' });
  const pw = getCurrentPlotWeight();
  const status = {};
  for (const ch of FORUM_CHANNELS) {
    const friends = unlockedContacts.filter((k) => charMatchesForumRegion(k, ch.region, pw));
    status[ch.id] = {
      forumId: ch.id,
      name: ch.name,
      region: ch.region,
      friends,
      count: friends.length,
      minRequired: FORUM_UNLOCK_MIN_FRIENDS,
      unlocked: friends.length >= FORUM_UNLOCK_MIN_FRIENDS,
    };
  }
  return status;
}

export function isForumUnlocked(forumId, statusMap = null) {
  const st = statusMap || getForumUnlockStatus();
  return Boolean(st[forumId]?.unlocked);
}

export function getUnlockedForumIds(statusMap = null) {
  const st = statusMap || getForumUnlockStatus();
  return FORUM_CHANNELS.map((c) => c.id).filter((id) => Boolean(st[id]?.unlocked));
}

/**
 * 为本次生成随机抽取若干对应地区的已知角色（默认 3 位，供 [Pro] 注入与原生关键词扫描）：
 * - 不再限定仅好友列表，涵盖该区全部建档与自定义角色（已结识好友略微加权以便触发竞猜）
 * - 若当前世界存在 NPC 漂泊者，额外以独立低概率（18%）纳入候选，避免每刷必现
 */
export function sampleForumRefChars(targetForumIds, count = 3, statusMap = null) {
  const n = clampInt(count, 0, 6, 0);
  if (n === 0) return [];
  const st = statusMap || getForumUnlockStatus();
  const fids = Array.isArray(targetForumIds) && targetForumIds.length > 0
    ? targetForumIds.filter((id) => st[id]?.unlocked)
    : getUnlockedForumIds(st);
  if (fids.length === 0) return [];

  const pw = getCurrentPlotWeight();
  const unlockedSet = getUnlockedContactSet();
  const targetRegions = fids.map((fid) => FORUM_CHANNEL_MAP[fid]?.region).filter(Boolean);
  const allCharKeys = Object.keys(FEIXUN_DB.characters || {}).filter(
    (k) => k && !k.startsWith('group_') && k !== '漂泊者（男）' && k !== '漂泊者（女）'
  );

  const poolSet = new Set();
  allCharKeys.forEach((k) => {
    if (targetRegions.some((reg) => charMatchesForumRegion(k, reg, pw))) {
      poolSet.add(k);
    }
  });
  const pool = Array.from(poolSet);

  const mvuRoles = readMvuSnapshot().statData?.['角色'] || {};
  const left = pool.slice();
  const picked = [];
  while (picked.length < n && left.length > 0) {
    let total = 0;
    const weights = left.map((k) => {
      const r = mvuRoles[k];
      const isFriendBonus = unlockedSet.has(k) ? 1.45 : 1.0;
      const onScene = r?.['是否在场'] === true ? 1.35 : 1.0;
      const fav = Number(r?.['对主角关系']?.['好感度']) || 0;
      const w = Math.max(12, (24 + Math.max(0, fav) * 0.3) * isFriendBonus * onScene);
      total += w;
      return w;
    });
    let rnd = Math.random() * total;
    let idx = left.length - 1;
    for (let i = 0; i < weights.length; i++) {
      rnd -= weights[i];
      if (rnd <= 0) { idx = i; break; }
    }
    picked.push(left.splice(idx, 1)[0]);
  }

  const roverStatus = getRoverStatus();
  if (roverStatus?.['是否存在']) {
    const roverKey = roverStatus['性别'] === '男' ? '漂泊者（男）' : '漂泊者（女）';
    if (FEIXUN_DB.characters[roverKey] && !picked.includes(roverKey) && Math.random() < ROVER_CAMEO_PROB) {
      if (picked.length >= n && picked.length > 0) picked[picked.length - 1] = roverKey;
      else picked.push(roverKey);
    }
  }

  return picked;
}

/**
 * 从目标论坛（及可选子属地）对应的主世界书真实关键词池中随机抽取 4~6 个关键词
 */
export function sampleForumWorldKeywords(targetForumIds, ipFilter = '', count = 5) {
  const fids = Array.isArray(targetForumIds) ? targetForumIds : [];
  if (fids.length === 0) return [];
  const collected = [];
  if (fids.length === 1) {
    const poolObj = FORUM_WORLD_KEYWORD_POOLS[fids[0]] || {};
    const subPool = ipFilter && Array.isArray(poolObj[ipFilter]) ? poolObj[ipFilter] : null;
    const basePool = Array.isArray(poolObj.all) ? poolObj.all : [];
    if (subPool && subPool.length > 0) {
      collected.push(...shuffleArray(subPool).slice(0, Math.max(3, count - 1)));
      const extra = shuffleArray(basePool.filter((k) => !collected.includes(k))).slice(0, Math.max(1, count - collected.length));
      collected.push(...extra);
    } else {
      collected.push(...shuffleArray(basePool).slice(0, count));
    }
  } else {
    const perForum = Math.max(2, Math.ceil(count / fids.length));
    fids.forEach((fid) => {
      const basePool = FORUM_WORLD_KEYWORD_POOLS[fid]?.all || [];
      collected.push(...shuffleArray(basePool).slice(0, perForum));
    });
  }
  return shuffleArray(Array.from(new Set(collected))).slice(0, clampInt(count, 3, 7, 5));
}

export function getForumWorldContext() {
  const mvuStat = readMvuSnapshot().statData || {};
  const world = mvuStat['世界'] || {};
  const plot = mvuStat['剧情'] || {};
  const place = getCurrentWorldPlace();
  const weather = String(world['天气'] || world['当前天气'] || '').trim();
  const time = getCurrentGameTime();
  const floorId = Math.max(0, apiGetLastMessageId());
  const eventsRaw = plot['事件'];
  const events = Array.isArray(eventsRaw)
    ? eventsRaw.filter((x) => typeof x === 'string' && x.trim()).slice(-6)
    : eventsRaw && typeof eventsRaw === 'object'
      ? Object.values(eventsRaw).filter((x) => typeof x === 'string' && x.trim()).slice(-6)
      : [];
  const playerPubInfo = String(mvuStat['玩家']?.['身份'] || mvuStat['玩家']?.['称号'] || '').trim().slice(0, 60);
  return { floorId, time, place, weather, events, playerPubInfo };
}

export function buildForumPlan(mode = 'feed', opts = {}) {
  const store = getForumStore();
  const unlockStatus = getForumUnlockStatus();
  const unlockedForums = getUnlockedForumIds(unlockStatus);
  const worldCtx = getForumWorldContext();
  const targetPostId = opts.targetPostId || null;
  const targetPost = targetPostId ? store.posts.find((p) => p && p.id === targetPostId) || null : null;

  let targetForumIds = [];
  let forumFilter = opts.forumFilter || 'all';
  const ipFilter = String(opts.ipFilter || '').trim();
  const extraTopic = String(opts.extraTopic || '').trim().slice(0, 120);
  const rawCount = opts.count !== null && opts.count !== undefined ? Number(opts.count) : NaN;
  const requestedCount = Number.isFinite(rawCount) ? Math.max(1, Math.min(6, Math.round(rawCount))) : null;

  if (targetPost) {
    forumFilter = targetPost.forum;
    targetForumIds = isForumUnlocked(targetPost.forum, unlockStatus) ? [targetPost.forum] : [];
  } else if (forumFilter && forumFilter !== 'all') {
    targetForumIds = isForumUnlocked(forumFilter, unlockStatus) ? [forumFilter] : [];
  } else {
    targetForumIds = unlockedForums.slice();
  }

  const placeForumId = resolveForumIdFromHint(worldCtx.place);
  const seeds = (store.pendingSeeds || [])
    .filter((sd) => {
      if (!sd || !sd.topic) return false;
      const sf = sd.forum || placeForumId;
      if (!sf) return targetForumIds.length > 0;
      return targetForumIds.includes(sf);
    })
    .slice(0, 4);

  const lastReply = targetPost ? (targetPost.replies || []).slice(-1)[0] : null;
  const lastSubCount = (targetPost?.replies || []).reduce((acc, r) => acc + (r.subs ? r.subs.length : 0), 0);

  const ticketPayload = JSON.stringify([
    mode, worldCtx.floorId, worldCtx.time, worldCtx.place,
    targetForumIds, ipFilter, extraTopic, seeds.map((x) => x.hash),
    targetPostId || 'FEED', targetPost ? (targetPost.replies || []).length : 0,
    lastReply?.id || '', lastSubCount,
  ]);
  const ticket = `${fnv1aHex(ticketPayload)}${fnv1aHex(`#${ticketPayload}`)}`;

  return {
    mode,
    targetPostId: targetPost ? targetPost.id : null,
    targetPost,
    forumFilter,
    ipFilter,
    extraTopic,
    requestedCount,
    unlockStatus,
    unlockedForums,
    targetForumIds,
    worldCtx,
    seeds,
    hotWords: store.hotWords || {},
    posts: getOrderedForumPosts(store.posts || []),
    persona: store.persona,
    ticket,
    checked: (store.checkedTickets || []).includes(ticket),
  };
}

function hasPlayerParticipatedForumPost(post) {
  if (!post) return false;
  if (post.isPlayer) return true;
  return (post.replies || []).some(
    (r) => r && (r.isPlayer || (r.subs || []).some((s) => s && s.isPlayer))
  );
}

export function getMainlineSyncedForumPosts() {
  const cfg = getForumConfig();
  if (cfg.sync_to_mainline === false) return [];
  const unlockedSet = new Set(getUnlockedForumIds());
  const eligible = getOrderedForumPosts(getForumStore().posts || []).filter(
    (p) => p && !p.excludeFromMainline && unlockedSet.has(p.forum)
  );
  if (!cfg.sync_prioritize_interacted) return eligible.slice(0, cfg.sync_limit);
  const pickedIds = new Set(
    [
      ...eligible.filter(hasPlayerParticipatedForumPost),
      ...eligible.filter((p) => !hasPlayerParticipatedForumPost(p)),
    ]
      .slice(0, cfg.sync_limit)
      .map((p) => p.id)
  );
  return eligible.filter((p) => pickedIds.has(p.id));
}

export function getMainlineSyncedForumPostIds() {
  return new Set(getMainlineSyncedForumPosts().map((p) => p.id));
}

export function buildForumMainlineDigest() {
  try {
    const posts = getMainlineSyncedForumPosts().reverse();
    if (posts.length === 0) return '';
    const lines = [
      '【近期索拉论坛热帖与互动】',
      '（各论坛仅对对应地区居民或成员开放；匿名马甲默认不直接暴露真实身份，角色是否刷到与实际知情范围以剧情和有限视角为准）',
    ];
    posts.forEach((p) => {
      const chName = FORUM_CHANNEL_MAP[p.forum]?.name || p.forum;
      const topReplies = (p.replies || []).slice(-2).map((r) => ({
        署名: r.isPlayer ? `${r.author}(玩家马甲)` : r.author,
        内容: fxWashEmojiTags(r.text).slice(0, 80),
      }));
      const photoNote = p.imageId
        ? p.imageCaption ? `玩家配图：${p.imageCaption}` : '玩家本机配图'
        : p.scene || '';
      const obj = {
        论坛: chName,
        时间: p.time || '',
        楼主: p.isPlayer ? `${p.author}(玩家马甲)` : p.author,
        属地: p.ip || '',
        标题: p.title || '',
        正文: fxWashEmojiTags(p.text || '').slice(0, 140),
        ...(photoNote ? { 配图: photoNote } : {}),
        ...(topReplies.length ? { 热评: topReplies } : {}),
      };
      lines.push(JSON.stringify(obj));
    });
    return lines.join('\n');
  } catch {
    return '';
  }
}
