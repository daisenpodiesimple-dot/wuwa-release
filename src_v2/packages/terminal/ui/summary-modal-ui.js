/**
 * @file summary-modal-ui.js
 * @description 飞讯记忆归档日志弹窗（列表展示、重新扫描、全部重置、单条删除与行内编辑）
 */

import { escHtml, DisposableStore, asElement } from '../../../shared/utils/dom.js';
import { getHostDoc, getJQ } from '../core/host-env.js';
import { uiState, uiHooks, withStoreLock } from '../core/state.js';
import {
  getFeixunLogs,
  saveFeixunLogs,
  getFxSummaries,
  saveFxSummaries,
} from '../core/storage-config.js';
import { checkAndEnqueueSummaries } from '../core/summary-engine.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { openModal, closeModal, confirmDialog } from './kit/dialog.js';
import { showToast } from './kit/toast.js';
import { renderEmptyState } from './kit/list-widgets.js';

let activeSummaryStore = null;

/** 渲染当前会话记忆归档列表 */
export function renderSummaryList() {
  const p$ = getJQ();
  const ck = uiState.currentChatChar;
  if (!p$ || !ck) return;
  const summaries = getFxSummaries()[ck] || [];
  const $list = p$('#fx-summary-list').empty();
  if (summaries.length === 0) {
    $list.append(
      renderEmptyState({
        title: '暂无记忆归档记录',
        desc: '聊天记录达到阈值后将自动生成',
      })
    );
    return;
  }
  const html = summaries
    .map(
      (sum) => `
      <div class="fx-set-card fx-summary-item" data-id="${escHtml(sum.summaryId)}">
        <i class="fa-solid fa-trash-can fx-delete-sum" title="删除此归档，并将原消息退回“未总结”状态"></i>
        <div class="fx-sum-meta">
          <div class="fx-sum-meta-row"><span><i class="fa-solid fa-flag"></i>起：${escHtml(sum.startTime)}</span><span class="fx-sum-id">${escHtml(sum.startMsgId)}</span></div>
          <div class="fx-sum-meta-row"><span><i class="fa-solid fa-flag-checkered"></i>止：${escHtml(sum.endTime)}</span><span class="fx-sum-id">${escHtml(sum.endMsgId)}</span></div>
        </div>
        <div class="fx-sum-content" title="点击修改总结内容">${escHtml(sum.content)}</div>
      </div>`
    )
    .join('');
  $list.html(html);
}

/** 打开记忆归档日志弹窗 */
export function openSummaryModal() {
  uiHooks.ensureModalsMounted?.();
  renderSummaryList();
  openModal('#fx-summary-modal');
}

async function handleDeleteSummary(summaryId) {
  const charKey = uiState.currentChatChar;
  if (!charKey || !summaryId) return;
  const ok = await confirmDialog({
    title: '删除记忆归档',
    message: '确定要删除这条记忆归档吗？\n\n删除后，其所包含的原始聊天记录将被退回「未总结」状态。系统将在下一次刷新时重新打包归档。',
    danger: true,
  });
  if (!ok) return;
  const target = (getFxSummaries()[charKey] || []).find((s) => s.summaryId === summaryId);
  if (!target) return;
  const coveredIds = target.coveredMsgIds || [];
  await withStoreLock(async () => {
    const freshSummaries = getFxSummaries();
    const freshList = freshSummaries[charKey] || [];
    const idx = freshList.findIndex((s) => s.summaryId === summaryId);
    if (idx !== -1) freshList.splice(idx, 1);
    await saveFxSummaries(freshSummaries);
    const allLogs = getFeixunLogs();
    if (allLogs[charKey]) {
      allLogs[charKey].forEach((msg) => {
        if (coveredIds.includes(msg.globalMsgId)) msg.isSummarized = false;
      });
      await saveFeixunLogs(allLogs);
    }
  });
  showToast('已删除记忆归档，并释放相关聊天记录', { type: 'info' });
  renderSummaryList();
}

async function handleResetAllSummaries() {
  const charKey = uiState.currentChatChar;
  if (!charKey) return;
  const sums = getFxSummaries()[charKey] || [];
  if (sums.length === 0) {
    showToast('当前聊天暂无归档记录，无需重置', { type: 'info' });
    return;
  }
  const ok = await confirmDialog({
    title: '重置记忆归档',
    message: `确定要重置当前聊天的全部记忆归档吗？\n\n将删除全部 ${sums.length} 条归档，把所有相关消息回退为「未总结」状态，并自动重新扫描与归档。`,
    danger: true,
  });
  if (!ok) return;
  try {
    await withStoreLock(async () => {
      const allSummaries = getFxSummaries();
      allSummaries[charKey] = [];
      await saveFxSummaries(allSummaries);
      const allLogs = getFeixunLogs();
      if (allLogs[charKey]) {
        allLogs[charKey].forEach((m) => { m.isSummarized = false; });
        await saveFeixunLogs(allLogs);
      }
    });
    renderSummaryList();
    showToast(`已删除 ${sums.length} 条归档，正在重新扫描归档`, { type: 'success' });
    checkAndEnqueueSummaries();
  } catch (e) {
    showToast(`归档重置失败：${e.message || e}`, { type: 'error' });
  }
}

function enterInlineSummaryEdit(p$, itemEl) {
  const $item = p$(itemEl);
  if ($item.find('.fx-sum-edit-area').length) return;
  const summaryId = $item.attr('data-id');
  const charKey = uiState.currentChatChar;
  const target = (getFxSummaries()[charKey] || []).find((s) => s.summaryId === summaryId);
  if (!target) return;
  $item.find('.fx-sum-content').replaceWith(`
    <div class="fx-sum-edit-wrap">
      <textarea class="fx-set-input fx-sum-edit-area">${escHtml(target.content)}</textarea>
      <div class="fx-sum-edit-ops">
        <button type="button" class="fx-set-btn" data-op="cancel">取消</button>
        <button type="button" class="fx-set-btn acc" data-op="save">保存</button>
      </div>
    </div>
  `);
  try { $item.find('.fx-sum-edit-area')[0]?.focus(); } catch { /* ignore */ }
}

async function saveInlineSummaryEdit(p$, itemEl) {
  const $item = p$(itemEl);
  const summaryId = $item.attr('data-id');
  const charKey = uiState.currentChatChar;
  const target = (getFxSummaries()[charKey] || []).find((s) => s.summaryId === summaryId);
  if (!target || !charKey) { renderSummaryList(); return; }
  const newText = String($item.find('.fx-sum-edit-area').val() || '').trim();
  if (!newText) { showToast('总结内容不能为空', { type: 'warning' }); return; }
  if (newText === target.content) { renderSummaryList(); return; }
  let edited = false;
  await withStoreLock(async () => {
    const freshSummaries = getFxSummaries();
    const editTarget = (freshSummaries[charKey] || []).find((s) => s.summaryId === summaryId);
    if (editTarget) {
      editTarget.content = newText;
      await saveFxSummaries(freshSummaries);
      edited = true;
    }
  });
  if (edited) showToast('总结已修改，下次注入上下文时生效', { type: 'success' });
  renderSummaryList();
}

/** 绑定记忆归档弹窗全部事件（委托监听并接入 DisposableStore） */
export function bindSummaryModalEvents(disposables) {
  const p$ = getJQ();
  const doc = getHostDoc();
  const panelEl = doc?.getElementById?.('fx-main-panel') || null;
  if (!p$ || !panelEl) return;

  activeSummaryStore?.dispose();
  const store = new DisposableStore();
  activeSummaryStore = store;
  if (disposables?.add) disposables.add(() => store.dispose());
  else registerRuntimeResettable('terminal:summary-modal', () => { activeSummaryStore?.dispose(); activeSummaryStore = null; }, { scope: 'teardown' });
  store.add(() => { if (activeSummaryStore === store) activeSummaryStore = null; });

  store.listen(panelEl, 'click', (ev) => {
    const t = asElement(ev.target);
    if (!t || !panelEl.contains(t)) return;
    if (t.closest('#fx-summary-btn')) { openSummaryModal(); return; }
    if (t.closest('#fx-close-summary')) { closeModal('#fx-summary-modal'); return; }
    if (t.closest('#fx-refresh-summary')) {
      checkAndEnqueueSummaries();
      showToast('已触发重新扫描，符合条件时将在后台自动归档', { type: 'success' });
      closeModal('#fx-summary-modal');
      return;
    }
    if (t.closest('#fx-reset-summaries')) { void handleResetAllSummaries(); return; }
    const delBtn = t.closest('#fx-summary-list .fx-delete-sum');
    if (delBtn) {
      ev.stopPropagation();
      const item = delBtn.closest('.fx-summary-item');
      if (item) void handleDeleteSummary(item.getAttribute('data-id'));
      return;
    }
    const opBtn = t.closest('#fx-summary-list .fx-sum-edit-ops [data-op]');
    if (opBtn) {
      const item = opBtn.closest('.fx-summary-item');
      if (!item) return;
      if (opBtn.getAttribute('data-op') === 'cancel') renderSummaryList();
      else void saveInlineSummaryEdit(p$, item);
      return;
    }
    const contentEl = t.closest('#fx-summary-list .fx-sum-content');
    if (contentEl) {
      const item = contentEl.closest('.fx-summary-item');
      if (item) enterInlineSummaryEdit(p$, item);
    }
  });
}
