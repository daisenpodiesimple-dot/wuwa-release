/**
 * @file ios-motion.js
 * @description iOS 桌面应用启动/返回弹性转场与跨模块交接锚点测量（遵循减少动态效果偏好）。
 */
import { getHostWin } from '../../core/host-env.js';

const SPRING_OPEN = 'cubic-bezier(0.22, 1, 0.36, 1)';
const SPRING_CLOSE = 'cubic-bezier(0.32, 0.72, 0, 1)';
const ORIGIN_TTL_MS = 180000;

const lastOrigins = new WeakMap();

export function isReducedMotion(win = getHostWin()) {
  try {
    return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
  } catch {
    return false;
  }
}

export function getAnchorRect(el) {
  if (!el || typeof el.getBoundingClientRect !== 'function') return null;
  const r = el.getBoundingClientRect();
  if (!Number.isFinite(r.width) || !Number.isFinite(r.height)) return null;
  return {
    left: Math.round(r.left),
    top: Math.round(r.top),
    width: Math.round(r.width),
    height: Math.round(r.height),
  };
}

export function captureTileOrigin(panel, sourceEl) {
  if (!panel || !sourceEl) return null;
  if (typeof panel.getBoundingClientRect !== 'function' || typeof sourceEl.getBoundingClientRect !== 'function') {
    return null;
  }
  const base = panel.getBoundingClientRect();
  const rect = sourceEl.getBoundingClientRect();
  if (!base.width || !base.height) return null;
  const ox = Math.max(0, Math.min(base.width, Math.round(rect.left - base.left + rect.width / 2)));
  const oy = Math.max(0, Math.min(base.height, Math.round(rect.top - base.top + rect.height / 2)));
  const origin = { ox, oy, ts: Date.now() };
  lastOrigins.set(panel, origin);
  return origin;
}

export function getLastTileOrigin(panel) {
  const origin = panel ? lastOrigins.get(panel) : null;
  if (!origin || Date.now() - origin.ts > ORIGIN_TTL_MS) return null;
  return origin;
}

const COMPETING_ENTER_CLASSES = [
  'fx-anim-fade-up',
  'fx-anim-slide-in',
  'fx-anim-slide-back',
  'fx-anim-tab-in',
  'fx-anim-tab-next',
  'fx-anim-tab-prev',
  'fx-anim-rail-fade',
];

export function animateAppOpen(panel, targetView, sourceEl) {
  if (!panel || !targetView || typeof targetView.animate !== 'function') return null;
  if (panel.classList?.contains?.('fx-desktop')) return null;
  const win = panel.ownerDocument?.defaultView || getHostWin();
  if (isReducedMotion(win)) return null;
  targetView.classList?.remove?.(...COMPETING_ENTER_CLASSES);
  const origin = sourceEl ? captureTileOrigin(panel, sourceEl) : getLastTileOrigin(panel);
  if (origin) targetView.style.transformOrigin = `${origin.ox}px ${origin.oy}px`;
  const anim = targetView.animate(
    [
      { opacity: 0, transform: 'scale(0.88)' },
      { opacity: 1, transform: 'scale(1)' },
    ],
    { duration: 300, easing: SPRING_OPEN }
  );
  const cleanup = () => {
    if (origin && targetView.style) targetView.style.transformOrigin = '';
  };
  anim.onfinish = cleanup;
  anim.oncancel = cleanup;
  return anim;
}

export function animateAppClose(panel, targetView) {
  if (!panel || !targetView || typeof targetView.animate !== 'function') return null;
  if (panel.classList?.contains?.('fx-desktop')) return null;
  const win = panel.ownerDocument?.defaultView || getHostWin();
  if (isReducedMotion(win)) return null;
  const origin = getLastTileOrigin(panel);
  if (origin) targetView.style.transformOrigin = `${origin.ox}px ${origin.oy}px`;
  const anim = targetView.animate(
    [
      { opacity: 0.72, transform: 'scale(1.04)' },
      { opacity: 1, transform: 'scale(1)' },
    ],
    { duration: 240, easing: SPRING_CLOSE }
  );
  const cleanup = () => {
    if (origin && targetView.style) targetView.style.transformOrigin = '';
  };
  anim.onfinish = cleanup;
  anim.oncancel = cleanup;
  return anim;
}
