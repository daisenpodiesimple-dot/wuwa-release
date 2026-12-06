/**
 * @file mvu-editors.js
 * @description MVU V2 数据读写、剧情派生同步，以及世界/玩家/共鸣能力/物品栏/剧情/约定/触发器/伏笔编辑动作
 */

import {
  applyHostStoryLogic,
  CHAT_PROTAGONIST_PROFILE_KEY,
  markUserIdentityEdit,
  markUserNpcRoverEdit,
} from '../../../shared/contracts/mvu-keys.js';
import { getInjSuffix, injectChangePrompt, triggerRerender, toast } from './state-settings.js';

export function getData() {
  try { return typeof getAllVariables === 'function' ? getAllVariables().stat_data || {} : {}; } catch { return {}; }
}

export async function getEditData() {
  try { return (await Mvu.getMvuData({ type: 'message', message_id: -1 }))?.stat_data || {}; } catch { return getData(); }
}

function ensureStatDomains(sd) {
  if (!sd.世界 || typeof sd.世界 !== 'object') sd.世界 = {};
  if (!sd.玩家 || typeof sd.玩家 !== 'object') sd.玩家 = {};
  if (!sd.角色 || typeof sd.角色 !== 'object') sd.角色 = {};
  if (!sd.剧情 || typeof sd.剧情 !== 'object') sd.剧情 = {};
  if (!sd.剧情.主线进度 || typeof sd.剧情.主线进度 !== 'object') sd.剧情.主线进度 = {};
  if (!sd.剧情.事件 || typeof sd.剧情.事件 !== 'object') sd.剧情.事件 = {};
  if (!sd.剧情.分歧 || typeof sd.剧情.分歧 !== 'object') sd.剧情.分歧 = {};
  if (!sd.剧情.约定 || typeof sd.剧情.约定 !== 'object') sd.剧情.约定 = {};
}

export function tryApplyStoryLogic(statData) {
  let nextData = statData;
  let handled = false;
  try {
    if (typeof calculateStoryLogic === 'function') { nextData = calculateStoryLogic(nextData); handled = true; }
  } catch (e) { console.warn('[StatusBar] Story Logic Sync Failed:', e); handled = true; }
  if (!handled) {
    try {
      if (typeof top !== 'undefined' && top && typeof top.calculateStoryLogic === 'function') {
        nextData = top.calculateStoryLogic(nextData); handled = true;
      }
    } catch { /* fallthrough */ }
  }
  if (!handled) nextData = applyHostStoryLogic(nextData);
  try {
    Object.values(nextData?.角色 || {}).forEach((c) => {
      const rel = c?.对主角关系;
      if (!rel || typeof rel !== 'object') return;
      ['好感度', '信任度', '亲密度'].forEach((axis) => {
        if (rel[axis] !== undefined && rel[axis] !== null && rel[axis] !== '') {
          const n = Number(rel[axis]);
          if (!isNaN(n)) rel[axis] = Math.max(0, Math.min(100, n));
        }
      });
    });
  } catch { /* ignore */ }
  return nextData;
}

export async function saveMvuAndRender(mutator) {
  const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
  if (!mvuData.stat_data) mvuData.stat_data = {};
  ensureStatDomains(mvuData.stat_data);
  const shouldSave = mutator(mvuData);
  if (shouldSave === false) return mvuData;
  mvuData.stat_data = tryApplyStoryLogic(mvuData.stat_data);
  await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
  return mvuData;
}

export async function manageItem(name) {
  const d = await getEditData();
  const bag = d.玩家?.物品栏 || {};
  const item = bag[name];
  if (!item) return;
  const act = prompt(
    `【${name}】\n类型: ${item.类型 || '杂物'}\n数量: ${item.数量}\n描述: ${item.描述 || '无描述'}\n\n请输入数字：\n1. 修改数量/描述\n2. 删除此物品${getInjSuffix()}`,
    ''
  );
  if (act === '1') {
    const newCount = prompt(`修改【${name}】的数量:`, item.数量); if (newCount === null) return;
    const newDesc = prompt(`修改【${name}】的描述:`, item.描述); if (newDesc === null) return;
    try {
      const mvuData = await saveMvuAndRender((md) => {
        md.stat_data.玩家.物品栏[name].数量 = Number(newCount);
        md.stat_data.玩家.物品栏[name].描述 = newDesc;
      });
      injectChangePrompt(`玩家手动修改了物品栏中【${name}】的信息。当前数量为：${newCount}，描述更新为：“${newDesc}”。`);
      triggerRerender(mvuData.stat_data);
    } catch (e) { console.error(e); }
  } else if (act === '2') {
    if (!confirm(`确定要彻底删除物品【${name}】吗？`)) return;
    try {
      const mvuData = await saveMvuAndRender((md) => { delete md.stat_data.玩家.物品栏[name]; });
      injectChangePrompt(`玩家手动从物品栏中删除了物品【${name}】。主角失去了该物品。`);
      toast.success(`已删除物品：${name}`);
      triggerRerender(mvuData.stat_data);
    } catch (e) { console.error(e); }
  }
}

export async function addItem() {
  const newName = prompt(`请输入要添加的新物品名称：${getInjSuffix()}`); if (!newName) return;
  const newType = prompt('请输入物品类型 (如: 重要道具, 消耗品, 声骸, 武器, 杂物):', '杂物'); if (newType === null) return;
  const newCount = prompt('请输入物品数量:', '1'); if (newCount === null) return;
  const newDesc = prompt('请输入物品描述:'); if (newDesc === null) return;
  try {
    const mvuData = await saveMvuAndRender((md) => {
      if (!md.stat_data.玩家.物品栏) md.stat_data.玩家.物品栏 = {};
      md.stat_data.玩家.物品栏[newName] = { 数量: Number(newCount), 描述: newDesc, 类型: newType };
    });
    injectChangePrompt(`玩家向主角物品栏中添加了新物品：【${newName}】(数量:${newCount}, 类型:${newType}, 描述:${newDesc})。`);
    toast.success(`已添加物品：${newName}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function addAbility() {
  const name = prompt(`请输入共鸣能力名称：${getInjSuffix()}`); if (!name) return;
  const desc = prompt('请输入能力格式（属性[名] | [标签] | 效果 | 掌握状态）:', '衍射 | 攻击 | 释放光刃 | 熟练');
  if (desc === null) return;
  try {
    const mvuData = await saveMvuAndRender((md) => {
      if (!md.stat_data.玩家.共鸣能力) md.stat_data.玩家.共鸣能力 = {};
      md.stat_data.玩家.共鸣能力[name.trim()] = desc.trim();
    });
    injectChangePrompt(`玩家为主角添加了共鸣能力【${name.trim()}】：${desc.trim()}。`);
    toast.success(`已添加能力：${name.trim()}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function manageAbility(name) {
  const d = await getEditData();
  const cur = d.玩家?.共鸣能力?.[name];
  if (cur === undefined) return;
  const act = prompt(`【${name}】\n${cur}\n\n1. 修改描述\n2. 删除此能力${getInjSuffix()}`, '');
  if (act === '1') {
    const next = prompt(`修改【${name}】：`, cur); if (next === null) return;
    const mvuData = await saveMvuAndRender((md) => { md.stat_data.玩家.共鸣能力[name] = next.trim(); });
    injectChangePrompt(`玩家修改了主角共鸣能力【${name}】为：“${next.trim()}”。`);
    triggerRerender(mvuData.stat_data);
  } else if (act === '2') {
    if (!confirm(`确定删除能力【${name}】？`)) return;
    const mvuData = await saveMvuAndRender((md) => { delete md.stat_data.玩家.共鸣能力[name]; });
    injectChangePrompt(`玩家删除了主角的共鸣能力【${name}】。`);
    toast.success(`已删除能力：${name}`);
    triggerRerender(mvuData.stat_data);
  }
}

export async function editStoryVar(key, label) {
  const d = await getEditData();
  const isProg = ['已完成事件', '已完成节点', '当前事件', '当前节点', '下一节点'].includes(key);
  const currentVal = isProg ? d.剧情?.主线进度?.[key] || '' : d.剧情?.[key] || '';
  const newVal = prompt(`修改${label}：${getInjSuffix()}`, currentVal);
  if (newVal === null) return;
  try {
    const mvuData = await saveMvuAndRender((md) => {
      if (isProg) md.stat_data.剧情.主线进度[key] = newVal;
      else md.stat_data.剧情[key] = newVal;
    });
    injectChangePrompt(`玩家将${label}手动修改为了“${newVal}”。`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

async function editWorldField(field, label, hint, fallback = '') {
  try {
    const d = await getEditData();
    const cur = d.世界?.[field] || fallback;
    let v = prompt(`修改${label}${hint ? `（${hint}）` : ''}：${getInjSuffix()}`, cur);
    if (v === null) return; v = v.trim(); if (!v) return;
    const mvuData = await saveMvuAndRender((md) => { md.stat_data.世界[field] = v; });
    injectChangePrompt(`玩家将${label}修改为了“${v}”。`);
    toast.success(`已更新${label.replace(/^当前/, '')}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export const editLocation = () => editWorldField('所在地点', '当前地点', '', '未知区域');
export const editTime = () => editWorldField('当前时间', '当前时间', '新历N年 M月D日 周X HH:MM');
export const editWeather = () => editWorldField('天气', '当前天气', '如：晴朗、微雨、阴沉', '晴朗');
export const editEnvState = () => editWorldField('环境状态', '环境状态', '如：平静、悲鸣异象', '平静');

export async function editGoal() {
  const d = await getEditData();
  const currentVal = d.剧情?.当前长期目标 || '';
  const newVal = prompt(`请输入新的长期目标：${getInjSuffix()}`, currentVal);
  if (newVal === null) return;
  try {
    const mvuData = await saveMvuAndRender((md) => { md.stat_data.剧情.当前长期目标 = newVal; });
    injectChangePrompt(`玩家将当前的长期目标修改为了“${newVal}”。请围绕这一新目标展开叙事。`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editUserField(field) {
  const d = await getEditData();
  const currentVal = (d.玩家 || {})[field] || '';
  const newVal = prompt(`修改主角的【${field}】：${getInjSuffix()}`, currentVal);
  if (newVal === null) return;
  try {
    const mvuData = await saveMvuAndRender((md) => {
      md.stat_data.玩家[field] = newVal;
      if (field === '身份与额外设定') markUserIdentityEdit();
    });
    injectChangePrompt(`玩家将主角的【${field}】修改为了“${newVal}”。`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editUserGender() {
  const d = await getEditData();
  const cur = d.玩家?.性别 || '男';
  const input = prompt(`修改主角性别（请输入 男 / 女 / 未知）：${getInjSuffix()}`, cur);
  if (input === null) return;
  const newGender = input.trim();
  if (!['男', '女', '未知'].includes(newGender)) {
    toast.warning('请输入 男、女 或 未知');
    return;
  }
  if (newGender === cur) return;
  try {
    const mvuData = await saveMvuAndRender((md) => { md.stat_data.玩家.性别 = newGender; });
    injectChangePrompt(`玩家将主角的【性别】修改为了“${newGender}”。`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editUserRover() {
  const d = await getEditData();
  const newVal = String(d.玩家?.是否是漂泊者) !== 'true';
  if (!confirm(`是否将【是否为漂泊者】修改为：${newVal ? '是' : '否'}？${getInjSuffix()}`)) return;
  try {
    const mvuData = await saveMvuAndRender((md) => { md.stat_data.玩家.是否是漂泊者 = newVal; });
    try {
      const gv = typeof getVariables === 'function' ? getVariables : window.parent?.TavernHelper?.getVariables;
      const rv = typeof replaceVariables === 'function' ? replaceVariables : window.parent?.TavernHelper?.replaceVariables;
      if (gv && rv) {
        const cv = (await gv({ type: 'chat' })) || {};
        const oldP = cv[CHAT_PROTAGONIST_PROFILE_KEY] || {};
        const nextMode = newVal
          ? (oldP.模式 === '自定义漂泊者' ? '自定义漂泊者' : '原著漂泊者')
          : (oldP.模式 === '共鸣者' ? '共鸣者' : '完全自定义');
        cv[CHAT_PROTAGONIST_PROFILE_KEY] = { ...oldP, 模式: nextMode };
        await rv(cv, { type: 'chat' });
      }
    } catch (syncErr) {
      console.warn('[状态栏] 同步主角档案模式失败', syncErr);
    }
    injectChangePrompt(`玩家将主角【是否为漂泊者】的身份设定修改为了“${newVal ? '是' : '否'}”。`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function toggleUserSexStatus() {
  const d = await getEditData();
  const newVal = String(d.玩家?.性爱状态?.是否正在性爱) !== 'true';
  if (!confirm(`是否切换为：${newVal ? '🔞 性爱中' : '✅ 正常'}？${getInjSuffix()}`)) return;
  try {
    const mvuData = await saveMvuAndRender((md) => {
      if (!md.stat_data.玩家.性爱状态) md.stat_data.玩家.性爱状态 = { 是否正在性爱: false, 高潮进度: 0, 高潮计数: 0, _高潮次数上限: 5 };
      md.stat_data.玩家.性爱状态.是否正在性爱 = newVal;
    });
    injectChangePrompt(newVal ? '【系统指令】玩家已将主角判定为【进入性爱状态】。' : '【系统指令】玩家已将主角判定为【脱离性爱状态】。');
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editNPCRover() {
  const d = await getEditData();
  const npc = d.世界?.NPC漂泊者 || {};
  const exists = String(npc.是否存在) === 'true';
  const gender = npc.性别 || '女';
  let newExists = exists;
  let newGender = gender;
  if (!exists) {
    if (confirm(`NPC漂泊者当前为【无】。是否要将其修改为【有】？${getInjSuffix()}`)) {
      newExists = true;
      newGender = confirm('请选择性别：\n点击[确定]设为【女】\n点击[取消]设为【男】') ? '女' : '男';
    } else return;
  } else {
    const act = prompt(`当前为【有】(性别: ${gender})。\n1. 修改性别\n2. 设为不存在${getInjSuffix()}`);
    if (act === '1') { newGender = gender === '男' ? '女' : '男'; }
    else if (act === '2') { newExists = false; } else return;
  }
  try {
    const mvuData = await saveMvuAndRender((md) => {
      if (!md.stat_data.世界.NPC漂泊者) md.stat_data.世界.NPC漂泊者 = {};
      md.stat_data.世界.NPC漂泊者.是否存在 = newExists;
      if (newExists) md.stat_data.世界.NPC漂泊者.性别 = newGender;
      markUserNpcRoverEdit();
    });
    injectChangePrompt(`玩家修改了【NPC漂泊者】的设定：${newExists ? '存在 (' + newGender + ')' : '不存在'}。`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function addAppointment() {
  const d = await getEditData();
  const who = prompt(`约定对象（标准角色名）：${getInjSuffix()}`); if (!who) return;
  const title = prompt('约定简名（如 边庭晚宴）:', `${who.trim()}_约定`); if (!title) return;
  const timeStr = prompt('约定时间（如 新历624年 10月14日 周一 20:00）:', d.世界?.当前时间 || ''); if (timeStr === null) return;
  const detail = prompt('约定内容与地点:', ''); if (detail === null) return;
  const val = `约定状态[待履行] | 对象:${who.trim()} | 时间:${timeStr.trim()} | 内容与地点:${detail.trim()}`;
  const mvuData = await saveMvuAndRender((md) => {
    md.stat_data.剧情.约定[title.trim()] = val;
  });
  injectChangePrompt(`玩家新增了约定【${title.trim()}】：${val}`);
  toast.success(`已添加约定：${title.trim()}`);
  triggerRerender(mvuData.stat_data);
}

export async function toggleAppointmentStatus(key) {
  const d = await getEditData();
  const raw = String(d.剧情?.约定?.[key] || '');
  if (!raw) return;
  const cycle = ['待履行', '已履行', '已失约'];
  const curMatch = raw.match(/约定状态\[([^\]]+)\]/);
  const cur = curMatch ? curMatch[1] : '待履行';
  const next = cycle[(cycle.indexOf(cur) + 1) % cycle.length];
  const updated = curMatch ? raw.replace(/约定状态\[[^\]]+\]/, `约定状态[${next}]`) : `约定状态[${next}] | ${raw}`;
  const mvuData = await saveMvuAndRender((md) => { md.stat_data.剧情.约定[key] = updated; });
  injectChangePrompt(`玩家将约定【${key}】的状态修改为了“${next}”。`);
  toast.info(`约定「${key}」已标为：${next}`);
  triggerRerender(mvuData.stat_data);
}

export async function editAppointment(key) {
  const d = await getEditData();
  const raw = String(d.剧情?.约定?.[key] || '');
  if (!raw) return;
  const next = prompt(`修改约定【${key}】：${getInjSuffix()}`, raw);
  if (next === null || !next.trim()) return;
  const mvuData = await saveMvuAndRender((md) => { md.stat_data.剧情.约定[key] = next.trim(); });
  injectChangePrompt(`玩家修改了约定【${key}】：${next.trim()}`);
  triggerRerender(mvuData.stat_data);
}

export async function deleteAppointment(key) {
  if (!confirm(`确定删除约定【${key}】吗？${getInjSuffix()}`)) return;
  const mvuData = await saveMvuAndRender((md) => { delete md.stat_data.剧情.约定[key]; });
  injectChangePrompt(`玩家删除了约定【${key}】。`);
  toast.success(`已删除约定：${key}`);
  triggerRerender(mvuData.stat_data);
}

export async function deleteAllAppointments() {
  if (!confirm(`确定清空所有约定吗？${getInjSuffix()}`)) return;
  const mvuData = await saveMvuAndRender((md) => { md.stat_data.剧情.约定 = {}; });
  injectChangePrompt('玩家清空了所有约定。');
  toast.success('已清空所有约定');
  triggerRerender(mvuData.stat_data);
}

export async function addTrigger() {
  const newType = prompt(`请输入新触发器类别（明线/暗线）:${getInjSuffix()}`, '明线'); if (!newType) return;
  const newDesc = prompt('请输入触发器简述:'); if (!newDesc) return;
  const newState = prompt('请输入初始状态:', '待触发'); if (!newState) return;
  const mvuData = await saveMvuAndRender((md) => {
    if (!Array.isArray(md.stat_data.剧情.剧情触发器)) md.stat_data.剧情.剧情触发器 = [];
    md.stat_data.剧情.剧情触发器.push({ 事件类别: newType, 事件简述: newDesc, 状态: newState, 事件计时: '' });
  });
  injectChangePrompt(`玩家添加了新触发器：[${newType}] ${newDesc}。`);
  triggerRerender(mvuData.stat_data);
}

export async function editTrigger(index) {
  const trigs = (await getEditData())?.剧情?.剧情触发器;
  if (!trigs || !trigs[index]) return;
  const oldT = trigs[index];
  const newType = prompt(`修改类别:${getInjSuffix()}`, oldT.事件类别); if (newType === null) return;
  const newDesc = prompt('修改简述:', oldT.事件简述); if (newDesc === null) return;
  const newState = prompt('修改状态:', oldT.状态); if (newState === null) return;
  const newTimer = prompt('修改计时:', oldT.事件计时); if (newTimer === null) return;
  const mvuData = await saveMvuAndRender((md) => {
    md.stat_data.剧情.剧情触发器[index] = { 事件类别: newType, 事件简述: newDesc, 状态: newState, 事件计时: newTimer };
  });
  injectChangePrompt(`玩家修改了第 ${index + 1} 条剧情触发器：[${newType}] ${newDesc}（状态：${newState}${newTimer ? '，计时：' + newTimer : ''}）。`);
  triggerRerender(mvuData.stat_data);
}

export async function deleteTrigger(index) {
  if (!confirm(`确定删除吗？${getInjSuffix()}`)) return;
  let removed = null;
  const mvuData = await saveMvuAndRender((md) => {
    if (!md.stat_data.剧情.剧情触发器?.[index]) return false;
    removed = md.stat_data.剧情.剧情触发器.splice(index, 1)[0];
  });
  if (!removed) return;
  injectChangePrompt(`玩家删除了剧情触发器：[${removed.事件类别 || ''}] ${removed.事件简述 || ''}。`);
  triggerRerender(mvuData.stat_data);
}

export async function deleteAllTriggers() {
  if (!confirm(`确定清空吗？${getInjSuffix()}`)) return;
  const mvuData = await saveMvuAndRender((md) => { md.stat_data.剧情.剧情触发器 = []; });
  injectChangePrompt('玩家清空了所有剧情触发器。');
  triggerRerender(mvuData.stat_data);
}

export async function addForeshadow() {
  const newContent = prompt(`新伏笔内容:${getInjSuffix()}`); if (!newContent) return;
  const newResult = prompt('预期导向:'); if (!newResult) return;
  const mvuData = await saveMvuAndRender((md) => {
    if (!Array.isArray(md.stat_data.剧情.伏笔)) md.stat_data.剧情.伏笔 = [];
    md.stat_data.剧情.伏笔.push({ 伏笔内容: newContent, 指向的预期结果: newResult });
  });
  injectChangePrompt(`玩家新增了暗线伏笔：${newContent}（预期导向：${newResult}）。`);
  triggerRerender(mvuData.stat_data);
}

export async function editForeshadow(index) {
  const fores = (await getEditData())?.剧情?.伏笔;
  if (!fores || !fores[index]) return;
  const oldF = fores[index];
  const newContent = prompt(`修改伏笔内容:${getInjSuffix()}`, oldF.伏笔内容); if (newContent === null) return;
  const newResult = prompt('修改预期结果:', oldF.指向的预期结果); if (newResult === null) return;
  const mvuData = await saveMvuAndRender((md) => {
    md.stat_data.剧情.伏笔[index] = { 伏笔内容: newContent, 指向的预期结果: newResult };
  });
  injectChangePrompt(`玩家修改了第 ${index + 1} 条暗线伏笔：${newContent}（预期导向：${newResult}）。`);
  triggerRerender(mvuData.stat_data);
}

export async function deleteForeshadow(index) {
  if (!confirm(`确定删除吗？${getInjSuffix()}`)) return;
  let removed = null;
  const mvuData = await saveMvuAndRender((md) => {
    if (!md.stat_data.剧情.伏笔?.[index]) return false;
    removed = md.stat_data.剧情.伏笔.splice(index, 1)[0];
  });
  if (!removed) return;
  injectChangePrompt(`玩家删除了暗线伏笔：${removed.伏笔内容 || ''}。`);
  triggerRerender(mvuData.stat_data);
}

export async function deleteAllForeshadows() {
  if (!confirm(`确定清空吗？${getInjSuffix()}`)) return;
  const mvuData = await saveMvuAndRender((md) => { md.stat_data.剧情.伏笔 = []; });
  injectChangePrompt('玩家清空了所有暗线伏笔。');
  triggerRerender(mvuData.stat_data);
}
