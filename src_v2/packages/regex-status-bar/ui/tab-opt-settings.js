/**
 * @file tab-opt-settings.js
 * @description 行动页（page-opt）渲染与设置页（page-settings）通用开关/滑块控制
 */

import {
  state,
  saveSettings,
  toast,
  applyDayNight,
  applyActionUiNav,
  applyMinimal,
  applyViewportHeight,
  applyOverlayOpacity,
  applyUiOffset,
  applyPortraitFitMode,
} from '../core/state-settings.js';
import { parseOptions, cleanInputText } from '../core/options-parser.js';
import { getData } from '../core/mvu-editors.js';
import { cacheAllPortraits, updateCacheStatus } from '../core/portrait-db.js';
import { renderCharDetail } from './tab-chars.js';
import { renderCustomPortraitList } from './custom-portrait-panel.js';

export function renderOptTab() {
  const rawContent = $('#raw-store').html();
  const opts = parseOptions(rawContent);

  try {
    const sd = getData() || {};
    const isPS =
      String(sd.剧情?.是否为后日谈 ?? sd._storyState?.isPostScript ?? sd.是否为后日谈 ?? '').toLowerCase() === 'true';
    if (!isPS) {
      opts.push({
        html: '<span class="opt-fast-tag">⏩（快速推进）直接推进至下一个主线事件</span>',
        text: '（快速推进至下一个事件）参考主线大纲<Main_Plot_Outline>，概括被跳过的过程，直接演绎下一个主线事件进行中的场景。注意：须依据主角当前的身份设定，自行判断主角的参与程度与在场方式，以满足“角色扮演逻辑核心”的要求。',
        fast: true,
      });
    }
  } catch {
    // 注入失败不影响普通选项渲染
  }

  if (opts.length === 0) {
    $('#page-opt').html(
      '<div id="opt-list" style="display:flex;flex-direction:column;gap:6px"><div style="text-align:center;padding:20px;color:#666;font-size:12px">暂无行动</div></div>'
    );
    return;
  }

  const optBox = $('<div id="opt-list" style="display:flex;flex-direction:column;gap:6px"></div>');
  opts.forEach((o) => {
    const btn = $(`<div class="opt-btn${o.fast ? ' opt-fast' : ''}">${o.html}</div>`);
    btn.on('click', function (e) {
      e.stopPropagation();
      $('.opt-btn').removeClass('active');
      $(this).addClass('active');
      try {
        const inp = /** @type {HTMLTextAreaElement | null} */ (
          window.parent?.document?.querySelector('#send_textarea') ||
            document.querySelector('#send_textarea')
        );
        if (inp) {
          const txt = cleanInputText(o.text);
          const cur = inp.value.trim();
          inp.value = cur ? `${cur}\n${txt}` : txt;
          inp.dispatchEvent(new Event('input', { bubbles: true }));
          inp.focus();
        }
      } catch {
        // ignore
      }
    });
    optBox.append(btn);
  });
  $('#page-opt').empty().append(optBox);
}

export function renderSettingsTab() {
  $('#tag-open-input').val(state.optTagOpen);
  $('#tag-close-input').val(state.optTagClose);
  $('#tag-open-input')
    .off('input')
    .on('input', function () {
      state.optTagOpen = String($(this).val() || '<selection>');
      state.tabRendered['page-opt'] = false;
      saveSettings();
    });
  $('#tag-close-input')
    .off('input')
    .on('input', function () {
      state.optTagClose = String($(this).val() || '</selection>');
      state.tabRendered['page-opt'] = false;
      saveSettings();
    });

  $('#inj-toggle-btn').toggleClass('active', state.isInjectionEnabled);
  applyDayNight();
  $('#portrait-toggle-btn').toggleClass('active', state.showCharPortrait);
  $('.portrait-settings-body').toggleClass('collapsed', !state.showCharPortrait);

  const aBtn = $('#action-ui-toggle-btn');
  if (aBtn.length) {
    aBtn.toggleClass('active', state.actionUiEnabled);
    $('.action-settings-body').toggleClass('collapsed', !state.actionUiEnabled);
  }
  applyActionUiNav();

  const mBtn = $('#minimal-toggle-btn');
  if (mBtn.length) mBtn.toggleClass('active', state.minimalMode);
  applyMinimal();

  updateCacheStatus();
  renderCustomPortraitList();

  $('#viewport-height-slider').val(state.viewportHeight);
  $('#viewport-height-val').text(state.viewportHeight);
  $('#overlay-opacity-slider').val(state.portraitOverlayOpacity);
  $('#overlay-opacity-val').text(state.portraitOverlayOpacity);
  $('#ui-offset-slider').val(state.portraitUiOffset);
  $('#ui-offset-val').text(state.portraitUiOffset);
}

export function toggleInjection(e) {
  if (e) e.stopPropagation();
  state.isInjectionEnabled = !state.isInjectionEnabled;
  $('#inj-toggle-btn').toggleClass('active', state.isInjectionEnabled);
  toast.info(
    state.isInjectionEnabled
      ? '已开启变量修改提示词注入'
      : '已关闭变量修改提示词注入，当前为静默模式'
  );
  saveSettings();
}

export function toggleInjHelp(e) {
  if (e) e.stopPropagation();
  $('#inj-help-popover').toggleClass('show');
}

export function toggleMinimalHelp(e) {
  if (e) e.stopPropagation();
  $('#minimal-help-popover').toggleClass('show');
}

export function resetTagInputs() {
  state.optTagOpen = '<selection>';
  state.optTagClose = '</selection>';
  $('#tag-open-input').val(state.optTagOpen);
  $('#tag-close-input').val(state.optTagClose);
  state.tabRendered['page-opt'] = false;
  toast.info('已重置抓取标签为默认 <selection>');
  saveSettings();
}

export function toggleDayNight(e) {
  if (e) e.stopPropagation();
  state.isDarkMode = !state.isDarkMode;
  applyDayNight();
  saveSettings();
}

export function toggleCharPortrait(e) {
  if (e) e.stopPropagation();
  state.showCharPortrait = !state.showCharPortrait;
  $('#portrait-toggle-btn').toggleClass('active', state.showCharPortrait);
  $('.portrait-settings-body').toggleClass('collapsed', !state.showCharPortrait);
  if (!state.showCharPortrait) $('.tide-card').removeClass('portrait-focus');
  if (state.currentActiveChar && state.tabRendered['page-chars']) {
    const freshSd = getData();
    renderCharDetail(state.currentActiveChar, freshSd.角色?.[state.currentActiveChar] ?? freshSd.女性角色?.[state.currentActiveChar]);
  }
  saveSettings();
}

export function toggleActionUi(e, onFallbackSwitch) {
  if (e) e.stopPropagation();
  state.actionUiEnabled = !state.actionUiEnabled;
  $('#action-ui-toggle-btn').toggleClass('active', state.actionUiEnabled);
  $('.action-settings-body').toggleClass('collapsed', !state.actionUiEnabled);
  applyActionUiNav();
  if (!state.actionUiEnabled && $('.tab-page.active').attr('id') === 'page-opt') {
    onFallbackSwitch?.();
  }
  state.tabRendered['page-opt'] = false;
  saveSettings();
}

export function toggleMinimalMode(e) {
  if (e) e.stopPropagation();
  const willEnable = !state.minimalMode;
  if (willEnable) {
    const msg =
      '【实验性功能】MVU变量简约模式\n\n' +
      '此模式仅限高级用户适配使用自定义数据库模板时启用，用以避免数据重复或冲突。\n' +
      '开启后会把大部分变量的信息与更新规则对AI隐藏，仅保留主角基本信息、关键女性角色在场与性爱信息、剧情关键信息等。\n\n' +
      '⚠️ 如果你不懂这个按钮是干嘛的，永远不要动它！\n\n' +
      '⚠️ 如果你是萌新就点取消！！如果你是萌新就点取消！！如果你是萌新就点取消！！如果你是萌新就点取消！！如果你是萌新就点取消！！如果你是萌新就点取消！！如果你是萌新就点取消！！如果你是萌新就点取消！！如果你是萌新就点取消！！\n\n' +
      '确认要开启吗？';
    if (!confirm(msg)) return;
  }
  state.minimalMode = willEnable;
  $('#minimal-toggle-btn').toggleClass('active', state.minimalMode);
  applyMinimal();
  saveSettings();
  toast.info(
    state.minimalMode
      ? '已进入 MVU 变量简约模式：大部分变量信息已对AI隐藏'
      : '已退出 MVU 变量简约模式，恢复完整变量显示'
  );
}

export async function cacheAllPortraitsBtn(e) {
  if (e) e.stopPropagation();
  const prog = $('#portrait-cache-progress');
  const bar = $('#cache-progress-bar');
  const txt = $('#cache-progress-text');
  prog.show();
  bar.css('width', '0%');
  txt.text('开始下载...');
  try {
    await cacheAllPortraits((done, total) => {
      bar.css('width', (done / total) * 100 + '%');
      txt.text('已下载 ' + done + ' / ' + total + ' 张');
    });
    await updateCacheStatus();
  } catch (err) {
    txt.text('下载出错：' + (err && err.message ? err.message : '未知错误'));
  }
}

export function changePortraitFitMode(e) {
  if (e) e.stopPropagation();
  state.portraitFitMode = /** @type {HTMLSelectElement} */ (e.target).value;
  applyPortraitFitMode();
  saveSettings();
}

export function onViewportHeightChange(e) {
  if (e) e.stopPropagation();
  state.viewportHeight = parseInt(/** @type {HTMLInputElement} */ (e.target).value, 10);
  applyViewportHeight();
  saveSettings();
  $('#viewport-height-val').text(state.viewportHeight);
}

export function resetViewportHeight(e) {
  if (e) e.stopPropagation();
  state.viewportHeight = 380;
  applyViewportHeight();
  saveSettings();
  $('#viewport-height-slider').val(380);
  $('#viewport-height-val').text(380);
}

export function onOverlayOpacityChange(e) {
  if (e) e.stopPropagation();
  state.portraitOverlayOpacity = parseInt(/** @type {HTMLInputElement} */ (e.target).value, 10);
  applyOverlayOpacity();
  saveSettings();
  $('#overlay-opacity-val').text(state.portraitOverlayOpacity);
}

export function resetOverlayOpacity(e) {
  if (e) e.stopPropagation();
  state.portraitOverlayOpacity = 50;
  applyOverlayOpacity();
  saveSettings();
  $('#overlay-opacity-slider').val(50);
  $('#overlay-opacity-val').text(50);
}

export function onUiOffsetChange(e) {
  if (e) e.stopPropagation();
  state.portraitUiOffset = parseInt(/** @type {HTMLInputElement} */ (e.target).value, 10);
  applyUiOffset();
  saveSettings();
  $('#ui-offset-val').text(state.portraitUiOffset);
}

export function resetUiOffset(e) {
  if (e) e.stopPropagation();
  state.portraitUiOffset = 80;
  applyUiOffset();
  saveSettings();
  $('#ui-offset-slider').val(80);
  $('#ui-offset-val').text(80);
}
