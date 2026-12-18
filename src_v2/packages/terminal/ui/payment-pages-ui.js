/**
 * @file payment-pages-ui.js
 * @description 指纹验证、统一转账与发红包入口（PC 宽屏走紧凑弹窗 + 高层级指纹确认，移动端/伴随态走全屏页 + 底部抽屉）
 */

import { escHtml, DisposableStore } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { getHostDoc, getHostWin, getJQ } from '../core/host-env.js';
import { uiHooks, uiState } from '../core/state.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { getPlayerBalance } from '../core/economy-wallet.js';
import { sendPlayerRedPacket, sendPlayerTransfer } from '../core/payment-engine.js';
import { CLOSE_X_SVG, openModal, closeModal, openSheet, closeSheet } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { isPcCompactMode } from './shell/pc-companion.js';
import { setHeaderState } from './shell/shell-header.js';
import { goBack } from './shell/shell-router.js';
import { openOverlayView, syncHeaderAndViews } from './shell-layout.js';
import { WECHAT_FINGERPRINT_SVG, WECHAT_PAY_BADGE_SVG } from './payment-icons.js';
import { mountPaymentForm } from './payment-form-core.js';

const viewStores = new Map();
let pagesResetRegistered = false;

export function disposePaymentViewStores() {
  for (const st of viewStores.values()) st.dispose();
  viewStores.clear();
}

export function resetPaymentViewStore(viewId) {
  if (!pagesResetRegistered) {
    pagesResetRegistered = true;
    registerRuntimeResettable('terminal-payment-views', disposePaymentViewStores);
  }
  const prev = viewStores.get(viewId);
  if (prev) prev.dispose();
  const next = new DisposableStore();
  viewStores.set(viewId, next);
  return next;
}

/** 判断当前是否处于 PC 宽屏居中模式（应使用紧凑悬浮弹窗） */
export function isPcWideModalMode() {
  const panel = getHostDoc()?.getElementById?.('fx-main-panel');
  return Boolean(panel && panel.classList.contains('fx-desktop') && !isPcCompactMode(panel, true));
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

function finishPaymentOverlay(expectedView, targetChatKey, fromWallet) {
  const viewId = expectedView === 'transfer' ? 'fx-view-transfer' : 'fx-view-redpacket';
  const st = viewStores.get(viewId);
  if (st) { st.dispose(); viewStores.delete(viewId); }
  if (uiState.activeOverlayView === expectedView && !goBack()) {
    uiState.activeOverlayView = fromWallet ? 'wallet' : null;
    syncHeaderAndViews();
  }
  if (!fromWallet && uiState.activeRootTab === 'feixun' && uiState.activeSubView === 'chat' && uiState.currentChatChar === targetChatKey) {
    uiHooks.renderChatMessages?.(targetChatKey, true, 1, true);
  }
}

export function openFingerprintVerifyModal({ title = '飞讯支付', amount = 0, onVerified }) {
  const doc = getHostDoc();
  const hw = getHostWin();
  if (!doc) return;
  const modalId = 'fx-fp-verify-modal';
  const usePcModal = isPcWideModalMode();
  const store = new DisposableStore();
  const rafFn = hw?.requestAnimationFrame || globalThis.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
  const cancelRafFn = hw?.cancelAnimationFrame || globalThis.cancelAnimationFrame || clearTimeout;
  const [HOLD_MS, CIRC] = [580, 245];
  let [rafId, verifyTimer, startTs, completed, processing, disposed] = [0, null, 0, false, false, false];

  const cancelHoldRaf = () => { if (rafId) { try { cancelRafFn(rafId); } catch { /* ignore */ } rafId = 0; } };
  const clearVerifyTimer = () => { if (verifyTimer) { clearTimeout(verifyTimer); verifyTimer = null; } };
  const closeFp = () => (usePcModal ? closeModal(modalId) : closeSheet(modalId));
  store.add(() => { disposed = true; cancelHoldRaf(); clearVerifyTimer(); });

  const bodyHtml = `<div class="fx-fp-drawer${usePcModal ? ' is-modal-card' : ''}">
    <button type="button" class="fx-fp-close" data-dialog-close="1" aria-label="关闭">${CLOSE_X_SVG}</button>
    <div class="fx-fp-brand"><div class="fx-fp-badge">${WECHAT_PAY_BADGE_SVG}</div><div class="fx-fp-brand-txt">飞讯支付</div></div>
    <div class="fx-fp-tip">请验证指纹</div>
    <div class="fx-fp-amount">${escHtml(title)} · <b>${escHtml(formatShellCredits(amount))} 贝币</b></div>
    <button type="button" class="fx-fp-btn" id="fx-fp-hold-btn" aria-label="长按验证指纹">
      <svg class="fx-fp-ring" viewBox="0 0 86 86" aria-hidden="true"><circle class="fx-fp-ring-bg" cx="43" cy="43" r="39"/><circle class="fx-fp-ring-fg" id="fx-fp-ring-fg" cx="43" cy="43" r="39"/></svg>
      ${WECHAT_FINGERPRINT_SVG}
    </button>
    <div class="fx-fp-sub" id="fx-fp-sub">长按指纹以确认支付</div>
  </div>`;

  const onClose = () => { disposed = true; cancelHoldRaf(); clearVerifyTimer(); };
  const handle = usePcModal
    ? openModal({ id: modalId, maxWidth: '348px', layer: 'modal', showClose: false, extraClass: 'fx-fp-modal', disposables: store, bodyHtml, onClose })
    : openSheet({ id: modalId, extraClass: 'fx-fp-sheet', disposables: store, bodyHtml, onClose });

  const btnEl = handle?.el?.querySelector?.('#fx-fp-hold-btn');
  const ringEl = handle?.el?.querySelector?.('#fx-fp-ring-fg');
  const subEl = handle?.el?.querySelector?.('#fx-fp-sub');
  if (!btnEl) { store.dispose(); return; }

  const stopHold = (showHint = false) => {
    const wasHolding = Boolean(rafId);
    cancelHoldRaf();
    if (!disposed && !completed && !processing) {
      btnEl.classList.remove('is-holding');
      if (ringEl) ringEl.style.strokeDashoffset = String(CIRC);
      if (showHint && wasHolding && subEl) subEl.textContent = '请按住指纹不放以完成验证';
    }
  };

  const tick = () => {
    rafId = 0;
    if (disposed) return;
    const pct = Math.min(1, (Date.now() - startTs) / HOLD_MS);
    if (ringEl) ringEl.style.strokeDashoffset = String(CIRC * (1 - pct));
    if (pct >= 1) {
      completed = true; processing = true;
      btnEl.classList.remove('is-holding'); btnEl.classList.add('is-done');
      if (subEl) subEl.textContent = '验证通过，正在处理...';
      verifyTimer = setTimeout(async () => {
        verifyTimer = null;
        if (disposed) return;
        try {
          if (typeof onVerified === 'function') await onVerified();
        } catch (err) {
          console.error('[终端] 支付处理异常:', err);
          showToast('支付处理异常，请检查后重试', { type: 'danger' });
        } finally {
          closeFp();
        }
      }, 150);
      return;
    }
    rafId = rafFn(tick);
  };

  const beginHold = (e) => {
    if (e?.pointerType === 'mouse' && e.button !== 0) return;
    e?.preventDefault?.();
    if (disposed || completed || processing || rafId) return;
    startTs = Date.now();
    btnEl.classList.add('is-holding');
    if (subEl) subEl.textContent = '正在识别...';
    rafId = rafFn(tick);
  };

  store.listen(btnEl, 'contextmenu', (e) => e.preventDefault());
  store.listen(btnEl, 'pointerdown', beginHold);
  store.listen(btnEl, 'mousedown', beginHold);
  store.listen(btnEl, 'touchstart', beginHold, { passive: false });
  ['pointerup', 'pointerleave', 'pointercancel', 'mouseup', 'mouseleave', 'touchend', 'touchcancel']
    .forEach((evName) => store.listen(btnEl, evName, () => stopHold(true)));
  ['pointerup', 'pointercancel'].forEach((evName) => store.listen(doc, evName, () => stopHold(true)));
}

function openPaymentFlow(kind, { chatKey = '', source = 'chat', onSent = null } = {}) {
  const isRp = kind === 'redpacket';
  const fromWallet = source === 'wallet' || !chatKey;
  const usePcModal = isPcWideModalMode();
  const modalId = isRp ? 'fx-pay-rp-modal' : 'fx-pay-tx-modal';
  const viewId = isRp ? 'fx-view-redpacket' : 'fx-view-transfer';
  const viewName = isRp ? 'redpacket' : 'transfer';
  const title = isRp ? '发红包' : '转账';

  let store = null;
  let hostEl = null;
  if (usePcModal) {
    store = new DisposableStore();
    const handle = openModal({
      id: modalId,
      title,
      maxWidth: '452px',
      extraClass: `fx-pay-modal ${isRp ? 'is-redpacket' : 'is-transfer'}`,
      bodyHtml: '<div class="fx-pay-modal-host"></div>',
      disposables: store,
    });
    hostEl = handle?.el?.querySelector?.('.fx-pay-modal-host') || null;
    if (!hostEl) { store.dispose(); return; }
  } else {
    const $v = ensurePaymentOverlayView(viewId);
    hostEl = $v?.[0] || null;
    if (!hostEl) return;
    store = resetPaymentViewStore(viewId);
  }

  const formApi = mountPaymentForm({
    kind, chatKey, source: fromWallet ? 'wallet' : 'chat', hostEl, store, isModal: usePcModal,
    onSubmit: (payload) => {
      openFingerprintVerifyModal({
        title: payload.verifyTitle,
        amount: payload.amount,
        onVerified: async () => {
          if (payload.btn) payload.btn.disabled = true;
          try {
            if (payload.amount > getPlayerBalance()) {
              showToast('贝币余额不足', { type: 'warning' });
              return;
            }
            const res = isRp
              ? await sendPlayerRedPacket(payload.chatKey, { total: payload.amount, count: payload.count, note: payload.note })
              : await sendPlayerTransfer(payload.chatKey, payload.amount, payload.note, payload.targetKey ? { targetKey: payload.targetKey } : {});
            if (!res?.ok) {
              showToast(res?.reason || (isRp ? '发送失败' : '转账失败'), { type: 'danger' });
              return;
            }
            if (usePcModal) closeModal(modalId);
            else finishPaymentOverlay(viewName, payload.chatKey, fromWallet);

            if (fromWallet) {
              if (typeof onSent === 'function') onSent(payload.chatKey);
              else uiHooks.renderWalletView?.();
              showToast(isRp ? '红包已发出' : '转账已发送', {
                type: 'success',
                duration: 4800,
                actionText: '查看聊天',
                onAction: () => uiHooks.openTerminalToChat?.(payload.chatKey, { push: true }),
              });
            } else if (uiState.activeRootTab === 'feixun' && uiState.activeSubView === 'chat' && uiState.currentChatChar === payload.chatKey) {
              uiHooks.renderChatMessages?.(payload.chatKey, true, 1, true);
            }
          } finally {
            payload.syncFn?.();
          }
        },
      });
    },
  });

  if (!usePcModal) {
    openOverlayView(viewName, {
      afterSync: () => setHeaderState({ title, showBack: true, suppressTransition: true }),
    });
  }
  const timer = setTimeout(() => formApi.focusPrimary(), 80);
  store.add(() => clearTimeout(timer));
}

export function openTransferFlow(opts = {}) {
  const norm = typeof opts === 'string' ? { chatKey: opts, source: 'chat' } : (opts || {});
  openPaymentFlow('transfer', norm);
}

export function openRedPacketFlow(opts = {}) {
  const norm = typeof opts === 'string' ? { chatKey: opts, source: 'chat' } : (opts || {});
  openPaymentFlow('redpacket', norm);
}

export function openTransferPage(charKey) {
  if (!charKey) return;
  openTransferFlow({ chatKey: charKey, source: 'chat' });
}

export function openRedPacketPage(chatKey) {
  if (!chatKey) return;
  openRedPacketFlow({ chatKey, source: 'chat' });
}
