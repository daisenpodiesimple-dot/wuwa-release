/**
 * @file oracle-wb-helpers.js
 * @description 故事神鱼世界书章节解析、伴星映射匹配、当前章节推断与内部状态块构造纯函数
 */

import { resolveActiveStoryMap } from '../../../shared/contracts/story-shared.js';
import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { COMPANION_TITLE_RE } from '../../../shared/contracts/companion.js';
import { getHostWin } from './host-env.js';
import { getStoryWeight } from './services/mvu-bridge.js';

export const STORY_NAME_RE = /✍️\s*v(\d+)\.(\d+)[\s_]*[Pp](?:art\s*)?(\d+)\s*(?:[：:]|\s+)\s*(.+)$/;
export const KEY_VER_PART_RE = /v(\d+)\.(\d+)[\s_]*[Pp](?:art\s*)?(\d+)/i;

export function cleanEntryTitle(raw) {
  return String(raw || '')
    .replace(/^(?:\(简\)|（简）|\(繁\)|（繁）)\s*/, '')
    .replace(/^🌙\s*/, '')
    .replace(/\s*\[@[^\]]+\]\s*$/, '')
    .replace(/(?:[\s_]+@[^\s\]]+|@[^\s\])）]+)\s*$/, '')
    .replace(/\s*（(上|中|下)）/g, ' ($1)')
    .trim();
}

export function collectEntryKeys(entry) {
  const raw = [];
  if (Array.isArray(entry?.strategy?.keys)) raw.push(...entry.strategy.keys);
  if (Array.isArray(entry?.keys)) raw.push(...entry.keys);
  if (Array.isArray(entry?.key)) raw.push(...entry.key);
  return raw
    .map((k) => {
      if (k instanceof RegExp) return k.source;
      if (typeof k === 'string') return k.replace(/^\/|\/[gimsuy]*$/g, '');
      return '';
    })
    .filter(Boolean);
}

function extractSection(text, headerRe) {
  const m = headerRe.exec(text);
  if (!m) return '';
  const start = m.index + m[0].length;
  const rest = text.slice(start);
  const next = rest.search(/\n(?:\[[^\]]{2,20}\]|::\s*主[线線]事件|---+|#{1,3}\s+)/);
  return (next >= 0 ? rest.slice(0, next) : rest).trim();
}

export function parseStoryAnchorContent(entry) {
  const text = String(entry?.content || '');
  const coreGoal = extractSection(text, /\[章[节節]核心目[标標]\]/i).slice(0, 360);
  const preState = extractSection(text, /\[章[节節]前置[状狀][态態]\]/i).slice(0, 300);
  const endCondition = extractSection(text, /\[章[节節][终終]止[条條]件\]/i).slice(0, 320);

  let expectedLocation = '';
  const locMatch = preState.match(/(?:[-*•]\s*)?(?:预期|預期|初始|所在)?地[点點](?:\/环[境境])?[:：]\s*([^\n]+)/);
  if (locMatch) expectedLocation = locMatch[1].trim();

  const events = [];
  const evRe = /::\s*主[线線]事件\s*([^\n:：]{1,60}?)\s*::/g;
  const evMatches = [...text.matchAll(evRe)];
  for (let i = 0; i < evMatches.length; i++) {
    const cur = evMatches[i];
    const nextStart = i + 1 < evMatches.length ? evMatches[i + 1].index : text.length;
    const block = text.slice(cur.index + cur[0].length, nextStart);
    const title = cur[1].trim();
    const summaries = [];
    const ovMatch = block.match(/(?:^|\n)\s*>\s*事件概[况況][:：]?\s*\n([\s\S]*?)(?=\n\s*(?:>|\[|::|---)|$)/);
    if (ovMatch) {
      for (const ln of ovMatch[1].split(/\r?\n/)) {
        const t = ln.replace(/^\s*[-*•>]\s*/, '').trim();
        if (t) summaries.push(t);
      }
    }
    events.push({ index: i + 1, title, summaries: summaries.slice(0, 6) });
  }

  return { coreGoal, preState, expectedLocation, events, endCondition };
}

export function resolveActiveCompanionMap() {
  const key = ALLOWED_GLOBAL_KEYS.WUWA_SHARED;
  const hw = getHostWin();
  for (const src of [typeof globalThis !== 'undefined' ? globalThis : null, hw]) {
    const list = src?.[key]?.COMPANION_MAP;
    if (Array.isArray(list) && list.length > 0) return list;
  }
  return [];
}

export function matchCompanionByStep(version, part, title) {
  const m = String(title || '').match(COMPANION_TITLE_RE);
  if (m) return { isCompanion: true, character: m[1].trim() };
  const companionMap = resolveActiveCompanionMap();
  for (const comp of companionMap) {
    const hit = Array.isArray(comp?.steps)
      ? comp.steps.find((s) => s.sourceVer === version && Number(s.origPartNum) === Number(part))
      : null;
    if (hit) return { isCompanion: true, character: comp.character };
  }
  return { isCompanion: false, character: '' };
}

export function resolveCurrentChapterInfo(statData, storyMap, list) {
  const st = statData?._storyState;
  const activeComp = st?.activeCompanion;
  const isPostScript = activeComp
    ? false
    : Boolean(st?.isPostScript) || String(statData?.剧情?.是否为后日谈 ?? '').toLowerCase() === 'true';
  const display = String(statData?.剧情?.剧情显示 || statData?.剧情显示 || '').trim();

  let mainlineVersion = '';
  if (st && Array.isArray(storyMap) && storyMap.length > 0) {
    let idx = parseInt(st.majorVerIdx, 10);
    if (st._anchorVer) {
      const found = storyMap.findIndex((v) => v.version === st._anchorVer);
      if (found >= 0) idx = found;
    }
    if (Number.isFinite(idx) && idx >= 0 && storyMap[idx]) {
      mainlineVersion = storyMap[idx].version;
    } else if (st._anchorVer === '9.0') {
      mainlineVersion = storyMap[storyMap.length - 1].version;
    }
  }

  const dm = display.match(/v(\d+\.\d+)\s*(?:Part|P)\s*(\d+)/i);
  if (dm) {
    return { version: dm[1], part: parseInt(dm[2], 10) || 1, isPostScript, display, mainlineVersion: mainlineVersion || dm[1] };
  }

  if (activeComp?.character) {
    const comp = resolveActiveCompanionMap().find((c) => c.character === activeComp.character);
    const step = comp?.steps?.[activeComp.stepIdx] || comp?.steps?.[0];
    if (step) {
      const ver = comp.sourceVer || step.sourceVer;
      return {
        version: ver,
        part: step.origPartNum,
        isPostScript: false,
        display: display || `v${ver} Part ${step.origPartNum}: ${step.rawTitle}`,
        mainlineVersion: mainlineVersion || ver,
      };
    }
  }

  if (mainlineVersion && st) {
    const partNum = (parseInt(st.partIdx, 10) || 0) + 1;
    const disp = display || (isPostScript ? `v${mainlineVersion} 后日谈` : `v${mainlineVersion} Part ${partNum}`);
    return { version: mainlineVersion, part: partNum, isPostScript, display: disp, mainlineVersion };
  }

  const fallbackList = list.filter((it) => !it.isCompanion);
  const first = fallbackList[0] || list[0];
  if (first) {
    return {
      version: first.version,
      part: first.part,
      isPostScript,
      display: display || first.key,
      mainlineVersion: mainlineVersion || first.version,
    };
  }
  return { version: '1.0', part: 1, isPostScript, display: display || 'v1.0 Part 1', mainlineVersion: '1.0' };
}

export function formatBriefAnchor(item, tag) {
  const a = item.anchor;
  const evNames = a.events.map((e) => e.title).slice(0, 8).join('、');
  const loc = a.expectedLocation ? `｜地点：${a.expectedLocation.slice(0, 70)}` : '';
  const goal = a.coreGoal ? `｜目标：${a.coreGoal.slice(0, 120)}` : '';
  const end = a.endCondition ? `｜终止：${a.endCondition.slice(0, 90)}` : '';
  return `- [${tag}] ${item.key} ${item.title}${loc}${goal}${evNames ? `｜事件：${evNames}` : ''}${end}`;
}

export function buildSystemInternalStateBlock(statData) {
  const storyMap = resolveActiveStoryMap([]);
  const companionMap = resolveActiveCompanionMap();
  const catalogLines = storyMap.map((v) => {
    const cnt = Array.isArray(v?.parts) ? v.parts.length : 1;
    return `v${v.version}: Part 1 ~ Part ${cnt}`;
  });
  const companionLines = companionMap.map((c) => `${c.character}(v${c.sourceVer}): ${c.title}`);
  const payload = {
    _storyState: statData?._storyState || null,
    剧情显示: statData?.剧情?.剧情显示 || statData?.剧情显示 || '',
    剧情权重: getStoryWeight(statData),
    是否为后日谈: Boolean(statData?.剧情?.是否为后日谈 ?? statData?._storyState?.isPostScript),
    当前伴星: statData?.剧情?.当前伴星 ?? statData?._storyState?.activeCompanion?.character ?? null,
    已完成伴星: statData?.剧情?.已完成伴星 || {},
    指令当前值: {
      推进剧情: statData?.指令?.推进剧情 ?? null,
      跳转版本: statData?.指令?.跳转版本 ?? null,
      跳转版本_选项: statData?.指令?.跳转版本_选项 ?? null,
      修改后日谈模式为: statData?.指令?.修改后日谈模式为 ?? null,
      重置高潮计数_角色名: statData?.指令?.重置高潮计数_角色名 ?? null,
    },
    可用章节目录: catalogLines,
    ...(companionLines.length ? { 可用伴星目录: companionLines } : {}),
  };
  return `<system_internal_state>\n${JSON.stringify(payload, null, 2)}\n</system_internal_state>`;
}
