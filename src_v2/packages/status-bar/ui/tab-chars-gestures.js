/**
 * @file tab-chars-gestures.js
 * @description 角色页横向滑动切角、导航条拖拽/滚轮/溢出检测绑定（返回统一清理函数）
 */

import { asElement } from '../../../shared/utils/dom.js';
import { getHostWindow } from '../../../shared/bridge/host.js';
import { q, qa, byId } from '../core/dom-scope.js';
import { state } from '../core/state-settings.js';

export const syncCharNavOverflow = (nav = byId('char-nav')) => {
  if (!nav || state.isCharNavExpanded) return;
  const fadeWidth = 18; // 与导航条右端渐隐区的 padding-right 一致
  const inset = nav.classList.contains('is-overflowing') ? fadeWidth : 0;
  const overflow = nav.scrollWidth - inset > nav.clientWidth + 2;
  nav.classList.toggle('is-overflowing', overflow);
  if (!overflow) return;
  const active = nav.querySelector('.char-pill.active');
  if (active && (active.offsetLeft < nav.scrollLeft || active.offsetLeft + active.offsetWidth > nav.scrollLeft + nav.clientWidth - fadeWidth)) {
    nav.scrollLeft = active.offsetLeft - (nav.clientWidth - active.offsetWidth) / 2;
  }
};

export function bindCharSwipe(pageChars, cKeys, onSelectChar) {
  if (!pageChars || cKeys.length <= 1) return null;
  let startX = 0, startY = 0, lastX = 0, lastY = 0, tracking = false;
  const onStart = (e) => {
    const el = asElement(e.target) || asElement(e.target?.parentElement || e.target?.parentNode);
    const t = (!el || !el.closest('#char-nav, input, select, textarea')) && e.touches?.length === 1 && e.touches[0];
    tracking = Boolean(t);
    if (t) { startX = lastX = t.clientX; startY = lastY = t.clientY; }
  };
  const onMove = (e) => {
    if (!tracking) return;
    const t = e.touches?.[0];
    if (!t) { tracking = false; return; }
    lastX = t.clientX; lastY = t.clientY;
    if (Math.abs(lastY - startY) > 16 && Math.abs(lastY - startY) > Math.abs(lastX - startX) * 1.1) tracking = false;
  };
  const onEnd = (e) => {
    if (!tracking || cKeys.length <= 1) return;
    tracking = false;
    const t = e.changedTouches?.[0], dx = (t ? t.clientX : lastX) - startX, dy = (t ? t.clientY : lastY) - startY;
    if (Math.abs(dx) < 48 || Math.abs(dx) < Math.abs(dy) * 1.35) return;
    const baseIdx = Math.max(0, cKeys.indexOf(state.currentActiveChar));
    const nextIdx = dx < 0 ? (baseIdx + 1) % cKeys.length : (baseIdx - 1 + cKeys.length) % cKeys.length;
    const nextKey = cKeys[nextIdx];
    if (!nextKey || nextKey === state.currentActiveChar) return;
    state.currentActiveChar = nextKey;
    const nav = byId('char-nav'), pills = qa('#char-nav .char-pill'), pill = pills[nextIdx];
    pills.forEach((p, i) => {
      p.classList.toggle('active', i === nextIdx);
      p.setAttribute('aria-pressed', String(i === nextIdx));
    });
    if (nav && pill) nav.scrollTo?.({ left: Math.max(0, (pill.offsetLeft || 0) - ((nav.clientWidth || 0) - (pill.offsetWidth || 0)) / 2), behavior: 'smooth' });
    onSelectChar(nextKey);
  };
  const evs = [['touchstart', onStart], ['touchmove', onMove], ['touchend', onEnd], ['touchcancel', () => { tracking = false; }]];
  for (const [ev, fn] of evs) pageChars.addEventListener(ev, fn, { passive: true });
  return () => { for (const [ev, fn] of evs) pageChars.removeEventListener(ev, fn); };
}

export function bindCharNavDrag(nav) {
  if (!nav) return null;
  let isDown = false, dragged = false, startX = 0, startLeft = 0, blockUntil = 0;
  const doc = nav.ownerDocument, win = doc?.defaultView || getHostWindow();
  const onDown = (e) => { if (e.button === 0 && !state.isCharNavExpanded) { isDown = true; dragged = false; startX = e.clientX; startLeft = nav.scrollLeft; } };
  const onMove = (e) => { if (!isDown) return; const dx = e.clientX - startX; if (!dragged && Math.abs(dx) > 5) { dragged = true; nav.classList.add('is-dragging'); } if (dragged) { e.preventDefault(); nav.scrollLeft = startLeft - dx; } };
  const onUp = () => { if (!isDown) return; isDown = false; if (dragged) { blockUntil = Date.now() + 80; nav.classList.remove('is-dragging'); } dragged = false; };
  const onClickCapture = (e) => { if (Date.now() < blockUntil) { e.preventDefault(); e.stopPropagation(); } };
  const onWheel = (e) => { if (nav.scrollWidth > nav.clientWidth + 2 && e.deltaY !== 0) { e.preventDefault(); nav.scrollLeft += e.deltaY; } };
  const onResize = () => syncCharNavOverflow(nav);
  const RO = win?.ResizeObserver || (typeof ResizeObserver === 'function' ? ResizeObserver : null);
  const ro = RO ? new RO(onResize) : null;
  ro?.observe(nav);
  const bindings = [
    [nav, 'mousedown', onDown, false], [nav, 'click', onClickCapture, true], [nav, 'wheel', onWheel, { passive: false }],
    [doc, 'mousemove', onMove, false], [doc, 'mouseup', onUp, false], [win, 'blur', onUp, false], [win, 'resize', onResize, false],
  ];
  for (const [t, ev, fn, opts] of bindings) t?.addEventListener(ev, fn, opts);
  return () => {
    ro?.disconnect();
    nav.classList.remove('is-dragging');
    for (const [t, ev, fn, opts] of bindings) t?.removeEventListener(ev, fn, opts);
  };
}

export { q };
