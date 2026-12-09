/**
 * @file v1-to-v2-helpers.js
 * @description V1 → V2 迁移内部纯辅助转换函数（角色关系推导、外貌声痕合并、物品与性爱状态规范化）
 */

import { V1_SIGNATURE_KEYS } from './v2-domain-guard.js';
import { cloneJsonSafe, toSmartBool } from '../utils/common.js';

export const V1_LEGACY_TOP_KEYS = [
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

export function toNullableBool(val) {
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

export function clampInt(val, min, max, fallback) {
  if (val === '' || val === null || val === undefined) return fallback;
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

export function cleanMeaningful(val, extraPlaceholders = []) {
  const s = String(val ?? '').trim();
  if (!s) return '';
  if (s === '未知' || extraPlaceholders.includes(s)) return '';
  return s;
}

export function ensureArray(val) {
  if (Array.isArray(val)) return cloneJsonSafe(val);
  if (val && typeof val === 'object') return cloneJsonSafe(Object.values(val));
  return [];
}

/**
 * 按优先级顺序合并多个已完成支线映射（先传入的来源优先），过滤非法键与空值并转布尔
 * @param {...any} sources
 * @returns {Record<string, boolean>}
 */
export function mergeNormalizedCompletedSideQuests(...sources) {
  const out = {};
  for (const src of sources) {
    if (!src || typeof src !== 'object' || Array.isArray(src)) continue;
    for (const [k, v] of Object.entries(src)) {
      const ch = String(k || '').trim();
      if (!ch || ch === '__proto__' || ch === 'constructor' || ch === 'prototype') continue;
      if (v === undefined || v === null) continue;
      if (!Object.hasOwn(out, ch)) {
        out[ch] = toSmartBool(v, false);
      }
    }
  }
  return out;
}

/**
 * 按优先级解析当前进行中的支线键名（首个非空字符串），无则返回 null
 * @param {...any} candidates
 * @returns {string | null}
 */
export function resolveCurrentSideQuestField(...candidates) {
  for (const raw of candidates) {
    if (typeof raw === 'string') {
      const trimmed = raw.trim();
      if (trimmed) return trimmed;
    }
  }
  return null;
}

export function normalizeSexStatus(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  return {
    是否正在性爱: toSmartBool(src.是否正在性爱, false),
    高潮进度: clampInt(src.高潮进度, 0, 100, 0),
    高潮计数: Math.max(0, Number.isFinite(Number(src.高潮计数)) ? Number(src.高潮计数) : 0),
    _高潮次数上限: Number.isFinite(Number(src._高潮次数上限)) ? Number(src._高潮次数上限) : 5,
  };
}

export function normalizeInventory(raw) {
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

export function migrateCharacter(charData, worldLocation) {
  const src = charData && typeof charData === 'object' ? charData : {};
  const isPresent = toSmartBool(src.是否在场, false);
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
  const isVirgin = toSmartBool(src.基础信息?.是否为处女, true);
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
