/**
 * @file edit-modal-fields.js
 * @description 弹窗表单字段状态初始化、控件渲染（含 section 分组与双列 halfWidth）与卡片外框拼装
 */

import { escHtml } from '../../../shared/utils/dom.js';
import {
  calcPct,
  clampNum,
  getBounds,
  getLivePreviewText,
  renderKvRowsInner,
  renderTagsInner,
  toFiniteNum,
} from './edit-modal-collect.js';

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

/** 初始化表单动态控件状态（跳过 section 分组项） */
export function createFormState(fields) {
  const state = { selects: new Map(), toggles: new Map(), tags: new Map(), kvLists: new Map() };
  for (const f of fields) {
    if (f.type === 'section') continue;
    if (f.type === 'toggle') state.toggles.set(f.name, Boolean(f.value));
    else if (f.type === 'select') state.selects.set(f.name, f.value != null ? String(f.value) : (normOpts(f.options)[0]?.value ?? ''));
    else if (f.type === 'tags') state.tags.set(f.name, normTags(f.value));
    else if (f.type === 'kv-list') state.kvLists.set(f.name, normKv(f.value));
  }
  return state;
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
    const useChips = !f.dropdown && (opts.length <= 4 || (!f.halfWidth && opts.length <= 12));
    if (useChips) {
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

/** 渲染单个表单字段容器或分组小标题 */
export function renderFieldBlock(f, state) {
  if (f.type === 'section') {
    return `<div class="ww-modal-section">${escHtml(f.title || f.label || '')}</div>`;
  }
  const n = escHtml(f.name);
  const halfCls = f.halfWidth ? ' is-half' : '';
  if ((f.type || 'text') === 'toggle') {
    const on = Boolean(state.toggles.get(f.name));
    const onLbl = f.onLabel ?? f.activeText ?? '', offLbl = f.offLabel ?? f.inactiveText ?? '';
    const stateTxt = (onLbl || offLbl)
      ? `<span class="ww-toggle-state" data-modal-toggle-label="${n}">${escHtml(on ? onLbl : offLbl)}</span>`
      : '';
    return `
      <div class="ww-modal-field${halfCls}" data-field-wrap="${n}">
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
    <div class="ww-modal-field${halfCls}" data-field-wrap="${n}"${wrapStyle}>
      <div class="ww-field-head"><label class="ww-field-label">${escHtml(f.label || f.name)}${f.required ? '<span class="ww-field-req">*</span>' : ''}</label>${liveHtml}</div>
      ${renderer(f, n, state)}
      ${f.hint ? `<span class="ww-field-hint">${escHtml(f.hint)}</span>` : ''}
      <div class="ww-field-error" data-field-error="${n}"></div>
    </div>`;
}

/** 组装弹窗卡片外框 HTML（表单与确认弹窗共用） */
export function buildCardHtml({ title, subtitle = '', bodyHtml, cancelText = '取消', submitText = '确定', dangerLabel = '', role = 'document', dangerSubmit = false, wide = false }) {
  return `
    <div class="ww-modal-card${wide ? ' is-wide' : ''}" tabindex="-1" role="${role}">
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
