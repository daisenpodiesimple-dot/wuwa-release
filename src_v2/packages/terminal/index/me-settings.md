# terminal / me-settings — 我与全局设置

> 「我」标签页、全局设置弹窗、图标管理、聊天总结与存储配置（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (12)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/font-loader.js` (113L) | 字体按需下载、解码校验与独立 IndexedDB 缓存。 | `FONT_CACHE_SPEC:11, createFontLoader:14` | — |
| `core/font-web-loader.js` (75L) | 思源网页字体样式按需挂载，字形分片由浏览器加载与缓存。 | `createWebFontLoader:5` | — |
| `core/storage-config.js` (411L) | 飞讯聊天记录、乐观待落盘队列、群聊、未读数、全局配置与记忆摘要存储读写 | `buildMsgCountLimit:333, buildMsgCountLine:329, calcMsgCount:320, createDefaultGlobalConfig:166, fxAppendLogsOptimistic:80, fxDecodeKey:162, fxEncodeKey:158, fxPurgePendingLogs:119` (+23) | — |
| `core/summary-engine.js` (266L) | 飞讯记忆归档自愈清道夫、队列内联归档与后台 4s 限流归档处理器 | `checkAndEnqueueSummaries:18, fxExecuteSummaryChunk:98, fxRunInlineSummariesIfNeeded:189, startSummaryProcessor:226` | — |
| `data/terminal-fonts.js` (49L) | 终端可选字体清单与精确文件版本，本地下载字体与按字形分片加载的网页字体。 | `SYSTEM_FONT_STACK:6, TERMINAL_FONTS:8` | — |
| `data/terminal-icons.js` (41L) | 终端悬浮球二维扁平图标清单（存储于 GitHub TerminalIc… | `DEFAULT_TERMINAL_ICON_ID:33, TERMINAL_ICONS:21, resolveTerminalIconItem:35` | — |
| `ui/api-summary-modals-ui.js` (317L) | 飞讯独立自定义 API 设置视图与预设管理（记忆归档弹窗已拆至 sum… | `bindApiAndSummaryModalsEvents:73, bindSummaryModalEvents:40, clearThinkPolling:40, openApiSettingsView:47, openSummaryModal:40, renderSummaryList:40` | shared:utils/dom |
| `ui/font-settings-ui.js` (91L) | 通用设置字体选择、下载进度、重试与取消过期切换。 | `bindFontSettings:12` | shared:bridge/host |
| `ui/me-tab-ui.js` (336L) | 终端「我」页签与一级「设置」列表、本人头像/个性签名、关于角色卡与快捷… | `bindMeTabEvents:166, openAboutCardView:108, renderAboutCardView:97, renderMeTab:129` | shared:contracts/registry,utils/dom,contracts/economy-constants · gk:WUWA_V2_SYNC_HUB |
| `ui/settings-modals-ui.js` (355L) | 终端内嵌二级设置视图控制（界面与显示、终端图标、存储空间、消息与记忆、… | `bindNumEdit:42, bindSettingsModalsEvents:134, fxPaintSlider:35, fxPaintSliders:37, fxSyncSeg:30, openFeixunSettingsView:65, openGeneralSettingsView:64, runClearFxImageCache:66` (+2) | shared:utils/dom |
| `ui/summary-modal-ui.js` (215L) | 飞讯记忆归档日志弹窗（列表展示、重新扫描、全部重置、单条删除与行内编辑） | `bindSummaryModalEvents:168, openSummaryModal:56, renderSummaryList:24` | shared:utils/dom |
| `ui/terminal-icon-settings-ui.js` (128L) | 通用设置中的「终端图标」卡片交互：3x3 图标网格、隐藏背景圆盘、悬浮… | `bindTerminalIconSettingsEvents:71, ensureTerminalIconGridRendered:22, fillTerminalIconSettingsUI:61` | shared:utils/dom |
## HTML 模板 (1)
- **`ui/templates/settings-views.html` (386L)**：#id 共 143 个（`#fx-cfg*`×43, `#fx-api*`×17, `#fx-radio*`×16, `#fx-about*`×8, `#fx-wallpaper*`×7, `#fx-font*`×6）；区块 `#fx-view-set-general:1-106`, `#fx-view-set-feixun:108-264`, `#fx-view-set-radio:266-311`, `#fx-view-api:313-361`, `#fx-view-about:363-385`
<!-- AUTO-GEN:END -->
