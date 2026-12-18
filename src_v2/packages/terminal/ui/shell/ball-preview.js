/**
 * @file ui/shell/ball-preview.js
 * @description 终端悬浮球统一视口边缘保护 + 通用设置实时预览（PC 伴随协同 & 手机整屏安全迁入/迁回）
 */

import { getHostDoc, getHostWin, isPhoneViewport } from '../../core/host-env.js';
import { uiState } from '../../core/state.js';
import { syncCompanionBallHidden } from './pc-companion.js';

export function getSafeBallViewport(doc = getHostDoc()) {
  const hw = doc?.defaultView || getHostWin();
  const widths = [];
  const heights = [];
  let sawNonPosW = false;
  let sawNonPosH = false;
  const collect = (val, bucket, isW) => {
    if (typeof val !== 'number' || !Number.isFinite(val)) return;
    if (val > 0) bucket.push(val);
    else if (isW) sawNonPosW = true;
    else sawNonPosH = true;
  };
  const vv = hw?.visualViewport;
  if (vv && (!vv.scale || vv.scale <= 1.01)) {
    collect(vv.width, widths, true);
    collect(vv.height, heights, false);
  }
  const de = doc?.documentElement;
  if (de) {
    collect(de.clientWidth, widths, true);
    collect(de.clientHeight, heights, false);
  }
  if (hw) {
    collect(hw.innerWidth, widths, true);
    collect(hw.innerHeight, heights, false);
  }
  const w = widths.length ? Math.round(Math.min(...widths)) : (sawNonPosW ? 0 : 800);
  const h = heights.length ? Math.round(Math.min(...heights)) : (sawNonPosH ? 0 : 600);
  return { w, h, valid: w >= 40 && h >= 40 };
}

export function getSafeBallBounds(ballEl, cfgSize = 52) {
  const vp = getSafeBallViewport(ballEl?.ownerDocument);
  const cssSize = parseFloat(ballEl?.style?.getPropertyValue?.('--fx-ball-size')) || 0;
  const domSize = Math.max(Number(ballEl?.offsetWidth) || 0, Number(ballEl?.offsetHeight) || 0);
  const sz = Math.max(30, Math.min(100, Math.round(Math.max(domSize, cssSize, Number(cfgSize) || 52))));
  const marginX = vp.w >= sz + 16 ? 6 : 0;
  const marginY = vp.h >= sz + 16 ? 6 : 0;
  return {
    vp,
    sz,
    minLeft: marginX,
    maxLeft: Math.max(marginX, vp.w - sz - marginX),
    minTop: marginY,
    maxTop: Math.max(marginY, vp.h - sz - marginY),
  };
}

function parseBallCoord(inlineVal, cssVal) {
  if (inlineVal !== '' && inlineVal != null) {
    const n = parseFloat(inlineVal);
    if (Number.isFinite(n)) return n;
  }
  if (cssVal !== '' && cssVal != null) {
    const n = parseFloat(cssVal);
    if (Number.isFinite(n)) return n;
  }
  return NaN;
}

export function clampBallElPosition(ballEl, { cfgSize = 52, $ball = null, clearTransform = true } = {}) {
  if (!ballEl) return null;
  const b = getSafeBallBounds(ballEl, cfgSize);
  if (!b.vp.valid) return null;
  const style = ballEl.style;
  const rawL = parseBallCoord(style?.left, $ball?.css?.('left'));
  const rawT = parseBallCoord(style?.top, $ball?.css?.('top'));
  const baseL = Number.isFinite(rawL) ? rawL : Math.max(b.minLeft, b.maxLeft - 22);
  const baseT = Number.isFinite(rawT) ? rawT : Math.min(b.maxTop, Math.max(b.minTop, 100));
  const nl = Math.round(Math.max(b.minLeft, Math.min(baseL, b.maxLeft)));
  const nt = Math.round(Math.max(b.minTop, Math.min(baseT, b.maxTop)));
  const hasInlineL = style?.left !== '' && style?.left != null && Number.isFinite(parseFloat(style.left));
  const hasInlineT = style?.top !== '' && style?.top != null && Number.isFinite(parseFloat(style.top));
  const needsWrite = !Number.isFinite(rawL) || !Number.isFinite(rawT) || !hasInlineL || !hasInlineT || nl !== Math.round(rawL) || nt !== Math.round(rawT);
  if (style) {
    if (style.right && style.right !== 'auto') style.right = 'auto';
    if (style.bottom && style.bottom !== 'auto') style.bottom = 'auto';
    if (clearTransform && style.transform) style.transform = '';
    if (needsWrite) {
      style.left = `${nl}px`;
      style.top = `${nt}px`;
    }
  }
  return { left: nl, top: nt, size: b.sz, vp: b.vp, changed: needsWrite };
}

export function syncFloatingBallElevation(elevated, opt) {
  const $ball = uiState.floatingBall;
  const ballEl = $ball?.[0];
  if (!ballEl) return false;
  const doc = ballEl.ownerDocument || getHostDoc();
  const backdrop = doc?.getElementById?.('fx-backdrop');
  const panel = doc?.getElementById?.('fx-main-panel');
  const isElevated = Boolean(elevated);
  const inPhoneScreen = Boolean(backdrop?.classList?.contains?.('fx-screen'));
  const cfgSize = opt?.cfgSize ?? 52;

  if (isElevated) {
    ballEl.classList?.add?.('fx-ball-elevated');
    ballEl.classList?.remove?.('fx-ball-hidden-companion', 'fx-ball-hidden-screen');
    try { ballEl.inert = false; } catch { /* ignore */ }
    if (inPhoneScreen && backdrop && ballEl.parentNode !== backdrop) backdrop.appendChild?.(ballEl);
    if (ballEl.style) ballEl.style.zIndex = String(inPhoneScreen ? 2147483647 : 10020);
    clampBallElPosition(ballEl, { cfgSize, $ball });
    return true;
  }

  ballEl.classList?.remove?.('fx-ball-elevated');
  if (ballEl.style) ballEl.style.zIndex = '9999';
  if (doc?.body && ballEl.parentNode && ballEl.parentNode !== doc.body) doc.body.appendChild?.(ballEl);
  clampBallElPosition(ballEl, { cfgSize, $ball });
  const desktop = !isPhoneViewport();
  const panelVis = Boolean(
    panel && panel.style?.display !== 'none' &&
    !panel.classList?.contains?.('fx-anim-down') &&
    !panel.classList?.contains?.('fx-suspended')
  );
  syncCompanionBallHidden(doc, Boolean(desktop && panelVis));
  ballEl.classList?.toggle?.('fx-ball-hidden-screen', Boolean(inPhoneScreen && !backdrop?.classList?.contains?.('fx-backdrop-suspended') && panelVis));
  return false;
}
