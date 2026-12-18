# terminal / forum — 索拉论坛

> 论坛帖子引擎、列表/详情/发帖/猜测弹窗与论坛设置（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (17)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/forum-engine.js` (375L) | 索拉论坛 AI 生成引擎（世界书论坛设定主动注入、地区随机关键词+角色… | `cancelQueuedForumPostTasks:174, checkAutoForumTrigger:357, hasPendingForumTask:168, processForumTask:208, registerForumTaskHandler:185, requestForumFeed:287, requestForumPostReplies:324` | — |
| `core/forum-helpers.js` (350L) | 索拉论坛纯辅助函数：配置校验、存档自愈、AI 帖文条目构造与世界书设定… | `DEFAULT_PERSONA:23, FORUM_DEEPSEEK_TEMPLATE:20, applyForumReplyLikesAndTiming:320, buildAiForumFeedEntries:163, buildForumGuguEmojiBlock:287, collectPostHiddenRoleKeys:306, emptyForumStore:37, emptyHotWords:29` (+4) | — |
| `core/forum-mutations.js` (349L) | 索拉论坛写入操作层：玩家发帖/回帖/点赞/删帖删评、AI 生成落盘与正… | `addPlayerForumPost:22, addPlayerForumReply:61, applyAiForumFeed:172, applyAiForumReplies:213, deleteForumPost:147, deleteForumReply:158, dismissForumSeed:327, enqueueForumSeeds:304` (+3) | — |
| `core/forum-planner.js` (321L) | 索拉论坛地区好友 ≥3 解锁门禁、随机参考角色与真实世界书关键词抽样、… | `buildForumMainlineDigest:287, buildForumPlan:190, charMatchesForumRegion:41, getForumUnlockStatus:51, getForumWorldContext:172, getMainlineSyncedForumPostIds:283, getMainlineSyncedForumPosts:264, getUnlockedContactSet:36` (+4) | — |
| `core/forum-store.js` (298L) | 索拉论坛配置管理、基础存档读写、ID 自愈、马甲持久化、未读统计与时间… | `DEFAULT_FORUM_CONFIG:33, clearAllForum:286, emptyForumStore:82, getForumAutoState:117, getForumConfig:100, getForumGameDayKey:203, getForumNotifications:255, getForumPersonaStored:231` (+14) | — |
| `data/forum-config.js` (208L) | 索拉论坛四区配置、地区好友解锁门槛、多属地预设、真实世界书关键词池与默… | `FORUM_CHANNELS:12, FORUM_CHANNEL_MAP:55, FORUM_IP_PRESETS:57, FORUM_KNOWN_ALIASES:180, FORUM_RANDOM_NICKS:79, FORUM_REFRESH_OPTIONS:98, FORUM_UNLOCK_MIN_FRIENDS:10, FORUM_WORLD_KEYWORD_POOLS:109` (+2) | — |
| `data/forum-parser.js` (248L) | 索拉论坛 AI 响应高容错纯 JSON 提取、防冒充校验、楼层/楼中楼… | `parseForumAiResponse:121` | — |
| `data/forum-prompts.js` (224L) | 索拉论坛提示词构造（多板块开放属地网感、0~1 角色乱入、评论点赞与 … | `FORUM_COT_PROMPT:64, FORUM_FORMAT_LOCK:21, FORUM_RULE_PROMPT:27, buildForumUserInput:128, parseForumAiResponse:14` | — |
| `ui/forum-compose-ui.js` (295L) | 索拉论坛底部发帖抽屉与刷新选择抽屉控制（基于 dialog / toa… | `bindForumComposeEvents:177, clearPendingForumPhoto:41, clearPendingForumScene:56, closeForumSheets:80, handleForumSheetAction:220, isForumSheetOpen:88, openComposeSheet:114, openForumEmojiPicker:29` (+3) | shared:utils/dom |
| `ui/forum-detail-ui.js` (330L) | 索拉论坛帖子详情侧滑层控制器（基于 dialog / toast，管理… | `closePostDetail:198, getDetailPostId:47, handleForumDetailAction:252, isForumPcSplitActive:83, openPostDetail:163, renderForumDetail:139, resetForumDetailState:49, resizeForumReplyInput:38` (+4) | — |
| `ui/forum-guess-ui.js` (186L) | 索拉论坛「乱入角色马甲竞猜」弹窗（基于 dialog / list-w… | `bindForumGuessEvents:152, buildForumMaskParts:25, handleForumGuessAction:156, openForumGuessModal:98` | shared:utils/dom · act:pick-guess-char:133 |
| `ui/forum-modals-render.js` (147L) | 索拉论坛底部刷新/发帖弹窗、正文可见摘要弹窗、互动通知弹窗渲染与 FL… | `applyFlipAvatarMotion:118, buildForumComposeForumsHtml:66, buildForumDigestModalContent:80, buildForumNotifModalHtml:104, buildForumRefreshSheetHtml:30, buildLogoImgHtml:19, countForumReplies:25, hashForumColor:15` | shared:utils/dom |
| `ui/forum-persona-ui.js` (203L) | 索拉论坛「我的马甲」（昵称 + IP 属地自动识别/手动设置，基于 d… | `bindForumPersonaEvents:118, closeForumPersonaSheet:110, detectAutoForumIp:25, getForumPersona:44, isForumPersonaSheetOpen:114, openForumPersonaSheet:96, renderPersonaBars:53` | shared:utils/dom |
| `ui/forum-render.js` (273L) | 索拉论坛列表、锁态 4 格入口、renderChipBar 热议栏、乱… | `applyFlipAvatarMotion:28, buildForumComposeForumsHtml:28, buildForumDetailHtml:194, buildForumDigestModalContent:28, buildForumDockHtml:81, buildForumFeedHtml:111, buildForumGridHtml:63, buildForumHotBarHtml:92` (+7) | shared:utils/dom |
| `ui/forum-settings-ui.js` (128L) | 索拉论坛二级设置页（基于 settings-form 与 dialog… | `bindForumSettingsEvents:74, fillForumSettingsUI:57, openForumSettingsView:67` | shared:utils/dom |
| `ui/forum-tab-helpers.js` (370L) | 索拉论坛模板挂载、shell-header 顶栏协调、舞台/热议与摘要… | `applyForumHeaderChrome:83, bindForumSearchBar:183, handleForumViewClick:278, markForumBackButtonClick:66, mountForumTemplate:37, openForumDigestDialog:244, openForumNotifDialog:254, renderForumStageView:129` (+1) | shared:utils/dom |
| `ui/forum-tab-ui.js` (393L) | 发现页「索拉论坛」前端主控（shell-header/router、U… | `doOpenPostDetail:191, getForumListScroller:42, handleForumBack:277, mountAndBindForumUI:327, openForumDigestModal:240, openForumSubView:287, renderForumView:242, resetForumUiForChatChange:316` | shared:utils/dom |
## HTML 模板 (1)
- **`ui/templates/forum-view.html` (380L)**：#id 共 99 个（`#fx-frm*`×82, `#fx-tpl*`×4, `#fx-forum*`×3, `#fx-discover*`×2, `#fx-view*`×2, `#val-frmposts*`×1）；区块 `#fx-tpl-forum-discover-cell:2-13`, `#fx-discover-open-forum:4-11`, `#fx-tpl-forum-hdr-btns:15-29`, `#fx-forum-search-btn:16-21`, `#fx-forum-plus-btn:22-28`, `#fx-tpl-forum-popover:31-55`, `#fx-forum-popover:32-54`, `#fx-frm-pop-sort:33-37`
<!-- AUTO-GEN:END -->
