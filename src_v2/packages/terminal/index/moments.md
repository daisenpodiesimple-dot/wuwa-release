# terminal / moments — 好友动态

> 朋友圈动态生成、媒体附件、评论互动与设置页（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (12)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/moments-engine.js` (354L) | 好友动态 AI 生成引擎（2:2:3 透明选人、入选角色批量 [Pro… | `cancelQueuedMomentPostTasks:157, checkAutoMomentsTrigger:336, hasPendingMomentsTask:151, loadBatchProEntries:54, processMomentsTask:190, registerMomentsTaskHandler:168, requestMomentReactions:317, requestMomentsFeed:285` | — |
| `core/moments-helpers.js` (389L) | 好友动态纯辅助函数：配置校验、存档规范化与撞 ID 自愈、2:2:3 … | `DEFAULT_MOMENTS_CONFIG:58, MAX_MOMENT_MENTION_PRIORITY:21, MOMENTS_DEEPSEEK_TEMPLATE:55, MOMENTS_PLAYER_TOKEN:20, buildAiMomentsPostEntries:171, buildMomentNotification:217, emptyMomentsStore:100, extractMomentCommentMentions:25` (+7) | — |
| `core/moments-media.js` (139L) | 好友动态本机图片与封面图 IndexedDB 存储、Canvas 压缩… | `clearMomentsCover:136, compressLocalImageFile:45, deleteMomentMedia:108, loadMomentMediaUrl:92, loadMomentsCoverUrl:132, revokeAllMomentBlobs:122, revokeMomentBlobUrl:118, saveMomentMediaBlob:87` (+1) | — |
| `core/moments-planner.js` (350L) | 好友动态可见好友池、2:2:3 透明选人机制、相对时间格式化、Tick… | `buildMomentsMainlineDigest:314, buildMomentsPlan:268, buildParticipantRelationSummary:200, filterMomentPostAuthors:192, formatRelativeMomentTime:127, getMainlineSyncedPostIds:264, getMainlineSyncedPosts:251, getMomentsWorldContext:226` (+3) | — |
| `core/moments-store.js` (361L) | 好友动态存档读写、唯一 ID 生成与存量撞 ID 自愈、新互动通知与配… | `DEFAULT_MOMENTS_CONFIG:30, MOMENTS_PLAYER_TOKEN:30, addPlayerMomentComment:202, addPlayerMomentPost:176, applyAiMomentsPosts:268, applyAiMomentsReactions:297, clearAllMoments:352, deleteMomentComment:260` (+14) | — |
| `data/moments-prompts.js` (308L) | 好友动态提示词构造（含有限视角规则、可配动态条数、关系摘要与照片描述）… | `MOMENTS_COT_PROMPT:50, MOMENTS_FORMAT_LOCK:20, MOMENTS_RULE_PROMPT:26, buildMomentsUserInput:98, parseMomentsAiResponse:228` | — |
| `ui/moments-compose-ui.js` (355L) | 好友动态发帖抽屉、封面/地区 Bottom Sheet、搜索与发帖提交… | `applyMomentsSearchFilter:176, bindMomentsComposeAndOverlays:222, clearPendingPhoto:82, clearPendingScene:96, getMomentsHasCustomCover:36, openComposePlaceSheet:129, openCoverActionSheet:104, openMomentsDigestModal:37` (+6) | shared:utils/dom |
| `ui/moments-mention-ui.js` (278L) | 好友动态评论框 @ 提及候选浮层、仅限已解锁联系人筛选、按钮/键入双触… | `bindMomentsMentionOverlay:239, bindMomentsReplyInput:221, closeMomentsMentionPopup:60, getMomentsMentionCandidates:29, getMomentsReplyMentionNames:41, handleMomentsMentionKeydown:191, insertMomentsMentionToken:127, isMomentsMentionPopupOpen:56` (+1) | shared:utils/dom |
| `ui/moments-render.js` (375L) | 好友动态流与局部增量 HTML 渲染（复用 list-widgets、… | `buildDigestModalContent:340, buildInteractBoxHtml:171, buildMainlineSyncChipHtml:260, buildMomentsSliceHtml:305, buildMomentsStreamHtml:327, buildNotifModalHtml:360, buildPlayerPhotoHtml:92, buildReplyDrawerInnerHtml:192` (+5) | shared:utils/dom |
| `ui/moments-settings-ui.js` (163L) | 好友动态二级设置页（基于 settings-form 与 dialog… | `bindMomentsSettingsEvents:101, fillMomentsSettingsUI:84, openMomentsSettingsView:94` | shared:utils/dom |
| `ui/moments-tab-helpers.js` (275L) | 好友动态模板挂载、地区抽屉 HTML、摘要/互动弹窗与动态流点击事件分发 | `buildComposePlaceSheetHtml:97, buildRefreshRegionSheetHtml:88, computeMomentsBaseSig:43, handleMomentsStreamClick:149, mountMomentsTemplate:52, openMomentsDigestDialog:110, openMomentsNotifDialog:120, refreshSyncChipsInPlace:27` | shared:utils/dom |
| `ui/moments-tab-ui.js` (385L) | 「发现」入口挂载与「好友动态」沉浸式视图主控制器（UI Kit 浮层/… | `mountAndBindMomentsUI:302, openMomentsDigestModal:40, openMomentsSubView:256, renderDiscoverTab:42, renderMomentsView:152, updateDiscoverBadge:40` | shared:utils/dom |
## HTML 模板 (1)
- **`ui/templates/moments-view.html` (330L)**：#id 共 92 个（`#fx-mom*`×71, `#fx-moments*`×5, `#fx-tpl*`×4, `#fx-discover*`×3, `#fx-view*`×2, `#val-momposts*`×1）；区块 `#fx-tpl-discover-menu:2-25`, `#fx-tpl-moments-hdr-btns:27-41`, `#fx-moments-search-btn:28-33`, `#fx-moments-plus-btn:34-40`, `#fx-tpl-moments-popover:43-67`, `#fx-moments-popover:44-66`, `#fx-mom-pop-sort:45-49`, `#fx-mom-pop-digest:50-53`
<!-- AUTO-GEN:END -->
