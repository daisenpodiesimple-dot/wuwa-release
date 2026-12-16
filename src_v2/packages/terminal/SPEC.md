# SPEC.md — 「终端」（飞讯 + CG图鉴 + 先约电台整合版）V2 模块化架构与验收规范

> **AI 开发速查入口**：日常改码请先阅读 [INDEX.md](./INDEX.md) + 对应 1 张 `index/<domain>.md` 子域卡；底层 Services / UI Kit / 持久化完整契约见 [API_INDEX.md](./API_INDEX.md)。  
> **包路径**：`src_v2/packages/terminal/`  
> 手机应用桌面支持自定义图片包。参见[添加图标风格](./APP_ICON_PACKS.md)。
> **构建产物**：
> - 云端热更包：`dist_r2/v2-beta/scripts/feixun.<hash>.js` + `dist_r2/v2-beta/scripts/manifest.json`
> - 本地调试与加载壳：`dist_card/debug/feixun.bundle.js` + `dist_card/loaders/feixun.loader.js` → 本地同步 `脚本/飞讯.js`（酒馆脚本库显示名：**终端**）

---

## 1. 分层架构总览

「终端」采用原生 ESM + JSDoc + `esbuild` 单包分层架构（零重框架、单文件目标 `150~350` 行、硬上限 `500` 行）：

1. **Core 统一服务层 (`core/services/`)**：
   - `ai-client.js`：统一 AI 请求、防路由护盾、`AbortSignal` 取消、4 类软失败重试与 JSON 抽取（`requestAi` / `requestAiJson` / `extractJsonObject` / `extractJsonArray`）。
   - `task-runner.js`：声明式后台任务注册表与运行态重置（`registerTaskHandler` / `isTaskInFlight` / `clearTaskRuntimeState`），取代多分支硬编码梯子。
   - `http-cache.js`：带超时、外部信号合并、jsDelivr 多镜像回退、ETag 304、并发去重、字节流进度及 `createManagedBlobUrlPool` Blob URL 池。
   - `idb-kit.js`：连接池化的统一 IndexedDB 封装（`openIdbStore` / `closeAllIdbStores`），无损托管 4 个既有数据库。
   - `store-kit.js`：分域异步互斥锁（`withDomainLock` / `STORE_LOCK_DOMAINS`）、Chat/Global 仓库、`fx_global_config` 原子分片补丁（`patchGlobalConfigSlice`）与分作用域重置注册表（`registerRuntimeResettable` / `runAllRuntimeResets`）。
   - `mvu-bridge.js`：唯一 MVU 读写桥（`readMvuSnapshot` / `getStoryWeight` / `mutateMvu` / `emitMvuUpdated`），串联域锁、`Mvu.replaceMvuData`、`calculateStoryLogic` 与状态同步广播。
   - `worldbook-ejs.js`：绑定世界书短 TTL 缓存、EJS 模板渲染与单次扫描批量读取 `[Pro]` 词条（`loadProEntriesBatch`）。
   - `time-kit.js` 与 `text-id-kit.js`：索拉里斯历法解析偏移、消息分隔判定、FNV-1a 哈希、夹紧、无偏 Fisher-Yates 洗牌与 HTML 安全转义。
   - **Core→UI 隔离原则**：除 `core/host-env.js` 外，全 `core/` 目录 **0 处** `#fx-*` 选择器或 `getJQ()` 面板 DOM 操作，全部 UI 反馈通过 `core/state.js:uiHooks` 回调触发。
2. **领域引擎与静态字典层 (`core/*.js` + `data/*.js`)**：
   - 按职责拆分的业务引擎（消息收发与撤删、记忆归档、主动消息、状态筛查、世界书/正文双向联动、CG 缓存与解锁、好友动态、索拉论坛、地区委托、故事神鱼、贝币钱包/转账/红包、先约电台音频/歌词/曲库/自动配乐）。
3. **外壳、浮层与 UI 组件层 (`ui/shell/` + `ui/kit/` + `ui/styles/`)**：
   - `ui/shell/shell-router.js` + `ui/kit/view-routes.js`：声明式路由表与统一 `navStack` 返回栈，统一协调根页签、子视图、全屏视图与覆盖层设置页生命周期（`onEnter`/`onExit`/`onBack`）。
   - `ui/shell/shell-header.js`：唯一 `.fx-header` 控制器，统一管理标题过渡、溢出跑马灯、返回钩子、动态右侧操作槽与沉浸透明态。
   - `ui/kit/overlay-stack.js` + `ui/kit/dialog.js` + `ui/kit/toast.js`：统一 LIFO 浮层栈（冒泡期单次 `Escape` 与焦点/滚动锁定）、面板内主题化 `confirmDialog`/`promptDialog`/`openModal`/`openSheet`/`openLightbox` 与面板内悬浮轻提示 `showToast`（清零原生浏览器弹窗与手拼模态窗）。
   - `ui/kit/{gestures,settings-form,avatar-media,list-widgets,media,emoji-preview,emoji-anchor}.js`：Touch+Mouse 统一滑动与拖滚、声明式设置表单绑定器、头像兜底与 `[表情:...]` 富文本、空态/芯片栏/分页/角色选择器/摘要卡、裁剪与覆盖式滚动条、全局表情悬浮预览与锚点追踪。
   - `ui/styles/{tokens,kit-shared,motion}.css`：唯一无碰撞 `--fx-z-*` 层级梯（`15`~`10200`）与语义色板、`kit-shared.css` 中性组件基类（含 `.fx-scene-photo`/`.fx-photo-img`/`.fx-digest-item`/`.fx-inline-emoji`，消除跨子应用 `.fx-mom-*` 借壳）、以及 `motion.css` 唯一公共 `@keyframes` 源；`ui/styles-bundle.js` 聚合样式并在注入正文 `#cg-card-style` 时切出 `cg-gallery.css` 后半段 `.cg-card` 区块。

---

## 2. 统一外壳与 9 大业务子模块

1. **统一声骸终端外壳 (`#fx-main-panel` + `#fx-floating-ball`)**：
   - `400px × 90vh (max-height: 1000px)` 面板与可拖拽悬浮球、顶栏拖拽移动 + 双击复位 + 底部 `#fx-panel-reset-pill` 复位胶囊、悬浮窗模式（隐藏外遮罩 + 常驻关闭键）、未开局 `#fx-unauth-mask` 遮罩。
   - `.fx-statusbar` 全局显示游戏时间（点击弹窗修改 MVU `世界.当前时间`）、`36G` 信号与真实电量监听；`#fx-global-status` 常驻显示后台生成队列与记忆归档进度，并满足 `[开场白]鸣潮开场` 环境自检。
   - 底部四页签（`飞讯` / `CG图鉴` / `发现` / `我`）与全域支持右滑返回 / 左右切页（`tab-swipe.js` 委托 `ui/kit/gestures.js`）。
2. **飞讯聊天与联系人 / 群聊 / 表情 / 外观**：
   - 内置 `FEIXUN_DB` + `stat_data._已知角色名单` + 剧情权重/支线解锁 + 置顶/沉底/强解/自定义角色与 152×152 头像；支持 NPC 漂泊者（含双漂泊者共存与自定义主角模式）`stat_data.角色.漂泊者` ↔ `漂泊者（女）/（男）` 双向映射；自定义角色支持「开局直接解锁 / 正文交换后解锁」二选一模式及资料卡头像、昵称、签名、性别、地区、解锁模式修改与未解锁状态强制提前解锁；支持 0ms 乐观落盘、换行多条、临时发送、群聊骰子、双向引用、动态时间分隔与异常修复、末段撤编与批量删除、三轴好感/信任/亲密度每日限额同步与撤回回退、主动消息（含免打扰时段与黑白名单）、四模式思维链与独立 API 预设、聊天壁纸与气泡皮肤、以及自动记忆归档日志。
3. **CG 图鉴**：
   - 远程 `cg_map.json` 热更新（写入 `stat_data.插图系统`）、三级缓存（内存 LRU 30 → IDB `wuwa_cg_cache` → R2 直链 + `CG_CACHE_EPOCH`）、三级独立解锁（真实解锁 `unlocked_cg` / 满好感预览 `unlocked_cg_virtual` / 秘籍 `cg_cheat_unlock`）、全屏查看器 `#cg-viewer`（接入 `overlay-stack` `host-viewer` 层，流式字节进度 + 双指缩放/拖拽/预加载）、以及正文 `<pic>` `.cg-card` 渲染与幻觉标签自净。
4. **好友动态 (`discover:moments`)**：
   - 支持自定义封面与头像、发布图文/地点/表情动态、手动与后台自动刷新、Ticket 防重刷、单帖点赞/多级评论/删除、正文联动摘要世界书隔离条目（`[moments_history]_<uid>`）。
5. **索拉论坛 (`discover:forum`)**：
   - 四大频道（今涯论坛 / 假面沙龙 / 星炬论坛 / 黑海岸内网）沉浸式渐变头与树状楼中楼浏览、热议芯片栏筛选、角色马甲猜测与当日冷却、`[forum_history]_<uid>` 世界书同步与正文 `<fx_forum_seed>` 种子入队。
6. **地区委托 (`discover:bounty`)**：
   - 后日谈四阶段委托、按地区与异境混刷、悬赏接取与进度交付结算（入库贝币与实物/资产）、`[bounty_active]_<uid>` 世界书蓝灯大纲同步。
7. **故事神鱼 / 天枢 (`discover:oracle`)**：
   - 剧情检查与变量诊断（接入 `ai-client` 多轮重试与软失败保护）、安全 Markdown 渲染（`ui/oracle-markdown.js`）、`<UpdateVariable>/<JSONPatch>` 体检与 3 步撤销栈（`oracle-mvu-patch.js`）、柔性剧情拉回提示注入与自动巡检。
8. **贝币钱包与转账 / 红包**：
   - 原子读写 `玩家.贝币` 与滚动 `_贝币账本`、本地完整流水 `fx_wallet_ledger`、私聊转账与撤回退还、群聊二倍均值随机拼手气红包、半屏指纹确认抽屉（`dialog.js:openSheet`）与面板内/悬浮球双态通知。
9. **先约电台（彻底融合进终端外壳与服务底座）**：
   - **外壳与路由融合**：废除旧双顶栏/双状态栏，`#fx-view-radio` 注册为 `shell-router` 正式路由 `radio:main`，共用终端唯一 `.fx-header`（自动获得拖动、双击复位、真实电量、游戏时间与正常流 `#fx-global-status`），仅在全屏 `#nowPlayingSheet` 展开时以 `--fx-z-radio-np: 56` 覆盖顶栏；终端关闭时经 `onTerminalClose` 同步收起电台消除重开残影。
   - **设置与灵动岛融合**：`#fx-view-set-radio` 静态迁入 `settings-views.html` 并注册为 `overlay:set-radio`，接入 `createSettingsBinder` 补全人声偏好（`autoBgmVocalPref`）、音源切换（`r2`/`custom`/`local`）、清缓存与恢复默认；灵动岛使用 `--fx-z-island-backdrop: 64` / `--fx-z-island: 66` 并接入 `overlay-stack`（支持 `Escape` 收起）与 `DisposableStore`；保留音频引擎、歌词同步与 FLIP 形变算法零退化。
   - **AI 与持久化融合**：自动配乐迁至 `ai-client` + `task-runner` (`radio_bgm`)，去重与冷却状态持久化至 Chat 变量 `fx_radio_auto_state`。
10. **正文 ↔ 飞讯双向联动**：
    - 统一解析并幂等对账 `<fx_msg>`、`<fx_call>`、`<fx_timer>`（`剧情.约定`）、`<fx_group>`、`<fx_transfer>`、`<fx_bounty_done>`、`<fx_forum_seed>`，随 `MESSAGE_SWIPED`/`EDITED`/`DELETED` 自动撤回幽灵消息并重建未读计数。

---

## 3. 生命周期与热重载清理规范

1. **单实例挂载与全链路回收**：入口 `index.js` 通过 `mountSingletonRuntime('terminal', runtimeInstance)` 保证热重载幂等替换；所有子模块的事件监听、观察者（`ResizeObserver`/`MutationObserver`）、定时器与手势必须纳入 `DisposableStore`。
2. **`chat_changed` vs `teardown` 作用域分流 (`store-kit.js`)**：
   - `registerRuntimeResettable(name, fn, { scope = 'both' })` 区分三种作用域：
     - `'chat_changed'`：仅在切换聊天时重置会话态与队列；
     - `'teardown'`：仅在脚本热重载/卸载时释放常驻面板 DOM 委托、UI 设置绑定与全局监听器（`CHAT_CHANGED` 期间跳过，确保切聊天后面板点击、输入与弹窗 100% 存活）；
     - `'both'`：切聊天与卸载均需清理的共享运行时状态（如任务队列、浮层栈、Toast、电台会话状态等，回调可按 `reason` 分支）。
   - **延迟注册纪律**：业务模块按需在挂载/初始化阶段注册，避免在顶层导入期无条件写入注册表干扰单测初始状态。
3. **跨重载保留桶**：未落盘乐观消息 `pendingLogs`、域锁 `domainLocks`、`inFlightGenIds` / `cancelledGenIds` / `inFlightMarkers` 与 `taskHandlers` 挂载于 `__WUWA_V2_RUNTIME__`，防止热重载期间孤儿请求丢失去壳或取消标记。

---

## 4. 存储键名、MVU 与全局契约

- 终端全部 **34 个 Chat 键、11 个 Global 键、13 个 LocalStorage 键、4 个 IndexedDB 库、MVU 关键读写路径与 `registry.js` 宿主全局挂载** 100% 向后兼容旧存档，完整清单与约束红线见 [API_INDEX.md 表 5](./API_INDEX.md#表-5持久化键与跨脚本全局契约红线表100-向后兼容严禁改名)。

---

## 5. 离线预览工作台与机器验收门禁

1. **全终端离线预览工作台 (`npm run v2:preview`)**：
   - 由 `src_v2/tools/build-terminal-preview.mjs` 编译当前 `index.js` 生成 `dist_card/terminal-preview.html`，内置 SillyTavern + MVU 浏览器模拟宿主、全模块 Mock 数据与可控 AI 响应器；
   - 顶部工具栏提供日夜/桌面手机视口切换、直达视图栏、**浮层与设置页巡检**（覆盖全部 10 个设置页及弹窗/确认框/灯箱/灵动岛层级校验）及 **3 次连续热重载自检**（验证零残留节点/定时器/重置计数）。
2. **四步验收门禁**：
   - `npm run v2:verify`：全仓 `0 errors`，`terminal/` 目录 `0 warnings`（单文件 ≤400 行告警线，零内联事件，零未登记全局挂载，零缺失导入）。
   - `npm run v2:build`：成功产出 `dist_r2/v2-beta/scripts/feixun.<hash>.js`、`dist_card/debug/feixun.bundle.js` 与 `dist_card/loaders/*.loader.js` 且过语法校验。
   - `npm test`：全部单元与回归测试（核心服务、AI 任务队列、网络与世界书、UI Kit、电台融合、R3 接缝、全域回归守卫等）100% 通过。
   - `npm run v2:preview`：成功生成 `dist_card/terminal-preview.html` 且内联脚本过 `vm.Script` 0 语法错误。
