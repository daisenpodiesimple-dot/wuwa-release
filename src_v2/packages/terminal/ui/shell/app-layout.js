/**
 * @file app-layout.js
 * @description 手机应用桌面的图标位置和长按换位。位置按行编号，旋转时只调整列数。
 */
import { getHostWin, isPhoneViewport } from '../../core/host-env.js';

export const GRID_SIZE = 12;
export const DEFAULT_LAYOUT = [
  'moments', 'forum', 'radio', 'bounty', 'oracle', 'wallet',
  '', '', '', '', '', '',
  'feixun', 'cg', 'me', 'settings',
].join(',');

// 只接受整套有效排列，避免旧数据或重复项使设置等入口消失。
export function appLayout(value) {
  const cells = typeof value === 'string' ? value.split(',') : [];
  const defaults = DEFAULT_LAYOUT.split(',');
  return cells.length === defaults.length && defaults.every(id => cells.includes(id))
    && cells.filter(Boolean).length === defaults.filter(Boolean).length ? cells : defaults;
}

export function moveApp(value, from, to) {
  const cells = appLayout(value);
  if (Number.isInteger(from) && cells[from] && Number.isInteger(to) && to >= 0 && to < cells.length) {
    [cells[from], cells[to]] = [cells[to], cells[from]];
  }
  return cells.join(',');
}

export function paintAppLayout(apps, value) {
  if (apps.dataset.layout === value && value) return;
  const buttons = new Map(Array.from(apps.querySelectorAll('button'), button =>
    [button.dataset.homeApp || button.dataset.appTab, button]));
  const cells = appLayout(value);
  const grid = apps.querySelector('.fx-app-grid');
  const dock = apps.querySelector('.fx-app-dock');
  if (!apps.dataset.layout) {
    for (let i = 0; i < cells.length; ++i) {
      const slot = apps.ownerDocument.createElement('div');
      slot.className = 'fx-app-slot';
      (i < GRID_SIZE ? grid : dock).append(slot);
    }
  }
  const slots = apps.querySelectorAll('.fx-app-slot');
  // 移动原按钮，保留角标、应用入口和辅助名称。
  cells.forEach((id, index) => {
    const button = buttons.get(id);
    if (button && button.parentElement !== slots[index]) slots[index].append(button);
  });
  apps.dataset.layout = cells.join(',');
}

const APP_BUTTON = '#fx-view-home.active .fx-app-home button';

// 图标靠近格子上沿。把行间的空白平分给上下两排，避免松在下排图标上方时落到上一排。
function nearestSlot(boxes, x, y) {
  let best = -1, distance = Infinity;
  boxes.forEach(({ left, right, top, bottom }, index) => {
    if (x < left || x >= right || y < top - 40 || y > bottom + 8) return;
    const dy = Math.abs(y - top - 32);
    if (dy < distance) { distance = dy; best = index; }
  });
  return best;
}

export function bindAppDrag(store, panel, commit) {
  let drag = null, suppressClick = false;
  const win = getHostWin();

  function clearTarget(slot) {
    if (!slot) return;
    slot.classList.remove('fx-app-target');
    slot.style.removeProperty('--fx-swap');
  }

  function cancel() {
    if (!drag) return;
    const { timer, button, apps, pointerId, slots, from, to } = drag;
    drag = null;
    clearTimeout(timer);
    if (slots) {
      apps.classList.remove('fx-app-moving');
      slots[from].classList.remove('fx-app-origin');
      clearTarget(slots[to]);
      button.style.translate = '';
    }
    if (button.hasPointerCapture?.(pointerId)) button.releasePointerCapture(pointerId);
  }

  function aim(ev) {
    const { slots, boxes, from, button, startX, startY } = drag;
    const { clientX: x, clientY: y } = ev;
    button.style.translate = `${x - startX}px ${y - startY - 32}px`;
    const next = Math.hypot(x - startX, y - startY) < 10 ? from : nearestSlot(boxes, x, y);
    if (next === drag.to) return;
    clearTarget(slots[drag.to]);
    drag.to = next;
    if (next < 0 || next === from) return;
    // 只在视觉上预览互换，松手前不改变按钮顺序和已保存的排列。
    const a = boxes[from], b = boxes[next];
    const dx = (a.left + a.right - b.left - b.right) / 2;
    slots[next].style.setProperty('--fx-swap', `${dx}px ${a.top - b.top}px`);
    slots[next].classList.add('fx-app-target');
  }

  function hold() {
    const { button, apps } = drag;
    if (!button.isConnected || !button.matches(APP_BUTTON) || !isPhoneViewport()) return cancel();
    suppressClick = true;
    drag.slots = Array.from(apps.querySelectorAll('.fx-app-slot'));
    drag.boxes = drag.slots.map(slot => slot.getBoundingClientRect());
    drag.from = drag.slots.indexOf(button.parentElement);
    drag.to = drag.from;
    apps.classList.add('fx-app-moving');
    button.parentElement.classList.add('fx-app-origin');
    button.style.translate = '0 -32px';
  }

  store.listen(panel, 'pointerdown', ev => {
    if (drag) { suppressClick = true; cancel(); return; }
    if (!ev.isPrimary || ev.button !== 0) return;
    suppressClick = false;
    const button = ev.target.closest(APP_BUTTON);
    if (!button || panel.dataset.phoneHome !== 'apps' || !isPhoneViewport()) return;
    const apps = button.closest('.fx-app-home');
    try { button.setPointerCapture(ev.pointerId); } catch { return; }
    drag = { apps, button, pointerId: ev.pointerId, startX: ev.clientX, startY: ev.clientY, timer: setTimeout(hold, 380) };
  });
  store.listen(panel, 'pointermove', ev => {
    if (ev.pointerId !== drag?.pointerId) return;
    if (drag.slots) return aim(ev);
    if (Math.hypot(ev.clientX - drag.startX, ev.clientY - drag.startY) > 10) {
      suppressClick = true;
      cancel();
    }
  });
  store.listen(panel, 'pointerup', ev => {
    if (ev.pointerId !== drag?.pointerId) return;
    if (!drag.slots) return cancel();
    aim(ev);
    const { from, to, apps } = drag;
    cancel();
    if (to >= 0 && to !== from && isPhoneViewport()) commit(moveApp(apps.dataset.layout, from, to));
  });
  for (const type of ['pointercancel', 'lostpointercapture']) {
    store.listen(panel, type, ev => { if (ev.pointerId === drag?.pointerId) cancel(); });
  }
  store.listen(panel, 'contextmenu', ev => {
    if (ev.target.closest(APP_BUTTON)) ev.preventDefault();
  });
  // 长按松手后浏览器仍可能补发 click。下一次按下或键盘激活不受影响。
  store.listen(panel, 'click', ev => {
    if (!suppressClick || ev.detail === 0 || !ev.target.closest('.fx-app-home')) return;
    ev.preventDefault();
    ev.stopImmediatePropagation();
  }, true);
  store.listen(win, 'blur', cancel);
  store.listen(win, 'resize', cancel);
  store.add(cancel);
  return cancel;
}
