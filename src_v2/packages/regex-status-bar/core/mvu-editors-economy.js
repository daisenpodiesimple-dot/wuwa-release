/**
 * @file mvu-editors-economy.js
 * @description 状态栏经济与信物（贝币 / 债务 / 信物 / 资产）手动编辑动作
 */

import {
  clampShellCredits,
  resolvePlayerShellCredits,
  formatShellCredits,
} from '../../../shared/contracts/economy-constants.js';
import { getInjSuffix, injectChangePrompt, triggerRerender, toast } from './state-settings.js';
import { getEditData, saveMvuAndRender } from './mvu-editors.js';

const PLAYER_RECORD_META = {
  信物: { label: '信物', hint: '赠予者:角色名 | 场合 | 外观与意义' },
  资产: { label: '资产', hint: '所在地 | 简述' },
  债务: { label: '债务', hint: '金额 | 事由' },
};

export async function editUserCredits() {
  const d = await getEditData();
  const cur = resolvePlayerShellCredits(d);
  const raw = prompt(`修改主角当前【贝币】余额（非负整数）：${getInjSuffix()}`, String(cur));
  if (raw === null) return;
  const next = clampShellCredits(raw, -1);
  if (next < 0) {
    toast.warning('请输入有效的非负整数');
    return;
  }
  try {
    const mvuData = await saveMvuAndRender((md) => {
      md.stat_data.玩家.贝币 = next;
    });
    injectChangePrompt(`玩家将主角当前的【贝币】余额手动修改为了 ${formatShellCredits(next)} 贝币。`);
    toast.success(`已更新贝币：${formatShellCredits(next)}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function addPlayerRecord(field) {
  const meta = PLAYER_RECORD_META[field];
  if (!meta) return;
  const key = prompt(`请输入要添加的${meta.label}名称：${getInjSuffix()}`);
  if (!key || !key.trim()) return;
  const val = prompt(`请输入【${key.trim()}】的详情（参考：${meta.hint}）：`, '');
  if (val === null) return;
  try {
    const mvuData = await saveMvuAndRender((md) => {
      if (!md.stat_data.玩家[field] || typeof md.stat_data.玩家[field] !== 'object') {
        md.stat_data.玩家[field] = {};
      }
      md.stat_data.玩家[field][key.trim()] = val.trim() || meta.label;
    });
    injectChangePrompt(`玩家在主角【${meta.label}】中添加了【${key.trim()}】：${val.trim()}。`);
    toast.success(`已添加${meta.label}：${key.trim()}`);
    triggerRerender(mvuData.stat_data);
  } catch (e) { console.error(e); }
}

export async function managePlayerRecord(field, key) {
  const meta = PLAYER_RECORD_META[field];
  if (!meta || !key) return;
  const d = await getEditData();
  const cur = d.玩家?.[field]?.[key];
  if (cur === undefined) return;
  const act = prompt(`【${key}】\n${cur}\n\n1. 修改详情\n2. 删除此${meta.label}${getInjSuffix()}`, '');
  if (act === '1') {
    const next = prompt(`修改【${key}】详情：`, String(cur));
    if (next === null) return;
    try {
      const mvuData = await saveMvuAndRender((md) => {
        md.stat_data.玩家[field][key] = next.trim();
      });
      injectChangePrompt(`玩家修改了主角【${meta.label}】中【${key}】的详情为：“${next.trim()}”。`);
      triggerRerender(mvuData.stat_data);
    } catch (e) { console.error(e); }
  } else if (act === '2') {
    if (!confirm(`确定删除${meta.label}【${key}】吗？`)) return;
    try {
      const mvuData = await saveMvuAndRender((md) => {
        if (md.stat_data.玩家[field]) delete md.stat_data.玩家[field][key];
      });
      injectChangePrompt(`玩家移除了主角【${meta.label}】中的【${key}】。`);
      toast.success(`已移除${meta.label}：${key}`);
      triggerRerender(mvuData.stat_data);
    } catch (e) { console.error(e); }
  }
}
