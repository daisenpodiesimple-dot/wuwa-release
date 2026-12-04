/**
 * @file forum-store.js
 * @description 索拉论坛配置管理、基础存档读写、ID 自愈、马甲持久化、未读统计与时间错开工具
 */

import {
  apiGetVariables,
  apiInsertOrAssignVariables,
} from './host-env.js';
import { withStoreLock } from './state.js';
import { getFxGlobalConfig, saveFxGlobalConfig } from './storage-config.js';
import { fxParseGameTime, getCurrentGameTime } from './time-quote.js';
import { deleteMomentMedia } from './moments-media.js';
import { FORUM_CHANNEL_MAP } from '../data/forum-config.js';

let forumIdSeq = 0;

export function makeUniqueForumId(prefix = 'frm') {
  forumIdSeq = (forumIdSeq + 1) % 1679616;
  const ts = Date.now().toString(36);
  const seq = forumIdSeq.toString(36).padStart(2, '0');
  const rnd = Math.random().toString(36).slice(2, 8);
  return `${prefix}_${ts}_${seq}_${rnd}`;
}

export const DEFAULT_FORUM_CONFIG = Object.freeze({
  posts_per_refresh: 3,
  ref_char_count: 3,
  auto_reply_player: true,
  auto_refresh: false,
  floor_gap: 8,
  probability: 25,
  auto_notify: true,
  sync_to_mainline: true,
  sync_prioritize_interacted: true,
  sync_limit: 4,
  sync_depth: 4,
});

function clampInt(val, min, max, fallback) {
  if (typeof val !== 'number' || Number.isNaN(val)) return fallback;
  return Math.max(min, Math.min(max, Math.round(val)));
}

export function getForumConfig() {
  const g = getFxGlobalConfig()?.forum || {};
  return {
    posts_per_refresh: clampInt(g.posts_per_refresh, 1, 5, DEFAULT_FORUM_CONFIG.posts_per_refresh),
    ref_char_count: clampInt(g.ref_char_count, 0, 5, DEFAULT_FORUM_CONFIG.ref_char_count),
    auto_reply_player:
      typeof g.auto_reply_player === 'boolean'
        ? g.auto_reply_player
        : DEFAULT_FORUM_CONFIG.auto_reply_player,
    auto_refresh:
      typeof g.auto_refresh === 'boolean' ? g.auto_refresh : DEFAULT_FORUM_CONFIG.auto_refresh,
    floor_gap: clampInt(g.floor_gap, 3, 20, DEFAULT_FORUM_CONFIG.floor_gap),
    probability: clampInt(g.probability, 5, 100, DEFAULT_FORUM_CONFIG.probability),
    auto_notify:
      typeof g.auto_notify === 'boolean' ? g.auto_notify : DEFAULT_FORUM_CONFIG.auto_notify,
    sync_to_mainline:
      typeof g.sync_to_mainline === 'boolean'
        ? g.sync_to_mainline
        : DEFAULT_FORUM_CONFIG.sync_to_mainline,
    sync_prioritize_interacted:
      typeof g.sync_prioritize_interacted === 'boolean'
        ? g.sync_prioritize_interacted
        : DEFAULT_FORUM_CONFIG.sync_prioritize_interacted,
    sync_limit: clampInt(g.sync_limit, 2, 8, DEFAULT_FORUM_CONFIG.sync_limit),
    sync_depth: clampInt(g.sync_depth, 0, 20, DEFAULT_FORUM_CONFIG.sync_depth),
  };
}

export async function saveForumConfig(patch) {
  const next = { ...getForumConfig(), ...(patch || {}) };
  const globalCfg = getFxGlobalConfig();
  globalCfg.forum = next;
  await saveFxGlobalConfig(globalCfg);
  return next;
}

export function getForumAutoState() {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.fx_forum_auto_state;
    if (raw && typeof raw === 'object') {
      return { last_floor: typeof raw.last_floor === 'number' ? raw.last_floor : 0 };
    }
  } catch { /* ignore */ }
  return { last_floor: 0 };
}

export async function saveForumAutoState(st) {
  await apiInsertOrAssignVariables(
    { fx_forum_auto_state: { last_floor: Number(st?.last_floor) || 0 } },
    { type: 'chat' }
  );
}

const DEFAULT_PERSONA = Object.freeze({
  nickname: '匿名共鸣者',
  ipMode: 'auto',
  manualIp: '',
});

function emptyHotWords() {
  return { huanglong: [], rinascita: [], lahai: [], blackshores: [] };
}

function emptyUnreadByForum() {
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

function healForumStore(raw) {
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
      post.id = makeUniqueForumId('frm');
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
        r.id = makeUniqueForumId('fr');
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
          s.id = makeUniqueForumId('fs');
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

  const rawPersona = raw?.persona && typeof raw.persona === 'object' ? raw.persona : {};
  const persona = {
    nickname: String(rawPersona.nickname || '').trim().slice(0, 20) || DEFAULT_PERSONA.nickname,
    ipMode: rawPersona.ipMode === 'manual' ? 'manual' : 'auto',
    manualIp: String(rawPersona.manualIp || '').trim().slice(0, 20),
  };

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
    ? raw.pendingSeeds
        .filter((s) => s && typeof s === 'object' && typeof s.topic === 'string' && s.topic.trim())
        .slice(-12)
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
      persona,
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

let healingQueued = false;

export function getForumStore() {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.fx_forum;
    if (raw && typeof raw === 'object') {
      const { mutated, store } = healForumStore(raw);
      if (mutated && !healingQueued) {
        healingQueued = true;
        Promise.resolve().then(async () => {
          try {
            await withStoreLock(async () => {
              const latest = apiGetVariables({ type: 'chat' })?.fx_forum;
              if (latest && typeof latest === 'object') {
                const healed = healForumStore(latest);
                if (healed.mutated) await saveForumStore(healed.store);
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
  return emptyForumStore();
}

export async function saveForumStore(store) {
  const clean = {
    persona: store.persona || { ...DEFAULT_PERSONA },
    posts: Array.isArray(store.posts) ? store.posts.slice(0, 60) : [],
    hotWords: store.hotWords || emptyHotWords(),
    checkedTickets: Array.isArray(store.checkedTickets) ? store.checkedTickets.slice(-80) : [],
    unreadCount: typeof store.unreadCount === 'number' && store.unreadCount > 0 ? Math.round(store.unreadCount) : 0,
    unreadByForum: store.unreadByForum || emptyUnreadByForum(),
    notifications: Array.isArray(store.notifications) ? store.notifications.slice(0, 30) : [],
    pendingSeeds: Array.isArray(store.pendingSeeds) ? store.pendingSeeds.slice(-12) : [],
    revealedMasks: store.revealedMasks && typeof store.revealedMasks === 'object' ? store.revealedMasks : {},
    guessCooldowns: store.guessCooldowns && typeof store.guessCooldowns === 'object' ? store.guessCooldowns : {},
  };
  await apiInsertOrAssignVariables({ fx_forum: clean }, { type: 'chat' });
  return clean;
}

export function makeForumMaskKey(postId, author) {
  return `${String(postId || '').trim()}::${String(author || '').trim()}`;
}

export function getForumGameDayKey() {
  const p = fxParseGameTime(getCurrentGameTime());
  if (p) return `${p.era || '新历'}${p.year}年${p.month}月${p.day}日`;
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export async function revealForumMask(postId, author, roleKey) {
  const key = makeForumMaskKey(postId, author);
  if (!key || !roleKey) return;
  await withStoreLock(async () => {
    const s = getForumStore();
    s.revealedMasks[key] = roleKey;
    delete s.guessCooldowns[key];
    await saveForumStore(s);
  });
}

export async function recordForumGuessFail(postId, author) {
  const key = makeForumMaskKey(postId, author);
  const dayKey = getForumGameDayKey();
  if (!key) return dayKey;
  await withStoreLock(async () => {
    const s = getForumStore();
    s.guessCooldowns[key] = dayKey;
    await saveForumStore(s);
  });
  return dayKey;
}

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function shiftForumGameTime(baseTimeStr, deltaMinutes) {
  if (!deltaMinutes) return baseTimeStr;
  const p = fxParseGameTime(baseTimeStr);
  if (!p) return baseTimeStr;
  const baseYear = 2000 + (p.year % 400);
  const orig = new Date(baseYear, p.month - 1, p.day, p.hour, p.minute);
  const d = new Date(orig.getTime() + deltaMinutes * 60000);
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

export function getForumPersonaStored() {
  return getForumStore().persona || { ...DEFAULT_PERSONA };
}

export async function saveForumPersonaStored(nextPersona) {
  return withStoreLock(async () => {
    const s = getForumStore();
    s.persona = {
      nickname: String(nextPersona?.nickname || '').trim().slice(0, 20) || DEFAULT_PERSONA.nickname,
      ipMode: nextPersona?.ipMode === 'manual' ? 'manual' : 'auto',
      manualIp: String(nextPersona?.manualIp || '').trim().slice(0, 20),
    };
    await saveForumStore(s);
    return s.persona;
  });
}

export function getForumUnreadMeta() {
  const s = getForumStore();
  const unreadNotifs = (s.notifications || []).filter((n) => !n.read);
  return {
    count: s.unreadCount || 0,
    byForum: s.unreadByForum || emptyUnreadByForum(),
    notifCount: unreadNotifs.length,
    latestNotif: unreadNotifs[0] || null,
  };
}

export function getForumNotifications() {
  return getForumStore().notifications || [];
}

export async function markForumRead(forumId = 'all') {
  return withStoreLock(async () => {
    const s = getForumStore();
    let changed = false;
    if (forumId === 'all') {
      if (s.unreadCount > 0) { s.unreadCount = 0; changed = true; }
      Object.keys(s.unreadByForum).forEach((k) => {
        if (s.unreadByForum[k] > 0) { s.unreadByForum[k] = 0; changed = true; }
      });
    } else if (FORUM_CHANNEL_MAP[forumId] && s.unreadByForum[forumId] > 0) {
      s.unreadCount = Math.max(0, (s.unreadCount || 0) - s.unreadByForum[forumId]);
      s.unreadByForum[forumId] = 0;
      changed = true;
    }
    if (!changed) return s;
    return saveForumStore(s);
  });
}

export async function markForumNotificationsRead() {
  return withStoreLock(async () => {
    const s = getForumStore();
    let changed = false;
    (s.notifications || []).forEach((n) => {
      if (!n.read) { n.read = true; changed = true; }
    });
    if (!changed) return s;
    return saveForumStore(s);
  });
}

export async function clearAllForum() {
  const imageIds = [];
  await withStoreLock(async () => {
    const s = getForumStore();
    const keptPersona = s.persona || { ...DEFAULT_PERSONA };
    s.posts.forEach((p) => { if (p?.imageId) imageIds.push(p.imageId); });
    const reset = emptyForumStore();
    reset.persona = keptPersona;
    await saveForumStore(reset);
  });
  for (const id of imageIds) await deleteMomentMedia(id);
}
