/**
 * @file trail-actions.js
 * @description 漂泊行迹确认弹窗、支线启停/完成度切换、主线推进与跨版本跳转闭环执行桥
 */

import { getCompanionsUnlockedAtVersion, getSideQuestDisplayName, isSideQuestUnlocked } from '../../../shared/contracts/companion.js';
import { toast } from '../core/host-env.js';
import {
  activateSkippedSummaries, applyForceAdvanceTransition, buildForceAdvancePrevSpec,
  buildJumpTransitionCommand, clearSkippedSummaries, computeJumpContextPlan, getSkippedSummariesState,
} from '../core/jump-handoff.js';
import { manualAction, plotRuntimeState } from '../core/manual-actions.js';
import { getStoryMap } from '../data/story-db.js';
import { openConfirmDialog, openJumpModalDialog } from './confirm-dialog.js';
import { openJumpHandoffDialog } from './jump-handoff-dialog.js';
import { resolveCompanionActs, resolveRoverVariant, stripSceneColon } from './ui-helpers.js';

async function runPlotCommand(commandObj, ctx, opts = {}) {
  const res = await manualAction(commandObj, { onUiUpdate: (stat) => ctx?.onStateUpdated?.(stat, commandObj) });
  if (!res?.ok) { ctx?.announce?.(res?.reason || '当前无法应用该剧情操作。'); return { ok: false, res }; }
  await ctx?.refreshFromStore?.();
  if (opts.openCompanionsAfter) ctx?.openCompanionsView?.();
  if (commandObj.重置状态) {
    if (getSkippedSummariesState()?.active) { await clearSkippedSummaries(); ctx?.onTempSummariesUpdated?.(getSkippedSummariesState()); }
    ctx?.announce?.('已撤销上次剧情操作。');
  } else if (commandObj.拒绝AI推进) ctx?.announce?.('已暂缓本次推进建议。');
  else if (commandObj.设置伴星完成) {
    const ch = commandObj.设置伴星完成.character;
    ctx?.announce?.(commandObj.设置伴星完成.completed ? `已记录「${ch}」支线完成，回忆已解锁。` : `已将「${ch}」支线标为未完成。`);
  } else if (commandObj.开启伴星) ctx?.announce?.(`已开启「${commandObj.开启伴星.character}」支线任务。`);
  else if (commandObj.退出伴星) ctx?.announce?.('已暂离支线，回到原先记录的剧情位置。');
  else ctx?.announce?.(res.message || '已保存，下一轮正文将承接当前章节。');
  return { ok: true, res };
}

export async function executePlotCommand(commandObj, ctx, opts = {}) {
  return (await runPlotCommand(commandObj, ctx, opts)).ok;
}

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

function buildVersionEndChoices({ activeMainRow, hasNextVersion, nextVerFirstRow, unlocked }) {
  const choices = [
    {
      label: '进入本版后日谈（日常模式）',
      sub: `${activeMainRow?.title ? `${activeMainRow.title} · ` : ''}后日谈，可自由体验支线任务`,
      buttonLabel: '进入后日谈',
      command: { 推进剧情: true, skipPostScript: false },
    },
  ];
  if (Array.isArray(unlocked) && unlocked.length > 0) {
    choices.push({
      label: '进入本版后日谈并前往支线',
      sub: `前往开启 ${unlocked.map((c) => getSideQuestDisplayName(c) || c.character).join('、')} 支线`,
      buttonLabel: '进入后日谈并前往',
      command: { 推进剧情: true, skipPostScript: false },
      openCompanionsAfter: true,
    });
  }
  if (hasNextVersion && nextVerFirstRow) {
    choices.push({
      label: `跳过后日谈，进入下一版本（${nextVerFirstRow.title}）`,
      sub: `直接前往 v${nextVerFirstRow.version} Part 1`,
      buttonLabel: '进入下一版本',
      command: { 推进剧情: true, skipPostScript: true },
    });
  }
  return choices;
}

const FORCE_ADVANCE_OPT = Object.freeze({
  defaultChecked: false,
  label: '当前剧情尚未演绎完毕，强制推进',
  note: '勾选后，过渡期间将同时启用当前章节与下一章节条目，并自动在输入框填入过渡提示词（发送下一轮对话后自动关闭旧章节蓝灯）。',
});

async function runAdvanceConfirm(picked, meta, { activeInfo, companionList, ctx, openCompanionsAfter = false }) {
  const isForce = Boolean(meta?.forceAdvance);
  const prevSpec = isForce ? buildForceAdvancePrevSpec(activeInfo, companionList) : null;
  const fromTitle = activeInfo?.displayStr || activeInfo?.activeMainRow?.title || '上一章节';
  const cmd = isForce ? { ...picked.command, forceAdvance: true } : picked.command;
  const { ok, res } = await runPlotCommand(cmd, ctx, { openCompanionsAfter: Boolean(openCompanionsAfter && !isForce) });
  if (!ok || !isForce) return ok;
  const toTitle = res?.statData?.剧情?.剧情显示 || picked?.destination || activeInfo?.nextDisplay || '下一章节';
  await applyForceAdvanceTransition({ prevSpec, fromTitle, toTitle, ctx });
  return true;
}

export function promptAdvanceLive({ shadowRoot, activeInfo, companionList, statData, ctx }) {
  const { activeCompanion, activeMainRow, isPostScript, nextStep, nextTargetRow, hasNextVersion, nextVerFirstRow } = activeInfo;

  if (activeCompanion) {
    const comp = companionList.find((c) => c.character === activeCompanion.character);
    const parts = resolveCompanionActs(comp || { character: activeCompanion.character });
    const curStep = Number(activeCompanion.stepIdx) || 0;
    const isLastAct = curStep >= Math.max(0, parts.length - 1);
    openConfirmDialog(shadowRoot, {
      title: isLastAct ? '完成支线并返回？' : '推进至支线下一幕？',
      message: isLastAct
        ? `「${activeCompanion.character}」支线将记为已完成并解锁相关回忆，随后返回先前的剧情位置。`
        : '当前幕将记为结束，下一轮正文将承接下一幕剧情。',
      choices: [{
        label: isLastAct ? '确认完成并返回' : '确认推进',
        buttonLabel: isLastAct ? '完成并返回' : '确认推进',
        destination: isLastAct ? activeMainRow?.title || '原剧情位置' : parts[curStep + 1]?.title || '下一幕',
        command: { 推进剧情: true },
      }],
      forceAdvanceOption: FORCE_ADVANCE_OPT,
      cancelText: '留在本篇',
      onConfirm: (picked, meta) => runAdvanceConfirm(picked, meta, { activeInfo, companionList, ctx }),
    });
    return;
  }

  const atVersionEnd = Boolean(!isPostScript && nextStep?.isPostScript);
  if (atVersionEnd) {
    const completedMap = statData?.剧情?.已完成伴星 || {};
    const unlocked = getCompanionsUnlockedAtVersion(activeMainRow?.version || '', companionList, completedMap);
    openConfirmDialog(shadowRoot, {
      title: '本版主线已近尾声，选择后续去向',
      message: '可以选择留在本版本后日谈轻松互动，或直接前往下一个大版本主线。',
      choices: buildVersionEndChoices({ activeMainRow, hasNextVersion, nextVerFirstRow, unlocked }),
      unlockedCompanions: unlocked,
      roverVariant: resolveRoverVariant(statData),
      forceAdvanceOption: FORCE_ADVANCE_OPT,
      cancelText: '留在本篇',
      onConfirm: (picked, meta) => runAdvanceConfirm(picked, meta, { activeInfo, companionList, ctx, openCompanionsAfter: Boolean(picked?.openCompanionsAfter) }),
    });
    return;
  }

  const destName = nextTargetRow?.title || activeInfo.nextDisplay || '下一章节';
  openConfirmDialog(shadowRoot, {
    title: isPostScript ? '进入下一版本主线？' : '推进到下一章节？',
    message: '本篇将记为完成，下一轮正文将承接目标章节。',
    choices: [{ label: '确认推进', buttonLabel: '确认推进', destination: destName, command: { 推进剧情: true } }],
    forceAdvanceOption: isPostScript ? null : FORCE_ADVANCE_OPT,
    cancelText: '留在本篇',
    onConfirm: (picked, meta) => runAdvanceConfirm(picked, meta, { activeInfo, companionList, ctx }),
  });
}

export function promptReviewAiOffer({ shadowRoot, pendingOffer, activeInfo, statData, ctx }) {
  if (!pendingOffer) return;
  const reason = `当前章节终止条件：${pendingOffer.termCond || '已满足推进条件'}`;
  const roverVariant = resolveRoverVariant(statData);
  const unlocked = pendingOffer.unlockedCompanions || [];

  if (pendingOffer.atVersionEnd && !pendingOffer.isCompanion) {
    openConfirmDialog(shadowRoot, {
      title: 'AI 建议推进剧情',
      message: reason,
      choices: buildVersionEndChoices({
        activeMainRow: activeInfo.activeMainRow,
        hasNextVersion: activeInfo.hasNextVersion,
        nextVerFirstRow: activeInfo.nextVerFirstRow,
        unlocked,
      }),
      unlockedCompanions: unlocked,
      roverVariant,
      cancelText: '拒绝建议',
      onConfirm: (picked) => executePlotCommand(picked.command, ctx, { openCompanionsAfter: Boolean(picked?.openCompanionsAfter) }),
      onReject: () => executePlotCommand({ 拒绝AI推进: true }, ctx),
    });
    return;
  }

  openConfirmDialog(shadowRoot, {
    title: 'AI 建议推进剧情',
    message: reason,
    choices: [
      {
        label: '确认推进',
        buttonLabel: '确认推进',
        destination: pendingOffer.nextLabel || '下一章节',
        command: { 推进剧情: true },
      },
    ],
    unlockedCompanions: unlocked,
    roverVariant,
    cancelText: '拒绝建议',
    onConfirm: (picked) => executePlotCommand(picked.command, ctx),
    onReject: () => executePlotCommand({ 拒绝AI推进: true }, ctx),
  });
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

export function promptTogglePostscript({ shadowRoot, activeInfo, ctx }) {
  const nextPS = !activeInfo.isPostScript;
  openConfirmDialog(shadowRoot, {
    title: nextPS ? '进入当前章节后日谈？' : '退出后日谈切回主线？',
    message: nextPS
      ? '进入后日谈日常模式后，主线将暂时保持在此章节完结态，适合日常交流与体验支线任务。'
      : '退出后日谈后将恢复主线章节演绎状态。',
    choices: [{ label: nextPS ? '进入后日谈' : '切回主线', buttonLabel: '确认切换', destination: `${activeInfo.activeMainRow?.title || '当前章节'}${nextPS ? ' · 后日谈' : ' · 主线'}`, command: { 修改后日谈模式为: nextPS } }],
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

export function promptUndoAction({ shadowRoot, ctx }) {
  openConfirmDialog(shadowRoot, {
    title: '撤销上次操作？',
    message: '将回滚至上次修改前的章节进度、事件节点与支线状态。',
    choices: [{ label: '确认撤销', buttonLabel: '确认撤销', destination: '恢复操作前状态', command: { 重置状态: true } }],
    cancelText: '取消',
    onConfirm: (picked) => executePlotCommand(picked.command, ctx),
  });
}
