/**
 * @file radio-now-playing-morph.js
 * @description Now Playing iOS 底部实底面板 1:1 跟手展开/全退出、400ms 封面↔歌词/队列 FLIP 与统一 50% 0% 原点交互引擎
 */

import { getHostWin } from '../core/host-env.js';

const SPRING_EASE = 'cubic-bezier(0.22, 1, 0.36, 1)';
const [OPEN_MS, ISLAND_OPEN_MS, CLOSE_MS, DRAG_CLOSE_MS, SNAP_MS, FLIP_MS, COVER_SWAP_MS, FB_SWAP_MS, ORIGIN] = [340, 280, 290, 240, 260, 400, 360, 440, '50% 0%'];

const isCompactMode = (m) => m === 'lyrics' || m === 'queue';
const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));
const prefersReducedMotion = () => Boolean(getHostWin()?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
const cancelWaapi = (anim) => { if (anim) { try { anim.onfinish = null; anim.oncancel = null; anim.cancel(); } catch { /* ignore */ } } return null; };
const softImgState = new WeakMap();

/** 异步预解码封面图（已缓存同步命中；超限兜底防止永久等待） */
export function preloadCoverUrl(url, onReady, timeoutMs = 1100) {
  if (!url) return () => {};
  const ImgCtor = getHostWin()?.Image || (typeof Image === 'function' ? Image : null);
  if (typeof ImgCtor !== 'function') { onReady(); return () => {}; }
  let [done, timer] = [false, null];
  const finish = () => { if (done) return; done = true; if (timer) { clearTimeout(timer); timer = null; } onReady(); };
  try {
    const img = new ImgCtor();
    img.decoding = 'async'; img.src = url;
    if (img.complete && img.naturalWidth > 0) { finish(); return () => {}; }
    img.addEventListener?.('load', finish, { once: true });
    img.addEventListener?.('error', finish, { once: true });
    if (typeof img.decode === 'function') img.decode().then(finish, finish);
    timer = setTimeout(finish, timeoutMs);
  } catch { finish(); return () => {}; }
  return () => { done = true; if (timer) { clearTimeout(timer); timer = null; } };
}

/** 轻量小封面柔切（仅在可见且换图时触发合成微缩放淡入，防竞态闪烁） */
export function swapImgSoft(imgEl, nextUrl, { animate = true, duration = 240 } = {}) {
  if (!imgEl || !nextUrl) return;
  let st = softImgState.get(imgEl);
  if (!st) { st = { seq: 0, curUrl: '', cancelLoad: null, anim: null }; softImgState.set(imgEl, st); }
  const prevUrl = st.curUrl || imgEl.getAttribute?.('src') || '';
  st.cancelLoad?.(); st.cancelLoad = null;
  if (!animate || !prevUrl || prevUrl === nextUrl || prefersReducedMotion() || typeof imgEl.animate !== 'function') {
    st.seq += 1; st.anim = cancelWaapi(st.anim); st.curUrl = nextUrl; imgEl.src = nextUrl;
    return;
  }
  const seq = ++st.seq;
  st.cancelLoad = preloadCoverUrl(nextUrl, () => {
    if (seq !== st.seq) return;
    st.cancelLoad = null; st.anim = cancelWaapi(st.anim); st.curUrl = nextUrl; imgEl.src = nextUrl;
    try {
      st.anim = imgEl.animate([{ opacity: 0.35, transform: 'scale(0.92)' }, { opacity: 1, transform: 'scale(1)' }], { duration, easing: SPRING_EASE });
      const clear = () => { st.anim = null; };
      st.anim.onfinish = clear; st.anim.oncancel = clear;
    } catch { st.anim = null; }
  });
}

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
  let [miniDragging, dismissOffsetY, dragAppHeight] = [false, 0, 0];
  const makeLayerState = () => ({ seq: 0, curUrl: '', cancelLoad: null, inAnim: null, outAnim: null, prevEl: null });
  const [coverSt, fbSt] = [makeLayerState(), makeLayerState()];
  const hidePrevLayer = (el) => { if (el?.style) { el.style.visibility = 'hidden'; el.style.opacity = '0'; } };
  const cancelLayerSwap = (st) => {
    st.seq += 1; st.cancelLoad?.(); st.cancelLoad = null;
    st.inAnim = cancelWaapi(st.inAnim); st.outAnim = cancelWaapi(st.outAnim);
    hidePrevLayer(st.prevEl);
  };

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
    Object.assign(sheetEl.style, { transition: '', transform: '', transformOrigin: '', opacity: '' });
  }
  function setSheetFrame(transform, opacity, transition = 'none') {
    if (sheetEl) Object.assign(sheetEl.style, { transition, transformOrigin: ORIGIN, transform, opacity });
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
    views.style.transition = '';
    views.style.transform = '';
  }

  function readLiveSheetFrame() {
    if (!sheetEl || !sheetEl.classList.contains('open')) return { tf: '', y: 0 };
    let tf = sheetEl.style.transform || '';
    if (!tf && activeSheetAnim) {
      const cs = getHostWin()?.getComputedStyle?.(sheetEl);
      if (cs?.transform && cs.transform !== 'none') tf = cs.transform;
    }
    const y = tf ? parseTranslateY(tf) : 0;
    return { tf: tf ? `translate3d(0, ${y.toFixed(1)}px, 0) scale(1)` : '', y };
  }

  function cancel() {
    cancelSheetMotion(); cancelFlip();
    cancelLayerSwap(coverSt); cancelLayerSwap(fbSt);
    miniDragging = false; dismissOffsetY = 0; dragAppHeight = 0;
    clearBgScale(); clearSheetInline();
  }

  function clearDragState() {
    cancelSheetMotion(); cancelFlip();
    miniDragging = false; dismissOffsetY = 0; dragAppHeight = 0;
    clearBgScale();
    appEl?.classList.remove('np-dragging');
    sheetEl?.classList.remove('is-dragging');
  }

  function runSheetWaapi(frames, duration, onFinish) {
    sheetEl.style.transformOrigin = ORIGIN;
    let settled = false;
    const done = () => { if (!settled) { settled = true; onFinish(); } };
    activeSheetAnim = sheetEl.animate(frames, { duration, easing: SPRING_EASE, fill: 'forwards' });
    activeSheetAnim.onfinish = done;
    activeTimer = setTimeout(done, duration + 30);
  }

  function animateOpen({ animate = true, fromDrag = false, fromIsland = false, onComplete } = {}) {
    const wasOpen = Boolean(sheetEl?.classList.contains('open'));
    const live = wasOpen ? readLiveSheetFrame() : { tf: '', y: 0 };
    clearBgScale(); cancelSheetMotion(); cancelFlip();
    miniDragging = false; dismissOffsetY = 0; dragAppHeight = 0;
    appEl?.classList.remove('np-dragging'); appEl?.classList.add('np-open');
    sheetEl?.classList.remove('is-dragging'); sheetEl?.classList.add('open');

    if (!sheetEl || !animate || prefersReducedMotion() || (wasOpen && !fromDrag && !live.tf)) {
      clearSheetInline(); onComplete?.(); return;
    }
    const useIslandOpen = Boolean(fromIsland && !wasOpen);
    const dur = useIslandOpen ? ISLAND_OPEN_MS : OPEN_MS;
    const startTf = useIslandOpen ? 'translate3d(0, -16px, 0) scale(0.92)' : (live.tf || `translate3d(0, ${getAppHeight().toFixed(1)}px, 0) scale(1)`);
    const startOp = useIslandOpen ? 0 : 1;
    clearSheetInline();

    if (typeof sheetEl.animate === 'function') {
      runSheetWaapi(
        [{ transform: startTf, opacity: startOp }, { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 }],
        dur,
        () => { cancelSheetMotion(); clearSheetInline(); onComplete?.(); }
      );
      return;
    }
    setSheetFrame(startTf, String(startOp));
    void sheetEl.offsetWidth;
    setSheetFrame('translate3d(0, 0, 0) scale(1)', '1', `transform ${dur}ms ${SPRING_EASE}, opacity ${dur}ms ${SPRING_EASE}`);
    activeTimer = setTimeout(() => { activeTimer = null; clearSheetInline(); onComplete?.(); }, dur + 20);
  }

  function animateClose({ animate = true, fromDrag = false, onComplete } = {}) {
    const wasOpen = Boolean(sheetEl?.classList.contains('open'));
    const live = wasOpen ? readLiveSheetFrame() : { tf: '', y: 0 };
    clearBgScale(); cancelSheetMotion(); cancelFlip();
    miniDragging = false; dismissOffsetY = 0; dragAppHeight = 0;
    appEl?.classList.remove('np-open', 'np-dragging');
    sheetEl?.classList.remove('is-dragging');

    if (!sheetEl || !wasOpen || !animate || prefersReducedMotion()) {
      sheetEl?.classList.remove('open'); clearSheetInline(); onComplete?.(); return;
    }
    const [dur, appH] = [fromDrag ? DRAG_CLOSE_MS : CLOSE_MS, getAppHeight()];
    const startTf = live.tf || 'translate3d(0, 0, 0) scale(1)';
    clearSheetInline();

    if (typeof sheetEl.animate === 'function') {
      runSheetWaapi(
        [{ transform: startTf, opacity: 1 }, { transform: `translate3d(0, ${appH.toFixed(1)}px, 0) scale(1)`, opacity: 1 }],
        dur,
        () => { sheetEl?.classList.remove('open'); cancelSheetMotion(); clearSheetInline(); onComplete?.(); }
      );
      return;
    }
    setSheetFrame(startTf, '1');
    void sheetEl.offsetWidth;
    setSheetFrame(`translate3d(0, ${appH.toFixed(1)}px, 0) scale(1)`, '1', `transform ${dur}ms ${SPRING_EASE}`);
    activeTimer = setTimeout(() => { activeTimer = null; sheetEl?.classList.remove('open'); clearSheetInline(); onComplete?.(); }, dur + 20);
  }

  function beginMiniDrag() {
    cancelSheetMotion(); cancelFlip();
    if (!sheetEl) return false;
    miniDragging = true; dismissOffsetY = 0;
    dragAppHeight = getAppHeight();
    appEl?.classList.remove('np-open'); appEl?.classList.add('np-dragging');
    sheetEl.classList.add('open', 'is-dragging');
    setSheetFrame(`translate3d(0, ${dragAppHeight.toFixed(1)}px, 0) scale(1)`, '1');
    setBgScale(0);
    return true;
  }

  function updateMiniDrag(upDy) {
    if (!miniDragging || !sheetEl) return;
    const appH = dragAppHeight || getAppHeight();
    const ty = Math.max(0, appH - Math.max(0, (Number(upDy) || 0) * 1.05));
    const p = clamp01(1 - ty / Math.max(1, appH));
    setSheetFrame(`translate3d(0, ${ty.toFixed(1)}px, 0) scale(1)`, '1');
    setBgScale(p);
  }

  function finishMiniDrag(commit, modeOrCb, maybeCb) {
    const onComplete = typeof modeOrCb === 'function' ? modeOrCb : maybeCb;
    const wasDragging = miniDragging;
    miniDragging = false; dragAppHeight = 0; clearBgScale();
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
    dragAppHeight = getAppHeight();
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
    const appH = dragAppHeight || getAppHeight();
    setSheetFrame(`translate3d(0, ${ty.toFixed(1)}px, 0) scale(1)`, '1');
    setBgScale(1 - clamp01(ty / Math.max(1, appH * 0.65)));
  }

  function snapBackDismiss(isStillOpen) {
    const live = readLiveSheetFrame();
    dismissOffsetY = 0; dragAppHeight = 0; clearBgScale(); cancelSheetMotion();
    appEl?.classList.remove('np-dragging'); sheetEl?.classList.remove('is-dragging');
    if (!sheetEl) return;
    clearSheetInline();
    if (prefersReducedMotion() || !live.tf) return;
    if (typeof sheetEl.animate === 'function') {
      runSheetWaapi(
        [{ transform: live.tf, opacity: 1 }, { transform: 'translate3d(0, 0, 0) scale(1)', opacity: 1 }],
        SNAP_MS,
        () => { cancelSheetMotion(); if (!isStillOpen || isStillOpen()) clearSheetInline(); }
      );
      return;
    }
    setSheetFrame(live.tf, '1');
    void sheetEl.offsetWidth;
    setSheetFrame('translate3d(0, 0, 0) scale(1)', '1', `transform ${SNAP_MS}ms ${SPRING_EASE}`);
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
        { transform: `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) scale(${startScale.toFixed(4)})` },
        { transform: `translate3d(0, 0, 0) scale(${baseEndScale})` },
      ],
      { duration: FLIP_MS, easing: SPRING_EASE }
    );
    const cleanup = () => { clearFlipZ?.(); clearFlipZ = null; activeFlipAnim = null; };
    activeFlipAnim.onfinish = cleanup;
    activeFlipAnim.oncancel = cleanup;
  }

  function runLayerCrossfade(st, mainEl, prevEl, nextUrl, { animate, direction, duration, fullbleed = false } = {}) {
    if (!mainEl || !nextUrl) return;
    st.prevEl = prevEl || null;
    const prevUrl = st.curUrl || mainEl.getAttribute?.('src') || '';
    const canAnim = Boolean(animate && prevUrl && !prefersReducedMotion() && typeof mainEl.animate === 'function');
    if (!canAnim) { cancelLayerSwap(st); st.curUrl = nextUrl; mainEl.src = nextUrl; return; }
    if (prevUrl === nextUrl) {
      if (!fullbleed && (direction === 'next' || direction === 'prev')) {
        st.inAnim = cancelWaapi(st.inAnim);
        try {
          st.inAnim = mainEl.animate([{ transform: 'scale(0.975)' }, { transform: 'scale(1)' }], { duration: 220, easing: SPRING_EASE });
          const clr = () => { st.inAnim = null; };
          st.inAnim.onfinish = clr; st.inAnim.oncancel = clr;
        } catch { st.inAnim = null; }
      }
      return;
    }
    st.cancelLoad?.(); st.cancelLoad = null;
    const seq = ++st.seq;
    if (prevEl) {
      if (prevEl.getAttribute?.('src') !== prevUrl) prevEl.src = prevUrl;
      if (prevEl.style) { prevEl.style.visibility = 'visible'; prevEl.style.opacity = '1'; }
    }
    st.cancelLoad = preloadCoverUrl(nextUrl, () => {
      if (seq !== st.seq) return;
      st.cancelLoad = null; st.inAnim = cancelWaapi(st.inAnim); st.outAnim = cancelWaapi(st.outAnim);
      st.curUrl = nextUrl; mainEl.src = nextUrl;
      const inFrom = fullbleed ? 'scale(1.04)'
        : direction === 'next' ? 'translate3d(18px, 0, 0) scale(0.95)'
          : direction === 'prev' ? 'translate3d(-18px, 0, 0) scale(0.95)' : 'scale(1.045)';
      const outTo = fullbleed ? 'scale(1)'
        : direction === 'next' ? 'translate3d(-14px, 0, 0) scale(0.96)'
          : direction === 'prev' ? 'translate3d(14px, 0, 0) scale(0.96)' : 'scale(0.965)';
      try {
        st.inAnim = mainEl.animate([{ opacity: 0, transform: inFrom }, { opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }], { duration, easing: SPRING_EASE });
        if (prevEl && typeof prevEl.animate === 'function') {
          st.outAnim = prevEl.animate([{ opacity: 1, transform: 'translate3d(0, 0, 0) scale(1)' }, { opacity: 0, transform: outTo }], { duration, easing: SPRING_EASE });
        }
        const done = () => { st.inAnim = null; st.outAnim = null; hidePrevLayer(prevEl); };
        st.inAnim.onfinish = done;
        st.inAnim.oncancel = () => { st.inAnim = null; };
      } catch { st.inAnim = null; st.outAnim = null; hidePrevLayer(prevEl); }
    });
  }

  function transitionCovers({ coverImg, coverPrevImg, fullbleedImg, fullbleedPrevImg, compactCover, miniCover, nextUrl, direction = 'jump', sheetOpen = false, mode = 'cover', appOpen = false, panelVisible = true } = {}) {
    if (!nextUrl) return;
    runLayerCrossfade(coverSt, coverImg, coverPrevImg, nextUrl, { animate: panelVisible && sheetOpen && mode === 'cover', direction, duration: COVER_SWAP_MS, fullbleed: false });
    runLayerCrossfade(fbSt, fullbleedImg, fullbleedPrevImg, nextUrl, { animate: panelVisible && sheetOpen && mode === 'fullcover', direction, duration: FB_SWAP_MS, fullbleed: true });
    swapImgSoft(compactCover, nextUrl, { animate: panelVisible && sheetOpen && isCompactMode(mode) });
    swapImgSoft(miniCover, nextUrl, { animate: panelVisible && appOpen && !sheetOpen });
  }

  return {
    animateOpen, animateClose, beginMiniDrag, updateMiniDrag, finishMiniDrag,
    runCoverCompactFlip, runCoverLyricsFlip: runCoverCompactFlip, transitionCovers,
    beginDismissDrag, applyDismissDrag, snapBackDismiss, clearDragState, cancel, destroy: cancel,
  };
}
