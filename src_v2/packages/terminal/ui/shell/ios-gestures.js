/**
 * @file ios-gestures.js
 * @description iOS 主屏长按进入编辑、FLIP 实时重排拖动（rAF 节流）、小组件与图标跨页移动与横向切页手势。
 */
import { isReducedMotion } from './ios-motion.js';

const FLIP_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)', FLIP_MS = 260, SWAP_COOLDOWN_MS = 80, LIFT_OFFSET_Y = 10;
const EDGE_ZONE_PX = 28, EDGE_HOLD_MS = 600, EDGE_COOLDOWN_MS = 750;
const SWIPE_EDGE_RESIST = 0.24, SWIPE_FLING_VX = 0.36, WHEEL_COOLDOWN_MS = 320;

export function computeFlipDelta(before, after) {
  if (!before || !after) return { dx: 0, dy: 0, moved: false };
  const dx = Math.round((before.left - after.left) * 10) / 10;
  const dy = Math.round((before.top - after.top) * 10) / 10;
  return { dx, dy, moved: Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5 };
}

function captureRects(elements) {
  const map = new Map();
  for (const el of elements) map.set(el, el.getBoundingClientRect());
  return map;
}

function playFlip(root, beforeRects, skipEl, cleanupTimers, reduced) {
  if (reduced) return;
  const moved = [];
  for (const [el, before] of beforeRects) {
    if (el === skipEl || !el.isConnected) continue;
    const { dx, dy, moved: changed } = computeFlipDelta(before, el.getBoundingClientRect());
    if (!changed) continue;
    clearTimeout(cleanupTimers.get(el));
    el.style.transition = 'none';
    el.style.transform = `translate3d(${dx}px, ${dy}px, 0)`;
    moved.push(el);
  }
  if (!moved.length) return;
  void root.offsetHeight;
  for (const el of moved) {
    el.style.transition = `transform ${FLIP_MS}ms ${FLIP_EASE}`;
    el.style.transform = '';
    const tid = setTimeout(() => {
      el.style.removeProperty('transition');
      cleanupTimers.delete(el);
    }, FLIP_MS + 30);
    cleanupTimers.set(el, tid);
  }
}

export function bindIosGestures(store, root, actions) {
  const doc = root.ownerDocument;
  const win = doc?.defaultView || globalThis;
  const raf = win?.requestAnimationFrame?.bind(win) || globalThis.requestAnimationFrame;
  const caf = win?.cancelAnimationFrame?.bind(win) || globalThis.cancelAnimationFrame || clearTimeout;
  const cleanupTimers = new Map();
  let drag = null, block = false, wheelLockUntil = 0, edgeHintEl = null;
  const getTrack = () => root.querySelector('.fx-ios-track'), getPager = () => root.querySelector('.fx-ios-pager');

  function setEdgeHint(dir, waitMs = EDGE_HOLD_MS) {
    if (!dir) {
      if (edgeHintEl) { edgeHintEl.classList.remove('is-left', 'is-right'); edgeHintEl.style.removeProperty('--edge-ms'); }
      return;
    }
    const host = getPager() || root;
    if (!edgeHintEl && doc?.createElement && host?.append) {
      edgeHintEl = doc.createElement('div');
      edgeHintEl.className = 'ios-edge-hint';
      edgeHintEl.setAttribute('aria-hidden', 'true');
      host.append(edgeHintEl);
    }
    if (!edgeHintEl) return;
    edgeHintEl.classList.remove('is-left', 'is-right');
    edgeHintEl.style.setProperty('--edge-ms', `${waitMs}ms`);
    void edgeHintEl.offsetWidth;
    edgeHintEl.classList.add(dir < 0 ? 'is-left' : 'is-right');
  }

  function clearFlipTimers() {
    for (const [el, tid] of cleanupTimers) {
      clearTimeout(tid);
      if (el?.style) for (const k of ['transition', 'transform', 'z-index']) el.style.removeProperty(k);
    }
    cleanupTimers.clear();
  }

  function cancelDragRaf() {
    if (!drag?.rafId) return;
    try { caf(drag.rafId); } catch { /* ignore */ }
    drag.rafId = 0;
  }

  function releaseItem(item, smooth) {
    if (!item) return;
    const reduced = isReducedMotion(win);
    if (smooth && !reduced && item.isConnected && item.style.translate) {
      void root.offsetHeight;
      item.style.zIndex = '12';
      item.style.transition = `translate 220ms ${FLIP_EASE}, scale 220ms ${FLIP_EASE}`;
      item.style.translate = '0px 0px';
      item.classList.remove('ios-lift', 'ios-lifting');
      const tid = setTimeout(() => {
        for (const k of ['transition', 'translate', 'z-index']) item.style.removeProperty(k);
        cleanupTimers.delete(item);
      }, 240);
      cleanupTimers.set(item, tid);
      return;
    }
    item.classList.remove('ios-lift', 'ios-lifting');
    for (const k of ['translate', 'transition', 'z-index']) item.style.removeProperty(k);
  }

  function endSwipe(snapBack = false) {
    root.classList.remove('is-swiping');
    getTrack()?.style?.removeProperty?.('transform');
    if (snapBack) root.style?.setProperty?.('--ios-p', actions.inLibrary() ? '1' : '0');
  }

  function clear(smooth = false) {
    if (!drag) return;
    const { timer, item, swiping } = drag;
    clearTimeout(timer);
    clearTimeout(drag.edgeTimer);
    clearTimeout(drag.liftTimer);
    setEdgeHint(0);
    if (drag.held) actions.finish(false);
    cancelDragRaf();
    if (swiping) endSwipe(true);
    releaseItem(item, smooth);
    drag = null;
  }

  function layoutBoxOf(el) {
    const prev = el.style.translate;
    el.style.translate = '';
    const rect = el.getBoundingClientRect();
    el.style.translate = prev;
    return rect;
  }

  function syncDragAnchor(before, after) {
    const dx = (after.left + (after.width || 0) / 2) - (before.left + (before.width || 0) / 2);
    const dy = (after.top + (after.height || 0) / 2) - (before.top + (before.height || 0) / 2);
    drag.x += dx; drag.y += dy;
    return Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5;
  }

  function repositionDragged(pos) {
    drag.item.style.translate = `${pos.clientX - drag.x}px ${pos.clientY - drag.y - LIFT_OFFSET_Y}px`;
  }

  function liftDragged(pos) {
    if (!drag || drag.held || !drag.item?.isConnected) return;
    clearTimeout(drag.timer); drag.timer = null;
    const prevTid = cleanupTimers.get(drag.item);
    if (prevTid) { clearTimeout(prevTid); cleanupTimers.delete(drag.item); drag.item.style.removeProperty('transition'); drag.item.style.removeProperty('z-index'); }
    const rect = drag.item.getBoundingClientRect();
    drag.grabX = drag.startX - rect.left - rect.width / 2;
    drag.grabY = drag.startY - rect.top - rect.height / 2;
    drag.held = block = true;
    if (!root.classList.contains('ios-edit')) actions.edit(true);
    actions.begin?.(drag.item);
    drag.item.classList.add('ios-lift', 'ios-lifting');
    drag.liftTimer = setTimeout(() => { drag?.item?.classList?.remove?.('ios-lifting'); }, 140);
    repositionDragged(pos);
  }

  function canTurnEdge(dir) {
    const { index, homes } = actions.state?.() || { index: 0, homes: 1 };
    return typeof actions.canTurn === 'function' ? actions.canTurn(dir, drag.item) : (index + dir >= 0 && index + dir < homes);
  }

  function edgeTurn(pos) {
    const box = getPager()?.getBoundingClientRect?.();
    if (!box) return;
    const dir = pos.clientX < box.left + EDGE_ZONE_PX ? -1 : pos.clientX > box.right - EDGE_ZONE_PX ? 1 : 0;
    drag.edgePos = pos;
    if (!dir) { clearTimeout(drag.edgeTimer); drag.dir = 0; drag.edgeLockUntil = 0; setEdgeHint(0); return; }
    if (drag.dir === dir) return;
    clearTimeout(drag.edgeTimer);
    drag.dir = dir;
    if (!canTurnEdge(dir)) { setEdgeHint(0); return; }
    const waitMs = Math.max(EDGE_HOLD_MS, (drag.edgeLockUntil || 0) - Date.now());
    setEdgeHint(dir, waitMs);
    drag.edgeTimer = setTimeout(() => {
      setEdgeHint(0);
      if (!drag?.held || !canTurnEdge(dir)) return;
      const before = layoutBoxOf(drag.item);
      actions.turn(actions.state().index + dir);
      syncDragAnchor(before, layoutBoxOf(drag.item));
      drag.lastSwap = 0; drag.edgeLockUntil = Date.now() + EDGE_COOLDOWN_MS; drag.dir = 0;
      drag.pendingPos = drag.edgePos;
      flushMove();
    }, waitMs);
  }

  function swapTile(pos) {
    edgeTurn(pos);
    const now = Date.now();
    const force = drag.pendingRelease === true;
    if (!force && now - drag.lastSwap < SWAP_COOLDOWN_MS) return;
    const centerX = pos.clientX - (drag.grabX || 0);
    const centerY = pos.clientY - (drag.grabY || 0) - LIFT_OFFSET_Y;
    const usesLocalHook = actions.preview.length >= 3;
    let beforeRects = usesLocalHook
      ? null
      : captureRects(root.querySelectorAll('.fx-ios-main .ios-tile, .ios-dock .ios-tile, .ios-widget'));
    let before = usesLocalHook ? null : layoutBoxOf(drag.item);
    const payload = { ...pos, grabX: drag.grabX, grabY: drag.grabY, centerX, centerY, force };
    if (!actions.preview(drag.item, payload, els => {
      beforeRects = captureRects(els);
      if (drag.item.classList.contains('ios-lifting')) { clearTimeout(drag.liftTimer); drag.item.classList.remove('ios-lifting'); }
      before = layoutBoxOf(drag.item);
    })) return;
    drag.lastSwap = now;
    if (before) syncDragAnchor(before, layoutBoxOf(drag.item));
    repositionDragged(pos);
    if (beforeRects?.size) playFlip(root, beforeRects, drag.item, cleanupTimers, isReducedMotion(win));
  }

  function scheduleRaf(fn) {
    if (typeof raf !== 'function') { fn(); return; }
    if (drag.rafId) return;
    drag.rafId = raf(() => { if (!drag) return; drag.rafId = 0; fn(); });
  }

  function flushMove() {
    if (!drag?.held || !drag.pendingPos) return;
    const pos = drag.pendingPos;
    drag.pendingPos = null;
    repositionDragged(pos);
    swapTile(pos);
  }

  function scheduleMove(e) {
    drag.pendingPos = { clientX: e.clientX, clientY: e.clientY };
    scheduleRaf(flushMove);
  }

  function flushSwipe() {
    if (!drag?.swiping || drag.pendingDx == null) return;
    const dx = drag.pendingDx;
    drag.pendingDx = null;
    const track = getTrack();
    const { index, homes, count } = actions.state();
    const pagerW = Math.max(1, drag.pagerW);
    const atEdge = (!index && dx > 0) || (index === count - 1 && dx < 0);
    const effDx = atEdge ? dx * SWIPE_EDGE_RESIST : Math.max(-pagerW, Math.min(pagerW, dx));
    const offset = (-index * pagerW) + effDx;
    if (track?.style) track.style.transform = `translate3d(${offset.toFixed(1)}px, 0, 0)`;
    root.style?.setProperty?.('--ios-p', Math.max(0, Math.min(1, -offset / pagerW - homes + 1)).toFixed(3));
  }

  store.listen(root, 'pointerdown', e => {
    if (e.isPrimary === false || (e.button != null && e.button !== 0) || drag) return clear();
    block = false;
    if (e.target.closest('.ios-shade,.ios-pages,.ios-change,.ios-transport')) return;
    const item = e.target.closest('[data-id],[data-widget]');
    drag = {
      x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY,
      lastX: e.clientX, lastT: Date.now(), vx: 0,
      pagerW: getPager()?.getBoundingClientRect?.().width || 390,
      pointer: e.pointerId, item,
      inEditAtStart: root.classList.contains('ios-edit'),
      held: false, swiping: false, swipeLockedY: false,
      dir: 0, lastSwap: 0,
      rafId: 0, pendingPos: null, pendingDx: null, timer: null,
    };
    if (!item || item.closest('.ios-library') || actions.inLibrary()) return;
    drag.timer = setTimeout(() => {
      if (!drag || !item.isConnected) return clear();
      liftDragged({ clientX: drag.startX, clientY: drag.startY });
    }, drag.inEditAtStart ? 60 : 320);
  });

  const moveTarget = doc || root;
  store.listen(moveTarget, 'pointermove', e => {
    if (!drag || drag.pointer !== e.pointerId) return;
    if (drag.held) return scheduleMove(e);
    const dx = e.clientX - drag.startX;
    const dy = e.clientY - drag.startY;
    const dist = Math.hypot(dx, dy);
    if (drag.inEditAtStart && drag.item && !drag.item.closest('.ios-library') && !actions.inLibrary()) {
      if (dist > 4) { liftDragged(e); scheduleMove(e); }
      return;
    }
    if (dist > 10) clearTimeout(drag.timer);
    if (drag.inEditAtStart) return;
    if (!drag.swiping && !drag.swipeLockedY) {
      if (Math.abs(dy) > 12 && Math.abs(dy) > Math.abs(dx) * 1.15) { drag.swipeLockedY = true; return; }
      if (Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.25) {
        clearTimeout(drag.timer);
        drag.swiping = block = true;
        if (!isReducedMotion(win)) root.classList.add('is-swiping');
      }
    }
    if (!drag.swiping) return;
    const now = Date.now();
    drag.vx = (e.clientX - drag.lastX) / Math.max(8, now - drag.lastT);
    drag.lastX = e.clientX;
    drag.lastT = now;
    if (!isReducedMotion(win)) { drag.pendingDx = dx; scheduleRaf(flushSwipe); }
  });

  store.listen(root, 'touchmove', e => { if ((drag?.held || drag?.swiping) && e.cancelable) e.preventDefault(); }, { passive: false });

  store.listen(moveTarget, 'pointerup', e => {
    if (!drag || drag.pointer !== e.pointerId) return;
    if (drag.held && (drag.pendingPos || drag.lastSwap || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 4)) {
      cancelDragRaf();
      drag.pendingRelease = true;
      drag.pendingPos = { clientX: e.clientX, clientY: e.clientY };
      flushMove();
      drag.pendingRelease = false;
    }
    const { startX, startY, held, swiping, swipeLockedY, vx, lastT, pagerW } = drag;
    if (swiping) { cancelDragRaf(); endSwipe(false); drag.swiping = false; }
    if (held) {
      const item = drag.item;
      const beforeCommit = item?.isConnected ? layoutBoxOf(item) : null;
      drag.held = false;
      actions.finish(true);
      if (beforeCommit && item?.isConnected && syncDragAnchor(beforeCommit, layoutBoxOf(item))) {
        repositionDragged(e);
      }
    }
    clear(held);
    if (!held) {
      const dx = e.clientX - startX;
      const { index, count } = actions.state();
      const thresh = swiping ? Math.min(64, pagerW * 0.22) : 46;
      const flingVx = swiping && Date.now() - lastT <= 140 ? vx : 0;
      const horizontal = swiping || (!swipeLockedY && Math.abs(dx) > Math.abs(e.clientY - startY) * 1.6);
      const dir = dx < -thresh || flingVx < -SWIPE_FLING_VX ? 1 : dx > thresh || flingVx > SWIPE_FLING_VX ? -1 : 0;
      if (horizontal && dir && !root.classList.contains('ios-edit') && index + dir >= 0 && index + dir < count) {
        block = true;
        actions.page(index + dir);
      } else if (swiping) endSwipe(true);
    }
  });

  store.listen(getPager() || root, 'wheel', e => {
    if (root.classList.contains('ios-edit')) return;
    const shade = root.querySelector('.ios-shade');
    if ((shade && !shade.hidden) || Math.abs(e.deltaX) <= Math.abs(e.deltaY) * 1.35 || Math.abs(e.deltaX) < 14) return;
    e.preventDefault();
    const now = Date.now();
    if (now < wheelLockUntil) return;
    const { index, count } = actions.state();
    const next = index + Math.sign(e.deltaX);
    if (next < 0 || next >= count) return;
    wheelLockUntil = now + WHEEL_COOLDOWN_MS;
    actions.page(next);
  }, { passive: false });

  store.listen(root, 'click', e => {
    if (block && e.detail) { e.stopPropagation(); e.preventDefault(); }
    block = false;
  }, true);
  store.listen(root, 'contextmenu', e => e.preventDefault());
  store.listen(moveTarget, 'pointercancel', () => clear(false));
  store.listen(win, 'blur', () => clear(false));
  store.listen(win, 'resize', () => clear(false));
  store.add(() => { clear(false); clearFlipTimers(); edgeHintEl?.remove?.(); edgeHintEl = null; });
  return () => clear(false);
}
