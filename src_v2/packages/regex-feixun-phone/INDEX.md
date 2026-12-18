# regex-feixun-phone — 开发速查索引（L2）

## 1. 任务 → 文件路由与红线（详细契约见 [SPEC.md](./SPEC.md)）

| 我想改什么 | 目标文件 | 说明 |
|---|---|---|
| 装配入口 / 折叠状态 / 跨楼层外观与偏好同步 | `index.js` | 派发 `fx-phone-appearance-request`，监听 `fx-phone-appearance-changed` / `fx-phone-prefs-changed` / `fx-assets-ready` |
| `<feixun_log>` 频道/引用/系统消息解析 | `core/log-parser.js` | 依赖 `shared/contracts/feixun-log-format.js` |
| 索拉里斯 365 天时间与分隔条判定 | `core/time-parser.js` | 相对 `getCurrentGameTime()` 格式化 |
| 深浅色与默认折叠偏好读写 | `core/prefs-store.js` | 优先 `__FX_ASSETS__`，回退 `localStorage['fx_phone_card_prefs']` |
| 头像 / 表情 / 照片·定位·转账·红包富媒体卡片 | `ui/avatar-emoji.js` | 消费 `feixun-log-format.js` 与 `economy-icons.js` |
| 单/多会话顶栏切换与消息列表渲染 | `ui/channel-tabs.js`, `ui/message-list.js` | 拖拽阈值 `>4px`；点击时间胶囊切换简短/完整时间 |
| HTML 骨架与 4 分片 CSS 样式 | `ui/template.html`, `ui/styles/main.css` | 汇总 `00-shell-header.css` ~ `03-chat-appearance.css` |

> **关键红线**：零内联 `onerror=`（统一捕获阶段 `bindImageFallbackGuard`）；默认折叠时懒挂载主体（零图片请求）。

<!-- AUTO-GEN:START -->
## 源码符号与行号速查（自动生成，勿手改）

### JS 模块 (7)
| 文件(行) | 职责摘要 | 导出/顶层符号(:行号) | 依赖与契约 |
|---|---|---|---|
| `core/log-parser.js` (122L) | 解析 `<feixun_log player="$1">$2</fei… | `computeLogSummary:90, parseLogText:17` | shared:contracts/feixun-log-format |
| `core/prefs-store.js` (69L) | 飞讯小手机主题（深/浅色）与默认折叠状态的读取与保存 优先读写飞讯主脚… | `normalizePhonePrefs:19, readPhonePrefs:30, savePhonePrefs:48` | shared:bridge/host,contracts/feixun-assets |
| `core/time-parser.js` (107L) | 索拉里斯游戏内时间解析、相对简短时间格式化与居中时间分隔条判定 （10… | `formatShortGameTime:54, getNowGameParsed:95, parseGameTime:16, shouldShowTimeDivider:74` | shared:contracts/feixun-assets |
| `index.js` (237L) | [美化]飞讯记录小手机 正则包唯一装配入口 | `scheduleFrame:26, mountFeixunPhoneCard:34` | shared:bridge/host,contracts/feixun-assets,utils/dom |
| `ui/avatar-emoji.js` (270L) | 角色/群聊头像渲染、消息内表情包渲染，以及基于捕获阶段事件委托的图片加… | `bindImageFallbackGuard:256, hashColor:38, renderAvatarHtml:55, renderMessageContent:111, renderUserAvatarHtml:93` | shared:contracts/feixun-assets,contracts/feixun-log-format,contracts/economy-constants,contracts/economy-icons(+2) |
| `ui/channel-tabs.js` (211L) | 会话顶栏控制器（单会话简洁顶条 / 多会话胶囊切换栏 + 滚轮横向滚动… | `createChannelTabsController:18` | shared:utils/dom |
| `ui/message-list.js` (129L) | 当前激活频道的消息列表渲染与居中时间胶囊点击切换交互 | `bindMessageListInteractions:117, renderChannelMessages:20` | shared:utils/dom |

### HTML 模板 (1)
- **`ui/template.html` (104L)**：#id 共 17 个（`#fxp-settings*`×3, `#fxp-raw*`×2, `#fxp-shell*`×1, `#fxp-header*`×1, `#fxp-status*`×1, `#fxp-titlebar*`×1）；区块 `#fxp-shell:11-94`, `#fxp-raw-player:96-96`, `#fxp-raw-body:97-97`

### CSS 样式 (5)
- **`ui/styles/00-shell-header.css` (316L, 7.4 KB)**：区块 `主题变量（与飞讯本体 12-ui.css 保持一致，默…:9, 顶部手机状态栏（复刻飞讯本体 13-ui.html）:75, 标题操作栏:127, 迷你设置抽屉（上下丝滑折叠）:230, 主体区域（丝滑向上折叠 / 向下展开）:299`；类 `.fxp-shell-*, .fxp-settings-*, .fxp-title-*`
- **`ui/styles/01-tabs-bar.css` (227L, 4.7 KB)**：区块 `顶部频道切换栏（头像胶囊一排 + 拖拽横向滚动 + 一…:1, 单会话简洁顶条:163, 首字兜底头像:216`；类 `.fxp-tabs-*, .fxp-tab-*, .fxp-single-*`
- **`ui/styles/02-chat-messages.css` (323L, 8.9 KB)**：区块 `聊天消息区域（复刻飞讯本体排版与气泡）:1, 纯表情透明气泡（对齐飞讯本体）:155, 飞讯同款气泡下方引用条:194, 照片卡与位置卡（与终端飞讯视觉一致）:216`；@kf `fxpFadeIn:17`；类 `.fxp-lm-*, .fxp-shell-*, .fxp-wrap-*`
- **`ui/styles/03-chat-appearance.css` (237L, 7.5 KB)**：区块 `飞讯楼层小手机会话外观同步（昼夜紧凑毛玻璃 + 双层无…:1, 1. 盘古终端 (80810002):97, 2. 波仔啵啵 (80810003):116, 3. 大卫·马丁内斯 (80810004):148, 4. 烤粘糕 (80810005):195`；类 `.fxp-shell-*, .fxp-bubble-*, .fxp-wrap-*`
- **`ui/styles/main.css` (5L, 0.1 KB)**

### 关联单测
- `src_v2/tests/index-gen.test.mjs` (251L)
- `src_v2/tests/terminal-pc-wallet-payment.test.mjs` (119L)
- `src_v2/tests/ui-p1-fixes.test.mjs` (3191L)（聚合测试段：`终端 chat-appearance.css …:152`, `楼层小手机 03-chat-appearanc…:225`, `chat-appearance.js 保留写入…:239`, `settings-modals-ui.js 清…:313`, `header-dock.js 地域风物识别与去…:1342`, `所有已修改文件满足 <=500 行、零内联事件…:1702` (+5)）
<!-- AUTO-GEN:END -->
