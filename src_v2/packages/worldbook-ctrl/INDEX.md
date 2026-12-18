# worldbook-ctrl — 开发速查索引（L2）

> 契约见 [SPEC.md](./SPEC.md)。Zone A 不写行号，改码先按路由选 1~2 个文件。

## 1. 任务意图 → 首看文件路由

- **主循环与调度**：`index.js`, `core/master-loop.js`
- **Pro/Lite 淘汰队列**：`core/pro-scan-overrides.js`, `core/pro-queue-engine.js`, `core/entry-scanner.js`（`tests/side-gating-force-advance.test.mjs`）
- **跨版本临时蓝灯 `WUWA_WB_CTRL`**：`core/jump-summary-bridge.js`, `core/jump-selector.js`, `core/entry-meta.js`（`tests/jump-handoff-wb.test.mjs`）
- **蓝灯同步与写盘**：`core/blue-strategy-sync.js`, `core/worldbook-ops.js`
- **杂项分类与干跑探测**：`core/other-classifier.js`, `core/other-dryrun-queue.js`
- **面板与悬浮窗**：`ui/switcher-panel.js`, `ui/float-monitor.js`, `ui/panel-tab-chars.js`, `ui/panel-tab-stories.js`, `ui/other-entries-tab.js`, `ui/other-entries-events.js`

## 2. 关键运行态

- **`SWITCHER_STATE` / `WB_STATE` (`core/state.js`)**：`{ autoMode, floatVisible, floatPos, simpTradMode, floatSizeMode, uiDarkMode, minimalMode }`
- **`runtimeState` (`core/state.js`)**：`{ disposed, autoBlueUids, manualBlueUids, tempJumpBlue, autoBlueInitDone, inputOverrideActive, floatProExpanded, currentView }`
- **`OTHER_ENTRIES_STATE` (`core/state.js`)**：`{ allEntries, classified, entryByUid, classifiedByUid, uidToClassifiedItem, hiddenUids, triggeredUids, triggeredTokenCount, _pendingWrites }`
- **`roundWb` (`core/master-loop.js`)**：`{ enables: Map, strategies: Map }`，轮末 `flushRoundWorldbookPatch(roundWb)` 合并单次写书

## 3. 37 项 `data-action` 与 `data/styles.js` 分区

- **悬浮窗** (`ui/float-monitor.js`)：`float-{expand,dark,size,close}`
- **面板壳** (`ui/switcher-panel.js`)：`panel-{close,simp-trad,search-clear,toggle-auto,toggle-float,float-size,settings,info}, tab-{chars,stories,summaries,others}`
- **角色页** (`ui/panel-tab-chars.js`)：`chars-all-{pro,lite,virgin,nonvirgin}, char-{pin,pro,lite,virgin}`
- **剧情/梗概** (`ui/panel-tab-stories.js`)：`stories-all-{on,off}, story-{toggle,strategy}`
- **条目页** (`ui/other-entries-tab.js`, `ui/other-entries-events.js`)：`other-{search-clear,l1-toggle,l2-toggle,l2-allon,l2-alloff,item-toggle,detect,reload,allon}`
- **`data/styles.js` (`#wuwa-wb-styles`)**：5 段依次为 `#wb-float-monitor`、壳 `#wb-switcher-panel`、角色 `.wb-item-*`/`.wb-seg-*`、剧情 `.wb-story-*`/`.wb-strategy-btn`、条目 `.wb-other-*`

## 4. 红线

- **`isValidUid` 兼容 `uid === 0`**：禁写 `if (uid)` 误杀 0 号条目。
- **`enqueueWorldbookWrite`**：写书必走 `core/host-env.js` 队列封装 `updateWorldbookQueued`。
- **`disposed` 守卫**：异步/防抖/UI 回调必查 `runtimeState.disposed`。

<!-- AUTO-GEN:START -->
## 源码符号与行号速查（自动生成，勿手改）

### JS 模块 (27)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/blue-strategy-sync.js` (216L) | 剧情/梗概词条自动蓝灯 (auto… | `cleanupResidualAutoBlue:24, syncAutoBlueStrategies:58, toggleStrategy:152` | — |
| `core/entry-meta.js` (182L) | 世界书标题括号标记（`[支线]` … | `COMPANION_TITLE_RE:11, EXCLUDED_MAINLINE_VERSIONS:17, SIDE_TITLE_TAG_RE:13` (+7) | sh:companion |
| `core/entry-scanner.js` (294L) | 世界书词条解析、Pro/Lite … | `checkAutoBlueActivation:132, checkStoryActivation:121, extractSummaryVersion:40` (+16) | sh:common |
| `core/host-env.js` (95L) | 世界书控制宿主环境薄桥接（复用 s… | `alertDialog:37, assignGlobalVars:42, clearChatVar:17` (+26) | sh:host(+3)·ev:WORLDBOOK_STATE |
| `core/jump-selector.js` (285L) | 跨版本/分幕跳转的载荷规范化与临时… | `getNormalizedStoryMeta:108, getNormalizedSummaryMeta:95, isSegmentCovered:121` (+2) | sh:common |
| `core/jump-summary-bridge.js` (309L) | 跨版本剧情跳转与世界书梗概 (🎬… | `TEMP_SUMMARIES_CHANGED_EVENT:33, activateTempJumpSummaries:219, checkTempJumpBlueExpiry:275` (+5) | sh:registry(+2)·ev:WB_TEMP_SUMMARIES_CHANGED·gk:WUWA_WB_CTRL |
| `core/master-loop.js` (284L) | 事件+低频兜底主调度器（防重入互斥… | `floatScanAndRefresh:51, masterLoop:229, turnOffAutoModeCleanup:253` | — |
| `core/other-classifier.js` (276L) | 📖「条目」标签页静态分类器：首码… | `buildClassifiedOtherEntries:147, classifyNonCharEntry:105, cleanOtherEntryName:92` (+6) | — |
| `core/other-dryrun-queue.js` (323L) | 📖「条目」标签页防抖合并写队列、… | `flushOtherEntryWrites:57, queueOtherEntryWrite:45, runOtherEntriesDetection:231` | sh:common(+2) |
| `core/pro-queue-engine.js` (368L) | 优先级 3：常规环境在场状态扫描与… | `logicScanContext:27` | sh:common |
| `core/pro-scan-overrides.js` (246L) | 角色在场匹配辅助函数、优先级 1（… | `logicScanFloorZero:181, logicScanInput:96, matchFemalePresence:56` (+1) | sh:common |
| `core/state.js` (341L) | 世界书控制运行态单例、设置持久化（… | `OTHER_ENTRIES_STATE:97, SWITCHER_STATE:54, TEMP_JUMP_BLUE_VAR_KEY:19` (+23) | sh:host(+2) |
| `core/worldbook-ops.js` (398L) | 世界书条目开关/策略写入、轮末合并… | `applyChanges:43, applyStrategyChanges:69, applyVirginUpdate:330` (+6) | sh:common |
| `core/wuwa-meta.js` (8L) | 世界书标题解析与跨版本跳转选择器的… | — | — |
| `data/config.js` (197L) | 世界书控制静态配置、配色表、分类映… | `DETAIL_TEXT:135, OTHER_ENTRIES_CONFIG:50, SWITCHER_CONFIG:12` (+7) | sh:registry(+1)·gk:SWITCHER_CONFIG |
| `data/styles-components.js` (203L) | 世界书控制面板内部组件样式（角色卡… | `WB_COMPONENTS_CSS:6` | — |
| `data/styles.js` (351L) | 世界书控制 iOS 18 Liqu… | `ensureWbStyles:329, removeWbStyles:343` | sh:tavern-api |
| `index.js` (212L) | WuWa 世界书控制 V2 主装配… | `bootWorldbookCtrl:193` | sh:host(+5)·ev:WORLDBOOK_OPEN(+1) |
| `ui/float-monitor.js` (385L) | 实时监控悬浮窗 (#wb-floa… | `createFloatingWindow:244, destroyFloatingWindow:374, refreshFloatingWindowContent:93` (+3) | sh:dom·act:float-expand:150(+4) |
| `ui/icons.js` (102L) | 世界书控制轻量矢量 SVG 图标集… | `ICON_BACK_CHEVRON:11, ICON_CHEVRON_DOWN:49, ICON_CLOSE:12` (+20) | — |
| `ui/other-entries-events.js` (364L) | 📖「条目」标签页委托交互：防抖搜… | `bindOtherSearchListener:143, getOtherTabActions:154, rollbackVisualByUid:25` (+1) | sh:common(+1) |
| `ui/other-entries-tab.js` (197L) | 「其他」标签页顶栏与分类折叠双列树… | `getOtherEntryLampSvg:19, renderOtherEntriesList:43, renderOtherEntriesView:168` | sh:dom·act:other-item-toggle:36(+8) |
| `ui/panel-markup.js` (114L) | 世界书控制主面板 HTML 骨架与… | `buildSwitcherPanelHtml:59, detectDocumentThemeHint:25, isReducedMotion:17` (+1) | act:panel-close:70(+13) |
| `ui/panel-position.js` (145L) | 世界书主面板视口居中、窄屏水平锁定… | `bindSwitcherPanelDrag:54, clampSwitcherPanel:31, computeSwitcherPanelBounds:16` (+1) | sh:dom |
| `ui/panel-tab-chars.js` (343L) | 主控制面板「角色」标签页批量渲染与… | `applySwitcherSearchFilter:88, computeWbFooterSummary:60, getCharsTabActions:278` (+6) | sh:common(+1)·act:chars-all-pro:215(+7) |
| `ui/panel-tab-stories.js` (191L) | 主控制面板「剧情」与「梗概」标签页… | `getStoriesTabActions:133, renderGlobalButtonsStories:176, renderGlobalButtonsSummaries:180` (+2) | sh:common(+1)·act:stories-all-on:50(+3) |
| `ui/switcher-panel.js` (390L) | 世界书控制主面板 (#wb-swi… | `closeSwitcherPanel:356, createSwitcherPanel:261, destroySwitcherPanel:371` (+6) | sh:panel-keyboard(+3)·ev:TERMINAL_RETURN |

### 关联单测
- `src_v2/tests/jump-handoff-wb.test.mjs` (542L)
- `src_v2/tests/side-gating-force-advance.test.mjs` (194L)
- `src_v2/tests/terminal-pc-wallet-payment.test.mjs` (119L)
- `src_v2/tests/terminal-ux-backdrop-delights.test.mjs` (779L)
- `src_v2/tests/worldbook-ios-ui.test.mjs` (1550L)（聚合测试段：`R10: 世界书面板窄屏免疫 html 0px…:1532`）
<!-- AUTO-GEN:END -->
