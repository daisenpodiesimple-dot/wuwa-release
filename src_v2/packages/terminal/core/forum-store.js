/**
 * @file forum-store.js
 * @description 索拉论坛配置管理、基础存档读写、ID 自愈、马甲持久化、未读统计与时间错开工具
 */

import { apiGetVariables } from './host-env.js';
import { getFxGlobalConfig, normalizeFxGlobalConfig } from './storage-config.js';
import { getCurrentGameTime } from './time-quote.js';
import { deleteMomentMedia } from './moments-media.js';
import { FORUM_CHANNEL_MAP } from '../data/forum-config.js';
import {
  STORE_LOCK_DOMAINS,
  createChatVarRepo,
  patchGlobalConfigSlice,
  registerRuntimeResettable,
  withDomainLock,
} from './services/store-kit.js';
import {
  getSolarisDayKey,
  parseSolarisTime,
  shiftGameTimeMinutes,
} from './services/time-kit.js';
import { createPrefixedId, clampInt } from './services/text-id-kit.js';
import {
  DEFAULT_PERSONA,
  emptyForumStore,
  emptyHotWords,
  emptyUnreadByForum,
  healForumStore,
  normalizeForumPersona,
} from './forum-helpers.js';

export const DEFAULT_FORUM_CONFIG = Object.freeze({
  posts_per_refresh: 4,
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
  sort_by_time: false,
});

function normalizeForumConfig(raw) {
  const g = raw && typeof raw === 'object' ? raw : {};
  return {
    posts_per_refresh: clampInt(g.posts_per_refresh, 1, 6, DEFAULT_FORUM_CONFIG.posts_per_refresh),
    ref_char_count: clampInt(g.ref_char_count, 0, 5, DEFAULT_FORUM_CONFIG.ref_char_count),
    auto_reply_player: typeof g.auto_reply_player === 'boolean' ? g.auto_reply_player : DEFAULT_FORUM_CONFIG.auto_reply_player,
    auto_refresh: typeof g.auto_refresh === 'boolean' ? g.auto_refresh : DEFAULT_FORUM_CONFIG.auto_refresh,
    floor_gap: clampInt(g.floor_gap, 3, 20, DEFAULT_FORUM_CONFIG.floor_gap),
    probability: clampInt(g.probability, 5, 100, DEFAULT_FORUM_CONFIG.probability),
    auto_notify: typeof g.auto_notify === 'boolean' ? g.auto_notify : DEFAULT_FORUM_CONFIG.auto_notify,
    sync_to_mainline: typeof g.sync_to_mainline === 'boolean' ? g.sync_to_mainline : DEFAULT_FORUM_CONFIG.sync_to_mainline,
    sync_prioritize_interacted:
      typeof g.sync_prioritize_interacted === 'boolean' ? g.sync_prioritize_interacted : DEFAULT_FORUM_CONFIG.sync_prioritize_interacted,
    sync_limit: clampInt(g.sync_limit, 2, 8, DEFAULT_FORUM_CONFIG.sync_limit),
    sync_depth: clampInt(g.sync_depth, 0, 20, DEFAULT_FORUM_CONFIG.sync_depth),
    sort_by_time: typeof g.sort_by_time === 'boolean' ? g.sort_by_time : DEFAULT_FORUM_CONFIG.sort_by_time,
  };
}

function sanitizeForumStore(store) {
  return {
    persona: store?.persona || { ...DEFAULT_PERSONA },
    posts: Array.isArray(store?.posts) ? store.posts.slice(0, 60) : [],
    hotWords: store?.hotWords || emptyHotWords(),
    checkedTickets: Array.isArray(store?.checkedTickets) ? store.checkedTickets.slice(-80) : [],
    unreadCount: typeof store?.unreadCount === 'number' && store.unreadCount > 0 ? Math.round(store.unreadCount) : 0,
    unreadByForum: store?.unreadByForum || emptyUnreadByForum(),
    notifications: Array.isArray(store?.notifications) ? store.notifications.slice(0, 30) : [],
    pendingSeeds: Array.isArray(store?.pendingSeeds) ? store.pendingSeeds.slice(-12) : [],
    revealedMasks: store?.revealedMasks && typeof store.revealedMasks === 'object' ? store.revealedMasks : {},
    guessCooldowns: store?.guessCooldowns && typeof store.guessCooldowns === 'object' ? store.guessCooldowns : {},
  };
}

export { emptyForumStore };

export function makeUniqueForumId(prefix = 'frm') {
  return createPrefixedId(prefix);
}

const forumAutoRepo = createChatVarRepo('fx_forum_auto_state', () => ({ last_floor: 0 }), {
  domain: STORE_LOCK_DOMAINS.FORUM,
  clone: false,
  normalize: (raw) => ({
    last_floor: Number.isFinite(Number(raw?.last_floor)) ? Number(raw.last_floor) : 0,
  }),
});

const forumStoreRepo = createChatVarRepo('fx_forum', emptyForumStore, {
  domain: STORE_LOCK_DOMAINS.FORUM,
});

export function getForumConfig() {
  return normalizeForumConfig(getFxGlobalConfig()?.forum);
}

export async function saveForumConfig(patch) {
  let next = null;
  await patchGlobalConfigSlice(
    'forum',
    (cur) => {
      next = normalizeForumConfig({ ...(cur || {}), ...(patch || {}) });
      return next;
    },
    { normalize: normalizeFxGlobalConfig }
  );
  return next || getForumConfig();
}

export function getForumAutoState() {
  return forumAutoRepo.read();
}

export async function saveForumAutoState(st) {
  await forumAutoRepo.write({ last_floor: Number(st?.last_floor) || 0 });
}

let healingQueued = false;
let unregForumReset = null;
const healedForumRefs = new WeakSet();

function releaseForumHealReset() {
  healingQueued = false;
  if (unregForumReset) {
    unregForumReset();
    unregForumReset = null;
  }
}

/**
 * 在论坛域锁内原子读取并保存存档（回调返回 false 时跳过写入）
 * @param {(s: ReturnType<typeof emptyForumStore>) => any} mutator
 */
export function mutateForumStore(mutator) {
  return withDomainLock(STORE_LOCK_DOMAINS.FORUM, async () => {
    const s = getForumStore({ forceHeal: true });
    const res = await mutator(s);
    if (res !== false) await saveForumStore(s);
    return s;
  });
}

export function getForumStore(opts) {
  try {
    const raw = apiGetVariables({ type: 'chat' })?.fx_forum;
    if (raw && typeof raw === 'object') {
      if (!opts?.forceHeal && healedForumRefs.has(raw)) {
        return {
          persona: raw.persona && typeof raw.persona === 'object' ? raw.persona : { ...DEFAULT_PERSONA },
          posts: Array.isArray(raw.posts) ? raw.posts : [],
          hotWords: raw.hotWords && typeof raw.hotWords === 'object' ? raw.hotWords : emptyHotWords(),
          checkedTickets: Array.isArray(raw.checkedTickets) ? raw.checkedTickets : [],
          unreadCount: typeof raw.unreadCount === 'number' && raw.unreadCount > 0 ? Math.round(raw.unreadCount) : 0,
          unreadByForum: raw.unreadByForum && typeof raw.unreadByForum === 'object' ? raw.unreadByForum : emptyUnreadByForum(),
          notifications: Array.isArray(raw.notifications) ? raw.notifications : [],
          pendingSeeds: Array.isArray(raw.pendingSeeds) ? raw.pendingSeeds : [],
          revealedMasks: raw.revealedMasks && typeof raw.revealedMasks === 'object' && !Array.isArray(raw.revealedMasks) ? raw.revealedMasks : {},
          guessCooldowns: raw.guessCooldowns && typeof raw.guessCooldowns === 'object' && !Array.isArray(raw.guessCooldowns) ? raw.guessCooldowns : {},
        };
      }
      const { mutated, store } = healForumStore(raw);
      if (!mutated) healedForumRefs.add(raw);
      healedForumRefs.add(store);
      if (mutated && !healingQueued) {
        healingQueued = true;
        unregForumReset = registerRuntimeResettable('forum-store', releaseForumHealReset);
        Promise.resolve().then(async () => {
          try {
            await withDomainLock(STORE_LOCK_DOMAINS.FORUM, async () => {
              const latest = apiGetVariables({ type: 'chat' })?.fx_forum;
              if (latest && typeof latest === 'object') {
                const healed = healForumStore(latest);
                if (healed.mutated) await saveForumStore(healed.store);
                else healedForumRefs.add(latest);
              }
            });
          } finally {
            releaseForumHealReset();
          }
        });
      }
      return store;
    }
  } catch { /* ignore */ }
  return emptyForumStore();
}

export async function saveForumStore(store) {
  return forumStoreRepo.write(sanitizeForumStore(store));
}

export function makeForumMaskKey(postId, author) {
  return `${String(postId || '').trim()}::${String(author || '').trim()}`;
}

export function getForumGameDayKey() {
  const cur = getCurrentGameTime();
  if (parseSolarisTime(cur)) return getSolarisDayKey(cur);
  const d = new Date();
  return `${d.getFullYear()}-${d.getMonth() + 1}-${d.getDate()}`;
}

export async function revealForumMask(postId, author, roleKey) {
  const key = makeForumMaskKey(postId, author);
  if (!key || !roleKey) return;
  await mutateForumStore((s) => {
    s.revealedMasks[key] = roleKey;
    delete s.guessCooldowns[key];
  });
}

export async function recordForumGuessFail(postId, author) {
  const key = makeForumMaskKey(postId, author);
  const dayKey = getForumGameDayKey();
  if (!key) return dayKey;
  await mutateForumStore((s) => {
    s.guessCooldowns[key] = dayKey;
  });
  return dayKey;
}

export const shiftForumGameTime = shiftGameTimeMinutes;

export function getForumPersonaStored() {
  return getForumStore().persona || { ...DEFAULT_PERSONA };
}

export async function saveForumPersonaStored(nextPersona) {
  let saved = null;
  await mutateForumStore((s) => {
    s.persona = normalizeForumPersona(nextPersona);
    saved = s.persona;
  });
  return saved || { ...DEFAULT_PERSONA };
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
  return mutateForumStore((s) => {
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
    if (!changed) return false;
  });
}

export async function markForumNotificationsRead() {
  return mutateForumStore((s) => {
    let changed = false;
    (s.notifications || []).forEach((n) => {
      if (!n.read) { n.read = true; changed = true; }
    });
    if (!changed) return false;
  });
}

export async function clearAllForum() {
  const imageIds = [];
  await withDomainLock(STORE_LOCK_DOMAINS.FORUM, async () => {
    const s = getForumStore();
    const keptPersona = s.persona || { ...DEFAULT_PERSONA };
    s.posts.forEach((p) => { if (p?.imageId) imageIds.push(p.imageId); });
    const reset = emptyForumStore();
    reset.persona = keptPersona;
    await saveForumStore(reset);
  });
  for (const id of imageIds) await deleteMomentMedia(id);
}
