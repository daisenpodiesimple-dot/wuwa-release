/**
 * @file drag-tabs-helper.js
 * @description 终端通用交互辅助：横向无滚动条鼠标拖拽/滚轮控制器 + 顶栏气泡菜单动态箭头对齐与展开/收起动画
 */

import { getHostWin, getJQ } from '../core/host-env.js';
export {
  closeHdrPopover,
  openFxModal,
  closeFxModal,
  closeAllHdrPopovers,
  toggleHdrPopover,
} from './kit/overlay.js';

/**
 * 为横向滚动容器绑定鼠标按住拖拽、滚轮横向滚动与拖拽防误触点击拦截
 * @param {HTMLElement | null} barEl
 * @param {import('../../../shared/utils/dom.js').DisposableStore | null} [disposables]
 */
export function bindHorizontalDragScroll(barEl, disposables = null) {
  if (!barEl || barEl.dataset.fxDragBound === '1') return;
  barEl.dataset.fxDragBound = '1';
  const hw = getHostWin() || window;

  let isPointerDown = false;
  let hasDragged = false;
  let suppressClick = false;
  let startX = 0;
  let startScroll = 0;

  const onWheel = (ev) => {
    const e = /** @type {WheelEvent} */ (ev);
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      barEl.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  };

  const detachMove = () => {
    hw.removeEventListener('pointermove', onPointerMove);
    hw.removeEventListener('pointerup', onPointerUp);
    hw.removeEventListener('pointercancel', onPointerUp);
  };

  function onPointerMove(e) {
    if (!isPointerDown) return;
    const dx = e.clientX - startX;
    if (!hasDragged && Math.abs(dx) > 4) {
      hasDragged = true;
      barEl.classList.add('is-dragging');
    }
    if (hasDragged) {
      barEl.scrollLeft = startScroll - dx;
    }
  }

  function onPointerUp() {
    if (!isPointerDown) return;
    isPointerDown = false;
    detachMove();
    if (hasDragged) {
      barEl.classList.remove('is-dragging');
      suppressClick = true;
      hasDragged = false;
      setTimeout(() => {
        suppressClick = false;
      }, 60);
    }
  }

  const onPointerDown = (ev) => {
    const e = /** @type {PointerEvent} */ (ev);
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    isPointerDown = true;
    hasDragged = false;
    startX = e.clientX;
    startScroll = barEl.scrollLeft;
    hw.addEventListener('pointermove', onPointerMove);
    hw.addEventListener('pointerup', onPointerUp);
    hw.addEventListener('pointercancel', onPointerUp);
  };

  const onDragStart = (e) => e.preventDefault();
  const onClickCapture = (e) => {
    if (suppressClick) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick = false;
    }
  };

  barEl.addEventListener('wheel', onWheel, { passive: false });
  barEl.addEventListener('pointerdown', onPointerDown);
  barEl.addEventListener('dragstart', onDragStart);
  barEl.addEventListener('click', onClickCapture, true);

  if (disposables) {
    disposables.add(() => {
      detachMove();
      barEl.removeEventListener('wheel', onWheel);
      barEl.removeEventListener('pointerdown', onPointerDown);
      barEl.removeEventListener('dragstart', onDragStart);
      barEl.removeEventListener('click', onClickCapture, true);
      delete barEl.dataset.fxDragBound;
    });
  }
}

/**
 * 为复选成员列表绑定关键字过滤与清除按钮（保留已勾选状态）
 */
export function applyMemberSearchFilter(p$, listSel, query) {
  const $list = p$(listSel);
  const q = String(query || '').trim().toLowerCase();
  const $items = $list.find('.fx-modal-char');
  $list.find('.fx-member-search-empty').remove();
  if (!$items.length) return;
  let visibleCount = 0;
  $items.each(function () {
    const name = String(p$(this).attr('data-search-name') || '');
    const hit = !q || name.includes(q);
    p$(this).toggle(hit);
    if (hit) visibleCount++;
  });
  if (q && visibleCount === 0) {
    $list.append('<div class="fx-member-search-empty">未找到匹配的联系人</div>');
  }
}

export function resetMemberSearch(p$, inputSel, clearSel, listSel) {
  p$(inputSel).val('');
  p$(clearSel).hide();
  applyMemberSearchFilter(p$, listSel, '');
}

export function bindMemberSearch(p$, inputSel, clearSel, listSel) {
  p$(inputSel).on('input', function () {
    const val = String(p$(this).val() || '');
    p$(clearSel).toggle(Boolean(val));
    applyMemberSearchFilter(p$, listSel, val);
  });
  p$(clearSel).on('click', () => {
    resetMemberSearch(p$, inputSel, clearSel, listSel);
    try { p$(inputSel)[0]?.focus(); } catch { /* ignore */ }
  });
}
