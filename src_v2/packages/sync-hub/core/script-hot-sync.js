/**
 * @file script-hot-sync.js
 * @description 清理旧版残留重复脚本按钮（含切卡锁）+ 并发联动 V2 R2 Loader 脚本在线比对哈希与热重载
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { MANIFEST_TIMEOUT_MS, SCRIPTS_MANIFEST_URL, SYNC_BUTTON_NAME } from '../data/constants.js';
import { fetchJsonWithTimeout, resolveRemoteUrl } from './codec-verify.js';
import { getCurrentCharIdentity, getHostWin, isSameCharIdentity } from './host-env.js';
import { readCharScriptTrees, updateCharScriptTrees } from './tavern-api.js';

const SELF_SCRIPT_KEY = 'sync_hub';
const SHARED_FETCH_WINDOW_MS = 5000;
const MVU_SCRIPT_ID = 'a4d3b11c-7661-4ee7-9d3b-f6de1d354148';

const TARGET_SINGLE_BUTTONS = [
  { id: 'c1ec74d0-112e-474a-8281-617626c42255', name: '剧情逻辑', buttonName: '🎬 剧情控制台' },
  { id: 'ab693df4-b93a-403f-94aa-0b50720eeb24', name: '世界书控制', buttonName: '📚 世界书控制' },
  { id: '7c91e4a0-5d82-4b16-9e30-2a4f8b1c6d09', name: '云端同步', buttonName: SYNC_BUTTON_NAME },
];

function isSingleButtonDirty(node, expectedBtnName) {
  const btns = node?.button?.buttons;
  if (!Array.isArray(btns) || btns.length !== 1) return true;
  return btns[0].name !== expectedBtnName || btns[0].visible !== true;
}

function isMvuButtonDirty(node) {
  const btns = node?.button?.buttons;
  if (!Array.isArray(btns)) return false;
  return btns.some((b) => b.name === '重试额外模型解析' && b.visible === true);
}

/**
 * 清理角色卡脚本树中历史遗留的旧按钮（带切卡防串台校验）
 */
export async function cleanupLegacyScriptButtons() {
  try {
    const beforeChar = getCurrentCharIdentity();
    const trees = readCharScriptTrees();
    if (!Array.isArray(trees)) return false;

    let hasDirty = false;
    const inspectList = (list) => {
      for (const node of list) {
        if (!node) continue;
        if (node.type === 'folder' && Array.isArray(node.scripts)) {
          inspectList(node.scripts);
          continue;
        }
        if (node.type !== 'script') continue;
        if ((node.id === MVU_SCRIPT_ID || node.name === 'MVU') && isMvuButtonDirty(node)) {
          hasDirty = true;
        }
        for (const spec of TARGET_SINGLE_BUTTONS) {
          if ((node.id === spec.id || node.name === spec.name) && isSingleButtonDirty(node, spec.buttonName)) {
            hasDirty = true;
          }
        }
      }
    };
    inspectList(trees);
    if (!hasDirty) return false;

    if (!isSameCharIdentity(beforeChar, getCurrentCharIdentity())) {
      return false;
    }

    const cleanNode = (node) => {
      if (!node) return node;
      if (node.type === 'folder' && Array.isArray(node.scripts)) {
        return { ...node, scripts: node.scripts.map(cleanNode) };
      }
      if (node.type !== 'script') return node;

      if ((node.id === MVU_SCRIPT_ID || node.name === 'MVU') && isMvuButtonDirty(node)) {
        return {
          ...node,
          button: {
            ...(node.button || { enabled: true }),
            buttons: (node.button?.buttons || []).map((b) =>
              b.name === '重试额外模型解析' ? { ...b, visible: false } : b
            ),
          },
        };
      }

      for (const spec of TARGET_SINGLE_BUTTONS) {
        if (node.id === spec.id || node.name === spec.name) {
          return {
            ...node,
            button: {
              enabled: true,
              buttons: [{ name: spec.buttonName, visible: true }],
            },
          };
        }
      }
      return node;
    };

    await updateCharScriptTrees((curr) => {
      if (!isSameCharIdentity(beforeChar, getCurrentCharIdentity())) return curr;
      return Array.isArray(curr) ? curr.map(cleanNode) : curr;
    });
    return true;
  } catch (err) {
    console.warn('[WuWa SyncHub] 清理旧版脚本按钮异常:', err);
    return false;
  }
}

/**
 * 拉取最新 `scripts/manifest.json`（5s 窗口内优先复用 Loader 共享的 `hostWin.__wuwaV2ManifestFetch`）
 * @param {boolean} [forceFresh=false]
 */
export function fetchScriptsManifestShared(forceFresh = false) {
  const hostWin = getHostWin();
  const manifestKey = ALLOWED_GLOBAL_KEYS.WUWA_V2_MANIFEST_FETCH;
  const now = Date.now();
  const shared = hostWin?.[manifestKey];
  if (!forceFresh && shared && shared.promise && now - shared.ts < SHARED_FETCH_WINDOW_MS) {
    return shared.promise;
  }

  const scriptsManifestUrl = resolveRemoteUrl(SCRIPTS_MANIFEST_URL, true);
  const promise = fetchJsonWithTimeout(scriptsManifestUrl, MANIFEST_TIMEOUT_MS, { noStore: true }).catch((err) => {
    if (hostWin && hostWin[manifestKey]?.promise === promise) {
      delete hostWin[manifestKey];
    }
    throw err;
  });

  if (hostWin) {
    try {
      hostWin[manifestKey] = { ts: now, promise };
    } catch {
      // ignore cross-realm write errors
    }
  }
  return promise;
}

/**
 * 并发检查并热重载所有已注册 V2 R2 Loader 脚本（支持传入预取的 scriptsManifest）
 * @param {Record<string, any> | null} [prefetchedManifest]
 */
export async function syncAllHotUpdateScripts(prefetchedManifest = null) {
  const hostWin = getHostWin();
  const checkers =
    (hostWin && hostWin[ALLOWED_GLOBAL_KEYS.WUWA_HOT_UPDATE_CHECKERS]) ||
    globalThis[ALLOWED_GLOBAL_KEYS.WUWA_HOT_UPDATE_CHECKERS] ||
    null;

  if (!checkers || typeof checkers !== 'object') {
    return {
      checkedCount: 0,
      updatedNames: [],
      reloadSelfIfNeeded: async () => false,
    };
  }

  const scriptsManifest = prefetchedManifest || (await fetchScriptsManifestShared(false));
  const keys = Object.keys(checkers).filter((k) => typeof checkers[k] === 'function');
  const otherKeys = keys.filter((k) => k !== SELF_SCRIPT_KEY);
  const updatedNames = [];
  let checkedCount = 0;

  const settled = await Promise.allSettled(
    otherKeys.map(async (key) => {
      const res = await checkers[key](scriptsManifest);
      return { key, res };
    })
  );

  for (let i = 0; i < settled.length; i++) {
    const item = settled[i];
    const key = otherKeys[i];
    if (item.status === 'fulfilled') {
      checkedCount++;
      const res = item.value?.res;
      if (res && res.updated) {
        updatedNames.push(res.displayName || key);
      }
    } else {
      console.warn(`[WuWa SyncHub] 脚本 ${key} 在线热更检查异常:`, item.reason);
    }
  }

  const hasSelfChecker = typeof checkers[SELF_SCRIPT_KEY] === 'function';
  if (hasSelfChecker) {
    checkedCount++;
  }

  async function reloadSelfIfNeeded() {
    if (!hasSelfChecker) return false;
    try {
      const selfRes = await checkers[SELF_SCRIPT_KEY](scriptsManifest);
      return Boolean(selfRes && selfRes.updated);
    } catch (err) {
      console.warn('[WuWa SyncHub] 云端同步自身热更检查异常:', err);
      return false;
    }
  }

  return {
    checkedCount,
    updatedNames,
    reloadSelfIfNeeded,
  };
}
