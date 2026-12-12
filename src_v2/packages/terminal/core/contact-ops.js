/**
 * @file contact-ops.js
 * @description 飞讯联系人/群聊公共操作：置顶、沉底、强解重锁、解散群聊、删除自定义角色与自定义角色资料更新
 */

import { FEIXUN_DB } from '../data/feixun-db.js';
import { captureMainlineChatScope, assertMainlineChatScope } from './mainline-chat-scope.js';
import {
  notify,
  resolveApiFn,
  apiGetVariables,
  apiInsertOrAssignVariables,
  apiUpdateVariablesWith,
  apiDeleteVariable,
} from './host-env.js';
import { sharedQueue, uiHooks, withStoreLock } from './state.js';
import { getFeixunLogs } from './storage-config.js';
import { getDisplayName } from './time-quote.js';
import { deletePhysicalFeixunMessages } from './physical-sync.js';
import { dispatchFeixunSync } from './worldbook-sync.js';
import {
  getMvuRoleEntry,
  normalizeCustomUnlockMode,
} from './mvu-role-resolver.js';
import { readMvuSnapshot } from './services/mvu-bridge.js';

export function getContactFlags(charKey) {
  const chatVars = apiGetVariables({ type: 'chat' }) || {};
  const pinnedChars = Array.isArray(chatVars.fx_pinned_chars) ? chatVars.fx_pinned_chars : [];
  const bottomChars = Array.isArray(chatVars.fx_bottom_chars) ? chatVars.fx_bottom_chars : [];
  const forcedUnlocks = Array.isArray(chatVars.fx_forced_unlocks) ? chatVars.fx_forced_unlocks : [];
  const gCustom = apiGetVariables({ type: 'global' })?.fx_custom_chars || {};
  const cCustom = chatVars.fx_custom_chars || {};
  const customObj = cCustom[charKey] || gCustom[charKey] || null;
  return {
    isPinned: pinnedChars.includes(charKey),
    isBottom: bottomChars.includes(charKey),
    isForced: forcedUnlocks.includes(charKey),
    isCustom: Boolean(customObj),
    unlockMode: normalizeCustomUnlockMode(customObj?.unlockMode ?? FEIXUN_DB.characters?.[charKey]?.unlockMode),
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

export async function forceUnlockContact(charKey) {
  if (!charKey) return false;
  const scope = captureMainlineChatScope();
  await withStoreLock(async () => {
    assertMainlineChatScope(scope);
    const chatVars = apiGetVariables({ type: 'chat' }) || {};
    const forcedUnlocks = Array.isArray(chatVars.fx_forced_unlocks) ? chatVars.fx_forced_unlocks.slice() : [];
    if (!forcedUnlocks.includes(charKey)) {
      forcedUnlocks.push(charKey);
      await apiInsertOrAssignVariables({ fx_forced_unlocks: forcedUnlocks }, { type: 'chat' });
    }
  });
  assertMainlineChatScope(scope);
  notify('success', `已强制解锁：${getDisplayName(charKey)}`);
  const { backfillMainlineMessages } = await import('./mainline-sync-store.js');
  assertMainlineChatScope(scope);
  await backfillMainlineMessages();
  return true;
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
  let actualGroupLogs = [];
  let groupName = dName;
  await withStoreLock(async () => {
    const chatVars = apiGetVariables({ type: 'chat' }) || {};
    groupName = chatVars.fx_groups?.[groupId]?.name || dName;
    actualGroupLogs = (getFeixunLogs()[groupId] || []).slice();
    if (Array.isArray(sharedQueue.pendingLogs?.[groupId])) {
      delete sharedQueue.pendingLogs[groupId];
    }
    if (sharedQueue.quietPending?.[groupId]) {
      delete sharedQueue.quietPending[groupId];
    }
    try {
      const updated = await apiUpdateVariablesWith((v) => {
        if (v.feixun_logs && v.feixun_logs[groupId]) delete v.feixun_logs[groupId];
        if (v.fx_summaries && v.fx_summaries[groupId]) delete v.fx_summaries[groupId];
        if (v.fx_groups && v.fx_groups[groupId]) delete v.fx_groups[groupId];
        if (Array.isArray(v.fx_pinned_chars)) v.fx_pinned_chars = v.fx_pinned_chars.filter((x) => x !== groupId);
        if (Array.isArray(v.fx_bottom_chars)) v.fx_bottom_chars = v.fx_bottom_chars.filter((x) => x !== groupId);
        return v;
      }, { type: 'chat' });
      if (!updated) {
        if (resolveApiFn('deleteVariable')) {
          await apiDeleteVariable(`feixun_logs.${groupId}`, { type: 'chat' });
          await apiDeleteVariable(`fx_summaries.${groupId}`, { type: 'chat' });
          await apiDeleteVariable(`fx_groups.${groupId}`, { type: 'chat' });
        } else {
          const nextLogs = { ...(chatVars.feixun_logs || {}) };
          const nextSummaries = { ...(chatVars.fx_summaries || {}) };
          const nextGroups = { ...(chatVars.fx_groups || {}) };
          delete nextLogs[groupId];
          delete nextSummaries[groupId];
          delete nextGroups[groupId];
          await apiInsertOrAssignVariables(
            { feixun_logs: nextLogs, fx_summaries: nextSummaries, fx_groups: nextGroups },
            { type: 'chat' }
          );
        }
      }
    } catch { /* ignore */ }
  });
  if (actualGroupLogs.length > 0) {
    notify('info', '正在清理物理通讯记录，请稍候...');
    await deletePhysicalFeixunMessages(groupId, actualGroupLogs, { groupName });
  }
  try {
    await dispatchFeixunSync();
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

export async function saveCustomCharProfile(
  charKey,
  { nickname, avatar, gender, signature, regions, unlockMode }
) {
  const cleanGender = ['女', '男', '未知'].includes(gender) ? gender : '未知';
  const cleanSig = String(signature || '').trim();
  const cleanRegions = Array.from(new Set((regions || []).filter(Boolean)));
  const hasNickParam = typeof nickname === 'string';
  const trimmedNick = hasNickParam ? nickname.trim() : '';
  const cleanNick = hasNickParam ? (trimmedNick && trimmedNick !== charKey ? trimmedNick : '') : undefined;
  const cleanAvatar = typeof avatar === 'string' && avatar.trim() ? avatar.trim() : '';
  const cleanUnlockMode =
    unlockMode === 'story' || unlockMode === 'always'
      ? normalizeCustomUnlockMode(unlockMode)
      : undefined;

  const applyPatch = (base) => {
    const next = {
      ...base,
      gender: cleanGender,
      signature: cleanSig,
      regions: cleanRegions,
    };
    if (cleanAvatar) next.avatar = cleanAvatar;
    if (cleanUnlockMode) next.unlockMode = cleanUnlockMode;
    if (cleanNick !== undefined) {
      if (cleanNick) next.nickname = cleanNick;
      else delete next.nickname;
    }
    return next;
  };

  if (FEIXUN_DB.characters[charKey]) {
    FEIXUN_DB.characters[charKey] = applyPatch(FEIXUN_DB.characters[charKey]);
  }
  for (const scope of ['chat', 'global']) {
    try {
      const map = { ...(apiGetVariables({ type: scope })?.fx_custom_chars || {}) };
      if (map[charKey]) {
        map[charKey] = applyPatch(map[charKey]);
        await apiInsertOrAssignVariables({ fx_custom_chars: map }, { type: scope });
      }
    } catch { /* ignore */ }
  }

  if (cleanUnlockMode === 'story') {
    try {
      const chatVars = apiGetVariables({ type: 'chat' }) || {};
      const notified = Array.isArray(chatVars.fx_notified_contacts) ? chatVars.fx_notified_contacts : null;
      if (notified && notified.includes(charKey)) {
        const statData = readMvuSnapshot().statData;
        const contactVal = getMvuRoleEntry(statData?.['角色'], charKey, statData)?.['联系方式'];
        const hasLogs = (getFeixunLogs()?.[charKey] || []).length > 0;
        const isForced = Array.isArray(chatVars.fx_forced_unlocks) && chatVars.fx_forced_unlocks.includes(charKey);
        if (contactVal !== true && !hasLogs && !isForced) {
          await apiInsertOrAssignVariables(
            { fx_notified_contacts: notified.filter((k) => k !== charKey) },
            { type: 'chat' }
          );
        }
      }
    } catch { /* ignore */ }
  }
}
