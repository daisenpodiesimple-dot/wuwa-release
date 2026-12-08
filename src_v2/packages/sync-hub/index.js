/**
 * @file index.js
 * @description `sync-hub`（云端同步）主入口：统一调度脚本热更感知、正则同步、世界书确认替换与更新日志弹窗
 */

import { ALLOWED_GLOBAL_KEYS } from '../../shared/contracts/registry.js';
import { mountSingletonRuntime } from '../../shared/bridge/host.js';
import {
  MANIFEST_TIMEOUT_MS,
  RELEASE_MANIFEST_URL,
  STARTUP_DELAY_MS,
  STORAGE_KEYS,
  SYNC_BUTTON_NAME,
  SYNC_HUB_VERSION,
} from './data/constants.js';
import { fetchJsonWithTimeout, resolveRemoteUrl } from './core/codec-verify.js';
import {
  dispatchSyncPrefsChangedEvent,
  getCurrentCharIdentity,
  getHostWin,
  getJQ,
  getSharedSyncLock,
  isSameCharIdentity,
  readSyncStorage,
  showChangelogPopup,
  showSyncConfirmPopup,
  toast,
  writeSyncStorage,
} from './core/host-bridge.js';
import { syncManagedRegexes, syncVarSchemaIfNeeded } from './core/regex-var-sync.js';
import { cleanupLegacyScriptButtons, syncAllHotUpdateScripts } from './core/script-hot-sync.js';
import { syncManagedScriptTrees } from './core/script-tree-sync.js';
import { checkAndSyncWorldbook } from './core/worldbook-sync.js';
import { buildChangelogPopupContent, MUTE_CHECKBOX_ID } from './ui/popup-html.js';

const GLOBAL_HUB_KEY = ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB;
const SCRIPT_DISPLAY_FALLBACK = {
  var_schema: '变量结构',
  plot_logic: '剧情逻辑',
  worldbook_ctrl: '世界书控制',
  feixun: '终端',
  status_bar: '浪潮状态栏',
  sync_hub: '云端同步',
};

function registerSafeEvent(eventName, handler, cleanups) {
  if (typeof eventOn !== 'function' || !eventName) return;
  const sub = eventOn(eventName, handler);
  cleanups.push(() => {
    try {
      if (sub && typeof sub.stop === 'function') sub.stop();
      else if (typeof eventRemoveListener === 'function') eventRemoveListener(eventName, handler);
    } catch {
      // ignore
    }
  });
}

function collectBootUpdatedScripts(hostWin) {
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

const HANDOFF_TTL_MS = 30000;

export async function bootSyncHub() {
  let disposed = false;
  let startupTimer = null;
  const eventCleanups = [];
  const hostWin = getHostWin();
  const $ = getJQ();

  let cachedChangelog = readSyncStorage(STORAGE_KEYS.CACHED_CHANGELOG) || '';
  let cachedVersionLabel = (readSyncStorage(STORAGE_KEYS.CACHED_VERSION_LABEL) || '').replace(/^丨+/, '');

  function isAutoUpdateEnabled() {
    return readSyncStorage(STORAGE_KEYS.AUTO_UPDATE_DISABLED) !== '1';
  }

  function setAutoUpdateEnabled(enabled) {
    writeSyncStorage(STORAGE_KEYS.AUTO_UPDATE_DISABLED, enabled ? '' : '1');
    dispatchSyncPrefsChangedEvent({
      autoUpdateEnabled: Boolean(enabled),
      autoChangelogEnabled: isAutoChangelogEnabled(),
    });
  }

  function isAutoChangelogEnabled() {
    return readSyncStorage(STORAGE_KEYS.SILENT_AUTO_CHANGELOG) !== '1';
  }

  function setAutoChangelogEnabled(enabled) {
    writeSyncStorage(STORAGE_KEYS.SILENT_AUTO_CHANGELOG, enabled ? '' : '1');
    dispatchSyncPrefsChangedEvent({
      autoUpdateEnabled: isAutoUpdateEnabled(),
      autoChangelogEnabled: Boolean(enabled),
    });
  }

  function getLatestVersionInfo() {
    return {
      versionLabel: cachedVersionLabel || '',
      hasChangelog: Boolean(cachedChangelog),
    };
  }

  async function fetchReleaseManifest() {
    const manifestUrl = resolveRemoteUrl(RELEASE_MANIFEST_URL, true);
    const manifest = await fetchJsonWithTimeout(manifestUrl, MANIFEST_TIMEOUT_MS, { noStore: true });
    if (!manifest || manifest.schema !== 'wuwa-release-sync/v2') {
      throw new Error('清单格式错误');
    }
    const text = String(manifest.changelog || manifest.worldbook?.changelog || '').trim();
    if (text) {
      cachedChangelog = text;
      writeSyncStorage(STORAGE_KEYS.CACHED_CHANGELOG, text);
    }
    const verLabel = String(manifest.worldbook?.versionLabel || '').trim().replace(/^丨+/, '');
    if (verLabel) {
      cachedVersionLabel = verLabel;
      writeSyncStorage(STORAGE_KEYS.CACHED_VERSION_LABEL, verLabel);
    }
    return manifest;
  }

  async function openChangelogViewer() {
    if (disposed) return;
    let text = cachedChangelog;
    try {
      const manifest = await fetchReleaseManifest();
      text = String(manifest.changelog || manifest.worldbook?.changelog || text || '').trim();
    } catch {
      // 网络失败时静默回退本地缓存日志
    }
    const { html, plainText } = buildChangelogPopupContent({
      title: '更新日志',
      changelog: text || '暂无更新日志',
      showMuteCheckbox: false,
    });
    await showChangelogPopup(html, plainText, { okText: '关闭' });
  }

  async function runSyncCheck({ manual = false, fromHandoff = false, inheritedUpdatedNames = [] } = {}) {
    if (disposed) return null;
    const sharedLock = getSharedSyncLock();
    if (sharedLock.worldbookUpdating) {
      if (manual) toast('info', '世界书正在更新中，请稍候…');
      return null;
    }
    if (sharedLock.popupOpen) {
      if (manual) toast('info', '已有更新窗口处于打开状态，请先处理当前窗口');
      return null;
    }
    if (hubState.isSyncing || sharedLock.syncing) {
      if (manual) toast('info', '正在检查更新，请稍候…');
      return null;
    }

    if (!fromHandoff) {
      if (!manual && !isAutoUpdateEnabled()) {
        return null;
      }
      if (manual && !isAutoUpdateEnabled()) {
        const confirmHtml =
          '<div style="text-align:left;line-height:1.65;font-size:14px;">' +
          '<div style="font-weight:600;margin-bottom:8px;">当前已关闭自动更新</div>' +
          '<div>手动检查更新可能会覆盖你自行修改过的官方脚本与正则，确定要继续更新吗？</div>' +
          '</div>';
        const confirmPlain =
          '当前已关闭自动更新。手动检查更新可能会覆盖你自行修改过的官方脚本与正则，确定要继续更新吗？';
        const confirmed = await showSyncConfirmPopup(confirmHtml, confirmPlain, {
          okText: '继续更新',
          cancelText: '取消',
        });
        if (!confirmed || disposed) return null;
      }
    }

    hubState.isSyncing = true;
    sharedLock.syncing = true;
    sharedLock.syncingAt = Date.now();
    let handedOffToReloadedSelf = false;
    try {
      if (manual && !fromHandoff) {
        toast('info', '正在检查更新…');
      }

      const bootUpdatedScripts = manual ? [] : collectBootUpdatedScripts(hostWin);
      const scriptRes = manual
        ? await syncAllHotUpdateScripts()
        : { checkedCount: 0, updatedNames: [], reloadSelfIfNeeded: async () => false };

      const manifest = await fetchReleaseManifest();
      if (disposed) return null;

      // 必须先完成角色脚本树同步（确保新版状态栏脚本就位），再决定是否同步/置空旧版正则
      let scriptTreeRes = {
        updated: false,
        addedCount: 0,
        updatedCount: 0,
        removedCount: 0,
        skippedReason: 'no-meta',
      };
      let scriptTreeFailed = false;
      try {
        scriptTreeRes = await syncManagedScriptTrees(manifest.scriptTrees, { force: manual, manual });
      } catch (err) {
        scriptTreeFailed = true;
        const errMsg = err && err.message ? err.message : String(err);
        scriptTreeRes = { ...scriptTreeRes, skippedReason: 'failed', error: errMsg };
        console.warn('[WuWa SyncHub] 角色脚本同步失败，已跳过正则同步以防止旧版状态栏丢失:', errMsg);
      }
      if (disposed) return null;

      const blockedReasons = new Set(['api-unavailable', 'char-changed', 'failed', 'no-meta']);
      const skipBlockReason = scriptTreeFailed
        ? 'failed'
        : !scriptTreeRes
          ? 'incomplete'
          : blockedReasons.has(scriptTreeRes.skippedReason)
            ? scriptTreeRes.skippedReason
            : '';
      const shouldSkipRegexForScriptTree = Boolean(manifest.scriptTrees) && Boolean(skipBlockReason);

      let regexRes;
      if (shouldSkipRegexForScriptTree) {
        console.warn(
          `[WuWa SyncHub] 跳过正则同步（脚本树未完成: ${skipBlockReason}），保留旧卡原有正则防止状态栏丢失`
        );
        regexRes = { updated: false, changedCount: 0, skippedReason: `script-tree-${skipBlockReason}` };
      } else {
        regexRes = await syncManagedRegexes(manifest.regex, { force: manual, manual });
      }
      if (disposed) return null;

      const varChanged =
        shouldSkipRegexForScriptTree && skipBlockReason === 'char-changed'
          ? false
          : await syncVarSchemaIfNeeded(manifest.varSchema, { force: manual });
      if (disposed) return null;

      let selfUpdated = false;
      if (manual) {
        const preUpdated = [...inheritedUpdatedNames, ...bootUpdatedScripts, ...scriptRes.updatedNames];
        if (regexRes.updated) preUpdated.push('正则');
        if (scriptTreeRes.updated) preUpdated.push('角色脚本');
        if (varChanged) preUpdated.push('变量结构');
        const handoffAt = Date.now();
        sharedLock.handoffState = {
          manual: Boolean(manual),
          updatedNames: Array.from(new Set(preUpdated)),
          at: handoffAt,
          charIdentity: getCurrentCharIdentity(),
        };
        selfUpdated = await scriptRes.reloadSelfIfNeeded();
        if (!selfUpdated && sharedLock.handoffState?.at === handoffAt) {
          sharedLock.handoffState = null;
        }
      }
      if (selfUpdated) {
        // 仅当云端同步脚本自身完成热重载时，才将全局锁交接给新实例，避免切卡卸载时误留残留锁
        handedOffToReloadedSelf = true;
        return null;
      }
      if (disposed) return null;

      const updatedItems = [...inheritedUpdatedNames, ...bootUpdatedScripts, ...scriptRes.updatedNames];
      if (regexRes.updated) updatedItems.push('正则');
      if (scriptTreeRes.updated) updatedItems.push('角色脚本');
      if (varChanged) updatedItems.push('变量结构');
      const uniqueUpdated = Array.from(new Set(updatedItems));

      const fullChangelog = String(manifest.changelog || manifest.worldbook?.changelog || cachedChangelog || '').trim();
      const isCharChangedAbort = shouldSkipRegexForScriptTree && skipBlockReason === 'char-changed';
      const wbRes = isCharChangedAbort
        ? { status: 'aborted-char-switch', popupShown: false }
        : await checkAndSyncWorldbook(manifest.worldbook, {
            manual,
            updatedItems: uniqueUpdated,
            changelog: fullChangelog,
          });

      if (!wbRes.popupShown && !disposed && !isCharChangedAbort) {
        if (wbRes.status === 'auto-installed') {
          // 首次进入自动导入世界书已完成，不额外弹出更新日志窗打扰开局
        } else if (uniqueUpdated.length > 0) {
          const shouldPopup = manual || isAutoChangelogEnabled();
          if (shouldPopup) {
            const { html, plainText } = buildChangelogPopupContent({
              title: manual ? '已更新至最新版本' : '已自动更新',
              summaryText: `本次更新：${uniqueUpdated.join('、')}`,
              changelog: fullChangelog,
              showMuteCheckbox: !manual,
            });
            await showChangelogPopup(html, plainText, {
              okText: '知道了',
              muteCheckboxId: !manual ? MUTE_CHECKBOX_ID : '',
              onMuteChange: !manual ? (muted) => setAutoChangelogEnabled(!muted) : null,
            });
          }
        } else if (manual && shouldSkipRegexForScriptTree && skipBlockReason === 'failed') {
          toast('warning', '角色脚本同步失败，已跳过正则更新以保留旧版状态栏');
        } else if (manual && shouldSkipRegexForScriptTree && skipBlockReason === 'api-unavailable') {
          toast('warning', '当前酒馆助手缺少脚本管理接口，已跳过脚本与正则同步以保留原有状态栏');
        } else if (manual && (wbRes.status === 'up-to-date' || wbRes.status === 'rebound-up-to-date')) {
          toast('success', '当前已是最新版本');
        }
      }

      return { scriptRes, scriptTreeRes, regexRes, varChanged, wbRes, updatedItems: uniqueUpdated };
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      console.warn('[WuWa SyncHub] 检查更新失败:', msg);
      if (manual) {
        toast('error', `检查更新失败：${msg}`);
      }
      return null;
    } finally {
      hubState.isSyncing = false;
      if (!handedOffToReloadedSelf) {
        sharedLock.syncing = false;
        sharedLock.syncingAt = 0;
        sharedLock.handoffState = null;
      }
    }
  }

  const hubState = {
    version: SYNC_HUB_VERSION,
    isSyncing: false,
    runSyncCheck,
    openChangelogViewer,
    isAutoUpdateEnabled,
    setAutoUpdateEnabled,
    isAutoChangelogEnabled,
    setAutoChangelogEnabled,
    getLatestVersionInfo,
  };

  try {
    if (hostWin) hostWin[GLOBAL_HUB_KEY] = hubState;
    globalThis[GLOBAL_HUB_KEY] = hubState;
  } catch {
    // ignore
  }

  const runtimeInstance = {
    teardown() {
      if (disposed) return;
      disposed = true;
      if (startupTimer) {
        clearTimeout(startupTimer);
        startupTimer = null;
      }
      while (eventCleanups.length > 0) {
        const fn = eventCleanups.pop();
        try {
          fn();
        } catch {
          // ignore
        }
      }
      if ($ && typeof window !== 'undefined') {
        $(window).off('.wuwaSyncHubV2');
      }
    },
  };

  await mountSingletonRuntime('sync-hub', runtimeInstance);

  // 仅开启自动更新时，清理历史残留的重复旧脚本按钮并执行进卡自动检查
  if (isAutoUpdateEnabled()) {
    await cleanupLegacyScriptButtons();
    if (disposed) return;
  }

  if (typeof appendInexistentScriptButtons === 'function') {
    appendInexistentScriptButtons([{ name: SYNC_BUTTON_NAME, visible: true }]);
  }
  const btnEv = typeof getButtonEvent === 'function' ? getButtonEvent(SYNC_BUTTON_NAME) : null;
  registerSafeEvent(
    btnEv,
    async () => {
      await runSyncCheck({ manual: true });
    },
    eventCleanups
  );

  if ($ && typeof window !== 'undefined') {
    $(window).on('unload.wuwaSyncHubV2 pagehide.wuwaSyncHubV2', () => {
      runtimeInstance.teardown();
    });
  }

  if (disposed) return;
  const sharedLock = getSharedSyncLock();
  const handoff = sharedLock.handoffState;
  const handoffAge = handoff && typeof handoff === 'object' ? Date.now() - Number(handoff.at) : Infinity;

  if (handoff && typeof handoff === 'object' && Number.isFinite(handoffAge) && handoffAge < HANDOFF_TTL_MS) {
    if (!isSameCharIdentity(handoff.charIdentity, getCurrentCharIdentity())) {
      sharedLock.handoffState = null;
      sharedLock.syncing = false;
      sharedLock.syncingAt = 0;
    } else {
      sharedLock.handoffState = null;
      sharedLock.syncing = false;
      sharedLock.syncingAt = 0;
      await runSyncCheck({
        manual: Boolean(handoff.manual),
        fromHandoff: true,
        inheritedUpdatedNames: Array.isArray(handoff.updatedNames) ? handoff.updatedNames : [],
      });
      return;
    }
  }

  if (handoff) {
    sharedLock.handoffState = null;
    if (sharedLock.syncing && sharedLock.syncingAt && Number.isFinite(Number(handoff.at)) && sharedLock.syncingAt <= Number(handoff.at) + 1000) {
      sharedLock.syncing = false;
      sharedLock.syncingAt = 0;
    }
  }

  // 仅在开启自动更新时，进入角色卡瞬间执行一次自动检查；关闭时完全静默使用本地缓存
  if (isAutoUpdateEnabled()) {
    startupTimer = setTimeout(() => {
      startupTimer = null;
      runSyncCheck({ manual: false });
    }, STARTUP_DELAY_MS);
  }
}

const jq = getJQ();
if (jq) {
  jq(() => {
    bootSyncHub();
  });
} else if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => bootSyncHub(), { once: true });
  } else {
    bootSyncHub();
  }
}
