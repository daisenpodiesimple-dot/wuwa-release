/**
 * @file forum-parser.js
 * @description 索拉论坛 AI 响应高容错纯 JSON 提取、防冒充校验、楼层/楼中楼点赞与 1~5 分钟时间流逝解析
 */

import { FEIXUN_DB } from './feixun-db.js';
import { normalizeForumIp } from './forum-config.js';
import { fxMatchEmojiKey } from '../core/image-cache.js';
import { fxWashEmojiTags } from '../core/time-quote.js';
import { getForumConfig } from '../core/forum-store.js';
import { parseSolarisTime } from '../core/services/time-kit.js';
import { clampInt } from '../core/services/text-id-kit.js';
import { extractJsonObject as extractAiJsonObject } from '../core/services/ai-client.js';

function parseForumJsonObject(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  try {
    const obj = extractAiJsonObject(raw, { throwOnError: true });
    if (obj && typeof obj === 'object' && !Array.isArray(obj)) return obj;
  } catch {
    // 统一收拢为论坛领域错误提示
  }
  throw new Error('模型未返回可读取的论坛数据，请重试');
}

function cleanStr(v, maxLen) {
  return typeof v === 'string' ? v.trim().slice(0, maxLen) : '';
}

function clampLikes(v, maxVal) {
  return clampInt(typeof v === 'number' ? Math.round(v) : v, 0, maxVal, 0);
}

function sanitizeForumText(rawText, maxLen) {
  const base = cleanStr(fxWashEmojiTags(rawText || ''), maxLen);
  return base
    .replace(/\[表情[:：]\s*([^\]]+)\]/g, (full, rawName) => {
      const matched = fxMatchEmojiKey(String(rawName || '').trim());
      if (matched && /咕咕河豚/.test(matched)) return `[表情: ${matched}]`;
      return '';
    })
    .replace(/[ \t]{2,}/g, ' ')
    .trim();
}

function normalizeRoleKey(rawRoleKey, validCharSet) {
  const rk = cleanStr(rawRoleKey, 24);
  if (!rk) return '';
  if (validCharSet && validCharSet.has(rk)) return rk;
  if (FEIXUN_DB.characters && FEIXUN_DB.characters[rk]) return rk;
  return '';
}

function parseElapsedMinutes(obj, baseTimeStr) {
  const rawMin = Number(obj?.elapsedMinutes ?? obj?.elapsed_minutes);
  if (Number.isFinite(rawMin) && rawMin > 0) {
    return clampInt(Math.round(rawMin), 1, 5, 1);
  }
  const timeStr = cleanStr(obj?.elapsedTime || obj?.currentTime || obj?.time, 48);
  if (timeStr && baseTimeStr) {
    const pBase = parseSolarisTime(baseTimeStr);
    const pNext = parseSolarisTime(timeStr);
    if (pBase && pNext && pBase.hasClock && pNext.hasClock) {
      const diff = pNext.totalMinutes - pBase.totalMinutes;
      if (diff >= 1) return clampInt(Math.round(diff), 1, 5, 1);
    }
  }
  return 1 + Math.floor(Math.random() * 3);
}

function parseSubsArray(rawSubs, floorAuthor, forumId, validCharSet, existingSigs = new Set(), blockedAuthor = '') {
  const out = [];
  const knownAuthors = new Set([floorAuthor]);
  for (const rs of (Array.isArray(rawSubs) ? rawSubs : []).slice(0, 6)) {
    if (!rs || typeof rs !== 'object') continue;
    const author = cleanStr(rs.author, 20);
    const text = sanitizeForumText(rs.text, 400);
    if (!author || !text || (blockedAuthor && author === blockedAuthor)) continue;
    const sig = `${author}::${text}`;
    if (existingSigs.has(sig)) continue;
    existingSigs.add(sig);
    const rawReplyTo = cleanStr(rs.replyTo, 20);
    const replyTo = rawReplyTo && knownAuthors.has(rawReplyTo) && rawReplyTo !== author
      ? rawReplyTo
      : floorAuthor;
    knownAuthors.add(author);
    out.push({
      author,
      roleKey: normalizeRoleKey(rs.roleKey, validCharSet),
      replyTo,
      ip: normalizeForumIp(forumId, rs.ip),
      text,
      likes: clampLikes(rs.likes, 80),
    });
  }
  return out;
}

function parseFloorsArray(rawFloors, forumId, validCharSet, existingFloorSigs = new Set(), blockedAuthor = '') {
  const out = [];
  for (const rf of (Array.isArray(rawFloors) ? rawFloors : []).slice(0, 6)) {
    if (!rf || typeof rf !== 'object') continue;
    const author = cleanStr(rf.author, 20);
    const text = sanitizeForumText(rf.text, 500);
    if (!author || !text || (blockedAuthor && author === blockedAuthor)) continue;
    const sig = `${author}::${text}`;
    if (existingFloorSigs.has(sig)) continue;
    existingFloorSigs.add(sig);
    out.push({
      author,
      roleKey: normalizeRoleKey(rf.roleKey, validCharSet),
      ip: normalizeForumIp(forumId, rf.ip),
      text,
      likes: clampLikes(rf.likes, 160),
      subs: parseSubsArray(rf.subs, author, forumId, validCharSet, new Set(), blockedAuthor),
    });
  }
  return out;
}

export function parseForumAiResponse(cleanedText, plan, opts = {}) {
  const obj = parseForumJsonObject(cleanedText);
  const validCharSet = new Set(Array.isArray(opts.validRefChars) ? opts.validRefChars : []);
  const playerNick = cleanStr(plan.persona?.nickname, 20);

  if (plan.mode === 'post_replies' || plan.mode === 'thread_continue') {
    const post = plan.targetPost;
    const forumId = post?.forum || plan.targetForumIds[0] || 'huanglong';
    const existingFloorSigs = new Set((post?.replies || []).map((r) => `${r.author}::${r.text}`));
    const rawNewFloors = Array.isArray(obj.newFloors)
      ? obj.newFloors
      : Array.isArray(obj.replies)
        ? obj.replies
        : [];
    const newFloors = parseFloorsArray(rawNewFloors, forumId, validCharSet, existingFloorSigs, playerNick);

    const floorMap = new Map((post?.replies || []).map((r) => [r.id, r]));
    const appendSubs = [];
    for (const item of (Array.isArray(obj.appendSubs) ? obj.appendSubs : []).slice(0, 8)) {
      if (!item || typeof item !== 'object') continue;
      const targetFl = floorMap.get(String(item.floorId || '').trim()) || (post?.replies || []).slice(-1)[0];
      if (!targetFl) continue;
      const author = cleanStr(item.author, 20);
      const text = sanitizeForumText(item.text, 400);
      if (!author || !text || (playerNick && author === playerNick)) continue;
      const dup = (targetFl.subs || []).some((s) => s.author === author && s.text === text);
      if (dup) continue;
      const allowedTargets = new Set([targetFl.author, ...(targetFl.subs || []).map((s) => s.author)]);
      const rawReplyTo = cleanStr(item.replyTo, 20);
      const replyTo = rawReplyTo && allowedTargets.has(rawReplyTo) && rawReplyTo !== author
        ? rawReplyTo
        : targetFl.author;
      appendSubs.push({
        floorId: targetFl.id,
        author,
        roleKey: normalizeRoleKey(item.roleKey, validCharSet),
        replyTo,
        ip: normalizeForumIp(forumId, item.ip),
        text,
        likes: clampLikes(item.likes, 60),
      });
    }

    const likeFloors = [];
    for (const lf of (Array.isArray(obj.likeFloors) ? obj.likeFloors : []).slice(0, 10)) {
      if (!lf || typeof lf !== 'object') continue;
      const fid = String(lf.floorId || lf.id || '').trim();
      const add = clampLikes(lf.add ?? lf.likes ?? lf.count, 30);
      if (fid && add > 0 && floorMap.has(fid)) likeFloors.push({ floorId: fid, add });
    }

    const likeSubs = [];
    for (const ls of (Array.isArray(obj.likeSubs) ? obj.likeSubs : []).slice(0, 12)) {
      if (!ls || typeof ls !== 'object') continue;
      const fid = String(ls.floorId || '').trim();
      const sid = String(ls.subId || ls.id || '').trim();
      const add = clampLikes(ls.add ?? ls.likes ?? ls.count, 30);
      if (!sid || add <= 0) continue;
      const fl = fid ? floorMap.get(fid) : (post?.replies || []).find((r) => (r.subs || []).some((s) => s.id === sid));
      if (fl && (fl.subs || []).some((s) => s.id === sid)) {
        likeSubs.push({ floorId: fl.id, subId: sid, add });
      }
    }

    return {
      elapsedMinutes: parseElapsedMinutes(obj, plan.worldCtx?.time),
      addLikes: clampLikes(obj.addLikes, 120),
      likeFloors,
      likeSubs,
      newFloors,
      appendSubs,
    };
  }

  if (!Array.isArray(obj.posts)) {
    throw new Error('模型返回的帖子格式不完整，请重试');
  }
  const allowedForums = new Set(plan.targetForumIds);
  const fallbackForum = plan.targetForumIds[0] || '';
  const maxPosts = clampInt(opts.maxPosts, 1, 5, getForumConfig().posts_per_refresh);
  const existingTitles = new Set((plan.posts || []).slice(0, 20).map((p) => `${p.forum}::${p.title}`));

  const posts = [];
  for (const item of obj.posts.slice(0, maxPosts)) {
    if (!item || typeof item !== 'object') continue;
    let fid = cleanStr(item.forum, 20);
    if (!allowedForums.has(fid)) {
      if (plan.targetForumIds.length === 1) fid = fallbackForum;
      else continue;
    }
    const title = cleanStr(item.title, 80);
    const author = cleanStr(item.author, 20);
    const text = sanitizeForumText(item.text, 1200);
    if (!title || !author || !text || (playerNick && author === playerNick)) continue;
    const sig = `${fid}::${title}`;
    if (existingTitles.has(sig)) continue;
    existingTitles.add(sig);

    const ip = normalizeForumIp(fid, item.ip || plan.ipFilter);
    const rawMinAgo = Number(item.minutesAgo ?? item.minutes_ago);
    posts.push({
      forum: fid,
      minutesAgo: Number.isFinite(rawMinAgo) && rawMinAgo >= 0 ? Math.min(2880, Math.round(rawMinAgo)) : null,
      title,
      author,
      roleKey: normalizeRoleKey(item.roleKey, validCharSet),
      ip,
      text,
      place: cleanStr(item.place, 60),
      scene: cleanStr(item.scene, 140),
      likes: clampLikes(item.likes, 999),
      replies: parseFloorsArray(item.replies, fid, validCharSet, new Set(), playerNick),
    });
  }

  const hotWords = {};
  if (obj.hotWords && typeof obj.hotWords === 'object') {
    Object.entries(obj.hotWords).forEach(([fid, arr]) => {
      if (allowedForums.has(fid) && Array.isArray(arr)) {
        const cleaned = arr.map((x) => cleanStr(x, 12)).filter(Boolean).slice(0, 5);
        if (cleaned.length > 0) hotWords[fid] = cleaned;
      }
    });
  }

  return { posts, hotWords };
}
