# terminal / moments — 好友动态

> 朋友圈动态生成、媒体附件、评论互动与设置页（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (11)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/moments-engine.js` (353L) | 好友动态 AI 生成引擎（2:2:3 透明选人、入选角色批量 [Pro… | `cancelQueuedMomentPostTasks:157, checkAutoMomentsTrigger:335, hasPendingMomentsTask:151, loadBatchProEntries:54, processMomentsTask:190, registerMomentsTaskHandler:168, requestMomentReactions:316, requestMomentsFeed:284` | — |
| `core/moments-helpers.js` (349L) | 好友动态纯辅助函数：配置校验、存档规范化与撞 ID 自愈、2:2:3 … | `DEFAULT_MOMENTS_CONFIG:25, MOMENTS_DEEPSEEK_TEMPLATE:22, MOMENTS_PLAYER_TOKEN:20, buildAiMomentsPostEntries:138, buildMomentNotification:184, emptyMomentsStore:67, healMomentsStoreIds:81, normalizeMomentsConfig:45` (+5) | — |
| `core/moments-media.js` (139L) | 好友动态本机图片与封面图 IndexedDB 存储、Canvas 压缩… | `clearMomentsCover:136, compressLocalImageFile:45, deleteMomentMedia:108, loadMomentMediaUrl:92, loadMomentsCoverUrl:132, revokeAllMomentBlobs:122, revokeMomentBlobUrl:118, saveMomentMediaBlob:87` (+1) | — |
| `core/moments-planner.js` (324L) | 好友动态可见好友池、2:2:3 透明选人机制、相对时间格式化、Tick… | `buildMomentsMainlineDigest:288, buildMomentsPlan:251, buildParticipantRelationSummary:183, filterMomentPostAuthors:175, formatRelativeMomentTime:110, getMainlineSyncedPostIds:247, getMainlineSyncedPosts:234, getMomentsWorldContext:209` (+3) | — |
| `core/moments-store.js` (361L) | 好友动态存档读写、唯一 ID 生成与存量撞 ID 自愈、新互动通知与配… | `DEFAULT_MOMENTS_CONFIG:30, MOMENTS_PLAYER_TOKEN:30, addPlayerMomentComment:202, addPlayerMomentPost:176, applyAiMomentsPosts:268, applyAiMomentsReactions:297, clearAllMoments:352, deleteMomentComment:260` (+14) | — |
| `data/moments-prompts.js` (292L) | 好友动态提示词构造（含有限视角规则、可配动态条数、关系摘要与照片描述）… | `MOMENTS_COT_PROMPT:49, MOMENTS_FORMAT_LOCK:19, MOMENTS_RULE_PROMPT:25, buildMomentsUserInput:97, parseMomentsAiResponse:212` | — |
| `ui/moments-compose-ui.js` (355L) | 好友动态发帖抽屉、封面/地区 Bottom Sheet、搜索与发帖提交… | `applyMomentsSearchFilter:176, bindMomentsComposeAndOverlays:222, clearPendingPhoto:82, clearPendingScene:96, getMomentsHasCustomCover:36, openComposePlaceSheet:129, openCoverActionSheet:104, openMomentsDigestModal:37` (+6) | shared:utils/dom |
| `ui/moments-render.js` (309L) | 好友动态流与局部增量 HTML 渲染（复用 list-widgets、… | `buildDigestModalContent:274, buildInteractBoxHtml:107, buildMainlineSyncChipHtml:194, buildMomentsSliceHtml:239, buildMomentsStreamHtml:261, buildNotifModalHtml:294, buildPlayerPhotoHtml:90, buildReplyDrawerInnerHtml:127` (+5) | shared:utils/dom |
| `ui/moments-settings-ui.js` (163L) | 好友动态二级设置页（基于 settings-form 与 dialog… | `bindMomentsSettingsEvents:101, fillMomentsSettingsUI:84, openMomentsSettingsView:94` | shared:utils/dom |
| `ui/moments-tab-helpers.js` (260L) | 好友动态模板挂载、地区抽屉 HTML、摘要/互动弹窗与动态流点击事件分发 | `buildComposePlaceSheetHtml:96, buildRefreshRegionSheetHtml:87, computeMomentsBaseSig:42, handleMomentsStreamClick:148, mountMomentsTemplate:51, openMomentsDigestDialog:109, openMomentsNotifDialog:119, refreshSyncChipsInPlace:26` | shared:utils/dom |
| `ui/moments-tab-ui.js` (376L) | 「发现」入口挂载与「好友动态」沉浸式视图主控制器（UI Kit 浮层/… | `mountAndBindMomentsUI:298, openMomentsDigestModal:36, openMomentsSubView:252, renderDiscoverTab:38, renderMomentsView:148, updateDiscoverBadge:36` | shared:utils/dom |
## HTML 模板 (1)
- **`ui/templates/moments-view.html` (329L)**：#id 共 91 个（`#fx-mom*`×70, `#fx-moments*`×5, `#fx-tpl*`×4, `#fx-discover*`×3, `#fx-view*`×2, `#val-momposts*`×1）；区块 `#fx-tpl-discover-menu:2-25`, `#fx-tpl-moments-hdr-btns:27-41`, `#fx-moments-search-btn:28-33`, `#fx-moments-plus-btn:34-40`, `#fx-tpl-moments-popover:43-67`, `#fx-moments-popover:44-66`, `#fx-mom-pop-sort:45-49`, `#fx-mom-pop-digest:50-53`
<!-- AUTO-GEN:END -->
