# terminal / me-settings — 我与全局设置

> 「我」标签页、全局设置弹窗、图标管理、聊天总结与存储配置（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (15)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/font-loader.js` (113L) | 字体按需下载、解码校验与独立 IndexedDB 缓存。 | `FONT_CACHE_SPEC:11, createFontLoader:14` | — |
| `core/font-web-loader.js` (75L) | 思源网页字体样式按需挂载，字形分片由浏览器加载与缓存。 | `createWebFontLoader:5` | — |
| `core/storage-config.js` (417L) | 飞讯聊天记录、乐观待落盘队列、群聊、未读数、全局配置与记忆摘要存储读写 | `buildMsgCountLimit:339, buildMsgCountLine:335, calcMsgCount:326, createDefaultGlobalConfig:167, fxAppendLogsOptimistic:81, fxDecodeKey:163, fxEncodeKey:159, fxPurgePendingLogs:120` (+23) | — |
| `core/summary-engine.js` (273L) | 飞讯记忆归档自愈清道夫、队列内联归档与后台 4s 限流归档处理器 | `checkAndEnqueueSummaries:19, fxExecuteSummaryChunk:99, fxRunInlineSummariesIfNeeded:196, startSummaryProcessor:233` | — |
| `data/terminal-fonts.js` (49L) | 终端可选字体清单与精确文件版本，本地下载字体与按字形分片加载的网页字体。 | `SYSTEM_FONT_STACK:6, TERMINAL_FONTS:8` | — |
| `data/terminal-icons.js` (41L) | 终端悬浮球二维扁平图标清单（存储于 GitHub TerminalIc… | `DEFAULT_TERMINAL_ICON_ID:33, TERMINAL_ICONS:21, resolveTerminalIconItem:35` | — |
| `ui/api-preset-settings-ui.js` (270L) | API 设置页「生成预设」卡片绑定：使用内置预设防误触确认、子树收起记… | `DISABLE_BUILTIN_PRESET_CONFIRM:42, EXTERNAL_TURING_CONFLICT_SUFFIX:26, TOOL_CALL_MODE_HINTS:29, VALID_THINK_MODES:25, bindApiPresetSettings:115, detectExternalTuringRunning:54, formatAutoAdaptStatus:67, formatToolCallModeHint:61` (+4) | shared:utils/dom |
| `ui/api-summary-modals-ui.js` (267L) | 飞讯独立自定义 API 设置视图与预设管理（记忆归档弹窗已拆至 sum… | `bindApiAndSummaryModalsEvents:60, bindSummaryModalEvents:35, clearThinkPolling:35, openApiSettingsView:41, openSummaryModal:35, renderSummaryList:35` | shared:utils/dom |
| `ui/font-settings-ui.js` (95L) | 通用设置字体选择、下载进度、重试与取消过期切换。 | `bindFontSettings:12` | shared:bridge/host |
| `ui/me-profile-dossier.js` (239L) | 「我」页签 3 卡片概览条（贝币/好友动态/CG 收藏）与状态栏双向同… | `bindMeProfileDossier:180, renderMeProfileDossier:104` | shared:utils/dom,bridge/tavern-api,contracts/mvu-keys,contracts/economy-constants |
| `ui/me-tab-ui.js` (376L) | 终端「我」页签与一级「设置」列表、本人头像/个性签名、关于角色卡与快捷… | `bindMeTabEvents:186, openAboutCardView:110, renderAboutCardView:99, renderMeTab:131` | shared:contracts/registry,utils/dom,contracts/economy-constants · gk:WUWA_V2_SYNC_HUB |
| `ui/quick-settings.js` (180L) | 通用设置里的快捷入口。仅控制本卡脚本按钮，不读写玩家的快速回复集。 | `bindBallVisibility:12, bindQuickSettings:24` | shared:bridge/host,contracts/registry,contracts/events,contracts/quick-buttons · ev:QUICK_CHANGED · gk:WUWA_V2_SYNC_HUB · act:quick-icon:47 |
| `ui/settings-modals-ui.js` (400L) | 终端内嵌二级设置视图控制（界面与显示、终端图标、存储空间、消息与记忆、… | `bindNumEdit:48, bindSettingsModalsEvents:128, fxPaintSlider:40, fxPaintSliders:41, fxSyncSeg:39, openFeixunSettingsView:66, openGeneralSettingsView:65, runClearFxImageCache:67` (+2) | shared:utils/dom · act:fx-theme-mode:45,fx-theme-mode:332 |
| `ui/summary-modal-ui.js` (215L) | 飞讯记忆归档日志弹窗（列表展示、重新扫描、全部重置、单条删除与行内编辑） | `bindSummaryModalEvents:168, openSummaryModal:56, renderSummaryList:24` | shared:utils/dom |
| `ui/terminal-icon-settings-ui.js` (128L) | 通用设置中的「终端图标」卡片交互：3x3 图标网格、隐藏背景圆盘、悬浮… | `bindTerminalIconSettingsEvents:71, ensureTerminalIconGridRendered:22, fillTerminalIconSettingsUI:61` | shared:utils/dom |
## HTML 模板 (3)
- **`ui/templates/quick-settings.html` (28L)**：#id 共 9 个（`#fx-quick*`×6, `#fx-ball*`×2, `#fx-show*`×1）；区块 `#fx-ball-switch:1-4`, `#fx-ball-entry-note:2-2`, `#fx-quick-settings:5-27`, `#fx-quick-count:6-6`, `#fx-quick-items:8-8`, `#fx-quick-picker:9-19`, `#fx-quick-preview:21-21`；`data-action`：`quick-apply:13`, `quick-clear:16`, `quick-original:17`, `quick-reset:24`
- **`ui/templates/settings-general.html` (151L)**：#id 共 37 个（`#fx-cfg*`×7, `#fx-font*`×6, `#fx-reset*`×4, `#fx-icon*`×4, `#fx-theme*`×3, `#fx-pc*`×2）；区块 `#fx-view-set-general:1-150`；`data-action`：`pc-companion-mode:9`, `pc-companion-mode:10`, `pc-companion-mode:11`, `pc-companion-mode:12`, `mobile-window-mode:15`, `mobile-window-mode:15` (+3)
- **`ui/templates/settings-views.html` (340L)**：#id 共 125 个（`#fx-cfg*`×34, `#fx-api*`×19, `#fx-radio*`×16, `#fx-about*`×10, `#fx-wallpaper*`×7, `#fx-jb*`×7）；区块 `#fx-view-set-feixun:1-157`, `#fx-view-set-radio:159-204`, `#fx-view-api:206-280`, `#fx-view-about:282-307`, `#fx-view-credits:309-339`
<!-- AUTO-GEN:END -->
