/**
 * @file shell-layout.js
 * @description 终端主面板外壳控制：明暗双主题联动、顶部状态栏、全局后台横幅与底部双 Tab 切换
 */

import { escHtml } from '../../../shared/utils/dom.js';
import {
  getHostWin,
  getJQ,
  safeLocalStorage,
  notify,
  apiGetVariables,
  apiInsertOrAssignVariables,
  apiGetChatMessages,
} from '../core/host-env.js';
import { sharedQueue, uiState, uiHooks } from '../core/state.js';
import { getFxGlobalConfig } from '../core/storage-config.js';
import {
  getCurrentGameTime,
  fxValidateTime,
  getDisplayName,
} from '../core/time-quote.js';
import { dispatchFeixunSync } from '../core/worldbook-sync.js';
import { stopAllFeixunQueueTasks } from '../core/task-queue.js';
import { fxExitBatchMode } from '../core/send-delete.js';
import { LS_THEME } from '../data/cg-embedded-map.js';
import {
  cgState,
  writeGlobalCgConfig,
  refreshAffections,
} from '../core/cg-store.js';
import {
  updateFloatingBallBadge,
  fxSyncResetPill,
  fxApplyPanelPosition,
  fxResetPanelPosition,
  initPanelDragAndFloatingBall,
} from './shell-drag-ball.js';

export {
  updateFloatingBallBadge,
  fxSyncResetPill,
  fxApplyPanelPosition,
  fxResetPanelPosition,
};

export function isPanelVisible() {
  const p$ = getJQ();
  return Boolean(p$ && p$('#fx-main-panel').is(':visible'));
}

export function fxApplyAppearanceConfig(override) {
  const p$ = getJQ();
  if (!p$) return;
  const $panel = p$('#fx-main-panel');
  if (!$panel.length) return;
  const cfg = getFxGlobalConfig();
  const opacityPct = Math.max(50, Math.min(100, Math.round(typeof override?.panel_opacity === 'number' ? override.panel_opacity : cfg.panel_opacity)));
  const fontSize = Math.max(11, Math.min(20, Math.round(typeof override?.ui_font_size === 'number' ? override.ui_font_size : cfg.ui_font_size)));
  const alpha = +(opacityPct / 100).toFixed(2);
  const subAlpha = +Math.min(1, alpha + 0.04).toFixed(2);
  const isDark = $panel.attr('data-theme') === 'dark';
  const el = $panel[0];
  if (isDark) {
    el.style.setProperty('--fx-bg', alpha >= 1 ? '#1e2026' : `rgba(30, 32, 38, ${alpha})`);
    el.style.setProperty('--fx-header-bg', alpha >= 1 ? '#16181d' : `rgba(22, 24, 29, ${subAlpha})`);
    el.style.setProperty('--fx-input-bg', alpha >= 1 ? '#1a202c' : `rgba(26, 32, 44, ${subAlpha})`);
    el.style.setProperty('--fx-list-item-bg', alpha >= 1 ? '#262c36' : `rgba(38, 44, 54, ${alpha})`);
  } else {
    el.style.setProperty('--fx-bg', alpha >= 1 ? '#f5f6fa' : `rgba(245, 246, 250, ${alpha})`);
    el.style.setProperty('--fx-header-bg', alpha >= 1 ? '#ffffff' : `rgba(255, 255, 255, ${subAlpha})`);
    el.style.setProperty('--fx-input-bg', alpha >= 1 ? '#ffffff' : `rgba(255, 255, 255, ${subAlpha})`);
    el.style.setProperty('--fx-list-item-bg', alpha >= 1 ? '#ffffff' : `rgba(255, 255, 255, ${alpha})`);
  }
  el.style.backdropFilter = alpha < 1 ? 'blur(18px)' : 'none';
  el.style.webkitBackdropFilter = alpha < 1 ? 'blur(18px)' : 'none';
  el.style.setProperty('--fx-font-size', `${fontSize}px`);
  el.style.setProperty('--fx-font-scale', (fontSize / 13).toFixed(4));
}

export function applyUnifiedTheme(nextTheme, persist = true) {
  const theme = nextTheme === 'dark' ? 'dark' : 'light';
  cgState.theme = theme;
  const p$ = getJQ();
  if (p$) {
    p$('#fx-theme-switch').prop('checked', theme === 'dark');
    p$('#fx-main-panel').attr('data-theme', theme);
    p$('.fx-set-scope').attr('data-theme', theme);
    if (uiState.floatingBall) uiState.floatingBall.attr('data-theme', theme);
    fxApplyAppearanceConfig();
  }
  if (persist) {
    try { safeLocalStorage()?.setItem(LS_THEME, theme); } catch { /* ignore */ }
    apiInsertOrAssignVariables({ fx_theme_mode: theme }, { type: 'global' }).catch(() => {});
    writeGlobalCgConfig(cgState.cgMap, theme);
  }
}

export function syncHeaderAndViews() {
  const p$ = getJQ();
  if (!p$) return;
  p$('.fx-bottom-tab').each(function () {
    p$(this).toggleClass('active', p$(this).attr('data-root-tab') === uiState.activeRootTab);
  });
  p$('.fx-view').removeClass('active fx-anim-fade-up');

  if (uiState.activeRootTab === 'cg') {
    if (uiState.batchMode) fxExitBatchMode();
    p$('#fx-view-cg').addClass('active fx-anim-fade-up');
    p$('#fx-bottom-tabs').css('display', 'flex');
    p$('#fx-header-title').text('终端 · CG图鉴');
    p$('#fx-header-sign, #fx-back-btn, #fx-summary-btn, #fx-group-mgr-btn, #fx-settings-btn, #fx-api-btn').hide();
    p$('#cg-check-update, #cg-clear-cache, #fx-theme-container').show();
    return;
  }

  p$('#cg-check-update, #cg-clear-cache').hide();
  const sub = uiState.activeSubView || 'list';
  if (sub !== 'chat' && uiState.batchMode) fxExitBatchMode();
  p$(`#fx-view-${sub}`).addClass('active fx-anim-fade-up');

  if (sub === 'list') {
    p$('#fx-bottom-tabs').css('display', 'flex');
    p$('#fx-header-title').text('终端 · 飞讯');
    p$('#fx-header-sign, #fx-back-btn, #fx-summary-btn, #fx-group-mgr-btn').hide();
    p$('#fx-settings-btn, #fx-api-btn, #fx-theme-container').show();
  } else if (sub === 'chat') {
    const ck = uiState.currentChatChar || '';
    p$('#fx-bottom-tabs').hide();
    p$('#fx-header-title').text(getDisplayName(ck));
    p$('#fx-back-btn, #fx-summary-btn, #fx-settings-btn, #fx-api-btn, #fx-header-sign').show();
    p$('#fx-group-mgr-btn').toggle(ck.startsWith('group_'));
    p$('#fx-theme-container').hide();
  } else if (sub === 'add-char') {
    p$('#fx-bottom-tabs').hide();
    p$('#fx-header-title').text('添加自定义角色');
    p$('#fx-header-sign, #fx-summary-btn, #fx-group-mgr-btn, #fx-theme-container').hide();
    p$('#fx-back-btn, #fx-settings-btn, #fx-api-btn').show();
  }
}

export function switchSubView(subView) {
  uiState.activeRootTab = 'feixun';
  uiState.activeSubView = subView;
  syncHeaderAndViews();
}

export function switchRootTab(nextTab) {
  const target = nextTab === 'cg' ? 'cg' : 'feixun';
  if (target === 'cg') {
    if (uiState.activeRootTab === 'cg') return;
    uiState.activeRootTab = 'cg';
    syncHeaderAndViews();
    refreshAffections().then(() => uiHooks.renderCgTab());
    return;
  }
  const p$ = getJQ();
  if (p$) {
    p$('#fx-unauth-mask').css('display', detectUnauthOpeningState() ? 'flex' : 'none');
  }
  uiState.activeRootTab = 'feixun';
  uiState.currentChatChar = null;
  uiHooks.renderContactList();
}

function detectUnauthOpeningState() {
  try {
    const msg0 = apiGetChatMessages(0);
    const msgLatest = apiGetChatMessages(-1);
    if (msg0 && msg0.length > 0) {
      const firstMsg = String(msg0[0].message || '');
      if (
        firstMsg.includes('【鸣潮封面】') ||
        firstMsg.includes('data-opening-index-panel') ||
        firstMsg.includes('AI_HIDE_OPENING_INDEX_START')
      ) {
        return true;
      }
      if (
        firstMsg.includes('[角色创建与故事开场]') &&
        msgLatest &&
        msgLatest.length > 0 &&
        msgLatest[0].message_id <= 1
      ) {
        return true;
      }
    }
  } catch { /* ignore */ }
  return false;
}

export function openTerminalPanel({ tab = 'feixun', cgCharacter = null, skipUnauth = false } = {}) {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-unauth-mask').css('display', !skipUnauth && detectUnauthOpeningState() ? 'flex' : 'none');

  if (cgCharacter && cgState.cgMap.角色[cgCharacter]) {
    cgState.curChar = cgCharacter;
    cgState.curForm = (cgState.cgMap.角色[cgCharacter].形态 || ['默认'])[0];
  }

  const $panel = p$('#fx-main-panel');
  const wasHidden = $panel.is(':hidden');
  if (wasHidden) {
    p$('#fx-backdrop').addClass('fx-backdrop-show');
    $panel.removeClass('fx-anim-up fx-anim-down').css('display', 'flex');
    fxApplyPanelPosition({ reload: true });
    void $panel[0].offsetWidth;
    $panel.addClass('fx-anim-up');
  }

  uiState.activeRootTab = tab === 'cg' ? 'cg' : 'feixun';
  if (uiState.activeRootTab === 'feixun' && wasHidden) {
    uiState.currentChatChar = null;
    uiHooks.renderContactList();
  } else {
    syncHeaderAndViews();
    if (uiState.activeRootTab === 'cg') refreshAffections().then(() => uiHooks.renderCgTab());
  }
  updateGlobalBannerUI();
}

export async function executeCloseTerminal() {
  sharedQueue.maskedCharKey = null;
  await dispatchFeixunSync();
  const p$ = getJQ();
  if (!p$) return;
  const $panel = p$('#fx-main-panel');
  $panel.removeClass('fx-anim-up').addClass('fx-anim-down');
  p$('#fx-backdrop').removeClass('fx-backdrop-show');
  fxSyncResetPill(true);
  setTimeout(() => $panel.hide().removeClass('fx-anim-down'), 250);
  uiState.currentChatChar = null;
  fxExitBatchMode();
}

export function updateGlobalBannerUI() {
  const p$ = getJQ();
  if (!p$) return;
  const $bar = p$('#fx-global-status');
  if (!$bar.length) return;
  const qLen = sharedQueue.generationQueue.length;
  const sLen = sharedQueue.summaryQueue.length;
  if (sharedQueue.isQueueRunning || qLen > 0) {
    const desc = escHtml(sharedQueue.currentTaskDesc || '处理中...');
    const extra = qLen > 1 ? ` (排队 ${qLen} 条)` : '';
    $bar.html(
      `<span><i class="fa-solid fa-spinner fa-spin" style="margin-right:6px;"></i>${desc}${extra}</span>` +
      `<button type="button" id="fx-stop-queue-btn" style="background:#e53e3e;color:#fff;border:none;border-radius:999px;padding:3px 10px;font-size:11px;cursor:pointer;">停止</button>`
    ).css('display', 'flex');
    $bar.find('#fx-stop-queue-btn').on('click', (e) => { e.stopPropagation(); stopAllFeixunQueueTasks(); });
  } else if (sharedQueue.isSummaryRunning && sLen > 0) {
    $bar.html(`<span><i class="fa-solid fa-book-bookmark fa-fade" style="margin-right:6px;"></i>后台记忆归档中 (剩余 ${sLen} 批)...</span>`).css('display', 'flex');
  } else {
    $bar.empty().hide();
  }
}

export function updateCurrentTimeBarUI() {
  const p$ = getJQ();
  if (!p$) return;
  const $bar = p$('#fx-header-time');
  if (!$bar.length) return;
  const curTime = getCurrentGameTime();
  const isValid = fxValidateTime(curTime);
  p$('#fx-current-time-text').text(curTime || '未知时间');
  p$('#fx-current-time-warn').toggle(!isValid);
  $bar.toggleClass('fx-time-bar-invalid', !isValid);
}

function fxInitBatteryStatus() {
  const p$ = getJQ();
  if (!p$) return;
  const applyBattery = (levelRatio, charging) => {
    const clamped = Math.max(0, Math.min(1, Number.isFinite(levelRatio) ? levelRatio : 1));
    const pct = Math.round(clamped * 100);
    const fillW = Math.max(1.6, +(clamped * 15.5).toFixed(2));
    const $fill = p$('#fx-battery-fill');
    const $bolt = p$('#fx-battery-bolt');
    const $wrap = p$('#fx-status-battery');
    if ($fill.length) {
      $fill.attr('width', fillW);
      $fill.attr('fill', charging ? '#34c759' : pct <= 20 ? '#e53e3e' : 'currentColor');
    }
    if ($bolt.length) $bolt.toggle(Boolean(charging));
    if ($wrap.length) $wrap.attr('title', `终端电量 ${pct}%${charging ? '（充电中）' : ''}`);
  };
  applyBattery(1, false);
  try {
    const nav = getHostWin().navigator || navigator;
    if (nav && typeof nav.getBattery === 'function') {
      nav.getBattery().then((bat) => {
        if (!bat) return;
        const sync = () => applyBattery(bat.level, bat.charging);
        sync();
        if (typeof bat.addEventListener === 'function') {
          bat.addEventListener('levelchange', sync);
          bat.addEventListener('chargingchange', sync);
        }
      }).catch(() => {});
    }
  } catch { /* ignore */ }
}

async function fxEditGlobalCurrentTime() {
  const p$ = getJQ();
  if (!p$) return;
  const oldTime = getCurrentGameTime();
  const modalId = 'fx-edit-global-time-modal';
  p$('#' + modalId).remove();
  p$('body').append(`
    <div class="fx-modal fx-set-scope" id="${modalId}" style="display:flex;" data-theme="${p$('#fx-main-panel').attr('data-theme') || 'light'}">
      <div class="fx-modal-content fx-set-shell">
        <div class="fx-set-head"><span class="rule"></span><div class="ttl"><h3>修改当前游戏时间</h3></div><span class="rule"></span></div>
        <div class="fx-modal-body fx-set-body">
          <div class="fx-set-sec"><div class="fx-set-sec-head"><span class="dot"></span><span class="t">当前时间变量</span><span class="ln"></span></div><div class="fx-set-card" style="padding:12px 14px;"><div class="fx-set-field"><span class="f-lbl">直接更新 MVU 变量的「当前时间」</span><input type="text" id="fx-gt-input" class="fx-set-input" value="${escHtml(oldTime || '')}"></div></div></div>
          <div class="fx-set-sec"><div class="fx-set-sec-head"><span class="dot"></span><span class="t">格式说明</span><span class="ln"></span></div><div class="fx-set-cap">标准格式：第N年 M月D日 周X HH:MM<br>示例：第1年 4月6日 周日 18:50</div></div>
        </div>
        <div class="fx-modal-footer fx-set-foot" style="justify-content:flex-end; gap:8px;"><button type="button" class="fx-set-btn fx-gt-cancel">取消</button><button type="button" class="fx-set-done fx-gt-confirm">确认</button></div>
      </div>
    </div>
  `);
  p$('#' + modalId + ' .fx-gt-cancel').on('click', () => p$('#' + modalId).remove());
  p$('#' + modalId + ' .fx-gt-confirm').on('click', async () => {
    const newTime = String(p$('#fx-gt-input').val() || '').trim();
    if (!newTime) { notify('warning', '时间不能为空'); return; }
    try {
      const mvuData = apiGetVariables({ type: 'message', message_id: -1 });
      if (mvuData?.stat_data) {
        mvuData.stat_data['当前时间'] = newTime;
        await apiInsertOrAssignVariables(mvuData, { type: 'message', message_id: -1 });
      }
    } catch { /* ignore */ }
    p$('#' + modalId).remove();
    updateCurrentTimeBarUI();
    if (uiState.currentChatChar) uiHooks.renderChatMessages(uiState.currentChatChar, false);
    notify('success', '当前时间已更新为：' + newTime);
  });
}

export function bindShellDragAndBall(disposables) {
  const p$ = getJQ();
  if (!p$) return;
  initPanelDragAndFloatingBall(disposables, openTerminalPanel);
  p$('#fx-bottom-tabs').on('click', '.fx-bottom-tab', function () { switchRootTab(p$(this).attr('data-root-tab')); });
  p$('#fx-theme-switch').on('change', function () { applyUnifiedTheme(p$(this).is(':checked') ? 'dark' : 'light', true); });
  p$('#fx-close-btn, #fx-backdrop').on('click', () => executeCloseTerminal());
  p$('#fx-unauth-close-btn').on('click', () => executeCloseTerminal());
  p$('#fx-panel-reset-pill').on('click', (e) => { e.stopPropagation(); fxResetPanelPosition(true); });
  p$('#fx-header-time').on('click', (e) => { e.stopPropagation(); fxEditGlobalCurrentTime(); });
  fxInitBatteryStatus();
  updateCurrentTimeBarUI();
  updateFloatingBallBadge();
}
