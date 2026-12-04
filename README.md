# WuwaWorks — 鸣潮 SillyTavern 角色卡工程仓库

《鸣潮》（Wuthering Waves）SillyTavern 角色卡 **WuWa Solaris-3 MVU Edition** 的模块化源码与静态媒体资源仓库。

---

## 1. 三通道物理分离目录地图（GitHub / R2 / 本地酒馆）

为了避免源码、云端热更产物与本地角色卡散文件混放，工作区按职责严格划分为三个物理通道：

### 通道 A：GitHub 代码与静态素材（纳入 Git 版本控制，推送本仓库）

| 路径 | 内容与职责 | 运行时消费方式 |
|---|---|---|
| `src_v2/` | **V2 标准 ES Modules 纯源码**（9 个独立包 + 公共契约底座 + 构建质检工具，不含构建产物） | 编译后输出至 `dist_r2/` 与 `dist_card/` |
| `scripts_src/` | V1 历史外置脚本源码（过渡期保留备查） | 历史正式卡兼容维护 |
| `package.json` | 统一工程脚本命令入口（构建、质检、部署、同步、打包） | 本地 Node 工具链 |
| `ARCHITECTURE_V2.md` | V2 模块化架构宪章、包分层规范与防呆卡点说明 | 开发者 / AI 必读规范 |
| `TerminalIcons/` `Avatars/` `StandingIllus/` `Abby/` `Bozai/` `CharacterEmojis/` `GuguHetun/` `OpeningLogos/` `opening-music/` | 终端 UI 图标、头像、立绘、表情包、开场 Logo、开场配乐等非 NSFW 静态素材 | 卡片通过 jsDelivr (`wuwa-release@main/...`) 远程加载 |

### 通道 B：Cloudflare R2 云端热更新产物（`dist_r2/`，`.gitignore` 排除，专供上传 R2）

构建器将所有需要上传至 R2（`https://wuwaimages.dpdns.org`）的云端产物独立输出至 `dist_r2/<channel>/`，本地目录结构与云端桶路径 **1:1 完全镜像**：

```text
dist_r2/
└── v2-beta/                            # 对应 https://wuwaimages.dpdns.org/v2-beta/
    ├── release-manifest.json           # 云端同步总清单（指向正则清单与世界书镜像 + 更新公告）
    ├── scripts/
    │   ├── manifest.json               # 5 个热更脚本版本与 SHA-256 哈希清单
    │   ├── var_schema.<hash>.js        # 变量结构（MVU Zod Schema）
    │   ├── plot_logic.<hash>.js        # 剧情逻辑（自动扫描世界书 ✍️ 条目生成章节树）
    │   ├── worldbook_ctrl.<hash>.js    # 世界书控制
    │   ├── feixun.<hash>.js            # 终端（飞讯 + CG 图鉴整合版）
    │   └── sync_hub.<hash>.js          # 云端同步中枢
    ├── opening/
    │   ├── opening-manifest.json       # 云端开场大厅版本与哈希清单
    │   ├── hall.<hash>.html            # 完整开场大厅 HTML（含 5 步创建流程）
    │   ├── cover.png                   # 封面展示图
    │   └── presets/                    # 16+ 篇预设开场白 (.txt) + presets-manifest.json
    ├── regex/
    │   └── regex-manifest.json         # 全量 24 条官方正则快照（更新时保留玩家开关偏好）
    └── worldbook/
        └── wuwa-worldbook.<build>.bin  # 混淆编码（XOR+Base64）的主世界书整本镜像
```

> 另外，CG 角色插图源位于独立图包目录，通过 `node .zcode/upload-r2.mjs all` 幂等直传 R2 桶根路径。

### 通道 C：本地卡片同步与单卡快照（`.gitignore` 排除，仅本地使用）

| 路径 | 内容与职责 |
|---|---|
| `dist_card/` | 构建器生成的**本地卡片嵌入壳产物**：`loaders/`（5 个 ~9.5 KB 的轻量 R2 Loader）、`regex/`（4 个编译后正则 `.txt`）、`debug/`（未压缩可读合并包，供排错） |
| `tavern_sync/Character/WuWa Solaris-3 MVU Edition/` | 酒馆角色卡实时映射目录（`index.yaml`、`世界书/`、`正则/`、`脚本/`、`第一条消息/`、`头像.png`），通过 `tavern_sync watch` 实时同步进本地酒馆 |
| `Character/` | `bundle` 导出的单文件角色卡 PNG 快照及 `_仅chara.png` 去重瘦身版（体积约减半） |
| `WorldInfoWriter/` | 世界书条目撰写指导、更新公告草稿（`UPDATE_NOTE.md`）与每次修改前的历史备份 |

---

## 2. V2 打包与热更新运行机制一览

1. **卡片瘦身与脚本热更（5 个脚本全 Loader 化）**：
   - 卡内仅保留 `MVU` 远程引入（1 行）+ `变量结构`、`剧情逻辑`、`世界书控制`、`终端`、`云端同步` 共 **5 个轻量 R2 Loader 壳**（每个约 9.5 KB）。
   - 进卡时 Loader 静默拉取 `scripts/manifest.json`，比对 SHA-256 哈希命中 IndexedDB 缓存或拉取新包执行；正常启动全程零弹窗打扰，仅在断网回退缓存或报错时提示。
2. **双页极简占位开场 + 云端开局大厅**：
   - 第 0 楼默认仅含 2 页占位符：`Swipe 0 = 【鸣潮封面】`（本地轻量正则渲染环境自检与声明勾选，点击「踏入索拉里斯」翻至第 2 页）、`Swipe 1 = [角色创建与故事开场]`（`~7.9 KB` 云端加载壳拉取 `opening/hall.<hash>.html` 并缓存在 IndexedDB）。
   - 点击「选择预设开场白」可从云端拉取任一预设开场白，自动在末尾追加新开场页并触发 MVU 原生读取 `<initvar>` 初始变量，附带「返回开局选择」按钮。
3. **消灭独立剧情数据库（与世界书天然绑定）**：
   - `plot-logic` 在运行时直接扫描当前绑定主世界书的所有规范化 `✍️v{X.Y} P{N}：{章节名}` 条目动态生成 `STORY_MAP`，世界书更新到哪一章，剧情控制台自动拥有到哪一章。
4. **一键云端检查更新（`🔄 检查云端更新`）**：
   - 点击底部 `🔄 检查云端更新` 按钮，会一次性检查并原地热重载 5 个脚本、静默同步 24 条官方正则（100% 保留玩家本地开关状态），并在检测到世界书 `build` 号升高时弹窗展示更新日志，经玩家确认后整本替换主世界书。

---

## 3. 常用命令速查（根目录执行）

```powershell
# 1. 代码规范与 HTML/正则防呆质检（单文件行数、零内联事件、零未登记全局变量、div 配平、实体解码语法）
npm run v2:verify
npm run check:html

# 2. 仅本地编译（产出 dist_r2/ 与 dist_card/，不上传）
npm run v2:build

# 2b. 编译并导出可直接导入「酒馆助手」和「SillyTavern 正则」的 JSON 文件（协作者本地调试推荐）
npm run v2:export-th

# 3. 编译 + 安装 Loader/正则壳到本地卡片 + 打包全量发布包并一键部署至 R2 (v2-beta/)
npm run v2:deploy:beta

# 4. 将本地 Git 已提交的源码与静态素材增量同步至 GitHub (REST API)
npm run github:push

# 5. 酒馆同步与单卡 PNG 导出
npm run push          # 手动推送到酒馆
npm run pull          # 从酒馆拉取回本地
npm run bundle        # 打包生成单文件角色卡 PNG
```

---

## 4. 日常修改与发布固定 SOP

### 场景 1：修改脚本或界面正则（飞讯终端 / 剧情逻辑 / 世界书控制 / 变量结构 / 云端同步 / 状态栏 / 开场大厅 / 预设开场白）
1. **先备份**待改文件至 `WorldInfoWriter/备份_<事项>_<日期>/`。
2. **改源码**：只在 `src_v2/packages/<包名>/` 下对应模块编辑（严禁直接手改 `dist_r2/`、`dist_card/` 或 `tavern_sync/.../脚本/` 里的生成物）。
3. **部署 R2 与本地卡片**：
   - 若 `tavern_sync watch` 正在运行，先停止 `watch` → 执行 `npm run v2:deploy:beta` + `npm run check:html` → 重启 `watch`。
   - 玩家端刷新页面或点击 `🔄 检查云端更新` 即可生效，无需重导 PNG 卡。
4. **源码入库 GitHub**：
   ```powershell
   git add src_v2 package.json ARCHITECTURE_V2.md README.md
   git commit -m "feat/fix: 修改说明"
   npm run github:push
   ```

### 场景 2：新增或修改世界书条目（角色 / 剧情 / 设定）并推送云端世界书更新
1. 在 `tavern_sync/Character/WuWa Solaris-3 MVU Edition/世界书/` 与 `index.yaml` 编辑条目（新增剧情条目须遵循 `✍️v{X.Y} P{N}：{章节标题}` 命名规范）。
2. **递增世界书构建号**：修改 `index.yaml` 顶部 `版本:`（如 `v1201`）以及首个条目 `🔧[系统]世界书版本印章` 的 `build` 数字（如 `2026120101` → `2026120102`）。
3. **填写更新日志**：按天合并记录在根目录 `changelog.md` 顶部（只写玩家关心的修复与功能变化，不写代码实现细节）。
4. 停止 `watch` → 运行 `npm run v2:deploy:beta` → 对生成的 PNG 运行 `node .zcode/ejs_check4.mjs` 确认 `0 errors` → 重启 `watch`。

### 场景 3：新增头像 / 立绘 / 表情包 / BGM（GitHub 静态素材）或 CG 插图（R2 图包）
- **头像 / 立绘 / 表情包 / BGM**：放入根目录对应素材文件夹（`Avatars/`、`StandingIllus/`、`CharacterEmojis/` 等） → `git add <目录>` → `git commit -m "chore: 新增素材"` → `npm run github:push`。
- **CG 插图**：放入本地 `webp_output` 对应角色目录 → `node .zcode/upload-r2.mjs all` → 若新增了场景，同步更新 `cg_map.json`。

### 场景 4：导出独立角色卡 PNG（供平台发卡留档）
1. 停止 `watch`，确认已跑过最新的 `npm run v2:package` 或 `npm run v2:deploy:beta`。
2. 将 `tavern_sync/Character/WuWa Solaris-3 MVU Edition/WuWa Solaris-3 MVU Edition.png` 复制到 `Character/WuWa Solaris-3 MVU Edition_YYYY-MM-DD_HHmm.png`。
3. 生成去重瘦身版并跑全量校验：
   ```powershell
   node .zcode/strip-ccv3.mjs "Character/WuWa Solaris-3 MVU Edition_YYYY-MM-DD_HHmm.png" "Character/WuWa Solaris-3 MVU Edition_YYYY-MM-DD_HHmm_仅chara.png"
   node .zcode/ejs_check4.mjs "Character/WuWa Solaris-3 MVU Edition_YYYY-MM-DD_HHmm.png"
   ```
4. 重启 `watch`。

---

## 5. 协作者本地开发与导入酒馆测试指南

克隆本仓库后，无需任何云端密钥或本机私有同步目录，即可独立修改 `src_v2/` 下全部脚本与正则并导出至酒馆助手测试：

```powershell
# 1. 安装构建依赖（仅需 esbuild）
npm install

# 2. 修改 src_v2/packages/<包名>/ 源码后，编译并导出酒馆导入包
npm run v2:export-th

# 可选：只编译导出单个包 / 导出未压缩可读代码
npm run v2:export-th -- terminal
npm run v2:export-th -- --readable
```

导出产物位于 `dist_card/tavern_import/`：
- **酒馆助手脚本**（`dist_card/tavern_import/scripts/`）：
  - **一键全导**：在酒馆助手 →「导入」中选择 `酒馆助手脚本文件夹-鸣潮V2全量.json`，会作为一个独立文件夹导入全部 5 个完整版脚本（自带按钮配置，不走云端 Loader）。
  - **单导 / 多选批量导**：也可按需选择单个或多个 `酒馆助手脚本-<名称>.json`。
  - 测试时先关闭原卡内对应的旧脚本，勾选新导入脚本（或文件夹总开关）即可生效；测完删除测试文件夹即可还原。
- **SillyTavern 正则**（`dist_card/tavern_import/regex/`）：
  - 支持直接导入 `正则-鸣潮V2全量.json`（JSON 数组一键导入 4 条正则，开场白已自动内嵌本地完整大厅 HTML）或单个 `正则-<名称>.json`。
  - 本地调试正则期间，建议暂时关闭原卡里的「云端同步」脚本，避免联网检查更新时将本地修改同步回线上版本。

---

## 6. UI 文案与界面设计红线

凡是玩家在前端界面（状态栏、飞讯终端、开场大厅、剧情控制台、世界书控制、弹窗与提示）中能看到的文字与排版，必须严格遵守以下规则：

1. **严禁提示词与内部机制泄露**：绝不允许把写给 AI 的提示词说明、内部架构/实现注释、变量路径或重构备注（如「独立于剧情触发器」「来自 MVU 剧情.约定」「静态锚点」「动态资料」「双通道」「只读派生」「V2 CLOUD EDITION」）写入任何 UI 标题、括号、副标题、占位符或弹窗中。
2. **玩家视角、克制直白**：界面文字只写玩家关心的直白中文短语（如 `约定`、`补充设定`、`暂无待履行约定`），严禁中二文案、邀功式自我介绍或堆砌技术元数据。
3. **紧凑分层与防溢出**：带文字的按钮禁止复用固定宽高的小圆图标样式；长段说明优先收进鼠标悬浮气泡（Tooltip），不平铺占满版面；信息块按「核心摘要 → 状态条 → 分组详情」归并，避免零碎堆砌。
