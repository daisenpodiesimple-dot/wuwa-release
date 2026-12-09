# regex-cover — 开发速查索引（L2）

## 1. 任务 → 文件路由与红线（详细契约见 [SPEC.md](./SPEC.md)）

| 我想改什么 | 目标文件 | 说明 |
|---|---|---|
| 6 项环境自检 / 声明勾选 / 世界书状态联动 / 翻页 | `index.js` | 检测 `mvu`/`wb`/`plot`/`wbctrl`/`term`/`ejs`；听 `wuwa:worldbook-sync-status` 与 `wuwa:worldbook-synced` |
| 封面 HTML 骨架与 6 项指示灯 DOM | `ui/template.html` | `#wc-shell`、`#dot-*`、`#wc-agree-chk`、`#wc-enter-btn` |
| 封面布局、脉冲动画与禁用态样式 | `ui/styles/main.css` | 含 `.is-begun` 与 `.wc-dep-*` |

> **关键红线**：`index.js` 严禁出现明文 `【鸣潮封面】` 或 `[角色创建与故事开场]`（须 `String.fromCharCode` 构造，防相邻正则二次截断）；`floorId > 0` 时添加 `.is-begun` 将 iframe 高度收至 `0px`；`coverState.wbBusy` 为真时禁用「踏入索拉里斯」按钮。

<!-- AUTO-GEN:START -->
## 源码符号与行号速查（自动生成，勿手改）

### JS 模块 (1)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `index.js` (385L) | `[封面]鸣潮封面` 交互逻辑：环境依赖检测、使用声明勾选与翻页进入开… | `getHostWin:18, getTavernApi:27, showToast:41, syncFrameHeight:50, getSyncLock:79, setDepRowState:87, syncEnterButtonState:111, runEnvironmentChecks:125` (+3) | shared:utils/dom,utils/cdn-image |

### HTML 模板 (1)
- **`ui/template.html` (59L)**：#id 共 21 个（`#wc-cover*`×2, `#wc-shell*`×1, `#wc-main*`×1, `#wc-deps*`×1, `#wc-recheck*`×1, `#dot-mvu*`×1）；区块 `#wc-shell:11-53`

### CSS 样式 (1)
- **`ui/styles/main.css` (358L, 6.5 KB)**：@kf `wcPulse:213`；类 `.wc-dep-*, .wc-cover-*, .wc-dot-*`

### 关联单测
- 暂无直接关联单测（仅受 `v2:verify` 与 `v2:build` 覆盖）
<!-- AUTO-GEN:END -->
