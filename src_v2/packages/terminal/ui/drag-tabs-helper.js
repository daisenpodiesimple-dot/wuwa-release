/**
 * @file drag-tabs-helper.js
 * @description 终端通用交互辅助：横向拖拽滚动委托至 kit/gestures.js + 群成员搜索过滤（仅保留仍在用的弹窗兼容导出）
 */

import { getJQ } from '../core/host-env.js';

export { bindHorizontalDragScroll } from './kit/gestures.js';
// 保留仍被 api-summary-modals-ui / group-modals-ui / proactive-modals-ui 引用的弹窗导出；
// 冗余的顶栏 Popover 转发垫片已在 R2 清理
export { openFxModal, closeFxModal } from './kit/overlay.js';

/**
 * 为复选成员列表绑定关键字过滤与清除按钮（保留已勾选状态）
 */
export function applyMemberSearchFilter(p$, listSel, query) {
  const jq = p$ || getJQ();
  if (!jq) return;
  const $list = jq(listSel);
  const q = String(query || '').trim().toLowerCase();
  const $items = $list.find('.fx-modal-char');
  $list.find('.fx-member-search-empty').remove();
  if (!$items.length) return;
  let visibleCount = 0;
  $items.each(function () {
    const name = String(jq(this).attr('data-search-name') || '');
    const hit = !q || name.includes(q);
    jq(this).toggle(hit);
    if (hit) visibleCount++;
  });
  if (q && visibleCount === 0) {
    $list.append('<div class="fx-member-search-empty">未找到匹配的联系人</div>');
  }
}

export function resetMemberSearch(p$, inputSel, clearSel, listSel) {
  const jq = p$ || getJQ();
  if (!jq) return;
  jq(inputSel).val('');
  jq(clearSel).hide();
  applyMemberSearchFilter(jq, listSel, '');
}

export function bindMemberSearch(p$, inputSel, clearSel, listSel) {
  const jq = p$ || getJQ();
  if (!jq) return;
  jq(inputSel).on('input', function () {
    const val = String(jq(this).val() || '');
    jq(clearSel).toggle(Boolean(val));
    applyMemberSearchFilter(jq, listSel, val);
  });
  jq(clearSel).on('click', () => {
    resetMemberSearch(jq, inputSel, clearSel, listSel);
    try { jq(inputSel)[0]?.focus(); } catch { /* ignore */ }
  });
}
