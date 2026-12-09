/**
 * @file confirm-dialog.js
 * @description 嵌套确认弹窗（推进/后日谈二选一/AI推进建议/支线提醒/撤回）与同步梗概勾选框
 */

import { getSideQuestDisplayName } from '../../../shared/contracts/companion.js';
import { DisposableStore } from '../../../shared/utils/dom.js';
import { COMPANION_CATALOG } from '../data/catalog.js';
import { btn, el, formatVerSpan } from './dom-kit.js';
import { applyDialogSwipeShield } from './interaction-utils.js';
import { openJumpModalDialog } from './jump-picker-dialog.js';
import { createRetryableImgSlot, resolveActorAvatarRelPath } from './media-loader.js';

export { openJumpModalDialog };

export function normalizeSyncPlan(input) {
  if (Array.isArray(input)) {
    const vers = input.filter(Boolean);
    const label = formatVerSpan(vers, { sep: ' ~ ' });
    return {
      skippedFullVersions: vers,
      skippedLeadingParts: [],
      skippedRangeLabels: label ? [label] : [],
      hasSkippedContext: vers.length > 0,
    };
  }
  const vers = Array.isArray(input?.skippedFullVersions)
    ? input.skippedFullVersions.filter(Boolean)
    : Array.isArray(input?.skippedVersions)
      ? input.skippedVersions.filter(Boolean)
      : [];
  const parts = Array.isArray(input?.skippedLeadingParts) ? input.skippedLeadingParts.filter(Boolean) : [];
  const labels = Array.isArray(input?.skippedRangeLabels) && input.skippedRangeLabels.length > 0
    ? input.skippedRangeLabels.filter(Boolean)
    : vers.length > 0
      ? [formatVerSpan(vers, { sep: ' ~ ' })]
      : [];
  return {
    skippedFullVersions: vers,
    skippedLeadingParts: parts,
    skippedRangeLabels: labels,
    hasSkippedContext: vers.length > 0 || parts.length > 0,
  };
}

export function createWbSyncBox(doc, initialPlan = [], defaultChecked = true) {
  const box = el(doc, 'div', 'jump-wb-sync-box');
  const row = el(doc, 'label', 'jump-wb-sync-row');
  const checkbox = doc.createElement('input');
  checkbox.type = 'checkbox';
  checkbox.checked = Boolean(defaultChecked);
  const textWrap = el(doc, 'span');
  const titleEl = el(doc, 'strong', 'jump-wb-sync-title', '');
  const noteEl = el(doc, 'small', 'jump-wb-sync-note', '让 AI 读懂期间经历，过渡对话结束后自动关闭。');
  textWrap.append(titleEl, noteEl);
  row.append(checkbox, textWrap);
  box.append(row);

  let currentPlan = normalizeSyncPlan(initialPlan);
  const update = (planInput, preserveChecked = false) => {
    currentPlan = normalizeSyncPlan(planInput);
    box.hidden = !currentPlan.hasSkippedContext;
    if (currentPlan.hasSkippedContext) {
      const range = currentPlan.skippedRangeLabels.join('、') || formatVerSpan(currentPlan.skippedFullVersions, { sep: ' ~ ' });
      titleEl.textContent = `自动临时载入跳过章节的剧情梗概（${range}，发送过渡消息 1 轮后自动关闭）`;
      if (!preserveChecked) checkbox.checked = Boolean(defaultChecked);
    }
  };
  update(initialPlan, false);

  return {
    box,
    checkbox,
    update,
    getVersions: () => [...currentPlan.skippedFullVersions],
    getPlan: () => ({
      skippedFullVersions: [...currentPlan.skippedFullVersions],
      skippedLeadingParts: [...currentPlan.skippedLeadingParts],
      skippedRangeLabels: [...currentPlan.skippedRangeLabels],
      hasSkippedContext: currentPlan.hasSkippedContext,
    }),
  };
}

export function mountConfirmDialog(shadowRoot, dialog) {
  shadowRoot.querySelectorAll('dialog.advance-confirm').forEach((n) => n.remove());
  const scene = shadowRoot.querySelector('.scene');
  const theme = scene?.dataset?.theme || shadowRoot?.host?.dataset?.theme || 'dark';
  dialog.dataset.theme = theme;
  (scene || shadowRoot).append(dialog);
  dialog.showModal();
}

/**
 * 打开嵌套确认弹窗（支持单选、版本末二选一、支线新解锁提醒与 AI 拒绝按钮）
 */
export function openConfirmDialog(shadowRoot, options) {
  const doc = shadowRoot?.ownerDocument;
  if (!doc) return;
  const {
    title,
    message,
    choices = [],
    unlockedCompanions = [],
    roverVariant = 'm',
    confirmText = '确认',
    cancelText = '取消',
    wbSyncPreview = null,
    forceAdvanceOption = null,
    onConfirm,
    onReject,
  } = options || {};

  const dialog = el(doc, 'dialog', 'advance-confirm');
  dialog.setAttribute('aria-label', title || '确认操作');
  const store = new DisposableStore();
  applyDialogSwipeShield(dialog, store);

  const header = el(doc, 'header');
  const closeBtn = btn(doc, '×', 'icon-btn');
  closeBtn.setAttribute('aria-label', '关闭');
  header.append(el(doc, 'h2', '', title || '确认'), closeBtn);
  dialog.append(header);
  if (message) dialog.append(el(doc, 'p', '', message));

  let selected = choices.length === 1 ? choices[0] : null;
  const goBtn = btn(doc, selected?.buttonLabel || confirmText, 'primary-btn');

  if (choices.length > 1) {
    const field = el(doc, 'fieldset');
    field.append(el(doc, 'legend', '', '请选择后续去向'));
    choices.forEach((choice) => {
      const row = el(doc, 'label', 'radio-row');
      const radio = doc.createElement('input');
      radio.type = 'radio';
      radio.name = 'wuwa-confirm-choice';
      store.listen(radio, 'change', () => {
        selected = choice;
        goBtn.disabled = false;
        if (choice.buttonLabel) goBtn.textContent = choice.buttonLabel;
      });
      const textWrap = el(doc, 'span');
      textWrap.append(el(doc, 'strong', '', choice.label));
      if (choice.sub) textWrap.append(doc.createElement('br'), el(doc, 'small', '', choice.sub));
      row.append(radio, textWrap);
      field.append(row);
    });
    goBtn.disabled = true;
    dialog.append(field);
  } else if (selected?.destination) {
    dialog.append(el(doc, 'strong', 'confirm-next', selected.destination));
  }

  if (Array.isArray(unlockedCompanions) && unlockedCompanions.length > 0) {
    const box = el(doc, 'div', 'confirm-unlock-box');
    box.append(el(doc, 'strong', '', '本阶段已解锁支线任务'));
    const avatarList = el(doc, 'div', 'confirm-unlock-list');
    for (const c of unlockedCompanions) {
      const item = el(doc, 'div', 'confirm-unlock-item');
      const cat = COMPANION_CATALOG?.[c.character];
      const avatarPath = cat?.avatars?.[0] || resolveActorAvatarRelPath(c.character, roverVariant);
      const displayLabel = getSideQuestDisplayName(c) || c.title || c.character;
      item.append(
        createRetryableImgSlot(doc, avatarPath, {
          slotClass: 'img-slot confirm-unlock-avatar',
          alt: displayLabel,
          fallbackLabel: c.character.slice(-2),
          compact: true,
        }),
        el(doc, 'span', '', displayLabel)
      );
      avatarList.append(item);
    }
    box.append(avatarList, el(doc, 'span', '', '进入后日谈后可在「支线」页随时开启体验。'));
    dialog.append(box);
  }

  const previewPlan = normalizeSyncPlan(wbSyncPreview?.jumpPlan || wbSyncPreview);
  const syncBox = previewPlan.hasSkippedContext
    ? createWbSyncBox(doc, previewPlan, wbSyncPreview?.defaultChecked !== false)
    : null;
  if (syncBox) dialog.append(syncBox.box);

  let forceCheck = null;
  if (forceAdvanceOption && typeof forceAdvanceOption === 'object') {
    const fBox = el(doc, 'div', 'jump-wb-sync-box force-advance-box');
    const fRow = el(doc, 'label', 'jump-wb-sync-row');
    forceCheck = doc.createElement('input');
    forceCheck.type = 'checkbox';
    forceCheck.checked = Boolean(forceAdvanceOption.defaultChecked === true);
    forceCheck.dataset.role = 'force-advance-check';
    const fWrap = el(doc, 'span');
    fWrap.append(
      el(doc, 'strong', 'jump-wb-sync-title', forceAdvanceOption.label || '当前剧情尚未演绎完毕，强制推进'),
      el(doc, 'small', 'jump-wb-sync-note', forceAdvanceOption.note || '')
    );
    fRow.append(forceCheck, fWrap);
    fBox.append(fRow);
    dialog.append(fBox);
  }

  const cancelBtn = btn(doc, cancelText, 'quiet-btn');
  const foot = el(doc, 'div', 'confirm-buttons');
  foot.append(cancelBtn, goBtn);
  dialog.append(foot);

  const finishClose = () => {
    try { if (dialog.open) dialog.close(); } catch { /* ignore */ }
    store.dispose();
    dialog.remove();
  };

  store.listen(closeBtn, 'click', finishClose);
  store.listen(cancelBtn, 'click', () => { finishClose(); onReject?.(); });
  store.listen(goBtn, 'click', () => {
    if (!selected && choices.length > 0) return;
    const picked = selected;
    const plan = syncBox ? syncBox.getPlan() : null;
    const wbMeta = plan
      ? {
          syncSkippedSummaries: Boolean(syncBox.checkbox.checked),
          skippedVersions: plan.skippedFullVersions,
          skippedLeadingParts: plan.skippedLeadingParts,
          skippedRangeLabels: plan.skippedRangeLabels,
          jumpPlan: plan,
          forceAdvance: Boolean(forceCheck?.checked),
        }
      : {
          syncSkippedSummaries: false,
          skippedVersions: [],
          skippedLeadingParts: [],
          skippedRangeLabels: [],
          forceAdvance: Boolean(forceCheck?.checked),
        };
    finishClose();
    onConfirm?.(picked, wbMeta);
  });
  store.listen(dialog, 'cancel', (e) => { e.preventDefault(); finishClose(); });

  mountConfirmDialog(shadowRoot, dialog);
  closeBtn.focus();
}
