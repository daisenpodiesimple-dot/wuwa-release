/**
 * @file advance-actions.js
 * @description 主线/支线推进、后日谈切换、AI 建议审批与撤回操作弹窗编排
 */

import {
  getCompanionsUnlockedAtVersion,
  getCompletedSideQuestsMap,
  getSideQuestDisplayName,
} from '../../../shared/contracts/companion.js';
import { clearSkippedSummaries, applyForceAdvanceTransition, buildForceAdvancePrevSpec, getSkippedSummariesState } from '../core/jump-handoff.js';
import { manualAction } from '../core/manual-actions.js';
import { openConfirmDialog } from './confirm-dialog.js';
import { resolveCompanionActs, resolveRoverVariant } from './progress-model.js';

const FORCE_ADVANCE_OPT = Object.freeze({
  defaultChecked: false,
  label: '当前剧情尚未演绎完毕，强制推进',
  note: '勾选后，过渡期间将同时启用当前章节与下一章节条目，并自动在输入框填入过渡提示词（发送下一轮对话后自动关闭旧章节蓝灯）。',
});

export async function runPlotCommand(commandObj, ctx, opts = {}) {
  const res = await manualAction(commandObj, { onUiUpdate: (stat) => ctx?.onStateUpdated?.(stat, commandObj) });
  if (!res?.ok) { ctx?.announce?.(res?.reason || '当前无法应用该剧情操作。'); return { ok: false, res }; }
  await ctx?.refreshFromStore?.();
  if (opts.openCompanionsAfter) ctx?.openCompanionsView?.();
  const setSideDoneCmd = commandObj.设置支线完成 || commandObj.设置伴星完成;
  const startSideCmd = commandObj.开启支线 || commandObj.开启伴星;
  const exitSideCmd = commandObj.退出支线 || commandObj.退出伴星;
  if (commandObj.重置状态) {
    if (getSkippedSummariesState()?.active) { await clearSkippedSummaries(); ctx?.onTempSummariesUpdated?.(getSkippedSummariesState()); }
    ctx?.announce?.('已撤销上次剧情操作。');
  } else if (commandObj.拒绝AI推进) ctx?.announce?.('已暂缓本次推进建议。');
  else if (setSideDoneCmd) {
    const ch = setSideDoneCmd.character;
    ctx?.announce?.(setSideDoneCmd.completed ? `已记录「${ch}」支线完成，回忆已解锁。` : `已将「${ch}」支线标为未完成。`);
  } else if (startSideCmd) ctx?.announce?.(`已开启「${startSideCmd.character}」支线任务。`);
  else if (exitSideCmd) ctx?.announce?.('已暂离支线，回到原先记录的剧情位置。');
  else ctx?.announce?.(res.message || '已保存，下一轮正文将承接当前章节。');
  return { ok: true, res };
}

export async function executePlotCommand(commandObj, ctx, opts = {}) {
  return (await runPlotCommand(commandObj, ctx, opts)).ok;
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
    const completedMap = getCompletedSideQuestsMap(statData);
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
    choices: [{ label: '确认推进', buttonLabel: '确认推进', destination: pendingOffer.nextLabel || '下一章节', command: { 推进剧情: true } }],
    unlockedCompanions: unlocked,
    roverVariant,
    cancelText: '拒绝建议',
    onConfirm: (picked) => executePlotCommand(picked.command, ctx),
    onReject: () => executePlotCommand({ 拒绝AI推进: true }, ctx),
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

export function promptUndoAction({ shadowRoot, ctx }) {
  openConfirmDialog(shadowRoot, {
    title: '撤销上次操作？',
    message: '将回滚至上次修改前的章节进度、事件节点与支线状态。',
    choices: [{ label: '确认撤销', buttonLabel: '确认撤销', destination: '恢复操作前状态', command: { 重置状态: true } }],
    cancelText: '取消',
    onConfirm: (picked) => executePlotCommand(picked.command, ctx),
  });
}
