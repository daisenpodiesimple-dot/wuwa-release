/**
 * @file index.js
 * @description `var-schema`（变量结构）V2 主入口：多源 CDN 回退拉取 `mvu_zod` 并注册 MVU 核心变量结构
 */

import { ALLOWED_GLOBAL_KEYS } from '../../shared/contracts/registry.js';
import { getHostWindow, mountSingletonRuntime } from '../../shared/bridge/host.js';
import { buildWuwaMvuSchema } from './core/schema-builder.js';

const MVU_ZOD_PATH = '/gh/StageDog/tavern_resource/dist/util/mvu_zod.js';
const MVU_ZOD_URLS = [
  `https://testingcf.jsdelivr.net${MVU_ZOD_PATH}`,
  `https://fastly.jsdelivr.net${MVU_ZOD_PATH}`,
  `https://cdn.jsdelivr.net${MVU_ZOD_PATH}`,
];
const CDN_TIMEOUT_MS = 8000;
const ZOD_WAIT_TIMEOUT_MS = 8000;
const ZOD_POLL_INTERVAL_MS = 150;

const importRemoteEsm = new Function('url', 'return import(url)');

function resolveZodInstance(mvuZodMod) {
  if (mvuZodMod && mvuZodMod.z) return mvuZodMod.z;
  if (typeof z !== 'undefined' && z) return z;
  const hostWin = getHostWindow();
  if (hostWin && hostWin.z) return hostWin.z;
  return null;
}

function publishVarStructLoadedFlag() {
  const key = ALLOWED_GLOBAL_KEYS.WUWA_VARSTRUCT_LOADED;
  const hostWin = getHostWindow();
  const targets = [
    typeof globalThis !== 'undefined' ? globalThis : null,
    typeof window !== 'undefined' ? window : null,
    hostWin,
    typeof top !== 'undefined' ? top : null,
  ];
  for (const t of targets) {
    if (!t) continue;
    try {
      t[key] = true;
    } catch {
      // ignore cross-origin
    }
  }
}

function runOnDomReady(fn) {
  const hostWin = getHostWindow();
  const jq = (hostWin && hostWin.jQuery) || (typeof $ === 'function' ? $ : null);
  if (jq) {
    jq(() => fn());
  } else if (typeof document !== 'undefined' && document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', () => fn(), { once: true });
  } else {
    fn();
  }
}

function notifyLoadError(err) {
  console.error('[WuWa VarSchema V2] 注册失败:', err);
  const hostWin = getHostWindow();
  const toaster = (hostWin && hostWin.toastr) || (typeof toastr !== 'undefined' ? toastr : null);
  if (toaster && typeof toaster.error === 'function') {
    toaster.error('变量结构加载失败，请检查网络或刷新重试');
  }
}

function importWithTimeout(url, timeoutMs) {
  let timerId = null;
  const timeoutPromise = new Promise((_, reject) => {
    timerId = setTimeout(() => {
      reject(new Error(`加载超时 (${timeoutMs}ms): ${url}`));
    }, timeoutMs);
  });
  return Promise.race([importRemoteEsm(url), timeoutPromise]).finally(() => {
    if (timerId !== null) clearTimeout(timerId);
  });
}

async function loadMvuZodWithFallback(isDisposed) {
  let lastErr = null;
  for (const url of MVU_ZOD_URLS) {
    if (isDisposed()) return null;
    try {
      const mod = await importWithTimeout(url, CDN_TIMEOUT_MS);
      if (isDisposed()) return null;
      if (mod && typeof mod.registerMvuSchema === 'function') {
        return mod;
      }
      throw new Error('mvu_zod.js 缺少 registerMvuSchema 导出');
    } catch (err) {
      if (isDisposed()) return null;
      lastErr = err;
      console.warn(`[WuWa VarSchema V2] 加载 ${url} 失败，尝试下一镜像:`, err);
    }
  }
  if (isDisposed()) return null;
  throw lastErr || new Error('未能从 mvu_zod.js 获取 registerMvuSchema 函数');
}

let disposed = false;

async function bootVarSchema() {
  disposed = false;
  let pollTimer = null;
  let pollWake = null;

  await mountSingletonRuntime('var-schema', {
    teardown() {
      disposed = true;
      if (pollTimer !== null) {
        clearTimeout(pollTimer);
        pollTimer = null;
      }
      if (pollWake) {
        const wake = pollWake;
        pollWake = null;
        wake();
      }
    },
  });

  const mvuZodMod = await loadMvuZodWithFallback(() => disposed);
  if (disposed || !mvuZodMod) return;

  const registerMvuSchema = mvuZodMod.registerMvuSchema;

  let zodRef = resolveZodInstance(mvuZodMod);
  const start = Date.now();
  while (!zodRef && Date.now() - start < ZOD_WAIT_TIMEOUT_MS) {
    if (disposed) return;
    await new Promise((resolve) => {
      pollWake = resolve;
      pollTimer = setTimeout(() => {
        pollTimer = null;
        pollWake = null;
        resolve();
      }, ZOD_POLL_INTERVAL_MS);
    });
    if (disposed) return;
    zodRef = resolveZodInstance(mvuZodMod);
  }
  if (disposed) return;
  if (!zodRef) {
    throw new Error('未检测到宿主 Zod (z) 实例');
  }

  const schema = buildWuwaMvuSchema(zodRef);
  runOnDomReady(() => {
    if (disposed) return;
    try {
      registerMvuSchema(schema);
      publishVarStructLoadedFlag();
      console.log('【核心变量结构 V2】已注册 (__wuwa_varstruct_loaded__)。');
    } catch (err) {
      if (!disposed) notifyLoadError(err);
    }
  });
}

bootVarSchema().catch((err) => {
  if (disposed) return;
  notifyLoadError(err);
});
