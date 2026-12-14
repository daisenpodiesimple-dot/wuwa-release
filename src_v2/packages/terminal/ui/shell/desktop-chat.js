/**
 * @file desktop-chat.js
 * @description 桌面飞讯双栏与手机单页共用同一套导航、联系人和会话。
 */
import { uiHooks, uiState } from '../../core/state.js';
import { syncPaymentTile } from '../chat-composer-ui.js';

// 宽度跟随当前浮窗，收起时保留上次展开的宽度。手机端不使用这套样式。
export function bindContactDivider(store, panel) {
  const pages = panel?.querySelector?.('.fx-thread-pages');
  const grip = pages?.querySelector('.fx-divider');
  if (!grip) return;
  const list = pages.querySelector('#fx-view-list');
  const search = pages.querySelector('#fx-list-search-bar');
  let start, offset;
  const compact = () => pages.classList.contains('fx-compact');
  function resize(width, folded) {
    pages.classList.toggle('fx-compact', folded);
    if (width) pages.style.setProperty('--fx-left', Math.min(pages.clientWidth * .48, Math.max(218, width)) + 'px');
    grip.setAttribute('aria-valuenow', Math.round(100 * list.offsetWidth / pages.clientWidth));
  }
  const toggle = () => resize(0, !compact());
  store.listen(grip, 'pointerdown', e => {
    if (e.button || !e.isPrimary) return;
    start = list.offsetWidth;
    offset = e.clientX - start;
    grip.setPointerCapture(e.pointerId);
  });
  store.listen(grip, 'pointermove', e => {
    if (!grip.hasPointerCapture(e.pointerId)) return;
    const width = e.clientX - offset;
    const fold = width < (start < 100 ? 110 : 170);
    resize(fold ? (start < 100 ? 0 : start) : width, fold);
  });
  store.listen(grip, 'dblclick', toggle);
  store.listen(grip, 'keydown', e => {
    if (e.key === 'Enter') toggle();
    else if (e.key === 'ArrowLeft') resize(list.offsetWidth - 20, list.offsetWidth <= 218);
    else if (e.key === 'ArrowRight') resize(list.offsetWidth + 20, false);
    else return;
    e.preventDefault();
  });
  // 头像模式中仍可以直接搜索和打开添加菜单。
  const expand = () => { if (compact() && panel.classList.contains('fx-split')) toggle(); };
  store.listen(search.querySelector('#fx-search-input'), 'focus', expand);
  store.listen(search, 'click', expand, true);
}

export function syncDesktopChat(panel, desktop) {
  const pages = panel?.querySelector?.('.fx-thread-pages');
  if (!pages) return false;
  const find = sel => pages.querySelector(sel);
  const chat = desktop && !!find('#fx-view-chat.active');
  const split = chat || (desktop && !!find('#fx-view-list.active'));
  const changed = panel.classList.contains('fx-split') !== split;
  if (changed) {
    panel.classList.toggle('fx-split', split);
    // 移动原按钮，保留已有事件和弹出菜单，离开飞讯时还原。
    const search = find('#fx-list-search-bar');
    const plus = find('#fx-header-plus-btn');
    const back = find('#fx-back-btn');
    const close = find('#fx-float-close-btn');
    if (split) {
      find('.fx-window-title').before(back);
      find('.fx-statusbar').appendChild(close);
      search.appendChild(plus);
    } else {
      find('.fx-header-left').appendChild(back);
      find('.fx-header-right').appendChild(close);
      find('#cg-header-search-btn').before(plus);
      if (find('#fx-search-input').value) search.classList.add('is-open');
    }
    (split ? search : find('.fx-header-main')).appendChild(find('#fx-plus-popover'));
    (split ? find('.fx-input-area') : find('.fx-plus-drawer-inner')).appendChild(find('.fx-plus-grid'));
  }
  const key = chat ? uiState.currentChatChar : '';
  if (key && pages.dataset.chat !== key) {
    syncPaymentTile(pages, key);
    uiHooks.buildContactList?.();
  }
  pages.dataset.chat = key || '';
  return changed;
}
