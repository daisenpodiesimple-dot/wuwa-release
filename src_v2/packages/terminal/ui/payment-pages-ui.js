/**
 * @file payment-pages-ui.js
 * @description 微信风长按指纹验证弹窗、私聊转账全屏页与群聊发红包全屏页（复用 view-routes 与 overlay 基座）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { getJQ, notify } from '../core/host-env.js';
import { getFeixunGroups } from '../core/storage-config.js';
import { fxResolveAvatar, getDisplayName } from '../core/time-quote.js';
import { getCharRegions } from '../data/char-regions.js';
import { getPlayerBalance } from '../core/economy-wallet.js';
import { sendPlayerRedPacket, sendPlayerTransfer } from '../core/payment-engine.js';
import { CLOSE_X_SVG, closeFxModal, openFxModal } from './kit/overlay.js';
import { handleHeaderBack, openOverlayView } from './shell-layout.js';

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
    <div class="fx-modal" id="${modalId}" data-fx-dynamic="1">
      <div class="fx-fp-sheet">
        <button type="button" class="fx-fp-close" data-close-fx-modal="1" aria-label="取消">${CLOSE_X_SVG}</button>
        <div class="fx-fp-brand">
          <div class="fx-fp-badge"><i class="fa-solid fa-comment-dots"></i></div>
          <div class="fx-fp-brand-txt">${escHtml(title)}</div>
        </div>
        <div class="fx-fp-amount">${escHtml(formatShellCredits(amount))} 贝币</div>
        <div class="fx-fp-tip" id="fx-fp-tip">长按验证指纹</div>
        <button type="button" class="fx-fp-btn" id="fx-fp-hold-btn" aria-label="长按验证指纹">
          <svg class="fx-fp-ring" viewBox="0 0 82 82" aria-hidden="true">
            <circle class="fx-fp-ring-bg" cx="41" cy="41" r="36"></circle>
            <circle class="fx-fp-ring-fg" id="fx-fp-ring-fg" cx="41" cy="41" r="36"></circle>
          </svg>
          <i class="fa-solid fa-fingerprint fx-fp-icon" id="fx-fp-icon"></i>
        </button>
        <div class="fx-fp-sub">按住下方指纹图标片刻确认支付</div>
      </div>
    </div>
  `);

  const $m = p$('#' + modalId);
  const $btn = $m.find('#fx-fp-hold-btn');
  const $fg = $m.find('#fx-fp-ring-fg');
  const $tip = $m.find('#fx-fp-tip');
  const $ico = $m.find('#fx-fp-icon');
  const HOLD_MS = 650;
  const CIRC = 226;
  let rafId = 0;
  let startTs = 0;
  let completed = false;

  const resetHold = () => {
    if (completed) return;
    if (rafId) { cancelAnimationFrame(rafId); rafId = 0; }
    startTs = 0;
    $btn.removeClass('is-holding');
    $fg.css('stroke-dashoffset', CIRC);
    $tip.text('长按验证指纹');
  };

  const step = (ts) => {
    if (completed || !startTs) return;
    const pct = Math.min(1, (ts - startTs) / HOLD_MS);
    $fg.css('stroke-dashoffset', String(Math.round(CIRC * (1 - pct))));
    if (pct >= 1) {
      completed = true;
      $btn.removeClass('is-holding').addClass('is-done');
      $ico.attr('class', 'fa-solid fa-check fx-fp-icon');
      $tip.text('验证通过');
      try { if (navigator?.vibrate) navigator.vibrate(30); } catch { /* ignore */ }
      setTimeout(() => {
        closeFxModal($m, { remove: true });
        if (typeof onVerified === 'function') onVerified();
      }, 220);
      return;
    }
    rafId = requestAnimationFrame(step);
  };

  $btn.on('pointerdown', (e) => {
    if (completed) return;
    e.preventDefault();
    startTs = performance.now();
    $btn.addClass('is-holding');
    $tip.text('正在验证指纹...');
    rafId = requestAnimationFrame(step);
  });
  $btn.on('pointerup pointerleave pointercancel', resetHold);
  $m.on('fx:closed', resetHold);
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
          <span class="fx-tx-symbol">◈</span>
          <input type="number" min="1" step="1" class="fx-tx-amount-input" id="fx-tx-amount" placeholder="0">
        </div>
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
    const amt = Math.round(Number($v.find('#fx-tx-amount').val()) || 0);
    $v.find('#fx-tx-submit').prop('disabled', !(amt > 0 && amt <= getPlayerBalance()));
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
  let mode = 'lucky';
  let cover = 'classic';
  let activeField = 'total';

  const coverHtml = RP_COVERS.map(
    (c) => `<button type="button" class="fx-rp-cover-chip${c.id === cover ? ' is-on' : ''}" data-cover="${c.id}">${escHtml(c.label)}</button>`
  ).join('');

  $v.html(`
    <div class="fx-rp-view">
      <div class="fx-rp-body">
        <button type="button" class="fx-rp-mode-btn" id="fx-rp-mode-toggle">拼手气红包 ▾</button>
        <div class="fx-rp-row-card">
          <span class="fx-rp-row-ico is-red"><i class="fa-solid fa-envelope"></i></span>
          <span>红包个数</span>
          <input type="number" min="1" max="${memberCount}" class="fx-rp-row-input" id="fx-rp-count" placeholder="填写个数" value="${Math.min(3, Math.max(1, memberCount - 1))}">
          <span>个</span>
        </div>
        <div class="fx-rp-sub-hint">
          <span>本群共 ${memberCount} 人</span>
          <span>余额 ${escHtml(formatShellCredits(bal))} 贝币</span>
        </div>
        <div class="fx-rp-row-card">
          <span class="fx-rp-row-ico is-gold" id="fx-rp-mode-badge">拼</span>
          <span id="fx-rp-amt-label">总金额</span>
          <input type="number" min="1" class="fx-rp-row-input" id="fx-rp-total" placeholder="0">
          <span>贝币</span>
        </div>
        <div class="fx-rp-row-card">
          <input type="text" maxlength="28" class="fx-rp-row-input is-left" id="fx-rp-note" placeholder="恭喜发财，大吉大利">
        </div>
        <div class="fx-rp-row-card" style="flex-direction:column;align-items:flex-start;gap:8px;">
          <span style="font-size:13px;">红包封面</span>
          <div class="fx-rp-cover-bar" id="fx-rp-cover-bar">${coverHtml}</div>
        </div>
        <div class="fx-rp-big-total"><span id="fx-rp-big-num">0</span><span class="fx-rp-big-unit">贝币</span></div>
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
        <button type="button" class="fx-numpad-key is-ok" data-k="ok">确定</button>
        <button type="button" class="fx-numpad-key" data-k="7">7</button>
        <button type="button" class="fx-numpad-key" data-k="8">8</button>
        <button type="button" class="fx-numpad-key" data-k="9">9</button>
        <button type="button" class="fx-numpad-key is-zero" data-k="0">0</button>
      </div>
    </div>
  `);

  const calcTotal = () => {
    const cnt = Math.max(0, Math.round(Number($v.find('#fx-rp-count').val()) || 0));
    const amt = Math.max(0, Math.round(Number($v.find('#fx-rp-total').val()) || 0));
    return mode === 'normal' ? cnt * amt : amt;
  };

  const syncRp = () => {
    const cnt = Math.max(0, Math.round(Number($v.find('#fx-rp-count').val()) || 0));
    const tot = calcTotal();
    $v.find('#fx-rp-big-num').text(formatShellCredits(tot));
    $v.find('#fx-rp-send-btn').prop('disabled', !(cnt >= 1 && tot >= cnt && tot <= getPlayerBalance()));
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
        const res = await sendPlayerRedPacket(groupId, { total: tot, count: cnt, mode, note, cover });
        if (!res.ok) { notify('error', res.reason || '发送失败'); return; }
        handleHeaderBack();
      },
    });
  };

  $v.find('#fx-rp-count').on('focus', () => { activeField = 'count'; }).on('input', syncRp);
  $v.find('#fx-rp-total').on('focus', () => { activeField = 'total'; }).on('input', syncRp);
  $v.find('#fx-rp-mode-toggle').on('click', () => {
    mode = mode === 'lucky' ? 'normal' : 'lucky';
    $v.find('#fx-rp-mode-toggle').text(mode === 'lucky' ? '拼手气红包 ▾' : '普通红包 ▾');
    $v.find('#fx-rp-mode-badge').text(mode === 'lucky' ? '拼' : '普');
    $v.find('#fx-rp-amt-label').text(mode === 'lucky' ? '总金额' : '单个金额');
    syncRp();
  });
  $v.find('#fx-rp-cover-bar').on('click', '[data-cover]', function () {
    cover = p$(this).attr('data-cover') || 'classic';
    $v.find('#fx-rp-cover-bar .fx-rp-cover-chip').removeClass('is-on');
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
