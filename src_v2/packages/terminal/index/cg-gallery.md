# terminal / cg-gallery — CG 图鉴与楼层图卡

> CG 解锁记录、图库预缓存、楼层图卡交互与全屏看图（自动生成，勿手改；返回总览见 [../INDEX.md](../INDEX.md)）。

<!-- AUTO-GEN:START -->
## JS 模块 (8)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/cg-cache.js` (265L) | CG 图鉴核心状态、IndexedDB 缓存（含 CG_CACHE_E… | `cacheCgBlobData:201, cacheEpoch:115, cgState:33, clearCgImgCache:210, deleteCgCached:128, disposeCgCache:60, fetchAndCacheCg:185, getCgCached:134` (+4) | — |
| `core/cg-floor-cards.js` (388L) | 正文楼层 <pic> 标签解析、图卡替换、{{roll:N}} 自愈、… | `bindCardHandlers:206, cgImgOnLoad:166, cgSwitchImg:175, initCgHostObservers:305, isValidPic:46, openCGFull:192, parsePicInfoRaw:24, parseRollMacro:18` (+4) | shared:utils/dom |
| `core/cg-image-download.js` (48L) | CG 完整下载与解码校验；持续传输允许完成，停滞或取消及时退出。 | `fetchCgImageBlob:18, isValidCgBlob:9` | shared:utils/image-validation |
| `core/cg-store.js` (354L) | CG 图鉴三级独立解锁、好感度读取、MVU 插图系统注入与远程 cg_… | `cacheCgBlobData:20, cacheEpoch:20, cgMapEqual:263, cgState:20, checkCgUpdates:338, clearCgImgCache:20, closePreviewForCharacter:151, fetchAndCacheCg:20` (+23) | shared:contracts/cg-gallery-api |
| `data/cg-embedded-map.js` (79L) `[DATA]` | CG 图鉴常量、存储键名与内嵌离线 cg_map 字典 | `AFF_THRESHOLD:14, CG_BASE:7, CG_DB_NAME:12, CG_DB_STORE:13` (+6) | — |
| `ui/cg-tab-ui.js` (398L) | 终端内置「CG图鉴」页签 UI：三级解锁、科乐美秘籍、好感度降序、角色… | `bindCgTabEvents:280, openCGGallery:274, renderCgTab:224` | shared:utils/dom |
| `ui/cg-viewer-loader.js` (230L) | 全屏高清 CG 查看器缩放/平移算法与流式字节进度加载辅助 | `CG_ZOOM_MAX:18, abortViewerFetch:43, cgLoadImgWithProgress:189, cgViewerApplyTransform:75, cgViewerBuildList:56, cgViewerCur:69, cgViewerPan:176, cgViewerPreloadNeighbors:210` (+5) | — |
| `ui/cg-viewer-ui.js` (399L) | 全屏高清 CG 查看器 DOM 构建、overlay-stack 统一… | `destroyCgViewer:392, showCgViewer:332` | shared:utils/dom,utils/panel-keyboard · act:scene-prev:317,zoom-out:318,prev:319(+5) |
<!-- AUTO-GEN:END -->
