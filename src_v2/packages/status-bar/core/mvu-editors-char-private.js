/**
 * @file mvu-editors-char-private.js
 * @description 角色牵绊归属切换、初夜/性爱状态、私密档案与性爱日志编辑动作
 */

import { markUserBondEdit } from '../../../shared/contracts/mvu-keys.js';
import { isBondChar } from '../data/portraits.js';
import { openConfirmModal, openFormModal } from '../ui/edit-modal.js';
import { state } from './state-settings.js';
import { applyMvuEdit, getEditData, injTip } from './mvu-service.js';

const DEFAULT_SEX = () => ({ 是否正在性爱: false, 高潮进度: 0, 高潮计数: 0, _高潮次数上限: 5 });
const DEFAULT_PRIV = () => ({ 已经历初夜: false, 性爱经验: '无', 持久痕迹: '无', 性爱日志: [] });
const getCharOrNull = async (charName) => (charName ? (await getEditData()).角色?.[charName] || null : null);

const mutateChar = (charName, fn, promptMsg, opts) =>
  applyMvuEdit((md) => {
    const target = md?.stat_data?.角色?.[charName];
    return target ? fn(target, md) : false;
  }, promptMsg, opts);

async function runCharConfirm(charName, cfg, fn, promptMsg, opts) {
  if (!cfg || !(await getCharOrNull(charName))) return;
  if (!(await openConfirmModal({ confirmText: '确定', danger: false, ...cfg }))) return;
  cfg.beforeApply?.();
  await mutateChar(charName, fn, promptMsg, opts);
}

async function toggleCharBool(charName, readCur, makeCfg, applyFn, makePrompt, makeOpts) {
  const c = await getCharOrNull(charName);
  if (!c) return;
  const next = !readCur(c);
  const cfg = makeCfg(next, c);
  if (!(await openConfirmModal({ confirmText: '确定', danger: false, ...cfg }))) return;
  cfg.beforeApply?.();
  await mutateChar(charName, (t) => applyFn(t, next), makePrompt(next), makeOpts(next));
}

export const editFirstNightStatus = (charName) => toggleCharBool(
  charName,
  (c) => String(c.私密资料?.已经历初夜 ?? c.私密资料?.是否经历初夜) === 'true',
  (nv) => ({ title: '修改初夜状态', message: `确定将【${charName}】的「已经历初夜」修改为「${nv ? '已经历' : '未经历'}」吗？`, confirmText: nv ? '设为已经历' : '设为未经历', danger: !nv }),
  (t, nv) => { if (!t.私密资料) t.私密资料 = DEFAULT_PRIV(); t.私密资料.已经历初夜 = nv; delete t.私密资料.是否经历初夜; },
  (nv) => `玩家将角色【${charName}】的「已经历初夜」修改为了“${nv ? '已经历' : '未经历'}”。`,
  () => ({ toastMsg: `已更新 ${charName} 初夜状态` })
);

export const toggleCharPrivateModule = (charName) => toggleCharBool(
  charName,
  isBondChar,
  (toBond) => ({
    title: toBond ? '移入牵绊分组' : '移回同伴分组',
    message: toBond ? `确定为【${charName}】开启私密档案并移入「牵绊」子页吗？` : `确定将【${charName}】移回「同伴」子页并移除私密与性爱档案吗？`,
    confirmText: toBond ? '移入牵绊' : '移回同伴',
    danger: !toBond,
    beforeApply: () => markUserBondEdit(),
  }),
  (t, toBond) => {
    if (!toBond) { t.归属 = '同伴'; delete t.私密资料; delete t.性爱状态; }
    else { t.归属 = '牵绊'; if (!t.性爱状态) t.性爱状态 = DEFAULT_SEX(); if (!t.私密资料) t.私密资料 = DEFAULT_PRIV(); }
  },
  (toBond) => (toBond ? `玩家已将角色【${charName}】划入「牵绊」分组。` : `玩家已将角色【${charName}】划回「同伴」分组。`),
  (toBond) => ({
    toastMsg: toBond ? `已将 ${charName} 移入牵绊` : `已将 ${charName} 移回同伴`,
    beforeRerender: () => { state.charSubTabUserPicked = true; state.charSubTab = toBond ? 'bond' : 'companion'; state.currentActiveChar = charName; },
  })
);

export const toggleCharSexStatus = (charName) => toggleCharBool(
  charName,
  (c) => String(c.性爱状态?.是否正在性爱) === 'true',
  (nv) => ({ title: '切换性爱状态', message: `确定将【${charName}】的性爱状态切换为「${nv ? '性爱中' : '正常'}」吗？`, confirmText: nv ? '设为性爱中' : '设为正常' }),
  (t, nv) => { if (!t.性爱状态) t.性爱状态 = DEFAULT_SEX(); t.性爱状态.是否正在性爱 = nv; },
  (nv) => (nv ? `【系统指令】玩家已将【${charName}】判定为进入性爱状态。` : `【系统指令】玩家已将【${charName}】判定为脱离性爱状态。`),
  () => ({ toastMsg: `${charName} 性爱状态已更新` })
);

export async function editCharSecret(charName, _field) {
  const c = await getCharOrNull(charName);
  if (!c) return;
  const priv = c.私密资料 || DEFAULT_PRIV();
  const res = await openFormModal({
    title: '编辑私密档案',
    subtitle: injTip(charName),
    fields: [
      { name: '已经历初夜', label: '已经历初夜', type: 'toggle', value: String(priv.已经历初夜 ?? priv.是否经历初夜) === 'true', onLabel: '已经历', offLabel: '未经历' },
      { name: '性爱经验', label: '性爱经验', type: 'textarea', rows: 2, value: String(priv.性爱经验 || ''), placeholder: '没有可填“无”' },
      { name: '持久痕迹', label: '持久痕迹', type: 'textarea', rows: 2, value: String(priv.持久痕迹 || ''), placeholder: '没有可填“无”' },
    ],
  });
  if (res?.action !== 'submit') return;
  const nextFirst = Boolean(res.values.已经历初夜), nextExp = res.values.性爱经验.trim() || '无', nextMark = res.values.持久痕迹.trim() || '无';
  await mutateChar(
    charName,
    (target) => {
      if (!target.私密资料) target.私密资料 = DEFAULT_PRIV();
      Object.assign(target.私密资料, { 已经历初夜: nextFirst, 性爱经验: nextExp, 持久痕迹: nextMark });
      delete target.私密资料.是否经历初夜;
    },
    `玩家手动更新了【${charName}】的私密档案（初夜：${nextFirst ? '已经历' : '未经历'}，经验：${nextExp}，痕迹：${nextMark}）。`,
    { toastMsg: `${charName} 私密档案已更新` }
  );
}

export async function editLog(charName, index) {
  const c = await getCharOrNull(charName);
  const oldLog = c?.私密资料?.性爱日志?.[index];
  if (!oldLog) return;
  const res = await openFormModal({
    title: '编辑性爱日志',
    subtitle: `${charName} · 第 ${index + 1} 条 · ${injTip()}`,
    dangerAction: '删除日志',
    fields: [
      { name: '时间', label: '时间', type: 'text', required: true, value: String(oldLog.时间 || '') },
      { name: '内容', label: '内容', type: 'textarea', rows: 3, required: true, value: String(oldLog.内容 || '') },
      { name: '结果', label: '结果', type: 'textarea', rows: 2, value: String(oldLog.结果 || '') },
    ],
  });
  if (!res) return;
  if (res.action === 'danger') { await deleteLog(charName, index); return; }
  if (res.action !== 'submit') return;

  const nextLog = { 时间: res.values.时间.trim(), 内容: res.values.内容.trim(), 结果: res.values.结果.trim() };
  await mutateChar(
    charName,
    (target) => { const logs = target.私密资料?.性爱日志; if (!logs || !logs[index]) return false; logs[index] = nextLog; },
    `玩家修改了角色【${charName}】的第 ${index + 1} 条性爱日志（时间：${nextLog.时间}，内容：${nextLog.内容}，结果：${nextLog.结果}）。`,
    { toastMsg: '日志已修改' }
  );
}

export async function deleteLog(charName, index) {
  const c = await getCharOrNull(charName);
  if (!c?.私密资料?.性爱日志?.[index]) return;
  let removed = null;
  await runCharConfirm(
    charName,
    { title: '删除性爱日志', message: `确定要删除【${charName}】的这条性爱日志吗？`, confirmText: '删除', danger: true },
    (target) => { const logs = target.私密资料?.性爱日志; if (!logs || !logs[index]) return false; removed = logs.splice(index, 1)[0]; },
    () => (removed ? `玩家删除了角色【${charName}】的一条性爱日志（原时间：${removed.时间 || '未知'}，内容：${removed.内容 || ''}）。` : ''),
    { toastMsg: '日志已删除' }
  );
}
