/**
 * @file mvu-editors-plot.js
 * @description 状态栏剧情页「重要事件」与「剧情分歧」字典增删改查动作
 */

import { getInjSuffix, injectChangePrompt, triggerRerender, toast } from './state-settings.js';
import { getEditData, saveMvuAndRender } from './mvu-editors.js';

export async function addPlotEvent() {
  const title = prompt(`请输入重要事件名称（稳定唯一，勿含斜杠）：${getInjSuffix()}`);
  if (!title || !title.trim()) return;
  const summary = prompt('核心经过与因果结果（限40字内）：', '');
  if (summary === null) return;
  const scope = prompt('知情范围（如：主角、今汐）：', '主角');
  if (scope === null) return;
  const key = title.trim();
  const val = `事件状态[进行中] | ${summary.trim() || '待补充'} | ${scope.trim() || '主角'}`;
  const mvuData = await saveMvuAndRender((md) => {
    md.stat_data.剧情.事件[key] = val;
  });
  injectChangePrompt(`玩家新增了重要事件【${key}】：${val}`);
  toast.success(`已添加事件：${key}`);
  triggerRerender(mvuData.stat_data);
}

export async function togglePlotEventStatus(key) {
  const d = await getEditData();
  const raw = String(d.剧情?.事件?.[key] || '');
  if (!raw) return;
  const isDone = /事件状态\[已完结\]/.test(raw);
  const next = isDone ? '进行中' : '已完结';
  const nextVal = /事件状态\[[^\]]+\]/.test(raw)
    ? raw.replace(/事件状态\[[^\]]+\]/, `事件状态[${next}]`)
    : `事件状态[${next}] | ${raw}`;
  const mvuData = await saveMvuAndRender((md) => {
    md.stat_data.剧情.事件[key] = nextVal;
  });
  injectChangePrompt(`玩家将重要事件【${key}】的状态修改为「${next}」。`);
  toast.success(`事件已标记为：${next}`);
  triggerRerender(mvuData.stat_data);
}

export async function editPlotEvent(key) {
  const d = await getEditData();
  const cur = String(d.剧情?.事件?.[key] || '');
  const next = prompt(`修改事件【${key}】内容：${getInjSuffix()}`, cur);
  if (next === null || !next.trim()) return;
  const mvuData = await saveMvuAndRender((md) => {
    md.stat_data.剧情.事件[key] = next.trim();
  });
  injectChangePrompt(`玩家修改了重要事件【${key}】：${next.trim()}`);
  triggerRerender(mvuData.stat_data);
}

export async function deletePlotEvent(key) {
  if (!confirm(`确定删除重要事件【${key}】吗？`)) return;
  const mvuData = await saveMvuAndRender((md) => {
    delete md.stat_data.剧情.事件[key];
  });
  injectChangePrompt(`玩家删除了重要事件【${key}】。`);
  triggerRerender(mvuData.stat_data);
}

export async function deleteAllPlotEvents() {
  if (!confirm('确定要一键清空所有重要事件吗？')) return;
  const mvuData = await saveMvuAndRender((md) => {
    md.stat_data.剧情.事件 = {};
  });
  injectChangePrompt('玩家清空了所有重要事件记录。');
  toast.success('已清空所有重要事件');
  triggerRerender(mvuData.stat_data);
}

export async function addPlotDivergence() {
  const title = prompt(`请输入剧情分歧名称（稳定唯一，勿含斜杠）：${getInjSuffix()}`);
  if (!title || !title.trim()) return;
  const where = prompt('发生于（如：v1.0 P1）：', '');
  if (where === null) return;
  const diff = prompt('与原作不同之处：', '');
  if (diff === null) return;
  const impact = prompt('对后续剧情的影响：', '');
  if (impact === null) return;
  const key = title.trim();
  const val = `发生于[${where.trim() || '当前章节'}] | ${diff.trim() || '待补充'} | ${impact.trim() || '待观察'}`;
  const mvuData = await saveMvuAndRender((md) => {
    md.stat_data.剧情.分歧[key] = val;
  });
  injectChangePrompt(`玩家新增了剧情分歧【${key}】：${val}`);
  toast.success(`已添加分歧：${key}`);
  triggerRerender(mvuData.stat_data);
}

export async function editPlotDivergence(key) {
  const d = await getEditData();
  const cur = String(d.剧情?.分歧?.[key] || '');
  const next = prompt(`修改剧情分歧【${key}】内容：${getInjSuffix()}`, cur);
  if (next === null || !next.trim()) return;
  const mvuData = await saveMvuAndRender((md) => {
    md.stat_data.剧情.分歧[key] = next.trim();
  });
  injectChangePrompt(`玩家修改了剧情分歧【${key}】：${next.trim()}`);
  triggerRerender(mvuData.stat_data);
}

export async function deletePlotDivergence(key) {
  if (!confirm(`确定删除剧情分歧【${key}】吗？`)) return;
  const mvuData = await saveMvuAndRender((md) => {
    delete md.stat_data.剧情.分歧[key];
  });
  injectChangePrompt(`玩家删除了剧情分歧【${key}】。`);
  triggerRerender(mvuData.stat_data);
}

export async function deleteAllPlotDivergences() {
  if (!confirm('确定要一键清空所有剧情分歧吗？')) return;
  const mvuData = await saveMvuAndRender((md) => {
    md.stat_data.剧情.分歧 = {};
  });
  injectChangePrompt('玩家清空了所有剧情分歧记录。');
  toast.success('已清空所有剧情分歧');
  triggerRerender(mvuData.stat_data);
}
