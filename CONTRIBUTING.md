# 参与贡献（3 分钟 PR 上手指南）

欢迎给 **鸣潮：索拉里斯-3 MVU 角色卡（V2）** 提 PR。本文只列外部贡献者实际需要的内容，按下面四步即可完成改码、本地校验与酒馆实测。

---

## 1. 本仓托管范围

- **可通过 PR 修改的内容**：
  - `src_v2/` 下的前端脚本（6 个脚本包 + `shared/` 公共层 + `tools/` 工具 + `tests/` 单测）
  - `src_v2/packages/regex-*` 下的 4 个卡片正则包
  - 根目录静态图片与音频素材目录（如 `TerminalIcons/`、`Avatars/`、`StandingIllus/`、`CharacterEmojis/`、`opening-music/` 等）
- **不由本仓 PR 直接修改的内容**：
  - 世界书条目文本、云端 R2 热更包发布与独立发卡封装由维护者本机处理。如果你的功能需要联动调整世界书，请在 PR 描述中说明需求。
- **常见误区提示**：
  - 改状态栏业务逻辑请前往 `src_v2/packages/status-bar/`；`src_v2/packages/regex-status-bar/` 仅是剥离 `<StatusPlaceHolderImpl/>` 的空壳。

---

## 2. 极简目录速查

| 路径 | 用途 |
|---|---|
| [src_v2/INDEX.md](./src_v2/INDEX.md) | **开发总入口（L0）**：10 个包的路由表、对应单测与禁全读黑名单 |
| [src_v2/MODULE_INDEX.md](./src_v2/MODULE_INDEX.md) | **跨包契约图（L1）**：`shared/` 公共模块与全局契约键索引 |
| [CLAUDE.md](./CLAUDE.md) | **工程红线与 AI 协作规则**：文件粒度、零内联事件、原生 API、正则与文案规范 |
| `src_v2/packages/<pkg>/SPEC.md` | 各包的功能边界、输入输出契约与验收要点 |
| `src_v2/packages/<pkg>/INDEX.md` | 各包的模块导出清单与行号切片定位表 |
| `Abby/`、`Avatars/`、`TerminalIcons/` 等 11 个目录 | 纯静态图片/音频素材，供卡片通过 jsDelivr 链接引用 |

---

## 3. 本地开发与酒馆实测 4 步流程

1. **安装依赖**（建议使用 Node.js 22+）：
   ```bash
   npm install
   ```
2. **定位并修改源码**：
   - 先查 [src_v2/INDEX.md](./src_v2/INDEX.md) 找到对应包，再按 [CLAUDE.md](./CLAUDE.md) 的规范修改 `src_v2/` 下源码。
3. **刷新自动索引**（新增/删除文件或导出符号后必跑）：
   ```bash
   npm run v2:index
   ```
4. **运行本地全量校验与单测**：
   ```bash
   npm run v2:check
   ```
   > `v2:check` 会依次运行 `v2:build`、`v2:verify -- --strict-index` 与 `npm test`。**注意**：直接运行 `npm test` 依赖构建产物，首次运行或改码后请使用 `npm run v2:check`（或先 `npm run v2:build` 再 `npm test`）。

### 可选：导入本地酒馆实测 / 浏览器预览

- **导出酒馆测试包**：
  ```bash
  npm run v2:export-th
  ```
  会在 `dist_card/` 生成可直接导入本地 SillyTavern（酒馆助手脚本 + 正则 JSON）的测试文件，无需本地私有同步目录即可运行。
- **浏览器本地预览终端**：
  ```bash
  npm run v2:preview
  ```
  生成 `dist_card/terminal-preview.html`，无需启动酒馆即可用浏览器查看终端界面与交互效果。

---

## 4. 命令边界区分

### 水友可用命令（克隆仓库即可运行）

| 命令 | 作用 |
|---|---|
| `npm run v2:check` | **推荐必跑**：构建 + 严格索引/规范校验 + 全量单测 |
| `npm run v2:index` | 刷新各包 `INDEX.md` 自动区与全局索引 |
| `npm run v2:index:find -- <关键词>` | 按关键词反查源码符号与位置 |
| `npm run v2:build`（或 `npm run build`） | 编译 V2 脚本与正则产物至 `dist_card/` 与 `dist_r2/` |
| `npm run v2:verify` | 执行代码粒度、零内联事件、全局登记等静态检查 |
| `npm test` | 运行 `src_v2/tests/*.test.mjs`（需先至少执行过一次 `v2:build`） |
| `npm run v2:export-th` | 导出酒馆助手与正则 JSON 供本地导入测试 |
| `npm run v2:preview` | 生成终端本地预览 HTML |

### 仅维护者本机命令（无需运行）

以下命令依赖维护者本机同步目录或私有发布配置，在外部克隆仓库中运行会直接报错，提 PR 时**不需要**执行：

- `check:html`、`v2:sync`、`v2:loader`、`v2:package`、`v2:deploy:beta`
- `github:push`、`push`、`pull`、`bundle`、`export:cloud`

---

## 5. PR 变更说明写法

- 请在 PR 描述顶部用 **1~2 句面向玩家的大白话**描述本次可见的功能变化或修复了什么问题，**维护者合入时会统一整理记入更新日志**。
- **写法要点**：
  - ✅ 写玩家能感知的结果（例如：`修复飞讯聊天切换角色后未读角标未清零的问题。`）
  - ❌ 不要写内部类名、函数名、变量名、文件重构或底层实现细节，也不要使用中二或夸张宣传语。
