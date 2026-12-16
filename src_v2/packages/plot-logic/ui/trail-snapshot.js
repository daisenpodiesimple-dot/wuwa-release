/**
 * @file trail-snapshot.js
 * @description 漂泊行迹快照派生、焦点同步判定与轻量标量/集合签名指纹
 */

import { getCompanionStatusList, getCompletedSideQuestsMap } from '../../../shared/contracts/companion.js';
import { resolvePlotWeightFromStat } from '../../../shared/contracts/actor-identity.js';
import { getHostWindow } from '../../../shared/bridge/host.js';
import { resolveActorAvatarRelPath } from './media-loader.js';
import { computeNextStoryStep, getCompanionMap, getStoryDisplayString, getStoryMap } from '../data/story-db.js';
import { getCurrentDepth } from '../core/host-env.js';
import { getSkippedSummariesState } from '../core/jump-handoff.js';
import { computeStoryRevision, plotRuntimeState } from '../core/manual-actions.js';
import { getPendingAiAdvanceOffer } from '../core/runtime-flow.js';
import { buildMainlineRows } from './atlas-region-view.js';
import { extractPresentCast, resolveRoverVariant } from './progress-model.js';

export function buildActiveInfo(statData, storyMap, companionMap, rows) {
  const st = statData?._storyState || { majorVerIdx: 0, partIdx: 0, isPostScript: false };
  const majorVerIdx = Math.max(0, Math.min(Number(st.majorVerIdx) || 0, Math.max(0, storyMap.length - 1)));
  const verObj = storyMap[majorVerIdx];
  const partIdx = verObj ? Math.max(0, Math.min(Number(st.partIdx) || 0, Math.max(0, verObj.parts.length - 1))) : 0;
  const isPostScript = Boolean(st.isPostScript);
  const activeCompanion = st.activeCompanion || null;
  const activeMainRow = rows.find((r) => r.vi === majorVerIdx && r.pi === partIdx) || rows[0] || null;
  const nextStep = computeNextStoryStep(st, storyMap, companionMap, { skipPostScript: false });
  const nextTargetRow = nextStep && !nextStep.activeCompanion
    ? rows.find((r) => r.vi === nextStep.majorVerIdx && r.pi === nextStep.partIdx) || null
    : null;
  const nextDisplay = nextStep ? getStoryDisplayString(nextStep, storyMap, companionMap) : '';
  const hasNextVersion = majorVerIdx + 1 < storyMap.length;
  const nextVerFirstRow = hasNextVersion ? rows.find((r) => r.vi === majorVerIdx + 1 && r.pi === 0) || null : null;
  const pendingOffer = getPendingAiAdvanceOffer();
  const displayStr = getStoryDisplayString(st, storyMap, companionMap);
  return {
    st, majorVerIdx, partIdx, isPostScript, activeCompanion, activeMainRow,
    nextStep, nextTargetRow, nextDisplay, hasNextVersion, nextVerFirstRow, pendingOffer, displayStr,
  };
}

export function rebuildSnapshot(uiState, statInput) {
  const stat = statInput || uiState.statData || plotRuntimeState.lastUiData || {};
  uiState.statData = stat;
  const storyMap = getStoryMap();
  const companionMap = getCompanionMap();
  const roverVariant = resolveRoverVariant(stat);
  const rows = buildMainlineRows(storyMap, roverVariant);
  const activeInfo = buildActiveInfo(stat, storyMap, companionMap, rows);
  const curVer = activeInfo.activeMainRow?.version || '1.0';
  const completedMap = getCompletedSideQuestsMap(stat);
  const effectiveMainPS = Boolean(
    activeInfo.activeCompanion ? activeInfo.activeCompanion.returnMain?.isPostScript : activeInfo.isPostScript
  );
  const companionList = getCompanionStatusList(curVer, companionMap, completedMap, { isPostScript: effectiveMainPS });

  uiState.rows = rows;
  uiState.activeInfo = activeInfo;
  uiState.companionList = companionList;
  return { storyMap, roverVariant, rows, activeInfo, companionList };
}

export function shouldSyncFocusCommand(commandObj) {
  if (!commandObj || typeof commandObj !== 'object') return false;
  return Boolean(
    commandObj.推进剧情 || commandObj.开启支线 || commandObj.退出支线 ||
    commandObj.开启伴星 || commandObj.退出伴星 ||
    commandObj.跳转版本_选项 || commandObj.跳转版本 || commandObj.重置状态
  );
}

function presentCastSig(stat) {
  const hostWin = getHostWindow();
  const weight = resolvePlotWeightFromStat(stat);
  return extractPresentCast(stat, hostWin).map((person) => {
    const path = resolveActorAvatarRelPath(person.avatarKey ?? person.name, person.avatarVariant, { plotWeight: weight, hostWin });
    return [person.name, person.activity, person.identity, person.mood, path].join('\x1e');
  }).join('\x1d');
}

function ledgerBucketSig(bucket) {
  if (!bucket || typeof bucket !== 'object') return '0';
  if (Array.isArray(bucket)) {
    const len = bucket.length;
    if (!len) return 'A0';
    const last = bucket[len - 1];
    const tail = last && typeof last === 'object' ? `${last.状态 || ''}:${last.事件简述 || last.伏笔内容 || ''}` : String(last ?? '');
    return `A${len}:${tail.slice(0, 24)}`;
  }
  const keys = Object.keys(bucket);
  const len = keys.length;
  if (!len) return 'O0';
  const lastKey = keys[len - 1];
  const lastVal = bucket[lastKey];
  const tail = lastVal && typeof lastVal === 'object'
    ? `${lastVal.状态 || ''}:${lastVal.伏笔内容 || lastVal.事件简述 || lastVal.描述 || ''}`
    : String(lastVal ?? '');
  return `O${len}:${keys[0]}..${lastKey}:${tail.slice(0, 24)}`;
}

/**
 * 轻量标量与集合长度/末项指纹（零全量 JSON.stringify）
 */
export function computeUiFingerprint(statData) {
  const stat = statData || {};
  const plot = stat.剧情 || {};
  const prog = plot.主线进度 || {};
  const storyMap = getStoryMap();
  const companionMap = getCompanionMap();
  const offer = getPendingAiAdvanceOffer();
  const offerSig = offer
    ? `${offer.revision || ''}|${offer.stamp || ''}|${offer.termCond || ''}|${offer.nextLabel || ''}`
    : '';
  const wbState = getSkippedSummariesState();
  const tempWbSig = wbState?.active
    ? `1:${(wbState.versions || []).join(',')}:${wbState.uids?.length || 0}`
    : '0';

  return [
    computeStoryRevision(stat),
    getCurrentDepth(),
    offerSig,
    tempWbSig,
    storyMap.length,
    companionMap.length,
    stat._backupContext ? '1' : '0',
    stat.世界?.当前时间 ?? '',
    plot.战斗状态 ?? '',
    prog.当前事件 ?? '',
    prog.当前节点 ?? '',
    prog.下一节点 ?? '',
    plot.当前长期目标 ?? '',
    plot.章节终止条件 ?? '',
    resolveRoverVariant(stat),
    presentCastSig(stat),
    ledgerBucketSig(plot.分歧),
    ledgerBucketSig(plot.约定),
    ledgerBucketSig(plot.事件),
    ledgerBucketSig(plot.伏笔),
    ledgerBucketSig(plot.剧情触发器),
  ].join('\x1f');
}
