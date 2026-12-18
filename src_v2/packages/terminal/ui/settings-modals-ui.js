/**
 * @file settings-modals-ui.js
 * @description 终端内嵌二级设置视图控制（界面与显示、终端图标、存储空间、消息与记忆、记录注入、主动消息、恢复默认与 Core UI 钩子注入）
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { getHostDoc, getHostWin, getJQ, isPhoneViewport } from '../core/host-env.js';
import { setDesktopHome, setPhoneHome } from './shell/mobile-home.js';
import { setMobileWindowMode } from './shell/mobile-window-mode.js';
import { setPcCompanionMode } from './shell/pc-companion.js';
import { syncWindowSettingsVisibility } from './shell/window-pos-visibility.js';
import { computeFloatPanelSize, computeMobileFloatSize, fxBallViewport } from './shell/panel-geometry.js';
import { rebaseNavStackForLayout } from './shell/shell-router.js';
import { bindQuickSettings } from './quick-settings.js';
import { bindAppWallpaper } from './shell/app-wallpaper.js';
import { uiState, uiHooks, registerTerminalUiHooks } from '../core/state.js';
import { createDefaultGlobalConfig, getFxGlobalConfig, saveFxGlobalConfig } from '../core/storage-config.js';
import { normalizeJbEnhanceOptions } from '../core/prompt-shield-config.js';
import { fxClearImageCache, fxPreloadImages } from '../core/image-cache.js';
import { clearCgImgCache } from '../core/cg-store.js';
import { syncAllPendingFeixunRecords, toggleHideInjectedText } from '../core/physical-sync.js';
import { removeFeixunWorldbook, syncFeixunToWorldbook } from '../core/worldbook-sync.js';
import { getProactiveConfig, saveProactiveConfig } from '../core/proactive-engine.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { createSettingsBinder, paintRangeSlider, clampNumericValue } from './kit/settings-form.js';
import { setConditionalVisible } from './kit/conditional-fold.js';
import { confirmDialog, promptDialog } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { applyUnifiedTheme, fxApplyAppearanceConfig, fxApplyPanelPosition, fxApplyTerminalIcon, fxResetPanelPosition, openOverlayView, syncHeaderAndViews } from './shell-layout.js';
import { buildContactList } from './contact-list-ui.js';
import { fillProactiveSettingsUI, bindProactiveModalsEvents } from './proactive-modals-ui.js';
import { fillTerminalIconSettingsUI, bindTerminalIconSettingsEvents } from './terminal-icon-settings-ui.js';
import { fillMainlineSettingsUI, readMainlineSettingsFromDOM, bindMainlineSettingsEvents } from './mainline-settings-ui.js';
import { syncMainlineWorldbookToggle } from '../core/mainline-coordinator.js';
import { renderAllMainlineSmsCards } from '../core/mainline-sms-cards.js';
import { refreshChatAppearance, resetChatAppearance } from './chat-appearance.js';
import { bindFontSettings } from './font-settings-ui.js';

export const fxSyncSeg = (segId, val) => { getJQ()?.('#' + segId + ' button').removeClass('on').filter(`[data-val="${val}"]`).addClass('on'); };
export const fxPaintSlider = (el) => paintRangeSlider(el);
export const fxPaintSliders = () => { getJQ()?.('.fx-set-scope input[type="range"]').each(function () { fxPaintSlider(this); }); };

function syncThemeSeg(p$, theme) {
  const mode = theme === 'dark' ? 'dark' : 'light';
  p$('#fx-theme-seg [data-action="fx-theme-mode"]').each(function () { const on = p$(this).attr('data-val') === mode; p$(this).toggleClass('on', on).attr('aria-pressed', String(on)); });
}

export function bindNumEdit(sliderId, numId, min, max, isFloat) {
  const p$ = getJQ();
  if (!p$) return;
  const [$s, $n] = [p$('#' + sliderId), p$('#' + numId)];
  $s.on('input change', () => $n.val($s.val()));
  $n.on('change', function () {
    const fb = parseFloat($s.val());
    const v = clampNumericValue(p$(this).val(), { min, max, precision: isFloat ? 1 : 0, fallback: Number.isFinite(fb) ? fb : min });
    p$(this).val(v); $s.val(v);
    fxPaintSlider($s[0]);
    $s[0]?.dispatchEvent?.(typeof Event === 'function' ? new Event('change', { bubbles: true }) : { type: 'change', bubbles: true });
  });
}

let [initSettingsUIFn, clearFxCacheFn, resetGeneralFn, resetFeixunFn] = [() => {}, async () => {}, async () => {}, async () => {}];
let activeSettingsStore = null;

export const openGeneralSettingsView = () => openOverlayView('set-general', { beforeSync: () => initSettingsUIFn(), afterSync: fxPaintSliders });
export const openFeixunSettingsView = () => openOverlayView('set-feixun', { beforeSync: () => initSettingsUIFn(), afterSync: fxPaintSliders });
export const runClearFxImageCache = async () => { await clearFxCacheFn(); };
export const runResetGeneralSettings = async () => { await resetGeneralFn(); };
export const runResetFeixunSettings = async () => { await resetFeixunFn(); };

const R = (sel, num, min, max, def, onInput) => ({ type: 'range', selector: sel, numberSelector: num, min, max, step: 1, defaultValue: def, ...(onInput ? { onInput } : {}) });
const C = (sel, def) => ({ type: 'checkbox', selector: sel, defaultValue: def });

function registerCoreDomUiHooks() {
  registerTerminalUiHooks({
    confirmDialog, promptDialog,
    updateBatchBarUI: (n) => {
      const p$ = getJQ();
      if (!p$) return;
      p$('#fx-batch-count').text('已选 ' + n + ' 条');
      p$('#fx-batch-delete').prop('disabled', n === 0);
      const sel = '#fx-chat-area .fx-msg-row[data-batch-key], #fx-chat-area .fx-msg-poke-wrapper[data-batch-key]';
      const total = p$(sel).length;
      p$('#fx-batch-selectall').text(total > 0 && p$(sel).filter('.fx-batch-selected').length === total ? '取消全选' : '全选');
    },
    setBatchBarVisible: (visible) => {
      const p$ = getJQ();
      if (!p$) return;
      p$('#fx-chat-area').toggleClass('fx-batch-mode', Boolean(visible));
      if (visible) { p$('#fx-batch-bar').css('display', 'flex'); p$('#fx-batch-delete').text('删除').prop('disabled', false); } else p$('#fx-batch-bar').hide();
    },
    getChatScrollTop: () => getHostDoc()?.getElementById('fx-chat-area')?.scrollTop ?? 0,
    setChatScrollTop: (top) => { const area = getHostDoc()?.getElementById('fx-chat-area'); if (area) area.scrollTop = top; },
    removeChatRowsFromDom: (idSet, { exitBatchMode = false } = {}) => {
      const p$ = getJQ();
      if (!p$ || !idSet) return;
      const $area = p$('#fx-chat-area');
      if (exitBatchMode) $area.removeClass('fx-batch-mode');
      $area.find('.fx-msg-row, .fx-msg-poke-wrapper').each(function () {
        const $r = p$(this);
        const [rKey, rid] = [$r.attr('data-batch-key') || $r.attr('data-row-key'), $r.attr('data-row-msgid') || $r.attr('data-msgid')];
        if ((rKey && idSet.has(rKey)) || (rid && idSet.has(rid))) $r.remove();
        else if (exitBatchMode) { $r.removeClass('fx-batch-selected'); $r.find('.fx-batch-check, .fx-batch-row-mask').remove(); }
      });
      while ($area.children().last().hasClass('fx-time-divider')) $area.children().last().remove();
    },
    setEmojiRefreshSpinning: (spinning) => { const $i = getJQ()?.('#fx-emoji-refresh-btn i'); if ($i?.length) $i.toggleClass('fa-spin', Boolean(spinning)); },
    isEmojiPanelVisible: () => Boolean(getJQ()?.('#fx-emoji-panel').is(':visible')),
    hasImgProgressUI: () => Boolean(getJQ()?.('#fx-img-progress').length),
    setImgProgressState: ({ visible, done = 0, total = 0, label = '' } = {}) => {
      const p$ = getJQ(), $prog = p$?.('#fx-img-progress');
      if (!$prog?.length) return;
      $prog.css('display', visible ? 'flex' : 'none');
      if (!visible) return;
      if (label) p$('#fx-img-progress-label').text(label);
      p$('#fx-img-progress-bar').css('width', `${total > 0 ? (done / total) * 100 : 0}%`);
      p$('#fx-img-progress-count').text(`${done}/${total}`);
    },
  });
}

const INJECT_MODE_CONFIRMS = {
  worldbook: { title: '切换为世界书注入模式', message: '确定要切换为世界书注入模式吗？\n\n切换后：\n1. 新通讯记录将写入角色绑定的世界书，正文保持干净。\n2. AI 对飞讯内容的注意力会随注入深度变化（数字越小越强）。\n3. 将自动开启「隐藏正文注入」。' },
  both: { title: '切换为共存注入模式', message: '确定要切换为正文与世界书共存注入模式吗？\n\n切换后通讯记录将同时注入正文楼层与世界书，并自动关闭「隐藏正文注入」、同步补齐历史记录。' },
  chat: { title: '切回正文注入模式', message: '确定要切回正文注入模式吗？\n\n在世界书模式下累积的未注入记录会立刻一次性追加到最新楼层，并自动关闭「隐藏正文注入」。', danger: true },
};

export function bindSettingsModalsEvents(disposables = null) {
  const [p$, doc] = [getJQ(), getHostDoc()];
  if (!p$ || !doc) return;

  activeSettingsStore?.dispose();
  const store = new DisposableStore();
  activeSettingsStore = store;
  bindAppWallpaper(doc.getElementById('fx-app-paper'), store);
  const quick = bindQuickSettings(doc, store);
  if (disposables?.add) disposables.add(() => store.dispose());
  else registerRuntimeResettable('terminal:settings-modals', () => { activeSettingsStore?.dispose(); activeSettingsStore = null; }, { scope: 'teardown' });
  store.add(() => { if (activeSettingsStore === store) activeSettingsStore = null; });

  registerCoreDomUiHooks();
  const fontSettings = bindFontSettings(store);

  const saveSettings = async (patch = {}) => {
    const cur = getFxGlobalConfig();
    const newCfg = {
      ...cur,
      mainline_linkage: patch.mainline_linkage || (p$('#fx-cfg-ml-enabled').length ? readMainlineSettingsFromDOM(p$) : cur.mainline_linkage),
      fx_custom_api: cur.fx_custom_api || createDefaultGlobalConfig().fx_custom_api,
      ...patch,
    };
    if (patch.private_msg_count_max !== undefined && patch.group_msg_count_max === undefined) newCfg.group_msg_count_max = patch.private_msg_count_max;
    await saveFxGlobalConfig(newCfg);
    fxApplyAppearanceConfig(newCfg);
    if (uiState.currentChatChar) uiHooks.renderChatMessages(uiState.currentChatChar, false, 1, false);
    if (uiState.activeRootTab === 'me') uiHooks.renderMeTab();
  };

  const scheduleRaf = (fn) => { const r = getHostWin()?.requestAnimationFrame || globalThis.requestAnimationFrame; return typeof r === 'function' ? r(fn) : (fn(), 0); };
  const cancelRaf = (id) => { if (id) (getHostWin()?.cancelAnimationFrame || globalThis.cancelAnimationFrame)?.(id); };
  let [heightPreviewRaf, pendingHeightVh, heightDragging, heightCleanupTimer, appearPreviewRaf] = [0, null, false, 0, 0];
  const cancelAppearPreview = () => { cancelRaf(appearPreviewRaf); appearPreviewRaf = 0; };
  const cancelHeightCleanup = () => { if (heightCleanupTimer) { clearTimeout(heightCleanupTimer); heightCleanupTimer = 0; } };
  const clearHeightDragDom = () => { const panel = doc.getElementById('fx-main-panel'); if (panel) { panel.classList?.remove?.('fx-height-dragging'); if (panel.style) panel.style.height = ''; } };
  const previewAppearance = () => {
    if (appearPreviewRaf) return;
    appearPreviewRaf = scheduleRaf(() => {
      appearPreviewRaf = 0;
      fxApplyAppearanceConfig({ panel_height_vh: parseInt(p$('#fx-cfg-heightvh').val(), 10) || 90, panel_opacity: parseInt(p$('#fx-cfg-opacity').val(), 10) || 100, ui_font_size: parseInt(p$('#fx-cfg-fontsize').val(), 10) || 13 });
    });
  };
  const heightSliderEl = doc.getElementById('fx-cfg-heightvh');
  const endHeightPreview = (restorePos = false) => {
    cancelRaf(heightPreviewRaf); heightPreviewRaf = 0; pendingHeightVh = null; cancelHeightCleanup(); clearHeightDragDom();
    const wasDragging = heightDragging; heightDragging = false;
    if (restorePos && wasDragging) { const n = doc.getElementById('val-heightvh'); if (n && heightSliderEl && n.value !== heightSliderEl.value) n.value = heightSliderEl.value; fxPaintSlider(heightSliderEl); fxApplyPanelPosition(); }
  };
  const scheduleHeightCleanup = () => { if (heightDragging && !heightCleanupTimer) heightCleanupTimer = setTimeout(() => { heightCleanupTimer = 0; if (heightDragging) endHeightPreview(true); }, 0); };
  const applyHeightPreview = (rawVal) => {
    const vh = clampNumericValue(rawVal, { min: 55, max: 100, fallback: 90 });
    const [panel, numEl] = [doc.getElementById('fx-main-panel'), doc.getElementById('val-heightvh')];
    const [vp, phone, customTop] = panel?.style ? [fxBallViewport(), isPhoneViewport(), uiState.panelCustomPos?.top] : [];
    const h = vp ? (phone ? computeMobileFloatSize(vp.w, vp.h, vh) : computeFloatPanelSize(vp.w, vp.h, vh)).h : 0;
    const padY = vp ? Math.min(12, Math.max(0, Math.floor((vp.h - h) / 2))) : 0;
    const top = vp ? (Number.isFinite(customTop)
      ? Math.round(phone ? Math.max(padY, Math.min(customTop, Math.max(padY, vp.h - h - padY))) : Math.max(0, Math.min(customTop, Math.max(0, vp.h - 48))))
      : Math.max(0, Math.round((vp.h - h) / 2))) : 0;
    if (numEl && numEl.value !== String(vh)) numEl.value = String(vh);
    fxPaintSlider(heightSliderEl); if (!panel?.style) return;
    if (panel.style.height !== `${h}px`) panel.style.height = `${h}px`;
    if (panel.style.top !== `${top}px`) panel.style.top = `${top}px`;
  };
  const previewHeightVh = (val) => {
    cancelHeightCleanup(); const panel = doc.getElementById('fx-main-panel');
    if (panel?.classList && !panel.classList.contains?.('fx-height-dragging')) { panel.classList.add('fx-height-dragging'); panel.classList.remove('fx-panel-snapping'); }
    heightDragging = true; pendingHeightVh = val;
    if (!heightPreviewRaf) heightPreviewRaf = scheduleRaf(() => { heightPreviewRaf = 0; const next = pendingHeightVh; pendingHeightVh = null; if (next !== null) applyHeightPreview(next); });
  };
  if (heightSliderEl) { heightSliderEl.setAttribute?.('data-raf-fill', '1'); ['pointerup', 'pointercancel', 'blur'].forEach((ev) => store.listen(heightSliderEl, ev, scheduleHeightCleanup)); }
  ['pointerup', 'pointercancel'].forEach((ev) => store.listen(doc, ev, scheduleHeightCleanup));
  store.listen(doc, 'blur', scheduleHeightCleanup, true); store.listen(getHostWin(), 'blur', scheduleHeightCleanup);
  store.add(() => { heightSliderEl?.removeAttribute?.('data-raf-fill'); cancelAppearPreview(); endHeightPreview(true); });

  const generalBinder = createSettingsBinder({
    root: '#fx-view-set-general', doc, disposables: store, load: () => getFxGlobalConfig(),
    save: async (next, changedKey) => {
      cancelAppearPreview(); cancelHeightCleanup(); cancelRaf(heightPreviewRaf); heightPreviewRaf = 0;
      if (changedKey === 'panel_height_vh' && heightDragging && pendingHeightVh !== null) applyHeightPreview(next.panel_height_vh);
      pendingHeightVh = null; heightDragging = false;
      try {
        await saveSettings({
          panel_height_vh: next.panel_height_vh, panel_opacity: next.panel_opacity, ui_font_size: next.ui_font_size,
          terminal_ball_no_bg: Boolean(next.terminal_ball_no_bg), terminal_ball_size: next.terminal_ball_size, terminal_icon_angle: next.terminal_icon_angle,
        });
      } finally { if (!heightDragging) clearHeightDragDom(); }
      if (String(changedKey).startsWith('terminal_ball') || changedKey === 'terminal_icon_angle') fxApplyTerminalIcon();
    },
    fields: {
      panel_height_vh: R('#fx-cfg-heightvh', '#val-heightvh', 55, 100, 90, previewHeightVh),
      panel_opacity: R('#fx-cfg-opacity', '#val-opacity', 50, 100, 100, previewAppearance),
      ui_font_size: R('#fx-cfg-fontsize', '#val-fontsize', 11, 20, 13, previewAppearance),
      terminal_ball_no_bg: C('#fx-cfg-ballnobg', false),
      terminal_ball_size: R('#fx-cfg-ballsize', '#val-ballsize', 30, 100, 52, (v) => fxApplyTerminalIcon({ terminal_ball_size: v })),
      terminal_icon_angle: R('#fx-cfg-iconangle', '#val-iconangle', -180, 180, 0, (v) => fxApplyTerminalIcon({ terminal_icon_angle: v })),
    },
    onSync: (cfg) => {
      cancelAppearPreview(); endHeightPreview(false);
      const theme = p$('#fx-main-panel').attr('data-theme') === 'dark' ? 'dark' : 'light';
      p$('#fx-theme-switch').prop('checked', theme === 'dark');
      syncThemeSeg(p$, theme);
      fillTerminalIconSettingsUI(p$, cfg, store);
      fxApplyAppearanceConfig(cfg);
    },
  });

  const feixunBinder = createSettingsBinder({
    root: '#fx-view-set-feixun', doc, disposables: store, load: () => getFxGlobalConfig(),
    save: async (next, changedKey) => {
      const payload = {
        retain_raw_count: next.retain_raw_count, exclude_summary_count: next.exclude_summary_count, summary_chunk_size: next.summary_chunk_size,
        private_msg_count_max: next.private_msg_count_max, group_msg_count_max: next.private_msg_count_max,
        msg_count_min: next.msg_count_min, group_responder_max: next.group_responder_max,
        anti_mechanical: Boolean(next.anti_mechanical), think_enhance: Boolean(next.think_enhance),
        auto_fix_time: Boolean(next.auto_fix_time), allow_rel_change: Boolean(next.allow_rel_change), inject_depth: next.inject_depth,
      };
      if (changedKey === 'private_msg_count_max' && payload.msg_count_min > payload.private_msg_count_max) {
        payload.msg_count_min = payload.private_msg_count_max;
        p$('#fx-cfg-msgmin, #val-msgmin').val(payload.msg_count_min); fxPaintSlider(p$('#fx-cfg-msgmin')[0]);
      } else if (changedKey === 'msg_count_min' && payload.private_msg_count_max < payload.msg_count_min) {
        payload.private_msg_count_max = payload.group_msg_count_max = payload.msg_count_min;
        p$('#fx-cfg-msgmax, #val-msgmax').val(payload.private_msg_count_max); fxPaintSlider(p$('#fx-cfg-msgmax')[0]);
      }
      await saveSettings(payload);
      if (changedKey === 'inject_depth' && ['worldbook', 'both'].includes(getFxGlobalConfig().inject_mode)) syncFeixunToWorldbook();
    },
    fields: {
      retain_raw_count: R('#fx-cfg-retain', '#val-retain', 5, 20, 10),
      exclude_summary_count: R('#fx-cfg-exclude', '#val-exclude', 0, 20, 5),
      summary_chunk_size: R('#fx-cfg-chunk', '#val-chunk', 5, 20, 10),
      private_msg_count_max: R('#fx-cfg-msgmax', '#val-msgmax', 1, 5, 2),
      msg_count_min: R('#fx-cfg-msgmin', '#val-msgmin', 1, 5, 1),
      group_responder_max: R('#fx-cfg-grpresp', '#val-grpresp', 1, 4, 2),
      anti_mechanical: C('#fx-cfg-antimech', true),
      think_enhance: C('#fx-cfg-thinkenhance', true),
      auto_fix_time: C('#fx-cfg-autofixtime', false),
      allow_rel_change: C('#fx-cfg-allowrel', true),
      inject_depth: { type: 'number', selector: '#fx-cfg-injectdepth', min: 0, max: 20, step: 1, defaultValue: 4 },
    },
    onSync: (cfg) => {
      p$('#fx-cfg-hideinject').prop('checked', Boolean(cfg.hide_injected_text));
      const injectMode = cfg.inject_mode === 'worldbook' || cfg.inject_mode === 'both' ? cfg.inject_mode : 'chat';
      p$('#fx-cfg-injectmode').val(injectMode);
      fxSyncSeg('fx-seg-inject', injectMode === 'worldbook' ? 'wb' : injectMode);
      setConditionalVisible(doc.getElementById('fx-injectdepth-row'), injectMode === 'worldbook' || injectMode === 'both', { display: 'flex' });
      fillMainlineSettingsUI(p$, cfg);
      fillProactiveSettingsUI(fxSyncSeg);
    },
  });

  const initSettingsUI = () => {
    const cfg = getFxGlobalConfig(), panel = doc.getElementById('fx-main-panel');
    for (const [name, key] of [['fx-phone-home', 'phoneHome'], ['fx-desktop-home', 'desktopHome']]) {
      for (const input of doc.querySelectorAll(`#fx-view-set-general input[name="${name}"]`)) input.checked = input.value === panel?.dataset[key];
    }
    generalBinder.sync(cfg); feixunBinder.sync(cfg);
    syncWindowSettingsVisibility(panel, { immediate: true }); fxPaintSliders();
  };
  initSettingsUIFn = initSettingsUI;

  for (const [s, n, mn, mx] of [['fx-cfg-profloor', 'val-profloor', 2, 20], ['fx-cfg-proprob', 'val-proprob', 5, 100]]) {
    bindNumEdit(s, n, mn, mx, false);
    const sEl = doc.getElementById(s);
    if (sEl) store.listen(sEl, 'input', () => fxPaintSlider(sEl));
  }

  bindTerminalIconSettingsEvents(p$, { fxPaintSlider, saveSettings, binder: generalBinder, disposables: store });
  bindProactiveModalsEvents(fxSyncSeg, store);
  bindMainlineSettingsEvents(p$, { saveSettings, disposables: store });

  const hideInjEl = doc.getElementById('fx-cfg-hideinject');
  if (hideInjEl) store.listen(hideInjEl, 'change', () => {
    const isHide = Boolean(hideInjEl.checked);
    setTimeout(async () => {
      await saveFxGlobalConfig({ ...getFxGlobalConfig(), hide_injected_text: isHide });
      await toggleHideInjectedText(isHide);
    }, 0);
  });

  const segInjEl = doc.getElementById('fx-seg-inject');
  if (segInjEl) store.listen(segInjEl, 'click', async (ev) => {
    const btn = ev.target?.closest?.('button[data-val]');
    if (!btn || !segInjEl.contains(btn)) return;
    const rawVal = btn.getAttribute('data-val');
    const newMode = rawVal === 'wb' ? 'worldbook' : rawVal === 'both' ? 'both' : 'chat';
    const $input = p$('#fx-cfg-injectmode');
    if (($input.val() || getFxGlobalConfig().inject_mode || 'chat') === newMode) return;
    if (!(await confirmDialog(INJECT_MODE_CONFIRMS[newMode]))) return;
    $input.val(newMode);
    fxSyncSeg('fx-seg-inject', newMode === 'worldbook' ? 'wb' : newMode);
    setConditionalVisible(doc.getElementById('fx-injectdepth-row'), newMode !== 'chat', { display: 'flex' });
    const hideText = newMode === 'worldbook';
    p$('#fx-cfg-hideinject').prop('checked', hideText);
    await saveSettings({ inject_mode: newMode, hide_injected_text: hideText });
    await toggleHideInjectedText(hideText);
    if (newMode === 'chat') { await removeFeixunWorldbook(); await syncAllPendingFeixunRecords(); }
    else { await syncFeixunToWorldbook(); if (newMode === 'both') await syncAllPendingFeixunRecords(); }
    showToast(newMode === 'worldbook' ? '已切换至世界书模式并自动隐藏原正文气泡' : newMode === 'both' ? '已切换至正文与世界书共存模式' : '已切回正文注入模式', { type: 'success' });
  });

  const themeSegEl = doc.getElementById('fx-theme-seg');
  if (themeSegEl) store.listen(themeSegEl, 'click', (ev) => {
    const btn = ev.target?.closest?.('[data-action="fx-theme-mode"]');
    if (!btn || !themeSegEl.contains(btn)) return;
    const val = btn.getAttribute('data-val') === 'dark' ? 'dark' : 'light';
    applyUnifiedTheme(val, true); syncThemeSeg(p$, val);
  });
  const [resetPosEl, clearCgEl] = [doc.getElementById('fx-reset-panel-pos'), doc.getElementById('fx-set-clear-cg-cache')];
  if (resetPosEl) store.listen(resetPosEl, 'click', (e) => { e.stopPropagation(); fxResetPanelPosition(true); showToast('窗口位置已恢复默认', { type: 'info' }); });
  if (clearCgEl) store.listen(clearCgEl, 'click', (e) => { e.stopPropagation(); clearCgImgCache(); });

  const pickGeneralAppearance = (src) => ({
    panel_height_vh: src.panel_height_vh, panel_opacity: src.panel_opacity, ui_font_size: src.ui_font_size,
    terminal_icon: src.terminal_icon, terminal_icon_angle: src.terminal_icon_angle,
    terminal_ball_size: src.terminal_ball_size, terminal_ball_no_bg: src.terminal_ball_no_bg,
  });

  resetGeneralFn = async () => {
    if (!(await confirmDialog({ title: '恢复默认设置', message: '确定要恢复通用设置的默认设置吗？', danger: true }))) return;
    const [cur, def] = [getFxGlobalConfig(), createDefaultGlobalConfig()];
    await saveFxGlobalConfig({ ...cur, ...pickGeneralAppearance(def) });
    const [panel, phone] = [doc.getElementById('fx-main-panel'), isPhoneViewport()];
    if (phone) { fxResetPanelPosition(false); setPhoneHome(panel); setMobileWindowMode(panel, 'screen', true); }
    else { setDesktopHome(panel); setPcCompanionMode(panel, 'off', true); fxResetPanelPosition(false); }
    rebaseNavStackForLayout({ mode: phone ? 'ios' : 'classic', pcWide: !phone, settingsRoute: true });
    syncHeaderAndViews({ skipEnterAnim: true, preserveFullscreen: true });
    fxApplyPanelPosition({ reload: true });
    await fontSettings.reset();
    await quick?.resetAll();
    initSettingsUI();
    showToast('已恢复默认设置', { type: 'success' });
  };

  resetFeixunFn = async () => {
    if (!(await confirmDialog({ title: '恢复默认设置', message: '确定要恢复飞讯设置的默认设置吗？', danger: true }))) return;
    const [cur, def] = [getFxGlobalConfig(), createDefaultGlobalConfig()];
    const [wasUsingWb, wasHidingInject] = [cur.inject_mode === 'worldbook' || cur.inject_mode === 'both', Boolean(cur.hide_injected_text)];
    const defProactive = {
      enabled: true, mode: 'default', gender_filter: 'all', whitelist: [], blacklist: [],
      affinity_threshold: 50, floor_gap: 6, probability: 30, affinity_weight: true, suppress_streak: true,
      quiet_hours_enabled: true, quiet_start: 0, quiet_end: 8,
    };
    await saveFxGlobalConfig({
      ...def, ...pickGeneralAppearance(cur),
      use_builtin_preset: cur.use_builtin_preset !== false,
      auto_adapt_model: cur.auto_adapt_model !== false,
      jb_enhance: cur.jb_enhance !== false,
      jb_enhance_options: normalizeJbEnhanceOptions(cur.jb_enhance_options),
      fx_custom_api: cur.fx_custom_api || def.fx_custom_api, fx_custom_api_presets: cur.fx_custom_api_presets || {}, proactive: defProactive,
    });
    await saveProactiveConfig({ ...getProactiveConfig(), ...defProactive });
    await resetChatAppearance();
    await syncMainlineWorldbookToggle(true);
    renderAllMainlineSmsCards(true);
    if (wasHidingInject) await toggleHideInjectedText(false);
    if (wasUsingWb) { await removeFeixunWorldbook(); await syncAllPendingFeixunRecords(); }
    initSettingsUI();
    if (uiState.currentChatChar) uiHooks.renderChatMessages(uiState.currentChatChar, false, 1, false);
    showToast('已恢复默认设置', { type: 'success' });
  };

  clearFxCacheFn = async () => {
    await fxClearImageCache(); await refreshChatAppearance();
    if (!uiState.currentChatChar) buildContactList();
    showToast('已清除飞讯图片缓存，正在重新加载...', { type: 'info' });
    await fxPreloadImages(true); fxApplyTerminalIcon();
  };

  initSettingsUI();
}
