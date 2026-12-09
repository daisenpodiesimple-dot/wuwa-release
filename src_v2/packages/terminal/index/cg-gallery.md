# terminal / cg-gallery — CG 图鉴与楼层图卡

> CG 解锁记录、图库预缓存、楼层图卡交互与全屏看图（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (7)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/cg-cache.js` (255L) | CG 图鉴核心状态、IndexedDB 缓存（含 CG_CACHE_E… | `cacheCgBlobData:193, cacheEpoch:111, cgState:31, clearCgImgCache:200, disposeCgCache:58, fetchAndCacheCg:177, getCgCached:124, imgUrl:233` (+3) | — |
| `core/cg-floor-cards.js` (380L) | 正文楼层 <pic> 标签解析、图卡替换、{{roll:N}} 自愈、… | `bindCardHandlers:199, cgImgOnLoad:166, cgSwitchImg:170, initCgHostObservers:298, isValidPic:46, openCGFull:185, parsePicInfoRaw:24, parseRollMacro:18` (+4) | shared:utils/dom |
| `core/cg-store.js` (354L) | CG 图鉴三级独立解锁、好感度读取、MVU 插图系统注入与远程 cg_… | `cacheCgBlobData:20, cacheEpoch:20, cgMapEqual:263, cgState:20, checkCgUpdates:338, clearCgImgCache:20, closePreviewForCharacter:151, fetchAndCacheCg:20` (+23) | shared:contracts/cg-gallery-api |
| `data/cg-embedded-map.js` (79L) `[DATA]` | CG 图鉴常量、存储键名与内嵌离线 cg_map 字典 | `AFF_THRESHOLD:14, CG_BASE:7, CG_DB_NAME:12, CG_DB_STORE:13` (+6) | — |
| `ui/cg-tab-ui.js` (376L) | 终端内置「CG图鉴」页签 UI：三级解锁、科乐美秘籍、好感度降序、角色… | `bindCgTabEvents:262, openCGGallery:257, renderCgTab:208` | shared:utils/dom |
| `ui/cg-viewer-loader.js` (216L) | 全屏高清 CG 查看器缩放/平移算法与流式字节进度加载辅助 | `CG_ZOOM_MAX:16, abortViewerFetch:41, cgLoadImgWithProgress:183, cgViewerApplyTransform:69, cgViewerBuildList:50, cgViewerCur:63, cgViewerPan:170, cgViewerPreloadNeighbors:207` (+5) | — |
| `ui/cg-viewer-ui.js` (379L) | 全屏高清 CG 查看器 DOM 构建、overlay-stack 统一… | `destroyCgViewer:373, showCgViewer:310` | shared:utils/dom · act:scene-prev:295,zoom-out:296,prev:297(+5) |
<!-- AUTO-GEN:END -->
