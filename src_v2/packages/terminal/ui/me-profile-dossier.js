/**
 * @file ui/me-profile-dossier.js
 * @description 「我」页签 3 卡片概览条（贝币/好友动态/CG 收藏）与状态栏双向同步「个人档案」卡片
 */

import { DisposableStore, asElement, escHtml } from '../../../shared/utils/dom.js';
import { saveChatVar } from '../../../shared/bridge/tavern-api.js';
import { CHAT_PROTAGONIST_PROFILE_KEY, markUserIdentityEdit } from '../../../shared/contracts/mvu-keys.js';
import { formatShellCredits } from '../../../shared/contracts/economy-constants.js';
import { apiGetVariables } from '../core/host-env.js';
import { emitMvuUpdated, mutateMvu, readMvuSnapshot } from '../core/services/mvu-bridge.js';
import { getPlayerBalance } from '../core/economy-wallet.js';
import { getMomentsStore } from '../core/moments-store.js';
import { cgState, getCharStats, readUnlock } from '../core/cg-store.js';
import { closeModal, confirmDialog, openModal } from './kit/dialog.js';
import { showToast } from './kit/toast.js';

const CORE_EDIT_FIELDS = {
  身体状态: { label: '身体状态', chips: ['健康', '疲惫', '轻伤', '重伤', '虚弱'], placeholder: '输入或点选身体状态' },
  当前穿着: { label: '当前穿着', multiline: true, placeholder: '描述主角当前着装' },
  身份与额外设定: { label: '身份设定', multiline: true, placeholder: '一两句话概括身份背景', chatBaseKey: '身份', markIdentity: true },
};
const EXT_FIELD_DEFS = [
  { key: '年龄', label: '年龄', chatBaseKey: '年龄', placeholder: '可选' },
  { key: '势力归属', label: '势力归属', chatBaseKey: '势力归属', chips: ['黑海岸', '今州', '黎那汐塔', '星炬学院'], placeholder: '输入或点选势力' },
  { key: '战力级别', label: '战力级别', chatCombatKey: '战力级别', chips: ['轻波级', '巨浪级', '怒涛级', '海啸级'], placeholder: '输入或点选战力级别' },
  { key: '常用武器', label: '常用武器', chatCombatKey: '常用武器', placeholder: '名称或类型（可选）' },
  { key: '声痕位置', label: '声痕位置', chatCombatKey: '声痕位置', placeholder: '可选' },
  { key: '外貌', label: '外貌', chatBaseKey: '外貌', multiline: true, full: true, placeholder: '外貌特征描述' },
  { key: '性格', label: '性格', chatBaseKey: '性格', multiline: true, full: true, placeholder: '性格特点描述' },
  { key: '补充设定', label: '补充设定', staticOnly: true, multiline: true, full: true, placeholder: '静态背景补充设定' },
];
const EXT_FIELD_MAP = Object.fromEntries(EXT_FIELD_DEFS.map((f) => [f.key, f]));
const safeRead = (fn, fb) => { try { return fn(); } catch { return fb; } };

function readCgCollectionStats() {
  const unlock = safeRead(() => readUnlock(false), {}) || {};
  let [unlocked, total] = [0, 0];
  for (const ch of Object.keys(cgState.cgMap?.角色 || {})) {
    const st = getCharStats(ch, unlock);
    unlocked += Number(st.已解锁) || 0; total += Number(st.总数) || 0;
  }
  return { unlocked, total };
}

function readPlayerDossierState() {
  const player = safeRead(() => readMvuSnapshot()?.statData?.玩家, null) || {};
  const chatProf = safeRead(() => apiGetVariables({ type: 'chat' })?.[CHAT_PROTAGONIST_PROFILE_KEY], null) || {};
  const [base, combat] = [chatProf.基础信息 || {}, chatProf.战斗信息 || {}];
  const gender = ['男', '女', '未知'].includes(player.性别 || base.性别) ? (player.性别 || base.性别) : '未知';
  const isRover = player.是否是漂泊者 !== false;
  const extValues = Object.fromEntries([
    ['年龄', player.年龄 || base.年龄], ['势力归属', player.势力归属 || base.势力归属],
    ['战力级别', player.战力级别 || combat.战力级别], ['常用武器', player.常用武器 || combat.常用武器],
    ['声痕位置', player.声痕位置 || combat.声痕位置], ['外貌', player.外貌 || base.外貌],
    ['性格', player.性格 || base.性格], ['补充设定', chatProf.静态补充设定 || base.补充],
  ].map(([k, v]) => [k, String(v || '').trim()]));
  const abilities = Object.keys(player.共鸣能力 && typeof player.共鸣能力 === 'object' ? player.共鸣能力 : {});
  return {
    gender, isRover, mode: String(chatProf.模式 || (isRover ? '原著漂泊者' : '完全自定义')).trim(),
    bodyState: String(player.身体状态 || '').trim() || '健康',
    outfit: String(player.当前穿着 || '').trim(),
    identity: String(player.身份与额外设定 || base.身份 || '').trim(),
    extValues, abilities, hasExt: Object.values(extValues).some(Boolean) || abilities.length > 0,
  };
}

function ensureDossierContainers(viewEl) {
  if (!viewEl) return { kpiEl: null, dossierEl: null };
  const doc = viewEl.ownerDocument;
  let kpiEl = viewEl.querySelector('#fx-me-kpi-strip');
  let dossierEl = viewEl.querySelector('#fx-me-dossier');
  const profEl = viewEl.querySelector('.fx-me-profile');
  if (!kpiEl && doc?.createElement) {
    kpiEl = doc.createElement('div');
    kpiEl.id = 'fx-me-kpi-strip'; kpiEl.className = 'fx-me-kpi-strip';
    const walletBtn = doc.createElement('button');
    walletBtn.type = 'button'; walletBtn.id = 'fx-me-open-wallet'; walletBtn.className = 'fx-me-kpi-card is-wallet';
    walletBtn.innerHTML = '<span class="fx-me-kpi-lbl">贝币</span><span class="fx-me-kpi-val" id="fx-me-wallet-bal">0</span>';
    kpiEl.appendChild(walletBtn);
    for (const [id, key, lbl, valId, init] of [
      ['fx-me-kpi-moments', 'moments', '好友动态', 'fx-me-kpi-moments-val', '0 条'],
      ['fx-me-kpi-cg', 'cg', 'CG 收藏', 'fx-me-kpi-cg-val', '0 / 0'],
    ]) {
      const b = doc.createElement('button');
      b.type = 'button'; b.id = id; b.className = 'fx-me-kpi-card'; b.setAttribute('data-me-kpi', key);
      b.innerHTML = `<span class="fx-me-kpi-lbl">${lbl}</span><span class="fx-me-kpi-val" id="${valId}">${init}</span>`;
      kpiEl.appendChild(b);
    }
    if (profEl?.after) profEl.after(kpiEl); else viewEl.appendChild(kpiEl);
  }
  if (!dossierEl && doc?.createElement) {
    dossierEl = doc.createElement('section');
    dossierEl.id = 'fx-me-dossier'; dossierEl.className = 'fx-me-dossier';
    if (kpiEl?.after) kpiEl.after(dossierEl); else viewEl.appendChild(dossierEl);
  }
  return { kpiEl, dossierEl };
}

const buildDossierRow = (key, label, value, full = false) =>
  `<button type="button" class="fx-me-dos-row${full ? ' is-full' : ''}" data-dossier-edit="${escHtml(key)}"><span class="fx-me-dos-k">${escHtml(label)}</span><span class="fx-me-dos-v${value ? '' : ' is-empty'}">${escHtml(value || '未设置')}</span></button>`;

/** 渲染「我」页签 3 卡片概览条与「个人档案」实时同步卡片 */
export function renderMeProfileDossier(viewEl) {
  if (!viewEl) return;
  const { kpiEl, dossierEl } = ensureDossierContainers(viewEl);
  if (kpiEl) {
    const balEl = kpiEl.querySelector('#fx-me-wallet-bal');
    if (balEl) balEl.textContent = formatShellCredits(safeRead(getPlayerBalance, 0));
    const momEl = kpiEl.querySelector('#fx-me-kpi-moments-val');
    if (momEl) momEl.textContent = `${safeRead(() => getMomentsStore().posts?.length, 0)} 条`;
    const cgEl = kpiEl.querySelector('#fx-me-kpi-cg-val');
    if (cgEl) { const { unlocked, total } = readCgCollectionStats(); cgEl.textContent = `${unlocked} / ${total}`; }
  }
  if (!dossierEl) return;
  const prevDetails = dossierEl.querySelector('.fx-me-ext-details');
  const d = readPlayerDossierState();
  const detailsOpen = prevDetails ? prevDetails.open : false;
  const extRowsHtml = EXT_FIELD_DEFS.map((f) => buildDossierRow(f.key, f.label, d.extValues[f.key], f.full)).join('');
  const abHtml = d.abilities.length
    ? `<div class="fx-me-ab-wrap"><span class="fx-me-dos-k">共鸣能力</span><div class="fx-me-ab-tags">${d.abilities.map((a) => `<span class="fx-me-ab-tag">${escHtml(a)}</span>`).join('')}</div></div>`
    : '';
  dossierEl.innerHTML =
    `<div class="fx-me-dos-head"><span class="fx-me-dos-title">个人档案</span><span class="fx-me-dos-sync">与状态栏同步</span></div>` +
    `<div class="fx-me-dos-grid">` +
      `<div class="fx-me-dos-ctrl"><span class="fx-me-dos-k">性别</span><div class="fx-me-seg">${['男', '女', '未知'].map((g) => `<button type="button" class="fx-me-seg-btn${d.gender === g ? ' on' : ''}" data-dossier-gender="${g}">${g}</button>`).join('')}</div></div>` +
      `<div class="fx-me-dos-ctrl"><span class="fx-me-dos-k">身份归属</span><div class="fx-me-seg">${[['1', '漂泊者'], ['0', '原创']].map(([v, lbl]) => `<button type="button" class="fx-me-seg-btn${(d.isRover ? '1' : '0') === v ? ' on' : ''}" data-dossier-rover="${v}">${lbl}</button>`).join('')}</div></div>` +
      buildDossierRow('身体状态', '身体状态', d.bodyState) +
      buildDossierRow('当前穿着', '当前穿着', d.outfit) +
      buildDossierRow('身份与额外设定', '身份设定', d.identity, true) +
    `</div><details class="fx-me-ext-details"${detailsOpen ? ' open' : ''}>` +
      `<summary class="fx-me-ext-sum"><span>更多档案设定</span><span class="fx-me-mode-pill">${escHtml(d.mode)}</span></summary>` +
      `<div class="fx-me-dos-grid is-ext">${extRowsHtml}</div>${abHtml}</details>`;
}

function openDossierFieldEditor(def, curVal) {
  return new Promise((resolve) => {
    let settled = false;
    const done = (v) => { if (!settled) { settled = true; resolve(v); } };
    const chipsHtml = Array.isArray(def.chips)
      ? `<div class="fx-me-chip-bar">${def.chips.map((c) => `<button type="button" class="fx-me-chip${c === curVal ? ' on' : ''}" data-me-chip="${escHtml(c)}">${escHtml(c)}</button>`).join('')}</div>`
      : '';
    const fieldHtml = def.multiline
      ? `<textarea class="fx-dialog-input fx-me-edit-inp" rows="3" placeholder="${escHtml(def.placeholder || '')}">${escHtml(curVal || '')}</textarea>`
      : `<input type="text" class="fx-dialog-input fx-me-edit-inp" value="${escHtml(curVal || '')}" placeholder="${escHtml(def.placeholder || '')}">`;
    const modalStore = new DisposableStore();
    const el = openModal({
      id: 'fx-me-dossier-edit-modal', title: `编辑${def.label}`, size: 'sm', disposables: modalStore,
      bodyHtml: `${chipsHtml}${fieldHtml}`,
      footerHtml: '<button type="button" class="fx-dialog-btn" data-dialog-close="1">取消</button><button type="button" class="fx-dialog-btn is-primary" data-me-edit-save="1">保存</button>',
      onClose: () => { modalStore.dispose(); done(null); },
    })?.el;
    if (!el) { done(null); return; }
    const inp = el.querySelector('.fx-me-edit-inp');
    modalStore.listen(el, 'click', (ev) => {
      const chip = asElement(ev.target)?.closest?.('[data-me-chip]');
      if (chip && inp) {
        inp.value = chip.getAttribute('data-me-chip') || '';
        for (const c of el.querySelectorAll('[data-me-chip]')) c.classList.toggle('on', c === chip);
        return;
      }
      if (asElement(ev.target)?.closest?.('[data-me-edit-save]')) { done(String(inp?.value ?? '').trim()); closeModal('fx-me-dossier-edit-modal'); }
    });
    if (inp) {
      modalStore.listen(inp, 'keydown', (ev) => {
        if (ev.key === 'Enter' && (!def.multiline || ev.ctrlKey || ev.metaKey)) { ev.preventDefault(); done(String(inp.value ?? '').trim()); closeModal('fx-me-dossier-edit-modal'); }
      });
      try { inp.focus(); } catch { /* ignore */ }
    }
  });
}

async function persistChatProfilePatch(patchFn) {
  const cur = safeRead(() => apiGetVariables({ type: 'chat' })?.[CHAT_PROTAGONIST_PROFILE_KEY], null) || {};
  const next = patchFn(cur && typeof cur === 'object' ? cur : {});
  if (next) await saveChatVar(CHAT_PROTAGONIST_PROFILE_KEY, next);
}

/** 绑定「我」页签概览条与个人档案全部交互（托管至外部 DisposableStore） */
export function bindMeProfileDossier(store, viewEl, { onMutated, onOpenMoments, onOpenCg } = {}) {
  if (!store || !viewEl) return;
  ensureDossierContainers(viewEl);
  store.listen(viewEl, 'click', async (ev) => {
    const t = asElement(ev.target);
    if (!t) return;
    const kpiBtn = t.closest('[data-me-kpi]');
    if (kpiBtn && viewEl.contains(kpiBtn)) {
      const k = kpiBtn.getAttribute('data-me-kpi');
      return k === 'moments' ? onOpenMoments?.() : k === 'cg' ? onOpenCg?.() : undefined;
    }
    const genderBtn = t.closest('[data-dossier-gender]');
    if (genderBtn && viewEl.contains(genderBtn)) {
      const val = genderBtn.getAttribute('data-dossier-gender');
      if (!val) return;
      await persistChatProfilePatch((old) => ({ ...old, 基础信息: { ...(old.基础信息 || {}), 性别: val } }));
      await mutateMvu((sd) => { if (!sd.玩家) sd.玩家 = {}; sd.玩家.性别 = val; });
      onMutated?.(); showToast(`性别已设为：${val}`, { type: 'success' }); return;
    }
    const roverBtn = t.closest('[data-dossier-rover]');
    if (roverBtn && viewEl.contains(roverBtn)) {
      const isRover = roverBtn.getAttribute('data-dossier-rover') === '1';
      await persistChatProfilePatch((old) => ({ ...old, 模式: isRover ? (old.模式 === '自定义漂泊者' ? '自定义漂泊者' : '原著漂泊者') : (old.模式 === '共鸣者' ? '共鸣者' : '完全自定义') }));
      await mutateMvu((sd) => { if (!sd.玩家) sd.玩家 = {}; sd.玩家.是否是漂泊者 = isRover; });
      onMutated?.(); showToast(`身份归属已切换为：${isRover ? '漂泊者' : '原创'}`, { type: 'success' }); return;
    }
    const editBtn = t.closest('[data-dossier-edit]');
    if (!editBtn || !viewEl.contains(editBtn)) return;
    const fieldKey = editBtn.getAttribute('data-dossier-edit') || '';
    const isExt = Object.prototype.hasOwnProperty.call(EXT_FIELD_MAP, fieldKey);
    const def = isExt ? EXT_FIELD_MAP[fieldKey] : CORE_EDIT_FIELDS[fieldKey];
    if (!def) return;
    const st = readPlayerDossierState();
    let switchedMode = false;
    if (isExt && st.mode === '原著漂泊者') {
      const ok = await confirmDialog({
        title: '切换为自定义漂泊者', size: 'sm', confirmText: '切换并编辑', cancelText: '取消',
        message: '当前为「原著漂泊者」模式，继续编辑扩展档案将切换为「自定义漂泊者」模式。是否继续？',
      });
      if (!ok) return;
      switchedMode = true;
    }
    const curVal = isExt ? st.extValues[fieldKey] : (fieldKey === '身体状态' ? st.bodyState : fieldKey === '当前穿着' ? st.outfit : st.identity);
    const nextVal = await openDossierFieldEditor(def, curVal);
    if (nextVal === null) return;
    if (def.staticOnly || def.chatBaseKey || def.chatCombatKey || switchedMode) {
      await persistChatProfilePatch((old) => {
        const next = { ...old, ...(switchedMode ? { 模式: '自定义漂泊者' } : {}) };
        if (def.staticOnly) { next.静态补充设定 = nextVal; next.基础信息 = { ...(old.基础信息 || {}), 补充: nextVal }; }
        else if (def.chatBaseKey) next.基础信息 = { ...(old.基础信息 || {}), [def.chatBaseKey]: nextVal };
        else if (def.chatCombatKey) next.战斗信息 = { ...(old.战斗信息 || {}), [def.chatCombatKey]: nextVal };
        return next;
      });
    }
    if (def.staticOnly) emitMvuUpdated(safeRead(() => readMvuSnapshot()?.statData, null), 'terminal');
    else { if (def.markIdentity) markUserIdentityEdit(); await mutateMvu((sd) => { if (!sd.玩家) sd.玩家 = {}; if (nextVal) sd.玩家[fieldKey] = nextVal; else delete sd.玩家[fieldKey]; }); }
    onMutated?.(); showToast(`${def.label}已更新`, { type: 'success' });
  });
}
