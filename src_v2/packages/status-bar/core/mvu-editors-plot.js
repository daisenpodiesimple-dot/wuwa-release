/**
 * @file mvu-editors-plot.js
 * @description 状态栏剧情页「重要事件 / 剧情分歧 / 约定 / 触发器 / 伏笔」单窗整合与确认动作
 */

import { openConfirmModal, openFormModal } from '../ui/edit-modal.js';
import { state } from './state-settings.js';
import { applyMvuEdit, getEditData } from './mvu-editors.js';

const injTip = () => (state.isInjectionEnabled ? '提示词注入已开启：保存后将通知 AI' : '当前为静默调整，不会通知 AI');
const plotSub = (prefix = '') => (prefix ? `${prefix} · ${injTip()}` : injTip());

function mergeOptions(base, current) {
  const opts = [...base];
  const cur = String(current || '').trim();
  if (cur && !opts.includes(cur)) opts.unshift(cur);
  return opts;
}

function splitTailParts(body) {
  const parts = body.split('|').map((s) => s.trim()).filter(Boolean);
  return parts.length >= 2 ? [parts.slice(0, -1).join(' | '), parts[parts.length - 1]] : [body, ''];
}

function parsePlotEvent(raw) {
  const text = String(raw || '').trim();
  const status = text.match(/事件状态\[([^\]]+)\]/)?.[1]?.trim() || '进行中';
  const [summary, scope] = splitTailParts(text.replace(/^\s*事件状态\[[^\]]+\]\s*\|\s*/, '').trim());
  return { status, summary, scope };
}

function parsePlotDivergence(raw) {
  const text = String(raw || '').trim();
  const m = text.match(/^\s*发生于\[([^\]]+)\]\s*\|\s*([\s\S]*)$/);
  const [diff, impact] = splitTailParts((m ? m[2] : text).trim());
  return { where: m ? m[1].trim() : '', diff, impact };
}

function parseAppointment(raw, key = '') {
  const text = String(raw || '').trim();
  const status = text.match(/约定状态\[([^\]]+)\]/)?.[1]?.trim() || '待履行';
  const who = text.match(/对象[：:]\s*([^|]+)/)?.[1]?.trim() || key.split('_')[0] || '';
  const timeStr = text.match(/时间[：:]\s*([^|]+)/)?.[1]?.trim() || '';
  const detailMatch = text.match(/(?:内容与地点|内容|地点)[：:]\s*([\s\S]+)$/);
  const detail = detailMatch ? detailMatch[1].trim() : text.replace(/^\s*约定状态\[[^\]]+\]\s*\|\s*/, '').trim();
  return { status, who, timeStr, detail };
}

async function runConfirmed(title, message, confirmText, mutator, promptMsg, toastMsg) {
  if (!(await openConfirmModal({ title, message, confirmText, danger: true }))) return;
  await applyMvuEdit(mutator, promptMsg, toastMsg ? { toastMsg } : undefined);
}

async function saveDictEntry(domain, editKey, nextKey, val, label, toastPrefix) {
  await applyMvuEdit(
    (md) => {
      if (editKey && nextKey !== editKey) delete md.stat_data.剧情[domain][editKey];
      md.stat_data.剧情[domain][nextKey] = val;
    },
    `玩家${editKey ? '修改' : '新增'}了${label}【${nextKey}】：${val}`,
    { toastMsg: `${toastPrefix}${nextKey}` }
  );
}

async function deleteIndexed(domain, title, message, promptFn, toastMsg, index) {
  if (!Number.isInteger(index) || index < 0) return;
  let removed = null;
  await runConfirmed(
    title, message, '删除',
    (md) => {
      const arr = md.stat_data.剧情[domain];
      if (!arr?.[index]) return false;
      removed = arr.splice(index, 1)[0];
    },
    () => (removed ? promptFn(removed) : ''),
    toastMsg
  );
}

async function openPlotEventModal(editKey = '') {
  let parsed = { status: '进行中', summary: '', scope: '主角' };
  if (editKey) {
    const raw = (await getEditData()).剧情?.事件?.[editKey];
    if (raw === undefined) return;
    parsed = parsePlotEvent(raw);
  }
  const res = await openFormModal({
    title: editKey ? '编辑重要事件' : '新增重要事件',
    subtitle: plotSub(editKey),
    submitText: editKey ? '保存' : '添加',
    dangerAction: editKey ? '删除事件' : null,
    fields: [
      { name: 'title', label: '事件名称', type: 'text', required: true, value: editKey, placeholder: '稳定唯一，勿含斜杠' },
      { name: 'summary', label: '核心经过与因果', type: 'textarea', rows: 3, value: parsed.summary, placeholder: '简述核心经过与因果结果（限40字内）' },
      { name: 'scope', label: '知情范围', type: 'text', value: parsed.scope, placeholder: '如：主角、今汐' },
      { name: 'status', label: '状态', type: 'select', options: mergeOptions(['进行中', '已完结'], parsed.status), value: parsed.status },
    ],
  });
  if (!res) return;
  if (res.action === 'danger' && editKey) { await deletePlotEvent(editKey); return; }
  if (res.action !== 'submit') return;

  const key = res.values.title.trim();
  const val = `事件状态[${res.values.status || '进行中'}] | ${res.values.summary.trim() || '待补充'} | ${res.values.scope.trim() || '主角'}`;
  await saveDictEntry('事件', editKey, key, val, '重要事件', editKey ? '已更新事件：' : '已添加事件：');
}

export const addPlotEvent = () => openPlotEventModal();
export const editPlotEvent = (key) => (key ? openPlotEventModal(key) : undefined);

export async function togglePlotEventStatus(key) {
  const raw = String((await getEditData()).剧情?.事件?.[key] || '');
  if (!raw) return;
  const next = /事件状态\[已完结\]/.test(raw) ? '进行中' : '已完结';
  const nextVal = /事件状态\[[^\]]+\]/.test(raw) ? raw.replace(/事件状态\[[^\]]+\]/, `事件状态[${next}]`) : `事件状态[${next}] | ${raw}`;
  await applyMvuEdit((md) => { md.stat_data.剧情.事件[key] = nextVal; }, `玩家将重要事件【${key}】的状态修改为「${next}」。`, { toastMsg: `事件已标记为：${next}` });
}

export const deletePlotEvent = (key) => (
  key ? runConfirmed('删除重要事件', `确定删除重要事件【${key}】吗？`, '删除', (md) => { delete md.stat_data.剧情.事件[key]; }, `玩家删除了重要事件【${key}】。`, `已删除事件：${key}`) : undefined
);

export const deleteAllPlotEvents = () =>
  runConfirmed('清空重要事件', '确定要清空所有重要事件记录吗？此操作不可恢复。', '全部清空', (md) => { md.stat_data.剧情.事件 = {}; }, '玩家清空了所有重要事件记录。', '已清空所有重要事件');

async function openPlotDivergenceModal(editKey = '') {
  let parsed = { where: '', diff: '', impact: '' };
  if (editKey) {
    const raw = (await getEditData()).剧情?.分歧?.[editKey];
    if (raw === undefined) return;
    parsed = parsePlotDivergence(raw);
  }
  const res = await openFormModal({
    title: editKey ? '编辑剧情分歧' : '新增剧情分歧',
    subtitle: plotSub(editKey),
    submitText: editKey ? '保存' : '添加',
    dangerAction: editKey ? '删除分歧' : null,
    fields: [
      { name: 'title', label: '分歧名称', type: 'text', required: true, value: editKey, placeholder: '稳定唯一，勿含斜杠' },
      { name: 'where', label: '发生于', type: 'text', value: parsed.where, placeholder: '如：v1.0 P1' },
      { name: 'diff', label: '与原作不同之处', type: 'textarea', rows: 2, value: parsed.diff, placeholder: '描述发生偏离的事实' },
      { name: 'impact', label: '对后续剧情的影响', type: 'textarea', rows: 2, value: parsed.impact, placeholder: '对角色态度或走向的影响' },
    ],
  });
  if (!res) return;
  if (res.action === 'danger' && editKey) { await deletePlotDivergence(editKey); return; }
  if (res.action !== 'submit') return;

  const key = res.values.title.trim();
  const val = `发生于[${res.values.where.trim() || '当前章节'}] | ${res.values.diff.trim() || '待补充'} | ${res.values.impact.trim() || '待观察'}`;
  await saveDictEntry('分歧', editKey, key, val, '剧情分歧', editKey ? '已更新分歧：' : '已添加分歧：');
}

export const addPlotDivergence = () => openPlotDivergenceModal();
export const editPlotDivergence = (key) => (key ? openPlotDivergenceModal(key) : undefined);

export const deletePlotDivergence = (key) => (
  key ? runConfirmed('删除剧情分歧', `确定删除剧情分歧【${key}】吗？`, '删除', (md) => { delete md.stat_data.剧情.分歧[key]; }, `玩家删除了剧情分歧【${key}】。`, `已删除分歧：${key}`) : undefined
);

export const deleteAllPlotDivergences = () =>
  runConfirmed('清空剧情分歧', '确定要清空所有剧情分歧记录吗？此操作不可恢复。', '全部清空', (md) => { md.stat_data.剧情.分歧 = {}; }, '玩家清空了所有剧情分歧记录。', '已清空所有剧情分歧');

async function openAppointmentModal(editKey = '') {
  const d = await getEditData();
  let parsed = { status: '待履行', who: '', timeStr: d.世界?.当前时间 || '', detail: '' };
  if (editKey) {
    const raw = d.剧情?.约定?.[editKey];
    if (raw === undefined) return;
    parsed = parseAppointment(raw, editKey);
  }
  const res = await openFormModal({
    title: editKey ? '编辑约定' : '新增约定',
    subtitle: plotSub(editKey),
    submitText: editKey ? '保存' : '添加',
    dangerAction: editKey ? '删除约定' : null,
    fields: [
      { name: 'who', label: '约定对象', type: 'text', required: true, value: parsed.who, placeholder: '标准角色名' },
      { name: 'title', label: '约定标题', type: 'text', required: Boolean(editKey), value: editKey, placeholder: '如：边庭晚宴（留空将自动命名）' },
      { name: 'timeStr', label: '时间', type: 'text', value: parsed.timeStr, placeholder: '如：新历624年 10月14日 周一 20:00' },
      { name: 'detail', label: '内容与地点', type: 'textarea', rows: 2, value: parsed.detail, placeholder: '约定内容与碰面地点' },
      { name: 'status', label: '状态', type: 'select', options: mergeOptions(['待履行', '已履行', '已失约'], parsed.status), value: parsed.status },
    ],
  });
  if (!res) return;
  if (res.action === 'danger' && editKey) { await deleteAppointment(editKey); return; }
  if (res.action !== 'submit') return;

  const who = res.values.who.trim();
  const title = res.values.title.trim() || `${who}_约定`;
  const val = `约定状态[${res.values.status || '待履行'}] | 对象:${who} | 时间:${res.values.timeStr.trim()} | 内容与地点:${res.values.detail.trim()}`;
  await saveDictEntry('约定', editKey, title, val, '约定', editKey ? '已更新约定：' : '已添加约定：');
}

export const addAppointment = () => openAppointmentModal();
export const editAppointment = (key) => (key ? openAppointmentModal(key) : undefined);

export async function toggleAppointmentStatus(key) {
  const raw = String((await getEditData()).剧情?.约定?.[key] || '');
  if (!raw) return;
  const cycle = ['待履行', '已履行', '已失约'];
  const curMatch = raw.match(/约定状态\[([^\]]+)\]/);
  const cur = curMatch ? curMatch[1] : '待履行';
  const next = cycle[(cycle.indexOf(cur) + 1) % cycle.length];
  const updated = curMatch ? raw.replace(/约定状态\[[^\]]+\]/, `约定状态[${next}]`) : `约定状态[${next}] | ${raw}`;
  await applyMvuEdit((md) => { md.stat_data.剧情.约定[key] = updated; }, `玩家将约定【${key}】的状态修改为了“${next}”。`, { toastType: 'info', toastMsg: `约定「${key}」已标为：${next}` });
}

export const deleteAppointment = (key) => (
  key ? runConfirmed('删除约定', `确定删除约定【${key}】吗？`, '删除', (md) => { delete md.stat_data.剧情.约定[key]; }, `玩家删除了约定【${key}】。`, `已删除约定：${key}`) : undefined
);

export const deleteAllAppointments = () =>
  runConfirmed('清空约定', '确定清空所有约定吗？此操作不可恢复。', '全部清空', (md) => { md.stat_data.剧情.约定 = {}; }, '玩家清空了所有约定。', '已清空所有约定');

async function openTriggerModal(editIndex = -1) {
  let cur = { 事件类别: '明线', 事件简述: '', 状态: '待触发', 事件计时: '' };
  if (editIndex >= 0) {
    const trigs = (await getEditData())?.剧情?.剧情触发器;
    if (!trigs || !trigs[editIndex]) return;
    cur = trigs[editIndex];
  }
  const curStatus = String(cur.状态 || '待触发').trim() || '待触发';
  const res = await openFormModal({
    title: editIndex >= 0 ? '编辑剧情触发器' : '新增剧情触发器',
    subtitle: plotSub(editIndex >= 0 ? `第 ${editIndex + 1} 条` : ''),
    submitText: editIndex >= 0 ? '保存' : '添加',
    dangerAction: editIndex >= 0 ? '删除触发器' : null,
    fields: [
      { name: '事件类别', label: '事件类别', type: 'select', options: ['明线', '暗线'], value: cur.事件类别 === '暗线' ? '暗线' : '明线' },
      { name: '事件简述', label: '事件简述', type: 'textarea', rows: 2, required: true, value: String(cur.事件简述 || ''), placeholder: '填写触发事件简述' },
      { name: '状态', label: '状态', type: 'select', options: mergeOptions(['待触发', '即将触发', '进行中', '已挂起'], curStatus), value: curStatus },
      { name: '事件计时', label: '事件计时', type: 'text', value: String(cur.事件计时 || ''), placeholder: '如：剩30分钟 / 2月9日18点（可选）' },
    ],
  });
  if (!res) return;
  if (res.action === 'danger' && editIndex >= 0) { await deleteTrigger(editIndex); return; }
  if (res.action !== 'submit') return;

  const entry = {
    事件类别: res.values.事件类别 === '暗线' ? '暗线' : '明线',
    事件简述: res.values.事件简述.trim(),
    状态: String(res.values.状态 || '待触发').trim(),
    事件计时: res.values.事件计时.trim(),
  };
  await applyMvuEdit(
    (md) => {
      if (!Array.isArray(md.stat_data.剧情.剧情触发器)) md.stat_data.剧情.剧情触发器 = [];
      if (editIndex >= 0) {
        if (!md.stat_data.剧情.剧情触发器[editIndex]) return false;
        md.stat_data.剧情.剧情触发器[editIndex] = entry;
      } else md.stat_data.剧情.剧情触发器.push(entry);
    },
    editIndex >= 0
      ? `玩家修改了第 ${editIndex + 1} 条剧情触发器：[${entry.事件类别}] ${entry.事件简述}（状态：${entry.状态}${entry.事件计时 ? '，计时：' + entry.事件计时 : ''}）。`
      : `玩家添加了新触发器：[${entry.事件类别}] ${entry.事件简述}。`,
    { toastMsg: editIndex >= 0 ? '已更新剧情触发器' : '已添加剧情触发器' }
  );
}

export const addTrigger = () => openTriggerModal(-1);
export const editTrigger = (index) => (Number.isInteger(index) && index >= 0 ? openTriggerModal(index) : undefined);
export const deleteTrigger = (index) => deleteIndexed('剧情触发器', '删除剧情触发器', '确定删除这条剧情触发器吗？', (r) => `玩家删除了剧情触发器：[${r.事件类别 || ''}] ${r.事件简述 || ''}。`, '已删除剧情触发器', index);
export const deleteAllTriggers = () =>
  runConfirmed('清空剧情触发器', '确定要清空所有剧情触发器吗？此操作不可恢复。', '全部清空', (md) => { md.stat_data.剧情.剧情触发器 = []; }, '玩家清空了所有剧情触发器。', '已清空所有剧情触发器');

async function openForeshadowModal(editIndex = -1) {
  let cur = { 伏笔内容: '', 指向的预期结果: '' };
  if (editIndex >= 0) {
    const fores = (await getEditData())?.剧情?.伏笔;
    if (!fores || !fores[editIndex]) return;
    cur = fores[editIndex];
  }
  const res = await openFormModal({
    title: editIndex >= 0 ? '编辑暗线伏笔' : '新增暗线伏笔',
    subtitle: plotSub(editIndex >= 0 ? `第 ${editIndex + 1} 条` : ''),
    submitText: editIndex >= 0 ? '保存' : '添加',
    dangerAction: editIndex >= 0 ? '删除伏笔' : null,
    fields: [
      { name: '伏笔内容', label: '伏笔内容', type: 'textarea', rows: 3, required: true, value: String(cur.伏笔内容 || ''), placeholder: '填写埋下的悬念或待回收线索' },
      { name: '指向的预期结果', label: '指向的预期结果', type: 'textarea', rows: 2, required: true, value: String(cur.指向的预期结果 || ''), placeholder: '填写预期导向结果' },
    ],
  });
  if (!res) return;
  if (res.action === 'danger' && editIndex >= 0) { await deleteForeshadow(editIndex); return; }
  if (res.action !== 'submit') return;

  const entry = { 伏笔内容: res.values.伏笔内容.trim(), 指向的预期结果: res.values.指向的预期结果.trim() };
  await applyMvuEdit(
    (md) => {
      if (!Array.isArray(md.stat_data.剧情.伏笔)) md.stat_data.剧情.伏笔 = [];
      if (editIndex >= 0) {
        if (!md.stat_data.剧情.伏笔[editIndex]) return false;
        md.stat_data.剧情.伏笔[editIndex] = entry;
      } else md.stat_data.剧情.伏笔.push(entry);
    },
    editIndex >= 0
      ? `玩家修改了第 ${editIndex + 1} 条暗线伏笔：${entry.伏笔内容}（预期导向：${entry.指向的预期结果}）。`
      : `玩家新增了暗线伏笔：${entry.伏笔内容}（预期导向：${entry.指向的预期结果}）。`,
    { toastMsg: editIndex >= 0 ? '已更新暗线伏笔' : '已添加暗线伏笔' }
  );
}

export const addForeshadow = () => openForeshadowModal(-1);
export const editForeshadow = (index) => (Number.isInteger(index) && index >= 0 ? openForeshadowModal(index) : undefined);
export const deleteForeshadow = (index) => deleteIndexed('伏笔', '删除暗线伏笔', '确定删除这条暗线伏笔吗？', (r) => `玩家删除了暗线伏笔：${r.伏笔内容 || ''}。`, '已删除暗线伏笔', index);
export const deleteAllForeshadows = () =>
  runConfirmed('清空暗线伏笔', '确定要清空所有暗线伏笔吗？此操作不可恢复。', '全部清空', (md) => { md.stat_data.剧情.伏笔 = []; }, '玩家清空了所有暗线伏笔。', '已清空所有暗线伏笔');
