/**
 * @file interaction-utils.js
 * @description 桌面鼠标惯性横滑、Atlas 双流光带、视差印章、桌面分支贝塞尔连线与酒馆防手势穿透防火墙
 */

import { resolveAssetUrl } from '../../../shared/utils/cdn-image.js';
import { JOURNEY_ART_PATHS } from '../data/journey-assets.js';
import { applyReliableBgVar, resolveRegionSealPath } from './ui-helpers.js';

const TOUCH_EVENTS = ['touchstart', 'touchmove', 'touchend', 'touchcancel'];
const SWIPED_EVENTS = ['swiped', 'swiped-left', 'swiped-right', 'swiped-up', 'swiped-down'];

/**
 * 为全屏对话框挂载防酒馆侧栏/切回复穿透防火墙
 */
export function applyDialogSwipeShield(dialogEl, disposables) {
  if (!dialogEl || !disposables) return;
  dialogEl.setAttribute('data-swipe-ignore', 'true');
  dialogEl.setAttribute('data-swipe-threshold', '999999');
  dialogEl.setAttribute('data-swipe-timeout', '1');
  dialogEl.classList.add('swipe-ignore');

  const stopTouch = (e) => {
    e?.stopPropagation?.();
  };
  const stopSwiped = (e) => {
    e?.stopPropagation?.();
    e?.stopImmediatePropagation?.();
  };

  for (const ev of TOUCH_EVENTS) {
    disposables.listen(dialogEl, ev, stopTouch, { passive: true });
  }
  for (const ev of SWIPED_EVENTS) {
    disposables.listen(dialogEl, ev, stopSwiped);
  }
}

/**
 * 桌面鼠标拖拽横滑 + 橡皮筋回弹 + 惯性滑动 + 滚轮横滚
 * 注意：仅对 `e.pointerType === 'mouse'` 启用拖拽，触屏设备走浏览器原生丝滑滚动
 */
export function wireHorizontalDrag(rail, shadowRoot, isReducedMotion, disposables) {
  if (!rail || !shadowRoot || !disposables) return () => {};

  let start = null;
  let prevX = 0;
  let prevT = 0;
  let velocity = 0;
  let moved = false;
  let rafId = 0;
  let suppressNextClick = false;

  const stopInertia = () => {
    if (rafId) {
      cancelAnimationFrame(rafId);
      rafId = 0;
    }
  };

  const bar = shadowRoot.querySelector('.bar');
  let trackRaf = 0;
  const updateScrollTrack = () => {
    trackRaf = 0;
    if (!bar) return;
    const max = Math.max(0, rail.scrollWidth - rail.clientWidth);
    const pct = max ? (100 * rail.scrollLeft) / max : 0;
    bar.style.setProperty('--at', `${pct.toFixed(2)}%`);
  };
  const scheduleTrack = () => {
    if (typeof requestAnimationFrame !== 'function') { updateScrollTrack(); return; }
    if (!trackRaf) trackRaf = requestAnimationFrame(updateScrollTrack);
  };

  disposables.listen(rail, 'scroll', scheduleTrack, { passive: true });
  disposables.add(() => { if (trackRaf && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(trackRaf); });
  updateScrollTrack();

  disposables.listen(rail, 'pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    if (rail.scrollWidth <= rail.clientWidth + 2) return;
    stopInertia();
    suppressNextClick = false;
    start = { x: e.clientX, y: e.clientY, left: rail.scrollLeft, id: e.pointerId };
    prevX = e.clientX;
    prevT = performance.now();
    moved = false;
    velocity = 0;
  });

  disposables.listen(rail, 'pointermove', (e) => {
    if (!start || start.id !== e.pointerId || e.pointerType !== 'mouse') return;
    const dx = e.clientX - start.x;
    if (!moved) {
      if (Math.abs(e.clientY - start.y) > Math.abs(dx) + 6) {
        start = null;
        return;
      }
      if (Math.abs(dx) < 6) return;
      try {
        rail.setPointerCapture(e.pointerId);
      } catch {
        // ignore
      }
      rail.classList.add('held');
      moved = true;
    }
    const wanted = start.left - dx;
    rail.scrollLeft = wanted;
    if (!isReducedMotion()) {
      const excess = wanted - rail.scrollLeft;
      rail.style.transform =
        Math.abs(excess) > 1
          ? `translateX(${(-Math.sign(excess) * Math.min(18, Math.sqrt(Math.abs(excess)) * 1.6)).toFixed(1)}px)`
          : '';
    }
    const now = performance.now();
    velocity = Math.max(-2.5, Math.min(2.5, (prevX - e.clientX) / Math.max(8, now - prevT)));
    prevX = e.clientX;
    prevT = now;
    e.preventDefault();
  });

  const releasePointer = (e) => {
    if (!start || start.id !== e.pointerId) return;
    start = null;
    try {
      if (rail.hasPointerCapture(e.pointerId)) rail.releasePointerCapture(e.pointerId);
    } catch {
      // ignore
    }
    rail.classList.remove('held');
    if (rail.style.transform) {
      const lastTransform = rail.style.transform;
      rail.style.transform = '';
      if (!isReducedMotion() && typeof rail.animate === 'function') {
        rail.animate([{ transform: lastTransform }, { transform: 'translateX(0)' }], {
          duration: 220,
          easing: 'cubic-bezier(0.2, 0.8, 0.25, 1)',
        });
      }
    }
    if (!moved) return;
    suppressNextClick = true;
    if (e.type === 'pointercancel' || isReducedMotion() || performance.now() - prevT > 120) return;

    let lastT = performance.now();
    const stepDrift = (t) => {
      const dt = Math.min(32, t - lastT);
      lastT = t;
      const before = rail.scrollLeft;
      rail.scrollLeft += velocity * dt;
      velocity *= Math.exp(-dt / 165);
      if (Math.abs(velocity) > 0.035 && rail.scrollLeft !== before) {
        rafId = requestAnimationFrame(stepDrift);
      }
    };
    rafId = requestAnimationFrame(stepDrift);
  };

  disposables.listen(rail, 'pointerup', releasePointer);
  disposables.listen(rail, 'pointercancel', releasePointer);
  disposables.listen(rail, 'pointerleave', () => {
    if (!moved) start = null;
  });

  disposables.listen(
    rail,
    'click',
    (e) => {
      if (suppressNextClick && e.detail !== 0) {
        suppressNextClick = false;
        e.stopImmediatePropagation();
        e.preventDefault();
      }
    },
    true
  );

  disposables.listen(
    rail,
    'wheel',
    (e) => {
      if (rail.scrollWidth <= rail.clientWidth + 2) return;
      const innerScroll = e.target?.closest?.('.branch-nodes');
      if (innerScroll && innerScroll.scrollHeight > innerScroll.clientHeight + 2 && Math.abs(e.deltaY) >= Math.abs(e.deltaX)) {
        return;
      }
      const delta = Math.abs(e.deltaY) > Math.abs(e.deltaX) ? e.deltaY : e.deltaX;
      if (!delta) return;
      const before = rail.scrollLeft;
      stopInertia();
      rail.scrollLeft += delta * (e.deltaMode === 1 ? 16 : 1);
      if (before !== rail.scrollLeft) e.preventDefault();
    },
    { passive: false }
  );

  disposables.add(stopInertia);
  return stopInertia;
}

/**
 * 挂载 Atlas 双流动光带纹理图层
 */
export function drawAtlasRibbonLayers(shadowRoot, doc, disposables) {
  const layers = shadowRoot?.querySelector('.layers');
  if (!layers || !doc) return () => {};
  if (layers.querySelector('.liquid-band')) return () => {};
  const band = doc.createElement('div');
  band.className = 'liquid-band';
  for (const key of ['T_TaskTreeMainModel02', 'T_TaskTreeMainModel01']) {
    const relPath = JOURNEY_ART_PATHS[key];
    if (!relPath) continue;
    const img = doc.createElement('img');
    img.alt = '';
    img.draggable = false;
    img.dataset.relPath = relPath;
    img.dataset.assetPath = relPath;
    img.src = resolveAssetUrl(relPath, 0);
    band.append(img);
  }
  layers.append(band);
  const cleanup = () => band.remove();
  disposables?.add?.(cleanup);
  return cleanup;
}

/**
 * 挂载 Atlas 区域非线性视差印章层
 */
export function mountAtlasParallaxSeals(rail, hostWin, isStaleFn, disposables) {
  if (!rail || !hostWin) return () => {};
  const doc = rail.ownerDocument;
  const layer = doc.createElement('div');
  layer.className = 'atlas-seals';
  layer.setAttribute('aria-hidden', 'true');
  rail.prepend(layer);

  const entries = [...rail.querySelectorAll('.territory')].map((card) => {
    const mark = doc.createElement('span');
    mark.className = 'atlas-seal';
    const sealRel = resolveRegionSealPath(card.dataset.key);
    applyReliableBgVar(mark, 'background-image', sealRel, isStaleFn);
    layer.append(mark);
    return { plate: card.querySelector('.territory-head') || card.querySelector('.plate'), mark, center: 0, limit: 0 };
  });

  const motion = hostWin.matchMedia ? hostWin.matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  let frame = 0;

  const move = () => {
    frame = 0;
    const camera = rail.scrollLeft;
    for (const e of entries) {
      const shift = motion.matches || !e.limit ? 0 : e.limit * Math.tanh(((camera - e.center) * 0.46) / e.limit);
      e.mark.style.transform = `translate3d(${shift.toFixed(2)}px,0,0)`;
    }
  };

  const schedule = () => {
    if (!frame && !isStaleFn?.()) frame = hostWin.requestAnimationFrame(move);
  };

  const measure = () => {
    const box = rail.getBoundingClientRect();
    if (!box.width) return;
    for (const e of entries) {
      if (!e.plate) continue;
      const art = e.plate.getBoundingClientRect();
      const x = art.left - box.left + rail.scrollLeft;
      e.center = Math.max(0, Math.min(rail.scrollWidth - rail.clientWidth, x + art.width / 2 - rail.clientWidth / 2));
      e.limit = art.width * 0.19;
      e.mark.style.left = `${x + art.width * 0.79}px`;
      e.mark.style.top = `${art.top - box.top - art.height * 0.32}px`;
      e.mark.style.width = `${art.width * 0.58}px`;
    }
    schedule();
  };

  const RO = hostWin.ResizeObserver;
  const obs = RO ? new RO(measure) : null;
  if (obs) {
    obs.observe(rail);
    entries.forEach((e) => e.plate && obs.observe(e.plate));
  }
  disposables.listen(rail, 'scroll', schedule, { passive: true });
  if (typeof motion.addEventListener === 'function') {
    disposables.listen(motion, 'change', schedule);
  }
  measure();

  const cleanup = () => {
    if (frame) hostWin.cancelAnimationFrame(frame);
    obs?.disconnect();
    layer.remove();
  };
  disposables.add(cleanup);
  return cleanup;
}

/**
 * 桌面端 Region 轨道可选分支贝塞尔曲线定位（移动端自动跳过保持纵向列表流）
 */
export function bindBranchForkLines(rail, hostWin, disposables) {
  if (!rail || !hostWin) return () => {};
  const fans = [...rail.querySelectorAll('.fan')];
  if (fans.length === 0) return () => {};

  const compactQuery = hostWin.matchMedia ? hostWin.matchMedia('(max-width: 760px), (max-height: 500px)') : null;
  let pendingRaf = 0;

  const redraw = () => {
    pendingRaf = 0;
    const isMobile = Boolean(compactQuery?.matches);
    for (const fan of fans) {
      const cards = [...fan.querySelectorAll('.fork')];
      const svg = fan.querySelector('svg');
      if (isMobile) {
        cards.forEach((c) => {
          c.style.top = '';
        });
        continue;
      }
      const f = fan.getBoundingClientRect();
      if (!f.width || !f.height || !svg) continue;
      svg.style.width = '100%';
      svg.setAttribute('viewBox', `0 0 ${f.width} ${f.height}`);
      const jy = f.height / 2;
      const jx = Math.max(6, Math.min(18, f.width * 0.055));
      const dot = svg.querySelector('circle');
      if (dot) {
        dot.setAttribute('cx', String(jx));
        dot.setAttribute('cy', String(jy));
        dot.setAttribute('r', '3');
      }
      for (const card of cards) {
        const h = card.offsetHeight / 2;
        const labelH = card.querySelector('.kind')?.offsetHeight || 0;
        const above = card.classList.contains('lane-upper');
        const order = Number(fan.dataset.order) || 0;
        const low = above ? h + labelH + 4 : jy + h + labelH + 10;
        const high = above ? jy - h - 10 : f.height - h - 4;
        const ideal = f.height * ([0.76, 0.23, 0.82, 0.18][order % 4]);
        card.style.top = `${Math.min(high, Math.max(low, ideal))}px`;
      }
      [...svg.querySelectorAll('path')].forEach((p, i) => {
        const pinEl = cards[i]?.querySelector('.pin');
        if (!pinEl) return;
        const rect = pinEl.getBoundingClientRect();
        const x = rect.left - f.left + rect.width / 2;
        const y = rect.top - f.top + rect.height / 2;
        p.setAttribute('d', `M ${jx} ${jy} C ${jx + 24} ${jy} ${x - 22} ${y} ${x} ${y}`);
      });
    }
  };

  const scheduleRedraw = () => {
    if (!pendingRaf) pendingRaf = hostWin.requestAnimationFrame(redraw);
  };

  redraw();
  scheduleRedraw();
  const RO = hostWin.ResizeObserver;
  const obs = RO ? new RO(scheduleRedraw) : null;
  if (obs) {
    obs.observe(rail);
    fans.forEach((f) => obs.observe(f));
  }
  const cleanup = () => {
    if (pendingRaf) hostWin.cancelAnimationFrame(pendingRaf);
    obs?.disconnect();
  };
  disposables.add(cleanup);
  return cleanup;
}
