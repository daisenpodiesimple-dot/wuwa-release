/**
 * @file ui/shell/shell-header.js
 * @description 终端顶部栏（.fx-header）统一控制器：标题与跑马灯副标题、返回钩子、动态操作槽位与沉浸透明态
 */

import { escHtml } from '../../../../shared/utils/dom.js';
import { getHostWin, getJQ } from '../../core/host-env.js';
import { registerRuntimeResettable } from '../../core/services/store-kit.js';
import { syncPanelHeaderHeight } from '../kit/media.js';
import { armAnimClassCleanup } from '../kit/anim-cleanup.js';
import { isPanelShown } from './pc-window-morph.js';

const DEFAULT_CTX_HDR_BTNS_SEL =
  '#fx-header-sign, #fx-back-btn, #fx-header-search-btn, #fx-header-plus-btn, ' +
  '#cg-header-search-btn, #cg-header-plus-btn, #fx-chat-more-btn, ' +
  '#fx-moments-search-btn, #fx-moments-plus-btn, #fx-forum-search-btn, #fx-forum-plus-btn, #fx-bounty-more-btn, #fx-oracle-settings-btn';

const IMMERSIVE_CLASSES = 'fx-moments-immersive fx-moments-scrolled fx-forum-immersive fx-forum-scrolled fx-forum-in-detail';

const hdr = {
  onBackOverride: null,
  actionHandlers: new Map(),
  marqueeTimer: null,
  marqueeRaf: 0,
  titleRaf: 0,
  subtitleRaf: 0,
  transRaf1: 0,
  transRaf2: 0,
  boundPanel: null,
};

function rafFns() {
  const hw = getHostWin();
  return {
    raf: hw?.requestAnimationFrame || globalThis.requestAnimationFrame || ((fn) => setTimeout(fn, 16)),
    caf: hw?.cancelAnimationFrame || globalThis.cancelAnimationFrame || clearTimeout,
  };
}

function clearMarqueeTimer() {
  if (hdr.marqueeTimer) { clearTimeout(hdr.marqueeTimer); hdr.marqueeTimer = null; }
  if (hdr.marqueeRaf) {
    try { rafFns().caf(hdr.marqueeRaf); } catch { /* ignore */ }
    hdr.marqueeRaf = 0;
  }
}

function clearTransRafs() {
  const { caf } = rafFns();
  if (hdr.titleRaf) { try { caf(hdr.titleRaf); } catch { /* ignore */ } hdr.titleRaf = 0; }
  if (hdr.subtitleRaf) { try { caf(hdr.subtitleRaf); } catch { /* ignore */ } hdr.subtitleRaf = 0; }
  if (hdr.transRaf1) { try { caf(hdr.transRaf1); } catch { /* ignore */ } hdr.transRaf1 = 0; }
  if (hdr.transRaf2) { try { caf(hdr.transRaf2); } catch { /* ignore */ } hdr.transRaf2 = 0; }
}

/** 测量并刷新 #fx-header-sign 溢出跑马灯状态 */
export function syncHeaderMarquee({ immediate = false } = {}) {
  clearMarqueeTimer();
  const p$ = getJQ();
  const $sign = p$ ? p$('#fx-header-sign') : null;
  const el = $sign?.[0];
  if (!el) return;

  const raw = el.dataset?.fxSignRaw !== undefined ? el.dataset.fxSignRaw : String($sign.text() || '');
  if (!raw) { $sign.text('').removeClass('fx-marquee').hide(); return; }
  if (el.dataset) el.dataset.fxSignRaw = raw;
  $sign.text(raw).show().removeClass('fx-marquee');
  const applyOverflow = () => {
    hdr.marqueeRaf = 0;
    hdr.marqueeTimer = null;
    if (!el.isConnected || el.dataset?.fxSignRaw !== raw) return;
    if (el.scrollWidth > el.clientWidth + 2) {
      $sign
        .html(`<div class="fx-marquee-content"><span>${escHtml(raw)}</span><span class="fx-marquee-gap">${escHtml(raw)}</span></div>`)
        .addClass('fx-marquee');
    }
  };
  if (immediate) { applyOverflow(); return; }
  const { raf } = rafFns();
  if (typeof raf === 'function') hdr.marqueeRaf = raf(applyOverflow);
  else hdr.marqueeTimer = setTimeout(applyOverflow, 16);
}

/** 更新顶部主标题文字（支持视图切换淡入） */
export function setHeaderTitle(title, { hideTitle = false, animate = false } = {}) {
  const p$ = getJQ();
  const $t = p$ ? p$('#fx-header-title') : null;
  if (!$t?.length) return;
  const $sign = p$('#fx-header-sign');
  const prevTitle = $t.text();
  const nextTitle = hideTitle ? '' : String(title ?? '');

  $t.text(nextTitle).removeClass('fx-title-swap');
  $sign.removeClass('fx-title-swap');
  if (animate && !hideTitle && prevTitle !== nextTitle) {
    const { raf, caf } = rafFns();
    if (hdr.titleRaf) { try { caf(hdr.titleRaf); } catch { /* ignore */ } hdr.titleRaf = 0; }
    hdr.titleRaf = raf(() => {
      hdr.titleRaf = 0;
      if (!$t[0]?.isConnected) return;
      $t.addClass('fx-title-swap');
      armAnimClassCleanup($t[0], 'fx-title-swap', 320);
      if (isPanelShown($sign)) { $sign.addClass('fx-title-swap'); armAnimClassCleanup($sign[0], 'fx-title-swap', 320); }
    });
  }
}

/** 更新顶部副标题 / 个性签名栏并自动处理溢出跑马灯 */
export function setHeaderSubtitle(subtitle, { show = true, animate = false, immediate = false } = {}) {
  const p$ = getJQ();
  const $sign = p$ ? p$('#fx-header-sign') : null;
  const el = $sign?.[0];
  if (!el) return;

  if (!show || subtitle === null || subtitle === false || subtitle === '') {
    clearMarqueeTimer();
    if (el.dataset) el.dataset.fxSignRaw = '';
    $sign.text('').removeClass('fx-marquee fx-title-swap').hide();
    return;
  }
  if (el.dataset) el.dataset.fxSignRaw = String(subtitle);
  syncHeaderMarquee({ immediate });
  if (animate) {
    $sign.removeClass('fx-title-swap');
    const { raf, caf } = rafFns();
    if (hdr.subtitleRaf) { try { caf(hdr.subtitleRaf); } catch { /* ignore */ } hdr.subtitleRaf = 0; }
    hdr.subtitleRaf = raf(() => {
      hdr.subtitleRaf = 0;
      if (el.isConnected && el.dataset?.fxSignRaw) { $sign.addClass('fx-title-swap'); armAnimClassCleanup(el, 'fx-title-swap', 320); }
    });
  }
}

function renderDynamicActions(p$, actions) {
  const $right = p$('#fx-main-panel .fx-header-right');
  $right.find('.fx-hdr-dyn-btn').remove();
  hdr.actionHandlers.clear();
  if (!$right.length || !Array.isArray(actions) || !actions.length) return;
  const $floatClose = p$('#fx-float-close-btn');
  for (const act of actions) {
    if (!act?.id) continue;
    const id = String(act.id);
    const $btn = p$('<button>').attr({
      type: 'button',
      class: ['fx-hdr-icon-btn', 'fx-hdr-dyn-btn', act.className || ''].filter(Boolean).join(' '),
      id, 'data-hdr-action': id, title: act.title || '', 'aria-label': act.ariaLabel || act.title || id,
    });
    if (act.popoverTarget) $btn.attr('data-popover-target', String(act.popoverTarget));
    if (act.iconHtml) $btn.html(String(act.iconHtml));
    const { handler } = act;
    if (typeof handler === 'function') hdr.actionHandlers.set(id, handler);
    if ($floatClose.length) $floatClose.before($btn);
    else $right.append($btn);
  }
}

/** 统一更新顶部栏完整状态（标题、副标题、返回键、按钮槽位、沉浸透明态与高度变量） */
export function setHeaderState(state = {}) {
  const p$ = getJQ();
  const $panel = p$ ? p$('#fx-main-panel') : null;
  if (!$panel?.length) return;

  if (state.theme === 'dark' || state.theme === 'light') $panel.attr('data-theme', state.theme);
  const wasImmersiveCls = $panel.hasClass('fx-moments-immersive') ? 'fx-moments-immersive' : $panel.hasClass('fx-forum-immersive') ? 'fx-forum-immersive' : '';
  const nextImmersive = state.immersiveCls || (state.transparent ? 'fx-forum-immersive' : '');
  const suppressTrans = state.suppressTransition !== undefined ? Boolean(state.suppressTransition) : wasImmersiveCls !== nextImmersive;

  if (suppressTrans) { clearTransRafs(); $panel.addClass('fx-no-hdr-trans'); }
  $panel.removeClass(`${IMMERSIVE_CLASSES} fx-me-seamless fx-rp-detail-hdr`);
  if (nextImmersive) $panel.addClass(nextImmersive);
  if (state.panelCls) $panel.addClass(state.panelCls);
  if (typeof state.inNarrowHeader === 'boolean') $panel.toggleClass('fx-in-chat', state.inNarrowHeader);

  hdr.onBackOverride = typeof state.onBack === 'function' ? state.onBack : null;
  p$(state.allBtnSelector || DEFAULT_CTX_HDR_BTNS_SEL).hide();

  const visibleBtns = Array.isArray(state.visibleSelectors) ? state.visibleSelectors : [];
  for (const sel of visibleBtns) {
    if (sel === '#fx-header-sign') p$('#fx-header-sign').show();
    else p$(sel).css('display', 'inline-flex');
  }
  if (typeof state.showBack === 'boolean') p$('#fx-back-btn').css('display', state.showBack ? 'inline-flex' : 'none');
  renderDynamicActions(p$, state.actions);
  if (Array.isArray(state.searchPair) && state.searchPair.length >= 2) {
    p$(state.searchPair[0]).toggleClass('is-active', p$(state.searchPair[1]).hasClass('is-open'));
  }
  if (state.title !== undefined || state.hideTitle !== undefined) {
    setHeaderTitle(state.title ?? '', { hideTitle: Boolean(state.hideTitle), animate: Boolean(state.animateTitle) && !suppressTrans });
  }
  if (state.subtitle !== undefined) {
    setHeaderSubtitle(state.subtitle, { animate: Boolean(state.animateTitle) && !suppressTrans, immediate: Boolean(state.immediateMarquee) });
  } else if (visibleBtns.includes('#fx-header-sign') && state.animateTitle && !suppressTrans) {
    const $sign = p$('#fx-header-sign');
    $sign.addClass('fx-title-swap');
    armAnimClassCleanup($sign[0], 'fx-title-swap', 320);
  }

  syncPanelHeaderHeight();
  if (suppressTrans) {
    const { raf } = rafFns();
    hdr.transRaf1 = raf(() => {
      hdr.transRaf1 = 0;
      hdr.transRaf2 = raf(() => { hdr.transRaf2 = 0; $panel.removeClass('fx-no-hdr-trans'); });
    });
  }
}

/** 执行当前顶栏注册的自定义返回回调（未设置或返回 false 时交由路由栈回退） */
export function invokeHeaderBackOverride() {
  return typeof hdr.onBackOverride === 'function' && hdr.onBackOverride() !== false;
}

/** 重置顶部栏状态、清空动态按钮与挂起定时器 */
export function resetHeader() {
  clearMarqueeTimer();
  clearTransRafs();
  hdr.onBackOverride = null;
  hdr.actionHandlers.clear();
  const p$ = getJQ();
  const $panel = p$ ? p$('#fx-main-panel') : null;
  if (!$panel?.length) return;
  $panel.removeClass(`${IMMERSIVE_CLASSES} fx-me-seamless fx-rp-detail-hdr fx-in-chat fx-no-hdr-trans`);
  $panel.find('.fx-header-right .fx-hdr-dyn-btn').remove();
  p$('#fx-header-title').text('飞讯').removeClass('fx-title-swap');
  const $sign = p$('#fx-header-sign');
  if ($sign[0]?.dataset) $sign[0].dataset.fxSignRaw = '';
  $sign.text('').removeClass('fx-marquee fx-title-swap').hide();
}

/** 绑定顶部栏动态按钮委托事件（零内联事件）与运行时重置清理 */
export function bindShellHeader(disposables) {
  const p$ = getJQ();
  const panelEl = p$ ? p$('#fx-main-panel')[0] : null;
  if (!panelEl || hdr.boundPanel === panelEl || !disposables) return;
  hdr.boundPanel = panelEl;
  disposables.listen(panelEl, 'click', (ev) => {
    const btn = ev.target?.closest?.('.fx-hdr-dyn-btn[data-hdr-action]');
    if (!btn || !panelEl.contains(btn)) return;
    const handler = hdr.actionHandlers.get(btn.getAttribute('data-hdr-action') || '');
    if (typeof handler === 'function') { ev.stopPropagation(); handler(ev, btn); }
  });
  disposables.add(() => { hdr.boundPanel = null; resetHeader(); });
}

registerRuntimeResettable('terminal:shell-header', () => resetHeader());
