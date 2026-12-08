/**
 * @file payment-pages-ui.js
 * @description 微信风底部半屏指纹验证抽屉、私聊转账全屏页与群聊发红包全屏页（接入 kit/dialog / kit/toast / shell-header）
 */

import { escHtml, DisposableStore } from '../../../shared/utils/dom.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { renderShellCreditMonoSvg } from '../../../shared/contracts/economy-icons.js';
import { getHostDoc, getHostWin, getJQ } from '../core/host-env.js';
import { uiHooks, uiState } from '../core/state.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { getFeixunGroups } from '../core/storage-config.js';
import { fxResolveAvatar, getDisplayName } from '../core/time-quote.js';
import { getCharRegions } from '../data/char-regions.js';
import { getPlayerBalance } from '../core/economy-wallet.js';
import { sendPlayerRedPacket, sendPlayerTransfer } from '../core/payment-engine.js';
import { CLOSE_X_SVG, openSheet, closeSheet } from './kit/dialog.js';
import { renderAvatarHtml, bindAvatarFallback } from './kit/avatar-media.js';
import { showToast } from './kit/toast.js';
import { setHeaderState } from './shell/shell-header.js';
import { goBack } from './shell/shell-router.js';
import { openOverlayView, syncHeaderAndViews } from './shell-layout.js';
import { WECHAT_FINGERPRINT_SVG, WECHAT_PAY_BADGE_SVG, buildWechatRedPacketSvg } from './payment-icons.js';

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

const parseDigits = (val) => String(val || '').replace(/\D+/g, '');
const formatThousandsDigits = (digits) => (digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '');

function finishPaymentOverlayToChat(expectedView, targetCharKey) {
  const viewId = expectedView === 'transfer' ? 'fx-view-transfer' : 'fx-view-redpacket';
  const st = viewStores.get(viewId);
  if (st) { st.dispose(); viewStores.delete(viewId); }
  if (uiState.activeOverlayView === expectedView && !goBack()) {
    uiState.activeOverlayView = null;
    syncHeaderAndViews();
  }
  if (uiState.activeRootTab === 'feixun' && uiState.activeSubView === 'chat' && uiState.currentChatChar === targetCharKey) {
    uiHooks.renderChatMessages(targetCharKey, true, 1, true);
  }
}

function presentPaymentView(viewName, title, focusEl, store) {
  openOverlayView(viewName, {
    afterSync: () => setHeaderState({ title, showBack: true, suppressTransition: true }),
  });
  const timer = setTimeout(() => { try { focusEl?.focus(); } catch { /* ignore */ } }, 80);
  store.add(() => clearTimeout(timer));
}

function runVerifiedPayment({ btn, title, amount, errFallback, viewName, targetKey, sendFn, syncFn }) {
  openFingerprintVerifyModal({
    title,
    amount,
    onVerified: async () => {
      if (btn) btn.disabled = true;
      try {
        const res = await sendFn();
        if (!res.ok) { showToast(res.reason || errFallback, { type: 'danger' }); return; }
        finishPaymentOverlayToChat(viewName, targetKey);
      } finally {
        syncFn();
      }
    },
  });
}

function findCaretPos(formatted, targetDigits) {
  if (targetDigits <= 0) return 0;
  for (let i = 0, seen = 0; i < formatted.length; i++) {
    if (/\d/.test(formatted[i]) && ++seen >= targetDigits) return i + 1;
  }
  return formatted.length;
}

function bindDigitsOnly(inputEl, maxLen, store, notifyValid = null, { formatThousands = false } = {}) {
  if (!inputEl || !store) return;
  store.listen(inputEl, 'keydown', (e) => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (formatThousands && typeof inputEl.selectionStart === 'number' && inputEl.selectionStart === inputEl.selectionEnd) {
      const pos = inputEl.selectionStart;
      if (e.key === 'Backspace' && pos > 0 && inputEl.value[pos - 1] === ',') inputEl.setSelectionRange(pos - 1, pos - 1);
      else if (e.key === 'Delete' && pos < inputEl.value.length && inputEl.value[pos] === ',') inputEl.setSelectionRange(pos + 1, pos + 1);
    }
    if (['Backspace', 'Delete', 'ArrowLeft', 'ArrowRight', 'Tab', 'Home', 'End', 'Enter'].includes(e.key)) return;
    if (!/^[0-9]$/.test(e.key)) e.preventDefault();
  });
  store.listen(inputEl, 'input', () => {
    const rawVal = String(inputEl.value || '');
    const caret = typeof inputEl.selectionStart === 'number' ? inputEl.selectionStart : rawVal.length;
    const digitsBeforeCaret = parseDigits(rawVal.slice(0, caret)).length;
    const cleaned = parseDigits(rawVal).slice(0, maxLen);
    const normalized = cleaned.replace(/^0+(?=\d)/, '');
    const formatted = formatThousands ? formatThousandsDigits(normalized) : normalized;
    if (rawVal !== formatted) {
      inputEl.value = formatted;
      if (typeof inputEl.setSelectionRange === 'function') {
        const targetDigits = Math.max(0, digitsBeforeCaret - Math.max(0, cleaned.length - normalized.length));
        const newPos = findCaretPos(formatted, targetDigits);
        try { inputEl.setSelectionRange(newPos, newPos); } catch { /* ignore */ }
      }
    }
    notifyValid?.();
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
  const doc = getHostDoc();
  const hw = getHostWin();
  if (!doc) return;
  const modalId = 'fx-fp-verify-modal';
  const store = new DisposableStore();
  const rafFn = hw?.requestAnimationFrame || globalThis.requestAnimationFrame || ((fn) => setTimeout(fn, 16));
  const cancelRafFn = hw?.cancelAnimationFrame || globalThis.cancelAnimationFrame || clearTimeout;
  const [HOLD_MS, CIRC] = [580, 245];
  let [rafId, verifyTimer, startTs, completed, processing, disposed] = [0, null, 0, false, false, false];

  const cancelHoldRaf = () => { if (rafId) { try { cancelRafFn(rafId); } catch { /* ignore */ } rafId = 0; } };
  const clearVerifyTimer = () => { if (verifyTimer) { clearTimeout(verifyTimer); verifyTimer = null; } };
  store.add(() => { disposed = true; cancelHoldRaf(); clearVerifyTimer(); });

  const handle = openSheet({
    id: modalId,
    extraClass: 'fx-fp-sheet',
    disposables: store,
    bodyHtml: `<div class="fx-fp-drawer">
      <button type="button" class="fx-fp-close" data-dialog-close="1" aria-label="关闭">${CLOSE_X_SVG}</button>
      <div class="fx-fp-brand"><div class="fx-fp-badge">${WECHAT_PAY_BADGE_SVG}</div><div class="fx-fp-brand-txt">飞讯支付</div></div>
      <div class="fx-fp-tip">请验证指纹</div>
      <div class="fx-fp-amount">${escHtml(title)} · <b>${escHtml(formatShellCredits(amount))} 贝币</b></div>
      <button type="button" class="fx-fp-btn" id="fx-fp-hold-btn" aria-label="长按验证指纹">
        <svg class="fx-fp-ring" viewBox="0 0 86 86" aria-hidden="true"><circle class="fx-fp-ring-bg" cx="43" cy="43" r="39"/><circle class="fx-fp-ring-fg" id="fx-fp-ring-fg" cx="43" cy="43" r="39"/></svg>
        ${WECHAT_FINGERPRINT_SVG}
      </button>
      <div class="fx-fp-sub" id="fx-fp-sub">长按指纹以确认支付</div>
    </div>`,
    onClose: () => { disposed = true; cancelHoldRaf(); clearVerifyTimer(); },
  });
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
          closeSheet(modalId);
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

export function openTransferPage(charKey) {
  if (!charKey || charKey.startsWith('group_')) return;
  const $v = ensurePaymentOverlayView('fx-view-transfer');
  const viewEl = $v?.[0];
  if (!viewEl) return;

  const store = resetPaymentViewStore('fx-view-transfer');
  const displayName = getDisplayName(charKey);
  const avatar = fxResolveAvatar(charKey) || '';
  const regions = getCharRegions(charKey);
  const avatarHtml = avatar
    ? renderAvatarHtml({ src: avatar, name: displayName, imgClass: 'fx-tx-peer-avatar', fallbackClass: 'fx-tx-peer-avatar fx-avatar-fallback' })
    : '';

  $v.html(`<div class="fx-tx-view">
    <div class="fx-tx-peer-head">
      <div><div class="fx-tx-peer-name">转账给 ${escHtml(displayName)}</div><div class="fx-tx-peer-sub">声骸终端 · ${escHtml(regions[0] || '索拉里斯')}</div></div>
      ${avatarHtml}
    </div>
    <div class="fx-tx-card">
      <div class="fx-tx-label-row"><span>转账金额</span><span class="fx-tx-bal-hint">余额 ${escHtml(formatShellCredits(getPlayerBalance()))} 贝币</span></div>
      <div class="fx-tx-amount-row"><span class="fx-tx-symbol">${renderShellCreditMonoSvg(24)}</span><input type="text" inputmode="numeric" autocomplete="off" class="fx-tx-amount-input fx-bare-input" id="fx-tx-amount" placeholder="0"></div>
      <div class="fx-tx-err" id="fx-tx-err" aria-live="polite"></div>
      <div class="fx-tx-note-row"><button type="button" class="fx-tx-note-link" id="fx-tx-note-toggle">添加转账说明</button><input type="text" maxlength="32" class="fx-tx-note-input" id="fx-tx-note-input" placeholder="如：刚才的饭钱"></div>
      <div class="fx-tx-footer"><button type="button" class="fx-tx-submit-btn" id="fx-tx-submit" disabled>转账</button></div>
    </div>
  </div>`);

  bindAvatarFallback(viewEl, { disposables: store });
  const [amtInput, errEl, noteInput, submitBtn] = ['#fx-tx-amount', '#fx-tx-err', '#fx-tx-note-input', '#fx-tx-submit']
    .map((sel) => viewEl.querySelector(sel));
  const syncValid = () => {
    const raw = parseDigits(amtInput?.value);
    const [amt, curBal] = [Math.round(Number(raw) || 0), getPlayerBalance()];
    if (errEl) errEl.textContent = raw && amt > curBal ? '超出当前可用贝币余额' : '';
    if (submitBtn) submitBtn.disabled = !(amt > 0 && amt <= curBal);
  };

  bindDigitsOnly(amtInput, 9, store, syncValid, { formatThousands: true });
  store.listen(viewEl.querySelector('#fx-tx-note-toggle'), 'click', () => {
    if (!noteInput) return;
    const nextOpen = !noteInput.classList.contains('is-open');
    noteInput.classList.toggle('is-open', nextOpen);
    if (nextOpen) try { noteInput.focus(); } catch { /* ignore */ }
  });
  store.listen(submitBtn, 'click', () => {
    const amt = Math.round(Number(parseDigits(amtInput?.value)) || 0);
    const note = String(noteInput?.value || '').trim();
    if (amt <= 0) return;
    if (amt > getPlayerBalance()) { showToast('贝币余额不足', { type: 'warning' }); return; }
    runVerifiedPayment({
      btn: submitBtn, title: `转账给 ${displayName}`, amount: amt, errFallback: '转账失败',
      viewName: 'transfer', targetKey: charKey, sendFn: () => sendPlayerTransfer(charKey, amt, note), syncFn: syncValid,
    });
  });

  presentPaymentView('transfer', '转账', amtInput, store);
}

export function openRedPacketPage(groupId) {
  if (!groupId || !groupId.startsWith('group_')) return;
  const $v = ensurePaymentOverlayView('fx-view-redpacket');
  const viewEl = $v?.[0];
  const group = getFeixunGroups()?.[groupId];
  if (!viewEl || !group) return;

  const store = resetPaymentViewStore('fx-view-redpacket');
  const memberCount = Math.max(1, (group.members || []).length);

  $v.html(`<div class="fx-rp-view"><div class="fx-rp-body">
    <div class="fx-rp-mode-static">拼手气红包</div>
    <div class="fx-rp-row-card" id="fx-rp-row-count">
      <span class="fx-rp-row-svg">${buildWechatRedPacketSvg(19, 22)}</span><span>红包个数</span>
      <input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" class="fx-rp-row-input fx-bare-input" id="fx-rp-count" placeholder="填写个数" value="${Math.min(3, Math.max(1, memberCount - 1))}"><span>个</span>
    </div>
    <div class="fx-rp-sub-hint"><span>本群共 ${memberCount} 人</span><span>余额 ${escHtml(formatShellCredits(getPlayerBalance()))} 贝币</span></div>
    <div class="fx-rp-row-card" id="fx-rp-row-total">
      <span class="fx-rp-row-ico" id="fx-rp-mode-badge">拼</span><span id="fx-rp-amt-label">总金额</span>
      <input type="text" inputmode="numeric" autocomplete="off" class="fx-rp-row-input fx-bare-input" id="fx-rp-total" placeholder="0"><span>贝币</span>
    </div>
    <div class="fx-rp-row-card"><input type="text" maxlength="28" class="fx-rp-row-input fx-bare-input is-left" id="fx-rp-note" placeholder="恭喜发财，大吉大利"></div>
    <div class="fx-rp-err" id="fx-rp-err" aria-live="polite"></div>
    <div class="fx-rp-big-total"><span class="fx-rp-big-sym">${renderShellCreditMonoSvg(24)}</span><span id="fx-rp-big-num">0</span><span class="fx-rp-big-unit">贝币</span></div>
    <button type="button" class="fx-rp-send-btn" id="fx-rp-send-btn" disabled>塞钱进红包</button>
  </div></div>`);

  const [cntInput, totInput, noteInput, errEl, bigNumEl, sendBtn] = [
    '#fx-rp-count', '#fx-rp-total', '#fx-rp-note', '#fx-rp-err', '#fx-rp-big-num', '#fx-rp-send-btn',
  ].map((sel) => viewEl.querySelector(sel));
  const calcTotal = () => Math.max(0, Math.round(Number(parseDigits(totInput?.value)) || 0));

  const syncRp = () => {
    const [rawCnt, rawTot] = [parseDigits(cntInput?.value), parseDigits(totInput?.value)];
    const [cnt, tot, curBal] = [Math.max(0, Math.round(Number(rawCnt) || 0)), calcTotal(), getPlayerBalance()];
    let errTxt = '';
    if (rawCnt && cnt < 1) errTxt = '红包个数不能少于 1 个';
    else if (rawCnt && cnt > memberCount) errTxt = `红包个数不能超过本群人数 (${memberCount} 人)`;
    else if (rawTot && cnt >= 1 && tot < cnt) errTxt = '单个红包金额不能低于 1 贝币';
    else if (rawTot && tot > curBal) errTxt = '超出当前可用贝币余额';
    if (errEl) errEl.textContent = errTxt;
    if (bigNumEl) bigNumEl.textContent = formatShellCredits(tot);
    if (sendBtn) sendBtn.disabled = !(cnt >= 1 && cnt <= memberCount && tot >= cnt && tot <= curBal);
  };

  [[cntInput, '#fx-rp-row-count'], [totInput, '#fx-rp-row-total']].forEach(([inputEl, rowId]) => {
    const rowEl = viewEl.querySelector(rowId);
    if (!inputEl || !rowEl) return;
    store.listen(inputEl, 'focus', () => rowEl.classList.add('is-focus'));
    store.listen(inputEl, 'blur', () => rowEl.classList.remove('is-focus'));
  });
  bindDigitsOnly(cntInput, 4, store, syncRp);
  bindDigitsOnly(totInput, 9, store, syncRp, { formatThousands: true });

  store.listen(sendBtn, 'click', () => {
    const [cnt, tot] = [Math.round(Number(parseDigits(cntInput?.value)) || 0), calcTotal()];
    const note = String(noteInput?.value || '').trim() || '恭喜发财，大吉大利';
    if (cnt < 1 || cnt > memberCount || tot < cnt) { showToast('请填写合理的红包个数与金额', { type: 'warning' }); return; }
    if (tot > getPlayerBalance()) { showToast('贝币余额不足', { type: 'warning' }); return; }
    runVerifiedPayment({
      btn: sendBtn, title: `群聊红包 · ${group.name}`, amount: tot, errFallback: '发送失败',
      viewName: 'redpacket', targetKey: groupId, sendFn: () => sendPlayerRedPacket(groupId, { total: tot, count: cnt, mode: 'lucky', note }), syncFn: syncRp,
    });
  });

  syncRp();
  presentPaymentView('redpacket', '发红包', totInput, store);
}
