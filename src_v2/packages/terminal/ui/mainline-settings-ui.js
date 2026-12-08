/**
 * @file mainline-settings-ui.js
 * @description 飞讯设置内「正文联动」分组渲染与独立「剧情.约定」监视器交互
 */

import { escHtml, DisposableStore } from '../../../shared/utils/dom.js';
import { getHostDoc, getJQ, apiGetVariables } from '../core/host-env.js';
import { getFxGlobalConfig } from '../core/storage-config.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { parsePlotAppointments } from '../core/mainline-time.js';
import {
  syncMainlineWorldbookToggle,
  triggerCheckpointNow,
} from '../core/mainline-coordinator.js';
import { renderAllMainlineSmsCards } from '../core/mainline-sms-cards.js';
import { createSettingsBinder } from './kit/settings-form.js';

let activeMainlineStore = null;

/** 渲染待履行「剧情.约定」检查点列表 */
export function renderCheckpointsMonitor() {
  const p$ = getJQ();
  if (!p$) return;
  const $list = p$('#fx-ml-checkpoints-list');
  if (!$list.length) return;

  const statData = apiGetVariables({ type: 'message', message_id: -1 })?.stat_data || null;
  const list = parsePlotAppointments(statData).filter((a) => a.status === '待履行');
  if (!list.length) {
    $list.html('<div class="fx-ml-cp-empty">暂无待履行约定</div>');
    return;
  }

  const html = list
    .map(
      (appt) => `<div class="fx-ml-cp-item" data-cp-id="${escHtml(appt.key)}">
        <div class="fx-ml-cp-main">
          <div class="fx-ml-cp-top"><b>${escHtml(appt.targetRaw || appt.key)}</b><span>${escHtml(appt.dueTimeStr || '时间待定')}</span></div>
          <div class="fx-ml-cp-intent">${escHtml(appt.detail || '')}</div>
        </div>
        <div class="fx-ml-cp-ops">
          <button type="button" class="fx-set-btn acc" data-cp-action="trigger" data-cp-id="${escHtml(appt.key)}">立即触发</button>
        </div>
      </div>`
    )
    .join('');
  $list.html(html);
}

/** 回填正文联动开关并刷新检查点 */
export function fillMainlineSettingsUI(p$, cfg) {
  const ml = cfg?.mainline_linkage || {};
  p$('#fx-cfg-ml-enabled').prop('checked', ml.enabled !== false);
  p$('#fx-cfg-ml-aitrigger').prop('checked', ml.allow_ai_trigger !== false);
  p$('#fx-cfg-ml-card').prop('checked', ml.inline_card !== false);
  renderCheckpointsMonitor();
}

/** 读取当前正文联动开关状态 */
export function readMainlineSettingsFromDOM(p$) {
  return {
    enabled: p$('#fx-cfg-ml-enabled').is(':checked'),
    allow_ai_trigger: p$('#fx-cfg-ml-aitrigger').is(':checked'),
    inline_card: p$('#fx-cfg-ml-card').is(':checked'),
  };
}

/** 使用声明式表单绑定器绑定正文联动设置与检查点触发事件 */
export function bindMainlineSettingsEvents(p$, { saveSettings, disposables = null } = {}) {
  const doc = getHostDoc();
  activeMainlineStore?.dispose();
  const store = new DisposableStore();
  activeMainlineStore = store;
  if (disposables?.add) disposables.add(() => store.dispose());
  else registerRuntimeResettable('terminal:mainline-settings', () => { activeMainlineStore?.dispose(); activeMainlineStore = null; }, { scope: 'teardown' });
  store.add(() => { if (activeMainlineStore === store) activeMainlineStore = null; });

  const mlCardEl = doc?.getElementById?.('fx-cfg-ml-enabled')?.closest?.('.fx-set-card') || null;
  createSettingsBinder({
    root: mlCardEl,
    doc,
    disposables: store,
    load: () => {
      const ml = getFxGlobalConfig().mainline_linkage || {};
      return {
        enabled: ml.enabled !== false,
        allow_ai_trigger: ml.allow_ai_trigger !== false,
        inline_card: ml.inline_card !== false,
      };
    },
    save: async (next, changedKey) => {
      await saveSettings({
        mainline_linkage: {
          enabled: Boolean(next.enabled),
          allow_ai_trigger: Boolean(next.allow_ai_trigger),
          inline_card: Boolean(next.inline_card),
        },
      });
      if (changedKey === 'enabled') await syncMainlineWorldbookToggle(Boolean(next.enabled));
      if (changedKey === 'inline_card') renderAllMainlineSmsCards(true);
    },
    fields: {
      enabled: { type: 'checkbox', selector: '#fx-cfg-ml-enabled', defaultValue: true },
      allow_ai_trigger: { type: 'checkbox', selector: '#fx-cfg-ml-aitrigger', defaultValue: true },
      inline_card: { type: 'checkbox', selector: '#fx-cfg-ml-card', defaultValue: true },
    },
  });

  const cpListEl = doc?.getElementById?.('fx-ml-checkpoints-list');
  if (cpListEl) {
    store.listen(cpListEl, 'click', async (ev) => {
      const btn = ev.target?.closest?.('[data-cp-action]');
      if (!btn || !cpListEl.contains(btn)) return;
      ev.preventDefault();
      ev.stopPropagation();
      const id = btn.getAttribute('data-cp-id');
      if (id && btn.getAttribute('data-cp-action') === 'trigger') await triggerCheckpointNow(id);
    });
  }
}
