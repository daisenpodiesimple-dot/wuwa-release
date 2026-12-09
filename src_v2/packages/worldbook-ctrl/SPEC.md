# `worldbook-ctrl`（世界书控制）— 功能契约、模块架构与验收清单

> **开发速查路由与运行态快照**：见 [INDEX.md](./INDEX.md)（Zone A 意图路由/37 项 `data-action`/红线 + Zone B 自动符号行号表）。
> **当前版本**：`4.0.3-v2.1`（V2 模块化标准架构 + 事件驱动/零冗余读盘优化版）
> **对应卡片脚本配置**：角色卡 `脚本/世界书控制.js`（R2 热更新 `VERIFY_TOKEN = 'SWITCHER_CONFIG'`，防盗哨兵 `[834守望]` 实例 `WC`，按钮 `📚 世界书控制`，静默启动）

---

## 1. 跨模块契约、存储键与宿主接口（100% 锁死，严禁改名）

| 类别 | 键名 / 接口 | 源码出处 | 说明 |
|---|---|---|---|
| **全局配置与热更校验标识** | `SWITCHER_CONFIG` | `data/config.js`、`registry.js` | 通过 `publishGlobalContract(ALLOWED_GLOBAL_KEYS.SWITCHER_CONFIG, SWITCHER_CONFIG)` 挂载（`teardown()` 配对卸载）；供开场白环境自检与 R2 `verifyToken` 校验 |
| **跨包联动桥** | `WUWA_WB_CTRL` | `core/jump-summary-bridge.js` | 冻结接口 `{ activateTempJumpSummaries, clearTempJumpSummaries, getTempJumpSummaryState }`，供 `plot-logic` 跨版本跳转联动；`teardown()` 通过 `unpublishGlobalContract` 安全卸载 |
| **自定义宿主事件** | `wuwa:worldbook-synced` / `wuwa:wb-temp-summaries-changed` | `shared/contracts/events.js` | 监听 `WUWA_EVENTS.WORLDBOOK_SYNCED` 触发状态机；派发 `WUWA_EVENTS.WB_TEMP_SUMMARIES_CHANGED` 同步临时梗概蓝灯状态 |
| **实时监控悬浮窗 DOM** | `#wb-float-monitor` | `ui/float-monitor.js` | 挂载于宿主 `body`（原生 Pointer Events 拖拽、深浅色与 1x/1.5x 缩放）；开场白环境自检探测锚点 |
| **主控制面板 DOM** | `#wb-switcher-panel` | `ui/switcher-panel.js` | 挂载于宿主 `body`，含 `👥 角色`、`✍️ 剧情`、`🎬 梗概`、`📖 条目` 四大标签页 |
| **酒馆脚本按钮** | `📚 世界书控制` | `package.meta.json`、`index.js` | `replaceScriptButtons` / `appendInexistentScriptButtons` + `listenTavernEvent` 切换 `#wb-switcher-panel` |
| **本地面板设置** | `localStorage['wuwa_wb_v4_0_settings']`、`localStorage['wuwa_wb_v4_0_tutorial_seen']` | `core/state.js`、`ui/switcher-panel.js` | 通过 `shared/bridge/host.js` 读写 `{ autoMode, floatVisible, floatPos, simpTradMode, floatSizeMode }` 与教程已读标记 |
| **TavernHelper 全局变量** | `wuwa_wb_ui_dark`, `wuwa_wb_ui_size`, `wuwa_wb_simp_trad`, `wuwa_auto_blue_uids`, `wuwa_manual_blue_uids`, `wuwa_max_pro_count`, `wuwa_pinned_chars`, `wuwa_manual_pro_chars`, `wuwa_temp_lite_chars`, `wuwa_manual_pro_seen_present`, `wuwa_temp_lite_seen_present`, `wuwa_next_event_seen`, `wuwa_next_event_evicted_at` | `core/state.js`、`core/pro-queue-engine.js` | 持久化外观、蓝灯记忆与 Pro/Lite 惰性淘汰队列；空数组/空对象使用 `unsetByPath` 清理防深合并残留 |
| **全局变量（只读镜像）** | `statusBarSettings.minimalMode` | `core/state.js`、`core/worldbook-ops.js` | 由 `status-bar` / `regex-opening` 写入，同步世界书 `[默认]`/`[精简]` 条目严格互斥 |
| **聊天与楼层变量** | `chat.wuwa_temp_jump_blue`（读写）、`chat.主角档案.模式`（只读）、`message(-1).stat_data.{剧情.剧情显示, 剧情.主线进度.下一节点, 角色.<name>.是否在场, 角色.<name>.对主角关系.好感度, 世界.NPC漂泊者.是否存在}` | `core/state.js`、`core/entry-scanner.js`、`core/pro-queue-engine.js` | 读取 V2 路径下的角色在场状态、好感度、自定义漂泊者屏蔽判定、0 楼强制同步与剧情/梗概激活文本 |
| **世界书串行写队列** | `enqueueWorldbookWrite` → `updateWorldbookWith(book, updater, { render: 'immediate' })` | `shared/bridge/tavern-api.js`、`core/worldbook-ops.js` | 跨包统一串行写队列；单轮 `masterLoop` 将 `roundWb.enables` 与 `roundWb.strategies` 合并单次提交 |
| **防盗隐藏过滤与哨兵** | `834.194` 隐藏过滤 + `[834守望]` 实例 `WC` | `core/other-classifier.js`、`core/other-dryrun-queue.js` | `📖 条目` 页隐藏毒饵条目并在 Token 估算时剥离其 EJS 块；构建阶段注入 `WC` 哨兵 |

---

## 2. 核心业务逻辑与调度机制

1. **事件驱动 + 低频兜底调度（`index.js` + `core/master-loop.js`）**：
   - `masterLoop()` 具备防重入互斥锁（`isLoopRunning` + `pendingRerun`）及页面不可见守卫（`document.hidden === true` 跳过，`visibilitychange` 恢复时补跑）；
   - 订阅 `MESSAGE_RECEIVED`/`MESSAGE_SENT`/`MESSAGE_SWIPED`/`MESSAGE_UPDATED`/`MESSAGE_DELETED`（250ms 防抖）、`wuwa:worldbook-synced`、`#send_textarea` `input` 委托监听及 6000ms 低频兜底心跳；
   - 单轮开头仅读 1 次 `getMessageVars(-1)` 与 1 次 `getGlobalVars()` 构成 `roundCtx` 透传全链路，周期简繁/MVU 校对每 6s 复用同份世界书快照；`CHAT_CHANGED` 时清空全部瞬态缓存并重载 `wuwa_temp_jump_blue`。
2. **三级优先级 Pro/Lite 扫描引擎（`core/pro-scan-overrides.js` + `core/pro-queue-engine.js`）**：
   - **优先级 1（开场指令接管 `logicScanInput`）**：仅在首次进入开场覆盖态或互动角色列表变化时清空队列全局变量并写盘，命中 `lastInputMemory` 直接短路；
   - **优先级 2（0 楼强制同步 `logicScanFloorZero`）**：仅当全局队列非空或角色开关需变更时写入，避免空闲 0 楼重复写盘；
   - **优先级 3（常规队列 `logicScanContext`）**：七类优先级池（`pinned` > `manualPro` > 合并候选池 > `absentSticky` > `evictedNextEvent` 3 分钟宽限期 > `tempLite` > `absentLite`），合并单次 `updateGlobalVars` 提交，并经过 `shouldAbortChange` 防全灭/防关置顶保护；全链路使用 `isValidUid` 放行 `uid === 0`。
3. **剧情（✍️）与梗概（🎬️）四态激活与自动/临时蓝灯（`core/entry-scanner.js`、`core/blue-strategy-sync.js`、`core/jump-summary-bridge.js`）**：
   - 四态判定：`manualBlue`（🔵常驻）> `tempBlue`（🔷临时）> `autoBlue`（🔷自动）> `green`（⚡绿灯，统一数字边界匹配）；
   - `cleanupResidualAutoBlue` 与 `syncAutoBlueStrategies` 均写入 `roundWb.strategies`，连同角色开关在 `flushRoundWorldbookPatch` 单次提交；跨版本跳转 `activateTempJumpSummaries` 将同书降绿与升蓝合并单次写入。
4. **📖 条目分类树与干跑触发检测（`core/other-classifier.js` + `core/other-dryrun-queue.js`）**：
   - `OTHER_ENTRIES_STATE` 仅存轻量元数据（不常驻大文本 `content`，干跑快速估算按需读取），建立 `entryByUid`/`classifiedByUid`/`uidToClassifiedItem` Map 索引消除 `O(N²)`；
   - 干跑估算修复近 8 条消息区间拉取（`${startId}-${lastId}`）并清理 `Promise.race` 超时定时器；搜索框 120ms 防抖；面板关闭与 `async teardown()` 均清理容器、等待挂起写队列完成并释放所有 `DisposableStore` 资源。

---

## 3. 模块清单

| 目录 | 文件 | 核心职责 |
|---|---|---|
| 入口 | `index.js` | `mountSingletonRuntime`、事件与 6s 心跳调度、`async teardown()` |
| 配置 | `data/config.js`、`data/styles.js` | `SWITCHER_CONFIG` 契约发布/卸载、分类配置、色板、共享 `<style id="wuwa-wb-styles">` |
| 核心 | `core/host-env.js` | 宿主桥接薄层（复用 `shared/bridge` 与 `shared/utils`） |
| 核心 | `core/state.js` | 运行态单例、一次性全局配置加载、UID 索引、`DisposableStore` 定时调度 |
| 核心 | `core/entry-meta.js`、`core/jump-selector.js`、`core/wuwa-meta.js` | 标题标签解析（复用 `shared/contracts/companion.js`）、统一简繁正则与跳转蓝灯匹配 |
| 核心 | `core/entry-scanner.js` | 支持缓存复用的词条配对扫描、数字边界匹配、四态激活与防全灭守卫 |
| 核心 | `core/worldbook-ops.js`、`core/blue-strategy-sync.js`、`core/jump-summary-bridge.js` | 合并世界书提交、简繁/MVU 同步、处女改写、置顶、自动/手动/临时蓝灯 |
| 核心 | `core/pro-scan-overrides.js`、`core/pro-queue-engine.js`、`core/master-loop.js` | 三级 Pro/Lite 调度与防重入主循环 |
| 核心 | `core/other-classifier.js`、`core/other-dryrun-queue.js` | Emoji 分类树、3s 防抖合并写队列、干跑检测与 Token 预估 |
| UI | `ui/float-monitor.js`、`ui/switcher-panel.js`、`ui/panel-tab-chars.js`、`ui/panel-tab-stories.js`、`ui/other-entries-tab.js`、`ui/other-entries-events.js` | 批量 HTML 拼接渲染、根容器 `data-action` 委托与防抖搜索 |

---

## 4. 关联单测

- `src_v2/tests/jump-handoff-wb.test.mjs`：跨版本/跨幕跳转临时梗概蓝灯匹配、激活与过期清理校验。
- `src_v2/tests/side-gating-force-advance.test.mjs`：支线门禁、强制推进与世界书状态机联动校验。
