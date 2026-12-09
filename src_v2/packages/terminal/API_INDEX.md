# 终端模块 AI 开发速查索引 (`API_INDEX.md`)

> **日常低上下文改码请优先看 [INDEX.md](./INDEX.md) + 对应 1 张 `index/<domain>.md` 子域卡（禁止上来全读本文件）**。  
> 本文件作为底层 Services (`core/services/*`) / UI Kit (`ui/kit/*`) / 持久化契约完整手册按需查阅。  
> 改任何终端代码前，先读根目录 `AGENTS.md` → [INDEX.md](./INDEX.md) → 对应子域卡，按需回查本手册，禁止凭空搜全包或重复造轮子。

---

## 表 1：我想改什么 → 直接看哪 1~2 个文件（Task-to-File Routing Map）

| 我想改什么 | 直接看的源码文件（唯一入口） | 关联模板 / 样式 / 说明 |
|---|---|---|
| **AI 请求 / 重试 / 软失败 / JSON 抽取** | `core/services/ai-client.js`、`core/ai-generate.js` | 提示词字典见 `data/ai-prompts-data.js` |
| **后台任务队列 / 新增任务类型 / 停止** | `core/services/task-runner.js`、`core/task-queue.js` | 取消与停止见 `core/generation-stop.js` |
| **MVU 变量读写 / 剧情权重 / 主线重算** | `core/services/mvu-bridge.js`、`src_v2/shared/contracts/mvu-keys.js` | 状态栏联动事件 `wuwa:mvu-updated` |
| **Chat/Global 存档 / 域锁 / 配置切片** | `core/services/store-kit.js`、`core/storage-config.js` | 运行时状态与 `uiHooks` 见 `core/state.js` |
| **网络请求 / CDN 镜像 / Blob / IDB** | `core/services/http-cache.js`、`core/services/idb-kit.js` | 图片预载 `core/image-cache.js` |
| **世界书读取 / `[Pro]` 词条 / 同步** | `core/services/worldbook-ejs.js`、`core/worldbook-sync.js` | `[chat/moments/forum/bounty]_history` |
| **路由跳转 / 返回栈 / 顶栏标题与按钮** | `ui/shell/shell-router.js`、`ui/shell/shell-header.js` | 路由注册表 `ui/kit/view-routes.js` |
| **面板开关 / 懒挂载 / 外观 / 悬浮球** | `ui/shell-layout.js`、`ui/shell/lazy-mount.js` | 悬浮球 `ui/shell-drag-ball.js`、状态栏 `ui/shell-statusbar.js` |
| **弹窗 / 确认 / 输入 / Sheet / 灯箱 / Toast** | `ui/kit/dialog.js`、`ui/kit/overlay-stack.js` | 轻提示 `ui/kit/toast.js` |
| **设置页新增配置项 / 滑块与表单绑定** | `ui/kit/settings-form.js`、`ui/templates/settings-views.html` | `ui/settings-modals-ui.js` 及各 `ui/*-settings-ui.js` |
| **飞讯聊天收发 / 气泡 / 引用 / 批删** | `ui/chat-view-ui.js`、`core/send-engine.js` | 撤删 `core/send-delete.js`、外观 `ui/chat-appearance.js` |
| **表情面板 / 收藏 / 悬浮预览 / 锚点** | `ui/emoji-panel-ui.js`、`core/emoji-system.js` | 预览 `ui/kit/emoji-preview.js`、锚点 `ui/kit/emoji-anchor.js` |
| **联系人解锁 / 群聊 / 主动消息** | `core/contact-unlock.js`、`core/proactive-engine.js` | 列表 `ui/contact-list-ui.js`、建群 `ui/group-modals-ui.js` |
| **CG 图鉴网格 / 查看器 / 正文图卡** | `ui/cg-tab-ui.js`、`ui/cg-viewer-ui.js` | 存储 `core/cg-store.js`、Blob 缓存 `core/cg-cache.js`、扫描 `core/cg-floor-cards.js` |
| **好友动态** | `ui/moments-tab-ui.js`、`core/moments-engine.js` | 存档 `core/moments-store.js`、`ui/templates/moments-view.html` |
| **索拉论坛** | `ui/forum-tab-ui.js`、`core/forum-engine.js` | 存档 `core/forum-store.js`、`ui/templates/forum-view.html` |
| **地区委托** | `ui/bounty-tab-ui.js`、`core/bounty-engine.js` | 存档 `core/bounty-store.js`、`ui/templates/bounty-view.html` |
| **故事神鱼（天枢）诊断与 MVU 补丁** | `ui/oracle-tab-ui.js`、`core/oracle-engine.js` | 门禁 `core/oracle-command-guard.js`、补丁 `core/oracle-mvu-patch.js`、世界书 `core/oracle-worldbook.js` & `core/oracle-wb-helpers.js`、渲染 `ui/oracle-render.js` & `ui/oracle-markdown.js` |
| **贝币钱包 / 转账 / 红包 / 指纹验证** | `core/economy-wallet.js`、`ui/payment-pages-ui.js` | 弹窗 `ui/payment-modals-ui.js`、引擎 `core/payment-engine.js` |
| **正文 ↔ 飞讯联动（`<fx_msg/call/timer>`）** | `core/mainline-coordinator.js`、`core/mainline-sync-store.js` | 正文卡片 `core/mainline-sms-cards.js` |
| **先约电台（曲库 / 播放 / 岛 / 配乐 / 设置）** | `core/radio-wiring.js`、`core/radio-catalog.js` | 宿主 `ui/radio-host.js`、岛 `ui/radio-island-ui.js`、歌词 `core/radio-lyrics.js`、配乐 `core/radio-auto-bgm.js` |
| **Z-Index / 公共 CSS / 暗色 / 动画** | `ui/styles/tokens.css`、`ui/styles/kit-shared.css` | 唯一 `@keyframes` 动画源 `ui/styles/motion.css` |
| **入口装配 / 按需样式 / 热重载卸载** | `index.js`、`ui/styles-bundle.js` | 懒挂载 `ui/shell/lazy-mount.js`、全局白名单 `src_v2/shared/contracts/registry.js` |

---

## 表 2：Core 统一服务速查表 (`core/services/*`)

| 服务路径 | 核心导出与签名 | 禁止绕过红线 |
|---|---|---|
| `core/services/ai-client.js` | `requestAi(opts)` / `requestAiJson(opts)` / `invokeGenerateRaw(cfg, opts?)`<br>`stripThinkTags(text)` / `isAiSoftFailure(raw, visibleOrOpts?, opts?)`<br>`extractJsonObject(text, opts?)` / `extractJsonArray(text, opts?)` / `AI_SOFT_FAIL_PATTERNS` | 禁止业务直调 `generateRaw`、手写 JSON 提取或遗漏 4 串软失败检测；禁止任何 `"PVP"` 文案 |
| `core/services/task-runner.js` | `registerTaskHandler(type, { isChatTask, groupInterruptible, yieldToMainChat, priorityHead, allowConcurrent, dedupeKey, getLabel, run, onComplete, onCancel, onQueueIdle, onDuplicate })`<br>`unregisterTaskHandler(type)` / `getTaskHandler(type)` / `listTaskHandlers()`<br>`isTaskInFlight(filter?, matcher?)` / `clearTaskRuntimeState(reason?)` / `registerTaskRuntimeReset()` | 禁止在 `task-queue.js` 写类型 `if/else` 分支；`task.payload` 须纯数据；禁止手写轮询队列数组 |
| `core/services/http-cache.js` | `DEFAULT_FETCH_TIMEOUT_MS` (`12000`) / `buildJsDelivrMirrors(url)`<br>`fetchWithTimeout(url, opts?, onRes?)` / `fetchJson(url, opts?)` / `fetchText(url, opts?)` / `fetchBlob(url, opts?)`<br>`createManagedBlobUrlPool(backingMap?)` → `{ map, create, track, get, has, revoke, revokeAll }` | 全终端 0 处无超时裸 `fetch()`（含 `cg-cache.js`、`chat-appearance.js`、`cg-viewer-loader.js`）；禁止私造未回收 `URL.createObjectURL()` |
| `core/services/idb-kit.js` | `TERMINAL_IDB_STORES` (`FEIXUN_IMAGES`, `CG_IMAGES`, `MOMENTS_MEDIA`, `RADIO_CATALOG`)<br>`openIdbStore({ dbName, version=1, storeName, onUpgrade? })` → `{ open, get, put, delete, clear, getAllKeys, getAll, getAllEntries, close }` / `closeAllIdbStores()` | 禁止手写 `indexedDB.open`；严禁改动 4 库名/Store 名；图片/CG 库新写原生 `Blob` 且双向兼容旧 DataURL；`RADIO_CATALOG` 复用存 `remote_catalog_v2` 与 `lrc_v1:*` |
| `core/services/store-kit.js` | `STORE_LOCK_DOMAINS` (`feixun_logs`, `mvu`, `fx_global_config`, `wallet`, `moments`, `forum`, `bounty`, `oracle`, `cg`)<br>`withDomainLock(domain, fn, opts?)` / `createChatVarRepo(key, def, opts?)` / `createGlobalVarRepo(key, def, opts?)`<br>仓库读方法支持 `read({ clone: false })` 零拷贝只读路径；`patchGlobalConfig(mutator, opts?)` / `patchGlobalConfigSlice(sliceKey, updater, opts?)`<br>`registerRuntimeResettable(name, fn, { scope = 'both' \| 'chat_changed' \| 'teardown' })` / `runAllRuntimeResets(reason = 'teardown')` | 禁止无锁并发直写 `fx_global_config`；释放常驻 DOM 监听必传 `{ scope: 'teardown' }`；只读查询优先 `read({ clone: false })` 勿修改返回值；勿在模块顶层同步注册重置项 |
| `core/services/mvu-bridge.js` | `readMvuSnapshot(messageId=-1)` → `{ mvu, data, statData }` / `getStoryWeight(statData?)`<br>`mutateMvu(mutatorFn, { messageId=-1, applyStoryLogic=true, emitUpdate=true, source='terminal' })`<br>`emitMvuUpdated(statData, source='terminal')` | 禁止裸调 `apiInsertOrAssignVariables({ stat_data })` 绕过 `Mvu.replaceMvuData` 与重算；禁止读取错误路径 `世界.剧情权重` |
| `core/services/worldbook-ejs.js` | `getBoundWorldbookNames()` / `loadBoundWorldbookEntries(opts?)` / `invalidateWorldbookCache()`<br>`prepareEjsContext(statData?)` / `renderEjsText(raw, opts?)` / `renderWorldbookEntry(entry, opts?)`<br>`loadProEntriesBatch(charKeys, { limit=6, displayNameResolver?, renderEjs=true, joiner? })` | 禁止循环串行扫 `[Pro]` 词条；已内置并发去重、5s TTL 与切聊缓存失效 |
| `core/services/time-kit.js` | `SOLARIS_TIME_REGEX` / `validateSolarisTime(s)` / `parseSolarisTime(s)`<br>`formatSolarisShortTime(parsed, now?)` / `shiftGameTimeMinutes(base, deltaMin)` / `subtractGameTimeMinutes(base, minusMin)`<br>`shouldShowTimeDivider(...)` / `getSolarisDayKey(t, fb?)` / `formatSolarisCompactTime(t, fb?)` | 禁止各模块手写 `新历N年` 正则或重复时间偏移函数 |
| `core/services/text-id-kit.js` | `fnv1aHash(x)` / `fnv1aHex(x)` / `clampInt(v, min, max, fb?)` / `shuffleArray(items, opts?)`<br>`createPrefixedId(prefix?, opts?)` / `escapeHtml(x)` / `buildEmojiPromptLine(dict, normFn?, sep?)` | 禁止有偏 `.sort(() => Math.random() - 0.5)` 洗牌；禁止手写漏单引号的 HTML 转义 |

> **Core→UI 硬边界**：除 `core/host-env.js` 外，全 `core/` 目录严禁出现 `#fx-*` 选择器或 `getJQ()` 面板 DOM 操作，交互与弹窗必须走 `core/state.js:uiHooks` 回调。

---

## 表 3：UI 外壳与组件库速查表 (`ui/shell/*` & `ui/kit/*`)

| 模块路径 | 核心导出签名 | 调用规范与禁区 |
|---|---|---|
| `ui/shell/shell-router.js` | `registerRoute(id, def)` / `getRouteDef(id)` / `navigateTo(id, params?)` / `goBack(params?)` / `reconcileUiState(params?)`<br>`getCurrentRoute()` / `getNavStack()` / `closeAllViews(opts?)` / `onTerminalClose(opts?)` / `resetRouter(reason?)` / `clearThinkPolling()` | 新视图与设置页统一登记在 `ui/kit/view-routes.js`；关窗清理须走 `onTerminalClose` |
| `ui/shell/shell-header.js` | `setHeaderState({ title, subtitle, showBack, visibleSelectors, actions, searchPair, immersiveCls, panelCls, inNarrowHeader, onBack })`<br>`setHeaderTitle(t, opts?)` / `setHeaderSubtitle(s, opts?)` / `syncHeaderMarquee(opts?)` / `resetHeader()` / `bindShellHeader(disposables)` | 禁止直接操作 `#fx-header-title`、自建子应用顶栏/状态栏或复制跑马灯 |
| `ui/shell/lazy-mount.js` | `createLazyMountController({ disposables, radioWiring, syncHeaderAndViews })` → `{ ensureRouteMounted, ensureAppMounted, ensureModalsMounted, prepareRadioMount }` | 首屏仅挂外壳；设置/弹窗/发现子视图/电台首次进入按需注入模板与样式 |
| `ui/styles-bundle.js` | `injectTerminalStyles(doc?, extraCssChunks?)` / `ensureSubAppStyle(appKey, doc?)` / `resetSubAppStyles(doc?)`<br>`injectCgCardStyles(doc?)` / `purgeTerminalHostDom(doc, p$, beforeDone)` | `ensureSubAppStyle` 幂等按需注 `'moments' \| 'forum' \| 'bounty' \| 'oracle' \| 'radio' \| 'cg'`（`settings`/`modals` 已入首屏核心） |
| `ui/shell-layout.js` | `openTerminalPanel(...)` / `executeCloseTerminal()` / `switchRootTab(...)` / `openOverlayView(...)`<br>`markTabsDirty(...keys)` / `clearDirtyTabs()` / `isPanelVisible()` | 面板隐藏态不直接重绘后台 Tab，统一 `markTabsDirty` 待打开时再刷新 |
| `ui/radio-island-ui.js` | `createRadioUiKit()` / `createRadioIslandUI(...)` → `{ getState, setState, setPanelVisible, triggerAbsorb, setEnabled, setAppOpen, collapse, expand, updateTrack, updatePlayState, updateFavorite, updateProgress, updateBuffer, updateLyric, showToast, destroy }` | 面板隐藏时务必调 `setPanelVisible(false)` 自动收起并门控 0 DOM 写；纯合成动画禁止布局属性过渡 |
| `ui/kit/overlay-stack.js` | `OVERLAY_LAYER_TOKENS`（含 `'island'` / `'island-backdrop'` 等 12 个层级令牌） / `resolveLayerZIndex(layer, explicitZIndex?, sameLayerIndex?)`<br>`createOverlayStack(opts?)` / `getDefaultOverlayStack()` / `pushOverlay(opts)` / `closeOverlay(idOrEl, opts?)`<br>`closeTopOverlayEntry(opts?)` / `hasBlockingOverlayInStack()` / `bindOverlayStackEscape(disposables, opts?)` / `resetOverlayStack(reason?)` | 所有模态窗/Sheet/灯箱/灵动岛统一入栈，严禁捕获期 `Escape` 抢占 |
| `ui/kit/dialog.js` | `openModal(targetOrOpts, extra?)` / `closeModal(targetOrId, opts?)` / `openSheet(targetOrOpts, extra?)` / `closeSheet(targetOrId, opts?)`<br>`confirmDialog(optsOrMsg, opts?)` → `Promise<boolean>` / `promptDialog(optsOrMsg, opts?)` → `Promise<string\|null>` / `openLightbox(opts)` | **严禁** `hostConfirm`/`hostPrompt`/`window.confirm`/`window.prompt` 或手拼 `.fx-modal`；调用 `confirmDialog` 务必 `await` |
| `ui/kit/toast.js` | `createToastController(opts?)` / `showToast(msg, { type?, duration?, actionText?, onAction?, keepOpen?, zIndex? })` / `hideToast()` / `teardownToast()` | 面板内轻提示统一用 `showToast`（位于 `--fx-z-toast: 165`），禁止私造 `#iosToast` 等胶囊 |
| `ui/kit/gestures.js` | `DEFAULT_NO_SWIPE_SELECTOR` / `hasHorizontalScrollAncestor(...)`<br>`bindSwipeGesture(el, { direction, edgeWidth, threshold, mouse, noSwipeSelector, disposables, canStart, onStart, onMove, onCommit, onCancel })`<br>`bindHorizontalDragScroll(barEl, optsOrDisposables)` | 统一 Touch+Mouse 滑动与拖滚，禁止在 `tab-swipe.js` 写子应用特判 |
| `ui/kit/settings-form.js` | `createSettingsBinder({ root, doc?, load, save, defaults?, fields, disposables?, onChange?, onSync?, onValidationError? })` → `{ sync, read, save, reset, paintSliders, dispose }`<br>`clampNumericValue(raw, opts?)` / `paintRangeSlider(el)` | 支持 `checkbox`/`switch`/`range`/`slider`/`number`/`radio`/`seg`/`select`/`text`；步进按钮需阻断外层重复委托 |
| `ui/kit/avatar-media.js` | `renderAvatarHtml(opts)` / `bindAvatarFallback(rootEl, { disposables? })` / `syncMarqueeText(el, text, opts?)`<br>`renderRichTextWithEmojis(raw, opts?)` / `extractEmojiTokens(raw)` / `bindImageRetryHandler(rootEl, opts?)` / `hashAvatarColor(seed)` | 零内联 `onerror`；头像与 `[表情: ...]` 富文本必须复用本模块 |
| `ui/kit/list-widgets.js` | `renderEmptyState(opts)` / `renderChipBar(opts)` / `syncChipBarOverflow(scrollEl, btnEl, opts?)`<br>`renderPager(opts)` / `bindScrollLoadMore(scrollEl, opts)` / `renderCharPicker(opts)` / `filterCharPickerDom(...)` / `bindCharPickerSearch(opts)` / `renderSummaryCard(opts)` / `renderSummaryCardList(opts)` | 所有子应用空态、芯片栏、分页、角色选择器与摘要卡统一复用 |
| `ui/kit/media.js` | `cropSquareImageDataUrl(file, size=152)` / `hydrateMediaImages($root, attr, loadFn)` / `syncPanelHeaderHeight()`<br>`createImmersiveScrollController(opts)` / `createOverlayScrollbarController({ scrollSel, trackSel, thumbSel, disposables })` / `bindGlobalInlineEmojiRetry()` | 使用覆盖式滚动条必须传入 `disposables` 防观察者泄漏 |
| `ui/kit/emoji-preview.js` | `bindGlobalEmojiPreview(disposables)` | 统一全局悬浮与 350ms 长按表情预览（位于 `--fx-z-emoji-hover: 136`） |
| `ui/kit/emoji-anchor.js` | `startEmojiAnchorTracker(triggerEl, optsOrCb, disposables?)` / `stopEmojiAnchorTracker()` / `positionAnchoredEmojiPanel(triggerEl)` | 卸载时 `teardown()` 必须调 `stopEmojiAnchorTracker()` |
| `ui/kit/overlay.js` | 兼容门面：`toggleHdrPopover`, `closeHdrPopover`, `closeAllHdrPopovers`, `hasBlockingOverlay`, `hasAnyOpenOverlay`, `closeTopOverlay`, `bindGlobalOverlayHandlers`, `bindToggleSearchBar` | 新代码优先用 `dialog.js` + `overlay-stack.js`，勿新增 `openFxModal` |
| `core/radio-catalog.js` & `radio-utils.js` & `radio-lyrics.js` | `getCatalogCounts()` / `initRadioCatalog()` / `refreshRemoteCatalog()` / `getTagFacets()`<br>`resolveBlurredBg` / `getSyncBlurredBg` / `getBlurredBg` / `createLyricsManager` (`loadTrackLyrics`, `prefetchTrackLyrics`) | 曲库惰性初始化；`RADIO_BLURRED_BGS` 与 `RADIO_EMBEDDED_LYRICS` 默认空，模糊图走 `blurredCover` + 64×64 Canvas 回退，歌词走 R2 按需拉取 + IDB 缓存与 `inflightByTrackId` 去重 |
| `core/cg-store.js` & `cg-cache.js` | `readUnlockSnapshot()` / `isSceneUnlocked(..., snapshot?)` / `cgMapEqual(a, b)` / `fetchCgMap()`（30m TTL） / `disposeCgCache()` | 渲染 CG 网格须透传 `readUnlockSnapshot()` 避免循环读变量；`cg-cache` 走 IDB 原生 `Blob` 与 `createManagedBlobUrlPool` |

---

## 表 4：Z-Index 阶梯与公共 CSS 类速查表 (`tokens.css` & `kit-shared.css`)

- **权威 Z-Index 单一阶梯 (`ui/styles/tokens.css`)**：
  - 视图内层：`--fx-z-batch: 15` · `--fx-z-detail: 26`
  - 外壳常驻：`--fx-z-tabs: 30` · `--fx-z-header: 32` · `--fx-z-status-banner: 34` · `--fx-z-fab: 42` · `--fx-z-scroll-btn: 44`
  - 电台视图：`--fx-z-radio-view: 50` · `--fx-z-radio-mini: 52` · `--fx-z-radio-np: 56`
  - 气泡与岛：`--fx-z-popover: 60` · `--fx-z-island-backdrop: 64` · `--fx-z-island: 66`（严格低于弹窗与抽屉）
  - 浮层与输入：`--fx-z-sheet: 100` · `--fx-z-sheet-nested: 106` · `--fx-z-modal: 112` · `--fx-z-mention: 118` · `--fx-z-emoji: 124` · `--fx-z-emoji-hover: 136` · `--fx-z-emoji-fav: 138`
  - 顶置反馈：`--fx-z-lightbox: 150` · `--fx-z-toast: 165` · `--fx-z-unauth: 180`
  - 宿主文档级：`--fx-z-host-backdrop: 9998` · `--fx-z-host-ball: 9999` · `--fx-z-host-panel: 10000` · `--fx-z-host-ball-elevated: 10020` · `--fx-z-host-viewer: 10200`
- **主题语义令牌 (`ui/styles/tokens.css`)**：
  - 表面与边框：`--fx-bg` / `--fx-solid-bg` / `--fx-surface` / `--fx-surface-elevated` / `--fx-surface-muted` / `--fx-header-bg` / `--fx-input-bg` / `--fx-input-field` / `--fx-list-item-bg` / `--fx-list-item-hover` / `--fx-border` / `--fx-hairline` / `--fx-mask-bg` / `--fx-lock-bg`
  - 文字与状态：`--fx-text` / `--fx-text-sub` / `--fx-text-muted` / `--fx-time` / `--fx-accent` / `--fx-accent-hover` / `--fx-accent-soft` / `--fx-danger` / `--fx-success` / `--fx-warning`；曲线 `--fx-ease-{std,spring,out,soft,exit}` 与时长 `--fx-dur-{fast,base,mid,slow}`
- **公共 CSS 类 (`ui/styles/kit-shared.css`)**：
  - 加载/锁屏/空态/设置基类：`.fx-spin`、`.fx-spin-ring`、`.fx-set-view`、`.fx-lock-mask`（`.fx-lock-ring`/`.fx-lock-btn`）、`.fx-empty-state`
  - 弹窗/抽屉/灯箱/Toast/FAB：`.fx-toast-pill`、`.fx-dialog-{confirm,prompt,head,msg,input,actions,btn}`、`.fx-sheet-{mask,card,hdr,body,btn,gap}`、`.fx-lightbox-{mask,stage,cap,close}`、`.fx-fab-{stack,btn,mini}`
  - 芯片/选择器/头像/分页/表单：`.fx-chip-{bar,scroll,cnt,expand}`、`.fx-chip`、`.fx-picker-{avatar,sub}`、`.fx-avatar-{img,fallback}`、`.fx-feed-more-{wrap,btn,end}`、`.fx-compose-{input,media-panel,thumb,bar,tools,submit}`
  - **统一中性多媒体与图文类（取代旧跨前缀 `.fx-mom-*` 借壳）**：`.fx-scene-photo`、`.fx-photo-img`、`.fx-digest-item`（`.fx-digest-head`）、`.fx-inline-emoji`（`.is-sm`）
- **样式红线**：严禁在非 `moments-*` 文件借用 `.fx-mom-*` 类名；严禁在 `ui/styles/*.css` 使用 CSS `@import`（全由 `ui/styles-bundle.js` 聚合）；禁止重名 `@keyframes`；`cg-gallery.css` 必须保留 `.cg-card` 区块完整在文件后半段（供 `styles-bundle.js` `indexOf('.cg-card')` 切出正文图卡样式）。

---

## 表 5：持久化键与跨脚本全局契约红线表（100% 向后兼容，严禁改名）

| 类别 | 不可改名键名 / 路径清单 | 说明与约束 |
|---|---|---|
| **Chat 变量 (34)** | `feixun_logs`, `fx_groups`, `fx_unread`, `fx_summaries`, `fx_wb_uid`, `fx_proactive_state`, `fx_forced_unlocks`, `fx_pinned_chars`, `fx_bottom_chars`, `fx_custom_chars`, `fx_manual_emoji_groups`, `fx_notified_contacts`, `fx_user_profile`, `fx_rel_daily_quota`, `fx_unavailable_chars`, `fx_group_screen_cache`, `fx_checkpoints`, `fx_fired_calls`, `fx_wallet_ledger`, `fx_moments`, `fx_moments_auto_state`, `fx_forum`, `fx_forum_auto_state`, `fx_bounties`, `fx_bounty_auto_state`, `fx_oracle_logs`, `fx_oracle_manual_chapters`, `fx_oracle_chat_meta`, `fx_oracle_guard`, `fx_oracle_undo_stack`, `fx_radio_auto_state`, `unlocked_cg`, `unlocked_cg_virtual`, `cg_cheat_unlock` | 仅读写，严禁迁移改名或破坏旧存档字段结构；`fx_radio_auto_state` 用于自动配乐持久化去重 |
| **Global 变量 (11)** | `fx_global_config`, `fx_oracle_config`, `fx_theme_mode`, `fx_ball_position`, `fx_panel_position`, `fx_custom_chars`, `fx_emoji_map_cache`, `fx_recent_emojis`, `fx_favorite_emojis`, `fx_phone_card_prefs`, `cg_config` | 改 `fx_global_config` 切片必须走 `patchGlobalConfigSlice` 防并发覆写 |
| **LocalStorage (13)** | `fx_phone_card_prefs`, `cg_gallery_theme`, `CG_CACHE_EPOCH`, `wuwa.feixun.appearance.v1`, `wuwa.feixun.wallpaper.v1`, `wuwa_v2_auto_update_disabled`, `wuwa_v2_silent_auto_changelog`, `wuwa_v2_cached_version_label`, `wuwa_radio_config_v2`, `wuwa_radio_catalog_meta_v2`, `wuwa_radio_catalog_data_v2`, `wuwa_am_favorites_v1`, `wuwa_am_recent_v1` | 统一经 `safeLocalStorage()` / `readStorageJson()` 读取（兼容隐藏 iframe） |
| **IndexedDB (4)** | `feixunImgCacheDB` (`images`), `wuwa_cg_cache` (`imgs`), `feixunMomentsMediaDB` (`media`), `wuwa_radio_catalog_db` (`catalog`) | 统一经 `idb-kit.js:openIdbStore(TERMINAL_IDB_STORES.*)` 连接复用 |
| **MVU `stat_data`** | **读**：`世界.当前时间`, `世界.所在地点`, `剧情.剧情权重`（勿读 `世界.剧情权重`）, `剧情.是否为后日谈`, `剧情.当前伴星`, `剧情.已完成伴星`, `剧情.约定`, `_storyState`, `玩家.{是否是漂泊者,性别,贝币,债务,信物}`, `角色.<名>.{联系方式,是否在场,经济状况,收到赠礼,对主角关系}`（兼容 `女性角色`/`羁绊列表`）, `_已知角色名单`<br>**写（走 `mutateMvu`）**：`世界.当前时间`, `插图系统`, `玩家.{贝币,_贝币账本,资产,物品栏}`, `角色.<名>.{收到赠礼,对主角关系,联系方式}`, 神鱼 `<JSONPatch>` | 写入必走 `mvu-bridge.js:mutateMvu`（串行锁 + `replaceMvuData` + `calculateStoryLogic` + `wuwa:mvu-updated`） |
| **宿主全局 (`registry.js`)** | **对外暴露**：`__FX_ASSETS__`, `FeixunShared`, `FeixunMainline`, `openCGGallery`, `recordCGUnlock`, `cgSwitchImg`, `openCGFull`, `cgImgOnLoad`, `matchCGCharacter`, `__CG_CHARACTERS__`, `__fxOraclePatchActive`（`parseMessage` 临时令牌）<br>**依赖宿主**：`__WUWA_V2_RUNTIME__`, `__WUWA_V2_SYNC_HUB__`, `WuWaShared`, `calculateStoryLogic`<br>**事件**：`wuwa:terminal`, `wuwa:mvu-updated`, `wuwa:sync-prefs-changed`, `wuwa:worldbook-synced`, `fx-assets-ready`, `fx-phone-prefs-changed`, `fx-phone-appearance-{request,changed}` | 新增全局挂载必须先在 `src_v2/shared/contracts/registry.js` 登记 |

---

## 表 6：本地验证与离线预览命令速查

| 命令 | 作用与验收门槛 |
|---|---|
| `npm run v2:verify` | 静态规范、单文件 ≤500 行（`>400` 警告）、零内联事件、全局白名单、静态导入与正则安全检查（要求 `0 errors, 0 warnings`；加 `--source-only` 仅扫源码） |
| `npm run v2:build` | 编译打包 `dist_r2/v2-beta/scripts/feixun.<hash>.js`、`dist_card/debug/feixun.bundle.js` 与各 `dist_card/loaders/*.loader.js` |
| `npm test` | 运行 `node --test src_v2/tests/*.test.mjs` 全量单测（Node v24 下新单测须在 `before()`/`after()` 捕获恢复 `console.log/info/debug`） |
| `npm run v2:preview` | 编译并生成独立全终端离线浏览器预览工作台 `dist_card/terminal-preview.html`（Mock 宿主 + 浮层/设置巡检 + 3 次连续热重载自检） |
| `npm run v2:deploy:beta` / `npm run check:html` | 停 `watch` 后执行：全量构建、写入本地卡片壳并上传 R2 `v2-beta/`，以及验证正则 HTML（未获指令勿推线上） |
