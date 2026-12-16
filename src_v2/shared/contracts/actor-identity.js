/**
 * @file actor-identity.js
 * @description 跨包角色身份、别名归一、漂泊者性别优先级与秧秧（玄翎）形态判定纯函数契约
 *
 * 设计边界：
 *   - 仅负责角色身份/别名/形态纯逻辑判定，不存放任何立绘或头像素材路径；
 *   - 各包（`plot-logic` / `terminal` / `status-bar`）基于统一判定各自查询本地素材表。
 */

export const ROVER_KEY_MALE = '漂泊者（男）';
export const ROVER_KEY_FEMALE = '漂泊者（女）';

/** 秧秧切换玄翎形态的剧情权重阈值（权重 > 3502，即 v3.5 对应节点之后） */
export const YANGYANG_XUANLING_WEIGHT = 3502;

/** 角色名中指代漂泊者的标准/常见别名集合（不含「玩家」「NPC漂泊者」） */
export const ROVER_ROLE_TOKENS = new Set([
  '漂泊者',
  ROVER_KEY_MALE,
  ROVER_KEY_FEMALE,
  '漂泊者(男)',
  '漂泊者(女)',
  '男漂泊者',
  '女漂泊者',
]);

const EXTRA_ROVER_ALIASES = new Set(['玩家', 'NPC漂泊者']);

const WRAPPED_QUOTE_PAIRS = [
  ['「', '」'],
  ['『', '』'],
  ['“', '”'],
  ['‘', '’'],
  ['"', '"'],
  ["'", "'"],
  ['【', '】'],
];

const TRAILING_SUBTITLE_RE = /\s*(?:（[^）]*）|\([^)]*\))\s*$/;

export function stripOuterPairedQuotes(text) {
  let s = String(text || '').trim();
  let changed = true;
  while (changed && s.length >= 2) {
    changed = false;
    for (const [open, close] of WRAPPED_QUOTE_PAIRS) {
      if (s.startsWith(open) && s.endsWith(close) && s.length > open.length + close.length) {
        s = s.slice(open.length, s.length - close.length).trim();
        changed = true;
        break;
      }
    }
  }
  return s;
}

function stripTrailingSubtitles(text) {
  let s = String(text || '').trim();
  while (TRAILING_SUBTITLE_RE.test(s)) {
    const next = s.replace(TRAILING_SUBTITLE_RE, '').trim();
    if (!next || next === s) break;
    s = next;
  }
  return s;
}

/**
 * 归一化角色基础名：
 * 1. 剥离尾部全/半角括号副标题（如 `秧秧（玄翎）` -> `秧秧`）
 * 2. 剥离首尾成对包裹引号/书名号（如 `「心」` / `“心”` -> `心`）
 * @param {string} rawName
 * @returns {string}
 */
export function normalizeActorBaseName(rawName) {
  const s = String(rawName || '').trim();
  if (!s) return '';
  const withoutSub = stripTrailingSubtitles(s);
  const unwrapped = stripOuterPairedQuotes(withoutSub);
  return stripTrailingSubtitles(unwrapped);
}

/**
 * 判断名称是否属于标准漂泊者角色 token（不含「玩家」「NPC漂泊者」）
 * @param {string} rawKey
 * @returns {boolean}
 */
export function isRoverRoleToken(rawKey) {
  const token = stripOuterPairedQuotes(rawKey);
  return ROVER_ROLE_TOKENS.has(token);
}

/**
 * 判断名称是否为漂泊者 / 玩家 / NPC漂泊者别名
 * @param {string} rawKey
 * @returns {boolean}
 */
export function isRoverActorAlias(rawKey) {
  const token = stripOuterPairedQuotes(rawKey);
  return ROVER_ROLE_TOKENS.has(token) || EXTRA_ROVER_ALIASES.has(token);
}

/**
 * 从漂泊者角色名中提取显式性别（`'男' | '女' | ''`）
 * @param {string} rawKey
 * @returns {'男' | '女' | ''}
 */
export function getRoverTokenGender(rawKey) {
  const token = stripOuterPairedQuotes(rawKey);
  if (token === '男漂泊者' || token === ROVER_KEY_MALE || token === '漂泊者(男)') return '男';
  if (token === '女漂泊者' || token === ROVER_KEY_FEMALE || token === '漂泊者(女)') return '女';
  return '';
}

/**
 * 将性别/变体值归一化为 `'m' | 'f' | 'neutral'`
 * @param {any} val
 * @returns {'m' | 'f' | 'neutral'}
 */
export function normalizeGenderToVariant(val) {
  const s = String(val ?? '').trim().toLowerCase();
  if (s === 'm' || s === 'male' || s === '男' || s === '男性' || s === '男漂') return 'm';
  if (s === 'f' || s === 'female' || s === '女' || s === '女性' || s === '女漂') return 'f';
  return 'neutral';
}

/**
 * 按优先级解析漂泊者头像性别变体（解决双漂泊者共存时玩家性别覆盖在场 NPC 漂泊者的问题）：
 * 1. 角色名显式性别（如 `女漂泊者`、`漂泊者（女）`、`漂泊者(女)`）
 * 2. 实时在场角色自身 `actorGender`（如 `statData.角色['漂泊者'].性别`）
 * 3. 实时现场中的 `npcRoverGender`（来自 `statData.世界.NPC漂泊者.性别`）
 * 4. 回退 `fallbackVariant`（章节预览或未指定时跟随章节主角变体）
 * @param {string} name
 * @param {{
 *   actorGender?: string,
 *   npcRoverGender?: string,
 *   fallbackVariant?: string,
 * }} [opts]
 * @returns {'m' | 'f' | 'neutral'}
 */
export function resolveRoverAvatarVariant(name, opts = {}) {
  const explicit = getRoverTokenGender(name);
  if (explicit) return normalizeGenderToVariant(explicit);

  const actorVar = normalizeGenderToVariant(opts?.actorGender);
  if (actorVar !== 'neutral') return actorVar;

  const npcVar = normalizeGenderToVariant(opts?.npcRoverGender);
  if (npcVar !== 'neutral') return npcVar;

  return normalizeGenderToVariant(opts?.fallbackVariant);
}

/**
 * 从 MVU `stat_data` 安全读取当前剧情权重
 * @param {Record<string, any> | null | undefined} statData
 * @returns {number}
 */
export function resolvePlotWeightFromStat(statData) {
  const raw = statData?.剧情?.剧情权重 ?? statData?.剧情权重;
  const n = Number(raw);
  return Number.isFinite(n) ? n : 0;
}

/**
 * 根据版本号与幕次估算章节权重（与 `story-calculator.js` 算法一致，用于历史/未来章节预览）
 * @param {string} versionStr
 * @param {number} [partNum=1]
 * @param {boolean} [isPostScript=false]
 * @returns {number}
 */
export function computeChapterPlotWeight(versionStr, partNum = 1, isPostScript = false) {
  const match = String(versionStr || '').trim().match(/^v?(\d+)\.(\d+)/i);
  if (!match) return 0;
  const major = parseInt(match[1], 10) || 0;
  const minor = parseInt(match[2], 10) || 0;
  const partVal = Math.max(1, Number(partNum) || 1);
  const baseWeight = major * 1000 + minor * 100;
  return isPostScript ? baseWeight + 1 + partVal : baseWeight + partVal;
}

export function storyPortraitStage(name, weight) {
  if (isYangyangXuanling(name, weight)) return 1;
  return normalizeActorBaseName(name) === '秧秧' ? 0 : null;
}

/**
 * 判定角色是否应展示「秧秧（玄翎）」形态：
 * - 名称明确为玄翎别名（如 `秧秧（玄翎）`、`秧秧(玄翎)`、`玄翎`）
 * - 或基础名为「秧秧」且当前/预览剧情权重 > 3502
 * @param {string} rawName
 * @param {number} [plotWeight=0]
 * @returns {boolean}
 */
export function isYangyangXuanling(rawName, plotWeight = 0) {
  const s = stripOuterPairedQuotes(rawName);
  if (/^(?:玄翎|秧秧\s*(?:（玄翎）|\(玄翎\)))$/.test(s)) return true;
  if (normalizeActorBaseName(s) === '秧秧') {
    const w = Number(plotWeight);
    return Number.isFinite(w) && w > YANGYANG_XUANLING_WEIGHT;
  }
  return false;
}

/**
 * 将角色展示名安全解析为目标素材表（如 PORTRAIT_MAP / OFFICIAL_ALT_PORTRAITS / ACTOR_AVATAR_PATHS）的规范键名：
 * 1. 精确命中原键
 * 2. 漂泊者别名归一至 `'漂泊者'`（支持 `女漂泊者`、`漂泊者(女)`、`NPC漂泊者` 等）
 * 3. 基础名归一命中（剥离外层成对引号与尾部括号副标题，如 `「心」` -> `心`、`秧秧（玄翎）` -> `秧秧`）
 * 4. 秧秧玄翎别名兜底（如 `玄翎` -> `秧秧`）
 *
 * 故意禁用无边界的 `name.includes(k)` 子串匹配，避免「天演溯心」误命中「心」、「莉莉贝」误命中「莉莉」。
 * @param {string} rawName
 * @param {Record<string, any> | null | undefined} assetMap
 * @returns {string}
 */
export function resolveCanonicalActorKey(rawName, assetMap) {
  if (!assetMap || typeof assetMap !== 'object') return '';
  const actor = String(rawName || '').trim();
  if (!actor) return '';
  if (Object.hasOwn(assetMap, actor)) return actor;
  if (isRoverActorAlias(actor) && Object.hasOwn(assetMap, '漂泊者')) return '漂泊者';
  const baseName = normalizeActorBaseName(actor);
  if (baseName && Object.hasOwn(assetMap, baseName)) return baseName;
  if (isYangyangXuanling(actor, 0) && Object.hasOwn(assetMap, '秧秧')) return '秧秧';
  return '';
}
