/**
 * @file story-db.js
 * @description 鸣潮剧情章节数据库单一真理源（v1.0 ~ v3.8）、解析器与章节推进纯计算辅助
 */

import { publishWuWaShared, resolveActiveStoryMap } from '../../../shared/contracts/story-shared.js';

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
v2.4 Part 2: 荣耀暗面 (下)
v2.5 Part 1: 捕梦于神秘园中 (上)
v2.5 Part 2: 捕梦于神秘园中 (中)
v2.5 Part 3: 捕梦于神秘园中 (下)
v2.6 Part 1: 灼我以烈阳
v2.6 Part 2: 今夜，注定属于月亮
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

/**
 * 解析章节纯文本为版本数组
 * @param {string} text
 * @returns {Array<{ version: string, parts: string[] }>}
 */
export function parseStory(text) {
  const lines = String(text || '').trim().split('\n');
  const versions = [];
  let currentVer = null;
  const regex = /v\s*(\d+\.\d+)\s+Part\s+(\d+)\s*[:：]\s*(.+)/i;
  const regexSimple = /v\s*(\d+\.\d+)\s+Part\s+(\d+)\s*$/i;
  const regexNoPart = /v\s*(\d+\.\d+)\s*[:：]\s*(.+)/i;

  for (const line of lines) {
    if (!line.trim()) continue;
    let verNum;
    let partNum;
    let title;
    let match = line.match(regex);
    if (match) {
      verNum = match[1];
      partNum = parseInt(match[2], 10);
      title = match[3].trim();
    } else {
      match = line.match(regexSimple);
      if (match) {
        verNum = match[1];
        partNum = parseInt(match[2], 10);
        title = '未知章节';
      } else {
        match = line.match(regexNoPart);
        if (match) {
          verNum = match[1];
          partNum = 1;
          title = match[2].trim();
        }
      }
    }
    if (match) {
      if (!currentVer || currentVer.version !== verNum) {
        currentVer = { version: verNum, parts: [] };
        versions.push(currentVer);
      }
      while (currentVer.parts.length < partNum - 1) {
        currentVer.parts.push('未知过渡章节');
      }
      currentVer.parts.push(title);
    }
  }
  return versions;
}

export const LOCAL_STORY_MAP = parseStory(rawStoryText);

export const SharedData = {
  STORY_MAP: LOCAL_STORY_MAP,
  rawStoryText,
  isReady: true,
};

/**
 * 从世界书条目列表动态解析 `✍️` 剧情章节树（跳过 `(繁)` 镜像、自动剥离简繁前缀与末尾 `[@作者]` 署名）
 * 同时兼容新版标准命名（`✍️v3.8 P1：予以明日的花束 (上) [@作者]`）与历史旧版世界书命名
 * @param {Array<{ name?: string, comment?: string }>} entries
 * @returns {{ storyMap: Array<{ version: string, parts: string[] }>, rawText: string }}
 */
export function parseWorldbookEntriesToStoryMap(entries) {
  if (!Array.isArray(entries) || entries.length === 0) {
    return { storyMap: [], rawText: '' };
  }

  /** @type {Map<string, { major: number, minor: number, partsMap: Map<number, string> }>} */
  const verGroups = new Map();

  for (const entry of entries) {
    const rawName = String(entry?.name || entry?.comment || '').trim();
    if (!rawName.includes('✍️')) continue;
    // 跳过繁体镜像副本，避免同一章节重复计入
    if (/\(繁\)|（繁）/.test(rawName)) continue;

    const match = rawName.match(/✍️\s*v(\d+)\.(\d+)[\s_]*[Pp](?:art\s*)?(\d+)\s*(?:[：:]|\s+)\s*(.+)$/);
    if (!match) continue;

    const major = parseInt(match[1], 10);
    const minor = parseInt(match[2], 10);
    const verStr = `${match[1]}.${match[2]}`;
    const partNum = parseInt(match[3], 10);
    if (!Number.isFinite(partNum) || partNum < 1) continue;

    let cleanTitle = match[4]
      .replace(/^(?:\(简\)|（简）)\s*/, '')
      .replace(/^🌙\s*/, '')
      .replace(/\s*\[@[^\]]+\]\s*$/, '')
      .replace(/(?:[\s_]+@[^\s\]]+|@[^\s\])）]+)\s*$/, '')
      .replace(/\s*（(上|中|下)）/g, ' ($1)')
      .trim();

    if (!cleanTitle) cleanTitle = '未知章节';

    let group = verGroups.get(verStr);
    if (!group) {
      group = { major, minor, partsMap: new Map() };
      verGroups.set(verStr, group);
    }
    group.partsMap.set(partNum, cleanTitle);
  }

  const sortedVers = [...verGroups.entries()].sort(
    (a, b) => a[1].major * 1000 + a[1].minor - (b[1].major * 1000 + b[1].minor)
  );

  const storyMap = [];
  const lines = [];
  for (const [version, group] of sortedVers) {
    const maxPart = Math.max(...group.partsMap.keys());
    const parts = [];
    for (let p = 1; p <= maxPart; p++) {
      const t = group.partsMap.get(p) || '未知过渡章节';
      parts.push(t);
      lines.push(`v${version} Part ${p}: ${t}`);
    }
    storyMap.push({ version, parts });
  }

  return { storyMap, rawText: lines.join('\n') };
}

/**
 * 将本地兜底剧情数据库发布至全局 `WuWaShared`（0ms 冷启动兜底，不覆盖已加载的世界书权威源）
 * @returns {number}
 */
export function exposeStoryDatabase() {
  return publishWuWaShared(SharedData, { force: false });
}

/**
 * 扫描当前角色卡绑定世界书并刷新权威 `WuWaShared.STORY_MAP`
 * @param {() => Promise<{ bookName: string, entries: Array<Record<string, any>> } | null>} readerFn
 * @returns {Promise<boolean>} 是否成功从世界书解析出章节树
 */
export async function syncStoryMapFromWorldbook(readerFn) {
  if (typeof readerFn !== 'function') return false;
  const wb = await readerFn();
  if (!wb || !Array.isArray(wb.entries)) return false;

  const { storyMap, rawText } = parseWorldbookEntriesToStoryMap(wb.entries);
  if (storyMap.length === 0) return false;

  publishWuWaShared(
    {
      STORY_MAP: storyMap,
      rawStoryText: rawText,
      bookName: wb.bookName,
      source: 'worldbook',
      isReady: true,
    },
    { force: true }
  );
  return true;
}

/**
 * 获取当前最新可用的章节映射表
 * @returns {Array<{ version: string, parts: string[] }>}
 */
export function getStoryMap() {
  return resolveActiveStoryMap(LOCAL_STORY_MAP);
}

/**
 * 生成显示用的剧情章节标题字符串（100% 复刻原版格式）
 * @param {number} majorVerIdx
 * @param {number} partIdx
 * @param {boolean} isPostScript
 * @param {Array<{ version: string, parts: string[] }>} [customMap]
 * @returns {string}
 */
export function getStoryDisplayString(majorVerIdx, partIdx, isPostScript, customMap) {
  const storyMap = customMap || getStoryMap();
  if (!storyMap || storyMap.length === 0) return 'Database Missing';

  let mIdx = parseInt(majorVerIdx, 10);
  if (!Number.isFinite(mIdx) || mIdx < 0) mIdx = 0;
  if (mIdx >= storyMap.length) mIdx = storyMap.length - 1;
  const currentVerObj = storyMap[mIdx];
  if (!currentVerObj) return 'Data Error';

  let pIdx = parseInt(partIdx, 10);
  if (!Number.isFinite(pIdx) || pIdx < 0) pIdx = 0;
  if (pIdx >= currentVerObj.parts.length) pIdx = currentVerObj.parts.length - 1;
  const rawTitle = currentVerObj.parts[pIdx];
  const verStr = currentVerObj.version;
  const partVal = pIdx + 1;

  if (isPostScript) {
    const cleanTitle = rawTitle.replace(/\s*[（(](上|中|下)[）)]/g, '');
    return `v${verStr} 后日谈: ${cleanTitle} (已完结)`;
  }
  return `v${verStr} Part ${partVal}: ${rawTitle}`;
}

/**
 * 计算按顺序推进一格后的目标章节状态（纯函数）
 * @param {Array<{ version: string, parts: string[] }>} storyMap
 * @param {number} majorVerIdx
 * @param {number} partIdx
 * @param {boolean} isPostScript
 */
export function computeNextStoryStep(storyMap, majorVerIdx, partIdx, isPostScript) {
  let nextMajor = majorVerIdx;
  let nextPart = partIdx;
  let nextPS = Boolean(isPostScript);
  let hitFinalEnd = false;

  const currentVerData = storyMap[nextMajor];
  if (currentVerData) {
    const totalParts = currentVerData.parts.length;
    if (nextPS) {
      if (nextPart >= totalParts - 1) {
        nextPS = false;
        nextMajor += 1;
        nextPart = 0;
        if (nextMajor >= storyMap.length) {
          nextMajor = storyMap.length - 1;
          nextPS = true;
          hitFinalEnd = true;
        }
      } else {
        nextPS = false;
        nextPart += 1;
      }
    } else if (nextPart >= totalParts - 1) {
      nextPS = true;
    } else {
      nextPart += 1;
    }
  }

  return {
    majorVerIdx: nextMajor,
    partIdx: nextPart,
    isPostScript: nextPS,
    hitFinalEnd,
  };
}
