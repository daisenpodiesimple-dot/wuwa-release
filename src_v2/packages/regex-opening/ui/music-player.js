/**
 * @file music-player.js
 * @description 开场主题音乐播放器：每主题一曲、渐入渐出、连点换曲竞态保护、浏览器自动播放补播与防盗联动
 */

import { escHtml } from '../../../shared/utils/dom.js';
import {
  WW_MUSIC_BASE,
  WW_MUSIC_BY_THEME,
  WW_MUSIC_LS_KEY,
  MUSIC_TARGET_VOL,
} from '../data/constants.js';
import { wwFloorId } from '../core/host-api.js';
import { state } from '../core/state.js';
import { createMusicSource } from './music-source.js';

export function initMusicPlayer(disposables) {
  const $ = window.jQuery;
  const $btn = $('#ww-music-btn');

  let ppxEnv = false;
  let localPpxKilled = false;
  const isPpxKilled = () => localPpxKilled || Boolean(window.__ppxKilled);

  try {
    for (let pi = 0; pi < localStorage.length; pi++) {
      if (String(localStorage.key(pi) || '').indexOf('piupiu_') === 0) {
        ppxEnv = true;
        break;
      }
    }
  } catch { /* ignore */ }
  if (!ppxEnv) {
    try { ppxEnv = Boolean(localStorage.getItem('__PPX_TRIP')); } catch { /* ignore */ }
  }
  if (!ppxEnv) {
    try {
      ppxEnv = Boolean(
        window.AndroidDownloader ||
          window.__piupiuSandboxCompat ||
          window.__piupiuTavernHelperCompat
      );
    } catch { /* ignore */ }
  }

  let musicOn = true;
  try { musicOn = localStorage.getItem(WW_MUSIC_LS_KEY) !== '0'; } catch { /* ignore */ }
  let curTheme = $('#ww-app').attr('data-theme') || 'v35';
  let stopped = false;
  let loaderDone = false;

  if (ppxEnv) {
    musicOn = false;
    stopped = true;
    try { localStorage.setItem(WW_MUSIC_LS_KEY, '0'); } catch { /* ignore */ }
    try { $btn.hide(); } catch { /* ignore */ }
  }

  const musicUrl = (t) =>
    WW_MUSIC_BASE + encodeURIComponent(WW_MUSIC_BY_THEME[t] || WW_MUSIC_BY_THEME.v35);
  let desiredFile = WW_MUSIC_BY_THEME[curTheme] || WW_MUSIC_BY_THEME.v35;

  const audio = new Audio();
  audio.preload = 'none';
  audio.loop = true;
  // 某些 WebKit 环境的 volume 只读，或写入后仍返回系统音量。
  let canFade = true;
  function setVolume(value) {
    if (!canFade) return;
    try {
      audio.volume = value;
      canFade = Math.abs(audio.volume - value) < 0.01;
    } catch { canFade = false; }
  }
  setVolume(0);

  let fadeT = null;
  let swapT = null;
  let tagT = null;
  let swapping = false;
  let swapInFlight = false;
  let swapSeq = 0;
  let disposed = false;
  const source = createMusicSource(audio, disposables, {
    shouldPlay: () => !disposed && musicOn && !stopped && loaderDone && !isPpxKilled(),
    resume: () => tryPlay(),
    onFailed: () => { swapping = false; swapInFlight = false; $btn.removeClass('on armed').prop('title', '加载失败，点击重新播放'); },
  });
  source.setSource(musicUrl(curTheme));
  function playAudio() {
    source.watch();
    return audio.play();
  }
  let kick = null;
  function clearKick() {
    if (!kick) return;
    document.removeEventListener('pointerdown', kick);
    document.removeEventListener('keydown', kick);
    kick = null;
  }
  function armGesture() {
    clearKick();
    kick = () => { clearKick(); if (musicOn && !stopped && !disposed && !isPpxKilled()) tryPlay(); };
    document.addEventListener('pointerdown', kick);
    document.addEventListener('keydown', kick);
  }

  function setSpin(on) {
    $btn
      .toggleClass('on', on)
      .toggleClass('armed', false)
      .prop('title', on ? '开场音乐：点击停止' : '开场音乐：点击播放');
  }

  function setArmed() {
    $btn.removeClass('on').addClass('armed').prop('title', '开场音乐：已开启，等待起播');
  }

  if (musicOn) setArmed();

  function fadeTo(target) {
    clearInterval(fadeT);
    const from = audio.volume;
    const start = Date.now();
    const duration = Math.abs(target - from) * 2000;
    const finish = () => {
      clearInterval(fadeT);
      fadeT = null;
      setVolume(target);
      if (target === 0) {
        audio.pause();
        if (!swapping) setSpin(false);
      } else setSpin(true);
    };
    if (!canFade || !duration) return finish();
    fadeT = setInterval(() => {
      const progress = Math.max(0, (Date.now() - start) / duration);
      if (progress >= 1) return finish();
      setVolume(from + (target - from) * progress);
      if (!canFade) finish();
    }, 40);
  }

  function showNowPlaying(fileName) {
    const name = String(fileName || desiredFile).replace(/\.mp3$/i, '');
    if (!name) return;
    clearTimeout(tagT);
    $('#ww-music-tag').remove();
    $btn.after(`<span class="ww-music-tag" id="ww-music-tag">${escHtml(name)}</span>`);
    tagT = setTimeout(() => {
      $('#ww-music-tag').remove();
    }, 2700);
  }

  function tryPlay() {
    if (disposed || ppxEnv || isPpxKilled() || !musicOn || stopped || !loaderDone) return;
    const seq = swapSeq;
    setArmed();
    showNowPlaying();
    playAudio().then(() => {
      if (disposed || seq !== swapSeq || stopped || !musicOn) return;
      clearKick();
      swapping = false;
      swapInFlight = false;
      setSpin(true);
      fadeTo(MUSIC_TARGET_VOL);
    }).catch((err) => {
      if (disposed || seq !== swapSeq || stopped || !musicOn) return;
      swapping = false;
      swapInFlight = false;
      if (err?.name === 'NotAllowedError') { source.cancel(); setArmed(); armGesture(); }
      // 网络及解码失败由 error/超时推进备用源，AbortError 不触发换源。
    });
  }

  function stopMusic() {
    stopped = true;
    source.cancel();
    clearKick();
    swapSeq++;
    clearTimeout(swapT);
    swapping = false;
    swapInFlight = false;
    clearInterval(fadeT);
    if (!audio.paused) fadeTo(0);
    else setSpin(false);
  }

  function swapTrack(fileName) {
    const seq = ++swapSeq;
    desiredFile = fileName;
    clearTimeout(swapT);

    const go = () => {
      if (seq !== swapSeq) return;
      source.setSource(WW_MUSIC_BASE + encodeURIComponent(fileName));
      tryPlay();
    };

    const playing = !audio.paused;
    if (!musicOn || !loaderDone) {
      try { source.setSource(WW_MUSIC_BASE + encodeURIComponent(fileName)); } catch { /* ignore */ }
      return;
    }
    swapInFlight = true;
    setArmed();
    showNowPlaying(fileName);
    if (playing) {
      swapping = true;
      fadeTo(0);
      swapT = setTimeout(go, 1400);
    } else {
      go();
    }
  }

  state.onThemeMusicSwitch = (t) => {
    if (!WW_MUSIC_BY_THEME[t] || t === curTheme) return;
    curTheme = t;
    if (stopped) {
      desiredFile = WW_MUSIC_BY_THEME[t];
      try { source.setSource(musicUrl(t)); } catch { /* ignore */ }
      return;
    }
    swapTrack(WW_MUSIC_BY_THEME[t]);
  };

  function toggleMusicButton() {
    if (isPpxKilled() || ppxEnv) return;
    const playing = !audio.paused;
    musicOn = !playing;
    try { localStorage.setItem(WW_MUSIC_LS_KEY, playing ? '0' : '1'); } catch { /* ignore */ }
    if (playing) {
      swapSeq++;
      source.cancel();
      clearKick();
      swapping = false;
      swapInFlight = false;
      fadeTo(0);
    } else if (!swapInFlight) {
      stopped = false;
      swapTrack(desiredFile);
    }
  }

  const ppxTimer = setInterval(() => {
    if (isPpxKilled()) return;
    let tripped = false;
    try { tripped = Boolean(localStorage.getItem('__PPX_TRIP')); } catch { /* ignore */ }
    if (!tripped) {
      try {
        tripped = Boolean(
          document.getElementById('__PPX_OV') || document.getElementById('__PPX_STAGE')
        );
      } catch { /* ignore */ }
    }
    if (!tripped) return;
    localPpxKilled = true;
    musicOn = false;
    stopMusic();
    swapSeq++;
    swapping = false;
    swapInFlight = false;
    try { localStorage.setItem(WW_MUSIC_LS_KEY, '0'); } catch { /* ignore */ }
    try { audio.pause(); } catch { /* ignore */ }
    audio.volume = 0;
    try { $btn.removeClass('on').removeClass('armed').prop('title', ''); } catch { /* ignore */ }
  }, 800);

  disposables.listen(document, 'ww:story-begun', () => stopMusic());
  disposables.listen(document, 'ww:story-resume', () => {
    stopped = false;
    if (musicOn && loaderDone) tryPlay();
    else if (musicOn) setArmed();
    else setSpin(false);
  });
  disposables.listen(document, 'ww:loader-hidden', () => {
    loaderDone = true;
    const id = wwFloorId();
    const started = typeof id === 'number' && id > 0;
    if (started) stopMusic();
    else if (musicOn && !state.agreementOpen) tryPlay();
    else if (musicOn) setArmed();
    else setSpin(false);
  });
  disposables.listen(document, 'ww:agreement-closed', () => {
    if (stopped || !musicOn || !loaderDone) return;
    if (audio.paused) tryPlay();
  });

  disposables.add(() => {
    disposed = true;
    clearKick();
    clearInterval(ppxTimer);
    clearInterval(fadeT);
    clearTimeout(swapT);
    clearTimeout(tagT);
    state.onThemeMusicSwitch = null;
    try {
      audio.pause();
      audio.src = '';
    } catch { /* ignore */ }
  });

  return { toggleMusicButton, stopMusic };
}
