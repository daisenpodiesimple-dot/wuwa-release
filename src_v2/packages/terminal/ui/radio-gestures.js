/**
 * @file radio-gestures.js
 * @description 电台手势统一绑定（复用 ui/kit/gestures.js 与 DisposableStore 管理垂直跟手拖拽、滑条拖拽与横向拖滚）
 */

import { DisposableStore } from '../../../shared/utils/dom.js';
import { getHostWin } from '../core/host-env.js';
import { bindSwipeGesture, bindHorizontalDragScroll as kitBindHorizontalDragScroll } from './kit/gestures.js';

function createFrameBatcher(hw) {
  const win = hw || getHostWin();
  const raf = typeof win?.requestAnimationFrame === 'function' ? win.requestAnimationFrame.bind(win)
    : (typeof globalThis.requestAnimationFrame === 'function' ? globalThis.requestAnimationFrame.bind(globalThis) : null);
  const caf = typeof win?.cancelAnimationFrame === 'function' ? win.cancelAnimationFrame.bind(win)
    : (typeof globalThis.cancelAnimationFrame === 'function' ? globalThis.cancelAnimationFrame.bind(globalThis) : null);
  let rafId = 0;
  let pending = null;
  return {
    schedule(fn) {
      if (!raf) { fn(); return; }
      pending = fn;
      if (!rafId) rafId = raf(() => { rafId = 0; const next = pending; pending = null; next?.(); });
    },
    cancel() { pending = null; if (rafId && caf) caf(rafId); rafId = 0; },
    nextFrame(fn) { if (raf) raf(fn); else setTimeout(fn, 16); },
  };
}

/** 绑定垂直跟手拖拽（支持跨 iframe 宿主监听、pointer capture 防断线、单次几何缓存与瞬时速度计算） */
export function bindVerticalDrag({ el, store, hw, doc, getScale, onDragEndStamp }, { dir, canStart, onStart, onMove, onEnd }) {
  if (!el || !store) return;
  const winTarget = hw && typeof hw.addEventListener === 'function' ? hw : doc;
  const batcher = createFrameBatcher(hw);
  let [st, lastMoveEv, lastOwnEnd] = [null, null, 0];
  const releaseCap = (id) => { try { el.releasePointerCapture?.(id); } catch { /* ignore */ } };

  const finish = (e, canceled = false) => {
    batcher.cancel();
    if (!st) return;
    const cur = st;
    st = null;
    releaseCap(cur.id);
    if (!cur.active) return;
    const now = performance.now();
    lastOwnEnd = now;
    onDragEndStamp?.(now);
    const dy = Number.isFinite(e?.clientY) ? ((e.clientY - cur.y0) / cur.scale) * dir : cur.lastDy;
    onEnd(dy, now - cur.prevT > 90 ? 0 : cur.instVy, canceled);
  };

  const onMoveEv = (e) => {
    if (e === lastMoveEv || !st || e.pointerId !== st.id) return;
    lastMoveEv = e;
    const scale = st.scale;
    const [dx, dy] = [(e.clientX - st.x0) / scale, ((e.clientY - st.y0) / scale) * dir];
    if (!st.active) {
      if (dy > 8 && Math.abs(dy) > Math.abs(dx) * 1.15) {
        try { el.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
        if (onStart(e) === false) { releaseCap(e.pointerId); st = null; return; }
        st.active = true;
      } else if (dy < -8 || Math.abs(dx) > 12) {
        st = null;
        return;
      } else {
        return;
      }
    }
    const [now, stepDy] = [performance.now(), ((e.clientY - st.prevY) / scale) * dir];
    const dtRaw = now - st.prevT;
    if (dtRaw >= 4 || Math.abs(stepDy) > 0.5) {
      const v = stepDy / Math.max(8, dtRaw);
      st.instVy = (!st.hasVel || dtRaw > 45 || v * st.instVy < 0) ? v : (st.instVy * 0.4 + v * 0.6);
      [st.hasVel, st.prevY, st.prevT] = [true, e.clientY, now];
    }
    st.lastDy = dy;
    const activeSt = st;
    batcher.schedule(() => { if (st === activeSt && activeSt.active) onMove(activeSt.lastDy); });
  };

  const onEndEv = (e) => { if (st && e.pointerId === st.id) finish(e, e.type === 'pointercancel'); };

  store.listen(el, 'pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (st?.active) {
      if (e.pointerType === 'mouse' || e.pointerId === st.id) finish(e, true);
      else return;
    }
    if (canStart && !canStart(e)) { st = null; return; }
    batcher.cancel();
    const now = performance.now();
    const scale = Number(getScale?.()) || 1;
    st = { id: e.pointerId, x0: e.clientX, y0: e.clientY, prevY: e.clientY, prevT: now, instVy: 0, lastDy: 0, scale, active: false, hasVel: false };
  });

  [['pointermove', onMoveEv], ['pointerup', onEndEv], ['pointercancel', onEndEv]].forEach(([ev, fn]) => {
    store.listen(el, ev, fn);
    if (winTarget && winTarget !== el) store.listen(winTarget, ev, fn);
  });
  store.listen(el, 'lostpointercapture', (e) => {
    if (e.target === el && st?.active && e.pointerId === st.id) finish(null, true);
  });
  if (hw && typeof hw.addEventListener === 'function') store.listen(hw, 'blur', () => finish(null, true));
  store.listen(el, 'click', (e) => {
    if (performance.now() - lastOwnEnd < 180) { e.stopPropagation(); e.preventDefault(); }
  }, { capture: true });
  store.add(() => batcher.cancel());
}

/** 统一进度条与音量条指针拖拽（pointerdown 单次缓存矩形 + rAF 合批预览） */
export function bindScrubberDrag(trackEl, opts = {}) {
  if (!trackEl) return () => {};
  const localStore = new DisposableStore();
  if (opts.disposables?.add) opts.disposables.add(() => localStore.dispose());
  const batcher = createFrameBatcher(opts.hw);
  localStore.add(() => batcher.cancel());

  let [activeId, scrubbing, lastRatio, lastSeekTs, cachedLeft, cachedWidth] = [null, false, 0, 0, 0, 0];
  const ratioOf = (x) => (cachedWidth ? Math.max(0, Math.min(1, (x - cachedLeft) / cachedWidth)) : 0);

  localStore.listen(trackEl, 'pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.stopPropagation();
    const r = trackEl.getBoundingClientRect();
    cachedLeft = r.left;
    cachedWidth = r.width;
    activeId = e.pointerId;
    scrubbing = true;
    try { trackEl.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
    trackEl.classList.add('is-scrubbing');
    lastRatio = ratioOf(e.clientX);
    const dur = opts.getDuration?.() || 0;
    opts.onStart?.();
    opts.onPreview?.(lastRatio, lastRatio * dur);
  });
  localStore.listen(trackEl, 'pointermove', (e) => {
    if (!scrubbing || e.pointerId !== activeId) return;
    e.stopPropagation();
    lastRatio = ratioOf(e.clientX);
    const dur = opts.getDuration?.() || 0;
    const ratioSnapshot = lastRatio;
    batcher.schedule(() => { if (scrubbing) opts.onPreview?.(ratioSnapshot, ratioSnapshot * dur); });
    const now = performance.now();
    if (dur > 0 && now - lastSeekTs > 95) { lastSeekTs = now; opts.onSeek?.(lastRatio, true); }
  });
  const finish = (e) => {
    if (!scrubbing || e.pointerId !== activeId) return;
    e.stopPropagation();
    batcher.cancel();
    const finalRatio = Number.isFinite(e.clientX) ? ratioOf(e.clientX) : lastRatio;
    if (e.type !== 'pointercancel') opts.onSeek?.(finalRatio, false);
    scrubbing = false;
    activeId = null;
    trackEl.classList.remove('is-scrubbing');
    try { trackEl.releasePointerCapture?.(e.pointerId); } catch { /* ignore */ }
    opts.onEnd?.();
  };
  localStore.listen(trackEl, 'pointerup', finish);
  localStore.listen(trackEl, 'pointercancel', finish);
  localStore.listen(trackEl, 'click', (e) => e.stopPropagation());
  return () => localStore.dispose();
}

/** 绑定 Mini-Player（左右切歌 + 上拉展开）与 NowPlayingSheet（下拉关闭） */
export function bindRadioSheetGestures(ctx) {
  const {
    els, sheetEl, viewEl, appEl, store, hw, doc,
    audio, morph, lyricsUI, uiKit,
    getScale, isSheetOpen, setSheetOpen, getMode, isMoreOpen,
    applyModeClasses, scheduleAutoHide, wakeControls, open, close, onStateChange,
  } = ctx;

  let suppressMiniTapUntil = 0;
  let lastDragEndAt = 0;
  const swipeFbBatcher = createFrameBatcher(hw);
  const dragEnv = { store, hw, doc, getScale, onDragEndStamp: (ts) => { lastDragEndAt = ts; } };

  if (els.miniPlayer) {
    bindSwipeGesture(els.miniPlayer, {
      disposables: store,
      win: hw,
      direction: 'both',
      threshold: 44,
      minFlickDistance: 22,
      velocityThreshold: 0.35,
      axisLockDistance: 8,
      axisRatio: 1.15,
      checkScrollAncestor: false,
      noSwipeSelector: 'button',
      getScale,
      canStart: () => !isSheetOpen() && !appEl?.classList?.contains('np-dragging'),
      onStart: () => { els.miniPlayer.classList.add('is-swiping'); },
      onMove: (dx) => { els.miniPlayer.style.transform = `translateX(${Math.max(-44, Math.min(44, dx)).toFixed(1)}px)`; },
      onCancel: () => { els.miniPlayer.classList.remove('is-swiping'); els.miniPlayer.style.transform = ''; },
      onCommit: (dir) => {
        els.miniPlayer.classList.remove('is-swiping', 'swipe-feedback-next', 'swipe-feedback-prev');
        els.miniPlayer.style.transform = '';
        suppressMiniTapUntil = performance.now() + 200;
        const cls = dir === 'next' ? 'swipe-feedback-next' : 'swipe-feedback-prev';
        swipeFbBatcher.nextFrame(() => els.miniPlayer?.classList?.add(cls));
        if (dir === 'next') audio.next(); else audio.prev();
      },
    });

    bindVerticalDrag({ ...dragEnv, el: els.miniPlayer }, {
      dir: -1,
      canStart: (e) => !isSheetOpen() && !e.target?.closest?.('button'),
      onStart: () => {
        if (isSheetOpen() || els.miniPlayer?.classList?.contains('is-swiping')) return false;
        const ok = morph.beginMiniDrag();
        if (ok) applyModeClasses(getMode(), { preserveControls: true });
        return ok;
      },
      onMove: (upDy) => morph.updateMiniDrag(upDy),
      onEnd: (upDy, instVy, canceled) => {
        suppressMiniTapUntil = performance.now() + 260;
        const commit = !canceled && instVy >= -0.25 && (upDy >= 90 || (upDy >= 36 && instVy > 0.38));
        if (commit) {
          setSheetOpen(true);
          viewEl?.classList.add('fx-radio-np-open');
          if (getMode() === 'lyrics') scheduleAutoHide();
          onStateChange?.();
        }
        morph.finishMiniDrag(commit, (opened) => {
          const isOpen = Boolean(opened);
          setSheetOpen(isOpen);
          viewEl?.classList.toggle('fx-radio-np-open', isOpen);
          if (isOpen) {
            hw?.requestAnimationFrame?.(() => uiKit.setMarqueeText(els.npTitle, audio.getCurrentTrack()?.title || '先约电台'));
            if (getMode() === 'lyrics') { lyricsUI.scrollToCurrent(true); scheduleAutoHide(); }
          }
          onStateChange?.();
        });
      },
    });

    store.listen(els.miniPlayer, 'click', (e) => {
      if (!e.target?.closest?.('button') && performance.now() >= suppressMiniTapUntil) {
        open(getMode(), { animate: true, preserveControls: true });
      }
    });
  }

  if (sheetEl) {
    const noSwipeSel = 'button:not(.np-grabber-zone), .np-progress-track, .np-volume-track, .np-volume-block, .np-more-popover';
    let [dismissFromLyricsStage, dismissWasHidden] = [false, false];

    bindVerticalDrag({ ...dragEnv, el: sheetEl }, {
      dir: 1,
      canStart: (e) => isSheetOpen() && !isMoreOpen() && !e.target?.closest?.(noSwipeSel)
        && !(getMode() === 'lyrics' && e.target?.closest?.('.np-lyrics-stage') && (e.pointerType === 'mouse' || (els.npLyricsScroll?.scrollTop || 0) > 1 || lyricsUI?.isUserBrowsing?.() || sheetEl?.classList?.contains('controls-hidden')))
        && !(getMode() === 'queue' && e.target?.closest?.('.np-queue-stage') && (els.npQueueScroll?.scrollTop || 0) > 1),
      onStart: (e) => {
        dismissFromLyricsStage = Boolean(getMode() === 'lyrics' && e.target?.closest?.('.np-lyrics-stage'));
        dismissWasHidden = Boolean(sheetEl?.classList?.contains('controls-hidden'));
        return morph.beginDismissDrag();
      },
      onMove: (dy) => morph.applyDismissDrag(dy),
      onEnd: (dy, instVy, canceled) => {
        if (!canceled && instVy >= -0.25 && (dy >= 110 || (dy >= 42 && instVy > 0.4))) {
          close({ animate: true, fromDrag: true });
        } else {
          morph.snapBackDismiss(() => isSheetOpen());
          if (dismissFromLyricsStage && getMode() === 'lyrics' && lyricsUI?.isUserBrowsing?.()) {
            lyricsUI.resetBrowse(false);
            if (!dismissWasHidden) wakeControls();
          }
        }
        dismissFromLyricsStage = false;
      },
    });
  }

  return { getLastDragEndAt: () => lastDragEndAt };
}

/** 复用 ui/kit/gestures.js 绑定单行标签条横向拖滚，并保留 .h-shelf 鼠标横向拖拽不抢垂直滚轮 */
export function bindHorizontalDragScroll({ rootEl, store, hw, getScale }) {
  if (!rootEl || !store) return;
  ['#homeTagQuickBar', '#npTagRow'].forEach((sel) => {
    const el = rootEl.querySelector?.(sel);
    if (el) kitBindHorizontalDragScroll(el, { disposables: store, win: hw });
  });

  const filterPanel = rootEl.querySelector?.('#searchFilterPanel');
  let chipStop = null;
  const syncChipBar = () => {
    chipStop?.();
    chipStop = null;
    const chipEl = filterPanel?.querySelector?.('.search-mood-row:not(.is-open) .search-chip-scroll');
    if (chipEl) chipStop = kitBindHorizontalDragScroll(chipEl, { win: hw });
  };
  syncChipBar();
  const MO = hw?.MutationObserver || globalThis.MutationObserver;
  if (filterPanel && MO) {
    const obs = new MO((records) => {
      if (!records || records.some((r) => r.type === 'childList' || r.target?.classList?.contains?.('search-mood-row'))) {
        syncChipBar();
      }
    });
    obs.observe(filterPanel, { childList: true, subtree: true, attributes: true, attributeFilter: ['class'] });
    store.add(() => { obs.disconnect(); chipStop?.(); chipStop = null; });
  } else {
    store.add(() => { chipStop?.(); chipStop = null; });
  }

  const winTarget = hw && typeof hw.addEventListener === 'function' ? hw : rootEl;
  const hBatcher = createFrameBatcher(hw);
  let [st, suppressClickUntil] = [null, 0];
  const endDrag = () => {
    hBatcher.cancel();
    if (!st) return;
    const cur = st;
    st = null;
    cur.scroller.classList.remove('is-hdragging');
    if (cur.dragged) suppressClickUntil = performance.now() + 180;
  };
  store.listen(rootEl, 'pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    const scroller = e.target?.closest?.('.h-shelf');
    if (!scroller || scroller.scrollWidth <= scroller.clientWidth + 2) return;
    hBatcher.cancel();
    const scale = Number(getScale?.()) || 1;
    st = { scroller, id: e.pointerId, x0: e.clientX, startLeft: scroller.scrollLeft, scale, dragged: false };
  });
  const onMove = (e) => {
    if (!st || e.pointerId !== st.id) return;
    const dx = (e.clientX - st.x0) / st.scale;
    if (!st.dragged) { if (Math.abs(dx) < 5) return; st.dragged = true; st.scroller.classList.add('is-hdragging'); }
    e.preventDefault?.();
    const activeSt = st;
    const nextLeft = activeSt.startLeft - dx;
    hBatcher.schedule(() => { if (st === activeSt && activeSt.dragged) activeSt.scroller.scrollLeft = nextLeft; });
  };
  const onUp = (e) => { if (st && e.pointerId === st.id) endDrag(); };
  [['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onUp]].forEach(([ev, fn]) => {
    store.listen(rootEl, ev, fn);
    if (winTarget && winTarget !== rootEl) store.listen(winTarget, ev, fn);
  });
  if (hw && typeof hw.addEventListener === 'function') store.listen(hw, 'blur', endDrag);
  store.add(() => hBatcher.cancel());
  store.listen(rootEl, 'dragstart', (e) => { if (e.target?.closest?.('.h-shelf')) e.preventDefault(); });
  store.listen(rootEl, 'click', (e) => {
    if (performance.now() < suppressClickUntil) { e.preventDefault(); e.stopPropagation(); }
  }, { capture: true });
}

/** 绑定播放页进度条与音量条指针拖拽（含键盘音量微调） */
export function bindNpScrubbers({
  progressTrack, volumeTrack, store, audio, utils,
  onProgressStart, onProgressPreview, onProgressEnd,
  onVolumeStart, onVolumePreview, onVolumeEnd, onWakeControls,
}) {
  const clamp = (v) => Math.max(0, Math.min(1, Number(v) || 0));
  bindScrubberDrag(progressTrack, {
    disposables: store,
    getDuration: () => audio.audio?.duration || 0,
    onStart: onProgressStart,
    onPreview: (r, sec) => onProgressPreview(clamp(r), sec, audio.audio?.duration || 0),
    onSeek: (r, p) => { if (!p) audio.seekRatio(r); },
    onEnd: onProgressEnd,
  });
  bindScrubberDrag(volumeTrack, {
    disposables: store,
    getDuration: () => 1,
    onStart: onVolumeStart,
    onPreview: (r) => { onVolumePreview(r); audio.setVolume(r, { persist: false }); },
    onSeek: (r, p) => { if (!p) audio.setVolume(r, { persist: true }); },
    onEnd: onVolumeEnd,
  });
  store.listen(volumeTrack, 'keydown', (e) => {
    const step = (e.key === 'ArrowLeft' || e.key === 'ArrowDown') ? -0.05 : ((e.key === 'ArrowRight' || e.key === 'ArrowUp') ? 0.05 : 0);
    if (step) { e.preventDefault(); e.stopPropagation(); audio.setVolume(audio.getVolume() + step); onWakeControls?.(); }
  });
  return utils;
}
