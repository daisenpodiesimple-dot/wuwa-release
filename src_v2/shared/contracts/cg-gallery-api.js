/**
 * @file cg-gallery-api.js
 * @description 跨模块契约：终端内置 CG 图鉴公共接口与 FeixunShared 状态挂载器
 *
 * 消费者：
 *   - `[开场白]鸣潮开场` (`env-restore.js`): 检测 `openCGGallery` 与 `#fx-global-status`
 *   - 正文 `<pic>` / `.cg-card` 图卡与外部扩展：调用 `openCGGallery(角色?)` 等公共方法
 */

import { ALLOWED_GLOBAL_KEYS } from './registry.js';
import { getHostWindow } from '../bridge/host.js';

function exposeAcrossRealms(key, value) {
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
      t[key] = value;
    } catch {
      // ignore cross-origin top frame
    }
  }
}

/**
 * 向全局暴露 FeixunShared 队列心跳句柄
 * @param {{ isReady: boolean, queueLength: number }} sharedObj
 */
export function publishFeixunShared(sharedObj) {
  exposeAcrossRealms(ALLOWED_GLOBAL_KEYS.FEIXUN_SHARED, sharedObj);
}

/**
 * 向全局暴露 CG 图鉴全部公共接口与支持角色列表
 * @param {{
 *   openCGGallery: (charName?: string) => void,
 *   recordCGUnlock: (src: string) => Promise<void>,
 *   cgSwitchImg: (btn: HTMLElement) => Promise<void>,
 *   openCGFull: (img: HTMLImageElement) => void,
 *   cgImgOnLoad: (img: HTMLImageElement) => Promise<void>,
 *   matchCGCharacter: (name: string) => string | null,
 *   characters: string[],
 * }} api
 */
export function publishCgGalleryGlobals(api) {
  exposeAcrossRealms(ALLOWED_GLOBAL_KEYS.OPEN_CG_GALLERY, api.openCGGallery);
  exposeAcrossRealms(ALLOWED_GLOBAL_KEYS.RECORD_CG_UNLOCK, api.recordCGUnlock);
  exposeAcrossRealms(ALLOWED_GLOBAL_KEYS.CG_SWITCH_IMG, api.cgSwitchImg);
  exposeAcrossRealms(ALLOWED_GLOBAL_KEYS.OPEN_CG_FULL, api.openCGFull);
  exposeAcrossRealms(ALLOWED_GLOBAL_KEYS.CG_IMG_ON_LOAD, api.cgImgOnLoad);
  exposeAcrossRealms(ALLOWED_GLOBAL_KEYS.MATCH_CG_CHARACTER, api.matchCGCharacter);
  exposeAcrossRealms(ALLOWED_GLOBAL_KEYS.CG_CHARACTERS, api.characters);
}

/**
 * 更新全局 __CG_CHARACTERS__ 角色清单（远程 cg_map 热更新后调用）
 * @param {string[]} characters
 */
export function updateCgCharactersGlobal(characters) {
  exposeAcrossRealms(ALLOWED_GLOBAL_KEYS.CG_CHARACTERS, characters);
}
