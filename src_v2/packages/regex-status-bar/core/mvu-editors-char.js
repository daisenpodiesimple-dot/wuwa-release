/**
 * @file mvu-editors-char.js
 * @description 统一角色表（牵绊 / 同伴）MVU 变量编辑、三轴关系、联系方式、私密档案开关与日志管理
 */

import { state, getInjSuffix, injectChangePrompt, triggerRerender, toast } from './state-settings.js';
import { getEditData, tryApplyStoryLogic, saveMvuAndRender } from './mvu-editors.js';
import { markUserBondEdit } from '../../../shared/contracts/mvu-keys.js';

export async function resetClothing(charName) {
  if (!confirm(`确定要清空【${charName}】当前的着装，并指示AI重新撰写吗？\n\n(该操作会直接通知AI重新撰写，不受静默开关影响)`)) return;
  try {
    const mvuData = await saveMvuAndRender((md) => {
      if (!md.stat_data.角色?.[charName]) return false;
      md.stat_data.角色[charName].当前穿着 = { 上装: '等待AI填入', 下装: '等待AI填入', 饰品: '等待AI填入', 其它: '等待AI填入' };
    });
    injectChangePrompt(`玩家重置了【${charName}】的着装信息。请根据其当前所在环境与剧情重新生成服装变量（上装、下装、饰品等）。`, true);
    toast.success(`已重置 ${charName} 的着装`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editRelationAxis(charName, axis = '好感度') {
  const validAxes = ['好感度', '信任度', '亲密度'];
  const targetAxis = validAxes.includes(axis) ? axis : '好感度';
  const d = await getEditData();
  const currentVal = d.角色?.[charName]?.对主角关系?.[targetAxis] ?? 0;
  const rawVal = prompt(`请输入【${charName}】的新${targetAxis} (0~100)：${getInjSuffix()}`, currentVal);
  if (rawVal === null) return;
  let newVal = parseInt(rawVal, 10);
  if (isNaN(newVal)) { alert('请输入有效数字！'); return; }
  newVal = Math.max(0, Math.min(100, newVal));
  try {
    let updated = false;
    const mvuData = await saveMvuAndRender((md) => {
      const c = md?.stat_data?.角色?.[charName];
      if (!c) return false;
      if (!c.对主角关系 || typeof c.对主角关系 !== 'object') {
        c.对主角关系 = { 好感度: 20, 信任度: 20, 亲密度: 0, _对主角的态度: '', 关系定位: '陌生人', 对主角的称呼: '' };
      }
      c.对主角关系[targetAxis] = newVal;
      updated = true;
    });
    if (!updated) return;
    injectChangePrompt(`玩家将角色【${charName}】的${targetAxis}修改为了“${newVal}”。请结合三轴关系与派生态度在后续互动中体现。`);
    toast.success(`已更新 ${charName} ${targetAxis}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editAffection(charName) {
  return editRelationAxis(charName, '好感度');
}

export async function editFirstNightStatus(charName) {
  const d = await getEditData();
  const priv = d.角色?.[charName]?.私密资料;
  const cur = String(priv?.已经历初夜 ?? priv?.是否经历初夜) === 'true';
  const newVal = !cur;
  if (!confirm(`是否将【${charName}】的「已经历初夜」修改为：${newVal ? '已经历 (true)' : '未经历 (false)'}？${getInjSuffix()}`)) return;
  try {
    const mvuData = await saveMvuAndRender((md) => {
      const c = md.stat_data.角色?.[charName];
      if (!c) return false;
      if (!c.私密资料) c.私密资料 = { 已经历初夜: false, 性爱经验: '无', 持久痕迹: '无', 性爱日志: [] };
      c.私密资料.已经历初夜 = newVal;
      delete c.私密资料.是否经历初夜;
    });
    injectChangePrompt(`玩家将角色【${charName}】的「已经历初夜」修改为了“${newVal ? '已经历' : '未经历'}”。`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editCharPresence(charName) {
  const d = await getEditData();
  const newVal = String(d.角色?.[charName]?.是否在场) !== 'true';
  if (!confirm(`是否切换【${charName}】状态为：${newVal ? '🟢在场' : '⚫离场'}？${getInjSuffix()}`)) return;
  try {
    let ok = false;
    const mvuData = await saveMvuAndRender((md) => {
      if (!md?.stat_data?.角色?.[charName]) return false;
      md.stat_data.角色[charName].是否在场 = newVal;
      ok = true;
    });
    if (!ok) return;
    injectChangePrompt(newVal ? `【系统指令】玩家已将角色【${charName}】切换为在场。` : `【系统指令】玩家已将角色【${charName}】切换为离场。`);
    toast.success(`${charName} 已${newVal ? '入场' : '离场'}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function toggleCharContact(charName) {
  const d = await getEditData();
  const cur = d.角色?.[charName]?.联系方式 === true;
  const next = !cur;
  if (!confirm(`是否将【${charName}】的飞讯联系方式切换为：${next ? '📱 已加飞讯' : '📵 未加飞讯'}？${getInjSuffix()}`)) return;
  try {
    let ok = false;
    const mvuData = await saveMvuAndRender((md) => {
      if (!md?.stat_data?.角色?.[charName]) return false;
      md.stat_data.角色[charName].联系方式 = next;
      ok = true;
    });
    if (!ok) return;
    injectChangePrompt(`玩家将角色【${charName}】的飞讯联系方式修改为了“${next ? '已加飞讯' : '未加飞讯'}”。`);
    toast.success(`${charName} 联系方式已设为：${next ? '已加飞讯' : '未加飞讯'}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editCharField(charName, field) {
  const allowed = ['内心想法', '心情', '身体状态', '当前活动', '所在地', '身份', '经济状况'];
  if (!allowed.includes(field)) return;
  const d = await getEditData();
  const cur = d.角色?.[charName]?.[field] || '';
  const hint =
    field === '经济状况'
      ? `修改【${charName}】的经济状况（可选：拮据 / 温饱 / 小康 / 宽裕 / 富裕 / 未知，支持补充如“温饱 · 打工学生”）：${getInjSuffix()}`
      : `修改【${charName}】的${field}：${getInjSuffix()}`;
  const next = prompt(hint, cur);
  if (next === null) return;
  try {
    let ok = false;
    const mvuData = await saveMvuAndRender((md) => {
      if (!md?.stat_data?.角色?.[charName]) return false;
      md.stat_data.角色[charName][field] = next.trim();
      ok = true;
    });
    if (!ok) return;
    injectChangePrompt(`玩家手动修改了【${charName}】的${field}为：“${next.trim()}”。`);
    toast.success(`已更新 ${charName} ${field}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editCharRelField(charName, field) {
  const allowed = ['关系定位', '对主角的称呼'];
  if (!allowed.includes(field)) return;
  const d = await getEditData();
  const cur = d.角色?.[charName]?.对主角关系?.[field] || '';
  const next = prompt(`修改【${charName}】的${field}：${getInjSuffix()}`, cur);
  if (next === null) return;
  try {
    let ok = false;
    const mvuData = await saveMvuAndRender((md) => {
      const c = md?.stat_data?.角色?.[charName];
      if (!c) return false;
      if (!c.对主角关系 || typeof c.对主角关系 !== 'object') {
        c.对主角关系 = { 好感度: 20, 信任度: 20, 亲密度: 0, _对主角的态度: '', 关系定位: '陌生人', 对主角的称呼: '' };
      }
      c.对主角关系[field] = next.trim();
      ok = true;
    });
    if (!ok) return;
    injectChangePrompt(`玩家手动修改了【${charName}】的${field}为：“${next.trim()}”。`);
    toast.success(`已更新 ${charName} ${field}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editCharWearField(charName, slot) {
  const allowed = ['上装', '下装', '饰品', '其它'];
  if (!allowed.includes(slot)) return;
  const d = await getEditData();
  const cur = d.角色?.[charName]?.当前穿着?.[slot] || '';
  const next = prompt(`修改【${charName}】的${slot}：${getInjSuffix()}`, cur);
  if (next === null) return;
  try {
    let ok = false;
    const mvuData = await saveMvuAndRender((md) => {
      const c = md?.stat_data?.角色?.[charName];
      if (!c) return false;
      if (!c.当前穿着 || typeof c.当前穿着 !== 'object') c.当前穿着 = { 上装: '', 下装: '', 饰品: '', 其它: '' };
      c.当前穿着[slot] = next.trim();
      ok = true;
    });
    if (!ok) return;
    injectChangePrompt(`玩家手动修改了【${charName}】的当前穿着（${slot}）为：“${next.trim()}”。`);
    toast.success(`已更新 ${charName} ${slot}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function addCharGift(charName) {
  const key = prompt(`输入赠予【${charName}】的礼物名称：${getInjSuffix()}`);
  if (!key || !key.trim()) return;
  const desc = prompt(`输入【${key.trim()}】的详情（获赠场合 | 外观与态度）：`, '');
  if (desc === null) return;
  try {
    let ok = false;
    const mvuData = await saveMvuAndRender((md) => {
      const c = md?.stat_data?.角色?.[charName];
      if (!c) return false;
      if (!c.收到赠礼 || typeof c.收到赠礼 !== 'object') c.收到赠礼 = {};
      c.收到赠礼[key.trim()] = desc.trim() || '主角所赠';
      ok = true;
    });
    if (!ok) return;
    injectChangePrompt(`玩家为【${charName}】添加了收到赠礼【${key.trim()}】：${desc.trim()}。`);
    toast.success(`已添加赠礼：${key.trim()}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function manageCharGift(charName, giftKey) {
  if (!charName || !giftKey) return;
  const d = await getEditData();
  const cur = d.角色?.[charName]?.收到赠礼?.[giftKey];
  if (cur === undefined) return;
  const act = prompt(`【${charName} · ${giftKey}】\n${cur}\n\n1. 修改详情\n2. 删除此赠礼${getInjSuffix()}`, '');
  if (act === '1') {
    const next = prompt(`修改【${giftKey}】详情：`, String(cur));
    if (next === null) return;
    const mvuData = await saveMvuAndRender((md) => {
      if (md?.stat_data?.角色?.[charName]?.收到赠礼) {
        md.stat_data.角色[charName].收到赠礼[giftKey] = next.trim();
      }
    });
    injectChangePrompt(`玩家修改了【${charName}】收到赠礼【${giftKey}】为：“${next.trim()}”。`);
    triggerRerender(mvuData.stat_data);
  } else if (act === '2') {
    if (!confirm(`确定移除【${charName}】的收到赠礼【${giftKey}】？`)) return;
    const mvuData = await saveMvuAndRender((md) => {
      const gifts = md?.stat_data?.角色?.[charName]?.收到赠礼;
      if (gifts) {
        delete gifts[giftKey];
        if (Object.keys(gifts).length === 0) delete md.stat_data.角色[charName].收到赠礼;
      }
    });
    injectChangePrompt(`玩家移除了【${charName}】的收到赠礼【${giftKey}】。`);
    toast.success(`已移除赠礼：${giftKey}`);
    triggerRerender(mvuData.stat_data);
  }
}

export async function toggleCharPrivateModule(charName) {
  const d = await getEditData();
  const c = d.角色?.[charName];
  if (!c) return;
  const isBond = c.归属 === '牵绊' ? true : c.归属 === '同伴' ? false : Boolean(c.私密资料 || c.性爱状态);
  const msg = isBond
    ? `确定将【${charName}】移回「同伴」子页并移除私密与性爱档案吗？`
    : `确定为【${charName}】开启私密档案并移入「牵绊」子页吗？`;
  if (!confirm(msg)) return;
  try {
    markUserBondEdit();
    const mvuData = await saveMvuAndRender((md) => {
      const target = md?.stat_data?.角色?.[charName];
      if (!target) return false;
      if (isBond) {
        target.归属 = '同伴';
        delete target.私密资料;
        delete target.性爱状态;
      } else {
        target.归属 = '牵绊';
        if (!target.性爱状态) {
          target.性爱状态 = { 是否正在性爱: false, 高潮进度: 0, 高潮计数: 0, _高潮次数上限: 5 };
        }
        if (!target.私密资料) {
          target.私密资料 = { 已经历初夜: false, 性爱经验: '无', 持久痕迹: '无', 性爱日志: [] };
        }
      }
    });
    injectChangePrompt(
      isBond
        ? `玩家已将角色【${charName}】划回「同伴」分组。`
        : `玩家已将角色【${charName}】划入「牵绊」分组。`
    );
    state.charSubTabUserPicked = true;
    state.charSubTab = isBond ? 'companion' : 'bond';
    state.currentActiveChar = charName;
    toast.success(isBond ? `已将 ${charName} 移回同伴` : `已将 ${charName} 移入牵绊`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function toggleCharSexStatus(charName) {
  const d = await getEditData();
  const newVal = String(d.角色?.[charName]?.性爱状态?.是否正在性爱) !== 'true';
  if (!confirm(`是否切换【${charName}】性爱状态为：${newVal ? '🔞 性爱中' : '✅ 正常'}？${getInjSuffix()}`)) return;
  try {
    let ok = false;
    const mvuData = await saveMvuAndRender((md) => {
      const target = md?.stat_data?.角色?.[charName];
      if (!target) return false;
      if (!target.性爱状态) target.性爱状态 = { 是否正在性爱: false, 高潮进度: 0, 高潮计数: 0, _高潮次数上限: 5 };
      target.性爱状态.是否正在性爱 = newVal;
      ok = true;
    });
    if (!ok) return;
    injectChangePrompt(newVal ? `【系统指令】玩家已将【${charName}】判定为进入性爱状态。` : `【系统指令】玩家已将【${charName}】判定为脱离性爱状态。`);
    toast.success(`${charName} 性爱状态已更新`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editCharItem(charName) {
  const d = await getEditData();
  const currentVal = d.角色?.[charName]?.携带物品 || '';
  const newVal = prompt(`修改【${charName}】携带物品：${getInjSuffix()}`, currentVal);
  if (newVal === null) return;
  try {
    let ok = false;
    const mvuData = await saveMvuAndRender((md) => {
      if (!md?.stat_data?.角色?.[charName]) return false;
      md.stat_data.角色[charName].携带物品 = newVal;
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
  const currentVal = d.角色?.[charName]?.私密资料?.[field] || '';
  const newVal = prompt(`修改【${charName}】的${label}：${getInjSuffix()}`, currentVal);
  if (newVal === null) return;
  try {
    let ok = false;
    const mvuData = await saveMvuAndRender((md) => {
      const target = md?.stat_data?.角色?.[charName];
      if (!target) return false;
      if (!target.私密资料) target.私密资料 = { 已经历初夜: false, 性爱经验: '无', 持久痕迹: '无', 性爱日志: [] };
      target.私密资料[field] = newVal;
      ok = true;
    });
    if (!ok) return;
    injectChangePrompt(`玩家手动修改了【${charName}】的${label}为：“${newVal}”。`);
    toast.success(`${charName} ${label}已更新`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function resetCharacter(charName) {
  if (!confirm(`是否重置【${charName}】的变量信息并要求AI重新填写？\n\n(该操作会直接通知AI重新填写，不受静默开关影响)`)) return;
  try {
    const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
    const c = mvuData?.stat_data?.角色?.[charName];
    if (c) {
      const keepRel = c.对主角关系 || { 好感度: 20, 信任度: 20, 亲密度: 0, _对主角的态度: '', 关系定位: '陌生人', 对主角的称呼: '' };
      const hasPriv = Boolean(c.私密资料 || c.性爱状态);
      const next = {
        性别: c.性别 || '女',
        身份: c.身份 || '等待AI填入',
        是否在场: true,
        所在地: '等待AI填入',
        当前活动: '等待AI填入',
        联系方式: c.联系方式 ?? null,
        外貌与声痕: '等待AI填入',
        当前穿着: { 上装: '等待AI填入', 下装: '等待AI填入', 饰品: '等待AI填入', 其它: '等待AI填入' },
        身体状态: '正常',
        心情: '平静',
        携带物品: '等待AI填入',
        对主角关系: keepRel,
        内心想法: '等待AI填入',
      };
      if (hasPriv) {
        next.性爱状态 = { 是否正在性爱: Boolean(c.性爱状态?.是否正在性爱), 高潮进度: 0, 高潮计数: 0, _高潮次数上限: c.性爱状态?._高潮次数上限 ?? 5 };
        next.私密资料 = { 已经历初夜: Boolean(c.私密资料?.已经历初夜 ?? c.私密资料?.是否经历初夜), 性爱经验: '等待AI填入', 持久痕迹: '等待AI填入', 性爱日志: [] };
      }
      mvuData.stat_data.角色[charName] = next;
      mvuData.stat_data = tryApplyStoryLogic(mvuData.stat_data);
      await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
    }
    injectChangePrompt(`请重新生成【${charName}】的完整角色状态，确保贴合当前最新剧情上下文。`, true);
    toast.info(`已重置 ${charName}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function deleteCharacter(charName) {
  if (!confirm(`确定要删除角色【${charName}】的全部数据吗？此操作不可恢复。${getInjSuffix()}`)) return;
  try {
    let ok = false;
    const mvuData = await saveMvuAndRender((md) => {
      if (!md?.stat_data?.角色?.[charName]) return false;
      delete md.stat_data.角色[charName];
      ok = true;
    });
    if (!ok) return;
    if (state.currentActiveChar === charName) state.currentActiveChar = null;
    injectChangePrompt(`【系统指令】玩家已从变量表中删除了角色【${charName}】的数据。`);
    toast.warning(`已删除角色 ${charName}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function editLog(charName, index) {
  const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
  const logs = mvuData?.stat_data?.角色?.[charName]?.私密资料?.性爱日志;
  if (!logs || !logs[index]) return;
  const oldLog = logs[index];
  const newTime = prompt(`修改日志时间:${getInjSuffix()}`, oldLog.时间); if (newTime === null) return;
  const newContent = prompt('修改日志内容:', oldLog.内容); if (newContent === null) return;
  const newResult = prompt('修改日志结果:', oldLog.结果); if (newResult === null) return;
  logs[index] = { 时间: newTime, 内容: newContent, 结果: newResult };
  mvuData.stat_data = tryApplyStoryLogic(mvuData.stat_data);
  await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
  injectChangePrompt(`玩家修改了角色【${charName}】的第 ${index + 1} 条性爱日志（时间：${newTime}，内容：${newContent}，结果：${newResult}）。`);
  toast.success('日志已修改');
  triggerRerender(mvuData.stat_data);
}

export async function deleteLog(charName, index) {
  if (!confirm(`确定要删除这条日志吗？${getInjSuffix()}`)) return;
  const mvuData = await Mvu.getMvuData({ type: 'message', message_id: -1 });
  const logs = mvuData?.stat_data?.角色?.[charName]?.私密资料?.性爱日志;
  if (logs && logs[index]) {
    const removed = logs.splice(index, 1)[0];
    mvuData.stat_data = tryApplyStoryLogic(mvuData.stat_data);
    await Mvu.replaceMvuData(mvuData, { type: 'message', message_id: -1 });
    injectChangePrompt(`玩家删除了角色【${charName}】的一条性爱日志（原时间：${removed.时间 || '未知'}，内容：${removed.内容 || ''}）。`);
    toast.success('日志已删除');
    triggerRerender(mvuData.stat_data);
  }
}
