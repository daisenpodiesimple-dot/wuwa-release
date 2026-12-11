# terminal / shell-kit-infra — 外壳、UI Kit 与底层服务

> 入口装配、Services、AI/任务队列、UI Kit、Shell 路由与 uiHooks 映射（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (45)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/ai-generate.js` (332L) | 飞讯四模式思维链识别、世界书 [P… | `buildCustomApiOption:187, buildFeixunChatConfig:206` (+18) | — |
| `core/feed-time-pager.js` (134L) | 动态与论坛共享的 0~48h 时间… | `FEED_PAGE_SIZE:11, MAX_FEED_MINUTES_AGO:12` (+16) | — |
| `core/host-env.js` (201L) | 终端宿主环境安全封装（窗口/文档/… | `apiCreateChatMessages:171, apiDeleteChatMessages:177` (+19) | sh:host |
| `core/image-cache.js` (422L) | 飞讯头像与表情包 IndexedD… | `FX_IMG_DB_NAME:18, FX_IMG_STORE:19` (+22) | sh:image-validation |
| `core/prompt-shield.js` (356L) | 终端浪潮防路由混淆（仅保留「我即浪… | `buildShieldCommentBlock:97, clearInFlightMarkers:49` (+7) | — |
| `core/services/ai-client.js` (355L) | 终端统一 AI 请求管线（防路由护… | `AI_SOFT_FAIL_PATTERNS:15, extractJsonArray:127` (+6) | — |
| `core/services/http-cache.js` (368L) | 终端统一 HTTP 请求（超时/取… | `DEFAULT_FETCH_TIMEOUT_MS:9, buildJsDelivrMirrors:64` (+5) | sh:github-assets |
| `core/services/idb-kit.js` (231L) | 终端统一 IndexedDB 连接… | `TERMINAL_IDB_STORES:9, closeAllIdbStores:226` (+1) | — |
| `core/services/mvu-bridge.js` (230L) | 终端统一 MVU 变量读写通道（域… | `emitMvuUpdated:24, getStoryWeight:72` (+2) | sh:mvu-keys |
| `core/services/store-kit.js` (357L) | 分域细粒度异步互斥锁、Chat/G… | `STORE_LOCK_DOMAINS:17, createChatVarRepo:216` (+9) | sh:registry(+1)·gk:WUWA_V2_RUNTIME |
| `core/services/task-runner.js` (219L) | 声明式后台任务处理器注册表、在途/… | `clearTaskRuntimeState:193, ensureTaskRuntimeState:10` (+16) | — |
| `core/services/text-id-kit.js` (131L) | 终端通用基础纯函数：FNV-1a … | `buildEmojiPromptLine:121, clampInt:42` (+5) | sh:dom |
| `core/services/time-kit.js` (206L) | 索拉里斯历法统一解析、分钟偏移、简… | `SOLARIS_MONTH_DAYS:7, SOLARIS_TIME_REGEX:6` (+9) | — |
| `core/services/worldbook-ejs.js` (340L) | 终端统一世界书读取、短时 TTL … | `getBoundWorldbookNames:104, invalidateWorldbookCache:56` (+5) | — |
| `core/state.js` (185L) | 终端全局运行时状态中心、串行写盘互… | `FeixunShared:50, isWatchingChat:175` (+6) | sh:registry(+1)·gk:WUWA_V2_RUNTIME |
| `core/task-queue.js` (208L) | 飞讯后台生成任务队列调度器（通过 … | `cancelGroupQueueTasks:22, enqueueTask:33` (+6) | — |
| `core/task-runners.js` (140L) | 飞讯任务处理器兼容门面与第 3 轮… | `FX_MEDIA_RULE_TEXT:26, enqueueTask:26` (+8) | — |
| `core/worldbook-sync.js` (354L) | 终端世界书统一同步引擎：飞讯聊天记… | `checkAndCleanDirtyWorldbook:303, dispatchFeixunSync:337` (+9) | — |
| `data/ai-prompts-data.js` (306L) `[DATA]` | 飞讯业务问题、输出格式、DeepS… | `FEIXUN_COT_BODY:30, FEIXUN_COT_REL_STEP:20` (+10) | — |
| `data/konata-prompts-data.js` (26L) | 泉此方最小身份、B1 与模式尾部；… | `KONATA_ACCEPT_PROMPT:5, KONATA_B1_ASSISTANT_PROMPT:9` (+10) | — |
| `index.js` (370L) | 「终端」（飞讯 v3.3.0 + … | `registerHostEvent:130, waitMvuReadyOptional:143` (+2) | sh:host(+3)·ev:MVU_UPDATED |
| `ui/ball-notify-bubble.js` (274L) | 终端悬浮球侧边气泡通知（默认出左、… | `dismissBallNotify:101, dismissRedPacketToast:271` (+4) | sh:dom |
| `ui/drag-tabs-helper.js` (57L) | 终端通用交互辅助：横向拖拽滚动委托… | `applyMemberSearchFilter:16, bindHorizontalDragScroll:8` (+4) | — |
| `ui/kit/avatar-media.js` (205L) | 终端公共头像渲染与兜底降级、顶栏跑… | `DEFAULT_AVATAR_PALETTE:9, bindAvatarFallback:76` (+7) | sh:github-assets(+1) |
| `ui/kit/dialog.js` (272L) | 终端统一主题浮层原语：Confir… | `CLOSE_X_SVG:10, closeModal:98` (+6) | sh:dom·act:cancel:177(+8) |
| `ui/kit/emoji-anchor.js` (206L) | 表情面板自适应锚点定位与手机端实时… | `positionAnchoredEmojiPanel:42, startEmojiAnchorTracker:98` (+1) | sh:dom |
| `ui/kit/emoji-preview.js` (296L) | 全局跨视图表情包悬浮 / 手机端 … | `bindGlobalEmojiPreview:86` | sh:dom |
| `ui/kit/gestures.js` (257L) | 终端统一触控/鼠标手势原语：水平切… | `DEFAULT_NO_SWIPE_SELECTOR:9, bindHorizontalDragScroll:179` (+2) | sh:dom |
| `ui/kit/github-image-retry.js` (97L) | 终端 GitHub 图片超时换源与… | `bindGithubImageRetry:8` | sh:github-assets |
| `ui/kit/list-widgets.js` (172L) | 子应用公共列表与筛选控件：Chip… | `bindCharPickerSearch:137, bindScrollLoadMore:69` (+8) | sh:dom |
| `ui/kit/media.js` (372L) | 终端公共媒体与视图辅助：1:1 头… | `bindGlobalInlineEmojiRetry:360, createImmersiveScrollController:134` (+4) | sh:dom |
| `ui/kit/overlay-stack.js` (262L) | 终端统一 LIFO 浮层栈管理（Z… | `OVERLAY_LAYER_TOKENS:10, bindOverlayStackEscape:260` (+8) | sh:dom |
| `ui/kit/overlay.js` (219L) | 终端浮层兼容门面：顶栏 Popov… | `CLOSE_X_SVG:11, bindGlobalOverlayHandlers:126` (+13) | sh:panel-keyboard |
| `ui/kit/settings-form.js` (315L) | 声明式设置表单绑定器（开关 / 下… | `bindRefreshCountSlider:274, buildRefreshCountSliderHtml:231` (+4) | sh:dom |
| `ui/kit/toast.js` (123L) | 终端面板内统一轻提示胶囊（基于 `… | `createToastController:14, hideToast:121` (+2) | sh:dom |
| `ui/kit/view-routes.js` (161L) | 终端声明式视图路由注册表与顶栏按钮… | `ALL_CTX_HDR_BTNS_SEL:27, OVERLAY_VIEW_MAP:10` (+2) | — |
| `ui/shell-drag-ball.js` (380L) | 终端可拖拽悬浮球、未读红点徽章同步… | `fxApplyPanelPosition:191, fxApplyTerminalIcon:50` (+6) | sh:dom |
| `ui/shell-layout.js` (342L) | 终端主面板外壳控制：明暗双主题联动… | `applyUnifiedTheme:82, bindShellDragAndBall:322` (+20) | — |
| `ui/shell-statusbar.js` (188L) | 终端顶部状态栏（当前游戏时间显示/… | `cleanupStatusBarListeners:76, fxEditGlobalCurrentTime:140` (+3) | sh:dom |
| `ui/shell/lazy-mount.js` (237L) | 终端首屏静态 DOM 按需懒挂载控… | `createLazyMountController:60` | sh:dom |
| `ui/shell/shell-header.js` (242L) | 终端顶部栏（.fx-header）… | `bindShellHeader:227, invokeHeaderBackOverride:205` (+5) | sh:dom |
| `ui/shell/shell-router.js` (301L) | 终端声明式视图路由器：统一导航栈、… | `clearThinkPolling:18, closeAllViews:254` (+11) | — |
| `ui/styles-bundle.js` (166L) | 终端核心样式注入与子应用按需样式加… | `ensureSubAppStyle:95, injectCgCardStyles:76` (+3) | — |
| `ui/tab-swipe.js` (309L) | 终端统一左右切页与右滑返回手势绑定… | `bindRootTabSwipe:114, bindSwipeBackViews:198` | sh:dom |
| `ui/templates/index.js` (128L) | 终端 HTML 模板按需切片索引（… | `getDiscoverPlaceholderHtml:95, getFeaturesPlaceholderHtml:116` (+3) | — |
## HTML 模板 (2)
- **`ui/templates/modals.html` (149L)**：#id 共 41 个（`#fx-grm*`×17, `#fx-group*`×6, `#fx-proactive*`×6, `#fx-sig*`×5, `#fx-summary*`×2, `#fx-cancel*`×1）；区块 `#fx-group-modal:1-28`, `#fx-cancel-group:3-5`, `#fx-sig-modal:30-49`, `#fx-sig-cancel:32-34`, `#fx-summary-modal:51-71`, `#fx-close-summary:53-55`, `#fx-proactive-wl-modal:73-85`, `#fx-proactive-bl-modal:87-99`
- **`ui/templates/panel.html` (364L)**：#id 共 124 个（`#fx-me*`×20, `#fx-addchar*`×11, `#fx-plus*`×8, `#fx-view*`×7, `#fx-header*`×6, `#fx-batch*`×5）；区块 `#fx-backdrop:1-1`, `#fx-main-panel:2-362`, `#fx-unauth-mask:3-12`, `#fx-unauth-close-btn:11-11`, `#fx-img-progress:14-18`, `#fx-img-progress-label:15-15`, `#fx-img-progress-count:17-17`, `#fx-global-status:95-95`
## uiHooks 注册→调用清单 (73)
- **`index.js`**：applyLiveAvatarSrc:100→core/image-cache:357(+1)；buildContactList:97→core/contact-unlock:238(+27)；dismissBallNotify:120→无；dismissRedPacketToast:120→core/redpacket-claim-task:27(+4)；ensureModalsMounted:122→ui/group-modals-ui:94(+1)；ensureRouteMounted:121→ui/api-summary-modals-ui:46(+4)；handleForumBack:102→ui/forum-tab-ui:96(+1)；handleMainlineBountyDones:107→core/mainline-coordinator:249(+1)；handleOracleBack:102→ui/kit/view-routes:95；isPanelVisible:120→core/forum-engine:39(+14)；markTabsDirty:121→core/mainline-coordinator:42(+4)；onTerminalPanelOpen:123→ui/shell-layout:268；openBountySettingsView:116→ui/bounty-tab-ui:344(+2)；openBountySubView:105→core/mainline-sms-cards:243(+1)；openCGGallery:119→core/cg-floor-cards:291；openChat:97→ui/bounty-tab-ui:157(+3)；openForumSettingsView:115→ui/me-tab-ui:277(+1)；openForumSubView:104→ui/ball-notify-bubble:197；openMomentsSettingsView:114→ui/me-tab-ui:276(+1)；openMomentsSubView:103→ui/ball-notify-bubble:195；openOracleSettingsView:117→ui/oracle-tab-ui:328(+2)；openRadioSubView:106→ui/ball-notify-bubble:201；openTerminalPanel:118→ui/ball-notify-bubble:203；openTerminalToChat:118→core/mainline-coordinator:292(+4)；refreshOracleDiscoverDot:102→core/oracle-engine:275(+1)；refreshWalletBalanceUI:108→core/economy-wallet:27(+2)；renderBountyView:101→core/bounty-engine:40(+7)；renderCgTab:100→core/cg-cache:235(+3)；renderChatMessages:97→core/availability-store:162(+42)；renderCheckpointsMonitor:118→core/mainline-coordinator:85(+4)；renderContactList:97→ui/char-tags-modal:278(+4)；renderDiscoverTab:100→core/forum-engine:256(+5)；renderEmojiPanel:99→core/emoji-system:251；renderForumView:101→core/forum-engine:45(+6)；renderMeTab:100→ui/kit/view-routes:100(+1)；renderMomentsView:101→core/moments-engine:79(+6)；renderOracleView:101→core/oracle-engine:233(+6)；renderWalletView:102→ui/shell-layout:243；restoreDraftFromMessages:99→core/send-delete:379；setPendingAttachment:99→无；showBallNotify:120→core/bounty-engine:129(+12)；showCgViewer:119→core/cg-floor-cards:187(+1)；showRedPacketToast:120→core/redpacket-engine:172；syncTypingBubbleUI:98→core/chat-reply-runner:128(+4)；triggerPokeShake:98→core/poke-runner:94(+1)；updateChatRelBarUI:97→core/chat-reply-runner:193(+6)；updateCurrentTimeBarUI:96→core/economy-wallet:28(+2)；updateDiscoverBadge:102→core/bounty-engine:41(+11)；updateFloatingBallBadge:96→core/mainline-sync-store:72(+3)；updateGlobalBannerUI:96→core/availability-store:275(+28)；updateSendButtonIcon:98→core/send-delete:239(+3)
- **`core/radio-wiring.js`**：closeRadioIfOpen:151→ui/kit/view-routes:111(+5)；closeRadioSettingsOverlay:148→ui/kit/view-routes:110(+1)；handleRadioBack:150→ui/kit/view-routes:113；openRadioSettingsView:147→ui/me-tab-ui:279(+2)；openRadioView:149→index:106(+2)；syncDiscoverRadioPill:157→ui/moments-tab-ui:40(+4)；syncRadioClock:156→无；syncRadioTheme:155→ui/shell-layout:93
- **`ui/settings-modals-ui.js`**：confirmDialog:74→core/contact-ops:107(+5)；getChatScrollTop:86→core/send-delete:198(+1)；hasImgProgressUI:102→core/image-cache:361；isEmojiPanelVisible:101→core/emoji-system:250；promptDialog:75→无；removeChatRowsFromDom:88→core/proactive-reroll:167(+2)；setBatchBarVisible:80→core/send-delete:68(+1)；setChatScrollTop:87→core/send-delete:238(+1)；setEmojiRefreshSpinning:100→core/emoji-system:202(+1)；setImgProgressState:103→core/image-cache:363(+2)；updateBatchBarUI:76→core/send-delete:58
- **`ui/radio-host.js`**：getRadioHeaderActions:193→ui/kit/view-routes:106；getRadioHeaderTitle:192→ui/kit/view-routes:105；setRadioPanelVisible:191→ui/shell-layout:287(+1)
<!-- AUTO-GEN:END -->
