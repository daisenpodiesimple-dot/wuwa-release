/**
 * @file profile-store.js
 * @description 主角双通道个人档案：动态资料写入楼层 `stat_data.玩家`，静态锚点写入聊天变量 `主角档案`
 */

import { getCurrentTargetKey } from '../../../shared/bridge/host.js';
import { saveChatVar } from '../../../shared/bridge/tavern-api.js';
import { CHAT_PROTAGONIST_PROFILE_KEY, markUserIdentityEdit } from '../../../shared/contracts/mvu-keys.js';
import { escHtml } from '../../../shared/utils/dom.js';
import { PF_ATTR_OPTIONS } from '../data/portraits.js';
import { openConfirmModal, openFormModal } from '../ui/edit-modal.js';
import { resolveApiFn } from './dom-scope.js';
import { bumpProfileRevision, toast, triggerRerender } from './state-settings.js';
import { getEditData, saveMvuAndRender } from './mvu-service.js';

let profileCache = { val: null, at: 0, targetKey: '' };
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

/** 主动失效主角档案短缓存（供模式同步写回后调用） */
export function invalidateProfileCache() {
  profileCache = { val: null, at: 0, targetKey: '' };
  bumpProfileRevision();
}

/** 重置主角档案模块状态（供 `teardown()` 调用） */
export function resetProfileStore() {
  invalidateProfileCache();
}

export async function readChatProfile(force = false) {
  const targetKey = getCurrentTargetKey({ includeChatId: true });
  if (!force && profileCache.targetKey === targetKey && Date.now() - profileCache.at < 3000) {
    return profileCache.val;
  }
  let val = null;
  try {
    const gv = resolveApiFn('getVariables');
    if (gv) {
      const cv = await gv({ type: 'chat' });
      val = (cv && cv[CHAT_PROTAGONIST_PROFILE_KEY]) || null;
    }
  } catch (e) {
    console.warn('[状态栏] 读主角档案失败', e);
  }
  profileCache = { val, at: Date.now(), targetKey };
  return val;
}

export async function getProfileCached() {
  return readChatProfile(false);
}

const profileModeTag = (m) =>
  (m === '自定义漂泊者' || m === '共鸣者' || m === '完全自定义' ? m : m || '默认');

const PROFILE_EXTRA_DEFS = [
  ['势力归属', '势力', '点击修改势力归属'],
  ['年龄', '年龄', '点击修改年龄'],
  ['外貌', '外貌', ''],
  ['性格', '性格', '点击修改性格'],
  ['战力级别', '战力级别', '点击修改战力级别'],
  ['常用武器', '常用武器', '点击修改常用武器'],
  ['声痕位置', '声痕位置', ''],
];

export function buildProfileExtraRows(P, player = {}) {
  const mode = P?.模式 || (player.是否是漂泊者 === false ? '原创角色' : '原著漂泊者');
  let rows = '';
  for (const [key, label, tip] of PROFILE_EXTRA_DEFS) {
    if (!player[key]) continue;
    const valHtml = tip
      ? `<span class="val editable-text" data-action="edit-user-field" data-field="${key}" title="${tip}">${escHtml(player[key])}</span>`
      : `<span class="val">${escHtml(player[key])}</span>`;
    rows += `<div class="row"><span class="label">${label}</span>${valHtml}</div>`;
  }
  if (P?.静态补充设定) {
    const note = P.静态补充设定.length > 36 ? P.静态补充设定.slice(0, 36) + '…' : P.静态补充设定;
    rows += `<div class="row"><span class="label">补充设定</span><span class="val editable-text" data-action="open-profile-edit" title="点击查看或编辑补充设定">${escHtml(note)}</span></div>`;
  }
  const scheme = P?.战力方案 || P?.战斗信息?.战力方案 || '官方';
  if (mode === '自定义漂泊者' && scheme === '官方') {
    rows += '<div class="row"><span class="label">战力方案</span><span class="val" style="color:var(--accent-color)">官方漂泊者战力</span></div>';
  }
  return rows;
}

function buildProfileFormFields(mode, scheme, P, u) {
  const B = P.基础信息 || {};
  const C = P.战斗信息 || {};
  const gender = ['男', '女', '未知'].includes(u.性别 || B.性别) ? (u.性别 || B.性别) : '未知';
  const power = u.战力级别 || C.战力级别 || '';
  const rawWeapon = String(u.常用武器 || C.常用武器 || '').trim();
  const weaponMatch = rawWeapon.match(WEAPON_PREFIX_RE);
  const inferredType = weaponMatch ? weaponMatch[1] : '';
  const weaponText = inferredType ? stripRepeatedWeaponPrefix(rawWeapon, inferredType) : rawWeapon;
  const abilityEntries = Object.entries(u.共鸣能力 || {}).map(([k, v]) => {
    const attrM = String(v).match(/属性\[([^\]]+)\]/);
    return { key: attrM ? attrM[1] : k, value: String(v) };
  });
  const initAttrs = abilityEntries.length
    ? abilityEntries
    : (C.共鸣属性 || []).map((a) => ({ key: a.属性 || '', value: a.能力 || '' })).filter((a) => a.key);

  const fields = [
    { type: 'section', title: '基础信息' },
    { key: '姓名', name: '姓名', label: '姓名（仅本档案显示用）', type: 'text', value: B.姓名 || '', halfWidth: true, placeholder: '留空则沿用原值' },
    { key: '性别', name: '性别', label: '性别', type: 'select', value: gender, halfWidth: true, options: ['男', '女', '未知'] },
    { key: '年龄', name: '年龄', label: '年龄', type: 'text', value: u.年龄 || B.年龄 || '', halfWidth: true, placeholder: '可选' },
    { key: '势力归属', name: '势力归属', label: '势力归属', type: 'text', value: u.势力归属 || B.势力归属 || '', halfWidth: true, placeholder: '可选' },
    { key: '身份', name: '身份', label: '角色身份锚定', type: 'text', value: u.身份与额外设定 || B.身份 || '', placeholder: '一两句话概括' },
    { key: '外貌', name: '外貌', label: '外貌', type: 'textarea', rows: 2, value: u.外貌 || B.外貌 || '' },
    { key: '性格', name: '性格', label: '性格', type: 'textarea', rows: 2, value: u.性格 || B.性格 || '' },
    { key: '补充', name: '补充', label: '身份补充', type: 'textarea', rows: 2, value: P.静态补充设定 || B.补充 || '' },
  ];

  if (mode === '自定义漂泊者') {
    fields.push(
      { type: 'section', title: '战力方案' },
      {
        key: '战力方案',
        name: '战力方案',
        label: '战力方案',
        type: 'select',
        value: scheme,
        options: [{ value: '官方', label: '保留官方战力' }, { value: '自填', label: '自填战斗信息' }],
        hint: '选择「自填战斗信息」时以下战斗设置生效',
      }
    );
  }

  fields.push(
    { type: 'section', title: '战斗信息' },
    {
      key: '共鸣属性',
      name: '共鸣属性',
      label: '共鸣属性',
      type: 'kv-list',
      value: initAttrs,
      returnType: 'entries',
      keyPlaceholder: '属性',
      valuePlaceholder: '能力描述',
      addText: '添加属性',
      hint: `属性可选：${PF_ATTR_OPTIONS.join(' / ')}（最多 6 项）`,
    },
    { key: '战力级别', name: '战力级别', label: '战力级别', type: 'text', value: power, halfWidth: true, chips: ['轻波级', '巨浪级', '怒涛级', '海啸级'], placeholder: '输入或点选' },
    { key: '声痕位置', name: '声痕位置', label: '声痕位置', type: 'text', value: u.声痕位置 || C.声痕位置 || '', halfWidth: true, placeholder: '可选' },
    { key: '武器类别', name: '武器类别', label: '武器类别', type: 'select', value: inferredType || C.武器类别 || '', dropdown: true, halfWidth: true, options: [{ value: '', label: '未设定' }, '迅刀', '长刃', '音感仪', '臂铠', '佩枪', '其他'] },
    { key: '常用武器', name: '常用武器', label: '常用武器', type: 'text', value: weaponText, halfWidth: true, placeholder: '名称或外观（可选）' }
  );
  return fields;
}

function normalizeFormAttrs(raw) {
  const rows = Array.isArray(raw)
    ? raw.map((it) => ({ 属性: String(it?.key ?? it?.属性 ?? '').trim(), 能力: String(it?.value ?? it?.能力 ?? '').trim() }))
    : Object.entries(raw && typeof raw === 'object' ? raw : {}).map(([k, v]) => ({ 属性: String(k).trim(), 能力: String(v ?? '').trim() }));
  return rows.filter((a) => a.属性).slice(0, 6);
}

export async function openProfileEdit() {
  const P = (await readChatProfile(true)) || {};
  const sd = await getEditData();
  const u = sd.玩家 || {};
  const C = P.战斗信息 || {};
  let mode = P.模式 || (u.是否是漂泊者 === false ? '完全自定义' : '原著漂泊者');
  if (mode === '原著漂泊者') {
    const ok = await openConfirmModal({
      title: '切换为自定义漂泊者',
      message:
        '当前为「原著漂泊者」模式（沿用官方外形与战力）。\n\n' +
        '若继续编辑自设档案，将切换为「自定义漂泊者」模式；如只想修改性别、穿着或身份设定，请直接点击档案面板对应条目。\n\n' +
        '是否切换为「自定义漂泊者」并打开档案编辑？',
      confirmText: '切换并编辑',
      cancelText: '取消',
    });
    if (!ok) return;
    mode = '自定义漂泊者';
  }

  const initScheme = (P.战力方案 || C.战力方案 || (C.保留官方战力 === false ? '自填' : '官方')) === '官方' ? '官方' : '自填';
  const res = await openFormModal({
    title: `编辑个人档案 · ${profileModeTag(mode)}`,
    subtitle: '动态资料同步至当前楼层，静态锚点写入主角档案',
    submitText: '保存档案',
    confirmText: '保存档案',
    fields: buildProfileFormFields(mode, initScheme, P, u),
  });
  const values = res && typeof res === 'object' && 'action' in res
    ? (res.action === 'submit' ? res.values : null)
    : (res && typeof res === 'object' ? res : null);
  if (!values) return;

  try {
    const oldP = JSON.parse(JSON.stringify(P || {}));
    const genderVal = String(values.性别 || '男');
    const nameVal = String(values.姓名 ?? '').trim();
    const ageVal = String(values.年龄 ?? '').trim();
    const idVal = String(values.身份 ?? '').trim();
    const factionVal = String(values.势力归属 ?? '').trim();
    const lookVal = String(values.外貌 ?? '').trim();
    const personaVal = String(values.性格 ?? '').trim();
    const staticNote = String(values.补充 ?? '').trim();
    const powerVal = String(values.战力级别 ?? '').trim();
    const weaponType = String(values.武器类别 ?? '').trim();
    const weaponText = stripRepeatedWeaponPrefix(values.常用武器, weaponType);
    const weaponCombined = [weaponType, weaponText].filter(Boolean).join(' · ');
    const tacetVal = String(values.声痕位置 ?? '').trim();
    const attrs = normalizeFormAttrs(values.共鸣属性);
    const resolvedScheme = mode === '自定义漂泊者' ? (values.战力方案 === '官方' ? '官方' : '自填') : '自填';

    const mvuData = await saveMvuAndRender((md) => {
      const p = md.stat_data.玩家;
      p.性别 = genderVal;
      if (idVal) {
        p.身份与额外设定 = idVal;
        markUserIdentityEdit();
      }
      for (const [k, v] of [
        ['年龄', ageVal], ['势力归属', factionVal], ['外貌', lookVal],
        ['性格', personaVal], ['战力级别', powerVal], ['常用武器', weaponCombined], ['声痕位置', tacetVal],
      ]) {
        if (v) p[k] = v; else delete p[k];
      }
      const abMap = {};
      attrs.forEach((a, idx) => {
        const key = a.属性 + (attrs.length > 1 ? `${idx + 1}` : '');
        abMap[key] = a.能力.includes('|') ? a.能力 : `属性[${a.属性}] | 共鸣能力 | ${a.能力 || '待补充'} | 熟练`;
      });
      p.共鸣能力 = abMap;
    });

    const oldBase = oldP.基础信息 && typeof oldP.基础信息 === 'object' ? oldP.基础信息 : {};
    const oldCombat = oldP.战斗信息 && typeof oldP.战斗信息 === 'object' ? oldP.战斗信息 : {};
    const nextChatProfile = {
      ...oldP,
      模式: mode,
      战力方案: resolvedScheme,
      静态补充设定: staticNote,
      基础信息: { ...oldBase, 姓名: nameVal || oldBase.姓名 || '', 性别: genderVal, 年龄: ageVal, 身份: idVal || oldBase.身份 || '', 势力归属: factionVal, 外貌: lookVal, 性格: personaVal, 补充: staticNote },
      战斗信息: { ...oldCombat, 战力方案: resolvedScheme, 保留官方战力: mode === '自定义漂泊者' && resolvedScheme === '官方', 共鸣属性: attrs, 战力级别: powerVal, 武器类别: weaponType, 常用武器: weaponText, 声痕位置: tacetVal },
    };
    await saveChatVar(CHAT_PROTAGONIST_PROFILE_KEY, nextChatProfile);
    profileCache = { val: nextChatProfile, at: Date.now(), targetKey: getCurrentTargetKey({ includeChatId: true }) };
    bumpProfileRevision();
    toast.success('个人档案已更新');
    triggerRerender(mvuData?.stat_data || null);
  } catch (e) {
    toast.error('档案保存失败: ' + (e && e.message ? e.message : e));
  }
}
