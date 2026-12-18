/**
 * @file ui/shell/lazy-mount.js
 * @description 终端首屏静态 DOM 按需懒挂载控制器（设置页 / 弹窗 / 四大发现子应用 / 电台 / CG 样式按需注入与幂等绑定）
 */

import { DisposableStore, asElement } from '../../../../shared/utils/dom.js';
import { getHostDoc, getJQ } from '../../core/host-env.js';
import { uiState, uiHooks } from '../../core/state.js';
import { cgState, fetchCgMap } from '../../core/cg-store.js';
import { getCatalogCounts } from '../../core/radio-catalog.js';
import * as stylesBundle from '../styles-bundle.js';
import {
  modalsHtml, getSettingsViewHtml, getDiscoverPlaceholderHtml, getFeaturesPlaceholderHtml,
} from '../templates/index.js';
import { bindSettingsModalsEvents } from '../settings-modals-ui.js';
import { bindChatAppearance } from '../chat-appearance.js';
import { bindApiAndSummaryModalsEvents } from '../api-summary-modals-ui.js';
import { bindGroupModalsEvents } from '../group-modals-ui.js';
import { bindMeTabEvents } from '../me-tab-ui.js';
import { mountAndBindMomentsUI, openMomentsSubView, updateDiscoverBadge } from '../moments-tab-ui.js';
import mobileHomeHtml from './mobile-home.html';
import classicTabsHtml from './classic-tabs.html';
import { mountAndBindForumUI, openForumSubView } from '../forum-tab-ui.js';
import { mountAndBindBountyUI, openBountySubView } from '../bounty-tab-ui.js';
import { mountAndBindOracleUI, refreshOracleDiscoverDot } from '../oracle-tab-ui.js';
import { bindMomentsSettingsEvents } from '../moments-settings-ui.js';
import { bindForumSettingsEvents } from '../forum-settings-ui.js';
import { bindBountySettingsEvents } from '../bounty-settings-ui.js';
import { bindOracleSettingsEvents } from '../oracle-settings-ui.js';

const DISCOVER_ORDER = ['.fx-discover-moments-group', '.fx-discover-forum-group', '.fx-discover-bounty-group', '.fx-discover-oracle-group', '.fx-discover-radio-group'];
const DISCOVER_SUBAPPS = {
  moments: { ph: ['.fx-discover-moments-group'], mount: mountAndBindMomentsUI, bindSet: bindMomentsSettingsEvents },
  forum: { ph: ['.fx-discover-forum-group'], mount: mountAndBindForumUI, bindSet: bindForumSettingsEvents },
  bounty: { ph: ['.fx-discover-bounty-group'], mount: mountAndBindBountyUI, bindSet: bindBountySettingsEvents },
  oracle: { ph: ['.fx-discover-oracle-group', '#fx-me-open-oracle'], mount: mountAndBindOracleUI, bindSet: bindOracleSettingsEvents },
};
const ROUTE_TO_APP = {
  'discover:moments': 'moments', 'overlay:set-moments': 'moments', 'discover:forum': 'forum', 'overlay:set-forum': 'forum',
  'discover:bounty': 'bounty', 'overlay:set-bounty': 'bounty', 'discover:oracle': 'oracle', 'overlay:set-oracle': 'oracle',
  'radio:main': 'radio', 'overlay:set-radio': 'radio', 'cg:main': 'cg',
};

const CLICK_ROUTE_PRELOAD = [
  ['#fx-me-open-general, #fx-me-open-feixun, [data-open-fx-settings]', 'overlay:set-general'],
  ['#fx-me-open-features', 'overlay:set-features'],
  ['#fx-api-btn, [data-open-fx-api]', 'overlay:api'],
  ['#fx-me-open-about', 'overlay:about'],
  ['#fx-show-add-char', 'feixun:add-char'],
  ['#fx-me-open-moments, [data-open-moments-settings]', 'overlay:set-moments'],
  ['#fx-me-open-forum, [data-open-forum-settings]', 'overlay:set-forum'],
  ['#fx-me-open-bounty, [data-open-bounty-settings]', 'overlay:set-bounty'],
  ['#fx-me-open-oracle', 'overlay:set-oracle'],
  ['#fx-me-open-radio, [data-open-radio-settings]', 'overlay:set-radio'],
];

const MODAL_TRIGGER_SEL = '#fx-show-create-group, #fx-group-mgr-btn, .fx-ci-more-btn, #fx-summary-btn, #fx-me-sig-btn, #fx-char-tags-btn';

/**
 * 创建终端按需懒挂载控制器（所有状态随 disposables.dispose 彻底归零）
 */
export function createLazyMountController({ disposables, radioWiring, syncHeaderAndViews }) {
  const mountedApps = new Set();
  const mountedSettings = new Set();
  let [modalsMounted, settingsCoreBound, apiBound, aboutBound] = [false, false, false, false];
  let [discoverPlaceholdersDone, featuresPlaceholdersDone] = [false, false];
  let chatAppearanceStore = null;

  const syncMountedScopesTheme = () => {
    const p$ = getJQ();
    if (p$) p$('#fx-main-panel .fx-set-scope, #fx-view-radio').attr('data-theme', cgState.theme === 'dark' ? 'dark' : 'light');
  };

  function bindChatAppearanceSafe() {
    if (chatAppearanceStore) chatAppearanceStore.dispose();
    chatAppearanceStore = new DisposableStore();
    bindChatAppearance(chatAppearanceStore);
  }

  function reorderDiscoverList(doc) {
    const listEl = doc?.querySelector?.('#fx-view-discover .fx-discover-list');
    if (!listEl) return;
    for (const sel of DISCOVER_ORDER) {
      const grp = listEl.querySelector(sel);
      if (grp) listEl.appendChild(grp);
    }
  }

  const removePlaceholder = (doc, sel) => doc?.querySelectorAll?.(`${sel}[data-lazy-placeholder="1"]`)?.forEach((el) => el.remove());

  function ensureModalsMounted() {
    if (modalsMounted) return;
    const [p$, doc] = [getJQ(), getHostDoc()];
    if (!p$ || !doc || !p$('#fx-main-panel').length) return;
    modalsMounted = true;
    stylesBundle.ensureSubAppStyle?.('modals');
    if (!doc.getElementById('fx-group-modal')) p$('#fx-main-panel').append(modalsHtml);
    syncMountedScopesTheme();
    bindGroupModalsEvents(disposables);
  }

  function insertSettingsView(viewKey) {
    const [p$, doc] = [getJQ(), getHostDoc()];
    if (!p$ || !doc || mountedSettings.has(viewKey)) return;
    mountedSettings.add(viewKey);
    const html = getSettingsViewHtml(viewKey, doc);
    if (html) p$('#fx-bottom-tabs').before(html);
  }

  function ensureSettingsMounted(viewKey) {
    if (!viewKey) return;
    stylesBundle.ensureSubAppStyle?.('settings');
    if (viewKey === 'set-general' || viewKey === 'set-feixun') {
      insertSettingsView('set-general');
      insertSettingsView('set-feixun');
      ensureModalsMounted();
      syncMountedScopesTheme();
      if (!settingsCoreBound) {
        settingsCoreBound = true;
        bindSettingsModalsEvents(disposables);
        bindChatAppearanceSafe();
      }
      return;
    }
    insertSettingsView(viewKey);
    syncMountedScopesTheme();
    if (viewKey === 'api' && !apiBound) { apiBound = true; bindApiAndSummaryModalsEvents(disposables); }
    else if (viewKey === 'about' && !aboutBound) { aboutBound = true; bindMeTabEvents(disposables); }
  }

  function prepareRadioMount() {
    const doc = getHostDoc();
    mountedApps.add('radio');
    stylesBundle.ensureSubAppStyle?.('radio');
    ensureSettingsMounted('set-radio');
    removePlaceholder(doc, '.fx-discover-radio-group');
    removePlaceholder(doc, '#fx-me-open-radio');
  }

  function ensureAppMounted(appKey) {
    const doc = getHostDoc();
    if (appKey === 'cg') { stylesBundle.ensureSubAppStyle?.('cg'); fetchCgMap().catch(() => {}); return; }
    if (mountedApps.has(appKey)) return;
    if (appKey === 'radio') {
      prepareRadioMount();
      radioWiring?.ensureUiMounted?.();
    } else {
      const spec = DISCOVER_SUBAPPS[appKey];
      if (!spec) return;
      mountedApps.add(appKey);
      stylesBundle.ensureSubAppStyle?.(appKey);
      stylesBundle.ensureSubAppStyle?.('settings');
      spec.ph.forEach((s) => removePlaceholder(doc, s));
      spec.mount(disposables);
      spec.bindSet(disposables);
    }
    syncMountedScopesTheme();
    reorderDiscoverList(doc);
  }

  function ensureDiscoverPlaceholders() {
    if (discoverPlaceholdersDone) return;
    const [p$, doc] = [getJQ(), getHostDoc()];
    const $disc = p$?.('#fx-view-discover');
    if (!$disc?.length || !doc) return;
    discoverPlaceholdersDone = true;
    $disc.find('.fx-discover-empty').remove();
    let $list = $disc.find('.fx-discover-list');
    if (!$list.length) { $disc.append('<div class="fx-discover-list"></div>'); $list = $disc.find('.fx-discover-list'); }
    for (const [k, btnId] of [['moments', 'fx-discover-open-moments'], ['forum', 'fx-discover-open-forum'], ['bounty', 'fx-discover-open-bounty'], ['oracle', 'fx-discover-open-oracle'], ['radio', 'fx-discover-open-radio']]) {
      if (!doc.getElementById(btnId)) { const h = getDiscoverPlaceholderHtml(k, doc); if (h) $list.append(h); }
    }
    reorderDiscoverList(doc);
    updateDiscoverBadge();
    refreshOracleDiscoverDot();
    if (!mountedApps.has('radio')) {
      const cnt = getCatalogCounts().trackCount;
      const lbl = doc.getElementById('fx-discover-radio-now');
      if (lbl) lbl.textContent = cnt > 0 ? `${cnt} 首` : '先约电台';
    } else uiHooks.syncDiscoverRadioPill?.();
  }

  function ensureFeaturesPlaceholders() {
    if (featuresPlaceholdersDone) return;
    const doc = getHostDoc();
    if (!doc) return;
    featuresPlaceholdersDone = true;
    const bountyBtn = doc.getElementById('fx-me-open-bounty');
    if (!doc.getElementById('fx-me-open-oracle') && bountyBtn) bountyBtn.insertAdjacentHTML('afterend', getFeaturesPlaceholderHtml('oracle', doc));
    const anchor = doc.getElementById('fx-me-open-oracle') || bountyBtn;
    if (!doc.getElementById('fx-me-open-radio') && anchor) anchor.insertAdjacentHTML('afterend', getFeaturesPlaceholderHtml('radio', doc));
  }

  function ensureRouteMounted(routeId) {
    if (!routeId) return;
    if (routeId === 'mobile:home') {
      const doc = getHostDoc();
      if (!doc.getElementById('fx-view-home')) doc.getElementById('fx-view-list')?.insertAdjacentHTML('beforebegin', mobileHomeHtml);
      return;
    }
    if (routeId === 'feixun:add-char') { stylesBundle.ensureSubAppStyle?.('modals'); return; }
    if (routeId === 'discover:main') { ensureDiscoverPlaceholders(); return; }
    if (routeId === 'overlay:set-features') {
      stylesBundle.ensureSubAppStyle?.('settings');
      ensureFeaturesPlaceholders();
      return;
    }
    if (ROUTE_TO_APP[routeId]) { ensureAppMounted(ROUTE_TO_APP[routeId]); return; }
    if (routeId.startsWith('overlay:')) ensureSettingsMounted(routeId.slice(8));
  }

  const panelEl = getHostDoc()?.getElementById?.('fx-main-panel');
  // 底栏也是各子页面的插入位置和未读角标的挂载点，切换桌面时只改变可见性。
  const tabs = panelEl?.querySelector?.('#fx-bottom-tabs');
  if (tabs && !tabs.firstElementChild) tabs.innerHTML = classicTabsHtml;
  if (panelEl && disposables) {
    disposables.listen(panelEl, 'click', (ev) => {
      const target = asElement(ev.target);
      if (!target) return;
      const ph = target.closest('[data-lazy-placeholder="1"]');
      if (ph && panelEl.contains(ph)) {
        ev.preventDefault();
        ev.stopPropagation();
        const phRoutes = [
          ['#fx-discover-open-moments', () => { ensureAppMounted('moments'); openMomentsSubView().catch(() => {}); }],
          ['#fx-discover-open-forum', () => { ensureAppMounted('forum'); openForumSubView().catch(() => {}); }],
          ['#fx-discover-open-bounty', () => { ensureAppMounted('bounty'); openBountySubView(); }],
          ['#fx-discover-open-oracle', () => { ensureAppMounted('oracle'); Object.assign(uiState, { activeOverlayView: null, activeRootTab: 'discover', activeDiscoverSubView: 'oracle' }); syncHeaderAndViews(); }],
          ['#fx-discover-open-radio', () => { ensureAppMounted('radio'); uiHooks.openRadioView?.('discover'); }],
          ['#fx-me-open-oracle', () => { ensureAppMounted('oracle'); uiHooks.openOracleSettingsView?.(); }],
          ['#fx-me-open-radio', () => { ensureAppMounted('radio'); uiHooks.openRadioSettingsView?.({ from: 'settings' }); }],
        ];
        for (const [sel, go] of phRoutes) if (target.closest(sel)) { go(); break; }
        return;
      }
      if (target.closest(MODAL_TRIGGER_SEL)) ensureModalsMounted();
      for (const [sel, rId] of CLICK_ROUTE_PRELOAD) {
        if (target.closest(sel)) { ensureRouteMounted(rId); break; }
      }
    }, { capture: true });
  }

  disposables?.add?.(() => { chatAppearanceStore?.dispose?.(); chatAppearanceStore = null; mountedApps.clear(); mountedSettings.clear(); });
  bindChatAppearanceSafe();
  return { ensureRouteMounted, ensureAppMounted, ensureModalsMounted, prepareRadioMount };
}
