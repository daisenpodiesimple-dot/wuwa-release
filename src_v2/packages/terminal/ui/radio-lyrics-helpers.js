/**
 * @file ui/radio-lyrics-helpers.js
 * @description 同步歌词 DOM 渲染、2 阶临界阻尼弹簧与 O(1) 邻域距离计算纯函数
 */

import { escHtml } from '../../../shared/utils/dom.js';

export const LYRIC_SPRING_OMEGA = 9.5;

/** 2 阶临界阻尼弹簧响应函数 */
export function dampedSpringStep(elapsedMs) {
  if (elapsedMs <= 0) return 0;
  const u = LYRIC_SPRING_OMEGA * (elapsedMs / 1000);
  const p = 1 - (1 + u) * Math.exp(-u);
  return p > 0.997 ? 1 : p;
}

/** 获取绑定到宿主窗口的 rAF 调度与取消函数 */
export function createRafHelpers(hw) {
  return {
    scheduleRaf: (cb) => (hw && typeof hw.requestAnimationFrame === 'function'
      ? hw.requestAnimationFrame(cb)
      : setTimeout(() => cb(Date.now()), 16)),
    cancelRaf: (id) => {
      if (id === null) return;
      if (hw && typeof hw.cancelAnimationFrame === 'function') hw.cancelAnimationFrame(id);
      else clearTimeout(id);
    },
  };
}

/** 构造歌词列表或空态 HTML */
export function buildLyricsListMarkup(lines, emptyTitle = '纯音乐 · 请静心聆听') {
  if (!Array.isArray(lines) || !lines.length) {
    return {
      isEmpty: true,
      html: `<div class="lyrics-empty"><div style="font-size:calc(15px * var(--fx-font-scale, 1));font-weight:600;color:#fff;">${escHtml(emptyTitle)}</div></div>`,
    };
  }
  const cdHtml = '<div class="lyric-countdown" aria-hidden="true"><span class="pulse"></span><span></span><span></span></div>';
  const bodyHtml = lines.map((ln, idx) => {
    const sub = ln.subText || ln.translation || '';
    const subHtml = sub ? `<span class="lyric-sub">${escHtml(sub)}</span>` : '';
    return `<div class="lyric-line${ln.isCredit ? ' credit' : ''}" data-index="${idx}" data-dist="far"><span class="lyric-line-inner"><span class="lyric-main">${escHtml(ln.text)}</span>${subHtml}</span></div>`;
  }).join('');
  return { isEmpty: false, html: cdHtml + bodyHtml };
}

/** O(1) 增量更新激活行及上下 3 行邻域 data-dist 属性 */
export function applyActiveLineDistances(lineEls, prevIdx, nextIdx, markedDistIndices, focusIdx = -1) {
  if (prevIdx >= 0 && lineEls[prevIdx]) lineEls[prevIdx].classList.remove('active');
  if (nextIdx >= 0 && lineEls[nextIdx]) lineEls[nextIdx].classList.add('active');

  const desired = new Map();
  if (nextIdx < 0) {
    const base = focusIdx >= 0 && focusIdx < lineEls.length ? focusIdx : 0;
    for (let i = base; i <= base + 2 && i < lineEls.length; i++) desired.set(i, String(i - base + 1));
  } else {
    if (nextIdx - 1 >= 0) desired.set(nextIdx - 1, '-1');
    desired.set(nextIdx, '0');
    for (let k = 1; k <= 3 && nextIdx + k < lineEls.length; k++) desired.set(nextIdx + k, String(k));
  }

  const pastAnchor = nextIdx >= 0 ? nextIdx : (focusIdx >= 0 ? focusIdx : -1);
  for (const idx of markedDistIndices) {
    if (desired.has(idx)) continue;
    const node = lineEls[idx];
    if (node) {
      const rest = pastAnchor >= 0 && idx < pastAnchor ? 'past' : 'far';
      if (node.dataset.dist !== rest) node.dataset.dist = rest;
    }
    markedDistIndices.delete(idx);
  }
  for (const [idx, dist] of desired.entries()) {
    const node = lineEls[idx];
    if (!node) continue;
    if (node.dataset.dist !== dist) node.dataset.dist = dist;
    markedDistIndices.add(idx);
  }
}

/** 计算间奏三点呼吸倒计时位掩码 */
export function computeCountdownMask(progress, dotCount) {
  const step = progress * dotCount;
  let mask = 0;
  for (let i = 0; i < dotCount; i++) {
    const lit = step >= i + 0.35;
    if (lit) mask |= 1 << (i * 2);
    else if (step >= i) mask |= 1 << (i * 2 + 1);
  }
  return mask;
}

/** 更新间奏倒计时 DOM 流式占位（插入目标句前并触发空间展开过渡）与三点呼吸亮起掩码 */
export function applyCountdownDom(countdownEl, countdownDots, scrollEl, targetLineEl, cd, state) {
  const moved = cd.targetIdx !== state.lastCdTarget && scrollEl && countdownEl.nextElementSibling !== targetLineEl;
  if (moved) {
    if (state.lastCdActive) { countdownEl.classList.remove('active'); state.lastCdActive = false; }
    scrollEl.insertBefore(countdownEl, targetLineEl);
  }
  if (!state.lastCdActive) {
    void countdownEl.offsetHeight;
    state.lastCdActive = true;
    countdownEl.classList.add('active');
  }
  state.lastCdTarget = cd.targetIdx;

  const mask = computeCountdownMask(cd.progress, countdownDots.length);
  if (mask === state.lastCdMask) return;
  state.lastCdMask = mask;
  for (let i = 0; i < countdownDots.length; i++) {
    countdownDots[i].classList.toggle('lit', Boolean(mask & (1 << (i * 2))));
    countdownDots[i].classList.toggle('pulse', Boolean(mask & (1 << (i * 2 + 1))));
  }
}

/** 绑定歌词舞台尺寸变化监听器并注册清理函数（面板 morph 期间暂缓，结束时补同步一次） */
export function bindLyricsResizeObserver(hw, stageEl, store, onResize) {
  const ResizeObs = hw?.ResizeObserver || globalThis.ResizeObserver;
  if (!ResizeObs || !stageEl || !store) return;
  let [pendingMorph, morphPanel] = [false, null];
  const onMorphEnd = () => {
    if (!pendingMorph) return;
    pendingMorph = false;
    onResize();
  };
  const resolvePanel = () => {
    if (!morphPanel) {
      morphPanel = stageEl.closest?.('#fx-main-panel') || null;
      if (morphPanel) store.listen(morphPanel, 'fx:panel-morph-end', onMorphEnd);
    }
    return morphPanel;
  };
  resolvePanel();
  const ro = new ResizeObs((...args) => {
    const panel = resolvePanel();
    if (panel?.classList?.contains?.('fx-panel-morphing') || panel?.dataset?.fxMorphing === '1') {
      pendingMorph = true;
      return;
    }
    pendingMorph = false;
    onResize(...args);
  });
  ro.observe(stageEl);
  store.add(() => ro.disconnect());
}

/** 绑定 PC 鼠标左键按住拖滚歌词（带惯性滑行与防误触点击） */
export function bindLyricsMouseDrag({ hw, stageEl, scrollEl, store, dragThresholdPx = 8, setScrollTopSilent, onDragStart, onDirection, onDragEnd }) {
  if (!stageEl || !scrollEl || !store) return { stopMomentum: () => {} };
  const { scheduleRaf, cancelRaf } = createRafHelpers(hw);
  const winTarget = hw && typeof hw.addEventListener === 'function' ? hw : stageEl;
  let [drag, momRafId] = [null, null];

  const stopMomentum = () => {
    if (momRafId !== null) { cancelRaf(momRafId); momRafId = null; }
  };

  const startMomentum = (initialVel) => {
    stopMomentum();
    let v = Math.max(-3.2, Math.min(3.2, initialVel));
    let lastTs = null;
    const step = (now) => {
      momRafId = null;
      const ts = Number.isFinite(now) ? now : Date.now();
      const dt = lastTs === null ? 16 : Math.max(4, Math.min(40, ts - lastTs));
      lastTs = ts;
      const maxTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
      const next = Math.max(0, Math.min(maxTop, scrollEl.scrollTop - v * dt));
      setScrollTopSilent(next);
      v *= Math.pow(0.92, dt / 16);
      if (Math.abs(v) < 0.04 || (next <= 0 && v > 0) || (next >= maxTop && v < 0)) return;
      momRafId = scheduleRaf(step);
    };
    momRafId = scheduleRaf(step);
  };

  const finishDrag = (e, canceled = false) => {
    if (!drag) return;
    const cur = drag;
    drag = null;
    scrollEl.classList.remove('is-dragging');
    try { stageEl.releasePointerCapture?.(cur.id); } catch { /* ignore */ }
    if (cur.active) {
      const now = performance.now();
      const vel = !canceled && now - cur.lastTs <= 80 ? cur.velY : 0;
      onDragEnd?.(true);
      if (Math.abs(vel) > 0.14) startMomentum(vel);
    } else {
      onDragEnd?.(false);
    }
  };

  store.listen(stageEl, 'pointerdown', (e) => {
    if (e.pointerType !== 'mouse' || e.button !== 0) return;
    stopMomentum();
    drag = {
      id: e.pointerId, startX: e.clientX, startY: e.clientY, lastY: e.clientY, lastTs: performance.now(),
      startTop: scrollEl.scrollTop, active: false, velY: 0, dirAccum: 0,
    };
  });

  const onMove = (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    const dyTotal = e.clientY - drag.startY;
    const dxTotal = e.clientX - drag.startX;
    if (!drag.active) {
      if (Math.abs(dyTotal) <= dragThresholdPx || Math.abs(dyTotal) < Math.abs(dxTotal) * 0.8) return;
      drag.active = true;
      scrollEl.classList.add('is-dragging');
      try { stageEl.setPointerCapture?.(e.pointerId); } catch { /* ignore */ }
      onDragStart?.();
    }
    e.preventDefault?.();
    const now = performance.now();
    const stepY = e.clientY - drag.lastY;
    const dt = now - drag.lastTs;
    if (dt >= 4 || Math.abs(stepY) > 0.5) {
      const instV = stepY / Math.max(8, dt);
      drag.velY = (dt > 50 || instV * drag.velY < 0) ? instV : (drag.velY * 0.45 + instV * 0.55);
      drag.lastY = e.clientY;
      drag.lastTs = now;
    }
    if (stepY !== 0) {
      if (drag.dirAccum * stepY < 0) drag.dirAccum = 0;
      drag.dirAccum += stepY;
    }
    const maxTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
    setScrollTopSilent(Math.max(0, Math.min(maxTop, drag.startTop - dyTotal)));
    if (Math.abs(drag.dirAccum) >= dragThresholdPx) {
      onDirection?.(drag.dirAccum > 0 ? 'up' : 'down');
    }
  };

  const onUp = (e) => { if (drag && e.pointerId === drag.id) finishDrag(e, e.type === 'pointercancel'); };
  [['pointermove', onMove], ['pointerup', onUp], ['pointercancel', onUp]].forEach(([ev, fn]) => {
    store.listen(stageEl, ev, fn);
    if (winTarget && winTarget !== stageEl) store.listen(winTarget, ev, fn);
  });
  store.listen(stageEl, 'lostpointercapture', (e) => { if (drag && e.pointerId === drag.id) finishDrag(e, true); });
  if (hw && typeof hw.addEventListener === 'function') store.listen(hw, 'blur', () => finishDrag(null, true));
  store.add(() => { stopMomentum(); scrollEl.classList.remove('is-dragging'); });
  return { stopMomentum };
}
