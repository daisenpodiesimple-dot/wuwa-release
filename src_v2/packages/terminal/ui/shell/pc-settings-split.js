/**
 * @file ui/shell/pc-settings-split.js
 * @description PC 设置双栏（212px 左侧分类 + 复用 10 个既有设置视图）、NTQQ 36px 顶栏资料/天气同步与左下角 ☰ 快捷菜单
 */
import { asElement } from '../../../../shared/utils/dom.js';
import { getHostDoc, getPlayerName, isPhoneViewport } from '../../core/host-env.js';
import { uiHooks, uiState } from '../../core/state.js';
import { getFxUserProfile } from '../../core/storage-config.js';
import { fxResolveEmojiRenderSrc } from '../../core/emoji-loader.js';
import { readMvuSnapshot } from '../../core/services/mvu-bridge.js';
import { getCurrentGameTime, getCurrentWorldPlace } from '../../core/time-quote.js';
import { fxEditGlobalCurrentTime } from '../shell-statusbar.js';
import { isPcCompactMode } from './pc-companion.js';
import { getCurrentRoute, getNavStack, navigateTo } from './shell-router.js';
import { bindPcProfilePopover, closePcProfilePopover, refreshPcProfilePopover, togglePcProfilePopover } from './pc-profile-popover.js';
import { bindPcRailMenu, closePcRailPopover, ensurePcRailPopoverMounted, togglePcRailPopover } from './pc-rail-menu.js';

export { closePcRailPopover, ensurePcRailPopoverMounted, togglePcRailPopover };

export const SETTINGS_PC_GROUPS = [
  { label: '个人与常规', items: [{ key: 'me', route: 'me:main', title: '个人资料' }, { key: 'set-general', route: 'overlay:set-general', title: '通用设置' }, { key: 'api', route: 'overlay:api', title: '独立 API' }] },
  { label: '应用设置', items: [{ key: 'set-feixun', route: 'overlay:set-feixun', title: '飞讯' }, { key: 'set-moments', route: 'overlay:set-moments', title: '好友动态' }, { key: 'set-forum', route: 'overlay:set-forum', title: '索拉论坛' }, { key: 'set-bounty', route: 'overlay:set-bounty', title: '地区委托' }, { key: 'set-oracle', route: 'overlay:set-oracle', title: '故事神鱼' }, { key: 'set-radio', route: 'overlay:set-radio', title: '先约电台' }] },
  { label: '系统', items: [{ key: 'about', route: 'overlay:about', title: '关于角色卡' }] },
];
export const SETTINGS_PC_KEYS = SETTINGS_PC_GROUPS.flatMap((g) => g.items.map((it) => it.key));
export const SETTINGS_PC_KEY_SET = new Set(SETTINGS_PC_KEYS);
const BTN_OPEN_MAP = { 'set-general': '#fx-me-open-general', api: '#fx-api-btn', 'set-feixun': '#fx-me-open-feixun', about: '#fx-me-open-about' };
const HOOK_OPEN_MAP = { 'set-moments': 'openMomentsSettingsView', 'set-forum': 'openForumSettingsView', 'set-bounty': 'openBountySettingsView', 'set-oracle': 'openOracleSettingsView' };

const WEATHER_SVG_PATHS = {
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M3 12h2M19 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>',
  cloud: '<path d="M7.5 18h9.25a3.75 3.75 0 0 0 .5-7.46A5.25 5.25 0 0 0 7.1 9.1 3.5 3.5 0 0 0 7.5 18Z"/>',
  rain: '<path d="M7.5 15h9.25a3.5 3.5 0 0 0 .45-6.96A5 5 0 0 0 7.2 6.8 3.25 3.25 0 0 0 7.5 15Z"/><path d="M9 18l-1 3M13 18l-1 3M17 18l-1 3"/>',
  moon: '<path d="M12.2 4.2A7.8 7.8 0 1 0 19.8 12.8A6 6 0 0 1 12.2 4.2Z"/>',
};

let activeHandlers = null;
let redirectingSettings = false;
let lastSplitRouteId = '';
const safeRead = (fn, fb) => { try { return fn(); } catch { return fb; } };

/** 判断面板是否满足 PC 宽屏设置双栏与 36px 顶栏条件（Phone / iOS 主屏 / Float / Companion 均为 false） */
export function isPcWideSettingsEligible(panel = getHostDoc()?.getElementById?.('fx-main-panel'), desktop = !isPhoneViewport()) {
  return Boolean(panel && desktop && !panel.classList?.contains?.('fx-phone-home') && !isPcCompactMode(panel, desktop));
}

/** 推导当前路由对应的设置双栏分类键 */
export function resolveActiveSettingsKey(state = uiState, panel = null, routeId = '') {
  const ov = state.activeOverlayView;
  if (ov === 'set-features') return 'set-features';
  if (ov === 'credits') return 'about';
  if (ov) return SETTINGS_PC_KEY_SET.has(ov) ? ov : '';
  const activeRouteId = routeId || (state === uiState ? getCurrentRoute()?.routeId || '' : '');
  const targetPanel = panel || (state === uiState ? getHostDoc()?.getElementById?.('fx-main-panel') : null);
  const radioEl = targetPanel?.querySelector?.('#fx-view-radio');
  if (activeRouteId === 'radio:main' || (radioEl?.classList?.contains?.('active') && !radioEl.classList.contains('is-exiting'))) return '';
  return state.activeRootTab === 'settings' ? 'mobile:settings' : state.activeRootTab === 'me' ? (state.meStandalone ? '' : 'me') : '';
}

/** 将天气文本与游戏时间映射为 sun / cloud / rain / moon */
export function classifyTitlebarWeather(weather, timeStr = '') {
  const w = String(weather || '');
  if (/雨|雷|暴|雪|雹/.test(w)) return 'rain';
  if (/云|阴|雾|霾|风/.test(w)) return 'cloud';
  const hour = Number(String(timeStr || '').match(/(\d{1,2}):\d{2}/)?.[1]);
  if (Number.isFinite(hour) && (hour >= 19 || hour < 6)) return 'moon';
  return /晴|阳|朗/.test(w) ? 'sun' : 'cloud';
}

/** 将 MVU 世界地点与天气格式化为精简顶栏胶囊文案 */
export function formatTitlebarWeatherText(world = {}) {
  const weather = String(world?.天气 || '').trim() || '晴';
  const rawPlace = String(world?.所在地点 || safeRead(getCurrentWorldPlace, '') || '').trim();
  const parts = rawPlace ? rawPlace.split(/[·/－—\-\s]+/).map((s) => s.trim()).filter(Boolean) : [];
  const last = parts[parts.length - 1] || '';
  const area = last && last.length <= 6 ? last : (parts[0] || '').slice(0, 6);
  return area ? `${area} · ${weather}` : weather;
}

/** 同步 NTQQ 36px 顶栏左侧漂泊者资料与右侧地点/天气 */
export function syncPcTitlebarInfo(panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  if (!panel) return;
  const profile = safeRead(getFxUserProfile, null) || {};
  const rawName = String(safeRead(getPlayerName, '') || '').trim();
  const name = !rawName || rawName === '{{user}}' ? '漂泊者' : rawName;
  const [avImg, avFb, nameEl, sigEl] = ['#fx-pc-win-av-img', '#fx-pc-win-av-fb', '#fx-pc-win-name', '#fx-pc-win-sig'].map((s) => panel.querySelector?.(s));
  if (avImg && avFb) {
    const raw = profile.avatar || panel.querySelector?.('#fx-me-avatar-img')?.getAttribute?.('src') || '';
    const src = raw && /^https?:/i.test(raw) ? fxResolveEmojiRenderSrc(raw) : raw;
    if (src) { if (avImg.getAttribute('src') !== src) avImg.setAttribute('src', src); avImg.hidden = false; avFb.hidden = true; }
    else { avImg.hidden = true; avFb.hidden = false; avFb.textContent = name.slice(0, 1) || '漂'; }
  }
  if (nameEl && nameEl.textContent !== name) nameEl.textContent = name;
  if (sigEl) {
    const sig = String(profile.signature || '').trim();
    sigEl.textContent = sig;
    sigEl.hidden = !sig || (Number(panel.clientWidth) > 0 && panel.clientWidth < 860);
  }
  const weatherBtn = panel.querySelector?.('#fx-pc-win-weather');
  const weatherTxt = panel.querySelector?.('#fx-pc-win-weather-txt');
  if (weatherBtn && weatherTxt) {
    const world = safeRead(() => readMvuSnapshot()?.statData?.世界, null) || {};
    const timeStr = String(world.当前时间 || safeRead(getCurrentGameTime, '') || '');
    const clock = timeStr.match(/\d{1,2}:\d{2}/)?.[0] || '';
    const baseText = formatTitlebarWeatherText(world);
    const text = clock ? `${baseText} · ${clock}` : baseText;
    if (weatherTxt.textContent !== text) weatherTxt.textContent = text;
    const iconEl = weatherBtn.querySelector?.('.fx-pc-win-wico');
    const kind = classifyTitlebarWeather(world.天气, timeStr);
    if (iconEl && iconEl.dataset?.weatherKind !== kind) {
      if (iconEl.dataset) iconEl.dataset.weatherKind = kind;
      iconEl.innerHTML = WEATHER_SVG_PATHS[kind] || WEATHER_SVG_PATHS.cloud;
    }
    const placeFull = String(world.所在地点 || '').trim();
    weatherBtn.title = placeFull ? `${placeFull} · 点击修改时间、地点与天气` : '点击修改时间、地点与天气';
  }
  refreshPcProfilePopover(panel, false);
}

/** 在 PC 设置双栏内切换 10 个既有设置分类（按需挂载并保持扁平导航栈） */
export function openPcSettingsCategory(key, panel = getHostDoc()?.getElementById?.('fx-main-panel'), handlers = activeHandlers, opts = {}) {
  if (!key || !SETTINGS_PC_KEY_SET.has(key)) return false;
  const inSplit = Boolean(panel?.classList?.contains?.('fx-pc-settings-split'));
  const curOv = uiState.activeOverlayView;
  if (!opts?.force && resolveActiveSettingsKey(uiState, panel) === key && (!curOv || curOv === key) && !(opts?.root && getNavStack().length > 1)) return true;
  uiState.meStandalone = false;
  if (panel?.querySelector?.('#fx-pc-profile-popover')?.classList?.contains?.('is-open')) closePcProfilePopover(panel, false);
  const h = handlers || activeHandlers || {};
  const skip = Boolean(opts?.skipEnterAnim);
  const navMode = opts?.root ? { root: true } : (inSplit || opts?.replace) ? { replace: true } : opts?.push ? { push: true } : {};
  const navOpts = { ...(skip ? { skipEnterAnim: true } : {}), ...navMode };
  const pendingMode = navMode.root ? 'root' : navMode.replace ? 'replace' : null;
  uiState.overlayReturnView = null;
  if (key === 'me') {
    uiHooks.ensureRouteMounted?.('me:main');
    if (navOpts.replace || navOpts.push) { uiState.activeOverlayView = null; uiState.activeRootTab = 'me'; uiHooks.renderMeTab?.(); h.syncHeaderAndViews?.(navOpts); }
    else if (uiState.activeRootTab === 'me' && !uiState.activeOverlayView && !navOpts.root) { uiHooks.renderMeTab?.(); h.syncHeaderAndViews?.(navOpts); }
    else if (typeof h.switchRootTab === 'function') h.switchRootTab('me', navOpts);
    else { uiState.activeOverlayView = null; uiState.activeRootTab = 'me'; uiHooks.renderMeTab?.(); h.syncHeaderAndViews?.(navOpts); }
    return true;
  }
  uiHooks.ensureRouteMounted?.(`overlay:${key}`);
  const runWithNav = (fn) => {
    if (skip) uiState.pendingSkipEnterAnim = true;
    if (pendingMode) uiState.pendingNavMode = pendingMode;
    try { fn(); } finally { uiState.pendingSkipEnterAnim = false; uiState.pendingNavMode = null; }
  };
  if (BTN_OPEN_MAP[key]) {
    const btn = panel?.querySelector?.(BTN_OPEN_MAP[key]);
    if (btn && typeof btn.click === 'function') { runWithNav(() => btn.click()); if (uiState.activeOverlayView === key) return true; }
    h.openOverlayView?.(key, navOpts); return true;
  }
  if (HOOK_OPEN_MAP[key]) {
    const fn = uiHooks[HOOK_OPEN_MAP[key]];
    if (typeof fn === 'function') runWithNav(() => fn()); else h.openOverlayView?.(key, navOpts);
    return true;
  }
  if (key === 'set-radio') {
    if (typeof uiHooks.openRadioSettingsView === 'function') runWithNav(() => uiHooks.openRadioSettingsView({ from: 'settings', replace: Boolean(inSplit || uiState.activeOverlayView), skipEnterAnim: true }));
    else h.openOverlayView?.(key, navOpts);
    return true;
  }
  return false;
}

/** 同步 PC 设置双栏激活态、自动跳过移动端 set-features/mobile:settings 与顶栏资料/天气 */
export function syncPcSettingsSplit(panel = getHostDoc()?.getElementById?.('fx-main-panel'), { desktop = !isPhoneViewport(), home = false, handlers = activeHandlers, routeId = '' } = {}) {
  if (!panel?.classList) return false;
  const eligible = !home && isPcWideSettingsEligible(panel, desktop);
  if (!eligible) closePcProfilePopover(panel, true);
  else if (routeId && routeId !== lastSplitRouteId && panel.querySelector?.('#fx-pc-profile-popover')?.classList?.contains?.('is-open')) closePcProfilePopover(panel, false);
  if (routeId) lastSplitRouteId = routeId;
  const rawKey = resolveActiveSettingsKey(uiState, panel, routeId);
  if (eligible && !redirectingSettings && (rawKey === 'set-features' || rawKey === 'mobile:settings')) {
    redirectingSettings = true;
    try { uiState.activeOverlayView = null; uiState.overlayReturnView = null; openPcSettingsCategory(rawKey === 'set-features' ? 'set-feixun' : 'set-general', panel, handlers, { skipEnterAnim: true, force: true }); }
    finally { redirectingSettings = false; }
  }
  const finalKey = resolveActiveSettingsKey(uiState, panel, routeId);
  const activeKey = eligible && SETTINGS_PC_KEY_SET.has(finalKey) ? finalKey : '';
  panel.classList.toggle('fx-pc-settings-split', Boolean(activeKey));
  if (activeKey) {
    for (const btn of panel.querySelectorAll?.('#fx-pc-settings-nav [data-pc-set]') || []) {
      const on = btn.getAttribute('data-pc-set') === activeKey;
      btn.classList.toggle('is-active', on);
      btn.setAttribute('aria-selected', on ? 'true' : 'false');
    }
    if (activeKey === 'me') { const t = panel.querySelector?.('#fx-header-title'); if (t && !t.textContent) t.textContent = '个人资料'; }
  }
  if (eligible) syncPcTitlebarInfo(panel);
  return Boolean(activeKey);
}

/** 绑定设置双栏导航、36px 顶栏资料/天气按钮与左下角 ☰ 快捷菜单（全量 DisposableStore 托管） */
export function bindPcSettingsAndChrome(disposables, panel, handlers = {}) {
  if (!disposables || !panel) return;
  activeHandlers = handlers;
  const stopNoDrag = (ev) => ev.stopPropagation();

  const nav = panel.querySelector?.('#fx-pc-settings-nav');
  if (nav) disposables.listen(nav, 'click', (ev) => {
    const btn = asElement(ev.target)?.closest?.('[data-pc-set]');
    if (btn && nav.contains(btn)) { ev.stopPropagation(); openPcSettingsCategory(btn.getAttribute('data-pc-set'), panel, handlers); }
  });
  const profBtn = panel.querySelector?.('#fx-pc-win-profile');
  if (profBtn) { disposables.listen(profBtn, 'pointerdown', stopNoDrag); disposables.listen(profBtn, 'click', (ev) => { ev.stopPropagation(); closePcRailPopover(panel, false); togglePcProfilePopover(panel); }); }
  bindPcProfilePopover(disposables, panel, {
    onEditProfile: () => openPcSettingsCategory('me', panel, handlers, { push: !panel.classList?.contains?.('fx-pc-settings-split') }),
    onOpenWallet: () => (uiHooks.openWalletView ? uiHooks.openWalletView() : panel.querySelector?.('#fx-me-open-wallet')?.click?.()),
    onOpenMoments: () => (uiHooks.openMomentsSubView ? uiHooks.openMomentsSubView({ push: true }) : navigateTo('discover:moments', { push: true })),
    onOpenSig: () => panel.querySelector?.('#fx-me-sig-btn')?.click?.(),
  });
  const weatherBtn = panel.querySelector?.('#fx-pc-win-weather');
  if (weatherBtn) { disposables.listen(weatherBtn, 'pointerdown', stopNoDrag); disposables.listen(weatherBtn, 'click', (ev) => { ev.stopPropagation(); typeof handlers.editTime === 'function' ? handlers.editTime() : fxEditGlobalCurrentTime(true); }); }
  bindPcRailMenu(disposables, panel, { handlers, openPcSettingsCategory });
  disposables.add(() => { closePcProfilePopover(panel, true); lastSplitRouteId = ''; panel.classList?.remove?.('fx-pc-settings-split'); if (activeHandlers === handlers) activeHandlers = null; });
}
