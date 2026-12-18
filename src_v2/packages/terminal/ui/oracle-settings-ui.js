/**
 * @file oracle-settings-ui.js
 * @description 神鱼设置独立二级页（接入 createSettingsBinder、confirmDialog、showToast 与 DisposableStore）
 */

import { DisposableStore, asElement } from '../../../shared/utils/dom.js';
import { getHostDoc, apiGetLastMessageId } from '../core/host-env.js';
import { uiHooks } from '../core/state.js';
import {
  DEFAULT_ORACLE_CONFIG,
  getOracleConfig,
  saveOracleConfig,
  clearOracleLogs,
  getOracleChatMeta,
  saveOracleChatMeta,
} from '../core/oracle-engine.js';
import { clearOracleUndoStack } from '../core/oracle-mvu-patch.js';
import { confirmDialog } from './kit/dialog.js';
import { createSettingsBinder } from './kit/settings-form.js';
import { showToast } from './kit/toast.js';
import { openOverlayView } from './shell-layout.js';

let settingsBinder = null;
let fallbackSettingsStore = null;
let fallbackTipStore = null;

function renderOracleMonitor(doc, cfg) {
  const monEl = doc?.getElementById('fx-ora-monitor');
  if (!monEl) return;
  const curFloor = Math.max(0, apiGetLastMessageId());
  const meta = getOracleChatMeta() || {};
  const lastFloor = Number(meta.lastAutoFloor) || 0;
  const interval = Math.max(3, Math.min(30, Number(cfg?.autoCheckInterval) || 10));
  const lastText = lastFloor > 0 ? `第 ${lastFloor} 楼` : '尚未检查';
  const nextText = cfg?.autoCheckEnabled === false ? '已关闭自动检查' : `第 ${Math.max(3, lastFloor + interval)} 楼`;
  monEl.innerHTML =
    `<span class="mm-k">当前楼层</span><b>第 ${curFloor} 楼</b><span class="mm-sep">·</span>` +
    `<span class="mm-k">上次检查</span><b>${lastText}</b><br>` +
    `<span class="mm-k">下次检查</span><b>${nextText}</b>`;
}

function createOracleBinder(store = null, doc = getHostDoc()) {
  return createSettingsBinder({
    root: '#fx-view-set-oracle',
    doc,
    disposables: store,
    load: getOracleConfig,
    defaults: DEFAULT_ORACLE_CONFIG,
    save: async (next) => {
      await saveOracleConfig(next);
    },
    onSync: (cfg) => {
      renderOracleMonitor(doc || getHostDoc(), cfg);
    },
    onChange: (next) => {
      renderOracleMonitor(doc || getHostDoc(), next);
      uiHooks.renderOracleView?.();
    },
    fields: {
      autoCheckEnabled: { selector: '#fx-ora-cfg-auto', type: 'checkbox', defaultValue: true },
      autoCheckInterval: {
        selector: '#fx-ora-cfg-interval', numberSelector: '#val-orainterval',
        type: 'range', min: 3, max: 30, step: 1, defaultValue: 10,
      },
      recentFloors: {
        selector: '#fx-ora-cfg-floors', numberSelector: '#val-orafloors',
        type: 'range', min: 0, max: 10, step: 1, defaultValue: 5,
      },
      oracleHistoryCount: {
        selector: '#fx-ora-cfg-history', numberSelector: '#val-orahistory',
        type: 'range', min: 0, max: 30, step: 1, defaultValue: 6,
      },
      versionWindow: {
        selector: '#fx-ora-cfg-win', type: 'select', defaultValue: 1,
        transformLoad: (v) => String(v === 2 ? 2 : 1),
        transformSave: (v) => (parseInt(v, 10) === 2 ? 2 : 1),
      },
      personaId: {
        selector: '#fx-ora-cfg-persona', type: 'select', defaultValue: 'leviathan',
        toggleTarget: '#fx-ora-custom-persona-row',
        visibleWhen: (st) => (st?.personaId || 'leviathan') === 'custom',
        visibleDisplay: 'flex',
      },
      customPersonaText: { selector: '#fx-ora-cfg-custom-persona', type: 'text', trim: true, defaultValue: '' },
    },
  });
}

export function getOracleAutoCheck() {
  return Boolean(getOracleConfig().autoCheckEnabled);
}

/** 控制中心和神鱼设置页共用此入口，切换时保留其余配置。 */
export async function toggleOracleAutoCheck(btn = null, doc = getHostDoc()) {
  if (btn?.disabled) return;
  if (btn) btn.disabled = true;
  let next;
  try {
    next = await saveOracleConfig({ autoCheckEnabled: !getOracleAutoCheck() });
  } catch {
    showToast('剧情检查设置保存失败', { type: 'error' });
    return;
  } finally {
    if (btn) btn.disabled = false;
  }
  if (doc?.querySelector?.('#fx-ora-cfg-auto')) fillOracleSettingsUI();
  uiHooks.renderOracleView?.();
  return Boolean(next?.autoCheckEnabled);
}

export function syncOracleAutoCheckTip() {
  const doc = getHostDoc();
  const tipEl = doc?.getElementById('fx-ora-autocheck-tip');
  if (!tipEl) return;
  const cfg = getOracleConfig();
  const meta = getOracleChatMeta() || {};
  const show = Boolean(cfg.autoCheckEnabled !== false && !cfg.autoCheckPromptDismissed && meta.autoCheckDoneOnce);
  if (!show) {
    tipEl.style.display = 'none';
    return;
  }
  const interval = Math.max(3, Math.min(30, Number(cfg.autoCheckInterval) || 10));
  const txtEl = doc.getElementById('fx-ora-autocheck-text');
  if (txtEl) txtEl.textContent = `每 ${interval} 楼在 AI 回复结束后自动核对一次剧情。保留可减少偏移，关闭可节省 Token。`;
  tipEl.style.display = '';
}

export function bindOracleAutoCheckTipEvents(disposables = null) {
  const doc = getHostDoc();
  const viewEl = doc?.getElementById('fx-view-oracle');
  if (!viewEl) return;
  if (!disposables?.add) {
    if (fallbackTipStore) fallbackTipStore.dispose();
    fallbackTipStore = new DisposableStore();
  }
  const store = disposables?.add ? disposables : fallbackTipStore;
  store.listen(viewEl, 'click', async (ev) => {
    const tipBtn = asElement(ev.target)?.closest?.('[data-ora-tip]');
    if (!tipBtn || !viewEl.contains(tipBtn)) return;
    ev.stopPropagation();
    const act = tipBtn.getAttribute('data-ora-tip') || '';
    const disable = act === 'disable';
    await saveOracleConfig({ autoCheckPromptDismissed: true, ...(disable ? { autoCheckEnabled: false } : {}) });
    await saveOracleChatMeta({ autoCheckDoneOnce: false });
    const tipEl = doc.getElementById('fx-ora-autocheck-tip');
    if (tipEl) tipEl.style.display = 'none';
    if (act !== 'dismiss') {
      showToast(disable ? '已关闭定期自动检查剧情，可在设置中重新开启' : '已保留定期自动检查剧情', { type: 'info' });
    }
  });
}

export function fillOracleSettingsUI() {
  if (!settingsBinder) settingsBinder = createOracleBinder(fallbackSettingsStore);
  settingsBinder.sync();
}

export function openOracleSettingsView() {
  openOverlayView('set-oracle', {
    beforeSync: fillOracleSettingsUI,
    afterSync: () => settingsBinder?.paintSliders(),
  });
}

export function bindOracleSettingsEvents(disposables = null) {
  const doc = getHostDoc();
  const rootEl = doc?.getElementById('fx-view-set-oracle');
  if (!rootEl) return;
  if (!disposables?.add) {
    if (fallbackSettingsStore) fallbackSettingsStore.dispose();
    fallbackSettingsStore = new DisposableStore();
  }
  const store = disposables?.add ? disposables : fallbackSettingsStore;
  settingsBinder = createOracleBinder(store, doc);
  store.add(() => { settingsBinder = null; });

  // 防止冒泡到遗留 #fx-main-panel 步进委托导致双倍增减
  store.listen(rootEl, 'click', (ev) => {
    if (asElement(ev.target)?.closest?.('.fx-num-up, .fx-num-dn')) ev.stopPropagation();
  });

  const clearBtn = rootEl.querySelector('#fx-ora-btn-clear-logs');
  if (clearBtn) {
    store.listen(clearBtn, 'click', async () => {
      const ok = await confirmDialog({
        title: '清空神鱼记录',
        message: '确定清空当前聊天的故事神鱼记录吗？',
        confirmText: '清空',
        danger: true,
      });
      if (!ok) return;
      await clearOracleLogs();
      await clearOracleUndoStack();
      uiHooks.renderOracleView?.();
      showToast('已清空当前聊天的神鱼记录', { type: 'success' });
    });
  }

  const resetBtn = rootEl.querySelector('#fx-reset-oracle-defaults');
  if (resetBtn) {
    store.listen(resetBtn, 'click', async () => {
      const ok = await confirmDialog({
        title: '恢复默认设置',
        message: '确定将神鱼设置恢复为默认值吗？不会清空当前聊天的神鱼记录。',
        confirmText: '恢复默认',
        danger: true,
      });
      if (!ok) return;
      await saveOracleConfig({ ...DEFAULT_ORACLE_CONFIG });
      settingsBinder?.sync();
      settingsBinder?.paintSliders();
      uiHooks.renderOracleView?.();
      showToast('已恢复默认设置', { type: 'success' });
    });
  }
}
