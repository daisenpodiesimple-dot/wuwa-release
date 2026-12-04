/**
 * @file worldbook-sync.js
 * @description 终端世界书统一同步引擎：飞讯聊天记录 / 好友动态 / 索拉论坛共用一套写入、更新、深度控制与空记录自动卸载机制
 */

import {
  notify,
  generateUUID,
  resolveApiFn,
  apiGetVariables,
  apiInsertOrAssignVariables,
} from './host-env.js';
import { sharedQueue } from './state.js';
import {
  getFxGlobalConfig,
  getFeixunLogs,
  getFxSummaries,
} from './storage-config.js';
import {
  getDisplayName,
  fxFormatQuoteForPrompt,
  fxWashEmojiTags,
  isPostludeModeActive,
} from './time-quote.js';
import { syncAllPendingFeixunRecords } from './physical-sync.js';
import { getMomentsConfig } from './moments-store.js';
import { buildMomentsMainlineDigest } from './moments-planner.js';
import { getForumConfig } from './forum-store.js';
import { buildForumMainlineDigest } from './forum-planner.js';
import { getBountyConfig, buildBountyMainlineDigest } from './bounty-store.js';
import { formatRedPacketContextLine, isRedPacketClaimNotice } from './redpacket-reaction.js';

const WB_PREFIX_FEIXUN = '[chat_history]_';
const WB_PREFIX_MOMENTS = '[moments_history]_';
const WB_PREFIX_FORUM = '[forum_history]_';
const WB_PREFIX_BOUNTY = '[bounty_active]_';
const ALL_SCOPED_PREFIXES = [WB_PREFIX_FEIXUN, WB_PREFIX_MOMENTS, WB_PREFIX_FORUM, WB_PREFIX_BOUNTY];

let lastCheckedUid = null;
let isCleaningWb = false;

function getWbSigMap() {
  if (!sharedQueue.wbSyncSigs || typeof sharedQueue.wbSyncSigs !== 'object') {
    sharedQueue.wbSyncSigs = {};
  }
  return sharedQueue.wbSyncSigs;
}

export function resetWorldbookSyncCache() {
  sharedQueue.wbSyncSigs = {};
  sharedQueue.lastWbSyncSig = null;
}

export function fxResolveTargetWb() {
  const getCharWb = resolveApiFn('getCharWorldbookNames');
  const getWbNames = resolveApiFn('getWorldbookNames');
  if (!getCharWb) return null;
  const charWbs = getCharWb('current');
  const candidate =
    (charWbs && charWbs.primary) ||
    (charWbs && charWbs.additional && charWbs.additional.length ? charWbs.additional[0] : null);
  if (!candidate) return null;
  try {
    if (getWbNames && !getWbNames().includes(candidate)) return null;
  } catch {
    return null;
  }
  return candidate;
}

async function ensureChatWbUid() {
  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  let chatUid = chatVars.fx_wb_uid;
  if (!chatUid) {
    chatUid = generateUUID();
    await apiInsertOrAssignVariables({ fx_wb_uid: chatUid }, { type: 'chat' });
  }
  return chatUid;
}

/**
 * 统一的「按聊天存档隔离」世界书条目同步核心函数：
 * - 飞讯聊天记录 / 好友动态 / 索拉论坛均调用此函数
 * - enabled && content 有值时：按指定 depth 写入或更新蓝灯常驻条目
 * - 关闭开关或当前存档无内容时：自动从世界书卸载对应条目，不留空壳
 */
export async function syncScopedWorldbookEntry({
  prefix,
  content,
  depth = 4,
  enabled = true,
  sigKey = prefix,
  chatUid = null,
}) {
  try {
    const uid = chatUid || (await ensureChatWbUid());
    if (!uid) return false;
    const entryName = `${prefix}${uid}`;
    const targetWb = fxResolveTargetWb();
    const updateWb = resolveApiFn('updateWorldbookWith');
    if (!targetWb || !updateWb) return false;

    const sigMap = getWbSigMap();
    const cleanContent = enabled ? String(content || '').trim() : '';

    if (!cleanContent) {
      const removedSig = `${targetWb}|${entryName}|__REMOVED__`;
      if (sigMap[sigKey] === removedSig) return false;
      let removed = false;
      await updateWb(targetWb, (worldbook) => {
        const next = worldbook.filter((entry) => {
          if (entry && entry.name === entryName) {
            removed = true;
            return false;
          }
          return true;
        });
        return removed ? next : worldbook;
      });
      sigMap[sigKey] = removedSig;
      if (sigKey === 'feixun') sharedQueue.lastWbSyncSig = null;
      return removed;
    }

    const targetDepth = Math.max(0, Math.min(20, Math.round(Number(depth) || 0)));
    const syncSig = `${targetWb}|${entryName}|${targetDepth}|${cleanContent}`;
    if (sigMap[sigKey] === syncSig) return false;

    await updateWb(targetWb, (worldbook) => {
      const existingIdx = worldbook.findIndex((entry) => entry && entry.name === entryName);
      const newEntry = {
        name: entryName,
        enabled: true,
        strategy: {
          type: 'constant',
          keys: [],
          keys_secondary: { logic: 'and_any', keys: [] },
          scan_depth: 'same_as_global',
        },
        position: { type: 'at_depth', depth: targetDepth, role: 'system' },
        content: cleanContent,
        probability: 100,
        recursion: { prevent_incoming: false, prevent_outgoing: false, delay_until: null },
        effect: { sticky: null, cooldown: null, delay: null },
      };
      if (existingIdx !== -1) {
        newEntry.uid = worldbook[existingIdx].uid;
        worldbook[existingIdx] = newEntry;
      } else {
        worldbook.push(newEntry);
      }
      return worldbook;
    });
    sigMap[sigKey] = syncSig;
    if (sigKey === 'feixun') sharedQueue.lastWbSyncSig = syncSig;
    return true;
  } catch (e) {
    console.error(`[终端] 世界书同步失败 (${prefix}):`, e);
    return false;
  }
}

export async function removeFeixunWorldbook() {
  const chatUid = apiGetVariables({ type: 'chat' })?.fx_wb_uid;
  if (!chatUid) return;
  await syncScopedWorldbookEntry({
    prefix: WB_PREFIX_FEIXUN,
    content: '',
    enabled: false,
    sigKey: 'feixun',
    chatUid,
  });
}

export async function syncFeixunToWorldbook(chatUid = null) {
  const cfg = getFxGlobalConfig();
  const useWb = cfg.inject_mode === 'worldbook' || cfg.inject_mode === 'both';
  if (!useWb) {
    return syncScopedWorldbookEntry({
      prefix: WB_PREFIX_FEIXUN,
      content: '',
      enabled: false,
      sigKey: 'feixun',
      chatUid,
    });
  }

  const allLogs = getFeixunLogs();
  const allSummaries = getFxSummaries();
  let hasData = false;
  let contentStr = '---\n<Feixun_Chat_History>\n# 飞讯聊天记录\n\n';
  Object.keys(allLogs).forEach((charKey) => {
    if (sharedQueue.maskedCharKey === charKey) return;
    const logs = (allLogs[charKey] || []).filter((m) => m && m.type !== 'proactive_error');
    if (!logs || logs.length === 0) return;
    hasData = true;
    const displayName = getDisplayName(charKey);
    const isGroup = charKey.startsWith('group_');
    contentStr += `【${isGroup ? '群聊频道' : '私聊频道'}：${displayName}】\n`;
    const summaries = allSummaries[charKey] || [];
    if (summaries.length > 0) {
      contentStr += '[前期记忆摘要]\n';
      summaries.forEach((sum) => {
        contentStr += `- [${sum.startTime} ~ ${sum.endTime}] ${sum.content}\n`;
      });
    }
    const retainCount = cfg.retain_raw_count;
    const recentLogs = logs.filter((m) => !isRedPacketClaimNotice(m)).slice(-retainCount);
    contentStr += '[近期通讯记录]\n';
    if (recentLogs.length > 0) {
      recentLogs.forEach((m) => {
        if (m.type === 'poke') {
          contentStr += `[${m.gameTime}] 系统: ${fxWashEmojiTags(m.content)}\n`;
        } else {
          const body =
            m.type === 'redpacket' && m.redpacket
              ? formatRedPacketContextLine(m, charKey)
              : fxWashEmojiTags(m.content);
          contentStr += `[${m.gameTime}] ${getDisplayName(m.senderName)}${fxFormatQuoteForPrompt(m.replyTo)}: ${body}\n`;
        }
      });
    } else {
      contentStr += '无\n';
    }
    contentStr += '\n';
  });
  contentStr += '</Feixun_Chat_History>\n---';

  return syncScopedWorldbookEntry({
    prefix: WB_PREFIX_FEIXUN,
    content: hasData ? contentStr : '',
    depth: cfg.inject_depth ?? 4,
    enabled: true,
    sigKey: 'feixun',
    chatUid,
  });
}

export async function syncMomentsToWorldbook(chatUid = null) {
  const mCfg = getMomentsConfig();
  const enabled = mCfg.sync_to_mainline !== false;
  const digest = enabled ? buildMomentsMainlineDigest() : '';
  const content = digest ? `---\n<Feixun_Moments_History>\n${digest}\n</Feixun_Moments_History>\n---` : '';
  return syncScopedWorldbookEntry({
    prefix: WB_PREFIX_MOMENTS,
    content,
    depth: mCfg.sync_depth ?? 4,
    enabled,
    sigKey: 'moments',
    chatUid,
  });
}

export async function syncForumToWorldbook(chatUid = null) {
  const fCfg = getForumConfig();
  const enabled = fCfg.sync_to_mainline !== false;
  const digest = enabled ? buildForumMainlineDigest() : '';
  const content = digest ? `---\n<Solaris_Forum_History>\n${digest}\n</Solaris_Forum_History>\n---` : '';
  return syncScopedWorldbookEntry({
    prefix: WB_PREFIX_FORUM,
    content,
    depth: fCfg.sync_depth ?? 4,
    enabled,
    sigKey: 'forum',
    chatUid,
  });
}

export async function syncBountyToWorldbook(chatUid = null) {
  const bCfg = getBountyConfig();
  const enabled = bCfg.sync_to_mainline !== false && isPostludeModeActive();
  const digest = enabled ? buildBountyMainlineDigest() : '';
  const content = digest ? `---\n<Active_Region_Bounties>\n${digest}\n</Active_Region_Bounties>\n---` : '';
  return syncScopedWorldbookEntry({
    prefix: WB_PREFIX_BOUNTY,
    content,
    depth: bCfg.sync_depth ?? 4,
    enabled,
    sigKey: 'bounty',
    chatUid,
  });
}

/** 供动态、论坛与委托改动后调用：同步对应的独立世界书条目（无内容或关闭时自动卸载） */
export async function syncMomentsToWorldbookIfNeeded() {
  const chatUid = await ensureChatWbUid();
  await syncMomentsToWorldbook(chatUid);
  await syncForumToWorldbook(chatUid);
  await syncBountyToWorldbook(chatUid);
}

/**
 * 切聊天 / 启动心跳校验：
 * 1. 清理世界书中所有属于旧存档的飞讯/动态/论坛脏条目
 * 2. 对当前存档按实际数据与设置，统一同步或卸载飞讯、动态、论坛三个世界书条目
 */
export async function checkAndCleanDirtyWorldbook(forceRecheck = false) {
  if (isCleaningWb) return;
  try {
    const chatVars = apiGetVariables({ type: 'chat' }) || {};
    let chatUid = chatVars.fx_wb_uid;
    if (!forceRecheck && chatUid && lastCheckedUid === chatUid) return;

    isCleaningWb = true;
    if (!chatUid) {
      chatUid = generateUUID();
      await apiInsertOrAssignVariables({ fx_wb_uid: chatUid }, { type: 'chat' });
    }

    const expectedNames = new Set(ALL_SCOPED_PREFIXES.map((p) => `${p}${chatUid}`));
    const targetWb = fxResolveTargetWb();
    const updateWb = resolveApiFn('updateWorldbookWith');

    if (targetWb && updateWb) {
      let hasDirty = false;
      await updateWb(targetWb, (worldbook) => {
        const cleanedWb = worldbook.filter((entry) => {
          const name = String(entry?.name || '');
          const isScoped = ALL_SCOPED_PREFIXES.some((p) => name.startsWith(p));
          if (isScoped && !expectedNames.has(name)) {
            hasDirty = true;
            return false;
          }
          return true;
        });
        return hasDirty ? cleanedWb : worldbook;
      });

      resetWorldbookSyncCache();
      const [fxChanged, momChanged, frmChanged, btyChanged] = await Promise.all([
        syncFeixunToWorldbook(chatUid),
        syncMomentsToWorldbook(chatUid),
        syncForumToWorldbook(chatUid),
        syncBountyToWorldbook(chatUid),
      ]);
      if (hasDirty && (fxChanged || momChanged || frmChanged || btyChanged)) {
        notify('info', '检测到对话切换，已自动同步当前存档的终端世界书记录。');
      }
    }

    lastCheckedUid = chatUid;
  } catch (e) {
    console.error('[终端] 世界书脏数据校验失败', e);
  } finally {
    isCleaningWb = false;
  }
}

export async function dispatchFeixunSync() {
  const cfg = getFxGlobalConfig();
  if (cfg.inject_mode === 'both') {
    await syncFeixunToWorldbook();
    await syncAllPendingFeixunRecords();
  } else if (cfg.inject_mode === 'worldbook') {
    await syncFeixunToWorldbook();
  } else {
    await removeFeixunWorldbook();
    await syncAllPendingFeixunRecords();
  }
  await syncMomentsToWorldbookIfNeeded();
}
