/**
 * @file radio-island-ui.js
 * @description 鸣潮先约电台灵动岛 UI（纯合成展开收起、面板可见性门控 0 空转、transitionend 读写分离跑马灯）
 */

import { getHostDoc, getHostWin } from '../core/host-env.js';
import { DisposableStore, escHtml } from '../../../shared/utils/dom.js';
import { getDefaultOverlayStack } from './kit/overlay-stack.js';
import { createToastController } from './kit/toast.js';
import { swapImgSoft } from './radio-now-playing-morph.js';

const UI_ICONS = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.5 4.8c0-1.1 1.2-1.8 2.1-1.2l10.2 6.8c.9.6.9 1.8 0 2.4L9.6 19.6c-.9.6-2.1-.1-2.1-1.2V4.8z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4.4" height="15" rx="1.6"/><rect x="13.6" y="4.5" width="4.4" height="15" rx="1.6"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>',
  starFilled: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="12 2.5 15.1 8.7 21.9 9.7 16.9 14.5 18.1 21.2 12 18 5.9 21.2 7.1 14.5 2.1 9.7 8.9 8.7 12 2.5"/></svg>',
  starOutline: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2.8 14.9 8.7 21.4 9.6 16.7 14.2 17.8 20.7 12 17.6 6.2 20.7 7.3 14.2 2.6 9.6 9.1 8.7 12 2.8"/></svg>',
  spinner: '<span class="btn-spinner" aria-hidden="true"></span>',
};

function scheduleNextFrame(cb) {
  const hw = getHostWin();
  const raf = typeof hw?.requestAnimationFrame === 'function' ? hw.requestAnimationFrame.bind(hw) : globalThis.requestAnimationFrame?.bind?.(globalThis);
  const caf = typeof hw?.cancelAnimationFrame === 'function' ? hw.cancelAnimationFrame.bind(hw) : globalThis.cancelAnimationFrame?.bind?.(globalThis);
  if (raf) { const id = raf(cb); return () => caf?.(id); }
  const id = setTimeout(cb, 16);
  return () => clearTimeout(id);
}

function probeMarqueeSeparated(el, str, cancelMap, shouldApply) {
  if (!el) return;
  cancelMap.get(el)?.();
  cancelMap.set(el, scheduleNextFrame(() => {
    if (shouldApply && !shouldApply()) { cancelMap.delete(el); return; }
    const [cw, sw] = [el.clientWidth, el.scrollWidth];
    if (!cw || sw <= cw + 4) { cancelMap.delete(el); return; }
    const [dist, dur] = [sw + 44, Math.max(8, Math.round((sw + 44) / 24))];
    cancelMap.set(el, scheduleNextFrame(() => {
      cancelMap.delete(el);
      if ((shouldApply && !shouldApply()) || (el.dataset && el.dataset.fxMarqueeStr !== str)) return;
      const safe = escHtml(str);
      el.classList.add('is-marquee');
      el.style.setProperty('--marquee-dist', `-${dist}px`);
      el.style.setProperty('--marquee-dur', `${dur}s`);
      el.innerHTML = `<span class="marquee-track"><span class="marquee-item">${safe}</span><span class="marquee-gap"></span><span class="marquee-item" aria-hidden="true">${safe}</span></span>`;
    }));
  }));
}

export function createRadioUiKit() {
  const getStarSvg = (active) => (active ? UI_ICONS.starFilled : UI_ICONS.starOutline);
  const [bloomCancels, marqueeCancels] = [new WeakMap(), new WeakMap()];
  return {
    ICONS: UI_ICONS, getStarSvg,
    setPlayBtn(btn, isPlaying, isLoading) {
      if (!btn) return;
      btn.classList.toggle('is-loading-spinner', Boolean(isLoading));
      btn.innerHTML = isLoading ? UI_ICONS.spinner : (isPlaying ? UI_ICONS.pause : UI_ICONS.play);
    },
    setStarBtn(btn, favorited) { if (btn) { btn.classList.toggle('favorited', Boolean(favorited)); btn.innerHTML = getStarSvg(favorited); } },
    triggerBloom(el) {
      if (!el) return;
      bloomCancels.get(el)?.();
      el.classList.remove('glass-bloom');
      bloomCancels.set(el, scheduleNextFrame(() => { bloomCancels.delete(el); el.classList.add('glass-bloom'); }));
    },
    setMarqueeText(el, text) {
      if (!el) return;
      marqueeCancels.get(el)?.();
      const str = String(text || '');
      el.classList.remove('is-marquee'); el.style.removeProperty('--marquee-dist'); el.style.removeProperty('--marquee-dur');
      el.textContent = str;
      if (el.dataset) el.dataset.fxMarqueeStr = str;
      probeMarqueeSeparated(el, str, marqueeCancels);
    },
  };
}

export function createRadioIslandUI({ islandRootEl, hostPanelEl, audio, utils, uiKit, overlayStack = null, initialEnabled = true, callbacks = {} }) {
  const doc = getHostDoc() || islandRootEl?.ownerDocument;
  const stack = overlayStack || getDefaultOverlayStack();
  const store = new DisposableStore();
  const toastCtrl = createToastController({ container: hostPanelEl, doc, id: 'fx-island-toast-pill' });
  store.add(() => toastCtrl.teardown());
  const ac = typeof AbortController !== 'undefined' ? new AbortController() : null;
  if (ac) store.add(() => ac.abort());

  const g = (id) => islandRootEl?.querySelector(`#${id}`) || doc?.getElementById(id) || null;
  const islandEl = islandRootEl?.id === 'dynamicIsland' ? islandRootEl : g('dynamicIsland');
  const backdropEl = g('islandBackdrop');
  const expandedViewEl = islandEl?.querySelector('.island-expanded-view') || null;
  const [miniCoverEl, compactWaveEl, expandedWaveEl, expCoverEl, expCoverBtnEl, expMetaEl, expTitleEl, expArtistEl, openAppBtnEl] = [
    'islandMiniCover', 'islandCompactWave', 'islandExpandedWave', 'islandExpCover', 'islandExpCoverBtn',
    'islandExpMeta', 'islandExpTitle', 'islandExpArtist', 'islandOpenAppBtn',
  ].map(g);
  const [lyricRowEl, lyricTextEl, timeCurEl, timeTotEl, progressTrackEl, progressBufEl, progressFillEl, favBtnEl, prevBtnEl, playBtnEl, nextBtnEl] = [
    'islandLyricRow', 'islandLyricText', 'islandTimeCur', 'islandTimeTot', 'islandProgressTrack',
    'islandProgressBuffered', 'islandProgressFill', 'islandFavBtn', 'islandPrevBtn', 'islandPlayBtn', 'islandNextBtn',
  ].map(g);

  let [state, enabled, appOpen, hasActivePlayback, panelVisible] = ['idle', initialEnabled !== false, false, false, true];
  let [showRemaining, isScrubbing, destroyed, currentTitle, expandedAt] = [false, false, false, '先约电台', 0];
  let [absorbTimer, marqueeTimer, absorbCancel, swipeFbCancel, marqueeTransStop] = [0, 0, null, null, null];
  const titleProbeMap = new WeakMap();
  const cancelMarqueeProbe = () => {
    if (marqueeTimer) { clearTimeout(marqueeTimer); marqueeTimer = 0; }
    marqueeTransStop?.(); marqueeTransStop = null;
    if (expTitleEl) { titleProbeMap.get(expTitleEl)?.(); titleProbeMap.delete(expTitleEl); }
  };
  store.add(() => {
    if (absorbTimer) { clearTimeout(absorbTimer); absorbTimer = 0; }
    cancelMarqueeProbe();
    absorbCancel?.(); absorbCancel = null;
    swipeFbCancel?.(); swipeFbCancel = null;
  });

  let [lastCurWhole, lastDurWhole, lastShowRemaining, lastRatioKey, lastBufKey, lastLyricStr] = [-1, -1, false, -1, -1, ''];
  let [latestCurSec, latestDurSec, hasLatestProgress, latestBufferRatio, hasLatestBuffer, latestLyricText] = [0, 0, false, 0, false, ''];
  let [pendingTrackSync, pendingFavorited, renderedTitle] = [null, null, '先约电台'];
  const canWriteExpandedDom = () => !destroyed && panelVisible && state === 'expanded';

  function applyWavePaused(waveEl, nextPaused, visibleNow) {
    if (!waveEl) return;
    const wasPaused = waveEl.classList.contains('paused');
    if (wasPaused === nextPaused) return;
    if (nextPaused && visibleNow) {
      const hw = getHostWin() || globalThis;
      const bars = waveEl.querySelectorAll?.('.waveform-bar');
      const snaps = bars ? Array.from(bars, (b) => [b, hw.getComputedStyle?.(b)?.transform || '']) : [];
      waveEl.classList.add('paused');
      snaps.forEach(([b, tf]) => { if (tf && tf !== 'none' && typeof b.animate === 'function') { try { b.animate([{ transform: tf, opacity: 1 }, { transform: 'scaleY(0.18)', opacity: 0.52 }], { duration: 320, easing: 'cubic-bezier(0.22, 1, 0.36, 1)' }); } catch {} } });
      return;
    }
    waveEl.classList.toggle('paused', nextPaused);
  }
  function syncWaveState() {
    const playing = !destroyed && panelVisible && audio.isPlaying && !doc?.hidden;
    applyWavePaused(compactWaveEl, !(playing && state === 'compact'), panelVisible && state === 'compact');
    applyWavePaused(expandedWaveEl, !(playing && state === 'expanded'), panelVisible && state === 'expanded');
  }

  function triggerAbsorb() {
    if (!enabled || !panelVisible || !islandEl || state !== 'compact') return;
    if (absorbTimer) { clearTimeout(absorbTimer); absorbTimer = 0; }
    absorbCancel?.(); absorbCancel = null;
    islandEl.classList.remove('island-absorb');
    absorbCancel = scheduleNextFrame(() => {
      absorbCancel = null;
      if (destroyed || !panelVisible || state !== 'compact') return;
      islandEl?.classList?.add('island-absorb');
      absorbTimer = setTimeout(() => { absorbTimer = 0; islandEl?.classList?.remove('island-absorb'); }, 560);
    });
  }

  function resetTitleMarqueeDom() {
    cancelMarqueeProbe();
    if (!expTitleEl) return;
    if (expTitleEl.classList.contains('is-marquee')) {
      expTitleEl.classList.remove('is-marquee');
      expTitleEl.style.removeProperty('--marquee-dist');
      expTitleEl.style.removeProperty('--marquee-dur');
      renderedTitle = '';
    }
    if (renderedTitle !== currentTitle) {
      renderedTitle = currentTitle;
      expTitleEl.textContent = currentTitle;
      if (expTitleEl.dataset) expTitleEl.dataset.fxMarqueeStr = currentTitle;
    }
  }

  function scheduleExpandedTitleMarquee({ immediate = false } = {}) {
    resetTitleMarqueeDom();
    if (!canWriteExpandedDom() || !expTitleEl) return;
    const titleSnap = currentTitle;
    const runProbe = () => {
      cancelMarqueeProbe();
      probeMarqueeSeparated(expTitleEl, titleSnap, titleProbeMap, () => canWriteExpandedDom() && currentTitle === titleSnap);
    };
    if (immediate) { runProbe(); return; }
    if (expandedViewEl?.addEventListener) {
      const onEnd = (e) => { if (e.target === expandedViewEl && (!e.propertyName || e.propertyName === 'transform')) runProbe(); };
      expandedViewEl.addEventListener('transitionend', onEnd);
      marqueeTransStop = () => expandedViewEl.removeEventListener('transitionend', onEnd);
    }
    marqueeTimer = setTimeout(() => { marqueeTimer = 0; runProbe(); }, 420);
  }

  function syncExpandedWidth() {
    if (!islandEl || !panelVisible) return;
    const panelW = hostPanelEl?.clientWidth || hostPanelEl?.getBoundingClientRect?.().width || islandRootEl?.clientWidth || 360;
    islandEl.style.setProperty('--island-exp-w', `${Math.min(340, Math.max(240, Math.round(panelW - 20)))}px`);
  }

  function applyLyricDom(text) {
    if (!islandEl || !lyricTextEl || text === lastLyricStr) return;
    lastLyricStr = text;
    islandEl.classList.toggle('has-lyric', Boolean(text));
    lyricTextEl.textContent = text;
  }

  function syncExpandedLatestState() {
    if (!canWriteExpandedDom()) return;
    [lastRatioKey, lastCurWhole, lastDurWhole, lastBufKey] = [-1, -1, -1, -1];
    const [la, hasBuf] = [audio?.audio, typeof audio?.bufferedRatio === 'number'];
    const curSec = la ? (la.currentTime || 0) : (typeof audio?.currentTime === 'number' ? audio.currentTime : (hasLatestProgress ? latestCurSec : 0));
    const durSec = la ? (la.duration || 0) : (typeof audio?.duration === 'number' ? audio.duration : (hasLatestProgress ? latestDurSec : 0));
    updateProgress(curSec, durSec);
    if (hasBuf || hasLatestBuffer) updateBuffer(hasBuf ? audio.bufferedRatio : latestBufferRatio);
    applyLyricDom(latestLyricText);
  }
  const collapseFromOverlay = () => { if (!destroyed && state === 'expanded') setState(enabled && hasActivePlayback && !appOpen ? 'compact' : 'idle'); };

  function setState(nextState) {
    const normalized = enabled && (nextState === 'compact' || nextState === 'expanded') ? nextState : 'idle';
    if (state === normalized) return;
    const prevState = state;
    state = normalized;
    cancelMarqueeProbe();
    if (normalized === 'expanded') { expandedAt = performance.now(); islandEl?.classList?.remove('is-instant'); syncExpandedWidth(); }
    if (islandEl) { islandEl.classList.remove('state-idle', 'state-compact', 'state-expanded'); islandEl.classList.add(`state-${normalized}`); }
    backdropEl?.classList.toggle('visible', normalized === 'expanded');
    hostPanelEl?.classList.toggle('island-compact', normalized === 'compact');
    hostPanelEl?.classList.toggle('island-expanded', normalized === 'expanded');
    if (normalized === 'expanded') { syncExpandedLatestState(); scheduleExpandedTitleMarquee(); }
    else if (panelVisible) resetTitleMarqueeDom();
    syncWaveState();
    if (prevState !== 'expanded' && normalized === 'expanded' && islandEl) stack.push({ id: 'dynamic-island', el: islandEl, kind: 'popover', layer: 'island', blocking: true, dismissible: true, closeOnBackdrop: true, removeOnClose: false, openClass: false, onClose: collapseFromOverlay });
    else if (prevState === 'expanded' && normalized !== 'expanded') stack.close('dynamic-island', { reason: 'collapse', restoreFocus: false, immediate: true });
    callbacks.onStateChange?.(normalized);
  }

  const syncVisibility = () => {
    if (destroyed) return;
    if (!enabled || appOpen) { setState('idle'); return; }
    if (hasActivePlayback && audio.getCurrentTrack()) { if (state === 'idle') { setState('compact'); triggerAbsorb(); } return; }
    setState('idle');
  };

  function updateFavorite(favorited) {
    if (!panelVisible) { pendingFavorited = Boolean(favorited); return; }
    pendingFavorited = null;
    uiKit.setStarBtn(favBtnEl, favorited);
  }

  function updateTrack(track, { favorited = false, triggerEnter = false } = {}) {
    if (!track) return;
    if (audio.isPlaying) hasActivePlayback = true;
    currentTitle = track.title || '先约电台';
    [lastCurWhole, lastDurWhole, lastRatioKey, lastBufKey] = [-1, -1, -1, -1];
    [latestCurSec, latestDurSec, hasLatestProgress, latestBufferRatio, hasLatestBuffer, latestLyricText] = [0, 0, false, 0, false, ''];
    if (triggerEnter && !appOpen) { hasActivePlayback = true; syncVisibility(); }
    if (!panelVisible) { pendingTrackSync = { track, favorited }; pendingFavorited = Boolean(favorited); return; }
    pendingTrackSync = null;
    applyLyricDom('');
    const coverUrl = track.cover ? utils.resolveAssetUrl(track.cover) : '';
    if (coverUrl) {
      swapImgSoft(miniCoverEl, coverUrl, { animate: panelVisible && state === 'compact' });
      swapImgSoft(expCoverEl, coverUrl, { animate: panelVisible && state === 'expanded' });
    }
    if (expArtistEl) expArtistEl.textContent = track.artist || '';
    updateFavorite(favorited);
    if (state === 'expanded') { syncExpandedLatestState(); scheduleExpandedTitleMarquee({ immediate: true }); }
    else resetTitleMarqueeDom();
  }

  function updatePlayState(isPlaying, isLoading) {
    if (isPlaying) hasActivePlayback = true;
    if (panelVisible) uiKit.setPlayBtn(playBtnEl, isPlaying, isLoading);
    syncWaveState();
    syncVisibility();
    if (!isPlaying && canWriteExpandedDom()) syncExpandedLatestState();
  }

  function updateProgress(curSec, durSec) {
    if (isScrubbing) return;
    const [cur, dur] = [Math.max(0, Number(curSec) || 0), Math.max(0, Number(durSec) || 0)];
    [latestCurSec, latestDurSec, hasLatestProgress] = [cur, dur, true];
    if (!canWriteExpandedDom()) return;
    const ratioKey = Math.round((dur > 0 ? Math.max(0, Math.min(1, cur / dur)) : 0) * 2000);
    if (progressFillEl && ratioKey !== lastRatioKey) { lastRatioKey = ratioKey; progressFillEl.style.transform = `scaleX(${(ratioKey / 2000).toFixed(4)})`; }
    const [curWhole, durWhole] = [Math.floor(cur), Math.floor(dur)];
    const [curChanged, durChanged] = [curWhole !== lastCurWhole, durWhole !== lastDurWhole];
    if (curChanged) lastCurWhole = curWhole;
    if (durChanged) lastDurWhole = durWhole;
    if (timeCurEl && curChanged) timeCurEl.textContent = utils.formatTime(curWhole);
    if (timeTotEl && (durChanged || showRemaining !== lastShowRemaining || (showRemaining && curChanged) || timeTotEl.textContent === '')) {
      lastShowRemaining = showRemaining;
      timeTotEl.textContent = showRemaining ? utils.formatRemaining(curWhole, durWhole) : utils.formatTime(durWhole);
    }
  }

  function updateBuffer(ratio) {
    const val = Math.max(0, Math.min(1, Number(ratio) || 0));
    [latestBufferRatio, hasLatestBuffer] = [val, true];
    if (!canWriteExpandedDom()) return;
    const key = Math.round(val * 1000);
    if (progressBufEl && key !== lastBufKey) { lastBufKey = key; progressBufEl.style.transform = `scaleX(${(key / 1000).toFixed(3)})`; }
  }

  function updateLyric(line) {
    latestLyricText = line?.text ? String(line.text).trim() : '';
    if (canWriteExpandedDom()) applyLyricDom(latestLyricText);
  }

  function setPanelVisible(visible) {
    const next = Boolean(visible);
    if (panelVisible === next) return;
    panelVisible = next;
    if (!next) {
      cancelMarqueeProbe();
      if (state === 'expanded') { islandEl?.classList?.add('is-instant'); setState(enabled && hasActivePlayback && !appOpen ? 'compact' : 'idle'); }
      syncWaveState();
      return;
    }
    islandEl?.classList?.remove('is-instant');
    if (destroyed) return;
    uiKit.setPlayBtn(playBtnEl, audio.isPlaying, audio.isLoading);
    if (pendingTrackSync) { const { track, favorited } = pendingTrackSync; pendingTrackSync = null; updateTrack(track, { favorited: pendingFavorited ?? favorited }); }
    else if (pendingFavorited !== null) updateFavorite(pendingFavorited);
    syncWaveState();
    if (state === 'expanded') { syncExpandedWidth(); syncExpandedLatestState(); scheduleExpandedTitleMarquee({ immediate: true }); }
  }

  function showToast(message, actionLabel = '', onAction = null, durationMs = 2600) {
    if (destroyed) return null;
    const hasAct = actionLabel && typeof onAction === 'function';
    return toastCtrl.show(message, hasAct ? { duration: durationMs, actionText: String(actionLabel), onAction } : { duration: durationMs });
  }

  const openApp = (mode) => (e) => {
    if (state !== 'expanded' || performance.now() - expandedAt < 220) return;
    e.stopPropagation(); setState('idle'); callbacks.onOpenApp?.({ openNP: true, mode, source: 'island' });
  };
  store.listen(islandEl, 'click', (e) => { if (state === 'compact') { e.stopPropagation(); setState('expanded'); } });
  store.listen(backdropEl, 'click', () => { if (state === 'expanded') collapseFromOverlay(); });
  store.listen(timeTotEl, 'click', (e) => { if (state !== 'expanded') return; e.stopPropagation(); showRemaining = !showRemaining; lastDurWhole = -1; updateProgress(audio.audio?.currentTime || 0, audio.audio?.duration || 0); });
  [expCoverBtnEl, expMetaEl, openAppBtnEl].forEach((el) => store.listen(el, 'click', openApp('cover')));
  store.listen(lyricRowEl, 'click', openApp('lyrics'));
  store.listen(favBtnEl, 'click', (e) => { if (state !== 'expanded') return; e.stopPropagation(); const tr = audio.getCurrentTrack(); if (tr) callbacks.onToggleFavorite?.(tr); });
  [[playBtnEl, () => audio.togglePlay()], [prevBtnEl, () => audio.prev()], [nextBtnEl, () => audio.next()]].forEach(([btn, fn]) => {
    store.listen(btn, 'click', (e) => { if (state !== 'expanded') return; e.stopPropagation(); uiKit.triggerBloom(btn); fn(); });
  });
  if (progressTrackEl) {
    store.add(utils.bindScrubber(progressTrackEl, {
      signal: ac?.signal, getDuration: () => audio.audio?.duration || 0, onStart: () => { isScrubbing = true; },
      onPreview: (ratio, sec) => {
        if (progressFillEl) progressFillEl.style.transform = `scaleX(${Math.max(0, Math.min(1, ratio)).toFixed(4)})`;
        if (timeCurEl) timeCurEl.textContent = utils.formatTime(sec);
        if (timeTotEl) { const dur = audio.audio?.duration || 0; timeTotEl.textContent = showRemaining ? utils.formatRemaining(sec, dur) : utils.formatTime(dur); }
      },
      onSeek: (ratio, preview) => { if (!preview) audio.seekRatio(ratio); },
      onEnd: () => { isScrubbing = false; [lastRatioKey, lastCurWhole, lastDurWhole] = [-1, -1, -1]; },
    }));
  }
  if (islandEl) {
    store.add(utils.bindHorizontalSwipe(islandEl, {
      signal: ac?.signal, getScale: callbacks.getScale,
      canStart: (e) => state === 'expanded' && !e.target?.closest?.('.island-progress-track, button'),
      onDrag: (dx) => islandEl.style.setProperty('--island-swipe-x', `${Math.max(-56, Math.min(56, dx)).toFixed(1)}px`),
      onReset: () => islandEl.style.setProperty('--island-swipe-x', '0px'),
      onCommit: (dir) => {
        if (expandedViewEl) {
          swipeFbCancel?.();
          expandedViewEl.classList.remove('swipe-feedback-next', 'swipe-feedback-prev');
          const cls = dir === 'next' ? 'swipe-feedback-next' : 'swipe-feedback-prev';
          swipeFbCancel = scheduleNextFrame(() => { swipeFbCancel = null; expandedViewEl?.classList?.add(cls); });
        }
        if (dir === 'next') audio.next(); else audio.prev();
      },
    }));
  }
  store.listen(doc, 'visibilitychange', syncWaveState);

  return {
    getState: () => state, setState, setPanelVisible, triggerAbsorb,
    setEnabled: (next) => { enabled = Boolean(next); syncVisibility(); },
    setAppOpen: (next) => { appOpen = Boolean(next); syncVisibility(); },
    collapse: () => setState(enabled && hasActivePlayback && !appOpen ? 'compact' : 'idle'),
    expand: () => { if (enabled) setState('expanded'); },
    pulseAutoBgmFeedback: () => {
      if (destroyed || !enabled || appOpen) return;
      if (state === 'compact') { triggerAbsorb(); return; }
      if (state === 'idle' && audio.getCurrentTrack()) { hasActivePlayback = true; syncVisibility(); }
    },
    markPlaybackActive: () => { hasActivePlayback = true; syncVisibility(); },
    updateTrack, updatePlayState, updateFavorite, updateProgress, updateBuffer, updateLyric, showToast,
    destroy: () => {
      destroyed = true;
      const wasExpanded = state === 'expanded';
      state = 'idle';
      if (wasExpanded) stack.close('dynamic-island', { reason: 'destroy', restoreFocus: false, immediate: true });
      islandEl?.classList?.remove?.('state-compact', 'state-expanded', 'is-instant');
      islandEl?.classList?.add?.('state-idle');
      backdropEl?.classList?.remove?.('visible');
      hostPanelEl?.classList?.remove('island-compact', 'island-expanded');
      store.dispose();
    },
  };
}
