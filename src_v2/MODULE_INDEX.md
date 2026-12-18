# src_v2/MODULE_INDEX.md — 跨包契约大地图（L1）

> 仅改跨包/`shared/`/事件/存储或查单测时读；单包详情走 [INDEX.md](./INDEX.md) → 各包 `INDEX.md`。`🔒` 仅向后兼容扩展。

## 1. 包拓扑（9 包：6 脚本 + 3 正则）

| 包名 | 类型 | `verifyToken` / 产物 | 核心职责 |
|---|---|---|---|
| `var-schema` | script | `__wuwa_varstruct_loaded__` | `变量结构.js`：Zod Schema 与 V1 迁移 |
| `plot-logic` | script | `calculateStoryLogic` | `剧情逻辑.js`：`STORY_MAP`、状态机与行迹 |
| `worldbook-ctrl` | script | `SWITCHER_CONFIG` | `世界书控制.js`：绿蓝灯、Pro/Lite 队列 |
| `status-bar` | script | `__WUWA_STATUS_BAR_READY__` | `状态栏.js`：状态栏、立绘池与 MVU 编辑 |
| `terminal` | script | `FEIXUN_DB` | `飞讯.js`：终端整合包，见 [terminal/INDEX.md](./packages/terminal/INDEX.md) |
| `sync-hub` | script | `__WUWA_V2_SYNC_HUB__` | `云端同步.js`：热更、23 正则与世界书同步 |
| `regex-cover` | regex | `[封面]鸣潮封面.txt` | Swipe 0 封面、6 项自检与开局入口 |
| `regex-opening` | regex | `[开场白]鸣潮开场.txt` | Swipe 1 开局大厅、16 预设与 AI 生成 |
| `regex-feixun-phone` | regex | `[美化]飞讯记录小手机.txt` | `<feixun_log>` 解析与折叠小手机 |

## 2. `src_v2/shared/` 公共底座（25 文件）

| 文件 | 核心导出 |
|---|---|
| `shared/bridge/host.js` `🔒` | `getHostWindow, readStorageJson, writeStorageJson, mountSingletonRuntime, publishGlobalContract` (+5) |
| `shared/bridge/lifecycle.js` | `listenTavernEvent, bindRuntimeUnload, hostRaf, hostCancelRaf` |
| `shared/bridge/tavern-api.js` | `getHostDoc, resolveTavernFn, showHostToast, callHostPopup, getCurrentCharIdentity, isSameCharIdentity, enqueueWorldbookWrite` (+7) |
| `shared/utils/dom.js` `🔒` | `escHtml, asElement, isImgElement, DisposableStore` |
| `shared/utils/cdn-image.js` | `CDN_MIRRORS, resolveAssetUrl, buildAssetFallbackChain, attachImageRetryGuard` (+4) |
| `shared/utils/github-assets.js` | `GITHUB_ASSET_PROVIDERS, parseGithubAssetUrl, buildGithubAssetUrls, getGithubAssetProviders, ensureGithubAssetRouting, reportGithubAssetResult` |
| `shared/utils/github-asset-routing.js` | `createGithubAssetRouter`（后台测速、短期共享缓存与失败反馈） |
| `shared/utils/image-validation.js` | `validateImageSource, validateImageBlob`（原生解码与取消清理） |
| `shared/utils/common.js` | `cloneJsonSafe, getByPath, setByPath, unsetByPath, debounce, toSmartBool, normalizeVersion` (+1) |
| `shared/utils/panel-keyboard.js` | `canHandlePanelKeyboard`（非模态面板键盘归属与挂起态判定） |
| `shared/contracts/registry.js` `🔒` | `ALLOWED_GLOBAL_KEYS, ALLOWED_GLOBAL_KEY_SET, RESERVED_RUNTIME_BUCKETS` |
| `shared/contracts/actor-identity.js` | `ROVER_KEY_MALE, ROVER_KEY_FEMALE, ROVER_ROLE_TOKENS, YANGYANG_XUANLING_WEIGHT, normalizeActorBaseName, isRoverRoleToken, isRoverActorAlias, getRoverTokenGender, resolveRoverAvatarVariant, isYangyangXuanling` (+3) |
| `shared/contracts/events.js` | `WUWA_EVENTS, dispatchHostEvent, listenHostEvent` |
| `shared/contracts/quick-buttons.js` | `QUICK_ITEMS, quickPrefs, readQuickPrefs, quickNames, isQuickEmoji, removeLegacyQuickButton` |
| `shared/contracts/mvu-keys.js` `🔒` | `STATUS_BAR_GLOBAL_SETTINGS_KEY, CHAT_PROTAGONIST_PROFILE_KEY, markUserNpcRoverEdit, markUserIdentityEdit, markUserBondEdit, beginOracleMvuPatch, applyHostStoryLogic, writeMvuData` (+7) |
| `shared/contracts/companion.js` `🔒` | `BUILTIN_COMPANIONS, isCompanionCompleted, computeAutoCompletedCompanions` (+10) |
| `shared/contracts/economy-constants.js` `🔒` | `DEFAULT_SHELL_CREDITS, clampShellCredits, resolvePlayerShellCredits, formatShellCredits` (+2) |
| `shared/contracts/economy-icons.js` `🔒` | `SHELL_CREDIT_ICON_URL, renderShellCreditMonoSvg, renderShellCreditIconImg` |
| `shared/contracts/feixun-assets.js` `🔒` | `FX_EVENT_ASSETS_READY, FX_EVENT_PHONE_PREFS_CHANGED, FX_EVENT_APPEARANCE_REQUEST, getFeixunAssets` (+3) |
| `shared/contracts/feixun-log-format.js` `🔒` | `FX_PHOTO_TAG_RE, FX_LOCATION_TAG_RE, FX_TRANSFER_TAG_RE, FX_REDPACKET_TAG_RE, parseFeixunPhotoTag` (+14) |
| `shared/contracts/cg-gallery-api.js` `🔒` | `publishFeixunShared, publishCgGalleryGlobals, updateCgCharactersGlobal` |
| `shared/contracts/feixun-mainline.js` `🔒` | `publishFeixunMainlineBridge` |
| `shared/contracts/story-shared.js` `🔒` | `countStoryParts, publishWuWaShared, resolveActiveStoryMap, publishCalculateStoryLogic` |
| `shared/migration/feixun-time.js` `🔒` | `hasV1EraPrefix, migrateFeixunLogsTime, migrateFeixunSummariesTime` |
| `shared/migration/v1-to-v2.js` | `needsFullV1Migration, isV1StatData, hasLegacyV1TopKeys, migrateV1ToV2` (+2) |
| `shared/migration/v1-to-v2-helpers.js` | `V1_LEGACY_TOP_KEYS, normalizeSexStatus, normalizeInventory, buildAppearanceAndTacet, migrateCharacter` (+5) |
| `shared/migration/v2-domain-guard.js` | `V1_SIGNATURE_KEYS, hasV1SignatureKeys, hasSubstantiveV2Domains` |

## 3. 全局对象契约（`registry.js`，29 键）

| 全局键 | 提供 → 消费 | 契约摘要 |
|---|---|---|
| `__WUWA_V2_RUNTIME__` `🔒` | `host.js` → 脚本/封面 | `{ [pkg]: { teardown } }` + 保留桶 `terminalStoreKit`, `terminalSharedState`, `__syncHubLock` |
| `__WUWA_V2_SYNC_HUB__` `🔒` | `sync-hub` → 终端/封面 | `{ runSyncCheck, openChangelogViewer, isAutoUpdateEnabled, setAutoUpdateEnabled, getLatestVersionInfo }` (+2) |
| `__wuwaHotUpdateMeta`, `__wuwaHotUpdateCheckers`, `__wuwaV2ManifestFetch` `🔒` | Loader → `sync-hub` | 元信息表、热更钩子、`scripts/manifest.json` Promise |
| `__wuwa_varstruct_loaded__` `🔒` | `var-schema` → 开场 | `true`（Schema 就绪） |
| `WuWaShared`, `calculateStoryLogic` `🔒` | `plot-logic` → 多包 | `{ STORY_MAP, COMPANION_MAP, rawStoryText, isReady }`；`(statData)=>statData` |
| `__fxUserNpcEdit`, `__fxUserIdentityEdit`, `__fxUserBondEdit`, `__fxOraclePatchActive` `🔒` | `mvu-keys` → `plot-logic` | 前 3 个 `Date.now()` 锁；第 4 个 15s `{ tokens, expiresAt }` |
| `SWITCHER_CONFIG` `🔒`, `WUWA_WB_CTRL` | `worldbook-ctrl` → 封面/开场/剧情 | 面板配置；跨版本跳转蓝灯桥 |
| `__WUWA_STATUS_BAR_READY__` `🔒` | `status-bar` → 多包 | 状态栏就绪句柄 |
| `__FX_ASSETS__`, `FeixunShared`, `FeixunMainline` `🔒` | `terminal` → 小手机/封面/EJS | 资源器；`{ isReady, queueLength }`；`{ isEnabled, readContext, openThread }` |
| `openCGGallery`, `recordCGUnlock`, `cgSwitchImg`, `openCGFull`, `cgImgOnLoad`, `matchCGCharacter`, `__CG_CHARACTERS__` `🔒` | `terminal` → 开场/图卡 | CG 图鉴、解锁、切图/全屏/懒加载与角色匹配 |
| `__WUWA_SIMULATE_BROKEN_CDN__`, `__WUWA_ASSET_BASE_OVERRIDE__` | 调试/预览 → `cdn-image` | 模拟 CDN 失效；覆盖素材根路径 |
| `__WUWA_LOCAL_DEV_MODE__`, `__WUWA_LOCAL_OPENING__` | `sync-hub` → 开场/封面 | 本地测试卡模式开关；内置开场大厅与预设包（卸载清理） |

## 4. 跨包事件总线（`events.js` + `feixun-assets.js`）

| 事件名 | 派发 → 监听 | Payload / 约定 |
|---|---|---|
| `wuwa:mvu-updated` `🔒`, `wuwa:terminal` `🔒` | `terminal` ↔ `status-bar` | `{ stat_data, source }`；`cancelable` `{ tab }` |
| `wuwa:worldbook-synced`, `wuwa:worldbook-sync-status`, `wuwa:sync-prefs-changed` `🔒` | `sync-hub` → 多包 | 重扫；同步状态；偏好变更 |
| `wuwa:plot-open`, `wuwa:worldbook-open`, `wuwa:terminal-return`, `wuwa:v1-migrated`, `wuwa:wb-temp-summaries-changed` | `terminal`/`status-bar`/`worldbook-ctrl` ↔ `plot-logic` | `{ view, theme, returnToTerminal }`；`{ tab, theme, action, returnToTerminal }`；`{ from, returnTab }`；`{ stat_data }`；蓝灯变更 |
| `fx-assets-ready`, `fx-phone-prefs-changed`, `fx-phone-appearance-request`, `fx-phone-appearance-changed` `🔒` | `terminal` ↔ `regex-feixun-phone` | 就绪；`{ theme, defaultCollapsed }`；外观请求/变更 |

## 5. 共享持久化键与 MVU `stat_data` 域

| 域 | 键名 / 路径 / 库名 | 归属 / 红线 |
|---|---|---|
| LS 图片选路 | `wuwa.asset.routes.v1`, `wuwa.asset.routes.probing.v1` | `shared/utils/github-asset-routing.js`；6 小时结果与 60 秒测速租约 |
| LS 共享 `🔒` | `wuwa_v2_auto_update_disabled`, `wuwa_v2_silent_auto_changelog`, `wuwa_v2_cached_*`, `fx_phone_card_prefs`, `ww_agreement_accepted_v1` | 热更偏好与日志；小手机；封面+开场 |
| LS 私有 | `wuwa_v2_sync_*`, `wuwa_v2_declined_wb_build`; `wuwa_wb_v4_0_settings`; `wuwa.sb.float.*`; `~ww_theme*`, `~ww_music`, `ww_auto_unlock_companion_v1` | 同步/世界书/状态栏/开场（`terminal` 独占 `wuwa.feixun.appearance.v1`, `wuwa.feixun.desktop-position.v1`, `wuwa_radio_*`） |
| IDB `🔒` | `wuwaHotUpdateV2BetaDB`, `wuwaOpeningHallV2DB`, `portraitCacheDB`; `terminal` 独占：`feixunImgCacheDB`, `wuwa_cg_cache`, `feixunMomentsMediaDB`, `wuwa_radio_catalog_db` | 禁占 `terminal` 独占 4 库 |
| 变量 & MVU `🔒` | `global.statusBarSettings`, `global.wuwa_*`, `chat.主角档案`（`terminal` 独占 `fx_*`, `feixun_logs`, `cg_cheat_unlock`, `wuwa_radio_*`）；`stat_data`: `玩家.*`, `世界.*`, `所在地点`, `_storyState.*`, `剧情.*`, `指令.*`, `角色` | 多包共用路径，禁擅改结构 |
| 飞讯会话背景 | `terminal` 独占 `global.fx_chat_wallpapers`（`all` 为统一背景，`chat:<角色或群聊键>` 为单独设置） | 只存选择、图片直链和酒馆内图片路径，旧本机图片不自动上传 |

## 6. `src_v2/tests/` 单测路由（26 文件）

| 归属 | 文件名（`src_v2/tests/`） |
|---|---|
| `terminal` (13) | `terminal-ai-task.test.mjs`, `terminal-core-fixes.test.mjs`, `terminal-core-services.test.mjs`, `terminal-net-wb.test.mjs`, `terminal-perf-motion.test.mjs`, `terminal-perf-runtime.test.mjs`, `terminal-r3-seams.test.mjs`, `terminal-r3-social.test.mjs`, `terminal-radio-unification.test.mjs`, `terminal-regression.test.mjs`, `terminal-rover-custom-unlock.test.mjs`, `terminal-send-bounty.test.mjs`, `terminal-ui-kit.test.mjs` |
| `plot-logic` (4) | `catalog-synopses.test.mjs`, `plot-trail-ux.test.mjs`, `jump-handoff-wb.test.mjs`, `side-gating-force-advance.test.mjs` *(后 2 含 `worldbook-ctrl`)* |
| `status-bar` (2) | `statusbar-plot-entry.test.mjs`, `plot-trail-handoff-ui.test.mjs` (**⛔21.5k 禁全读**) |
| `var-schema`/`sync-hub` (3) | `migration-v1-v2.test.mjs`, `pr-audit-fixes.test.mjs`, `oracle-sidequest-adapt.test.mjs` |
| `regex-opening`/多包 (2) | `opening-companion-init.test.mjs`, `ui-p1-fixes.test.mjs` (**⛔40k+ 禁全读**) |
| 工具链 (2) | `index-gen.test.mjs`, `verify-gate.test.mjs` |
