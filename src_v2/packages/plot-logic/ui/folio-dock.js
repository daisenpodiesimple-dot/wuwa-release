/**
 * @file folio-dock.js
 * @description 卷宗底部固定操作栏 `.chapter-dock` 与 `.chapter-tools` 篇章工具菜单
 */

import { btn, el, stripSceneColon } from './dom-kit.js';
import { applyReliableBgVar } from './media-loader.js';

function resolveDockPresentation(model, activeInfo, statData, depth) {
  const isZeroDepth = depth <= 0;
  const isLocked = Boolean(statData?._trans_prompt);
  const { activeCompanion, isPostScript, nextStep, nextTargetRow, nextDisplay, pendingOffer } = activeInfo;

  let destLabel = '当前目标';
  let destTitle = model.title;
  let ctaLabel = '';
  let ctaAction = '';

  if (isZeroDepth) {
    destLabel = '开局阶段';
    destTitle = '发送首条对话后即可操作剧情';
    ctaLabel = '首层暂不可操作';
  } else if (isLocked) {
    destLabel = '篇章过渡中';
    destTitle = '下一轮正文将承接当前章节';
    ctaLabel = '过渡中';
  } else if (!model.isLive) {
    if (model.kind === 'companion') {
      const canSwitchToSide = Boolean(
        activeCompanion ? activeCompanion.returnMain?.isPostScript : isPostScript
      );
      const isUnlocked = Boolean(model.unlocked || model.completed);
      if (!isUnlocked) {
        destLabel = '尚未解锁';
        destTitle = `需先完成 v${model.unlockAtVer || '1.0'} 主线进入后日谈`;
        ctaLabel = '尚未解锁';
      } else if (!canSwitchToSide) {
        destLabel = '主线进行中';
        destTitle = '需进入后日谈阶段后才能切换至支线';
        ctaLabel = '需进入后日谈';
      } else {
        destLabel = activeCompanion ? '切换支线' : '从后日谈开启';
        destTitle = model.questType === 'side' ? model.title : `${model.character} · ${model.title}`;
        ctaLabel = model.parts.length > 1 ? `开启第 ${model.actIdx + 1} 幕` : '开启此支线';
        ctaAction = 'dock-start-companion';
      }
    } else {
      destLabel = activeCompanion ? '退出支线并跳转' : '切换至所选章节';
      destTitle = model.title;
      ctaLabel = '跳转到此章节';
      ctaAction = 'dock-jump-this-chapter';
    }
  } else if (pendingOffer) {
    destLabel = '收到推进建议';
    destTitle = pendingOffer.nextLabel || '确认后续剧情去向';
    ctaLabel = '查看推进建议';
    ctaAction = 'dock-review-ai-offer';
  } else if (model.kind === 'companion') {
    const isLastAct = model.actIdx >= Math.max(0, model.parts.length - 1);
    destLabel = isLastAct ? '支线完结返回' : '支线下一幕';
    destTitle = isLastAct ? '完成并恢复主线/后日谈位置' : model.parts[model.actIdx + 1]?.title || '下一幕';
    ctaLabel = isLastAct ? '完成支线并返回' : '推进支线下一幕';
    ctaAction = 'dock-advance-live';
  } else if (nextStep?.hitFinalEnd) {
    destLabel = '后日谈';
    destTitle = '已到达当前收录最新章节';
    ctaLabel = '前往支线';
    ctaAction = 'open-companions';
  } else if (!isPostScript && nextStep?.isPostScript) {
    destLabel = '大版本完结';
    destTitle = '进入本版后日谈或跳过前往下一版';
    ctaLabel = '选择后续去向';
    ctaAction = 'dock-advance-live';
  } else {
    destLabel = isPostScript ? '下一版本主线' : '下一章节';
    destTitle = nextTargetRow?.title || nextDisplay || '推进至下一章节';
    ctaLabel = isPostScript ? '进入下一版本' : '推进至下一章';
    ctaAction = 'dock-advance-live';
  }

  return { isZeroDepth, isLocked, destLabel, destTitle, ctaLabel, ctaAction };
}

/**
 * 构建卷宗底部操作栏（目的地摘要、工具菜单与主 CTA）
 */
export function buildChapterDock(doc, model, activeInfo, statData, depth, brokenImageCount, disposables, handlers) {
  const dock = el(doc, 'div', 'chapter-dock');
  const dest = el(doc, 'div', 'chapter-destination');
  const destTxt = el(doc, 'div');

  const { activeCompanion, activeMainRow, isPostScript } = activeInfo;
  const { isZeroDepth, isLocked, destLabel, destTitle, ctaLabel, ctaAction } = resolveDockPresentation(
    model,
    activeInfo,
    statData,
    depth
  );

  destTxt.append(el(doc, 'small', '', destLabel), el(doc, 'strong', '', destTitle));
  if (handlers?.isMinimal) {
    dest.append(destTxt);
  } else {
    const thumb = el(doc, 'span', 'dock-thumb');
    applyReliableBgVar(thumb, 'background-image', model.artRelPath, handlers?.isStale, handlers?.onBgError);
    dest.append(thumb, destTxt);
  }

  const tools = el(doc, 'details', 'chapter-tools');
  tools.append(el(doc, 'summary', '', '篇章操作'));

  if (model.kind === 'companion' && model.parts.length > 1) {
    const actSel = el(doc, 'select');
    actSel.setAttribute('aria-label', '选择支线幕次');
    model.parts.forEach((p, idx) => {
      actSel.add(new Option(`第 ${idx + 1} 幕：${p.title}`, String(idx)));
    });
    actSel.value = String(model.actIdx);
    disposables.listen(actSel, 'change', () => {
      handlers.onSelectCompanionAct?.(model.character, parseInt(actSel.value, 10));
    });
    tools.append(actSel);
  }

  const cleanScenes = (model.scenes || []).map(stripSceneColon).filter(Boolean);
  const canJumpCompanionScene =
    model.kind !== 'companion' ||
    model.isLive ||
    (Boolean(model.unlocked || model.completed) &&
      Boolean(activeCompanion ? activeCompanion.returnMain?.isPostScript : isPostScript));
  if (cleanScenes.length > 0 && !isZeroDepth && !isLocked && canJumpCompanionScene) {
    const sceneSel = el(doc, 'select');
    sceneSel.setAttribute('aria-label', '选择指定场景');
    sceneSel.add(new Option('从篇首开始', ''));
    cleanScenes.forEach((sc) => sceneSel.add(new Option(sc, sc)));
    const jumpSceneBtn = btn(doc, '跳至所选场景', 'quiet-btn');
    disposables.listen(jumpSceneBtn, 'click', () => {
      const idx = sceneSel.selectedIndex;
      const picked = idx > 0 ? cleanScenes[idx - 1] || sceneSel.value || '' : '';
      const nextScene = idx > 0 ? cleanScenes[idx] || '' : '';
      handlers.onJumpScene?.(model, picked, nextScene);
    });
    tools.append(sceneSel, jumpSceneBtn);
  }

  if (!isZeroDepth && !isLocked) {
    tools.append(btn(doc, '快速跳转其他章节...', 'quiet-btn', 'open-jump-modal'));
  }

  if (model.kind === 'main' && !isZeroDepth && !isLocked && !activeCompanion && activeMainRow) {
    const toggleLabel = isPostScript ? '退出后日谈（切回主线）' : '进入当前章节后日谈';
    tools.append(btn(doc, toggleLabel, 'quiet-btn', 'toggle-postscript'));
  }

  if (model.kind === 'companion' && !isZeroDepth && !isLocked) {
    tools.append(
      btn(doc, model.completed ? '标为未完成' : '标为已完成', 'quiet-btn', 'toggle-companion-done', {
        character: model.character,
        questKey: model.character,
        completed: String(!model.completed),
      })
    );
  }

  if (activeCompanion && !isZeroDepth && !isLocked) {
    tools.append(btn(doc, '暂离支线返回原进度', 'quiet-btn', 'exit-companion', { character: activeCompanion.character }));
  }

  if (statData?._backupContext && !isZeroDepth) {
    tools.append(btn(doc, '撤销上次操作', 'quiet-btn', 'undo-last-action'));
  }

  if (brokenImageCount > 0) {
    tools.append(btn(doc, `重载失败图片 (${brokenImageCount})`, 'quiet-btn', 'retry-all-images'));
  }

  const ctaBtn = btn(doc, ctaLabel || '确认', 'primary-btn', ctaAction || '', {
    character: model.character || '',
    vi: model.row?.vi,
    pi: model.row?.pi,
    actIdx: model.actIdx,
  });
  if (!ctaAction) ctaBtn.disabled = true;

  dock.append(dest, tools, ctaBtn);
  return dock;
}
