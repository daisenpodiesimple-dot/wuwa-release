/**
 * @file companion.js
 * @description 支线任务（原伴星 + 官方支线）元数据契约与纯函数计算工具（共享于 plot-logic / regex-opening / terminal）
 */

export const COMPANION_TITLE_RE = /^(.+?)伴星[-—–：:\s]+(.+)$/;

export const OFFICIAL_SIDE_QUEST_KEYS = new Set([
  '叶落无声',
  '老人鱼海',
  '唯你的长夏永不凋落',
  '边缘行者联动',
  '璇心如月寄尘情',
]);

export const BUILTIN_COMPANIONS = [
  { character: '吟霖', title: '此际我独行', displayName: '吟霖 · 此际我独行', displayKind: '支线', sourceVer: '1.0', unlockAtVer: '1.0', questType: 'character' },
  { character: '长离', title: '离火弈长生', displayName: '长离 · 离火弈长生', displayKind: '支线', sourceVer: '1.1', unlockAtVer: '1.1', questType: 'character' },
  { character: '折枝', title: '自问丹青', displayName: '折枝 · 自问丹青', displayKind: '支线', sourceVer: '1.2', unlockAtVer: '1.2', questType: 'character' },
  { character: '安可', title: '小小羊咩大冒险', displayName: '安可 · 小小羊咩大冒险', displayKind: '支线', sourceVer: '1.3', unlockAtVer: '1.3', questType: 'character' },
  { character: '椿', title: '小径分叉的星海', displayName: '椿 · 小径分叉的星海', displayKind: '支线', sourceVer: '1.4', unlockAtVer: '1.3', questType: 'character' },
  { character: '珂莱塔', title: '如果在雨夜，一个家族', displayName: '珂莱塔 · 如果在雨夜，一个家族', displayKind: '支线', sourceVer: '2.0', unlockAtVer: '2.0', questType: 'character' },
  { character: '洛可可', title: '今夜星光灿烂', displayName: '洛可可 · 今夜星光灿烂', displayKind: '支线', sourceVer: '2.0', unlockAtVer: '2.0', questType: 'character' },
  { character: '叶落无声', title: '叶落无声', displayName: '叶落无声', displayKind: '支线', sourceVer: '2.1', unlockAtVer: '2.0', questType: 'side' },
  { character: '老人鱼海', title: '老人鱼海', displayName: '老人鱼海', displayKind: '支线', sourceVer: '2.1', unlockAtVer: '2.0', questType: 'side' },
  { character: '坎特蕾拉', title: '幽夜幻梦', displayName: '坎特蕾拉 · 幽夜幻梦', displayKind: '支线', sourceVer: '2.2', unlockAtVer: '2.2', questType: 'character' },
  { character: '唯你的长夏永不凋落', title: '唯你的长夏永不凋落', displayName: '唯你的长夏永不凋落', displayKind: '支线', sourceVer: '2.3', unlockAtVer: '2.2', questType: 'side' },
  { character: '赞妮', title: '夜行的焰光', displayName: '赞妮 · 夜行的焰光', displayKind: '支线', sourceVer: '2.3', unlockAtVer: '2.2', questType: 'character' },
  { character: '边缘行者联动', title: '边缘幻梦', displayName: '边缘行者联动 · 边缘幻梦', displayKind: '支线', sourceVer: '3.4', unlockAtVer: '3.3', questType: 'side' },
  { character: '璇心如月寄尘情', title: '璇心如月寄尘情', displayName: '璇心如月寄尘情', displayKind: '支线', sourceVer: '3.7', unlockAtVer: '3.7', questType: 'side' },
];

export const SIDE_QUEST_PART_KEYS = Object.freeze({
  吟霖: ['1.0/4', '1.0/5'],
  长离: ['1.1/4', '1.1/5'],
  折枝: ['1.2/3'],
  安可: ['1.3/4', '1.3/5'],
  椿: ['1.4/1'],
  珂莱塔: ['2.0/4', '2.0/5'],
  洛可可: ['2.0/6', '2.0/7'],
  叶落无声: ['2.1/1'],
  老人鱼海: ['2.1/2'],
  坎特蕾拉: ['2.2/4', '2.2/5'],
  唯你的长夏永不凋落: ['2.3/1', '2.3/2'],
  赞妮: ['2.3/3', '2.3/4'],
  边缘行者联动: ['3.4/1', '3.4/2', '3.4/3'],
  璇心如月寄尘情: ['3.7/4'],
});

const BUILTIN_BY_VER_PART = new Map();
for (const entry of BUILTIN_COMPANIONS) {
  for (const pk of SIDE_QUEST_PART_KEYS[entry.character] || []) {
    BUILTIN_BY_VER_PART.set(pk, entry);
  }
}

/**
 * 按版本号与原始幕号匹配内置 14 项支线元数据（无 WuWaShared 时的权威离线兜底）
 * @param {string} version
 * @param {number|string} part
 * @returns {Record<string, any> | null}
 */
export function matchBuiltinSideQuestByVerPart(version, part) {
  const ver = String(version ?? '').trim().replace(/^v/i, '');
  const p = parseInt(String(part ?? ''), 10);
  if (!ver || !Number.isFinite(p) || p < 1) return null;
  return BUILTIN_BY_VER_PART.get(`${ver}/${p}`) || null;
}

/**
 * 按键名、篇名或展示名解析规范支线条目
 * @param {string} keyOrTitle
 * @param {Array<Record<string, any>>} [companionList=BUILTIN_COMPANIONS]
 * @returns {Record<string, any> | null}
 */
export function resolveSideQuestEntry(keyOrTitle, companionList = BUILTIN_COMPANIONS) {
  const q = String(keyOrTitle || '').trim();
  if (!q) return null;
  const list = Array.isArray(companionList) && companionList.length > 0 ? companionList : BUILTIN_COMPANIONS;
  const norm = (s) => String(s || '').replace(/\s*[（(](上|中|下)[）)]/g, '').trim();
  const qNorm = norm(q);
  const exact = list.find((c) => c?.character === q);
  if (exact) return exact;
  return (
    list.find((c) => {
      const disp = getSideQuestDisplayName(c);
      return (
        c?.title === q ||
        c?.displayTitle === q ||
        disp === q ||
        norm(c?.title) === qNorm ||
        norm(disp) === qNorm
      );
    }) || null
  );
}

function parseVersionTuple(ver) {
  const cleaned = String(ver ?? '').trim().replace(/^v/i, '');
  const m = cleaned.match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!m) return [0, 0, 0];
  return [
    parseInt(m[1], 10) || 0,
    parseInt(m[2] || '0', 10) || 0,
    parseInt(m[3] || '0', 10) || 0,
  ];
}

function toSmartBool(val) {
  if (val === true || val === 1) return true;
  if (typeof val === 'string') {
    const lower = val.toLowerCase().trim();
    return lower === 'true' || lower === 'yes' || lower === '1';
  }
  return false;
}

/**
 * 比较两个版本号字符串（支持 '1.0' / 'v2.3' / '9.0'）
 * @param {string} a
 * @param {string} b
 * @returns {-1 | 0 | 1}
 */
export function compareVersionStr(a, b) {
  const pa = parseVersionTuple(a);
  const pb = parseVersionTuple(b);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = pa[i] || 0;
    const vb = pb[i] || 0;
    if (va < vb) return -1;
    if (va > vb) return 1;
  }
  return 0;
}

const LEGACY_CMD_KEY_MAP = [
  ['开启伴星', '开启支线'],
  ['退出伴星', '退出支线'],
  ['设置伴星完成', '设置支线完成'],
];
const isPlainObj = (val) => Boolean(val && typeof val === 'object' && !Array.isArray(val));
const isSafeKey = (key) => Boolean(key) && key !== '__proto__' && key !== 'constructor' && key !== 'prototype';

/** 检测 statData 是否包含任一旧「伴星」MVU 字段名 */
export function hasLegacyCompanionKeys(statData) {
  if (!isPlainObj(statData)) return false;
  if (Object.hasOwn(statData, '已完成伴星')) return true;
  const plot = statData.剧情;
  if (isPlainObj(plot) && (Object.hasOwn(plot, '已完成伴星') || Object.hasOwn(plot, '当前伴星'))) return true;
  const cmd = statData.指令;
  return isPlainObj(cmd) && LEGACY_CMD_KEY_MAP.some(([legacyKey]) => Object.hasOwn(cmd, legacyKey));
}

/** 不可变纯函数：将旧「伴星」MVU 键名无损迁移合并至正式「支线」键名并移除旧键 */
export function migrateLegacyCompanionKeys(statData) {
  if (!hasLegacyCompanionKeys(statData)) return statData;
  const next = { ...statData };
  const hasTopDone = Object.hasOwn(next, '已完成伴星');
  const rawPlot = next.剧情;
  const hasPlotDone = isPlainObj(rawPlot) && Object.hasOwn(rawPlot, '已完成伴星');
  const hasPlotCur = isPlainObj(rawPlot) && Object.hasOwn(rawPlot, '当前伴星');

  if (hasTopDone || hasPlotDone || hasPlotCur) {
    const nextPlot = isPlainObj(rawPlot) ? { ...rawPlot } : {};
    if (hasTopDone || hasPlotDone) {
      const mergedDone = isPlainObj(nextPlot.已完成支线) ? { ...nextPlot.已完成支线 } : {};
      const mergeLegacyInto = (src) => {
        if (!isPlainObj(src)) return;
        for (const [k, v] of Object.entries(src)) {
          const ch = String(k || '').trim();
          if (!isSafeKey(ch) || v === undefined || v === null) continue;
          if (!Object.hasOwn(mergedDone, ch) || mergedDone[ch] === undefined) mergedDone[ch] = v;
        }
      };
      if (hasPlotDone) mergeLegacyInto(nextPlot.已完成伴星);
      if (hasTopDone) mergeLegacyInto(next.已完成伴星);
      nextPlot.已完成支线 = mergedDone;
      delete nextPlot.已完成伴星;
      delete next.已完成伴星;
    }
    if (hasPlotCur) {
      const legacyCur = nextPlot.当前伴星;
      const nonEmptyLegacy = typeof legacyCur === 'string' ? legacyCur.trim() : legacyCur;
      if ((nextPlot.当前支线 === undefined || nextPlot.当前支线 === null) && nonEmptyLegacy) {
        nextPlot.当前支线 = nonEmptyLegacy;
      } else if (nextPlot.当前支线 === undefined) {
        nextPlot.当前支线 = null;
      }
      delete nextPlot.当前伴星;
    }
    next.剧情 = nextPlot;
  }

  const rawCmd = next.指令;
  if (isPlainObj(rawCmd) && LEGACY_CMD_KEY_MAP.some(([legacyKey]) => Object.hasOwn(rawCmd, legacyKey))) {
    const nextCmd = { ...rawCmd };
    for (const [legacyKey, newKey] of LEGACY_CMD_KEY_MAP) {
      if (!Object.hasOwn(nextCmd, legacyKey)) continue;
      const legacyVal = nextCmd[legacyKey];
      if ((nextCmd[newKey] === undefined || nextCmd[newKey] === null) && legacyVal !== undefined && legacyVal !== null) {
        nextCmd[newKey] = legacyVal;
      }
      delete nextCmd[legacyKey];
    }
    next.指令 = nextCmd;
  }
  return next;
}

/** 读取已完成支线映射（优先读 剧情.已完成支线，回退兼容旧键 剧情.已完成伴星 / 顶层 已完成伴星） */
export function getCompletedSideQuestsMap(statData) {
  if (!isPlainObj(statData)) return {};
  const plot = isPlainObj(statData.剧情) ? statData.剧情 : null;
  const newMap = plot && isPlainObj(plot.已完成支线) ? plot.已完成支线 : null;
  const legacyPlotMap = plot && isPlainObj(plot.已完成伴星) ? plot.已完成伴星 : null;
  const legacyTopMap = isPlainObj(statData.已完成伴星) ? statData.已完成伴星 : null;
  if (!legacyPlotMap && !legacyTopMap) return newMap || {};
  if (!newMap && !legacyTopMap) return legacyPlotMap;
  if (!newMap && !legacyPlotMap) return legacyTopMap;
  return { ...(legacyTopMap || {}), ...(legacyPlotMap || {}), ...(newMap || {}) };
}

/** 读取当前正在进行的支线键名（优先读 剧情.当前支线，回退兼容旧键 剧情.当前伴星） */
export function getCurrentSideQuest(statData) {
  if (!isPlainObj(statData)) return null;
  const plot = isPlainObj(statData.剧情) ? statData.剧情 : null;
  if (!plot) return null;
  const curNew = typeof plot.当前支线 === 'string' ? plot.当前支线.trim() : '';
  if (curNew) return curNew;
  const curLegacy = typeof plot.当前伴星 === 'string' ? plot.当前伴星.trim() : '';
  return curLegacy || null;
}

/** 判断指定支线任务是否已完成（优先读 剧情.已完成支线，回退兼容旧键） */
export function isCompanionCompleted(statData, character) {
  const key = String(character || '').trim();
  if (!key || !statData || typeof statData !== 'object') return false;
  return toSmartBool(getCompletedSideQuestsMap(statData)[key]);
}

/**
 * 计算目标版本之前（按 unlockAtVer 严格小于 targetVersion）应自动解锁完成的支线映射
 * @param {string} targetVersion
 * @param {Array<Record<string, any>>} [companionList=BUILTIN_COMPANIONS]
 * @returns {Record<string, boolean>}
 */
export function computeAutoCompletedCompanions(targetVersion, companionList = BUILTIN_COMPANIONS) {
  const target = String(targetVersion || '').trim();
  if (!target) return {};
  const list = Array.isArray(companionList) && companionList.length > 0
    ? companionList
    : BUILTIN_COMPANIONS;
  const out = {};
  for (const item of list) {
    const ch = String(item?.character || '').trim();
    const unlockVer = String(item?.unlockAtVer || item?.sourceVer || item?.version || '').trim();
    if (!ch || !unlockVer) continue;
    if (compareVersionStr(unlockVer, target) < 0) {
      out[ch] = true;
    }
  }
  return out;
}

/**
 * 获取在指定版本结束/进入后日谈时新解锁且尚未完成的伴星列表
 * @param {string} versionStr
 * @param {Array<Record<string, any>>} [companionList=BUILTIN_COMPANIONS]
 * @param {Record<string, any>} [completedMap={}]
 * @returns {Array<Record<string, any>>}
 */
export function getCompanionsUnlockedAtVersion(
  versionStr,
  companionList = BUILTIN_COMPANIONS,
  completedMap = {}
) {
  const ver = String(versionStr || '').trim();
  if (!ver) return [];
  const list = Array.isArray(companionList) && companionList.length > 0
    ? companionList
    : BUILTIN_COMPANIONS;
  const done = completedMap && typeof completedMap === 'object' ? completedMap : {};
  return list.filter((item) => {
    const ch = String(item?.character || '').trim();
    const unlockVer = String(item?.unlockAtVer || item?.sourceVer || '').trim();
    if (!ch || !unlockVer) return false;
    return compareVersionStr(unlockVer, ver) === 0 && !toSmartBool(done[ch]);
  });
}

/**
 * 生成支线对外展示名（角色支线保留角色名与篇名，官方支线直接展示任务名）
 * @param {Record<string, any> | null | undefined} item
 * @returns {string}
 */
export function getSideQuestDisplayName(item) {
  if (!item || typeof item !== 'object') return '';
  if (item.displayName) return String(item.displayName).trim();
  const ch = String(item.character || '').trim();
  const title = String(item.title || '').trim();
  const isSide = item.questType === 'side' || OFFICIAL_SIDE_QUEST_KEYS.has(ch);
  if (isSide) return title && title !== ch && !title.includes(ch) ? `${ch} · ${title}` : (title || ch);
  return title ? `${ch} · ${title}` : ch;
}

/**
 * 判断某条支线在当前主线进度下是否已解锁：
 * 前置主线版本（unlockAtVer）必须已完结——即当前主线版本严格大于 unlockAtVer，
 * 或当前处于 unlockAtVer 的后日谈阶段（isPostScript === true）。
 * @param {string} unlockAtVer
 * @param {string} currentMainVer
 * @param {boolean} [isPostScript=false]
 * @returns {boolean}
 */
export function isSideQuestUnlocked(unlockAtVer, currentMainVer, isPostScript = false) {
  const req = String(unlockAtVer || '').trim();
  const cur = String(currentMainVer || '').trim();
  if (!req || !cur) return false;
  const cmp = compareVersionStr(req, cur);
  if (cmp < 0) return true;
  if (cmp === 0) return Boolean(isPostScript);
  return false;
}

/**
 * 汇总全部支线的解锁与完成状态列表
 * @param {string} currentVersionStr
 * @param {Array<Record<string, any>>} [companionList=BUILTIN_COMPANIONS]
 * @param {Record<string, any>} [completedMap={}]
 * @param {{ isPostScript?: boolean }} [opts={}]
 * @returns {Array<Record<string, any>>}
 */
export function getCompanionStatusList(
  currentVersionStr,
  companionList = BUILTIN_COMPANIONS,
  completedMap = {},
  opts = {}
) {
  const ver = String(currentVersionStr || '').trim();
  const isPostScript = Boolean(opts?.isPostScript);
  const list = Array.isArray(companionList) && companionList.length > 0
    ? companionList
    : BUILTIN_COMPANIONS;
  const done = completedMap && typeof completedMap === 'object' ? completedMap : {};
  return list.map((item) => {
    const ch = String(item?.character || '').trim();
    const sourceVer = String(item?.sourceVer || item?.unlockAtVer || '1.0').trim();
    const unlockAtVer = String(item?.unlockAtVer || sourceVer).trim();
    const questType = item?.questType === 'side' || OFFICIAL_SIDE_QUEST_KEYS.has(ch) ? 'side' : 'character';
    const displayKind = String(item?.displayKind || '支线');
    const displayName = getSideQuestDisplayName({ ...item, character: ch, questType });
    const completed = Boolean(ch && toSmartBool(done[ch]));
    const unlocked = completed || isSideQuestUnlocked(unlockAtVer, ver, isPostScript);
    const isNewThisVersion = Boolean(ver && isPostScript && !completed && compareVersionStr(unlockAtVer, ver) === 0);
    return {
      ...item,
      character: ch,
      sourceVer,
      unlockAtVer,
      questType,
      displayKind,
      displayName,
      completed,
      unlocked,
      isNewThisVersion,
    };
  });
}
