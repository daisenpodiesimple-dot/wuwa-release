/**
 * @file ui/shell/ios-control-center.js
 * @description 手机桌面全局 iOS 18 Liquid Glass 4 列 Bento 控制中心（主屏与全子页可用、PC 宽屏顶栏入口、连续滑条与世界书无界面联动）
 */
import { WUWA_EVENTS, listenHostEvent } from '../../../../shared/contracts/events.js';
import { asElement } from '../../../../shared/utils/dom.js';
import { canHandlePanelKeyboard } from '../../../../shared/utils/panel-keyboard.js';
import { getHostWin, isPhoneViewport } from '../../core/host-env.js';
import { getFxGlobalConfig, saveFxGlobalConfig } from '../../core/storage-config.js';
import { getOracleConfig } from '../../core/oracle-store.js';
import { getOracleAutoCheck, toggleOracleAutoCheck } from '../oracle-settings-ui.js';
import { getRadioConfig, updateRadioConfig } from '../../core/radio-config.js';
import { uiHooks, uiState } from '../../core/state.js';
import { closeAllHdrPopovers, hasAnyOpenOverlay } from '../kit/overlay.js';
import { showToast } from '../kit/toast.js';
import { applyUnifiedTheme, fxApplyAppearanceConfig } from '../shell-layout.js';
import { fxResetPanelPosition, hasCustomPanelGeom } from '../shell-drag-ball.js';
import { isPcCompanionActive, setPcModePopoverOpen } from './pc-companion.js';
import { closePcRailPopover } from './pc-rail-menu.js';
import { closePcProfilePopover } from './pc-profile-popover.js';
import { CC_BTN_ICON, buildCcMarkup } from './ios-cc-markup.js';
import { bindCcLongPress, openCcOverlayRoute } from './ios-cc-gestures.js';
import { hostAction, readWorldbookQuickState } from './ios-widgets.js';
import { setDesktopHome, setPhoneHome } from './mobile-home.js';
import { navigateTo } from './shell-router.js';

const CLOSE_MS = 200;
const BAR_SKIP_SEL = 'button:not(.fx-ios-control), input, a, #fx-header-time, #fx-pc-companion-btn, #fx-ios-home-close-btn, #dynamicIsland, .dynamic-island, [data-no-drag]';
const EV_WB_STATE = WUWA_EVENTS.WORLDBOOK_STATE || 'wuwa:worldbook-state';
let activeCtrl = null;
const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const shortModel = (m) => (String(m || '').trim().split('/').pop() || '').slice(0, 14) || '已开启';
const readCurVol = () => (typeof uiHooks.homePlayer?.()?.volume === 'number' ? uiHooks.homePlayer().volume : getRadioConfig().volume);

export function toggleIosControlCenter(forceOpen) { return activeCtrl?.toggle(forceOpen) ?? false; }

export function bindIosControlCenter(store, panel, { isIosActive, onEditHome, onOpenRadio, onSyncBadges, onGoHome, onOpenSettings } = {}) {
  if (!store || !panel) return null;
  const doc = panel.ownerDocument, win = getHostWin(), trigger = panel.querySelector?.('.fx-ios-control') || null;
  let shade = null, createdShade = false, pcBtn = null, createdPcBtn = false, ccHold = null;
  let closeTimer = null, lastTrigger = null, lastNonZeroVol = 0.7, activeSliderCleanup = null, openedAt = 0, closedAt = 0, sliderUpAt = 0, barSwipedAt = 0, barSwipePid = null, liveOpacity = null, failedCover = '';

  const clearCloseTimer = () => { if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; } };
  const setBackdropCcOpen = (on) => panel.closest?.('#fx-backdrop')?.classList?.toggle?.('fx-cc-open', Boolean(on));
  const setPanelCcOpen = (on) => panel.classList?.toggle?.('fx-cc-panel-open', Boolean(on));
  const isBeforeEl = (p, n, r) => n.parentNode === p && (n.nextSibling === r || n.nextElementSibling === r || (typeof p.children?.indexOf === 'function' && p.children.indexOf(n) >= 0 && p.children.indexOf(r) === p.children.indexOf(n) + 1));
  const canOpenCc = () => Boolean(!panel.classList?.contains?.('fx-anim-down') && !panel.classList?.contains?.('fx-suspended') && panel.style?.display !== 'none');
  const isPcWidePop = () => Boolean(panel.classList?.contains?.('fx-desktop') && !['float', 'left', 'right'].includes(panel.dataset?.pcCompanion || ''));
  const isRadioOpen = () => { const r = panel.querySelector?.('#fx-view-radio'); return Boolean((panel.getAttribute?.('data-radio-open') === '1' || r?.classList?.contains?.('active')) && !r?.classList?.contains?.('is-exiting')); };
  const isOnIosHome = () => Boolean(isIosActive?.() && panel.querySelector?.('#fx-view-home.active') && !isRadioOpen());
  const isOpen = () => Boolean(shade && !shade.hidden && shade.classList?.contains?.('is-open'));
  const setExpanded = (v) => { trigger?.setAttribute?.('aria-expanded', String(v)); pcBtn?.setAttribute?.('aria-expanded', String(v)); };
  const q = (sel) => shade?.querySelector?.(sel) || null;
  const setPress = (el, val) => { if (!el) return; if (val == null) el.removeAttribute?.('aria-pressed'); else el.setAttribute?.('aria-pressed', String(Boolean(val))); el.classList?.toggle?.('is-on', val === true); };
  const syncInputPair = (inSel, valSel, val, suffix) => { const inp = panel.querySelector?.(inSel), out = panel.querySelector?.(valSel); if (inp) inp.value = String(val); if (out) out.textContent = `${val}${suffix}`; };
  const bindThumbImg = (img) => {
    if (!img || img._fxImgBound) return;
    img._fxImgBound = true;
    store.listen(img, 'load', () => { if (img.getAttribute?.('src')) { failedCover = ''; img.hidden = false; } });
    store.listen(img, 'error', () => { failedCover = img.getAttribute?.('src') || failedCover; img.hidden = true; img.removeAttribute?.('src'); });
  };
  const anchorPcCcBtn = () => {
    const btn = pcBtn || panel.querySelector?.('#fx-pc-cc-btn'), right = panel.querySelector?.('#fx-pc-win-right');
    if (!btn || !right) return false;
    const comp = right.querySelector?.('#fx-pc-companion-btn');
    if (comp && comp.parentNode === right && typeof right.insertBefore === 'function') { if (!isBeforeEl(right, btn, comp)) right.insertBefore(btn, comp); return true; }
    if (btn.parentNode !== right) right.appendChild?.(btn);
    return false;
  };
  function ensureShade() {
    if (shade) return shade;
    const existing = panel.querySelector?.('#fx-ios-cc-shade') || panel.querySelector?.('.ios-shade') || panel.querySelector?.('.fx-ios')?.querySelector?.('.ios-shade');
    if (existing) {
      shade = existing; if (!shade.id) shade.id = 'fx-ios-cc-shade';
      if (!shade.querySelector?.('.ios-quick')) shade.innerHTML = buildCcMarkup();
    } else if (doc?.createElement && typeof panel.appendChild === 'function') {
      shade = doc.createElement('div');
      shade.id = 'fx-ios-cc-shade'; shade.className = 'ios-shade'; shade.classList?.add?.('ios-shade');
      shade.hidden = true; shade.innerHTML = buildCcMarkup(); panel.appendChild(shade); createdShade = true;
    }
    if (shade && !shade._fxCcBound) {
      shade._fxCcBound = true;
      store.listen(shade, 'click', onShadeClick); store.listen(shade, 'pointerdown', onSliderDown); store.listen(shade, 'keydown', onSliderKey);
      ccHold = bindCcLongPress(store, shade, { onLongPress: onCcLongPress });
      bindThumbImg(q('.cc-radio-thumb img'));
    }
    return shade;
  }
  function ensurePcCcBtn() {
    if (pcBtn || (pcBtn = panel.querySelector?.('#fx-pc-cc-btn'))) { anchorPcCcBtn(); return pcBtn; }
    const right = panel.querySelector?.('#fx-pc-win-right');
    if (!right || !doc?.createElement) return null;
    const btn = doc.createElement('button');
    btn.type = 'button'; btn.id = 'fx-pc-cc-btn';
    btn.className = 'fx-pc-win-btn fx-pc-cc-btn'; btn.classList?.add?.('fx-pc-win-btn', 'fx-pc-cc-btn');
    btn.setAttribute('data-action', 'ios-cc-toggle'); if (btn.dataset) btn.dataset.action = 'ios-cc-toggle';
    btn.setAttribute('title', '控制中心'); btn.setAttribute('aria-label', '控制中心'); btn.setAttribute('aria-expanded', 'false');
    btn.innerHTML = CC_BTN_ICON; pcBtn = btn; createdPcBtn = true; anchorPcCcBtn();
    store.listen(pcBtn, 'pointerdown', (ev) => ev.stopPropagation());
    store.listen(pcBtn, 'click', (ev) => { ev.stopPropagation(); lastTrigger = pcBtn; toggle(); });
    return pcBtn;
  }
  function paintSlider(kind, val) {
    const el = q(`[data-cc-slider="${kind}"]`);
    if (!el) return;
    const clampedPct = clamp(kind === 'opacity' ? Math.round(((val - 50) / 50) * 100) : Math.round(val), 0, 100);
    el.style?.setProperty?.('--cc-pct', `${clampedPct}%`); el.setAttribute?.('aria-valuenow', String(Math.round(val)));
    el.classList?.toggle?.('is-lbl-light', clampedPct < 12); el.classList?.toggle?.('is-ico-light', clampedPct < 28); el.classList?.toggle?.('is-val-dark', clampedPct >= 92);
    if (kind === 'volume') el.classList?.toggle?.('is-muted', val <= 0);
    const lbl = q(`[data-cc-val="${kind}"]`); if (lbl) lbl.textContent = `${Math.round(val)}%`;
  }
  function syncWorldbook() {
    if (!shade) return;
    const wb = readWorldbookQuickState(), autoSub = q('[data-cc-sub="auto"]');
    setPress(q('[data-cc="auto"]'), wb.autoMode); if (autoSub) autoSub.textContent = wb.autoMode === true ? '世界书 · 已开启' : wb.autoMode === false ? '世界书 · 手动' : '世界书';
  }
  function syncRadio() {
    if (!shade) return;
    const bar = q('.cc-radio-bar'), audio = uiHooks.homePlayer?.();
    const show = !isOnIosHome() && Boolean(audio?.track);
    if (bar) {
      bar.hidden = !show;
      if (show) {
        const titleEl = q('[data-cc-radio="title"]'), img = bar.querySelector?.('.cc-radio-thumb img');
        if (titleEl) titleEl.textContent = audio.track.title || '先约电台';
        if (img) {
          bindThumbImg(img);
          if (audio.cover && audio.cover !== failedCover) {
            if (img.getAttribute?.('src') !== audio.cover) { img.hidden = true; img.setAttribute?.('src', audio.cover); if ('src' in img && img.src !== audio.cover) img.src = audio.cover; }
            img.hidden = !(img.complete && img.naturalWidth > 0);
          } else { img.hidden = true; img.removeAttribute?.('src'); }
        }
        const playBtn = q('[data-cc="radio-toggle"]'), playing = Boolean(audio.playing);
        playBtn?.setAttribute?.('aria-label', playing ? '暂停' : '播放');
        playBtn?.querySelector?.('path')?.setAttribute?.('d', playing ? 'M4 3h4v14H4zm8 0h4v14h-4z' : 'M5 3v14l12-7z');
      }
    }
    const rawVol = readCurVol();
    if (rawVol > 0) lastNonZeroVol = clamp(rawVol, 0.05, 1);
    paintSlider('volume', Math.round(clamp(Number(rawVol) || 0, 0, 1) * 100));
  }
  function sync() {
    anchorPcCcBtn();
    if (!shade) return;
    const cfg = getFxGlobalConfig(), apiCfg = cfg.fx_custom_api || {};
    const editBtn = q('[data-cc="edit"]'), resetBtn = q('[data-cc="reset-pos"]');
    if (editBtn) editBtn.hidden = !isOnIosHome(); if (resetBtn) resetBtn.hidden = Boolean(isPhoneViewport() || !hasCustomPanelGeom(panel));
    const homeLbl = q('[data-cc-lbl="home-mode"]'); if (homeLbl) homeLbl.textContent = isIosActive?.() ? '切经典布局' : '切手机桌面';
    const homeBtn = q('[data-cc="home"]'), setBtn = q('[data-cc="settings"]'), showHome = Boolean(isIosActive?.() && !isOnIosHome());
    if (homeBtn) homeBtn.hidden = !showHome; if (setBtn) { setBtn.classList?.toggle?.('cc-span2', showHome); setBtn.classList?.toggle?.('cc-span4', !showHome); }
    const apiOn = Boolean(apiCfg.enabled && String(apiCfg.apiurl || '').trim());
    setPress(q('[data-cc="api"]'), apiOn);
    const apiSub = q('[data-cc-sub="api"]'); if (apiSub) apiSub.textContent = apiOn ? shortModel(apiCfg.model) : '酒馆主API';
    setPress(q('[data-cc="theme"]'), panel.dataset?.theme === 'dark');
    setPress(q('[data-cc="dnd"]'), cfg.proactive_notify === false);
    setPress(q('[data-cc="oracle-auto"]'), getOracleAutoCheck());
    setPress(q('[data-cc="bgm"]'), Boolean(getRadioConfig().autoBgmEnabled));
    paintSlider('opacity', liveOpacity ?? clamp(Number(cfg.panel_opacity) || 100, 50, 100));
    const fontSize = clamp(Number(cfg.ui_font_size) || 13, 11, 20), fontEl = q('[data-cc-val="font"]');
    if (fontEl) fontEl.textContent = `${fontSize}px`;
    const dec = q('[data-cc="font-dec"]'), inc = q('[data-cc="font-inc"]');
    if (dec) dec.disabled = fontSize <= 11; if (inc) inc.disabled = fontSize >= 20;
    syncWorldbook(); syncRadio();
  }

  const applyOpacity = (val, persist) => {
    const v = clamp(Math.round(val), 50, 100);
    if (shade?.classList?.contains?.('is-dragging-opacity')) liveOpacity = v;
    paintSlider('opacity', v); fxApplyAppearanceConfig({ panel_opacity: v });
    syncInputPair('#fx-cfg-opacity', '#val-opacity', v, '%');
    if (persist) void saveFxGlobalConfig({ ...getFxGlobalConfig(), panel_opacity: v });
  };
  const applyVolume = (vol, persist) => {
    const v = clamp(Math.round(vol * 100) / 100, 0, 1);
    if (v > 0) lastNonZeroVol = v;
    paintSlider('volume', Math.round(v * 100));
    const audio = uiHooks.homePlayer?.();
    if (typeof audio?.setVolume === 'function') audio.setVolume(v, { persist });
    else if (persist) updateRadioConfig({ volume: v });
  };

  function open() {
    if (!canOpenCc()) return false;
    const el = ensureShade();
    if (!el) return false;
    try { closeAllHdrPopovers(false); setPcModePopoverOpen(panel, false); closePcRailPopover(panel, false); closePcProfilePopover(panel, false); } catch { /* ignore */ }
    clearCloseTimer(); openedAt = Date.now(); sliderUpAt = 0;
    el.hidden = false; el.classList?.remove?.('is-closing'); void el.offsetWidth; el.classList?.add?.('is-open');
    setPanelCcOpen(true); setBackdropCcOpen(true); sync(); setExpanded(true);
    q('[data-ios="close"], [data-cc="close"]')?.focus?.({ preventScroll: true });
    return true;
  }
  function close(immediate = false) {
    ccHold?.cancel?.(); setPanelCcOpen(false); if (!shade) { setBackdropCcOpen(false); return false; }
    setExpanded(false); if (!immediate && !shade.classList?.contains?.('is-open')) return false;
    clearCloseTimer(); if (shade.classList?.contains?.('is-open') || !shade.hidden) closedAt = Date.now();
    if (immediate || shade.hidden) { shade.classList?.remove?.('is-open', 'is-closing'); shade.hidden = true; setBackdropCcOpen(false); }
    else {
      shade.classList?.remove?.('is-open'); shade.classList?.add?.('is-closing');
      closeTimer = setTimeout(() => { closeTimer = null; shade?.classList?.remove?.('is-closing'); if (shade) shade.hidden = true; setBackdropCcOpen(false); }, CLOSE_MS);
    }
    return true;
  }
  const toggle = (forceOpen) => (!canOpenCc() ? (forceOpen === false && close(true), false) : ((typeof forceOpen === 'boolean' ? forceOpen : !isOpen()) ? open() : (close(false), true)));
  const openApiView = () => { close(false); openCcOverlayRoute(panel, { viewSel: '#fx-view-api.active', pcSetKey: 'api', btnSel: '#fx-api-btn', routeId: 'overlay:api', radioOpen: isRadioOpen() }); };
  const openOracleView = () => { close(false); openCcOverlayRoute(panel, { viewSel: '#fx-view-set-oracle.active', pcSetKey: 'set-oracle', btnSel: '#fx-me-open-oracle', routeId: 'overlay:set-oracle', radioOpen: isRadioOpen(), onOpen: () => (typeof uiHooks.openOracleSettingsView === 'function' ? (uiHooks.openOracleSettingsView(), true) : false) }); };
  const onCcLongPress = (act, btn) => (act === 'api' ? openApiView() : act === 'oracle-auto' ? openOracleView() : act === 'auto' ? (close(true), void hostAction('book', { panel, anchorEl: btn, returnTab: isOnIosHome() ? 'home' : (uiState.activeRootTab || 'feixun') }).then(() => onSyncBadges?.())) : undefined);
  async function onShadeClick(ev) {
    if (ev.target === shade) { ev.stopPropagation?.(); if (Date.now() - openedAt < 320 || Date.now() - sliderUpAt < 250) return; return close(false); }
    const btn = asElement(ev.target)?.closest?.('[data-cc], [data-ios="close"]');
    if (!btn) return;
    ev.stopPropagation(); if (ccHold?.consume?.(btn)) return;
    const act = btn.getAttribute?.('data-cc') || btn.dataset?.cc || (btn.getAttribute?.('data-ios') === 'close' ? 'close' : '');
    if (act === 'close') return close(false);
    if (act === 'edit') { close(false); onEditHome?.(); return; }
    if (act === 'reset-pos') { fxResetPanelPosition(true); sync(); close(false); return; }
    if (act === 'home') { close(isPcWidePop()); if (typeof onGoHome === 'function') onGoHome(); else navigateTo('mobile:home', { root: true, isBack: true }); return; }
    if (act === 'settings') { close(false); return openCcOverlayRoute(panel, { viewSel: '#fx-view-set-general.active', pcSetKey: 'set-general', btnSel: '#fx-me-open-general', routeId: 'overlay:set-general', radioOpen: isRadioOpen(), onBeforeNavigate: onOpenSettings }); }
    if (act === 'to-classic') { const nextMode = isIosActive?.() ? 'classic' : 'ios'; close(true); if (typeof uiHooks.switchHomeMode === 'function') uiHooks.switchHomeMode(nextMode); else (isPhoneViewport() ? setPhoneHome : setDesktopHome)(panel, nextMode, true); return; }
    if (act === 'api') {
      const cfg = getFxGlobalConfig(), apiCfg = cfg.fx_custom_api || {}, url = String(apiCfg.apiurl || '').trim();
      if (!apiCfg.enabled && !url) { showToast('请先填写独立 API 地址', { type: 'info' }); openApiView(); return; }
      const nextOn = !apiCfg.enabled;
      await saveFxGlobalConfig({ ...cfg, fx_custom_api: { ...apiCfg, enabled: nextOn } });
      sync(); showToast(nextOn ? '已开启独立 API' : '已切换为酒馆主 API', { type: 'info' }); return;
    }
    if (act === 'oracle-auto') {
      const enabled = await toggleOracleAutoCheck(btn);
      if (enabled !== undefined) { setPress(btn, enabled); showToast(enabled ? `已开启剧情检查（每 ${clamp(Number(getOracleConfig().autoCheckInterval) || 10, 3, 30)} 楼）` : '已关闭剧情检查', { type: 'info' }); }
      return;
    }
    if (act === 'auto') { await hostAction('auto', { panel }); syncWorldbook(); onSyncBadges?.(); return; }
    if (act === 'theme') { const next = panel.dataset?.theme === 'dark' ? 'light' : 'dark'; applyUnifiedTheme(next, true); if (panel.dataset && panel.dataset.theme !== next) panel.dataset.theme = next; sync(); return; }
    if (act === 'dnd') { const cfg = getFxGlobalConfig(), nextNotify = !cfg.proactive_notify; await saveFxGlobalConfig({ ...cfg, proactive_notify: nextNotify }); const chk = panel.querySelector?.('#fx-cfg-proactive-notify'); if (chk) chk.checked = nextNotify; sync(); return; }
    if (act === 'bgm') { updateRadioConfig({ autoBgmEnabled: !getRadioConfig().autoBgmEnabled }); sync(); return; }
    if (act === 'font-dec' || act === 'font-inc') {
      const cfg = getFxGlobalConfig(), nextSize = clamp((Number(cfg.ui_font_size) || 13) + (act === 'font-inc' ? 1 : -1), 11, 20);
      fxApplyAppearanceConfig({ ui_font_size: nextSize }); syncInputPair('#fx-cfg-fontsize', '#val-fontsize', nextSize, 'px');
      await saveFxGlobalConfig({ ...cfg, ui_font_size: nextSize }); sync(); return;
    }
    if (act === 'open-radio') { close(false); onOpenRadio?.(); return; }
    if (act.startsWith('radio-')) { uiHooks.homePlayer?.()?.[act.slice(6)]?.(); syncRadio(); }
  }

  function onSliderDown(ev) {
    if (ev.target === shade) { ev.stopPropagation?.(); return; }
    const track = asElement(ev.target)?.closest?.('[data-cc-slider]');
    if (!track || (ev.button !== undefined && ev.button > 0)) return;
    ev.stopPropagation();
    const kind = track.getAttribute('data-cc-slider'), startedOnIcon = Boolean(asElement(ev.target)?.closest?.('[data-cc-slider-tap]'));
    const startX = ev.clientX, startY = ev.clientY, pid = ev.pointerId;
    let moved = false, lastVal = null;
    try { track.setPointerCapture?.(pid); } catch { /* ignore */ }
    if (kind === 'opacity') shade?.classList?.add?.('is-dragging-opacity');
    const valAt = (y) => { const r = track.getBoundingClientRect?.(); if (!r || !r.height) return null; const ratio = clamp(1 - (y - r.top) / r.height, 0, 1); return kind === 'opacity' ? Math.round(50 + ratio * 50) : Math.round(ratio * 100) / 100; };
    const push = (v, persist) => { if (v === null) return; lastVal = v; if (kind === 'opacity') applyOpacity(v, persist); else applyVolume(v, persist); };
    if (!startedOnIcon) push(valAt(ev.clientY), false);
    const onMove = (me) => { if (pid !== undefined && me.pointerId !== undefined && me.pointerId !== pid) return; if (!moved && Math.hypot(me.clientX - startX, me.clientY - startY) < 4) return; moved = true; me.stopPropagation?.(); push(valAt(me.clientY), false); };
    const onUp = (ue) => {
      if (pid !== undefined && ue.pointerId !== undefined && ue.pointerId !== pid) return;
      sliderUpAt = Date.now(); cleanup(); try { track.releasePointerCapture?.(pid); } catch { /* ignore */ }
      if (startedOnIcon && !moved) { if (kind === 'opacity') applyOpacity(100, true); else applyVolume(readCurVol() > 0 ? 0 : (lastNonZeroVol || 0.7), true); }
      else if (lastVal !== null) push(lastVal, true);
    };
    const host = doc || shade;
    activeSliderCleanup?.();
    const cleanup = () => { if (kind === 'opacity') { liveOpacity = null; shade?.classList?.remove?.('is-dragging-opacity'); } host.removeEventListener?.('pointermove', onMove); host.removeEventListener?.('pointerup', onUp); host.removeEventListener?.('pointercancel', onUp); if (activeSliderCleanup === cleanup) activeSliderCleanup = null; };
    activeSliderCleanup = cleanup;
    host.addEventListener?.('pointermove', onMove); host.addEventListener?.('pointerup', onUp); host.addEventListener?.('pointercancel', onUp);
  }

  function onSliderKey(ev) {
    const track = asElement(ev.target)?.closest?.('[data-cc-slider]');
    if (!track || !['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(ev.key)) return;
    ev.preventDefault(); ev.stopPropagation();
    const dir = ev.key === 'ArrowUp' || ev.key === 'ArrowRight' ? 1 : -1;
    if (track.getAttribute('data-cc-slider') === 'opacity') applyOpacity((Number(getFxGlobalConfig().panel_opacity) || 100) + dir * 5, true);
    else applyVolume(readCurVol() + dir * 0.05, true);
  }

  ensureShade(); ensurePcCcBtn();
  const isNonDragBar = () => canOpenCc() && ((isPhoneViewport() && !panel.classList?.contains?.('fx-mobile-float')) || isPcCompanionActive(panel));
  if (trigger) {
    store.listen(trigger, 'pointerdown', (e) => { if (!isNonDragBar()) e.stopPropagation?.(); });
    store.listen(trigger, 'click', (e) => { e.stopPropagation?.(); if (Date.now() - barSwipedAt < 350) return; lastTrigger = trigger; toggle(); });
  }
  const statusbar = panel.querySelector?.('.fx-statusbar');
  if (statusbar) {
    let barGesture = null;
    const isPullDown = (dx, dy) => dy >= 18 && dy > Math.abs(dx) * 1.25;
    const moveBar = (e) => {
      if (!barGesture || e.pointerId !== barGesture.id || !isNonDragBar()) return;
      if (isPullDown(e.clientX - barGesture.x, e.clientY - barGesture.y)) { barGesture = null; barSwipePid = e.pointerId; barSwipedAt = Date.now(); lastTrigger = statusbar; open(); }
    };
    const finishBar = (e) => {
      if (barSwipePid !== null && e.pointerId === barSwipePid) { barSwipePid = null; barSwipedAt = Date.now(); return; }
      if (!barGesture || e.pointerId !== barGesture.id) return;
      const { x, y, onTrigger } = barGesture; barGesture = null;
      if (!isNonDragBar()) return;
      const [dx, dy] = [e.clientX - x, e.clientY - y];
      if (isPullDown(dx, dy)) { barSwipedAt = Date.now(); lastTrigger = statusbar; open(); } else if (!onTrigger && Math.abs(dx) <= 8 && Math.abs(dy) <= 8) { lastTrigger = statusbar; toggle(); }
    };
    const cancelBar = (e) => { if (barSwipePid !== null && e.pointerId === barSwipePid) { barSwipePid = null; barSwipedAt = Date.now(); } if (barGesture && e.pointerId === barGesture.id) barGesture = null; };
    store.listen(statusbar, 'pointerdown', (e) => { if (e.button > 0 || e.isPrimary === false || !isNonDragBar() || isOpen() || shade?.classList?.contains?.('is-closing') || asElement(e.target)?.closest?.(BAR_SKIP_SEL)) return; barGesture = { id: e.pointerId, x: e.clientX, y: e.clientY, onTrigger: Boolean(asElement(e.target)?.closest?.('.fx-ios-control')) }; });
    store.listen(statusbar, 'click', (e) => { if (!isNonDragBar() || isOpen() || shade?.classList?.contains?.('is-closing') || asElement(e.target)?.closest?.(`${BAR_SKIP_SEL}, .fx-ios-control`) || Date.now() - openedAt < 350 || Date.now() - closedAt < 350) return; lastTrigger = statusbar; open(); });
    for (const h of [statusbar, doc].filter(Boolean)) { store.listen(h, 'pointermove', moveBar); store.listen(h, 'pointerup', finishBar); store.listen(h, 'pointercancel', cancelBar); }
  }
  if (doc) {
    store.listen(doc, 'pointerdown', (e) => { if (barSwipePid === null || e.pointerId !== barSwipePid) barSwipedAt = 0; }, true);
    store.listen(doc, 'click', (e) => {
      if (!isOpen()) return;
      if (barSwipePid !== null || Date.now() - barSwipedAt < 350) { if (barSwipePid === null) barSwipedAt = 0; e.preventDefault?.(); e.stopPropagation?.(); e.stopImmediatePropagation?.(); return; }
      const t = asElement(e.target);
      if (t?.closest?.('.ios-shade') || Date.now() - sliderUpAt < 250) return;
      const inPanel = Boolean(t?.closest?.('#fx-main-panel, #fx-backdrop'));
      if (Date.now() - openedAt < 240 && t?.closest?.('.fx-statusbar, .fx-ios-control')) { if (inPanel) { e.preventDefault?.(); e.stopPropagation?.(); } return; }
      close(false); if (inPanel) { e.preventDefault?.(); e.stopPropagation?.(); e.stopImmediatePropagation?.(); }
    }, true);
    store.listen(doc, 'keydown', (e) => {
      if (e.defaultPrevented || e.isComposing || e.key !== 'Escape' || !isOpen() || e.target?.closest?.('.popup, #dialogue_popup, .drawer-content.openDrawer')) return;
      if (panel.classList?.contains?.('fx-suspended') || !canHandlePanelKeyboard(panel) || hasAnyOpenOverlay()) return;
      e.preventDefault?.(); e.stopPropagation?.(); e.stopImmediatePropagation?.(); close(false); (lastTrigger || trigger || pcBtn)?.focus?.();
    }, false);
  }
  const isPanelMorphing = () => Boolean(panel.classList?.contains?.('fx-panel-morphing') || panel.dataset?.fxMorphing === '1');
  let pendingMorphAnchor = false;
  const requestAnchorPcCcBtn = () => { if (isPanelMorphing()) { pendingMorphAnchor = true; return; } anchorPcCcBtn(); };
  const obs = win?.MutationObserver ? new win.MutationObserver((changes) => {
    if (changes.some((c) => c.attributeName === 'class')) requestAnchorPcCcBtn();
    if (!canOpenCc()) return close(true);
    if (isOpen() && changes.some((c) => c.attributeName === 'data-theme' || c.attributeName === 'data-home-mode')) sync();
  }) : null;
  obs?.observe(panel, { attributes: true, attributeFilter: ['class', 'style', 'data-home-mode', 'data-theme'] });
  const winRight = panel.querySelector?.('#fx-pc-win-right'), rightObs = winRight && win?.MutationObserver ? new win.MutationObserver(requestAnchorPcCcBtn) : null;
  rightObs?.observe(winRight, { childList: true });
  store.listen(panel, 'fx:panel-morph-end', () => { if (!pendingMorphAnchor) return; pendingMorphAnchor = false; anchorPcCcBtn(); });
  listenHostEvent(store, EV_WB_STATE, () => { if (isOpen()) syncWorldbook(); onSyncBadges?.(); }, { allTargets: true });

  const ctrl = { open, close, toggle, sync, syncRadio, isOpen }, closeHook = (imm = false) => close(Boolean(imm));
  uiHooks.closeControlCenter = closeHook; activeCtrl = ctrl;
  store.add(() => {
    pendingMorphAnchor = false; activeSliderCleanup?.(); close(true); clearCloseTimer(); setPanelCcOpen(false); setBackdropCcOpen(false); obs?.disconnect(); rightObs?.disconnect();
    if (createdPcBtn) pcBtn?.remove?.(); if (createdShade) shade?.remove?.();
    if (uiHooks.closeControlCenter === closeHook) uiHooks.closeControlCenter = null; if (activeCtrl === ctrl) activeCtrl = null;
  });
  return ctrl;
}
