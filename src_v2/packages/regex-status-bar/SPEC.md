# `regex-status-bar`（[状态栏]MVU浪潮状态栏）— 功能契约、行号映射与等价重构验收清单

> **迁移状态（2026-12-07）**：完整状态栏脚本、UI 与样式已正式迁移至独立酒馆助手脚本包 **`src_v2/packages/status-bar/`**（`status_bar`）。
> 本正则包现已瘦身为**极简占位清理正则**：移除全部 153.8 KB 正则内嵌 HTML/CSS/JS，设置 `wrapMarkdownHtmlFence: false` 并去除 `styleEntry`/`entry`，仅输出空替换内容以隐藏 MVU 自动追加的 `<StatusPlaceHolderImpl/>` 标记（保留 `managedId: "0f33cb9a-3ae9-4c82-8e70-76d63c872058"` 与 `preserveUserDisabled: true`）。下方原 Phase 1 契约文档留作历史归档与单元测试参考。

> **重构阶段状态**：`Phase 1 等价重构已完成并经酒馆真机实测验收通过（206.3 KB → 153.8 KB）`
> **对应正式版基准文件**：`WorldInfoWriter/备份_V2重构前全卡基线_2026-11-30/WuWa Solaris-3 MVU Edition_源文件全集/正则/[状态栏]MVU浪潮状态栏.txt`（及 `tavern_sync/.../正则/[状态栏]MVU浪潮状态栏.txt`，3574 行，206.3 KB）
> **对应正则配置基准**：`index.yaml`（id: `0f33cb9a-3ae9-4c82-8e70-76d63c872058`，查找表达式 `<StatusPlaceHolderImpl\/>`，来源：AI输出 `placement: [2]`，仅格式显示 `markdownOnly: true`，最大深度 `2`）

---

## 1. 跨模块契约、外部 API 与存储键（100% 锁死，严禁改名）

| 类别 | 键名 / 接口 | 源码行号 | 详细说明与重构铁律 |
|---|---|---|---|
| **酒馆宏** | `{{user}}` | L2603, L2649, L3275 | 状态栏 HTML 与 JS 模板中故意使用 `{{user}}` 展示玩家名（`{{user}}` 与 `{{user}}档案`），**必须原样保留**（`verify.mjs` 已放行 `{{user}}`） |
| **MVU 读取** | `getAllVariables().stat_data` / `Mvu.getMvuData({ type: 'message', message_id: -1 })` | L1461-1471 | 展示用 `getData()`；编辑前读取必须用 `getEditData()`（`message_id: -1`）与写回同源，防止缓存视图回填旧值 |
| **MVU 写回与监听** | `Mvu.replaceMvuData(..., { type: 'message', message_id: -1 })` / `eventOn(Mvu.events.VARIABLE_UPDATE_ENDED)` | L2005, L3191 | 每次修改变量写回前先调 `tryApplyStoryLogic(stat_data)`（并将所有女性角色好感度钳制在 `0~100`）；监听变量更新后 `100ms` 防抖重绘 |
| **跨脚本联动 1** | `calculateStoryLogic(stat_data)` | L1473-1484 | 探测 `window / globalThis / parent / top` 上的 `calculateStoryLogic`（已封装至 `src_v2/shared/contracts/mvu-keys.js` 的 `applyHostStoryLogic`） |
| **跨脚本联动 2** | `window.__fxUserNpcEdit = Date.now()` | L2215 | **极关键隐性锁**：修改 `NPC漂泊者` 时必须调用 `markUserNpcRoverEdit()`（已在 `registry.js` 与 `mvu-keys.js` 登记），通知剧情逻辑脚本放行本次用户操作 |
| **全局变量设置** | `getVariables({ type: 'global' }).statusBarSettings` | L1350-1381 | 用 `replaceVariables` 整份写回（防深合并导致删除键复活），包含全部 14 个字段：`optTagOpen`, `optTagClose`, `isDarkMode`, `isInjectionEnabled`, `showCharPortrait`, `actionUiEnabled`, `minimalMode`, `portraitFitMode`, `viewportHeight`, `portraitOverlayOpacity`, `portraitUiOffset`, `customPortraitConfig`, `customAddedPortraits`, `portraitSwitchIndex` |
| **聊天变量档案** | `getVariables({ type: 'chat' }).主角档案` | L2438-2593 | 与开场白自设档案互通！3 秒内存缓存 `profileCache`；保存时优先 `getVariables` + `replaceVariables({ type: 'chat' })`，回退 `insertOrAssignVariables` |
| **IndexedDB 立绘库** | DB: `'portraitCacheDB'` (v1), Store: `'images'` | L924-1179 | 远程缓存 key 为原始 URL（存 DataURL，自动清理长度 `<128` 或非 `data:image/` 的坏缓存）；自定义立绘 key 为 `'custom_' + name`（存 WebP/PNG DataURL 数组，兼容旧单张字符串格式） |
| **楼层原文读取** | `getMessageId(window.name)` + `getChatMessages` | L1395-1414 | 行动页提取 `<selection>` 选项时，优先读当前 iframe 所在楼层原文，回退最新 `assistant` 楼层，最后回退 `#raw-store` |
| **输入框注入** | `window.parent.document.querySelector('#send_textarea')` | L1981, L3045 | 变量修改提示词注入（`[系统最高优先级指令（状态变量强制变更）：...]`）与行动选项点击填入输入框，均触发 `input` 事件并 `focus()` |
| **父窗口提示** | `window.parent.toastr` | L802-815 | 封装轻量 `toast` 辅助模块直接调用宿主 `toastr`（默认 `toast-top-center`, `4000ms`），无需再污染 `window.toastr` |

---

## 2. 源码行号精确映射与 16 个模块化目标拆分蓝图

> 压缩上下文后开工时，可按下方行号分段读取正式版文件逐块迁移，单文件全部控制在 120~320 行：

### A. 样式层（`ui/styles/`）
1. `00-themes-vars.css`（原 **L6-L134**，~130 行）：核心 CSS 变量、语义叠层变量、`.light-mode` 覆盖与渐变文字修正、五色主题（`theme-blue/purple/pink/green/yellow`）昼夜定义。
2. `01-header-settings.css`（原 **L135-L323**，~190 行）：`.tide-card` 主容器、`.tide-header`、玻璃态 `.glass-toggle`、`.gear-btn`、设置行、问号 `.help-popover`、`.tide-viewport` 展开过渡。
3. `02-blocks-chars-opt.css`（原 **L324-L501** + **L722-L793**，~250 行）：通用 `.data-block`、可编辑虚线项、`.sex-monitor-box`、角色胶囊栏 `.char-nav-shell`、角色详情卡片、态度标签 `.att-*`、极简工具圆钮、行动选项 `.opt-btn` / `.opt-fast`、底部导航 `.tide-nav`。
4. `03-portrait-layer.css`（原 **L503-L721**，~220 行）：设置折叠动画、MVU 简约模式隐藏类 `.mvu-minimal-hide`、立绘背景层 `.char-portrait-layer`、边缘渐变遮罩、毛玻璃 `.portrait-blur-box`、专注模式 `.portrait-focus`、滑块防误触样式、昼夜可读性修正。
5. `04-profile-modal.css`（原 **L3508-L3533**，~30 行）：`#profile-edit-overlay` 个人档案编辑弹窗样式。
6. `main.css`：`@import` 汇总上述 5 个样式文件。

### B. 数据与核心逻辑层（`data/` + `core/`）
7. `data/portraits.js`（原 **L817-L921**，~115 行）：47 位内置角色 `PORTRAIT_MAP`（含丽贝卡/蕾贝卡同图）、`OFFICIAL_ALT_PORTRAITS`（秧秧新立绘）、`getAttitudeTag(favorability)` 11 档好感度态度映射、`PF_ATTR_OPTIONS` 六大共鸣属性常量。
8. `core/state-settings.js`（原 **L833-L856**, **L1350-L1387**, **L1533-L1722**，~220 行）：状态栏响应式状态对象、`loadSettings` / `saveSettings`、昼夜/简约模式/视口高度/遮罩透明度/UI 下坠空间/立绘适应模式的 DOM 应用函数、`getInjSuffix` 与 `injectChangePrompt`。
9. `core/portrait-db.js`（原 **L923-L1245**, **L1300-L1348**，~310 行）：IndexedDB `portraitCacheDB` 读写、多 CDN 回退下载（`testingcf/fastly/cdn/gcore/raw`）与坏缓存自愈、Canvas 800px WebP 自定义立绘压缩追加、候选池 `getPortraitPool` / `matchPortrait` / `switchPortrait`、Base64 转 Blob URL 与边缘渐变 `calcPortraitEdges`。
10. `core/mvu-editors.js`（原 **L1461-L1498**, **L1994-L2420**，~320 行）：`getData` / `getEditData` / `tryApplyStoryLogic`（含好感度 `0~100` 钳制），以及全部 21 个变量编辑/重置/删除动作（物品增删改、地点、时间、长期目标、剧情变量、主角性别/漂泊者身份/字段/性爱状态、NPC漂泊者、角色在场/处女/好感/穿着重置/特写重置/携带物品/私密资料/角色重置/角色删除、性爱日志改删、触发器增删改清、伏笔增删改清）。
11. `core/options-parser.js`（原 **L1389-L1459**，~80 行）：`escapeRegex`（**注意用 `'\\' + String.fromCharCode(36) + '&'` 避开正则 `$&` 替换符污染！**）、`getOptionsSourceText`、`parseOptions`（防思维链孤立标签吞正文，取最后一个匹配块）、`cleanInputText`。
12. `core/profile-store.js`（原 **L2437-L2593**，~170 行）：主角自设档案 `readChatProfile`、`buildProfileCard`、弹窗表单回填与 `profileEditSave`。

### C. 界面组件与入口层（`ui/` + `index.js`）
13. `ui/template.html`（原 **L3252-L3505**, **L3535-L3571**，~230 行）：静态 HTML 骨架（将全部 `onclick=` / `onchange=` / `oninput=` 改为 `data-action="..."` 属性，保留 `{{user}}档案` 与 `<div id="raw-store" style="display:none">$1</div>`；注意 `<script type="module">` 保留 `type="module"` 以对齐原版执行时机）。
14. `ui/tab-user-story.js`（原 **L2425-L2435**, **L2595-L2748**，~180 行）：`renderHeader`、`renderUserTab`（含性爱监控进度条、{{user}}档案、自设个人档案卡片、物品栏、在场优先排序的人际关系网）、`renderStoryTab`（命途航标、剧情触发器、暗线伏笔）。
15. `ui/tab-chars.js`（原 **L1905-L1940**, **L2750-L3014**，~270 行）：`renderCharsTab` 与 `renderCharDetail`（在场优先排序胶囊栏、滚轮/按住拖拽横向滚动、展开全部角色按钮、左右手势滑动切角色、立绘眼睛专注按钮 `UI` 与多图切换 `⇄`、立绘毛玻璃遮罩与 400ms 淡入淡出衔接）。
16. `ui/tab-opt-settings.js` + `index.js`（原 **L1724-L1903**, **L1942-L1977**, **L3016-L3250**，各 ~220 行）：
    - `ui/tab-opt-settings.js`：行动页渲染（含非后日谈金色快速推进保底项注入）、设置页状态同步与自定义立绘管理面板渲染；
    - `index.js`：根容器 `data-action` 统一事件委托、底部四栏与右上齿轮 `switchTab` / `openSettings` 展开收起状态机、顶栏 `.head-editable` 250ms 单击展开 vs 双击修改地点/时间、`init()` 启动流程与 `Mvu.events.VARIABLE_UPDATE_ENDED` 100ms 防抖监听、`pagehide` 清理定时器与 Blob URL。

---

## 3. 重构防呆特别注意事项（必读备忘）

1. **严禁使用任何内联事件**：原版 JS 拼接 HTML 中有大量 `onclick="editAffection('${name}')"`（甚至如果角色名含单引号还会破语法），V2 一律改为 `data-action="edit-affection" data-char="${escHtml(name)}"`，在根容器统一委托分发，既过 `verify.mjs` 又免疫特殊字符角色名！
2. **保留 `escapeRegex` 的 `$&` 防护（防 `esbuild` 常量折叠）**：必须写为 `[92, 36, 38].map((c) => String.fromCharCode(c)).join('')`，避免 `esbuild` 将字符串拼接折叠回字面量 `"\\$&"` 触发酒馆正则替换符碰撞与 `verify.mjs` 拦截。
3. **保留 `<script type="module">`**：`template.html` 内联脚本标签使用 `<script type="module">/* __WUWA_V2_INLINE_JS__ */</script>`，与正式版模块脚本的微任务/DOM 就绪时序完全一致。
4. **保持某些操作强制注入提示词的特判**：
   - `resetClothing`（重置着装，L2061）与 `resetCharacter`（重置角色，L2317）调用 `injectChangePrompt(..., true)` —— **强制通知 AI，不受静默开关影响**！
   - `toggleMinimalMode` 开启前必须弹出原版那段防萌新误触的 `confirm` 警告（关闭时不弹）。
   - `portrait-focus` 专注模式在切换底部 Tab 时**不退出**，只有在关闭“显示角色立绘”总开关时才自动移除。

---

## 4. 真机联调验收清单（拆完后逐项打勾）

- [x] **[V1]** 顶栏显示地点与时间：单击任意顶栏区域正常展开/收起；双击地点或时间弹出修改框；右上角齿轮展开黄色主题设置页、再次点击收起
- [x] **[V2]** 状态页（蓝色）：`{{user}}` 名称正确展开；主角各项虚线属性、物品栏增删改、人际关系网好感度点击修改正常；非原著漂泊者时显示「个人档案」且点击可打开弹窗编辑保存
- [x] **[V3]** 剧情页（紫色）：命途航标各节点点击修改、触发器与暗线伏笔增删改清正常
- [x] **[V4]** 牵绊页（粉色）：角色胶囊滚轮/拖拽/展开全部正常，左右滑动切角色正常；立绘正常加载（含多 CDN 与 Blob 转换）、`UI` 专注眼睛按钮与 `⇄` 多立绘切换（如秧秧）正常；角色重置/删除/着装重置/状态切换/日志改删正常
- [x] **[V5]** 行动页（绿色）：正确提取楼层 `<selection>` 选项，非后日谈自动附带金色「⏩（快速推进）」保底按钮，点击正确填入酒馆输入框
- [x] **[V6]** 设置页（黄色）：昼夜模式切换、MVU 简约模式、提示词注入开关、3 个滑块（垂直边距/遮罩透明度/UI下坠空间）拖动与重置、行动界面总开关（底部导航四栏↔三栏丝滑收起）、立绘缓存与自定义立绘上传/删除全部正常
