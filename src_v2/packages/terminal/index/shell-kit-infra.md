# terminal / shell-kit-infra — 外壳、UI Kit 与底层服务

> 入口装配、Services、AI/任务队列、UI Kit、Shell 路由与 uiHooks 映射（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (90)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/ai-generate.js` (384L) | 飞讯四模式思维链识别、… | `buildCustomApiOption:205, buildFeixunChatConfig:227` (+19) | — |
| `core/feed-time-pager.js` (139L) | 动态与论坛共享的 0~… | `FEED_PAGE_SIZE:11, MAX_FEED_MINUTES_AGO:12` (+17) | — |
| `core/host-env.js` (223L) | 终端宿主环境安全封装（… | `PHONE_VIEWPORT:12, apiCreateChatMessages:193` (+22) | sh:host |
| `core/image-cache-helpers.js` (108L) | 图片缓存的 Blob/… | `dataUrlToBlob:23, fxDataUrlToBlobUrl:58` (+5) | — |
| `core/image-cache.js` (339L) | 飞讯头像与表情包 In… | `FX_IMG_DB_NAME:34, FX_IMG_STORE:35` (+22) | sh:image-validation |
| `core/preset-dispatch.js` (350L) | 「使用内置预设（Izu… | `buildUserPresetGenerateArgs:210, canUseCharDescriptionOverride:123` (+6) | — |
| `core/prompt-shield-config.js` (235L) | 终端加强破限子开关默认… | `DEFAULT_JB_ENHANCE_OPTIONS:35, DEFAULT_MEOWSSIAH_ENABLED:14` (+10) | — |
| `core/prompt-shield-sanitize.js` (363L) | 终端加强破限纯文本管线… | `buildShieldCommentBlock:122, collectProtectedSpans:193` (+12) | — |
| `core/prompt-shield.js` (400L) | 终端加强破限调度层（总… | `applyShieldToOutgoingMessages:352, buildShieldCommentBlock:30` (+16) | — |
| `core/services/ai-client.js` (393L) | 终端统一 AI 请求管… | `AI_SOFT_FAIL_PATTERNS:19, extractJsonArray:132` (+6) | — |
| `core/services/http-cache.js` (368L) | 终端统一 HTTP 请… | `DEFAULT_FETCH_TIMEOUT_MS:9, buildJsDelivrMirrors:64` (+5) | sh:github-assets |
| `core/services/idb-kit.js` (231L) | 终端统一 Indexe… | `TERMINAL_IDB_STORES:9, closeAllIdbStores:226` (+1) | — |
| `core/services/mvu-bridge.js` (230L) | 终端统一 MVU 变量… | `emitMvuUpdated:24, getStoryWeight:72` (+2) | sh:mvu-keys |
| `core/services/store-kit.js` (357L) | 分域细粒度异步互斥锁、… | `STORE_LOCK_DOMAINS:17, createChatVarRepo:216` (+9) | sh:registry(+1)·gk:WUWA_V2_RUNTIME |
| `core/services/task-runner.js` (219L) | 声明式后台任务处理器注… | `clearTaskRuntimeState:193, ensureTaskRuntimeState:10` (+16) | — |
| `core/services/text-id-kit.js` (131L) | 终端通用基础纯函数：F… | `buildEmojiPromptLine:121, clampInt:42` (+5) | sh:dom |
| `core/services/time-kit.js` (206L) | 索拉里斯历法统一解析、… | `SOLARIS_MONTH_DAYS:7, SOLARIS_TIME_REGEX:6` (+9) | — |
| `core/services/worldbook-ejs.js` (358L) | 终端统一世界书读取、短… | `getBoundWorldbookNames:104, invalidateWorldbookCache:56` (+5) | — |
| `core/state.js` (187L) | 终端全局运行时状态中心… | `FeixunShared:50, isWatchingChat:177` (+6) | sh:registry(+1)·gk:WUWA_V2_RUNTIME |
| `core/task-queue.js` (260L) | 飞讯后台生成任务队列调… | `cancelGroupQueueTasks:27, enqueueTask:59` (+6) | — |
| `core/task-runners.js` (140L) | 飞讯任务处理器兼容门面… | `FX_MEDIA_RULE_TEXT:26, enqueueTask:26` (+8) | — |
| `core/tool-call-bridge.js` (387L) | 终端工具调用：上下文搬… | `CONTEXT_DESC_HEADER:35, CONTEXT_TOOL_ACK_DESC:35` (+29) | — |
| `core/tool-call-context.js` (368L) | 终端工具调用上下文切分… | `CONTEXT_DESC_HEADER:8, CONTEXT_ONLY_GUIDE:11` (+25) | — |
| `core/tool-call-helpers.js` (417L) | 终端工具调用响应解包纯… | `CONTEXT_TOOL_NAME:7, TERMINAL_REPLY_TOOL_NAME:6` (+8) | — |
| `core/tool-call-turing-codec.js` (280L) | 图灵模式编解码与清洗：… | `BLOCK_REASON_RX:13, IncrementalContentDecoder:19` (+11) | — |
| `core/tool-call-turing-stream.js` (344L) | 图灵模式流式解包、前段… | `BLOCK_REASON_RX:18, IncrementalContentDecoder:18` (+8) | — |
| `core/tool-call-turing.js` (272L) | 图灵模式工具调用策略、… | `EXTERNAL_TURING_FETCH_MARKER:36, EXTERNAL_TURING_INSTANCE_KEY:35` (+24) | — |
| `core/worldbook-sync.js` (354L) | 终端世界书统一同步引擎… | `checkAndCleanDirtyWorldbook:303, dispatchFeixunSync:337` (+9) | — |
| `data/ai-prompts-data.js` (311L) `[DATA]` | 飞讯业务问题、输出格式… | `FEIXUN_COT_BODY:32, FEIXUN_COT_REL_STEP:20` (+11) | — |
| `data/konata-prompts-data.js` (62L) | 泉此方最小身份、B1 … | `KONATA_ACCEPT_PROMPT:5, KONATA_B1_ASSISTANT_PROMPT:9` (+18) | — |
| `data/prompt-shield-dict.js` (89L) | 终端加强破限静态词表：… | `SANITIZER_ZERO_WIDTH_CHAR:6, SENSITIVE_WORDS:85` (+7) | — |
| `index.js` (399L) | 「终端」（飞讯 v3.… | `openDiscoverEntry:103, registerHostEvent:152` (+3) | sh:host(+3)·ev:MVU_UPDATED |
| `ui/ball-notify-bubble.js` (274L) | 终端悬浮球侧边气泡通知… | `dismissBallNotify:101, dismissRedPacketToast:271` (+4) | sh:dom |
| `ui/drag-tabs-helper.js` (57L) | 终端通用交互辅助：横向… | `applyMemberSearchFilter:16, bindHorizontalDragScroll:8` (+4) | — |
| `ui/kit/anim-cleanup.js` (133L) | 一次性转场动画类自动回… | `VIEW_ANIM_CLASSES:15, VIEW_ANIM_CLASS_LIST:8` (+4) | — |
| `ui/kit/avatar-media.js` (205L) | 终端公共头像渲染与兜底… | `DEFAULT_AVATAR_PALETTE:9, bindAvatarFallback:76` (+7) | sh:github-assets(+1) |
| `ui/kit/conditional-fold.js` (318L) | 设置项显隐与折叠面板共… | `bindSmoothDetails:182, setConditionalVisible:65` | — |
| `ui/kit/dialog.js` (372L) | 终端统一主题浮层原语：… | `CLOSE_X_SVG:10, attachBackdropClickGuard:43` (+7) | sh:dom·act:cancel:275(+8) |
| `ui/kit/emoji-anchor.js` (222L) | 表情面板自适应锚点定位… | `positionAnchoredEmojiPanel:42, startEmojiAnchorTracker:99` (+1) | sh:dom |
| `ui/kit/emoji-preview.js` (296L) | 全局跨视图表情包悬浮 … | `bindGlobalEmojiPreview:86` | sh:dom |
| `ui/kit/gestures.js` (361L) | 终端统一触控/鼠标手势… | `DEFAULT_NO_SWIPE_SELECTOR:101, attachPointerTranslateDrag:18` (+4) | sh:dom |
| `ui/kit/github-image-retry.js` (97L) | 终端 GitHub 图… | `bindGithubImageRetry:8` | sh:github-assets |
| `ui/kit/list-widgets.js` (187L) | 子应用公共列表与筛选控… | `EMPTY_CREST_SVG:17, bindCharPickerSearch:152` (+9) | sh:dom |
| `ui/kit/media.js` (384L) | 终端公共媒体与视图辅助… | `bindGlobalInlineEmojiRetry:372, createImmersiveScrollController:155` (+4) | sh:dom |
| `ui/kit/overlay-stack.js` (280L) | 终端统一 LIFO 浮… | `OVERLAY_LAYER_TOKENS:28, bindOverlayStackEscape:278` (+11) | sh:dom |
| `ui/kit/overlay.js` (329L) | 终端浮层兼容门面：顶栏… | `CLOSE_X_SVG:11, attachBackdropClickGuard:11` (+15) | sh:panel-keyboard·act:pc-companion-toggle:223 |
| `ui/kit/settings-form.js` (319L) | 声明式设置表单绑定器（… | `bindRefreshCountSlider:278, buildRefreshCountSliderHtml:235` (+4) | sh:dom |
| `ui/kit/toast.js` (133L) | 终端面板内统一轻提示胶… | `createPanelNotifyBridge:125, createToastController:14` (+3) | sh:dom |
| `ui/kit/view-routes.js` (209L) | 终端声明式视图路由注册… | `ALL_CTX_HDR_BTNS_SEL:30, OVERLAY_VIEW_MAP:12` (+2) | — |
| `ui/shell-drag-ball.js` (377L) | 终端可拖拽悬浮球、未读… | `clampBallElPosition:92, fxApplyPanelPosition:164` (+10) | sh:dom(+1) |
| `ui/shell-layout.js` (386L) | 终端主面板外壳控制：明… | `applyUnifiedTheme:70, bindShellDragAndBall:358` (+22) | act:fx-theme-mode:76(+1) |
| `ui/shell-statusbar.js` (221L) | 终端顶部状态栏（当前游… | `cleanupStatusBarListeners:78, fxEditGlobalCurrentTime:142` (+3) | sh:dom(+1) |
| `ui/shell/app-wallpaper.js` (165L) | 手机应用桌面与通用设置… | `bindAppWallpaper:39, paintAppWallpaper:16` (+1) | — |
| `ui/shell/appearance-tokens.js` (103L) | 终端统一毛玻璃 5 级… | `computeAppearanceTokens:16` | — |
| `ui/shell/ball-preview.js` (131L) | 终端悬浮球统一视口边缘… | `clampBallElPosition:70, getSafeBallBounds:41` (+2) | — |
| `ui/shell/desktop-chat.js` (234L) | 桌面飞讯双栏 / 微信… | `COL2_DEFAULT_W:13, COL2_MAX_W:15` (+7) | act:pc-list-toggle:38(+1) |
| `ui/shell/ios-cc-gestures.js` (105L) | 控制中心磁贴长按进入二… | `CC_LONG_PRESS_MS:9, bindCcLongPress:37` (+1) | sh:dom |
| `ui/shell/ios-cc-markup.js` (42L) | 全局控制中心纯静态 S… | `CC_BTN_ICON:9, ICONS:11` (+1) | — |
| `ui/shell/ios-control-center.js` (348L) | 手机桌面全局 iOS … | `bindIosControlCenter:37, toggleIosControlCenter:35` | sh:events(+2)·ev:WORLDBOOK_STATE |
| `ui/shell/ios-gestures.js` (365L) | iOS 主屏长按进入编… | `bindIosGestures:49, computeFlipDelta:11` | — |
| `ui/shell/ios-grid.js` (68L) | 四列桌面。只在用户拖动… | `moveHome:44, packHome:16` (+1) | — |
| `ui/shell/ios-home-swap.js` (326L) | 零 DOM 依赖的 i… | `COLS:7, canSpawnNextPage:308` (+7) | — |
| `ui/shell/ios-home.js` (352L) | 手机与桌面通用的 iO… | `bindIosHome:139, getIosDimOpacity:130` (+8) | sh:cdn-image(+1) |
| `ui/shell/ios-layout.js` (94L) | iOS 主屏独立排列数… | `DEFAULT_DIM_OPACITY:23, IOS_APPS:7` (+7) | — |
| `ui/shell/ios-motion.js` (108L) | iOS 桌面应用启动/… | `animateAppClose:87, animateAppOpen:64` (+4) | — |
| `ui/shell/ios-pages.js` (398L) | 桌面和应用库共用一条横… | `createHomePages:9` | — |
| `ui/shell/ios-widgets.js` (190L) | 主屏 2×2 时钟/天… | `autoLight:114, hostAction:118` (+3) | sh:events·ev:PLOT_OPEN(+1) |
| `ui/shell/lazy-mount.js` (247L) | 终端首屏静态 DOM … | `createLazyMountController:62` | sh:dom |
| `ui/shell/mobile-home.js` (249L) | 桌面模式管理（仅保留 … | `DEFAULT_DESKTOP_HOME:22, DEFAULT_PHONE_HOME:21` (+13) | act:ios-reset-layout:177 |
| `ui/shell/mobile-window-mode.js` (228L) | 手机端三档窗口模式（铺… | `MOBILE_FLOAT_POS_KEY:13, MOBILE_WINDOW_MODE_CYCLE:14` (+13) | act:mobile-window-mode:74(+2) |
| `ui/shell/nav-topology.js` (176L) | 终端三态导航拓扑真源（… | `CLASSIC_ROOT_ROUTES:12, computeRebasedNavStack:47` (+6) | — |
| `ui/shell/panel-geometry.js` (386L) | 终端窗口的可用空间、默… | `bindDesktopWindowResizeEdges:123, clampExpandedPanelPos:342` (+13) | — |
| `ui/shell/pc-chat-info-drawer.js` (249L) | PC 宽屏飞讯右侧统一… | `PC_DRAWER_LS_DM:25, PC_DRAWER_LS_GROUP:24` (+8) | sh:dom·act:pc-info-drawer-toggle:192 |
| `ui/shell/pc-chat-inspector-actions.js` (185L) | PC 宽屏会话右侧栏 … | `INVITE_PLUS_SVG:21, KICK_X_SVG:22` (+5) | sh:dom |
| `ui/shell/pc-classic-rail.js` (163L) | PC 经典微信三栏模式… | `PC_CLASSIC_MID_MAX_W:17, bindPcClassicRail:101` (+3) | sh:events·ev:WORLDBOOK_STATE |
| `ui/shell/pc-companion.js` (399L) | PC 侧边伴随模式（#… | `COMPANION_DOCK_LEFT_CLS:15, COMPANION_DOCK_RIGHT_CLS:16` (+37) | sh:events·ev:WORLDBOOK_OPEN(+2)·act:pc-companion-mode:190(+2) |
| `ui/shell/pc-composer-resize.js` (202L) | PC 宽屏飞讯输入区紧… | `PC_COMPOSER_DEFAULT_H:9, PC_COMPOSER_HEIGHT_LS:13` (+10) | — |
| `ui/shell/pc-dialog-host.js` (134L) | PC 宽屏悬浮对话框宿… | `closePcDialogHost:79, isPcDialogOpen:74` (+1) | sh:dom |
| `ui/shell/pc-profile-popover.js` (187L) | PC 顶栏左上角头像资… | `bindPcProfilePopover:149, closePcProfilePopover:116` (+4) | sh:dom(+2)·act:pc-companion-toggle:174 |
| `ui/shell/pc-rail-menu.js` (263L) | PC 经典三栏左下角 … | `RAIL_POPOVER_HTML:20, bindPcRailMenu:207` (+4) | sh:events(+1)·ev:WORLDBOOK_STATE·act:pc-companion-toggle:236 |
| `ui/shell/pc-settings-split.js` (218L) | PC 设置双栏（212… | `SETTINGS_PC_GROUPS:20, SETTINGS_PC_KEYS:25` (+12) | sh:dom |
| `ui/shell/pc-shell-wiring.js` (399L) | PC 模式外壳装配与外… | `bindPcShellFeatures:312, getNavStackFlags:27` (+14) | — |
| `ui/shell/pc-window-morph.js` (380L) | PC 端面板几何平滑变… | `bindMorphGuard:50, cancelDeferredMorphRender:80` (+6) | — |
| `ui/shell/phone-screen.js` (95L) | 手机端外层始终盖住酒馆… | `fitPhonePanel:70, releasePhoneScreen:57` (+3) | — |
| `ui/shell/shell-header.js` (246L) | 终端顶部栏（.fx-h… | `bindShellHeader:231, invokeHeaderBackOverride:209` (+5) | sh:dom |
| `ui/shell/shell-router.js` (386L) | 终端声明式视图路由器：… | `clearThinkPolling:20, closeAllViews:339` (+13) | — |
| `ui/shell/window-pos-visibility.js` (155L) | 「窗口位置」偏离默认位… | `DESKTOP_POSITION_KEY:14, FLOAT_POSITION_KEY:15` (+3) | sh:host |
| `ui/styles-bundle.js` (186L) | 终端核心样式注入与子应… | `ensureSubAppStyle:115, injectCgCardStyles:96` (+3) | — |
| `ui/tab-swipe.js` (344L) | 终端统一左右切页与右滑… | `bindRootTabSwipe:130, bindSwipeBackViews:220` | sh:dom |
| `ui/templates/index.js` (191L) | 终端 HTML 模板按… | `getDiscoverPlaceholderHtml:158, getFeaturesPlaceholderHtml:179` (+3) | — |
## HTML 模板 (6)
- **`ui/shell/app-wallpaper.html` (36L)**：#id 共 9 个（`#fx-paper*`×8, `#fx-app*`×1）；区块 `#fx-app-paper:1-35`, `#fx-paper-state:2-2`
- **`ui/shell/classic-tabs.html` (31L)**：#id 共 2 个（`#fx-tab*`×1, `#fx-classic*`×1）；区块 `#fx-tab-unread-badge:5-5`, `#fx-classic-discover-badge:20-20`
- **`ui/shell/home-settings.html` (16L)**：#id 共 2 个（`#fx-home*`×2）；区块 `#fx-home-label:2-2`, `#fx-home-reset-layout:14-14`；`data-action`：`ios-reset-layout:14`
- **`ui/shell/mobile-home.html` (78L)**：#id 共 5 个（`#fx-app*`×4, `#fx-view*`×1）；区块 `#fx-view-home:1-77`, `#fx-app-moments-badge:72-72`, `#fx-app-forum-badge:73-73`, `#fx-app-bounty-badge:74-74`, `#fx-app-oracle-dot:75-75`；`data-action`：`radio-prev:37`, `radio-toggle:38`, `radio-next:39`
- **`ui/templates/modals.html` (149L)**：#id 共 41 个（`#fx-grm*`×17, `#fx-group*`×6, `#fx-proactive*`×6, `#fx-sig*`×5, `#fx-summary*`×2, `#fx-cancel*`×1）；区块 `#fx-group-modal:1-28`, `#fx-cancel-group:3-5`, `#fx-sig-modal:30-49`, `#fx-sig-cancel:32-34`, `#fx-summary-modal:51-71`, `#fx-close-summary:53-55`, `#fx-proactive-wl-modal:73-85`, `#fx-proactive-bl-modal:87-99`
- **`ui/templates/panel.html` (366L)**：#id 共 148 个（`#fx-me*`×18, `#fx-pc*`×15, `#fx-addchar*`×11, `#fx-view*`×8, `#fx-plus*`×7, `#fx-header*`×6）；区块 `#fx-backdrop:1-365`, `#fx-main-panel:2-364`, `#fx-unauth-mask:3-12`, `#fx-img-progress:14-18`, `#fx-pc-rail:20-35`, `#fx-view-add-char:218-251`, `#fx-view-cg:252-282`, `#fx-view-discover:283-288`；`data-action`：`pc-list-toggle:49`, `pc-open-profile:51`, `pc-edit-time:55`, `pc-companion-toggle:56`, `pc-close-terminal:57`, `pc-list-toggle:146`
## uiHooks 注册→调用清单 (84)
- **`index.js`**：applyLiveAvatarSrc:122→core/image-cache:312(+2)；buildContactList:119→core/contact-unlock:237(+33)；dismissBallNotify:142→无；dismissRedPacketToast:142→core/redpacket-claim-task:28(+4)；ensureModalsMounted:144→ui/group-modals-ui:164(+1)；ensureRouteMounted:143→ui/api-summary-modals-ui:42(+12)；handleForumBack:124→ui/forum-tab-ui:90(+1)；handleMainlineBountyDones:129→core/mainline-coordinator:263(+1)；handleOracleBack:124→ui/kit/view-routes:119；isPanelVisible:142→core/cg-floor-cards:172(+15)；markTabsDirty:143→core/mainline-coordinator:44(+4)；onTerminalPanelOpen:145→ui/shell-layout:306；openBountySettingsView:138→ui/bounty-tab-ui:343(+2)；openBountySubView:127→core/mainline-sms-cards:244(+2)；openCGGallery:141→core/cg-floor-cards:298；openChat:119→ui/bounty-tab-ui:160(+6)；openForumSettingsView:137→ui/me-tab-ui:304(+1)；openForumSubView:126→ui/ball-notify-bubble:197(+3)；openMomentsSettingsView:136→ui/me-tab-ui:303(+1)；openMomentsSubView:125→ui/ball-notify-bubble:195(+7)；openOracleSettingsView:139→ui/oracle-tab-ui:333(+4)；openRadioSubView:128→ui/ball-notify-bubble:201；openTerminalPanel:140→ui/ball-notify-bubble:203；openTerminalToChat:140→core/mainline-coordinator:313(+6)；openWalletView:124→ui/shell/mobile-home:110(+4)；refreshOracleDiscoverDot:124→core/oracle-engine:301(+2)；refreshWalletBalanceUI:130→core/economy-wallet:27(+2)；renderBountyView:123→core/bounty-engine:40(+7)；renderCgTab:122→core/cg-cache:235(+5)；renderChatMessages:119→core/availability-store:163(+46)；renderCheckpointsMonitor:140→core/mainline-coordinator:87(+4)；renderContactList:119→ui/char-tags-modal:279(+3)；renderDiscoverTab:122→core/forum-engine:273(+5)；renderEmojiPanel:121→core/emoji-system:251；renderForumView:123→core/forum-engine:48(+6)；renderMeTab:122→ui/kit/view-routes:57(+5)；renderMobileHome:117→ui/shell-layout:137(+2)；renderMomentsView:123→core/moments-engine:81(+7)；renderOracleView:123→core/oracle-engine:259(+8)；renderWalletView:124→ui/payment-pages-ui:221(+1)；restoreDraftFromMessages:121→core/send-delete:434；setPendingAttachment:121→无；showBallNotify:142→core/bounty-engine:129(+13)；showCgViewer:141→core/cg-floor-cards:194(+1)；showRedPacketToast:142→core/redpacket-engine:215；syncTypingBubbleUI:120→core/chat-reply-runner:144(+4)；triggerPokeShake:120→core/poke-runner:95(+1)；updateChatRelBarUI:119→core/chat-reply-runner:219(+7)；updateCurrentTimeBarUI:118→core/economy-wallet:28(+2)；updateDiscoverBadge:124→core/bounty-engine:41(+12)；updateFloatingBallBadge:118→core/mainline-sync-store:75(+5)；updateGlobalBannerUI:118→core/availability-store:281(+31)；updateHomeArt:117→core/cg-floor-cards:172；updateHomeMessages:117→ui/shell-drag-ball:107；updateHomeRecord:117→core/radio-wiring:123(+4)；updateSendButtonIcon:120→core/send-delete:294(+7)
- **`unregistered`**：closeControlCente→ui/shell/ios-control-center:340(+1)；switchHomeMod→ui/shell/pc-shell-wiring:360(+1)
- **`ui/shell/ios-control-center.js`**：closeControlCenter:340→ui/shell/ios-control-center:344(+4)
- **`core/radio-wiring.js`**：closeRadioIfOpen:168→ui/kit/view-routes:157(+6)；closeRadioSettingsOverlay:165→ui/kit/view-routes:156(+1)；getPlayingCover:160→无；handleRadioBack:167→ui/kit/view-routes:159(+1)；homePlayer:149→ui/shell/ios-control-center:33(+6)；openRadioSettingsView:164→ui/me-tab-ui:306(+4)；openRadioView:166→index:128(+5)；syncDiscoverRadioPill:174→ui/moments-tab-ui:32(+4)；syncRadioClock:173→无；syncRadioTheme:172→ui/shell-layout:82
- **`ui/settings-modals-ui.js`**：confirmDialog:76→core/contact-ops:116(+7)；getChatScrollTop:92→core/send-delete:251(+1)；hasImgProgressUI:109→core/image-cache:316；isEmojiPanelVisible:108→core/emoji-system:250；promptDialog:76→无；removeChatRowsFromDom:94→core/proactive-reroll:167(+2)；setBatchBarVisible:86→core/send-delete:118(+1)；setChatScrollTop:93→core/send-delete:293(+1)；setEmojiRefreshSpinning:107→core/emoji-system:202(+1)；setImgProgressState:110→core/image-cache:318(+2)；updateBatchBarUI:77→core/send-delete:102
- **`ui/radio-host.js`**：getRadioHeaderActions:194→ui/kit/view-routes:130；getRadioHeaderTitle:193→ui/kit/view-routes:129；setRadioPanelVisible:192→ui/shell-layout:318(+1)
- **`ui/shell/pc-shell-wiring.js`**：switchHomeMode:360→ui/shell/ios-control-center:219(+3)
<!-- AUTO-GEN:END -->
