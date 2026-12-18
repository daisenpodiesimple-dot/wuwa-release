/**
 * @file radio-now-playing-lyrics.js
 * @description 同步歌词渲染、27% 高位焦点锁高、O(1) 增量邻域景深距离更新、弹簧滚动与锁定/交互双形态状态机
 */

import { getHostWin } from '../core/host-env.js';
import { DisposableStore } from '../../../shared/utils/dom.js';
import {
  dampedSpringStep, createRafHelpers, buildLyricsListMarkup,
  applyActiveLineDistances, applyCountdownDom, bindLyricsResizeObserver, bindLyricsMouseDrag,
} from './radio-lyrics-helpers.js';

const [LONG_PRESS_MS, DRAG_THRESHOLD_PX, LYRICS_INTERACTIVE_MS] = [350, 8, 4500];
const [LYRICS_PAD_TOP_PX, LYRICS_FOCAL_RATIO, LYRICS_FOCAL_MAX_PX] = [40, 0.21, 118];

export function createNowPlayingLyrics({ sheetEl, scrollEl, fullcoverPillEl, audio, lyricsMgr, islandUI, callbacks = {} }) {
  const hw = getHostWin();
  const stageEl = scrollEl?.parentElement || null;
  const store = new DisposableStore();
  const markedDistIndices = new Set();
  const { scheduleRaf, cancelRaf } = createRafHelpers(hw);

  let [currentTrackId, lines, lineEls, countdownEl, countdownDots] = ['', [], [], null, []];
  let [activeIdx, domSyncedIdx, loadSeq, anchorStageHeight, lastStageHeight] = [-1, -1, 0, 0, 0];
  let [lyricsInteractive, userBrowsing, interactiveTimer, cdSettleTimer] = [false, false, null, null];
  let [isPointerHeld, isTouchHeld, panelVisible, dirtyTimeSync] = [false, false, true, false];
  let [isProgrammaticScroll, ignoreScrollUntil, springRafId, springSeq] = [false, 0, null, 0];
  let [pressMeta, touchY0, touchPrevY, touchDirAccum, lastScrollTop, suppressClickUntil, destroyed] = [null, null, null, 0, 0, 0, false];
  let [lastCdActive, lastCdTarget, lastCdMask, lastPillText] = [false, -1, -1, ''];
  let stopMouseMomentum = () => {};

  const clearTimer = (t) => { if (t) clearTimeout(t); return null; };
  const isHolding = () => isPointerHeld || isTouchHeld;

  const computeFocalOffset = (h) => Math.max(LYRICS_PAD_TOP_PX, Math.min(LYRICS_FOCAL_MAX_PX, Math.round((Number(h) || 0) * LYRICS_FOCAL_RATIO)));

  function syncStagePadding() {
    if (!stageEl || !scrollEl) return 0;
    const h = stageEl.clientHeight || 0;
    if (h <= 0) return anchorStageHeight || 0;
    const isHidden = Boolean(sheetEl?.classList.contains('controls-hidden'));
    const prevAnchor = anchorStageHeight;
    if (!isHidden || !anchorStageHeight) anchorStageHeight = h;
    if (anchorStageHeight !== prevAnchor) scrollEl.style.setProperty('--lyrics-pad-top', `${LYRICS_PAD_TOP_PX}px`);
    if (h !== lastStageHeight || anchorStageHeight !== prevAnchor) {
      lastStageHeight = h;
      scrollEl.style.setProperty('--lyrics-pad-bot', `${Math.round(Math.max(anchorStageHeight, h) + 240)}px`);
    }
    return anchorStageHeight;
  }

  function stopSpring() {
    springSeq += 1;
    if (springRafId !== null) { cancelRaf(springRafId); springRafId = null; }
  }

  function setScrollTopSafe(val) {
    if (!scrollEl) return;
    isProgrammaticScroll = true;
    ignoreScrollUntil = performance.now() + 220;
    scrollEl.scrollTop = val;
    lastScrollTop = scrollEl.scrollTop;
    isProgrammaticScroll = false;
  }

  function scrollActiveIntoView(instant = false) {
    if (!scrollEl || !stageEl || userBrowsing) return;
    const targetEl = lastCdActive && countdownEl && activeIdx < lastCdTarget ? countdownEl : (activeIdx >= 0 ? lineEls[activeIdx] : null);
    if (!targetEl && !lineEls.length) return;
    const h = syncStagePadding() || stageEl.clientHeight || 0;
    const maxTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
    const focalOffset = computeFocalOffset(h);
    const rawTop = targetEl ? (targetEl.offsetTop - focalOffset) : 0;
    const targetTop = Math.max(0, Math.min(maxTop, rawTop));

    stopSpring();
    const startTop = scrollEl.scrollTop;
    const delta = targetTop - startTop;
    if (instant || Math.abs(delta) < 0.75) { setScrollTopSafe(targetTop); return; }

    const seq = springSeq;
    let startTime = null;
    const tick = (now) => {
      if (seq !== springSeq) return;
      springRafId = null;
      if (destroyed || !scrollEl || userBrowsing || !sheetEl?.classList.contains('mode-lyrics')) { stopSpring(); return; }
      const ts = Number.isFinite(now) ? now : Date.now();
      if (startTime === null) startTime = ts - 12;
      const elapsed = Math.max(0, ts - startTime);
      const p0 = dampedSpringStep(elapsed);
      if (p0 >= 1 || elapsed >= 860) { setScrollTopSafe(targetTop); return; }
      setScrollTopSafe(startTop + delta * p0);
      springRafId = scheduleRaf(tick);
    };
    springRafId = scheduleRaf(tick);
  }

  function updateCountdown(currentTime) {
    if (!countdownEl || !lines.length) return { changed: false, collapsedTarget: -1 };
    const [wasActive, prevTarget] = [lastCdActive, lastCdTarget];
    const cd = lyricsMgr.findVocalCountdown(lines, currentTime);
    if (!cd || !lineEls[cd.targetIdx]) {
      if (lastCdActive) {
        [lastCdActive, lastCdTarget, lastCdMask] = [false, -1, -1];
        countdownEl.classList.remove('active');
        cdSettleTimer = clearTimer(cdSettleTimer);
        cdSettleTimer = setTimeout(() => { cdSettleTimer = null; if (!destroyed && !userBrowsing && sheetEl?.classList.contains('mode-lyrics')) scrollActiveIntoView(false); }, 360);
      }
      return { changed: wasActive, collapsedTarget: wasActive ? prevTarget : -1 };
    }
    cdSettleTimer = clearTimer(cdSettleTimer);
    const cdState = { lastCdActive, lastCdTarget, lastCdMask };
    applyCountdownDom(countdownEl, countdownDots, scrollEl, lineEls[cd.targetIdx], cd, cdState);
    ({ lastCdActive, lastCdTarget, lastCdMask } = cdState);
    return { changed: !wasActive || prevTarget !== lastCdTarget, collapsedTarget: -1 };
  }

  function syncFullcoverAndIsland() {
    const activeLine = activeIdx >= 0 && activeIdx < lines.length ? lines[activeIdx] : null;
    const text = activeLine?.text && !activeLine.isCredit ? activeLine.text : '';
    if (fullcoverPillEl && text !== lastPillText) {
      lastPillText = text;
      fullcoverPillEl.textContent = text;
      fullcoverPillEl.classList.toggle('has-text', Boolean(text));
    }
    islandUI?.updateLyric(activeLine && !activeLine.isCredit ? activeLine : null);
    callbacks.onActiveLyricChange?.(activeLine);
  }

  function renderLines(emptyTitle = '纯音乐 · 请静心聆听') {
    if (!scrollEl) return;
    stopSpring();
    cdSettleTimer = clearTimer(cdSettleTimer);
    markedDistIndices.clear();
    [activeIdx, domSyncedIdx, lineEls, countdownEl, countdownDots, lastCdActive, lastCdTarget, lastCdMask] = [-1, -1, [], null, [], false, -1, -1];
    const { isEmpty, html } = buildLyricsListMarkup(lines, emptyTitle);
    scrollEl.innerHTML = html;
    if (isEmpty) { syncFullcoverAndIsland(); return; }
    countdownEl = scrollEl.querySelector('.lyric-countdown');
    countdownDots = countdownEl ? Array.from(countdownEl.querySelectorAll('span')) : [];
    lineEls = Array.from(scrollEl.querySelectorAll('.lyric-line'));
    syncStagePadding();
    setScrollTopSafe(0);
    syncFullcoverAndIsland();
  }

  function applyInteractiveClasses() {
    scrollEl?.classList.toggle('lyrics-interactive', lyricsInteractive);
    scrollEl?.classList.toggle('user-browsing', userBrowsing);
  }

  function expireInteractiveState(scrollNow = true) {
    interactiveTimer = clearTimer(interactiveTimer);
    const wasBrowsing = userBrowsing;
    if (!lyricsInteractive && !wasBrowsing) return;
    lyricsInteractive = false;
    userBrowsing = false;
    applyInteractiveClasses();
    if (scrollNow && wasBrowsing) scrollActiveIntoView(false);
    if (audio.isPlaying) callbacks.onHideControls?.(); else callbacks.onWakeControls?.();
  }

  function scheduleInteractiveTimeout() {
    interactiveTimer = clearTimer(interactiveTimer);
    if (!lyricsInteractive || isHolding()) return;
    interactiveTimer = setTimeout(() => {
      interactiveTimer = null;
      if (destroyed || !lyricsInteractive) return;
      if (isHolding() || callbacks.isControlsBusy?.()) { scheduleInteractiveTimeout(); return; }
      expireInteractiveState(true);
    }, LYRICS_INTERACTIVE_MS);
  }

  function enterInteractive(source = 'controls') {
    lyricsInteractive = true;
    if (source === 'controls' && userBrowsing) userBrowsing = false;
    applyInteractiveClasses();
    if (source === 'controls') callbacks.onWakeControls?.();
    scheduleInteractiveTimeout();
  }

  function enterUserBrowsing(direction = 'down') {
    if (!lines.length) return;
    if (!userBrowsing || !lyricsInteractive) {
      userBrowsing = true;
      lyricsInteractive = true;
      stopSpring();
      applyInteractiveClasses();
    }
    if (direction === 'up') callbacks.onWakeControls?.();
    else if (direction === 'down') callbacks.onHideControls?.();
    scheduleInteractiveTimeout();
  }

  function resetInteractive(scrollNow = false) {
    interactiveTimer = clearTimer(interactiveTimer);
    stopMouseMomentum();
    [isPointerHeld, isTouchHeld, pressMeta, touchY0, touchPrevY, touchDirAccum] = [false, false, null, null, null, 0];
    const wasBrowsing = userBrowsing;
    if (!lyricsInteractive && !wasBrowsing) return;
    lyricsInteractive = false;
    userBrowsing = false;
    applyInteractiveClasses();
    if (scrollNow && wasBrowsing) scrollActiveIntoView(false);
  }

  function refreshInteractiveTimer() {
    if (lyricsInteractive && !isHolding()) scheduleInteractiveTimeout();
  }

  function seekToLine(idx, shouldKeepControlsVisible) {
    if (!lines[idx] || !lyricsInteractive) return;
    audio.seekSeconds(lines[idx].time);
    if (!audio.isPlaying) audio.play();
    userBrowsing = false;
    applyInteractiveClasses();
    updateByTime(lines[idx].time, false);
    if (springRafId === null) scrollActiveIntoView(false);
    if (shouldKeepControlsVisible) callbacks.onWakeControls?.();
    scheduleInteractiveTimeout();
  }

  async function loadForTrack(track) {
    const seq = ++loadSeq;
    currentTrackId = track?.id || '';
    lines = [];
    resetInteractive(false);
    cdSettleTimer = clearTimer(cdSettleTimer);

    if (!track || !track.hasLyrics || !track.lyrics) {
      renderLines('纯音乐 · 请静心聆听');
      callbacks.onLyricsLoaded?.({ track, lines });
      return;
    }
    renderLines('正在加载歌词...');
    const loaded = await lyricsMgr.loadTrackLyrics(track);
    if (destroyed || seq !== loadSeq || track.id !== currentTrackId) return;
    lines = Array.isArray(loaded) ? loaded : [];
    renderLines(lines.length ? '' : '暂无可用歌词');
    if (panelVisible) updateByTime(audio.audio?.currentTime || 0, true);
    else dirtyTimeSync = true;
    callbacks.onLyricsLoaded?.({ track, lines });
  }

  function updateByTime(currentTime, forceJump = false) {
    const sheetOpen = Boolean(sheetEl?.classList?.contains('open'));
    const needSheet = Boolean(panelVisible && sheetOpen && (sheetEl?.classList?.contains('mode-lyrics') || sheetEl?.classList?.contains('mode-fullcover')));
    const needIsland = Boolean(panelVisible && !sheetOpen && islandUI?.getState?.() === 'expanded');
    if (!forceJump && !needSheet && !needIsland) { dirtyTimeSync = true; return; }
    dirtyTimeSync = false;
    if (!lines.length) { syncFullcoverAndIsland(); return; }
    const nextIdx = lyricsMgr.findActiveIndex(lines, currentTime);
    const cdRes = needSheet && sheetEl?.classList?.contains('mode-lyrics') ? updateCountdown(currentTime) : { changed: false, collapsedTarget: -1 };
    const visualIdx = lastCdActive && nextIdx >= 0 && nextIdx < lastCdTarget && lines[nextIdx]?.isCredit ? -1 : nextIdx;
    const focusCdIdx = lastCdActive && visualIdx < 0 ? lastCdTarget : -1;
    const idxChanged = nextIdx !== activeIdx;
    const domChanged = (needSheet || forceJump) && (visualIdx !== domSyncedIdx || cdRes.changed);
    if (!idxChanged && !domChanged && !forceJump) return;
    if (forceJump && scrollEl) {
      scrollEl.classList.add('no-lyric-trans');
      scheduleRaf(() => scrollEl?.classList.remove('no-lyric-trans'));
    }
    activeIdx = nextIdx;
    if (needSheet || forceJump) {
      const jumped = forceJump || cdRes.changed || domSyncedIdx < 0 || Math.abs(visualIdx - domSyncedIdx) > 1;
      applyActiveLineDistances(lineEls, domSyncedIdx, visualIdx, markedDistIndices, focusCdIdx);
      if (jumped && lineEls.length) {
        const pastAnchor = visualIdx >= 0 ? visualIdx : (focusCdIdx >= 0 ? focusCdIdx : -1);
        for (let i = 0; i < lineEls.length; i++) {
          if (markedDistIndices.has(i)) continue;
          const rest = pastAnchor >= 0 && i < pastAnchor ? 'past' : 'far';
          if (lineEls[i].dataset.dist !== rest) lineEls[i].dataset.dist = rest;
        }
      }
      domSyncedIdx = visualIdx;
    }
    syncFullcoverAndIsland();
    const waitCollapse = !forceJump && cdRes.collapsedTarget >= 0 && cdRes.collapsedTarget === nextIdx;
    if (!userBrowsing && !waitCollapse && sheetEl?.classList.contains('mode-lyrics') && (needSheet || forceJump)) scrollActiveIntoView(forceJump);
  }

  function bindEvents() {
    if (!scrollEl || !stageEl) return;
    lastScrollTop = scrollEl.scrollTop || 0;
    store.listen(scrollEl, 'scroll', () => {
      const curTop = scrollEl.scrollTop || 0;
      const delta = curTop - lastScrollTop;
      lastScrollTop = curTop;
      if (!isProgrammaticScroll && springRafId === null && performance.now() >= ignoreScrollUntil && Math.abs(delta) >= 2) {
        enterUserBrowsing(delta < 0 ? 'up' : 'down');
      }
    }, { passive: true });
    store.listen(scrollEl, 'wheel', (e) => {
      const dy = Number(e?.deltaY) || 0;
      if (!lines.length || Math.abs(dy) < 1) return;
      stopMouseMomentum();
      enterUserBrowsing(dy < 0 ? 'up' : 'down');
    }, { passive: true });
    store.listen(stageEl, 'touchstart', (e) => {
      if (e.touches?.length !== 1) return;
      stopMouseMomentum();
      touchY0 = touchPrevY = e.touches[0].clientY;
      touchDirAccum = 0; isTouchHeld = true; interactiveTimer = clearTimer(interactiveTimer);
    }, { passive: true });
    store.listen(stageEl, 'touchmove', (e) => {
      if (touchY0 === null || e.touches?.length !== 1) return;
      const curY = e.touches[0].clientY;
      const step = curY - (touchPrevY ?? touchY0);
      touchPrevY = curY;
      if (step !== 0) touchDirAccum = touchDirAccum * step < 0 ? step : touchDirAccum + step;
      if (Math.abs(touchDirAccum) > DRAG_THRESHOLD_PX) enterUserBrowsing(touchDirAccum > 0 ? 'up' : 'down');
    }, { passive: true });
    const releaseTouch = () => { [touchY0, touchPrevY, touchDirAccum, isTouchHeld] = [null, null, 0, false]; refreshInteractiveTimer(); };
    store.listen(stageEl, 'touchend', releaseTouch, { passive: true });
    store.listen(stageEl, 'touchcancel', releaseTouch, { passive: true });

    stopMouseMomentum = bindLyricsMouseDrag({
      hw, stageEl, scrollEl, store, dragThresholdPx: DRAG_THRESHOLD_PX,
      setScrollTopSilent: (val) => setScrollTopSafe(val),
      onDragStart: () => { stopSpring(); pressMeta?.lineEl?.classList.remove('is-pressed'); },
      onDirection: (dir) => enterUserBrowsing(dir),
      onDragEnd: (didDrag) => { if (didDrag) suppressClickUntil = performance.now() + 260; },
    }).stopMomentum;

    bindLyricsResizeObserver(hw, stageEl, store, () => {
      const prevAnchor = anchorStageHeight;
      syncStagePadding();
      if (!scrollEl || !sheetEl?.classList.contains('mode-lyrics')) return;
      if (anchorStageHeight !== prevAnchor) { if (!userBrowsing) scrollActiveIntoView(true); }
      else {
        const maxTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
        if (scrollEl.scrollTop > maxTop) setScrollTopSafe(maxTop);
      }
    });

    store.listen(stageEl, 'pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      isPointerHeld = true; interactiveTimer = clearTimer(interactiveTimer);
      const lineEl = e.target?.closest?.('.lyric-line') || null;
      if (lineEl && lyricsInteractive) lineEl.classList.add('is-pressed');
      pressMeta = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false, lineEl };
    });
    store.listen(stageEl, 'pointermove', (e) => {
      if (!pressMeta || e.pointerId !== pressMeta.id) return;
      const dy = e.clientY - pressMeta.y;
      if (Math.hypot(e.clientX - pressMeta.x, dy) > DRAG_THRESHOLD_PX) {
        pressMeta.moved = true; pressMeta.lineEl?.classList.remove('is-pressed');
        if (e.pointerType !== 'mouse') enterUserBrowsing(dy > 0 ? 'up' : 'down');
      }
    });
    const releasePress = (e) => {
      isPointerHeld = false; refreshInteractiveTimer();
      if (!pressMeta || e.pointerId !== pressMeta.id) return;
      const m = pressMeta; pressMeta = null; m.lineEl?.classList.remove('is-pressed');
      if (m.moved || performance.now() - m.t >= LONG_PRESS_MS || e.type === 'pointercancel') suppressClickUntil = performance.now() + 260;
    };
    store.listen(stageEl, 'pointerup', releasePress);
    store.listen(stageEl, 'pointercancel', releasePress);

    store.listen(stageEl, 'click', (e) => {
      if (performance.now() < suppressClickUntil) return;
      const lineEl = e.target?.closest?.('.lyric-line');
      if (!lyricsInteractive) { enterInteractive('controls'); return; }
      const isHidden = Boolean(sheetEl?.classList.contains('controls-hidden'));
      if (lineEl) {
        const idx = Number(lineEl.getAttribute('data-index'));
        if (Number.isInteger(idx) && lines[idx]) seekToLine(idx, !isHidden && !userBrowsing);
        return;
      }
      if (isHidden) { if (userBrowsing) { userBrowsing = false; scrollActiveIntoView(false); } enterInteractive('controls'); }
      else expireInteractiveState(true);
    });
  }

  bindEvents();

  return {
    loadForTrack, updateByTime,
    syncNow: () => updateByTime(audio.audio?.currentTime || 0, true),
    setPanelVisible: (visible) => {
      panelVisible = Boolean(visible);
      if (panelVisible && dirtyTimeSync) updateByTime(audio.audio?.currentTime || 0, true);
    },
    scrollToCurrent: (instant = true) => scrollActiveIntoView(instant),
    resetBrowse: (scrollNow = false) => resetInteractive(scrollNow),
    resetInteractive, refreshInteractiveTimer,
    isInteractive: () => lyricsInteractive,
    isUserBrowsing: () => userBrowsing,
    destroy: () => {
      destroyed = true;
      stopSpring();
      interactiveTimer = clearTimer(interactiveTimer);
      cdSettleTimer = clearTimer(cdSettleTimer);
      store.dispose();
    },
  };
}
