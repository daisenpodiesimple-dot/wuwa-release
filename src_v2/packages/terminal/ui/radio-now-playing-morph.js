/**
 * @file radio-now-playing-morph.js
 * @description Now Playing iOS 底部实底面板 1:1 跟手展开/全退出、400ms 封面↔歌词/队列 FLIP 与统一 50% 0% 原点交互引擎
 */

import { getHostWin } from '../core/host-env.js';

const SPRING_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const [OPEN_MS, CLOSE_MS, DRAG_CLOSE_MS, SNAP_MS, FLIP_MS, ORIGIN] = [340, 290, 240, 260, 400, '50% 0%'];

const isCompactMode = (m) => m === 'lyrics' || m === 'queue';
const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
const prefersReducedMotion = () => Boolean(getHostWin()?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
const cancelWaapi = (anim) => { if (anim) { try { anim.onfinish = null; anim.cancel(); } catch { /* ignore */ } } return null; };

function parseTranslateY(tf) {
  if (!tf || tf === 'none') return 0;
  let m = tf.match(/translate3d\([^,]+,\s*([-\d.]+)px/i) || tf.match(/translateY\(\s*([-\d.]+)px/i);
  if (m) return parseFloat(m[1]) || 0;
  m = tf.match(/matrix\([^,]+,[^,]+,[^,]+,[^,]+,[^,]+,\s*([-\d.]+)\s*\)/i) || tf.match(/matrix3d\((?:[^,]+,){13}\s*([-\d.]+)\s*,/i);
  return m ? parseFloat(m[1]) || 0 : 0;
}

export function createNowPlayingMorph({ appEl, sheetEl, getScale, isPlayingFn } = {}) {
  let [activeTimer, dismissSnapTimer] = [null, null];
  let [activeSheetAnim, activeFlipAnim, clearFlipZ] = [null, null, null];
  let [miniDragging, dismissOffsetY] = [false, 0];

  const scaleNow = () => Number(getScale?.()) || 1;
  const playingNow = () => Boolean(isPlayingFn?.());
  const getAppHeight = () => sheetEl?.clientHeight || appEl?.clientHeight || 760;
  const getViewsEl = () => appEl?.querySelector?.('.am-views') || null;

  function clearTimers() {
    if (activeTimer) { clearTimeout(activeTimer); activeTimer = null; }
    if (dismissSnapTimer) { clearTimeout(dismissSnapTimer); dismissSnapTimer = null; }
  }

  function cancelSheetMotion() { clearTimers(); activeSheetAnim = cancelWaapi(activeSheetAnim); }
  function cancelFlip() { activeFlipAnim = cancelWaapi(activeFlipAnim); clearFlipZ?.(); clearFlipZ = null; }
  function clearSheetInline() {
    if (!sheetEl) return;
    Object.assign(sheetEl.style, { transition: '', transform: '', transformOrigin: '', borderRadius: '', opacity: '' });
  }
  function setSheetFrame(transform, borderRadius, opacity, transition = 'none') {
    if (sheetEl) Object.assign(sheetEl.style, { transition, transformOrigin: ORIGIN, transform, borderRadius, opacity });
  }
  function setBgScale(progress) {
    const views = getViewsEl();
    if (!views) return;
    views.style.transition = 'none';
    views.style.transform = `scale(${(1 - 0.035 * clamp01(progress)).toFixed(4)})`;
  }
  function clearBgScale() {
    const views = getViewsEl();
    if (!views || (!views.style.transform && !views.style.transition)) return;
    void views.offsetWidth;
    views.style.transition = '';
    views.style.transform = '';
  }

  function readLiveSheetFrame() {
    if (!sheetEl || !sheetEl.classList.contains('open')) return { tf: '', rad: '', y: 0 };
    let tf = sheetEl.style.transform || '';
    let rad = sheetEl.style.borderRadius || '';
    if ((!tf || !rad) && activeSheetAnim) {
      const cs = getHostWin()?.getComputedStyle?.(sheetEl);
      if (!tf && cs?.transform && cs.transform !== 'none') tf = cs.transform;
      if (!rad && cs?.borderRadius) rad = cs.borderRadius;
    }
    const y = tf ? parseTranslateY(tf) : 0;
    return { tf: tf ? `translate3d(0, ${y.toFixed(1)}px, 0) scale(1)` : '', rad: rad ? `${Math.round(parseFloat(rad) || 16)}px` : '', y };
  }

  function cancel() {
    cancelSheetMotion(); cancelFlip();
    miniDragging = false; dismissOffsetY = 0;
    clearBgScale(); clearSheetInline();
  }

  function runSheetWaapi(frames, duration, onFinish) {
    sheetEl.style.transformOrigin = ORIGIN;
    let settled = false;
    const done = () => { if (!settled) { settled = true; onFinish(); } };
    activeSheetAnim = sheetEl.animate(frames, { duration, easing: SPRING_EASE, fill: 'forwards' });
    activeSheetAnim.onfinish = done;
    activeTimer = setTimeout(done, duration + 30);
  }

  function animateOpen({ animate = true, fromDrag = false, onComplete } = {}) {
    const wasOpen = Boolean(sheetEl?.classList.contains('open'));
    const live = wasOpen ? readLiveSheetFrame() : { tf: '', rad: '', y: 0 };
    clearBgScale(); cancelSheetMotion(); cancelFlip();
    miniDragging = false; dismissOffsetY = 0;
    appEl?.classList.remove('np-dragging'); appEl?.classList.add('np-open');
    sheetEl?.classList.remove('is-dragging'); sheetEl?.classList.add('open');

    if (!sheetEl || !animate || prefersReducedMotion() || (wasOpen && !fromDrag && !live.tf)) {
      clearSheetInline(); onComplete?.(); return;
    }
    const startTf = live.tf || `translate3d(0, ${getAppHeight().toFixed(1)}px, 0) scale(1)`;
    const startRad = live.rad || '24px';
    clearSheetInline();

    if (typeof sheetEl.animate === 'function') {
      runSheetWaapi(
        [{ transform: startTf, borderRadius: startRad, opacity: 1 }, { transform: 'translate3d(0, 0, 0) scale(1)', borderRadius: '16px', opacity: 1 }],
        OPEN_MS,
        () => { cancelSheetMotion(); clearSheetInline(); onComplete?.(); }
      );
      return;
    }
    setSheetFrame(startTf, startRad, '1');
    void sheetEl.offsetWidth;
    setSheetFrame('translate3d(0, 0, 0) scale(1)', '', '1', `transform ${OPEN_MS}ms ${SPRING_EASE}, border-radius ${OPEN_MS}ms ${SPRING_EASE}`);
    activeTimer = setTimeout(() => { activeTimer = null; clearSheetInline(); onComplete?.(); }, OPEN_MS + 20);
  }

  function animateClose({ animate = true, fromDrag = false, onComplete } = {}) {
    const wasOpen = Boolean(sheetEl?.classList.contains('open'));
    const live = wasOpen ? readLiveSheetFrame() : { tf: '', rad: '', y: 0 };
    clearBgScale(); cancelSheetMotion(); cancelFlip();
    miniDragging = false; dismissOffsetY = 0;
    appEl?.classList.remove('np-open', 'np-dragging');
    sheetEl?.classList.remove('is-dragging');

    if (!sheetEl || !wasOpen || !animate || prefersReducedMotion()) {
      sheetEl?.classList.remove('open'); clearSheetInline(); onComplete?.(); return;
    }
    const [dur, appH] = [fromDrag ? DRAG_CLOSE_MS : CLOSE_MS, getAppHeight()];
    const [startTf, startRad] = [live.tf || 'translate3d(0, 0, 0) scale(1)', live.rad || '16px'];
    clearSheetInline();

    if (typeof sheetEl.animate === 'function') {
      runSheetWaapi(
        [{ transform: startTf, borderRadius: startRad, opacity: 1 }, { transform: `translate3d(0, ${appH.toFixed(1)}px, 0) scale(1)`, borderRadius: '24px', opacity: 1 }],
        dur,
        () => { sheetEl?.classList.remove('open'); cancelSheetMotion(); clearSheetInline(); onComplete?.(); }
      );
      return;
    }
    setSheetFrame(startTf, startRad, '1');
    void sheetEl.offsetWidth;
    setSheetFrame(`translate3d(0, ${appH.toFixed(1)}px, 0) scale(1)`, '24px', '1', `transform ${dur}ms ${SPRING_EASE}, border-radius ${dur}ms ${SPRING_EASE}`);
    activeTimer = setTimeout(() => { activeTimer = null; sheetEl?.classList.remove('open'); clearSheetInline(); onComplete?.(); }, dur + 20);
  }

  function beginMiniDrag() {
    cancelSheetMotion(); cancelFlip();
    if (!sheetEl) return false;
    miniDragging = true; dismissOffsetY = 0;
    appEl?.classList.remove('np-open'); appEl?.classList.add('np-dragging');
    sheetEl.classList.add('open', 'is-dragging');
    setSheetFrame(`translate3d(0, ${getAppHeight().toFixed(1)}px, 0) scale(1)`, '24px', '1');
    setBgScale(0);
    return true;
  }

  function updateMiniDrag(upDy) {
    if (!miniDragging || !sheetEl) return;
    const appH = getAppHeight();
    const ty = Math.max(0, appH - Math.max(0, (Number(upDy) || 0) * 1.05));
    const p = clamp01(1 - ty / Math.max(1, appH));
    setSheetFrame(`translate3d(0, ${ty.toFixed(1)}px, 0) scale(1)`, `${Math.round(24 - 8 * p)}px`, '1');
    setBgScale(p);
  }

  function finishMiniDrag(commit, modeOrCb, maybeCb) {
    const onComplete = typeof modeOrCb === 'function' ? modeOrCb : maybeCb;
    const wasDragging = miniDragging;
    miniDragging = false; clearBgScale();
    appEl?.classList.remove('np-dragging'); sheetEl?.classList.remove('is-dragging');
    if (!wasDragging || !sheetEl) {
      if (!commit) appEl?.classList.remove('np-open');
      clearSheetInline(); onComplete?.(false); return;
    }
    if (commit) animateOpen({ animate: true, fromDrag: true, onComplete: () => onComplete?.(true) });
    else animateClose({ animate: true, fromDrag: 'mini', onComplete: () => onComplete?.(false) });
  }

  function beginDismissDrag() {
    if (!sheetEl) return false;
    const live = activeSheetAnim || sheetEl.style.transform ? readLiveSheetFrame() : { y: 0 };
    dismissOffsetY = Math.max(0, live.y);
    cancelSheetMotion(); cancelFlip();
    miniDragging = false;
    appEl?.classList.add('np-dragging');
    sheetEl.classList.add('open', 'is-dragging');
    if (dismissOffsetY > 0) applyDismissDrag(0);
    return true;
  }

  function applyDismissDrag(dy) {
    if (!sheetEl) return;
    if (dismissSnapTimer) { clearTimeout(dismissSnapTimer); dismissSnapTimer = null; }
    appEl?.classList.add('np-dragging'); sheetEl.classList.add('is-dragging');
    const raw = (Number(dy) || 0) + dismissOffsetY;
    const ty = raw >= 0 ? raw : raw * 0.16;
    setSheetFrame(`translate3d(0, ${ty.toFixed(1)}px, 0) scale(1)`, `${Math.round(16 + clamp01(ty / 80) * 10)}px`, '1');
    setBgScale(1 - clamp01(ty / Math.max(1, getAppHeight() * 0.65)));
  }

  function snapBackDismiss(isStillOpen) {
    const live = readLiveSheetFrame();
    dismissOffsetY = 0; clearBgScale(); cancelSheetMotion();
    appEl?.classList.remove('np-dragging'); sheetEl?.classList.remove('is-dragging');
    if (!sheetEl) return;
    clearSheetInline();
    if (prefersReducedMotion() || !live.tf) return;
    if (typeof sheetEl.animate === 'function') {
      runSheetWaapi(
        [{ transform: live.tf, borderRadius: live.rad || '16px', opacity: 1 }, { transform: 'translate3d(0, 0, 0) scale(1)', borderRadius: '16px', opacity: 1 }],
        SNAP_MS,
        () => { cancelSheetMotion(); if (!isStillOpen || isStillOpen()) clearSheetInline(); }
      );
      return;
    }
    setSheetFrame(live.tf, live.rad || '16px', '1');
    void sheetEl.offsetWidth;
    setSheetFrame('translate3d(0, 0, 0) scale(1)', '', '1', `transform ${SNAP_MS}ms ${SPRING_EASE}, border-radius ${SNAP_MS}ms ease`);
    dismissSnapTimer = setTimeout(() => { dismissSnapTimer = null; if (!isStillOpen || isStillOpen()) clearSheetInline(); }, SNAP_MS + 15);
  }

  function runCoverCompactFlip(fromMode, toMode, applyModeFn) {
    const enteringCompact = fromMode === 'cover' && isCompactMode(toMode);
    const leavingCompact = isCompactMode(fromMode) && toMode === 'cover';
    if (!sheetEl || !sheetEl.classList.contains('open') || (!enteringCompact && !leavingCompact) || prefersReducedMotion()) { applyModeFn(); return; }
    const [coverCard, compactCover] = [sheetEl.querySelector('#npCoverCard'), sheetEl.querySelector('#npCompactCover')];
    if (!coverCard || !compactCover || typeof compactCover.animate !== 'function') { applyModeFn(); return; }
    cancelFlip();
    const [fromEl, toEl] = enteringCompact ? [coverCard, compactCover] : [compactCover, coverCard];
    const fromRect = fromEl.getBoundingClientRect();
    if (!fromRect.width || !fromRect.height) { applyModeFn(); return; }

    applyModeFn();
    void sheetEl.offsetHeight;
    const toRect = toEl.getBoundingClientRect();
    if (!toRect.width || !toRect.height) return;

    const sc = scaleNow();
    const dx = ((fromRect.left + fromRect.width / 2) - (toRect.left + toRect.width / 2)) / sc;
    const dy = ((fromRect.top + fromRect.height / 2) - (toRect.top + toRect.height / 2)) / sc;
    const baseEndScale = leavingCompact ? (playingNow() ? 1 : 0.9) : 1;
    const startScale = (fromRect.width / toRect.width) * baseEndScale;

    const prevZ = toEl.style.zIndex;
    toEl.style.zIndex = '14';
    clearFlipZ = () => { toEl.style.zIndex = prevZ; };
    activeFlipAnim = toEl.animate(
      [
        { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${startScale.toFixed(4)})`, borderRadius: enteringCompact ? '2px' : '44px' },
        { transform: `translate3d(0, 0, 0) scale(${baseEndScale})`, borderRadius: enteringCompact ? '8px' : '12px' },
      ],
      { duration: FLIP_MS, easing: SPRING_EASE }
    );
    const cleanup = () => { clearFlipZ?.(); clearFlipZ = null; activeFlipAnim = null; };
    activeFlipAnim.onfinish = cleanup;
    activeFlipAnim.oncancel = cleanup;
  }

  return {
    animateOpen, animateClose, beginMiniDrag, updateMiniDrag, finishMiniDrag,
    runCoverCompactFlip, runCoverLyricsFlip: runCoverCompactFlip,
    beginDismissDrag, applyDismissDrag, snapBackDismiss, cancel, destroy: cancel,
  };
}
