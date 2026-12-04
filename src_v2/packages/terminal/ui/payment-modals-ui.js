/**
 * @file payment-modals-ui.js
 * @description 转账收退弹窗、微信拆红包大弹窗（開）、领取详情页与贝币钱包流水页
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { getJQ, notify } from '../core/host-env.js';
import { getFeixunLogs } from '../core/storage-config.js';
import { fxResolveAvatar, getDisplayName } from '../core/time-quote.js';
import { getPlayerBalance, getPlayerDebts, getWalletLedger } from '../core/economy-wallet.js';
import {
  advancePendingRedPackets,
  cancelOutgoingTransfer,
  claimIncomingRedPacket,
  settleIncomingTransfer,
} from '../core/payment-engine.js';
import { CLOSE_X_SVG, closeFxModal, openFxModal } from './kit/overlay.js';
import { openOverlayView } from './shell-layout.js';
import { ensurePaymentOverlayView } from './payment-pages-ui.js';

export function openTransferActionModal(charKey, msgId) {
  const p$ = getJQ();
  if (!p$) return;
  const msg = (getFeixunLogs()?.[charKey] || []).find((m) => m && m.msgId === msgId);
  const tx = msg?.transfer;
  if (!tx) return;

  const modalId = 'fx-tx-act-modal';
  p$('#' + modalId).remove();
  const displayName = getDisplayName(charKey);
  const stMap = { pending: tx.fromUser ? '待对方收款' : '待你确认收款', accepted: '已收款', refunded: '已退还' };
  const canAct = !tx.fromUser && tx.status === 'pending';
  const canCancelOut = tx.fromUser && tx.status === 'pending';

  p$('#fx-main-panel').append(`
    <div class="fx-modal" id="${modalId}" data-fx-dynamic="1">
      <div class="fx-fp-sheet">
        <button type="button" class="fx-fp-close" data-close-fx-modal="1" aria-label="关闭">${CLOSE_X_SVG}</button>
        <div class="fx-fp-brand">
          <div class="fx-fp-badge" style="background:#fa9d3b;"><i class="fa-solid fa-right-left"></i></div>
          <div class="fx-fp-brand-txt">${escHtml(tx.fromUser ? `转给 ${displayName}` : `来自 ${displayName} 的转账`)}</div>
        </div>
        <div class="fx-fp-amount">${escHtml(formatShellCredits(tx.amount))} 贝币</div>
        <div class="fx-fp-tip" style="margin-bottom:8px;">${escHtml(stMap[tx.status] || '')}</div>
        ${tx.note ? `<div class="fx-fp-sub" style="margin-bottom:16px;">备注：${escHtml(tx.note)}</div>` : '<div style="height:10px;"></div>'}
        ${canAct ? `<div style="display:flex;gap:10px;justify-content:center;margin-top:8px;">
          <button type="button" class="fx-btn" id="fx-tx-refund-btn" style="padding:9px 18px;">退还</button>
          <button type="button" class="fx-tx-submit-btn" id="fx-tx-accept-btn" style="height:38px;min-width:116px;">确认收款</button>
        </div>` : ''}
        ${canCancelOut ? `<div style="display:flex;justify-content:center;margin-top:8px;">
          <button type="button" class="fx-btn" id="fx-tx-cancel-out-btn" style="padding:8px 18px;">撤回转账</button>
        </div>` : ''}
      </div>
    </div>
  `);

  const $m = p$('#' + modalId);
  $m.find('#fx-tx-accept-btn').on('click', async () => {
    await settleIncomingTransfer(charKey, msgId, 'accept');
    closeFxModal($m, { remove: true });
  });
  $m.find('#fx-tx-refund-btn').on('click', async () => {
    await settleIncomingTransfer(charKey, msgId, 'refund');
    closeFxModal($m, { remove: true });
  });
  $m.find('#fx-tx-cancel-out-btn').on('click', async () => {
    await cancelOutgoingTransfer(charKey, msgId);
    closeFxModal($m, { remove: true });
  });
  openFxModal($m);
}

export async function openRedPacketModal(groupId, msgId) {
  const p$ = getJQ();
  if (!p$) return;
  await advancePendingRedPackets(groupId);
  const msg = (getFeixunLogs()?.[groupId] || []).find((m) => m && m.msgId === msgId);
  const rp = msg?.redpacket;
  if (!rp) return;

  const userClaimed = (rp.claims || []).some((c) => c.isUser);
  if (rp.fromUser || userClaimed) {
    openRedPacketDetailView(groupId, msgId);
    return;
  }

  const modalId = 'fx-rp-open-modal';
  p$('#' + modalId).remove();
  const isEmpty = !Array.isArray(rp.slots) || rp.slots.length === 0;
  const senderAvatar = rp.senderKey && rp.senderKey !== '__USER__' ? fxResolveAvatar(rp.senderKey) : '';

  p$('#fx-main-panel').append(`
    <div class="fx-modal" id="${modalId}" data-fx-dynamic="1">
      <div class="fx-rp-open-card cover-${escHtml(rp.cover || 'classic')}">
        <button type="button" class="fx-fp-close" style="color:#fce4b8;" data-close-fx-modal="1" aria-label="关闭">${CLOSE_X_SVG}</button>
        <div class="fx-rp-open-cap">
          <div class="fx-rp-open-sender">
            ${senderAvatar ? `<img class="fx-rp-open-avatar" src="${escHtml(senderAvatar)}" alt="">` : ''}
            <span>${escHtml(rp.senderName)} 的红包</span>
          </div>
          <div class="fx-rp-open-note">${escHtml(rp.note || '恭喜发财，大吉大利')}</div>
        </div>
        ${isEmpty ? '<div class="fx-rp-open-empty-tip">手慢了，红包派完了</div>' : '<button type="button" class="fx-rp-open-btn" id="fx-rp-kai-btn">開</button>'}
        <button type="button" class="fx-rp-open-detail-link" id="fx-rp-goto-detail">查看领取详情 &gt;</button>
      </div>
    </div>
  `);

  const $m = p$('#' + modalId);
  $m.find('#fx-rp-goto-detail').on('click', () => {
    closeFxModal($m, { remove: true });
    openRedPacketDetailView(groupId, msgId);
  });
  $m.find('#fx-rp-kai-btn').on('click', async function () {
    const $b = p$(this);
    if ($b.prop('disabled')) return;
    $b.prop('disabled', true).addClass('is-spinning');
    await new Promise((r) => setTimeout(r, 420));
    const res = await claimIncomingRedPacket(groupId, msgId);
    closeFxModal($m, { remove: true });
    if (res.ok) notify('success', `抢到 ${formatShellCredits(res.amount)} 贝币`);
    else if (res.empty) notify('info', '手慢了，红包已被抢完');
    openRedPacketDetailView(groupId, msgId);
  });
  openFxModal($m);
}

export function openRedPacketDetailView(groupId, msgId) {
  const p$ = getJQ();
  const $v = ensurePaymentOverlayView('fx-view-rp-detail');
  if (!p$ || !$v) return;
  const msg = (getFeixunLogs()?.[groupId] || []).find((m) => m && m.msgId === msgId);
  const rp = msg?.redpacket;
  if (!rp) return;

  const claims = Array.isArray(rp.claims) ? rp.claims : [];
  const best = claims.length > 0 && (!rp.slots || rp.slots.length === 0)
    ? claims.reduce((a, b) => (b.amount > a.amount ? b : a), claims[0])
    : null;
  const myClaim = claims.find((c) => c.isUser);

  const rowsHtml = claims.length
    ? claims
        .map((c) => {
          const isBest = best && c.key === best.key;
          return `<div class="fx-wallet-row">
            <div>
              <div class="fx-wallet-row-title">${escHtml(c.name)}${isBest ? '<span class="fx-rp-best-tag">手气最佳</span>' : ''}</div>
              <div class="fx-wallet-row-sub">${escHtml(c.time || '')}</div>
            </div>
            <div class="fx-wallet-delta is-pos">${escHtml(formatShellCredits(c.amount))} 贝币</div>
          </div>`;
        })
        .join('')
    : '<div style="text-align:center;padding:24px;font-size:12px;color:var(--fx-time);">暂无人领取</div>';

  $v.html(`
    <div style="overflow-y:auto;height:100%;background:var(--fx-bg);">
      <div class="fx-wallet-hero" style="background:linear-gradient(135deg,#d84738,#b73125);text-align:center;">
        <div class="fx-wallet-hero-lbl">${escHtml(rp.senderName)} 的${rp.mode === 'normal' ? '普通' : '拼手气'}红包</div>
        <div style="font-size:13px;opacity:0.9;margin-top:4px;">${escHtml(rp.note || '')}</div>
        ${myClaim ? `<div class="fx-wallet-hero-val">${escHtml(formatShellCredits(myClaim.amount))} 贝币</div>` : `<div style="font-size:15px;font-weight:700;margin-top:10px;">共 ${escHtml(formatShellCredits(rp.total))} 贝币</div>`}
      </div>
      <div class="fx-wallet-sec-title">已领取 ${claims.length}/${rp.count} 个</div>
      <div class="fx-wallet-list">${rowsHtml}</div>
    </div>
  `);
  openOverlayView('rp-detail');
}

export function openWalletView() {
  const p$ = getJQ();
  const $v = ensurePaymentOverlayView('fx-view-wallet');
  if (!p$ || !$v) return;
  renderWalletView($v);
  openOverlayView('wallet');
}

export function renderWalletView($target) {
  const p$ = getJQ();
  const $v = $target || p$('#fx-view-wallet');
  if (!p$ || !$v.length) return;

  const bal = getPlayerBalance();
  const debts = getPlayerDebts();
  const debtKeys = Object.keys(debts);
  const ledger = getWalletLedger();

  const debtHtml = debtKeys.length
    ? `<div class="fx-wallet-sec-title">当前债务</div><div class="fx-wallet-list">${debtKeys
        .map(
          (k) => `<div class="fx-wallet-row">
            <div>
              <div class="fx-wallet-row-title">${escHtml(k)}</div>
              <div class="fx-wallet-row-sub">${escHtml(String(debts[k] || ''))}</div>
            </div>
          </div>`
        )
        .join('')}</div>`
    : '';

  const ledgerHtml = ledger.length
    ? ledger
        .map((it) => {
          const pos = Number(it.delta) > 0;
          return `<div class="fx-wallet-row">
            <div>
              <div class="fx-wallet-row-title">${escHtml(it.summary || '终端结算')}</div>
              <div class="fx-wallet-row-sub">${escHtml(it.time || '')} · 余额 ${escHtml(formatShellCredits(it.balanceAfter))}</div>
            </div>
            <div class="fx-wallet-delta ${pos ? 'is-pos' : 'is-neg'}">${pos ? '+' : '-'}${escHtml(formatShellCredits(Math.abs(Number(it.delta) || 0)))}</div>
          </div>`;
        })
        .join('')
    : '<div style="text-align:center;padding:24px;font-size:12px;color:var(--fx-time);">暂无终端交易流水</div>';

  $v.html(`
    <div style="overflow-y:auto;height:100%;background:var(--fx-bg);">
      <div class="fx-wallet-hero">
        <div class="fx-wallet-hero-lbl">当前可用贝币</div>
        <div class="fx-wallet-hero-val">${escHtml(formatShellCredits(bal))} <span style="font-size:14px;font-weight:500;">贝币</span></div>
      </div>
      ${debtHtml}
      <div class="fx-wallet-sec-title">终端交易明细（最近 ${ledger.length} 条）</div>
      <div class="fx-wallet-list">${ledgerHtml}</div>
    </div>
  `);
}
