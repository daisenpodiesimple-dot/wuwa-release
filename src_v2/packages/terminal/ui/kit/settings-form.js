/**
 * @file kit/settings-form.js
 * @description 声明式设置表单绑定器（开关 / 下拉 / 滑动条联动数字框与步进 / 文本校验 / 分段胶囊 / 恢复默认）
 */

import { DisposableStore, asElement } from '../../../../shared/utils/dom.js';
import { getHostDoc } from '../../core/host-env.js';

export function clampNumericValue(raw, { min = -Infinity, max = Infinity, precision = 0, fallback = 0 } = {}) {
  let n = parseFloat(raw);
  if (!Number.isFinite(n)) n = Number.isFinite(fallback) ? fallback : 0;
  if (Number.isFinite(min)) n = Math.max(min, n);
  if (Number.isFinite(max)) n = Math.min(max, n);
  if (precision > 0) { const f = 10 ** precision; return Math.round(n * f) / f; }
  return Math.round(n);
}

export function paintRangeSlider(el) {
  if (!el?.style) return;
  const mn = parseFloat(el.min);
  const mx = parseFloat(el.max);
  const minVal = Number.isFinite(mn) ? mn : 0;
  const maxVal = Number.isFinite(mx) ? mx : 100;
  const cur = parseFloat(el.value);
  const pct = maxVal > minVal ? (((Number.isFinite(cur) ? cur : minVal) - minVal) / (maxVal - minVal)) * 100 : 0;
  el.style.setProperty('--fill', `${Math.max(0, Math.min(100, pct))}%`);
}

function readNumBounds(spec, el) {
  const min = spec.min !== undefined ? Number(spec.min) : (el?.min !== '' && el?.min !== undefined ? Number(el.min) : -Infinity);
  const max = spec.max !== undefined ? Number(spec.max) : (el?.max !== '' && el?.max !== undefined ? Number(el.max) : Infinity);
  const step = spec.step !== undefined ? Number(spec.step) : (Number(el?.step) || 1);
  const precision = spec.precision !== undefined ? Number(spec.precision) : (step > 0 && step < 1 ? (String(step).split('.')[1]?.length || 1) : 0);
  return { min, max, step, precision };
}

/** 创建声明式设置表单绑定器 */
export function createSettingsBinder(opts = {}) {
  const { root, doc = null, load, save, defaults = null, fields = {}, disposables = null, onChange: notifyChange = null, onSync = null, onValidationError = null } = opts;
  const store = new DisposableStore();
  if (disposables?.add) disposables.add(() => store.dispose());

  const hostDoc = doc || getHostDoc() || (typeof document !== 'undefined' ? document : null);
  const rootEl = asElement(root) || (typeof root === 'string' ? hostDoc?.querySelector?.(root) : null);
  const query = (sel) => (rootEl && sel ? rootEl.querySelector(sel) : null);
  const queryAll = (sel) => (rootEl && sel ? Array.from(rootEl.querySelectorAll(sel)) : []);
  const fieldEntries = Object.entries(fields || {});

  function syncRangeUi(spec, el, val) {
    if (el) el.value = String(val);
    paintRangeSlider(el);
    const numEl = spec.numberSelector ? query(spec.numberSelector) : null;
    if (numEl) numEl.value = String(val);
    const lblEl = spec.labelSelector ? query(spec.labelSelector) : null;
    if (lblEl) lblEl.textContent = typeof spec.formatLabel === 'function' ? spec.formatLabel(val) : `${val}${spec.unit || ''}`;
  }

  function syncRadioUi(spec, val) {
    const activeCls = spec.activeClass || 'on';
    const strVal = String(val ?? spec.defaultValue ?? '');
    const container = spec.selector ? query(spec.selector) : null;
    if (container && container.tagName !== 'INPUT') {
      Array.from(container.querySelectorAll(spec.buttonSelector || '[data-val]')).forEach((btn) => {
        btn.classList?.toggle(activeCls, (btn.getAttribute('data-val') ?? btn.getAttribute('data-value') ?? '') === strVal);
      });
      const hidEl = spec.hiddenSelector ? query(spec.hiddenSelector) : null;
      if (hidEl) hidEl.value = strVal;
      return;
    }
    queryAll(spec.selector).forEach((r) => { if (r.type === 'radio') r.checked = String(r.value) === strVal; });
  }

  function syncToggleVisibility(state) {
    for (const [, spec] of fieldEntries) {
      if (spec.toggleTarget && typeof spec.visibleWhen === 'function') {
        const tEl = query(spec.toggleTarget);
        if (tEl?.style) tEl.style.display = spec.visibleWhen(state) ? (spec.visibleDisplay || 'flex') : 'none';
      }
    }
  }

  function readFieldValue(key, spec, fallbackState) {
    const el = spec.selector ? query(spec.selector) : null;
    const fb = fallbackState?.[key] !== undefined ? fallbackState[key] : spec.defaultValue;
    if (spec.type === 'checkbox' || spec.type === 'switch') return el ? Boolean(el.checked) : Boolean(fb);
    if (spec.type === 'range' || spec.type === 'slider' || spec.type === 'number') {
      return clampNumericValue(el?.value, { ...readNumBounds(spec, el), fallback: Number(fb) });
    }
    if (spec.type === 'radio' || spec.type === 'seg') {
      const container = spec.selector ? query(spec.selector) : null;
      if (container && container.tagName !== 'INPUT') {
        const hidEl = spec.hiddenSelector ? query(spec.hiddenSelector) : null;
        if (hidEl && hidEl.value !== '') return String(hidEl.value);
        const btn = container.querySelector(`${spec.buttonSelector || '[data-val]'}.${spec.activeClass || 'on'}`);
        return btn ? String(btn.getAttribute('data-val') ?? btn.getAttribute('data-value') ?? '') : String(fb ?? '');
      }
      const checked = queryAll(spec.selector).find((r) => r.checked);
      return checked ? String(checked.value) : String(fb ?? '');
    }
    const raw = el ? String(el.value ?? '') : String(fb ?? '');
    return spec.trim ? raw.trim() : raw;
  }

  function read() {
    const base = typeof load === 'function' ? (load() || {}) : {};
    const out = { ...base };
    for (const [key, spec] of fieldEntries) {
      let val = readFieldValue(key, spec, base);
      if (typeof spec.transformSave === 'function') val = spec.transformSave(val, out);
      out[key] = val;
    }
    return out;
  }

  function sync(overrideState = null) {
    const snapshot = { ...(overrideState || (typeof load === 'function' ? load() : {}) || {}) };
    for (const [key, spec] of fieldEntries) {
      let val = snapshot[key];
      if (val === undefined) val = typeof spec.defaultValue === 'function' ? spec.defaultValue() : spec.defaultValue;
      if (typeof spec.transformLoad === 'function') val = spec.transformLoad(val, snapshot);
      const el = spec.selector ? query(spec.selector) : null;
      if (spec.type === 'checkbox' || spec.type === 'switch') { if (el) el.checked = Boolean(val); }
      else if (spec.type === 'range' || spec.type === 'slider') syncRangeUi(spec, el, clampNumericValue(val, { ...readNumBounds(spec, el), fallback: Number(spec.defaultValue) || 0 }));
      else if (spec.type === 'number') { if (el) el.value = String(clampNumericValue(val, { ...readNumBounds(spec, el), fallback: Number(spec.defaultValue) || 0 })); }
      else if (spec.type === 'radio' || spec.type === 'seg') syncRadioUi(spec, val);
      else if (el) el.value = String(val ?? '');
    }
    syncToggleVisibility(snapshot);
    onSync?.(snapshot);
    return snapshot;
  }

  async function commit(changedKey = '*', patch = null) {
    const next = { ...read(), ...(patch || {}) };
    syncToggleVisibility(next);
    if (typeof save === 'function') await save(next, changedKey);
    notifyChange?.(next, changedKey);
    return next;
  }

  function validateField(key, spec, el, val) {
    if (typeof spec.validate !== 'function') return true;
    const res = spec.validate(val);
    const ok = res === true || res === undefined || res === '';
    el?.toggleAttribute?.('data-invalid', !ok);
    if (!ok) onValidationError?.(key, res, el);
    return ok;
  }

  if (rootEl) {
    for (const [key, spec] of fieldEntries) {
      const el = spec.selector ? query(spec.selector) : null;
      if (spec.type === 'checkbox' || spec.type === 'switch' || spec.type === 'select') {
        if (el) store.listen(el, 'change', () => { commit(key).catch(() => {}); });
      } else if (spec.type === 'range' || spec.type === 'slider') {
        if (el) {
          const onSlide = (isCommit) => {
            const val = clampNumericValue(el.value, { ...readNumBounds(spec, el), fallback: Number(spec.defaultValue) || 0 });
            syncRangeUi(spec, el, val);
            if (isCommit || spec.saveOnInput) commit(key).catch(() => {});
            else spec.onInput?.(val, el);
          };
          store.listen(el, 'input', () => onSlide(false));
          store.listen(el, 'change', () => onSlide(true));
        }
        const numEl = spec.numberSelector ? query(spec.numberSelector) : null;
        if (numEl) {
          store.listen(numEl, 'change', () => {
            const fb = Number.isFinite(parseFloat(el?.value)) ? parseFloat(el.value) : Number(spec.defaultValue) || 0;
            syncRangeUi(spec, el, clampNumericValue(numEl.value, { ...readNumBounds(spec, el || numEl), fallback: fb }));
            commit(key).catch(() => {});
          });
        }
      } else if (spec.type === 'number' && el) {
        store.listen(el, 'change', () => {
          const val = clampNumericValue(el.value, { ...readNumBounds(spec, el), fallback: Number(spec.defaultValue) || 0 });
          el.value = String(val);
          if (validateField(key, spec, el, val)) commit(key).catch(() => {});
        });
      } else if (spec.type === 'radio' || spec.type === 'seg') {
        if (el && el.tagName !== 'INPUT') {
          store.listen(el, 'click', (ev) => {
            const btn = asElement(ev.target)?.closest?.(spec.buttonSelector || '[data-val]');
            if (btn && el.contains(btn)) { syncRadioUi(spec, btn.getAttribute('data-val') ?? btn.getAttribute('data-value') ?? ''); commit(key).catch(() => {}); }
          });
        } else queryAll(spec.selector).forEach((r) => store.listen(r, 'change', () => { commit(key).catch(() => {}); }));
      } else if (el) {
        const onText = () => {
          const val = spec.trim ? String(el.value || '').trim() : String(el.value || '');
          if (spec.trim) el.value = val;
          if (validateField(key, spec, el, val)) commit(key).catch(() => {});
        };
        store.listen(el, 'change', onText);
        if (spec.saveOnInput) store.listen(el, 'input', onText);
      }
    }

    store.listen(rootEl, 'click', (ev) => {
      const btn = asElement(ev.target)?.closest?.('.fx-num-up, .fx-num-dn');
      const targetId = btn && rootEl.contains(btn) ? btn.getAttribute('data-for') : '';
      const numEl = targetId ? rootEl.querySelector(`#${targetId}`) : null;
      if (!numEl) return;
      const hit = fieldEntries.find(([, sp]) => (sp.numberSelector || sp.selector) === `#${targetId}`);
      const bounds = readNumBounds(hit ? hit[1] : {}, numEl);
      const cur = parseFloat(numEl.value);
      const base = Number.isFinite(cur) ? cur : (Number.isFinite(bounds.min) ? bounds.min : 0);
      numEl.value = String(clampNumericValue(base + (btn.classList.contains('fx-num-up') ? bounds.step : -bounds.step), bounds));
      try { numEl.dispatchEvent(typeof Event === 'function' ? new Event('change', { bubbles: true }) : { type: 'change', bubbles: true }); }
      catch { numEl.dispatchEvent({ type: 'change', bubbles: true }); }
    });
  }

  async function reset(overrideDefaults = null) {
    const rawDef = overrideDefaults || (typeof defaults === 'function' ? defaults() : defaults) || {};
    const fieldDefaults = {};
    for (const [key, spec] of fieldEntries) {
      if (rawDef[key] !== undefined) fieldDefaults[key] = rawDef[key];
      else if (spec.defaultValue !== undefined) fieldDefaults[key] = typeof spec.defaultValue === 'function' ? spec.defaultValue() : spec.defaultValue;
    }
    const next = { ...(typeof load === 'function' ? (load() || {}) : {}), ...rawDef, ...fieldDefaults };
    sync(next);
    if (typeof save === 'function') await save(next, '*');
    notifyChange?.(next, '*');
    return next;
  }

  return { sync, read, save: (patch) => commit('*', patch), reset, paintSliders: () => queryAll('input[type="range"]').forEach(paintRangeSlider), dispose: () => store.dispose() };
}
