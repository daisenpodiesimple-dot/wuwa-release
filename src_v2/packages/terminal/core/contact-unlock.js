/**
 * @file contact-unlock.js
 * @description 飞讯联系人统一解锁判定（尊重 MVU 联系方式=false 锁定）与在场 NPC 自动入库
 */

import { getCompletedSideQuestsMap, isCompanionCompleted } from '../../../shared/contracts/companion.js';
import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import {
  getPlayerName,
  apiGetVariables,
  apiInsertOrAssignVariables,
} from './host-env.js';
import { uiState, uiHooks, withStoreLock } from './state.js';
import { getFeixunLogs } from './storage-config.js';
import { migrateAutoRoverContacts } from './rover-contact-migration.js';
import { captureMainlineChatScope, assertMainlineChatScope } from './mainline-chat-scope.js';
import { getStoryWeight, readMvuSnapshot } from './services/mvu-bridge.js';
import {
  getMvuRoleEntry,
  isRoverRoleToken,
  resolveBuiltinRoverKeyFromMvu,
  isCustomCharStoryUnlock,
} from './mvu-role-resolver.js';

const REGION_INFER_RULES = [
  ['华胥研究院', /华胥/],
  ['玄方地界', /玄方/],
  ['明庭', /明庭/],
  ['梦州', /梦州/],
  ['越州', /越州/],
  ['今州', /今州|瑝珑|乘霄|虹镇|边庭|归墟|虎口|怨鸟泽|无光之森|云陵谷|中曲台地|荒石高地|无明湾|祈池村/],
  ['黑海岸', /黑海岸|泰缇斯|blackshore/i],
  ['七丘', /七丘|桑古伊斯|卡庇托|呓语镇|四方殿/],
  ['拉古那', /拉古那|黎那汐塔|黎乔利|莉莉兰德|阿维纽林|悲叹|莫塔里|翡萨烈|银行街|隐海|埃弗拉德/],
  ['拉海洛', /拉海洛|星炬|罗伊|浮光林|坠剑湖|黯原|深空|天槎/],
  ['新联邦', /新联邦/],
  ['残星会', /残星会/],
  ['苇原', /苇原/],
];

/**
 * 根据地点描述推断标准地区标签；推不出时返回空字符串
 */
export function inferRegionTagFromPlace(placeText) {
  const text = String(placeText || '').trim();
  if (!text) return '';
  for (const [region, pattern] of REGION_INFER_RULES) {
    if (pattern.test(text)) return region;
  }
  return '';
}

function hasKeyInCollection(col, key) {
  if (!col) return false;
  if (typeof col.has === 'function') return col.has(key);
  if (Array.isArray(col)) return col.includes(key);
  return Boolean(col[key]);
}

/**
 * 统一联系人解锁判定：
 * 1. 联系方式 === true、手动强解、自定义角色、或已有聊天记录 → 解锁；
 * 2. 联系方式 === false 且无聊天记录（且未强解）→ 明确锁定（不再被 plotWeight 或 knownSet 覆盖）；
 * 3. 联系方式未显式设值（null / undefined）且主角是漂泊者 → 达到调整后版本主线/后日谈权重 或 已完成对应支线任务，均可解锁。
 */
export function isCharContactUnlocked(key, ctx) {
  const {
    data,
    mvuRoles,
    isRoverPlayer = true,
    plotWeight = 0,
    forcedUnlocks,
    customKeys,
    allLogs,
    completedCompanions,
    statData,
  } = ctx || {};

  const roleEntry = getMvuRoleEntry(mvuRoles, key, statData);
  const contactVal = roleEntry?.['联系方式'];
  const isForced = hasKeyInCollection(forcedUnlocks, key);
  const isCustom = hasKeyInCollection(customKeys, key);
  const logs = allLogs ? allLogs[key] : null;
  const hasLogs = Array.isArray(logs) && logs.length > 0;
  const customEntry = data || FEIXUN_DB.characters?.[key];
  const customNeedsStory = isCustom && isCustomCharStoryUnlock(key, customEntry);

  if (contactVal === true || isForced || (isCustom && !customNeedsStory) || hasLogs) return true;
  if (isCustom && customNeedsStory) return false;
  if (contactVal === false) return false;
  if (!isRoverPlayer) return false;
  if (plotWeight > (data?.plotWeight || 0)) return true;

  if (data?.companionKey) {
    const compStat =
      completedCompanions && typeof completedCompanions === 'object'
        ? { 剧情: { 已完成支线: completedCompanions } }
        : statData || readMvuSnapshot().statData;
    if (isCompanionCompleted(compStat, data.companionKey)) return true;
  }
  return false;
}

function findCustomKeyByNickname(charName, cCustom, gCustom) {
  for (const src of [cCustom, gCustom, FEIXUN_DB.characters]) {
    if (!src || typeof src !== 'object') continue;
    for (const [k, v] of Object.entries(src)) {
      if (v && typeof v.nickname === 'string' && v.nickname.trim() === charName) return k;
    }
  }
  return null;
}

/**
 * 扫描 MVU 角色表：
 * 1. 若存在未收录的在场 NPC 且已加飞讯（联系方式 === true），自动入库当前存档联系人；
 * 2. 对内置角色、自定义角色与新入库 NPC 统一做「联系方式 === true」差量比对，新增好友时弹出悬浮球气泡提醒。
 */
export async function syncMvuOnSceneNpcContacts(statDataOverride = null, { silent = false } = {}) {
  const scope = captureMainlineChatScope();
  await migrateAutoRoverContacts(statDataOverride || readMvuSnapshot().statData);
  assertMainlineChatScope(scope);
  return withStoreLock(async () => {
    assertMainlineChatScope(scope);
    try {
      const statData = statDataOverride || readMvuSnapshot().statData || null;
      const roles = statData?.['角色'];
      const chatVars = apiGetVariables({ type: 'chat' }) || {};
      const hasBaseline = Array.isArray(chatVars.fx_notified_contacts);
      if (!roles || typeof roles !== 'object') {
        if (silent && !hasBaseline && statData) {
          await apiInsertOrAssignVariables({ fx_notified_contacts: [] }, { type: 'chat' });
        }
        return [];
      }

      const playerName = String(getPlayerName() || '').trim();
      const cCustom = { ...(chatVars.fx_custom_chars || {}) };
      const gCustom = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};

      const mergedCustom = { ...gCustom, ...cCustom };
      const notifiedSet = new Set(hasBaseline ? chatVars.fx_notified_contacts : []);
      const allLogs = getFeixunLogs() || {};
      const forcedUnlocks = chatVars.fx_forced_unlocks || {};
      const isRoverPlayer = statData?.['玩家']?.['是否是漂泊者'] !== false;
      const plotWeight = getStoryWeight(statData);
      const worldPlace = statData?.['世界']?.['所在地点'] || '';
      const addedNpcNames = [];
      const newlyNotified = [];

      if (!hasBaseline) {
        const unlockCtx = {
          mvuRoles: roles,
          isRoverPlayer,
          plotWeight,
          forcedUnlocks,
          customKeys: mergedCustom,
          allLogs,
          completedCompanions: getCompletedSideQuestsMap(statData),
          statData,
        };
        for (const [k, data] of Object.entries(FEIXUN_DB.characters || {})) {
          if (isCharContactUnlocked(k, { ...unlockCtx, data })) notifiedSet.add(k);
        }
        for (const [k, data] of Object.entries(mergedCustom)) {
          if (isCharContactUnlocked(k, { ...unlockCtx, data: data || FEIXUN_DB.characters[k] })) {
            notifiedSet.add(k);
          }
        }
      }

      for (const [rawKey, role] of Object.entries(roles)) {
        const charName = String(rawKey || '').trim();
        if (!charName || !role || typeof role !== 'object') continue;
        if (charName === playerName) continue;

        if (isRoverRoleToken(charName)) {
          const roverKey = resolveBuiltinRoverKeyFromMvu(charName, role, statData);
          if (roverKey && role['联系方式'] === true && !notifiedSet.has(roverKey)) {
            notifiedSet.add(roverKey);
            if (hasBaseline && !silent) newlyNotified.push(roverKey);
          }
          continue;
        }

        const nickMatchedKey =
          FEIXUN_DB.characters[charName] || cCustom[charName] || gCustom[charName]
            ? charName
            : findCustomKeyByNickname(charName, cCustom, gCustom);
        const targetKey = nickMatchedKey || charName;
        const isKnownChar = Boolean(
          FEIXUN_DB.characters[targetKey] || cCustom[targetKey] || gCustom[targetKey]
        );
        if (!isKnownChar) {
          if (role['是否在场'] !== true || role['联系方式'] !== true) continue;
          const rawGender = String(role['性别'] || '').trim();
          const gender = ['女', '男', '未知'].includes(rawGender) ? rawGender : '未知';
          const region =
            inferRegionTagFromPlace(role['所在地']) ||
            inferRegionTagFromPlace(worldPlace) ||
            '';
          const newChar = {
            name: charName,
            gender,
            avatar: getDefaultAvatarBase64(),
            signature: '',
            plotWeight: 1,
            autoFromMvu: true,
            ...(region ? { regions: [region] } : {}),
          };
          FEIXUN_DB.characters[charName] = newChar;
          cCustom[charName] = newChar;
          addedNpcNames.push(charName);
          if (!notifiedSet.has(charName)) {
            notifiedSet.add(charName);
            if (hasBaseline && !silent) newlyNotified.push(charName);
          }
          continue;
        }

        if (role['联系方式'] === true && !notifiedSet.has(targetKey)) {
          notifiedSet.add(targetKey);
          if (hasBaseline && !silent) newlyNotified.push(targetKey);
        }
      }

      const patch = {};
      if (addedNpcNames.length > 0) patch.fx_custom_chars = cCustom;
      if (!hasBaseline || newlyNotified.length > 0 || addedNpcNames.length > 0) {
        patch.fx_notified_contacts = Array.from(notifiedSet);
      }
      if (Object.keys(patch).length > 0) {
        await apiInsertOrAssignVariables(patch, { type: 'chat' });
        assertMainlineChatScope(scope);
      }
      if ((addedNpcNames.length > 0 || newlyNotified.length > 0) && !uiState.currentChatChar) {
        uiHooks.buildContactList();
      }
      if (!silent && newlyNotified.length > 0 && typeof uiHooks.showBallNotify === 'function') {
        const latest = newlyNotified[newlyNotified.length - 1];
        const latestLabel = latest.startsWith('漂泊者')
          ? '漂泊者'
          : FEIXUN_DB.characters[latest]?.nickname || latest;
        uiHooks.showBallNotify({
          kind: 'contact',
          title: '新增联系人',
          body: newlyNotified.length > 1
            ? `已添加「${latestLabel}」等 ${newlyNotified.length} 位联系人到飞讯`
            : `已添加「${latestLabel}」到飞讯`,
          targetType: 'chat',
          targetKey: latest,
        });
      }
      return newlyNotified;
    } catch (err) {
      console.warn('[终端] 同步联系人与加好友提醒失败', err);
      return [];
    }
  });
}

export function getLogsSnapshot() {
  return getFeixunLogs() || {};
}
