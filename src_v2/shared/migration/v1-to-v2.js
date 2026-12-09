/**
 * @file v1-to-v2.js
 * @description MVU 变量结构 V1（扁平顶层）→ V2（二级领域）纯函数检测与迁移模块
 *
 * 复用方：
 *   1. `plot-logic`：启动 / 切换聊天时自动检测旧档并静默迁移落盘
 *   2. `var-schema`：根 Zod Schema `z.preprocess` 防剥离兜底
 */

import { hasSubstantiveV2Domains, hasV1SignatureKeys } from './v2-domain-guard.js';
import {
  V1_LEGACY_TOP_KEYS,
  buildAppearanceAndTacet,
  deriveRelation,
  ensureArray,
  mergeNormalizedCompletedSideQuests,
  migrateCharacter,
  normalizeInventory,
  normalizeSexStatus,
  resolveCurrentSideQuestField,
  toNullableBool,
} from './v1-to-v2-helpers.js';
import { cloneJsonSafe, toSmartBool } from '../utils/common.js';

export { hasSubstantiveV2Domains, buildAppearanceAndTacet, deriveRelation };

/**
 * 判断 `stat_data` 是否需要执行完整 V1 → V2 迁移
 * （顶层存在 V1 特征键且尚无实质 V2 领域数据时，即使已被误打 `_schemaVer: 2` 仍需完整迁移）
 * @param {any} statData
 * @returns {boolean}
 */
export function needsFullV1Migration(statData) {
  if (!statData || typeof statData !== 'object' || Array.isArray(statData)) return false;
  if (hasSubstantiveV2Domains(statData)) return false;
  return hasV1SignatureKeys(statData);
}

/**
 * 判断 `stat_data` 是否为 V1 旧版扁平变量结构
 * @param {any} statData
 * @returns {boolean}
 */
export function isV1StatData(statData) {
  if (!statData || typeof statData !== 'object' || Array.isArray(statData)) return false;
  if (Number(statData._storyState?._schemaVer) === 2) return false;
  return needsFullV1Migration(statData);
}

/**
 * 判断 `stat_data` 顶层是否残留 V1 专属旧键（兜底拦截 mvu_zod 浅合并造成的 V1/V2 混存）
 * @param {any} statData
 * @returns {boolean}
 */
export function hasLegacyV1TopKeys(statData) {
  if (!statData || typeof statData !== 'object' || Array.isArray(statData)) return false;
  return V1_LEGACY_TOP_KEYS.some((key) => Object.prototype.hasOwnProperty.call(statData, key));
}

/**
 * 判断 `stat_data` 是否需要执行 V1 完整迁移或残留旧键清理
 * @param {any} statData
 * @returns {boolean}
 */
export function needsV1MigrationOrCleanup(statData) {
  return needsFullV1Migration(statData) || hasLegacyV1TopKeys(statData);
}

/**
 * 将 V1 `第N年 ...` 时间转换为 V2 `新历(623+N)年 ...` 格式；不匹配则原样保留
 * @param {any} rawTime
 * @returns {string}
 */
export function convertV1TimeToV2(rawTime) {
  const s = typeof rawTime === 'string' ? rawTime.trim() : '';
  if (!s) return '新历624年 1月1日 周一 00:00';
  return s.replace(/^第(\d+)年/, (_, yearStr) => `新历${623 + Number(yearStr)}年`);
}

function migrateTopLevelSideQuestsIntoPlot(target) {
  const hasTopDone = Object.hasOwn(target, '已完成伴星') || Object.hasOwn(target, '已完成支线');
  const hasTopCur = Object.hasOwn(target, '当前伴星') || Object.hasOwn(target, '当前支线');
  const plot = target.剧情 && typeof target.剧情 === 'object' && !Array.isArray(target.剧情) ? target.剧情 : null;
  const hasPlotLegacy = Boolean(plot && (Object.hasOwn(plot, '已完成伴星') || Object.hasOwn(plot, '当前伴星')));
  if (!hasTopDone && !hasTopCur && !hasPlotLegacy) return;

  if (!target.剧情 || typeof target.剧情 !== 'object' || Array.isArray(target.剧情)) {
    target.剧情 = {};
  }
  if (hasTopDone || Object.hasOwn(target.剧情, '已完成伴星')) {
    target.剧情.已完成支线 = mergeNormalizedCompletedSideQuests(
      target.剧情.已完成支线,
      target.已完成支线,
      target.剧情.已完成伴星,
      target.已完成伴星
    );
    delete target.剧情.已完成伴星;
    delete target.已完成伴星;
    delete target.已完成支线;
  }
  if (hasTopCur || Object.hasOwn(target.剧情, '当前伴星')) {
    target.剧情.当前支线 = resolveCurrentSideQuestField(
      target.剧情.当前支线,
      target.当前支线,
      target.剧情.当前伴星,
      target.当前伴星
    );
    delete target.剧情.当前伴星;
    delete target.当前伴星;
    delete target.当前支线;
  }
}

/**
 * 将 V1 `stat_data` 纯函数转换为 V2 二级领域结构（幂等、不修改入参）
 * @param {Record<string, any>} rawStatData
 * @returns {Record<string, any>}
 */
export function migrateV1ToV2(rawStatData) {
  if (!needsFullV1Migration(rawStatData)) {
    const cloned = cloneJsonSafe(rawStatData);
    if (cloned && typeof cloned === 'object' && !Array.isArray(cloned)) {
      if (hasSubstantiveV2Domains(cloned) === true) {
        migrateTopLevelSideQuestsIntoPlot(cloned);
        if (hasLegacyV1TopKeys(cloned)) {
          for (const legacyKey of V1_LEGACY_TOP_KEYS) {
            delete cloned[legacyKey];
          }
          if (!cloned._storyState || typeof cloned._storyState !== 'object') {
            cloned._storyState = { majorVerIdx: 0, partIdx: 0, isPostScript: false, _schemaVer: 2 };
          } else if ((Number(cloned._storyState._schemaVer) || 0) < 2) {
            cloned._storyState._schemaVer = 2;
          }
        }
      }
    }
    return cloned;
  }

  const src = rawStatData;
  const oldState = src._storyState && typeof src._storyState === 'object' ? src._storyState : {};
  const majorVerIdx = Number.isFinite(Number(oldState.majorVerIdx)) ? Number(oldState.majorVerIdx) : 0;
  const partIdx = Number.isFinite(Number(oldState.partIdx)) ? Number(oldState.partIdx) : 0;
  const isPostScript =
    oldState.isPostScript !== undefined
      ? toSmartBool(oldState.isPostScript, false)
      : toSmartBool(src.是否为后日谈, false);

  const storyState = {
    majorVerIdx,
    partIdx,
    isPostScript,
    _schemaVer: 2,
  };
  if (typeof oldState._anchorVer === 'string' && oldState._anchorVer.trim()) {
    storyState._anchorVer = oldState._anchorVer.trim();
  }

  const oldCmd = src.指令 && typeof src.指令 === 'object' ? src.指令 : {};
  const cmd = {
    推进剧情: toNullableBool(oldCmd.推进剧情),
    跳转版本: typeof oldCmd.跳转版本 === 'string' && oldCmd.跳转版本.trim() ? oldCmd.跳转版本 : null,
    跳转版本_选项: null,
    修改后日谈模式为: toNullableBool(oldCmd.修改后日谈模式为),
    重置高潮计数_角色名:
      typeof oldCmd.重置高潮计数_角色名 === 'string' && oldCmd.重置高潮计数_角色名.trim()
        ? oldCmd.重置高潮计数_角色名
        : null,
  };
  if (oldCmd.开启支线 != null || oldCmd.开启伴星 != null) {
    cmd.开启支线 = cloneJsonSafe(oldCmd.开启支线 ?? oldCmd.开启伴星);
  }
  if (oldCmd.退出支线 != null || oldCmd.退出伴星 != null) {
    cmd.退出支线 = cloneJsonSafe(oldCmd.退出支线 ?? oldCmd.退出伴星);
  }
  if (oldCmd.设置支线完成 != null || oldCmd.设置伴星完成 != null) {
    cmd.设置支线完成 = cloneJsonSafe(oldCmd.设置支线完成 ?? oldCmd.设置伴星完成);
  }

  const worldLocation =
    typeof src.所在地点 === 'string' && src.所在地点.trim() ? src.所在地点.trim() : '未知地点';
  const oldNpc = src.NPC漂泊者 && typeof src.NPC漂泊者 === 'object' ? src.NPC漂泊者 : {};
  const npcGender = oldNpc.性别 === '男' ? '男' : '女';

  const world = {
    当前时间: convertV1TimeToV2(src.当前时间),
    所在地点: worldLocation,
    天气: '晴朗',
    环境状态: '平静',
    NPC漂泊者: {
      是否存在: toNullableBool(oldNpc.是否存在),
      性别: npcGender,
    },
  };

  const oldHero = src.主角信息 && typeof src.主角信息 === 'object' ? src.主角信息 : {};
  const heroGender = ['男', '女', '未知'].includes(oldHero.性别) ? oldHero.性别 : '男';
  const player = {
    是否是漂泊者: toNullableBool(oldHero.是否是漂泊者),
    性别: heroGender,
    身份与额外设定: typeof oldHero.身份与额外设定 === 'string' ? oldHero.身份与额外设定 : '',
    共鸣能力: {},
    当前穿着: typeof oldHero.当前穿着 === 'string' ? oldHero.当前穿着 : '',
    身体状态: '健康',
    物品栏: normalizeInventory(oldHero.物品栏),
    性爱状态: normalizeSexStatus(oldHero.性爱状态),
  };

  const roles = {};
  const oldRoles = src.女性角色 && typeof src.女性角色 === 'object' ? src.女性角色 : {};
  for (const [name, charVal] of Object.entries(oldRoles)) {
    if (!charVal || typeof charVal !== 'object') continue;
    roles[name] = migrateCharacter(charVal, worldLocation);
  }

  const mainlineProgress = {};
  if (typeof src.已完成的上一个事件 === 'string') mainlineProgress.已完成事件 = src.已完成的上一个事件;
  if (typeof src.已完成的上一个事件节点 === 'string') mainlineProgress.已完成节点 = src.已完成的上一个事件节点;
  if (typeof src.当前演绎事件 === 'string') mainlineProgress.当前事件 = src.当前演绎事件;
  if (typeof src.当前演绎事件节点 === 'string') mainlineProgress.当前节点 = src.当前演绎事件节点;
  if (typeof src.即将进行的下一个事件节点 === 'string') mainlineProgress.下一节点 = src.即将进行的下一个事件节点;

  const weight = Number.isFinite(Number(src.剧情权重)) ? Number(src.剧情权重) : 0;
  const completedSideQuests = mergeNormalizedCompletedSideQuests(
    src.剧情?.已完成支线,
    src.已完成支线,
    src.剧情?.已完成伴星,
    src.已完成伴星
  );
  const currentSideQuest = resolveCurrentSideQuestField(
    src.剧情?.当前支线,
    src.当前支线,
    src.剧情?.当前伴星,
    src.当前伴星
  );
  const plot = {
    剧情显示: typeof src.剧情显示 === 'string' && src.剧情显示.trim() ? src.剧情显示 : '初始化中...',
    剧情权重: weight,
    是否为后日谈: isPostScript,
    已完成支线: completedSideQuests,
    当前支线: currentSideQuest,
    战斗状态: '非战斗',
    主线进度: mainlineProgress,
    事件: {},
    分歧: {},
    约定: {},
    剧情触发器: ensureArray(src.剧情触发器).map((t) => ({
      事件类别: t?.事件类别 === '暗线' ? '暗线' : '明线',
      事件简述: typeof t?.事件简述 === 'string' ? t.事件简述 : '',
      事件计时: typeof t?.事件计时 === 'string' ? t.事件计时 : '',
      状态: typeof t?.状态 === 'string' && t.状态.trim() ? t.状态 : '待触发',
    })),
    伏笔: ensureArray(src.伏笔).map((f) => ({
      伏笔内容: typeof f?.伏笔内容 === 'string' ? f.伏笔内容 : '',
      指向的预期结果: typeof f?.指向的预期结果 === 'string' ? f.指向的预期结果 : '',
    })),
  };
  if (typeof src.当前长期目标 === 'string') plot.当前长期目标 = src.当前长期目标;
  if (typeof src.章节终止条件 === 'string') plot.章节终止条件 = src.章节终止条件;

  const result = {
    _storyState: storyState,
    指令: cmd,
    世界: world,
    玩家: player,
    角色: roles,
    剧情: plot,
    剧情权重: weight,
  };

  // 若旧存档正处于章节过渡期，保留临时过渡字段
  if (src._trans_prompt !== undefined) result._trans_prompt = cloneJsonSafe(src._trans_prompt);
  if (src._trans_depth !== undefined) result._trans_depth = cloneJsonSafe(src._trans_depth);
  if (src._backupContext !== undefined) result._backupContext = cloneJsonSafe(src._backupContext);

  return result;
}
