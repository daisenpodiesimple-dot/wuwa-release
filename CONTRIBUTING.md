# 参与贡献（3 分钟 PR 上手指南）

欢迎给 **鸣潮：索拉里斯-3 MVU 角色卡（V2）** 提 PR。本文只列贡献者实际需要的内容，克隆仓库后即可完成改码、酒馆实时热同步测试与本地全量校验。

---

## 1. 本仓托管范围

- **可通过 PR 修改的内容**：
  - `src_v2/` 下的前端脚本（6 个脚本包 + `shared/` 公共层 + `tools/` 工具 + `tests/` 单测）
  - `src_v2/packages/regex-*` 下的 3 个卡片正则包
  - `dev_card/card/世界书/` 与 `dev_card/card/index.yaml` 中的开发测试卡世界书条目与配置（合入后由维护者审核并合并至正式发布版）
  - 根目录静态图片与音频素材目录（如 `TerminalIcons/`、`Avatars/`、`StandingIllus/`、`CharacterEmojis/`、`opening-music/` 等）
- **仅维护者本机处理的内容**：
  - 正式卡云端热更包发布与独立正式发卡封装由维护者本机处理。
- **常见误区提示**：
  - 改状态栏业务逻辑请直接前往 `src_v2/packages/status-bar/`（原状态栏局部正则已退役）。
  - 脚本与模块化正则唯一源码在 `src_v2/`，`dev_card/card/脚本/*.js` 以及 `dev_card/card/正则/` 中对应的 3 个编译正则属于本地编译产物，已自动忽略，无需手改或提交。

---

## 2. 极简目录速查

| 路径 | 用途 |
|---|---|
| [dev_card/README.md](./dev_card/README.md) | **本地测试卡与热同步说明**：免配置同步、世界书调试与离线 PNG 打包 |
| [src_v2/INDEX.md](./src_v2/INDEX.md) | **开发总入口（L0）**：9 个包的路由表、对应单测与禁全读黑名单 |
| [src_v2/MODULE_INDEX.md](./src_v2/MODULE_INDEX.md) | **跨包契约图（L1）**：`shared/` 公共模块与全局契约键索引 |
| [CLAUDE.md](./CLAUDE.md) | **工程红线与 AI 协作规则**：文件粒度、零内联事件、原生 API、正则与文案规范 |
| `src_v2/packages/<pkg>/SPEC.md` | 各包的功能边界、输入输出契约与验收要点 |
| `src_v2/packages/<pkg>/INDEX.md` | 各包的模块导出清单与行号切片定位表 |
| `dev_card/card/` 与 `dev_card/sync/` | 本地测试卡（含完整世界书与正则）及内置 `tavern_sync` 免配置运行目录 |
| `Abby/`、`Avatars/`、`TerminalIcons/`、`Fonts/` 等 12 个目录 | 纯静态图片、字体与音频素材，供卡片通过 jsDelivr 链接引用 |

---

## 3. 本地开发与酒馆热同步实测流程

### 第 1 步：安装依赖

克隆仓库后在根目录执行（建议使用 Node.js 22+）：

```bash
npm install
```

### 第 2 步：在酒馆配置一次全局同步脚本（仅首次需要）

在 SillyTavern（需安装 **酒馆助手 TavernHelper >= 4.7.9**）中：打开 **酒馆助手 → 脚本 → 新建全局脚本**，启用并写入以下 1 行代码：

```js
import 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_sync/dist/script.js';
```

> 若无法访问 CDN，直接复制本仓库 [`dev_card/sync/script.js`](./dev_card/sync/script.js) 的全部内容粘贴到该全局脚本中即可。

### 第 3 步：启动自动编译与热同步（无需手改 YAML 或手动导卡）

保持酒馆页面打开，在仓库根目录运行：

```bash
npm run dev:auto
```

- 首次运行会自动编译 `src_v2/`，并在本地酒馆自动创建测试角色卡 **`WuWa Solaris-3 MVU Dev`** 与独立世界书 **`WuWa World Info MVU Dev`**，不覆盖你的正式卡。
- 之后修改 `src_v2/` 源码或 `dev_card/card/世界书/` 条目，均会自动重编并热同步到酒馆。
- **离线手动导入方式**：若不想配置全局同步脚本，可运行 `npm run dev:bundle` 生成 `dev_card/exports/WuWa Solaris-3 MVU Dev.png`，直接拖入酒馆导入测试；也可以运行 `npm run v2:export-th` 导出单个脚本与正则 JSON，或运行 `npm run v2:preview` 在浏览器离线预览终端页面。

### 第 4 步：提交 PR 前运行索引与全量校验

1. **定位并修改源码**：先查 [src_v2/INDEX.md](./src_v2/INDEX.md) 找到目标包，按 [CLAUDE.md](./CLAUDE.md) 规范修改。
2. **刷新自动索引**（新增/删除源码文件或导出符号后必跑）：
   ```bash
   npm run v2:index
   ```
3. **运行本地全量校验与单测**：
   ```bash
   npm run v2:check
   ```
   > `v2:check` 会依次运行 `v2:build`、`v2:verify -- --strict-index` 与 `npm test`。首次运行或改码后请使用 `npm run v2:check`（或先 `npm run v2:build` 再 `npm test`）。

---

## 4. 命令边界区分

### 贡献者可用命令（克隆仓库即可运行）

| 命令 | 作用 |
|---|---|
| `npm run dev:auto` | **推荐实测**：自动构建 `src_v2/`、自动导入并实时热同步 `WuWa Solaris-3 MVU Dev` 到本地酒馆 |
| `npm run dev:watch` | 仅监听 `dev_card/card/` 并同步到酒馆（缺少编译脚本时自动先构建） |
| `npm run dev:build` | 纯本地模式编译测试卡脚本与正则至 `dev_card/card/`（支持 `-- --no-minify`） |
| `npm run dev:push` | 编译并执行一次单次推送到酒馆 |
| `npm run dev:bundle` | 编译并导出完整离线 PNG 角色卡至 `dev_card/exports/WuWa Solaris-3 MVU Dev.png` |
| `npm run v2:check` | **PR 前必跑**：构建 + 严格索引/规范校验 + 全量单测 |
| `npm run v2:index` | 刷新各包 `INDEX.md` 自动区与全局索引 |
| `npm run v2:index:find -- <关键词>` | 按关键词反查源码符号与位置 |
| `npm run v2:build`（或 `npm run build`） | 编译 V2 脚本与正则产物至 `dist_card/` 与 `dist_r2/` |
| `npm run v2:verify` | 执行代码粒度、零内联事件、全局登记等静态检查 |
| `npm test` | 运行 `src_v2/tests/*.test.mjs`（需先至少执行过一次 `v2:build`） |
| `npm run v2:export-th` | 导出酒馆助手与正则 JSON 供手动导入测试 |
| `npm run v2:preview` | 生成终端本地预览 HTML（`dist_card/terminal-preview.html`） |

### 仅维护者本机命令（无需运行）

以下命令依赖维护者本机正式卡同步目录或私有发布配置，在外部克隆仓库中运行会报错，提 PR 时**不需要**执行：

- `dev:init`、`dev:promote-wb`、`dev:pull-prod-wb`
- `check:html`、`v2:sync`、`v2:loader`、`v2:package`、`v2:deploy:beta`
- `github:push`、`push`、`pull`、`bundle`、`export:cloud`

---

## 5. PR 变更说明写法

- 请在 PR 描述顶部用 **1~2 句面向玩家的大白话**描述本次可见的功能变化或修复了什么问题，**维护者合入时会统一整理记入更新日志**。
- **写法要点**：
  - ✅ 写玩家能感知的结果（例如：`修复飞讯聊天切换角色后未读角标未清零的问题。`）
  - ❌ 不要写内部类名、函数名、变量名、文件重构或底层实现细节，也不要使用中二或夸张宣传语。
