# terminal / radio — 先约电台

> 电台曲库、音频播放引擎、自动 BGM、歌词同步、灵动岛与播放页（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (26)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/radio-audio-engine.js` (396L) | 先约电台音频引擎（宿主 DOM 挂… | `createRadioAudioEngine:35` | — |
| `core/radio-auto-bgm-helpers.js` (181L) | 先约电台自动配乐辅助模块：上下文采… | `MAX_RECENT_FLOORS:14, MAX_RECENT_TRACK_MEMORY:15, RADIO_AUTO_STATE_KEY:13` (+12) | — |
| `core/radio-auto-bgm.js` (357L) | 先约电台 AI 场景自动配乐引擎（… | `createRadioAutoBgm:86, registerRadioBgmTaskHandler:52` | — |
| `core/radio-catalog-normalize.js` (380L) | 先约电台曲库 Schema v2/… | `buildTagFacets:309, buildTrackDisplayTags:276, compareVersionDesc:49` (+8) | — |
| `core/radio-catalog.js` (378L) | 先约电台曲库中心（内置兜底 + S… | `filterTracks:359, getCatalogCounts:106, getCatalogState:336` (+10) | — |
| `core/radio-config.js` (165L) | 先约电台持久化配置与订阅中心（兼容… | `RADIO_AUTO_BGM_INTERVAL_MAX:12, RADIO_AUTO_BGM_INTERVAL_MIN:11, RADIO_CONFIG_DEFAULTS:15` (+7) | — |
| `core/radio-lyrics.js` (368L) | 先约电台 LRC 歌词解析器、演职… | `createLyricsManager:201, findActiveIndex:199, hasRealLyrics:68` (+2) | — |
| `core/radio-media-session.js` (193L) | 先约电台 Browser Medi… | `HOST_AUDIO_ID:8, MEDIA_SESSION_ACTIONS:9, createHostAudioElement:17` (+4) | — |
| `core/radio-utils.js` (370L) | 先约电台资源路径解析、离屏预模糊背… | `RADIO_DEFAULT_R2_BASE:369, bindHorizontalSwipe:309, bindScrubber:259` (+17) | sh:dom |
| `core/radio-wiring.js` (252L) | 先约电台运行时胶水层：后台音频/自… | `mountRadioIntegration:19` | — |
| `data/radio-auto-bgm-prompt.js` (284L) | 先约电台 AI 自动配乐精简提示词… | `RADIO_AUTO_BGM_SYSTEM_PROMPT:8, buildAutoBgmUserPrompt:172, cleanDialogueFloorText:61` (+3) | — |
| `data/radio-curated-catalog.js` (482L) `[DATA]` | 先约电台精选曲库静态兜底数据（85… | `RADIO_ALBUM_ACCENTS:10, RADIO_BLURRED_BGS:119, RADIO_CATALOG_VERSION:7` (+3) | — |
| `ui/radio-controller-helpers.js` (267L) | 先约电台根控制器辅助：唯一顶栏状态… | `applyRadioOpenMotion:60, applyTrackAccent:90, bindRadioAudioEvents:195` (+10) | sh:panel-keyboard |
| `ui/radio-controller.js` (388L) | 先约电台根控制器（导出 creat… | `createRadioApp:28` | sh:dom |
| `ui/radio-gestures.js` (376L) | 电台手势统一绑定（复用 ui/ki… | `bindHorizontalDragScroll:277, bindNpScrubbers:348, bindRadioSheetGestures:164` (+2) | sh:dom |
| `ui/radio-home-ui.js` (135L) | 先约电台主页（快捷标签探索条、1:… | `createRadioHomeUI:30` | sh:dom·act:filter-by-tag:89 |
| `ui/radio-host.js` (286L) | 先约电台终端宿主适配层：唯一外壳路… | `createRadioHost:35` | — |
| `ui/radio-island-ui.js` (400L) | 鸣潮先约电台灵动岛 UI（纯合成展… | `createRadioIslandUI:79, createRadioUiKit:50` | sh:dom |
| `ui/radio-library-ui.js` (393L) | 鸣潮先约电台主页/资料库/收藏/搜… | `createRadioLibraryUI:18` | sh:dom |
| `ui/radio-lyrics-helpers.js` (245L) | 同步歌词 DOM 渲染、2 阶临界… | `LYRIC_SPRING_OMEGA:8, applyActiveLineDistances:50, applyCountdownDom:95` (+6) | sh:dom |
| `ui/radio-now-playing-lyrics.js` (398L) | 同步歌词渲染、27% 高位焦点锁高… | `createNowPlayingLyrics:16` | sh:dom |
| `ui/radio-now-playing-morph.js` (382L) | Now Playing iOS 底… | `createNowPlayingMorph:67, preloadCoverUrl:18, swapImgSoft:37` | — |
| `ui/radio-now-playing-ui.js` (379L) | Now Playing 播放页、M… | `createRadioNowPlayingUI:16` | sh:dom·act:filter-by-tag:293 |
| `ui/radio-search-ui.js` (391L) | 先约电台多维标签找歌与实时搜索页（… | `createRadioSearchUI:71` | sh:dom·act:search-toggle-facet:165(+8) |
| `ui/radio-settings-ui.js` (299L) | 原生「我 → 设置 → 功能设置 … | `bindRadioSettingsEvents:224, closeRadioSettingsOverlay:68, fillRadioSettingsUI:96` (+5) | sh:dom |
| `ui/radio-track-renderer.js` (379L) | 先约电台共用曲目、歌单、专辑、详情… | `RADIO_TRACK_BATCH_SIZE:11, buildDetailViewHtml:192, formatAlbumSubtitle:101` (+17) | sh:dom·act:filter-by-tag:95(+4) |
## HTML 模板 (2)
- **`ui/templates/radio-island.html` (63L)**：#id 共 22 个（`#islandBackdrop*`×1, `#dynamicIsland*`×1, `#islandMiniCover*`×1, `#islandCompactWave*`×1, `#islandExpCoverBtn*`×1, `#islandExpCover*`×1）；区块 `#islandBackdrop:1-1`, `#dynamicIsland:2-62`, `#islandMiniCover:4-4`, `#islandCompactWave:5-9`, `#islandLyricRow:30-33`
- **`ui/templates/radio-view.html` (299L)**：#id 共 90 个（`#fx-view*`×1, `#appleMusicApp*`×1, `#tabHome*`×1, `#homeTagQuickBar*`×1, `#homeCharSection*`×1, `#homeCharShelf*`×1）；区块 `#fx-view-radio:1-298`, `#appleMusicApp:2-297`, `#miniPlayer:118-135`, `#amBottomNav:137-160`, `#nowPlayingSheet:162-296`；`data-action`：`open-all-playlists:11`
<!-- AUTO-GEN:END -->
