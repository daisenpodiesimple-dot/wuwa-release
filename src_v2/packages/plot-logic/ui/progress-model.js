/**
 * @file progress-model.js
 * @description 漂泊行迹主/支线进度解析、人物在场提取、支线幕次合并与本地 UI 偏好持久化
 */

import { getRoverTokenGender, isRoverActorAlias, normalizeGenderToVariant, stripOuterPairedQuotes } from '../../../shared/contracts/actor-identity.js';
import { getUserName } from '../../../shared/bridge/tavern-api.js';
import { readStorageString, writeStorageString } from '../../../shared/bridge/host.js';
import { toSmartBool } from '../../../shared/utils/common.js';
import { COMPANION_CATALOG, STORY_CATALOG, getVersionTitle } from '../data/catalog.js';
import { cleanChapterTitle, stripActSuffix, stripSceneColon } from './dom-kit.js';

export const DISPLAY_MODE_STORAGE_KEY = 'wuwa.plotTrail.displayMode';
export const TOUR_SEEN_STORAGE_KEY = 'wuwa.plotTrail.tourSeen.v1';

const memoryStorageFallback = new Map();

function parseBoolFlag(val) {
  if (val === '是') return true;
  if (val === '否') return false;
  return toSmartBool(val, null);
}

export function resolveRoverVariant(statData) {
  const player = statData?.玩家 ?? statData?.主角信息 ?? {};
  const npc = statData?.世界?.NPC漂泊者 ?? statData?.NPC漂泊者 ?? {};
  const playerIsRover = parseBoolFlag(player.是否是漂泊者);
  if (playerIsRover === true) return normalizeGenderToVariant(player.性别);
  if (parseBoolFlag(npc.是否存在) === true) return normalizeGenderToVariant(npc.性别);
  const listed = normalizeGenderToVariant((statData?.角色 ?? statData?.女性角色)?.漂泊者?.性别);
  if (parseBoolFlag(npc.是否存在) !== false && listed !== 'neutral') return listed;
  return playerIsRover === false ? 'neutral' : normalizeGenderToVariant(player.性别);
}

// 只取在场 NPC。玩家身份由独立字段决定，酒馆名仅用来排除误写进角色表的本人。
export function extractPresentCast(statData, hostWin) {
  const source = statData?.角色 || statData?.女性角色 || {};
  const player = statData?.玩家 ?? statData?.主角信息;
  const playerIsRover = parseBoolFlag(player?.是否是漂泊者);
  const userName = stripOuterPairedQuotes(getUserName(hostWin, ''));
  const npc = statData?.世界?.NPC漂泊者 ?? statData?.NPC漂泊者;
  const exists = parseBoolFlag(npc?.是否存在);
  const npcSex = normalizeGenderToVariant(npc?.性别);
  const result = [];
  let hasRover = false;
  const entries = Object.entries(source);
  const namedNpc = source.NPC漂泊者 ?? entries.find(([key]) => stripOuterPairedQuotes(key) === 'NPC漂泊者')?.[1];
  const namedNpcHere = parseBoolFlag(namedNpc?.是否在场 ?? namedNpc?.在场);
  for (const [rawName, c] of entries) {
    if (parseBoolFlag(c?.是否在场 ?? c?.在场) !== true) continue;
    const name = stripOuterPairedQuotes(rawName);
    if (!name || name === '玩家' || name.toLowerCase() === '{{user}}') continue;
    const token = isRoverActorAlias(name);
    const person = { name: rawName.trim(), gender: c?.性别 || '', activity: c?.当前活动 || '', identity: c?.身份 || '', mood: c?.心情 || '' };
    if (token) {
      if (hasRover || exists === false || (playerIsRover && exists !== true)) continue;
      // 明确的 NPC 记录优先，包括“不在场”。仅有“世界中存在”无法证明同名玩家就是 NPC。
      const named = name === 'NPC漂泊者';
      if (namedNpcHere === false || (!named && namedNpcHere === true)) continue;
      const roleSex = normalizeGenderToVariant(c?.性别);
      const explicit = normalizeGenderToVariant(getRoverTokenGender(name));
      const sex = explicit !== 'neutral' ? explicit : roleSex;
      if (!named && exists === true && npcSex !== 'neutral' && sex !== 'neutral' && sex !== npcSex
        && (explicit !== 'neutral' || playerIsRover || name === userName)) continue;
      if (!named && name === userName) {
        const playerSex = normalizeGenderToVariant(player?.性别);
        if (exists !== true || sex === 'neutral' || playerSex === 'neutral' || sex === playerSex) continue;
      }
      person.avatarKey = 'NPC漂泊者';
      person.avatarVariant = exists === true && npcSex !== 'neutral' ? npcSex : sex;
      hasRover = true;
    } else if (name === userName) continue;
    result.push(person);
  }
  return result;
}

export function getStoryCatalogEntry(verStr, partNum) {
  return STORY_CATALOG?.[`${verStr}/${partNum}`] || null;
}

/**
 * 合并动态故事引擎的支线 `steps` 与静态展示目录的 `parts`（附带场景列表、梗概、地点、人物与封面）
 */
export function resolveCompanionActs(cInfo) {
  const char = cInfo?.character || '';
  const catParts = Array.isArray(COMPANION_CATALOG?.[char]?.parts) ? COMPANION_CATALOG[char].parts : [];
  const rawSteps = Array.isArray(cInfo?.steps) && cInfo.steps.length > 0
    ? cInfo.steps
    : Array.isArray(cInfo?.parts) && cInfo.parts.length > 0
      ? cInfo.parts
      : [];
  const len = Math.max(rawSteps.length, catParts.length);
  const acts = [];
  for (let i = 0; i < len; i += 1) {
    const s = rawSteps[i] || {};
    const c = catParts[i] || {};
    const rawScenes = Array.isArray(s.scenes) ? s.scenes : Array.isArray(c.scenes) ? c.scenes : [];
    const cast = Array.isArray(s.cast) && s.cast.length > 0 ? s.cast : Array.isArray(c.cast) ? c.cast : [];
    acts.push({
      origPartNum: s.origPartNum ?? c.origPartNum ?? i + 1,
      title: s.title || c.title || `第 ${i + 1} 幕`,
      keyword: s.keyword || c.keyword || '',
      entryName: s.entryName || c.entryName || '',
      place: s.place || c.place || '',
      summary: s.summary || c.summary || '',
      cast,
      art: s.art || c.art || '',
      femaleArt: s.femaleArt || c.femaleArt || '',
      artF: s.artF || c.artF || '',
      scenes: rawScenes.map(stripSceneColon).filter(Boolean),
    });
  }
  return acts;
}

function readLocalPref(key) {
  const raw = readStorageString(key, null);
  return raw !== null ? raw : (memoryStorageFallback.get(key) ?? null);
}

function writeLocalPref(key, value) {
  if (!writeStorageString(key, value)) {
    if (value === null || value === undefined || value === '') memoryStorageFallback.delete(key);
    else memoryStorageFallback.set(key, String(value));
  }
}

export function loadDisplayMode() {
  return readLocalPref(DISPLAY_MODE_STORAGE_KEY) === 'minimal' ? 'minimal' : 'full';
}

export function saveDisplayMode(mode) {
  const next = mode === 'minimal' ? 'minimal' : 'full';
  writeLocalPref(DISPLAY_MODE_STORAGE_KEY, next);
  return next;
}

export function loadTourSeen() {
  return readLocalPref(TOUR_SEEN_STORAGE_KEY) === '1';
}

export function saveTourSeen(seen = true) {
  writeLocalPref(TOUR_SEEN_STORAGE_KEY, seen ? '1' : null);
  return Boolean(seen);
}

/**
 * 提取大版本干净主标题（优先复用 catalog 校对的 VERSION_TITLES，回退去幕缀拼接）
 */
export function extractVersionArcTitle(acts) {
  if (!Array.isArray(acts) || acts.length === 0) return '';
  const ver = acts.find((a) => a?.version)?.version;
  const curated = ver ? getVersionTitle(ver) : '';
  if (curated) return curated;
  const seen = [];
  for (const act of acts) {
    const clean = stripActSuffix(act?.title || '');
    if (clean && !seen.includes(clean)) seen.push(clean);
  }
  return seen.join(' · ') || cleanChapterTitle(acts[0]?.title || '');
}

/**
 * 解析总览地区卡的进度状态与已抵达节数
 */
export function resolveAtlasRegionState(regionRows, activeMainRow, isTracked) {
  const list = Array.isArray(regionRows) ? regionRows : [];
  let reached = 0;
  if (activeMainRow) {
    for (const row of list) {
      if (row.vi < activeMainRow.vi || (row.vi === activeMainRow.vi && row.pi <= activeMainRow.pi)) {
        reached += 1;
      }
    }
  }
  if (isTracked) return { state: 'current', cls: 'is-state-current', reached, total: list.length };
  if (reached === 0) return { state: 'future', cls: 'is-state-future', reached, total: list.length };
  return { state: 'done', cls: 'is-state-done', reached, total: list.length };
}

/**
 * 解析单个主线章节的三态进度标记
 */
export function resolveMainProgressInfo(row, activeInfo, bookmarkRowId) {
  if (!row) return { state: 'future', label: '未到达', cls: 'is-state-future' };
  if (bookmarkRowId && row.id === bookmarkRowId) {
    return { state: 'bookmarked', label: '主线断点', cls: 'is-state-bookmarked' };
  }
  const activeRow = activeInfo?.activeMainRow || null;
  const activeVi = Number.isFinite(Number(activeRow?.vi)) ? Number(activeRow.vi) : Number.isFinite(Number(activeInfo?.majorVerIdx)) ? Number(activeInfo.majorVerIdx) : -1;
  const activePi = Number.isFinite(Number(activeRow?.pi)) ? Number(activeRow.pi) : Number.isFinite(Number(activeInfo?.partIdx)) ? Number(activeInfo.partIdx) : 0;
  if (activeVi < 0) return { state: 'future', label: '未到达', cls: 'is-state-future' };

  const isHit = (activeRow?.id && row.id === activeRow.id) || (row.vi === activeVi && row.pi === activePi);
  if (isHit) {
    if (activeInfo?.isPostScript) return { state: 'postscript', label: '后日谈', cls: 'is-state-postscript' };
    return { state: 'current', label: activeInfo?.pendingOffer ? '待确认推进' : '进行中', cls: 'is-state-current' };
  }
  if (row.vi < activeVi || (row.vi === activeVi && row.pi < activePi)) {
    return { state: 'done', label: '✓ 已完成', cls: 'is-state-done' };
  }
  return { state: 'future', label: '未到达', cls: 'is-state-future' };
}

/**
 * 解析同版本多幕集合的整体三态进度与当前活跃幕下标
 */
export function resolveGroupProgressInfo(acts, activeInfo, bookmarkRowId) {
  if (!Array.isArray(acts) || acts.length === 0) {
    return { state: 'future', label: '未到达', cls: 'is-state-future', activeActIdx: -1 };
  }
  const perAct = acts.map((act) => resolveMainProgressInfo(act, activeInfo, bookmarkRowId));
  const bookIdx = perAct.findIndex((p) => p.state === 'bookmarked');
  if (bookIdx >= 0) return { ...perAct[bookIdx], activeActIdx: bookIdx };
  const liveIdx = perAct.findIndex((p) => p.state === 'current' || p.state === 'postscript');
  if (liveIdx >= 0) return { ...perAct[liveIdx], activeActIdx: liveIdx };
  if (perAct.every((p) => p.state === 'done')) return { state: 'done', label: '✓ 已完成', cls: 'is-state-done', activeActIdx: -1 };
  if (perAct.some((p) => p.state === 'done')) return { state: 'current', label: '进行中', cls: 'is-state-current', activeActIdx: -1 };
  return { state: 'future', label: '未到达', cls: 'is-state-future', activeActIdx: -1 };
}
