/**
 * @file kit/gestures.js
 * @description 终端统一触控/鼠标手势原语：水平切页/右滑返回手势（轴锁定、阈值、防误触区）与横向拖拽滚动容器
 */

import { DisposableStore, asElement } from '../../../../shared/utils/dom.js';
import { getHostWin } from '../../core/host-env.js';

function rafFns() {
  const hw = getHostWin();
  return {
    raf: hw?.requestAnimationFrame || globalThis.requestAnimationFrame || ((fn) => setTimeout(fn, 16)),
    caf: hw?.cancelAnimationFrame || globalThis.cancelAnimationFrame || clearTimeout,
  };
}

/** 入口球、手机退出球和桌面窗口共用，统一区分轻点和拖动。 */
export function attachPointerTranslateDrag({ disposables, handleEl, targetEl, canStart, getStartState, onStartDrag, onFrameMove, onDrop, onTap }) {
  const { raf, caf } = rafFns();
  let [activePointerId, dragState, rafId] = [null, null, 0];
  const cancelRaf = () => { if (rafId) { try { caf(rafId); } catch { /* ignore */ } rafId = 0; } };

  disposables.listen(handleEl, 'pointerdown', (ev) => {
    if ((ev.pointerType === 'mouse' && ev.button !== 0) || activePointerId !== null || (canStart && !canStart(ev))) return;
    activePointerId = ev.pointerId;
    try { handleEl.setPointerCapture?.(ev.pointerId); } catch { /* ignore */ }
    const init = getStartState(ev);
    dragState = { ...init, startX: ev.clientX, startY: ev.clientY, moved: false, curLeft: init.originLeft, curTop: init.originTop };
  });

  disposables.listen(handleEl, 'pointermove', (ev) => {
    if (!dragState || ev.pointerId !== activePointerId) return;
    const [dx, dy] = [ev.clientX - dragState.startX, ev.clientY - dragState.startY];
    if (!dragState.moved) {
      if (Math.abs(dx) <= 4 && Math.abs(dy) <= 4) return;
      dragState.moved = true;
      targetEl.style.willChange = 'transform';
      onStartDrag?.(dragState);
    }
    dragState.curLeft = Math.round(Math.max(dragState.minLeft, Math.min(dragState.originLeft + dx, dragState.maxLeft)));
    dragState.curTop = Math.round(Math.max(dragState.minTop, Math.min(dragState.originTop + dy, dragState.maxTop)));
    if (!rafId) {
      rafId = raf(() => {
        rafId = 0;
        if (!dragState) return;
        targetEl.style.transform = `translate3d(${dragState.curLeft - dragState.originLeft}px, ${dragState.curTop - dragState.originTop}px, 0)`;
        onFrameMove?.(dragState);
      });
    }
  });

  const finishDrag = (ev) => {
    if (!dragState || ev.pointerId !== activePointerId) return;
    const st = dragState;
    dragState = null;
    activePointerId = null;
    cancelRaf();
    try { if (handleEl.hasPointerCapture?.(ev.pointerId)) handleEl.releasePointerCapture(ev.pointerId); } catch { /* ignore */ }
    targetEl.style.willChange = '';
    targetEl.style.transform = '';
    if (st.moved) onDrop(st, ev); else onTap?.(ev);
  };

  disposables.listen(handleEl, 'pointerup', finishDrag);
  disposables.listen(handleEl, 'pointercancel', finishDrag);
  disposables.add(() => { dragState = null; activePointerId = null; cancelRaf(); });
}

/** 双指捏合时面板跟手缩小。松手才提交，手势取消或重新张开则复原。 */
export function bindPinchClose(store, panel, canStart, close) {
  let start = 0, scale = 1;
  const distance = ([a, b]) => Math.hypot(a.clientX - b.clientX, a.clientY - b.clientY);
  const finish = (ev) => {
    if (!start) return;
    start = 0;
    panel.style.scale = '';
    if (ev?.type === 'touchend' && scale <= .72) close();
    scale = 1;
  };
  store.listen(panel, 'touchstart', (ev) => {
    finish();
    const ts = ev.touches;
    if (ts.length !== 2 || !Array.from(ts).every(t => panel.contains(t.target) && !t.target.closest('.fx-header'))) return;
    const span = distance(ts);
    if (span < 88 || !canStart()) return;
    start = span;
    if (ev.cancelable) ev.preventDefault();
  }, { passive: false });
  store.listen(panel, 'touchmove', (ev) => {
    if (!start) return;
    if (ev.touches.length !== 2) return finish();
    if (ev.cancelable) ev.preventDefault();
    scale = Math.max(.5, Math.min(1, distance(ev.touches) / start));
    panel.style.scale = scale;
  }, { passive: false });
  store.listen(panel, 'touchend', finish);
  store.listen(panel, 'touchcancel', finish);
  store.add(finish);
}

export const DEFAULT_NO_SWIPE_SELECTOR =
  'input, textarea, select, [contenteditable="true"], [data-no-swipe], [data-no-swipe="1"], .fx-set-slider, .fx-toggle, .cg-toggle';

export function hasHorizontalScrollAncestor(startEl, stopEl, { checkLeft = false, win = null } = {}) {
  const hw = win || getHostWin();
  let cur = asElement(startEl);
  while (cur && cur !== stopEl) {
    if (cur.scrollWidth > cur.clientWidth + 2 && (!checkLeft || cur.scrollLeft > 2)) {
      if (cur.dataset?.fxScrollable === 'x') return true;
      try {
        const ox = (hw?.getComputedStyle || globalThis.getComputedStyle)?.(cur)?.overflowX || '';
        if (ox === 'auto' || ox === 'scroll' || ox === 'overlay') return true;
      } catch { /* ignore */ }
    }
    cur = cur.parentElement;
  }
  return false;
}

/** 绑定统一 Touch + Mouse 水平滑动手势（支持全宽/边缘右滑返回、左右切页、轴锁定与防误触） */
export function bindSwipeGesture(el, opts = {}) {
  const hostEl = asElement(el);
  if (!hostEl) return () => {};

  const store = new DisposableStore();
  if (opts.disposables?.add) opts.disposables.add(() => store.dispose());

  const hw = opts.win || getHostWin();
  const winTarget = hw && typeof hw.addEventListener === 'function' ? hw : null;
  const direction = opts.direction || 'both';
  const edgeWidth = Number(opts.edgeWidth) || 0;
  const threshold = Number.isFinite(opts.threshold) ? opts.threshold : 48;
  const minFlick = Number.isFinite(opts.minFlickDistance) ? opts.minFlickDistance : 24;
  const velThreshold = Number.isFinite(opts.velocityThreshold) ? opts.velocityThreshold : 0.35;
  const axisLockDist = Number.isFinite(opts.axisLockDistance) ? opts.axisLockDistance : 10;
  const axisRatio = Number.isFinite(opts.axisRatio) ? opts.axisRatio : 1.25;
  const allowMouse = opts.mouse !== false;
  const checkScroll = opts.checkScrollAncestor !== false;
  const onlyLeftScroll = Boolean(opts.onlyCanScrollLeft);
  const blockedSel = opts.noSwipeSelector ? `${DEFAULT_NO_SWIPE_SELECTOR}, ${opts.noSwipeSelector}` : DEFAULT_NO_SWIPE_SELECTOR;

  let st = null;
  let lastEv = null;
  let suppressUntil = 0;
  const readScale = () => Number(opts.getScale?.()) || 1;
  const raf = typeof hw?.requestAnimationFrame === 'function' ? hw.requestAnimationFrame.bind(hw)
    : (typeof globalThis.requestAnimationFrame === 'function' ? globalThis.requestAnimationFrame.bind(globalThis) : null);
  const caf = typeof hw?.cancelAnimationFrame === 'function' ? hw.cancelAnimationFrame.bind(hw)
    : (typeof globalThis.cancelAnimationFrame === 'function' ? globalThis.cancelAnimationFrame.bind(globalThis) : null);
  let moveRafId = 0;
  let pendingMove = null;
  const cancelMoveRaf = () => { pendingMove = null; if (moveRafId && caf) caf(moveRafId); moveRafId = 0; };

  const isBlocked = (tEl) => {
    const t = asElement(tEl);
    if (!t) return false;
    return Boolean(t.closest?.(blockedSel) || (checkScroll && hasHorizontalScrollAncestor(t, hostEl, { checkLeft: onlyLeftScroll, win: hw })));
  };

  const begin = (source, pointerId, clientX, clientY, targetEl, ev) => {
    if (isBlocked(targetEl)) return;
    const scale = readScale();
    if (edgeWidth > 0) {
      const rect = hostEl.getBoundingClientRect?.();
      if ((clientX - (rect ? rect.left : 0)) > edgeWidth * scale) return;
    }
    if (typeof opts.canStart === 'function' && !opts.canStart(ev)) return;
    cancelMoveRaf();
    st = { source, pointerId, x0: clientX, y0: clientY, t0: Date.now(), dx: 0, dy: 0, lock: '', scale };
  };

  const move = (clientX, clientY, ev) => {
    if (!st) return;
    const scale = st.scale;
    const dx = (clientX - st.x0) / scale;
    const dy = (clientY - st.y0) / scale;
    st.dx = dx;
    st.dy = dy;
    if (!st.lock) {
      if (Math.abs(dy) > axisLockDist && Math.abs(dy) >= Math.abs(dx)) { cancelMoveRaf(); st = null; return; }
      if ((direction === 'right' && dx < -axisLockDist) || (direction === 'left' && dx > axisLockDist)) { cancelMoveRaf(); st = null; return; }
      if (Math.abs(dx) > axisLockDist && Math.abs(dx) > Math.abs(dy) * axisRatio) {
        if ((direction === 'right' && dx <= 0) || (direction === 'left' && dx >= 0)) { cancelMoveRaf(); st = null; return; }
        st.lock = 'h';
        opts.onStart?.({ dx, dy, direction: dx > 0 ? 'prev' : 'next' }, ev);
      } else {
        return;
      }
    }
    if (ev.cancelable) ev.preventDefault?.();
    if (!raf) {
      opts.onMove?.(dx, dy, { direction: dx > 0 ? 'prev' : 'next', scale }, ev);
      return;
    }
    pendingMove = { dx, dy, direction: dx > 0 ? 'prev' : 'next', scale, ev };
    if (!moveRafId) {
      moveRafId = raf(() => {
        moveRafId = 0;
        const p = pendingMove;
        pendingMove = null;
        if (p && st?.lock === 'h') opts.onMove?.(p.dx, p.dy, { direction: p.direction, scale: p.scale }, p.ev);
      });
    }
  };

  const end = (clientX, clientY, isCancel, ev) => {
    cancelMoveRaf();
    if (!st) return;
    const cur = st;
    st = null;
    if (cur.lock !== 'h') return;
    const scale = cur.scale;
    const dx = Number.isFinite(clientX) ? (clientX - cur.x0) / scale : cur.dx;
    const dy = Number.isFinite(clientY) ? (clientY - cur.y0) / scale : cur.dy;
    const dt = Math.max(16, Date.now() - cur.t0);
    const vx = Math.abs(dx) / dt;
    const dirOk = direction === 'both' || (direction === 'right' && dx > 0) || (direction === 'left' && dx < 0);
    const committed = !isCancel && dirOk && Math.abs(dx) > Math.abs(dy) * axisRatio &&
      (Math.abs(dx) >= threshold || (Math.abs(dx) >= minFlick && vx >= velThreshold));
    if (cur.source === 'pointer') suppressUntil = Date.now() + 180;
    const dir = dx < 0 ? 'next' : 'prev';
    if (committed) opts.onCommit?.(dir, { dx, dy, vx, dt }, ev);
    else opts.onCancel?.({ dx, dy, vx, dt, canceled: isCancel }, ev);
  };

  store.listen(hostEl, 'pointerdown', (ev) => {
    if (!allowMouse) {
      if (ev.pointerType !== 'touch' || ev.isPrimary === false) return;
    } else {
      if (ev.pointerType === 'touch' && ev.isPrimary === false) return;
      if ((ev.pointerType || 'mouse') === 'mouse' && ev.button !== 0) return;
    }
    begin('pointer', ev.pointerId ?? 0, ev.clientX, ev.clientY, ev.target, ev);
  });
  const onPtrMove = (ev) => {
    if (ev !== lastEv && st?.source === 'pointer' && (ev.pointerId ?? 0) === st.pointerId) {
      lastEv = ev; move(ev.clientX, ev.clientY, ev);
    }
  };
  const onPtrUp = (ev) => {
    if (ev !== lastEv && st?.source === 'pointer' && (ev.pointerId ?? 0) === st.pointerId) {
      lastEv = ev; end(ev.clientX, ev.clientY, ev.type === 'pointercancel', ev);
    }
  };
  ['pointermove', 'pointerup', 'pointercancel'].forEach((t) => {
    const fn = t === 'pointermove' ? onPtrMove : onPtrUp;
    store.listen(hostEl, t, fn);
    if (winTarget && winTarget !== hostEl) store.listen(winTarget, t, fn);
  });

  store.listen(hostEl, 'touchstart', (ev) => {
    if (ev.touches?.length > 1) { end(0, 0, true, ev); return; }
    if (st?.source === 'pointer') return;
    if (!ev.touches || ev.touches.length !== 1) { st = null; return; }
    begin('touch', ev.touches[0].identifier ?? 0, ev.touches[0].clientX, ev.touches[0].clientY, ev.target, ev);
  }, { passive: true });
  store.listen(hostEl, 'touchmove', (ev) => {
    if (!st) return;
    if (st.source === 'pointer') { if (st.lock === 'h' && ev.cancelable) ev.preventDefault?.(); return; }
    if (ev.touches?.length === 1) move(ev.touches[0].clientX, ev.touches[0].clientY, ev);
  }, { passive: false });
  const handleTouchEnd = (ev) => {
    if (st?.source !== 'touch') return;
    const t = ev.changedTouches?.[0];
    end(t?.clientX, t?.clientY, ev.type === 'touchcancel', ev);
  };
  store.listen(hostEl, 'touchend', handleTouchEnd, { passive: true });
  store.listen(hostEl, 'touchcancel', handleTouchEnd, { passive: true });
  store.listen(hostEl, 'click', (ev) => {
    if (Date.now() < suppressUntil) { ev.preventDefault?.(); ev.stopPropagation?.(); suppressUntil = 0; }
  }, true);
  store.add(() => { cancelMoveRaf(); st = null; });
  return () => store.dispose();
}

/** 为横向滚动条绑定鼠标按住拖拽、滚轮横向映射与防误触点击拦截 */
export function bindHorizontalDragScroll(barEl, optsOrDisposables = null) {
  const el = asElement(barEl);
  if (!el || el.dataset?.fxDragBound === '1') return () => {};
  if (el.dataset) el.dataset.fxDragBound = '1';

  const isStore = typeof optsOrDisposables?.add === 'function' && typeof optsOrDisposables?.listen === 'function';
  const opts = isStore ? { disposables: optsOrDisposables } : (optsOrDisposables || {});
  const store = new DisposableStore();
  if (opts.disposables?.add) opts.disposables.add(() => store.dispose());

  const hw = opts.win || getHostWin();
  const winTarget = hw && typeof hw.addEventListener === 'function' ? hw : el;
  const dragThreshold = Number.isFinite(opts.dragThreshold) ? opts.dragThreshold : 4;
  let [isDown, hasDragged, suppressClick, startX, startScroll, lastEv] = [false, false, false, 0, 0, null];
  const raf = typeof hw?.requestAnimationFrame === 'function' ? hw.requestAnimationFrame.bind(hw)
    : (typeof globalThis.requestAnimationFrame === 'function' ? globalThis.requestAnimationFrame.bind(globalThis) : null);
  const caf = typeof hw?.cancelAnimationFrame === 'function' ? hw.cancelAnimationFrame.bind(hw)
    : (typeof globalThis.cancelAnimationFrame === 'function' ? globalThis.cancelAnimationFrame.bind(globalThis) : null);
  let dragRafId = 0, pendingScrollLeft = null;
  const cancelDragRaf = () => { pendingScrollLeft = null; if (dragRafId && caf) caf(dragRafId); dragRafId = 0; };

  store.listen(el, 'wheel', (ev) => {
    if (Math.abs(ev.deltaY) <= Math.abs(ev.deltaX)) return;
    if (el.clientWidth > 0 || el.scrollWidth > 0) {
      if (el.scrollWidth <= el.clientWidth + 1) return;
      const maxScroll = el.scrollWidth - el.clientWidth;
      if ((ev.deltaY < 0 && el.scrollLeft <= 0) || (ev.deltaY > 0 && el.scrollLeft >= maxScroll - 1)) return;
      el.scrollLeft = Math.max(0, Math.min(maxScroll, el.scrollLeft + ev.deltaY));
    } else {
      el.scrollLeft += ev.deltaY;
    }
    ev.preventDefault?.();
    opts.onScroll?.(el.scrollLeft);
  }, { passive: false });
  store.listen(el, 'pointerdown', (ev) => {
    if (ev.button !== 0 && ev.pointerType === 'mouse') return;
    cancelDragRaf();
    isDown = true; hasDragged = false; startX = ev.clientX; startScroll = el.scrollLeft;
  });
  const onMove = (ev) => {
    if (ev === lastEv || !isDown) return;
    lastEv = ev;
    const dx = ev.clientX - startX;
    if (!hasDragged && Math.abs(dx) > dragThreshold) { hasDragged = true; el.classList?.add('is-dragging'); }
    if (hasDragged) {
      const targetLeft = startScroll - dx;
      if (!raf) { el.scrollLeft = targetLeft; opts.onScroll?.(el.scrollLeft); return; }
      pendingScrollLeft = targetLeft;
      if (!dragRafId) {
        dragRafId = raf(() => {
          dragRafId = 0;
          if (pendingScrollLeft !== null && isDown) { el.scrollLeft = pendingScrollLeft; opts.onScroll?.(el.scrollLeft); }
          pendingScrollLeft = null;
        });
      }
    }
  };
  const onUp = (ev) => {
    if (ev === lastEv || !isDown) return;
    lastEv = ev; isDown = false;
    const finalLeft = pendingScrollLeft;
    cancelDragRaf();
    if (hasDragged) {
      if (finalLeft !== null) { el.scrollLeft = finalLeft; opts.onScroll?.(el.scrollLeft); }
      el.classList?.remove('is-dragging'); suppressClick = true; hasDragged = false;
      setTimeout(() => { suppressClick = false; }, 60);
    }
  };
  ['pointermove', 'pointerup', 'pointercancel'].forEach((t) => {
    const fn = t === 'pointermove' ? onMove : onUp;
    store.listen(el, t, fn);
    if (winTarget && winTarget !== el) store.listen(winTarget, t, fn);
  });
  store.listen(el, 'dragstart', (ev) => ev.preventDefault?.());
  store.listen(el, 'click', (ev) => {
    if (suppressClick) { ev.preventDefault?.(); ev.stopPropagation?.(); suppressClick = false; }
  }, true);
  store.add(() => {
    cancelDragRaf();
    isDown = false; hasDragged = false; el.classList?.remove('is-dragging');
    if (el.dataset) delete el.dataset.fxDragBound;
  });
  return () => store.dispose();
}
