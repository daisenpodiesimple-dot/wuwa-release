/**
 * @file payment-form-core.js
 * @description 共享转账与发红包表单核心（PC 紧凑弹窗 / 移动端全屏页共用，支持钱包直发选会话、群聊定向选人、私聊/群聊红包与 50,000 上限实时校验）
 */

import { escHtml, DisposableStore } from '../../../shared/utils/dom.js';
import { MAX_REDPACKET_AMOUNT, formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { renderShellCreditMonoSvg } from '../../../shared/contracts/economy-icons.js';
import { getDefaultAvatarBase64 } from '../data/feixun-db.js';
import { getCharRegions } from '../data/char-regions.js';
import { getPlayerName } from '../core/host-env.js';
import { getFeixunGroups } from '../core/storage-config.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-system.js';
import { getCurrentPlotWeight, fxResolveAvatar, getDisplayName } from '../core/time-quote.js';
import { isCharUnavailableToday } from '../core/availability-store.js';
import { getUnlockedMomentFriends } from '../core/moments-planner.js';
import { getPlayerBalance } from '../core/economy-wallet.js';
import { renderAvatarHtml, bindAvatarFallback } from './kit/avatar-media.js';
import { renderCharPicker, bindCharPickerSearch, renderEmptyState } from './kit/list-widgets.js';
import { showToast } from './kit/toast.js';
import { buildWechatRedPacketSvg } from './payment-icons.js';

export const parseDigits = (val) => String(val || '').replace(/\D+/g, '');
export const formatThousandsDigits = (digits) => (digits ? digits.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : '');

function findCaretPos(formatted, targetDigits) {
  if (targetDigits <= 0) return 0;
  for (let i = 0, seen = 0; i < formatted.length; i++) if (/\d/.test(formatted[i]) && ++seen >= targetDigits) return i + 1;
  return formatted.length;
}

export function bindDigitsOnly(inputEl, maxLen, store, notifyValid = null, { formatThousands = false } = {}) {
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
        const newPos = findCaretPos(formatted, Math.max(0, digitsBeforeCaret - Math.max(0, cleaned.length - normalized.length)));
        try { inputEl.setSelectionRange(newPos, newPos); } catch { /* ignore */ }
      }
    }
    notifyValid?.();
  });
}

function buildWalletTargetCatalog() {
  const pw = getCurrentPlotWeight();
  const groupItems = Object.entries(getFeixunGroups() || {})
    .filter(([, g]) => g && Array.isArray(g.members) && g.members.length > 0)
    .map(([gk, g]) => ({ key: gk, name: g.name || '群聊', avatar: g.avatar || getDefaultAvatarBase64(), subText: `${g.members.length} 人`, searchText: `${g.name || ''} 群聊` }));
  const dmItems = getUnlockedMomentFriends().map((k) => {
    const rawAv = fxResolveAvatar(k) || '';
    const regs = getCharRegions(k, pw);
    return { key: k, name: getDisplayName(k), avatar: rawAv ? fxResolveEmojiRenderSrc(rawAv) : '', subText: regs.slice(0, 2).join(' · ') || '好友', searchText: `${k} ${regs.join(' ')}` };
  });
  return { dmItems, groupItems };
}

function getGroupTransferMembers(groupId) {
  const userName = getPlayerName();
  return (getFeixunGroups()?.[groupId]?.members || [])
    .filter((m) => m && m !== userName && m !== '__USER__')
    .map((m) => {
      const rawAv = fxResolveAvatar(m) || '';
      return { key: m, name: getDisplayName(m), avatar: rawAv ? fxResolveEmojiRenderSrc(rawAv) : '', unavailable: isCharUnavailableToday(m) };
    });
}

function resolveChatDisplayMeta(chatKey) {
  if (!chatKey) return null;
  if (String(chatKey).startsWith('group_')) {
    const g = getFeixunGroups()?.[chatKey];
    if (!g) return null;
    return { key: chatKey, isGroup: true, name: g.name || '群聊', sub: `群聊 · ${(g.members || []).length} 人`, avatar: g.avatar || getDefaultAvatarBase64(), memberCount: Math.max(1, (g.members || []).length) };
  }
  const rawAv = fxResolveAvatar(chatKey) || '';
  return { key: chatKey, isGroup: false, name: getDisplayName(chatKey), sub: getCharRegions(chatKey)[0] || '索拉里斯', avatar: rawAv ? fxResolveEmojiRenderSrc(rawAv) : '', memberCount: 1 };
}

function buildTargetPickerHtml({ catalog, tab, selectedMeta, expanded }) {
  if (!catalog.dmItems.length && !catalog.groupItems.length) {
    return `<div class="fx-pay-target-box">${renderEmptyState({ desc: '当前暂无可发送的已解锁好友或群聊', compact: true })}</div>`;
  }
  if (selectedMeta && !expanded) {
    const avHtml = renderAvatarHtml({ src: selectedMeta.avatar, name: selectedMeta.name, size: 32, shape: 'circle', imgClass: 'fx-pay-picked-av', fallbackClass: 'fx-pay-picked-av fx-avatar-fallback' });
    return `<div class="fx-pay-picked-pill">${avHtml}<div class="fx-pay-picked-meta"><div class="fx-pay-picked-name">${escHtml(selectedMeta.name)}<span class="fx-pay-picked-tag">${selectedMeta.isGroup ? '群聊' : '私聊'}</span></div><div class="fx-pay-picked-sub">${escHtml(selectedMeta.sub)}</div></div><button type="button" class="fx-pay-picked-chg" data-action="pay-target-change">更换</button></div>`;
  }
  const items = tab === 'group' ? catalog.groupItems : catalog.dmItems;
  const emptyText = tab === 'group' ? '暂无匹配的群聊' : '暂无匹配的已解锁好友';
  return `<div class="fx-pay-target-box">
    <div class="fx-pay-target-top">
      <span class="fx-pay-target-lbl">发送至</span>
      <div class="fx-pay-seg" role="tablist" aria-label="发送对象类型">
        <button type="button" class="fx-pay-seg-btn${tab === 'dm' ? ' is-active' : ''}" data-action="pay-target-tab" data-tab="dm" aria-selected="${tab === 'dm'}">私聊 (${catalog.dmItems.length})</button>
        <button type="button" class="fx-pay-seg-btn${tab === 'group' ? ' is-active' : ''}" data-action="pay-target-tab" data-tab="group" aria-selected="${tab === 'group'}">群聊 (${catalog.groupItems.length})</button>
      </div>
    </div>
    <div class="fx-pay-target-picker">${renderCharPicker({ items, mode: 'single', selected: selectedMeta ? [selectedMeta.key] : [], itemAction: 'pay-pick-chat', searchPlaceholder: tab === 'group' ? '搜索群聊...' : '搜索好友...', emptyText })}</div>
  </div>`;
}

function buildMemberChipsHtml(members, selectedKey) {
  if (!members.length) return '<div class="fx-pay-members-box"><div class="fx-pay-members-lbl">选择收款成员</div><div class="fx-pay-members-empty">群内暂无可收款成员</div></div>';
  const chips = members.map((m) => {
    const sel = m.key === selectedKey;
    const avHtml = renderAvatarHtml({ src: m.avatar, name: m.name, size: 22, shape: 'circle', imgClass: 'fx-pay-chip-av', fallbackClass: 'fx-pay-chip-av fx-avatar-fallback' });
    return `<button type="button" class="fx-pay-member-chip${sel ? ' is-selected' : ''}${m.unavailable ? ' is-unavail' : ''}" data-action="pay-pick-member" data-member-key="${escHtml(m.key)}" aria-pressed="${sel}">${avHtml}<span class="fx-pay-chip-name">${escHtml(m.name)}</span>${m.unavailable ? '<span class="fx-pay-member-unavail">暂不可联络</span>' : ''}</button>`;
  }).join('');
  return `<div class="fx-pay-members-box"><div class="fx-pay-members-lbl">选择收款成员</div><div class="fx-pay-members-grid">${chips}</div></div>`;
}

/** 挂载共享转账 / 发红包表单，兼容 PC 紧凑弹窗与移动端全屏页 */
export function mountPaymentForm({ kind, chatKey = '', source = 'chat', hostEl, store, isModal = false, onSubmit }) {
  if (!hostEl || !store) return { focusPrimary: () => {}, syncValid: () => {} };
  const isRp = kind === 'redpacket';
  const isWallet = source === 'wallet' || !chatKey;
  const catalog = isWallet ? buildWalletTargetCatalog() : null;

  let selectedChatKey = String(chatKey || '').trim();
  let pickerTab = catalog && !catalog.dmItems.length && catalog.groupItems.length ? 'group' : 'dm';
  let pickerExpanded = isWallet && !selectedChatKey;
  let [selectedMemberKey, draftAmount, draftCount, draftNote, noteOpen] = ['', '', '', '', false];
  let subStore = null;
  let activeSyncFn = () => {};

  const disposeSub = () => { if (subStore) { subStore.dispose(); subStore = null; } };
  store.add(disposeSub);

  const render = () => {
    disposeSub();
    subStore = new DisposableStore();
    const meta = resolveChatDisplayMeta(selectedChatKey);
    const isGroup = Boolean(meta?.isGroup);
    const curBal = getPlayerBalance();
    const members = !isRp && isGroup ? getGroupTransferMembers(selectedChatKey) : [];
    if (members.length === 1) selectedMemberKey = members[0].key;
    else if (selectedMemberKey && !members.some((m) => m.key === selectedMemberKey)) selectedMemberKey = '';

    const targetHtml = isWallet ? buildTargetPickerHtml({ catalog, tab: pickerTab, selectedMeta: meta, expanded: pickerExpanded }) : '';
    if (!isRp) {
      const peerHeadHtml = !isWallet && meta
        ? `<div class="fx-tx-peer-head"><div><div class="fx-tx-peer-name">${escHtml(isGroup ? `群聊转账 · ${meta.name}` : `转账给 ${meta.name}`)}</div><div class="fx-tx-peer-sub">${escHtml(meta.sub)}</div></div>${renderAvatarHtml({ src: meta.avatar, name: meta.name, size: 46, shape: 'circle', imgClass: 'fx-tx-peer-avatar', fallbackClass: 'fx-tx-peer-avatar fx-avatar-fallback' })}</div>`
        : '';
      hostEl.innerHTML = `<div class="fx-tx-view${isModal ? ' is-modal' : ''}">
        ${targetHtml}${peerHeadHtml}${isGroup ? buildMemberChipsHtml(members, selectedMemberKey) : ''}
        <div class="fx-tx-card">
          <div class="fx-tx-label-row"><span>转账金额</span><span class="fx-tx-bal-hint" id="fx-tx-bal-hint">余额 ${escHtml(formatShellCredits(curBal))} 贝币</span></div>
          <div class="fx-tx-amount-row"><span class="fx-tx-symbol">${renderShellCreditMonoSvg(24)}</span><input type="text" inputmode="numeric" autocomplete="off" class="fx-tx-amount-input fx-bare-input" id="fx-tx-amount" placeholder="0" value="${escHtml(draftAmount)}"></div>
          <div class="fx-tx-err" id="fx-tx-err" aria-live="polite"></div>
          <div class="fx-tx-note-row"><button type="button" class="fx-tx-note-link" id="fx-tx-note-toggle">添加转账说明</button><input type="text" maxlength="32" class="fx-tx-note-input${noteOpen ? ' is-open' : ''}" id="fx-tx-note-input" placeholder="如：刚才的饭钱" value="${escHtml(draftNote)}"></div>
          <div class="fx-tx-footer"><button type="button" class="fx-tx-submit-btn" id="fx-tx-submit" disabled>转账</button></div>
        </div>
      </div>`;
    } else {
      const memberCount = isGroup ? meta.memberCount : 1;
      const curCntVal = isGroup ? (draftCount || String(Math.min(3, Math.max(1, memberCount - 1)))) : '1';
      const countRowHtml = isGroup
        ? `<div class="fx-rp-row-card" id="fx-rp-row-count"><span class="fx-rp-row-svg">${buildWechatRedPacketSvg(19, 22)}</span><span>红包个数</span><input type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" class="fx-rp-row-input fx-bare-input" id="fx-rp-count" placeholder="填写个数" value="${escHtml(curCntVal)}"><span>个</span></div>`
        : '';
      const maxStr = formatShellCredits(MAX_REDPACKET_AMOUNT);
      const subLeft = isGroup ? `本群共 ${memberCount} 人 · 上限 ${maxStr} 贝币` : `上限 ${maxStr} 贝币`;
      hostEl.innerHTML = `<div class="fx-rp-view${isModal ? ' is-modal' : ''}"><div class="fx-rp-body">
        ${targetHtml}<div class="fx-rp-mode-static">${!meta ? '发红包' : isGroup ? '拼手气红包' : '私聊红包'}</div>${countRowHtml}
        <div class="fx-rp-sub-hint"><span>${escHtml(subLeft)}</span><span id="fx-rp-bal-hint">余额 ${escHtml(formatShellCredits(curBal))} 贝币</span></div>
        <div class="fx-rp-row-card" id="fx-rp-row-total">${isGroup ? '<span class="fx-rp-row-ico" id="fx-rp-mode-badge">拼</span>' : `<span class="fx-rp-row-svg">${buildWechatRedPacketSvg(19, 22)}</span>`}<span id="fx-rp-amt-label">${isGroup ? '总金额' : '金额'}</span><input type="text" inputmode="numeric" autocomplete="off" class="fx-rp-row-input fx-bare-input" id="fx-rp-total" placeholder="0" value="${escHtml(draftAmount)}"><span>贝币</span></div>
        <div class="fx-rp-row-card"><input type="text" maxlength="28" class="fx-rp-row-input fx-bare-input is-left" id="fx-rp-note" placeholder="恭喜发财，大吉大利" value="${escHtml(draftNote)}"></div>
        <div class="fx-rp-err" id="fx-rp-err" aria-live="polite"></div>
        <div class="fx-rp-big-total"><span class="fx-rp-big-sym">${renderShellCreditMonoSvg(24)}</span><span id="fx-rp-big-num">0</span><span class="fx-rp-big-unit">贝币</span></div>
        <button type="button" class="fx-rp-send-btn" id="fx-rp-send-btn" disabled>塞钱进红包</button>
      </div></div>`;
    }

    bindAvatarFallback(hostEl, { disposables: subStore });
    if (isWallet && pickerExpanded) bindCharPickerSearch({ rootEl: hostEl, emptyText: pickerTab === 'group' ? '暂无匹配的群聊' : '暂无匹配的已解锁好友', disposables: subStore });

    subStore.delegateActions(hostEl, 'click', {
      'pay-target-tab': (_ev, btn) => {
        const nextTab = btn.getAttribute('data-tab') === 'group' ? 'group' : 'dm';
        if (nextTab !== pickerTab) { pickerTab = nextTab; render(); }
      },
      'pay-target-change': () => { pickerExpanded = true; render(); },
      'pay-pick-chat': (_ev, btn) => {
        const key = String(btn.getAttribute('data-char-key') || '').trim();
        if (!key) return;
        selectedChatKey = key; selectedMemberKey = ''; draftCount = ''; pickerExpanded = false; render();
      },
      'pay-pick-member': (_ev, btn) => {
        const mKey = String(btn.getAttribute('data-member-key') || '').trim();
        if (!mKey) return;
        selectedMemberKey = mKey;
        hostEl.querySelectorAll('.fx-pay-member-chip').forEach((el) => {
          const on = el.getAttribute('data-member-key') === mKey;
          el.classList.toggle('is-selected', on); el.setAttribute('aria-pressed', String(on));
        });
        activeSyncFn();
      },
    });
    if (!isRp) bindTransferLogic(meta, members);
    else bindRedPacketLogic(meta);
  };

  function bindTransferLogic(meta, members) {
    const [amtInput, errEl, noteInput, submitBtn, balEl] = ['#fx-tx-amount', '#fx-tx-err', '#fx-tx-note-input', '#fx-tx-submit', '#fx-tx-bal-hint'].map((s) => hostEl.querySelector(s));
    const isGroup = Boolean(meta?.isGroup);
    const syncValid = () => {
      draftAmount = amtInput?.value || '';
      const raw = parseDigits(draftAmount);
      const [amt, curBal] = [Math.round(Number(raw) || 0), getPlayerBalance()];
      if (balEl) balEl.textContent = `余额 ${formatShellCredits(curBal)} 贝币`;
      let err = '';
      if (!meta) err = '请先选择发送对象';
      else if (isGroup && !members.length) err = '群内暂无可收款成员';
      else if (isGroup && !selectedMemberKey) err = raw ? '请选择收款成员' : '';
      else if (raw && amt > curBal) err = '超出当前可用贝币余额';
      if (errEl) errEl.textContent = err;
      if (submitBtn) submitBtn.disabled = !(meta && (!isGroup || selectedMemberKey) && amt > 0 && amt <= curBal);
    };
    activeSyncFn = syncValid;
    bindDigitsOnly(amtInput, 9, subStore, syncValid, { formatThousands: true });
    if (noteInput) subStore.listen(noteInput, 'input', () => { draftNote = noteInput.value || ''; });
    subStore.listen(hostEl.querySelector('#fx-tx-note-toggle'), 'click', () => {
      if (!noteInput) return;
      noteOpen = !noteInput.classList.contains('is-open');
      noteInput.classList.toggle('is-open', noteOpen);
      if (noteOpen) try { noteInput.focus(); } catch { /* ignore */ }
    });
    subStore.listen(submitBtn, 'click', () => {
      const [amt, note] = [Math.round(Number(parseDigits(amtInput?.value)) || 0), String(noteInput?.value || '').trim()];
      if (!meta) { showToast('请先选择发送对象', { type: 'warning' }); return; }
      if (isGroup && !selectedMemberKey) { showToast('请选择收款成员', { type: 'warning' }); return; }
      if (amt <= 0) return;
      if (amt > getPlayerBalance()) { syncValid(); showToast('贝币余额不足', { type: 'warning' }); return; }
      const targetName = isGroup ? getDisplayName(selectedMemberKey) : meta.name;
      onSubmit?.({ kind: 'transfer', chatKey: meta.key, targetKey: isGroup ? selectedMemberKey : '', amount: amt, note, btn: submitBtn, syncFn: syncValid, verifyTitle: isGroup ? `群聊转账给 ${targetName}` : `转账给 ${targetName}` });
    });
    syncValid();
  }

  function bindRedPacketLogic(meta) {
    const [cntInput, totInput, noteInput, errEl, bigNumEl, sendBtn, balEl] = ['#fx-rp-count', '#fx-rp-total', '#fx-rp-note', '#fx-rp-err', '#fx-rp-big-num', '#fx-rp-send-btn', '#fx-rp-bal-hint'].map((s) => hostEl.querySelector(s));
    const isGroup = Boolean(meta?.isGroup);
    const memberCount = isGroup ? meta.memberCount : 1;
    const syncRp = () => {
      draftAmount = totInput?.value || '';
      if (cntInput) draftCount = cntInput.value || '';
      const [rawCnt, rawTot] = [isGroup ? parseDigits(cntInput?.value) : '1', parseDigits(draftAmount)];
      const [cnt, tot, curBal] = [isGroup ? Math.max(0, Math.round(Number(rawCnt) || 0)) : 1, Math.max(0, Math.round(Number(rawTot) || 0)), getPlayerBalance()];
      if (balEl) balEl.textContent = `余额 ${formatShellCredits(curBal)} 贝币`;
      let errTxt = '';
      if (!meta) errTxt = '请先选择发送对象';
      else if (isGroup && rawCnt && cnt < 1) errTxt = '红包个数不能少于 1 个';
      else if (isGroup && rawCnt && cnt > memberCount) errTxt = `红包个数不能超过本群人数 (${memberCount} 人)`;
      else if (rawTot && tot > MAX_REDPACKET_AMOUNT) errTxt = `单次红包金额最高为 ${formatShellCredits(MAX_REDPACKET_AMOUNT)} 贝币`;
      else if (rawTot && cnt >= 1 && tot < cnt) errTxt = '单个红包金额不能低于 1 贝币';
      else if (rawTot && tot > curBal) errTxt = '超出当前可用贝币余额';
      if (errEl) errEl.textContent = errTxt;
      if (bigNumEl) bigNumEl.textContent = formatShellCredits(tot);
      if (sendBtn) sendBtn.disabled = !(meta && cnt >= 1 && cnt <= memberCount && tot >= cnt && tot <= MAX_REDPACKET_AMOUNT && tot <= curBal);
    };
    activeSyncFn = syncRp;
    [[cntInput, '#fx-rp-row-count'], [totInput, '#fx-rp-row-total']].forEach(([inputEl, rowId]) => {
      const rowEl = hostEl.querySelector(rowId);
      if (!inputEl || !rowEl) return;
      subStore.listen(inputEl, 'focus', () => rowEl.classList.add('is-focus'));
      subStore.listen(inputEl, 'blur', () => rowEl.classList.remove('is-focus'));
    });
    if (cntInput) bindDigitsOnly(cntInput, 4, subStore, syncRp);
    bindDigitsOnly(totInput, 7, subStore, syncRp, { formatThousands: true });
    if (noteInput) subStore.listen(noteInput, 'input', () => { draftNote = noteInput.value || ''; });
    subStore.listen(sendBtn, 'click', () => {
      const [cnt, tot] = [isGroup ? Math.round(Number(parseDigits(cntInput?.value)) || 0) : 1, Math.round(Number(parseDigits(totInput?.value)) || 0)];
      const note = String(noteInput?.value || '').trim() || '恭喜发财，大吉大利';
      if (!meta) { showToast('请先选择发送对象', { type: 'warning' }); return; }
      if (tot > MAX_REDPACKET_AMOUNT) { syncRp(); showToast(`单次红包金额最高为 ${formatShellCredits(MAX_REDPACKET_AMOUNT)} 贝币`, { type: 'warning' }); return; }
      if (cnt < 1 || cnt > memberCount || tot < cnt) { showToast('请填写合理的红包个数与金额', { type: 'warning' }); return; }
      if (tot > getPlayerBalance()) { syncRp(); showToast('贝币余额不足', { type: 'warning' }); return; }
      onSubmit?.({ kind: 'redpacket', chatKey: meta.key, amount: tot, count: cnt, note, btn: sendBtn, syncFn: syncRp, verifyTitle: isGroup ? `群聊红包 · ${meta.name}` : `红包给 ${meta.name}` });
    });
    syncRp();
  }

  render();
  return {
    syncValid: () => activeSyncFn(),
    focusPrimary: () => { if (!pickerExpanded) try { hostEl.querySelector(isRp ? '#fx-rp-total' : '#fx-tx-amount')?.focus(); } catch { /* ignore */ } },
  };
}
