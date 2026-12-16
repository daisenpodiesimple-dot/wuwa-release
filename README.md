# WuwaWorks — 鸣潮 SillyTavern 角色卡工程仓库

《鸣潮》（Wuthering Waves）SillyTavern 角色卡 **WuWa Solaris-3 MVU Edition** 的 V2 模块化源码、本地测试卡与静态媒体资源仓库。

- **脚本与正则代码真源**：[`src_v2/`](./src_v2/)（ES Modules，含 **6 个脚本包 + 3 个正则包 = 9 个独立业务包**、公共契约与工具链）。
- **开箱即用本地测试卡**：[`dev_card/`](./dev_card/)（含完整的独立开发卡 `WuWa Solaris-3 MVU Dev`、测试世界书 `WuWa World Info MVU Dev` 以及免配置 `dev_card/sync/` 同步运行目录，克隆后可直接热同步到本地 SillyTavern 联调脚本与世界书）。
- **状态栏架构说明**：状态栏完整业务已独立为脚本包 [`src_v2/packages/status-bar/`](./src_v2/packages/status-bar/)（`状态栏.js`），原状态栏局部正则已退役，修改状态栏功能请直接前往 `status-bar`。

---

## 1. 快速导航

| 我想了解 / 查阅 | 直达入口 | 适用对象 |
|---|---|---|
| 本地开发测试卡一键热同步与离线打包指南 | [dev_card/README.md](./dev_card/README.md) | 外部贡献者 / 维护者 |
| 贡献流程、PR 规范与提交自检清单 | [CONTRIBUTING.md](./CONTRIBUTING.md) | 外部贡献者 |
| AI 协作规则与通用编码红线（公共版） | [CLAUDE.md](./CLAUDE.md) | 外部贡献者 / AI 助手 |
| V2 开发总入口与九包路由表（L0 索引） | [src_v2/INDEX.md](./src_v2/INDEX.md) | 开发者 / AI 助手 |
| 跨包契约、全局键与事件总线大地图（L1 索引） | [src_v2/MODULE_INDEX.md](./src_v2/MODULE_INDEX.md) | 跨包改动 / 联调 |
| V2 架构总宪章与技术规范 | [ARCHITECTURE_V2.md](./ARCHITECTURE_V2.md) | 架构设计查阅 |

---

## 2. 本地开发与酒馆热同步（克隆即用）

克隆本仓库后，无需任何云端密钥、私有目录或手工修改 YAML，即可直接编译、单测并实时同步测试卡到本地酒馆：

### 快速接入本地 SillyTavern（3 步）

1. **安装依赖**（建议使用 Node.js 22+）：
   ```bash
   npm install
   ```
2. **一次性配置酒馆全局同步脚本**（需酒馆助手 `TavernHelper >= 4.7.9`）：
   - 在酒馆打开 **酒馆助手 → 脚本 → 新建全局脚本**，启用并写入：
     ```js
     import 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_sync/dist/script.js';
     ```
   - 若无法访问 CDN，直接复制 [`dev_card/sync/script.js`](./dev_card/sync/script.js) 的全文粘贴到该全局脚本即可。
3. **启动自动编译与实时热同步**：
   ```bash
   npm run dev:auto
   ```
   - 保持酒馆页面打开，首次运行即自动编译并在本地酒馆创建 **`WuWa Solaris-3 MVU Dev`** 与独立世界书 **`WuWa World Info MVU Dev`**（与正式卡隔离，不覆盖正式存档或世界书）。
   - 后续修改 `src_v2/` 或 `dev_card/card/世界书/` 中的任意文件都会实时同步进酒馆。

### 其他常用本地开发与校验命令

```bash
# 离线打包完整测试卡 PNG（输出至 dev_card/exports/WuWa Solaris-3 MVU Dev.png，可直接拖入酒馆导入）
npm run dev:bundle

# 一键全检（编译构建 + 严格索引与规范质检 + 全量单元测试，提 PR 前必跑）
npm run v2:check

# 增删文件或修改导出后，刷新各层开发索引
npm run v2:index

# 按关键词反查目标模块与源码行号
npm run v2:index:find -- <关键词>

# 编译并导出可直接导入「酒馆助手」和「SillyTavern 正则」的 JSON 测试包
npm run v2:export-th

# 生成终端离线预览页面（输出至 dist_card/terminal-preview.html）
npm run v2:preview
```

> 详细说明（含 `dev:watch`、`dev:build -- --no-minify`、`dev:push` 与目录映射）见 [dev_card/README.md](./dev_card/README.md)。

---

## 3. 仓库目录与 9 包架构总览

### GitHub 跟踪内容（源码、测试卡与静态素材）

| 路径 | 内容与职责 | 运行时消费方式 |
|---|---|---|
| [`src_v2/`](./src_v2/) | **V2 标准 ES Modules 纯源码**（6 脚本 + 3 正则共 9 个包、公共契约底座、单测与构建质检工具，不含构建产物） | 编译后输出至 `dev_card/card/`、`dist_card/` 与 `dist_r2/v2-beta/` |
| [`dev_card/`](./dev_card/) | **本地开发测试卡与内置同步运行目录**（`card/` 含测试卡配置、完整世界书与非模块化正则；`sync/` 含通用 `tavern_sync` 运行时与免配置 YAML） | 通过 `npm run dev:auto` / `dev:bundle` 同步或导入本地酒馆 |
| `package.json` | 工程脚本命令入口（本地测试卡、构建、索引、质检、单测、导出） | 本地 Node 工具链 |
| `CONTRIBUTING.md` / `CLAUDE.md` | 贡献者指南、公共 AI 开发红线与协作规范 | 开发者 / AI 助手阅读 |
| `ARCHITECTURE_V2.md` | V2 模块化架构宪章与技术方案 | 架构参考 |
| `TerminalIcons/` `Avatars/` `StandingIllus/` `Abby/` `Bozai/` `CharacterEmojis/` `FactionLogos/` `Fonts/` `GuguHetun/` `JourneyArt/` `OpeningLogos/` `opening-music/` | 终端 UI 图标、头像、立绘、表情包、阵营图标、字体、旅途插画、开场 Logo 与配乐等非 NSFW 静态素材 | 卡片通过 jsDelivr (`wuwa-release@main/...`) 远程加载 |

### 9 个独立业务包（`src_v2/packages/`）

- **6 个脚本包**（`kind: "script"`）：
  - `var-schema`（`变量结构.js`）：MVU Zod Schema 与 V1 存档兼容迁移
  - `plot-logic`（`剧情逻辑.js`）：动态扫描绑定世界书 `✍️` 条目生成 `STORY_MAP`、行迹与状态机
  - `worldbook-ctrl`（`世界书控制.js`）：世界书绿蓝灯开关与 Pro/Lite 队列控制
  - `status-bar`（`状态栏.js`）：独立状态栏面板、悬浮窗、立绘池与 MVU 编辑
  - `terminal`（`飞讯.js`）：终端整合包（飞讯聊天、好友动态、索拉论坛、地区委托、故事神鱼、先约电台、CG 图鉴）
  - `sync-hub`（`云端同步.js`）：6 个脚本原地热更新、24 条官方正则静默同步与世界书整本更新
- **3 个正则包**（`kind: "regex"`）：
  - `regex-cover`（`[封面]鸣潮封面.txt`）：Swipe 0 封面展示、环境自检与协议勾选
  - `regex-opening`（`[开场白]鸣潮开场.txt`）：Swipe 1 云端开局大厅与精选预设开场白画廊
  - `regex-feixun-phone`（`[美化]飞讯记录小手机.txt`）：楼层 `<feixun_log>` 解析与折叠小手机

### V2 运行与热更新机制概览

1. **脚本轻量 Loader 化（6 个脚本）**：正式卡内仅保留 `MVU` 远程引入与 6 个轻量云端 Loader 壳，进卡静默比对哈希并命中 IndexedDB 缓存或拉取更新，正常启动零弹窗打扰。
2. **双页极简占位开场 + 开局大厅**：第 0 楼默认仅含 `Swipe 0 = 【鸣潮封面】` 与 `Swipe 1 = [角色创建与故事开场]`；选择预设开场白时加载文本并调用 MVU 原生 `<initvar>` 初始化变量。
3. **剧情与世界书天然绑定**：`plot-logic` 运行时直接扫描当前绑定主世界书规范化 `✍️v{X.Y} P{N}：{章节名}` 条目生成 `STORY_MAP`。
4. **一键云端检查更新（`🔄 检查云端更新`）**：检查并热重载 6 个脚本、静默同步 24 条官方正则（保留玩家本地开关偏好），并在世界书版本更新时弹窗确认后整本替换主世界书。

---

## 4. UI 文案与界面设计红线

凡是玩家在前端界面（状态栏、终端、开场大厅、剧情控制台、世界书控制、弹窗与提示）中能看到的文字与排版，必须严格遵守：

1. **严禁提示词与内部机制泄露**：绝不允许把写给 AI 的提示词说明、内部架构备注、变量路径或技术元数据（如「独立于剧情触发器」「来自 MVU 剧情.约定」「静态锚点」「双通道」「只读派生」「V2 CLOUD EDITION」）写入任何 UI 标题、括号、副标题、占位符或弹窗中。
2. **玩家视角、克制直白**：界面文字只写玩家关心的直白中文短语（如 `正在加载...`、`选择预设开场白`、`踏入索拉里斯`、`终端`、`当前已是最新版本`），严禁中二文案或邀功式自我介绍。
3. **紧凑分层与防溢出**：带文字的按钮禁止复用固定宽高的小圆图标样式；长段说明优先收进悬浮提示（Tooltip），信息块按核心摘要、状态条与分组详情合理归并。

---

## 5. 维护者本机发布说明

> ⚠️ **仅维护者本机使用，外部贡献者无需执行**：以下产物目录（`dist_r2/`、`dist_card/`、`tavern_sync/`、`Character/`）与发布命令依赖维护者本机环境与私有配置，外部克隆仓库后无需执行；日常开发与提 PR 只需使用第 2 节的 `npm run dev:auto`、`npm run dev:bundle` 与 `npm run v2:check`。

### 本机构建产物通道

- **Cloudflare R2 云端产物（`dist_r2/v2-beta/`，`.gitignore` 排除）**：包含 `release-manifest.json`、`scripts/`（6 个带哈希脚本包 + `manifest.json`）、`opening/`、`regex/regex-manifest.json`（24 条官方正则快照）及世界书更新包。
- **本地正式卡壳与同步（`dist_card/`、`tavern_sync/`、`Character/`，`.gitignore` 排除）**：`dist_card/` 存放 6 个 Loader、3 个编译正则与调试包；`tavern_sync/` 同步本地正式卡；`Character/` 存放单文件 PNG 快照。

### 维护者常用发布命令

```powershell
# 测试卡世界书合并回正式卡（先预览，确认后再合入并自动备份）
npm run dev:promote-wb -- --dry-run
npm run dev:promote-wb

# 停止正式卡 tavern_sync watch 后，编译、写入正式卡壳并部署至 R2 (v2-beta/)
npm run v2:deploy:beta

# 校验正式卡正则 HTML 结构（依赖本地同步目录）
npm run check:html

# 将本地 Git 已提交的源码、测试卡与静态素材推送至 GitHub
npm run github:push

# 本地正式卡手动同步与单卡 PNG 打包
npm run push
npm run pull
npm run bundle
```
