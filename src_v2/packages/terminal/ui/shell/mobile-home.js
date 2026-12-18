/**
 * @file mobile-home.js
 * @description 桌面模式管理（仅保留 iOS 桌面与经典桌面，兼容旧版 wind/apps 映射）、未读同步与弹性展开。
 */
import { getHostDoc, getHostWin, isPhoneViewport, safeLocalStorage } from '../../core/host-env.js';
import { navigateTo } from './shell-router.js';
import { showToast } from '../kit/toast.js';
import { confirmDialog } from '../kit/dialog.js';
import { bindIosHome, renderIosHome, refreshIosPlayer, resetIosHomeLayout } from './ios-home.js';
import { captureTileOrigin, isReducedMotion } from './ios-motion.js';
export { animateAppOpen } from './ios-motion.js';
import { bindPinchClose } from '../kit/gestures.js';
import { hasAnyOpenOverlay } from '../kit/overlay.js';
import { uiHooks, uiState } from '../../core/state.js';
import { getFeixunGroups, getFeixunLogs, getUnreadCounts } from '../../core/storage-config.js';
import { FEIXUN_DB } from '../../data/feixun-db.js';
import { getDisplayName, isPostludeModeActive } from '../../core/time-quote.js';

const PHONE_HOME_KEY = 'wuwa.fx.phoneHome';
const DESKTOP_HOME_KEY = 'wuwa.fx.desktopHome';
export const DEFAULT_PHONE_HOME = 'ios';
export const DEFAULT_DESKTOP_HOME = 'classic';

let homeMotion = null;

/** 规范化桌面模式：仅允许 'ios' 与 'classic'，旧值 'wind'/'apps' 映射为 'ios'，空值/非法值回退至 defaultMode。 */
export function normalizeHomeMode(value, defaultMode = DEFAULT_PHONE_HOME) {
  if (value === 'classic') return 'classic';
  if (value === 'ios' || value === 'wind' || value === 'apps') return 'ios';
  return defaultMode === 'classic' ? 'classic' : 'ios';
}

export function selectUnreadSender(counts, logs) {
  let total = 0, sender = '', chatKey = '', latest = -1;
  for (const [key, count] of Object.entries(counts)) {
    if (!Number.isFinite(count) || count <= 0) continue;
    total += count;
    const messages = logs[key] || [];
    let incoming;
    for (let i = messages.length - 1; i >= 0; i--) {
      const msg = messages[i];
      if (!msg || msg.isUser || msg.type === 'proactive_error') continue;
      incoming = msg;
      break;
    }
    if (!incoming) continue;
    const stamp = Number(incoming.timestamp) || 0;
    if (stamp > latest) {
      latest = stamp;
      chatKey = key;
      sender = key.startsWith('group_') && incoming.senderName ? incoming.senderName : key;
    }
  }
  return { total, sender, chatKey };
}

function readHomeUnread() {
  const counts = getUnreadCounts();
  return selectUnreadSender(counts, Object.keys(counts).length ? getFeixunLogs() : {});
}

function getHomeUnreadChat() {
  const { chatKey } = readHomeUnread();
  if (!chatKey) return '';
  const contacts = chatKey.startsWith('group_') ? getFeixunGroups() : FEIXUN_DB.characters;
  return Object.hasOwn(contacts, chatKey) ? chatKey : '';
}

function savePreference(key, value) {
  try {
    const storage = safeLocalStorage();
    if (storage) { storage.setItem(key, value); return; }
  } catch { /* 浏览器可能禁止存储 */ }
  showToast('无法保存桌面偏好，本次打开网页期间仍可使用', { type: 'info' });
}

function syncHomeModeDataset(panel, desktop = !isPhoneViewport()) {
  if (!panel?.dataset) return;
  const activeMode = desktop
    ? normalizeHomeMode(panel.dataset.desktopHome, DEFAULT_DESKTOP_HOME)
    : normalizeHomeMode(panel.dataset.phoneHome, DEFAULT_PHONE_HOME);
  panel.dataset.homeMode = activeMode;
}

export function setPhoneHome(panel, value, persist = true) {
  const mode = normalizeHomeMode(value, DEFAULT_PHONE_HOME);
  panel.dataset.phoneHome = mode;
  if (isPhoneViewport() || !panel.classList?.contains?.('fx-desktop')) panel.dataset.homeMode = mode;
  if (persist) savePreference(PHONE_HOME_KEY, mode);
}

export function setDesktopHome(panel, value, persist = true) {
  const mode = normalizeHomeMode(value, DEFAULT_DESKTOP_HOME);
  panel.dataset.desktopHome = mode;
  if (!isPhoneViewport() || panel.classList?.contains?.('fx-desktop')) panel.dataset.homeMode = mode;
  if (persist) savePreference(DESKTOP_HOME_KEY, mode);
}

export function usesClassicHome(panel = getHostDoc()?.getElementById?.('fx-main-panel'), desktop = !isPhoneViewport()) {
  if (!panel?.dataset) return Boolean(desktop);
  const deviceKey = desktop ? 'desktopHome' : 'phoneHome';
  if (panel.dataset[deviceKey]) return panel.dataset[deviceKey] === 'classic';
  if (panel.dataset.homeMode) return panel.dataset.homeMode === 'classic';
  return Boolean(desktop);
}

function openHomeApp(app, navOpts = {}) {
  if (app === 'moments') return uiHooks.openMomentsSubView(navOpts);
  if (app === 'forum') return uiHooks.openForumSubView(navOpts);
  if (app === 'wallet') return uiHooks.openWalletView(navOpts);
  if (app === 'radio') {
    uiHooks.ensureRouteMounted?.('radio:main');
    return uiHooks.openRadioView('home');
  }
  if (app === 'bounty' && !isPostludeModeActive()) {
    return showToast('地区委托仅在后日谈模式下可用', { type: 'info' });
  }
  if (app === 'bounty' || app === 'oracle') navigateTo('discover:' + app, navOpts);
}

export function stopHomeMotion() {
  homeMotion?.cancel();
  homeMotion = null;
}

export function unfoldHome(panel) {
  if (!panel || typeof panel.animate !== 'function' || isReducedMotion(getHostWin())) return;
  const isDesktop = Boolean(panel.classList?.contains?.('fx-desktop'));
  homeMotion = panel.animate(
    isDesktop
      ? [
          { opacity: 0, transform: 'scale(0.97)' },
          { opacity: 1, transform: 'scale(1)' },
        ]
      : [
          { opacity: 0, transform: 'scale(0.92)' },
          { opacity: 1, transform: 'scale(1)' },
        ],
    { duration: isDesktop ? 200 : 280, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }
  );
}

export function bindMobileHome(store, panel, switchTab, close, editWorld) {
  let phoneMode, desktopMode;
  try {
    const storage = safeLocalStorage();
    phoneMode = storage?.getItem(PHONE_HOME_KEY);
    desktopMode = storage?.getItem(DESKTOP_HOME_KEY);
  } catch { /* 默认手机端使用手机桌面、PC 端使用经典布局 */ }
  setPhoneHome(panel, phoneMode, false);
  setDesktopHome(panel, desktopMode, false);
  syncHomeModeDataset(panel);
  bindIosHome(store, panel, switchTab, openHomeApp, editWorld, close, syncHomeBadges);

  store.listen(panel, 'change', ({ target }) => {
    if (!target?.checked) return;
    if (target.name === 'fx-home-mode') {
      if (isPhoneViewport()) setPhoneHome(panel, target.value);
      else setDesktopHome(panel, target.value);
      return;
    }
    if (!isPhoneViewport()) {
      if (target.name === 'fx-desktop-home') setDesktopHome(panel, target.value);
      return;
    }
    if (target.name === 'fx-phone-home') setPhoneHome(panel, target.value);
  });

  store.add(stopHomeMotion);
  bindPinchClose(store, panel, () => {
    if (panel.classList.contains('fx-anim-down') || hasAnyOpenOverlay()) return false;
    stopHomeMotion();
    return true;
  }, close);

  store.listen(panel, 'click', (ev) => {
    const resetBtn = ev.target?.closest?.('[data-action="ios-reset-layout"]');
    if (resetBtn) {
      ev.stopPropagation?.();
      if (usesClassicHome(panel)) return;
      void confirmDialog({
        title: '恢复默认排列',
        message: '确定要恢复默认手机桌面图标与底栏排列吗？',
        confirmText: '恢复默认',
        danger: true,
      }).then((ok) => {
        if (ok) {
          resetIosHomeLayout();
          showToast('已恢复默认桌面排列', { type: 'success' });
        }
      });
      return;
    }
    if (uiState.activeRootTab !== 'home') return;
    const button = ev.target.closest('#fx-view-home.active button');
    if (!button) return;
    if (button.dataset.homeApp) {
      captureTileOrigin(panel, button);
      openHomeApp(button.dataset.homeApp);
      return;
    }
    const tab = button.dataset.homeTab || button.dataset.appTab;
    if (!tab) return;
    captureTileOrigin(panel, button);
    const key = tab === 'feixun' && getHomeUnreadChat();
    if (key) {
      uiHooks.openChat(key, { preserveDraft: true });
      return;
    }
    if (tab === 'me') switchTab(tab, { standalone: true, fromHome: true });
    else switchTab(tab, { fromHome: true });
  });
}

export function updateHomeMessages() {
  const doc = getHostDoc();
  const panel = doc?.getElementById?.('fx-main-panel');
  const bridge = panel?.querySelector?.('.fx-ios-badge-bridge, .fx-app-home') || doc?.querySelector?.('#fx-main-panel .fx-ios-badge-bridge, #fx-main-panel .fx-app-home');
  const tile = bridge?.querySelector?.('[data-app-tab="feixun"]');
  if (!tile) return;
  const { total, sender } = readHomeUnread();
  const mark = tile.querySelector('.fx-app-badge, .fx-home-count');
  if (!mark) return;
  mark.hidden = !total;
  mark.textContent = total > 99 ? '99+' : String(total);
  const name = sender ? getDisplayName(sender) || sender : '';
  tile.setAttribute('aria-label', total ? `飞讯，${total}条未读${name ? '，最近来自' + name : ''}` : '飞讯');
}

export async function updateHomeRecord() {
  refreshIosPlayer();
}

export function updateHomeArt() {
  // iOS 桌面不再使用旧版拼图背景，保留空实现以兼容现有 uiHooks 调用。
}

function syncHomeBadges() {
  updateHomeMessages();
  uiHooks.updateDiscoverBadge?.();
  uiHooks.refreshOracleDiscoverDot?.();
}

export function renderMobileHome() {
  const panel = getHostDoc()?.getElementById?.('fx-main-panel');
  if (panel) syncHomeModeDataset(panel);
  if (renderIosHome()) syncHomeBadges();
}
