/**
 * @file payment-pages-ui.js
 * @description 微信风底部半屏指纹验证抽屉、私聊转账全屏页与群聊发红包全屏页（对照参考图 1 / 3 / 4）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { renderShellCreditMonoSvg } from '../../../shared/contracts/economy-icons.js';
import { getJQ, notify } from '../core/host-env.js';
import { getFeixunGroups } from '../core/storage-config.js';
import { fxResolveAvatar, getDisplayName } from '../core/time-quote.js';
import { getCharRegions } from '../data/char-regions.js';
import { getPlayerBalance } from '../core/economy-wallet.js';
import { sendPlayerRedPacket, sendPlayerTransfer } from '../core/payment-engine.js';
import { CLOSE_X_SVG, closeFxModal, openFxModal } from './kit/overlay.js';
import { handleHeaderBack, openOverlayView } from './shell-layout.js';
import {
  WECHAT_FINGERPRINT_SVG,
  WECHAT_PAY_BADGE_SVG,
  buildWechatRedPacketSvg,
} from './payment-icons.js';

const RP_COVERS = [
  { id: 'classic', label: '经典红金' },
  { id: 'huanglong', label: '瑝珑' },
  { id: 'rinascita', label: '黎那汐塔' },
  { id: 'lahai', label: '星炬' },
  { id: 'blackshores', label: '黑海岸' },
];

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
  const HOLD_MS = 580;
  const CIRC = 245;
  let rafId = 0;
  let startTs = 0;
  let completed = false;

  const stopHold = (showHint = false) => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
    if (!completed) {
      $btn.removeClass('is-holding');
      if (ringEl) ringEl.style.strokeDashoffset = String(CIRC);
      if (showHint) $m.find('#fx-fp-sub').text('请按住指纹不放以完成验证');
    }
  };

  const tick = (now) => {
    const pct = Math.min(1, (now - startTs) / HOLD_MS);
    if (ringEl) ringEl.style.strokeDashoffset = String(CIRC * (1 - pct));
    if (pct >= 1) {
      completed = true;
      rafId = 0;
      $btn.removeClass('is-holding').addClass('is-done');
      $m.find('#fx-fp-sub').text('验证通过');
      setTimeout(() => {
        closeFxModal($m, { remove: true });
        if (typeof onVerified === 'function') onVerified();
      }, 150);
      return;
    }
    rafId = requestAnimationFrame(tick);
  };

  const beginHold = (e) => {
    e.preventDefault();
    if (completed || rafId) return;
    startTs = performance.now();
    $btn.addClass('is-holding');
    $m.find('#fx-fp-sub').text('正在识别...');
    rafId = requestAnimationFrame(tick);
  };

  $btn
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
          <input type="number" min="1" step="1" class="fx-tx-amount-input fx-no-spin" id="fx-tx-amount" placeholder="0">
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
    const raw = String($v.find('#fx-tx-amount').val() || '').trim();
    const amt = Math.round(Number(raw) || 0);
    const curBal = getPlayerBalance();
    const err = raw && amt > curBal ? '超出当前可用贝币余额' : '';
    $v.find('#fx-tx-err').text(err);
    $v.find('#fx-tx-submit').prop('disabled', !(amt > 0 && amt <= curBal));
  };
  $v.find('#fx-tx-amount').on('input', syncValid);
  $v.find('#fx-tx-note-toggle').on('click', () => $v.find('#fx-tx-note-input').toggle().focus());
  $v.find('#fx-tx-submit').on('click', () => {
    const amt = Math.round(Number($v.find('#fx-tx-amount').val()) || 0);
    const note = String($v.find('#fx-tx-note-input').val() || '').trim();
    if (amt <= 0) return;
    if (amt > getPlayerBalance()) { notify('warning', '贝币余额不足'); return; }
    openFingerprintVerifyModal({
      title: `转账给 ${displayName}`,
      amount: amt,
      onVerified: async () => {
        const res = await sendPlayerTransfer(charKey, amt, note);
        if (!res.ok) { notify('error', res.reason || '转账失败'); return; }
        handleHeaderBack();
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
  let cover = 'classic';
  let activeField = 'total';

  const coverItemsHtml = RP_COVERS.map(
    (c) => `<button type="button" class="fx-rp-cover-item${c.id === cover ? ' is-on' : ''}" data-cover="${c.id}">${escHtml(c.label)}</button>`
  ).join('');

  $v.html(`
    <div class="fx-rp-view">
      <div class="fx-rp-body">
        <div class="fx-rp-mode-static">拼手气红包</div>
        <div class="fx-rp-row-card" id="fx-rp-row-count">
          <span class="fx-rp-row-svg">${buildWechatRedPacketSvg(19, 22)}</span>
          <span>红包个数</span>
          <input type="number" min="1" max="${memberCount}" inputmode="none" class="fx-rp-row-input fx-no-spin" id="fx-rp-count" placeholder="填写个数" value="${Math.min(3, Math.max(1, memberCount - 1))}">
          <span>个</span>
        </div>
        <div class="fx-rp-sub-hint">
          <span>本群共 ${memberCount} 人</span>
          <span>余额 ${escHtml(formatShellCredits(bal))} 贝币</span>
        </div>
        <div class="fx-rp-row-card is-focus" id="fx-rp-row-total">
          <span class="fx-rp-row-ico" id="fx-rp-mode-badge">拼</span>
          <span id="fx-rp-amt-label">总金额</span>
          <input type="number" min="1" inputmode="none" class="fx-rp-row-input fx-no-spin" id="fx-rp-total" placeholder="0">
          <span>贝币</span>
        </div>
        <div class="fx-rp-row-card">
          <input type="text" maxlength="28" class="fx-rp-row-input is-left" id="fx-rp-note" placeholder="恭喜发财，大吉大利">
        </div>
        <div class="fx-rp-row-card is-clickable" id="fx-rp-cover-toggle">
          <span>红包封面</span>
          <span class="fx-rp-cover-val">
            <span id="fx-rp-cover-label">经典红金</span>
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6l6 6-6 6"/></svg>
          </span>
        </div>
        <div class="fx-rp-cover-drawer" id="fx-rp-cover-drawer">${coverItemsHtml}</div>
        <div class="fx-rp-err" id="fx-rp-err" aria-live="polite"></div>
        <div class="fx-rp-big-total"><span class="fx-rp-big-sym">${renderShellCreditMonoSvg(24)}</span><span id="fx-rp-big-num">0</span><span class="fx-rp-big-unit">贝币</span></div>
        <button type="button" class="fx-rp-send-btn" id="fx-rp-send-btn" disabled>塞钱进红包</button>
      </div>
      <div class="fx-numpad" id="fx-rp-numpad">
        <button type="button" class="fx-numpad-key" data-k="1">1</button>
        <button type="button" class="fx-numpad-key" data-k="2">2</button>
        <button type="button" class="fx-numpad-key" data-k="3">3</button>
        <button type="button" class="fx-numpad-key" data-k="del"><i class="fa-solid fa-delete-left"></i></button>
        <button type="button" class="fx-numpad-key" data-k="4">4</button>
        <button type="button" class="fx-numpad-key" data-k="5">5</button>
        <button type="button" class="fx-numpad-key" data-k="6">6</button>
        <button type="button" class="fx-numpad-key is-ok" data-k="ok" disabled>确定</button>
        <button type="button" class="fx-numpad-key" data-k="7">7</button>
        <button type="button" class="fx-numpad-key" data-k="8">8</button>
        <button type="button" class="fx-numpad-key" data-k="9">9</button>
        <button type="button" class="fx-numpad-key is-zero" data-k="0">0</button>
      </div>
    </div>
  `);

  const setActiveField = (f) => {
    activeField = f;
    $v.find('#fx-rp-row-count').toggleClass('is-focus', f === 'count');
    $v.find('#fx-rp-row-total').toggleClass('is-focus', f === 'total');
  };

  const calcTotal = () => Math.max(0, Math.round(Number($v.find('#fx-rp-total').val()) || 0));

  const syncRp = () => {
    const rawCnt = String($v.find('#fx-rp-count').val() || '').trim();
    const rawTot = String($v.find('#fx-rp-total').val() || '').trim();
    const cnt = Math.max(0, Math.round(Number(rawCnt) || 0));
    const tot = calcTotal();
    const curBal = getPlayerBalance();
    let errTxt = '';
    if (rawCnt && cnt < 1) errTxt = '红包个数不能少于 1 个';
    else if (rawTot && cnt >= 1 && tot < cnt) errTxt = '单个红包金额不能低于 1 贝币';
    else if (rawTot && tot > curBal) errTxt = '超出当前可用贝币余额';
    $v.find('#fx-rp-err').text(errTxt);
    $v.find('#fx-rp-big-num').text(formatShellCredits(tot));
    const isValid = cnt >= 1 && tot >= cnt && tot <= curBal;
    $v.find('#fx-rp-send-btn').prop('disabled', !isValid);
    $v.find('#fx-rp-numpad .is-ok').prop('disabled', !isValid);
  };

  const submitRp = () => {
    const cnt = Math.round(Number($v.find('#fx-rp-count').val()) || 0);
    const tot = calcTotal();
    const note = String($v.find('#fx-rp-note').val() || '').trim() || '恭喜发财，大吉大利';
    if (cnt < 1 || tot < cnt) { notify('warning', '请填写合理的红包个数与金额'); return; }
    if (tot > getPlayerBalance()) { notify('warning', '贝币余额不足'); return; }
    openFingerprintVerifyModal({
      title: `群聊红包 · ${group.name}`,
      amount: tot,
      onVerified: async () => {
        const res = await sendPlayerRedPacket(groupId, { total: tot, count: cnt, mode: 'lucky', note, cover });
        if (!res.ok) { notify('error', res.reason || '发送失败'); return; }
        handleHeaderBack();
      },
    });
  };

  $v.find('#fx-rp-count').on('focus click', () => setActiveField('count')).on('input', syncRp);
  $v.find('#fx-rp-total').on('focus click', () => setActiveField('total')).on('input', syncRp);
  $v.find('#fx-rp-cover-toggle').on('click', () => $v.find('#fx-rp-cover-drawer').toggleClass('is-open'));
  $v.find('#fx-rp-cover-drawer').on('click', '[data-cover]', function () {
    cover = p$(this).attr('data-cover') || 'classic';
    const hit = RP_COVERS.find((c) => c.id === cover);
    $v.find('#fx-rp-cover-label').text(hit ? hit.label : '经典红金');
    $v.find('#fx-rp-cover-drawer .fx-rp-cover-item').removeClass('is-on');
    p$(this).addClass('is-on');
  });
  $v.find('#fx-rp-send-btn').on('click', submitRp);
  $v.find('#fx-rp-numpad').on('click', '[data-k]', function () {
    const k = p$(this).attr('data-k');
    if (k === 'ok') { submitRp(); return; }
    const $inp = $v.find(activeField === 'count' ? '#fx-rp-count' : '#fx-rp-total');
    const cur = String($inp.val() || '');
    if (k === 'del') $inp.val(cur.slice(0, -1));
    else if (cur.length < 9) $inp.val((cur === '0' ? '' : cur) + k);
    syncRp();
  });

  syncRp();
  openOverlayView('redpacket');
}
