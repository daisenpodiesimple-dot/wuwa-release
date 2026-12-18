/**
 * @file kit/overlay.js
 * @description 终端浮层兼容门面：顶栏 Popover、向后兼容 Modal/Sheet 委托至 overlay-stack/dialog 与顶部搜索条绑定
 */

import { canHandlePanelKeyboard } from '../../../../shared/utils/panel-keyboard.js';
import { getHostDoc, getJQ } from '../../core/host-env.js';
import { getDefaultOverlayStack, bindOverlayStackEscape, bindTerminalKeyScope, ownsTerminalKey } from './overlay-stack.js';
import { CLOSE_X_SVG, attachBackdropClickGuard, openModal, closeModal, openSheet, closeSheet } from './dialog.js';

export { CLOSE_X_SVG, attachBackdropClickGuard };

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

const syncPopoverTriggerClosed = (el) => {
  const id = el?.id;
  if (id !== 'fx-pc-mode-popover' && id !== 'fx-mobile-mode-popover' && id !== 'fx-pc-rail-popover') return;
  const triggerSel = id === 'fx-pc-rail-popover' ? '#fx-rail-menu-btn' : '#fx-pc-companion-btn';
  (el.closest?.('#fx-main-panel') || getHostDoc())?.querySelector?.(triggerSel)?.setAttribute?.('aria-expanded', 'false');
};

export function closeHdrPopover($pop, immediate = false) {
  if (!$pop?.length) return;
  const el = $pop[0];
  if (!immediate && !$pop.hasClass('is-open')) return;
  if (el._fxPopCloseTimer) { clearTimeout(el._fxPopCloseTimer); el._fxPopCloseTimer = null; }
  syncPopoverTriggerClosed(el);
  if (immediate) { $pop.removeClass('is-open is-closing'); syncPopoverPanelState(); return; }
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
  const $hdr = $triggerBtn.closest('.fx-header-main, #fx-list-search-bar, #fx-pc-titlebar');
  if ($hdr.length && $triggerBtn[0].getBoundingClientRect) {
    const [hr, br] = [$hdr[0].getBoundingClientRect(), $triggerBtn[0].getBoundingClientRect()];
    if (hr.width > 0 && br.width > 0) {
      const cfr = hr.right - (br.left + br.width / 2);
      const maxPopRight = $hdr[0].id === 'fx-pc-titlebar' ? Math.max(72, Math.round(hr.width - 170)) : 72;
      const popRight = Math.max(8, Math.min(maxPopRight, Math.round(cfr - 22)));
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

const SEARCH_VIEW_TARGETS = [
  { view: '#fx-view-cg.active', btn: '#cg-header-search-btn', bar: '#cg-search-bar', input: '#cg-search-input' },
  { view: '#fx-view-moments.active', btn: '#fx-moments-search-btn', bar: '#fx-mom-search-bar', input: '#fx-mom-search-input' },
  { view: '#fx-view-forum.active', btn: '#fx-forum-search-btn', bar: '#fx-frm-search-bar', input: '#fx-frm-search-input' },
  { view: '#fx-view-list.active', btn: '#fx-header-search-btn', bar: '#fx-list-search-bar', input: '#fx-search-input', allowSplit: true },
];

export function focusActiveTerminalSearch(panel = getHostDoc()?.getElementById?.('fx-main-panel')) {
  if (!panel?.querySelector) return false;
  const inSplit = Boolean(panel.classList?.contains?.('fx-split'));
  let hit = null;
  for (const t of SEARCH_VIEW_TARGETS) {
    if (panel.querySelector(t.view) || (t.allowSplit && inSplit)) { hit = t; break; }
  }
  if (!hit) return false;
  const input = panel.querySelector(hit.input);
  if (!input) return false;
  if (hit.allowSplit && inSplit) {
    const pages = panel.querySelector('.fx-thread-pages');
    if (pages?.classList) {
      if (panel.classList?.contains?.('fx-pc-mid')) pages.classList.add('fx-drawer-open');
      else pages.classList.remove('fx-list-collapsed');
    }
  }
  const bar = panel.querySelector(hit.bar);
  const btn = panel.querySelector(hit.btn);
  const alwaysOpen = Boolean(hit.allowSplit && inSplit);
  if (bar && !alwaysOpen && !bar.classList?.contains?.('is-open')) {
    if (typeof btn?.click === 'function') btn.click();
    else { bar.classList?.add?.('is-open'); btn?.classList?.add?.('is-active'); }
  }
  try { input.focus?.(); input.select?.(); } catch { /* ignore */ }
  return true;
}

export function bindGlobalOverlayHandlers(disposables, { closeEmojiPanel = null, closeMentionPanel = null, navigateBack = null } = {}) {
  const [p$, doc] = [getJQ(), getHostDoc()];
  if (!p$) return;
  [registeredCloseEmoji, registeredCloseMention] = [closeEmojiPanel, closeMentionPanel];
  const MASK_CLICK_SEL = '.fx-modal, .fx-mom-modal-mask, .fx-mom-sheet-mask, .fx-sheet-mask, .fx-mom-lightbox';
  let lastMaskPress = null;
  const panelEl = p$('#fx-main-panel')[0];
  if (panelEl && disposables) {
    const onMaskPressDown = (ev) => {
      lastMaskPress = { target: ev.target, x: ev.clientX, y: ev.clientY };
    };
    const onMaskCaptureClick = (ev) => {
      if (!ev.target?.matches?.(MASK_CLICK_SEL)) lastMaskPress = null;
    };
    disposables.listen(panelEl, 'pointerdown', onMaskPressDown, true);
    disposables.listen(panelEl, 'mousedown', onMaskPressDown, true);
    disposables.listen(panelEl, 'click', onMaskCaptureClick, true);
  }
  p$('#fx-main-panel')
    .on('click', '[data-popover-target]', function (e) { e.stopPropagation(); const sel = p$(this).attr('data-popover-target'); if (sel) toggleHdrPopover(p$(sel), p$(this)); })
    .on('click', '.fx-hdr-popover .fx-popover-item', function () { closeHdrPopover(p$(this).closest('.fx-hdr-popover'), false); })
    .on('click', '[data-close-fx-modal], [data-close-mom-modal]', function (e) { e.stopPropagation(); closeFxModal(p$(this).closest('.fx-modal, .fx-mom-modal-mask')); })
    .on('click', '[data-close-fx-sheet]', function (e) { e.stopPropagation(); closeFxSheet(p$(this).closest('.fx-mom-sheet-mask, .fx-sheet-mask')); })
    .on('click', '[data-close-lightbox]', function (e) { e.stopPropagation(); p$(this).closest('.fx-mom-lightbox, .fx-lightbox-mask').removeClass('is-open'); })
    .on('keydown', '.fx-top-search-input', function (e) {
      if (e.key !== 'Escape' || e.defaultPrevented) return;
      e.preventDefault(); e.stopPropagation();
      const $bar = p$(this).closest('.fx-top-search-bar');
      if (String(this.value || '')) {
        this.value = '';
        $bar.find('.fx-top-search-clear').hide();
        this.dispatchEvent?.(typeof Event === 'function' ? new Event('input', { bubbles: true }) : { type: 'input', bubbles: true });
      } else {
        $bar.removeClass('is-open');
        p$('#fx-header-search-btn, #cg-header-search-btn, #fx-moments-search-btn, #fx-forum-search-btn').removeClass('is-active');
        try { this.blur?.(); } catch { /* ignore */ }
      }
    })
    .on('click', MASK_CLICK_SEL, function (e) {
      if (e.target !== this || this.dataset?.fxDynamic === '1') return;
      const press = lastMaskPress;
      lastMaskPress = null;
      if (press && press.target !== this) return;
      if (press && Number.isFinite(press.x) && Number.isFinite(e.clientX) && Math.hypot(e.clientX - press.x, e.clientY - press.y) > 8) return;
      const sel = (this.ownerDocument || doc)?.defaultView?.getSelection?.() || (this.ownerDocument || doc)?.getSelection?.();
      if (sel && String(sel.toString?.() || '').trim()) return;
      const $s = p$(this);
      if ($s.hasClass('fx-mom-lightbox')) $s.removeClass('is-open');
      else (($s.hasClass('fx-mom-sheet-mask') || $s.hasClass('fx-sheet-mask')) ? closeFxSheet : closeFxModal)($s);
    });
  if (!doc || !disposables) return;
  disposables.add(() => { registeredCloseEmoji = null; registeredCloseMention = null; clearAllSearchTimers(); });
  disposables.listen(doc, 'click', (ev) => {
    if (!p$('.fx-hdr-popover.is-open').length || p$(ev.target).closest('.fx-hdr-popover, [data-popover-target], [data-action="pc-companion-toggle"], #fx-rail-menu-btn, #fx-pc-cc-btn, #fx-pc-win-profile').length) return;
    closeAllHdrPopovers(false);
    if (ev.target?.closest?.('#fx-main-panel, #fx-backdrop')) { ev.preventDefault(); ev.stopPropagation(); }
  }, true);
  bindTerminalKeyScope(disposables, doc);
  disposables.listen(doc, 'keydown', (ev) => {
    if (!ev || ev.defaultPrevented || ev.isComposing) return;
    const isSlash = ev.key === '/' && !ev.ctrlKey && !ev.metaKey && !ev.altKey;
    const isFind = (ev.ctrlKey || ev.metaKey) && !ev.altKey && String(ev.key || '').toLowerCase() === 'f';
    if (!isSlash && !isFind) return;
    const $panel = p$('#fx-main-panel');
    const panel = $panel[0];
    if (!panel || !$panel.is(':visible') || $panel.hasClass('fx-suspended') || p$('#cg-viewer').hasClass('open')) return;
    if (ev.target?.closest?.('.popup, #dialogue_popup, .drawer-content.openDrawer')) return;
    if (!canHandlePanelKeyboard(panel) || !ownsTerminalKey(ev) || hasBlockingOverlay()) return;
    if (isSlash && ev.target?.closest?.('input, textarea, select, [contenteditable="true"], [role="textbox"]')) return;
    if (focusActiveTerminalSearch(panel)) { ev.preventDefault(); ev.stopPropagation(); }
  });
  bindOverlayStackEscape(disposables, {
    doc,
    isActive: (ev) => {
      const $panel = p$('#fx-main-panel');
      const panel = $panel[0];
      if (!panel || !$panel.is(':visible') || $panel.hasClass('fx-suspended') || p$('#cg-viewer').hasClass('open')) return false;
      if (ev?.target?.closest?.('.popup, #dialogue_popup, .drawer-content.openDrawer')) return false;
      return canHandlePanelKeyboard(panel);
    },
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
      else if (e.key === 'Escape') {
        e.preventDefault(); e.stopPropagation();
        if (String(this.value || '')) {
          this.value = ''; syncClear(); flushSearch('');
        } else {
          p$(barSel).removeClass('is-open'); p$(btnSel).removeClass('is-active');
          onToggle?.(false);
          try { this.blur?.(); } catch { /* ignore */ }
        }
      }
    })
    .on('click', clearSel, () => {
      const $inp = p$(inputSel).val(''); syncClear(); flushSearch('');
      try { $inp[0]?.focus(); } catch { /* ignore */ }
    });
}
