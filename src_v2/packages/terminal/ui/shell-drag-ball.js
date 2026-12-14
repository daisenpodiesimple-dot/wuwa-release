/**
 * @file shell-drag-ball.js
 * @description 终端可拖拽悬浮球、未读红点徽章同步、面板像素级拖动记忆与手机整屏适配
 */

import { asElement } from '../../../shared/utils/dom.js';
import { readStorageJson, writeStorageJson } from '../../../shared/bridge/host.js';
import { getHostWin, getHostDoc, getJQ, isPhoneViewport, apiGetVariables, apiInsertOrAssignVariables } from '../core/host-env.js';
import { fxBallViewport, fxClampPanelPos, fxGetDefaultPanelPos, panelBounds, resizeChatWindow, syncDesktopWidth } from './shell/panel-geometry.js';
import { attachPointerTranslateDrag } from './kit/gestures.js';
import { fitPhonePanel, releasePhoneScreen } from './shell/phone-screen.js';
import { uiState, uiHooks } from '../core/state.js';
import { getFxGlobalConfig, getUnreadCounts } from '../core/storage-config.js';
import { cgState } from '../core/cg-store.js';
import { resolveTerminalIconItem } from '../data/terminal-icons.js';
import { fxResolveEmojiRenderSrc, fxEmojiImgLoadHandler, fxEmojiImgErrorHandler } from '../core/emoji-loader.js';
import { placeBallNotifyBubble, dismissBallNotify } from './ball-notify-bubble.js';

const INTERACTIVE_HDR_SEL =
  'button, input, label, a, select, textarea, #fx-header-time, .fx-hdr-popover, .fx-hdr-icon-btn, .fx-close-btn, .fx-back-btn, .fx-control-group, .fx-toggle, .fx-slider, [data-no-drag]';

let snapTimer = null;
let ballDragTimer = null;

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
    if (uiState.activeRootTab === 'home') uiHooks.updateHomeMessages?.();
    else if (p$?.('#fx-main-panel.fx-split.fx-in-chat').length) uiHooks.buildContactList?.();
  } catch { /* ignore */ }
}

export function fxClampBall(opt) {
  const $ball = uiState.floatingBall;
  const ballEl = $ball?.[0];
  if (!ballEl) return;
  const vp = fxBallViewport();
  const sz = ballEl.offsetWidth || getFloatingBallSize();
  const l = parseFloat(ballEl.style.left || $ball.css('left')) || 0;
  const t = parseFloat(ballEl.style.top || $ball.css('top')) || 0;
  const nl = Math.round(Math.max(0, Math.min(l, Math.max(0, vp.w - sz))));
  const nt = Math.round(Math.max(0, Math.min(t, Math.max(0, vp.h - sz))));
  if (nl !== Math.round(l) || nt !== Math.round(t)) {
    ballEl.style.left = `${nl}px`;
    ballEl.style.top = `${nt}px`;
    if (opt?.save) apiInsertOrAssignVariables({ fx_ball_position: { top: nt, left: nl } }, { type: 'global' }).catch(() => {});
  }
  placeBallNotifyBubble({ left: nl, top: nt, size: sz, vp });
}

// 桌面坐标跟随此浏览器，避免手机和不同分辨率的电脑互相覆盖。
const DESKTOP_POSITION = 'wuwa.feixun.desktop-position.v1';

function fxLoadPanelPos() {
  try {
    const p = readStorageJson(DESKTOP_POSITION, null);
    if (p && Number.isFinite(p.left) && Number.isFinite(p.top)) {
      return (uiState.panelCustomPos = { left: Math.round(p.left), top: Math.round(p.top) });
    }
  } catch { /* ignore */ }
  return (uiState.panelCustomPos = null);
}

function fxSavePanelPos(pos) {
  uiState.panelCustomPos = pos ? { left: Math.round(pos.left), top: Math.round(pos.top) } : null;
  writeStorageJson(DESKTOP_POSITION, uiState.panelCustomPos);
}

function applyPanelPosCss($panel, pos) {
  $panel.css({ left: `${pos.left}px`, top: `${pos.top}px`, right: 'auto', margin: '0' });
}

export function fxApplyPanelPosition(opt) {
  const p$ = getJQ();
  const $panel = p$ ? p$('#fx-main-panel') : null;
  if (!$panel?.length) return;
  if (isPhoneViewport()) {
    if ($panel.is(':visible')) fitPhonePanel($panel[0], opt?.opening);
    return;
  }
  releasePhoneScreen();
  syncDesktopWidth($panel[0]);
  if (opt?.reload) fxLoadPanelPos();
  let target;
  if (uiState.panelCustomPos) {
    target = fxClampPanelPos(uiState.panelCustomPos.left, uiState.panelCustomPos.top, $panel);
  } else target = fxGetDefaultPanelPos($panel);
  const x = $panel[0].dataset?.chatLeft;
  if (x != null && $panel.hasClass('fx-split')) target = fxClampPanelPos(+x, target.top, $panel);
  applyPanelPosCss($panel, target);
}

export function fxResetPanelPosition(animate) {
  const p$ = getJQ();
  if (isPhoneViewport()) return;
  fxSavePanelPos(null);
  const $panel = p$ ? p$('#fx-main-panel') : null;
  if (!$panel?.length) return;
  if ($panel.hasClass('fx-split')) delete $panel[0].dataset.chatLeft;
  const def = fxGetDefaultPanelPos($panel);
  if (snapTimer) { clearTimeout(snapTimer); snapTimer = null; }
  if (animate && $panel.is(':visible')) {
    $panel.addClass('fx-panel-snapping');
    applyPanelPosCss($panel, def);
    snapTimer = setTimeout(() => { snapTimer = null; $panel.removeClass('fx-panel-snapping'); }, 240);
  } else applyPanelPosCss($panel, def);
}

function bindWindowEdges(panel, store) {
  for (const edge of panel?.querySelectorAll?.('.fx-resize-edge') || []) {
    const left = edge.dataset.edge === 'left';
    let rect, start, viewport;
    store.listen(edge, 'pointerdown', e => {
      if (isPhoneViewport() || e.button || !e.isPrimary) return;
      rect = panel.getBoundingClientRect();
      start = e.clientX;
      viewport = fxBallViewport().w;
      edge.setPointerCapture(e.pointerId);
    });
    store.listen(edge, 'pointermove', e => {
      if (!edge.hasPointerCapture(e.pointerId) || !panel.classList.contains('fx-split')) return;
      const box = resizeChatWindow(rect, left, e.clientX - start, viewport);
      panel.style.setProperty('--fx-chat-width', box.width + 'px');
      panel.dataset.chatLeft = String(box.left);
      panel.style.left = box.left + 'px';
    });
    store.listen(edge, 'dblclick', () => {
      if (isPhoneViewport()) return;
      panel.style.removeProperty('--fx-chat-width');
      delete panel.dataset.chatLeft;
      fxApplyPanelPosition();
    });
  }
}

function bindPanelHeaderDrag($panel, disposables) {
  const [headerEl, panelEl] = [$panel.find('.fx-header')[0], $panel[0]];
  if (!headerEl || !panelEl) return;
  headerEl.style.touchAction = 'none';
  const isInteractive = (target) => Boolean(asElement(target)?.closest?.(INTERACTIVE_HDR_SEL));
  let lastTapTime = 0;

  attachPointerTranslateDrag({
    disposables, handleEl: headerEl, targetEl: panelEl,
    canStart: (ev) => !isPhoneViewport() && !isInteractive(ev.target),
    getStartState: () => {
      const rect = panelEl.getBoundingClientRect();
      return {
        originLeft: Math.round(rect.left), originTop: Math.round(rect.top),
        ...panelBounds($panel),
      };
    },
    onStartDrag: () => { panelEl.classList.remove('fx-anim-up', 'fx-anim-down', 'fx-panel-snapping'); panelEl.classList.add('fx-panel-dragging'); },
    onDrop: (st) => {
      panelEl.classList.remove('fx-panel-dragging');
      delete panelEl.dataset.chatLeft;
      applyPanelPosCss($panel, { left: st.curLeft, top: st.curTop });
      fxSavePanelPos({ left: st.curLeft, top: st.curTop });
    },
    onTap: (ev) => {
      panelEl.classList.remove('fx-panel-dragging');
      if (ev.type !== 'pointerup' || ev.pointerType === 'mouse') return;
      const now = Date.now();
      if (now - lastTapTime < 320) { lastTapTime = 0; if (uiState.panelCustomPos) fxResetPanelPosition(true); } else lastTapTime = now;
    },
  });
  disposables.listen(headerEl, 'dblclick', (ev) => { if (!isPhoneViewport() && !isInteractive(ev.target) && uiState.panelCustomPos) fxResetPanelPosition(true); });
}

function createFloatingBall(p$, openPanelFn, disposables) {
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
    openPanelFn();
  });
  p$('body').append($ball);
  uiState.floatingBall = $ball;
}

export function initPanelDragAndFloatingBall(disposables, openPanelFn) {
  const [p$, hw, doc] = [getJQ(), getHostWin(), getHostDoc()];
  if (!p$ || !doc || !disposables) return;
  const $panel = p$('#fx-main-panel');
  bindPanelHeaderDrag($panel, disposables);
  bindWindowEdges($panel[0], disposables);
  if (!uiState.floatingBall) createFloatingBall(p$, openPanelFn, disposables);

  let resizeTimer = null;
  const handleResize = () => {
    if (isPhoneViewport() && $panel.is(':visible')) {
      fitPhonePanel($panel[0]);
      return;
    }
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null;
      fxClampBall({ save: true });
      if ($panel.length && $panel.is(':visible')) fxApplyPanelPosition();
    }, 120);
  };
  const chat = doc.getElementById?.('sheld');
  if (chat && hw.ResizeObserver) {
    const observer = new hw.ResizeObserver(() => {
      if (!isPhoneViewport() && $panel.is(':visible')) fxApplyPanelPosition();
    });
    observer.observe(chat);
    disposables.add(() => observer.disconnect());
  }
  disposables.listen(hw, 'resize', handleResize, { passive: true });
  if (hw.visualViewport) {
    disposables.listen(hw.visualViewport, 'resize', handleResize, { passive: true });
    disposables.listen(hw.visualViewport, 'scroll', () => {
      if (isPhoneViewport() && $panel.is(':visible')) fitPhonePanel($panel[0]);
    }, { passive: true });
  }
  disposables.add(releasePhoneScreen);
  disposables.add(() => {
    [snapTimer, ballDragTimer, resizeTimer].forEach((t) => { if (t) clearTimeout(t); });
    snapTimer = ballDragTimer = resizeTimer = null;
  });
}
