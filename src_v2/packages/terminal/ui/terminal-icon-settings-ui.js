/**
 * @file terminal-icon-settings-ui.js
 * @description 通用设置中的「终端图标」卡片交互：3x3 图标网格、隐藏背景圆盘、悬浮球大小与旋转角度
 */

import { escHtml, DisposableStore } from '../../../shared/utils/dom.js';
import { getHostDoc } from '../core/host-env.js';
import { registerRuntimeResettable } from '../core/services/store-kit.js';
import { TERMINAL_ICONS, resolveTerminalIconItem } from '../data/terminal-icons.js';
import {
  fxResolveEmojiRenderSrc,
  fxEmojiImgLoadHandler,
  fxEmojiImgErrorHandler,
} from '../core/emoji-loader.js';
import { paintRangeSlider } from './kit/settings-form.js';
import { showToast } from './kit/toast.js';
import { fxApplyTerminalIcon } from './shell-layout.js';

let activeIconStore = null;

/** 渲染终端 3x3 图标选择网格并绑定图片加载监听 */
export function ensureTerminalIconGridRendered(p$, selectedId, disposables = null) {
  const $grid = p$('#fx-icon-grid');
  if (!$grid.length) return;
  if (!$grid.children().length) {
    TERMINAL_ICONS.forEach((item) => {
      const src = fxResolveEmojiRenderSrc(item.url);
      const $btn = p$(
        `<button type="button" class="fx-icon-opt" data-icon-id="${escHtml(item.id)}">` +
        `<img src="${escHtml(src)}" data-orig-src="${escHtml(item.url)}" alt="${escHtml(item.name)}" loading="lazy" decoding="async">` +
        `<span>${escHtml(item.name)}</span>` +
        `</button>`
      );
      const imgEl = $btn.find('img')[0];
      if (imgEl) {
        const handleLoad = () => fxEmojiImgLoadHandler(imgEl);
        const handleErr = () => fxEmojiImgErrorHandler(imgEl);
        if (disposables?.listen) {
          disposables.listen(imgEl, 'load', handleLoad);
          disposables.listen(imgEl, 'error', handleErr);
        } else {
          imgEl.addEventListener('load', handleLoad);
          imgEl.addEventListener('error', handleErr);
        }
      }
      $grid.append($btn);
    });
  } else {
    $grid.find('img[data-orig-src]').each(function () {
      const orig = this.dataset.origSrc;
      const resolved = fxResolveEmojiRenderSrc(orig);
      if (resolved && resolved !== orig && this.src !== resolved) this.src = resolved;
    });
  }
  $grid.find('.fx-icon-opt').each(function () {
    p$(this).toggleClass('is-selected', p$(this).attr('data-icon-id') === selectedId);
  });
}

/** 回填终端图标设置区域 DOM */
export function fillTerminalIconSettingsUI(p$, cfg, disposables = null) {
  p$('#fx-cfg-ballnobg').prop('checked', Boolean(cfg.terminal_ball_no_bg));
  p$('#fx-cfg-ballsize').val(cfg.terminal_ball_size);
  p$('#val-ballsize').val(cfg.terminal_ball_size);
  p$('#fx-cfg-iconangle').val(cfg.terminal_icon_angle);
  p$('#val-iconangle').val(cfg.terminal_icon_angle);
  ensureTerminalIconGridRendered(p$, resolveTerminalIconItem(cfg.terminal_icon).id, disposables);
}

/** 绑定终端图标卡片交互事件 */
export function bindTerminalIconSettingsEvents(p$, { fxPaintSlider = paintRangeSlider, saveSettings, binder = null, disposables = null } = {}) {
  const doc = getHostDoc();
  activeIconStore?.dispose();
  const store = new DisposableStore();
  activeIconStore = store;
  if (disposables?.add) disposables.add(() => store.dispose());
  else registerRuntimeResettable('terminal:icon-settings', () => { activeIconStore?.dispose(); activeIconStore = null; }, { scope: 'teardown' });
  store.add(() => { if (activeIconStore === store) activeIconStore = null; });

  const listenById = (id, ev, fn) => {
    const el = doc?.getElementById?.(id);
    if (el) store.listen(el, ev, fn);
  };

  if (!binder) {
    listenById('fx-cfg-ballnobg', 'change', (e) => {
      const noBg = Boolean(e.target?.checked);
      fxApplyTerminalIcon({ terminal_ball_no_bg: noBg });
      saveSettings?.({ terminal_ball_no_bg: noBg });
    });
    listenById('fx-cfg-ballsize', 'input', (e) => {
      fxPaintSlider(e.target);
      fxApplyTerminalIcon({ terminal_ball_size: parseInt(e.target?.value, 10) || 52 });
    });
    listenById('fx-cfg-iconangle', 'input', (e) => {
      fxPaintSlider(e.target);
      fxApplyTerminalIcon({ terminal_icon_angle: parseInt(e.target?.value, 10) || 0 });
    });
  }

  listenById('fx-reset-ball-size', 'click', async () => {
    p$('#fx-cfg-ballsize, #val-ballsize').val(52);
    fxPaintSlider(p$('#fx-cfg-ballsize')[0]);
    fxApplyTerminalIcon({ terminal_ball_size: 52 });
    await (binder ? binder.save({ terminal_ball_size: 52 }) : saveSettings?.({ terminal_ball_size: 52 }));
    showToast('已恢复默认悬浮球大小', { type: 'info' });
  });

  listenById('fx-reset-icon-angle', 'click', async () => {
    p$('#fx-cfg-iconangle, #val-iconangle').val(0);
    fxPaintSlider(p$('#fx-cfg-iconangle')[0]);
    fxApplyTerminalIcon({ terminal_icon_angle: 0 });
    await (binder ? binder.save({ terminal_icon_angle: 0 }) : saveSettings?.({ terminal_icon_angle: 0 }));
    showToast('悬浮球旋转角度已归零', { type: 'info' });
  });

  const gridEl = doc?.getElementById?.('fx-icon-grid');
  if (gridEl) {
    store.listen(gridEl, 'click', async (ev) => {
      const btn = ev.target?.closest?.('.fx-icon-opt');
      if (!btn || !gridEl.contains(btn)) return;
      const iconId = resolveTerminalIconItem(btn.getAttribute('data-icon-id')).id;
      await saveSettings?.({ terminal_icon: iconId });
      ensureTerminalIconGridRendered(p$, iconId, store);
    });
  }
}
