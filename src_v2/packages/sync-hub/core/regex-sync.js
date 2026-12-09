/**
 * @file regex-sync.js
 * @description 全量官方正则静默同步器（保留玩家本地 `enabled` 开关与自建正则，含切卡双锁与角色隔离缓存）
 */

import { ASSET_TIMEOUT_MS, STORAGE_KEYS } from '../data/constants.js';
import { fetchJsonWithTimeout, resolveRemoteUrl } from './codec-verify.js';
import {
  computeFastDigest,
  getCharStorageKey,
  getCurrentCharIdentity,
  isSameCharIdentity,
  readSyncStorage,
  toast,
  writeSyncStorage,
} from './host-env.js';
import { isCharRegexEnabled, readCharRegexes, updateCharRegexes } from './tavern-api.js';

function normalizeManifestRegexItem(item) {
  const source = item.source || {
    user_input: Array.isArray(item.placement) ? item.placement.includes(1) : false,
    ai_output: Array.isArray(item.placement) ? item.placement.includes(2) : true,
    slash_command: Array.isArray(item.placement) ? item.placement.includes(3) : false,
    world_info: Array.isArray(item.placement) ? item.placement.includes(5) : false,
  };
  const destination = item.destination || {
    display: item.markdownOnly !== false,
    prompt: Boolean(item.promptOnly),
  };
  const defaultEnabled =
    typeof item.enabled === 'boolean' ? item.enabled : !Boolean(item.disabled ?? item.defaultDisabled);

  return {
    id: String(item.id || item.managedId || ''),
    script_name: String(item.script_name || item.scriptName || ''),
    enabled: defaultEnabled,
    find_regex: String(item.find_regex ?? item.findRegex ?? ''),
    replace_string: String(item.replace_string ?? item.replaceString ?? ''),
    trim_strings: Array.isArray(item.trim_strings) ? item.trim_strings.map((s) => String(s ?? '')) : [],
    source: {
      user_input: Boolean(source.user_input),
      ai_output: Boolean(source.ai_output),
      slash_command: Boolean(source.slash_command),
      world_info: Boolean(source.world_info),
    },
    destination: {
      display: Boolean(destination.display),
      prompt: Boolean(destination.prompt),
    },
    run_on_edit: item.run_on_edit !== undefined ? Boolean(item.run_on_edit) : item.runOnEdit !== false,
    min_depth: item.min_depth ?? item.minDepth ?? null,
    max_depth: item.max_depth ?? item.maxDepth ?? null,
    preserveUserToggle: item.preserveUserDisabled !== false && item.preserveUserToggle !== false,
  };
}

function normalizeRemovedRegexItem(entry) {
  if (typeof entry === 'string') {
    const id = entry.trim();
    return id ? { id, script_name: '' } : null;
  }
  if (!entry || typeof entry !== 'object') return null;
  const id = String(entry.id || entry.managedId || '').trim();
  const script_name = String(entry.script_name || entry.scriptName || '').trim();
  if (!id && !script_name) return null;
  return { id, script_name };
}

function isMatchedRemovedRegex(existing, removedList, activeIds, activeNames) {
  if (!existing || !removedList.length) return false;
  const exId = String(existing.id || '').trim();
  const exName = String(existing.script_name || '').trim();
  if ((exId && activeIds.has(exId)) || (exName && activeNames.has(exName))) {
    return false;
  }
  return removedList.some(
    (rule) => (rule.id && exId && rule.id === exId) || (rule.script_name && exName && rule.script_name === exName)
  );
}

function isSameStringArray(a, b) {
  const listA = Array.isArray(a) ? a : [];
  const listB = Array.isArray(b) ? b : [];
  if (listA.length !== listB.length) return false;
  for (let i = 0; i < listA.length; i++) {
    if (String(listA[i] ?? '') !== String(listB[i] ?? '')) return false;
  }
  return true;
}

export function isSameRegexCore(existing, target) {
  if (!existing) return false;
  return (
    existing.script_name === target.script_name &&
    existing.find_regex === target.find_regex &&
    existing.replace_string === target.replace_string &&
    Boolean(existing.run_on_edit) === Boolean(target.run_on_edit) &&
    (existing.min_depth ?? null) === (target.min_depth ?? null) &&
    (existing.max_depth ?? null) === (target.max_depth ?? null) &&
    Boolean(existing.source?.user_input) === Boolean(target.source?.user_input) &&
    Boolean(existing.source?.ai_output) === Boolean(target.source?.ai_output) &&
    Boolean(existing.source?.slash_command) === Boolean(target.source?.slash_command) &&
    Boolean(existing.source?.world_info) === Boolean(target.source?.world_info) &&
    Boolean(existing.destination?.display) === Boolean(target.destination?.display) &&
    Boolean(existing.destination?.prompt) === Boolean(target.destination?.prompt) &&
    isSameStringArray(existing.trim_strings, target.trim_strings)
  );
}

function buildRegexSnapshotSig(list) {
  const rows = (Array.isArray(list) ? list : [])
    .map((r) => {
      const trims = Array.isArray(r?.trim_strings) ? r.trim_strings.map((s) => String(s ?? '')).join('\u0001') : '';
      return [
        String(r?.id || ''),
        String(r?.script_name || ''),
        String(r?.find_regex || ''),
        String(r?.replace_string || ''),
        Boolean(r?.source?.slash_command) ? '1' : '0',
        Boolean(r?.source?.world_info) ? '1' : '0',
        trims,
      ].join('|');
    })
    .sort()
    .join('\n');
  return computeFastDigest(rows);
}

function readScopedHashRecord(storageKey) {
  if (!storageKey) return null;
  const raw = readSyncStorage(storageKey);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw);
    if (parsed && typeof parsed.hash === 'string') return parsed;
  } catch {
    // 兼容忽略非 JSON 旧值，触发一次校准
  }
  return null;
}

function writeScopedHashRecord(storageKey, hash, list) {
  if (!storageKey || !hash) return;
  writeSyncStorage(storageKey, JSON.stringify({ hash, sig: buildRegexSnapshotSig(list) }));
}

/**
 * 静默检查并更新角色卡局部官方正则
 * @param {{ hash?: string, url?: string, count?: number } | null | undefined} regexMeta
 * @param {{ force?: boolean, manual?: boolean }} [options]
 * @returns {Promise<{ updated: boolean, changedCount: number, skippedReason?: string }>}
 */
export async function syncManagedRegexes(regexMeta, options = {}) {
  if (!regexMeta || !regexMeta.url) {
    return { updated: false, changedCount: 0, skippedReason: 'no-meta' };
  }
  if (!isCharRegexEnabled()) {
    return { updated: false, changedCount: 0, skippedReason: 'char-regex-disabled' };
  }

  const currentSnapshot = readCharRegexes();
  if (!Array.isArray(currentSnapshot)) {
    return { updated: false, changedCount: 0, skippedReason: 'api-unavailable' };
  }

  const force = Boolean(options.force);
  const beforeChar = getCurrentCharIdentity();
  const charStorageKey = getCharStorageKey(STORAGE_KEYS.REGEX_HASH, beforeChar);
  const savedRec = readScopedHashRecord(charStorageKey);
  const currentSig = buildRegexSnapshotSig(currentSnapshot);
  const minExpectedCount = Math.max(3, Number(regexMeta.count || 0));

  if (
    !force &&
    regexMeta.hash &&
    savedRec &&
    savedRec.hash === regexMeta.hash &&
    savedRec.sig === currentSig &&
    currentSnapshot.length >= minExpectedCount
  ) {
    return { updated: false, changedCount: 0, skippedReason: 'hash-matched' };
  }

  const manifestUrl = resolveRemoteUrl(regexMeta.url, true);
  const manifest = await fetchJsonWithTimeout(manifestUrl, ASSET_TIMEOUT_MS, { noStore: true });
  if (!manifest || manifest.schema !== 'wuwa-regex-sync/v2' || !Array.isArray(manifest.items)) {
    throw new Error('云端 regex-manifest.json 结构不合法');
  }

  if (!isSameCharIdentity(beforeChar, getCurrentCharIdentity())) {
    return { updated: false, changedCount: 0, skippedReason: 'char-changed' };
  }

  const normalizedItems = manifest.items.map(normalizeManifestRegexItem).filter((x) => x.id && x.script_name);
  const removedList = (Array.isArray(manifest.removed) ? manifest.removed : [])
    .map(normalizeRemovedRegexItem)
    .filter(Boolean);
  const activeIds = new Set(normalizedItems.map((x) => x.id));
  const activeNames = new Set(normalizedItems.map((x) => x.script_name));

  let preDiffCount = 0;
  for (const target of normalizedItems) {
    const match =
      currentSnapshot.find((r) => r.id === target.id) ||
      currentSnapshot.find((r) => r.script_name === target.script_name);
    if (!isSameRegexCore(match, target)) {
      preDiffCount++;
    }
  }
  const preRemoveCount = currentSnapshot.filter((r) =>
    isMatchedRemovedRegex(r, removedList, activeIds, activeNames)
  ).length;

  if (preDiffCount === 0 && preRemoveCount === 0) {
    writeScopedHashRecord(charStorageKey, regexMeta.hash, currentSnapshot);
    return { updated: false, changedCount: 0, skippedReason: 'already-identical' };
  }

  if (!isSameCharIdentity(beforeChar, getCurrentCharIdentity())) {
    return { updated: false, changedCount: 0, skippedReason: 'char-changed' };
  }

  let appliedCount = 0;
  let removedCount = 0;
  let abortedByCharSwitch = false;
  let finalListSnapshot = currentSnapshot;
  await updateCharRegexes((regexList) => {
    if (!isSameCharIdentity(beforeChar, getCurrentCharIdentity())) {
      abortedByCharSwitch = true;
      return regexList;
    }
    const sourceList = Array.isArray(regexList) ? regexList : [];
    const nextList = [];

    for (const item of sourceList) {
      if (isMatchedRemovedRegex(item, removedList, activeIds, activeNames)) {
        removedCount++;
        continue;
      }
      nextList.push(item);
    }

    for (const target of normalizedItems) {
      const idx = nextList.findIndex(
        (r) => r.id === target.id || (!r.id && r.script_name === target.script_name)
      );
      const fallbackIdx = idx >= 0 ? idx : nextList.findIndex((r) => r.script_name === target.script_name);

      const cleanTarget = {
        id: target.id,
        script_name: target.script_name,
        enabled: target.enabled,
        find_regex: target.find_regex,
        replace_string: target.replace_string,
        trim_strings: target.trim_strings,
        source: target.source,
        destination: target.destination,
        run_on_edit: target.run_on_edit,
        min_depth: target.min_depth,
        max_depth: target.max_depth,
      };

      if (fallbackIdx >= 0) {
        const existing = nextList[fallbackIdx];
        if (!isSameRegexCore(existing, target)) {
          appliedCount++;
        }
        nextList[fallbackIdx] = {
          ...existing,
          ...cleanTarget,
          enabled: target.preserveUserToggle ? Boolean(existing.enabled) : cleanTarget.enabled,
        };
      } else {
        appliedCount++;
        nextList.push(cleanTarget);
      }
    }

    finalListSnapshot = nextList;
    return nextList;
  });

  if (abortedByCharSwitch) {
    return { updated: false, changedCount: 0, skippedReason: 'char-changed' };
  }

  const totalChanged = appliedCount + removedCount;
  writeScopedHashRecord(charStorageKey, regexMeta.hash, finalListSnapshot);
  if (options.manual && totalChanged > 0) {
    if (appliedCount > 0 && removedCount > 0) {
      toast('success', `已更新 ${appliedCount} 条正则，清理 ${removedCount} 条废弃正则`);
    } else if (removedCount > 0) {
      toast('success', `已清理 ${removedCount} 条废弃正则`);
    } else {
      toast('success', `已更新 ${appliedCount} 条正则`);
    }
  }
  return { updated: totalChanged > 0, changedCount: totalChanged };
}
