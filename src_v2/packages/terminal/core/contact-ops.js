/**
 * @file contact-ops.js
 * @description 飞讯联系人/群聊公共操作：置顶、沉底、强解重锁、解散群聊、删除自定义角色与自定义角色资料更新
 */

import { FEIXUN_DB } from '../data/feixun-db.js';
import {
  notify,
  apiGetVariables,
  apiInsertOrAssignVariables,
  apiUpdateVariablesWith,
  apiDeleteVariable,
} from './host-env.js';
import { uiHooks } from './state.js';
import { getFeixunLogs } from './storage-config.js';
import { getDisplayName } from './time-quote.js';
import { deletePhysicalFeixunMessage } from './physical-sync.js';

export function getContactFlags(charKey) {
  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  const pinnedChars = Array.isArray(chatVars.fx_pinned_chars) ? chatVars.fx_pinned_chars : [];
  const bottomChars = Array.isArray(chatVars.fx_bottom_chars) ? chatVars.fx_bottom_chars : [];
  const forcedUnlocks = Array.isArray(chatVars.fx_forced_unlocks) ? chatVars.fx_forced_unlocks : [];
  const gCustom = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};
  const cCustom = chatVars.fx_custom_chars || {};
  return {
    isPinned: pinnedChars.includes(charKey),
    isBottom: bottomChars.includes(charKey),
    isForced: forcedUnlocks.includes(charKey),
    isCustom: Boolean(gCustom[charKey] || cCustom[charKey]),
  };
}

export async function togglePinContact(charKey) {
  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  const pinnedChars = Array.isArray(chatVars.fx_pinned_chars) ? chatVars.fx_pinned_chars.slice() : [];
  const bottomChars = Array.isArray(chatVars.fx_bottom_chars) ? chatVars.fx_bottom_chars.slice() : [];
  const dName = getDisplayName(charKey);
  let nextPinned = false;
  if (pinnedChars.includes(charKey)) {
    pinnedChars.splice(pinnedChars.indexOf(charKey), 1);
    notify('info', `已取消置顶：${dName}`);
  } else {
    pinnedChars.push(charKey);
    const bi = bottomChars.indexOf(charKey);
    if (bi > -1) bottomChars.splice(bi, 1);
    nextPinned = true;
    notify('success', `已置顶：${dName}`);
  }
  await apiInsertOrAssignVariables({ fx_pinned_chars: pinnedChars, fx_bottom_chars: bottomChars }, { type: 'chat' });
  return nextPinned;
}

export async function toggleBottomContact(charKey) {
  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  const pinnedChars = Array.isArray(chatVars.fx_pinned_chars) ? chatVars.fx_pinned_chars.slice() : [];
  const bottomChars = Array.isArray(chatVars.fx_bottom_chars) ? chatVars.fx_bottom_chars.slice() : [];
  const dName = getDisplayName(charKey);
  let nextBottom = false;
  if (bottomChars.includes(charKey)) {
    bottomChars.splice(bottomChars.indexOf(charKey), 1);
    notify('info', `已取消沉底：${dName}`);
  } else {
    bottomChars.push(charKey);
    const pi = pinnedChars.indexOf(charKey);
    if (pi > -1) pinnedChars.splice(pi, 1);
    nextBottom = true;
    notify('success', `已沉底：${dName}`);
  }
  await apiInsertOrAssignVariables({ fx_pinned_chars: pinnedChars, fx_bottom_chars: bottomChars }, { type: 'chat' });
  return nextBottom;
}

export async function relockForcedContact(charKey) {
  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  const forcedUnlocks = Array.isArray(chatVars.fx_forced_unlocks) ? chatVars.fx_forced_unlocks.slice() : [];
  const idx = forcedUnlocks.indexOf(charKey);
  if (idx < 0) return false;
  forcedUnlocks.splice(idx, 1);
  await apiInsertOrAssignVariables({ fx_forced_unlocks: forcedUnlocks }, { type: 'chat' });
  notify('success', `已重新锁定：${getDisplayName(charKey)}`);
  return true;
}

async function confirmContactOp(title, message) {
  return typeof uiHooks.confirmDialog === 'function'
    ? Boolean(await uiHooks.confirmDialog({ title, message, danger: true }))
    : false;
}

export async function dissolveGroupChat(groupId) {
  const dName = getDisplayName(groupId);
  if (!(await confirmContactOp('解散群聊', `确定要解散群聊【${dName}】并删除所有记录吗？\n此操作将同步抹除正文中相关的通讯楼层！`))) {
    return false;
  }
  const groupLogs = getFeixunLogs()[groupId] || [];
  if (groupLogs.length > 0) {
    notify('info', '正在清理物理通讯记录，请稍候...');
    for (let i = 0; i < groupLogs.length; i++) await deletePhysicalFeixunMessage(groupId, groupLogs[i]);
  }
  try {
    const updated = await apiUpdateVariablesWith((v) => {
      if (v.feixun_logs && v.feixun_logs[groupId]) delete v.feixun_logs[groupId];
      if (v.fx_groups && v.fx_groups[groupId]) delete v.fx_groups[groupId];
      if (Array.isArray(v.fx_pinned_chars)) v.fx_pinned_chars = v.fx_pinned_chars.filter((x) => x !== groupId);
      if (Array.isArray(v.fx_bottom_chars)) v.fx_bottom_chars = v.fx_bottom_chars.filter((x) => x !== groupId);
      return v;
    }, { type: 'chat' });
    if (!updated) {
      await apiDeleteVariable(`feixun_logs.${groupId}`, { type: 'chat' });
      await apiDeleteVariable(`fx_groups.${groupId}`, { type: 'chat' });
    }
  } catch { /* ignore */ }
  notify('success', `已解散群聊：${dName}`);
  return true;
}

export async function deleteCustomContact(charKey) {
  const dName = getDisplayName(charKey);
  if (!(await confirmContactOp('删除自定义角色', `确定要删除自定义角色【${dName}】吗？\n其聊天记录将保留，可重新创建同名角色。`))) {
    return false;
  }
  delete FEIXUN_DB.characters[charKey];
  try {
    await apiUpdateVariablesWith((v) => {
      if (v.fx_custom_chars && v.fx_custom_chars[charKey]) delete v.fx_custom_chars[charKey];
      if (Array.isArray(v.fx_pinned_chars)) v.fx_pinned_chars = v.fx_pinned_chars.filter((x) => x !== charKey);
      if (Array.isArray(v.fx_bottom_chars)) v.fx_bottom_chars = v.fx_bottom_chars.filter((x) => x !== charKey);
      if (Array.isArray(v.fx_forced_unlocks)) v.fx_forced_unlocks = v.fx_forced_unlocks.filter((x) => x !== charKey);
      return v;
    }, { type: 'chat' });
    await apiUpdateVariablesWith((v) => {
      if (v.fx_custom_chars && v.fx_custom_chars[charKey]) delete v.fx_custom_chars[charKey];
      return v;
    }, { type: 'global' });
    const groups = apiGetVariables({ type: 'chat' })?.fx_groups || {};
    let groupChanged = false;
    Object.keys(groups).forEach((gid) => {
      const g = groups[gid];
      if (g && Array.isArray(g.members) && g.members.includes(charKey)) {
        g.members = g.members.filter((m) => m !== charKey);
        groupChanged = true;
      }
    });
    if (groupChanged) await apiInsertOrAssignVariables({ fx_groups: groups }, { type: 'chat' });
  } catch (err) {
    console.warn('[终端] 删除自定义角色失败', err);
  }
  notify('success', `已删除自定义角色：${dName}`);
  return true;
}

export async function saveCustomCharProfile(charKey, { gender, signature, regions }) {
  const cleanGender = ['女', '男', '未知'].includes(gender) ? gender : '未知';
  const cleanSig = String(signature || '').trim();
  const cleanRegions = Array.from(new Set((regions || []).filter(Boolean)));
  if (FEIXUN_DB.characters[charKey]) {
    FEIXUN_DB.characters[charKey].gender = cleanGender;
    FEIXUN_DB.characters[charKey].signature = cleanSig;
    FEIXUN_DB.characters[charKey].regions = cleanRegions;
  }
  for (const scope of ['chat', 'global']) {
    try {
      const map = { ...(apiGetVariables({ type: scope })?.fx_custom_chars || {}) };
      if (map[charKey]) {
        map[charKey] = {
          ...map[charKey],
          gender: cleanGender,
          signature: cleanSig,
          regions: cleanRegions,
        };
        await apiInsertOrAssignVariables({ fx_custom_chars: map }, { type: scope });
      }
    } catch { /* ignore */ }
  }
}
