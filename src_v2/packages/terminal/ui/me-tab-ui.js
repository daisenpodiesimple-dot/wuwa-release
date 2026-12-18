/**
 * @file me-tab-ui.js
 * @description 终端「我」页签与一级「设置」列表、本人头像/个性签名、关于角色卡与快捷设置入口
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { DisposableStore, asElement } from '../../../shared/utils/dom.js';
import {
  getHostWin,
  getHostDoc,
  getJQ,
  getPlayerName,
  safeLocalStorage,
  apiGetVariables,
} from '../core/host-env.js';
import { uiHooks, uiState } from '../core/state.js';
import { getFxUserProfile, saveFxUserProfile } from '../core/storage-config.js';
import { notifyFeixunUserAvatarChanged } from '../core/group-assets-bridge.js';
import { renderAllMainlineSmsCards } from '../core/mainline-sms-cards.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { fxOrigAvatarUrls } from '../core/image-cache.js';
import { resolveTerminalIconItem } from '../data/terminal-icons.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-loader.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { openOverlayView } from './shell-layout.js';
import { navigateTo } from './shell/shell-router.js';
import {
  openGeneralSettingsView,
  openFeixunSettingsView,
  runClearFxImageCache,
  runResetGeneralSettings,
  runResetFeixunSettings,
} from './settings-modals-ui.js';
import { openApiSettingsView } from './api-summary-modals-ui.js';
import { openCharTagsModal } from './char-tags-modal.js';
import { openModal, closeModal } from './kit/dialog.js';
import { cropSquareImageDataUrl } from './kit/media.js';
import { showToast } from './kit/toast.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { getPlayerBalance } from '../core/economy-wallet.js';
import { refreshAffections } from '../core/cg-store.js';
import { openWalletView } from './payment-ui.js';
import { bindMeProfileDossier, renderMeProfileDossier } from './me-profile-dossier.js';

const AUTO_UPDATE_DISABLED_KEY = 'wuwa_v2_auto_update_disabled';
const SILENT_AUTO_CHANGELOG_KEY = 'wuwa_v2_silent_auto_changelog';
const CACHED_VERSION_LABEL_KEY = 'wuwa_v2_cached_version_label';

let activeMeStore = null;

function getSyncHubHandle() {
  const hostWin = getHostWin();
  return (
    (hostWin && hostWin[ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB]) ||
    globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB] ||
    null
  );
}

function readPref(methodName, lsKey) {
  const hub = getSyncHubHandle();
  if (hub && typeof hub[methodName] === 'function') return Boolean(hub[methodName]());
  try { return safeLocalStorage()?.getItem(lsKey) !== '1'; } catch { return true; }
}

function writePref(methodName, lsKey, enabled) {
  const hub = getSyncHubHandle();
  if (hub && typeof hub[methodName] === 'function') { hub[methodName](Boolean(enabled)); return; }
  try {
    const ls = safeLocalStorage();
    if (!ls) return;
    if (enabled) ls.removeItem(lsKey);
    else ls.setItem(lsKey, '1');
  } catch { /* ignore */ }
}

const readAutoUpdateEnabled = () => readPref('isAutoUpdateEnabled', AUTO_UPDATE_DISABLED_KEY);
const writeAutoUpdateEnabled = (v) => writePref('setAutoUpdateEnabled', AUTO_UPDATE_DISABLED_KEY, v);
const readAutoChangelogEnabled = () => readPref('isAutoChangelogEnabled', SILENT_AUTO_CHANGELOG_KEY);
const writeAutoChangelogEnabled = (v) => writePref('setAutoChangelogEnabled', SILENT_AUTO_CHANGELOG_KEY, v);

function readCardVersionLabel() {
  const hub = getSyncHubHandle();
  if (hub && typeof hub.getLatestVersionInfo === 'function') {
    const info = hub.getLatestVersionInfo();
    if (info && info.versionLabel) return String(info.versionLabel).replace(/^丨+/, '');
  }
  try { return (safeLocalStorage()?.getItem(CACHED_VERSION_LABEL_KEY) || '').replace(/^丨+/, ''); } catch { return ''; }
}

function syncAboutUpdateToggles(p$) {
  const autoUp = readAutoUpdateEnabled();
  p$('#fx-about-auto-update').prop('checked', autoUp);
  p$('#fx-about-auto-changelog').prop('checked', readAutoChangelogEnabled()).prop('disabled', !autoUp);
  p$('#fx-about-auto-row').toggleClass('is-disabled', !autoUp);
}

/** 渲染「关于角色卡」二级页内容 */
export function renderAboutCardView() {
  const p$ = getJQ();
  if (!p$) return;
  const logoSrc = fxResolveEmojiRenderSrc(resolveTerminalIconItem('rover').url);
  const $logo = p$('#fx-about-logo-img');
  if ($logo.length && logoSrc && $logo.attr('src') !== logoSrc) $logo.attr('src', logoSrc);
  p$('#fx-about-version').text(readCardVersionLabel());
  syncAboutUpdateToggles(p$);
}

/** 打开「关于角色卡」覆盖页 */
export function openAboutCardView() {
  openOverlayView('about', { beforeSync: renderAboutCardView });
}

function resolvePlayerRoverPresetAvatar() {
  try {
    const stat = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data || {};
    const player = stat['玩家'] || {};
    if (player['是否是漂泊者'] === false) return null;
    const gender = String(player['性别'] || '').trim();
    const key = gender === '男' ? '漂泊者（男）' : gender === '女' ? '漂泊者（女）' : '';
    if (!key) return null;
    const url = fxOrigAvatarUrls[key] || FEIXUN_DB.characters[key]?.avatar || '';
    if (!url || url.startsWith('blob:')) return null;
    return { key, gender, url };
  } catch {
    return null;
  }
}

/** 渲染「我」与「设置」双视图资料卡片与余额/版本摘要 */
export function renderMeTab() {
  const p$ = getJQ();
  if (!p$ || (!p$('#fx-view-me').length && !p$('#fx-view-settings').length)) return;

  const playerName = getPlayerName() || '漂泊者';
  const profile = getFxUserProfile();
  const hasAvatar = Boolean(profile.avatar);
  const isRemote = hasAvatar && /^https?:\/\//i.test(profile.avatar);
  const renderSrc = hasAvatar ? (isRemote ? fxResolveEmojiRenderSrc(profile.avatar) : profile.avatar) : '';
  const preset = resolvePlayerRoverPresetAvatar();
  const isUsingPreset = Boolean(preset && profile.avatar === preset.url);
  const sig = profile.signature;

  p$('#fx-me-name').text(playerName);
  const $img = p$('#fx-me-avatar-img');
  p$('#fx-me-avatar-trigger').toggleClass('has-avatar', hasAvatar);
  if (hasAvatar) {
    if (isRemote) $img.attr('data-orig-src', profile.avatar);
    else $img.removeAttr('data-orig-src');
    $img.removeClass('fx-emoji-broken').attr('src', renderSrc).show();
    p$('#fx-me-avatar-empty').hide();
    p$('#fx-me-avatar-del').show();
  } else {
    $img.removeAttr('data-orig-src').removeClass('fx-emoji-broken').attr('src', '').hide();
    p$('#fx-me-avatar-empty').css('display', 'flex');
    p$('#fx-me-avatar-del').hide();
  }

  const $presetBtn = p$('#fx-me-avatar-preset');
  if (preset && !isUsingPreset) $presetBtn.attr('title', `使用${preset.key}预设头像`).show();
  else $presetBtn.hide();

  p$('#fx-me-sig-text').text(sig ? `个性签名：${sig}` : '添加个性签名');

  p$('#fx-set-name').text(playerName);
  p$('#fx-set-sig').text(sig || '添加个性签名');
  const $setImg = p$('#fx-set-av-img');
  const $setFb = p$('#fx-set-av-fb');
  if (hasAvatar) {
    if (isRemote) $setImg.attr('data-orig-src', profile.avatar);
    else $setImg.removeAttr('data-orig-src');
    $setImg.removeClass('fx-emoji-broken').attr('src', renderSrc).prop('hidden', false).show();
    $setFb.prop('hidden', true).hide();
  } else {
    $setImg.removeAttr('data-orig-src').removeClass('fx-emoji-broken').attr('src', '').prop('hidden', true).hide();
    $setFb.text(Array.from(playerName)[0] || '漂').prop('hidden', false).show();
  }

  p$('#fx-theme-switch').prop('checked', p$('#fx-main-panel').attr('data-theme') === 'dark');
  p$('#fx-settings-wallet-bal').text(`${formatShellCredits(getPlayerBalance())} 贝币`);
  p$('#fx-me-about-ver').text(readCardVersionLabel());
  renderMeProfileDossier(p$('#fx-view-me')[0]);
}

/** 绑定「我」页签、「功能设置」与「关于角色卡」全部交互（DisposableStore 托管） */
export function bindMeTabEvents(disposables) {
  const [p$, doc] = [getJQ(), getHostDoc()];
  const panelEl = doc?.getElementById?.('fx-main-panel') || null;
  if (!p$ || !panelEl) return;

  activeMeStore?.dispose();
  const store = new DisposableStore();
  activeMeStore = store;
  if (disposables?.add) disposables.add(() => store.dispose());
  else registerRuntimeResettable('terminal:me-tab', () => { activeMeStore?.dispose(); activeMeStore = null; }, { scope: 'teardown' });
  store.add(() => { if (activeMeStore === store) activeMeStore = null; });

  const applyUserAvatar = async (avatarVal, toastMsg) => {
    await saveFxUserProfile({ avatar: avatarVal });
    p$('#fx-me-avatar-input').val('');
    notifyFeixunUserAvatarChanged();
    renderAllMainlineSmsCards(false);
    renderMeTab();
    showToast(toastMsg, { type: avatarVal ? 'success' : 'info' });
  };

  const boundContainers = new WeakSet();
  const sigFocusTimers = new Set();
  store.add(() => { for (const tid of sigFocusTimers) clearTimeout(tid); sigFocusTimers.clear(); });

  const openSigModal = () => {
    p$('#fx-sig-input').val(getFxUserProfile().signature || '');
    openModal('#fx-sig-modal');
    const tid = setTimeout(() => { sigFocusTimers.delete(tid); try { p$('#fx-sig-input')[0]?.focus(); } catch { /* ignore */ } }, 30);
    sigFocusTimers.add(tid);
  };

  const bindByIdMap = (containerEl, sel, map) => {
    if (!containerEl || boundContainers.has(containerEl)) return false;
    boundContainers.add(containerEl);
    store.listen(containerEl, 'click', (ev) => {
      const hit = asElement(ev.target)?.closest?.(sel);
      if (!hit || !containerEl.contains(hit)) return;
      const fn = map[hit.id];
      if (fn) void fn(ev, hit);
    });
    return true;
  };

  const bindLazyContainers = () => {
    const aboutEl = doc.getElementById('fx-view-about');
    if (bindByIdMap(aboutEl, 'button', {
      'fx-about-check-update': async () => {
        const hub = getSyncHubHandle();
        if (!hub || typeof hub.runSyncCheck !== 'function') { showToast('云端同步模块尚未就绪，请稍后再试', { type: 'warning' }); return; }
        await hub.runSyncCheck({ manual: true });
        renderAboutCardView();
      },
      'fx-about-changelog': async () => {
        const hub = getSyncHubHandle();
        if (!hub || typeof hub.openChangelogViewer !== 'function') { showToast('云端同步模块尚未就绪，请稍后再试', { type: 'warning' }); return; }
        await hub.openChangelogViewer();
      },
      'fx-about-credits': () => { openOverlayView('credits'); },
    })) {
      const autoUpEl = doc.getElementById('fx-about-auto-update');
      if (autoUpEl) {
        store.listen(autoUpEl, 'change', (e) => {
          const nextEnabled = Boolean(e.target?.checked);
          writeAutoUpdateEnabled(nextEnabled);
          syncAboutUpdateToggles(p$);
          showToast(nextEnabled ? '已开启自动更新' : '已关闭自动更新，将使用本地缓存运行', { type: 'info' });
        });
      }
      const autoLogEl = doc.getElementById('fx-about-auto-changelog');
      if (autoLogEl) store.listen(autoLogEl, 'change', (e) => writeAutoChangelogEnabled(Boolean(e.target?.checked)));
    }

    bindByIdMap(doc.getElementById('fx-view-set-general'), 'button', {
      'fx-me-clear-fx-cache': () => { void runClearFxImageCache(); },
      'fx-reset-general-defaults': () => { void runResetGeneralSettings(); },
    });
    bindByIdMap(doc.getElementById('fx-view-set-feixun'), 'button', {
      'fx-reset-feixun-defaults': () => { void runResetFeixunSettings(); },
    });
    bindByIdMap(doc.getElementById('fx-sig-modal'), 'button', {
      'fx-sig-cancel': () => closeModal('#fx-sig-modal'),
      'fx-sig-clear': () => { p$('#fx-sig-input').val(''); try { p$('#fx-sig-input')[0]?.focus(); } catch { /* ignore */ } },
      'fx-sig-save': async () => {
        const nextSig = String(p$('#fx-sig-input').val() || '').trim();
        await saveFxUserProfile({ signature: nextSig });
        closeModal('#fx-sig-modal');
        renderMeTab();
        showToast(nextSig ? '个性签名已保存' : '个性签名已清空', { type: 'success' });
      },
    });
  };

  bindByIdMap(doc.getElementById('fx-view-me'), '#fx-me-open-wallet, #fx-me-avatar-preset, #fx-me-avatar-del, #fx-me-avatar-trigger, #fx-me-sig-btn', {
    'fx-me-open-wallet': () => openWalletView(),
    'fx-me-avatar-preset': async (e) => {
      e.stopPropagation();
      const preset = resolvePlayerRoverPresetAvatar();
      if (!preset) { showToast('当前存档未匹配到漂泊者性别预设', { type: 'warning' }); return; }
      await applyUserAvatar(preset.url, `已设为${preset.key}预设头像`);
    },
    'fx-me-avatar-del': async (e) => { e.stopPropagation(); await applyUserAvatar('', '已移除头像'); },
    'fx-me-avatar-trigger': (e) => { if (!p$(e.target).is('#fx-me-avatar-input')) p$('#fx-me-avatar-input')[0]?.click(); },
    'fx-me-sig-btn': () => { bindLazyContainers(); openSigModal(); },
  });

  bindByIdMap(doc.getElementById('fx-view-settings'), '#fx-settings-profile-card, #fx-settings-open-wallet, #fx-me-theme-row, .fx-me-cell', {
    'fx-settings-profile-card': () => { uiState.meStandalone = false; navigateTo('me:main', { push: true, standalone: false }); },
    'fx-settings-open-wallet': () => openWalletView(),
    'fx-me-theme-row': (e) => { if (!asElement(e.target)?.closest?.('.fx-toggle')) p$('#fx-theme-switch').trigger('click'); },
    'fx-me-open-general': () => { openGeneralSettingsView(); bindLazyContainers(); },
    'fx-me-open-features': () => openOverlayView('set-features'),
    'fx-me-open-about': () => { openAboutCardView(); bindLazyContainers(); },
  });

  bindByIdMap(doc.getElementById('fx-view-set-features'), 'button', {
    'fx-me-open-feixun': () => { openFeixunSettingsView(); bindLazyContainers(); },
    'fx-me-open-moments': () => uiHooks.openMomentsSettingsView(),
    'fx-me-open-forum': () => uiHooks.openForumSettingsView(),
    'fx-me-open-bounty': () => uiHooks.openBountySettingsView(),
    'fx-me-open-radio': () => { uiHooks.closeRadioIfOpen?.('immediate'); uiHooks.openRadioSettingsView?.({ from: 'settings' }); },
  });

  const handleSettingsTrigger = (hit) => {
    if (hit.id === 'fx-char-tags-btn') {
      if (uiState.currentChatChar && !String(uiState.currentChatChar).startsWith('group_')) openCharTagsModal(uiState.currentChatChar);
      return true;
    }
    if (hit.hasAttribute('data-open-fx-settings')) { openFeixunSettingsView(); bindLazyContainers(); return true; }
    if (hit.hasAttribute('data-open-fx-api')) { openApiSettingsView(); return true; }
    if (hit.hasAttribute('data-open-moments-settings')) { uiHooks.openMomentsSettingsView(); return true; }
    if (hit.hasAttribute('data-open-forum-settings')) { uiHooks.openForumSettingsView(); return true; }
    if (hit.hasAttribute('data-open-bounty-settings')) { uiHooks.openBountySettingsView(); return true; }
    if (hit.hasAttribute('data-open-radio-settings')) {
      const fromRadio = Boolean(hit.closest('#fx-view-radio'));
      if (!fromRadio) uiHooks.closeRadioIfOpen?.('immediate');
      uiHooks.openRadioSettingsView?.({ from: fromRadio ? 'radio' : 'settings' });
      return true;
    }
    return false;
  };

  const headerEl = panelEl.querySelector('.fx-header-main');
  if (headerEl) {
    store.listen(headerEl, 'click', (ev) => {
      const hit = asElement(ev.target)?.closest?.('.fx-popover-item');
      if (hit && headerEl.contains(hit)) handleSettingsTrigger(hit);
    });
  }
  store.listen(panelEl, 'click', (ev) => {
    const popItem = asElement(ev.target)?.closest?.('.fx-hdr-popover .fx-popover-item');
    if (popItem && panelEl.contains(popItem) && (!headerEl || !headerEl.contains(popItem))) handleSettingsTrigger(popItem);
  });

  bindLazyContainers();
  bindMeProfileDossier(store, doc.getElementById('fx-view-me'), {
    onMutated: () => renderMeTab(),
    onOpenMoments: () => (uiHooks.openMomentsSubView ? uiHooks.openMomentsSubView({ push: true }) : navigateTo('discover:moments', { push: true })),
    onOpenCg: () => {
      uiHooks.ensureRouteMounted?.('cg:main');
      navigateTo('cg:main', { push: true });
      refreshAffections().then(() => uiHooks.renderCgTab?.()).catch(() => {});
    },
  });
  const avInput = doc.getElementById('fx-me-avatar-input');
  if (avInput) {
    store.listen(avInput, 'change', async (e) => {
      const inp = e.target;
      const file = inp?.files?.[0];
      if (inp) inp.value = '';
      if (!file) return;
      try { await applyUserAvatar(await cropSquareImageDataUrl(file, 152), '头像已更新'); } catch { /* ignore */ }
    });
  }

  const hostWin = getHostWin();
  if (hostWin) {
    store.listen(hostWin, 'wuwa:sync-prefs-changed', () => syncAboutUpdateToggles(p$));
    store.listen(hostWin, 'wuwa:mvu-updated', () => {
      if (
        doc.getElementById('fx-view-me')?.classList?.contains?.('active') ||
        doc.getElementById('fx-view-settings')?.classList?.contains?.('active')
      ) renderMeTab();
    });
    store.listen(hostWin, 'wuwa:worldbook-synced', () => {
      const ver = readCardVersionLabel();
      p$('#fx-me-about-ver, #fx-about-version').text(ver);
    });
  }
}
