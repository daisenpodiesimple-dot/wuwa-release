/**
 * @file edit-modal-collect.js
 * @description 弹窗表单字段实时同步（tags / kv-list / range / chips）、校验与值收集
 */

import { escHtml } from '../../../shared/utils/dom.js';

const NUM_PREC = 1e6;

export const escSel = (v) => (
  typeof CSS !== 'undefined' && typeof CSS.escape === 'function' ? CSS.escape(String(v)) : String(v).replace(/["\\]/g, '\\$&')
);
export const qFieldIn = (root, attrName, name) => root?.querySelector(`[${attrName}="${escSel(name)}"]`) || null;

/** 解析可选数值（拒绝 null / undefined / 空串等非数值被 Number() 误转成 0） */
export function toFiniteNum(v) {
  if (v == null || (typeof v !== 'number' && typeof v !== 'string') || (typeof v === 'string' && v.trim() === '')) return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

/** 将数值按边界与小数精度钳制 */
export function clampNum(val, min, max) {
  let n = Number(val);
  if (!Number.isFinite(n)) n = 0;
  const lo = toFiniteNum(min), hi = toFiniteNum(max);
  if (lo !== null) n = Math.max(lo, n);
  if (hi !== null) n = Math.min(hi, n);
  return Math.round(n * NUM_PREC) / NUM_PREC;
}

/** 读取 range/number 字段的上下界 */
export const getBounds = (field) => ({ min: toFiniteNum(field?.min) ?? 0, max: toFiniteNum(field?.max) ?? 100 });

/** 计算滑块填充百分比 */
export function calcPct(val, min, max) {
  if (!Number.isFinite(val) || !Number.isFinite(min) || !Number.isFinite(max) || max <= min) return 0;
  return Math.max(0, Math.min(100, ((val - min) / (max - min)) * 100));
}

export function getLivePreviewText(spec, val) {
  if (typeof spec?.livePreview !== 'function') return '';
  try { const out = spec.livePreview(val); return out == null ? '' : String(out).trim(); } catch { return ''; }
}

/** 渲染 tags 列表内部胶囊（支持指定索引进入行内编辑态） */
export function renderTagsInner(name, tags, editingIdx = -1) {
  if (!tags.length) return '<span class="ww-tags-empty">暂无条目，可在下方输入添加</span>';
  const n = escHtml(name);
  return tags.map((tag, i) => (
    i === editingIdx
      ? `<span class="ww-tag-pill is-editing" data-idx="${i}"><input type="text" class="ww-tag-inline-input" data-modal-tag-edit="${n}" data-idx="${i}" value="${escHtml(tag)}"></span>`
      : `<span class="ww-tag-pill" data-idx="${i}"><button type="button" class="ww-tag-text" data-modal-action="tag-edit" data-field="${n}" data-idx="${i}" title="点击修改">${escHtml(tag)}</button><button type="button" class="ww-tag-del" data-modal-action="tag-del" data-field="${n}" data-idx="${i}" aria-label="删除">×</button></span>`
  )).join('');
}

/** 渲染 kv-list 键值行列表 */
export function renderKvRowsInner(name, rows, keyPh, valPh) {
  const n = escHtml(name);
  return rows.map((row, i) => `
    <div class="ww-kv-row" data-idx="${i}">
      <input type="text" class="ww-modal-input ww-kv-key" data-modal-kv-key="${n}" data-idx="${i}" placeholder="${escHtml(keyPh)}" value="${escHtml(row.key)}">
      <input type="text" class="ww-modal-input ww-kv-val" data-modal-kv-val="${n}" data-idx="${i}" placeholder="${escHtml(valPh)}" value="${escHtml(row.value)}">
      <button type="button" class="ww-kv-del" data-modal-action="kv-del" data-field="${n}" data-idx="${i}" aria-label="删除行">×</button>
    </div>`).join('');
}

/** 设置或清除字段错误提示 */
export function setFieldError(dlg, name, msg) {
  const wrap = qFieldIn(dlg, 'data-field-wrap', name);
  if (!wrap) return;
  wrap.classList.toggle('has-error', Boolean(msg));
  const errEl = wrap.querySelector('[data-field-error]');
  if (errEl) errEl.textContent = msg || '';
}

export function refreshTagsBox(dlg, session, name, focusIdx = -1) {
  const box = qFieldIn(dlg, 'data-modal-tags-box', name);
  if (!session || !box) return;
  box.innerHTML = renderTagsInner(name, session.state.tags.get(name) || [], focusIdx);
  if (focusIdx >= 0) {
    const inp = /** @type {HTMLInputElement | null} */ (box.querySelector('[data-modal-tag-edit]'));
    inp?.focus();
    inp?.select?.();
  }
}

export function refreshKvBox(dlg, session, name, focusLast = false) {
  const box = qFieldIn(dlg, 'data-modal-kv-box', name);
  if (!session || !box) return;
  const f = session.fields?.find((x) => x.name === name) || null;
  const rows = session.state.kvLists.get(name) || [];
  box.innerHTML = renderKvRowsInner(name, rows, f?.keyPlaceholder || '名称', f?.valuePlaceholder || '数量 / 说明');
  if (focusLast && rows.length) /** @type {HTMLInputElement | null} */ (box.querySelector(`.ww-kv-row[data-idx="${rows.length - 1}"] .ww-kv-key`))?.focus();
}

export function addTagValue(dlg, session, name, rawText) {
  const text = String(rawText ?? '').trim();
  if (!session || !text) return false;
  const list = session.state.tags.get(name) || [];
  if (!list.includes(text)) list.push(text);
  session.state.tags.set(name, list);
  refreshTagsBox(dlg, session, name);
  setFieldError(dlg, name, '');
  return true;
}

export function commitInlineTag(dlg, session, inp) {
  const name = inp?.getAttribute?.('data-modal-tag-edit') || '';
  const idx = Number(inp?.getAttribute?.('data-idx'));
  const list = session?.state.tags.get(name);
  if (!list || !Number.isInteger(idx) || idx < 0 || idx >= list.length) return;
  const next = inp.value.trim();
  if (next) list[idx] = next;
  refreshTagsBox(dlg, session, name);
}

export function syncTextChips(dlg, name, value) {
  const group = qFieldIn(dlg, 'data-modal-chip-group', name);
  if (!group) return;
  for (const btn of group.querySelectorAll('.ww-chip-btn')) {
    btn.classList.toggle('is-active', btn.getAttribute('data-value') === value);
  }
}

export function syncRangePair(dlg, session, name, rawVal, mode = 'num') {
  const spec = session?.fields?.find((f) => f.name === name) || null;
  const { min, max } = getBounds(spec);
  const parsed = toFiniteNum(rawVal);
  const slider = /** @type {HTMLInputElement | null} */ (qFieldIn(dlg, 'data-modal-range', name));
  const numEl = /** @type {HTMLInputElement | null} */ (qFieldIn(dlg, 'data-modal-range-num', name));
  const liveEl = qFieldIn(dlg, 'data-modal-live', name);
  const setPct = (v) => slider?.style.setProperty('--range-pct', `${calcPct(v, min, max)}%`);
  const setLive = (v) => {
    if (!liveEl || typeof spec?.livePreview !== 'function') return;
    const text = getLivePreviewText(spec, v);
    liveEl.textContent = text;
    if (text) liveEl.removeAttribute('hidden'); else liveEl.setAttribute('hidden', '');
  };
  if (mode === 'slider') {
    const v = clampNum(parsed ?? min, min, max);
    setPct(v); if (numEl) numEl.value = String(rawVal); setLive(v); return;
  }
  const clamped = clampNum(parsed ?? min, min, max);
  if (mode === 'clamp' && numEl) numEl.value = String(clamped);
  if (mode === 'clamp' || parsed !== null) {
    if (slider) { slider.value = String(clamped); setPct(clamped); }
    setLive(clamped);
  }
}

const FIELD_READERS = {
  toggle: (f, _lbl, session) => ({ value: Boolean(session.state.toggles.get(f.name)), err: '' }),
  select: (f, lbl, session, dlg) => {
    const el = /** @type {HTMLSelectElement | null} */ (qFieldIn(dlg, 'data-modal-select', f.name));
    const value = el ? el.value : (session.state.selects.get(f.name) ?? '');
    return { value, err: f.required && !String(value).trim() ? `请选择${lbl}` : '' };
  },
  tags: (f, lbl, session) => {
    const value = [...(session.state.tags.get(f.name) || [])];
    return { value, err: f.required && !value.length ? `请至少添加一项${lbl}` : '' };
  },
  'kv-list': (f, lbl, session) => {
    const rows = (session.state.kvLists.get(f.name) || []).map((r) => ({ key: r.key.trim(), value: r.value.trim() })).filter((r) => r.key !== '');
    const asEntries = f.returnType === 'entries' || (Array.isArray(f.value) && f.returnType !== 'object');
    const value = asEntries ? rows : rows.reduce((acc, r) => ((acc[r.key] = r.value), acc), {});
    return { value, err: f.required && !rows.length ? `请至少填写一项${lbl}` : '' };
  },
  range: (f, _lbl, _session, dlg) => {
    const { min, max } = getBounds(f);
    const parsed = toFiniteNum(/** @type {HTMLInputElement | null} */ (qFieldIn(dlg, 'data-modal-range-num', f.name))?.value);
    return { value: parsed !== null ? clampNum(parsed, min, max) : min, err: '' };
  },
  number: (f, lbl, _session, dlg) => {
    const raw = String(/** @type {HTMLInputElement | null} */ (qFieldIn(dlg, 'data-modal-input', f.name))?.value ?? '').trim();
    if (!raw) return { value: null, err: f.required ? `请填写${lbl}` : '' };
    const parsed = toFiniteNum(raw);
    return parsed !== null ? { value: clampNum(parsed, toFiniteNum(f.min), toFiniteNum(f.max)), err: '' } : { value: null, err: '请输入有效数字' };
  },
  text: (f, lbl, _session, dlg) => {
    const value = String(/** @type {HTMLInputElement | HTMLTextAreaElement | null} */ (qFieldIn(dlg, 'data-modal-input', f.name))?.value ?? '');
    return { value, err: f.required && !value.trim() ? `请填写${lbl}` : '' };
  },
};

/** 收集并校验全量表单字段（自动跳过 section 分组项） */
export function collectAndValidateForm(dlg, session) {
  if (!session || !dlg) return { ok: false, values: {} };
  for (const inp of dlg.querySelectorAll('[data-modal-tag-edit]')) commitInlineTag(dlg, session, inp);
  for (const addInp of dlg.querySelectorAll('[data-modal-tag-add]')) {
    if (addInp.value.trim()) { addTagValue(dlg, session, addInp.getAttribute('data-modal-tag-add') || '', addInp.value); addInp.value = ''; }
  }
  const values = {};
  let firstInvalid = null;
  for (const f of session.fields) {
    if (f.type === 'section') continue;
    const reader = FIELD_READERS[f.type || 'text'] || FIELD_READERS.text;
    const { value, err } = reader(f, f.label || f.name, session, dlg);
    values[f.name] = value;
    setFieldError(dlg, f.name, err);
    if (err && !firstInvalid) firstInvalid = f.name;
  }
  if (firstInvalid) {
    const wrap = qFieldIn(dlg, 'data-field-wrap', firstInvalid);
    /** @type {HTMLElement | null} */ (wrap?.querySelector('input, textarea, select, button'))?.focus?.();
    wrap?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    return { ok: false, values };
  }
  return { ok: true, values };
}
