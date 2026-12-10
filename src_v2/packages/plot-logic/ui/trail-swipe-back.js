/**
 * @file trail-swipe-back.js
 * @description 剧情页触屏右滑返回，避开编辑控件、横向滚动与弹窗
 */
export function bindTrailSwipeBack(root, store, { canStart, onBack }) {
  let start = null;
  store.listen(root, 'touchstart', (ev) => {
    start = null;
    if (ev.touches?.length !== 1 || !canStart()) return;
    const fullPath = ev.composedPath?.() || [ev.target];
    const rootIndex = fullPath.indexOf(root);
    const path = rootIndex >= 0 ? fullPath.slice(0, rootIndex) : fullPath;
    if (path.some((el) => el?.matches?.('input, textarea, select, button, a, [contenteditable="true"], dialog'))) return;
    const win = root.ownerDocument?.defaultView;
    if (path.some((el) => el?.scrollWidth > el?.clientWidth + 2 && /auto|scroll/.test(win?.getComputedStyle?.(el)?.overflowX || ''))) return;
    const t = ev.touches[0];
    start = { id: t.identifier, x: t.clientX, y: t.clientY, locked: false };
  }, { passive: true });
  store.listen(root, 'touchmove', (ev) => {
    if (!start) return;
    if (ev.touches?.length !== 1 || !canStart()) { start = null; return; }
    const t = ev.touches[0];
    if (t.identifier !== start.id) { start = null; return; }
    const [dx, dy] = [t.clientX - start.x, t.clientY - start.y];
    if (!start.locked && (Math.abs(dy) > 12 && Math.abs(dy) >= Math.abs(dx) || dx < -12)) { start = null; return; }
    if (dx > 12 && dx > Math.abs(dy) * 1.35) start.locked = true;
    if (start.locked && ev.cancelable) ev.preventDefault();
  }, { passive: false });
  store.listen(root, 'touchend', (ev) => {
    const prev = start; start = null;
    const t = [...(ev.changedTouches || [])].find((touch) => touch.identifier === prev?.id);
    if (!prev?.locked || !t || !canStart()) return;
    const [dx, dy] = [t.clientX - prev.x, t.clientY - prev.y];
    if (dx >= 52 && dx > Math.abs(dy) * 1.35) { ev.preventDefault?.(); onBack(); }
  }, { passive: false });
  store.listen(root, 'touchcancel', () => { start = null; }, { passive: true });
  store.add(() => { start = null; });
}
