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

### JS 模块 (23)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/blue-strategy-sync.js` (216L) | 剧情/梗概词条自动蓝灯 (autoBlue) 与手动常驻蓝灯 (man… | `cleanupResidualAutoBlue:24, syncAutoBlueStrategies:58, toggleStrategy:152` | — |
| `core/entry-meta.js` (182L) | 世界书标题括号标记（`[支线]` / `[伴星]` / `(P1-P4… | `COMPANION_TITLE_RE:11, EXCLUDED_MAINLINE_VERSIONS:17, SIDE_TITLE_TAG_RE:13, SIMP_TAG_RE:15, SUMMARY_PART_RANGE_RE:14, TRAD_TAG_RE:16, extractEntryVersion:53, getSimpTradType:46` (+2) | shared:contracts/companion |
| `core/entry-scanner.js` (294L) | 世界书词条解析、Pro/Lite 配对、简繁/MVU 标签识别、剧情四… | `checkAutoBlueActivation:132, checkStoryActivation:121, extractSummaryVersion:40, getCoreName:17, getEntryType:24, getFullContextVar:80, getMvuModeType:30, getSimpTradType:15` (+11) | shared:utils/common |
| `core/host-env.js` (90L) | 世界书控制宿主环境薄桥接（复用 shared/bridge 与 sha… | `alertDialog:32, assignGlobalVars:37, clearChatVar:17, confirmDialog:26, dispatchHostEvent:23, getByPath:17, getChatMessagesSafe:42, getChatVars:17` (+20) | shared:bridge/host,bridge/tavern-api,utils/common,contracts/events |
| `core/jump-selector.js` (285L) | 跨版本/分幕跳转的载荷规范化与临时蓝灯条目匹配算法 | `getNormalizedStoryMeta:108, getNormalizedSummaryMeta:95, isSegmentCovered:121, normalizeJumpPayload:14, selectTempJumpEntries:152` | shared:utils/common |
| `core/jump-summary-bridge.js` (308L) | 跨版本剧情跳转与世界书梗概 (🎬️) 临时蓝灯联动桥接器及 WUWA… | `TEMP_SUMMARIES_CHANGED_EVENT:33, activateTempJumpSummaries:219, checkTempJumpBlueExpiry:275, clearTempJumpSummaries:271, getTempJumpSummaryState:59, normalizeVersionList:44, publishWuwaWbCtrl:289, unpublishWuwaWbCtrl:300` | shared:contracts/registry,bridge/host,contracts/events · ev:WB_TEMP_SUMMARIES_CHANGED · gk:WUWA_WB_CTRL |
| `core/master-loop.js` (284L) | 事件+低频兜底主调度器（防重入互斥锁、页面可见性守卫、单轮共享 rou… | `floatScanAndRefresh:51, masterLoop:229, turnOffAutoModeCleanup:253` | — |
| `core/other-classifier.js` (274L) | 📖「条目」标签页静态分类器：首码点 Emoji 识别、VS16 彩色… | `buildClassifiedOtherEntries:147, classifyNonCharEntry:105, cleanOtherEntryName:92, cpLookup:33, emojiDisplay:24, firstCodePoint:20, isOtherEntryTriggered:225, loadOtherEntriesData:237` (+1) | — |
| `core/other-dryrun-queue.js` (323L) | 📖「条目」标签页防抖合并写队列、世界书干跑触发检测 (getWorl… | `flushOtherEntryWrites:57, queueOtherEntryWrite:45, runOtherEntriesDetection:231` | shared:utils/common,utils/dom,bridge/lifecycle |
| `core/pro-queue-engine.js` (368L) | 优先级 3：常规环境在场状态扫描与七类队列式惰性淘汰引擎 (logic… | `logicScanContext:27` | shared:utils/common |
| `core/pro-scan-overrides.js` (246L) | 角色在场匹配辅助函数、优先级 1（开场指令接管）与优先级 2（楼层 0… | `logicScanFloorZero:181, logicScanInput:96, matchFemalePresence:56, parsePresentFlag:27` | shared:utils/common |
| `core/state.js` (340L) | 世界书控制运行态单例、设置持久化（localStorage + Tav… | `OTHER_ENTRIES_STATE:96, SWITCHER_STATE:54, TEMP_JUMP_BLUE_VAR_KEY:19, clearChatTransientCaches:192, clearOtherEntriesData:134, createEmptyTempJumpBlue:21, currentData:64, isProtectedBlueUid:308` (+18) | shared:bridge/host,utils/common,utils/dom |
| `core/worldbook-ops.js` (398L) | 世界书条目开关/策略写入、轮末合并提交、简繁切换、MVU 简约同步、处… | `applyChanges:43, applyStrategyChanges:69, applyVirginUpdate:330, cleanupMvuModeEntries:279, cleanupSimpTradEntries:204, executeMvuModeSwitch:238, executeSimpTradSwitch:139, flushRoundWorldbookPatch:97` (+1) | shared:utils/common |
| `core/wuwa-meta.js` (8L) | 世界书标题解析与跨版本跳转选择器的统一导出入口（兼容外部单测导入路径） | — | — |
| `data/config.js` (200L) | 世界书控制静态配置、配色表、分类映射与文案常量 | `DETAIL_TEXT:135, OTHER_ENTRIES_CONFIG:46, SWITCHER_CONFIG:12, TUTORIAL_KEY:115, TUTORIAL_TEXT:117, buildSimpTradConfirmText:149, getFloatColors:163, publishSwitcherConfig:35` (+1) | shared:contracts/registry,bridge/host · gk:SWITCHER_CONFIG |
| `data/styles.js` (122L) | 世界书控制共享样式表注入与清理（替代高频重复内联 style 字符串） | `ensureWbStyles:102, removeWbStyles:114` | shared:bridge/tavern-api |
| `index.js` (203L) | WuWa 世界书控制 V2 主装配入口（事件驱动 + 低频兜底 + 完… | `bootWorldbookCtrl:184` | shared:bridge/host,bridge/lifecycle,contracts/events,utils/common(+1) · ev:WORLDBOOK_SYNCED |
| `ui/float-monitor.js` (346L) | 实时监控悬浮窗 (#wb-float-monitor)：深浅色、1x/… | `createFloatingWindow:227, destroyFloatingWindow:335, refreshFloatingWindowContent:76, wbClampFloat:46, wbFloatViewport:30` | shared:utils/dom · act:float-expand:133,float-dark:266,float-size:267(+1) |
| `ui/other-entries-events.js` (351L) | 📖「条目」标签页委托交互：防抖搜索、两级折叠、分组全开/全关、乐观单… | `bindOtherSearchListener:142, getOtherTabActions:153, rollbackVisualByUid:28, updateRowVisual:16` | shared:utils/common,utils/dom |
| `ui/other-entries-tab.js` (179L) | 📖「条目」标签页顶栏与分类折叠双列树批量渲染 | `renderOtherEntriesList:27, renderOtherEntriesView:150` | shared:utils/dom · act:other-item-toggle:20,other-search-clear:48,other-detect:50(+6) |
| `ui/panel-tab-chars.js` (254L) | 主控制面板「👥 角色」标签页批量渲染与委托交互：全员 Pro/Lit… | `getCharsTabActions:189, renderGlobalButtonsChars:125, renderListChars:140` | shared:utils/common,utils/dom · act:chars-all-pro:130,chars-all-lite:131,chars-all-virgin:135(+5) |
| `ui/panel-tab-stories.js` (164L) | 主控制面板「✍️ 剧情」与「🎬 梗概」标签页批量渲染与委托策略/开关… | `getStoriesTabActions:118, renderGlobalButtonsStories:149, renderGlobalButtonsSummaries:153, renderListStories:157, renderListSummaries:161` | shared:utils/common,utils/dom · act:stories-all-on:40,stories-all-off:41,story-strategy:90(+1) |
| `ui/switcher-panel.js` (323L) | 世界书控制主面板 (#wb-switcher-panel)：标签页路由… | `createSwitcherPanel:224, destroySwitcherPanel:312, loadDataAndRender:99, refreshUIIfOpen:117, switchTab:57` | shared:utils/panel-keyboard,bridge/host,utils/dom · act:panel-simp-trad:241,panel-close:242,tab-chars:246(+9) |

### 关联单测
- `src_v2/tests/jump-handoff-wb.test.mjs` (542L)
- `src_v2/tests/side-gating-force-advance.test.mjs` (194L)
<!-- AUTO-GEN:END -->
