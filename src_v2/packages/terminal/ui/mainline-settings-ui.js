/**
 * @file mainline-settings-ui.js
 * @description 飞讯设置内「正文联动」分组渲染与独立「剧情.约定」监视器交互
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { getJQ, apiGetVariables } from '../core/host-env.js';
import { parsePlotAppointments } from '../core/mainline-time.js';
import {
  syncMainlineWorldbookToggle,
  triggerCheckpointNow,
} from '../core/mainline-coordinator.js';
import { renderAllMainlineSmsCards } from '../core/mainline-sms-cards.js';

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
    .map((appt) => {
      return `<div class="fx-ml-cp-item" data-cp-id="${escHtml(appt.key)}">
        <div class="fx-ml-cp-main">
          <div class="fx-ml-cp-top"><b>${escHtml(appt.targetRaw || appt.key)}</b><span>${escHtml(appt.dueTimeStr || '时间待定')}</span></div>
          <div class="fx-ml-cp-intent">${escHtml(appt.detail || '')}</div>
        </div>
        <div class="fx-ml-cp-ops">
          <button type="button" class="fx-set-btn acc" data-cp-action="trigger" data-cp-id="${escHtml(appt.key)}">立即触发</button>
        </div>
      </div>`;
    })
    .join('');
  $list.html(html);
}

export function fillMainlineSettingsUI(p$, cfg) {
  const ml = cfg?.mainline_linkage || {};
  p$('#fx-cfg-ml-enabled').prop('checked', ml.enabled !== false);
  p$('#fx-cfg-ml-aitrigger').prop('checked', ml.allow_ai_trigger !== false);
  p$('#fx-cfg-ml-card').prop('checked', ml.inline_card !== false);
  renderCheckpointsMonitor();
}

export function readMainlineSettingsFromDOM(p$) {
  return {
    enabled: p$('#fx-cfg-ml-enabled').is(':checked'),
    allow_ai_trigger: p$('#fx-cfg-ml-aitrigger').is(':checked'),
    inline_card: p$('#fx-cfg-ml-card').is(':checked'),
  };
}

export function bindMainlineSettingsEvents(p$, { saveSettings }) {
  p$('#fx-cfg-ml-enabled').on('change', async function () {
    const enabled = p$(this).is(':checked');
    await saveSettings({ mainline_linkage: readMainlineSettingsFromDOM(p$) });
    await syncMainlineWorldbookToggle(enabled);
  });

  p$('#fx-cfg-ml-aitrigger').on('change', async () => {
    await saveSettings({ mainline_linkage: readMainlineSettingsFromDOM(p$) });
  });

  p$('#fx-cfg-ml-card').on('change', async () => {
    await saveSettings({ mainline_linkage: readMainlineSettingsFromDOM(p$) });
    renderAllMainlineSmsCards(true);
  });

  p$('#fx-ml-checkpoints-list').on('click', '[data-cp-action]', async function (e) {
    e.preventDefault();
    e.stopPropagation();
    const act = p$(this).attr('data-cp-action');
    const id = p$(this).attr('data-cp-id');
    if (!id) return;
    if (act === 'trigger') await triggerCheckpointNow(id);
  });
}
