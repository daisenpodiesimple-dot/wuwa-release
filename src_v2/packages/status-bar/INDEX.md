# status-bar — 开发速查索引（L2）

> 契约见 [SPEC.md](./SPEC.md)，单测见 Zone B。

## 1. 任务意图 → 首看文件（样式见 §3）

- **注入/门控/脏检查**：`core/floor-injector.js`, `core/generation-gate.js`, `core/render-signatures.js`, `index.js`
- **顶栏/悬浮窗**：`ui/header-dock.js`, `ui/header-diff.js`, `core/nav-chrome.js`, `ui/floating-hud.js`
- **主角/剧情页**：`ui/tab-user.js`, `core/profile-store.js`, `core/mvu-editors-economy.js`｜`ui/tab-story.js`, `core/plot-entry.js`, `core/mvu-editors-plot.js`, `core/mvu-editors.js`
- **角色/手势**：`ui/tab-chars.js`, `ui/tab-chars-detail.js`, `ui/tab-chars-gestures.js`, `core/mvu-editors-char.js`, `core/mvu-editors-char-private.js`
- **立绘/自定义**：`core/portrait-db.js`, `core/portrait-custom-db.js`, `core/portrait-pool-edges.js`, `core/portrait-stage-edges.js`, `ui/custom-portrait-panel.js`, `data/portraits.js`
- **选项/设置/弹窗/MVU**：`core/options-parser.js`, `ui/tab-opt-settings.js`, `core/state-settings.js`, `ui/template.html`｜`ui/edit-modal.js`, `ui/edit-modal-fields.js`, `ui/edit-modal-collect.js`｜`core/mvu-service.js`, `core/action-handlers.js`

## 2. `data-action` 路由（`core/action-handlers.js`）

- **顶栏导航**：`switch-tab,toggle-header-env,open-feixun,open-plot-trail,toggle-float-hud,open-settings,jump-char,toggle-day-night,toggle-action-ui,toggle-injection` → `index.js`/`ui/header-dock.js`/`ui/tab-opt-settings.js`
- **主角经济**：`open-profile-edit,edit-user-{field,gender,rover},toggle-user-sex,edit-npc-rover,{add,manage}-{item,ability}` → `core/profile-store.js`/`core/mvu-editors.js`；`edit-user-credits,{add,manage}-player-record` → `core/mvu-editors-economy.js`
- **世界剧情**：`edit-{location,weather,env-state,time,goal,story-var},{add,edit,delete,delete-all}-appointment,toggle-appointment,{add,edit,delete,delete-all}-{trigger,foreshadow}` → `core/mvu-editors.js`；`{add,edit,delete,delete-all}-plot-{event,divergence},toggle-plot-event` → `core/mvu-editors-plot.js`
- **角色/私密**：`select-char,expand-char-nav,switch-char-subtab,switch-portrait,toggle-portrait-focus` → `ui/tab-chars.js`；`edit-{affection,rel-axis,char-field,char-rel,char-wear,char-item,char-presence},toggle-char-contact,{add,manage}-char-gift,reset-{character,clothing},delete-character` → `core/mvu-editors-char.js`；`toggle-char-{private,sex},edit-{first-night,char-secret},{edit,delete}-log` → `core/mvu-editors-char-private.js`
- **行动/设置/立绘**：`pick-option,tag-{open,close}-input,reset-tag-inputs,toggle-{minimal-help,minimal-mode,inj-help,char-portrait},change-portrait-fit,{slider,reset}-{viewport-height,overlay-opacity,ui-offset},cache-all-portraits,reset-all-settings` → `core/action-handlers.js`/`ui/tab-opt-settings.js`；`{filter,select}-custom-char,{upload,reset,add}-custom-portrait,{replace,delete}-custom-added` → `ui/custom-portrait-panel.js`

## 3. 7 个高密度 CSS（⚠️ 压缩警告，选读 1 个）

- `ui/styles/00-tokens-theme.css` (19.8K⚠️)：昼夜/6页签/地域
- `ui/styles/01-dock-header.css` (26.8K⚠️)：`.tide-card`/顶栏/导航
- `ui/styles/02-panels-content.css` (26.0K⚠️)：主角/剧情/行动/设置卡片
- `ui/styles/02b-panels-chars.css` (17.4K⚠️)：角色分段/药丸/名片/三轴
- `ui/styles/03-portrait-stage.css` (16.4K⚠️)：遮罩/占位/看图
- `ui/styles/04-edit-modal.css` (20.2K⚠️)：`.ww-modal-*` 弹窗/滑块/tags
- `ui/styles/05-floating-hud.css` (12.0K)：悬浮窗（`ui/template.html` 18.6K 切片读）

## 4. 红线

- **XSS**：`core/options-parser.js` 纯正则去标签，禁 AI 原文入 `innerHTML`。
- **写锁**：`core/mvu-service.js` `withMvuDomainLock` 串行写回、三轴钳制与 `applyHostStoryLogic`。
- **卸载**：`teardown()` 必调 `flushSettings()` + `closePortraitDB()` + `abortAllPortraitCaching()`。
- **rAF 分离**：`ui/header-diff.js` diff 写 DOM，`ui/header-dock.js` `scheduleHeaderLayoutSync()` 单次 rAF 测量。

<!-- AUTO-GEN:START -->
## 源码符号与行号速查（自动生成，勿手改）

### JS 模块 (40)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/action-handlers.js` (249L) | 状态栏根容器统一事件委托动作映射（… | `bindHeaderInteractions:63, clearHeaderInteractionState:33, createActionDelegates:147` | sh:host(+1) |
| `core/dom-scope.js` (83L) | 状态栏 Shadow DOM 查询… | `byId:65, getHostDocument:82, getSbRoot:32` (+8) | sh:tavern-api(+1) |
| `core/floor-injector.js` (349L) | 状态栏宿主楼层探测、生成期双门控旧… | `LIVE_HOST_ID:12, PREVIEW_MOUNT_ID:13, applySwipeGuardAttrs:35` (+4) | sh:host(+1)·ev:V1_MIGRATED(+1) |
| `core/generation-gate.js` (307L) | 状态栏生成期与 MVU 变量更新期… | `DEFAULT_GATE_TIMINGS:7, GATE_STATES:6, createGenerationGate:57` (+4) | — |
| `core/mvu-editors-char-private.js` (144L) | 角色牵绊归属切换、初夜/性爱状态、… | `deleteLog:132, editCharSecret:78, editFirstNightStatus:39` (+3) | sh:mvu-keys |
| `core/mvu-editors-char.js` (296L) | 统一角色表（牵绊 / 同伴）MVU… | `addCharGift:255, deleteCharacter:289, deleteLog:12` (+16) | sh:mvu-keys |
| `core/mvu-editors-economy.js` (161L) | 状态栏经济与信物（贝币 / 债务 … | `addPlayerRecord:145, editUserCredits:40, managePlayerRecord:154` | sh:economy-constants |
| `core/mvu-editors-plot.js` (307L) | 状态栏剧情页「重要事件 / 剧情分… | `addAppointment:193, addForeshadow:302, addPlotDivergence:152` (+19) | — |
| `core/mvu-editors.js` (245L) | 世界 / 玩家 / 共鸣能力 / … | `addAbility:119, addAppointment:36, addForeshadow:36` (+33) | sh:mvu-keys |
| `core/mvu-service.js` (166L) | MVU V2 统一读写桥接（复用 … | `applyMvuEdit:141, getData:56, getEditData:93` (+5) | sh:mvu-keys |
| `core/nav-chrome.js` (110L) | 状态栏主题同步、导航分段滑块与页签… | `activateTabPage:79, applyThemeClass:42, collapseCard:97` (+7) | sh:dom |
| `core/options-parser.js` (130L) | 行动界面楼层原文读取与 <sele… | `cleanInputText:124, escapeRegex:53, getOptionsSourceText:64` (+1) | — |
| `core/plot-entry.js` (171L) | 状态栏全链路「漂泊行迹」入口状态摘… | `dispatchOpenPlotTrail:160, getPlotTrailEntrySummary:89, resolveCompanionCatalog:47` (+1) | sh:companion(+3)·ev:PLOT_OPEN·gk:WUWA_SHARED |
| `core/portrait-custom-db.js` (140L) | IndexedDB 自定义立绘（c… | `deleteCustomPortraitWithDb:93, getCustomPortraitArrayWithDb:29, loadAllCustomPortraitsWithDb:109` (+2) | — |
| `core/portrait-db.js` (280L) | 立绘 IndexedDB (por… | `abortAllPortraitCaching:80, cacheAllPortraits:250, clearPortraitCache:199` (+10) | sh:host(+1) |
| `core/portrait-image-validation.js` (45L) | 立绘图片解码验证，拦截损坏图片并回… | `validatePortraitImage:7` | sh:host |
| `core/portrait-pool-edges.js` (335L) | 立绘候选池匹配/轮切与 Blob … | `bindPortraitResize:334, calcPortraitEdges:22, clearLayerFadeVars:22` (+18) | sh:actor-identity(+1) |
| `core/portrait-stage-edges.js` (184L) | 立绘舞台边缘羽化渐变计算、可取消尺… | `calcPortraitEdges:95, cancelPendingEdgeLoader:25, clearLayerFadeVars:70` (+5) | sh:host |
| `core/profile-store.js` (263L) | 主角双通道个人档案：动态资料写入楼… | `buildProfileExtraRows:78, getProfileCached:61, invalidateProfileCache:32` (+3) | sh:host(+3)·act:edit-user-field:84(+1) |
| `core/render-signatures.js` (161L) | 顶栏 / 当前激活页签 / 悬浮窗… | `computeFloatSignature:37, computeHeaderSignature:24, computeTabSignature:51` (+6) | sh:actor-identity |
| `core/state-settings.js` (239L) | 状态栏响应式运行状态、防抖串行全局… | `applyActionUiNav:210, applyDayNight:201, applyMinimal:215` (+15) | sh:tavern-api(+1) |
| `data/portraits.js` (131L) `[DATA]` | 状态栏内置角色立绘映射、多立绘配置… | `OFFICIAL_ALT_PORTRAITS:57, PF_ATTR_OPTIONS:62, PORTRAIT_MAP:6` (+5) | sh:actor-identity |
| `index.js` (302L) | 浪潮状态栏 V2 独立脚本装配入口… | `dispatchOpenPlotTrail:104, mount:225, openSettings:143` (+5) | sh:registry(+5)·ev:TERMINAL(+1)·gk:WUWA_STATUS_BAR_READY |
| `ui/custom-portrait-panel.js` (220L) | 设置页自定义立绘列表渲染、上传替换… | `addCustomPortraitBtn:142, deleteCustomAdded:181, filterCustomCharSelect:77` (+7) | sh:dom·act:upload-custom-portrait:33(+4) |
| `ui/edit-modal-collect.js` (211L) | 弹窗表单字段实时同步（tags /… | `addTagValue:97, calcPct:36, clampNum:23` (+14) | sh:dom |
| `ui/edit-modal-fields.js` (187L) | 弹窗表单字段状态初始化、控件渲染（… | `buildCardHtml:167, createFormState:47, renderFieldBlock:122` | sh:dom |
| `ui/edit-modal.js` (342L) | iOS 毛玻璃风格状态栏统一编辑与… | `disposeEditModal:336, openConfirmModal:328, openFormModal:289` | sh:host(+1) |
| `ui/floating-hud.js` (292L) | 独立可拖拽悬浮状态窗（挂宿主 do… | `createFloatingHud:51` | sh:host(+2) |
| `ui/header-diff.js` (117L) | 顶栏 DOM 细粒度 Diff 更… | `updateHeadEnv:44, updateHeadLoc:9, updateHeadParty:70` | — |
| `ui/header-dock.js` (296L) | 切角罗盘顶栏（#sb-header… | `detectRegion:83, renderHeader:221, resetHeaderDockState:56` (+2) | sh:economy-constants(+2) |
| `ui/icons.js` (44L) | 状态栏统一极简线性 SVG 图标库… | `icon:38` | sh:dom |
| `ui/styles/apply.js` (58L) | Constructable Sty… | `applyShadowStyles:17` | — |
| `ui/styles/index.js` (25L) | 状态栏双样式聚合（主面板 MAIN… | `FLOAT_CSS_TEXT:24, MAIN_CSS_TEXT:15, applyShadowStyles:13` | — |
| `ui/tab-chars-detail.js` (59L) | 角色详情页 HTML 模板拼装（纯… | `buildCharDetailHtml:33` | sh:dom·act:edit-log:21(+21) |
| `ui/tab-chars-gestures.js` (80L) | 角色页横向滑动切角、导航条拖拽/滚… | `bindCharNavDrag:54, bindCharSwipe:18, q:79` (+1) | sh:dom(+1) |
| `ui/tab-chars.js` (339L) | 角色页（page-chars）双子… | `disposeCharsTab:78, hasPrivateModule:91, isBondChar:21` (+9) | sh:dom(+1)·act:switch-char-subtab:278(+5) |
| `ui/tab-opt-settings.js` (287L) | 行动页（page-opt）安全渲染… | `cacheAllPortraitsBtn:239, changePortraitFitMode:256, onOverlayOpacityChange:283` (+18) | — |
| `ui/tab-story.js` (221L) | 剧情页（page-story）渲染 | `renderStoryTab:124` | sh:companion(+1)·act:edit-trigger:68(+13) |
| `ui/tab-user-story.js` (8L) | 状态页（page-user）与剧情… | `renderStoryTab:7, renderUserTab:6` | — |
| `ui/tab-user.js` (176L) | 状态页（page-user）渲染 | `renderUserTab:88` | sh:dom(+2)·act:manage-player-record:60(+17) |

### HTML 模板 (1)
- **`ui/template.html` (284L)**：#id 共 50 个（`#custom-char*`×3, `#head-env*`×2, `#btn-open*`×2, `#viewport-height*`×2, `#overlay-opacity*`×2, `#ui-offset*`×2）；区块 `#sb-root:1-283`, `#tide-card:3-281`；`data-action`：`toggle-header-env:9`, `open-feixun:21`, `open-plot-trail:28`, `toggle-float-hud:36`, `open-settings:43`, `toggle-day-night:84` (+30)

### CSS 样式 (7)
- **`ui/styles/00-tokens-theme.css` (300L, 19.8 KB)** **[DENSE: 19.8 KB]**：区块 `默认页签色系（them…:42, 日间模式：清透粉彩瓷白…:82`；@kf `ww-sweep:283, ww-compass-spin:284`；类 `.sb-root-*, .ww-float-*`
- **`ui/styles/01-dock-header.css` (300L, 26.8 KB)** **[DENSE: 26.8 KB]**：区块 `主容器：外框切角单层毛…:5, 顶栏（罗盘 + 地点/…:26`；类 `.tide-header-*, .ww-quick-*`
- **`ui/styles/02-panels-content.css` (287L, 26.0 KB)** **[DENSE: 26.0 KB]**：区块 `顶栏环境胶囊与双击提示:11, 单层模糊预算：内部卡片…:18`；@kf `ww-tab-enter:8`；类 `.sb-root-*, .story-trail-*`
- **`ui/styles/02b-panels-chars.css` (165L, 17.4 KB)** **[DENSE: 17.4 KB]**：区块 `角色页：iOS 分段切…:5, 角色在场状态、心理引用…:113`；类 `.sb-root-*, .char-nav-*`
- **`ui/styles/03-portrait-stage.css` (205L, 16.4 KB)** **[DENSE: 16.4 KB]**：区块 `分层立绘遮罩：窄屏纵向…:43, 宽屏无立绘占位罗盘底纹…:54`；类 `.tide-card-*, .char-portrait-*`
- **`ui/styles/04-edit-modal.css` (310L, 20.2 KB)** **[DENSE: 20.2 KB]**：区块 `弹窗主体卡片（单层毛玻…:75, 表单字段、输入控件与胶…:123`；类 `.ww-modal-*, .ww-chip-*`
- **`ui/styles/05-floating-hud.css` (131L, 12.0 KB)**：区块 `迷你胶囊态（40px …:108`；类 `.ww-float-*, .ww-trace-*`

### 关联单测
- `src_v2/tests/actor-identity-avatar.test.mjs` (219L)
- `src_v2/tests/asset-portrait-budget.test.mjs` (52L)
- `src_v2/tests/asset-story-status-proxy.test.mjs` (136L)
- `src_v2/tests/plot-trail-appearance.test.mjs` (168L)
- `src_v2/tests/plot-trail-handoff-ui.test.mjs` (1674L)（聚合测试段：`静态结构与规范：Dev B 全文件 <= 45…:406`, `骨架 DOM 与跳转弹窗动态计算跳过版本、文案…:451`, `剧情控制台 ESC 与触屏右滑按详情、路线、总…:754`, `壳状态隔离：引导、简洁模式持久化、搜索输入框保…:794`, `独立预览器 Mock 世界书梗概与宿主面板结构…:867`, `P1-1 简洁模式展开保滚动、/ 键搜索、th…:886` (+5)）
- `src_v2/tests/statusbar-generation-gate.test.mjs` (1665L)
- `src_v2/tests/statusbar-plot-entry.test.mjs` (894L)
- `src_v2/tests/terminal-delete-floor-sync.test.mjs` (905L)
- `src_v2/tests/ui-p1-fixes.test.mjs` (3191L)（聚合测试段：`终端 chat-appearance.css …:152`, `楼层小手机 03-chat-appearanc…:225`, `chat-appearance.js 保留写入…:239`, `settings-modals-ui.js 清…:313`, `header-dock.js 地域风物识别与去…:1342`, `所有已修改文件满足 <=500 行、零内联事件…:1702` (+5)）
<!-- AUTO-GEN:END -->
