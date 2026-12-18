/**
 * @file shell-drag-ball.js
 * @description 终端可拖拽悬浮球、未读红点徽章同步、面板像素级拖动记忆与手机整屏适配
 */

import { asElement } from '../../../shared/utils/dom.js';
import { readStorageJson, writeStorageJson } from '../../../shared/bridge/host.js';
import { getHostWin, getHostDoc, getJQ, isPhoneViewport, apiGetVariables, apiInsertOrAssignVariables } from '../core/host-env.js';
import { bindDesktopWindowResizeEdges, clampExpandedPanelPos, fxBallViewport, fxClampPanelPos, fxGetDefaultPanelPos, panelBounds, snapPanelDropPos, syncDesktopWidth } from './shell/panel-geometry.js';
import { attachPointerTranslateDrag } from './kit/gestures.js';
import { fitPhonePanel, releasePhoneScreen, syncScreenBallHidden } from './shell/phone-screen.js';
import { isPcCompactMode, isPcCompanionActive, isPcFloatMode } from './shell/pc-companion.js';
import { MOBILE_FLOAT_POS_KEY, isPhoneFloatMode, isPhoneMaskedFloat, syncMobileBackdropScrim } from './shell/mobile-window-mode.js';
import { DESKTOP_POSITION_KEY, FLOAT_POSITION_KEY, getPanelPosStorageKey, syncWindowSettingsVisibility } from './shell/window-pos-visibility.js';
import { toggleIosQuickControl } from './shell/ios-home.js';
import { bindMorphGuard, cancelPanelMorph, isPanelShown } from './shell/pc-window-morph.js';
import { uiState, uiHooks } from '../core/state.js';
import { getFxGlobalConfig, getUnreadCounts } from '../core/storage-config.js';
import { cgState } from '../core/cg-store.js';
import { resolveTerminalIconItem } from '../data/terminal-icons.js';
import { fxResolveEmojiRenderSrc, fxEmojiImgLoadHandler, fxEmojiImgErrorHandler } from '../core/emoji-loader.js';
import { placeBallNotifyBubble, dismissBallNotify } from './ball-notify-bubble.js';
import { clampBallElPosition, getSafeBallBounds, getSafeBallViewport, syncFloatingBallElevation } from './shell/ball-preview.js';

const INTERACTIVE_HDR_SEL =
  'button, input, label, a, select, textarea, #fx-header-time, .dynamic-island, .fx-hdr-popover, .fx-hdr-icon-btn, .fx-pc-win-btn, .fx-ios-control, .fx-close-btn, .fx-back-btn, .fx-control-group, .fx-toggle, .fx-slider, [data-no-drag]';
const FALLBACK_BALL_SVG =
  '<svg class="fx-ball-fallback-svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l2.2 6.2L20.5 12l-6.3 2.8L12 21l-2.2-6.2L3.5 12l6.3-2.8Z"/><circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/></svg>';

let snapTimer = null;
let ballDragTimer = null;
const getFloatingBallSize = (cfg) => Math.max(30, Math.min(100, Math.round(Number(typeof cfg?.terminal_ball_size === 'number' ? cfg.terminal_ball_size : getFxGlobalConfig().terminal_ball_size) || 52)));

function setBallFallbackVisible(imgEl, show) {
  imgEl.hidden = Boolean(show);
  const host = imgEl.parentElement;
  if (!host) return;
  const existing = host.querySelector?.('.fx-ball-fallback-svg');
  if (!show) existing?.remove?.(); else if (!existing) host.insertAdjacentHTML?.('beforeend', FALLBACK_BALL_SVG);
}

function syncIconImgEl(imgEl, item, resolvedSrc) {
  if (!imgEl) return;
  if (!imgEl.dataset.fxIconBound) {
    imgEl.dataset.fxIconBound = '1';
    imgEl.addEventListener('load', () => { fxEmojiImgLoadHandler(imgEl); setBallFallbackVisible(imgEl, false); });
    imgEl.addEventListener('error', () => { fxEmojiImgErrorHandler(imgEl); imgEl.classList?.remove?.('fx-emoji-broken'); setBallFallbackVisible(imgEl, true); });
  }
  if (imgEl.dataset.origSrc !== item.url) {
    Object.assign(imgEl.dataset, { fxRetry: '0', fxBroken: '0', origSrc: item.url });
    setBallFallbackVisible(imgEl, false); imgEl.src = resolvedSrc;
  } else if (resolvedSrc && resolvedSrc !== item.url && imgEl.src !== resolvedSrc) {
    setBallFallbackVisible(imgEl, false); imgEl.src = resolvedSrc;
  }
  imgEl.alt = '';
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

export { syncFloatingBallElevation, getSafeBallViewport, getSafeBallBounds, clampBallElPosition };
function syncBadgeEl($el, total, label) { if ($el?.length) (total > 0 ? $el.text(label).show() : $el.hide()); }

export function updateFloatingBallBadge() {
  const p$ = getJQ();
  try {
    let total = 0;
    Object.values(getUnreadCounts()).forEach((n) => { if (typeof n === 'number' && n > 0) total += n; });
    const label = total > 99 ? '99+' : String(total);
    if (uiState.floatingBall) syncBadgeEl(uiState.floatingBall.find('.fx-ball-badge'), total, label);
    if (p$) {
      syncBadgeEl(p$('#fx-tab-unread-badge'), total, label);
      const railBadge = p$('#fx-rail-unread-badge')[0];
      if (railBadge) { railBadge.hidden = total <= 0; railBadge.textContent = label; }
    }
    if (uiState.activeRootTab === 'home') uiHooks.updateHomeMessages?.();
    else if (p$?.('#fx-main-panel.fx-split.fx-in-chat').length) uiHooks.buildContactList?.();
  } catch { /* ignore */ }
}

export function fxClampBall(opt) {
  const $ball = uiState.floatingBall;
  const ballEl = $ball?.[0];
  if (!ballEl) return null;
  const res = clampBallElPosition(ballEl, { cfgSize: getFloatingBallSize(), $ball });
  if (!res) return null;
  if (opt?.save && res.changed) apiInsertOrAssignVariables({ fx_ball_position: { top: res.top, left: res.left } }, { type: 'global' }).catch(() => {});
  placeBallNotifyBubble({ left: res.left, top: res.top, size: res.size, vp: res.vp });
  return res;
}

function fxLoadPanelPos(panel) {
  const key = (uiState.panelPosKey = getPanelPosStorageKey(panel));
  try {
    const p = readStorageJson(key, null);
    if (p && Number.isFinite(p.left) && Number.isFinite(p.top)) return (uiState.panelCustomPos = { left: Math.round(p.left), top: Math.round(p.top) });
  } catch { /* ignore */ }
  return (uiState.panelCustomPos = null);
}
function fxSavePanelPos(pos, panel) {
  const key = (uiState.panelPosKey = getPanelPosStorageKey(panel));
  uiState.panelCustomPos = pos ? { left: Math.round(pos.left), top: Math.round(pos.top) } : null;
  writeStorageJson(key, uiState.panelCustomPos);
}
function applyPanelPosCss($panel, pos) { $panel.css({ left: `${pos.left}px`, top: `${pos.top}px`, right: 'auto', margin: '0' }); }

export const hasCustomPanelGeom = (el) => Boolean(el && (uiState.panelCustomPos || el.style?.getPropertyValue?.('--fx-chat-width') || el.style?.getPropertyValue?.('--fx-chat-height') || el.dataset?.chatLeft || el.dataset?.chatTop));
function ensureResetPill(doc = getHostDoc()) {
  if (!doc?.createElement) return null;
  let pill = doc.getElementById?.('fx-panel-reset-pill');
  if (pill) return pill;
  pill = doc.createElement('button');
  Object.assign(pill, { type: 'button', id: 'fx-panel-reset-pill', title: '将终端窗口恢复到默认位置' });
  pill.setAttribute('aria-hidden', 'true');
  pill.innerHTML = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><path d="M3 3v5h5"/></svg><span>恢复默认位置</span>';
  (doc.getElementById?.('fx-backdrop') || doc.body)?.appendChild?.(pill);
  return pill;
}
export function fxSyncResetPill(forceHide = false) {
  const doc = getHostDoc();
  const panelEl = doc?.getElementById?.('fx-main-panel');
  if (panelEl) syncWindowSettingsVisibility(panelEl);
  const pill = doc?.getElementById?.('fx-panel-reset-pill') || (!forceHide && panelEl ? ensureResetPill(doc) : null);
  if (!pill?.classList) return false;
  const vis = Boolean(isPanelShown(panelEl) && !panelEl.classList?.contains?.('fx-suspended') && !panelEl.classList?.contains?.('fx-anim-down'));
  const allowReset = isPhoneViewport() ? isPhoneMaskedFloat(panelEl, true) : !isPcCompactMode(panelEl, true);
  const show = Boolean(!forceHide && vis && allowReset && hasCustomPanelGeom(panelEl));
  pill.classList.toggle('fx-reset-show', show); pill.setAttribute?.('aria-hidden', String(!show));
  if (show && panelEl?.dataset?.theme) pill.setAttribute?.('data-theme', panelEl.dataset.theme);
  return show;
}

export function fxApplyPanelPosition(opt) {
  const p$ = getJQ(), $panel = p$ ? p$('#fx-main-panel') : null;
  if (!$panel?.length) return;
  const el = $panel[0];
  if (isPhoneViewport()) {
    if (!isPhoneFloatMode(el, true)) { $panel.removeClass('fx-mobile-float'); syncMobileBackdropScrim(el, { visible: false }); fxSyncResetPill(true); if (isPanelShown(el)) fitPhonePanel(el, opt?.opening); return; }
    releasePhoneScreen(el); $panel.addClass('fx-mobile-float');
    if (opt?.reload) fxLoadPanelPos(el);
    const target = uiState.panelCustomPos ? fxClampPanelPos(uiState.panelCustomPos.left, uiState.panelCustomPos.top, $panel) : fxGetDefaultPanelPos($panel);
    const vis = isPanelShown(el); applyPanelPosCss($panel, target); syncScreenBallHidden(getHostDoc(), vis); syncMobileBackdropScrim(el, { visible: vis }); fxSyncResetPill(); return;
  }
  $panel.removeClass('fx-mobile-float'); syncMobileBackdropScrim(el, { visible: false }); releasePhoneScreen(); syncDesktopWidth(el);
  if (opt?.reload) fxLoadPanelPos(el);
  let target = uiState.panelCustomPos
    ? ((!$panel.hasClass('fx-phone-home') && el.dataset?.morphReturnLeft != null) ? clampExpandedPanelPos : fxClampPanelPos)(uiState.panelCustomPos.left, uiState.panelCustomPos.top, $panel)
    : fxGetDefaultPanelPos($panel);
  const isResizable = $panel.hasClass('fx-split') || $panel.hasClass('fx-pc-classic') || $panel.hasClass('fx-pc-wide');
  const [x, y] = [el.dataset?.chatLeft, el.dataset?.chatTop];
  if (isResizable && (x != null || y != null)) target = fxClampPanelPos(x != null ? +x : target.left, y != null ? +y : target.top, $panel);
  applyPanelPosCss($panel, target); fxSyncResetPill();
}

function animateSnapPanelPos($panel, target, animate = true) {
  if (snapTimer) { clearTimeout(snapTimer); snapTimer = null; }
  if (animate && isPanelShown($panel)) {
    $panel.addClass('fx-panel-snapping');
    applyPanelPosCss($panel, target);
    snapTimer = setTimeout(() => { snapTimer = null; $panel.removeClass('fx-panel-snapping'); }, 330);
  } else applyPanelPosCss($panel, target);
}

function toggleFloatCenterPos($panel, animate = true) {
  const panelEl = $panel[0];
  cancelPanelMorph(panelEl);
  const [vp, rect] = [fxBallViewport(), panelEl.getBoundingClientRect?.()];
  const [w, h] = [Math.round(rect?.width || $panel.outerWidth?.() || 0), Math.round(rect?.height || $panel.outerHeight?.() || 0)];
  const curLeft = Math.round(Number.isFinite(rect?.left) && rect.width > 0 ? rect.left : (parseFloat(panelEl.style.left) || 0));
  const [centerX, centerY] = [Math.max(0, Math.round((vp.w - w) / 2)), Math.max(12, Math.round((vp.h - h) / 2))];
  if (Math.abs(curLeft - centerX) <= 6) { fxSavePanelPos(null, panelEl); animateSnapPanelPos($panel, fxGetDefaultPanelPos($panel), animate); }
  else { const next = fxClampPanelPos(centerX, centerY, $panel); fxSavePanelPos(next, panelEl); animateSnapPanelPos($panel, next, animate); }
  fxSyncResetPill();
}

export function fxResetPanelPosition(animate) {
  const p$ = getJQ(), $panel = p$ ? p$('#fx-main-panel') : null;
  if (!$panel?.length || (isPhoneViewport() && !isPhoneFloatMode($panel[0], true))) return;
  uiState.panelCustomPos = null; uiState.panelPosKey = getPanelPosStorageKey($panel[0]);
  writeStorageJson(isPhoneViewport() ? MOBILE_FLOAT_POS_KEY : DESKTOP_POSITION_KEY, null);
  if (!isPhoneViewport()) writeStorageJson(FLOAT_POSITION_KEY, null);
  cancelPanelMorph($panel[0]); delete $panel[0].dataset.morphReturnLeft; delete $panel[0].dataset.morphReturnTop;
  $panel[0].style.removeProperty('--fx-chat-width'); $panel[0].style.removeProperty('--fx-chat-height');
  delete $panel[0].dataset.chatLeft; delete $panel[0].dataset.chatTop;
  animateSnapPanelPos($panel, fxGetDefaultPanelPos($panel), animate); fxSyncResetPill(true);
}

function bindPanelHeaderDrag($panel, disposables) {
  const panelEl = $panel[0];
  if (!panelEl) return;
  const [titlebarEl, statusbarEl] = [panelEl.querySelector?.('#fx-pc-titlebar'), panelEl.querySelector?.('.fx-statusbar')];
  const handles = [titlebarEl, statusbarEl, panelEl.querySelector?.('.fx-header-main')].filter(Boolean);
  if (!handles.length) { const fb = $panel.find('.fx-header')[0]; if (fb) handles.push(fb); }
  const isInteractive = (target) => Boolean(asElement(target)?.closest?.(INTERACTIVE_HDR_SEL));
  const canDragPanel = () => (isPhoneViewport() ? isPhoneFloatMode(panelEl, true) : !isPcCompanionActive(panelEl));
  const triggerDoubleAction = () => { if (!isPhoneViewport() && isPcFloatMode(panelEl, true)) toggleFloatCenterPos($panel, true); else if (hasCustomPanelGeom(panelEl)) fxResetPanelPosition(true); };
  let lastTapTime = 0, lastMouseUpTime = 0, singleTapTimer = null;
  const clearSingleTap = () => { if (singleTapTimer) { clearTimeout(singleTapTimer); singleTapTimer = null; } };
  const isCcBusy = () => Boolean(panelEl.querySelector?.('.ios-shade.is-open, .ios-shade.is-closing'));
  const scheduleIosQuick = (handleEl, target) => {
    if (handleEl !== statusbarEl || isInteractive(target) || isCcBusy()) return;
    clearSingleTap();
    singleTapTimer = setTimeout(() => { singleTapTimer = null; if (!isCcBusy()) toggleIosQuickControl(true); }, 220);
  };
  for (const handleEl of handles) {
    handleEl.style.touchAction = 'none';
    attachPointerTranslateDrag({
      disposables, handleEl, targetEl: panelEl,
      canStart: (ev) => canDragPanel() && !isCcBusy() && !isInteractive(ev.target),
      getStartState: () => { const r = panelEl.getBoundingClientRect(); return { originLeft: Math.round(r.left), originTop: Math.round(r.top), ...panelBounds($panel) }; },
      onStartDrag: () => {
        clearSingleTap(); cancelPanelMorph(panelEl); panelEl.dataset.dragging = 'true';
        panelEl.classList.remove('fx-anim-up', 'fx-anim-down', 'fx-panel-snapping'); panelEl.classList.add('fx-panel-dragging');
      },
      onDrop: (st) => {
        delete panelEl.dataset.dragging; panelEl.classList.remove('fx-panel-dragging');
        delete panelEl.dataset.chatLeft; delete panelEl.dataset.chatTop; delete panelEl.dataset.morphReturnLeft; delete panelEl.dataset.morphReturnTop;
        const [drop, defPos] = [snapPanelDropPos(st.curLeft, st.curTop, $panel), fxGetDefaultPanelPos($panel)];
        if (drop.snapped) { applyPanelPosCss($panel, { left: st.curLeft, top: st.curTop }); void panelEl.offsetWidth; animateSnapPanelPos($panel, drop, true); }
        else applyPanelPosCss($panel, drop);
        fxSavePanelPos(Math.abs(drop.left - defPos.left) <= 2 && Math.abs(drop.top - defPos.top) <= 2 ? null : { left: drop.left, top: drop.top }, panelEl);
        fxSyncResetPill();
      },
      onTap: (ev) => {
        delete panelEl.dataset.dragging; panelEl.classList.remove('fx-panel-dragging');
        if (ev.type !== 'pointerup') return;
        const now = Date.now();
        if (ev.pointerType !== 'mouse') {
          if (now - lastTapTime < 320) { clearSingleTap(); lastTapTime = 0; triggerDoubleAction(); }
          else { lastTapTime = now; scheduleIosQuick(handleEl, ev.target); }
          return;
        }
        if (now - lastMouseUpTime < 260) { clearSingleTap(); lastMouseUpTime = 0; }
        else { lastMouseUpTime = now; scheduleIosQuick(handleEl, ev.target); }
      },
    });
    disposables.listen(handleEl, 'dblclick', (ev) => {
      clearSingleTap(); lastMouseUpTime = 0;
      if (canDragPanel() && !isCcBusy() && !isInteractive(ev.target)) triggerDoubleAction();
    });
  }
  disposables.add(() => { clearSingleTap(); cancelPanelMorph(panelEl, { settle: false }); delete panelEl.dataset?.dragging; });
}

function createFloatingBall(p$, openPanelFn, disposables) {
  const initSize = getFloatingBallSize();
  const $ball = p$('<div>').attr('id', 'fx-floating-ball')
    .html('<div class="fx-ball-inner"><img class="fx-ball-icon-img" src="" alt="" decoding="async"></div><div class="ball-ring"></div><div class="fx-unread-badge fx-ball-badge" style="display:none;"></div>')
    .css({ position: 'fixed', zIndex: 9999, cursor: 'pointer', userSelect: 'none', touchAction: 'none', display: 'flex', alignItems: 'center', justifyContent: 'center' });
  const ballEl = $ball[0];
  ballEl.style.setProperty('--fx-ball-size', `${initSize}px`);

  const pos = (() => { try { return apiGetVariables({ type: 'global' })?.fx_ball_position; } catch { return null; } })();
  const hasSavedL = pos?.left != null && pos.left !== '' && Number.isFinite(Number(pos.left));
  const hasSavedT = pos?.top != null && pos.top !== '' && Number.isFinite(Number(pos.top));
  $ball.css({ left: hasSavedL ? `${Math.round(Number(pos.left))}px` : '', top: hasSavedT ? `${Math.round(Number(pos.top))}px` : '' }).attr('data-theme', cgState.theme || 'light');
  clampBallElPosition(ballEl, { cfgSize: initSize, $ball });

  let isDragging = false;
  attachPointerTranslateDrag({
    disposables, handleEl: ballEl, targetEl: ballEl,
    canStart: (ev) => !asElement(ev.target)?.closest?.('#fx-ball-notify'),
    getStartState: () => {
      const b = getSafeBallBounds(ballEl, getFloatingBallSize());
      const curL = parseFloat(ballEl.style.left || $ball.css('left'));
      const curT = parseFloat(ballEl.style.top || $ball.css('top'));
      return {
        originLeft: Math.round(Number.isFinite(curL) ? Math.max(b.minLeft, Math.min(curL, b.maxLeft)) : Math.max(b.minLeft, b.maxLeft - 22)),
        originTop: Math.round(Number.isFinite(curT) ? Math.max(b.minTop, Math.min(curT, b.maxTop)) : Math.min(b.maxTop, Math.max(b.minTop, 100))),
        ...b,
      };
    },
    onStartDrag: () => { isDragging = true; },
    onFrameMove: (st) => placeBallNotifyBubble({ left: st.curLeft, top: st.curTop, size: st.sz, vp: st.vp }),
    onDrop: (st) => {
      ballEl.style.left = `${st.curLeft}px`; ballEl.style.top = `${st.curTop}px`;
      const res = clampBallElPosition(ballEl, { cfgSize: getFloatingBallSize(), $ball }) || { left: st.curLeft, top: st.curTop, size: st.sz, vp: st.vp };
      apiInsertOrAssignVariables({ fx_ball_position: { top: res.top, left: res.left } }, { type: 'global' }).catch(() => {});
      placeBallNotifyBubble({ left: res.left, top: res.top, size: res.size, vp: res.vp, force: true });
      if (ballDragTimer) clearTimeout(ballDragTimer);
      ballDragTimer = setTimeout(() => { ballDragTimer = null; isDragging = false; }, 100);
    },
    onTap: () => { isDragging = false; },
  });

  disposables.listen(ballEl, 'click', () => {
    if (isDragging || (uiState.activeOverlayView === 'set-general' && isPanelShown(p$('#fx-main-panel')))) return;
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
  bindDesktopWindowResizeEdges($panel[0], disposables, { getCustomPos: () => uiState.panelCustomPos, onCancelMorph: cancelPanelMorph, onApplyPos: fxApplyPanelPosition, onSyncReset: fxSyncResetPill });
  const resetPill = ensureResetPill(doc);
  if (resetPill) disposables.listen(resetPill, 'click', (ev) => { ev.stopPropagation(); fxResetPanelPosition(true); });
  if (!uiState.floatingBall) createFloatingBall(p$, openPanelFn, disposables);

  let resizeTimer = null;
  const handleResize = () => {
    if (isPhoneViewport() && isPanelShown($panel)) (isPhoneFloatMode($panel[0], true) ? fxApplyPanelPosition() : fitPhonePanel($panel[0]));
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resizeTimer = null; fxClampBall();
      if ($panel.length && isPanelShown($panel)) {
        if (isPhoneViewport() && !isPhoneFloatMode($panel[0], true)) fitPhonePanel($panel[0]);
        else { cancelPanelMorph($panel[0]); fxApplyPanelPosition(); }
      }
    }, 120);
  };
  const chat = doc.getElementById?.('sheld');
  if (chat && hw.ResizeObserver) {
    let lastSheldW = Math.round(chat.getBoundingClientRect?.().width || 0), sheldObsRaf = 0;
    const [raf, caf] = [hw.requestAnimationFrame || globalThis.requestAnimationFrame, hw.cancelAnimationFrame || globalThis.cancelAnimationFrame || clearTimeout];
    const syncPos = () => { if (!isPhoneViewport() && isPanelShown($panel)) fxApplyPanelPosition(); };
    const sheldMorph = bindMorphGuard(disposables, () => $panel[0], syncPos);
    const runOrDefer = () => (sheldMorph.isMorphing() ? sheldMorph.defer() : syncPos());
    const observer = new hw.ResizeObserver((entries) => {
      const w = Math.round(entries?.[0]?.contentRect?.width ?? chat.getBoundingClientRect?.().width ?? 0);
      if (Math.abs(w - lastSheldW) <= 1) return;
      lastSheldW = w;
      if (isPhoneViewport()) return;
      if (sheldMorph.isMorphing()) { sheldMorph.defer(); return; }
      if (!isPanelShown($panel) || sheldObsRaf) return;
      if (typeof raf === 'function') sheldObsRaf = raf(() => { sheldObsRaf = 0; runOrDefer(); }); else runOrDefer();
    });
    observer.observe(chat); disposables.add(() => { observer.disconnect(); if (sheldObsRaf) { try { caf(sheldObsRaf); } catch { /* ignore */ } sheldObsRaf = 0; } });
  }
  disposables.listen(hw, 'resize', handleResize, { passive: true });
  disposables.listen(hw, 'orientationchange', handleResize, { passive: true });
  disposables.listen(doc, 'fullscreenchange', handleResize, { passive: true });
  disposables.listen(doc, 'webkitfullscreenchange', handleResize, { passive: true });
  if (hw.visualViewport) {
    disposables.listen(hw.visualViewport, 'resize', handleResize, { passive: true });
    disposables.listen(hw.visualViewport, 'scroll', () => { if (isPhoneViewport() && !isPhoneFloatMode($panel[0], true) && isPanelShown($panel)) fitPhonePanel($panel[0]); }, { passive: true });
  }
  disposables.add(releasePhoneScreen);
  disposables.add(() => { doc.getElementById?.('fx-panel-reset-pill')?.remove?.(); [snapTimer, ballDragTimer, resizeTimer].forEach((t) => { if (t) clearTimeout(t); }); snapTimer = ballDragTimer = resizeTimer = null; });
}
