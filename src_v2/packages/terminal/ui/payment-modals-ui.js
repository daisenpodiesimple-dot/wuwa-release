/**
 * @file payment-modals-ui.js
 * @description 转账收退弹窗（含群聊三态权限矩阵）、拆红包弹窗（私聊未拆防泄密）与红包领取详情页
 */

import { refreshChatMutationControls } from './chat-mutation-ui.js';
import { escHtml, DisposableStore } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { renderShellCreditMonoSvg } from '../../../shared/contracts/economy-icons.js';
import { getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { getPlayerName } from '../core/host-env.js';
import { getFeixunLogs, getFxUserProfile } from '../core/storage-config.js';
import { fxResolveAvatar, getDisplayName } from '../core/time-quote.js';
import {
  advancePendingRedPackets, cancelOutgoingTransfer, claimIncomingRedPacket,
  refundRedPacketRemainder, retryRedPacketScreen, settleIncomingTransfer,
} from '../core/payment-engine.js';
import { CLOSE_X_SVG, openModal, closeModal, openSheet, closeSheet } from './kit/dialog.js';
import { renderAvatarHtml, bindAvatarFallback } from './kit/avatar-media.js';
import { renderEmptyState } from './kit/list-widgets.js';
import { showToast } from './kit/toast.js';
import { setHeaderState } from './shell/shell-header.js';
import { openOverlayView } from './shell-layout.js';
import { ensurePaymentOverlayView, resetPaymentViewStore, isPcWideModalMode } from './payment-pages-ui.js';
import { openWalletView } from './wallet-view-ui.js';
import { CROWN_BEST_SVG, buildWechatTransferSvg } from './payment-icons.js';

const resolveClaimerAvatar = (c) => (c?.isUser ? getFxUserProfile().avatar : fxResolveAvatar(c?.key || '')) || getDefaultAvatarBase64();
const resolveSenderAvatar = (key) => (key && key !== '__USER__' ? fxResolveAvatar(key) : getFxUserProfile().avatar) || getDefaultAvatarBase64();

export function openTransferActionModal(charKey, msgId) {
  const tx = (getFeixunLogs()?.[charKey] || []).find((m) => m && m.msgId === msgId)?.transfer;
  if (!tx) return;

  const modalId = 'fx-tx-act-modal';
  const usePcModal = isPcWideModalMode();
  const isGroup = Boolean(tx.isGroup || String(charKey).startsWith('group_'));
  const targetKey = tx.targetKey || (tx.fromUser ? charKey : '__USER__');
  const senderName = tx.senderName || (tx.fromUser ? getPlayerName() : getDisplayName(tx.senderKey || charKey));
  const targetName = tx.targetName || (targetKey === '__USER__' ? getPlayerName() : getDisplayName(targetKey));

  const isPlayerOut = Boolean(tx.fromUser);
  const isNpcToPlayer = !isPlayerOut && (!isGroup || targetKey === '__USER__');
  const isNpcToNpc = !isPlayerOut && isGroup && targetKey !== '__USER__';

  const titleText = isPlayerOut
    ? (isGroup ? `在群聊中转给 ${targetName}` : `转给 ${targetName}`)
    : isNpcToPlayer
      ? (isGroup ? `来自 ${senderName} 向你的转账` : `来自 ${senderName} 的转账`)
      : `${senderName} 转给 ${targetName}`;

  const pendingLabel = isPlayerOut
    ? '待对方收款'
    : isNpcToPlayer
      ? '待你确认收款'
      : `待 ${targetName} 收款`;

  const stMap = { pending: pendingLabel, accepted: '已收款', refunded: '已退还' };
  const canAct = isNpcToPlayer && tx.status === 'pending';
  const canCancelOut = isPlayerOut && tx.status === 'pending';
  const store = new DisposableStore();

  const bodyHtml = `
    <div class="fx-fp-drawer${usePcModal ? ' is-modal-card' : ''}">
      <button type="button" class="fx-fp-close" data-dialog-close="1" aria-label="关闭">${CLOSE_X_SVG}</button>
      <div class="fx-fp-brand">
        <div class="fx-fp-badge is-transfer">${buildWechatTransferSvg(tx.status, 28)}</div>
        <div class="fx-fp-brand-txt">${escHtml(titleText)}</div>
      </div>
      <div class="fx-tx-act-amt">${renderShellCreditMonoSvg(22)}<span>${escHtml(formatShellCredits(tx.amount))}</span></div>
      <div class="fx-fp-amount${tx.note ? ' has-note' : ''}">${escHtml(stMap[tx.status] || '')}</div>
      ${tx.note ? `<div class="fx-tx-act-note">备注：${escHtml(tx.note)}</div>` : ''}
      ${!isNpcToNpc && canAct ? `<div class="fx-tx-act-btns"><button type="button" class="fx-tx-act-btn" id="fx-tx-refund-btn" data-chat-mutation="${escHtml(charKey)}" data-action="refund">退还</button><button type="button" class="fx-tx-submit-btn fx-tx-act-accept" id="fx-tx-accept-btn" data-chat-mutation="${escHtml(charKey)}" data-action="accept">确认收款</button></div>` : ''}
      ${!isNpcToNpc && canCancelOut ? `<div class="fx-tx-act-btns"><button type="button" class="fx-tx-act-btn" id="fx-tx-cancel-out-btn" data-chat-mutation="${escHtml(charKey)}" data-action="cancel">撤回转账</button></div>` : ''}
    </div>`;

  const handle = usePcModal
    ? openModal({ id: modalId, maxWidth: '380px', layer: 'modal', showClose: false, extraClass: 'fx-fp-modal', disposables: store, bodyHtml })
    : openSheet({ id: modalId, extraClass: 'fx-fp-sheet', disposables: store, bodyHtml });
  const dialogEl = handle?.el;
  if (!dialogEl) { store.dispose(); return; }
  refreshChatMutationControls();

  let [acting, closed] = [false, false];
  store.add(() => { closed = true; });
  const closeCurrent = () => (usePcModal ? closeModal(modalId) : closeSheet(modalId));
  const runAction = async (fn) => {
    if (acting || closed) return;
    acting = true;
    dialogEl.querySelectorAll('#fx-tx-accept-btn, #fx-tx-refund-btn, #fx-tx-cancel-out-btn').forEach((b) => {
      /** @type {HTMLButtonElement} */ (b).disabled = true;
    });
    try {
      const res = await fn();
      if (!closed && res && res.ok === false && res.reason) showToast(res.reason, { type: 'warning' });
    } finally {
      closeCurrent();
    }
  };
  store.delegateActions(dialogEl, 'click', {
    accept: () => runAction(() => settleIncomingTransfer(charKey, msgId, 'accept')),
    refund: () => runAction(() => settleIncomingTransfer(charKey, msgId, 'refund')),
    cancel: () => runAction(() => cancelOutgoingTransfer(charKey, msgId)),
  });
}

export async function openRedPacketModal(chatKey, msgId) {
  if (String(chatKey || '').startsWith('group_')) await advancePendingRedPackets(chatKey);
  const rp = (getFeixunLogs()?.[chatKey] || []).find((m) => m && m.msgId === msgId)?.redpacket;
  if (!rp) return;

  const isPrivate = rp.scope === 'private' || !String(chatKey || '').startsWith('group_');
  if ((rp.claims || []).some((c) => c.isUser) || rp.screenPending || rp.screenFailed || (isPrivate && rp.fromUser)) {
    openRedPacketDetailView(chatKey, msgId);
    return;
  }

  const modalId = 'fx-rp-open-modal';
  const isEmpty = !Array.isArray(rp.slots) || rp.slots.length === 0;
  const hideDetailLink = isPrivate && !rp.fromUser && rp.status === 'open';
  const senderAvHtml = renderAvatarHtml({
    src: resolveSenderAvatar(rp.senderKey), name: rp.senderName, shape: 'circle',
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
          ${isEmpty ? '<div class="fx-rp-open-empty-tip">手慢了，红包派完了</div>' : `<button type="button" class="fx-rp-open-btn" id="fx-rp-kai-btn" data-chat-mutation="${escHtml(chatKey)}" data-action="kai">開</button>`}
          ${hideDetailLink ? '' : '<button type="button" class="fx-rp-open-detail-link" id="fx-rp-goto-detail" data-action="goto-detail">查看领取详情 &gt;</button>'}
        </div>
        <button type="button" class="fx-rp-open-close-circle" data-dialog-close="1" aria-label="关闭">${CLOSE_X_SVG}</button>
      </div>`,
  });
  const modalEl = handle?.el;
  if (!modalEl) { store.dispose(); return; }
  refreshChatMutationControls();
  bindAvatarFallback(modalEl, { disposables: store });

  store.delegateActions(modalEl, 'click', {
    'goto-detail': () => { closeModal(modalId); openRedPacketDetailView(chatKey, msgId); },
    kai: async (_ev, btnEl) => {
      const btn = /** @type {HTMLButtonElement} */ (btnEl);
      if (btn.disabled || closed) return;
      btn.disabled = true;
      btn.classList.add('is-spinning');
      await new Promise((r) => { spinTimer = setTimeout(r, 420); });
      spinTimer = null;
      if (closed) return;
      const res = await claimIncomingRedPacket(chatKey, msgId);
      closeModal(modalId);
      if (res.ok) showToast(`${isPrivate ? '领到' : '抢到'} ${formatShellCredits(res.amount)} 贝币`, { type: 'success' });
      else if (res.empty) showToast('手慢了，红包已被抢完');
      else if (res.reason) showToast(res.reason, { type: 'warning' });
      openRedPacketDetailView(chatKey, msgId);
    },
  });
}

export function openRedPacketDetailView(chatKey, msgId) {
  const $v = ensurePaymentOverlayView('fx-view-rp-detail');
  const viewEl = $v?.[0];
  const rp = viewEl ? (getFeixunLogs()?.[chatKey] || []).find((m) => m && m.msgId === msgId)?.redpacket : null;
  if (!viewEl || !rp) return;

  const store = resetPaymentViewStore('fx-view-rp-detail');
  const isPrivate = rp.scope === 'private' || !String(chatKey || '').startsWith('group_');
  const claims = Array.isArray(rp.claims) ? rp.claims : [];
  const claimedSum = claims.reduce((acc, c) => acc + (Number(c.amount) || 0), 0);
  const isEmpty = !Array.isArray(rp.slots) || rp.slots.length === 0;
  const best = !isPrivate && claims.length > 0 && isEmpty
    ? claims.reduce((a, b) => (b.amount > a.amount ? b : a), claims[0])
    : null;
  const myClaim = claims.find((c) => c.isUser);
  const senderAvHtml = renderAvatarHtml({
    src: resolveSenderAvatar(rp.senderKey || ''), name: rp.senderName, shape: 'circle',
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
        const avHtml = renderAvatarHtml({
          src: resolveClaimerAvatar(c), name: c.name, shape: 'circle',
          imgClass: 'fx-rpd-item-av', fallbackClass: 'fx-rpd-item-av fx-avatar-fallback',
        });
        return `<div class="fx-rpd-item">${avHtml}<div class="fx-rpd-item-mid"><div class="fx-rpd-item-name">${escHtml(c.name)}</div></div><div class="fx-rpd-item-right"><div class="fx-rpd-item-amt">${escHtml(formatShellCredits(c.amount))} 贝币</div>${isBest ? `<div class="fx-rpd-best">${CROWN_BEST_SVG}<span>手气最佳</span></div>` : ''}</div></div>`;
      }).join('')
    : renderEmptyState({
        desc: rp.screenPending ? '等待群成员状态核验...' : rp.screenFailed ? '筛查失败，请点击上方按钮重试' : (isPrivate ? '待对方拆开' : '暂无人领取'),
        compact: true,
      });

  const canRefundRem = Boolean(
    !isPrivate && rp.fromUser && !rp.screenPending && !rp.screenFailed && Array.isArray(rp.slots) &&
    rp.slots.length > 0 && (!Array.isArray(rp.pendingSchedule) || rp.pendingSchedule.length === 0)
  );
  const remAmt = canRefundRem ? rp.slots.reduce((s, n) => s + (Number(n) || 0), 0) : 0;
  const statText = isPrivate
    ? (claims.length > 0 ? `已领取，共 ${formatShellCredits(rp.total)} 贝币` : `1 个红包，共 ${formatShellCredits(rp.total)} 贝币，待对方领取`)
    : `已领取 ${claims.length}/${rp.count} 个，共 ${formatShellCredits(claimedSum)}/${formatShellCredits(rp.total)} 贝币`;
  const showPinTag = !isPrivate && rp.mode !== 'normal';

  $v.html(`
    <div class="fx-rpd-view">
      <div class="fx-rpd-arch"></div>
      <div class="fx-rpd-head">
        <div class="fx-rpd-sender-row">${senderAvHtml}<span class="fx-rpd-sender-name">${escHtml(rp.senderName)} 的红包</span>${showPinTag ? '<span class="fx-rpd-pin-tag">拼</span>' : ''}</div>
        <div class="fx-rpd-note">${escHtml(rp.note || '恭喜发财，大吉大利')}</div>
        ${myClaim ? `<div class="fx-rpd-my-amt">${escHtml(formatShellCredits(myClaim.amount))}<span>贝币</span></div>
          <button type="button" class="fx-rpd-wallet-link" id="fx-rpd-goto-wallet" data-action="goto-wallet">已存入贝币钱包，可直接使用 ›</button>` : ''}
      </div>
      <div class="fx-rpd-gap"></div>
      ${alertHtml}
      <div class="fx-rpd-stat">
        <span>${escHtml(statText)}</span>
        ${canRefundRem && remAmt > 0 ? `<button type="button" class="fx-rpd-refund-btn" id="fx-rpd-refund-btn" data-chat-mutation="${escHtml(chatKey)}" data-action="refund-rem">退回余款 (${escHtml(formatShellCredits(remAmt))})</button>` : ''}
      </div>
      <div class="fx-rpd-list">${rowsHtml}</div>
    </div>`);

  refreshChatMutationControls();
  bindAvatarFallback(viewEl, { disposables: store });
  store.delegateActions(viewEl, 'click', {
    'goto-wallet': () => openWalletView(),
    'retry-screen': async () => { await retryRedPacketScreen(chatKey, rp.rpId); openRedPacketDetailView(chatKey, msgId); },
    'refund-rem': async () => { await refundRedPacketRemainder(chatKey, rp.rpId); openRedPacketDetailView(chatKey, msgId); },
  });
  openOverlayView('rp-detail', {
    afterSync: () => setHeaderState({
      title: '红包详情', panelCls: 'fx-rp-detail-hdr', showBack: true, suppressTransition: true,
      actions: [{ id: 'fx-rpd-hdr-wallet', title: '贝币钱包', iconHtml: '<i class="fa-solid fa-wallet"></i>', handler: () => openWalletView() }],
    }),
  });
}
