/**
 * @file index.js
 * @description 浪潮状态栏 V2 独立脚本装配入口（Shadow DOM 楼层注入、原地展开、事件委托与幂等生命周期）
 */

import { ALLOWED_GLOBAL_KEYS } from '../../shared/contracts/registry.js';
import { getHostWindow, mountSingletonRuntime } from '../../shared/bridge/host.js';
import { DisposableStore, escHtml } from '../../shared/utils/dom.js';
import { getShadowRoot, getSbRoot, q, qa, byId } from './core/dom-scope.js';
import { createFloorInjector } from './core/floor-injector.js';
import { bindHeaderInteractions, clearHeaderInteractionState, createActionDelegates } from './core/action-handlers.js';
import { dispatchOpenPlotTrail } from './core/plot-entry.js';
import * as settings from './core/state-settings.js';
import { openPortraitDB, loadAllCustomPortraits } from './core/portrait-db.js';
import { bindPortraitResize, matchPortrait, portraitToBlobUrl, predecodePortrait } from './core/portrait-pool-edges.js';
import * as mvuMain from './core/mvu-editors.js';
import * as profile from './core/profile-store.js';
import tokensThemeCss from './ui/styles/00-tokens-theme.css';
import dockHeaderCss from './ui/styles/01-dock-header.css';
import panelsContentCss from './ui/styles/02-panels-content.css';
import portraitFloatingCss from './ui/styles/03-portrait-floating.css';
import editModalCss from './ui/styles/04-edit-modal.css';
import templateHtml from './ui/template.html';
import { renderHeader, syncHeaderLayoutMode, resetHeaderDockState } from './ui/header-dock.js';
import { renderUserTab, renderStoryTab } from './ui/tab-user-story.js';
import { renderCharsTab, syncPortraitActive, isBondChar, disposeCharsTab } from './ui/tab-chars.js';
import * as optSettings from './ui/tab-opt-settings.js';
import { createFloatingHud } from './ui/floating-hud.js';
import { disposeEditModal } from './ui/edit-modal.js';

const { state } = settings;
const THEME_LIST = ['theme-blue', 'theme-purple', 'theme-pink', 'theme-slate', 'theme-green', 'theme-yellow'];
const PREWARM_TABS = ['page-user', 'page-story', 'page-chars', 'page-opt', 'page-settings'];
const TAB_THEME_DEFAULT = { 'page-user': 'theme-blue', 'page-story': 'theme-purple', 'page-chars': 'theme-pink', 'page-opt': 'theme-green', 'page-settings': 'theme-yellow' };
const READY_KEY = ALLOWED_GLOBAL_KEYS.WUWA_STATUS_BAR_READY || '__WUWA_STATUS_BAR_READY__';
const FULL_CSS_TEXT = `${tokensThemeCss}\n${dockHeaderCss}\n${panelsContentCss}\n${portraitFloatingCss}\n${editModalCss}`;

let disposables = null, floorInjector = null, floatingHud = null, isDisposed = false, mountSeq = 0;
let idlePrewarmHandle = null, idlePrewarmUsesRic = false, didInitialPrewarm = false, lastNavIndicatorWidth = -1;

const syncGearActive = (active) => byId('gear-settings-btn')?.classList.toggle('active', Boolean(active));
const syncFloatBtnActive = (isOpen) => { state.isFloatHudOpen = Boolean(isOpen); byId('btn-toggle-float')?.classList.toggle('active', state.isFloatHudOpen); };

function syncHostVisualFlags() {
  const hostEl = getShadowRoot()?.host;
  const sbRoot = getSbRoot();
  let activeTheme = '';
  if (sbRoot) {
    for (const cls of THEME_LIST) {
      const has = sbRoot.classList.contains(cls);
      if (has) activeTheme = cls;
      hostEl?.classList.toggle(cls, has);
    }
  }
  if (hostEl) hostEl.classList.toggle('light-mode', !state.isDarkMode);
  if (activeTheme) floatingHud?.setTheme?.(activeTheme);
  else if (floatingHud?.isOpen?.()) floatingHud?.setTheme?.('theme-blue');
}

function applyThemeClass(themeClass) {
  const valid = THEME_LIST.includes(themeClass) ? themeClass : 'theme-blue';
  for (const target of [getSbRoot(), getShadowRoot()?.host]) {
    if (!target) continue;
    target.classList.remove(...THEME_LIST);
    target.classList.add(valid);
  }
  floatingHud?.setTheme?.(valid);
}

/**
 * 同步导航分段滑块位置与显隐（收起态或设置页自动淡隐）
 */
export function syncNavIndicator() {
  const card = q('.tide-card'), nav = q('.tide-nav');
  const ind = /** @type {HTMLElement | null} */ (nav?.querySelector('.nav-indicator') || null);
  if (!nav || !ind) return;
  const activeBtn = /** @type {HTMLElement | null} */ (nav.querySelector('.nav-btn.active'));
  const show = Boolean(card?.classList.contains('expanded') && !byId('page-settings')?.classList.contains('active') && activeBtn);
  const width = show ? activeBtn.offsetWidth : 0;
  if (!show || !Number.isFinite(width) || width <= 0) {
    ind.style.opacity = '0';
    ind.classList.remove('is-visible');
    nav.classList.remove('has-indicator');
    return;
  }
  const left = Number.isFinite(activeBtn.offsetLeft) ? activeBtn.offsetLeft : 0;
  nav.classList.add('has-indicator');
  if (Math.abs(width - lastNavIndicatorWidth) > 0.5 || !ind.style.width) {
    lastNavIndicatorWidth = width;
    ind.style.width = `${width}px`;
  }
  ind.style.transform = `translateX(${left}px)`;
  ind.style.opacity = '1';
  ind.classList.add('is-visible');
}

function activateTabPage(id) {
  const targetPage = byId(id);
  for (const p of qa('.tab-page')) if (p !== targetPage) p.classList.remove('active');
  if (targetPage && !targetPage.classList.contains('active')) targetPage.classList.add('active');
}

function collapseCard(card) {
  card.classList.remove('expanded');
  for (const b of qa('.nav-btn')) b.classList.remove('active');
  syncGearActive(false);
  syncUiChromeState();
}

function showTabRenderError(tabId, err) {
  const pageEl = byId(tabId);
  if (pageEl) pageEl.innerHTML = `<div style="padding:20px;color:#f87171;font-size:12px">UI Error: ${escHtml(err?.message || err)}</div>`;
}

const TAB_RENDERERS = {
  'page-user': (sd) => renderUserTab(sd),
  'page-story': (sd) => renderStoryTab(sd),
  'page-chars': (sd) => renderCharsTab(sd),
  'page-opt': () => optSettings.renderOptTab(),
  'page-settings': () => optSettings.renderSettingsTab(),
};

function doRenderTab(tabId, sd) {
  try {
    const p = TAB_RENDERERS[tabId]?.(sd);
    state.tabRendered[tabId] = true;
    syncHostVisualFlags();
    if (p && typeof p.catch === 'function') p.catch((err) => showTabRenderError(tabId, err));
  } catch (err) {
    showTabRenderError(tabId, err);
  }
}

function cancelIdlePrewarm() {
  if (idlePrewarmHandle == null) return;
  const cic = getHostWindow()?.cancelIdleCallback || (typeof cancelIdleCallback === 'function' ? cancelIdleCallback : null);
  if (idlePrewarmUsesRic) { try { cic?.(idlePrewarmHandle); } catch { /* ignore */ } }
  else clearTimeout(idlePrewarmHandle);
  idlePrewarmHandle = null;
  idlePrewarmUsesRic = false;
}

async function prewarmActivePortrait(charName, seq) {
  try {
    const url = await matchPortrait(charName);
    if (isDisposed || seq !== mountSeq || !url) return;
    const blobUrl = await portraitToBlobUrl(url);
    if (isDisposed || seq !== mountSeq) return;
    await predecodePortrait(blobUrl || url);
  } catch { /* ignore */ }
}

function scheduleIdlePrewarm(sd) {
  cancelIdlePrewarm();
  if (isDisposed || PREWARM_TABS.every((id) => state.tabRendered[id])) return;
  const myMountSeq = mountSeq;
  const runPrewarm = () => {
    idlePrewarmHandle = null;
    idlePrewarmUsesRic = false;
    if (isDisposed || myMountSeq !== mountSeq) return;
    const data = sd || mvuMain.getData();
    let didRenderChars = false;
    for (const tabId of PREWARM_TABS) {
      if (!isDisposed && !state.tabRendered[tabId]) {
        doRenderTab(tabId, data);
        if (tabId === 'page-chars' && state.tabRendered['page-chars']) didRenderChars = true;
      }
    }
    if (!didRenderChars && !isDisposed && state.showCharPortrait && state.currentActiveChar) {
      void prewarmActivePortrait(state.currentActiveChar, myMountSeq);
    }
  };
  const ric = getHostWindow()?.requestIdleCallback || (typeof requestIdleCallback === 'function' ? requestIdleCallback : null);
  idlePrewarmUsesRic = typeof ric === 'function';
  idlePrewarmHandle = idlePrewarmUsesRic ? ric(runPrewarm, { timeout: 600 }) : setTimeout(runPrewarm, 180);
}

function syncUiChromeState() {
  syncNavIndicator();
  syncPortraitActive();
  const activeChar = q('.tide-card')?.classList.contains('expanded') && byId('page-chars')?.classList.contains('active') ? state.currentActiveChar : null;
  for (const c of qa('#head-party .ww-party-chip, #head-party .party-chip')) c.classList.toggle('is-active', Boolean(activeChar && c.dataset?.char === activeChar));
}

export function render(forcedData) {
  try {
    const sd = forcedData || mvuMain.getData();
    renderHeader(sd);
    const settingsReady = Boolean(state.tabRendered['page-settings']);
    settings.markAllTabsDirty();
    if (settingsReady) state.tabRendered['page-settings'] = true;
    const activeTabId = q('.tab-page.active')?.id;
    if (activeTabId && !(activeTabId === 'page-settings' && settingsReady)) doRenderTab(activeTabId, sd);
    syncHostVisualFlags();
    const isExpanded = Boolean(q('.tide-card')?.classList.contains('expanded'));
    if (isExpanded) syncNavIndicator();
    floatingHud?.update(sd);
    const isHostVisible = floorInjector?.getMountHost()?.style.display !== 'none';
    if (isExpanded || (!didInitialPrewarm && isHostVisible)) {
      if (isHostVisible) didInitialPrewarm = true;
      scheduleIdlePrewarm(sd);
    }
  } catch (e) { console.error('[StatusBar] Render Error:', e); }
}

export function switchTab(id = 'page-user', btn = null, theme = '', opts = {}) {
  const card = q('.tide-card');
  if (!card) return;
  const targetBtn = /** @type {HTMLElement | null} */ (btn || q(`.nav-btn[data-tab="${id}"]`));
  const collapse = !opts?.forceExpand && Boolean(targetBtn?.classList.contains('active')) && card.classList.contains('expanded');
  state.lastActiveTabBtn = targetBtn;
  if (collapse) { collapseCard(card); return; }
  activateTabPage(id);
  for (const b of qa('.nav-btn')) if (b !== targetBtn) b.classList.remove('active');
  const baseTheme = theme || targetBtn?.dataset?.theme || TAB_THEME_DEFAULT[id] || 'theme-blue';
  applyThemeClass(id === 'page-chars' && state.charSubTab === 'companion' ? 'theme-slate' : baseTheme);
  syncGearActive(false);
  if (!state.tabRendered[id]) doRenderTab(id, mvuMain.getData());
  card.classList.add('expanded');
  targetBtn?.classList.add('active');
  syncUiChromeState();
}

export function openSettings(e) {
  if (e) e.stopPropagation();
  const card = q('.tide-card');
  const gear = byId('gear-settings-btn');
  if (!card) return;
  state.lastActiveTabBtn = null;
  if (gear?.classList.contains('active') && card.classList.contains('expanded')) { collapseCard(card); return; }
  activateTabPage('page-settings');
  for (const b of qa('.nav-btn')) b.classList.remove('active');
  applyThemeClass('theme-yellow');
  card.classList.add('expanded');
  syncGearActive(true);
  if (!state.tabRendered['page-settings']) doRenderTab('page-settings', mvuMain.getData());
  syncUiChromeState();
}

function toggleHeaderExpand() {
  const card = q('.tide-card');
  if (!card) return;
  if (card.classList.contains('expanded')) { collapseCard(card); return; }
  const rem = state.lastActiveTabBtn;
  const btnEl = /** @type {HTMLElement | null} */ ((rem && rem.isConnected ? rem : null) || q('.nav-btn'));
  if (btnEl) switchTab(btnEl.dataset.tab || 'page-user', btnEl, btnEl.dataset.theme || 'theme-blue');
}

function handleOpenFeixun(e) {
  e?.stopPropagation?.();
  const hostWin = getHostWindow();
  const EvCtor = hostWin?.CustomEvent || CustomEvent;
  if (!hostWin.dispatchEvent(new EvCtor('wuwa:terminal', { cancelable: true, detail: { tab: 'feixun' } }))) return;
  const ball = hostWin?.document?.getElementById('fx-floating-ball');
  if (ball && typeof ball.click === 'function') ball.click();
  else settings.toast('终端脚本未就绪', 'warning');
}

function handleOpenPlotTrail(view = 'current', e = null) {
  e?.stopPropagation?.();
  return dispatchOpenPlotTrail(view);
}

export { dispatchOpenPlotTrail };

export function toggleFloatHud(e) {
  e?.stopPropagation?.();
  if (!floatingHud) return;
  floatingHud.toggle();
  syncFloatBtnActive(floatingHud.isOpen());
}

function jumpToTab(tabId, theme) {
  floorInjector?.syncNow(null, false);
  const hostEl = floorInjector?.getMountHost();
  if (!hostEl || !hostEl.isConnected || hostEl.style.display === 'none') return false;
  switchTab(tabId || 'page-user', null, theme || '', { forceExpand: true });
  const raf = getHostWindow().requestAnimationFrame || requestAnimationFrame;
  raf(() => { if (!isDisposed) floorInjector?.scrollIntoView(); });
  return true;
}

function jumpToChar(charName) {
  if (!charName) return false;
  const sd = mvuMain.getData();
  const role = sd?.角色?.[charName] ?? sd?.女性角色?.[charName];
  if (!role || typeof role !== 'object') return false;
  state.charSubTabUserPicked = true;
  state.charSubTab = isBondChar(role) ? 'bond' : 'companion';
  state.currentActiveChar = charName;
  state.tabRendered['page-chars'] = false;
  switchTab('page-chars', null, state.charSubTab === 'companion' ? 'theme-slate' : 'theme-pink', { forceExpand: true });
  return true;
}

function setReadyGlobal(hostWin, api) {
  const frozen = api ? Object.freeze(api) : undefined;
  for (const win of [hostWin, typeof globalThis !== 'undefined' ? globalThis : null]) {
    if (!win) continue;
    try { if (frozen) win[READY_KEY] = frozen; else delete win[READY_KEY]; }
    catch { try { win[READY_KEY] = frozen; } catch { /* ignore */ } }
  }
}

export function teardown() {
  isDisposed = true;
  mountSeq++;
  cancelIdlePrewarm();
  didInitialPrewarm = false;
  lastNavIndicatorWidth = -1;
  for (const t of [state.renderDebounceTimer, state.portraitShowTimer]) if (t) clearTimeout(t);
  state.renderDebounceTimer = state.portraitShowTimer = null;
  clearHeaderInteractionState();
  resetHeaderDockState();
  for (const fn of [disposeCharsTab, disposeEditModal, () => floatingHud?.destroy()]) { try { fn(); } catch { /* ignore */ } }
  floatingHud = null;
  syncFloatBtnActive(false);
  disposables?.dispose();
  disposables = floorInjector = null;
  setReadyGlobal(getHostWindow(), null);
}

export async function mount() {
  const mySeq = ++mountSeq;
  const hostWin = getHostWindow();
  isDisposed = false;
  await mountSingletonRuntime('status-bar', { teardown });
  if (isDisposed || mySeq !== mountSeq) return;

  const store = (disposables = new DisposableStore());
  settings.initHostToastrDefaults();
  settings.registerRerenderHook(render);
  for (const step of [openPortraitDB, loadAllCustomPortraits, settings.loadSettings]) {
    try { await step(); } catch { /* ignore */ }
    if (isDisposed || mySeq !== mountSeq) return;
  }

  floorInjector = createFloorInjector({
    cssText: FULL_CSS_TEXT, templateHtml, disposables: store,
    onFloorChange: ({ visible, chatChanged }) => {
      if (isDisposed || (!chatChanged && visible !== false)) return;
      state.currentActiveChar = null;
      state.charSubTabUserPicked = false;
      q('.tide-card')?.classList.remove('portrait-focus');
      floatingHud?.close();
    },
    onSync: (forcedData) => { if (!isDisposed) render(forcedData); },
  });

  applyThemeClass('theme-blue');
  activateTabPage('page-user');
  for (const b of qa('.nav-btn')) b.classList.remove('active');
  state.lastActiveTabBtn = /** @type {HTMLElement | null} */ (q('.nav-btn'));
  [
    settings.applyDayNight, settings.applyPortraitFitMode, settings.applyViewportHeight,
    settings.applyOverlayOpacity, settings.applyUiOffset, settings.applyActionUiNav, settings.applyMinimal,
  ].forEach((fn) => fn());

  floatingHud = createFloatingHud({ cssText: FULL_CSS_TEXT, getStateData: () => mvuMain.getData(), onJumpTab: jumpToTab, onOpenFeixun: () => handleOpenFeixun(), onOpenPlotTrail: (view) => handleOpenPlotTrail(view), onCloseChange: (isOpen) => syncFloatBtnActive(isOpen) });
  syncHostVisualFlags();

  const root = /** @type {HTMLElement | null} */ (getSbRoot() || getShadowRoot());
  if (root) {
    const delegates = createActionDelegates({ switchTab, openSettings, openFeixun: handleOpenFeixun, openPlotTrail: handleOpenPlotTrail, toggleFloatHud, syncHostVisualFlags, updateFloatingHud: () => floatingHud?.update(mvuMain.getData()), jumpToChar });
    for (const ev of ['click', 'input', 'change']) store.delegateActions(root, ev, delegates[ev]);
  }
  profile.bindProfileModalEvents(store);
  bindPortraitResize(store);
  bindHeaderInteractions(store, { isDisposed: () => isDisposed, onToggleExpand: toggleHeaderExpand });

  const headerEl = q('.tide-header'), navEl = q('.tide-nav');
  const RO = hostWin?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
  let lastHeaderWidth = -1;
  const onHeaderResize = () => {
    if (!headerEl) return;
    const w = headerEl.clientWidth;
    if (w === lastHeaderWidth) return;
    lastHeaderWidth = w;
    syncHeaderLayoutMode();
  };
  if ((headerEl || navEl) && RO) {
    if (headerEl) { const headerRo = new RO(onHeaderResize); headerRo.observe(headerEl); store.add(() => headerRo.disconnect()); }
    if (navEl) { const navRo = new RO(syncNavIndicator), firstNavBtn = navEl.querySelector('.nav-btn'); navRo.observe(navEl); if (firstNavBtn) navRo.observe(firstNavBtn); store.add(() => navRo.disconnect()); }
  } else store.listen(hostWin, 'resize', () => { onHeaderResize(); syncNavIndicator(); });
  if (navEl) store.listen(navEl, 'transitionend', (ev) => { if (ev.target?.id === 'nav-action') syncNavIndicator(); });

  floorInjector.syncNow(null, true);
  syncNavIndicator();
  if (!didInitialPrewarm && floorInjector.getMountHost()?.style.display !== 'none') {
    didInitialPrewarm = true;
    scheduleIdlePrewarm();
  }
  floorInjector.bindWatchers();
  const hostDoc = hostWin?.document;
  if (hostDoc?.readyState === 'loading') store.listen(hostDoc, 'DOMContentLoaded', () => floorInjector?.syncNow(null, true), { once: true });
  for (const win of new Set([typeof window !== 'undefined' ? window : null, hostWin])) {
    if (!win) continue;
    for (const ev of ['pagehide', 'unload']) store.listen(win, ev, () => teardown());
  }

  setReadyGlobal(hostWin, { version: '2.1.0', rerender: render, switchTab, openSettings, toggleFloatHud, getMountHost: () => floorInjector?.getMountHost() || null });
}

void mount();
