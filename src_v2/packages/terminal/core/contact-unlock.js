/**
 * @file contact-unlock.js
 * @description 飞讯联系人统一解锁判定（尊重 MVU 联系方式=false 锁定）与在场 NPC 自动入库
 */

import { FEIXUN_DB, getDefaultAvatarBase64 } from '../data/feixun-db.js';
import {
  getPlayerName,
  apiGetVariables,
  apiInsertOrAssignVariables,
} from './host-env.js';
import { uiState, uiHooks } from './state.js';
import { getFeixunLogs } from './storage-config.js';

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
 * 3. 联系方式未显式设值（null / undefined）且主角是漂泊者 → 按剧情权重自动解锁过往熟人。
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
  } = ctx || {};

  const contactVal = mvuRoles?.[key]?.['联系方式'];
  const isForced = hasKeyInCollection(forcedUnlocks, key);
  const isCustom = hasKeyInCollection(customKeys, key);
  const logs = allLogs ? allLogs[key] : null;
  const hasLogs = Array.isArray(logs) && logs.length > 0;

  if (contactVal === true || isForced || isCustom || hasLogs) return true;
  if (contactVal === false) return false;
  return Boolean(isRoverPlayer && plotWeight > (data?.plotWeight || 0));
}

/**
 * 扫描 MVU 角色表：若存在未收录的在场 NPC 且已加飞讯（联系方式 === true），
 * 自动以角色名、性别、推断地区（角色所在地 → 主角所在地 → 留空）添加到当前存档飞讯联系人。
 */
export async function syncMvuOnSceneNpcContacts(statDataOverride = null) {
  try {
    const statData =
      statDataOverride || apiGetVariables({ type: 'message', message_id: -1 })?.stat_data || null;
    const roles = statData?.['角色'];
    if (!roles || typeof roles !== 'object') return [];

    const playerName = String(getPlayerName() || '').trim();
    const chatVars = apiGetVariables({ type: 'chat' }) || {};
    const cCustom = { ...(chatVars.fx_custom_chars || {}) };
    const gCustom = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};
    const worldPlace = statData?.['世界']?.['所在地点'] || '';
    const addedNames = [];

    for (const [rawKey, role] of Object.entries(roles)) {
      const charName = String(rawKey || '').trim();
      if (!charName || !role || typeof role !== 'object') continue;
      if (charName === playerName || charName === '漂泊者（男）' || charName === '漂泊者（女）') continue;
      if (FEIXUN_DB.characters[charName] || cCustom[charName] || gCustom[charName]) continue;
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
      addedNames.push(charName);
    }

    if (addedNames.length === 0) return [];

    await apiInsertOrAssignVariables({ fx_custom_chars: cCustom }, { type: 'chat' });
    if (!uiState.currentChatChar) uiHooks.buildContactList();
    if (typeof uiHooks.showBallNotify === 'function') {
      const latest = addedNames[addedNames.length - 1];
      uiHooks.showBallNotify({
        kind: 'contact',
        title: '新增联系人',
        body: addedNames.length > 1
          ? `已添加「${latest}」等 ${addedNames.length} 位联系人到飞讯`
          : `已添加「${latest}」到飞讯`,
        targetType: 'chat',
        targetKey: latest,
      });
    }
    return addedNames;
  } catch (err) {
    console.warn('[终端] 自动收录在场 NPC 联系人失败', err);
    return [];
  }
}

export function getLogsSnapshot() {
  return getFeixunLogs() || {};
}
