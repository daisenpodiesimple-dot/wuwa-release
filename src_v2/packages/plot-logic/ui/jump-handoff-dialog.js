/**
 * @file jump-handoff-dialog.js
 * @description 跨版本跳转过渡衔接弹窗（临时梗概状态展示、指令微调、一键填入输入框与复制）
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { getSendTextareaEl } from '../core/host-env.js';
import { injectPromptToChatInput } from '../core/jump-handoff.js';
import { applyDialogSwipeShield } from './interaction-utils.js';
import { btn, el } from './ui-helpers.js';

function formatVerSpan(versions) {
  const list = Array.isArray(versions) ? versions.filter(Boolean) : [];
  if (list.length === 0) return '';
  if (list.length === 1) return `v${list[0]}`;
  return `v${list[0]} ~ v${list[list.length - 1]}`;
}

async function copyTextToClipboard(doc, text) {
  const nav = doc?.defaultView?.navigator || (typeof navigator !== 'undefined' ? navigator : null);
  if (nav?.clipboard && typeof nav.clipboard.writeText === 'function') {
    try {
      await nav.clipboard.writeText(text);
      return true;
    } catch {
      // fall through to legacy copy
    }
  }
  try {
    const tmp = doc.createElement('textarea');
    tmp.value = text;
    tmp.setAttribute('readonly', 'true');
    tmp.style.cssText = 'position:fixed;opacity:0;pointer-events:none;';
    (doc.body || doc.documentElement)?.append(tmp);
    tmp.select?.();
    const ok = typeof doc.execCommand === 'function' ? doc.execCommand('copy') : false;
    tmp.remove();
    return Boolean(ok);
  } catch {
    return false;
  }
}

function buildWbStatusBanner(doc, { syncSummariesRequested, wbResult, skippedVersions, skippedRangeLabels = [] }) {
  const wrap = el(doc, 'div', 'handoff-wb-status');
  const rangeText = Array.isArray(skippedRangeLabels) && skippedRangeLabels.length > 0
    ? skippedRangeLabels.join('、')
    : formatVerSpan(skippedVersions);

  if (syncSummariesRequested) {
    if (wbResult?.ok && wbResult.activatedCount > 0) {
      wrap.classList.add('is-active');
      wrap.append(
        el(
          doc,
          'div',
          'handoff-wb-summary',
          `已临时开启 ${wbResult.activatedCount} 份过往剧情梗概（1 轮对话后自动恢复）`
        )
      );
      const names = Array.isArray(wbResult.activatedNames) ? wbResult.activatedNames : [];
      if (names.length > 0) {
        const det = el(doc, 'details', 'handoff-wb-details');
        det.append(el(doc, 'summary', '', `查看已载入条目（${names.length}）`));
        const ul = el(doc, 'ul');
        for (const name of names) {
          ul.append(el(doc, 'li', '', name));
        }
        det.append(ul);
        wrap.append(det);
      }
      return wrap;
    }

    if (wbResult?.unavailable) {
      wrap.classList.add('is-warn');
      wrap.append(
        el(doc, 'div', 'handoff-wb-summary', '未检测到世界书控制插件，请按需手动确认过往章节梗概。')
      );
      return wrap;
    }

    if (wbResult?.ok && wbResult.activatedCount === 0) {
      wrap.append(el(doc, 'div', 'handoff-wb-summary', '跳过章节暂无需要额外开启的剧情梗概条目。'));
      return wrap;
    }

    wrap.classList.add('is-warn');
    wrap.append(el(doc, 'div', 'handoff-wb-summary', '未能自动开启过往剧情梗概，请按需手动确认。'));
    return wrap;
  }

  wrap.append(
    el(
      doc,
      'div',
      'handoff-wb-summary',
      rangeText
        ? `本次未临时载入 ${rangeText} 过往梗概，如需补充前情可直接编辑下方指令。`
        : '回溯或开篇跳转，无需额外载入过往章节梗概。'
    )
  );
  return wrap;
}

/**
 * 打开剧情跳转过渡衔接弹窗（挂载于 `.scene` 内继承深浅双主题）
 */
export function openJumpHandoffDialog(shadowRoot, options = {}) {
  const doc = shadowRoot?.ownerDocument;
  if (!doc) return null;

  const {
    targetTitle = '目标章节',
    commandText = '',
    skippedVersions = [],
    skippedLeadingParts = [],
    skippedRangeLabels = [],
    syncSummariesRequested = false,
    wbResult = null,
    announce,
    onAfterFillSuccess,
    onDismiss,
  } = options || {};

  shadowRoot.querySelectorAll('dialog.advance-confirm').forEach((n) => n.remove());

  const scene = shadowRoot.querySelector('.scene');
  const theme = scene?.dataset?.theme || shadowRoot?.host?.dataset?.theme || 'dark';
  const dialog = el(doc, 'dialog', 'advance-confirm jump-handoff-dialog');
  dialog.dataset.theme = theme;
  dialog.setAttribute('aria-label', '剧情跳转过渡衔接');

  const store = new DisposableStore();
  applyDialogSwipeShield(dialog, store);

  const header = el(doc, 'header');
  const closeBtn = btn(doc, '×', 'icon-btn', 'handoff-dismiss');
  closeBtn.setAttribute('aria-label', '关闭');
  header.append(el(doc, 'h2', '', '剧情跳转过渡衔接'), closeBtn);

  const targetBox = el(doc, 'div', 'handoff-target');
  targetBox.append(el(doc, 'small', '', '已切换进度至'), el(doc, 'strong', '', targetTitle));

  const wbBanner = buildWbStatusBanner(doc, {
    syncSummariesRequested,
    wbResult,
    skippedVersions,
    skippedLeadingParts,
    skippedRangeLabels,
  });

  const field = el(doc, 'label', 'handoff-field');
  field.append(el(doc, 'span', '', '过渡衔接指令（可按需微调后填入对话输入框）'));
  const textarea = doc.createElement('textarea');
  textarea.className = 'handoff-textarea';
  textarea.rows = 6;
  textarea.value = String(commandText || '');
  textarea.setAttribute('aria-label', '过渡衔接指令');
  field.append(textarea);

  const feedbackEl = el(doc, 'div', 'handoff-feedback');
  feedbackEl.setAttribute('role', 'status');

  const stayBtn = btn(doc, '留在这里', 'quiet-btn', 'handoff-dismiss');
  const copyBtn = btn(doc, '复制指令', 'quiet-btn', 'handoff-copy-text');
  const fillBtn = btn(doc, '一键填入输入框', 'primary-btn', 'handoff-fill-input');
  const actions = el(doc, 'div', 'confirm-buttons handoff-actions');
  actions.append(stayBtn, copyBtn, fillBtn);

  dialog.append(header, targetBox, wbBanner, field, feedbackEl, actions);

  let copyResetTimer = null;
  store.add(() => {
    if (copyResetTimer) {
      clearTimeout(copyResetTimer);
      copyResetTimer = null;
    }
  });

  const finishClose = () => {
    try {
      if (dialog.open) dialog.close();
    } catch {
      // ignore
    }
    store.dispose();
    dialog.remove();
  };

  store.delegateActions(dialog, 'click', {
    'handoff-fill-input': () => {
      const content = String(textarea.value || '').trim();
      if (!content) {
        feedbackEl.textContent = '过渡指令内容为空，请先填写内容。';
        announce?.('过渡指令内容为空。');
        textarea.focus?.();
        return;
      }
      const res = injectPromptToChatInput(content);
      if (!res?.ok) {
        const msg = '未找到酒馆输入框，请使用复制指令';
        feedbackEl.textContent = msg;
        announce?.(msg);
        return;
      }
      finishClose();
      onAfterFillSuccess?.(res);
      const hostTextarea = getSendTextareaEl();
      hostTextarea?.focus?.();
    },
    'handoff-copy-text': async () => {
      const ok = await copyTextToClipboard(doc, textarea.value || '');
      if (ok) {
        copyBtn.textContent = '已复制 ✓';
        feedbackEl.textContent = '已复制到剪贴板，可前往对话输入框粘贴发送。';
        if (copyResetTimer) clearTimeout(copyResetTimer);
        copyResetTimer = setTimeout(() => {
          copyResetTimer = null;
          if (copyBtn.isConnected) copyBtn.textContent = '复制指令';
        }, 2000);
      } else {
        textarea.select?.();
        feedbackEl.textContent = '未能自动复制，已为你选中上方文本，请手动复制。';
      }
    },
    'handoff-dismiss': () => {
      finishClose();
      onDismiss?.();
    },
  });

  store.listen(dialog, 'cancel', (e) => {
    e.preventDefault();
    finishClose();
    onDismiss?.();
  });

  (scene || shadowRoot).append(dialog);
  dialog.showModal();
  fillBtn.focus?.();
  return dialog;
}
