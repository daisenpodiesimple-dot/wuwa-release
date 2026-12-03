/**
 * @file me-tab-ui.js
 * @description 终端「我」页签与一级「设置」列表、本人头像/个性签名、右上角气泡菜单与顶部搜索条控制
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import {
  getHostDoc,
  getHostWin,
  getJQ,
  notify,
  getPlayerName,
  safeLocalStorage,
  apiGetVariables,
} from '../core/host-env.js';
import { uiHooks, uiState } from '../core/state.js';
import { cgState } from '../core/cg-store.js';
import {
  getFxUserProfile,
  saveFxUserProfile,
} from '../core/storage-config.js';
import { notifyFeixunUserAvatarChanged } from '../core/group-assets-bridge.js';
import { renderAllMainlineSmsCards } from '../core/mainline-sms-cards.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { fxOrigAvatarUrls } from '../core/image-cache.js';
import { resolveTerminalIconItem } from '../data/terminal-icons.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-loader.js';
import { syncHeaderAndViews } from './shell-layout.js';
import {
  openGeneralSettingsView,
  openFeixunSettingsView,
  runClearFxImageCache,
  runResetGeneralSettings,
  runResetFeixunSettings,
} from './settings-modals-ui.js';
import { openApiSettingsView } from './api-summary-modals-ui.js';
import { openCharTagsModal } from './char-tags-modal.js';
import {
  toggleHdrPopover,
  closeHdrPopover,
  closeAllHdrPopovers,
  openFxModal,
  closeFxModal,
} from './drag-tabs-helper.js';

const SILENT_AUTO_CHANGELOG_KEY = 'wuwa_v2_silent_auto_changelog';
const CACHED_VERSION_LABEL_KEY = 'wuwa_v2_cached_version_label';

function getSyncHubHandle() {
  const hostWin = getHostWin();
  return (
    (hostWin && hostWin[ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB]) ||
    globalThis[ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB] ||
    null
  );
}

function readAutoChangelogEnabled() {
  const hub = getSyncHubHandle();
  if (hub && typeof hub.isAutoChangelogEnabled === 'function') {
    return Boolean(hub.isAutoChangelogEnabled());
  }
  try {
    return safeLocalStorage()?.getItem(SILENT_AUTO_CHANGELOG_KEY) !== '1';
  } catch {
    return true;
  }
}

function writeAutoChangelogEnabled(enabled) {
  const hub = getSyncHubHandle();
  if (hub && typeof hub.setAutoChangelogEnabled === 'function') {
    hub.setAutoChangelogEnabled(Boolean(enabled));
    return;
  }
  try {
    const ls = safeLocalStorage();
    if (!ls) return;
    if (enabled) ls.removeItem(SILENT_AUTO_CHANGELOG_KEY);
    else ls.setItem(SILENT_AUTO_CHANGELOG_KEY, '1');
  } catch {
    // ignore
  }
}

function readCardVersionLabel() {
  const hub = getSyncHubHandle();
  if (hub && typeof hub.getLatestVersionInfo === 'function') {
    const info = hub.getLatestVersionInfo();
    if (info && info.versionLabel) return String(info.versionLabel).replace(/^丨+/, '');
  }
  try {
    return (safeLocalStorage()?.getItem(CACHED_VERSION_LABEL_KEY) || '').replace(/^丨+/, '');
  } catch {
    return '';
  }
}

export function renderAboutCardView() {
  const p$ = getJQ();
  if (!p$) return;
  const logoItem = resolveTerminalIconItem('rover');
  const logoSrc = fxResolveEmojiRenderSrc(logoItem.url);
  const $logo = p$('#fx-about-logo-img');
  if ($logo.length && logoSrc && $logo.attr('src') !== logoSrc) {
    $logo.attr('src', logoSrc);
  }
  const ver = readCardVersionLabel();
  p$('#fx-about-version').text(ver);
  p$('#fx-about-auto-changelog').prop('checked', readAutoChangelogEnabled());
}

export function openAboutCardView() {
  const p$ = getJQ();
  if (!p$) return;
  uiState.activeOverlayView = 'about';
  renderAboutCardView();
  const scrollEl = p$('#fx-view-about .fx-set-sub-scroll')[0];
  if (scrollEl) scrollEl.scrollTop = 0;
  syncHeaderAndViews();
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

export function renderMeTab() {
  const p$ = getJQ();
  if (!p$) return;
  const $view = p$('#fx-view-me');
  if (!$view.length) return;

  p$('#fx-me-name').text(getPlayerName() || '漂泊者');

  const profile = getFxUserProfile();
  const hasAvatar = Boolean(profile.avatar);
  const preset = resolvePlayerRoverPresetAvatar();
  const isUsingPreset = Boolean(preset && profile.avatar === preset.url);
  const $img = p$('#fx-me-avatar-img');
  p$('#fx-me-avatar-trigger').toggleClass('has-avatar', hasAvatar);
  if (hasAvatar) {
    const isRemote = /^https?:\/\//i.test(profile.avatar);
    const renderSrc = isRemote ? fxResolveEmojiRenderSrc(profile.avatar) : profile.avatar;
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
  if (preset && !isUsingPreset) {
    $presetBtn.attr('title', `使用${preset.key}预设头像`).show();
  } else {
    $presetBtn.hide();
  }

  const sig = profile.signature;
  p$('#fx-me-sig-text').text(sig ? `个性签名：${sig}` : '添加个性签名');
  p$('#fx-theme-switch').prop('checked', p$('#fx-main-panel').attr('data-theme') === 'dark');
  p$('#fx-me-about-ver').text(readCardVersionLabel());
}

export function bindMeTabEvents(disposables) {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$) return;

  p$('#fx-header-plus-btn').on('click', function (e) {
    e.stopPropagation();
    toggleHdrPopover(p$('#fx-plus-popover'), p$(this));
  });

  p$('#cg-header-plus-btn').on('click', function (e) {
    e.stopPropagation();
    toggleHdrPopover(p$('#fx-cg-popover'), p$(this));
  });

  p$('#fx-chat-more-btn').on('click', function (e) {
    e.stopPropagation();
    toggleHdrPopover(p$('#fx-chat-more-popover'), p$(this));
  });

  p$('#fx-char-tags-btn').on('click', () => {
    if (uiState.currentChatChar && !String(uiState.currentChatChar).startsWith('group_')) {
      openCharTagsModal(uiState.currentChatChar);
    }
  });

  p$('.fx-hdr-popover').on('click', '.fx-popover-item', function () {
    closeHdrPopover(p$(this).closest('.fx-hdr-popover'), false);
  });

  p$('#fx-header-search-btn').on('click', (e) => {
    e.stopPropagation();
    closeAllHdrPopovers(false);
    const $bar = p$('#fx-list-search-bar');
    const willOpen = !$bar.hasClass('is-open');
    $bar.toggleClass('is-open', willOpen);
    p$('#fx-header-search-btn').toggleClass('is-active', willOpen);
    if (willOpen) {
      setTimeout(() => {
        try { p$('#fx-search-input')[0]?.focus(); } catch { /* ignore */ }
      }, 40);
    } else {
      const $inp = p$('#fx-search-input');
      if ($inp.val()) {
        $inp.val('');
        p$('#fx-search-clear').hide();
        uiHooks.buildContactList();
      }
    }
  });

  p$('#cg-header-search-btn').on('click', (e) => {
    e.stopPropagation();
    closeAllHdrPopovers(false);
    const $bar = p$('#cg-search-bar');
    const willOpen = !$bar.hasClass('is-open');
    $bar.toggleClass('is-open', willOpen);
    p$('#cg-header-search-btn').toggleClass('is-active', willOpen);
    if (willOpen) {
      setTimeout(() => {
        try { p$('#cg-search-input')[0]?.focus(); } catch { /* ignore */ }
      }, 40);
    } else {
      const $inp = p$('#cg-search-input');
      if ($inp.val()) {
        $inp.val('');
        p$('#cg-search-clear').hide();
        cgState.searchQuery = '';
        uiHooks.renderCgTab();
      }
    }
  });

  if (doc && disposables) {
    const handleHdrPopoverOutsideClick = (ev) => {
      if (!p$('.fx-hdr-popover.is-open').length) return;
      if (
        p$(ev.target).closest(
          '.fx-hdr-popover, #fx-header-plus-btn, #cg-header-plus-btn, #fx-chat-more-btn, #fx-moments-plus-btn'
        ).length
      ) {
        return;
      }
      closeAllHdrPopovers(false);
      ev.preventDefault();
      ev.stopPropagation();
    };
    disposables.listen(doc, 'click', handleHdrPopoverOutsideClick, true);
  }

  p$('#fx-main-panel').on('click', '[data-close-fx-modal]', function (e) {
    e.stopPropagation();
    closeFxModal(p$(this).closest('.fx-modal'));
  });

  p$('#fx-me-avatar-trigger').on('click', (e) => {
    if (p$(e.target).is('#fx-me-avatar-input')) return;
    const inp = p$('#fx-me-avatar-input')[0];
    if (inp) inp.click();
  });

  p$('#fx-me-avatar-input').on('change', function () {
    const file = this.files && this.files[0];
    if (!file) return;
    const reader = new FileReader();
    reader.addEventListener('load', (ev) => {
      const img = new Image();
      img.addEventListener('load', async () => {
        const canvas = (doc || document).createElement('canvas');
        const size = 152;
        canvas.width = size;
        canvas.height = size;
        const ctx = canvas.getContext('2d');
        const srcSize = Math.min(img.width, img.height);
        const sx = (img.width - srcSize) / 2;
        const sy = (img.height - srcSize) / 2;
        ctx.drawImage(img, sx, sy, srcSize, srcSize, 0, 0, size, size);
        let dataUrl = '';
        try {
          dataUrl = canvas.toDataURL('image/webp', 0.92);
        } catch {
          dataUrl = canvas.toDataURL('image/png');
        }
        await saveFxUserProfile({ avatar: dataUrl });
        notifyFeixunUserAvatarChanged();
        renderAllMainlineSmsCards(false);
        renderMeTab();
        notify('success', '头像已更新');
      });
      img.addEventListener('error', () => notify('error', '图片加载失败'));
      img.src = String(ev.target?.result || '');
    });
    reader.readAsDataURL(file);
    this.value = '';
  });

  p$('#fx-me-avatar-preset').on('click', async (e) => {
    e.stopPropagation();
    const preset = resolvePlayerRoverPresetAvatar();
    if (!preset) {
      notify('warning', '当前存档未匹配到漂泊者性别预设');
      return;
    }
    await saveFxUserProfile({ avatar: preset.url });
    p$('#fx-me-avatar-input').val('');
    notifyFeixunUserAvatarChanged();
    renderAllMainlineSmsCards(false);
    renderMeTab();
    notify('success', `已设为${preset.key}预设头像`);
  });

  p$('#fx-me-avatar-del').on('click', async (e) => {
    e.stopPropagation();
    await saveFxUserProfile({ avatar: '' });
    p$('#fx-me-avatar-input').val('');
    notifyFeixunUserAvatarChanged();
    renderAllMainlineSmsCards(false);
    renderMeTab();
    notify('info', '已移除头像');
  });

  p$('#fx-me-sig-btn').on('click', () => {
    const curSig = getFxUserProfile().signature || '';
    p$('#fx-sig-input').val(curSig);
    openFxModal('#fx-sig-modal');
    setTimeout(() => {
      try { p$('#fx-sig-input')[0]?.focus(); } catch { /* ignore */ }
    }, 30);
  });

  p$('#fx-sig-cancel').on('click', () => closeFxModal('#fx-sig-modal'));
  p$('#fx-sig-clear').on('click', () => {
    p$('#fx-sig-input').val('');
    try { p$('#fx-sig-input')[0]?.focus(); } catch { /* ignore */ }
  });
  p$('#fx-sig-save').on('click', async () => {
    const nextSig = String(p$('#fx-sig-input').val() || '').trim();
    await saveFxUserProfile({ signature: nextSig });
    closeFxModal('#fx-sig-modal');
    renderMeTab();
    notify('success', nextSig ? '个性签名已保存' : '个性签名已清空');
  });

  p$('#fx-group-modal, #fx-sig-modal, #fx-summary-modal, #fx-proactive-wl-modal, #fx-proactive-bl-modal, #fx-group-mgr-modal')
    .on('click', function (e) {
      if (e.target === this) closeFxModal(this);
    });

  p$('#fx-me-theme-row').on('click', (e) => {
    if (p$(e.target).closest('.fx-toggle').length) return;
    p$('#fx-theme-switch').trigger('click');
  });

  p$('#fx-me-open-general').on('click', () => openGeneralSettingsView());
  p$('#fx-me-open-feixun').on('click', () => openFeixunSettingsView());
  p$('#fx-me-open-moments').on('click', () => uiHooks.openMomentsSettingsView());
  p$('#fx-me-open-about').on('click', () => openAboutCardView());
  p$('#fx-main-panel').on('click', '[data-open-fx-settings]', () => openFeixunSettingsView());
  p$('#fx-main-panel').on('click', '[data-open-moments-settings]', () => uiHooks.openMomentsSettingsView());
  p$('#fx-main-panel').on('click', '[data-open-fx-api]', () => openApiSettingsView());

  p$('#fx-about-check-update').on('click', async () => {
    const hub = getSyncHubHandle();
    if (!hub || typeof hub.runSyncCheck !== 'function') {
      notify('warning', '云端同步模块尚未就绪，请稍后再试');
      return;
    }
    await hub.runSyncCheck({ manual: true });
    renderAboutCardView();
  });

  p$('#fx-about-changelog').on('click', async () => {
    const hub = getSyncHubHandle();
    if (!hub || typeof hub.openChangelogViewer !== 'function') {
      notify('warning', '云端同步模块尚未就绪，请稍后再试');
      return;
    }
    await hub.openChangelogViewer();
  });

  p$('#fx-about-auto-changelog').on('change', function () {
    writeAutoChangelogEnabled(Boolean(this.checked));
  });

  const hostWin = getHostWin();
  if (hostWin && disposables) {
    disposables.listen(hostWin, 'wuwa:sync-prefs-changed', () => {
      p$('#fx-about-auto-changelog').prop('checked', readAutoChangelogEnabled());
    });
    disposables.listen(hostWin, 'wuwa:worldbook-synced', () => {
      const ver = readCardVersionLabel();
      p$('#fx-me-about-ver').text(ver);
      p$('#fx-about-version').text(ver);
    });
  }

  p$('#fx-me-clear-fx-cache').on('click', () => runClearFxImageCache());
  p$('#fx-reset-general-defaults').on('click', async () => { await runResetGeneralSettings(); });
  p$('#fx-reset-feixun-defaults').on('click', async () => { await runResetFeixunSettings(); });

  // 为内嵌设置页面、关于页、添加角色页、好友动态与匿名论坛提供触屏右滑返回
  let sx = 0;
  let sy = 0;
  p$('#fx-view-set-general, #fx-view-set-feixun, #fx-view-set-moments, #fx-view-api, #fx-view-about, #fx-view-add-char, #fx-view-moments, #fx-view-forum')
    .on('touchstart', (e) => {
      if (p$(e.target).is('input, textarea, select')) { sx = 99999; return; }
      sx = e.changedTouches[0].screenX;
      sy = e.changedTouches[0].screenY;
    })
    .on('touchend', (e) => {
      if (e.changedTouches[0].screenX - sx > 64 && Math.abs(e.changedTouches[0].screenY - sy) < 42) {
        p$('#fx-back-btn').trigger('click');
      }
    });
}
