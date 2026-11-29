# scripts_src — 鸣潮角色卡脚本模块化源码与 R2 热更新构建系统

本目录收录 **4 个外置热更新脚本** 的模块化源码（**纳入 Git / GitHub 版本管理**），打包产物（`scripts_src/*/dist/`）已加入 `.gitignore`，直接发布到 Cloudflare R2（`https://wuwaimages.dpdns.org/scripts/`）供角色卡内轻量 Loader 秒级热更新。

> 与世界书/存档强耦合的 3 个脚本（`剧情数据库.js`、`变量结构.js`、`开场白索引跳转.js`）保持留卡内随版本发布。

## 纳入管理的 4 个脚本

| 目标名 | 对应卡内脚本 | 原体积 → Loader | 分块数 |
|---|---|---:|---:|
| `feixun` | `飞讯.js` | 533.3 KB → ~7 KB | 22（含独立 CSS / HTML） |
| `worldbook_ctrl` | `世界书控制.js` | 225.5 KB → ~7 KB | 4 + 共享守望模板 |
| `plot_logic` | `剧情逻辑.js` | 144.9 KB → ~7 KB | 3 + 共享守望模板 |
| `cg_gallery` | `CG图鉴.js` | 96.0 KB → ~7 KB | 6（含独立 CSS） |

> 公共防盗守望模块已统一抽离至 `scripts_src/shared/sentinel.template.js`，打包时按 `manifest.json` 的 `instanceId`（`WC` / `SL`）自动注入。

## 常用命令

```powershell
# 1. 修改单个脚本源码后，一键打包 + 校验 + 上传 R2 热更新（无需动 watch）
node scripts_src/build.mjs feixun --deploy
node scripts_src/build.mjs worldbook_ctrl --deploy
node scripts_src/build.mjs plot_logic --deploy
node scripts_src/build.mjs cg_gallery --deploy

# 2. 一次性全量打包 + 校验 + 上传 R2
node scripts_src/build.mjs --all --deploy

# 3. 边改边自动热更新到 R2（单脚本监听）
node scripts_src/build.mjs feixun --watch --deploy

# 4. 仅本地打包与语法/HTML 校验（产物在 scripts_src/<name>/dist/）
node scripts_src/build.mjs --all

# 5. 切回「离线完整单文件模式」/ 再切回「R2 热更新加载器模式」
node scripts_src/build.mjs <name|--all> --local
node scripts_src/build.mjs <name|--all> --install-loader
```

## 热更新机制

- 清单地址：`https://wuwaimages.dpdns.org/scripts/manifest.json`（`Cache-Control: no-cache`）
- 代码包地址：`https://wuwaimages.dpdns.org/scripts/<name>.<8位sha256>.js`（永久强缓存，代码变动即换新 URL）
- 客户端缓存：IndexedDB（`wuwaHotUpdateDB / bundles`），哈希一致零延迟加载，断网自动回退本地缓存
- 通知提示：加载成功 / 热更新完成 / 离线回退均通过酒馆内置 `toastr` 弹出并显示版本时间戳
