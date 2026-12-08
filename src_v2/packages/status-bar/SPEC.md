# `status-bar`（浪潮状态栏）— 独立脚本包功能契约与验收清单

> **定位**：从 `regex-status-bar` 完整迁移而来的独立酒馆助手脚本包（`kind: "script"`，产物挂载至宿主 `#chat` 最新非用户楼层 `.mes_text` 同级 `afterend` + Shadow DOM 隔离渲染 + 可拖拽悬浮窗 + 飞讯终端快捷入口），保留全部变量读写、立绘缓存、选项抓取与个人档案编辑能力，并全面升级为自研毛玻璃弹窗、实时双向同步与零弹跳双层立绘舞台。
> **原正则包关系**：`src_v2/packages/regex-status-bar/` 仅保留极简占位清理职责（隐藏 `<StatusPlaceHolderImpl/>`），全部状态栏 UI 与交互由此包承担。

---

## 1. 跨模块契约、外部 API 与存储键

| 类别 | 键名 / 接口 | 详细说明 |
|---|---|---|
| **运行时登记键** | `ALLOWED_GLOBAL_KEYS.WUWA_STATUS_BAR_READY` (`__WUWA_STATUS_BAR_READY__`) | 在宿主窗口挂载只读状态对象，供 `verifyToken`、开场自检与外部探测使用 |
| **玩家名称解析** | `dom-scope.js` -> `getUserName()` | 优先读取 `SillyTavern.getContext().name1`，回退 `substituteParams('{{user}}')`（非空且不含 `{{`），兜底 `'漂泊者'`，禁止输出字面量 `{{user}}` |
| **MVU 数据读写** | `getData()` / `getEditData()` / `saveMvuAndRender()` | **优先读写 `message_id: -1` 最新楼层**（覆盖飞讯 `role:'user'` 最新楼层变量），仅在 `-1` 无 `stat_data` 时回退 `state.targetMessageId >= 0` 与 `getAllVariables().stat_data`；写回前执行 `tryApplyStoryLogic` 与关系三轴 `0~100` 钳制 |
| **飞讯双向实时同步** | `wuwa:mvu-updated` / `#chat` `MutationObserver` | 状态栏 `saveMvuAndRender()` 写回成功后派发 `CustomEvent('wuwa:mvu-updated', { detail: { stat_data, source: 'status-bar' } })`（终端侧监听刷新钱包/时间/关系栏）；`floor-injector.js` 监听 `wuwa:mvu-updated`（30ms 防抖强刷）与 `#chat` 直接子节点变化（100ms 强刷）；`header-dock.js` 贝币变化触发 `#head-credits.is-sync-pulse`（400ms 自动移除） |
| **跨脚本联动锁** | `markUserNpcRoverEdit` / `markUserIdentityEdit` / `markUserBondEdit` | 编辑 `NPC漂泊者`、`身份与额外设定`、调整关系或切换角色 `牵绊/同伴` 归属时自动触发，放行剧情逻辑防篡改拦截 |
| **剧情派生同步** | `calculateStoryLogic` / `applyHostStoryLogic` | 每次写回 MVU 前自动重算剧情/关系派生字段 |
| **全局设置存储** | `getVariables({ type: 'global' }).statusBarSettings` | 通过 `replaceVariables` 整份写回全部 14 个设置字段 |
| **聊天变量档案** | `getVariables({ type: 'chat' }).主角档案` | 与开场白自设档案互通；支持 3 秒同上下文缓存与编辑保存双通道写回（动态进 `stat_data.玩家`，静态锚点进 `主角档案`） |
| **IndexedDB 立绘库** | DB `'portraitCacheDB'` (v1), Store `'images'` | 远程缓存 key 为原始 URL（多 CDN 回退与坏缓存自愈）；自定义立绘 key 为 `'custom_' + name`（Canvas 800px WebP 压缩追加） |
| **楼层原文抓取** | `getOptionsSourceText()` | 优先 `getChatMessages(state.targetMessageId)`（当 `targetMessageId >= 0`），回退 `getChatMessages(-1, { role: 'assistant' })`；防思维链孤立标签吞噬正文 |
| **宿主输入框与提示** | `#send_textarea` / `getHostWindow().toastr` | 提示词注入与行动选项写入宿主输入框并触发 `input`；强制注入特判：`resetClothing(..., true)`、`resetCharacter(..., true)`；`toast` 单次传参零全局 `toastr.options` 污染 |
| **自研毛玻璃弹窗引擎** | `edit-modal.js` (`openFormModal` / `openConfirmModal` / `disposeEditModal`) | **全包零调用原生 `prompt`/`confirm`/`alert` 及 `hostPrompt`/`hostConfirm`/`hostAlert`**；Shadow DOM 内复用 `<dialog id="wuwa-edit-modal" class="ww-modal-dialog">`（支持 Top Layer 与 `.open` 回退、220ms/160ms 动效、8 类字段、单窗多字段整合、`dangerAction`、防拖拽误触遮罩及昼夜/移动端抽屉） |
| **零延迟双层立绘舞台** | `tab-chars.js` / `portrait-pool-edges.js` | 移除 420ms/240ms 延迟与 20ms 切换闪屏；通过 `hasPortraitSync()`/`getPortraitCountSync()` 同步挂载 `.tide-card.portrait-stage-on`、`.char-has-portrait`、`.portrait-active` 与首帧 `.char-portrait-spacer`；主/背层（`.char-portrait-layer` / `.char-portrait-layer-prev`）280ms 交叉淡化与 320ms 延迟清理及 `prevPortraitBlobUrl` 回收 |
| **跨包与外壳事件桥接** | `wuwa:terminal` / `wuwa:plot-open` / `wuwa:v1-migrated` / `Mvu.events.VARIABLE_UPDATE_ENDED` | 飞讯快捷入口派发宿主 `CustomEvent('wuwa:terminal', { detail: { tab: 'feixun' } })`；顶栏「行迹」、悬浮窗「行迹」与剧情页漂泊行迹入口统一通过 `core/plot-entry.js` (`dispatchOpenPlotTrail`) 派发 `CustomEvent('wuwa:plot-open', { cancelable: true, detail: { view } })`（支持 `'current'`/`'atlas'`/`'companions'`），未消费时轻提示 `漂泊行迹脚本未就绪`；`index.js` 集成 `.nav-indicator` 分段滑块、`requestIdleCallback` 静默预热与 `floatingHud.setTheme()` 主题联动 |

---

## 2. 模块分层与职责

- `data/portraits.js`：47 位内置角色立绘映射 `PORTRAIT_MAP`、`OFFICIAL_ALT_PORTRAITS`、`PF_ATTR_OPTIONS`、`findAltPortrait`、`getAttitudeTag`
- `core/dom-scope.js`：Shadow DOM 作用域容器（`setShadowRoot`/`getShadowRoot`/`getSbRoot`/`q`/`qa`/`byId`）、玩家名解析 `getUserName()` 与宿主 API 安全桥接（已移除 `hostConfirm`/`hostPrompt`/`hostAlert`）
- `core/state-settings.js`：运行状态（含 `targetMessageId`、`isFloatHudOpen`）、14 项全局设置持久化、`#sb-root` 昼夜/简约/样式变量应用、`toast` 与 `injectChangePrompt`
- `core/portrait-db.js`：IndexedDB `portraitCacheDB` 读写、多 CDN 容错下载、自定义立绘 WebP 压缩存储与缓存进度更新
- `core/portrait-pool-edges.js`：立绘候选池匹配/轮切、`hasPortraitSync` / `getPortraitCountSync` 同步判定、DataURL 转 Blob URL 与双层 `retainPrevMs` 延迟回收、边缘羽化变量计算与窗口/尺寸监听
- `core/mvu-editors.js` / `mvu-editors-economy.js` / `mvu-editors-plot.js` / `mvu-editors-char.js`：全量 MVU 状态栏单窗整合编辑、增删改查、重置与强制提示词注入动作（统一接入 `openFormModal` / `openConfirmModal`）
- `core/options-parser.js`：行动页 `<selection>` 标签解析与选项文本清理（保留 `String.fromCharCode` `$&` 防护）
- `core/profile-store.js`：双通道主角档案读写、摘要行生成与 `#profile-edit-overlay` rAF/160ms 开关动画及防误触关闭逻辑
- `core/action-handlers.js`：根容器 `data-action` 委托映射与顶栏单/双连击（含 120ms 防重入锁）
- `core/plot-entry.js`：全链路漂泊行迹入口状态汇总（复用 `shared/contracts/companion.js` 计算伴星完成/待体验数、后日谈/AI 推进角标判断）与 `dispatchOpenPlotTrail(view)` 统一事件派发/降级提示
- `core/floor-injector.js` & `index.js`：宿主最新非用户楼层 `.mes_text` 同级注入/迁移、封面开场白避让、`wuwa:mvu-updated` 同步、分段滑块 `syncNavIndicator`、空闲预热与幂等热重载卸载
- `ui/edit-modal.js`、`ui/edit-modal-fields.js` & `ui/styles/04-edit-modal.css`：iOS 毛玻璃单窗多字段弹窗引擎（`text`/`textarea`/`number`/`range`/`select`/`toggle`/`tags`/`kv-list`）与确认弹窗
- `ui/header-dock.js`、`ui/floating-hud.js`、`ui/tab-user-story.js`、`ui/tab-chars.js`、`ui/tab-opt-settings.js`、`ui/custom-portrait-panel.js`、`ui/template.html`、`ui/styles/00~03*.css`：切角罗盘顶栏（含贝币同步脉冲）、可拖拽悬浮窗（主题/昼夜/地域联动）、5 个内容页签、双层交叉淡化立绘舞台与自定义立绘面板

---

## 3. 验收清单

- [x] `package.meta.json` 声明 `kind: "script"`、`localCardScriptFile: "状态栏.js"`、`verifyToken: "__WUWA_STATUS_BAR_READY__"`
- [x] 全部 `core/` 与 `data/` 模块脱离 iframe `window.$` 依赖，全面适配 Shadow DOM (`dom-scope.js`)
- [x] 100% 保留原有状态栏全部交互功能、3 把联动锁、好感度 0~100 钳制、强制注入提示词特判与 IndexedDB 缓存键名
- [x] 全包零原生 `prompt`/`confirm`/`alert` 及 `hostPrompt`/`hostConfirm`/`hostAlert` 调用，全面迁移至自研毛玻璃弹窗 `edit-modal.js`
- [x] 飞讯 ↔ 状态栏双向实时同步（`-1` 最新楼层优先读写、`wuwa:mvu-updated` 派发与响应、`#chat` MO 监听与顶栏贝币脉冲）与零延迟双层交叉淡化立绘舞台验收通过
- [x] `npm run v2:verify` 与 `npm test` 全部通过（0 errors）
