# `regex-cover`（`[封面]鸣潮封面`）— 功能契约与验收清单

> **模块定位**：角色卡第 0 楼 `Swipe 0`（`【鸣潮封面】`）轻量本地引导封面与环境依赖自检页
> **架构依据**：`ARCHITECTURE_V2.md §4.3`（两段式开场架构）

---

## 1. 跨模块接口与存储键

| 类别 | 键名 / 接口 | 说明 |
|---|---|---|
| **匹配表达式** | `/^\s*【鸣潮封面】[\s\S]*/` | 吞尾匹配以吸收 MVU 自动追加的占位符；仅作用于显示（`placement: [1, 2]`, `maxDepth: 1`） |
| **环境自检探测项** | `Mvu` / `getCharWorldbookNames` / `calculateStoryLogic` & `WuWaShared` / `SWITCHER_CONFIG` / `FeixunShared` / `EjsTemplate` | 实时轮询宿主窗口 `window.parent` 6 项核心依赖，显示绿灯就绪或红灯异常提示 |
| **世界书同步联动** | `__WUWA_V2_RUNTIME__.__syncHubLock`、`wuwa:worldbook-sync-status`、`wuwa:worldbook-synced` | 探测同步中状态并置 `coverState.wbBusy = true`，此时禁用「踏入索拉里斯」按钮（显示 `正在导入世界书…`）；世界书未绑定时点击复检或进入会自动触发 `sync-hub` 同步 |
| **协议同意记忆键** | `localStorage['ww_agreement_accepted_v1']` | 与开局大厅共用协议勾选记忆；勾选「我已阅读并同意以上声明」后解锁主按钮 |
| **翻页进入开局大厅** | `setChatMessages([{ message_id: 0, swipe_id: 1 }])` | 点击「踏入索拉里斯」后将第 0 楼切换至 `Swipe 1`（`[角色创建与故事开场]`）；若仅 1 页 swipe 则自动补齐第二页再跳转 |

---

## 2. 源码文件清单

- `index.js`：6 项环境自检、世界书同步状态联动（`wbBusy`）、协议勾选记忆、已开局（`floorId > 0`）折叠与翻页进入逻辑
- `ui/template.html`：封面静态 HTML 骨架（`#wc-shell`、6 项红绿灯 `#dot-*`、声明勾选与进入按钮）
- `ui/styles/main.css`：封面视觉、脉冲动画（`wcPulse`）、`.is-begun` 隐藏与状态样式

---

## 3. 验收清单

- [x] **[V1]** 新开聊天默认停在 `Swipe 0`，0ms 渲染封面视觉、环境依赖 6 项红绿灯与防盗搬运声明勾选框
- [x] **[V2]** 未勾选声明或 `wbBusy` 正在导入世界书时「踏入索拉里斯」按钮禁用；就绪并勾选后点击平滑跳转至 `Swipe 1` 云端开局大厅
- [x] **[V3]** 若楼层已推进（`lastMessageId > 0`），添加 `.is-begun` 并将 iframe 高度收至 `0px` 完全折叠，不遮挡正文阅读
