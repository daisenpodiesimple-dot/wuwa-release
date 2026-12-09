/**
 * @file entry-meta.js
 * @description 世界书标题括号标记（`[支线]` / `[伴星]` / `(P1-P4)` / `(简)/(繁)`）与元信息解析
 */

import {
  COMPANION_TITLE_RE,
  OFFICIAL_SIDE_QUEST_KEYS,
} from '../../../shared/contracts/companion.js';

export { COMPANION_TITLE_RE };

export const SIDE_TITLE_TAG_RE = /\[\s*(?:支线|伴星)\s*\]/;
export const SUMMARY_PART_RANGE_RE = /[（(]\s*[Pp]\s*(\d+)\s*[-–—~]\s*[Pp]\s*(\d+)\s*[）)]/;
export const SIMP_TAG_RE = /[（(]\s*[简簡]\s*[）)]/;
export const TRAD_TAG_RE = /[（(]\s*繁\s*[）)]/;
export const EXCLUDED_MAINLINE_VERSIONS = new Set(['1.4', '2.1', '2.3']);

const SIDE_QUEST_BY_VER_PART = Object.freeze({
  '2.1/1': '叶落无声',
  '2.1/2': '老人鱼海',
  '2.3/1': '唯你的长夏永不凋落',
  '2.3/2': '唯你的长夏永不凋落',
  '2.3/3': '赞妮',
  '2.3/4': '赞妮',
  '3.4/1': '边缘行者联动',
  '3.4/2': '边缘行者联动',
  '3.4/3': '边缘行者联动',
  '3.7/4': '璇心如月寄尘情',
});

const SIDE_QUEST_ALIASES = [
  ['叶落无声', /叶落无声/],
  ['老人鱼海', /老人[“"']?鱼[”"']?海/],
  ['唯你的长夏永不凋落', /唯你的长夏/],
  ['边缘行者联动', /边缘幻梦|邊緣幻夢|边缘行者/],
  ['璇心如月寄尘情', /璇心如月寄尘情/],
];

function toPosInt(val) {
  if (val === undefined || val === null || val === '') return null;
  const n = parseInt(String(val).trim(), 10);
  return Number.isFinite(n) && n >= 1 ? n : null;
}

export function getSimpTradType(entryName) {
  const s = String(entryName || '');
  if (SIMP_TAG_RE.test(s)) return 'simp';
  if (TRAD_TAG_RE.test(s)) return 'trad';
  return 'none';
}

export function extractEntryVersion(entryName) {
  const s = String(entryName || '');
  const summaryHit = s.match(/🎬\uFE0F?\s*v?(\d+\.\d+)/i);
  if (summaryHit) return summaryHit[1];
  const storyHit = s.match(/✍️\s*v?(\d+\.\d+)/i);
  if (storyHit) return storyHit[1];
  const fallback = s.match(/\bv?(\d+\.\d+)\b/i);
  return fallback ? fallback[1] : '';
}

function cleanStoryNameForMatch(entryName) {
  return String(entryName || '')
    .replace(/^✍️\s*v\d+\.\d+[\s_]*[Pp](?:art\s*)?\d+\s*(?:[：:]|\s+)\s*/, '')
    .replace(/^(?:\[\s*(?:支线|伴星)\s*\]\s*)+/, '')
    .replace(/^(?:[（(]\s*[简簡繁]\s*[）)])\s*/, '')
    .replace(/^🌙\s*/, '')
    .replace(/\s*\[@[^\]]+\]\s*$/, '')
    .trim();
}

function matchSideQuestAlias(text) {
  for (const [key, re] of SIDE_QUEST_ALIASES) {
    if (re.test(text)) return key;
  }
  for (const k of OFFICIAL_SIDE_QUEST_KEYS) {
    if (text.includes(k)) return k;
  }
  return '';
}

function resolveSideQuestFallback(ver, act, entryName) {
  const byVp = ver && act ? SIDE_QUEST_BY_VER_PART[`${ver}/${act}`] : '';
  if (byVp) return byVp;
  const cleaned = cleanStoryNameForMatch(entryName);
  const compMatch = cleaned.match(COMPANION_TITLE_RE);
  if (compMatch) return compMatch[1].trim();
  return matchSideQuestAlias(cleaned);
}

/**
 * 解析 `✍️` 剧情条目的主线/支线分类、版本号、幕号与权重幕号（直接读取标题方括号标记）
 * @param {{ name?: string, comment?: string }} entry
 */
export function resolveStoryEntryMeta(entry) {
  const name = String(entry?.name || entry?.comment || '').trim();
  const simpTrad = getSimpTradType(name);

  const nameMatch = name.match(/✍️\s*v(\d+)\.(\d+)[\s_]*[Pp](?:art\s*)?(\d+)\s*(?:[：:]|\s+)\s*(.+)$/);
  const ver = nameMatch ? `${nameMatch[1]}.${nameMatch[2]}` : extractEntryVersion(name);
  const act = nameMatch ? parseInt(nameMatch[3], 10) : null;
  let weightPart = Number.isFinite(act) ? act : null;
  if (ver === '3.4' && name.includes('我们选择天空') && Number.isFinite(weightPart) && weightPart < 4) {
    weightPart += 3;
  }

  const cleaned = cleanStoryNameForMatch(name);
  const hasBracketTag = SIDE_TITLE_TAG_RE.test(name);
  const hasLegacySideTitle =
    COMPANION_TITLE_RE.test(cleaned) ||
    cleaned.includes('伴星') ||
    Boolean(matchSideQuestAlias(cleaned));
  const key = ver && act ? `${ver}/${act}` : '';

  const kind =
    hasBracketTag ||
    hasLegacySideTitle ||
    EXCLUDED_MAINLINE_VERSIONS.has(ver) ||
    Boolean(key && Object.hasOwn(SIDE_QUEST_BY_VER_PART, key))
      ? 'side'
      : 'main';

  const quest = kind === 'side' ? resolveSideQuestFallback(ver, act, name) : '';

  return {
    kind,
    ver,
    act,
    weightPart,
    quest,
    simpTrad,
  };
}

/**
 * 解析 `🎬️` 梗概条目的主线/支线分类与分段区间 `partStart..partEnd`
 * @param {{ name?: string, comment?: string }} entry
 */
export function resolveSummaryEntryMeta(entry) {
  const name = String(entry?.name || entry?.comment || '').trim();
  const simpTrad = getSimpTradType(name);
  const ver = extractEntryVersion(name);

  const isSideSummary =
    SIDE_TITLE_TAG_RE.test(name) ||
    EXCLUDED_MAINLINE_VERSIONS.has(ver) ||
    /3\.4上/i.test(name) ||
    Boolean(matchSideQuestAlias(name));
  const kind = isSideSummary ? 'side-summary' : 'main-summary';

  let partStart = null;
  let partEnd = null;
  const rangeMatch = name.match(SUMMARY_PART_RANGE_RE);
  if (rangeMatch) {
    partStart = toPosInt(rangeMatch[1]);
    partEnd = toPosInt(rangeMatch[2]);
  } else if (kind === 'main-summary') {
    if (ver === '3.3' && (/3\.3上/.test(name) || name.includes('昨夜群星'))) {
      partStart = 1;
      partEnd = 4;
    } else if (ver === '3.3' && (/3\.3下/.test(name) || name.includes('在熔解的夜空下'))) {
      partStart = 5;
      partEnd = 7;
    } else if (ver === '3.4' && (/3\.4下/.test(name) || name.includes('我们选择天空'))) {
      partStart = 4;
      partEnd = 5;
    } else if (ver === '3.7') {
      partStart = 1;
      partEnd = 3;
    }
  }

  return {
    kind,
    ver,
    partStart,
    partEnd,
    simpTrad,
  };
}
