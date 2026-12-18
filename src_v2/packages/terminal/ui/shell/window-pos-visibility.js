/**
 * @file ui/shell/window-pos-visibility.js
 * @description 「窗口位置」偏离默认位置判定单一真源，以及窗口设置二级容器（.fx-win-sub-group）联动显隐控制
 */

import { readStorageJson } from '../../../../shared/bridge/host.js';
import { getJQ, isPhoneViewport } from '../../core/host-env.js';
import { uiState } from '../../core/state.js';
import { setConditionalVisible } from '../kit/conditional-fold.js';
import { fxClampPanelPos, fxGetDefaultPanelPos } from './panel-geometry.js';
import { getPcCompanionMode } from './pc-companion.js';
import { MOBILE_FLOAT_POS_KEY, getMobileWindowMode } from './mobile-window-mode.js';

export const DESKTOP_POSITION_KEY = 'wuwa.feixun.desktop-position.v1';
export const FLOAT_POSITION_KEY = 'wuwa.feixun.float-position.v1';

const winGroupShown = new WeakMap();
const winResetShown = new WeakMap();
const railPulseTimers = new WeakMap();

function clearRailPulse(subGroup) {
  const prevTimer = railPulseTimers.get(subGroup);
  if (prevTimer) {
    clearTimeout(prevTimer);
    railPulseTimers.delete(subGroup);
  }
  subGroup?.classList?.remove?.('is-rail-pulse');
}

function triggerRailPulse(subGroup) {
  if (!subGroup?.classList?.add) return;
  if (subGroup.ownerDocument?.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches) return;
  clearRailPulse(subGroup);
  void subGroup.offsetWidth;
  subGroup.classList.add('is-rail-pulse');
  const timer = setTimeout(() => {
    if (railPulseTimers.get(subGroup) !== timer) return;
    railPulseTimers.delete(subGroup);
    subGroup.classList?.remove?.('is-rail-pulse');
  }, 650);
  timer?.unref?.();
  railPulseTimers.set(subGroup, timer);
}

export function getPanelPosStorageKey(panelEl, desktop = !isPhoneViewport()) {
  if (!desktop) return MOBILE_FLOAT_POS_KEY;
  return getPcCompanionMode(panelEl) === 'float' ? FLOAT_POSITION_KEY : DESKTOP_POSITION_KEY;
}

function toPanelArg(panelEl) {
  const p$ = getJQ();
  if (p$) {
    const $p = p$(panelEl);
    if ($p?.length && $p[0] === panelEl) return $p;
  }
  return panelEl?.nodeType === 1 ? panelEl : { 0: panelEl };
}

function readModeSavedPos(key) {
  if (uiState.panelPosKey === key) return uiState.panelCustomPos;
  try {
    const p = readStorageJson(key, null);
    if (p && Number.isFinite(p.left) && Number.isFinite(p.top)) {
      return { left: Math.round(p.left), top: Math.round(p.top) };
    }
  } catch { /* ignore */ }
  return null;
}

/** 判定终端窗口当前是否偏离默认位置（或拖边修改过宽屏宽度） */
export function isPanelPositionDisplaced(panelEl, tolerance = 2, desktopOverride) {
  if (!panelEl) return false;
  const desktop = typeof desktopOverride === 'boolean' ? desktopOverride : !isPhoneViewport();
  if (desktop) {
    const pcMode = getPcCompanionMode(panelEl);
    if (pcMode === 'left' || pcMode === 'right') return false;
    if (
      String(panelEl.style?.getPropertyValue?.('--fx-chat-width') || '').trim() ||
      String(panelEl.style?.getPropertyValue?.('--fx-chat-height') || '').trim() ||
      panelEl.dataset?.chatLeft ||
      panelEl.dataset?.chatTop
    ) return true;
  } else if (getMobileWindowMode(panelEl) === 'screen') {
    return false;
  }
  const pos = readModeSavedPos(getPanelPosStorageKey(panelEl, desktop));
  if (!pos || !Number.isFinite(pos.left) || !Number.isFinite(pos.top)) return false;
  const $panel = toPanelArg(panelEl);
  const defPos = fxGetDefaultPanelPos($panel);
  const effPos = fxClampPanelPos(pos.left, pos.top, $panel);
  const tol = Number.isFinite(tolerance) ? tolerance : 2;
  return Math.abs(effPos.left - defPos.left) > tol || Math.abs(effPos.top - defPos.top) > tol;
}

/** 同步通用设置「窗口」分组内的二级容器（.fx-win-sub-group）与子行（纵向高度占比 / 窗口位置）显隐 */
export function syncWindowSettingsVisibility(panelEl, { desktop, immediate = false } = {}) {
  if (!panelEl?.querySelector) return { showHeight: false, showReset: false, showGroup: false };
  const isDesktop = typeof desktop === 'boolean'
    ? desktop
    : (panelEl.classList?.contains ? Boolean(panelEl.classList.contains('fx-desktop')) : !isPhoneViewport());
  const showHeight = isDesktop ? getPcCompanionMode(panelEl) === 'float' : getMobileWindowMode(panelEl) !== 'screen';
  const showReset = isPanelPositionDisplaced(panelEl, 2, isDesktop);
  const showGroup = Boolean(showHeight || showReset);
  const subGroup = panelEl.querySelector('.fx-win-sub-group');
  const heightRow = panelEl.querySelector('.fx-heightvh-row');
  const resetRow = panelEl.querySelector('.fx-reset-pos-row');

  if (!subGroup) {
    setConditionalVisible(heightRow, showHeight, { display: 'block', immediate });
    setConditionalVisible(resetRow, showReset, { display: 'flex', immediate });
    return { showHeight, showReset, showGroup };
  }

  const prev = winGroupShown.get(subGroup);
  const prevReset = winResetShown.get(subGroup);
  const wasHidden = prev === undefined
    ? (subGroup.style?.display === 'none' || Boolean(subGroup.hidden))
    : !prev;
  const resetJustAppeared = !immediate && prev !== undefined && !prevReset && showReset;
  winGroupShown.set(subGroup, showGroup);
  winResetShown.set(subGroup, showReset);

  if (immediate || prev === undefined) {
    setConditionalVisible(heightRow, showHeight, { display: 'block', immediate: true });
    setConditionalVisible(resetRow, showReset, { display: 'flex', immediate: true });
    setConditionalVisible(subGroup, showGroup, { display: 'block', immediate: true });
  } else if (wasHidden && showGroup) {
    // 由全隐变为展示其一：先静默落位子项（隐藏的另一子项保持 immediate 隐藏），再平滑展开父容器，避免双动画重叠
    setConditionalVisible(heightRow, showHeight, { display: 'block', immediate: true });
    setConditionalVisible(resetRow, showReset, { display: 'flex', immediate: true });
    setConditionalVisible(subGroup, true, { display: 'block', immediate: false });
  } else if (!wasHidden && !showGroup) {
    // 子项全隐：平滑收起整个父容器，结束后静默隐藏子项，不留空壳
    const hideChildren = () => {
      if (winGroupShown.get(subGroup)) return;
      setConditionalVisible(heightRow, false, { display: 'block', immediate: true });
      setConditionalVisible(resetRow, false, { display: 'flex', immediate: true });
    };
    setConditionalVisible(subGroup, false, { display: 'block', immediate: false, onAfterHide: hideChildren });
    if (subGroup.style?.display === 'none') hideChildren();
  } else if (showGroup) {
    setConditionalVisible(subGroup, true, { display: 'block', immediate: true });
    setConditionalVisible(heightRow, showHeight, { display: 'block', immediate: false });
    setConditionalVisible(resetRow, showReset, { display: 'flex', immediate: false });
  } else {
    setConditionalVisible(heightRow, false, { display: 'block', immediate: true });
    setConditionalVisible(resetRow, false, { display: 'flex', immediate: true });
    setConditionalVisible(subGroup, false, { display: 'block', immediate: true });
  }

  if (resetJustAppeared) triggerRailPulse(subGroup);
  else if (!showReset || immediate) clearRailPulse(subGroup);
  return { showHeight, showReset, showGroup };
}
