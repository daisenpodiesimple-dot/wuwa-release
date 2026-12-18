# sync-hub — 开发速查索引（L2）

## 1. 任务 → 文件路由（详细契约见 [SPEC.md](./SPEC.md)）

| 我想改什么 | 目标文件 | 关键机制 / 联动 |
|---|---|---|
| 4 路同步器①：24 条官方正则增量同步 | `core/regex-sync.js` | 切卡双锁 + 保留玩家本地 `enabled` 与自建正则 |
| 4 路同步器②：酒馆助手脚本树同步 | `core/script-tree-sync.js` | 按固定 UUID 增量同步 + 清理 `removed` 废弃条目 |
| 4 路同步器③：6 个 R2 Loader 热重载 | `core/script-hot-sync.js` | 联动 `__wuwaHotUpdateCheckers` + 清理旧版脚本按钮 |
| 4 路同步器④：世界书版本比对与整本替换 | `core/worldbook-sync.js` | 动态健康阈值 + `createOrReplaceWorldbook` |
| `v1`/`v2` 世界书解码与 SHA-256 校验 | `core/codec-verify.js` | 路由 `wuwa-gzip-xor-v2` 与 `wuwa-b64-xor-v1` |
| 偏好管理 / 更新日志缓存 / 自重载交接 | `core/prefs-handoff.js` | 自身重载写入 `handoffState` (`phase: 'worldbook-only'`) |
| 互斥锁 / 角色隔离存储 / 角色身份双锁 | `core/host-env.js`, `core/tavern-api.js` | `__syncHubLock`、`getCurrentCharIdentity` / `isSameCharIdentity` |
| 更新公告与世界书确认弹窗 HTML / 常量 | `ui/popup-html.js`, `data/constants.js` | 零内联事件；`changelog.md` 渲染 |

> **关键红线**：异步拉取/写入前后必过角色身份双锁防切卡写串；同步正则失败若因脚本树未就绪，须跳过 `regex-status-bar` 更新以保护老状态栏。

<!-- AUTO-GEN:START -->
## 源码符号与行号速查（自动生成，勿手改）

### JS 模块 (13)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/codec-verify.js` (277L) | 带重试的超时网络请求、SHA-256 校验（string/Uint8A… | `computeSha256Hex:88, decodeAndVerifyWorldbookPayload:190, extractLocalWorldbookBuild:239, fetchBytesWithTimeout:79, fetchJsonWithTimeout:74, fetchTextWithTimeout:70, resolveRemoteUrl:15` | — |
| `core/host-bridge.js` (8L) | 兼容重导出桶（供现有测试引用，包内已拆分为 host-env.js 与… | — | — |
| `core/host-env.js` (118L) | 跨 iframe 宿主环境桥接（互斥锁、字符隔离存储、Toast、角色… | `computeFastDigest:89, dispatchSyncPrefsChangedEvent:107, dispatchWorldbookStatusEvent:115, dispatchWorldbookSyncedEvent:111, getCharStorageKey:73, getCurrentCharIdentity:22, getHostWin:24, getJQ:22` (+5) | shared:bridge/host,bridge/tavern-api,contracts/events · ev:SYNC_PREFS_CHANGED,WORLDBOOK_SYNCED,WORLDBOOK_SYNC_STATUS |
| `core/prefs-handoff.js` (291L) | 同步偏好管理、更新日志懒加载缓存、热更结果摘要与自身热重载交接编排 | `collectBootUpdatedScripts:35, computeChangelogSig:75, confirmManualWhenAutoDisabled:61, createPrefsHandoffManager:82, hasHotUpdateCheckers:53` | shared:contracts/registry · gk:WUWA_HOT_UPDATE_META,WUWA_HOT_UPDATE_CHECKERS |
| `core/quick-buttons.js` (102L) | 四项快捷入口由同一脚本按固定顺序注册，名称变化时同步更换事件。 | `bindQuickButtons:9` | shared:contracts/quick-buttons,contracts/events,bridge/host,bridge/tavern-api(+1) · ev:TERMINAL,PLOT_OPEN,WORLDBOOK_OPEN(+1) |
| `core/regex-sync.js` (300L) | 全量官方正则静默同步器（保留玩家本地 `enabled` 开关与自建正… | `isSameRegexCore:91, syncManagedRegexes:153` | — |
| `core/script-hot-sync.js` (184L) | 清理旧版残留重复脚本按钮（含切卡锁）+ 并发联动 V2 R2 Load… | `cleanupLegacyScriptButtons:25, fetchScriptsManifestShared:89, syncAllHotUpdateScripts:120` | shared:contracts/registry · gk:WUWA_V2_MANIFEST_FETCH,WUWA_HOT_UPDATE_CHECKERS |
| `core/script-tree-sync.js` (335L) | 角色卡官方酒馆助手脚本树自动同步器（支持安全新增、增量更新、按废弃名单… | `buildScriptTreeSnapshotSig:91, isSameScriptCore:82, syncManagedScriptTrees:170` | shared:contracts/registry · gk:WUWA_V2_RUNTIME |
| `core/tavern-api.js` (204L) | 酒馆助手正则 / 脚本树 / 世界书 API 与原生确认/日志弹窗封装 | `getAllWorldbookNames:85, getAllWorldbookNamesStrict:69, getBoundWorldbooks:64, getBoundWorldbooksStrict:44, isCharRegexEnabled:10, readCharRegexes:20, readCharScriptTrees:32, readWorldbookEntries:89` (+6) | shared:bridge/host,bridge/tavern-api |
| `core/worldbook-sync.js` (258L) | 世界书内嵌版本号比对、更新公告弹窗、防切卡双锁与 `createOrR… | `checkAndSyncWorldbook:125` | — |
| `data/constants.js` (38L) | `sync-hub` 云端同步中枢常量、隔离前缀地址与存储键配置 | `ASSET_TIMEOUT_MS:34, CODEC_SCHEME_V1:17, CODEC_SCHEME_V2:18, CODEC_XOR_KEY:19, DEFAULT_WORLDBOOK_NAME:13, FETCH_RETRY_DELAY_MS:35, HANDOFF_TTL_MS:37, MANIFEST_TIMEOUT_MS:33` (+8) | — |
| `index.js` (297L) | `sync-hub`（云端同步）主入口：统一调度脚本热更感知、正则同步… | `bootSyncHub:58, resolveLocalDevConfig:38` | shared:contracts/registry,bridge/host,bridge/lifecycle,utils/dom · gk:WUWA_V2_SYNC_HUB,WUWA_LOCAL_DEV_MODE,WUWA_LOCAL_OPENING |
| `ui/popup-html.js` (191L) | 更新日志与世界书整本替换确认弹窗 HTML 模板生成（零内联事件、严格… | `MUTE_CHECKBOX_ID:8, buildChangelogPopupContent:93, buildWorldbookSyncPopupContent:146, renderChangelogMarkdown:15` | shared:utils/dom |

### 关联单测
- `src_v2/tests/dev-local-mode.test.mjs` (305L)
- `src_v2/tests/migration-v1-v2.test.mjs` (465L)
- `src_v2/tests/pr-audit-fixes.test.mjs` (316L)
- `src_v2/tests/quick-buttons.test.mjs` (124L)
- `src_v2/tests/sync-hub-notifications.test.mjs` (85L)
- `src_v2/tests/sync-hub-popup-contrast.test.mjs` (31L)
- `src_v2/tests/sync-hub-repeat-popup.test.mjs` (62L)
- `src_v2/tests/ui-p1-fixes.test.mjs` (3191L)（聚合测试段：`终端 chat-appearance.css …:152`, `楼层小手机 03-chat-appearanc…:225`, `chat-appearance.js 保留写入…:239`, `settings-modals-ui.js 清…:313`, `header-dock.js 地域风物识别与去…:1342`, `所有已修改文件满足 <=500 行、零内联事件…:1702` (+5)）
<!-- AUTO-GEN:END -->
