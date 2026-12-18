/**
 * @file oracle-tab-ui.js
 * @description 发现页「故事神鱼」挂载、对话流交互、自选章节抽屉与事件委托
 */

import { DisposableStore, asElement } from '../../../shared/utils/dom.js';
import { readLatestMvuData } from '../../../shared/contracts/mvu-keys.js';
import { resolveActiveStoryMap } from '../../../shared/contracts/story-shared.js';
import { getHostDoc } from '../core/host-env.js';
import { uiState, uiHooks } from '../core/state.js';
import { enqueueTask } from '../core/task-queue.js';
import { loadStoryWorldbookCatalog, resolveCurrentChapterInfo } from '../core/oracle-worldbook.js';
import { getOracleUndoStack, applyOracleJsonPatch, undoLastOraclePatch } from '../core/oracle-mvu-patch.js';
import {
  getOracleConfig,
  getOracleLogs,
  deleteOracleLogById,
  setOracleLogApplied,
  appendUserOracleMessage,
  getOracleManualChapters,
  saveOracleManualChapters,
  getOracleChatMeta,
  saveOracleChatMeta,
  isOracleQueuedOrRunning,
  getOracleGuard,
  setOracleGuard,
  clearOracleGuard,
  syncOracleGuardInjection,
} from '../core/oracle-engine.js';
import { openSheet, closeSheet, confirmDialog } from './kit/dialog.js';
import { bindAvatarFallback } from './kit/avatar-media.js';
import { showToast } from './kit/toast.js';
import { syncHeaderAndViews } from './shell-layout.js';
import { setHeaderSubtitle } from './shell/shell-header.js';
import { syncOracleAutoCheckTip, bindOracleAutoCheckTipEvents } from './oracle-settings-ui.js';
import { renderOracleMarkdown } from './oracle-markdown.js';
import {
  fillHostChatInput,
  copyTextSafe,
  renderOracleStream,
  buildChaptersSheetBodyHtml,
} from './oracle-render.js';
import oracleHtml from './templates/oracle.html';

const ORACLE_HEADER_SIGN = '感谢 @Prince 授权「故事神谕」插件';
const ORACLE_CHAPTERS_SHEET_ID = 'fx-ora-chapters-sheet';

let fallbackStore = null;
let activeSheetStore = null;
let oracleSubmitting = false;
const applyingPatchIds = new Set();
const patchErrorById = new Map();
let renderedStream = { sig: '', ids: [], applied: [], applying: [], errors: [], hiddenFromIdx: 0, undoCount: 0, personaId: '', busy: false };
const resetOracleRenderCache = () => {
  applyingPatchIds.clear();
  patchErrorById.clear();
  renderedStream = { sig: '', ids: [], applied: [], applying: [], errors: [], hiddenFromIdx: 0, undoCount: 0, personaId: '', busy: false };
};

function isInOracleMainView() {
  return !uiState.activeOverlayView && uiState.activeRootTab === 'discover' && uiState.activeDiscoverSubView === 'oracle';
}

export function refreshOracleDiscoverDot() {
  const doc = getHostDoc();
  const dotEl = doc?.getElementById('fx-discover-oracle-dot');
  const appDot = doc?.getElementById('fx-app-oracle-dot');
  if (!dotEl && !appDot) return;
  const unread = getOracleChatMeta()?.hasUnread;
  if (dotEl) dotEl.style.display = unread ? '' : 'none';
  if (appDot) appDot.hidden = !unread;
}

function renderTopBar() {
  const doc = getHostDoc();
  if (!doc?.getElementById('fx-view-oracle')) return;
  const stat = readLatestMvuData(-1)?.stat_data || null;
  const cur = resolveCurrentChapterInfo(stat, resolveActiveStoryMap([]), []);
  const chEl = doc.getElementById('fx-ora-chapter');
  if (chEl) {
    if (cur.mode === 'side' && cur.sideQuest) {
      chEl.textContent = `支线 (${cur.sideQuest.stepIdx + 1}/${cur.sideQuest.totalSteps}) · ${cur.sideQuest.displayName}`;
      chEl.title = cur.returnMainDisplay ? `${cur.display}｜主线停留在 ${cur.returnMainDisplay}` : cur.display;
    } else {
      chEl.textContent = cur.display || '当前章节';
      chEl.title = cur.display || '';
    }
  }

  const cfg = getOracleConfig();
  const manual = getOracleManualChapters();
  const pillEl = doc.getElementById('fx-ora-fed-pill');
  if (pillEl) {
    pillEl.textContent = manual.length > 0
      ? `自选 ${manual.length} 章`
      : cur.mode === 'side'
        ? '支线自动'
        : `自动 ±${cfg.versionWindow || 1}`;
  }

  syncOracleGuardInjection();
  const guardEl = doc.getElementById('fx-ora-guard-bar');
  if (guardEl) guardEl.style.display = getOracleGuard() ? '' : 'none';

  const undoCount = getOracleUndoStack().length;
  const undoEl = doc.getElementById('fx-ora-undo-top');
  if (undoEl) {
    undoEl.style.display = undoCount > 0 ? '' : 'none';
    undoEl.textContent = `撤销上次修改 (${undoCount})`;
  }
}

export function renderOracleView() {
  const doc = getHostDoc();
  if (!doc?.getElementById('fx-view-oracle')) return;
  if (getOracleChatMeta()?.hasUnread) {
    saveOracleChatMeta({ hasUnread: false }).then(() => refreshOracleDiscoverDot()).catch(() => {});
  }
  if (isInOracleMainView()) setHeaderSubtitle(ORACLE_HEADER_SIGN);
  syncOracleAutoCheckTip();
  renderTopBar();

  const streamEl = doc.getElementById('fx-ora-stream');
  const busy = isOracleQueuedOrRunning();
  if (streamEl) {
    const cfg = getOracleConfig();
    renderedStream = renderOracleStream(streamEl, renderedStream, {
      logs: getOracleLogs(),
      histLimit: Math.max(0, Math.min(30, Number(cfg.oracleHistoryCount ?? 6) || 0)),
      personaId: cfg.personaId || 'leviathan',
      undoCount: getOracleUndoStack().length,
      busy,
      applyingPatchIds,
      patchErrorById,
    });
  }

  const sendBtn = doc.getElementById('fx-ora-send-btn');
  if (sendBtn) {
    sendBtn.disabled = busy;
    sendBtn.textContent = busy ? '处理中...' : '发送';
  }
}

export function handleOracleBack() {
  return closeSheet(ORACLE_CHAPTERS_SHEET_ID);
}

async function openChaptersSheet(parentStore) {
  const { list } = await loadStoryWorldbookCatalog();
  if (activeSheetStore) { activeSheetStore.dispose(); activeSheetStore = null; }
  const sheetStore = new DisposableStore();
  activeSheetStore = sheetStore;
  parentStore.add(() => sheetStore.dispose());

  const stat = readLatestMvuData(-1)?.stat_data || null;
  const sheet = openSheet({
    id: ORACLE_CHAPTERS_SHEET_ID,
    title: '选择发给神鱼的剧情条目',
    bodyHtml: buildChaptersSheetBodyHtml(list, getOracleManualChapters(), stat),
    disposables: sheetStore,
    onClose: () => {
      if (activeSheetStore === sheetStore) activeSheetStore = null;
      sheetStore.dispose();
    },
  });
  if (!sheet?.el) return;

  sheetStore.delegateActions(sheet.el, 'click', {
    'save-chapters': async () => {
      const keys = Array.from(sheet.el.querySelectorAll('.fx-ora-ch-cb:checked'))
        .map((cb) => String(cb.value || ''))
        .filter(Boolean);
      await saveOracleManualChapters(keys);
      closeSheet(ORACLE_CHAPTERS_SHEET_ID);
      renderTopBar();
      showToast(keys.length ? `已自选 ${keys.length} 个剧情条目` : '已切回自动跟随当前章', { type: 'success' });
    },
    'reset-chapters': async () => {
      await saveOracleManualChapters([]);
      closeSheet(ORACLE_CHAPTERS_SHEET_ID);
      renderTopBar();
      showToast('已恢复自动跟随当前章', { type: 'info' });
    },
  }, { attr: 'data-ora-action' });
}

async function submitOracleTask(mode, promptText) {
  if (oracleSubmitting || isOracleQueuedOrRunning()) {
    showToast('故事神鱼正在处理中，请稍候', { type: 'info' });
    return;
  }
  oracleSubmitting = true;
  try {
    await appendUserOracleMessage(mode, promptText);
    await enqueueTask({
      type: 'oracle', charKey: 'oracle', _priorityHead: true,
      payload: { mode, prompt: promptText, auto: false, userPreAppended: true },
    });
    renderOracleView();
  } finally {
    oracleSubmitting = false;
  }
}

async function handleOracleAction(btnEl, act, store) {
  const doc = getHostDoc();
  if (act === 'send') {
    const inp = doc?.getElementById('fx-ora-input');
    const q = String(inp?.value || '').trim();
    if (!q) return;
    if (inp) inp.value = '';
    await submitOracleTask('chat', q);
  } else if (act === 'open-chapters') {
    await openChaptersSheet(store);
  } else if (act === 'delete-msg') {
    const id = btnEl.getAttribute('data-ora-id');
    if (!id) return;
    const ok = await confirmDialog({
      title: '删除记录',
      message: '确定删除这条神鱼聊天记录吗？',
      confirmText: '删除',
      danger: true,
    });
    if (!ok) return;
    patchErrorById.delete(id);
    await deleteOracleLogById(id);
    renderOracleView();
  } else if (act === 'apply-patch') {
    const id = btnEl.getAttribute('data-ora-id');
    if (!id || applyingPatchIds.has(id)) return;
    const entry = getOracleLogs().find((x) => x && x.id === id);
    if (!entry?.patch?.ops?.length || entry.patch.applied) return;
    applyingPatchIds.add(id);
    btnEl.disabled = true;
    btnEl.textContent = '应用中...';
    try {
      const res = await applyOracleJsonPatch(entry.patch.ops, '', id);
      patchErrorById.delete(id);
      if (res.unchanged) showToast('当前变量值已经一致，没有产生新改动', { type: 'info' });
      else {
        await setOracleLogApplied(id, true);
        showToast(`已应用 ${res.applied} 项变量修改`, { type: 'success' });
      }
    } catch (err) {
      const reason = String(err?.message || '应用变量修改失败').trim();
      patchErrorById.set(id, reason);
      showToast(reason, { type: 'danger', duration: 4000 });
    } finally {
      applyingPatchIds.delete(id);
      renderOracleView();
      if (btnEl.isConnected) {
        const applied = Boolean(getOracleLogs().find((x) => x && x.id === id)?.patch?.applied);
        btnEl.disabled = applied;
        btnEl.textContent = applied ? '已应用' : '应用修改';
      }
    }
  } else if (act === 'undo-patch') {
    const res = await undoLastOraclePatch();
    if (res.ok) {
      if (res.entryId) patchErrorById.delete(res.entryId);
      await setOracleLogApplied(res.entryId, false);
    }
    showToast(res.ok ? '已撤销上次变量修改' : res.reason, { type: res.ok ? 'success' : 'warning' });
    renderOracleView();
  } else if (act === 'fill-input' || act === 'copy-sug' || act === 'enable-guard') {
    const id = btnEl.getAttribute('data-ora-id');
    const idx = parseInt(btnEl.getAttribute('data-ora-idx') || '', 10);
    const sug = getOracleLogs().find((x) => x && x.id === id)?.suggestions?.[idx];
    if (!sug?.text) return;
    if (act === 'fill-input') {
      const ok = fillHostChatInput(sug.text);
      showToast(ok ? '已填入主对话框' : '未找到主聊天输入框', { type: ok ? 'success' : 'warning' });
    } else if (act === 'copy-sug') {
      const ok = await copyTextSafe(sug.text);
      showToast(ok ? '已复制到剪贴板' : '复制失败', { type: ok ? 'success' : 'warning' });
    } else {
      const stat = readLatestMvuData(-1)?.stat_data || null;
      const curDisplay = String(stat?.剧情?.剧情显示 || stat?.剧情显示 || '').trim();
      await setOracleGuard({ hint: sug.text, chapterDisplay: curDisplay });
      renderTopBar();
      showToast('已开启柔和拉回提示（最多持续 3 轮，切章自动关闭）', { type: 'success' });
    }
  } else if (act === 'clear-guard') {
    await clearOracleGuard();
    renderTopBar();
    showToast('已关闭柔和拉回提示', { type: 'info' });
  }
}

export function mountAndBindOracleUI(disposables = null) {
  const doc = getHostDoc();
  if (!doc) return;
  if (!disposables?.add) {
    if (fallbackStore) fallbackStore.dispose();
    fallbackStore = new DisposableStore();
  }
  const store = disposables?.add ? disposables : fallbackStore;
  resetOracleRenderCache();
  store.add(resetOracleRenderCache);

  const holder = doc.createElement('div');
  holder.innerHTML = oracleHtml;
  const tplCell = holder.querySelector('#fx-tpl-oracle-discover-cell');
  const tplMe = holder.querySelector('#fx-tpl-oracle-me-cell');
  const tplHdr = holder.querySelector('#fx-tpl-oracle-hdr-btns');
  const tplViews = holder.querySelector('#fx-tpl-oracle-views');

  if (tplCell) {
    const discView = doc.getElementById('fx-view-discover');
    discView?.querySelector('.fx-discover-empty')?.remove();
    const listEl = discView?.querySelector('.fx-discover-list');
    if (listEl) listEl.insertAdjacentHTML('beforeend', tplCell.innerHTML);
    else if (discView) discView.insertAdjacentHTML('beforeend', `<div class="fx-discover-list">${tplCell.innerHTML}</div>`);
  }
  if (tplMe) doc.getElementById('fx-me-open-bounty')?.insertAdjacentHTML('afterend', tplMe.innerHTML);
  if (tplHdr) doc.getElementById('fx-float-close-btn')?.insertAdjacentHTML('beforebegin', tplHdr.innerHTML);
  if (tplViews) doc.getElementById('fx-bottom-tabs')?.insertAdjacentHTML('beforebegin', tplViews.innerHTML);

  const mainTheme = doc.getElementById('fx-main-panel')?.getAttribute('data-theme') || 'light';
  doc.getElementById('fx-view-set-oracle')?.setAttribute('data-theme', mainTheme);

  const discOpenBtn = doc.getElementById('fx-discover-open-oracle');
  if (discOpenBtn) {
    store.listen(discOpenBtn, 'click', () => {
      uiState.activeOverlayView = null;
      uiState.activeRootTab = 'discover';
      uiState.activeDiscoverSubView = 'oracle';
      syncHeaderAndViews();
    });
  }
  const meOpenBtn = doc.getElementById('fx-me-open-oracle');
  if (meOpenBtn) store.listen(meOpenBtn, 'click', () => uiHooks.openOracleSettingsView?.());

  const hdrSetBtn = doc.getElementById('fx-oracle-settings-btn');
  if (hdrSetBtn) {
    store.listen(hdrSetBtn, 'click', (e) => {
      e.stopPropagation();
      uiHooks.openOracleSettingsView?.();
    });
  }

  const viewEl = doc.getElementById('fx-view-oracle');
  if (viewEl) {
    store.listen(viewEl, 'click', (ev) => {
      const quickEl = asElement(ev.target)?.closest?.('[data-ora-quick]');
      if (quickEl && viewEl.contains(quickEl)) {
        submitOracleTask(quickEl.getAttribute('data-ora-quick') || 'check_plot', '');
        return;
      }
      const actEl = asElement(ev.target)?.closest?.('[data-ora-action]');
      if (actEl && viewEl.contains(actEl)) {
        handleOracleAction(actEl, actEl.getAttribute('data-ora-action') || '', store).catch(() => {});
      }
    });
    const inpEl = doc.getElementById('fx-ora-input');
    if (inpEl) {
      store.listen(inpEl, 'keydown', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          const q = String(inpEl.value || '').trim();
          if (!q) return;
          inpEl.value = '';
          submitOracleTask('chat', q);
        }
      });
    }
    const streamEl = doc.getElementById('fx-ora-stream');
    if (streamEl) bindAvatarFallback(streamEl, { disposables: store });
  }

  bindOracleAutoCheckTipEvents(store);
  refreshOracleDiscoverDot();
}
