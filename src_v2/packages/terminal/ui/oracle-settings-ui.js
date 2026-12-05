/**
 * @file oracle-settings-ui.js
 * @description 神鱼设置独立二级页（巡检状态监视框、频率、楼数、聊天上下文条数、章节范围、人格与首次自动检查提示框）
 */

import { getJQ, notify, hostConfirm, apiGetLastMessageId } from '../core/host-env.js';
import { uiHooks } from '../core/state.js';
import {
  getOracleConfig,
  saveOracleConfig,
  clearOracleLogs,
  getOracleChatMeta,
  saveOracleChatMeta,
} from '../core/oracle-engine.js';
import { clearOracleUndoStack } from '../core/oracle-mvu-patch.js';
import { openOverlayView } from './shell-layout.js';
import { fxPaintSliders, bindNumEdit } from './settings-modals-ui.js';

function renderOracleMonitor(p$, cfg) {
  const $mon = p$('#fx-ora-monitor');
  if (!$mon.length) return;
  const curFloor = Math.max(0, apiGetLastMessageId());
  const meta = getOracleChatMeta() || {};
  const lastFloor = Number(meta.lastAutoFloor) || 0;
  const interval = Math.max(3, Math.min(30, Number(cfg.autoCheckInterval) || 10));
  const lastText = lastFloor > 0 ? `第 ${lastFloor} 楼` : '尚未检查';
  const nextText =
    cfg.autoCheckEnabled === false
      ? '已关闭自动检查'
      : `第 ${Math.max(3, lastFloor + interval)} 楼`;
  $mon.html(
    `<span class="mm-k">当前楼层</span><b>第 ${curFloor} 楼</b><span class="mm-sep">·</span>` +
    `<span class="mm-k">上次检查</span><b>${lastText}</b><br>` +
    `<span class="mm-k">下次检查</span><b>${nextText}</b>`
  );
}

export function syncOracleAutoCheckTip() {
  const p$ = getJQ();
  if (!p$) return;
  const $tip = p$('#fx-ora-autocheck-tip');
  if (!$tip.length) return;
  const cfg = getOracleConfig();
  const meta = getOracleChatMeta() || {};
  const show = Boolean(
    cfg.autoCheckEnabled !== false &&
    !cfg.autoCheckPromptDismissed &&
    meta.autoCheckDoneOnce
  );
  if (!show) {
    $tip.hide();
    return;
  }
  const interval = Math.max(3, Math.min(30, Number(cfg.autoCheckInterval) || 10));
  p$('#fx-ora-autocheck-text').text(
    `每 ${interval} 楼在 AI 回复结束后自动核对一次剧情。保留可减少偏移，关闭可节省 Token。`
  );
  $tip.show();
}

export function bindOracleAutoCheckTipEvents() {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-view-oracle').on('click', '[data-ora-tip]', async function (e) {
    e.stopPropagation();
    const act = p$(this).attr('data-ora-tip');
    const disable = act === 'disable';
    await saveOracleConfig({
      autoCheckPromptDismissed: true,
      ...(disable ? { autoCheckEnabled: false } : {}),
    });
    await saveOracleChatMeta({ autoCheckDoneOnce: false });
    p$('#fx-ora-autocheck-tip').hide();
    if (act !== 'dismiss') {
      notify('info', disable ? '已关闭定期自动检查剧情，可在设置中重新开启' : '已保留定期自动检查剧情', undefined, '故事神鱼');
    }
  });
}

export function fillOracleSettingsUI() {
  const p$ = getJQ();
  if (!p$) return;
  const cfg = getOracleConfig();
  p$('#fx-ora-cfg-auto').prop('checked', cfg.autoCheckEnabled !== false);
  p$('#fx-ora-cfg-interval').val(cfg.autoCheckInterval ?? 10);
  p$('#val-orainterval').val(cfg.autoCheckInterval ?? 10);
  p$('#fx-ora-cfg-floors').val(cfg.recentFloors ?? 5);
  p$('#val-orafloors').val(cfg.recentFloors ?? 5);
  p$('#fx-ora-cfg-history').val(cfg.oracleHistoryCount ?? 6);
  p$('#val-orahistory').val(cfg.oracleHistoryCount ?? 6);
  p$('#fx-ora-cfg-win').val(String(cfg.versionWindow === 2 ? 2 : 1));
  const pid = cfg.personaId || 'leviathan';
  p$('#fx-ora-cfg-persona').val(pid);
  p$('#fx-ora-cfg-custom-persona').val(cfg.customPersonaText || '');
  p$('#fx-ora-custom-persona-row').toggle(pid === 'custom');
  renderOracleMonitor(p$, cfg);
}

export function openOracleSettingsView() {
  openOverlayView('set-oracle', {
    beforeSync: fillOracleSettingsUI,
    afterSync: fxPaintSliders,
  });
}

async function persistOracleSettingsFromUI() {
  const p$ = getJQ();
  if (!p$) return;
  const interval = Math.max(3, Math.min(30, parseInt(p$('#fx-ora-cfg-interval').val(), 10) || 10));
  const rawFloors = parseInt(p$('#fx-ora-cfg-floors').val(), 10);
  const recentFloors = Number.isFinite(rawFloors) ? Math.max(0, Math.min(10, rawFloors)) : 5;
  const rawHistory = parseInt(p$('#fx-ora-cfg-history').val(), 10);
  const oracleHistoryCount = Number.isFinite(rawHistory) ? Math.max(0, Math.min(30, rawHistory)) : 6;
  const versionWindow = parseInt(p$('#fx-ora-cfg-win').val(), 10) === 2 ? 2 : 1;
  const personaId = String(p$('#fx-ora-cfg-persona').val() || 'leviathan');
  const customPersonaText = String(p$('#fx-ora-cfg-custom-persona').val() || '').trim();

  const saved = await saveOracleConfig({
    autoCheckEnabled: p$('#fx-ora-cfg-auto').is(':checked'),
    autoCheckInterval: interval,
    recentFloors,
    oracleHistoryCount,
    versionWindow,
    personaId,
    customPersonaText,
  });
  renderOracleMonitor(p$, saved);
  uiHooks.renderOracleView?.();
}

export function bindOracleSettingsEvents() {
  const p$ = getJQ();
  if (!p$) return;

  bindNumEdit('fx-ora-cfg-interval', 'val-orainterval', 3, 30, false);
  bindNumEdit('fx-ora-cfg-floors', 'val-orafloors', 0, 10, false);
  bindNumEdit('fx-ora-cfg-history', 'val-orahistory', 0, 30, false);

  const $view = p$('#fx-view-set-oracle');
  $view
    .on('change', '#fx-ora-cfg-auto, #fx-ora-cfg-interval, #val-orainterval, #fx-ora-cfg-floors, #val-orafloors, #fx-ora-cfg-history, #val-orahistory, #fx-ora-cfg-win', () => {
      persistOracleSettingsFromUI().catch(() => {});
    })
    .on('change', '#fx-ora-cfg-persona', function () {
      const pid = String(p$(this).val() || 'leviathan');
      p$('#fx-ora-custom-persona-row').toggle(pid === 'custom');
      persistOracleSettingsFromUI().catch(() => {});
    })
    .on('change', '#fx-ora-cfg-custom-persona', () => {
      persistOracleSettingsFromUI().catch(() => {});
    })
    .on('click', '#fx-ora-btn-clear-logs', async () => {
      if (!hostConfirm('确定清空当前聊天的故事神鱼记录吗？')) return;
      await clearOracleLogs();
      await clearOracleUndoStack();
      uiHooks.renderOracleView?.();
      notify('success', '已清空当前聊天的神鱼记录', undefined, '故事神鱼');
    });
}
