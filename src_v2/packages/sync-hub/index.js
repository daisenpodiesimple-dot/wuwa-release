/**
 * @file index.js
 * @description `sync-hub`（云端同步）主入口
 */

import { ALLOWED_GLOBAL_KEYS } from '../../shared/contracts/registry.js';
import { mountSingletonRuntime } from '../../shared/bridge/host.js';
import {
  MANIFEST_TIMEOUT_MS,
  RELEASE_MANIFEST_URL,
  STARTUP_DELAY_MS,
  SYNC_BUTTON_NAME,
  SYNC_HUB_VERSION,
} from './data/constants.js';
import { fetchJsonWithTimeout, resolveRemoteUrl } from './core/codec-verify.js';
import { getHostWin, getJQ, toast } from './core/host-bridge.js';
import { syncManagedRegexes, syncVarSchemaIfNeeded } from './core/regex-var-sync.js';
import { cleanupLegacyScriptButtons, syncAllHotUpdateScripts } from './core/script-hot-sync.js';
import { checkAndSyncWorldbook } from './core/worldbook-sync.js';

const GLOBAL_HUB_KEY = ALLOWED_GLOBAL_KEYS.WUWA_V2_SYNC_HUB;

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

async function bootSyncHub() {
  let disposed = false;
  let startupTimer = null;
  const eventCleanups = [];
  const hostWin = getHostWin();
  const $ = getJQ();

  const hubState = {
    version: SYNC_HUB_VERSION,
    isSyncing: false,
    runSyncCheck: null,
  };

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

      const scriptRes = manual
        ? await syncAllHotUpdateScripts()
        : { checkedCount: 0, updatedNames: [], reloadSelfIfNeeded: async () => false };

      const manifestUrl = resolveRemoteUrl(RELEASE_MANIFEST_URL, true);
      const manifest = await fetchJsonWithTimeout(manifestUrl, MANIFEST_TIMEOUT_MS, { noStore: true });
      if (!manifest || manifest.schema !== 'wuwa-release-sync/v2') {
        throw new Error('清单格式错误');
      }
      if (disposed) return null;

      const regexRes = await syncManagedRegexes(manifest.regex, { force: manual, manual });
      const varChanged = await syncVarSchemaIfNeeded(manifest.varSchema, { force: manual });
      const wbRes = await checkAndSyncWorldbook(manifest.worldbook, { manual });

      const selfUpdated = manual ? await scriptRes.reloadSelfIfNeeded() : false;
      const updatedScripts = [...scriptRes.updatedNames];
      if (selfUpdated) updatedScripts.push('云端同步');

      if (manual) {
        const parts = [];
        if (updatedScripts.length > 0) parts.push(`已更新并重载：${updatedScripts.join('、')}`);
        if (regexRes.updated) parts.push('正则已同步');
        if (varChanged) parts.push('变量结构已同步');

        if (parts.length > 0) {
          toast('success', parts.join('；'));
        } else if (wbRes.status === 'up-to-date') {
          toast('success', '当前已是最新版本');
        }
      }

      return { scriptRes, regexRes, varChanged, wbRes };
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

  hubState.runSyncCheck = runSyncCheck;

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
