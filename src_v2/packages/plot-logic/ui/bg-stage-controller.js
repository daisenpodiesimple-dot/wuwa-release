/**
 * @file bg-stage-controller.js
 * @description 双缓冲背景舞台控制器（Over-Fade 480ms 交叉淡入、路径幂等短路、120ms 滚动防抖与异步防竞态）
 */

import { loadReliableBgUrl } from '../../../shared/utils/cdn-image.js';
import {
  applyReliableBgVar,
  resolveRegionScenePath,
  resolveRegionSealPath,
} from './media-loader.js';
import { resolveRoverVariant } from './progress-model.js';

const FADE_EASING = 'opacity 480ms cubic-bezier(0.22, 1, 0.36, 1)';
const BASE_TEXTURE_PATH = 'JourneyArt/atlas/bottom_terrain.webp';

/**
 * 确保 uiState 上存在隔离的双缓冲背景状态对象
 */
export function ensureBgState(uiState) {
  if (!uiState.bgState) {
    uiState.bgState = {
      activeSlot: 'a',
      activePath: '',
      targetPath: '',
      pendingToken: 0,
      scrollDebounceTimer: null,
      fadeTimer: null,
      fadeEndCleanup: null,
      lastSealPath: '',
      lastPortraitPath: '',
      baseLoaded: false,
    };
  }
  return uiState.bgState;
}

/**
 * 根据当前视图、地域与漂泊者外观解析背景相对路径
 */
export function resolveBgPathForState(uiState) {
  const roverVariant = resolveRoverVariant(uiState?.statData);
  const portraitRel =
    roverVariant === 'f'
      ? 'JourneyArt/atlas/atlas_rover_f.webp'
      : roverVariant === 'm'
        ? 'JourneyArt/atlas/atlas_rover_m.webp'
        : '';
  if (uiState?.view === 'atlas' && portraitRel) return portraitRel;
  return resolveRegionScenePath(uiState?.regionId || 'jin');
}

/**
 * 增量同步辅助背景变量（地域印章、漂泊者剪影、总览底纹），相同路径直接跳过零 DOM 操作
 */
export function syncBgAuxVars(root, uiState, opts = {}) {
  const scene = root?.querySelector('.scene');
  if (!scene) return;
  const state = ensureBgState(uiState);
  const { isStale, force = false, onBgError } = opts;
  const sealPath = resolveRegionSealPath(uiState?.regionId || 'jin');
  if (force || sealPath !== state.lastSealPath) {
    state.lastSealPath = sealPath;
    applyReliableBgVar(scene, '--region-seal', sealPath, isStale, onBgError);
  }
  const roverVariant = resolveRoverVariant(uiState?.statData);
  const portraitRel =
    roverVariant === 'f'
      ? 'JourneyArt/atlas/atlas_rover_f.webp'
      : roverVariant === 'm'
        ? 'JourneyArt/atlas/atlas_rover_m.webp'
        : '';
  if (force || portraitRel !== state.lastPortraitPath) {
    state.lastPortraitPath = portraitRel;
    applyReliableBgVar(scene, '--rover-portrait', portraitRel, isStale, onBgError);
  }
  if (force || !state.baseLoaded) {
    state.baseLoaded = true;
    applyReliableBgVar(scene, '--base-texture', BASE_TEXTURE_PATH, isStale, onBgError);
  }
}

function clearPendingFade(state) {
  if (state.fadeTimer) {
    clearTimeout(state.fadeTimer);
    state.fadeTimer = null;
  }
  if (typeof state.fadeEndCleanup === 'function') {
    const fn = state.fadeEndCleanup;
    state.fadeEndCleanup = null;
    fn();
  }
}

async function decodeImageIfSupported(hostWin, validUrl) {
  const ImgCtor = hostWin?.Image;
  if (!ImgCtor || !validUrl || /^(?:data:|blob:)/i.test(validUrl)) return;
  try {
    const img = new ImgCtor();
    img.src = validUrl;
    if (typeof img.decode === 'function') await img.decode();
  } catch { /* 解码失败不阻塞视觉切换 */ }
}

function applyInstantBufferSwap(bgStage, state, incoming, outgoing, nextSlot, nextPath, validUrl) {
  incoming.style.transition = 'none';
  incoming.style.backgroundImage = `url("${validUrl}")`;
  incoming.style.zIndex = '2';
  incoming.style.opacity = '1';
  incoming.classList.add('is-active');
  if (outgoing && outgoing !== incoming) {
    outgoing.style.transition = 'none';
    outgoing.style.zIndex = '0';
    outgoing.style.opacity = '0';
    outgoing.classList.remove('is-active');
  }
  bgStage.dataset.activeSlot = nextSlot;
  state.activeSlot = nextSlot;
  state.activePath = nextPath;
  state.targetPath = '';
}

/**
 * 执行双缓冲 Over-Fade 背景过渡（旧层保持不透明垫底，新层 z-index:2 从 0->1 淡入）
 */
export async function transitionBgTo(root, uiState, nextPath, opts = {}) {
  const state = ensureBgState(uiState);
  if (!nextPath) return false;
  if (!opts.force && (nextPath === state.activePath || nextPath === state.targetPath)) {
    return false;
  }

  state.targetPath = nextPath;
  const token = ++state.pendingToken;

  let validUrl = '';
  try {
    validUrl = await loadReliableBgUrl(nextPath, { forceRefresh: Boolean(opts.force) });
  } catch {
    validUrl = '';
  }

  if (token !== state.pendingToken || opts.isStale?.()) return false;
  if (!validUrl) {
    state.targetPath = '';
    opts.onBgError?.(nextPath);
    return false;
  }

  const hostWin = opts.hostWin || root?.ownerDocument?.defaultView;
  await decodeImageIfSupported(hostWin, validUrl);
  if (token !== state.pendingToken || opts.isStale?.()) return false;

  const bgStage = root?.querySelector('.bg-stage');
  const slotA = bgStage?.querySelector('.bg-buffer-a');
  const slotB = bgStage?.querySelector('.bg-buffer-b');
  if (!bgStage || !slotA || !slotB) return false;

  clearPendingFade(state);

  const activeSlot = state.activeSlot === 'b' ? 'b' : 'a';
  const nextSlot = activeSlot === 'a' ? 'b' : 'a';
  const incoming = nextSlot === 'a' ? slotA : slotB;
  const outgoing = activeSlot === 'a' ? slotA : slotB;

  const canAnimate =
    !opts.isReducedMotion?.() &&
    typeof hostWin?.requestAnimationFrame === 'function' &&
    typeof hostWin?.getComputedStyle === 'function';

  if (!canAnimate) {
    applyInstantBufferSwap(bgStage, state, incoming, outgoing, nextSlot, nextPath, validUrl);
    return true;
  }

  incoming.style.transition = 'none';
  incoming.style.opacity = '0';
  incoming.style.zIndex = '2';
  incoming.style.backgroundImage = `url("${validUrl}")`;
  if (outgoing && outgoing !== incoming) {
    outgoing.style.transition = 'none';
    outgoing.style.zIndex = '1';
    outgoing.style.opacity = '1';
  }
  void incoming.offsetWidth;

  hostWin.requestAnimationFrame(() => {
    if (token !== state.pendingToken || opts.isStale?.() || !incoming.isConnected) return;
    incoming.style.transition = FADE_EASING;
    incoming.style.opacity = '1';
    incoming.classList.add('is-active');
    bgStage.dataset.activeSlot = nextSlot;
    state.activeSlot = nextSlot;
    state.activePath = nextPath;
    state.targetPath = '';

    const finalize = () => {
      if (state.fadeTimer) {
        clearTimeout(state.fadeTimer);
        state.fadeTimer = null;
      }
      const cleanupListener = state.fadeEndCleanup;
      state.fadeEndCleanup = null;
      cleanupListener?.();
      if (token !== state.pendingToken) return;
      if (outgoing && outgoing !== incoming) {
        outgoing.classList.remove('is-active');
        outgoing.style.transition = 'none';
        outgoing.style.opacity = '0';
        outgoing.style.zIndex = '0';
      }
      incoming.style.zIndex = '1';
    };

    const onTransitionEnd = (ev) => {
      if (ev?.propertyName && ev.propertyName !== 'opacity') return;
      finalize();
    };
    incoming.addEventListener?.('transitionend', onTransitionEnd);
    state.fadeEndCleanup = () => incoming.removeEventListener?.('transitionend', onTransitionEnd);
    state.fadeTimer = setTimeout(finalize, 540);
  });

  return true;
}

/**
 * 地域滚动切换防抖（默认 120ms），避免快速甩动轨道连发多余背景过渡
 */
export function scheduleBgTransition(root, uiState, nextPath, opts = {}) {
  const state = ensureBgState(uiState);
  if (state.scrollDebounceTimer) {
    clearTimeout(state.scrollDebounceTimer);
    state.scrollDebounceTimer = null;
  }
  if (!nextPath) return;
  if (!opts.force && (nextPath === state.activePath || nextPath === state.targetPath)) {
    return;
  }
  const waitMs = Number.isFinite(Number(opts.debounceMs)) ? Number(opts.debounceMs) : 120;
  state.scrollDebounceTimer = setTimeout(() => {
    state.scrollDebounceTimer = null;
    if (!opts.isStale?.()) {
      void transitionBgTo(root, uiState, nextPath, opts);
    }
  }, waitMs);
}

/**
 * 根据当前 uiState 同步背景图床与辅助图案
 */
export function syncBgStageForView(root, uiState, opts = {}) {
  if (uiState?.displayMode === 'minimal') return Promise.resolve(false);
  syncBgAuxVars(root, uiState, opts);
  const nextPath = resolveBgPathForState(uiState);
  return transitionBgTo(root, uiState, nextPath, opts);
}

/**
 * 清空路径缓存以便图片重试时强制重新拉取背景
 */
export function resetBgStagePaths(uiState) {
  const state = ensureBgState(uiState);
  state.activePath = '';
  state.targetPath = '';
  state.lastSealPath = '';
  state.lastPortraitPath = '';
  state.baseLoaded = false;
}

/**
 * 释放双缓冲背景控制器全部定时器与进行中令牌
 */
export function disposeBgStage(uiState) {
  const state = uiState?.bgState;
  if (!state) return;
  state.pendingToken += 1;
  if (state.scrollDebounceTimer) {
    clearTimeout(state.scrollDebounceTimer);
    state.scrollDebounceTimer = null;
  }
  clearPendingFade(state);
  uiState.bgState = null;
}
