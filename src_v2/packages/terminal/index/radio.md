# terminal / radio — 先约电台

> 电台曲库、音频播放引擎、自动 BGM、歌词同步、灵动岛与播放页（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (25)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/radio-audio-engine.js` (437L) | 先约电台音频引擎（同源 Web Audio 防跨域静音、缓冲同步、2 … | `createRadioAudioEngine:42` | — |
| `core/radio-auto-bgm-helpers.js` (175L) | 先约电台自动配乐辅助模块：上下文采集、曲库索引合并、提示词装配与 `f… | `MAX_RECENT_FLOORS:14, MAX_RECENT_TRACK_MEMORY:15, RADIO_AUTO_STATE_KEY:13, buildAutoBgmPromptPayloadHelper:143, buildMergedCatalogIndex:120, buildSuccessSelectionResult:160, collectRecentDialogueFloors:75, isPlaceholderMessage:60` (+7) | — |
| `core/radio-auto-bgm.js` (356L) | 先约电台 AI 场景自动配乐引擎（统一 ai-client 管线、ta… | `createRadioAutoBgm:86, registerRadioBgmTaskHandler:52` | — |
| `core/radio-catalog-normalize.js` (380L) | 先约电台曲库 Schema v2/v1 归一化、字段回填、指纹计算、可… | `buildTagFacets:309, buildTrackDisplayTags:276, compareVersionDesc:49, computeCatalogFingerprint:70, filterTracksInCatalog:348, normalizeAccentRgb:64, normalizeAndEnrichCatalog:233, normalizeRegionName:30` (+3) | — |
| `core/radio-catalog.js` (378L) | 先约电台曲库中心（内置兜底 + Schema v2 归一化 + R2 … | `filterTracks:359, getCatalogCounts:106, getCatalogState:336, getCompactCatalogIndex:361, getPlaylistById:348, getPlaylistTracks:349, getPlaylists:342, getTagFacets:354` (+5) | — |
| `core/radio-config.js` (165L) | 先约电台持久化配置与订阅中心（兼容 SillyTavern 隐藏 if… | `RADIO_AUTO_BGM_INTERVAL_MAX:12, RADIO_AUTO_BGM_INTERVAL_MIN:11, RADIO_CONFIG_DEFAULTS:15, RADIO_VOCAL_PREF_VALUES:13, getEffectiveRadioBaseUrl:107, getRadioConfig:115, normalizeRadioBaseUrl:28, resetRadioConfigCacheForTest:162` (+2) | — |
| `core/radio-lyrics.js` (363L) | 先约电台 LRC 歌词解析器、演职员表识别、40 条 LRU 缓存、O… | `createLyricsManager:201, findActiveIndex:199, hasRealLyrics:68, isInstrumentalPlaceholder:63, parseLrc:72` | — |
| `core/radio-utils.js` (370L) | 先约电台资源路径解析、离屏预模糊背景、主色调、时间格式化与触控手势工具 | `RADIO_DEFAULT_R2_BASE:369, bindHorizontalSwipe:309, bindScrubber:259, clearDynamicCoverMeta:41, escapeHtml:226, fetchWithTimeout:369, formatRemaining:225, formatTime:219` (+12) | shared:utils/dom |
| `core/radio-wiring.js` (232L) | 先约电台运行时胶水层：后台音频/自动配乐与懒 UI 挂载分离、事件监听… | `mountRadioIntegration:19` | — |
| `data/radio-auto-bgm-prompt.js` (284L) | 先约电台 AI 自动配乐精简提示词、对话去噪、场景提取、6 列紧凑索引… | `RADIO_AUTO_BGM_SYSTEM_PROMPT:8, buildAutoBgmUserPrompt:172, cleanDialogueFloorText:61, extractCompactSceneContext:84, formatCompactCatalogLines:150, parseAutoBgmSelection:208` | — |
| `data/radio-curated-catalog.js` (482L) `[DATA]` | 先约电台精选曲库静态兜底数据（85 原专辑 / 165 曲目 / 21… | `RADIO_ALBUM_ACCENTS:10, RADIO_BLURRED_BGS:119, RADIO_CATALOG_VERSION:7, RADIO_CURATED_CATALOG:121` (+2) | — |
| `ui/radio-controller-helpers.js` (250L) | 先约电台根控制器辅助：唯一顶栏状态同步、主题色计算与状态快照构造 | `applyRadioOpenMotion:57, applyTrackAccent:81, bindRadioAudioEvents:181, bindRadioKeyboardShortcuts:218, buildRadioStateSnapshot:93, detectRadioPanelVisible:43, getRadioHeaderActions:23, isTypingTarget:75` (+4) | — |
| `ui/radio-controller.js` (380L) | 先约电台根控制器（导出 createRadioApp，接入唯一 .fx… | `createRadioApp:27` | shared:utils/dom |
| `ui/radio-gestures.js` (372L) | 电台手势统一绑定（复用 ui/kit/gestures.js 与 Di… | `bindHorizontalDragScroll:277, bindNpScrubbers:344, bindRadioSheetGestures:164, bindScrubberDrag:110, bindVerticalDrag:30` | shared:utils/dom |
| `ui/radio-home-ui.js` (135L) | 先约电台主页（快捷标签探索条、1:1 角色合集、地区漫游、标签精选、有… | `createRadioHomeUI:30` | shared:utils/dom · act:filter-by-tag:89 |
| `ui/radio-host.js` (285L) | 先约电台终端宿主适配层：唯一外壳路由接入、发现页入口胶囊、pendin… | `createRadioHost:35` | — |
| `ui/radio-island-ui.js` (400L) | 鸣潮先约电台灵动岛 UI（纯合成展开收起、面板可见性门控 0 空转、t… | `createRadioIslandUI:79, createRadioUiKit:50` | shared:utils/dom |
| `ui/radio-library-ui.js` (367L) | 鸣潮先约电台主页/资料库/收藏/搜索/详情协调器（委托拆分模块，管理 … | `createRadioLibraryUI:17` | shared:utils/dom |
| `ui/radio-lyrics-helpers.js` (215L) | 同步歌词 DOM 渲染、2 阶临界阻尼弹簧与 O(1) 邻域距离计算纯… | `LYRIC_SPRING_OMEGA:8, applyActiveLineDistances:50, applyCountdownDom:93, bindLyricsMouseDrag:119, bindLyricsResizeObserver:110, buildLyricsListMarkup:33, computeCountdownMask:81, createRafHelpers:19` (+1) | shared:utils/dom |
| `ui/radio-now-playing-lyrics.js` (383L) | 同步歌词渲染、18% 高位锚点锁高、O(1) 增量邻域更新、弹簧滚动与… | `createNowPlayingLyrics:15` | shared:utils/dom |
| `ui/radio-now-playing-morph.js` (382L) | Now Playing iOS 底部实底面板 1:1 跟手展开/全退出… | `createNowPlayingMorph:67, preloadCoverUrl:18, swapImgSoft:37` | — |
| `ui/radio-now-playing-ui.js` (377L) | Now Playing 播放页、Mini-Player、轻量标签、音量… | `createRadioNowPlayingUI:16` | shared:utils/dom · act:filter-by-tag:290 |
| `ui/radio-search-ui.js` (364L) | 先约电台多维标签找歌与实时搜索页（声类/类型/氛围/地区/版本/角色组… | `createRadioSearchUI:71` | shared:utils/dom · act:search-toggle-facet:132,search-toggle-facet:140,search-toggle-more:144(+5) |
| `ui/radio-settings-ui.js` (299L) | 原生「我 → 设置 → 功能设置 → 先约电台」设置子页控制器（收编至… | `bindRadioSettingsEvents:224, closeRadioSettingsOverlay:68, fillRadioSettingsUI:96, isRadioSettingsOverlayOpen:61, mountRadioSettingsEntry:31, openRadioSettingsView:119, syncFeaturesRadioStatus:44, syncRadioSetHeaderStatus:46` | shared:utils/dom |
| `ui/radio-track-renderer.js` (377L) | 先约电台共用曲目、歌单、专辑、详情视图与可见标签微胶囊渲染器（纯模板输… | `RADIO_TRACK_BATCH_SIZE:9, buildDetailViewHtml:190, formatAlbumSubtitle:99, formatVersionLabel:17, getTagChipClass:80, normalizeFacetItem:24, queryNpElements:349, renderAlbumCard:112` (+12) | shared:utils/dom · act:filter-by-tag:93,detail-vocal-filter:184,detail-vocal-filter:185(+2) |
## HTML 模板 (2)
- **`ui/templates/radio-island.html` (63L)**：#id 共 22 个（`#islandBackdrop*`×1, `#dynamicIsland*`×1, `#islandMiniCover*`×1, `#islandCompactWave*`×1, `#islandExpCoverBtn*`×1, `#islandExpCover*`×1）；区块 `#islandBackdrop:1-1`, `#dynamicIsland:2-62`, `#islandMiniCover:4-4`, `#islandCompactWave:5-9`, `#islandLyricRow:30-33`
- **`ui/templates/radio-view.html` (290L)**：#id 共 89 个（`#fx-view*`×1, `#appleMusicApp*`×1, `#tabHome*`×1, `#homeTagQuickBar*`×1, `#homeCharSection*`×1, `#homeCharShelf*`×1）；区块 `#fx-view-radio:1-289`, `#appleMusicApp:2-288`, `#miniPlayer:118-132`, `#amBottomNav:134-151`, `#nowPlayingSheet:153-287`；`data-action`：`open-all-playlists:11`
<!-- AUTO-GEN:END -->
