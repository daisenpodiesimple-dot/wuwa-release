/**
 * @file kit/conditional-fold.js
 * @description 设置项显隐与折叠面板共享的轻量收放动画，仅在状态实际变化时播放。
 */

const records = new WeakMap();

const COLLAPSED_FRAME = {
  height: '0px',
  paddingTop: '0px',
  paddingBottom: '0px',
  borderTopWidth: '0px',
  borderBottomWidth: '0px',
  marginTop: '0px',
  marginBottom: '0px',
  boxSizing: 'border-box',
  overflow: 'hidden',
  opacity: 0,
};

function syncCondHiddenClass(el, hidden) {
  const cl = el?.classList;
  if (!cl) return;
  if (typeof cl.toggle === 'function') cl.toggle('is-cond-hidden', hidden);
  else if (hidden) cl.add?.('is-cond-hidden');
  else cl.remove?.('is-cond-hidden');
}

function finish(el, record, open) {
  if (record.usesHidden) {
    el.hidden = !open;
    el.style.display = record.baseDisplay;
  } else el.style.display = open ? record.baseDisplay : 'none';
  syncCondHiddenClass(el, !open);
}

function readBox(el) {
  const style = el.ownerDocument?.defaultView?.getComputedStyle?.(el);
  return {
    paddingTop: style?.paddingTop || '0px',
    paddingBottom: style?.paddingBottom || '0px',
    borderTopWidth: style?.borderTopWidth || '0px',
    borderBottomWidth: style?.borderBottomWidth || '0px',
    marginTop: style?.marginTop || '0px',
    marginBottom: style?.marginBottom || '0px',
    opacity: style?.opacity || '1',
  };
}

function isMorphing(el) {
  const panel = el.closest?.('#fx-main-panel');
  return Boolean(panel?.dataset?.fxMorphing === '1' || panel?.classList?.contains?.('fx-panel-morphing'));
}

function isReducedMotion(el) {
  const win = el.ownerDocument?.defaultView;
  return Boolean(win?.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

/**
 * @param {Element} el
 * @param {boolean} show
 * @param {{ hidden?: boolean, display?: string, immediate?: boolean, onAfterHide?: () => void }} [options]
 */
export function setConditionalVisible(el, show, { hidden = false, display, immediate = false, onAfterHide } = {}) {
  if (!el?.style) return;
  const open = Boolean(show);
  const afterHide = typeof onAfterHide === 'function' ? onAfterHide : null;
  let record = records.get(el);
  if (!record) {
    record = {
      open,
      anim: null,
      usesHidden: hidden,
      baseDisplay: display ?? (el.style.display === 'none' ? '' : el.style.display),
      onAfterHide: null,
    };
    records.set(el, record);
    finish(el, record, open);
    if (!open) afterHide?.();
    return;
  }
  const snap = Boolean(immediate || isMorphing(el));
  if (record.open === open) {
    if (snap && record.anim) {
      const cb = !open ? (afterHide || record.onAfterHide) : null;
      record.anim.cancel?.();
      record.anim = null;
      record.onAfterHide = null;
      finish(el, record, open);
      cb?.();
    } else if (!open) {
      if (record.anim && afterHide) record.onAfterHide = afterHide;
      else if (!record.anim) {
        syncCondHiddenClass(el, true);
        afterHide?.();
      }
    } else {
      record.onAfterHide = null;
      syncCondHiddenClass(el, false);
    }
    return;
  }
  if (snap) {
    record.anim?.cancel?.();
    record.anim = null;
    record.onAfterHide = null;
    record.open = open;
    finish(el, record, open);
    if (!open) afterHide?.();
    return;
  }

  const wasOpen = record.open;
  const wasAnimating = Boolean(record.anim);
  const fromHeight = el.getBoundingClientRect?.().height || 0;
  const fromBox = readBox(el);
  record.anim?.cancel?.();
  record.anim = null;
  record.onAfterHide = null;
  record.open = open;

  const canAnimate = !isReducedMotion(el) && typeof el.animate === 'function';
  if (record.usesHidden) el.hidden = false;
  el.style.display = record.baseDisplay;
  if (open) syncCondHiddenClass(el, false);

  const toHeight = open ? el.getBoundingClientRect?.().height || 0 : 0;
  const startHeight = wasOpen || wasAnimating ? fromHeight : open ? 0 : fromHeight;
  if (!canAnimate || (open && toHeight <= 0) || (!open && fromHeight <= 0)) {
    finish(el, record, open);
    if (!open) afterHide?.();
    return;
  }

  record.onAfterHide = !open ? afterHide : null;
  const fullBox = readBox(el);
  const startFrame = {
    ...(startHeight > 0 ? fromBox : COLLAPSED_FRAME),
    height: `${Math.max(0, startHeight)}px`,
    boxSizing: 'border-box',
    overflow: 'hidden',
    opacity: wasAnimating ? fromBox.opacity : open ? 0 : 1,
  };
  const endFrame = open
    ? { ...fullBox, height: `${toHeight}px`, boxSizing: 'border-box', overflow: 'hidden', opacity: 1 }
    : COLLAPSED_FRAME;
  const anim = el.animate(
    [startFrame, endFrame],
    { duration: open ? 190 : 160, easing: open ? 'cubic-bezier(0.22, 1, 0.36, 1)' : 'ease-out', fill: 'forwards' },
  );
  record.anim = anim;
  anim.finished.then(() => {
    if (record.anim !== anim) return;
    record.anim = null;
    const cb = record.onAfterHide;
    record.onAfterHide = null;
    if (!open) {
      finish(el, record, false);
      cb?.();
    }
    anim.cancel?.();
  }).catch(() => {
    if (record.anim === anim) {
      record.anim = null;
      const cb = record.onAfterHide;
      record.onAfterHide = null;
      finish(el, record, open);
      if (!open) cb?.();
    }
  });
}

/**
 * 为原生 <details> 绑定平滑展开/收起 WAAPI 动画与 .is-expanded 状态同步。
 * 支持快速连点中途反向无缝衔接、prefers-reduced-motion 与面板 morph 瞬切兜底，以及无 WAAPI 环境原生退化。
 * @param {HTMLDetailsElement} detailsEl
 * @param {Element} bodyEl
 * @param {{ listen: Function, add?: Function }} store
 * @param {{ onBeforeOpen?: () => void }} [opts]
 */
export function bindSmoothDetails(detailsEl, bodyEl, store, opts = {}) {
  if (!detailsEl || !bodyEl || !store) return;
  const summary = detailsEl.querySelector?.(':scope > summary') || detailsEl.querySelector?.('summary');
  const onBeforeOpen = typeof opts.onBeforeOpen === 'function' ? opts.onBeforeOpen : null;
  let anim = null;
  let state = detailsEl.open ? 'open' : 'closed';

  const syncClasses = (expanded, collapsing = false) => {
    detailsEl.classList?.toggle?.('is-expanded', Boolean(expanded));
    detailsEl.classList?.toggle?.('is-collapsing', Boolean(collapsing));
  };
  const cancelAnim = () => {
    if (!anim) return;
    const prev = anim;
    anim = null;
    prev.cancel?.();
  };
  const shouldSnap = () => isReducedMotion(detailsEl) || isMorphing(detailsEl) || typeof bodyEl.animate !== 'function';

  syncClasses(Boolean(detailsEl.open), false);
  store.add?.(cancelAnim);

  store.listen(detailsEl, 'toggle', () => {
    const isOpen = Boolean(detailsEl.open);
    if (anim && isOpen && (state === 'opening' || state === 'closing')) return;
    cancelAnim();
    state = isOpen ? 'open' : 'closed';
    syncClasses(isOpen, false);
  });

  if (!summary) return;

  store.listen(summary, 'click', (e) => {
    if (e.defaultPrevented) return;
    if (shouldSnap()) {
      if (anim) {
        e.preventDefault();
        cancelAnim();
        const willOpen = state === 'closing';
        detailsEl.open = willOpen;
        state = willOpen ? 'open' : 'closed';
        syncClasses(willOpen, false);
        if (willOpen) onBeforeOpen?.();
      } else if (!detailsEl.open) {
        onBeforeOpen?.();
      }
      return;
    }

    e.preventDefault();
    const wantOpen = state === 'closed' || state === 'closing';
    if (wantOpen) {
      const wasClosing = state === 'closing' && Boolean(anim);
      const curH = wasClosing ? (bodyEl.getBoundingClientRect?.().height || 0) : 0;
      const curBox = wasClosing ? readBox(bodyEl) : null;
      cancelAnim();

      state = 'opening';
      if (!detailsEl.open) detailsEl.open = true;
      onBeforeOpen?.();
      syncClasses(true, false);

      const targetH = bodyEl.getBoundingClientRect?.().height || 0;
      if (targetH <= 0) {
        state = 'open';
        return;
      }
      const fullBox = readBox(bodyEl);
      const startFrame = wasClosing && curH > 0
        ? { ...curBox, height: `${curH}px`, boxSizing: 'border-box', overflow: 'hidden', opacity: curBox.opacity }
        : COLLAPSED_FRAME;
      const endFrame = { ...fullBox, height: `${targetH}px`, boxSizing: 'border-box', overflow: 'hidden', opacity: 1 };
      const current = bodyEl.animate([startFrame, endFrame], {
        duration: 230,
        easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
        fill: 'forwards',
      });
      anim = current;
      current.finished.then(() => {
        if (anim !== current) return;
        anim = null;
        state = 'open';
        current.cancel?.();
      }).catch(() => {
        if (anim === current) {
          anim = null;
          state = detailsEl.open ? 'open' : 'closed';
        }
      });
      return;
    }

    const wasOpening = state === 'opening' && Boolean(anim);
    const curH = bodyEl.getBoundingClientRect?.().height || 0;
    const curBox = readBox(bodyEl);
    cancelAnim();

    state = 'closing';
    syncClasses(false, true);

    if (curH <= 0) {
      detailsEl.open = false;
      state = 'closed';
      syncClasses(false, false);
      return;
    }
    const startFrame = {
      ...curBox,
      height: `${curH}px`,
      boxSizing: 'border-box',
      overflow: 'hidden',
      opacity: wasOpening ? curBox.opacity : 1,
    };
    const current = bodyEl.animate([startFrame, COLLAPSED_FRAME], {
      duration: 190,
      easing: 'cubic-bezier(0.32, 0.72, 0, 1)',
      fill: 'forwards',
    });
    anim = current;
    current.finished.then(() => {
      if (anim !== current) return;
      anim = null;
      detailsEl.open = false;
      state = 'closed';
      syncClasses(false, false);
      current.cancel?.();
    }).catch(() => {
      if (anim === current) {
        anim = null;
        detailsEl.open = false;
        state = 'closed';
        syncClasses(false, false);
      }
    });
  });
}
