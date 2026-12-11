# terminal / feixun-chat — 飞讯聊天与联系人

> 私聊/群聊消息收发、联系人解锁、表情包、主动消息、外观与角色标签（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (45)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/availability-store.js` (336L) | 飞讯角色「当日无法发送飞讯」可用性… | `clearCharUnavailable:110, emitLocalAutoReply:147` (+11) | — |
| `core/chat-mutation-guard.js` (77L) | 同会话回复与消息/支付修改互斥，覆… | `CHAT_BUSY_MESSAGE:9, checkChatMutationAllowed:34` (+6) | — |
| `core/chat-reply-runner.js` (321L) | 飞讯私聊与群聊接续任务处理器（基于… | `FX_MEDIA_RULE_TEXT:23, parseAiSmsItems:36` (+3) | sh:feixun-log-format |
| `core/contact-ops.js` (268L) | 飞讯联系人/群聊公共操作：置顶、沉… | `deleteCustomContact:169, dissolveGroupChat:112` (+6) | — |
| `core/contact-unlock.js` (266L) | 飞讯联系人统一解锁判定（尊重 MV… | `getLogsSnapshot:263, inferRegionTagFromPlace:42` (+2) | sh:companion |
| `core/emoji-loader.js` (296L) | 表情包多 CDN 镜像备源切换与 … | `disposeEmojiLoader:269, fxBuildEmojiMirrorUrls:20` (+8) | sh:github-assets(+1) |
| `core/emoji-system.js` (365L) | 表情包远程热更新清单、最近使用与收… | `FX_EMOJI_FAV_KEY:42, FX_EMOJI_GV_KEY:39` (+23) | — |
| `core/feixun-time-migration.js` (83L) | 终端启动 / 切换聊天时，静默迁移… | `migrateLegacyFeixunTimesIfNeeded:44` | sh:feixun-time |
| `core/generation-stop.js` (315L) | 终端统一停止生成与任务取消接口（基… | `abortGenerationByIds:114, clearCancelledGenIds:26` (+11) | — |
| `core/group-assets-bridge.js` (202L) | 群聊 @提及解析、九宫格拼图头像合… | `extractMentions:29, generateGroupAvatar:54` (+2) | sh:feixun-assets |
| `core/mvu-role-resolver.js` (111L) | 飞讯角色键与 MVU `stat_… | `ROVER_KEY_FEMALE:9, ROVER_KEY_MALE:8` (+6) | — |
| `core/physical-floor-merge.js` (285L) | 飞讯物理楼层记录提取、合并与相邻飞… | `extractFloorRecordsMap:24, findCreatedFeixunFloor:264` (+4) | — |
| `core/physical-log-prune.js` (418L) | 受损（元数据被 MVU 覆写抹除）… | `isStandaloneFeixunLogMessage:42, pruneDamagedFeixunLogText:349` | sh:feixun-log-format |
| `core/physical-sync.js` (484L) | 物理楼层统合安全注入、批量楼层重写… | `cleanDirtyFeixunData:102, deletePhysicalFeixunMessage:337` (+9) | sh:common |
| `core/poke-runner.js` (167L) | 飞讯双击头像「戳一戳」发起与 AI… | `handlePokeAction:128, processPokeTask:34` (+1) | — |
| `core/proactive-candidates.js` (257L) | 飞讯主动消息配置读写、好感度读取、… | `buildProactiveCandidates:144, ensureMvuContactTrue:187` (+10) | — |
| `core/proactive-engine.js` (272L) | 飞讯主动消息楼层触发器、手动触发器… | `buildProactiveCandidates:28, checkProactiveTrigger:46` (+12) | — |
| `core/proactive-reroll.js` (209L) | 角色主动飞讯失败占位记录与一键重 … | `appendProactiveErrorEntry:66, buildProactiveRerollBarHtml:50` (+4) | sh:dom·act:reroll-proactive:52 |
| `core/relation-sync.js` (374L) | 飞讯私聊/主动消息与 MVU 三轴… | `REL_DAILY_POS_CAP:20, REL_DELTA_MAX:19` (+12) | — |
| `core/send-delete.js` (408L) | 飞讯撤回重编辑与批量勾选删除模式引… | `findAffectedSummaries:80, fxBatchDelete:159` (+12) | sh:economy-constants |
| `core/send-engine.js` (320L) | 飞讯消息发送拦截层（普通发送、换行… | `fxConsumeQuietPending:45, fxGetQuietPending:33` (+7) | — |
| `data/char-regions-extra.js` (174L) | 全角色地区归属静态字典、刷新选区定… | `ALL_REGIONS_TAG:35, CHAR_REGION_MAP:85` (+5) | — |
| `data/char-regions.js` (264L) | 全角色有序地区归属标签、剧情动态标… | `ALL_REGIONS_TAG:18, CHAR_REGION_MAP:18` (+14) | — |
| `data/feixun-db.js` (161L) `[DATA]` | 终端内置角色库、基础表情字典与内嵌… | `FEIXUN_DB:19, FX_EMBEDDED_EMOJI_MAP:111` (+3) | — |
| `data/feixun-skins.js` (64L) | 飞讯会话外观（内置聊天壁纸与鸣潮分… | `DEFAULT_APPEARANCE_PREFS:51, FEIXUN_BUBBLES:19` (+3) | — |
| `ui/add-char-ui.js` (133L) | 飞讯「添加自定义角色」子视图事件绑… | `bindAddCharEvents:26` | sh:dom |
| `ui/char-tags-modal.js` (396L) | 飞讯统一「角色资料」极简社交名片卡… | `openCharTagsModal:115` | sh:dom |
| `ui/chat-actions-ui.js` (365L) | 飞讯聊天区交互动作：滚动贴底、抖动… | `bindChatSendAndBatchBar:279, doForceScroll:54` (+8) | sh:dom |
| `ui/chat-appearance.js` (398L) | 飞讯会话外观控制（内置/本机壁纸、… | `bindChatAppearance:177, refreshChatAppearance:55` (+2) | sh:host(+1) |
| `ui/chat-composer-ui.js` (337L) | 飞讯底部方案 A 扩展抽屉（+）、… | `bindChatComposerEvents:303, clearPendingAttachment:91` (+7) | sh:dom |
| `ui/chat-media-render.js` (247L) | 飞讯聊天流中的「照片卡片」（复用动… | `buildChatLocationCardHtml:180, buildChatPhotoCardHtml:141` (+8) | sh:dom(+3) |
| `ui/chat-mention-ui.js` (323L) | 群聊输入框智能 @ 提及触发、模糊… | `bindChatMentionEvents:278, closeMentionPopup:106` (+7) | sh:dom |
| `ui/chat-mutation-ui.js` (34L) | 按会话更新消息与支付操作的禁用状态 | `chatMutationAttrs:9, refreshChatMutationControls:13` | — |
| `ui/chat-rel-bar-ui.js` (121L) | 飞讯私聊顶栏三轴关系展示条、变动缩… | `clearChatRelBarTimers:16, updateChatRelBarUI:60` | sh:dom |
| `ui/chat-view-render.js` (377L) | 飞讯聊天消息区纯 HTML 模板、… | `appendHtmlToArea:282, bindChatAreaClicks:314` (+13) | sh:dom·act:delete-msg:107(+3) |
| `ui/chat-view-ui.js` (328L) | 飞讯聊天会话视图：消息列表渲染、表… | `appendChatMessage:121, bindChatViewEvents:221` (+9) | — |
| `ui/composer-draft.js` (350L) | 飞讯输入框草稿解析（强制打断照片/… | `buildRestoredDraftFromMessages:273, insertBlockTokenAtCaret:215` (+4) | sh:feixun-log-format |
| `ui/composer-tokens.js` (339L) | 飞讯输入框统一令牌注册表、5 类令… | `bindEmojiTokenInput:224, getComposerTokenBindingCount:58` (+10) | sh:dom |
| `ui/contact-list-ui.js` (372L) | 飞讯联系人列表渲染（WhatsAp… | `applyLiveAvatarSrc:191, bindContactAndAddCharEvents:306` (+3) | sh:dom |
| `ui/emoji-mgr-ui.js` (237L) | 飞讯表情包面板「+」手动解锁管理页… | `bindEmojiImgEvents:26, buildEmojiSearchResults:33` (+2) | sh:dom |
| `ui/emoji-panel-render.js` (235L) | 飞讯表情包面板纯模板、分组筛选、状… | `EMOJI_LOCK_SVG:18, bindEmojiGridHoverAndClicks:192` (+7) | sh:dom |
| `ui/emoji-panel-ui.js` (374L) | 飞讯表情包面板 UI（最近使用、全… | `bindEmojiPanelOutsideClick:117, fxCloseEmojiPanel:67` (+6) | sh:dom |
| `ui/group-modals-render.js` (167L) | 群聊/主动名单弹窗共享的已解锁角色… | `bindGroupPickerSearches:84, buildCharPickerListHtml:71` (+9) | sh:dom |
| `ui/group-modals-ui.js` (279L) | 飞讯发起群聊弹窗与群聊管理弹窗（改… | `bindGroupModalsEvents:104, openGroupMgrModal:89` (+1) | sh:dom |
| `ui/proactive-modals-ui.js` (247L) | 飞讯主动消息状态监视器、开关联动与… | `bindProactiveModalsEvents:96, fillProactiveSettingsUI:44` | sh:dom |
<!-- AUTO-GEN:END -->
