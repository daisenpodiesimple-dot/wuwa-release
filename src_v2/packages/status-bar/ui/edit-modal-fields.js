/**
 * @file edit-modal-fields.js
 * @description 弹窗表单字段状态初始化、控件渲染、实时同步与校验收集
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

function normOpts(opts) {
  return (Array.isArray(opts) ? opts : []).map((o) => (
    o && typeof o === 'object'
      ? { value: String(o.value ?? ''), label: String(o.label ?? o.value ?? '') }
      : { value: String(o ?? ''), label: String(o ?? '') }
  ));
}

function normTags(val) {
  return Array.isArray(val) ? val.map((x) => String(x ?? '').trim()).filter(Boolean) : [];
}

function normKv(val) {
  if (Array.isArray(val)) return val.map((it) => ({ key: String(it?.key ?? ''), value: String(it?.value ?? '') }));
  if (val && typeof val === 'object') return Object.entries(val).map(([k, v]) => ({ key: String(k), value: v == null ? '' : String(v) }));
  return [];
}

const attr = (key, val) => (val != null && val !== '' ? ` ${key}="${escHtml(val)}"` : '');
const cleanAccent = (val) => String(val ?? '').replace(/[;{}<>]/g, '').trim();
const formatDeltaLabel = (num) => `${num > 0 ? '+' : num < 0 ? '-' : ''}${Math.abs(num).toLocaleString('en-US')}`;

function resolveRangeState(f) {
  const { min, max } = getBounds(f);
  const rawStep = toFiniteNum(f?.step);
  const step = rawStep !== null && rawStep > 0 ? rawStep : 1;
  return { min, max, step, val: clampNum(toFiniteNum(f?.value) ?? min, min, max) };
}

function getLivePreviewText(spec, val) {
  if (typeof spec?.livePreview !== 'function') return '';
  try { const out = spec.livePreview(val); return out == null ? '' : String(out).trim(); } catch { return ''; }
}

/** 初始化表单动态控件状态（select / toggle / tags / kv-list） */
export function createFormState(fields) {
  const state = { selects: new Map(), toggles: new Map(), tags: new Map(), kvLists: new Map() };
  for (const f of fields) {
    if (f.type === 'toggle') state.toggles.set(f.name, Boolean(f.value));
    else if (f.type === 'select') state.selects.set(f.name, f.value != null ? String(f.value) : (normOpts(f.options)[0]?.value ?? ''));
    else if (f.type === 'tags') state.tags.set(f.name, normTags(f.value));
    else if (f.type === 'kv-list') state.kvLists.set(f.name, normKv(f.value));
  }
  return state;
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

const CONTROL_RENDERERS = {
  textarea: (f, n) => `<textarea class="ww-modal-input" data-modal-input="${n}" rows="${Math.max(2, Number(f.rows) || 3)}" placeholder="${escHtml(f.placeholder || '')}"${attr('maxlength', f.maxLength)}>${escHtml(f.value ?? '')}</textarea>`,
  number: (f, n) => {
    const fMin = toFiniteNum(f.min), fMax = toFiniteNum(f.max);
    const minA = fMin !== null ? attr('min', fMin) : '', maxA = fMax !== null ? attr('max', fMax) : '';
    const deltas = Array.isArray(f.quickDeltas) && f.quickDeltas.length
      ? `<div class="ww-delta-group">${f.quickDeltas.map((d) => {
        const num = toFiniteNum(d);
        if (num === null) return '';
        const signA = num > 0 ? ' data-delta-sign="pos"' : num < 0 ? ' data-delta-sign="neg"' : '';
        return `<button type="button" class="ww-chip-btn" data-modal-action="num-delta" data-field="${n}" data-delta="${num}"${signA}>${escHtml(formatDeltaLabel(num))}</button>`;
      }).join('')}</div>` : '';
    return `<div class="ww-input-unit-wrap"><input type="number" inputmode="decimal" class="ww-modal-input" data-modal-input="${n}" placeholder="${escHtml(f.placeholder || '')}" value="${escHtml(f.value == null ? '' : String(f.value))}"${minA}${maxA}${attr('step', f.step)}>${f.unit ? `<span class="ww-input-unit">${escHtml(f.unit)}</span>` : ''}</div>${deltas}`;
  },
  range: (f, n) => {
    const { min, max, step, val } = resolveRangeState(f);
    const accent = cleanAccent(f.accent);
    const sliderStyle = `--range-pct:${calcPct(val, min, max)}%${accent ? `;--slider-accent:${escHtml(accent)}` : ''}`;
    const ticks = Array.isArray(f.ticks) ? f.ticks.map(toFiniteNum).filter((t) => t !== null && t >= min && t <= max) : [];
    const ticksHtml = ticks.length
      ? `<div class="ww-range-ticks" aria-hidden="true">${ticks.map((t) => `<span class="ww-range-tick" data-tick="${t}" style="left:${calcPct(t, min, max)}%"></span>`).join('')}</div>` : '';
    return `
      <div class="ww-range-wrap">
        <div class="ww-range-track-box"><input type="range" class="ww-range-slider" data-modal-range="${n}" min="${min}" max="${max}" step="${step}" value="${val}" style="${sliderStyle}">${ticksHtml}</div>
        <div class="ww-range-num-box"><input type="number" inputmode="decimal" class="ww-modal-input ww-range-num" data-modal-range-num="${n}" min="${min}" max="${max}" step="${step}" value="${val}">${f.unit ? `<span class="ww-input-unit">${escHtml(f.unit)}</span>` : ''}</div>
      </div>`;
  },
  select: (f, n, state) => {
    const opts = normOpts(f.options);
    const cur = state.selects.get(f.name) ?? '';
    if (opts.length <= 12 && !f.dropdown) {
      const cls = opts.length <= 4 ? 'ww-seg-control' : 'ww-chip-group';
      const itemCls = opts.length <= 4 ? 'ww-seg-btn' : 'ww-chip-btn';
      return `<div class="${cls}" data-modal-select-group="${n}">${opts.map((o) => `<button type="button" class="${itemCls}${o.value === cur ? ' is-active' : ''}" data-modal-action="select-opt" data-field="${n}" data-value="${escHtml(o.value)}" aria-pressed="${o.value === cur}">${escHtml(o.label)}</button>`).join('')}</div>`;
    }
    return `<select class="ww-modal-select" data-modal-select="${n}">${opts.map((o) => `<option value="${escHtml(o.value)}"${o.value === cur ? ' selected' : ''}>${escHtml(o.label)}</option>`).join('')}</select>`;
  },
  tags: (f, n, state) => {
    const sugs = Array.isArray(f.suggestions) && f.suggestions.length
      ? `<div class="ww-chip-group">${f.suggestions.map((s) => `<button type="button" class="ww-chip-btn" data-modal-action="tag-suggest" data-field="${n}" data-value="${escHtml(s)}">+ ${escHtml(s)}</button>`).join('')}</div>`
      : '';
    return `
      <div class="ww-tags-list" data-modal-tags-box="${n}">${renderTagsInner(f.name, state.tags.get(f.name) || [])}</div>
      <div class="ww-tag-add-row">
        <input type="text" class="ww-modal-input ww-tag-add-input" data-modal-tag-add="${n}" placeholder="${escHtml(f.placeholder || '输入后按回车或点添加')}">
        <button type="button" class="ww-modal-mini-btn" data-modal-action="tag-add" data-field="${n}">${escHtml(f.addText || '添加')}</button>
      </div>${sugs}`;
  },
  'kv-list': (f, n, state) => `
    <div class="ww-kv-rows" data-modal-kv-box="${n}">${renderKvRowsInner(f.name, state.kvLists.get(f.name) || [], f.keyPlaceholder || '名称', f.valuePlaceholder || '数量 / 说明')}</div>
    <button type="button" class="ww-modal-mini-btn ww-kv-add-btn" data-modal-action="kv-add" data-field="${n}">+ ${escHtml(f.addText || '新增一项')}</button>`,
  text: (f, n) => {
    const valStr = f.value == null ? '' : String(f.value);
    const chips = normOpts(f.chips);
    const chipsHtml = chips.length
      ? `<div class="ww-chip-group" data-modal-chip-group="${n}">${chips.map((c) => `<button type="button" class="ww-chip-btn${c.value === valStr ? ' is-active' : ''}" data-modal-action="pick-chip" data-field="${n}" data-value="${escHtml(c.value)}">${escHtml(c.label)}</button>`).join('')}</div>`
      : '';
    return `<input type="text" class="ww-modal-input" data-modal-input="${n}" placeholder="${escHtml(f.placeholder || '')}" value="${escHtml(valStr)}"${attr('maxlength', f.maxLength)}>${chipsHtml}`;
  },
};

/** 渲染单个表单字段容器 */
export function renderFieldBlock(f, state) {
  const n = escHtml(f.name);
  if ((f.type || 'text') === 'toggle') {
    const on = Boolean(state.toggles.get(f.name));
    const onLbl = f.onLabel ?? f.activeText ?? '';
    const offLbl = f.offLabel ?? f.inactiveText ?? '';
    const stateTxt = (onLbl || offLbl)
      ? `<span class="ww-toggle-state" data-modal-toggle-label="${n}">${escHtml(on ? onLbl : offLbl)}</span>`
      : '';
    return `
      <div class="ww-modal-field" data-field-wrap="${n}">
        <div class="ww-toggle-row" data-modal-action="toggle-switch" data-field="${n}">
          <div class="ww-toggle-meta">
            <span class="ww-toggle-title">${escHtml(f.label || f.name)}</span>
            ${f.hint ? `<span class="ww-field-hint">${escHtml(f.hint)}</span>` : ''}
          </div>
          <div class="ww-toggle-ctrl">
            ${stateTxt}
            <button type="button" role="switch" aria-checked="${on}" class="ww-switch${on ? ' is-on' : ''}" data-modal-toggle="${n}"><span class="ww-switch-thumb"></span></button>
          </div>
        </div>
      </div>`;
  }
  const type = f.type || 'text';
  const renderer = CONTROL_RENDERERS[type] || CONTROL_RENDERERS.text;
  const accent = type === 'range' ? cleanAccent(f.accent) : '';
  const wrapStyle = accent ? ` style="--slider-accent:${escHtml(accent)}"` : '';
  let liveHtml = '';
  if (type === 'range' && typeof f.livePreview === 'function') {
    const previewText = getLivePreviewText(f, resolveRangeState(f).val);
    liveHtml = `<span class="ww-field-live" data-modal-live="${n}"${previewText ? '' : ' hidden'}>${escHtml(previewText)}</span>`;
  }
  return `
    <div class="ww-modal-field" data-field-wrap="${n}"${wrapStyle}>
      <div class="ww-field-head"><label class="ww-field-label">${escHtml(f.label || f.name)}${f.required ? '<span class="ww-field-req">*</span>' : ''}</label>${liveHtml}</div>
      ${renderer(f, n, state)}
      ${f.hint ? `<span class="ww-field-hint">${escHtml(f.hint)}</span>` : ''}
      <div class="ww-field-error" data-field-error="${n}"></div>
    </div>`;
}

/** 组装弹窗卡片外框 HTML（表单与确认弹窗共用） */
export function buildCardHtml({ title, subtitle = '', bodyHtml, cancelText = '取消', submitText = '确定', dangerLabel = '', role = 'document', dangerSubmit = false }) {
  return `
    <div class="ww-modal-card" tabindex="-1" role="${role}">
      <div class="ww-modal-head">
        <div class="ww-modal-head-text">
          <h3 class="ww-modal-title">${escHtml(title)}</h3>
          ${subtitle ? `<p class="ww-modal-subtitle">${escHtml(subtitle)}</p>` : ''}
        </div>
        <button type="button" class="ww-modal-close" data-modal-action="cancel" aria-label="关闭">✕</button>
      </div>
      <div class="ww-modal-body">${bodyHtml}</div>
      <div class="ww-modal-foot">
        ${dangerLabel ? `<button type="button" class="ww-modal-btn is-danger-ghost" data-modal-action="danger">${escHtml(dangerLabel)}</button>` : ''}
        <div class="ww-modal-foot-right">
          <button type="button" class="ww-modal-btn is-cancel" data-modal-action="cancel">${escHtml(cancelText)}</button>
          <button type="button" class="ww-modal-btn ${dangerSubmit ? 'is-danger' : 'is-primary'}" data-modal-action="submit">${escHtml(submitText)}</button>
        </div>
      </div>
    </div>`;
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

/** 收集并校验全量表单字段 */
export function collectAndValidateForm(dlg, session) {
  if (!session || !dlg) return { ok: false, values: {} };
  for (const inp of dlg.querySelectorAll('[data-modal-tag-edit]')) commitInlineTag(dlg, session, inp);
  for (const addInp of dlg.querySelectorAll('[data-modal-tag-add]')) {
    if (addInp.value.trim()) { addTagValue(dlg, session, addInp.getAttribute('data-modal-tag-add') || '', addInp.value); addInp.value = ''; }
  }
  const values = {};
  let firstInvalid = null;
  for (const f of session.fields) {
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
