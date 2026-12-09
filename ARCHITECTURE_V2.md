# ARCHITECTURE_V2.md — 鸣潮角色卡 V2 标准模块化与自动更新总宪章

> **定位**：本文件是 `src_v2/` 模块化重构与演进工程的最高技术规范。
> **低上下文开发协议**：任何 AI 在新建、重构或修改 `src_v2/` 下任何模块前，严禁全量扫包或盲读大文件，必须按顺序阅读：**`src_v2/INDEX.md`（L0 总路由）→ 按需 `src_v2/MODULE_INDEX.md`（L1 跨包契约）→ 目标包 `INDEX.md`（改 `terminal` 选读 1 张 `terminal/index/<domain>.md`）与 `SPEC.md` → 按行号切片精读源码**。

---

## 1. 工程目标与物理隔离原则

1. **核心目标**：
   - 将巨型单文件正则与“编号拼接式”旧脚本升级为 **标准 ES Modules（`import`/`export`）+ 高内聚小文件 + `esbuild` 自动打包压缩**。
   - 配合分层索引体系（`INDEX.md` / `MODULE_INDEX.md` / 各包 `INDEX.md`），让每次修改只需切片读取少数 150~350 行文件，大幅节省上下文、消除改一处崩一片的隐患。
   - 建立基于酒馆助手（TavernHelper）的 **脚本 + 正则 + 世界书全链路云端热更新体系**。
2. **源码与构建产物物理隔离**：
   - **纯源码真源（入 Git）**：全部位于 `src_v2/`（**6 个脚本包 + 4 个正则包 = 10 个业务包**，以及公共契约 `shared/`、构建质检工具 `tools/`、单元测试 `tests/`）。
   - **构建与发布产物（`.gitignore` 排除）**：统一输出至根目录 `dist_r2/v2-beta/`（云端热更镜像）与 `dist_card/`（本地卡片壳、调试合并包与酒馆助手导出 JSON），**`src_v2/` 内绝不存放构建产物**。

---

## 2. 目录结构与分层规范

```text
WuwaWorks/
├── src_v2/                       # 【V2 纯源码目录 — 入库 GitHub】不含任何构建产物
│   ├── INDEX.md                  # L0 开发总入口（十包路由表 + 禁全读黑名单）
│   ├── MODULE_INDEX.md           # L1 跨包契约大地图（shared/ + 全局键 + 事件总线 + 持久化键）
│   ├── tools/
│   │   ├── build.mjs             # 统一构建器：脚本/正则/云端开场白编译 + 全量发布包 + R2 部署
│   │   ├── export-tavern.mjs     # 导出酒馆助手脚本与正则 JSON 测试包
│   │   ├── release-packager.mjs  # 导出 24 条官方正则清单 + 混淆编码世界书包 + release-manifest.json
│   │   ├── gen-index.mjs         # 自动索引生成器与一致性校验（--check / --find）
│   │   ├── verify.mjs            # 自动化质检器（行数红线、零内联事件、零全局污染、HTML div 配平、严格索引校验）
│   │   ├── loader.v2.template.js # 卡内轻量 R2 Loader 模板（IndexedDB 离线缓存 + 在线热更钩子，仅异常时弹提示）
│   │   └── opening-shell.template.html # 卡内 [开场白]鸣潮开场 云端加载壳模板
│   ├── shared/                   # 【公共底座】跨模块契约 (contracts/)、宿主桥接 (bridge/)、通用工具 (utils/)、迁移 (migration/)
│   ├── tests/                    # Node 原生单元测试（npm test）
│   └── packages/                 # 【10 个独立业务包：6 脚本 + 4 正则】单文件 150~350 行（硬上限 500 行）
│       ├── var-schema/           # [脚本包] 变量结构（状态结构.js / 变量结构.js：MVU Zod Schema 与 V1 迁移，热更）
│       ├── plot-logic/           # [脚本包] 剧情逻辑（剧情逻辑.js：扫描世界书 ✍️ 条目生成 STORY_MAP，热更）
│       ├── worldbook-ctrl/       # [脚本包] 世界书控制（世界书控制.js：绿蓝灯与 Pro/Lite 队列，热更）
│       ├── status-bar/           # [脚本包] 状态栏（状态栏.js：独立状态栏、悬浮窗、立绘池与 MVU 编辑，热更）
│       ├── terminal/             # [脚本包] 终端（飞讯.js：飞讯/动态/论坛/委托/神鱼/电台/CG 图鉴整合包，热更）
│       ├── sync-hub/             # [脚本包] 云端同步（云端同步.js：6 脚本热更 + 24 正则 + 世界书更新，热更）
│       ├── regex-cover/          # [正则包] [封面]鸣潮封面（Swipe 0 环境自检 + 声明勾选 + 踏入索拉里斯）
│       ├── regex-opening/        # [正则包] [开场白]鸣潮开场（Swipe 1 云端开局大厅 + 16 篇预设开场白画廊）
│       ├── regex-feixun-phone/   # [正则包] [美化]飞讯记录小手机（<feixun_log> 解析与折叠小手机）
│       └── regex-status-bar/     # [正则包] [状态栏]MVU浪潮状态栏（空壳：仅剥离 <StatusPlaceHolderImpl/>，业务已迁至 status-bar）
├── dist_r2/                      # 【R2 云端发布产物目录 — .gitignore 排除】与 R2 桶路径 1:1 完全镜像
│   └── v2-beta/
│       ├── release-manifest.json # 云端同步总控清单
│       ├── scripts/              # 6 个带哈希压缩脚本 (*.<hash>.js) + manifest.json
│       ├── opening/              # hall.<hash>.html + opening-manifest.json + cover.png + presets/*
│       ├── regex/                # regex-manifest.json（24 条受管官方正则）
│       └── worldbook/            # wuwa-worldbook.<build>.bin（混淆编码世界书整本镜像）
└── dist_card/                    # 【本地卡片壳与测试导出产物目录 — .gitignore 排除】
    ├── loaders/                  # 写入卡片 脚本/*.js 的 6 个轻量 R2 Loader
    ├── regex/                    # 写入卡片 正则/*.txt 的 4 个编译正则壳/包
    ├── tavern_import/            # npm run v2:export-th 导出的酒馆助手脚本与正则 JSON
    └── debug/                    # 未压缩可读合并包 (*.bundle.js)，仅供本地排错
```

### 单个业务包内部的固定骨架

每个 `src_v2/packages/<pkg-name>/` 统一采用相同骨架，看路径即知职责：

| 文件 / 目录 | 职责说明 | 硬性约束 |
|---|---|---|
| `package.meta.json` | 包元信息（`name`、`kind: "script" \| "regex"`、入口、验证标识、正则匹配配置等） | 构建器唯一读取的配置源 |
| `INDEX.md` | 该包的模块、导出、函数与测试切片路由（L2 索引；`terminal` 另拆 `index/*.md` 子域卡与 `API_INDEX.md`） | 增删文件或导出后执行 `npm run v2:index` 自动同步 |
| `SPEC.md` | **功能契约与验收勾选清单**（功能点、特判逻辑、存档兼容项、联调清单） | **未写完 `SPEC.md` 禁止开始写新包代码** |
| `data/` | 纯静态数据、配置表、常量、Prompt 模板 | 只放数据与纯模板，严禁操作 DOM |
| `core/` | 纯业务逻辑（数值计算、状态派生、文本解析、API 调度） | 不直接拼装大段 HTML，便于单独用 Node 测试 |
| `ui/` | 界面渲染组件（`components/*.js`）+ 独立样式（`styles/*.css`）+ 骨架模板（`template.html`） | 交互一律走事件委托或 `DisposableStore` 绑定 |
| `index.js` | 唯一装配入口（串联 `core` 与 `ui`，导出标准 `mount` / `teardown`） | 保持精简，不堆砌具体业务细节 |

---

## 3. 代码质量与避坑十条铁律（机器强制卡点）

1. **两阶段重构铁律（防重写漏功能）**：
   - **第一阶段（纯结构等价拆解）**：只拆文件与模块化，复刻全部已有功能、交互细节、旧存档兼容分支与边界特判，并逐条勾选 `SPEC.md` 验收通过。
   - **第二阶段（功能演进）**：等等价版在酒馆实测稳定后，再在新架构上增改需求。
2. **技术栈选型铁律**：
   - 统一采用 **原生现代 JS（ES Modules `import`/`export`）+ JSDoc 类型注释 + 独立 CSS + `esbuild`**。
   - **不引入 React / Vue / Svelte 等重编译框架**，确保零框架兼容摩擦、AI 读写零语法黑盒、构建产物最小。
3. **黄金文件粒度铁律（防巨无霸 & 防过度碎片化）**：
   - 单个源码文件推荐 **150 ~ 350 行**；
   - **预警线 400 行，硬红线 500 行**（纯静态数据字典/Prompt 文本文件可在 `package.meta.json` 声明 `allowLargeDataFiles` 豁免，逻辑与 UI 文件一律不得突破 500 行）；
   - 同时禁止把 20 行小函数拆成满地碎文件，同属一个独立面板/弹窗的渲染与事件放在同一个组件文件内。
4. **零新增内联事件铁律**：
   - `src_v2/` 所有 HTML 模板与 JS 拼接字符串中，**严禁出现 `onclick=`、`onchange=`、`onload=`、`oninput=` 等内联事件属性**（`verify.mjs` 直接红字报错拦截）。
   - 统一使用根容器事件委托（`data-action="xxx"`）或 `addEventListener`。
5. **零隐式全局污染铁律**：
   - 模块间通信一律走 `import` / `export`；
   - 确需挂载到 `window` 或 `window.parent` 供跨脚本/跨 iframe 调用的对象（如 `__FX_ASSETS__`），**必须先在 `src_v2/shared/contracts/registry.js` 登记**，由契约辅助函数统一挂载，禁止随手写 `window.xxx = ...`。
6. **跨模块契约锁死铁律**：
   - 修改任何被其他模块依赖的数据格式或接口前，必须先检查 `src_v2/MODULE_INDEX.md` 与 `src_v2/shared/contracts/`。保持外部接口规格向后兼容。
7. **生命周期与防重入清理铁律**：
   - 酒馆助手脚本切角色/切聊天/热更新重载时极易残留定时器与重复事件监听。
   - 每个脚本包必须在入口通过 `mountSingletonRuntime` 实现幂等卸载（挂载前若旧实例 `__WUWA_V2_RUNTIME__[pkgName]` 存在，先调用 `teardown()` 清理事件监听、DOM 注入与定时器）。
8. **存档与存储键名向后兼容铁律**：
   - 严禁在重构时擅自更改已上线的 `localStorage` 键名、MVU 变量路径或世界书条目锚点名；若确需升级存储结构，必须编写兼容读取旧键的迁移函数并写入 `SPEC.md`。
9. **断网缓存与多源容错铁律**：
   - 所有云端拉取（脚本、正则清单、世界书清单）必须具备本地持久化缓存兜底（IndexedDB / `localStorage` 版本快照）与超时控制，网络波动时静默降级使用本地已验证缓存，绝不允许白屏或破坏本地已有数据。
10. **移动端与高频渲染性能铁律**：
    - 悬停操作必须兼顾触屏防误触；列表/多楼层监听必须加防抖或脏检查，禁止无差别全量重绘。

---

## 4. 正则、世界书云端自动更新与云端开场白技术方案

### 4.1 消灭独立 `剧情数据库.js`（与世界书 100% 天然绑定）

- **核心原则**：`剧情数据库` 绝不能脱离世界书单独热更（否则玩家未更世界书时会出现有章节名无词条的错位）。
- **实现方案**：
  1. 统一规范世界书内全部 `✍️` 剧情条目的命名格式为 `✍️v{X.Y} P{N}：{章节标题}`（保留 `(简)/(繁)` 标签与末尾 `[@作者]` 署名）；
  2. 在 `plot-logic`（剧情逻辑）中直接调用 `getWorldbook` 扫描当前绑定主世界书的所有 `✍️` 条目（跳过 `(繁)` 镜像、剥离末尾作者署名），动态生成 `STORY_MAP` 挂载至 `WuWaShared`；
  3. 彻底移除卡内独立的 `剧情数据库.js` 脚本——玩家本地世界书更新到哪一章，剧情系统就自动拥有到哪一章。

### 4.2 `sync-hub` 云端同步器（正则静默更新 + 世界书弹窗整本替换）

1. **正则自动更新（全量托管卡内 24 条官方正则）**：
   - 拉取 `regex-manifest.json` 对比哈希，调用 `updateTavernRegexesWith(updater, { scope: 'character' })` 按官方固定 UUID 更新规则与界面；
   - **铁律**：**100% 强制保留玩家本地已有的 `disabled` 开关偏好**，且绝不触碰非官方 UUID 的玩家自建正则；正常检查静默无打扰。
2. **世界书更新（去繁就简，确认后整本覆盖替换）**：
   - **版本判定**：构建器在世界书首个系统条目的 `extra.wuwa_wb_meta` 内嵌数字构建号 `build`；进卡读取当前绑定世界书的 `localBuild` 与 R2 `release-manifest.json` 的 `cloud.build` 比对，`localBuild < cloud.build` 时判定需更新（最新卡玩家 `localBuild === cloud.build`，绝不误弹窗）；
   - **更新公告**：构建器自动读取根目录 `changelog.md` 填入清单 `changelog`，通过 `callGenericPopup` 展示更新日志并提醒玩家提前备份自行修改/新增的条目；
   - **拒绝记忆与手动入口**：点“暂不更新”记录 `wuwa_declined_wb_build` 同版本不再打扰；提供 `🔄 检查云端更新` 脚本按钮支持随时手动触发；
   - **整本替换**：前/后双核对 `getCurrentCharacterId()` 防切卡串台，下载混淆编码的世界书包并通过 `SHA-256` 校验后，直接调用 `createOrReplaceWorldbook(bookName, cloudEntries)` 整本替换（未绑定时顺手 `rebindCharWorldbooks`），随后通知 `plot-logic` 重扫 `✍️` 章节树。

### 4.3 云端开场白、封面自检页与状态栏独立演进

- **双页极简占位开场**：卡内 `第一条消息` 精简为两条极简占位符：`Swipe 0 = 【鸣潮封面】`、`Swipe 1 = [角色创建与故事开场]`；
- **封面自检页（`regex-cover`）**：负责展示封面、**6 项核心环境依赖绿灯自检**与防搬运协议勾选，点击按钮调用 `setChatMessages` 翻页至 `Swipe 1`；
- **云端开局大厅（`regex-opening`）**：卡内瘦身为轻量云端加载壳（带 IndexedDB 离线缓存兜底），动态拉取 R2 上的完整开局大厅 UI 与 16 篇精选预设开场白，点选后调用 MVU 原生 `<initvar>` 初始化变量；
- **状态栏独立脚本化（`status-bar` + `regex-status-bar` 空壳）**：由于楼层正则版状态栏体积与跨楼层挂载受限，完整状态栏 UI 与交互已独立为第 6 个热更脚本包 `status-bar`（`状态栏.js`），原 `regex-status-bar` 仅保留剥离 `<StatusPlaceHolderImpl/>` 的空模板壳。

---

## 5. 分阶段演进里程碑

- [x] **Phase 0：规则宪章与工程底座落盘**：搭建 `src_v2/` 目录骨架、共享契约底座、`build.mjs` 与 `verify.mjs`。
- [x] **Phase 1：`[美化]飞讯记录小手机` 正则模块化重构**：拆解高内聚子模块并加固 `\x26` 实体解码保护。
- [x] **Phase 2：`[状态栏]MVU浪潮状态栏` 模块化重构**：完成模块化拆解与 `$1`/`{{user}}`/`$&` 防碰撞加固，后续在演进中进一步独立为 `status-bar` 脚本包。
- [x] **Phase 3：`[开场白]鸣潮开场` 模块化重构**：完成正则拆分与 `<think>`/`<status>`/三反引号防折叠保护。
- [x] **Phase 4：云端同步中枢 `sync-hub`**：完成 24 条正则静默同步、世界书版本印章与混淆包整本替换、根目录 `changelog.md` 注入及 `release-manifest.json` 流水线。
- [x] **Phase 5：脚本全 ESM 模块化与 R2 Loader 化**：完成 `var-schema`、`plot-logic`（消灭独立剧情数据库）、`worldbook-ctrl`、`status-bar`（独立为第 6 个脚本包）、`terminal`（飞讯与 CG 图鉴等 7 大子域整合）与 `sync-hub` 的模块化及轻量 Loader 化。
- [x] **Phase 6：封面自检页与云端开局大厅**：完成 `regex-cover`（6 项自检）与 `regex-opening` 云端加载壳及 16 篇精选开局上云。

---

## 6. AI 每次开工的标准 SOP

1. **按分层索引定位（严禁盲读）**：
   - 先读 [`src_v2/INDEX.md`](./src_v2/INDEX.md)（L0）确定目标包；
   - 仅当涉及跨包调用、`shared/`、全局契约、事件总线或查单测时，读 [`src_v2/MODULE_INDEX.md`](./src_v2/MODULE_INDEX.md)（L1）；
   - 读目标包的 `INDEX.md`（若改 `terminal`，再按需选读 **1 张** `terminal/index/<domain>.md`）与 `SPEC.md`；
   - 使用行号切片精读目标源码，严禁全量读取黑名单大文件或在根目录无过滤全局搜索（搜索限定 `src_v2/`）。
2. **写代码**：遵循单文件 ≤ 350 行（硬上限 500 行）、零内联事件、零未登记全局变量、事件统一可销毁、原生 API 优先与界面文案克制红线。
3. **刷索引与全量质检**：增删文件或导出后运行 `npm run v2:index` 刷新索引，随后运行 `npm run v2:check`（自动串行执行 `v2:build`、`v2:verify -- --strict-index` 与 `npm test`），确认全绿通过（`0 errors`）。
4. **勾验收单**：对照目标包 `SPEC.md` 逐项核验。
