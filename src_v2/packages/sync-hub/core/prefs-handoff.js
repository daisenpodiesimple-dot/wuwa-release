/**
 * @file prefs-handoff.js
 * @description 同步偏好管理、更新日志懒加载缓存、热更结果摘要与自身热重载交接编排
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import {
  HANDOFF_TTL_MS,
  MANIFEST_TIMEOUT_MS,
  RELEASE_MANIFEST_URL,
  STORAGE_KEYS,
} from '../data/constants.js';
import { buildChangelogPopupContent, MUTE_CHECKBOX_ID } from '../ui/popup-html.js';
import { fetchJsonWithTimeout, fetchTextWithTimeout, resolveRemoteUrl } from './codec-verify.js';
import {
  computeFastDigest,
  dispatchSyncPrefsChangedEvent,
  getCurrentCharIdentity,
  isSameCharIdentity,
  readSyncStorage,
  toast,
  writeSyncStorage,
} from './host-env.js';
import { showChangelogPopup, showSyncConfirmPopup } from './tavern-api.js';

const SCRIPT_DISPLAY_FALLBACK = {
  var_schema: '变量结构',
  plot_logic: '剧情控制台',
  worldbook_ctrl: '世界书控制',
  feixun: '终端',
  status_bar: '浪潮状态栏',
  sync_hub: '云端同步',
};

export function collectBootUpdatedScripts(hostWin) {
  const metaMap =
    (hostWin && hostWin[ALLOWED_GLOBAL_KEYS.WUWA_HOT_UPDATE_META]) ||
    globalThis[ALLOWED_GLOBAL_KEYS.WUWA_HOT_UPDATE_META] ||
    null;
  if (!metaMap || typeof metaMap !== 'object') return [];

  const updated = [];
  for (const [key, item] of Object.entries(metaMap)) {
    if (!item || typeof item !== 'object') continue;
    if (item.loadMode === 'updated' && !item.autoNotified) {
      item.autoNotified = true;
      updated.push(String(item.displayName || SCRIPT_DISPLAY_FALLBACK[key] || key));
    }
  }
  return updated;
}

export function hasHotUpdateCheckers(hostWin) {
  const checkers =
    (hostWin && hostWin[ALLOWED_GLOBAL_KEYS.WUWA_HOT_UPDATE_CHECKERS]) ||
    globalThis[ALLOWED_GLOBAL_KEYS.WUWA_HOT_UPDATE_CHECKERS] ||
    null;
  return Boolean(checkers && typeof checkers === 'object' && Object.keys(checkers).length > 0);
}

export async function confirmManualWhenAutoDisabled() {
  const confirmHtml =
    '<div style="text-align:left;line-height:1.65;font-size:14px;">' +
    '<div style="font-weight:600;margin-bottom:8px;">当前已关闭自动更新</div>' +
    '<div>手动检查更新可能会覆盖你自行修改过的官方脚本与正则，确定要继续更新吗？</div>' +
    '</div>';
  const confirmPlain =
    '当前已关闭自动更新。手动检查更新可能会覆盖你自行修改过的官方脚本与正则，确定要继续更新吗？';
  return await showSyncConfirmPopup(confirmHtml, confirmPlain, {
    okText: '继续更新',
    cancelText: '取消',
  });
}

export function computeChangelogSig(manifest, changelogText = '') {
  const remoteHash = String(manifest?.changelogHash || '').trim();
  if (remoteHash) return remoteHash;
  const cleanText = String(changelogText || '').trim();
  return cleanText ? `txt:${computeFastDigest(cleanText)}` : '';
}

export function createPrefsHandoffManager(options = {}) {
  const isLocalDevMode = Boolean(options?.isLocalDevMode);
  const devChangelog = String(options?.devChangelog || '').trim();
  const devVersionLabel = String(options?.devVersionLabel || '').trim().replace(/^丨+/, '');

  let cachedChangelog = isLocalDevMode ? devChangelog : readSyncStorage(STORAGE_KEYS.CACHED_CHANGELOG) || '';
  let cachedChangelogHash = isLocalDevMode ? '' : readSyncStorage(STORAGE_KEYS.CACHED_CHANGELOG_HASH) || '';
  let cachedVersionLabel = isLocalDevMode
    ? devVersionLabel
    : (readSyncStorage(STORAGE_KEYS.CACHED_VERSION_LABEL) || '').replace(/^丨+/, '');

  const isAutoUpdateEnabled = () =>
    isLocalDevMode ? false : readSyncStorage(STORAGE_KEYS.AUTO_UPDATE_DISABLED) !== '1';
  const isAutoChangelogEnabled = () =>
    isLocalDevMode ? false : readSyncStorage(STORAGE_KEYS.SILENT_AUTO_CHANGELOG) !== '1';

  function emitPrefsChanged() {
    dispatchSyncPrefsChangedEvent({
      autoUpdateEnabled: isAutoUpdateEnabled(),
      autoChangelogEnabled: isAutoChangelogEnabled(),
    });
  }

  function setAutoUpdateEnabled(enabled) {
    if (isLocalDevMode) return;
    writeSyncStorage(STORAGE_KEYS.AUTO_UPDATE_DISABLED, enabled ? '' : '1');
    emitPrefsChanged();
  }

  function setAutoChangelogEnabled(enabled) {
    if (isLocalDevMode) return;
    writeSyncStorage(STORAGE_KEYS.SILENT_AUTO_CHANGELOG, enabled ? '' : '1');
    emitPrefsChanged();
  }

  function getLatestVersionInfo() {
    return { versionLabel: cachedVersionLabel || '', hasChangelog: Boolean(cachedChangelog) };
  }

  function cacheChangelog(text, hash = '') {
    const clean = String(text || '').trim();
    if (!clean) return;
    cachedChangelog = clean;
    writeSyncStorage(STORAGE_KEYS.CACHED_CHANGELOG, clean);
    cachedChangelogHash = String(hash || '').trim();
    writeSyncStorage(STORAGE_KEYS.CACHED_CHANGELOG_HASH, cachedChangelogHash);
  }

  async function fetchReleaseManifest() {
    const manifest = await fetchJsonWithTimeout(resolveRemoteUrl(RELEASE_MANIFEST_URL, true), MANIFEST_TIMEOUT_MS, {
      noStore: true,
    });
    if (!manifest || manifest.schema !== 'wuwa-release-sync/v2') {
      throw new Error('清单格式错误');
    }

    const inlineText = String(manifest.changelog || manifest.worldbook?.changelog || '').trim();
    if (inlineText) cacheChangelog(inlineText, String(manifest.changelogHash || '').trim());

    const verLabel = String(manifest.worldbook?.versionLabel || '').trim().replace(/^丨+/, '');
    if (verLabel) {
      cachedVersionLabel = verLabel;
      writeSyncStorage(STORAGE_KEYS.CACHED_VERSION_LABEL, verLabel);
    }
    return manifest;
  }

  async function resolveChangelogText(manifest) {
    const inlineText = String(manifest?.changelog || manifest?.worldbook?.changelog || '').trim();
    if (inlineText) {
      cacheChangelog(inlineText, String(manifest?.changelogHash || '').trim());
      return inlineText;
    }

    const remoteUrl = String(manifest?.changelogUrl || '').trim();
    const remoteHash = String(manifest?.changelogHash || '').trim();
    if (cachedChangelog && remoteHash && cachedChangelogHash === remoteHash) {
      return cachedChangelog;
    }
    if (remoteUrl) {
      try {
        const fetched = await fetchTextWithTimeout(resolveRemoteUrl(remoteUrl, !remoteHash), MANIFEST_TIMEOUT_MS, {
          noStore: !remoteHash,
        });
        if (String(fetched || '').trim()) {
          cacheChangelog(fetched, remoteHash);
          return cachedChangelog;
        }
      } catch {
        // 网络失败时静默回退本地缓存日志
      }
    }
    return cachedChangelog;
  }

  function createHandoffState({ manual, updatedNames }) {
    return {
      manual: Boolean(manual),
      phase: 'worldbook-only',
      updatedNames: Array.from(new Set(updatedNames)),
      at: Date.now(),
      charIdentity: getCurrentCharIdentity(),
    };
  }

  function consumeHandoffState(sharedLock) {
    const handoff = sharedLock?.handoffState;
    if (!handoff || typeof handoff !== 'object') return null;

    const handoffAt = Number(handoff.at);
    const handoffAge = Number.isFinite(handoffAt) ? Date.now() - handoffAt : Infinity;
    const isFresh = Number.isFinite(handoffAge) && handoffAge < HANDOFF_TTL_MS;
    const isSameChar = isFresh && isSameCharIdentity(handoff.charIdentity, getCurrentCharIdentity());

    sharedLock.handoffState = null;
    if (isSameChar) {
      sharedLock.syncing = false;
      sharedLock.syncingAt = 0;
      return {
        manual: Boolean(handoff.manual),
        phase: handoff.phase === 'worldbook-only' ? 'worldbook-only' : 'full',
        updatedNames: Array.isArray(handoff.updatedNames) ? handoff.updatedNames : [],
      };
    }
    if ((isFresh && !isSameChar) || (sharedLock.syncing && sharedLock.syncingAt && Number.isFinite(handoffAt) && sharedLock.syncingAt <= handoffAt + 1000)) {
      sharedLock.syncing = false;
      sharedLock.syncingAt = 0;
    }
    return null;
  }

  async function notifySyncOutcome({ manual, manifest, uniqueUpdated, wbRes, shouldSkipRegexForScriptTree, skipBlockReason }) {
    if (wbRes.status === 'auto-installed') return;
    if (uniqueUpdated.length > 0) {
      if (!manual && !isAutoChangelogEnabled()) return;
      const fullChangelog = await resolveChangelogText(manifest);
      const changelogSig = fullChangelog ? computeChangelogSig({ changelogHash: cachedChangelogHash }, fullChangelog) : '';
      if (!manual && changelogSig && readSyncStorage(STORAGE_KEYS.SEEN_CHANGELOG_SIG) === changelogSig) {
        return;
      }
      const { html, plainText } = buildChangelogPopupContent({
        title: manual ? '已更新至最新版本' : '已自动更新',
        summaryText: `本次更新：${uniqueUpdated.join('、')}`,
        changelog: fullChangelog,
        showMuteCheckbox: !manual,
      });
      const shown = await showChangelogPopup(html, plainText, {
        okText: '知道了',
        muteCheckboxId: !manual ? MUTE_CHECKBOX_ID : '',
        onMuteChange: !manual ? (muted) => setAutoChangelogEnabled(!muted) : null,
      });
      if (shown && changelogSig) {
        writeSyncStorage(STORAGE_KEYS.SEEN_CHANGELOG_SIG, changelogSig);
      }
      return;
    }
    if (!manual) return;
    if (shouldSkipRegexForScriptTree && skipBlockReason === 'failed') {
      toast('warning', '角色脚本同步失败，已跳过正则更新以保留旧版状态栏');
    } else if (shouldSkipRegexForScriptTree && skipBlockReason === 'api-unavailable') {
      toast('warning', '当前酒馆助手缺少脚本管理接口，已跳过脚本与正则同步以保留原有状态栏');
    } else if (wbRes.status === 'up-to-date' || wbRes.status === 'rebound-up-to-date') {
      toast('success', '当前已是最新版本');
    }
  }

  async function openChangelogViewer(isDisposed) {
    if (isDisposed()) return;
    if (isLocalDevMode) {
      const { html, plainText } = buildChangelogPopupContent({
        title: '更新日志',
        changelog: devChangelog || '本地测试模式下暂无更新日志',
        showMuteCheckbox: false,
      });
      await showChangelogPopup(html, plainText, { okText: '关闭' });
      return;
    }
    let text = getLatestVersionInfo().hasChangelog ? await resolveChangelogText(null) : '';
    try {
      text = await resolveChangelogText(await fetchReleaseManifest());
    } catch {
      // 网络失败时静默回退本地缓存日志
    }
    const { html, plainText } = buildChangelogPopupContent({
      title: '更新日志',
      changelog: text || '暂无更新日志',
      showMuteCheckbox: false,
    });
    const seenSig = text ? computeChangelogSig({ changelogHash: cachedChangelogHash }, text) : '';
    const shown = await showChangelogPopup(html, plainText, { okText: '关闭' });
    if (shown && seenSig) {
      writeSyncStorage(STORAGE_KEYS.SEEN_CHANGELOG_SIG, seenSig);
    }
  }

  return {
    isAutoUpdateEnabled,
    setAutoUpdateEnabled,
    isAutoChangelogEnabled,
    setAutoChangelogEnabled,
    getLatestVersionInfo,
    fetchReleaseManifest,
    resolveChangelogText,
    createHandoffState,
    consumeHandoffState,
    notifySyncOutcome,
    openChangelogViewer,
  };
}
