# `worldbook-ctrl`（世界书控制）— 功能契约、模块映射与等价重构验收清单

> **重构阶段状态**：`Phase 1 纯结构等价拆解进行中`
> **对应正式版基准文件**：
> 1. `scripts_src/worldbook_ctrl/src/00-config-state.js`（1067 行）
> 2. `scripts_src/worldbook_ctrl/src/01-scan-engine.js`（1102 行）
> 3. `scripts_src/worldbook_ctrl/src/02-ui-panel.js`（1243 行）
> 4. `scripts_src/worldbook_ctrl/src/03-other-entries.js`（937 行）
> **对应卡片脚本配置**：`tavern_sync/.../脚本/世界书控制.js`（R2 热更新 `VERIFY_TOKEN = 'SWITCHER_CONFIG'`，防盗哨兵 `[834守望]` 实例 `WC`，按钮 `🌊 WuWa 世界书控制`）

---

## 1. 跨模块契约、存储键与宿主接口（100% 锁死，严禁改名）

| 类别 | 键名 / 接口 | 源码出处 | 详细说明与重构铁律 |
|---|---|---|---|
| **全局配置与热更校验标识** | `SWITCHER_CONFIG` | `00-config-state.js` L22-L42, `manifest.json` L5 | 挂载到 `globalThis` / `window` / `parent` / `top`（已在 `registry.js` 登记）；同时供开场白正则 `regex-opening` 环境自检 `worldctrl` 探测与 R2 加载器 `VERIFY_TOKEN` 校验 |
| **实时监控悬浮窗 DOM** | `#wb-float-monitor` | `02-ui-panel.js` L44 | 挂载于酒馆主文档 `body`；开场白正则环境自检亦探测 `#wb-float-monitor` |
| **主控制面板 DOM** | `#wb-switcher-panel` | `02-ui-panel.js` L307 | 挂载于酒馆主文档 `body`，含 `👥 角色`、`✍️ 剧情`、`🎬 梗概`、`📖 条目` 四大标签页 |
| **本地面板设置** | `localStorage['wuwa_wb_v4_0_settings']` | `00-config-state.js` L24, `02-ui-panel.js` L1199-L1216 | JSON 存储 `{ autoMode, floatVisible, floatPos, simpTradMode, floatSizeMode }` |
| **新手教程已读标记** | `localStorage['wuwa_wb_v4_0_tutorial_seen']` | `02-ui-panel.js` L545 | 首次打开控制面板 500ms 后弹出 `TUTORIAL_TEXT` 并写入 `'1'` |
| **全局变量（UI 外观与简繁）** | `wuwa_wb_ui_dark`, `wuwa_wb_ui_size`, `wuwa_wb_simp_trad` | `00-config-state.js` L60-L123 | 分别存储悬浮窗深浅色（默认 `true`）、大小模式（`'large' \| 'small'`）、赛博简繁模式（`'simp' \| 'trad'`） |
| **全局变量（MVU 简约镜像）** | `statusBarSettings.minimalMode` | `00-config-state.js` L126-L134, L629-L674 | **只读镜像**（由状态栏/开场白写入）；每 6s 心跳核对世界书 `[默认]`/`[精简]` 条目，不一致时自动互斥切换 |
| **全局变量（蓝灯记忆）** | `wuwa_auto_blue_uids`, `wuwa_manual_blue_uids` | `00-config-state.js` L137-L157 | 分别持久化脚本根据 `剧情显示` 自动升级为 `constant` 的条目 UID 与用户手动设为常驻蓝灯的条目 UID |
| **跨包联动桥与聊天变量** | `WUWA_WB_CTRL`、`wuwa_temp_jump_blue`、`wuwa:wb-temp-summaries-changed` | `core/jump-summary-bridge.js`、`core/state.js`、`index.js` | 挂载冻结 API 对象 `{ activateTempJumpSummaries, clearTempJumpSummaries, getTempJumpSummaryState }`（`teardown()` 安全清理）；将临时抬升梗概蓝灯状态持久化至聊天变量 `wuwa_temp_jump_blue` 并在激活/恢复时向宿主派发事件 |
| **全局变量（Pro 队列与淘汰）** | `wuwa_max_pro_count`, `wuwa_pinned_chars`, `wuwa_manual_pro_chars`, `wuwa_temp_lite_chars`, `wuwa_manual_pro_seen_present`, `wuwa_temp_lite_seen_present`, `wuwa_next_event_seen`, `wuwa_next_event_evicted_at` | `00-config-state.js` L368-L379, `01-scan-engine.js` L19-L42, L430-L550 | 完整驱动 Pro/Lite 惰性淘汰队列、手动 Pro 离场降级、暂时 Lite 离场解锁与下一事件节点 3 分钟宽限期（空数组/空对象使用 `_.unset` 彻底删除防深合并残留，且 `nextEvent` 快照无变化时跳过写盘） |
| **聊天与楼层变量读取** | `chat.主角档案.模式`, `message(-1).stat_data.{剧情显示, 即将进行的下一个事件节点, 女性角色, NPC漂泊者.是否存在}`, `getChatMessages(-1)` | `00-config-state.js` L201-L224, L1036-L1055, `01-scan-engine.js` L44-L51, L716-L746 | 读取角色在场状态、好感度、自定义漂泊者屏蔽判定、0 楼强制同步与剧情/梗概激活扫描文本 |
| **世界书串行写队列** | `wbWriteQueue` → `updateWorldbookWith(book, updater, { render: 'immediate' })` | `01-scan-engine.js` L857-L903 | 所有自动心跳合并写与手动/防抖写统一串行排队，杜绝并发深克隆导致更新丢失或内存峰值 |
| **酒馆助手脚本按钮** | `📚 世界书控制` | `02-ui-panel.js` L1221-L1234 | `replaceScriptButtons` / `appendInexistentScriptButtons` + `eventOn(getButtonEvent(...))` 切换 `#wb-switcher-panel` 显隐 |
| **防盗隐藏过滤与哨兵** | `834.194` 隐藏过滤 + `[834守望]` 实例 `WC` | `03-other-entries.js` L294, L854, L905, L924; `manifest.json` L13 | `📖 条目` 标签页自动隐藏含 `834.194` 的毒饵条目并在 Token 预估时剥离其 EJS 块；构建阶段由 `build.mjs` 自动注入 `WC` 哨兵 |

---

## 2. 核心业务逻辑与特判分支清单（逐条复刻，零删减）

1. **三级优先级 Pro/Lite 扫描引擎（`core/pro-queue-engine.js`）**：
   - **优先级 1（开场指令接管 `logicScanInput`）**：检测 `#send_textarea` 含 `[系统指令：生成开场剧情]` 时立即清空手动 Pro、暂时 Lite、已见在场与下一节点历史，置 `inputOverrideActive = true` 阻止变量扫描；提取 `5. 互动角色：` 名单直接开启对应角色 Pro（不受 `maxProCount` 限制，跳过 `shouldAbortChange` 全灭拦截）；输入框清空后自动释放 `inputOverrideActive`。
   - **优先级 2（0 楼强制同步 `logicScanFloorZero`）**：最新消息 `message_id === 0` 且存在在场女性角色时，清空队列并仅开启在场角色 Pro（永久 Pro `isPinned` 不干预）。
   - **优先级 3（常规环境在场队列 `logicScanContext`）**：
     - **自定义漂泊者屏蔽**：当 `chat.主角档案.模式 === '自定义漂泊者'` 且 `NPC漂泊者.是否存在 === false`（3s 缓存）时，强制关闭漂泊者 Pro/Lite 配对词条；
     - **双关跳过**：Pro 与 Lite 均被用户在「条目」页手动关闭的角色，自动扫描完全跳过不自动开启；
     - **七类优先级池**：`pinned`（永久 Pro，不占名额）> `manualPro`（LIFO 占名额，经历在场→离场后自动降级）> 合并候选池（`autoCandidate` 在场优先 > `nextEventCandidate` 下一节点预告，同级按好感度降序、同名 A→Z 保留 Z→A 淘汰；若下一节点命中漂泊者且 `NPC漂泊者.是否存在 === false` 则拒绝匹配）> `absentSticky`（不在场粘性 Pro）> `evictedNextEvent`（预告消失后给予 `3 分钟` 宽限期，超时未登场强制打入 `absentLite`）> `tempLite`（手动降级在场角色，经历在场→离场后自动解除）> `absentLite`；
     - **防全灭与防关置顶保护（`shouldAbortChange`）**：严禁自动关闭 `isPinned` 角色；当前非置顶 Pro 数 `> 0` 且变更后将变为 `0` 时自动拦截忽略。
2. **剧情（✍️）与梗概（🎬️）四态激活与自动/临时蓝灯（`core/worldbook-ops.js`、`core/blue-strategy-sync.js`、`core/jump-summary-bridge.js`）**：
   - 四态判定：`manualBlue`（🔵常驻，用户手动锁定）> `tempBlue`（🔷临时，跨版本跳转跳过梗概临时抬升，受保护不被自动降绿，过完指定轮次 `currentDepth >= expireAtDepth` 或手动调用 `clearTempJumpSummaries` 后自动恢复 `selective`）> `autoBlue`（🔷自动，`剧情显示` 命中关键词，按 stories 优先 + 名称排序仅保留唯一 1 条写回 `constant`，失配或关闭自动模式时自动降回 `selective`）> `green`（⚡绿灯，`剧情显示 + 即将进行的下一个事件节点` 命中关键词）；
   - 首次启动执行 `cleanupResidualAutoBlue`（修复旧版漏传 `roundWb` 形参隐患）：将不在 `manualBlueUids` 与 `tempJumpBlue.uids` 中却残留 `constant` 的当前简繁模式剧情/梗概词条降回 `selective`。
3. **赛博简繁同步与 MVU 简约/默认同步（每 6s 低频共享世界书快照）**：
   - 简繁模式以「`術語糾正`」词条 `enabled` 为世界书真实状态 ground truth（开=繁，关=简），与 `SWITCHER_STATE.simpTradMode` 不一致时自动全量修正（含开关「游戏术语表/術語表/術語糾正」）；
   - MVU 模式读取全局 `statusBarSettings.minimalMode`，确保 `[默认]` 与 `[精简]` 词条严格互斥。
4. **角色处女/非处女设定批量与单条改写（`applyVirginUpdate`）**：
   - 仅对 Pro 与 Lite 正文均包含 `处女` 的角色显示 🌸/👠 按钮及全员按钮，精确替换 `非处女` ↔ `(?<!非)处女`。
5. **📖 条目分类树与干跑触发检测（`core/other-classifier.js` + `ui/other-entries-tab.js`）**：
   - 首码点 emoji 识别（自动补 `\uFE0F` 彩色显示，兼容 VS16/ZWJ），支持 13 个一级分类（含合并 Pro/Lite 的 `♀️ 女性角色` / `♂️ 男性角色`）与按剧情顺序排列的二级地区折叠双列网格；
   - 单条与二级分组开关采用乐观 UI 更新 + `3 秒` 防抖合并写入（失败自动回滚；角色条目开启时仅开 Lite/plain，关闭时 Pro/Lite 全关并提示不会被自动扫描触发）；
   - 「🧪 检测触发」通过 `ctx.getWorldInfoPrompt`（10s 超时）采集 `world_info_activated` 真实触发 UID，并通过 `ctx.generate('normal', {}, true)`（15s 超时）或 `fastEstimate` + `SillyTavern.getTokenCountAsync` 估算 Token 数，自动展开命中分组。

---

## 3. 模块化拆分蓝图（18 个高内聚源码文件，全部 120 ~ 360 行）

1. `data/config.js`：`SWITCHER_CONFIG`（含全局契约挂载）、`OTHER_ENTRIES_CONFIG`、教程/简繁确认弹窗文案、深浅色悬浮窗色板。
2. `core/host-env.js`：宿主窗口与沙盒 `$` 获取、jQuery UI Draggable 按需加载、变量/世界书/消息 API 安全封装、`wbWriteQueue` 世界书串行写队列。
3. `core/state.js`：`SWITCHER_STATE`、`OTHER_ENTRIES_STATE`、运行态队列标志、UI 刷新钩子注册、`localStorage` 与全局变量读写器。
4. `core/entry-scanner.js`：词条名称/标签解析器、上下文读取、剧情/梗概三态激活判定、`scanAndPairEntries`、自定义漂泊者屏蔽与 `shouldAbortChange` 守卫。
5. `core/worldbook-ops.js`：世界书 `enabled`/`strategy` 写入与轮末合并提交、简繁切换与校准、MVU 简约/默认切换与校准、处女设定改写、永久 Pro 切换。
6. `core/blue-strategy-sync.js`：残留自动蓝灯清理、自动蓝灯唯一命中升级/降级同步与手动常驻蓝灯切换。
7. `core/pro-scan-overrides.js`：在场状态匹配辅助、优先级 1 开场指令接管 `logicScanInput`、优先级 2 首层强制同步 `logicScanFloorZero`。
8. `core/pro-queue-engine.js`：优先级 3 七类队列式在场淘汰引擎 `logicScanContext`（含 3 分钟宽限期与离场解锁）。
9. `core/master-loop.js`：3s 主心跳 `masterLoop`、自动模式关闭清理 `turnOffAutoModeCleanup`、悬浮窗脏检查刷新 `floatScanAndRefresh`。
10. `core/other-classifier.js`：Emoji 首码点分类器、VS16 彩色补齐、角色 Pro/Lite 合并与 `834.194` 隐藏条目过滤。
11. `core/other-dryrun-queue.js`：3s 防抖合并写队列（含失败回滚）、世界书干跑触发检测与 Token 预估。
12. `ui/float-monitor.js`：`#wb-float-monitor` 视口越界夹紧、深浅色/1x·1.5x 缩放渲染、拖拽保存、Pro 展开/收起与销毁清理。
13. `ui/panel-tab-chars.js`：`👥 角色` 标签页全局栏、列表渲染与手动 Pro/Lite 队列交互。
14. `ui/panel-tab-stories.js`：`✍️ 剧情` 与 `🎬 梗概` 标签页全局栏、列表渲染与蓝绿灯策略切换。
15. `ui/other-entries-tab.js`：`📖 条目` 标签页固定顶栏与两级折叠双列分类树渲染。
16. `ui/other-entries-events.js`：`📖 条目` 标签页即时 DOM 搜索过滤、分组全开/全关、单条乐观开关与检测按钮交互。
17. `ui/switcher-panel.js`：`#wb-switcher-panel` 主框架、简繁切换、自动模式/悬浮窗/上限设置/新手教程与标签页路由。
18. `core/jump-summary-bridge.js`：跨版本跳转临时梗概蓝灯激活/恢复/到期回收与 `WUWA_WB_CTRL` 宿主契约发布。
19. `index.js`：入口装配、`mountSingletonRuntime('worldbook-ctrl', ...)` 幂等 `teardown` 热重载清理、酒馆脚本按钮挂载与 3s 心跳启动。

---

## 4. 真机联调验收清单

- [ ] **[V1]** 启动与环境自检：加载卡片无报错，开场白环境自检中「世界书控制 (`#wb-float-monitor` / `SWITCHER_CONFIG`)」绿灯就绪，酒馆脚本按钮区显示「🌊 WuWa 世界书控制」
- [ ] **[V2]** 实时监控悬浮窗：`#wb-float-monitor` 正常显示 `🟢 Pro`（超 4 项支持展开/收起）、`✍️ 剧情`、`🎬 梗概` 及 🔵/🔷/⚡ 图标；🌙/☀️ 深浅色、📏/📐 1.5x/1x 缩放、拖拽记忆、窗口缩放夹紧与 ✕ 关闭均正常
- [ ] **[V3]** 角色页与自动队列：`👥 角色` 列表显示 ⭐ 置顶、🌸/👠 处女切换、Pro/Lite 状态；自动模式下受 `⚙️` 上限约束（置顶不占名额、手动 Pro 占名额、手动 Lite 离场前锁定、自动模式下拦截「全部 Pro/全部 Lite」）
- [ ] **[V4]** 剧情页与梗概页：`✍️ 剧情` 与 `🎬 梗概` 正常显示激活高亮，点击策略按钮可在 `🔵常驻` 与自动（`🔷自动`/`🟢触`）间切换，且 `剧情显示` 命中条目自动升为唯一 `🔷自动` 蓝灯
- [ ] **[V5]** 赛博简繁与 MVU 简约联动：右上角「🌙赛博：简 / 🌙電馭：繁」弹窗确认后正确切换简繁词条与游戏术语表；在状态栏切换「MVU变量简约模式」后 6s 内自动同步 `[默认]`/`[精简]` 世界书条目
- [ ] **[V6]** 条目页与干跑检测：`📖 条目` 两级分类折叠、搜索框即时筛选、单条/分组全开全关（3s 防抖保存，角色条目默认只开 Lite）、毒饵条目 `834.194` 自动隐藏、「🧪 检测触发」真实干跑高亮与 Token 预估均正常
- [ ] **[V7]** 热重载无残留：重新加载脚本或切换卡片时，旧定时器、窗口 resize 监听与旧 DOM 面板被 `teardown()` 干净销毁，无重复心跳
