/**
 * @file chat-rel-bar-ui.js
 * @description 飞讯私聊顶栏三轴关系展示条、变动缩放脉冲动画与轻量浮动胶囊提示
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { getJQ } from '../core/host-env.js';
import { uiState } from '../core/state.js';
import { getDisplayName } from '../core/time-quote.js';
import { getCharRelationSnapshot } from '../core/relation-sync.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';

let relToastTimer = null;
const chipBumpTimers = new Set();

export function clearChatRelBarTimers() {
  if (relToastTimer) {
    clearTimeout(relToastTimer);
    relToastTimer = null;
  }
  for (const tid of chipBumpTimers) {
    clearTimeout(tid);
  }
  chipBumpTimers.clear();
  const p$ = getJQ();
  if (p$) {
    p$('#fx-rel-toast').removeClass('is-show');
    p$('#fx-header-rel-bar .fx-rel-chip').removeClass('fx-rel-bump-up fx-rel-bump-down');
  }
}

function buildToastHtml(charKey, delta, isRollback, cappedAxes) {
  const rows = [];
  if (delta) {
    const items = [
      ['好感', Math.trunc(Number(delta.fav) || 0)],
      ['信任', Math.trunc(Number(delta.trust) || 0)],
      ['亲密', Math.trunc(Number(delta.intimacy) || 0)],
    ].filter(([, v]) => v !== 0);
    if (items.length > 0) {
      const prefix = isRollback ? '<span class="fx-rel-toast-prefix">已回退</span>' : '';
      const chips = items
        .map(([label, val]) => {
          const cls = val > 0 ? 'is-up' : 'is-down';
          const sign = val > 0 ? '+' : '';
          return `<span class="fx-rel-toast-item ${cls}">${escHtml(label)} ${sign}${val}</span>`;
        })
        .join('');
      rows.push(`<div class="fx-rel-toast-row">${prefix}${chips}</div>`);
    }
  }
  if (!isRollback && Array.isArray(cappedAxes) && cappedAxes.length > 0) {
    const charName = escHtml(getDisplayName(charKey));
    const axisText = escHtml(cappedAxes.join('、'));
    rows.push(`<div class="fx-rel-toast-cap">今日和${charName}飞讯聊天的${axisText}上升已达到上限</div>`);
  }
  return rows.join('');
}

export function updateChatRelBarUI(charKey, delta = null, isRollback = false, cappedAxes = []) {
  registerRuntimeResettable('terminal:chat-rel-bar', clearChatRelBarTimers);
  const p$ = getJQ();
  if (!p$) return;
  const $bar = p$('#fx-header-rel-bar');
  if (!$bar.length) return;

  if (!charKey || uiState.currentChatChar !== charKey || String(charKey).startsWith('group_')) {
    if (!uiState.currentChatChar || String(uiState.currentChatChar).startsWith('group_')) {
      $bar.hide();
    }
    return;
  }

  const snap = getCharRelationSnapshot(charKey);
  if (!snap) {
    $bar.hide();
    return;
  }

  const tipLines = [];
  if (snap.relationTag) tipLines.push(`关系定位：${snap.relationTag}`);
  if (snap.attitude) tipLines.push(`对主角的态度：${snap.attitude}`);
  $bar.attr('title', tipLines.join('\n')).css('display', 'flex');
  const map = { fav: snap.fav, trust: snap.trust, intimacy: snap.intimacy };
  for (const axis of ['fav', 'trust', 'intimacy']) {
    const $chip = $bar.find(`.fx-rel-chip[data-rel-axis="${axis}"]`);
    $chip.find('.fx-rel-val').text(String(map[axis]));
    const dv = delta ? Math.trunc(Number(delta[axis]) || 0) : 0;
    if (dv !== 0) {
      const cls = dv > 0 ? 'fx-rel-bump-up' : 'fx-rel-bump-down';
      $chip.removeClass('fx-rel-bump-up fx-rel-bump-down');
      if ($chip[0]) void $chip[0].offsetWidth;
      $chip.addClass(cls);
      const bumpTid = setTimeout(() => {
        chipBumpTimers.delete(bumpTid);
        $chip.removeClass(cls);
      }, 700);
      chipBumpTimers.add(bumpTid);
    }
  }

  const hasCap = !isRollback && Array.isArray(cappedAxes) && cappedAxes.length > 0;
  const toastHtml = buildToastHtml(charKey, delta, isRollback, cappedAxes);
  if (toastHtml) {
    const $toast = p$('#fx-rel-toast');
    if ($toast.length) {
      if (relToastTimer) {
        clearTimeout(relToastTimer);
        relToastTimer = null;
      }
      $toast.html(toastHtml).removeClass('is-show');
      if ($toast[0]) void $toast[0].offsetWidth;
      $toast.addClass('is-show');
      relToastTimer = setTimeout(() => {
        $toast.removeClass('is-show');
        relToastTimer = null;
      }, hasCap ? 3800 : 2600);
    }
  }
}
