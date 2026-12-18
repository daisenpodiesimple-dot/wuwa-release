# terminal / feixun-chat — 飞讯聊天与联系人

> 私聊/群聊消息收发、联系人解锁、表情包、主动消息、外观与角色标签（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (55)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/availability-store.js` (342L) | 飞讯角色「当日无法发送… | `clearCharUnavailable:111, emitLocalAutoReply:148` (+11) | — |
| `core/chat-mutation-guard.js` (117L) | 同会话回复与消息/支付… | `CHAT_BUSY_MESSAGE:9, CHAT_SEND_BLOCKED_MESSAGE:10` (+10) | — |
| `core/chat-reply-runner.js` (377L) | 飞讯私聊与群聊接续任务… | `FX_MEDIA_RULE_TEXT:29, parseAiSmsItems:42` (+3) | sh:feixun-log-format(+1) |
| `core/chat-share-format.js` (108L) | 飞讯聊天「论坛帖子 /… | `formatFeixunShareTag:36, formatShareContextLine:88` (+3) | — |
| `core/chat-wallpapers.js` (102L) | 飞讯聊天背景与应用桌面… | `appWallpaper:29, readAppWallpaper:39` (+6) | — |
| `core/contact-ops.js` (277L) | 飞讯联系人/群聊公共操… | `deleteCustomContact:178, dissolveGroupChat:121` (+6) | — |
| `core/contact-unlock.js` (265L) | 飞讯联系人统一解锁判定… | `getLogsSnapshot:262, inferRegionTagFromPlace:44` (+2) | sh:companion |
| `core/emoji-loader.js` (296L) | 表情包多 CDN 镜像… | `disposeEmojiLoader:269, fxBuildEmojiMirrorUrls:20` (+8) | sh:github-assets(+1) |
| `core/emoji-system.js` (365L) | 表情包远程热更新清单、… | `FX_EMOJI_FAV_KEY:42, FX_EMOJI_GV_KEY:39` (+23) | — |
| `core/feixun-time-migration.js` (83L) | 终端启动 / 切换聊天… | `migrateLegacyFeixunTimesIfNeeded:44` | sh:feixun-time |
| `core/generation-stop.js` (322L) | 终端统一停止生成与任务… | `abortGenerationByIds:115, clearCancelledGenIds:27` (+11) | — |
| `core/group-assets-bridge.js` (202L) | 群聊 @提及解析、九宫… | `extractMentions:29, generateGroupAvatar:54` (+2) | sh:feixun-assets |
| `core/mvu-role-resolver.js` (114L) | 飞讯角色键与 MVU … | `ROVER_KEY_FEMALE:14, ROVER_KEY_MALE:14` (+8) | sh:actor-identity |
| `core/physical-advice-compat.js` (100L) | 仅更新终端所属 use… | `clearAdviceFloorCopies:95, readAdviceFeixunSnapshot:13` (+2) | — |
| `core/physical-floor-merge.js` (286L) | 飞讯物理楼层记录提取、… | `extractFloorRecordsMap:24, findCreatedFeixunFloor:265` (+4) | — |
| `core/physical-floor-recovery.js` (49L) | 从完整原文与现存消息对… | `recoverFeixunRecordsMap:12, recoverRecentFeixunFloors:30` | — |
| `core/physical-log-prune.js` (422L) | 受损（元数据被 MVU… | `isStandaloneFeixunLogMessage:42, pruneDamagedFeixunLogText:351` | sh:feixun-log-format |
| `core/physical-sync.js` (496L) | 物理楼层统合安全注入、… | `cleanDirtyFeixunData:113, deletePhysicalFeixunMessage:348` (+9) | sh:common |
| `core/poke-runner.js` (169L) | 飞讯双击头像「戳一戳」… | `handlePokeAction:129, processPokeTask:35` (+1) | — |
| `core/proactive-candidates.js` (259L) | 飞讯主动消息配置读写、… | `buildProactiveCandidates:144, ensureMvuContactTrue:187` (+10) | — |
| `core/proactive-engine.js` (272L) | 飞讯主动消息楼层触发器… | `buildProactiveCandidates:28, checkProactiveTrigger:46` (+12) | — |
| `core/proactive-reroll.js` (209L) | 角色主动飞讯失败占位记… | `appendProactiveErrorEntry:66, buildProactiveRerollBarHtml:50` (+4) | sh:dom·act:reroll-proactive:52 |
| `core/relation-sync.js` (374L) | 飞讯私聊/主动消息与 … | `REL_DAILY_POS_CAP:20, REL_DELTA_MAX:19` (+12) | — |
| `core/rover-contact-floors.js` (58L) | 归并漂泊者联系人时同步… | `migrateRoverContactFloors:11` | — |
| `core/rover-contact-migration.js` (139L) | 自动误建漂泊者联系人的… | `migrateAutoRoverContacts:80` | — |
| `core/send-delete.js` (463L) | 飞讯撤回重编辑与批量勾… | `findAffectedSummaries:130, fxBatchDelete:211` (+14) | sh:economy-constants |
| `core/send-engine.js` (339L) | 飞讯消息发送拦截层（普… | `fxConsumeQuietPending:46, fxGetQuietPending:34` (+7) | — |
| `data/char-regions-extra.js` (174L) | 全角色地区归属静态字典… | `ALL_REGIONS_TAG:35, CHAR_REGION_MAP:85` (+5) | — |
| `data/char-regions.js` (264L) | 全角色有序地区归属标签… | `ALL_REGIONS_TAG:18, CHAR_REGION_MAP:18` (+14) | — |
| `data/feixun-db.js` (161L) `[DATA]` | 终端内置角色库、基础表… | `FEIXUN_DB:19, FX_EMBEDDED_EMOJI_MAP:111` (+3) | — |
| `data/feixun-skins.js` (64L) | 飞讯会话外观（内置聊天… | `DEFAULT_APPEARANCE_PREFS:51, FEIXUN_BUBBLES:19` (+3) | — |
| `ui/add-char-ui.js` (133L) | 飞讯「添加自定义角色」… | `bindAddCharEvents:26` | sh:dom |
| `ui/char-tags-modal.js` (397L) | 飞讯统一「角色资料」极… | `openCharTagsModal:115` | sh:dom |
| `ui/chat-actions-ui.js` (401L) | 飞讯聊天区交互动作：滚… | `bindChatSendAndBatchBar:288, doForceScroll:56` (+8) | sh:dom |
| `ui/chat-appearance.js` (381L) | 飞讯会话外观控制（统一… | `bindChatAppearance:192, refreshChatAppearance:54` (+4) | sh:host(+1) |
| `ui/chat-bg-stage.js` (153L) | 飞讯聊天区固定双层 G… | `disposeChatBgStage:80, swapStageBackground:86` | — |
| `ui/chat-composer-ui.js` (372L) | 飞讯底部方案 A 扩展… | `bindChatComposerEvents:332, clearPendingAttachment:100` (+10) | sh:dom |
| `ui/chat-media-render.js` (303L) | 飞讯聊天流中的「照片卡… | `buildChatLocationCardHtml:207, buildChatPhotoCardHtml:168` (+10) | sh:dom(+3) |
| `ui/chat-mention-ui.js` (344L) | 群聊输入框智能 @ 提… | `bindChatMentionEvents:297, closeMentionPopup:111` (+7) | sh:dom |
| `ui/chat-mutation-ui.js` (63L) | 按会话更新消息与支付操… | `chatMutationAttrs:14, refreshChatMutationControls:47` | — |
| `ui/chat-rel-bar-ui.js` (121L) | 飞讯私聊顶栏三轴关系展… | `clearChatRelBarTimers:16, updateChatRelBarUI:60` | sh:dom |
| `ui/chat-share-modal.js` (181L) | 「论坛帖子 / 好友动… | `buildForumSharePayload:45, buildMomentSharePayload:28` (+2) | sh:dom·act:pick-share-target:128 |
| `ui/chat-view-render.js` (408L) | 飞讯聊天消息区纯 HT… | `appendHtmlToArea:295, bindChatAreaClicks:347` (+18) | sh:dom·act:delete-msg:119(+3) |
| `ui/chat-view-scroll.js` (215L) | 飞讯会话视图滚动跟随、… | `bindChatScrollAndInputEvents:69, clearPinBottomSchedule:26` (+3) | — |
| `ui/chat-view-ui.js` (370L) | 飞讯聊天会话视图：消息… | `appendChatMessage:189, bindChatViewEvents:295` (+9) | — |
| `ui/chat-wallpapers-ui.js` (147L) | 区分当前对话、设置预览… | `bindWallpapers:9` | — |
| `ui/composer-draft.js` (393L) | 飞讯输入框草稿解析（强… | `buildRestoredDraftFromMessages:302, insertBlockTokenAtCaret:244` (+4) | sh:feixun-log-format |
| `ui/composer-tokens.js` (355L) | 飞讯输入框统一令牌注册… | `bindEmojiTokenInput:235, getComposerTokenBindingCount:58` (+11) | sh:dom |
| `ui/contact-list-ui.js` (394L) | 飞讯联系人列表渲染（W… | `applyLiveAvatarSrc:202, bindContactAndAddCharEvents:327` (+3) | sh:dom |
| `ui/emoji-mgr-ui.js` (237L) | 飞讯表情包面板「+」手… | `bindEmojiImgEvents:26, buildEmojiSearchResults:33` (+2) | sh:dom |
| `ui/emoji-panel-render.js` (235L) | 飞讯表情包面板纯模板、… | `EMOJI_LOCK_SVG:18, bindEmojiGridHoverAndClicks:192` (+7) | sh:dom |
| `ui/emoji-panel-ui.js` (400L) | 飞讯表情包面板 UI（… | `bindEmojiPanelOutsideClick:143, fxCloseEmojiPanel:74` (+6) | sh:dom |
| `ui/group-modals-render.js` (167L) | 群聊/主动名单弹窗共享… | `bindGroupPickerSearches:84, buildCharPickerListHtml:71` (+9) | sh:dom |
| `ui/group-modals-ui.js` (335L) | 飞讯发起群聊弹窗与群聊… | `bindGroupModalsEvents:174, mutateGroupMembers:63` (+3) | sh:dom |
| `ui/proactive-modals-ui.js` (248L) | 飞讯主动消息状态监视器… | `bindProactiveModalsEvents:97, fillProactiveSettingsUI:45` | sh:dom |
<!-- AUTO-GEN:END -->
