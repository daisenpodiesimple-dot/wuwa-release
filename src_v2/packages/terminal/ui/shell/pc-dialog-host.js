/**
 * @file ui/shell/pc-dialog-host.js
 * @description PC 宽屏悬浮对话框宿主：在不塌陷底层 .fx-split 视图的前提下托管 pcDialog 路由
 */

import { asElement, escHtml } from '../../../../shared/utils/dom.js';
import { getHostDoc } from '../../core/host-env.js';
import { CLOSE_X_SVG, attachBackdropClickGuard } from '../kit/dialog.js';

const panelHostMap = new WeakMap();
const formatCssDim = (val, fb) => (val == null || val === '' ? fb : typeof val === 'number' && Number.isFinite(val) ? `${val}px` : String(val));

function getHostRecord(panelEl) {
  let rec = panelHostMap.get(panelEl);
  if (!rec) { rec = { backdrop: null, backdropGuard: null, onBackdropClick: null, closeCb: null, boundHeaders: new WeakSet() }; panelHostMap.set(panelEl, rec); }
  return rec;
}

function ensureBackdrop(panelEl, rec) {
  let bd = panelEl.querySelector?.('#fx-pc-dialog-backdrop') || rec.backdrop || null;
  if (!bd) {
    const doc = panelEl.ownerDocument || getHostDoc();
    if (!doc?.createElement) return null;
    bd = doc.createElement('div');
    bd.id = 'fx-pc-dialog-backdrop';
    bd.className = 'fx-pc-dialog-backdrop';
    bd.setAttribute('aria-hidden', 'true');
    panelEl.appendChild?.(bd);
  }
  if (!rec.onBackdropClick && typeof bd.addEventListener === 'function') {
    rec.backdropGuard?.dispose?.();
    rec.backdropGuard = attachBackdropClickGuard(bd, { listenTarget: panelEl });
    rec.onBackdropClick = (ev) => {
      if (!rec.backdropGuard?.consume?.(ev)) return;
      ev?.stopPropagation?.();
      try { rec.closeCb?.(); } catch { /* ignore */ }
    };
    bd.addEventListener('click', rec.onBackdropClick);
  }
  rec.backdrop = bd;
  return bd;
}

function ensureDialogHeader(viewEl, rec, { title, isRed }) {
  if (!viewEl) return null;
  let hdr = viewEl.querySelector?.(':scope > .fx-pc-dlg-hdr') || viewEl.querySelector?.('.fx-pc-dlg-hdr') || null;
  if (!hdr) {
    const doc = viewEl.ownerDocument || getHostDoc();
    if (!doc?.createElement) return null;
    hdr = doc.createElement('div');
    hdr.className = 'fx-pc-dlg-hdr';
    hdr.innerHTML = `<span class="fx-pc-dlg-title">${escHtml(title || '')}</span><button type="button" class="fx-pc-dlg-close" data-pc-dlg-close="1" title="关闭" aria-label="关闭">${CLOSE_X_SVG}</button>`;
    if (typeof viewEl.prepend === 'function') viewEl.prepend(hdr);
    else if (typeof viewEl.insertBefore === 'function') viewEl.insertBefore(hdr, viewEl.firstChild || null);
    else viewEl.appendChild?.(hdr);
  } else {
    const ttl = hdr.querySelector?.('.fx-pc-dlg-title');
    if (ttl) ttl.textContent = String(title || '');
  }
  hdr.classList?.toggle?.('is-rp-red', Boolean(isRed));
  if (!rec.boundHeaders.has(hdr) && typeof hdr.addEventListener === 'function') {
    rec.boundHeaders.add(hdr);
    hdr.addEventListener('click', (ev) => {
      const btn = asElement(ev.target)?.closest?.('[data-pc-dlg-close]');
      if (!btn || !hdr.contains(btn)) return;
      ev.stopPropagation?.();
      try { rec.closeCb?.(); } catch { /* ignore */ }
    });
  }
  return hdr;
}

/** 判断面板当前是否正托管 PC 宽屏悬浮视图 */
export function isPcDialogOpen(panelEl = getHostDoc()?.getElementById?.('fx-main-panel')) {
  return Boolean(panelEl?.classList?.contains?.('fx-has-pc-dialog'));
}

/** 关闭并清理 PC 宽屏悬浮视图宿主 */
export function closePcDialogHost(panelEl = getHostDoc()?.getElementById?.('fx-main-panel')) {
  if (!panelEl) return false;
  const wasOpen = isPcDialogOpen(panelEl);
  panelEl.classList?.remove?.('fx-has-pc-dialog');
  panelEl.style?.removeProperty?.('--fx-pc-dlg-w');
  panelEl.style?.removeProperty?.('--fx-pc-dlg-mh');
  for (const v of panelEl.querySelectorAll?.('.fx-view.fx-pc-dialog-view') || []) {
    v.classList?.remove?.('fx-pc-dialog-view');
    v.style?.removeProperty?.('--fx-pc-dlg-w');
    v.style?.removeProperty?.('--fx-pc-dlg-mh');
  }
  const rec = panelHostMap.get(panelEl);
  if (rec) {
    rec.closeCb = null;
    rec.backdropGuard?.dispose?.();
    rec.backdropGuard = null;
    if (rec.backdrop && rec.onBackdropClick) rec.backdrop.removeEventListener?.('click', rec.onBackdropClick);
    rec.onBackdropClick = null;
    if (rec.backdrop?.style) rec.backdrop.style.display = 'none';
  } else {
    const bd = panelEl.querySelector?.('#fx-pc-dialog-backdrop');
    if (bd?.style) bd.style.display = 'none';
  }
  return wasOpen;
}

/** 同步当前路由是否以 PC 宽屏悬浮对话框托管（true 表示保留底层视图与 .fx-split 不塌陷） */
export function syncPcDialogHost(panelEl, routeDef, { isPcWide = false, onBackdropClose = null } = {}) {
  if (!panelEl) return false;
  const pcDlg = routeDef?.pcDialog;
  if (!isPcWide || !pcDlg) { closePcDialogHost(panelEl); return false; }
  const rec = getHostRecord(panelEl);
  rec.closeCb = typeof onBackdropClose === 'function' ? onBackdropClose : null;
  const bd = ensureBackdrop(panelEl, rec);
  if (bd?.style) bd.style.display = '';

  const cfg = typeof pcDlg === 'object' ? pcDlg : {};
  const [wVal, mhVal] = [formatCssDim(cfg.w, '460px'), formatCssDim(cfg.maxH, '82%')];
  panelEl.style?.setProperty?.('--fx-pc-dlg-w', wVal);
  panelEl.style?.setProperty?.('--fx-pc-dlg-mh', mhVal);
  panelEl.classList?.add?.('fx-has-pc-dialog');

  const viewEl = routeDef?.domId ? panelEl.querySelector?.(`#${routeDef.domId}`) : null;
  for (const v of panelEl.querySelectorAll?.('.fx-view.fx-pc-dialog-view') || []) {
    if (v !== viewEl) { v.classList?.remove?.('fx-pc-dialog-view'); v.style?.removeProperty?.('--fx-pc-dlg-w'); v.style?.removeProperty?.('--fx-pc-dlg-mh'); }
  }
  if (viewEl) {
    viewEl.classList?.add?.('fx-pc-dialog-view');
    viewEl.style?.setProperty?.('--fx-pc-dlg-w', wVal);
    viewEl.style?.setProperty?.('--fx-pc-dlg-mh', mhVal);
    const title = typeof routeDef.getTitle === 'function' ? routeDef.getTitle() : routeDef.title || '';
    ensureDialogHeader(viewEl, rec, { title, isRed: cfg.tone === 'red' || routeDef.panelCls === 'fx-rp-detail-hdr' });
  }
  return true;
}
