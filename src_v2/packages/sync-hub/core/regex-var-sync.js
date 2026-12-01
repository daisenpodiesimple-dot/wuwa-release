/**
 * @file regex-var-sync.js
 * @description 全量官方正则静默同步器（保留玩家本地 `enabled` 开关与自建正则）与 `变量结构` 脚本同步器
 */

import {
  ASSET_TIMEOUT_MS,
  STORAGE_KEYS,
  VAR_SCHEMA_SCRIPT_ID,
  VAR_SCHEMA_SCRIPT_NAME,
} from '../data/constants.js';
import {
  computeSha256Hex,
  fetchJsonWithTimeout,
  fetchTextWithTimeout,
  resolveRemoteUrl,
} from './codec-verify.js';
import {
  isCharRegexEnabled,
  readCharRegexes,
  readSyncStorage,
  toast,
  updateCharRegexes,
  updateCharScriptTrees,
  writeSyncStorage,
} from './host-bridge.js';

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
    trim_strings: Array.isArray(item.trim_strings) ? item.trim_strings : [],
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
  // 防呆：属于当前仍在使用的官方正则绝不删除
  if ((exId && activeIds.has(exId)) || (exName && activeNames.has(exName))) {
    return false;
  }
  return removedList.some(
    (rule) => (rule.id && exId && rule.id === exId) || (rule.script_name && exName && rule.script_name === exName)
  );
}

function isSameRegexCore(existing, target) {
  if (!existing) return false;
  return (
    existing.script_name === target.script_name &&
    existing.find_regex === target.find_regex &&
    existing.replace_string === target.replace_string &&
    Boolean(existing.run_on_edit) === Boolean(target.run_on_edit) &&
    (existing.min_depth ?? null) === (target.min_depth ?? null) &&
    (existing.max_depth ?? null) === (target.max_depth ?? null) &&
    Boolean(existing.source?.user_input) === Boolean(target.source.user_input) &&
    Boolean(existing.source?.ai_output) === Boolean(target.source.ai_output) &&
    Boolean(existing.destination?.display) === Boolean(target.destination.display) &&
    Boolean(existing.destination?.prompt) === Boolean(target.destination.prompt)
  );
}

/**
 * 静默检查并更新角色卡局部官方正则
 * @param {{ hash?: string, url?: string, count?: number } | null | undefined} regexMeta
 * @param {{ force?: boolean }} [options]
 * @returns {Promise<{ updated: boolean, changedCount: number, skippedReason?: string }>}
 */
export async function syncManagedRegexes(regexMeta, options = {}) {
  if (!regexMeta || !regexMeta.url) {
    return { updated: false, changedCount: 0, skippedReason: 'no-meta' };
  }
  if (!isCharRegexEnabled()) {
    return { updated: false, changedCount: 0, skippedReason: 'char-regex-disabled' };
  }

  const force = Boolean(options.force);
  const savedHash = readSyncStorage(STORAGE_KEYS.REGEX_HASH);
  const currentSnapshot = readCharRegexes();
  if (!Array.isArray(currentSnapshot)) {
    return { updated: false, changedCount: 0, skippedReason: 'api-unavailable' };
  }

  // 若本地记录哈希与云端一致且当前卡内正则齐全，0 流量直接跳过
  const minExpectedCount = Math.max(3, Number(regexMeta.count || 0));
  if (!force && regexMeta.hash && savedHash === regexMeta.hash && currentSnapshot.length >= minExpectedCount) {
    return { updated: false, changedCount: 0, skippedReason: 'hash-matched' };
  }

  const manifestUrl = resolveRemoteUrl(regexMeta.url, true);
  const manifest = await fetchJsonWithTimeout(manifestUrl, ASSET_TIMEOUT_MS, { noStore: true });
  if (!manifest || manifest.schema !== 'wuwa-regex-sync/v2' || !Array.isArray(manifest.items)) {
    throw new Error('云端 regex-manifest.json 结构不合法');
  }

  const normalizedItems = manifest.items.map(normalizeManifestRegexItem).filter((x) => x.id && x.script_name);
  const removedList = (Array.isArray(manifest.removed) ? manifest.removed : [])
    .map(normalizeRemovedRegexItem)
    .filter(Boolean);
  const activeIds = new Set(normalizedItems.map((x) => x.id));
  const activeNames = new Set(normalizedItems.map((x) => x.script_name));

  // 先做内存脏检查：若当前角色卡内全部官方正则已 100% 一致且无待清理的废弃正则，免调更新避免刷新楼层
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
    if (regexMeta.hash) writeSyncStorage(STORAGE_KEYS.REGEX_HASH, regexMeta.hash);
    return { updated: false, changedCount: 0, skippedReason: 'already-identical' };
  }

  let appliedCount = 0;
  let removedCount = 0;
  await updateCharRegexes((regexList) => {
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
          // 核心铁律：100% 保留玩家本地已有的正则启用/禁用开关偏好
          enabled: target.preserveUserToggle ? Boolean(existing.enabled) : cleanTarget.enabled,
        };
      } else {
        appliedCount++;
        nextList.push(cleanTarget);
      }
    }

    return nextList;
  });

  const totalChanged = appliedCount + removedCount;
  if (regexMeta.hash) {
    writeSyncStorage(STORAGE_KEYS.REGEX_HASH, regexMeta.hash);
  }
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

/**
 * 同步角色卡内 `变量结构` Zod Schema 脚本（仅当哈希变动且内容确实不同时写入）
 * @param {{ scriptId?: string, hash?: string, url?: string } | null | undefined} varMeta
 * @param {{ force?: boolean }} [options]
 * @returns {Promise<boolean>}
 */
export async function syncVarSchemaIfNeeded(varMeta, options = {}) {
  if (!varMeta || !varMeta.url || !varMeta.hash) return false;
  const force = Boolean(options.force);
  const savedHash = readSyncStorage(STORAGE_KEYS.VAR_SCHEMA_HASH);
  if (!force && savedHash === varMeta.hash) return false;

  const code = await fetchTextWithTimeout(resolveRemoteUrl(varMeta.url, false), ASSET_TIMEOUT_MS);
  if (!code || code.length < 200) {
    throw new Error('云端变量结构脚本内容为空或残缺');
  }
  const actualHash = await computeSha256Hex(code);
  if (actualHash && actualHash !== varMeta.hash) {
    throw new Error('云端变量结构脚本 SHA-256 校验未通过');
  }

  const targetId = varMeta.scriptId || VAR_SCHEMA_SCRIPT_ID;
  let changed = false;

  await updateCharScriptTrees((trees) => {
    if (!Array.isArray(trees)) return trees;
    return trees.map((node) => {
      if (node?.type === 'script' && (node.id === targetId || node.name === VAR_SCHEMA_SCRIPT_NAME)) {
        if (node.content !== code) {
          changed = true;
          return { ...node, content: code };
        }
      }
      return node;
    });
  });

  writeSyncStorage(STORAGE_KEYS.VAR_SCHEMA_HASH, varMeta.hash);
  return changed;
}
