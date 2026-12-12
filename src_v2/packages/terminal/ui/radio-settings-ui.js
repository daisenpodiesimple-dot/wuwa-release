/**
 * @file ui/radio-settings-ui.js
 * @description 原生「我 → 设置 → 功能设置 → 先约电台」设置子页控制器（收编至唯一 .fx-header 与 shell-router）
 */

import { DisposableStore, asElement, escHtml } from '../../../shared/utils/dom.js';
import { getHostDoc, getJQ, safeLocalStorage } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import {
  RADIO_AUTO_BGM_INTERVAL_MIN, RADIO_AUTO_BGM_INTERVAL_MAX, RADIO_CONFIG_DEFAULTS,
  RADIO_VOCAL_PREF_VALUES, getRadioConfig, updateRadioConfig, subscribeRadioConfig, normalizeRadioBaseUrl,
} from '../core/radio-config.js';
import { getCatalogState, refreshRemoteCatalog, subscribeRadioCatalog, resetRadioCatalogForTest } from '../core/radio-catalog.js';
import { clearDynamicCoverMeta } from '../core/radio-utils.js';
import { openIdbStore, TERMINAL_IDB_STORES } from '../core/services/idb-kit.js';
import { confirmDialog } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { createSettingsBinder, paintRangeSlider } from './kit/settings-form.js';
import { ensureTerminalRoutesRegistered } from './kit/view-routes.js';
import { getCurrentRoute, goBack, navigateTo } from './shell/shell-router.js';
import { syncHeaderAndViews } from './shell-layout.js';

let depsRef = { getAudioEngine: () => null, getAutoBgm: () => null, getRadioApp: () => null };
let activeBinder = null;
let activeStore = null;
let isApplyingSave = false;

const CATALOG_SOURCE_MAP = { remote: '云端曲库', remote_synced: '云端曲库', r2: '云端曲库', cache: '本地缓存', builtin: '内置曲库', fallback: '内置曲库', curated: '内置曲库' };
const FEATURES_ENTRY_HTML = '<button type="button" class="fx-me-cell" id="fx-me-open-radio"><span class="fx-me-ico is-rose" aria-hidden="true"><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/></svg></span><span class="fx-me-label">电台设置</span><svg class="fx-me-arrow" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg></button>';

export function mountRadioSettingsEntry() {
  const p$ = getJQ();
  if (!p$ || !getHostDoc()) return;
  const $view = p$('#fx-view-set-radio');
  if ($view.length) $view.attr('data-theme', p$('#fx-main-panel').attr('data-theme') || 'light');
  if (!p$('#fx-me-open-radio').length) {
    const $anchor = p$('#fx-me-open-oracle').length ? p$('#fx-me-open-oracle') : p$('#fx-me-open-bounty');
    if ($anchor.length) $anchor.after(FEATURES_ENTRY_HTML);
    else p$('#fx-view-set-features .fx-me-group').first().append(FEATURES_ENTRY_HTML);
  }
  syncFeaturesRadioStatus();
}

export function syncFeaturesRadioStatus() {}

export function syncRadioSetHeaderStatus() {}

function renderCatalogStatus(p$, catalogState) {
  const $box = p$('#fx-radio-catalog-status');
  if (!$box.length) return;
  const st = catalogState || getCatalogState();
  const albums = Array.isArray(st?.albums) ? st.albums.length : 0;
  const tracks = Array.isArray(st?.tracks) ? st.tracks.length : 0;
  const sourceLabel = CATALOG_SOURCE_MAP[st?.source] || '内置曲库';
  const cleanVer = st?.version ? String(st.version).replace(/^v/i, '').replace(/-[a-z0-9_-]+$/i, '') : '';
  const verPart = cleanVer ? `v${escHtml(cleanVer)}` : '默认';
  const statusPart = st?.isRefreshing ? '正在刷新...' : st?.lastError ? `刷新异常：${escHtml(st.lastError)}` : '正常';
  $box.html(`<span class="mm-k">曲库规模</span><b>${albums} 专辑 · ${tracks} 首</b><span class="mm-sep">·</span><span class="mm-k">来源</span><b>${sourceLabel}</b><br><span class="mm-k">版本</span><b>${verPart}</b><span class="mm-sep">·</span><span class="mm-k">状态</span><b>${statusPart}</b>`);
}

export function isRadioSettingsOverlayOpen() {
  if (getCurrentRoute()?.routeId === 'overlay:set-radio') return true;
  if (uiState.activeOverlayView === 'set-radio') return true;
  const el = getHostDoc()?.getElementById?.('fx-view-set-radio');
  return Boolean(el && el.classList.contains('active'));
}

export function closeRadioSettingsOverlay(opts = {}) {
  const p$ = getJQ();
  if (!p$ || !isRadioSettingsOverlayOpen()) return false;
  const $view = p$('#fx-view-set-radio');
  const immediate = Boolean(opts === true || opts?.immediate);

  if (immediate) {
    $view.removeClass('active fx-anim-slide-in fx-anim-slide-back');
    if (uiState.activeOverlayView === 'set-radio') {
      uiState.activeOverlayView = null;
      uiState.overlayReturnView = null;
    }
    return true;
  }

  if (getCurrentRoute()?.routeId === 'overlay:set-radio') {
    return Boolean(goBack());
  }
  if (uiState.activeOverlayView === 'set-radio') {
    uiState.activeOverlayView = null;
    uiState.overlayReturnView = null;
    syncHeaderAndViews();
    return true;
  }
  $view.removeClass('active fx-anim-slide-in fx-anim-slide-back');
  return true;
}

export function fillRadioSettingsUI() {
  const p$ = getJQ();
  if (!p$) return;
  if (activeBinder) {
    activeBinder.sync();
  } else {
    const cfg = getRadioConfig();
    const interval = Math.max(RADIO_AUTO_BGM_INTERVAL_MIN, Math.min(RADIO_AUTO_BGM_INTERVAL_MAX, Number(cfg.autoBgmInterval) || 4));
    const volPct = Math.round(Math.max(0, Math.min(1, Number.isFinite(cfg.volume) ? cfg.volume : 0.85)) * 100);
    p$('#fx-radio-cfg-auto').prop('checked', Boolean(cfg.autoBgmEnabled));
    p$('#fx-radio-cfg-island').prop('checked', cfg.islandEnabled !== false);
    p$('#fx-radio-cfg-interval').val(interval);
    p$('#val-radiointerval').val(interval);
    p$('#fx-radio-cfg-volume').val(volPct);
    p$('#val-radiovolume').val(volPct);
    p$('#fx-radio-cfg-r2url').val(cfg.r2BaseUrl || RADIO_CONFIG_DEFAULTS.r2BaseUrl);
    p$('#fx-radio-cfg-customurl').val(cfg.customBaseUrl || '');
    p$('#fx-view-set-radio input[type="range"]').each(function () { paintRangeSlider(this); });
  }
  renderCatalogStatus(p$, getCatalogState());
  syncFeaturesRadioStatus();
}

export function openRadioSettingsView(opts = {}) {
  const p$ = getJQ();
  if (!p$) return;
  mountRadioSettingsEntry();
  ensureTerminalRoutesRegistered();
  const from = (typeof opts === 'string' ? opts : opts?.from) === 'radio' ? 'radio' : 'settings';
  const params = typeof opts === 'object' && opts !== null ? { ...opts, from } : { from };
  fillRadioSettingsUI();
  const scrollEl = p$('#fx-view-set-radio .fx-set-sub-scroll')[0];
  if (scrollEl) scrollEl.scrollTop = 0;
  if (uiState.activeOverlayView === 'set-features') {
    uiState.overlayReturnView = 'set-features';
  }
  navigateTo('overlay:set-radio', params);
  if (!p$('#fx-view-set-radio').hasClass('active')) {
    syncHeaderAndViews();
  }
}

function clampInt(val, min, max, fallback) {
  const n = parseInt(val, 10);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

function createRadioSettingsBinder(viewEl, store) {
  return createSettingsBinder({
    root: viewEl,
    doc: getHostDoc(),
    defaults: () => ({ ...RADIO_CONFIG_DEFAULTS, customBaseUrl: '' }),
    load: () => getRadioConfig(),
    save: (next, changedKey) => {
      const patch = {
        autoBgmEnabled: Boolean(next.autoBgmEnabled),
        autoBgmInterval: clampInt(next.autoBgmInterval, RADIO_AUTO_BGM_INTERVAL_MIN, RADIO_AUTO_BGM_INTERVAL_MAX, 4),
        autoBgmVocalPref: RADIO_VOCAL_PREF_VALUES.includes(next.autoBgmVocalPref) ? next.autoBgmVocalPref : 'auto',
        islandEnabled: Boolean(next.islandEnabled),
        volume: Math.max(0, Math.min(1, Number.isFinite(Number(next.volume)) ? Number(next.volume) : 0.85)),
        mediaSource: ['r2', 'custom', 'local'].includes(next.mediaSource) ? next.mediaSource : 'r2',
      };
      if (changedKey === 'r2BaseUrl' || changedKey === '*') patch.r2BaseUrl = normalizeRadioBaseUrl(next.r2BaseUrl) || RADIO_CONFIG_DEFAULTS.r2BaseUrl;
      if (changedKey === 'customBaseUrl' || changedKey === '*') patch.customBaseUrl = normalizeRadioBaseUrl(next.customBaseUrl || '');
      isApplyingSave = true;
      try {
        const saved = updateRadioConfig(patch);
        if (changedKey === 'volume' || changedKey === '*') depsRef.getAudioEngine()?.setVolume?.(saved.volume, { persist: false });
        if (['mediaSource', 'r2BaseUrl', 'customBaseUrl', '*'].includes(changedKey)) depsRef.getAudioEngine()?.reloadCurrentSource?.();
        if (changedKey === 'r2BaseUrl' || changedKey === 'customBaseUrl') activeBinder?.sync(saved);
        syncFeaturesRadioStatus();
      } finally {
        isApplyingSave = false;
      }
    },
    fields: {
      autoBgmEnabled: { type: 'checkbox', selector: '#fx-radio-cfg-auto' },
      autoBgmInterval: {
        type: 'range', selector: '#fx-radio-cfg-interval', numberSelector: '#val-radiointerval',
        min: RADIO_AUTO_BGM_INTERVAL_MIN, max: RADIO_AUTO_BGM_INTERVAL_MAX, step: 1, defaultValue: RADIO_CONFIG_DEFAULTS.autoBgmInterval,
      },
      autoBgmVocalPref: { type: 'seg', selector: '#fx-radio-seg-vocal', hiddenSelector: '#fx-radio-cfg-vocal', defaultValue: RADIO_CONFIG_DEFAULTS.autoBgmVocalPref },
      islandEnabled: { type: 'checkbox', selector: '#fx-radio-cfg-island' },
      volume: {
        type: 'range', selector: '#fx-radio-cfg-volume', numberSelector: '#val-radiovolume',
        min: 0, max: 100, step: 1, defaultValue: 85,
        transformLoad: (v) => Math.round(Math.max(0, Math.min(1, Number.isFinite(Number(v)) ? Number(v) : 0.85)) * 100),
        transformSave: (v) => Math.max(0, Math.min(1, Math.round(Number(v)) / 100)),
        onInput: (domVal) => depsRef.getAudioEngine()?.setVolume?.(Math.max(0, Math.min(1, Number(domVal) / 100)), { persist: false }),
      },
      mediaSource: {
        type: 'seg', selector: '#fx-radio-seg-source', hiddenSelector: '#fx-radio-cfg-source',
        defaultValue: RADIO_CONFIG_DEFAULTS.mediaSource, toggleTarget: '#fx-radio-r2url-field',
        visibleWhen: (s) => (s.mediaSource || 'r2') === 'r2', visibleDisplay: 'flex',
      },
      r2BaseUrl: { type: 'text', selector: '#fx-radio-cfg-r2url', trim: true, defaultValue: RADIO_CONFIG_DEFAULTS.r2BaseUrl },
      customBaseUrl: {
        type: 'text', selector: '#fx-radio-cfg-customurl', trim: true, defaultValue: '',
        toggleTarget: '#fx-radio-customurl-field', visibleWhen: (s) => s.mediaSource === 'custom', visibleDisplay: 'flex',
      },
    },
    disposables: store,
  });
}

async function handleClearRadioCache(p$, btn) {
  const ok = await confirmDialog({ title: '清除缓存', message: '确定清除本地缓存的曲库清单与媒体缓存吗？', confirmText: '确定', cancelText: '取消' });
  if (!ok) return;
  if (btn) btn.disabled = true;
  try {
    await openIdbStore(TERMINAL_IDB_STORES.RADIO_CATALOG).clear().catch(() => false);
    try {
      const ls = safeLocalStorage();
      ls?.removeItem('wuwa_radio_catalog_meta_v2');
      ls?.removeItem('wuwa_radio_catalog_data_v2');
    } catch { /* ignore */ }
    clearDynamicCoverMeta();
    resetRadioCatalogForTest();
    depsRef.getAudioEngine()?.reloadCurrentSource?.(true);
    renderCatalogStatus(p$, getCatalogState());
    uiHooks.syncDiscoverRadioPill?.();
    showToast('已清除电台本地缓存', { type: 'success' });
  } finally {
    if (btn) btn.disabled = false;
  }
}

export function bindRadioSettingsEvents({ getAudioEngine, getAutoBgm, getRadioApp, disposables } = {}) {
  depsRef = {
    getAudioEngine: typeof getAudioEngine === 'function' ? getAudioEngine : () => null,
    getAutoBgm: typeof getAutoBgm === 'function' ? getAutoBgm : () => null,
    getRadioApp: typeof getRadioApp === 'function' ? getRadioApp : () => null,
  };
  mountRadioSettingsEntry();
  const p$ = getJQ();
  const viewEl = getHostDoc()?.getElementById?.('fx-view-set-radio') || p$?.('#fx-view-set-radio')?.[0] || null;
  if (!p$ || !viewEl) return;

  activeStore?.dispose();
  const store = new DisposableStore();
  activeStore = store;
  if (disposables?.add) disposables.add(() => {
    if (activeStore === store) { activeStore = null; activeBinder = null; }
    store.dispose();
  });

  activeBinder = createRadioSettingsBinder(viewEl, store);
  activeBinder.sync();

  // 阻止步进点击冒泡到 #fx-main-panel 遗留委托引发双倍步进
  store.listen(viewEl, 'click', (ev) => { if (asElement(ev.target)?.closest?.('.fx-num-up, .fx-num-dn')) ev.stopPropagation(); });

  store.listen(viewEl.querySelector('#fx-radio-btn-refresh'), 'click', async (ev) => {
    const btn = ev.currentTarget;
    if (btn) btn.disabled = true;
    try {
      const res = await refreshRemoteCatalog({ force: true });
      renderCatalogStatus(p$, getCatalogState());
      uiHooks.syncDiscoverRadioPill?.();
      if (res?.updated) showToast(`曲库已更新，共 ${res?.state?.tracks?.length || 0} 首曲目`, { type: 'success' });
      else if (!res?.error) showToast('当前已是最新曲库', { type: 'info' });
      else showToast(res.error || '刷新未获取到更新，已保留当前曲库', { type: 'warning' });
    } finally { if (btn) btn.disabled = false; }
  });

  store.listen(viewEl.querySelector('#fx-radio-btn-clear-cache'), 'click', (ev) => { handleClearRadioCache(p$, ev.currentTarget).catch(() => {}); });

  store.listen(viewEl.querySelector('#fx-radio-btn-test-pick'), 'click', async (ev) => {
    const autoBgm = depsRef.getAutoBgm();
    if (!autoBgm || typeof autoBgm.triggerManualPick !== 'function') { showToast('电台尚未初始化完成', { type: 'warning' }); return; }
    const btn = ev.currentTarget;
    const origText = btn ? btn.textContent : '';
    if (btn) { btn.disabled = true; btn.textContent = '选曲中...'; }
    try {
      const res = await autoBgm.triggerManualPick();
      if (res?.ok && res.track) {
        const cnt = Array.isArray(res.tracks) ? res.tracks.length : 1;
        showToast(`已匹配配乐：${res.track.title}${cnt > 1 ? ` 等 ${cnt} 首` : ''}`, { type: 'success' });
        return;
      }
      if (res?.reason === 'queue_full') showToast('排队任务已满，请稍后再试', { type: 'warning' });
      else if (res?.reason === 'busy') showToast('正在挑选配乐中，请稍候', { type: 'info' });
      else if (res?.reason === 'empty_catalog') showToast('当前曲库为空，无法选曲', { type: 'warning' });
      else if (!res?.notified && res?.reason !== 'cancelled') showToast(res?.error || res?.reason || '未选到匹配曲目', { type: 'warning' });
    } finally { if (btn) { btn.disabled = false; btn.textContent = origText; } }
  });

  store.listen(viewEl.querySelector('#fx-reset-radio-defaults'), 'click', async () => {
    const ok = await confirmDialog({ title: '恢复默认设置', message: '确定将电台设置恢复为默认值吗？', danger: true, confirmText: '确定', cancelText: '取消' });
    if (!ok) return;
    if (activeBinder) await activeBinder.reset();
    else { updateRadioConfig({ ...RADIO_CONFIG_DEFAULTS, customBaseUrl: '' }); fillRadioSettingsUI(); }
    showToast('电台设置已恢复默认', { type: 'success' });
  });

  store.add(subscribeRadioConfig(() => {
    syncFeaturesRadioStatus();
    if (!isApplyingSave && p$('#fx-view-set-radio').hasClass('active')) fillRadioSettingsUI();
  }));
  store.add(subscribeRadioCatalog((st) => { renderCatalogStatus(p$, st); uiHooks.syncDiscoverRadioPill?.(); }));
  renderCatalogStatus(p$, getCatalogState());
}
