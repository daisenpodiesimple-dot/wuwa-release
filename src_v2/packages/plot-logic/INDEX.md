# plot-logic — 开发速查索引（L2）

> 契约见 [SPEC.md](./SPEC.md)。Zone A 不写行号，改码先按路由打开 1~2 个文件。

## 1. 任务意图 → 首看文件与样式路由

- **总览 (Atlas)**：`ui/atlas-region-view.js`, `ui/atlas-wave-svg.js`｜`ui/styles/01-atlas-region.css`
- **路线树 / 叠卡**：`ui/version-stack-view.js`, `ui/branch-tree-model.js`, `ui/tree-svg-connectors.js`｜`ui/styles/01-route-tree.css`, `ui/styles/01-region-mobile.css`, `ui/styles/05-stack-minimal.css`
- **支线目录 (14 项)**：`ui/companions-view.js`, `ui/branch-tree-model.js`｜`ui/styles/03-companions.css`
- **卷宗与账本**：`ui/folio-view.js`, `ui/folio-model.js`, `ui/folio-dock.js`, `ui/folio-ledger.js`｜`ui/styles/02-folio-dock.css`
- **简洁模式 (0 图)**：`ui/minimal-views.js`, `ui/progress-model.js`｜`ui/styles/07-minimal-mode.css`, `ui/styles/05-stack-minimal.css`
- **跨版本跳转衔接**：`core/jump-plan.js`, `core/jump-handoff.js`, `ui/jump-handoff-dialog.js`, `ui/jump-picker-dialog.js`, `ui/jump-companion-actions.js`（`tests/jump-handoff-wb.test.mjs`）
- **引导导览 / 搜索**：`ui/spotlight-tour.js`, `ui/tour-geometry.js`, `ui/tour-search-ui.js`｜`ui/styles/06-chrome-command-tour.css`
- **MVU 防篡改**：`core/mvu-guards.js`, `core/relation-rules.js`
- **Prompt / 推进**：`core/prompt-injections.js`, `core/manual-actions.js`, `ui/advance-actions.js`, `ui/confirm-dialog.js`, `data/attitude-prompts.js`｜`ui/styles/04-dialogs-mobile.css`
- **V1 迁移 / 主装配**：`core/v1-migration-flow.js`, `core/runtime-flow.js`, `core/story-state-v3.js`, `core/story-calculator.js`, `index.js`（`tests/migration-v1-v2.test.mjs`）
- **壳 / 委托 / 背景**：`ui/plot-trail-shell.js`, `ui/trail-delegates.js`, `ui/trail-chrome.js`, `ui/bg-stage-controller.js`｜`ui/styles/00-tokens-theme.css`, `ui/styles/00-chrome-layers.css`

## 2. 运行态快照

- **`stat_data._storyState` (v4, `core/story-state-v3.js`)**：`{ _schemaVer: 4, majorVerIdx, partIdx, isPostScript, _anchorVer, _companionMigrated, _sideQuestMigrated, _companionAutoUnlock, activeCompanion: { character, sourceVer, stepIdx, returnMain } }`
- **`uiState` (`ui/plot-trail-shell.js`)**：`{ view, page, regionId, focusTarget, displayMode, expandedVersions, expandedBranchAnchors, lastExpandedByRegion, tempWbState, activeInfo, rows, companionList }`
- **`WuWaShared` (`data/story-db.js`)**：`{ STORY_MAP, COMPANION_MAP, LOCAL_STORY_MAP, LOCAL_COMPANION_MAP, rawStoryText, getStoryDisplayString, computeNextStoryStep, isReady }`

## 3. 黑洞与跨包红线

- **黑洞禁读**：`data/catalog.js`（19.6k tok）纯静态字典非改文案禁读；11 个 CSS（38.4k tok，含 `01-atlas-region.css` 23.2 KB、`05-stack-minimal.css` 18.7 KB、`07-minimal-mode.css` 17.9 KB、`06-chrome-command-tour.css` 17.5 KB）仅按路由选读 1 个。
- **跨包契约**：`WUWA_SHARED`、`WUWA_WB_CTRL`（`core/jump-handoff.js` → `activateTempJumpSummaries`）、`WUWA_STATUS_BAR_READY`、`FX_USER_NPC_EDIT`/`FX_USER_IDENTITY_EDIT`/`FX_USER_BOND_EDIT`（3s 窗放行 `core/mvu-guards.js`）。
- **主支线红线**：`STORY_MAP` 仅纯主线 20 版（`1.4`/`2.1`/`2.3`/`3.4上`/`3.7 P4` 剥入 `COMPANION_MAP`）；`3.4` 用 `weightPartNum=4/5` 保 `3404/3405/3406`；`stripUnauthorizedSideQuestCommands` 拦截未授权支线指令。

<!-- AUTO-GEN:START -->
## 源码符号与行号速查（自动生成，勿手改）

### JS 模块 (54)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/ai-offer-flow.js` (309L) | AI 自动跳转/推进建… | `buildAdvanceOfferSnapshot:85, resetAiOfferFlowState:63` (+2) | sh:companion |
| `core/backup-context.js` (106L) | 手动剧情操作的一步撤销… | `applyDivergenceRecord:79, createBackupContext:40` (+3) | sh:companion |
| `core/host-env.js` (238L) | 剧情控制台宿主环境与 … | `GLOBAL_DARK_MODE_KEY:24, cloneDeep:43` (+17) | sh:host(+3) |
| `core/jump-handoff.js` (323L) | 跨版本/跨幕剧情跳转衔… | `activateSkippedSummaries:161, applyForceAdvanceTransition:304` (+8) | sh:registry·gk:WUWA_WB_CTRL |
| `core/jump-plan.js` (269L) | 纯主线跳转区间分解引擎… | `EXCLUDED_MAINLINE_VERSIONS:11, computeJumpContextPlan:171` (+4) | sh:companion(+1) |
| `core/manual-actions.js` (335L) | 剧情控制台运行态状态树… | `computeChatStamp:73, computeStoryRevision:84` (+6) | sh:companion |
| `core/mvu-guards.js` (260L) | MVU 变量更新防篡改… | `protectMvuVariablesOnUpdate:120, stripUnauthorizedSideQuestCommands:97` | sh:registry(+1)·gk:FX_USER_NPC_EDIT(+2) |
| `core/prompt-injections.js` (151L) | 剧情过渡提示词（in_… | `clearStartupLegacyInjections:33, resetInjectionCache:26` (+1) | — |
| `core/relation-rules.js` (144L) | 角色归属（牵绊/同伴）… | `INTIMATE_RELATION_RE:6, guardCharacterAffiliation:121` (+7) | — |
| `core/runtime-events.js` (100L) | plot-logic … | `bumpStoryStateEpoch:22, emitRuntimeEvent:53` (+6) | — |
| `core/runtime-flow.js` (204L) | 运行时自动逻辑流、1s… | `bumpStoryStateEpoch:37, getPendingAiAdvanceOffer:37` (+7) | sh:v1-to-v2(+2) |
| `core/story-calculator.js` (377L) | 核心剧情与角色派生计算… | `calculateStoryLogic:67, exposeCalculateStoryLogic:374` | sh:story-shared(+2) |
| `core/story-state-v3.js` (344L) | v3/v4 统一支线解… | `buildReturnMainSnapshot:108, ensureStoryDomains:17` (+6) | sh:companion(+1) |
| `core/story-step-engine.js` (332L) | 主线与 14 项支线章… | `buildMapsFromParsedItems:102, cleanRawChapterTitle:25` (+7) | sh:companion |
| `core/v1-migration-flow.js` (140L) | 剧情控制台侧 V1 →… | `runV1AutoMigration:53` | sh:v1-to-v2(+1) |
| `data/attitude-prompts.js` (227L) | 三轴关系复合态度派生、… | `TERM_COND_ADVANCE:84, TERM_COND_JUMP:87` (+14) | — |
| `data/catalog.js` (1201L) `[DATA]` | 鸣潮全量章节静态百科目… | `COMPANION_CATALOG:924, REGIONS:9` (+6) | sh:common |
| `data/journey-assets.js` (255L) `[DATA]` | 漂泊行迹插画路径映射表… | `ACTOR_AVATAR_PATHS:110, JOURNEY_ART_PATHS:16` (+3) | sh:actor-identity |
| `data/story-db.js` (297L) | 鸣潮主线与伴星章节数据… | `LOCAL_COMPANION_MAP:155, LOCAL_STORY_MAP:154` (+13) | sh:host(+3)·gk:WUWA_SHARED |
| `index.js` (242L) | `plot-logic… | `bootPlotLogicRuntime:53` | sh:host(+6)·ev:WORLDBOOK_SYNCED(+2) |
| `ui/advance-actions.js` (201L) | 主线/支线推进、后日谈… | `executePlotCommand:43, promptAdvanceLive:88` (+4) | sh:companion |
| `ui/atlas-region-view.js` (331L) | Atlas 地区总览声… | `buildMainlineRows:49, renderMapStage:184` (+1) | sh:actor-identity(+1) |
| `ui/atlas-wave-svg.js` (211L) | Atlas 总览轻量矢… | `bindAtlasWaveConnectors:87, catmullRomToBezierPath:13` | — |
| `ui/bg-stage-controller.js` (285L) | 双缓冲背景舞台控制器（… | `disposeBgStage:274, ensureBgState:20` (+6) | sh:cdn-image |
| `ui/branch-tree-model.js` (314L) | 统一 14 项支线（9… | `buildRegionProgressStats:237, buildUnifiedSideQuestList:61` (+3) | sh:companion(+1) |
| `ui/command-dock.js` (246L) | 底侧一级焦点指令舱（当… | `renderCommandDock:171, resolveCommandDockModel:19` | sh:companion |
| `ui/companions-view.js` (305L) | 统一支线目录视图（14… | `renderCompanionsView:214` | sh:actor-identity |
| `ui/confirm-dialog.js` (243L) | 嵌套确认弹窗（推进/后… | `createWbSyncBox:46, mountConfirmDialog:85` (+3) | sh:companion(+1) |
| `ui/dom-kit.js` (123L) | 漂泊行迹通用 DOM/… | `SVG_NS:6, btn:16` (+15) | — |
| `ui/folio-dock.js` (188L) | 卷宗底部固定操作栏 `… | `buildChapterDock:87` | — |
| `ui/folio-ledger.js` (188L) | 卷宗右栏剧情账本（5 … | `appendChoiceHints:9, buildJournalSection:127` (+1) | sh:registry·gk:WUWA_STATUS_BAR_READY |
| `ui/folio-model.js` (119L) | 卷宗详情数据模型归一化… | `resolveAdjacentFolioTarget:101, resolveFolioModel:12` | sh:companion |
| `ui/folio-view.js` (282L) | 全屏卷宗阅读态（题图裂… | `renderFolioView:62, resolveAdjacentFolioTarget:18` | sh:actor-identity(+1) |
| `ui/interaction-utils.js` (211L) | 桌面鼠标惯性横滑、滚轮… | `applyDialogSwipeShield:22, wireHorizontalDrag:49` | — |
| `ui/jump-companion-actions.js` (254L) | 跨版本/跨幕跳转衔接闭… | `executeClearTempSummaries:23, executeJumpWithHandoff:50` (+6) | sh:companion |
| `ui/jump-handoff-dialog.js` (237L) | 跨版本跳转过渡衔接弹窗… | `openJumpHandoffDialog:102` | sh:dom |
| `ui/jump-picker-dialog.js` (152L) | 全版本章节快速跳转选择… | `openJumpModalDialog:16` | sh:dom |
| `ui/media-loader.js` (227L) | 漂泊行迹图床路径解析、… | `applyReliableBgVar:127, bindShadowImageGuard:212` (+11) | sh:cdn-image(+2)·gk:WUWA_STATUS_BAR_READY |
| `ui/minimal-views.js` (298L) | 简洁模式（Minima… | `renderMinimalAtlasView:137, renderMinimalRouteView:211` | — |
| `ui/plot-trail-shell.js` (368L) | 「漂泊行迹」全屏 Sh… | `closePlotTrail:315, destroyPlotTrail:361` (+4) | sh:events(+1)·ev:TERMINAL_RETURN |
| `ui/progress-model.js` (222L) | 漂泊行迹主/支线进度解… | `DISPLAY_MODE_STORAGE_KEY:13, TOUR_SEEN_STORAGE_KEY:14` (+12) | sh:actor-identity(+3) |
| `ui/skeleton-dom.js` (122L) | Shadow DOM … | `buildSkeletonDom:43` | — |
| `ui/spotlight-tour.js` (287L) | 5 步交互式聚光灯新手… | `TOUR_STEPS:19, bindTourRuntime:216` (+6) | sh:dom·act:toggle-display-mode:152(+1) |
| `ui/tour-geometry.js` (179L) | 5 步交互式聚光灯引导… | `TOUR_STEPS:6, clamp:14` (+6) | act:open-companions:144(+1) |
| `ui/tour-search-ui.js` (343L) | 章节/角色快速搜索纯算… | `applySearchActiveHit:143, getActiveSearchHit:171` (+5) | sh:companion·act:clear-search:244 |
| `ui/trail-actions.js` (24L) | 漂泊行迹操作弹窗聚合入… | `executeClearTempSummaries:14, executeJumpWithHandoff:14` (+11) | — |
| `ui/trail-chrome.js` (251L) | 漂泊行迹样式聚合（CS… | `COMBINED_CSS:25, buildActiveInfo:23` (+6) | act:nav-back:152(+8) |
| `ui/trail-delegates.js` (348L) | 漂泊行迹全交互事件委托… | `bindShellDelegates:39, buildSkeletonDom:23` | sh:registry(+1)·gk:WUWA_STATUS_BAR_READY |
| `ui/trail-snapshot.js` (142L) | 漂泊行迹快照派生、焦点… | `buildActiveInfo:18, computeUiFingerprint:103` (+2) | sh:companion(+2) |
| `ui/trail-stage-ops.js` (148L) | 漂泊行迹卷宗渲染/局部… | `applyLocatePulse:17, locateCurrentFocus:107` (+5) | sh:dom |
| `ui/trail-swipe-back.js` (48L) | 剧情页手机端触屏右滑返… | `bindTrailSwipeBack:11` | — |
| `ui/tree-svg-connectors.js` (319L) | Atlas 声波转发导… | `bindAtlasWaveConnectors:9, bindRouteTreeConnectors:217` (+5) | — |
| `ui/ui-helpers.js` (9L) | 漂泊行迹 UI 工具聚… | — | — |
| `ui/version-stack-view.js` (351L) | 主线相册叠卡、原位展开… | `buildVersionGroups:33, formatStackCountLabel:86` (+1) | — |

### CSS 样式 (11)
- **`ui/styles/00-chrome-layers.css` (246L, 7.2 KB)**：区块 `裂图占位与点击重试:157`；@kf `img-shimmer:158`；类 `.notice-strip-*, .heading*`
- **`ui/styles/00-tokens-theme.css` (207L, 8.2 KB)**：@kf `atlas-beacon:193, breathe:194`；类 `.scene*, .terrain*`
- **`ui/styles/01-atlas-region.css` (338L, 23.2 KB)** **[DENSE: 23.2 KB]**：区块 `总览页轻量矢量液态海浪…:21, 卡片通用骨架与独立 t…:53`；类 `.scene*, .territory*`
- **`ui/styles/01-region-mobile.css` (340L, 11.0 KB)**：区块 `主线竖轴：按圆点中心(…:81, 右侧缩进支线分支树：统…:205`；类 `.scene*, .column*`
- **`ui/styles/01-route-tree.css` (304L, 10.1 KB)**：区块 `通用矢量节点铭牌、声波…:5, 桌面路线分支树 SVG…:100`；类 `.scene*, .route-branch-*`
- **`ui/styles/02-folio-dock.css` (307L, 11.5 KB)**：区块 `卷宗实体磨砂表面容器（…:106, Layer 0：纯色小…:205`；@kf `folio-enter:18`；类 `.folio-hero-*, .effect-form-*`
- **`ui/styles/03-companions.css` (220L, 8.2 KB)**：区块 `简洁模式：无头像紧凑列表:192`；类 `.comp-card-*, .companions-inner-*`
- **`ui/styles/04-dialogs-mobile.css` (258L, 9.3 KB)**：@kf `dialog-pop:5, sheet-up:9`；类 `.advance-confirm-*, .confirm-buttons-*`
- **`ui/styles/05-stack-minimal.css` (241L, 18.7 KB)** **[DENSE: 18.7 KB]**：区块 `同版本多幕相册叠卡（折…:5, 向下展开共享内部排版:86`；@kf `stack-expand-x:57, stack-expand-y:58`；类 `.version-group-*, .expanded-anchor-*`
- **`ui/styles/06-chrome-command-tour.css` (271L, 17.5 KB)** **[DENSE: 17.5 KB]**：区块 `Z=0 双缓冲背景、降…:5, 极简顶栏分段导航与无框…:54`；@kf `toast-reveal:137, tour-ring-breathe:156`；类 `.scene*, .guide-card-*`
- **`ui/styles/07-minimal-mode.css` (200L, 17.9 KB)** **[DENSE: 17.9 KB]**：区块 `地区章节艺术分割标（左…:5, 简洁模式（零头图纯文字…:22`；类 `.scene*, .region-divider-*`

### 关联单测
- `src_v2/tests/actor-identity-avatar.test.mjs` (219L)
- `src_v2/tests/asset-story-status-proxy.test.mjs` (136L)
- `src_v2/tests/catalog-synopses.test.mjs` (173L)
- `src_v2/tests/jump-handoff-wb.test.mjs` (542L)
- `src_v2/tests/migration-v1-v2.test.mjs` (465L)
- `src_v2/tests/opening-companion-init.test.mjs` (184L)
- `src_v2/tests/oracle-sidequest-adapt.test.mjs` (942L)
- `src_v2/tests/panel-navigation.test.mjs` (85L)
- `src_v2/tests/plot-trail-appearance.test.mjs` (168L)
- `src_v2/tests/plot-trail-handoff-ui.test.mjs` (1674L)（聚合测试段：`静态结构与规范：Dev B 全文件 <= 45…:406`, `骨架 DOM 与跳转弹窗动态计算跳过版本、文案…:451`, `剧情控制台 ESC 与触屏右滑按详情、路线、总…:754`, `壳状态隔离：引导、简洁模式持久化、搜索输入框保…:794`, `独立预览器 Mock 世界书梗概与宿主面板结构…:867`, `P1-1 简洁模式展开保滚动、/ 键搜索、th…:886` (+5)）
- `src_v2/tests/plot-trail-ux.test.mjs` (446L)
- `src_v2/tests/side-gating-force-advance.test.mjs` (194L)
- `src_v2/tests/sidequest-rename-migration.test.mjs` (637L)
- `src_v2/tests/terminal-delete-floor-sync.test.mjs` (905L)
- `src_v2/tests/worldbook-ios-ui.test.mjs` (1550L)（聚合测试段：`R10: 世界书面板窄屏免疫 html 0px…:1532`）
<!-- AUTO-GEN:END -->
