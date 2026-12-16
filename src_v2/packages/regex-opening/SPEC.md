# `regex-opening`（[开场白]鸣潮开场）— Phase 2 云端开局大厅契约与模块清单

> **开发速查路由与 16 篇预设速查表**：见 [INDEX.md](./INDEX.md)（Zone A 意图路由/29 项 `data-action` + Zone B 自动符号行号表）。
> **重构阶段状态**：`Phase 2 云端开局大厅（卡内仅留云端加载壳 + IndexedDB 离线缓存，完整大厅 HTML 与 16 篇精选预设迁至 R2 v2-beta/opening/）`
> **对应正则配置基准**：`index.yaml`（id: `d9820df5-8a60-4cba-8479-04cbb7f9715d`，查找表达式 `\[角色创建与故事开场\]`，来源：用户输入 + AI 输出 `placement: [1, 2]`，仅格式显示 `markdownOnly: true`）

---

## 1. 跨模块契约、外部 API 与存储键（100% 锁死，严禁改名）

| 类别 | 键名 / 接口 | 源码出处 | 详细说明与约束 |
|---|---|---|---|
| **酒馆宏** | `{{user}}` | `ui/template.html`、`core/host-api.js` | `#f-name` 展示当前玩家名，`resolveUserName` / `collectProfile` 回退 `数据库用户名称` 与 `getUserNameSafe()`，严禁把兜底词 `'旅人'` 存入档案 |
| **聊天变量（主角档案）** | `getVariables({ type: 'chat' }).主角档案` | `core/submit-opening.js`、`core/env-restore.js` | 与 `status-bar` 双向互通（共享 `CHAT_PROTAGONIST_PROFILE_KEY`）；保存时优先 `replaceVariables({ type: 'chat' })` 整份替换防深合并复活旧键 |
| **全局变量（简约模式）** | `getVariables({ type: 'global' }).statusBarSettings.minimalMode` | `ui/profile-summary-tools.js` | 与状态栏设置页互通（共享 `STATUS_BAR_GLOBAL_SETTINGS_KEY`）；开启前弹出确认警告 |
| **0 楼 MVU 变量初始化** | `Mvu.getMvuData` / `Mvu.replaceMvuData(..., { type: 'message', message_id: 0 })` | `core/submit-opening.js`、`core/companion-init.js` | 自建开局写入 `_storyState`、`主角信息`、`NPC漂泊者`、`已完成支线`、`当前支线` 并调 `calculateStoryLogic`；预设开局通过 `setChatMessages(..., { refresh: 'all' })` 由 MVU 原生重读 `<initvar>` |
| **支线记忆自动初始化** | `injectCompanionIntoPresetText`、`injectCompanionFieldsIntoYaml` | `core/companion-init.js` | 开关 `autoUnlockCompanion`（`localStorage['ww_auto_unlock_companion']`）默认开启；按预设目标版本自动计算已完成支线并注入 `[initvar]` / 预设 `<initvar>` YAML |
| **世界书双条目写入** | `getCharWorldbookNames('current')` / `updateWorldbookWith(..., { render: 'immediate' })` | `core/submit-opening.js`、`core/env-restore.js` | 读写 `[initvar]` 与 `[opening]` 条目；读取 `[opening]` 兼容旧版 `UI_PlayRover`、`UI_KeepCombat` 与多层转义 `UI_Profile` |
| **10 项环境自检** | `Mvu`, `__wuwa_varstruct_loaded__`, `calculateStoryLogic`, `#wb-float-monitor`/`SWITCHER_CONFIG`, `#fx-global-status`, `openCGGallery`, `WuWaShared.STORY_MAP`, `EjsTemplate.enabled`, `worldbook`, `statusbar` | `core/env-restore.js` | `waitGlobalInitialized('Mvu')` + 10s/400ms 并行轮询 `pollUntil`，25s 超时兜底 `forceDepTimeout()` |
| **AI 独立生成与防折叠** | `generateRaw` / `stopGenerationById` / `<think>`, `<selection>`, `<status>`, `` ``` `` | `core/ai-generator.js`、`data/constants.js` | P2 档案 JSON（`ww_profile_gen`）与 P3 场景 XML（`ww_scene_gen`）；敏感标签与三反引号必须经数组字符运行时拼接，严禁 `esbuild` 常量折叠 |
| **预设开场白画廊** | `R2_OPENING_PRESETS_BASE` (`presets-manifest.json`) / `BUILTIN_OPENING_PRESETS` | `data/presets-catalog.js`、`ui/presets-gallery.js` | 优先拉取 R2 `presets-manifest.json`，失败回退内置 16 篇索引；追加新 swipe 至 `message_id: 0` 并附 `[data-opening-jump="2"]` 返回按钮 |
| **主题、配乐与协议** | `localStorage['~ww_theme']`, `'~ww_theme_ghost'`, `'~ww_music'`, `'ww_agreement_accepted_v1'`, `'__PPX_TRIP'` | `ui/theme-agreement-begun.js`、`ui/music-player.js` | 9 套主题（甜心雪绒 5 连击解锁 `aimisi_ghost`）+ jsDelivr 9 首主题曲（`swapSeq` 防竞态、防盗静音）+ 滚底解锁协议窗 |

---

## 2. 模块清单（JS 14 + HTML 1 + CSS 6 + 预设 16 篇）

### A. 样式层（`ui/styles/`）
- `00-themes-vars.css`：26 个 `@property`、`:root` 变量、9 套主题与主容器扫描线。
- `01-start-theme-music.css`：步骤条、翻页动画、P0 开始页、环境自检点阵、主题弹窗、成就窗与音符控件。
- `02-pages-forms.css`：P1~P4 表单控件、性别/模式卡、共鸣属性行、AI 生成框与启程按钮。
- `03-overlays-begun-mobile.css`：底部导航、用户协议弹窗、入场动画、静默封面与 `720px` 移动端适配。
- `04-presets-gallery.css`：Phase 2 预设开场白画廊弹窗、地区筛选栏、卡片网格与支线记忆开关。
- `main.css`：引入思源宋体镜像与上述 5 个样式分片。

### B. 数据与核心层（`data/` + `core/` + `presets/`）
- `data/constants.js`：属性/势力/战力/武器枚举、存储键、主题配乐表、AI 破限指令与防折叠标签构造。
- `data/presets-catalog.js`：R2 预设基址与 16 篇内置精选开局元数据（`BUILTIN_OPENING_PRESETS`）。
- `presets/`：16 篇精选固定角色开场白纯文本（`preset-01-xin.txt` ~ `preset-16-lili.txt`）。
- `core/host-api.js`、`core/state.js`：宿主窗口与 API 桥接、响应式状态存储与内部事件总线。
- `core/companion-init.js`：版本解析、已完成支线计算与 `[initvar]` / 预设 YAML 注入。
- `core/env-restore.js`、`core/ai-generator.js`、`core/submit-opening.js`：10 项环境自检与恢复、P2/P3 AI 生成、自建开局落盘。

### C. 界面交互与入口层（`ui/` + `index.js`）
- `ui/template.html`：零内联事件 HTML 骨架（含 P0~P4 与协议窗，委托 29 项 `data-action`）。
- `ui/pages-form.js`、`ui/profile-summary-tools.js`：P0~P4 导航校验、表单采集回填、汇总渲染与简约模式切换。
- `ui/presets-gallery.js`：云端预设画廊弹窗、地区筛选、`[initvar]` 支线记忆注入与 swipe 追加启动。
- `ui/theme-agreement-begun.js`、`ui/music-player.js`、`index.js`：主题/协议/静默封面状态机、主题配乐与 `DisposableStore` 主装配。

---

## 3. 关联单测与质检

- `src_v2/tests/opening-companion-init.test.mjs`：支线完成态计算、`[initvar]` / 预设 YAML 注入与开关联动校验。
- `src_v2/tests/ui-p1-fixes.test.mjs`：开局大厅与状态栏/小手机跨包 UI 回归校验。
