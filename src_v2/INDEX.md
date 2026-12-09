# src_v2/INDEX.md — 开发总入口（L0）

> **强制四步读码协议**：① 本页定包 → ② 仅改跨包/`shared/`/事件/存储时读 [MODULE_INDEX.md](./MODULE_INDEX.md) → ③ 读目标包 `INDEX.md`（改 `terminal` 再按需读 **1 张** `terminal/index/<domain>.md`）→ ④ 按行号 `read_file(StartLine, EndLine)` 切片读码；**禁全量扫包、盲读黑洞文件或搜构建产物（`dist_*`）与静态素材目录**。

## 1. 十包路由表（`node --test src_v2/tests/<名>.test.mjs`）

| 改什么 | 包目录 | L2 索引 | 单测 |
|---|---|---|---|
| MVU Schema / V1 兼容 | `packages/var-schema` | [INDEX.md](./packages/var-schema/INDEX.md) | `pr-audit-fixes`, `oracle-sidequest-adapt` |
| 剧情状态机 / 行迹 / 卷宗 | `packages/plot-logic` | [INDEX.md](./packages/plot-logic/INDEX.md) | `plot-trail-ux`, `catalog-synopses` |
| 世界书灯控 / Pro-Lite 队列 | `packages/worldbook-ctrl` | [INDEX.md](./packages/worldbook-ctrl/INDEX.md) | `jump-handoff-wb`, `side-gating-force-advance` |
| 状态栏 / 悬浮窗 / 立绘 / 编辑 | `packages/status-bar` | [INDEX.md](./packages/status-bar/INDEX.md) | `statusbar-plot-entry` |
| 终端（飞讯/动态/论坛/电台/CG） | `packages/terminal` | [INDEX.md](./packages/terminal/INDEX.md) | `terminal-*.test.mjs` |
| 云端热更 / 正则与世界书同步 | `packages/sync-hub` | [INDEX.md](./packages/sync-hub/INDEX.md) | `migration-v1-v2`, `pr-audit-fixes` |
| Swipe 0 封面与 6 项自检 | `packages/regex-cover` | [INDEX.md](./packages/regex-cover/INDEX.md) | `npm run v2:check` |
| Swipe 1 开局大厅 / 16 预设 | `packages/regex-opening` | [INDEX.md](./packages/regex-opening/INDEX.md) | `opening-companion-init` |
| 楼层 `<feixun_log>` 小手机 | `packages/regex-feixun-phone` | [INDEX.md](./packages/regex-feixun-phone/INDEX.md) | `ui-p1-fixes` *(切片)* |
| `<StatusPlaceHolderImpl/>` 空剥离 | `packages/regex-status-bar` | [INDEX.md](./packages/regex-status-bar/INDEX.md) | `npm run v2:check` |

## 2. 高 Token 禁全读黑名单

- `terminal/data/radio-curated-catalog.js` (38.8k) · `plot-logic/data/catalog.js` (19.6k) · `terminal/ui/styles/shell-chat.css` (12.6k)
- `terminal/ui/templates/{settings-views(9.8k),panel(7.9k)}.html` · `tests/ui-p1-fixes.test.mjs` (40k+) · `tests/plot-trail-handoff-ui.test.mjs` (21.5k)

## 3. 红线与命令

- **红线**：单文件 ≤500L（建议 ≤350L）；零内联事件（`data-action` + `DisposableStore`）；新全局键先登记 `registry.js`；文案克制；改源码同步 `changelog.md`。
- **命令**：`npm run v2:index`（刷新索引）｜ `npm run v2:index:find -- <关键词>`（反查）｜ `npm run v2:check`（零密钥全检）
