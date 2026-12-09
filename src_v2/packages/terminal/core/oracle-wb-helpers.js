/**
 * @file oracle-wb-helpers.js
 * @description 故事神鱼世界书章节解析、14 项支线映射、三态当前章节推断与内部状态块构造纯函数
 */

import { resolveActiveStoryMap } from '../../../shared/contracts/story-shared.js';
import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { toSmartBool } from '../../../shared/utils/common.js';
import {
  BUILTIN_COMPANIONS,
  COMPANION_TITLE_RE,
  SIDE_QUEST_PART_KEYS,
  getCompanionStatusList,
  getCompletedSideQuestsMap,
  getCurrentSideQuest,
  getSideQuestDisplayName,
  matchBuiltinSideQuestByVerPart,
  resolveSideQuestEntry,
} from '../../../shared/contracts/companion.js';
import { getHostWin } from './host-env.js';
import { getStoryWeight } from './services/mvu-bridge.js';

export const STORY_NAME_RE = /✍️\s*v(\d+)\.(\d+)[\s_]*[Pp](?:art\s*)?(\d+)\s*(?:[：:]|\s+)\s*(.+)$/;
export const KEY_VER_PART_RE = /v(\d+)\.(\d+)[\s_]*[Pp](?:art\s*)?(\d+)/i;
const SIDE_TITLE_TAG_RE = /\[\s*(?:支线|伴星)\s*\]/;

const FALLBACK_COMPANION_MAP = BUILTIN_COMPANIONS.map((item) => {
  const stepKeys = SIDE_QUEST_PART_KEYS[item.character] || [];
  const steps = stepKeys.map((pk, idx) => {
    const [ver, pStr] = pk.split('/');
    const origPartNum = parseInt(pStr, 10) || idx + 1;
    return {
      origPartNum,
      sourceVer: ver || item.sourceVer,
      rawTitle: item.title,
      title: item.title,
      keyword: `v${ver || item.sourceVer} Part ${origPartNum}`,
    };
  });
  return { ...item, displayTitle: getSideQuestDisplayName(item), steps };
});

export function cleanEntryTitle(raw) {
  return String(raw || '')
    .replace(/^\s*(?:\[\s*(?:支线|伴星)\s*\]\s*)+/, '')
    .replace(/^[（(]\s*[简簡繁]\s*[）)]\s*/, '')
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

export function resolvePartWeightNum(verObj, partIdx) {
  const idx = Math.max(0, parseInt(partIdx, 10) || 0);
  const part = verObj?.parts?.[idx];
  if (part && typeof part === 'object' && Number.isFinite(Number(part.weightPartNum))) {
    return Number(part.weightPartNum);
  }
  const metaWeight = verObj?.partMeta?.[idx]?.weightPartNum;
  if (Number.isFinite(Number(metaWeight)) && Number(metaWeight) > 0) return Number(metaWeight);
  const arrWeight = verObj?.partWeights?.[idx];
  if (Number.isFinite(Number(arrWeight)) && Number(arrWeight) > 0) return Number(arrWeight);
  if (verObj?.version === '3.4' && String(typeof part === 'object' ? part?.title : part || '').includes('我们选择天空')) {
    return idx + 4;
  }
  return idx + 1;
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
  return FALLBACK_COMPANION_MAP;
}

export function matchCompanionByStep(version, part, title, rawName = '') {
  const companionMap = resolveActiveCompanionMap();
  const mk = (character, displayName, questType = 'character') => ({
    isCompanion: true,
    character,
    displayName,
    questType,
  });
  for (const comp of companionMap) {
    const hit = Array.isArray(comp?.steps)
      ? comp.steps.find((s) => s.sourceVer === version && Number(s.origPartNum) === Number(part))
      : null;
    if (hit) return mk(comp.character, getSideQuestDisplayName(comp), comp.questType || 'character');
  }
  const byBuiltin = matchBuiltinSideQuestByVerPart(version, part);
  if (byBuiltin) return mk(byBuiltin.character, getSideQuestDisplayName(byBuiltin), byBuiltin.questType || 'character');
  const m = String(title || '').match(COMPANION_TITLE_RE);
  if (m) {
    const ch = m[1].trim();
    const def = resolveSideQuestEntry(ch, companionMap);
    return mk(def?.character || ch, def ? getSideQuestDisplayName(def) : `${ch} · ${m[2].trim()}`, def?.questType || 'character');
  }
  if (SIDE_TITLE_TAG_RE.test(String(rawName || ''))) {
    const def = resolveSideQuestEntry(title, companionMap);
    const ch = def?.character || String(title || '').replace(/\s*[（(](上|中|下)[）)]/g, '').trim();
    return mk(ch, def ? getSideQuestDisplayName(def) : ch, def?.questType || 'side');
  }
  return { isCompanion: false, character: '', displayName: '', questType: '' };
}

function resolveMainlineAnchor(st, storyMap, list = [], fallbackVer = '', isPostScriptHint = false) {
  const hasStoryMap = Array.isArray(storyMap) && storyMap.length > 0;
  if (hasStoryMap && (st || fallbackVer)) {
    const hasIdx = st && Number.isFinite(parseInt(st.majorVerIdx, 10));
    let idx = hasIdx ? parseInt(st.majorVerIdx, 10) : -1;
    const verHint = st?._anchorVer || fallbackVer;
    if (verHint) {
      const found = storyMap.findIndex((v) => v.version === verHint);
      if (found >= 0) idx = found;
    }
    if (!Number.isFinite(idx) || idx < 0 || idx >= storyMap.length) {
      idx = verHint === '9.0' ? storyMap.length - 1 : Math.max(0, Math.min(idx || 0, storyMap.length - 1));
    }
    const verObj = storyMap[idx] || null;
    const maxP = Math.max(1, verObj?.parts?.length || 1);
    const hasPartIdx = st && Number.isFinite(parseInt(st.partIdx, 10));
    const rawPartIdx = hasPartIdx ? parseInt(st.partIdx, 10) : (isPostScriptHint ? maxP - 1 : 0);
    const partIdx = Math.max(0, Math.min(rawPartIdx, maxP - 1));
    const partNum = verObj ? resolvePartWeightNum(verObj, partIdx) : partIdx + 1;
    return { verObj, version: verObj?.version || verHint || '', partIdx, partNum };
  }
  const ver = String(st?._anchorVer || fallbackVer || '').trim();
  const verMain = ver && Array.isArray(list)
    ? list
        .filter((it) => it && !it.isCompanion && it.version === ver && Number.isFinite(Number(it.part)))
        .sort((a, b) => Number(a.part) - Number(b.part))
    : [];
  const hasPartIdx = st && Number.isFinite(parseInt(st.partIdx, 10));
  if (verMain.length > 0) {
    const rawIdx = hasPartIdx ? parseInt(st.partIdx, 10) : (isPostScriptHint ? verMain.length - 1 : 0);
    const partIdx = Math.max(0, Math.min(rawIdx, verMain.length - 1));
    return { verObj: null, version: ver, partIdx, partNum: Number(verMain[partIdx].part) };
  }
  const partIdx = hasPartIdx ? Math.max(0, parseInt(st.partIdx, 10)) : (isPostScriptHint && ver === '3.4' ? 1 : 0);
  const partNum = ver === '3.4' ? partIdx + 4 : partIdx + 1;
  return { verObj: null, version: ver, partIdx, partNum };
}

export function resolveCurrentChapterInfo(statData, storyMap, list = []) {
  const st = statData?._storyState;
  const stCompChar = String(st?.activeCompanion?.character ?? '').trim();
  const statCompChar = String(getCurrentSideQuest(statData) || '').trim();
  const activeComp = stCompChar
    ? { ...st.activeCompanion, character: stCompChar }
    : (statCompChar ? { character: statCompChar, stepIdx: 0 } : null);
  const companionMap = resolveActiveCompanionMap();
  const display = String(statData?.剧情?.剧情显示 || statData?.剧情显示 || '').trim();
  const dm = display.match(/v(\d+\.\d+)\s*(?:Part|P)\s*(\d+)/i);
  const epiDisplayMatch = !dm ? display.match(/v(\d+\.\d+)\s*后日谈/i) : null;
  const fallbackVer = dm?.[1] || epiDisplayMatch?.[1] || '';
  const rawPs = st?.isPostScript ?? statData?.剧情?.是否为后日谈;
  const isPostScript = activeComp
    ? false
    : (rawPs === undefined || rawPs === null ? Boolean(epiDisplayMatch) : toSmartBool(rawPs));
  const mainlineIsPostScript = activeComp ? toSmartBool(activeComp.returnMain?.isPostScript, true) : isPostScript;
  const mainAnchor = resolveMainlineAnchor(
    activeComp?.returnMain || st,
    storyMap,
    list,
    activeComp ? '' : fallbackVer,
    mainlineIsPostScript
  );
  const mainlineVersion = mainAnchor.version;
  const returnMainDisplay = mainlineVersion
    ? (mainlineIsPostScript ? `v${mainlineVersion} 后日谈` : `v${mainlineVersion} Part ${mainAnchor.partNum}`)
    : '';
  const mode = activeComp ? 'side' : isPostScript ? 'epilogue' : 'main';
  const buildInfo = (version, part, disp, sideQuest = null, mainPart = mainAnchor.partNum) => ({
    version,
    part,
    isPostScript,
    mode,
    display: disp,
    mainlineVersion: mainlineVersion || version,
    mainlinePartNum: mainPart,
    mainlineIsPostScript,
    sideQuest,
    returnMainDisplay,
  });

  if (activeComp) {
    const comp = resolveSideQuestEntry(activeComp.character, companionMap);
    const steps = Array.isArray(comp?.steps) ? comp.steps : [];
    const stepIdx = Math.max(0, Math.min(parseInt(activeComp.stepIdx, 10) || 0, Math.max(0, steps.length - 1)));
    const step = steps[stepIdx] || steps[0] || null;
    const ver = step?.sourceVer || comp?.sourceVer || activeComp.sourceVer || dm?.[1] || mainlineVersion || '1.0';
    const part = step?.origPartNum || (dm ? parseInt(dm[2], 10) || 1 : stepIdx + 1);
    const charKey = comp?.character || activeComp.character;
    const sideQuest = {
      character: charKey,
      displayName: comp ? getSideQuestDisplayName(comp) : charKey,
      questType: comp?.questType || 'character',
      sourceVer: comp?.sourceVer || ver,
      unlockAtVer: comp?.unlockAtVer || comp?.sourceVer || ver,
      stepIdx,
      totalSteps: Math.max(1, steps.length),
    };
    return buildInfo(ver, part, display || `v${ver} Part ${part}: ${step?.rawTitle || sideQuest.displayName}`, sideQuest);
  }

  if (dm) return buildInfo(dm[1], parseInt(dm[2], 10) || 1, display);
  if (mainlineVersion) {
    const disp = display || (isPostScript ? `v${mainlineVersion} 后日谈` : `v${mainlineVersion} Part ${mainAnchor.partNum}`);
    return buildInfo(mainlineVersion, mainAnchor.partNum, disp);
  }

  const fallbackList = list.filter((it) => !it.isCompanion);
  const first = fallbackList[0] || list[0];
  const fbVer = first?.version || '1.0';
  const fbPart = first?.part || 1;
  return buildInfo(fbVer, fbPart, display || first?.key || 'v1.0 Part 1', null, fbPart);
}

export function formatBriefAnchor(item, tag) {
  const a = item.anchor;
  const evNames = a.events.map((e) => e.title).slice(0, 8).join('、');
  const loc = a.expectedLocation ? `｜地点：${a.expectedLocation.slice(0, 70)}` : '';
  const goal = a.coreGoal ? `｜目标：${a.coreGoal.slice(0, 120)}` : '';
  const end = a.endCondition ? `｜终止：${a.endCondition.slice(0, 90)}` : '';
  return `- [${tag}] ${item.key} ${item.title}${loc}${goal}${evNames ? `｜事件：${evNames}` : ''}${end}`;
}

function formatVersionPartRange(verObj) {
  const len = Array.isArray(verObj?.parts) ? verObj.parts.length : 1;
  const nums = [];
  for (let i = 0; i < len; i++) nums.push(resolvePartWeightNum(verObj, i));
  if (nums.length === 1) return `v${verObj.version}: Part ${nums[0]}`;
  const isContiguous = nums.every((n, i) => i === 0 || n === nums[i - 1] + 1);
  return isContiguous
    ? `v${verObj.version}: Part ${nums[0]} ~ Part ${nums[nums.length - 1]}`
    : `v${verObj.version}: ${nums.map((n) => `Part ${n}`).join(', ')}`;
}

function formatSideQuestStepsLabel(comp) {
  const steps = Array.isArray(comp?.steps) ? comp.steps : [];
  if (!steps.length) return `v${comp?.sourceVer || '1.0'}`;
  const first = steps[0];
  const last = steps[steps.length - 1];
  if (steps.length === 1) return `v${first.sourceVer} P${first.origPartNum}`;
  if (first.sourceVer === last.sourceVer) return `v${first.sourceVer} P${first.origPartNum}~P${last.origPartNum}`;
  return steps.map((s) => `v${s.sourceVer} P${s.origPartNum}`).join('/');
}

export function buildSystemInternalStateBlock(statData) {
  const storyMap = resolveActiveStoryMap([]);
  const companionMap = resolveActiveCompanionMap();
  const cur = resolveCurrentChapterInfo(statData, storyMap, []);
  const catalogLines = storyMap.map(formatVersionPartRange);
  const completedMap = getCompletedSideQuestsMap(statData);
  const statusList = getCompanionStatusList(cur.mainlineVersion, companionMap, completedMap, {
    isPostScript: cur.mainlineIsPostScript,
  });
  const activeKey = cur.sideQuest?.character || null;
  const sideQuestLines = statusList.map((sq) => {
    const stepRange = formatSideQuestStepsLabel(sq);
    let stateTag = '未解锁';
    if (activeKey && sq.character === activeKey) {
      stateTag = `进行中 第${cur.sideQuest.stepIdx + 1}/${cur.sideQuest.totalSteps}幕`;
    } else if (sq.completed) {
      stateTag = '已完成';
    } else if (sq.unlocked) {
      stateTag = !cur.mainlineIsPostScript
        ? '已解锁（进入后日谈可开启）'
        : (sq.isNewThisVersion ? '本版新解锁待体验' : '已解锁待体验');
    }
    return `${sq.character}（${sq.displayName}｜前置 v${sq.unlockAtVer} 后日谈｜${stepRange}｜${stateTag}）`;
  });

  const modeLabel = cur.mode === 'side' ? '支线进行中' : cur.mode === 'epilogue' ? '主线后日谈' : '主线进行中';
  const payload = {
    当前剧情模式: modeLabel,
    ...(cur.sideQuest
      ? {
          当前进行支线: {
            键名: cur.sideQuest.character,
            名称: cur.sideQuest.displayName,
            当前进度: `第 ${cur.sideQuest.stepIdx + 1}/${cur.sideQuest.totalSteps} 幕`,
            当前章节键: `v${cur.version} Part ${cur.part}`,
          },
          主线冻结锚点: {
            位置: cur.returnMainDisplay || `v${cur.mainlineVersion}`,
            说明: '支线进行中主线进度与剧情权重刻意冻结在主线断点，不属于错位',
          },
        }
      : {}),
    _storyState: statData?._storyState || null,
    剧情显示: statData?.剧情?.剧情显示 || statData?.剧情显示 || '',
    剧情权重: getStoryWeight(statData),
    是否为后日谈: toSmartBool(statData?.剧情?.是否为后日谈 ?? statData?._storyState?.isPostScript),
    当前支线:
      getCurrentSideQuest(statData) ||
      String(statData?._storyState?.activeCompanion?.character ?? '').trim() ||
      null,
    已完成支线: completedMap,
    指令当前值: {
      推进剧情: statData?.指令?.推进剧情 ?? null,
      跳转版本: statData?.指令?.跳转版本 ?? null,
      跳转版本_选项: statData?.指令?.跳转版本_选项 ?? null,
      修改后日谈模式为: statData?.指令?.修改后日谈模式为 ?? null,
      重置高潮计数_角色名: statData?.指令?.重置高潮计数_角色名 ?? null,
      开启支线: statData?.指令?.开启支线 ?? statData?.指令?.开启伴星 ?? null,
      退出支线: statData?.指令?.退出支线 ?? statData?.指令?.退出伴星 ?? null,
      设置支线完成: statData?.指令?.设置支线完成 ?? statData?.指令?.设置伴星完成 ?? null,
    },
    可用主线目录: catalogLines,
    ...(sideQuestLines.length ? { 支线目录与状态: sideQuestLines } : {}),
  };
  return `<system_internal_state>\n${JSON.stringify(payload, null, 2)}\n</system_internal_state>`;
}
