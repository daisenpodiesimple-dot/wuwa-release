/**
 * @file story-db.js
 * @description 鸣潮主线与伴星章节数据库真源：动态剥离伴星条目、暴露 WuWaShared 与步进演算接口
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { publishWuWaShared, resolveActiveStoryMap } from '../../../shared/contracts/story-shared.js';
import { normalizeVersion } from '../../../shared/utils/common.js';
import { emitRuntimeEvent } from '../core/runtime-events.js';
import {
  buildMapsFromParsedItems,
  cleanRawChapterTitle,
  formatStoryDisplayString,
  mergeCompanionMaps,
  resolveStoryPartIdx,
  resolveWeightPartNum,
  runComputeNextStoryStep,
} from '../core/story-step-engine.js';

export { resolveStoryPartIdx, resolveWeightPartNum };

const SIDE_TITLE_TAG_RE = /\[\s*(?:支线|伴星)\s*\]/;

export const rawStoryText = `
v1.0 Part 1: 但觉今州胜旧州 (上)
v1.0 Part 2: 但觉今州胜旧州 (中)
v1.0 Part 3: 但觉今州胜旧州 (下)
v1.0 Part 4: 吟霖伴星-此际我独行 (上)
v1.0 Part 5: 吟霖伴星-此际我独行 (下)
v1.1 Part 1: 往岁乘霄醒惊蛰 (上)
v1.1 Part 2: 往岁乘霄醒惊蛰 (中)
v1.1 Part 3: 往岁乘霄醒惊蛰 (下)
v1.1 Part 4: 长离伴星-离火弈长生 (上)
v1.1 Part 5: 长离伴星-离火弈长生 (下)
v1.2 Part 1: 天上月华人如愿 (上)
v1.2 Part 2: 天上月华人如愿 (下)
v1.2 Part 3: 折枝伴星-自问丹青
v1.3 Part 1: 行至海岸尽头 (上)
v1.3 Part 2: 行至海岸尽头 (中)
v1.3 Part 3: 行至海岸尽头 (下)
v1.3 Part 4: 安可伴星-小小羊咩大冒险 (上)
v1.3 Part 5: 安可伴星-小小羊咩大冒险 (下)
v1.4 Part 1: 椿伴星-小径分叉的星海
v2.0 Part 1: 致缄默以欢歌 (上)
v2.0 Part 2: 致缄默以欢歌 (中)
v2.0 Part 3: 致缄默以欢歌 (下)
v2.0 Part 4: 珂莱塔伴星-如果在雨夜，一个家族 (上)
v2.0 Part 5: 珂莱塔伴星-如果在雨夜，一个家族 (下)
v2.0 Part 6: 洛可可伴星-今夜星光灿烂 (上)
v2.0 Part 7: 洛可可伴星-今夜星光灿烂 (下)
v2.1 Part 1: 叶落无声
v2.1 Part 2: 老人鱼海
v2.2 Part 1: 圣者，忤逆者，告死者 (上)
v2.2 Part 2: 圣者，忤逆者，告死者 (中)
v2.2 Part 3: 圣者，忤逆者，告死者 (下)
v2.2 Part 4: 坎特蕾拉伴星-幽夜幻梦 (上)
v2.2 Part 5: 坎特蕾拉伴星-幽夜幻梦 (下)
v2.3 Part 1: 唯你的长夏永不凋落 (上)
v2.3 Part 2: 唯你的长夏永不凋落 (下)
v2.3 Part 3: 赞妮伴星-夜行的焰光 (上)
v2.3 Part 4: 赞妮伴星-夜行的焰光 (下)
v2.4 Part 1: 荣耀暗面 (上)
v2.4 Part 2: 荣耀暗面 (中)
v2.4 Part 3: 荣耀暗面 (下)
v2.5 Part 1: 捕梦于神秘园中 (上)
v2.5 Part 2: 捕梦于神秘园中 (中)
v2.5 Part 3: 捕梦于神秘园中 (下)
v2.6 Part 1: 灼我以烈阳 (上)
v2.6 Part 2: 灼我以烈阳 (下)
v2.6 Part 3: 今夜，注定属于月亮 (上)
v2.6 Part 4: 今夜，注定属于月亮 (下)
v2.7 Part 1: 暗潮将映的黎明 (上)
v2.7 Part 2: 暗潮将映的黎明 (中)
v2.7 Part 3: 暗潮将映的黎明 (下)
v2.8 Part 1: 曙光停摆于荒地之上 (上)
v2.8 Part 2: 曙光停摆于荒地之上 (下)
v3.0 Part 1: 冰原下的星炬 (上)
v3.0 Part 2: 冰原下的星炬 (下)
v3.0 Part 3: 致第二次日出 (上)
v3.0 Part 4: 致第二次日出 (下)
v3.1 Part 1: 远航星 (上)
v3.1 Part 2: 远航星 (中)
v3.1 Part 3: 远航星 (下)
v3.1 Part 4: 日光落处 (上)
v3.1 Part 5: 日光落处 (下)
v3.2 Part 1: 影下不落的黄金 (上)
v3.2 Part 2: 影下不落的黄金 (中)
v3.2 Part 3: 影下不落的黄金 (下)
v3.2 Part 4: 影面颠倒的兔影
v3.3 Part 1: 昨夜群星 (上)
v3.3 Part 2: 昨夜群星 (中)
v3.3 Part 3: 昨夜群星 (下)
v3.3 Part 4: 春风祝颂你的旅途
v3.3 Part 5: 在熔解的夜空下 (上)
v3.3 Part 6: 在熔解的夜空下 (中)
v3.3 Part 7: 在熔解的夜空下 (下)
v3.4 Part 1: 边缘行者联动 - 边缘幻梦 (上)
v3.4 Part 2: 边缘行者联动 - 边缘幻梦 (中)
v3.4 Part 3: 边缘行者联动 - 边缘幻梦 (下)
v3.4 Part 4: 我们选择天空 (上)
v3.4 Part 5: 我们选择天空 (下)
v3.5 Part 1: 遗音扶剑，荡梦而歌 (上)
v3.5 Part 2: 遗音扶剑，荡梦而歌 (中)
v3.5 Part 3: 遗音扶剑，荡梦而歌 (下)
v3.6 Part 1: 烟云幽远心剑鸣 (上)
v3.6 Part 2: 烟云幽远心剑鸣 (中)
v3.6 Part 3: 烟云幽远心剑鸣 (下)
v3.7 Part 1: 梦枢心相由心生 (上)
v3.7 Part 2: 梦枢心相由心生 (中)
v3.7 Part 3: 梦枢心相由心生 (下)
v3.7 Part 4: 璇心如月寄尘情
v3.8 Part 1: 予以明日的花束 (上)
v3.8 Part 2: 予以明日的花束 (下)
`;

export function parseStoryAndCompanions(text) {
  const lines = String(text || '').trim().split('\n');
  const items = [];
  const regex = /^v\s*(\d+)\.(\d+)\s+Part\s+(\d+)\s*[:：]\s*(.+)$/i;
  const regexSimple = /^v\s*(\d+)\.(\d+)\s+Part\s+(\d+)\s*$/i;
  const regexNoPart = /^v\s*(\d+)\.(\d+)\s*[:：]\s*(.+)$/i;

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) continue;
    let m = line.match(regex);
    let majorStr, minorStr, partNum, title;
    if (m) {
      [, majorStr, minorStr, partNum, title] = m;
    } else if ((m = line.match(regexSimple))) {
      [, majorStr, minorStr, partNum] = m;
      title = '未知章节';
    } else if ((m = line.match(regexNoPart))) {
      [, majorStr, minorStr, title] = m;
      partNum = 1;
    } else {
      continue;
    }
    const verStr = normalizeVersion(`${majorStr}.${minorStr}`);
    items.push({
      major: parseInt(majorStr, 10),
      minor: parseInt(minorStr, 10),
      verStr,
      partNum: parseInt(partNum, 10),
      cleanTitle: cleanRawChapterTitle(title),
      entryName: line,
    });
  }
  return buildMapsFromParsedItems(items);
}

const LOCAL_PARSED = parseStoryAndCompanions(rawStoryText);
export const LOCAL_STORY_MAP = LOCAL_PARSED.storyMap;
export const LOCAL_COMPANION_MAP = LOCAL_PARSED.companionMap;

export function parseWorldbookEntriesToStoryMap(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { storyMap: [], companionMap: [], rawText: '' };
  }
  const items = [];
  for (const entry of entries) {
    const rawName = String(entry?.name || entry?.comment || '').trim();
    if (!rawName.includes('✍️')) continue;
    if (/\(繁\)|（繁）/.test(rawName)) continue;

    const match = rawName.match(/✍️\s*v(\d+)\.(\d+)[\s_]*[Pp](?:art\s*)?(\d+)\s*(?:[：:]|\s+)\s*(.+)$/);
    if (!match) continue;

    const [, majorStr, minorStr, partStr, rawTitleText] = match;
    const verStr = normalizeVersion(`${majorStr}.${minorStr}`);
    const partNum = parseInt(partStr, 10);
    if (!Number.isFinite(partNum) || partNum < 1) continue;

    const hasSideTag = SIDE_TITLE_TAG_RE.test(rawName);
    const strippedTitle = rawTitleText.replace(/^\s*(?:\[\s*(?:支线|伴星)\s*\]\s*)+/, '').trim();
    const cleanTitle = cleanRawChapterTitle(strippedTitle);
    const isSide = hasSideTag || cleanTitle.includes('伴星');
    const weightPartNum =
      verStr === '3.4' && cleanTitle.includes('我们选择天空') && partNum < 4 ? partNum + 3 : partNum;

    items.push({
      major: parseInt(majorStr, 10),
      minor: parseInt(minorStr, 10),
      verStr,
      partNum,
      weightPartNum,
      cleanTitle,
      entryName: rawName,
      metaKind: isSide ? 'side' : '',
    });
  }
  return buildMapsFromParsedItems(items);
}

export function getStoryDisplayString(stateOrMajor, partIdx, isPostScript, customMap) {
  let state, storyMap, companionMap;
  if (stateOrMajor && typeof stateOrMajor === 'object') {
    state = stateOrMajor;
    storyMap = Array.isArray(partIdx) ? partIdx : getStoryMap();
    companionMap = Array.isArray(isPostScript) ? isPostScript : getCompanionMap();
  } else {
    state = { majorVerIdx: stateOrMajor, partIdx, isPostScript: Boolean(isPostScript) };
    storyMap = Array.isArray(customMap) ? customMap : getStoryMap();
    companionMap = getCompanionMap();
  }
  return formatStoryDisplayString(state, storyMap, companionMap);
}

export function computeNextStoryStep(stateOrMap, storyMapOrMajor, companionMapOrPart, optsOrPs) {
  let state, storyMap, companionMap, opts;
  if (Array.isArray(stateOrMap)) {
    storyMap = stateOrMap;
    state = { majorVerIdx: storyMapOrMajor, partIdx: companionMapOrPart, isPostScript: Boolean(optsOrPs) };
    companionMap = getCompanionMap();
    opts = {};
  } else {
    state = stateOrMap || {};
    storyMap = Array.isArray(storyMapOrMajor) ? storyMapOrMajor : getStoryMap();
    companionMap = Array.isArray(companionMapOrPart) ? companionMapOrPart : getCompanionMap();
    opts = optsOrPs && typeof optsOrPs === 'object' ? optsOrPs : {};
  }
  return runComputeNextStoryStep(state, storyMap, companionMap, opts);
}

export const SharedData = {
  STORY_MAP: LOCAL_STORY_MAP,
  COMPANION_MAP: LOCAL_COMPANION_MAP,
  LOCAL_STORY_MAP,
  rawStoryText: LOCAL_PARSED.rawText,
  getStoryDisplayString,
  computeNextStoryStep,
  isReady: true,
};

export function exposeStoryDatabase() {
  return publishWuWaShared(SharedData, { force: false });
}

export function refreshStoryMapFromWorldbook(entries, extraMeta = {}) {
  const { storyMap, companionMap: scanned, rawText } = parseWorldbookEntriesToStoryMap(entries);
  if (storyMap.length === 0) return null;
  const companionMap = mergeCompanionMaps(scanned, LOCAL_COMPANION_MAP);
  publishWuWaShared(
    {
      STORY_MAP: storyMap,
      COMPANION_MAP: companionMap,
      LOCAL_STORY_MAP,
      rawStoryText: rawText,
      getStoryDisplayString,
      computeNextStoryStep,
      bookName: extraMeta.bookName || '',
      source: 'worldbook',
      isReady: true,
    },
    { force: true }
  );
  emitRuntimeEvent('story-map-updated', { storyMap, companionMap, bookName: extraMeta.bookName || '' });
  return { storyMap, companionMap, rawText };
}

export async function syncStoryMapFromWorldbook(readerFn) {
  if (typeof readerFn !== 'function') return false;
  const wb = await readerFn();
  if (!wb || !Array.isArray(wb.entries)) return false;
  return Boolean(refreshStoryMapFromWorldbook(wb.entries, { bookName: wb.bookName }));
}

export function getStoryMap() {
  return resolveActiveStoryMap(LOCAL_STORY_MAP);
}

export function getCompanionMap() {
  const key = ALLOWED_GLOBAL_KEYS.WUWA_SHARED;
  const targets = [
    typeof globalThis !== 'undefined' ? globalThis : null,
    typeof window !== 'undefined' ? window : null,
    typeof parent !== 'undefined' ? parent : null,
    typeof top !== 'undefined' ? top : null,
    getHostWindow(),
  ];
  let best = LOCAL_COMPANION_MAP;
  for (const t of targets) {
    try {
      const shared = t?.[key];
      const list = shared?.COMPANION_MAP;
      if (Array.isArray(list) && list.length > 0) {
        if (shared.source === 'worldbook') return list;
        if (list.length > best.length) best = list;
      }
    } catch {
      // ignore cross-origin
    }
  }
  return best;
}
