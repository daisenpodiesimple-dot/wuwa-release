/**
 * @file console-panel.js
 * @description 剧情控制台悬浮窗（#wuwa-story-ui）挂载、增量字段刷新、深浅色/缩放重建与销毁清理
 */

import {
  GLOBAL_DARK_MODE_KEY,
  GLOBAL_SIZE_MODE_KEY,
  getCurrentDepth,
  getHostWin,
  getJQ,
  loadGlobalSetting,
  readMvuMessage,
  saveGlobalSetting,
  toast,
} from '../core/host-env.js';
import { manualAction, plotRuntimeState } from '../core/manual-actions.js';
import { UI_ID, buildUiStyles } from './styles.js';
import { closeStoryJumpModal, openStoryJumpModal } from './jump-modal.js';

function storyFloatViewport() {
  const W = getHostWin();
  try {
    const vv = W.visualViewport;
    if (vv && vv.width) return { w: Math.round(vv.width), h: Math.round(vv.height) };
  } catch {
    // ignore
  }
  return { w: W.innerWidth, h: W.innerHeight };
}

/**
 * 将悬浮窗坐标夹紧回主窗口可视区域内（防转屏 / 缩放窗口后悬浮窗跑出屏幕）
 */
export function storyClampFloat() {
  const $ = getJQ();
  if (!$) return;
  const $el = $(`#${UI_ID}`);
  if (!$el.length || !$el.is(':visible')) return;
  const vp = storyFloatViewport();
  const W = $el.outerWidth();
  const H = $el.outerHeight();
  const maxX = Math.max(0, vp.w - W);
  const maxY = Math.max(0, vp.h - H);
  const rect = $el[0].getBoundingClientRect();
  const nl = Math.max(0, Math.min(rect.left, maxX));
  const nt = Math.max(0, Math.min(rect.top, maxY));
  if (Math.round(nl) === Math.round(rect.left) && Math.round(nt) === Math.round(rect.top)) return;
  plotRuntimeState.uiPos = { top: `${nt}px`, left: `${nl}px`, right: 'auto' };
  $el.css({ top: `${nt}px`, left: `${nl}px`, right: 'auto' });
}

export async function syncUiPrefsFromGlobal() {
  const darkVal = await loadGlobalSetting(GLOBAL_DARK_MODE_KEY);
  if (darkVal !== undefined) {
    plotRuntimeState.uiDarkMode = darkVal === true;
  }
  const sizeVal = await loadGlobalSetting(GLOBAL_SIZE_MODE_KEY);
  if (sizeVal !== undefined) {
    plotRuntimeState.uiSizeMode = sizeVal === 'large' ? 'large' : 'small';
  }
}

function triggerManualCommand(cmd) {
  return manualAction(cmd, { onUiUpdate: createOrUpdateUI });
}

/**
 * 切换 1x / 1.5x 缩放模式并原地重建悬浮窗
 */
export function rebuildStoryUI() {
  const $ = getJQ();
  if (!$) return;
  plotRuntimeState.uiSizeMode = plotRuntimeState.uiSizeMode === 'large' ? 'small' : 'large';
  saveGlobalSetting(GLOBAL_SIZE_MODE_KEY, plotRuntimeState.uiSizeMode);
  closeStoryJumpModal();
  $(`#${UI_ID}`).remove();
  $(`#style_${UI_ID}`).remove();
  createOrUpdateUI(plotRuntimeState.lastUiData);
}

/**
 * 创建或增量刷新剧情控制台悬浮窗（心跳刷新仅更新文本与状态类，不重建 DOM）
 * @param {Record<string, any> | null} data
 */
export function createOrUpdateUI(data) {
  const $ = getJQ();
  if (!$) return;

  if ($(`#${UI_ID}`).length === 0) {
    const sc = plotRuntimeState.uiSizeMode === 'large' ? 1.5 : 1;
    $('head').append(`<style id="style_${UI_ID}">${buildUiStyles(sc, plotRuntimeState.uiDarkMode)}</style>`);
    const sizeIcon = plotRuntimeState.uiSizeMode === 'large' ? '📏' : '📐';
    const sizeTitle = plotRuntimeState.uiSizeMode === 'large' ? '切换为小模式' : '切换为大模式 (1.5x)';
    const posStyle = plotRuntimeState.uiPos.left
      ? `top:${plotRuntimeState.uiPos.top};left:${plotRuntimeState.uiPos.left};right:auto;`
      : `top:${plotRuntimeState.uiPos.top};right:${plotRuntimeState.uiPos.right};`;
    const extraOpen = plotRuntimeState.uiExtraExpanded ? ' open' : '';
    const darkTitle = plotRuntimeState.uiDarkMode ? '切换为浅色模式' : '切换为深色模式';
    const darkIcon = plotRuntimeState.uiDarkMode ? '🌙' : '☀️';

    const html = `
      <div id="${UI_ID}" style="${posStyle}">
        <div class="head">
          <span class="title">📖 剧情控制台</span>
          <span class="acts">
            <span id="btn-dark-toggle" title="${darkTitle}">${darkIcon}</span>
            <span id="btn-size-toggle" title="${sizeTitle}">${sizeIcon}</span>
            <span id="btn-ui-close" title="关闭">✕</span>
          </span>
        </div>
        <div class="body">
          <div class="story-box"><span class="tag">当前</span><span class="name" id="ui-story-title">加载中...</span></div>
          <div class="btns">
            <div class="row">
              <button class="btn" id="btn-advance" title="按顺序推进到下一个章节或后日谈"><span class="bi">▶</span><span class="bt">推进至<br>下一章节</span></button>
              <button class="btn" id="btn-toggle-ps" title="在当前章节的主线与后日谈日常模式之间切换"><span class="bi">🔁</span><span class="bt" id="btn-toggle-ps-text">强制进入<br>后日谈</span></button>
            </div>
            <button class="btn btn-full" id="btn-jump-open" title="打开章节列表，自由跳转到任意版本章节">🚀 选择章节跳转</button>
            <button class="btn danger btn-full" id="btn-reset" style="display:none;" title="撤回刚才尚未发送消息前的剧情操作">↺ 撤销上次操作</button>
          </div>
        </div>
        <div class="fold${extraOpen}" id="btn-toggle-extra"><span>状态详情</span><span class="arrow">▾</span></div>
        <div class="extra${extraOpen}" id="extra-panel">
          <div class="extra-inner">
            <div class="grid">
              <div class="cell"><span class="k">当前楼层</span><span class="v" id="ui-depth">--</span></div>
              <div class="cell"><span class="k">当前模式</span><span class="v d" id="ui-postscript-stat">--</span></div>
              <div class="cell"><span class="k">过渡锁定</span><span class="v" id="ui-trans-stat">无</span></div>
              <div class="cell"><span class="k">剧情权重</span><span class="v o" id="ui-weight">--</span></div>
            </div>
          </div>
        </div>
      </div>`;
    $('body').append(html);

    const W = getHostWin();
    $(W).off('resize.storyFloat').on('resize.storyFloat', storyClampFloat);
    try {
      if (W.visualViewport) {
        W.visualViewport.removeEventListener('resize', storyClampFloat);
        W.visualViewport.addEventListener('resize', storyClampFloat);
      }
    } catch {
      // ignore
    }
    storyClampFloat();

    const $el = $(`#${UI_ID}`);
    let isDragging = false;
    if (typeof $el.draggable === 'function') {
      $el.draggable({
        handle: '.head',
        cancel: '#btn-size-toggle, #btn-ui-close, #btn-dark-toggle, .btn, select, input',
        containment: 'window',
        start() {
          isDragging = true;
        },
        stop(_event, ui) {
          plotRuntimeState.uiPos = {
            top: `${ui.position.top}px`,
            left: `${ui.position.left}px`,
            right: 'auto',
          };
          isDragging = false;
        },
      });
    }

    $('#btn-ui-close').on('click', (e) => {
      if (isDragging) return;
      e.stopPropagation();
      e.preventDefault();
      $(`#${UI_ID}`).hide();
      closeStoryJumpModal();
    });
    $('#btn-dark-toggle').on('click', async (e) => {
      if (isDragging) return;
      e.stopPropagation();
      e.preventDefault();
      plotRuntimeState.uiDarkMode = !plotRuntimeState.uiDarkMode;
      await saveGlobalSetting(GLOBAL_DARK_MODE_KEY, plotRuntimeState.uiDarkMode);
      closeStoryJumpModal();
      $(`#${UI_ID}`).remove();
      $(`#style_${UI_ID}`).remove();
      createOrUpdateUI(plotRuntimeState.lastUiData);
      toast('info', plotRuntimeState.uiDarkMode ? '已切换为深色模式' : '已切换为浅色模式');
    });
    $('#btn-size-toggle').on('click', (e) => {
      if (isDragging) return;
      e.stopPropagation();
      e.preventDefault();
      rebuildStoryUI();
      toast(
        'info',
        plotRuntimeState.uiSizeMode === 'large' ? '已切换为大模式 (1.5x)' : '已切换为小模式'
      );
    });
    $('#btn-toggle-extra').on('click', (e) => {
      if (isDragging) return;
      e.stopPropagation();
      e.preventDefault();
      plotRuntimeState.uiExtraExpanded = !plotRuntimeState.uiExtraExpanded;
      $('#extra-panel').toggleClass('open', plotRuntimeState.uiExtraExpanded);
      $('#btn-toggle-extra').toggleClass('open', plotRuntimeState.uiExtraExpanded);
    });

    $('#btn-advance').on('click', () => triggerManualCommand({ 推进剧情: true }));
    $('#btn-toggle-ps').on('click', () => {
      const psVal = plotRuntimeState.lastUiData?.剧情?.是否为后日谈;
      const isPS = psVal === true || psVal === 'true';
      triggerManualCommand({ 修改后日谈模式为: !isPS });
    });
    $('#btn-jump-open').on('click', () =>
      openStoryJumpModal({
        onConfirmJump: (opt) => triggerManualCommand({ 跳转版本_选项: opt }),
      })
    );
    $('#btn-reset').on('click', () => triggerManualCommand({ 重置状态: true }));
  }

  const currentDepth = getCurrentDepth();
  const isZeroDepth = currentDepth <= 0;

  if (data) {
    plotRuntimeState.lastUiData = data;
    const plot = data.剧情 || {};
    const isPSNow = plot.是否为后日谈 === true || plot.是否为后日谈 === 'true';
    $('#ui-story-title').text(plot.剧情显示 || '初始化中...');
    $('#ui-postscript-stat')
      .text(isPSNow ? '后日谈' : '主线')
      .toggleClass('d', !isPSNow)
      .toggleClass('g', isPSNow);
    $('#btn-toggle-ps-text').html(isPSNow ? '强制退出<br>后日谈' : '强制进入<br>后日谈');
    const weightVal = plot.剧情权重 !== undefined ? plot.剧情权重 : data.剧情权重;
    $('#ui-weight').text(weightVal !== undefined ? weightVal : '--');

    const isLocked = Boolean(data._trans_prompt);
    const $trans = $('#ui-trans-stat');

    if (isZeroDepth) {
      $trans.text('首层禁用').removeClass('g d').addClass('o');
      $('#btn-advance, #btn-toggle-ps, #btn-jump-open, #btn-reset').prop('disabled', true);
      $('#btn-reset').hide();
    } else if (isLocked) {
      $trans.text(`已锁定 T:${data._trans_depth}`).removeClass('o d').addClass('g');
      $('#btn-advance, #btn-toggle-ps, #btn-jump-open').prop('disabled', true);
      $('#btn-reset')
        .prop('disabled', false)
        .removeClass('danger')
        .addClass('locked')
        .html('↺ 撤销并解除锁定')
        .show();
    } else {
      $trans.text('无').removeClass('g o').addClass('d');
      $('#btn-advance, #btn-toggle-ps, #btn-jump-open').prop('disabled', false);
      $('#btn-reset')
        .prop('disabled', true)
        .removeClass('locked')
        .addClass('danger')
        .html('↺ 撤销上次操作')
        .hide();
    }
  }

  $('#ui-depth').text(currentDepth);
}

/**
 * 响应酒馆脚本按钮点击：首次创建并读取最新楼层数据，或切换显隐
 */
export async function toggleStoryConsolePanel() {
  const $ = getJQ();
  if (!$) return;
  await syncUiPrefsFromGlobal();
  const $ui = $(`#${UI_ID}`);
  if ($ui.length === 0) {
    createOrUpdateUI(null);
    try {
      const d = await readMvuMessage(-1);
      if (d && d.stat_data) {
        createOrUpdateUI(d.stat_data);
      }
    } catch (err) {
      console.warn('[StoryCtrl] UI初始化读取失败', err);
    }
  } else {
    $ui.toggle();
    if ($ui.is(':visible')) storyClampFloat();
  }
}

export function isStoryUiVisible() {
  const $ = getJQ();
  return Boolean($ && $(`#${UI_ID}`).is(':visible'));
}

/**
 * 物理拔除悬浮窗、跳转弹窗、动态样式与主窗口尺寸监听
 */
export function destroyStoryUI() {
  closeStoryJumpModal();
  const $ = getJQ();
  const W = getHostWin();
  if ($) {
    $(W).off('resize.storyFloat');
    const $ui = $(`#${UI_ID}`);
    if ($ui.length > 0) {
      $ui.remove();
      console.log('[StoryCtrl] 生命周期结束，剧情悬浮窗已被物理销毁。');
    }
    $(`#style_${UI_ID}`).remove();
  }
  try {
    if (W.visualViewport) W.visualViewport.removeEventListener('resize', storyClampFloat);
  } catch {
    // ignore
  }
}
