/**
 * @file shell-statusbar.js
 * @description 终端顶部状态栏（当前游戏时间显示/编辑、实时电量）与全局后台生成/归档横幅
 */

import { refreshChatMutationControls } from './chat-mutation-ui.js';
import { escHtml } from '../../../shared/utils/dom.js';
import { getHostWin, getJQ, notify } from '../core/host-env.js';
import { sharedQueue, uiState, uiHooks } from '../core/state.js';
import { getCurrentGameTime, fxValidateTime } from '../core/time-quote.js';
import { stopAllFeixunQueueTasks, stopSummaryQueueTasks } from '../core/task-queue.js';
import { checkAndFireDueCheckpoints } from '../core/mainline-coordinator.js';
import { mutateMvu } from '../core/services/mvu-bridge.js';
import { createDynamicModal } from './kit/overlay.js';
import { closeModal } from './kit/dialog.js';
import { syncPanelHeaderHeight } from './kit/media.js';

export function updateGlobalBannerUI() {
  refreshChatMutationControls();
  const p$ = getJQ();
  if (!p$) return;
  const $bar = p$('#fx-global-status');
  if (!$bar.length) return;
  const $panel = p$('#fx-main-panel');
  const qLen = sharedQueue.generationQueue.length;
  const sLen = sharedQueue.summaryQueue.length;
  if (sharedQueue.isQueueRunning || qLen > 0) {
    const activeType = sharedQueue.generationQueue[0]?.type || '';
    const iconCls =
      activeType === 'availability'
        ? 'fa-solid fa-shield-halved fa-fade'
        : activeType === 'redpacket_claim'
          ? 'fa-solid fa-envelope-open-text fa-fade'
          : 'fa-solid fa-spinner fa-spin';
    const desc = escHtml(sharedQueue.currentTaskDesc || '处理中...');
    const extra = qLen > 1 ? ` (排队 ${qLen} 条)` : '';
    $bar.html(
      `<span><i class="${iconCls} fx-banner-ico"></i>${desc}${extra}</span>` +
      '<button type="button" id="fx-stop-queue-btn" class="fx-banner-stop-btn">停止</button>'
    ).css('display', 'flex');
    $bar.find('#fx-stop-queue-btn').on('click', (e) => { e.stopPropagation(); stopAllFeixunQueueTasks(); });
    $panel.addClass('fx-has-global-status');
  } else if (sharedQueue.isSummaryRunning && sLen > 0) {
    $bar.html(
      `<span><i class="fa-solid fa-book-bookmark fa-fade fx-banner-ico"></i>后台记忆归档中 (剩余 ${sLen} 批)...</span>` +
      '<button type="button" id="fx-stop-summary-btn" class="fx-banner-stop-btn">停止</button>'
    ).css('display', 'flex');
    $bar.find('#fx-stop-summary-btn').on('click', (e) => { e.stopPropagation(); stopSummaryQueueTasks(); });
    $panel.addClass('fx-has-global-status');
  } else if ($panel.hasClass('fx-has-global-status') || $bar[0]?.style?.display !== 'none' || $bar[0]?.firstChild) {
    $bar.empty().hide();
    $panel.removeClass('fx-has-global-status');
    if ($panel.hasClass('fx-split') && uiState.currentChatChar) uiHooks.buildContactList?.();
  }
  syncPanelHeaderHeight();
}

export function updateCurrentTimeBarUI() {
  const p$ = getJQ();
  if (!p$) return;
  const $bar = p$('#fx-header-time');
  if (!$bar.length) return;
  const curTime = getCurrentGameTime();
  const isValid = fxValidateTime(curTime);
  const hhmm = isValid ? (String(curTime || '').match(/(\d{1,2}:\d{2})/)?.[1] || '') : '';
  p$('#fx-current-time-text').text(hhmm || curTime || '未知时间');
  $bar.attr('title', curTime ? `${curTime}（点击修改当前游戏时间）` : '点击修改当前游戏时间');
  p$('#fx-current-time-warn').toggle(!isValid);
  $bar.toggleClass('fx-time-bar-invalid', !isValid);
}

let batteryCleanup = null;
let batteryInitEpoch = 0;
const registeredStatusDisposables = new WeakSet();

/** 注销顶部状态栏电量事件监听与悬挂引用（幂等） */
export function cleanupStatusBarListeners() {
  batteryInitEpoch += 1;
  if (typeof batteryCleanup === 'function') {
    const cleanup = batteryCleanup;
    batteryCleanup = null;
    try { cleanup(); } catch { /* ignore */ }
  }
}

/** 初始化终端顶部状态栏电量显示与实时监听（支持传入 disposables 自动销毁，重复调用幂等） */
export function fxInitBatteryStatus(disposables = null) {
  cleanupStatusBarListeners();
  const myEpoch = batteryInitEpoch;
  if (disposables && typeof disposables.add === 'function' && !registeredStatusDisposables.has(disposables)) {
    registeredStatusDisposables.add(disposables);
    disposables.add(cleanupStatusBarListeners);
  }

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
        if (myEpoch !== batteryInitEpoch || !bat) return;
        const sync = () => applyBattery(bat.level, bat.charging);
        sync();
        if (typeof bat.addEventListener === 'function') {
          bat.addEventListener('levelchange', sync);
          bat.addEventListener('chargingchange', sync);
          let batRef = bat;
          batteryCleanup = () => {
            if (!batRef) return;
            try {
              if (typeof batRef.removeEventListener === 'function') {
                batRef.removeEventListener('levelchange', sync);
                batRef.removeEventListener('chargingchange', sync);
              }
            } finally {
              batRef = null;
            }
          };
        }
      }).catch(() => {});
    }
  } catch { /* ignore */ }
}

/** 弹窗修改 MVU 全局当前时间（走统一 mvu-bridge 域锁通道并校验写入结果） */
export async function fxEditGlobalCurrentTime() {
  const p$ = getJQ();
  if (!p$) return;
  const oldTime = getCurrentGameTime();
  const $m = createDynamicModal({
    id: 'fx-edit-global-time-modal',
    title: '修改当前游戏时间',
    bodyHtml:
      `<div class="fx-set-sec"><div class="fx-set-sec-head"><span class="dot"></span><span class="t">当前时间变量</span><span class="ln"></span></div><div class="fx-set-card fx-set-card-pad"><div class="fx-set-field"><span class="f-lbl">直接更新 MVU 变量的「当前时间」</span><input type="text" id="fx-gt-input" class="fx-set-input" value="${escHtml(oldTime || '')}"></div></div></div>` +
      '<div class="fx-set-sec"><div class="fx-set-sec-head"><span class="dot"></span><span class="t">格式说明</span><span class="ln"></span></div><div class="fx-set-cap">标准格式：新历N年 M月D日 周X HH:MM<br>示例：新历624年 4月6日 周日 18:50</div></div>',
    footerHtml: '<button type="button" class="fx-set-done fx-gt-confirm">确认</button>',
  });
  if (!$m) return;
  $m.find('.fx-gt-confirm').on('click', async () => {
    const newTime = String(p$('#fx-gt-input').val() || '').trim();
    if (!newTime) { notify('warning', '时间不能为空'); return; }
    let res;
    try {
      res = await mutateMvu(
        (statData) => {
          if (!statData['世界'] || typeof statData['世界'] !== 'object') {
            statData['世界'] = {};
          }
          if (statData['世界']['当前时间'] === newTime) return false;
          statData['世界']['当前时间'] = newTime;
          return true;
        },
        { source: 'statusbar-time-edit' }
      );
    } catch (err) {
      notify('error', '更新当前时间失败：' + (err?.message || err));
      return;
    }
    if (!res?.ok) {
      notify('warning', '当前存档尚未初始化 MVU 变量，无法写入时间');
      return;
    }
    closeModal($m, { remove: true });
    updateCurrentTimeBarUI();
    if (res.skipped) {
      notify('info', '当前时间未变化');
      return;
    }
    if (uiState.currentChatChar) uiHooks.renderChatMessages(uiState.currentChatChar, false);
    notify('success', '当前时间已更新为：' + newTime);
    checkAndFireDueCheckpoints(Infinity).catch(() => {});
  });
}
