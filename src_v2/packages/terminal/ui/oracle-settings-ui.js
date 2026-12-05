/**
 * @file oracle-settings-ui.js
 * @description 神鱼设置独立二级页（巡检频率、读取楼数、聊天上下文条数、章节范围、说话人格与清空记录）
 */

import { getJQ, notify, hostConfirm } from '../core/host-env.js';
import { uiHooks } from '../core/state.js';
import {
  getOracleConfig,
  saveOracleConfig,
  clearOracleLogs,
} from '../core/oracle-engine.js';
import { clearOracleUndoStack } from '../core/oracle-mvu-patch.js';
import { openOverlayView } from './shell-layout.js';
import { fxPaintSliders, bindNumEdit } from './settings-modals-ui.js';

export function fillOracleSettingsUI() {
  const p$ = getJQ();
  if (!p$) return;
  const cfg = getOracleConfig();
  p$('#fx-ora-cfg-auto').prop('checked', cfg.autoCheckEnabled !== false);
  p$('#fx-ora-cfg-interval').val(cfg.autoCheckInterval ?? 10);
  p$('#val-orainterval').val(cfg.autoCheckInterval ?? 10);
  p$('#fx-ora-cfg-floors').val(cfg.recentFloors ?? 5);
  p$('#val-orafloors').val(cfg.recentFloors ?? 5);
  p$('#fx-ora-cfg-history').val(cfg.oracleHistoryCount ?? 8);
  p$('#val-orahistory').val(cfg.oracleHistoryCount ?? 8);
  p$('#fx-ora-cfg-win').val(String(cfg.versionWindow === 2 ? 2 : 1));
  const pid = cfg.personaId || 'leviathan';
  p$('#fx-ora-cfg-persona').val(pid);
  p$('#fx-ora-cfg-custom-persona').val(cfg.customPersonaText || '');
  p$('#fx-ora-custom-persona-row').toggle(pid === 'custom');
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
  const oracleHistoryCount = Number.isFinite(rawHistory) ? Math.max(0, Math.min(30, rawHistory)) : 8;
  const versionWindow = parseInt(p$('#fx-ora-cfg-win').val(), 10) === 2 ? 2 : 1;
  const personaId = String(p$('#fx-ora-cfg-persona').val() || 'leviathan');
  const customPersonaText = String(p$('#fx-ora-cfg-custom-persona').val() || '').trim();

  await saveOracleConfig({
    autoCheckEnabled: p$('#fx-ora-cfg-auto').is(':checked'),
    autoCheckInterval: interval,
    recentFloors,
    oracleHistoryCount,
    versionWindow,
    personaId,
    customPersonaText,
  });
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
