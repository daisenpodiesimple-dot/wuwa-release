/**
 * @file desktop-chat.js
 * @description 桌面飞讯双栏 / 微信 PC 经典三栏联系人列表折叠与拖宽，手机与伴随模式沿用单页布局。
 */
import { safeLocalStorage } from '../../core/host-env.js';
import { fxPreloadImages } from '../../core/image-cache.js';
import { uiHooks, uiState } from '../../core/state.js';
import { syncPaymentTile } from '../chat-composer-ui.js';
import { isPcCompactMode } from './pc-companion.js';
import { bindPcInfoDrawer, syncPcInfoDrawer } from './pc-chat-info-drawer.js';
import { bindPcComposerResize, syncPcComposerResize } from './pc-composer-resize.js';

export const COL2_DEFAULT_W = 256;
export const COL2_MIN_W = 216;
export const COL2_MAX_W = 340;
export const COL3_MIN_W = 440;
export const PC_LIST_COLLAPSED_LS = 'wuwa.fx.pcListCollapsed';
const COLLAPSE_DRAG_THRESHOLD = 150;

function readListCollapsedPref() {
  try { return safeLocalStorage()?.getItem(PC_LIST_COLLAPSED_LS) === '1'; } catch { return false; }
}
function writeListCollapsedPref(collapsed) {
  try { safeLocalStorage()?.setItem(PC_LIST_COLLAPSED_LS, collapsed ? '1' : '0'); } catch { /* ignore */ }
}

/** 限制 Col 2 联系人列表宽度（216px ~ 340px，且尽量保留 Col 3 >= 440px） */
export function clampContactListWidth(width, containerWidth = 0) {
  const numeric = Number(width);
  const base = Number.isFinite(numeric) ? numeric : COL2_DEFAULT_W;
  const maxByContainer = containerWidth >= COL2_MIN_W + COL3_MIN_W
    ? Math.min(COL2_MAX_W, containerWidth - COL3_MIN_W)
    : COL2_MAX_W;
  return Math.round(Math.min(maxByContainer, Math.max(COL2_MIN_W, base)));
}

function syncToggleButtonsAria(panel, expanded) {
  for (const btn of panel?.querySelectorAll?.('[data-action="pc-list-toggle"]') || []) {
    btn.setAttribute('aria-expanded', String(Boolean(expanded)));
    const lbl = expanded ? '收起联系人列表' : '展开联系人列表';
    btn.setAttribute('title', lbl);
    btn.setAttribute('aria-label', lbl);
    btn.classList?.toggle?.('is-collapsed', !expanded);
  }
}

// 宽度跟随当前浮窗，支持 216–340px 拖拽、折叠收起与 768–899px 滑出抽屉。
export function bindContactDivider(store, panel) {
  const pages = panel?.querySelector?.('.fx-thread-pages');
  const grip = pages?.querySelector('.fx-divider');
  if (!grip) return;
  const list = pages.querySelector('#fx-view-list');
  const search = pages.querySelector('#fx-list-search-bar');
  let start = COL2_DEFAULT_W;
  let offset = 0;

  const isMid = () => panel.classList.contains('fx-pc-mid');
  const isCollapsed = () => pages.classList.contains('fx-list-collapsed');
  const isDrawerOpen = () => pages.classList.contains('fx-drawer-open');

  function setCollapsed(collapsed) {
    if (isMid()) {
      pages.classList.remove('fx-list-collapsed');
      pages.classList.toggle('fx-drawer-open', !collapsed);
      syncToggleButtonsAria(panel, !collapsed);
      return;
    }
    pages.classList.remove('fx-drawer-open');
    pages.classList.toggle('fx-list-collapsed', Boolean(collapsed));
    writeListCollapsedPref(Boolean(collapsed));
    syncToggleButtonsAria(panel, !collapsed);
  }

  function resize(width, collapsed) {
    setCollapsed(Boolean(collapsed));
    if (!collapsed && width) {
      const nextW = clampContactListWidth(width, pages.clientWidth || 0);
      pages.style.setProperty('--fx-left', `${nextW}px`);
    }
    const pct = pages.clientWidth > 0 ? Math.round((100 * (list?.offsetWidth || 0)) / pages.clientWidth) : 0;
    grip.setAttribute('aria-valuenow', String(pct));
  }

  const toggle = () => {
    if (isMid()) setCollapsed(isDrawerOpen());
    else resize(0, !isCollapsed());
  };

  const stopResizing = () => pages.classList.remove('fx-col-resizing');
  store.listen(grip, 'pointerdown', (e) => {
    if (e.button || !e.isPrimary || isMid()) return;
    start = list?.offsetWidth || COL2_DEFAULT_W;
    offset = e.clientX - start;
    pages.classList.add('fx-col-resizing');
    grip.setPointerCapture?.(e.pointerId);
  });
  store.listen(grip, 'pointermove', (e) => {
    if (!grip.hasPointerCapture?.(e.pointerId)) return;
    const width = e.clientX - offset;
    const fold = width < COLLAPSE_DRAG_THRESHOLD;
    resize(fold ? start : width, fold);
  });
  store.listen(grip, 'pointerup', stopResizing);
  store.listen(grip, 'pointercancel', stopResizing);
  store.listen(grip, 'dblclick', toggle);
  store.listen(grip, 'keydown', (e) => {
    if (e.key === 'Enter' || e.key === ' ') toggle();
    else if (e.key === 'ArrowLeft') {
      const curW = list?.offsetWidth || COL2_DEFAULT_W;
      resize(curW - 20, curW <= COL2_MIN_W);
    } else if (e.key === 'ArrowRight') {
      const curW = isCollapsed() ? COL2_MIN_W : (list?.offsetWidth || COL2_DEFAULT_W) + 20;
      resize(curW, false);
    } else return;
    e.preventDefault();
  });

  store.listen(panel, 'click', (ev) => {
    const toggleBtn = ev.target?.closest?.('[data-action="pc-list-toggle"]');
    if (toggleBtn && panel.contains(toggleBtn)) {
      ev.stopPropagation();
      toggle();
      return;
    }
    if (isMid() && isDrawerOpen()) {
      const inList = ev.target?.closest?.('#fx-view-list');
      const hitContact = ev.target?.closest?.('#fx-contact-container .fx-contact-item');
      if (hitContact || !inList) setCollapsed(true);
    }
  });

  const searchInput = search?.querySelector?.('#fx-search-input');
  if (searchInput) {
    store.listen(searchInput, 'focus', () => {
      if (isCollapsed() && panel.classList.contains('fx-split')) setCollapsed(false);
    });
  }
  syncToggleButtonsAria(panel, !isMid() && !isCollapsed());
  bindPcInfoDrawer(store, panel);
  bindPcComposerResize(store, panel);
}

/** 若桌面分栏处于联系人折叠或中屏抽屉关闭态，展开联系人栏并返回 true */
export function expandSplitContactList(panel) {
  const pages = panel?.querySelector?.('.fx-thread-pages');
  if (!pages || !panel?.classList?.contains?.('fx-split')) return false;
  if (panel.classList.contains('fx-pc-mid')) {
    if (pages.classList.contains('fx-drawer-open')) return false;
    pages.classList.remove('fx-list-collapsed');
    pages.classList.add('fx-drawer-open');
    syncToggleButtonsAria(panel, true);
    return true;
  }
  if (!pages.classList.contains('fx-list-collapsed')) return false;
  pages.classList.remove('fx-list-collapsed');
  writeListCollapsedPref(false);
  syncToggleButtonsAria(panel, true);
  return true;
}

function placeSplitBackInWinLeft(pages, back) {
  if (!back) return;
  const winLeft = pages.querySelector('#fx-pc-win-left');
  if (winLeft) {
    if (winLeft.firstChild === back) return;
    if (typeof winLeft.prepend === 'function') { winLeft.prepend(back); return; }
    if (typeof winLeft.insertBefore === 'function') { winLeft.insertBefore(back, winLeft.firstChild || null); return; }
  }
  const anchor = pages.querySelector('#fx-pc-list-expand') || pages.querySelector('.fx-window-title');
  anchor?.before?.(back);
}

export function syncDesktopChat(panel, desktop) {
  const pages = panel?.querySelector?.('.fx-thread-pages');
  if (!pages) return false;
  const find = (sel) => pages.querySelector(sel);
  const splitAllowed = Boolean(desktop && !isPcCompactMode(panel, true));
  const chat = splitAllowed && !!find('#fx-view-chat.active');
  const split = chat || (splitAllowed && !!find('#fx-view-list.active'));
  panel.classList.toggle('fx-has-chat-return', Boolean(uiState.chatReturnTarget));
  const changed = panel.classList.contains('fx-split') !== split;
  if (changed) {
    panel.classList.toggle('fx-split', split);
    // 移动原按钮，保留已有事件和弹出菜单，离开飞讯或进入紧凑模式时还原。
    const search = find('#fx-list-search-bar');
    const plus = find('#fx-header-plus-btn');
    const back = find('#fx-back-btn');
    const listToggle = search?.querySelector?.('#fx-pc-list-toggle');
    if (split) {
      placeSplitBackInWinLeft(pages, back);
      if (listToggle) listToggle.before(plus);
      else search?.appendChild?.(plus);
      if (!panel.classList.contains('fx-pc-mid') && readListCollapsedPref()) {
        pages.classList.add('fx-list-collapsed');
        syncToggleButtonsAria(panel, false);
      } else {
        syncToggleButtonsAria(panel, !panel.classList.contains('fx-pc-mid'));
      }
    } else {
      pages.classList.remove('fx-list-collapsed', 'fx-drawer-open', 'fx-info-drawer-open', 'fx-col-resizing');
      if (back && !panel.classList.contains('fx-pc-unified-bar')) find('.fx-header-left')?.appendChild?.(back);
      find('#cg-header-search-btn')?.before?.(plus);
      if (find('#fx-search-input')?.value) search?.classList?.add?.('is-open');
    }
    const popover = find('#fx-plus-popover');
    if (popover) (split ? search : find('.fx-header-main'))?.appendChild?.(popover);
    const plusGrid = find('.fx-plus-grid');
    if (plusGrid) (split ? find('.fx-input-area') : find('.fx-plus-drawer-inner'))?.appendChild?.(plusGrid);
    const emojiBtn = find('#fx-emoji-toggle');
    if (emojiBtn) {
      if (split && plusGrid) {
        if (typeof plusGrid.insertBefore === 'function') plusGrid.insertBefore(emojiBtn, plusGrid.firstChild || null);
        else if (typeof plusGrid.prepend === 'function') plusGrid.prepend(emojiBtn);
        else plusGrid.appendChild?.(emojiBtn);
      } else {
        find('.fx-input-box')?.appendChild?.(emojiBtn);
      }
    }
  }
  const key = chat ? uiState.currentChatChar : '';
  if (key && pages.dataset.chat !== key) {
    syncPaymentTile(pages, key);
    uiHooks.buildContactList?.();
  }
  if ((changed && split) || (key && pages.dataset.chat !== key)) {
    fxPreloadImages();
    uiHooks.applyLiveAvatarSrc?.();
  }
  pages.dataset.chat = key || '';
  syncPcInfoDrawer(panel, splitAllowed);
  syncPcComposerResize(panel, splitAllowed);
  return changed;
}
