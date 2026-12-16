# `status-bar`（浪潮状态栏）— 独立脚本包功能契约与验收清单

> **开发速查路由与 78+ `data-action` 映射**：见 [INDEX.md](./INDEX.md)（Zone A 意图路由/CSS 归属/红线 + Zone B 自动符号行号表）。
> **定位**：从 `regex-status-bar` 完整迁移而来的独立酒馆助手脚本包（`kind: "script"`，产物挂载至宿主 `#chat` 最新非用户楼层 `.mes_text` 同级 `afterend` + Shadow DOM 隔离渲染 + 可从通用设置开关的拖拽悬浮窗），保留全部变量读写、立绘缓存、选项抓取与个人档案编辑能力。
> **原正则包关系**：原 `regex-status-bar`（`[状态栏]MVU浪潮状态栏`）已彻底移除并登记至 `src_v2/tools/removed-regexes.json` 自动清理，全部状态栏 UI 与交互完全由此脚本包承担。

---

## 1. 跨模块契约、外部 API 与存储键

| 类别 | 键名 / 接口 | 详细说明 |
|---|---|---|
| **运行时登记键** | `ALLOWED_GLOBAL_KEYS.WUWA_STATUS_BAR_READY` (`__WUWA_STATUS_BAR_READY__`) | 通过 `publishGlobalContract` / `unpublishGlobalContract` 在宿主窗口挂载与卸载只读冻结对象 `{ version, rerender, switchTab, openSettings, toggleFloatHud, getMountHost }` |
| **玩家名称解析** | `dom-scope.js` -> `getUserName()` | 优先读取 `SillyTavern.getContext().name1`，回退 `substituteParams('{{user}}')`（非空且不含 `{{`），兜底 `'漂泊者'`，禁止输出字面量 `{{user}}` |
| **MVU 数据读写** | `mvu-service.js` -> `getData()` / `getEditData()` / `saveMvuAndRender()` | 常规态**优先读写 `message_id: -1` 最新楼层**（覆盖飞讯 `role:'user'` 最新楼层变量），回退 `state.targetMessageId >= 0` 与 `getAllVariables().stat_data`；冻结锚定期（`state.isFloorDeferred === true && state.targetMessageId >= 0`）优先读写当前锚定旧楼 `state.targetMessageId`、取不到再回退 `-1`；写回全程受 `withMvuDomainLock` 串行保护，执行 `applyHostStoryLogic` 与关系三轴 `0~100` 钳制 |
| **生成期双门控与旧楼锚定** | `generation-gate.js` + `floor-injector.js` + `state.isFloorDeferred` | 流式生成（`GENERATION_STARTED`，`quiet`/`impersonate` 带 TTL 队列隔离、`dryRun` 不计入；`STREAM_TOKEN_RECEIVED` 仅刷新活体时间戳不触发同步且在空闲有静默在途或 `AWAITING_MVU`/`VAR_UPDATING` 时无副作用；90s 安全阀到期时若 `isHostGenerationActive` 活跃则按 30s 自动续期并精准钳制至 600s 硬上限；流式活跃期抵御并发/误发 `GENERATION_ENDED` 并附 150ms 停流复检防止异常失败卡死）与生成后变量更新窗（`GENERATION_ENDED` 1200ms 兜底 / `VARIABLE_UPDATE_STARTED` 8000ms 安全阀 / `VARIABLE_UPDATE_ENDED` 80ms 防抖放行 / `GENERATION_STOPPED` 250ms 落位 + 1500ms 迟到 `GENERATION_ENDED` 与尾包 token 抑制窗，新有效生成立即抢占 / `CHAT_CHANGED` 立即复位）期间不提前迁入最新流式楼：新增楼层保持旧锚点、原地 Swipe/Continue 退回上一个有效非用户楼层（排除 0 楼封面/开场白，无则暂隐）、0 楼开局保持隐藏、`#wuwa-preview-mount` 预览不受阻塞 |
| **飞讯双向实时同步** | `WUWA_EVENTS.MVU_UPDATED` / `#chat` `MutationObserver` | `saveMvuAndRender()` 写回后通过 `emitMvuUpdated(statData, 'status-bar')` 广播；`floor-injector.js` 监听非 `'status-bar'` 来源事件（30ms 防抖刷新）、`WUWA_EVENTS.V1_MIGRATED` 与 `#chat` 直接子节点变化；隐藏态（0 楼封面/开场白或空聊天）跳过 `onSync` 渲染 |
| **跨脚本联动锁** | `markUserNpcRoverEdit` / `markUserIdentityEdit` / `markUserBondEdit` | 编辑 `NPC漂泊者`、`身份与额外设定`、调整关系或切换角色 `牵绊/同伴` 归属时自动触发，放行剧情逻辑防篡改拦截 |
| **全局设置存储** | `getVariables({ type: 'global' }).statusBarSettings` | 通过 `saveSettings()`（250ms 尾缘防抖 + 串行写队列）与 `flushSettings()`（卸载落盘）整份 `replaceVariables` 写回全部 14 个设置字段 |
| **聊天变量档案** | `getVariables({ type: 'chat' }).主角档案` | 与开场白自设档案互通；`profileCache` 按 `getCurrentTargetKey({ includeChatId: true })` 会话级隔离，提供 `invalidateProfileCache()` 与 `resetProfileStore()`，编辑弹窗统一接入 `ui/edit-modal.js` (`openFormModal`) |
| **官方立绘阶段** | `shared/contracts/actor-identity.js`、`getPortraitStage(name, weight)` | 秧秧的剧情权重大于 3502 时默认显示新版。手动轮换官方图会保存当前阶段与所选形态到 `portraitStageChoice`，只在对应阶段生效。漂泊行迹通过现有状态栏接口读取形态编号，不读取自定义图片。 |
| **IndexedDB 立绘库** | DB `'portraitCacheDB'` (v1), Store `'images'` | 下载链路复用 `shared/utils/cdn-image.js` 的 `buildAssetFallbackChain()`；新写入直接存 `Blob`（读时兼容旧 `string` DataURL），`countCachedPortraits()` 排除 `custom_*` 键；支持 `closePortraitDB()` 与 `abortAllPortraitCaching()` |
| **楼层原文抓取** | `options-parser.js` -> `parseOptions()` | 优先 `getChatMessages(state.targetMessageId)`，回退最新 `assistant` 楼层；纯正则/实体解码提取纯文本 `text`，严禁将 AI 原文塞入宿主 `innerHTML` |
| **宿主输入框与提示** | `#send_textarea` / `showHostToast` | 提示词注入与行动选项写入宿主输入框并触发 `input`；`toast` 复用 `shared/bridge/tavern-api.js` 单次传参 |
| **跨包与外壳事件桥接** | `WUWA_EVENTS.TERMINAL` / `WUWA_EVENTS.PLOT_OPEN` | 悬浮窗的飞讯入口派发 `WUWA_EVENTS.TERMINAL`（`cancelable`，未消费兜底 `#fx-floating-ball`）；剧情页和悬浮窗的漂泊行迹入口统一通过 `plot-entry.js` 派发 `WUWA_EVENTS.PLOT_OPEN` |

---

## 2. 模块分层与职责

- `data/portraits.js`：47 位内置角色立绘映射 `PORTRAIT_MAP`、`OFFICIAL_ALT_PORTRAITS`、`PF_ATTR_OPTIONS`、`THEME_LIST`、`isBondChar`、`findAltPortrait`、`getAttitudeTag`
- `core/dom-scope.js`：Shadow DOM 作用域容器（`setShadowRoot`/`getShadowRoot`/`getSbRoot`/`q`/`qa`/`byId`）、`getUserName()` 与复用的 `getHostDocument`/`resolveApiFn`/`hostRaf`/`hostCancelRaf`
- `core/state-settings.js`：运行状态、15 项全局设置防抖串行持久化（`saveSettings`/`flushSettings`）、`#sb-root` 样式变量应用、`toast` 与 `injectChangePrompt`
- `core/mvu-service.js`：统一 MVU 串行锁读写、派生同步、三轴钳制与共享 `injTip`/`injSub`/`pickDiffs` 工具
- `core/mvu-editors.js` / `mvu-editors-economy.js` / `mvu-editors-plot.js` / `mvu-editors-char.js` / `mvu-editors-char-private.js`：全量 MVU 状态栏编辑、增删改查、重置与强制提示词注入动作
- `core/portrait-db.js` & `core/portrait-custom-db.js`：IndexedDB `portraitCacheDB` Blob 读写、`buildAssetFallbackChain` 回退下载、自定义立绘存取、`closePortraitDB`、`abortAllPortraitCaching`
- `core/portrait-pool-edges.js` & `core/portrait-stage-edges.js`：立绘候选池匹配/轮切、`hasPortraitSync` / `getPortraitCountSync`、Blob URL 生命周期与可取消边缘羽化计算
- `core/nav-chrome.js`：主题切换、页签切换与分段滑块定位同步
- `core/options-parser.js`：行动页 `<selection>` 纯文本安全提取（零宿主 DOM 解析）
- `core/profile-store.js`：双通道主角档案读写（会话级缓存 + 统一接入 `openFormModal`）
- `core/action-handlers.js`：根容器全量 `data-action` 委托与顶栏单/双连击
- `core/plot-entry.js`：漂泊行迹入口摘要与 `WUWA_EVENTS.PLOT_OPEN` 派发
- `core/generation-gate.js`：生成期与 MVU 变量更新期双门控纯状态机（支持 `streamingProcessor` / `STREAM_TOKEN_RECEIVED` / `is_send_press` / `#mes_stop` 活体续期、并发 `quiet`/`impersonate` 计数隔离与 `STOPPED` 抑制窗）
- `core/floor-injector.js`：宿主最新非用户楼层注入、生成期冻结旧楼锚定与 1A 回退、隐藏态渲染拦截与事件/MO 订阅
- `core/render-signatures.js` & `index.js`：顶栏/激活页签/悬浮窗轻量签名脏检查、按需懒渲染、首次立绘轻度预热与完整幂等 `teardown()`
- `ui/` 视图与模板：
  - `ui/template.html` & `ui/icons.js`：状态栏主骨架 HTML 模板与统一极简线性 SVG 图标库
  - `ui/header-dock.js` & `ui/header-diff.js`：切角罗盘顶栏细粒度 Diff 渲染、地域风物识别与单次 rAF 自适应同步
  - `ui/floating-hud.js`：独立可拖拽悬浮状态窗（挂宿主 `body`）
  - `ui/tab-user.js`、`ui/tab-story.js`、`ui/tab-user-story.js`：主角页（`page-user`）与剧情页（`page-story`）渲染
  - `ui/tab-chars.js`、`ui/tab-chars-detail.js` & `ui/tab-chars-gestures.js`：角色页（`page-chars`）默认合并显示所有在场角色，展开后按「牵绊 / 同伴」查看完整名单。左右滑动只切换当前名单里的角色
  - `ui/tab-opt-settings.js` & `ui/custom-portrait-panel.js`：行动页与设置页安全渲染、自定义立绘上传/替换/删除面板
  - `ui/edit-modal.js`、`ui/edit-modal-fields.js` & `ui/edit-modal-collect.js`：iOS 毛玻璃风格统一表单/确认弹窗（状态初始化、控件渲染与实时字段收集）
  - `ui/styles/`（`index.js`、`apply.js` 聚合 `00-tokens-theme.css`、`01-dock-header.css`、`02-panels-content.css`、`02b-panels-chars.css`、`03-portrait-stage.css`、`04-edit-modal.css` 构成 `MAIN_CSS_TEXT`，`00-tokens-theme.css` + `05-floating-hud.css` 构成 `FLOAT_CSS_TEXT`）
- 关联单测：`src_v2/tests/statusbar-plot-entry.test.mjs`、`src_v2/tests/statusbar-generation-gate.test.mjs`、`src_v2/tests/ui-p1-fixes.test.mjs`、`src_v2/tests/plot-trail-handoff-ui.test.mjs`

---

## 3. 验收清单

- [x] `package.meta.json` 声明 `kind: "script"`、`localCardScriptFile: "状态栏.js"`、`verifyToken: "__WUWA_STATUS_BAR_READY__"`
- [x] 全部 `core/`、`data/` 与 `index.js` 文件行数 ≤ 350 行，零内联事件，100% 保留外部兼容契约与存储键
- [x] P0 安全与性能修复：`<selection>` 纯文本解析零宿主 `innerHTML`、渲染切片脏检查、隐藏态跳过重绘、250ms 防抖串行设置写入、IndexedDB 直存 `Blob`
- [x] `teardown()` 完整清理：`flushSettings`、`closePortraitDB`、`abortAllPortraitCaching`、`resetProfileStore`、清空 `rerenderHook`、`resetHeaderDockState`/`resetCharsTabState`、原生 `pagehide`
