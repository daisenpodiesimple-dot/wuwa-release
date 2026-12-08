/**
 * @file profile-store.js
 * @description 主角双通道个人档案：动态资料写入楼层 `stat_data.玩家`，静态锚点写入聊天变量 `主角档案`
 */

import { getCurrentTargetKey, getHostWindow } from '../../../shared/bridge/host.js';
import { CHAT_PROTAGONIST_PROFILE_KEY, markUserIdentityEdit } from '../../../shared/contracts/mvu-keys.js';
import { escHtml } from '../../../shared/utils/dom.js';
import { PF_ATTR_OPTIONS } from '../data/portraits.js';
import { byId, qa, resolveApiFn } from './dom-scope.js';
import { triggerRerender, toast } from './state-settings.js';
import { getEditData, saveMvuAndRender } from './mvu-editors.js';
import { openConfirmModal } from '../ui/edit-modal.js';

const PROFILE_CLOSE_ANIM_MS = 160;

let profileCache = { val: null, at: 0, targetKey: '' };
let pfSchemeState = '官方';
let pendingEditMode = '';
/** @type {null | (() => void)} */
let modalCleanup = null;
/** @type {number | null} */
let profileOpenRaf = null;
/** @type {ReturnType<typeof setTimeout> | null} */
let profileCloseTimer = null;
let backdropPressIgnored = false;
const WEAPON_PREFIX_RE = /^(迅刀|长刃|音感仪|臂铠|佩枪|其他)\s*[·・]\s*/;

const setVal = (id, val) => { const el = /** @type {HTMLInputElement | HTMLSelectElement | null} */ (byId(id)); if (el) el.value = val == null ? '' : String(val); };
const getVal = (id) => (/** @type {HTMLInputElement | HTMLSelectElement | null} */ (byId(id)))?.value ?? '';
const trimVal = (id) => getVal(id).toString().trim();
const setVisible = (id, visible) => { const el = byId(id); if (el) el.style.display = visible ? 'block' : 'none'; };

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
  const targetKey = getCurrentTargetKey();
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

function profileModeTag(m) {
  return m === '自定义漂泊者' ? '自定义漂泊者' : m === '共鸣者' ? '共鸣者' : m === '完全自定义' ? '完全自定义' : m || '默认';
}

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

function pfRenderAttrs(attrs) {
  const html = attrs
    .map((a, i) => {
      const opts =
        '<option value="">未选择</option>' +
        PF_ATTR_OPTIONS.map((o) => `<option value="${o}"${a.属性 === o ? ' selected' : ''}>${o}</option>`).join('');
      return `<div class="pf-attr-row" data-i="${i}"><select class="pf-input pf-attr-sel">${opts}</select><input type="text" class="pf-input pf-attr-abl" placeholder="能力描述" value="${escHtml(a.能力 || '')}"><button type="button" class="pf-attr-del" data-action="pf-attr-del">✕</button></div>`;
    })
    .join('');
  const box = byId('pf-attrs');
  if (box) box.innerHTML = html;
}

function pfCollectAttrs() {
  return qa('#pf-attrs .pf-attr-row')
    .map((row) => {
      const sel = /** @type {HTMLSelectElement | null} */ (row.querySelector('.pf-attr-sel'));
      const abl = /** @type {HTMLInputElement | null} */ (row.querySelector('.pf-attr-abl'));
      return {
        属性: sel?.value || '',
        能力: (abl?.value || '').toString().trim(),
      };
    })
    .filter((a) => a.属性);
}

export function pfUpdateCombatVis() {
  const mode = pendingEditMode || profileCache.val?.模式;
  const visible = !mode || mode === '共鸣者' || mode === '原创角色' || (mode === '自定义漂泊者' && pfSchemeState === '自填');
  setVisible('pf-combat', visible);
}

export function pfSetScheme(s) {
  pfSchemeState = s;
  byId('pf-sp-official')?.classList.toggle('selected', s === '官方');
  byId('pf-sp-custom')?.classList.toggle('selected', s === '自填');
  pfUpdateCombatVis();
}

function rafCall(fn) {
  const hw = (() => { try { return getHostWindow(); } catch { return null; } })();
  if (typeof hw?.requestAnimationFrame === 'function') return hw.requestAnimationFrame(fn);
  return typeof requestAnimationFrame === 'function' ? requestAnimationFrame(fn) : setTimeout(fn, 0);
}

function cafCall(id) {
  if (id === null || id === undefined) return;
  const hw = (() => { try { return getHostWindow(); } catch { return null; } })();
  if (typeof hw?.cancelAnimationFrame === 'function') { hw.cancelAnimationFrame(id); return; }
  if (typeof cancelAnimationFrame === 'function') cancelAnimationFrame(id);
  else clearTimeout(id);
}

function clearProfileModalTimers() {
  if (profileOpenRaf !== null) { cafCall(profileOpenRaf); profileOpenRaf = null; }
  if (profileCloseTimer !== null) { clearTimeout(profileCloseTimer); profileCloseTimer = null; }
}

function finalizeProfileDialogClose(overlay) {
  if (!overlay) return;
  overlay.classList.remove('is-open', 'is-closing', 'open', 'show');
  try { if (typeof overlay.close === 'function') overlay.close(); } catch { /* ignore */ }
}

function openProfileDialog() {
  const overlay = /** @type {HTMLDialogElement | null} */ (byId('profile-edit-overlay'));
  if (!overlay) return;
  clearProfileModalTimers();
  backdropPressIgnored = false;
  overlay.classList.remove('is-open', 'is-closing', 'open', 'show');
  const card = overlay.querySelector?.('.pf-card');
  if (card) card.scrollTop = 0;

  let shownNative = false;
  if (typeof overlay.showModal === 'function') {
    try { if (!overlay.open) overlay.showModal(); shownNative = Boolean(overlay.open); } catch { shownNative = false; }
  }
  if (!shownNative) overlay.classList.add('open');

  profileOpenRaf = rafCall(() => {
    profileOpenRaf = null;
    const cur = /** @type {HTMLDialogElement | null} */ (byId('profile-edit-overlay'));
    if (!cur || cur !== overlay || cur.classList.contains('is-closing')) return;
    void cur.offsetWidth;
    cur.classList.remove('is-closing');
    cur.classList.add('is-open');
  });
}

function closeProfileDialog() {
  const overlay = /** @type {HTMLDialogElement | null} */ (byId('profile-edit-overlay'));
  if (profileOpenRaf !== null) { cafCall(profileOpenRaf); profileOpenRaf = null; }
  if (!overlay) { clearProfileModalTimers(); return; }
  if (profileCloseTimer !== null) return;
  const isShowing = Boolean(overlay.open || overlay.classList.contains('open') || overlay.classList.contains('show') || overlay.classList.contains('is-open'));
  if (!isShowing) { finalizeProfileDialogClose(overlay); return; }
  overlay.classList.remove('is-open');
  overlay.classList.add('is-closing');
  profileCloseTimer = setTimeout(() => {
    profileCloseTimer = null;
    finalizeProfileDialogClose(overlay);
  }, PROFILE_CLOSE_ANIM_MS);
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
    pendingEditMode = '自定义漂泊者';
  }

  const modeEl = byId('pf-mode');
  if (modeEl) modeEl.textContent = profileModeTag(mode);
  const g = ['男', '女', '未知'].includes(u.性别 || B.性别) ? (u.性别 || B.性别) : '男';
  for (const [id, val] of [
    ['pf-name', B.姓名], ['pf-gender', g], ['pf-age', u.年龄 || B.年龄], ['pf-identity', u.身份与额外设定 || B.身份],
    ['pf-faction', u.势力归属 || B.势力归属], ['pf-look', u.外貌 || B.外貌], ['pf-persona', u.性格 || B.性格],
    ['pf-extra', P.静态补充设定 || B.补充],
  ]) setVal(id, val || '');

  pfSchemeState = (P.战力方案 || C.战力方案 || (C.保留官方战力 === false ? '自填' : '官方')) === '官方' ? '官方' : '自填';
  setVisible('pf-scheme-wrap', mode === '自定义漂泊者');
  pfSetScheme(pfSchemeState);

  const power = u.战力级别 || C.战力级别 || '';
  const isPresetPower = ['轻波级', '巨浪级', '怒涛级', '海啸级'].includes(power);
  setVal('pf-power', isPresetPower ? power : (power ? '其他' : ''));
  setVisible('pf-power-custom', Boolean(power && !isPresetPower));
  setVal('pf-power-custom', !isPresetPower && power && power !== '其他' ? power : '');

  const rawWeapon = String(u.常用武器 || C.常用武器 || '').trim();
  const weaponMatch = rawWeapon.match(WEAPON_PREFIX_RE);
  const inferredType = weaponMatch ? weaponMatch[1] : '';
  setVal('pf-weapon-type', inferredType || C.武器类别 || '');
  setVal('pf-weapon', inferredType ? stripRepeatedWeaponPrefix(rawWeapon, inferredType) : rawWeapon);
  setVal('pf-tacet', u.声痕位置 || C.声痕位置 || '');

  const abilityEntries = Object.entries(u.共鸣能力 || {}).map(([k, v]) => {
    const attrM = String(v).match(/属性\[([^\]]+)\]/);
    return { 属性: attrM ? attrM[1] : k, 能力: String(v) };
  });
  const initAttrs = abilityEntries.length
    ? abilityEntries
    : (C.共鸣属性 || []).map((a) => ({ 属性: a.属性 || '', 能力: a.能力 || '' }));
  pfRenderAttrs(initAttrs);
  pfUpdateCombatVis();
  openProfileDialog();
}

export function profileEditClose() {
  pendingEditMode = '';
  closeProfileDialog();
}

export function pfAttrDel(el) {
  el?.closest?.('.pf-attr-row')?.remove();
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
    const powerSel = getVal('pf-power') || '';
    const powerVal = powerSel === '其他' ? trimVal('pf-power-custom') || '其他' : powerSel;
    const genderVal = getVal('pf-gender') || '男';
    const [nameVal, ageVal, idVal, factionVal, lookVal, personaVal, staticNote, weaponType, tacetVal] = [
      'pf-name', 'pf-age', 'pf-identity', 'pf-faction', 'pf-look', 'pf-persona', 'pf-extra', 'pf-weapon-type', 'pf-tacet',
    ].map(trimVal);
    const weaponText = stripRepeatedWeaponPrefix(getVal('pf-weapon'), weaponType);
    const weaponCombined = [weaponType, weaponText].filter(Boolean).join(' · ');
    const attrs = pfCollectAttrs();

    // 1. 动态资料直接写入楼层 stat_data.玩家（AI 可读可改、随楼层回溯）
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

    // 2. 静态锚点（模式 / 战力方案 / 静态补充设定 / 基础信息 / 战斗信息）写入聊天变量 主角档案（供世界书 EJS 读取）
    const oldBase = oldP.基础信息 && typeof oldP.基础信息 === 'object' ? oldP.基础信息 : {};
    const oldCombat = oldP.战斗信息 && typeof oldP.战斗信息 === 'object' ? oldP.战斗信息 : {};
    const resolvedMode = pendingEditMode || oldP.模式 || (mvuData?.stat_data?.玩家?.是否是漂泊者 === false ? '原创角色' : '自定义漂泊者');
    const resolvedScheme = resolvedMode === '自定义漂泊者' ? pfSchemeState : '自填';
    const nextChatProfile = {
      ...oldP,
      模式: resolvedMode,
      战力方案: resolvedScheme,
      静态补充设定: staticNote,
      基础信息: { ...oldBase, 姓名: nameVal || oldBase.姓名 || '', 性别: genderVal, 年龄: ageVal, 身份: idVal || oldBase.身份 || '', 势力归属: factionVal, 外貌: lookVal, 性格: personaVal, 补充: staticNote },
      战斗信息: { ...oldCombat, 战力方案: resolvedScheme, 保留官方战力: resolvedMode === '自定义漂泊者' && resolvedScheme === '官方', 共鸣属性: attrs, 战力级别: powerVal, 武器类别: weaponType, 常用武器: weaponText, 声痕位置: tacetVal },
    };
    const gv = resolveApiFn('getVariables');
    const rv = resolveApiFn('replaceVariables');
    const iav = resolveApiFn('insertOrAssignVariables');
    if (gv && rv) {
      const vars = (await gv({ type: 'chat' })) || {};
      vars[CHAT_PROTAGONIST_PROFILE_KEY] = nextChatProfile;
      await rv(vars, { type: 'chat' });
    } else if (iav) {
      await iav({ [CHAT_PROTAGONIST_PROFILE_KEY]: nextChatProfile }, { type: 'chat' });
    }
    profileCache = { val: nextChatProfile, at: Date.now(), targetKey: getCurrentTargetKey() };
    profileEditClose();
    toast.success('个人档案已更新');
    triggerRerender(mvuData?.stat_data || null);
  } catch (e) {
    toast.error('档案保存失败: ' + (e && e.message ? e.message : e));
  }
}

export function bindProfileModalEvents(disposables) {
  if (modalCleanup) { modalCleanup(); modalCleanup = null; }
  const powerEl = /** @type {HTMLSelectElement | null} */ (byId('pf-power'));
  const overlayEl = /** @type {HTMLDialogElement | null} */ (byId('profile-edit-overlay'));
  const handlePowerChange = () => { if (powerEl) setVisible('pf-power-custom', powerEl.value === '其他'); };
  const handleOverlayPointerDown = (e) => { backdropPressIgnored = e.target !== overlayEl; };
  const handleOverlayClick = (e) => {
    const ignored = backdropPressIgnored;
    backdropPressIgnored = false;
    if (e.target === overlayEl && !ignored) profileEditClose();
  };
  const handleOverlayCancel = (e) => { e.preventDefault(); profileEditClose(); };
  const handleOverlayKeydown = (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); profileEditClose(); } };
  const bindings = [
    [powerEl, 'change', handlePowerChange],
    [overlayEl, 'pointerdown', handleOverlayPointerDown],
    [overlayEl, 'click', handleOverlayClick],
    [overlayEl, 'cancel', handleOverlayCancel],
    [overlayEl, 'keydown', handleOverlayKeydown],
  ];
  const resetModal = () => { clearProfileModalTimers(); backdropPressIgnored = false; finalizeProfileDialogClose(overlayEl); };
  if (disposables && typeof disposables.listen === 'function') {
    for (const [el, evt, fn] of bindings) if (el) disposables.listen(el, evt, fn);
    disposables.add?.(resetModal);
    return;
  }
  for (const [el, evt, fn] of bindings) el?.addEventListener?.(evt, fn);
  modalCleanup = () => { for (const [el, evt, fn] of bindings) el?.removeEventListener?.(evt, fn); resetModal(); };
}
