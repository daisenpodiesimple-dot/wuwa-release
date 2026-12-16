# 本地测试卡开发说明

本目录包含可直接使用的本地开发测试卡（`WuWa Solaris-3 MVU Dev` / 世界书 `WuWa World Info MVU Dev`）及内置同步运行环境（`dev_card/sync/`）。克隆仓库后无需手改任何 YAML，也不会触碰正式卡或云端发布通道。

## 1. 为什么与正式卡分离

正式卡（`WuWa Solaris-3 MVU Edition` / 世界书 `WuWa World Info MVU`）运行时通过轻量化 Loader 从云端拉取脚本、开场大厅与更新包。本地测试卡与之完全物理隔离：

- **完整本地脚本**：直接将 `src_v2/` 编译为完整脚本原文写入 `dev_card/card/脚本/`，不经过云端 Loader。
- **独立完整世界书**：使用独立的 `WuWa World Info MVU Dev` 世界书，可自由增删改条目，不会覆盖正式卡世界书。
- **纯本地开场大厅与预设**：编译时将开场大厅与全部内置预设开场白打包进本地脚本，通过本地桥接正则加载，不请求云端代码或大厅页面。
- **禁止云端覆写**：开启本地测试模式后，云端同步脚本会跳过自动更新检查与写回操作，防止本地改动被线上版本覆盖。
- **开箱即用同步目录**：`dev_card/sync/` 内置独立版 `tavern_sync.mjs`、`script.js` 与免配置的 `tavern_sync.yaml`（已省略 `user名称` 字段，所有用户通用，且与维护者本机正式卡同步目录完全隔离）。
- **零误发布风险**：所有 `dev:*` 命令仅在本地读写 `dev_card/`，默认不上传云端、不推送远端仓库、不改动正式卡目录。

## 2. 3 步快速上手（克隆即热同步）

### 第 1 步：安装依赖

在仓库根目录执行（建议使用 Node.js 22+）：

```bash
npm install
```

### 第 2 步：在酒馆中配置一次同步脚本（仅首次需要）

确保 SillyTavern 已安装 **酒馆助手（TavernHelper）>= 4.7.9**：

1. 打开酒馆 → **酒馆助手** → **脚本** → 新建一个**全局脚本**并启用。
2. 写入以下 1 行代码并保存：

```js
import 'https://testingcf.jsdelivr.net/gh/StageDog/tavern_sync/dist/script.js';
```

> 若网络环境无法访问 CDN，直接打开本仓库的 [`dev_card/sync/script.js`](./sync/script.js)，将全文复制粘贴到该全局脚本中即可，效果完全一致。

### 第 3 步：启动自动编译与热同步（或离线导出 PNG）

**方式 A：一键自动编译 + 实时热同步（推荐）**

保持酒馆网页处于打开状态，在仓库根目录执行：

```bash
npm run dev:auto
```

- 无需手动修改 YAML，也无需提前导入 PNG 角色卡。
- 首次连接会自动编译 `src_v2/`，并在本地酒馆中自动创建/更新角色卡 **`WuWa Solaris-3 MVU Dev`** 与绑定世界书 **`WuWa World Info MVU Dev`**。
- 后续修改 `src_v2/`（自动重编）或直接编辑 `dev_card/card/世界书/*.txt`、`dev_card/card/index.yaml`，改动都会实时同步到酒馆。

如果只修改世界书、不需要监听 `src_v2/` 重编，也可以直接运行：

```bash
npm run dev:watch
```

> 首次克隆后若尚未编译本地脚本或模块化正则，`npm run dev:watch` 也会先自动执行一次本地构建，再启动监听。  
> `tavern_sync` 固定使用本机 `6620` 端口，同一时间只能运行一个 `watch` 进程。若端口被占用，命令会自动检查 PID 并提示先停止旧进程。

**方式 B：离线导出 PNG 手动导入（无需酒馆全局脚本）**

如果暂不使用实时热同步，可以直接打包独立 PNG 角色卡：

```bash
npm run dev:bundle
```

命令会在 `dev_card/exports/WuWa Solaris-3 MVU Dev.png` 生成完整测试卡（含全部本地脚本、正则与世界书），直接拖入酒馆导入即可测试。如需保留未压缩脚本便于断点调试，可追加 `-- --no-minify`。

## 3. 常用命令速查表

| 命令 | 说明 |
|---|---|
| `npm run dev:auto` | **推荐**：编译 `src_v2/`、监听源码自动重编，并联动 `tavern_sync` 实时导入与热同步到酒馆 |
| `npm run dev:watch` | 实时监听 `dev_card/card/` 并同步到酒馆（若本地脚本尚未构建会自动先编译） |
| `npm run dev:build` | 纯本地模式编译 `src_v2/` 到 `dev_card/card/`（传 `-- --no-minify` 输出未压缩脚本） |
| `npm run dev:sync` | `dev:build` 的别名，仅更新本地测试卡目录，不触碰正式卡与云端 |
| `npm run dev:push` | 编译并执行一次单次推送（支持 `-- --skip-build`、`-- --timeout <秒>`） |
| `npm run dev:bundle` | 编译并导出独立可导入 PNG 至 `dev_card/exports/WuWa Solaris-3 MVU Dev.png` |
| `npm run dev:init` | （仅维护者本机）从本地正式卡初始化 `dev_card/card/` 并执行首次编译 |
| `npm run dev:promote-wb` | （仅维护者本机）将测试卡的世界书改动先备份再合并回正式卡（支持 `-- --dry-run` 预览差异） |
| `npm run dev:pull-prod-wb` | （仅维护者本机）将正式卡最新世界书同步到测试卡（支持 `-- --dry-run` 预览） |

## 4. 文件同步目录映射表

| 修改位置 | 编译 / 处理产物 | 同步到酒馆的目标 |
|---|---|---|
| `src_v2/packages/`（6 个功能脚本包）与 `src_v2/shared/` | `dev_card/card/脚本/*.js`（完整本地脚本，不入 Git） | 角色卡 `WuWa Solaris-3 MVU Dev` → 脚本库 |
| `src_v2/packages/regex-cover/`、`regex-feixun-phone/`、`regex-opening/`（3 个模块化正则包） | `dev_card/card/正则/` 对应 3 个编译正则（不入 Git；开场大厅与预设内嵌于本地 `云端同步.js`） | 角色卡 `WuWa Solaris-3 MVU Dev` → 局部正则 |
| `dev_card/card/世界书/*.txt` 与 `dev_card/card/index.yaml`（`版本` / `条目`） | 直接读取，不经编译（路径统一使用 `/` 兼容全平台） | 世界书 `WuWa World Info MVU Dev` |
| `dev_card/card/正则/*.txt`（其余 5 条静态轻量局部正则，与 3 个模块化正则共 8 条） | 直接读取 | 角色卡 `WuWa Solaris-3 MVU Dev` → 局部正则 |
| `dev_card/card/` 整卡（运行 `npm run dev:bundle`） | `dev_card/exports/WuWa Solaris-3 MVU Dev.png`（不入 Git） | 手动导入酒馆后生成 `WuWa Solaris-3 MVU Dev` 与 `WuWa World Info MVU Dev` |

## 5. 本地测试完成后如何提交或合并正式版

1. **外部贡献者提 PR**
   - 脚本与模块化正则改动请在 `src_v2/` 中完成（`dev_card/card/脚本/*.js` 以及 `dev_card/card/正则/` 中的 3 个编译模块化正则均已被 `.gitignore` 忽略，由 `dev:build` / `dev:watch` / `dev:auto` 自动生成，无需提交）；世界书与其余 5 条静态轻量正则可直接编辑 `dev_card/card/` 对应文件。
   - 提交前执行 `npm run v2:index`（如增删源码文件或导出接口）与 `npm run v2:check`，确认全部构建与单测通过。
2. **维护者合入正式卡**
   - **脚本、正则或开场大厅**：唯一真源始终是 `src_v2/`，停止测试卡 `watch` 并通过 `npm run v2:check` 后，按正式发版流程构建并发布。
   - **世界书改动**：先执行 `npm run dev:promote-wb -- --dry-run` 预览条目与版本号差异，确认无误后再运行 `npm run dev:promote-wb` 自动备份并合入正式卡（自动保持正式卡原有路径格式、世界书名与脚本配置不受影响）。
   - **正式卡世界书先行更新时**：运行 `npm run dev:pull-prod-wb -- --dry-run` 预览后执行 `npm run dev:pull-prod-wb` 同步回测试卡。
