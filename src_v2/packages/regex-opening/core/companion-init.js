/**
 * @file companion-init.js
 * @description 开局支线记忆初始化工具：解析参考版本、计算已完成支线并注入 [initvar] / <initvar> YAML
 */

import {
  BUILTIN_COMPANIONS,
  compareVersionStr,
  computeAutoCompletedCompanions,
} from '../../../shared/contracts/companion.js';
import { openXmlTag, closeXmlTag } from '../data/constants.js';
import { ST_WIN } from './host-api.js';
import { state } from './state.js';

/**
 * 读取当前主线 STORY_MAP（优先缓存，再回退宿主全局 WuWaShared）
 * @returns {Array<{ version: string, parts: any[] }>}
 */
export function getActiveStoryMap() {
  if (Array.isArray(state.cachedStoryMap) && state.cachedStoryMap.length > 0) {
    return state.cachedStoryMap;
  }
  try {
    const hostMap = ST_WIN?.WuWaShared?.STORY_MAP;
    if (Array.isArray(hostMap) && hostMap.length > 0) return hostMap;
  } catch {
    // ignore
  }
  try {
    const globMap = globalThis?.WuWaShared?.STORY_MAP;
    if (Array.isArray(globMap) && globMap.length > 0) return globMap;
  } catch {
    // ignore
  }
  return [];
}

/**
 * 读取当前支线列表（优先 WuWaShared.COMPANION_MAP，回退 BUILTIN_COMPANIONS）
 * @returns {Array<{ character: string, sourceVer: string }>}
 */
export function getActiveCompanionList() {
  try {
    const hostComp = ST_WIN?.WuWaShared?.COMPANION_MAP;
    if (Array.isArray(hostComp) && hostComp.length > 0) return hostComp;
  } catch {
    // ignore
  }
  try {
    const globComp = globalThis?.WuWaShared?.COMPANION_MAP;
    if (Array.isArray(globComp) && globComp.length > 0) return globComp;
  } catch {
    // ignore
  }
  return BUILTIN_COMPANIONS;
}

/**
 * 解析当前最新主线版本号
 * @param {Array<{ version: string }>} [storyMap]
 * @returns {string}
 */
export function resolveLatestStoryVersion(storyMap) {
  const list = Array.isArray(storyMap) && storyMap.length > 0 ? storyMap : getActiveStoryMap();
  if (list.length > 0) {
    const last = list[list.length - 1];
    if (last?.version) return String(last.version);
  }
  return '3.8';
}

/**
 * 将预设中的 _anchorVer 映射为真实目标版本（'9.0' 或超出上限均映射为最新主线版本）
 * @param {string} anchorVer
 * @param {Array<{ version: string }>} [storyMap]
 * @returns {string}
 */
export function resolvePresetTargetVersion(anchorVer, storyMap) {
  const latest = resolveLatestStoryVersion(storyMap);
  const raw = String(anchorVer || '').trim();
  if (!raw || raw === '9.0' || compareVersionStr(raw, latest) > 0) {
    return latest;
  }
  return raw;
}

/**
 * 将已完成支线对象序列化为标准 YAML（空对象返回 '{}'，非空返回按子级缩进排列的多行块级映射）
 * @param {Record<string, boolean>} completedMap
 * @param {string} [entryIndent='    ']
 * @returns {string}
 */
export function formatCompanionMapYaml(completedMap, entryIndent = '    ') {
  const entries = Object.entries(completedMap || {}).filter(([, val]) => Boolean(val));
  if (entries.length === 0) return '{}';
  return entries.map(([k]) => `${entryIndent}${formatYamlKey(k)}: true`).join('\n');
}

function formatYamlKey(key) {
  const s = String(key ?? '').trim();
  if (!s || /[:#\r\n"'[\]{},&*?|>!%@`]/.test(s) || /^\s|\s$/.test(s)) {
    return JSON.stringify(s);
  }
  return s;
}

function getIndentWidth(line) {
  const m = line.match(/^(\s*)/);
  return m ? m[1].length : 0;
}

/**
 * 构建单个 YAML 字段的一行或多行（支持标量值或块级映射子行数组，自动按父级缩进再缩进两格）
 * @param {string} childIndent
 * @param {string} key
 * @param {string | string[]} val
 * @returns {string[]}
 */
function buildYamlFieldLines(childIndent, key, val) {
  if (Array.isArray(val)) {
    if (val.length === 0) return [`${childIndent}${key}: {}`];
    const nestedIndent = `${childIndent}  `;
    return [`${childIndent}${key}:`, ...val.map((line) => `${nestedIndent}${line}`)];
  }
  return [`${childIndent}${key}: ${val}`];
}

/**
 * 在指定顶级 YAML 区块内就地更新或追加标量或块级映射字段（保留原换行符与无关注释/键）
 * 支持为每个字段传入旧键别名列表，若存在旧键则就地迁移为新键并清理重复项（含多行子项）
 * @param {string} yamlText
 * @param {string} sectionName
 * @param {Array<[string, string | string[], string[]?]>} fieldPairs
 * @returns {string}
 */
export function upsertYamlSectionFields(yamlText, sectionName, fieldPairs) {
  const eol = yamlText.includes('\r\n') ? '\r\n' : '\n';
  const lines = String(yamlText || '').split(/\r?\n/);
  const secIdx = lines.findIndex((line) => {
    if (!line || /^\s/.test(line)) return false;
    const m = line.match(/^([^\s:#]+)\s*:\s*(?:#.*)?$/);
    return Boolean(m && m[1] === sectionName);
  });

  if (secIdx === -1) {
    const appended = [
      ...lines,
      `${sectionName}:`,
      ...fieldPairs.flatMap(([k, val]) => buildYamlFieldLines('  ', k, val)),
    ];
    return appended.join(eol);
  }

  let secEnd = lines.length;
  for (let i = secIdx + 1; i < lines.length; i++) {
    if (lines[i] && /^\S/.test(lines[i])) {
      secEnd = i;
      break;
    }
  }

  let childIndent = '  ';
  for (let i = secIdx + 1; i < secEnd; i++) {
    if (lines[i].trim() && !lines[i].trim().startsWith('#')) {
      const w = getIndentWidth(lines[i]);
      if (w > 0) {
        childIndent = lines[i].slice(0, w);
        break;
      }
    }
  }
  const childIndentLen = childIndent.length;

  for (const [key, val, legacyKeys] of fieldPairs) {
    const fieldLines = buildYamlFieldLines(childIndent, key, val);
    const aliasSet = new Set(Array.isArray(legacyKeys) ? legacyKeys.filter(Boolean) : []);
    const matches = [];
    for (let i = secIdx + 1; i < secEnd; i++) {
      const cur = lines[i];
      if (!cur.trim() || cur.trim().startsWith('#')) continue;
      if (getIndentWidth(cur) !== childIndentLen) continue;
      const keyMatch = cur.trimStart().match(/^([^\s:#]+)\s*:(.*)$/);
      if (!keyMatch) continue;
      const matchedName = keyMatch[1];
      if (matchedName !== key && !aliasSet.has(matchedName)) continue;
      // 若旧值是无同行内容的块级映射/列表，先计算其下方更深缩进的子行范围
      let rmEnd = i + 1;
      while (rmEnd < secEnd) {
        const nextLine = lines[rmEnd];
        if (!nextLine.trim() || nextLine.trim().startsWith('#')) break;
        if (getIndentWidth(nextLine) > childIndentLen) rmEnd++;
        else break;
      }
      matches.push({ idx: i, end: rmEnd, isPrimary: matchedName === key });
      i = rmEnd - 1;
    }

    if (matches.length > 0) {
      const keepTarget = matches.find((m) => m.isPrimary) || matches[0];
      for (let k = matches.length - 1; k >= 0; k--) {
        const m = matches[k];
        const oldCount = m.end - m.idx;
        if (m === keepTarget) {
          lines.splice(m.idx, oldCount, ...fieldLines);
          secEnd += fieldLines.length - oldCount;
        } else {
          lines.splice(m.idx, oldCount);
          secEnd -= oldCount;
        }
      }
    } else {
      let insertAt = secIdx + 1;
      for (let i = secIdx + 1; i < secEnd; i++) {
        if (lines[i].trim()) insertAt = i + 1;
      }
      lines.splice(insertAt, 0, ...fieldLines);
      secEnd += fieldLines.length;
    }
  }

  return lines.join(eol);
}

/**
 * 向 [initvar] / <initvar> YAML 文本写入支线完成映射与 v4 状态标记（标准块级 YAML）
 * @param {string} yamlText
 * @param {{ completedMap: Record<string, boolean>, autoUnlock: boolean }} opts
 * @returns {string}
 */
export function injectCompanionFieldsIntoYaml(yamlText, { completedMap, autoUnlock }) {
  const autoFlag = Boolean(autoUnlock);
  let out = upsertYamlSectionFields(yamlText, '_storyState', [
    ['_schemaVer', '4'],
    ['_companionAutoUnlock', String(autoFlag)],
    ['_companionMigrated', 'true'],
    ['_sideQuestMigrated', 'true'],
  ]);
  const completedEntries = Object.entries(completedMap || {})
    .filter(([, val]) => Boolean(val))
    .map(([k]) => `${formatYamlKey(k)}: true`);
  out = upsertYamlSectionFields(out, '剧情', [
    ['已完成支线', completedEntries.length > 0 ? completedEntries : '{}', ['已完成伴星']],
    ['当前支线', 'null', ['当前伴星']],
  ]);
  return out;
}

/**
 * 在预设开场白文本拉取后、写入聊天消息前，原地注入 <initvar> 支线字段
 * @param {string} rawText
 * @param {boolean} autoUnlock
 * @returns {string}
 */
export function injectCompanionIntoPresetText(rawText, autoUnlock) {
  const text = String(rawText || '');
  const openTag = openXmlTag('initvar');
  const closeTag = closeXmlTag('initvar');
  const startIdx = text.indexOf(openTag);
  if (startIdx === -1) return text;
  const bodyStart = startIdx + openTag.length;
  const endIdx = text.indexOf(closeTag, bodyStart);
  if (endIdx === -1) return text;

  const yamlBody = text.slice(bodyStart, endIdx);
  const anchorMatch = yamlBody.match(/^\s*_anchorVer:\s*['"]?([^'"\r\n]+)['"]?/m);
  const targetVer = resolvePresetTargetVersion(anchorMatch ? anchorMatch[1] : '9.0');
  const enabled = Boolean(autoUnlock);
  const completedMap = enabled
    ? computeAutoCompletedCompanions(targetVer, getActiveCompanionList())
    : {};
  const nextYaml = injectCompanionFieldsIntoYaml(yamlBody, {
    completedMap,
    autoUnlock: enabled,
  });

  return text.slice(0, bodyStart) + nextYaml + text.slice(endIdx);
}
