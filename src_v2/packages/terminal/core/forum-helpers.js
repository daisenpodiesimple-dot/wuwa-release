/**
 * @file forum-helpers.js
 * @description 索拉论坛纯辅助函数：配置校验、存档自愈、AI 帖文条目构造与世界书设定/表情提示词装配
 */

import { FORUM_CHANNEL_MAP } from '../data/forum-config.js';
import { getFxEmojiMap } from './emoji-system.js';
import { fxNormalizeEmojiName } from './image-cache.js';
import { getDisplayName } from './time-quote.js';
import { resolveFeedMinutesAgo } from './feed-time-pager.js';
import {
  loadBoundWorldbookEntries,
  loadProEntriesBatch,
  prepareEjsContext,
  renderEjsText,
} from './services/worldbook-ejs.js';
import { shiftGameTimeMinutes, subtractGameTimeMinutes } from './services/time-kit.js';
import { buildEmojiPromptLine, clampInt, createPrefixedId } from './services/text-id-kit.js';

export const FORUM_DEEPSEEK_TEMPLATE =
  '\n<思考要求>\n你在 reasoning_content 中，请依照前文 <cot> 的结构逐项完成思考，覆盖板块隔离、有限视角与真实网感核查。\n在 <｜end▁of▁thinking｜> 之后的 final answer 中，只输出最终所需的合法纯 JSON 对象，不附带额外解说或代码块围栏。\n</思考要求>';

export const DEFAULT_PERSONA = Object.freeze({
  nickname: '匿名共鸣者',
  ipMode: 'auto',
  manualIp: '',
});

export function emptyHotWords() {
  return { huanglong: [], rinascita: [], lahai: [], blackshores: [] };
}

export function emptyUnreadByForum() {
  return { huanglong: 0, rinascita: 0, lahai: 0, blackshores: 0 };
}

export function emptyForumStore() {
  return {
    persona: { ...DEFAULT_PERSONA },
    posts: [],
    hotWords: emptyHotWords(),
    checkedTickets: [],
    unreadCount: 0,
    unreadByForum: emptyUnreadByForum(),
    notifications: [],
    pendingSeeds: [],
    revealedMasks: {},
    guessCooldowns: {},
  };
}

export function normalizeForumPersona(rawPersona) {
  const p = rawPersona && typeof rawPersona === 'object' ? rawPersona : {};
  return {
    nickname: String(p.nickname || '').trim().slice(0, 20) || DEFAULT_PERSONA.nickname,
    ipMode: p.ipMode === 'manual' ? 'manual' : 'auto',
    manualIp: String(p.manualIp || '').trim().slice(0, 20),
  };
}

/**
 * 修复论坛存档缺失/撞车 ID 与各分区字典结构
 * @param {Record<string, any>} raw
 */
export function healForumStore(raw) {
  let mutated = false;
  const seenPostIds = new Set();
  const posts = [];
  for (const rp of Array.isArray(raw?.posts) ? raw.posts : []) {
    if (!rp || typeof rp !== 'object' || !FORUM_CHANNEL_MAP[rp.forum]) {
      mutated = true;
      continue;
    }
    const post = { ...rp };
    if (!post.id || typeof post.id !== 'string' || seenPostIds.has(post.id)) {
      post.id = createPrefixedId('frm');
      mutated = true;
    }
    seenPostIds.add(post.id);
    const seenFloorIds = new Set();
    const replies = [];
    let floorNum = 2;
    for (const rr of Array.isArray(post.replies) ? post.replies : []) {
      if (!rr || typeof rr !== 'object') { mutated = true; continue; }
      const r = { ...rr };
      if (!r.id || typeof r.id !== 'string' || seenFloorIds.has(r.id)) {
        r.id = createPrefixedId('fr');
        mutated = true;
      }
      seenFloorIds.add(r.id);
      r.floor = typeof r.floor === 'number' && r.floor >= 2 ? r.floor : floorNum;
      floorNum = Math.max(floorNum + 1, r.floor + 1);
      const seenSubIds = new Set();
      const subs = [];
      for (const rs of Array.isArray(r.subs) ? r.subs : []) {
        if (!rs || typeof rs !== 'object') { mutated = true; continue; }
        const s = { ...rs };
        if (!s.id || typeof s.id !== 'string' || seenSubIds.has(s.id)) {
          s.id = createPrefixedId('fs');
          mutated = true;
        }
        seenSubIds.add(s.id);
        subs.push(s);
      }
      r.subs = subs;
      replies.push(r);
    }
    post.replies = replies;
    posts.push(post);
  }

  const hotWords = emptyHotWords();
  if (raw?.hotWords && typeof raw.hotWords === 'object') {
    Object.keys(hotWords).forEach((fid) => {
      const arr = Array.isArray(raw.hotWords[fid]) ? raw.hotWords[fid] : [];
      hotWords[fid] = arr.map((x) => String(x || '').trim().slice(0, 12)).filter(Boolean).slice(0, 5);
    });
  }

  const unreadByForum = emptyUnreadByForum();
  if (raw?.unreadByForum && typeof raw.unreadByForum === 'object') {
    Object.keys(unreadByForum).forEach((fid) => {
      const v = Number(raw.unreadByForum[fid]) || 0;
      unreadByForum[fid] = v > 0 ? Math.round(v) : 0;
    });
  }

  const notifications = Array.isArray(raw?.notifications)
    ? raw.notifications.filter((n) => n && typeof n === 'object' && seenPostIds.has(n.postId)).slice(0, 30)
    : [];
  const pendingSeeds = Array.isArray(raw?.pendingSeeds)
    ? raw.pendingSeeds.filter((s) => s && typeof s === 'object' && typeof s.topic === 'string' && s.topic.trim()).slice(-12)
    : [];
  const revealedMasks =
    raw?.revealedMasks && typeof raw.revealedMasks === 'object' && !Array.isArray(raw.revealedMasks)
      ? { ...raw.revealedMasks }
      : {};
  const guessCooldowns =
    raw?.guessCooldowns && typeof raw.guessCooldowns === 'object' && !Array.isArray(raw.guessCooldowns)
      ? { ...raw.guessCooldowns }
      : {};

  return {
    mutated,
    store: {
      persona: normalizeForumPersona(raw?.persona),
      posts,
      hotWords,
      checkedTickets: Array.isArray(raw?.checkedTickets) ? raw.checkedTickets.slice(-80) : [],
      unreadCount: typeof raw?.unreadCount === 'number' && raw.unreadCount > 0 ? Math.round(raw.unreadCount) : 0,
      unreadByForum,
      notifications,
      pendingSeeds,
      revealedMasks,
      guessCooldowns,
    },
  };
}

/**
 * 将 AI 生成的帖子列表转换为带交错发帖与楼层时间的存档条目
 */
export function buildAiForumFeedEntries(parsedPosts, baseTime, floorId) {
  const rawList = Array.isArray(parsedPosts) ? parsedPosts : [];
  let prevOff = 0;
  const list = rawList
    .map((it, idx) => {
      const minAgo = resolveFeedMinutesAgo(it.minutesAgo, idx, prevOff);
      prevOff = minAgo;
      return { ...it, _minAgo: minAgo };
    })
    .sort((a, b) => a._minAgo - b._minAgo);

  const baseTs = Date.now();
  const newEntries = list.map((item) => {
    const accOffsetMin = item._minAgo;
    const postTime = subtractGameTimeMinutes(baseTime, accOffsetMin);
    const postTs = baseTs - accOffsetMin * 60000;
    const replySpan = Math.max(4, Math.floor(accOffsetMin * 0.75));
    const avgStep = Math.max(2, Math.floor(replySpan / Math.max(2, (item.replies?.length || 1) + 1)));
    let replyMinOffset = 1;
    const replies = (item.replies || []).map((r, ri) => {
      replyMinOffset += Math.max(1, Math.floor(avgStep * (0.5 + Math.random() * 0.8)));
      const rTime = shiftGameTimeMinutes(postTime, Math.min(accOffsetMin, replyMinOffset));
      let subMinOffset = replyMinOffset;
      const subs = (r.subs || []).map((sub, si) => {
        subMinOffset += 1 + Math.floor(Math.random() * 3);
        return {
          id: createPrefixedId('fs'),
          author: sub.author,
          authorRoleKey: sub.roleKey || '',
          isPlayer: false,
          replyTo: sub.replyTo || r.author,
          ip: sub.ip,
          time: shiftGameTimeMinutes(postTime, Math.min(accOffsetMin, subMinOffset)),
          timestamp: postTs + (ri + 1) * 5000 + (si + 1) * 1000,
          likes: sub.likes || 0,
          liked: false,
          text: sub.text,
        };
      });
      return {
        id: createPrefixedId('fr'),
        floor: ri + 2,
        author: r.author,
        authorRoleKey: r.roleKey || '',
        isPlayer: false,
        ip: r.ip,
        time: rTime,
        timestamp: postTs + (ri + 1) * 5000,
        likes: r.likes || 0,
        liked: false,
        text: r.text,
        subs,
      };
    });

    return {
      id: createPrefixedId('frm'),
      forum: item.forum,
      title: item.title,
      author: item.author,
      authorRoleKey: item.roleKey || '',
      isPlayer: false,
      ip: item.ip,
      time: postTime,
      timestamp: postTs,
      floorId,
      text: item.text,
      place: item.place || '',
      scene: item.scene || '',
      imageId: '',
      imageCaption: '',
      likes: item.likes || 0,
      liked: false,
      excludeFromMainline: false,
      replies,
    };
  });

  return { newEntries, firstPost: newEntries[0] || null };
}

/**
 * 单次扫库同时加载「索拉里斯各地论坛」设定块与选中参考角色 [Pro] 设定块
 */
export async function loadForumLoreAndProContext(targetForumIds = [], mergedChars = []) {
  let forumLoreBlock = '';
  let batchProBlock = '';
  try {
    const { entries } = await loadBoundWorldbookEntries();
    const wantLahai = targetForumIds.includes('lahai');
    const matched = entries.filter((e) => {
      const name = String(e?.comment || e?.name || '');
      if (!e?.content) return false;
      return name.includes('索拉里斯各地论坛') || (wantLahai && name.includes('星炬论坛与校园怪谈'));
    });
    if (matched.length > 0) {
      const hasEjs = matched.some((e) => String(e.content || '').includes('<%'));
      const ejsCtx = hasEjs ? await prepareEjsContext() : null;
      const blocks = [];
      for (const entry of matched) {
        const rendered = await renderEjsText(entry.content, { ejsCtx });
        if (String(rendered || '').trim()) blocks.push(String(rendered).trim());
      }
      forumLoreBlock = blocks.join('\n\n');
    }
  } catch (e) {
    console.warn('[终端] 读取论坛世界书设定失败，已跳过:', e);
  }

  if (Array.isArray(mergedChars) && mergedChars.length > 0) {
    try {
      const res = await loadProEntriesBatch(mergedChars, {
        limit: Math.max(6, mergedChars.length),
        displayNameResolver: getDisplayName,
      });
      batchProBlock = res?.text || '';
    } catch (e) {
      console.warn('[终端] 批量读取论坛 [Pro] 词条失败，已跳过:', e);
    }
  }
  return { forumLoreBlock, batchProBlock };
}

/** 仅向模型暴露「咕咕河豚」表情清单，与论坛前端纯净选择器保持一致 */
export function buildForumGuguEmojiBlock() {
  try {
    const map = getFxEmojiMap();
    const groups = Array.isArray(map?.groups) ? map.groups : [];
    const gugu = groups.find((g) => g && (g.id === 'guguhetun' || g.name === '咕咕河豚'));
    if (!gugu || !Array.isArray(gugu.items) || gugu.items.length === 0) return '';
    const dict = {};
    for (const it of gugu.items) {
      if (it && it.name) dict[`${gugu.name}-${it.name}`] = true;
    }
    const line = buildEmojiPromptLine(dict, fxNormalizeEmojiName);
    if (!line) return '';
    return `<AVAILABLE_EMOJIS>\n仅允许使用以下咕咕河豚表情（可不用，严禁自造）：\n${line}\n</AVAILABLE_EMOJIS>`;
  } catch {
    return '';
  }
}

/** 收集帖子内已记录的隐藏客串角色，确保续盖时一并喂给模型维持马甲一致性 */
export function collectPostHiddenRoleKeys(post) {
  const set = new Set();
  if (!post) return [];
  if (post.authorRoleKey) set.add(post.authorRoleKey);
  (post.replies || []).forEach((r) => {
    if (r?.authorRoleKey) set.add(r.authorRoleKey);
    (r?.subs || []).forEach((s) => {
      if (s?.authorRoleKey) set.add(s.authorRoleKey);
    });
  });
  return Array.from(set);
}

/** 应用 AI 续盖生成的点赞增量与耗时计算 */
export function applyForumReplyLikesAndTiming(post, parsed, baseTime) {
  const newFloorsArr = Array.isArray(parsed?.newFloors) ? parsed.newFloors : [];
  const appendSubsArr = Array.isArray(parsed?.appendSubs) ? parsed.appendSubs : [];
  const likeFloorsArr = Array.isArray(parsed?.likeFloors) ? parsed.likeFloors : [];
  const likeSubsArr = Array.isArray(parsed?.likeSubs) ? parsed.likeSubs : [];
  const deltaLikes = clampInt(parsed?.addLikes, 0, 120, 0);

  const hasAny =
    deltaLikes > 0 || newFloorsArr.length > 0 || appendSubsArr.length > 0 || likeFloorsArr.length > 0 || likeSubsArr.length > 0;
  const rawElapsed = Number(parsed?.elapsedMinutes);
  const elapsedMinutes = hasAny ? clampInt(rawElapsed > 0 ? Math.round(rawElapsed) : 2, 1, 5, 2) : 0;
  const nextWorldTime = elapsedMinutes > 0 ? shiftGameTimeMinutes(baseTime, elapsedMinutes) : '';

  let addedLikes = 0;
  let playerReplyLikes = 0;
  if (deltaLikes > 0) {
    post.likes = (Number(post.likes) || 0) + deltaLikes;
    addedLikes = deltaLikes;
  }
  for (const lf of likeFloorsArr) {
    const fl = post.replies.find((r) => r && r.id === lf.floorId);
    if (fl && lf.add > 0) { fl.likes = (Number(fl.likes) || 0) + lf.add; if (fl.isPlayer) playerReplyLikes += lf.add; }
  }
  for (const ls of likeSubsArr) {
    const fl = post.replies.find((r) => r && r.id === ls.floorId);
    const sub = fl && (fl.subs || []).find((x) => x && x.id === ls.subId);
    if (sub && ls.add > 0) { sub.likes = (Number(sub.likes) || 0) + ls.add; if (sub.isPlayer) playerReplyLikes += ls.add; }
  }
  return { newFloorsArr, appendSubsArr, addedLikes, playerReplyLikes, elapsedMinutes, nextWorldTime };
}
