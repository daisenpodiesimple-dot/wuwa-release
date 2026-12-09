# terminal / me-settings — 我与全局设置

> 「我」标签页、全局设置弹窗、图标管理、聊天总结与存储配置（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (8)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/storage-config.js` (381L) | 飞讯聊天记录、乐观待落盘队列、群聊、未读数、全局配置与记忆摘要存储读写 | `buildMsgCountLimit:303, buildMsgCountLine:299, calcMsgCount:290, createDefaultGlobalConfig:138, fxAppendLogsOptimistic:52, fxDecodeKey:134, fxEncodeKey:130, fxPurgePendingLogs:91` (+22) | — |
| `core/summary-engine.js` (255L) | 飞讯记忆归档自愈清道夫、队列内联归档与后台 4s 限流归档处理器 | `checkAndEnqueueSummaries:16, fxExecuteSummaryChunk:90, fxRunInlineSummariesIfNeeded:178, startSummaryProcessor:215` | — |
| `data/terminal-icons.js` (41L) | 终端悬浮球二维扁平图标清单（存储于 GitHub TerminalIc… | `DEFAULT_TERMINAL_ICON_ID:33, TERMINAL_ICONS:21, resolveTerminalIconItem:35` | — |
| `ui/api-summary-modals-ui.js` (285L) | 飞讯独立自定义 API 设置视图与预设管理（记忆归档弹窗已拆至 sum… | `bindApiAndSummaryModalsEvents:67, bindSummaryModalEvents:38, clearThinkPolling:38, openApiSettingsView:45, openSummaryModal:38, renderSummaryList:38` | shared:utils/dom |
| `ui/me-tab-ui.js` (334L) | 终端「我」页签与一级「设置」列表、本人头像/个性签名、关于角色卡与快捷… | `bindMeTabEvents:165, openAboutCardView:107, renderAboutCardView:96, renderMeTab:128` | shared:contracts/registry,utils/dom,contracts/economy-constants · gk:WUWA_V2_SYNC_HUB |
| `ui/settings-modals-ui.js` (348L) | 终端内嵌二级设置视图控制（界面与显示、终端图标、存储空间、消息与记忆、… | `bindNumEdit:40, bindSettingsModalsEvents:131, fxPaintSlider:33, fxPaintSliders:35, fxSyncSeg:28, openFeixunSettingsView:63, openGeneralSettingsView:62, runClearFxImageCache:64` (+2) | shared:utils/dom |
| `ui/summary-modal-ui.js` (215L) | 飞讯记忆归档日志弹窗（列表展示、重新扫描、全部重置、单条删除与行内编辑） | `bindSummaryModalEvents:168, openSummaryModal:56, renderSummaryList:24` | shared:utils/dom |
| `ui/terminal-icon-settings-ui.js` (128L) | 通用设置中的「终端图标」卡片交互：3x3 图标网格、隐藏背景圆盘、悬浮… | `bindTerminalIconSettingsEvents:71, ensureTerminalIconGridRendered:22, fillTerminalIconSettingsUI:61` | shared:utils/dom |
## HTML 模板 (1)
- **`ui/templates/settings-views.html` (348L)**：#id 共 126 个（`#fx-cfg*`×39, `#fx-api*`×17, `#fx-radio*`×16, `#fx-about*`×8, `#fx-reset*`×6, `#fx-view*`×5）；区块 `#fx-view-set-general:1-93`, `#fx-view-set-feixun:95-235`, `#fx-view-set-radio:237-282`, `#fx-view-api:284-323`, `#fx-view-about:325-347`
<!-- AUTO-GEN:END -->
