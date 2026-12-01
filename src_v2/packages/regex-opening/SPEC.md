# `regex-opening`（[开场白]鸣潮开场）— 功能契约、行号映射与等价重构验收清单

> **重构阶段状态**：`Phase 2 云端开局大厅升级（卡内仅留 ~7KB 云端加载壳 + IndexedDB 离线缓存，完整大厅与 16 篇精选固定角色剧本迁至 R2 v2-beta/opening/）`
> **对应正式版基准文件**：`WorldInfoWriter/备份_V2重构前全卡基线_2026-11-30/WuWa Solaris-3 MVU Edition_源文件全集/正则/[开场白]鸣潮开场.txt`（3272 行，190.6 KB）
> **对应正则配置基准**：`index.yaml`（id: `d9820df5-8a60-4cba-8479-04cbb7f9715d`，查找表达式 `\[角色创建与故事开场\]`，来源：用户输入 + AI输出 `placement: [1, 2]`，仅格式显示 `markdownOnly: true`）

---

## 1. 跨模块契约、外部 API 与存储键（100% 锁死，严禁改名）

| 类别 | 键名 / 接口 | 源码行号 | 详细说明与重构铁律 |
|---|---|---|---|
| **酒馆宏** | `{{user}}` | L1301, L1629, L1945 | `#f-name` 输入框 `value="{{user}}"` 展示当前玩家名，同时 `resolveUserName` / `collectProfile` 回退读取 `数据库用户名称` 与 `getUserNameSafe()`，严禁把兜底词 `'旅人'` 存入档案 |
| **聊天变量（主角档案）** | `getVariables({ type: 'chat' }).主角档案` | L2564, L2731-L2745 | 与 `[状态栏]MVU浪潮状态栏` 双向互通（共享 `CHAT_PROTAGONIST_PROFILE_KEY`）；保存时优先 `getVariables` + `replaceVariables({ type: 'chat' })` 整份替换防深合并复活旧键，回退 `updateVariablesWith` |
| **全局变量（简约模式）** | `getVariables({ type: 'global' }).statusBarSettings.minimalMode` | L2307-L2355 | 与状态栏设置页互通（共享 `STATUS_BAR_GLOBAL_SETTINGS_KEY`）；开启前必须弹出防萌新误触 `confirm` 警告 |
| **0 楼 MVU 变量初始化** | `Mvu.getMvuData` / `Mvu.replaceMvuData(..., { type: 'message', message_id: 0 })` | L2698-L2729 | 写入 `_storyState`（`majorVerIdx`, `partIdx`, `isPostScript`, `_anchorVer`）、清空 `指令`、写入 `剧情显示`、`是否为后日谈`、`主角信息`、`NPC漂泊者`，调用 `calculateStoryLogic` 派生修正，无 `Mvu` 时回退 `TavernHelper.updateVariablesWith` |
| **世界书双条目写入** | `getCharWorldbookNames('current')` / `getWorldbook` / `updateWorldbookWith(..., { render: 'immediate' })` | L2508-L2519, L2816-L2861 | 按名称/关键字查找 `[initvar]` 与 `[opening]` 条目：对 `[initvar]` 按 `NPC漂泊者:` 分块执行 `safeReplace`；对 `[opening]` 写入 `UI_Mode`、`UI_Profile_Start...UI_Profile_End` 等 15 个回显字段（读取时兼容旧版 `UI_PlayRover`、`UI_KeepCombat` 与多层转义 `UI_Profile`） |
| **环境自检 9 项探测** | `Mvu`, `__wuwa_varstruct_loaded__`, `calculateStoryLogic`, `#wb-float-monitor`/`SWITCHER_CONFIG`, `#fx-global-status`, `openCGGallery`, `WuWaShared.STORY_MAP`, `EjsTemplate.enabled`, `worldbook` | L2436-L2550 | `waitGlobalInitialized('Mvu')` + 10s/400ms 并行轮询 `pollUntil`，25s 超时兜底 `forceDepTimeout()` 防止面板永久转圈 |
| **AI 独立任务生成** | `generateRaw` + `stopGenerationById` / `stopGeneration` | L2000-L2269 | P2 角色档案 JSON 生成（`ww_profile_gen`）与 P3 场景四项 XML 推荐（`ww_scene_gen`）；保留完整破限序列与 `<CoT>`/`<think>` 剥离逻辑 |
| **敏感标签防折叠** | `<think>`, `</think>`, `<selection>`, `<status>`, `</status>`, `` ``` `` | L2016, L2040, L2117, L2877, L2960 | **必须使用数组 `.map` 运行时构造字符**，严禁让 `esbuild` 常量折叠成字面量标签或三反引号，否则会触发酒馆消息管线/代码块截断崩溃 |
| **聊天输入框注入** | `#send_textarea` (`document` / `ST_WIN.document`) | L2894-L2912, L2958-L2962 | 启程时向输入框追加 `<status>...</status>` 开场引导并触发 `input` 事件；`watchStoryBegin` 每 2s 检测 `getLastMessageId() > 0` 或输入框含 `<status>` 自动切换静默封面（`<status>` 清空时可逆恢复） |
| **主题与彩蛋存储** | `localStorage['~ww_theme']`, `localStorage['~ww_theme_ghost']` | L2365-L2431 | 9 套主题（默认 `v35` 此隙玄方）；连点 `aimisi`（甜心雪绒）5 次永久解锁 `aimisi_ghost`（雪融见春），弹出成就『为什么要演奏《远航星的告别》？』并设 3.5s 防误触保护期 |
| **开场音乐与防盗联动** | `localStorage['~ww_music']`, `localStorage['__PPX_TRIP']`, `piupiu_*` | L3022-L3205 | jsDelivr 9 首主题曲，`preload='none'`，音量渐入渐出 `0.35`，`swapSeq` 防连点竞态，浏览器拦截时挂载首次交互补播；检测到 PiuPiu / `__PPX_TRIP` / `#__PPX_OV` / `window.__ppxKilled` 立即永久静音 |
| **首次用户协议** | `localStorage['ww_agreement_accepted_v1']` | L2984-L3016 | 未同意且未开场时禁用 CTA 按钮，等 `ww:loader-hidden` 后淡入协议窗，滚到底部 12px 内解锁勾选框，确认后触发 `ww:agreement-closed` 放行音乐 |

---

## 2. 模块化目标拆分蓝图（16 个高内聚小文件，全部 120~320 行）

### A. 样式层（`ui/styles/`，严格保持原始层叠顺序 L7–L1055）
1. `00-themes-vars.css`：26 个 `@property` 平滑插值声明、`:root` 变量、9 套主题（4 黑夜 + 4 白天 + 1 彩蛋）、全局重置、`.ww-app` 主容器、`.sweep` GPU 流光、`.ww-off` 视口外休眠。
2. `01-start-theme-music.css`：`#ww-stepper` 步骤条、`.ww-page` 翻页动画、P0 开始页、`.dep-panel` 环境自检点阵、`.theme-pop` 主题面板、`.ww-achv` 成就悬浮窗、`.ww-music` 音符三态旋转/彗尾环与 `.ww-music-tag`。
3. `02-pages-forms.css`：P1 身份卡/子模式/性别卡/NPC 开关、P2 档案表单/共鸣属性行/AI 生成框、P3 剧情演绎/场景网格、P4 汇总确认卡与启程大按钮。
4. `03-overlays-begun-mobile.css`：`.ww-footer` 底部导航、`.ww-agreement-overlay` 用户协议弹窗、P0 入场动画、`.ww-loader` 加载遮罩、`.ww-app.begun` / `.begun-fade` 静默封面、`720px` 移动端适配。
5. `main.css`：汇总 Google Fonts 思源宋体镜像与上述 4 个样式模块。

### B. 数据与核心逻辑层（`data/` + `core/`）
6. `data/constants.js`：共鸣属性/势力/战力/武器枚举、9 套主题与 9 首配乐映射、存储键名、教程与简约模式确认文案、AI 破限指令模板、防 `esbuild` 常量折叠的标签/围栏构造函数。
7. `core/host-api.js`：宿主穿透 `ST_WIN`、安全 `toast` 封装、世界书与变量 API 获取、`resolveUserName` / `getUserNameSafe`、楼层与输入框探测、jQuery 复用与 CDN 2s 兜底引导。
8. `core/state.js`：开场白响应式状态树、模式/战力/跳过档案/显示战斗派生函数、内部 `CustomEvent` 总线（`ww:loader-hidden` / `ww:story-begun` / `ww:story-resume` / `ww:agreement-closed`）。
9. `core/env-restore.js`：9 项环境自检 `detectEnvironment` + `forceDepTimeout`、聊天变量 `restoreFromChatVar`、`[opening]` 条目新旧 YAML/JSON 兼容解析回显。
10. `core/ai-generator.js`：`wwStopGenById`、`wwGenerate`、P2 AI 生成角色档案 JSON 与 P3 AI 推荐四项场景 XML。
11. `core/submit-opening.js`：`safeReplace`、0 楼 MVU 变量写入、聊天变量 `主角档案` 保存、`[initvar]` + `[opening]` 世界书写入、`<status>` 开场引导拼装与输入框注入。

### C. 界面交互与入口层（`ui/` + `index.js`）
12. `ui/template.html`：零内联事件的静态 HTML 骨架（统一通过 24 项 `data-action` 委托，保留 `{{user}}` 宏与 12.5s 纯原生加载遮罩终极兜底脚本）。
13. `ui/pages-form.js`：`wwFitSlogan` 口号字号自适应、`wwExpand` 像素级折叠动画、P0~P4 翻页与必填校验、身份/性别/共鸣属性动态渲染、势力/剧情模式展开联动。
14. `ui/profile-summary-tools.js`：档案收集 `collectProfile` 与回填 `applyProfile`、P4 确认页汇总渲染、使用教程弹窗、默认示例填充与 MVU 简约模式切换。
15. `ui/theme-agreement-begun.js`：9 主题切换与雪绒 5 连击彩蛋解锁、首次用户协议滚动解锁弹窗、已开场静默封面状态机与 2s 轮询守望。
16. `ui/music-player.js`：开场主题音乐播放器（渐入渐出、`swapSeq` 防打断、浏览器拦截补播、防盗环境停机联动）。
17. `index.js`：`DisposableStore` 统一事件委托与表单监听、`IntersectionObserver` 视口休眠、`wwHideLoader` 最小 1s / 最大 12s 控制、主启动流水线与 `pagehide` 资源回收。

---

## 3. 真机联调验收清单

- [ ] **[V1]** P0 开始页：加载圆环正常揭幕，Logo 与入场动画流畅；首次未同意协议时弹出协议窗且滚到底部才可勾选确认；环境自检 9 项全部绿灯就绪，点击标题行可收起/展开
- [ ] **[V2]** 主题与音乐：点击「🎨 主题」在按钮正上方弹出面板，9 套昼夜主题平滑渐变切换（连点甜心雪绒 5 次解锁「雪融见春」并弹成就）；右上音符按钮播放/停止与换主题换曲正常
- [ ] **[V3]** P1 身份页：原著漂泊者（跳过 03 档案页）、自定义漂泊者（官方战力 vs 自填战斗信息）、自定义角色（共鸣者 vs 完全自定义）切换与折叠区过渡流畅，NPC 漂泊者强制/可选逻辑正确
- [ ] **[V4]** P2 档案页：`{{user}}` 姓名正确显示，共鸣属性增删（最多 6 项）、势力/战力「其他（自填）」展开、必填项红框校验、「✨ AI 帮忙生成档案」及停止按钮正常
- [ ] **[V5]** P3 开局页：剧情演绎模式开关与版本下拉列表（来自 `STORY_MAP`）正常，「⚡ 生成场景推荐」及停止按钮正常，「📝 填写示例」与「🧪 MVU简约模式」正常
- [ ] **[V6]** P4 确认与启程：汇总信息准确，点击「开启我的索拉里斯之旅」成功写入 `主角档案` 聊天变量、0 楼 MVU 变量、`[initvar]`/`[opening]` 世界书条目，并将 `<status>` 引导注入输入框，同时音乐渐停、界面切入「故事已经开场，旅途正在继续」静默封面
