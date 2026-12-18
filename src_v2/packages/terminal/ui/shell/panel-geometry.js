/**
 * @file panel-geometry.js
 * @description 终端窗口的可用空间、默认位置（居中/侧边伴随/传统贴右）和拖动范围。手机端占满可见区域。
 */
import { getHostWin, getHostDoc, isPhoneViewport } from '../../core/host-env.js';
import { getFxGlobalConfig } from '../../core/storage-config.js';
import {
  COMPANION_GUTTER,
  applyPcCompanionSheldDock,
  computeCompanionPanelWidth,
  getPcCompanionMode,
  schedulePcCompanionSheldDock,
} from './pc-companion.js';
import { isPhoneFloatMode } from './mobile-window-mode.js';
import { isPanelMorphing } from './pc-window-morph.js';

export function fxBallViewport() {
  const hw = getHostWin();
  try {
    const vv = hw.visualViewport;
    if (vv?.width) return { w: Math.round(vv.width), h: Math.round(vv.height) };
  } catch { /* ignore */ }
  return { w: hw.innerWidth || 800, h: hw.innerHeight || 600 };
}

// 右侧留给酒馆正文和屏幕边缘的间隔分别为 8px、16px（与 16px 边缘磁吸一致）。
const DESKTOP_INSET = 16;

// 拖动调宽：默认固定对边；居中大窗默认居中态传入 symmetric:true 时双边对称缩放并保持水平居中。
export function resizeChatWindow(rect, leftEdge, dx, viewportWidth, opts = {}) {
  const symmetric = Boolean(opts?.symmetric);
  const rawMinW = Number(opts?.minWidth);
  const minW = Math.max(540, Number.isFinite(rawMinW) && rawMinW > 0 ? Math.ceil(rawMinW) : 540);
  const capW = Math.max(minW, Math.min(1200, viewportWidth * 0.95));
  if (symmetric) {
    const width = Math.round(Math.min(capW, Math.max(minW, rect.width + (leftEdge ? -2 * dx : 2 * dx))));
    return { width, left: Math.max(0, Math.round((viewportWidth - width) / 2)) };
  }
  const available = leftEdge ? rect.right : viewportWidth - rect.left;
  const maxW = Math.min(1200, viewportWidth * 0.95, available);
  const width = Math.round(Math.min(maxW, Math.max(Math.min(minW, maxW), rect.width + (leftEdge ? -dx : dx))));
  return { width, left: Math.max(0, Math.round(leftEdge ? rect.right - width : rect.left)) };
}

// 拖动调高：默认固定对边；居中大窗默认居中态传入 symmetric:true 时上下对称缩放并保持垂直居中。
export function resizeChatWindowHeight(rect, topEdge, dy, viewportHeight, opts = {}) {
  const symmetric = Boolean(opts?.symmetric);
  const minH = Math.max(320, Number(opts?.minHeight) || 440);
  const inset = Number.isFinite(opts?.inset) ? Math.max(0, opts.inset) : 12;
  const maxCap = Math.max(minH, Math.min(viewportHeight - inset * 2, Math.floor(viewportHeight * 0.96)));
  if (symmetric) {
    const height = Math.round(Math.min(maxCap, Math.max(minH, rect.height + (topEdge ? -2 * dy : 2 * dy))));
    return { height, top: Math.max(inset, Math.round((viewportHeight - height) / 2)) };
  }
  const bottom = Number.isFinite(rect.bottom) ? rect.bottom : (rect.top + rect.height);
  const available = topEdge ? (bottom - inset) : (viewportHeight - inset - rect.top);
  const maxH = Math.max(minH, Math.min(maxCap, available));
  const height = Math.round(Math.min(maxH, Math.max(minH, rect.height + (topEdge ? -dy : dy))));
  return { height, top: Math.max(inset, Math.round(topEdge ? bottom - height : rect.top)) };
}

/** 按当前桌面布局与真实 DOM 尺寸，计算可完整显示内容（不裁切左栏图标与右侧聊天区）的最小宽高 */
export function computeDesktopPanelMinSize(panel, vp = fxBallViewport()) {
  const vpW = Math.max(320, Number(vp?.w) || 1280);
  const vpH = Math.max(320, Number(vp?.h) || 720);
  const maxW = Math.max(540, Math.min(1200, Math.floor(vpW * 0.95)));
  const maxH = Math.max(320, Math.min(vpH - 24, Math.floor(vpH * 0.96)));
  if (!panel?.classList) return { minWidth: Math.min(540, maxW), minHeight: Math.min(480, maxH) };
  const isClassic = panel.classList.contains('fx-pc-classic');
  const isSplit = panel.classList.contains('fx-split');
  const railW = isClassic ? 60 : 0;
  let needW = railW + (panel.classList.contains('fx-pc-settings-split') ? 674 : 640);
  if (isSplit) {
    const pages = panel.querySelector?.('.fx-thread-pages');
    const drawerOpen = Boolean(pages?.classList?.contains?.('fx-info-drawer-open'));
    const drawerReady = Boolean(panel.classList.contains('fx-pc-drawer-ready') && panel.classList.contains('fx-in-chat'));
    let listW = 0;
    if (!panel.classList.contains('fx-pc-mid')) {
      if (pages?.classList?.contains?.('fx-list-collapsed')) listW = 72;
      else {
        const measured = Math.round(panel.querySelector?.('#fx-view-list')?.getBoundingClientRect?.().width || 0);
        const rawLeft = parseFloat(pages?.style?.getPropertyValue?.('--fx-left') || '');
        listW = measured >= 180 ? measured : Math.max(216, Math.min((drawerReady || drawerOpen) ? 290 : 340, Number.isFinite(rawLeft) ? Math.round(rawLeft) : 256));
      }
    }
    needW = railW + listW + ((drawerReady || drawerOpen) ? 420 : 440) + (drawerOpen ? 220 : 0) + 2;
  }
  let railMinH = 0;
  if (isClassic) {
    const rail = panel.querySelector?.('#fx-pc-rail');
    if (rail) {
      let sum = 0;
      for (const ch of rail.children || []) {
        if (ch.hidden || ch.style?.display === 'none') continue;
        const h = Math.round(ch.getBoundingClientRect?.().height || ch.offsetHeight || 0);
        if (h > 0) sum += h;
      }
      if (sum > 0) railMinH = sum + 36;
    }
    if (!railMinH) railMinH = 490;
  }
  let contentMinH = 500;
  if (isSplit) {
    const pickH = (sel, fb) => Math.round(panel.querySelector?.(sel)?.getBoundingClientRect?.().height || fb);
    const barsH = ['#fx-batch-bar', '#fx-reply-bar', '#fx-attach-bar'].reduce((acc, s) => acc + Math.max(0, pickH(s, 0)), 0);
    contentMinH = pickH('#fx-pc-titlebar', 30) + pickH('.fx-header-main', 56) + pickH('.fx-input-area', 118) + barsH + 200;
  }
  return { minWidth: Math.min(maxW, Math.max(540, Math.ceil(needW))), minHeight: Math.min(maxH, Math.max(480, Math.ceil(Math.max(railMinH, contentMinH)))) };
}

// 组合处理四边与四角（left/right/top/bottom/top-left/...）窗口缩放。
export function computePanelEdgeResize(rect, edge, dx, dy, vp, opts = {}) {
  const dir = String(edge || '');
  const hasX = dir.includes('left') || dir.includes('right');
  const hasY = dir.includes('top') || dir.includes('bottom');
  const out = {};
  if (hasX) Object.assign(out, resizeChatWindow(rect, dir.includes('left'), dx, vp.w, { symmetric: Boolean(opts.symmetricX), minWidth: opts.minWidth }));
  if (hasY) Object.assign(out, resizeChatWindowHeight(rect, dir.includes('top'), dy, vp.h, { symmetric: Boolean(opts.symmetricY), minHeight: opts.minHeight }));
  return out;
}

/** 绑定居中大窗四边与四角缩放热区（默认居中态双边对称缩放，偏离居中态固定对边单边缩放，双击按轴恢复） */
export function bindDesktopWindowResizeEdges(panel, store, { getCustomPos, onCancelMorph, onApplyPos, onSyncReset } = {}) {
  if (!panel || !store) return;
  const canResizePanel = () => Boolean(!isPhoneViewport() && getPcCompanionMode(panel) === 'off' && (panel.classList.contains('fx-split') || panel.classList.contains('fx-pc-classic') || panel.classList.contains('fx-pc-wide')));
  for (const edge of panel.querySelectorAll?.('.fx-resize-edge') || []) {
    const dir = edge.dataset.edge || '';
    const [hasX, hasY] = [dir.includes('left') || dir.includes('right'), dir.includes('top') || dir.includes('bottom')];
    let rect, startX, startY, vp, symX, symY, minSize;
    store.listen(edge, 'pointerdown', (e) => {
      if (!canResizePanel() || e.button || !e.isPrimary) return;
      onCancelMorph?.(panel); panel.classList.remove('fx-anim-up', 'fx-anim-down'); panel.classList.add('fx-panel-resizing');
      rect = panel.getBoundingClientRect(); startX = e.clientX; startY = e.clientY; vp = fxBallViewport();
      minSize = computeDesktopPanelMinSize(panel, vp);
      const customPos = getCustomPos?.();
      symX = (!customPos && panel.dataset.chatLeft == null) || Math.abs((rect.left + rect.width / 2) - vp.w / 2) <= 4;
      symY = (!customPos && panel.dataset.chatTop == null) || Math.abs((rect.top + rect.height / 2) - vp.h / 2) <= 4;
      edge.setPointerCapture(e.pointerId);
    });
    store.listen(edge, 'pointermove', (e) => {
      if (!edge.hasPointerCapture(e.pointerId) || !canResizePanel()) return;
      const box = computePanelEdgeResize(rect, dir, e.clientX - startX, e.clientY - startY, vp, { symmetricX: symX, symmetricY: symY, ...minSize });
      const hasPos = Boolean(getCustomPos?.());
      if (Number.isFinite(box.width)) {
        panel.style.setProperty('--fx-chat-width', `${box.width}px`); panel.style.left = `${box.left}px`;
        if (symX && !hasPos) delete panel.dataset.chatLeft; else panel.dataset.chatLeft = String(box.left);
      }
      if (Number.isFinite(box.height)) {
        panel.style.setProperty('--fx-chat-height', `${box.height}px`); panel.style.top = `${box.top}px`;
        if (symY && !hasPos) delete panel.dataset.chatTop; else panel.dataset.chatTop = String(box.top);
      }
    });
    const endResize = () => { panel.classList.remove('fx-panel-resizing'); onSyncReset?.(); };
    store.listen(edge, 'pointerup', endResize); store.listen(edge, 'pointercancel', endResize);
    store.listen(edge, 'dblclick', () => {
      if (!canResizePanel()) return;
      if (hasX) { panel.style.removeProperty('--fx-chat-width'); delete panel.dataset.chatLeft; }
      if (hasY) { panel.style.removeProperty('--fx-chat-height'); delete panel.dataset.chatTop; }
      onApplyPos?.();
    });
  }
}

export function desktopPanelLimit(viewWidth, chatRight = 0) {
  return Math.max(304, Math.min(420, Math.floor(viewWidth - chatRight) - DESKTOP_INSET - 8));
}

export function syncDesktopWidth(panel) {
  if (isPhoneViewport() || !panel) return;
  const vpW = fxBallViewport().w;
  const companion = getPcCompanionMode(panel);
  if (companion === 'left' || companion === 'right') {
    panel.style.setProperty('--fx-companion-width', `${computeCompanionPanelWidth(vpW)}px`);
    schedulePcCompanionSheldDock(panel);
    return;
  }
  applyPcCompanionSheldDock(panel);
  const right = getHostDoc()?.getElementById?.('sheld')?.getBoundingClientRect?.().right || 0;
  const limit = desktopPanelLimit(vpW, right);
  panel.style.setProperty('--fx-desktop-width', `${limit}px`);
}

function resolvePanelEl($panel) {
  return $panel?.[0] || ($panel?.nodeType === 1 ? $panel : null);
}

function isCenteredDesktopMode(el) {
  if (!el?.classList) return false;
  if (getPcCompanionMode(el) !== 'off') return false;
  if (el.classList.contains('fx-pc-classic') || el.classList.contains('fx-split') || el.classList.contains('fx-pc-wide')) return true;
  if (el.classList.contains('fx-phone-home') && el.dataset?.homeMode !== 'classic') return true;
  return el.classList.contains('fx-desktop') && el.dataset?.homeMode === 'ios';
}

/** 与悬浮窗 CSS 同步，模式切换时直接计算目标高度。 */
export function computeFloatPanelSize(vpW, vpH, percent = 90) {
  const w = Math.round(Math.max(370, Math.min(412, (Number(vpW) || 1280) * 0.27)));
  const vh = Number(vpH) || 800;
  const h = Math.round(Math.min(vh, vh * Math.max(55, Math.min(100, percent)) / 100));
  return { w, h };
}

/** 计算手机悬浮窗尺寸（左右各留 >=12px，竖直高度支持 55%~100% 自由调节） */
export function computeMobileFloatSize(vpW, vpH, percent = getFxGlobalConfig().panel_height_vh || 90) {
  const vw = Math.max(280, Math.round(Number(vpW) || 390));
  const vh = Math.max(360, Math.round(Number(vpH) || 844));
  const vhPct = Math.max(55, Math.min(100, percent)) / 100;
  const w = Math.min(400, Math.max(280, vw - 24));
  const h = Math.min(vh, Math.max(280, Math.round(vh * vhPct)));
  return { w, h };
}

function fxGetPanelSize($panel) {
  const vp = fxBallViewport();
  const el = resolvePanelEl($panel);
  const heightPct = () => parseFloat(el?.style?.getPropertyValue?.('--fx-panel-vh')) || getFxGlobalConfig().panel_height_vh || 90;
  if (isPhoneViewport() && isPhoneFloatMode(el, true)) {
    return { ...computeMobileFloatSize(vp.w, vp.h, heightPct()), vp };
  }
  const companion = getPcCompanionMode(el);
  const morphing = isPanelMorphing(el);
  if (companion === 'left' || companion === 'right') {
    const measuredW = !morphing && $panel?.is?.(':visible') ? Math.round($panel.outerWidth?.() || 0) : 0;
    const measuredH = !morphing && $panel?.is?.(':visible') ? Math.round($panel.outerHeight?.() || 0) : 0;
    return {
      w: measuredW > 0 ? measuredW : computeCompanionPanelWidth(vp.w),
      h: measuredH > 0 ? measuredH : Math.max(320, vp.h - COMPANION_GUTTER * 2),
      vp,
    };
  }
  if (!morphing && $panel?.is?.(':visible')) {
    const w = Math.round($panel.outerWidth());
    const h = Math.round($panel.outerHeight());
    if (w > 0 && h > 0) return { w, h, vp };
  }
  if (companion === 'float') {
    return { ...computeFloatPanelSize(vp.w, vp.h, heightPct()), vp };
  }
  const customW = parseFloat(el?.style?.getPropertyValue?.('--fx-chat-width') || '');
  const customH = parseFloat(el?.style?.getPropertyValue?.('--fx-chat-height') || '');
  const pickW = (defW) => (Number.isFinite(customW) && customW > 0 ? Math.round(customW) : Math.round(defW));
  const pickH = (defH) => (Number.isFinite(customH) && customH > 0 ? Math.round(Math.min(vp.h - 24, customH)) : Math.round(defH));
  if (el?.classList?.contains?.('fx-pc-classic')) {
    const isWide = el.classList.contains('fx-pc-wide');
    return {
      w: pickW(isWide ? Math.max(880, Math.min(1140, vp.w * 0.72)) : Math.max(840, Math.min(1060, vp.w * 0.68))),
      h: pickH(Math.max(600, Math.min(840, vp.h * 0.82))),
      vp,
    };
  }
  if (el?.classList?.contains?.('fx-split')) {
    return {
      w: pickW(Math.max(780, Math.min(960, vp.w * 0.64))),
      h: pickH(Math.min(820, vp.h * 0.86)),
      vp,
    };
  }
  if (el?.classList?.contains?.('fx-phone-home') && el.dataset?.homeMode !== 'classic') {
    return {
      w: Math.round(Math.max(560, Math.min(680, vp.w * 0.48))),
      h: Math.round(Math.min(760, vp.h * 0.84)),
      vp,
    };
  }
  if (el?.classList?.contains?.('fx-pc-wide')) {
    return {
      w: pickW(Math.max(780, Math.min(1020, vp.w * 0.66))),
      h: pickH(Math.min(820, vp.h * 0.86)),
      vp,
    };
  }
  if (el?.classList?.contains?.('fx-desktop') && el.dataset?.homeMode === 'ios') {
    return {
      w: Math.round(Math.max(680, Math.min(840, vp.w * 0.56))),
      h: Math.round(Math.min(820, vp.h * 0.86)),
      vp,
    };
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
  const el = resolvePanelEl($panel);
  if (isPhoneViewport()) {
    if (!isPhoneFloatMode(el, true)) return { left: 0, top: 0 };
    return { left: Math.max(8, Math.round((vp.w - w) / 2)), top: Math.max(0, Math.round((vp.h - h) / 2)) };
  }
  const companion = getPcCompanionMode(el);
  if (companion === 'left') return { left: COMPANION_GUTTER, top: COMPANION_GUTTER };
  if (companion === 'right') return { left: Math.max(COMPANION_GUTTER, vp.w - w - COMPANION_GUTTER), top: COMPANION_GUTTER };
  if (companion === 'float') {
    return { left: Math.max(COMPANION_GUTTER, vp.w - w - 20), top: Math.max(0, Math.round((vp.h - h) / 2)) };
  }
  if (isCenteredDesktopMode(el)) {
    return { left: Math.max(0, Math.round((vp.w - w) / 2)), top: Math.max(0, Math.round((vp.h - h) / 2)) };
  }
  const left = vp.w - w - DESKTOP_INSET;
  return { left: Math.max(0, left), top: Math.max(0, Math.round((vp.h - h) / 2)) };
}

export function panelBounds($panel) {
  const { w, h, vp } = fxGetPanelSize($panel);
  const el = resolvePanelEl($panel);
  if (isPhoneViewport()) {
    if (!isPhoneFloatMode(el, true)) return { minLeft: 0, maxLeft: 0, minTop: 0, maxTop: 0 };
    const centerX = Math.max(8, Math.round((vp.w - w) / 2));
    const lockCenterX = vp.w - w <= 32;
    const padY = Math.min(12, Math.max(0, Math.floor((vp.h - h) / 2)));
    return {
      minLeft: lockCenterX ? centerX : 12,
      maxLeft: lockCenterX ? centerX : Math.max(12, vp.w - w - 12),
      minTop: padY,
      maxTop: Math.max(padY, vp.h - h - padY),
    };
  }
  const companion = getPcCompanionMode(el);
  if (companion === 'left' || companion === 'right') {
    const left = companion === 'left' ? COMPANION_GUTTER : Math.max(COMPANION_GUTTER, vp.w - w - COMPANION_GUTTER);
    return { minLeft: left, maxLeft: left, minTop: COMPANION_GUTTER, maxTop: COMPANION_GUTTER };
  }
  const keepX = Math.min(80, Math.max(48, Math.round(w * 0.25)));
  return {
    minLeft: -(w - keepX),
    maxLeft: Math.max(0, vp.w - keepX),
    minTop: 0,
    maxTop: Math.max(0, vp.h - 48),
  };
}

export function fxClampPanelPos(left, top, $panel) {
  const b = panelBounds($panel);
  return { left: Math.round(Math.max(b.minLeft, Math.min(left, b.maxLeft))), top: Math.round(Math.max(b.minTop, Math.min(top, b.maxTop))) };
}

/** 自动展开子视图（如右侧拖放的 iOS 主屏展开为宽分栏）时，整窗收拢在视口安全区内，防止半截飞出屏幕 */
export function clampExpandedPanelPos(left, top, $panel) {
  const { w, h, vp } = fxGetPanelSize($panel);
  if (isPhoneViewport()) return { left: 0, top: 0 };
  return {
    left: Math.round(Math.max(DESKTOP_INSET, Math.min(left, Math.max(DESKTOP_INSET, vp.w - w - DESKTOP_INSET)))),
    top: Math.round(Math.max(DESKTOP_INSET, Math.min(top, Math.max(DESKTOP_INSET, vp.h - h - DESKTOP_INSET)))),
  };
}

/** 拖拽松手 16px 边缘与水平居中磁吸（居中/悬浮/手机悬浮生效，侧边伴随与手机铺满保持锁定） */
export function snapPanelDropPos(left, top, $panel, threshold = 16) {
  const { w, h, vp } = fxGetPanelSize($panel);
  const el = resolvePanelEl($panel);
  const mode = getPcCompanionMode(el);
  const rawLeft = Math.round(left);
  const rawTop = Math.round(top);
  if (isPhoneViewport()) {
    if (!isPhoneFloatMode(el, true)) return { left: rawLeft, top: rawTop, snapped: false };
    const centerX = Math.max(8, Math.round((vp.w - w) / 2));
    const padY = Math.min(12, Math.max(0, Math.floor((vp.h - h) / 2)));
    const centerY = Math.max(padY, Math.round((vp.h - h) / 2));
    const bottomEdge = Math.max(padY, vp.h - h - padY);
    let nextLeft = Math.abs(rawLeft - centerX) <= threshold ? centerX : rawLeft;
    let nextTop = rawTop;
    if (Math.abs(rawTop - padY) <= threshold) nextTop = padY;
    else if (Math.abs(rawTop - bottomEdge) <= threshold) nextTop = bottomEdge;
    else if (Math.abs(rawTop - centerY) <= threshold) nextTop = centerY;
    return { left: nextLeft, top: nextTop, snapped: nextLeft !== rawLeft || nextTop !== rawTop };
  }
  if (mode === 'left' || mode === 'right') return { left: rawLeft, top: rawTop, snapped: false };
  const leftEdge = DESKTOP_INSET;
  const rightEdge = Math.max(DESKTOP_INSET, vp.w - w - DESKTOP_INSET);
  const centerX = Math.max(0, Math.round((vp.w - w) / 2));
  const topEdge = DESKTOP_INSET;
  const bottomEdge = Math.max(DESKTOP_INSET, vp.h - h - DESKTOP_INSET);
  let nextLeft = rawLeft;
  let nextTop = rawTop;
  if (Math.abs(rawLeft - leftEdge) <= threshold) nextLeft = leftEdge;
  else if (Math.abs(rawLeft - rightEdge) <= threshold) nextLeft = rightEdge;
  else if (Math.abs(rawLeft - centerX) <= threshold) nextLeft = centerX;
  if (Math.abs(rawTop - topEdge) <= threshold) nextTop = topEdge;
  else if (Math.abs(rawTop - bottomEdge) <= threshold) nextTop = bottomEdge;
  return { left: nextLeft, top: nextTop, snapped: nextLeft !== rawLeft || nextTop !== rawTop };
}
