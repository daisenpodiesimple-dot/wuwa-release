/**
 * @file feixun-mainline.js
 * @description 跨模块契约：终端向世界书 EJS 模板与正文卡片暴露的 `FeixunMainline` 桥接器
 *
 * 消费者：
 *   - 世界书 `10_📌飞讯正文联动（可关）[mvu_plot]`：通过 `FeixunMainline.readContext()` 实时读取可联络名单、待触发时间检查点与未同步后台消息摘要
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
      // ignore cross-origin frame
    }
  }
}

/**
 * 向全局及父窗口发布 `FeixunMainline` 接口
 * @param {{
 *   isEnabled: () => boolean,
 *   readContext: () => string,
 *   openThread?: (targetKey: string) => void,
 * }} bridge
 */
export function publishFeixunMainlineBridge(bridge) {
  exposeAcrossRealms(ALLOWED_GLOBAL_KEYS.FEIXUN_MAINLINE, bridge);
}
