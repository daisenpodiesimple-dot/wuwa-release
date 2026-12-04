/**
 * @file v1-migration-flow.js
 * @description 剧情控制台侧 V1 → V2 旧版变量结构自动检测、弹窗确认与落盘流程
 */

import { isV1StatData, migrateV1ToV2 } from '../../../shared/migration/v1-to-v2.js';
import {
  confirmDialog,
  getCurrentDepth,
  getHostWin,
  readMvuMessage,
  replaceMvuMessage,
  toast,
} from './host-env.js';
import { calculateStoryLogic } from './story-calculator.js';
import { syncInjections } from './prompt-injections.js';
import { plotRuntimeState } from './manual-actions.js';

let isMigrating = false;
const dismissedChatKeys = new Set();

function resolveCurrentChatKey(statData) {
  try {
    const hostWin = getHostWin();
    const st = globalThis.SillyTavern || hostWin?.SillyTavern;
    const ctx = typeof st?.getContext === 'function' ? st.getContext() : null;
    if (ctx && ctx.chatId) return `chat:${ctx.chatId}`;
    const getChatId =
      typeof getCurrentChatId === 'function' ? getCurrentChatId : hostWin?.getCurrentChatId;
    if (typeof getChatId === 'function') {
      const id = getChatId();
      if (id) return `chat:${id}`;
    }
  } catch {
    // ignore
  }
  const depth = getCurrentDepth();
  const time = String(statData?.当前时间 || '');
  const loc = String(statData?.所在地点 || '');
  return `fallback:${depth}:${time}:${loc}`;
}

/**
 * 检测最新楼层是否为 V1 旧版变量；若命中则弹窗询问用户是否自动迁移至 V2
 * @param {{ onUiUpdate?: (data: Record<string, any>) => void, isDisposed?: () => boolean }} [hooks]
 * @param {{ trigger?: string }} [options]
 * @returns {Promise<{ migrated: boolean, reason?: string }>}
 */
export async function checkAndPromptV1Migration(hooks = {}, options = {}) {
  if (isMigrating || hooks.isDisposed?.() || plotRuntimeState.isLogicUpdating) {
    return { migrated: false, reason: 'busy' };
  }

  let mvuData;
  try {
    mvuData = await readMvuMessage(-1);
  } catch (err) {
    console.warn('[WuWa Migration] 读取最新楼层变量失败:', err);
    return { migrated: false, reason: 'read-error' };
  }

  const statData = mvuData?.stat_data;
  if (!isV1StatData(statData)) {
    return { migrated: false, reason: 'not-v1' };
  }

  const chatKey = resolveCurrentChatKey(statData);
  if (dismissedChatKeys.has(chatKey)) {
    return { migrated: false, reason: 'dismissed' };
  }

  isMigrating = true;
  try {
    const roleCount =
      statData.女性角色 && typeof statData.女性角色 === 'object'
        ? Object.keys(statData.女性角色).length
        : 0;
    const storyTitle = statData.剧情显示 || '未知章节';
    const promptMsg = [
      '【旧版变量结构检测 (V1 → V2)】',
      '检测到当前存档仍在使用旧版 (V1) 变量格式，直接运行可能导致 V2 状态栏与脚本异常。',
      '',
      `• 当前剧情：${storyTitle}`,
      `• 已收录角色：${roleCount} 位`,
      '',
      '点击 [确定] 自动迁移当前最新楼层变量至 V2 结构（历史楼层保持原样，可随时回滚）。',
      '点击 [取消] 跳过迁移（本次会话不再对该存档重复提示）。',
    ].join('\n');

    const confirmed = confirmDialog(promptMsg);
    if (!confirmed) {
      dismissedChatKeys.add(chatKey);
      toast('info', '已跳过旧版变量迁移（本次会话不再重复提示）');
      return { migrated: false, reason: 'user-cancelled' };
    }

    if (hooks.isDisposed?.()) {
      return { migrated: false, reason: 'disposed' };
    }

    plotRuntimeState.isLogicUpdating = true;
    try {
      const freshMvuData = await readMvuMessage(-1);
      if (!freshMvuData?.stat_data || !isV1StatData(freshMvuData.stat_data)) {
        return { migrated: false, reason: 'already-updated' };
      }

      const migratedStat = migrateV1ToV2(freshMvuData.stat_data);
      const processedStat = calculateStoryLogic(migratedStat);
      freshMvuData.stat_data = processedStat;

      await replaceMvuMessage(freshMvuData, -1);
      syncInjections(processedStat);
      hooks.onUiUpdate?.(processedStat);

      console.log(
        `[WuWa Migration] V1 → V2 迁移完成 (trigger=${options.trigger || 'unknown'}, roles=${roleCount})`
      );
      toast('success', '旧版变量已自动迁移至 V2 结构！');
      return { migrated: true };
    } finally {
      plotRuntimeState.isLogicUpdating = false;
    }
  } catch (err) {
    console.error('[WuWa Migration] 迁移执行异常:', err);
    toast('error', `旧版变量迁移失败：${err?.message || err}`);
    return { migrated: false, reason: 'error' };
  } finally {
    isMigrating = false;
  }
}
