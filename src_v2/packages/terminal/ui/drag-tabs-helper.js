/**
 * @file drag-tabs-helper.js
 * @description 终端通用交互辅助：横向无滚动条鼠标拖拽/滚轮控制器 + 顶栏气泡菜单动态箭头对齐与展开/收起动画
 */

import { getHostWin, getJQ } from '../core/host-env.js';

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
 * 关闭指定顶栏气泡菜单（支持收起动画或立即隐藏）
 */
export function closeHdrPopover($pop, immediate = false) {
  if (!$pop || !$pop.length) return;
  const el = $pop[0];
  if (el._fxPopCloseTimer) {
    clearTimeout(el._fxPopCloseTimer);
    el._fxPopCloseTimer = null;
  }
  if (immediate) {
    $pop.removeClass('is-open is-closing');
    return;
  }
  if (!$pop.hasClass('is-open')) return;
  $pop.removeClass('is-open').addClass('is-closing');
  el._fxPopCloseTimer = setTimeout(() => {
    el._fxPopCloseTimer = null;
    $pop.removeClass('is-closing');
  }, 155);
}

/**
 * 关闭全部顶栏气泡菜单
 */
export function closeAllHdrPopovers(immediate = false) {
  const p$ = getJQ();
  if (!p$) return;
  p$('.fx-hdr-popover').each(function () {
    closeHdrPopover(p$(this), immediate);
  });
}

/**
 * 切换顶栏右上角气泡菜单，并动态对齐箭头至触发按钮正下方中心
 */
export function toggleHdrPopover($pop, $triggerBtn) {
  const p$ = getJQ();
  if (!p$ || !$pop || !$pop.length || !$triggerBtn || !$triggerBtn.length) return;
  const isOpen = $pop.hasClass('is-open');

  p$('.fx-hdr-popover').each(function () {
    if (this !== $pop[0]) closeHdrPopover(p$(this), false);
  });

  if (isOpen) {
    closeHdrPopover($pop, false);
    return;
  }

  const el = $pop[0];
  if (el._fxPopCloseTimer) {
    clearTimeout(el._fxPopCloseTimer);
    el._fxPopCloseTimer = null;
  }

  const $hdr = $triggerBtn.closest('.fx-header-main');
  if ($hdr.length && $triggerBtn[0].getBoundingClientRect) {
    const hdrRect = $hdr[0].getBoundingClientRect();
    const btnRect = $triggerBtn[0].getBoundingClientRect();
    if (hdrRect.width > 0 && btnRect.width > 0) {
      const centerFromRight = hdrRect.right - (btnRect.left + btnRect.width / 2);
      const popRight = Math.max(8, Math.min(72, Math.round(centerFromRight - 22)));
      const arrowRight = Math.max(10, Math.round(centerFromRight - popRight - 6));
      el.style.setProperty('--pop-right', `${popRight}px`);
      el.style.setProperty('--arrow-right', `${arrowRight}px`);
    }
  }

  $pop.removeClass('is-closing').addClass('is-open');
}
