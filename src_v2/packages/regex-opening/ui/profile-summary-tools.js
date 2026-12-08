/**
 * @file profile-summary-tools.js
 * @description 档案收集与表单回填、P4 确认页汇总渲染、使用教程、默认示例填充与 MVU 简约模式切换
 */

import { escHtml } from '../../../shared/utils/dom.js';
import { STATUS_BAR_GLOBAL_SETTINGS_KEY } from '../../../shared/contracts/mvu-keys.js';
import { POWER_OPTIONS, TUTORIAL_TEXT, MVU_MINIMAL_CONFIRM_TEXT } from '../data/constants.js';
import { toast, getSTFn, api_getVariables, getUserNameSafe } from '../core/host-api.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import {
  state,
  customCharMode,
  formSkipped,
  combatVisible,
  modeLabel,
  resolveInitCredits,
  isAutoCompanionEnabled,
  v,
} from '../core/state.js';
import {
  syncAttrFromDom,
  renderAttrRows,
  factionVal,
  setFactionVal,
  updateModeCards,
  syncStoryModeToggle,
  goToPage,
} from './pages-form.js';

export function collectProfile() {
  const $ = window.jQuery;
  syncAttrFromDom();
  const powerSel = v('#f-power');
  const combatOn = combatVisible();

  const fv = ($('#f-name').val() || '').toString().trim();
  let resolvedName = '';
  if (fv && fv !== '{{user}}' && fv !== '旅人') {
    resolvedName = fv;
  } else {
    const n = getUserNameSafe();
    resolvedName = n && n !== '旅人' ? n : '';
  }

  return {
    模式: state.mode,
    初始贝币: resolveInitCredits(),
    基础信息: {
      姓名: resolvedName,
      性别: state.myGender,
      年龄: v('#f-age'),
      身份: v('#f-identity'),
      势力归属: factionVal(),
      外貌: v('#f-look'),
      性格: v('#f-persona'),
      补充: v('#f-extra'),
    },
    战斗信息: {
      战力方案:
        state.mode === '自定义漂泊者'
          ? state.combatScheme
          : state.mode === '共鸣者'
            ? '自填'
            : '无',
      保留官方战力: state.mode === '自定义漂泊者' && state.combatScheme === '官方',
      共鸣属性: combatOn ? state.attrs.filter((a) => a.属性) : [],
      战力级别: combatOn ? (powerSel === '其他' ? v('#f-power-custom') || '其他' : powerSel) : '',
      武器类别: combatOn ? v('#f-weapon-type') : '',
      常用武器: combatOn ? v('#f-weapon') : '',
      声痕位置: combatOn ? v('#f-tacet') : '',
    },
  };
}

export function applyProfile(p) {
  const $ = window.jQuery;
  if (!p || typeof p !== 'object') return;
  if (['原著漂泊者', '自定义漂泊者', '共鸣者', '完全自定义'].includes(p.模式)) {
    state.mode = p.模式;
  }
  const B = p.基础信息 || {};
  const C = p.战斗信息 || {};
  if (B.性别) state.myGender = B.性别;
  const WWsch = C.战力方案 || (C.保留官方战力 === false ? '自填' : '官方');
  state.combatScheme = WWsch === '官方' ? '官方' : '自填';
  if (Array.isArray(C.共鸣属性)) state.attrs = C.共鸣属性.filter((a) => a && a.属性);

  $('#f-age').val(B.年龄 || '');
  $('#f-identity').val(B.身份 || '');
  setFactionVal(B.势力归属);
  $('#f-look').val(B.外貌 || '');
  $('#f-persona').val(B.性格 || '');
  $('#f-extra').val(B.补充 || '');

  const power = C.战力级别 || '';
  if (POWER_OPTIONS.includes(power)) {
    $('#f-power').val(power);
    $('#f-power-custom').hide().val('');
  } else if (power) {
    $('#f-power').val('其他');
    $('#f-power-custom').show().val(power === '其他' ? '' : power);
  }
  $('#f-weapon-type').val(C.武器类别 || '');
  $('#f-weapon').val(C.常用武器 || '');
  $('#f-tacet').val(C.声痕位置 || '');

  if (!state.attrs.length) state.attrs = [{ 属性: '', 能力: '' }];
  if (typeof p.初始贝币 === 'number' && Number.isFinite(p.初始贝币) && p.初始贝币 >= 0) {
    const val = Math.round(p.初始贝币);
    state.initCredits = val;
    const $match = $(`#ww-init-credits-row .credits-chip[data-amount="${val}"]`);
    $('#ww-init-credits-row .credits-chip').removeClass('active');
    if ($match.length) {
      state.initCreditsCustom = false;
      $match.addClass('active');
      $('#ww-init-credits-custom').val('').hide();
    } else {
      state.initCreditsCustom = true;
      $('#ww-init-credits-row .credits-chip[data-amount="custom"]').addClass('active');
      $('#ww-init-credits-custom').val(String(val)).show();
    }
  }
  renderAttrRows();
  updateModeCards();
}

export function renderSummary() {
  const $ = window.jQuery;
  if (state.page !== 4) return;
  const B = {
    年龄: v('#f-age'),
    身份: v('#f-identity'),
    势力归属: factionVal(),
    外貌: v('#f-look'),
    性格: v('#f-persona'),
    补充: v('#f-extra'),
  };
  const isStory = $('#ww-is-story-mode').is(':checked');
  const storyText = isStory
    ? $('#ww-story-version option:selected').text() + ' · ' + $('#ww-story-stage').val()
    : '未启用（最新剧情后日谈）';
  const npcExists = customCharMode() || $('#ww-npc-exists').is(':checked');

  let rows =
    '<div class="summary-row"><span class="summary-key">扮演身份</span><span class="summary-val"><span class="tag">' +
    escHtml(modeLabel()) +
    '</span>' +
    escHtml(state.myGender === '未知' ? '性别未知' : state.myGender + '性') +
    (npcExists ? ' · NPC漂泊者：' + escHtml(state.npcGender) + '性' : '') +
    '</span></div>';

  if (!formSkipped()) {
    rows +=
      '<div class="summary-row"><span class="summary-key">身份</span><span class="summary-val">' +
      escHtml(B.身份 || '（留空，由 AI 按人设演绎）') +
      '</span></div>';
    if (B.年龄) {
      rows += `<div class="summary-row"><span class="summary-key">年龄</span><span class="summary-val">${escHtml(B.年龄)}</span></div>`;
    }
    if (B.势力归属) {
      rows += `<div class="summary-row"><span class="summary-key">势力归属</span><span class="summary-val">${escHtml(B.势力归属)}</span></div>`;
    }
    if (B.外貌) {
      rows += `<div class="summary-row"><span class="summary-key">外貌</span><span class="summary-val">${escHtml(B.外貌)}</span></div>`;
    }
    if (B.性格) {
      rows += `<div class="summary-row"><span class="summary-key">性格</span><span class="summary-val">${escHtml(B.性格)}</span></div>`;
    }
    if (B.补充) {
      rows += `<div class="summary-row"><span class="summary-key">补充</span><span class="summary-val">${escHtml(B.补充)}</span></div>`;
    }
    if (state.mode === '自定义漂泊者') {
      rows +=
        '<div class="summary-row"><span class="summary-key">战力方案</span><span class="summary-val">' +
        (state.combatScheme === '官方'
          ? '保留官方漂泊者战力（海啸级/多属性共鸣等）'
          : '完全自填（见下方战斗信息）') +
        '</span></div>';
    }
    if (combatVisible()) {
      syncAttrFromDom();
      const attrs = state.attrs.filter((a) => a.属性);
      const powerSel = v('#f-power');
      const power = powerSel === '其他' ? v('#f-power-custom') || '其他' : powerSel;
      let combatHtml = '';
      attrs.forEach((a) => {
        combatHtml += `<span class="tag cy">${escHtml(a.属性)}</span>${escHtml(a.能力 || '能力由 AI 合理演绎')}<br>`;
      });
      if (power) combatHtml += `战力：${escHtml(power)}<br>`;
      if (v('#f-weapon-type')) {
        combatHtml += `武器：${escHtml(v('#f-weapon-type'))}${v('#f-weapon') ? ' · ' + escHtml(v('#f-weapon')) : ''}<br>`;
      }
      if (v('#f-tacet')) combatHtml += `声痕：${escHtml(v('#f-tacet'))}`;
      rows += `<div class="summary-row"><span class="summary-key">战斗信息</span><span class="summary-val">${combatHtml || '（未填写战斗设定）'}</span></div>`;
    }
  }

  rows += `<div class="summary-row"><span class="summary-key">剧情模式</span><span class="summary-val">${escHtml(storyText)}</span></div>`;
  const autoCompOn = isAutoCompanionEnabled();
  rows += `<div class="summary-row"><span class="summary-key">伴星记忆</span><span class="summary-val">${autoCompOn ? '已开启（自动附带当前版本前已完成伴星记忆）' : '已关闭'}</span></div>`;
  rows += `<div class="summary-row"><span class="summary-key">场景</span><span class="summary-val">${escHtml(v('#ww-location-main'))}${v('#ww-location-detail') ? ' · ' + escHtml(v('#ww-location-detail')) : ''}</span></div>`;
  rows += `<div class="summary-row"><span class="summary-key">互动角色</span><span class="summary-val">${escHtml(v('#ww-target-char') || '（未填写）')}</span></div>`;
  rows += `<div class="summary-row"><span class="summary-key">初始贝币</span><span class="summary-val">${escHtml(formatShellCredits(resolveInitCredits()))} 贝币</span></div>`;
  if (v('#ww-plot-extra')) {
    rows += `<div class="summary-row"><span class="summary-key">补充剧情</span><span class="summary-val">${escHtml(v('#ww-plot-extra'))}</span></div>`;
  }
  $('#summary-card').html(rows);
}

export function showTutorial() {
  alert(TUTORIAL_TEXT);
}

export function fillDefaultExample() {
  const $ = window.jQuery;
  if (
    !confirm(
      '即将用默认示例数据覆盖当前选择（原著男漂泊者，1.0开局遇到秧秧和炽霞）。\n确认继续？'
    )
  ) {
    return;
  }
  state.mode = '原著漂泊者';
  state.myGender = '男';
  state.npcGender = '女';
  state.combatScheme = '官方';
  state.npcUserPref = false;
  updateModeCards();
  $('#ww-npc-exists').prop('checked', false);
  $('#ww-is-story-mode').prop('checked', true);
  syncStoryModeToggle();
  $('#ww-story-version').val('0,0');
  $('#ww-story-stage').val('发生前');
  $('#ww-location-main').val('瑝珑-今州');
  $('#ww-location-detail').val('云陵谷');
  $('#ww-target-char').val('秧秧，炽霞');
  $('#ww-plot-extra').val(
    '我睁开双眼，发现我正枕在一名黑发少女的大腿上，旁边是一名活泼好动的红发少女。'
  );
  toast.success('已填入示例数据，可从「02 身份」页开始检查');
  goToPage(1, { applyProfile, renderSummary });
}

export async function refreshMvuBtn() {
  const $ = window.jQuery;
  let cur = false;
  try {
    const getVars = api_getVariables();
    if (getVars) {
      const g = await getVars({ type: 'global' });
      const s = g && g[STATUS_BAR_GLOBAL_SETTINGS_KEY];
      if (s && typeof s.minimalMode === 'boolean') cur = s.minimalMode;
    }
  } catch { /* ignore */ }

  const $btn = $('#ww-mvu-toggle-btn');
  if (cur) {
    $btn.text('🎯 切换到默认模式');
    $btn.css({
      borderColor: 'color-mix(in srgb, var(--acc) 45%, transparent)',
      color: 'var(--gold3)',
    });
  } else {
    $btn.text('🧪 切换到 MVU 变量简约模式');
    $btn.css({ borderColor: '', color: '' });
  }
}

export async function toggleMvuMinimalMode() {
  let cur = false;
  try {
    const getVars = api_getVariables();
    if (getVars) {
      const g = await getVars({ type: 'global' });
      const s = g && g[STATUS_BAR_GLOBAL_SETTINGS_KEY];
      if (s && typeof s.minimalMode === 'boolean') cur = s.minimalMode;
    }
  } catch { /* ignore */ }

  const willEnable = !cur;
  if (willEnable && !confirm(MVU_MINIMAL_CONFIRM_TEXT)) return;

  try {
    const getVariables = getSTFn('getVariables') || api_getVariables();
    const replaceVariables = getSTFn('replaceVariables');
    if (!getVariables || !replaceVariables) {
      toast.error('无法访问全局变量接口');
      return;
    }
    const vars = (await getVariables({ type: 'global' })) || {};
    if (!vars[STATUS_BAR_GLOBAL_SETTINGS_KEY] || typeof vars[STATUS_BAR_GLOBAL_SETTINGS_KEY] !== 'object') {
      vars[STATUS_BAR_GLOBAL_SETTINGS_KEY] = {};
    }
    vars[STATUS_BAR_GLOBAL_SETTINGS_KEY].minimalMode = willEnable;
    await replaceVariables(vars, { type: 'global' });
    toast.info(
      willEnable
        ? '已进入 MVU 变量简约模式'
        : '已退出 MVU 变量简约模式，恢复完整变量显示'
    );
    await refreshMvuBtn();
  } catch (e) {
    toast.error('简约模式切换失败: ' + e.message);
  }
}
