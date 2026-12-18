# terminal / moments — 好友动态

> 朋友圈动态生成、媒体附件、评论互动与设置页（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (14)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/moments-engine.js` (357L) | 好友动态 AI 生成引擎（2:2:3 透明选人、入选角色批量 [Pro… | `cancelQueuedMomentPostTasks:160, checkAutoMomentsTrigger:339, hasPendingMomentsTask:154, loadBatchProEntries:55, processMomentsTask:193, registerMomentsTaskHandler:171, requestMomentReactions:320, requestMomentsFeed:288` | — |
| `core/moments-helpers.js` (397L) | 好友动态纯辅助函数：配置校验、存档规范化与撞 ID 自愈、2:2:3 … | `DEFAULT_MOMENTS_CONFIG:58, MAX_MOMENT_MENTION_PRIORITY:21, MOMENTS_DEEPSEEK_TEMPLATE:55, MOMENTS_PLAYER_TOKEN:20, buildAiMomentsPostEntries:179, buildMomentNotification:225, emptyMomentsStore:100, extractMomentCommentMentions:25` (+7) | — |
| `core/moments-media.js` (139L) | 好友动态本机图片与封面图 IndexedDB 存储、Canvas 压缩… | `clearMomentsCover:136, compressLocalImageFile:45, deleteMomentMedia:108, loadMomentMediaUrl:92, loadMomentsCoverUrl:132, readFileAsDataUrl:21, revokeAllMomentBlobs:122, revokeMomentBlobUrl:118` (+2) | — |
| `core/moments-planner.js` (394L) | 好友动态可见好友池、2:2:3 透明选人机制、相对时间格式化、Tick… | `buildMomentsMainlineDigest:354, buildMomentsPlan:317, buildParticipantRelationSummary:206, filterMomentPostAuthors:198, formatRelativeMomentTime:133, getMainlineSyncedPostIds:313, getMainlineSyncedPosts:295, getMomentsWorldContext:232` (+5) | — |
| `core/moments-store.js` (372L) | 好友动态存档读写、唯一 ID 生成与存量撞 ID 自愈、新互动通知与配… | `DEFAULT_MOMENTS_CONFIG:30, MOMENTS_PLAYER_TOKEN:30, addPlayerMomentComment:213, addPlayerMomentPost:176, applyAiMomentsPosts:279, applyAiMomentsReactions:308, clearAllMoments:363, deleteMomentComment:271` (+14) | — |
| `data/moments-prompts.js` (351L) | 好友动态提示词构造（含有限视角规则、可配动态条数、关系摘要与照片描述）… | `MOMENTS_COT_PROMPT:54, MOMENTS_FORMAT_LOCK:24, MOMENTS_RULE_PROMPT:30, buildMomentsUserInput:103, parseMomentsAiResponse:271` | — |
| `ui/moments-compose-acl-ui.js` (225L) | 好友动态发布可见范围（公开 / 部分可见 / 不给谁看）与「提醒谁看」… | `ensureComposeAclResetRegistered:29, openComposeAclModal:91, openComposeRemindModal:168, resetComposeAclState:23, resolveComposeAudienceAndReminds:33, setComposeAclState:161, syncComposeAclUI:46` | shared:utils/dom |
| `ui/moments-compose-ui.js` (382L) | 好友动态发帖抽屉、封面/地区 Bottom Sheet、搜索与发帖提交… | `applyMomentsSearchFilter:181, bindMomentsComposeAndOverlays:237, clearPendingPhoto:87, clearPendingScene:101, getMomentsHasCustomCover:41, openComposePlaceSheet:134, openCoverActionSheet:109, openMomentsDigestModal:42` (+6) | shared:utils/dom |
| `ui/moments-mention-ui.js` (311L) | 好友动态评论框 @ 提及候选浮层、仅限已解锁联系人筛选、按钮/键入双触… | `bindMomentsMentionOverlay:271, bindMomentsReplyInput:251, closeMomentsMentionPopup:77, getMomentsMentionCandidates:46, getMomentsReplyMentionNames:58, handleMomentsMentionKeydown:221, insertMomentsMentionToken:156, isMomentsMentionPopupOpen:73` (+1) | shared:utils/dom |
| `ui/moments-render.js` (392L) | 好友动态流与局部增量 HTML 渲染（复用 list-widgets、… | `buildDigestModalContent:352, buildInteractBoxHtml:172, buildMainlineSyncChipHtml:265, buildMomentsSliceHtml:317, buildMomentsStreamHtml:339, buildNotifModalHtml:377, buildPlayerPhotoHtml:93, buildReplyDrawerInnerHtml:196` (+5) | shared:utils/dom |
| `ui/moments-settings-ui.js` (164L) | 好友动态二级设置页（基于 settings-form 与 dialog… | `bindMomentsSettingsEvents:101, fillMomentsSettingsUI:84, openMomentsSettingsView:94` | shared:utils/dom |
| `ui/moments-tab-helpers.js` (285L) | 好友动态模板挂载、地区抽屉 HTML、摘要/互动弹窗与动态流点击事件分发 | `buildComposePlaceSheetHtml:98, buildRefreshRegionSheetHtml:89, computeMomentsBaseSig:44, handleMomentsStreamClick:150, mountMomentsTemplate:53, openMomentsDigestDialog:111, openMomentsNotifDialog:121, refreshSyncChipsInPlace:28` | shared:utils/dom |
| `ui/moments-tab-ui.js` (372L) | 「发现」入口挂载与「好友动态」沉浸式视图主控制器（UI Kit 浮层/… | `mountAndBindMomentsUI:290, openMomentsDigestModal:31, openMomentsSubView:229, renderDiscoverTab:32, renderMomentsView:116, updateDiscoverBadge:31` | shared:utils/dom |
| `ui/pc-moments-desktop.js` (178L) | PC 宽屏（>= 720px）好友动态左侧资料与筛选栏控制器（零重复表… | `applyMomentsPcFilter:79, buildMomentsRecentAuthors:33, getMomentsPcFilterState:29, hasMomentsPcFilter:30, isMomentsPcDesktopActive:22, matchesMomentsPcFilter:51, mountMomentsPcSidebar:146, resetMomentsPcFilter:31` (+2) | shared:utils/dom |
## HTML 模板 (1)
- **`ui/templates/moments-view.html` (338L)**：#id 共 95 个（`#fx-mom*`×74, `#fx-moments*`×5, `#fx-tpl*`×4, `#fx-discover*`×3, `#fx-view*`×2, `#val-momposts*`×1）；区块 `#fx-tpl-discover-menu:2-25`, `#fx-tpl-moments-hdr-btns:27-41`, `#fx-moments-search-btn:28-33`, `#fx-moments-plus-btn:34-40`, `#fx-tpl-moments-popover:43-67`, `#fx-moments-popover:44-66`, `#fx-mom-pop-sort:45-49`, `#fx-mom-pop-digest:50-53`
<!-- AUTO-GEN:END -->
