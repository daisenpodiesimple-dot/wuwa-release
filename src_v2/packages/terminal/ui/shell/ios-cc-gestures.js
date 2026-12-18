/**
 * @file ui/shell/ios-cc-gestures.js
 * @description 控制中心磁贴长按进入二级界面手势绑定（支持独立 API、自动控灯与剧情检查，兼容触屏与鼠标）
 */
import { asElement } from '../../../../shared/utils/dom.js';
import { uiHooks } from '../../core/state.js';
import { navigateTo } from './shell-router.js';

export const CC_LONG_PRESS_MS = 420;
const LONG_PRESS_SEL = '[data-cc="api"], [data-cc="auto"], [data-cc="oracle-auto"]';
const MOVE_CANCEL_PX = 10;
const CLICK_SUPPRESS_MS = 650;

/**
 * 从控制中心直接跳转到二级设置视图（通用设置 / 独立 API / 神鱼设置），自动收起控制中心与电台浮层。
 */
export function openCcOverlayRoute(panel, { viewSel, pcSetKey, btnSel, routeId, radioOpen = false, onBeforeNavigate = null, onOpen = null } = {}) {
  if (!panel) return;
  if (!radioOpen && viewSel && panel.querySelector?.(viewSel)) return;
  if (radioOpen) uiHooks.closeRadioIfOpen?.('immediate');
  if (typeof onBeforeNavigate === 'function') return onBeforeNavigate();
  if (routeId) uiHooks.ensureRouteMounted?.(routeId);
  const pcBtn = pcSetKey && panel.classList?.contains?.('fx-pc-settings-split') && panel.querySelector?.(`#fx-pc-settings-nav [data-pc-set="${pcSetKey}"]`);
  if (pcBtn) { pcBtn.click(); return; }
  if (typeof onOpen === 'function' && onOpen() !== false) return;
  const btn = btnSel && panel.querySelector?.(btnSel);
  if (btn) btn.click();
  else if (routeId) navigateTo(routeId, { push: true });
}

/**
 * 为控制中心内的「独立 API」「自动控灯」「剧情检查」磁贴绑定长按手势，触发后抑制尾随 click 防误切开关。
 * @param {import('../../../../shared/utils/dom.js').DisposableStore} store
 * @param {HTMLElement} shade
 * @param {{ onLongPress?: (act: string, btn: HTMLElement) => void, holdMs?: number }} [opts]
 */
export function bindCcLongPress(store, shade, { onLongPress, holdMs = CC_LONG_PRESS_MS } = {}) {
  if (!store || !shade) return { cancel() {}, consume: () => false };
  const doc = shade.ownerDocument || null;
  let hold = null;
  let suppressed = null;

  const cancel = () => {
    if (!hold) return;
    clearTimeout(hold.timer);
    hold.btn?.classList?.remove?.('is-holding');
    hold = null;
  };

  const consume = (btn) => {
    if (!suppressed) return false;
    const hit = suppressed.btn === btn && Date.now() <= suppressed.until;
    if (hit || Date.now() > suppressed.until) suppressed = null;
    return hit;
  };

  store.listen(shade, 'pointerdown', (ev) => {
    if ((ev.button !== undefined && ev.button > 0) || ev.isPrimary === false) return;
    const btn = asElement(ev.target)?.closest?.(LONG_PRESS_SEL);
    if (!btn) return;
    cancel();
    const act = btn.getAttribute?.('data-cc') || btn.dataset?.cc || '';
    if (!act) return;
    btn.classList?.add?.('is-holding');
    const state = {
      btn,
      act,
      id: ev.pointerId,
      x: Number(ev.clientX) || 0,
      y: Number(ev.clientY) || 0,
      timer: null,
    };
    state.timer = setTimeout(() => {
      if (hold !== state) return;
      hold = null;
      btn.classList?.remove?.('is-holding');
      suppressed = { btn, until: Date.now() + CLICK_SUPPRESS_MS };
      onLongPress?.(act, btn);
    }, holdMs);
    hold = state;
  });

  const onMove = (ev) => {
    if (!hold || (hold.id !== undefined && ev.pointerId !== undefined && ev.pointerId !== hold.id)) return;
    if (Math.hypot((Number(ev.clientX) || 0) - hold.x, (Number(ev.clientY) || 0) - hold.y) > MOVE_CANCEL_PX) cancel();
  };
  const onEnd = (ev) => {
    if (!hold || (hold.id !== undefined && ev.pointerId !== undefined && ev.pointerId !== hold.id)) return;
    cancel();
  };

  for (const host of [shade, doc].filter(Boolean)) {
    store.listen(host, 'pointermove', onMove);
    store.listen(host, 'pointerup', onEnd);
    store.listen(host, 'pointercancel', onEnd);
  }
  store.listen(shade, 'scroll', cancel, true);
  store.listen(shade, 'contextmenu', (ev) => {
    if (asElement(ev.target)?.closest?.(LONG_PRESS_SEL)) ev.preventDefault?.();
  });
  store.add(() => { cancel(); suppressed = null; });

  return { cancel, consume };
}
