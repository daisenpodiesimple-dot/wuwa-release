/**
 * @file mvu-editors-char.js
 * @description 牵绊女性角色相关 MVU 变量编辑、重置与删除动作
 */

import { state, getInjSuffix, injectChangePrompt, triggerRerender, toast } from './state-settings.js';
import { getEditData, tryApplyStoryLogic, saveMvuAndRender } from './mvu-editors.js';

export async function resetClothing(charName) {
  if (!confirm(`确定要清空【${charName}】当前的着装，并指示AI重新撰写吗？\n\n(该操作会直接通知AI重新撰写，不受静默开关影响)`)) return;
  try {
    const mvuData = await saveMvuAndRender((md) => {
      md.stat_data.女性角色[charName].当前穿着 = { 上装: '等待AI填入', 下装: '等待AI填入', 饰品: '等待AI填入', 其它: '等待AI填入' };
    });
    injectChangePrompt(`玩家重置了【${charName}】的着装信息。请以角色条目中的默认着装为基础，根据她目前的实际情况、所在环境以及刚刚发生的剧情，为她重新生成服装变量（上装、下装、饰品等），并更新到相应的变量中。`, true);
    toast.success(`已重置 ${charName} 的着装`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function resetFeatures(charName) {
  if (!confirm(`确定要清空【${charName}】的特写描绘，并指示AI重新观察撰写吗？${getInjSuffix()}`)) return;
  try {
    const mvuData = await saveMvuAndRender((md) => { md.stat_data.女性角色[charName].特写 = []; });
    injectChangePrompt(`玩家清空了【${charName}】的特写描绘列表。请仔细观察该角色当前的身体状态、神态、或者衣着细节，提取3个最引人注目或者最色情的部位，并重新填入变量列表中。`);
    toast.success(`已清空 ${charName} 的特写`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editAffection(charName) {
  const d = await getEditData();
  const currentVal = d.女性角色?.[charName]?.好感度 || 0;
  const rawVal = prompt(`请输入【${charName}】的新好感度：${getInjSuffix()}`, currentVal);
  if (rawVal === null) return;
  let newVal = parseInt(rawVal, 10);
  if (isNaN(newVal)) { alert('请输入有效数字！'); return; }
  newVal = Math.max(0, Math.min(100, newVal));
  try {
    let updated = false;
    const mvuData = await saveMvuAndRender((md) => {
      if (!md?.stat_data?.女性角色?.[charName]) return false;
      md.stat_data.女性角色[charName].好感度 = newVal;
      updated = true;
    });
    if (!updated) return;
    injectChangePrompt(`玩家将角色【${charName}】的好感度强制修改为了“${newVal}”。如果好感度发生剧烈变化，请让该角色表现出态度的急转弯并在接下来的行动中体现出来。`);
    toast.success(`已更新 ${charName} 好感度`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editVirginStatus(charName) {
  const d = await getEditData();
  const isVirgin = String(d.女性角色?.[charName]?.基础信息?.是否为处女) === 'true';
  const newVal = !isVirgin;
  if (!confirm(`是否强制将其处女状态修改为：${newVal ? '是' : '否'}？${getInjSuffix()}`)) return;
  try {
    const mvuData = await saveMvuAndRender((md) => { md.stat_data.女性角色[charName].基础信息.是否为处女 = newVal; });
    injectChangePrompt(`玩家通过现实扭曲将角色【${charName}】的【处女状态】强制从“${isVirgin ? '是' : '否'}”修改为了“${newVal ? '是' : '否'}”。`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editCharPresence(charName) {
  const d = await getEditData();
  const newVal = String(d.女性角色?.[charName]?.是否在场) !== 'true';
  if (!confirm(`是否切换【${charName}】状态为：${newVal ? '🟢在场' : '⚫离线'}？${getInjSuffix()}`)) return;
  try {
    let ok = false;
    const mvuData = await saveMvuAndRender((md) => {
      if (!md?.stat_data?.女性角色?.[charName]) return false;
      md.stat_data.女性角色[charName].是否在场 = newVal;
      ok = true;
    });
    if (!ok) return;
    injectChangePrompt(newVal ? `【系统指令：召唤角色】玩家已强制要求角色【${charName}】入场。` : `【系统指令：角色退场】玩家已强制要求角色【${charName}】离场。`);
    toast.success(`${charName} 已${newVal ? '入场' : '离场'}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function toggleCharSexStatus(charName) {
  const d = await getEditData();
  const newVal = String(d.女性角色?.[charName]?.性爱状态?.是否正在性爱) !== 'true';
  if (!confirm(`是否强制切换【${charName}】性爱状态为：${newVal ? '🔞 性爱中' : '✅ 正常'}？${getInjSuffix()}`)) return;
  try {
    let ok = false;
    const mvuData = await saveMvuAndRender((md) => {
      if (!md?.stat_data?.女性角色?.[charName]) return false;
      if (!md.stat_data.女性角色[charName].性爱状态) md.stat_data.女性角色[charName].性爱状态 = {};
      md.stat_data.女性角色[charName].性爱状态.是否正在性爱 = newVal;
      ok = true;
    });
    if (!ok) return;
    injectChangePrompt(newVal ? `【系统强制指令】玩家已将【${charName}】强制判定为进入性爱状态。` : `【系统强制指令】玩家已将【${charName}】强制判定为脱离性爱状态。`);
    toast.success(`${charName} 性爱状态已更新`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editCharItem(charName) {
  const d = await getEditData();
  const currentVal = d.女性角色?.[charName]?.物品 || '';
  const newVal = prompt(`修改【${charName}】携带物品：${getInjSuffix()}`, currentVal);
  if (newVal === null) return;
  try {
    let ok = false;
    const mvuData = await saveMvuAndRender((md) => {
      if (!md?.stat_data?.女性角色?.[charName]) return false;
      md.stat_data.女性角色[charName].物品 = newVal;
      ok = true;
    });
    if (!ok) return;
    injectChangePrompt(`玩家手动修改了【${charName}】的携带物品为：“${newVal}”。`);
    toast.success(`${charName} 携带物品已更新`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editCharSecret(charName, field) {
  const label = field === '性爱经验' ? '性爱经验' : '持久痕迹';
  const d = await getEditData();
  const currentVal = d.女性角色?.[charName]?.私密资料?.[field] || '';
  const newVal = prompt(`修改【${charName}】的${label}：${getInjSuffix()}`, currentVal);
  if (newVal === null) return;
  try {
    let ok = false;
    const mvuData = await saveMvuAndRender((md) => {
      if (!md?.stat_data?.女性角色?.[charName]) return false;
      if (!md.stat_data.女性角色[charName].私密资料) md.stat_data.女性角色[charName].私密资料 = {};
      md.stat_data.女性角色[charName].私密资料[field] = newVal;
      ok = true;
    });
    if (!ok) return;
    injectChangePrompt(`玩家手动修改了【${charName}】的${label}为：“${newVal}”。`);
    toast.success(`${charName} ${label}已更新`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function resetCharacter(charName) {
  if (!confirm(`是否重置【${charName}】的变量信息并要求AI重新填写？\n\n⚠️ 注意：此操作将清空大部分描写，并将状态重置。\n\n(该操作会直接通知AI重新填写，不受静默开关影响)`)) return;
  try {
    const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
    if (mvuData?.stat_data?.女性角色?.[charName]) {
      const c = mvuData.stat_data.女性角色[charName];
      const keepAffection = c.好感度;
      const keepSex = c.性爱状态?.是否正在性爱;
      const keepName = c.基础信息?.角色名字 || charName;
      mvuData.stat_data.女性角色[charName] = {
        基础信息: { 角色名字: keepName, 身高: '等待AI填入', 罩杯: '等待AI填入', 外貌: '等待AI填入', 是否为处女: true },
        是否在场: true, 声痕位置: '等待AI填入',
        当前穿着: { 上装: '等待AI填入', 下装: '等待AI填入', 饰品: '等待AI填入', 其它: '等待AI填入' },
        好感度: keepAffection, 额外信息: { 内心想法: '等待AI填入' },
        物品: '等待AI填入',
        性爱状态: { 是否正在性爱: keepSex, 高潮进度: 0, 高潮计数: 0, _高潮次数上限: c.性爱状态?._高潮次数上限 ?? 5 },
        私密资料: { 性爱经验: '等待AI填入', 持久痕迹: '等待AI填入', 性爱日志: [] },
      };
      mvuData.stat_data = tryApplyStoryLogic(mvuData.stat_data);
      await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
    }
    injectChangePrompt(`请仔细检查并重新生成【${charName}】的完整状态，完全重置并详细填写她的所有变动条目，必须确保信息精准贴合当前最新的剧情上下文。`, true);
    toast.info(`已重置 ${charName}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function deleteCharacter(charName) {
  if (!confirm(`⚠️ 高危操作确认 ⚠️\n\n你确定要删除角色【${charName}】的全部数据吗？此操作不可恢复！${getInjSuffix()}`)) return;
  try {
    let ok = false;
    const mvuData = await saveMvuAndRender((md) => {
      if (!md?.stat_data?.女性角色?.[charName]) return false;
      delete md.stat_data.女性角色[charName];
      ok = true;
    });
    if (!ok) return;
    if (state.currentActiveChar === charName) state.currentActiveChar = null;
    injectChangePrompt(`【系统指令】玩家已从变量表中彻底删除了角色【${charName}】的数据。`);
    toast.warning(`已删除角色 ${charName}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editLog(charName, index) {
  const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
  const logs = mvuData?.stat_data?.女性角色?.[charName]?.私密资料?.性爱日志;
  if (!logs || !logs[index]) return;
  const oldLog = logs[index];
  const newTime = prompt(`修改日志时间:${getInjSuffix()}`, oldLog.时间); if (newTime === null) return;
  const newContent = prompt('修改日志内容:', oldLog.内容); if (newContent === null) return;
  const newResult = prompt('修改日志结果:', oldLog.结果); if (newResult === null) return;
  logs[index] = { 时间: newTime, 内容: newContent, 结果: newResult };
  mvuData.stat_data = tryApplyStoryLogic(mvuData.stat_data);
  await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
  toast.success('日志已修改');
  triggerRerender(mvuData.stat_data);
}

export async function deleteLog(charName, index) {
  if (!confirm(`确定要删除这条日志吗？${getInjSuffix()}`)) return;
  const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
  const logs = mvuData?.stat_data?.女性角色?.[charName]?.私密资料?.性爱日志;
  if (logs && logs[index]) {
    logs.splice(index, 1);
    mvuData.stat_data = tryApplyStoryLogic(mvuData.stat_data);
    await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
    toast.success('日志已删除');
    triggerRerender(mvuData.stat_data);
  }
}
