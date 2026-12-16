/**
 * @file media-loader.js
 * @description 漂泊行迹图床路径解析、会话级懒加载 IntersectionObserver 管理与可重试图片槽封装
 */

import {
  attachImageRetryGuard,
  loadReliableBgUrl,
  resolveAssetUrl,
  retryAllBrokenImages,
} from '../../../shared/utils/cdn-image.js';
import {
  ACTOR_AVATAR_PATHS,
  YANGYANG_XUANLING_AVATAR_PATH,
  JOURNEY_ART_PATHS,
  getActorAvatarPath,
  getChapterArtPath,
} from '../data/journey-assets.js';
import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { storyPortraitStage } from '../../../shared/contracts/actor-identity.js';
import { REGIONS } from '../data/catalog.js';
import { btn, el } from './dom-kit.js';

export function getRegionMeta(regionId) {
  const list = Array.isArray(REGIONS) ? REGIONS : Object.values(REGIONS || {});
  return (
    list.find((r) => r && r.id === regionId) || {
      id: 'extra',
      roman: 'V',
      name: '其他行迹',
      subtitle: '已载入的篇章',
      ink: '#bcc6d9',
    }
  );
}

export function resolveChapterArtRelPath(meta, roverVariant, regionId) {
  const fallbackKey = `scene-${regionId || 'jin'}`;
  const path = getChapterArtPath(meta || null, roverVariant || 'm', JOURNEY_ART_PATHS[fallbackKey] ? fallbackKey : 'cover-jin');
  return path || JOURNEY_ART_PATHS['cover-jin'] || 'JourneyArt/regions/cover_jinzhou.webp';
}

export function resolveRegionCoverPath(regionId) {
  const key = `cover-${regionId}`;
  return JOURNEY_ART_PATHS[key] || JOURNEY_ART_PATHS['cover-jin'] || 'JourneyArt/regions/cover_jinzhou.webp';
}

export function resolveRegionScenePath(regionId) {
  const key = `scene-${regionId}`;
  return JOURNEY_ART_PATHS[key] || JOURNEY_ART_PATHS['scene-jin'] || 'JourneyArt/regions/scene_jinzhou.webp';
}

export function resolveRegionSealPath(regionId) {
  const key = `seal-${regionId}`;
  return JOURNEY_ART_PATHS[key] || JOURNEY_ART_PATHS['seal-jin'] || '';
}

export function resolveRegionRomanPath(regionId) {
  const key = `rom-${regionId}`;
  return JOURNEY_ART_PATHS[key] || '';
}

export function resolveActorAvatarRelPath(name, roverVariant, opts = null) {
  if (!name) return '';
  if (opts?.hostWin && storyPortraitStage(name, opts.plotWeight) !== null) {
    const api = opts.hostWin[ALLOWED_GLOBAL_KEYS.WUWA_STATUS_BAR_READY];
    const stage = api?.getPortraitStage?.(name, opts.plotWeight);
    if (stage === 0) return ACTOR_AVATAR_PATHS.秧秧;
    if (stage === 1) return YANGYANG_XUANLING_AVATAR_PATH;
  }
  const resolved = getActorAvatarPath(name, roverVariant, opts);
  if (resolved) return resolved;
  return Object.hasOwn(ACTOR_AVATAR_PATHS, name) ? ACTOR_AVATAR_PATHS[name] : '';
}

const sessionLazyObservers = new Set();
let observerByRoot = new WeakMap();
let lazyTasks = new WeakMap();
const RESOLVED_BG_CACHE = new Map();
const bgAssignments = new WeakMap();
let bgResolutionEpoch = 0;

export function clearResolvedBgCache() {
  bgResolutionEpoch++;
  RESOLVED_BG_CACHE.clear();
}

export function disposeMediaLazySession() {
  for (const obs of sessionLazyObservers) {
    try {
      obs.disconnect?.();
    } catch {
      // ignore
    }
  }
  sessionLazyObservers.clear();
  observerByRoot = new WeakMap();
  lazyTasks = new WeakMap();
}

function getLazyObserver(lazyRoot) {
  const IO = typeof IntersectionObserver === 'function' ? IntersectionObserver : null;
  if (!IO || !lazyRoot) return null;
  let obs = observerByRoot.get(lazyRoot);
  if (!obs) {
    obs = new IO(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const fn = lazyTasks.get(entry.target);
          lazyTasks.delete(entry.target);
          obs.unobserve(entry.target);
          fn?.();
        }
      },
      { root: lazyRoot || null, rootMargin: '280px 320px' }
    );
    observerByRoot.set(lazyRoot, obs);
    sessionLazyObservers.add(obs);
  }
  return obs;
}

/**
 * 异步解析可靠背景 URL 后设置 CSS 变量（支持按会话与容器作用域隔离的 IntersectionObserver 懒加载）
 */
export function applyReliableBgVar(targetEl, cssVar, relPath, isStaleFn, onLoadError, opts = null) {
  if (!targetEl || !cssVar) return;
  let assignments = bgAssignments.get(targetEl);
  if (!assignments) { assignments = new Map(); bgAssignments.set(targetEl, assignments); }
  const token = {};
  assignments.set(cssVar, token);
  const epoch = bgResolutionEpoch;
  const stale = () => isStaleFn?.() || assignments.get(cssVar) !== token || epoch !== bgResolutionEpoch;
  if (!relPath) { targetEl.style.setProperty(cssVar, 'none'); return; }
  const cached = RESOLVED_BG_CACHE.get(relPath);
  if (cached) {
    targetEl.style.setProperty(cssVar, `url("${cached}")`);
    targetEl.classList.remove('is-bg-broken');
    return;
  }
  const runLoad = () => {
    if (stale()) return;
    const immediate = resolveAssetUrl(relPath, 0);
    if (immediate) targetEl.style.setProperty(cssVar, `url("${immediate}")`);
    loadReliableBgUrl(relPath)
      .then((validUrl) => {
        if (!stale() && validUrl) RESOLVED_BG_CACHE.set(relPath, validUrl);
        if (stale() || !targetEl.isConnected) return;
        if (validUrl) {
          targetEl.style.setProperty(cssVar, `url("${validUrl}")`);
          targetEl.classList.remove('is-bg-broken');
        } else {
          targetEl.style.setProperty(cssVar, 'none');
          targetEl.classList.add('is-bg-broken');
          onLoadError?.(relPath);
        }
      })
      .catch(() => {
        if (stale() || !targetEl.isConnected) return;
        targetEl.style.setProperty(cssVar, 'none');
        targetEl.classList.add('is-bg-broken');
        onLoadError?.(relPath);
      });
  };
  const obs = opts?.lazyRoot ? getLazyObserver(opts.lazyRoot) : null;
  if (obs) {
    lazyTasks.set(targetEl, runLoad);
    obs.observe(targetEl);
    return;
  }
  runLoad();
}

/**
 * 创建带裂图占位与点击重试按钮的图片槽（零内联事件）
 */
export function createRetryableImgSlot(doc, relPath, { slotClass = 'img-slot', alt = '', fallbackLabel = '图片加载失败', compact = false } = {}) {
  const slot = el(doc, 'span', slotClass);
  slot.setAttribute('data-img-box', 'true');
  const fallback = el(doc, 'span', 'img-fallback');

  if (relPath) {
    const img = doc.createElement('img');
    img.alt = alt;
    img.draggable = false;
    img.loading = 'lazy';
    img.dataset.relPath = relPath;
    img.dataset.assetPath = relPath;
    img.dataset.imgState = 'loading';
    img.src = resolveAssetUrl(relPath, 0);
    slot.append(img);

    if (compact) {
      const retryBtn = btn(doc, fallbackLabel, 'img-retry-btn', 'retry-img');
      retryBtn.title = '图片加载失败，点击重试';
      fallback.append(retryBtn);
    } else {
      const txt = el(doc, 'span', '', fallbackLabel);
      const retryBtn = btn(doc, '点击重试', 'img-retry-btn', 'retry-img');
      fallback.append(txt, retryBtn);
    }
  } else {
    slot.classList.add('is-broken');
    fallback.append(el(doc, 'span', '', fallbackLabel));
  }

  slot.append(fallback);
  return slot;
}

export function bindShadowImageGuard(shadowRoot, disposables, onStatusChange) {
  if (!shadowRoot) return;
  attachImageRetryGuard(shadowRoot, disposables, {
    onStateChange: () => {
      const brokenCount = shadowRoot.querySelectorAll('img[data-img-state="broken"]').length;
      onStatusChange?.(brokenCount);
    },
  });
}

export function retryAllShadowImages(shadowRoot, onDone) {
  if (!shadowRoot) return;
  retryAllBrokenImages(shadowRoot);
  onDone?.();
}
