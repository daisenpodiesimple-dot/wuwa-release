/**
 * @file kit/overlay.js
 * @description 终端浮层兼容门面：顶栏 Popover、向后兼容 Modal/Sheet 委托至 overlay-stack/dialog 与顶部搜索条绑定
 */

import { canHandlePanelKeyboard } from '../../../../shared/utils/panel-keyboard.js';
import { getHostDoc, getJQ } from '../../core/host-env.js';
import { getDefaultOverlayStack, bindOverlayStackEscape, bindTerminalKeyScope, ownsTerminalKey } from './overlay-stack.js';
import { CLOSE_X_SVG, openModal, closeModal, openSheet, closeSheet } from './dialog.js';

export { CLOSE_X_SVG };

const BLOCKING_SEL = '.fx-modal.is-open, .fx-mom-modal-mask.is-open, .fx-mom-sheet-mask.is-open, .fx-sheet-mask.is-open';
const LIGHTBOX_SEL = '.fx-mom-lightbox.is-open, .fx-lightbox-mask.is-open';
const ALL_OVERLAY_SEL = `${BLOCKING_SEL}, ${LIGHTBOX_SEL}, .fx-hdr-popover.is-open, #cg-viewer.open`;

let [registeredCloseEmoji, registeredCloseMention] = [null, null];
const activeSearchTimers = new Set();
const clearAllSearchTimers = () => {
  for (const tid of activeSearchTimers) clearTimeout(tid);
  activeSearchTimers.clear();
};
const emitClosed = ($el) => { try { if ($el?.length) $el.trigger('fx:closed'); } catch { /* ignore */ } };
const syncPopoverPanelState = () => { const p$ = getJQ(); if (p$) p$('#fx-main-panel').toggleClass('fx-has-popover-open', p$('.fx-hdr-popover.is-open').length > 0); };
const resolveJQTarget = (p$, t) => (p$ ? (typeof t === 'string' ? p$(t) : p$(t)) : null);

export function closeHdrPopover($pop, immediate = false) {
  if (!$pop?.length) return;
  const el = $pop[0];
  if (el._fxPopCloseTimer) { clearTimeout(el._fxPopCloseTimer); el._fxPopCloseTimer = null; }
  if (immediate) { $pop.removeClass('is-open is-closing'); syncPopoverPanelState(); return; }
  if (!$pop.hasClass('is-open')) return;
  $pop.removeClass('is-open').addClass('is-closing');
  syncPopoverPanelState();
  el._fxPopCloseTimer = setTimeout(() => { el._fxPopCloseTimer = null; $pop.removeClass('is-closing'); }, 205);
}

export function closeAllHdrPopovers(immediate = false) {
  const p$ = getJQ();
  if (p$) p$('.fx-hdr-popover').each(function () { closeHdrPopover(p$(this), immediate); });
}

export function toggleHdrPopover($pop, $triggerBtn) {
  const p$ = getJQ();
  if (!p$ || !$pop?.length || !$triggerBtn?.length) return;
  const isOpen = $pop.hasClass('is-open');
  p$('.fx-hdr-popover').each(function () { if (this !== $pop[0]) closeHdrPopover(p$(this), false); });
  if (isOpen) { closeHdrPopover($pop, false); return; }
  const el = $pop[0];
  if (el._fxPopCloseTimer) { clearTimeout(el._fxPopCloseTimer); el._fxPopCloseTimer = null; }
  const $hdr = $triggerBtn.closest('.fx-header-main, #fx-list-search-bar');
  if ($hdr.length && $triggerBtn[0].getBoundingClientRect) {
    const [hr, br] = [$hdr[0].getBoundingClientRect(), $triggerBtn[0].getBoundingClientRect()];
    if (hr.width > 0 && br.width > 0) {
      const cfr = hr.right - (br.left + br.width / 2);
      const popRight = Math.max(8, Math.min(72, Math.round(cfr - 22)));
      el.style.setProperty('--pop-right', `${popRight}px`);
      el.style.setProperty('--arrow-right', `${Math.max(10, Math.round(cfr - popRight - 6))}px`);
    }
  }
  $pop.removeClass('is-closing').addClass('is-open');
  syncPopoverPanelState();
}

const openLegacy = (target, fn) => { const $t = resolveJQTarget(getJQ(), target); if ($t?.length) fn($t[0], { onClose: () => emitClosed($t) }); };
const closeLegacy = (target, fn, opts) => { const $t = resolveJQTarget(getJQ(), target); if ($t?.length && !fn($t[0], opts) && $t.hasClass('is-open')) { $t.removeClass('is-open'); emitClosed($t); } };

export const openFxModal = (target) => openLegacy(target, openModal);
export const closeFxModal = (target, { remove = false } = {}) => closeLegacy(target, closeModal, { remove });
export const openFxSheet = (target) => openLegacy(target, openSheet);
export const closeFxSheet = (target) => closeLegacy(target, closeSheet);
export const isFxSheetOpen = (target) => { const $s = resolveJQTarget(getJQ(), target); return Boolean($s?.length && $s.hasClass('is-open')); };

export function createDynamicModal({ id, title, bodyHtml = '', footerHtml = '', maxWidth = '', extraClass = '', onClose = null }) {
  const p$ = getJQ();
  if (!p$ || !id) return null;
  p$(`#${id}`).remove();
  const handle = openModal({ id, title, bodyHtml, footerHtml, maxWidth, extraClass, onClose: (entry) => { const $m = p$(entry?.el || `#${id}`); emitClosed($m); onClose?.($m); } });
  return handle ? p$(handle.el) : null;
}

export function hasBlockingOverlay() {
  const p$ = getJQ();
  return getDefaultOverlayStack().hasBlocking() || Boolean(p$ && p$(`${BLOCKING_SEL}, ${LIGHTBOX_SEL}`).length);
}

export function hasAnyOpenOverlay() {
  const p$ = getJQ();
  return hasBlockingOverlay() || Boolean(p$ && (p$(ALL_OVERLAY_SEL).length || p$('#fx-emoji-panel').is(':visible') || p$('#fx-mention-panel').is(':visible')));
}

function closeUnmigratedLightbox(p$) {
  const stack = getDefaultOverlayStack();
  const $lb = p$(LIGHTBOX_SEL).filter(function () { return !stack.has(this); });
  if (!$lb.length) return false;
  $lb.last().removeClass('is-open');
  return true;
}

export function closeTopOverlay({ includeTransient = false } = {}) {
  const p$ = getJQ();
  if (p$ && closeUnmigratedLightbox(p$)) return true;
  const stack = getDefaultOverlayStack();
  if (stack.size() > 0) return stack.closeTop({ respectDismissible: true, reason: 'escape' });
  if (!p$) return false;
  const blocking = p$(BLOCKING_SEL).toArray();
  if (blocking.length) {
    blocking.sort((a, b) => Number(a.dataset?.fxOverlaySeq || 0) - Number(b.dataset?.fxOverlaySeq || 0));
    const topEl = blocking[blocking.length - 1];
    const $top = p$(topEl);
    if ($top.hasClass('fx-mom-sheet-mask') || $top.hasClass('fx-sheet-mask')) closeFxSheet($top);
    else closeFxModal($top, { remove: topEl.dataset?.fxDynamic === '1' });
    return true;
  }
  if (!includeTransient) return false;
  if (p$('#fx-emoji-panel').is(':visible')) {
    if (registeredCloseEmoji) registeredCloseEmoji(false);
    else p$('#fx-emoji-panel').removeClass('is-open is-closing').hide();
    return true;
  }
  if (p$('#fx-mention-panel').is(':visible')) { registeredCloseMention ? registeredCloseMention() : p$('#fx-mention-panel').hide(); return true; }
  if (p$('.fx-hdr-popover.is-open').length) { closeAllHdrPopovers(false); return true; }
  return false;
}

export function bindGlobalOverlayHandlers(disposables, { closeEmojiPanel = null, closeMentionPanel = null, navigateBack = null } = {}) {
  const [p$, doc] = [getJQ(), getHostDoc()];
  if (!p$) return;
  [registeredCloseEmoji, registeredCloseMention] = [closeEmojiPanel, closeMentionPanel];
  p$('#fx-main-panel')
    .on('click', '[data-popover-target]', function (e) { e.stopPropagation(); const sel = p$(this).attr('data-popover-target'); if (sel) toggleHdrPopover(p$(sel), p$(this)); })
    .on('click', '.fx-hdr-popover .fx-popover-item', function () { closeHdrPopover(p$(this).closest('.fx-hdr-popover'), false); })
    .on('click', '[data-close-fx-modal], [data-close-mom-modal]', function (e) { e.stopPropagation(); closeFxModal(p$(this).closest('.fx-modal, .fx-mom-modal-mask')); })
    .on('click', '[data-close-fx-sheet]', function (e) { e.stopPropagation(); closeFxSheet(p$(this).closest('.fx-mom-sheet-mask, .fx-sheet-mask')); })
    .on('click', '[data-close-lightbox]', function (e) { e.stopPropagation(); p$(this).closest('.fx-mom-lightbox, .fx-lightbox-mask').removeClass('is-open'); })
    .on('click', '.fx-modal, .fx-mom-modal-mask, .fx-mom-sheet-mask, .fx-sheet-mask, .fx-mom-lightbox', function (e) {
      if (e.target !== this || this.dataset?.fxDynamic === '1') return;
      const $s = p$(this);
      if ($s.hasClass('fx-mom-lightbox')) $s.removeClass('is-open');
      else (($s.hasClass('fx-mom-sheet-mask') || $s.hasClass('fx-sheet-mask')) ? closeFxSheet : closeFxModal)($s);
    });
  if (!doc || !disposables) return;
  disposables.add(() => { registeredCloseEmoji = null; registeredCloseMention = null; clearAllSearchTimers(); });
  disposables.listen(doc, 'click', (ev) => {
    if (!p$('.fx-hdr-popover.is-open').length || p$(ev.target).closest('.fx-hdr-popover, [data-popover-target]').length) return;
    closeAllHdrPopovers(false);
    if (ev.target?.closest?.('#fx-main-panel')) { ev.preventDefault(); ev.stopPropagation(); }
  }, true);
  bindTerminalKeyScope(disposables, doc);
  bindOverlayStackEscape(disposables, {
    doc, isActive: ev => ownsTerminalKey(ev) && p$('#fx-main-panel').is(':visible') && !p$('#cg-viewer').hasClass('open') && canHandlePanelKeyboard(p$('#fx-main-panel')[0]),
    onBeforeEscape: () => closeUnmigratedLightbox(p$),
    onFallbackEscape: () => closeTopOverlay({ includeTransient: true }) || Boolean(navigateBack?.()),
  });
}

export function bindToggleSearchBar({
  btnSel, barSel, inputSel, clearSel, focusDelay = 120, debounceMs = 150, disposables = null, onSearch = null, onToggle = null,
}) {
  const p$ = getJQ();
  if (!p$) return;
  let debounceTimer = null;
  let focusTimer = null;
  const clearDebounce = () => {
    if (!debounceTimer) return;
    clearTimeout(debounceTimer);
    activeSearchTimers.delete(debounceTimer);
    debounceTimer = null;
  };
  const clearFocusTimer = () => {
    if (!focusTimer) return;
    clearTimeout(focusTimer);
    activeSearchTimers.delete(focusTimer);
    focusTimer = null;
  };
  const cleanupTimers = () => { clearDebounce(); clearFocusTimer(); };
  disposables?.add?.(cleanupTimers);

  const syncClear = () => p$(clearSel).toggle(Boolean(p$(inputSel).val()));
  const flushSearch = (val) => { clearDebounce(); onSearch?.(val); };

  p$('#fx-main-panel')
    .on('click', btnSel, (e) => {
      e.stopPropagation(); closeAllHdrPopovers(false);
      const willOpen = !p$(barSel).hasClass('is-open');
      p$(barSel).toggleClass('is-open', willOpen); p$(btnSel).toggleClass('is-active', willOpen);
      onToggle?.(willOpen);
      if (willOpen) {
        clearFocusTimer();
        focusTimer = setTimeout(() => {
          activeSearchTimers.delete(focusTimer); focusTimer = null;
          try { p$(inputSel)[0]?.focus(); } catch { /* ignore */ }
        }, focusDelay);
        activeSearchTimers.add(focusTimer);
      } else {
        const $inp = p$(inputSel); const had = Boolean($inp.val());
        $inp.val(''); p$(clearSel).hide();
        clearDebounce();
        if (had) onSearch?.('');
      }
    })
    .on('input', inputSel, function () {
      syncClear();
      const val = String(this.value || '');
      if (debounceMs <= 0 || val === '') { flushSearch(val); return; }
      clearDebounce();
      debounceTimer = setTimeout(() => {
        activeSearchTimers.delete(debounceTimer); debounceTimer = null;
        onSearch?.(String(p$(inputSel).val() || ''));
      }, debounceMs);
      activeSearchTimers.add(debounceTimer);
    })
    .on('keydown', inputSel, function (e) {
      if (e.key === 'Enter') flushSearch(String(this.value || ''));
    })
    .on('click', clearSel, () => {
      const $inp = p$(inputSel).val(''); syncClear(); flushSearch('');
      try { $inp[0]?.focus(); } catch { /* ignore */ }
    });
}
