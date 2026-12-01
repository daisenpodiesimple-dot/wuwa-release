# `regex-cover`（`[封面]鸣潮封面`）— 功能契约与验收清单

> **模块定位**：角色卡第 0 楼 `Swipe 0`（`【鸣潮封面】`）轻量本地引导封面与环境依赖自检页
> **架构依据**：`ARCHITECTURE_V2.md §4.3` 与 `.zcode/plans/V2_SYNC_AND_OPENING_BLUEPRINT.md`（仿《创世回廊》两段式开场架构）

---

## 1. 跨模块接口与存储键

| 类别 | 键名 / 接口 | 说明 |
|---|---|---|
| **匹配表达式** | `^\s*【鸣潮封面】\s*$` | 仅作用于 AI 输出显示（`maxDepth: 1`），卡内 `Swipe 0` 正文仅保留 `【鸣潮封面】` |
| **环境自检探测项** | `Mvu` / `getCharWorldbookNames` / `calculateStoryLogic` & `WuWaShared` / `SWITCHER_CONFIG` / `FeixunShared` / `EjsTemplate` | 实时轮询宿主窗口 `window.parent` 6 项核心依赖，显示绿灯就绪或红灯异常提示 |
| **协议同意记忆键** | `localStorage['ww_agreement_accepted_v1']` | 与开局大厅共用协议勾选记忆；勾选「我已阅读并同意以上声明」后解锁主按钮 |
| **翻页进入开局大厅** | `setChatMessages([{ message_id: 0, swipe_id: 1 }])` | 点击「踏入索拉里斯」后自动将第 0 楼切换至 `Swipe 1`（`[角色创建与故事开场]`）；若聊天仅有 1 页 swipe 则自动补齐第二页再跳转 |

---

## 2. 验收清单

- [ ] **[V1]** 新开聊天默认停在 `Swipe 0`，0ms 渲染封面视觉、环境依赖 6 项红绿灯与防盗搬运声明勾选框
- [ ] **[V2]** 未勾选声明时「踏入索拉里斯」按钮禁用；勾选后解锁，点击平滑跳转至 `Swipe 1` 云端开局大厅
- [ ] **[V3]** 若楼层已推进（`lastMessageId > 0`），自动收起为单行静默横幅，不遮挡正文阅读
