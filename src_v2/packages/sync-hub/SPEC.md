# `sync-hub`（云端同步中枢）— 功能契约与验收清单

> **模块定位**：V2 核心云端热更新同步脚本（对应角色卡内脚本 `云端同步.js`）
> **架构依据**：`ARCHITECTURE_V2.md §4.2`

---

## 1. 跨模块契约、存储键与宿主接口

| 类别 | 键名 / 接口 | 说明与安全约束 |
|---|---|---|
| **全局防重入与外部调用句柄** | `__WUWA_V2_SYNC_HUB__` | 已在 `src_v2/shared/contracts/registry.js` 登记；暴露 `{ version, isSyncing, runSyncCheck, openChangelogViewer, isAutoUpdateEnabled, setAutoUpdateEnabled, isAutoChangelogEnabled, setAutoChangelogEnabled, getLatestVersionInfo }`，同时作为 R2 Loader `verifyToken`；`teardown()` 按引用比对安全卸载 |
| **运行时单例销毁槽** | `__WUWA_V2_RUNTIME__['sync-hub']` | 热重载或 `pagehide` 卸载时通过 `DisposableStore` 幂等清理按钮监听与定时器 |
| **持久化互斥锁** | `__WUWA_V2_RUNTIME__.__syncHubLock` | 跨热重载共享互斥状态（`syncing`、`popupOpen`、`worldbookUpdating`、`worldbookStatus`、`handoffState`） |
| **酒馆助手脚本按钮** | `🔄 检查云端更新` | 通过 `appendInexistentScriptButtons` + `getButtonEvent` + `listenTavernEvent` 暴露手动全量检查入口（并发联动全部 6 个外置 R2 Loader 脚本在线热重载 + 24 条官方正则 + 脚本树 + 主世界书），并在启动时通过 `cleanupLegacyScriptButtons`（带切卡锁）清理残留旧按钮 |
| **世界书内嵌版本印章条目** | `🔧[系统]世界书版本印章` | 位于主世界书内的禁用词条（`enabled: false`，0 Token 消耗），正文存储 JSON `{ "versionLabel": "丨vMMDD", "build": YYYYMMDDNN }` |
| **正则与脚本树角色隔离缓存键** | `localStorage['wuwa_v2_sync_regex_hash::<charScope>']` / `['wuwa_v2_sync_script_trees_hash::<charScope>']` | 按当前角色卡标识分桶存储 `{ hash, sig }`（含本地快照指纹），彻底防止多副本鸣潮卡或重导旧 PNG 误跳过同步 |
| **世界书拒绝打扰记忆键** | `localStorage['wuwa_v2_declined_wb_build::<charScope|book>']` | 玩家点击「暂不更新」后按角色卡与世界书分桶记录 `cloud.build`，同卡同版本不再自动弹窗打扰；手动点击按钮可随时唤起 |
| **世界书官方基线指纹键** | `localStorage['wuwa_v2_wb_official_baseline']` | 仅由经 SHA-256 校验的云端官方世界书写入完整配置指纹（schema v2）；同版 `localBuild === cloudBuild` 且无基线时后台静默拉取云端补建；有基线升级执行 3-way 逐条智能合并（自定义保留原开关，同名撞车保留为 `_自定义`；玩家改过的官方条目备份为 `条目名_原版本号` 默认关闭）；仅首次无基线冷启动时将旧书整本备份为未绑定世界书 `<主世界书>_备份_<旧版本号>`（0 Token）并干净切换新版 |
| **外部共享配置与日志缓存键** | `wuwa_v2_auto_update_disabled`、`wuwa_v2_silent_auto_changelog`、`wuwa_v2_cached_version_label`、`wuwa_v2_cached_changelog`、`wuwa_v2_cached_changelog_hash` | 与 `terminal`（关于角色卡）及 R2 Loader 共享配置和更新日志缓存 |
| **宿主广播事件** | `wuwa:worldbook-synced`、`wuwa:worldbook-sync-status`、`wuwa:sync-prefs-changed` | 统一走 `shared/contracts/events.js` 的 `WUWA_EVENTS` 常量与 `dispatchHostEvent` 派发 |

---

## 2. 核心功能与安全边界清单

1. **总控清单拉取与更新日志懒加载（`v2-beta/release-manifest.json`）**：
   - 超时控制（8s）+ 1 次轻量重试（500ms 退避）+ `cache: 'no-store'`；网络异常时静默降级。
   - 更新日志唯一真源为根目录 `changelog.md`：优先读取清单顶层 `changelog`，若缺失且存在 `changelogUrl` 时仅在需要弹窗或打开「更新日志」时按需拉取并配合 `changelogHash` 缓存。
   - 手动检查时并行拉取 `scripts/manifest.json`（5s 窗口优先复用 `hostWin.__wuwaV2ManifestFetch`）与 `release-manifest.json`。
2. **全量官方正则静默同步（`core/regex-sync.js`）**：
   - 补齐切卡前后双锁（`getCurrentCharIdentity` + `isSameCharIdentity`），下载中途或写入前切卡立即中止。
   - `isSameRegexCore` 完整对比核心字段，含 `source.slash_command`、`source.world_info` 与 `trim_strings` 数组。
   - **硬铁律**：100% 保留玩家本地已有的 `enabled` 开关状态与未列入 `removed` 的自建正则。
3. **全量官方酒馆助手脚本树同步（`core/script-tree-sync.js`）**：
   - 执行切卡双锁与角色隔离缓存校验，按官方固定 UUID（及 `name` 兜底）增量新增/更新受管脚本并清理 `removed` 废弃脚本，100% 保留玩家开关、`data` 与自建脚本/文件夹。
4. **6 个 R2 Loader 并发热重载与自身交接优化（`core/script-hot-sync.js` & `core/prefs-handoff.js`）**：
   - 联动全部 6 个 R2 Loader（`var_schema`、`plot_logic`、`worldbook_ctrl`、`feixun`、`status_bar`、`sync_hub`），非自身脚本使用 `Promise.allSettled` 并发检查与更新。
   - `sync_hub` 自身热重载时通过 `handoffState` 传递 `phase: 'worldbook-only'`，新实例接管后跳过已完成的脚本/脚本树/正则同步，直接进入世界书检查与结果汇总。
5. **主世界书双编码解码与整本替换（`core/codec-verify.js` & `core/worldbook-sync.js`）**：
   - 同时支持 `wuwa-gzip-xor-v2`（二进制 `ArrayBuffer` → 原地 XOR → `DecompressionStream('gzip')` → 直接对解压 `Uint8Array` 计算 SHA-256，零拷贝低内存）与 `wuwa-b64-xor-v1`（原地 XOR + 直接对 `Uint8Array` 计算 SHA-256），按清单 `codec` / `encoding` 字段自动路由。
   - 健康条目阈值与云端 `entryCount` 动态联动（`Math.max(50, Math.floor((entryCount || 200) * 0.5))`）；下载前、写入前与绑定前均执行切卡校验；完成后调用 `createOrReplaceWorldbook` / `rebindCharWorldbooks` 并派发 `wuwa:worldbook-synced`。

---

## 3. 模块化文件划分（单文件全部 ≤ 350 行）

- `data/constants.js`：R2 隔离前缀路径、存储键名、双编解码方案与超时/重试常量
- `core/host-env.js`：宿主环境、共享互斥锁、角色隔离存储、摘要计算、角色身份双锁与标准宿主事件派发
- `core/tavern-api.js`：TavernHelper 正则/脚本树/世界书 API 与原生确认/更新日志弹窗封装
- `core/host-bridge.js`：兼容重导出桶（供存量单测过渡引用）
- `core/codec-verify.js`：带 1 次重试的文本/JSON/二进制 fetch、双模 SHA-256 校验、`v1`/`v2` 世界书解码与版本印章提取
- `core/regex-sync.js`：全量官方正则切卡双锁增量同步器（角色隔离缓存 + 完整核心字段对比）
- `core/script-tree-sync.js`：全量官方脚本树切卡双锁增量同步与按废弃名单精准清理器
- `core/script-hot-sync.js`：旧版脚本按钮清理（切卡锁）与 6 个 R2 Loader 并发热重载
- `core/worldbook-sync.js`：世界书版本比对、动态健康阈值、防切卡双锁与整本替换器
- `core/prefs-handoff.js`：自动更新/日志偏好、更新日志懒加载缓存与 `worldbook-only` 热重载交接
- `ui/popup-html.js`：更新日志与红框备份警告弹窗纯 HTML 渲染（零内联事件）
- `index.js`：运行时单例挂载（`DisposableStore` + `bindRuntimeUnload`）、按钮绑定与检查流程编排

---

## 4. 验收核验清单与关联单测

- [x] **[V1]** 新导最新角色卡时，本地世界书印章 `localBuild === cloud.build`，进卡不误弹世界书更新框
- [x] **[V2]** 当云端 `build` 升高时自动弹出更新公告与红框备份警告；点「暂不更新」后同卡同版本不再重复弹窗；多副本卡/重导旧卡不误跳过正则与脚本树同步
- [x] **[V3]** 点「确认替换」后成功兼容 `wuwa-gzip-xor-v2` 与 `wuwa-b64-xor-v1` 解码并整本替换世界书，`plot-logic` 自动刷新 `WuWaShared.STORY_MAP`
- [x] **[V4]** 正则更新时玩家本地手动切换的 `enabled` 开关与玩家自建正则 100% 保持不变；`source.slash_command`、`source.world_info`、`trim_strings` 变更可被准确识别
- [x] **[V5]** 异步拉取/下载中途切换角色卡时触发后置角色锁，安全中止正则、脚本按钮与世界书覆盖
- [x] **[V6]** `sync_hub` 自身热重载后按 `phase: 'worldbook-only'` 接管，不重复拉取与同步脚本/正则

**关联单测**：
- `src_v2/tests/migration-v1-v2.test.mjs`
- `src_v2/tests/pr-audit-fixes.test.mjs`
- `src_v2/tests/ui-p1-fixes.test.mjs`（仅按区段切片阅读同步/正则/热更相关用例）
