# `regex-feixun-phone`（[美化]飞讯记录小手机）— 功能契约与模块规范

> **状态**：`V2 模块化正式版`
> **正则元数据基准**：`package.meta.json`（`managedId: "9f4e2a81-6c3b-4d19-8a5e-7f2c9d1b4e60"`，最大深度 `5`，来源：用户输入 + AI输出，仅格式显示）

---

## 1. 跨模块契约与外部依赖（Contracts）

| 方向 | 接口 / 存储键 / 事件 | 说明 | 对应契约文件 |
|---|---|---|---|
| 正则输入 | `$1`（`#fxp-raw-player`）、`$2`（`#fxp-raw-body`） | 由 `<feixun_log player="$1">$2</feixun_log>` 注入隐藏 `<textarea>` | `src_v2/shared/contracts/feixun-log-format.js` |
| 富媒体与货币契约 | `FX_PHOTO_TAG_RE` / `FX_LOCATION_TAG_RE` / `FX_TRANSFER_TAG_RE` / `FX_REDPACKET_TAG_RE`、`renderShellCreditMonoSvg` | 解析并渲染照片卡、定位地图卡、飞讯转账与飞讯红包 | `feixun-log-format.js`、`economy-icons.js` |
| 宿主资源接口 | `window.parent.__FX_ASSETS__` | 调用 `resolveAvatar`、`resolveGroupAvatar`、`resolveEmoji`、`getCurrentGameTime`、`getPhonePrefs`、`setPhonePrefs` | `src_v2/shared/contracts/feixun-assets.js` |
| 父窗口事件 | `fx-phone-prefs-changed`、`fx-assets-ready`、`fx-phone-appearance-request`、`fx-phone-appearance-changed` | 跨楼层同步深浅色/折叠偏好、延迟资源补刷，以及请求/同步终端会话壁纸与气泡外观；`pagehide` 自动解绑 | `src_v2/shared/contracts/feixun-assets.js` |
| 本地存储回退 | `localStorage['fx_phone_card_prefs']` | 飞讯主脚本未加载时回退读写宿主 `localStorage`（**键名严格锁死**） | `src_v2/shared/contracts/feixun-assets.js` |

---

## 2. 模块内部文件划分

| 文件路径 | 职责边界 |
|---|---|
| `package.meta.json` | 包构建与酒馆正则同步元数据 |
| `core/time-parser.js` | 索拉里斯 365 天游戏时间解析、相对简短时间格式化与居中时间分隔条判定 |
| `core/log-parser.js` | 楼层飞讯日志解析（`[私聊\|...]` / `[群聊\|...\|成员:...]`、消息头、系统消息、引用回复、多行拼接与摘要） |
| `core/prefs-store.js` | 小手机深浅色与默认折叠偏好读写及跨楼层事件派发（优先 `__FX_ASSETS__`，回退 `localStorage`） |
| `ui/template.html` | 静态 HTML 骨架（状态栏、标题栏、迷你设置抽屉、主体容器、`$1`/`$2` 隐藏域） |
| `ui/styles/00-shell-header.css` | 根主题变量（深/浅色）、手机外壳、顶部信号电量栏、标题栏与迷你设置抽屉样式 |
| `ui/styles/01-tabs-bar.css` | 多会话胶囊切换栏（滚轮/拖拽滚动/展开网格）、单会话简洁顶条、首字彩色头像回退样式 |
| `ui/styles/02-chat-messages.css` | 聊天列表、气泡、引用条、照片卡与位置卡样式 |
| `ui/styles/03-chat-appearance.css` | 昼夜紧凑毛玻璃与终端会话壁纸/气泡外观同步样式（盘古终端/波仔啵啵/大卫/烤粘糕等） |
| `ui/styles/main.css` | CSS 汇总入口（`@import` 上述 4 个样式分片 `00`~`03`） |
| `ui/avatar-emoji.js` | 头像、表情包（大表情/行内）、照片/定位/转账/红包富媒体卡片渲染，以及根容器捕获阶段图片 `error` 降级 |
| `ui/channel-tabs.js` | 单会话顶条与多会话胶囊栏渲染、滚轮/按住拖拽（`>4px` 防误触）与滚动位置记忆 |
| `ui/message-list.js` | 当前激活会话消息列表渲染、居中时间条点击切换简短/完整时间 |
| `index.js` | 入口装配：摘要头、懒挂载主体、整栏点击折叠、主题/设置交互、会话外观联动、`900ms`/`2500ms` 延迟补刷与 `pagehide` 清理 |

---

## 3. 核心功能契约

- [x] **[F1 - 主题与外框]** 默认深色（`data-theme="dark"`），支持切换浅色（`light`），顶部图标与设置抽屉分段按钮双向同步
- [x] **[F2 - 顶部整栏点击折叠]** 点击 `#fxp-header` 展开/收起主体，内部 `<button>` 自动排除防二次触发
- [x] **[F3 - 摘要统计与折叠预览]** 状态栏显示最新有效时间与会话/消息计数徽章；折叠态显示会话名预览
- [x] **[F4 - 默认折叠懒渲染]** `defaultCollapsed === true` 时仅挂载顶部标题壳，首次展开通过 `requestAnimationFrame` 异步挂载
- [x] **[F5 - 单/多会话顶栏自适应]** 1 个会话显示简洁 `.fxp-single-bar`，≥2 个会话显示胶囊切换栏（支持展开网格与横向滚动）
- [x] **[F6 - 日志与富媒体全兼容]** 兼容私聊/群聊/系统消息/引用回复/多行正文，支持 `[表情:xxx]`、照片卡、定位卡、贝币转账卡与红包卡渲染
- [x] **[F7 - 索拉里斯时间与分隔条]** 365 天制时间计算、相对时间格式化与点击切换简短/完整时间
- [x] **[F8 - 表情与图片安全回退]** 捕获阶段事件委托处理头像/表情加载失败（零内联 `onerror=`）
- [x] **[F9 - 跨楼层偏好与会话外观同步]** 通过 `fx-phone-prefs-changed` 同步主题/折叠；通过 `fx-phone-appearance-request` / `fx-phone-appearance-changed` 联动终端会话外观

---

## 4. 构建验证与关联单测

- [x] **[V1]** `npm run v2:verify` 0 errors（零内联事件、零未登记全局变量、单文件合规）
- [x] **[V2]** `npm run v2:build` 成功产出 `dist_card/regex/[美化]飞讯记录小手机.txt` 与 `dist_r2/v2-beta/regex/regex-manifest.json`，并通过 HTML 配平与正则脚本校验
- **关联单测**：`src_v2/tests/ui-p1-fixes.test.mjs`（小手机外观 `03-chat-appearance.css` 测试段，按区段切片阅读）
