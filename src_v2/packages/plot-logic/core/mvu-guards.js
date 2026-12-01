/**
 * @file mvu-guards.js
 * @description MVU 变量更新防篡改守卫（离场女性角色字段锁定 + NPC漂泊者 AI 篡改拦截）
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { cloneDeep, getHostWin, setByPath } from './host-env.js';

/**
 * 读取状态栏写入的用户主动编辑 NPC 漂泊者时间戳（兼容当前窗口与顶层宿主窗口）
 */
function getRecentUserNpcEditTimestamp() {
  const key = ALLOWED_GLOBAL_KEYS.FX_USER_NPC_EDIT;
  let ts = 0;
  try {
    if (typeof window !== 'undefined' && Number(window[key]) > ts) ts = Number(window[key]);
  } catch {
    // ignore
  }
  try {
    const hostWin = getHostWin();
    if (hostWin && Number(hostWin[key]) > ts) ts = Number(hostWin[key]);
  } catch {
    // ignore
  }
  return ts;
}

/**
 * 在 `Mvu.events.VARIABLE_UPDATE_ENDED` 中执行离场女性角色保护与 NPC 漂泊者防篡改拦截
 * @param {Record<string, any>} vars
 * @param {Record<string, any>} oldVars
 */
export function protectMvuVariablesOnUpdate(vars, oldVars) {
  // 1. 离场女性角色字段防清空保护
  try {
    const oldChars = oldVars?.stat_data?.女性角色;
    const newChars = vars?.stat_data?.女性角色;
    if (oldChars && newChars) {
      const oldNames = Object.keys(oldChars);
      Object.keys(newChars).forEach((newName) => {
        const matchedOldName = oldNames.find((oldKey) => oldKey === newName);
        if (!matchedOldName) return;
        const oldCharData = oldChars[matchedOldName];
        if (!oldCharData || typeof oldCharData !== 'object') return;
        const wasPresent = oldCharData.是否在场 === true;
        if (wasPresent) return;

        const newCharData = newChars[newName];
        const isBecomingPresent = newCharData?.是否在场 === true;
        if (isBecomingPresent) {
          const restoredChar = cloneDeep(oldCharData);
          restoredChar.是否在场 = true;
          if (newCharData) {
            if (newCharData.额外信息 && newCharData.额外信息.内心想法 !== undefined) {
              setByPath(restoredChar, '额外信息.内心想法', newCharData.额外信息.内心想法);
            }
            if (newCharData.当前穿着) {
              restoredChar.当前穿着 = cloneDeep(newCharData.当前穿着);
            }
            if (newCharData.物品 !== undefined) {
              restoredChar.物品 = newCharData.物品;
            }
            if (newCharData.好感度 !== undefined) {
              restoredChar.好感度 = newCharData.好感度;
            }
          }
          vars.stat_data.女性角色[newName] = restoredChar;
        } else {
          // 不在场 → 仍不在场：仅放行好感度变动
          const restoredChar = cloneDeep(oldCharData);
          if (newCharData?.好感度 !== undefined) {
            restoredChar.好感度 = newCharData.好感度;
          }
          vars.stat_data.女性角色[newName] = restoredChar;
        }
      });
    }
  } catch (err) {
    console.warn('[StoryCtrl] 女性角色保护异常', err);
  }

  // 2. NPC 漂泊者保护（仅放行状态栏 3 秒时间窗内的用户主动编辑）
  try {
    const oldNpc = oldVars?.stat_data?.NPC漂泊者;
    const newNpc = vars?.stat_data?.NPC漂泊者;
    if (oldNpc && newNpc && JSON.stringify(oldNpc) !== JSON.stringify(newNpc)) {
      const userEditTs = getRecentUserNpcEditTimestamp();
      const isUserEdit = userEditTs && Date.now() - userEditTs < 3000;
      if (!isUserEdit) {
        console.warn('[StoryCtrl] 拦截 AI 修改 NPC漂泊者，已还原:', newNpc, '->', oldNpc);
        vars.stat_data.NPC漂泊者 = cloneDeep(oldNpc);
      }
    }
  } catch (err) {
    console.warn('[StoryCtrl] NPC漂泊者拦截异常', err);
  }
}
