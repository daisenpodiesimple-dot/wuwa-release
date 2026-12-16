/**
 * @file index.js
 * @description `sync-hub`（云端同步）主入口：统一调度脚本热更感知、正则同步、世界书确认替换与更新日志弹窗
 */

import { ALLOWED_GLOBAL_KEYS } from '../../shared/contracts/registry.js';
import {
  mountSingletonRuntime,
  publishGlobalContract,
  unpublishGlobalContract,
} from '../../shared/bridge/host.js';
import { bindRuntimeUnload, listenTavernEvent } from '../../shared/bridge/lifecycle.js';
import { DisposableStore } from '../../shared/utils/dom.js';
import { STARTUP_DELAY_MS, SYNC_BUTTON_NAME, SYNC_HUB_VERSION } from './data/constants.js';
import { getHostWin, getJQ, getSharedSyncLock, toast } from './core/host-env.js';
import {
  collectBootUpdatedScripts,
  confirmManualWhenAutoDisabled,
  createPrefsHandoffManager,
  hasHotUpdateCheckers,
} from './core/prefs-handoff.js';
import { syncManagedRegexes } from './core/regex-sync.js';
import {
  cleanupLegacyScriptButtons,
  fetchScriptsManifestShared,
  syncAllHotUpdateScripts,
} from './core/script-hot-sync.js';
import { syncManagedScriptTrees } from './core/script-tree-sync.js';
import { checkAndSyncWorldbook } from './core/worldbook-sync.js';

const GLOBAL_HUB_KEY = ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB;
const LOCAL_DEV_MODE_KEY = ALLOWED_GLOBAL_KEYS.WUWA_LOCAL_DEV_MODE;
const LOCAL_OPENING_KEY = ALLOWED_GLOBAL_KEYS.WUWA_LOCAL_OPENING;
const LOCAL_OPENING_UPDATED_EVENT = 'wuwa:local-opening-updated';
const BLOCKED_TREE_REASONS = new Set(['api-unavailable', 'char-changed', 'failed', 'no-meta']);

export function resolveLocalDevConfig(overrides = null) {
  const isLocalDevMode =
    overrides && typeof overrides.isLocalDevMode === 'boolean'
      ? overrides.isLocalDevMode
      : typeof __WUWA_DEV_LOCAL_MODE__ !== 'undefined' && Boolean(__WUWA_DEV_LOCAL_MODE__);
  const openingPayload =
    overrides && 'openingPayload' in overrides
      ? overrides.openingPayload
      : typeof __WUWA_DEV_OPENING_PAYLOAD__ !== 'undefined'
        ? __WUWA_DEV_OPENING_PAYLOAD__
        : null;
  const embeddedChangelog =
    overrides && 'changelog' in overrides
      ? String(overrides.changelog || '')
      : typeof __WUWA_DEV_CHANGELOG__ !== 'undefined'
        ? String(__WUWA_DEV_CHANGELOG__ || '')
        : '';
  return { isLocalDevMode, openingPayload, embeddedChangelog };
}

export async function bootSyncHub(options = {}) {
  const store = new DisposableStore();
  const hostWin = getHostWin();
  const devCfg = resolveLocalDevConfig(options?.devConfig || null);
  const isLocalDevMode = devCfg.isLocalDevMode;
  const prefs = createPrefsHandoffManager({
    isLocalDevMode,
    devChangelog: devCfg.embeddedChangelog,
    devVersionLabel: devCfg.openingPayload?.version || '',
  });

  async function runSyncCheck({
    manual = false,
    fromHandoff = false,
    handoffPhase = 'full',
    inheritedUpdatedNames = [],
  } = {}) {
    if (store._disposed) return null;
    if (isLocalDevMode) {
      if (manual) toast('info', '当前为本地测试模式，已跳过云端更新');
      return { skippedReason: 'local-dev-mode', updatedItems: [] };
    }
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
      if (!manual && !prefs.isAutoUpdateEnabled()) return null;
      if (manual && !prefs.isAutoUpdateEnabled()) {
        if (!(await confirmManualWhenAutoDisabled()) || store._disposed) return null;
      }
    }

    const skipPreWbStages = fromHandoff && handoffPhase === 'worldbook-only';
    hubState.isSyncing = true;
    sharedLock.syncing = true;
    sharedLock.syncingAt = Date.now();
    let handedOffToReloadedSelf = false;
    try {
      if (manual && !fromHandoff) toast('info', '正在检查更新…');

      const bootUpdatedScripts = manual || skipPreWbStages ? [] : collectBootUpdatedScripts(hostWin);
      const shouldFetchScripts = manual && !skipPreWbStages && hasHotUpdateCheckers(hostWin);
      const [prefetchedScriptsManifest, manifest] = await Promise.all([
        shouldFetchScripts ? fetchScriptsManifestShared(false) : Promise.resolve(null),
        prefs.fetchReleaseManifest(),
      ]);
      if (store._disposed) return null;

      const scriptRes =
        manual && !skipPreWbStages
          ? await syncAllHotUpdateScripts(prefetchedScriptsManifest)
          : { checkedCount: 0, updatedNames: [], reloadSelfIfNeeded: async () => false };

      let scriptTreeRes = {
        updated: false,
        addedCount: 0,
        updatedCount: 0,
        removedCount: 0,
        skippedReason: skipPreWbStages ? 'handoff-skipped' : 'no-meta',
      };
      let scriptTreeFailed = false;
      if (!skipPreWbStages) {
        try {
          scriptTreeRes = await syncManagedScriptTrees(manifest.scriptTrees, { force: manual, manual });
        } catch (err) {
          scriptTreeFailed = true;
          const errMsg = err?.message || String(err);
          scriptTreeRes = { ...scriptTreeRes, skippedReason: 'failed', error: errMsg };
          console.warn('[WuWa SyncHub] 角色脚本同步失败，已跳过正则同步以防止旧版状态栏丢失:', errMsg);
        }
        if (store._disposed) return null;
      }

      const skipBlockReason = scriptTreeFailed
        ? 'failed'
        : !scriptTreeRes
          ? 'incomplete'
          : BLOCKED_TREE_REASONS.has(scriptTreeRes.skippedReason)
            ? scriptTreeRes.skippedReason
            : '';
      const shouldSkipRegexForScriptTree =
        !skipPreWbStages && Boolean(manifest.scriptTrees) && Boolean(skipBlockReason);

      let regexRes = { updated: false, changedCount: 0, skippedReason: 'handoff-skipped' };
      if (!skipPreWbStages) {
        if (shouldSkipRegexForScriptTree) {
          console.warn(
            `[WuWa SyncHub] 跳过正则同步（脚本树未完成: ${skipBlockReason}），保留旧卡原有正则防止状态栏丢失`
          );
          regexRes = { updated: false, changedCount: 0, skippedReason: `script-tree-${skipBlockReason}` };
        } else {
          regexRes = await syncManagedRegexes(manifest.regex, { force: manual, manual });
        }
        if (store._disposed) return null;
      }

      const updatedItems = [...inheritedUpdatedNames, ...bootUpdatedScripts, ...scriptRes.updatedNames];
      if (regexRes.updated) updatedItems.push('正则');
      if (scriptTreeRes.updated) updatedItems.push('角色脚本');
      const uniqueUpdated = Array.from(new Set(updatedItems));

      if (manual && !skipPreWbStages) {
        const handoffState = prefs.createHandoffState({ manual, updatedNames: uniqueUpdated });
        sharedLock.handoffState = handoffState;
        if (await scriptRes.reloadSelfIfNeeded()) {
          handoffState.updatedNames = Array.from(new Set([...handoffState.updatedNames, '云端同步']));
          handedOffToReloadedSelf = true;
          return null;
        }
        if (sharedLock.handoffState?.at === handoffState.at) sharedLock.handoffState = null;
      }
      if (store._disposed) return null;

      const isCharChangedAbort = shouldSkipRegexForScriptTree && skipBlockReason === 'char-changed';
      const wbRes = isCharChangedAbort
        ? { status: 'aborted-char-switch', popupShown: false }
        : await checkAndSyncWorldbook(manifest.worldbook, {
            manual,
            updatedItems: uniqueUpdated,
            resolveChangelog: () => prefs.resolveChangelogText(manifest),
          });

      if (!wbRes.popupShown && !store._disposed && !isCharChangedAbort) {
        await prefs.notifySyncOutcome({
          manual,
          manifest,
          uniqueUpdated,
          wbRes,
          shouldSkipRegexForScriptTree,
          skipBlockReason,
        });
      }
      return { scriptRes, scriptTreeRes, regexRes, wbRes, updatedItems: uniqueUpdated };
    } catch (err) {
      const msg = err?.message || String(err);
      console.warn('[WuWa SyncHub] 检查更新失败:', msg);
      if (manual) toast('error', `检查更新失败：${msg}`);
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
    isLocalDevMode,
    isSyncing: false,
    runSyncCheck,
    openChangelogViewer: () => prefs.openChangelogViewer(() => store._disposed),
    isAutoUpdateEnabled: prefs.isAutoUpdateEnabled,
    setAutoUpdateEnabled: prefs.setAutoUpdateEnabled,
    isAutoChangelogEnabled: prefs.isAutoChangelogEnabled,
    setAutoChangelogEnabled: prefs.setAutoChangelogEnabled,
    getLatestVersionInfo: prefs.getLatestVersionInfo,
  };

  publishGlobalContract(GLOBAL_HUB_KEY, hubState);
  const runtimeInstance = {
    teardown() {
      if (store._disposed) return;
      store.dispose();
      unpublishGlobalContract(GLOBAL_HUB_KEY, hubState);
    },
  };

  await mountSingletonRuntime('sync-hub', runtimeInstance);
  bindRuntimeUnload(store, () => runtimeInstance.teardown());
  if (store._disposed) return;

  if (isLocalDevMode) {
    publishGlobalContract(LOCAL_DEV_MODE_KEY, true);
    store.add(() => unpublishGlobalContract(LOCAL_DEV_MODE_KEY, true));
    if (devCfg.openingPayload) {
      publishGlobalContract(LOCAL_OPENING_KEY, devCfg.openingPayload);
      store.add(() => unpublishGlobalContract(LOCAL_OPENING_KEY, devCfg.openingPayload));
      try {
        const EvCtor = hostWin?.CustomEvent || (typeof CustomEvent === 'function' ? CustomEvent : null);
        if (EvCtor && typeof hostWin?.dispatchEvent === 'function') {
          hostWin.dispatchEvent(
            new EvCtor(LOCAL_OPENING_UPDATED_EVENT, {
              detail: { version: devCfg.openingPayload.version },
            })
          );
        }
      } catch {
        // ignore
      }
    }
  }

  if (!isLocalDevMode && prefs.isAutoUpdateEnabled()) {
    await cleanupLegacyScriptButtons();
    if (store._disposed) return;
  }

  if (typeof appendInexistentScriptButtons === 'function') {
    appendInexistentScriptButtons([{ name: SYNC_BUTTON_NAME, visible: true }]);
  }
  const btnEv = typeof getButtonEvent === 'function' ? getButtonEvent(SYNC_BUTTON_NAME) : null;
  listenTavernEvent(store, btnEv, async () => {
    await runSyncCheck({ manual: true });
  });

  if (store._disposed || isLocalDevMode) return;
  const handoff = prefs.consumeHandoffState(getSharedSyncLock());
  if (handoff) {
    await runSyncCheck({
      manual: handoff.manual,
      fromHandoff: true,
      handoffPhase: handoff.phase,
      inheritedUpdatedNames: handoff.updatedNames,
    });
    return;
  }
  if (prefs.isAutoUpdateEnabled()) {
    store.setTimeout(() => runSyncCheck({ manual: false }), STARTUP_DELAY_MS);
  }
}

const jq = getJQ();
if (jq) {
  jq(() => bootSyncHub());
} else if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => bootSyncHub(), { once: true });
  } else {
    bootSyncHub();
  }
}
