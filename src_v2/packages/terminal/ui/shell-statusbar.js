/**
 * @file shell-statusbar.js
 * @description 终端顶部状态栏（当前游戏时间显示/编辑、实时电量）与全局后台生成/归档横幅
 */

import { escHtml } from '../../../shared/utils/dom.js';
import {
  getHostWin,
  getJQ,
  notify,
  apiGetVariables,
  apiInsertOrAssignVariables,
} from '../core/host-env.js';
import { sharedQueue, uiState, uiHooks } from '../core/state.js';
import { getCurrentGameTime, fxValidateTime } from '../core/time-quote.js';
import { stopAllFeixunQueueTasks } from '../core/task-queue.js';
import { checkAndFireDueCheckpoints } from '../core/mainline-coordinator.js';
import { openFxModal, closeFxModal } from './drag-tabs-helper.js';

export function updateGlobalBannerUI() {
  const p$ = getJQ();
  if (!p$) return;
  const $bar = p$('#fx-global-status');
  if (!$bar.length) return;
  const $panel = p$('#fx-main-panel');
  const hdrEl = $panel.find('.fx-header')[0];
  if (hdrEl && $panel[0]) {
    const h = Math.round(hdrEl.getBoundingClientRect().height);
    if (h > 0) $panel[0].style.setProperty('--fx-hdr-h', `${h}px`);
  }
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
    $panel.addClass('fx-has-global-status');
  } else if (sharedQueue.isSummaryRunning && sLen > 0) {
    $bar.html(`<span><i class="fa-solid fa-book-bookmark fa-fade" style="margin-right:6px;"></i>后台记忆归档中 (剩余 ${sLen} 批)...</span>`).css('display', 'flex');
    $panel.addClass('fx-has-global-status');
  } else {
    $bar.empty().hide();
    $panel.removeClass('fx-has-global-status');
  }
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

export function fxInitBatteryStatus() {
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

export async function fxEditGlobalCurrentTime() {
  const p$ = getJQ();
  if (!p$) return;
  const oldTime = getCurrentGameTime();
  const modalId = 'fx-edit-global-time-modal';
  p$('#' + modalId).remove();
  p$('#fx-main-panel').append(`
    <div class="fx-modal fx-set-scope" id="${modalId}" data-theme="${p$('#fx-main-panel').attr('data-theme') || 'light'}">
      <div class="fx-modal-content fx-set-shell">
        <button type="button" class="fx-prof-close fx-gt-cancel" title="关闭" aria-label="关闭"><svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg></button>
        <div class="fx-set-head"><span class="rule"></span><div class="ttl"><h3>修改当前游戏时间</h3></div><span class="rule"></span></div>
        <div class="fx-modal-body fx-set-body">
          <div class="fx-set-sec"><div class="fx-set-sec-head"><span class="dot"></span><span class="t">当前时间变量</span><span class="ln"></span></div><div class="fx-set-card" style="padding:12px 14px;"><div class="fx-set-field"><span class="f-lbl">直接更新 MVU 变量的「当前时间」</span><input type="text" id="fx-gt-input" class="fx-set-input" value="${escHtml(oldTime || '')}"></div></div></div>
          <div class="fx-set-sec"><div class="fx-set-sec-head"><span class="dot"></span><span class="t">格式说明</span><span class="ln"></span></div><div class="fx-set-cap">标准格式：新历N年 M月D日 周X HH:MM<br>示例：新历624年 4月6日 周日 18:50</div></div>
        </div>
        <div class="fx-modal-footer fx-set-foot" style="justify-content:flex-end;"><button type="button" class="fx-set-done fx-gt-confirm">确认</button></div>
      </div>
    </div>
  `);
  const $m = p$('#' + modalId);
  openFxModal($m);
  $m.on('click', (ev) => { if (ev.target === $m[0]) closeFxModal($m, { remove: true }); });
  $m.find('.fx-gt-cancel').on('click', () => closeFxModal($m, { remove: true }));
  $m.find('.fx-gt-confirm').on('click', async () => {
    const newTime = String(p$('#fx-gt-input').val() || '').trim();
    if (!newTime) { notify('warning', '时间不能为空'); return; }
    try {
      const mvuData = apiGetVariables({ type: 'message', message_id: -1 });
      if (mvuData?.stat_data) {
        if (!mvuData.stat_data['世界'] || typeof mvuData.stat_data['世界'] !== 'object') {
          mvuData.stat_data['世界'] = {};
        }
        mvuData.stat_data['世界']['当前时间'] = newTime;
        await apiInsertOrAssignVariables(mvuData, { type: 'message', message_id: -1 });
      }
    } catch { /* ignore */ }
    closeFxModal($m, { remove: true });
    updateCurrentTimeBarUI();
    if (uiState.currentChatChar) uiHooks.renderChatMessages(uiState.currentChatChar, false);
    notify('success', '当前时间已更新为：' + newTime);
    checkAndFireDueCheckpoints(Infinity).catch(() => {});
  });
}
