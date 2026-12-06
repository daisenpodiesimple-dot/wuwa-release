/**
 * @file v1-to-v2.js
 * @description MVU 变量结构 V1（扁平顶层）→ V2（二级领域）纯函数检测与迁移模块
 *
 * 复用方：
 *   1. `plot-logic`：启动 / 切换聊天时自动检测旧档并静默迁移落盘
 *   2. `var-schema`：根 Zod Schema `z.preprocess` 防剥离兜底
 */

import { hasSubstantiveV2Domains } from './v2-domain-guard.js';

export { hasSubstantiveV2Domains };

const V1_SIGNATURE_KEYS = [
  '主角信息',
  '女性角色',
  'NPC漂泊者',
  '当前时间',
  '所在地点',
  '剧情显示',
  '剧情触发器',
  '伏笔',
  '已完成的上一个事件',
  '当前演绎事件',
];

const V1_LEGACY_TOP_KEYS = [
  ...V1_SIGNATURE_KEYS,
  '是否为后日谈',
  '章节终止条件',
  '已完成的上一个事件节点',
  '即将进行的下一个事件节点',
  '当前演绎事件节点',
  '当前长期目标',
  '_现场女性角色显示',
  '_精简模式女性角色显示',
  '_精简模式主角信息显示',
  '_已知角色名单',
  '_伏笔显示',
];

function cloneJsonSafe(val) {
  if (val === null || val === undefined || typeof val !== 'object') return val;
  if (Array.isArray(val)) return val.map((item) => cloneJsonSafe(item));
  const out = {};
  for (const key of Object.keys(val)) {
    out[key] = cloneJsonSafe(val[key]);
  }
  return out;
}

function toBool(val, fallback = false) {
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  if (typeof val === 'string') {
    const lower = val.toLowerCase().trim();
    if (lower === 'true' || lower === 'yes' || lower === '1') return true;
    if (lower === 'false' || lower === 'no' || lower === '0') return false;
  }
  return fallback;
}

function toNullableBool(val) {
  if (val === null || val === undefined || val === '') return null;
  if (typeof val === 'boolean') return val;
  if (typeof val === 'number') return val === 1;
  if (typeof val === 'string') {
    const lower = val.toLowerCase().trim();
    if (lower === 'null' || lower === 'none' || lower === '未知') return null;
    if (lower === 'true' || lower === 'yes' || lower === '1') return true;
    if (lower === 'false' || lower === 'no' || lower === '0') return false;
  }
  return null;
}

function clampInt(val, min, max, fallback) {
  if (val === '' || val === null || val === undefined) return fallback;
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function cleanMeaningful(val, extraPlaceholders = []) {
  const s = String(val ?? '').trim();
  if (!s) return '';
  if (s === '未知' || extraPlaceholders.includes(s)) return '';
  return s;
}

function ensureArray(val) {
  if (Array.isArray(val)) return cloneJsonSafe(val);
  if (val && typeof val === 'object') return cloneJsonSafe(Object.values(val));
  return [];
}

function normalizeSexStatus(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    是否正在性爱: toBool(src.是否正在性爱, false),
    高潮进度: clampInt(src.高潮进度, 0, 100, 0),
    高潮计数: Math.max(0, Number.isFinite(Number(src.高潮计数)) ? Number(src.高潮计数) : 0),
    _高潮次数上限: Number.isFinite(Number(src._高潮次数上限)) ? Number(src._高潮次数上限) : 5,
  };
}

function normalizeInventory(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
  const out = {};
  for (const [itemName, itemVal] of Object.entries(raw)) {
    if (!itemVal || typeof itemVal !== 'object') continue;
    out[itemName] = {
      数量: Number.isFinite(Number(itemVal.数量)) ? Number(itemVal.数量) : 1,
      描述: typeof itemVal.描述 === 'string' ? itemVal.描述 : '',
      类型: typeof itemVal.类型 === 'string' && itemVal.类型.trim() ? itemVal.类型 : '杂物',
    };
  }
  return out;
}

function hasV1SignatureKeys(statData) {
  if (!statData || typeof statData !== 'object' || Array.isArray(statData)) return false;
  return V1_SIGNATURE_KEYS.some((key) => Object.prototype.hasOwnProperty.call(statData, key));
}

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

/**
 * 将 V1 `基础信息.外貌` 与 `声痕位置` 合并为 V2 `外貌与声痕`（兼容状态栏 splitAppearanceAndTacet 正则）
 * @param {Record<string, any>} charData
 * @returns {string}
 */
export function buildAppearanceAndTacet(charData) {
  const look = cleanMeaningful(charData?.基础信息?.外貌);
  const tacet = cleanMeaningful(charData?.声痕位置);
  if (look && tacet) return `${look}；声痕位置：${tacet}`;
  if (look) return look;
  if (tacet) return `声痕位置：${tacet}`;
  return '等待AI填入';
}

/**
 * 基于旧版单轴好感度与性爱日志推导 V2 三轴关系
 * @param {Record<string, any>} charData
 */
export function deriveRelation(charData) {
  const fav = clampInt(charData?.好感度, 0, 100, 40);
  const logs = ensureArray(charData?.私密资料?.性爱日志);
  const hasSexLog = logs.length > 0;

  const trust = fav;
  let intimacy = 0;
  if (hasSexLog) {
    intimacy = Math.max(60, Math.round(fav * 0.85));
  } else if (fav < 30) {
    intimacy = 0;
  } else if (fav < 60) {
    intimacy = Math.round((fav - 30) * 0.5);
  } else {
    intimacy = Math.round(15 + (fav - 60) * 1.25);
  }

  let relLabel = '陌生人';
  if ((hasSexLog && fav >= 70) || fav >= 80) relLabel = '恋人';
  else if (hasSexLog && fav >= 50) relLabel = '暧昧对象';
  else if (fav >= 60) relLabel = '挚友';
  else if (fav >= 40) relLabel = '朋友';
  else if (fav >= 20) relLabel = '相识';

  return {
    好感度: fav,
    信任度: trust,
    亲密度: intimacy,
    _对主角的态度: '',
    关系定位: relLabel,
    对主角的称呼: '',
  };
}

function migrateCharacter(charData, worldLocation) {
  const src = charData && typeof charData === 'object' ? charData : {};
  const isPresent = toBool(src.是否在场, false);
  const wear = src.当前穿着 && typeof src.当前穿着 === 'object' ? src.当前穿着 : {};
  const rel = deriveRelation(src);

  const next = {
    归属: '牵绊',
    性别: '女',
    身份: '等待AI填入',
    是否在场: isPresent,
    所在地: isPresent ? worldLocation : '等待AI填入',
    当前活动: '等待AI填入',
    联系方式: null,
    外貌与声痕: buildAppearanceAndTacet(src),
    当前穿着: {
      上装: typeof wear.上装 === 'string' ? wear.上装 : '',
      下装: typeof wear.下装 === 'string' ? wear.下装 : '',
      饰品: typeof wear.饰品 === 'string' ? wear.饰品 : '',
      其它: typeof wear.其它 === 'string' ? wear.其它 : '',
    },
    身体状态: '正常',
    心情: '平静',
    携带物品: typeof src.物品 === 'string' ? src.物品 : '',
    对主角关系: rel,
    内心想法: typeof src.额外信息?.内心想法 === 'string' ? src.额外信息.内心想法 : '',
  };

  // 旧版「女性角色」全员默认保留私密模块归入 V2「牵绊」页，确保初夜状态与私密资料零丢失
  const priv = src.私密资料 && typeof src.私密资料 === 'object' ? src.私密资料 : {};
  const isVirgin = toBool(src.基础信息?.是否为处女, true);
  next.性爱状态 = normalizeSexStatus(src.性爱状态);
  next.私密资料 = {
    已经历初夜: !isVirgin,
    性爱经验: typeof priv.性爱经验 === 'string' && priv.性爱经验.trim() ? priv.性爱经验 : '无',
    持久痕迹: typeof priv.持久痕迹 === 'string' && priv.持久痕迹.trim() ? priv.持久痕迹 : '无',
    性爱日志: ensureArray(priv.性爱日志).map((log) => ({
      时间: typeof log?.时间 === 'string' ? log.时间 : '',
      内容: typeof log?.内容 === 'string' ? log.内容 : '',
      结果: typeof log?.结果 === 'string' ? log.结果 : '',
    })),
  };

  return next;
}

/**
 * 将 V1 `stat_data` 纯函数转换为 V2 二级领域结构（幂等、不修改入参）
 * @param {Record<string, any>} rawStatData
 * @returns {Record<string, any>}
 */
export function migrateV1ToV2(rawStatData) {
  if (!needsFullV1Migration(rawStatData)) {
    const cloned = cloneJsonSafe(rawStatData);
    if (
      cloned &&
      typeof cloned === 'object' &&
      !Array.isArray(cloned) &&
      hasLegacyV1TopKeys(cloned) &&
      hasSubstantiveV2Domains(cloned) === true
    ) {
      for (const legacyKey of V1_LEGACY_TOP_KEYS) {
        delete cloned[legacyKey];
      }
      if (!cloned._storyState || typeof cloned._storyState !== 'object') {
        cloned._storyState = { majorVerIdx: 0, partIdx: 0, isPostScript: false, _schemaVer: 2 };
      } else {
        cloned._storyState._schemaVer = 2;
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
      ? toBool(oldState.isPostScript, false)
      : toBool(src.是否为后日谈, false);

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
  const plot = {
    剧情显示: typeof src.剧情显示 === 'string' && src.剧情显示.trim() ? src.剧情显示 : '初始化中...',
    剧情权重: weight,
    是否为后日谈: isPostScript,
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
