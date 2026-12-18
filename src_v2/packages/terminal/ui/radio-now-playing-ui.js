/**
 * @file radio-now-playing-ui.js
 * @description Now Playing 播放页、Mini-Player、轻量标签、音量条、队列与 overlay-stack 菜单协调器
 */

import { getHostDoc, getHostWin } from '../core/host-env.js';
import * as defaultCatalogApi from '../core/radio-catalog.js';
import { DisposableStore } from '../../../shared/utils/dom.js';
import { pushOverlay, closeOverlay } from './kit/overlay-stack.js';
import { bindRadioSheetGestures, bindNpScrubbers } from './radio-gestures.js';
import { renderTagChips, resolveTrackDisplayTags, spawnFavBurstDom, queryNpElements, renderQueuePanelDom } from './radio-track-renderer.js';

const [CONTROLS_DWELL_MS, NP_MORE_ID] = [4500, 'radio-np-more'];
const clamp01 = (v) => Math.max(0, Math.min(1, Number(v) || 0));

export function createRadioNowPlayingUI(opts) {
  const { viewEl, appEl, sheetEl, audio, lyricsUI, morph, utils, uiKit, catalogApi = defaultCatalogApi, callbacks = {} } = opts;
  const [doc, hw] = [getHostDoc() || appEl?.ownerDocument, getHostWin()];
  const store = new DisposableStore();
  const burstTimers = new Set();
  const els = queryNpElements(appEl);

  let [sheetOpen, mode, isScrubbing, isVolScrubbing, destroyed] = [false, 'cover', false, false, false];
  let [lyricsAvailable, preferLyrics, panelVisible, dirtyProgress] = [false, false, true, false];
  let [lastNonZeroVol, activeAmbientLayer] = [Math.max(0.2, audio.getVolume() || 0.85), 1];
  let [autoHideTimer, coverClickTimer, lastCoverTapAt, gestures] = [null, null, 0, null];
  const dirty = { cur: -1, dur: -1, ratio: -1, buf: -1 };

  const normalizeMode = (m) => (m === 'lyrics' || m === 'queue' || m === 'fullcover' ? m : 'cover');
  const clearAutoHide = () => { if (autoHideTimer) { clearTimeout(autoHideTimer); autoHideTimer = null; } };
  const syncPanelNpOpen = (isOpen) => {
    const panel = viewEl?.closest?.('#fx-main-panel') || appEl?.closest?.('#fx-main-panel') || sheetEl?.closest?.('#fx-main-panel') || doc?.getElementById?.('fx-main-panel');
    if (panel?.dataset) { if (isOpen) panel.dataset.radioNpOpen = 'true'; else delete panel.dataset.radioNpOpen; }
  };
  const isMoreOpen = () => Boolean(els.npMorePopover?.classList.contains('open'));
  const isQueueOpen = () => Boolean(sheetOpen && mode === 'queue');
  const isBusy = () => Boolean(isScrubbing || isVolScrubbing || isMoreOpen());
  const canAutoHide = () => sheetOpen && mode === 'lyrics' && audio.isPlaying && !isBusy();

  function syncLyricsAvailabilityUI(avail) {
    lyricsAvailable = Boolean(avail);
    const btn = els.npLyricsToggleBtn;
    if (!btn) return;
    btn.disabled = !lyricsAvailable;
    btn.setAttribute('aria-disabled', String(!lyricsAvailable));
    btn.classList.toggle('is-disabled', !lyricsAvailable);
  }

  function scheduleAutoHide() {
    clearAutoHide();
    if (mode === 'lyrics') lyricsUI?.refreshInteractiveTimer?.();
    if (!canAutoHide()) return;
    autoHideTimer = setTimeout(() => {
      autoHideTimer = null;
      if (!canAutoHide()) return;
      sheetEl?.classList.add('controls-hidden');
      if (!lyricsUI?.isUserBrowsing?.()) lyricsUI?.resetInteractive?.(false);
    }, CONTROLS_DWELL_MS);
  }

  const wakeControls = () => { sheetEl?.classList.remove('controls-hidden'); scheduleAutoHide(); };
  const hideControls = () => { if (mode === 'lyrics' && !isBusy()) { clearAutoHide(); sheetEl?.classList.add('controls-hidden'); } };

  function paintVolume(v) {
    const pct = Math.round(clamp01(v) * 100);
    if (els.npVolumeFill) els.npVolumeFill.style.width = `${pct}%`;
    els.npVolumeTrack?.setAttribute('aria-valuenow', String(pct));
    els.npVolMuteBtn?.classList.toggle('is-muted', v <= 0.001);
  }

  function applyModeClasses(nextMode, { preserveControls = false } = {}) {
    let resolved = normalizeMode(nextMode);
    if (resolved === 'lyrics' && !lyricsAvailable) resolved = 'cover';
    mode = resolved;
    sheetEl?.classList.toggle('mode-lyrics', mode === 'lyrics');
    sheetEl?.classList.toggle('mode-queue', mode === 'queue');
    sheetEl?.classList.toggle('mode-fullcover', mode === 'fullcover');
    els.npLyricsToggleBtn?.classList.toggle('active', mode === 'lyrics');
    els.npQueueToggleBtn?.classList.toggle('active', mode === 'queue');
    els.npFullcoverToggleBtn?.classList.toggle('active', mode === 'fullcover');
    if (mode === 'lyrics') {
      lyricsUI.resetBrowse(false);
      lyricsUI.updateByTime(audio.audio?.currentTime || 0, true);
      lyricsUI.scrollToCurrent(true);
      hw?.requestAnimationFrame?.(() => uiKit.setMarqueeText(els.npCompactTitle, audio.getCurrentTrack()?.title || '先约电台'));
      if (preserveControls && sheetEl?.classList.contains('controls-hidden') && audio.isPlaying) clearAutoHide(); else wakeControls();
    } else {
      clearAutoHide();
      sheetEl?.classList.remove('controls-hidden');
      lyricsUI.resetBrowse(false);
      if (mode === 'fullcover') lyricsUI.updateByTime(audio.audio?.currentTime || 0, true);
      if (mode === 'queue') {
        renderQueue({ scrollCurrentIntoView: true });
        hw?.requestAnimationFrame?.(() => uiKit.setMarqueeText(els.npCompactTitle, audio.getCurrentTrack()?.title || '先约电台'));
      }
    }
  }

  function setMode(nextMode, { fromSystem = false } = {}) {
    let target = normalizeMode(nextMode);
    if (target === 'lyrics' && !lyricsAvailable) target = 'cover';
    if (!fromSystem) {
      if (target === 'lyrics') preferLyrics = true;
      else if (lyricsAvailable && (target === 'cover' || target === 'queue')) preferLyrics = false;
    }
    if (mode === target) return;
    const prevMode = mode;
    const isCoverCompact = (a, b) => (a === 'cover' && (b === 'lyrics' || b === 'queue')) || ((a === 'lyrics' || a === 'queue') && b === 'cover');
    if (isCoverCompact(prevMode, target)) morph.runCoverCompactFlip(prevMode, target, () => applyModeClasses(target));
    else applyModeClasses(target);
    callbacks.onStateChange?.();
  }

  function toggleMorePopover(forceState, fromCompact = false) {
    const openState = typeof forceState === 'boolean' ? forceState : !isMoreOpen();
    if (openState && els.npMorePopover) {
      els.npMorePopover.classList.toggle('anchor-meta', !fromCompact);
      clearAutoHide();
      pushOverlay({
        id: NP_MORE_ID, el: els.npMorePopover, backdropEl: els.npMoreBackdrop,
        kind: 'popover', layer: 'popover', openClass: 'open', blocking: false, removeOnClose: false,
        onClose: () => { if (!destroyed) scheduleAutoHide(); },
      });
      return;
    }
    if (!closeOverlay(NP_MORE_ID, { restoreFocus: false })) {
      els.npMoreBackdrop?.classList.remove('open');
      els.npMorePopover?.classList.remove('open');
      if (!destroyed) scheduleAutoHide();
    }
  }

  const renderQueue = ({ scrollCurrentIntoView = false } = {}) => renderQueuePanelDom({
    els, audio, resolveAssetUrl: (p) => utils.resolveAssetUrl(p), scrollCurrentIntoView,
  });

  function open(nextMode = mode, { animate = true, fromIsland = false, preserveControls = false } = {}) {
    let target = normalizeMode(nextMode);
    if (target === 'lyrics' && !lyricsAvailable) target = 'cover';
    if (target === 'lyrics' && lyricsAvailable) preferLyrics = true;
    sheetOpen = true;
    syncPanelNpOpen(true);
    applyModeClasses(target, { preserveControls });
    viewEl?.classList.add('fx-radio-np-open');
    syncProgressNow();
    if (mode === 'lyrics' || mode === 'fullcover') lyricsUI.syncNow?.();
    hw?.requestAnimationFrame?.(() => {
      uiKit.setMarqueeText(els.npTitle, audio.getCurrentTrack()?.title || '先约电台');
      if (mode === 'lyrics' && sheetOpen) lyricsUI.scrollToCurrent(true);
    });
    morph.animateOpen({ animate, fromIsland, onComplete: () => { if (mode === 'lyrics') lyricsUI.scrollToCurrent(true); } });
    callbacks.onStateChange?.();
  }

  function close({ animate = true, fromDrag = false } = {}) {
    if (!sheetOpen && !appEl?.classList.contains('np-open') && !sheetEl?.classList.contains('open')) {
      syncPanelNpOpen(false);
      return;
    }
    if (callbacks.onBeforeClose?.({ animate, fromDrag })) return;
    sheetOpen = false;
    syncPanelNpOpen(false);
    toggleMorePopover(false);
    clearAutoHide();
    lyricsUI.resetBrowse(false);
    morph.animateClose({
      animate, fromDrag,
      onComplete: () => { viewEl?.classList.remove('fx-radio-np-open'); if (!sheetOpen) syncPanelNpOpen(false); },
    });
    callbacks.onStateChange?.();
  }

  function setAmbientUrl(bgCss) {
    const raw = String(bgCss || '').trim();
    if (!els.npAmbient1 || !els.npAmbient2 || !raw) return;
    const [inc, out] = activeAmbientLayer === 1 ? [els.npAmbient2, els.npAmbient1] : [els.npAmbient1, els.npAmbient2];
    inc.style.backgroundImage = /^url\(/i.test(raw) ? raw : `url("${raw.replace(/"/g, '\\"')}")`;
    inc.classList.add('is-active');
    out.classList.remove('is-active');
    activeAmbientLayer = activeAmbientLayer === 1 ? 2 : 1;
  }

  function renderTrackTags(track) {
    if (!els.npTagRow || !track) return;
    const tags = resolveTrackDisplayTags(track, catalogApi);
    els.npTagRow.innerHTML = renderTagChips(tags, { maxCount: 6, chipClass: 'np-tag-chip' });
    els.npTagRow.classList.toggle('is-empty', tags.length === 0);
    els.npTagRow.scrollLeft = 0;
  }

  function updateTrack(track, favorited, meta = null) {
    if (!track) return;
    const likelyHasLyrics = Boolean(track.hasLyrics && track.lyrics);
    syncLyricsAvailabilityUI(likelyHasLyrics);
    if (!likelyHasLyrics && mode === 'lyrics') {
      if (sheetOpen) setMode('cover', { fromSystem: true }); else applyModeClasses('cover');
    }
    const cov = track.cover ? utils.resolveAssetUrl(track.cover) : '';
    if (cov && typeof morph?.transitionCovers === 'function') {
      morph.transitionCovers({
        coverImg: els.npCoverImg, coverPrevImg: els.npCoverPrevImg,
        fullbleedImg: els.npFullbleedImg, fullbleedPrevImg: els.npFullbleedPrevImg,
        compactCover: els.npCompactCover, miniCover: els.miniCover,
        nextUrl: cov, direction: meta?.direction || 'jump',
        sheetOpen, mode, appOpen: Boolean(appEl?.classList?.contains('is-open')), panelVisible,
      });
    } else if (cov) {
      [els.miniCover, els.npCompactCover, els.npCoverImg, els.npFullbleedImg].forEach((img) => { if (img) img.src = cov; });
    }
    [els.miniTitle, els.npCompactTitle, els.npTitle].forEach((el) => uiKit.setMarqueeText(el, track.title || '先约电台'));
    [els.miniArtist, els.npCompactArtist, els.npArtist].forEach((el) => { if (el) el.textContent = track.artist || ''; });
    [els.npFavBtn, els.npCompactFavBtn].forEach((b) => uiKit.setStarBtn(b, favorited));
    renderTrackTags(track);
    dirty.cur = dirty.dur = dirty.ratio = -1;
    const syncBg = utils.getSyncBlurredBg(track.albumId, cov);
    if (syncBg) setAmbientUrl(syncBg);
    utils.getBlurredBg(track.albumId, cov, (bg) => { if (!destroyed && audio.getCurrentTrack()?.id === track.id && bg) setAmbientUrl(bg); });
    renderQueue();
  }

  function onLyricsLoaded({ track, lines } = {}) {
    const cur = audio.getCurrentTrack();
    if (!cur || track?.id !== cur.id) return;
    const hasLines = Array.isArray(lines) && lines.length > 0;
    syncLyricsAvailabilityUI(hasLines);
    const next = (!hasLines && mode === 'lyrics') ? 'cover' : (hasLines && mode === 'cover' && preferLyrics ? 'lyrics' : '');
    if (next) { if (sheetOpen) setMode(next, { fromSystem: true }); else applyModeClasses(next); }
  }

  function updateProgress(curSec, durSec, force = false) {
    if (isScrubbing) return;
    if (!force && (!panelVisible || (!sheetOpen && !sheetEl?.classList?.contains('open')))) { dirtyProgress = true; return; }
    dirtyProgress = false;
    const [cur, dur] = [Math.max(0, Number(curSec) || 0), Math.max(0, Number(durSec) || 0)];
    const ratioKey = Math.round((dur > 0 ? clamp01(cur / dur) : 0) * 2000);
    if (els.npProgressFill && ratioKey !== dirty.ratio) { dirty.ratio = ratioKey; els.npProgressFill.style.transform = `scaleX(${(ratioKey / 2000).toFixed(4)})`; }
    const [curW, durW] = [Math.floor(cur), Math.floor(dur)];
    const [curChanged, durChanged] = [curW !== dirty.cur, durW !== dirty.dur];
    if (curChanged) dirty.cur = curW;
    if (durChanged) dirty.dur = durW;
    if (els.npTimeElapsed && curChanged) els.npTimeElapsed.textContent = utils.formatTime(curW);
    if (els.npTimeRemaining && (curChanged || durChanged || els.npTimeRemaining.textContent === '')) els.npTimeRemaining.textContent = utils.formatRemaining(curW, durW);
  }

  function updateBuffer(ratio, force = false) {
    if (!force && (!panelVisible || (!sheetOpen && !sheetEl?.classList?.contains('open')))) { dirtyProgress = true; return; }
    const key = Math.round(clamp01(ratio) * 1000);
    if (els.npProgressBuffered && key !== dirty.buf) { dirty.buf = key; els.npProgressBuffered.style.transform = `scaleX(${(key / 1000).toFixed(3)})`; }
  }

  function syncProgressNow() {
    dirty.cur = dirty.dur = dirty.ratio = dirty.buf = -1;
    updateProgress(audio.audio?.currentTime || 0, audio.audio?.duration || 0, true);
    updateBuffer(audio.bufferedRatio, true);
  }

  function updateVolumeUI(vol) {
    if (isVolScrubbing && vol <= 0) return;
    const v = clamp01(vol);
    if (v > 0.02) lastNonZeroVol = v;
    paintVolume(v);
  }

  const spawnFavBurst = (added, clientX, clientY) => spawnFavBurstDom({
    coverCardEl: els.npCoverCard, doc, starFilledSvg: uiKit.ICONS.starFilled,
    scale: Number(callbacks.getScale?.()) || 1, added, clientX, clientY, burstTimers,
  });

  function bindControls() {
    const onFav = () => { const tr = audio.getCurrentTrack(); if (tr) callbacks.onToggleFavorite?.(tr); wakeControls(); };
    [
      [els.miniPlayBtn, (e) => { e.stopPropagation(); uiKit.triggerBloom(els.miniPlayBtn); audio.togglePlay(); }],
      [els.miniNextBtn, (e) => { e.stopPropagation(); uiKit.triggerBloom(els.miniNextBtn); audio.next(); }],
      [els.npPlayBtn, () => { uiKit.triggerBloom(els.npPlayBtn); audio.togglePlay(); wakeControls(); }],
      [els.npPrevBtn, () => { uiKit.triggerBloom(els.npPrevBtn); audio.prev(); wakeControls(); }],
      [els.npNextBtn, () => { uiKit.triggerBloom(els.npNextBtn); audio.next(); wakeControls(); }],
      [els.npFavBtn, onFav], [els.npCompactFavBtn, onFav],
      [els.npMoreBtn, (e) => { e.stopPropagation(); toggleMorePopover(undefined, false); }],
      [els.npCompactMoreBtn, (e) => { e.stopPropagation(); toggleMorePopover(undefined, true); }],
      [els.npMoreBackdrop, () => toggleMorePopover(false)],
      [els.npGrabberZone, (e) => { e.stopPropagation(); if (performance.now() - (gestures?.getLastDragEndAt?.() || 0) > 260) close({ animate: true }); }],
      [els.npCompactCover, () => setMode('cover')], [els.npCompactMeta, () => setMode('cover')],
      [els.npLyricsToggleBtn, () => { if (lyricsAvailable) setMode(mode === 'lyrics' ? 'cover' : 'lyrics'); }],
      [els.npFullcoverToggleBtn, () => setMode(mode === 'fullcover' ? 'cover' : 'fullcover')],
      [els.npQueueToggleBtn, () => setMode(mode === 'queue' ? 'cover' : 'queue')],
      [els.npQueueShuffleBtn, () => { audio.toggleShuffle(); renderQueue({ scrollCurrentIntoView: true }); }],
      [els.npQueueRepeatBtn, () => { audio.cycleRepeat(); renderQueue(); }],
      [els.npVolMuteBtn, (e) => { e.stopPropagation(); const c = audio.getVolume(); if (c > 0.001) { lastNonZeroVol = c; audio.setVolume(0); } else audio.setVolume(lastNonZeroVol > 0.02 ? lastNonZeroVol : 0.85); wakeControls(); }],
      [els.npVolMaxBtn, (e) => { e.stopPropagation(); audio.setVolume(Math.min(1, (audio.getVolume() || 0) + 0.15)); wakeControls(); }],
    ].forEach(([el, fn]) => store.listen(el, 'click', fn));

    store.listen(els.npTagRow, 'click', (e) => {
      const chip = e.target?.closest?.('[data-action="filter-by-tag"]');
      const value = chip?.getAttribute('data-tag-value') || '';
      if (!value) return;
      e.stopPropagation();
      close({ animate: true });
      callbacks.onTagJump?.({ kind: chip.getAttribute('data-tag-kind') || '', value });
    });
    store.listen(els.npMorePopover, 'click', (e) => {
      const act = e.target?.closest?.('[data-more-action]')?.getAttribute('data-more-action');
      if (!act) return;
      toggleMorePopover(false);
      if (act === 'album') { const id = audio.getCurrentTrack()?.albumId; close({ animate: true }); if (id) callbacks.onGoToAlbum?.(id); }
      else if (act === 'settings') callbacks.onOpenSettings?.();
    });
    store.listen(els.npQueueList, 'click', (e) => {
      const idx = e.target?.closest?.('.queue-item[data-index]')?.getAttribute('data-index');
      if (idx !== null && idx !== undefined) audio.playIndex(Number(idx));
    });
    store.listen(els.npCoverCard, 'click', (e) => {
      const now = performance.now();
      if (now - lastCoverTapAt < 250) {
        lastCoverTapAt = 0;
        if (coverClickTimer) { clearTimeout(coverClickTimer); coverClickTimer = null; }
        const tr = audio.getCurrentTrack();
        if (tr) spawnFavBurst(Boolean(callbacks.onToggleFavorite?.(tr)), e.clientX, e.clientY);
        return;
      }
      lastCoverTapAt = now;
      if (coverClickTimer) clearTimeout(coverClickTimer);
      coverClickTimer = setTimeout(() => { coverClickTimer = null; if (sheetOpen) setMode(mode === 'fullcover' ? 'cover' : 'fullcover'); }, 250);
    });
    bindNpScrubbers({
      progressTrack: els.npProgressTrack, volumeTrack: els.npVolumeTrack, store, audio, utils,
      onProgressStart: () => { isScrubbing = true; clearAutoHide(); },
      onProgressPreview: (r, sec, dur) => {
        if (els.npProgressFill) els.npProgressFill.style.transform = `scaleX(${r.toFixed(4)})`;
        if (els.npTimeElapsed) els.npTimeElapsed.textContent = utils.formatTime(sec);
        if (els.npTimeRemaining) els.npTimeRemaining.textContent = utils.formatRemaining(sec, dur);
      },
      onProgressEnd: () => { isScrubbing = false; dirty.ratio = dirty.cur = dirty.dur = -1; scheduleAutoHide(); },
      onVolumeStart: () => { isVolScrubbing = true; clearAutoHide(); },
      onVolumePreview: (r) => paintVolume(r),
      onVolumeEnd: () => { isVolScrubbing = false; updateVolumeUI(audio.getVolume()); scheduleAutoHide(); },
      onWakeControls: wakeControls,
    });
    store.listen(els.npLowerDeck, 'pointerdown', wakeControls);
  }

  gestures = bindRadioSheetGestures({
    els, sheetEl, viewEl, appEl, store, hw, doc, audio, morph, lyricsUI, uiKit,
    getScale: callbacks.getScale, isSheetOpen: () => sheetOpen, setSheetOpen: (v) => { sheetOpen = Boolean(v); syncPanelNpOpen(sheetOpen); },
    getMode: () => mode, isMoreOpen, applyModeClasses, scheduleAutoHide, wakeControls, open, close, onStateChange: callbacks.onStateChange,
  });
  bindControls();
  updateVolumeUI(audio.getVolume());

  return {
    open, close, isOpen: () => sheetOpen, getMode: () => mode, setMode, isMoreOpen, isQueueOpen, isBusy,
    closeOverlays: () => toggleMorePopover(false),
    wakeControls, hideControls, scheduleAutoHide, updateTrack, refreshTrackTags: renderTrackTags, onLyricsLoaded, updateProgress, updateVolumeUI, renderQueue, updateBuffer, syncProgressNow,
    setPanelVisible: (visible) => {
      panelVisible = Boolean(visible);
      if (panelVisible && (sheetOpen || sheetEl?.classList?.contains('open')) && dirtyProgress) syncProgressNow();
    },
    updatePlayState: (isPlaying, isLoading) => {
      sheetEl?.classList.toggle('is-playing', Boolean(isPlaying));
      uiKit.setPlayBtn(els.miniPlayBtn, isPlaying, isLoading);
      uiKit.setPlayBtn(els.npPlayBtn, isPlaying, isLoading);
      els.npQueueList?.querySelector?.('.queue-item.current .mini-eq')?.classList.toggle('paused', !isPlaying);
      if (mode === 'lyrics' && sheetOpen) {
        if (!isPlaying) { clearAutoHide(); sheetEl?.classList.remove('controls-hidden'); }
        else if (!sheetEl?.classList.contains('controls-hidden')) scheduleAutoHide();
      }
    },
    updateFavorite: (fav) => { [els.npFavBtn, els.npCompactFavBtn].forEach((b) => uiKit.setStarBtn(b, fav)); },
    destroy: () => {
      destroyed = sheetOpen = false;
      syncPanelNpOpen(false);
      clearAutoHide();
      if (coverClickTimer) { clearTimeout(coverClickTimer); coverClickTimer = null; }
      burstTimers.forEach(clearTimeout); burstTimers.clear();
      closeOverlay(NP_MORE_ID, { immediate: true, restoreFocus: false });
      morph.destroy(); store.dispose();
    },
  };
}
