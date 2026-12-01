/**
 * @file me-tab-ui.js
 * @description 终端「我」页签与一级「设置」列表、本人头像/个性签名、右上角气泡菜单与顶部搜索条控制
 */

import {
  getHostDoc,
  getJQ,
  notify,
  getPlayerName,
} from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import { cgState } from '../core/cg-store.js';
import { resolveTerminalIconItem } from '../data/terminal-icons.js';
import {
  getFxGlobalConfig,
  getFxUserProfile,
  saveFxUserProfile,
} from '../core/storage-config.js';
import { notifyFeixunUserAvatarChanged } from '../core/group-assets-bridge.js';
import { getProactiveConfig } from '../core/proactive-engine.js';
import { syncHeaderAndViews } from './shell-layout.js';
import {
  openSettingsSection,
  runClearFxImageCache,
  runResetDefaultSettings,
} from './settings-modals-ui.js';
import {
  toggleHdrPopover,
  closeHdrPopover,
  closeAllHdrPopovers,
} from './drag-tabs-helper.js';

export function renderMeTab() {
  const p$ = getJQ();
  if (!p$) return;
  const $view = p$('#fx-view-me');
  if (!$view.length) return;

  p$('#fx-me-name').text(getPlayerName() || '漂泊者');

  const profile = getFxUserProfile();
  const hasAvatar = Boolean(profile.avatar);
  p$('#fx-me-avatar-trigger').toggleClass('has-avatar', hasAvatar);
  if (hasAvatar) {
    p$('#fx-me-avatar-img').attr('src', profile.avatar).show();
    p$('#fx-me-avatar-empty').hide();
    p$('#fx-me-avatar-del').show();
  } else {
    p$('#fx-me-avatar-img').attr('src', '').hide();
    p$('#fx-me-avatar-empty').css('display', 'flex');
    p$('#fx-me-avatar-del').hide();
  }

  const sig = profile.signature;
  p$('#fx-me-sig-text').text(sig ? `个性签名：${sig}` : '添加个性签名');

  const cfg = getFxGlobalConfig();
  const isDark = p$('#fx-main-panel').attr('data-theme') === 'dark';
  p$('#fx-me-val-api').text(cfg.fx_custom_api?.enabled ? '自定义' : '默认');

  // 同步一级「设置」页面的简要状态
  p$('#fx-set-val-appearance').text(`${isDark ? '深色' : '浅色'} · 高度 ${cfg.panel_height_vh}%`);
  const iconItem = resolveTerminalIconItem(cfg.terminal_icon);
  const angleTxt = cfg.terminal_icon_angle
    ? ` ${cfg.terminal_icon_angle > 0 ? '+' : ''}${cfg.terminal_icon_angle}°`
    : '';
  p$('#fx-set-val-icon').text(`${iconItem.name}${angleTxt}`);
  p$('#fx-set-val-memory').text(`保留 ${cfg.retain_raw_count} 条`);
  const injectLabel =
    cfg.inject_mode === 'worldbook' ? '世界书' : cfg.inject_mode === 'both' ? '共存' : '正文';
  p$('#fx-set-val-inject').text(injectLabel);
  p$('#fx-set-val-proactive').text(getProactiveConfig().enabled ? '已开启' : '已关闭');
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
    disposables.listen(doc, 'click', (ev) => {
      if (
        !p$(ev.target).closest(
          '.fx-hdr-popover, #fx-header-plus-btn, #cg-header-plus-btn, #fx-chat-more-btn'
        ).length
      ) {
        closeAllHdrPopovers(false);
      }
    });
  }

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
        renderMeTab();
        notify('success', '头像已更新');
      });
      img.addEventListener('error', () => notify('error', '图片加载失败'));
      img.src = String(ev.target?.result || '');
    });
    reader.readAsDataURL(file);
    this.value = '';
  });

  p$('#fx-me-avatar-del').on('click', async (e) => {
    e.stopPropagation();
    await saveFxUserProfile({ avatar: '' });
    p$('#fx-me-avatar-input').val('');
    notifyFeixunUserAvatarChanged();
    renderMeTab();
    notify('info', '已移除头像');
  });

  p$('#fx-me-sig-btn').on('click', () => {
    const curSig = getFxUserProfile().signature || '';
    p$('#fx-sig-input').val(curSig);
    p$('#fx-sig-modal').css('display', 'flex');
    setTimeout(() => {
      try { p$('#fx-sig-input')[0]?.focus(); } catch { /* ignore */ }
    }, 30);
  });

  p$('#fx-sig-cancel').on('click', () => p$('#fx-sig-modal').hide());
  p$('#fx-sig-clear').on('click', () => {
    p$('#fx-sig-input').val('');
    try { p$('#fx-sig-input')[0]?.focus(); } catch { /* ignore */ }
  });
  p$('#fx-sig-save').on('click', async () => {
    const nextSig = String(p$('#fx-sig-input').val() || '').trim();
    await saveFxUserProfile({ signature: nextSig });
    p$('#fx-sig-modal').hide();
    renderMeTab();
    notify('success', nextSig ? '个性签名已保存' : '个性签名已清空');
  });

  p$('#fx-me-open-settings').on('click', () => {
    uiState.activeRootTab = 'me';
    uiState.activeMeSubView = 'settings';
    syncHeaderAndViews();
  });

  p$('#fx-view-settings').on('click', '[data-set-nav]', function () {
    const sec = p$(this).attr('data-set-nav');
    if (sec) openSettingsSection(sec);
  });

  p$('#fx-me-clear-fx-cache').on('click', () => runClearFxImageCache());
  p$('#fx-me-reset-defaults').on('click', async () => {
    await runResetDefaultSettings();
    renderMeTab();
  });

  // 为内嵌一级/二级设置与独立 API 页面提供触屏右滑返回
  let sx = 0;
  let sy = 0;
  p$('#fx-view-settings, #fx-view-settings-sub, #fx-view-api, #fx-view-add-char')
    .on('touchstart', (e) => {
      if (p$(e.target).is('input[type="range"]')) { sx = 99999; return; }
      sx = e.changedTouches[0].screenX;
      sy = e.changedTouches[0].screenY;
    })
    .on('touchend', (e) => {
      if (e.changedTouches[0].screenX - sx > 64 && Math.abs(e.changedTouches[0].screenY - sy) < 42) {
        p$('#fx-back-btn').trigger('click');
      }
    });
}
