/**
 * @file render-signatures.js
 * @description 顶栏 / 当前激活页签 / 悬浮窗轻量切片签名脏检查，避免数据无变化时重复 DOM 重建
 */

import { resolvePlotWeightFromStat } from '../../../shared/contracts/actor-identity.js';
import { getUserName } from './dom-scope.js';
import { escapeRegex, getOptionsSourceText } from './options-parser.js';
import { getProfileRevision, state } from './state-settings.js';

let lastHeaderSig = '';
let lastFloatSig = '';
/** @type {Record<string, string>} */
let lastTabSigs = {};

function safeStr(obj) {
  try {
    return JSON.stringify(obj) || '';
  } catch {
    return String(Date.now());
  }
}

export function computeHeaderSignature(sd) {
  const chars = sd?.角色 && typeof sd.角色 === 'object' ? sd.角色 : {};
  const here = Object.keys(chars).filter((k) => String(chars[k]?.是否在场) === 'true');
  return safeStr({
    w: sd?.世界 || null,
    c: sd?.玩家?.贝币 ?? null,
    p: sd?.剧情 || null,
    s: sd?._storyState || null,
    cmd: sd?.指令?.推进剧情 ?? null,
    here,
  });
}

export function computeFloatSignature(sd) {
  return safeStr({
    loc: sd?.世界?.所在地点 ?? '',
    time: sd?.世界?.当前时间 ?? '',
    weather: sd?.世界?.天气 ?? '',
    env: sd?.世界?.环境状态 ?? '',
    c: sd?.玩家?.贝币 ?? null,
    disp: sd?.剧情?.剧情显示 ?? '',
    combat: sd?.剧情?.战斗状态 ?? '',
    act: Boolean(state.actionUiEnabled),
    dark: Boolean(state.isDarkMode),
  });
}

export function computeTabSignature(tabId, sd) {
  if (tabId === 'page-user') {
    const chars = sd?.角色 && typeof sd.角色 === 'object' ? sd.角色 : {};
    const charRelSummary = Object.keys(chars).map((k) => [
      k,
      chars[k]?.是否在场 ?? null,
      chars[k]?.对主角关系?.好感度 ?? null,
      chars[k]?.性爱状态 ?? null,
    ]);
    return safeStr({
      u: sd?.玩家 || null,
      npc: sd?.世界?.NPC漂泊者 || null,
      chars: charRelSummary,
      user: getUserName(),
      prof: getProfileRevision(),
      floor: state.targetMessageId,
    });
  }
  if (tabId === 'page-story') {
    return safeStr({
      p: sd?.剧情 || null,
      s: sd?._storyState || null,
      cmd: sd?.指令?.推进剧情 ?? null,
    });
  }
  if (tabId === 'page-chars') {
    return safeStr({
      r: sd?.角色 || null,
      sub: state.charSubTab,
      cur: state.currentActiveChar,
      show: Boolean(state.showCharPortrait),
      sw: state.portraitSwitchIndex,
      weight: resolvePlotWeightFromStat(sd),
      stage: state.portraitStageChoice,
      cfg: state.customPortraitConfig,
      add: state.customAddedPortraits,
    });
  }
  if (tabId === 'page-opt') {
    const src = getOptionsSourceText();
    const open = state.optTagOpen || '<selection>';
    const close = state.optTagClose || '</selection>';
    let matchedSelection = '';
    try {
      const openEsc = escapeRegex(open);
      const closeEsc = escapeRegex(close);
      const pairRe = new RegExp(`${openEsc}((?:(?!${openEsc})[\\s\\S])*?)${closeEsc}`, 'gi');
      let m;
      while ((m = pairRe.exec(src)) !== null) {
        if (m[1] && m[1].trim()) matchedSelection = m[1];
      }
    } catch {
      matchedSelection = '';
    }
    return safeStr({
      id: state.targetMessageId,
      open: state.optTagOpen,
      close: state.optTagClose,
      ps: [sd?.剧情?.是否为后日谈 ?? null, sd?._storyState?.isPostScript ?? null, sd?.是否为后日谈 ?? null],
      len: src.length,
      head: src.slice(0, 120),
      tail: src.slice(-300),
      sel: matchedSelection,
    });
  }
  return '';
}

export function shouldSkipHeaderRender(sd) {
  const sig = computeHeaderSignature(sd);
  if (sig && sig === lastHeaderSig) return true;
  lastHeaderSig = sig;
  return false;
}

export function shouldSkipFloatUpdate(sd) {
  const sig = computeFloatSignature(sd);
  if (sig && sig === lastFloatSig) return true;
  lastFloatSig = sig;
  return false;
}

export function shouldSkipTabRender(tabId, sd) {
  if (!tabId) return true;
  if (tabId === 'page-settings') return Boolean(state.tabRendered['page-settings']);
  const sig = computeTabSignature(tabId, sd);
  if (state.tabRendered[tabId] && sig && lastTabSigs[tabId] === sig) return true;
  if (sig) lastTabSigs[tabId] = sig;
  return false;
}

export function markTabRenderedSig(tabId, sd) {
  if (!tabId || tabId === 'page-settings') return;
  const sig = computeTabSignature(tabId, sd);
  if (sig) lastTabSigs[tabId] = sig;
}

export function invalidateTabSignature(tabId) {
  if (!tabId) {
    lastTabSigs = {};
    return;
  }
  delete lastTabSigs[tabId];
}

export function resetRenderSignatures() {
  lastHeaderSig = '';
  lastFloatSig = '';
  lastTabSigs = {};
}
