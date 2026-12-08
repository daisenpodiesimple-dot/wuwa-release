/**
 * @file radio-island-ui.js
 * @description 鸣潮先约电台灵动岛 UI（74x20 状态栏迷你胶囊 / 自适应宽度弹性展开，纯 CSS 波形 0 JS rAF，整数秒脏检查）
 */

import { getHostDoc } from '../core/host-env.js';
import { DisposableStore, escHtml } from '../../../shared/utils/dom.js';
import { getDefaultOverlayStack } from './kit/overlay-stack.js';
import { createToastController } from './kit/toast.js';

const UI_ICONS = {
  play: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7.5 4.8c0-1.1 1.2-1.8 2.1-1.2l10.2 6.8c.9.6.9 1.8 0 2.4L9.6 19.6c-.9.6-2.1-.1-2.1-1.2V4.8z"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><rect x="6" y="4.5" width="4.4" height="15" rx="1.6"/><rect x="13.6" y="4.5" width="4.4" height="15" rx="1.6"/></svg>',
  shuffle: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="16 3 21 3 21 8"/><line x1="4" y1="20" x2="21" y2="3"/><polyline points="21 16 21 21 16 21"/><line x1="15" y1="15" x2="21" y2="21"/><line x1="4" y1="4" x2="9" y2="9"/></svg>',
  starFilled: '<svg viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><polygon points="12 2.5 15.1 8.7 21.9 9.7 16.9 14.5 18.1 21.2 12 18 5.9 21.2 7.1 14.5 2.1 9.7 8.9 8.7 12 2.5"/></svg>',
  starOutline: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><polygon points="12 2.8 14.9 8.7 21.4 9.6 16.7 14.2 17.8 20.7 12 17.6 6.2 20.7 7.3 14.2 2.6 9.6 9.1 8.7 12 2.8"/></svg>',
  spinner: '<span class="btn-spinner" aria-hidden="true"></span>',
};

export function createRadioUiKit() {
  const getStarSvg = (active) => (active ? UI_ICONS.starFilled : UI_ICONS.starOutline);
  return {
    ICONS: UI_ICONS,
    getStarSvg,
    setPlayBtn(btn, isPlaying, isLoading) {
      if (!btn) return;
      btn.classList.toggle('is-loading-spinner', Boolean(isLoading));
      btn.innerHTML = isLoading ? UI_ICONS.spinner : (isPlaying ? UI_ICONS.pause : UI_ICONS.play);
    },
    setStarBtn(btn, favorited) {
      if (!btn) return;
      btn.classList.toggle('favorited', Boolean(favorited));
      btn.innerHTML = getStarSvg(favorited);
    },
    triggerBloom(el) {
      if (!el) return;
      el.classList.remove('glass-bloom');
      void el.offsetWidth;
      el.classList.add('glass-bloom');
    },
    setMarqueeText(el, text) {
      if (!el) return;
      const str = String(text || '');
      el.classList.remove('is-marquee');
      el.style.removeProperty('--marquee-dist');
      el.style.removeProperty('--marquee-dur');
      el.textContent = str;
      if (!el.clientWidth || el.scrollWidth <= el.clientWidth + 4) return;
      const dist = el.scrollWidth + 44;
      const safe = escHtml(str);
      el.classList.add('is-marquee');
      el.style.setProperty('--marquee-dist', `-${dist}px`);
      el.style.setProperty('--marquee-dur', `${Math.max(8, Math.round(dist / 24))}s`);
      el.innerHTML = `<span class="marquee-track"><span class="marquee-item">${safe}</span><span class="marquee-gap"></span><span class="marquee-item" aria-hidden="true">${safe}</span></span>`;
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
    g('islandMiniCover'), g('islandCompactWave'), g('islandExpandedWave'),
    g('islandExpCover'), g('islandExpCoverBtn'), g('islandExpMeta'), g('islandExpTitle'), g('islandExpArtist'), g('islandOpenAppBtn'),
  ];
  const [lyricRowEl, lyricTextEl, timeCurEl, timeTotEl, progressTrackEl, progressBufEl, progressFillEl, favBtnEl, prevBtnEl, playBtnEl, nextBtnEl] = [
    g('islandLyricRow'), g('islandLyricText'), g('islandTimeCur'), g('islandTimeTot'),
    g('islandProgressTrack'), g('islandProgressBuffered'), g('islandProgressFill'),
    g('islandFavBtn'), g('islandPrevBtn'), g('islandPlayBtn'), g('islandNextBtn'),
  ];

  let state = 'idle', enabled = initialEnabled !== false, appOpen = false, hasActivePlayback = false;
  let showRemaining = false, isScrubbing = false, destroyed = false, currentTitle = '先约电台';
  const timers = new Map();
  const clearTimer = (key) => { const id = timers.get(key); if (id) { clearTimeout(id); timers.delete(key); } };
  const scheduleTimer = (key, fn, delayMs) => { clearTimer(key); timers.set(key, setTimeout(() => { timers.delete(key); fn(); }, delayMs)); };
  store.add(() => { for (const id of timers.values()) clearTimeout(id); timers.clear(); });

  let lastCurWhole = -1, lastDurWhole = -1, lastShowRemaining = false, lastRatioKey = -1, lastBufKey = -1, lastLyricStr = '';

  function syncWaveState() {
    const playing = !destroyed && audio.isPlaying && !doc?.hidden;
    compactWaveEl?.classList.toggle('paused', !(playing && state === 'compact'));
    expandedWaveEl?.classList.toggle('paused', !(playing && state === 'expanded'));
  }

  function triggerAbsorb() {
    if (!enabled || !islandEl || state !== 'compact') return;
    clearTimer('absorb');
    islandEl.classList.remove('island-absorb');
    void islandEl.offsetWidth;
    islandEl.classList.add('island-absorb');
    scheduleTimer('absorb', () => islandEl?.classList.remove('island-absorb'), 590);
  }

  function syncExpandedTitleMarquee() {
    if (!expTitleEl) return;
    if (state === 'expanded') { uiKit.setMarqueeText(expTitleEl, currentTitle); return; }
    expTitleEl.classList.remove('is-marquee');
    expTitleEl.style.removeProperty('--marquee-dist');
    expTitleEl.style.removeProperty('--marquee-dur');
    expTitleEl.textContent = currentTitle;
  }

  function syncExpandedWidth() {
    if (!islandEl) return;
    const panelW = hostPanelEl?.clientWidth || hostPanelEl?.getBoundingClientRect?.().width || islandRootEl?.clientWidth || 360;
    const expW = Math.min(340, Math.max(240, Math.round(panelW - 20)));
    islandEl.style.setProperty('--island-exp-w', `${expW}px`);
  }

  function collapseFromOverlay() {
    if (!destroyed && state === 'expanded') {
      setState(enabled && hasActivePlayback && !appOpen ? 'compact' : 'idle');
    }
  }

  function setState(nextState) {
    const normalized = enabled && (nextState === 'compact' || nextState === 'expanded') ? nextState : 'idle';
    if (state === normalized) return;
    const prevState = state;
    state = normalized;
    clearTimer('marquee');
    if (normalized === 'expanded') syncExpandedWidth();
    if (islandEl) {
      islandEl.classList.remove('state-idle', 'state-compact', 'state-expanded');
      islandEl.classList.add(`state-${normalized}`);
    }
    backdropEl?.classList.toggle('visible', normalized === 'expanded');
    hostPanelEl?.classList.toggle('island-compact', normalized === 'compact');
    hostPanelEl?.classList.toggle('island-expanded', normalized === 'expanded');
    if (normalized === 'expanded') scheduleTimer('marquee', syncExpandedTitleMarquee, 340);
    else syncExpandedTitleMarquee();
    syncWaveState();
    if (prevState !== 'expanded' && normalized === 'expanded' && islandEl) {
      stack.push({
        id: 'dynamic-island',
        el: islandEl,
        kind: 'popover',
        layer: 'island',
        blocking: true,
        dismissible: true,
        closeOnBackdrop: true,
        removeOnClose: false,
        openClass: false,
        onClose: collapseFromOverlay,
      });
    } else if (prevState === 'expanded' && normalized !== 'expanded') {
      stack.close('dynamic-island', { reason: 'collapse', restoreFocus: false, immediate: true });
    }
    callbacks.onStateChange?.(normalized);
  }

  function syncVisibility() {
    if (destroyed) return;
    if (!enabled || appOpen) { setState('idle'); return; }
    if (hasActivePlayback && audio.getCurrentTrack()) {
      if (state === 'idle') { setState('compact'); triggerAbsorb(); }
      return;
    }
    setState('idle');
  }

  function updateFavorite(favorited) {
    uiKit.setStarBtn(favBtnEl, favorited);
  }

  function updateTrack(track, { favorited = false, triggerEnter = false } = {}) {
    if (!track) return;
    if (audio.isPlaying) hasActivePlayback = true;
    const coverUrl = track.cover ? utils.resolveAssetUrl(track.cover) : '';
    if (miniCoverEl && coverUrl) miniCoverEl.src = coverUrl;
    if (expCoverEl && coverUrl) expCoverEl.src = coverUrl;
    currentTitle = track.title || '先约电台';
    syncExpandedTitleMarquee();
    if (expArtistEl) expArtistEl.textContent = track.artist || '';
    updateFavorite(favorited);
    lastCurWhole = -1;
    lastDurWhole = -1;
    lastRatioKey = -1;
    if (triggerEnter && !appOpen) { hasActivePlayback = true; syncVisibility(); }
  }

  function updatePlayState(isPlaying, isLoading) {
    if (isPlaying) hasActivePlayback = true;
    uiKit.setPlayBtn(playBtnEl, isPlaying, isLoading);
    syncWaveState();
    syncVisibility();
  }

  function updateProgress(curSec, durSec) {
    if (isScrubbing) return;
    const cur = Math.max(0, Number(curSec) || 0), dur = Math.max(0, Number(durSec) || 0);
    const ratioKey = Math.round((dur > 0 ? Math.max(0, Math.min(1, cur / dur)) : 0) * 2000);
    if (progressFillEl && ratioKey !== lastRatioKey) {
      lastRatioKey = ratioKey;
      progressFillEl.style.transform = `scaleX(${(ratioKey / 2000).toFixed(4)})`;
    }
    const curWhole = Math.floor(cur), durWhole = Math.floor(dur);
    const curChanged = curWhole !== lastCurWhole, durChanged = durWhole !== lastDurWhole;
    if (curChanged) lastCurWhole = curWhole;
    if (durChanged) lastDurWhole = durWhole;
    if (timeCurEl && curChanged) timeCurEl.textContent = utils.formatTime(curWhole);
    if (timeTotEl && (durChanged || showRemaining !== lastShowRemaining || (showRemaining && curChanged) || timeTotEl.textContent === '')) {
      lastShowRemaining = showRemaining;
      timeTotEl.textContent = showRemaining ? utils.formatRemaining(curWhole, durWhole) : utils.formatTime(durWhole);
    }
  }

  function updateBuffer(ratio) {
    const key = Math.round(Math.max(0, Math.min(1, Number(ratio) || 0)) * 1000);
    if (progressBufEl && key !== lastBufKey) { lastBufKey = key; progressBufEl.style.transform = `scaleX(${(key / 1000).toFixed(3)})`; }
  }

  function updateLyric(line) {
    if (!islandEl || !lyricTextEl) return;
    const text = line?.text ? String(line.text).trim() : '';
    if (text === lastLyricStr) return;
    lastLyricStr = text;
    islandEl.classList.toggle('has-lyric', Boolean(text));
    lyricTextEl.textContent = text;
  }

  function showToast(message, actionLabel = '', onAction = null, durationMs = 2600) {
    if (destroyed) return null;
    const opts = { duration: durationMs };
    if (actionLabel && typeof onAction === 'function') {
      opts.actionText = String(actionLabel);
      opts.onAction = onAction;
    }
    return toastCtrl.show(message, opts);
  }

  function bindEvents() {
    store.listen(islandEl, 'click', (e) => { if (state === 'compact') { e.stopPropagation(); setState('expanded'); } });
    store.listen(backdropEl, 'click', () => { if (state === 'expanded') collapseFromOverlay(); });
    store.listen(timeTotEl, 'click', (e) => {
      e.stopPropagation();
      showRemaining = !showRemaining;
      lastDurWhole = -1;
      updateProgress(audio.audio?.currentTime || 0, audio.audio?.duration || 0);
    });
    const openApp = (mode) => (e) => { e.stopPropagation(); setState('idle'); callbacks.onOpenApp?.({ openNP: true, mode, source: 'island' }); };
    [expCoverBtnEl, expMetaEl, openAppBtnEl].forEach((el) => store.listen(el, 'click', openApp('cover')));
    store.listen(lyricRowEl, 'click', openApp('lyrics'));
    store.listen(favBtnEl, 'click', (e) => { e.stopPropagation(); const tr = audio.getCurrentTrack(); if (tr) callbacks.onToggleFavorite?.(tr); });
    store.listen(playBtnEl, 'click', (e) => { e.stopPropagation(); uiKit.triggerBloom(playBtnEl); audio.togglePlay(); });
    store.listen(prevBtnEl, 'click', (e) => { e.stopPropagation(); uiKit.triggerBloom(prevBtnEl); audio.prev(); });
    store.listen(nextBtnEl, 'click', (e) => { e.stopPropagation(); uiKit.triggerBloom(nextBtnEl); audio.next(); });

    if (progressTrackEl) {
      store.add(utils.bindScrubber(progressTrackEl, {
        signal: ac?.signal,
        getDuration: () => audio.audio?.duration || 0,
        onStart: () => { isScrubbing = true; },
        onPreview: (ratio, sec) => {
          const clamped = Math.max(0, Math.min(1, ratio));
          if (progressFillEl) progressFillEl.style.transform = `scaleX(${clamped.toFixed(4)})`;
          if (timeCurEl) timeCurEl.textContent = utils.formatTime(sec);
          if (timeTotEl) {
            const dur = audio.audio?.duration || 0;
            timeTotEl.textContent = showRemaining ? utils.formatRemaining(sec, dur) : utils.formatTime(dur);
          }
        },
        onSeek: (ratio, preview) => { if (!preview) audio.seekRatio(ratio); },
        onEnd: () => { isScrubbing = false; lastRatioKey = -1; lastCurWhole = -1; lastDurWhole = -1; },
      }));
    }

    if (islandEl) {
      store.add(utils.bindHorizontalSwipe(islandEl, {
        signal: ac?.signal,
        getScale: callbacks.getScale,
        canStart: (e) => state === 'expanded' && !e.target?.closest?.('.island-progress-track, button'),
        onDrag: (dx) => islandEl.style.setProperty('--island-swipe-x', `${Math.max(-56, Math.min(56, dx)).toFixed(1)}px`),
        onReset: () => islandEl.style.setProperty('--island-swipe-x', '0px'),
        onCommit: (dir) => {
          if (expandedViewEl) {
            expandedViewEl.classList.remove('swipe-feedback-next', 'swipe-feedback-prev');
            void expandedViewEl.offsetWidth;
            expandedViewEl.classList.add(dir === 'next' ? 'swipe-feedback-next' : 'swipe-feedback-prev');
          }
          if (dir === 'next') audio.next(); else audio.prev();
        },
      }));
    }
    store.listen(doc, 'visibilitychange', syncWaveState);
  }

  bindEvents();

  return {
    getState: () => state,
    setState,
    setEnabled: (next) => { enabled = Boolean(next); syncVisibility(); },
    setAppOpen: (next) => { appOpen = Boolean(next); syncVisibility(); },
    collapse: () => setState(enabled && hasActivePlayback && !appOpen ? 'compact' : 'idle'),
    expand: () => { if (!enabled) return; syncExpandedWidth(); setState('expanded'); },
    triggerAbsorb,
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
      islandEl?.classList?.remove?.('state-compact', 'state-expanded');
      islandEl?.classList?.add?.('state-idle');
      backdropEl?.classList?.remove?.('visible');
      hostPanelEl?.classList.remove('island-compact', 'island-expanded');
      store.dispose();
    },
  };
}
