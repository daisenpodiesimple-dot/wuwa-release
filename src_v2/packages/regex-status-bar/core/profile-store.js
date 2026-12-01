/**
 * @file profile-store.js
 * @description 主角自设个人档案（聊天变量 `主角档案`，与开场白互通）读取、展示卡片与编辑保存
 */

import { CHAT_PROTAGONIST_PROFILE_KEY } from '../../../shared/contracts/mvu-keys.js';
import { escHtml } from '../../../shared/utils/dom.js';
import { PF_ATTR_OPTIONS } from '../data/portraits.js';
import { triggerRerender, toast } from './state-settings.js';

let profileCache = { val: null, at: 0 };
let pfSchemeState = '官方';

export async function readChatProfile(force = false) {
  if (!force && Date.now() - profileCache.at < 3000) return profileCache.val;
  let val = null;
  try {
    let gv = typeof getVariables === 'function' ? getVariables : null;
    if (!gv && window.parent && window.parent.TavernHelper) {
      gv = window.parent.TavernHelper.getVariables;
    }
    if (gv) {
      const cv = await gv({ type: 'chat' });
      val = (cv && cv[CHAT_PROTAGONIST_PROFILE_KEY]) || null;
    }
  } catch (e) {
    console.warn('[状态栏] 读主角档案失败', e);
  }
  profileCache = { val, at: Date.now() };
  return val;
}

export async function getProfileCached() {
  return readChatProfile(false);
}

function profileModeTag(m) {
  return m === '自定义漂泊者'
    ? '自定义漂泊者'
    : m === '共鸣者'
      ? '共鸣者'
      : m === '完全自定义'
        ? '完全自定义'
        : m;
}

export function buildProfileCard(P) {
  if (!P || !P.模式 || P.模式 === '原著漂泊者') return null;
  const B = P.基础信息 || {};
  const C = P.战斗信息 || {};
  const safe2 = (v, d) => (v !== undefined && v !== null && v !== '' ? v : d || '--');
  let rows = '';
  rows += '<div class="row"><span class="label">姓名</span><span class="val">' + escHtml(safe2(B.姓名)) + '</span></div>';
  rows += '<div class="row"><span class="label">身份</span><span class="val">' + escHtml(safe2(B.身份)) + '</span></div>';
  if (B.势力归属) {
    rows += '<div class="row"><span class="label">势力</span><span class="val">' + escHtml(B.势力归属) + '</span></div>';
  }
  if (B.年龄) {
    rows += '<div class="row"><span class="label">年龄</span><span class="val">' + escHtml(B.年龄) + '</span></div>';
  }

  let combat = '';
  const PFsch = C.战力方案 || (C.保留官方战力 === false ? '自填' : '官方');
  if (P.模式 === '自定义漂泊者' && PFsch === '官方') {
    combat =
      '<div class="row"><span class="label">战力设定</span><span class="val" style="color:var(--accent-color)">官方漂泊者战力（随剧情解锁）</span></div>';
  } else {
    const attrs = (C.共鸣属性 || []).filter((a) => a && a.属性);
    if (attrs.length) {
      const badges = attrs
        .map(
          (a) =>
            '<span class="item-tag" style="border-color:var(--accent-color)" title="' +
            escHtml(a.能力 || '') +
            '">' +
            escHtml(a.属性) +
            '</span>'
        )
        .join('');
      combat +=
        '<div class="row"><span class="label">共鸣属性</span><span class="val" style="display:flex;flex-wrap:wrap;gap:3px">' +
        badges +
        '</span></div>';
    }
    if (C.战力级别) {
      combat += '<div class="row"><span class="label">战力级别</span><span class="val">' + escHtml(C.战力级别) + '</span></div>';
    }
    if (C.武器类别 || C.常用武器) {
      combat +=
        '<div class="row"><span class="label">武器</span><span class="val">' +
        escHtml([C.武器类别, C.常用武器].filter(Boolean).join(' · ')) +
        '</span></div>';
    }
    if (C.声痕位置) {
      combat += '<div class="row"><span class="label">声痕</span><span class="val">' + escHtml(C.声痕位置) + '</span></div>';
    }
  }
  return (
    '<div class="data-block"><div class="block-header" style="cursor:pointer" data-action="open-profile-edit" title="点击编辑完整档案">个人档案 · ' +
    escHtml(profileModeTag(P.模式)) +
    '<span class="edit-hint">✏️ 点击编辑</span></div>' +
    rows +
    combat +
    '</div>'
  );
}

function pfRenderAttrs(attrs) {
  let html = '';
  attrs.forEach((a, i) => {
    const opts =
      '<option value="">未选择</option>' +
      PF_ATTR_OPTIONS.map(
        (o) => '<option value="' + o + '"' + (a.属性 === o ? ' selected' : '') + '>' + o + '</option>'
      ).join('');
    html +=
      '<div class="pf-attr-row" data-i="' +
      i +
      '"><select class="pf-input pf-attr-sel">' +
      opts +
      '</select><input type="text" class="pf-input pf-attr-abl" placeholder="能力描述" value="' +
      escHtml(a.能力 || '') +
      '"><button type="button" class="pf-attr-del" data-action="pf-attr-del">✕</button></div>';
  });
  $('#pf-attrs').html(html);
}

function pfCollectAttrs() {
  return $('#pf-attrs .pf-attr-row')
    .map(function () {
      return {
        属性: $(this).find('.pf-attr-sel').val() || '',
        能力: ($(this).find('.pf-attr-abl').val() || '').toString().trim(),
      };
    })
    .get()
    .filter((a) => a.属性);
}

function pfCombatVisible(P) {
  if (!P) return false;
  if (P.模式 === '共鸣者') return true;
  if (P.模式 === '自定义漂泊者') return pfSchemeState === '自填';
  return false;
}

export function pfUpdateCombatVis() {
  const P = profileCache.val;
  $('#pf-combat').toggle(pfCombatVisible(P));
}

export function pfSetScheme(s) {
  pfSchemeState = s;
  $('#pf-sp-official').toggleClass('selected', s === '官方');
  $('#pf-sp-custom').toggleClass('selected', s === '自填');
  pfUpdateCombatVis();
}

export async function openProfileEdit() {
  const P = await readChatProfile(true);
  if (!P || !P.模式 || P.模式 === '原著漂泊者') {
    toast.info('当前扮演原著漂泊者，没有自设档案。');
    return;
  }
  const B = P.基础信息 || {};
  const C = P.战斗信息 || {};
  $('#pf-mode').text(profileModeTag(P.模式));
  $('#pf-name').val(B.姓名 || '');
  $('#pf-gender').val(['男', '女', '未知'].includes(B.性别) ? B.性别 : '男');
  $('#pf-age').val(B.年龄 || '');
  $('#pf-identity').val(B.身份 || '');
  $('#pf-faction').val(B.势力归属 || '');
  $('#pf-look').val(B.外貌 || '');
  $('#pf-persona').val(B.性格 || '');
  $('#pf-extra').val(B.补充 || '');
  pfSchemeState = (C.战力方案 || (C.保留官方战力 === false ? '自填' : '官方')) === '官方' ? '官方' : '自填';
  $('#pf-scheme-wrap').toggle(P.模式 === '自定义漂泊者');
  pfSetScheme(pfSchemeState);

  const power = C.战力级别 || '';
  if (['轻波级', '巨浪级', '怒涛级', '海啸级'].includes(power)) {
    $('#pf-power').val(power);
    $('#pf-power-custom').hide().val('');
  } else if (power) {
    $('#pf-power').val('其他');
    $('#pf-power-custom').show().val(power === '其他' ? '' : power);
  } else {
    $('#pf-power').val('');
    $('#pf-power-custom').hide().val('');
  }
  $('#pf-weapon-type').val(C.武器类别 || '');
  $('#pf-weapon').val(C.常用武器 || '');
  $('#pf-tacet').val(C.声痕位置 || '');
  pfRenderAttrs((C.共鸣属性 || []).map((a) => ({ 属性: a.属性 || '', 能力: a.能力 || '' })));
  pfUpdateCombatVis();
  $('#profile-edit-overlay').addClass('show');
}

export function profileEditClose() {
  $('#profile-edit-overlay').removeClass('show');
}

export function pfAttrDel(el) {
  $(el).closest('.pf-attr-row').remove();
}

export function pfAddAttr() {
  const cur = pfCollectAttrs();
  if (cur.length >= 6) {
    toast.warning('共鸣属性最多 6 项。');
    return;
  }
  cur.push({ 属性: '', 能力: '' });
  pfRenderAttrs(cur);
}

export async function profileEditSave() {
  try {
    const P = JSON.parse(JSON.stringify(profileCache.val || {}));
    if (!P.模式) {
      toast.error('档案模式缺失，请从开场白重新创建。');
      return;
    }
    const powerSel = $('#pf-power').val() || '';
    P.基础信息 = {
      姓名: ($('#pf-name').val() || '').toString().trim() || (P.基础信息 && P.基础信息.姓名) || '',
      性别: $('#pf-gender').val() || '男',
      年龄: ($('#pf-age').val() || '').toString().trim(),
      身份: ($('#pf-identity').val() || '').toString().trim(),
      势力归属: ($('#pf-faction').val() || '').toString().trim(),
      外貌: ($('#pf-look').val() || '').toString().trim(),
      性格: ($('#pf-persona').val() || '').toString().trim(),
      补充: ($('#pf-extra').val() || '').toString().trim(),
    };
    P.战斗信息 = {
      战力方案: P.模式 === '自定义漂泊者' ? pfSchemeState : P.模式 === '共鸣者' ? '自填' : '无',
      保留官方战力: P.模式 === '自定义漂泊者' && pfSchemeState === '官方',
      共鸣属性: pfCollectAttrs(),
      战力级别:
        powerSel === '其他'
          ? ($('#pf-power-custom').val() || '').toString().trim() || '其他'
          : powerSel,
      武器类别: $('#pf-weapon-type').val() || '',
      常用武器: ($('#pf-weapon').val() || '').toString().trim(),
      声痕位置: ($('#pf-tacet').val() || '').toString().trim(),
    };

    let gv = typeof getVariables === 'function' ? getVariables : null;
    let rv = typeof replaceVariables === 'function' ? replaceVariables : null;
    if (!gv && window.parent && window.parent.TavernHelper) gv = window.parent.TavernHelper.getVariables;
    if (!rv && window.parent && window.parent.TavernHelper) rv = window.parent.TavernHelper.replaceVariables;
    if (gv && rv) {
      const vars = (await gv({ type: 'chat' })) || {};
      vars[CHAT_PROTAGONIST_PROFILE_KEY] = P;
      await rv(vars, { type: 'chat' });
    } else {
      let iaf = typeof insertOrAssignVariables === 'function' ? insertOrAssignVariables : null;
      if (!iaf && window.parent && window.parent.TavernHelper) {
        iaf = window.parent.TavernHelper.insertOrAssignVariables;
      }
      if (!iaf) {
        toast.error('当前环境不支持写入聊天变量。');
        return;
      }
      await iaf({ [CHAT_PROTAGONIST_PROFILE_KEY]: P }, { type: 'chat' });
    }
    profileCache = { val: P, at: Date.now() };
    $('#profile-edit-overlay').removeClass('show');
    toast.success('个人档案已更新');
    triggerRerender();
  } catch (e) {
    toast.error('档案保存失败: ' + e.message);
  }
}

export function bindProfileModalEvents() {
  $('#pf-power')
    .off('change')
    .on('change', function () {
      $('#pf-power-custom').toggle($(this).val() === '其他');
    });
  $('#profile-edit-overlay')
    .off('click')
    .on('click', function (e) {
      if (e.target === this) profileEditClose();
    });
}
