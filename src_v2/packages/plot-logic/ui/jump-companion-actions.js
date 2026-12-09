/**
 * @file jump-companion-actions.js
 * @description 跨版本/跨幕跳转衔接闭环与支线启停、完成标定弹窗编排
 */

import { getSideQuestDisplayName, isSideQuestUnlocked } from '../../../shared/contracts/companion.js';
import { toast } from '../core/host-env.js';
import {
  activateSkippedSummaries,
  buildJumpTransitionCommand,
  clearSkippedSummaries,
  computeJumpContextPlan,
  getSkippedSummariesState,
} from '../core/jump-handoff.js';
import { plotRuntimeState } from '../core/manual-actions.js';
import { getStoryMap } from '../data/story-db.js';
import { executePlotCommand, runPlotCommand } from './advance-actions.js';
import { openConfirmDialog } from './confirm-dialog.js';
import { stripSceneColon } from './dom-kit.js';
import { openJumpHandoffDialog } from './jump-handoff-dialog.js';
import { openJumpModalDialog } from './jump-picker-dialog.js';

export async function executeClearTempSummaries(ctx) {
  const res = await clearSkippedSummaries();
  if (!res?.ok) { ctx?.announce?.(res?.unavailable ? '暂未检测到世界书控制插件。' : res?.error || '恢复梗概状态失败。'); return false; }
  ctx?.onTempSummariesUpdated?.(getSkippedSummariesState());
  ctx?.announce?.(res.restoredCount > 0 ? `已恢复 ${res.restoredCount} 份临时梗概条目。` : '临时载入的过往梗概已关闭。');
  return true;
}

function formatTargetLabel(toVersion, toTitle, toPartNum, toIsPostScript) {
  return `${toVersion ? `v${toVersion} ` : ''}${toIsPostScript ? '后日谈' : `Part ${toPartNum}`} · ${toTitle}`;
}

function presentJumpHandoffDialog(shadowRoot, payload, ctx) {
  if (!shadowRoot || !payload) return;
  openJumpHandoffDialog(shadowRoot, {
    targetTitle: payload.targetTitle || payload.targetLabel || '目标章节',
    commandText: payload.commandText || '',
    skippedVersions: payload.skippedVersions || [],
    skippedLeadingParts: payload.skippedLeadingParts || [],
    skippedRangeLabels: payload.skippedRangeLabels || [],
    syncSummariesRequested: Boolean(payload.syncSummariesRequested),
    wbResult: payload.wbResult || null,
    announce: ctx?.announce,
    onAfterFillSuccess: () => { toast('success', '已填入输入框，可直接发送'); ctx?.closePlotTrail?.({ restoreFocus: false }); },
  });
}

export async function executeJumpWithHandoff({ shadowRoot, commandObj, meta = {}, ctx }) {
  if (!(await runPlotCommand(commandObj, ctx)).ok) return false;
  const opt = commandObj?.跳转版本_选项 || {};
  const map = Array.isArray(meta.storyMap) && meta.storyMap.length > 0 ? meta.storyMap : getStoryMap();
  const targetVerObj = map?.[opt.v];
  const toVersion = meta.toVersion || targetVerObj?.version || '';
  const toPartNum = Number.isFinite(Number(opt.p)) ? Number(opt.p) + 1 : Number(meta.toPartNum) || 1;
  const toTitle = meta.toTitle || targetVerObj?.parts?.[opt.p] || '目标章节';
  const toIsPostScript = Boolean(opt.ps);
  const targetScene = stripSceneColon(opt.sceneLabel || '');
  const skippedVersions = Array.isArray(meta.skippedVersions) ? meta.skippedVersions : [];
  const skippedLeadingParts = Array.isArray(meta.skippedLeadingParts) ? meta.skippedLeadingParts : [];
  const skippedRangeLabels = Array.isArray(meta.skippedRangeLabels) ? meta.skippedRangeLabels : [];
  const syncRequested = Boolean(meta.syncSkippedSummaries && (skippedVersions.length > 0 || skippedLeadingParts.length > 0));
  const targetLabel = formatTargetLabel(toVersion, toTitle, toPartNum, toIsPostScript);

  let wbResult = null;
  if (syncRequested) {
    wbResult = await activateSkippedSummaries({ versions: skippedVersions, parts: skippedLeadingParts }, { ttlRounds: 1, sourceLabel: targetLabel });
    ctx?.onTempSummariesUpdated?.(getSkippedSummariesState());
  }
  const commandText = buildJumpTransitionCommand({
    fromLabel: meta.fromLabel || '', toVersion, toTitle, toPartNum, toIsPostScript,
    targetScene, skippedVersions, skippedLeadingParts, companionNote: meta.companionNote || '',
  });
  const payload = {
    targetLabel, targetTitle: targetScene ? `${targetLabel} · ${targetScene}` : targetLabel, commandText,
    skippedVersions: [...skippedVersions], skippedLeadingParts: [...skippedLeadingParts], skippedRangeLabels: [...skippedRangeLabels],
    syncSummariesRequested: syncRequested, wbResult: wbResult ? { ...wbResult } : null,
  };
  ctx?.setLastJumpHandoff?.(payload);
  presentJumpHandoffDialog(shadowRoot, payload, ctx);
  return true;
}

export function reopenJumpHandoff({ shadowRoot, uiState, ctx }) {
  const root = shadowRoot || uiState?.shadowRoot;
  if (!root) return false;
  const wbState = uiState?.tempWbState?.active ? uiState.tempWbState : getSkippedSummariesState();
  let payload = uiState?.lastJumpHandoff || null;
  if (!payload) {
    if (!wbState?.active) { ctx?.announce?.('当前没有可回看的过渡指令。'); return false; }
    const activeInfo = uiState?.activeInfo;
    const row = activeInfo?.activeMainRow || null;
    const toVersion = row?.version || '', toPartNum = row?.p || 1;
    const toTitle = row?.title || wbState.sourceLabel || '当前章节';
    const toIsPostScript = Boolean(activeInfo?.isPostScript);
    const skippedVersions = Array.isArray(wbState.versions) ? [...wbState.versions] : [];
    const targetLabel = row ? formatTargetLabel(toVersion, toTitle, toPartNum, toIsPostScript) : wbState.sourceLabel || '当前章节';
    const names = Array.isArray(wbState.names) ? [...wbState.names] : [];
    const activatedCount = names.length || (Array.isArray(wbState.uids) ? wbState.uids.length : 0);
    payload = {
      targetLabel, targetTitle: targetLabel,
      commandText: buildJumpTransitionCommand({
        toVersion, toTitle, toPartNum, toIsPostScript, skippedVersions,
        companionNote: activeInfo?.activeCompanion ? `当前正在进行「${activeInfo.activeCompanion.character}」支线。` : '',
      }),
      skippedVersions, skippedLeadingParts: [], skippedRangeLabels: [], syncSummariesRequested: true,
      wbResult: { ok: true, activatedCount, activatedNames: names, versions: skippedVersions },
    };
  }
  presentJumpHandoffDialog(root, payload, ctx);
  return true;
}

function checkCompanionEntryGate(comp, character, activeInfo, ctx) {
  const canSwitchToSide = Boolean(
    activeInfo?.activeCompanion ? activeInfo.activeCompanion.returnMain?.isPostScript : activeInfo?.isPostScript
  );
  if (!canSwitchToSide) {
    const msg = '主线剧情进行中无法切换至支线，请先完成当前主线进入后日谈。';
    toast('warning', msg); ctx?.announce?.(msg); return false;
  }
  const mainVer = activeInfo?.activeMainRow?.version || '';
  const unlockVer = comp?.unlockAtVer || comp?.sourceVer || '1.0';
  const unlocked = Boolean(comp?.unlocked || comp?.completed || isSideQuestUnlocked(unlockVer, mainVer, canSwitchToSide));
  if (!unlocked) {
    const msg = `需先完成 v${unlockVer} 主线进入后日谈后，才能开启「${character}」支线。`;
    toast('warning', msg); ctx?.announce?.(msg); return false;
  }
  return true;
}

export function promptStartCompanion({ shadowRoot, character, actIdx = 0, activeInfo, companionList, ctx }) {
  const comp = companionList.find((c) => c.character === character);
  if (!checkCompanionEntryGate(comp, character, activeInfo, ctx)) return;
  const title = comp ? (getSideQuestDisplayName(comp) || comp.title || character) : character;
  const inActiveComp = Boolean(activeInfo.activeCompanion);
  const msg = inActiveComp
    ? `当前正在进行「${activeInfo.activeCompanion.character}」支线，确认切换为「${character}」支线吗？`
    : '将在保留当前后日谈进度的前提下开启支线任务；完结或暂离后自动回到当前后日谈。';

  openConfirmDialog(shadowRoot, {
    title: '开启支线任务？',
    message: msg,
    choices: [{ label: '确认开启', buttonLabel: '开启支线', destination: title, command: { 开启伴星: { character, stepIdx: actIdx } } }],
    cancelText: '暂不开启',
    onConfirm: (picked) => executePlotCommand(picked.command, ctx),
  });
}

export function promptExitCompanion({ shadowRoot, activeCompanion, activeMainRow, ctx }) {
  openConfirmDialog(shadowRoot, {
    title: '暂离支线返回原进度？',
    message: `将退出当前「${activeCompanion?.character || ''}」支线（暂不标为已完成），并恢复原先保存的主线或后日谈位置。`,
    choices: [{ label: '确认返回', buttonLabel: '确认返回', destination: activeMainRow?.title || '原剧情位置', command: { 退出伴星: { markCompleted: false } } }],
    cancelText: '继续支线',
    onConfirm: (picked) => executePlotCommand(picked.command, ctx),
  });
}

export function promptToggleCompanionDone({ shadowRoot, character, completed, ctx }) {
  openConfirmDialog(shadowRoot, {
    title: completed ? '标为已完成？' : '标为未完成？',
    message: completed
      ? `将「${character}」支线标为已完成后，相关角色将在后续对话中拥有此支线任务的回忆。`
      : `将「${character}」支线标为未完成后，相关角色在后续对话中将暂不附带此支线任务的回忆。`,
    choices: [{ label: completed ? '确认标为已完成' : '确认标为未完成', buttonLabel: '确认更改', destination: `${character} · ${completed ? '已完成' : '未完成'}`, command: { 设置伴星完成: { character, completed: Boolean(completed) } } }],
    cancelText: '取消',
    onConfirm: (picked) => executePlotCommand(picked.command, ctx),
  });
}

function buildFromJumpInfo(activeInfo, storyMap) {
  const st = activeInfo?.st || plotRuntimeState.lastUiData?._storyState || null;
  if (!activeInfo && !st) return null;
  const majorVerIdx = activeInfo ? activeInfo.majorVerIdx : st?.majorVerIdx ?? 0;
  return {
    majorVerIdx,
    partIdx: activeInfo ? activeInfo.partIdx : st?.partIdx ?? 0,
    isPostScript: Boolean(activeInfo ? activeInfo.isPostScript : st?.isPostScript),
    version: activeInfo?.activeMainRow?.version || st?._anchorVer || storyMap?.[majorVerIdx]?.version || '',
  };
}

export function promptJumpToChapter({ shadowRoot, row, model = null, sceneLabel = '', nextSceneLabel = '', defaultPS = false, activeInfo = null, storyMap = null, ctx }) {
  const cleanScene = stripSceneColon(sceneLabel);
  const cleanNext = stripSceneColon(nextSceneLabel);
  if (model?.kind === 'companion') {
    if (!model.isLive && !checkCompanionEntryGate(model, model.character, activeInfo, ctx)) return;
    const targetName = model.title && model.title.includes(model.character) ? model.title : `${model.character} · ${model.title}`;
    openConfirmDialog(shadowRoot, {
      title: cleanScene ? '开启支线并跳至指定场景？' : '开启此支线篇章？',
      message: cleanScene ? `将开启「${targetName}」并从「${cleanScene}」开始演绎。` : `将切换至「${targetName}」。`,
      choices: [{ label: '确认前往', buttonLabel: '确认前往', destination: cleanScene ? `${targetName} · ${cleanScene}` : targetName, command: { 开启伴星: { character: model.character, stepIdx: model.actIdx, sceneLabel: cleanScene || undefined, nextSceneLabel: cleanNext || undefined } } }],
      cancelText: '取消',
      onConfirm: (picked) => executePlotCommand(picked.command, ctx),
    });
    return;
  }
  if (!row) return;
  const map = Array.isArray(storyMap) && storyMap.length > 0 ? storyMap : getStoryMap();
  const fromInfo = buildFromJumpInfo(activeInfo, map);
  const jumpPlan = fromInfo
    ? computeJumpContextPlan(fromInfo, { majorVerIdx: row.vi, partIdx: row.pi, isPostScript: Boolean(defaultPS), version: row.version }, map)
    : { skippedFullVersions: [], skippedLeadingParts: [], skippedRangeLabels: [], hasSkippedContext: false };

  openConfirmDialog(shadowRoot, {
    title: cleanScene ? '跳转到指定场景？' : '跳转到此章节？',
    message: cleanScene
      ? `将把当前进度切换至「${row.title}」的「${cleanScene}」场景。`
      : '确认后将切换当前章节进度（可在底部工具菜单勾选或于跳窗中指定是否直接进入后日谈）。',
    choices: [{ label: '确认跳转', buttonLabel: '确认跳转', destination: cleanScene ? `${row.title} · ${cleanScene}` : row.title, command: { 跳转版本_选项: { v: row.vi, p: row.pi, ps: Boolean(defaultPS), sceneLabel: cleanScene || undefined, nextSceneLabel: cleanNext || undefined } } }],
    wbSyncPreview: jumpPlan.hasSkippedContext ? { jumpPlan, skippedVersions: jumpPlan.skippedFullVersions, skippedLeadingParts: jumpPlan.skippedLeadingParts, skippedRangeLabels: jumpPlan.skippedRangeLabels, defaultChecked: true } : null,
    cancelText: '取消',
    onConfirm: (picked, wbMeta) => executeJumpWithHandoff({
      shadowRoot, commandObj: picked.command, ctx,
      meta: {
        storyMap: map, fromLabel: activeInfo?.displayStr || activeInfo?.activeMainRow?.title || '',
        toVersion: row.version, toTitle: row.title, toPartNum: row.p,
        companionNote: activeInfo?.activeCompanion ? `已从「${activeInfo.activeCompanion.character}」支线切回主线目标章节。` : '',
        skippedVersions: wbMeta?.skippedVersions || jumpPlan.skippedFullVersions,
        skippedLeadingParts: wbMeta?.skippedLeadingParts || jumpPlan.skippedLeadingParts,
        skippedRangeLabels: wbMeta?.skippedRangeLabels || jumpPlan.skippedRangeLabels,
        syncSkippedSummaries: Boolean(wbMeta?.syncSkippedSummaries),
      },
    }),
  });
}

export function promptOpenJumpModal({ shadowRoot, storyMap, activeInfo, rows, ctx }) {
  const currentVersion = activeInfo?.activeMainRow?.version || storyMap?.[activeInfo?.majorVerIdx]?.version || '';
  openJumpModalDialog(shadowRoot, {
    storyMap, currentVerIdx: activeInfo.majorVerIdx, currentPartIdx: activeInfo.partIdx, currentIsPS: activeInfo.isPostScript, currentVersion,
    getScenesForChapter: (ver, pNum) => rows.find((r) => r.version === ver && r.p === pNum)?.scenes || [],
    onConfirmJump: (choice, wbMeta) => {
      const targetRow = rows?.find((r) => r.vi === choice.v && r.pi === choice.p);
      executeJumpWithHandoff({
        shadowRoot, commandObj: { 跳转版本_选项: choice }, ctx,
        meta: {
          storyMap, fromLabel: activeInfo?.displayStr || activeInfo?.activeMainRow?.title || '',
          toVersion: targetRow?.version || storyMap?.[choice.v]?.version || '',
          toTitle: targetRow?.title || storyMap?.[choice.v]?.parts?.[choice.p] || '目标章节',
          toPartNum: choice.p + 1,
          companionNote: activeInfo?.activeCompanion ? `已从「${activeInfo.activeCompanion.character}」支线切回主线目标章节。` : '',
          skippedVersions: wbMeta?.skippedVersions || [],
          skippedLeadingParts: wbMeta?.skippedLeadingParts || [],
          skippedRangeLabels: wbMeta?.skippedRangeLabels || [],
          syncSkippedSummaries: Boolean(wbMeta?.syncSkippedSummaries),
        },
      });
    },
  });
}
