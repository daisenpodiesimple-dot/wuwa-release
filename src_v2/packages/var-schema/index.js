/**
 * @file index.js
 * @description `var-schema`（变量结构）V2 主入口：动态拉取 `mvu_zod` 并注册 MVU 核心变量结构
 */

import { ALLOWED_GLOBAL_KEYS } from '../../shared/contracts/registry.js';
import { getHostWindow, mountSingletonRuntime } from '../../shared/bridge/host.js';
import { buildWuwaMvuSchema } from './core/schema-builder.js';

const MVU_ZOD_URL = 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_resource/dist/util/mvu_zod.js';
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

async function bootVarSchema() {
  let disposed = false;
  await mountSingletonRuntime('var-schema', {
    teardown() {
      disposed = true;
    },
  });

  const mvuZodMod = await importRemoteEsm(MVU_ZOD_URL);
  if (disposed) return;

  const registerMvuSchema = mvuZodMod && mvuZodMod.registerMvuSchema;
  if (typeof registerMvuSchema !== 'function') {
    throw new Error('未能从 mvu_zod.js 获取 registerMvuSchema 函数');
  }

  let zodRef = resolveZodInstance(mvuZodMod);
  const start = Date.now();
  while (!zodRef && Date.now() - start < 8000) {
    await new Promise((r) => setTimeout(r, 150));
    zodRef = resolveZodInstance(mvuZodMod);
  }
  if (!zodRef) {
    throw new Error('未检测到宿主 Zod (z) 实例');
  }
  if (disposed) return;

  const schema = buildWuwaMvuSchema(zodRef);
  runOnDomReady(() => {
    if (disposed) return;
    registerMvuSchema(schema);
    publishVarStructLoadedFlag();
    console.log('【核心变量结构 V2】已注册 (__wuwa_varstruct_loaded__)。');
  });
}

bootVarSchema().catch((err) => {
  console.error('[WuWa VarSchema V2] 注册失败:', err);
});
