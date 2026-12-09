/**
 * @file interaction-utils.js
 * @description 桌面鼠标惯性横滑、滚轮横滚与酒馆防手势穿透防火墙
 */

import { getHostWin } from '../core/host-env.js';

const TOUCH_EVENTS = ['touchstart', 'touchmove', 'touchend', 'touchcancel'];
const SWIPED_EVENTS = ['swiped', 'swiped-left', 'swiped-right', 'swiped-up', 'swiped-down'];

function getRafHost(shadowRoot) {
  const docWin = shadowRoot?.ownerDocument?.defaultView;
  if (docWin && typeof docWin.requestAnimationFrame === 'function') return docWin;
  const host = getHostWin();
  if (host && typeof host.requestAnimationFrame === 'function') return host;
  return typeof globalThis !== 'undefined' ? globalThis : null;
}

/**
 * 为全屏对话框挂载防酒馆侧栏/切回复穿透防火墙
 */
export function applyDialogSwipeShield(dialogEl, disposables) {
  if (!dialogEl || !disposables) return;
  dialogEl.setAttribute('data-swipe-ignore', 'true');
  dialogEl.setAttribute('data-swipe-threshold', '999999');
  dialogEl.setAttribute('data-swipe-timeout', '1');
  dialogEl.classList.add('swipe-ignore');

  const stopTouch = (e) => {
    e?.stopPropagation?.();
  };
  const stopSwiped = (e) => {
    e?.stopPropagation?.();
    e?.stopImmediatePropagation?.();
  };

  for (const ev of TOUCH_EVENTS) {
    disposables.listen(dialogEl, ev, stopTouch, { passive: true });
  }
  for (const ev of SWIPED_EVENTS) {
    disposables.listen(dialogEl, ev, stopSwiped);
  }
}

/**
 * 桌面鼠标拖拽横滑 + 橡皮筋回弹 + 惯性滑动 + 滚轮横滚
 * 注意：仅对 `e.pointerType === 'mouse'` 启用拖拽，触屏设备走浏览器原生丝滑滚动
 */
export function wireHorizontalDrag(rail, shadowRoot, isReducedMotion, disposables) {
  if (!rail || !shadowRoot || !disposables) return () => {};
  const rafWin = getRafHost(shadowRoot);
  const reqRaf = typeof rafWin?.requestAnimationFrame === 'function' ? (fn) => rafWin.requestAnimationFrame(fn) : null;
  const cancelRaf = typeof rafWin?.cancelAnimationFrame === 'function' ? (id) => rafWin.cancelAnimationFrame(id) : null;

  let start = null;
  let prevX = 0;
  let prevT = 0;
  let velocity = 0;
  let moved = false;
  let rafId = 0;
  let suppressNextClick = false;

  const stopInertia = () => {
    if (rafId) {
      cancelRaf?.(rafId);
      rafId = 0;
    }
  };

  const bar = shadowRoot.querySelector('.bar');
  let trackRaf = 0;
  const updateScrollTrack = () => {
    trackRaf = 0;
    if (!bar) return;
    const max = Math.max(0, rail.scrollWidth - rail.clientWidth);
    const pct = max ? (100 * rail.scrollLeft) / max : 0;
    bar.style.setProperty('--at', `${pct.toFixed(2)}%`);
  };
  const scheduleTrack = () => {
    if (!reqRaf) { updateScrollTrack(); return; }
    if (!trackRaf) trackRaf = reqRaf(updateScrollTrack);
  };

  disposables.listen(rail, 'scroll', scheduleTrack, { passive: true });
  disposables.add(() => { if (trackRaf) { cancelRaf?.(trackRaf); trackRaf = 0; } });
  updateScrollTrack();

  disposables.listen(rail, 'pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if (rail.scrollWidth <= rail.clientWidth + 2) return;
    stopInertia();
    suppressNextClick = false;
    start = { x: e.clientX, y: e.clientY, left: rail.scrollLeft, id: e.pointerId };
    prevX = e.clientX;
    prevT = performance.now();
    moved = false;
    velocity = 0;
  });

  disposables.listen(rail, 'pointermove', (e) => {
    if (!start || start.id !== e.pointerId || e.pointerType !== 'mouse') return;
    const dx = e.clientX - start.x;
    if (!moved) {
      if (Math.abs(e.clientY - start.y) > Math.abs(dx) + 6) {
        start = null;
        return;
      }
      if (Math.abs(dx) < 6) return;
      try {
        rail.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      rail.classList.add('held');
      moved = true;
    }
    const wanted = start.left - dx;
    rail.scrollLeft = wanted;
    if (!isReducedMotion()) {
      const excess = wanted - rail.scrollLeft;
      rail.style.transform =
        Math.abs(excess) > 1
          ? `translateX(${(-Math.sign(excess) * Math.min(18, Math.sqrt(Math.abs(excess)) * 1.6)).toFixed(1)}px)`
          : '';
    }
    const now = performance.now();
    velocity = Math.max(-2.5, Math.min(2.5, (prevX - e.clientX) / Math.max(8, now - prevT)));
    prevX = e.clientX;
    prevT = now;
    e.preventDefault();
  });

  const releasePointer = (e) => {
    if (!start || start.id !== e.pointerId) return;
    start = null;
    try {
      if (rail.hasPointerCapture(e.pointerId)) rail.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    rail.classList.remove('held');
    if (rail.style.transform) {
      const lastTransform = rail.style.transform;
      rail.style.transform = '';
      if (!isReducedMotion() && typeof rail.animate === 'function') {
        rail.animate([{ transform: lastTransform }, { transform: 'translateX(0)' }], {
          duration: 220,
          easing: 'cubic-bezier(0.2, 0.8, 0.25, 1)',
        });
      }
    }
    if (!moved) return;
    suppressNextClick = true;
    if (e.type === 'pointercancel' || isReducedMotion() || performance.now() - prevT > 120 || !reqRaf) return;

    let lastT = performance.now();
    const stepDrift = (t) => {
      const dt = Math.min(32, t - lastT);
      lastT = t;
      const before = rail.scrollLeft;
      rail.scrollLeft += velocity * dt;
      velocity *= Math.exp(-dt / 165);
      if (Math.abs(velocity) > 0.035 && rail.scrollLeft !== before) {
        rafId = reqRaf(stepDrift);
      }
    };
    rafId = reqRaf(stepDrift);
  };

  disposables.listen(rail, 'pointerup', releasePointer);
  disposables.listen(rail, 'pointercancel', releasePointer);
  disposables.listen(rail, 'pointerleave', () => {
    if (!moved) start = null;
  });

  disposables.listen(
    rail,
    'click',
    (e) => {
      if (suppressNextClick && e.detail !== 0) {
        suppressNextClick = false;
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    },
    true
  );

  disposables.listen(
    rail,
    'wheel',
    (e) => {
      if (rail.scrollWidth <= rail.clientWidth + 2) return;
      const innerScroll = e.target?.closest?.('.branch-nodes');
      if (innerScroll && innerScroll.scrollHeight > innerScroll.clientHeight + 2 && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
        return;
      }
      const delta = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (!delta) return;
      const before = rail.scrollLeft;
      stopInertia();
      rail.scrollLeft += delta * (e.deltaMode === 1 ? 16 : 1);
      if (before !== rail.scrollLeft) e.preventDefault();
    },
    { passive: false }
  );

  disposables.add(stopInertia);
  return stopInertia;
}
