/**
 * @file kit/overlay.js
 * @description 终端统一浮层管理锚点：顶栏 Popover、Bottom Sheet、Modal、灯箱关闭、Esc/外部点击收敛与顶部搜索条绑定
 */

import { escHtml } from '../../../../shared/utils/dom.js';
import { getHostDoc, getJQ } from '../../core/host-env.js';

export const CLOSE_X_SVG =
  '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M18 6L6 18M6 6l12 12"/></svg>';

const BLOCKING_OVERLAY_SEL =
  '.fx-modal.is-open, .fx-mom-modal-mask.is-open, .fx-mom-sheet-mask.is-open';
const LIGHTBOX_OPEN_SEL = '.fx-mom-lightbox.is-open';
const ALL_OVERLAY_SEL =
  `${BLOCKING_OVERLAY_SEL}, ${LIGHTBOX_OPEN_SEL}, .fx-hdr-popover.is-open, #cg-viewer.open`;

let overlaySeq = 0;
let registeredCloseEmoji = null;
let registeredCloseMention = null;

function markOpened($el) {
  if ($el?.length && $el[0]) {
    $el[0].dataset.fxOverlaySeq = String(++overlaySeq);
  }
}

function emitClosed($el) {
  if (!$el?.length) return;
  try {
    $el.trigger('fx:closed');
  } catch { /* ignore */ }
}

/** 同步主面板「右上角菜单已展开」标记，屏蔽底层元素悬停与误触高亮 */
function syncPopoverPanelState() {
  const p$ = getJQ();
  if (!p$) return;
  p$('#fx-main-panel').toggleClass('fx-has-popover-open', p$('.fx-hdr-popover.is-open').length > 0);
}

/** 关闭指定顶栏气泡菜单（支持收起动画或立即隐藏） */
export function closeHdrPopover($pop, immediate = false) {
  if (!$pop || !$pop.length) return;
  const el = $pop[0];
  if (el._fxPopCloseTimer) {
    clearTimeout(el._fxPopCloseTimer);
    el._fxPopCloseTimer = null;
  }
  if (immediate) {
    $pop.removeClass('is-open is-closing');
    syncPopoverPanelState();
    return;
  }
  if (!$pop.hasClass('is-open')) return;
  $pop.removeClass('is-open').addClass('is-closing');
  syncPopoverPanelState();
  el._fxPopCloseTimer = setTimeout(() => {
    el._fxPopCloseTimer = null;
    $pop.removeClass('is-closing');
  }, 205);
}

/** 关闭全部顶栏气泡菜单 */
export function closeAllHdrPopovers(immediate = false) {
  const p$ = getJQ();
  if (!p$) return;
  p$('.fx-hdr-popover').each(function () {
    closeHdrPopover(p$(this), immediate);
  });
}

/** 切换顶栏右上角气泡菜单，并动态对齐箭头至触发按钮正下方中心 */
export function toggleHdrPopover($pop, $triggerBtn) {
  const p$ = getJQ();
  if (!p$ || !$pop || !$pop.length || !$triggerBtn || !$triggerBtn.length) return;
  const isOpen = $pop.hasClass('is-open');

  p$('.fx-hdr-popover').each(function () {
    if (this !== $pop[0]) closeHdrPopover(p$(this), false);
  });

  if (isOpen) {
    closeHdrPopover($pop, false);
    return;
  }

  const el = $pop[0];
  if (el._fxPopCloseTimer) {
    clearTimeout(el._fxPopCloseTimer);
    el._fxPopCloseTimer = null;
  }

  const $hdr = $triggerBtn.closest('.fx-header-main');
  if ($hdr.length && $triggerBtn[0].getBoundingClientRect) {
    const hdrRect = $hdr[0].getBoundingClientRect();
    const btnRect = $triggerBtn[0].getBoundingClientRect();
    if (hdrRect.width > 0 && btnRect.width > 0) {
      const centerFromRight = hdrRect.right - (btnRect.left + btnRect.width / 2);
      const popRight = Math.max(8, Math.min(72, Math.round(centerFromRight - 22)));
      const arrowRight = Math.max(10, Math.round(centerFromRight - popRight - 6));
      el.style.setProperty('--pop-right', `${popRight}px`);
      el.style.setProperty('--arrow-right', `${arrowRight}px`);
    }
  }

  $pop.removeClass('is-closing').addClass('is-open');
  markOpened($pop);
  syncPopoverPanelState();
}

/** 以统一丝滑缩放淡入动效打开终端弹窗（兼容 .fx-modal 与 .fx-mom-modal-mask） */
export function openFxModal(target) {
  const p$ = getJQ();
  if (!p$) return;
  const $m = typeof target === 'string' ? p$(target) : p$(target);
  if (!$m.length) return;
  const el = $m[0];
  if (el._fxModalCloseTimer) {
    clearTimeout(el._fxModalCloseTimer);
    el._fxModalCloseTimer = null;
  }
  if ($m.hasClass('fx-modal')) {
    $m.css('display', 'flex');
    void el.offsetHeight;
  }
  $m.addClass('is-open');
  markOpened($m);
}

/** 以统一丝滑缩放淡出动效关闭终端弹窗（可选淡出后销毁动态节点） */
export function closeFxModal(target, { remove = false } = {}) {
  const p$ = getJQ();
  if (!p$) return;
  const $m = typeof target === 'string' ? p$(target) : p$(target);
  if (!$m.length) return;
  const el = $m[0];
  if (el._fxModalCloseTimer) {
    clearTimeout(el._fxModalCloseTimer);
    el._fxModalCloseTimer = null;
  }
  $m.removeClass('is-open');
  emitClosed($m);
  const shouldRemove = remove || el.dataset.fxDynamic === '1';
  if (shouldRemove) {
    el._fxModalCloseTimer = setTimeout(() => {
      el._fxModalCloseTimer = null;
      $m.remove();
    }, 260);
  }
}

/** 创建并打开设置风动态弹窗，统一样板外壳与关闭逻辑 */
export function createDynamicModal({
  id,
  title,
  bodyHtml = '',
  footerHtml = '',
  maxWidth = '',
  extraClass = '',
  onClose = null,
}) {
  const p$ = getJQ();
  if (!p$ || !id) return null;
  p$(`#${id}`).remove();
  const theme = p$('#fx-main-panel').attr('data-theme') || 'light';
  const styleAttr = maxWidth ? ` style="max-width:${escHtml(maxWidth)};"` : '';
  const clsAttr = extraClass ? ` ${escHtml(extraClass)}` : '';
  const footerBlock = footerHtml
    ? `<div class="fx-modal-footer fx-set-foot" style="justify-content:flex-end;">${footerHtml}</div>`
    : '';

  p$('#fx-main-panel').append(
    `<div class="fx-modal fx-set-scope${clsAttr}" id="${escHtml(id)}" data-theme="${escHtml(theme)}" data-fx-dynamic="1">` +
      `<div class="fx-modal-content fx-set-shell"${styleAttr}>` +
        `<button type="button" class="fx-prof-close" data-close-fx-modal="1" title="关闭" aria-label="关闭">${CLOSE_X_SVG}</button>` +
        `<div class="fx-set-head"><span class="rule"></span><div class="ttl"><h3>${escHtml(title)}</h3></div><span class="rule"></span></div>` +
        `<div class="fx-modal-body fx-set-body">${bodyHtml}</div>` +
        footerBlock +
      `</div>` +
    `</div>`
  );

  const $m = p$(`#${id}`);
  if (typeof onClose === 'function') {
    $m.on('fx:closed', () => onClose($m));
  }
  openFxModal($m);
  return $m;
}

/** 打开底部 Sheet */
export function openFxSheet(target) {
  const p$ = getJQ();
  if (!p$) return;
  const $s = typeof target === 'string' ? p$(target) : p$(target);
  if (!$s.length) return;
  $s.addClass('is-open');
  markOpened($s);
}

/** 关闭底部 Sheet */
export function closeFxSheet(target) {
  const p$ = getJQ();
  if (!p$) return;
  const $s = typeof target === 'string' ? p$(target) : p$(target);
  if (!$s.length) return;
  if ($s.hasClass('is-open')) {
    $s.removeClass('is-open');
    emitClosed($s);
  }
}

export function isFxSheetOpen(target) {
  const p$ = getJQ();
  if (!p$) return false;
  const $s = typeof target === 'string' ? p$(target) : p$(target);
  return Boolean($s.length && $s.hasClass('is-open'));
}

/** 当前是否存在任何阻断性浮层（Modal / Sheet / Lightbox，不含轻量 Popover） */
export function hasBlockingOverlay() {
  const p$ = getJQ();
  if (!p$) return false;
  return Boolean(p$(`${BLOCKING_OVERLAY_SEL}, ${LIGHTBOX_OPEN_SEL}`).length);
}

/** 当前是否存在任意可见浮层（供一级 Tab 滑动手势统一拦截） */
export function hasAnyOpenOverlay() {
  const p$ = getJQ();
  if (!p$) return false;
  if (p$(ALL_OVERLAY_SEL).length) return true;
  if (p$('#fx-emoji-panel').is(':visible') || p$('#fx-mention-panel').is(':visible')) return true;
  return false;
}

/** 关闭当前最上层的一个浮层；成功关闭返回 true */
export function closeTopOverlay({ includeTransient = false } = {}) {
  const p$ = getJQ();
  if (!p$) return false;

  const $lb = p$(LIGHTBOX_OPEN_SEL);
  if ($lb.length) {
    $lb.last().removeClass('is-open');
    return true;
  }

  const blocking = p$(BLOCKING_OVERLAY_SEL).toArray();
  if (blocking.length) {
    blocking.sort((a, b) => {
      const sa = Number(a.dataset?.fxOverlaySeq || 0);
      const sb = Number(b.dataset?.fxOverlaySeq || 0);
      return sa - sb;
    });
    const topEl = blocking[blocking.length - 1];
    const $top = p$(topEl);
    if ($top.hasClass('fx-mom-sheet-mask')) {
      closeFxSheet($top);
    } else {
      closeFxModal($top, { remove: topEl.dataset?.fxDynamic === '1' });
    }
    return true;
  }

  if (!includeTransient) return false;
  if (p$('#fx-emoji-panel').is(':visible')) {
    if (registeredCloseEmoji) registeredCloseEmoji(false);
    else p$('#fx-emoji-panel').fadeOut(130);
    return true;
  }
  if (p$('#fx-mention-panel').is(':visible')) {
    if (registeredCloseMention) registeredCloseMention();
    else p$('#fx-mention-panel').hide();
    return true;
  }
  if (p$('.fx-hdr-popover.is-open').length) {
    closeAllHdrPopovers(false);
    return true;
  }
  return false;
}

/** 注册全终端统一的浮层关闭、外部点击收起与 Escape 拦截 */
export function bindGlobalOverlayHandlers(disposables, { closeEmojiPanel = null, closeMentionPanel = null } = {}) {
  const p$ = getJQ();
  const doc = getHostDoc();
  if (!p$) return;
  registeredCloseEmoji = closeEmojiPanel;
  registeredCloseMention = closeMentionPanel;

  const $panel = p$('#fx-main-panel');

  $panel
    .on('click', '[data-popover-target]', function (e) {
      e.stopPropagation();
      const targetSel = p$(this).attr('data-popover-target');
      if (targetSel) toggleHdrPopover(p$(targetSel), p$(this));
    })
    .on('click', '.fx-hdr-popover .fx-popover-item', function () {
      closeHdrPopover(p$(this).closest('.fx-hdr-popover'), false);
    })
    .on('click', '[data-close-fx-modal], [data-close-mom-modal]', function (e) {
      e.stopPropagation();
      const $m = p$(this).closest('.fx-modal, .fx-mom-modal-mask');
      if ($m.length) closeFxModal($m);
    })
    .on('click', '[data-close-fx-sheet]', function (e) {
      e.stopPropagation();
      const $s = p$(this).closest('.fx-mom-sheet-mask');
      if ($s.length) closeFxSheet($s);
    })
    .on('click', '[data-close-lightbox]', function (e) {
      e.stopPropagation();
      p$(this).closest('.fx-mom-lightbox').removeClass('is-open');
    })
    .on('click', '.fx-modal, .fx-mom-modal-mask, .fx-mom-sheet-mask, .fx-mom-lightbox', function (e) {
      if (e.target !== this) return;
      const $self = p$(this);
      if ($self.hasClass('fx-mom-lightbox')) {
        $self.removeClass('is-open');
      } else if ($self.hasClass('fx-mom-sheet-mask')) {
        closeFxSheet($self);
      } else {
        closeFxModal($self);
      }
    });

  if (doc && disposables) {
    disposables.listen(
      doc,
      'click',
      (ev) => {
        if (!p$('.fx-hdr-popover.is-open').length) return;
        if (p$(ev.target).closest('.fx-hdr-popover, [data-popover-target]').length) return;
        closeAllHdrPopovers(false);
        ev.preventDefault();
        ev.stopPropagation();
      },
      true
    );

    disposables.listen(doc, 'keydown', (ev) => {
      if (ev.key !== 'Escape') return;
      if (!p$('#fx-main-panel').is(':visible')) return;
      if (p$('#cg-viewer').hasClass('open')) return;
      if (closeTopOverlay({ includeTransient: true })) {
        ev.preventDefault();
        ev.stopPropagation();
      }
    });
  }
}

/** 顶栏可展开搜索条统一绑定器（展开/收起/互斥 Popover/延迟聚焦/清空同步） */
export function bindToggleSearchBar({
  btnSel,
  barSel,
  inputSel,
  clearSel,
  focusDelay = 120,
  onSearch = null,
  onToggle = null,
}) {
  const p$ = getJQ();
  if (!p$) return;
  const $panel = p$('#fx-main-panel');

  const syncClear = () => {
    p$(clearSel).toggle(Boolean(p$(inputSel).val()));
  };

  $panel.on('click', btnSel, (e) => {
    e.stopPropagation();
    closeAllHdrPopovers(false);
    const $bar = p$(barSel);
    const willOpen = !$bar.hasClass('is-open');
    $bar.toggleClass('is-open', willOpen);
    p$(btnSel).toggleClass('is-active', willOpen);
    if (typeof onToggle === 'function') onToggle(willOpen);
    if (willOpen) {
      setTimeout(() => {
        try { p$(inputSel)[0]?.focus(); } catch { /* ignore */ }
      }, focusDelay);
    } else {
      const $inp = p$(inputSel);
      const hadVal = Boolean($inp.val());
      $inp.val('');
      p$(clearSel).hide();
      if (hadVal && typeof onSearch === 'function') onSearch('');
    }
  });

  $panel.on('input', inputSel, function () {
    syncClear();
    if (typeof onSearch === 'function') onSearch(String(this.value || ''));
  });

  $panel.on('click', clearSel, () => {
    const $inp = p$(inputSel);
    $inp.val('');
    syncClear();
    if (typeof onSearch === 'function') onSearch('');
    try { $inp[0]?.focus(); } catch { /* ignore */ }
  });
}
