/**
 * @file worldbook-sync.js
 * @description 飞讯聊天记录世界书无缝注入与路由分发引擎（含实书存在性核验与切聊脏词条清理）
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
} from './time-quote.js';
import { syncAllPendingFeixunRecords } from './physical-sync.js';
import { buildMomentsMainlineDigest } from './moments-planner.js';

let lastCheckedUid = null;
let isCleaningWb = false;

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

export async function checkAndCleanDirtyWorldbook() {
  if (isCleaningWb) return;
  try {
    const chatVars = apiGetVariables({ type: 'chat' }) || {};
    let chatUid = chatVars.fx_wb_uid;
    if (chatUid && lastCheckedUid === chatUid) return;

    isCleaningWb = true;
    if (!chatUid) {
      chatUid = generateUUID();
      await apiInsertOrAssignVariables({ fx_wb_uid: chatUid }, { type: 'chat' });
    }

    const expectedName = `[chat_history]_${chatUid}`;
    const cfg = getFxGlobalConfig();
    const targetWb = fxResolveTargetWb();
    const updateWb = resolveApiFn('updateWorldbookWith');

    if (targetWb && updateWb) {
      let hasDirty = false;
      let hasCurrentEntry = false;

      await updateWb(targetWb, (worldbook) => {
        const cleanedWb = worldbook.filter((entry) => {
          if (entry && entry.name && entry.name.startsWith('[chat_history]_')) {
            if (entry.name !== expectedName) {
              hasDirty = true;
              return false;
            }
            hasCurrentEntry = true;
          }
          return true;
        });
        return hasDirty ? cleanedWb : worldbook;
      });

      if (
        (cfg.inject_mode === 'worldbook' || cfg.inject_mode === 'both') &&
        (!hasCurrentEntry || hasDirty)
      ) {
        await syncFeixunToWorldbook();
        notify('info', '检测到对话切换，已自动替换新的世界书聊天记录。');
      }
    }

    lastCheckedUid = chatUid;
  } catch (e) {
    console.error('[终端] 脏数据校验失败', e);
  } finally {
    isCleaningWb = false;
  }
}

export async function removeFeixunWorldbook() {
  try {
    const chatVars = apiGetVariables({ type: 'chat' }) || {};
    const chatUid = chatVars.fx_wb_uid;
    if (!chatUid) return;
    const entryName = `[chat_history]_${chatUid}`;
    const targetWb = fxResolveTargetWb();
    const updateWb = resolveApiFn('updateWorldbookWith');
    if (targetWb && updateWb) {
      await updateWb(targetWb, (worldbook) =>
        worldbook.filter((entry) => entry.name !== entryName)
      );
      sharedQueue.lastWbSyncSig = null;
    }
  } catch {
    // ignore
  }
}

export async function syncFeixunToWorldbook() {
  try {
    const chatVars = apiGetVariables({ type: 'chat' }) || {};
    let chatUid = chatVars.fx_wb_uid;
    if (!chatUid) {
      chatUid = generateUUID();
      await apiInsertOrAssignVariables({ fx_wb_uid: chatUid }, { type: 'chat' });
    }
    const entryName = `[chat_history]_${chatUid}`;
    const cfg = getFxGlobalConfig();
    const allLogs = getFeixunLogs();
    const allSummaries = getFxSummaries();

    let hasData = false;
    let contentStr = '---\n<Feixun_Chat_History>\n# 飞讯聊天记录\n\n';
    Object.keys(allLogs).forEach((charKey) => {
      if (sharedQueue.maskedCharKey === charKey) return;
      const logs = allLogs[charKey];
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
      const recentLogs = logs.slice(-retainCount);
      contentStr += '[近期通讯记录]\n';
      if (recentLogs.length > 0) {
        recentLogs.forEach((m) => {
          if (m.type === 'poke') {
            contentStr += `[${m.gameTime}] 系统: ${fxWashEmojiTags(m.content)}\n`;
          } else {
            contentStr += `[${m.gameTime}] ${getDisplayName(m.senderName)}${fxFormatQuoteForPrompt(m.replyTo)}: ${fxWashEmojiTags(m.content)}\n`;
          }
        });
      } else {
        contentStr += '无\n';
      }
      contentStr += '\n';
    });
    // 仅当「飞讯正文联动」关闭时，才由世界书同步通道兜底承载好友动态摘要，杜绝双重重复注入
    if (cfg.mainline_linkage?.enabled === false) {
      const momentsDigest = buildMomentsMainlineDigest();
      if (momentsDigest) {
        hasData = true;
        contentStr += `${momentsDigest}\n\n`;
      }
    }
    contentStr += '</Feixun_Chat_History>\n---';

    if (!hasData) return;

    const targetWb = fxResolveTargetWb();
    const updateWb = resolveApiFn('updateWorldbookWith');
    if (!targetWb || !updateWb) return;

    const targetDepth = Math.max(0, Math.min(20, cfg.inject_depth ?? 4));
    const syncSig = `${targetWb}|${entryName}|${targetDepth}|${contentStr}`;
    if (sharedQueue.lastWbSyncSig === syncSig) return;

    await updateWb(targetWb, (worldbook) => {
      const existingIdx = worldbook.findIndex((entry) => entry.name === entryName);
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
        content: contentStr,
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
    sharedQueue.lastWbSyncSig = syncSig;
  } catch (e) {
    console.error('[终端] 世界书同步失败', e);
  }
}

export async function syncMomentsToWorldbookIfNeeded() {
  const cfg = getFxGlobalConfig();
  if (cfg.mainline_linkage?.enabled !== false) return;
  if (cfg.inject_mode === 'worldbook' || cfg.inject_mode === 'both') {
    await syncFeixunToWorldbook();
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
    await syncAllPendingFeixunRecords();
  }
}
