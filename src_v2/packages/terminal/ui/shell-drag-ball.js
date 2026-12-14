/**
 * @file shell-drag-ball.js
 * @description 终端可拖拽悬浮球、未读红点徽章同步、面板像素级拖动记忆与底部独立复位胶囊
 */

import { asElement } from '../../../shared/utils/dom.js';
import { getHostWin, getHostDoc, getJQ, apiGetVariables, apiInsertOrAssignVariables } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { getFxGlobalConfig, getUnreadCounts } from '../core/storage-config.js';
import { cgState } from '../core/cg-store.js';
import { resolveTerminalIconItem } from '../data/terminal-icons.js';
import { fxResolveEmojiRenderSrc, fxEmojiImgLoadHandler, fxEmojiImgErrorHandler } from '../core/emoji-loader.js';
import { placeBallNotifyBubble, dismissBallNotify } from './ball-notify-bubble.js';

const INTERACTIVE_HDR_SEL =
  'button, input, label, a, select, textarea, #fx-header-time, .fx-hdr-popover, .fx-hdr-icon-btn, .fx-close-btn, .fx-back-btn, .fx-control-group, .fx-toggle, .fx-slider, [data-no-drag]';

let snapTimer = null;
let ballDragTimer = null;
// 旋屏和软键盘只改变显示位置，用户拖动时才保存新坐标。
let ballAnchor = null;

function rafFns() {
  const hw = getHostWin();
  return {
    raf: hw?.requestAnimationFrame || globalThis.requestAnimationFrame || ((fn) => setTimeout(fn, 16)),
    caf: hw?.cancelAnimationFrame || globalThis.cancelAnimationFrame || clearTimeout,
  };
}

function getFloatingBallSize(cfg) {
  const raw = typeof cfg?.terminal_ball_size === 'number' ? cfg.terminal_ball_size : getFxGlobalConfig().terminal_ball_size;
  return Math.max(30, Math.min(100, Math.round(Number(raw) || 52)));
}

function syncIconImgEl(imgEl, item, resolvedSrc) {
  if (!imgEl) return;
  if (!imgEl.dataset.fxIconBound) {
    imgEl.dataset.fxIconBound = '1';
    imgEl.addEventListener('load', () => fxEmojiImgLoadHandler(imgEl));
    imgEl.addEventListener('error', () => fxEmojiImgErrorHandler(imgEl));
  }
  if (imgEl.dataset.origSrc !== item.url) {
    Object.assign(imgEl.dataset, { fxRetry: '0', fxBroken: '0', origSrc: item.url });
    imgEl.src = resolvedSrc;
  } else if (resolvedSrc && resolvedSrc !== item.url && imgEl.src !== resolvedSrc) {
    imgEl.src = resolvedSrc;
  }
  imgEl.alt = item.name;
}

export function fxApplyTerminalIcon(override) {
  const p$ = getJQ();
  const cfg = getFxGlobalConfig();
  const iconId = override?.terminal_icon ?? cfg.terminal_icon;
  const rawAngle = typeof override?.terminal_icon_angle === 'number' ? override.terminal_icon_angle : cfg.terminal_icon_angle;
  const angle = Math.max(-180, Math.min(180, Math.round(Number(rawAngle) || 0)));
  const ballSize = getFloatingBallSize({ terminal_ball_size: typeof override?.terminal_ball_size === 'number' ? override.terminal_ball_size : cfg.terminal_ball_size });
  const noBg = typeof override?.terminal_ball_no_bg === 'boolean' ? override.terminal_ball_no_bg : Boolean(cfg.terminal_ball_no_bg);
  const item = resolveTerminalIconItem(iconId);
  const resolvedSrc = fxResolveEmojiRenderSrc(item.url);

  if (uiState.floatingBall) {
    uiState.floatingBall[0]?.style.setProperty('--fx-ball-size', `${ballSize}px`);
    uiState.floatingBall.toggleClass('fx-ball-no-bg', noBg);
    const $inner = uiState.floatingBall.find('.fx-ball-inner');
    if ($inner.length) {
      $inner[0].style.setProperty('--fx-ball-angle', `${angle}deg`);
      syncIconImgEl($inner.find('.fx-ball-icon-img')[0], item, resolvedSrc);
    }
    fxClampBall();
  }
  if (p$) {
    const $prevBall = p$('.fx-icon-preview-ball');
    if ($prevBall.length) {
      $prevBall[0].style.setProperty('--fx-ball-angle', `${angle}deg`);
      $prevBall.toggleClass('fx-ball-no-bg', noBg);
      syncIconImgEl(p$('#fx-icon-preview-img')[0], item, resolvedSrc);
    }
    p$('#fx-icon-preview-name').text(item.name);
    p$('#fx-icon-preview-angle').text(`${noBg ? '无背景 · ' : ''}${ballSize}px · ${angle === 0 ? '0°' : `${angle > 0 ? '+' : ''}${angle}°`}`);
    p$('#fx-icon-grid .fx-icon-opt').each(function () { p$(this).toggleClass('is-selected', p$(this).attr('data-icon-id') === item.id); });
  }
}

export function syncFloatingBallElevation(elevated) {
  if (!uiState.floatingBall) return;
  const isElevated = Boolean(elevated);
  uiState.floatingBall.toggleClass('fx-ball-elevated', isElevated).css('z-index', isElevated ? 10020 : 9999);
}

function syncBadgeEl($el, total, label) {
  if (!$el?.length) return;
  if (total > 0) $el.text(label).show();
  else $el.hide();
}

export function updateFloatingBallBadge() {
  const p$ = getJQ();
  try {
    let total = 0;
    Object.values(getUnreadCounts()).forEach((n) => { if (typeof n === 'number' && n > 0) total += n; });
    const label = total > 99 ? '99+' : String(total);
    if (uiState.floatingBall) syncBadgeEl(uiState.floatingBall.find('.fx-ball-badge'), total, label);
    if (p$) syncBadgeEl(p$('#fx-tab-unread-badge'), total, label);
  } catch { /* ignore */ }
}

function fxBallViewport() {
  const hw = getHostWin();
  try {
    const vv = hw.visualViewport;
    if (vv?.width && vv.height) return {
      w: Math.round(vv.width), h: Math.round(vv.height),
      x: Math.round(vv.offsetLeft || 0), y: Math.round(vv.offsetTop || 0),
    };
  } catch { /* ignore */ }
  return { w: hw.innerWidth || 800, h: hw.innerHeight || 600, x: 0, y: 0 };
}

export function fxClampBall() {
  const $ball = uiState.floatingBall;
  const ballEl = $ball?.[0];
  if (!ballEl) return;
  const vp = fxBallViewport();
  const sz = ballEl.offsetWidth || getFloatingBallSize();
  const l = parseFloat(ballEl.style.left || $ball.css('left')) || 0;
  const t = parseFloat(ballEl.style.top || $ball.css('top')) || 0;
  const { left, top } = ballAnchor || { left: l, top: t };
  const nl = Math.round(Math.max(vp.x, Math.min(left, vp.x + vp.w - sz)));
  const nt = Math.round(Math.max(vp.y, Math.min(top, vp.y + vp.h - sz)));
  ballAnchor = nl === left && nt === top ? null : { left, top };
  if (nl !== Math.round(l) || nt !== Math.round(t)) {
    ballEl.style.left = nl + 'px';
    ballEl.style.top = nt + 'px';
  }
  placeBallNotifyBubble({ left: nl, top: nt, size: sz, vp });
}

function fxLoadPanelPos() {
  try {
    const p = apiGetVariables({ type: 'global' })?.fx_panel_position;
    if (p && Number.isFinite(p.left) && Number.isFinite(p.top)) {
      return (uiState.panelCustomPos = { left: Math.round(p.left), top: Math.round(p.top) });
    }
  } catch { /* ignore */ }
  return (uiState.panelCustomPos = null);
}

function fxSavePanelPos(pos) {
  uiState.panelCustomPos = pos ? { left: Math.round(pos.left), top: Math.round(pos.top) } : null;
  apiInsertOrAssignVariables({ fx_panel_position: uiState.panelCustomPos }, { type: 'global' }).catch(() => {});
}

function fxGetPanelSize($panel) {
  const vp = fxBallViewport();
  const vhPct = Math.max(55, Math.min(100, getFxGlobalConfig().panel_height_vh || 90)) / 100;
  const vis = $panel?.is(':visible');
  return {
    w: vis && $panel.outerWidth() > 0 ? Math.round($panel.outerWidth()) : Math.min(400, Math.round(vp.w * 0.95)),
    h: vis && $panel.outerHeight() > 0 ? Math.round($panel.outerHeight()) : Math.round(vp.h * vhPct),
    vp,
  };
}

function fxGetDefaultPanelPos($panel) {
  const { w, h, vp } = fxGetPanelSize($panel);
  return { left: vp.x + Math.max(0, Math.round((vp.w - w) / 2)), top: vp.y + Math.max(0, Math.round((vp.h - h) / 2)) };
}

function fxClampPanelPos(left, top, $panel) {
  const { w, h, vp } = fxGetPanelSize($panel);
  const keepX = Math.min(80, Math.max(48, Math.round(w * 0.25)));
  return {
    left: Math.round(Math.max(vp.x - (w - keepX), Math.min(left, vp.x + vp.w - keepX))),
    top: Math.round(Math.max(vp.y, Math.min(top, vp.y + Math.max(0, vp.h - h)))),
  };
}

function applyPanelPosCss($panel, pos) {
  $panel.css({ left: `${pos.left}px`, top: `${pos.top}px`, right: 'auto', margin: '0' });
}

export function fxSyncResetPill(forceHide, overrideFloat) {
  const p$ = getJQ();
  const $pill = p$ ? p$('#fx-panel-reset-pill') : null;
  if (!$pill?.length) return;
  const $panel = p$('#fx-main-panel');
  const isFloatMode = typeof overrideFloat === 'boolean' ? overrideFloat : Boolean(getFxGlobalConfig().hide_backdrop);
  if (!forceHide && !isFloatMode && uiState.panelCustomPos && $panel.length && $panel.is(':visible')) {
    $pill.addClass('fx-reset-show');
    const vp = fxBallViewport();
    const vv = getHostWin()?.visualViewport;
    const [offX, offY] = [Math.round(vv?.offsetLeft || 0), Math.round(vv?.offsetTop || 0)];
    const [pw, ph] = [Math.round($pill.outerWidth()) || 120, Math.round($pill.outerHeight()) || 30];
    $pill.css({ left: `${Math.max(8, Math.round(offX + (vp.w - pw) / 2))}px`, top: `${Math.max(8, Math.round(offY + vp.h - ph - 16))}px`, right: 'auto', bottom: 'auto' });
  } else $pill.removeClass('fx-reset-show');
}

export function fxApplyPanelPosition(opt) {
  const p$ = getJQ();
  const $panel = p$ ? p$('#fx-main-panel') : null;
  if (!$panel?.length) return;
  // dvh 在软键盘弹出时可能仍等于布局视口。为面板边框预留空间。
  $panel[0].style.maxHeight = Math.max(1, fxBallViewport().h - 2) + 'px';
  if (opt?.reload) fxLoadPanelPos();
  let target;
  if (uiState.panelCustomPos) {
    target = fxClampPanelPos(uiState.panelCustomPos.left, uiState.panelCustomPos.top, $panel);
  } else target = fxGetDefaultPanelPos($panel);
  applyPanelPosCss($panel, target);
  fxSyncResetPill(false, typeof opt?.hideBackdrop === 'boolean' ? opt.hideBackdrop : undefined);
}

export function fxResetPanelPosition(animate) {
  const p$ = getJQ();
  fxSavePanelPos(null);
  const $panel = p$ ? p$('#fx-main-panel') : null;
  if (!$panel?.length) return;
  const def = fxGetDefaultPanelPos($panel);
  if (snapTimer) { clearTimeout(snapTimer); snapTimer = null; }
  if (animate && $panel.is(':visible')) {
    $panel.addClass('fx-panel-snapping');
    applyPanelPosCss($panel, def);
    snapTimer = setTimeout(() => { snapTimer = null; $panel.removeClass('fx-panel-snapping'); }, 240);
  } else applyPanelPosCss($panel, def);
  fxSyncResetPill(true);
}

function attachPointerTranslateDrag({ disposables, handleEl, targetEl, canStart, getStartState, onStartDrag, onFrameMove, onDrop, onTap }) {
  const { raf, caf } = rafFns();
  let [activePointerId, dragState, rafId] = [null, null, 0];
  const cancelRaf = () => { if (rafId) { try { caf(rafId); } catch { /* ignore */ } rafId = 0; } };

  disposables.listen(handleEl, 'pointerdown', (ev) => {
    if ((ev.pointerType === 'mouse' && ev.button !== 0) || activePointerId !== null || (canStart && !canStart(ev))) return;
    activePointerId = ev.pointerId;
    try { handleEl.setPointerCapture?.(ev.pointerId); } catch { /* ignore */ }
    const init = getStartState(ev);
    dragState = { ...init, startX: ev.clientX, startY: ev.clientY, moved: false, curLeft: init.originLeft, curTop: init.originTop };
  });

  disposables.listen(handleEl, 'pointermove', (ev) => {
    if (!dragState || ev.pointerId !== activePointerId) return;
    const [dx, dy] = [ev.clientX - dragState.startX, ev.clientY - dragState.startY];
    if (!dragState.moved) {
      if (Math.abs(dx) <= 4 && Math.abs(dy) <= 4) return;
      dragState.moved = true;
      targetEl.style.willChange = 'transform';
      onStartDrag?.(dragState);
    }
    dragState.curLeft = Math.round(Math.max(dragState.minLeft, Math.min(dragState.originLeft + dx, dragState.maxLeft)));
    dragState.curTop = Math.round(Math.max(dragState.minTop, Math.min(dragState.originTop + dy, dragState.maxTop)));
    if (!rafId) {
      rafId = raf(() => {
        rafId = 0;
        if (!dragState) return;
        targetEl.style.transform = `translate3d(${dragState.curLeft - dragState.originLeft}px, ${dragState.curTop - dragState.originTop}px, 0)`;
        onFrameMove?.(dragState);
      });
    }
  });

  const finishDrag = (ev) => {
    if (!dragState || ev.pointerId !== activePointerId) return;
    const st = dragState;
    dragState = null;
    activePointerId = null;
    cancelRaf();
    try { if (handleEl.hasPointerCapture?.(ev.pointerId)) handleEl.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
    targetEl.style.willChange = '';
    targetEl.style.transform = '';
    if (st.moved) onDrop(st, ev); else onTap?.(ev);
  };

  disposables.listen(handleEl, 'pointerup', finishDrag);
  disposables.listen(handleEl, 'pointercancel', finishDrag);
  disposables.add(() => { dragState = null; activePointerId = null; cancelRaf(); });
}

function bindPanelHeaderDrag($panel, disposables) {
  const [headerEl, panelEl] = [$panel.find('.fx-header')[0], $panel[0]];
  if (!headerEl || !panelEl) return;
  headerEl.style.touchAction = 'none';
  const isInteractive = (target) => Boolean(asElement(target)?.closest?.(INTERACTIVE_HDR_SEL));
  let lastTapTime = 0;

  attachPointerTranslateDrag({
    disposables, handleEl: headerEl, targetEl: panelEl,
    canStart: (ev) => !isInteractive(ev.target),
    getStartState: () => {
      const [rect, vp] = [panelEl.getBoundingClientRect(), fxBallViewport()];
      const panelW = Math.round(rect.width) || Math.min(400, Math.round(vp.w * 0.95));
      const keepX = Math.min(80, Math.max(48, Math.round(panelW * 0.25)));
      return {
        originLeft: Math.round(rect.left), originTop: Math.round(rect.top),
        minLeft: -(panelW - keepX), maxLeft: vp.w - keepX, minTop: 0, maxTop: Math.max(0, vp.h - 48),
      };
    },
    onStartDrag: () => { panelEl.classList.remove('fx-anim-up', 'fx-anim-down', 'fx-panel-snapping'); panelEl.classList.add('fx-panel-dragging'); },
    onDrop: (st) => {
      panelEl.classList.remove('fx-panel-dragging');
      applyPanelPosCss($panel, { left: st.curLeft, top: st.curTop });
      fxSavePanelPos({ left: st.curLeft, top: st.curTop });
      fxSyncResetPill();
    },
    onTap: (ev) => {
      panelEl.classList.remove('fx-panel-dragging');
      if (ev.type !== 'pointerup' || ev.pointerType === 'mouse') return;
      const now = Date.now();
      if (now - lastTapTime < 320) { lastTapTime = 0; if (uiState.panelCustomPos) fxResetPanelPosition(true); } else lastTapTime = now;
    },
  });
  disposables.listen(headerEl, 'dblclick', (ev) => { if (!isInteractive(ev.target) && uiState.panelCustomPos) fxResetPanelPosition(true); });
}

function createFloatingBall(p$, openPanelFn, disposables) {
  ballAnchor = null;
  const initSize = getFloatingBallSize();
  const $ball = p$('<div>').attr('id', 'fx-floating-ball')
    .html('<div class="fx-ball-inner"><img class="fx-ball-icon-img" src="" alt="终端" decoding="async"></div><div class="ball-ring"></div><div class="fx-unread-badge fx-ball-badge" style="display:none;"></div>')
    .css({ position: 'fixed', zIndex: 9999, cursor: 'pointer', userSelect: 'none', touchAction: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' });
  const ballEl = $ball[0];
  ballEl.style.setProperty('--fx-ball-size', `${initSize}px`);

  const pos = (() => { try { return apiGetVariables({ type: 'global' })?.fx_ball_position; } catch { return null; } })();
  const vp = fxBallViewport();
  let savedLeft = Number.isFinite(Number(pos?.left)) ? Number(pos.left) : -1;
  let savedTop = Number.isFinite(Number(pos?.top)) ? Number(pos.top) : 100;
  if (savedLeft >= 0 && savedTop >= 0) ballAnchor = { left: savedLeft, top: savedTop };
  if (savedLeft < 0 || savedLeft > vp.w - initSize) savedLeft = Math.max(0, vp.w - initSize - 28);
  if (savedTop < 0 || savedTop > vp.h - initSize) savedTop = 100;
  $ball.css({ left: `${Math.round(savedLeft)}px`, top: `${Math.round(savedTop)}px` }).attr('data-theme', cgState.theme || 'light');

  let isDragging = false;
  attachPointerTranslateDrag({
    disposables, handleEl: ballEl, targetEl: ballEl,
    canStart: (ev) => !asElement(ev.target)?.closest?.('#fx-ball-notify'),
    getStartState: () => {
      const [curVp, sz] = [fxBallViewport(), ballEl.offsetWidth || getFloatingBallSize()];
      return {
        originLeft: Math.round(parseFloat(ballEl.style.left || $ball.css('left')) || 0),
        originTop: Math.round(parseFloat(ballEl.style.top || $ball.css('top')) || 0),
        sz, vp: curVp, minLeft: 0, maxLeft: Math.max(0, curVp.w - sz), minTop: 0, maxTop: Math.max(0, curVp.h - sz),
      };
    },
    onStartDrag: () => { isDragging = true; },
    onFrameMove: (st) => placeBallNotifyBubble({ left: st.curLeft, top: st.curTop, size: st.sz, vp: st.vp }),
    onDrop: (st) => {
      ballAnchor = null;
      ballEl.style.left = `${st.curLeft}px`;
      ballEl.style.top = `${st.curTop}px`;
      apiInsertOrAssignVariables({ fx_ball_position: { top: st.curTop, left: st.curLeft } }, { type: 'global' }).catch(() => {});
      placeBallNotifyBubble({ left: st.curLeft, top: st.curTop, size: st.sz, vp: st.vp, force: true });
      if (ballDragTimer) clearTimeout(ballDragTimer);
      ballDragTimer = setTimeout(() => { ballDragTimer = null; isDragging = false; }, 100);
    },
    onTap: () => { isDragging = false; },
  });

  disposables.listen(ballEl, 'click', () => {
    if (isDragging || (uiState.activeOverlayView === 'set-general' && p$('#fx-main-panel').is(':visible'))) return;
    dismissBallNotify();
    openPanelFn({ tab: uiState.activeRootTab || 'feixun' });
  });
  p$('body').append($ball);
  uiState.floatingBall = $ball;
  fxClampBall();
}

export function initPanelDragAndFloatingBall(disposables, openPanelFn) {
  const [p$, hw, doc] = [getJQ(), getHostWin(), getHostDoc()];
  if (!p$ || !doc || !disposables) return;
  const $panel = p$('#fx-main-panel');
  bindPanelHeaderDrag($panel, disposables);
  if (!uiState.floatingBall) createFloatingBall(p$, openPanelFn, disposables);

  let resizeTimer = null;
  const handleResize = () => {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      fxClampBall();
      if ($panel.length && $panel.is(':visible')) fxApplyPanelPosition();
    }, 120);
  };
  disposables.listen(hw, 'resize', handleResize, { passive: true });
  if (hw.visualViewport) {
    disposables.listen(hw.visualViewport, 'resize', handleResize, { passive: true });
    disposables.listen(hw.visualViewport, 'scroll', handleResize, { passive: true });
  }
  disposables.listen(hw, 'pageshow', handleResize);
  disposables.add(() => {
    [snapTimer, ballDragTimer, resizeTimer].forEach((t) => { if (t) clearTimeout(t); });
    snapTimer = ballDragTimer = resizeTimer = null;
  });
}
