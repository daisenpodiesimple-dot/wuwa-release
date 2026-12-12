/**
 * @file mvu-role-resolver.js
 * @description 飞讯角色键与 MVU `stat_data.角色` 双向映射（兼容单漂泊者、双漂泊者共存、自定义主角及自定义角色昵称）
 */

import { FEIXUN_DB } from '../data/feixun-db.js';

export const ROVER_KEY_MALE = '漂泊者（男）';
export const ROVER_KEY_FEMALE = '漂泊者（女）';

const ROVER_ROLE_TOKENS = new Set([
  '漂泊者',
  ROVER_KEY_MALE,
  ROVER_KEY_FEMALE,
  '漂泊者(男)',
  '漂泊者(女)',
  '男漂泊者',
  '女漂泊者',
]);

export function getRoverTokenGender(rawKey) {
  const token = String(rawKey || '').trim();
  if (['男漂泊者', ROVER_KEY_MALE, '漂泊者(男)'].includes(token)) return '男';
  if (['女漂泊者', ROVER_KEY_FEMALE, '漂泊者(女)'].includes(token)) return '女';
  return '';
}

export function isIndependentRoverContact(rawKey) {
  const key = String(rawKey || '').trim();
  return key !== ROVER_KEY_MALE && key !== ROVER_KEY_FEMALE &&
    Object.hasOwn(FEIXUN_DB.characters, key) && FEIXUN_DB.characters[key]?.autoFromMvu !== true;
}

export function isRoverRoleToken(rawKey) {
  return ROVER_ROLE_TOKENS.has(String(rawKey || '').trim());
}

/**
 * 将 MVU `stat_data.角色` 中的漂泊者键名映射为内置联系人键（`漂泊者（女）` / `漂泊者（男）`）：
 * - 仅当 `NPC漂泊者.是否存在 === false`，或「玩家本人是漂泊者 且 不存在 NPC 漂泊者」时返回 null（跳过）；
 * - 双漂泊者共存（`玩家.是否是漂泊者 === true` 且 `NPC漂泊者.是否存在 === true`）或自定义主角模式下正常映射。
 */
export function resolveBuiltinRoverKeyFromMvu(rawKey, roleObj = null, statData = null) {
  const token = String(rawKey || '').trim();
  if (!ROVER_ROLE_TOKENS.has(token)) return null;

  const npcRover = statData?.['世界']?.['NPC漂泊者'];
  const isPlayerRover = statData?.['玩家']?.['是否是漂泊者'] === true;
  if (npcRover?.['是否存在'] === false) return null;
  if (isPlayerRover && !npcRover?.['是否存在']) return null;

  const explicitGender = getRoverTokenGender(token);

  const npcGender =
    npcRover?.['性别'] === '男' || npcRover?.['性别'] === '女' ? npcRover['性别'] : '';
  if (explicitGender && npcGender && explicitGender !== npcGender) return null;

  const roleGender =
    roleObj?.['性别'] === '男' || roleObj?.['性别'] === '女' ? roleObj['性别'] : '';
  const finalGender = explicitGender || npcGender || roleGender || '女';
  return finalGender === '男' ? ROVER_KEY_MALE : ROVER_KEY_FEMALE;
}

/**
 * 根据飞讯 `charKey` 解析其在 MVU `stat_data.角色` 中对应的实际键名（支持 `漂泊者（女）/（男）` → `漂泊者` 与自定义昵称）
 */
export function resolveMvuRoleKey(rolesObj, charKey, statData = null) {
  if (!rolesObj || typeof rolesObj !== 'object' || !charKey) return null;
  const key = String(charKey).trim();
  if (!key || key.startsWith('group_')) return null;

  if (Object.prototype.hasOwnProperty.call(rolesObj, key) && rolesObj[key] && typeof rolesObj[key] === 'object') {
    return key;
  }

  const nick = String(FEIXUN_DB.characters?.[key]?.nickname || '').trim();
  if (
    nick &&
    nick !== key &&
    (!isRoverRoleToken(key) || !isIndependentRoverContact(nick)) &&
    Object.prototype.hasOwnProperty.call(rolesObj, nick) &&
    rolesObj[nick] &&
    typeof rolesObj[nick] === 'object'
  ) {
    return nick;
  }

  if (key === ROVER_KEY_MALE || key === ROVER_KEY_FEMALE) {
    const targetGender = key === ROVER_KEY_MALE ? '男' : '女';
    const aliasKey = Object.keys(rolesObj).find((k) =>
      getRoverTokenGender(k) === targetGender && !isIndependentRoverContact(k) && rolesObj[k] &&
      resolveBuiltinRoverKeyFromMvu(k, rolesObj[k], statData) === key);
    if (aliasKey) return aliasKey;
    const bareRole = rolesObj['漂泊者'];
    if (bareRole && typeof bareRole === 'object' && !isIndependentRoverContact('漂泊者')) {
      if (statData && typeof statData === 'object') {
        const npcRover = statData['世界']?.['NPC漂泊者'];
        if (npcRover?.['是否存在'] === false) return null;
        if (statData['玩家']?.['是否是漂泊者'] === true && !npcRover?.['是否存在']) return null;
        const npcG = npcRover?.['性别'];
        if ((npcG === '男' || npcG === '女') && npcG !== targetGender) return null;
      }
      const roleG = bareRole['性别'];
      if ((roleG === '男' || roleG === '女') && roleG !== targetGender) return null;
      return '漂泊者';
    }
  }

  return null;
}

export function getMvuRoleEntry(rolesObj, charKey, statData = null) {
  const mvuKey = resolveMvuRoleKey(rolesObj, charKey, statData);
  return mvuKey ? rolesObj[mvuKey] : null;
}

export function normalizeCustomUnlockMode(mode) {
  return mode === 'story' ? 'story' : 'always';
}

export function isCustomCharStoryUnlock(charKey, dataOverride = null) {
  const entry = dataOverride || FEIXUN_DB.characters?.[charKey];
  return Boolean(entry && !entry.autoFromMvu && entry.unlockMode === 'story');
}
