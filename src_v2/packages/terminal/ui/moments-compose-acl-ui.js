/**
 * @file moments-compose-acl-ui.js
 * @description 好友动态发布可见范围（公开 / 部分可见 / 不给谁看）与「提醒谁看」选择器弹窗
 */

import { DisposableStore, asElement, escHtml } from '../../../shared/utils/dom.js';
import { FEIXUN_DB } from '../data/feixun-db.js';
import { getCharRegions } from '../data/char-regions.js';
import { getJQ } from '../core/host-env.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { fxResolveEmojiRenderSrc } from '../core/emoji-system.js';
import { getCurrentPlotWeight } from '../core/time-quote.js';
import { getUnlockedMomentFriends, resolveMomentActorName } from '../core/moments-planner.js';
import { openModal, closeModal } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { renderCharPicker, bindCharPickerSearch } from './kit/list-widgets.js';
import { bindAvatarFallback } from './kit/avatar-media.js';

const MAX_REMIND_COUNT = 3;
let visibilityMode = 'all';
const selectedKeys = new Set();
let remindKeys = [];

export function resetComposeAclState() {
  visibilityMode = 'all';
  selectedKeys.clear();
  remindKeys = [];
}

export function ensureComposeAclResetRegistered() {
  registerRuntimeResettable('terminal:moments-compose-acl', resetComposeAclState);
}

export function resolveComposeAudienceAndReminds(unlockedFriends = null) {
  const friends = Array.isArray(unlockedFriends) ? unlockedFriends : getUnlockedMomentFriends();
  let audience = friends.slice();
  if (visibilityMode === 'include') {
    audience = friends.filter((k) => selectedKeys.has(k));
  } else if (visibilityMode === 'exclude') {
    audience = friends.filter((k) => !selectedKeys.has(k));
  }
  const customAcl = visibilityMode !== 'all' && audience.length < friends.length;
  const validReminds = remindKeys.filter((k) => audience.includes(k)).slice(0, MAX_REMIND_COUNT);
  return { visibilityMode, customAcl, friends, audience, remindFriends: validReminds };
}

export function syncComposeAclUI(unlockedFriends = null) {
  const p$ = getJQ();
  if (!p$) return;
  const { friends, audience, remindFriends } = resolveComposeAudienceAndReminds(unlockedFriends);
  remindKeys = remindFriends;

  let aclLabel = friends.length > 0 ? `公开 · ${friends.length} 位好友` : '暂无已解锁好友';
  if (friends.length > 0 && visibilityMode === 'include') {
    aclLabel = `部分可见 · ${audience.length} 位`;
  } else if (friends.length > 0 && visibilityMode === 'exclude') {
    const blocked = Math.max(0, friends.length - audience.length);
    aclLabel = blocked > 0 ? `已排除 ${blocked} 位 · ${audience.length} 位可见` : `公开 · ${friends.length} 位好友`;
  }
  p$('#fx-mom-aud-summary').text(aclLabel);
  p$('#fx-mom-aud-toggle').toggleClass('is-active', visibilityMode !== 'all');
  p$('#fx-mom-aud-list').text(
    audience.length > 0
      ? audience.map(resolveMomentActorName).join('、')
      : friends.length > 0
        ? '当前未保留任何可见好友，请调整可见范围。'
        : '解锁好友后，发布动态时大家就能看到。'
  );

  const remindLabel = remindFriends.length > 0
    ? `提醒：${remindFriends.map(resolveMomentActorName).join('、')}`
    : '提醒谁看';
  p$('#fx-mom-remind-summary').text(remindLabel);
  p$('#fx-mom-remind-btn').toggleClass('is-active', remindFriends.length > 0);
}

function buildPickerItems(keys) {
  const pw = getCurrentPlotWeight();
  return keys.map((k) => {
    const rawAv = FEIXUN_DB.characters?.[k]?.avatar || '';
    const regs = getCharRegions(k, pw);
    return {
      key: k,
      name: resolveMomentActorName(k),
      avatar: rawAv ? fxResolveEmojiRenderSrc(rawAv) : '',
      subText: regs.slice(0, 2).join(' · ') || '索拉里斯',
      searchText: `${k} ${regs.join(' ')}`,
    };
  });
}

export function openComposeAclModal(parentDisposables = null) {
  const friends = getUnlockedMomentFriends();
  if (!friends.length) { showToast('当前暂无已解锁好友', { type: 'info' }); return; }
  let draftMode = visibilityMode;
  const draftSet = new Set(selectedKeys);
  const modalId = 'fx-mom-acl-modal';
  const modalStore = new DisposableStore();
  if (parentDisposables?.add) parentDisposables.add(() => modalStore.dispose());

  const renderModeHint = (m) => (
    m === 'all' ? `当前已解锁的 ${friends.length} 位好友均可看到这条动态`
      : m === 'include' ? '仅勾选的好友可看到这条动态并参与互动' : '勾选的好友将不会看到这条动态'
  );

  const bodyHtml =
    `<div class="fx-set-sec">` +
      `<div class="fx-mom-acl-tabs" id="fx-mom-acl-tabs">` +
        `<button type="button" class="fx-mom-acl-tab${draftMode === 'all' ? ' is-on' : ''}" data-acl-mode="all">公开</button>` +
        `<button type="button" class="fx-mom-acl-tab${draftMode === 'include' ? ' is-on' : ''}" data-acl-mode="include">部分可见</button>` +
        `<button type="button" class="fx-mom-acl-tab${draftMode === 'exclude' ? ' is-on' : ''}" data-acl-mode="exclude">不给谁看</button>` +
      `</div>` +
      `<div class="fx-set-cap" id="fx-mom-acl-hint">${escHtml(renderModeHint(draftMode))}</div>` +
      `<div class="fx-set-card fx-mom-acl-picker-wrap"${draftMode === 'all' ? ' style="display:none;"' : ''} id="fx-mom-acl-picker-wrap">` +
        renderCharPicker({
          items: buildPickerItems(friends), mode: 'multi', selected: Array.from(draftSet),
          searchId: 'fx-mom-acl-search', clearId: 'fx-mom-acl-clear', listId: 'fx-mom-acl-list',
          searchPlaceholder: '搜索好友姓名或地区...', emptyText: '没有匹配的好友',
        }) +
      `</div>` +
    `</div>`;

  const modal = openModal({
    id: modalId, title: '谁可以看', bodyHtml,
    footerHtml: '<button type="button" class="fx-set-done" id="fx-mom-acl-confirm">完成</button>',
    disposables: modalStore,
  });
  if (!modal?.el) { modalStore.dispose(); return; }

  bindAvatarFallback(modal.el, { disposables: modalStore });
  bindCharPickerSearch({ rootEl: modal.el, emptyText: '没有匹配的好友', disposables: modalStore });

  modalStore.listen(modal.el, 'change', (ev) => {
    const cb = asElement(ev.target)?.closest?.('input[type="checkbox"]');
    if (!cb) return;
    if (cb.checked) draftSet.add(cb.value); else draftSet.delete(cb.value);
  });

  modalStore.listen(modal.el, 'click', (ev) => {
    const tabBtn = asElement(ev.target)?.closest?.('[data-acl-mode]');
    if (tabBtn) {
      draftMode = tabBtn.getAttribute('data-acl-mode') || 'all';
      modal.el.querySelectorAll('[data-acl-mode]').forEach((b) => b.classList.toggle('is-on', b === tabBtn));
      const hintEl = modal.el.querySelector('#fx-mom-acl-hint');
      if (hintEl) hintEl.textContent = renderModeHint(draftMode);
      const wrapEl = modal.el.querySelector('#fx-mom-acl-picker-wrap');
      if (wrapEl?.style) wrapEl.style.display = draftMode === 'all' ? 'none' : '';
      return;
    }
    if (asElement(ev.target)?.closest?.('#fx-mom-acl-confirm')) {
      const nextAud = draftMode === 'all' ? friends : draftMode === 'include' ? friends.filter((k) => draftSet.has(k)) : friends.filter((k) => !draftSet.has(k));
      if (draftMode !== 'all' && nextAud.length === 0) { showToast('请至少保留 1 位可见好友', { type: 'warning' }); return; }
      visibilityMode = draftMode;
      selectedKeys.clear();
      if (draftMode !== 'all') draftSet.forEach((k) => selectedKeys.add(k));
      syncComposeAclUI(friends);
      closeModal(modalId, { remove: true });
    }
  });
}

export function setComposeAclState({ mode = 'all', keys = [], reminds = [] } = {}) {
  visibilityMode = ['all', 'include', 'exclude'].includes(mode) ? mode : 'all';
  selectedKeys.clear();
  (Array.isArray(keys) ? keys : []).forEach((k) => { if (k) selectedKeys.add(k); });
  remindKeys = (Array.isArray(reminds) ? reminds : []).filter(Boolean).slice(0, MAX_REMIND_COUNT);
}

export function openComposeRemindModal(parentDisposables = null) {
  const { audience } = resolveComposeAudienceAndReminds();
  if (!audience.length) { showToast('当前可见范围内没有可提醒的好友', { type: 'info' }); return; }
  const draftRemind = remindKeys.filter((k) => audience.includes(k)).slice(0, MAX_REMIND_COUNT);
  const modalId = 'fx-mom-remind-modal';
  const modalStore = new DisposableStore();
  if (parentDisposables?.add) parentDisposables.add(() => modalStore.dispose());

  const bodyHtml =
    `<div class="fx-set-sec">` +
      `<div class="fx-set-cap" style="margin-top:0;">最多可选择 ${MAX_REMIND_COUNT} 位可见好友，发布后优先收到动态提醒</div>` +
      `<div class="fx-set-card fx-mom-acl-picker-wrap">` +
        renderCharPicker({
          items: buildPickerItems(audience), mode: 'multi', selected: draftRemind,
          searchId: 'fx-mom-rem-search', clearId: 'fx-mom-rem-clear', listId: 'fx-mom-rem-list',
          searchPlaceholder: '搜索可见好友...', emptyText: '没有匹配的好友',
        }) +
      `</div>` +
    `</div>`;

  const modal = openModal({
    id: modalId, title: '提醒谁看', bodyHtml,
    footerHtml: '<button type="button" class="fx-set-done" id="fx-mom-remind-confirm">完成</button>',
    disposables: modalStore,
  });
  if (!modal?.el) { modalStore.dispose(); return; }

  bindAvatarFallback(modal.el, { disposables: modalStore });
  bindCharPickerSearch({ rootEl: modal.el, emptyText: '没有匹配的好友', disposables: modalStore });

  modalStore.listen(modal.el, 'change', (ev) => {
    const cb = asElement(ev.target)?.closest?.('input[type="checkbox"]');
    if (!cb) return;
    const key = cb.value;
    if (cb.checked) {
      if (!draftRemind.includes(key)) {
        if (draftRemind.length >= MAX_REMIND_COUNT) {
          cb.checked = false;
          showToast(`单条动态最多提醒 ${MAX_REMIND_COUNT} 位好友`, { type: 'info' });
          return;
        }
        draftRemind.push(key);
      }
    } else {
      const idx = draftRemind.indexOf(key);
      if (idx >= 0) draftRemind.splice(idx, 1);
    }
  });

  modalStore.listen(modal.el, 'click', (ev) => {
    if (asElement(ev.target)?.closest?.('#fx-mom-remind-confirm')) {
      remindKeys = draftRemind.slice(0, MAX_REMIND_COUNT);
      syncComposeAclUI();
      closeModal(modalId, { remove: true });
    }
  });
}
