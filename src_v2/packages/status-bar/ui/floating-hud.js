/**
 * @file floating-hud.js
 * @description 独立可拖拽悬浮状态窗（挂宿主 document.body + Shadow DOM，支持标题栏拖拽、迷你胶囊折叠与地域昼夜同步）
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { getHostWindow } from '../../../shared/bridge/host.js';
import { resolvePlayerShellCredits, formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { renderShellCreditIconImg } from '../../../shared/contracts/economy-icons.js';
import { getSbRoot } from '../core/dom-scope.js';
import { attachSwipeFirewall } from '../core/floor-injector.js';
import { state } from '../core/state-settings.js';
import { detectRegion } from './header-dock.js';

const STORAGE_POS_KEY = 'wuwa.sb.float.pos.v1';
const STORAGE_MINI_KEY = 'wuwa.sb.float.mini.v1';
const FLOAT_HOST_ID = 'wuwa-statusbar-float';
const THEME_LIST = ['theme-blue', 'theme-purple', 'theme-pink', 'theme-slate', 'theme-green', 'theme-yellow'];
const normalizeTheme = (cls) => (THEME_LIST.includes(cls) ? cls : 'theme-blue');

/**
 * 创建可拖拽悬浮状态窗控制器
 * @param {{
 *   cssText?: string,
 *   getStateData?: () => Record<string, any>,
 *   onJumpTab?: (tabId: string, theme: string) => boolean | void,
 *   onOpenFeixun?: () => void,
 *   onOpenPlotTrail?: (view?: string) => boolean | void,
 *   onCloseChange?: (isOpen: boolean) => void,
 * }} [options]
 */
export function createFloatingHud({
  cssText = '',
  getStateData,
  onJumpTab,
  onOpenFeixun,
  onOpenPlotTrail,
  onCloseChange,
} = {}) {
  const host = getHostWindow();
  const doc = host?.document || document;
  const loadSavedMini = () => { try { return host?.localStorage?.getItem(STORAGE_MINI_KEY) === '1'; } catch { return false; } };
  const rememberMini = (val) => { try { host?.localStorage?.setItem?.(STORAGE_MINI_KEY, val ? '1' : '0'); } catch { /* ignore */ } };

  /** @type {HTMLElement | null} */
  let panel = null;
  /** @type {ShadowRoot | null} */
  let shadow = null;
  /** @type {HTMLElement | null} */
  let restoreAnchor = null;
  /** @type {HTMLButtonElement | null} */
  let cachedActionBtn = null;
  /** @type {boolean | null} */
  let lastActionUi = null;
  /** @type {number[] | null} */
  let dragOrigin = null;
  /** @type {(() => void) | null} */
  let cleanupSwipeFirewall = null;
  let currentTheme = 'theme-blue';
  let hasExplicitTheme = false;
  let isMini = loadSavedMini();
  let destroyed = false;

  const isOpen = () => Boolean(panel && panel.isConnected);

  function position(x, y) {
    if (!panel || !panel.isConnected) return;
    const vw = host?.innerWidth || doc.documentElement?.clientWidth || 360;
    const vh = host?.innerHeight || doc.documentElement?.clientHeight || 640;
    const maxX = Math.max(4, vw - panel.offsetWidth - 4);
    const maxY = Math.max(4, vh - panel.offsetHeight - 4);
    panel.style.left = `${Math.round(Math.max(4, Math.min(x, maxX)))}px`;
    panel.style.top = `${Math.round(Math.max(4, Math.min(y, maxY)))}px`;
  }

  function rememberPosition() {
    if (!panel) return;
    try { host?.localStorage?.setItem(STORAGE_POS_KEY, JSON.stringify([panel.offsetLeft, panel.offsetTop])); } catch { /* ignore */ }
  }

  function loadSavedPosition() {
    if (!panel) return [16, 80];
    try {
      const raw = host?.localStorage?.getItem(STORAGE_POS_KEY);
      if (raw) {
        const xy = JSON.parse(raw);
        if (Array.isArray(xy) && xy.length === 2 && xy.every(Number.isFinite)) return xy;
      }
    } catch { /* ignore */ }
    const vw = host?.innerWidth || doc.documentElement?.clientWidth || 360;
    const vh = host?.innerHeight || doc.documentElement?.clientHeight || 640;
    const sendRect = doc.getElementById('send_form')?.getBoundingClientRect?.();
    const bottomReserve = sendRect && sendRect.height > 0 && sendRect.top > 0 && sendRect.top < vh
      ? Math.max(84, vh - sendRect.top + 12) : 84;
    const defaultY = Math.max(16, Math.min(Math.round(vh * 0.45), vh - panel.offsetHeight - bottomReserve));
    return [Math.max(12, vw - panel.offsetWidth - 16), defaultY];
  }

  function applyMiniState() {
    if (!shadow || !panel) return;
    const rootSec = shadow.getElementById('ww-float-root');
    const foldBtn = shadow.getElementById('ww-float-fold');
    rootSec?.classList.toggle('is-mini', isMini);
    panel.classList.toggle('is-mini', isMini);
    if (foldBtn) {
      foldBtn.textContent = isMini ? '▾' : '▴';
      foldBtn.setAttribute('title', isMini ? '展开悬浮窗' : '收折为迷你胶囊');
      foldBtn.setAttribute('aria-label', isMini ? '展开悬浮窗' : '收折为迷你胶囊');
      foldBtn.setAttribute('aria-expanded', String(!isMini));
    }
    position(panel.offsetLeft, panel.offsetTop);
  }

  function toggleMini() {
    isMini = !isMini;
    rememberMini(isMini);
    applyMiniState();
    rememberPosition();
  }

  function onHostResize() {
    if (isOpen() && panel) position(panel.offsetLeft, panel.offsetTop);
  }

  function resolveActiveTheme() {
    if (hasExplicitTheme) return currentTheme;
    const sbRoot = getSbRoot();
    return THEME_LIST.find((cls) => sbRoot?.classList.contains(cls)) || currentTheme;
  }

  function applyVisualState(sd) {
    if (!shadow || !panel) return;
    const isLight = !state.isDarkMode;
    const theme = resolveActiveTheme();
    const rootSec = shadow.getElementById('ww-float-root');
    const region = sd !== undefined ? (detectRegion(sd) || getSbRoot()?.getAttribute('data-region') || '') : null;
    for (const el of [panel, rootSec]) {
      if (!el) continue;
      el.classList.toggle('light-mode', isLight);
      el.classList.remove(...THEME_LIST);
      el.classList.add(theme);
      if (region !== null) region ? el.setAttribute('data-region', region) : el.removeAttribute('data-region');
    }
  }

  function setTheme(themeClass) {
    hasExplicitTheme = true;
    currentTheme = normalizeTheme(themeClass);
    if (isOpen()) applyVisualState();
  }

  function update(forcedData) {
    if (!isOpen() || !shadow || !panel) return;
    const sd = forcedData || (typeof getStateData === 'function' ? getStateData() : {}) || {};
    const w = sd.世界 || {};
    const plot = sd.剧情 || {};
    applyVisualState(sd);

    const isCombat = plot.战斗状态 === '战斗中';
    shadow.getElementById('ww-float-root')?.classList.toggle('is-combat', isCombat);
    const combatEl = shadow.getElementById('ww-float-combat');
    if (combatEl) combatEl.hidden = !isCombat;

    const locEl = shadow.getElementById('ww-float-loc');
    const locText = w.所在地点 ? String(w.所在地点) : '未知区域';
    if (locEl && locEl.textContent !== locText) locEl.textContent = locText;

    const timeEl = shadow.getElementById('ww-float-time');
    const timeText = w.当前时间 ? String(w.当前时间) : '--';
    if (timeEl && timeEl.textContent !== timeText) timeEl.textContent = timeText;

    const creditsEl = shadow.getElementById('ww-float-credits');
    if (creditsEl) {
      const creditsNum = resolvePlayerShellCredits(sd);
      creditsEl.innerHTML = `${renderShellCreditIconImg(12)}<span>${escHtml(formatShellCredits(creditsNum))}</span>`;
    }

    const nav = shadow.querySelector('.ww-float-nav');
    const wantAction = Boolean(state.actionUiEnabled);
    if (nav && lastActionUi !== wantAction) {
      lastActionUi = wantAction;
      const anchorBtn = nav.querySelector('[data-float-action="plot-trail"]') || nav.querySelector('[data-float-action="feixun"]');
      if (wantAction && cachedActionBtn && !cachedActionBtn.isConnected) {
        nav.insertBefore(cachedActionBtn, anchorBtn || null);
      } else if (!wantAction && cachedActionBtn && cachedActionBtn.isConnected) {
        cachedActionBtn.remove();
      }
    }

    applyMiniState();
  }

  function close(restoreFocus = false) {
    const wasOpen = isOpen();
    try { host?.removeEventListener?.('resize', onHostResize); } catch { /* ignore */ }
    dragOrigin = null;
    try { cleanupSwipeFirewall?.(); } catch { /* ignore */ }
    cleanupSwipeFirewall = null;
    try { panel?.remove(); } catch { /* ignore */ }
    panel = shadow = cachedActionBtn = lastActionUi = null;
    state.isFloatHudOpen = false;
    if (wasOpen) onCloseChange?.(false);
    if (restoreFocus && restoreAnchor?.isConnected) {
      try { restoreAnchor.focus?.({ preventScroll: true }); } catch { /* ignore */ }
    }
    restoreAnchor = null;
  }

  function bindShadowEvents() {
    if (!shadow || !panel) return;
    const rootSec = /** @type {HTMLElement | null} */ (shadow.getElementById('ww-float-root'));
    const grip = /** @type {HTMLElement | null} */ (shadow.querySelector('.ww-grip'));
    const foldBtn = shadow.getElementById('ww-float-fold');
    const returnBtn = shadow.querySelector('.ww-return');
    const nav = shadow.querySelector('.ww-float-nav');
    const msgEl = shadow.getElementById('ww-float-msg');

    if (rootSec) {
      let lastHandleDownAt = 0;
      const canDragTarget = (rawTarget, allowRootFallback = false) => {
        const target = /** @type {HTMLElement | null} */ (
          rawTarget && /** @type {Node} */ (rawTarget).nodeType === 3 ? rawTarget.parentElement : rawTarget
        );
        if (!target) return false;
        if (rootSec.classList.contains('is-mini')) return !target.closest?.('.ww-float-fold');
        if (allowRootFallback && target === rootSec && Date.now() - lastHandleDownAt < 1000) return true;
        return Boolean(target.closest?.('.ww-float-head') && !target.closest?.('.ww-float-fold, .ww-return'));
      };
      rootSec.addEventListener('pointerdown', (e) => {
        if (!e.isPrimary || e.button !== 0 || !panel) return;
        const valid = canDragTarget(/** @type {Node | null} */ (e.target));
        lastHandleDownAt = valid ? Date.now() : 0;
        if (!valid) return;
        try { rootSec.setPointerCapture(e.pointerId); } catch { /* ignore */ }
        dragOrigin = [e.pointerId, e.clientX - panel.offsetLeft, e.clientY - panel.offsetTop];
      });
      rootSec.addEventListener('pointermove', (e) => {
        if (dragOrigin && dragOrigin[0] === e.pointerId) {
          position(e.clientX - dragOrigin[1], e.clientY - dragOrigin[2]);
        }
      });
      const finishDrag = () => { if (dragOrigin) { dragOrigin = null; rememberPosition(); } };
      rootSec.addEventListener('lostpointercapture', finishDrag);
      rootSec.addEventListener('pointerup', finishDrag);
      rootSec.addEventListener('pointercancel', finishDrag);
      rootSec.addEventListener('dblclick', (e) => {
        if (!canDragTarget(/** @type {Node | null} */ (e.target), true)) return;
        lastHandleDownAt = 0;
        e.preventDefault();
        toggleMini();
      });
    }

    if (grip) {
      const arrows = { ArrowLeft: [-12, 0], ArrowRight: [12, 0], ArrowUp: [0, -12], ArrowDown: [0, 12] };
      grip.addEventListener('keydown', (e) => {
        const delta = arrows[e.key];
        if (!delta || !panel) return;
        e.preventDefault();
        e.stopPropagation();
        position(panel.offsetLeft + delta[0], panel.offsetTop + delta[1]);
        rememberPosition();
      });
    }

    foldBtn?.addEventListener('click', (e) => { e.stopPropagation(); toggleMini(); });
    returnBtn?.addEventListener('click', () => close(true));
    shadow.addEventListener('keydown', (e) => {
      if (/** @type {KeyboardEvent} */ (e).key === 'Escape') { e.stopPropagation(); close(true); }
    });

    nav?.addEventListener('click', (e) => {
      const target = /** @type {HTMLElement | null} */ (e.target);
      const btn = /** @type {HTMLButtonElement | null} */ (target?.closest?.('button'));
      if (!btn) return;
      if (btn.dataset.tab) {
        const ok = onJumpTab?.(btn.dataset.tab, btn.dataset.theme || 'theme-blue');
        if (msgEl) msgEl.textContent = ok === false ? '当前楼层暂无可展开状态栏。' : '';
        const vw = host?.innerWidth || doc.documentElement?.clientWidth || 1024;
        if (ok !== false && vw <= 560) close(false);
        return;
      }
      if (btn.dataset.floatAction === 'plot-trail') {
        const ok = onOpenPlotTrail?.('current');
        if (msgEl) msgEl.textContent = ok === false ? '漂泊行迹脚本未就绪。' : '';
        const vw = host?.innerWidth || doc.documentElement?.clientWidth || 1024;
        if (ok !== false && vw <= 560) close(false);
        return;
      }
      if (btn.dataset.floatAction === 'feixun') {
        if (msgEl) msgEl.textContent = '';
        onOpenFeixun?.();
      }
    });
  }

  function resolveKeyboardTrigger() {
    try {
      const sbRootNode = getSbRoot()?.getRootNode?.();
      const sbActive = sbRootNode && 'activeElement' in sbRootNode
        ? /** @type {HTMLElement | null} */ (sbRootNode.activeElement)
        : null;
      if (sbActive?.matches?.(':focus-visible')) return sbActive;
    } catch { /* ignore */ }
    return null;
  }

  function focusGripIfKeyboard(triggerEl) {
    if (!triggerEl) return;
    const grip = /** @type {HTMLElement | null} */ (shadow?.querySelector('.ww-grip'));
    try { grip?.focus?.({ preventScroll: true }); } catch { /* ignore */ }
  }

  function open(forcedData) {
    if (destroyed || !doc?.body) return false;
    const kbTrigger = resolveKeyboardTrigger();
    if (isOpen()) { update(forcedData); focusGripIfKeyboard(kbTrigger); return true; }

    try { cleanupSwipeFirewall?.(); } catch { /* ignore */ }
    cleanupSwipeFirewall = null;
    try { doc.querySelectorAll(`#${FLOAT_HOST_ID}`).forEach((el) => el.remove()); } catch { /* ignore */ }
    isMini = loadSavedMini();
    restoreAnchor = kbTrigger || /** @type {HTMLElement | null} */ (doc.activeElement || null);
    panel = doc.createElement('aside');
    panel.id = FLOAT_HOST_ID;
    panel.setAttribute('aria-label', '悬浮状态栏');
    panel.style.cssText =
      'position:fixed;z-index:9900;width:auto;max-width:calc(100vw - 12px);overflow:visible;margin:0;padding:0;border:0;background:transparent;';
    cleanupSwipeFirewall = attachSwipeFirewall(panel);

    shadow = panel.attachShadow({ mode: 'open' });
    shadow.innerHTML =
      `<style>${cssText}</style>` +
      `<section class="ww-float-root ww-ui ww-float" id="ww-float-root">` +
      `<div class="ww-float-head">` +
      `<button type="button" class="ww-grip" title="拖动，或使用方向键移动（双击收折）" aria-label="移动悬浮状态栏"><span aria-hidden="true">⠿</span>状态栏</button>` +
      `<button type="button" class="ww-float-fold" id="ww-float-fold" data-float-action="fold" title="收折为迷你胶囊" aria-label="收折或展开悬浮窗" aria-expanded="true">▴</button>` +
      `<button type="button" class="ww-return" data-float-action="close" aria-label="收回悬浮窗">收回</button>` +
      `</div><div class="ww-status"><div class="ww-compass" aria-hidden="true"></div><div class="ww-readings">` +
      `<span class="ww-float-combat" id="ww-float-combat" hidden>⚔ 战斗中</span>` +
      `<strong id="ww-float-loc">未知区域</strong>` +
      `<div class="ww-float-meta-line"><time id="ww-float-time">--</time><span id="ww-float-credits"></span></div>` +
      `</div><div class="ww-trace" aria-hidden="true"></div></div>` +
      `<nav class="ww-float-nav" aria-label="状态栏快捷入口">` +
      `<button type="button" data-tab="page-user" data-theme="theme-blue">状态</button>` +
      `<button type="button" data-tab="page-story" data-theme="theme-purple">剧情</button>` +
      `<button type="button" data-tab="page-chars" data-theme="theme-pink">角色</button>` +
      `<button type="button" data-tab="page-opt" data-theme="theme-green">行动</button>` +
      `<button type="button" data-float-action="plot-trail" title="打开漂泊行迹">行迹</button>` +
      `<button type="button" data-float-action="feixun">飞讯</button>` +
      `</nav><output id="ww-float-msg" role="status"></output></section>`;

    cachedActionBtn = /** @type {HTMLButtonElement | null} */ (
      shadow.querySelector('.ww-float-nav [data-tab="page-opt"]')
    );
    lastActionUi = null;

    doc.body.appendChild(panel);
    bindShadowEvents();
    update(forcedData);
    const [x, y] = loadSavedPosition();
    position(x, y);

    host?.addEventListener?.('resize', onHostResize);
    state.isFloatHudOpen = true;
    onCloseChange?.(true);

    focusGripIfKeyboard(kbTrigger);
    return true;
  }

  function toggle(forcedData) {
    if (isOpen()) {
      close(false);
      return false;
    }
    return open(forcedData);
  }

  function destroy() {
    destroyed = true;
    close(false);
  }

  return { open, close, toggle, update, setTheme, isOpen, destroy };
}
