/**
 * @file trail-swipe-back.js
 * @description 剧情页手机端触屏右滑返回，避开 PC 视口、文字选区、编辑控件、横向滚动与弹窗
 */
const PHONE_VIEWPORT = '(max-width: 640px), (max-width: 960px) and (orientation: landscape) and (pointer: coarse)';
const isPhoneViewport = (win) => (typeof win?.matchMedia === 'function' ? Boolean(win.matchMedia(PHONE_VIEWPORT)?.matches) : true);
const hasTextSelection = (win) => {
  try { return Boolean(String(win?.getSelection?.()?.toString?.() || '').trim()); } catch { return false; }
};

export function bindTrailSwipeBack(root, store, { canStart, onBack }) {
  let start = null;
  store.listen(root, 'touchstart', (ev) => {
    start = null;
    const win = root.ownerDocument?.defaultView;
    if (!isPhoneViewport(win) || hasTextSelection(win)) return;
    if (ev.touches?.length !== 1 || !canStart()) return;
    const fullPath = ev.composedPath?.() || [ev.target];
    const rootIndex = fullPath.indexOf(root);
    const path = rootIndex >= 0 ? fullPath.slice(0, rootIndex) : fullPath;
    if (path.some((el) => el?.matches?.('input, textarea, select, button, a, [contenteditable="true"], dialog'))) return;
    if (path.some((el) => el?.scrollWidth > el?.clientWidth + 2 && /auto|scroll/.test(win?.getComputedStyle?.(el)?.overflowX || ''))) return;
    const t = ev.touches[0];
    start = { id: t.identifier, x: t.clientX, y: t.clientY, locked: false };
  }, { passive: true });
  store.listen(root, 'touchmove', (ev) => {
    if (!start) return;
    const win = root.ownerDocument?.defaultView;
    if (!isPhoneViewport(win) || ev.touches?.length !== 1 || !canStart()) { start = null; return; }
    const t = ev.touches[0];
    if (t.identifier !== start.id) { start = null; return; }
    const [dx, dy] = [t.clientX - start.x, t.clientY - start.y];
    if (!start.locked && (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx) || dx < -12)) { start = null; return; }
    if (dx > 12 && dx > Math.abs(dy) * 1.35) start.locked = true;
    if (start.locked && ev.cancelable) ev.preventDefault();
  }, { passive: false });
  store.listen(root, 'touchend', (ev) => {
    const prev = start; start = null;
    const win = root.ownerDocument?.defaultView;
    const t = [...(ev.changedTouches || [])].find((touch) => touch.identifier === prev?.id);
    if (!prev?.locked || !t || !isPhoneViewport(win) || hasTextSelection(win) || !canStart()) return;
    const [dx, dy] = [t.clientX - prev.x, t.clientY - prev.y];
    if (dx >= 52 && dx > Math.abs(dy) * 1.35) { ev.preventDefault?.(); onBack(); }
  }, { passive: false });
  store.listen(root, 'touchcancel', () => { start = null; }, { passive: true });
  store.add(() => { start = null; });
}
