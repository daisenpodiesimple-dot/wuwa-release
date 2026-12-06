/**
 * @file v2-domain-guard.js
 * @description 判断 `stat_data` 是否已包含实质性 V2 领域数据，防止不完整 V2 存档被误判为纯 V1 而覆写洗白
 */

const DEFAULT_V2_TIME = '新历624年 1月1日 周一 00:00';

function isNonEmptyObj(val) {
  return Boolean(val && typeof val === 'object' && !Array.isArray(val) && Object.keys(val).length > 0);
}

function isNonEmptyArr(val) {
  return Array.isArray(val) && val.length > 0;
}

function isNonEmptyStr(val, ignored = []) {
  const s = typeof val === 'string' ? val.trim() : '';
  return Boolean(s) && !ignored.includes(s);
}

/**
 * 判断 `stat_data` 的 V2 一级域（世界 / 玩家 / 角色 / 剧情）是否已有非默认空壳的真实数据
 * @param {any} statData
 * @returns {boolean}
 */
export function hasSubstantiveV2Domains(statData) {
  if (!statData || typeof statData !== 'object' || Array.isArray(statData)) return false;

  if (isNonEmptyObj(statData.角色)) return true;

  // 若 V2 角色域尚为空且顶层仍保留非空 V1 女性角色，不可仅凭自动派生的剧情显示就误判为实质 V2 存档
  const hasEmptyRolesWithLegacyRoles =
    !isNonEmptyObj(statData.角色) && isNonEmptyObj(statData.女性角色);

  const player = statData.玩家;
  if (player && typeof player === 'object' && !Array.isArray(player)) {
    if (player.是否是漂泊者 !== null && player.是否是漂泊者 !== undefined) return true;
    if (isNonEmptyStr(player.身份与额外设定) || isNonEmptyStr(player.当前穿着)) return true;
    if (isNonEmptyObj(player.物品栏) || isNonEmptyObj(player.共鸣能力)) return true;
  }

  const world = statData.世界;
  if (world && typeof world === 'object' && !Array.isArray(world)) {
    if (isNonEmptyStr(world.所在地点, ['未知地点'])) return true;
    if (isNonEmptyStr(world.当前时间, [DEFAULT_V2_TIME])) return true;
    const npc = world.NPC漂泊者;
    if (npc && typeof npc === 'object' && npc.是否存在 !== null && npc.是否存在 !== undefined) {
      return true;
    }
  }

  const plot = statData.剧情;
  if (plot && typeof plot === 'object' && !Array.isArray(plot)) {
    if (
      !hasEmptyRolesWithLegacyRoles &&
      isNonEmptyStr(plot.剧情显示, ['初始化中...', 'Database Missing', 'Data Error'])
    ) {
      return true;
    }
    if (isNonEmptyObj(plot.主线进度)) return true;
    if (isNonEmptyObj(plot.事件) || isNonEmptyObj(plot.分歧) || isNonEmptyObj(plot.约定)) return true;
    if (isNonEmptyArr(plot.剧情触发器) || isNonEmptyArr(plot.伏笔)) return true;
  }

  return false;
}
