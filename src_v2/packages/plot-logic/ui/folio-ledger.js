/**
 * @file folio-ledger.js
 * @description 卷宗右栏剧情账本（5 标签切换、分歧偏移记录表单与剧情选择须知）
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { btn, el } from './dom-kit.js';

export function appendChoiceHints(doc, container) {
  const details = el(doc, 'details', 'hint-details');
  details.append(el(doc, 'summary', '', '剧情选择须知'));
  const p1 = el(doc, 'p');
  p1.append(
    el(doc, 'b', '', '1. '),
    doc.createTextNode(
      '建议优先选择大版本末节作为后日谈（如 v3.1 选「日光落处 (下)」），避免提前触发跨版本事件梗概；若在中间小节进入后日谈，可在世界书控制中手动关闭对应梗概词条。'
    )
  );
  const p2 = el(doc, 'p');
  p2.append(
    el(doc, 'b', '', '2. '),
    doc.createTextNode('从最新剧情后日谈开局时达妮娅状态未明，若想直接与达妮娅互动，可跳转至「v3.3 Part 4 春风祝颂你的旅途」后日谈。')
  );
  details.append(p1, p2);
  container.append(details);
}

function renderLedgerItems(doc, contentEl, ledgerObj, mode) {
  if (mode === '触发器' || mode === '伏笔') {
    const list = Object.values(ledgerObj?.[mode === '触发器' ? '剧情触发器' : '伏笔'] || {});
    if (list.length === 0) {
      contentEl.append(el(doc, 'p', 'record-empty', `暂无${mode}记录。`));
      return;
    }
    for (const item of list) {
      const card = el(doc, 'article', 'journal-entry');
      if (mode === '触发器') {
        const meta = [item?.事件类别, item?.状态, item?.事件计时].filter(Boolean).join(' · ');
        if (meta) card.append(el(doc, 'small', '', meta));
        card.append(el(doc, 'p', '', item?.事件简述 || ''));
      } else {
        card.append(el(doc, 'h4', '', item?.伏笔内容 || ''));
        if (item?.指向的预期结果) {
          card.append(el(doc, 'p', 'hint', `可能影响：${item.指向的预期结果}`));
        }
      }
      contentEl.append(card);
    }
    return;
  }

  const pairs = Object.entries(ledgerObj?.[mode] || {});
  if (pairs.length === 0) {
    contentEl.append(el(doc, 'p', 'record-empty', `暂无${mode}记录。`));
    return;
  }
  for (const [name, value] of pairs) {
    const raw = typeof value === 'string' ? value : String(value?.描述 || value?.内容 || value?.结果 || '');
    const parts = raw.split(/\s+\|\s+/);
    const card = el(doc, 'article', 'journal-entry');
    card.append(el(doc, 'h4', '', name));
    if (mode === '分歧' && /^发生于\[/.test(parts[0] || '') && parts.length > 1) {
      card.append(el(doc, 'small', '', parts.shift().replace(/^发生于\[(.*)\]$/, '$1')));
      card.append(el(doc, 'p', '', parts.shift() || ''));
      if (parts.length > 0) card.append(el(doc, 'p', 'hint', `后续影响：${parts.join(' · ')}`));
    } else if (mode === '约定' || mode === '事件') {
      const stateHit = (parts[0] || '').match(/^(?:约定状态|事件状态)\[([^\]]+)\]$/);
      if (stateHit) {
        parts.shift();
        card.append(el(doc, 'small', '', stateHit[1]));
      }
      card.append(el(doc, 'p', '', parts.join(' · ')));
    } else {
      card.append(el(doc, 'p', '', raw));
    }
    contentEl.append(card);
  }
}

function buildOffsetEditor(doc, disposables, onSaveOffset) {
  const details = el(doc, 'details', 'effect-editor');
  details.append(el(doc, 'summary', '', '记录本局偏移'));
  const form = el(doc, 'form', 'effect-form');

  const mkField = (labelText, maxLen, multiline) => {
    const label = el(doc, 'label', '', labelText);
    const input = doc.createElement(multiline ? 'textarea' : 'input');
    input.maxLength = maxLen;
    input.required = true;
    label.append(input);
    form.append(label);
    return input;
  };

  const nameInput = mkField('分歧名称', 48, false);
  const detailInput = mkField('已发生的选择或改变', 200, true);
  const impactInput = mkField('可能影响（同时记为伏笔）', 200, true);
  const submitBtn = btn(doc, '保存偏移', 'primary-btn');
  submitBtn.type = 'submit';
  form.append(submitBtn);

  disposables.listen(form, 'submit', async (e) => {
    e.preventDefault();
    if (submitBtn.disabled) return;
    const title = nameInput.value.trim();
    const cause = detailInput.value.trim();
    const impact = impactInput.value.trim();
    if (!title || !cause || !impact || /[\\/|｜]/.test(title) || ['__proto__', 'prototype', 'constructor'].includes(title)) {
      onSaveOffset?.({ invalid: true });
      return;
    }
    submitBtn.disabled = true;
    try {
      await onSaveOffset?.({ title, cause, impact });
    } finally {
      if (submitBtn.isConnected) submitBtn.disabled = false;
    }
  });

  details.append(form);
  return details;
}

/**
 * 构建 5 标签剧情记录区（无嵌套滚动条，支持记录本局偏移）
 */
export function buildJournalSection({ doc, hostWin, plot, model, ledgerTab, depth, disposables, onSaveOffset }) {
  const journalSec = el(doc, 'section', 'folio-journal');
  const jHead = el(doc, 'div', 'folio-section-head');
  jHead.append(el(doc, 'h2', '', '剧情记录'), el(doc, 'small', '', model.isLive ? '本局至今' : '仅供查阅'));
  journalSec.append(jHead);

  const tabs = el(doc, 'div', 'journal-tabs');
  const content = el(doc, 'div', 'journal-body');
  const tabNames = ['分歧', '约定', '事件', '伏笔', '触发器'];
  const activeTab = tabNames.includes(ledgerTab) ? ledgerTab : '分歧';
  const ledgerSource = model.isLive ? plot : {};

  for (const tName of tabNames) {
    const rawBucket = ledgerSource[tName === '触发器' ? '剧情触发器' : tName];
    const count = Array.isArray(rawBucket) ? rawBucket.length : Object.keys(rawBucket || {}).length;
    const tb = btn(doc, count > 0 ? `${tName} ${count}` : tName, '', 'switch-ledger-tab', { tab: tName });
    tb.setAttribute('aria-pressed', String(tName === activeTab));
    tabs.append(tb);
  }

  renderLedgerItems(doc, content, ledgerSource, activeTab);
  if (model.isLive && activeTab === '分歧' && depth > 0) {
    content.append(buildOffsetEditor(doc, disposables, onSaveOffset));
  }
  journalSec.append(tabs, content);

  if (model.isLive && hostWin?.[ALLOWED_GLOBAL_KEYS.WUWA_STATUS_BAR_READY]) {
    journalSec.append(btn(doc, '在状态栏中编辑记录', 'quiet-btn', 'open-statusbar-story'));
  }

  return journalSec;
}

/**
 * 局部切换账本页签并仅重绘 `.folio-journal`，避免整页与左栏图床重建
 */
export function patchFolioJournal({ shadowRoot, hostWin, plot, isLive, ledgerTab, depth, disposables, onSaveOffset }) {
  const panel = shadowRoot?.querySelector?.('.detail.folio');
  const oldJournal = panel?.querySelector?.('.folio-journal');
  if (!oldJournal || !oldJournal.parentNode) return false;
  const doc = shadowRoot.ownerDocument;
  const wasEffectOpen = Boolean(oldJournal.querySelector('.effect-editor')?.open);
  const nextJournal = buildJournalSection({
    doc,
    hostWin,
    plot: plot || {},
    model: { isLive: Boolean(isLive) },
    ledgerTab,
    depth,
    disposables,
    onSaveOffset,
  });
  nextJournal.classList.add('folio-surface');
  if (wasEffectOpen) {
    const ed = nextJournal.querySelector('.effect-editor');
    if (ed) ed.open = true;
  }
  oldJournal.parentNode.insertBefore(nextJournal, oldJournal);
  oldJournal.remove();
  return true;
}
