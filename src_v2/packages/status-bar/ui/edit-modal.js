/**
 * @file edit-modal.js
 * @description iOS 毛玻璃风格状态栏统一编辑与确认弹窗引擎（支持 section 分组、halfWidth 双列网格与向后兼容返回格式）
 */

import { getHostWindow } from '../../../shared/bridge/host.js';
import { asElement, escHtml } from '../../../shared/utils/dom.js';
import { getShadowRoot, getSbRoot, getHostDocument } from '../core/dom-scope.js';
import { applySwipeGuardAttrs } from '../core/floor-injector.js';
import {
  addTagValue,
  clampNum,
  collectAndValidateForm,
  commitInlineTag,
  qFieldIn,
  refreshKvBox,
  refreshTagsBox,
  setFieldError,
  syncRangePair,
  syncTextChips,
  toFiniteNum,
} from './edit-modal-collect.js';
import { buildCardHtml, createFormState, renderFieldBlock } from './edit-modal-fields.js';

const MODAL_ID = 'wuwa-edit-modal';
const CLOSE_ANIM_MS = 160;

let dialogEl = null;
let openRaf = 0;
let closeTimer = null;
let backdropPressStarted = false;
let activeSession = null;

const getWin = () => { try { return getHostWindow(); } catch { return null; } };
const findSpec = (name) => activeSession?.fields?.find((f) => f.name === name) || null;

function rafCall(fn) {
  const r = getWin()?.requestAnimationFrame;
  if (typeof r === 'function') return r.call(getWin(), fn);
  return typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 0);
}

function cafCall(id) {
  const c = getWin()?.cancelAnimationFrame;
  if (typeof c === 'function') { c.call(getWin(), id); return; }
  if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
  else clearTimeout(id);
}

function clearTimers() {
  if (openRaf) { cafCall(openRaf); openRaf = 0; }
  if (closeTimer) { clearTimeout(closeTimer); closeTimer = null; }
}

function closeActiveModal(result) {
  const session = activeSession;
  if (!session || session.closing) return;
  session.closing = true;
  clearTimers();
  if (!dialogEl) { activeSession = null; session.resolve(result); return; }
  dialogEl.classList.remove('is-open');
  dialogEl.classList.add('is-closing');
  closeTimer = setTimeout(() => {
    closeTimer = null;
    if (dialogEl) {
      dialogEl.classList.remove('is-open', 'is-closing', 'open');
      try { if (dialogEl.open && typeof dialogEl.close === 'function') dialogEl.close(); } catch { /* ignore */ }
    }
    if (activeSession === session) activeSession = null;
    session.resolve(result);
  }, CLOSE_ANIM_MS);
}

function makeSubmitResult(values) {
  const out = { ...values };
  Object.defineProperties(out, {
    action: { value: 'submit', enumerable: false, configurable: true },
    values: { value: values, enumerable: false, configurable: true },
  });
  return out;
}

function submitCurrentModal() {
  if (!activeSession || activeSession.closing) return;
  if (activeSession.mode === 'confirm') { closeActiveModal(true); return; }
  const res = collectAndValidateForm(dialogEl, activeSession);
  if (res.ok) closeActiveModal(makeSubmitResult(res.values));
}

const CLICK_HANDLERS = {
  cancel: () => closeActiveModal(activeSession.cancelValue),
  submit: () => submitCurrentModal(),
  danger: () => closeActiveModal({ action: 'danger' }),
  'pick-chip': (el, field) => {
    const val = el.getAttribute('data-value') ?? '';
    const inp = /** @type {HTMLInputElement | null} */ (qFieldIn(dialogEl, 'data-modal-input', field));
    if (inp) { inp.value = val; inp.focus(); }
    syncTextChips(dialogEl, field, val);
    setFieldError(dialogEl, field, '');
  },
  'num-delta': (el, field) => {
    const delta = toFiniteNum(el.getAttribute('data-delta'));
    const inp = /** @type {HTMLInputElement | null} */ (qFieldIn(dialogEl, 'data-modal-input', field));
    const spec = findSpec(field);
    if (!inp || delta === null) return;
    const minBound = toFiniteNum(spec?.min), maxBound = toFiniteNum(spec?.max);
    const base = toFiniteNum(inp.value) ?? minBound ?? 0;
    inp.value = String(clampNum(base + delta, minBound, maxBound));
    setFieldError(dialogEl, field, '');
  },
  'select-opt': (el, field) => {
    const val = el.getAttribute('data-value') ?? '';
    activeSession.state.selects.set(field, val);
    const group = qFieldIn(dialogEl, 'data-modal-select-group', field);
    for (const btn of group?.querySelectorAll('[data-modal-action="select-opt"]') || []) {
      const hit = (btn.getAttribute('data-value') ?? '') === val;
      btn.classList.toggle('is-active', hit);
      btn.setAttribute('aria-pressed', String(hit));
    }
    setFieldError(dialogEl, field, '');
  },
  'toggle-switch': (_el, field) => {
    const next = !activeSession.state.toggles.get(field);
    activeSession.state.toggles.set(field, next);
    const sw = qFieldIn(dialogEl, 'data-modal-toggle', field);
    sw?.classList.toggle('is-on', next);
    sw?.setAttribute('aria-checked', String(next));
    const lbl = qFieldIn(dialogEl, 'data-modal-toggle-label', field);
    const spec = findSpec(field);
    if (lbl && spec) lbl.textContent = String(next ? (spec.onLabel ?? spec.activeText ?? '') : (spec.offLabel ?? spec.inactiveText ?? ''));
  },
  'tag-add': (_el, field) => {
    const inp = /** @type {HTMLInputElement | null} */ (qFieldIn(dialogEl, 'data-modal-tag-add', field));
    if (inp && addTagValue(dialogEl, activeSession, field, inp.value)) inp.value = '';
    inp?.focus();
  },
  'tag-suggest': (el, field) => addTagValue(dialogEl, activeSession, field, el.getAttribute('data-value') ?? ''),
  'tag-edit': (el, field) => refreshTagsBox(dialogEl, activeSession, field, Number(el.getAttribute('data-idx'))),
  'tag-del': (el, field) => {
    const list = activeSession.state.tags.get(field), i = Number(el.getAttribute('data-idx'));
    if (list && Number.isInteger(i) && i >= 0 && i < list.length) { list.splice(i, 1); refreshTagsBox(dialogEl, activeSession, field); }
  },
  'kv-add': (_el, field) => {
    const rows = activeSession.state.kvLists.get(field) || [];
    rows.push({ key: '', value: '' });
    activeSession.state.kvLists.set(field, rows);
    refreshKvBox(dialogEl, activeSession, field, true);
    setFieldError(dialogEl, field, '');
  },
  'kv-del': (el, field) => {
    const rows = activeSession.state.kvLists.get(field), i = Number(el.getAttribute('data-idx'));
    if (rows && Number.isInteger(i) && i >= 0 && i < rows.length) { rows.splice(i, 1); refreshKvBox(dialogEl, activeSession, field); }
  },
};

function handleDialogPointerDown(ev) { backdropPressStarted = ev.target === dialogEl; }
function handleDialogCancel(ev) { ev.preventDefault(); if (activeSession && !activeSession.closing) closeActiveModal(activeSession.cancelValue); }

function handleDialogClick(ev) {
  if (ev.target === dialogEl && backdropPressStarted) {
    backdropPressStarted = false;
    if (activeSession && !activeSession.closing) closeActiveModal(activeSession.cancelValue);
    return;
  }
  backdropPressStarted = false;
  const actionEl = /** @type {HTMLElement | null} */ (asElement(ev.target)?.closest('[data-modal-action]'));
  if (!actionEl || !dialogEl?.contains(actionEl) || !activeSession) return;
  CLICK_HANDLERS[actionEl.getAttribute('data-modal-action') || '']?.(actionEl, actionEl.getAttribute('data-field') || '');
}

function handleDialogInput(ev) {
  const el = /** @type {HTMLInputElement | HTMLTextAreaElement | null} */ (asElement(ev.target));
  if (!activeSession || !dialogEl || !el) return;
  const inputName = el.getAttribute('data-modal-input');
  if (inputName) { setFieldError(dialogEl, inputName, ''); syncTextChips(dialogEl, inputName, el.value); return; }
  const rangeName = el.getAttribute('data-modal-range');
  if (rangeName) { syncRangePair(dialogEl, activeSession, rangeName, el.value, 'slider'); return; }
  const rangeNumName = el.getAttribute('data-modal-range-num');
  if (rangeNumName) { syncRangePair(dialogEl, activeSession, rangeNumName, el.value, 'num'); return; }
  const kvKey = el.getAttribute('data-modal-kv-key');
  const kvField = kvKey || el.getAttribute('data-modal-kv-val');
  if (kvField) {
    const row = activeSession.state.kvLists.get(kvField)?.[Number(el.getAttribute('data-idx'))];
    if (row) row[kvKey ? 'key' : 'value'] = el.value;
    setFieldError(dialogEl, kvField, '');
  }
}

function handleDialogChange(ev) {
  const el = /** @type {HTMLInputElement | HTMLSelectElement | null} */ (asElement(ev.target));
  if (!el || !activeSession) return;
  const selName = el.getAttribute('data-modal-select');
  if (selName) { activeSession.state.selects.set(selName, el.value); setFieldError(dialogEl, selName, ''); return; }
  const rangeNumName = el.getAttribute('data-modal-range-num');
  if (rangeNumName) syncRangePair(dialogEl, activeSession, rangeNumName, el.value, 'clamp');
}

function handleDialogFocusOut(ev) {
  const el = /** @type {HTMLInputElement | null} */ (asElement(ev.target));
  if (el?.hasAttribute?.('data-modal-tag-edit') && !asElement(ev.relatedTarget)?.closest?.('[data-modal-action="tag-del"]')) {
    commitInlineTag(dialogEl, activeSession, el);
  }
}

function handleDialogKeydown(ev) {
  if (!activeSession || activeSession.closing) return;
  const target = asElement(ev.target);
  if (ev.key === 'Escape') {
    ev.preventDefault(); ev.stopPropagation();
    if (target?.hasAttribute?.('data-modal-tag-edit')) { refreshTagsBox(dialogEl, activeSession, target.getAttribute('data-modal-tag-edit') || ''); return; }
    closeActiveModal(activeSession.cancelValue);
    return;
  }
  if (ev.key !== 'Enter') return;
  if (target?.hasAttribute?.('data-modal-tag-edit')) { ev.preventDefault(); commitInlineTag(dialogEl, activeSession, target); return; }
  if (target?.hasAttribute?.('data-modal-tag-add')) {
    ev.preventDefault();
    const inp = /** @type {HTMLInputElement} */ (target);
    if (inp.value.trim()) { addTagValue(dialogEl, activeSession, inp.getAttribute('data-modal-tag-add') || '', inp.value); inp.value = ''; }
    else submitCurrentModal();
    return;
  }
  if (target?.tagName === 'TEXTAREA') { if (ev.ctrlKey || ev.metaKey) { ev.preventDefault(); submitCurrentModal(); } return; }
  if (target?.tagName !== 'BUTTON') { ev.preventDefault(); submitCurrentModal(); }
}

const DIALOG_EVENTS = [
  ['pointerdown', handleDialogPointerDown], ['cancel', handleDialogCancel], ['click', handleDialogClick],
  ['input', handleDialogInput], ['change', handleDialogChange], ['focusout', handleDialogFocusOut], ['keydown', handleDialogKeydown],
];

function disposeDialogDom() {
  if (!dialogEl) return;
  for (const [type, fn] of DIALOG_EVENTS) dialogEl.removeEventListener(type, fn);
  try { if (dialogEl.open && typeof dialogEl.close === 'function') dialogEl.close(); } catch { /* ignore */ }
  try { dialogEl.remove(); } catch { /* ignore */ }
  dialogEl = null;
}

function ensureDialog() {
  const doc = getHostDocument() || (typeof document !== 'undefined' ? document : null);
  if (!doc) return null;
  const mountParent = getSbRoot() || getShadowRoot() || doc.body || null;
  if (dialogEl && (!dialogEl.isConnected || (mountParent && dialogEl.parentNode !== mountParent))) disposeDialogDom();
  if (!dialogEl) {
    dialogEl = /** @type {HTMLDialogElement} */ (doc.createElement('dialog'));
    dialogEl.id = MODAL_ID;
    dialogEl.className = 'ww-modal-dialog';
    applySwipeGuardAttrs(dialogEl);
    for (const [type, fn] of DIALOG_EVENTS) dialogEl.addEventListener(type, fn);
  }
  if (mountParent && dialogEl.parentNode !== mountParent) mountParent.appendChild(dialogEl);
  const isLight = Boolean(getSbRoot()?.classList?.contains('light-mode') || getShadowRoot()?.host?.classList?.contains('light-mode'));
  dialogEl.classList.toggle('is-light', isLight);
  return dialogEl;
}

function openModalSession(session, html, isConfirm) {
  clearTimers();
  if (activeSession) { const prev = activeSession; activeSession = null; prev.resolve(prev.cancelValue); }
  const dlg = ensureDialog();
  if (!dlg) { session.resolve(session.cancelValue); return; }
  activeSession = session;
  dlg.classList.remove('is-open', 'is-closing', 'open');
  dlg.classList.toggle('is-confirm', Boolean(isConfirm));
  dlg.innerHTML = html;
  let shownNative = false;
  if (typeof dlg.showModal === 'function') {
    try { if (!dlg.open) dlg.showModal(); shownNative = Boolean(dlg.open); } catch { shownNative = false; }
  }
  if (!shownNative) dlg.classList.add('open');
  openRaf = rafCall(() => {
    openRaf = 0;
    if (activeSession !== session || session.closing || !dialogEl) return;
    void dialogEl.offsetWidth;
    dialogEl.classList.add('is-open');
    const firstInput = !isConfirm && session.fields.length <= 2
      ? /** @type {HTMLElement | null} */ (dialogEl.querySelector('.ww-modal-body input:not([type="range"]), .ww-modal-body textarea'))
      : null;
    (firstInput || /** @type {HTMLElement | null} */ (dialogEl.querySelector('.ww-modal-card')))?.focus?.({ preventScroll: true });
  });
}

/**
 * 打开通用多字段整合编辑弹窗
 * @param {{ title?: string, subtitle?: string, fields?: Array<Record<string, any>>, initialValues?: Record<string, any> | null, submitText?: string, confirmText?: string, cancelText?: string, dangerAction?: string | { label?: string, text?: string } | null }} [options]
 * @returns {Promise<Record<string, any> | null>}
 */
export function openFormModal({
  title = '编辑',
  subtitle = '',
  fields = [],
  initialValues = null,
  submitText,
  confirmText,
  cancelText = '取消',
  dangerAction = null,
} = {}) {
  const normFields = (Array.isArray(fields) ? fields : []).map((f, idx) => {
    if (f?.type === 'section') return { ...f, type: 'section', name: `__section_${idx}` };
    const name = String(f?.name ?? f?.key ?? `field_${idx}`);
    const value = f?.value !== undefined
      ? f.value
      : (initialValues && Object.prototype.hasOwnProperty.call(initialValues, name) ? initialValues[name] : undefined);
    return { ...f, name, value };
  });
  const state = createFormState(normFields);
  const dangerLabel = typeof dangerAction === 'string'
    ? dangerAction : (dangerAction && typeof dangerAction === 'object' ? (dangerAction.label || dangerAction.text || '删除') : '');
  const wide = normFields.some((f) => f.type === 'section' || f.halfWidth);
  const html = buildCardHtml({
    title,
    subtitle,
    bodyHtml: normFields.map((f) => renderFieldBlock(f, state)).join(''),
    cancelText,
    submitText: submitText ?? confirmText ?? '保存',
    dangerLabel,
    wide,
  });
  return new Promise((resolve) => openModalSession({ mode: 'form', fields: normFields, state, resolve, cancelValue: null, closing: false }, html, false));
}

/**
 * 打开轻量化确认弹窗
 * @param {{ title?: string, message?: string, confirmText?: string, cancelText?: string, danger?: boolean }} [options]
 * @returns {Promise<boolean>}
 */
export function openConfirmModal({ title = '确认操作', message = '', confirmText = '确定', cancelText = '取消', danger = false } = {}) {
  const html = buildCardHtml({ title, bodyHtml: `<p class="ww-modal-msg">${escHtml(message)}</p>`, cancelText, submitText: confirmText, role: 'alertdialog', dangerSubmit: Boolean(danger) });
  return new Promise((resolve) => openModalSession({ mode: 'confirm', fields: [], state: null, resolve, cancelValue: false, closing: false }, html, true));
}

/**
 * 卸载清理弹窗事件监听、定时器与 `<dialog>` 实例（供 `teardown()` 调用）
 */
export function disposeEditModal() {
  clearTimers();
  backdropPressStarted = false;
  if (activeSession) { const prev = activeSession; activeSession = null; prev.resolve(prev.cancelValue); }
  disposeDialogDom();
}
