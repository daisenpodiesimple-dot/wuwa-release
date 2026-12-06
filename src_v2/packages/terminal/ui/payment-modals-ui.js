/**
 * @file payment-modals-ui.js
 * @description 转账收退弹窗、微信拆红包大弹窗（開 + 底部圆圈关闭）、微信红包领取详情页与贝币钱包页
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import {
  SHELL_CREDIT_ICON_URL,
  renderShellCreditIconImg,
  renderShellCreditMonoSvg,
} from '../../../shared/contracts/economy-icons.js';
import { getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-loader.js';
import { getJQ, notify } from '../core/host-env.js';
import { getFeixunLogs, getFxUserProfile } from '../core/storage-config.js';
import { fxResolveAvatar, getDisplayName } from '../core/time-quote.js';
import { getPlayerBalance, getPlayerDebts, getWalletLedger } from '../core/economy-wallet.js';
import {
  advancePendingRedPackets,
  cancelOutgoingTransfer,
  claimIncomingRedPacket,
  refundRedPacketRemainder,
  retryRedPacketScreen,
  settleIncomingTransfer,
} from '../core/payment-engine.js';
import { CLOSE_X_SVG, closeFxModal, openFxModal } from './kit/overlay.js';
import { openOverlayView } from './shell-layout.js';
import { ensurePaymentOverlayView } from './payment-pages-ui.js';
import { CROWN_BEST_SVG, buildWechatTransferSvg } from './payment-icons.js';

function resolveClaimerAvatar(claim) {
  if (claim?.isUser) return getFxUserProfile().avatar || getDefaultAvatarBase64();
  return fxResolveAvatar(claim?.key || '') || getDefaultAvatarBase64();
}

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
    <div class="fx-modal fx-fp-modal" id="${modalId}" data-fx-dynamic="1">
      <div class="fx-fp-drawer">
        <button type="button" class="fx-fp-close" data-close-fx-modal="1" aria-label="关闭">${CLOSE_X_SVG}</button>
        <div class="fx-fp-brand">
          <div class="fx-fp-badge" style="background:#fa9d3b;width:44px;height:44px;border-radius:50%;">${buildWechatTransferSvg(tx.status, 28)}</div>
          <div class="fx-fp-brand-txt">${escHtml(tx.fromUser ? `转给 ${displayName}` : `来自 ${displayName} 的转账`)}</div>
        </div>
        <div class="fx-fp-tip" style="font-size:26px;display:flex;align-items:center;justify-content:center;gap:6px;">${renderShellCreditMonoSvg(22)}<span>${escHtml(formatShellCredits(tx.amount))}</span></div>
        <div class="fx-fp-amount" style="margin-bottom:${tx.note ? '8px' : '18px'};">${escHtml(stMap[tx.status] || '')}</div>
        ${tx.note ? `<div class="fx-fp-sub" style="margin-top:0;margin-bottom:18px;">备注：${escHtml(tx.note)}</div>` : ''}
        ${canAct ? `<div style="display:flex;gap:10px;justify-content:center;">
          <button type="button" class="fx-btn" id="fx-tx-refund-btn" style="padding:9px 20px;">退还</button>
          <button type="button" class="fx-tx-submit-btn" id="fx-tx-accept-btn" style="height:40px;min-width:128px;">确认收款</button>
        </div>` : ''}
        ${canCancelOut ? `<div style="display:flex;justify-content:center;">
          <button type="button" class="fx-btn" id="fx-tx-cancel-out-btn" style="padding:8px 20px;">撤回转账</button>
        </div>` : ''}
      </div>
    </div>
  `);

  const $m = p$('#' + modalId);
  let acting = false;
  const runAction = async (fn) => {
    if (acting) return;
    acting = true;
    $m.find('#fx-tx-accept-btn, #fx-tx-refund-btn, #fx-tx-cancel-out-btn').prop('disabled', true);
    try {
      await fn();
    } finally {
      closeFxModal($m, { remove: true });
    }
  };
  $m.find('#fx-tx-accept-btn').on('click', () => runAction(() => settleIncomingTransfer(charKey, msgId, 'accept')));
  $m.find('#fx-tx-refund-btn').on('click', () => runAction(() => settleIncomingTransfer(charKey, msgId, 'refund')));
  $m.find('#fx-tx-cancel-out-btn').on('click', () => runAction(() => cancelOutgoingTransfer(charKey, msgId)));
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
  if (userClaimed || rp.screenPending || rp.screenFailed) {
    openRedPacketDetailView(groupId, msgId);
    return;
  }

  const modalId = 'fx-rp-open-modal';
  p$('#' + modalId).remove();
  const isEmpty = !Array.isArray(rp.slots) || rp.slots.length === 0;
  const senderAvatar =
    rp.senderKey && rp.senderKey !== '__USER__'
      ? fxResolveAvatar(rp.senderKey) || getDefaultAvatarBase64()
      : getFxUserProfile().avatar || getDefaultAvatarBase64();

  p$('#fx-main-panel').append(`
    <div class="fx-modal" id="${modalId}" data-fx-dynamic="1">
      <div class="fx-rp-open-shell">
        <div class="fx-rp-open-card">
          <div class="fx-rp-open-cap">
            <div class="fx-rp-open-sender">
              <img class="fx-rp-open-avatar" src="${escHtml(senderAvatar)}" alt="">
              <span>${escHtml(rp.senderName)} 的红包</span>
            </div>
            <div class="fx-rp-open-note">${escHtml(rp.note || '恭喜发财，大吉大利')}</div>
          </div>
          ${isEmpty ? '<div class="fx-rp-open-empty-tip">手慢了，红包派完了</div>' : '<button type="button" class="fx-rp-open-btn" id="fx-rp-kai-btn">開</button>'}
          <button type="button" class="fx-rp-open-detail-link" id="fx-rp-goto-detail">查看领取详情 &gt;</button>
        </div>
        <button type="button" class="fx-rp-open-close-circle" data-close-fx-modal="1" aria-label="关闭">${CLOSE_X_SVG}</button>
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
  const claimedSum = claims.reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
  const isEmpty = !Array.isArray(rp.slots) || rp.slots.length === 0;
  const best =
    claims.length > 0 && isEmpty
      ? claims.reduce((a, b) => (b.amount > a.amount ? b : a), claims[0])
      : null;
  const myClaim = claims.find((c) => c.isUser);
  const senderAvatar =
    rp.senderKey === '__USER__'
      ? getFxUserProfile().avatar || getDefaultAvatarBase64()
      : fxResolveAvatar(rp.senderKey || '') || getDefaultAvatarBase64();

  const alertHtml = rp.screenFailed
    ? `<div class="fx-rpd-alert"><span>群成员状态筛查失败，暂未派发</span><button type="button" class="fx-rpd-retry-btn" id="fx-rpd-retry-btn">重试筛查</button></div>`
    : rp.screenPending
      ? '<div class="fx-rpd-alert"><span>正在核验群成员在线状态，完成后自动派发...</span></div>'
      : '';

  const rowsHtml = claims.length
    ? claims
        .map((c) => {
          const isBest = best && c.key === best.key;
          const av = resolveClaimerAvatar(c);
          return `<div class="fx-rpd-item">
            <img class="fx-rpd-item-av" src="${escHtml(av)}" alt="">
            <div class="fx-rpd-item-mid">
              <div class="fx-rpd-item-name">${escHtml(c.name)}</div>
            </div>
            <div class="fx-rpd-item-right">
              <div class="fx-rpd-item-amt">${escHtml(formatShellCredits(c.amount))} 贝币</div>
              ${isBest ? `<div class="fx-rpd-best">${CROWN_BEST_SVG}<span>手气最佳</span></div>` : ''}
            </div>
          </div>`;
        })
        .join('')
    : `<div style="text-align:center;padding:30px 16px;font-size:12.5px;color:var(--fx-time);">${
        rp.screenPending ? '等待群成员状态核验...' : rp.screenFailed ? '筛查失败，请点击上方按钮重试' : '暂无人领取'
      }</div>`;

  const canRefundRem = Boolean(
    rp.fromUser &&
      !rp.screenPending &&
      !rp.screenFailed &&
      Array.isArray(rp.slots) &&
      rp.slots.length > 0 &&
      (!Array.isArray(rp.pendingSchedule) || rp.pendingSchedule.length === 0)
  );
  const remAmt = canRefundRem ? rp.slots.reduce((s, n) => s + (Number(n) || 0), 0) : 0;

  $v.html(`
    <div class="fx-rpd-view">
      <div class="fx-rpd-arch"></div>
      <div class="fx-rpd-head">
        <div class="fx-rpd-sender-row">
          <img class="fx-rpd-sender-av" src="${escHtml(senderAvatar)}" alt="">
          <span class="fx-rpd-sender-name">${escHtml(rp.senderName)} 的红包</span>
          <span class="fx-rpd-pin-tag">拼</span>
        </div>
        <div class="fx-rpd-note">${escHtml(rp.note || '恭喜发财，大吉大利')}</div>
        ${
          myClaim
            ? `<div class="fx-rpd-my-amt">${escHtml(formatShellCredits(myClaim.amount))}<span>贝币</span></div>
               <button type="button" class="fx-rpd-wallet-link" id="fx-rpd-goto-wallet">已存入贝币钱包，可直接使用 ›</button>`
            : ''
        }
      </div>
      <div class="fx-rpd-gap"></div>
      ${alertHtml}
      <div class="fx-rpd-stat">
        <span>已领取 ${claims.length}/${rp.count} 个，共 ${escHtml(formatShellCredits(claimedSum))}/${escHtml(formatShellCredits(rp.total))} 贝币</span>
        ${canRefundRem && remAmt > 0 ? `<button type="button" class="fx-rpd-refund-btn" id="fx-rpd-refund-btn">退回余款 (${escHtml(formatShellCredits(remAmt))})</button>` : ''}
      </div>
      <div>${rowsHtml}</div>
    </div>
  `);

  $v.find('#fx-rpd-goto-wallet').on('click', () => openWalletView());
  $v.find('#fx-rpd-retry-btn').on('click', async () => {
    await retryRedPacketScreen(groupId, rp.rpId);
    openRedPacketDetailView(groupId, msgId);
  });
  $v.find('#fx-rpd-refund-btn').on('click', async () => {
    await refundRedPacketRemainder(groupId, rp.rpId);
    openRedPacketDetailView(groupId, msgId);
  });
  openOverlayView('rp-detail');
}

export function openWalletView() {
  const p$ = getJQ();
  const $v = ensurePaymentOverlayView('fx-view-wallet');
  if (!p$ || !$v) return;
  renderWalletView($v);
  openOverlayView('wallet');
}

const WALLET_CHUNK_SIZE = 15;

function renderLedgerRowHtml(it) {
  const pos = Number(it.delta) > 0;
  return `<div class="fx-wallet-row">
    <div>
      <div class="fx-wallet-row-title">${escHtml(it.summary || '终端结算')}</div>
      <div class="fx-wallet-row-sub">${escHtml(it.time || '')} · 余额 ${escHtml(formatShellCredits(it.balanceAfter))}</div>
    </div>
    <div class="fx-wallet-delta ${pos ? 'is-pos' : 'is-neg'}">${pos ? '+' : '-'}${escHtml(formatShellCredits(Math.abs(Number(it.delta) || 0)))}</div>
  </div>`;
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

  const initCount = Math.min(ledger.length, WALLET_CHUNK_SIZE);
  const ledgerHtml = ledger.length
    ? ledger.slice(0, initCount).map(renderLedgerRowHtml).join('')
    : '<div style="text-align:center;padding:24px;font-size:12px;color:var(--fx-time);">暂无终端交易流水</div>';

  const footerText = !ledger.length
    ? ''
    : initCount < ledger.length
      ? `下滑加载更多（已显示 ${initCount} / ${ledger.length} 条）`
      : `已显示全部 ${ledger.length} 条记录`;

  const creditImg = renderShellCreditIconImg(24, fxResolveEmojiRenderSrc(SHELL_CREDIT_ICON_URL));
  $v.html(`
    <div id="fx-wallet-scroll" style="overflow-y:auto;height:100%;background:var(--fx-bg);">
      <div class="fx-wallet-hero">
        <div class="fx-wallet-hero-lbl">当前可用贝币</div>
        <div class="fx-wallet-hero-val" style="display:flex;align-items:center;gap:7px;">${creditImg}<span>${escHtml(formatShellCredits(bal))}</span><span style="font-size:14px;font-weight:500;">贝币</span></div>
      </div>
      ${debtHtml}
      <div class="fx-wallet-sec-title">终端交易明细（共 ${ledger.length} 条）</div>
      <div class="fx-wallet-list" id="fx-wallet-ledger-list">${ledgerHtml}</div>
      ${footerText ? `<div id="fx-wallet-ledger-more" style="text-align:center;padding:12px 10px 20px;font-size:11.5px;color:var(--fx-time);cursor:${initCount < ledger.length ? 'pointer' : 'default'};">${footerText}</div>` : ''}
    </div>
  `);

  if (initCount < ledger.length) {
    let loaded = initCount;
    let loading = false;
    const $scroll = $v.find('#fx-wallet-scroll');
    const $list = $v.find('#fx-wallet-ledger-list');
    const $more = $v.find('#fx-wallet-ledger-more');

    const loadNextChunk = () => {
      if (loading || loaded >= ledger.length) return;
      loading = true;
      $more.text('正在加载更多...');
      setTimeout(() => {
        const nextEnd = Math.min(ledger.length, loaded + WALLET_CHUNK_SIZE);
        const chunkHtml = ledger.slice(loaded, nextEnd).map(renderLedgerRowHtml).join('');
        $list.append(chunkHtml);
        loaded = nextEnd;
        loading = false;
        if (loaded >= ledger.length) {
          $more.text(`已显示全部 ${ledger.length} 条记录`).css('cursor', 'default');
          $scroll.off('scroll.fxWalletMore');
        } else {
          $more.text(`下滑加载更多（已显示 ${loaded} / ${ledger.length} 条）`);
        }
      }, 40);
    };

    $scroll.off('scroll.fxWalletMore').on('scroll.fxWalletMore', function () {
      if (this.scrollHeight - this.scrollTop - this.clientHeight < 120) loadNextChunk();
    });
    $more.off('click.fxWalletMore').on('click.fxWalletMore', loadNextChunk);
  }
}
