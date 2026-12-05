/**
 * @file shell-drag-ball.js
 * @description 终端可拖拽悬浮球、未读红点徽章同步、面板像素级拖动记忆与底部独立复位胶囊
 */

import {
  getHostWin,
  getHostDoc,
  getJQ,
  apiGetVariables,
  apiInsertOrAssignVariables,
} from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { getFxGlobalConfig, getUnreadCounts } from '../core/storage-config.js';
import { cgState } from '../core/cg-store.js';
import { resolveTerminalIconItem } from '../data/terminal-icons.js';
import {
  fxResolveEmojiRenderSrc,
  fxEmojiImgLoadHandler,
  fxEmojiImgErrorHandler,
} from '../core/emoji-loader.js';
import { placeBallNotifyBubble, dismissBallNotify } from './ball-notify-bubble.js';

function getFloatingBallSize(cfg) {
  const raw = typeof cfg?.terminal_ball_size === 'number' ? cfg.terminal_ball_size : getFxGlobalConfig().terminal_ball_size;
  return Math.max(30, Math.min(100, Math.round(Number(raw) || 52)));
}

export function fxApplyTerminalIcon(override) {
  const p$ = getJQ();
  const cfg = getFxGlobalConfig();
  const iconId = override?.terminal_icon ?? cfg.terminal_icon;
  const rawAngle =
    typeof override?.terminal_icon_angle === 'number'
      ? override.terminal_icon_angle
      : cfg.terminal_icon_angle;
  const angle = Math.max(-180, Math.min(180, Math.round(Number(rawAngle) || 0)));
  const ballSize = getFloatingBallSize({
    terminal_ball_size:
      typeof override?.terminal_ball_size === 'number'
        ? override.terminal_ball_size
        : cfg.terminal_ball_size,
  });
  const noBg =
    typeof override?.terminal_ball_no_bg === 'boolean'
      ? override.terminal_ball_no_bg
      : Boolean(cfg.terminal_ball_no_bg);
  const item = resolveTerminalIconItem(iconId);
  const resolvedSrc = fxResolveEmojiRenderSrc(item.url);

  const syncImgEl = (imgEl) => {
    if (!imgEl) return;
    if (!imgEl.dataset.fxIconBound) {
      imgEl.dataset.fxIconBound = '1';
      imgEl.addEventListener('load', () => fxEmojiImgLoadHandler(imgEl));
      imgEl.addEventListener('error', () => fxEmojiImgErrorHandler(imgEl));
    }
    if (imgEl.dataset.origSrc !== item.url) {
      imgEl.dataset.fxRetry = '0';
      imgEl.dataset.fxBroken = '0';
      imgEl.dataset.origSrc = item.url;
      imgEl.src = resolvedSrc;
    } else if (resolvedSrc && resolvedSrc !== item.url && imgEl.src !== resolvedSrc) {
      imgEl.src = resolvedSrc;
    }
    imgEl.alt = item.name;
  };

  if (uiState.floatingBall) {
    const ballEl = uiState.floatingBall[0];
    if (ballEl) {
      ballEl.style.setProperty('--fx-ball-size', `${ballSize}px`);
    }
    uiState.floatingBall.toggleClass('fx-ball-no-bg', noBg);
    const $inner = uiState.floatingBall.find('.fx-ball-inner');
    if ($inner.length) {
      $inner[0].style.setProperty('--fx-ball-angle', `${angle}deg`);
      syncImgEl($inner.find('.fx-ball-icon-img')[0]);
    }
    fxClampBall();
  }

  if (p$) {
    const $prevBall = p$('.fx-icon-preview-ball');
    if ($prevBall.length) {
      $prevBall[0].style.setProperty('--fx-ball-angle', `${angle}deg`);
      $prevBall.toggleClass('fx-ball-no-bg', noBg);
      syncImgEl(p$('#fx-icon-preview-img')[0]);
    }
    p$('#fx-icon-preview-name').text(item.name);
    const angleText = angle === 0 ? '0°' : `${angle > 0 ? '+' : ''}${angle}°`;
    p$('#fx-icon-preview-angle').text(
      `${noBg ? '无背景 · ' : ''}${ballSize}px · ${angleText}`
    );
    p$('#fx-icon-grid .fx-icon-opt').each(function () {
      p$(this).toggleClass('is-selected', p$(this).attr('data-icon-id') === item.id);
    });
  }
}

export function syncFloatingBallElevation(elevated) {
  if (!uiState.floatingBall) return;
  const isElevated = Boolean(elevated);
  uiState.floatingBall.toggleClass('fx-ball-elevated', isElevated);
  uiState.floatingBall.css('z-index', isElevated ? 10020 : 9999);
}

export function updateFloatingBallBadge() {
  const p$ = getJQ();
  try {
    const unreads = getUnreadCounts();
    let total = 0;
    Object.values(unreads).forEach((n) => {
      if (typeof n === 'number' && n > 0) total += n;
    });
    const label = total > 99 ? '99+' : String(total);
    if (uiState.floatingBall) {
      const $b = uiState.floatingBall.find('.fx-ball-badge');
      if (total > 0) $b.text(label).show();
      else $b.hide();
    }
    if (p$) {
      const $tabBadge = p$('#fx-tab-unread-badge');
      if ($tabBadge.length) {
        if (total > 0) $tabBadge.text(label).show();
        else $tabBadge.hide();
      }
    }
  } catch { /* ignore */ }
}

function fxBallViewport() {
  const hw = getHostWin();
  try {
    const vv = hw.visualViewport;
    if (vv && vv.width) return { w: Math.round(vv.width), h: Math.round(vv.height) };
  } catch { /* ignore */ }
  return { w: hw.innerWidth || 800, h: hw.innerHeight || 600 };
}

export function fxClampBall(opt) {
  if (!uiState.floatingBall) return;
  const vp = fxBallViewport();
  const sz = uiState.floatingBall[0]?.offsetWidth || getFloatingBallSize();
  const maxX = Math.max(0, vp.w - sz);
  const maxY = Math.max(0, vp.h - sz);
  const l = parseFloat(uiState.floatingBall.css('left')) || 0;
  const t = parseFloat(uiState.floatingBall.css('top')) || 0;
  const nl = Math.max(0, Math.min(l, maxX));
  const nt = Math.max(0, Math.min(t, maxY));
  if (Math.round(nl) === Math.round(l) && Math.round(nt) === Math.round(t)) { placeBallNotifyBubble(); return; }
  uiState.floatingBall.css({ left: `${Math.round(nl)}px`, top: `${Math.round(nt)}px` });
  placeBallNotifyBubble();
  if (opt && opt.save) {
    apiInsertOrAssignVariables({ fx_ball_position: { top: Math.round(nt), left: Math.round(nl) } }, { type: 'global' }).catch(() => {});
  }
}

function fxLoadPanelPos() {
  try {
    const p = apiGetVariables({ type: 'global' })?.fx_panel_position;
    if (p && typeof p.left === 'number' && typeof p.top === 'number' && !Number.isNaN(p.left) && !Number.isNaN(p.top)) {
      uiState.panelCustomPos = { left: Math.round(p.left), top: Math.round(p.top) };
      return uiState.panelCustomPos;
    }
  } catch { /* ignore */ }
  uiState.panelCustomPos = null;
  return null;
}

function fxSavePanelPos(pos) {
  uiState.panelCustomPos = pos ? { left: Math.round(pos.left), top: Math.round(pos.top) } : null;
  apiInsertOrAssignVariables({ fx_panel_position: uiState.panelCustomPos }, { type: 'global' }).catch(() => {});
}

function fxGetPanelSize($panel) {
  const vp = fxBallViewport();
  const vhPct = Math.max(55, Math.min(100, getFxGlobalConfig().panel_height_vh || 90)) / 100;
  const w = $panel && $panel.is(':visible') && $panel.outerWidth() > 0 ? Math.round($panel.outerWidth()) : Math.min(400, Math.round(vp.w * 0.95));
  const h = $panel && $panel.is(':visible') && $panel.outerHeight() > 0 ? Math.round($panel.outerHeight()) : Math.round(vp.h * vhPct);
  return { w, h, vp };
}

function fxGetDefaultPanelPos($panel) {
  const { w, h, vp } = fxGetPanelSize($panel);
  const left = Math.max(0, Math.round((vp.w - w) / 2));
  const top = Math.max(0, Math.min(Math.max(0, vp.h - 48), Math.round((vp.h - h) / 2)));
  return { left, top };
}

function fxClampPanelPos(left, top, $panel) {
  const { w, vp } = fxGetPanelSize($panel);
  const keepVisibleX = Math.min(80, Math.max(48, Math.round(w * 0.25)));
  return {
    left: Math.round(Math.max(-(w - keepVisibleX), Math.min(left, vp.w - keepVisibleX))),
    top: Math.round(Math.max(0, Math.min(top, Math.max(0, vp.h - 48)))),
  };
}

export function fxSyncResetPill(forceHide, overrideFloat) {
  const p$ = getJQ();
  if (!p$) return;
  const $pill = p$('#fx-panel-reset-pill');
  if (!$pill.length) return;
  const $panel = p$('#fx-main-panel');
  const isFloatMode = typeof overrideFloat === 'boolean' ? overrideFloat : Boolean(getFxGlobalConfig().hide_backdrop);
  if (!forceHide && !isFloatMode && uiState.panelCustomPos && $panel.length && $panel.is(':visible')) {
    $pill.addClass('fx-reset-show');
    const vp = fxBallViewport();
    const hw = getHostWin();
    let offX = 0;
    let offY = 0;
    try {
      const vv = hw.visualViewport;
      if (vv) { offX = Math.round(vv.offsetLeft || 0); offY = Math.round(vv.offsetTop || 0); }
    } catch { /* ignore */ }
    const pw = Math.round($pill.outerWidth()) || 120;
    const ph = Math.round($pill.outerHeight()) || 30;
    $pill.css({
      left: `${Math.max(8, Math.round(offX + (vp.w - pw) / 2))}px`,
      top: `${Math.max(8, Math.round(offY + vp.h - ph - 16))}px`,
      right: 'auto',
      bottom: 'auto',
    });
  } else {
    $pill.removeClass('fx-reset-show');
  }
}

export function fxApplyPanelPosition(opt) {
  const p$ = getJQ();
  if (!p$) return;
  const $panel = p$('#fx-main-panel');
  if (!$panel.length) return;
  if (opt && opt.reload) fxLoadPanelPos();
  let target;
  if (uiState.panelCustomPos) {
    target = fxClampPanelPos(uiState.panelCustomPos.left, uiState.panelCustomPos.top, $panel);
    if (target.left !== uiState.panelCustomPos.left || target.top !== uiState.panelCustomPos.top) fxSavePanelPos(target);
  } else {
    target = fxGetDefaultPanelPos($panel);
  }
  $panel.css({ left: `${target.left}px`, top: `${target.top}px`, right: 'auto', margin: '0' });
  fxSyncResetPill(false, typeof opt?.hideBackdrop === 'boolean' ? opt.hideBackdrop : undefined);
}

export function fxResetPanelPosition(animate) {
  const p$ = getJQ();
  fxSavePanelPos(null);
  if (!p$) return;
  const $panel = p$('#fx-main-panel');
  if (!$panel.length) return;
  const def = fxGetDefaultPanelPos($panel);
  if (animate && $panel.is(':visible')) {
    $panel.addClass('fx-panel-snapping');
    $panel.css({ left: `${def.left}px`, top: `${def.top}px`, right: 'auto', margin: '0' });
    setTimeout(() => $panel.removeClass('fx-panel-snapping'), 240);
  } else {
    $panel.css({ left: `${def.left}px`, top: `${def.top}px`, right: 'auto', margin: '0' });
  }
  fxSyncResetPill(true);
}

export function initPanelDragAndFloatingBall(disposables, openPanelFn) {
  const p$ = getJQ();
  const hw = getHostWin();
  const doc = getHostDoc();
  if (!p$ || !doc) return;

  const $panel = p$('#fx-main-panel');
  const $header = $panel.find('.fx-header');
  const isInteractive = (target) =>
    Boolean(target && p$(target).closest('button, input, label, a, select, textarea, #fx-header-time, .fx-hdr-popover, .fx-close-btn, .fx-back-btn, .fx-control-group, .fx-toggle, .fx-slider').length);
  let lastTapTime = 0;

  $header.on('mousedown.fxPanelDrag touchstart.fxPanelDrag', (ev) => {
    if (isInteractive(ev.target)) return;
    const isTouch = ev.type === 'touchstart';
    if (!isTouch && ev.button !== 0) return;
    const pt = isTouch ? ev.originalEvent?.touches?.[0] : ev;
    if (!pt) return;
    const rect = $panel[0].getBoundingClientRect();
    const originLeft = Math.round(rect.left);
    const originTop = Math.round(rect.top);
    const startX = pt.clientX;
    const startY = pt.clientY;
    let moved = false;
    let curLeft = originLeft;
    let curTop = originTop;

    const handleMove = (mev) => {
      const mpt = mev.type === 'touchmove' ? mev.originalEvent?.touches?.[0] : mev;
      if (!mpt) return;
      const dx = mpt.clientX - startX;
      const dy = mpt.clientY - startY;
      if (!moved && (Math.abs(dx) > 4 || Math.abs(dy) > 4)) {
        moved = true;
        $panel.removeClass('fx-anim-up fx-anim-down fx-panel-snapping').addClass('fx-panel-dragging');
      }
      if (!moved) return;
      if (mev.cancelable) mev.preventDefault();
      const clamped = fxClampPanelPos(originLeft + dx, originTop + dy, $panel);
      curLeft = clamped.left;
      curTop = clamped.top;
      $panel.css({ left: `${curLeft}px`, top: `${curTop}px`, right: 'auto', margin: '0' });
    };
    const handleEnd = () => {
      p$(doc).off('.fxPanelDragMove');
      $panel.removeClass('fx-panel-dragging');
      if (moved) {
        fxSavePanelPos({ left: curLeft, top: curTop });
        fxSyncResetPill();
      } else if (isTouch) {
        const now = Date.now();
        if (now - lastTapTime < 320) {
          lastTapTime = 0;
          if (uiState.panelCustomPos) fxResetPanelPosition(true);
        } else lastTapTime = now;
      }
    };
    p$(doc)
      .on('mousemove.fxPanelDragMove touchmove.fxPanelDragMove', handleMove)
      .on('mouseup.fxPanelDragMove touchend.fxPanelDragMove touchcancel.fxPanelDragMove', handleEnd);
  }).on('dblclick.fxPanelDrag', (ev) => {
    if (!isInteractive(ev.target) && uiState.panelCustomPos) fxResetPanelPosition(true);
  });

  if (!uiState.floatingBall) {
    const initSize = getFloatingBallSize();
    const $ball = p$('<div>')
      .attr('id', 'fx-floating-ball')
      .html(`
        <div class="fx-ball-inner"><img class="fx-ball-icon-img" src="" alt="终端"></div>
        <div class="ball-ring"></div>
        <div class="fx-unread-badge fx-ball-badge" style="display:none;"></div>
      `)
      .css({
        position: 'fixed',
        zIndex: 9999,
        cursor: 'pointer',
        userSelect: 'none',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
      });
    $ball[0].style.setProperty('--fx-ball-size', `${initSize}px`);
    let savedLeft = -1;
    let savedTop = 100;
    try {
      const pos = apiGetVariables({ type: 'global' })?.fx_ball_position;
      if (pos && typeof pos === 'object') {
        const lx = Number(pos.left);
        const ty = Number(pos.top);
        if (Number.isFinite(lx)) savedLeft = lx;
        if (Number.isFinite(ty)) savedTop = ty;
      }
    } catch { /* ignore */ }
    const vp = fxBallViewport();
    if (savedLeft === -1 || savedLeft < 0 || savedLeft > vp.w - initSize) savedLeft = Math.max(0, vp.w - initSize - 28);
    if (savedTop < 0 || savedTop > vp.h - initSize) savedTop = 100;
    $ball.css({ left: `${Math.round(savedLeft)}px`, top: `${Math.round(savedTop)}px` }).attr('data-theme', cgState.theme || 'light');

    let isDragging = false;
    let startPos = { x: 0, y: 0 };
    if (typeof $ball.draggable === 'function') {
      $ball.draggable({
        cursor: 'move',
        distance: 3,
        start(_e, ui) { isDragging = false; startPos = { x: ui.position.left, y: ui.position.top }; },
        drag(_e, ui) {
          if (Math.abs(ui.position.left - startPos.x) > 5 || Math.abs(ui.position.top - startPos.y) > 5) isDragging = true;
          const sz = $ball[0]?.offsetWidth || getFloatingBallSize();
          ui.position.left = Math.max(0, Math.min(ui.position.left, hw.innerWidth - sz));
          ui.position.top = Math.max(0, Math.min(ui.position.top, hw.innerHeight - sz));
          placeBallNotifyBubble();
        },
        stop(_e, ui) {
          if (isDragging) apiInsertOrAssignVariables({ fx_ball_position: { top: ui.position.top, left: ui.position.left } }, { type: 'global' }).catch(() => {});
          placeBallNotifyBubble();
          setTimeout(() => { isDragging = false; }, 100);
        },
      });
    }
    $ball.on('click', () => {
      if (isDragging) return;
      if (uiState.activeOverlayView === 'set-general' && p$('#fx-main-panel').is(':visible')) return;
      dismissBallNotify();
      openPanelFn({ tab: uiState.activeRootTab || 'feixun' });
    });
    p$('body').append($ball);
    uiState.floatingBall = $ball;
  }

  const handleResize = () => {
    fxClampBall({ save: true });
    if ($panel.length && $panel.is(':visible')) fxApplyPanelPosition();
  };
  disposables.listen(hw, 'resize', handleResize);
  if (hw.visualViewport) disposables.listen(hw.visualViewport, 'resize', handleResize);
  disposables.add(() => p$(doc).off('.fxPanelDragMove .fxPanelDrag'));
}
