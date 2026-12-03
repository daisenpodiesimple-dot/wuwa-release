/**
 * @file terminal-icon-settings-ui.js
 * @description 通用设置中的「终端图标」卡片交互：3x3 图标网格、隐藏背景圆盘、悬浮球大小与旋转角度
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { TERMINAL_ICONS, resolveTerminalIconItem } from '../data/terminal-icons.js';
import {
  fxResolveEmojiRenderSrc,
  fxEmojiImgLoadHandler,
  fxEmojiImgErrorHandler,
} from '../core/emoji-loader.js';
import { fxApplyTerminalIcon } from './shell-layout.js';

export function ensureTerminalIconGridRendered(p$, selectedId) {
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
        imgEl.addEventListener('load', () => fxEmojiImgLoadHandler(imgEl));
        imgEl.addEventListener('error', () => fxEmojiImgErrorHandler(imgEl));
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

export function fillTerminalIconSettingsUI(p$, cfg) {
  p$('#fx-cfg-ballnobg').prop('checked', Boolean(cfg.terminal_ball_no_bg));
  p$('#fx-cfg-ballsize').val(cfg.terminal_ball_size);
  p$('#val-ballsize').val(cfg.terminal_ball_size);
  p$('#fx-cfg-iconangle').val(cfg.terminal_icon_angle);
  p$('#val-iconangle').val(cfg.terminal_icon_angle);
  ensureTerminalIconGridRendered(p$, resolveTerminalIconItem(cfg.terminal_icon).id);
}

export function bindTerminalIconSettingsEvents(p$, { fxPaintSlider, saveSettings }) {
  p$('#fx-cfg-ballnobg').on('change', function () {
    const noBg = p$(this).is(':checked');
    fxApplyTerminalIcon({ terminal_ball_no_bg: noBg });
    saveSettings({ terminal_ball_no_bg: noBg });
  });

  p$('#fx-cfg-ballsize').on('input', function () {
    fxPaintSlider(this);
    fxApplyTerminalIcon({ terminal_ball_size: parseInt(p$(this).val(), 10) || 52 });
  });

  p$('#fx-reset-ball-size').on('click', () => {
    p$('#fx-cfg-ballsize, #val-ballsize').val(52);
    fxPaintSlider(p$('#fx-cfg-ballsize')[0]);
    saveSettings({ terminal_ball_size: 52 });
  });

  p$('#fx-cfg-iconangle').on('input', function () {
    fxPaintSlider(this);
    fxApplyTerminalIcon({ terminal_icon_angle: parseInt(p$(this).val(), 10) || 0 });
  });

  p$('#fx-reset-icon-angle').on('click', () => {
    p$('#fx-cfg-iconangle, #val-iconangle').val(0);
    fxPaintSlider(p$('#fx-cfg-iconangle')[0]);
    saveSettings({ terminal_icon_angle: 0 });
  });

  p$('#fx-icon-grid').on('click', '.fx-icon-opt', function () {
    saveSettings({ terminal_icon: resolveTerminalIconItem(p$(this).attr('data-icon-id')).id });
  });
}
