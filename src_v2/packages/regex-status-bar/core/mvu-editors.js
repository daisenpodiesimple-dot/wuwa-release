/**
 * @file mvu-editors.js
 * @description MVU 数据读写、剧情派生同步，以及主角/物品栏/顶栏/剧情/触发器/伏笔编辑动作
 */

import { applyHostStoryLogic, markUserNpcRoverEdit } from '../../../shared/contracts/mvu-keys.js';
import { getInjSuffix, injectChangePrompt, triggerRerender, toast } from './state-settings.js';

export function getData() {
  try {
    if (typeof getAllVariables === 'function') return getAllVariables().stat_data || {};
  } catch {
    // ignore
  }
  return {};
}

export async function getEditData() {
  try {
    const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
    return mvuData?.stat_data || {};
  } catch {
    return getData();
  }
}

export function tryApplyStoryLogic(statData) {
  let nextData = statData;
  let handled = false;
  try {
    if (typeof calculateStoryLogic === 'function') {
      nextData = calculateStoryLogic(nextData);
      handled = true;
    }
  } catch (e) {
    console.warn('[StatusBar] Story Logic Sync Failed:', e);
    handled = true;
  }
  if (!handled) {
    try {
      if (typeof top !== 'undefined' && top && typeof top.calculateStoryLogic === 'function') {
        nextData = top.calculateStoryLogic(nextData);
        handled = true;
      }
    } catch {
      // fallthrough
    }
  }
  if (!handled) {
    nextData = applyHostStoryLogic(nextData);
  }
  try {
    if (nextData && nextData.女性角色) {
      Object.keys(nextData.女性角色).forEach((k) => {
        const c = nextData.女性角色[k];
        if (c && c.好感度 !== undefined && c.好感度 !== null && c.好感度 !== '') {
          const n = Number(c.好感度);
          if (!isNaN(n)) c.好感度 = Math.max(0, Math.min(100, n));
        }
      });
    }
  } catch {
    // ignore
  }
  return nextData;
}

export async function saveMvuAndRender(mutator) {
  const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
  const shouldSave = mutator(mvuData);
  if (shouldSave === false) return mvuData;
  mvuData.stat_data = tryApplyStoryLogic(mvuData.stat_data);
  await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
  return mvuData;
}

export async function manageItem(name) {
  const d = await getEditData();
  const bag = d.主角信息?.物品栏 || {};
  const item = bag[name];
  if (!item) return;
  const act = prompt(
    `【${name}】\n📦 类型: ${item.类型 || '杂物'}\n🔢 数量: ${item.数量}\n📝 描述: ${item.描述 || '无描述'}\n\n请输入数字进行操作：\n1. 修改数量/描述\n2. 删除此物品${getInjSuffix()}`,
    ''
  );
  if (act === '1') {
    const newCount = prompt(`修改【${name}】的数量:`, item.数量); if (newCount === null) return;
    const newDesc = prompt(`修改【${name}】的描述:`, item.描述); if (newDesc === null) return;
    try {
      const mvuData = await saveMvuAndRender((md) => {
        md.stat_data.主角信息.物品栏[name].数量 = Number(newCount);
        md.stat_data.主角信息.物品栏[name].描述 = newDesc;
      });
      injectChangePrompt(`玩家手动修改了物品栏中【${name}】的信息。当前数量为：${newCount}，描述更新为：“${newDesc}”。`);
      triggerRerender(mvuData.stat_data);
    } catch (e) { console.error(e); }
  } else if (act === '2') {
    if (!confirm(`确定要彻底删除物品【${name}】吗？此操作不可恢复！`)) return;
    try {
      const mvuData = await saveMvuAndRender((md) => { delete md.stat_data.主角信息.物品栏[name]; });
      injectChangePrompt(`玩家手动从物品栏中遗弃/删除了物品【${name}】。主角失去了该物品。`);
      toast.success(`已删除物品：${name}`);
      triggerRerender(mvuData.stat_data);
    } catch (e) { console.error(e); }
  }
}

export async function addItem() {
  const newName = prompt(`请输入要添加的新物品名称：${getInjSuffix()}`); if (!newName) return;
  const newType = prompt('请输入物品类型 (如: 杂物, 武器, 道具):', '杂物'); if (newType === null) return;
  const newCount = prompt('请输入物品数量:', '1'); if (newCount === null) return;
  const newDesc = prompt('请输入物品描述:'); if (newDesc === null) return;
  try {
    const mvuData = await saveMvuAndRender((md) => {
      if (!md.stat_data.主角信息) md.stat_data.主角信息 = {};
      if (!md.stat_data.主角信息.物品栏) md.stat_data.主角信息.物品栏 = {};
      md.stat_data.主角信息.物品栏[newName] = { 数量: Number(newCount), 描述: newDesc, 类型: newType };
    });
    injectChangePrompt(`玩家通过现实干涉向主角的物品栏中添加了新物品：【${newName}】(数量:${newCount}, 类型:${newType}, 描述:${newDesc})。请根据此物品的出现合理安排剧情。`);
    toast.success(`已添加物品：${newName}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editStoryVar(key, label) {
  const d = await getEditData();
  const newVal = prompt(`修改${label}：${getInjSuffix()}`, d[key] || '');
  if (newVal === null) return;
  try {
    const mvuData = await saveMvuAndRender((md) => { md.stat_data[key] = newVal; });
    injectChangePrompt(`玩家将${label}手动修改为了“${newVal}”。`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editLocation() {
  try {
    const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
    const sd = mvuData?.stat_data; if (!sd) return;
    const cur = sd.所在地点 !== undefined && sd.所在地点 !== null && sd.所在地点 !== '' ? sd.所在地点 : '未知区域';
    let v = prompt(`修改当前地点：${getInjSuffix()}`, cur);
    if (v === null) return; v = (v + '').trim(); if (!v) return;
    sd.所在地点 = v;
    mvuData.stat_data = tryApplyStoryLogic(sd);
    await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
    injectChangePrompt(`玩家将当前地点修改为了“${v}”。请以该地点为场景进行后续演绎。`);
    toast.success('已更新地点');
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editTime() {
  try {
    const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
    const sd = mvuData?.stat_data; if (!sd) return;
    const cur = sd.当前时间 !== undefined && sd.当前时间 !== null && sd.当前时间 !== '' ? sd.当前时间 : '';
    let v = prompt(`修改当前时间：${getInjSuffix()}`, cur);
    if (v === null) return; v = (v + '').trim(); if (!v) return;
    sd.当前时间 = v;
    mvuData.stat_data = tryApplyStoryLogic(sd);
    await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
    injectChangePrompt(`玩家将当前时间修改为了“${v}”。`);
    toast.success('已更新时间');
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editGoal() {
  const d = await getEditData();
  const currentVal = d.当前长期目标 || '';
  const newVal = prompt(`请输入新的长期目标：${getInjSuffix()}`, currentVal);
  if (newVal === null) return;
  try {
    const mvuData = await saveMvuAndRender((md) => { md.stat_data.当前长期目标 = newVal; });
    injectChangePrompt(`玩家将当前的长期目标从“${currentVal}”修改为了“${newVal}”。请围绕这一新目标展开叙事和行动指引。`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editUserField(field) {
  const d = await getEditData();
  const currentVal = (d.主角信息 || {})[field] || '';
  const newVal = prompt(`修改主角的【${field}】：${getInjSuffix()}`, currentVal);
  if (newVal === null) return;
  try {
    const mvuData = await saveMvuAndRender((md) => {
      if (!md.stat_data.主角信息) md.stat_data.主角信息 = {};
      md.stat_data.主角信息[field] = newVal;
    });
    injectChangePrompt(`玩家通过现实干涉将主角的【${field}】从“${currentVal}”修改为了“${newVal}”。请让在场角色对此做出真实反应！`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editUserGender() {
  const d = await getEditData();
  const newGender = (d.主角信息?.性别 || '男') === '男' ? '女' : '男';
  if (!confirm(`是否使用现实扭曲将其强制变性为：${newGender}？${getInjSuffix()}`)) return;
  try {
    const mvuData = await saveMvuAndRender((md) => {
      if (!md.stat_data.主角信息) md.stat_data.主角信息 = {};
      md.stat_data.主角信息.性别 = newGender;
    });
    injectChangePrompt(`【警告：主角发生了变性！】玩家强制将主角的【性别】修改为了“${newGender}”！`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editUserRover() {
  const d = await getEditData();
  const newVal = String(d.主角信息?.是否是漂泊者) !== 'true';
  if (!confirm(`是否将其修改为：${newVal ? '是' : '否'}？${getInjSuffix()}`)) return;
  try {
    const mvuData = await saveMvuAndRender((md) => {
      if (!md.stat_data.主角信息) md.stat_data.主角信息 = {};
      md.stat_data.主角信息.是否是漂泊者 = newVal;
    });
    injectChangePrompt(`玩家将主角【是否为漂泊者】的身份设定修改为了“${newVal ? '是' : '否'}”。`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function toggleUserSexStatus() {
  const d = await getEditData();
  const newVal = String(d.主角信息?.性爱状态?.是否正在性爱) !== 'true';
  if (!confirm(`是否强制切换为：${newVal ? '🔞 性爱中' : '✅ 正常'}？${getInjSuffix()}`)) return;
  try {
    const mvuData = await saveMvuAndRender((md) => {
      if (!md.stat_data.主角信息) md.stat_data.主角信息 = {};
      if (!md.stat_data.主角信息.性爱状态) md.stat_data.主角信息.性爱状态 = {};
      md.stat_data.主角信息.性爱状态.是否正在性爱 = newVal;
    });
    injectChangePrompt(newVal ? '【系统强制指令】玩家已将主角强制判定为【进入性爱状态】。' : '【系统强制指令】玩家已将主角强制判定为【脱离性爱状态】。');
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editNPCRover() {
  const d = await getEditData();
  const exists = String(d.NPC漂泊者?.是否存在) === 'true';
  const gender = d.NPC漂泊者?.性别 || '未知';
  let newExists = exists;
  let newGender = gender;
  if (!exists) {
    if (confirm(`NPC漂泊者当前为【无】。是否要将其修改为【有】？${getInjSuffix()}`)) {
      newExists = true;
      newGender = confirm('请选择性别：\n点击[确定]设为【女】\n点击[取消]设为【男】') ? '女' : '男';
    } else return;
  } else {
    const act = prompt(`当前为【有】(性别: ${gender})。\n请输入对应数字：\n1. 修改性别\n2. 将其删除${getInjSuffix()}`);
    if (act === '1') { newGender = gender === '男' ? '女' : '男'; alert(`性别将切换为：${newGender}`); }
    else if (act === '2') { newExists = false; } else return;
  }
  try {
    const mvuData = await saveMvuAndRender((md) => {
      if (!md.stat_data.NPC漂泊者) md.stat_data.NPC漂泊者 = {};
      md.stat_data.NPC漂泊者.是否存在 = newExists;
      if (newExists) md.stat_data.NPC漂泊者.性别 = newGender;
      markUserNpcRoverEdit();
    });
    injectChangePrompt(`玩家修改了【NPC漂泊者】的设定！状态变更为：${newExists ? '存在 (' + newGender + ')' : '不存在'}。`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function addTrigger() {
  const newType = prompt(`请输入新触发器类别:${getInjSuffix()}`); if (!newType) return;
  const newDesc = prompt('请输入触发器简述:'); if (!newDesc) return;
  const newState = prompt('请输入初始状态:', '待触发'); if (!newState) return;
  const mvuData = await saveMvuAndRender((md) => {
    if (!md.stat_data.剧情触发器) md.stat_data.剧情触发器 = [];
    md.stat_data.剧情触发器.push({ 事件类别: newType, 事件简述: newDesc, 状态: newState, 事件计时: '' });
  });
  injectChangePrompt(`玩家添加了新触发器：[${newType}] ${newDesc}。`);
  triggerRerender(mvuData.stat_data);
}

export async function editTrigger(index) {
  const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
  const trigs = mvuData?.stat_data?.剧情触发器; if (!trigs || !trigs[index]) return;
  const oldT = trigs[index];
  const newType = prompt(`修改类别:${getInjSuffix()}`, oldT.事件类别); if (newType === null) return;
  const newDesc = prompt('修改简述:', oldT.事件简述); if (newDesc === null) return;
  const newState = prompt('修改状态:', oldT.状态); if (newState === null) return;
  const newTimer = prompt('修改计时:', oldT.事件计时); if (newTimer === null) return;
  trigs[index] = { 事件类别: newType, 事件简述: newDesc, 状态: newState, 事件计时: newTimer };
  mvuData.stat_data = tryApplyStoryLogic(mvuData.stat_data);
  await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
  triggerRerender(mvuData.stat_data);
}

export async function deleteTrigger(index) {
  if (!confirm(`确定删除吗？${getInjSuffix()}`)) return;
  const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
  const trigs = mvuData?.stat_data?.剧情触发器;
  if (trigs && trigs[index]) {
    trigs.splice(index, 1);
    mvuData.stat_data = tryApplyStoryLogic(mvuData.stat_data);
    await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
    triggerRerender(mvuData.stat_data);
  }
}

export async function deleteAllTriggers() {
  if (!confirm(`确定清空吗？${getInjSuffix()}`)) return;
  const mvuData = await saveMvuAndRender((md) => { md.stat_data.剧情触发器 = []; });
  triggerRerender(mvuData.stat_data);
}

export async function addForeshadow() {
  const newContent = prompt(`新伏笔内容:${getInjSuffix()}`); if (!newContent) return;
  const newResult = prompt('预期导向:'); if (!newResult) return;
  const mvuData = await saveMvuAndRender((md) => {
    if (!md.stat_data.伏笔) md.stat_data.伏笔 = [];
    md.stat_data.伏笔.push({ 伏笔内容: newContent, 指向的预期结果: newResult });
  });
  triggerRerender(mvuData.stat_data);
}

export async function editForeshadow(index) {
  const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
  const fores = mvuData?.stat_data?.伏笔; if (!fores || !fores[index]) return;
  const oldF = fores[index];
  const newContent = prompt(`修改伏笔内容:${getInjSuffix()}`, oldF.伏笔内容); if (newContent === null) return;
  const newResult = prompt('修改预期结果:', oldF.指向的预期结果); if (newResult === null) return;
  fores[index] = { 伏笔内容: newContent, 指向的预期结果: newResult };
  mvuData.stat_data = tryApplyStoryLogic(mvuData.stat_data);
  await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
  triggerRerender(mvuData.stat_data);
}

export async function deleteForeshadow(index) {
  if (!confirm(`确定删除吗？${getInjSuffix()}`)) return;
  const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
  const fores = mvuData?.stat_data?.伏笔;
  if (fores && fores[index]) {
    fores.splice(index, 1);
    mvuData.stat_data = tryApplyStoryLogic(mvuData.stat_data);
    await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
    triggerRerender(mvuData.stat_data);
  }
}

export async function deleteAllForeshadows() {
  if (!confirm(`确定清空吗？${getInjSuffix()}`)) return;
  const mvuData = await saveMvuAndRender((md) => { md.stat_data.伏笔 = []; });
  triggerRerender(mvuData.stat_data);
}
