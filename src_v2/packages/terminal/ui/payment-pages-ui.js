/**
 * @file payment-pages-ui.js
 * @description 微信风底部半屏指纹验证抽屉、私聊转账全屏页与群聊发红包全屏页（对照参考图 1 / 3 / 4）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { renderShellCreditMonoSvg } from '../../../shared/contracts/economy-icons.js';
import { getHostWin, getJQ, notify } from '../core/host-env.js';
import { uiHooks, uiState } from '../core/state.js';
import { getFeixunGroups } from '../core/storage-config.js';
import { fxResolveAvatar, getDisplayName } from '../core/time-quote.js';
import { getCharRegions } from '../data/char-regions.js';
import { getPlayerBalance } from '../core/economy-wallet.js';
import { sendPlayerRedPacket, sendPlayerTransfer } from '../core/payment-engine.js';
import { CLOSE_X_SVG, closeFxModal, openFxModal } from './kit/overlay.js';
import { openOverlayView, syncHeaderAndViews } from './shell-layout.js';
import {
  WECHAT_FINGERPRINT_SVG,
  WECHAT_PAY_BADGE_SVG,
  buildWechatRedPacketSvg,
} from './payment-icons.js';

function parseDigits(val) {
  return String(val || '').replace(/\D+/g, '');
}

function formatThousandsDigits(digits) {
  return digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '';
}

function finishPaymentOverlayToChat(expectedView, targetCharKey) {
  if (uiState.activeOverlayView === expectedView) {
    uiState.activeOverlayView = null;
    syncHeaderAndViews();
  }
  if (
    uiState.activeRootTab === 'feixun' &&
    uiState.activeSubView === 'chat' &&
    uiState.currentChatChar === targetCharKey
  ) {
    uiHooks.renderChatMessages(targetCharKey, true, 1, true);
  }
}

function bindDigitsOnly($input, maxLen = 9, notifyValid = null, { formatThousands = false } = {}) {
  $input
    .on('keydown', function (e) {
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      if (formatThousands && typeof this.selectionStart === 'number' && this.selectionStart === this.selectionEnd) {
        const pos = this.selectionStart;
        if (e.key === 'Backspace' && pos > 0 && this.value[pos - 1] === ',') {
          this.setSelectionRange(pos - 1, pos - 1);
        } else if (e.key === 'Delete' && pos < this.value.length && this.value[pos] === ',') {
          this.setSelectionRange(pos + 1, pos + 1);
        }
      }
      if (['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab', 'Home', 'End', 'Enter'].includes(e.key)) return;
      if (!/^[0-9]$/.test(e.key)) e.preventDefault();
    })
    .on('input', function () {
      const rawVal = String(this.value || '');
      const caret = typeof this.selectionStart === 'number' ? this.selectionStart : rawVal.length;
      const digitsBeforeCaret = parseDigits(rawVal.slice(0, caret)).length;
      const cleaned = parseDigits(rawVal).slice(0, maxLen);
      const normalized = cleaned.replace(/^0+(?=\d)/, '');
      const formatted = formatThousands ? formatThousandsDigits(normalized) : normalized;
      if (rawVal !== formatted) {
        this.value = formatted;
        if (typeof this.setSelectionRange === 'function') {
          let targetDigits = digitsBeforeCaret;
          if (cleaned.length > normalized.length) {
            targetDigits = Math.max(0, targetDigits - (cleaned.length - normalized.length));
          }
          let newPos = formatted.length;
          if (targetDigits <= 0) {
            newPos = 0;
          } else {
            let seen = 0;
            for (let i = 0; i < formatted.length; i++) {
              if (/\d/.test(formatted[i])) seen++;
              if (seen >= targetDigits) {
                newPos = i + 1;
                break;
              }
            }
          }
          try {
            this.setSelectionRange(newPos, newPos);
          } catch { /* ignore */ }
        }
      }
      if (typeof notifyValid === 'function') notifyValid();
    });
}

export function ensurePaymentOverlayView(viewId) {
  const p$ = getJQ();
  if (!p$) return null;
  let $v = p$('#' + viewId);
  if (!$v.length) {
    $v = p$(`<div class="fx-view" id="${viewId}" data-swipe-back="1"></div>`);
    p$('#fx-bottom-tabs').before($v);
  }
  return $v;
}

export function openFingerprintVerifyModal({ title = '飞讯支付', amount = 0, onVerified }) {
  const p$ = getJQ();
  if (!p$) return;
  const modalId = 'fx-fp-verify-modal';
  p$('#' + modalId).remove();

  p$('#fx-main-panel').append(`
    <div class="fx-modal fx-fp-modal" id="${modalId}" data-fx-dynamic="1">
      <div class="fx-fp-drawer">
        <button type="button" class="fx-fp-close" data-close-fx-modal="1" aria-label="关闭">${CLOSE_X_SVG}</button>
        <div class="fx-fp-brand">
          <div class="fx-fp-badge">${WECHAT_PAY_BADGE_SVG}</div>
          <div class="fx-fp-brand-txt">飞讯支付</div>
        </div>
        <div class="fx-fp-tip">请验证指纹</div>
        <div class="fx-fp-amount">${escHtml(title)} · <b>${escHtml(formatShellCredits(amount))} 贝币</b></div>
        <button type="button" class="fx-fp-btn" id="fx-fp-hold-btn" aria-label="长按验证指纹">
          <svg class="fx-fp-ring" viewBox="0 0 86 86" aria-hidden="true">
            <circle class="fx-fp-ring-bg" cx="43" cy="43" r="39"/>
            <circle class="fx-fp-ring-fg" id="fx-fp-ring-fg" cx="43" cy="43" r="39"/>
          </svg>
          ${WECHAT_FINGERPRINT_SVG}
        </button>
        <div class="fx-fp-sub" id="fx-fp-sub">长按指纹以确认支付</div>
      </div>
    </div>
  `);

  const $m = p$('#' + modalId);
  const $btn = $m.find('#fx-fp-hold-btn');
  const ringEl = $m.find('#fx-fp-ring-fg')[0];
  const hw = getHostWin();
  const rafFn = hw?.requestAnimationFrame || globalThis.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
  const cancelRafFn = hw?.cancelAnimationFrame || globalThis.cancelAnimationFrame || clearTimeout;
  const HOLD_MS = 580;
  const CIRC = 245;
  let rafId = 0;
  let startTs = 0;
  let completed = false;
  let processing = false;

  const stopHold = (showHint = false) => {
    if (rafId) {
      cancelRafFn(rafId);
      rafId = 0;
    }
    if (!completed && !processing) {
      $btn.removeClass('is-holding');
      if (ringEl) ringEl.style.strokeDashoffset = String(CIRC);
      if (showHint) $m.find('#fx-fp-sub').text('请按住指纹不放以完成验证');
    }
  };

  const tick = () => {
    const pct = Math.min(1, (Date.now() - startTs) / HOLD_MS);
    if (ringEl) ringEl.style.strokeDashoffset = String(CIRC * (1 - pct));
    if (pct >= 1) {
      completed = true;
      processing = true;
      rafId = 0;
      $btn.removeClass('is-holding').addClass('is-done');
      $m.find('#fx-fp-sub').text('验证通过，正在处理...');
      setTimeout(async () => {
        try {
          if (typeof onVerified === 'function') await onVerified();
        } catch (err) {
          console.error('[终端] 支付处理异常:', err);
          notify('error', '支付处理异常，请检查后重试');
        } finally {
          closeFxModal($m, { remove: true });
        }
      }, 150);
      return;
    }
    rafId = rafFn(tick);
  };

  const beginHold = (e) => {
    e.preventDefault();
    if (completed || processing || rafId) return;
    startTs = Date.now();
    $btn.addClass('is-holding');
    $m.find('#fx-fp-sub').text('正在识别...');
    rafId = rafFn(tick);
  };

  $btn
    .on('contextmenu', (e) => e.preventDefault())
    .on('pointerdown mousedown touchstart', beginHold)
    .on('pointerup pointerleave pointercancel mouseup mouseleave touchend touchcancel', () => stopHold(true));
  openFxModal($m);
}

export function openTransferPage(charKey) {
  if (!charKey || charKey.startsWith('group_')) return;
  const p$ = getJQ();
  const $v = ensurePaymentOverlayView('fx-view-transfer');
  if (!p$ || !$v) return;

  const displayName = getDisplayName(charKey);
  const avatar = fxResolveAvatar(charKey) || '';
  const regions = getCharRegions(charKey);
  const bal = getPlayerBalance();

  $v.html(`
    <div class="fx-tx-view">
      <div class="fx-tx-peer-head">
        <div>
          <div class="fx-tx-peer-name">转账给 ${escHtml(displayName)}</div>
          <div class="fx-tx-peer-sub">声骸终端 · ${escHtml(regions[0] || '索拉里斯')}</div>
        </div>
        ${avatar ? `<img class="fx-tx-peer-avatar" src="${escHtml(avatar)}" alt="">` : ''}
      </div>
      <div class="fx-tx-card">
        <div class="fx-tx-label-row">
          <span>转账金额</span>
          <span class="fx-tx-bal-hint">余额 ${escHtml(formatShellCredits(bal))} 贝币</span>
        </div>
        <div class="fx-tx-amount-row">
          <span class="fx-tx-symbol">${renderShellCreditMonoSvg(24)}</span>
          <input type="text" inputmode="numeric" autocomplete="off" class="fx-tx-amount-input fx-bare-input" id="fx-tx-amount" placeholder="0">
        </div>
        <div class="fx-tx-err" id="fx-tx-err" aria-live="polite"></div>
        <div class="fx-tx-note-row">
          <button type="button" class="fx-tx-note-link" id="fx-tx-note-toggle">添加转账说明</button>
          <input type="text" maxlength="32" class="fx-tx-note-input" id="fx-tx-note-input" placeholder="如：刚才的饭钱" style="display:none;">
        </div>
        <div class="fx-tx-footer">
          <button type="button" class="fx-tx-submit-btn" id="fx-tx-submit" disabled>转账</button>
        </div>
      </div>
    </div>
  `);

  const syncValid = () => {
    const raw = parseDigits($v.find('#fx-tx-amount').val());
    const amt = Math.round(Number(raw) || 0);
    const curBal = getPlayerBalance();
    const err = raw && amt > curBal ? '超出当前可用贝币余额' : '';
    $v.find('#fx-tx-err').text(err);
    $v.find('#fx-tx-submit').prop('disabled', !(amt > 0 && amt <= curBal));
  };
  bindDigitsOnly($v.find('#fx-tx-amount'), 9, syncValid, { formatThousands: true });
  $v.find('#fx-tx-note-toggle').on('click', () => $v.find('#fx-tx-note-input').toggle().focus());
  $v.find('#fx-tx-submit').on('click', () => {
    const amt = Math.round(Number(parseDigits($v.find('#fx-tx-amount').val())) || 0);
    const note = String($v.find('#fx-tx-note-input').val() || '').trim();
    if (amt <= 0) return;
    if (amt > getPlayerBalance()) { notify('warning', '贝币余额不足'); return; }
    openFingerprintVerifyModal({
      title: `转账给 ${displayName}`,
      amount: amt,
      onVerified: async () => {
        const $btn = $v.find('#fx-tx-submit');
        $btn.prop('disabled', true);
        try {
          const res = await sendPlayerTransfer(charKey, amt, note);
          if (!res.ok) { notify('error', res.reason || '转账失败'); return; }
          finishPaymentOverlayToChat('transfer', charKey);
        } finally {
          syncValid();
        }
      },
    });
  });

  openOverlayView('transfer');
  setTimeout(() => $v.find('#fx-tx-amount').focus(), 80);
}

export function openRedPacketPage(groupId) {
  if (!groupId || !groupId.startsWith('group_')) return;
  const p$ = getJQ();
  const $v = ensurePaymentOverlayView('fx-view-redpacket');
  const group = getFeixunGroups()?.[groupId];
  if (!p$ || !$v || !group) return;

  const memberCount = Math.max(1, (group.members || []).length);
  const bal = getPlayerBalance();

  $v.html(`
    <div class="fx-rp-view">
      <div class="fx-rp-body">
        <div class="fx-rp-mode-static">拼手气红包</div>
        <div class="fx-rp-row-card" id="fx-rp-row-count">
          <span class="fx-rp-row-svg">${buildWechatRedPacketSvg(19, 22)}</span>
          <span>红包个数</span>
          <input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" class="fx-rp-row-input fx-bare-input" id="fx-rp-count" placeholder="填写个数" value="${Math.min(3, Math.max(1, memberCount - 1))}">
          <span>个</span>
        </div>
        <div class="fx-rp-sub-hint">
          <span>本群共 ${memberCount} 人</span>
          <span>余额 ${escHtml(formatShellCredits(bal))} 贝币</span>
        </div>
        <div class="fx-rp-row-card" id="fx-rp-row-total">
          <span class="fx-rp-row-ico" id="fx-rp-mode-badge">拼</span>
          <span id="fx-rp-amt-label">总金额</span>
          <input type="text" inputmode="numeric" autocomplete="off" class="fx-rp-row-input fx-bare-input" id="fx-rp-total" placeholder="0">
          <span>贝币</span>
        </div>
        <div class="fx-rp-row-card">
          <input type="text" maxlength="28" class="fx-rp-row-input fx-bare-input is-left" id="fx-rp-note" placeholder="恭喜发财，大吉大利">
        </div>
        <div class="fx-rp-err" id="fx-rp-err" aria-live="polite"></div>
        <div class="fx-rp-big-total"><span class="fx-rp-big-sym">${renderShellCreditMonoSvg(24)}</span><span id="fx-rp-big-num">0</span><span class="fx-rp-big-unit">贝币</span></div>
        <button type="button" class="fx-rp-send-btn" id="fx-rp-send-btn" disabled>塞钱进红包</button>
      </div>
    </div>
  `);

  const calcTotal = () => Math.max(0, Math.round(Number(parseDigits($v.find('#fx-rp-total').val())) || 0));

  const syncRp = () => {
    const rawCnt = parseDigits($v.find('#fx-rp-count').val());
    const rawTot = parseDigits($v.find('#fx-rp-total').val());
    const cnt = Math.max(0, Math.round(Number(rawCnt) || 0));
    const tot = calcTotal();
    const curBal = getPlayerBalance();
    let errTxt = '';
    if (rawCnt && cnt < 1) errTxt = '红包个数不能少于 1 个';
    else if (rawCnt && cnt > memberCount) errTxt = `红包个数不能超过本群人数 (${memberCount} 人)`;
    else if (rawTot && cnt >= 1 && tot < cnt) errTxt = '单个红包金额不能低于 1 贝币';
    else if (rawTot && tot > curBal) errTxt = '超出当前可用贝币余额';
    $v.find('#fx-rp-err').text(errTxt);
    $v.find('#fx-rp-big-num').text(formatShellCredits(tot));
    const isValid = cnt >= 1 && cnt <= memberCount && tot >= cnt && tot <= curBal;
    $v.find('#fx-rp-send-btn').prop('disabled', !isValid);
  };

  const submitRp = () => {
    const cnt = Math.round(Number(parseDigits($v.find('#fx-rp-count').val())) || 0);
    const tot = calcTotal();
    const note = String($v.find('#fx-rp-note').val() || '').trim() || '恭喜发财，大吉大利';
    if (cnt < 1 || cnt > memberCount || tot < cnt) { notify('warning', '请填写合理的红包个数与金额'); return; }
    if (tot > getPlayerBalance()) { notify('warning', '贝币余额不足'); return; }
    openFingerprintVerifyModal({
      title: `群聊红包 · ${group.name}`,
      amount: tot,
      onVerified: async () => {
        const $btn = $v.find('#fx-rp-send-btn');
        $btn.prop('disabled', true);
        try {
          const res = await sendPlayerRedPacket(groupId, { total: tot, count: cnt, mode: 'lucky', note });
          if (!res.ok) { notify('error', res.reason || '发送失败'); return; }
          finishPaymentOverlayToChat('redpacket', groupId);
        } finally {
          syncRp();
        }
      },
    });
  };

  const toggleRowFocus = (sel, active) => $v.find(sel).toggleClass('is-focus', active);
  $v.find('#fx-rp-count').on('focus', () => toggleRowFocus('#fx-rp-row-count', true)).on('blur', () => toggleRowFocus('#fx-rp-row-count', false));
  $v.find('#fx-rp-total').on('focus', () => toggleRowFocus('#fx-rp-row-total', true)).on('blur', () => toggleRowFocus('#fx-rp-row-total', false));
  bindDigitsOnly($v.find('#fx-rp-count'), 4, syncRp);
  bindDigitsOnly($v.find('#fx-rp-total'), 9, syncRp, { formatThousands: true });
  $v.find('#fx-rp-send-btn').on('click', submitRp);

  syncRp();
  openOverlayView('redpacket');
  setTimeout(() => $v.find('#fx-rp-total').focus(), 80);
}
