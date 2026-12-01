/**
 * @file script-hot-sync.js
 * @description 清理旧版残留重复脚本按钮 + 联动全部 V2 R2 Loader 脚本在线比对哈希与热重载
 */

import { ALLOWED_GLOBAL_KEYS } from '../../../shared/contracts/registry.js';
import { MANIFEST_TIMEOUT_MS, SCRIPTS_MANIFEST_URL, SYNC_BUTTON_NAME } from '../data/constants.js';
import { fetchJsonWithTimeout, resolveRemoteUrl } from './codec-verify.js';
import { getHostWin, readCharScriptTrees, updateCharScriptTrees } from './host-bridge.js';

const SELF_SCRIPT_KEY = 'sync_hub';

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
 * 清理角色卡脚本树中历史遗留的旧按钮（如 `📖 剧情控制台`、`🌊 WuWa 世界书控制`、`☁️ 检查云端更新`、`重试额外模型解析`）
 */
export async function cleanupLegacyScriptButtons() {
  try {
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
        if ((node.id === 'a4d3b11c-7661-4ee7-9d3b-f6de1d354148' || node.name === 'MVU') && isMvuButtonDirty(node)) {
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

    const cleanNode = (node) => {
      if (!node) return node;
      if (node.type === 'folder' && Array.isArray(node.scripts)) {
        return { ...node, scripts: node.scripts.map(cleanNode) };
      }
      if (node.type !== 'script') return node;

      if ((node.id === 'a4d3b11c-7661-4ee7-9d3b-f6de1d354148' || node.name === 'MVU') && isMvuButtonDirty(node)) {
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

    await updateCharScriptTrees((curr) => (Array.isArray(curr) ? curr.map(cleanNode) : curr));
    return true;
  } catch (err) {
    console.warn('[WuWa SyncHub] 清理旧版脚本按钮异常:', err);
    return false;
  }
}

/**
 * 拉取最新 `scripts/manifest.json` 并调用所有已注册 R2 Loader 的在线热更钩子
 */
export async function syncAllHotUpdateScripts() {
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

  const scriptsManifestUrl = resolveRemoteUrl(SCRIPTS_MANIFEST_URL, true);
  const scriptsManifest = await fetchJsonWithTimeout(scriptsManifestUrl, MANIFEST_TIMEOUT_MS, {
    noStore: true,
  });

  const keys = Object.keys(checkers).filter((k) => typeof checkers[k] === 'function');
  const otherKeys = keys.filter((k) => k !== SELF_SCRIPT_KEY);
  const updatedNames = [];
  let checkedCount = 0;

  for (const key of otherKeys) {
    try {
      const res = await checkers[key](scriptsManifest);
      checkedCount++;
      if (res && res.updated) {
        updatedNames.push(res.displayName || key);
      }
    } catch (err) {
      console.warn(`[WuWa SyncHub] 脚本 ${key} 在线热更检查异常:`, err);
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
