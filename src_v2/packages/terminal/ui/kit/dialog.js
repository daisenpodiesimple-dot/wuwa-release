/**
 * @file kit/dialog.js
 * @description 终端统一主题浮层原语：Confirm/Prompt 弹窗、通用 Modal、Bottom Sheet 与图片灯箱
 */

import { escHtml, DisposableStore, asElement } from '../../../../shared/utils/dom.js';
import { getHostDoc } from '../../core/host-env.js';
import { getDefaultOverlayStack, ownsTerminalKey } from './overlay-stack.js';

export const CLOSE_X_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>';

let dialogUid = 0;
const VALID_DLG_SIZES = new Set(['sm', 'md', 'lg']);

const resolveDoc = (d) => d || getHostDoc() || (typeof document !== 'undefined' ? document : null);
const resolveContainer = (c, doc) => asElement(c) || doc?.getElementById?.('fx-main-panel') || doc?.body || doc?.documentElement || null;
const resolveStack = (s) => s || getDefaultOverlayStack();
const linkStore = (parent, child) => { if (parent?.add) parent.add(() => child.dispose()); };
const isTargetArg = (arg) => typeof arg === 'string' || Boolean(asElement(arg) || asElement(arg?.[0]));
const resolveTargetEl = (t, doc) => (typeof t === 'string' ? doc?.querySelector?.(t) || null : asElement(t) || asElement(t?.[0]));

function applyDialogMeta(el, opts = {}) {
  if (!el) return;
  if (opts.size && VALID_DLG_SIZES.has(opts.size)) el.setAttribute?.('data-dlg-size', opts.size);
  else if ('size' in opts) el.removeAttribute?.('data-dlg-size');
  if (opts.extraClass && el.classList) {
    for (const cls of String(opts.extraClass).split(/\s+/).filter(Boolean)) el.classList.add(cls);
  }
}

const DRAG_CLICK_SLOP = 8;

function hasWindowSelection(el) {
  try {
    const doc = el?.ownerDocument || getHostDoc();
    const sel = doc?.defaultView?.getSelection?.() || doc?.getSelection?.();
    return Boolean(sel && String(sel.toString?.() || '').trim());
  } catch { return false; }
}

/** 遮罩点击同源守卫：拦截从内容区拖选文字松手到遮罩上触发的误关闭/误返回，同时兼容无 pointerdown 的直接 click */
export function attachBackdropClickGuard(maskEl, { store = null, listenTarget = null } = {}) {
  let downInside = false;
  let downPos = null;
  const pressTarget = listenTarget || maskEl;
  const onPressDown = (ev) => {
    downInside = ev.target !== maskEl;
    downPos = Number.isFinite(ev.clientX) && Number.isFinite(ev.clientY) ? { x: ev.clientX, y: ev.clientY } : null;
  };
  const onCaptureClick = (ev) => { if (ev.target !== maskEl) { downInside = false; downPos = null; } };
  if (pressTarget) {
    if (store?.listen) {
      store.listen(pressTarget, 'pointerdown', onPressDown, true);
      store.listen(pressTarget, 'mousedown', onPressDown, true);
      store.listen(pressTarget, 'click', onCaptureClick, true);
    } else if (typeof pressTarget.addEventListener === 'function') {
      pressTarget.addEventListener('pointerdown', onPressDown, true);
      pressTarget.addEventListener('mousedown', onPressDown, true);
      pressTarget.addEventListener('click', onCaptureClick, true);
    }
  }
  return {
    consume(ev) {
      const wasInside = downInside;
      const startPos = downPos;
      downInside = false;
      downPos = null;
      if (wasInside) return false;
      if (startPos) {
        if (Number.isFinite(ev?.clientX) && Number.isFinite(ev?.clientY) && Math.hypot(ev.clientX - startPos.x, ev.clientY - startPos.y) > DRAG_CLICK_SLOP) return false;
        return true;
      }
      return !hasWindowSelection(maskEl);
    },
    dispose() {
      downInside = false;
      downPos = null;
      if (!store && pressTarget?.removeEventListener) {
        pressTarget.removeEventListener('pointerdown', onPressDown, true);
        pressTarget.removeEventListener('mousedown', onPressDown, true);
        pressTarget.removeEventListener('click', onCaptureClick, true);
      }
    },
  };
}

function bindMaskClose(store, maskEl, stack, id, closeOnBackdrop, closeSel) {
  const guard = attachBackdropClickGuard(maskEl, { store });
  store.listen(maskEl, 'click', (e) => {
    const t = asElement(e.target);
    if (closeSel && t?.closest?.(closeSel)) {
      e.stopPropagation();
      stack.close(id, { reason: 'close-btn' });
    } else if (e.target === maskEl) {
      e.stopPropagation();
      if (closeOnBackdrop !== false && guard.consume(e)) stack.close(id, { reason: 'backdrop' });
    }
  });
}

function mountDynamicNode(doc, container, { id, theme, className = 'fx-modal', role = 'dialog', flexModal = true, size, html }) {
  doc.getElementById?.(id)?.remove?.();
  const el = doc.createElement('div');
  el.id = id; el.className = className;
  el.setAttribute('data-fx-dynamic', '1');
  el.setAttribute('data-theme', theme || container.getAttribute?.('data-theme') || 'light');
  el.setAttribute('role', role); el.setAttribute('aria-modal', 'true');
  if (size && VALID_DLG_SIZES.has(size)) el.setAttribute('data-dlg-size', size);
  el.innerHTML = html;
  container.appendChild(el);
  if (flexModal && el.style) el.style.display = 'flex';
  return el;
}

function pushExistingTarget(target, opts, defaultKind) {
  const el = resolveTargetEl(target, resolveDoc(opts.doc));
  if (!el) return null;
  applyDialogMeta(el, opts);
  const store = new DisposableStore();
  linkStore(opts.disposables, store);
  if (defaultKind === 'modal' && el.classList?.contains('fx-modal') && el.style) el.style.display = 'flex';
  const isNested = defaultKind === 'sheet' && Boolean(opts.nested || el.classList?.contains('is-nested') || el.classList?.contains('is-sheet-nested'));
  const stack = resolveStack(opts.stack);
  const id = String(opts.id || el.id || `fx-dialog-${++dialogUid}`);
  bindMaskClose(
    store, el, stack, id, opts.closeOnBackdrop,
    defaultKind === 'sheet' ? '[data-dialog-close], [data-close-fx-sheet]' : '[data-dialog-close], [data-close-fx-modal]'
  );
  const handle = stack.push({
    id, el, kind: defaultKind,
    layer: opts.layer || (defaultKind === 'sheet' ? (isNested ? 'sheet-nested' : 'sheet') : 'modal'),
    zIndex: opts.zIndex, dismissible: opts.dismissible !== false, closeOnBackdrop: opts.closeOnBackdrop !== false,
    removeOnClose: Boolean(opts.removeOnClose || el.dataset?.fxDynamic === '1'),
    disposables: store, onClose: opts.onClose, onDismiss: opts.onDismiss,
  });
  if (defaultKind === 'sheet' && opts.initialFocus) {
    focusOnSheetEntry(el, opts.initialFocus, stack, store);
  }
  return handle;
}

// 等待本次入场，退场与重开会销毁本次 store。尊重用户先选中的输入框。
async function focusOnSheetEntry(el, selector, stack, store) {
  const doc = el.ownerDocument;
  const previous = doc.activeElement;
  const card = el.querySelector('.fx-sheet-card');
  const slide = card?.getAnimations?.().find((a) => a.transitionProperty === 'transform');
  if (slide) {
    try { await slide.finished; } catch { return; }
  }
  if (store._disposed || !el.isConnected || !el.classList.contains('is-open') || stack.getTop()?.el !== el) return;
  if (doc.activeElement !== previous || el.contains(doc.activeElement)) return;
  const input = el.querySelector(selector);
  if (!input) return;
  // 矮屏重开时正文可能仍停在底部，只在抽屉内部把输入框移回可见区域。
  const pane = input.closest('.fx-sheet-card > *');
  if (pane && pane.scrollHeight > pane.clientHeight) {
    const box = pane.getBoundingClientRect();
    const field = input.getBoundingClientRect();
    if (field.top < box.top) pane.scrollTop += field.top - box.top;
    else if (field.bottom > box.bottom) pane.scrollTop += field.bottom - box.bottom;
  }
  input.focus({ preventScroll: true });
}

/** 打开或动态创建统一模态弹窗 */
export function openModal(targetOrOpts, extraOpts = {}) {
  if (isTargetArg(targetOrOpts)) return pushExistingTarget(targetOrOpts, extraOpts, 'modal');
  const opts = targetOrOpts || {};
  const doc = resolveDoc(opts.doc);
  const container = resolveContainer(opts.container, doc);
  if (!doc || !container) return null;
  const [stack, id] = [resolveStack(opts.stack), String(opts.id || `fx-dialog-${++dialogUid}`)];
  const maxWStyle = opts.maxWidth ? ` style="max-width:${escHtml(opts.maxWidth)};"` : '';
  const closeBtn = opts.showClose === false ? '' : `<button type="button" class="fx-prof-close" data-dialog-close="1" title="关闭" aria-label="关闭">${CLOSE_X_SVG}</button>`;
  const headHtml = opts.title ? `<div class="fx-set-head"><span class="rule"></span><div class="ttl"><h3>${escHtml(opts.title)}</h3></div><span class="rule"></span></div>` : '';
  const footHtml = opts.footerHtml ? `<div class="fx-modal-footer fx-set-foot" style="justify-content:flex-end;">${opts.footerHtml}</div>` : '';
  const modalEl = mountDynamicNode(doc, container, {
    id, theme: opts.theme, role: opts.role || 'dialog', size: opts.size,
    className: `fx-modal fx-set-scope${opts.extraClass ? ` ${opts.extraClass}` : ''}`,
    html: `<div class="fx-modal-content fx-set-shell"${maxWStyle}>${closeBtn}${headHtml}<div class="fx-modal-body fx-set-body">${opts.bodyHtml || ''}</div>${footHtml}</div>`,
  });
  if (opts.bodyEl) modalEl.querySelector('.fx-modal-body')?.appendChild(opts.bodyEl);
  const store = new DisposableStore();
  linkStore(opts.disposables, store);
  bindMaskClose(store, modalEl, stack, id, opts.closeOnBackdrop, '[data-dialog-close], [data-close-fx-modal]');
  return stack.push({
    id, el: modalEl, kind: 'modal', layer: opts.layer || 'modal', zIndex: opts.zIndex,
    dismissible: opts.dismissible !== false, closeOnBackdrop: opts.closeOnBackdrop !== false,
    removeOnClose: true, disposables: store, onClose: opts.onClose, onDismiss: opts.onDismiss,
  });
}

export function closeModal(targetOrId, opts = {}) {
  const stack = resolveStack(opts.stack);
  if (stack.close(targetOrId, opts)) return true;
  const el = resolveTargetEl(targetOrId, resolveDoc(opts.doc));
  if (!el) return false;
  if (stack.close(el, opts)) return true;
  el.classList?.remove?.('is-open');
  try { opts.onClose?.(); } catch { /* ignore */ }
  if (opts.remove || el.dataset?.fxDynamic === '1') el.remove?.();
  return true;
}

/** 打开或动态创建统一底部抽屉 Sheet */
export function openSheet(targetOrOpts, extraOpts = {}) {
  if (isTargetArg(targetOrOpts)) return pushExistingTarget(targetOrOpts, extraOpts, 'sheet');
  const opts = targetOrOpts || {};
  const doc = resolveDoc(opts.doc);
  const container = resolveContainer(opts.container, doc);
  if (!doc || !container) return null;
  const [stack, id] = [resolveStack(opts.stack), String(opts.id || `fx-sheet-${++dialogUid}`)];
  const actions = Array.isArray(opts.actions) ? opts.actions : [];
  const hdrHtml = opts.title ? `<div class="fx-sheet-hdr"><span>${escHtml(opts.title)}</span><button type="button" class="fx-prof-close" data-dialog-close="1" aria-label="关闭">${CLOSE_X_SVG}</button></div>` : '';
  const bodyHtml = opts.bodyHtml ? `<div class="fx-sheet-body">${opts.bodyHtml}</div>` : '';
  const actHtml = actions.length
    ? actions.map((a, idx) => `<button type="button" class="fx-sheet-btn${a.danger ? ' is-danger' : ''}" data-sheet-act-idx="${idx}"${a.disabled ? ' disabled' : ''}>${escHtml(a.label || '')}</button>`).join('') +
      (opts.showCancel === false ? '' : '<div class="fx-sheet-gap"></div><button type="button" class="fx-sheet-btn is-cancel" data-dialog-close="1">取消</button>')
    : '';
  const maskEl = mountDynamicNode(doc, container, {
    id, theme: opts.theme, flexModal: false, size: opts.size,
    className: `fx-sheet-mask${opts.nested ? ' is-nested' : ''}${opts.extraClass ? ` ${opts.extraClass}` : ''}`,
    html: `<div class="fx-sheet-card">${hdrHtml}${bodyHtml}${actHtml}</div>`,
  });
  const store = new DisposableStore();
  linkStore(opts.disposables, store);
  store.listen(maskEl, 'click', (e) => {
    const actBtn = asElement(e.target)?.closest?.('[data-sheet-act-idx]');
    if (!actBtn) return;
    e.stopPropagation();
    const act = actions[Number(actBtn.getAttribute('data-sheet-act-idx'))];
    if (act && !act.disabled) {
      if (act.closeOnClick !== false) stack.close(id, { reason: 'action' });
      act.onClick?.(act.value, act);
    }
  });
  bindMaskClose(store, maskEl, stack, id, opts.closeOnBackdrop, '[data-dialog-close], [data-close-fx-sheet]');
  return stack.push({
    id, el: maskEl, kind: 'sheet', layer: opts.layer || (opts.nested ? 'sheet-nested' : 'sheet'),
    zIndex: opts.zIndex, dismissible: opts.dismissible !== false, removeOnClose: true,
    disposables: store, onClose: opts.onClose, onDismiss: opts.onDismiss,
  });
}

export const closeSheet = (targetOrId, opts = {}) => closeModal(targetOrId, opts);

function runPromiseDialog(stack, id, modalEl, opts, cancelValue, bindHandlers) {
  return new Promise((resolve) => {
    let settled = false;
    const store = new DisposableStore();
    linkStore(opts.disposables, store);
    const finish = (val) => { if (!settled) { settled = true; resolve(val); stack.close(id, { reason: val === cancelValue ? 'cancel' : 'confirm' }); } };
    bindMaskClose(store, modalEl, stack, id, opts.closeOnBackdrop, '');
    bindHandlers({ store, finish });
    stack.push({
      id, el: modalEl, kind: 'modal', layer: opts.layer || 'modal',
      dismissible: opts.dismissible !== false, removeOnClose: true, disposables: store,
      onClose: () => { if (!settled) { settled = true; resolve(cancelValue); } },
    });
  });
}

/** 面板内主题确认弹窗（Promise<boolean>） */
export function confirmDialog(optsOrMsg, maybeOpts = {}) {
  const opts = typeof optsOrMsg === 'string' ? { ...maybeOpts, message: optsOrMsg } : (optsOrMsg || {});
  const doc = resolveDoc(opts.doc);
  const container = resolveContainer(opts.container, doc);
  if (!doc || !container) return Promise.resolve(false);
  const [stack, id, title, danger] = [resolveStack(opts.stack), String(opts.id || `fx-confirm-${++dialogUid}`), opts.title !== undefined ? opts.title : '确认', Boolean(opts.danger)];
  const modalEl = mountDynamicNode(doc, container, {
    id, theme: opts.theme, role: 'alertdialog', size: opts.size,
    className: `fx-modal${opts.extraClass ? ` ${opts.extraClass}` : ''}`,
    html: `<div class="fx-modal-content fx-dialog-confirm">${title ? `<div class="fx-dialog-head">${escHtml(title)}</div>` : ''}${opts.message ? `<div class="fx-dialog-msg">${escHtml(opts.message)}</div>` : ''}<div class="fx-dialog-actions"><button type="button" class="fx-dialog-btn" data-action="cancel">${escHtml(opts.cancelText || '取消')}</button><button type="button" class="fx-dialog-btn ${danger ? 'is-danger' : 'is-primary'}" data-action="confirm">${escHtml(opts.confirmText || '确定')}</button></div></div>`,
  });
  const promise = runPromiseDialog(stack, id, modalEl, opts, false, ({ store, finish }) => {
    store.delegateActions(modalEl, 'click', { confirm: (e) => { e.stopPropagation(); finish(true); }, cancel: (e) => { e.stopPropagation(); finish(false); } });
    store.listen(modalEl, 'keydown', (e) => { if (e.key === 'Enter' && asElement(e.target)?.getAttribute?.('data-action') !== 'cancel') { e.preventDefault(); finish(true); } });
  });
  try { modalEl.querySelector(danger ? '[data-action="cancel"]' : '[data-action="confirm"]')?.focus?.(); } catch { /* ignore */ }
  return promise;
}

/** 面板内主题输入弹窗（Promise<string | null>） */
export function promptDialog(optsOrMsg, maybeOpts = {}) {
  const opts = typeof optsOrMsg === 'string' ? { ...maybeOpts, message: optsOrMsg } : (optsOrMsg || {});
  const doc = resolveDoc(opts.doc);
  const container = resolveContainer(opts.container, doc);
  if (!doc || !container) return Promise.resolve(null);
  const [stack, id, title] = [resolveStack(opts.stack), String(opts.id || `fx-prompt-${++dialogUid}`), opts.title !== undefined ? opts.title : '请输入'];
  const maxAttr = Number(opts.maxLength) > 0 ? ` maxlength="${Number(opts.maxLength)}"` : '';
  const inputHtml = opts.multiline
    ? `<textarea class="fx-dialog-input" rows="${Number(opts.rows) || 3}" placeholder="${escHtml(opts.placeholder || '')}"${maxAttr}>${escHtml(opts.defaultValue || '')}</textarea>`
    : `<input type="text" class="fx-dialog-input" value="${escHtml(opts.defaultValue || '')}" placeholder="${escHtml(opts.placeholder || '')}"${maxAttr}>`;
  const modalEl = mountDynamicNode(doc, container, {
    id, theme: opts.theme, size: opts.size,
    className: `fx-modal${opts.extraClass ? ` ${opts.extraClass}` : ''}`,
    html: `<div class="fx-modal-content fx-dialog-prompt">${title ? `<div class="fx-dialog-head">${escHtml(title)}</div>` : ''}${opts.message ? `<div class="fx-dialog-msg">${escHtml(opts.message)}</div>` : ''}${inputHtml}<div class="fx-danger-note" data-role="error" style="display:none;font-size:12px;"></div><div class="fx-dialog-actions"><button type="button" class="fx-dialog-btn" data-action="cancel">${escHtml(opts.cancelText || '取消')}</button><button type="button" class="fx-dialog-btn is-primary" data-action="confirm">${escHtml(opts.confirmText || '确定')}</button></div></div>`,
  });
  const [inputEl, errEl] = [modalEl.querySelector('.fx-dialog-input'), modalEl.querySelector('[data-role="error"]')];
  const promise = runPromiseDialog(stack, id, modalEl, opts, null, ({ store, finish }) => {
    const submit = () => {
      const val = opts.trim ? String(inputEl?.value ?? '').trim() : String(inputEl?.value ?? '');
      const res = typeof opts.validate === 'function' ? opts.validate(val) : true;
      const errMsg = res === false ? '输入内容不符合要求' : typeof res === 'string' && res.trim() ? res : res?.ok === false ? (res.message || '输入内容不符合要求') : '';
      if (errMsg) {
        if (errEl) { errEl.textContent = errMsg; errEl.style.display = 'block'; }
        inputEl?.setAttribute?.('aria-invalid', 'true');
        try { inputEl?.focus?.(); } catch { /* ignore */ }
        return;
      }
      finish(val);
    };
    store.delegateActions(modalEl, 'click', { confirm: (e) => { e.stopPropagation(); submit(); }, cancel: (e) => { e.stopPropagation(); finish(null); } });
    if (inputEl) {
      store.listen(inputEl, 'input', () => { if (errEl) { errEl.textContent = ''; errEl.style.display = 'none'; } inputEl.removeAttribute?.('aria-invalid'); });
      store.listen(inputEl, 'keydown', (e) => { if (e.key === 'Enter' && (!opts.multiline || e.ctrlKey || e.metaKey)) { e.preventDefault(); submit(); } });
    }
  });
  try { inputEl?.focus?.(); inputEl?.select?.(); } catch { /* ignore */ }
  return promise;
}

/** 打开面板内统一图片灯箱 */
export function openLightbox(opts = {}) {
  const doc = resolveDoc(opts.doc);
  const container = resolveContainer(opts.container, doc);
  const items = Array.isArray(opts.items) && opts.items.length
    ? opts.items.filter((it) => it?.src)
    : opts.src ? [{ src: opts.src, caption: opts.caption || '', alt: opts.alt || '' }] : [];
  if (!doc || !container || !items.length) return null;
  const [stack, id] = [resolveStack(opts.stack), String(opts.id || `fx-lightbox-${++dialogUid}`)];
  let index = Math.max(0, Math.min(items.length - 1, Number(opts.startIndex) || 0));
  const navHtml = items.length > 1
    ? '<div class="fx-dialog-actions" style="justify-content:center;"><button type="button" class="fx-dialog-btn" data-action="prev">上一张</button><span data-role="counter" style="color:#f1f5f9;font-size:12px;align-self:center;"></span><button type="button" class="fx-dialog-btn" data-action="next">下一张</button></div>'
    : '';
  const maskEl = mountDynamicNode(doc, container, {
    id, theme: opts.theme, flexModal: false,
    className: `fx-lightbox-mask${opts.extraClass ? ` ${opts.extraClass}` : ''}`,
    html: `<div class="fx-lightbox-stage"><img data-role="img" src="" alt="" decoding="async"><div class="fx-lightbox-cap" data-role="cap" style="display:none;"></div>${navHtml}</div><button type="button" class="fx-lightbox-close" data-action="close" title="关闭" aria-label="关闭">${CLOSE_X_SVG}</button>`,
  });
  const [imgEl, capEl, counterEl] = [maskEl.querySelector('[data-role="img"]'), maskEl.querySelector('[data-role="cap"]'), maskEl.querySelector('[data-role="counter"]')];
  const setIndex = (nextIdx) => {
    index = ((nextIdx % items.length) + items.length) % items.length;
    const item = items[index];
    if (imgEl) { imgEl.setAttribute('src', item.src); imgEl.setAttribute('alt', item.alt || item.caption || '图片预览'); }
    if (capEl) { const c = String(item.caption || '').trim(); capEl.textContent = c; capEl.style.display = c ? '' : 'none'; }
    if (counterEl) counterEl.textContent = `${index + 1} / ${items.length}`;
  };
  setIndex(index);
  const store = new DisposableStore();
  linkStore(opts.disposables, store);
  store.delegateActions(maskEl, 'click', {
    close: (e) => { e.stopPropagation(); stack.close(id, { reason: 'close-btn' }); },
    prev: (e) => { e.stopPropagation(); setIndex(index - 1); },
    next: (e) => { e.stopPropagation(); setIndex(index + 1); },
  });
  bindMaskClose(store, maskEl, stack, id, opts.closeOnBackdrop, '');
  if (items.length > 1) {
    store.listen(doc, 'keydown', (e) => {
      if (!ownsTerminalKey(e)) return;
      if (e.key === 'ArrowLeft') { e.preventDefault(); setIndex(index - 1); }
      else if (e.key === 'ArrowRight') { e.preventDefault(); setIndex(index + 1); }
    });
  }
  return {
    ...stack.push({ id, el: maskEl, kind: 'lightbox', layer: opts.layer || 'lightbox', zIndex: opts.zIndex, dismissible: opts.dismissible !== false, removeOnClose: true, disposables: store, onClose: opts.onClose }),
    setIndex,
  };
}
