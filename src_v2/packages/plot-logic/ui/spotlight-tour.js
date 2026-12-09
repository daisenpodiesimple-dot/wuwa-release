/**
 * @file spotlight-tour.js
 * @description 5 步交互式聚光灯新手引导引擎（SVG 遮罩圆角挖洞 + 4 块透明防误触挡板 + 真实点击自动推进）
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { btn, el, svgEl } from './dom-kit.js';
import {
  TOUR_STEPS,
  clamp,
  computeCoachmarkPosition,
  getTargetElementsForStep,
  getTourSafeBounds,
  normRect,
  resolveTourHoleRect,
} from './tour-geometry.js';
import { buildVersionGroups } from './version-stack-view.js';

export { TOUR_STEPS, computeCoachmarkPosition };

function createMaskSvg(doc) {
  const mask = svgEl(doc, 'mask', { id: 'wuwa-tour-hole-mask' }, [
    svgEl(doc, 'rect', { class: 'tour-mask-bg', x: 0, y: 0, width: '100%', height: '100%', fill: 'white' }),
    svgEl(doc, 'rect', { class: 'tour-mask-hole', x: 0, y: 0, width: 0, height: 0, rx: 10, ry: 10, fill: 'black' }),
  ]);
  return svgEl(doc, 'svg', { class: 'tour-mask-svg', 'aria-hidden': 'true' }, [
    svgEl(doc, 'defs', {}, [mask]),
    svgEl(doc, 'rect', { class: 'tour-scrim-rect', x: 0, y: 0, width: '100%', height: '100%', mask: 'url(#wuwa-tour-hole-mask)' }),
  ]);
}

/**
 * 原地同步聚光灯挖洞、4 块拦截挡板、高亮环与气泡坐标（1s 心跳刷新零闪烁不重建引导卡）
 */
export function syncSpotlightLayout(root, uiState) {
  const layer = root?.querySelector('.guide-layer');
  if (!layer || layer.hidden || !uiState?.tourOpen) return;

  const { hole, vp } = resolveTourHoleRect(root, uiState);
  const safeBounds = getTourSafeBounds(root, vp);
  const card = layer.querySelector('.guide-card.is-tour');
  const maskHole = layer.querySelector('.tour-mask-hole');
  const ring = layer.querySelector('.tour-spotlight-ring');
  const blockers = ['.tour-blocker-top', '.tour-blocker-bottom', '.tour-blocker-left', '.tour-blocker-right'].map((s) => layer.querySelector(s));

  if (maskHole) [['x', hole.left], ['y', hole.top], ['width', hole.width], ['height', hole.height]].forEach(([k, v]) => maskHole.setAttribute(k, String(Math.round(v))));
  if (ring) {
    ring.hidden = hole.width <= 0 || hole.height <= 0;
    Object.assign(ring.style, { left: `${Math.round(hole.left)}px`, top: `${Math.round(hole.top)}px`, width: `${Math.round(hole.width)}px`, height: `${Math.round(hole.height)}px` });
  }
  const hasHole = hole.width > 0 && hole.height > 0;
  [
    [blockers[0], 0, 0, vp.width, hasHole ? hole.top : vp.height],
    [blockers[1], 0, hasHole ? hole.bottom : 0, hasHole ? vp.width : 0, hasHole ? vp.height - hole.bottom : 0],
    [blockers[2], 0, hasHole ? hole.top : 0, hasHole ? hole.left : 0, hasHole ? hole.height : 0],
    [blockers[3], hasHole ? hole.right : 0, hasHole ? hole.top : 0, hasHole ? vp.width - hole.right : 0, hasHole ? hole.height : 0],
  ].forEach(([b, l, t, w, h]) => {
    if (b) Object.assign(b.style, { left: `${Math.round(l)}px`, top: `${Math.round(t)}px`, width: `${Math.round(Math.max(0, w))}px`, height: `${Math.round(Math.max(0, h))}px` });
  });

  if (!card) return;
  const bodyBox = card.querySelector('.guide-tour-body');
  card.style.maxHeight = '';
  if (bodyBox) { bodyBox.style.maxHeight = ''; bodyBox.style.overflowY = ''; }

  const measureAndPlace = (fallbackSize, rectOverride = null) => {
    const cr = rectOverride || normRect(card.getBoundingClientRect?.());
    return computeCoachmarkPosition(hole, { width: cr?.width > 40 ? cr.width : fallbackSize.width, height: cr?.height > 40 ? cr.height : fallbackSize.height }, vp, safeBounds);
  };

  const initialCardRect = normRect(card.getBoundingClientRect?.());
  let pos = measureAndPlace({ width: Math.min(360, vp.width - 24), height: 225 }, initialCardRect);
  if (Math.round(initialCardRect?.width || 0) !== pos.width) {
    card.style.width = `${pos.width}px`;
    pos = measureAndPlace({ width: pos.width, height: 225 });
  }
  if (pos.maxHeight != null) {
    const cNow = normRect(card.getBoundingClientRect?.());
    const bNow = bodyBox ? normRect(bodyBox.getBoundingClientRect?.()) : null;
    card.style.maxHeight = `${pos.maxHeight}px`;
    if (bodyBox) {
      const chromeH = cNow && bNow && cNow.height > bNow.height ? cNow.height - bNow.height : 112;
      bodyBox.style.maxHeight = `${Math.max(56, pos.maxHeight - chromeH)}px`;
      bodyBox.style.overflowY = 'auto';
    }
    pos = measureAndPlace({ width: pos.width, height: pos.maxHeight });
  }
  Object.assign(card.style, { left: `${pos.left}px`, top: `${pos.top}px`, width: `${pos.width}px` });
  const arrow = card.querySelector('.tour-arrow');
  if (arrow) {
    arrow.hidden = pos.placement === 'center';
    arrow.dataset.placement = pos.placement;
    if (pos.arrowLeft != null) arrow.style.setProperty('--arrow-left', `${pos.arrowLeft}px`);
    if (pos.arrowTop != null) arrow.style.setProperty('--arrow-top', `${pos.arrowTop}px`);
  }
}

/**
 * 在进入指定步骤前准备视图状态、叠卡折叠态并滚入安全可视区
 */
export function prepareTourStep(root, uiState, stepIdx, ops = {}) {
  const idx = clamp(Number(stepIdx) || 0, 0, TOUR_STEPS.length - 1);
  uiState.tourStep = idx;
  uiState.tourFeedback = '';
  let changed = false;

  if (uiState.displayMode !== 'full') { uiState.displayMode = 'full'; changed = true; }
  if (idx !== 2 && uiState.page !== 'map') { uiState.page = 'map'; changed = true; }
  if ((idx <= 1 || (idx === 2 && uiState.page === 'map') || idx === 3) && uiState.view !== 'region') {
    uiState.view = 'region';
    uiState.regionId = uiState.activeInfo?.activeMainRow?.regionId || uiState.regionId || 'jin';
    changed = true;
  }
  if (idx === 1) {
    const { groups } = buildVersionGroups(uiState.rows, uiState.companionList, uiState.activeInfo, null);
    const curVer = uiState.activeInfo?.activeMainRow?.version || '';
    const pick = groups.find((g) => g.isStack && g.version === curVer) || groups.find((g) => g.isStack);
    if (pick) {
      uiState.tourStackVersion = pick.version;
      if (uiState.expandedVersions?.has(pick.version)) { uiState.expandedVersions.delete(pick.version); changed = true; }
    }
  } else if (idx === 2 && uiState.page === 'map') {
    const ver = uiState.tourExpandedVersion || uiState.tourStackVersion;
    if (ver && uiState.expandedVersions && !uiState.expandedVersions.has(ver)) { uiState.expandedVersions.add(ver); changed = true; }
  }

  if (changed) ops.renderActiveStageAndPage?.({ animateStage: false });
  const { primaryTarget, vp } = resolveTourHoleRect(root, uiState);
  if (!primaryTarget) return;
  const r = normRect(primaryTarget.getBoundingClientRect?.());
  const { safeTop, safeBottom } = getTourSafeBounds(root, vp);
  const scroller = primaryTarget.closest?.('.rail, .minimal-stage, .folio-scroll');
  const maxTop = scroller ? Math.max(0, (scroller.scrollHeight || 0) - (scroller.clientHeight || 0)) : 0;
  const needSnap = r && ((vp.height <= 500 && r.width > vp.width * 0.5) || (vp.width <= 560 && (r.top < safeTop || r.bottom > safeBottom || Math.max(r.top - safeTop, safeBottom - r.bottom) < 320)));
  if (needSnap && maxTop > 2 && uiState.page === 'map') {
    const curTop = Number(scroller.scrollTop) || 0;
    const snapBottom = clamp(curTop + (r.bottom - safeBottom), 0, maxTop);
    const snapTop = clamp(curTop + (r.top - safeTop), 0, maxTop);
    const spaceAbove = r.top - (snapBottom - curTop) - safeTop;
    const spaceBelow = safeBottom - (r.bottom - (snapTop - curTop));
    scroller.scrollTop = spaceAbove >= spaceBelow ? snapBottom : snapTop;
  } else if (primaryTarget.scrollIntoView && (!r || r.left < 8 || r.right > vp.width - 8 || r.top < safeTop || r.bottom > safeBottom)) {
    primaryTarget.scrollIntoView({ block: 'center', inline: 'center', behavior: ops.isReducedMotion?.() ? 'instant' : 'smooth' });
  }
}

function getStepCopy(root, uiState, stepIdx) {
  if (stepIdx === 2 && uiState?.page === 'chapter') {
    return { title: '章节详情与跳转', body: '这里可以查看本幕梗概、在场人物与剧情记录，底部还能直接跳转场景或章节。', hint: '看完后点「下一步」（或左上返回）带你去看支线' };
  }
  if (stepIdx === 4 && root) {
    const modeBtn = root.querySelector('.top-bar [data-action="toggle-display-mode"]');
    if (modeBtn && !getTargetElementsForStep(root, uiState).includes(modeBtn)) {
      return { ...TOUR_STEPS[4], body: '上方图标可搜索、重看引导或切明暗，下方「简洁」可随时切纯文字树状清单。' };
    }
  }
  return TOUR_STEPS[stepIdx];
}

/**
 * 渲染或原地同步 5 步交互式聚光灯引导层
 */
export function renderSpotlightTour(root, layer, uiState) {
  const doc = root.ownerDocument;
  const stepIdx = clamp(Number(uiState?.tourStep) || 0, 0, TOUR_STEPS.length - 1);
  const copy = getStepCopy(root, uiState, stepIdx);
  const subKey = stepIdx === 2 && uiState?.page === 'chapter' ? 'folio' : copy !== TOUR_STEPS[stepIdx] ? 'util' : 'map';
  const hintText = uiState?.tourFeedback || copy.hint;

  layer.hidden = false;
  layer.classList.remove('is-help-mode');
  layer.setAttribute('aria-label', '交互式使用引导');

  const existingCard = layer.querySelector('.guide-card.is-tour');
  if (existingCard && layer.dataset.tourStep === String(stepIdx) && layer.dataset.tourSub === subKey) {
    const hintEl = existingCard.querySelector('.tour-action-hint');
    if (hintEl && hintEl.textContent !== hintText) hintEl.textContent = hintText;
    syncSpotlightLayout(root, uiState);
    return;
  }

  layer.dataset.tourStep = String(stepIdx);
  layer.dataset.tourSub = subKey;

  const blockers = ['top', 'right', 'bottom', 'left'].map((s) => el(doc, 'div', `tour-blocker tour-blocker-${s}`));
  const ring = el(doc, 'div', 'tour-spotlight-ring'); ring.setAttribute('aria-hidden', 'true');
  const card = el(doc, 'div', 'guide-card is-tour'); card.setAttribute('role', 'dialog'); card.setAttribute('aria-modal', 'false');
  const arrow = el(doc, 'span', 'tour-arrow'); arrow.setAttribute('aria-hidden', 'true');
  const head = el(doc, 'div', 'guide-head');
  const closeX = btn(doc, '×', 'guide-close-icon', 'tour-skip'); closeX.setAttribute('aria-label', '跳过引导');
  head.append(el(doc, 'span', 'guide-kicker', `使用指引 · ${stepIdx + 1} / ${TOUR_STEPS.length}`), closeX);
  const dots = el(doc, 'div', 'guide-steps-dots');
  for (let i = 0; i < TOUR_STEPS.length; i += 1) dots.append(el(doc, 'span', `guide-dot${i === stepIdx ? ' is-active' : ''}`));
  const actions = el(doc, 'div', 'guide-actions');
  const navGroup = el(doc, 'div', 'guide-nav-group');
  const prevBtn = btn(doc, '上一步', 'quiet-btn', 'tour-prev'); prevBtn.disabled = stepIdx === 0;
  navGroup.append(prevBtn, btn(doc, stepIdx === TOUR_STEPS.length - 1 ? '开始使用' : '下一步', 'primary-btn', 'tour-next'));
  actions.append(btn(doc, '跳过', 'quiet-btn guide-skip-btn', 'tour-skip'), navGroup);
  const bodyBox = el(doc, 'div', 'guide-tour-body');
  bodyBox.append(el(doc, 'h3', '', copy.title), el(doc, 'p', '', copy.body), el(doc, 'div', 'tour-action-hint', hintText));
  card.append(arrow, head, bodyBox, dots, actions);
  layer.replaceChildren(createMaskSvg(doc), ...blockers, ring, card);
  syncSpotlightLayout(root, uiState);
}

export function disposeTourRuntime(uiState) {
  if (uiState.tourAdvanceTimer) { clearTimeout(uiState.tourAdvanceTimer); uiState.tourAdvanceTimer = null; }
  if (uiState.tourLayoutTimer) { clearTimeout(uiState.tourLayoutTimer); uiState.tourLayoutTimer = null; }
  uiState.tourWatchers?.dispose();
  uiState.tourWatchers = null;
}

/**
 * 绑定引导期间真实交互捕获、存档误触保护与自动推进监听
 */
export function bindTourRuntime(root, store, uiState, ops) {
  const scheduleTimer = (delayMs, fn) => {
    if (uiState.tourAdvanceTimer) clearTimeout(uiState.tourAdvanceTimer);
    const expectStep = uiState.tourStep;
    uiState.tourAdvanceTimer = setTimeout(() => {
      uiState.tourAdvanceTimer = null;
      if (uiState.tourOpen && uiState.tourStep === expectStep) fn();
    }, delayMs);
  };
  const scheduleAdvance = (delayMs, nextStep, fnBefore) => scheduleTimer(delayMs, () => { fnBefore?.(); ops.goToStep(nextStep); });

  store.listen(root, 'click', (e) => {
    if (!uiState.tourOpen) return;
    const raw = e.target;
    const node = raw?.nodeType === 3 ? raw.parentElement : raw;
    if (!node || node.closest?.('.guide-card')) return;
    if (node.closest?.('.tour-blocker')) { e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.(); return; }
    const step = Number(uiState.tourStep) || 0;
    if (step === 0 && node.closest?.('.trail-dock .dock-primary-cta, .trail-dock .dock-status')) {
      e.preventDefault(); e.stopPropagation(); e.stopImmediatePropagation?.();
      const cta = root.querySelector('.trail-dock .dock-primary-cta');
      cta?.classList?.add('is-tour-ping');
      uiState.tourFeedback = '平时点击就会弹出确认，现在带你看看怎么找章节';
      const hintEl = root.querySelector('.guide-card.is-tour .tour-action-hint');
      if (hintEl) hintEl.textContent = uiState.tourFeedback;
      scheduleAdvance(260, 1, () => cta?.classList?.remove('is-tour-ping'));
    } else if (step === 1 && node.closest?.('.tile.version-stack')) {
      uiState.tourExpandedVersion = node.closest('.tile.version-stack')?.dataset?.version || uiState.tourStackVersion;
      scheduleAdvance(260, 2);
    } else if (step === 2) {
      if (uiState.page === 'map' && node.closest?.('.version-group-expanded .tile.chapter, .column .tile.chapter')) scheduleTimer(80, () => ops.syncTourView());
      else if (uiState.page === 'chapter' && node.closest?.('.folio-back')) scheduleAdvance(200, 3);
    } else if (step === 3 && node.closest?.('.top-bar [data-action="open-companions"]')) scheduleAdvance(260, 4);
  }, true);
  store.add(() => disposeTourRuntime(uiState));
}

export function refreshTourWatchers(root, uiState) {
  uiState.tourWatchers?.dispose();
  uiState.tourWatchers = null;
  if (!uiState.tourOpen) return;
  const watchers = new DisposableStore();
  const hostWin = root?.ownerDocument?.defaultView;
  let moveRaf = 0;
  const scheduleMove = () => {
    if (typeof hostWin?.requestAnimationFrame === 'function') {
      if (moveRaf) return;
      moveRaf = hostWin.requestAnimationFrame(() => {
        moveRaf = 0;
        if (uiState.tourOpen) syncSpotlightLayout(root, uiState);
      });
    } else {
      syncSpotlightLayout(root, uiState);
    }
  };
  watchers.add(() => {
    if (moveRaf && typeof hostWin?.cancelAnimationFrame === 'function') hostWin.cancelAnimationFrame(moveRaf);
    moveRaf = 0;
  });
  watchers.listen(hostWin, 'resize', scheduleMove, { passive: true });
  watchers.listen(root, 'scroll', scheduleMove, { passive: true, capture: true });
  if (hostWin?.ResizeObserver) {
    const ro = new hostWin.ResizeObserver(scheduleMove);
    const scene = root.querySelector('.scene');
    if (scene) ro.observe(scene);
    watchers.add(() => ro.disconnect());
  }
  uiState.tourWatchers = watchers;
  if (uiState.tourLayoutTimer) clearTimeout(uiState.tourLayoutTimer);
  uiState.tourLayoutTimer = setTimeout(() => { uiState.tourLayoutTimer = null; if (uiState.tourOpen) syncSpotlightLayout(root, uiState); }, 280);
}
