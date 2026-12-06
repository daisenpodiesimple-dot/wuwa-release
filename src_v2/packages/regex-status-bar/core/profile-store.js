/**
 * @file profile-store.js
 * @description 主角双通道个人档案：动态资料写入楼层 `stat_data.玩家`，静态锚点写入聊天变量 `主角档案`
 */

import { CHAT_PROTAGONIST_PROFILE_KEY, markUserIdentityEdit } from '../../../shared/contracts/mvu-keys.js';
import { escHtml } from '../../../shared/utils/dom.js';
import { PF_ATTR_OPTIONS } from '../data/portraits.js';
import { triggerRerender, toast } from './state-settings.js';
import { getEditData, saveMvuAndRender } from './mvu-editors.js';

let profileCache = { val: null, at: 0 };
let pfSchemeState = '官方';
let pendingEditMode = '';
const WEAPON_PREFIX_RE = /^(迅刀|长刃|音感仪|臂铠|佩枪|其他)\s*[·・]\s*/;

function stripRepeatedWeaponPrefix(text, weaponType) {
  let cur = String(text || '').trim();
  if (!weaponType) return cur;
  while (cur.startsWith(weaponType)) {
    const rest = cur.slice(weaponType.length);
    const sep = rest.match(/^\s*[·・]\s*/);
    if (!sep) break;
    cur = rest.slice(sep[0].length).trim();
  }
  return cur;
}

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
  return m === '自定义漂泊者' ? '自定义漂泊者' : m === '共鸣者' ? '共鸣者' : m === '完全自定义' ? '完全自定义' : m || '默认';
}

export function buildProfileExtraRows(P, player = {}) {
  const mode = P?.模式 || (player.是否是漂泊者 === false ? '原创角色' : '原著漂泊者');
  let rows = '';
  if (player.势力归属) rows += `<div class="row"><span class="label">势力</span><span class="val editable-text" data-action="edit-user-field" data-field="势力归属" title="点击修改势力归属">${escHtml(player.势力归属)}</span></div>`;
  if (player.年龄) rows += `<div class="row"><span class="label">年龄</span><span class="val editable-text" data-action="edit-user-field" data-field="年龄" title="点击修改年龄">${escHtml(player.年龄)}</span></div>`;
  if (player.外貌) rows += `<div class="row"><span class="label">外貌</span><span class="val">${escHtml(player.外貌)}</span></div>`;
  if (player.性格) rows += `<div class="row"><span class="label">性格</span><span class="val editable-text" data-action="edit-user-field" data-field="性格" title="点击修改性格">${escHtml(player.性格)}</span></div>`;
  if (player.战力级别) rows += `<div class="row"><span class="label">战力级别</span><span class="val editable-text" data-action="edit-user-field" data-field="战力级别" title="点击修改战力级别">${escHtml(player.战力级别)}</span></div>`;
  if (player.常用武器) rows += `<div class="row"><span class="label">常用武器</span><span class="val editable-text" data-action="edit-user-field" data-field="常用武器" title="点击修改常用武器">${escHtml(player.常用武器)}</span></div>`;
  if (player.声痕位置) rows += `<div class="row"><span class="label">声痕位置</span><span class="val">${escHtml(player.声痕位置)}</span></div>`;
  if (P?.静态补充设定) {
    rows += `<div class="row"><span class="label">补充设定</span><span class="val editable-text" data-action="open-profile-edit" title="点击查看或编辑补充设定">${escHtml(P.静态补充设定.length > 36 ? P.静态补充设定.slice(0, 36) + '…' : P.静态补充设定)}</span></div>`;
  }
  const scheme = P?.战力方案 || P?.战斗信息?.战力方案 || '官方';
  if (mode === '自定义漂泊者' && scheme === '官方') {
    rows += '<div class="row"><span class="label">战力方案</span><span class="val" style="color:var(--accent-color)">官方漂泊者战力</span></div>';
  }
  return rows;
}

function pfRenderAttrs(attrs) {
  let html = '';
  attrs.forEach((a, i) => {
    const opts =
      '<option value="">未选择</option>' +
      PF_ATTR_OPTIONS.map((o) => `<option value="${o}"${a.属性 === o ? ' selected' : ''}>${o}</option>`).join('');
    html += `<div class="pf-attr-row" data-i="${i}"><select class="pf-input pf-attr-sel">${opts}</select><input type="text" class="pf-input pf-attr-abl" placeholder="能力描述" value="${escHtml(a.能力 || '')}"><button type="button" class="pf-attr-del" data-action="pf-attr-del">✕</button></div>`;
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

export function pfUpdateCombatVis() {
  const mode = pendingEditMode || profileCache.val?.模式;
  const visible = !mode || mode === '共鸣者' || mode === '原创角色' || (mode === '自定义漂泊者' && pfSchemeState === '自填');
  $('#pf-combat').toggle(visible);
}

export function pfSetScheme(s) {
  pfSchemeState = s;
  $('#pf-sp-official').toggleClass('selected', s === '官方');
  $('#pf-sp-custom').toggleClass('selected', s === '自填');
  pfUpdateCombatVis();
}

export async function openProfileEdit() {
  const P = (await readChatProfile(true)) || {};
  const sd = await getEditData();
  const u = sd.玩家 || {};
  const B = P.基础信息 || {};
  const C = P.战斗信息 || {};
  pendingEditMode = '';
  let mode = P.模式 || (u.是否是漂泊者 === false ? '完全自定义' : '原著漂泊者');
  if (mode === '原著漂泊者') {
    const ok = confirm(
      '当前为「原著漂泊者」模式（沿用官方外形与战力）。\n\n若继续编辑自设档案，将切换为「自定义漂泊者」模式；如只想修改性别、穿着或身份设定，请直接点击档案面板对应条目。\n\n是否切换为「自定义漂泊者」并打开档案编辑？'
    );
    if (!ok) return;
    mode = '自定义漂泊者';
    pendingEditMode = '自定义漂泊者';
  }

  $('#pf-mode').text(profileModeTag(mode));
  $('#pf-name').val(B.姓名 || '');
  $('#pf-gender').val(['男', '女', '未知'].includes(u.性别 || B.性别) ? (u.性别 || B.性别) : '男');
  $('#pf-age').val(u.年龄 || B.年龄 || '');
  $('#pf-identity').val(u.身份与额外设定 || B.身份 || '');
  $('#pf-faction').val(u.势力归属 || B.势力归属 || '');
  $('#pf-look').val(u.外貌 || B.外貌 || '');
  $('#pf-persona').val(u.性格 || B.性格 || '');
  $('#pf-extra').val(P.静态补充设定 || B.补充 || '');

  pfSchemeState = (P.战力方案 || C.战力方案 || (C.保留官方战力 === false ? '自填' : '官方')) === '官方' ? '官方' : '自填';
  $('#pf-scheme-wrap').toggle(mode === '自定义漂泊者');
  pfSetScheme(pfSchemeState);

  const power = u.战力级别 || C.战力级别 || '';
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
  const rawWeapon = String(u.常用武器 || C.常用武器 || '').trim();
  const weaponMatch = rawWeapon.match(WEAPON_PREFIX_RE);
  const inferredType = weaponMatch ? weaponMatch[1] : '';
  const weaponTypeVal = inferredType || C.武器类别 || '';
  const pureWeaponName = inferredType ? stripRepeatedWeaponPrefix(rawWeapon, inferredType) : rawWeapon;
  $('#pf-weapon-type').val(weaponTypeVal);
  $('#pf-weapon').val(pureWeaponName);
  $('#pf-tacet').val(u.声痕位置 || C.声痕位置 || '');

  const abilityEntries = Object.entries(u.共鸣能力 || {}).map(([k, v]) => {
    const attrM = String(v).match(/属性\[([^\]]+)\]/);
    return { 属性: attrM ? attrM[1] : k, 能力: String(v) };
  });
  const initAttrs = abilityEntries.length
    ? abilityEntries
    : (C.共鸣属性 || []).map((a) => ({ 属性: a.属性 || '', 能力: a.能力 || '' }));
  pfRenderAttrs(initAttrs);
  pfUpdateCombatVis();
  $('#profile-edit-overlay').addClass('show');
}

export function profileEditClose() {
  pendingEditMode = '';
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
    const oldP = JSON.parse(JSON.stringify(profileCache.val || {}));
    const nameVal = ($('#pf-name').val() || '').toString().trim();
    const powerSel = $('#pf-power').val() || '';
    const powerVal = powerSel === '其他' ? ($('#pf-power-custom').val() || '').toString().trim() || '其他' : powerSel;
    const genderVal = $('#pf-gender').val() || '男';
    const ageVal = ($('#pf-age').val() || '').toString().trim();
    const idVal = ($('#pf-identity').val() || '').toString().trim();
    const factionVal = ($('#pf-faction').val() || '').toString().trim();
    const lookVal = ($('#pf-look').val() || '').toString().trim();
    const personaVal = ($('#pf-persona').val() || '').toString().trim();
    const staticNote = ($('#pf-extra').val() || '').toString().trim();
    const weaponType = ($('#pf-weapon-type').val() || '').toString().trim();
    const weaponText = stripRepeatedWeaponPrefix($('#pf-weapon').val(), weaponType);
    const weaponCombined = [weaponType, weaponText].filter(Boolean).join(' · ');
    const tacetVal = ($('#pf-tacet').val() || '').toString().trim();
    const attrs = pfCollectAttrs();

    // 1. 动态资料直接写入楼层 stat_data.玩家（AI 可读可改、随楼层回溯）
    const mvuData = await saveMvuAndRender((md) => {
      const p = md.stat_data.玩家;
      p.性别 = genderVal;
      if (idVal) {
        p.身份与额外设定 = idVal;
        markUserIdentityEdit();
      }
      if (ageVal) p.年龄 = ageVal; else delete p.年龄;
      if (factionVal) p.势力归属 = factionVal; else delete p.势力归属;
      if (lookVal) p.外貌 = lookVal; else delete p.外貌;
      if (personaVal) p.性格 = personaVal; else delete p.性格;
      if (powerVal) p.战力级别 = powerVal; else delete p.战力级别;
      if (weaponCombined) p.常用武器 = weaponCombined; else delete p.常用武器;
      if (tacetVal) p.声痕位置 = tacetVal; else delete p.声痕位置;
      const abMap = {};
      attrs.forEach((a, idx) => {
        const key = a.属性 + (attrs.length > 1 ? `${idx + 1}` : '');
        abMap[key] = a.能力.includes('|') ? a.能力 : `属性[${a.属性}] | 共鸣能力 | ${a.能力 || '待补充'} | 熟练`;
      });
      p.共鸣能力 = abMap;
    });

    // 2. 静态锚点（模式 / 战力方案 / 静态补充设定 / 基础信息 / 战斗信息）写入聊天变量 主角档案（供世界书 EJS 读取）
    const oldBase = oldP.基础信息 && typeof oldP.基础信息 === 'object' ? oldP.基础信息 : {};
    const oldCombat = oldP.战斗信息 && typeof oldP.战斗信息 === 'object' ? oldP.战斗信息 : {};
    const resolvedMode =
      pendingEditMode ||
      oldP.模式 ||
      (mvuData.stat_data.玩家.是否是漂泊者 === false ? '原创角色' : '自定义漂泊者');
    const resolvedScheme = resolvedMode === '自定义漂泊者' ? pfSchemeState : '自填';
    const nextChatProfile = {
      ...oldP,
      模式: resolvedMode,
      战力方案: resolvedScheme,
      静态补充设定: staticNote,
      基础信息: {
        ...oldBase,
        姓名: nameVal || oldBase.姓名 || '',
        性别: genderVal,
        年龄: ageVal,
        身份: idVal || oldBase.身份 || '',
        势力归属: factionVal,
        外貌: lookVal,
        性格: personaVal,
        补充: staticNote,
      },
      战斗信息: {
        ...oldCombat,
        战力方案: resolvedScheme,
        保留官方战力: resolvedMode === '自定义漂泊者' && resolvedScheme === '官方',
        共鸣属性: attrs,
        战力级别: powerVal,
        武器类别: weaponType,
        常用武器: weaponText,
        声痕位置: tacetVal,
      },
    };
    let gv = typeof getVariables === 'function' ? getVariables : window.parent?.TavernHelper?.getVariables;
    let rv = typeof replaceVariables === 'function' ? replaceVariables : window.parent?.TavernHelper?.replaceVariables;
    if (gv && rv) {
      const vars = (await gv({ type: 'chat' })) || {};
      vars[CHAT_PROTAGONIST_PROFILE_KEY] = nextChatProfile;
      await rv(vars, { type: 'chat' });
    }
    profileCache = { val: nextChatProfile, at: Date.now() };
    pendingEditMode = '';
    $('#profile-edit-overlay').removeClass('show');
    toast.success('个人档案已更新');
    triggerRerender(mvuData.stat_data);
  } catch (e) {
    toast.error('档案保存失败: ' + e.message);
  }
}

export function bindProfileModalEvents() {
  $('#pf-power').off('change').on('change', function () {
    $('#pf-power-custom').toggle($(this).val() === '其他');
  });
  $('#profile-edit-overlay').off('click').on('click', function (e) {
    if (e.target === this) profileEditClose();
  });
}
