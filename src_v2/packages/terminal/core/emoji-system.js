/**
 * @file emoji-system.js
 * @description 表情包远程热更新清单、最近使用与收藏夹、按剧情与角色动态激活分组
 */

import { FEIXUN_DB, FX_EMBEDDED_EMOJI_MAP } from '../data/feixun-db.js';
import {
  notify,
  getPlayerName,
  apiGetVariables,
  apiInsertOrAssignVariables,
} from './host-env.js';
import { uiState, uiHooks } from './state.js';
import { getFeixunGroups } from './storage-config.js';
import { fxOrigEmojiUrls, fxNormalizeEmojiName, fxInvalidateEmojiKeyIndex } from './image-cache.js';
import { getCurrentPlotWeight, getDisplayName } from './time-quote.js';
import { fetchJson } from './services/http-cache.js';
import {
  fxBuildEmojiMirrorUrls,
  fxLazyCacheQueue,
  fxQueueLazyEmojiCache,
  fxResolveEmojiRenderSrc,
  fxEmojiImgLoadHandler,
  fxEmojiImgErrorHandler,
  fxEmojiManualRetry,
} from './emoji-loader.js';

export {
  fxBuildEmojiMirrorUrls,
  fxLazyCacheQueue,
  fxQueueLazyEmojiCache,
  fxResolveEmojiRenderSrc,
  fxEmojiImgLoadHandler,
  fxEmojiImgErrorHandler,
  fxEmojiManualRetry,
};

export const FX_EMOJI_META_URL = 'https://wuwaimages.dpdns.org/emoji_map.json';
export const FX_EMOJI_GV_KEY = 'fx_emoji_map_cache';
export const FX_EMOJI_MANUAL_KEY = 'fx_manual_emoji_groups';
export const FX_EMOJI_RECENT_KEY = 'fx_recent_emojis';
export const FX_EMOJI_FAV_KEY = 'fx_favorite_emojis';
const EMOJI_SYNC_TTL_MS = 12 * 60 * 60 * 1000;

let fxRecentEmojisCache = null;
let fxFavoriteEmojisCache = null;
let lastEmojiSyncAt = 0;
const emojiMetaByKey = new Map();
let fxEmojiMap = (() => {
  try {
    const cached = apiGetVariables({ type: 'global' })?.[FX_EMOJI_GV_KEY];
    if (cached && Array.isArray(cached.groups) && cached.groups.length > 0) return cached;
  } catch {
    // ignore
  }
  return FX_EMBEDDED_EMOJI_MAP;
})();

export function getFxEmojiMap() {
  return fxEmojiMap;
}

export function fxEmojiFullUrl(relPath) {
  if (!relPath) return '';
  if (/^https?:\/\//i.test(relPath)) return relPath;
  const base = (fxEmojiMap && fxEmojiMap.baseUrl) || FX_EMBEDDED_EMOJI_MAP.baseUrl;
  return base + String(relPath).replace(/^\/+/, '');
}

export function fxRebuildEmojiIndex() {
  emojiMetaByKey.clear();
  const groups =
    fxEmojiMap && Array.isArray(fxEmojiMap.groups)
      ? fxEmojiMap.groups
      : FX_EMBEDDED_EMOJI_MAP.groups;
  groups.forEach((g) => {
    if (!g || !Array.isArray(g.items)) return;
    g.items.forEach((it) => {
      if (!it || !it.name || !it.file) return;
      const fullKey = `${g.name}-${it.name}`;
      const url = fxEmojiFullUrl(it.file);
      FEIXUN_DB.emojis[fullKey] = url;
      fxOrigEmojiUrls[fullKey] = url;
      emojiMetaByKey.set(fullKey, {
        fullKey,
        shortName: it.name,
        groupId: g.id,
        groupName: g.name,
        origUrl: url,
      });
    });
  });
  fxInvalidateEmojiKeyIndex();
}
fxRebuildEmojiIndex();

export function fxGetRecentEmojis() {
  try {
    const gv = apiGetVariables({ type: 'global' })?.[FX_EMOJI_RECENT_KEY];
    if (Array.isArray(gv)) {
      fxRecentEmojisCache = gv.filter((k) => typeof k === 'string' && k);
      return fxRecentEmojisCache.slice();
    }
  } catch {
    // ignore
  }
  return Array.isArray(fxRecentEmojisCache) ? fxRecentEmojisCache.slice() : [];
}

export async function fxRecordRecentEmoji(fullKey) {
  if (!fullKey) return;
  try {
    const list = fxGetRecentEmojis().filter((k) => k !== fullKey);
    list.unshift(fullKey);
    const next = list.slice(0, 20);
    fxRecentEmojisCache = next;
    await apiInsertOrAssignVariables({ [FX_EMOJI_RECENT_KEY]: next }, { type: 'global' });
  } catch {
    // ignore
  }
}

export function fxGetFavoriteEmojis() {
  try {
    const gv = apiGetVariables({ type: 'global' })?.[FX_EMOJI_FAV_KEY];
    if (Array.isArray(gv)) {
      fxFavoriteEmojisCache = gv.filter((k) => typeof k === 'string' && k);
      return fxFavoriteEmojisCache.slice();
    }
  } catch {
    // ignore
  }
  return Array.isArray(fxFavoriteEmojisCache) ? fxFavoriteEmojisCache.slice() : [];
}

export async function fxToggleFavoriteEmoji(fullKey) {
  if (!fullKey) return { added: false, list: fxGetFavoriteEmojis() };
  const cur = fxGetFavoriteEmojis();
  const exists = cur.includes(fullKey);
  const next = exists ? cur.filter((k) => k !== fullKey) : [fullKey, ...cur];
  fxFavoriteEmojisCache = next;
  try {
    await apiInsertOrAssignVariables({ [FX_EMOJI_FAV_KEY]: next }, { type: 'global' });
  } catch (e) {
    console.warn('[终端] 保存收藏表情失败', e);
  }
  return { added: !exists, list: next };
}

export function fxFindEmojiMeta(fullKey) {
  if (!fullKey) return null;
  const hit = emojiMetaByKey.get(fullKey);
  if (hit) return { ...hit };
  const fallbackUrl = fxOrigEmojiUrls[fullKey] || FEIXUN_DB.emojis[fullKey];
  if (fallbackUrl) {
    const dashIdx = fullKey.indexOf('-');
    return {
      fullKey,
      shortName: dashIdx > 0 ? fullKey.slice(dashIdx + 1) : fullKey,
      groupId: null,
      groupName: dashIdx > 0 ? fullKey.slice(0, dashIdx) : '',
      origUrl: fallbackUrl,
    };
  }
  return null;
}

export function fxGetManualEmojiGroups() {
  try {
    const arr = apiGetVariables({ type: 'chat' })?.[FX_EMOJI_MANUAL_KEY];
    return Array.isArray(arr) ? arr : [];
  } catch {
    return [];
  }
}

export async function fxSaveManualEmojiGroups(ids) {
  try {
    const uniq = [...new Set((ids || []).filter(Boolean))];
    await apiInsertOrAssignVariables({ [FX_EMOJI_MANUAL_KEY]: uniq }, { type: 'chat' });
  } catch (e) {
    console.warn('[终端] 保存手动解锁表情包失败', e);
  }
}

function readStoredEmojiMeta() {
  try {
    const gv = apiGetVariables({ type: 'global' })?.[FX_EMOJI_GV_KEY];
    return gv && typeof gv === 'object' ? gv : null;
  } catch {
    return null;
  }
}

export async function fxSyncEmojiMap(manual = false) {
  const now = Date.now();
  const stored = readStoredEmojiMeta();
  const syncedAt = Number(stored?._syncedAt || lastEmojiSyncAt || 0);
  if (!manual && stored && Array.isArray(stored.groups) && stored.groups.length > 0 && syncedAt > 0 && now - syncedAt < EMOJI_SYNC_TTL_MS) {
    return;
  }
  if (manual) uiHooks.setEmojiRefreshSpinning?.(true);
  try {
    const etag = !manual ? String(stored?._etag || fxEmojiMap?._etag || '') : '';
    const res = await fetchJson(manual ? `${FX_EMOJI_META_URL}?t=${now}` : FX_EMOJI_META_URL, {
      timeoutMs: 8000,
      cache: manual ? 'no-store' : 'default',
      ...(etag ? { etag } : {}),
      withMeta: true,
    });
    if (res?.notModified) {
      lastEmojiSyncAt = now;
      if (stored && Array.isArray(stored.groups) && stored.groups.length > 0) {
        const touched = { ...stored, _etag: res.etag || etag, _syncedAt: now };
        fxEmojiMap = touched;
        try { await apiInsertOrAssignVariables({ [FX_EMOJI_GV_KEY]: touched }, { type: 'global' }); } catch { /* ignore */ }
      }
      return;
    }
    const data = res?.data;
    if (!data || !Array.isArray(data.groups) || data.groups.length === 0) throw new Error('bad data');
    const changed =
      !fxEmojiMap ||
      fxEmojiMap.version !== data.version ||
      JSON.stringify(fxEmojiMap.groups) !== JSON.stringify(data.groups);
    const stamped = { ...data, _etag: res?.etag || '', _syncedAt: now };
    lastEmojiSyncAt = now;
    if (!changed) {
      if (!stored || !stored._syncedAt) {
        fxEmojiMap = stamped;
        try { await apiInsertOrAssignVariables({ [FX_EMOJI_GV_KEY]: stamped }, { type: 'global' }); } catch { /* ignore */ }
      }
      if (manual) notify('info', `表情包已是最新（${fxEmojiMap.version || '-'}）`);
      return;
    }
    const oldV = (fxEmojiMap && fxEmojiMap.version) || '-';
    fxEmojiMap = stamped;
    fxRebuildEmojiIndex();
    try {
      await apiInsertOrAssignVariables({ [FX_EMOJI_GV_KEY]: stamped }, { type: 'global' });
    } catch {
      // ignore
    }
    notify(
      'success',
      manual
        ? `检测到表情包更新，已同步 ${oldV} → ${data.version || '-'}`
        : `表情包配置已自动更新：${oldV} → ${data.version || '-'}`
    );
    if (uiHooks.isEmojiPanelVisible?.() && uiState.currentChatChar) {
      uiHooks.renderEmojiPanel(uiState.currentChatChar);
    }
  } catch (e) {
    console.warn('[终端] 远程表情包清单拉取失败，使用本地缓存/内嵌版', e.message || e);
    if (manual) notify('error', '无法连接表情包更新服务器，请稍后重试');
  } finally {
    if (manual) uiHooks.setEmojiRefreshSpinning?.(false);
  }
}

function fxGetRoverPresence(gender) {
  try {
    const sd = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data;
    if (!sd) return { isPlayer: false, isNpc: false };
    const player = sd['玩家'];
    const npc = sd['世界']?.['NPC漂泊者'];
    return {
      isPlayer: Boolean(player && player['是否是漂泊者'] === true && player['性别'] === gender),
      isNpc: Boolean(npc && npc['是否存在'] === true && npc['性别'] === gender),
    };
  } catch {
    return { isPlayer: false, isNpc: false };
  }
}

function fxMatchGroupTrigger(group, activeCharNames) {
  if (!group || !Array.isArray(group.triggers) || group.triggers.length === 0) return false;
  return group.triggers.some((t) =>
    activeCharNames.some((c) => c === t || (c && t && (c.includes(t) || t.includes(c))))
  );
}

export function fxGetActiveEmojiGroups(chatKey, explicitMembers = null) {
  const groups =
    fxEmojiMap && Array.isArray(fxEmojiMap.groups)
      ? fxEmojiMap.groups
      : FX_EMBEDDED_EMOJI_MAP.groups;
  const weight = Number(getCurrentPlotWeight() || 0);
  const manualSet = new Set(fxGetManualEmojiGroups());
  const isGroup = Boolean(chatKey && String(chatKey).startsWith('group_'));
  const rawMembers = isGroup
    ? (Array.isArray(explicitMembers)
        ? explicitMembers
        : getFeixunGroups()[chatKey]?.members || []
      ).filter((m) => m && m !== getPlayerName())
    : chatKey
      ? [chatKey]
      : [];
  const activeNames = [];
  rawMembers.forEach((m) => {
    activeNames.push(m);
    const dn = getDisplayName(m);
    if (dn && dn !== m) activeNames.push(dn);
  });

  const commonUnlocked = [];
  const playerMatched = [];
  const charMatched = [];
  const manualExtra = [];

  groups.forEach((g) => {
    if (!g || !Array.isArray(g.items) || g.items.length === 0) return;
    const isManual = manualSet.has(g.id);
    const weightOk = weight >= (Number(g.minWeight) || 0);

    if (g.roverGender) {
      const { isPlayer, isNpc } = fxGetRoverPresence(g.roverGender);
      const npcInChat = isNpc && rawMembers.some((m) => (g.triggers || []).includes(m));
      if (weightOk && isPlayer) playerMatched.push({ group: g, reason: '主角漂泊者' });
      else if (weightOk && npcInChat) charMatched.push({ group: g, reason: '当前角色' });
      else if (isManual) manualExtra.push({ group: g, reason: '手动解锁' });
      return;
    }

    if (g.type === 'character' || g.type === 'special') {
      if (fxMatchGroupTrigger(g, activeNames) && weightOk) {
        charMatched.push({ group: g, reason: g.type === 'special' ? '限定联动' : '当前角色' });
      } else if (isManual) {
        manualExtra.push({ group: g, reason: '手动解锁' });
      }
    } else if (weightOk) {
      commonUnlocked.push({ group: g, reason: '通用' });
    } else if (isManual) {
      manualExtra.push({ group: g, reason: '手动解锁' });
    }
  });

  return [...commonUnlocked, ...playerMatched, ...charMatched, ...manualExtra];
}

export function fxBuildEmojiPromptBlock(chatKey, explicitMembers = null, opts = {}) {
  const active = fxGetActiveEmojiGroups(chatKey, explicitMembers);
  if (active.length === 0) return '';
  const fmtHint = opts.plainTag
    ? '本次动态与评论仅允许使用以下已解锁的表情包（直接写入 [表情: 名称]，无需 <emoji> 标签，严禁自造未列出的表情包）：'
    : '本次飞讯回复仅允许使用以下已解锁的表情包（格式为 <emoji>[表情: 名称]</emoji>，严禁自造未列出的表情包）：';
  const selectRule = opts.plainTag
    ? '选图原则：按当下情绪自然挑选最贴合的一张；适当选用其他声骸、小动物等表情包，往往更能表达自己专属表情包传达不了的情绪。'
    : '选图原则：不必局限于自己专属的表情包，按当下情绪自然挑选最贴合的一张，且更倾向于优先选用阿布、咕咕河豚、波仔等声骸、小动物或吉祥物表情包。';
  const lines = [
    '<AVAILABLE_EMOJIS>',
    '说明：以下飞讯表情包均为对应角色或小动物、声骸、吉祥物的Q版形象，由先行公约制作并发行。',
    selectRule,
    fmtHint,
  ];
  active.forEach(({ group }) => {
    const listStr = group.items
      .map((it) => `[表情: ${fxNormalizeEmojiName(`${group.name}-${it.name}`)}]`)
      .join('、');
    lines.push(`- 【${group.name}】：${listStr}`);
  });
  lines.push('</AVAILABLE_EMOJIS>');
  return lines.join('\n');
}
