/**
 * @file payment-modals-ui.js
 * @description 转账收退弹窗、拆红包弹窗、红包领取详情页与贝币钱包页（接入 kit/dialog / list-widgets / toast / shell-header）
 */

import { refreshChatMutationControls } from './chat-mutation-ui.js';
import { escHtml, DisposableStore } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { SHELL_CREDIT_ICON_URL, renderShellCreditIconImg, renderShellCreditMonoSvg } from '../../../shared/contracts/economy-icons.js';
import { getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-loader.js';
import { getJQ } from '../core/host-env.js';
import { getFeixunLogs, getFxUserProfile } from '../core/storage-config.js';
import { fxResolveAvatar, getDisplayName } from '../core/time-quote.js';
import { getPlayerBalance, getPlayerDebts, getWalletLedger } from '../core/economy-wallet.js';
import {
  advancePendingRedPackets, cancelOutgoingTransfer, claimIncomingRedPacket,
  refundRedPacketRemainder, retryRedPacketScreen, settleIncomingTransfer,
} from '../core/payment-engine.js';
import { CLOSE_X_SVG, openModal, closeModal, openSheet, closeSheet } from './kit/dialog.js';
import { renderAvatarHtml, bindAvatarFallback } from './kit/avatar-media.js';
import { renderEmptyState, renderPager, bindScrollLoadMore } from './kit/list-widgets.js';
import { showToast } from './kit/toast.js';
import { setHeaderState } from './shell/shell-header.js';
import { openOverlayView } from './shell-layout.js';
import { ensurePaymentOverlayView, resetPaymentViewStore } from './payment-pages-ui.js';
import { CROWN_BEST_SVG, buildWechatTransferSvg } from './payment-icons.js';

const resolveClaimerAvatar = (c) => (c?.isUser ? getFxUserProfile().avatar : fxResolveAvatar(c?.key || '')) || getDefaultAvatarBase64();
const resolveSenderAvatar = (key) => (key && key !== '__USER__' ? fxResolveAvatar(key) : getFxUserProfile().avatar) || getDefaultAvatarBase64();

export function openTransferActionModal(charKey, msgId) {
  const tx = (getFeixunLogs()?.[charKey] || []).find((m) => m && m.msgId === msgId)?.transfer;
  if (!tx) return;

  const modalId = 'fx-tx-act-modal';
  const displayName = getDisplayName(charKey);
  const stMap = { pending: tx.fromUser ? '待对方收款' : '待你确认收款', accepted: '已收款', refunded: '已退还' };
  const canAct = !tx.fromUser && tx.status === 'pending';
  const canCancelOut = tx.fromUser && tx.status === 'pending';
  const store = new DisposableStore();

  const handle = openSheet({
    id: modalId,
    extraClass: 'fx-fp-sheet',
    disposables: store,
    bodyHtml: `
      <div class="fx-fp-drawer">
        <button type="button" class="fx-fp-close" data-dialog-close="1" aria-label="关闭">${CLOSE_X_SVG}</button>
        <div class="fx-fp-brand">
          <div class="fx-fp-badge is-transfer">${buildWechatTransferSvg(tx.status, 28)}</div>
          <div class="fx-fp-brand-txt">${escHtml(tx.fromUser ? `转给 ${displayName}` : `来自 ${displayName} 的转账`)}</div>
        </div>
        <div class="fx-tx-act-amt">${renderShellCreditMonoSvg(22)}<span>${escHtml(formatShellCredits(tx.amount))}</span></div>
        <div class="fx-fp-amount${tx.note ? ' has-note' : ''}">${escHtml(stMap[tx.status] || '')}</div>
        ${tx.note ? `<div class="fx-tx-act-note">备注：${escHtml(tx.note)}</div>` : ''}
        ${canAct ? `<div class="fx-tx-act-btns"><button type="button" class="fx-tx-act-btn" id="fx-tx-refund-btn" data-chat-mutation="${escHtml(charKey)}" data-action="refund">退还</button><button type="button" class="fx-tx-submit-btn fx-tx-act-accept" id="fx-tx-accept-btn" data-chat-mutation="${escHtml(charKey)}" data-action="accept">确认收款</button></div>` : ''}
        ${canCancelOut ? `<div class="fx-tx-act-btns"><button type="button" class="fx-tx-act-btn" id="fx-tx-cancel-out-btn" data-chat-mutation="${escHtml(charKey)}" data-action="cancel">撤回转账</button></div>` : ''}
      </div>`,
  });
  const sheetEl = handle?.el;
  if (!sheetEl) { store.dispose(); return; }
  refreshChatMutationControls();

  let [acting, closed] = [false, false];
  store.add(() => { closed = true; });
  const runAction = async (fn) => {
    if (acting || closed) return;
    acting = true;
    sheetEl.querySelectorAll('#fx-tx-accept-btn, #fx-tx-refund-btn, #fx-tx-cancel-out-btn').forEach((b) => {
      /** @type {HTMLButtonElement} */ (b).disabled = true;
    });
    try {
      const res = await fn();
      if (!closed && res && res.ok === false && res.reason) showToast(res.reason, { type: 'warning' });
    } finally {
      closeSheet(modalId);
    }
  };
  store.delegateActions(sheetEl, 'click', {
    accept: () => runAction(() => settleIncomingTransfer(charKey, msgId, 'accept')),
    refund: () => runAction(() => settleIncomingTransfer(charKey, msgId, 'refund')),
    cancel: () => runAction(() => cancelOutgoingTransfer(charKey, msgId)),
  });
}

export async function openRedPacketModal(groupId, msgId) {
  await advancePendingRedPackets(groupId);
  const rp = (getFeixunLogs()?.[groupId] || []).find((m) => m && m.msgId === msgId)?.redpacket;
  if (!rp) return;

  if ((rp.claims || []).some((c) => c.isUser) || rp.screenPending || rp.screenFailed) {
    openRedPacketDetailView(groupId, msgId);
    return;
  }

  const modalId = 'fx-rp-open-modal';
  const isEmpty = !Array.isArray(rp.slots) || rp.slots.length === 0;
  const senderAvHtml = renderAvatarHtml({
    src: resolveSenderAvatar(rp.senderKey), name: rp.senderName,
    imgClass: 'fx-rp-open-avatar', fallbackClass: 'fx-rp-open-avatar fx-avatar-fallback',
  });
  const store = new DisposableStore();
  let [spinTimer, closed] = [null, false];
  store.add(() => { closed = true; if (spinTimer) { clearTimeout(spinTimer); spinTimer = null; } });

  const handle = openModal({
    id: modalId, extraClass: 'fx-rp-open-modal', showClose: false, title: '', disposables: store,
    bodyHtml: `
      <div class="fx-rp-open-shell">
        <div class="fx-rp-open-card">
          <div class="fx-rp-open-cap">
            <div class="fx-rp-open-sender">${senderAvHtml}<span>${escHtml(rp.senderName)} 的红包</span></div>
            <div class="fx-rp-open-note">${escHtml(rp.note || '恭喜发财，大吉大利')}</div>
          </div>
          ${isEmpty ? '<div class="fx-rp-open-empty-tip">手慢了，红包派完了</div>' : `<button type="button" class="fx-rp-open-btn" id="fx-rp-kai-btn" data-chat-mutation="${escHtml(groupId)}" data-action="kai">開</button>`}
          <button type="button" class="fx-rp-open-detail-link" id="fx-rp-goto-detail" data-action="goto-detail">查看领取详情 &gt;</button>
        </div>
        <button type="button" class="fx-rp-open-close-circle" data-dialog-close="1" aria-label="关闭">${CLOSE_X_SVG}</button>
      </div>`,
  });
  const modalEl = handle?.el;
  if (!modalEl) { store.dispose(); return; }
  refreshChatMutationControls();
  bindAvatarFallback(modalEl, { disposables: store });

  store.delegateActions(modalEl, 'click', {
    'goto-detail': () => { closeModal(modalId); openRedPacketDetailView(groupId, msgId); },
    kai: async (_ev, btnEl) => {
      const btn = /** @type {HTMLButtonElement} */ (btnEl);
      if (btn.disabled || closed) return;
      btn.disabled = true;
      btn.classList.add('is-spinning');
      await new Promise((r) => { spinTimer = setTimeout(r, 420); });
      spinTimer = null;
      if (closed) return;
      const res = await claimIncomingRedPacket(groupId, msgId);
      closeModal(modalId);
      if (res.ok) showToast(`抢到 ${formatShellCredits(res.amount)} 贝币`, { type: 'success' });
      else if (res.empty) showToast('手慢了，红包已被抢完');
      else if (res.reason) showToast(res.reason, { type: 'warning' });
      openRedPacketDetailView(groupId, msgId);
    },
  });
}

export function openRedPacketDetailView(groupId, msgId) {
  const $v = ensurePaymentOverlayView('fx-view-rp-detail');
  const viewEl = $v?.[0];
  const rp = viewEl ? (getFeixunLogs()?.[groupId] || []).find((m) => m && m.msgId === msgId)?.redpacket : null;
  if (!viewEl || !rp) return;

  const store = resetPaymentViewStore('fx-view-rp-detail');
  const claims = Array.isArray(rp.claims) ? rp.claims : [];
  const claimedSum = claims.reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
  const isEmpty = !Array.isArray(rp.slots) || rp.slots.length === 0;
  const best = claims.length > 0 && isEmpty ? claims.reduce((a, b) => (b.amount > a.amount ? b : a), claims[0]) : null;
  const myClaim = claims.find((c) => c.isUser);
  const senderAvHtml = renderAvatarHtml({
    src: resolveSenderAvatar(rp.senderKey || ''), name: rp.senderName,
    imgClass: 'fx-rpd-sender-av', fallbackClass: 'fx-rpd-sender-av fx-avatar-fallback',
  });

  const alertHtml = rp.screenFailed
    ? '<div class="fx-rpd-alert"><span>群成员状态筛查失败，暂未派发</span><button type="button" class="fx-rpd-retry-btn" id="fx-rpd-retry-btn" data-action="retry-screen">重试筛查</button></div>'
    : rp.screenPending
      ? '<div class="fx-rpd-alert"><span>正在核验群成员在线状态，完成后自动派发...</span></div>'
      : '';

  const rowsHtml = claims.length
    ? claims.map((c) => {
        const isBest = best && c.key === best.key;
        const avHtml = renderAvatarHtml({ src: resolveClaimerAvatar(c), name: c.name, imgClass: 'fx-rpd-item-av', fallbackClass: 'fx-rpd-item-av fx-avatar-fallback' });
        return `<div class="fx-rpd-item">${avHtml}<div class="fx-rpd-item-mid"><div class="fx-rpd-item-name">${escHtml(c.name)}</div></div><div class="fx-rpd-item-right"><div class="fx-rpd-item-amt">${escHtml(formatShellCredits(c.amount))} 贝币</div>${isBest ? `<div class="fx-rpd-best">${CROWN_BEST_SVG}<span>手气最佳</span></div>` : ''}</div></div>`;
      }).join('')
    : renderEmptyState({ desc: rp.screenPending ? '等待群成员状态核验...' : rp.screenFailed ? '筛查失败，请点击上方按钮重试' : '暂无人领取', compact: true });

  const canRefundRem = Boolean(
    rp.fromUser && !rp.screenPending && !rp.screenFailed && Array.isArray(rp.slots) &&
    rp.slots.length > 0 && (!Array.isArray(rp.pendingSchedule) || rp.pendingSchedule.length === 0)
  );
  const remAmt = canRefundRem ? rp.slots.reduce((s, n) => s + (Number(n) || 0), 0) : 0;

  $v.html(`
    <div class="fx-rpd-view">
      <div class="fx-rpd-arch"></div>
      <div class="fx-rpd-head">
        <div class="fx-rpd-sender-row">${senderAvHtml}<span class="fx-rpd-sender-name">${escHtml(rp.senderName)} 的红包</span><span class="fx-rpd-pin-tag">拼</span></div>
        <div class="fx-rpd-note">${escHtml(rp.note || '恭喜发财，大吉大利')}</div>
        ${myClaim ? `<div class="fx-rpd-my-amt">${escHtml(formatShellCredits(myClaim.amount))}<span>贝币</span></div>
          <button type="button" class="fx-rpd-wallet-link" id="fx-rpd-goto-wallet" data-action="goto-wallet">已存入贝币钱包，可直接使用 ›</button>` : ''}
      </div>
      <div class="fx-rpd-gap"></div>
      ${alertHtml}
      <div class="fx-rpd-stat">
        <span>已领取 ${claims.length}/${rp.count} 个，共 ${escHtml(formatShellCredits(claimedSum))}/${escHtml(formatShellCredits(rp.total))} 贝币</span>
        ${canRefundRem && remAmt > 0 ? `<button type="button" class="fx-rpd-refund-btn" id="fx-rpd-refund-btn" data-chat-mutation="${escHtml(groupId)}" data-action="refund-rem">退回余款 (${escHtml(formatShellCredits(remAmt))})</button>` : ''}
      </div>
      <div>${rowsHtml}</div>
    </div>`);

  refreshChatMutationControls();
  bindAvatarFallback(viewEl, { disposables: store });
  store.delegateActions(viewEl, 'click', {
    'goto-wallet': () => openWalletView(),
    'retry-screen': async () => { await retryRedPacketScreen(groupId, rp.rpId); openRedPacketDetailView(groupId, msgId); },
    'refund-rem': async () => { await refundRedPacketRemainder(groupId, rp.rpId); openRedPacketDetailView(groupId, msgId); },
  });
  openOverlayView('rp-detail', {
    afterSync: () => setHeaderState({
      title: '红包详情', panelCls: 'fx-rp-detail-hdr', showBack: true, suppressTransition: true,
      actions: [{ id: 'fx-rpd-hdr-wallet', title: '贝币钱包', iconHtml: '<i class="fa-solid fa-wallet"></i>', handler: () => openWalletView() }],
    }),
  });
}

export function openWalletView() {
  const $v = ensurePaymentOverlayView('fx-view-wallet');
  if (!$v) return;
  renderWalletView($v);
  openOverlayView('wallet', {
    afterSync: () => setHeaderState({
      title: '贝币钱包', showBack: true, suppressTransition: true,
      actions: [{
        id: 'fx-wallet-hdr-refresh', title: '刷新账单', iconHtml: '<i class="fa-solid fa-arrows-rotate"></i>',
        handler: () => { renderWalletView(); showToast('账单已刷新', { type: 'success', duration: 1400 }); },
      }],
    }),
  });
}

const WALLET_CHUNK_SIZE = 15;

function renderLedgerRowHtml(it) {
  const pos = Number(it.delta) > 0;
  return `<div class="fx-wallet-row"><div><div class="fx-wallet-row-title">${escHtml(it.summary || '终端结算')}</div><div class="fx-wallet-row-sub">${escHtml(it.time || '')} · 余额 ${escHtml(formatShellCredits(it.balanceAfter))}</div></div><div class="fx-wallet-delta ${pos ? 'is-pos' : 'is-neg'}">${pos ? '+' : '-'}${escHtml(formatShellCredits(Math.abs(Number(it.delta) || 0)))}</div></div>`;
}

export function renderWalletView($target) {
  const p$ = getJQ();
  const $v = $target || p$?.('#fx-view-wallet');
  const viewEl = $v?.[0];
  if (!p$ || !viewEl) return;

  const store = resetPaymentViewStore('fx-view-wallet');
  const [bal, debts, ledger] = [getPlayerBalance(), getPlayerDebts(), getWalletLedger()];
  const debtKeys = Object.keys(debts);
  const debtHtml = debtKeys.length
    ? `<div class="fx-wallet-sec-title">当前债务</div><div class="fx-wallet-list">${debtKeys
        .map((k) => `<div class="fx-wallet-row"><div><div class="fx-wallet-row-title">${escHtml(k)}</div><div class="fx-wallet-row-sub">${escHtml(String(debts[k] || ''))}</div></div></div>`)
        .join('')}</div>`
    : '';

  const initCount = Math.min(ledger.length, WALLET_CHUNK_SIZE);
  const ledgerHtml = ledger.length ? ledger.slice(0, initCount).map(renderLedgerRowHtml).join('') : renderEmptyState({ desc: '暂无交易流水', compact: true });
  const pagerHtml = renderPager({ shownCount: initCount, totalCount: ledger.length, pageSize: WALLET_CHUNK_SIZE, action: 'load-more' });
  const creditImg = renderShellCreditIconImg(24, fxResolveEmojiRenderSrc(SHELL_CREDIT_ICON_URL));

  $v.html(`
    <div id="fx-wallet-scroll" class="fx-wallet-scroll">
      <div class="fx-wallet-hero">
        <div class="fx-wallet-hero-lbl">当前可用贝币</div>
        <div class="fx-wallet-hero-val">${creditImg}<span>${escHtml(formatShellCredits(bal))}</span><span class="fx-wallet-hero-unit">贝币</span></div>
      </div>
      ${debtHtml}
      <div class="fx-wallet-sec-title">交易明细（共 ${ledger.length} 条）</div>
      <div class="fx-wallet-list" id="fx-wallet-ledger-list">${ledgerHtml}</div>
      <div id="fx-wallet-ledger-more">${pagerHtml}</div>
    </div>`);

  if (initCount < ledger.length) {
    let [loaded, loading, disposed, chunkTimer] = [initCount, false, false, null];
    store.add(() => { disposed = true; if (chunkTimer) { clearTimeout(chunkTimer); chunkTimer = null; } });
    const [scrollEl, listEl, moreEl] = ['#fx-wallet-scroll', '#fx-wallet-ledger-list', '#fx-wallet-ledger-more'].map((s) => viewEl.querySelector(s));

    const loadNextChunk = () => {
      if (disposed || loading || loaded >= ledger.length) return;
      loading = true;
      if (moreEl) moreEl.innerHTML = renderPager({ shownCount: loaded, totalCount: ledger.length, pageSize: WALLET_CHUNK_SIZE, loading: true });
      chunkTimer = setTimeout(() => {
        chunkTimer = null;
        if (disposed) return;
        const nextEnd = Math.min(ledger.length, loaded + WALLET_CHUNK_SIZE);
        const chunkHtml = ledger.slice(loaded, nextEnd).map(renderLedgerRowHtml).join('');
        if (listEl) {
          if (typeof listEl.insertAdjacentHTML === 'function') listEl.insertAdjacentHTML('beforeend', chunkHtml);
          else p$(listEl).append(chunkHtml);
        }
        loaded = nextEnd;
        loading = false;
        if (moreEl) moreEl.innerHTML = renderPager({ shownCount: loaded, totalCount: ledger.length, pageSize: WALLET_CHUNK_SIZE, action: 'load-more' });
      }, 40);
    };

    bindScrollLoadMore(scrollEl, { threshold: 120, canLoadMore: () => !disposed && !loading && loaded < ledger.length, onLoadMore: loadNextChunk, disposables: store });
    store.delegateActions(viewEl, 'click', { 'load-more': () => loadNextChunk() });
  }
}
