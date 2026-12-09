/**
 * @file script-tree-sync.js
 * @description 角色卡官方酒馆助手脚本树自动同步器（支持安全新增、增量更新、按废弃名单精准清理与角色隔离缓存）
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { ASSET_TIMEOUT_MS, STORAGE_KEYS } from '../data/constants.js';
import { fetchJsonWithTimeout, resolveRemoteUrl } from './codec-verify.js';
import {
  computeFastDigest,
  getCharStorageKey,
  getCurrentCharIdentity,
  getHostWin,
  isSameCharIdentity,
  readSyncStorage,
  toast,
  writeSyncStorage,
} from './host-env.js';
import { readCharScriptTrees, updateCharScriptTrees } from './tavern-api.js';

const normalizeLf = (str) => String(str ?? '').replace(/\r\n/g, '\n');

function normalizeButtonSpec(button) {
  const src = button && typeof button === 'object' ? button : {};
  const list = Array.isArray(src.buttons)
    ? src.buttons
        .filter((b) => b && typeof b === 'object')
        .map((b) => ({ name: String(b.name || ''), visible: Boolean(b.visible) }))
    : [];
  return { enabled: src.enabled !== false, buttons: list };
}

function normalizeManifestScriptItem(item) {
  if (!item || typeof item !== 'object') return null;
  const id = String(item.id || '').trim();
  const name = String(item.name || '').trim();
  if (!id || !name) return null;

  return {
    type: 'script',
    id,
    name,
    enabled: item.enabled !== false,
    content: normalizeLf(item.content || ''),
    info: String(item.info ?? ''),
    button: normalizeButtonSpec(item.button),
    data: item.data && typeof item.data === 'object' && !Array.isArray(item.data) ? item.data : {},
    export_with: {
      data: item.export_with?.data !== false,
      button: item.export_with?.button !== false,
    },
    preserveUserToggle: item.preserveUserToggle !== false,
  };
}

function normalizeRemovedScriptItem(entry) {
  if (typeof entry === 'string') {
    const id = entry.trim();
    return id ? { id, name: '', runtimeKey: '' } : null;
  }
  if (!entry || typeof entry !== 'object') return null;
  const id = String(entry.id || '').trim();
  const name = String(entry.name || '').trim();
  const runtimeKey = String(entry.runtimeKey || '').trim();
  if (!id && !name) return null;
  return { id, name, runtimeKey };
}

function flattenScriptNodes(trees, out = []) {
  if (!Array.isArray(trees)) return out;
  for (const node of trees) {
    if (!node || typeof node !== 'object') continue;
    if (node.type === 'folder' && Array.isArray(node.scripts)) {
      flattenScriptNodes(node.scripts, out);
    } else if (node.type === 'script') {
      out.push(node);
    }
  }
  return out;
}

function isSameButtons(a, b) {
  const na = normalizeButtonSpec(a);
  const nb = normalizeButtonSpec(b);
  if (na.enabled !== nb.enabled || na.buttons.length !== nb.buttons.length) return false;
  for (let i = 0; i < na.buttons.length; i++) {
    if (na.buttons[i].name !== nb.buttons[i].name || na.buttons[i].visible !== nb.buttons[i].visible) {
      return false;
    }
  }
  return true;
}

function isSameScriptCore(existing, target) {
  if (!existing || existing.type !== 'script') return false;
  return (
    String(existing.name || '') === target.name &&
    normalizeLf(existing.content || '') === target.content &&
    String(existing.info ?? '') === target.info &&
    isSameButtons(existing.button, target.button)
  );
}

function buildScriptTreeSnapshotSig(flatScripts) {
  const rows = (Array.isArray(flatScripts) ? flatScripts : [])
    .map((s) => {
      const btn = normalizeButtonSpec(s?.button);
      const btnText = btn.buttons.map((b) => `${b.name}:${b.visible ? 1 : 0}`).join(',');
      return [
        String(s?.id || ''),
        String(s?.name || ''),
        normalizeLf(s?.content || ''),
        String(s?.info ?? ''),
        `${btn.enabled ? 1 : 0}[${btnText}]`,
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
    // ignore non-JSON legacy format
  }
  return null;
}

function writeScopedHashRecord(storageKey, hash, trees) {
  if (!storageKey || !hash) return;
  const sig = buildScriptTreeSnapshotSig(flattenScriptNodes(trees));
  writeSyncStorage(storageKey, JSON.stringify({ hash, sig }));
}

function findRemovedRule(existing, removedList, activeIds, activeNames) {
  if (!existing || existing.type !== 'script' || !removedList.length) return null;
  const exId = String(existing.id || '').trim();
  const exName = String(existing.name || '').trim();
  if ((exId && activeIds.has(exId)) || (exName && activeNames.has(exName))) {
    return null;
  }
  return (
    removedList.find(
      (rule) => (rule.id && exId && rule.id === exId) || (rule.name && exName && rule.name === exName)
    ) || null
  );
}

function teardownRemovedRuntimes(runtimeKeys) {
  if (!runtimeKeys.length) return;
  const hostWin = getHostWin();
  const registryKey = ALLOWED_GLOBAL_KEYS.WUWA_V2_RUNTIME;
  const registries = [hostWin?.[registryKey], globalThis[registryKey]].filter(
    (reg) => reg && typeof reg === 'object'
  );
  for (const key of runtimeKeys) {
    for (const reg of registries) {
      const inst = reg[key];
      if (inst && typeof inst.teardown === 'function') {
        try {
          inst.teardown();
        } catch {
          // ignore
        }
      }
      try {
        delete reg[key];
      } catch {
        // ignore
      }
    }
  }
}

/**
 * 静默同步角色卡受管酒馆助手脚本树（保留玩家开关、脚本 data 与自建脚本/文件夹）
 * @param {{ hash?: string, url?: string, count?: number } | null | undefined} scriptTreesMeta
 * @param {{ force?: boolean, manual?: boolean }} [options]
 */
export async function syncManagedScriptTrees(scriptTreesMeta, options = {}) {
  if (!scriptTreesMeta || !scriptTreesMeta.url) {
    return { updated: false, addedCount: 0, updatedCount: 0, removedCount: 0, skippedReason: 'no-meta' };
  }

  const currentSnapshot = readCharScriptTrees();
  if (!Array.isArray(currentSnapshot)) {
    return { updated: false, addedCount: 0, updatedCount: 0, removedCount: 0, skippedReason: 'api-unavailable' };
  }

  const force = Boolean(options.force);
  const beforeChar = getCurrentCharIdentity();
  const charStorageKey = getCharStorageKey(STORAGE_KEYS.SCRIPT_TREES_HASH, beforeChar);
  const savedRec = readScopedHashRecord(charStorageKey);
  const flatCurrent = flattenScriptNodes(currentSnapshot);
  const currentSig = buildScriptTreeSnapshotSig(flatCurrent);
  const minExpectedCount = Math.max(1, Number(scriptTreesMeta.count || 0));

  if (
    !force &&
    scriptTreesMeta.hash &&
    savedRec &&
    savedRec.hash === scriptTreesMeta.hash &&
    savedRec.sig === currentSig &&
    flatCurrent.length >= minExpectedCount
  ) {
    return { updated: false, addedCount: 0, updatedCount: 0, removedCount: 0, skippedReason: 'hash-matched' };
  }

  const manifestUrl = resolveRemoteUrl(scriptTreesMeta.url, true);
  const manifest = await fetchJsonWithTimeout(manifestUrl, ASSET_TIMEOUT_MS, { noStore: true });
  if (!manifest || manifest.schema !== 'wuwa-script-trees-sync/v2' || !Array.isArray(manifest.items)) {
    throw new Error('云端 script-trees-manifest.json 结构不合法');
  }

  if (!isSameCharIdentity(beforeChar, getCurrentCharIdentity())) {
    return { updated: false, addedCount: 0, updatedCount: 0, removedCount: 0, skippedReason: 'char-changed' };
  }

  const normalizedItems = manifest.items.map(normalizeManifestScriptItem).filter(Boolean);
  const removedList = (Array.isArray(manifest.removed) ? manifest.removed : [])
    .map(normalizeRemovedScriptItem)
    .filter(Boolean);
  const activeIds = new Set(normalizedItems.map((x) => x.id));
  const activeNames = new Set(normalizedItems.map((x) => x.name));

  let preAdd = 0;
  let preUpdate = 0;
  for (const target of normalizedItems) {
    const match =
      flatCurrent.find((s) => s.id === target.id) ||
      flatCurrent.find((s) => s.name === target.name);
    if (!match) preAdd++;
    else if (!isSameScriptCore(match, target)) preUpdate++;
  }
  const preRemove = flatCurrent.filter((s) => findRemovedRule(s, removedList, activeIds, activeNames)).length;

  if (preAdd === 0 && preUpdate === 0 && preRemove === 0) {
    writeScopedHashRecord(charStorageKey, scriptTreesMeta.hash, currentSnapshot);
    return { updated: false, addedCount: 0, updatedCount: 0, removedCount: 0, skippedReason: 'already-identical' };
  }

  const targetById = new Map(normalizedItems.map((t) => [t.id, t]));
  const targetByName = new Map(normalizedItems.map((t) => [t.name, t]));
  const matchedTargetIds = new Set();
  const teardownKeys = [];
  let addedCount = 0;
  let updatedCount = 0;
  let removedCount = 0;

  const transformNodes = (list) => {
    const out = [];
    for (const node of list) {
      if (!node || typeof node !== 'object') continue;
      if (node.type === 'folder' && Array.isArray(node.scripts)) {
        out.push({ ...node, scripts: transformNodes(node.scripts) });
        continue;
      }
      if (node.type !== 'script') {
        out.push(node);
        continue;
      }

      const removedRule = findRemovedRule(node, removedList, activeIds, activeNames);
      if (removedRule) {
        removedCount++;
        if (removedRule.runtimeKey) teardownKeys.push(removedRule.runtimeKey);
        continue;
      }

      const target = targetById.get(String(node.id || '').trim()) || targetByName.get(String(node.name || '').trim());
      if (target && !matchedTargetIds.has(target.id)) {
        matchedTargetIds.add(target.id);
        if (!isSameScriptCore(node, target)) {
          updatedCount++;
          out.push({
            ...node,
            id: target.id,
            name: target.name,
            content: target.content,
            info: target.info,
            button: target.button,
            export_with: target.export_with,
            enabled: target.preserveUserToggle ? Boolean(node.enabled) : target.enabled,
            data: node.data && typeof node.data === 'object' ? node.data : target.data,
          });
        } else {
          out.push(node);
        }
        continue;
      }

      out.push(node);
    }
    return out;
  };

  if (!isSameCharIdentity(beforeChar, getCurrentCharIdentity())) {
    return { updated: false, addedCount: 0, updatedCount: 0, removedCount: 0, skippedReason: 'char-changed' };
  }

  let abortedByCharSwitch = false;
  let finalTreesSnapshot = currentSnapshot;
  await updateCharScriptTrees((trees) => {
    if (!isSameCharIdentity(beforeChar, getCurrentCharIdentity())) {
      abortedByCharSwitch = true;
      return trees;
    }
    const nextTrees = transformNodes(Array.isArray(trees) ? trees : []);
    for (const target of normalizedItems) {
      if (matchedTargetIds.has(target.id)) continue;
      addedCount++;
      nextTrees.push({
        type: 'script',
        id: target.id,
        name: target.name,
        enabled: target.enabled,
        content: target.content,
        info: target.info,
        button: target.button,
        data: target.data,
        export_with: target.export_with,
      });
    }
    finalTreesSnapshot = nextTrees;
    return nextTrees;
  });

  if (abortedByCharSwitch) {
    return { updated: false, addedCount: 0, updatedCount: 0, removedCount: 0, skippedReason: 'char-changed' };
  }

  teardownRemovedRuntimes(teardownKeys);

  const totalChanged = addedCount + updatedCount + removedCount;
  writeScopedHashRecord(charStorageKey, scriptTreesMeta.hash, finalTreesSnapshot);
  if (options.manual && totalChanged > 0) {
    const parts = [];
    if (addedCount > 0) parts.push(`新增 ${addedCount} 个`);
    if (updatedCount > 0) parts.push(`更新 ${updatedCount} 个`);
    if (removedCount > 0) parts.push(`移除 ${removedCount} 个`);
    toast('success', `角色脚本同步完成：${parts.join('，')}`);
  }
  return { updated: totalChanged > 0, addedCount, updatedCount, removedCount };
}
