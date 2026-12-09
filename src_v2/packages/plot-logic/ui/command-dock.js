/**
 * @file command-dock.js
 * @description 底侧一级焦点指令舱（当前章节坐标直达、地域与滑轨快捷导航、智能主 CTA 与窄屏更多弹层）
 */

import {
  getCompanionsUnlockedAtVersion,
  getCompletedSideQuestsMap,
  getSideQuestDisplayName,
} from '../../../shared/contracts/companion.js';
import { REGIONS } from '../data/catalog.js';
import { getCurrentDepth } from '../core/host-env.js';
import { btn, cleanChapterTitle, el } from './dom-kit.js';
import { resolveAtlasRegionState, resolveCompanionActs } from './progress-model.js';

/**
 * 解析当前游戏进度对应的底栏焦点指令模型
 */
export function resolveCommandDockModel(uiState, depth = getCurrentDepth()) {
  const statData = uiState?.statData || {};
  const activeInfo = uiState?.activeInfo || {};
  const companionList = Array.isArray(uiState?.companionList) ? uiState.companionList : [];
  const rows = Array.isArray(uiState?.rows) ? uiState.rows : [];
  const isZeroDepth = depth <= 0;
  const isLocked = Boolean(statData?._trans_prompt);
  const wbActive = Boolean(uiState?.tempWbState?.active);
  const hasBackup = Boolean(statData?._backupContext);
  const activeCompanion = activeInfo?.activeCompanion || null;
  const activeMainRow = activeInfo?.activeMainRow || rows[0] || null;
  const isPostScript = Boolean(activeInfo?.isPostScript);
  const nextStep = activeInfo?.nextStep || null;
  const pendingOffer = activeInfo?.pendingOffer || null;
  const completedMap = getCompletedSideQuestsMap(statData);
  const newlyUnlocked = getCompanionsUnlockedAtVersion(activeMainRow?.version || '', companionList, completedMap);

  let eyebrow = '当前章节';
  let title = activeMainRow ? `${cleanChapterTitle(activeMainRow.title)} ▸` : '未定位章节';
  let cta = { label: '推进下一幕 →', action: 'dock-advance-live', disabled: !activeMainRow, pulse: false };
  let compHint = null;
  const aux = [];

  if (isZeroDepth) {
    eyebrow = '开局阶段';
    title = '发送首条对话后可操作';
    cta = { label: '首层暂不可操作', action: '', disabled: true, pulse: false };
    aux.push({ label: '定位', action: 'locate-current' });
  } else if (isLocked) {
    eyebrow = '篇章过渡中';
    title = '下一轮正文将承接当前章节';
    cta = wbActive
      ? { label: '查看过渡指令', action: 'reopen-jump-handoff', disabled: false, pulse: false }
      : { label: '过渡中', action: '', disabled: true, pulse: false };
    if (wbActive) aux.push({ label: '恢复梗概', action: 'clear-temp-wb-summaries' });
    if (hasBackup) aux.push({ label: '撤销', action: 'undo-last-action' });
  } else if (pendingOffer) {
    eyebrow = '收到推进建议';
    title = pendingOffer.termCond || '点击确认后续走向';
    cta = { label: '查看推进建议', action: 'dock-review-ai-offer', disabled: false, pulse: true };
    aux.push({ label: '定位', action: 'locate-current' }, { label: '跳转', action: 'open-jump-modal' });
    if (hasBackup) aux.push({ label: '撤销', action: 'undo-last-action' });
  } else if (activeCompanion) {
    const comp = companionList.find((c) => c.character === activeCompanion.character);
    const parts = resolveCompanionActs(comp || { character: activeCompanion.character });
    const totalActs = Math.max(1, parts.length);
    const curAct = Math.min(totalActs, (Number(activeCompanion.stepIdx) || 0) + 1);
    const isLastAct = curAct >= totalActs;
    const compTitle = comp ? (getSideQuestDisplayName(comp) || comp.title || activeCompanion.character) : activeCompanion.character;
    eyebrow = `支线 · ${comp?.questType === 'side' ? (comp.displayKind || '任务') : activeCompanion.character}`;
    title = `${compTitle} · 第 ${curAct}/${totalActs} 幕 ▸`;
    cta = {
      label: isLastAct ? '完成支线并返回' : '推进支线下一幕 →',
      action: 'dock-advance-live',
      disabled: false,
      pulse: false,
    };
    aux.push(
      { label: '暂离支线', action: 'exit-companion', dataset: { character: activeCompanion.character } },
      { label: '定位', action: 'locate-current' },
      { label: '跳转', action: 'open-jump-modal' }
    );
    if (hasBackup) aux.push({ label: '撤销', action: 'undo-last-action' });
  } else if (!isPostScript && !nextStep?.isPostScript) {
    eyebrow = activeMainRow ? `v${activeMainRow.version} 第 ${activeMainRow.p} 幕` : '当前章节';
    cta = { label: '推进下一幕 →', action: 'dock-advance-live', disabled: !activeMainRow, pulse: false };
    aux.push(
      { label: '定位', action: 'locate-current' },
      { label: '后日谈', action: 'toggle-postscript' },
      { label: '跳转', action: 'open-jump-modal' }
    );
    if (hasBackup) aux.push({ label: '撤销', action: 'undo-last-action' });
  } else if (!isPostScript && nextStep?.isPostScript) {
    eyebrow = `v${activeMainRow?.version || ''} 尾声`;
    cta = { label: '进入后日谈 / 下一版 →', action: 'dock-advance-live', disabled: false, pulse: false };
    aux.push({ label: '定位', action: 'locate-current' }, { label: '跳转', action: 'open-jump-modal' });
    if (hasBackup) aux.push({ label: '撤销', action: 'undo-last-action' });
  } else if (nextStep?.hitFinalEnd) {
    eyebrow = `v${activeMainRow?.version || ''} · 后日谈`;
    title = '已到当前收录尾声 ▸';
    cta = { label: '前往支线 →', action: 'open-companions', disabled: false, pulse: false };
    aux.push(
      { label: '定位', action: 'locate-current' },
      { label: '切回主线', action: 'toggle-postscript' },
      { label: '跳转', action: 'open-jump-modal' }
    );
    if (hasBackup) aux.push({ label: '撤销', action: 'undo-last-action' });
  } else {
    eyebrow = `v${activeMainRow?.version || ''} · 后日谈`;
    cta = { label: '前往下一版本 →', action: 'dock-advance-live', disabled: false, pulse: false };
    if (newlyUnlocked.length > 0 && uiState?.view !== 'companions') {
      compHint = { label: `支线 (${newlyUnlocked.length})`, action: 'open-companions' };
    }
    aux.push(
      { label: '定位', action: 'locate-current' },
      { label: '切回主线', action: 'toggle-postscript' },
      { label: '跳转', action: 'open-jump-modal' }
    );
    if (hasBackup) aux.push({ label: '撤销', action: 'undo-last-action' });
  }

  return { eyebrow, title, cta, compHint, aux };
}

function buildRailNav(doc, uiState) {
  const wrap = el(doc, 'div', 'dock-rail-nav');
  const displayMode = uiState?.displayMode === 'minimal' ? 'minimal' : 'full';
  const rows = Array.isArray(uiState?.rows) ? uiState.rows : [];
  const regionList = Array.isArray(REGIONS) ? REGIONS : Object.values(REGIONS || {});
  const visibleRegions = regionList.filter((r) => rows.some((row) => row.regionId === r.id));

  if (uiState?.view === 'region' && displayMode === 'full' && visibleRegions.length > 0) {
    const activeMainRow = uiState?.activeInfo?.activeMainRow || null;
    const regPills = el(doc, 'div', 'dock-region-pills');
    for (const r of visibleRegions) {
      const active = r.id === uiState.regionId;
      const isMainHome = Boolean(activeMainRow?.regionId && r.id === activeMainRow.regionId);
      const regRows = rows.filter((row) => row.regionId === r.id);
      const regState = resolveAtlasRegionState(regRows, activeMainRow, isMainHome);
      const pill = btn(
        doc,
        r.name,
        `dock-region-pill${active ? ' is-active' : ''}${isMainHome ? ' is-main-home' : ''}`,
        'select-region',
        { regionId: r.id }
      );
      pill.setAttribute('aria-pressed', String(active));
      pill.title = `${r.name} · ${regState.reached}/${regState.total}${isMainHome ? '（当前进度）' : ''}`;
      if (isMainHome) {
        const beacon = el(doc, 'span', 'dock-region-beacon');
        beacon.setAttribute('aria-hidden', 'true');
        pill.append(beacon);
      }
      regPills.append(pill);
    }
    wrap.append(regPills);
  }

  const footTools = el(doc, 'div', 'foot-tools');
  const leftBtn = btn(doc, '‹', 'icon-btn icon-btn--ghost', 'scroll-left');
  leftBtn.setAttribute('aria-label', '向前翻阅');
  const rightBtn = btn(doc, '›', 'icon-btn icon-btn--ghost', 'scroll-right');
  rightBtn.setAttribute('aria-label', '向后翻阅');
  footTools.append(leftBtn, el(doc, 'div', 'bar'), rightBtn);
  footTools.hidden = uiState?.view === 'companions' || displayMode === 'minimal';
  wrap.append(footTools);
  return wrap;
}

/**
 * 增量渲染底部一级焦点指令舱 `.trail-dock`（脏检查跳过无变化重建，保留滑轨进度）
 */
export function renderCommandDock(root, uiState, depth = getCurrentDepth()) {
  const dock = root?.querySelector('.trail-dock');
  if (!dock) return;
  const doc = root.ownerDocument;
  const displayMode = uiState?.displayMode === 'minimal' ? 'minimal' : 'full';
  const model = resolveCommandDockModel(uiState, depth);
  const moreOpen = Boolean(uiState?.dockMoreOpen);
  const sig = JSON.stringify([
    model.eyebrow,
    model.title,
    model.cta,
    model.compHint,
    model.aux,
    uiState?.view || 'atlas',
    uiState?.regionId || 'jin',
    uiState?.activeInfo?.activeMainRow?.id || '',
    displayMode,
    moreOpen,
  ]);

  if (dock.dataset.dockSig === sig && dock.children.length > 0) {
    const footTools = dock.querySelector('.foot-tools');
    if (footTools) footTools.hidden = uiState?.view === 'companions' || displayMode === 'minimal';
    return;
  }
  dock.dataset.dockSig = sig;

  const statusBtn = btn(doc, '', 'dock-status', 'open-current-folio');
  statusBtn.title = '点击打开当前章节卷宗详情';
  const seal = el(doc, 'span', 'dock-seal');
  seal.setAttribute('aria-hidden', 'true');
  const statusText = el(doc, 'span', 'dock-status-text');
  statusText.append(el(doc, 'span', 'dock-eyebrow', model.eyebrow), el(doc, 'span', 'dock-title', model.title));
  statusBtn.append(seal, statusText);

  const railNav = buildRailNav(doc, uiState);

  const actions = el(doc, 'div', 'dock-actions');
  if (model.aux.length > 0) {
    const auxInline = el(doc, 'div', 'dock-aux-inline');
    for (const item of model.aux) {
      auxInline.append(btn(doc, item.label, 'quiet-btn dock-aux-btn', item.action, item.dataset));
    }
    actions.append(auxInline);

    const moreWrap = el(doc, 'div', 'dock-more-wrap');
    const moreBtn = btn(doc, '更多 ⋯', 'quiet-btn dock-more-btn', 'toggle-dock-more');
    moreBtn.setAttribute('aria-expanded', String(moreOpen));
    const pop = el(doc, 'div', 'dock-more-popover');
    pop.hidden = !moreOpen;
    if (model.compHint) {
      pop.append(btn(doc, model.compHint.label, 'dock-more-item', model.compHint.action));
    }
    for (const item of model.aux) {
      pop.append(btn(doc, item.label, 'dock-more-item', item.action, item.dataset));
    }
    moreWrap.append(moreBtn, pop);
    actions.append(moreWrap);
  }

  if (model.compHint) {
    actions.append(btn(doc, model.compHint.label, 'dock-comp-hint-btn', model.compHint.action));
  }

  const ctaBtn = btn(
    doc,
    model.cta.label,
    `primary-btn dock-primary-cta${model.cta.pulse ? ' is-pulse' : ''}`,
    model.cta.action
  );
  ctaBtn.disabled = Boolean(model.cta.disabled);
  actions.append(ctaBtn);

  dock.replaceChildren(statusBtn, railNav, actions);
}
