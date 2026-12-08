/**
 * @file radio-now-playing-lyrics.js
 * @description 同步歌词渲染、18% 高位锚点锁高、O(1) 增量邻域更新、弹簧滚动与锁定/交互双形态状态机
 */

import { getHostWin } from '../core/host-env.js';
import { DisposableStore } from '../../../shared/utils/dom.js';
import {
  dampedSpringStep, createRafHelpers, buildLyricsListMarkup,
  applyActiveLineDistances, applyCountdownDom, bindLyricsResizeObserver,
} from './radio-lyrics-helpers.js';

const [LONG_PRESS_MS, DRAG_THRESHOLD_PX, LYRICS_INTERACTIVE_MS] = [350, 8, 4500];

export function createNowPlayingLyrics({ sheetEl, scrollEl, fullcoverPillEl, audio, lyricsMgr, islandUI, callbacks = {} }) {
  const hw = getHostWin();
  const stageEl = scrollEl?.parentElement || null;
  const store = new DisposableStore();
  const markedDistIndices = new Set();
  const { scheduleRaf, cancelRaf } = createRafHelpers(hw);

  let [currentTrackId, lines, lineEls, countdownEl, countdownDots] = ['', [], [], null, []];
  let [activeIdx, loadSeq, anchorStageHeight, lastStageHeight] = [-1, 0, 0, 0];
  let [lyricsInteractive, userBrowsing, interactiveTimer, cdSettleTimer] = [false, false, null, null];
  let [isPointerHeld, isTouchHeld] = [false, false];
  let [isProgrammaticScroll, ignoreScrollUntil, springRafId, springSeq] = [false, 0, null, 0];
  let [pressMeta, touchY0, suppressClickUntil, destroyed] = [null, null, 0, false];
  let [lastCdActive, lastCdTarget, lastCdMask, lastPillText] = [false, -1, -1, ''];

  const clearTimer = (t) => { if (t) clearTimeout(t); return null; };
  const isHolding = () => isPointerHeld || isTouchHeld;

  function syncStagePadding() {
    if (!stageEl || !scrollEl) return 0;
    const h = stageEl.clientHeight || 0;
    if (h <= 0) return anchorStageHeight || 0;
    const isHidden = Boolean(sheetEl?.classList.contains('controls-hidden'));
    const prevAnchor = anchorStageHeight;
    if (!isHidden || !anchorStageHeight) anchorStageHeight = h;
    if (anchorStageHeight !== prevAnchor) scrollEl.style.setProperty('--lyrics-pad-top', `${Math.round(anchorStageHeight * 0.18)}px`);
    if (h !== lastStageHeight || anchorStageHeight !== prevAnchor) {
      lastStageHeight = h;
      scrollEl.style.setProperty('--lyrics-pad-bot', `${Math.round(Math.max(anchorStageHeight, h) + 260)}px`);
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
    isProgrammaticScroll = false;
  }

  function scrollActiveIntoView(instant = false) {
    if (!scrollEl || !stageEl || userBrowsing) return;
    const targetEl = lastCdActive && countdownEl && activeIdx < lastCdTarget ? countdownEl : (activeIdx >= 0 ? lineEls[activeIdx] : null);
    if (!targetEl && !lineEls.length) return;
    const h = syncStagePadding() || stageEl.clientHeight || 0;
    const maxTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
    const rawTop = targetEl ? (targetEl.offsetTop - Math.round(h * 0.18)) : 0;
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
    if (!countdownEl || !lines.length) return;
    const cd = lyricsMgr.findVocalCountdown(lines, currentTime);
    if (!cd || !lineEls[cd.targetIdx]) {
      if (lastCdActive) {
        [lastCdActive, lastCdTarget, lastCdMask] = [false, -1, -1];
        countdownEl.classList.remove('active');
        cdSettleTimer = clearTimer(cdSettleTimer);
        cdSettleTimer = setTimeout(() => {
          cdSettleTimer = null;
          if (!destroyed && !userBrowsing && sheetEl?.classList.contains('mode-lyrics')) scrollActiveIntoView(false);
        }, 290);
      }
      return;
    }
    cdSettleTimer = clearTimer(cdSettleTimer);
    const cdState = { lastCdActive, lastCdTarget, lastCdMask };
    applyCountdownDom(countdownEl, countdownDots, scrollEl, lineEls[cd.targetIdx], cd, cdState);
    ({ lastCdActive, lastCdTarget, lastCdMask } = cdState);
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
    [activeIdx, lineEls, countdownEl, countdownDots, lastCdActive, lastCdTarget, lastCdMask] = [-1, [], null, [], false, -1, -1];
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

  function enterUserBrowsing() {
    if (!lines.length) return;
    if (!userBrowsing || !lyricsInteractive) {
      userBrowsing = true;
      lyricsInteractive = true;
      stopSpring();
      applyInteractiveClasses();
    }
    callbacks.onHideControls?.();
    scheduleInteractiveTimeout();
  }

  function resetInteractive(scrollNow = false) {
    interactiveTimer = clearTimer(interactiveTimer);
    [isPointerHeld, isTouchHeld, pressMeta, touchY0] = [false, false, null, null];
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
    updateByTime(audio.audio?.currentTime || 0, true);
    callbacks.onLyricsLoaded?.({ track, lines });
  }

  function updateByTime(currentTime, forceJump = false) {
    if (!lines.length) { syncFullcoverAndIsland(); return; }
    const nextIdx = lyricsMgr.findActiveIndex(lines, currentTime);
    updateCountdown(currentTime);
    if (nextIdx === activeIdx && !forceJump) return;
    if (forceJump && scrollEl) {
      scrollEl.classList.add('no-lyric-trans');
      scheduleRaf(() => scrollEl?.classList.remove('no-lyric-trans'));
    }
    const prevIdx = activeIdx;
    activeIdx = nextIdx;
    applyActiveLineDistances(lineEls, prevIdx, nextIdx, markedDistIndices);
    syncFullcoverAndIsland();
    if (!userBrowsing && sheetEl?.classList.contains('mode-lyrics')) scrollActiveIntoView(forceJump);
  }

  function bindEvents() {
    if (!scrollEl || !stageEl) return;
    store.listen(scrollEl, 'scroll', () => {
      if (!isProgrammaticScroll && springRafId === null && performance.now() >= ignoreScrollUntil) enterUserBrowsing();
    }, { passive: true });
    store.listen(scrollEl, 'wheel', () => enterUserBrowsing(), { passive: true });
    store.listen(stageEl, 'touchstart', (e) => {
      if (e.touches?.length !== 1) return;
      touchY0 = e.touches[0].clientY;
      isTouchHeld = true;
      interactiveTimer = clearTimer(interactiveTimer);
    }, { passive: true });
    store.listen(stageEl, 'touchmove', (e) => {
      if (touchY0 === null || e.touches?.length !== 1) return;
      if (Math.abs(e.touches[0].clientY - touchY0) > DRAG_THRESHOLD_PX) enterUserBrowsing();
    }, { passive: true });
    const releaseTouch = () => { touchY0 = null; isTouchHeld = false; refreshInteractiveTimer(); };
    store.listen(stageEl, 'touchend', releaseTouch, { passive: true });
    store.listen(stageEl, 'touchcancel', releaseTouch, { passive: true });

    bindLyricsResizeObserver(hw, stageEl, store, () => {
      const prevAnchor = anchorStageHeight;
      syncStagePadding();
      if (!scrollEl || !sheetEl?.classList.contains('mode-lyrics')) return;
      if (anchorStageHeight !== prevAnchor) {
        if (!userBrowsing) scrollActiveIntoView(true);
      } else {
        const maxTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
        if (scrollEl.scrollTop > maxTop) setScrollTopSafe(maxTop);
      }
    });

    store.listen(stageEl, 'pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      isPointerHeld = true;
      interactiveTimer = clearTimer(interactiveTimer);
      const lineEl = e.target?.closest?.('.lyric-line') || null;
      if (lineEl && lyricsInteractive) lineEl.classList.add('is-pressed');
      pressMeta = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), moved: false, lineEl };
    });
    store.listen(stageEl, 'pointermove', (e) => {
      if (!pressMeta || e.pointerId !== pressMeta.id) return;
      if (Math.hypot(e.clientX - pressMeta.x, e.clientY - pressMeta.y) > DRAG_THRESHOLD_PX) {
        pressMeta.moved = true;
        pressMeta.lineEl?.classList.remove('is-pressed');
        enterUserBrowsing();
      }
    });
    const releasePress = (e) => {
      isPointerHeld = false;
      refreshInteractiveTimer();
      if (!pressMeta || e.pointerId !== pressMeta.id) return;
      const m = pressMeta;
      pressMeta = null;
      m.lineEl?.classList.remove('is-pressed');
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
      if (isHidden) {
        if (userBrowsing) { userBrowsing = false; scrollActiveIntoView(false); }
        enterInteractive('controls');
      } else {
        expireInteractiveState(true);
      }
    });
  }

  bindEvents();

  return {
    loadForTrack, updateByTime,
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
