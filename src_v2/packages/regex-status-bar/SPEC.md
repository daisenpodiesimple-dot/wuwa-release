# `regex-status-bar`（[状态栏]MVU浪潮状态栏）— 极简占位清理正则契约

> **⚠️ 改状态栏 UI / 样式 / 逻辑 / MVU 编辑请前往 [`packages/status-bar/INDEX.md`](../status-bar/INDEX.md)**。
> 原内嵌于本正则的完整状态栏已正式迁出至独立脚本包 `src_v2/packages/status-bar/`（`status_bar`），本包不含任何业务逻辑与样式。

## 1. 职责与保留契约

- **唯一职责**：`ui/template.html` 为 **0 字节空模板**，仅用于将 MVU 自动追加在楼层末尾的 `<StatusPlaceHolderImpl/>` 替换为空字符串，楼层状态栏渲染完全由 `status-bar` Shadow DOM 脚本接管。
- **元数据契约（`package.meta.json`）**：
  - `managedId`: `"0f33cb9a-3ae9-4c82-8e70-76d63c872058"`
  - `preserveUserDisabled`: `true`（同步时保留玩家本地开关）
  - `wrapMarkdownHtmlFence`: `false`（不包裹 HTML 代码块围栏）
  - `findRegex`: `"<StatusPlaceHolderImpl\\/>"`，`placement: [2]`，`markdownOnly: true`，`maxDepth: 2`
- **同步保护契约**：`sync-hub` 在酒馆助手脚本树（含 `status-bar`）同步失败时，必须跳过更新本正则，避免老版本玩家状态栏被清空。
