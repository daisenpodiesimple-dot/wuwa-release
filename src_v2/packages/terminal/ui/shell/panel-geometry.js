/**
 * @file panel-geometry.js
 * @description 终端窗口的可用空间、默认位置和拖动范围。桌面尽量贴在正文右边，手机占满可见区域。
 */
import { getHostWin, getHostDoc, isPhoneViewport } from '../../core/host-env.js';
import { getFxGlobalConfig } from '../../core/storage-config.js';

export function fxBallViewport() {
  const hw = getHostWin();
  try {
    const vv = hw.visualViewport;
    if (vv?.width) return { w: Math.round(vv.width), h: Math.round(vv.height) };
  } catch { /* ignore */ }
  return { w: hw.innerWidth || 800, h: hw.innerHeight || 600 };
}

// 右侧留给酒馆正文和屏幕边缘的间隔分别为 8px、12px。
const DESKTOP_INSET = 12;

// 拖动时对边不动，给联系人和聊天内容分别留出至少 218px、320px 和两侧边框。
export function resizeChatWindow(rect, leftEdge, dx, viewportWidth) {
  const available = leftEdge ? rect.right : viewportWidth - rect.left;
  const width = Math.round(Math.min(1200, viewportWidth * .95, available,
    Math.max(540, rect.width + (leftEdge ? -dx : dx))));
  return { width, left: Math.max(0, Math.round(leftEdge ? rect.right - width : rect.left)) };
}

export function desktopPanelLimit(viewWidth, chatRight = 0) {
  return Math.max(304, Math.min(420, Math.floor(viewWidth - chatRight) - DESKTOP_INSET - 8));
}

export function syncDesktopWidth(panel) {
  if (isPhoneViewport()) return;
  const right = getHostDoc()?.getElementById?.('sheld')?.getBoundingClientRect?.().right || 0;
  const limit = desktopPanelLimit(fxBallViewport().w, right);
  panel.style.setProperty('--fx-desktop-width', limit + 'px');
}

function fxGetPanelSize($panel) {
  const vp = fxBallViewport();
  if ($panel?.is(':visible')) {
    const w = Math.round($panel.outerWidth()), h = Math.round($panel.outerHeight());
    if (w > 0 && h > 0) return { w, h, vp };
  }
  const vhPct = Math.max(55, Math.min(100, getFxGlobalConfig().panel_height_vh || 90)) / 100;
  return {
    w: Math.min(400, Math.round(vp.w * 0.95)),
    h: Math.round(vp.h * vhPct),
    vp,
  };
}

export function fxGetDefaultPanelPos($panel) {
  const { w, h, vp } = fxGetPanelSize($panel);
  if (isPhoneViewport()) return { left: 0, top: 0 };
  const left = vp.w - w - DESKTOP_INSET;
  return { left: Math.max(0, left), top: Math.max(0, Math.round((vp.h - h) / 2)) };
}

export function panelBounds($panel) {
  const { w, h, vp } = fxGetPanelSize($panel);
  if (isPhoneViewport()) return { minLeft: 0, maxLeft: 0, minTop: 0, maxTop: 0 };
  return { minLeft: 0, maxLeft: Math.max(0, vp.w - w), minTop: 0, maxTop: Math.max(0, vp.h - h) };
}

export function fxClampPanelPos(left, top, $panel) {
  const b = panelBounds($panel);
  return { left: Math.round(Math.max(b.minLeft, Math.min(left, b.maxLeft))), top: Math.round(Math.max(b.minTop, Math.min(top, b.maxTop))) };
}
