/**
 * @file worldbook-merge.js
 * @description 世界书云端升级三方智能合并（3-way baseline，基于官方云端校验快照）：
 * - 官方基线仅来自经 SHA-256 校验的云端官方世界书，绝不把玩家本地世界书写入官方基线
 * - 条目指纹覆盖正文与关键配置（enabled/strategy/position/probability/recursion/effect）
 * - 玩家自定义新增条目：保留原开关状态继承；若与新版官方新增条目同名撞车则保留为 `原条目名_自定义`
 * - 玩家修改过的官方条目（以及首次无基线时的同名差异条目）：主条目采用新版，本地版备份为 `原条目名_原版本号`（默认关闭）
 */

import { STORAGE_KEYS, WORLDBOOK_META_ENTRY_NAME } from '../data/constants.js';
import { readSyncStorage, writeSyncStorage } from './host-env.js';

export const BASELINE_SCHEMA_VERSION = 2;
const MAX_BASELINE_BOOKS = 2;

function fnv1aDualHex(str) {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + (h2 >>> 0).toString(16).padStart(8, '0');
}

function stableStringify(val) {
  if (val === null || val === undefined) return 'null';
  if (typeof val !== 'object') return JSON.stringify(val);
  if (Array.isArray(val)) return `[${val.map((item) => stableStringify(item)).join(',')}]`;
  const keys = Object.keys(val).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(val[k])}`).join(',')}}`;
}

/** 计算条目正文的归一化十六进制指纹 */
export function hashEntryContent(content) {
  return fnv1aDualHex(String(content ?? '').replace(/\r\n/g, '\n'));
}

/** 计算条目完整有效配置的稳定指纹（覆盖正文与关键配置，忽略 uid 与 extra） */
export function hashEntrySnapshot(entry) {
  const src = entry && typeof entry === 'object' ? entry : {};
  const canonical = {
    content: String(src.content ?? '').replace(/\r\n/g, '\n'),
    enabled: Boolean(src.enabled),
    strategy: src.strategy ?? null,
    position: src.position ?? null,
    probability: src.probability ?? null,
    recursion: src.recursion ?? null,
    effect: src.effect ?? null,
  };
  return fnv1aDualHex(stableStringify(canonical));
}

export function getEntryName(entry) {
  return String(entry?.name ?? entry?.comment ?? '').trim();
}

export function isMetaStampEntry(entry) {
  if (!entry || typeof entry !== 'object') return false;
  const name = getEntryName(entry);
  return name === WORLDBOOK_META_ENTRY_NAME || Boolean(entry.extra && entry.extra.wuwa_wb_meta);
}

export function isBackupEntry(entry) {
  return Boolean(entry && typeof entry === 'object' && entry.extra && entry.extra.wuwa_wb_backup);
}

export function normalizeVersionTag(versionLabel, build) {
  const cleaned = String(versionLabel || '').replace(/^[丨|\s]+/, '').trim();
  if (cleaned && cleaned !== '旧版本' && cleaned !== '旧版世界书' && cleaned !== '未安装') {
    return cleaned;
  }
  const b = Number(build);
  if (Number.isFinite(b) && b > 0) return `build${b}`;
  return '旧版';
}

function makeOccurrenceKey(name, occ) {
  return occ === 0 ? name : `${name}##${occ + 1}`;
}

export function buildOfficialEntryHashes(officialEntries) {
  const hashes = {};
  const counts = new Map();
  if (!Array.isArray(officialEntries)) return hashes;
  for (const entry of officialEntries) {
    if (!entry || typeof entry !== 'object') continue;
    if (isMetaStampEntry(entry) || isBackupEntry(entry)) continue;
    const name = getEntryName(entry);
    if (!name) continue;
    const occ = counts.get(name) || 0;
    counts.set(name, occ + 1);
    hashes[makeOccurrenceKey(name, occ)] = hashEntrySnapshot(entry);
  }
  return hashes;
}

function cloneEntry(entry) {
  return JSON.parse(JSON.stringify(entry));
}

function allocateUniqueName(baseName, usedNames) {
  if (!usedNames.has(baseName)) {
    usedNames.add(baseName);
    return baseName;
  }
  let idx = 2;
  while (usedNames.has(`${baseName}_${idx}`)) idx++;
  const finalName = `${baseName}_${idx}`;
  usedNames.add(finalName);
  return finalName;
}

function createDisabledBackupEntry(local, origName, verTag, uid, usedNames) {
  const backup = cloneEntry(local);
  backup.uid = uid;
  backup.name = allocateUniqueName(`${origName || '未命名条目'}_${verTag}`, usedNames);
  backup.enabled = false;
  backup.extra = {
    ...(backup.extra && typeof backup.extra === 'object' ? backup.extra : {}),
    wuwa_wb_backup: true,
    wuwa_wb_backup_source: origName,
    wuwa_wb_backup_version: verTag,
  };
  return backup;
}

export function hasValidBaselineForBuild(baseline, localBuild = 0) {
  if (!baseline || typeof baseline !== 'object' || baseline.schema !== BASELINE_SCHEMA_VERSION || !baseline.hashes || typeof baseline.hashes !== 'object') {
    return false;
  }
  const baseBuild = Number(baseline.build) || 0;
  const curBuild = Number(localBuild) || 0;
  return Boolean(!curBuild || !baseBuild || baseBuild === curBuild);
}

export function allocateUniqueWorldbookName(targetBook, localVerLabel, localBuild, existingNames = []) {
  const verTag = normalizeVersionTag(localVerLabel, localBuild);
  const base = `${String(targetBook || 'WuWa World Info MVU').trim()}_备份_${verTag}`;
  const used = new Set(Array.isArray(existingNames) ? existingNames : []);
  if (!used.has(base)) return base;
  let idx = 2;
  while (used.has(`${base}_${idx}`)) idx++;
  return `${base}_${idx}`;
}

/** 读取指定世界书的官方条目指纹基线（仅接受 schema v2） */
export function readWorldbookBaseline(bookName) {
  if (!bookName) return null;
  try {
    const raw = readSyncStorage(STORAGE_KEYS.WORLDBOOK_BASELINE);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    const rec = parsed && typeof parsed === 'object' ? parsed[bookName] : null;
    if (rec && typeof rec === 'object' && rec.schema === BASELINE_SCHEMA_VERSION && rec.hashes && typeof rec.hashes === 'object') {
      return rec;
    }
  } catch {
    // ignore malformed storage
  }
  return null;
}

/** 保存指定世界书的官方条目指纹基线（仅允许传入经 SHA-256 校验的云端官方条目） */
export function saveWorldbookBaseline(bookName, build, versionLabel, officialCloudEntries) {
  if (!bookName || !Array.isArray(officialCloudEntries) || officialCloudEntries.length === 0) return;
  try {
    let store = {};
    const raw = readSyncStorage(STORAGE_KEYS.WORLDBOOK_BASELINE);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) store = parsed;
    }
    store[bookName] = {
      schema: BASELINE_SCHEMA_VERSION,
      build: Number(build) || 0,
      versionLabel: String(versionLabel || ''),
      hashes: buildOfficialEntryHashes(officialCloudEntries),
      savedAt: Date.now(),
    };
    const keys = Object.keys(store);
    if (keys.length > MAX_BASELINE_BOOKS) {
      keys.sort((a, b) => (store[a]?.savedAt || 0) - (store[b]?.savedAt || 0)).slice(0, keys.length - MAX_BASELINE_BOOKS).forEach((k) => delete store[k]);
    }
    writeSyncStorage(STORAGE_KEYS.WORLDBOOK_BASELINE, JSON.stringify(store));
  } catch (err) {
    console.warn('[WuWa SyncHub] 写入世界书官方基线失败:', err);
  }
}

/**
 * 将本地世界书与云端新版世界书做三方智能合并
 * @param {{
 *   localEntries: Array<Record<string, any>> | null | undefined,
 *   cloudEntries: Array<Record<string, any>>,
 *   localBuild?: number,
 *   localVerLabel?: string,
 *   baseline?: { schema?: number, build?: number, versionLabel?: string, hashes?: Record<string, string> } | null
 * }} params
 */
export function mergeWorldbookEntries({ localEntries, cloudEntries, localBuild = 0, localVerLabel = '', baseline = null }) {
  const merged = cloudEntries.map((e) => cloneEntry(e));
  if (!Array.isArray(localEntries) || localEntries.length === 0) {
    return {
      mergedEntries: merged,
      stats: {
        cloudCount: cloudEntries.length,
        preservedCustom: 0,
        backedUpModified: 0,
        keptBackups: 0,
        hasBaseline: false,
        customNames: [],
        backedUpNames: [],
      },
    };
  }

  let maxUid = -1;
  for (const e of merged) {
    const u = Number(e?.uid);
    if (Number.isFinite(u) && u > maxUid) maxUid = u;
  }
  let nextUid = maxUid + 1;

  const cloudMap = new Map();
  const cloudCounts = new Map();
  const usedNames = new Set();
  for (const e of merged) {
    const name = getEntryName(e);
    if (!name) continue;
    usedNames.add(name);
    if (isMetaStampEntry(e)) continue;
    const occ = cloudCounts.get(name) || 0;
    cloudCounts.set(name, occ + 1);
    cloudMap.set(makeOccurrenceKey(name, occ), { entry: e, sig: hashEntrySnapshot(e) });
  }

  const hasBaseline = hasValidBaselineForBuild(baseline, localBuild);
  const baseHashes = hasBaseline ? baseline.hashes : null;
  const baseBuild = Number(baseline?.build) || 0;
  const curBuild = Number(localBuild) || 0;
  const verTag = normalizeVersionTag(localVerLabel || baseline?.versionLabel, curBuild || baseBuild);

  const customNames = [];
  const backedUpNames = [];
  let keptBackups = 0;

  const localCounts = new Map();
  for (const local of localEntries) {
    if (!local || typeof local !== 'object') continue;
    if (isMetaStampEntry(local)) continue;

    const origName = getEntryName(local);
    if (isBackupEntry(local)) {
      const copy = cloneEntry(local);
      copy.uid = nextUid++;
      copy.enabled = false;
      if (origName) copy.name = allocateUniqueName(origName, usedNames);
      merged.push(copy);
      keptBackups++;
      continue;
    }

    const occ = origName ? localCounts.get(origName) || 0 : 0;
    if (origName) localCounts.set(origName, occ + 1);
    const key = origName ? makeOccurrenceKey(origName, occ) : '';
    const localSig = hashEntrySnapshot(local);
    const cloudHit = key ? cloudMap.get(key) : null;
    const wasOfficial = Boolean(hasBaseline && key && Object.prototype.hasOwnProperty.call(baseHashes, key));

    if (cloudHit) {
      if (localSig === cloudHit.sig) continue;

      if (hasBaseline) {
        if (wasOfficial) {
          // 官方条目：仅当本地指纹偏离旧官方基线时，才视为玩家修改并备份
          if (localSig !== baseHashes[key]) {
            merged.push(createDisabledBackupEntry(local, origName, verTag, nextUid++, usedNames));
            backedUpNames.push(origName);
          }
        } else {
          // 本地条目不在旧官方基线中，却与新版官方新增条目同名撞车 → 保留为玩家自定义条目
          const custom = cloneEntry(local);
          custom.uid = nextUid++;
          custom.name = allocateUniqueName(`${origName || '未命名条目'}_自定义`, usedNames);
          custom.enabled = typeof local.enabled === 'boolean' ? local.enabled : true;
          merged.push(custom);
          customNames.push(origName || `未命名条目#${custom.uid}`);
        }
      } else {
        // 无旧官方基线（首次升级）：宁可保守备份为关闭状态，绝不静默丢弃玩家可能修改过的条目
        merged.push(createDisabledBackupEntry(local, origName, verTag, nextUid++, usedNames));
        backedUpNames.push(origName);
      }
      continue;
    }

    // 本地条目不在新版云端中：区分「官方已删除条目」与「玩家自定义新增条目」
    if (wasOfficial) {
      if (localSig !== baseHashes[key]) {
        merged.push(createDisabledBackupEntry(local, origName, verTag, nextUid++, usedNames));
        backedUpNames.push(origName);
      }
      continue;
    }

    // 玩家自定义新增条目：默认继承并保留玩家原有开关状态
    const custom = cloneEntry(local);
    custom.uid = nextUid++;
    if (origName) custom.name = allocateUniqueName(origName, usedNames);
    custom.enabled = typeof local.enabled === 'boolean' ? local.enabled : true;
    merged.push(custom);
    customNames.push(origName || `未命名条目#${custom.uid}`);
  }

  return {
    mergedEntries: merged,
    stats: {
      cloudCount: cloudEntries.length,
      preservedCustom: customNames.length,
      backedUpModified: backedUpNames.length,
      keptBackups,
      hasBaseline,
      customNames,
      backedUpNames,
    },
  };
}
