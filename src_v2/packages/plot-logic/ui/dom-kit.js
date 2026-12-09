/**
 * @file dom-kit.js
 * @description 漂泊行迹通用 DOM/SVG 创建工厂、标题与版本范围格式化、状态胶囊生成
 */

export const SVG_NS = 'http://www.w3.org/2000/svg';
const AWAKENING_YEAR = 624;

export function el(doc, tag, cls, text) {
  const node = doc.createElement(tag);
  if (cls) node.className = cls;
  if (text != null) node.textContent = String(text);
  return node;
}

export function btn(doc, label, cls, action, dataset) {
  const node = el(doc, 'button', cls, label);
  node.type = 'button';
  if (action) node.dataset.action = action;
  if (dataset && typeof dataset === 'object') {
    for (const [k, v] of Object.entries(dataset)) {
      if (v != null) node.dataset[k] = String(v);
    }
  }
  return node;
}

export function svgEl(doc, tag, attrs = {}, children = []) {
  const node = doc.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v != null) node.setAttribute(k, String(v));
  }
  if (Array.isArray(children) && children.length > 0) {
    node.append(...children);
  }
  return node;
}

export function prependNode(parent, child) {
  if (!parent || !child) return;
  if (typeof parent.prepend === 'function') parent.prepend(child);
  else if (typeof parent.insertBefore === 'function') parent.insertBefore(child, parent.firstChild || null);
  else parent.appendChild?.(child);
}

export const fmtCoord = (num) => Number(num || 0).toFixed(2);

export function cleanChapterTitle(raw) {
  return String(raw || '').replace(/\s*[（(]\s*([上中下])\s*[）)]/g, ' ($1)').trim();
}

export function stripActSuffix(raw) {
  return cleanChapterTitle(raw).replace(/\s*\([上中下]\)$/, '').trim();
}

export function stripSceneColon(text) {
  return String(text || '').replace(/::+$/, '').trim();
}

export function formatSolarisTime(value) {
  return String(value ?? '').replace(/第(\d+)年/g, (_, n) => `新历${AWAKENING_YEAR + Number(n) - 1}年`);
}

export function formatVerSpan(versions, { sep = '~', emptyText = '' } = {}) {
  const list = Array.isArray(versions) ? versions.filter(Boolean) : [];
  if (list.length === 0) return emptyText;
  if (list.length === 1) return `v${list[0]}`;
  return `v${list[0]}${sep}v${list[list.length - 1]}`;
}

export function toPillTone(state, variant = 'pill') {
  if (variant === 'badge') {
    if (state === 'current') return 'is-current';
    if (state === 'done') return 'is-ok';
    if (state === 'available') return 'is-gold';
    return 'is-future';
  }
  if (state === 'done') return 'is-done';
  if (state === 'available') return 'is-available';
  if (state === 'future') return 'is-future';
  if (state === 'postscript') return 'is-current is-postscript';
  if (state === 'bookmarked') return 'is-current is-bookmarked';
  return 'is-current';
}

export function createStatePill(doc, info) {
  const st = info?.state || 'future';
  return el(doc, 'span', `state-pill ${toPillTone(st)}`, info?.label || '未到达');
}

export function cleanLedgerDisplayValue(val) {
  if (typeof val !== 'string') return '';
  const trimmed = val.trim();
  if (
    !trimmed ||
    /^(?:无$|未知$|暂无$|等待AI|请依据|（系统指令|\(系统指令)/.test(trimmed) ||
    /立即停止并结束跳转前|从目标章节的主线事件|请依据目标章节资料更新|请将当前事件和当前节点更新为/.test(trimmed)
  ) {
    return '';
  }
  return trimmed;
}

export function isEditableNode(node) {
  if (!node || node.nodeType !== 1) return false;
  const tag = String(node.tagName || '').toUpperCase();
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (node.isContentEditable === true) return true;
  const ce = node.getAttribute?.('contenteditable');
  if (ce !== null && ce !== undefined && ['true', '', 'plaintext-only'].includes(String(ce).toLowerCase())) return true;
  return Boolean(node.closest?.('[contenteditable="true"], [contenteditable=""], [contenteditable="plaintext-only"]'));
}

export function isEditableEventTarget(e, root, doc) {
  const path = typeof e.composedPath === 'function' ? e.composedPath() : [];
  const hostActive = doc?.activeElement && doc.activeElement !== root?.host ? doc.activeElement : null;
  return [...path, e.target, root?.activeElement, hostActive].some((n) => isEditableNode(n));
}

export function hasOpenModalDialog(root) {
  return [...(root?.querySelectorAll?.('dialog') || [])].some((d) => Boolean(d.open || d.hasAttribute?.('open')));
}
