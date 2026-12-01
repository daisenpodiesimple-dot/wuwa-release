# ARCHITECTURE_V2.md — 鸣潮角色卡 V2 标准模块化与自动更新总宪章

> **定位**：本文件是 `src_v2/` 测试版重构工程的最高技术规范。
> **防失忆机制**：任何 AI 在新建、重构或修改 `src_v2/` 下任何模块前，**必须先读本文件 + 目标模块的 `SPEC.md` + 关联的 `src_v2/shared/contracts/`**，严禁凭印象直接改代码。

---

## 1. 工程目标与物理隔离原则

1. **核心目标**：
   - 将巨型单文件正则（状态栏 206KB、开场白 190KB、飞讯小手机 47KB）与“编号拼接式”脚本彻底升级为 **标准 ES Modules（`import`/`export`）+ 高内聚小文件 + `esbuild` 自动打包压缩**。
   - 让 AI 每次修改只需读取 1~2 个 150~350 行的小文件，大幅节省 Token、消除改一处崩一片的隐患。
   - 建立基于酒馆助手（TavernHelper）的 **脚本 + 正则 + 世界书全链路云端热更新体系**。
2. **测试版与正式版 100% 物理隔离**：
   - **正式版（现网稳定运行）**：继续保留在 `scripts_src/`、`tavern_sync/` 及 R2 `scripts/` 路径，日常热修互不干扰。
   - **测试版（V2 重构区）**：全部位于 `src_v2/`，本地构建产物输出至 `src_v2/dist/`，R2 测试发布统一走独立前缀 `v2-beta/`（例如 `v2-beta/scripts/`、`v2-beta/regex/`、`v2-beta/worldbook/`），配合独立测试角色卡验证，**严禁直接覆盖正式版文件或正式 R2 清单**。

---

## 2. 目录结构与分层规范

```text
WuwaWorks/
├── src_v2/                       # 【V2 纯源码目录 — 入库 GitHub】不含任何构建产物
│   ├── tools/
│   │   ├── build.mjs             # 统一构建器：脚本/正则/云端开场白编译 + 全量发布包 + R2 部署
│   │   ├── release-packager.mjs  # 从卡片导出 24 条官方正则清单 + 混淆编码世界书包 + release-manifest.json
│   │   ├── verify.mjs            # 自动化质检器（行数红线、零内联事件、零全局污染、HTML div 配平、实体解码校验）
│   │   ├── loader.v2.template.js # 卡内轻量 R2 Loader 模板（IndexedDB 离线缓存 + 在线热更钩子，仅异常时弹提示）
│   │   └── opening-shell.template.html # 卡内 [开场白]鸣潮开场 云端加载壳模板
│   ├── shared/                   # 【公共底座】跨模块契约 (contracts/)、宿主桥接 (bridge/)、通用工具 (utils/)
│   └── packages/                 # 【9 个独立业务包】每个子系统独立目录，单文件 150~350 行（硬上限 500 行）
│       ├── var-schema/           # [脚本包] 变量结构（MVU Zod Schema，热更）
│       ├── plot-logic/           # [脚本包] 剧情逻辑（动态扫描世界书 ✍️ 剧情条目生成 STORY_MAP，热更）
│       ├── worldbook-ctrl/       # [脚本包] 世界书控制（热更）
│       ├── terminal/             # [脚本包] 终端（飞讯 + CG 图鉴整合版，适配【鸣潮封面】未授权锁，热更）
│       ├── sync-hub/             # [脚本包] 云端同步（一键检查 5 脚本 + 24 正则 + 世界书更新，热更）
│       ├── regex-cover/          # [正则包] [封面]鸣潮封面（Swipe 0 环境自检 + 声明勾选 + 踏入索拉里斯）
│       ├── regex-opening/        # [正则包] [开场白]鸣潮开场（Swipe 1 云端开局大厅 + 16 篇预设开场白画廊）
│       ├── regex-status-bar/     # [正则包] [状态栏]MVU浪潮状态栏
│       └── regex-feixun-phone/   # [正则包] [美化]飞讯记录小手机
├── dist_r2/                      # 【R2 云端发布产物目录 — .gitignore 排除】与 R2 桶路径 1:1 完全镜像
│   └── v2-beta/
│       ├── release-manifest.json # 云端同步总控清单
│       ├── scripts/              # 5 个带哈希压缩脚本 (*.<hash>.js) + manifest.json
│       ├── opening/              # hall.<hash>.html + opening-manifest.json + cover.png + presets/*
│       ├── regex/                # regex-manifest.json（24 条受管官方正则）
│       └── worldbook/            # wuwa-worldbook.<build>.bin（混淆编码世界书整本镜像）
└── dist_card/                    # 【本地卡片壳产物目录 — .gitignore 排除】
    ├── loaders/                  # 写入卡片 脚本/*.js 的 5 个轻量 R2 Loader (~9.9 KB)
    ├── regex/                    # 写入卡片 正则/*.txt 的 4 个编译正则壳/包
    └── debug/                    # 未压缩可读合并包 (*.bundle.js)，仅供本地排错
```

### 单个业务包内部的固定四层结构

每个 `src_v2/packages/<pkg-name>/` 统一采用相同骨架，AI 一看路径即知职责：

| 文件 / 目录 | 职责说明 | 硬性约束 |
|---|---|---|
| `package.meta.json` | 包元信息（`name`、`kind: "script" \| "regex"`、入口、验证标识、正则匹配配置等） | 构建器唯一读取的配置源 |
| `SPEC.md` | **功能契约与验收勾选清单**（旧版全部功能点、特判逻辑、存档兼容项、联调清单） | **未写完 `SPEC.md` 禁止开始写重构代码** |
| `data/` | 纯静态数据、配置表、常量、Prompt 模板 | 只放数据与纯模板，严禁操作 DOM |
| `core/` | 纯业务逻辑（数值计算、状态派生、文本解析、API 调度） | 不直接拼装大段 HTML，便于单独用 Node 测试 |
| `ui/` | 界面渲染组件（`components/*.js`）+ 独立样式（`styles/*.css`）+ 骨架模板（`template.html`） | 交互一律走事件委托或 `DisposableStore` 绑定 |
| `index.js` | 唯一装配入口（串联 `core` 与 `ui`，导出标准 `mount` / `teardown`） | 保持精简，不堆砌具体业务细节 |

---

## 3. 代码质量与避坑十条铁律（机器强制卡点）

1. **两阶段重构铁律（防“Svelte 重写漏功能”悲剧）**：
   - **第一阶段（纯结构等价拆解）**：只拆文件与模块化，**100% 复刻最新正式版的全部功能、交互细节、旧存档兼容分支与边界特判**，严禁顺手改 UI、删判断或改业务逻辑。必须逐条勾选 `SPEC.md` 验收通过。
   - **第二阶段（功能演进）**：等等价版在酒馆实测稳定后，才允许在新架构上增改需求。
2. **技术栈选型铁律**：
   - 统一采用 **原生现代 JS（ES Modules `import`/`export`）+ JSDoc 类型注释 + 独立 CSS + `esbuild`**。
   - **不引入 React / Vue / Svelte 等重编译框架**，确保零框架兼容摩擦、旧代码可平滑剥离、AI 读写零语法黑盒、构建产物最小。
3. **黄金文件粒度铁律（防巨无霸 & 防过度碎片化）**：
   - 单个源码文件推荐 **150 ~ 350 行**；
   - **预警线 400 行，硬红线 500 行**（纯静态数据字典/Prompt 文本文件可在 `package.meta.json` 声明 `allowLargeDataFiles` 豁免，逻辑与 UI 文件一律不得突破 500 行）；
   - 同时禁止把 20 行小函数拆成满地碎文件，同属一个独立面板/弹窗的渲染与事件放在同一个组件文件内。
4. **零新增内联事件铁律**：
   - `src_v2/` 所有 HTML 模板与 JS 拼接字符串中，**严禁出现 `onclick=`、`onchange=`、`onload=`、`oninput=` 等内联事件属性**（`verify.mjs` 直接红字报错拦截）。
   - 统一使用根容器事件委托（`data-action="xxx"`）或 `addEventListener`。
5. **零隐式全局污染铁律**：
   - 模块间通信一律走 `import` / `export`；
   - 确需挂载到 `window` 或 `window.parent` 供跨脚本/跨 iframe 调用的对象（如 `__FX_ASSETS__`），**必须先在 `src_v2/shared/contracts/` 中登记**，由契约辅助函数统一挂载，禁止随手写 `window.xxx = ...`。
6. **跨模块契约锁死铁律**：
   - 修改任何被其他模块依赖的数据格式或接口前，必须先检查 `src_v2/shared/contracts/`。重构单一模块时，外部插座规格保持 100% 向后兼容，从而支持“拆一个模块、插在正式版其余模块上立即能跑”。
7. **生命周期与防重入清理铁律**：
   - 酒馆助手脚本切角色/切聊天/热更新重载时极易残留定时器与重复事件监听。
   - 每个脚本包必须在入口实现幂等卸载（如挂载前若发现旧实例 `__WUWA_V2_RUNTIME__[pkgName]` 存在，先调用其 `teardown()` 清理所有事件监听、DOM 注入与定时器）。
8. **存档与存储键名向后兼容铁律**：
   - 严禁在重构时擅自更改已上线的 `localStorage` 键名、MVU 变量路径或世界书条目锚点名；若确需升级存储结构，必须编写兼容读取旧键的迁移函数并写入 `SPEC.md`。
9. **断网缓存与多源容错铁律**：
   - 所有云端拉取（脚本、正则清单、世界书清单）必须具备本地持久化缓存兜底（`CacheStorage` / `localStorage` 版本快照）与超时控制，网络波动时静默降级使用本地已验证缓存，绝不允许白屏或破坏本地已有数据。
10. **移动端与高频渲染性能铁律**：
    - 悬停操作必须兼顾触屏防误触；列表/多楼层监听必须加防抖或脏检查，禁止无差别全量重绘。

---

## 4. 正则、世界书云端自动更新与云端开场白技术方案（2026-12-01 拍板定稿）

> **⚠️ 防失忆强制入口**：完整双方案细则已永久落盘至 **`.zcode/plans/V2_SYNC_AND_OPENING_BLUEPRINT.md`**。任何会话在开发 `sync-hub`、改造 `plot-logic` 章节扫描或改造云端开场白前，**必须先完整阅读 `.zcode/plans/V2_SYNC_AND_OPENING_BLUEPRINT.md`**，严禁退回早期已废弃的“世界书条目级合并”或“独立热更剧情数据库”旧设想！

### 4.1 消灭独立 `剧情数据库.js`（与世界书 100% 天然绑定）

- **核心原则**：`剧情数据库` 绝不能脱离世界书单独热更（否则玩家未更世界书时会出现有章节名无词条的错位）。
- **实现方案**：
  1. 统一规范世界书内全部 `✍️` 剧情条目的命名格式为 `✍️v{X.Y} P{N}：{章节标题}`（保留 `(简)/(繁)` 标签与末尾 `[@作者]` 署名）；
  2. 在 `plot-logic`（剧情逻辑）中直接调用 `getWorldbook` 扫描当前绑定主世界书的所有 `✍️` 条目（跳过 `(繁)` 镜像、剥离末尾作者署名），动态生成 `STORY_MAP` 挂载至 `WuWaShared`；
  3. 彻底移除卡内独立的 `剧情数据库.js` 脚本——玩家本地世界书更新到哪一章，剧情系统就自动拥有到哪一章。

### 4.2 `sync-hub` 云端同步器（正则静默更新 + 世界书弹窗整本替换）

1. **正则自动更新（全量托管卡内 23 条官方正则）**：
   - 拉取 `regex-manifest.json` 对比哈希，调用 `updateTavernRegexesWith(updater, { scope: 'character' })` 按官方固定 UUID 更新规则与界面；
   - **铁律**：**100% 强制保留玩家本地已有的 `disabled` 开关偏好**，且绝不触碰非官方 UUID 的玩家自建正则；更新过程静默无打扰（仅 `toastr` 轻提示）。
2. **世界书更新（去繁就简，确认后整本覆盖替换）**：
   - **版本判定**：构建器在世界书首个系统条目的 `extra.wuwa_wb_meta` 内嵌数字构建号 `build`（如 `2026120101`）；进卡读取当前绑定世界书的 `localBuild` 与 R2 `release-manifest.json` 的 `cloud.build` 比对，`localBuild < cloud.build` 时判定需更新（新导最新 PNG 卡的玩家 `localBuild === cloud.build`，绝不误弹窗）；
   - **更新公告**：构建器自动读取本地 `UPDATE_NOTE.md` 填入清单 `changelog`，通过 `callGenericPopup` 展示更新日志 + **醒目红字警告玩家提前备份自行修改/新增的条目**；
   - **拒绝记忆与手动入口**：点“暂不更新”记录 `wuwa_declined_wb_build` 同版本不再打扰；提供 `🔄 检查云端更新` 脚本按钮支持随时手动触发；
   - **整本替换**：前/后双核对 `getCurrentCharacterId()` 防切卡串台，下载轻量混淆编码的世界书包并通过 `SHA-256` 校验后，直接调用 `createOrReplaceWorldbook(bookName, cloudEntries)` 整本替换（未绑定时顺手 `rebindCharWorldbooks`），随后通知 `plot-logic` 重扫 `✍️` 章节树。

### 4.3 仿《创世回廊》云端开场白与封面自检页改造（Phase 6）

- 卡内 `第一条消息` 精简为两条极简占位符：`Swipe 0 = 【鸣潮封面】`、`Swipe 1 = [角色创建与故事开场]`；
- 本地轻量正则 `[封面]鸣潮封面` 负责展示封面、**5 项核心环境依赖绿灯自检**与防搬运协议勾选，点击按钮调用 `setChatMessages` 翻页至 `Swipe 1`；
- 卡内 `[开场白]鸣潮开场` 瘦身为 `~8 KB` 云端加载壳（带 IndexedDB 离线缓存兜底），动态拉取 R2 上的完整开局大厅 UI，并将现有的 **17+ 个固定角色开场白全部迁入云端精选开局画廊**（点选后直接拉取对应文本覆写第 0 楼并初始化 MVU），未来新增角色开场白无需重导 PNG 卡，`开场白索引跳转.js` 同步退役。

---

## 5. 分阶段攻克路线图（Roadmap）

> 严格执行“拆一个、测一个、稳一个”，绝不同时铺开所有模块。

- [x] **Phase 0：规则宪章与工程底座落盘**
  - 建立 `ARCHITECTURE_V2.md`、更新 `AGENTS.md` 防失忆入口、搭建 `src_v2/` 目录骨架、共享契约底座、`build.mjs`（支持脚本包 + 正则包 + `--sync-local`）与 `verify.mjs`（自动化规范质检器）。
  - 重构前全卡源文件目录与导出 PNG 已双备份至 `WorldInfoWriter/备份_V2重构前全卡基线_2026-11-30/`。
- [x] **Phase 1：1 号试点 —— `[美化]飞讯记录小手机` 正则模块化重构（酒馆实测通过）**
  - 已完成 `regex-feixun-phone/SPEC.md`、12 个高内聚子模块拆解（单文件 68~315 行，零内联事件、零全局污染）、构建压缩（`47.4 KB → 41.5 KB`）、`\x26` 实体解码保护加固，并通过 `npm run v2:sync` + `tavern_sync watch` 在酒馆实测验证正常。
- [x] **Phase 2：2 号核心痛点 —— `[状态栏]MVU浪潮状态栏`（3574 行 / 206.3 KB）等价模块化重构（酒馆实测通过）**
  - 已完成 `regex-status-bar/SPEC.md`、19 个高内聚子模块拆解（单文件 90~350 行，零内联事件、零全局污染、`addEventListener` 规范化、`$1`/`{{user}}`/`$&` 防碰撞加固），构建体积由 `206.3 KB` 压缩至 `153.8 KB`，并在酒馆真机实测验收通过。
- [x] **Phase 3：3 号核心痛点 —— `[开场白]鸣潮开场`（3272 行 / 190.6 KB）等价模块化重构**
  - 已完成 `regex-opening/SPEC.md`、17 个高内聚子模块拆解（单文件 120~375 行，零内联事件、零全局污染、`$` 锚点与 `<think>`/`<status>`/三反引号防折叠保护），体积由 `190.6 KB` 压缩至 `144.9 KB`，酒馆实测通过。
- [x] **Phase 4：云端同步中枢 —— `sync-hub`（全量 24 条正则自动更新保开关 + 世界书确认整本替换）**
  - 已完成 `sync-hub` 7 个 ESM 模块、世界书版本印章 `🔧[系统]世界书版本印章`、`wuwa-b64-xor-v1` 混淆编码与 SHA-256 校验、`WorldInfoWriter/UPDATE_NOTE.md` 更新公告自动注入与 `v2-beta/release-manifest.json` 发布流水线。
- [x] **Phase 5：外置脚本升级为纯正 ESM 模块 + 消灭独立 `剧情数据库.js` + 切换轻量 R2 Loader**
  - [x] `plot-logic`（剧情逻辑动态扫描当前绑定世界书规范化 `✍️` 条目生成 `STORY_MAP`，彻底移除独立 `剧情数据库.js`）
  - [x] `worldbook-ctrl`（世界书控制，10 个 ESM 子模块）
  - [x] `terminal`（「终端」= 原飞讯 + CG图鉴整合版，34 个 ESM 子模块，微信/QQ 风扁平双 Tab 栏，移除冗余 `CG图鉴` 垫片）
  - [x] `sync-hub`（云端同步中枢，`🔄 检查云端更新` 按钮）
  - [x] 卡内 4 个外置脚本全部切换为 `~7.6 KB` 的轻量 V2 R2 Loader（指向 `v2-beta/scripts/manifest.json`）
- [x] **Phase 6：仿《创世回廊》封面自检页 + 云端开局大厅 + 16 篇精选固定角色开局上云**
  - [x] `regex-cover`（`[封面]鸣潮封面`，6 项环境依赖绿灯自检 + 协议勾选记忆 + 跳转 `Swipe 1`）
  - [x] `regex-opening`（卡内瘦身为 `7.6 KB` 云端加载壳，完整大厅 `hall.<hash>.html` 与 16 篇精选角色固定开局全部部署至 `v2-beta/opening/`，`开场白索引跳转.js` 退役）

---

## 6. AI 每次开工的标准 SOP（压缩上下文后必看）

1. **读规则**：先读 `AGENTS.md` 与本文件 `ARCHITECTURE_V2.md`。
2. **读契约与清单**：打开目标包的 `SPEC.md` 与 `src_v2/shared/contracts/`；若目标包还没有 `SPEC.md`，**第一步永远是通读正式版源码写出完整 `SPEC.md` 给用户过目或自检，绝不直接写业务代码**。
3. **写代码**：遵循单文件 ≤ 350 行（硬上限 500 行）、零内联事件、零未登记全局变量、事件统一可销毁。
4. **跑机器质检**：运行 `npm run v2:verify` 与 `npm run v2:build`，所有检查项全绿（`0 errors`）才算完成。
5. **勾验收单**：对照 `SPEC.md` 逐项核验并更新勾选状态。
