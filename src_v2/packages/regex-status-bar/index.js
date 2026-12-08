/**
 * @file index.js
 * @description [状态栏]MVU浪潮状态栏 极简占位清理留存入口（完整状态栏已迁移至 `src_v2/packages/status-bar/`）
 *
 * 说明：本包不再向正则替换产物注入前端 HTML/CSS/JS，仅保留极简空替换正则以隐藏 MVU 自动追加的 `<StatusPlaceHolderImpl/>` 标记。
 */

export function noop() {}
