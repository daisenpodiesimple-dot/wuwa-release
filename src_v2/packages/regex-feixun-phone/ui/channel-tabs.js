/**
 * @file channel-tabs.js
 * @description 会话顶栏控制器（单会话简洁顶条 / 多会话胶囊切换栏 + 滚轮横向滚动 + 按住拖拽 + 网格展开）
 */

import { DisposableStore, escHtml } from '../../../shared/utils/dom.js';
import { renderAvatarHtml } from './avatar-emoji.js';

/**
 * 创建会话顶栏渲染与交互控制器
 * @param {{
 *   channelHead: HTMLElement,
 *   channels: Array<{ type: 'group' | 'private', name: string, members: string[], messages: any[] }>,
 *   getActiveIdx: () => number,
 *   onSelectChannel: (nextIdx: number) => void,
 * }} options
 */
export function createChannelTabsController({
  channelHead,
  channels,
  getActiveIdx,
  onSelectChannel,
}) {
  let tabsExpanded = false;
  let tabsScrollLeft = 0;
  let headDisposables = new DisposableStore();

  function render() {
    headDisposables.dispose();
    headDisposables = new DisposableStore();

    if (channels.length === 0) {
      channelHead.innerHTML = '';
      return;
    }

    if (channels.length === 1) {
      const c = channels[0];
      const av = renderAvatarHtml(c.name, c.type === 'group', 30, 'fxp-single-av');
      const kind = c.type === 'group' ? '群聊' : '私聊';
      const sub = c.type === 'group' && c.members.length > 0
        ? `群成员：${c.members.join('、')}`
        : `与 ${c.name} 的飞讯通讯`;

      channelHead.innerHTML = `
        <div class="fxp-single-bar">
          ${av}
          <div class="fxp-single-info">
            <div class="fxp-single-name-row">
              <span class="fxp-single-name">${escHtml(c.name)}</span>
              <span class="fxp-kind-tag">${kind}</span>
            </div>
            <div class="fxp-single-sub">${escHtml(sub)}</div>
          </div>
        </div>
      `;
      return;
    }

    const activeIdx = getActiveIdx();
    const tabsHtml = channels
      .map((c, idx) => {
        const av = renderAvatarHtml(c.name, c.type === 'group', 26, 'fxp-tab-av');
        const gbadge = c.type === 'group' ? '<span class="fxp-tab-gbadge">群</span>' : '';
        return `
          <button type="button" class="fxp-tab${idx === activeIdx ? ' active' : ''}" data-idx="${idx}" title="${escHtml(c.name)}（${c.messages.length}条）" draggable="false">
            <span class="fxp-tab-av-wrap">${av}${gbadge}</span>
            <span class="fxp-tab-name">${escHtml(c.name)}</span>
            <span class="fxp-tab-cnt">${c.messages.length}</span>
          </button>
        `;
      })
      .join('');

    const expandTitle = tabsExpanded
      ? '收起会话列表'
      : `展开全部会话（共 ${channels.length} 个）`;

    channelHead.innerHTML = `
      <div class="fxp-tabs-shell${tabsExpanded ? ' is-expanded' : ''}" id="fxp-tabs-shell">
        <div class="fxp-tabs-bar" id="fxp-tabs-bar" title="按住左右拖动或滚轮切换">${tabsHtml}</div>
        <div class="fxp-tabs-expand-wrap">
          <button type="button" class="fxp-tabs-expand-btn" id="fxp-tabs-expand-btn" title="${expandTitle}">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round">
              <polyline points="6 9 12 15 18 9"/>
            </svg>
          </button>
        </div>
      </div>
    `;

    const tabsShell = document.getElementById('fxp-tabs-shell');
    const bar = document.getElementById('fxp-tabs-bar');
    const expandBtn = document.getElementById('fxp-tabs-expand-btn');

    if (expandBtn && tabsShell) {
      headDisposables.listen(expandBtn, 'click', (e) => {
        e.stopPropagation();
        if (bar && !tabsExpanded) tabsScrollLeft = bar.scrollLeft;
        tabsExpanded = !tabsExpanded;
        tabsShell.classList.toggle('is-expanded', tabsExpanded);
        expandBtn.title = tabsExpanded
          ? '收起会话列表'
          : `展开全部会话（共 ${channels.length} 个）`;
        if (bar && !tabsExpanded) {
          bar.scrollLeft = tabsScrollLeft;
        }
      });
    }

    if (!bar) return;

    if (!tabsExpanded && tabsScrollLeft > 0) {
      bar.scrollLeft = tabsScrollLeft;
    }

    headDisposables.listen(
      bar,
      'wheel',
      (ev) => {
        const e = /** @type {WheelEvent} */ (ev);
        if (tabsExpanded) return;
        if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
          bar.scrollLeft += e.deltaY;
          tabsScrollLeft = bar.scrollLeft;
          e.preventDefault();
        }
      },
      { passive: false }
    );

    let isPointerDown = false;
    let hasDragged = false;
    let startX = 0;
    let startScroll = 0;

    const detachWindowPointer = () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
    };
    headDisposables.add(detachWindowPointer);

    function onPointerMove(e) {
      if (!isPointerDown || tabsExpanded) return;
      const dx = e.clientX - startX;
      if (!hasDragged && Math.abs(dx) > 4) {
        hasDragged = true;
        bar.classList.add('is-dragging');
      }
      if (hasDragged) {
        bar.scrollLeft = startScroll - dx;
        tabsScrollLeft = bar.scrollLeft;
      }
    }

    function onPointerUp() {
      if (!isPointerDown) return;
      isPointerDown = false;
      detachWindowPointer();
      if (hasDragged) {
        bar.classList.remove('is-dragging');
        setTimeout(() => {
          hasDragged = false;
        }, 0);
      }
    }

    headDisposables.listen(bar, 'pointerdown', (ev) => {
      const e = /** @type {PointerEvent} */ (ev);
      if (tabsExpanded || e.button !== 0) return;
      isPointerDown = true;
      hasDragged = false;
      startX = e.clientX;
      startScroll = bar.scrollLeft;
      window.addEventListener('pointermove', onPointerMove);
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerUp);
    });

    headDisposables.listen(bar, 'dragstart', (e) => e.preventDefault());
    headDisposables.listen(bar, 'scroll', () => {
      if (!tabsExpanded) tabsScrollLeft = bar.scrollLeft;
    });

    headDisposables.listen(bar, 'click', (e) => {
      const btn = e.target instanceof Element ? e.target.closest('.fxp-tab') : null;
      if (!btn || hasDragged) return;
      if (!tabsExpanded) tabsScrollLeft = bar.scrollLeft;
      const nextIdx = Number(btn.getAttribute('data-idx'));
      if (!Number.isNaN(nextIdx) && nextIdx !== getActiveIdx()) {
        onSelectChannel(nextIdx);
      }
    });
  }

  function syncActiveTab(activeIdx) {
    const bar = document.getElementById('fxp-tabs-bar');
    if (!bar) return;
    bar.querySelectorAll('.fxp-tab').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.getAttribute('data-idx')) === activeIdx);
    });
  }

  function dispose() {
    headDisposables.dispose();
  }

  return { render, syncActiveTab, dispose };
}
