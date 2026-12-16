# terminal / shell-kit-infra — 外壳、UI Kit 与底层服务

> 入口装配、Services、AI/任务队列、UI Kit、Shell 路由与 uiHooks 映射（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (52)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/ai-generate.js` (355L) | 飞讯四模式思维链识别、… | `buildCustomApiOption:205, buildFeixunChatConfig:224` (+19) | — |
| `core/feed-time-pager.js` (139L) | 动态与论坛共享的 0~… | `FEED_PAGE_SIZE:11, MAX_FEED_MINUTES_AGO:12` (+17) | — |
| `core/host-env.js` (206L) | 终端宿主环境安全封装（… | `PHONE_VIEWPORT:12, apiCreateChatMessages:176` (+21) | sh:host |
| `core/image-cache.js` (422L) | 飞讯头像与表情包 In… | `FX_IMG_DB_NAME:18, FX_IMG_STORE:19` (+22) | sh:image-validation |
| `core/prompt-shield-config.js` (96L) | 终端加强破限子开关默认… | `DEFAULT_JB_ENHANCE_OPTIONS:6, JB_ENHANCE_OPTION_KEYS:12` (+3) | — |
| `core/prompt-shield-sanitize.js` (358L) | 终端加强破限纯文本管线… | `buildShieldCommentBlock:118, collectProtectedSpans:188` (+12) | — |
| `core/prompt-shield.js` (478L) | 终端加强破限调度层（总… | `buildShieldCommentBlock:34, clearInFlightMarkers:56` (+11) | — |
| `core/services/ai-client.js` (358L) | 终端统一 AI 请求管… | `AI_SOFT_FAIL_PATTERNS:15, extractJsonArray:128` (+6) | — |
| `core/services/http-cache.js` (368L) | 终端统一 HTTP 请… | `DEFAULT_FETCH_TIMEOUT_MS:9, buildJsDelivrMirrors:64` (+5) | sh:github-assets |
| `core/services/idb-kit.js` (231L) | 终端统一 Indexe… | `TERMINAL_IDB_STORES:9, closeAllIdbStores:226` (+1) | — |
| `core/services/mvu-bridge.js` (230L) | 终端统一 MVU 变量… | `emitMvuUpdated:24, getStoryWeight:72` (+2) | sh:mvu-keys |
| `core/services/store-kit.js` (357L) | 分域细粒度异步互斥锁、… | `STORE_LOCK_DOMAINS:17, createChatVarRepo:216` (+9) | sh:registry(+1)·gk:WUWA_V2_RUNTIME |
| `core/services/task-runner.js` (219L) | 声明式后台任务处理器注… | `clearTaskRuntimeState:193, ensureTaskRuntimeState:10` (+16) | — |
| `core/services/text-id-kit.js` (131L) | 终端通用基础纯函数：F… | `buildEmojiPromptLine:121, clampInt:42` (+5) | sh:dom |
| `core/services/time-kit.js` (206L) | 索拉里斯历法统一解析、… | `SOLARIS_MONTH_DAYS:7, SOLARIS_TIME_REGEX:6` (+9) | — |
| `core/services/worldbook-ejs.js` (340L) | 终端统一世界书读取、短… | `getBoundWorldbookNames:104, invalidateWorldbookCache:56` (+5) | — |
| `core/state.js` (186L) | 终端全局运行时状态中心… | `FeixunShared:50, isWatchingChat:176` (+6) | sh:registry(+1)·gk:WUWA_V2_RUNTIME |
| `core/task-queue.js` (227L) | 飞讯后台生成任务队列调… | `cancelGroupQueueTasks:27, enqueueTask:38` (+6) | — |
| `core/task-runners.js` (140L) | 飞讯任务处理器兼容门面… | `FX_MEDIA_RULE_TEXT:26, enqueueTask:26` (+8) | — |
| `core/tool-call-bridge.js` (266L) | 终端专属「工具调用」模… | `CONTEXT_TOOL_NAME:16, TERMINAL_REPLY_TOOL_NAME:16` (+12) | — |
| `core/tool-call-helpers.js` (343L) | 终端工具调用响应解包纯… | `CONTEXT_TOOL_NAME:7, TERMINAL_REPLY_TOOL_NAME:6` (+6) | — |
| `core/worldbook-sync.js` (354L) | 终端世界书统一同步引擎… | `checkAndCleanDirtyWorldbook:303, dispatchFeixunSync:337` (+9) | — |
| `data/ai-prompts-data.js` (308L) `[DATA]` | 飞讯业务问题、输出格式… | `FEIXUN_COT_BODY:32, FEIXUN_COT_REL_STEP:20` (+11) | — |
| `data/konata-prompts-data.js` (35L) | 泉此方最小身份、B1 … | `KONATA_ACCEPT_PROMPT:5, KONATA_B1_ASSISTANT_PROMPT:9` (+14) | — |
| `data/prompt-shield-dict.js` (89L) | 终端加强破限静态词表：… | `SANITIZER_ZERO_WIDTH_CHAR:6, SENSITIVE_WORDS:85` (+7) | — |
| `index.js` (378L) | 「终端」（飞讯 v3.… | `registerHostEvent:132, waitMvuReadyOptional:145` (+2) | sh:host(+3)·ev:MVU_UPDATED |
| `ui/ball-notify-bubble.js` (274L) | 终端悬浮球侧边气泡通知… | `dismissBallNotify:101, dismissRedPacketToast:271` (+4) | sh:dom |
| `ui/drag-tabs-helper.js` (57L) | 终端通用交互辅助：横向… | `applyMemberSearchFilter:16, bindHorizontalDragScroll:8` (+4) | — |
| `ui/kit/avatar-media.js` (205L) | 终端公共头像渲染与兜底… | `DEFAULT_AVATAR_PALETTE:9, bindAvatarFallback:76` (+7) | sh:github-assets(+1) |
| `ui/kit/dialog.js` (301L) | 终端统一主题浮层原语：… | `CLOSE_X_SVG:10, closeModal:126` (+6) | sh:dom·act:cancel:205(+8) |
| `ui/kit/emoji-anchor.js` (206L) | 表情面板自适应锚点定位… | `positionAnchoredEmojiPanel:42, startEmojiAnchorTracker:98` (+1) | sh:dom |
| `ui/kit/emoji-preview.js` (296L) | 全局跨视图表情包悬浮 … | `bindGlobalEmojiPreview:86` | sh:dom |
| `ui/kit/gestures.js` (319L) | 终端统一触控/鼠标手势… | `DEFAULT_NO_SWIPE_SELECTOR:69, attachPointerTranslateDrag:18` (+3) | sh:dom |
| `ui/kit/github-image-retry.js` (97L) | 终端 GitHub 图… | `bindGithubImageRetry:8` | sh:github-assets |
| `ui/kit/list-widgets.js` (172L) | 子应用公共列表与筛选控… | `bindCharPickerSearch:137, bindScrollLoadMore:69` (+8) | sh:dom |
| `ui/kit/media.js` (372L) | 终端公共媒体与视图辅助… | `bindGlobalInlineEmojiRetry:360, createImmersiveScrollController:134` (+4) | sh:dom |
| `ui/kit/overlay-stack.js` (276L) | 终端统一 LIFO 浮… | `OVERLAY_LAYER_TOKENS:24, bindOverlayStackEscape:274` (+10) | sh:dom |
| `ui/kit/overlay.js` (221L) | 终端浮层兼容门面：顶栏… | `CLOSE_X_SVG:11, bindGlobalOverlayHandlers:126` (+13) | sh:panel-keyboard |
| `ui/kit/settings-form.js` (315L) | 声明式设置表单绑定器（… | `bindRefreshCountSlider:274, buildRefreshCountSliderHtml:231` (+4) | sh:dom |
| `ui/kit/toast.js` (123L) | 终端面板内统一轻提示胶… | `createToastController:14, hideToast:121` (+2) | sh:dom |
| `ui/kit/view-routes.js` (161L) | 终端声明式视图路由注册… | `ALL_CTX_HDR_BTNS_SEL:27, OVERLAY_VIEW_MAP:10` (+2) | — |
| `ui/shell-drag-ball.js` (300L) | 终端可拖拽悬浮球、未读… | `fxApplyPanelPosition:143, fxApplyTerminalIcon:46` (+5) | sh:dom(+1) |
| `ui/shell-layout.js` (347L) | 终端主面板外壳控制：明… | `applyUnifiedTheme:80, bindShellDragAndBall:317` (+19) | — |
| `ui/shell-statusbar.js` (188L) | 终端顶部状态栏（当前游… | `cleanupStatusBarListeners:76, fxEditGlobalCurrentTime:140` (+3) | sh:dom |
| `ui/shell/lazy-mount.js` (237L) | 终端首屏静态 DOM … | `createLazyMountController:60` | sh:dom |
| `ui/shell/panel-geometry.js` (62L) | 终端窗口的可用空间、默… | `desktopPanelLimit:20, fxBallViewport:8` (+4) | — |
| `ui/shell/phone-screen.js` (117L) | 手机端外层始终盖住酒馆… | `bindPhoneExit:41, fitPhonePanel:82` (+1) | — |
| `ui/shell/shell-header.js` (241L) | 终端顶部栏（.fx-h… | `bindShellHeader:226, invokeHeaderBackOverride:204` (+5) | sh:dom |
| `ui/shell/shell-router.js` (301L) | 终端声明式视图路由器：… | `clearThinkPolling:18, closeAllViews:254` (+11) | — |
| `ui/styles-bundle.js` (168L) | 终端核心样式注入与子应… | `ensureSubAppStyle:97, injectCgCardStyles:78` (+3) | — |
| `ui/tab-swipe.js` (309L) | 终端统一左右切页与右滑… | `bindRootTabSwipe:114, bindSwipeBackViews:198` | sh:dom |
| `ui/templates/index.js` (130L) | 终端 HTML 模板按… | `getDiscoverPlaceholderHtml:97, getFeaturesPlaceholderHtml:118` (+3) | — |
## HTML 模板 (2)
- **`ui/templates/modals.html` (149L)**：#id 共 41 个（`#fx-grm*`×17, `#fx-group*`×6, `#fx-proactive*`×6, `#fx-sig*`×5, `#fx-summary*`×2, `#fx-cancel*`×1）；区块 `#fx-group-modal:1-28`, `#fx-cancel-group:3-5`, `#fx-sig-modal:30-49`, `#fx-sig-cancel:32-34`, `#fx-summary-modal:51-71`, `#fx-close-summary:53-55`, `#fx-proactive-wl-modal:73-85`, `#fx-proactive-bl-modal:87-99`
- **`ui/templates/panel.html` (367L)**：#id 共 124 个（`#fx-me*`×20, `#fx-addchar*`×11, `#fx-plus*`×8, `#fx-view*`×7, `#fx-header*`×6, `#fx-batch*`×5）；区块 `#fx-backdrop:1-366`, `#fx-main-panel:2-362`, `#fx-unauth-mask:3-12`, `#fx-img-progress:14-18`, `#fx-global-status:95-95`, `#fx-view-list:97-108`, `#fx-view-chat:110-164`, `#fx-view-add-char:166-205`
## uiHooks 注册→调用清单 (73)
- **`index.js`**：applyLiveAvatarSrc:102→core/image-cache:357(+1)；buildContactList:99→core/contact-unlock:237(+27)；dismissBallNotify:122→无；dismissRedPacketToast:122→core/redpacket-claim-task:27(+4)；ensureModalsMounted:124→ui/group-modals-ui:94(+1)；ensureRouteMounted:123→ui/api-summary-modals-ui:48(+4)；handleForumBack:104→ui/forum-tab-ui:99(+1)；handleMainlineBountyDones:109→core/mainline-coordinator:263(+1)；handleOracleBack:104→ui/kit/view-routes:95；isPanelVisible:122→core/forum-engine:39(+14)；markTabsDirty:123→core/mainline-coordinator:44(+4)；onTerminalPanelOpen:125→ui/shell-layout:265；openBountySettingsView:118→ui/bounty-tab-ui:344(+2)；openBountySubView:107→core/mainline-sms-cards:244(+1)；openCGGallery:121→core/cg-floor-cards:291；openChat:99→ui/bounty-tab-ui:157(+3)；openForumSettingsView:117→ui/me-tab-ui:277(+1)；openForumSubView:106→ui/ball-notify-bubble:197(+1)；openMomentsSettingsView:116→ui/me-tab-ui:276(+1)；openMomentsSubView:105→ui/ball-notify-bubble:195(+1)；openOracleSettingsView:119→ui/oracle-tab-ui:328(+2)；openRadioSubView:108→ui/ball-notify-bubble:201；openTerminalPanel:120→ui/ball-notify-bubble:203；openTerminalToChat:120→core/mainline-coordinator:313(+5)；refreshOracleDiscoverDot:104→core/oracle-engine:288(+1)；refreshWalletBalanceUI:110→core/economy-wallet:27(+2)；renderBountyView:103→core/bounty-engine:40(+7)；renderCgTab:102→core/cg-cache:235(+3)；renderChatMessages:99→core/availability-store:162(+42)；renderCheckpointsMonitor:120→core/mainline-coordinator:87(+4)；renderContactList:99→ui/char-tags-modal:278(+4)；renderDiscoverTab:102→core/forum-engine:256(+5)；renderEmojiPanel:101→core/emoji-system:251；renderForumView:103→core/forum-engine:45(+6)；renderMeTab:102→ui/kit/view-routes:100(+1)；renderMomentsView:103→core/moments-engine:79(+7)；renderOracleView:103→core/oracle-engine:246(+7)；renderWalletView:104→ui/shell-layout:241；restoreDraftFromMessages:101→core/send-delete:412；setPendingAttachment:101→无；showBallNotify:122→core/bounty-engine:129(+12)；showCgViewer:121→core/cg-floor-cards:187(+1)；showRedPacketToast:122→core/redpacket-engine:174；syncTypingBubbleUI:100→core/chat-reply-runner:128(+4)；triggerPokeShake:100→core/poke-runner:95(+1)；updateChatRelBarUI:99→core/chat-reply-runner:195(+6)；updateCurrentTimeBarUI:98→core/economy-wallet:28(+2)；updateDiscoverBadge:104→core/bounty-engine:41(+11)；updateFloatingBallBadge:98→core/mainline-sync-store:75(+3)；updateGlobalBannerUI:98→core/availability-store:275(+30)；updateSendButtonIcon:100→core/send-delete:272(+7)
- **`core/radio-wiring.js`**：closeRadioIfOpen:151→ui/kit/view-routes:111(+5)；closeRadioSettingsOverlay:148→ui/kit/view-routes:110(+1)；handleRadioBack:150→ui/kit/view-routes:113；openRadioSettingsView:147→ui/me-tab-ui:279(+2)；openRadioView:149→index:108(+2)；syncDiscoverRadioPill:157→ui/moments-tab-ui:45(+4)；syncRadioClock:156→无；syncRadioTheme:155→ui/shell-layout:91
- **`ui/settings-modals-ui.js`**：confirmDialog:75→core/contact-ops:116(+5)；getChatScrollTop:88→core/send-delete:231(+1)；hasImgProgressUI:104→core/image-cache:361；isEmojiPanelVisible:103→core/emoji-system:250；promptDialog:76→无；removeChatRowsFromDom:90→core/proactive-reroll:167(+2)；setBatchBarVisible:81→core/send-delete:101(+1)；setChatScrollTop:89→core/send-delete:271(+1)；setEmojiRefreshSpinning:102→core/emoji-system:202(+1)；setImgProgressState:105→core/image-cache:363(+2)；updateBatchBarUI:77→core/send-delete:91
- **`ui/radio-host.js`**：getRadioHeaderActions:193→ui/kit/view-routes:106；getRadioHeaderTitle:192→ui/kit/view-routes:105；setRadioPanelVisible:191→ui/shell-layout:282(+1)
<!-- AUTO-GEN:END -->
