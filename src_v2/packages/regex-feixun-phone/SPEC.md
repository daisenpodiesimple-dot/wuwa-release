# `regex-feixun-phone`（[美化]飞讯记录小手机）— 功能契约与等价重构验收清单

> **重构阶段状态**：`Phase 1 - 纯结构等价拆解`
> **对应正式版基准文件**：`tavern_sync/Character/WuWa Solaris-3 MVU Edition/正则/[美化]飞讯记录小手机.txt`（47.4 KB，1493 行）
> **对应正则配置基准**：`index.yaml`（id: `9f4e2a81-6c3b-4d19-8a5e-7f2c9d1b4e60`，最大深度 `5`，来源：用户输入 + AI输出，仅格式显示）

---

## 1. 跨模块契约与外部依赖（Contracts）

| 方向 | 接口 / 存储键 / 正则占位符 | 说明 | 对应契约文件 |
|---|---|---|---|
| 正则输入 | `$1`（`#fxp-raw-player`）、`$2`（`#fxp-raw-body`） | 由 `<feixun_log player="$1">$2</feixun_log>` 注入隐藏 `<textarea>` | `src_v2/shared/contracts/feixun-log-format.js` |
| 宿主资源接口 | `window.parent.__FX_ASSETS__` | 调用 `resolveAvatar`、`resolveGroupAvatar`、`resolveEmoji`、`getCurrentGameTime`、`getPhonePrefs`、`setPhonePrefs` | `src_v2/shared/contracts/feixun-assets.js` |
| 父窗口事件 | `fx-phone-prefs-changed`、`fx-assets-ready` | 跨楼层同步深浅色/默认折叠状态；飞讯本体延迟就绪后自动补刷头像与表情包；页面 `pagehide` 自动解绑防泄漏 | `src_v2/shared/contracts/feixun-assets.js` |
| 本地存储回退 | `localStorage['fx_phone_card_prefs']` | 当飞讯主脚本未加载时，回退读写父窗口/当前窗口的 `localStorage`（**键名严格锁死**） | `src_v2/shared/contracts/feixun-assets.js` |

---

## 2. 模块内部文件拆分图

| 文件路径 | 职责边界 | 目标行数 |
|---|---|---|
| `package.meta.json` | 包构建与酒馆正则同步元数据 | ~25 行 |
| `core/time-parser.js` | 索拉里斯游戏时间解析（`parseGameTime`）、相对简短时间格式化（`formatShortGameTime`）、居中时间分隔条判定（`shouldShowTimeDivider`） | ~95 行 |
| `core/log-parser.js` | 楼层飞讯日志解析（`[私聊\|...]` / `[群聊\|...\|成员:...]`、消息头、系统戳一戳、引用回复、多行正文追加、最新时间与摘要统计） | ~125 行 |
| `core/prefs-store.js` | 小手机主题与默认折叠偏好的读写与跨楼层事件派发（优先 `__FX_ASSETS__` 全局变量，回退 `localStorage`） | ~75 行 |
| `ui/template.html` | 静态 HTML 骨架（状态栏、标题栏、迷你设置抽屉、主体容器、`$1`/`$2` 隐藏域） | ~110 行 |
| `ui/styles/00-shell-header.css` | 根主题变量（深色/浅色）、手机外壳、顶部信号电量状态栏、标题操作栏、迷你设置抽屉样式 | ~290 行 |
| `ui/styles/01-tabs-bar.css` | 多会话胶囊切换栏（横向拖拽/滚轮/展开全部网格）、单会话简洁顶条、首字彩色头像回退样式 | ~225 行 |
| `ui/styles/02-chat-messages.css` | 聊天列表、淡入动画、居中时间胶囊、系统提示、左右气泡、悬停消息时间、纯表情大图与行内表情、底部引用条样式 | ~205 行 |
| `ui/styles/main.css` | CSS 汇总入口（`@import` 上述 3 个样式分片） | ~10 行 |
| `ui/avatar-emoji.js` | 姓名哈希配色、头像 HTML 生成、消息文本与 `[表情:xxx]` 渲染、根容器捕获阶段图片 `error` 降级替换（零内联 `onerror=`） | ~130 行 |
| `ui/channel-tabs.js` | 单会话顶条与多会话胶囊栏渲染、滚轮横向滚动、鼠标/触摸按住拖拽滚动（`>4px` 防误触点击）、展开/收起会话网格并记忆 `scrollLeft` | ~165 行 |
| `ui/message-list.js` | 当前激活会话消息列表渲染、居中时间条点击切换简短/完整时间 | ~115 行 |
| `index.js` | 入口装配：初始化摘要头、懒挂载主体、顶部整栏（`#fxp-header` 排除 `button`）点击折叠、主题/设置交互、父窗口事件监听与 `900ms`/`2500ms` 资源延迟补刷、`pagehide` 销毁清理 | ~175 行 |

---

## 3. 旧版全量功能点与隐性特判清点（逐条对齐）

- [x] **[F1 - 主题与外框]** 默认深色（`data-theme="dark"`），支持切换浅色（`light`），CSS 变量与飞讯本体 `12-ui.css` 一致；顶部太阳/月亮图标与设置抽屉分段按钮状态双向同步。
- [x] **[F2 - 顶部整栏点击折叠]** 点击整个 `#fxp-header`（含 `.fxp-statusbar` 信号电量通知栏与 `.fxp-titlebar`）均可展开/收起主体，但点击其内部任何 `<button>`（主题、设置、折叠箭头）时 `stopPropagation` / 忽略，不误触发二次切换。
- [x] **[F3 - 摘要统计与折叠预览]** 左上状态栏显示解析出的最新有效消息时间（忽略空值与 `'未知'`，无消息显示 `'飞讯终端'`）；数量徽章单会话显示 `N 条消息`、多会话显示 `M 个会话 · N 条`；折叠状态下显示会话名预览（群聊带 `[群]` 前缀，空记录显示 `暂无消息记录`）。
- [x] **[F4 - 默认折叠懒渲染]** 初次加载若 `defaultCollapsed === true`，仅渲染顶部标题壳，不挂载会话头与聊天消息 DOM（零图片请求）；首次展开时通过 `requestAnimationFrame` 异步按需挂载。
- [x] **[F5 - 单会话 vs 多会话顶栏自适应]** 0 个会话清空顶栏；1 个会话显示简洁 `.fxp-single-bar`（群聊显示成员列表或 `与 X 的飞讯通讯`）；≥2 个会话显示胶囊切换栏（带群角标、消息数徽章、展开全部按钮、滚轮横向滚动、按住拖动 `>4px` 防误触点击、记忆 `tabsScrollLeft`）。
- [x] **[F6 - 日志语法全兼容]** 支持 `[私聊|名]`、`[群聊|名|成员:a,b]`；无频道头孤立消息自动归入默认 `飞讯记录` 私聊频道；`sender === '系统'` 识别为居中 `.fxp-poke` 系统条；`发送者 (回复 #id 目标「内容」)` 正确提取引用块；非消息头行自动以 `\n` 追加到上一条消息末尾（支持多行消息）；`player` 为空默认回退 `'漂泊者'`。
- [x] **[F7 - 索拉里斯时间计算与居中分隔条]** 完整保留 365 天制 `parseGameTime`、相对于游戏当前时间（优先 `__FX_ASSETS__.getCurrentGameTime()`，回退会话末条消息时间）的 `formatShortGameTime`（当天 `HH:mm`、1~6 天前、同年月/日、跨年完整日期），以及 `shouldShowTimeDivider`（跨天 / 相邻 ≥3 分钟 / 距上次分隔 ≥5 分钟且满 3 条 / 连续满 16 条 / 非标准时间首次兜底）；点击时间胶囊切换简短与完整时间。
- [x] **[F8 - 表情包与图片失败安全回退]** 清理 `<emoji>` 标签；纯表情消息（1 个或多个连续 `[表情:xxx]` 且至少 1 张解析出 URL）启用透明大表情气泡 `.is-emoji-only` + `.fxp-emoji-big`，图文混排使用 `.fxp-emoji-inline`；未解析出 URL 或图片加载失败自动回退为 `[表情: xxx]` 文本标签；头像无 URL 或加载失败自动回退为哈希配色首字圆标（采用捕获阶段 `error` 委托，零内联 `onerror=`）。
- [x] **[F9 - 跨楼层偏好同步与延迟补刷]** 修改主题或默认折叠时同步调用 `setPhonePrefs` / 写 `localStorage` 并派发 `fx-phone-prefs-changed`，同页其他楼层小手机实时联动；初始无 `__FX_ASSETS__` 时监听 `fx-assets-ready` 并在 `900ms` / `2500ms` 短延迟检测补刷已展开面板。

---

## 4. 构建与机器验收清单

- [x] **[V1]** `npm run v2:verify` 0 errors, 0 warnings（零内联事件、零未登记全局变量、所有单文件 ≤ 300 行）
- [x] **[V2]** `npm run v2:build` 成功产出 `src_v2/dist/regex/[美化]飞讯记录小手机.txt` 与 `regex-manifest.json`，并通过 `.zcode/check-html.mjs`（`div` 闭合配平 + 内嵌 `<script>` 语法检查）
- [x] **[V3]** Node 沙盒 DOM 对照测试：使用包含私聊、群聊、多行消息、系统消息、引用回复、纯表情、图文混排、未识别表情的复杂样本同时跑正式版与 V2 构建版，核验解析结果、DOM 结构与交互行为 100% 一致
