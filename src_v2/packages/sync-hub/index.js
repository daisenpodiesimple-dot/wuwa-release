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
  getHostWin,
  getJQ,
  readSyncStorage,
  showChangelogPopup,
  toast,
  writeSyncStorage,
} from './core/host-bridge.js';
import { syncManagedRegexes, syncVarSchemaIfNeeded } from './core/regex-var-sync.js';
import { cleanupLegacyScriptButtons, syncAllHotUpdateScripts } from './core/script-hot-sync.js';
import { checkAndSyncWorldbook } from './core/worldbook-sync.js';
import { buildChangelogPopupContent, MUTE_CHECKBOX_ID } from './ui/popup-html.js';

const GLOBAL_HUB_KEY = ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB;
const SCRIPT_DISPLAY_FALLBACK = {
  var_schema: '变量结构',
  plot_logic: '剧情逻辑',
  worldbook_ctrl: '世界书控制',
  feixun: '终端',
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

async function bootSyncHub() {
  let disposed = false;
  let startupTimer = null;
  const eventCleanups = [];
  const hostWin = getHostWin();
  const $ = getJQ();

  let cachedChangelog = readSyncStorage(STORAGE_KEYS.CACHED_CHANGELOG) || '';
  let cachedVersionLabel = (readSyncStorage(STORAGE_KEYS.CACHED_VERSION_LABEL) || '').replace(/^丨+/, '');

  function isAutoChangelogEnabled() {
    return readSyncStorage(STORAGE_KEYS.SILENT_AUTO_CHANGELOG) !== '1';
  }

  function setAutoChangelogEnabled(enabled) {
    writeSyncStorage(STORAGE_KEYS.SILENT_AUTO_CHANGELOG, enabled ? '' : '1');
    dispatchSyncPrefsChangedEvent({ autoChangelogEnabled: Boolean(enabled) });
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

  async function runSyncCheck({ manual = false } = {}) {
    if (disposed) return null;
    if (hubState.isSyncing) {
      if (manual) toast('info', '正在检查更新，请稍候…');
      return null;
    }

    hubState.isSyncing = true;
    try {
      if (manual) {
        toast('info', '正在检查更新…');
      }

      const bootUpdatedScripts = manual ? [] : collectBootUpdatedScripts(hostWin);
      const scriptRes = manual
        ? await syncAllHotUpdateScripts()
        : { checkedCount: 0, updatedNames: [], reloadSelfIfNeeded: async () => false };

      const manifest = await fetchReleaseManifest();
      if (disposed) return null;

      const regexRes = await syncManagedRegexes(manifest.regex, { force: manual, manual });
      const varChanged = await syncVarSchemaIfNeeded(manifest.varSchema, { force: manual });

      const selfUpdated = manual ? await scriptRes.reloadSelfIfNeeded() : false;
      const updatedItems = [...bootUpdatedScripts, ...scriptRes.updatedNames];
      if (selfUpdated) updatedItems.push('云端同步');
      if (regexRes.updated) updatedItems.push('正则');
      if (varChanged) updatedItems.push('变量结构');
      const uniqueUpdated = Array.from(new Set(updatedItems));

      const fullChangelog = String(manifest.changelog || manifest.worldbook?.changelog || cachedChangelog || '').trim();
      const wbRes = await checkAndSyncWorldbook(manifest.worldbook, {
        manual,
        updatedItems: uniqueUpdated,
        changelog: fullChangelog,
      });

      if (!wbRes.popupShown) {
        if (uniqueUpdated.length > 0) {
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
        } else if (manual && wbRes.status === 'up-to-date') {
          toast('success', '当前已是最新版本');
        }
      }

      return { scriptRes, regexRes, varChanged, wbRes, updatedItems: uniqueUpdated };
    } catch (err) {
      const msg = err && err.message ? err.message : String(err);
      console.warn('[WuWa SyncHub] 检查更新失败:', msg);
      if (manual) {
        toast('error', `检查更新失败：${msg}`);
      }
      return null;
    } finally {
      hubState.isSyncing = false;
    }
  }

  const hubState = {
    version: SYNC_HUB_VERSION,
    isSyncing: false,
    runSyncCheck,
    openChangelogViewer,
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

  // 自动清理历史残留的重复旧脚本按钮
  await cleanupLegacyScriptButtons();
  if (disposed) return;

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

  if (typeof tavern_events !== 'undefined' && tavern_events?.CHARACTER_PAGE_LOADED) {
    registerSafeEvent(
      tavern_events.CHARACTER_PAGE_LOADED,
      () => {
        cleanupLegacyScriptButtons();
        runSyncCheck({ manual: false });
      },
      eventCleanups
    );
  }

  if ($ && typeof window !== 'undefined') {
    $(window).on('unload.wuwaSyncHubV2 pagehide.wuwaSyncHubV2', () => {
      runtimeInstance.teardown();
    });
  }

  startupTimer = setTimeout(() => {
    startupTimer = null;
    runSyncCheck({ manual: false });
  }, STARTUP_DELAY_MS);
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
